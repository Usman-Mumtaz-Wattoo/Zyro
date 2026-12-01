-- Rollback-only tax configuration and checkout test. Run against a disposable
-- database after all migrations, never against the business workspace.
begin;
insert into auth.users(id,email) values
 ('50000000-0000-0000-0000-000000000001','tax-owner-a@example.invalid'),
 ('50000000-0000-0000-0000-000000000002','tax-owner-b@example.invalid'),
 ('50000000-0000-0000-0000-000000000003','tax-manager-a@example.invalid'),
 ('50000000-0000-0000-0000-000000000004','tax-cashier-a@example.invalid');

set local role authenticated;
select set_config('request.jwt.claim.sub','50000000-0000-0000-0000-000000000001',true);
do $$
declare
 v_org uuid;v_branch uuid;v_goods uuid;v_service uuid;v_exempt uuid;v_sale jsonb;v_sale_id uuid;
 v_sale_ids uuid[]:='{}';v_item_id uuid;v_refund jsonb;v_total bigint;v_refund_total bigint;
 v_goods_item uuid;v_service_item uuid;v_exempt_item uuid;
 v_summary record;
begin
 v_org:=public.create_business('Tax tenant A','Tax branch A');
 select id into v_branch from public.branches where organization_id=v_org;
 v_goods:=public.save_product(v_org,null,'Taxable goods','TAX-G',null,null,'goods',10000,0);
 v_service:=public.save_product(v_org,null,'Taxable service','TAX-S',null,null,'service',5000,0);
 v_exempt:=public.save_product(v_org,null,'Exempt item','TAX-E',null,null,'exempt',2500,0);
 perform public.adjust_stock(v_org,v_branch,v_goods,10,'Tax test stock','51000000-0000-0000-0000-000000000001');
 perform public.adjust_stock(v_org,v_branch,v_service,10,'Tax test stock','51000000-0000-0000-0000-000000000002');
 perform public.adjust_stock(v_org,v_branch,v_exempt,10,'Tax test stock','51000000-0000-0000-0000-000000000003');
 perform set_config('test.tax_org_a',v_org::text,true);
 perform set_config('test.tax_branch_a',v_branch::text,true);

 perform public.save_tax_authority_configuration(v_org,'FBR',false,'sandbox','NTN-A','POS-A',v_branch,'',null,false,1600,800,0,0);
 perform public.save_tax_authority_configuration(v_org,'PRA',false,'sandbox','PRA-A','POS-A',v_branch,'',null,false,0,0,1000,100);
 v_sale:=public.complete_sale(v_org,v_branch,'52000000-0000-0000-0000-000000000001','cash',17500,0,
   jsonb_build_array(jsonb_build_object('productId',v_goods,'quantity',1),jsonb_build_object('productId',v_service,'quantity',1),jsonb_build_object('productId',v_exempt,'quantity',1)));
 if (v_sale->>'total_minor')::bigint<>17500 or (v_sale->>'tax_minor')::bigint<>0 then raise exception 'Both-disabled checkout applied tax: %',v_sale;end if;
 v_sale_ids:=array_append(v_sale_ids,(v_sale->>'sale_id')::uuid);

 perform public.save_tax_authority_configuration(v_org,'PRA',true,'sandbox','PRA-A','POS-A',v_branch,'',null,false,0,0,1000,100);
 v_sale:=public.complete_sale(v_org,v_branch,'52000000-0000-0000-0000-000000000002','cash',18100,0,
   jsonb_build_array(jsonb_build_object('productId',v_goods,'quantity',1),jsonb_build_object('productId',v_service,'quantity',1),jsonb_build_object('productId',v_exempt,'quantity',1)));
 if (v_sale->>'total_minor')::bigint<>18100 or (v_sale->>'pra_tax_minor')::bigint<>500 or (v_sale->>'fbr_tax_minor')::bigint<>0 then raise exception 'PRA-only checkout mismatch: %',v_sale;end if;
 v_sale_ids:=array_append(v_sale_ids,(v_sale->>'sale_id')::uuid);

 perform public.save_tax_authority_configuration(v_org,'PRA',false,'sandbox','PRA-A','POS-A',v_branch,'',null,false,0,0,1000,100);
 perform public.save_tax_authority_configuration(v_org,'FBR',true,'sandbox','NTN-A','POS-A',v_branch,'',null,false,1600,800,0,0);
 v_sale:=public.complete_sale(v_org,v_branch,'52000000-0000-0000-0000-000000000003','cash',19100,0,
   jsonb_build_array(jsonb_build_object('productId',v_goods,'quantity',1),jsonb_build_object('productId',v_service,'quantity',1),jsonb_build_object('productId',v_exempt,'quantity',1)));
 if (v_sale->>'total_minor')::bigint<>19100 or (v_sale->>'fbr_tax_minor')::bigint<>1600 or (v_sale->>'pra_tax_minor')::bigint<>0 then raise exception 'FBR-only checkout mismatch: %',v_sale;end if;
 v_sale_ids:=array_append(v_sale_ids,(v_sale->>'sale_id')::uuid);

 perform public.save_tax_authority_configuration(v_org,'PRA',true,'sandbox','PRA-A','POS-A',v_branch,'',null,false,0,0,1000,100);
 v_sale:=public.complete_sale(v_org,v_branch,'52000000-0000-0000-0000-000000000004','cash',19700,0,
   jsonb_build_array(jsonb_build_object('productId',v_goods,'quantity',1),jsonb_build_object('productId',v_service,'quantity',1),jsonb_build_object('productId',v_exempt,'quantity',1)));
 v_sale_id:=(v_sale->>'sale_id')::uuid;v_total:=(v_sale->>'total_minor')::bigint;
 if v_total<>19700 or (v_sale->>'fbr_tax_minor')::bigint<>1600 or (v_sale->>'pra_tax_minor')::bigint<>500 then raise exception 'Both-enabled checkout mismatch: %',v_sale;end if;
 select * into v_summary from public.get_tax_dashboard_summary(v_org,now()-interval '1 day',now()+interval '1 day');
 if v_summary.completed_sales<>4 or v_summary.fbr_tax_minor<>3200 or v_summary.pra_tax_minor<>1000 or v_summary.pra_invoice_charge_minor<>200 then
   raise exception 'Dashboard tax summary did not match immutable sale snapshots: %',row_to_json(v_summary);
 end if;
 select id into v_goods_item from public.sale_items where sale_id=v_sale_id and tax_classification='goods';
 select id into v_service_item from public.sale_items where sale_id=v_sale_id and tax_classification='service';
 select id into v_exempt_item from public.sale_items where sale_id=v_sale_id and tax_classification='exempt';
 v_refund:=public.process_refund(v_org,v_branch,v_sale_id,'53000000-0000-0000-0000-000000000001','cash','Return goods',true,jsonb_build_array(jsonb_build_object('saleItemId',v_goods_item,'quantity',1)));
 v_refund:=public.process_refund(v_org,v_branch,v_sale_id,'53000000-0000-0000-0000-000000000002','cash','Return service',true,jsonb_build_array(jsonb_build_object('saleItemId',v_service_item,'quantity',1)));
 v_refund:=public.process_refund(v_org,v_branch,v_sale_id,'53000000-0000-0000-0000-000000000003','cash','Return exempt',true,jsonb_build_array(jsonb_build_object('saleItemId',v_exempt_item,'quantity',1)));
 select sum(amount_minor) into v_refund_total from public.refunds where sale_id=v_sale_id;
 if v_refund_total<>v_total then raise exception 'Incremental refund did not return the full tax-inclusive payment: % <> %',v_refund_total,v_total;end if;

 perform public.save_tax_authority_configuration(v_org,'FBR',false,'sandbox','NTN-A','POS-A',v_branch,'',null,false,1600,800,0,0);
 v_sale:=public.complete_sale(v_org,v_branch,'52000000-0000-0000-0000-000000000005','cash',18100,0,
   jsonb_build_array(jsonb_build_object('productId',v_goods,'quantity',1),jsonb_build_object('productId',v_service,'quantity',1),jsonb_build_object('productId',v_exempt,'quantity',1)));
 if (v_sale->>'fbr_tax_minor')::bigint<>0 or (v_sale->>'pra_tax_minor')::bigint<>500 then raise exception 'Disabling FBR affected PRA or failed to disable FBR';end if;
end $$;

reset role;
insert into public.organization_memberships(organization_id,user_id,role)
values(current_setting('test.tax_org_a')::uuid,'50000000-0000-0000-0000-000000000003','MANAGER'),
      (current_setting('test.tax_org_a')::uuid,'50000000-0000-0000-0000-000000000004','CASHIER');
set local role authenticated;
select set_config('request.jwt.claim.sub','50000000-0000-0000-0000-000000000003',true);
do $$
begin
 if not public.has_permission(current_setting('test.tax_org_a')::uuid,'tax.write') then raise exception 'Manager tax permission missing'; end if;
 if public.has_permission(current_setting('test.tax_org_a')::uuid,'settings.write') then raise exception 'Manager unexpectedly gained business settings permission'; end if;
 perform public.save_tax_authority_configuration(current_setting('test.tax_org_a')::uuid,'FBR',true,'sandbox','NTN-A','POS-A',null,'',null,false,1600,800,0,0);
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','50000000-0000-0000-0000-000000000004',true);
do $$
begin
 if public.has_permission(current_setting('test.tax_org_a')::uuid,'tax.write') then raise exception 'Cashier gained tax settings permission'; end if;
 begin
  perform public.save_tax_authority_configuration(current_setting('test.tax_org_a')::uuid,'FBR',false,'sandbox','','',null,'',null,false,0,0,0,0);
  raise exception 'Cashier changed tax settings';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub','50000000-0000-0000-0000-000000000002',true);
set local role authenticated;
do $$
declare v_org uuid;
begin
 v_org:=public.create_business('Tax tenant B','Tax branch B');
 if not (select fbr_enabled and pra_enabled and cash_basis_points=1600 and card_basis_points=800 and pra_basis_points=0 and invoice_charge_minor=100 from public.tax_configurations where organization_id=v_org) then
   raise exception 'Tenant B did not retain independent defaults';
 end if;
 if exists(select 1 from public.tax_authority_configurations where organization_id=v_org and registration_number<>'') then
   raise exception 'Tenant A credentials or registration details crossed tenant boundary';
 end if;
 if exists(select 1 from public.tax_authority_configurations where organization_id=current_setting('test.tax_org_a')::uuid) then
   raise exception 'Tenant A integration settings leaked to tenant B';
 end if;
end $$;
reset role;

rollback;
