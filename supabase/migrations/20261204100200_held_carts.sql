-- Held carts shared across a cashier's devices. Not a financial record: no stock is reserved and no sale exists until checkout.
create table public.held_carts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  branch_id uuid not null,
  held_by uuid not null references auth.users(id),
  label text check (label is null or length(label) <= 60),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  foreign key (organization_id, branch_id) references public.branches(organization_id, id)
);
create index held_carts_owner on public.held_carts(organization_id, held_by, created_at desc);
alter table public.held_carts enable row level security;
revoke all on public.held_carts from anon, authenticated;
grant select on public.held_carts to authenticated;
create policy held_carts_read on public.held_carts for select to authenticated
  using (held_by = auth.uid() and public.has_permission(organization_id, 'pos.sell') and private.can_access_branch(organization_id, branch_id));

create function public.hold_cart(p_organization_id uuid, p_branch_id uuid, p_label text, p_payload jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_line jsonb;
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'pos.sell') or not private.can_access_branch(p_organization_id, p_branch_id) then raise exception 'Hold access denied' using errcode = '42501'; end if;
  if jsonb_typeof(p_payload) <> 'object' or jsonb_typeof(p_payload->'lines') <> 'array' or jsonb_array_length(p_payload->'lines') not between 1 and 100 then raise exception 'Invalid cart' using errcode = '22023'; end if;
  for v_line in select value from jsonb_array_elements(p_payload->'lines') loop
    if (v_line->>'productId') !~* '^[0-9a-f-]{36}$' or (v_line->>'quantity') !~ '^[1-9][0-9]{0,3}$' then raise exception 'Invalid cart line' using errcode = '22023'; end if;
  end loop;
  if (select count(*) from public.held_carts where organization_id = p_organization_id and held_by = auth.uid() and branch_id = p_branch_id) >= 20 then
    raise exception 'You have 20 held carts. Resume or discard one first.' using errcode = '22023'; end if;
  insert into public.held_carts(organization_id, branch_id, held_by, label, payload)
    values (p_organization_id, p_branch_id, auth.uid(), nullif(btrim(coalesce(p_label, '')), ''), p_payload) returning id into v_id;
  return v_id;
end $$;
create function public.discard_held_cart(p_organization_id uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'pos.sell') then raise exception 'Hold access denied' using errcode = '42501'; end if;
  delete from public.held_carts where organization_id = p_organization_id and id = p_id and held_by = auth.uid();
end $$;
revoke all on function public.hold_cart(uuid,uuid,text,jsonb), public.discard_held_cart(uuid,uuid) from public, anon;
grant execute on function public.hold_cart(uuid,uuid,text,jsonb), public.discard_held_cart(uuid,uuid) to authenticated;
