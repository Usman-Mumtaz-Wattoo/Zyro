create function public.customer_khata_balances(p_org uuid, p_limit integer, p_offset integer)
returns table(customer_id uuid, full_name text, balance_minor text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.has_permission(p_org,'sales.read') then
    raise exception 'Customer access denied' using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 101 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception 'Invalid page' using errcode = '22023';
  end if;

  return query
  select c.id, c.full_name, balances.due::text
  from (
    select entry.customer_id, sum(entry.amount_minor) as due
    from private.customer_credit_entries entry
    where entry.organization_id = p_org
    group by entry.customer_id
    having sum(entry.amount_minor) > 0
  ) balances
  join public.customers c on c.organization_id = p_org and c.id = balances.customer_id
  order by lower(c.full_name), c.id
  limit p_limit offset p_offset;
end $$;

revoke all on function public.customer_khata_balances(uuid,integer,integer) from public, anon, authenticated, service_role;
grant execute on function public.customer_khata_balances(uuid,integer,integer) to authenticated;
