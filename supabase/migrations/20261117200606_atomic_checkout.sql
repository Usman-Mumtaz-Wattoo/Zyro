begin;
create type public.payment_method as enum ('cash','card');
create table public.sales (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, branch_id uuid not null,
 cashier_id uuid not null references auth.users(id), idempotency_key uuid not null,
 invoice_number bigint not null, payment_method public.payment_method not null,
 status text not null default 'completed' check(status in ('completed','voided')),
 subtotal_minor bigint not null check(subtotal_minor>=0), discount_minor bigint not null check(discount_minor>=0),
 taxable_minor bigint not null check(taxable_minor>=0), tax_basis_points integer not null check(tax_basis_points between 0 and 10000),
 tax_minor bigint not null check(tax_minor>=0), invoice_charge_minor bigint not null check(invoice_charge_minor>=0),
 total_minor bigint not null check(total_minor>=0), currency text not null default 'PKR' check(currency='PKR'),
 created_at timestamptz not null default now(), unique(organization_id,branch_id,id),
 unique(organization_id,branch_id,invoice_number), unique(organization_id,cashier_id,idempotency_key),
 foreign key(organization_id,branch_id) references public.branches(organization_id,id));
create table public.sale_items (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, branch_id uuid not null,sale_id uuid not null,
 product_id uuid not null, product_name text not null, sku text not null, quantity bigint not null check(quantity>0),
 unit_price_minor bigint not null check(unit_price_minor>=0), line_total_minor bigint not null check(line_total_minor>=0),
 foreign key(organization_id,branch_id,sale_id) references public.sales(organization_id,branch_id,id),
 foreign key(organization_id,product_id) references public.products(organization_id,id));
create table public.payments (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, branch_id uuid not null,sale_id uuid not null,
 method public.payment_method not null, amount_minor bigint not null check(amount_minor>=0),
 cash_received_minor bigint not null check(cash_received_minor>=0), change_minor bigint not null check(change_minor>=0),
 created_at timestamptz not null default now(),
 foreign key(organization_id,branch_id,sale_id) references public.sales(organization_id,branch_id,id));
create table public.branch_invoice_sequences (
 organization_id uuid not null,branch_id uuid not null,last_number bigint not null default 0 check(last_number>=0),
 primary key(organization_id,branch_id), foreign key(organization_id,branch_id) references public.branches(organization_id,id));
create index sales_org_date on public.sales(organization_id,branch_id,created_at desc,id);
create index sale_items_sale on public.sale_items(organization_id,branch_id,sale_id);
create index payments_sale on public.payments(organization_id,branch_id,sale_id);
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.payments enable row level security;
alter table public.branch_invoice_sequences enable row level security;
create policy sales_read on public.sales for select to authenticated using(public.can_access_branch(organization_id,branch_id) and public.has_permission(organization_id,'sales.read'));
create policy sale_items_read on public.sale_items for select to authenticated using(public.can_access_branch(organization_id,branch_id) and public.has_permission(organization_id,'sales.read'));
create policy payments_read on public.payments for select to authenticated using(public.can_access_branch(organization_id,branch_id) and public.has_permission(organization_id,'sales.read'));
revoke all on public.sales,public.sale_items,public.payments,public.branch_invoice_sequences from anon,authenticated;
grant select on public.sales,public.sale_items,public.payments to authenticated;

create function public.complete_sale(p_organization_id uuid,p_branch_id uuid,p_idempotency_key uuid,p_payment_method public.payment_method,p_cash_received numeric,p_discount_minor bigint,p_items jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_old public.sales; v_item jsonb; v_product public.products; v_qty bigint; v_stock bigint; v_subtotal bigint:=0; v_taxable bigint; v_rate integer; v_tax bigint; v_charge bigint; v_total bigint; v_received bigint; v_change bigint; v_num bigint; v_sale uuid; v_line bigint;
begin
 if v_user is null or not public.has_permission(p_organization_id,'pos.sell') or not public.can_access_branch(p_organization_id,p_branch_id) then raise exception 'Sale access denied' using errcode='42501'; end if;
 if p_idempotency_key is null or p_payment_method is null or p_discount_minor<0 or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 100 then raise exception 'Invalid checkout' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_organization_id::text||p_branch_id::text||v_user::text||p_idempotency_key::text,0));
 select * into v_old from public.sales where organization_id=p_organization_id and cashier_id=v_user and idempotency_key=p_idempotency_key;
 if found then return jsonb_build_object('sale_id',v_old.id,'invoice_number',v_old.invoice_number,'total_minor',v_old.total_minor,'change_minor',(select p.change_minor from public.payments p where p.sale_id=v_old.id)); end if;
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
   v_subtotal:=v_subtotal+v_product.selling_price_minor*v_qty;
 end loop;
 if v_subtotal>999999999999 or p_discount_minor>v_subtotal then raise exception 'Invalid total or discount' using errcode='22023'; end if;
 v_taxable:=v_subtotal-p_discount_minor;
 select case when p_payment_method='cash' then cash_basis_points else card_basis_points end,invoice_charge_minor into v_rate,v_charge from public.tax_configurations where organization_id=p_organization_id;
 if not found then raise exception 'Tax configuration missing' using errcode='22023'; end if;
 v_tax:=(v_taxable::numeric*v_rate+5000)/10000;
 v_total:=v_taxable+v_tax+v_charge;
 if v_total>999999999999 then raise exception 'Total overflow' using errcode='22023'; end if;
 if p_payment_method='cash' then
   if p_cash_received is null or p_cash_received<0 or p_cash_received<>trunc(p_cash_received) or p_cash_received>999999999999 or p_cash_received<v_total then raise exception 'Insufficient cash' using errcode='22023'; end if;
   v_received:=p_cash_received::bigint; v_change:=v_received-v_total;
 else
   v_received:=v_total; v_change:=0;
 end if;
 insert into public.branch_invoice_sequences(organization_id,branch_id,last_number) values(p_organization_id,p_branch_id,0) on conflict do nothing;
 update public.branch_invoice_sequences set last_number=last_number+1 where organization_id=p_organization_id and branch_id=p_branch_id returning last_number into v_num;
 insert into public.sales(organization_id,branch_id,cashier_id,idempotency_key,invoice_number,payment_method,subtotal_minor,discount_minor,taxable_minor,tax_basis_points,tax_minor,invoice_charge_minor,total_minor)
 values(p_organization_id,p_branch_id,v_user,p_idempotency_key,v_num,p_payment_method,v_subtotal,p_discount_minor,v_taxable,v_rate,v_tax,v_charge,v_total) returning id into v_sale;
 for v_item in select value from jsonb_array_elements(p_items) order by value->>'productId' loop
   v_qty:=(v_item->>'quantity')::bigint;
   select * into v_product from public.products where id=(v_item->>'productId')::uuid and organization_id=p_organization_id;
   v_line:=v_product.selling_price_minor*v_qty;
   insert into public.sale_items(organization_id,branch_id,sale_id,product_id,product_name,sku,quantity,unit_price_minor,line_total_minor) values(p_organization_id,p_branch_id,v_sale,v_product.id,v_product.name,v_product.sku,v_qty,v_product.selling_price_minor,v_line);
   update public.inventory set quantity=quantity-v_qty where organization_id=p_organization_id and branch_id=p_branch_id and product_id=v_product.id;
 end loop;
 insert into public.payments(organization_id,branch_id,sale_id,method,amount_minor,cash_received_minor,change_minor) values(p_organization_id,p_branch_id,v_sale,p_payment_method,v_total,v_received,v_change);
 insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,v_user,'sale.completed',v_sale);
 return jsonb_build_object('sale_id',v_sale,'invoice_number',v_num,'total_minor',v_total,'change_minor',v_change);
end $$;
revoke all on function public.complete_sale(uuid,uuid,uuid,public.payment_method,numeric,bigint,jsonb) from public,anon;
grant execute on function public.complete_sale(uuid,uuid,uuid,public.payment_method,numeric,bigint,jsonb) to authenticated;
commit;
