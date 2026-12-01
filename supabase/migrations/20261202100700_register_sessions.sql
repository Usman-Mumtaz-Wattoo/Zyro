-- Register sessions and cash movements. Additive. complete_sale is NOT modified: expected cash is
-- derived from existing cash sales and cash refunds by the session's cashier, branch and time window.
create table public.register_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  branch_id uuid not null,
  opened_by uuid not null references auth.users(id),
  opened_at timestamptz not null default now(),
  opening_float_minor bigint not null check (opening_float_minor between 0 and 999999999999),
  status text not null default 'open' check (status in ('open','closed')),
  closed_by uuid references auth.users(id),
  closed_at timestamptz,
  counted_cash_minor bigint check (counted_cash_minor is null or counted_cash_minor between 0 and 999999999999),
  expected_cash_minor bigint,
  variance_minor bigint,
  close_notes text check (close_notes is null or length(close_notes) <= 500),
  request_key uuid not null,
  unique (organization_id, id),
  unique (organization_id, opened_by, request_key),
  foreign key (organization_id, branch_id) references public.branches(organization_id, id),
  check ((status = 'closed') = (closed_at is not null and counted_cash_minor is not null and expected_cash_minor is not null))
);
create unique index register_one_open_per_cashier on public.register_sessions(organization_id, branch_id, opened_by) where status = 'open';
create index register_sessions_branch_date on public.register_sessions(organization_id, branch_id, opened_at desc);

create table public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  session_id uuid not null,
  kind text not null check (kind in ('cash_in','cash_out')),
  amount_minor bigint not null check (amount_minor between 1 and 999999999999),
  reason text not null check (length(btrim(reason)) between 3 and 200),
  created_by uuid not null references auth.users(id),
  request_key uuid not null,
  created_at timestamptz not null default now(),
  unique (organization_id, created_by, request_key),
  foreign key (organization_id, session_id) references public.register_sessions(organization_id, id)
);
create index cash_movements_session on public.cash_movements(organization_id, session_id);

alter table public.register_sessions enable row level security;
alter table public.cash_movements enable row level security;
revoke all on public.register_sessions, public.cash_movements from anon, authenticated;
grant select on public.register_sessions, public.cash_movements to authenticated;
create policy register_sessions_read on public.register_sessions for select to authenticated
  using (private.can_access_branch(organization_id, branch_id)
         and (opened_by = auth.uid() or public.has_permission(organization_id,'reports.read') or public.has_permission(organization_id,'sales.refund')));
create policy cash_movements_read on public.cash_movements for select to authenticated
  using (exists (select 1 from public.register_sessions s where s.organization_id = cash_movements.organization_id and s.id = cash_movements.session_id));

-- Closed sessions and movements are never edited or deleted.
create function private.register_immutable() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'cash_movements' or tg_op in ('DELETE','TRUNCATE') then
    raise exception 'Register records cannot be changed' using errcode = '42501'; end if;
  if old.status = 'closed' then raise exception 'A closed register cannot change' using errcode = '42501'; end if;
  if (new.organization_id, new.branch_id, new.opened_by, new.opened_at, new.opening_float_minor, new.request_key)
     is distinct from (old.organization_id, old.branch_id, old.opened_by, old.opened_at, old.opening_float_minor, old.request_key) then
    raise exception 'Register opening details cannot change' using errcode = '42501'; end if;
  return new;
end $$;
create trigger register_sessions_guard before update or delete on public.register_sessions for each row execute function private.register_immutable();
create trigger register_sessions_no_truncate before truncate on public.register_sessions for each statement execute function private.register_immutable();
create trigger cash_movements_guard before update or delete on public.cash_movements for each row execute function private.register_immutable();
create trigger cash_movements_no_truncate before truncate on public.cash_movements for each statement execute function private.register_immutable();

create function private.register_expected(p_session public.register_sessions) returns jsonb
language sql stable security definer set search_path = '' as $$
  with w as (select p_session.opened_at as t0, coalesce(p_session.closed_at, now()) as t1),
  s as (select coalesce(sum(total_minor), 0) v from public.sales, w
        where organization_id = p_session.organization_id and branch_id = p_session.branch_id and cashier_id = p_session.opened_by
          and payment_method = 'cash' and status = 'completed' and created_at >= w.t0 and created_at <= w.t1),
  r as (select coalesce(sum(amount_minor), 0) v from public.refunds, w
        where organization_id = p_session.organization_id and branch_id = p_session.branch_id and processed_by = p_session.opened_by
          and method = 'cash' and created_at >= w.t0 and created_at <= w.t1),
  i as (select coalesce(sum(amount_minor) filter (where kind = 'cash_in'), 0) v_in, coalesce(sum(amount_minor) filter (where kind = 'cash_out'), 0) v_out
        from public.cash_movements where organization_id = p_session.organization_id and session_id = p_session.id)
  select jsonb_build_object('opening_float_minor', p_session.opening_float_minor, 'cash_sales_minor', s.v, 'cash_refunds_minor', r.v,
    'cash_in_minor', i.v_in, 'cash_out_minor', i.v_out,
    'expected_cash_minor', p_session.opening_float_minor + s.v - r.v + i.v_in - i.v_out) from s, r, i
$$;

create function public.open_register(p_organization_id uuid, p_branch_id uuid, p_opening_float_minor bigint, p_request_key uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'pos.sell') then raise exception 'Register access denied' using errcode = '42501'; end if;
  if not private.can_access_branch(p_organization_id, p_branch_id) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  if p_opening_float_minor is null or p_opening_float_minor not between 0 and 999999999999 then raise exception 'Enter a valid opening cash amount' using errcode = '22023'; end if;
  if p_request_key is null then raise exception 'Missing request key' using errcode = '22023'; end if;
  select id into v_id from public.register_sessions where organization_id = p_organization_id and opened_by = auth.uid() and request_key = p_request_key;
  if found then return v_id; end if;
  if exists (select 1 from public.register_sessions where organization_id = p_organization_id and branch_id = p_branch_id and opened_by = auth.uid() and status = 'open') then
    raise exception 'You already have an open register at this branch' using errcode = '22023'; end if;
  insert into public.register_sessions(organization_id, branch_id, opened_by, opening_float_minor, request_key)
    values (p_organization_id, p_branch_id, auth.uid(), p_opening_float_minor, p_request_key) returning id into v_id;
  perform private.log_audit(p_organization_id, p_branch_id, 'register.opened', 'register_session', v_id, null, null, jsonb_build_object('opening_float_minor', p_opening_float_minor));
  return v_id;
end $$;

create function public.record_cash_movement(p_organization_id uuid, p_session_id uuid, p_kind text, p_amount_minor bigint, p_reason text, p_request_key uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.register_sessions; v_id uuid;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'pos.sell') then raise exception 'Register access denied' using errcode = '42501'; end if;
  select * into s from public.register_sessions where id = p_session_id and organization_id = p_organization_id for update;
  if not found or s.opened_by <> auth.uid() or not private.can_access_branch(p_organization_id, s.branch_id) then raise exception 'Register not found' using errcode = '22023'; end if;
  if s.status <> 'open' then raise exception 'This register is closed' using errcode = '22023'; end if;
  if p_kind not in ('cash_in','cash_out') then raise exception 'Invalid cash movement' using errcode = '22023'; end if;
  if p_amount_minor is null or p_amount_minor not between 1 and 999999999999 then raise exception 'Enter an amount greater than zero' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 200 then raise exception 'Enter a reason of 3-200 characters' using errcode = '22023'; end if;
  if p_request_key is null then raise exception 'Missing request key' using errcode = '22023'; end if;
  select id into v_id from public.cash_movements where organization_id = p_organization_id and created_by = auth.uid() and request_key = p_request_key;
  if found then return v_id; end if;
  if p_kind = 'cash_out' and p_amount_minor > (private.register_expected(s)->>'expected_cash_minor')::bigint then
    raise exception 'Cash out is more than the cash expected in the drawer' using errcode = '22023'; end if;
  insert into public.cash_movements(organization_id, session_id, kind, amount_minor, reason, created_by, request_key)
    values (p_organization_id, p_session_id, p_kind, p_amount_minor, btrim(p_reason), auth.uid(), p_request_key) returning id into v_id;
  perform private.log_audit(p_organization_id, s.branch_id, 'register.' || p_kind, 'register_session', p_session_id, null, null,
    jsonb_build_object('amount_minor', p_amount_minor), jsonb_build_object('reason', btrim(p_reason)));
  return v_id;
end $$;

create function public.close_register(p_organization_id uuid, p_session_id uuid, p_counted_cash_minor bigint, p_notes text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.register_sessions; v_exp jsonb; v_expected bigint; v_variance bigint;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'pos.sell') then raise exception 'Register access denied' using errcode = '42501'; end if;
  select * into s from public.register_sessions where id = p_session_id and organization_id = p_organization_id for update;
  if not found or not private.can_access_branch(p_organization_id, s.branch_id) then raise exception 'Register not found' using errcode = '22023'; end if;
  if s.opened_by <> auth.uid() and not public.has_permission(p_organization_id, 'sales.refund') then raise exception 'Only the cashier or a supervisor can close this register' using errcode = '42501'; end if;
  if s.status <> 'open' then raise exception 'This register is already closed' using errcode = '22023'; end if;
  if p_counted_cash_minor is null or p_counted_cash_minor not between 0 and 999999999999 then raise exception 'Enter the counted cash amount' using errcode = '22023'; end if;
  s.closed_at := now();
  v_exp := private.register_expected(s);
  v_expected := (v_exp->>'expected_cash_minor')::bigint;
  v_variance := p_counted_cash_minor - v_expected;
  update public.register_sessions set status = 'closed', closed_by = auth.uid(), closed_at = s.closed_at, counted_cash_minor = p_counted_cash_minor,
    expected_cash_minor = v_expected, variance_minor = v_variance, close_notes = nullif(btrim(p_notes), '') where id = s.id;
  perform private.log_audit(p_organization_id, s.branch_id, 'register.closed', 'register_session', s.id, null, null,
    jsonb_build_object('counted_cash_minor', p_counted_cash_minor, 'expected_cash_minor', v_expected, 'variance_minor', v_variance));
  return v_exp || jsonb_build_object('counted_cash_minor', p_counted_cash_minor, 'variance_minor', v_variance);
end $$;

-- Sessions the caller may see (own, or all in accessible branches for supervisors/managers), with live expected cash for open ones.
create function public.register_overview(p_organization_id uuid, p_branch_id uuid default null, p_status text default null, p_limit integer default 26, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (public.has_permission(p_organization_id, 'pos.sell') or public.has_permission(p_organization_id, 'reports.read')) then
    raise exception 'Register access denied' using errcode = '42501'; end if;
  if p_limit not between 1 and 101 or p_offset not between 0 and 1000000 then raise exception 'Invalid page' using errcode = '22023'; end if;
  if p_status is not null and p_status not in ('open','closed') then raise exception 'Invalid status' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x)) from (
    select s.id, s.branch_id, b.name as branch_name, s.opened_at, s.closed_at, s.status, s.opening_float_minor, s.counted_cash_minor,
           s.variance_minor, s.close_notes, u.email as cashier_email, (s.opened_by = auth.uid()) as mine,
           private.register_expected(s) as detail
    from public.register_sessions s
    join public.branches b on b.organization_id = s.organization_id and b.id = s.branch_id
    left join auth.users u on u.id = s.opened_by
    where s.organization_id = p_organization_id and private.can_access_branch(s.organization_id, s.branch_id)
      and (s.opened_by = auth.uid() or public.has_permission(p_organization_id, 'reports.read') or public.has_permission(p_organization_id, 'sales.refund'))
      and (p_branch_id is null or s.branch_id = p_branch_id) and (p_status is null or s.status = p_status)
    order by (s.status = 'open') desc, s.opened_at desc, s.id limit p_limit offset p_offset) x), '[]'::jsonb);
end $$;

revoke all on function private.register_immutable(), private.register_expected(public.register_sessions) from public, anon, authenticated;
revoke all on function public.open_register(uuid,uuid,bigint,uuid), public.record_cash_movement(uuid,uuid,text,bigint,text,uuid),
  public.close_register(uuid,uuid,bigint,text), public.register_overview(uuid,uuid,text,integer,integer) from public, anon;
grant execute on function public.open_register(uuid,uuid,bigint,uuid), public.record_cash_movement(uuid,uuid,text,bigint,text,uuid),
  public.close_register(uuid,uuid,bigint,text), public.register_overview(uuid,uuid,text,integer,integer) to authenticated;
