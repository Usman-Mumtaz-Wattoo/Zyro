-- Today-at-a-glance KPIs for the dashboard. Read-only; each figure appears only if the caller may see it.
create function public.dashboard_kpis(p_organization_id uuid, p_branch_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_day date := (now() at time zone 'Asia/Karachi')::date; v_out jsonb := '{}'::jsonb;
  v_sales bigint; v_orders bigint; v_refunds bigint; v_exp bigint; v_open bigint; v_low bigint; v_zero bigint; v_pending bigint; v_clocked bigint;
begin
  if auth.uid() is null or private.current_org_role(p_organization_id) is null then raise exception 'Access denied' using errcode = '42501'; end if;
  if p_branch_id is not null and not private.can_access_branch(p_organization_id, p_branch_id) then raise exception 'Branch access denied' using errcode = '42501'; end if;

  if public.has_permission(p_organization_id, 'sales.read') then
    select coalesce(sum(total_minor), 0), count(*) into v_sales, v_orders from public.sales
      where organization_id = p_organization_id and status = 'completed' and private.can_access_branch(organization_id, branch_id)
        and (p_branch_id is null or branch_id = p_branch_id) and (created_at at time zone 'Asia/Karachi')::date = v_day;
    v_out := v_out || jsonb_build_object('sales_minor', v_sales, 'orders', v_orders, 'average_order_minor', case when v_orders > 0 then v_sales / v_orders else 0 end);
  end if;
  if public.has_permission(p_organization_id, 'reports.read') then
    select coalesce(sum(amount_minor), 0) into v_refunds from public.refunds where organization_id = p_organization_id and private.can_access_branch(organization_id, branch_id)
      and (p_branch_id is null or branch_id = p_branch_id) and (created_at at time zone 'Asia/Karachi')::date = v_day;
    select coalesce(sum(amount_minor), 0) into v_exp from public.expenses where organization_id = p_organization_id and status = 'posted' and private.can_access_branch(organization_id, branch_id)
      and (p_branch_id is null or branch_id = p_branch_id) and expense_date = v_day;
    v_out := v_out || jsonb_build_object('refunds_minor', v_refunds, 'expenses_minor', v_exp);
  end if;
  if public.has_permission(p_organization_id, 'pos.sell') or public.has_permission(p_organization_id, 'reports.read') then
    select count(*) into v_open from public.register_sessions where organization_id = p_organization_id and status = 'open' and private.can_access_branch(organization_id, branch_id)
      and (p_branch_id is null or branch_id = p_branch_id) and (opened_by = auth.uid() or public.has_permission(p_organization_id, 'reports.read'));
    v_out := v_out || jsonb_build_object('open_registers', v_open);
  end if;
  if public.has_permission(p_organization_id, 'inventory.write') or public.has_permission(p_organization_id, 'reports.read') then
    select count(*) filter (where q = 0), count(*) filter (where q > 0 and q <= t) into v_zero, v_low from (
      select coalesce(i.quantity, 0) q, coalesce(i.low_stock_threshold, 5) t
      from public.products pr join public.branches b on b.organization_id = pr.organization_id and b.active
      left join public.inventory i on i.organization_id = pr.organization_id and i.branch_id = b.id and i.product_id = pr.id
      where pr.organization_id = p_organization_id and pr.active and private.can_access_branch(b.organization_id, b.id) and (p_branch_id is null or b.id = p_branch_id)) s;
    v_out := v_out || jsonb_build_object('out_of_stock', v_zero, 'low_stock', v_low);
  end if;
  if public.has_permission(p_organization_id, 'settings.write') then
    select count(*) into v_pending from public.purchase_orders where organization_id = p_organization_id and approval_status = 'pending' and status = 'draft'
      and private.can_access_branch(organization_id, branch_id) and (p_branch_id is null or branch_id = p_branch_id);
    v_out := v_out || jsonb_build_object('pending_approvals', v_pending);
  end if;
  if public.has_permission(p_organization_id, 'staff.write') then
    select count(*) into v_clocked from public.attendance_records where organization_id = p_organization_id and clock_out is null
      and private.can_access_branch(organization_id, branch_id) and (p_branch_id is null or branch_id = p_branch_id);
    v_out := v_out || jsonb_build_object('staff_on_shift', v_clocked);
  end if;
  return v_out;
end $$;
revoke all on function public.dashboard_kpis(uuid,uuid) from public, anon;
grant execute on function public.dashboard_kpis(uuid,uuid) to authenticated;
