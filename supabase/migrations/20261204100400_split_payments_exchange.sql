-- Split payments, per-item discounts, coupon redemption, exchange linking and shared held carts at checkout.
-- complete_sale is NOT modified or copied: tax, stock locking, invoice numbering and idempotency all stay inside it.
-- complete_sale_split validates the extras, calls complete_sale with the combined invoice discount, then (same transaction) replaces
-- the single payment row with the real tenders. Tax method rule: card rate applies only when the whole invoice is paid by card;
-- any cash tender uses the cash rate. Item discounts are part of the invoice discount and are spread across tax classes exactly like
-- the existing invoice-level discount.
create table public.sale_item_discounts (
  sale_item_id uuid primary key references public.sale_items(id),
  organization_id uuid not null, branch_id uuid not null, sale_id uuid not null,
  discount_minor bigint not null check (discount_minor > 0)
);
create table public.sale_exchanges (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null, branch_id uuid not null,
  refund_id uuid not null, new_sale_id uuid not null,
  created_at timestamptz not null default now(),
  unique (organization_id, refund_id), unique (organization_id, new_sale_id)
);
alter table public.sale_item_discounts enable row level security; alter table public.sale_exchanges enable row level security;
revoke all on public.sale_item_discounts, public.sale_exchanges from anon, authenticated;
grant select on public.sale_item_discounts, public.sale_exchanges to authenticated;
create policy sale_item_discounts_read on public.sale_item_discounts for select to authenticated using (private.can_access_branch(organization_id, branch_id) and public.has_permission(organization_id, 'sales.read'));
create policy sale_exchanges_read on public.sale_exchanges for select to authenticated using (private.can_access_branch(organization_id, branch_id) and public.has_permission(organization_id, 'sales.read'));
create trigger sale_item_discounts_guard before update or delete on public.sale_item_discounts for each row execute function private.ledger_immutable();
create trigger sale_item_discounts_no_truncate before truncate on public.sale_item_discounts for each statement execute function private.ledger_immutable();
create trigger sale_exchanges_guard before update or delete on public.sale_exchanges for each row execute function private.ledger_immutable();
create trigger sale_exchanges_no_truncate before truncate on public.sale_exchanges for each statement execute function private.ledger_immutable();

-- Expected cash now counts only the cash tendered into the drawer (net of change), so split sales are exact. Single-payment sales are unchanged.
create or replace function private.register_expected(p_session public.register_sessions) returns jsonb
language sql stable security definer set search_path = '' as $$
  with w as (select p_session.opened_at as t0, coalesce(p_session.closed_at, now()) as t1),
  s as (select coalesce(sum(case when exists (select 1 from public.payments px where px.organization_id = sa.organization_id and px.sale_id = sa.id)
                            then (select coalesce(sum(px.amount_minor), 0) from public.payments px where px.organization_id = sa.organization_id and px.sale_id = sa.id and px.method = 'cash')
                            when sa.payment_method = 'cash' then sa.total_minor else 0 end), 0) v
        from public.sales sa, w
        where sa.organization_id = p_session.organization_id and sa.branch_id = p_session.branch_id and sa.cashier_id = p_session.opened_by
          and sa.status = 'completed' and sa.created_at >= w.t0 and sa.created_at <= w.t1),
  r as (select coalesce(sum(amount_minor), 0) v from public.refunds, w
        where organization_id = p_session.organization_id and branch_id = p_session.branch_id and processed_by = p_session.opened_by
          and method = 'cash' and created_at >= w.t0 and created_at <= w.t1),
  i as (select coalesce(sum(amount_minor) filter (where kind = 'cash_in'), 0) v_in, coalesce(sum(amount_minor) filter (where kind = 'cash_out'), 0) v_out
        from public.cash_movements where organization_id = p_session.organization_id and session_id = p_session.id)
  select jsonb_build_object('opening_float_minor', p_session.opening_float_minor, 'cash_sales_minor', s.v, 'cash_refunds_minor', r.v,
    'cash_in_minor', i.v_in, 'cash_out_minor', i.v_out,
    'expected_cash_minor', p_session.opening_float_minor + s.v - r.v + i.v_in - i.v_out) from s, r, i
$$;

create function public.complete_sale_split(
  p_organization_id uuid, p_branch_id uuid, p_idempotency_key uuid, p_customer_id uuid, p_payments jsonb,
  p_discount_minor bigint, p_items jsonb, p_coupon_code text default null, p_exchange_refund_id uuid default null, p_held_cart_id uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid(); v_old public.sales; v_item jsonb; v_pay jsonb; v_product public.products; v_qty bigint; v_line bigint; v_ld bigint;
  v_gross bigint := 0; v_item_disc bigint := 0; v_coupon_disc bigint := 0; v_disc bigint; v_method public.payment_method; v_cash_amt bigint := 0; v_cash_recv bigint := 0; v_card_amt bigint := 0;
  v_has_cash boolean := false; v_has_card boolean := false; v_result jsonb; v_sale uuid; v_total bigint; v_coupon public.coupons; v_problem text; v_change bigint := 0;
  v_existing uuid; v_refund public.refunds; v_si uuid;
begin
  if v_user is null or not public.has_permission(p_organization_id, 'pos.sell') or not private.can_access_branch(p_organization_id, p_branch_id) then raise exception 'Sale access denied' using errcode = '42501'; end if;
  if p_idempotency_key is null or p_discount_minor is null or p_discount_minor < 0 or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 100
     or jsonb_typeof(p_payments) <> 'array' or jsonb_array_length(p_payments) not between 1 and 2 then raise exception 'Invalid checkout' using errcode = '22023'; end if;
  if p_customer_id is not null and not exists (select 1 from public.customers where id = p_customer_id and organization_id = p_organization_id) then raise exception 'Customer not found in business' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) x group by x->>'productId' having count(*) > 1) then raise exception 'Duplicate product line' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('split:' || p_organization_id::text || v_user::text || p_idempotency_key::text, 0));
  select * into v_old from public.sales where organization_id = p_organization_id and cashier_id = v_user and idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('sale_id', v_old.id, 'invoice_number', v_old.invoice_number, 'total_minor', v_old.total_minor, 'tax_minor', v_old.tax_minor,
      'change_minor', (select coalesce(sum(change_minor), 0) from public.payments where sale_id = v_old.id and organization_id = p_organization_id));
  end if;

  for v_pay in select value from jsonb_array_elements(p_payments) loop
    if v_pay->>'method' = 'cash' then
      if v_has_cash or (v_pay->>'amountMinor') !~ '^[0-9]{1,12}$' or (v_pay->>'receivedMinor') !~ '^[0-9]{1,12}$' then raise exception 'Invalid cash payment' using errcode = '22023'; end if;
      v_has_cash := true; v_cash_amt := (v_pay->>'amountMinor')::bigint; v_cash_recv := (v_pay->>'receivedMinor')::bigint;
      if v_cash_amt < 1 or v_cash_recv < v_cash_amt then raise exception 'Insufficient cash' using errcode = '22023'; end if;
    elsif v_pay->>'method' = 'card' then
      if v_has_card or (v_pay->>'amountMinor') !~ '^[0-9]{1,12}$' then raise exception 'Invalid card payment' using errcode = '22023'; end if;
      v_has_card := true; v_card_amt := (v_pay->>'amountMinor')::bigint;
      if v_card_amt < 1 then raise exception 'Invalid card payment' using errcode = '22023'; end if;
    else raise exception 'Unsupported payment method' using errcode = '22023'; end if;
  end loop;
  v_method := case when v_has_cash then 'cash' else 'card' end;

  for v_item in select value from jsonb_array_elements(p_items) order by value->>'productId' loop
    if (v_item->>'quantity') !~ '^[1-9][0-9]{0,3}$' or (v_item->>'productId') !~* '^[0-9a-f-]{36}$' then raise exception 'Invalid item' using errcode = '22023'; end if;
    select * into v_product from public.products where id = (v_item->>'productId')::uuid and organization_id = p_organization_id and active for share;
    if not found then raise exception 'Product unavailable' using errcode = '22023'; end if;
    v_line := v_product.selling_price_minor * (v_item->>'quantity')::bigint;
    v_gross := v_gross + v_line;
    if v_item ? 'discountMinor' and coalesce(v_item->>'discountMinor', '') <> '' then
      if (v_item->>'discountMinor') !~ '^[0-9]{1,12}$' then raise exception 'Invalid item discount' using errcode = '22023'; end if;
      v_ld := (v_item->>'discountMinor')::bigint;
      if v_ld > v_line then raise exception 'Item discount exceeds the line total' using errcode = '22023'; end if;
      v_item_disc := v_item_disc + v_ld;
    end if;
  end loop;

  if p_coupon_code is not null and btrim(p_coupon_code) <> '' then
    select * into v_coupon from public.coupons where organization_id = p_organization_id and code = upper(btrim(p_coupon_code)) for update;
    if not found then raise exception 'Coupon code not found' using errcode = '22023'; end if;
    v_problem := private.coupon_problem(v_coupon, v_gross - v_item_disc);
    if v_problem is not null then raise exception '%', v_problem using errcode = '22023'; end if;
    v_coupon_disc := private.coupon_discount(v_coupon, v_gross - v_item_disc);
  end if;
  v_disc := v_item_disc + v_coupon_disc + p_discount_minor;
  if v_disc > v_gross then raise exception 'Discount exceeds the order total' using errcode = '22023'; end if;
  if p_exchange_refund_id is not null then
    select * into v_refund from public.refunds where id = p_exchange_refund_id and organization_id = p_organization_id;
    if not found or not private.can_access_branch(p_organization_id, v_refund.branch_id) or exists (select 1 from public.sale_exchanges where organization_id = p_organization_id and refund_id = p_exchange_refund_id) then
      raise exception 'This refund cannot be linked to an exchange' using errcode = '22023'; end if;
  end if;

  v_result := public.complete_sale(p_organization_id, p_branch_id, p_idempotency_key, v_method, 999999999999, v_disc, p_items);
  v_sale := (v_result->>'sale_id')::uuid; v_total := (v_result->>'total_minor')::bigint;
  if v_cash_amt + v_card_amt <> v_total then raise exception 'Payment amounts must add up to the invoice total' using errcode = '22023'; end if;

  delete from public.payments where organization_id = p_organization_id and sale_id = v_sale;
  if v_has_cash then
    insert into public.payments(organization_id, branch_id, sale_id, method, amount_minor, cash_received_minor, change_minor) values (p_organization_id, p_branch_id, v_sale, 'cash', v_cash_amt, v_cash_recv, v_cash_recv - v_cash_amt);
    v_change := v_cash_recv - v_cash_amt;
  end if;
  if v_has_card then
    insert into public.payments(organization_id, branch_id, sale_id, method, amount_minor, cash_received_minor, change_minor) values (p_organization_id, p_branch_id, v_sale, 'card', v_card_amt, v_card_amt, 0);
  end if;
  if p_customer_id is not null then update public.sales set customer_id = p_customer_id where id = v_sale and organization_id = p_organization_id; end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if v_item ? 'discountMinor' and coalesce(v_item->>'discountMinor', '') <> '' and (v_item->>'discountMinor')::bigint > 0 then
      select id into v_si from public.sale_items where organization_id = p_organization_id and sale_id = v_sale and product_id = (v_item->>'productId')::uuid limit 1;
      insert into public.sale_item_discounts(sale_item_id, organization_id, branch_id, sale_id, discount_minor) values (v_si, p_organization_id, p_branch_id, v_sale, (v_item->>'discountMinor')::bigint);
    end if;
  end loop;
  if v_coupon.id is not null then
    insert into public.coupon_redemptions(organization_id, coupon_id, sale_id, discount_minor) values (p_organization_id, v_coupon.id, v_sale, v_coupon_disc);
  end if;
  if p_exchange_refund_id is not null then
    insert into public.sale_exchanges(organization_id, branch_id, refund_id, new_sale_id) values (p_organization_id, p_branch_id, p_exchange_refund_id, v_sale);
  end if;
  if p_held_cart_id is not null then delete from public.held_carts where organization_id = p_organization_id and id = p_held_cart_id and held_by = v_user; end if;
  perform private.log_audit(p_organization_id, p_branch_id, 'sale.payment_split', 'sale', v_sale, null, null,
    jsonb_build_object('cash_minor', v_cash_amt, 'card_minor', v_card_amt, 'item_discount_minor', v_item_disc, 'coupon_discount_minor', v_coupon_disc, 'tax_method', v_method));
  return jsonb_set(v_result, '{change_minor}', to_jsonb(v_change));
end $$;
revoke all on function public.complete_sale_split(uuid,uuid,uuid,uuid,jsonb,bigint,jsonb,text,uuid,uuid) from public, anon;
grant execute on function public.complete_sale_split(uuid,uuid,uuid,uuid,jsonb,bigint,jsonb,text,uuid,uuid) to authenticated;
