-- ZYRO Control Center: plans, entitlements, subscription lifecycle, coupons,
-- ZYRO subscription invoices, billing payments and Safepay SANDBOX ingestion.
-- Extends the existing subscription foundation; no duplicate subscription engine.
-- Money is stored as integer minor units (bigint); MRR uses numeric.
begin;

-- ---------------------------------------------------------------------------
-- 1. Plan catalog extensions
-- ---------------------------------------------------------------------------
alter table public.subscription_plans
  add column code text check (code is null or code ~ '^[a-z0-9][a-z0-9_-]{1,39}$'),
  add column visibility text not null default 'PUBLIC' check (visibility in ('PUBLIC','HIDDEN')),
  add column custom_pricing boolean not null default false,
  add column archived_at timestamptz;
create unique index subscription_plans_code_unique on public.subscription_plans(code) where code is not null;
alter table public.subscription_plans add constraint archived_plans_inactive check (archived_at is null or not active);

alter table public.plan_features drop constraint plan_features_feature_check;
alter table public.plan_features add constraint plan_features_feature_check check (feature in (
  'pos','catalog','inventory','purchasing','branches','staff','products',
  'monthly_invoices','storage_mb','reports_standard','reports_advanced','multi_branch','analytics','priority_support'));

-- Historical price record. Existing subscriptions keep their own price snapshot.
create table private.plan_price_history (
  id bigint generated always as identity primary key,
  plan_id uuid not null references public.subscription_plans(id) on delete cascade,
  monthly_price_minor bigint, yearly_price_minor bigint, currency text not null,
  changed_by uuid references auth.users(id),
  effective_at timestamptz not null default now()
);
create index plan_price_history_plan on private.plan_price_history(plan_id, effective_at desc);
alter table private.plan_price_history enable row level security;
revoke all on private.plan_price_history from public, anon, authenticated, service_role;
insert into private.plan_price_history(plan_id, monthly_price_minor, yearly_price_minor, currency, effective_at)
  select id, monthly_price_minor, yearly_price_minor, currency, created_at from public.subscription_plans;

create function private.record_plan_price() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or (old.monthly_price_minor, old.yearly_price_minor, old.currency)
      is distinct from (new.monthly_price_minor, new.yearly_price_minor, new.currency) then
    insert into private.plan_price_history(plan_id, monthly_price_minor, yearly_price_minor, currency, changed_by)
    values (new.id, new.monthly_price_minor, new.yearly_price_minor, new.currency, auth.uid());
  end if;
  return new;
end$$;
create trigger plan_price_history after insert or update on public.subscription_plans
  for each row execute function private.record_plan_price();

-- ---------------------------------------------------------------------------
-- 2. Subscription extensions
-- ---------------------------------------------------------------------------
alter table public.organization_subscriptions drop constraint organization_subscriptions_status_check;
alter table public.organization_subscriptions add constraint organization_subscriptions_status_check
  check (status in ('TRIALING','ACTIVE','PAST_DUE','PAUSED','CANCELLED','EXPIRED','SUSPENDED'));
alter table public.organization_subscriptions
  add column price_minor bigint check (price_minor is null or price_minor >= 0),
  add column price_currency text check (price_currency is null or price_currency ~ '^[A-Z]{3}$'),
  add column cancel_at_period_end boolean not null default false,
  add column cancellation_reason text check (cancellation_reason is null or length(cancellation_reason) <= 500),
  add column paused_at timestamptz,
  add column grace_until timestamptz,
  add column pending_plan_id uuid references public.subscription_plans(id),
  add column pending_interval text check (pending_interval is null or pending_interval in ('FREE','MONTHLY','YEARLY'));
alter table public.organization_subscriptions add constraint subscription_pending_pair check ((pending_plan_id is null) = (pending_interval is null));
create index subscription_pending_plan on public.organization_subscriptions(pending_plan_id) where pending_plan_id is not null;

create function private.interval_of(p_interval text) returns interval language sql immutable set search_path = '' as $$
  select case p_interval when 'MONTHLY' then interval '1 month' when 'YEARLY' then interval '1 year' end
$$;
create function private.plan_price(p_plan uuid, p_interval text) returns bigint language sql stable security definer set search_path = '' as $$
  select case p_interval when 'MONTHLY' then monthly_price_minor when 'YEARLY' then yearly_price_minor when 'FREE' then 0 end
  from public.subscription_plans where id = p_plan
$$;

-- Snapshot the price whenever the plan/interval changes unless an explicit price was supplied.
create function private.subscription_price_snapshot() returns trigger language plpgsql security definer set search_path = '' as $$
declare cur text;
begin
  select currency into cur from public.subscription_plans where id = new.plan_id;
  if tg_op = 'INSERT' then
    if new.price_minor is null then new.price_minor := private.plan_price(new.plan_id, new.billing_interval); end if;
    new.price_currency := coalesce(new.price_currency, cur);
  elsif (old.plan_id, old.billing_interval) is distinct from (new.plan_id, new.billing_interval) then
    if new.price_minor is not distinct from old.price_minor then
      new.price_minor := private.plan_price(new.plan_id, new.billing_interval);
    end if;
    new.price_currency := cur;
  end if;
  return new;
end$$;
create trigger subscription_price_snapshot before insert or update of plan_id, billing_interval, price_minor
  on public.organization_subscriptions for each row execute function private.subscription_price_snapshot();
update public.organization_subscriptions s set price_minor = private.plan_price(s.plan_id, s.billing_interval),
  price_currency = p.currency from public.subscription_plans p where p.id = s.plan_id and s.price_minor is null;

-- Paid access during a configured grace period after a missed renewal.
create or replace function private.entitled(p_org uuid, p_feature text) returns boolean
 language plpgsql stable security definer set search_path = '' as $$
declare s public.organization_subscriptions; begin
 select * into s from public.organization_subscriptions where organization_id = p_org;
 if not found then return true; end if;
 if not ((s.status = 'TRIALING' and s.trial_end > now())
   or (s.status = 'ACTIVE' and s.billing_interval = 'FREE')
   or (s.status = 'ACTIVE' and s.billing_interval in ('MONTHLY','YEARLY') and s.period_end > now())
   or (s.status = 'PAST_DUE' and s.grace_until is not null and s.grace_until > now())) then
  return false;
 end if;
 return exists(select 1 from public.plan_features where plan_id = s.plan_id and feature = p_feature and enabled);
end$$;

-- Monthly sales-invoice entitlement, enforced inside the checkout transaction.
create function private.monthly_invoice_limit() returns trigger language plpgsql security definer set search_path = '' as $$
declare lim integer; used bigint;
begin
  select f.limit_value into lim from public.organization_subscriptions s
    join public.plan_features f on f.plan_id = s.plan_id and f.feature = 'monthly_invoices'
   where s.organization_id = new.organization_id;
  if lim is null then return new; end if;
  -- Serialize concurrent checkouts for this organization before counting sales.
  perform 1 from public.organizations where id = new.organization_id for update;
  select count(*) into used from public.sales
   where organization_id = new.organization_id
     and created_at >= date_trunc('month', now() at time zone 'Asia/Karachi') at time zone 'Asia/Karachi';
  if used >= lim then raise exception 'Monthly invoice limit reached for this subscription' using errcode = '42501'; end if;
  return new;
end$$;
create trigger subscription_monthly_invoice_limit before insert on public.sales
  for each row execute function private.monthly_invoice_limit();

-- ---------------------------------------------------------------------------
-- 3. MRR movement ledger (accurate from deployment onward)
-- ---------------------------------------------------------------------------
create table private.mrr_movements (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id),
  currency text not null,
  kind text not null check (kind in ('BASELINE','NEW','EXPANSION','CONTRACTION','CHURN','REACTIVATION')),
  delta_minor numeric(20,4) not null,
  plan_id uuid references public.subscription_plans(id),
  billing_interval text,
  created_at timestamptz not null default now()
);
create index mrr_movements_date on private.mrr_movements(created_at, currency);
create index mrr_movements_org on private.mrr_movements(organization_id, created_at);
alter table private.mrr_movements enable row level security;
revoke all on private.mrr_movements from public, anon, authenticated, service_role;

create function private.subscription_mrr(p_status text, p_interval text, p_price bigint) returns numeric
language sql immutable set search_path = '' as $$
  select case when p_status in ('ACTIVE','PAST_DUE') and p_interval in ('MONTHLY','YEARLY') and p_price is not null
    then case p_interval when 'MONTHLY' then p_price::numeric else round(p_price::numeric / 12, 4) end else 0 end
$$;

create function private.track_mrr() returns trigger language plpgsql security definer set search_path = '' as $$
declare before_mrr numeric := 0; after_mrr numeric; before_cur text; churned boolean;
begin
  after_mrr := private.subscription_mrr(new.status, new.billing_interval, new.price_minor);
  if tg_op = 'UPDATE' then
    before_mrr := private.subscription_mrr(old.status, old.billing_interval, old.price_minor);
    before_cur := old.price_currency;
  end if;
  if before_mrr > 0 and (before_cur is distinct from new.price_currency or after_mrr = 0) then
    insert into private.mrr_movements(organization_id, currency, kind, delta_minor, plan_id, billing_interval)
    values (new.organization_id, before_cur, 'CHURN', -before_mrr, old.plan_id, old.billing_interval);
    before_mrr := 0;
  end if;
  if after_mrr > 0 and before_mrr = 0 then
    churned := exists (select 1 from private.mrr_movements where organization_id = new.organization_id and kind = 'CHURN');
    insert into private.mrr_movements(organization_id, currency, kind, delta_minor, plan_id, billing_interval)
    values (new.organization_id, new.price_currency, case when churned then 'REACTIVATION' else 'NEW' end, after_mrr, new.plan_id, new.billing_interval);
  elsif after_mrr > 0 and after_mrr <> before_mrr then
    insert into private.mrr_movements(organization_id, currency, kind, delta_minor, plan_id, billing_interval)
    values (new.organization_id, new.price_currency, case when after_mrr > before_mrr then 'EXPANSION' else 'CONTRACTION' end,
      after_mrr - before_mrr, new.plan_id, new.billing_interval);
  end if;
  return new;
end$$;
create trigger subscription_mrr_tracking after insert or update on public.organization_subscriptions
  for each row execute function private.track_mrr();
insert into private.mrr_movements(organization_id, currency, kind, delta_minor, plan_id, billing_interval)
  select organization_id, price_currency, 'BASELINE', private.subscription_mrr(status, billing_interval, price_minor), plan_id, billing_interval
  from public.organization_subscriptions where private.subscription_mrr(status, billing_interval, price_minor) > 0;

-- ---------------------------------------------------------------------------
-- 4. Coupons
-- ---------------------------------------------------------------------------
create table private.billing_coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[A-Z0-9][A-Z0-9_-]{2,39}$'),
  description text not null default '' check (length(description) <= 300),
  kind text not null check (kind in ('PERCENT','FIXED')),
  percent_bps integer check (percent_bps between 1 and 10000),
  amount_minor bigint check (amount_minor between 1 and 999999999999),
  currency text check (currency ~ '^[A-Z]{3}$'),
  duration text not null check (duration in ('ONCE','REPEATING','FOREVER')),
  duration_cycles integer check (duration_cycles between 1 and 120),
  applies_to_interval text not null default 'ANY' check (applies_to_interval in ('ANY','MONTHLY','YEARLY')),
  eligible_plan_ids uuid[] not null default '{}',
  max_redemptions integer check (max_redemptions between 1 and 1000000),
  redemptions integer not null default 0 check (redemptions >= 0),
  expires_at timestamptz,
  active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  check ((kind = 'PERCENT' and percent_bps is not null and amount_minor is null) or (kind = 'FIXED' and amount_minor is not null and currency is not null and percent_bps is null)),
  check ((duration = 'REPEATING') = (duration_cycles is not null))
);
create unique index billing_coupons_code on private.billing_coupons(code);
create table private.billing_coupon_redemptions (
  coupon_id uuid not null references private.billing_coupons(id),
  organization_id uuid not null references public.organizations(id),
  remaining_cycles integer check (remaining_cycles is null or remaining_cycles >= 0),
  active boolean not null default true,
  applied_by uuid references auth.users(id),
  applied_at timestamptz not null default now(),
  primary key (coupon_id, organization_id)
);
create unique index billing_coupon_one_active on private.billing_coupon_redemptions(organization_id) where active;

-- ---------------------------------------------------------------------------
-- 5. Trial extensions
-- ---------------------------------------------------------------------------
create table private.trial_extensions (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id),
  previous_end timestamptz not null, new_end timestamptz not null check (new_end > previous_end),
  days integer not null check (days between 1 and 365),
  reason text not null check (length(btrim(reason)) between 3 and 500),
  extended_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index trial_extensions_org on private.trial_extensions(organization_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 6. ZYRO subscription invoices (separate from tenant POS sales invoices)
-- ---------------------------------------------------------------------------
create table private.billing_counters (
  name text primary key, next_value bigint not null default 1 check (next_value >= 1)
);
create table private.billing_invoices (
  id uuid primary key default gen_random_uuid(),
  number text unique,
  organization_id uuid not null references public.organizations(id),
  status text not null default 'DRAFT' check (status in ('DRAFT','ISSUED','PARTIALLY_PAID','PAID','OVERDUE','VOID')),
  kind text not null check (kind in ('ACTIVATION','RENEWAL','PRORATION','MANUAL')),
  test_mode boolean not null default false,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  subtotal_minor bigint not null default 0 check (subtotal_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  total_minor bigint not null default 0 check (total_minor >= 0),
  amount_paid_minor bigint not null default 0 check (amount_paid_minor >= 0),
  amount_credited_minor bigint not null default 0 check (amount_credited_minor >= 0),
  tax_rate_bps integer not null default 0, tax_inclusive boolean not null default false, tax_label text,
  plan_id uuid references public.subscription_plans(id),
  billing_interval text check (billing_interval in ('MONTHLY','YEARLY')),
  coupon_id uuid references private.billing_coupons(id),
  period_start timestamptz, period_end timestamptz,
  issue_date timestamptz, due_date timestamptz, paid_at timestamptz,
  voided_at timestamptz, void_reason text,
  notes text check (notes is null or length(notes) <= 1000),
  seller jsonb, customer jsonb,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  check (subtotal_minor - discount_minor + case when tax_inclusive then 0 else tax_minor end = total_minor),
  check (status = 'DRAFT' or number is not null),
  check (amount_paid_minor + amount_credited_minor <= total_minor or status = 'VOID')
);
create index billing_invoices_org on private.billing_invoices(organization_id, created_at desc);
create index billing_invoices_status on private.billing_invoices(status, due_date);
create index billing_invoices_issue on private.billing_invoices(issue_date desc) where issue_date is not null;
create table private.billing_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references private.billing_invoices(id),
  position integer not null,
  kind text not null check (kind in ('PLAN','PRORATION','ADJUSTMENT')),
  description text not null check (length(btrim(description)) between 1 and 300),
  quantity integer not null default 1 check (quantity between 1 and 100000),
  unit_minor bigint not null check (unit_minor between -999999999999 and 999999999999),
  amount_minor bigint not null,
  period_start timestamptz, period_end timestamptz,
  unique (invoice_id, position)
);
create table private.billing_credit_notes (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  invoice_id uuid not null references private.billing_invoices(id),
  amount_minor bigint not null check (amount_minor >= 1),
  reason text not null check (length(btrim(reason)) between 3 and 500),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index billing_credit_notes_invoice on private.billing_credit_notes(invoice_id);

-- Finalized invoices are immutable except for settlement/status fields.
create function private.invoice_immutable() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'DRAFT' then raise exception 'Finalized invoices cannot be deleted' using errcode = '42501'; end if;
    return old;
  end if;
  if old.status <> 'DRAFT' and (old.number, old.organization_id, old.currency, old.subtotal_minor, old.discount_minor, old.tax_minor,
      old.total_minor, old.kind, old.test_mode, old.issue_date, old.seller, old.customer, old.plan_id, old.billing_interval)
      is distinct from (new.number, new.organization_id, new.currency, new.subtotal_minor, new.discount_minor, new.tax_minor,
      new.total_minor, new.kind, new.test_mode, new.issue_date, new.seller, new.customer, new.plan_id, new.billing_interval) then
    raise exception 'Finalized invoices cannot be edited; issue a credit note' using errcode = '42501';
  end if;
  if old.status = 'VOID' and new.status <> 'VOID' then raise exception 'Voided invoices cannot be reopened' using errcode = '42501'; end if;
  return new;
end$$;
create trigger billing_invoice_immutable before update or delete on private.billing_invoices
  for each row execute function private.invoice_immutable();
create function private.invoice_line_guard() returns trigger language plpgsql set search_path = '' as $$
declare st text;
begin
  select status into st from private.billing_invoices where id = coalesce(new.invoice_id, old.invoice_id);
  if st is distinct from 'DRAFT' then raise exception 'Invoice lines are locked after issue' using errcode = '42501'; end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end$$;
create trigger billing_invoice_line_guard before insert or update or delete on private.billing_invoice_lines
  for each row execute function private.invoice_line_guard();

-- ---------------------------------------------------------------------------
-- 7. Billing payments, refunds and gateway events
-- ---------------------------------------------------------------------------
create table private.billing_payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references private.billing_invoices(id),
  organization_id uuid not null references public.organizations(id),
  gateway text not null check (gateway in ('SAFEPAY','OFFLINE')),
  environment text not null check (environment in ('SANDBOX','LIVE','OFFLINE')),
  method text not null check (length(method) between 2 and 40),
  status text not null check (status in ('PENDING','PROCESSING','SUCCEEDED','FAILED','CANCELLED','REFUNDED','PARTIALLY_REFUNDED')),
  amount_minor bigint not null check (amount_minor between 1 and 999999999999),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  refunded_minor bigint not null default 0 check (refunded_minor >= 0),
  gateway_reference text check (gateway_reference is null or length(gateway_reference) between 3 and 120),
  external_reference text check (external_reference is null or length(external_reference) between 3 and 120),
  failure_reason text check (failure_reason is null or length(failure_reason) <= 300),
  gateway_state text check (gateway_state is null or length(gateway_state) <= 60),
  received_at timestamptz,
  succeeded_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (refunded_minor <= amount_minor),
  check ((gateway = 'OFFLINE') = (environment = 'OFFLINE')),
  -- Live gateway collection is intentionally disabled in this release.
  check (environment <> 'LIVE')
);
create unique index billing_payments_gateway_ref on private.billing_payments(gateway, gateway_reference) where gateway_reference is not null;
create unique index billing_payments_offline_ref on private.billing_payments(method, lower(external_reference)) where gateway = 'OFFLINE' and external_reference is not null and status <> 'CANCELLED';
create index billing_payments_invoice on private.billing_payments(invoice_id);
create index billing_payments_date on private.billing_payments(created_at desc, id desc);
create index billing_payments_status on private.billing_payments(status, created_at desc);
create table private.billing_refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references private.billing_payments(id),
  amount_minor bigint not null check (amount_minor >= 1),
  reason text not null check (length(btrim(reason)) between 3 and 500),
  external_reference text check (external_reference is null or length(external_reference) <= 120),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index billing_refunds_payment on private.billing_refunds(payment_id);
create table private.billing_gateway_events (
  id bigint generated always as identity primary key,
  gateway text not null default 'SAFEPAY',
  environment text not null,
  dedupe_key text not null check (length(dedupe_key) between 8 and 200),
  source text not null check (source in ('webhook','return','manual_check')),
  event_type text check (event_type is null or length(event_type) <= 80),
  tracker text check (tracker is null or length(tracker) <= 120),
  signature_valid boolean,
  verified_state text check (verified_state is null or length(verified_state) <= 60),
  outcome text not null,
  received_at timestamptz not null default now(),
  unique (gateway, dedupe_key)
);
create index billing_gateway_events_date on private.billing_gateway_events(received_at desc);
create table private.platform_secrets (
  name text primary key check (name in ('billing_ingest')),
  sha256_hex text not null check (sha256_hex ~ '^[0-9a-f]{64}$'),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
do $$ declare t text; begin
  foreach t in array array['billing_coupons','billing_coupon_redemptions','trial_extensions','billing_counters','billing_invoices',
    'billing_invoice_lines','billing_credit_notes','billing_payments','billing_refunds','billing_gateway_events','platform_secrets'] loop
    execute format('alter table private.%I enable row level security', t);
    execute format('revoke all on private.%I from public, anon, authenticated, service_role', t);
  end loop;
end$$;

-- ---------------------------------------------------------------------------
-- 8. Helpers
-- ---------------------------------------------------------------------------
-- Concurrency-safe sequential numbers: the counter row is locked for the transaction.
create function private.next_number(p_series text) returns bigint language plpgsql security definer set search_path = '' as $$
declare n bigint;
begin
  insert into private.billing_counters(name, next_value) values (p_series, 1) on conflict (name) do nothing;
  update private.billing_counters set next_value = next_value + 1 where name = p_series returning next_value - 1 into n;
  return n;
end$$;

create function private.invoice_settle_status(p_invoice uuid) returns void language plpgsql security definer set search_path = '' as $$
declare inv private.billing_invoices;
begin
  select * into inv from private.billing_invoices where id = p_invoice for update;
  if inv.status in ('DRAFT','VOID') then return; end if;
  if inv.amount_paid_minor + inv.amount_credited_minor >= inv.total_minor then
    update private.billing_invoices set status = 'PAID', paid_at = coalesce(paid_at, now()) where id = p_invoice;
  elsif inv.amount_paid_minor > 0 then
    update private.billing_invoices set status = case when due_date < now() then 'OVERDUE' else 'PARTIALLY_PAID' end where id = p_invoice;
  end if;
end$$;

-- Applies a fully paid, non-test subscription invoice to the subscription lifecycle.
create function private.apply_paid_invoice(p_invoice uuid) returns text language plpgsql security definer set search_path = '' as $$
declare inv private.billing_invoices; s public.organization_subscriptions; start_at timestamptz; plan public.subscription_plans; red private.billing_coupon_redemptions;
begin
  select * into inv from private.billing_invoices where id = p_invoice;
  if inv.status <> 'PAID' then return 'not_paid'; end if;
  if inv.test_mode then return 'test_mode_no_subscription_change'; end if;
  if inv.kind not in ('ACTIVATION','RENEWAL') or inv.plan_id is null then return 'no_subscription_change'; end if;
  select * into plan from public.subscription_plans where id = inv.plan_id;
  select * into s from public.organization_subscriptions where organization_id = inv.organization_id for update;
  if found and s.status in ('ACTIVE','PAST_DUE') and s.plan_id = inv.plan_id and s.billing_interval = inv.billing_interval
     and s.period_end is not null and inv.kind = 'RENEWAL' then
    start_at := greatest(s.period_end, coalesce(inv.period_start, s.period_end));
  else
    start_at := now();
  end if;
  if not found then
    insert into public.organization_subscriptions(organization_id, plan_id, status, billing_interval, period_start, period_end, renewal_at, price_minor, price_currency)
    values (inv.organization_id, inv.plan_id, 'ACTIVE', inv.billing_interval, start_at, start_at + private.interval_of(inv.billing_interval),
      start_at + private.interval_of(inv.billing_interval), inv.subtotal_minor, inv.currency);
  else
    update public.organization_subscriptions set plan_id = inv.plan_id, billing_interval = inv.billing_interval, status = 'ACTIVE',
      price_minor = (select coalesce(sum(l.amount_minor), 0) from private.billing_invoice_lines l where l.invoice_id = inv.id and l.kind = 'PLAN'),
      price_currency = inv.currency,
      period_start = start_at, period_end = start_at + private.interval_of(inv.billing_interval),
      renewal_at = case when cancel_at_period_end then null else start_at + private.interval_of(inv.billing_interval) end,
      grace_until = null, paused_at = null, cancelled_at = null, cancellation_reason = null,
      pending_plan_id = null, pending_interval = null, updated_at = now()
    where organization_id = inv.organization_id;
  end if;
  -- Consume one coupon cycle for repeating discounts.
  if inv.coupon_id is not null then
    update private.billing_coupon_redemptions set remaining_cycles = greatest(remaining_cycles - 1, 0),
      active = case when remaining_cycles is not null and remaining_cycles - 1 <= 0 then false else active end
     where coupon_id = inv.coupon_id and organization_id = inv.organization_id;
  end if;
  return 'subscription_activated';
end$$;

create function private.compute_invoice_totals(p_invoice uuid) returns void language plpgsql security definer set search_path = '' as $$
declare inv private.billing_invoices; sub bigint; disc bigint := 0; c private.billing_coupons; base bigint; tax bigint := 0;
  tax_on boolean; bps integer; incl boolean; lbl text;
begin
  select * into inv from private.billing_invoices where id = p_invoice for update;
  select coalesce(sum(amount_minor), 0) into sub from private.billing_invoice_lines where invoice_id = p_invoice;
  if sub < 0 then raise exception 'Invoice subtotal cannot be negative; use a credit note' using errcode = '22023'; end if;
  if inv.coupon_id is not null then
    select * into c from private.billing_coupons where id = inv.coupon_id;
    disc := case c.kind when 'PERCENT' then (sub * c.percent_bps) / 10000
      else case when c.currency = inv.currency then least(c.amount_minor, sub) else 0 end end;
  end if;
  base := sub - disc;
  tax_on := coalesce((private.setting('tax','enabled'))::boolean, false);
  bps := case when tax_on then coalesce((private.setting('tax','rate_bps'))::integer, 0) else 0 end;
  incl := coalesce((private.setting('tax','inclusive'))::boolean, false);
  lbl := coalesce(private.setting('tax','label') #>> '{}', 'Tax');
  if bps > 0 then
    -- Half-up rounding in minor units.
    tax := case when incl then base - ((base * 10000 * 2 + (10000 + bps)) / (2 * (10000 + bps)))
                else (base * bps * 2 + 10000) / 20000 end;
  end if;
  update private.billing_invoices set subtotal_minor = sub, discount_minor = disc, tax_minor = tax,
    total_minor = base + case when incl then 0 else tax end, tax_rate_bps = bps, tax_inclusive = incl, tax_label = case when bps > 0 then lbl end
   where id = p_invoice;
end$$;

create function private.create_subscription_invoice(p_org uuid, p_kind text, p_plan uuid, p_interval text, p_test boolean,
  p_period_start timestamptz, p_price bigint default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare plan public.subscription_plans; inv uuid; price bigint; red private.billing_coupon_redemptions; c private.billing_coupons; coupon uuid;
begin
  select * into plan from public.subscription_plans where id = p_plan;
  if not found or plan.plan_type <> 'PAID' then raise exception 'A paid plan is required for an invoice' using errcode = '22023'; end if;
  if p_interval not in ('MONTHLY','YEARLY') then raise exception 'Choose monthly or yearly billing' using errcode = '22023'; end if;
  price := coalesce(p_price, private.plan_price(p_plan, p_interval));
  if price is null then raise exception 'This plan has no approved price for the selected interval' using errcode = '22023'; end if;
  select r.* into red from private.billing_coupon_redemptions r where r.organization_id = p_org and r.active;
  if found then
    select * into c from private.billing_coupons where id = red.coupon_id;
    if c.active
       and (c.applies_to_interval = 'ANY' or c.applies_to_interval = p_interval)
       and (cardinality(c.eligible_plan_ids) = 0 or p_plan = any(c.eligible_plan_ids))
       and (red.remaining_cycles is null or red.remaining_cycles > 0) then coupon := c.id; end if;
  end if;
  insert into private.billing_invoices(organization_id, kind, test_mode, currency, plan_id, billing_interval, coupon_id, period_start, period_end, created_by)
  values (p_org, p_kind, p_test, plan.currency, p_plan, p_interval, coupon, p_period_start, p_period_start + private.interval_of(p_interval), auth.uid())
  returning id into inv;
  insert into private.billing_invoice_lines(invoice_id, position, kind, description, quantity, unit_minor, amount_minor, period_start, period_end)
  values (inv, 1, 'PLAN', plan.name || ' — ' || initcap(lower(p_interval)) || ' subscription', 1, price, price, p_period_start, p_period_start + private.interval_of(p_interval));
  perform private.compute_invoice_totals(inv);
  return inv;
end$$;

create function private.issue_invoice(p_invoice uuid) returns text language plpgsql security definer set search_path = '' as $$
declare inv private.billing_invoices; num text; prefix text; o public.organizations; prof private.platform_business_profiles; owner_email text; general jsonb; tax jsonb;
begin
  select * into inv from private.billing_invoices where id = p_invoice for update;
  if not found then raise exception 'Invoice not found' using errcode = '22023'; end if;
  if inv.status <> 'DRAFT' then return inv.number; end if;
  if not exists (select 1 from private.billing_invoice_lines where invoice_id = p_invoice) then
    raise exception 'Add at least one line before issuing' using errcode = '22023'; end if;
  perform private.compute_invoice_totals(p_invoice);
  select * into inv from private.billing_invoices where id = p_invoice;
  prefix := coalesce(private.setting('billing','invoice_prefix') #>> '{}', 'ZY');
  if inv.test_mode then prefix := 'TEST-' || prefix; end if;
  num := prefix || '-' || to_char(now() at time zone 'Asia/Karachi', 'YYYY') || '-' ||
    lpad(private.next_number((case when inv.test_mode then 'test-invoice-' else 'invoice-' end) || to_char(now() at time zone 'Asia/Karachi', 'YYYY'))::text, 6, '0');
  select * into o from public.organizations where id = inv.organization_id;
  select * into prof from private.platform_business_profiles where organization_id = inv.organization_id;
  select email into owner_email from auth.users where id = o.created_by;
  select value into general from private.platform_settings where section = 'general';
  select value into tax from private.platform_settings where section = 'tax';
  update private.billing_invoices set number = num, status = 'ISSUED', issue_date = now(),
    due_date = now() + make_interval(days => coalesce((private.setting('billing','invoice_due_days'))::integer, 7)),
    seller = jsonb_build_object('name', coalesce(general->>'legal_name', general->>'platform_name', 'ZYRO'), 'address', general->>'address',
      'email', general->>'support_email', 'website', general->>'website', 'tax_registration', nullif(tax->>'registration_number','')),
    customer = jsonb_build_object('name', o.name, 'organization_id', o.id, 'email', coalesce(prof.billing_email, owner_email),
      'contact', prof.billing_contact, 'address', prof.address, 'country', prof.country, 'tax_id', prof.tax_id)
   where id = p_invoice;
  return num;
end$$;
revoke all on function private.interval_of(text), private.plan_price(uuid,text), private.subscription_price_snapshot(),
  private.monthly_invoice_limit(), private.subscription_mrr(text,text,bigint), private.track_mrr(), private.next_number(text),
  private.invoice_settle_status(uuid), private.apply_paid_invoice(uuid), private.compute_invoice_totals(uuid),
  private.create_subscription_invoice(uuid,text,uuid,text,boolean,timestamptz,bigint), private.issue_invoice(uuid),
  private.invoice_immutable(), private.invoice_line_guard(), private.record_plan_price() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 9. Plan management RPCs
-- ---------------------------------------------------------------------------
create function public.platform_save_plan(p_id uuid, p_plan jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare result uuid; f record; kind text; monthly bigint; yearly bigint; custom boolean; prev public.subscription_plans; allowed text[] := array[
  'pos','catalog','inventory','purchasing','branches','staff','products','monthly_invoices','storage_mb','reports_standard','reports_advanced','multi_branch','analytics','priority_support'];
begin
  perform private.platform_require('plans.write');
  if jsonb_typeof(p_plan) is distinct from 'object' then raise exception 'Invalid plan' using errcode = '22023'; end if;
  kind := coalesce(p_plan->>'plan_type', 'PAID');
  custom := coalesce((p_plan->>'custom_pricing')::boolean, false);
  monthly := (p_plan->>'monthly_price_minor')::bigint; yearly := (p_plan->>'yearly_price_minor')::bigint;
  if kind not in ('FREE','PAID') then raise exception 'Invalid plan type' using errcode = '22023'; end if;
  if kind = 'FREE' then monthly := 0; yearly := 0; custom := false; end if;
  if custom then monthly := null; yearly := null; end if;
  if p_plan->>'name' is null or length(btrim(p_plan->>'name')) not between 1 and 120 then raise exception 'Plan name is required' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_plan->'features','{}'::jsonb)) <> 'object' then raise exception 'Invalid features' using errcode = '22023'; end if;
  if p_id is null then
    insert into public.subscription_plans(name, code, description, plan_type, monthly_price_minor, yearly_price_minor, currency, active,
      display_order, visibility, custom_pricing)
    values (btrim(p_plan->>'name'), nullif(lower(btrim(p_plan->>'code')),''), coalesce(p_plan->>'description',''), kind, monthly, yearly,
      coalesce(upper(p_plan->>'currency'),'PKR'), coalesce((p_plan->>'active')::boolean,false), coalesce((p_plan->>'display_order')::integer,0),
      coalesce(p_plan->>'visibility','PUBLIC'), custom)
    returning id into result;
  else
    select * into prev from public.subscription_plans where id = p_id for update;
    if not found then raise exception 'Plan not found' using errcode = '22023'; end if;
    if prev.archived_at is not null and coalesce((p_plan->>'active')::boolean,false) then raise exception 'Restore the plan before publishing it' using errcode = '22023'; end if;
    if prev.plan_type <> kind and (exists(select 1 from public.organization_subscriptions where plan_id = p_id)
       or exists(select 1 from public.trial_configuration where plan_id = p_id)) then
      raise exception 'Assigned or trial plan type cannot change' using errcode = '22023'; end if;
    if not coalesce((p_plan->>'active')::boolean,false) and exists(select 1 from public.trial_configuration where plan_id = p_id and enabled) then
      raise exception 'This plan is used for trials; choose another trial plan first' using errcode = '22023'; end if;
    update public.subscription_plans set name = btrim(p_plan->>'name'), code = nullif(lower(btrim(p_plan->>'code')),''),
      description = coalesce(p_plan->>'description',''), plan_type = kind, monthly_price_minor = monthly, yearly_price_minor = yearly,
      currency = coalesce(upper(p_plan->>'currency'),'PKR'), active = coalesce((p_plan->>'active')::boolean,false),
      display_order = coalesce((p_plan->>'display_order')::integer,0), visibility = coalesce(p_plan->>'visibility','PUBLIC'),
      custom_pricing = custom, updated_at = now()
    where id = p_id returning id into result;
  end if;
  for f in select * from jsonb_each(coalesce(p_plan->'features','{}'::jsonb)) loop
    if not f.key = any(allowed) then raise exception 'Unknown feature %', f.key using errcode = '22023'; end if;
  end loop;
  -- Replace only rows that changed so the feature audit trail stays meaningful.
  delete from public.plan_features where plan_id = result and not (feature in (select jsonb_object_keys(coalesce(p_plan->'features','{}'::jsonb))));
  insert into public.plan_features(plan_id, feature, enabled, limit_value)
    select result, key, coalesce((value->>'enabled')::boolean, false), nullif(value->>'limit','')::integer
    from jsonb_each(coalesce(p_plan->'features','{}'::jsonb))
  on conflict (plan_id, feature) do update set enabled = excluded.enabled, limit_value = excluded.limit_value
    where (public.plan_features.enabled, public.plan_features.limit_value) is distinct from (excluded.enabled, excluded.limit_value);
  return result;
exception when unique_violation then
  raise exception 'Another plan already uses this identifier' using errcode = '23505';
end$$;

create function public.platform_duplicate_plan(p_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare src public.subscription_plans; result uuid;
begin
  perform private.platform_require('plans.write');
  select * into src from public.subscription_plans where id = p_id;
  if not found then raise exception 'Plan not found' using errcode = '22023'; end if;
  insert into public.subscription_plans(name, description, plan_type, monthly_price_minor, yearly_price_minor, currency, active, display_order, visibility, custom_pricing)
  values (left(src.name || ' (copy)', 120), src.description, src.plan_type, src.monthly_price_minor, src.yearly_price_minor, src.currency,
    false, src.display_order + 1, 'HIDDEN', src.custom_pricing) returning id into result;
  insert into public.plan_features(plan_id, feature, enabled, limit_value) select result, feature, enabled, limit_value from public.plan_features where plan_id = p_id;
  return result;
end$$;

create function public.platform_archive_plan(p_id uuid, p_archive boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.platform_require('plans.write');
  if p_archive and exists (select 1 from public.trial_configuration where plan_id = p_id and enabled) then
    raise exception 'This plan is used for trials; choose another trial plan first' using errcode = '22023'; end if;
  update public.subscription_plans set archived_at = case when p_archive then now() else null end,
    active = case when p_archive then false else active end, updated_at = now() where id = p_id;
  if not found then raise exception 'Plan not found' using errcode = '22023'; end if;
  perform private.platform_log(case when p_archive then 'plan.archived' else 'plan.restored' end, 'plan', p_id, null, 'notice', null, '{}'::jsonb);
end$$;

create function public.platform_plan_catalog() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.platform_require('plans.read');
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id', p.id, 'name', p.name, 'code', p.code, 'description', p.description, 'plan_type', p.plan_type,
    'monthly_price_minor', p.monthly_price_minor, 'yearly_price_minor', p.yearly_price_minor, 'currency', p.currency,
    'active', p.active, 'visibility', p.visibility, 'custom_pricing', p.custom_pricing, 'archived_at', p.archived_at,
    'display_order', p.display_order, 'created_at', p.created_at, 'updated_at', p.updated_at,
    'features', coalesce((select jsonb_object_agg(f.feature, jsonb_build_object('enabled', f.enabled, 'limit', f.limit_value)) from public.plan_features f where f.plan_id = p.id), '{}'::jsonb),
    'subscribers', (select count(*) from public.organization_subscriptions s where s.plan_id = p.id and s.status in ('TRIALING','ACTIVE','PAST_DUE','PAUSED')),
    'mrr_minor', (select coalesce(sum(private.subscription_mrr(s.status, s.billing_interval, s.price_minor)), 0) from public.organization_subscriptions s where s.plan_id = p.id),
    'price_history', coalesce((select jsonb_agg(jsonb_build_object('monthly', h.monthly_price_minor, 'yearly', h.yearly_price_minor, 'currency', h.currency, 'at', h.effective_at) order by h.effective_at desc)
       from (select * from private.plan_price_history h where h.plan_id = p.id order by effective_at desc limit 10) h), '[]'::jsonb)
  ) order by p.archived_at nulls first, p.display_order, p.name) from public.subscription_plans p), '[]'::jsonb);
end$$;
revoke all on function public.platform_save_plan(uuid,jsonb), public.platform_duplicate_plan(uuid), public.platform_archive_plan(uuid,boolean),
  public.platform_plan_catalog() from public, anon, service_role;
grant execute on function public.platform_save_plan(uuid,jsonb), public.platform_duplicate_plan(uuid), public.platform_archive_plan(uuid,boolean),
  public.platform_plan_catalog() to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Subscription lifecycle RPCs
-- ---------------------------------------------------------------------------
create function public.platform_preview_plan_change(p_org uuid, p_plan uuid, p_interval text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.organization_subscriptions; new_price bigint; remaining numeric; total numeric; credit bigint := 0; charge bigint := 0; target public.subscription_plans;
begin
  perform private.platform_require('subscriptions.read');
  select * into s from public.organization_subscriptions where organization_id = p_org;
  select * into target from public.subscription_plans where id = p_plan;
  if not found then raise exception 'Plan not found' using errcode = '22023'; end if;
  new_price := private.plan_price(p_plan, p_interval);
  if s.status = 'ACTIVE' and s.billing_interval in ('MONTHLY','YEARLY') and s.period_end > now() and p_interval in ('MONTHLY','YEARLY') and p_interval = s.billing_interval then
    remaining := extract(epoch from s.period_end - now()); total := extract(epoch from s.period_end - s.period_start);
    credit := round(coalesce(s.price_minor,0) * remaining / total); charge := round(coalesce(new_price,0) * remaining / total);
  end if;
  return jsonb_build_object('current_plan', s.plan_id, 'current_price_minor', s.price_minor, 'new_price_minor', new_price,
    'currency', target.currency, 'credit_minor', credit, 'charge_minor', charge, 'net_minor', charge - credit,
    'requires_payment', target.plan_type = 'PAID' and not (s.status = 'ACTIVE' and s.billing_interval = p_interval and s.period_end > now()),
    'period_end', s.period_end);
end$$;

create function public.platform_change_subscription_plan(p_org uuid, p_plan uuid, p_interval text, p_timing text, p_reason text,
  p_custom_price_minor bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.organization_subscriptions; target public.subscription_plans; inv uuid; net bigint := 0; price bigint; has_sub boolean;
begin
  perform private.platform_require('subscriptions.write');
  if p_timing not in ('IMMEDIATE','PERIOD_END') then raise exception 'Choose when the change takes effect' using errcode = '22023'; end if;
  if p_reason is null or length(btrim(p_reason)) not between 3 and 500 then raise exception 'A reason is required' using errcode = '22023'; end if;
  select * into target from public.subscription_plans where id = p_plan;
  if not found or target.archived_at is not null then raise exception 'Choose an available plan' using errcode = '22023'; end if;
  if (target.plan_type = 'FREE') <> (p_interval = 'FREE') then raise exception 'Plan type and billing interval do not match' using errcode = '22023'; end if;
  price := coalesce(p_custom_price_minor, private.plan_price(p_plan, p_interval));
  if target.plan_type = 'PAID' and price is null then raise exception 'This plan needs a price (or a custom price) for the selected interval' using errcode = '22023'; end if;
  perform 1 from public.organizations where id = p_org for update;
  if not found then raise exception 'Business not found' using errcode = '22023'; end if;
  select * into s from public.organization_subscriptions where organization_id = p_org for update;
  has_sub := found;

  -- Moving to Free: no payment required.
  if target.plan_type = 'FREE' then
    if not has_sub then
      insert into public.organization_subscriptions(organization_id, plan_id, status, billing_interval) values (p_org, p_plan, 'ACTIVE', 'FREE');
    elsif p_timing = 'PERIOD_END' and s.status = 'ACTIVE' and s.billing_interval <> 'FREE' and s.period_end > now() then
      update public.organization_subscriptions set pending_plan_id = p_plan, pending_interval = 'FREE', updated_at = now() where organization_id = p_org;
    else
      update public.organization_subscriptions set plan_id = p_plan, billing_interval = 'FREE', status = 'ACTIVE', trial_start = null, trial_end = null,
        period_start = null, period_end = null, renewal_at = null, grace_until = null, paused_at = null, cancel_at_period_end = false,
        cancelled_at = null, pending_plan_id = null, pending_interval = null, price_minor = 0, updated_at = now() where organization_id = p_org;
    end if;
    perform private.platform_log('subscription.plan_changed', 'subscription', p_org, p_org, 'notice', p_reason,
      jsonb_build_object('previous_plan', s.plan_id, 'plan', p_plan, 'interval', p_interval, 'timing', p_timing));
    return jsonb_build_object('result', case when has_sub and p_timing = 'PERIOD_END' and s.status = 'ACTIVE' and s.billing_interval <> 'FREE' and s.period_end > now() then 'scheduled' else 'applied' end);
  end if;

  -- Paid plan with an active paid period on the same interval: change now (prorated) or at period end.
  if has_sub and s.status = 'ACTIVE' and s.billing_interval = p_interval and s.period_end > now() then
    if p_timing = 'PERIOD_END' then
      update public.organization_subscriptions set pending_plan_id = p_plan, pending_interval = p_interval, updated_at = now() where organization_id = p_org;
      perform private.platform_log('subscription.change_scheduled', 'subscription', p_org, p_org, 'notice', p_reason,
        jsonb_build_object('previous_plan', s.plan_id, 'plan', p_plan, 'interval', p_interval));
      return jsonb_build_object('result', 'scheduled');
    end if;
    net := round(price * extract(epoch from s.period_end - now()) / extract(epoch from s.period_end - s.period_start)) -
           round(coalesce(s.price_minor,0) * extract(epoch from s.period_end - now()) / extract(epoch from s.period_end - s.period_start));
    update public.organization_subscriptions set plan_id = p_plan, price_minor = price, pending_plan_id = null, pending_interval = null, updated_at = now()
     where organization_id = p_org;
    if net > 0 and coalesce((private.setting('billing','proration'))::boolean, true) then
      insert into private.billing_invoices(organization_id, kind, currency, plan_id, billing_interval, period_start, period_end, created_by)
      values (p_org, 'PRORATION', target.currency, p_plan, p_interval, now(), s.period_end, auth.uid()) returning id into inv;
      insert into private.billing_invoice_lines(invoice_id, position, kind, description, quantity, unit_minor, amount_minor, period_start, period_end)
      values (inv, 1, 'PRORATION', 'Proration: upgrade to ' || target.name || ' for the remaining period', 1, net, net, now(), s.period_end);
      perform private.compute_invoice_totals(inv);
    end if;
    perform private.platform_log(case when price >= coalesce(s.price_minor,0) then 'subscription.upgraded' else 'subscription.downgraded' end,
      'subscription', p_org, p_org, 'notice', p_reason, jsonb_build_object('previous_plan', s.plan_id, 'plan', p_plan, 'net_proration_minor', net, 'draft_invoice', inv));
    return jsonb_build_object('result', 'applied', 'net_proration_minor', net, 'draft_invoice_id', inv);
  end if;

  -- Everything else (free/trial/expired/cancelled/interval change) becomes active only when paid.
  if has_sub then
    update public.organization_subscriptions set pending_plan_id = p_plan, pending_interval = p_interval, updated_at = now() where organization_id = p_org;
  end if;
  inv := private.create_subscription_invoice(p_org, 'ACTIVATION', p_plan, p_interval, false,
    case when has_sub and s.status = 'ACTIVE' and s.period_end > now() then s.period_end else now() end, p_custom_price_minor);
  perform private.platform_log('subscription.change_pending_payment', 'subscription', p_org, p_org, 'notice', p_reason,
    jsonb_build_object('previous_plan', s.plan_id, 'plan', p_plan, 'interval', p_interval, 'draft_invoice', inv));
  return jsonb_build_object('result', 'pending_payment', 'draft_invoice_id', inv);
end$$;

create function public.platform_subscription_action(p_org uuid, p_action text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.organization_subscriptions; ev text; sev text := 'notice';
begin
  perform private.platform_require('subscriptions.write');
  if p_action not in ('PAUSE','RESUME','CANCEL_NOW','CANCEL_AT_PERIOD_END','UNDO_CANCEL','REACTIVATE','SUSPEND','CLEAR_PENDING_CHANGE') then
    raise exception 'Unknown subscription action' using errcode = '22023'; end if;
  if p_reason is null or length(btrim(p_reason)) not between 3 and 500 then raise exception 'A reason is required' using errcode = '22023'; end if;
  select * into s from public.organization_subscriptions where organization_id = p_org for update;
  if not found then raise exception 'Subscription not found' using errcode = '22023'; end if;
  case p_action
  when 'PAUSE' then
    if s.status <> 'ACTIVE' or s.billing_interval = 'FREE' then raise exception 'Only active paid subscriptions can be paused' using errcode = '22023'; end if;
    update public.organization_subscriptions set status = 'PAUSED', paused_at = now(), renewal_at = null, updated_at = now() where organization_id = p_org;
    ev := 'subscription.paused';
  when 'RESUME' then
    if s.status <> 'PAUSED' then raise exception 'Subscription is not paused' using errcode = '22023'; end if;
    -- Paused time is added back to the paid period.
    update public.organization_subscriptions set status = 'ACTIVE', period_end = period_end + (now() - paused_at),
      renewal_at = case when cancel_at_period_end then null else period_end + (now() - paused_at) end, paused_at = null, updated_at = now()
     where organization_id = p_org;
    ev := 'subscription.resumed';
  when 'CANCEL_NOW' then
    if s.status not in ('TRIALING','ACTIVE','PAST_DUE','PAUSED') then raise exception 'Subscription cannot be cancelled from its current status' using errcode = '22023'; end if;
    update public.organization_subscriptions set status = 'CANCELLED', cancelled_at = now(), cancellation_reason = btrim(p_reason),
      renewal_at = null, paused_at = null, updated_at = now() where organization_id = p_org;
    ev := 'subscription.cancelled'; sev := 'warning';
  when 'CANCEL_AT_PERIOD_END' then
    if s.status <> 'ACTIVE' or s.billing_interval = 'FREE' then raise exception 'Only active paid subscriptions can cancel at period end' using errcode = '22023'; end if;
    update public.organization_subscriptions set cancel_at_period_end = true, cancellation_reason = btrim(p_reason), renewal_at = null, updated_at = now()
     where organization_id = p_org;
    ev := 'subscription.cancel_scheduled';
  when 'UNDO_CANCEL' then
    if not s.cancel_at_period_end then raise exception 'No scheduled cancellation' using errcode = '22023'; end if;
    update public.organization_subscriptions set cancel_at_period_end = false, cancellation_reason = null, renewal_at = period_end, updated_at = now()
     where organization_id = p_org;
    ev := 'subscription.cancel_withdrawn';
  when 'REACTIVATE' then
    if s.status not in ('CANCELLED','SUSPENDED','EXPIRED') then raise exception 'Subscription is not inactive' using errcode = '22023'; end if;
    if s.billing_interval = 'FREE' then
      update public.organization_subscriptions set status = 'ACTIVE', cancelled_at = null, cancellation_reason = null, updated_at = now() where organization_id = p_org;
    elsif s.period_end is not null and s.period_end > now() then
      update public.organization_subscriptions set status = 'ACTIVE', cancelled_at = null, cancellation_reason = null, cancel_at_period_end = false,
        renewal_at = period_end, updated_at = now() where organization_id = p_org;
    else
      raise exception 'The paid period has ended. Issue a renewal invoice; payment reactivates the subscription.' using errcode = '22023';
    end if;
    ev := 'subscription.reactivated';
  when 'SUSPEND' then
    if s.status not in ('TRIALING','ACTIVE','PAST_DUE','PAUSED') then raise exception 'Subscription cannot be suspended from its current status' using errcode = '22023'; end if;
    update public.organization_subscriptions set status = 'SUSPENDED', updated_at = now() where organization_id = p_org;
    ev := 'subscription.suspended'; sev := 'warning';
  when 'CLEAR_PENDING_CHANGE' then
    update public.organization_subscriptions set pending_plan_id = null, pending_interval = null, updated_at = now() where organization_id = p_org;
    ev := 'subscription.pending_change_cleared';
  end case;
  perform private.platform_log(ev, 'subscription', p_org, p_org, sev, p_reason, jsonb_build_object('previous_status', s.status));
  return jsonb_build_object('result', 'ok');
end$$;

create function public.platform_extend_trial(p_org uuid, p_days integer, p_reason text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare s public.organization_subscriptions; max_days integer; used integer; new_end timestamptz;
begin
  perform private.platform_require('subscriptions.write');
  if p_days is null or p_days not between 1 and 365 then raise exception 'Extension must be 1–365 days' using errcode = '22023'; end if;
  if p_reason is null or length(btrim(p_reason)) not between 3 and 500 then raise exception 'A reason is required' using errcode = '22023'; end if;
  select * into s from public.organization_subscriptions where organization_id = p_org for update;
  if not found or s.trial_end is null or s.billing_interval = 'FREE' then raise exception 'This business has no trial to extend' using errcode = '22023'; end if;
  if not (s.status = 'TRIALING' or (s.status = 'EXPIRED' and s.period_start is null)) then
    raise exception 'Only current or expired (never converted) trials can be extended' using errcode = '22023'; end if;
  max_days := coalesce((private.setting('trials','max_extension_days'))::integer, 30);
  select coalesce(sum(days), 0) into used from private.trial_extensions where organization_id = p_org;
  if used + p_days > max_days then raise exception 'Trial extensions are limited to % days in total (% used)', max_days, used using errcode = '22023'; end if;
  new_end := greatest(s.trial_end, now()) + make_interval(days => p_days);
  update public.organization_subscriptions set trial_end = new_end, status = 'TRIALING', updated_at = now() where organization_id = p_org;
  insert into private.trial_extensions(organization_id, previous_end, new_end, days, reason, extended_by)
  values (p_org, s.trial_end, new_end, p_days, btrim(p_reason), auth.uid());
  perform private.platform_log('subscription.trial_extended', 'subscription', p_org, p_org, 'notice', p_reason,
    jsonb_build_object('previous_end', s.trial_end, 'new_end', new_end, 'days', p_days));
  return new_end;
end$$;
revoke all on function public.platform_preview_plan_change(uuid,uuid,text), public.platform_change_subscription_plan(uuid,uuid,text,text,text,bigint),
  public.platform_subscription_action(uuid,text,text), public.platform_extend_trial(uuid,integer,text) from public, anon, service_role;
grant execute on function public.platform_preview_plan_change(uuid,uuid,text), public.platform_change_subscription_plan(uuid,uuid,text,text,text,bigint),
  public.platform_subscription_action(uuid,text,text), public.platform_extend_trial(uuid,integer,text) to authenticated;

-- Audit trial configuration with the actor's reason-bearing log as well (existing trigger keeps raw history).

-- ---------------------------------------------------------------------------
-- 11. Coupon RPCs
-- ---------------------------------------------------------------------------
create function public.platform_save_coupon(p_id uuid, p_coupon jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare result uuid; plans uuid[];
begin
  perform private.platform_require('billing.write');
  if jsonb_typeof(p_coupon) is distinct from 'object' then raise exception 'Invalid coupon' using errcode = '22023'; end if;
  select coalesce(array_agg(value::uuid), '{}') into plans from jsonb_array_elements_text(coalesce(p_coupon->'eligible_plan_ids','[]'::jsonb));
  if p_id is null then
    insert into private.billing_coupons(code, description, kind, percent_bps, amount_minor, currency, duration, duration_cycles, applies_to_interval,
      eligible_plan_ids, max_redemptions, expires_at, active, created_by)
    values (upper(btrim(p_coupon->>'code')), coalesce(p_coupon->>'description',''), p_coupon->>'kind', (p_coupon->>'percent_bps')::integer,
      (p_coupon->>'amount_minor')::bigint, nullif(upper(p_coupon->>'currency'),''), p_coupon->>'duration', (p_coupon->>'duration_cycles')::integer,
      coalesce(p_coupon->>'applies_to_interval','ANY'), plans, (p_coupon->>'max_redemptions')::integer, (p_coupon->>'expires_at')::timestamptz,
      coalesce((p_coupon->>'active')::boolean, true), auth.uid()) returning id into result;
    perform private.platform_log('coupon.created', 'coupon', result, null, 'notice', null, p_coupon);
  else
    -- Commercial terms are fixed once created; only availability fields can change.
    update private.billing_coupons set description = coalesce(p_coupon->>'description', description),
      max_redemptions = (p_coupon->>'max_redemptions')::integer, expires_at = (p_coupon->>'expires_at')::timestamptz,
      active = coalesce((p_coupon->>'active')::boolean, active) where id = p_id returning id into result;
    if result is null then raise exception 'Coupon not found' using errcode = '22023'; end if;
    perform private.platform_log('coupon.updated', 'coupon', result, null, 'info', null, p_coupon);
  end if;
  return result;
exception when unique_violation then raise exception 'This coupon code already exists' using errcode = '23505';
  when check_violation then raise exception 'Check the coupon values (code format, discount and duration)' using errcode = '22023';
end$$;

create function public.platform_apply_coupon(p_org uuid, p_code text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare c private.billing_coupons;
begin
  perform private.platform_require('billing.write');
  select * into c from private.billing_coupons where code = upper(btrim(p_code)) for update;
  if not found or not c.active then raise exception 'Coupon not found or inactive' using errcode = '22023'; end if;
  if c.expires_at is not null and c.expires_at <= now() then raise exception 'Coupon has expired' using errcode = '22023'; end if;
  if c.max_redemptions is not null and c.redemptions >= c.max_redemptions then raise exception 'Coupon redemption limit reached' using errcode = '22023'; end if;
  if not exists (select 1 from public.organizations where id = p_org) then raise exception 'Business not found' using errcode = '22023'; end if;
  update private.billing_coupon_redemptions set active = false where organization_id = p_org and active;
  insert into private.billing_coupon_redemptions(coupon_id, organization_id, remaining_cycles, active, applied_by)
  values (c.id, p_org, case c.duration when 'ONCE' then 1 when 'REPEATING' then c.duration_cycles end, true, auth.uid())
  on conflict (coupon_id, organization_id) do nothing;
  if not found then raise exception 'This coupon was already used by the business' using errcode = '22023'; end if;
  update private.billing_coupons set redemptions = redemptions + 1 where id = c.id;
  perform private.platform_log('coupon.applied', 'subscription', p_org, p_org, 'notice', p_reason, jsonb_build_object('code', c.code));
end$$;

create function public.platform_remove_coupon(p_org uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.platform_require('billing.write');
  update private.billing_coupon_redemptions set active = false where organization_id = p_org and active;
  if not found then raise exception 'No active coupon' using errcode = '22023'; end if;
  perform private.platform_log('coupon.removed', 'subscription', p_org, p_org, 'notice', p_reason, '{}'::jsonb);
end$$;
revoke all on function public.platform_save_coupon(uuid,jsonb), public.platform_apply_coupon(uuid,text,text), public.platform_remove_coupon(uuid,text) from public, anon, service_role;
grant execute on function public.platform_save_coupon(uuid,jsonb), public.platform_apply_coupon(uuid,text,text), public.platform_remove_coupon(uuid,text) to authenticated;

-- ---------------------------------------------------------------------------
-- 12. Invoice RPCs
-- ---------------------------------------------------------------------------
create function public.platform_create_invoice(p_org uuid, p_invoice jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare kind text; s public.organization_subscriptions; inv uuid; line jsonb; pos integer := 0; cur text; test boolean; plan uuid; intv text;
begin
  perform private.platform_require('billing.write');
  if jsonb_typeof(p_invoice) is distinct from 'object' then raise exception 'Invalid invoice' using errcode = '22023'; end if;
  kind := coalesce(p_invoice->>'kind', 'RENEWAL'); test := coalesce((p_invoice->>'test_mode')::boolean, false);
  if not exists (select 1 from public.organizations where id = p_org) then raise exception 'Business not found' using errcode = '22023'; end if;
  select * into s from public.organization_subscriptions where organization_id = p_org;
  if kind in ('RENEWAL','ACTIVATION') then
    plan := coalesce((p_invoice->>'plan_id')::uuid, s.pending_plan_id, s.plan_id);
    intv := coalesce(p_invoice->>'interval', s.pending_interval, s.billing_interval);
    if plan is null then raise exception 'Choose a plan' using errcode = '22023'; end if;
    if kind = 'RENEWAL' and (s.organization_id is null or s.billing_interval = 'FREE') then raise exception 'Renewals need a paid subscription' using errcode = '22023'; end if;
    inv := private.create_subscription_invoice(p_org, kind, plan, intv, test,
      case when kind = 'RENEWAL' and s.period_end is not null then s.period_end else now() end,
      case when kind = 'RENEWAL' and plan = s.plan_id and intv = s.billing_interval then s.price_minor else (p_invoice->>'price_minor')::bigint end);
  elsif kind = 'MANUAL' then
    cur := coalesce(upper(p_invoice->>'currency'), 'PKR');
    if jsonb_typeof(p_invoice->'lines') <> 'array' or jsonb_array_length(p_invoice->'lines') not between 1 and 50 then
      raise exception 'Add between 1 and 50 lines' using errcode = '22023'; end if;
    insert into private.billing_invoices(organization_id, kind, test_mode, currency, notes, created_by)
    values (p_org, 'MANUAL', test, cur, nullif(p_invoice->>'notes',''), auth.uid()) returning id into inv;
    for line in select * from jsonb_array_elements(p_invoice->'lines') loop
      pos := pos + 1;
      insert into private.billing_invoice_lines(invoice_id, position, kind, description, quantity, unit_minor, amount_minor)
      values (inv, pos, 'ADJUSTMENT', btrim(line->>'description'), (line->>'quantity')::integer, (line->>'unit_minor')::bigint,
        (line->>'quantity')::integer * (line->>'unit_minor')::bigint);
    end loop;
    perform private.compute_invoice_totals(inv);
  else
    raise exception 'Unknown invoice kind' using errcode = '22023';
  end if;
  perform private.platform_log('invoice.draft_created', 'invoice', inv, p_org, 'info', null, jsonb_build_object('kind', kind, 'test_mode', test));
  return inv;
end$$;

create function public.platform_invoice_action(p_invoice uuid, p_action text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare inv private.billing_invoices; num text;
begin
  perform private.platform_require('billing.write');
  select * into inv from private.billing_invoices where id = p_invoice for update;
  if not found then raise exception 'Invoice not found' using errcode = '22023'; end if;
  if p_action = 'ISSUE' then
    num := private.issue_invoice(p_invoice);
    perform private.platform_log('invoice.issued', 'invoice', p_invoice, inv.organization_id, 'notice', null, jsonb_build_object('number', num, 'test_mode', inv.test_mode));
    return jsonb_build_object('number', num);
  elsif p_action = 'DELETE_DRAFT' then
    if inv.status <> 'DRAFT' then raise exception 'Only drafts can be discarded' using errcode = '22023'; end if;
    delete from private.billing_invoice_lines where invoice_id = p_invoice;
    delete from private.billing_invoices where id = p_invoice;
    perform private.platform_log('invoice.draft_discarded', 'invoice', p_invoice, inv.organization_id, 'info', p_reason, '{}'::jsonb);
    return jsonb_build_object('result', 'deleted');
  elsif p_action = 'VOID' then
    if inv.status in ('DRAFT','VOID') then raise exception 'Only issued invoices can be voided' using errcode = '22023'; end if;
    if inv.amount_paid_minor > 0 then raise exception 'Invoices with payments cannot be voided; issue a credit note or refund' using errcode = '22023'; end if;
    if p_reason is null or length(btrim(p_reason)) not between 3 and 500 then raise exception 'A reason is required' using errcode = '22023'; end if;
    update private.billing_invoices set status = 'VOID', voided_at = now(), void_reason = btrim(p_reason) where id = p_invoice;
    perform private.platform_log('invoice.voided', 'invoice', p_invoice, inv.organization_id, 'warning', p_reason, jsonb_build_object('number', inv.number));
    return jsonb_build_object('result', 'voided');
  elsif p_action = 'MARK_SENT' then
    if inv.status = 'DRAFT' then raise exception 'Issue the invoice first' using errcode = '22023'; end if;
    perform private.platform_log('invoice.sent', 'invoice', p_invoice, inv.organization_id, 'info', p_reason, jsonb_build_object('number', inv.number));
    return jsonb_build_object('result', 'logged');
  end if;
  raise exception 'Unknown invoice action' using errcode = '22023';
end$$;

create function public.platform_issue_credit_note(p_invoice uuid, p_amount_minor bigint, p_reason text) returns text
language plpgsql security definer set search_path = '' as $$
declare inv private.billing_invoices; num text;
begin
  perform private.platform_require('billing.write');
  select * into inv from private.billing_invoices where id = p_invoice for update;
  if not found or inv.status in ('DRAFT','VOID') then raise exception 'Credit notes need an issued invoice' using errcode = '22023'; end if;
  if p_amount_minor is null or p_amount_minor < 1 or p_amount_minor > inv.total_minor - inv.amount_credited_minor - inv.amount_paid_minor then
    raise exception 'Credit cannot exceed the outstanding balance' using errcode = '22023'; end if;
  if p_reason is null or length(btrim(p_reason)) not between 3 and 500 then raise exception 'A reason is required' using errcode = '22023'; end if;
  num := (case when inv.test_mode then 'TEST-CN-' else 'CN-' end) || to_char(now() at time zone 'Asia/Karachi', 'YYYY') || '-' ||
    lpad(private.next_number((case when inv.test_mode then 'test-credit-' else 'credit-' end) || to_char(now() at time zone 'Asia/Karachi','YYYY'))::text, 6, '0');
  insert into private.billing_credit_notes(number, invoice_id, amount_minor, reason, created_by) values (num, p_invoice, p_amount_minor, btrim(p_reason), auth.uid());
  update private.billing_invoices set amount_credited_minor = amount_credited_minor + p_amount_minor where id = p_invoice;
  perform private.invoice_settle_status(p_invoice);
  perform private.apply_paid_invoice(p_invoice);
  perform private.platform_log('invoice.credit_note_issued', 'invoice', p_invoice, inv.organization_id, 'notice', p_reason,
    jsonb_build_object('credit_note', num, 'amount_minor', p_amount_minor));
  return num;
end$$;

-- Owner attests that an external (bank/cash) payment was independently verified.
create function public.platform_record_offline_payment(p_invoice uuid, p_amount_minor bigint, p_method text, p_reference text,
  p_received_at timestamptz, p_confirmation text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare inv private.billing_invoices; pay uuid; outcome text;
begin
  perform private.platform_require('billing.write');
  select * into inv from private.billing_invoices where id = p_invoice for update;
  if not found or inv.status not in ('ISSUED','PARTIALLY_PAID','OVERDUE') then raise exception 'Invoice is not open for payment' using errcode = '22023'; end if;
  if inv.test_mode then raise exception 'Test invoices accept sandbox payments only' using errcode = '22023'; end if;
  if p_confirmation is distinct from inv.number then raise exception 'Type the invoice number to confirm verification' using errcode = '22023'; end if;
  if p_method not in ('BANK_TRANSFER','CASH','CHEQUE','OTHER') then raise exception 'Choose a payment method' using errcode = '22023'; end if;
  if p_reference is null or length(btrim(p_reference)) not between 3 and 120 then raise exception 'Enter the external reference' using errcode = '22023'; end if;
  if p_amount_minor is null or p_amount_minor < 1 or p_amount_minor > inv.total_minor - inv.amount_paid_minor - inv.amount_credited_minor then
    raise exception 'Amount must be between 1 and the outstanding balance' using errcode = '22023'; end if;
  if p_received_at is null or p_received_at > now() + interval '1 day' then raise exception 'Enter when the payment was received' using errcode = '22023'; end if;
  insert into private.billing_payments(invoice_id, organization_id, gateway, environment, method, status, amount_minor, currency, external_reference,
    received_at, succeeded_at, created_by)
  values (p_invoice, inv.organization_id, 'OFFLINE', 'OFFLINE', p_method, 'SUCCEEDED', p_amount_minor, inv.currency, btrim(p_reference),
    p_received_at, now(), auth.uid()) returning id into pay;
  update private.billing_invoices set amount_paid_minor = amount_paid_minor + p_amount_minor where id = p_invoice;
  perform private.invoice_settle_status(p_invoice);
  outcome := private.apply_paid_invoice(p_invoice);
  perform private.platform_log('payment.offline_recorded', 'payment', pay, inv.organization_id, 'notice', null,
    jsonb_build_object('invoice', inv.number, 'amount_minor', p_amount_minor, 'currency', inv.currency, 'method', p_method, 'outcome', outcome));
  return jsonb_build_object('payment_id', pay, 'outcome', outcome);
exception when unique_violation then raise exception 'This external reference is already recorded for the method' using errcode = '23505';
end$$;

-- Records a refund that was completed outside ZYRO (offline payments only).
create function public.platform_record_refund(p_payment uuid, p_amount_minor bigint, p_reason text, p_reference text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare pay private.billing_payments; ref uuid;
begin
  perform private.platform_require('billing.write');
  select * into pay from private.billing_payments where id = p_payment for update;
  if not found or pay.status not in ('SUCCEEDED','PARTIALLY_REFUNDED') then raise exception 'Only settled payments can be refunded' using errcode = '22023'; end if;
  if pay.gateway <> 'OFFLINE' then raise exception 'Gateway refunds are not available in the sandbox integration' using errcode = '22023'; end if;
  if p_amount_minor is null or p_amount_minor < 1 or p_amount_minor > pay.amount_minor - pay.refunded_minor then
    raise exception 'Refund cannot exceed the refundable amount' using errcode = '22023'; end if;
  if p_reason is null or length(btrim(p_reason)) not between 3 and 500 then raise exception 'A reason is required' using errcode = '22023'; end if;
  insert into private.billing_refunds(payment_id, amount_minor, reason, external_reference, created_by)
  values (p_payment, p_amount_minor, btrim(p_reason), nullif(btrim(p_reference),''), auth.uid()) returning id into ref;
  update private.billing_payments set refunded_minor = refunded_minor + p_amount_minor,
    status = case when refunded_minor + p_amount_minor = amount_minor then 'REFUNDED' else 'PARTIALLY_REFUNDED' end, updated_at = now()
   where id = p_payment;
  perform private.platform_log('payment.refund_recorded', 'payment', p_payment, pay.organization_id, 'warning', p_reason,
    jsonb_build_object('amount_minor', p_amount_minor, 'currency', pay.currency));
  return ref;
end$$;
revoke all on function public.platform_create_invoice(uuid,jsonb), public.platform_invoice_action(uuid,text,text),
  public.platform_issue_credit_note(uuid,bigint,text), public.platform_record_offline_payment(uuid,bigint,text,text,timestamptz,text),
  public.platform_record_refund(uuid,bigint,text,text) from public, anon, service_role;
grant execute on function public.platform_create_invoice(uuid,jsonb), public.platform_invoice_action(uuid,text,text),
  public.platform_issue_credit_note(uuid,bigint,text), public.platform_record_offline_payment(uuid,bigint,text,text,timestamptz,text),
  public.platform_record_refund(uuid,bigint,text,text) to authenticated;

-- ---------------------------------------------------------------------------
-- 13. Safepay SANDBOX payment sessions and server ingestion
-- ---------------------------------------------------------------------------
-- The server stores sha256(ZYRO_BILLING_INGEST_SECRET); the secret itself stays in server env.
create function public.platform_set_ingest_key(p_sha256_hex text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.subscription_admin() then raise exception 'Platform owner required' using errcode = '42501'; end if;
  if p_sha256_hex !~ '^[0-9a-f]{64}$' then raise exception 'Invalid key digest' using errcode = '22023'; end if;
  insert into private.platform_secrets(name, sha256_hex, updated_by) values ('billing_ingest', p_sha256_hex, auth.uid())
  on conflict (name) do update set sha256_hex = excluded.sha256_hex, updated_by = excluded.updated_by, updated_at = now();
  perform private.platform_log('settings.gateway_ingest_key_registered', 'settings', null, null, 'warning', null, '{}'::jsonb);
end$$;

create function public.platform_start_gateway_payment(p_invoice uuid, p_tracker text, p_environment text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare inv private.billing_invoices; pay uuid;
begin
  perform private.platform_require('billing.write');
  if p_environment <> 'SANDBOX' then raise exception 'Only the Safepay sandbox is enabled' using errcode = '42501'; end if;
  if not coalesce((private.setting('payments','safepay_enabled'))::boolean, true) then raise exception 'The Safepay gateway is disabled in Settings' using errcode = '42501'; end if;
  select * into inv from private.billing_invoices where id = p_invoice for update;
  if not found or inv.status not in ('ISSUED','PARTIALLY_PAID','OVERDUE') then raise exception 'Invoice is not open for payment' using errcode = '22023'; end if;
  if not inv.test_mode then raise exception 'Sandbox payments are limited to TEST invoices' using errcode = '22023'; end if;
  if p_tracker !~ '^track_[A-Za-z0-9-]{8,100}$' then raise exception 'Invalid gateway tracker' using errcode = '22023'; end if;
  insert into private.billing_payments(invoice_id, organization_id, gateway, environment, method, status, amount_minor, currency, gateway_reference, created_by)
  values (p_invoice, inv.organization_id, 'SAFEPAY', 'SANDBOX', 'CARD', 'PENDING', inv.total_minor - inv.amount_paid_minor - inv.amount_credited_minor,
    inv.currency, p_tracker, auth.uid()) returning id into pay;
  perform private.platform_log('payment.sandbox_session_created', 'payment', pay, inv.organization_id, 'info', null,
    jsonb_build_object('invoice', inv.number, 'tracker', p_tracker));
  return pay;
end$$;

-- Callable by the ZYRO server only (anon role + server-held ingest secret). The
-- server sends the state it obtained from Safepay's reporter API; the frontend
-- redirect alone never settles a payment.
create function public.billing_gateway_ingest(p_secret text, p_event jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare digest text; pay private.billing_payments; v_outcome text; env text; inserted bigint; amt bigint;
begin
  select sha256_hex into digest from private.platform_secrets where name = 'billing_ingest';
  if digest is null or p_secret is null or length(p_secret) < 32
     or encode(sha256(convert_to(p_secret, 'UTF8')), 'hex') <> digest then
    raise exception 'Ingest not authorized' using errcode = '42501'; end if;
  if jsonb_typeof(p_event) is distinct from 'object' or p_event->>'dedupe_key' is null then raise exception 'Invalid event' using errcode = '22023'; end if;
  env := upper(coalesce(p_event->>'environment',''));
  insert into private.billing_gateway_events(environment, dedupe_key, source, event_type, tracker, signature_valid, verified_state, outcome)
  values (env, left(p_event->>'dedupe_key', 200), coalesce(p_event->>'source','webhook'), left(p_event->>'event_type', 80), left(p_event->>'tracker', 120),
    (p_event->>'signature_valid')::boolean, left(p_event->>'verified_state', 60), 'received')
  on conflict (gateway, dedupe_key) do nothing returning id into inserted;
  if inserted is null then return 'duplicate'; end if;
  if env <> 'SANDBOX' then v_outcome := 'rejected_live_disabled';
  elsif coalesce(p_event->>'source','webhook') = 'webhook' and not coalesce((p_event->>'signature_valid')::boolean, false) then v_outcome := 'signature_invalid';
  else
    select * into pay from private.billing_payments where gateway = 'SAFEPAY' and gateway_reference = p_event->>'tracker' for update;
    if not found then v_outcome := 'unknown_tracker';
    elsif pay.status in ('SUCCEEDED','REFUNDED','PARTIALLY_REFUNDED') then v_outcome := 'already_settled';
    elsif p_event->>'verified_state' = 'TRACKER_ENDED' then
      amt := (p_event->>'verified_amount_minor')::bigint;
      if amt is null then
        -- The gateway confirmed completion but the amount could not be read: hold for review.
        update private.billing_payments set status = 'PROCESSING', gateway_state = 'TRACKER_ENDED', updated_at = now() where id = pay.id;
        v_outcome := 'needs_review';
      elsif amt is distinct from pay.amount_minor or upper(coalesce(p_event->>'verified_currency','')) <> pay.currency then
        update private.billing_payments set status = 'FAILED', failure_reason = 'Verified amount or currency did not match', gateway_state = 'TRACKER_ENDED', updated_at = now() where id = pay.id;
        v_outcome := 'amount_mismatch';
      else
        update private.billing_payments set status = 'SUCCEEDED', gateway_state = 'TRACKER_ENDED', succeeded_at = now(), received_at = now(), updated_at = now() where id = pay.id;
        update private.billing_invoices set amount_paid_minor = amount_paid_minor + pay.amount_minor where id = pay.invoice_id
          and amount_paid_minor + amount_credited_minor + pay.amount_minor <= total_minor;
        perform private.invoice_settle_status(pay.invoice_id);
        perform private.apply_paid_invoice(pay.invoice_id);
        v_outcome := 'succeeded';
      end if;
    elsif p_event->>'event_type' = 'payment.failed' or p_event->>'verified_state' in ('TRACKER_FAILED','TRACKER_CANCELLED','TRACKER_EXPIRED') then
      update private.billing_payments set status = case when p_event->>'verified_state' = 'TRACKER_CANCELLED' then 'CANCELLED' else 'FAILED' end,
        failure_reason = left(coalesce(p_event->>'failure_reason', 'Payment was not completed'), 300),
        gateway_state = left(p_event->>'verified_state', 60), updated_at = now() where id = pay.id;
      v_outcome := 'failed';
    else
      update private.billing_payments set status = 'PROCESSING', gateway_state = left(p_event->>'verified_state', 60), updated_at = now() where id = pay.id;
      v_outcome := 'pending';
    end if;
  end if;
  update private.billing_gateway_events set outcome = v_outcome where id = inserted;
  if v_outcome in ('signature_invalid','amount_mismatch','rejected_live_disabled','needs_review') then
    insert into private.platform_admin_events(actor_id, event, entity_id, resource_type, severity, details)
    values (null, 'payment.gateway_' || v_outcome, pay.id, 'payment', 'warning', jsonb_build_object('tracker', p_event->>'tracker'));
  elsif v_outcome in ('succeeded','failed') then
    insert into private.platform_admin_events(actor_id, event, entity_id, organization_id, resource_type, severity, details)
    values (null, 'payment.sandbox_' || v_outcome, pay.id, pay.organization_id, 'payment', case when v_outcome = 'failed' then 'warning' else 'info' end,
      jsonb_build_object('tracker', p_event->>'tracker', 'test_data', true));
  end if;
  return v_outcome;
end$$;
revoke all on function public.platform_set_ingest_key(text), public.platform_start_gateway_payment(uuid,text,text),
  public.billing_gateway_ingest(text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.platform_set_ingest_key(text), public.platform_start_gateway_payment(uuid,text,text) to authenticated;
grant execute on function public.billing_gateway_ingest(text,jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 14. Billing cycle (owner button; may also be scheduled for service_role)
-- ---------------------------------------------------------------------------
create function public.platform_run_billing_cycle() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare trial_grace integer; grace integer; notice integer; r record; expired_trials integer := 0; past_due integer := 0; ended integer := 0;
  cancelled integer := 0; renewals integer := 0; overdue integer := 0; scheduled integer := 0; inv uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then perform private.platform_require('billing.write'); end if;
  trial_grace := coalesce((private.setting('trials','grace_days'))::integer, 0);
  grace := coalesce((private.setting('billing','grace_days'))::integer, 7);
  notice := coalesce((private.setting('billing','renewal_notice_days'))::integer, 7);

  update public.organization_subscriptions set status = 'EXPIRED', updated_at = now()
   where status = 'TRIALING' and trial_end + make_interval(days => trial_grace) <= now();
  get diagnostics expired_trials = row_count;

  -- Period-end changes to Free apply without payment.
  for r in select * from public.organization_subscriptions where status = 'ACTIVE' and billing_interval <> 'FREE' and period_end <= now()
      and pending_interval = 'FREE' and not cancel_at_period_end for update loop
    update public.organization_subscriptions set plan_id = r.pending_plan_id, billing_interval = 'FREE', trial_start = null, trial_end = null,
      period_start = null, period_end = null, renewal_at = null, price_minor = 0, pending_plan_id = null, pending_interval = null, updated_at = now()
     where organization_id = r.organization_id;
    scheduled := scheduled + 1;
  end loop;

  update public.organization_subscriptions set status = 'CANCELLED', cancelled_at = now(), renewal_at = null, updated_at = now()
   where status = 'ACTIVE' and billing_interval <> 'FREE' and cancel_at_period_end and period_end <= now();
  get diagnostics cancelled = row_count;

  update public.organization_subscriptions set status = 'PAST_DUE', grace_until = period_end + make_interval(days => grace), updated_at = now()
   where status = 'ACTIVE' and billing_interval <> 'FREE' and period_end <= now();
  get diagnostics past_due = row_count;

  update public.organization_subscriptions set status = 'EXPIRED', updated_at = now()
   where status = 'PAST_DUE' and (grace_until is null or grace_until <= now());
  get diagnostics ended = row_count;

  -- Renewal invoices for paid subscriptions approaching period end (one open renewal per period).
  for r in select s.* from public.organization_subscriptions s
     where s.status in ('ACTIVE','PAST_DUE') and s.billing_interval in ('MONTHLY','YEARLY') and not s.cancel_at_period_end
       and s.period_end <= now() + make_interval(days => notice)
       and not exists (select 1 from private.billing_invoices i where i.organization_id = s.organization_id and i.kind in ('RENEWAL','ACTIVATION')
         and not i.test_mode and i.status <> 'VOID' and i.period_start >= s.period_end - interval '1 day') loop
    begin
      inv := private.create_subscription_invoice(r.organization_id, 'RENEWAL', coalesce(r.pending_plan_id, r.plan_id),
        coalesce(r.pending_interval, r.billing_interval), false, r.period_end,
        case when r.pending_plan_id is null then r.price_minor end);
      perform private.issue_invoice(inv);
      renewals := renewals + 1;
    exception when others then
      insert into private.platform_admin_events(actor_id, event, organization_id, resource_type, severity, details)
      values (auth.uid(), 'billing.renewal_invoice_failed', r.organization_id, 'subscription', 'warning', jsonb_build_object('error', left(sqlerrm, 200)));
    end;
  end loop;

  update private.billing_invoices set status = 'OVERDUE' where status in ('ISSUED','PARTIALLY_PAID') and due_date < now();
  get diagnostics overdue = row_count;

  insert into private.platform_admin_events(actor_id, event, resource_type, severity, details)
  values (auth.uid(), 'billing.cycle_run', 'billing', 'info', jsonb_build_object('trials_expired', expired_trials, 'past_due', past_due,
    'expired_after_grace', ended, 'cancelled_at_period_end', cancelled, 'scheduled_free_changes', scheduled, 'renewal_invoices', renewals, 'invoices_overdue', overdue));
  return jsonb_build_object('trials_expired', expired_trials, 'past_due', past_due, 'expired_after_grace', ended,
    'cancelled_at_period_end', cancelled, 'scheduled_free_changes', scheduled, 'renewal_invoices', renewals, 'invoices_overdue', overdue);
end$$;
revoke all on function public.platform_run_billing_cycle() from public, anon;
grant execute on function public.platform_run_billing_cycle() to authenticated, service_role;

commit;
