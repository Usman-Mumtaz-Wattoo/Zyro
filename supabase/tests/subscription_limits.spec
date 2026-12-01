# PostgreSQL isolationtester fixture. Staging only; not executed locally.
# Run on a disposable staging test database after migration review.
setup
{
  insert into auth.users(id,email) values('55555555-0000-4000-8000-000000000001','quota-test@example.invalid');
  insert into auth.users(id,email) values('55555555-0000-4000-8000-000000000004','quota-staff-a@example.invalid'),('55555555-0000-4000-8000-000000000005','quota-staff-b@example.invalid');
  insert into public.organizations(id,name,created_by) values('55555555-0000-4000-8000-000000000002','Quota test','55555555-0000-4000-8000-000000000001');
  insert into public.subscription_plans(id,name) values('55555555-0000-4000-8000-000000000003','Quota fixture');
  insert into public.plan_features(plan_id,feature,enabled,limit_value) values('55555555-0000-4000-8000-000000000003','branches',true,1);
  insert into public.plan_features(plan_id,feature,enabled,limit_value) values('55555555-0000-4000-8000-000000000003','staff',true,1),('55555555-0000-4000-8000-000000000003','products',true,1);
  insert into public.organization_subscriptions(organization_id,plan_id,status,trial_start,trial_end)
  values('55555555-0000-4000-8000-000000000002','55555555-0000-4000-8000-000000000003','TRIALING',now(),now()+interval '1 day');
}
teardown
{
  delete from public.branches where organization_id='55555555-0000-4000-8000-000000000002';
  delete from public.products where organization_id='55555555-0000-4000-8000-000000000002';
  delete from public.organization_memberships where organization_id='55555555-0000-4000-8000-000000000002';
  delete from public.subscription_events where organization_id='55555555-0000-4000-8000-000000000002';
  delete from public.organization_subscriptions where organization_id='55555555-0000-4000-8000-000000000002';
  delete from public.subscription_plans where id='55555555-0000-4000-8000-000000000003';
  delete from public.organizations where id='55555555-0000-4000-8000-000000000002';
  delete from auth.users where id='55555555-0000-4000-8000-000000000001';
  delete from auth.users where id in ('55555555-0000-4000-8000-000000000004','55555555-0000-4000-8000-000000000005');
}
session "first"
step "a_begin" { begin; }
step "a_insert" { insert into public.branches(organization_id,name) values('55555555-0000-4000-8000-000000000002','A'); }
step "a_staff" { insert into public.organization_memberships(organization_id,user_id,role) values('55555555-0000-4000-8000-000000000002','55555555-0000-4000-8000-000000000004','CASHIER'); }
step "a_product" { insert into public.products(organization_id,name,sku,selling_price_minor) values('55555555-0000-4000-8000-000000000002','A','QUOTA-A',100); }
step "a_commit" { commit; }
session "second"
step "b_begin" { begin isolation level repeatable read; }
step "b_begin_rc" { begin isolation level read committed; }
step "b_snapshot" { select count(*) from public.branches where organization_id='55555555-0000-4000-8000-000000000002'; }
step "b_insert" { insert into public.branches(organization_id,name) values('55555555-0000-4000-8000-000000000002','B'); }
step "b_staff" { insert into public.organization_memberships(organization_id,user_id,role) values('55555555-0000-4000-8000-000000000002','55555555-0000-4000-8000-000000000005','CASHIER'); }
step "b_product" { insert into public.products(organization_id,name,sku,selling_price_minor) values('55555555-0000-4000-8000-000000000002','B','QUOTA-B',100); }
step "b_end" { rollback; }
step "check" { select count(*) = 1 as quota_preserved from public.branches where organization_id='55555555-0000-4000-8000-000000000002'; }
step "check_staff" { select count(*) = 1 as quota_preserved from public.organization_memberships where organization_id='55555555-0000-4000-8000-000000000002'; }
step "check_products" { select count(*) = 1 as quota_preserved from public.products where organization_id='55555555-0000-4000-8000-000000000002'; }
permutation "a_begin" "b_begin" "b_snapshot" "a_insert" "b_insert" "a_commit" "b_end" "check"
permutation "a_begin" "b_begin_rc" "b_snapshot" "a_insert" "b_insert" "a_commit" "b_end" "check"
permutation "a_begin" "b_begin" "b_snapshot" "a_staff" "b_staff" "a_commit" "b_end" "check_staff"
permutation "a_begin" "b_begin_rc" "b_snapshot" "a_staff" "b_staff" "a_commit" "b_end" "check_staff"
permutation "a_begin" "b_begin" "b_snapshot" "a_product" "b_product" "a_commit" "b_end" "check_products"
permutation "a_begin" "b_begin_rc" "b_snapshot" "a_product" "b_product" "a_commit" "b_end" "check_products"
