begin;

-- Public helper aliases are intentionally unavailable to authenticated roles.
-- Read policies must call the private, authenticated-only helper directly.
drop policy purchase_orders_read on public.purchase_orders;
create policy purchase_orders_read on public.purchase_orders
 for select to authenticated
 using(private.can_access_branch(organization_id,branch_id)
   and public.has_permission(organization_id,'inventory.write'));

drop policy purchase_items_read on public.purchase_order_items;
create policy purchase_items_read on public.purchase_order_items
 for select to authenticated
 using(private.can_access_branch(organization_id,branch_id)
   and public.has_permission(organization_id,'inventory.write'));

drop policy transfers_read on public.inventory_transfers;
create policy transfers_read on public.inventory_transfers
 for select to authenticated
 using(private.can_access_branch(organization_id,source_branch_id)
   and private.can_access_branch(organization_id,destination_branch_id)
   and public.has_permission(organization_id,'inventory.write'));

commit;
