/**
 * VIP Expiration Cron Script
 * Chạy mỗi ngày (nên chạy vào lúc 8h sáng)
 *
 * Cách chạy:
 *   1. Chạy thủ công: node scripts/vip_expiration_reminder.js
 *   2. Tự động (Railway/Heroku): thêm cron job trong Railway
 *      - Schedule: "0 1 * * *" (chạy 1h sáng mỗi ngày, giờ UTC = 8h VN)
 *      - Command: node scripts/vip_expiration_reminder.js
 */
require('dotenv').config();
const db = require('../src/config/database');
const User = require('../src/models/User');
const emailService = require('../src/services/emailService');
const DeviceSessionService = require('../src/services/deviceSessionService');
const UserActivity = require('../src/models/UserActivity');

async function revokeExpiredVips() {
  console.log(`[VIP Auto-Revoke] Bắt đầu thu hồi VIP hết hạn...`);

  // 1. Deactivate expired user_vip_entitlements first and record affected user IDs
  const expiredEntRes = await db.query(`
    UPDATE user_vip_entitlements
    SET is_active = FALSE, updated_at = NOW()
    WHERE is_active = TRUE
      AND expires_at IS NOT NULL
      AND expires_at <= NOW()
    RETURNING user_id
  `);
  const expiredEntitlementUserIds = [...new Set(expiredEntRes.rows.map(r => Number(r.user_id)).filter(Boolean))];

  // 2. Find users whose summary expired OR whose entitlements just expired
  const candidatesRes = await db.query(
    `SELECT u.id, u.email, u.full_name, u.username, u.vip_expires_at, u.subscription_tier,
            EXISTS (
              SELECT 1
              FROM user_vip_entitlements e
              WHERE e.user_id = u.id
                AND e.is_active = TRUE
                AND (e.expires_at IS NULL OR e.expires_at > NOW())
            ) AS has_remaining_entitlement
     FROM users u
     WHERE (u.is_vip = TRUE AND u.vip_expires_at IS NOT NULL AND u.vip_expires_at <= NOW())
        OR u.id = ANY($1::int[])`,
    [expiredEntitlementUserIds]
  );

  if (candidatesRes.rows.length === 0) {
    console.log(`[VIP Auto-Revoke] Không có user VIP nào hết hạn.`);
    return { revoked: 0, recalculated: 0, failed: 0 };
  }

  console.log(`[VIP Auto-Revoke] Tìm thấy ${candidatesRes.rows.length} user cần xử lý VIP hết hạn...`);

  let revoked = 0;
  let recalculated = 0;
  let failed = 0;

  for (const user of candidatesRes.rows) {
    const name = user.full_name || user.username || 'bạn';
    try {
      // Recalculate summary from remaining active entitlements (never falsely revokes users with active entitlements)
      const updatedSummary = await User.recalculateVipSummary(user.id);

      if (user.has_remaining_entitlement || updatedSummary?.is_vip === true) {
        recalculated++;
        console.log(`  ℹ️ Recalculated (still active VIP via remaining entitlement): user#${user.id}`);
        continue;
      }

      // Truly expired: revoke sessions → tokens die immediately
      await DeviceSessionService.removeAllUserSessions(user.id);

      // Log activity via UserActivity model
      UserActivity.log(user.id, 'system.revoke_expired_vip', {
        previous_tier: user.subscription_tier,
        previous_expires: user.vip_expires_at,
        reason: 'auto_expire',
      }).catch(() => {});

      // Gửi email thông báo
      emailService.sendVipExpiredEmail({
        email: user.email,
        name,
        expiredAt: user.vip_expires_at || new Date(),
      }).catch(err => console.error(`[Auto-Revoke] Email error for user#${user.id}:`, err.message));

      revoked++;
      console.log(`  ✅ Revoked: user#${user.id} (${user.subscription_tier} → basic)`);
    } catch (err) {
      failed++;
      console.error(`  ❌ Lỗi revoke user#${user.id}: ${err.message}`);
    }

    // Delay nhẹ
    await new Promise(r => setTimeout(r, 100));
  }

  console.log(`[VIP Auto-Revoke] Hoàn thành: ${revoked} revoked, ${recalculated} recalculated, ${failed} failed.`);
  return { revoked, recalculated, failed };
}

async function sendExpirationReminders() {
  const DAYS_BEFORE = [3, 2, 1]; // Nhắc trước 3, 2, 1 ngày

  console.log(`[VIP Reminder] Bắt đầu gửi email nhắc hết hạn VIP...`);

  let totalSent = 0;
  let totalFailed = 0;

  for (const days of DAYS_BEFORE) {
    const targetDate = new Date();
    targetDate.setDate(targetDate.getDate() + days);
    const targetStart = new Date(targetDate);
    targetStart.setHours(0, 0, 0, 0);
    const targetEnd = new Date(targetDate);
    targetEnd.setHours(23, 59, 59, 999);

    // Tìm users sắp hết hạn trong ngày đó (chưa nhắn, và không có entitlement dài hạn/vĩnh viễn còn hiệu lực)
    const result = await db.query(`
      SELECT u.id, u.email, u.full_name, u.username, u.vip_expires_at,
             t.package_name, t.package_duration
      FROM users u
      LEFT JOIN LATERAL (
        SELECT package_name, package_duration
        FROM transactions
        WHERE user_id = u.id AND status = 'completed'
        ORDER BY created_at DESC
        LIMIT 1
      ) t ON TRUE
      WHERE u.is_vip = TRUE
        AND u.vip_expires_at IS NOT NULL
        AND u.vip_expires_at >= $1
        AND u.vip_expires_at <= $2
        AND NOT EXISTS (
          SELECT 1
          FROM user_vip_entitlements e
          WHERE e.user_id = u.id
            AND e.is_active = TRUE
            AND (e.expires_at IS NULL OR e.expires_at > $2)
        )
        AND NOT EXISTS (
          SELECT 1 FROM vip_reminder_logs l
          WHERE l.user_id = u.id AND l.days_before = $3
        )
    `, [targetStart, targetEnd, days]);

    if (result.rows.length === 0) {
      console.log(`[VIP Reminder] Không có user nào hết hạn trong ${days} ngày.`);
      continue;
    }

    console.log(`[VIP Reminder] Gửi nhắc ${days} ngày cho ${result.rows.length} user...`);

    for (const user of result.rows) {
      const name = user.full_name || user.username || 'bạn';
      const expiresAt = user.vip_expires_at;

      try {
        const mailResult = await emailService.sendVipExpirationReminder({
          email: user.email,
          name,
          daysLeft: days,
          expiresAt,
        });

        const delivered = Boolean(mailResult && (mailResult.ok === true || mailResult.sent === true));
        if (!delivered) {
          totalFailed++;
          console.error(`  ❌ Không gửi được nhắc ${days} ngày cho user#${user.id}: ${mailResult?.error || mailResult?.reason || 'unknown'}`);
          continue;
        }

        // Chỉ ghi log đã gửi khi email thực sự được gửi thành công
        await db.query(`
          INSERT INTO vip_reminder_logs (user_id, days_before, expires_at, sent_at)
          VALUES ($1, $2, $3, NOW())
          ON CONFLICT DO NOTHING
        `, [user.id, days, expiresAt]);

        totalSent++;
        console.log(`  ✅ Đã gửi: user#${user.id} (${days} ngày)`);
      } catch (err) {
        totalFailed++;
        console.error(`  ❌ Lỗi gửi cho user#${user.id}: ${err.message}`);
      }

      // Delay nhẹ để tránh spam Brevo API
      await new Promise(r => setTimeout(r, 200));
    }
  }

  // Cleanup old logs (giữ lại 60 ngày)
  await db.query(`
    DELETE FROM vip_reminder_logs
    WHERE sent_at < NOW() - INTERVAL '60 days'
  `).catch(() => {}); // non-blocking

  console.log(`[VIP Reminder] Hoàn thành: ${totalSent} gửi thành công, ${totalFailed} thất bại.`);
  return { totalSent, totalFailed };
}

async function main() {
  console.log('='.repeat(60));
  console.log(`[VIP Cron] Bắt đầu — ${new Date().toISOString()}`);
  console.log('='.repeat(60));

  await revokeExpiredVips();
  await sendExpirationReminders();

  console.log('='.repeat(60));
  console.log(`[VIP Cron] Hoàn thành — ${new Date().toISOString()}`);
  console.log('='.repeat(60));
}

if (require.main === module) {
  main()
    .then(() => process.exit(0))
    .catch(err => {
      console.error('[VIP Cron] Lỗi nghiêm trọng:', err);
      process.exit(1);
    });
}

module.exports = {
  revokeExpiredVips,
  sendExpirationReminders,
};
