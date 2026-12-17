const test = require('node:test');
const assert = require('node:assert/strict');
const { activity, waitForWindow, reserve } = require('../scripts/safe-exam-deploy.cjs');
const { withStartGate } = require('../src/services/examDeployGate');

function fakeClient(sequence) {
  const statements = [];
  return {
    statements,
    async query(sql) {
      statements.push(sql);
      if (sql.includes('FOR UPDATE')) return { rows: [{ busy: false }] };
      if (sql.includes('WITH attempts')) {
        const timed = sequence.shift();
        if (timed === undefined) throw Error('database unavailable');
        return { rows: [{ timed, untimed: 0, submitting: 0, opening: 0 }] };
      }
    },
  };
}

function clock(maxWaitMs = 120000) {
  let ms = 0;
  return { wait: async delay => { ms += delay; }, now: () => ms, log() {}, maxWaitMs };
}

test('requires a full quiet interval after the last active poll', async () => {
  const client = fakeClient([0,1,0,0,0,0]);
  const timer = clock();
  await waitForWindow(client, timer);
  assert.equal(timer.now(), 60000);
  assert.equal(client.statements.at(-1), 'COMMIT');
});

test('a new start during the quiet window prevents cutover', async () => {
  const client = fakeClient([1]);
  assert.equal(await reserve(client), false);
  assert.equal(client.statements.at(-1), 'ROLLBACK');
  assert.ok(!client.statements.some(s => s.startsWith('UPDATE')));
});

test('timeout, malformed result or unavailable DB never grant a window', async () => {
  await assert.rejects(waitForWindow(fakeClient([1,1]), clock(30000)), /No safe/);
  await assert.rejects(activity(fakeClient([null])), /Unknown/);
  const client = fakeClient([]);
  await assert.rejects(reserve(client), /unavailable/);
  assert.equal(client.statements.at(-1), 'ROLLBACK');
});

function production(t) {
  const old = process.env.RAILWAY_ENVIRONMENT_NAME;
  process.env.RAILWAY_ENVIRONMENT_NAME = 'production';
  t.after(() => {
    if (old === undefined) delete process.env.RAILWAY_ENVIRONMENT_NAME;
    else process.env.RAILWAY_ENVIRONMENT_NAME = old;
  });
}

test('a hold rejects new starts before restart can abandon an existing attempt', async t => {
  production(t);
  const logs = [];
  const client = {
    async query(sql) { logs.push(sql); return {rows:[{seconds:'48'}]}; },
    release() { logs.push('release'); },
  };
  await assert.rejects(withStartGate({connect: async () => client}, () => assert.fail('should not start')),
    error => error.statusCode === 503 && error.retryAfter === 48 && error.appCode === 'DEPLOY_IN_PROGRESS');
  assert.deepEqual(logs.slice(-2), ['ROLLBACK','release']);
});

let PGlite;
try { ({PGlite} = require('@electric-sql/pglite')); }
catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
test('Postgres scheduled rooms, individual deadlines, practice, grace and automatic release', {skip:!PGlite}, async t => {
  production(t);
  const pg = new PGlite();
  t.after(() => pg.close());
  const ddl = require('node:fs').readFileSync(require('node:path').resolve(__dirname,
    '../../database/migrations/20261218_exam_deploy_gate.sql'), 'utf8');
  await pg.exec(ddl);
  await pg.exec(ddl);
  const pool = { connect: async () => ({query:pg.query.bind(pg),release(){}}) };
  assert.equal(await withStartGate(pool, () => 42),42);
  await pg.exec(`
    CREATE TABLE exams(id int, start_time timestamp, end_time timestamp, duration int, status text default 'published', deleted_at timestamp);
    CREATE TABLE exam_attempts(id int, exam_id int, status text, start_time timestamp, submit_time timestamp);
    CREATE TABLE user_answers(attempt_id int, created_at timestamp);
    INSERT INTO exams VALUES (1,NULL,NULL,60),(2,now()-interval '2 hours',now()+interval '1 minute',20),
      (3,now()-interval '1 hour',now()-interval '5 minutes',120),(4,NULL,NULL,0);
    INSERT INTO exam_attempts VALUES
      (1,1,'in_progress',now()-interval '61 minutes',NULL),
      (2,2,'in_progress',now()-interval '90 minutes',NULL),
      (3,3,'in_progress',now()-interval '10 minutes',NULL),
      (4,1,'practice',now()-interval '4 hours',NULL),
      (5,1,'practice',now()-interval '1 day',NULL),
      (6,4,'in_progress',now(),NULL),
      (7,1,'completed',now(),now()),
      (8,1,'abandoned',now(),NULL),
      (9,1,'in_progress',now(),NULL);
    INSERT INTO user_answers VALUES (4,now());`);
  assert.deepEqual(await activity(pg),{timed:3,untimed:2,submitting:1,opening:0,clear:false});
  assert.equal(await reserve(pg),false);
  await pg.exec('DELETE FROM exam_attempts');
  await pg.exec("INSERT INTO exams VALUES (5,now()+interval '4 minutes',now()+interval '1 hour',56)");
  assert.equal(await reserve(pg),false);
  await pg.exec("UPDATE exams SET status='draft' WHERE id=5");
  assert.equal(await reserve(pg),true);
  assert.equal(await reserve(pg),false);
  await assert.rejects(withStartGate(pool, () => 1), e => e.retryAfter > 0);
  await pg.exec("UPDATE exam_deploy_gate SET hold_until=now()-interval '1 second'");
  assert.equal(await withStartGate(pool, () => 1),1);
});
