begin;
create table public.inventory_transfers(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,source_branch_id uuid not null,destination_branch_id uuid not null,
 product_id uuid not null,actor_id uuid not null references auth.users(id),request_key uuid not null,
 quantity bigint not null check(quantity between 1 and 1000000000),reason text not null check(length(btrim(reason)) between 3 and 240),created_at timestamptz not null default now(),
 check(source_branch_id<>destination_branch_id),unique(organization_id,request_key),
 foreign key(organization_id,source_branch_id) references public.branches(organization_id,id),
 foreign key(organization_id,destination_branch_id) references public.branches(organization_id,id),
 foreign key(organization_id,product_id) references public.products(organization_id,id));
create index transfers_org_date on public.inventory_transfers(organization_id,created_at desc);
alter table public.inventory_transfers enable row level security;
create policy transfers_read on public.inventory_transfers for select to authenticated using(public.can_access_branch(organization_id,source_branch_id) and public.can_access_branch(organization_id,destination_branch_id) and public.has_permission(organization_id,'inventory.write'));
revoke all on public.inventory_transfers from anon,authenticated;grant select on public.inventory_transfers to authenticated;
create function public.transfer_stock(p_organization_id uuid,p_source_branch_id uuid,p_destination_branch_id uuid,p_product_id uuid,p_quantity bigint,p_reason text,p_request_key uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid();v_previous public.inventory_transfers;v_source bigint;v_destination bigint;v_id uuid;v_move uuid;
begin
 if v_user is null or not public.has_permission(p_organization_id,'inventory.write') or not public.can_access_branch(p_organization_id,p_source_branch_id) or not public.can_access_branch(p_organization_id,p_destination_branch_id) then raise exception 'Transfer access denied' using errcode='42501';end if;
 if p_source_branch_id=p_destination_branch_id or p_quantity is null or p_quantity not between 1 and 1000000000 or p_reason is null or length(btrim(p_reason)) not between 3 and 240 or p_request_key is null then raise exception 'Invalid transfer' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_organization_id::text||p_request_key::text,0));
 select * into v_previous from public.inventory_transfers where organization_id=p_organization_id and request_key=p_request_key;
 if found then if v_previous.actor_id is distinct from v_user or v_previous.source_branch_id is distinct from p_source_branch_id or v_previous.destination_branch_id is distinct from p_destination_branch_id or v_previous.product_id is distinct from p_product_id or v_previous.quantity is distinct from p_quantity or v_previous.reason is distinct from btrim(p_reason) then raise exception 'Request key reused for another transfer' using errcode='22023';end if;return v_previous.id;end if;
 perform 1 from public.branches where organization_id=p_organization_id and id in(p_source_branch_id,p_destination_branch_id) and active order by id for share;
 if (select count(*) from public.branches where organization_id=p_organization_id and id in(p_source_branch_id,p_destination_branch_id) and active)<>2 then raise exception 'Branch unavailable' using errcode='22023';end if;
 perform 1 from public.products where organization_id=p_organization_id and id=p_product_id and active for share;
 if not found then raise exception 'Product unavailable' using errcode='22023';end if;
 insert into public.inventory(organization_id,branch_id,product_id) values(p_organization_id,p_source_branch_id,p_product_id),(p_organization_id,p_destination_branch_id,p_product_id) on conflict(branch_id,product_id) do nothing;
 perform 1 from public.inventory where organization_id=p_organization_id and product_id=p_product_id and branch_id in(p_source_branch_id,p_destination_branch_id) order by branch_id for update;
 select quantity into v_source from public.inventory where organization_id=p_organization_id and branch_id=p_source_branch_id and product_id=p_product_id;
 select quantity into v_destination from public.inventory where organization_id=p_organization_id and branch_id=p_destination_branch_id and product_id=p_product_id;
 if v_source<p_quantity or v_destination+p_quantity>1000000000 then raise exception 'Insufficient source stock or destination capacity' using errcode='22023';end if;
 insert into public.inventory_transfers(organization_id,source_branch_id,destination_branch_id,product_id,actor_id,request_key,quantity,reason) values(p_organization_id,p_source_branch_id,p_destination_branch_id,p_product_id,v_user,p_request_key,p_quantity,btrim(p_reason)) returning id into v_id;
 update public.inventory set quantity=quantity-p_quantity where organization_id=p_organization_id and branch_id=p_source_branch_id and product_id=p_product_id returning quantity into v_source;
 update public.inventory set quantity=quantity+p_quantity where organization_id=p_organization_id and branch_id=p_destination_branch_id and product_id=p_product_id returning quantity into v_destination;
 insert into public.inventory_movements(organization_id,branch_id,product_id,actor_id,request_key,quantity_delta,quantity_after,reason) values(p_organization_id,p_source_branch_id,p_product_id,v_user,gen_random_uuid(),-p_quantity,v_source,'Transfer out '||v_id) returning id into v_move;
 insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,v_user,'inventory.transferred_out',v_move);
 insert into public.inventory_movements(organization_id,branch_id,product_id,actor_id,request_key,quantity_delta,quantity_after,reason) values(p_organization_id,p_destination_branch_id,p_product_id,v_user,gen_random_uuid(),p_quantity,v_destination,'Transfer in '||v_id) returning id into v_move;
 insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,v_user,'inventory.transferred_in',v_move);
 insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,v_user,'inventory.transfer',v_id);
 return v_id;
end $$;
revoke all on function public.transfer_stock(uuid,uuid,uuid,uuid,bigint,text,uuid) from public,anon;
grant execute on function public.transfer_stock(uuid,uuid,uuid,uuid,bigint,text,uuid) to authenticated;
commit;


