-- Purchasing: optional approval threshold, partial receiving, cancellation. Additive and backward compatible:
-- with no threshold configured, purchase orders behave exactly as before.
create table public.purchasing_settings (
  organization_id uuid primary key references public.organizations(id),
  approval_threshold_minor bigint check (approval_threshold_minor is null or approval_threshold_minor between 1 and 999999999999),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.purchasing_settings enable row level security;
revoke all on public.purchasing_settings from anon, authenticated;
grant select on public.purchasing_settings to authenticated;
create policy purchasing_settings_read on public.purchasing_settings for select to authenticated using (public.has_permission(organization_id, 'inventory.write'));

alter table public.purchase_orders
  add column if not exists approval_status text not null default 'not_required' check (approval_status in ('not_required','pending','approved','rejected')),
  add column if not exists approved_by uuid references auth.users(id),
  add column if not exists approved_at timestamptz,
  add column if not exists decision_note text check (decision_note is null or length(decision_note) <= 240),
  add column if not exists receiving_status text not null default 'none' check (receiving_status in ('none','partial','complete'));
alter table public.purchase_order_items add column if not exists received_qty bigint not null default 0 check (received_qty >= 0);
alter table public.purchase_order_items add constraint purchase_item_received_within_ordered check (received_qty <= quantity);

create table public.purchase_receipts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  purchase_order_id uuid not null,
  created_by uuid not null references auth.users(id),
  request_key uuid not null,
  created_at timestamptz not null default now(),
  unique (organization_id, created_by, request_key)
);
alter table public.purchase_receipts enable row level security;
revoke all on public.purchase_receipts from anon, authenticated;

-- New orders at or above the threshold start pending approval.
create function private.purchase_approval_gate() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_threshold bigint;
begin
  select approval_threshold_minor into v_threshold from public.purchasing_settings where organization_id = new.organization_id;
  if v_threshold is not null and new.total_minor >= v_threshold then new.approval_status := 'pending'; end if;
  return new;
end $$;
create trigger purchase_orders_approval_gate before insert on public.purchase_orders for each row execute function private.purchase_approval_gate();

create function public.save_purchasing_settings(p_organization_id uuid, p_threshold_minor bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'settings.write') then raise exception 'Only the business owner can change purchasing settings' using errcode = '42501'; end if;
  if p_threshold_minor is not null and p_threshold_minor not between 1 and 999999999999 then raise exception 'Enter a valid approval threshold' using errcode = '22023'; end if;
  insert into public.purchasing_settings(organization_id, approval_threshold_minor, updated_by) values (p_organization_id, p_threshold_minor, auth.uid())
    on conflict (organization_id) do update set approval_threshold_minor = excluded.approval_threshold_minor, updated_by = auth.uid(), updated_at = now();
  perform private.log_audit(p_organization_id, null, 'purchasing.settings_changed', 'purchasing', p_organization_id, null, null, jsonb_build_object('approval_threshold_minor', p_threshold_minor));
end $$;

create function public.decide_purchase_order(p_organization_id uuid, p_purchase_order_id uuid, p_approve boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare po public.purchase_orders;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'settings.write') then raise exception 'Only the business owner can approve purchase orders' using errcode = '42501'; end if;
  select * into po from public.purchase_orders where id = p_purchase_order_id and organization_id = p_organization_id for update;
  if not found then raise exception 'Purchase order unavailable' using errcode = '22023'; end if;
  if po.approval_status <> 'pending' or po.status <> 'draft' then raise exception 'This order is not waiting for approval' using errcode = '22023'; end if;
  if not p_approve and length(btrim(coalesce(p_note, ''))) not between 3 and 240 then raise exception 'Enter a reason of 3-240 characters when rejecting' using errcode = '22023'; end if;
  update public.purchase_orders set approval_status = case when p_approve then 'approved' else 'rejected' end, approved_by = auth.uid(), approved_at = now(),
    decision_note = nullif(btrim(p_note), ''), status = case when p_approve then status else 'cancelled' end where id = po.id;
  perform private.log_audit(p_organization_id, po.branch_id, case when p_approve then 'purchase.approved' else 'purchase.rejected' end, 'purchase_order', po.id, po.invoice_reference, null, jsonb_build_object('total_minor', po.total_minor), jsonb_build_object('note', nullif(btrim(p_note), '')));
end $$;

create function public.cancel_purchase_order(p_organization_id uuid, p_purchase_order_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare po public.purchase_orders;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'inventory.write') then raise exception 'Purchasing access denied' using errcode = '42501'; end if;
  select * into po from public.purchase_orders where id = p_purchase_order_id and organization_id = p_organization_id for update;
  if not found or not private.can_access_branch(p_organization_id, po.branch_id) then raise exception 'Purchase order unavailable' using errcode = '22023'; end if;
  if po.status <> 'draft' or po.receiving_status <> 'none' then raise exception 'Only an order with nothing received can be cancelled' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 240 then raise exception 'Enter a reason of 3-240 characters' using errcode = '22023'; end if;
  update public.purchase_orders set status = 'cancelled', decision_note = coalesce(decision_note, btrim(p_reason)) where id = po.id;
  perform private.log_audit(p_organization_id, po.branch_id, 'purchase.cancelled', 'purchase_order', po.id, po.invoice_reference, null, null, jsonb_build_object('reason', btrim(p_reason)));
end $$;

-- Full receive keeps its signature. It now respects approval and only receives what is still outstanding.
create or replace function public.receive_purchase_order(p_organization_id uuid,p_branch_id uuid,p_purchase_order_id uuid,p_request_key uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid();v_po public.purchase_orders;v_item public.purchase_order_items;v_after bigint;v_move uuid;v_remaining bigint;
begin
 if v_user is null or not public.has_permission(p_organization_id,'inventory.write') or not public.can_access_branch(p_organization_id,p_branch_id) then raise exception 'Receiving access denied' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_organization_id::text||p_request_key::text,0));
 select * into v_po from public.purchase_orders where id=p_purchase_order_id and organization_id=p_organization_id and branch_id=p_branch_id for update;
 if not found then raise exception 'Purchase order unavailable' using errcode='22023';end if;
 if v_po.status='received' then return;end if;
 if v_po.status<>'draft' then raise exception 'Purchase order is not receivable' using errcode='22023';end if;
 if v_po.approval_status in ('pending','rejected') then raise exception 'This purchase order needs owner approval before receiving' using errcode='22023';end if;
 for v_item in select * from public.purchase_order_items where purchase_order_id=v_po.id order by product_id for update loop
  v_remaining:=v_item.quantity-v_item.received_qty;
  if v_remaining<=0 then continue;end if;
  insert into public.inventory(organization_id,branch_id,product_id) values(p_organization_id,p_branch_id,v_item.product_id) on conflict(branch_id,product_id) do nothing;
  update public.inventory set quantity=quantity+v_remaining where organization_id=p_organization_id and branch_id=p_branch_id and product_id=v_item.product_id returning quantity into v_after;
  insert into public.inventory_movements(organization_id,branch_id,product_id,actor_id,request_key,quantity_delta,quantity_after,reason) values(p_organization_id,p_branch_id,v_item.product_id,v_user,gen_random_uuid(),v_remaining,v_after,'Purchase received '||v_po.id) returning id into v_move;
  update public.purchase_order_items set received_qty=quantity where id=v_item.id;
  insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,v_user,'inventory.received',v_move);
 end loop;
 update public.purchase_orders set status='received',received_at=now(),receiving_status='complete' where id=v_po.id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,v_user,'purchase.received',v_po.id);
end $$;

create function public.receive_purchase_partial(p_organization_id uuid, p_purchase_order_id uuid, p_lines jsonb, p_request_key uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare po public.purchase_orders; l jsonb; v_pid uuid; v_qty bigint; it public.purchase_order_items; v_left bigint; v_any boolean := false;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'inventory.write') then raise exception 'Receiving access denied' using errcode = '42501'; end if;
  select * into po from public.purchase_orders where id = p_purchase_order_id and organization_id = p_organization_id for update;
  if not found or not private.can_access_branch(p_organization_id, po.branch_id) then raise exception 'Purchase order unavailable' using errcode = '22023'; end if;
  if p_request_key is null then raise exception 'Missing request key' using errcode = '22023'; end if;
  if exists (select 1 from public.purchase_receipts where organization_id = p_organization_id and created_by = auth.uid() and request_key = p_request_key) then return po.receiving_status; end if;
  if po.status <> 'draft' then raise exception 'Purchase order is not receivable' using errcode = '22023'; end if;
  if po.approval_status in ('pending','rejected') then raise exception 'This purchase order needs owner approval before receiving' using errcode = '22023'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 100 then raise exception 'Enter quantities to receive' using errcode = '22023'; end if;
  insert into public.purchase_receipts(organization_id, purchase_order_id, created_by, request_key) values (p_organization_id, po.id, auth.uid(), p_request_key);
  for l in select * from jsonb_array_elements(p_lines) loop
    begin v_pid := (l->>'product_id')::uuid; v_qty := (l->>'quantity')::bigint;
    exception when others then raise exception 'Invalid receiving line' using errcode = '22023'; end;
    if v_qty is null or v_qty < 0 then raise exception 'Quantities cannot be negative' using errcode = '22023'; end if;
    if v_qty = 0 then continue; end if;
    select * into it from public.purchase_order_items where purchase_order_id = po.id and product_id = v_pid for update;
    if not found then raise exception 'Product is not part of this order' using errcode = '22023'; end if;
    if v_qty > it.quantity - it.received_qty then raise exception 'Cannot receive more than was ordered' using errcode = '22023'; end if;
    perform public.adjust_stock(p_organization_id, po.branch_id, v_pid, v_qty, 'Purchase received', md5('pr' || po.id::text || v_pid::text || (it.received_qty + v_qty)::text)::uuid);
    update public.purchase_order_items set received_qty = received_qty + v_qty where id = it.id;
    v_any := true;
  end loop;
  if not v_any then raise exception 'Enter at least one quantity to receive' using errcode = '22023'; end if;
  select coalesce(sum(quantity - received_qty), 0) into v_left from public.purchase_order_items where purchase_order_id = po.id;
  update public.purchase_orders set receiving_status = case when v_left = 0 then 'complete' else 'partial' end,
    status = case when v_left = 0 then 'received' else status end, received_at = case when v_left = 0 then now() else received_at end where id = po.id
    returning receiving_status into po.receiving_status;
  perform private.log_audit(p_organization_id, po.branch_id, 'purchase.receipt', 'purchase_order', po.id, po.invoice_reference, null, jsonb_build_object('receiving_status', po.receiving_status));
  return po.receiving_status;
end $$;

create function public.purchase_orders_overview(p_organization_id uuid, p_status text default null, p_limit integer default 26, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'inventory.write') then raise exception 'Purchasing access denied' using errcode = '42501'; end if;
  if p_limit not between 1 and 101 or p_offset not between 0 and 1000000 then raise exception 'Invalid page' using errcode = '22023'; end if;
  if p_status is not null and p_status not in ('awaiting_approval','open','received','cancelled') then raise exception 'Invalid status' using errcode = '22023'; end if;
  return jsonb_build_object(
    'approval_threshold_minor', (select approval_threshold_minor from public.purchasing_settings where organization_id = p_organization_id),
    'orders', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select po.id, po.status, po.approval_status, po.receiving_status, po.total_minor, po.invoice_reference, po.created_at, po.received_at, po.decision_note,
        s.name as supplier_name, b.name as branch_name,
        (select coalesce(jsonb_agg(jsonb_build_object('product_id', i.product_id, 'name', i.product_name, 'quantity', i.quantity, 'received_qty', i.received_qty, 'unit_cost_minor', i.unit_cost_minor) order by i.product_name), '[]'::jsonb)
         from public.purchase_order_items i where i.purchase_order_id = po.id) as items
      from public.purchase_orders po
      join public.suppliers s on s.organization_id = po.organization_id and s.id = po.supplier_id
      join public.branches b on b.organization_id = po.organization_id and b.id = po.branch_id
      where po.organization_id = p_organization_id and private.can_access_branch(po.organization_id, po.branch_id)
        and (p_status is null or (p_status = 'awaiting_approval' and po.approval_status = 'pending' and po.status = 'draft')
             or (p_status = 'open' and po.status = 'draft' and po.approval_status <> 'pending')
             or (p_status in ('received','cancelled') and po.status::text = p_status))
      order by po.created_at desc, po.id limit p_limit offset p_offset) x), '[]'::jsonb));
end $$;

revoke all on function private.purchase_approval_gate() from public, anon, authenticated;
revoke all on function public.save_purchasing_settings(uuid,bigint), public.decide_purchase_order(uuid,uuid,boolean,text), public.cancel_purchase_order(uuid,uuid,text),
  public.receive_purchase_partial(uuid,uuid,jsonb,uuid), public.purchase_orders_overview(uuid,text,integer,integer) from public, anon;
grant execute on function public.save_purchasing_settings(uuid,bigint), public.decide_purchase_order(uuid,uuid,boolean,text), public.cancel_purchase_order(uuid,uuid,text),
  public.receive_purchase_partial(uuid,uuid,jsonb,uuid), public.purchase_orders_overview(uuid,text,integer,integer) to authenticated;
