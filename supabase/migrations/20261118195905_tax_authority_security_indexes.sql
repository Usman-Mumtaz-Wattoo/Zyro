begin;

-- Explicitly deny direct credential table access. Only permission-checked
-- server RPCs can read or write ciphertext.
create policy tax_credentials_deny_direct_access
  on public.tax_authority_credentials
  for all to authenticated
  using (false)
  with check (false);

create index tax_authority_config_branch_fk
  on public.tax_authority_configurations(organization_id,branch_id);
create index tax_authority_audit_actor_fk
  on public.tax_authority_audit(actor_id);
create index tax_authority_submissions_branch_sale_fk
  on public.tax_authority_submissions(organization_id,branch_id,sale_id);

commit;
