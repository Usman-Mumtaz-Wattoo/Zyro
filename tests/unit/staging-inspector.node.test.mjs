import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectionFailure, inspectionStatements, inspectorClient, inspectorPsqlPath, parseIdentityOutput, psqlInvocation, verifyInspectorClient } from '../../scripts/inspect-staging-readonly.mjs';

const pg = { PGHOST:'db.yyjftpypkbfkgjtkiblm.supabase.co', PGPORT:'5432', PGDATABASE:'postgres', PGUSER:'postgres', PGSSLMODE:'verify-full', PGSSLROOTCERT:'staging-ca.crt', PGPASSWORD:'test-only' };

test('rejects production, legacy and shared-pooler hosts before launching', () => {
  for (const host of ['db.svszulwzqkdcvwhagibt.supabase.co','db.qukipuphdssqfcwujsvw.supabase.co','aws-0.pooler.supabase.com']) {
    assert.throws(() => inspectionStatements({ ...pg, PGHOST:host }));
  }
  assert.throws(() => inspectionStatements({ ...pg, PGSSLMODE:'require' }));
});

test('uses only fixed statements within read-only transactions and verifies identity before catalog access', () => {
  const statements = inspectionStatements(pg);
  for (const sql of Object.values(statements)) {
    assert.match(sql, /^BEGIN READ ONLY;/);
    assert.match(sql, /ROLLBACK;$/);
    assert.doesNotMatch(sql, /\b(?:INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE|GRANT|REVOKE)\b/i);
  }
  assert.match(statements.identity, /inet_server_addr\(\)/);
  assert.ok(statements.catalog.indexOf('identity_verified') < statements.catalog.indexOf('application_tables'));
  assert.ok(statements.migrationHistory.indexOf('identity_verified') < statements.migrationHistory.indexOf('SELECT version'));
});

test('runs psql without a shell, interactive stdin, or caller-provided SQL', () => {
  const sql = inspectionStatements(pg).catalog;
  const call = psqlInvocation(sql,pg);
  assert.equal(call.command,inspectorPsqlPath);
  assert.equal(call.options.shell,false);
  assert.equal(call.options.stdio[0],'ignore');
  assert.ok(call.args.includes('-X'));
  assert.ok(call.args.includes('ON_ERROR_STOP=1'));
  assert.deepEqual(call.args.slice(-2),['-c',sql]);
  assert.equal(call.options.env.PGSSLMODE,'verify-full');
  assert.equal(call.options.env.PGHOST,pg.PGHOST);
  assert.equal(call.options.env.PGUSER,pg.PGUSER);
  assert.equal(call.options.env.PGPASSWORD,pg.PGPASSWORD);
  assert.equal(call.options.env.PGSSLROOTCERT,pg.PGSSLROOTCERT);
  assert.throws(() => psqlInvocation('SELECT 1',pg));
});

test('rejects missing or malformed identity output without printing its contents', () => {
  assert.deepEqual(parseIdentityOutput('{"database_name":"postgres"}'), { database_name:'postgres' });
  assert.throws(() => parseIdentityOutput(''), /Initial identity output missing/);
  assert.throws(() => parseIdentityOutput('secret-123'), (error) => error.message === 'Initial identity output invalid');
  assert.throws(() => parseIdentityOutput('null'), /Initial identity output invalid/);
});

test('pins the executable and fails closed when it is missing', () => {
  assert.equal(inspectorPsqlPath, 'C:\\Program Files\\PostgreSQL\\19\\bin\\psql.exe');
  assert.equal(inspectorClient((path) => path === inspectorPsqlPath), inspectorPsqlPath);
  assert.throws(() => inspectorClient(() => false), /pinned psql.exe is missing/);
});

test('checks the pinned client version locally with no interactive shell or SQL', () => {
  let launched = false;
  verifyInspectorClient(inspectorPsqlPath, (path, args, options) => {
    launched = true;
    assert.equal(path, inspectorPsqlPath);
    assert.deepEqual(args, ['--version']);
    assert.equal(options.shell, false);
    assert.equal(options.stdio[0], 'ignore');
    return { status: 0, stdout: 'psql (PostgreSQL) 19.0\n' };
  });
  assert.ok(launched);
  assert.throws(() => verifyInspectorClient('psql', () => { throw new Error('must not launch'); }), /path mismatch/);
  assert.throws(() => verifyInspectorClient(inspectorPsqlPath, () => ({ status: 0, stdout: 'psql (PostgreSQL) 18.0' })), /version verification failed/);
  assert.throws(() => verifyInspectorClient(inspectorPsqlPath, () => ({ error: { code: 'ENOENT' } })), /version verification failed/);
});

test('categorizes failures without returning raw stderr or credentials', () => {
  assert.equal(inspectionFailure({ error:{ code:'ENOENT' }, stderr:'' },'identity'),'PostgreSQL client unavailable: pinned psql.exe is missing');
  assert.equal(inspectionFailure({ status:2, stderr:'password authentication failed for user postgres secret-123' },'identity'),'Connection authentication failure');
  assert.equal(inspectionFailure({ status:3, stderr:'SSL error: certificate verify failed secret-123' },'identity'),'TLS certificate validation failure');
  assert.equal(inspectionFailure({ status:2, stderr:'could not translate host name "secret-123" to address' },'identity'),'Staging hostname resolution failure');
  assert.equal(inspectionFailure({ status:2, stderr:'FATAL: database "secret-123" does not exist' },'identity'),'Configured staging database unavailable');
  assert.equal(inspectionFailure({ status:3, stderr:'ERROR: syntax error at or near "secret-123"' },'identity'),'Initial identity SQL rejected by server');
  assert.equal(inspectionFailure({ status:2, stderr:'FATAL: no pg_hba.conf entry for secret-123' },'identity'),'Connection authentication failure');
  assert.equal(inspectionFailure({ status:3, stderr:'division by zero secret-123' },'catalog'),'Catalog identity guard failure');
  assert.equal(inspectionFailure({ status:3, stderr:'unexpected secret-123', stdout:'' },'identity'),'Initial identity query failure (psql exit 3; stderr present; stdout absent)');
  assert.equal(inspectionFailure({ status:2, stderr:'', stdout:'secret-123' },'identity'),'Initial identity query failure (psql exit 2; stderr absent; stdout present)');
  assert.equal(inspectionFailure({ status:null, stderr:'', stdout:'' },'identity'),'Initial identity query failure (psql exit unknown; stderr absent; stdout absent)');
  assert.equal(inspectionFailure({ status:2, stderr:'FATAL: permission denied for database "secret-123"' },'identity'),'Database CONNECT permission failure');
  assert.equal(inspectionFailure({ status:3, stderr:'ERROR: permission denied for function secret-123' },'identity'),'Initial identity SQL permission failure');
  assert.equal(inspectionFailure({ status:2, stderr:'Permission denied secret-123' },'identity'),'Permission failure (source undetermined)');
  assert.equal(inspectionFailure({ status:1, stderr:'Permission denied secret-123' },'identity'),'Permission failure (source undetermined)');
  assert.equal(inspectionFailure({ error:{ code:'EACCES' }, stderr:'' },'identity'),'Local PostgreSQL client launch permission failure');
  assert.equal(inspectionFailure({ status:3, stderr:'permission denied for schema auth secret-123' },'catalog'),'Catalog SQL permission failure');
  assert.equal(inspectionFailure({ status:3, stderr:'unexpected secret-123' },'catalog'),'Catalog query failure');
});
