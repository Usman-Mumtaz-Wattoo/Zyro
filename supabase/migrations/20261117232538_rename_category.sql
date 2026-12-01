begin;
create function public.rename_category(p_organization_id uuid,p_category_id uuid,p_name text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
  if not public.has_permission(p_organization_id,'catalog.write') then
    raise exception 'Catalog access required' using errcode='42501';
  end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 80 then
    raise exception 'Invalid category name' using errcode='22023';
  end if;
  update public.categories set name=btrim(p_name)
    where organization_id=p_organization_id and id=p_category_id
    returning id into v_id;
  if v_id is null then raise exception 'Category not found' using errcode='22023'; end if;
  insert into public.audit_logs(organization_id,actor_id,action,entity_id)
    values(p_organization_id,auth.uid(),'category.renamed',v_id);
  return v_id;
end;
$$;
revoke all on function public.rename_category(uuid,uuid,text) from public,anon;
grant execute on function public.rename_category(uuid,uuid,text) to authenticated;
commit;
