import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isolatedEnvironment, parseStagingEnv, stagingPgConfig } from '../../scripts/staging-postgres.mjs';

const values = {
  HOST: 'db.yyjftpypkbfkgjtkiblm.supabase.co', PORT: '5432', DATABASE: 'postgres',
  USER: 'postgres', PASSWORD: 'placeholder-for-test-only',
  NEXT_PUBLIC_SUPABASE_URL: 'https://yyjftpypkbfkgjtkiblm.supabase.co',
  PGSSLROOTCERT: 'outside-repository/staging-ca.crt',
};
const cert = '-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----';

test('maps only the authorized direct staging connection with hostname verified TLS', () => {
  const pg = stagingPgConfig(values, cert);
  assert.equal(pg.PGSSLMODE, 'verify-full');
  assert.equal(pg.PGHOST, values.HOST);
  assert.equal(pg.PGPASSWORD, values.PASSWORD);
  assert.equal(pg.PGSSLROOTCERT, values.PGSSLROOTCERT);
});

test('rejects missing settings, another project, shared pooler and missing certificate', () => {
  for (const key of ['HOST', 'PORT', 'DATABASE', 'USER', 'PASSWORD', 'NEXT_PUBLIC_SUPABASE_URL', 'PGSSLROOTCERT']) {
    assert.throws(() => stagingPgConfig({ ...values, [key]: '' }, cert));
  }
  assert.throws(() => stagingPgConfig({ ...values, HOST: 'db.svszulwzqkdcvwhagibt.supabase.co' }, cert));
  assert.throws(() => stagingPgConfig({ ...values, HOST: 'aws-0.region.pooler.supabase.com' }, cert));
  assert.throws(() => stagingPgConfig({ ...values, NEXT_PUBLIC_SUPABASE_URL: 'https://qukipuphdssqfcwujsvw.supabase.co' }, cert));
  assert.throws(() => stagingPgConfig(values, ''));
});

test('parses staging file without interpolation or overwriting duplicate keys', () => {
  assert.equal(parseStagingEnv('PASSWORD="test # $literal"\n').PASSWORD, 'test # $literal');
  assert.equal(parseStagingEnv('host=db.yyjftpypkbfkgjtkiblm.supabase.co\n').HOST, values.HOST);
  assert.throws(() => parseStagingEnv('PASSWORD=one\npassword=two\n'));
  assert.throws(() => parseStagingEnv('PASSWORD=${FROM_PROCESS}\nINVALID LINE'));
});

test('drops inherited database and Next configuration before mapping verified values', () => {
  const clean = isolatedEnvironment({ PGHOST: 'production', PGPASSWORD: 'old', DATABASE_URL: 'old', NEXT_PUBLIC_SUPABASE_URL: 'old', NODE_OPTIONS: '--require old', PATH: 'safe' }, stagingPgConfig(values, cert));
  assert.equal(clean.PGHOST, values.HOST);
  assert.equal(clean.PGPASSWORD, values.PASSWORD);
  assert.equal(clean.PATH, 'safe');
  assert.equal(clean.DATABASE_URL, undefined);
  assert.equal(clean.NEXT_PUBLIC_SUPABASE_URL, undefined);
  assert.equal(clean.NODE_OPTIONS, undefined);
});
