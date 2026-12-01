begin;
create or replace function public.adjust_stock(
  p_organization_id uuid,p_branch_id uuid,p_product_id uuid,p_delta bigint,p_reason text,p_request_key uuid
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_previous public.inventory_movements; v_quantity bigint; v_movement uuid;
begin
  if private.current_org_role(p_organization_id) is null or private.current_org_role(p_organization_id) not in ('OWNER','MANAGER') or not public.has_permission(p_organization_id,'inventory.write')
      or not public.can_access_branch(p_organization_id,p_branch_id) then
    raise exception 'Inventory access required' using errcode='42501';
  end if;
  if p_request_key is null or p_delta is null or p_delta=0 or p_delta not between -1000000000 and 1000000000
      or p_reason is null or length(btrim(p_reason)) not between 3 and 240 then
    raise exception 'Invalid adjustment' using errcode='22023';
  end if;
  -- Serialize only identical organization/request keys. Different keys coordinate
  -- through row locks below; a retry cannot deduct or add stock twice.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_organization_id::text||p_request_key::text,0));
  select * into v_previous from public.inventory_movements
    where organization_id=p_organization_id and request_key=p_request_key;
  if found then
    if v_previous.actor_id is distinct from auth.uid() or v_previous.branch_id is distinct from p_branch_id
      or v_previous.product_id is distinct from p_product_id or v_previous.quantity_delta is distinct from p_delta
      or v_previous.reason is distinct from btrim(p_reason) then
      raise exception 'Request key reused with different adjustment' using errcode='22023';
    end if;
    return v_previous.id;
  end if;
  perform 1 from public.branches where organization_id=p_organization_id and id=p_branch_id and active for share;
  if not found then raise exception 'Active branch not found' using errcode='22023'; end if;
  perform 1 from public.products where organization_id=p_organization_id and id=p_product_id and active for share;
  if not found then raise exception 'Active product not found' using errcode='22023'; end if;
  insert into public.inventory(organization_id,branch_id,product_id) values(p_organization_id,p_branch_id,p_product_id)
    on conflict(branch_id,product_id) do nothing;
  select quantity into v_quantity from public.inventory
    where organization_id=p_organization_id and branch_id=p_branch_id and product_id=p_product_id for update;
  if v_quantity is null or v_quantity+p_delta not between 0 and 1000000000 then
    raise exception 'Adjustment would exceed stock bounds' using errcode='22023';
  end if;
  update public.inventory set quantity=v_quantity+p_delta
    where organization_id=p_organization_id and branch_id=p_branch_id and product_id=p_product_id;
  insert into public.inventory_movements(organization_id,branch_id,product_id,actor_id,request_key,quantity_delta,quantity_after,reason)
    values(p_organization_id,p_branch_id,p_product_id,auth.uid(),p_request_key,p_delta,v_quantity+p_delta,btrim(p_reason))
    returning id into v_movement;
  insert into public.audit_logs(organization_id,actor_id,action,entity_id)
    values(p_organization_id,auth.uid(),'inventory.adjusted',v_movement);
  return v_movement;
end;
$$;
create function public.create_product_with_stock(
 p_organization_id uuid,p_name text,p_sku text,p_barcode text,p_category_id uuid,p_tax_classification text,
 p_price_minor bigint,p_cost_minor bigint,p_branch_id uuid,p_opening_quantity bigint,p_stock_reason text
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_product uuid;
begin
 if p_opening_quantity is null or p_opening_quantity not between 0 and 1000000000 then
 raise exception 'Invalid opening quantity' using errcode='22023'; end if;
 if p_opening_quantity>0 and (private.current_org_role(p_organization_id) is null or private.current_org_role(p_organization_id) not in ('OWNER','MANAGER')
 or not private.can_access_branch(p_organization_id,p_branch_id)) then
 raise exception 'Stock access denied' using errcode='42501'; end if;
 v_product:=public.save_product(p_organization_id,null,p_name,p_sku,p_barcode,p_category_id,p_tax_classification,p_price_minor,p_cost_minor);
 if p_opening_quantity>0 then
 perform public.adjust_stock(p_organization_id,p_branch_id,v_product,p_opening_quantity,p_stock_reason,gen_random_uuid());
 end if;
 return v_product;
end $$;
revoke all on function public.create_product_with_stock(uuid,text,text,text,uuid,text,bigint,bigint,uuid,bigint,text) from public,anon;
grant execute on function public.create_product_with_stock(uuid,text,text,text,uuid,text,bigint,bigint,uuid,bigint,text) to authenticated;
commit;
