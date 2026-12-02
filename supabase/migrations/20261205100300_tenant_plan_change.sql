-- Self-service plan changes for business owners, using the same policy as the platform console:
--  * upgrade on the same billing period: prorated difference, paid now, applied when payment is verified
--  * downgrade or monthly/yearly switch: scheduled for the next renewal (no refund)
-- Additive: replaces two functions (to accept PRORATION invoices) and adds two.

create or replace function private.apply_paid_invoice(p_invoice uuid) returns text language plpgsql security definer set search_path = '' as $$
declare inv private.billing_invoices; s public.organization_subscriptions; start_at timestamptz; plan public.subscription_plans; red private.billing_coupon_redemptions;
begin
  select * into inv from private.billing_invoices where id = p_invoice;
  if inv.status <> 'PAID' then return 'not_paid'; end if;
  if inv.test_mode then return 'test_mode_no_subscription_change'; end if;
  -- Self-service upgrade inside the paid period: the plan switches only once the prorated invoice is paid.
  if inv.kind = 'PRORATION' and inv.plan_id is not null then
    select * into s from public.organization_subscriptions where organization_id = inv.organization_id for update;
    if found and s.status = 'ACTIVE' and s.period_end > now() and s.billing_interval = inv.billing_interval then
      update public.organization_subscriptions set plan_id = inv.plan_id, pending_plan_id = null, pending_interval = null, updated_at = now()
       where organization_id = inv.organization_id;
      return 'subscription_activated';
    end if;
    return 'no_subscription_change';
  end if;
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

create or replace function public.tenant_billing_invoices(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
 if auth.uid() is null or private.current_org_role(p_org) is distinct from 'OWNER' then
  raise exception 'Business owner access required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'number',number,'status',status,
  'plan_id',plan_id,'billing_interval',billing_interval,'currency',currency,'total_minor',total_minor,
  'amount_paid_minor',amount_paid_minor,'issue_date',issue_date,'paid_at',paid_at)
  order by created_at desc) from (select * from private.billing_invoices where organization_id=p_org
  and kind in ('ACTIVATION','RENEWAL','PRORATION') order by created_at desc limit 25) inv),'[]'::jsonb);
end$$;

create or replace function private.tenant_open_invoice(p_org uuid, p_invoice uuid) returns private.billing_invoices
language plpgsql security definer set search_path = '' as $$
declare inv private.billing_invoices;
begin
  if auth.uid() is null or private.current_org_role(p_org) is distinct from 'OWNER' then
    raise exception 'Business owner access required' using errcode = '42501'; end if;
  select * into inv from private.billing_invoices where id = p_invoice and organization_id = p_org for update;
  if not found or inv.kind not in ('ACTIVATION','RENEWAL','PRORATION') or inv.test_mode
     or inv.status not in ('ISSUED','PARTIALLY_PAID','OVERDUE')
     or inv.total_minor - inv.amount_paid_minor - inv.amount_credited_minor <= 0 then
    raise exception 'This invoice is not open for payment' using errcode = '22023'; end if;
  return inv;
end$$;

create function public.tenant_change_plan(p_org uuid, p_plan uuid, p_interval text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.organization_subscriptions; target public.subscription_plans; f record; used bigint;
  cur_price bigint; new_price bigint; span numeric; remaining numeric; net bigint; inv uuid; old private.billing_invoices;
begin
  if auth.uid() is null or private.current_org_role(p_org) is distinct from 'OWNER' then
    raise exception 'Business owner access required' using errcode = '42501'; end if;
  select * into target from public.subscription_plans where id = p_plan and active and visibility = 'PUBLIC' and archived_at is null and plan_type = 'PAID';
  if not found or p_interval not in ('MONTHLY','YEARLY') or coalesce(private.plan_price(p_plan, p_interval), 0) <= 0 then
    raise exception 'Choose a published paid plan and billing period' using errcode = '22023'; end if;
  perform 1 from public.organizations where id = p_org for update;
  select * into s from public.organization_subscriptions where organization_id = p_org for update;
  if not found or s.status <> 'ACTIVE' or s.billing_interval not in ('MONTHLY','YEARLY') or s.period_end is null or s.period_end <= now() then
    raise exception 'Plan changes are available on an active paid subscription. Use Subscribe instead' using errcode = '22023'; end if;
  if s.plan_id = p_plan and s.billing_interval = p_interval then raise exception 'This is already your current plan' using errcode = '22023'; end if;
  if s.cancel_at_period_end then raise exception 'Your subscription is set to end. Contact ZYRO to change it' using errcode = '22023'; end if;
  for f in select feature, limit_value from public.plan_features
            where plan_id = p_plan and enabled and limit_value is not null and feature in ('branches','staff','products') loop
    used := case f.feature
      when 'branches' then (select count(*) from public.branches where organization_id = p_org and active)
      when 'staff' then (select count(*) from public.organization_memberships where organization_id = p_org and active)
      else (select count(*) from public.products where organization_id = p_org and active) end;
    if used > f.limit_value then
      raise exception 'Your business has % active %, above the limit of % on this plan. Reduce it first', used, f.feature, f.limit_value using errcode = '22023'; end if;
  end loop;
  cur_price := coalesce(s.price_minor, private.plan_price(s.plan_id, s.billing_interval));
  new_price := private.plan_price(p_plan, p_interval);
  span := extract(epoch from s.period_end - s.period_start);
  remaining := extract(epoch from s.period_end - now());
  net := round(new_price * remaining / nullif(span, 0)) - round(cur_price * remaining / nullif(span, 0));
  if p_interval = s.billing_interval and new_price > cur_price and net > 0 then
    -- Replace any older unpaid upgrade invoice, so only one is ever open.
    select * into old from private.billing_invoices where organization_id = p_org and kind = 'PRORATION'
       and status in ('ISSUED','PARTIALLY_PAID','OVERDUE') order by created_at desc limit 1;
    if found then
      if old.plan_id = p_plan and old.billing_interval = p_interval and old.total_minor > 0 and old.created_at > s.period_start then
        return jsonb_build_object('result', 'pay_now', 'invoice_id', old.id, 'net_minor', (old.total_minor - old.amount_paid_minor)::text);
      end if;
      if exists (select 1 from private.billing_payments where invoice_id = old.id and status in ('PROCESSING','SUCCEEDED')) then
        raise exception 'A payment for an earlier upgrade is being confirmed' using errcode = '22023'; end if;
      update private.billing_payments set status = 'CANCELLED', updated_at = now() where invoice_id = old.id and status = 'PENDING';
      update private.billing_invoices set status = 'VOID', voided_at = now(), void_reason = 'Replaced by a new upgrade request' where id = old.id;
    end if;
    insert into private.billing_invoices(organization_id, kind, currency, plan_id, billing_interval, period_start, period_end, created_by)
    values (p_org, 'PRORATION', target.currency, p_plan, p_interval, now(), s.period_end, auth.uid()) returning id into inv;
    insert into private.billing_invoice_lines(invoice_id, position, kind, description, quantity, unit_minor, amount_minor, period_start, period_end)
    values (inv, 1, 'PRORATION', 'Upgrade to ' || target.name || ' for the remaining period', 1, net, net, now(), s.period_end);
    perform private.issue_invoice(inv);
    return jsonb_build_object('result', 'pay_now', 'invoice_id', inv, 'net_minor', net::text);
  end if;
  update public.organization_subscriptions set pending_plan_id = p_plan, pending_interval = p_interval, updated_at = now() where organization_id = p_org;
  return jsonb_build_object('result', 'scheduled', 'effective_at', s.period_end);
end$$;

create function public.tenant_cancel_scheduled_change(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.current_org_role(p_org) is distinct from 'OWNER' then
    raise exception 'Business owner access required' using errcode = '42501'; end if;
  update public.organization_subscriptions set pending_plan_id = null, pending_interval = null, updated_at = now() where organization_id = p_org;
end$$;

revoke all on function public.tenant_change_plan(uuid, uuid, text), public.tenant_cancel_scheduled_change(uuid) from public, anon, service_role;
grant execute on function public.tenant_change_plan(uuid, uuid, text), public.tenant_cancel_scheduled_change(uuid) to authenticated;
