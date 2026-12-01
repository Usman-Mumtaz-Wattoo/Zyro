-- One consistent, read-only snapshot. All table reads retain caller RLS.
create function public.workspace_analytics(p_org uuid, p_period text)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  zone constant text := 'Asia/Karachi';
  now_local timestamp := statement_timestamp() at time zone zone;
  day_start timestamp := date_trunc('day', now_local);
  start_local timestamp;
  stride interval;
  prior_local timestamp;
  starts timestamptz;
  prior_start timestamptz;
  prior_end timestamptz;
  ends timestamptz := statement_timestamp();
  step text;
  stock jsonb;
  financial jsonb;
begin
  if auth.uid() is null or private.current_org_role(p_org) is null then
    raise exception 'Workspace access required' using errcode='42501';
  end if;
  case p_period
    when 'today' then start_local:=day_start; stride:=interval '1 day'; step:='hour';
    when 'week' then start_local:=day_start-interval '6 days'; stride:=interval '7 days'; step:='day';
    when '30days' then start_local:=day_start-interval '29 days'; stride:=interval '30 days'; step:='day';
    when 'month' then start_local:=date_trunc('month',day_start); stride:=interval '1 month'; step:='day';
    when 'year' then start_local:=date_trunc('year',day_start); stride:=interval '1 year'; step:='month';
    else raise exception 'Unknown dashboard period' using errcode='22023';
  end case;
  prior_local:=start_local-stride;
  starts:=start_local at time zone zone;
  prior_start:=prior_local at time zone zone;
  prior_end:=least(starts,(prior_local+(now_local-start_local)) at time zone zone);

  with locations as (select id from public.branches where organization_id=p_org and active),
  levels as (
    select i.product_id, count(*) as recorded, min(i.quantity) as lowest,
      bool_or(i.quantity<=i.low_stock_threshold) as low
    from public.inventory i join locations b on b.id=i.branch_id
    where i.organization_id=p_org group by i.product_id
  ), catalog as (
    select p.id,p.name,
      b.n>0 and (coalesce(l.recorded,0)<b.n or l.lowest=0) as empty,
      b.n>0 and (coalesce(l.recorded,0)<b.n or coalesce(l.low,false)) as low
    from public.products p cross join (select count(*) n from locations) b
    left join levels l on l.product_id=p.id
    where p.organization_id=p_org and p.active and p.tax_classification<>'service'
  ) select jsonb_build_object('total',count(*),'low',count(*) filter(where low),
    'out',count(*) filter(where empty),'alerts',coalesce((select jsonb_agg(to_jsonb(a) order by a.empty desc,a.name,a.id)
      from (select id,name,empty from catalog where low order by empty desc,name,id limit 5) a),'[]'::jsonb)) into stock from catalog;

  if public.has_permission(p_org,'sales.read') then
    with invoices as (
      select s.* from public.sales s where s.organization_id=p_org and s.status='completed'
        and ((s.created_at>=starts and s.created_at<ends) or (s.created_at>=prior_start and s.created_at<prior_end))
    ), events as (
      select created_at,total_minor as gross,0::bigint as refunded,1 as orders from invoices
      union all
      select r.created_at,0,r.amount_minor,0 from public.refunds r join public.sales s
        on s.organization_id=r.organization_id and s.branch_id=r.branch_id and s.id=r.sale_id and s.status='completed'
      where r.organization_id=p_org and ((r.created_at>=starts and r.created_at<ends) or (r.created_at>=prior_start and r.created_at<prior_end))
    ), totals as (
      select (created_at>=starts) as current_period, sum(gross)::text as gross,sum(refunded)::text as refunds,
        sum(gross-refunded)::text as net,sum(orders) as orders from events group by 1
    ), buckets as (
      select date_trunc(step,created_at at time zone zone) as bucket,sum(gross-refunded)::text as net,
        sum(orders) as orders,sum(gross)::text as gross
      from events where created_at>=starts group by 1
    ), series as (
      select t at time zone zone as time,coalesce(b.net,'0') net,coalesce(b.orders,0) orders,coalesce(b.gross,'0') gross
      from generate_series(start_local,date_trunc(step,now_local),('1 '||step)::interval) t left join buckets b on b.bucket=t
    ), paid as (
      select p.method,sum(p.amount_minor)::text as amount from public.payments p join invoices s
        on s.id=p.sale_id and p.organization_id=s.organization_id and p.branch_id=s.branch_id
      where s.created_at>=starts group by p.method
    ), leaders as (
      select i.product_id as id,(array_agg(i.product_name order by s.created_at desc,i.id))[1] as name,
        sum(i.quantity)::text as units,sum(i.line_total_minor)::text as amount
      from invoices s join public.sale_items i on i.organization_id=s.organization_id and i.branch_id=s.branch_id and i.sale_id=s.id
      where s.created_at>=starts group by i.product_id order by sum(i.quantity) desc,sum(i.line_total_minor) desc,i.product_id limit 5
    ), latest as (
      select s.id,s.invoice_number::text as invoice,s.created_at as time,c.full_name as customer,
        s.payment_method as method,s.total_minor::text as amount,s.status
      from public.sales s left join public.customers c on c.organization_id=s.organization_id and c.id=s.customer_id
      where s.organization_id=p_org and s.created_at>=starts and s.created_at<ends order by s.created_at desc,s.id limit 8
    )
    select jsonb_build_object(
      'current',(select to_jsonb(t) from totals t where current_period),
      'previous',(select to_jsonb(t) from totals t where not current_period),
      'series',(select jsonb_agg(to_jsonb(v) order by time) from series v),
      'payments',coalesce((select jsonb_agg(to_jsonb(p) order by method) from paid p),'[]'),
      'products',coalesce((select jsonb_agg(to_jsonb(l) order by units::numeric desc,amount::numeric desc,id) from leaders l),'[]'),
      'recent',coalesce((select jsonb_agg(to_jsonb(l) order by time desc,id) from latest l),'[]'),
      'tax',(select jsonb_build_object('fbr',coalesce(sum(fbr_tax_minor),0)::text,'pra',coalesce(sum(pra_tax_minor),0)::text,
        'fee',coalesce(sum(invoice_charge_minor),0)::text) from invoices where created_at>=starts)
    ) into financial;
  end if;
  return jsonb_build_object('period',p_period,'asOf',ends,'inventory',stock,'sales',financial);
end $$;
revoke all on function public.workspace_analytics(uuid,text) from public,anon;
grant execute on function public.workspace_analytics(uuid,text) to authenticated;
