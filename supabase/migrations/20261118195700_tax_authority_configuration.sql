begin;

-- Preserve the current FBR cash/card rates and PKR 1 invoice charge for every
-- existing business. New provider toggles are independent and tenant scoped.
alter table public.tax_configurations
  add column fbr_enabled boolean not null default true,
  add column pra_enabled boolean not null default true,
  add column pra_basis_points integer not null default 0
    check (pra_basis_points between 0 and 10000);

alter table public.products
  add column tax_classification text not null default 'goods'
    check (tax_classification in ('goods','service','exempt'));

alter table public.sales
  add column fbr_tax_minor bigint not null default 0 check (fbr_tax_minor >= 0),
  add column pra_tax_minor bigint not null default 0 check (pra_tax_minor >= 0),
  add column pra_tax_basis_points integer not null default 0 check (pra_tax_basis_points between 0 and 10000),
  add column fbr_enabled_snapshot boolean not null default true,
  add column pra_enabled_snapshot boolean not null default true;
update public.sales set fbr_tax_minor=tax_minor;

alter table public.sale_items
  add column tax_classification text not null default 'goods'
    check (tax_classification in ('goods','service','exempt'));

create table public.tax_authority_configurations (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  authority text not null check (authority in ('PRA','FBR')),
  environment text not null default 'sandbox' check (environment in ('sandbox','production')),
  registration_number text not null default '' check (length(registration_number) <= 80),
  pos_id text not null default '' check (length(pos_id) <= 120),
  branch_id uuid,
  connector_url text not null default '' check (length(connector_url) <= 500),
  credentials_configured boolean not null default false,
  connection_status text not null default 'configuration_required'
    check (connection_status in ('connected','not_connected','configuration_required','connection_failed')),
  last_tested_at timestamptz,
  last_success_at timestamptz,
  last_response_summary text not null default '' check (length(last_response_summary) <= 500),
  updated_at timestamptz not null default now(),
  primary key (organization_id,authority),
  foreign key (organization_id,branch_id) references public.branches(organization_id,id)
);

create table public.tax_authority_credentials (
  organization_id uuid not null,
  authority text not null check (authority in ('PRA','FBR')),
  ciphertext text not null check (length(ciphertext) <= 8192),
  updated_at timestamptz not null default now(),
  primary key (organization_id,authority),
  foreign key (organization_id,authority)
    references public.tax_authority_configurations(organization_id,authority) on delete cascade
);

create table public.tax_authority_audit (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  authority text not null check (authority in ('PRA','FBR')),
  actor_id uuid not null references auth.users(id),
  action text not null check (action in ('configuration_saved','connection_tested')),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details)='object'),
  created_at timestamptz not null default now()
);
create index tax_authority_audit_org_time on public.tax_authority_audit(organization_id,created_at desc);

create table public.tax_authority_submissions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  branch_id uuid not null,
  sale_id uuid not null,
  authority text not null check (authority in ('PRA','FBR')),
  status text not null default 'pending' check (status in ('pending','submitted','failed','retry_wait','manual_review')),
  attempt_count integer not null default 0 check (attempt_count between 0 and 100),
  next_retry_at timestamptz,
  external_invoice_reference text check (length(external_invoice_reference) <= 200),
  qr_payload text check (length(qr_payload) <= 4000),
  response_summary text not null default '' check (length(response_summary) <= 1000),
  response_payload jsonb not null default '{}'::jsonb check (jsonb_typeof(response_payload)='object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id,sale_id,authority),
  foreign key (organization_id,branch_id,sale_id)
    references public.sales(organization_id,branch_id,id) on delete restrict
);
create index tax_submissions_due on public.tax_authority_submissions(status,next_retry_at)
  where status in ('pending','retry_wait');

alter table public.tax_authority_configurations enable row level security;
alter table public.tax_authority_credentials enable row level security;
alter table public.tax_authority_audit enable row level security;
alter table public.tax_authority_submissions enable row level security;
create policy tax_authority_config_read on public.tax_authority_configurations
  for select to authenticated using (public.has_permission(organization_id,'tax.write'));
create policy tax_authority_audit_read on public.tax_authority_audit
  for select to authenticated using (public.has_permission(organization_id,'tax.write'));
create policy tax_submissions_read on public.tax_authority_submissions
  for select to authenticated using (
    private.can_access_branch(organization_id,branch_id)
    and public.has_permission(organization_id,'sales.read')
  );
revoke all on public.tax_authority_configurations,public.tax_authority_credentials,
  public.tax_authority_audit,public.tax_authority_submissions from anon,authenticated;
grant select on public.tax_authority_configurations,public.tax_authority_audit,
  public.tax_authority_submissions to authenticated;

insert into public.tax_authority_configurations(organization_id,authority)
select o.id,a.authority from public.organizations o
cross join (values ('PRA'),('FBR')) as a(authority)
on conflict (organization_id,authority) do nothing;

create function private.initialize_tax_authority_configurations()
returns trigger language plpgsql set search_path='' as $$
begin
 insert into public.tax_authority_configurations(organization_id,authority)
 values(new.id,'PRA'),(new.id,'FBR') on conflict do nothing;
 return new;
end $$;
create trigger initialize_tax_authority_configurations
after insert on public.organizations for each row
execute function private.initialize_tax_authority_configurations();
revoke all on function private.initialize_tax_authority_configurations() from public,anon,authenticated;

-- A new permission lets OWNER and MANAGER configure tax settings without
-- granting branch/business administration privileges to managers.
create or replace function public.has_permission(p_organization_id uuid,p_permission text)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce(case private.current_org_role(p_organization_id)
 when 'OWNER' then p_permission=any(array['pos.sell','sales.read','sales.refund','catalog.write','inventory.write','reports.read','staff.write','settings.write','tax.write'])
 when 'MANAGER' then p_permission=any(array['pos.sell','sales.read','sales.refund','catalog.write','inventory.write','reports.read','tax.write'])
 when 'CASHIER' then p_permission=any(array['pos.sell','sales.read'])
 when 'INVENTORY_MANAGER' then p_permission=any(array['catalog.write','inventory.write'])
 when 'ACCOUNTANT' then p_permission=any(array['sales.read','reports.read'])
 else false end,false)
$$;

-- Credentials are authenticated-encrypted by the server using an environment
-- key. These RPCs can only read/write ciphertext for the caller's own tenant.
create function public.save_tax_authority_configuration(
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

 if p_authority='FBR' then
   update public.tax_configurations set fbr_enabled=p_enabled,
     cash_basis_points=p_fbr_cash_basis_points,card_basis_points=p_fbr_card_basis_points,updated_at=now()
   where organization_id=p_organization_id;
 else
   update public.tax_configurations set pra_enabled=p_enabled,pra_basis_points=p_pra_basis_points,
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

create function public.get_tax_authority_credential_cipher(p_organization_id uuid,p_authority text)
returns text language plpgsql security definer set search_path='' as $$
declare v_cipher text;
begin
 if auth.uid() is null or not public.has_permission(p_organization_id,'tax.write') then
   raise exception 'Tax configuration access denied' using errcode='42501';
 end if;
 if p_authority not in ('PRA','FBR') then raise exception 'Invalid authority' using errcode='22023'; end if;
 select ciphertext into v_cipher from public.tax_authority_credentials
 where organization_id=p_organization_id and authority=p_authority;
 return v_cipher;
end $$;

create function public.record_tax_connection_test(p_organization_id uuid,p_authority text,p_success boolean,p_summary text)
returns void language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or not public.has_permission(p_organization_id,'tax.write') then
   raise exception 'Tax configuration access denied' using errcode='42501';
 end if;
 if p_authority not in ('PRA','FBR') or p_success is null or p_summary is null or length(p_summary)>500 then
   raise exception 'Invalid connection result' using errcode='22023';
 end if;
 update public.tax_authority_configurations set connection_status=case when p_success then 'connected' else 'connection_failed' end,
   last_tested_at=now(),last_success_at=case when p_success then now() else last_success_at end,
   last_response_summary=btrim(p_summary),updated_at=now()
 where organization_id=p_organization_id and authority=p_authority;
 if not found then raise exception 'Tax authority configuration missing' using errcode='22023'; end if;
 insert into public.tax_authority_audit(organization_id,authority,actor_id,action,details)
 values(p_organization_id,p_authority,v_user,'connection_tested',jsonb_build_object('success',p_success,'summary',btrim(p_summary)));
end $$;

revoke all on function public.save_tax_authority_configuration(uuid,text,boolean,text,text,text,uuid,text,text,boolean,integer,integer,integer,bigint),
 public.get_tax_authority_credential_cipher(uuid,text),public.record_tax_connection_test(uuid,text,boolean,text) from public,anon;
grant execute on function public.save_tax_authority_configuration(uuid,text,boolean,text,text,text,uuid,text,text,boolean,integer,integer,integer,bigint),
 public.get_tax_authority_credential_cipher(uuid,text),public.record_tax_connection_test(uuid,text,boolean,text) to authenticated;
revoke all on function public.update_tax_configuration(uuid,integer,integer,bigint) from public,anon,authenticated;

-- Replace the product RPC with a compatible tenant-authorized version that
-- persists the item tax class. The old overload is removed atomically.
drop function public.save_product(uuid,uuid,text,text,text,uuid,bigint,bigint);
create function public.save_product(
 p_organization_id uuid,p_product_id uuid,p_name text,p_sku text,p_barcode text,
 p_category_id uuid,p_tax_classification text,p_price_minor bigint,p_cost_minor bigint
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if not public.has_permission(p_organization_id,'catalog.write') then raise exception 'Catalog access required' using errcode='42501'; end if;
 if p_tax_classification is null or p_tax_classification not in ('goods','service','exempt') then raise exception 'Invalid tax class' using errcode='22023'; end if;
 if p_product_id is null then
   insert into public.products(organization_id,name,sku,barcode,category_id,tax_classification,selling_price_minor)
   values(p_organization_id,btrim(p_name),upper(btrim(p_sku)),nullif(btrim(p_barcode),''),p_category_id,p_tax_classification,p_price_minor)
   returning id into v_id;
 else
   update public.products set name=btrim(p_name),sku=upper(btrim(p_sku)),barcode=nullif(btrim(p_barcode),''),
     category_id=p_category_id,tax_classification=p_tax_classification,selling_price_minor=p_price_minor
   where id=p_product_id and organization_id=p_organization_id and active returning id into v_id;
   if v_id is null then raise exception 'Active product not found' using errcode='22023'; end if;
 end if;
 insert into public.product_costs(organization_id,product_id,cost_price_minor)
 values(p_organization_id,v_id,p_cost_minor)
 on conflict(organization_id,product_id) do update set cost_price_minor=excluded.cost_price_minor;
 insert into public.audit_logs(organization_id,actor_id,action,entity_id)
 values(p_organization_id,auth.uid(),case when p_product_id is null then 'product.created' else 'product.updated' end,v_id);
 return v_id;
end $$;
revoke all on function public.save_product(uuid,uuid,text,text,text,uuid,text,bigint,bigint) from public,anon;
grant execute on function public.save_product(uuid,uuid,text,text,text,uuid,text,bigint,bigint) to authenticated;

-- Allocate invoice-level discounts proportionally without losing minor units.
-- Largest remainders keep the taxable bases summing to the exact net invoice.
create function private.allocate_invoice_tax_bases(p_goods bigint,p_services bigint,p_exempt bigint,p_discount bigint)
returns table(goods_taxable bigint,services_taxable bigint,exempt_taxable bigint)
language plpgsql immutable set search_path='' as $$
declare v_subtotal bigint:=p_goods+p_services+p_exempt;v_taxable bigint;v_residual integer;
 v_gr bigint;v_sr bigint;v_er bigint;
begin
 if p_goods<0 or p_services<0 or p_exempt<0 or p_discount<0 or p_discount>v_subtotal then raise exception 'Invalid tax base allocation' using errcode='22023'; end if;
 if v_subtotal=0 then return query select 0::bigint,0::bigint,0::bigint; return; end if;
 v_taxable:=v_subtotal-p_discount;
 goods_taxable:=floor(p_goods::numeric*v_taxable/v_subtotal);
 services_taxable:=floor(p_services::numeric*v_taxable/v_subtotal);
 exempt_taxable:=floor(p_exempt::numeric*v_taxable/v_subtotal);
 v_gr:=mod(p_goods::numeric*v_taxable,v_subtotal)::bigint;
 v_sr:=mod(p_services::numeric*v_taxable,v_subtotal)::bigint;
 v_er:=mod(p_exempt::numeric*v_taxable,v_subtotal)::bigint;
 v_residual:=v_taxable-goods_taxable-services_taxable-exempt_taxable;
 while v_residual>0 loop
   if v_gr>=v_sr and v_gr>=v_er then goods_taxable:=goods_taxable+1;v_gr:=-1;
   elsif v_sr>=v_er then services_taxable:=services_taxable+1;v_sr:=-1;
   else exempt_taxable:=exempt_taxable+1;v_er:=-1; end if;
   v_residual:=v_residual-1;
 end loop;
 return next;
end $$;
revoke all on function private.allocate_invoice_tax_bases(bigint,bigint,bigint,bigint) from public,anon,authenticated;

-- Replace checkout's single-rate formula with separate tenant-level tax buckets.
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
 select case when p_payment_method='cash' then cash_basis_points else card_basis_points end,
   pra_basis_points,fbr_enabled,pra_enabled,case when pra_enabled then invoice_charge_minor else 0 end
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
   tax_basis_points,tax_minor,invoice_charge_minor,total_minor,fbr_tax_minor,pra_tax_minor,pra_tax_basis_points,fbr_enabled_snapshot,pra_enabled_snapshot)
 values(p_organization_id,p_branch_id,v_user,p_idempotency_key,v_num,p_payment_method,v_subtotal,p_discount_minor,v_taxable,v_rate,v_tax,v_charge,v_total,
   v_fbr_tax,v_pra_tax,v_pra_rate,v_fbr_enabled,v_pra_enabled) returning id into v_sale;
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
revoke all on function public.complete_sale(uuid,uuid,uuid,public.payment_method,numeric,bigint,jsonb) from public,anon;
grant execute on function public.complete_sale(uuid,uuid,uuid,public.payment_method,numeric,bigint,jsonb) to authenticated;

-- Recompute refund tax by the sale's immutable item classifications and tax
-- snapshots. The legacy PKR invoice charge is returned only on full reversal.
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
 if v_sale.pra_enabled_snapshot and not exists(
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
revoke all on function public.process_refund(uuid,uuid,uuid,uuid,public.refund_method,text,boolean,jsonb) from public,anon;
grant execute on function public.process_refund(uuid,uuid,uuid,uuid,public.refund_method,text,boolean,jsonb) to authenticated;

commit;
