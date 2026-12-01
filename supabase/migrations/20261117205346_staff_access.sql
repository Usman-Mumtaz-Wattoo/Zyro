begin;
create function public.add_staff_member(p_organization_id uuid,p_email text,p_role public.organization_role,p_branch_ids uuid[])
returns uuid language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=auth.uid();v_user uuid;v_email text;v_branch uuid;
begin
 if v_owner is null or public.current_org_role(p_organization_id) is distinct from 'OWNER'::public.organization_role then raise exception 'Owner access required' using errcode='42501';end if;
 if p_email is null or length(btrim(p_email)) not between 3 and 254 or p_role is null or p_role='OWNER' then raise exception 'Invalid staff details' using errcode='22023';end if;
 if p_branch_ids is null or cardinality(p_branch_ids)=0 or cardinality(p_branch_ids)>100 then raise exception 'Select at least one branch' using errcode='22023';end if;
 v_email:=lower(btrim(p_email));
 select u.id into v_user from auth.users u where lower(u.email)=v_email and u.email_confirmed_at is not null;
 if v_user is null then raise exception 'Confirmed account not found' using errcode='22023';end if;
 if v_user=v_owner then raise exception 'Owner already belongs to the business' using errcode='22023';end if;
 foreach v_branch in array p_branch_ids loop
  perform 1 from public.branches where organization_id=p_organization_id and id=v_branch and active;
  if not found then raise exception 'A selected branch is unavailable' using errcode='22023';end if;
 end loop;
 insert into public.organization_memberships(organization_id,user_id,role) values(p_organization_id,v_user,p_role)
  on conflict(organization_id,user_id) do update set role=excluded.role,active=true;
 delete from public.branch_memberships where organization_id=p_organization_id and user_id=v_user;
 insert into public.branch_memberships(organization_id,branch_id,user_id)
  select p_organization_id,b.id,v_user from public.branches b where b.organization_id=p_organization_id and b.id=any(p_branch_ids) and b.active;
 insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,v_owner,'staff.access_granted',v_user);
 return v_user;
end $$;
revoke all on function public.add_staff_member(uuid,text,public.organization_role,uuid[]) from public,anon;
grant execute on function public.add_staff_member(uuid,text,public.organization_role,uuid[]) to authenticated;
commit;


