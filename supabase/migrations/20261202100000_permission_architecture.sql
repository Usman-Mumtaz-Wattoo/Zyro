-- Permission architecture (additive).
-- Single source of truth: public.permission_catalog + private.system_role_permissions.
-- The five legacy roles are seeded with EXACTLY their previous grants (see the
-- last definition in 20261124120000_subscription_foundation.sql, plus the
-- TypeScript-only staff.invite). Subscription entitlement and business-status
-- gates stay in public.has_permission and are untouched.
begin;

create table public.permission_catalog (
  key text primary key check (key ~ '^[a-z]+(\.[a-z_]+)+$'),
  category text not null check (length(category) between 2 and 40),
  label text not null check (length(label) between 2 and 80),
  description text not null default '' check (length(description) <= 240),
  -- Non-delegable permissions can never be granted to a custom role.
  delegable boolean not null default true
);
alter table public.permission_catalog enable row level security;
create policy permission_catalog_read on public.permission_catalog for select to authenticated using (true);
revoke all on public.permission_catalog from anon, authenticated;
grant select on public.permission_catalog to authenticated;

insert into public.permission_catalog(key, category, label, description, delegable) values
 ('pos.sell','Sales','Create sales','Use the POS terminal to ring up sales',true),
 ('sales.read','Sales','View sales','View invoices, payments and customers',true),
 ('sales.refund','Sales','Refund sales','Process full or partial refunds',true),
 ('catalog.write','Inventory','Manage products','Create and edit products and categories',true),
 ('inventory.write','Inventory','Manage inventory','Adjust, purchase and transfer stock',true),
 ('reports.read','Reports','View reports','View reports and stock movement history',true),
 ('profits.view','Reports','View costs and profit','See product cost prices and profit figures',true),
 ('audit.read','Administration','View audit log','View the business activity and audit log',true),
 ('staff.invite','Administration','Invite staff','Invite teammates (enforced by role: owners and managers)',false),
 ('staff.write','Administration','Manage team and roles','Change roles, permissions and team access (owner only)',false),
 ('settings.write','Administration','Manage business settings','Change business settings',true),
 ('tax.write','Administration','Manage tax settings','Change tax configuration',true);

-- Built-in roles. role_key is the legacy enum label or a built-in template.
create table private.system_role_permissions (
  role_key text not null check (role_key ~ '^[A-Z_]+$'),
  permission text not null references public.permission_catalog(key),
  primary key (role_key, permission)
);
revoke all on private.system_role_permissions from public, anon, authenticated;

insert into private.system_role_permissions(role_key, permission) values
 ('OWNER','pos.sell'),('OWNER','sales.read'),('OWNER','sales.refund'),('OWNER','catalog.write'),
 ('OWNER','inventory.write'),('OWNER','reports.read'),('OWNER','staff.write'),('OWNER','staff.invite'),
 ('OWNER','settings.write'),('OWNER','tax.write'),('OWNER','audit.read'),('OWNER','profits.view'),
 ('MANAGER','pos.sell'),('MANAGER','sales.read'),('MANAGER','sales.refund'),('MANAGER','catalog.write'),
 ('MANAGER','inventory.write'),('MANAGER','reports.read'),('MANAGER','tax.write'),('MANAGER','staff.invite'),
 ('MANAGER','profits.view'),
 ('CASHIER','pos.sell'),('CASHIER','sales.read'),
 ('INVENTORY_MANAGER','catalog.write'),('INVENTORY_MANAGER','inventory.write'),('INVENTORY_MANAGER','profits.view'),
 ('ACCOUNTANT','sales.read'),('ACCOUNTANT','reports.read'),('ACCOUNTANT','profits.view'),
 -- New built-in templates (assignable by the owner; stored on the membership).
 ('SUPERVISOR','pos.sell'),('SUPERVISOR','sales.read'),('SUPERVISOR','sales.refund'),('SUPERVISOR','reports.read'),
 ('PURCHASING_OFFICER','inventory.write'),('PURCHASING_OFFICER','profits.view');

create table public.organization_roles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (length(btrim(name)) between 2 and 60),
  description text not null default '' check (length(description) <= 240),
  active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index organization_roles_name_unique on public.organization_roles(organization_id, lower(btrim(name)));
create table public.organization_role_permissions (
  organization_id uuid not null,
  role_id uuid not null,
  permission text not null references public.permission_catalog(key),
  primary key (role_id, permission),
  foreign key (organization_id, role_id) references public.organization_roles(organization_id, id)
);
create index organization_role_permissions_org on public.organization_role_permissions(organization_id, role_id);
alter table public.organization_roles enable row level security;
alter table public.organization_role_permissions enable row level security;
revoke all on public.organization_roles, public.organization_role_permissions from anon, authenticated;
grant select on public.organization_roles, public.organization_role_permissions to authenticated;

-- A membership keeps its legacy enum role as a least-privilege floor. A custom
-- role or built-in template, when present, defines the effective permissions.
alter table public.organization_memberships
  add column role_key text check (role_key is null or role_key ~ '^[A-Z_]+$'),
  add column custom_role_id uuid,
  add constraint membership_role_pointer check (role_key is null or custom_role_id is null),
  add constraint membership_custom_role_fk foreign key (organization_id, custom_role_id)
    references public.organization_roles(organization_id, id);
create index membership_custom_role on public.organization_memberships(organization_id, custom_role_id) where custom_role_id is not null;

-- Legacy direct writes (add_staff_member upsert) reset any stale role pointer.
create function private.reset_membership_role_pointer() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.role is distinct from old.role
     and new.role_key is not distinct from old.role_key
     and new.custom_role_id is not distinct from old.custom_role_id then
    new.role_key := null; new.custom_role_id := null;
  end if;
  return new;
end $$;
create trigger membership_role_pointer_reset before update of role on public.organization_memberships
  for each row execute function private.reset_membership_role_pointer();

-- Caller's own permissions only. Inactive members, unknown orgs and inactive
-- custom roles resolve to the empty set.
create function private.effective_permissions(p_organization_id uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when m.custom_role_id is not null then (
        select array_agg(rp.permission order by rp.permission)
        from public.organization_roles r
        join public.organization_role_permissions rp on rp.role_id = r.id and rp.organization_id = r.organization_id
        where r.id = m.custom_role_id and r.organization_id = m.organization_id and r.active)
      else (
        select array_agg(s.permission order by s.permission)
        from private.system_role_permissions s
        where s.role_key = coalesce(m.role_key, m.role::text))
    end
    from public.organization_memberships m
    where m.organization_id = p_organization_id and m.user_id = (select auth.uid()) and m.active
  ), '{}'::text[]);
$$;
revoke all on function private.effective_permissions(uuid) from public, anon;
grant execute on function private.effective_permissions(uuid) to authenticated;

-- Redefine only the permission lookup that has_permission and five RLS
-- policies already call, so every existing call site keeps working.
create or replace function private.subscription_role_permission(p_organization_id uuid, p_permission text)
returns boolean language sql stable security invoker set search_path = '' as $$
  select coalesce(p_permission = any(private.effective_permissions(p_organization_id)), false)
$$;

-- Cost visibility: the four legacy roles keep access; profits.view extends it.
drop policy product_cost_read on public.product_costs;
create policy product_cost_read on public.product_costs for select to authenticated
  using (private.current_org_role(organization_id) in ('OWNER','MANAGER','INVENTORY_MANAGER','ACCOUNTANT')
         or public.has_permission(organization_id, 'profits.view'));

create policy organization_roles_read on public.organization_roles for select to authenticated
  using (public.has_permission(organization_id, 'staff.write'));
create policy organization_role_permissions_read on public.organization_role_permissions for select to authenticated
  using (public.has_permission(organization_id, 'staff.write'));

-- The caller's access summary used by the server to build navigation and gates.
create function public.my_access(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.organization_memberships; v_label text;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select * into m from public.organization_memberships
   where organization_id = p_organization_id and user_id = auth.uid() and active;
  if not found then raise exception 'Business access denied' using errcode = '42501'; end if;
  v_label := case
    when m.custom_role_id is not null then (select r.name from public.organization_roles r where r.id = m.custom_role_id)
    else initcap(replace(lower(coalesce(m.role_key, m.role::text)), '_', ' ')) end;
  return jsonb_build_object('role', m.role::text, 'role_key', coalesce(m.role_key, m.role::text),
    'custom_role_id', m.custom_role_id, 'role_label', coalesce(v_label, 'Member'),
    'permissions', to_jsonb(private.effective_permissions(p_organization_id)));
end $$;
revoke all on function public.my_access(uuid) from public, anon;
grant execute on function public.my_access(uuid) to authenticated;

commit;
