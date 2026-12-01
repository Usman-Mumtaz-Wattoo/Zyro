-- Inventory control (additive): physical stock counts and an inventory overview.
-- Stock only changes through public.adjust_stock (existing movement ledger, permissions,
-- idempotency and non-negative rule). Counts never write inventory directly.
begin;

create table public.stock_counts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  branch_id uuid not null,
  name text not null check (length(btrim(name)) between 2 and 120),
  status text not null default 'open' check (status in ('open','applied','cancelled')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  closed_by uuid references auth.users(id),
  closed_at timestamptz,
  unique (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches(organization_id, id)
);
create unique index stock_counts_one_open_per_branch on public.stock_counts(organization_id, branch_id) where status = 'open';
create index stock_counts_org_date on public.stock_counts(organization_id, created_at desc);
create table public.stock_count_lines (
  organization_id uuid not null,
  count_id uuid not null,
  product_id uuid not null,
  expected_qty bigint not null check (expected_qty between 0 and 1000000000),
  counted_qty bigint check (counted_qty is null or counted_qty between 0 and 1000000000),
  primary key (count_id, product_id),
  foreign key (organization_id, count_id) references public.stock_counts(organization_id, id),
  foreign key (organization_id, product_id) references public.products(organization_id, id)
);
alter table public.stock_counts enable row level security;
alter table public.stock_count_lines enable row level security;
create policy stock_counts_read on public.stock_counts for select to authenticated
  using (private.can_access_branch(organization_id, branch_id) and private.subscription_role_permission(organization_id, 'inventory.write'));
create policy stock_count_lines_read on public.stock_count_lines for select to authenticated
  using (private.subscription_role_permission(organization_id, 'inventory.write') and exists (
    select 1 from public.stock_counts c where c.id = count_id and c.organization_id = stock_count_lines.organization_id
      and private.can_access_branch(c.organization_id, c.branch_id)));
revoke all on public.stock_counts, public.stock_count_lines from anon, authenticated;
grant select on public.stock_counts, public.stock_count_lines to authenticated;

create function public.start_stock_count(p_organization_id uuid, p_branch_id uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_name text := btrim(coalesce(p_name, ''));
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'inventory.write')
     or not private.can_access_branch(p_organization_id, p_branch_id) then
    raise exception 'Inventory access required' using errcode = '42501';
  end if;
  if length(v_name) not between 2 and 120 then raise exception 'Enter a count name of 2-120 characters' using errcode = '22023'; end if;
  begin
    insert into public.stock_counts(organization_id, branch_id, name, created_by)
      values (p_organization_id, p_branch_id, v_name, auth.uid()) returning id into v_id;
  exception when unique_violation then
    raise exception 'This branch already has an open count' using errcode = '22023';
  end;
  -- Every active product is counted; products never stocked here start at 0 (adjust_stock creates the row).
  insert into public.stock_count_lines(organization_id, count_id, product_id, expected_qty)
    select pr.organization_id, v_id, pr.id, coalesce(i.quantity, 0)
    from public.products pr
    left join public.inventory i on i.organization_id = pr.organization_id and i.product_id = pr.id and i.branch_id = p_branch_id
    where pr.organization_id = p_organization_id and pr.active;
  perform private.log_audit(p_organization_id, p_branch_id, 'inventory.count_started', 'stock_count', v_id, v_name);
  return v_id;
end $$;

create function public.save_stock_count_lines(p_organization_id uuid, p_count_id uuid, p_lines jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare c public.stock_counts; l jsonb; v_qty bigint; v_n integer := 0;
begin
  select * into c from public.stock_counts where id = p_count_id and organization_id = p_organization_id for update;
  if not found then raise exception 'Count not found' using errcode = '22023'; end if;
  if auth.uid() is null or not public.has_permission(p_organization_id, 'inventory.write')
     or not private.can_access_branch(p_organization_id, c.branch_id) then
    raise exception 'Inventory access required' using errcode = '42501';
  end if;
  if c.status <> 'open' then raise exception 'This count is closed' using errcode = '22023'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 500 then raise exception 'Invalid count lines' using errcode = '22023'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    v_qty := case when l->>'counted_qty' is null or l->>'counted_qty' = '' then null else (l->>'counted_qty')::bigint end;
    if v_qty is not null and v_qty not between 0 and 1000000000 then raise exception 'Invalid quantity' using errcode = '22023'; end if;
    update public.stock_count_lines set counted_qty = v_qty
      where count_id = p_count_id and organization_id = p_organization_id and product_id = (l->>'product_id')::uuid;
    if found then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;

-- Variance is applied relative to the snapshot, so sales made while counting are preserved.
create function public.apply_stock_count(p_organization_id uuid, p_count_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.stock_counts; r record; v_adjusted integer := 0; v_net bigint := 0; v_counted integer;
begin
  select * into c from public.stock_counts where id = p_count_id and organization_id = p_organization_id for update;
  if not found then raise exception 'Count not found' using errcode = '22023'; end if;
  if auth.uid() is null or not public.has_permission(p_organization_id, 'inventory.write')
     or not private.can_access_branch(p_organization_id, c.branch_id) then
    raise exception 'Inventory access required' using errcode = '42501';
  end if;
  if c.status <> 'open' then raise exception 'This count is already closed' using errcode = '22023'; end if;
  select count(*) into v_counted from public.stock_count_lines where count_id = p_count_id and counted_qty is not null;
  if v_counted = 0 then raise exception 'Enter at least one counted quantity' using errcode = '22023'; end if;
  for r in select * from public.stock_count_lines
           where count_id = p_count_id and counted_qty is not null and counted_qty <> expected_qty order by product_id loop
    perform public.adjust_stock(p_organization_id, c.branch_id, r.product_id, r.counted_qty - r.expected_qty,
      'Stock count: ' || left(c.name, 200), md5(p_count_id::text || r.product_id::text)::uuid);
    v_adjusted := v_adjusted + 1; v_net := v_net + (r.counted_qty - r.expected_qty);
  end loop;
  update public.stock_counts set status = 'applied', closed_by = auth.uid(), closed_at = now() where id = p_count_id;
  perform private.log_audit(p_organization_id, c.branch_id, 'inventory.count_applied', 'stock_count', p_count_id, c.name, null,
    jsonb_build_object('counted_lines', v_counted, 'adjusted_lines', v_adjusted, 'net_units', v_net));
  return jsonb_build_object('counted_lines', v_counted, 'adjusted_lines', v_adjusted, 'net_units', v_net);
end $$;

create function public.cancel_stock_count(p_organization_id uuid, p_count_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.stock_counts;
begin
  select * into c from public.stock_counts where id = p_count_id and organization_id = p_organization_id for update;
  if not found then raise exception 'Count not found' using errcode = '22023'; end if;
  if auth.uid() is null or not public.has_permission(p_organization_id, 'inventory.write')
     or not private.can_access_branch(p_organization_id, c.branch_id) then
    raise exception 'Inventory access required' using errcode = '42501';
  end if;
  if c.status <> 'open' then raise exception 'This count is already closed' using errcode = '22023'; end if;
  update public.stock_counts set status = 'cancelled', closed_by = auth.uid(), closed_at = now() where id = p_count_id;
  perform private.log_audit(p_organization_id, c.branch_id, 'inventory.count_cancelled', 'stock_count', p_count_id, c.name);
end $$;

create function public.stock_count_detail(p_organization_id uuid, p_count_id uuid, p_limit integer default 100, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.stock_counts;
begin
  select * into c from public.stock_counts where id = p_count_id and organization_id = p_organization_id;
  if not found or auth.uid() is null or not private.subscription_role_permission(p_organization_id, 'inventory.write')
     or not private.can_access_branch(p_organization_id, c.branch_id) then
    raise exception 'Inventory access required' using errcode = '42501';
  end if;
  if p_limit not between 1 and 200 or p_offset not between 0 and 1000000 then raise exception 'Invalid page' using errcode = '22023'; end if;
  return jsonb_build_object(
    'id', c.id, 'name', c.name, 'status', c.status, 'branch_id', c.branch_id, 'created_at', c.created_at,
    'branch_name', (select b.name from public.branches b where b.id = c.branch_id),
    'total_lines', (select count(*) from public.stock_count_lines where count_id = c.id),
    'counted_lines', (select count(*) from public.stock_count_lines where count_id = c.id and counted_qty is not null),
    'variance_lines', (select count(*) from public.stock_count_lines where count_id = c.id and counted_qty is not null and counted_qty <> expected_qty),
    'lines', coalesce((select jsonb_agg(to_jsonb(x) order by x.name, x.product_id) from (
        select l.product_id, pr.name, pr.sku, l.expected_qty, l.counted_qty
        from public.stock_count_lines l join public.products pr on pr.organization_id = l.organization_id and pr.id = l.product_id
        where l.count_id = c.id order by pr.name, l.product_id limit p_limit offset p_offset) x), '[]'::jsonb));
end $$;

-- Overview across the caller's accessible branches. Costs and valuation require profits.view.
create function public.inventory_overview(
  p_organization_id uuid, p_branch_id uuid default null, p_search text default null, p_status text default null,
  p_limit integer default 26, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_costs boolean; v_search text := nullif(btrim(coalesce(p_search, '')), '');
begin
  if auth.uid() is null or not (private.subscription_role_permission(p_organization_id, 'inventory.write')
     or private.subscription_role_permission(p_organization_id, 'reports.read')) then
    raise exception 'Inventory access required' using errcode = '42501';
  end if;
  if p_limit not between 1 and 101 or p_offset not between 0 and 1000000 or (p_status is not null and p_status not in ('low','out','ok')) then
    raise exception 'Invalid filter' using errcode = '22023';
  end if;
  if p_branch_id is not null and not private.can_access_branch(p_organization_id, p_branch_id) then
    raise exception 'Branch access denied' using errcode = '42501';
  end if;
  v_costs := private.subscription_role_permission(p_organization_id, 'profits.view');
  return (with scope as (
      select b.id as branch_id, b.name as branch_name, pr.id as product_id, pr.name, pr.sku,
             coalesce(i.quantity, 0) as quantity, coalesce(i.low_stock_threshold, 5) as low_stock_threshold,
             case when coalesce(i.quantity, 0) = 0 then 'out' when coalesce(i.quantity, 0) <= coalesce(i.low_stock_threshold, 5) then 'low' else 'ok' end as status,
             case when v_costs then pc.cost_price_minor end as unit_cost
      from public.products pr
      join public.branches b on b.organization_id = pr.organization_id and b.active
      left join public.inventory i on i.organization_id = pr.organization_id and i.branch_id = b.id and i.product_id = pr.id
      left join public.product_costs pc on pc.organization_id = pr.organization_id and pc.product_id = pr.id
      where pr.organization_id = p_organization_id and pr.active and private.can_access_branch(b.organization_id, b.id)
        and (p_branch_id is null or b.id = p_branch_id)
        and (v_search is null or pr.name ilike '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
             or pr.sku ilike '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%')
    )
    select jsonb_build_object(
      'costs_visible', v_costs,
      'summary', jsonb_build_object('lines', (select count(*) from scope), 'units', coalesce((select sum(quantity) from scope), 0),
        'low', (select count(*) from scope where status = 'low'), 'out', (select count(*) from scope where status = 'out'),
        'valuation_minor', case when v_costs then coalesce((select sum(quantity * unit_cost) from scope), 0) end),
      'rows', coalesce((select jsonb_agg(to_jsonb(x)) from (
          select branch_id, branch_name, product_id, name, sku, quantity, low_stock_threshold, status, unit_cost,
                 case when v_costs then quantity * unit_cost end as value_minor
          from scope where p_status is null or status = p_status
          order by (status = 'ok'), name, branch_name limit p_limit offset p_offset) x), '[]'::jsonb)));
end $$;

revoke all on function public.start_stock_count(uuid,uuid,text), public.save_stock_count_lines(uuid,uuid,jsonb),
  public.apply_stock_count(uuid,uuid), public.cancel_stock_count(uuid,uuid), public.stock_count_detail(uuid,uuid,integer,integer),
  public.inventory_overview(uuid,uuid,text,text,integer,integer) from public, anon;
grant execute on function public.start_stock_count(uuid,uuid,text), public.save_stock_count_lines(uuid,uuid,jsonb),
  public.apply_stock_count(uuid,uuid), public.cancel_stock_count(uuid,uuid), public.stock_count_detail(uuid,uuid,integer,integer),
  public.inventory_overview(uuid,uuid,text,text,integer,integer) to authenticated;
commit;
