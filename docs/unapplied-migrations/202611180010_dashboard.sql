begin;
create function public.get_dashboard_summary(p_organization_id uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare v_day timestamptz:=(now() at time zone 'Asia/Karachi')::date at time zone 'Asia/Karachi';v_result jsonb;
begin
 if not public.has_permission(p_organization_id,'reports.read') then raise exception 'Report access denied' using errcode='42501';end if;
 select jsonb_build_object(
  'sales_total',coalesce(sum(s.total_minor) filter(where s.created_at>=v_day and s.status='completed'),0),
  'transactions',count(*) filter(where s.created_at>=v_day and s.status='completed'),
  'cash_total',coalesce(sum(s.total_minor) filter(where s.created_at>=v_day and s.status='completed' and s.payment_method='cash'),0),
  'card_total',coalesce(sum(s.total_minor) filter(where s.created_at>=v_day and s.status='completed' and s.payment_method='card'),0),
  'recent_sales',coalesce((select jsonb_agg(to_jsonb(x)) from(select id,branch_id,invoice_number,total_minor,payment_method,created_at from public.sales where organization_id=p_organization_id and public.can_access_branch(organization_id,branch_id) and status='completed' order by created_at desc limit 8)x),'[]'::jsonb),
  'top_products',coalesce((select jsonb_agg(to_jsonb(x)) from(select si.product_id,si.product_name,sum(si.quantity)::bigint quantity,sum(si.line_total_minor)::bigint total_minor from public.sale_items si join public.sales ss on ss.id=si.sale_id and ss.organization_id=si.organization_id where si.organization_id=p_organization_id and public.can_access_branch(si.organization_id,si.branch_id) and ss.status='completed' and ss.created_at>=v_day group by si.product_id,si.product_name order by quantity desc limit 5)x),'[]'::jsonb),
  'low_stock',coalesce((select jsonb_agg(to_jsonb(x)) from(select i.branch_id,b.name branch_name,p.name product_name,i.quantity,i.low_stock_threshold from public.inventory i join public.products p on p.id=i.product_id and p.organization_id=i.organization_id join public.branches b on b.id=i.branch_id and b.organization_id=i.organization_id where i.organization_id=p_organization_id and public.can_access_branch(i.organization_id,i.branch_id) and i.quantity<=i.low_stock_threshold and p.active and b.active order by i.quantity asc limit 8)x),'[]'::jsonb)
 ) into v_result from public.sales s where s.organization_id=p_organization_id;
 return v_result;
end $$;
revoke all on function public.get_dashboard_summary(uuid) from public,anon;
grant execute on function public.get_dashboard_summary(uuid) to authenticated;
commit;
