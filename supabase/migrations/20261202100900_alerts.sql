-- Live business alerts derived from current data (nothing is stored, so nothing can go stale). Additive.
create function public.business_alerts(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_out jsonb := '[]'::jsonb; v_n bigint; v_low bigint; v_inv boolean; v_reports boolean; v_pos boolean;
begin
  if auth.uid() is null or private.current_org_role(p_organization_id) is null then raise exception 'Access denied' using errcode = '42501'; end if;
  v_inv := public.has_permission(p_organization_id, 'inventory.write');
  v_reports := public.has_permission(p_organization_id, 'reports.read');
  v_pos := public.has_permission(p_organization_id, 'pos.sell');

  if v_inv or v_reports then
    select count(*) filter (where q = 0), count(*) filter (where q > 0 and q <= t) into v_n, v_low from (
      select coalesce(i.quantity, 0) q, coalesce(i.low_stock_threshold, 5) t
      from public.products pr join public.branches b on b.organization_id = pr.organization_id and b.active
      left join public.inventory i on i.organization_id = pr.organization_id and i.branch_id = b.id and i.product_id = pr.id
      where pr.organization_id = p_organization_id and pr.active and private.can_access_branch(b.organization_id, b.id)) s;
    if v_n > 0 then v_out := v_out || jsonb_build_object('kind','out_of_stock','severity','high','title', v_n || ' product(s) out of stock','detail','Across the branches you can access.','href','/workspace/inventory?status=out'); end if;
    if v_low > 0 then v_out := v_out || jsonb_build_object('kind','low_stock','severity','medium','title', v_low || ' product(s) running low','detail','At or below their alert level.','href','/workspace/inventory?status=low'); end if;
  end if;

  if v_pos or v_reports then
    select count(*) into v_n from public.register_sessions s
      where s.organization_id = p_organization_id and s.status = 'open' and s.opened_at < now() - interval '12 hours'
        and private.can_access_branch(s.organization_id, s.branch_id)
        and (s.opened_by = auth.uid() or public.has_permission(p_organization_id, 'reports.read') or public.has_permission(p_organization_id, 'sales.refund'));
    if v_n > 0 then v_out := v_out || jsonb_build_object('kind','register_open_long','severity','medium','title', v_n || ' register(s) open for over 12 hours','detail','Close and count the drawer to record any difference.','href','/workspace/registers'); end if;
  end if;

  if v_inv then
    select count(*) into v_n from public.purchase_orders po
      where po.organization_id = p_organization_id and po.status = 'draft' and po.created_at < now() - interval '7 days' and private.can_access_branch(po.organization_id, po.branch_id);
    if v_n > 0 then v_out := v_out || jsonb_build_object('kind','stale_purchase_drafts','severity','low','title', v_n || ' purchase order(s) still in draft after a week','detail','Receive or cancel them.','href','/workspace/purchasing'); end if;
    select count(*) into v_n from public.stock_counts c
      where c.organization_id = p_organization_id and c.status = 'open' and c.created_at < now() - interval '3 days' and private.can_access_branch(c.organization_id, c.branch_id);
    if v_n > 0 then v_out := v_out || jsonb_build_object('kind','stale_stock_counts','severity','low','title', v_n || ' stock count(s) open for over 3 days','detail','Apply or cancel them so the snapshot does not drift.','href','/workspace/inventory'); end if;
  end if;
  return v_out;
end $$;
revoke all on function public.business_alerts(uuid) from public, anon;
grant execute on function public.business_alerts(uuid) to authenticated;
