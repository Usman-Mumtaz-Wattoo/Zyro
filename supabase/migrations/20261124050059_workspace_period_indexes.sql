-- Range summaries and recent invoices across the caller's visible branches.
set local lock_timeout = '2s';
set local statement_timeout = '10s';
create index sales_workspace_period on public.sales (organization_id, created_at desc, id);
create index refunds_workspace_period on public.refunds (organization_id, created_at);
