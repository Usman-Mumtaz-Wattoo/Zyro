-- ZYRO Control Center: read models for directories, detail pages, analytics,
-- global search, notifications and the platform audit trail.
-- All functions are owner/administrator-only, bounded and paginated.
begin;

create function private.page_args_ok(p_limit integer, p_offset integer, p_max integer default 1000) returns boolean
language sql immutable set search_path = '' as $$
  select p_limit is not null and p_limit between 1 and p_max and p_offset is not null and p_offset between 0 and 100000
$$;

create function private.org_owner_email(p_org uuid) returns text language sql stable security definer set search_path = '' as $$
  select u.email from public.organizations o join auth.users u on u.id = o.created_by where o.id = p_org
$$;
revoke all on function private.page_args_ok(integer,integer,integer), private.org_owner_email(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Businesses
-- ---------------------------------------------------------------------------
create function public.platform_businesses(p_filters jsonb, p_sort text, p_desc boolean, p_limit integer, p_offset integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(btrim(coalesce(p_filters->>'search',''))); result jsonb;
begin
  perform private.platform_require('businesses.read');
  if not private.page_args_ok(p_limit, p_offset) or length(q) > 100 then raise exception 'Invalid request' using errcode = '22023'; end if;
  with base as (
    select o.id, o.name, o.currency, o.created_at, o.created_by as owner_id, u.email as owner_email,
      coalesce(st.status, 'ACTIVE') as platform_status, pr.country,
      s.status as subscription_status, s.billing_interval, s.plan_id, sp.name as plan_name, s.trial_end, s.price_minor, s.price_currency,
      (select count(*) from public.branches b where b.organization_id = o.id and b.active) as branches,
      (select count(*) from public.organization_memberships m where m.organization_id = o.id and m.active) as users
    from public.organizations o
    left join auth.users u on u.id = o.created_by
    left join private.platform_business_status st on st.organization_id = o.id
    left join private.platform_business_profiles pr on pr.organization_id = o.id
    left join public.organization_subscriptions s on s.organization_id = o.id
    left join public.subscription_plans sp on sp.id = s.plan_id
  ), matching as (
    select * from base b where
      (q = '' or position(q in lower(b.name)) > 0 or b.id::text like q || '%' or position(q in lower(coalesce(b.owner_email,''))) > 0)
      and (p_filters->>'status' is null or b.platform_status = p_filters->>'status')
      and (p_filters->>'plan_id' is null or b.plan_id = (p_filters->>'plan_id')::uuid)
      and (p_filters->>'billing' is null or case p_filters->>'billing'
            when 'TRIAL' then b.subscription_status = 'TRIALING'
            when 'PAID' then b.billing_interval in ('MONTHLY','YEARLY') and b.subscription_status <> 'TRIALING'
            when 'FREE' then b.billing_interval = 'FREE'
            when 'NONE' then b.subscription_status is null else true end)
      and (p_filters->>'from' is null or b.created_at >= (p_filters->>'from')::date)
      and (p_filters->>'to' is null or b.created_at < (p_filters->>'to')::date + 1)
      and (p_filters->>'country' is null or b.country = upper(p_filters->>'country'))
      and (p_filters->>'currency' is null or b.currency = upper(p_filters->>'currency'))
  ), page as (
    select * from matching order by
      case when not p_desc and p_sort = 'name' then lower(name) end asc, case when p_desc and p_sort = 'name' then lower(name) end desc,
      case when not p_desc and p_sort = 'branches' then branches end asc, case when p_desc and p_sort = 'branches' then branches end desc,
      case when not p_desc and p_sort = 'users' then users end asc, case when p_desc and p_sort = 'users' then users end desc,
      case when not p_desc and p_sort = 'plan' then lower(coalesce(plan_name,'')) end asc, case when p_desc and p_sort = 'plan' then lower(coalesce(plan_name,'')) end desc,
      case when not p_desc and p_sort = 'created_at' then created_at end asc, case when p_desc and coalesce(p_sort,'created_at') = 'created_at' then created_at end desc,
      id
    limit p_limit offset p_offset
  )
  select jsonb_build_object('total', (select count(*) from matching),
    'rows', coalesce((select jsonb_agg(to_jsonb(p)) from page p), '[]'::jsonb)) into result;
  return result;
end$$;

create function public.platform_business_detail(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare o public.organizations; s public.organization_subscriptions; result jsonb;
begin
  perform private.platform_require('businesses.read');
  select * into o from public.organizations where id = p_org;
  if not found then return null; end if;
  select * into s from public.organization_subscriptions where organization_id = p_org;
  select jsonb_build_object(
    'business', jsonb_build_object('id', o.id, 'name', o.name, 'currency', o.currency, 'created_at', o.created_at,
      'owner_id', o.created_by, 'owner_email', private.org_owner_email(o.id)),
    'status', coalesce((select to_jsonb(x) - 'organization_id' from private.platform_business_status x where x.organization_id = p_org), jsonb_build_object('status','ACTIVE')),
    'profile', (select to_jsonb(x) - 'organization_id' from private.platform_business_profiles x where x.organization_id = p_org),
    'subscription', case when s.organization_id is null then null else to_jsonb(s) || jsonb_build_object(
      'plan', (select jsonb_build_object('id', p.id, 'name', p.name, 'plan_type', p.plan_type, 'currency', p.currency) from public.subscription_plans p where p.id = s.plan_id),
      'pending_plan_name', (select name from public.subscription_plans where id = s.pending_plan_id),
      'coupon', (select jsonb_build_object('code', c.code, 'kind', c.kind, 'percent_bps', c.percent_bps, 'amount_minor', c.amount_minor, 'remaining_cycles', r.remaining_cycles)
                   from private.billing_coupon_redemptions r join private.billing_coupons c on c.id = r.coupon_id where r.organization_id = p_org and r.active),
      'trial_extensions', coalesce((select jsonb_agg(to_jsonb(t) - 'organization_id' order by t.created_at desc) from private.trial_extensions t where t.organization_id = p_org), '[]'::jsonb)) end,
    'subscription_history', coalesce((select jsonb_agg(jsonb_build_object('event', e.event, 'previous_status', e.previous_status, 'status', e.status, 'created_at', e.created_at, 'actor_id', e.actor_id) order by e.created_at desc, e.id desc)
       from (select * from public.subscription_events e where e.organization_id = p_org order by created_at desc, id desc limit 50) e), '[]'::jsonb),
    'usage', jsonb_build_object(
      'branches', (select count(*) from public.branches where organization_id = p_org and active),
      'staff', (select count(*) from public.organization_memberships where organization_id = p_org and active),
      'products', (select count(*) from public.products where organization_id = p_org and active),
      'monthly_invoices', (select count(*) from public.sales where organization_id = p_org
         and created_at >= date_trunc('month', now() at time zone 'Asia/Karachi') at time zone 'Asia/Karachi'),
      'limits', coalesce((select jsonb_object_agg(f.feature, jsonb_build_object('enabled', f.enabled, 'limit', f.limit_value)) from public.plan_features f where f.plan_id = s.plan_id), '{}'::jsonb)),
    'branches', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'active', b.active, 'created_at', b.created_at) order by b.name) from public.branches b where b.organization_id = p_org), '[]'::jsonb),
    'members', coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'email', u.email, 'role', m.role::text, 'active', m.active,
        'joined_at', m.created_at, 'last_sign_in_at', u.last_sign_in_at,
        'branches', coalesce((select jsonb_agg(b.name order by b.name) from public.branch_memberships bm join public.branches b on b.id = bm.branch_id where bm.user_id = m.user_id and bm.organization_id = p_org), '[]'::jsonb))
        order by m.role, u.email) from public.organization_memberships m join auth.users u on u.id = m.user_id where m.organization_id = p_org), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'number', i.number, 'status', i.status, 'kind', i.kind, 'test_mode', i.test_mode,
        'total_minor', i.total_minor, 'amount_paid_minor', i.amount_paid_minor, 'amount_credited_minor', i.amount_credited_minor, 'currency', i.currency,
        'issue_date', i.issue_date, 'due_date', i.due_date, 'created_at', i.created_at) order by i.created_at desc)
        from (select * from private.billing_invoices where organization_id = p_org order by created_at desc limit 50) i), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'status', p.status, 'gateway', p.gateway, 'environment', p.environment, 'method', p.method,
        'amount_minor', p.amount_minor, 'refunded_minor', p.refunded_minor, 'currency', p.currency, 'created_at', p.created_at, 'invoice_id', p.invoice_id) order by p.created_at desc)
        from (select * from private.billing_payments where organization_id = p_org order by created_at desc limit 50) p), '[]'::jsonb),
    'outstanding', coalesce((select jsonb_object_agg(currency, amount) from (select currency, sum(total_minor - amount_paid_minor - amount_credited_minor) as amount
        from private.billing_invoices where organization_id = p_org and not test_mode and status in ('ISSUED','PARTIALLY_PAID','OVERDUE') group by currency) x), '{}'::jsonb),
    'activity', coalesce((select jsonb_agg(a order by (a->>'created_at')::timestamptz desc) from (
        (select jsonb_build_object('source','platform','event', e.event, 'created_at', e.created_at, 'actor_id', e.actor_id, 'reason', e.reason, 'severity', e.severity) as a
          from private.platform_admin_events e where e.organization_id = p_org order by e.created_at desc limit 40)
        union all
        (select jsonb_build_object('source','workspace','event', l.action, 'created_at', l.created_at, 'actor_id', l.actor_id, 'reason', null, 'severity', 'info')
          from public.audit_logs l where l.organization_id = p_org order by l.created_at desc limit 40)) z), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'body', n.body, 'created_at', n.created_at, 'author_email', u.email) order by n.created_at desc)
        from private.platform_business_notes n left join auth.users u on u.id = n.author_id where n.organization_id = p_org), '[]'::jsonb)
  ) into result;
  return result;
end$$;

-- ---------------------------------------------------------------------------
-- Users
-- ---------------------------------------------------------------------------
create function public.platform_users(p_filters jsonb, p_sort text, p_desc boolean, p_limit integer, p_offset integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(btrim(coalesce(p_filters->>'search',''))); result jsonb;
begin
  perform private.platform_require('users.read');
  if not private.page_args_ok(p_limit, p_offset) or length(q) > 100 then raise exception 'Invalid request' using errcode = '22023'; end if;
  with base as (
    select u.id, u.email, coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name') as name,
      u.created_at, u.last_sign_in_at, (u.email_confirmed_at is not null) as email_confirmed,
      exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified') as mfa_enabled,
      case when coalesce(us.status,'ACTIVE') = 'SUSPENDED' or (u.banned_until is not null and u.banned_until > now()) then 'SUSPENDED'
           when u.email_confirmed_at is null then 'UNCONFIRMED' else 'ACTIVE' end as status,
      exists (select 1 from private.platform_owner po where po.user_id = u.id and po.active) as platform_owner,
      pm.organization_id, pm.organization_name, pm.role,
      (select count(*) from public.organization_memberships m where m.user_id = u.id and m.active) as memberships
    from auth.users u
    left join private.platform_user_status us on us.user_id = u.id
    left join lateral (select m.organization_id, o.name as organization_name, m.role::text as role from public.organization_memberships m
        join public.organizations o on o.id = m.organization_id where m.user_id = u.id and m.active order by m.created_at limit 1) pm on true
  ), matching as (
    select * from base b where
      (q = '' or position(q in lower(coalesce(b.email,''))) > 0 or position(q in lower(coalesce(b.name,''))) > 0 or b.id::text like q || '%')
      and (p_filters->>'status' is null or b.status = p_filters->>'status')
      and (p_filters->>'mfa' is null or b.mfa_enabled = (p_filters->>'mfa')::boolean)
      and (p_filters->>'role' is null or exists (select 1 from public.organization_memberships m where m.user_id = b.id and m.active and m.role::text = p_filters->>'role'))
      and (p_filters->>'organization_id' is null or exists (select 1 from public.organization_memberships m where m.user_id = b.id and m.organization_id = (p_filters->>'organization_id')::uuid))
      and (p_filters->>'from' is null or b.created_at >= (p_filters->>'from')::date)
      and (p_filters->>'to' is null or b.created_at < (p_filters->>'to')::date + 1)
  ), page as (
    select * from matching order by
      case when not p_desc and p_sort = 'email' then lower(email) end asc, case when p_desc and p_sort = 'email' then lower(email) end desc,
      case when not p_desc and p_sort = 'last_sign_in_at' then last_sign_in_at end asc nulls first, case when p_desc and p_sort = 'last_sign_in_at' then last_sign_in_at end desc nulls last,
      case when not p_desc and p_sort = 'created_at' then created_at end asc, case when p_desc and coalesce(p_sort,'created_at') = 'created_at' then created_at end desc,
      id
    limit p_limit offset p_offset
  )
  select jsonb_build_object('total', (select count(*) from matching), 'rows', coalesce((select jsonb_agg(to_jsonb(p)) from page p), '[]'::jsonb)) into result;
  return result;
end$$;

create function public.platform_user_detail(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u auth.users; result jsonb;
begin
  perform private.platform_require('users.read');
  select * into u from auth.users where id = p_user;
  if not found then return null; end if;
  select jsonb_build_object(
    'user', jsonb_build_object('id', u.id, 'email', u.email, 'phone', u.phone,
      'name', coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'),
      'avatar_url', u.raw_user_meta_data->>'avatar_url', 'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at,
      'email_confirmed', u.email_confirmed_at is not null, 'banned', u.banned_until is not null and u.banned_until > now(),
      'platform_owner', exists (select 1 from private.platform_owner po where po.user_id = u.id and po.active),
      'platform_role', (select role from private.platform_admin_roles r where r.user_id = u.id and r.active)),
    'status', coalesce((select to_jsonb(x) - 'user_id' from private.platform_user_status x where x.user_id = p_user), jsonb_build_object('status','ACTIVE')),
    'security', jsonb_build_object(
      'mfa_factors', coalesce((select jsonb_agg(jsonb_build_object('type', f.factor_type, 'status', f.status, 'created_at', f.created_at)) from auth.mfa_factors f where f.user_id = p_user), '[]'::jsonb),
      'active_sessions', (select count(*) from auth.sessions s where s.user_id = p_user and (s.not_after is null or s.not_after > now())),
      'sessions', coalesce((select jsonb_agg(jsonb_build_object('created_at', s.created_at, 'updated_at', s.updated_at, 'aal', s.aal) order by s.created_at desc)
        from (select * from auth.sessions s where s.user_id = p_user order by created_at desc limit 10) s), '[]'::jsonb)),
    'memberships', coalesce((select jsonb_agg(jsonb_build_object('organization_id', m.organization_id, 'organization_name', o.name, 'role', m.role::text,
        'active', m.active, 'joined_at', m.created_at,
        'branches', coalesce((select jsonb_agg(b.name order by b.name) from public.branch_memberships bm join public.branches b on b.id = bm.branch_id
          where bm.user_id = p_user and bm.organization_id = m.organization_id), '[]'::jsonb),
        'pending_invitations', 0) order by o.name)
      from public.organization_memberships m join public.organizations o on o.id = m.organization_id where m.user_id = p_user), '[]'::jsonb),
    'activity', coalesce((select jsonb_agg(a order by (a->>'created_at')::timestamptz desc) from (
        (select jsonb_build_object('source','workspace','event', l.action, 'created_at', l.created_at, 'organization_id', l.organization_id) as a
           from public.audit_logs l where l.actor_id = p_user order by l.created_at desc limit 30)
        union all
        (select jsonb_build_object('source','platform','event', e.event, 'created_at', e.created_at, 'organization_id', e.organization_id)
           from private.platform_admin_events e where e.entity_id = p_user or e.actor_id = p_user order by e.created_at desc limit 30)) z), '[]'::jsonb)
  ) into result;
  -- Supabase Auth audit trail, when available in this project.
  begin
    result := result || jsonb_build_object('auth_events', coalesce((select jsonb_agg(jsonb_build_object('action', a.payload->>'action', 'created_at', a.created_at, 'ip', nullif(a.ip_address,'')) order by a.created_at desc)
      from (select * from auth.audit_log_entries a where a.payload->>'actor_id' = p_user::text order by created_at desc limit 20) a), '[]'::jsonb));
  exception when others then result := result || jsonb_build_object('auth_events', null);
  end;
  return result;
end$$;

-- ---------------------------------------------------------------------------
-- Subscriptions
-- ---------------------------------------------------------------------------
create function public.platform_subscriptions(p_filters jsonb, p_sort text, p_desc boolean, p_limit integer, p_offset integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(btrim(coalesce(p_filters->>'search',''))); result jsonb; soon integer := coalesce((p_filters->>'renewing_days')::integer, 0);
begin
  perform private.platform_require('subscriptions.read');
  if not private.page_args_ok(p_limit, p_offset) or length(q) > 100 then raise exception 'Invalid request' using errcode = '22023'; end if;
  with base as (
    select s.organization_id, o.name as business_name, s.plan_id, p.name as plan_name, p.plan_type, s.status, s.billing_interval,
      s.price_minor, coalesce(s.price_currency, p.currency) as currency, s.created_at, s.trial_start, s.trial_end, s.period_start, s.period_end,
      s.renewal_at, s.cancel_at_period_end, s.cancellation_reason, s.grace_until, s.paused_at,
      (select name from public.subscription_plans x where x.id = s.pending_plan_id) as pending_plan_name, s.pending_interval,
      coalesce((select case when i.status = 'PAID' then 'PAID' when i.status = 'OVERDUE' then 'OVERDUE' when i.status in ('ISSUED','PARTIALLY_PAID') then 'OPEN' else 'DRAFT' end
        from private.billing_invoices i where i.organization_id = s.organization_id and not i.test_mode and i.status <> 'VOID' order by i.created_at desc limit 1),
        case when s.billing_interval = 'FREE' then 'NOT_REQUIRED' else 'NONE' end) as payment_status
    from public.organization_subscriptions s
    join public.organizations o on o.id = s.organization_id
    join public.subscription_plans p on p.id = s.plan_id
  ), matching as (
    select * from base b where (q = '' or position(q in lower(b.business_name)) > 0 or b.organization_id::text like q || '%')
      and (p_filters->>'status' is null or b.status = p_filters->>'status')
      and (p_filters->>'plan_id' is null or b.plan_id = (p_filters->>'plan_id')::uuid)
      and (p_filters->>'interval' is null or b.billing_interval = p_filters->>'interval')
      and (p_filters->>'payment_status' is null or b.payment_status = p_filters->>'payment_status')
      and (soon = 0 or (b.status = 'ACTIVE' and b.billing_interval <> 'FREE' and b.period_end between now() and now() + make_interval(days => soon)))
  ), page as (
    select * from matching order by
      case when not p_desc and p_sort = 'business' then lower(business_name) end asc, case when p_desc and p_sort = 'business' then lower(business_name) end desc,
      case when not p_desc and p_sort = 'amount' then price_minor end asc nulls first, case when p_desc and p_sort = 'amount' then price_minor end desc nulls last,
      case when not p_desc and p_sort = 'renewal' then coalesce(period_end, trial_end) end asc nulls last, case when p_desc and p_sort = 'renewal' then coalesce(period_end, trial_end) end desc nulls last,
      case when not p_desc and p_sort = 'created_at' then created_at end asc, case when p_desc and coalesce(p_sort,'created_at') = 'created_at' then created_at end desc,
      organization_id
    limit p_limit offset p_offset
  )
  select jsonb_build_object('total', (select count(*) from matching), 'rows', coalesce((select jsonb_agg(to_jsonb(p)) from page p), '[]'::jsonb),
    'summary', (select jsonb_build_object('total', count(*),
       'active', count(*) filter (where status = 'ACTIVE'), 'trialing', count(*) filter (where status = 'TRIALING'),
       'past_due', count(*) filter (where status = 'PAST_DUE'), 'paused', count(*) filter (where status = 'PAUSED'),
       'cancelled', count(*) filter (where status = 'CANCELLED'), 'expired', count(*) filter (where status = 'EXPIRED'),
       'suspended', count(*) filter (where status = 'SUSPENDED'),
       'renewing_soon', count(*) filter (where status = 'ACTIVE' and billing_interval <> 'FREE' and period_end between now() and now() + interval '7 days'))
       from public.organization_subscriptions)) into result;
  return result;
end$$;

-- ---------------------------------------------------------------------------
-- Invoices and payments
-- ---------------------------------------------------------------------------
create function public.platform_invoices(p_filters jsonb, p_limit integer, p_offset integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(btrim(coalesce(p_filters->>'search',''))); test text := coalesce(p_filters->>'test','exclude'); result jsonb;
begin
  perform private.platform_require('billing.read');
  if not private.page_args_ok(p_limit, p_offset) or length(q) > 100 then raise exception 'Invalid request' using errcode = '22023'; end if;
  with matching as (
    select i.id, i.number, i.organization_id, o.name as business_name, i.status, i.kind, i.test_mode, i.currency, i.subtotal_minor, i.discount_minor,
      i.tax_minor, i.total_minor, i.amount_paid_minor, i.amount_credited_minor, i.period_start, i.period_end, i.issue_date, i.due_date, i.created_at
    from private.billing_invoices i join public.organizations o on o.id = i.organization_id
    where (q = '' or position(q in lower(coalesce(i.number,''))) > 0 or position(q in lower(o.name)) > 0)
      and (p_filters->>'status' is null or i.status = p_filters->>'status')
      and (p_filters->>'organization_id' is null or i.organization_id = (p_filters->>'organization_id')::uuid)
      and (test = 'include' or (test = 'only' and i.test_mode) or (test = 'exclude' and not i.test_mode))
      and (p_filters->>'from' is null or coalesce(i.issue_date, i.created_at) >= (p_filters->>'from')::date)
      and (p_filters->>'to' is null or coalesce(i.issue_date, i.created_at) < (p_filters->>'to')::date + 1)
  )
  select jsonb_build_object('total', (select count(*) from matching),
    'rows', coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at desc, m.id) from (select * from matching order by created_at desc, id limit p_limit offset p_offset) m), '[]'::jsonb),
    'summary', (select jsonb_build_object('total', count(*), 'paid', count(*) filter (where status = 'PAID'),
        'unpaid', count(*) filter (where status in ('ISSUED','PARTIALLY_PAID')), 'overdue', count(*) filter (where status = 'OVERDUE'),
        'draft', count(*) filter (where status = 'DRAFT'), 'void', count(*) filter (where status = 'VOID'),
        'invoiced', coalesce((select jsonb_object_agg(currency, amt) from (select currency, sum(total_minor) amt from private.billing_invoices
            where not test_mode and status not in ('DRAFT','VOID') group by currency) x), '{}'::jsonb),
        'outstanding', coalesce((select jsonb_object_agg(currency, amt) from (select currency, sum(total_minor - amount_paid_minor - amount_credited_minor) amt
            from private.billing_invoices where not test_mode and status in ('ISSUED','PARTIALLY_PAID','OVERDUE') group by currency) x), '{}'::jsonb))
      from private.billing_invoices where (test = 'include' or (test = 'only' and test_mode) or (test = 'exclude' and not test_mode)))) into result;
  return result;
end$$;

create function public.platform_invoice_detail(p_invoice uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform private.platform_require('billing.read');
  select to_jsonb(i) || jsonb_build_object(
    'business_name', o.name,
    'customer_preview', case when i.customer is null then jsonb_build_object('name', o.name, 'email', coalesce(pr.billing_email, private.org_owner_email(o.id)),
       'address', pr.address, 'contact', pr.billing_contact, 'country', pr.country, 'tax_id', pr.tax_id) end,
    'seller_preview', case when i.seller is null then (select jsonb_build_object('name', coalesce(value->>'legal_name', value->>'platform_name','ZYRO'), 'address', value->>'address',
       'email', value->>'support_email', 'website', value->>'website') from private.platform_settings where section = 'general') end,
    'plan_name', (select name from public.subscription_plans where id = i.plan_id),
    'coupon_code', (select code from private.billing_coupons where id = i.coupon_id),
    'lines', coalesce((select jsonb_agg(to_jsonb(l) - 'invoice_id' order by l.position) from private.billing_invoice_lines l where l.invoice_id = i.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(p) - 'organization_id' order by p.created_at desc) from private.billing_payments p where p.invoice_id = i.id), '[]'::jsonb),
    'credit_notes', coalesce((select jsonb_agg(to_jsonb(c) - 'invoice_id' order by c.created_at desc) from private.billing_credit_notes c where c.invoice_id = i.id), '[]'::jsonb))
  into result
  from private.billing_invoices i join public.organizations o on o.id = i.organization_id
  left join private.platform_business_profiles pr on pr.organization_id = o.id where i.id = p_invoice;
  return result;
end$$;

create function public.platform_payments(p_filters jsonb, p_limit integer, p_offset integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(btrim(coalesce(p_filters->>'search',''))); result jsonb;
begin
  perform private.platform_require('billing.read');
  if not private.page_args_ok(p_limit, p_offset) or length(q) > 100 then raise exception 'Invalid request' using errcode = '22023'; end if;
  with matching as (
    select p.id, p.invoice_id, i.number as invoice_number, p.organization_id, o.name as business_name, u.email as customer_email,
      sp.name as plan_name, p.gateway, p.environment, p.method, p.status, p.amount_minor, p.refunded_minor, p.currency,
      p.gateway_reference, p.external_reference, p.failure_reason, p.created_at, p.succeeded_at, i.test_mode
    from private.billing_payments p
    join private.billing_invoices i on i.id = p.invoice_id
    join public.organizations o on o.id = p.organization_id
    left join auth.users u on u.id = o.created_by
    left join public.subscription_plans sp on sp.id = i.plan_id
    where (q = '' or position(q in lower(o.name)) > 0 or position(q in lower(coalesce(i.number,''))) > 0
           or position(q in lower(coalesce(p.gateway_reference,''))) > 0 or position(q in lower(coalesce(p.external_reference,''))) > 0 or p.id::text like q || '%')
      and (p_filters->>'status' is null or p.status = p_filters->>'status')
      and (p_filters->>'environment' is null or p.environment = p_filters->>'environment')
      and (p_filters->>'gateway' is null or p.gateway = p_filters->>'gateway')
      and (p_filters->>'from' is null or p.created_at >= (p_filters->>'from')::date)
      and (p_filters->>'to' is null or p.created_at < (p_filters->>'to')::date + 1)
  )
  select jsonb_build_object('total', (select count(*) from matching),
    'rows', coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at desc, m.id) from (select * from matching order by created_at desc, id limit p_limit offset p_offset) m), '[]'::jsonb),
    'summary', (select jsonb_build_object(
       'succeeded', count(*) filter (where status in ('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED')),
       'failed', count(*) filter (where status = 'FAILED'), 'pending', count(*) filter (where status in ('PENDING','PROCESSING')),
       'refunded', count(*) filter (where status in ('REFUNDED','PARTIALLY_REFUNDED')), 'cancelled', count(*) filter (where status = 'CANCELLED'),
       'sandbox_amount', coalesce((select jsonb_object_agg(currency, amt) from (select currency, sum(amount_minor) amt from private.billing_payments where environment = 'SANDBOX' and status in ('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED') group by currency) x), '{}'::jsonb),
       'verified_amount', coalesce((select jsonb_object_agg(currency, amt) from (select currency, sum(amount_minor - refunded_minor) amt from private.billing_payments where environment <> 'SANDBOX' and status in ('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED') group by currency) x), '{}'::jsonb),
       'average', coalesce((select jsonb_object_agg(currency, amt) from (select currency, round(avg(amount_minor)) amt from private.billing_payments where status in ('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED') group by currency) x), '{}'::jsonb))
       from private.billing_payments)) into result;
  return result;
end$$;

create function public.platform_payment_detail(p_payment uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform private.platform_require('billing.read');
  select to_jsonb(p) || jsonb_build_object('invoice_number', i.number, 'invoice_status', i.status, 'invoice_total_minor', i.total_minor,
     'tax_minor', i.tax_minor, 'discount_minor', i.discount_minor, 'test_mode', i.test_mode, 'business_name', o.name,
     'plan_name', (select name from public.subscription_plans where id = i.plan_id),
     'refunds', coalesce((select jsonb_agg(to_jsonb(r) - 'payment_id' order by r.created_at desc) from private.billing_refunds r where r.payment_id = p.id), '[]'::jsonb),
     'gateway_events', coalesce((select jsonb_agg(jsonb_build_object('source', e.source, 'event_type', e.event_type, 'verified_state', e.verified_state,
        'signature_valid', e.signature_valid, 'outcome', e.outcome, 'received_at', e.received_at) order by e.received_at desc)
        from private.billing_gateway_events e where p.gateway_reference is not null and e.tracker = p.gateway_reference), '[]'::jsonb))
  into result from private.billing_payments p join private.billing_invoices i on i.id = p.invoice_id join public.organizations o on o.id = p.organization_id
  where p.id = p_payment;
  return result;
end$$;

create function public.platform_gateway_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.platform_require('billing.read');
  return jsonb_build_object(
    'ingest_key_configured', exists (select 1 from private.platform_secrets where name = 'billing_ingest'),
    'safepay_enabled', coalesce((private.setting('payments','safepay_enabled'))::boolean, true),
    'last_event_at', (select max(received_at) from private.billing_gateway_events),
    'last_success_at', (select max(succeeded_at) from private.billing_payments where gateway = 'SAFEPAY'),
    'events_7d', coalesce((select jsonb_object_agg(outcome, n) from (select outcome, count(*) n from private.billing_gateway_events
       where received_at > now() - interval '7 days' group by outcome) x), '{}'::jsonb),
    'recent_events', coalesce((select jsonb_agg(to_jsonb(e) - 'dedupe_key' order by e.received_at desc) from
       (select * from private.billing_gateway_events order by received_at desc limit 15) e), '[]'::jsonb));
end$$;

create function public.platform_coupons() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.platform_require('billing.read');
  return coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('active_redemptions',
     (select count(*) from private.billing_coupon_redemptions r where r.coupon_id = c.id and r.active)) order by c.created_at desc) from private.billing_coupons c), '[]'::jsonb);
end$$;

-- ---------------------------------------------------------------------------
-- Trials
-- ---------------------------------------------------------------------------
create function public.platform_trial_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.platform_require('subscriptions.read');
  return jsonb_build_object(
    'started_total', (select count(*) from public.subscription_events where event = 'TRIAL_STARTED'),
    'started_30d', (select count(*) from public.subscription_events where event = 'TRIAL_STARTED' and created_at > now() - interval '30 days'),
    'active', (select count(*) from public.organization_subscriptions where status = 'TRIALING' and trial_end > now()),
    'expired', (select count(*) from public.organization_subscriptions where status = 'EXPIRED' and trial_end is not null and period_start is null),
    'converted', (select count(distinct organization_id) from public.subscription_events where previous_status = 'TRIALING' and status = 'ACTIVE'),
    'avg_conversion_days', (select round(avg(extract(epoch from e.created_at - s.trial_start) / 86400)::numeric, 1)
       from public.subscription_events e join public.organization_subscriptions s on s.organization_id = e.organization_id
       where e.previous_status = 'TRIALING' and e.status = 'ACTIVE' and s.trial_start is not null),
    'extensions', (select count(*) from private.trial_extensions),
    'active_trials', coalesce((select jsonb_agg(jsonb_build_object('organization_id', s.organization_id, 'business_name', o.name, 'plan_name', p.name,
        'trial_start', s.trial_start, 'trial_end', s.trial_end,
        'extended_days', (select coalesce(sum(days),0) from private.trial_extensions t where t.organization_id = s.organization_id)) order by s.trial_end)
       from public.organization_subscriptions s join public.organizations o on o.id = s.organization_id join public.subscription_plans p on p.id = s.plan_id
       where s.status = 'TRIALING' or (s.status = 'EXPIRED' and s.period_start is null and s.trial_end > now() - interval '30 days')), '[]'::jsonb),
    'recent_extensions', coalesce((select jsonb_agg(jsonb_build_object('business_name', o.name, 'organization_id', t.organization_id, 'previous_end', t.previous_end,
        'new_end', t.new_end, 'days', t.days, 'reason', t.reason, 'by', u.email, 'at', t.created_at) order by t.created_at desc)
       from (select * from private.trial_extensions order by created_at desc limit 20) t join public.organizations o on o.id = t.organization_id
       left join auth.users u on u.id = t.extended_by), '[]'::jsonb));
end$$;

-- ---------------------------------------------------------------------------
-- Analytics
-- ---------------------------------------------------------------------------
create function private.mrr_at(p_at timestamptz, p_currency text) returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(delta_minor), 0) from private.mrr_movements where currency = p_currency and created_at <= p_at
$$;
create function private.paying_at(p_at timestamptz, p_currency text) returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from (select organization_id from private.mrr_movements where currency = p_currency and created_at <= p_at
    group by organization_id having sum(delta_minor) > 0) x
$$;
revoke all on function private.mrr_at(timestamptz,text), private.paying_at(timestamptz,text) from public, anon, authenticated, service_role;

create function public.platform_overview(p_currency text default 'PKR') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cur text := upper(coalesce(p_currency,'PKR')); d30 timestamptz := now() - interval '30 days'; d60 timestamptz := now() - interval '60 days';
  mrr_now numeric; mrr_prev numeric; paying_prev bigint; churned_now bigint; churned_prev bigint; paying_prev2 bigint;
begin
  perform private.platform_require('platform.read');
  mrr_now := private.mrr_at(now(), cur); mrr_prev := private.mrr_at(d30, cur);
  paying_prev := private.paying_at(d30, cur); paying_prev2 := private.paying_at(d60, cur);
  select count(distinct organization_id) into churned_now from private.mrr_movements where currency = cur and kind = 'CHURN' and created_at > d30;
  select count(distinct organization_id) into churned_prev from private.mrr_movements where currency = cur and kind = 'CHURN' and created_at between d60 and d30;
  return jsonb_build_object('currency', cur, 'generated_at', now(),
    'kpis', jsonb_build_object(
      'total_businesses', jsonb_build_object('value', (select count(*) from public.organizations), 'previous', (select count(*) from public.organizations where created_at <= d30)),
      'active_businesses', jsonb_build_object(
         'value', (select count(*) from public.organizations o where not exists (select 1 from private.platform_business_status s where s.organization_id = o.id and s.status <> 'ACTIVE'))),
      'total_users', jsonb_build_object('value', (select count(*) from auth.users), 'previous', (select count(*) from auth.users where created_at <= d30)),
      'active_subscriptions', jsonb_build_object('value', (select count(*) from public.organization_subscriptions where status in ('ACTIVE','PAST_DUE')),
         'previous', private.paying_at(d30, cur)),
      'mrr', jsonb_build_object('value', round(mrr_now), 'previous', round(mrr_prev)),
      'arr', jsonb_build_object('value', round(mrr_now * 12), 'previous', round(mrr_prev * 12)),
      'active_trials', jsonb_build_object('value', (select count(*) from public.organization_subscriptions where status = 'TRIALING' and trial_end > now())),
      'churn_rate', jsonb_build_object('value', case when paying_prev > 0 then round(churned_now::numeric * 100 / paying_prev, 2) end,
         'previous', case when paying_prev2 > 0 then round(churned_prev::numeric * 100 / paying_prev2, 2) end)),
    'sparklines', jsonb_build_object(
      'businesses', (select jsonb_agg((select count(*) from public.organizations where created_at <= g) order by g) from generate_series(now() - interval '84 days', now(), interval '7 days') g),
      'users', (select jsonb_agg((select count(*) from auth.users where created_at <= g) order by g) from generate_series(now() - interval '84 days', now(), interval '7 days') g),
      'mrr', (select jsonb_agg(round(private.mrr_at(g, cur)) order by g) from generate_series(now() - interval '84 days', now(), interval '7 days') g)),
    'distribution', (select jsonb_object_agg(category, n) from (
       select case when s.organization_id is null then 'No subscription'
         when s.status = 'ACTIVE' and s.billing_interval = 'FREE' then 'Free'
         when s.status = 'TRIALING' then 'Trial'
         when s.status = 'ACTIVE' then 'Paid · ' || p.name
         when s.status = 'PAST_DUE' then 'Past due' when s.status = 'PAUSED' then 'Paused'
         when s.status = 'CANCELLED' then 'Cancelled' when s.status = 'EXPIRED' then 'Expired' else 'Suspended' end as category, count(*) as n
       from public.organizations o left join public.organization_subscriptions s on s.organization_id = o.id
       left join public.subscription_plans p on p.id = s.plan_id group by 1) x),
    'attention', jsonb_build_object(
      'failed_payments', (select count(*) from private.billing_payments where status = 'FAILED' and created_at > now() - interval '7 days'),
      'overdue_invoices', (select count(*) from private.billing_invoices where status = 'OVERDUE' and not test_mode),
      'expiring_trials', (select count(*) from public.organization_subscriptions where status = 'TRIALING' and trial_end between now() and now() + interval '7 days'),
      'past_due', (select count(*) from public.organization_subscriptions where status = 'PAST_DUE'),
      'gateway_problems', (select count(*) from private.billing_gateway_events where outcome in ('signature_invalid','amount_mismatch','rejected_live_disabled','needs_review') and received_at > now() - interval '7 days'),
      'ingest_key_missing', not exists (select 1 from private.platform_secrets where name = 'billing_ingest'),
      'security_warnings', (select count(*) from private.platform_admin_events where severity in ('warning','critical') and event like 'security.%' and created_at > now() - interval '7 days'),
      'drafts', (select count(*) from private.billing_invoices where status = 'DRAFT')),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('event', e.event, 'created_at', e.created_at, 'organization_id', e.organization_id,
        'business_name', o.name, 'severity', e.severity, 'reason', e.reason) order by e.created_at desc)
       from (select * from private.platform_admin_events order by created_at desc, id desc limit 8) e left join public.organizations o on o.id = e.organization_id), '[]'::jsonb),
    'recent_businesses', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'created_at', o.created_at) order by o.created_at desc)
       from (select * from public.organizations order by created_at desc limit 5) o), '[]'::jsonb),
    'recent_subscription_events', coalesce((select jsonb_agg(jsonb_build_object('event', e.event, 'status', e.status, 'previous_status', e.previous_status,
        'created_at', e.created_at, 'organization_id', e.organization_id, 'business_name', o.name) order by e.created_at desc)
       from (select * from public.subscription_events order by created_at desc, id desc limit 6) e join public.organizations o on o.id = e.organization_id), '[]'::jsonb));
end$$;

create function public.platform_revenue_series(p_from date, p_to date, p_bucket text, p_currency text default 'PKR') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cur text := upper(coalesce(p_currency,'PKR')); step interval;
begin
  perform private.platform_require('analytics.read');
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 1100 or p_bucket not in ('day','week','month') then
    raise exception 'Invalid date range' using errcode = '22023'; end if;
  step := ('1 ' || p_bucket)::interval;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'bucket', b::date,
      'collected', (select coalesce(sum(amount_minor),0) from private.billing_payments where environment <> 'SANDBOX' and currency = cur
                     and status in ('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED') and succeeded_at >= b and succeeded_at < b + step),
      'refunds', (select coalesce(sum(r.amount_minor),0) from private.billing_refunds r join private.billing_payments p on p.id = r.payment_id
                   where p.environment <> 'SANDBOX' and p.currency = cur and r.created_at >= b and r.created_at < b + step),
      'invoiced', (select coalesce(sum(total_minor),0) from private.billing_invoices where not test_mode and currency = cur and status not in ('DRAFT','VOID')
                    and issue_date >= b and issue_date < b + step),
      'sandbox', (select coalesce(sum(amount_minor),0) from private.billing_payments where environment = 'SANDBOX' and currency = cur
                   and status in ('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED') and succeeded_at >= b and succeeded_at < b + step),
      'mrr', round(private.mrr_at(least(b + step, now()), cur)),
      'new_businesses', (select count(*) from public.organizations where created_at >= b and created_at < b + step),
      'suspended', (select count(*) from private.platform_admin_events where event = 'business.suspended' and created_at >= b and created_at < b + step),
      'archived', (select count(*) from private.platform_admin_events where event = 'business.archived' and created_at >= b and created_at < b + step),
      'reactivated', (select count(*) from private.platform_admin_events where event = 'business.reactivated' and created_at >= b and created_at < b + step),
      'payments_succeeded', (select count(*) from private.billing_payments where status in ('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED') and created_at >= b and created_at < b + step),
      'payments_failed', (select count(*) from private.billing_payments where status = 'FAILED' and created_at >= b and created_at < b + step),
      'paying_customers', private.paying_at(least(b + step, now()), cur),
      'churned', (select count(distinct organization_id) from private.mrr_movements where currency = cur and kind = 'CHURN' and created_at >= b and created_at < b + step)
    ) order by b) from generate_series(date_trunc(p_bucket, p_from::timestamptz), p_to::timestamptz, step) b), '[]'::jsonb);
end$$;

create function public.platform_revenue_analytics(p_from date, p_to date, p_currency text default 'PKR') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cur text := upper(coalesce(p_currency,'PKR')); t0 timestamptz; t1 timestamptz; mrr_now numeric; paying bigint; start_paying bigint;
  churned bigint; months numeric; churn_rate numeric; arpu numeric; collected bigint; refunds bigint; first_movement timestamptz;
begin
  perform private.platform_require('analytics.read');
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 1100 then raise exception 'Invalid date range' using errcode = '22023'; end if;
  t0 := p_from::timestamptz; t1 := least((p_to + 1)::timestamptz, now());
  mrr_now := private.mrr_at(now(), cur); paying := private.paying_at(now(), cur); start_paying := private.paying_at(t0, cur);
  select count(distinct organization_id) into churned from private.mrr_movements where currency = cur and kind = 'CHURN' and created_at >= t0 and created_at < t1;
  months := greatest(extract(epoch from t1 - t0) / (86400 * 30.4375), 0.0001);
  churn_rate := case when start_paying > 0 then churned::numeric / start_paying / months end;
  arpu := case when paying > 0 then mrr_now / paying end;
  select min(created_at) into first_movement from private.mrr_movements where currency = cur;
  select coalesce(sum(amount_minor),0) into collected from private.billing_payments where environment <> 'SANDBOX' and currency = cur
    and status in ('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED') and succeeded_at >= t0 and succeeded_at < t1;
  select coalesce(sum(r.amount_minor),0) into refunds from private.billing_refunds r join private.billing_payments p on p.id = r.payment_id
    where p.environment <> 'SANDBOX' and p.currency = cur and r.created_at >= t0 and r.created_at < t1;
  return jsonb_build_object('currency', cur, 'from', p_from, 'to', p_to,
    'currencies', coalesce((select jsonb_agg(distinct currency) from (select price_currency as currency from public.organization_subscriptions where price_currency is not null
        union select currency from private.billing_invoices) c), '[]'::jsonb),
    'kpis', jsonb_build_object(
      'mrr', round(mrr_now), 'arr', round(mrr_now * 12), 'paying_customers', paying,
      'collected', collected, 'refunds', refunds, 'net_collected', collected - refunds,
      'gross_invoiced', (select coalesce(sum(total_minor),0) from private.billing_invoices where not test_mode and currency = cur and status not in ('DRAFT','VOID') and issue_date >= t0 and issue_date < t1),
      'outstanding', (select coalesce(sum(total_minor - amount_paid_minor - amount_credited_minor),0) from private.billing_invoices where not test_mode and currency = cur and status in ('ISSUED','PARTIALLY_PAID','OVERDUE')),
      'new_mrr', (select round(coalesce(sum(delta_minor),0)) from private.mrr_movements where currency = cur and kind in ('NEW','REACTIVATION') and created_at >= t0 and created_at < t1),
      'expansion_mrr', (select round(coalesce(sum(delta_minor),0)) from private.mrr_movements where currency = cur and kind = 'EXPANSION' and created_at >= t0 and created_at < t1),
      'contraction_mrr', (select round(coalesce(sum(delta_minor),0)) from private.mrr_movements where currency = cur and kind = 'CONTRACTION' and created_at >= t0 and created_at < t1),
      'churned_mrr', (select round(coalesce(sum(delta_minor),0)) from private.mrr_movements where currency = cur and kind = 'CHURN' and created_at >= t0 and created_at < t1),
      'arpu', round(arpu),
      'customer_churn_monthly_pct', round(churn_rate * 100, 2),
      'ltv', case when churn_rate > 0 and first_movement < now() - interval '90 days' then round(arpu / churn_rate) end,
      'ltv_note', case when churn_rate is null or churn_rate = 0 then 'No churn observed in this range' when first_movement >= now() - interval '90 days' then 'Fewer than 90 days of MRR history' end,
      'cac', null, 'cac_note', 'No customer acquisition cost data is recorded in ZYRO',
      'sandbox_collected', (select coalesce(sum(amount_minor),0) from private.billing_payments where environment = 'SANDBOX' and currency = cur and status in ('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED') and succeeded_at >= t0 and succeeded_at < t1)),
    'movement', jsonb_build_object(
      'starting_mrr', round(private.mrr_at(t0, cur)),
      'new', (select round(coalesce(sum(delta_minor),0)) from private.mrr_movements where currency = cur and kind = 'NEW' and created_at >= t0 and created_at < t1),
      'reactivation', (select round(coalesce(sum(delta_minor),0)) from private.mrr_movements where currency = cur and kind = 'REACTIVATION' and created_at >= t0 and created_at < t1),
      'baseline', (select round(coalesce(sum(delta_minor),0)) from private.mrr_movements where currency = cur and kind = 'BASELINE' and created_at >= t0 and created_at < t1),
      'expansion', (select round(coalesce(sum(delta_minor),0)) from private.mrr_movements where currency = cur and kind = 'EXPANSION' and created_at >= t0 and created_at < t1),
      'contraction', (select round(coalesce(sum(delta_minor),0)) from private.mrr_movements where currency = cur and kind = 'CONTRACTION' and created_at >= t0 and created_at < t1),
      'churn', (select round(coalesce(sum(delta_minor),0)) from private.mrr_movements where currency = cur and kind = 'CHURN' and created_at >= t0 and created_at < t1),
      'ending_mrr', round(private.mrr_at(t1, cur)),
      'tracking_since', first_movement),
    'by_plan', coalesce((select jsonb_agg(jsonb_build_object('plan', p.name, 'mrr', round(x.mrr), 'customers', x.n) order by x.mrr desc) from (
       select plan_id, sum(private.subscription_mrr(status, billing_interval, price_minor)) mrr, count(*) filter (where private.subscription_mrr(status, billing_interval, price_minor) > 0) n
       from public.organization_subscriptions where price_currency = cur group by plan_id having sum(private.subscription_mrr(status, billing_interval, price_minor)) > 0) x
       join public.subscription_plans p on p.id = x.plan_id), '[]'::jsonb),
    'by_interval', coalesce((select jsonb_object_agg(billing_interval, round(mrr)) from (select billing_interval, sum(private.subscription_mrr(status, billing_interval, price_minor)) mrr
       from public.organization_subscriptions where price_currency = cur group by billing_interval) x where mrr > 0), '{}'::jsonb),
    'retention', jsonb_build_object(
      'customers_at_start', start_paying, 'churned_customers', churned,
      'revenue_churn_pct', case when private.mrr_at(t0, cur) > 0 then round(-(select coalesce(sum(delta_minor),0) from private.mrr_movements where currency = cur and kind in ('CHURN','CONTRACTION') and created_at >= t0 and created_at < t1) * 100 / private.mrr_at(t0, cur), 2) end,
      'renewals_issued', (select count(*) from private.billing_invoices where kind = 'RENEWAL' and not test_mode and issue_date >= t0 and issue_date < t1),
      'renewals_paid', (select count(*) from private.billing_invoices where kind = 'RENEWAL' and not test_mode and status = 'PAID' and issue_date >= t0 and issue_date < t1),
      'trials_started', (select count(*) from public.subscription_events where event = 'TRIAL_STARTED' and created_at >= t0 and created_at < t1),
      'trials_converted', (select count(*) from public.subscription_events where previous_status = 'TRIALING' and status = 'ACTIVE' and created_at >= t0 and created_at < t1),
      'cancellation_reasons', coalesce((select jsonb_agg(jsonb_build_object('reason', reason, 'count', n) order by n desc) from (
         select coalesce(nullif(btrim(cancellation_reason),''), 'No reason recorded') reason, count(*) n from public.organization_subscriptions
         where status = 'CANCELLED' or cancel_at_period_end group by 1 limit 10) r), '[]'::jsonb)));
end$$;

-- ---------------------------------------------------------------------------
-- Global search
-- ---------------------------------------------------------------------------
create function public.platform_search(p_query text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(btrim(coalesce(p_query,'')));
begin
  perform private.platform_require('platform.read');
  if length(q) < 2 or length(q) > 100 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(r) from (
    (select jsonb_build_object('type','business','id', o.id, 'title', o.name, 'subtitle', 'Business · ' || left(o.id::text, 8), 'href', '/platform-admin/businesses/' || o.id) r
       from public.organizations o where position(q in lower(o.name)) > 0 or o.id::text like q || '%' order by o.created_at desc limit 5)
    union all
    (select jsonb_build_object('type','user','id', u.id, 'title', u.email, 'subtitle', 'User · ' || left(u.id::text, 8), 'href', '/platform-admin/users/' || u.id)
       from auth.users u where position(q in lower(coalesce(u.email,''))) > 0 or u.id::text like q || '%' order by u.created_at desc limit 5)
    union all
    (select jsonb_build_object('type','subscription','id', s.organization_id, 'title', o.name || ' · ' || p.name, 'subtitle', 'Subscription · ' || s.status,
        'href', '/platform-admin/subscriptions/' || s.organization_id)
       from public.organization_subscriptions s join public.organizations o on o.id = s.organization_id join public.subscription_plans p on p.id = s.plan_id
       where position(q in lower(o.name)) > 0 or s.organization_id::text like q || '%' limit 5)
    union all
    (select jsonb_build_object('type','invoice','id', i.id, 'title', coalesce(i.number, 'Draft invoice'), 'subtitle', 'Invoice · ' || i.status || case when i.test_mode then ' · TEST' else '' end,
        'href', '/platform-admin/invoices/' || i.id)
       from private.billing_invoices i where position(q in lower(coalesce(i.number,''))) > 0 or i.id::text like q || '%' order by i.created_at desc limit 5)
    union all
    (select jsonb_build_object('type','payment','id', p.id, 'title', coalesce(p.gateway_reference, p.external_reference, left(p.id::text, 8)),
        'subtitle', 'Payment · ' || p.status || case when p.environment = 'SANDBOX' then ' · TEST' else '' end, 'href', '/platform-admin/payments/' || p.id)
       from private.billing_payments p where position(q in lower(coalesce(p.gateway_reference,''))) > 0 or position(q in lower(coalesce(p.external_reference,''))) > 0
         or p.id::text like q || '%' order by p.created_at desc limit 5)
  ) x), '[]'::jsonb);
end$$;

-- ---------------------------------------------------------------------------
-- Notifications (derived from live records; read state per administrator)
-- ---------------------------------------------------------------------------
create table private.platform_notification_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  read_all_before timestamptz not null default '-infinity',
  read_keys text[] not null default '{}'
);
alter table private.platform_notification_state enable row level security;
revoke all on private.platform_notification_state from public, anon, authenticated, service_role;

create function public.platform_notifications() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare st private.platform_notification_state; items jsonb;
begin
  perform private.platform_require('platform.read');
  select * into st from private.platform_notification_state where user_id = auth.uid();
  with n as (
    (select 'payment-failed:' || p.id as key, 'payment' as type, 'Payment failed' as title,
        o.name || coalesce(' · ' || p.failure_reason, '') || case when p.environment = 'SANDBOX' then ' (test)' else '' end as body,
        '/platform-admin/payments/' || p.id as href, p.updated_at as at, 'warning' as tone
      from private.billing_payments p join public.organizations o on o.id = p.organization_id
      where p.status = 'FAILED' and p.updated_at > now() - interval '14 days')
    union all
    (select 'invoice-overdue:' || i.id, 'invoice', 'Invoice overdue', coalesce(i.number,'') || ' · ' || o.name, '/platform-admin/invoices/' || i.id, i.due_date, 'warning'
      from private.billing_invoices i join public.organizations o on o.id = i.organization_id where i.status = 'OVERDUE' and not i.test_mode)
    union all
    (select 'trial-ending:' || s.organization_id || ':' || to_char(s.trial_end, 'YYYYMMDD'), 'trial', 'Trial ending soon',
        o.name || ' · ends ' || to_char(s.trial_end at time zone 'Asia/Karachi', 'DD Mon'), '/platform-admin/businesses/' || s.organization_id, s.trial_end - interval '7 days', 'info'
      from public.organization_subscriptions s join public.organizations o on o.id = s.organization_id
      where s.status = 'TRIALING' and s.trial_end between now() and now() + interval '7 days')
    union all
    (select 'business-new:' || o.id, 'business', 'New business registered', o.name, '/platform-admin/businesses/' || o.id, o.created_at, 'info'
      from public.organizations o where o.created_at > now() - interval '7 days')
    union all
    (select 'event:' || e.id, case when e.event like 'payment.%' then 'gateway' else 'security' end,
        case when e.event like 'payment.gateway_%' then 'Payment gateway problem' when e.event like 'security.%' then 'Security warning' else initcap(replace(split_part(e.event,'.',2),'_',' ')) end,
        replace(e.event, '_', ' '), '/platform-admin/audit-logs?event=' || e.id, e.created_at, e.severity
      from private.platform_admin_events e where e.severity in ('warning','critical') and e.created_at > now() - interval '7 days'
        and (e.event like 'security.%' or e.event like 'payment.gateway_%' or e.event like 'billing.%'))
  )
  select jsonb_agg(jsonb_build_object('key', key, 'type', type, 'title', title, 'body', body, 'href', href, 'at', at, 'tone', tone,
      'read', (st.user_id is not null and (at <= st.read_all_before or key = any(st.read_keys)))) order by at desc)
  into items from (select * from n order by at desc limit 30) x;
  return jsonb_build_object('items', coalesce(items, '[]'::jsonb),
    'unread', (select count(*) from jsonb_array_elements(coalesce(items, '[]'::jsonb)) i where not (i->>'read')::boolean));
end$$;

create function public.platform_notifications_mark(p_keys text[], p_all boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.platform_require('platform.read');
  insert into private.platform_notification_state(user_id) values (auth.uid()) on conflict do nothing;
  if p_all then
    update private.platform_notification_state set read_all_before = now(), read_keys = '{}' where user_id = auth.uid();
  else
    if p_keys is null or cardinality(p_keys) > 50 then raise exception 'Invalid keys' using errcode = '22023'; end if;
    update private.platform_notification_state set read_keys = (select array_agg(distinct k) from unnest(read_keys || p_keys) k
      where k is not null) where user_id = auth.uid();
    -- Keep the list bounded.
    update private.platform_notification_state set read_keys = read_keys[greatest(cardinality(read_keys) - 499, 1):] where user_id = auth.uid() and cardinality(read_keys) > 500;
  end if;
end$$;

-- ---------------------------------------------------------------------------
-- Audit trail
-- ---------------------------------------------------------------------------
create function public.platform_audit(p_filters jsonb, p_limit integer, p_offset integer) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare q text := lower(btrim(coalesce(p_filters->>'search',''))); result jsonb; auth_rows jsonb := '[]'::jsonb;
  cat text := p_filters->>'category'; f_from timestamptz := (p_filters->>'from')::date; f_to timestamptz := (p_filters->>'to')::date + 1;
begin
  perform private.platform_require('audit.read');
  if not private.page_args_ok(p_limit, p_offset, 200) or length(q) > 100 then raise exception 'Invalid request' using errcode = '22023'; end if;
  create temporary table if not exists pg_temp.zyro_audit (source text, event_id text, event text, actor_id uuid, organization_id uuid, resource_type text,
    reference text, created_at timestamptz, severity text, reason text, ip_address text, user_agent text, details jsonb) on commit drop;
  truncate pg_temp.zyro_audit;
  insert into pg_temp.zyro_audit
    select 'platform', e.id::text, e.event, e.actor_id, e.organization_id, coalesce(e.resource_type, split_part(e.event, '.', 1)), e.entity_id::text,
      e.created_at, e.severity, e.reason, e.ip_address, e.user_agent, e.details from private.platform_admin_events e
    union all
    select 'subscription', e.id::text, 'subscription.' || lower(e.event), e.actor_id, e.organization_id, 'subscription', e.organization_id::text, e.created_at, 'info', null, null, null,
      jsonb_build_object('previous_status', e.previous_status, 'status', e.status) from public.subscription_events e
    union all
    select 'workspace', e.id::text, e.action, e.actor_id, e.organization_id, split_part(e.action, '.', 1), e.entity_id::text, e.created_at, 'info', null, null, null, null from public.audit_logs e
    union all
    select 'payment_report', r.id::text, 'payment_report.recorded', r.recorded_by, r.organization_id, 'payment', r.id::text, r.created_at, 'info', null, null, null,
      jsonb_build_object('amount_minor', r.amount_minor, 'currency', r.currency, 'method', r.method) from private.platform_payment_reports r;
  begin
    insert into pg_temp.zyro_audit
      select 'auth', a.id::text, 'auth.' || coalesce(a.payload->>'action','event'), nullif(a.payload->>'actor_id','')::uuid, null, 'authentication', null,
        a.created_at, case when a.payload->>'action' in ('user_repeated_signup','token_revoked') then 'notice' else 'info' end, null, nullif(a.ip_address,''), null,
        jsonb_build_object('actor', a.payload->>'actor_username', 'provider', a.payload->'traits'->>'provider')
      from auth.audit_log_entries a where a.created_at > now() - interval '90 days';
  exception when others then null;
  end;
  with matching as (
    select a.*, o.name as organization_name, u.email as actor_email from pg_temp.zyro_audit a
    left join public.organizations o on o.id = a.organization_id left join auth.users u on u.id = a.actor_id
    where (q = '' or position(q in lower(a.event)) > 0 or position(q in lower(coalesce(o.name,''))) > 0 or position(q in lower(coalesce(u.email,''))) > 0
           or position(q in lower(coalesce(a.reference,''))) > 0 or position(q in lower(coalesce(a.ip_address,''))) > 0)
      and (p_filters->>'source' is null or a.source = p_filters->>'source')
      and (p_filters->>'severity' is null or a.severity = p_filters->>'severity')
      and (p_filters->>'actor_id' is null or a.actor_id = (p_filters->>'actor_id')::uuid)
      and (p_filters->>'organization_id' is null or a.organization_id = (p_filters->>'organization_id')::uuid)
      and (p_filters->>'resource_type' is null or a.resource_type = p_filters->>'resource_type')
      and (p_filters->>'event_id' is null or (a.source = 'platform' and a.event_id = p_filters->>'event_id'))
      and (f_from is null or a.created_at >= f_from) and (f_to is null or a.created_at < f_to)
      and (cat is null or case cat
         when 'auth' then a.source = 'auth' or a.event like 'admin.%' or a.event like 'security.%' or a.event like 'user.session%'
         when 'financial' then a.event like 'payment%' or a.event like 'invoice.%' or a.event like 'coupon.%' or a.event like 'billing.%'
         when 'admin' then a.source = 'platform' and a.actor_id is not null
         when 'security' then a.severity in ('warning','critical') else true end)
  )
  select jsonb_build_object('total', (select count(*) from matching),
    'rows', coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at desc, m.source, m.event_id desc)
       from (select * from matching order by created_at desc, source, event_id desc limit p_limit offset p_offset) m), '[]'::jsonb),
    'summary', (select jsonb_build_object('total', count(*), 'today', count(*) filter (where created_at >= date_trunc('day', now() at time zone 'Asia/Karachi') at time zone 'Asia/Karachi'),
       'admin_actions', count(*) filter (where source = 'platform' and actor_id is not null),
       'auth_events', count(*) filter (where source = 'auth' or event like 'admin.%'),
       'failed_security', count(*) filter (where event like 'security.%' or event like 'payment.gateway_%'),
       'critical', count(*) filter (where severity = 'critical')) from pg_temp.zyro_audit)) into result;
  return result;
end$$;

revoke all on function public.platform_businesses(jsonb,text,boolean,integer,integer), public.platform_business_detail(uuid),
  public.platform_users(jsonb,text,boolean,integer,integer), public.platform_user_detail(uuid),
  public.platform_subscriptions(jsonb,text,boolean,integer,integer), public.platform_invoices(jsonb,integer,integer), public.platform_invoice_detail(uuid),
  public.platform_payments(jsonb,integer,integer), public.platform_payment_detail(uuid), public.platform_gateway_status(), public.platform_coupons(),
  public.platform_trial_overview(), public.platform_overview(text), public.platform_revenue_series(date,date,text,text),
  public.platform_revenue_analytics(date,date,text), public.platform_search(text), public.platform_notifications(),
  public.platform_notifications_mark(text[],boolean), public.platform_audit(jsonb,integer,integer) from public, anon, service_role;
grant execute on function public.platform_businesses(jsonb,text,boolean,integer,integer), public.platform_business_detail(uuid),
  public.platform_users(jsonb,text,boolean,integer,integer), public.platform_user_detail(uuid),
  public.platform_subscriptions(jsonb,text,boolean,integer,integer), public.platform_invoices(jsonb,integer,integer), public.platform_invoice_detail(uuid),
  public.platform_payments(jsonb,integer,integer), public.platform_payment_detail(uuid), public.platform_gateway_status(), public.platform_coupons(),
  public.platform_trial_overview(), public.platform_overview(text), public.platform_revenue_series(date,date,text,text),
  public.platform_revenue_analytics(date,date,text), public.platform_search(text), public.platform_notifications(),
  public.platform_notifications_mark(text[],boolean), public.platform_audit(jsonb,integer,integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Administrator roles and system health
-- ---------------------------------------------------------------------------
create function public.platform_admin_roles_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.platform_require('platform.read');
  return jsonb_build_object(
    'owner', (select jsonb_build_object('user_id', o.user_id, 'email', o.email, 'active', o.active, 'updated_at', o.updated_at) from private.platform_owner o),
    'admins', coalesce((select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'email', u.email, 'role', r.role, 'active', r.active, 'granted_at', r.granted_at,
       'revoked_at', r.revoked_at, 'mfa', exists (select 1 from auth.mfa_factors f where f.user_id = r.user_id and f.status = 'verified')) order by r.granted_at desc)
       from private.platform_admin_roles r join auth.users u on u.id = r.user_id), '[]'::jsonb));
end$$;

create function public.platform_system_health() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.platform_require('platform.read');
  return jsonb_build_object(
    'database_time', now(),
    'database_version', current_setting('server_version'),
    'migrations', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'platform\_%'),
    'last_billing_cycle', (select max(created_at) from private.platform_admin_events where event = 'billing.cycle_run'),
    'last_gateway_event', (select max(received_at) from private.billing_gateway_events),
    'audit_events_24h', (select count(*) from private.platform_admin_events where created_at > now() - interval '24 hours'),
    'warnings_24h', (select count(*) from private.platform_admin_events where severity in ('warning','critical') and created_at > now() - interval '24 hours'),
    'rls_disabled_tables', (select coalesce(jsonb_agg(c.relname order by c.relname), '[]'::jsonb) from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname in ('public','private') and c.relkind = 'r' and not c.relrowsecurity));
end$$;
revoke all on function public.platform_admin_roles_list(), public.platform_system_health() from public, anon, service_role;
grant execute on function public.platform_admin_roles_list(), public.platform_system_health() to authenticated;

commit;
