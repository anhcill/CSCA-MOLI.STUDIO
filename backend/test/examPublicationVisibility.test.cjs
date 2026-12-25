const assert = require('node:assert/strict');
const test = require('node:test');

const { pool } = require('../src/config/database');
const Exam = require('../src/models/Exam');
const ExamAttempt = require('../src/models/ExamAttempt');
const examController = require('../src/controllers/examController');

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test('learner exam queries only return published exams', async () => {
  const originalQuery = pool.query;
  const statements = [];
  pool.query = async (sql) => {
    statements.push(sql);
    return { rows: [] };
  };

  try {
    await Exam.getSummaryForUser(238, 7);
    await Exam.getById(238, false);
    await Exam.getLobby();
    await Exam.getBySubject('MATH', 7);

    assert.equal(statements.length, 7);
    for (const sql of statements) {
      assert.match(sql, /e\.is_hidden\s+IS NOT TRUE/);
      assert.match(sql, /e\.status\s*=\s*'published'/);
      assert.match(sql, /e\.deleted_at\s+IS\s+NULL/);
    }
  } finally {
    pool.query = originalQuery;
  }
});

test('hidden published exams are unavailable even if a model returns one', async (t) => {
  const hidden = async () => ({ id: 238, status: 'published', is_hidden: true });
  t.mock.method(Exam, 'getById', hidden);
  t.mock.method(Exam, 'getSummaryForUser', hidden);
  const start = t.mock.method(ExamAttempt, 'start', async () => assert.fail('unexpected start'));
  const req = { params: { examId: '238' }, user: { id: 7, role: 'student' }, body: {}, query: {} };
  for (const action of ['getExamDetail', 'getExamPreflight', 'getDownloadableExam', 'startExam']) {
    const res = createResponse();
    await examController[action](req, res);
    assert.equal(res.statusCode, 404, action);
  }
  assert.equal(start.mock.callCount(), 0);
});

test('paper, solution and previous results require a visible exam', async (t) => {
  const query = t.mock.method(pool, 'query', async () => ({ rows: [] }));
  const req = { params: { examId: '238', attemptId: '99' }, user: { id: 7 }, query: {} };
  for (const action of ['getExamPaper', 'getExamSolution', 'getAttemptDetail']) {
    const res = createResponse();
    await examController[action](req, res);
    assert.equal(res.statusCode, action === 'getAttemptDetail' ? 404 : 403, action);
  }
  assert.equal(query.mock.callCount(), 3);
  for (const call of query.mock.calls) {
    assert.match(call.arguments[0], /e\.is_hidden IS NOT TRUE/);
  }
});

test('public exam detail returns 404 when a draft reaches the controller', async () => {
  const originalGetById = Exam.getById;
  Exam.getById = async () => ({ id: 238, status: 'draft', deleted_at: null });

  try {
    const res = createResponse();
    await examController.getExamDetail({ params: { examId: '238' }, user: null }, res);
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.success, false);
  } finally {
    Exam.getById = originalGetById;
  }
});

test('preflight returns 404 when a draft reaches the controller', async () => {
  const originalGetSummaryForUser = Exam.getSummaryForUser;
  Exam.getSummaryForUser = async () => ({ id: 238, status: 'draft', deleted_at: null });

  try {
    const res = createResponse();
    await examController.getExamPreflight({ params: { examId: '238' }, user: { id: 7 } }, res);
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.success, false);
  } finally {
    Exam.getSummaryForUser = originalGetSummaryForUser;
  }
});

test('start endpoint never creates an attempt for a draft exam', async () => {
  const originalGetById = Exam.getById;
  const originalStart = ExamAttempt.start;
  let startCalled = false;

  Exam.getById = async () => ({ id: 238, status: 'draft', deleted_at: null });
  ExamAttempt.start = async () => {
    startCalled = true;
    throw new Error('must not start a draft exam');
  };

  try {
    const res = createResponse();
    await examController.startExam({
      params: { examId: '238' },
      body: {},
      user: { id: 7, role: 'user' },
    }, res);

    assert.equal(res.statusCode, 404);
    assert.equal(res.body.success, false);
    assert.equal(startCalled, false);
  } finally {
    Exam.getById = originalGetById;
    ExamAttempt.start = originalStart;
  }
});
