begin;

-- Platform-only read access without widening tenant table policies or grants.
create function public.platform_business_directory(
  p_search text default '', p_organization uuid default null,
  p_limit integer default 20, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if not private.subscription_admin() then
    raise exception 'Platform owner required' using errcode = '42501';
  end if;
  if p_search is null or length(p_search) > 100 or p_limit is null or p_limit < 1 or p_limit > 50
    or p_offset is null or p_offset < 0 or p_offset > 10000 then
    raise exception 'Invalid business directory request' using errcode = '22023';
  end if;

  with matching as (
    select o.id, o.name, o.currency, o.created_at
    from public.organizations o
    where (p_organization is null or o.id = p_organization)
      and (btrim(p_search) = '' or position(lower(btrim(p_search)) in lower(o.name)) > 0)
  ), page as (
    select * from matching order by created_at desc, id desc limit p_limit offset p_offset
  ), details as (
    select p.id, p.name, p.currency, p.created_at,
      (select count(*) from public.branches b where b.organization_id = p.id and b.active) as branches,
      (select count(*) from public.organization_memberships m where m.organization_id = p.id and m.active) as staff,
      (select count(*) from public.products pr where pr.organization_id = p.id and pr.active) as products,
      s.status as subscription_status, s.billing_interval, sp.name as plan_name,
      case when p_organization is not null then
        coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'active', b.active)
          order by b.name, b.id) from public.branches b where b.organization_id = p.id), '[]'::jsonb)
      else null end as branch_details,
      case when p_organization is not null then
        coalesce((select jsonb_object_agg(role, members) from (
          select m.role::text as role, count(*) as members from public.organization_memberships m
          where m.organization_id = p.id and m.active group by m.role
        ) roles), '{}'::jsonb)
      else null end as staff_roles
    from page p
    left join public.organization_subscriptions s on s.organization_id = p.id
    left join public.subscription_plans sp on sp.id = s.plan_id
  )
  select jsonb_build_object(
    'total', (select count(*) from matching),
    'businesses', coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at desc, d.id desc) from details d), '[]'::jsonb)
  ) into result;
  return result;
end$$;

revoke all on function public.platform_business_directory(text,uuid,integer,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.platform_business_directory(text,uuid,integer,integer) to authenticated;

commit;
