-- Disposable new test database only; apply all migrations first.
-- Rollback-only integration regression for cumulative invoice rounding.
begin;
insert into auth.users(id,email) values
 ('40000000-0000-0000-0000-000000000001','refund-rounding@example.invalid');
set local role authenticated;
select set_config('request.jwt.claim.sub','40000000-0000-0000-0000-000000000001',true);

do $$
declare
 v_org uuid;v_branch uuid;v_product uuid;v_category uuid;v_sale jsonb;
 v_sale_id uuid;v_sale_item_id uuid;v_result jsonb;v_amounts bigint[]:='{}';
begin
 v_org:=public.create_business('Refund Rounding','Main');
 select id into v_branch from public.branches where organization_id=v_org;
 v_category:=public.create_category(v_org,'Test');
 v_product:=public.save_product(v_org,null,'One minor unit','REFUND-1',null,v_category,'goods',1,0);
 perform public.adjust_stock(v_org,v_branch,v_product,3,'Refund test stock','41000000-0000-0000-0000-000000000001');
 v_sale:=public.complete_sale(v_org,v_branch,'42000000-0000-0000-0000-000000000001','cash',102,1,
   jsonb_build_array(jsonb_build_object('productId',v_product,'quantity',3)));
 v_sale_id:=(v_sale->>'sale_id')::uuid;
 select id into v_sale_item_id from public.sale_items where sale_id=v_sale_id;
 if (v_sale->>'total_minor')::bigint<>102 then raise exception 'Unexpected fixture invoice total: %',v_sale;end if;

 v_result:=public.process_refund(v_org,v_branch,v_sale_id,'43000000-0000-0000-0000-000000000001','cash','First unit',true,
   jsonb_build_array(jsonb_build_object('saleItemId',v_sale_item_id,'quantity',1)));
 v_amounts:=array_append(v_amounts,(v_result->>'amount_minor')::bigint);
 v_result:=public.process_refund(v_org,v_branch,v_sale_id,'43000000-0000-0000-0000-000000000002','cash','Second unit',true,
   jsonb_build_array(jsonb_build_object('saleItemId',v_sale_item_id,'quantity',1)));
 v_amounts:=array_append(v_amounts,(v_result->>'amount_minor')::bigint);
 v_result:=public.process_refund(v_org,v_branch,v_sale_id,'43000000-0000-0000-0000-000000000003','cash','Final unit',true,
   jsonb_build_array(jsonb_build_object('saleItemId',v_sale_item_id,'quantity',1)));
 v_amounts:=array_append(v_amounts,(v_result->>'amount_minor')::bigint);
 if v_amounts<>array[1,0,101]::bigint[] then raise exception 'Unexpected incremental refund amounts: %',v_amounts;end if;
 if (select sum(amount_minor) from public.refunds where sale_id=v_sale_id)<>102 then raise exception 'Refund total does not equal invoice total';end if;
 if (select quantity from public.inventory where product_id=v_product and branch_id=v_branch)<>3 then raise exception 'Returned stock was not restored';end if;
end $$;
rollback;
