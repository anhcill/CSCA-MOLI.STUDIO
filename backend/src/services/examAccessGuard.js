const { createHmac, randomBytes } = require('node:crypto');
const { isIP } = require('node:net');
const { ipKeyGenerator } = require('express-rate-limit');
const { pool } = require('../config/database');
const AuditLog = require('../utils/auditLog');
const riskMail = require('./examRiskMail');

// Aliases ea (attempt) and e (exam). Derive the decision from persisted data,
// including for old attempts, rather than trusting elapsed time from the browser.
// Only internal SQL aliases are passed here, never request values.
const quickSubmission = (attempt, exam, sparse = false) => `(
  ${exam}.start_time IS NULL AND ${attempt}.status = 'completed'
  AND ${attempt}.submit_time IS NOT NULL
  AND ${attempt}.submit_time <= ${attempt}.created_at + INTERVAL '${sparse ? 30 : 10} seconds'
  ${sparse ? `AND ${exam}.total_questions >= 10` : ''}
  AND NOT EXISTS (
    SELECT 1 FROM user_answers submitted
    WHERE submitted.attempt_id = ${attempt}.id
      AND (submitted.selected_answer_id IS NOT NULL
        OR NULLIF(BTRIM(submitted.selected_answer_key), '') IS NOT NULL
        OR NULLIF(BTRIM(submitted.essay_answer), '') IS NOT NULL)
    ${sparse ? 'OFFSET 2' : ''}
  )
)`;

const rapidBlankSql = quickSubmission('ea', 'e');
const sparseSql = quickSubmission('ea', 'e', true);
const windowSeconds = 600;
const limits = { account: 10, guest: 12, network: 40, sharedAccount: 4, blanks: 3, sparse: 4, instant: 6 };

// Allow an isolated blank after two seconds. Only look back for the
// uncommon case of a fast empty submission, never for a regular completion.
const restrictedBlankSql = `(CASE WHEN ${rapidBlankSql} THEN
  ea.submit_time <= ea.created_at + INTERVAL '2 seconds' OR (
    SELECT COUNT(DISTINCT prior.exam_id)
    FROM exam_attempts prior JOIN exams previous_exam ON previous_exam.id = prior.exam_id
    WHERE prior.user_id = ea.user_id AND prior.exam_id <> ea.exam_id
      AND prior.submit_time > ea.submit_time - INTERVAL '${windowSeconds} seconds'
      AND prior.submit_time <= ea.submit_time
      AND ${quickSubmission('prior', 'previous_exam')}
  ) >= ${limits.blanks - 1}
  ELSE FALSE END)`;

// Unlike the distinct-exam limit, this also covers repeated fresh attempts
// at the same exam. A retry of the same submission is still just one attempt.
const sparseBurstSql = `(CASE WHEN ${sparseSql} THEN EXISTS (
  SELECT 1 FROM exam_attempts prior JOIN exams previous_exam ON previous_exam.id = prior.exam_id
  WHERE prior.user_id = ea.user_id AND prior.id <> ea.id
    AND prior.submit_time > ea.submit_time - INTERVAL '${windowSeconds} seconds'
    AND (prior.submit_time, prior.id) < (ea.submit_time, ea.id)
    AND ${quickSubmission('prior', 'previous_exam', true)}
  OFFSET ${limits.sparse - 2}
) ELSE FALSE END)`;
const restrictedReviewSql = `(${restrictedBlankSql} OR ${sparseBurstSql})`;
const reviewAllowedSql = `(ea.status = 'completed' AND NOT ${restrictedReviewSql}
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
function decide({ account, network, blanks, sparse, guest, repeat, starting }) {
  if (sparse >= limits.sparse && (starting || !repeat)) return 'sparse';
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
  CREATE INDEX IF NOT EXISTS exam_access_windows_time ON exam_access_windows(seen_at);
  CREATE TABLE IF NOT EXISTS exam_practice_restrictions (
    user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    exam_ids integer[] NOT NULL,
    trigger_attempt_id bigint NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT now() + interval '168 hours',
    lifted_at timestamptz
  )`;

async function activeRestriction(client, userId) {
  const { rows } = await client.query(
    `SELECT expires_at, CEIL(EXTRACT(epoch FROM expires_at - now()))::int AS remaining
     FROM exam_practice_restrictions
     WHERE user_id = $1 AND lifted_at IS NULL AND expires_at > now()`, [userId]);
  return rows[0];
}

// Use the server's submission timestamp, not the time spent waiting for a
// connection or an account lock. One exam contributes at most once.
async function recordInstant(client, account, userId, examId, attemptId, submittedAt) {
  await client.query(
    `INSERT INTO exam_access_windows(scope,kind,exam_id,seen_at) VALUES ($1,'instant',$2,$3)
     ON CONFLICT (scope,kind,exam_id) DO UPDATE
       SET seen_at = GREATEST(exam_access_windows.seen_at, EXCLUDED.seen_at)`,
    [account, examId, submittedAt]);
  const { rows } = await client.query(
    `WITH recent AS (
       SELECT exam_id, seen_at, MAX(seen_at) OVER () AS last_submission
       FROM exam_access_windows WHERE scope = $3 AND kind = 'instant'
     )
     INSERT INTO exam_practice_restrictions(user_id, exam_ids, trigger_attempt_id)
     SELECT $1, array_agg(exam_id ORDER BY seen_at, exam_id), $2
     FROM recent
     WHERE seen_at > last_submission - $4 * interval '1 second'
     HAVING COUNT(*) >= $5
     ON CONFLICT (user_id) DO UPDATE
       SET started_at = now(), expires_at = EXCLUDED.expires_at, lifted_at = NULL,
           exam_ids = EXCLUDED.exam_ids, trigger_attempt_id = EXCLUDED.trigger_attempt_id
       WHERE exam_practice_restrictions.expires_at <= now()
          OR exam_practice_restrictions.lifted_at IS NOT NULL
     RETURNING expires_at, exam_ids`,
    [userId, attemptId, account, windowSeconds, limits.instant]);
  return rows[0];
}

let ready;
function ensureSchema() {
  if (!ready) ready = pool.query(schema).catch(err => { ready = null; throw err; });
  return ready;
}
let cleanupAt = 0;
async function track(db, { userId, network, examId, blank, sparse, instant, submittedAt, attemptId, starting, review }) {
  const account = userId ? 'user:' + userId : null;
  const ip = network && (userId ? network : 'guest:' + network);
  const submitting = blank || sparse || instant;
  const scopes = submitting ? [account] : [account, ip].filter(Boolean);
  if (!scopes.length) return null;
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // Serialize simultaneous tabs/requests, always locking in the same order.
    for (const scope of scopes) {
      await client.query('SELECT pg_advisory_xact_lock(45121, hashtext($1))', [scope]);
    }
    if (account && !submitting && !review) {
      const restriction = await activeRestriction(client, userId);
      if (restriction) {
        await client.query('COMMIT');
        return { reason: 'practice_ban', retryAfter: restriction.remaining, expiresAt: restriction.expires_at };
      }
    }
    const restriction = instant && await recordInstant(client, account, userId, examId, attemptId, submittedAt);
    if (restriction) {
      await client.query('COMMIT');
      return { alert: true, signal: 'practice_ban', expiresAt: restriction.expires_at, examIds: restriction.exam_ids };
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
    const quickAttempts = rows.filter(r => r.kind.startsWith('short:'));
    const repeat = (account ? own : shared).some(r => r.exam_id === examId);
    const reason = submitting ? null : decide({
      account: own.length, network: shared.length, blanks: blanks.length, guest: !account, repeat,
      sparse: quickAttempts.length, starting,
    });
    const blankCount = blanks.length + Number(blank && !blanks.some(r => r.exam_id === examId));
    const shortKind = 'short:' + attemptId;
    const sparseCount = quickAttempts.length + Number(sparse && !quickAttempts.some(r => r.kind === shortKind));
    const kinds = submitting ? [blank && 'blank', sparse && shortKind].filter(Boolean) : ['open'];
    if (!reason && kinds.length && (submitting || !repeat)) {
      await client.query(
        `INSERT INTO exam_access_windows(scope, kind, exam_id)
         SELECT s, k, $3 FROM unnest($1::text[]) s CROSS JOIN unnest($2::text[]) k
         ON CONFLICT (scope, kind, exam_id) DO UPDATE SET seen_at = now()
         WHERE exam_access_windows.seen_at <= now() - $4 * interval '1 second'`,
        [scopes, kinds, examId, windowSeconds]);
    }
    let signal = reason;
    if (blank && blankCount >= limits.blanks) signal = 'blanks';
    else if (sparse && sparseCount >= limits.sparse) signal = 'sparse';
    let alert = false;
    if (signal) {
      const marker = await client.query(
        `INSERT INTO exam_access_windows(scope, kind, exam_id) VALUES ($1, $2, 0)
         ON CONFLICT (scope, kind, exam_id) DO UPDATE SET seen_at = now()
         WHERE exam_access_windows.seen_at <= now() - interval '30 minutes'
         RETURNING 1`, [account || ip, 'alert:' + signal]);
      alert = marker.rowCount > 0;
    }
    await client.query('COMMIT');
    const wait = (list, max) => list[list.length - max]?.remaining || 0;
    const retryAfter = Math.max(1, wait(quickAttempts, limits.sparse), wait(blanks, limits.blanks), wait(own, limits.account),
      account ? Math.min(wait(shared, limits.network), wait(own, limits.sharedAccount))
        : wait(shared, limits.guest));
    return { reason, retryAfter, alert, signal, blankCount, sparseCount, opened: (account ? own : shared).length };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function record(req, examId, options = {}) {
  const userId = req.user?.id || null;
  if (req.user?.role === 'admin') return null;
  await ensureSchema();
  if (Date.now() >= cleanupAt) {
    cleanupAt = Date.now() + 60000;
    pool.query("DELETE FROM exam_access_windows WHERE seen_at < now() - interval '30 minutes'")
      .catch(err => console.error('[ExamGuard] cleanup:', err.message));
  }
  const event = await track(pool, { userId, network: networkKey(req), examId: Number(examId), ...options });
  if (event?.alert) {
    const actor = userId ? 'Tài khoản #' + userId : 'Khách cùng mạng';
    const { attemptId } = options;
    if (event.signal === 'practice_ban') {
      const id = await AuditLog.notify({
        type: 'exam_risk', severity: 'high', title: 'Đã tạm dừng mở đề luyện tập trong 7 ngày',
        message: `${actor} nộp ${event.examIds.length} đề khác nhau trong 10 phút, mỗi lượt tối đa 2 giây. Hết hạn lúc ${formatExpiry(event.expiresAt)}.`,
        userId, entityType: 'user', entityId: userId,
        metadata: { source: 'exam_access_guard', mailStatus: 'pending', reason: event.signal, examIds: event.examIds, attemptId, expiresAt: event.expiresAt },
      });
      riskMail.sendNow(id);
      return event;
    }
    let message = `${actor} đã mở ${event.opened} đề khác nhau trong 10 phút và bị giới hạn mở thêm.`;
    if (event.signal === 'blanks') {
      message = `${actor} nộp trống ${event.blankCount} đề khác nhau trong 10 phút, mỗi bài tối đa 10 giây.`;
    } else if (event.signal === 'sparse') {
      message = `${actor} nộp ${event.sparseCount} bài trong 10 phút. Mỗi bài kéo dài tối đa 30 giây và có tối đa 2 câu trả lời.`;
    }
    const notificationId = await AuditLog.notify({
      type: 'exam_risk', severity: ['blanks', 'sparse'].includes(event.signal) ? 'high' : 'medium',
      title: 'Cần kiểm tra hoạt động mở đề', message, userId,
      entityType: userId ? 'user' : 'exam', entityId: userId || examId,
      metadata: { source: 'exam_access_guard', mailStatus: 'pending', examId, attemptId, reason: event.signal, blankCount: event.blankCount, sparseCount: event.sparseCount, opened: event.opened },
    });
    // A failed insert should not suppress the next alert for half an hour.
    if (!notificationId) {
      const scope = userId ? 'user:' + userId : 'guest:' + networkKey(req);
      await pool.query("DELETE FROM exam_access_windows WHERE scope = $1 AND kind = $2", [scope, 'alert:' + event.signal])
        .catch(err => console.error('[ExamGuard] alert retry:', err.message));
    } else riskMail.sendNow(notificationId);
  }
  return event;
}

function formatExpiry(value) {
  return new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) + ' (giờ Việt Nam)';
}

async function allowOpen(req, res, exam, { starting = false, review = false } = {}) {
  if (exam.start_time) return true;
  const event = await record(req, exam.id, { starting, review });
  if (!event?.reason) return true;
  res.set('Retry-After', String(event.retryAfter));
  if (event.reason === 'practice_ban') {
    res.status(403).json({
      success: false, code: 'PRACTICE_SUSPENDED', expiresAt: event.expiresAt,
      message: `Tài khoản tạm dừng mở đề luyện tập mới đến ${formatExpiry(event.expiresAt)} do nộp nhiều đề trong thời gian rất ngắn. Bạn vẫn có thể tiếp tục bài đang làm. Vui lòng liên hệ hỗ trợ nếu có nhầm lẫn.`,
    });
    return false;
  }
  res.status(429).json({
    success: false, code: 'EXAM_OPEN_LIMIT', retryAfter: event.retryAfter,
    message: `Bạn đã mở hoặc nộp nhiều bài trong thời gian ngắn. Hãy thử lại sau ${Math.ceil(event.retryAfter / 60)} phút. Bạn vẫn có thể tiếp tục bài đang làm.`,
  });
  return false;
}

async function recordSubmission(req, attempt) {
  if (attempt.already_completed || attempt.duration_seconds > 31) return;
  const { rows } = await pool.query(
    `SELECT ea.exam_id, (ea.submit_time AT TIME ZONE 'UTC')::text AS submitted_at,
       ${rapidBlankSql} AS blank, ${sparseSql} AS sparse,
       (e.start_time IS NULL AND ea.status = 'completed'
         AND ea.submit_time - ea.created_at BETWEEN interval '0' AND interval '2 seconds') AS instant
     FROM exam_attempts ea JOIN exams e ON e.id = ea.exam_id
     WHERE ea.id = $1 AND ea.user_id = $2`, [attempt.id, req.user.id]);
  const row = rows[0];
  if (row?.blank || row?.sparse || row?.instant) {
    await record(req, row.exam_id, {
      blank: row.blank, sparse: row.sparse, instant: row.instant,
      submittedAt: row.submitted_at, attemptId: attempt.id,
    });
  }
}

module.exports = { allowOpen, recordSubmission, restrictedReviewSql, reviewAllowedSql, schema, track, ensureSchema };
