-- Audit foundation (additive): richer, append-only audit trail.
-- Existing rows and the existing (organization_id, actor_id, action, entity_id)
-- insert pattern keep working; new columns are optional.
begin;

alter table public.audit_logs
  add column branch_id uuid,
  add column entity_type text check (entity_type is null or length(entity_type) between 1 and 60),
  add column entity_ref text check (entity_ref is null or length(entity_ref) <= 200),
  add column previous_value jsonb check (previous_value is null or jsonb_typeof(previous_value) in ('object','array')),
  add column new_value jsonb check (new_value is null or jsonb_typeof(new_value) in ('object','array')),
  add column details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  add column actor_role text,
  add constraint audit_logs_branch_fk foreign key (organization_id, branch_id) references public.branches(organization_id, id);
create index audit_org_entity on public.audit_logs(organization_id, entity_type, created_at desc);
create index audit_org_actor on public.audit_logs(organization_id, actor_id, created_at desc);

-- Append-only: no UPDATE, DELETE or TRUNCATE by any application role.
create function private.audit_immutable() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Audit records are append-only' using errcode = '42501';
end $$;
create trigger audit_logs_append_only before update or delete on public.audit_logs
  for each row execute function private.audit_immutable();
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function private.audit_immutable();

-- Secrets must never reach the log, even if a caller passes them by mistake.
create function private.scrub_audit(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb; r jsonb;
begin
  if p is null then return null; end if;
  if jsonb_typeof(p) = 'object' then
    r := '{}'::jsonb;
    for k, v in select * from jsonb_each(p) loop
      if k ~* '(password|passwd|secret|token|api_?key|credential|cipher|authorization|private_?key|card_?number|cvv)' then
        r := r || jsonb_build_object(k, '[redacted]');
      else
        r := r || jsonb_build_object(k, private.scrub_audit(v));
      end if;
    end loop;
    return r;
  elsif jsonb_typeof(p) = 'array' then
    return coalesce((select jsonb_agg(private.scrub_audit(e)) from jsonb_array_elements(p) e), '[]'::jsonb);
  end if;
  return p;
end $$;

-- Single entry point used by definer RPCs. Not callable by clients.
create function private.log_audit(
  p_organization_id uuid, p_branch_id uuid, p_action text, p_entity_type text,
  p_entity_id uuid, p_entity_ref text default null,
  p_previous jsonb default null, p_new jsonb default null, p_details jsonb default '{}'::jsonb
) returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_actor uuid := auth.uid(); v_prev jsonb; v_next jsonb; v_det jsonb;
begin
  if v_actor is null then raise exception 'Audit actor required' using errcode = '42501'; end if;
  if p_action is null or p_action !~ '^[a-z]+(\.[a-z_]+)+$' then raise exception 'Invalid audit action' using errcode = '22023'; end if;
  v_prev := private.scrub_audit(p_previous);
  v_next := private.scrub_audit(p_new);
  v_det := coalesce(private.scrub_audit(p_details), '{}'::jsonb);
  -- Oversized payloads are replaced rather than rejected so business actions never fail on logging.
  if pg_column_size(v_prev) > 16384 then v_prev := jsonb_build_object('truncated', true); end if;
  if pg_column_size(v_next) > 16384 then v_next := jsonb_build_object('truncated', true); end if;
  if pg_column_size(v_det) > 16384 then v_det := jsonb_build_object('truncated', true); end if;
  insert into public.audit_logs(organization_id, actor_id, action, entity_id, branch_id, entity_type, entity_ref,
                                previous_value, new_value, details, actor_role)
  values (p_organization_id, v_actor, p_action, p_entity_id, p_branch_id, p_entity_type, left(p_entity_ref, 200),
          v_prev, v_next, v_det, private.current_org_role(p_organization_id)::text)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function private.log_audit(uuid,uuid,text,text,uuid,text,jsonb,jsonb,jsonb) from public, anon, authenticated;
revoke all on function private.scrub_audit(jsonb) from public, anon, authenticated;
revoke all on function private.audit_immutable() from public, anon, authenticated;

-- Read access follows the audit.read permission (owner today) and branch scope.
drop policy audit_read on public.audit_logs;
create policy audit_read on public.audit_logs for select to authenticated
  using (private.subscription_role_permission(organization_id, 'audit.read')
         and (branch_id is null or private.can_access_branch(organization_id, branch_id)));

commit;
