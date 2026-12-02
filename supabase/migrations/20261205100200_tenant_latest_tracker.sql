-- Lets the signed-in owner's return/refresh flow find the gateway tracker of their own invoice
-- when the payment gateway's redirect does not carry it. Read-only; owner of that invoice only.
create function public.tenant_latest_tracker(p_invoice uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare inv private.billing_invoices; ref text;
begin
  select * into inv from private.billing_invoices where id = p_invoice;
  if not found or auth.uid() is null or private.current_org_role(inv.organization_id) is distinct from 'OWNER' then
    raise exception 'Business owner access required' using errcode = '42501'; end if;
  select gateway_reference into ref from private.billing_payments
   where invoice_id = p_invoice and gateway = 'SAFEPAY' and gateway_reference is not null
   order by created_at desc limit 1;
  return ref;
end$$;
revoke all on function public.tenant_latest_tracker(uuid) from public, anon, service_role;
grant execute on function public.tenant_latest_tracker(uuid) to authenticated;
