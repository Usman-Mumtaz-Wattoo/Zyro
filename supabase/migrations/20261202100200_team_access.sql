-- Team access (additive): role catalog, custom roles, role assignment and
-- activation. Owner-only (staff.write), never delegable. All writes audited.
begin;

create function public.list_roles(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.subscription_role_permission(p_organization_id, 'staff.write') then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'permissions', coalesce((select jsonb_agg(to_jsonb(c) order by c.category, c.label) from public.permission_catalog c), '[]'::jsonb),
    'system_roles', coalesce((select jsonb_agg(jsonb_build_object(
        'key', s.role_key, 'label', initcap(replace(lower(s.role_key), '_', ' ')),
        'permissions', s.perms, 'assignable', s.role_key <> 'OWNER') order by s.role_key)
      from (select role_key, array_agg(permission order by permission) as perms
            from private.system_role_permissions group by role_key) s), '[]'::jsonb),
    'custom_roles', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', r.name, 'description', r.description, 'active', r.active,
        'permissions', coalesce((select array_agg(rp.permission order by rp.permission)
                                 from public.organization_role_permissions rp where rp.role_id = r.id), '{}'::text[]),
        'member_count', (select count(*) from public.organization_memberships m
                         where m.organization_id = r.organization_id and m.custom_role_id = r.id and m.active)
      ) order by lower(r.name))
      from public.organization_roles r where r.organization_id = p_organization_id), '[]'::jsonb));
end $$;

create function public.team_members(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.subscription_role_permission(p_organization_id, 'staff.write') then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'user_id', m.user_id, 'email', u.email, 'role', m.role::text,
      'role_key', coalesce(m.role_key, m.role::text), 'custom_role_id', m.custom_role_id,
      'role_label', coalesce(r.name, initcap(replace(lower(coalesce(m.role_key, m.role::text)), '_', ' '))),
      'active', m.active, 'is_owner', m.role = 'OWNER', 'joined_at', m.created_at,
      'branches', coalesce((select jsonb_agg(b.name order by b.name)
                            from public.branch_memberships bm
                            join public.branches b on b.id = bm.branch_id and b.organization_id = bm.organization_id
                            where bm.organization_id = m.organization_id and bm.user_id = m.user_id), '[]'::jsonb))
      order by m.created_at)
    from public.organization_memberships m
    join auth.users u on u.id = m.user_id
    left join public.organization_roles r on r.id = m.custom_role_id and r.organization_id = m.organization_id
    where m.organization_id = p_organization_id), '[]'::jsonb);
end $$;

create function public.save_custom_role(p_organization_id uuid, p_role_id uuid, p_name text, p_description text, p_permissions text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_name text := btrim(coalesce(p_name, '')); v_perms text[]; v_id uuid; v_old text[]; v_active boolean;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'staff.write') then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  if length(v_name) not between 2 and 60 or length(coalesce(p_description, '')) > 240 then
    raise exception 'Enter a role name of 2-60 characters' using errcode = '22023';
  end if;
  if exists (select 1 from private.system_role_permissions s
             where lower(replace(s.role_key, '_', ' ')) = lower(v_name) or lower(s.role_key) = lower(v_name)) then
    raise exception 'That name is reserved for a built-in role' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct x order by x), '{}') into v_perms from unnest(coalesce(p_permissions, '{}')) x;
  if cardinality(v_perms) > 60 or exists (
       select 1 from unnest(v_perms) k
       where not exists (select 1 from public.permission_catalog c where c.key = k and c.delegable)) then
    raise exception 'Unknown or non-delegable permission' using errcode = '22023';
  end if;
  if p_role_id is null then
    insert into public.organization_roles(organization_id, name, description, created_by)
      values (p_organization_id, v_name, coalesce(p_description, ''), auth.uid()) returning id into v_id;
    v_old := null;
  else
    select r.id, r.active into v_id, v_active from public.organization_roles r
      where r.id = p_role_id and r.organization_id = p_organization_id for update;
    if v_id is null then raise exception 'Role not found' using errcode = '22023'; end if;
    select coalesce(array_agg(permission order by permission), '{}') into v_old
      from public.organization_role_permissions where role_id = v_id;
    update public.organization_roles set name = v_name, description = coalesce(p_description, ''), updated_at = now()
      where id = v_id;
    delete from public.organization_role_permissions where role_id = v_id;
  end if;
  insert into public.organization_role_permissions(organization_id, role_id, permission)
    select p_organization_id, v_id, k from unnest(v_perms) k;
  perform private.log_audit(p_organization_id, null,
    case when p_role_id is null then 'role.created' else 'role.updated' end, 'role', v_id, v_name,
    case when v_old is null then null else jsonb_build_object('permissions', to_jsonb(v_old)) end,
    jsonb_build_object('name', v_name, 'permissions', to_jsonb(v_perms)));
  return v_id;
exception when unique_violation then
  raise exception 'A role with this name already exists' using errcode = '23505';
end $$;

create function public.set_custom_role_active(p_organization_id uuid, p_role_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'staff.write') then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  select name into v_name from public.organization_roles where id = p_role_id and organization_id = p_organization_id for update;
  if v_name is null then raise exception 'Role not found' using errcode = '22023'; end if;
  if not p_active and exists (select 1 from public.organization_memberships m
      where m.organization_id = p_organization_id and m.custom_role_id = p_role_id and m.active) then
    raise exception 'Reassign members before deactivating this role' using errcode = '22023';
  end if;
  update public.organization_roles set active = p_active, updated_at = now() where id = p_role_id;
  perform private.log_audit(p_organization_id, null,
    case when p_active then 'role.activated' else 'role.deactivated' end, 'role', p_role_id, v_name);
end $$;

-- p_role_key: a built-in role key (never OWNER) or null when p_custom_role_id is given.
create function public.set_member_role(p_organization_id uuid, p_user_id uuid, p_role_key text, p_custom_role_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.organization_memberships; v_prev text; v_new text; v_legacy boolean;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'staff.write') then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  if (p_role_key is null) = (p_custom_role_id is null) then
    raise exception 'Choose a built-in or custom role' using errcode = '22023';
  end if;
  if p_user_id = auth.uid() then raise exception 'You cannot change your own role' using errcode = '22023'; end if;
  select * into m from public.organization_memberships
    where organization_id = p_organization_id and user_id = p_user_id for update;
  if not found then raise exception 'Team member not found' using errcode = '22023'; end if;
  if m.role = 'OWNER' then raise exception 'The owner role cannot be changed' using errcode = '22023'; end if;
  v_prev := coalesce((select r.name from public.organization_roles r where r.id = m.custom_role_id), coalesce(m.role_key, m.role::text));
  if p_custom_role_id is not null then
    select name into v_new from public.organization_roles
      where id = p_custom_role_id and organization_id = p_organization_id and active;
    if v_new is null then raise exception 'Role is unavailable' using errcode = '22023'; end if;
    update public.organization_memberships set role = 'CASHIER', role_key = null, custom_role_id = p_custom_role_id
      where organization_id = p_organization_id and user_id = p_user_id;
  else
    if p_role_key = 'OWNER' or not exists (select 1 from private.system_role_permissions where role_key = p_role_key) then
      raise exception 'Role is unavailable' using errcode = '22023';
    end if;
    v_new := p_role_key;
    v_legacy := p_role_key in ('MANAGER','CASHIER','INVENTORY_MANAGER','ACCOUNTANT');
    update public.organization_memberships
      set role = case when v_legacy then p_role_key::public.organization_role else 'CASHIER' end,
          role_key = case when v_legacy then null else p_role_key end,
          custom_role_id = null
      where organization_id = p_organization_id and user_id = p_user_id;
  end if;
  perform private.log_audit(p_organization_id, null, 'staff.role_changed', 'membership', p_user_id, null,
    jsonb_build_object('role', v_prev), jsonb_build_object('role', v_new));
end $$;

create function public.set_member_active(p_organization_id uuid, p_user_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.organization_memberships;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'staff.write') then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then raise exception 'You cannot change your own access' using errcode = '22023'; end if;
  select * into m from public.organization_memberships
    where organization_id = p_organization_id and user_id = p_user_id for update;
  if not found then raise exception 'Team member not found' using errcode = '22023'; end if;
  if m.role = 'OWNER' then raise exception 'The owner cannot be deactivated' using errcode = '22023'; end if;
  if m.active is distinct from p_active then
    update public.organization_memberships set active = p_active
      where organization_id = p_organization_id and user_id = p_user_id;
    perform private.log_audit(p_organization_id, null,
      case when p_active then 'staff.activated' else 'staff.deactivated' end, 'membership', p_user_id, null,
      jsonb_build_object('active', m.active), jsonb_build_object('active', p_active));
  end if;
end $$;

revoke all on function public.list_roles(uuid), public.team_members(uuid),
  public.save_custom_role(uuid,uuid,text,text,text[]), public.set_custom_role_active(uuid,uuid,boolean),
  public.set_member_role(uuid,uuid,text,uuid), public.set_member_active(uuid,uuid,boolean) from public, anon;
grant execute on function public.list_roles(uuid), public.team_members(uuid),
  public.save_custom_role(uuid,uuid,text,text,text[]), public.set_custom_role_active(uuid,uuid,boolean),
  public.set_member_role(uuid,uuid,text,uuid), public.set_member_active(uuid,uuid,boolean) to authenticated;

commit;
