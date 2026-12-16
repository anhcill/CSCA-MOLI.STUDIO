const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { authenticate, optionalAuth, authorizeAnyPermission } = require('../middleware/authMiddleware');
const db = require('../config/database');
const router = express.Router();
const cookieLimit = rateLimit({ windowMs: 60000, limit: 30 });
const downloadLimit = rateLimit({ windowMs: 60000, limit: 3, keyGenerator: req => String(req.user.id) });
const handle = fn => async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    await fn(req, res);
  } catch (error) {
    console.error('Privacy request failed', error.code || error.name);
    res.status(503).json({ message: 'Chưa xử lý được. Vui lòng thử lại sau.' });
  }
};

router.post('/cookies', cookieLimit, optionalAuth, handle(async (req, res) => {
  const { browserId, allowed, version } = req.body || {};
  if (typeof allowed !== 'boolean' || version !== '2026-12-17' ||
      typeof browserId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(browserId)) {
    return res.status(400).json({ message: 'Lựa chọn không hợp lệ.' });
  }
  await db.query('INSERT INTO privacy_cookie_events(browser_id,user_id,analytics,notice_version) VALUES ($1,$2,$3,$4)',
    [browserId, req.user?.id || null, allowed, version]);
  res.status(204).end();
}));

router.use(authenticate);
router.get('/me', handle(async (req, res) => {
  const { rows } = await db.query(`SELECT profile_public, under16,
    (SELECT status FROM privacy_deletion_requests WHERE user_id=u.id ORDER BY id DESC LIMIT 1) AS deletion
    FROM users u WHERE id=$1`, [req.user.id]);
  res.json(rows[0]);
}));

router.put('/profile', handle(async (req, res) => {
  const { visible, under16 } = req.body || {};
  if (typeof visible !== 'boolean' || (under16 !== undefined && under16 !== true)) {
    return res.status(400).json({ message: 'Cài đặt không hợp lệ.' });
  }
  // Only a verified manual review may lift the child protection flag.
  const result = await db.query(`UPDATE users SET under16=under16 OR $2,
    profile_public=$3 AND NOT (under16 OR $2) WHERE id=$1 RETURNING under16,profile_public`,
    [req.user.id, under16 === true, visible]);
  res.json(result.rows[0]);
}));

router.get('/export', downloadLimit, handle(async (req, res) => {
  const result = await db.query(`SELECT u.id, username, full_name, email, bio, phone, study_goal, target_score, avatar, avatar_url, created_at,
    terms_version, privacy_version, terms_accepted_at, profile_public, under16
    FROM users u WHERE id=$1`, [req.user.id]);
  const data = { account: result.rows[0] };
  // Explicit allowlist. Never export passwords, session tokens, other people's replies or staff notes.
  const collections = {
    exams: 'SELECT exam_id,status,start_time,end_time,total_score FROM exam_attempts WHERE user_id=$1',
    posts: 'SELECT id,content,created_at FROM posts WHERE user_id=$1',
    comments: 'SELECT post_id,content,created_at FROM post_comments WHERE user_id=$1',
    cookies: 'SELECT analytics,notice_version,recorded_at FROM privacy_cookie_events WHERE user_id=$1',
    deletionRequests: 'SELECT status,created_at,updated_at FROM privacy_deletion_requests WHERE user_id=$1',
  };
  for (const [name, query] of Object.entries(collections)) {
    data[name] = (await db.query(query, [req.user.id])).rows;
  }
  res.attachment('moly-data.json').json(data);
}));

router.post('/deletion', handle(async (req, res) => {
  if (req.body?.confirm !== 'DELETE') return res.status(400).json({ message: 'Cần xác nhận.' });
  await db.query('INSERT INTO privacy_deletion_requests(user_id) VALUES ($1) ON CONFLICT DO NOTHING', [req.user.id]);
  res.status(202).json({ success: true });
}));
router.delete('/deletion', handle(async (req, res) => {
  await db.query(`UPDATE privacy_deletion_requests SET status='cancelled',updated_at=now()
    WHERE user_id=$1 AND status IN ('pending','reviewing')`, [req.user.id]);
  res.status(204).end();
}));

router.use('/review', authorizeAnyPermission('admin.super'));
router.get('/review', handle(async (_req, res) => {
  const result = await db.query(`SELECT id,user_id,status,created_at FROM privacy_deletion_requests
    WHERE user_id IS NOT NULL AND status IN ('pending','reviewing') ORDER BY created_at`);
  res.json(result.rows);
}));
router.patch('/review/:id', handle(async (req, res) => {
  if (!/^\d+$/.test(req.params.id) || !['reviewing','declined'].includes(req.body?.status)) {
    return res.status(400).json({ message: 'Yêu cầu không hợp lệ.' });
  }
  const result = await db.query(`UPDATE privacy_deletion_requests SET status=$1, reviewer_id=$2, updated_at=now()
    WHERE id=$3 AND user_id IS NOT NULL AND status IN ('pending','reviewing') RETURNING id`,
    [req.body.status, req.user.id, req.params.id]);
  res.status(result.rows.length ? 200 : 409).json({ success: !!result.rows.length });
}));
module.exports = router;
