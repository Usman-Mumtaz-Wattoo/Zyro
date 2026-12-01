// Fixed, noninteractive staging catalog inspection. No SQL input is accepted.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolatedEnvironment, parseStagingEnv, stagingPgConfig } from './staging-postgres.mjs';

const root = resolve(import.meta.dirname, '..');
const expectedHost = 'db.yyjftpypkbfkgjtkiblm.supabase.co';
export const inspectorPsqlPath = 'C:\\Program Files\\PostgreSQL\\19\\bin\\psql.exe';

export function inspectorClient(exists = existsSync) {
  if (!exists(inspectorPsqlPath)) throw new Error('PostgreSQL client unavailable: pinned psql.exe is missing');
  return inspectorPsqlPath;
}

export function verifyInspectorClient(command, launch = spawnSync) {
  if (command !== inspectorPsqlPath) throw new Error('PostgreSQL client path mismatch');
  const result = launch(command, ['--version'], { stdio: ['ignore','pipe','pipe'], shell: false, encoding: 'utf8', timeout: 5000 });
  if (result.error || result.status !== 0 || !/^psql \(PostgreSQL\) 19\.0\s*$/.test(String(result.stdout ?? '')))
    throw new Error('PostgreSQL client version verification failed');
}

export function inspectionStatements(pg) {
  if (pg.PGHOST !== expectedHost || pg.PGSSLMODE !== 'verify-full') throw new Error('Unauthorized inspection target');
  if (!/^[a-zA-Z0-9_.-]+$/.test(pg.PGUSER) || !/^[a-zA-Z0-9_-]+$/.test(pg.PGDATABASE) || !/^\d{1,5}$/.test(pg.PGPORT)) throw new Error('Invalid database identity');
  const guard = `SELECT 1 / (CASE WHEN current_database() = '${pg.PGDATABASE}' AND current_user = '${pg.PGUSER}' AND inet_server_addr() IS NOT NULL AND inet_server_port() = ${Number(pg.PGPORT)} THEN 1 ELSE 0 END) AS identity_verified;`;
  const identity = `BEGIN READ ONLY; SELECT row_to_json(i) FROM (SELECT current_database() AS database_name, current_user AS role_name, inet_server_addr()::text AS server_address, inet_server_port() AS server_port, version() AS server_version) i; ROLLBACK;`;
  const catalog = `BEGIN READ ONLY;
${guard}
SELECT json_build_object(
  'schemas', (SELECT coalesce(json_agg(nspname ORDER BY nspname), '[]'::json) FROM pg_catalog.pg_namespace WHERE nspname IN ('public','auth','private','supabase_migrations','extensions')),
  'application_tables', (SELECT coalesce(json_agg(tablename ORDER BY tablename), '[]'::json) FROM pg_catalog.pg_tables WHERE schemaname='public'),
  'migration_table', to_regclass('supabase_migrations.schema_migrations') IS NOT NULL,
  'extensions', (SELECT coalesce(json_agg(extname ORDER BY extname), '[]'::json) FROM pg_catalog.pg_extension),
  'auth_columns', (SELECT coalesce(json_agg(json_build_object('table',table_name,'column',column_name) ORDER BY table_name,column_name), '[]'::json) FROM information_schema.columns WHERE table_schema='auth' AND table_name IN ('sessions','mfa_factors','users') AND column_name IN ('id','user_id','not_after','status','email','email_confirmed_at','is_anonymous')),
  'auth_tables', (SELECT coalesce(json_agg(json_build_object('table',c.relname,'can_select',has_table_privilege(c.oid,'SELECT')) ORDER BY c.relname), '[]'::json) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='auth' AND c.relname IN ('sessions','mfa_factors','users') AND c.relkind IN ('r','p')),
  'auth_functions', (SELECT coalesce(json_agg(json_build_object('function',p.proname,'can_execute',has_function_privilege(p.oid,'EXECUTE')) ORDER BY p.proname), '[]'::json) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='auth' AND p.proname IN ('uid','jwt')),
  'rls', (SELECT coalesce(json_agg(json_build_object('table',c.relname,'enabled',c.relrowsecurity) ORDER BY c.relname), '[]'::json) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p')),
  'policies', (SELECT coalesce(json_agg(json_build_object('table',tablename,'policy',policyname,'roles',roles,'command',cmd) ORDER BY tablename,policyname), '[]'::json) FROM pg_catalog.pg_policies WHERE schemaname='public'),
  'grants', (SELECT coalesce(json_agg(json_build_object('table',table_name,'grantee',grantee,'privilege',privilege_type) ORDER BY table_name,grantee,privilege_type), '[]'::json) FROM information_schema.role_table_grants WHERE table_schema='public' AND grantee IN ('anon','authenticated','service_role')),
  'roles', (SELECT coalesce(json_agg(rolname ORDER BY rolname), '[]'::json) FROM pg_catalog.pg_roles WHERE rolname IN ('anon','authenticated','service_role','postgres'))
); ROLLBACK;`;
  const migrationHistory = `BEGIN READ ONLY; ${guard} SELECT version FROM supabase_migrations.schema_migrations ORDER BY version; ROLLBACK;`;
  return { identity, catalog, migrationHistory };
}

export function psqlInvocation(sql, pg) {
  if (!Object.values(inspectionStatements(pg)).includes(sql)) throw new Error('Only fixed inspection queries are allowed');
  return { command: inspectorClient(), args: ['-X','-w','-q','-A','-t','-v','ON_ERROR_STOP=1','-c',sql], options: { env: isolatedEnvironment(process.env, pg), stdio: ['ignore','pipe','pipe'], shell: false, encoding: 'utf8', timeout: 30000 } };
}

export function inspectionFailure(result, stage) {
  if (result.error?.code === 'ENOENT') return 'PostgreSQL client unavailable: pinned psql.exe is missing';
  if (result.error?.code === 'EACCES' || result.error?.code === 'EPERM') return 'Local PostgreSQL client launch permission failure';
  if (result.error) return result.error.code === 'ETIMEDOUT' ? 'Connection timeout' : 'PostgreSQL client process launch failure';
  const stderr = String(result.stderr ?? '');
  if (/certificate|SSL error|TLS|sslmode/i.test(stderr)) return 'TLS certificate validation failure';
  if (/password authentication failed|no password supplied|authentication failed|role .* does not exist|no pg_hba\.conf entry/i.test(stderr)) return 'Connection authentication failure';
  if (/could not translate host name|name or service not known|no such host/i.test(stderr)) return 'Staging hostname resolution failure';
  if (/database .* does not exist/i.test(stderr)) return 'Configured staging database unavailable';
  if (/timeout|timed out|could not connect|connection refused|network is unreachable|no route to host|server closed the connection unexpectedly/i.test(stderr)) return 'Connection timeout or network failure';
  if (/read.only|read only transaction/i.test(stderr)) return 'Read-only transaction failure';
  if (/division by zero/i.test(stderr) && stage === 'catalog') return 'Catalog identity guard failure';
  if (stage === 'identity' && /syntax error|function .* does not exist|unrecognized configuration parameter/i.test(stderr)) return 'Initial identity SQL rejected by server';
  if (/permission denied for database/i.test(stderr)) return 'Database CONNECT permission failure';
  if (/permission denied|insufficient privilege/i.test(stderr)) {
    if (result.status === 3) return stage === 'identity' ? 'Initial identity SQL permission failure' : 'Catalog SQL permission failure';
    return 'Permission failure (source undetermined)';
  }
  if (stage === 'identity') {
    const status = Number.isInteger(result.status) && result.status >= 0 && result.status <= 255 ? String(result.status) : 'unknown';
    return `Initial identity query failure (psql exit ${status}; stderr ${stderr ? 'present' : 'absent'}; stdout ${result.stdout ? 'present' : 'absent'})`;
  }
  return 'Catalog query failure';
}

export function parseIdentityOutput(output) {
  if (!output?.trim()) throw new Error('Initial identity output missing');
  try {
    const identity = JSON.parse(output);
    if (!identity || typeof identity !== 'object' || Array.isArray(identity)) throw new Error('invalid');
    return identity;
  } catch { throw new Error('Initial identity output invalid'); }
}

function run(sql, pg, stage) {
  const { command, args, options } = psqlInvocation(sql, pg);
  const result = spawnSync(command, args, options);
  if (result.error || result.status !== 0) throw new Error(inspectionFailure(result, stage));
  return result.stdout.trim();
}

function main() {
  if (process.argv.length !== 2) throw new Error('Inspector accepts no arguments');
  const settings = parseStagingEnv(readFileSync(resolve(root,'.env.staging'),'utf8'));
  if (!settings.PGSSLROOTCERT?.trim()) throw new Error('Missing staging CA configuration');
  let certificate;
  try { certificate = readFileSync(realpathSync(resolve(root,settings.PGSSLROOTCERT)),'utf8'); }
  catch { throw new Error('Staging CA certificate unavailable'); }
  const pg = stagingPgConfig(settings,certificate);
  verifyInspectorClient(inspectorClient());
  const sql = inspectionStatements(pg);
  const identity = parseIdentityOutput(run(sql.identity,pg,'identity'));
  if (identity.database_name !== pg.PGDATABASE || identity.role_name !== pg.PGUSER || !identity.server_address || identity.server_port !== Number(pg.PGPORT)) throw new Error('Staging connection identity could not be verified');
  // libpq verify-full validates the server certificate against the configured direct hostname.
  const lines = run(sql.catalog,pg,'catalog').split(/\r?\n/).filter(Boolean);
  if (lines[0] !== '1' || lines.length !== 2) throw new Error('Staging catalog identity check failed');
  const catalog = JSON.parse(lines[1]);
  let migrations = [];
  if (catalog.migration_table) {
    const history = run(sql.migrationHistory,pg,'catalog').split(/\r?\n/).filter(Boolean);
    if (history.shift() !== '1') throw new Error('Migration history identity check failed');
    migrations = history;
  }
  process.stdout.write(JSON.stringify({ project_ref:'yyjftpypkbfkgjtkiblm', database:identity.database_name, role:identity.role_name, server_address:identity.server_address, server_port:identity.server_port, server_version:identity.server_version, ...catalog, migrations })+'\n');
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try { main(); } catch (error) {
    const known = ['PostgreSQL client unavailable: pinned psql.exe is missing','Local PostgreSQL client launch permission failure','PostgreSQL client path mismatch','PostgreSQL client version verification failed','Connection timeout','PostgreSQL client process launch failure','TLS certificate validation failure','Connection authentication failure','Staging hostname resolution failure','Configured staging database unavailable','Connection timeout or network failure','Read-only transaction failure','Initial identity SQL rejected by server','Database CONNECT permission failure','Initial identity SQL permission failure','Catalog SQL permission failure','Permission failure (source undetermined)','Initial identity output missing','Initial identity output invalid','Catalog identity guard failure','Catalog query failure','Staging connection identity could not be verified','Staging catalog identity check failed','Migration history identity check failed','Missing staging CA configuration','Staging CA certificate unavailable','Unauthorized inspection target','Invalid database identity','Staging project identity mismatch'];
    const category = error instanceof Error && (known.includes(error.message) || /^Initial identity query failure \(psql exit (?:unknown|\d{1,3}); stderr (?:present|absent); stdout (?:present|absent)\)$/.test(error.message)) ? error.message : 'Configuration or unexpected inspection failure';
    process.stderr.write(`Staging read-only inspection stopped: ${category}. No further queries were run.\n`);
    process.exitCode=1;
  }
}
