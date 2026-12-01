-- Real gross profit: snapshot each sold line's unit cost at sale time, in a cost-restricted table.
-- complete_sale is NOT modified; an AFTER INSERT trigger on sale_items records the cost. Older sales have no snapshot
-- and fall back to the product's current cost (reported as estimated).
create function private.ledger_immutable() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'This record is permanent and cannot be changed' using errcode = '42501'; end $$;
revoke all on function private.ledger_immutable() from public, anon, authenticated;

create table public.sale_item_costs (
  sale_item_id uuid primary key references public.sale_items(id),
  organization_id uuid not null,
  branch_id uuid not null,
  unit_cost_minor bigint not null check (unit_cost_minor between 0 and 999999999999),
  created_at timestamptz not null default now()
);
create index sale_item_costs_org on public.sale_item_costs(organization_id, branch_id);
alter table public.sale_item_costs enable row level security;
revoke all on public.sale_item_costs from anon, authenticated;
grant select on public.sale_item_costs to authenticated;
create policy sale_item_costs_read on public.sale_item_costs for select to authenticated
  using (private.can_access_branch(organization_id, branch_id) and (private.current_org_role(organization_id) in ('OWNER','MANAGER','INVENTORY_MANAGER','ACCOUNTANT') or public.has_permission(organization_id, 'profits.view')));
create trigger sale_item_costs_guard before update or delete on public.sale_item_costs for each row execute function private.ledger_immutable();
create trigger sale_item_costs_no_truncate before truncate on public.sale_item_costs for each statement execute function private.ledger_immutable();

create function private.snapshot_item_cost() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.sale_item_costs(sale_item_id, organization_id, branch_id, unit_cost_minor)
    select new.id, new.organization_id, new.branch_id, pc.cost_price_minor from public.product_costs pc
    where pc.organization_id = new.organization_id and pc.product_id = new.product_id;
  return new;
end $$;
revoke all on function private.snapshot_item_cost() from public, anon, authenticated;
create trigger sale_items_cost_snapshot after insert on public.sale_items for each row execute function private.snapshot_item_cost();

create function private.can_see_costs(p_org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.current_org_role(p_org) in ('OWNER','MANAGER','INVENTORY_MANAGER','ACCOUNTANT') or public.has_permission(p_org, 'profits.view') $$;
revoke all on function private.can_see_costs(uuid) from public, anon, authenticated;

-- Net revenue per line = line total scaled by the invoice's taxable share (invoice discount spread pro rata; tax and fees excluded).
create function public.report_profit(p_organization_id uuid, p_branch_id uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_out jsonb;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'reports.read') or not private.can_see_costs(p_organization_id) then raise exception 'Profit report access denied' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then raise exception 'Choose a date range of at most one year' using errcode = '22023'; end if;
  if p_branch_id is not null and not private.can_access_branch(p_organization_id, p_branch_id) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  with l as (
    select i.product_name, i.sku, i.quantity qty, i.line_total_minor::numeric * s.taxable_minor / nullif(s.subtotal_minor, 0) revenue,
           i.quantity * coalesce(c.unit_cost_minor, pc.cost_price_minor, 0) cost, c.sale_item_id is null as estimated
    from public.sale_items i join public.sales s on s.organization_id = i.organization_id and s.branch_id = i.branch_id and s.id = i.sale_id
      left join public.sale_item_costs c on c.sale_item_id = i.id
      left join public.product_costs pc on pc.organization_id = i.organization_id and pc.product_id = i.product_id
    where i.organization_id = p_organization_id and s.status = 'completed' and private.can_access_branch(s.organization_id, s.branch_id)
      and (p_branch_id is null or s.branch_id = p_branch_id) and (s.created_at at time zone 'Asia/Karachi')::date between p_from and p_to),
  r as (select product_name as label, sku, sum(qty) units, round(sum(revenue))::bigint revenue_minor, sum(cost)::bigint cost_minor,
          round(sum(revenue))::bigint - sum(cost)::bigint profit_minor, bool_or(estimated) estimated from l group by product_name, sku limit 1000),
  t as (select coalesce(round(sum(revenue)), 0)::bigint rev, coalesce(sum(cost), 0)::bigint cogs, count(*) filter (where estimated) est from l)
  select jsonb_build_object('rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.profit_minor desc, r.label) from r), '[]'::jsonb),
    'revenue_minor', t.rev, 'cost_minor', t.cogs, 'profit_minor', t.rev - t.cogs, 'estimated_lines', t.est) into v_out from t;
  return v_out;
end $$;
revoke all on function public.report_profit(uuid,uuid,date,date) from public, anon;
grant execute on function public.report_profit(uuid,uuid,date,date) to authenticated;

create function public.dashboard_profit(p_organization_id uuid, p_branch_id uuid, p_category_id uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_rev bigint; v_cost bigint; v_est bigint;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'sales.read') or not private.can_see_costs(p_organization_id) then raise exception 'Profit access denied' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 92 then raise exception 'Choose a date range of at most 93 days' using errcode = '22023'; end if;
  if p_branch_id is not null and not private.can_access_branch(p_organization_id, p_branch_id) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  select coalesce(round(sum(i.line_total_minor::numeric * s.taxable_minor / nullif(s.subtotal_minor, 0))), 0)::bigint,
         coalesce(sum(i.quantity * coalesce(c.unit_cost_minor, pc.cost_price_minor, 0)), 0)::bigint, count(*) filter (where c.sale_item_id is null)
  into v_rev, v_cost, v_est
  from public.sale_items i join public.sales s on s.organization_id = i.organization_id and s.branch_id = i.branch_id and s.id = i.sale_id
    join public.products pr on pr.organization_id = i.organization_id and pr.id = i.product_id
    left join public.sale_item_costs c on c.sale_item_id = i.id
    left join public.product_costs pc on pc.organization_id = i.organization_id and pc.product_id = i.product_id
  where i.organization_id = p_organization_id and s.status = 'completed' and private.can_access_branch(s.organization_id, s.branch_id)
    and (p_branch_id is null or s.branch_id = p_branch_id) and (p_category_id is null or pr.category_id = p_category_id)
    and (s.created_at at time zone 'Asia/Karachi')::date between p_from and p_to;
  return jsonb_build_object('revenue_minor', v_rev, 'cost_minor', v_cost, 'profit_minor', v_rev - v_cost, 'estimated_lines', v_est);
end $$;
revoke all on function public.dashboard_profit(uuid,uuid,uuid,date,date) from public, anon;
grant execute on function public.dashboard_profit(uuid,uuid,uuid,date,date) to authenticated;
