-- Tax summary by rate, read from the figures complete_sale already stored. Nothing is recalculated.
create function public.report_tax(p_organization_id uuid, p_branch_id uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.has_permission(p_organization_id, 'reports.read') then raise exception 'Reports access denied' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then raise exception 'Choose a date range of at most one year' using errcode = '22023'; end if;
  if p_branch_id is not null and not private.can_access_branch(p_organization_id, p_branch_id) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.tax_basis_points) from (
    select tax_basis_points, (tax_basis_points / 100.0)::text || '%' as label, count(*) as orders,
      sum(taxable_minor) as taxable_minor, sum(tax_minor) as tax_minor, sum(invoice_charge_minor) as invoice_charge_minor, sum(total_minor) as total_minor
    from public.sales where organization_id = p_organization_id and status = 'completed' and private.can_access_branch(organization_id, branch_id)
      and (p_branch_id is null or branch_id = p_branch_id) and (created_at at time zone 'Asia/Karachi')::date between p_from and p_to
    group by tax_basis_points) x), '[]'::jsonb);
end $$;
revoke all on function public.report_tax(uuid,uuid,date,date) from public, anon;
grant execute on function public.report_tax(uuid,uuid,date,date) to authenticated;
