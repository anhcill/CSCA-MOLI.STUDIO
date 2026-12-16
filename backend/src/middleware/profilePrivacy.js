const db = require('../config/database');

exports.visibleProfile = async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  const id = Number(req.params.id);
  const deny = () => res.status(404).json({ success: false, message: 'Hồ sơ không khả dụng.' });
  if (!Number.isSafeInteger(id) || id <= 0) return deny();
  if (Number(req.user?.id) === id) return next();
  try {
    const result = await db.query(`SELECT 1 FROM users u
      WHERE u.id=$1 AND u.is_active AND u.profile_public AND NOT u.under16
        AND NOT EXISTS (SELECT 1 FROM forum_blocks
          WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1))`,
      [id, req.user?.id || null]);
    if (!result.rows.length) return deny();
    return next();
  } catch {
    return res.status(503).json({ message: 'Chưa thể kiểm tra quyền xem hồ sơ.' });
  }
};
