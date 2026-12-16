alter type public.payment_method add value if not exists 'credit';

-- Credit belongs on a sale and in the Khata ledger, never in tender tables.
alter table public.payments add constraint payments_tender_only check (method::text in ('cash','card'));

create table private.customer_credit_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  customer_id uuid not null references public.customers(id),
  branch_id uuid not null,
  sale_id uuid unique references public.sales(id),
  request_key uuid not null,
  amount_minor bigint not null check (amount_minor <> 0),
  actor_id uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (organization_id, branch_id) references public.branches(organization_id,id),
  unique (organization_id, request_key),
  check ((sale_id is not null and amount_minor > 0) or (sale_id is null and amount_minor < 0))
);
alter table private.customer_credit_entries enable row level security;
revoke all on private.customer_credit_entries from public, anon, authenticated;
create index customer_credit_balance on private.customer_credit_entries(organization_id, customer_id);

create function public.retail_customer_account(p_org uuid, p_customer uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (public.has_permission(p_org,'pos.sell') or public.has_permission(p_org,'sales.read')) then
    raise exception 'Customer access denied' using errcode = '42501'; end if;
  if not exists (select 1 from public.customers where organization_id=p_org and id=p_customer) then
    raise exception 'Customer not found' using errcode = '22023'; end if;
  perform private.accrue_loyalty(p_org);
  return jsonb_build_object('points', case when exists (select 1 from public.loyalty_settings where organization_id=p_org and enabled)
    then (select greatest(0,coalesce(sum(points),0)) from public.loyalty_ledger where organization_id=p_org and customer_id=p_customer) else 0 end,
    'balance_minor', (select coalesce(sum(amount_minor),0)::text from private.customer_credit_entries where organization_id=p_org and customer_id=p_customer),
    'entries', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at desc) from (
      select sale_id,amount_minor::text,created_at from private.customer_credit_entries
      where organization_id=p_org and customer_id=p_customer and private.can_access_branch(p_org,branch_id)
      order by created_at desc limit 30
    ) e), '[]'::jsonb));
end $$;

create function public.record_khata_payment(p_org uuid, p_branch uuid, p_customer uuid, p_request uuid, p_amount bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare prior private.customer_credit_entries; balance bigint; session_id uuid;
begin
  if auth.uid() is null or not public.has_permission(p_org,'pos.sell') or not private.can_access_branch(p_org,p_branch) then
    raise exception 'Checkout access denied' using errcode = '42501'; end if;
  if p_request is null or p_amount is null or p_amount not between 1 and 999999999999 or not exists (select 1 from public.customers where id=p_customer and organization_id=p_org) then
    raise exception 'Check the customer and amount' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('khata:' || p_customer::text,0));
  select * into prior from private.customer_credit_entries where organization_id=p_org and request_key=p_request;
  if found then
    if prior.customer_id=p_customer and prior.amount_minor=-p_amount and prior.branch_id=p_branch then return; end if;
    raise exception 'This payment request is already used' using errcode = '22023';
  end if;
  select coalesce(sum(amount_minor),0) into balance from private.customer_credit_entries where organization_id=p_org and customer_id=p_customer;
  if p_amount > balance then raise exception 'Payment exceeds the outstanding balance' using errcode = '22023'; end if;
  insert into private.customer_credit_entries(organization_id,customer_id,branch_id,request_key,amount_minor,actor_id)
    values (p_org,p_customer,p_branch,p_request,-p_amount,auth.uid());
  select s.id into session_id from public.register_sessions s
  where s.organization_id=p_org and s.branch_id=p_branch and s.opened_by=auth.uid() and s.status='open' for update;
  if found then perform public.record_cash_movement(p_org,session_id,'cash_in',p_amount,'Khata payment',gen_random_uuid()); end if;
  perform private.log_audit(p_org,p_branch,'khata.cash_received','customer',p_customer,null,
    jsonb_build_object('amount_minor', p_amount),null);
end $$;

create function public.complete_retail_sale(p_org uuid,p_branch uuid,p_key uuid,p_customer uuid,p_tenders jsonb,p_discount bigint,p_items jsonb,
  p_coupon text, p_exchange uuid, p_held uuid, p_credit boolean, p_points integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare prior public.sales; result jsonb; sale uuid; available bigint;
begin
  if auth.uid() is null or not public.has_permission(p_org,'pos.sell') or not private.can_access_branch(p_org,p_branch) then
    raise exception 'Sale access denied' using errcode = '42501'; end if;
  if p_key is null or p_points is null or p_points not between 0 and 1000000 or p_credit is null or p_discount is null or p_discount < 0 then
    raise exception 'Invalid checkout' using errcode = '22023'; end if;
  if p_customer is null or not exists (select 1 from public.customers where organization_id=p_org and id=p_customer) then
    raise exception 'Choose a customer first' using errcode = '22023'; end if;
  if p_credit and (p_exchange is not null or jsonb_array_length(p_tenders) <> 1 or p_tenders->0->>'method' is distinct from 'cash') then
    raise exception 'Credit checkout requires a regular sale and a named customer' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('split:' || p_org::text || auth.uid()::text || p_key::text,0));
  select * into prior from public.sales where organization_id=p_org and cashier_id=auth.uid() and idempotency_key=p_key;
  if found then
    if prior.customer_id is distinct from p_customer or prior.branch_id is distinct from p_branch or (prior.payment_method::text='credit') is distinct from p_credit then
      raise exception 'This checkout request is already used' using errcode = '22023'; end if;
    return jsonb_build_object('sale_id',prior.id,'invoice_number',prior.invoice_number,'total_minor',prior.total_minor);
  end if;
  if p_credit then perform pg_advisory_xact_lock(hashtextextended('khata:' || p_customer::text,0)); end if;
  if p_points > 0 then
    if not exists (select 1 from public.loyalty_settings where organization_id=p_org and enabled) then
      raise exception 'Loyalty points are disabled' using errcode = '22023'; end if;
    perform pg_advisory_xact_lock(hashtextextended('loyalty_cust:' || p_customer::text,0));
    perform private.accrue_loyalty(p_org);
    select coalesce(sum(points),0) into available from public.loyalty_ledger where organization_id=p_org and customer_id=p_customer;
    if p_points > available then raise exception 'The customer does not have enough points' using errcode = '22023'; end if;
  end if;
  result := public.complete_sale_split(p_org,p_branch,p_key,p_customer,p_tenders,p_discount+p_points::bigint*100,p_items,p_coupon,p_exchange,p_held);
  sale := (result->>'sale_id')::uuid;
  if p_points > 0 then
    insert into public.loyalty_ledger(organization_id,customer_id,kind,points,sale_id,reason,created_by)
    values(p_org,p_customer,'adjust',-p_points,sale,'Redeemed at checkout',auth.uid());
  end if;
  if p_credit then
    delete from public.payments where organization_id=p_org and sale_id=sale;
    update public.sales set payment_method='credit' where organization_id=p_org and id=sale;
    insert into private.customer_credit_entries(organization_id,customer_id,branch_id,sale_id,request_key,amount_minor,actor_id)
    values(p_org,p_customer,p_branch,sale,p_key,(result->>'total_minor')::bigint,auth.uid());
  end if;
  return result;
end $$;

-- An ordinary cash/card refund must not pay out against an unpaid credit sale.
create function private.reject_khata_cash_refund() returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.sales where organization_id=new.organization_id and id=new.sale_id and payment_method::text='credit') then
    raise exception 'This Khata sale cannot be returned through cash or card refunds' using errcode = '22023'; end if;
  return new;
end $$;
create trigger reject_khata_cash_refund before insert on public.refunds for each row execute function private.reject_khata_cash_refund();


-- Restore the redeemed share in proportion to the cumulative refunded value.
create function private.restore_redeemed_points() returns trigger
language plpgsql security definer set search_path = '' as $$
declare redemption public.loyalty_ledger; total bigint; refunded bigint; restored bigint; points_due integer;
begin
  select g.* into redemption from public.loyalty_ledger g
  where g.organization_id=new.organization_id and g.sale_id=new.sale_id and g.kind='adjust'
    and g.reason='Redeemed at checkout' and g.points<0;
  if not found then return new; end if;
  select s.total_minor into total from public.sales s where s.organization_id=new.organization_id and s.id=new.sale_id;
  select sum(r.amount_minor) into refunded from public.refunds r where r.organization_id=new.organization_id and r.sale_id=new.sale_id;
  select coalesce(sum(g.points),0) into restored from public.loyalty_ledger g
  where g.organization_id=new.organization_id and g.sale_id=new.sale_id and g.kind='adjust' and g.reason='Restored on refund';
  points_due := greatest(0, floor(least(total,refunded)::numeric * -redemption.points / nullif(total,0)) - restored);
  if points_due > 0 then
    insert into public.loyalty_ledger(organization_id,customer_id,kind,points,sale_id,refund_id,reason,created_by)
    values(new.organization_id,redemption.customer_id,'adjust',points_due,new.sale_id,new.id,'Restored on refund',new.processed_by);
  end if;
  return new;
end $$;
revoke all on function private.restore_redeemed_points() from public, anon, authenticated, service_role;
create trigger restore_redeemed_points after insert on public.refunds for each row execute function private.restore_redeemed_points();

revoke all on function public.retail_customer_account(uuid,uuid), public.record_khata_payment(uuid,uuid,uuid,uuid,bigint),
  public.complete_retail_sale(uuid,uuid,uuid,uuid,jsonb,bigint,jsonb,text,uuid,uuid,boolean,integer) from public, anon, service_role;
grant execute on function public.retail_customer_account(uuid,uuid), public.record_khata_payment(uuid,uuid,uuid,uuid,bigint),
  public.complete_retail_sale(uuid,uuid,uuid,uuid,jsonb,bigint,jsonb,text,uuid,uuid,boolean,integer) to authenticated;

create table public.store_receipt_settings (
  organization_id uuid primary key references public.organizations(id),
  logo_url text check (logo_url is null or (length(logo_url)<=512 and logo_url ~ '^https://')),
  receipt_header text not null default '' check (length(receipt_header)<=240),
  receipt_footer text not null default '' check (length(receipt_footer)<=240),
  ntn text not null default '' check (length(ntn)<=24),
  strn text not null default '' check (length(strn)<=24)
);
alter table public.store_receipt_settings enable row level security;
revoke all on public.store_receipt_settings from public, anon, authenticated;
grant select, insert, update on public.store_receipt_settings to authenticated;
create policy receipt_settings_read on public.store_receipt_settings for select to authenticated
  using (public.has_permission(organization_id,'sales.read') or public.has_permission(organization_id,'settings.write'));
create policy receipt_settings_insert on public.store_receipt_settings for insert to authenticated
  with check (public.has_permission(organization_id,'settings.write'));
create policy receipt_settings_update on public.store_receipt_settings for update to authenticated
  using (public.has_permission(organization_id,'settings.write')) with check (public.has_permission(organization_id,'settings.write'));

create table private.receipt_shares (
  token_hash bytea primary key,
  sale_id uuid not null references public.sales(id) on delete cascade,
  organization_id uuid not null references public.organizations(id),
  expires_at timestamptz not null
);
alter table private.receipt_shares enable row level security;
revoke all on private.receipt_shares from public, anon, authenticated;

create function public.issue_receipt_share(p_org uuid,p_sale uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare token uuid := gen_random_uuid();
begin
  if auth.uid() is null or not public.has_permission(p_org,'sales.read') or not exists (
    select 1 from public.sales s where s.organization_id=p_org and s.id=p_sale and private.can_access_branch(p_org,s.branch_id)
  ) then raise exception 'Receipt access denied' using errcode = '42501'; end if;
  insert into private.receipt_shares(token_hash,sale_id,organization_id,expires_at)
  values(sha256(convert_to(token::text,'UTF8')),p_sale,p_org,now()+interval '30 days');
  return token;
end $$;

create function public.read_shared_receipt(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('store',o.name,'branch',b.name,'number',s.invoice_number,'total_minor',s.total_minor::text,'created_at',s.created_at,
    'items',(select coalesce(jsonb_agg(jsonb_build_object('name',i.product_name,'qty',i.quantity,'total_minor',i.line_total_minor::text) order by i.product_name),'[]'::jsonb)
      from public.sale_items i where i.organization_id=s.organization_id and i.sale_id=s.id))
  from private.receipt_shares r
  join public.sales s on s.id=r.sale_id and s.organization_id=r.organization_id
  join public.organizations o on o.id=s.organization_id
  join public.branches b on b.id=s.branch_id and b.organization_id=s.organization_id
  where r.token_hash=sha256(convert_to(p_token::text,'UTF8')) and r.expires_at>now()
$$;
revoke all on function public.issue_receipt_share(uuid,uuid), public.read_shared_receipt(uuid) from public, anon, authenticated, service_role;
grant execute on function public.issue_receipt_share(uuid,uuid) to authenticated;
grant execute on function public.read_shared_receipt(uuid) to anon, authenticated;

create or replace function public.customer_directory(p_organization_id uuid, p_search text default null, p_segment text default null, p_limit integer default 26, p_offset integer default 0) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_search text := nullif(btrim(coalesce(p_search, '')), '');
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'sales.read') then raise exception 'Customer access denied' using errcode = '42501'; end if;
  if p_limit not between 1 and 101 or p_offset not between 0 and 1000000 then raise exception 'Invalid page' using errcode = '22023'; end if;
  if p_segment is not null and p_segment not in ('new','repeat','lapsed','prospect') then raise exception 'Invalid segment' using errcode = '22023'; end if;
  perform private.accrue_loyalty(p_organization_id);
  return jsonb_build_object(
    'loyalty', (select to_jsonb(l) - 'organization_id' - 'updated_by' from public.loyalty_settings l where l.organization_id = p_organization_id),
    'customers', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select * from (
        select c.id, c.full_name, c.phone, c.email, coalesce(s.orders, 0) as orders, coalesce(s.spend, 0) as spend_minor, s.first_at, s.last_at,
               coalesce((select sum(points) from public.loyalty_ledger g where g.organization_id = c.organization_id and g.customer_id = c.id), 0)::integer as points,
               case when coalesce(s.orders, 0) = 0 then 'prospect' when s.last_at < now() - interval '90 days' then 'lapsed'
                    when s.orders >= 3 then 'repeat' when s.first_at >= now() - interval '30 days' then 'new' else 'regular' end as segment
        from public.customers c
        left join (select customer_id, count(*) orders, sum(total_minor) spend, min(created_at) first_at, max(created_at) last_at
                   from public.sales where organization_id = p_organization_id and status = 'completed' and customer_id is not null group by customer_id) s on s.customer_id = c.id
        where c.organization_id = p_organization_id
          and (v_search is null or c.full_name ilike '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
               or c.phone ilike '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%')) q
      where p_segment is null or q.segment = p_segment
      order by q.spend_minor desc, q.full_name limit p_limit offset p_offset) x), '[]'::jsonb));
end $$;

create or replace function public.tenant_payment_history(p_org uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.current_org_role(p_org) is distinct from 'OWNER' then
    raise exception 'Business owner access required' using errcode = '42501'; end if;
  update private.billing_payments p set status='CANCELLED', updated_at=now(), failure_reason='Checkout expired after 24 hours.'
  where p.organization_id=p_org and p.gateway='SAFEPAY' and p.environment='SANDBOX' and p.status in ('PENDING','PROCESSING')
    and p.created_at <= now()-interval '24 hours';
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'date', coalesce(p.succeeded_at, p.created_at), 'reference', coalesce(p.gateway_reference, p.external_reference),
      'invoice_number', i.number, 'plan', sp.name, 'billing_interval', i.billing_interval, 'amount_minor', p.amount_minor,
      'currency', p.currency, 'status', case when p.status='CANCELLED' and p.failure_reason='Checkout expired after 24 hours.' then 'EXPIRED' else p.status end, 'invoice_status', i.status, 'provider', case p.gateway when 'SAFEPAY' then 'Safepay (sandbox)' else 'Offline' end,
      'failure_reason', p.failure_reason) order by p.created_at desc)
    from (select * from private.billing_payments where organization_id = p_org order by created_at desc limit 25) p
    join private.billing_invoices i on i.id = p.invoice_id and not i.test_mode
    left join public.subscription_plans sp on sp.id = i.plan_id), '[]'::jsonb);
end$$;
