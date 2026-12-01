begin;
create function public.invoice_cashier_name(p_organization_id uuid,p_sale_id uuid)
returns text language plpgsql stable security definer set search_path='' as $$
declare v_name text;
begin
 if auth.uid() is null or not public.has_permission(p_organization_id,'sales.read') then
 raise exception 'Invoice access denied' using errcode='42501'; end if;
 select coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'),''),nullif(btrim(u.raw_user_meta_data->>'name'),''),'Staff member')
 into v_name from public.sales s join auth.users u on u.id=s.cashier_id
 where s.id=p_sale_id and s.organization_id=p_organization_id and private.can_access_branch(s.organization_id,s.branch_id);
 if not found then raise exception 'Invoice unavailable' using errcode='42501'; end if;
 return left(v_name,120);
end $$;
revoke all on function public.invoice_cashier_name(uuid,uuid) from public,anon;
grant execute on function public.invoice_cashier_name(uuid,uuid) to authenticated;
commit;
