begin;

-- Expose only selected identity and membership fields to a verified platform owner.
-- No Auth metadata, credentials, factors, session records or tokens leave this RPC.
create function public.platform_user_directory(
  p_search text default '', p_user uuid default null,
  p_limit integer default 20, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if not private.subscription_admin() then
    raise exception 'Platform owner required' using errcode = '42501';
  end if;
  if p_search is null or length(p_search) > 100 or p_limit is null or p_limit < 1 or p_limit > 50
    or p_offset is null or p_offset < 0 or p_offset > 10000 then
    raise exception 'Invalid user directory request' using errcode = '22023';
  end if;

  with matching as (
    select u.id, u.email, u.created_at, u.email_confirmed_at, u.last_sign_in_at
    from auth.users u
    where (p_user is null or u.id = p_user)
      and (btrim(p_search) = '' or position(lower(btrim(p_search)) in lower(coalesce(u.email,''))) > 0
        or position(lower(btrim(p_search)) in lower(u.id::text)) > 0)
  ), page as (
    select * from matching order by created_at desc, id desc limit p_limit offset p_offset
  ), details as (
    select p.id, p.email, p.created_at, (p.email_confirmed_at is not null) as email_confirmed,
      p.last_sign_in_at,
      exists(select 1 from private.platform_owner owner_record
        where owner_record.user_id = p.id and owner_record.active) as platform_owner,
      (select count(*) from public.organization_memberships m
        where m.user_id = p.id and m.active) as active_businesses,
      case when p_user is not null then coalesce((
        select jsonb_agg(jsonb_build_object(
          'organization_id', m.organization_id, 'organization_name', o.name,
          'role', m.role::text, 'active', m.active,
          'branches', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name)
            order by b.name, b.id)
            from public.branch_memberships bm join public.branches b on b.id = bm.branch_id
            where bm.user_id = p.id and bm.organization_id = m.organization_id and b.active), '[]'::jsonb)
        ) order by o.name, m.organization_id)
        from public.organization_memberships m
        join public.organizations o on o.id = m.organization_id
        where m.user_id = p.id
      ), '[]'::jsonb) else null end as memberships
    from page p
  )
  select jsonb_build_object(
    'total', (select count(*) from matching),
    'users', coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at desc, d.id desc)
      from details d), '[]'::jsonb)
  ) into result;
  return result;
end$$;

revoke all on function public.platform_user_directory(text,uuid,integer,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.platform_user_directory(text,uuid,integer,integer) to authenticated;

commit;
