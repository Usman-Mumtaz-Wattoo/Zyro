begin;

-- One database permission map; keep in sync with src/lib/permissions/index.ts.
-- Invoker privilege is sufficient: the role helper checks the caller identity.
create function public.has_permission(p_organization_id uuid,p_permission text)
returns boolean language sql stable security invoker set search_path='' as $$
  select coalesce(case public.current_org_role(p_organization_id)
    when 'OWNER' then p_permission=any(array['pos.sell','sales.read','sales.refund','catalog.write','inventory.write','reports.read','staff.write','settings.write'])
    when 'MANAGER' then p_permission=any(array['pos.sell','sales.read','sales.refund','catalog.write','inventory.write','reports.read'])
    when 'CASHIER' then p_permission=any(array['pos.sell','sales.read'])
    when 'INVENTORY_MANAGER' then p_permission=any(array['catalog.write','inventory.write'])
    when 'ACCOUNTANT' then p_permission=any(array['sales.read','reports.read'])
    else false end,false);
$$;

create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  branch_id uuid not null,
  product_id uuid not null,
  actor_id uuid not null references auth.users(id),
  request_key uuid not null,
  quantity_delta bigint not null check (quantity_delta<>0 and quantity_delta between -1000000000 and 1000000000),
  quantity_after bigint not null check (quantity_after between 0 and 1000000000),
  reason text not null check (length(btrim(reason)) between 3 and 240),
  created_at timestamptz not null default now(),
  unique (organization_id,request_key),
  foreign key (organization_id,branch_id) references public.branches(organization_id,id),
  foreign key (organization_id,product_id) references public.products(organization_id,id)
);
create index movements_branch_date on public.inventory_movements(organization_id,branch_id,created_at desc,id);
alter table public.inventory_movements enable row level security;
create policy movements_read on public.inventory_movements for select to authenticated using (
  public.can_access_branch(organization_id,branch_id)
  and (public.has_permission(organization_id,'inventory.write') or public.has_permission(organization_id,'reports.read'))
);
revoke all on public.inventory_movements from anon,authenticated;
grant select on public.inventory_movements to authenticated;

-- Definer mutations keep ordinary clients from changing only part of a workflow.
-- Every entry point verifies membership; inventory additionally verifies branch.
create function public.create_category(p_organization_id uuid,p_name text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
  if not public.has_permission(p_organization_id,'catalog.write') then
    raise exception 'Catalog access required' using errcode='42501';
  end if;
  insert into public.categories(organization_id,name) values(p_organization_id,btrim(p_name))
    returning id into v_id;
  insert into public.audit_logs(organization_id,actor_id,action,entity_id)
    values(p_organization_id,auth.uid(),'category.created',v_id);
  return v_id;
end;
$$;

create function public.save_product(
  p_organization_id uuid,p_product_id uuid,p_name text,p_sku text,p_barcode text,
  p_category_id uuid,p_price_minor bigint,p_cost_minor bigint
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
  if not public.has_permission(p_organization_id,'catalog.write') then
    raise exception 'Catalog access required' using errcode='42501';
  end if;
  if p_product_id is null then
    insert into public.products(organization_id,name,sku,barcode,category_id,selling_price_minor)
      values(p_organization_id,btrim(p_name),upper(btrim(p_sku)),nullif(btrim(p_barcode),''),p_category_id,p_price_minor)
      returning id into v_id;
  else
    update public.products set name=btrim(p_name),sku=upper(btrim(p_sku)),
      barcode=nullif(btrim(p_barcode),''),category_id=p_category_id,selling_price_minor=p_price_minor
      where id=p_product_id and organization_id=p_organization_id and active returning id into v_id;
    if v_id is null then raise exception 'Active product not found' using errcode='22023'; end if;
  end if;
  insert into public.product_costs(organization_id,product_id,cost_price_minor)
    values(p_organization_id,v_id,p_cost_minor)
    on conflict(organization_id,product_id) do update set cost_price_minor=excluded.cost_price_minor;
  insert into public.audit_logs(organization_id,actor_id,action,entity_id)
    values(p_organization_id,auth.uid(),case when p_product_id is null then 'product.created' else 'product.updated' end,v_id);
  return v_id;
end;
$$;

create function public.set_product_active(p_organization_id uuid,p_product_id uuid,p_active boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.has_permission(p_organization_id,'catalog.write') then
    raise exception 'Catalog access required' using errcode='42501';
  end if;
  update public.products set active=p_active where organization_id=p_organization_id and id=p_product_id;
  if not found then raise exception 'Product not found' using errcode='22023'; end if;
  insert into public.audit_logs(organization_id,actor_id,action,entity_id)
    values(p_organization_id,auth.uid(),case when p_active then 'product.restored' else 'product.archived' end,p_product_id);
end;
$$;

create function public.adjust_stock(
  p_organization_id uuid,p_branch_id uuid,p_product_id uuid,p_delta bigint,p_reason text,p_request_key uuid
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_previous public.inventory_movements; v_quantity bigint; v_movement uuid;
begin
  if not public.has_permission(p_organization_id,'inventory.write')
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

revoke all on function public.has_permission(uuid,text),public.create_category(uuid,text),
  public.save_product(uuid,uuid,text,text,text,uuid,bigint,bigint),public.set_product_active(uuid,uuid,boolean),
  public.adjust_stock(uuid,uuid,uuid,bigint,text,uuid) from public,anon;
grant execute on function public.has_permission(uuid,text),public.create_category(uuid,text),
  public.save_product(uuid,uuid,text,text,text,uuid,bigint,bigint),public.set_product_active(uuid,uuid,boolean),
  public.adjust_stock(uuid,uuid,uuid,bigint,text,uuid) to authenticated;
commit;


