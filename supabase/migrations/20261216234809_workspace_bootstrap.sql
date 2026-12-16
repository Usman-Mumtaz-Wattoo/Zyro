create function public.get_workspace_bootstrap() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare membership record; organization_name text; branch_list jsonb; subscription jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;

  select m.organization_id, m.role into membership
  from public.organization_memberships m
  where m.user_id = auth.uid() and m.active
  order by m.created_at, m.organization_id limit 1;
  if not found then return null; end if;

  select o.name into strict organization_name
  from public.organizations o where o.id = membership.organization_id;
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name, b.id), '[]'::jsonb)
  into branch_list from public.branches b
  where b.organization_id = membership.organization_id and b.active;

  if membership.role::text = 'OWNER' then
    select jsonb_build_object('status', s.status, 'billing_interval', s.billing_interval,
      'trial_end', s.trial_end, 'period_end', s.period_end)
    into subscription from public.organization_subscriptions s where s.organization_id = membership.organization_id;
  end if;

  return jsonb_build_object('organization_id', membership.organization_id, 'role', membership.role,
    'organization_name', organization_name, 'access', public.my_access(membership.organization_id),
    'branches', branch_list, 'subscription', subscription, 'gate', public.subscription_gate(membership.organization_id));
end $$;

revoke all on function public.get_workspace_bootstrap() from public, anon, authenticated, service_role;
grant execute on function public.get_workspace_bootstrap() to authenticated;
