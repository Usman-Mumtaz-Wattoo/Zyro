begin;

-- Aggregate tax figures from finalized, immutable sale snapshots. This uses
-- the caller's RLS context so branch-limited users only see their branches.
create function public.get_tax_dashboard_summary(
  p_organization_id uuid,
  p_from timestamptz,
  p_to timestamptz
) returns table(
  completed_sales bigint,
  fbr_tax_minor bigint,
  pra_tax_minor bigint,
  pra_invoice_charge_minor bigint
) language plpgsql stable security invoker set search_path='' as $$
begin
  if auth.uid() is null or not public.has_permission(p_organization_id,'sales.read') then
    raise exception 'Sales report access denied' using errcode='42501';
  end if;
  if p_from is null or p_to is null or p_to<=p_from or p_to>p_from+interval '32 days' then
    raise exception 'Invalid dashboard period' using errcode='22023';
  end if;
  return query
    select count(s.id)::bigint,
      coalesce(sum(s.fbr_tax_minor),0)::bigint,
      coalesce(sum(s.pra_tax_minor),0)::bigint,
      coalesce(sum(s.invoice_charge_minor),0)::bigint
    from public.sales s
    where s.organization_id=p_organization_id and s.status='completed'
      and s.created_at>=p_from and s.created_at<p_to;
end $$;

revoke all on function public.get_tax_dashboard_summary(uuid,timestamptz,timestamptz) from public,anon;
grant execute on function public.get_tax_dashboard_summary(uuid,timestamptz,timestamptz) to authenticated;

commit;
