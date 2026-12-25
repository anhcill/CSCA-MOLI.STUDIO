const { pool } = require('../config/database');
const { ensureSchema } = require('../services/examAccessGuard');
const { RiskCenterRealtime } = require('../socket/riskCenterRealtime');

async function list(req, res) {
  try {
    await ensureSchema();
    const { rows } = await pool.query(
      `SELECT b.user_id, u.full_name, u.email, b.exam_ids, b.trigger_attempt_id::text,
              b.started_at, b.expires_at, now() AS server_time
       FROM exam_practice_restrictions b JOIN users u ON u.id=b.user_id
       WHERE b.lifted_at IS NULL AND b.expires_at > now()
       ORDER BY b.started_at DESC`);
    res.set('Cache-Control', 'private, no-store');
    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error('[PracticeBan] list:', err.message);
    return res.status(500).json({ success: false, message: 'Không tải được danh sách cấm luyện tập.' });
  }
}

async function lift(req, res) {
  const userId = Number(req.params.userId);
  const trigger = String(req.body?.triggerAttemptId ?? '');
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!Number.isSafeInteger(userId) || userId <= 0 || !/^[1-9]\d{0,18}$/.test(trigger)
      || !reason || reason.length > 500) {
    return res.status(400).json({ success: false, message: 'Kiểm tra tài khoản, lượt thi và lý do gỡ cấm.' });
  }
  let client;
  try {
    await ensureSchema();
    client = await pool.connect();
    await client.query('BEGIN');
    const scope = 'user:' + userId;
    await client.query('SELECT pg_advisory_xact_lock(45121, hashtext($1))', [scope]);
    // A stale tab must never lift a newer ban for the same account.
    const { rows: [ban] } = await client.query(
      `UPDATE exam_practice_restrictions SET lifted_at=now()
       WHERE user_id=$1 AND trigger_attempt_id::text=$2 AND lifted_at IS NULL AND expires_at>now()
       RETURNING exam_ids, trigger_attempt_id, started_at, expires_at, lifted_at`, [userId, trigger]);
    if (!ban) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'Lệnh cấm đã hết hạn, được gỡ hoặc thay đổi. Vui lòng tải lại.' });
    }
    await client.query('DELETE FROM exam_access_windows WHERE scope=$1', [scope]);
    const { lifted_at, ...before } = ban;
    await client.query(
      `INSERT INTO admin_audit_logs(admin_id,action,entity_type,entity_id,before_data,after_data,reason)
       VALUES ($1,'lift_practice_ban','user',$2,$3::jsonb,$4::jsonb,$5)`,
      [req.user.id, userId, JSON.stringify(before), JSON.stringify({ lifted_at }), reason]);
    await client.query('COMMIT');
    RiskCenterRealtime.emitRiskCaseUpdate({ action: 'lift_practice_ban', userId });
    return res.json({ success: true });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('[PracticeBan] lift:', err.message);
    return res.status(500).json({ success: false, message: 'Chưa gỡ được lệnh cấm luyện tập.' });
  } finally {
    client?.release();
  }
}

module.exports = { list, lift };
