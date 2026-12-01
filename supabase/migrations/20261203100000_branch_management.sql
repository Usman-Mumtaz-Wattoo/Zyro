-- Branch management: details, create/edit/deactivate, and staff branch assignment. Additive.
alter table public.branches
  add column if not exists address text check (address is null or length(address) <= 300),
  add column if not exists phone text check (phone is null or length(phone) <= 40);

create function public.create_branch(p_organization_id uuid, p_name text, p_address text, p_phone text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_name text := btrim(coalesce(p_name, ''));
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'settings.write') then raise exception 'Only the business owner can manage branches' using errcode = '42501'; end if;
  if length(v_name) not between 2 and 120 then raise exception 'Branch name must be 2-120 characters' using errcode = '22023'; end if;
  if exists (select 1 from public.branches where organization_id = p_organization_id and lower(name) = lower(v_name)) then raise exception 'A branch with this name already exists' using errcode = '23505'; end if;
  insert into public.branches(organization_id, name, address, phone) values (p_organization_id, v_name, nullif(btrim(p_address), ''), nullif(btrim(p_phone), '')) returning id into v_id;
  perform private.log_audit(p_organization_id, v_id, 'branch.created', 'branch', v_id, v_name);
  return v_id;
end $$;

create function public.update_branch(p_organization_id uuid, p_branch_id uuid, p_name text, p_address text, p_phone text, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.branches; v_name text := btrim(coalesce(p_name, ''));
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'settings.write') then raise exception 'Only the business owner can manage branches' using errcode = '42501'; end if;
  select * into b from public.branches where id = p_branch_id and organization_id = p_organization_id for update;
  if not found then raise exception 'Branch not found' using errcode = '22023'; end if;
  if length(v_name) not between 2 and 120 then raise exception 'Branch name must be 2-120 characters' using errcode = '22023'; end if;
  if exists (select 1 from public.branches where organization_id = p_organization_id and id <> p_branch_id and lower(name) = lower(v_name)) then raise exception 'A branch with this name already exists' using errcode = '23505'; end if;
  if b.active and not coalesce(p_active, b.active) then
    if (select count(*) from public.branches where organization_id = p_organization_id and active) <= 1 then raise exception 'At least one branch must stay active' using errcode = '22023'; end if;
    if exists (select 1 from public.register_sessions where organization_id = p_organization_id and branch_id = p_branch_id and status = 'open') then raise exception 'Close the open register at this branch first' using errcode = '22023'; end if;
    if exists (select 1 from public.stock_counts where organization_id = p_organization_id and branch_id = p_branch_id and status = 'open') then raise exception 'Apply or cancel the open stock count at this branch first' using errcode = '22023'; end if;
  end if;
  update public.branches set name = v_name, address = nullif(btrim(p_address), ''), phone = nullif(btrim(p_phone), ''), active = coalesce(p_active, active) where id = p_branch_id;
  perform private.log_audit(p_organization_id, p_branch_id, case when b.active and not coalesce(p_active, b.active) then 'branch.deactivated' when not b.active and coalesce(p_active, b.active) then 'branch.reactivated' else 'branch.updated' end,
    'branch', p_branch_id, v_name, jsonb_build_object('name', b.name, 'active', b.active), jsonb_build_object('name', v_name, 'active', coalesce(p_active, b.active)));
end $$;

-- Replaces a member's branch assignments. The owner has organisation-wide access and cannot be restricted.
create function public.set_member_branches(p_organization_id uuid, p_user_id uuid, p_branch_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.organization_memberships; v_ids uuid[] := coalesce(p_branch_ids, '{}'); v_old uuid[];
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'staff.write') then raise exception 'Owner access required' using errcode = '42501'; end if;
  select * into m from public.organization_memberships where organization_id = p_organization_id and user_id = p_user_id for update;
  if not found then raise exception 'Member not found' using errcode = '22023'; end if;
  if m.role = 'OWNER' then raise exception 'The owner has access to every branch' using errcode = '22023'; end if;
  if cardinality(v_ids) = 0 then raise exception 'Choose at least one branch' using errcode = '22023'; end if;
  if (select count(*) from public.branches where organization_id = p_organization_id and active and id = any(v_ids)) <> (select count(distinct x) from unnest(v_ids) x) then
    raise exception 'Choose active branches of this business' using errcode = '22023'; end if;
  select coalesce(array_agg(branch_id order by branch_id), '{}') into v_old from public.branch_memberships where organization_id = p_organization_id and user_id = p_user_id;
  delete from public.branch_memberships where organization_id = p_organization_id and user_id = p_user_id and branch_id <> all(v_ids);
  insert into public.branch_memberships(organization_id, branch_id, user_id) select p_organization_id, x, p_user_id from (select distinct unnest(v_ids) x) s on conflict do nothing;
  perform private.log_audit(p_organization_id, null, 'staff.branches_changed', 'member', p_user_id, null, jsonb_build_object('branch_ids', v_old), jsonb_build_object('branch_ids', (select array_agg(x order by x) from (select distinct unnest(v_ids) x) s)));
end $$;

create function public.branch_overview(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'staff.write') then raise exception 'Owner access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'branches', coalesce((select jsonb_agg(to_jsonb(x) order by x.active desc, x.name) from (
      select b.id, b.name, b.address, b.phone, b.active,
        (select count(*) from public.branch_memberships bm join public.organization_memberships om on om.organization_id = bm.organization_id and om.user_id = bm.user_id and om.active
          where bm.organization_id = b.organization_id and bm.branch_id = b.id) as staff_count,
        (select count(*) from public.register_sessions r where r.organization_id = b.organization_id and r.branch_id = b.id and r.status = 'open') as open_registers
      from public.branches b where b.organization_id = p_organization_id) x), '[]'::jsonb),
    'members', coalesce((select jsonb_agg(to_jsonb(y) order by y.email) from (
      select m.user_id, u.email, m.role = 'OWNER' as is_owner, m.active,
        coalesce(r.name, initcap(replace(lower(coalesce(m.role_key, m.role::text)), '_', ' '))) as role_label,
        coalesce((select jsonb_agg(bm.branch_id) from public.branch_memberships bm where bm.organization_id = m.organization_id and bm.user_id = m.user_id), '[]'::jsonb) as branch_ids
      from public.organization_memberships m join auth.users u on u.id = m.user_id
      left join public.organization_roles r on r.id = m.custom_role_id and r.organization_id = m.organization_id
      where m.organization_id = p_organization_id) y), '[]'::jsonb));
end $$;

revoke all on function public.create_branch(uuid,text,text,text), public.update_branch(uuid,uuid,text,text,text,boolean),
  public.set_member_branches(uuid,uuid,uuid[]), public.branch_overview(uuid) from public, anon;
grant execute on function public.create_branch(uuid,text,text,text), public.update_branch(uuid,uuid,text,text,text,boolean),
  public.set_member_branches(uuid,uuid,uuid[]), public.branch_overview(uuid) to authenticated;
