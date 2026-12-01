-- Staff attendance: clock in/out per branch. Additive. Records are never deleted; the owner can close a forgotten shift with a reason.
create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  branch_id uuid not null,
  user_id uuid not null references auth.users(id),
  clock_in timestamptz not null default now(),
  clock_out timestamptz,
  closed_by uuid references auth.users(id),
  close_reason text check (close_reason is null or length(close_reason) between 3 and 240),
  request_key uuid not null,
  unique (organization_id, user_id, request_key),
  foreign key (organization_id, branch_id) references public.branches(organization_id, id),
  foreign key (organization_id, user_id) references public.organization_memberships(organization_id, user_id),
  check (clock_out is null or clock_out >= clock_in),
  check ((closed_by is null) = (close_reason is null))
);
create unique index attendance_one_open on public.attendance_records(organization_id, user_id) where clock_out is null;
create index attendance_branch_time on public.attendance_records(organization_id, branch_id, clock_in desc);

alter table public.attendance_records enable row level security;
revoke all on public.attendance_records from anon, authenticated;
grant select on public.attendance_records to authenticated;
create policy attendance_read on public.attendance_records for select to authenticated
  using (user_id = auth.uid() or (private.can_access_branch(organization_id, branch_id) and (public.has_permission(organization_id,'staff.write') or public.has_permission(organization_id,'reports.read'))));

create function private.attendance_guard() returns trigger language plpgsql as $$
begin
  if tg_op in ('DELETE','TRUNCATE') then raise exception 'Attendance records cannot be deleted' using errcode = '42501'; end if;
  if old.clock_out is not null then raise exception 'A closed shift cannot change' using errcode = '42501'; end if;
  if (new.organization_id, new.branch_id, new.user_id, new.clock_in, new.request_key) is distinct from (old.organization_id, old.branch_id, old.user_id, old.clock_in, old.request_key) then
    raise exception 'Shift start details cannot change' using errcode = '42501'; end if;
  return new;
end $$;
create trigger attendance_guard_row before update or delete on public.attendance_records for each row execute function private.attendance_guard();
create trigger attendance_guard_truncate before truncate on public.attendance_records for each statement execute function private.attendance_guard();

create function public.clock_in(p_organization_id uuid, p_branch_id uuid, p_request_key uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null or private.current_org_role(p_organization_id) is null then raise exception 'Access denied' using errcode = '42501'; end if;
  if not private.can_access_branch(p_organization_id, p_branch_id) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  if p_request_key is null then raise exception 'Missing request key' using errcode = '22023'; end if;
  select id into v_id from public.attendance_records where organization_id = p_organization_id and user_id = auth.uid() and request_key = p_request_key;
  if found then return v_id; end if;
  if exists (select 1 from public.attendance_records where organization_id = p_organization_id and user_id = auth.uid() and clock_out is null) then
    raise exception 'You are already clocked in' using errcode = '22023'; end if;
  insert into public.attendance_records(organization_id, branch_id, user_id, request_key) values (p_organization_id, p_branch_id, auth.uid(), p_request_key) returning id into v_id;
  return v_id;
end $$;

create function public.clock_out(p_organization_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null or private.current_org_role(p_organization_id) is null then raise exception 'Access denied' using errcode = '42501'; end if;
  update public.attendance_records set clock_out = now() where organization_id = p_organization_id and user_id = auth.uid() and clock_out is null returning id into v_id;
  if v_id is null then raise exception 'You are not clocked in' using errcode = '22023'; end if;
end $$;

create function public.close_attendance(p_organization_id uuid, p_record_id uuid, p_clock_out timestamptz, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.attendance_records;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'staff.write') then raise exception 'Owner access required' using errcode = '42501'; end if;
  select * into r from public.attendance_records where id = p_record_id and organization_id = p_organization_id for update;
  if not found then raise exception 'Shift not found' using errcode = '22023'; end if;
  if r.clock_out is not null then raise exception 'This shift is already closed' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 240 then raise exception 'Enter a reason of 3-240 characters' using errcode = '22023'; end if;
  if p_clock_out is null or p_clock_out < r.clock_in or p_clock_out > now() then raise exception 'Clock-out must be between the shift start and now' using errcode = '22023'; end if;
  update public.attendance_records set clock_out = p_clock_out, closed_by = auth.uid(), close_reason = btrim(p_reason) where id = r.id;
  perform private.log_audit(p_organization_id, r.branch_id, 'attendance.closed_by_owner', 'attendance', r.id, null, null, jsonb_build_object('clock_out', p_clock_out), jsonb_build_object('reason', btrim(p_reason)));
end $$;

-- Own records always; everyone's (in accessible branches) for owners/report readers.
create function public.attendance_report(p_organization_id uuid, p_branch_id uuid default null, p_from date default null, p_to date default null, p_limit integer default 26, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean;
begin
  if auth.uid() is null or private.current_org_role(p_organization_id) is null then raise exception 'Access denied' using errcode = '42501'; end if;
  if p_limit not between 1 and 101 or p_offset not between 0 and 1000000 then raise exception 'Invalid page' using errcode = '22023'; end if;
  v_all := public.has_permission(p_organization_id, 'staff.write') or public.has_permission(p_organization_id, 'reports.read');
  return coalesce((select jsonb_agg(to_jsonb(x)) from (
    select a.id, u.email, b.name as branch_name, a.clock_in, a.clock_out, a.close_reason,
           case when a.clock_out is not null then round(extract(epoch from a.clock_out - a.clock_in) / 60)::integer end as minutes
    from public.attendance_records a join auth.users u on u.id = a.user_id
    join public.branches b on b.organization_id = a.organization_id and b.id = a.branch_id
    where a.organization_id = p_organization_id
      and (a.user_id = auth.uid() or (v_all and private.can_access_branch(a.organization_id, a.branch_id)))
      and (p_branch_id is null or a.branch_id = p_branch_id)
      and (p_from is null or (a.clock_in at time zone 'Asia/Karachi')::date >= p_from) and (p_to is null or (a.clock_in at time zone 'Asia/Karachi')::date <= p_to)
    order by (a.clock_out is null) desc, a.clock_in desc, a.id limit p_limit offset p_offset) x), '[]'::jsonb);
end $$;

revoke all on function private.attendance_guard() from public, anon, authenticated;
revoke all on function public.clock_in(uuid,uuid,uuid), public.clock_out(uuid), public.close_attendance(uuid,uuid,timestamptz,text), public.attendance_report(uuid,uuid,date,date,integer,integer) from public, anon;
grant execute on function public.clock_in(uuid,uuid,uuid), public.clock_out(uuid), public.close_attendance(uuid,uuid,timestamptz,text), public.attendance_report(uuid,uuid,date,date,integer,integer) to authenticated;
