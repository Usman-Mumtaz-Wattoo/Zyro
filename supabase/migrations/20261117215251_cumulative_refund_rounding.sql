begin;

-- An incremental return can be worth zero minor units when invoice-level
-- discount/tax rounding is allocated across several partial returns.
alter table public.refunds drop constraint refunds_amount_minor_check;
alter table public.refunds add constraint refunds_amount_minor_check check(amount_minor >= 0);

create or replace function public.process_refund(
 p_organization_id uuid,p_branch_id uuid,p_sale_id uuid,p_idempotency_key uuid,
 p_method public.refund_method,p_reason text,p_restock boolean,p_items jsonb
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_user uuid:=auth.uid();v_sale public.sales;v_refund public.refunds;v_item jsonb;
 v_sale_item public.sale_items;v_qty bigint;v_already bigint;v_amount bigint:=0;
 v_subtotal bigint:=0;v_cumulative_subtotal bigint;v_already_refunded bigint;
 v_taxable bigint;v_tax bigint;v_charge bigint;v_refund_id uuid;v_move uuid;
 v_after bigint;v_key uuid;
begin
 if v_user is null or not public.has_permission(p_organization_id,'sales.refund') or not public.can_access_branch(p_organization_id,p_branch_id) then raise exception 'Refund access denied' using errcode='42501';end if;
 if p_idempotency_key is null or p_method is null or p_restock is null or p_reason is null or length(btrim(p_reason)) not between 3 and 240 or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 100 then raise exception 'Invalid refund' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_items) x group by x->>'saleItemId' having count(*)>1) then raise exception 'Duplicate refund item' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_organization_id::text||v_user::text||p_idempotency_key::text,0));
 select * into v_refund from public.refunds where organization_id=p_organization_id and processed_by=v_user and idempotency_key=p_idempotency_key;
 if found then return jsonb_build_object('refund_id',v_refund.id,'amount_minor',v_refund.amount_minor);end if;
 select * into v_sale from public.sales where id=p_sale_id and organization_id=p_organization_id and branch_id=p_branch_id for update;
 if not found or v_sale.status<>'completed' then raise exception 'Sale unavailable for refund' using errcode='22023';end if;
 for v_item in select value from jsonb_array_elements(p_items) order by value->>'saleItemId' loop
  if (v_item->>'quantity') !~ '^[1-9][0-9]{0,3}$' or (v_item->>'saleItemId') !~* '^[0-9a-f-]{36}$' then raise exception 'Invalid refund item' using errcode='22023';end if;
  v_qty:=(v_item->>'quantity')::bigint;
  select * into v_sale_item from public.sale_items where id=(v_item->>'saleItemId')::uuid and organization_id=p_organization_id and branch_id=p_branch_id and sale_id=p_sale_id for update;
  if not found then raise exception 'Item is not part of this sale' using errcode='22023';end if;
  select coalesce(sum(ri.quantity),0) into v_already from public.refund_items ri join public.refunds r on r.id=ri.refund_id where ri.sale_item_id=v_sale_item.id and r.sale_id=p_sale_id;
  if v_already+v_qty>v_sale_item.quantity then raise exception 'Return quantity exceeds quantity sold' using errcode='22023';end if;
  v_subtotal:=v_subtotal+v_sale_item.unit_price_minor*v_qty;
 end loop;

 -- Recompute the invoice entitlement after this return, then subtract what
 -- was already paid back. This makes minor-unit rounding independent of how
 -- many partial refund requests the cashier uses.
 select coalesce(sum(ri.amount_minor),0) into v_cumulative_subtotal
 from public.refund_items ri join public.refunds r on r.id=ri.refund_id
 where r.sale_id=p_sale_id and r.organization_id=p_organization_id and r.branch_id=p_branch_id;
 v_cumulative_subtotal:=v_cumulative_subtotal+v_subtotal;
 v_taxable:=v_cumulative_subtotal-floor((v_cumulative_subtotal::numeric*v_sale.discount_minor+v_sale.subtotal_minor/2)/v_sale.subtotal_minor);
 v_tax:=floor((v_taxable::numeric*v_sale.tax_basis_points+5000)/10000);
 -- The invoice charge is refunded only when this request returns all units.
 if not exists(select 1 from public.sale_items si where si.sale_id=p_sale_id and si.organization_id=p_organization_id and si.quantity>coalesce((select sum(ri.quantity) from public.refund_items ri join public.refunds r on r.id=ri.refund_id where ri.sale_item_id=si.id),0)+coalesce((select (x->>'quantity')::bigint from jsonb_array_elements(p_items) x where x->>'saleItemId'=si.id::text),0)) then v_charge:=v_sale.invoice_charge_minor;else v_charge:=0;end if;
 select coalesce(sum(amount_minor),0) into v_already_refunded from public.refunds where sale_id=p_sale_id and organization_id=p_organization_id and branch_id=p_branch_id;
 v_amount:=v_taxable+v_tax+v_charge-v_already_refunded;
 if v_amount<0 or v_amount>v_sale.total_minor-v_already_refunded then raise exception 'Refund exceeds remaining paid amount' using errcode='22023';end if;

 insert into public.refunds(organization_id,branch_id,sale_id,processed_by,idempotency_key,method,amount_minor,reason,restock) values(p_organization_id,p_branch_id,p_sale_id,v_user,p_idempotency_key,p_method,v_amount,btrim(p_reason),p_restock) returning id into v_refund_id;
 for v_item in select value from jsonb_array_elements(p_items) order by value->>'saleItemId' loop
  v_qty:=(v_item->>'quantity')::bigint;
  select * into v_sale_item from public.sale_items where id=(v_item->>'saleItemId')::uuid and sale_id=p_sale_id and organization_id=p_organization_id;
  v_key:=gen_random_uuid();
  insert into public.refund_items(organization_id,branch_id,refund_id,sale_item_id,quantity,amount_minor) values(p_organization_id,p_branch_id,v_refund_id,v_sale_item.id,v_qty,v_sale_item.unit_price_minor*v_qty);
  if p_restock then
   insert into public.inventory(organization_id,branch_id,product_id) values(p_organization_id,p_branch_id,v_sale_item.product_id) on conflict(branch_id,product_id) do nothing;
   update public.inventory set quantity=quantity+v_qty where organization_id=p_organization_id and branch_id=p_branch_id and product_id=v_sale_item.product_id returning quantity into v_after;
   insert into public.inventory_movements(organization_id,branch_id,product_id,actor_id,request_key,quantity_delta,quantity_after,reason) values(p_organization_id,p_branch_id,v_sale_item.product_id,v_user,v_key,v_qty,v_after,'Refund invoice '||v_sale.invoice_number) returning id into v_move;
   insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,v_user,'inventory.returned',v_move);
  end if;
 end loop;
 insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,v_user,'sale.refunded',v_refund_id);
 return jsonb_build_object('refund_id',v_refund_id,'amount_minor',v_amount);
end $$;
revoke all on function public.process_refund(uuid,uuid,uuid,uuid,public.refund_method,text,boolean,jsonb) from public,anon;
grant execute on function public.process_refund(uuid,uuid,uuid,uuid,public.refund_method,text,boolean,jsonb) to authenticated;

commit;
