-- Audit viewer (additive): paginated, filtered, branch-scoped read for audit.read holders.
begin;
create function public.audit_events(
  p_organization_id uuid, p_action text default null, p_from timestamptz default null,
  p_to timestamptz default null, p_limit integer default 26, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.subscription_role_permission(p_organization_id, 'audit.read') then
    raise exception 'Audit access denied' using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 101 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception 'Invalid page' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(r) order by r.created_at desc, r.id desc) from (
      select a.id, a.created_at, a.action, a.entity_type, a.entity_ref, a.entity_id, a.actor_role,
             b.name as branch_name, u.email as actor_email, a.previous_value, a.new_value
      from public.audit_logs a
      left join public.branches b on b.id = a.branch_id and b.organization_id = a.organization_id
      left join auth.users u on u.id = a.actor_id
      where a.organization_id = p_organization_id
        and (a.branch_id is null or private.can_access_branch(p_organization_id, a.branch_id))
        and (p_action is null or p_action = '' or starts_with(a.action, p_action))
        and (p_from is null or a.created_at >= p_from)
        and (p_to is null or a.created_at < p_to)
      order by a.created_at desc, a.id desc
      limit p_limit offset p_offset) r), '[]'::jsonb);
end $$;
revoke all on function public.audit_events(uuid,text,timestamptz,timestamptz,integer,integer) from public, anon;
grant execute on function public.audit_events(uuid,text,timestamptz,timestamptz,integer,integer) to authenticated;
commit;
