create function public.search_workspace_customers(
  p_org uuid, p_search text, p_limit integer, p_offset integer, p_include_phone boolean default false
)
returns table(id uuid, full_name text, phone text, email text)
language plpgsql stable security invoker set search_path = '' as $$
declare
  term text := lower(btrim(coalesce(p_search, '')));
begin
  if auth.uid() is null or not public.has_permission(p_org, 'sales.read') then
    raise exception 'Customer access denied' using errcode = '42501';
  end if;
  if length(term) not between 1 and 100
    or p_limit is null or p_limit not between 1 and 101
    or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception 'Invalid customer search' using errcode = '22023';
  end if;

  return query
  select c.id, c.full_name, c.phone, c.email
  from public.customers c
  cross join lateral (
    select lower(btrim(c.full_name)) as name,
      case when p_include_phone then lower(btrim(coalesce(c.phone, ''))) else '' end as phone
  ) fields
  where c.organization_id = p_org
    and (strpos(fields.name, term) > 0 or strpos(fields.phone, term) > 0)
  order by
    case
      when fields.name = term or fields.phone = term then 4
      when starts_with(fields.name, term) or starts_with(fields.phone, term) then 3
      when strpos(' ' || regexp_replace(fields.name, '[^[:alnum:]]+', ' ', 'g'),
        ' ' || regexp_replace(term, '[^[:alnum:]]+', ' ', 'g')) > 0 then 2
      else 1
    end desc,
    length(fields.name), fields.name, c.id
  limit p_limit offset p_offset;
end $$;

revoke all on function public.search_workspace_customers(uuid,text,integer,integer,boolean) from public, anon, authenticated, service_role;
grant execute on function public.search_workspace_customers(uuid,text,integer,integer,boolean) to authenticated;
