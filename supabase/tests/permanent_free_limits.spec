# PostgreSQL isolationtester fixture. Disposable test database ONLY.
# This is not executed by npm test and must never run against production.
setup
{
  insert into auth.users(id,email) values
    ('66666666-0000-4000-8000-000000000001','free-quota-owner@example.invalid'),
    ('66666666-0000-4000-8000-000000000004','free-quota-a@example.invalid'),
    ('66666666-0000-4000-8000-000000000005','free-quota-b@example.invalid');
  insert into public.organizations(id,name,created_by)
    values('66666666-0000-4000-8000-000000000002','Free quota fixture','66666666-0000-4000-8000-000000000001');
  insert into public.subscription_plans(id,name,plan_type,monthly_price_minor,yearly_price_minor,active)
    values('66666666-0000-4000-8000-000000000003','Free quota','FREE',0,0,true);
  insert into public.plan_features(plan_id,feature,enabled,limit_value) values
    ('66666666-0000-4000-8000-000000000003','branches',true,1),
    ('66666666-0000-4000-8000-000000000003','staff',true,1),
    ('66666666-0000-4000-8000-000000000003','products',true,1);
  insert into public.organization_subscriptions(organization_id,plan_id,status,billing_interval)
    values('66666666-0000-4000-8000-000000000002','66666666-0000-4000-8000-000000000003','ACTIVE','FREE');
}
teardown
{
  delete from public.branches where organization_id='66666666-0000-4000-8000-000000000002';
  delete from public.products where organization_id='66666666-0000-4000-8000-000000000002';
  delete from public.organization_memberships where organization_id='66666666-0000-4000-8000-000000000002';
  delete from public.subscription_events where organization_id='66666666-0000-4000-8000-000000000002';
  delete from public.organization_subscriptions where organization_id='66666666-0000-4000-8000-000000000002';
  delete from public.subscription_plans where id='66666666-0000-4000-8000-000000000003';
  delete from public.organizations where id='66666666-0000-4000-8000-000000000002';
  delete from auth.users where id in
    ('66666666-0000-4000-8000-000000000001','66666666-0000-4000-8000-000000000004','66666666-0000-4000-8000-000000000005');
}
session "first"
step "a_begin" { begin; }
step "a_branch" { insert into public.branches(organization_id,name) values('66666666-0000-4000-8000-000000000002','A'); }
step "a_staff" { insert into public.organization_memberships(organization_id,user_id,role) values('66666666-0000-4000-8000-000000000002','66666666-0000-4000-8000-000000000004','CASHIER'); }
step "a_product" { insert into public.products(organization_id,name,sku,selling_price_minor) values('66666666-0000-4000-8000-000000000002','A','FREE-QA',100); }
step "a_commit" { commit; }
session "second"
step "b_begin" { begin isolation level repeatable read; }
step "b_begin_rc" { begin isolation level read committed; }
step "b_snapshot" { select count(*) from public.branches where organization_id='66666666-0000-4000-8000-000000000002'; }
step "b_branch" { insert into public.branches(organization_id,name) values('66666666-0000-4000-8000-000000000002','B'); }
step "b_staff" { insert into public.organization_memberships(organization_id,user_id,role) values('66666666-0000-4000-8000-000000000002','66666666-0000-4000-8000-000000000005','CASHIER'); }
step "b_product" { insert into public.products(organization_id,name,sku,selling_price_minor) values('66666666-0000-4000-8000-000000000002','B','FREE-QB',100); }
step "b_end" { rollback; }
step "check_branch" { select count(*)=1 as quota_preserved from public.branches where organization_id='66666666-0000-4000-8000-000000000002'; }
step "check_staff" { select count(*)=1 as quota_preserved from public.organization_memberships where organization_id='66666666-0000-4000-8000-000000000002'; }
step "check_product" { select count(*)=1 as quota_preserved from public.products where organization_id='66666666-0000-4000-8000-000000000002'; }
permutation "a_begin" "b_begin" "b_snapshot" "a_branch" "b_branch" "a_commit" "b_end" "check_branch"
permutation "a_begin" "b_begin_rc" "b_snapshot" "a_branch" "b_branch" "a_commit" "b_end" "check_branch"
permutation "a_begin" "b_begin" "b_snapshot" "a_staff" "b_staff" "a_commit" "b_end" "check_staff"
permutation "a_begin" "b_begin_rc" "b_snapshot" "a_staff" "b_staff" "a_commit" "b_end" "check_staff"
permutation "a_begin" "b_begin" "b_snapshot" "a_product" "b_product" "a_commit" "b_end" "check_product"
permutation "a_begin" "b_begin_rc" "b_snapshot" "a_product" "b_product" "a_commit" "b_end" "check_product"
