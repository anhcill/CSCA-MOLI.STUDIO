const db = require('../config/database');
const UserActivity = require('../models/UserActivity');
const vipGrantService = require('../services/vipGrantService');

const AdminVipController = {
  /**
   * GET /api/admin/vip/users
   * Danh sách users có/từng có VIP, với filter, pagination và danh sách môn được mở
   */
  async getVipUsers(req, res) {
    try {
      const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
      const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
      const offset = (page - 1) * limit;
      const filter = req.query.filter || 'all'; // all | active | expired
      const search = (req.query.search || '').trim();

      let whereClause = '';
      const params = [];

      const vipCondition = "(u.is_vip = TRUE OR u.subscription_tier IN ('vip', 'premium'))";
      const activeCondition = `(${vipCondition} AND (u.vip_expires_at IS NULL OR u.vip_expires_at > NOW()))`;

      if (filter === 'active') {
        whereClause = `WHERE ${activeCondition}`;
      } else if (filter === 'expired') {
        whereClause = `WHERE ${vipCondition} AND u.vip_expires_at <= NOW()`;
      } else {
        whereClause = `WHERE (${vipCondition} OR EXISTS (SELECT 1 FROM transactions t WHERE t.user_id = u.id AND t.status = 'completed'))`;
      }

      if (search) {
        params.push(`%${search}%`);
        whereClause += ` AND (u.email ILIKE $${params.length} OR u.full_name ILIKE $${params.length})`;
      }

      const countParams = [...params];
      const dataParams = [...params, limit, offset];

      const [countRes, dataRes] = await Promise.all([
        db.query(`SELECT COUNT(*)::int AS total FROM users u ${whereClause}`, countParams),
        db.query(
          `SELECT u.id, u.email, u.full_name, u.avatar_url, u.role, u.is_vip,
                  COALESCE(u.subscription_tier, 'basic') AS subscription_tier,
                  u.vip_expires_at, u.vip_package_id,
                  COALESCE(u.vip_allowed_subjects, ARRAY[]::text[]) AS vip_allowed_subjects,
                  u.created_at,
                  (SELECT SUM(amount) FROM transactions WHERE user_id = u.id AND status = 'completed') AS total_paid,
                  (SELECT COUNT(*)::int FROM transactions WHERE user_id = u.id) AS total_transactions
           FROM users u
           ${whereClause}
           ORDER BY u.vip_expires_at DESC NULLS LAST, u.created_at DESC
           LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
          dataParams
        ),
      ]);

      res.json({
        success: true,
        data: dataRes.rows,
        pagination: {
          page,
          limit,
          total: countRes.rows[0]?.total || 0,
          totalPages: Math.ceil((countRes.rows[0]?.total || 0) / limit),
        },
      });
    } catch (err) {
      console.error('Admin getVipUsers error:', err);
      res.status(500).json({ success: false, message: 'Lỗi lấy danh sách VIP users' });
    }
  },

  /**
   * POST /api/admin/vip/users/grant
   * Cấp VIP thủ công (hỗ trợ cấp 1 hoặc nhiều gói/môn cùng lúc, và tạo Pending VIP nếu user chưa tồn tại)
   */
  async grantVip(req, res) {
    try {
      const {
        email,
        fullName,
        full_name,
        durationDays,
        reason,
        packageId,
        tier,
        selectedSubjectCode,
        selected_subject_code,
        allowedSubjects,
        allowed_subjects,
        fixedExpiresAt,
        items,
        allowPending = true,
      } = req.body;

      const adminId = req.user.id;
      const adminName = req.user.full_name || req.user.email || `Admin#${adminId}`;

      if (!email || !String(email).trim()) {
        return res.status(400).json({ success: false, message: 'Vui lòng cung cấp email người dùng.' });
      }

      const grantItems = Array.isArray(items) && items.length > 0
        ? items
        : [{
            packageId,
            durationDays,
            tier,
            selectedSubjectCode: selectedSubjectCode || selected_subject_code,
            allowedSubjects: allowedSubjects || allowed_subjects,
            fixedExpiresAt,
          }];

      const result = await vipGrantService.grantVipForEmail({
        email: String(email).trim(),
        fullName: fullName || full_name || null,
        items: grantItems,
        reason: reason || '',
        source: 'admin_manual',
        allowPending: allowPending !== false,
        actorAdminId: adminId,
        actorLabel: adminName,
        sendEmail: true,
      });

      UserActivity.log(adminId, result.status === 'pending_created' ? 'admin.grant_pending_vip' : 'admin.grant_vip', {
        email: result.email,
        userId: result.user?.id || null,
        status: result.status,
        itemCount: grantItems.length,
        reason: reason || null,
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      });

      console.info(`[VIP] ${adminName} ${result.status} for ${result.email} (${grantItems.length} item(s)). Reason: ${reason || 'N/A'}`);

      return res.json({
        success: true,
        status: result.status,
        message: result.message,
        data: result.user || result.pendingGrants,
        result,
      });
    } catch (err) {
      if (err.statusCode && err.statusCode < 500) {
        return res.status(err.statusCode).json({
          success: false,
          code: err.code || 'VIP_GRANT_ERROR',
          message: err.message,
        });
      }
      console.error('Admin grantVip error:', err);
      return res.status(500).json({ success: false, message: 'Lỗi cấp VIP' });
    }
  },

  /**
   * POST /api/admin/vip/users/:userId/revoke
   * Thu hồi VIP của user (xóa sạch entitlements + trường VIP + hủy pending + đá session)
   */
  async revokeVip(req, res) {
    try {
      const { userId } = req.params;
      const adminId = req.user.id;
      const adminName = req.user.full_name || req.user.email || `Admin#${adminId}`;

      const { revokedUser, cancelledPendingCount } = await vipGrantService.revokeVip({
        userId,
        cancelPending: true,
        killSessions: true,
        actorLabel: adminName,
      });

      if (!revokedUser) {
        return res.status(404).json({ success: false, message: 'User không tồn tại' });
      }

      UserActivity.log(adminId, 'admin.revoke_vip', {
        userId: revokedUser.id,
        cancelledPendingCount,
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      });
      console.info(`[VIP] ${adminName} revoked VIP from user#${revokedUser.id} (all sessions killed)`);

      return res.json({
        success: true,
        message: 'Đã thu hồi VIP và đăng xuất tất cả thiết bị',
        data: revokedUser,
      });
    } catch (err) {
      console.error('Admin revokeVip error:', err);
      return res.status(500).json({ success: false, message: 'Lỗi thu hồi VIP' });
    }
  },

  /**
   * GET /api/admin/vip/pending
   * Danh sách VIP chờ kích hoạt (cho email chưa có tài khoản)
   */
  async getPendingGrants(req, res) {
    try {
      const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
      const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
      const offset = (page - 1) * limit;
      const status = String(req.query.status || 'pending').trim().toLowerCase();
      const search = (req.query.search || '').trim();

      const params = [];
      const conditions = [];
      if (status && status !== 'all') {
        params.push(status);
        conditions.push(`p.status = $${params.length}`);
      }
      if (search) {
        params.push(`%${search}%`);
        conditions.push(`(p.email ILIKE $${params.length} OR COALESCE(p.full_name, '') ILIKE $${params.length} OR COALESCE(p.package_name, '') ILIKE $${params.length})`);
      }
      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

      const [countRes, dataRes] = await Promise.all([
        db.query(`SELECT COUNT(*)::int AS total FROM pending_vip_grants p ${where}`, params),
        db.query(
          `SELECT p.*, u.full_name AS claimed_user_name, u.email AS claimed_user_email
           FROM pending_vip_grants p
           LEFT JOIN users u ON u.id = p.claimed_user_id
           ${where}
           ORDER BY p.created_at DESC
           LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
          [...params, limit, offset]
        ),
      ]);

      return res.json({
        success: true,
        data: dataRes.rows,
        pagination: {
          page,
          limit,
          total: countRes.rows[0]?.total || 0,
          totalPages: Math.ceil((countRes.rows[0]?.total || 0) / limit),
        },
      });
    } catch (err) {
      if (err.code === '42P01') {
        return res.json({ success: true, data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } });
      }
      console.error('Admin getPendingGrants error:', err);
      return res.status(500).json({ success: false, message: 'Lỗi lấy danh sách VIP chờ kích hoạt' });
    }
  },

  /**
   * POST /api/admin/vip/pending/:id/cancel
   * Hủy 1 bản ghi Pending VIP trước khi user đăng ký
   */
  async cancelPendingGrant(req, res) {
    try {
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ success: false, message: 'ID không hợp lệ' });
      }
      const adminName = req.user.full_name || req.user.email || `Admin#${req.user.id}`;
      const { cancelledPendingCount } = await vipGrantService.revokeVip({
        pendingGrantId: id,
        cancelPending: false,
        killSessions: false,
        actorLabel: adminName,
      });

      if (cancelledPendingCount === 0) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy VIP chờ kích hoạt (hoặc đã được kích hoạt/hủy).' });
      }

      UserActivity.log(req.user.id, 'admin.cancel_pending_vip', { pendingGrantId: id, ip: req.ip });
      return res.json({ success: true, message: 'Đã hủy VIP chờ kích hoạt.' });
    } catch (err) {
      console.error('Admin cancelPendingGrant error:', err);
      return res.status(500).json({ success: false, message: 'Lỗi hủy VIP chờ kích hoạt' });
    }
  },

  /**
   * GET /api/admin/vip/transactions
   * Toàn bộ lịch sử giao dịch với filter
   */
  async getTransactions(req, res) {
    try {
      const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
      const limit = Math.min(parseInt(req.query.limit, 10) || 30, 100);
      const offset = (page - 1) * limit;
      const status = req.query.status || '';
      const search = (req.query.search || '').trim();

      const params = [];
      const conditions = [];
      if (status) { params.push(status); conditions.push(`t.status = $${params.length}`); }
      if (search) { params.push(`%${search}%`); conditions.push(`(u.email ILIKE $${params.length} OR t.transaction_code ILIKE $${params.length})`); }
      const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

      const [countRes, dataRes] = await Promise.all([
        db.query(`SELECT COUNT(*)::int AS total FROM transactions t LEFT JOIN users u ON u.id = t.user_id ${where}`, params),
        db.query(
          `SELECT t.*, u.email, u.full_name, u.avatar_url
           FROM transactions t
           LEFT JOIN users u ON u.id = t.user_id
           ${where}
           ORDER BY t.created_at DESC
           LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
          [...params, limit, offset]
        ),
      ]);

      res.json({
        success: true,
        data: dataRes.rows,
        pagination: {
          page, limit,
          total: countRes.rows[0]?.total || 0,
          totalPages: Math.ceil((countRes.rows[0]?.total || 0) / limit),
        },
      });
    } catch (err) {
      console.error('Admin getTransactions error:', err);
      res.status(500).json({ success: false, message: 'Lỗi lấy danh sách giao dịch' });
    }
  },

  /**
   * GET /api/admin/vip/stats
   * Thống kê nhanh cho admin dashboard VIP
   */
  async getStats(req, res) {
    try {
      const [users, revenue, pendingGrants] = await Promise.all([
        db.query(`SELECT
          SUM(CASE WHEN (is_vip = TRUE OR subscription_tier IN ('vip', 'premium')) AND (vip_expires_at IS NULL OR vip_expires_at > NOW()) THEN 1 ELSE 0 END)::int AS active_vip,
          SUM(CASE WHEN (is_vip = TRUE OR subscription_tier IN ('vip', 'premium')) AND vip_expires_at <= NOW() THEN 1 ELSE 0 END)::int AS expired_vip
         FROM users`),
        db.query(`SELECT
          SUM(CASE WHEN status = 'completed' THEN amount ELSE 0 END)::bigint AS total_revenue,
          COUNT(CASE WHEN status = 'completed' THEN 1 END)::int AS completed_count,
          COUNT(CASE WHEN status = 'pending' THEN 1 END)::int AS pending_count,
          COUNT(CASE WHEN status = 'failed' THEN 1 END)::int AS failed_count,
          COUNT(CASE WHEN created_at >= NOW() - INTERVAL '30 days' AND status = 'completed' THEN 1 END)::int AS last_30d_count,
          SUM(CASE WHEN created_at >= NOW() - INTERVAL '30 days' AND status = 'completed' THEN amount ELSE 0 END)::bigint AS last_30d_revenue
         FROM transactions`),
        db.query(`SELECT COUNT(*)::int AS pending_vip_grants FROM pending_vip_grants WHERE status = 'pending'`)
          .catch((err) => (err.code === '42P01' ? { rows: [{ pending_vip_grants: 0 }] } : Promise.reject(err))),
      ]);

      res.json({
        success: true,
        data: {
          ...users.rows[0],
          ...revenue.rows[0],
          pending_vip_grants: pendingGrants.rows[0]?.pending_vip_grants || 0,
        },
      });
    } catch (err) {
      console.error('Admin VIP stats error:', err);
      res.status(500).json({ success: false, message: 'Lỗi lấy thống kê VIP' });
    }
  },
};

module.exports = AdminVipController;
