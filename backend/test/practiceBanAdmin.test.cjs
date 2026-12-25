const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const { pool } = require('../src/config/database');
const { schema } = require('../src/services/examAccessGuard');
const bans = require('../src/controllers/practiceBanController');
const riskMail = require('../src/services/examRiskMail');
const mail = require('../src/services/emailService');
const db = new PGlite();
const client = { query: (sql, args) => sql === schema ? db.exec(sql) : db.query(sql, args), release() {} };
const res = () => ({
  code: 200, set() {}, status(n) { this.code = n; return this; }, json(body) { this.body = body; },
});
const req = { params: { userId: '2' }, user: { id: 9 }, body: { triggerAttemptId: '105', reason: 'Đã kiểm tra lại' } };
const email = process.env.EXAM_RISK_ALERT_EMAIL;

before(async () => {
  process.env.EXAM_RISK_ALERT_EMAIL = 'admin@example.test';
  await db.exec(`
    CREATE TABLE users(id int PRIMARY KEY, full_name text, email text);
    INSERT INTO users VALUES (2,'Test','student@example.test'), (3,'Expired','expired@example.test');
    CREATE TABLE admin_audit_logs(admin_id int,action text,entity_type text,entity_id int,before_data jsonb,after_data jsonb,reason text);
    CREATE TABLE admin_notifications(id serial PRIMARY KEY,type text,title text,message text,user_id int,
      metadata jsonb,created_at timestamptz DEFAULT now());
  `);
  await db.exec(schema);
});
after(async () => {
  if (email == null) delete process.env.EXAM_RISK_ALERT_EMAIL;
  else process.env.EXAM_RISK_ALERT_EMAIL = email;
  await db.close();
});
beforeEach(async t => {
  t.mock.method(pool, 'query', client.query);
  t.mock.method(pool, 'connect', async () => client);
  await db.exec(`
    TRUNCATE exam_practice_restrictions, exam_access_windows, admin_audit_logs, admin_notifications;
    INSERT INTO exam_practice_restrictions(user_id,exam_ids,trigger_attempt_id,expires_at)
      VALUES (2,'{1,2,3,4,5,6}',105,now()+interval '7 days'),(3,'{1,2,3,4,5,6}',106,now()-interval '1 hour');
    INSERT INTO exam_access_windows(scope,kind,exam_id) VALUES ('user:2','instant',5),('user:3','open',6);
    INSERT INTO admin_notifications(id,type,title,message,user_id,metadata)
      VALUES (7,'exam_risk','Tạm dừng','Nộp liên tiếp',2,'{"source":"exam_access_guard","reason":"practice_ban","examIds":[1,2,3,4,5,6],"mailStatus":"pending"}');
  `);
});

test('list only active bans, lift once with audit and clear only that user’s counters', async () => {
  const list = res();
  await bans.list({}, list);
  assert.deepEqual(list.body.data.map(b => b.user_id), [2]);
  const response = res();
  await bans.lift(req, response);
  assert.equal(response.body.success, true);
  await bans.list({}, list);
  assert.deepEqual(list.body.data, []);
  await bans.lift(req, response);
  assert.equal(response.code, 409);
  const audit = await db.query('SELECT admin_id, entity_id, reason FROM admin_audit_logs');
  assert.deepEqual(audit.rows, [{ admin_id: 9, entity_id: 2, reason: req.body.reason }]);
  assert.deepEqual((await db.query('SELECT scope FROM exam_access_windows')).rows, [{ scope: 'user:3' }]);
});

test('reject stale attempts and missing reasons, leave the active restriction unchanged', async () => {
  for (const [body, code] of [[{ ...req.body, triggerAttemptId: '104' },409],[{ ...req.body, reason: ' ' },400]]) {
    const response = res();
    await bans.lift({ ...req, body }, response);
    assert.equal(response.code, code);
  }
  assert.equal((await db.query('SELECT lifted_at FROM exam_practice_restrictions WHERE user_id=2')).rows[0].lifted_at, null);
});

test('only one worker sends an alert, addressed to the configured admin, with the correct link', async t => {
  const send = t.mock.method(mail, '_send', async () => ({ sent: true }));
  await Promise.all([riskMail.dispatch(7), riskMail.dispatch(7)]);
  assert.equal(send.mock.callCount(), 1);
  const [payload] = send.mock.calls[0].arguments;
  assert.equal(payload.to, 'admin@example.test');
  assert.match(payload.html, /risk-center\?tab=practice-bans/);
  assert.equal((await db.query("SELECT metadata->>'mailStatus' AS status FROM admin_notifications")).rows[0].status, 'sent');
});

test('transient Brevo errors schedule a retry without duplicating immediate alerts', async t => {
  const send = t.mock.method(mail, '_send', async () => ({ sent: false }));
  await riskMail.dispatch(7);
  await riskMail.dispatch(7);
  assert.equal(send.mock.callCount(), 1);
  await db.exec("UPDATE admin_notifications SET metadata=metadata-'mailNextAt'");
  send.mock.mockImplementation(async () => ({ sent: true }));
  await riskMail.dispatch(7);
  assert.equal(send.mock.callCount(), 2);
});
