-- A recipient can load the acceptance screen using the emailed, high-entropy token.
create function public.staff_invitation_preview(p_token_hash text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'email', i.email,
    'role', i.role,
    'existing_account', exists (
      select 1 from auth.users u where lower(u.email) = i.email and u.email_confirmed_at is not null
    ),
    'needs_password', exists (
      select 1 from auth.users u where u.id = auth.uid() and lower(u.email) = i.email
        and u.email_confirmed_at is not null and coalesce(u.encrypted_password, '') = ''
    )
  )
  from public.staff_invitations i
  where p_token_hash ~ '^[0-9a-f]{64}$'
    and i.token_hash = p_token_hash
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at > now()
    and cardinality(i.branch_ids) = (
      select count(*) from public.branches b
      where b.organization_id = i.organization_id and b.id = any(i.branch_ids) and b.active
    )
    and exists (
      select 1 from public.organization_memberships m
      where m.organization_id = i.organization_id and m.user_id = i.created_by and m.active
        and (m.role = 'OWNER' or (m.role = 'MANAGER' and i.role = 'CASHIER' and not exists (
          select 1 from unnest(i.branch_ids) as invited(branch_id)
          where not exists (
            select 1 from public.branch_memberships bm
            where bm.organization_id = i.organization_id and bm.user_id = i.created_by and bm.branch_id = invited.branch_id
          )
        )))
    );
$$;
revoke all on function public.staff_invitation_preview(text) from public, anon, authenticated, service_role;
grant execute on function public.staff_invitation_preview(text) to anon, authenticated;
