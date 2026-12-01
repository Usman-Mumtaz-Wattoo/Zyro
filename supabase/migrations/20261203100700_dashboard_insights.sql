-- Dashboard insights: trends, branch comparison, category/product mix, estimated gross profit. Read-only, additive.
-- Sales figures need sales.read. Gross profit appears only for callers allowed to see costs and is an ESTIMATE:
-- sale lines do not snapshot unit cost, so it uses the product's current cost price.
create function public.dashboard_insights(p_organization_id uuid, p_branch_id uuid, p_category_id uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_out jsonb; v_days int; v_prev_from date; v_prev_to date;
  v_sales bigint; v_orders bigint; v_prev_sales bigint; v_prev_orders bigint; v_refunds bigint; v_cost_ok boolean; v_revenue bigint; v_cost bigint;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'sales.read') then raise exception 'Sales access denied' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 92 then raise exception 'Choose a date range of at most 93 days' using errcode = '22023'; end if;
  if p_branch_id is not null and not private.can_access_branch(p_organization_id, p_branch_id) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  if p_category_id is not null and not exists (select 1 from public.categories where organization_id = p_organization_id and id = p_category_id) then raise exception 'Category not found' using errcode = '22023'; end if;
  v_days := (p_to - p_from) + 1; v_prev_to := p_from - 1; v_prev_from := p_from - v_days;
  v_cost_ok := private.current_org_role(p_organization_id) in ('OWNER','MANAGER','INVENTORY_MANAGER','ACCOUNTANT') or public.has_permission(p_organization_id, 'profits.view');

  select coalesce(sum(total_minor), 0), count(*) into v_sales, v_orders from public.sales
    where organization_id = p_organization_id and status = 'completed' and private.can_access_branch(organization_id, branch_id)
      and (p_branch_id is null or branch_id = p_branch_id) and (created_at at time zone 'Asia/Karachi')::date between p_from and p_to;
  select coalesce(sum(total_minor), 0), count(*) into v_prev_sales, v_prev_orders from public.sales
    where organization_id = p_organization_id and status = 'completed' and private.can_access_branch(organization_id, branch_id)
      and (p_branch_id is null or branch_id = p_branch_id) and (created_at at time zone 'Asia/Karachi')::date between v_prev_from and v_prev_to;
  select coalesce(sum(amount_minor), 0) into v_refunds from public.refunds
    where organization_id = p_organization_id and private.can_access_branch(organization_id, branch_id)
      and (p_branch_id is null or branch_id = p_branch_id) and (created_at at time zone 'Asia/Karachi')::date between p_from and p_to;

  v_out := jsonb_build_object('from', p_from, 'to', p_to, 'sales_minor', v_sales, 'orders', v_orders, 'previous_sales_minor', v_prev_sales,
    'previous_orders', v_prev_orders, 'refunds_minor', v_refunds, 'cost_visible', v_cost_ok);

  v_out := v_out || jsonb_build_object('by_day', (select coalesce(jsonb_agg(jsonb_build_object('day', g.d::date::text, 'total_minor', coalesce(s.total, 0), 'orders', coalesce(s.orders, 0)) order by g.d), '[]'::jsonb)
    from generate_series(p_from, p_to, interval '1 day') g(d)
    left join (select (created_at at time zone 'Asia/Karachi')::date as day, sum(total_minor) as total, count(*) as orders from public.sales
      where organization_id = p_organization_id and status = 'completed' and private.can_access_branch(organization_id, branch_id)
        and (p_branch_id is null or branch_id = p_branch_id) and (created_at at time zone 'Asia/Karachi')::date between p_from and p_to group by 1) s on s.day = g.d::date));

  v_out := v_out || jsonb_build_object('by_branch', (select coalesce(jsonb_agg(to_jsonb(x) order by x.total_minor desc, x.name), '[]'::jsonb) from (
    select b.name, count(s.id) orders, coalesce(sum(s.total_minor), 0) total_minor
    from public.branches b left join public.sales s on s.organization_id = b.organization_id and s.branch_id = b.id and s.status = 'completed'
      and (s.created_at at time zone 'Asia/Karachi')::date between p_from and p_to
    where b.organization_id = p_organization_id and b.active and private.can_access_branch(b.organization_id, b.id) and (p_branch_id is null or b.id = p_branch_id)
    group by b.id, b.name) x));

  v_out := v_out || jsonb_build_object('by_category', (select coalesce(jsonb_agg(to_jsonb(x) order by x.total_minor desc, x.name), '[]'::jsonb) from (
    select coalesce(c.name, 'Uncategorised') as name, sum(i.quantity) units, sum(i.line_total_minor) total_minor
    from public.sale_items i join public.sales s on s.organization_id = i.organization_id and s.branch_id = i.branch_id and s.id = i.sale_id
      join public.products pr on pr.organization_id = i.organization_id and pr.id = i.product_id
      left join public.categories c on c.organization_id = pr.organization_id and c.id = pr.category_id
    where i.organization_id = p_organization_id and s.status = 'completed' and private.can_access_branch(s.organization_id, s.branch_id)
      and (p_branch_id is null or s.branch_id = p_branch_id) and (p_category_id is null or pr.category_id = p_category_id)
      and (s.created_at at time zone 'Asia/Karachi')::date between p_from and p_to
    group by c.name limit 20) x));

  v_out := v_out || jsonb_build_object('top_products', (select coalesce(jsonb_agg(to_jsonb(x) order by x.total_minor desc, x.name), '[]'::jsonb) from (
    select i.product_name as name, sum(i.quantity) units, sum(i.line_total_minor) total_minor
    from public.sale_items i join public.sales s on s.organization_id = i.organization_id and s.branch_id = i.branch_id and s.id = i.sale_id
      join public.products pr on pr.organization_id = i.organization_id and pr.id = i.product_id
    where i.organization_id = p_organization_id and s.status = 'completed' and private.can_access_branch(s.organization_id, s.branch_id)
      and (p_branch_id is null or s.branch_id = p_branch_id) and (p_category_id is null or pr.category_id = p_category_id)
      and (s.created_at at time zone 'Asia/Karachi')::date between p_from and p_to
    group by i.product_id, i.product_name order by sum(i.line_total_minor) desc, i.product_name limit 8) x));

  v_out := v_out || jsonb_build_object('by_payment', (select coalesce(jsonb_agg(to_jsonb(x) order by x.total_minor desc, x.name), '[]'::jsonb) from (
    select payment_method::text as name, count(*) orders, sum(total_minor) total_minor from public.sales
    where organization_id = p_organization_id and status = 'completed' and private.can_access_branch(organization_id, branch_id)
      and (p_branch_id is null or branch_id = p_branch_id) and (created_at at time zone 'Asia/Karachi')::date between p_from and p_to
    group by payment_method) x));

  if v_cost_ok then
    select coalesce(sum(i.line_total_minor), 0), coalesce(sum(i.quantity * pc.cost_price_minor), 0) into v_revenue, v_cost
    from public.sale_items i join public.sales s on s.organization_id = i.organization_id and s.branch_id = i.branch_id and s.id = i.sale_id
      join public.products pr on pr.organization_id = i.organization_id and pr.id = i.product_id
      left join public.product_costs pc on pc.organization_id = i.organization_id and pc.product_id = i.product_id
    where i.organization_id = p_organization_id and s.status = 'completed' and private.can_access_branch(s.organization_id, s.branch_id)
      and (p_branch_id is null or s.branch_id = p_branch_id) and (p_category_id is null or pr.category_id = p_category_id)
      and (s.created_at at time zone 'Asia/Karachi')::date between p_from and p_to;
    v_out := v_out || jsonb_build_object('item_revenue_minor', v_revenue, 'estimated_cost_minor', v_cost, 'estimated_gross_profit_minor', v_revenue - v_cost);
  end if;
  return v_out;
end $$;
revoke all on function public.dashboard_insights(uuid,uuid,uuid,date,date) from public, anon;
grant execute on function public.dashboard_insights(uuid,uuid,uuid,date,date) to authenticated;
