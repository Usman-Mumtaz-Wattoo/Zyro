-- Stock transfer orders: draft -> in_transit -> partially_received -> received, or cancelled / closed_short.
-- The existing instant transfer_stock stays. All stock movement goes through adjust_stock (ledgered, idempotent, non-negative).
create table public.transfer_orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  source_branch_id uuid not null,
  destination_branch_id uuid not null,
  status text not null default 'draft' check (status in ('draft','in_transit','partially_received','received','cancelled','closed_short')),
  notes text check (notes is null or length(notes) <= 500),
  created_by uuid not null references auth.users(id),
  request_key uuid not null,
  created_at timestamptz not null default now(),
  dispatched_by uuid references auth.users(id), dispatched_at timestamptz,
  completed_at timestamptz, close_reason text check (close_reason is null or length(close_reason) <= 240),
  unique (organization_id, id),
  unique (organization_id, created_by, request_key),
  check (source_branch_id <> destination_branch_id),
  foreign key (organization_id, source_branch_id) references public.branches(organization_id, id),
  foreign key (organization_id, destination_branch_id) references public.branches(organization_id, id)
);
create table public.transfer_order_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  transfer_id uuid not null,
  product_id uuid not null,
  quantity bigint not null check (quantity between 1 and 1000000),
  received_qty bigint not null default 0 check (received_qty >= 0),
  unique (transfer_id, product_id),
  check (received_qty <= quantity),
  foreign key (organization_id, transfer_id) references public.transfer_orders(organization_id, id),
  foreign key (organization_id, product_id) references public.products(organization_id, id)
);
create table public.transfer_receipts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  transfer_id uuid not null,
  created_by uuid not null references auth.users(id),
  request_key uuid not null,
  created_at timestamptz not null default now(),
  unique (organization_id, created_by, request_key),
  foreign key (organization_id, transfer_id) references public.transfer_orders(organization_id, id)
);
create index transfer_orders_org_date on public.transfer_orders(organization_id, created_at desc);

alter table public.transfer_orders enable row level security;
alter table public.transfer_order_items enable row level security;
alter table public.transfer_receipts enable row level security;
revoke all on public.transfer_orders, public.transfer_order_items, public.transfer_receipts from anon, authenticated;
grant select on public.transfer_orders, public.transfer_order_items to authenticated;
create policy transfer_orders_read on public.transfer_orders for select to authenticated
  using (public.has_permission(organization_id, 'inventory.write') and (private.can_access_branch(organization_id, source_branch_id) or private.can_access_branch(organization_id, destination_branch_id)));
create policy transfer_items_read on public.transfer_order_items for select to authenticated
  using (exists (select 1 from public.transfer_orders t where t.organization_id = transfer_order_items.organization_id and t.id = transfer_order_items.transfer_id));

create function public.create_transfer_order(p_organization_id uuid, p_source uuid, p_destination uuid, p_items jsonb, p_notes text, p_request_key uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; l jsonb; v_pid uuid; v_qty bigint; v_n integer := 0;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'inventory.write') then raise exception 'Inventory access denied' using errcode = '42501'; end if;
  if not private.can_access_branch(p_organization_id, p_source) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  if p_source = p_destination or not exists (select 1 from public.branches where organization_id = p_organization_id and id = p_destination and active) then raise exception 'Choose a different, active destination branch' using errcode = '22023'; end if;
  if p_request_key is null then raise exception 'Missing request key' using errcode = '22023'; end if;
  select id into v_id from public.transfer_orders where organization_id = p_organization_id and created_by = auth.uid() and request_key = p_request_key;
  if found then return v_id; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 200 then raise exception 'Add between 1 and 200 products' using errcode = '22023'; end if;
  insert into public.transfer_orders(organization_id, source_branch_id, destination_branch_id, notes, created_by, request_key)
    values (p_organization_id, p_source, p_destination, nullif(btrim(p_notes), ''), auth.uid(), p_request_key) returning id into v_id;
  for l in select * from jsonb_array_elements(p_items) loop
    begin v_pid := (l->>'product_id')::uuid; v_qty := (l->>'quantity')::bigint;
    exception when others then raise exception 'Invalid product line' using errcode = '22023'; end;
    if v_qty is null or v_qty not between 1 and 1000000 then raise exception 'Quantities must be between 1 and 1,000,000' using errcode = '22023'; end if;
    if not exists (select 1 from public.products where organization_id = p_organization_id and id = v_pid and active) then raise exception 'Unknown or inactive product' using errcode = '22023'; end if;
    begin insert into public.transfer_order_items(organization_id, transfer_id, product_id, quantity) values (p_organization_id, v_id, v_pid, v_qty);
    exception when unique_violation then raise exception 'A product appears twice in this transfer' using errcode = '22023'; end;
    v_n := v_n + 1;
  end loop;
  perform private.log_audit(p_organization_id, p_source, 'transfer.created', 'transfer', v_id, null, null, jsonb_build_object('lines', v_n, 'destination', p_destination));
  return v_id;
end $$;

create function public.dispatch_transfer(p_organization_id uuid, p_transfer_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.transfer_orders; i record;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'inventory.write') then raise exception 'Inventory access denied' using errcode = '42501'; end if;
  select * into t from public.transfer_orders where id = p_transfer_id and organization_id = p_organization_id for update;
  if not found or not private.can_access_branch(p_organization_id, t.source_branch_id) then raise exception 'Transfer not found' using errcode = '22023'; end if;
  if t.status <> 'draft' then raise exception 'Only a draft transfer can be dispatched' using errcode = '22023'; end if;
  for i in select * from public.transfer_order_items where transfer_id = t.id order by product_id loop
    perform public.adjust_stock(p_organization_id, t.source_branch_id, i.product_id, -i.quantity, 'Transfer out', md5('xo' || t.id::text || i.product_id::text)::uuid);
  end loop;
  update public.transfer_orders set status = 'in_transit', dispatched_by = auth.uid(), dispatched_at = now() where id = t.id;
  perform private.log_audit(p_organization_id, t.source_branch_id, 'transfer.dispatched', 'transfer', t.id, null);
end $$;

create function public.receive_transfer(p_organization_id uuid, p_transfer_id uuid, p_lines jsonb, p_request_key uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare t public.transfer_orders; l jsonb; v_pid uuid; v_qty bigint; it public.transfer_order_items; v_left bigint; v_any boolean := false;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'inventory.write') then raise exception 'Inventory access denied' using errcode = '42501'; end if;
  select * into t from public.transfer_orders where id = p_transfer_id and organization_id = p_organization_id for update;
  if not found or not private.can_access_branch(p_organization_id, t.destination_branch_id) then raise exception 'Transfer not found' using errcode = '22023'; end if;
  if p_request_key is null then raise exception 'Missing request key' using errcode = '22023'; end if;
  if exists (select 1 from public.transfer_receipts where organization_id = p_organization_id and created_by = auth.uid() and request_key = p_request_key) then return t.status; end if;
  if t.status not in ('in_transit','partially_received') then raise exception 'This transfer is not waiting to be received' using errcode = '22023'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 200 then raise exception 'Enter quantities to receive' using errcode = '22023'; end if;
  insert into public.transfer_receipts(organization_id, transfer_id, created_by, request_key) values (p_organization_id, t.id, auth.uid(), p_request_key);
  for l in select * from jsonb_array_elements(p_lines) loop
    begin v_pid := (l->>'product_id')::uuid; v_qty := (l->>'quantity')::bigint;
    exception when others then raise exception 'Invalid receiving line' using errcode = '22023'; end;
    if v_qty is null or v_qty < 0 then raise exception 'Quantities cannot be negative' using errcode = '22023'; end if;
    if v_qty = 0 then continue; end if;
    select * into it from public.transfer_order_items where transfer_id = t.id and product_id = v_pid for update;
    if not found then raise exception 'Product is not part of this transfer' using errcode = '22023'; end if;
    if v_qty > it.quantity - it.received_qty then raise exception 'Cannot receive more than was sent' using errcode = '22023'; end if;
    perform public.adjust_stock(p_organization_id, t.destination_branch_id, v_pid, v_qty, 'Transfer in', md5('xi' || t.id::text || v_pid::text || (it.received_qty + v_qty)::text)::uuid);
    update public.transfer_order_items set received_qty = received_qty + v_qty where id = it.id;
    v_any := true;
  end loop;
  if not v_any then raise exception 'Enter at least one quantity to receive' using errcode = '22023'; end if;
  select coalesce(sum(quantity - received_qty), 0) into v_left from public.transfer_order_items where transfer_id = t.id;
  update public.transfer_orders set status = case when v_left = 0 then 'received' else 'partially_received' end, completed_at = case when v_left = 0 then now() end where id = t.id
    returning status into t.status;
  perform private.log_audit(p_organization_id, t.destination_branch_id, 'transfer.received', 'transfer', t.id, null, null, jsonb_build_object('status', t.status));
  return t.status;
end $$;

-- Cancel: a draft has no stock effect; an in-transit transfer with nothing received returns its stock to the source branch.
create function public.cancel_transfer(p_organization_id uuid, p_transfer_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.transfer_orders; i record;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'inventory.write') then raise exception 'Inventory access denied' using errcode = '42501'; end if;
  select * into t from public.transfer_orders where id = p_transfer_id and organization_id = p_organization_id for update;
  if not found or not private.can_access_branch(p_organization_id, t.source_branch_id) then raise exception 'Transfer not found' using errcode = '22023'; end if;
  if t.status not in ('draft','in_transit') then raise exception 'This transfer can no longer be cancelled' using errcode = '22023'; end if;
  if t.status = 'in_transit' then
    for i in select * from public.transfer_order_items where transfer_id = t.id order by product_id loop
      perform public.adjust_stock(p_organization_id, t.source_branch_id, i.product_id, i.quantity, 'Transfer cancelled', md5('xc' || t.id::text || i.product_id::text)::uuid);
    end loop;
  end if;
  update public.transfer_orders set status = 'cancelled', completed_at = now() where id = t.id;
  perform private.log_audit(p_organization_id, t.source_branch_id, 'transfer.cancelled', 'transfer', t.id, null);
end $$;

-- A partially received transfer whose remainder will never arrive is closed short; the shortage is recorded, not hidden.
create function public.close_transfer_short(p_organization_id uuid, p_transfer_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.transfer_orders; v_short bigint;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'inventory.write') then raise exception 'Inventory access denied' using errcode = '42501'; end if;
  select * into t from public.transfer_orders where id = p_transfer_id and organization_id = p_organization_id for update;
  if not found or not (private.can_access_branch(p_organization_id, t.destination_branch_id) or private.can_access_branch(p_organization_id, t.source_branch_id)) then raise exception 'Transfer not found' using errcode = '22023'; end if;
  if t.status <> 'partially_received' then raise exception 'Only a partially received transfer can be closed short' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 240 then raise exception 'Enter a reason of 3-240 characters' using errcode = '22023'; end if;
  select sum(quantity - received_qty) into v_short from public.transfer_order_items where transfer_id = t.id;
  update public.transfer_orders set status = 'closed_short', completed_at = now(), close_reason = btrim(p_reason) where id = t.id;
  perform private.log_audit(p_organization_id, t.destination_branch_id, 'transfer.closed_short', 'transfer', t.id, null, null, jsonb_build_object('short_units', v_short), jsonb_build_object('reason', btrim(p_reason)));
end $$;

create function public.transfer_orders_list(p_organization_id uuid, p_status text default null, p_limit integer default 26, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'inventory.write') then raise exception 'Inventory access denied' using errcode = '42501'; end if;
  if p_limit not between 1 and 101 or p_offset not between 0 and 1000000 then raise exception 'Invalid page' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x)) from (
    select t.id, t.status, t.notes, t.created_at, t.dispatched_at, t.completed_at, t.close_reason,
      t.source_branch_id, t.destination_branch_id, sb.name as source_name, db.name as destination_name,
      private.can_access_branch(t.organization_id, t.source_branch_id) as can_source, private.can_access_branch(t.organization_id, t.destination_branch_id) as can_destination,
      (select coalesce(jsonb_agg(jsonb_build_object('product_id', i.product_id, 'name', pr.name, 'sku', pr.sku, 'quantity', i.quantity, 'received_qty', i.received_qty) order by pr.name), '[]'::jsonb)
       from public.transfer_order_items i join public.products pr on pr.organization_id = i.organization_id and pr.id = i.product_id where i.transfer_id = t.id) as items
    from public.transfer_orders t
    join public.branches sb on sb.organization_id = t.organization_id and sb.id = t.source_branch_id
    join public.branches db on db.organization_id = t.organization_id and db.id = t.destination_branch_id
    where t.organization_id = p_organization_id and (private.can_access_branch(t.organization_id, t.source_branch_id) or private.can_access_branch(t.organization_id, t.destination_branch_id))
      and (p_status is null or t.status = p_status)
    order by t.created_at desc, t.id limit p_limit offset p_offset) x), '[]'::jsonb);
end $$;

revoke all on function public.create_transfer_order(uuid,uuid,uuid,jsonb,text,uuid), public.dispatch_transfer(uuid,uuid), public.receive_transfer(uuid,uuid,jsonb,uuid),
  public.cancel_transfer(uuid,uuid), public.close_transfer_short(uuid,uuid,text), public.transfer_orders_list(uuid,text,integer,integer) from public, anon;
grant execute on function public.create_transfer_order(uuid,uuid,uuid,jsonb,text,uuid), public.dispatch_transfer(uuid,uuid), public.receive_transfer(uuid,uuid,jsonb,uuid),
  public.cancel_transfer(uuid,uuid), public.close_transfer_short(uuid,uuid,text), public.transfer_orders_list(uuid,text,integer,integer) to authenticated;
