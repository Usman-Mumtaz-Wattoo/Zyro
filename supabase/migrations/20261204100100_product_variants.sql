-- Product variants: a variant is a normal product (own SKU, barcode, price, stock, tax class) grouped with its siblings.
-- Nothing in checkout, inventory, tax or refunds changes. Additive.
alter table public.products add column variant_group_id uuid, add column variant_label text check (variant_label is null or length(btrim(variant_label)) between 1 and 60);
create index products_variant_group on public.products(organization_id, variant_group_id) where variant_group_id is not null;

create function public.set_product_variant(p_organization_id uuid, p_product_id uuid, p_group_id uuid, p_label text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_label text := nullif(btrim(coalesce(p_label, '')), '');
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'catalog.write') then raise exception 'Catalog access denied' using errcode = '42501'; end if;
  perform 1 from public.products where organization_id = p_organization_id and id = p_product_id for update;
  if not found then raise exception 'Product not found' using errcode = '22023'; end if;
  if p_group_id is null then
    update public.products set variant_group_id = null, variant_label = null where organization_id = p_organization_id and id = p_product_id;
  else
    if v_label is null or length(v_label) > 60 then raise exception 'Enter a variant label such as Size or Colour' using errcode = '22023'; end if;
    update public.products set variant_group_id = p_group_id, variant_label = v_label where organization_id = p_organization_id and id = p_product_id;
  end if;
  perform private.log_audit(p_organization_id, null, 'catalog.variant_set', 'product', p_product_id, null, null, jsonb_build_object('group', p_group_id, 'label', v_label));
end $$;
revoke all on function public.set_product_variant(uuid,uuid,uuid,text) from public, anon;
grant execute on function public.set_product_variant(uuid,uuid,uuid,text) to authenticated;
