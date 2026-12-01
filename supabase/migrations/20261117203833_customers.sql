begin;
create table public.customers(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 full_name text not null check(length(btrim(full_name)) between 2 and 160),
 phone text check(phone is null or length(phone) between 3 and 32),
 email text check(email is null or length(email) between 3 and 254),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(organization_id,id),unique(organization_id,phone),unique(organization_id,email));
create index customers_name_search on public.customers(organization_id,full_name);
alter table public.customers enable row level security;
create policy customer_read on public.customers for select to authenticated using(public.has_permission(organization_id,'sales.read'));
revoke all on public.customers from anon,authenticated;grant select on public.customers to authenticated;
alter table public.sales add column customer_id uuid;
alter table public.sales add constraint sales_customer_tenant_fk foreign key(organization_id,customer_id) references public.customers(organization_id,id);

create function public.save_customer(p_organization_id uuid,p_customer_id uuid,p_full_name text,p_phone text,p_email text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;v_user uuid:=auth.uid();
begin
 if v_user is null or not public.has_permission(p_organization_id,'sales.read') then raise exception 'Customer access denied' using errcode='42501';end if;
 if p_full_name is null or length(btrim(p_full_name)) not between 2 and 160 or (p_phone is not null and length(btrim(p_phone)) not between 3 and 32) or (p_email is not null and length(btrim(p_email)) not between 3 and 254) then raise exception 'Invalid customer details' using errcode='22023';end if;
 if p_customer_id is null then insert into public.customers(organization_id,full_name,phone,email) values(p_organization_id,btrim(p_full_name),nullif(btrim(p_phone),''),nullif(lower(btrim(p_email)),'')) returning id into v_id;
 else update public.customers set full_name=btrim(p_full_name),phone=nullif(btrim(p_phone),''),email=nullif(lower(btrim(p_email)),'') ,updated_at=now() where organization_id=p_organization_id and id=p_customer_id returning id into v_id;
  if v_id is null then raise exception 'Customer not found' using errcode='22023';end if;
 end if;
 insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,v_user,case when p_customer_id is null then 'customer.created' else 'customer.updated' end,v_id);
 return v_id;
end $$;
revoke all on function public.save_customer(uuid,uuid,text,text,text) from public,anon;
grant execute on function public.save_customer(uuid,uuid,text,text,text) to authenticated;
commit;


