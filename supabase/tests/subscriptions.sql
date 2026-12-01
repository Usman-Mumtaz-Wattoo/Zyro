-- STAGING ONLY. Operator-run fixtures roll back. Never run against production.
begin;
do $$
declare u uuid:=gen_random_uuid(); o uuid; p uuid; n integer;
begin
 assert private.subscription_transition_allowed('TRIALING','CANCELLED',now()+interval '1 day',null), 'Cancellation transition';
 assert private.subscription_transition_allowed('ACTIVE','SUSPENDED',now(),now()+interval '1 day'), 'Suspension transition';
 assert not private.subscription_transition_allowed('EXPIRED','ACTIVE',now(),now()), 'Paid activation exposed';
 assert not private.subscription_transition_allowed('TRIALING','EXPIRED',now()+interval '1 day',null), 'Premature expiration';
 assert private.subscription_transition_allowed('TRIALING','EXPIRED',now()-interval '1 day',null), 'Due expiration';
 insert into auth.users(id,email) values(u,'subscription-fixture@example.invalid');
 insert into public.subscription_plans(name,active) values('Transaction test plan',true) returning id into p;
 insert into public.plan_features(plan_id,feature,enabled,limit_value)
 select p,f,true,case when f='branches' then 1 else null end
 from unnest(array['pos','catalog','inventory','purchasing','branches','staff','products']) f;
 update public.trial_configuration set enabled=true,plan_id=p,duration_days=21 where singleton;
 insert into public.organizations(name,created_by) values('Subscription fixture',u) returning id into o;
 insert into public.organization_memberships(organization_id,user_id,role) values(o,u,'OWNER');
 assert (select status='TRIALING' and trial_end-trial_start=interval '21 days' from public.organization_subscriptions where organization_id=o), 'Trial creation/duration';
 perform private.start_trial(o);
 assert (select count(*)=1 from public.subscription_events where organization_id=o), 'Duplicate trial event';
 assert private.entitled(o,'pos'), 'Trial entitlement';
 assert not private.entitled(o,'unknown'), 'Unknown feature';
 insert into public.branches(organization_id,name) values(o,'One');
 begin
 insert into public.branches(organization_id,name) values(o,'Two');
 raise exception 'Branch limit bypass';
 exception when insufficient_privilege then null; end;
 update public.plan_features set enabled=false where plan_id=p and feature='purchasing';
 assert not private.entitled(o,'purchasing'), 'Disabled feature';
 update public.organization_subscriptions set trial_start=now()-interval '22 days',trial_end=now()-interval '1 day' where organization_id=o;
 assert not private.entitled(o,'pos'), 'Expiry must deny before scheduler';
 n:=public.expire_subscriptions();
 assert n>=1 and (select status='EXPIRED' from public.organization_subscriptions where organization_id=o), 'Expiration job';
 assert public.expire_subscriptions()=0, 'Expiration job must be idempotent';
 assert (select count(*)=1 from public.subscription_events where organization_id=o and event='EXPIRED'), 'Expiration event must not duplicate';
 begin
 update public.organization_subscriptions set status='PAST_DUE',period_start=null,period_end=null where organization_id=o;
 raise exception 'Past due without billing period accepted';
 exception when check_violation then null;
 end;
 begin
 update public.organization_subscriptions set status='PAST_DUE',period_start=now(),period_end=now() where organization_id=o;
 raise exception 'Non-positive billing period accepted';
 exception when check_violation then null;
 end;
 perform private.start_trial(o);
 assert (select status='EXPIRED' from public.organization_subscriptions where organization_id=o), 'Trial restart';
 update public.organization_subscriptions set status='ACTIVE',period_start=now(),period_end=now()+interval '1 month',billing_interval='MONTHLY' where organization_id=o;
 assert private.entitled(o,'pos'), 'Active monthly';
 update public.organization_subscriptions set period_end=now()+interval '1 year',billing_interval='YEARLY' where organization_id=o;
 assert private.entitled(o,'pos'), 'Active yearly';
 update public.organization_subscriptions set status='CANCELLED' where organization_id=o;
 assert not private.entitled(o,'pos'), 'Cancelled';
 update public.organization_subscriptions set status='SUSPENDED' where organization_id=o;
 assert not private.entitled(o,'pos'), 'Suspended';
 update public.organization_subscriptions set status='PAST_DUE' where organization_id=o;
 assert not private.entitled(o,'pos'), 'Past due';
 assert (select count(*)=1 from public.branches where organization_id=o), 'Historical branch retained';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'aal','aal1')::text,true);
 perform set_config('request.jwt.claim.sub',u::text,true);
 assert private.subscription_role_permission(o,'inventory.write'), 'Historical inventory role preserved';
 assert not public.has_permission(o,'inventory.write'), 'Expired inventory writes denied';
 assert public.has_permission(o,'sales.refund'), 'Refunds preserved';
 assert public.has_permission(o,'sales.read'), 'Sales history preserved';
 assert not private.subscription_role_permission(gen_random_uuid(),'inventory.write'), 'Cross tenant role denied';
 -- Missing singleton must never silently accept trial configuration.
 delete from public.trial_configuration;
 begin
 perform private.start_trial(o);
 raise exception 'Missing trial configuration accepted';
 exception when raise_exception then
 if sqlerrm <> 'Trial configuration is missing' then raise; end if;
 end;
 perform set_config('test.subscription_org',o::text,true);
end$$;
set local role authenticated;
do $$begin
 assert (select count(*)=1 from public.organization_subscriptions), 'Tenant subscription isolation';
 begin
 perform public.configure_trial(30,null,false);
 raise exception 'Unauthorized trial configuration';
 exception when insufficient_privilege then null; end;
 begin
 perform public.transition_subscription(current_setting('test.subscription_org')::uuid,'ACTIVE');
 raise exception 'Unauthorized activation';
 exception when insufficient_privilege then null; end;
 begin
 update public.organization_subscriptions set status='ACTIVE';
 raise exception 'Direct subscription mutation';
 exception when insufficient_privilege then null; end;
end$$;
rollback;
