begin;
create type public.purchase_status as enum ('draft','received','cancelled');
create table public.suppliers(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 name text not null check(length(btrim(name)) between 2 and 160),phone text,email text,address text,
 active boolean not null default true,created_at timestamptz not null default now(),unique(organization_id,id));
create index suppliers_org_name on public.suppliers(organization_id,name) where active;
create table public.purchase_orders(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,branch_id uuid not null,supplier_id uuid not null,
 created_by uuid not null references auth.users(id),status public.purchase_status not null default 'draft',
 total_minor bigint not null check(total_minor between 0 and 999999999999),invoice_reference text,
 idempotency_key uuid not null,created_at timestamptz not null default now(),received_at timestamptz,
 unique(organization_id,branch_id,id),unique(organization_id,created_by,idempotency_key),
 foreign key(organization_id,branch_id) references public.branches(organization_id,id),
 foreign key(organization_id,supplier_id) references public.suppliers(organization_id,id));
create table public.purchase_order_items(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,branch_id uuid not null,purchase_order_id uuid not null,
 product_id uuid not null,product_name text not null,quantity bigint not null check(quantity between 1 and 1000000),
 unit_cost_minor bigint not null check(unit_cost_minor between 0 and 999999999999),
 line_total_minor bigint not null check(line_total_minor between 0 and 999999999999),
 unique(organization_id,branch_id,id),
 foreign key(organization_id,branch_id,purchase_order_id) references public.purchase_orders(organization_id,branch_id,id),
 foreign key(organization_id,product_id) references public.products(organization_id,id));
create index purchase_orders_history on public.purchase_orders(organization_id,branch_id,created_at desc,id);
alter table public.suppliers enable row level security;alter table public.purchase_orders enable row level security;alter table public.purchase_order_items enable row level security;
create policy suppliers_read on public.suppliers for select to authenticated using(public.has_permission(organization_id,'inventory.write'));
create policy purchase_orders_read on public.purchase_orders for select to authenticated using(public.can_access_branch(organization_id,branch_id) and public.has_permission(organization_id,'inventory.write'));
create policy purchase_items_read on public.purchase_order_items for select to authenticated using(public.can_access_branch(organization_id,branch_id) and public.has_permission(organization_id,'inventory.write'));
revoke all on public.suppliers,public.purchase_orders,public.purchase_order_items from anon,authenticated;
grant select on public.suppliers,public.purchase_orders,public.purchase_order_items to authenticated;

create function public.save_supplier(p_organization_id uuid,p_name text,p_phone text,p_email text,p_address text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;begin
 if auth.uid() is null or not public.has_permission(p_organization_id,'inventory.write') then raise exception 'Supplier access denied' using errcode='42501';end if;
 if p_name is null or length(btrim(p_name)) not between 2 and 160 then raise exception 'Invalid supplier' using errcode='22023';end if;
 insert into public.suppliers(organization_id,name,phone,email,address) values(p_organization_id,btrim(p_name),nullif(btrim(p_phone),''),nullif(lower(btrim(p_email)),''),nullif(btrim(p_address),'')) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,auth.uid(),'supplier.created',v_id);return v_id;
end $$;

create function public.create_purchase_order(p_organization_id uuid,p_branch_id uuid,p_supplier_id uuid,p_request_key uuid,p_reference text,p_items jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid();v_existing public.purchase_orders;v_item jsonb;v_product public.products;v_qty bigint;v_cost bigint;v_line bigint;v_total bigint:=0;v_id uuid;
begin
 if v_user is null or not public.has_permission(p_organization_id,'inventory.write') or not public.can_access_branch(p_organization_id,p_branch_id) then raise exception 'Purchasing access denied' using errcode='42501';end if;
 if p_request_key is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 100 then raise exception 'Invalid purchase order' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_organization_id::text||v_user::text||p_request_key::text,0));
 select * into v_existing from public.purchase_orders where organization_id=p_organization_id and created_by=v_user and idempotency_key=p_request_key;
 if found then return v_existing.id;end if;
 perform 1 from public.branches where organization_id=p_organization_id and id=p_branch_id and active for share;
 if not found then raise exception 'Branch unavailable' using errcode='22023';end if;
 perform 1 from public.suppliers where organization_id=p_organization_id and id=p_supplier_id and active;
 if not found then raise exception 'Supplier unavailable' using errcode='22023';end if;
 for v_item in select value from jsonb_array_elements(p_items) order by value->>'productId' loop
  if (v_item->>'quantity') !~ '^[1-9][0-9]{0,6}$' or (v_item->>'productId') !~* '^[0-9a-f-]{36}$' or (v_item->>'unitCostMinor') !~ '^[0-9]{1,12}$' then raise exception 'Invalid purchase item' using errcode='22023';end if;
  v_qty:=(v_item->>'quantity')::bigint;v_cost:=(v_item->>'unitCostMinor')::bigint;
  select * into v_product from public.products where id=(v_item->>'productId')::uuid and organization_id=p_organization_id and active;
  if not found then raise exception 'Product unavailable' using errcode='22023';end if;
  v_line:=v_qty*v_cost;v_total:=v_total+v_line;if v_total>999999999999 then raise exception 'Purchase total too large' using errcode='22023';end if;
 end loop;
 insert into public.purchase_orders(organization_id,branch_id,supplier_id,created_by,idempotency_key,total_minor,invoice_reference) values(p_organization_id,p_branch_id,p_supplier_id,v_user,p_request_key,v_total,nullif(btrim(p_reference),'')) returning id into v_id;
 for v_item in select value from jsonb_array_elements(p_items) order by value->>'productId' loop
  v_qty:=(v_item->>'quantity')::bigint;v_cost:=(v_item->>'unitCostMinor')::bigint;
  select * into v_product from public.products where id=(v_item->>'productId')::uuid and organization_id=p_organization_id;
  v_line:=v_qty*v_cost;
  insert into public.purchase_order_items(organization_id,branch_id,purchase_order_id,product_id,product_name,quantity,unit_cost_minor,line_total_minor) values(p_organization_id,p_branch_id,v_id,v_product.id,v_product.name,v_qty,v_cost,v_line);
 end loop;
 insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,v_user,'purchase.created',v_id);return v_id;
end $$;

create function public.receive_purchase_order(p_organization_id uuid,p_branch_id uuid,p_purchase_order_id uuid,p_request_key uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid();v_po public.purchase_orders;v_item public.purchase_order_items;v_after bigint;v_move uuid;
begin
 if v_user is null or not public.has_permission(p_organization_id,'inventory.write') or not public.can_access_branch(p_organization_id,p_branch_id) then raise exception 'Receiving access denied' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_organization_id::text||p_request_key::text,0));
 select * into v_po from public.purchase_orders where id=p_purchase_order_id and organization_id=p_organization_id and branch_id=p_branch_id for update;
 if not found then raise exception 'Purchase order unavailable' using errcode='22023';end if;
 if v_po.status='received' then return;end if;
 if v_po.status<>'draft' then raise exception 'Purchase order is not receivable' using errcode='22023';end if;
 for v_item in select * from public.purchase_order_items where purchase_order_id=v_po.id order by product_id for update loop
  insert into public.inventory(organization_id,branch_id,product_id) values(p_organization_id,p_branch_id,v_item.product_id) on conflict(branch_id,product_id) do nothing;
  update public.inventory set quantity=quantity+v_item.quantity where organization_id=p_organization_id and branch_id=p_branch_id and product_id=v_item.product_id returning quantity into v_after;
  insert into public.inventory_movements(organization_id,branch_id,product_id,actor_id,request_key,quantity_delta,quantity_after,reason) values(p_organization_id,p_branch_id,v_item.product_id,v_user,gen_random_uuid(),v_item.quantity,v_after,'Purchase received '||v_po.id) returning id into v_move;
  insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,v_user,'inventory.received',v_move);
 end loop;
 update public.purchase_orders set status='received',received_at=now() where id=v_po.id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,v_user,'purchase.received',v_po.id);
end $$;
revoke all on function public.save_supplier(uuid,text,text,text,text),public.create_purchase_order(uuid,uuid,uuid,uuid,text,jsonb),public.receive_purchase_order(uuid,uuid,uuid,uuid) from public,anon;
grant execute on function public.save_supplier(uuid,text,text,text,text),public.create_purchase_order(uuid,uuid,uuid,uuid,text,jsonb),public.receive_purchase_order(uuid,uuid,uuid,uuid) to authenticated;
commit;


