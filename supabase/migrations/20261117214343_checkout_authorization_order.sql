begin;
create or replace function public.complete_sale_for_customer(
 p_organization_id uuid,p_branch_id uuid,p_idempotency_key uuid,p_customer_id uuid,
 p_payment_method public.payment_method,p_cash_received numeric,p_discount_minor bigint,p_items jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid();v_result jsonb;v_sale uuid;v_existing uuid;
begin
 if v_user is null or not public.has_permission(p_organization_id,'pos.sell')
    or not private.can_access_branch(p_organization_id,p_branch_id) then
  raise exception 'Sale access denied' using errcode='42501';
 end if;
 if p_customer_id is not null and not exists(
   select 1 from public.customers
   where id=p_customer_id and organization_id=p_organization_id
 ) then
  raise exception 'Customer not found in business' using errcode='22023';
 end if;
 v_result:=public.complete_sale(
   p_organization_id,p_branch_id,p_idempotency_key,p_payment_method,
   p_cash_received,p_discount_minor,p_items
 );
 v_sale:=(v_result->>'sale_id')::uuid;
 if p_customer_id is not null then
  select customer_id into v_existing from public.sales
   where id=v_sale and organization_id=p_organization_id;
  if v_existing is not null and v_existing is distinct from p_customer_id then
   raise exception 'Idempotent key reused for another customer' using errcode='22023';
  end if;
  update public.sales set customer_id=p_customer_id
   where id=v_sale and organization_id=p_organization_id;
 end if;
 return v_result;
end $$;
revoke all on function public.complete_sale_for_customer(uuid,uuid,uuid,uuid,public.payment_method,numeric,bigint,jsonb) from public,anon;
grant execute on function public.complete_sale_for_customer(uuid,uuid,uuid,uuid,public.payment_method,numeric,bigint,jsonb) to authenticated;
commit;
