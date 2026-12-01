-- Reporting RPCs. Read-only, branch-scoped, bounded. Additive.
create function public.report_sales(p_organization_id uuid, p_branch_id uuid, p_from date, p_to date, p_group text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'reports.read') then raise exception 'Reports access denied' using errcode = '42501'; end if;
  if p_group not in ('day','product','payment','cashier') then raise exception 'Invalid report grouping' using errcode = '22023'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then raise exception 'Choose a date range of at most one year' using errcode = '22023'; end if;
  if p_branch_id is not null and not private.can_access_branch(p_organization_id, p_branch_id) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  if p_group = 'day' then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.label desc), '[]'::jsonb) into v_rows from (
      select d::date::text as label, coalesce(s.orders, 0) as orders, coalesce(s.subtotal, 0) as subtotal_minor, coalesce(s.discount, 0) as discount_minor,
             coalesce(s.tax, 0) as tax_minor, coalesce(s.total, 0) as total_minor, coalesce(r.refunds, 0) as refunds_minor
      from generate_series(p_from, p_to, interval '1 day') g(d)
      left join (select (created_at at time zone 'Asia/Karachi')::date as day, count(*) orders, sum(subtotal_minor) subtotal, sum(discount_minor) discount, sum(tax_minor) tax, sum(total_minor) total
                 from public.sales where organization_id = p_organization_id and status = 'completed' and private.can_access_branch(organization_id, branch_id)
                   and (p_branch_id is null or branch_id = p_branch_id)
                   and (created_at at time zone 'Asia/Karachi')::date between p_from and p_to group by 1) s on s.day = g.d::date
      left join (select (created_at at time zone 'Asia/Karachi')::date as day, sum(amount_minor) refunds
                 from public.refunds where organization_id = p_organization_id and private.can_access_branch(organization_id, branch_id)
                   and (p_branch_id is null or branch_id = p_branch_id)
                   and (created_at at time zone 'Asia/Karachi')::date between p_from and p_to group by 1) r on r.day = g.d::date) x;
  elsif p_group = 'product' then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.total_minor desc, x.label), '[]'::jsonb) into v_rows from (
      select i.product_name as label, i.sku, sum(i.quantity) as units, sum(i.line_total_minor) as total_minor, count(distinct i.sale_id) as orders
      from public.sale_items i join public.sales s on s.organization_id = i.organization_id and s.branch_id = i.branch_id and s.id = i.sale_id
      where i.organization_id = p_organization_id and s.status = 'completed' and private.can_access_branch(s.organization_id, s.branch_id)
        and (p_branch_id is null or s.branch_id = p_branch_id) and (s.created_at at time zone 'Asia/Karachi')::date between p_from and p_to
      group by i.product_name, i.sku order by sum(i.line_total_minor) desc, i.product_name limit 1000) x;
  elsif p_group = 'payment' then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.label), '[]'::jsonb) into v_rows from (
      select payment_method::text as label, count(*) as orders, sum(total_minor) as total_minor, sum(tax_minor) as tax_minor
      from public.sales where organization_id = p_organization_id and status = 'completed' and private.can_access_branch(organization_id, branch_id)
        and (p_branch_id is null or branch_id = p_branch_id) and (created_at at time zone 'Asia/Karachi')::date between p_from and p_to
      group by payment_method) x;
  else
    select coalesce(jsonb_agg(to_jsonb(x) order by x.total_minor desc, x.label), '[]'::jsonb) into v_rows from (
      select coalesce(u.email, 'Unknown') as label, count(*) as orders, sum(s.total_minor) as total_minor, sum(s.tax_minor) as tax_minor
      from public.sales s left join auth.users u on u.id = s.cashier_id
      where s.organization_id = p_organization_id and s.status = 'completed' and private.can_access_branch(s.organization_id, s.branch_id)
        and (p_branch_id is null or s.branch_id = p_branch_id) and (s.created_at at time zone 'Asia/Karachi')::date between p_from and p_to
      group by u.email order by sum(s.total_minor) desc limit 1000) x;
  end if;
  return v_rows;
end $$;
revoke all on function public.report_sales(uuid,uuid,date,date,text) from public, anon;
grant execute on function public.report_sales(uuid,uuid,date,date,text) to authenticated;
