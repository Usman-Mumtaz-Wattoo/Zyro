-- Disposable new test database only. Apply both migrations first.
-- This integration suite has NOT been executed in the current environment.
begin;
insert into auth.users(id,email) values
 ('20000000-0000-0000-0000-000000000001','catalog-owner-a@example.invalid'),
 ('20000000-0000-0000-0000-000000000002','catalog-owner-b@example.invalid'),
 ('20000000-0000-0000-0000-000000000003','catalog-cashier@example.invalid');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
do $$
declare v_org uuid; v_branch uuid; v_product uuid; v_category uuid; v_first uuid; v_retry uuid;
begin
  v_org:=public.create_business('Catalog A','Catalog Branch A');
  select id into v_branch from public.branches where organization_id=v_org;
  v_category:=public.create_category(v_org,'Drinks');
  v_product:=public.save_product(v_org,null,'Tea','tea-001','123456',v_category,'goods',10000,5000);
  perform set_config('test.org_a',v_org::text,true);
  perform set_config('test.branch_a',v_branch::text,true);
  perform set_config('test.product_a',v_product::text,true);
  perform set_config('test.category_a',v_category::text,true);
  v_first:=public.adjust_stock(v_org,v_branch,v_product,10,'Opening stock','21000000-0000-0000-0000-000000000001');
  v_retry:=public.adjust_stock(v_org,v_branch,v_product,10,'Opening stock','21000000-0000-0000-0000-000000000001');
  if v_first<>v_retry or (select quantity from public.inventory where product_id=v_product)<>10 then
    raise exception 'Adjustment retry was not idempotent';
  end if;
  if (select count(*) from public.inventory_movements where product_id=v_product)<>1 then
    raise exception 'Duplicate stock movement';
  end if;
  begin
    perform public.adjust_stock(v_org,v_branch,v_product,20,'Opening stock','21000000-0000-0000-0000-000000000001');
    raise exception 'Mismatched request-key reuse accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.adjust_stock(v_org,v_branch,v_product,-11,'Damaged stock','21000000-0000-0000-0000-000000000002');
    raise exception 'Negative stock accepted';
  exception when invalid_parameter_value then null; end;
  if (select quantity from public.inventory where product_id=v_product)<>10
    or (select count(*) from public.inventory_movements where product_id=v_product)<>1 then
    raise exception 'Failed adjustment did not roll back';
  end if;
  perform public.set_product_active(v_org,v_product,false);
  begin
    perform public.adjust_stock(v_org,v_branch,v_product,1,'Archived stock','21000000-0000-0000-0000-000000000003');
    raise exception 'Archived product accepted stock mutation';
  exception when invalid_parameter_value then null; end;
  perform public.set_product_active(v_org,v_product,true);
end $$;

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
do $$ declare v_org uuid;
begin
  v_org:=public.create_business('Catalog B','Catalog Branch B');
  if exists(select 1 from public.products) or exists(select 1 from public.inventory_movements) then
    raise exception 'Cross-tenant catalog or movement data leak';
  end if;
  begin
    perform public.save_product(current_setting('test.org_a')::uuid,null,'Attack','ATTACK',null,null,'goods',100,100);
    raise exception 'Cross-tenant product creation allowed';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_product(v_org,null,'Attack','ATTACK',null,current_setting('test.category_a')::uuid,'goods',100,100);
    raise exception 'Cross-tenant category reference allowed';
  exception when foreign_key_violation then null; end;
  begin
    perform public.adjust_stock(v_org,current_setting('test.branch_a')::uuid,current_setting('test.product_a')::uuid,1,'Attack stock','21000000-0000-0000-0000-000000000004');
    raise exception 'Cross-tenant branch mutation allowed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
insert into public.organization_memberships(organization_id,user_id,role)
values(current_setting('test.org_a')::uuid,'20000000-0000-0000-0000-000000000003','CASHIER');
insert into public.branch_memberships(organization_id,branch_id,user_id)
values(current_setting('test.org_a')::uuid,current_setting('test.branch_a')::uuid,'20000000-0000-0000-0000-000000000003');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
do $$ begin
  if exists(select 1 from public.product_costs) then raise exception 'Cashier cost-price leak'; end if;
  begin
    perform public.adjust_stock(current_setting('test.org_a')::uuid,current_setting('test.branch_a')::uuid,current_setting('test.product_a')::uuid,1,'Cashier attempt','21000000-0000-0000-0000-000000000005');
    raise exception 'Cashier stock mutation allowed';
  exception when insufficient_privilege then null; end;
  begin
    update public.inventory set quantity=999;
    raise exception 'Direct stock mutation allowed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
