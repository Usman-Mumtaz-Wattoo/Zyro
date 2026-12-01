begin;
drop policy staff_invitations_owner_read on public.staff_invitations;
create policy staff_invitations_owner_read on public.staff_invitations for select to authenticated
  using (private.current_org_role(organization_id) = 'OWNER');
commit;
