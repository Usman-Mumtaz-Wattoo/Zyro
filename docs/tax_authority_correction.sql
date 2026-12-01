begin;
-- Keep legacy storage column names to avoid breaking existing RPC signatures.
-- cash/card now represent PRA PST; pra_basis_points now represents FBR GST.
alter table public.sales add column invoice_charge_authority text not null default 'PRA' check(invoice_charge_authority in ('PRA','FBR'));
alter table public.sales alter column invoice_charge_authority set default 'FBR';
alter table public.tax_configurations alter column pra_basis_points set default 1800;
alter table public.tax_configurations alter column invoice_charge_minor set default 0;
-- All-business reset explicitly authorized by the user on 19 November 2026.
update public.tax_configurations set cash_basis_points=1600,card_basis_points=800,pra_basis_points=1800;
-- The existing connector does not establish Tier-1 POS fee eligibility.
update public.tax_configurations set invoice_charge_minor=0;
create or replace function public.save_tax_authority_configuration(
 p_organization_id uuid,p_authority text,p_enabled boolean,p_environment text,
 p_registration_number text,p_pos_id text,p_branch_id uuid,p_connector_url text,
 p_secret_ciphertext text,p_clear_secret boolean,p_fbr_cash_basis_points integer,
 p_fbr_card_basis_points integer,p_pra_basis_points integer,p_invoice_charge_minor bigint
) returns void language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_secret_changed boolean:=false;
begin
 if v_user is null or not public.has_permission(p_organization_id,'tax.write') then
   raise exception 'Tax configuration access denied' using errcode='42501';
 end if;
 if p_authority is null or p_authority not in ('PRA','FBR') or p_enabled is null
   or p_environment is null or p_environment not in ('sandbox','production')
   or p_registration_number is null or length(p_registration_number)>80
   or p_pos_id is null or length(p_pos_id)>120
   or p_connector_url is null or length(p_connector_url)>500
   or p_fbr_cash_basis_points not between 0 and 10000
   or p_fbr_card_basis_points not between 0 and 10000
   or p_pra_basis_points not between 0 and 10000
   or p_invoice_charge_minor not between 0 and 999999999999
   or p_secret_ciphertext is not null and length(p_secret_ciphertext)>8192 then
   raise exception 'Invalid tax authority configuration' using errcode='22023';
 end if;
 if p_branch_id is not null and not exists(
   select 1 from public.branches b where b.organization_id=p_organization_id and b.id=p_branch_id and b.active
 ) then raise exception 'Branch is unavailable' using errcode='22023'; end if;

 insert into public.tax_authority_configurations(organization_id,authority,environment,registration_number,pos_id,branch_id,connector_url,connection_status,last_tested_at,last_response_summary,updated_at)
 values(p_organization_id,p_authority,p_environment,btrim(p_registration_number),btrim(p_pos_id),p_branch_id,btrim(p_connector_url),'not_connected',null,'',now())
 on conflict (organization_id,authority) do update set environment=excluded.environment,
   registration_number=excluded.registration_number,pos_id=excluded.pos_id,branch_id=excluded.branch_id,
   connector_url=excluded.connector_url,connection_status='not_connected',last_tested_at=null,
   last_response_summary='',updated_at=now();

 if p_secret_ciphertext is not null and p_secret_ciphertext<>'' then
   insert into public.tax_authority_credentials(organization_id,authority,ciphertext,updated_at)
   values(p_organization_id,p_authority,p_secret_ciphertext,now())
   on conflict (organization_id,authority) do update set ciphertext=excluded.ciphertext,updated_at=now();
   v_secret_changed:=true;
 elsif p_clear_secret then
   delete from public.tax_authority_credentials where organization_id=p_organization_id and authority=p_authority;
   v_secret_changed:=true;
 end if;

 update public.tax_authority_configurations set credentials_configured=exists(
   select 1 from public.tax_authority_credentials c where c.organization_id=p_organization_id and c.authority=p_authority
 ) where organization_id=p_organization_id and authority=p_authority;

 if p_authority='PRA' then
   update public.tax_configurations set pra_enabled=p_enabled,
     cash_basis_points=p_fbr_cash_basis_points,card_basis_points=p_fbr_card_basis_points,updated_at=now()
   where organization_id=p_organization_id;
 else
   update public.tax_configurations set fbr_enabled=p_enabled,pra_basis_points=p_pra_basis_points,
     invoice_charge_minor=p_invoice_charge_minor,updated_at=now()
   where organization_id=p_organization_id;
 end if;
 if not found and not exists(select 1 from public.tax_configurations where organization_id=p_organization_id) then
   raise exception 'Tax configuration missing' using errcode='22023';
 end if;

 insert into public.tax_authority_audit(organization_id,authority,actor_id,action,details)
 values(p_organization_id,p_authority,v_user,'configuration_saved',jsonb_build_object(
   'enabled',p_enabled,'environment',p_environment,'registration_changed',p_registration_number<>'',
   'pos_id_changed',p_pos_id<>'','branch_id',p_branch_id,'connector_url_configured',p_connector_url<>'',
   'secret_updated',v_secret_changed,'fbr_cash_basis_points',case when p_authority='FBR' then p_fbr_cash_basis_points end,
   'fbr_card_basis_points',case when p_authority='FBR' then p_fbr_card_basis_points end,
   'pra_basis_points',case when p_authority='PRA' then p_pra_basis_points end,
   'invoice_charge_minor',case when p_authority='PRA' then p_invoice_charge_minor end
 ));
end $$;
create or replace function public.complete_sale(
 p_organization_id uuid,p_branch_id uuid,p_idempotency_key uuid,p_payment_method public.payment_method,
 p_cash_received numeric,p_discount_minor bigint,p_items jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_user uuid:=auth.uid();v_old public.sales;v_item jsonb;v_product public.products;v_qty bigint;v_stock bigint;
 v_subtotal bigint:=0;v_taxable bigint;v_rate integer;v_pra_rate integer;v_fbr_tax bigint;v_pra_tax bigint;
 v_goods bigint:=0;v_services bigint:=0;v_exempt bigint:=0;v_goods_taxable bigint;v_services_taxable bigint;v_exempt_taxable bigint;
 v_fbr_enabled boolean;v_pra_enabled boolean;v_charge bigint;v_tax bigint;v_total bigint;v_received bigint;
 v_change bigint;v_num bigint;v_sale uuid;v_line bigint;
begin
 if v_user is null or not public.has_permission(p_organization_id,'pos.sell') or not private.can_access_branch(p_organization_id,p_branch_id) then
   raise exception 'Sale access denied' using errcode='42501';
 end if;
 if p_idempotency_key is null or p_payment_method is null or p_discount_minor<0 or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 100 then
   raise exception 'Invalid checkout' using errcode='22023';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_organization_id::text||p_branch_id::text||v_user::text||p_idempotency_key::text,0));
 select * into v_old from public.sales where organization_id=p_organization_id and cashier_id=v_user and idempotency_key=p_idempotency_key;
 if found then return jsonb_build_object('sale_id',v_old.id,'invoice_number',v_old.invoice_number,'total_minor',v_old.total_minor,
   'change_minor',(select p.change_minor from public.payments p where p.sale_id=v_old.id),'tax_minor',v_old.tax_minor,
   'fbr_tax_minor',v_old.fbr_tax_minor,'pra_tax_minor',v_old.pra_tax_minor); end if;
 perform 1 from public.branches where id=p_branch_id and organization_id=p_organization_id and active for share;
 if not found then raise exception 'Inactive branch' using errcode='22023'; end if;
 for v_item in select value from jsonb_array_elements(p_items) order by value->>'productId' loop
   if (v_item->>'quantity') !~ '^[1-9][0-9]{0,3}$' or (v_item->>'productId') !~* '^[0-9a-f-]{36}$' then raise exception 'Invalid item' using errcode='22023'; end if;
   v_qty:=(v_item->>'quantity')::bigint;
   select * into v_product from public.products where id=(v_item->>'productId')::uuid and organization_id=p_organization_id and active for share;
   if not found then raise exception 'Product unavailable' using errcode='22023'; end if;
   perform 1 from public.inventory where organization_id=p_organization_id and branch_id=p_branch_id and product_id=v_product.id for update;
   select quantity into v_stock from public.inventory where organization_id=p_organization_id and branch_id=p_branch_id and product_id=v_product.id;
   if v_stock is null or v_stock<v_qty then raise exception 'Insufficient stock' using errcode='22023'; end if;
   v_line:=v_product.selling_price_minor*v_qty;
   v_subtotal:=v_subtotal+v_line;
   if v_product.tax_classification='goods' then v_goods:=v_goods+v_line;
   elsif v_product.tax_classification='service' then v_services:=v_services+v_line;
   else v_exempt:=v_exempt+v_line; end if;
 end loop;
 if v_subtotal>999999999999 or p_discount_minor>v_subtotal then raise exception 'Invalid total or discount' using errcode='22023'; end if;
 v_taxable:=v_subtotal-p_discount_minor;
 select pra_basis_points, case when p_payment_method='cash' then cash_basis_points else card_basis_points end, fbr_enabled,pra_enabled,case when fbr_enabled then invoice_charge_minor else 0 end
 into v_rate,v_pra_rate,v_fbr_enabled,v_pra_enabled,v_charge
 from public.tax_configurations where organization_id=p_organization_id;
 if not found then raise exception 'Tax configuration missing' using errcode='22023'; end if;
 if not v_fbr_enabled then v_rate:=0; end if;
 if not v_pra_enabled then v_pra_rate:=0; end if;
 select a.goods_taxable,a.services_taxable,a.exempt_taxable into v_goods_taxable,v_services_taxable,v_exempt_taxable
 from private.allocate_invoice_tax_bases(v_goods,v_services,v_exempt,p_discount_minor) a;
 v_fbr_tax:=floor((v_goods_taxable::numeric*v_rate+5000)/10000);
 v_pra_tax:=floor((v_services_taxable::numeric*v_pra_rate+5000)/10000);
 v_tax:=v_fbr_tax+v_pra_tax;
 v_total:=v_taxable+v_tax+v_charge;
 if v_total>999999999999 then raise exception 'Total overflow' using errcode='22023'; end if;
 if p_payment_method='cash' then
   if p_cash_received is null or p_cash_received<0 or p_cash_received<>trunc(p_cash_received) or p_cash_received>999999999999 or p_cash_received<v_total then
     raise exception 'Insufficient cash' using errcode='22023';
   end if;
   v_received:=p_cash_received::bigint;v_change:=v_received-v_total;
 else v_received:=v_total;v_change:=0; end if;
 insert into public.branch_invoice_sequences(organization_id,branch_id,last_number) values(p_organization_id,p_branch_id,0) on conflict do nothing;
 update public.branch_invoice_sequences set last_number=last_number+1 where organization_id=p_organization_id and branch_id=p_branch_id returning last_number into v_num;
 insert into public.sales(organization_id,branch_id,cashier_id,idempotency_key,invoice_number,payment_method,subtotal_minor,discount_minor,taxable_minor,
   tax_basis_points,tax_minor,invoice_charge_minor,total_minor,fbr_tax_minor,pra_tax_minor,pra_tax_basis_points,fbr_enabled_snapshot,pra_enabled_snapshot,invoice_charge_authority)
 values(p_organization_id,p_branch_id,v_user,p_idempotency_key,v_num,p_payment_method,v_subtotal,p_discount_minor,v_taxable,v_rate,v_tax,v_charge,v_total,
   v_fbr_tax,v_pra_tax,v_pra_rate,v_fbr_enabled,v_pra_enabled,'FBR') returning id into v_sale;
 for v_item in select value from jsonb_array_elements(p_items) order by value->>'productId' loop
   v_qty:=(v_item->>'quantity')::bigint;
   select * into v_product from public.products where id=(v_item->>'productId')::uuid and organization_id=p_organization_id;
   v_line:=v_product.selling_price_minor*v_qty;
   insert into public.sale_items(organization_id,branch_id,sale_id,product_id,product_name,sku,quantity,unit_price_minor,line_total_minor,tax_classification)
   values(p_organization_id,p_branch_id,v_sale,v_product.id,v_product.name,v_product.sku,v_qty,v_product.selling_price_minor,v_line,v_product.tax_classification);
   update public.inventory set quantity=quantity-v_qty where organization_id=p_organization_id and branch_id=p_branch_id and product_id=v_product.id;
 end loop;
 insert into public.payments(organization_id,branch_id,sale_id,method,amount_minor,cash_received_minor,change_minor)
 values(p_organization_id,p_branch_id,v_sale,p_payment_method,v_total,v_received,v_change);
 insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,v_user,'sale.completed',v_sale);
 return jsonb_build_object('sale_id',v_sale,'invoice_number',v_num,'total_minor',v_total,'change_minor',v_change,
   'tax_minor',v_tax,'fbr_tax_minor',v_fbr_tax,'pra_tax_minor',v_pra_tax);
end $$;
create or replace function public.process_refund(
 p_organization_id uuid,p_branch_id uuid,p_sale_id uuid,p_idempotency_key uuid,
 p_method public.refund_method,p_reason text,p_restock boolean,p_items jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_user uuid:=auth.uid();v_sale public.sales;v_refund public.refunds;v_item jsonb;v_sale_item public.sale_items;
 v_qty bigint;v_already bigint;v_amount bigint:=0;v_subtotal bigint:=0;v_goods bigint:=0;v_services bigint:=0;
 v_cumulative_subtotal bigint;v_cumulative_goods bigint;v_cumulative_services bigint;v_already_refunded bigint;
 v_goods_taxable bigint;v_services_taxable bigint;v_fbr_tax bigint;v_pra_tax bigint;v_charge bigint;
 v_refund_id uuid;v_move uuid;v_after bigint;v_key uuid;
begin
 if v_user is null or not public.has_permission(p_organization_id,'sales.refund') or not private.can_access_branch(p_organization_id,p_branch_id) then raise exception 'Refund access denied' using errcode='42501'; end if;
 if p_idempotency_key is null or p_method is null or p_restock is null or p_reason is null or length(btrim(p_reason)) not between 3 and 240 or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 100 then raise exception 'Invalid refund' using errcode='22023'; end if;
 if exists(select 1 from jsonb_array_elements(p_items) x group by x->>'saleItemId' having count(*)>1) then raise exception 'Duplicate refund item' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_organization_id::text||v_user::text||p_idempotency_key::text,0));
 select * into v_refund from public.refunds where organization_id=p_organization_id and processed_by=v_user and idempotency_key=p_idempotency_key;
 if found then return jsonb_build_object('refund_id',v_refund.id,'amount_minor',v_refund.amount_minor); end if;
 select * into v_sale from public.sales where id=p_sale_id and organization_id=p_organization_id and branch_id=p_branch_id for update;
 if not found or v_sale.status<>'completed' then raise exception 'Sale unavailable for refund' using errcode='22023'; end if;
 for v_item in select value from jsonb_array_elements(p_items) order by value->>'saleItemId' loop
   if (v_item->>'quantity') !~ '^[1-9][0-9]{0,3}$' or (v_item->>'saleItemId') !~* '^[0-9a-f-]{36}$' then raise exception 'Invalid refund item' using errcode='22023'; end if;
   v_qty:=(v_item->>'quantity')::bigint;
   select * into v_sale_item from public.sale_items where id=(v_item->>'saleItemId')::uuid and organization_id=p_organization_id and branch_id=p_branch_id and sale_id=p_sale_id for update;
   if not found then raise exception 'Item is not part of this sale' using errcode='22023'; end if;
   select coalesce(sum(ri.quantity),0) into v_already from public.refund_items ri join public.refunds r on r.id=ri.refund_id where ri.sale_item_id=v_sale_item.id and r.sale_id=p_sale_id;
   if v_already+v_qty>v_sale_item.quantity then raise exception 'Return quantity exceeds quantity sold' using errcode='22023'; end if;
   v_subtotal:=v_subtotal+v_sale_item.unit_price_minor*v_qty;
   if v_sale_item.tax_classification='goods' then v_goods:=v_goods+v_sale_item.unit_price_minor*v_qty;
   elsif v_sale_item.tax_classification='service' then v_services:=v_services+v_sale_item.unit_price_minor*v_qty; end if;
 end loop;
 select coalesce(sum(ri.amount_minor),0),
   coalesce(sum(ri.amount_minor) filter(where si.tax_classification='goods'),0),
   coalesce(sum(ri.amount_minor) filter(where si.tax_classification='service'),0)
 into v_cumulative_subtotal,v_cumulative_goods,v_cumulative_services
 from public.refund_items ri join public.refunds r on r.id=ri.refund_id
 join public.sale_items si on si.id=ri.sale_item_id
 where r.sale_id=p_sale_id and r.organization_id=p_organization_id and r.branch_id=p_branch_id;
 v_cumulative_subtotal:=v_cumulative_subtotal+v_subtotal;
 v_cumulative_goods:=v_cumulative_goods+v_goods;
 v_cumulative_services:=v_cumulative_services+v_services;
 select a.goods_taxable,a.services_taxable into v_goods_taxable,v_services_taxable
 from private.allocate_invoice_tax_bases(v_cumulative_goods,v_cumulative_services,
   v_cumulative_subtotal-v_cumulative_goods-v_cumulative_services,
   case when v_sale.subtotal_minor=0 then 0 else floor(v_cumulative_subtotal::numeric*v_sale.discount_minor/v_sale.subtotal_minor+0.5)::bigint end) a;
 v_fbr_tax:=floor((v_goods_taxable::numeric*v_sale.tax_basis_points+5000)/10000);
 v_pra_tax:=floor((v_services_taxable::numeric*v_sale.pra_tax_basis_points+5000)/10000);
 if not exists(
   select 1 from public.sale_items si where si.sale_id=p_sale_id and si.organization_id=p_organization_id
   and si.quantity>coalesce((select sum(ri.quantity) from public.refund_items ri join public.refunds r on r.id=ri.refund_id where ri.sale_item_id=si.id),0)
     +coalesce((select (x->>'quantity')::bigint from jsonb_array_elements(p_items) x where x->>'saleItemId'=si.id::text),0)
 ) then v_charge:=v_sale.invoice_charge_minor; else v_charge:=0; end if;
 select coalesce(sum(amount_minor),0) into v_already_refunded from public.refunds where sale_id=p_sale_id and organization_id=p_organization_id and branch_id=p_branch_id;
 v_amount:=v_cumulative_subtotal
   -case when v_sale.subtotal_minor=0 then 0 else floor(v_cumulative_subtotal::numeric*v_sale.discount_minor/v_sale.subtotal_minor+0.5) end
   +v_fbr_tax+v_pra_tax+v_charge-v_already_refunded;
 if v_amount<0 or v_amount>v_sale.total_minor-v_already_refunded then raise exception 'Refund exceeds remaining paid amount' using errcode='22023'; end if;
 insert into public.refunds(organization_id,branch_id,sale_id,processed_by,idempotency_key,method,amount_minor,reason,restock)
 values(p_organization_id,p_branch_id,p_sale_id,v_user,p_idempotency_key,p_method,v_amount,btrim(p_reason),p_restock) returning id into v_refund_id;
 for v_item in select value from jsonb_array_elements(p_items) order by value->>'saleItemId' loop
   v_qty:=(v_item->>'quantity')::bigint;
   select * into v_sale_item from public.sale_items where id=(v_item->>'saleItemId')::uuid and sale_id=p_sale_id and organization_id=p_organization_id;
   v_key:=gen_random_uuid();
   insert into public.refund_items(organization_id,branch_id,refund_id,sale_item_id,quantity,amount_minor)
   values(p_organization_id,p_branch_id,v_refund_id,v_sale_item.id,v_qty,v_sale_item.unit_price_minor*v_qty);
   if p_restock then
     insert into public.inventory(organization_id,branch_id,product_id) values(p_organization_id,p_branch_id,v_sale_item.product_id) on conflict(branch_id,product_id) do nothing;
     update public.inventory set quantity=quantity+v_qty where organization_id=p_organization_id and branch_id=p_branch_id and product_id=v_sale_item.product_id returning quantity into v_after;
     insert into public.inventory_movements(organization_id,branch_id,product_id,actor_id,request_key,quantity_delta,quantity_after,reason)
     values(p_organization_id,p_branch_id,v_sale_item.product_id,v_user,v_key,v_qty,v_after,'Refund invoice '||v_sale.invoice_number) returning id into v_move;
     insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,v_user,'inventory.returned',v_move);
   end if;
 end loop;
 insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,v_user,'sale.refunded',v_refund_id);
 return jsonb_build_object('refund_id',v_refund_id,'amount_minor',v_amount);
end $$;
commit;

