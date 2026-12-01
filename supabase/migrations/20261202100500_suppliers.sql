-- Suppliers: richer profile, edit/deactivate, and a directory with purchasing totals. Additive only.
alter table public.suppliers
  add column if not exists contact_person text check (contact_person is null or length(contact_person) <= 120),
  add column if not exists tax_number text check (tax_number is null or length(tax_number) <= 40),
  add column if not exists payment_terms_days integer check (payment_terms_days is null or payment_terms_days between 0 and 365),
  add column if not exists notes text check (notes is null or length(notes) <= 1000);

create function public.update_supplier(
  p_organization_id uuid, p_supplier_id uuid, p_name text, p_phone text, p_email text, p_address text,
  p_contact_person text, p_tax_number text, p_payment_terms_days integer, p_notes text, p_active boolean
) returns void language plpgsql security definer set search_path = '' as $$
declare s public.suppliers; v_name text := btrim(coalesce(p_name, ''));
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'inventory.write') then
    raise exception 'Supplier access denied' using errcode = '42501'; end if;
  select * into s from public.suppliers where id = p_supplier_id and organization_id = p_organization_id for update;
  if not found then raise exception 'Supplier not found' using errcode = '22023'; end if;
  if length(v_name) not between 2 and 160 then raise exception 'Supplier name must be 2-160 characters' using errcode = '22023'; end if;
  if p_email is not null and btrim(p_email) <> '' and btrim(p_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address' using errcode = '22023'; end if;
  if p_payment_terms_days is not null and p_payment_terms_days not between 0 and 365 then
    raise exception 'Payment terms must be 0-365 days' using errcode = '22023'; end if;
  if exists (select 1 from public.suppliers where organization_id = p_organization_id and id <> p_supplier_id and active and lower(name) = lower(v_name)) and p_active then
    raise exception 'Another active supplier already uses this name' using errcode = '23505'; end if;
  update public.suppliers set name = v_name, phone = nullif(btrim(p_phone), ''), email = nullif(lower(btrim(p_email)), ''),
    address = nullif(btrim(p_address), ''), contact_person = nullif(btrim(p_contact_person), ''), tax_number = nullif(btrim(p_tax_number), ''),
    payment_terms_days = p_payment_terms_days, notes = nullif(btrim(p_notes), ''), active = coalesce(p_active, active)
  where id = p_supplier_id;
  perform private.log_audit(p_organization_id, null, case when s.active and not coalesce(p_active, s.active) then 'supplier.deactivated'
      when not s.active and coalesce(p_active, s.active) then 'supplier.reactivated' else 'supplier.updated' end,
    'supplier', p_supplier_id, v_name, jsonb_build_object('name', s.name, 'active', s.active), jsonb_build_object('name', v_name, 'active', coalesce(p_active, s.active)));
end $$;

create function public.supplier_directory(p_organization_id uuid, p_search text default null, p_status text default null, p_limit integer default 26, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_search text := nullif(btrim(coalesce(p_search, '')), '');
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'inventory.write') then
    raise exception 'Supplier access denied' using errcode = '42501'; end if;
  if p_limit not between 1 and 101 or p_offset not between 0 and 1000000 then raise exception 'Invalid page' using errcode = '22023'; end if;
  if p_status is not null and p_status not in ('active', 'inactive') then raise exception 'Invalid status' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x)) from (
    select s.id, s.name, s.phone, s.email, s.address, s.contact_person, s.tax_number, s.payment_terms_days, s.notes, s.active,
      count(po.id) filter (where po.status = 'received') as received_orders,
      coalesce(sum(po.total_minor) filter (where po.status = 'received'), 0) as received_minor,
      count(po.id) filter (where po.status = 'draft') as draft_orders,
      coalesce(sum(po.total_minor) filter (where po.status = 'draft'), 0) as draft_minor,
      max(po.received_at) as last_received_at
    from public.suppliers s
    left join public.purchase_orders po on po.organization_id = s.organization_id and po.supplier_id = s.id
      and private.can_access_branch(po.organization_id, po.branch_id)
    where s.organization_id = p_organization_id
      and (p_status is null or s.active = (p_status = 'active'))
      and (v_search is null or s.name ilike '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
           or s.phone ilike '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%')
    group by s.id order by s.active desc, s.name limit p_limit offset p_offset) x), '[]'::jsonb);
end $$;

revoke all on function public.update_supplier(uuid,uuid,text,text,text,text,text,text,integer,text,boolean), public.supplier_directory(uuid,text,text,integer,integer) from public, anon;
grant execute on function public.update_supplier(uuid,uuid,text,text,text,text,text,text,integer,text,boolean), public.supplier_directory(uuid,text,text,integer,integer) to authenticated;
