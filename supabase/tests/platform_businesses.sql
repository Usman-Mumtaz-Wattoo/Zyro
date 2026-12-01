-- Disposable isolated database only. Requires platform_business_directory migration.
-- This file is not executed by npm tests; never run on production.
begin;
set local role authenticated;
do $$begin
  begin
    perform public.platform_business_directory('',null,20,0);
    raise exception 'Ordinary authenticated user accessed platform businesses';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.platform_business_directory('',null,1000,0);
    raise exception 'Invalid limit bypassed authorization';
  exception when insufficient_privilege then null;
  end;
end$$;
rollback;
