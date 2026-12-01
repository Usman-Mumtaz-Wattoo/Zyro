begin;
create table public.subscription_plans (
 id uuid primary key default gen_random_uuid(), name text not null check(length(btrim(name)) between 1 and 120),
 description text not null default '', monthly_price_minor bigint check(monthly_price_minor>=0),
 yearly_price_minor bigint check(yearly_price_minor>=0), currency text not null default 'PKR' check(currency ~ '^[A-Z]{3}$'),
 active boolean not null default false, display_order integer not null default 0,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.plan_features (
 plan_id uuid references public.subscription_plans(id) on delete cascade,
 feature text check(feature in ('pos','catalog','inventory','purchasing','branches','staff','products')),
 enabled boolean not null default true, limit_value integer check(limit_value>=0), primary key(plan_id,feature)
);
create table public.trial_configuration (
 singleton boolean primary key default true check(singleton), enabled boolean not null default false,
 duration_days integer not null default 14 check(duration_days between 1 and 365),
 plan_id uuid references public.subscription_plans(id), updated_at timestamptz not null default now(),
 check(not enabled or plan_id is not null)
);
insert into public.trial_configuration(singleton) values(true);
create table public.organization_subscriptions (
 organization_id uuid primary key references public.organizations(id),
 plan_id uuid not null references public.subscription_plans(id),
 status text not null check(status in ('TRIALING','ACTIVE','PAST_DUE','CANCELLED','EXPIRED','SUSPENDED')),
 billing_interval text not null default 'MONTHLY' check(billing_interval in ('MONTHLY','YEARLY')),
 trial_start timestamptz not null, trial_end timestamptz not null check(trial_end>trial_start),
 period_start timestamptz, period_end timestamptz, renewal_at timestamptz, cancelled_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(status not in ('ACTIVE','PAST_DUE') or (period_start is not null and period_end is not null and period_end>period_start))
);
create index subscription_expiry on public.organization_subscriptions(status,trial_end,period_end);
create index subscription_plan_lookup on public.organization_subscriptions(plan_id);
create table public.subscription_events (
 id bigint generated always as identity primary key,
 organization_id uuid not null references public.organization_subscriptions(organization_id),
 actor_id uuid references auth.users(id), event text not null,
 previous_status text, status text not null, created_at timestamptz not null default now()
);
create index subscription_event_history on public.subscription_events(organization_id,created_at desc);

create function private.subscription_admin() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((public.zyro_owner_session()->>'mfa')::boolean,false)
$$;
revoke all on function private.subscription_admin() from public,anon;
grant execute on function private.subscription_admin() to authenticated;
do $$declare t text; begin
 foreach t in array array['subscription_plans','plan_features','trial_configuration','organization_subscriptions','subscription_events'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy platform_read on public.%I for select to authenticated using(private.subscription_admin())',t);
 end loop;
end$$;
create policy plan_read on public.subscription_plans for select to authenticated using(active or exists(select 1 from public.organization_subscriptions s where s.plan_id=id));
create policy feature_read on public.plan_features for select to authenticated using(exists(select 1 from public.subscription_plans p where p.id=plan_id));
create policy tenant_subscription on public.organization_subscriptions for select to authenticated using(private.current_org_role(organization_id)='OWNER');
create policy tenant_events on public.subscription_events for select to authenticated using(private.current_org_role(organization_id)='OWNER');

create function private.subscription_event() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
 insert into public.subscription_events(organization_id,actor_id,event,status) values(new.organization_id,auth.uid(),'TRIAL_STARTED',new.status);
 elsif old.status is distinct from new.status or old.plan_id is distinct from new.plan_id or old.period_end is distinct from new.period_end then
 insert into public.subscription_events(organization_id,actor_id,event,previous_status,status)
 values(new.organization_id,auth.uid(),case when old.plan_id<>new.plan_id then 'PLAN_CHANGED' when old.period_end is distinct from new.period_end then 'PERIOD_CHANGED' else new.status end,old.status,new.status);
 end if;
 return new;
end$$;
create trigger subscription_history after insert or update on public.organization_subscriptions for each row execute function private.subscription_event();

create function private.start_trial(p_org uuid) returns void language plpgsql security definer set search_path='' as $$
declare c public.trial_configuration; begin
 select * into c from public.trial_configuration where singleton;
 if not found then raise exception 'Trial configuration is missing'; end if;
 if not c.enabled then return; end if;
 if not exists(select 1 from public.subscription_plans where id=c.plan_id and active) then raise exception 'Trial plan requires configuration'; end if;
 insert into public.organization_subscriptions(organization_id,plan_id,status,trial_start,trial_end)
 values(p_org,c.plan_id,'TRIALING',now(),now()+make_interval(days=>c.duration_days)) on conflict(organization_id) do nothing;
end$$;
-- The first owner membership is inserted within the existing onboarding transaction.
create function private.onboard_trial() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.role='OWNER' and exists(select 1 from public.organizations where id=new.organization_id and created_by=new.user_id)
 then perform private.start_trial(new.organization_id); end if;
 return new;
end$$;
create trigger onboard_subscription after insert on public.organization_memberships for each row execute function private.onboard_trial();

create function public.enroll_organization_trial(p_org uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.subscription_admin() then raise exception 'Platform owner required' using errcode='42501'; end if;
 perform 1 from public.organizations where id=p_org for update;
 if not found then raise exception 'Business not found'; end if;
 if not exists(select 1 from public.trial_configuration where enabled) then raise exception 'Configure trials first'; end if;
 perform private.start_trial(p_org);
end$$;
revoke all on function public.enroll_organization_trial(uuid) from public,anon;
grant execute on function public.enroll_organization_trial(uuid) to authenticated;

create function private.entitled(p_org uuid,p_feature text) returns boolean language plpgsql stable security definer set search_path='' as $$
declare s public.organization_subscriptions; begin
 select * into s from public.organization_subscriptions where organization_id=p_org;
 -- Existing/un-enrolled businesses retain their current service during rollout.
 if not found then return true; end if;
 if not ((s.status='TRIALING' and s.trial_end>now()) or (s.status='ACTIVE' and s.period_end>now())) then return false; end if;
 return exists(select 1 from public.plan_features where plan_id=s.plan_id and feature=p_feature and enabled);
end$$;
-- Preserve the current RBAC map and add entitlements at the existing permission boundary.
create function private.subscription_role_permission(p_organization_id uuid,p_permission text)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce(case private.current_org_role(p_organization_id)
 when 'OWNER' then p_permission=any(array['pos.sell','sales.read','sales.refund','catalog.write','inventory.write','reports.read','staff.write','settings.write','tax.write'])
 when 'MANAGER' then p_permission=any(array['pos.sell','sales.read','sales.refund','catalog.write','inventory.write','reports.read','tax.write'])
 when 'CASHIER' then p_permission=any(array['pos.sell','sales.read'])
 when 'INVENTORY_MANAGER' then p_permission=any(array['catalog.write','inventory.write'])
 when 'ACCOUNTANT' then p_permission=any(array['sales.read','reports.read']) else false end,false)
$$;
revoke all on function private.subscription_role_permission(uuid,text) from public,anon;
grant execute on function private.subscription_role_permission(uuid,text) to authenticated;
create or replace function public.has_permission(p_organization_id uuid,p_permission text)
returns boolean language sql stable security invoker set search_path='' as $$
 select private.subscription_role_permission(p_organization_id,p_permission)
 and case p_permission when 'pos.sell' then private.entitled(p_organization_id,'pos')
 when 'catalog.write' then private.entitled(p_organization_id,'catalog')
 when 'inventory.write' then private.entitled(p_organization_id,'inventory') else true end
$$;
grant execute on function private.entitled(uuid,text) to authenticated;

-- Preserve pre-subscription read permissions, including inventory history.
alter policy suppliers_read on public.suppliers using(private.subscription_role_permission(organization_id,'inventory.write'));
alter policy purchase_orders_read on public.purchase_orders using(private.can_access_branch(organization_id,branch_id) and private.subscription_role_permission(organization_id,'inventory.write'));
alter policy purchase_items_read on public.purchase_order_items using(private.can_access_branch(organization_id,branch_id) and private.subscription_role_permission(organization_id,'inventory.write'));
alter policy transfers_read on public.inventory_transfers using(private.can_access_branch(organization_id,source_branch_id) and private.can_access_branch(organization_id,destination_branch_id) and private.subscription_role_permission(organization_id,'inventory.write'));
alter policy movements_read on public.inventory_movements using(private.can_access_branch(organization_id,branch_id) and (private.subscription_role_permission(organization_id,'inventory.write') or private.subscription_role_permission(organization_id,'reports.read')));

-- Count limits inside the write transaction, serialized by the organization row.
create function private.subscription_limit() returns trigger language plpgsql security definer set search_path='' as $$
declare s public.organization_subscriptions; f public.plan_features; used bigint; begin
 perform 1 from public.organizations where id=new.organization_id for update;
 -- Version the serialization row so REPEATABLE READ also rejects stale writers.
 update public.organization_subscriptions set updated_at=updated_at
 where organization_id=new.organization_id returning * into s;
 if not found then return new; end if;
 if tg_op='UPDATE' and (not new.active or old.active) then return new; end if;
 -- Initial owner creation is part of trial bootstrap and counts toward staff limit.
 if tg_table_name='organization_memberships' and to_jsonb(new)->>'role'='OWNER' and tg_op='INSERT' then return new; end if;
 if not private.entitled(new.organization_id,tg_argv[0]) then raise exception 'Subscription does not permit this operation' using errcode='42501'; end if;
 select * into f from public.plan_features where plan_id=s.plan_id and feature=tg_argv[0];
 if f.limit_value is not null then
 execute format('select count(*) from public.%I where organization_id=$1 and active',tg_table_name) into used using new.organization_id;
 if used>=f.limit_value then raise exception 'Subscription limit reached' using errcode='42501'; end if;
 end if;
 return new;
end$$;
create trigger subscription_branch_limit before insert or update on public.branches for each row execute function private.subscription_limit('branches');
create trigger subscription_staff_limit before insert or update on public.organization_memberships for each row execute function private.subscription_limit('staff');
create trigger subscription_product_limit before insert or update on public.products for each row execute function private.subscription_limit('products');
create function private.purchase_entitlement() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not private.entitled(new.organization_id,'purchasing') then raise exception 'Purchasing is unavailable for this subscription' using errcode='42501'; end if;
 return new;
end$$;
create trigger subscription_purchasing before insert or update on public.purchase_orders for each row execute function private.purchase_entitlement();

create function public.save_subscription_plan(p_id uuid,p_name text,p_description text,p_monthly bigint,p_yearly bigint,p_currency text,p_active boolean,p_order integer,p_features jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid; item record; begin
 if not private.subscription_admin() then raise exception 'Platform owner required' using errcode='42501'; end if;
 if jsonb_typeof(p_features) is distinct from 'object' then raise exception 'Invalid features'; end if;
 if p_id is null then
 insert into public.subscription_plans(name,description,monthly_price_minor,yearly_price_minor,currency,active,display_order)
 values(p_name,p_description,p_monthly,p_yearly,p_currency,p_active,p_order) returning id into result;
 else
 update public.subscription_plans set name=p_name,description=p_description,monthly_price_minor=p_monthly,yearly_price_minor=p_yearly,currency=p_currency,active=p_active,display_order=p_order,updated_at=now() where id=p_id returning id into result;
 if result is null then raise exception 'Plan not found'; end if;
 end if;
 delete from public.plan_features where plan_id=result;
 for item in select * from jsonb_each(p_features) loop
 insert into public.plan_features(plan_id,feature,enabled,limit_value) values(result,item.key,(item.value->>'enabled')::boolean,(item.value->>'limit')::integer);
 end loop;
 return result;
end$$;
create function public.configure_trial(p_days integer,p_plan uuid,p_enabled boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.subscription_admin() then raise exception 'Platform owner required' using errcode='42501'; end if;
 if p_enabled and not exists(select 1 from public.subscription_plans where id=p_plan and active) then raise exception 'Choose an active plan'; end if;
 update public.trial_configuration set duration_days=p_days,plan_id=p_plan,enabled=p_enabled,updated_at=now() where singleton;
 if not found then raise exception 'Trial configuration is missing'; end if;
end$$;
create function private.subscription_transition_allowed(p_from text,p_to text,p_trial_end timestamptz,p_period_end timestamptz)
returns boolean language sql stable set search_path='' as $$
 select coalesce(p_from=p_to or
 ((p_to in ('CANCELLED','SUSPENDED') and p_from in ('TRIALING','ACTIVE','PAST_DUE')) or
 (p_to='EXPIRED' and ((p_from='TRIALING' and p_trial_end<=now()) or (p_from in ('ACTIVE','PAST_DUE') and p_period_end<=now())))),false)
$$;
revoke all on function private.subscription_transition_allowed(text,text,timestamptz,timestamptz) from public,anon,authenticated;
create function public.transition_subscription(p_org uuid,p_status text) returns void language plpgsql security definer set search_path='' as $$
declare s public.organization_subscriptions; begin
 if not private.subscription_admin() then raise exception 'Platform owner required' using errcode='42501'; end if;
 select * into s from public.organization_subscriptions where organization_id=p_org for update;
 if not found then raise exception 'Subscription not found'; end if;
 if s.status=p_status then return; end if;
 if not private.subscription_transition_allowed(s.status,p_status,s.trial_end,s.period_end) then
 raise exception 'Invalid subscription transition'; end if;
 update public.organization_subscriptions set status=p_status,updated_at=now(),cancelled_at=case when p_status='CANCELLED' then now() else cancelled_at end where organization_id=p_org;
end$$;
-- Scheduler-only operation. No tenant or frontend may activate or renew subscriptions.
create function public.expire_subscriptions() returns integer language plpgsql security definer set search_path='' as $$
declare n integer; begin
 update public.organization_subscriptions set status='EXPIRED',updated_at=now()
 where (status='TRIALING' and trial_end<=now()) or (status in ('ACTIVE','PAST_DUE') and period_end<=now());
 get diagnostics n=row_count; return n;
end$$;
revoke all on function public.expire_subscriptions() from public,anon,authenticated;
grant execute on function public.expire_subscriptions() to service_role;
revoke all on function private.start_trial(uuid),private.subscription_event(),private.onboard_trial(),private.subscription_limit(),private.purchase_entitlement() from public,anon,authenticated;
revoke all on function private.entitled(uuid,text) from public,anon;
revoke all on function public.save_subscription_plan(uuid,text,text,bigint,bigint,text,boolean,integer,jsonb),public.configure_trial(integer,uuid,boolean),public.transition_subscription(uuid,text) from public,anon;
grant execute on function public.save_subscription_plan(uuid,text,text,bigint,bigint,text,boolean,integer,jsonb),public.configure_trial(integer,uuid,boolean),public.transition_subscription(uuid,text) to authenticated;
commit;
