-- Finance & expenses. Additive: new permission, categories, immutable expense ledger, summary RPCs.
insert into public.permission_catalog(key, category, label, description, delegable) values
 ('finance.write','Finance','Manage expenses','Record and void business expenses',true);
insert into private.system_role_permissions(role_key, permission) values
 ('OWNER','finance.write'),('MANAGER','finance.write'),('ACCOUNTANT','finance.write');

create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (length(btrim(name)) between 2 and 60),
  created_at timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index expense_categories_name on public.expense_categories(organization_id, lower(name));

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  branch_id uuid not null,
  category_id uuid not null,
  amount_minor bigint not null check (amount_minor between 1 and 999999999999),
  expense_date date not null,
  payee text check (payee is null or length(payee) <= 160),
  payment_method text not null check (payment_method in ('cash','bank','card','other')),
  reference text check (reference is null or length(reference) <= 80),
  notes text check (notes is null or length(notes) <= 500),
  status text not null default 'posted' check (status in ('posted','voided')),
  void_reason text, voided_by uuid references auth.users(id), voided_at timestamptz,
  created_by uuid not null references auth.users(id),
  request_key uuid not null,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, created_by, request_key),
  foreign key (organization_id, branch_id) references public.branches(organization_id, id),
  foreign key (organization_id, category_id) references public.expense_categories(organization_id, id),
  check ((status = 'voided') = (void_reason is not null))
);
create index expenses_org_date on public.expenses(organization_id, branch_id, expense_date desc);

alter table public.expense_categories enable row level security;
alter table public.expenses enable row level security;
revoke all on public.expense_categories, public.expenses from anon, authenticated;
grant select on public.expense_categories, public.expenses to authenticated;
create policy expense_categories_read on public.expense_categories for select to authenticated
  using (public.has_permission(organization_id,'finance.write') or public.has_permission(organization_id,'reports.read'));
create policy expenses_read on public.expenses for select to authenticated
  using (private.can_access_branch(organization_id, branch_id)
         and (public.has_permission(organization_id,'finance.write') or public.has_permission(organization_id,'reports.read')));

-- Posted expenses are never edited or deleted; corrections are voids with a reason.
create function private.expenses_immutable() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' or tg_op = 'TRUNCATE' then raise exception 'Expenses cannot be deleted' using errcode = '42501'; end if;
  if old.status = 'voided' then raise exception 'A voided expense cannot change' using errcode = '42501'; end if;
  if (new.organization_id, new.branch_id, new.category_id, new.amount_minor, new.expense_date, new.payee, new.payment_method, new.reference, new.notes, new.created_by, new.request_key)
     is distinct from (old.organization_id, old.branch_id, old.category_id, old.amount_minor, old.expense_date, old.payee, old.payment_method, old.reference, old.notes, old.created_by, old.request_key) then
    raise exception 'Posted expenses cannot be edited; void and re-enter' using errcode = '42501'; end if;
  return new;
end $$;
create trigger expenses_no_edit before update or delete on public.expenses for each row execute function private.expenses_immutable();
create trigger expenses_no_truncate before truncate on public.expenses for each statement execute function private.expenses_immutable();

create function public.record_expense(
  p_organization_id uuid, p_branch_id uuid, p_category text, p_amount_minor bigint, p_expense_date date,
  p_payee text, p_payment_method text, p_reference text, p_notes text, p_request_key uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_cat uuid; v_id uuid; v_name text := btrim(coalesce(p_category, ''));
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'finance.write') then
    raise exception 'Finance access denied' using errcode = '42501'; end if;
  if not private.can_access_branch(p_organization_id, p_branch_id) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  if length(v_name) not between 2 and 60 then raise exception 'Category must be 2-60 characters' using errcode = '22023'; end if;
  if p_amount_minor is null or p_amount_minor not between 1 and 999999999999 then raise exception 'Enter an amount greater than zero' using errcode = '22023'; end if;
  if p_expense_date is null or p_expense_date > (now() at time zone 'Asia/Karachi')::date + 1 or p_expense_date < date '2000-01-01' then
    raise exception 'Enter a valid expense date' using errcode = '22023'; end if;
  if p_payment_method not in ('cash','bank','card','other') then raise exception 'Invalid payment method' using errcode = '22023'; end if;
  if p_request_key is null then raise exception 'Missing request key' using errcode = '22023'; end if;
  select id into v_id from public.expenses where organization_id = p_organization_id and created_by = auth.uid() and request_key = p_request_key;
  if found then return v_id; end if;
  perform pg_advisory_xact_lock(hashtextextended('expense_cat:' || p_organization_id::text || lower(v_name), 0));
  select id into v_cat from public.expense_categories where organization_id = p_organization_id and lower(name) = lower(v_name);
  if not found then insert into public.expense_categories(organization_id, name) values (p_organization_id, v_name) returning id into v_cat; end if;
  insert into public.expenses(organization_id, branch_id, category_id, amount_minor, expense_date, payee, payment_method, reference, notes, created_by, request_key)
    values (p_organization_id, p_branch_id, v_cat, p_amount_minor, p_expense_date, nullif(btrim(p_payee), ''), p_payment_method, nullif(btrim(p_reference), ''), nullif(btrim(p_notes), ''), auth.uid(), p_request_key)
    returning id into v_id;
  perform private.log_audit(p_organization_id, p_branch_id, 'expense.recorded', 'expense', v_id, v_name, null,
    jsonb_build_object('amount_minor', p_amount_minor, 'date', p_expense_date, 'method', p_payment_method));
  return v_id;
end $$;

create function public.void_expense(p_organization_id uuid, p_expense_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.expenses;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'finance.write') then
    raise exception 'Finance access denied' using errcode = '42501'; end if;
  select * into e from public.expenses where id = p_expense_id and organization_id = p_organization_id for update;
  if not found or not private.can_access_branch(p_organization_id, e.branch_id) then raise exception 'Expense not found' using errcode = '22023'; end if;
  if e.status = 'voided' then raise exception 'Expense is already voided' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 240 then raise exception 'Enter a reason of 3-240 characters' using errcode = '22023'; end if;
  update public.expenses set status = 'voided', void_reason = btrim(p_reason), voided_by = auth.uid(), voided_at = now() where id = e.id;
  perform private.log_audit(p_organization_id, e.branch_id, 'expense.voided', 'expense', e.id, null,
    jsonb_build_object('amount_minor', e.amount_minor), null, jsonb_build_object('reason', btrim(p_reason)));
end $$;

create function public.expense_list(p_organization_id uuid, p_branch_id uuid default null, p_category_id uuid default null,
  p_from date default null, p_to date default null, p_limit integer default 26, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (public.has_permission(p_organization_id, 'finance.write') or public.has_permission(p_organization_id, 'reports.read')) then
    raise exception 'Finance access denied' using errcode = '42501'; end if;
  if p_limit not between 1 and 101 or p_offset not between 0 and 1000000 then raise exception 'Invalid page' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x)) from (
    select e.id, e.expense_date, e.amount_minor, e.payee, e.payment_method, e.reference, e.notes, e.status, e.void_reason,
           c.name as category, b.name as branch_name, u.email as created_by_email
    from public.expenses e
    join public.expense_categories c on c.organization_id = e.organization_id and c.id = e.category_id
    join public.branches b on b.organization_id = e.organization_id and b.id = e.branch_id
    left join auth.users u on u.id = e.created_by
    where e.organization_id = p_organization_id and private.can_access_branch(e.organization_id, e.branch_id)
      and (p_branch_id is null or e.branch_id = p_branch_id) and (p_category_id is null or e.category_id = p_category_id)
      and (p_from is null or e.expense_date >= p_from) and (p_to is null or e.expense_date <= p_to)
    order by e.expense_date desc, e.created_at desc, e.id limit p_limit offset p_offset) x), '[]'::jsonb);
end $$;

-- Period summary. Sales figures need reports.read; the net line (before cost of goods) also needs profits.view.
create function public.finance_summary(p_organization_id uuid, p_branch_id uuid default null, p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_sales bigint; v_tax bigint; v_refunds bigint; v_exp bigint; v_profit boolean; v_cats jsonb;
begin
  if auth.uid() is null or not (public.has_permission(p_organization_id, 'finance.write') or public.has_permission(p_organization_id, 'reports.read')) then
    raise exception 'Finance access denied' using errcode = '42501'; end if;
  if p_from is not null and p_to is not null and p_from > p_to then raise exception 'Invalid date range' using errcode = '22023'; end if;
  v_profit := public.has_permission(p_organization_id, 'profits.view');
  select coalesce(sum(total_minor), 0), coalesce(sum(tax_minor), 0) into v_sales, v_tax from public.sales s
    where s.organization_id = p_organization_id and s.status = 'completed' and private.can_access_branch(s.organization_id, s.branch_id)
      and (p_branch_id is null or s.branch_id = p_branch_id)
      and (p_from is null or (s.created_at at time zone 'Asia/Karachi')::date >= p_from) and (p_to is null or (s.created_at at time zone 'Asia/Karachi')::date <= p_to);
  select coalesce(sum(r.amount_minor), 0) into v_refunds from public.refunds r
    where r.organization_id = p_organization_id and private.can_access_branch(r.organization_id, r.branch_id)
      and (p_branch_id is null or r.branch_id = p_branch_id)
      and (p_from is null or (r.created_at at time zone 'Asia/Karachi')::date >= p_from) and (p_to is null or (r.created_at at time zone 'Asia/Karachi')::date <= p_to);
  select coalesce(sum(e.amount_minor), 0) into v_exp from public.expenses e
    where e.organization_id = p_organization_id and e.status = 'posted' and private.can_access_branch(e.organization_id, e.branch_id)
      and (p_branch_id is null or e.branch_id = p_branch_id) and (p_from is null or e.expense_date >= p_from) and (p_to is null or e.expense_date <= p_to);
  select coalesce(jsonb_agg(jsonb_build_object('category', n, 'amount_minor', t) order by t desc), '[]'::jsonb) into v_cats from (
    select c.name n, sum(e.amount_minor) t from public.expenses e join public.expense_categories c on c.organization_id = e.organization_id and c.id = e.category_id
    where e.organization_id = p_organization_id and e.status = 'posted' and private.can_access_branch(e.organization_id, e.branch_id)
      and (p_branch_id is null or e.branch_id = p_branch_id) and (p_from is null or e.expense_date >= p_from) and (p_to is null or e.expense_date <= p_to)
    group by c.name) q;
  return jsonb_build_object('sales_minor', v_sales, 'tax_minor', v_tax, 'refunds_minor', v_refunds, 'expenses_minor', v_exp, 'by_category', v_cats,
    'net_before_cogs_minor', case when v_profit then v_sales - v_tax - v_refunds - v_exp end);
end $$;

revoke all on function private.expenses_immutable() from public, anon, authenticated;
revoke all on function public.record_expense(uuid,uuid,text,bigint,date,text,text,text,text,uuid), public.void_expense(uuid,uuid,text),
  public.expense_list(uuid,uuid,uuid,date,date,integer,integer), public.finance_summary(uuid,uuid,date,date) from public, anon;
grant execute on function public.record_expense(uuid,uuid,text,bigint,date,text,text,text,text,uuid), public.void_expense(uuid,uuid,text),
  public.expense_list(uuid,uuid,uuid,date,date,integer,integer), public.finance_summary(uuid,uuid,date,date) to authenticated;
