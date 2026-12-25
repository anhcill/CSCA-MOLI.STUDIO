const { pool } = require('../config/database');
const mail = require('./emailService');
const { getPrimaryFrontendUrl } = require('../utils/frontendUrl');

const maxAttempts = 4;
const recipient = () => process.env.EXAM_RISK_ALERT_EMAIL?.trim();

async function deliver(row) {
  const to = recipient();
  if (!to || !/^[^\s,;@]+@[^\s,;@]+$/.test(to)) throw new Error('Missing or invalid EXAM_RISK_ALERT_EMAIL');
  const meta = row.metadata;
  const tab = meta.reason === 'practice_ban' ? 'practice-bans' : 'notification';
  const url = getPrimaryFrontendUrl() + '/admin/risk-center?tab=' + tab;
  const when = new Date(row.created_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  const details = [
    row.message,
    'Ghi nhận lúc ' + when + ' (giờ Việt Nam).',
    meta.examIds?.length ? 'Mã đề liên quan: ' + meta.examIds.join(', ') : 'Mã đề: ' + meta.examId,
    meta.attemptId ? 'Lượt làm bài #' + meta.attemptId : '',
  ].filter(Boolean);
  const subject = '[Moly CSCA] ' + row.title + (row.user_id ? ' · #' + row.user_id : '');
  const content = '<h2 style="font-size:19px;color:#1e293b">' + mail.escapeHtml(row.title) + '</h2>'
    + details.map(line => '<p>' + mail.escapeHtml(line) + '</p>').join('')
    + '<a style="display:inline-block;padding:12px 18px;background:#6d28d9;color:white;border-radius:10px;text-decoration:none" href="'
    + mail.escapeHtml(url) + '">Mở Trung tâm rủi ro</a>';
  const html = mail._wrapper({ title: subject, category: 'Cảnh báo quản trị', content,
    preheader: row.message, footerNote: 'Chỉ dành cho quản trị viên Moly CSCA.' });
  return mail._send({ to, subject, html, text: [...details, url].join('\n\n') });
}

// The existing notification is the durable queue entry. Claim one delivery
// atomically, with a lease so a restart cannot leave an alert stuck forever.
async function dispatch(id) {
  const { rows: [row] } = await pool.query(
    `UPDATE admin_notifications SET metadata = metadata || jsonb_build_object(
       'mailStatus','sending', 'mailAttempts', COALESCE((metadata->>'mailAttempts')::int,0)+1,
       'mailNextAt',now()+interval '2 minutes')
     WHERE id=$1 AND type='exam_risk' AND metadata->>'source'='exam_access_guard'
       AND metadata->>'mailStatus' IN ('pending','sending')
       AND COALESCE((metadata->>'mailNextAt')::timestamptz,created_at) <= now()
     RETURNING id,title,message,created_at,user_id,metadata`, [id]);
  if (!row) return;
  const attempt = row.metadata.mailAttempts;
  let result;
  try {
    result = await deliver(row);
  } catch (err) {
    console.error('[ExamRiskMail] delivery error', id, err.message);
  }
  const status = result?.sent ? 'sent' : result?.skipped || attempt >= maxAttempts ? 'failed' : 'pending';
  if (status !== 'sent') console.error('[ExamRiskMail]', id, status, attempt);
  await pool.query(
    `UPDATE admin_notifications SET metadata = (metadata - 'mailNextAt') || jsonb_build_object(
       'mailStatus',$2::text,'mailNextAt',CASE WHEN $2='pending' THEN now()+$3*interval '1 minute' END)
     WHERE id=$1 AND (metadata->>'mailAttempts')::int=$4`,
    [id, status, 2 ** (attempt - 1), attempt]);
}

function sendNow(id) {
  if (id && recipient()) dispatch(id).catch(err => console.error('[ExamRiskMail]', id, err.message));
}

function startRetries() {
  if (!recipient()) return;
  const timer = setInterval(async () => {
    try {
      const { rows } = await pool.query(
        `SELECT id FROM admin_notifications WHERE type='exam_risk'
         AND metadata->>'source'='exam_access_guard'
         AND metadata->>'mailStatus' IN ('pending','sending')
         AND COALESCE((metadata->>'mailNextAt')::timestamptz,created_at) <= now()
         ORDER BY created_at LIMIT 10`);
      for (const row of rows) await dispatch(row.id);
    } catch (err) {
      console.error('[ExamRiskMail] retry:', err.message);
    }
  }, 60000);
  timer.unref();
}

module.exports = { sendNow, startRetries, dispatch, deliver };
