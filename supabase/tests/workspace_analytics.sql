-- Read-only integration check. Run as database administrator in an initialized project.
begin transaction read only;
do $$
declare u uuid; org uuid;
begin
  select user_id,organization_id into strict u,org from public.organization_memberships
    where active and role='OWNER' order by created_at limit 1;
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform set_config('test.dashboard_org',org::text,true);
end $$;
set local role authenticated;
do $$
declare org uuid:=current_setting('test.dashboard_org')::uuid;
  snap jsonb; period text; ends timestamptz; starts timestamptz; local_end timestamp;
  gross numeric; orders bigint; refunds numeric; paid numeric; chart numeric;
begin
  foreach period in array array['today','week','30days','month','year'] loop
    snap:=public.workspace_analytics(org,period);
    ends:=(snap->>'asOf')::timestamptz;
    local_end:=ends at time zone 'Asia/Karachi';
    starts:=(case period when 'today' then date_trunc('day',local_end)
      when 'week' then date_trunc('day',local_end)-interval '6 days'
      when '30days' then date_trunc('day',local_end)-interval '29 days'
      when 'month' then date_trunc('month',local_end) else date_trunc('year',local_end) end) at time zone 'Asia/Karachi';
    select coalesce(sum(total_minor),0), count(*) into gross,orders from public.sales
      where organization_id=org and status='completed' and created_at>=starts and created_at<ends;
    select coalesce(sum(r.amount_minor),0) into refunds from public.refunds r join public.sales s
      on s.id=r.sale_id and s.organization_id=r.organization_id and s.branch_id=r.branch_id
      where r.organization_id=org and s.status='completed' and r.created_at>=starts and r.created_at<ends;
    select coalesce(sum((v->>'amount')::numeric),0) into paid from jsonb_array_elements(snap#>'{sales,payments}') v;
    select sum((v->>'net')::numeric) into chart from jsonb_array_elements(snap#>'{sales,series}') v;
    if chart is distinct from gross-refunds or paid<>gross or orders<>coalesce((snap#>>'{sales,current,orders}')::bigint,0)
      or gross<>coalesce((snap#>>'{sales,current,gross}')::numeric,0)
      or refunds<>coalesce((snap#>>'{sales,current,refunds}')::numeric,0) then raise exception 'Dashboard mismatch %',period; end if;
  end loop;
  begin perform public.workspace_analytics(gen_random_uuid(),'today'); raise exception 'Cross-tenant access accepted';
  exception when insufficient_privilege then null; end;
  begin perform public.workspace_analytics(org,'all'); raise exception 'Invalid period accepted';
  exception when invalid_parameter_value then null; end;
end $$;
-- An unrelated authenticated account cannot read the real tenant, even with its ID.
do $$
begin
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin perform public.workspace_analytics(current_setting('test.dashboard_org')::uuid,'today');
    raise exception 'Unassigned caller received tenant analytics';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
