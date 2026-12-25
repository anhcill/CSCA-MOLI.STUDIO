const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const guard = require('../src/services/examAccessGuard');
const { pool } = require('../src/config/database');
const AuditLog = require('../src/utils/auditLog');
const Exam = require('../src/models/Exam');
const Attempt = require('../src/models/ExamAttempt');
const controller = require('../src/controllers/examController');

const db = new PGlite();
const client = {
  async query(sql, params) {
    const result = await db.query(sql, params);
    return { rows: result.rows, rowCount: result.rows.length };
  },
  release() {},
};
const database = { connect: async () => client };
const open = (examId, userId = 1, network = 'campus') => guard.track(database, { examId, userId, network });
const response = () => ({
  set(name, value) { this[name] = value; },
  status(n) { this.code = n; return this; },
  json(body) { this.body = body; },
});

before(async () => {
  await db.exec('CREATE TABLE users(id int PRIMARY KEY); INSERT INTO users VALUES (1),(2),(3),(4)');
  await db.exec(guard.schema);
  await db.exec(`
    CREATE TABLE exams(id int, start_time timestamp, end_time timestamp, total_questions int DEFAULT 40);
    CREATE TABLE exam_attempts(id int, exam_id int, user_id int, status text, created_at timestamp, submit_time timestamp);
    CREATE TABLE user_answers(attempt_id int, selected_answer_id int, selected_answer_key text, essay_answer text);
    INSERT INTO exams(id,start_time,end_time) VALUES (1,NULL,NULL),(2,NULL,NULL),(3,NULL,NULL),
      (4,now()-interval '1 hour',now()+interval '1 hour'),(5,now()-interval '2 hours',now()-interval '1 hour');
    INSERT INTO exam_attempts SELECT i,i,1,'completed',now()-interval '1 second',now() FROM generate_series(1,5) i;
    INSERT INTO exam_attempts VALUES (6,1,1,'completed',now()-interval '2 minutes',now()),
      (7,1,1,'in_progress',now(),NULL),(8,1,3,'completed',now(),now()),(9,1,3,'completed',now(),now());
    INSERT INTO user_answers VALUES (8,NULL,NULL,'Bài tự luận'),(9,42,'B',NULL);
    INSERT INTO exam_attempts VALUES
      (10,1,2,'completed',now()-interval '27 seconds',now()-interval '20 seconds'),
      (11,2,2,'completed',now()-interval '17 seconds',now()-interval '10 seconds'),
      (12,3,2,'completed',now()-interval '7 seconds',now());
  `);
});
beforeEach(t => {
  t.mock.method(require('../src/services/examRiskMail'), 'sendNow', () => {});
  return db.exec('TRUNCATE exam_access_windows, exam_practice_restrictions');
});
after(() => db.close());

test('counts distinct exams across IP changes, permits repeats and expires automatically', async () => {
  for (let i = 1; i <= 10; i++) assert.equal((await open(i)).reason, null);
  assert.equal((await open(1)).reason, null);
  const limit = await open(11, 1, 'mobile');
  assert.equal(limit.reason, 'account');
  assert.ok(limit.retryAfter > 0 && limit.retryAfter <= 600);
  assert.equal(limit.alert, true);
  assert.equal((await open(12)).alert, false);
  await db.exec("UPDATE exam_access_windows SET seen_at = now() - interval '11 minutes'");
  assert.equal((await open(11)).reason, null);
});

test('guests have a separate IP quota and students on shared Wi-Fi retain individual access', async () => {
  for (let i = 1; i <= 12; i++) assert.equal((await open(i, null)).reason, null);
  assert.equal((await open(13, null)).reason, 'guest');
  for (let i = 1; i <= 40; i++) assert.equal((await open(i, i)).reason, null);
  for (let i = 41; i <= 44; i++) assert.equal((await open(i, 80)).reason, null);
  assert.equal((await open(45, 80)).reason, 'network');
  assert.equal((await open(45, 81)).reason, null);
});

test('review decisions preserve answered, slow, and finished room attempts', async () => {
  const { rows } = await db.query(`SELECT ea.id FROM exam_attempts ea JOIN exams e ON e.id=ea.exam_id
    WHERE ${guard.reviewAllowedSql} ORDER BY ea.id`);
  assert.deepEqual(rows.map(r => r.id), [5, 6, 8, 9, 10, 11]);
});

test('rapid empty submissions trigger one admin alert and block only new opens', async t => {
  t.mock.method(pool, 'connect', database.connect);
  t.mock.method(pool, 'query', (sql, params) => sql === guard.schema ? db.exec(sql) : client.query(sql, params));
  const notify = t.mock.method(AuditLog, 'notify', async () => 1);
  const req = { user: { id: 1 }, ip: '192.0.2.10' };
  for (const id of [1, 2, 3]) {
    assert.equal(await guard.allowOpen(req, response(), { id }), true);
    await guard.recordSubmission(req, { id, duration_seconds: 1 });
    await guard.recordSubmission(req, { id, already_completed: true });
    if (id < 3) assert.equal(notify.mock.callCount(), 0);
  }
  assert.equal(notify.mock.callCount(), 1);
  assert.equal(notify.mock.calls[0].arguments[0].metadata.blankCount, 3);
  assert.equal(require('../src/services/examRiskMail').sendNow.mock.callCount(), 1);
  const res = response();
  assert.equal(await guard.allowOpen(req, res, { id: 20 }), false);
  assert.equal(res.code, 429);
  assert.ok(Number(res['Retry-After']) > 0);
  assert.equal(await guard.allowOpen(req, response(), { id: 1 }), true);
  assert.equal(await guard.allowOpen(req, response(), { id: 21, start_time: new Date() }), true);
  assert.equal(notify.mock.callCount(), 1);
});

test('a restricted result contains score only and never loads questions or solutions', async t => {
  const query = t.mock.method(pool, 'query', async () => ({ rows: [{
    id: 9, exam_id: 1, status: 'completed', rapid_submission: true, has_solution_file: true,
    solution_video_url: 'private', solution_description: 'private', total_score: 0,
  }] }));
  const res = response();
  await controller.getAttemptDetail({ params: { attemptId: 9 }, user: { id: 1 } }, res);
  const data = res.body.data;
  assert.equal(query.mock.callCount(), 1);
  assert.equal(data.review_lock_reason, 'rapid_submission');
  assert.deepEqual(data.answers, []);
  assert.equal(data.allow_download, false);
  assert.equal(data.has_solution_file, false);
  assert.equal(data.solution_video_url, undefined);
  assert.equal(data.solution_description, undefined);
});

function mockDatabase(t) {
  t.mock.method(pool, 'connect', database.connect);
  t.mock.method(pool, 'query', (sql, params) => sql === guard.schema ? db.exec(sql) : client.query(sql, params));
  return t.mock.method(AuditLog, 'notify', async () => 1);
}

test('six distinct exams in ten minutes at most two seconds each restrict practice for seven days', async t => {
  const notify = mockDatabase(t);
  const req = { user: { id: 3 }, ip: '192.0.2.55' };
  await db.exec(`
    INSERT INTO exams(id) SELECT generate_series(20,26);
    INSERT INTO exam_attempts SELECT i,i,3,'completed',now()-interval '2 seconds',now() FROM generate_series(20,26) i;
    INSERT INTO user_answers SELECT i,1,'A',NULL FROM generate_series(20,26) i, generate_series(1,3);
    INSERT INTO exam_attempts VALUES
      (27,26,3,'completed',now()-interval '2.001 seconds',now()),
      (28,4,3,'completed',now()-interval '1 second',now());
  `);
  for (const id of [20,21,22,23,24,24,27,28]) await guard.recordSubmission(req, { id });
  assert.equal(notify.mock.callCount(), 0);
  assert.equal(await guard.allowOpen(req, response(), { id: 22 }, { starting: true }), true);
  await guard.recordSubmission(req, { id: 25 });
  await guard.recordSubmission(req, { id: 26 });
  assert.equal(notify.mock.callCount(), 1);
  assert.equal(notify.mock.calls[0].arguments[0].metadata.reason, 'practice_ban');
  assert.equal(require('../src/services/examRiskMail').sendNow.mock.callCount(), 1);
  assert.equal(notify.mock.calls[0].arguments[0].metadata.examIds.length, 6);
  await db.exec('TRUNCATE exam_access_windows');
  const res = response();
  assert.equal(await guard.allowOpen(req, res, { id: 22 }, { starting: true }), false);
  assert.equal(res.code, 403);
  assert.equal(res.body.code, 'PRACTICE_SUSPENDED');
  assert.ok(+res['Retry-After'] > 604740 && +res['Retry-After'] <= 604800);
  assert.equal(await guard.allowOpen(req, response(), { id: 4, start_time: new Date() }), true);
  assert.equal(await guard.allowOpen(req, response(), { id: 22 }, { review: true }), true);
  assert.equal(await guard.allowOpen({ ...req, user: { id: 4 } }, response(), { id: 22 }), true);
  await db.exec("UPDATE exam_practice_restrictions SET expires_at=now()-interval '1 second'");
  assert.equal(await guard.allowOpen(req, response(), { id: 22 }, { starting: true }), true);
});

test('instant submissions outside the window do not count', async () => {
  for (let i = 1; i <= 6; i++) {
    const submittedAt = new Date(Date.now() - (i === 6 ? 0 : 601000));
    const event = await guard.track(database, { userId: 2, examId: i, attemptId: i, instant: true, submittedAt });
    assert.equal(event.alert, false);
  }
});

test('four short submissions with two responses on one exam pause new starts, not reads', async t => {
  const notify = mockDatabase(t);
  const req = { user: { id: 4 }, ip: '192.0.2.1' };
  await db.exec(`
    INSERT INTO exam_attempts SELECT i,1,4,'completed',now()-interval '22 seconds',now() FROM generate_series(31,35) i;
    INSERT INTO user_answers SELECT i,1,'A',NULL FROM generate_series(31,35) i, generate_series(1,2);
    INSERT INTO user_answers VALUES (35,2,'B',NULL);
  `);
  await guard.allowOpen(req, response(), { id: 1 });
  for (const id of [31,32,32,33,35]) await guard.recordSubmission(req, { id });
  assert.equal(notify.mock.callCount(), 0);
  await guard.recordSubmission(req, { id: 34 });
  assert.equal(notify.mock.calls[0].arguments[0].metadata.reason, 'sparse');
  assert.equal(await guard.allowOpen(req, response(), { id: 1 }), true);
  const res = response();
  assert.equal(await guard.allowOpen(req, res, { id: 1 }, { starting: true }), false);
  assert.equal(res.code, 429);
  const { rows } = await db.query(`SELECT ea.id FROM exam_attempts ea JOIN exams e ON e.id=ea.exam_id
    WHERE ea.user_id=4 AND ${guard.reviewAllowedSql} ORDER BY ea.id`);
  assert.deepEqual(rows.map(r => r.id), [31,32,33,35]);
});

test('only a saved practice response gets immediate feedback, independent of the request flag', async t => {
  let mode = 'in_progress';
  let answer = { selected_answer_id: 12, is_correct: true, score_awarded: 1 };
  t.mock.method(Attempt, 'saveAnswer', async () => answer);
  t.mock.method(require('../src/config/database'), 'query', async sql => ({
    rows: [sql.includes('FROM exam_attempts') ? { status: mode } : { correct_answer_key: 'B' }],
  }));
  const save = async () => {
    const res = response();
    await controller.saveAnswer({ params: { attemptId: '1' }, user: { id: 1 },
      body: { questionId: 3, answerKey: 'B', practiceMode: true } }, res);
    return res.body.data;
  };
  assert.deepEqual(await save(), { selected_answer_id: 12 });
  mode = 'practice';
  assert.equal((await save()).feedback.correct_answer_key, 'B');
  answer = { essay_answer: null, selected_answer_id: null };
  assert.equal((await save()).feedback, undefined);
});

test('resume bypasses new-open checks and pre-submission content excludes solutions', async t => {
  t.mock.method(Exam, 'getById', async () => ({
    id: 3, status: 'published', duration: 60, solution_description: 'private',
  }));
  t.mock.method(Exam, 'getQuestions', async () => [{ explanation_image_url: 'private', answers: [{ is_correct: true }] }]);
  t.mock.method(Attempt, 'expireOverdueInProgress', async () => []);
  const attempt = { id: 8, start_time: new Date(), status: 'in_progress' };
  t.mock.method(Attempt, 'getInProgress', async () => attempt);
  t.mock.method(Attempt, 'start', async () => attempt);
  t.mock.method(Attempt, 'getSavedAnswers', async () => []);
  t.mock.method(require('../src/models/UserActivity'), 'log', async () => {});
  const gate = t.mock.method(guard, 'allowOpen', async () => false);
  const res = response();
  await controller.startExam({ params: { examId: '3' }, user: { id: 1 }, body: {} }, res);
  assert.equal(gate.mock.callCount(), 0);
  assert.equal(res.body.data.isResume, true);
  assert.ok(!JSON.stringify(res.body).includes('private'));
  assert.ok(!JSON.stringify(res.body).includes('is_correct'));
});
