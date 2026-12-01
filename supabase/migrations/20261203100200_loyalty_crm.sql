-- Loyalty and CRM. Additive. complete_sale is untouched: points are accrued idempotently from completed sales
-- (and reversed for refunds) the first time customer data is read after the sale.
create table public.loyalty_settings (
  organization_id uuid primary key references public.organizations(id),
  enabled boolean not null default false,
  points_per_hundred_pkr integer not null default 1 check (points_per_hundred_pkr between 0 and 1000),
  enabled_at timestamptz,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
create table public.loyalty_ledger (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  customer_id uuid not null,
  kind text not null check (kind in ('earn','reversal','adjust')),
  points integer not null check (points <> 0),
  sale_id uuid, refund_id uuid,
  reason text check (reason is null or length(reason) between 3 and 200),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (organization_id, customer_id) references public.customers(organization_id, id),
  check ((kind = 'earn' and sale_id is not null and points > 0) or (kind = 'reversal' and refund_id is not null and points < 0) or (kind = 'adjust' and reason is not null))
);
create unique index loyalty_one_earn_per_sale on public.loyalty_ledger(organization_id, sale_id) where kind = 'earn';
create unique index loyalty_one_reversal_per_refund on public.loyalty_ledger(organization_id, refund_id) where kind = 'reversal';
create index loyalty_customer on public.loyalty_ledger(organization_id, customer_id);

alter table public.loyalty_settings enable row level security;
alter table public.loyalty_ledger enable row level security;
revoke all on public.loyalty_settings, public.loyalty_ledger from anon, authenticated;
grant select on public.loyalty_settings, public.loyalty_ledger to authenticated;
create policy loyalty_settings_read on public.loyalty_settings for select to authenticated using (public.has_permission(organization_id, 'sales.read'));
create policy loyalty_ledger_read on public.loyalty_ledger for select to authenticated using (public.has_permission(organization_id, 'sales.read'));

create function private.loyalty_guard() returns trigger language plpgsql as $$
begin raise exception 'Loyalty ledger entries are permanent' using errcode = '42501'; end $$;
create trigger loyalty_ledger_immutable before update or delete on public.loyalty_ledger for each row execute function private.loyalty_guard();
create trigger loyalty_ledger_no_truncate before truncate on public.loyalty_ledger for each statement execute function private.loyalty_guard();

create function private.accrue_loyalty(p_organization_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare st public.loyalty_settings;
begin
  select * into st from public.loyalty_settings where organization_id = p_organization_id;
  if not found or not st.enabled or st.points_per_hundred_pkr = 0 then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('loyalty:' || p_organization_id::text, 0));
  insert into public.loyalty_ledger(organization_id, customer_id, kind, points, sale_id)
    select s.organization_id, s.customer_id, 'earn', floor(s.total_minor::numeric * st.points_per_hundred_pkr / 10000)::integer, s.id
    from public.sales s
    where s.organization_id = p_organization_id and s.customer_id is not null and s.status = 'completed' and s.created_at >= st.enabled_at
      and floor(s.total_minor::numeric * st.points_per_hundred_pkr / 10000) > 0
    on conflict do nothing;
  insert into public.loyalty_ledger(organization_id, customer_id, kind, points, refund_id)
    select r.organization_id, s.customer_id, 'reversal', -least(floor(r.amount_minor::numeric * st.points_per_hundred_pkr / 10000)::integer, e.points), r.id
    from public.refunds r
    join public.sales s on s.organization_id = r.organization_id and s.id = r.sale_id
    join public.loyalty_ledger e on e.organization_id = r.organization_id and e.sale_id = s.id and e.kind = 'earn'
    where r.organization_id = p_organization_id and s.customer_id is not null
      and least(floor(r.amount_minor::numeric * st.points_per_hundred_pkr / 10000)::integer, e.points) > 0
    on conflict do nothing;
end $$;

create function public.save_loyalty_settings(p_organization_id uuid, p_enabled boolean, p_points_per_hundred_pkr integer) returns void
language plpgsql security definer set search_path = '' as $$
declare old public.loyalty_settings;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'settings.write') then raise exception 'Only the business owner can change loyalty settings' using errcode = '42501'; end if;
  if p_points_per_hundred_pkr is null or p_points_per_hundred_pkr not between 0 and 1000 then raise exception 'Points per PKR 100 must be 0-1000' using errcode = '22023'; end if;
  select * into old from public.loyalty_settings where organization_id = p_organization_id for update;
  insert into public.loyalty_settings(organization_id, enabled, points_per_hundred_pkr, enabled_at, updated_by)
    values (p_organization_id, p_enabled, p_points_per_hundred_pkr, case when p_enabled then now() end, auth.uid())
  on conflict (organization_id) do update set enabled = excluded.enabled, points_per_hundred_pkr = excluded.points_per_hundred_pkr,
    enabled_at = case when excluded.enabled and not public.loyalty_settings.enabled then now() when not excluded.enabled then public.loyalty_settings.enabled_at else public.loyalty_settings.enabled_at end,
    updated_by = auth.uid(), updated_at = now();
  perform private.log_audit(p_organization_id, null, 'loyalty.settings_changed', 'loyalty', p_organization_id, null,
    jsonb_build_object('enabled', old.enabled, 'rate', old.points_per_hundred_pkr), jsonb_build_object('enabled', p_enabled, 'rate', p_points_per_hundred_pkr));
end $$;

create function public.adjust_loyalty_points(p_organization_id uuid, p_customer_id uuid, p_points integer, p_reason text) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_bal integer;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'sales.refund') then raise exception 'Loyalty access denied' using errcode = '42501'; end if;
  if p_points is null or p_points = 0 or abs(p_points) > 1000000 then raise exception 'Enter a non-zero number of points' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 200 then raise exception 'Enter a reason of 3-200 characters' using errcode = '22023'; end if;
  if not exists (select 1 from public.customers where organization_id = p_organization_id and id = p_customer_id) then raise exception 'Customer not found' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('loyalty_cust:' || p_customer_id::text, 0));
  select coalesce(sum(points), 0) into v_bal from public.loyalty_ledger where organization_id = p_organization_id and customer_id = p_customer_id;
  if v_bal + p_points < 0 then raise exception 'Balance cannot go below zero' using errcode = '22023'; end if;
  insert into public.loyalty_ledger(organization_id, customer_id, kind, points, reason, created_by) values (p_organization_id, p_customer_id, 'adjust', p_points, btrim(p_reason), auth.uid());
  perform private.log_audit(p_organization_id, null, 'loyalty.adjusted', 'customer', p_customer_id, null, jsonb_build_object('balance', v_bal), jsonb_build_object('balance', v_bal + p_points), jsonb_build_object('reason', btrim(p_reason)));
  return v_bal + p_points;
end $$;

-- Segments: new = first purchase within 30 days; lapsed = last purchase over 90 days ago; repeat = 3+ orders; prospect = never purchased.
create function public.customer_directory(p_organization_id uuid, p_search text default null, p_segment text default null, p_limit integer default 26, p_offset integer default 0) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_search text := nullif(btrim(coalesce(p_search, '')), '');
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'sales.read') then raise exception 'Customer access denied' using errcode = '42501'; end if;
  if p_limit not between 1 and 101 or p_offset not between 0 and 1000000 then raise exception 'Invalid page' using errcode = '22023'; end if;
  if p_segment is not null and p_segment not in ('new','repeat','lapsed','prospect') then raise exception 'Invalid segment' using errcode = '22023'; end if;
  perform private.accrue_loyalty(p_organization_id);
  return jsonb_build_object(
    'loyalty', (select to_jsonb(l) - 'organization_id' - 'updated_by' from public.loyalty_settings l where l.organization_id = p_organization_id),
    'customers', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select * from (
        select c.id, c.full_name, c.phone, c.email, coalesce(s.orders, 0) as orders, coalesce(s.spend, 0) as spend_minor, s.first_at, s.last_at,
               coalesce((select sum(points) from public.loyalty_ledger g where g.organization_id = c.organization_id and g.customer_id = c.id), 0)::integer as points,
               case when coalesce(s.orders, 0) = 0 then 'prospect' when s.last_at < now() - interval '90 days' then 'lapsed'
                    when s.first_at >= now() - interval '30 days' then 'new' when s.orders >= 3 then 'repeat' else 'regular' end as segment
        from public.customers c
        left join (select customer_id, count(*) orders, sum(total_minor) spend, min(created_at) first_at, max(created_at) last_at
                   from public.sales where organization_id = p_organization_id and status = 'completed' and customer_id is not null group by customer_id) s on s.customer_id = c.id
        where c.organization_id = p_organization_id
          and (v_search is null or c.full_name ilike '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
               or c.phone ilike '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%')) q
      where p_segment is null or q.segment = p_segment
      order by q.spend_minor desc, q.full_name limit p_limit offset p_offset) x), '[]'::jsonb));
end $$;

revoke all on function private.loyalty_guard(), private.accrue_loyalty(uuid) from public, anon, authenticated;
revoke all on function public.save_loyalty_settings(uuid,boolean,integer), public.adjust_loyalty_points(uuid,uuid,integer,text), public.customer_directory(uuid,text,text,integer,integer) from public, anon;
grant execute on function public.save_loyalty_settings(uuid,boolean,integer), public.adjust_loyalty_points(uuid,uuid,integer,text), public.customer_directory(uuid,text,text,integer,integer) to authenticated;
