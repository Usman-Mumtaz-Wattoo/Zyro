-- Business-owner billing: owner-only functions over the EXISTING billing tables.
-- No new tables. Nothing here activates a subscription: activation still happens only in
-- billing_gateway_ingest -> apply_paid_invoice after the server verifies the tracker with Safepay.

-- Trial eligibility for the caller's own business: no subscription row exists and trials are enabled.
create function public.tenant_trial_eligibility(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.trial_configuration; plan_name text;
begin
  if auth.uid() is null or private.current_org_role(p_org) is distinct from 'OWNER' then
    raise exception 'Business owner access required' using errcode = '42501'; end if;
  select * into c from public.trial_configuration where singleton;
  select name into plan_name from public.subscription_plans where id = c.plan_id and code = 'starter' and active and plan_type = 'PAID';
  return jsonb_build_object(
    'eligible', coalesce(c.enabled, false) and plan_name is not null
      and not exists (select 1 from public.organization_subscriptions where organization_id = p_org)
      and not exists (select 1 from public.subscription_events where organization_id = p_org),
    'days', c.duration_days, 'plan', plan_name);
end$$;

-- Starts the configured Starter trial for the caller's own business, once.
create function public.tenant_start_trial(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.current_org_role(p_org) is distinct from 'OWNER' then
    raise exception 'Business owner access required' using errcode = '42501'; end if;
  perform 1 from public.organizations where id = p_org for update;
  if not found then raise exception 'Business not found' using errcode = '22023'; end if;
  if not coalesce((public.tenant_trial_eligibility(p_org)->>'eligible')::boolean, false) then
    raise exception 'This business is not eligible for a free trial' using errcode = '22023'; end if;
  perform private.start_trial(p_org);
  if not exists (select 1 from public.organization_subscriptions where organization_id = p_org) then
    raise exception 'The trial could not be started' using errcode = '22023'; end if;
end$$;

-- The amount to collect comes from the stored invoice, never from the browser.
create function private.tenant_open_invoice(p_org uuid, p_invoice uuid) returns private.billing_invoices
language plpgsql security definer set search_path = '' as $$
declare inv private.billing_invoices;
begin
  if auth.uid() is null or private.current_org_role(p_org) is distinct from 'OWNER' then
    raise exception 'Business owner access required' using errcode = '42501'; end if;
  select * into inv from private.billing_invoices where id = p_invoice and organization_id = p_org for update;
  if not found or inv.kind not in ('ACTIVATION','RENEWAL') or inv.test_mode
     or inv.status not in ('ISSUED','PARTIALLY_PAID','OVERDUE')
     or inv.total_minor - inv.amount_paid_minor - inv.amount_credited_minor <= 0 then
    raise exception 'This invoice is not open for payment' using errcode = '22023'; end if;
  return inv;
end$$;
revoke all on function private.tenant_open_invoice(uuid, uuid) from public, anon, authenticated, service_role;

create function public.tenant_checkout_invoice(p_org uuid, p_invoice uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare inv private.billing_invoices;
begin
  inv := private.tenant_open_invoice(p_org, p_invoice);
  return jsonb_build_object('id', inv.id, 'number', inv.number, 'currency', inv.currency,
    'outstanding_minor', (inv.total_minor - inv.amount_paid_minor - inv.amount_credited_minor)::text);
end$$;

-- Records a PENDING Safepay sandbox payment for the caller's own open invoice.
create function public.tenant_start_gateway_payment(p_org uuid, p_invoice uuid, p_tracker text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare inv private.billing_invoices; pay uuid;
begin
  inv := private.tenant_open_invoice(p_org, p_invoice);
  if not coalesce((private.setting('payments','safepay_enabled'))::boolean, true) then
    raise exception 'The Safepay gateway is disabled' using errcode = '42501'; end if;
  if p_tracker !~ '^track_[A-Za-z0-9-]{8,100}$' then raise exception 'Invalid gateway tracker' using errcode = '22023'; end if;
  if exists (select 1 from private.billing_payments where invoice_id = inv.id and status in ('PROCESSING','SUCCEEDED')) then
    raise exception 'A payment for this invoice is already being confirmed' using errcode = '22023'; end if;
  insert into private.billing_payments(invoice_id, organization_id, gateway, environment, method, status, amount_minor, currency, gateway_reference, created_by)
  values (inv.id, inv.organization_id, 'SAFEPAY', 'SANDBOX', 'CARD', 'PENDING',
    inv.total_minor - inv.amount_paid_minor - inv.amount_credited_minor, inv.currency, p_tracker, auth.uid()) returning id into pay;
  perform private.platform_log('payment.tenant_session_created', 'payment', pay, inv.organization_id, 'info', null,
    jsonb_build_object('invoice', inv.number, 'tracker', p_tracker));
  return pay;
end$$;

-- Payment history for the caller's own business (customer-safe fields only).
create function public.tenant_payment_history(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.current_org_role(p_org) is distinct from 'OWNER' then
    raise exception 'Business owner access required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'date', coalesce(p.succeeded_at, p.created_at), 'reference', coalesce(p.gateway_reference, p.external_reference),
      'invoice_number', i.number, 'plan', sp.name, 'billing_interval', i.billing_interval, 'amount_minor', p.amount_minor,
      'currency', p.currency, 'status', p.status, 'provider', case p.gateway when 'SAFEPAY' then 'Safepay (sandbox)' else 'Offline' end,
      'failure_reason', p.failure_reason) order by p.created_at desc)
    from (select * from private.billing_payments where organization_id = p_org order by created_at desc limit 25) p
    join private.billing_invoices i on i.id = p.invoice_id and not i.test_mode
    left join public.subscription_plans sp on sp.id = i.plan_id), '[]'::jsonb);
end$$;

revoke all on function public.tenant_trial_eligibility(uuid), public.tenant_start_trial(uuid), public.tenant_checkout_invoice(uuid, uuid),
  public.tenant_start_gateway_payment(uuid, uuid, text), public.tenant_payment_history(uuid) from public, anon, service_role;
grant execute on function public.tenant_trial_eligibility(uuid), public.tenant_start_trial(uuid), public.tenant_checkout_invoice(uuid, uuid),
  public.tenant_start_gateway_payment(uuid, uuid, text), public.tenant_payment_history(uuid) to authenticated;
