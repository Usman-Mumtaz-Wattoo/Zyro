-- Run only against a disposable NEW Supabase test database after migration.
-- Self-contained assertions; all fixtures roll back. Not executed yet.
begin;
insert into auth.users(id,email) values
  ('10000000-0000-0000-0000-000000000001','owner-a@example.invalid'),
  ('10000000-0000-0000-0000-000000000002','owner-b@example.invalid'),
  ('10000000-0000-0000-0000-000000000003','cashier-a@example.invalid');

set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
select public.create_business('Business A','Branch A');
select public.create_business('Business A','Branch A');
do $$ begin
  if (select count(*) from public.organizations) <> 1 then raise exception 'Onboarding retry created duplicate business'; end if;
  if (select count(*) from public.branches) <> 1 then raise exception 'Onboarding retry created duplicate branch'; end if;
  if (select count(*) from public.tax_configurations) <> 1 then raise exception 'Tax settings missing'; end if;
end $$;

select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
do $$ begin
  if exists(select 1 from public.organizations) then raise exception 'Cross-tenant organization leak'; end if;
  if exists(select 1 from public.branches) then raise exception 'Cross-tenant branch leak'; end if;
  if exists(select 1 from public.organization_memberships) then raise exception 'Cross-tenant membership leak'; end if;
end $$;
select public.create_business('Business B','Branch B');
do $$ begin
  if (select count(*) from public.organizations) <> 1 then raise exception 'Tenant isolation failed'; end if;
  begin
    update public.organization_memberships set role='OWNER';
    raise exception 'Direct role escalation was allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

insert into public.organization_memberships(organization_id,user_id,role)
select id,'10000000-0000-0000-0000-000000000003','CASHIER'
from public.organizations where created_by='10000000-0000-0000-0000-000000000001';

set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',true);
do $$ begin
  if (select count(*) from public.organizations) <> 1 then raise exception 'Cashier organization access failed'; end if;
  if exists(select 1 from public.branches) then raise exception 'Unassigned cashier gained branch access'; end if;
end $$;
reset role;
insert into public.branch_memberships(organization_id,branch_id,user_id)
select organization_id,id,'10000000-0000-0000-0000-000000000003' from public.branches where name='Branch A';
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',true);
do $$ begin
  if (select count(*) from public.branches) <> 1 then raise exception 'Assigned cashier branch access failed'; end if;
  if exists(select 1 from public.audit_logs) then raise exception 'Cashier gained audit access'; end if;
end $$;
reset role;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
  begin
    perform public.create_business('Anonymous','Branch');
    raise exception 'Anonymous onboarding was allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
