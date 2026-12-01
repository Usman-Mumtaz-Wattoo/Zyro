import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

// Every case must fail before launching psql. No database is contacted.
it.each([
  { name: "invalid UUID", user: "not-a-uuid", url: "https://svszulwzqkdcvwhagibt.supabase.co", host: "aws-1-ap-southeast-1.pooler.supabase.com", email: "usmanmumtazwattoo@gmail.com", pgUser: "postgres.svszulwzqkdcvwhagibt", message: "Usage:" },
  { name: "legacy project", user: "11111111-1111-4111-8111-111111111111", url: "https://qukipuphdssqfcwujsvw.supabase.co", host: "aws-1-ap-southeast-1.pooler.supabase.com", email: "usmanmumtazwattoo@gmail.com", pgUser: "postgres.svszulwzqkdcvwhagibt", message: "authorized ZYRO main project" },
  { name: "unused staging project", user: "11111111-1111-4111-8111-111111111111", url: "https://yyjftpypkbfkgjtkiblm.supabase.co", host: "aws-1-ap-southeast-1.pooler.supabase.com", email: "usmanmumtazwattoo@gmail.com", pgUser: "postgres.svszulwzqkdcvwhagibt", message: "authorized ZYRO main project" },
  { name: "wrong owner email", user: "11111111-1111-4111-8111-111111111111", url: "https://svszulwzqkdcvwhagibt.supabase.co", host: "aws-1-ap-southeast-1.pooler.supabase.com", email: "other@example.invalid", pgUser: "postgres.svszulwzqkdcvwhagibt", message: "authorized owner account" },
  { name: "direct database host", user: "11111111-1111-4111-8111-111111111111", url: "https://svszulwzqkdcvwhagibt.supabase.co", host: "db.svszulwzqkdcvwhagibt.supabase.co", email: "usmanmumtazwattoo@gmail.com", pgUser: "postgres.svszulwzqkdcvwhagibt", message: "authorized main Session Pooler" },
  { name: "wrong pooler user", user: "11111111-1111-4111-8111-111111111111", url: "https://svszulwzqkdcvwhagibt.supabase.co", host: "aws-1-ap-southeast-1.pooler.supabase.com", email: "usmanmumtazwattoo@gmail.com", pgUser: "postgres.yyjftpypkbfkgjtkiblm", message: "authorized main Session Pooler" },
  { name: "missing certificate", user: "11111111-1111-4111-8111-111111111111", url: "https://svszulwzqkdcvwhagibt.supabase.co", host: "aws-1-ap-southeast-1.pooler.supabase.com", email: "usmanmumtazwattoo@gmail.com", pgUser: "postgres.svszulwzqkdcvwhagibt", message: "trusted CA certificate" },
])("refuses $name before connecting", ({ user, url, host, email, pgUser, message }) => {
  const result = spawnSync(process.execPath, ["scripts/platform-owner.mjs", "provision", user], {
    encoding: "utf8",
    env: { NODE_ENV: "test", PATH: "", SystemRoot: process.env.SystemRoot, ZYRO_PLATFORM_OWNER_EMAIL: email, NEXT_PUBLIC_SUPABASE_URL: url, PGHOST: host, PGUSER: pgUser, PGPORT: "5432", PGDATABASE: "postgres" },
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(message);
});
