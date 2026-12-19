const express = require("express");
const db = require("../config/database");
const { listPublished } = require("../repositories/courseRepository");
const { requireIntegrationKey } = require("../middleware/integrationKey");
const vipGrantService = require("../services/vipGrantService");

const router = express.Router();
router.use(requireIntegrationKey);

function pagination(query, defaultLimit = 50) {
  const pageValue = Number.parseInt(query.page, 10);
  const limitValue = Number.parseInt(query.limit, 10);
  const page = Number.isInteger(pageValue) && pageValue > 0 ? pageValue : 1;
  const limit = Number.isInteger(limitValue)
    ? Math.min(Math.max(limitValue, 1), 100)
    : defaultLimit;
  return { page, limit, offset: (page - 1) * limit };
}

function pageResponse(data, page, limit, total) {
  return {
    data,
    pagination: {
      currentPage: page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      total,
      limit,
    },
  };
}

function mapPaymentStatus(status) {
  const normalized = String(status || "").toLowerCase();
  if (normalized === "completed" || normalized === "paid" || normalized === "success") return "Paid";
  if (normalized === "refunded" || normalized === "refund") return "Refunded";
  if (normalized === "failed" || normalized === "cancelled" || normalized === "canceled") return "Failed";
  return "Pending";
}

router.get("/courses", async (req, res, next) => {
  try {
    const { page, limit } = pagination(req.query);
    const rows = await listPublished({ page, limit, userId: null });
    const total = Number(rows[0]?.total_count || 0);
    const data = rows.map((row) => ({
      id: String(row.id),
      title: row.title || "",
      slug: row.slug || null,
      description: row.description || row.short_description || null,
      thumbnailUrl: row.thumbnail_url || null,
      price: Number(row.price_vnd || 0),
      status: "Published",
      version: 1,
      updatedAt: row.content_updated_at || row.updated_at || row.created_at,
      modules: [],
    }));
    return res.json(pageResponse(data, page, limit, total));
  } catch (error) {
    return next(error);
  }
});

router.get("/questions", async (req, res, next) => {
  try {
    const { page, limit, offset } = pagination(req.query);
    const [rowsResult, countResult] = await Promise.all([
      db.query(
        `SELECT
           q.id::text AS id,
           e.title AS bank_name,
           s.name AS subject_name,
           q.question_text,
           q.explanation,
           q.difficulty,
           COALESCE(
             jsonb_agg(
               jsonb_build_object(
                 'label', a.answer_key,
                 'contentHtml', COALESCE(a.answer_text_cn, a.answer_text, ''),
                 'isCorrect', a.is_correct,
                 'orderIndex', a.id
               ) ORDER BY a.id
             ) FILTER (WHERE a.id IS NOT NULL),
             '[]'::jsonb
           ) AS choices
         FROM questions q
         JOIN exams e ON e.id = q.exam_id
         LEFT JOIN subjects s ON s.id = e.subject_id
         LEFT JOIN answers a ON a.question_id = q.id
         WHERE q.deleted_at IS NULL
           AND e.deleted_at IS NULL
         GROUP BY q.id, e.title, s.name, q.question_text, q.explanation, q.difficulty
         ORDER BY q.id
         LIMIT $1 OFFSET $2`,
        [limit, offset],
      ),
      db.query(
        `SELECT COUNT(*)::int AS total
         FROM questions q
         JOIN exams e ON e.id = q.exam_id
         WHERE q.deleted_at IS NULL AND e.deleted_at IS NULL`,
      ),
    ]);

    const data = rowsResult.rows.map((row) => ({
      id: row.id,
      bankName: row.bank_name || "CSCA Questions",
      subject: row.subject_name || null,
      topic: null,
      difficultyLevel: row.difficulty || "Medium",
      contentHtml: row.question_text || "",
      explanationHtml: row.explanation || null,
      choices: Array.isArray(row.choices) ? row.choices : [],
      tags: ["CSCA"],
    }));
    return res.json(pageResponse(data, page, limit, Number(countResult.rows[0]?.total || 0)));
  } catch (error) {
    return next(error);
  }
});

router.get("/customers", async (req, res, next) => {
  try {
    const { page, limit, offset } = pagination(req.query);
    const [rowsResult, countResult] = await Promise.all([
      db.query(
        `SELECT id::text AS id, full_name, email, phone, created_at, updated_at
         FROM users
         ORDER BY created_at DESC, id DESC
         LIMIT $1 OFFSET $2`,
        [limit, offset],
      ),
      db.query(`SELECT COUNT(*)::int AS total FROM users`),
    ]);

    const data = rowsResult.rows.map((row) => ({
      id: row.id,
      fullName: row.full_name || "",
      email: row.email || "",
      phoneNumber: row.phone || null,
      updatedAt: row.updated_at || row.created_at,
    }));
    return res.json(pageResponse(data, page, limit, Number(countResult.rows[0]?.total || 0)));
  } catch (error) {
    return next(error);
  }
});

router.get("/subscriptions", async (req, res, next) => {
  try {
    const { page, limit, offset } = pagination(req.query);
    const [rowsResult, countResult] = await Promise.all([
      db.query(
        `SELECT id::text AS id, full_name, subscription_tier, is_vip,
                vip_expires_at, created_at
         FROM users
         WHERE (COALESCE(subscription_tier, 'basic') <> 'basic' OR COALESCE(is_vip, FALSE) = TRUE)
         ORDER BY created_at DESC, id DESC
         LIMIT $1 OFFSET $2`,
        [limit, offset],
      ),
      db.query(
        `SELECT COUNT(*)::int AS total
         FROM users
         WHERE (COALESCE(subscription_tier, 'basic') <> 'basic' OR COALESCE(is_vip, FALSE) = TRUE)`,
      ),
    ]);

    const data = rowsResult.rows.map((row) => {
      const startsAt = row.created_at || new Date().toISOString();
      const isPermanent = !row.vip_expires_at;
      const expiresAt = row.vip_expires_at || null;
      const isActive = isPermanent || new Date(expiresAt) > new Date();
      return {
        id: `user:${row.id}:subscription`,
        customerId: row.id,
        packageName: row.subscription_tier || (row.is_vip ? "vip" : "basic"),
        startsAt,
        expiresAt,
        isPermanent,
        status: isActive ? "Active" : "Expired",
      };
    });
    return res.json(pageResponse(data, page, limit, Number(countResult.rows[0]?.total || 0)));
  } catch (error) {
    return next(error);
  }
});

router.get("/payments", async (req, res, next) => {
  try {
    const { page, limit, offset } = pagination(req.query);
    const [rowsResult, countResult] = await Promise.all([
      db.query(
        `SELECT id::text AS id, user_id::text AS customer_id, amount, status,
                payment_method, transaction_code, trans_id, paid_at, created_at
         FROM transactions
         ORDER BY COALESCE(paid_at, created_at) DESC, id DESC
         LIMIT $1 OFFSET $2`,
        [limit, offset],
      ),
      db.query(`SELECT COUNT(*)::int AS total FROM transactions`),
    ]);

    const data = rowsResult.rows.map((row) => ({
      id: row.id,
      customerId: row.customer_id,
      amount: Number(row.amount || 0),
      currency: "VND",
      status: mapPaymentStatus(row.status),
      paidAt: row.paid_at || row.created_at,
      paymentMethod: row.payment_method || null,
      transactionReference: row.transaction_code || row.trans_id || null,
    }));
    return res.json(pageResponse(data, page, limit, Number(countResult.rows[0]?.total || 0)));
  } catch (error) {
    return next(error);
  }
});

// ── VIP Sync & Grant Integration API (used by InternalManagement) ─────────────

router.get("/vip/catalog", async (_req, res, next) => {
  try {
    const catalog = await vipGrantService.getVipCatalog();
    return res.json({ success: true, data: catalog });
  } catch (error) {
    return next(error);
  }
});

router.post("/vip/lookup", async (req, res, next) => {
  try {
    const emails = Array.isArray(req.body?.emails) ? req.body.emails : [];
    const data = await vipGrantService.lookupVipStatusesByEmails(emails);
    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
});

router.post("/vip/grant", async (req, res, next) => {
  try {
    const actorName = String(req.body?.actorName || "InternalManagement").trim().slice(0, 120);
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      return res.status(400).json({ success: false, message: "Danh sách cấp VIP không được trống." });
    }
    if (rawItems.length > 100) {
      return res.status(400).json({ success: false, message: "Tối đa 100 học viên mỗi lượt cấp." });
    }

    const results = [];
    const emailThrottleMs = Math.max(0, Number.parseInt(process.env.VIP_BATCH_EMAIL_DELAY_MS || "150", 10) || 150);
    for (let idx = 0; idx < rawItems.length; idx++) {
      const entry = rawItems[idx];
      const email = String(entry?.email || "").trim();
      try {
        const grantItems = Array.isArray(entry?.grantItems) && entry.grantItems.length > 0
          ? entry.grantItems
          : [{
              packageId: entry?.packageId || null,
              selectedSubjectCode: entry?.selectedSubjectCode || null,
              durationDays: entry?.durationDays,
              fixedExpiresAt: entry?.fixedExpiresAt || null,
              tier: entry?.tier || "vip",
              allowedSubjects: entry?.allowedSubjects || [],
              packageName: entry?.packageName || null,
              extendFromExisting: entry?.extendFromExisting !== false,
              externalRef: entry?.externalRef || null,
            }];

        const granted = await vipGrantService.grantVipForEmail({
          email,
          fullName: entry?.fullName || null,
          items: grantItems,
          reason: entry?.reason || "Cấp VIP từ hệ thống InternalManagement",
          source: "internal_live_sync",
          allowPending: entry?.allowPending !== false,
          actorAdminId: null,
          actorLabel: `Internal:${actorName}`,
          externalRef: entry?.externalRef || null,
          sendEmail: entry?.sendEmail !== false,
          awaitEmail: true,
        });

        const mergedPendingSubjects = Array.isArray(granted.pendingGrants) && granted.pendingGrants.length > 0
          ? (() => {
              const all = [...new Set(
                granted.pendingGrants.flatMap((p) => (Array.isArray(p.allowed_subjects) ? p.allowed_subjects : []))
              )];
              return all.includes("*") ? ["*"] : all;
            })()
          : [];

        results.push({
          email,
          success: true,
          status: granted.status,
          idempotent: Boolean(granted.idempotent),
          message: granted.message,
          userId: granted.user?.id || null,
          vipExpiresAt: granted.user?.vip_expires_at || granted.pendingGrants?.[0]?.fixed_expires_at || null,
          allowedSubjects: granted.user?.vip_allowed_subjects || mergedPendingSubjects,
          pendingGrantIds: (granted.pendingGrants || []).map((p) => p.id),
          emailSent: Boolean(granted.emailSent),
          emailWarning: granted.emailWarning || null,
        });

        if (granted.emailSent && emailThrottleMs > 0 && idx < rawItems.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, emailThrottleMs));
        }
      } catch (itemErr) {
        results.push({
          email,
          success: false,
          status: "failed",
          code: itemErr.code || "VIP_GRANT_ERROR",
          message: itemErr.message || "Lỗi cấp VIP",
          emailSent: false,
          emailWarning: null,
        });
      }
    }

    const grantedCount = results.filter((r) => r.success && r.status === "granted").length;
    const pendingCount = results.filter((r) => r.success && r.status === "pending_created").length;
    const failedCount = results.filter((r) => !r.success).length;

    return res.json({
      success: true,
      summary: { total: results.length, grantedCount, pendingCount, failedCount },
      results,
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/vip/revoke", async (req, res, next) => {
  try {
    const email = String(req.body?.email || "").trim();
    const pendingGrantId = req.body?.pendingGrantId ? Number.parseInt(req.body.pendingGrantId, 10) : null;
    const actorName = String(req.body?.actorName || "InternalManagement").trim().slice(0, 120);

    if (!email && !pendingGrantId) {
      return res.status(400).json({ success: false, message: "Cần cung cấp email hoặc pendingGrantId." });
    }

    const source = req.body?.revokeAllSources === true
      ? null
      : (String(req.body?.source || "internal_live_sync").trim() || "internal_live_sync");

    const outcome = await vipGrantService.revokeVip({
      email: email || null,
      pendingGrantId,
      source,
      cancelPending: req.body?.cancelPending !== false,
      killSessions: req.body?.killSessions !== false,
      actorLabel: `Internal:${actorName}`,
    });

    return res.json({
      success: true,
      data: {
        revokedUserId: outcome.revokedUser?.id || null,
        revokedEntitlementCount: outcome.revokedEntitlementCount || 0,
        cancelledPendingCount: outcome.cancelledPendingCount,
        remainingVip: Boolean(outcome.revokedUser?.is_vip),
      },
      message: outcome.revokedUser
        ? `Đã thu hồi VIP${source ? ` (nguồn ${source})` : ""} của ${outcome.revokedUser.email}`
        : outcome.cancelledPendingCount > 0
          ? "Đã hủy VIP chờ kích hoạt."
          : "Không tìm thấy VIP hoặc gói chờ kích hoạt cho email này.",
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
