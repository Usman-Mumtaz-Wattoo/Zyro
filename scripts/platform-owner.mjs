/**
 * Operator-only provisioning for the authorized main ZYRO project.
 * The web application never imports this script; it cannot create Auth users.
 */
import { spawnSync } from "node:child_process";
import { isIP } from "node:net";
import { existsSync, readFileSync } from "node:fs";

const project = "svszulwzqkdcvwhagibt";
const approvedEmail = "usmanmumtazwattoo@gmail.com";
const poolerHost = "aws-1-ap-southeast-1.pooler.supabase.com";
const psql = "C:\\Program Files\\PostgreSQL\\19\\bin\\psql.exe";
const [operation, userId] = process.argv.slice(2);
if (!["provision", "revoke"].includes(operation) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId ?? "")) {
  throw new Error("Usage: node scripts/platform-owner.mjs provision|revoke <verified main-project Auth user UUID>");
}
const email = process.env.ZYRO_PLATFORM_OWNER_EMAIL?.trim().toLowerCase();
if (email !== approvedEmail) throw new Error("Set ZYRO_PLATFORM_OWNER_EMAIL to the authorized owner account.");
const projectUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
if (projectUrl.href !== "https://" + project + ".supabase.co/") throw new Error("Expected the authorized ZYRO main project.");
const host = process.env.PGHOST ?? "";
if (host !== poolerHost || isIP(host) || process.env.PGUSER !== "postgres." + project || process.env.PGPORT !== "5432" || process.env.PGDATABASE !== "postgres") {
  throw new Error("PGHOST, PGUSER, PGPORT and PGDATABASE must identify the authorized main Session Pooler.");
}
const cert = process.env.PGSSLROOTCERT ?? "";
if (!cert || !existsSync(cert) || !readFileSync(cert, "utf8").includes("-----BEGIN CERTIFICATE-----")) throw new Error("A readable trusted CA certificate is required.");
if (!process.env.PGPASSWORD || !existsSync(psql)) throw new Error("Hidden database password and PostgreSQL 19 client are required.");
// Explicit connection arguments, a clean libpq environment and verified TLS
// prevent a service file, host address override or database URL changing target.
const env = {
  PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: process.env.HOME,
  APPDATA: process.env.APPDATA, USERPROFILE: process.env.USERPROFILE,
  PGSSLMODE: "verify-full", PGSSLROOTCERT: process.env.PGSSLROOTCERT,
  PGPASSWORD: process.env.PGPASSWORD, PGCONNECT_TIMEOUT: "10",
  OWNER_EMAIL: email, OWNER_UUID: userId,
};
const provision = `
insert into private.platform_owner(singleton,user_id,email,active)
select true,id,lower(btrim(email)),true from auth.users
where id=:'owner_uuid'::uuid and lower(btrim(email))=:'owner_email'
  and email_confirmed_at is not null and not coalesce(is_anonymous,false)
on conflict(singleton) do update set user_id=excluded.user_id,email=excluded.email,
  active=true,updated_at=now()
where not platform_owner.active or platform_owner.user_id=excluded.user_id;
`;
const revoke = `
update private.platform_owner set active=false,updated_at=now()
where user_id=:'owner_uuid'::uuid and email=:'owner_email' and active;
`;
const sql = String.raw`\getenv owner_email OWNER_EMAIL
\getenv owner_uuid OWNER_UUID
begin;
` + (operation === "provision" ? provision : revoke) + String.raw`
select :ROW_COUNT::int = 1 as changed \gset
\if :changed
commit;
\else
rollback;
do $$begin raise exception 'No verified matching owner or conflicting active owner'; end$$;
\endif
`;
const result = spawnSync(psql, ["-X", "-w", "-v", "ON_ERROR_STOP=1", "-h", host, "-p", "5432", "-U", process.env.PGUSER, "-d", "postgres"], {input:sql,env,stdio:["pipe","inherit","inherit"]});
if (result.error) throw new Error("Unable to run the PostgreSQL 19 client.");
process.exitCode = result.status ?? 1;
