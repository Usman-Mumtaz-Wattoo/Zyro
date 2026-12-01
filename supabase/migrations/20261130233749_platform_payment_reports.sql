begin;

-- Operator-entered reports of external payments. These are NOT verified
-- settlements, subscription activations, or ZYRO billing invoices.
create table private.platform_payment_reports (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organization_subscriptions(organization_id),
 plan_id uuid not null references public.subscription_plans(id),
 recorded_by uuid not null references auth.users(id),
 method text not null check(method in ('BANK_TRANSFER','CASH','OTHER')),
 external_reference text not null check(length(btrim(external_reference)) between 3 and 120),
 amount_minor bigint not null check(amount_minor between 1 and 999999999999),
 currency text not null check(currency ~ '^[A-Z]{3}$'),
 created_at timestamptz not null default now(),
 retracted_at timestamptz,
 retracted_by uuid references auth.users(id),
 retraction_reason text,
 constraint platform_report_retraction_complete check(
  (retracted_at is null and retracted_by is null and retraction_reason is null) or
  (retracted_at is not null and retracted_by is not null and retraction_reason is not null
   and length(btrim(retraction_reason)) between 5 and 250))
);
create unique index platform_payment_reference_unique
 on private.platform_payment_reports(method,lower(btrim(external_reference))) where retracted_at is null;
create index platform_payment_reports_date on private.platform_payment_reports(created_at desc,id desc);
create index platform_payment_reports_org_date on private.platform_payment_reports(organization_id,created_at desc);
alter table private.platform_payment_reports enable row level security;
revoke all on private.platform_payment_reports from public,anon,authenticated,service_role;

create function public.record_platform_payment_report(
 p_organization uuid,p_method text,p_reference text,p_amount_minor bigint
) returns uuid language plpgsql security definer set search_path='' as $$
declare s public.organization_subscriptions; p public.subscription_plans; report_id uuid;
begin
 if not private.subscription_admin() then raise exception 'Platform owner required' using errcode='42501'; end if;
 if p_organization is null or p_method is null or p_method not in ('BANK_TRANSFER','CASH','OTHER')
   or p_reference is null or length(btrim(p_reference)) not between 3 and 120
   or p_amount_minor is null or p_amount_minor not between 1 and 999999999999 then
  raise exception 'Invalid payment report' using errcode='22023'; end if;
 select * into s from public.organization_subscriptions where organization_id=p_organization for share;
 if not found or s.billing_interval not in ('MONTHLY','YEARLY') then
  raise exception 'A paid-plan subscription is required' using errcode='22023'; end if;
 select * into p from public.subscription_plans where id=s.plan_id;
 if not found or p.plan_type<>'PAID' then
  raise exception 'A paid plan is required' using errcode='22023'; end if;
 if p.currency<>'PKR' then raise exception 'Only PKR manual reports are supported' using errcode='22023'; end if;
 insert into private.platform_payment_reports(organization_id,plan_id,recorded_by,method,external_reference,amount_minor,currency)
 values(p_organization,s.plan_id,auth.uid(),p_method,btrim(p_reference),p_amount_minor,p.currency)
 returning id into report_id;
 return report_id;
end$$;

create function public.retract_platform_payment_report(p_report uuid,p_reason text)
 returns void language plpgsql security definer set search_path='' as $$
declare existing private.platform_payment_reports;
begin
 if not private.subscription_admin() then raise exception 'Platform owner required' using errcode='42501'; end if;
 if p_report is null or p_reason is null or length(btrim(p_reason)) not between 5 and 250 then
  raise exception 'Retraction requires a reason' using errcode='22023'; end if;
 select * into existing from private.platform_payment_reports where id=p_report for update;
 if not found then raise exception 'Payment report not found' using errcode='22023'; end if;
 if existing.retracted_at is not null then
  if existing.retraction_reason=btrim(p_reason) then return; end if;
  raise exception 'Payment report was already retracted' using errcode='22023';
 end if;
 update private.platform_payment_reports set retracted_at=now(),retracted_by=auth.uid(),
  retraction_reason=btrim(p_reason) where id=p_report;
end$$;

create function public.platform_payment_reports(
 p_search text default '',p_limit integer default 20,p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not private.subscription_admin() then raise exception 'Platform owner required' using errcode='42501'; end if;
 if p_search is null or length(p_search)>100 or p_limit is null or p_limit not between 1 and 50
  or p_offset is null or p_offset not between 0 and 10000 then
  raise exception 'Invalid payment report request' using errcode='22023'; end if;
 with matching as (
  select r.id,r.organization_id,o.name as organization_name,sp.name as plan_name,
   r.method,r.external_reference,r.amount_minor::text as amount_minor,r.currency,r.created_at,
   r.retracted_at,r.retraction_reason
  from private.platform_payment_reports r
  join public.organizations o on o.id=r.organization_id
  join public.subscription_plans sp on sp.id=r.plan_id
  where btrim(p_search)='' or position(lower(btrim(p_search)) in lower(o.name))>0
   or position(lower(btrim(p_search)) in lower(r.external_reference))>0
 ), page as (
  select * from matching order by created_at desc,id desc limit p_limit offset p_offset
 )
 select jsonb_build_object('total',(select count(*) from matching),
  'reports',coalesce((select jsonb_agg(to_jsonb(entry) order by entry.created_at desc,entry.id desc)
   from page entry),'[]'::jsonb)) into result;
 return result;
end$$;

revoke all on function public.record_platform_payment_report(uuid,text,text,bigint),
 public.retract_platform_payment_report(uuid,text),
 public.platform_payment_reports(text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.record_platform_payment_report(uuid,text,text,bigint),
 public.retract_platform_payment_report(uuid,text),
 public.platform_payment_reports(text,integer,integer) to authenticated;

commit;
