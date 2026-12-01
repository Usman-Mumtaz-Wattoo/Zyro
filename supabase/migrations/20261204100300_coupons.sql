-- Coupons and discount codes. Applied as part of the invoice discount at checkout (see complete_sale_split); they never
-- change tax rules. Redemptions are permanent and tied to the sale.
create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  code text not null check (code ~ '^[A-Z0-9_-]{3,30}$'),
  description text check (description is null or length(description) <= 160),
  kind text not null check (kind in ('percent','fixed')),
  value bigint not null check (value > 0 and value <= 999999999999),
  min_subtotal_minor bigint not null default 0 check (min_subtotal_minor >= 0),
  max_discount_minor bigint check (max_discount_minor is null or max_discount_minor > 0),
  starts_on date, ends_on date,
  max_redemptions integer check (max_redemptions is null or max_redemptions > 0),
  active boolean not null default true,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (organization_id, id), unique (organization_id, code),
  check (kind <> 'percent' or value <= 10000), check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create table public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null, coupon_id uuid not null, sale_id uuid not null, discount_minor bigint not null check (discount_minor >= 0),
  created_at timestamptz not null default now(),
  foreign key (organization_id, coupon_id) references public.coupons(organization_id, id),
  unique (organization_id, sale_id)
);
alter table public.coupons enable row level security; alter table public.coupon_redemptions enable row level security;
revoke all on public.coupons, public.coupon_redemptions from anon, authenticated;
grant select on public.coupons, public.coupon_redemptions to authenticated;
create policy coupons_read on public.coupons for select to authenticated using (public.has_permission(organization_id, 'settings.write'));
create policy coupon_redemptions_read on public.coupon_redemptions for select to authenticated using (public.has_permission(organization_id, 'settings.write'));
create trigger coupon_redemptions_guard before update or delete on public.coupon_redemptions for each row execute function private.ledger_immutable();
create trigger coupon_redemptions_no_truncate before truncate on public.coupon_redemptions for each statement execute function private.ledger_immutable();

create function private.coupon_discount(c public.coupons, p_base bigint) returns bigint language sql immutable set search_path = '' as $$
  select least(p_base, coalesce(c.max_discount_minor, p_base),
    case when c.kind = 'percent' then floor(p_base::numeric * c.value / 10000)::bigint else c.value end) $$;
revoke all on function private.coupon_discount(public.coupons, bigint) from public, anon, authenticated;

-- Shared eligibility check: returns an error message, or null when the coupon can be used.
create function private.coupon_problem(c public.coupons, p_base bigint) returns text language plpgsql stable security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'Asia/Karachi')::date;
begin
  if not c.active then return 'This coupon is not active'; end if;
  if c.starts_on is not null and v_today < c.starts_on then return 'This coupon is not valid yet'; end if;
  if c.ends_on is not null and v_today > c.ends_on then return 'This coupon has expired'; end if;
  if p_base < c.min_subtotal_minor then return 'Order is below the coupon minimum'; end if;
  if c.max_redemptions is not null and (select count(*) from public.coupon_redemptions r where r.organization_id = c.organization_id and r.coupon_id = c.id) >= c.max_redemptions then return 'This coupon has been fully used'; end if;
  return null;
end $$;
revoke all on function private.coupon_problem(public.coupons, bigint) from public, anon, authenticated;

create function public.save_coupon(p_organization_id uuid, p_id uuid, p_code text, p_description text, p_kind text, p_value bigint, p_min_subtotal_minor bigint,
  p_max_discount_minor bigint, p_starts_on date, p_ends_on date, p_max_redemptions integer, p_active boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id; v_code text := upper(btrim(coalesce(p_code, '')));
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'settings.write') then raise exception 'Coupon access denied' using errcode = '42501'; end if;
  if v_code !~ '^[A-Z0-9_-]{3,30}$' then raise exception 'Use 3-30 letters, numbers, - or _ for the code' using errcode = '22023'; end if;
  if p_kind not in ('percent','fixed') or p_value is null or p_value <= 0 or (p_kind = 'percent' and p_value > 10000) then raise exception 'Enter a valid discount value' using errcode = '22023'; end if;
  if p_ends_on is not null and p_starts_on is not null and p_ends_on < p_starts_on then raise exception 'End date is before the start date' using errcode = '22023'; end if;
  if v_id is null then
    if exists (select 1 from public.coupons where organization_id = p_organization_id and code = v_code) then raise exception 'That coupon code already exists' using errcode = '23505'; end if;
    insert into public.coupons(organization_id, code, description, kind, value, min_subtotal_minor, max_discount_minor, starts_on, ends_on, max_redemptions, active, created_by)
      values (p_organization_id, v_code, nullif(btrim(coalesce(p_description, '')), ''), p_kind, p_value, coalesce(p_min_subtotal_minor, 0), p_max_discount_minor, p_starts_on, p_ends_on, p_max_redemptions, coalesce(p_active, true), auth.uid())
      returning id into v_id;
  else
    update public.coupons set description = nullif(btrim(coalesce(p_description, '')), ''), kind = p_kind, value = p_value, min_subtotal_minor = coalesce(p_min_subtotal_minor, 0),
      max_discount_minor = p_max_discount_minor, starts_on = p_starts_on, ends_on = p_ends_on, max_redemptions = p_max_redemptions, active = coalesce(p_active, true)
      where organization_id = p_organization_id and id = v_id;
    if not found then raise exception 'Coupon not found' using errcode = '22023'; end if;
  end if;
  perform private.log_audit(p_organization_id, null, 'coupon.saved', 'coupon', v_id, null, null, jsonb_build_object('code', v_code, 'kind', p_kind, 'value', p_value));
  return v_id;
end $$;

create function public.coupon_list(p_organization_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'settings.write') then raise exception 'Coupon access denied' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb) from (
    select c.id, c.code, c.description, c.kind, c.value, c.min_subtotal_minor, c.max_discount_minor, c.starts_on, c.ends_on, c.max_redemptions, c.active, c.created_at,
      (select count(*) from public.coupon_redemptions r where r.organization_id = c.organization_id and r.coupon_id = c.id) as redeemed,
      (select coalesce(sum(r.discount_minor), 0) from public.coupon_redemptions r where r.organization_id = c.organization_id and r.coupon_id = c.id) as discount_given_minor
    from public.coupons c where c.organization_id = p_organization_id limit 500) x);
end $$;

-- Cashier-side preview. The authoritative check is repeated inside the checkout transaction.
create function public.validate_coupon(p_organization_id uuid, p_code text, p_base_minor bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.coupons; v_problem text;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'pos.sell') then raise exception 'Coupon access denied' using errcode = '42501'; end if;
  select * into c from public.coupons where organization_id = p_organization_id and code = upper(btrim(coalesce(p_code, '')));
  if not found then return jsonb_build_object('valid', false, 'message', 'Coupon code not found'); end if;
  v_problem := private.coupon_problem(c, greatest(coalesce(p_base_minor, 0), 0));
  if v_problem is not null then return jsonb_build_object('valid', false, 'message', v_problem); end if;
  return jsonb_build_object('valid', true, 'message', 'Coupon applied', 'discount_minor', private.coupon_discount(c, greatest(p_base_minor, 0)), 'code', c.code,
    'kind', c.kind, 'value', c.value, 'min_subtotal_minor', c.min_subtotal_minor, 'max_discount_minor', c.max_discount_minor);
end $$;
revoke all on function public.save_coupon(uuid,uuid,text,text,text,bigint,bigint,bigint,date,date,integer,boolean), public.coupon_list(uuid), public.validate_coupon(uuid,text,bigint) from public, anon;
grant execute on function public.save_coupon(uuid,uuid,text,text,text,bigint,bigint,bigint,date,date,integer,boolean), public.coupon_list(uuid), public.validate_coupon(uuid,text,bigint) to authenticated;
