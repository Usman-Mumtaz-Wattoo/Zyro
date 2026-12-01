begin;
create schema if not exists private;
revoke all on schema private from public,anon;
grant usage on schema private to authenticated;

create or replace function private.current_org_role(p_organization_id uuid)
returns public.organization_role language sql stable security definer set search_path='' as $$
 select m.role from public.organization_memberships m
 where m.organization_id=p_organization_id and m.user_id=(select auth.uid()) and m.active
$$;
create or replace function private.can_access_branch(p_organization_id uuid,p_branch_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.branches b join public.organization_memberships m on m.organization_id=b.organization_id
 where b.id=p_branch_id and b.organization_id=p_organization_id and b.active and m.user_id=(select auth.uid()) and m.active
 and (m.role='OWNER' or exists(select 1 from public.branch_memberships bm where bm.organization_id=b.organization_id and bm.branch_id=b.id and bm.user_id=m.user_id)))
$$;
revoke all on function private.current_org_role(uuid),private.can_access_branch(uuid,uuid) from public,anon;
grant execute on function private.current_org_role(uuid),private.can_access_branch(uuid,uuid) to authenticated;

drop policy org_read on public.organizations;
create policy org_read on public.organizations for select to authenticated using(private.current_org_role(id) is not null);
drop policy branch_read on public.branches;
create policy branch_read on public.branches for select to authenticated using(private.can_access_branch(organization_id,id));
drop policy membership_read on public.organization_memberships;
create policy membership_read on public.organization_memberships for select to authenticated using(user_id=(select auth.uid()) or private.current_org_role(organization_id)='OWNER');
drop policy branch_membership_read on public.branch_memberships;
create policy branch_membership_read on public.branch_memberships for select to authenticated using(user_id=(select auth.uid()) or private.current_org_role(organization_id)='OWNER');
drop policy tax_read on public.tax_configurations;
create policy tax_read on public.tax_configurations for select to authenticated using(private.current_org_role(organization_id) is not null);
drop policy category_read on public.categories;
create policy category_read on public.categories for select to authenticated using(private.current_org_role(organization_id) is not null);
drop policy product_read on public.products;
create policy product_read on public.products for select to authenticated using(private.current_org_role(organization_id) is not null);
drop policy product_cost_read on public.product_costs;
create policy product_cost_read on public.product_costs for select to authenticated using(private.current_org_role(organization_id) in ('OWNER','MANAGER','INVENTORY_MANAGER','ACCOUNTANT'));
drop policy inventory_read on public.inventory;
create policy inventory_read on public.inventory for select to authenticated using(private.can_access_branch(organization_id,branch_id));
drop policy audit_read on public.audit_logs;
create policy audit_read on public.audit_logs for select to authenticated using(private.current_org_role(organization_id)='OWNER');
drop policy movements_read on public.inventory_movements;
create policy movements_read on public.inventory_movements for select to authenticated using(private.can_access_branch(organization_id,branch_id) and (public.has_permission(organization_id,'inventory.write') or public.has_permission(organization_id,'reports.read')));
drop policy sales_read on public.sales;
create policy sales_read on public.sales for select to authenticated using(private.can_access_branch(organization_id,branch_id) and public.has_permission(organization_id,'sales.read'));
drop policy sale_items_read on public.sale_items;
create policy sale_items_read on public.sale_items for select to authenticated using(private.can_access_branch(organization_id,branch_id) and public.has_permission(organization_id,'sales.read'));
drop policy payments_read on public.payments;
create policy payments_read on public.payments for select to authenticated using(private.can_access_branch(organization_id,branch_id) and public.has_permission(organization_id,'sales.read'));
drop policy refunds_read on public.refunds;
create policy refunds_read on public.refunds for select to authenticated using(private.can_access_branch(organization_id,branch_id) and public.has_permission(organization_id,'sales.read'));
drop policy refund_items_read on public.refund_items;
create policy refund_items_read on public.refund_items for select to authenticated using(private.can_access_branch(organization_id,branch_id) and public.has_permission(organization_id,'sales.read'));

create or replace function public.has_permission(p_organization_id uuid,p_permission text)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce(case private.current_org_role(p_organization_id)
 when 'OWNER' then p_permission=any(array['pos.sell','sales.read','sales.refund','catalog.write','inventory.write','reports.read','staff.write','settings.write'])
 when 'MANAGER' then p_permission=any(array['pos.sell','sales.read','sales.refund','catalog.write','inventory.write','reports.read'])
 when 'CASHIER' then p_permission=any(array['pos.sell','sales.read'])
 when 'INVENTORY_MANAGER' then p_permission=any(array['catalog.write','inventory.write'])
 when 'ACCOUNTANT' then p_permission=any(array['sales.read','reports.read'])
 else false end,false)
$$;
revoke all on function public.current_org_role(uuid),public.can_access_branch(uuid,uuid) from public,anon,authenticated;
-- Historical aliases remain callable only by the project owner, not through Data API.
revoke all on function public.rls_auto_enable() from public,anon,authenticated;
create policy invoice_sequence_deny_api on public.branch_invoice_sequences for all to anon,authenticated using(false) with check(false);
commit;
