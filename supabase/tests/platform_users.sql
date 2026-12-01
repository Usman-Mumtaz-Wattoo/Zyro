-- Disposable isolated database only. Requires platform_user_directory migration.
-- Not executed by npm tests; never run against production.
begin;
set local role authenticated;
do $$begin
  begin
    perform public.platform_user_directory('',null,20,0);
    raise exception 'Ordinary authenticated user accessed platform users';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.platform_user_directory('',null,1000,0);
    raise exception 'Invalid limit bypassed authorization';
  exception when insufficient_privilege then null;
  end;
end$$;
rollback;
