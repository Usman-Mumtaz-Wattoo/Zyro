-- Run on staging only, after the Phase 1 migration.
begin transaction read only;
do $$
begin
  if not (select relrowsecurity from pg_class where oid='private.platform_owner'::regclass)
    or has_table_privilege('authenticated','private.platform_owner','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('anon','private.platform_owner','SELECT,INSERT,UPDATE,DELETE')
    or has_function_privilege('anon','public.zyro_owner_session()','EXECUTE')
    or not has_function_privilege('authenticated','public.zyro_owner_session()','EXECUTE') then
    raise exception 'Platform owner privilege regression';
  end if;
end $$;
set local role authenticated;
do $$
begin
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  if public.zyro_owner_session() is not null then raise exception 'Unprovisioned user accepted'; end if;
end $$;
rollback;
