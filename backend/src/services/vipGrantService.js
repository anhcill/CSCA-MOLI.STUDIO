const db = require('../config/database');
const User = require('../models/User');
const emailService = require('./emailService');
const DeviceSessionService = require('./deviceSessionService');
const {
  ALL_SUBJECTS,
  normalizeSubjectList,
  resolveSelectedSubjects,
} = require('../utils/vipEntitlements');

const SUBJECT_LABELS = {
  MATH: 'Toán',
  PHYSICS: 'Vật lý',
  CHEMISTRY: 'Hóa học',
  CHINESE_SOC: 'Tiếng Trung Xã hội',
  CHINESE_SCI: 'Tiếng Trung Tự nhiên',
  '*': 'Tất cả môn',
};

const VALID_SUBJECT_CODES = new Set(['MATH', 'PHYSICS', 'CHEMISTRY', 'CHINESE_SOC', 'CHINESE_SCI', '*']);

const normalizeTier = (tier) => {
  const value = String(tier || '').trim().toLowerCase();
  if (value === 'premium' || value === 'pre') return 'premium';
  return 'vip';
};

const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

function formatSubjectLabels(subjects) {
  const list = normalizeSubjectList(subjects);
  if (list.length === 0 || list.includes(ALL_SUBJECTS)) {
    return ['Tất cả môn'];
  }
  return list.map((code) => SUBJECT_LABELS[code] || code);
}

function createServiceError(message, statusCode = 400, code = 'VIP_GRANT_ERROR') {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

async function resolveGrantItem(client, rawItem) {
  const packageId = rawItem.packageId ? Number.parseInt(rawItem.packageId, 10) : null;
  const selectedSubjectCode = rawItem.selectedSubjectCode || rawItem.selected_subject_code || null;
  const rawFixedExpires = rawItem.fixedExpiresAt || rawItem.fixed_expires_at || null;
  const fixedExpiresAt = rawFixedExpires ? new Date(rawFixedExpires) : null;
  if (rawFixedExpires && (!Number.isFinite(fixedExpiresAt.getTime()) || fixedExpiresAt <= new Date())) {
    throw createServiceError('Ngày hết hạn cố định phải lớn hơn thời điểm hiện tại.', 400, 'INVALID_EXPIRES_AT');
  }

  let pkgId = null;
  let pkgName = null;
  let durationDays = null;
  let tier = 'vip';
  let allowedSubjects = [ALL_SUBJECTS];

  if (packageId) {
    const pkgRes = await client.query(
      `SELECT id, name, duration_days, COALESCE(tier, 'vip') AS tier, allowed_subjects, requires_subject_choice
       FROM vip_packages
       WHERE id = $1`,
      [packageId]
    );
    const pkg = pkgRes.rows[0];
    if (!pkg) {
      throw createServiceError('Gói VIP không tồn tại.', 400, 'PACKAGE_NOT_FOUND');
    }
    pkgId = pkg.id;
    pkgName = pkg.name;
    durationDays = rawItem.durationDays ? Number.parseInt(rawItem.durationDays, 10) : pkg.duration_days;
    if (!Number.isFinite(durationDays) || durationDays < 1) {
      durationDays = pkg.duration_days;
    }
    tier = normalizeTier(pkg.tier);

    try {
      allowedSubjects = resolveSelectedSubjects(pkg, selectedSubjectCode);
      if (pkg.requires_subject_choice && allowedSubjects.length === 1) {
        const subjectCode = allowedSubjects[0];
        pkgName = `${pkgName} - ${SUBJECT_LABELS[subjectCode] || subjectCode}`;
      }
    } catch (subjectErr) {
      throw createServiceError(
        subjectErr.message || 'Môn học không hợp lệ.',
        400,
        subjectErr.code || 'INVALID_SUBJECT'
      );
    }
  } else {
    const parsedDays = rawItem.durationDays !== undefined && rawItem.durationDays !== null && rawItem.durationDays !== ''
      ? Number.parseInt(rawItem.durationDays, 10)
      : (fixedExpiresAt ? Math.max(1, Math.ceil((fixedExpiresAt.getTime() - Date.now()) / 86400000)) : NaN);
    if (!Number.isFinite(parsedDays) || parsedDays < 1) {
      throw createServiceError('Cần cung cấp packageId, durationDays (>= 1) hoặc fixedExpiresAt.', 400, 'INVALID_DURATION');
    }
    durationDays = parsedDays;
    tier = normalizeTier(rawItem.tier);

    const requestedSubjects = normalizeSubjectList(rawItem.allowedSubjects || rawItem.allowed_subjects);
    if (tier === 'premium' || requestedSubjects.length === 0 || requestedSubjects.includes(ALL_SUBJECTS)) {
      allowedSubjects = [ALL_SUBJECTS];
    } else {
      const invalid = requestedSubjects.filter((code) => !VALID_SUBJECT_CODES.has(code));
      if (invalid.length > 0) {
        throw createServiceError(`Mã môn học không hợp lệ: ${invalid.join(', ')}`, 400, 'INVALID_SUBJECT');
      }
      allowedSubjects = requestedSubjects;
    }

    const labelSuffix = allowedSubjects.includes(ALL_SUBJECTS)
      ? ''
      : ` (${formatSubjectLabels(allowedSubjects).join(', ')})`;
    pkgName = rawItem.packageName
      || `Gói ${tier === 'premium' ? 'Pre' : 'VIP'} ${durationDays} ngày${labelSuffix}`;
  }

  return {
    packageId: pkgId,
    packageName: pkgName,
    durationDays,
    tier,
    allowedSubjects,
    fixedExpiresAt,
    extendFromExisting: rawItem.extendFromExisting !== false,
    externalRef: rawItem.externalRef ? String(rawItem.externalRef).trim().slice(0, 160) : null,
  };
}

async function insertManualTransaction(client, { userId, pkgId, durationDays, pkgName, txCode, expiresAt }) {
  await client.query('SAVEPOINT sp_manual_tx');
  try {
    await client.query(
      `INSERT INTO transactions (user_id, amount, payment_method, package_id, package_duration, package_name, transaction_code, status, paid_at, vip_expires_at)
       VALUES ($1, 0, 'manual', $2, $3, $4, $5, 'completed', NOW(), $6)`,
      [userId, pkgId, durationDays, pkgName, txCode, expiresAt]
    );
    await client.query('RELEASE SAVEPOINT sp_manual_tx');
  } catch (txErr) {
    await client.query('ROLLBACK TO SAVEPOINT sp_manual_tx');
    await client.query('RELEASE SAVEPOINT sp_manual_tx');
    if (txErr.code !== '42703') throw txErr;
    await client.query(
      `INSERT INTO transactions (user_id, amount, payment_method, package_duration, package_name, transaction_code, status, paid_at, vip_expires_at)
       VALUES ($1, 0, 'manual', $2, $3, $4, 'completed', NOW(), $5)`,
      [userId, durationDays, pkgName, txCode, expiresAt]
    );
  }
}

async function findExistingEntitlementByExternalRef(client, externalRef) {
  if (!externalRef) return null;
  await client.query('SAVEPOINT sp_lookup_ext_ref');
  try {
    const res = await client.query(
      `SELECT id, user_id, package_id, tier, allowed_subjects, expires_at, source, is_active, external_ref
       FROM user_vip_entitlements
       WHERE external_ref = $1
       LIMIT 1`,
      [externalRef]
    );
    await client.query('RELEASE SAVEPOINT sp_lookup_ext_ref');
    return res.rows[0] || null;
  } catch (err) {
    await client.query('ROLLBACK TO SAVEPOINT sp_lookup_ext_ref');
    await client.query('RELEASE SAVEPOINT sp_lookup_ext_ref');
    if (err.code === '42703' || err.code === '42P01') return null;
    throw err;
  }
}

async function grantVipForEmail({
  email,
  fullName = null,
  items,
  reason = '',
  source = 'manual',
  allowPending = true,
  actorAdminId = null,
  actorLabel = 'Admin',
  externalRef = null,
  sendEmail = true,
  awaitEmail = false,
}) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
    throw createServiceError('Email người dùng không hợp lệ.', 400, 'INVALID_EMAIL');
  }
  const itemList = Array.isArray(items) && items.length > 0 ? items : [];
  if (itemList.length === 0) {
    throw createServiceError('Cần chọn ít nhất 1 gói VIP hoặc số ngày tùy chỉnh.', 400, 'ITEMS_REQUIRED');
  }

  const client = await db.pool.connect();
  let responsePayload = null;
  let emailJob = null;

  try {
    await client.query('BEGIN');

    const resolvedItems = [];
    for (let i = 0; i < itemList.length; i++) {
      const resolved = await resolveGrantItem(client, itemList[i]);
      if (!resolved.externalRef && externalRef) {
        const cleanRef = String(externalRef).trim().slice(0, 150);
        resolved.externalRef = itemList.length === 1 ? cleanRef : `${cleanRef}#${i + 1}`;
      }
      resolvedItems.push(resolved);
    }

    const userRes = await client.query(
      `SELECT id, email, full_name, username, is_vip, subscription_tier, vip_expires_at, vip_allowed_subjects
       FROM users
       WHERE LOWER(email) = $1
       LIMIT 1`,
      [normalizedEmail]
    );
    const userObj = userRes.rows[0] || null;

    if (userObj) {
      const grantedItems = [];
      let latestUserSummary = null;
      let newGrantsCount = 0;
      const nowStamp = Date.now();

      for (let i = 0; i < resolvedItems.length; i++) {
        const item = resolvedItems[i];
        if (item.externalRef) {
          const existingEnt = await findExistingEntitlementByExternalRef(client, item.externalRef);
          if (existingEnt) {
            grantedItems.push({
              ...item,
              entitlementId: existingEnt.id,
              expiresAt: existingEnt.expires_at || null,
              idempotent: true,
            });
            continue;
          }
        }

        let summary;
        try {
          summary = await User.grantVipEntitlement(userObj.id, item.durationDays, item.tier, {
            client,
            packageId: item.packageId,
            allowedSubjects: item.allowedSubjects,
            fixedExpiresAt: item.fixedExpiresAt,
            extendFromExisting: item.extendFromExisting,
            source,
            externalRef: item.externalRef,
          });
        } catch (grantErr) {
          if (
            item.externalRef &&
            grantErr?.code === '23505' &&
            grantErr.constraint === 'uq_user_vip_entitlements_external_ref'
          ) {
            const existingEnt = await findExistingEntitlementByExternalRef(client, item.externalRef);
            grantedItems.push({
              ...item,
              entitlementId: existingEnt?.id || null,
              expiresAt: existingEnt?.expires_at || null,
              idempotent: true,
            });
            continue;
          }
          throw grantErr;
        }

        newGrantsCount++;
        latestUserSummary = summary;

        const txCode = `MANUAL_${actorAdminId || 'SYS'}_${nowStamp}_${i + 1}`;
        await insertManualTransaction(client, {
          userId: userObj.id,
          pkgId: item.packageId,
          durationDays: item.durationDays,
          pkgName: item.packageName,
          txCode,
          expiresAt: summary?.entitlement_expires_at || summary?.vip_expires_at || null,
        });

        grantedItems.push({
          ...item,
          entitlementId: summary?.entitlement_id || null,
          expiresAt: summary?.entitlement_expires_at || summary?.vip_expires_at || null,
          idempotent: false,
        });
      }

      const allIdempotent = newGrantsCount === 0 && grantedItems.length > 0;
      if (allIdempotent && !latestUserSummary) {
        latestUserSummary = await User.recalculateVipSummary(userObj.id, client).catch(() => null);
      }

      await client.query('COMMIT');

      const combinedPackageName = grantedItems.map((it) => it.packageName).join(' + ');
      const maxDuration = Math.max(...grantedItems.map((it) => it.durationDays));
      const recipientName = userObj.full_name || userObj.username || fullName || 'bạn';

      if (sendEmail && !allIdempotent) {
        emailJob = () => emailService.sendVipActivatedEmail({
          email: userObj.email,
          name: recipientName,
          packageName: combinedPackageName,
          durationDays: maxDuration,
          expiresAt: latestUserSummary?.vip_expires_at || null,
        });
      }

      responsePayload = {
        status: 'granted',
        idempotent: allIdempotent,
        email: userObj.email,
        user: {
          id: userObj.id,
          email: userObj.email,
          full_name: userObj.full_name,
          is_vip: latestUserSummary?.is_vip ?? userObj.is_vip ?? true,
          subscription_tier: latestUserSummary?.subscription_tier || userObj.subscription_tier || grantedItems[0].tier,
          vip_expires_at: latestUserSummary?.vip_expires_at !== undefined
            ? latestUserSummary.vip_expires_at
            : (userObj.vip_expires_at || null),
          vip_allowed_subjects: latestUserSummary?.vip_allowed_subjects || userObj.vip_allowed_subjects || [],
        },
        grantedItems,
        emailSent: false,
        emailWarning: null,
        message: allIdempotent
          ? `Giao dịch cấp "${combinedPackageName}" cho ${userObj.email} đã được xử lý trước đó (idempotent).`
          : `Đã cấp "${combinedPackageName}" cho ${userObj.email}`,
      };
    } else {
      if (!allowPending) {
        throw createServiceError('Không tìm thấy người dùng với email này.', 404, 'USER_NOT_FOUND');
      }

      const pendingGrants = [];
      let newPendingCount = 0;
      for (const item of resolvedItems) {
        if (item.externalRef) {
          const dup = await client.query(
            `SELECT * FROM pending_vip_grants WHERE external_ref = $1 AND status = 'pending' LIMIT 1`,
            [item.externalRef]
          );
          if (dup.rows[0]) {
            pendingGrants.push(dup.rows[0]);
            continue;
          }
        }

        const inserted = await client.query(
          `INSERT INTO pending_vip_grants (
             email, email_normalized, full_name, package_id, package_name, tier,
             duration_days, fixed_expires_at, allowed_subjects, reason, source,
             external_ref, granted_by_admin_id, granted_by_label, status
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'pending')
           RETURNING *`,
          [
            email.trim(),
            normalizedEmail,
            fullName ? String(fullName).trim() : null,
            item.packageId,
            item.packageName,
            item.tier,
            item.durationDays,
            item.fixedExpiresAt,
            item.allowedSubjects,
            reason ? String(reason).trim() : null,
            source,
            item.externalRef,
            actorAdminId,
            actorLabel,
          ]
        );
        newPendingCount++;
        pendingGrants.push(inserted.rows[0]);
      }

      await client.query('COMMIT');

      const allPendingIdempotent = newPendingCount === 0 && pendingGrants.length > 0;
      const combinedPackageName = resolvedItems.map((it) => it.packageName).join(' + ');
      const allSubjects = [...new Set(resolvedItems.flatMap((it) => it.allowedSubjects))];
      const maxDuration = Math.max(...resolvedItems.map((it) => it.durationDays));
      const fixedExp = resolvedItems.find((it) => it.fixedExpiresAt)?.fixedExpiresAt || null;

      if (sendEmail && !allPendingIdempotent) {
        emailJob = () => emailService.sendVipPendingInviteEmail({
          email: email.trim(),
          name: fullName || 'bạn',
          packageName: combinedPackageName,
          durationDays: maxDuration,
          subjectLabels: formatSubjectLabels(allSubjects),
          expiresAt: fixedExp,
        });
      }

      responsePayload = {
        status: 'pending_created',
        idempotent: allPendingIdempotent,
        email: email.trim(),
        pendingGrants,
        emailSent: false,
        emailWarning: null,
        message: allPendingIdempotent
          ? `VIP chờ kích hoạt cho ${email.trim()} đã tồn tại trước đó (idempotent).`
          : `Email ${email.trim()} chưa có tài khoản — đã tạo VIP chờ kích hoạt ("${combinedPackageName}") và gửi email mời đăng ký/đăng nhập.`,
      };
    }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  if (emailJob) {
    if (awaitEmail) {
      try {
        const mailRes = await emailJob();
        const delivered = mailRes === undefined ? true : Boolean(mailRes?.ok ?? mailRes?.sent);
        responsePayload.emailSent = delivered;
        if (!delivered) {
          responsePayload.emailWarning = mailRes?.reason === 'suppressed'
            ? 'Email bị bỏ qua do địa chỉ nằm trong danh sách chặn (hard bounce / spam complaint).'
            : (mailRes?.error || 'Không gửi được email thông báo VIP.');
        }
      } catch (err) {
        console.error('[VIP] Email dispatch error:', err.message);
        responsePayload.emailSent = false;
        responsePayload.emailWarning = err.message || 'Không gửi được email thông báo VIP.';
      }
    } else {
      emailJob()
        .then((mailRes) => {
          if (mailRes && mailRes.ok === false && mailRes.sent === false) {
            console.warn('[VIP] Email dispatch skipped/failed:', mailRes.reason || mailRes.error || 'unknown');
          }
        })
        .catch((err) => console.error('[VIP] Email dispatch error:', err.message));
    }
  }

  return responsePayload;
}

async function claimPendingGrantsForUser(user) {
  if (!user?.id || !user?.email) {
    return { claimedCount: 0, claimedGrants: [] };
  }
  const normalizedEmail = normalizeEmail(user.email);
  if (!normalizedEmail) {
    return { claimedCount: 0, claimedGrants: [] };
  }

  const client = await db.pool.connect();
  let claimedGrants = [];
  let latestSummary = null;

  try {
    await client.query('BEGIN');

    const pendingRes = await client.query(
      `SELECT *
       FROM pending_vip_grants
       WHERE email_normalized = $1
         AND status = 'pending'
       ORDER BY id ASC
       FOR UPDATE SKIP LOCKED`,
      [normalizedEmail]
    );

    if (pendingRes.rows.length === 0) {
      await client.query('COMMIT');
      return { claimedCount: 0, claimedGrants: [] };
    }

    const nowStamp = Date.now();
    for (const grant of pendingRes.rows) {
      // Skip if fixed_expires_at is already in the past
      const hasValidFixedExpiry = grant.fixed_expires_at && new Date(grant.fixed_expires_at) > new Date();
      if (grant.fixed_expires_at && !hasValidFixedExpiry) {
        await client.query(
          `UPDATE pending_vip_grants
           SET status = 'cancelled', cancelled_at = NOW(), cancelled_by_label = 'system:expired', updated_at = NOW()
           WHERE id = $1`,
          [grant.id]
        );
        continue;
      }

      const existingEnt = grant.external_ref
        ? await findExistingEntitlementByExternalRef(client, grant.external_ref)
        : null;

      if (!existingEnt) {
        const summary = await User.grantVipEntitlement(user.id, grant.duration_days, grant.tier, {
          client,
          packageId: grant.package_id,
          allowedSubjects: grant.allowed_subjects,
          fixedExpiresAt: hasValidFixedExpiry ? grant.fixed_expires_at : null,
          source: grant.source || 'pending_claim',
          externalRef: grant.external_ref || null,
        });
        latestSummary = summary;

        await insertManualTransaction(client, {
          userId: user.id,
          pkgId: grant.package_id,
          durationDays: grant.duration_days,
          pkgName: grant.package_name,
          txCode: `PENDING_${grant.id}_${nowStamp}`,
          expiresAt: summary?.entitlement_expires_at || summary?.vip_expires_at || null,
        });
      }

      await client.query(
        `UPDATE pending_vip_grants
         SET status = 'claimed',
             claimed_user_id = $2,
             claimed_at = NOW(),
             updated_at = NOW()
         WHERE id = $1`,
        [grant.id, user.id]
      );

      claimedGrants.push(grant);
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    // If table doesn't exist yet in some test env, don't block login
    if (error.code === '42P01') {
      return { claimedCount: 0, claimedGrants: [] };
    }
    throw error;
  } finally {
    client.release();
  }

  if (claimedGrants.length > 0) {
    const combinedName = claimedGrants.map((g) => g.package_name).join(' + ');
    const maxDays = Math.max(...claimedGrants.map((g) => Number(g.duration_days || 0)));
    emailService.sendVipActivatedEmail({
      email: user.email,
      name: user.full_name || user.username || 'bạn',
      packageName: combinedName,
      durationDays: maxDays,
      expiresAt: latestSummary?.vip_expires_at || null,
    }).catch((err) => console.error('[VIP] Claim activation email error:', err.message));
  }

  return {
    claimedCount: claimedGrants.length,
    claimedGrants,
    user: latestSummary,
  };
}

async function revokeVip({
  userId = null,
  email = null,
  pendingGrantId = null,
  source = null,
  cancelPending = true,
  killSessions = true,
  actorLabel = 'Admin',
}) {
  const client = await db.pool.connect();
  const normalizedSource = source ? String(source).trim() : null;
  let revokedUser = null;
  let revokedEntitlementCount = 0;
  let cancelledPendingCount = 0;

  try {
    await client.query('BEGIN');

    if (pendingGrantId) {
      const res = await client.query(
        `UPDATE pending_vip_grants
         SET status = 'cancelled', cancelled_at = NOW(), cancelled_by_label = $2, updated_at = NOW()
         WHERE id = $1 AND status = 'pending'
         RETURNING id`,
        [pendingGrantId, actorLabel]
      );
      cancelledPendingCount += res.rowCount;
    }

    let targetUserId = userId ? Number.parseInt(userId, 10) : null;
    let targetEmail = email ? normalizeEmail(email) : null;

    if (!targetUserId && targetEmail) {
      const uRes = await client.query(
        `SELECT id, email, full_name FROM users WHERE LOWER(email) = $1 LIMIT 1`,
        [targetEmail]
      );
      if (uRes.rows[0]) {
        targetUserId = uRes.rows[0].id;
        targetEmail = normalizeEmail(uRes.rows[0].email);
      }
    }

    if (targetUserId) {
      if (normalizedSource) {
        // Source-scoped revoke: only deactivate entitlements from this source and recalculate
        // so unrelated website purchases or video combos remain intact.
        const entRes = await client.query(
          `UPDATE user_vip_entitlements
           SET is_active = FALSE, updated_at = NOW()
           WHERE user_id = $1 AND is_active = TRUE AND source = $2
           RETURNING id`,
          [targetUserId, normalizedSource]
        );
        revokedEntitlementCount = entRes.rowCount || 0;

        const summary = await User.recalculateVipSummary(targetUserId, client);
        const userMeta = await client.query(
          `SELECT id, email, full_name, is_vip, subscription_tier, vip_expires_at, vip_allowed_subjects
           FROM users
           WHERE id = $1
           LIMIT 1`,
          [targetUserId]
        );
        const baseUser = userMeta.rows[0] || null;
        if (baseUser || summary) {
          revokedUser = {
            ...(baseUser || {}),
            ...(summary || {}),
          };
          if (revokedUser.email) {
            targetEmail = normalizeEmail(revokedUser.email);
          }
        }
      } else {
        // Full revoke (e.g. Admin revoke or explicit revokeAllSources): wipe all VIP fields & entitlements
        const uRes = await client.query(
          `UPDATE users
           SET is_vip = FALSE,
               subscription_tier = 'basic',
               vip_expires_at = NULL,
               vip_package_id = NULL,
               vip_allowed_subjects = ARRAY[]::text[],
               updated_at = NOW()
           WHERE id = $1
           RETURNING id, email, full_name, subscription_tier`,
          [targetUserId]
        );
        revokedUser = uRes.rows[0] || null;
        if (revokedUser?.email) {
          targetEmail = normalizeEmail(revokedUser.email);
        }

        const entRes = await client.query(
          `UPDATE user_vip_entitlements
           SET is_active = FALSE, updated_at = NOW()
           WHERE user_id = $1 AND is_active = TRUE`,
          [targetUserId]
        );
        revokedEntitlementCount = entRes.rowCount || 0;
      }
    }

    if (cancelPending && targetEmail) {
      const pRes = normalizedSource
        ? await client.query(
            `UPDATE pending_vip_grants
             SET status = 'cancelled', cancelled_at = NOW(), cancelled_by_label = $2, updated_at = NOW()
             WHERE email_normalized = $1 AND status = 'pending' AND source = $3`,
            [targetEmail, actorLabel, normalizedSource]
          )
        : await client.query(
            `UPDATE pending_vip_grants
             SET status = 'cancelled', cancelled_at = NOW(), cancelled_by_label = $2, updated_at = NOW()
             WHERE email_normalized = $1 AND status = 'pending'`,
            [targetEmail, actorLabel]
          );
      cancelledPendingCount += pRes.rowCount;
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  const shouldKillSessions = Boolean(
    revokedUser && killSessions && (!normalizedSource || revokedEntitlementCount > 0)
  );
  if (shouldKillSessions) {
    await DeviceSessionService.removeAllUserSessions(revokedUser.id).catch((err) =>
      console.error('[VIP] removeAllUserSessions error:', err.message)
    );
  }

  return {
    revokedUser,
    revokedEntitlementCount,
    cancelledPendingCount,
  };
}

async function getVipCatalog() {
  const [subjectsRes, packagesRes] = await Promise.all([
    db.query(`SELECT id, name, code, slug FROM subjects ORDER BY id ASC`),
    db.query(
      `SELECT id, name, COALESCE(tier, 'vip') AS tier, duration_days, price,
              allowed_subjects, requires_subject_choice, is_active, sort_order
       FROM vip_packages
       WHERE is_active = TRUE
       ORDER BY sort_order ASC, id ASC`
    ),
  ]);

  return {
    subjects: subjectsRes.rows.map((s) => ({
      id: s.id,
      code: String(s.code || '').toUpperCase(),
      name: s.name,
      slug: s.slug,
    })),
    packages: packagesRes.rows.map((p) => ({
      id: p.id,
      name: p.name,
      tier: normalizeTier(p.tier),
      durationDays: Number(p.duration_days || 0),
      price: Number(p.price || 0),
      allowedSubjects: normalizeSubjectList(p.allowed_subjects),
      requiresSubjectChoice: Boolean(p.requires_subject_choice),
    })),
  };
}

async function lookupVipStatusesByEmails(rawEmails) {
  const normalized = [...new Set(
    (Array.isArray(rawEmails) ? rawEmails : [])
      .map(normalizeEmail)
      .filter(isValidEmail)
  )].slice(0, 250);

  if (normalized.length === 0) return [];

  const [usersRes, pendingRes] = await Promise.all([
    db.query(
      `WITH target_users AS (
         SELECT id, email, LOWER(email) AS email_norm, full_name,
                is_vip, subscription_tier, vip_expires_at, vip_package_id, vip_allowed_subjects
         FROM users
         WHERE LOWER(email) = ANY($1::text[])
       ),
       active AS (
         SELECT
           e.user_id,
           BOOL_OR(COALESCE(e.tier, 'vip') IN ('premium', 'pre') OR '*' = ANY(e.allowed_subjects)) AS has_all,
           BOOL_OR(COALESCE(e.tier, 'vip') IN ('premium', 'pre')) AS has_premium,
           BOOL_OR(e.expires_at IS NULL) AS has_permanent,
           BOOL_OR(e.expires_at IS NULL AND COALESCE(e.tier, 'vip') IN ('premium', 'pre')) AS has_permanent_premium,
           MAX(e.expires_at) AS max_expires_at,
           MAX(e.expires_at) FILTER (WHERE COALESCE(e.tier, 'vip') IN ('premium', 'pre')) AS max_premium_expires_at,
           ARRAY_AGG(DISTINCT subject) FILTER (WHERE subject IS NOT NULL AND subject <> '*') AS subjects
         FROM user_vip_entitlements e
         JOIN target_users tu ON tu.id = e.user_id
         LEFT JOIN LATERAL UNNEST(e.allowed_subjects) AS subject ON true
         WHERE e.is_active = true
           AND (e.expires_at IS NULL OR e.expires_at > NOW())
         GROUP BY e.user_id
       )
       SELECT
         tu.id, tu.email, tu.email_norm, tu.full_name,
         CASE WHEN active.user_id IS NOT NULL THEN true ELSE tu.is_vip END AS is_vip,
         CASE
           WHEN active.user_id IS NULL THEN COALESCE(tu.subscription_tier, 'basic')
           WHEN active.has_premium THEN 'premium'
           ELSE 'vip'
         END AS subscription_tier,
         CASE
           WHEN active.user_id IS NULL THEN tu.vip_expires_at
           WHEN active.has_premium THEN
             CASE WHEN active.has_permanent_premium THEN NULL ELSE active.max_premium_expires_at END
           WHEN active.has_permanent THEN NULL
           ELSE active.max_expires_at
         END AS vip_expires_at,
         CASE
           WHEN active.user_id IS NULL THEN COALESCE(tu.vip_allowed_subjects, ARRAY[]::text[])
           WHEN active.has_all THEN ARRAY['*']::text[]
           ELSE COALESCE(active.subjects, ARRAY[]::text[])
         END AS vip_allowed_subjects
       FROM target_users tu
       LEFT JOIN active ON active.user_id = tu.id`,
      [normalized]
    ),
    db.query(
      `SELECT id, email, email_normalized, full_name, package_id, package_name, tier,
              duration_days, fixed_expires_at, allowed_subjects, reason, source, created_at
       FROM pending_vip_grants
       WHERE email_normalized = ANY($1::text[])
         AND status = 'pending'
       ORDER BY created_at DESC`,
      [normalized]
    ).catch((err) => (err.code === '42P01' ? { rows: [] } : Promise.reject(err))),
  ]);

  const userMap = new Map(usersRes.rows.map((u) => [u.email_norm, u]));
  const pendingMap = new Map();
  for (const row of pendingRes.rows) {
    const list = pendingMap.get(row.email_normalized) || [];
    list.push({
      id: row.id,
      packageId: row.package_id,
      packageName: row.package_name,
      tier: normalizeTier(row.tier),
      durationDays: Number(row.duration_days || 0),
      fixedExpiresAt: row.fixed_expires_at,
      allowedSubjects: normalizeSubjectList(row.allowed_subjects),
      reason: row.reason,
      source: row.source,
      createdAt: row.created_at,
    });
    pendingMap.set(row.email_normalized, list);
  }

  const now = new Date();
  return normalized.map((emailNorm) => {
    const u = userMap.get(emailNorm) || null;
    const pendingGrants = pendingMap.get(emailNorm) || [];
    const hasVipFlag = Boolean(
      u && (u.is_vip === true || ['vip', 'premium', 'pre'].includes(String(u.subscription_tier || '').toLowerCase()))
    );
    const isExpired = Boolean(u?.vip_expires_at && new Date(u.vip_expires_at) <= now);
    const isActiveVip = hasVipFlag && !isExpired;
    const activeSubjects = isActiveVip
      ? (normalizeTier(u.subscription_tier) === 'premium'
        ? [ALL_SUBJECTS]
        : (normalizeSubjectList(u.vip_allowed_subjects).length > 0
          ? normalizeSubjectList(u.vip_allowed_subjects)
          : [ALL_SUBJECTS]))
      : [];

    return {
      email: u?.email || emailNorm,
      emailNormalized: emailNorm,
      existsInMoly: Boolean(u),
      userId: u?.id || null,
      fullName: u?.full_name || null,
      isActiveVip,
      isExpiredVip: hasVipFlag && isExpired,
      subscriptionTier: isActiveVip ? normalizeTier(u.subscription_tier) : 'basic',
      vipExpiresAt: u?.vip_expires_at || null,
      allowedSubjects: activeSubjects,
      pendingGrants,
    };
  });
}

module.exports = {
  SUBJECT_LABELS,
  VALID_SUBJECT_CODES,
  normalizeTier,
  normalizeEmail,
  isValidEmail,
  formatSubjectLabels,
  grantVipForEmail,
  claimPendingGrantsForUser,
  revokeVip,
  getVipCatalog,
  lookupVipStatusesByEmails,
};
