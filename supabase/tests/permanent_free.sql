-- Disposable database ONLY. This transaction creates test fixtures and rolls back.
-- Do not execute against production; not executed during local development.
begin;
do $$
declare o uuid; p uuid; paid uuid; u uuid:=gen_random_uuid(); n integer;
begin
 update public.trial_configuration set enabled=false,plan_id=null where singleton;
 insert into auth.users(id,email) values(u,'free-subscription-test@example.invalid');
 insert into public.organizations(name,created_by) values('Free subscription fixture',u) returning id into o;
 assert not exists(select 1 from public.organization_subscriptions where organization_id=o), 'No automatic enrollment';
 begin
  insert into public.subscription_plans(name,plan_type,monthly_price_minor,yearly_price_minor)
  values('Invalid Free prices','FREE',null,0);
  raise exception 'Missing Free price accepted';
 exception when check_violation then null; end;
 insert into public.subscription_plans(name,plan_type,monthly_price_minor,yearly_price_minor,active)
 values('Free fixture','FREE',0,0,true) returning id into p;
 insert into public.subscription_plans(name,plan_type,active) values('Paid fixture','PAID',true) returning id into paid;
 update public.trial_configuration set enabled=true,plan_id=p where singleton;
 begin
  perform private.start_trial(o);
  raise exception 'Free plan accepted as trial';
 exception when raise_exception then
  if sqlerrm <> 'Trial plan requires configuration' then raise; end if;
 end;
 update public.trial_configuration set enabled=false,plan_id=null where singleton;
 insert into public.plan_features(plan_id,feature,enabled,limit_value)
 values(p,'pos',true,null),(p,'branches',true,1),(p,'staff',true,1),(p,'products',true,1),(p,'purchasing',false,null);
 begin
  insert into public.organization_subscriptions(organization_id,plan_id,status,billing_interval)
  values(o,paid,'ACTIVE','FREE');
  raise exception 'Paid plan accepted as Free';
 exception when check_violation then null; end;
 insert into public.organization_subscriptions(organization_id,plan_id,status,billing_interval)
 values(o,p,'ACTIVE','FREE');
 begin
  insert into public.organization_subscriptions(organization_id,plan_id,status,billing_interval)
  values(o,p,'ACTIVE','FREE');
  raise exception 'Duplicate organization subscription';
 exception when unique_violation then null; end;
 begin
  update public.organization_subscriptions set trial_start=now() where organization_id=o;
  raise exception 'Free record accepted trial date';
 exception when check_violation then null; end;
 assert private.entitled(o,'pos'), 'Free POS entitlement';
 assert not private.entitled(o,'purchasing'), 'Free disabled feature';
 assert (select count(*)=1 from public.subscription_events where organization_id=o and event='FREE_STARTED'), 'Free start event';
 assert not exists(select 1 from public.subscription_events where organization_id=o and event='TRIAL_STARTED'), 'No fake trial event';
 n:=public.expire_subscriptions();
 assert (select status='ACTIVE' from public.organization_subscriptions where organization_id=o), 'Free must not expire';
 assert n>=0, 'Expiry call';
 insert into public.branches(organization_id,name) values(o,'First free branch');
 begin
  insert into public.branches(organization_id,name) values(o,'Second free branch');
  raise exception 'Free branch quota bypass';
 exception when insufficient_privilege then null; end;
 update public.organization_subscriptions set status='SUSPENDED' where organization_id=o;
 assert not private.entitled(o,'pos'), 'Free suspension';
 update public.organization_subscriptions set status='ACTIVE' where organization_id=o;
 assert private.entitled(o,'pos'), 'Free reactivation';
 update public.organization_subscriptions set status='CANCELLED' where organization_id=o;
 assert not private.entitled(o,'pos'), 'Free cancellation';
 assert (select count(*)=1 from public.subscription_events where organization_id=o and event='FREE_REACTIVATED'), 'Reactivation event';
 begin
  update public.organization_subscriptions set status='EXPIRED' where organization_id=o;
  raise exception 'Free expiry constraint bypass';
 exception when check_violation then null; end;
 begin
  update public.subscription_plans set plan_type='PAID' where id=p;
  raise exception 'Assigned Free plan changed type';
 exception when check_violation then null; end;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'aal','aal1')::text,true);
 perform set_config('test.free_org',o::text,true);
 perform set_config('test.free_plan',p::text,true);
end$$;
set local role authenticated;
do $$begin
 begin
  perform public.assign_free_subscription(current_setting('test.free_org')::uuid,current_setting('test.free_plan')::uuid);
  raise exception 'Unauthorized Free assignment';
 exception when insufficient_privilege then null; end;
 begin
  perform public.reactivate_free_subscription(current_setting('test.free_org')::uuid);
  raise exception 'Unauthorized Free reactivation';
 exception when insufficient_privilege then null; end;
 begin
  update public.organization_subscriptions set status='ACTIVE' where organization_id=current_setting('test.free_org')::uuid;
  raise exception 'Direct subscription write';
 exception when insufficient_privilege then null; end;
end$$;
rollback;
