-- Disposable isolated database ONLY. Not executed by npm tests.
-- Do not run against production. No platform-owner session is provisioned here.
begin;
set local role authenticated;
do $$begin
 begin
  perform public.platform_payment_reports('',20,0);
  raise exception 'Unauthorized payment reports read';
 exception when insufficient_privilege then null; end;
 begin
  perform public.record_platform_payment_report(gen_random_uuid(),'BANK_TRANSFER','external-reference',100);
  raise exception 'Unauthorized payment report creation';
 exception when insufficient_privilege then null; end;
 begin
  perform public.retract_platform_payment_report(gen_random_uuid(),'incorrect report');
  raise exception 'Unauthorized payment report retraction';
 exception when insufficient_privilege then null; end;
end$$;
rollback;
