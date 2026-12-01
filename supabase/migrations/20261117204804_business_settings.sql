begin;
create function public.create_branch(p_organization_id uuid,p_name text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;begin
 if auth.uid() is null or not public.has_permission(p_organization_id,'settings.write') then raise exception 'Settings access denied' using errcode='42501';end if;
 if p_name is null or length(btrim(p_name)) not between 2 and 120 then raise exception 'Invalid branch name' using errcode='22023';end if;
 insert into public.branches(organization_id,name) values(p_organization_id,btrim(p_name)) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,auth.uid(),'branch.created',v_id);return v_id;
end $$;
create function public.set_branch_active(p_organization_id uuid,p_branch_id uuid,p_active boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.has_permission(p_organization_id,'settings.write') then raise exception 'Settings access denied' using errcode='42501';end if;
 if p_active is null then raise exception 'Invalid branch state' using errcode='22023';end if;
 update public.branches set active=p_active where organization_id=p_organization_id and id=p_branch_id;
 if not found then raise exception 'Branch not found' using errcode='22023';end if;
 insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,auth.uid(),case when p_active then 'branch.restored' else 'branch.archived' end,p_branch_id);
end $$;
create function public.update_tax_configuration(p_organization_id uuid,p_cash_basis_points integer,p_card_basis_points integer,p_invoice_charge_minor bigint)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.has_permission(p_organization_id,'settings.write') then raise exception 'Settings access denied' using errcode='42501';end if;
 if p_cash_basis_points not between 0 and 10000 or p_card_basis_points not between 0 and 10000 or p_invoice_charge_minor not between 0 and 999999999999 then raise exception 'Invalid tax configuration' using errcode='22023';end if;
 update public.tax_configurations set cash_basis_points=p_cash_basis_points,card_basis_points=p_card_basis_points,invoice_charge_minor=p_invoice_charge_minor,updated_at=now() where organization_id=p_organization_id;
 if not found then raise exception 'Tax configuration missing' using errcode='22023';end if;
 insert into public.audit_logs(organization_id,actor_id,action,entity_id) values(p_organization_id,auth.uid(),'tax.updated',p_organization_id);
end $$;
revoke all on function public.create_branch(uuid,text),public.set_branch_active(uuid,uuid,boolean),public.update_tax_configuration(uuid,integer,integer,bigint) from public,anon;
grant execute on function public.create_branch(uuid,text),public.set_branch_active(uuid,uuid,boolean),public.update_tax_configuration(uuid,integer,integer,bigint) to authenticated;
commit;


