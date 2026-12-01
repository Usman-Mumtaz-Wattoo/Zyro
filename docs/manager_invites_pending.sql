begin;
create or replace function public.create_staff_invitation(p_organization_id uuid,p_email text,p_role public.organization_role,p_branch_ids uuid[],p_token_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_email text;
begin
  if auth.uid() is null or not coalesce(private.current_org_role(p_organization_id)='OWNER' or (private.current_org_role(p_organization_id)='MANAGER' and p_role='CASHIER' and p_branch_ids is not null and not exists(select 1 from unnest(p_branch_ids) bid where not private.can_access_branch(p_organization_id,bid))),false) then
    raise exception 'Owner access required' using errcode='42501';
  end if;
  v_email := lower(btrim(p_email));
  if v_email is null or length(v_email) not between 3 and 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+$'
     or p_role is null or p_role='OWNER' or p_token_hash !~ '^[0-9a-f]{64}$' or p_token_hash is null
     or p_branch_ids is null or cardinality(p_branch_ids) not between 1 and 100 then
    raise exception 'Invalid invitation' using errcode='22023';
  end if;
  if (select count(distinct b.id) from public.branches b
      where b.organization_id=p_organization_id and b.id=any(p_branch_ids) and b.active) <> cardinality(p_branch_ids) then
    raise exception 'A selected branch is unavailable' using errcode='22023';
  end if;
  insert into public.staff_invitations(organization_id,email,role,branch_ids,token_hash,created_by)
    values(p_organization_id,v_email,p_role,p_branch_ids,p_token_hash,auth.uid()) returning id into v_id;
  insert into public.audit_logs(organization_id,actor_id,action,entity_id)
    values(p_organization_id,auth.uid(),'staff.invitation_created',v_id);
  return v_id;
end $$;
create or replace function public.accept_staff_invitation(p_token_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_inv public.staff_invitations%rowtype; v_user uuid := auth.uid(); v_email text;
begin
  if v_user is null or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid invitation' using errcode='22023';
  end if;
  select lower(u.email) into v_email from auth.users u where u.id=v_user and u.email_confirmed_at is not null;
  if v_email is null then raise exception 'Confirm your email first' using errcode='42501'; end if;
  select * into v_inv from public.staff_invitations where token_hash=p_token_hash for update;
  if not found or v_inv.accepted_at is not null or v_inv.revoked_at is not null or v_inv.expires_at<=now() or v_inv.email<>v_email then
    raise exception 'Invitation unavailable' using errcode='22023';
  end if;
  if exists(select 1 from public.organization_memberships m where m.user_id=v_user and m.active) then
    raise exception 'Account already belongs to a business' using errcode='22023';
  end if;
  if (select count(distinct b.id) from public.branches b where b.organization_id=v_inv.organization_id and b.id=any(v_inv.branch_ids) and b.active)
      <> cardinality(v_inv.branch_ids) then
    raise exception 'A selected branch is unavailable' using errcode='22023';
  end if;
  if not exists(select 1 from public.organization_memberships creator
    where creator.organization_id=v_inv.organization_id and creator.user_id=v_inv.created_by and creator.active
    and (creator.role='OWNER' or (creator.role='MANAGER' and v_inv.role='CASHIER' and not exists(
      select 1 from unnest(v_inv.branch_ids) bid where not exists(select 1 from public.branch_memberships bm
      where bm.organization_id=v_inv.organization_id and bm.user_id=v_inv.created_by and bm.branch_id=bid)))))
    then raise exception 'Inviter no longer has access' using errcode='42501'; end if;
  insert into public.organization_memberships(organization_id,user_id,role,active)
    values(v_inv.organization_id,v_user,v_inv.role,true)
    on conflict(organization_id,user_id) do update set role=excluded.role,active=true;
  delete from public.branch_memberships where organization_id=v_inv.organization_id and user_id=v_user;
  insert into public.branch_memberships(organization_id,branch_id,user_id)
    select v_inv.organization_id,b.id,v_user from public.branches b
    where b.organization_id=v_inv.organization_id and b.id=any(v_inv.branch_ids) and b.active;
  update public.staff_invitations set accepted_at=now() where id=v_inv.id;
  insert into public.audit_logs(organization_id,actor_id,action,entity_id)
    values(v_inv.organization_id,v_user,'staff.invitation_accepted',v_inv.id);
  return v_inv.organization_id;
end $$;
commit;
