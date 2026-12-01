-- New POS SaaS V2 project only. Never apply to an existing POS database.
begin;

create type public.organization_role as enum ('OWNER','MANAGER','CASHIER','INVENTORY_MANAGER','ACCOUNTANT');

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 120),
  currency text not null default 'PKR' check (currency = 'PKR'),
  created_by uuid not null unique references auth.users(id),
  created_at timestamptz not null default now()
);
create table public.branches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (length(btrim(name)) between 2 and 120),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (organization_id,id),
  unique (organization_id,name)
);
create table public.organization_memberships (
  organization_id uuid not null references public.organizations(id),
  user_id uuid not null references auth.users(id),
  role public.organization_role not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (organization_id,user_id)
);
create index membership_user_lookup on public.organization_memberships(user_id,organization_id) where active;
create table public.branch_memberships (
  organization_id uuid not null,
  branch_id uuid not null,
  user_id uuid not null,
  primary key (branch_id,user_id),
  foreign key (organization_id,branch_id) references public.branches(organization_id,id),
  foreign key (organization_id,user_id) references public.organization_memberships(organization_id,user_id)
);
create index branch_membership_user_lookup on public.branch_memberships(user_id,organization_id,branch_id);

-- Definer helpers prevent membership-policy recursion. They return only the
-- authenticated caller's permissions, never arbitrary users' membership data.
create function public.current_org_role(p_organization_id uuid)
returns public.organization_role language sql stable security definer set search_path = '' as $$
  select m.role from public.organization_memberships m
  where m.organization_id=p_organization_id and m.user_id=(select auth.uid()) and m.active;
$$;
create function public.can_access_branch(p_organization_id uuid,p_branch_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.branches b
    join public.organization_memberships m on m.organization_id=b.organization_id
    where b.id=p_branch_id and b.organization_id=p_organization_id and b.active
      and m.user_id=(select auth.uid()) and m.active
      and (m.role='OWNER' or exists (
        select 1 from public.branch_memberships bm
        where bm.organization_id=b.organization_id and bm.branch_id=b.id and bm.user_id=m.user_id
      ))
  );
$$;

create table public.tax_configurations (
  organization_id uuid primary key references public.organizations(id),
  cash_basis_points integer not null default 1600 check (cash_basis_points between 0 and 10000),
  card_basis_points integer not null default 800 check (card_basis_points between 0 and 10000),
  invoice_charge_minor bigint not null default 100 check (invoice_charge_minor between 0 and 999999999999),
  updated_at timestamptz not null default now()
);
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (length(btrim(name)) between 1 and 80),
  unique (organization_id,id),
  unique (organization_id,name)
);
create table public.products (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  category_id uuid,
  name text not null check (length(btrim(name)) between 1 and 160),
  sku text not null check (length(btrim(sku)) between 1 and 80),
  barcode text check (length(barcode) between 1 and 80),
  selling_price_minor bigint not null check (selling_price_minor between 0 and 999999999999),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (organization_id,id),
  unique (organization_id,sku),
  unique (organization_id,barcode),
  foreign key (organization_id,category_id) references public.categories(organization_id,id)
);
create index products_catalog_lookup on public.products(organization_id,name) where active;
-- Cost information is deliberately separated from the cashier-readable catalog.
create table public.product_costs (
  organization_id uuid not null,
  product_id uuid not null,
  cost_price_minor bigint not null check (cost_price_minor between 0 and 999999999999),
  primary key (organization_id,product_id),
  foreign key (organization_id,product_id) references public.products(organization_id,id)
);
create table public.inventory (
  organization_id uuid not null,
  branch_id uuid not null,
  product_id uuid not null,
  quantity bigint not null default 0 check (quantity between 0 and 1000000000),
  low_stock_threshold bigint not null default 5 check (low_stock_threshold>=0),
  primary key (branch_id,product_id),
  foreign key (organization_id,branch_id) references public.branches(organization_id,id),
  foreign key (organization_id,product_id) references public.products(organization_id,id)
);
create index inventory_org_lookup on public.inventory(organization_id,branch_id);
create table public.audit_logs (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id),
  actor_id uuid not null references auth.users(id),
  action text not null,
  entity_id uuid not null,
  created_at timestamptz not null default now()
);
create index audit_org_date on public.audit_logs(organization_id,created_at desc);

alter table public.organizations enable row level security;
alter table public.branches enable row level security;
alter table public.organization_memberships enable row level security;
alter table public.branch_memberships enable row level security;
alter table public.tax_configurations enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_costs enable row level security;
alter table public.inventory enable row level security;
alter table public.audit_logs enable row level security;

create policy org_read on public.organizations for select to authenticated
  using (public.current_org_role(id) is not null);
create policy branch_read on public.branches for select to authenticated
  using (public.can_access_branch(organization_id,id));
create policy membership_read on public.organization_memberships for select to authenticated
  using (user_id=(select auth.uid()) or public.current_org_role(organization_id)='OWNER');
create policy branch_membership_read on public.branch_memberships for select to authenticated
  using (user_id=(select auth.uid()) or public.current_org_role(organization_id)='OWNER');
create policy tax_read on public.tax_configurations for select to authenticated
  using (public.current_org_role(organization_id) is not null);
create policy category_read on public.categories for select to authenticated
  using (public.current_org_role(organization_id) is not null);
create policy product_read on public.products for select to authenticated
  using (public.current_org_role(organization_id) is not null);
create policy product_cost_read on public.product_costs for select to authenticated
  using (public.current_org_role(organization_id) in ('OWNER','MANAGER','INVENTORY_MANAGER','ACCOUNTANT'));
create policy inventory_read on public.inventory for select to authenticated
  using (public.can_access_branch(organization_id,branch_id));
create policy audit_read on public.audit_logs for select to authenticated
  using (public.current_org_role(organization_id)='OWNER');

-- No direct INSERT/UPDATE/DELETE grants. Mutations must use authorized atomic RPCs.
revoke all on public.organizations, public.branches, public.organization_memberships,
  public.branch_memberships, public.tax_configurations, public.categories, public.products,
  public.product_costs, public.inventory, public.audit_logs from anon, authenticated;
grant select on public.organizations, public.branches, public.organization_memberships,
  public.branch_memberships, public.tax_configurations, public.categories, public.products,
  public.product_costs, public.inventory, public.audit_logs to authenticated;

-- The bootstrap needs definer privileges because the owner has no membership yet.
-- Unique created_by makes concurrent/retried onboarding return one organization.
-- Initial MVP permits a user to create one business; invitations can add memberships.
create function public.create_business(p_name text,p_branch_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_org uuid;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_name is null or length(btrim(p_name)) not between 2 and 120
     or p_branch_name is null or length(btrim(p_branch_name)) not between 2 and 120 then
    raise exception 'Invalid business or branch name' using errcode='22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user::text,0));
  select id into v_org from public.organizations where created_by=v_user;
  if v_org is not null then
    if public.current_org_role(v_org) is distinct from 'OWNER'::public.organization_role then
      raise exception 'Owner access required' using errcode='42501';
    end if;
    return v_org;
  end if;
  insert into public.organizations(name,created_by) values(btrim(p_name),v_user) returning id into v_org;
  insert into public.organization_memberships(organization_id,user_id,role) values(v_org,v_user,'OWNER');
  insert into public.branches(organization_id,name) values(v_org,btrim(p_branch_name));
  insert into public.tax_configurations(organization_id) values(v_org);
  insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(v_org,v_user,'business.created',v_org);
  return v_org;
end;
$$;
revoke all on function public.current_org_role(uuid), public.can_access_branch(uuid,uuid), public.create_business(text,text) from public,anon;
grant execute on function public.current_org_role(uuid), public.can_access_branch(uuid,uuid), public.create_business(text,text) to authenticated;
commit;


