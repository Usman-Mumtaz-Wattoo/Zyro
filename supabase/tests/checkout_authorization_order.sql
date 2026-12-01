-- Disposable test database only. This rollback-only regression ensures an
-- unauthorized caller cannot distinguish an existing customer from a missing one.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-0000-0000-000000000001',true);
do $$ begin
  begin
    perform public.complete_sale_for_customer(
      '30000000-0000-0000-0000-000000000002',
      '30000000-0000-0000-0000-000000000003',
      '30000000-0000-0000-0000-000000000004',
      '30000000-0000-0000-0000-000000000005',
      'cash',0,0,'[]'::jsonb
    );
    raise exception 'Unauthorized checkout request unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;
end $$;
rollback;
