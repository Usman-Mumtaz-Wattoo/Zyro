// Dedicated, opt-in PostgreSQL launcher. Never imported by Next.js.
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const PROJECT = 'yyjftpypkbfkgjtkiblm';
const STAGING_URL = `https://${PROJECT}.supabase.co`;
const STAGING_HOST = `db.${PROJECT}.supabase.co`;

export function parseStagingEnv(source) {
  const entries = Object.create(null);
  for (const raw of source.split(/\r?\n/)) {
    if (!raw.trim() || raw.trimStart().startsWith('#')) continue;
    const match = raw.match(/^([A-Za-z][A-Za-z0-9_]*)=(.*)$/);
    const key = match?.[1].toUpperCase();
    if (!key || Object.hasOwn(entries, key)) throw new Error('Invalid or duplicate staging setting');
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (value.includes('${')) throw new Error('Staging environment interpolation is not supported');
    entries[key] = value;
  }
  return entries;
}

export function stagingPgConfig(values, certificatePath) {
  for (const key of ['HOST', 'PORT', 'DATABASE', 'USER', 'PASSWORD', 'NEXT_PUBLIC_SUPABASE_URL', 'PGSSLROOTCERT']) {
    if (typeof values[key] !== 'string' || !values[key].trim()) throw new Error(`Missing staging setting: ${key}`);
  }
  if (values.NEXT_PUBLIC_SUPABASE_URL !== STAGING_URL || values.HOST !== STAGING_HOST) throw new Error('Staging project identity mismatch');
  if (!/^\d{1,5}$/.test(values.PORT) || Number(values.PORT) < 1 || Number(values.PORT) > 65535) throw new Error('Invalid staging port');
  if (!/^[a-zA-Z0-9_.-]+$/.test(values.USER) || !/^[a-zA-Z0-9_-]+$/.test(values.DATABASE)) throw new Error('Invalid staging database identity');
  if (!certificatePath || !certificatePath.includes('-----BEGIN CERTIFICATE-----') || !certificatePath.includes('-----END CERTIFICATE-----')) throw new Error('Staging CA certificate is missing or invalid');
  return {
    PGHOST: values.HOST, PGPORT: values.PORT, PGDATABASE: values.DATABASE,
    PGUSER: values.USER, PGPASSWORD: values.PASSWORD,
    PGSSLMODE: 'verify-full', PGSSLROOTCERT: values.PGSSLROOTCERT,
    PGCONNECT_TIMEOUT: '10',
  };
}

export function isolatedEnvironment(base, pg) {
  const clean = { ...base };
  for (const name of Object.keys(clean)) {
    if (/^PG/i.test(name) || /^(DATABASE_URL|DIRECT_URL|SUPABASE_URL|NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY|NODE_OPTIONS|DOTENV_CONFIG_PATH)$/i.test(name)) delete clean[name];
  }
  return { ...clean, ...pg };
}

function main() {
  if (!['--check', '--psql'].includes(process.argv[2]) || process.argv.length !== 3) throw new Error('Use --check or --psql');
  const root = resolve(import.meta.dirname, '..');
  const settings = parseStagingEnv(readFileSync(resolve(root, '.env.staging'), 'utf8'));
  // Require the actual downloaded CA and libpq hostname validation; never use the system trust store implicitly.
  if (!settings.PGSSLROOTCERT?.trim()) throw new Error('Missing staging setting: PGSSLROOTCERT');
  let certificate;
  try { certificate = readFileSync(realpathSync(resolve(root, settings.PGSSLROOTCERT)), 'utf8'); }
  catch { throw new Error('Staging CA certificate is unavailable'); }
  const pg = stagingPgConfig(settings, certificate);
  if (process.argv[2] === '--check') { process.stdout.write('Staging PostgreSQL configuration validated; no connection opened.\n'); return; }
  const result = spawnSync('psql', ['-X'], { env: isolatedEnvironment(process.env, pg), stdio: 'inherit', shell: false });
  if (result.error) throw new Error('Could not launch PostgreSQL client');
  process.exitCode = result.status ?? 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(new URL(import.meta.url))) {
  try { main(); } catch (error) { process.stderr.write(`Staging PostgreSQL setup failed: ${error instanceof Error ? error.message : 'unknown error'}\n`); process.exitCode = 1; }
}
