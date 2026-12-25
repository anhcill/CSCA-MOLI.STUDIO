const { createHmac, randomBytes } = require('node:crypto');
const { isIP } = require('node:net');
const { ipKeyGenerator } = require('express-rate-limit');
const { pool } = require('../config/database');
const AuditLog = require('../utils/auditLog');

// Aliases ea (attempt) and e (exam). Derive the decision from persisted data,
// including for old attempts, rather than trusting elapsed time from the browser.
// Only internal SQL aliases are passed here, never request values.
const quickBlank = (attempt, exam) => `(
  ${exam}.start_time IS NULL AND ${attempt}.status = 'completed'
  AND ${attempt}.submit_time IS NOT NULL
  AND ${attempt}.submit_time <= ${attempt}.created_at + INTERVAL '10 seconds'
  AND NOT EXISTS (
    SELECT 1 FROM user_answers submitted
    WHERE submitted.attempt_id = ${attempt}.id
      AND (submitted.selected_answer_id IS NOT NULL
        OR NULLIF(BTRIM(submitted.selected_answer_key), '') IS NOT NULL
        OR NULLIF(BTRIM(submitted.essay_answer), '') IS NOT NULL)
  )
)`;

const rapidBlankSql = quickBlank('ea', 'e');
const windowSeconds = 600;
const limits = { account: 10, guest: 12, network: 40, sharedAccount: 4, blanks: 3 };

// Allow an isolated blank after two seconds. Only look back for the
// uncommon case of a fast empty submission, never for a regular completion.
const restrictedBlankSql = `(CASE WHEN ${rapidBlankSql} THEN
  ea.submit_time <= ea.created_at + INTERVAL '2 seconds' OR (
    SELECT COUNT(DISTINCT prior.exam_id)
    FROM exam_attempts prior JOIN exams previous_exam ON previous_exam.id = prior.exam_id
    WHERE prior.user_id = ea.user_id AND prior.exam_id <> ea.exam_id
      AND prior.submit_time > ea.submit_time - INTERVAL '${windowSeconds} seconds'
      AND prior.submit_time <= ea.submit_time
      AND ${quickBlank('prior', 'previous_exam')}
  ) >= ${limits.blanks - 1}
  ELSE FALSE END)`;

const reviewAllowedSql = `(ea.status = 'completed' AND NOT ${restrictedBlankSql}
  AND (e.start_time IS NULL OR (e.end_time IS NOT NULL AND e.end_time <= CURRENT_TIMESTAMP)))`;

const ipSecret = process.env.EXAM_GUARD_SECRET || process.env.JWT_SECRET || randomBytes(32);
function networkKey(req) {
  // Express resolves the trusted proxy chain. Do not use arbitrary client headers.
  const resolved = req.ip?.replace(/^::ffff:/i, '');
  const ip = resolved && isIP(resolved) ? resolved : req.socket?.remoteAddress;
  if (!ip || !isIP(ip)) return null;
  return 'ip:' + createHmac('sha256', ipSecret).update(ipKeyGenerator(ip)).digest('hex');
}

// A shared network alone never blocks a signed-in student opening their first few exams.
function decide({ account, network, blanks, guest, repeat }) {
  if (repeat) return null;
  if (guest) return network >= limits.guest ? 'guest' : null;
  if (blanks >= limits.blanks) return 'blanks';
  if (account >= limits.account) return 'account';
  if (network >= limits.network && account >= limits.sharedAccount) return 'network';
  return null;
}

// Short-lived counters shared across workers. One row per distinct exam, not
// per request. A refresh never extends the window. No raw IPs or tokens stored.
const schema = `
  CREATE TABLE IF NOT EXISTS exam_access_windows (
    scope text NOT NULL, kind text NOT NULL, exam_id integer NOT NULL,
    seen_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (scope, kind, exam_id)
  );
  CREATE INDEX IF NOT EXISTS exam_access_windows_time ON exam_access_windows(seen_at)`;

let ready;
let cleanupAt = 0;
async function track(db, { userId, network, examId, blank = false }) {
  const account = userId ? 'user:' + userId : null;
  const ip = network && (userId ? network : 'guest:' + network);
  const scopes = blank ? [account] : [account, ip].filter(Boolean);
  if (!scopes.length) return null;
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // Serialize simultaneous tabs/requests, always locking in the same order.
    for (const scope of scopes) {
      await client.query('SELECT pg_advisory_xact_lock(45121, hashtext($1))', [scope]);
    }
    const { rows } = await client.query(
      `SELECT scope, kind, exam_id,
              CEIL(EXTRACT(epoch FROM seen_at + $2 * interval '1 second' - now()))::int AS remaining
       FROM exam_access_windows
       WHERE scope = ANY($1::text[]) AND seen_at > now() - $2 * interval '1 second'
       ORDER BY seen_at`, [scopes, windowSeconds]);
    const own = rows.filter(r => r.scope === account && r.kind === 'open');
    const shared = rows.filter(r => r.scope === ip && r.kind === 'open');
    const blanks = rows.filter(r => r.kind === 'blank');
    const repeat = (account ? own : shared).some(r => r.exam_id === examId);
    const reason = blank ? null : decide({
      account: own.length, network: shared.length, blanks: blanks.length, guest: !account, repeat,
    });
    const blankCount = blanks.length + Number(blank && !blanks.some(r => r.exam_id === examId));
    if (!reason && (blank || !repeat)) {
      await client.query(
        `INSERT INTO exam_access_windows(scope, kind, exam_id)
         SELECT unnest($1::text[]), $2, $3
         ON CONFLICT (scope, kind, exam_id) DO UPDATE SET seen_at = now()
         WHERE exam_access_windows.seen_at <= now() - $4 * interval '1 second'`,
        [scopes, blank ? 'blank' : 'open', examId, windowSeconds]);
    }
    const signal = blank && blankCount >= limits.blanks ? 'blanks' : reason;
    let alert = false;
    if (signal) {
      const marker = await client.query(
        `INSERT INTO exam_access_windows(scope, kind, exam_id) VALUES ($1, 'alert', 0)
         ON CONFLICT (scope, kind, exam_id) DO UPDATE SET seen_at = now()
         WHERE exam_access_windows.seen_at <= now() - interval '30 minutes'
         RETURNING 1`, [account || ip]);
      alert = marker.rowCount > 0;
    }
    await client.query('COMMIT');
    const wait = (list, max) => list[list.length - max]?.remaining || 0;
    const retryAfter = Math.max(1, wait(blanks, limits.blanks), wait(own, limits.account),
      account ? Math.min(wait(shared, limits.network), wait(own, limits.sharedAccount))
        : wait(shared, limits.guest));
    return { reason, retryAfter, alert, signal, blankCount, opened: (account ? own : shared).length };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function record(req, examId, blank = false, attemptId = null) {
  const userId = req.user?.id || null;
  if (req.user?.role === 'admin') return null;
  if (!ready) ready = pool.query(schema).catch(err => { ready = null; throw err; });
  await ready;
  if (Date.now() >= cleanupAt) {
    cleanupAt = Date.now() + 60000;
    pool.query("DELETE FROM exam_access_windows WHERE seen_at < now() - interval '30 minutes'")
      .catch(err => console.error('[ExamGuard] cleanup:', err.message));
  }
  const event = await track(pool, { userId, network: networkKey(req), examId: Number(examId), blank });
  if (event?.alert) {
    const actor = userId ? 'Tài khoản #' + userId : 'Khách cùng mạng';
    const message = event.signal === 'blanks'
      ? `${actor} nộp trống ${event.blankCount} đề khác nhau trong 10 phút, mỗi bài tối đa 10 giây.`
      : `${actor} đã mở ${event.opened} đề khác nhau trong 10 phút và bị giới hạn mở thêm.`;
    const notificationId = await AuditLog.notify({
      type: 'exam_risk', severity: event.signal === 'blanks' ? 'high' : 'medium',
      title: 'Cần kiểm tra hoạt động mở đề', message, userId,
      entityType: userId ? 'user' : 'exam', entityId: userId || examId,
      metadata: { source: 'exam_access_guard', examId, attemptId, reason: event.signal, blankCount: event.blankCount, opened: event.opened },
    });
    // A failed insert should not suppress the next alert for half an hour.
    if (!notificationId) {
      const scope = userId ? 'user:' + userId : 'guest:' + networkKey(req);
      await pool.query("DELETE FROM exam_access_windows WHERE scope = $1 AND kind = 'alert'", [scope])
        .catch(err => console.error('[ExamGuard] alert retry:', err.message));
    }
  }
  return event;
}

async function allowOpen(req, res, exam) {
  if (exam.start_time) return true;
  const event = await record(req, exam.id);
  if (!event?.reason) return true;
  res.set('Retry-After', String(event.retryAfter));
  res.status(429).json({
    success: false, code: 'EXAM_OPEN_LIMIT', retryAfter: event.retryAfter,
    message: `Bạn đã mở nhiều đề trong thời gian ngắn. Hãy thử lại sau ${Math.ceil(event.retryAfter / 60)} phút. Bạn vẫn có thể tiếp tục bài đang làm.`,
  });
  return false;
}

async function recordSubmission(req, attempt) {
  if (attempt.already_completed || attempt.duration_seconds > 11) return;
  const { rows } = await pool.query(
    `SELECT ea.exam_id FROM exam_attempts ea JOIN exams e ON e.id = ea.exam_id
     WHERE ea.id = $1 AND ea.user_id = $2 AND ${rapidBlankSql}`, [attempt.id, req.user.id]);
  if (rows.length) await record(req, rows[0].exam_id, true, attempt.id);
}

module.exports = { allowOpen, recordSubmission, restrictedBlankSql, reviewAllowedSql, schema, track };
