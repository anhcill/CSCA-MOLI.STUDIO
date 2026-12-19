const express = require("express");
const router = express.Router();
const {
  authenticate,
  authorizePermission,
  optionalAuth,
} = require("../middleware/authMiddleware");
const {
  SUBJECT_CODE_TO_SLUGS,
  canAccessVipContent,
  getEffectiveAllowedSubjects,
  hasAllSubjects,
  isActiveVipLike,
  isAdminRole,
  normalizeTier,
  resolveSubjectCode,
} = require("../utils/vipEntitlements");
const vocabularyController = require("../controllers/vocabularyController");
const vocabularyReviewController = require("../controllers/vocabularyReviewController");
const db = require("../config/database");

function buildVocabularyVipFilter(user, requestedSubject, params) {
  if (isAdminRole(user)) return "";

  if (requestedSubject) {
    const subjectCode = resolveSubjectCode(requestedSubject);
    if (!canAccessVipContent(user, "vip", subjectCode)) {
      return " AND (is_premium = FALSE OR is_premium IS NULL)";
    }
    if (normalizeTier(user?.subscription_tier) !== "premium") {
      return " AND NOT (is_premium = TRUE AND LOWER(COALESCE(vip_tier, 'vip')) IN ('premium', 'pre'))";
    }
    return "";
  }

  if (!isActiveVipLike(user)) {
    return " AND (is_premium = FALSE OR is_premium IS NULL)";
  }

  let clause = "";
  if (normalizeTier(user?.subscription_tier) !== "premium") {
    clause += " AND NOT (is_premium = TRUE AND LOWER(COALESCE(vip_tier, 'vip')) IN ('premium', 'pre'))";
  }

  const allowedSubjects = getEffectiveAllowedSubjects(user);
  if (!hasAllSubjects(allowedSubjects)) {
    const allowedSlugs = [...new Set(
      allowedSubjects.flatMap((code) => [
        ...(SUBJECT_CODE_TO_SLUGS[code] || []),
        code.toLowerCase(),
      ])
    )];
    if (allowedSlugs.length === 0) {
      return " AND (is_premium = FALSE OR is_premium IS NULL)";
    }
    params.push(allowedSlugs);
    clause += ` AND (is_premium = FALSE OR is_premium IS NULL OR LOWER(subject) = ANY($${params.length}::text[]))`;
  }
  return clause;
}

// Auto-create vocabulary_items table + columns if not exists
(async () => {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS vocabulary_items (
        id SERIAL PRIMARY KEY,
        word_cn VARCHAR(100) NOT NULL,
        pinyin VARCHAR(200) NOT NULL,
        word_vn VARCHAR(255) NOT NULL,
        word_en VARCHAR(255),
        subject VARCHAR(100) NOT NULL,
        topic VARCHAR(100) NOT NULL,
        example_cn TEXT,
        example_vn TEXT,
        is_active BOOLEAN DEFAULT TRUE,
        is_premium BOOLEAN DEFAULT FALSE,
        vip_tier VARCHAR(20) DEFAULT 'basic',
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(word_cn, subject)
      )
    `);
    // Add premium columns if not exist (for existing tables)
    await db.query(`ALTER TABLE vocabulary_items ADD COLUMN IF NOT EXISTS is_premium BOOLEAN DEFAULT FALSE`);
    await db.query(`ALTER TABLE vocabulary_items ADD COLUMN IF NOT EXISTS vip_tier VARCHAR(20) DEFAULT 'basic'`);

    await db.query(`CREATE INDEX IF NOT EXISTS idx_vocab_subject ON vocabulary_items(subject)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_vocab_topic ON vocabulary_items(subject, topic)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_vocab_is_premium ON vocabulary_items(is_premium) WHERE is_premium = TRUE`);
    await db.query(`
      CREATE TABLE IF NOT EXISTS vocabulary_user_reviews (
        id BIGSERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        vocabulary_id INTEGER NOT NULL REFERENCES vocabulary_items(id) ON DELETE CASCADE,
        easiness NUMERIC(4,2) NOT NULL DEFAULT 2.50,
        interval_days INTEGER NOT NULL DEFAULT 0,
        repetitions INTEGER NOT NULL DEFAULT 0,
        lapses INTEGER NOT NULL DEFAULT 0,
        last_quality INTEGER,
        correct_count INTEGER NOT NULL DEFAULT 0,
        wrong_count INTEGER NOT NULL DEFAULT 0,
        last_reviewed_at TIMESTAMP,
        due_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, vocabulary_id)
      )
    `);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_vocab_reviews_user_due ON vocabulary_user_reviews(user_id, due_at)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_vocab_reviews_vocab ON vocabulary_user_reviews(vocabulary_id)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_vocab_reviews_weak ON vocabulary_user_reviews(user_id, last_quality, lapses)`);
  } catch (err) {
    console.error("❌ Vocabulary table init error:", err.message);
  }
})();

// ── Public routes (with optional auth for VIP filtering) ───────────────
// GET /vocabulary - authenticated users get VIP-filtered content
router.get("/", optionalAuth, async (req, res, next) => {
  try {
    const { subject, topic, search, limit, offset, is_premium, vip_tier } = req.query;
    const pageLimit = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    const pageOffset = Math.max(0, parseInt(offset, 10) || 0);

    let whereClause = "WHERE is_active = TRUE";
    const params = [];

    if (subject) { params.push(subject); whereClause += ` AND subject = $${params.length}`; }
    if (topic) { params.push(topic); whereClause += ` AND topic = $${params.length}`; }
    if (search) {
      params.push(`%${search}%`);
      whereClause += ` AND (word_cn ILIKE $${params.length} OR pinyin ILIKE $${params.length} OR word_vn ILIKE $${params.length} OR word_en ILIKE $${params.length})`;
    }
    if (is_premium === 'true') { whereClause += ` AND is_premium = TRUE`; }
    else if (is_premium === 'false') { whereClause += ` AND is_premium = FALSE`; }
    if (vip_tier) { params.push(vip_tier); whereClause += ` AND vip_tier = $${params.length}`; }

    // Subject- and tier-scoped VIP filtering
    whereClause += buildVocabularyVipFilter(req.user, subject, params);

    params.push(pageLimit, pageOffset);
    const query = `
      SELECT *, COUNT(*) OVER() AS total_count
      FROM vocabulary_items
      ${whereClause}
      ORDER BY subject ASC, topic ASC, id ASC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `;

    const result = await db.query(query, params);
    const total = result.rows.length > 0 ? parseInt(result.rows[0].total_count) : 0;
    const data = result.rows.map(({ total_count, ...row }) => row);

    res.json({ success: true, data, pagination: { limit: pageLimit, offset: pageOffset, total } });
  } catch (err) {
    next(err);
  }
});

// GET /vocabulary/topics - authenticated users get VIP-filtered topics
router.get("/topics", optionalAuth, async (req, res, next) => {
  try {
    const { subject } = req.query;

    let whereClause = "WHERE is_active = TRUE";
    const params = [];
    if (subject) {
      params.push(subject);
      whereClause += ` AND subject = $${params.length}`;
    }
    whereClause += buildVocabularyVipFilter(req.user, subject, params);

    const result = await db.query(
      `SELECT DISTINCT topic, subject FROM vocabulary_items ${whereClause} ORDER BY subject, topic`,
      params,
    );
    res.json({ success: true, data: result.rows });
  } catch (err) {
    next(err);
  }
});

// POST /vocabulary/record-learning - Track learn_vocab quest progress
router.post(
  "/record-learning",
  authenticate,
  vocabularyController.recordLearning
);

// ── Admin routes ──────────────────────────────────────────────────
router.get(
  "/review/dashboard",
  authenticate,
  vocabularyReviewController.getDashboard,
);

router.get(
  "/review/queue",
  authenticate,
  vocabularyReviewController.getQueue,
);

router.post(
  "/review/:id",
  authenticate,
  vocabularyReviewController.recordReview,
);

router.get(
  "/mini-test",
  authenticate,
  vocabularyReviewController.getMiniTest,
);

router.post(
  "/mini-test/submit",
  authenticate,
  vocabularyReviewController.submitMiniTest,
);

router.get(
  "/admin/review-stats",
  authenticate,
  authorizePermission("content.manage"),
  vocabularyReviewController.getAdminReviewStats,
);

router.post(
  "/",
  authenticate,
  authorizePermission("content.manage"),
  vocabularyController.createVocabulary,
);
router.post(
  "/bulk",
  authenticate,
  authorizePermission("content.manage"),
  vocabularyController.bulkCreate,
);
router.delete(
  "/topics",
  authenticate,
  authorizePermission("content.manage"),
  vocabularyController.deleteTopic,
);
router.put(
  "/topics",
  authenticate,
  authorizePermission("content.manage"),
  vocabularyController.renameTopic,
);
router.put(
  "/:id",
  authenticate,
  authorizePermission("content.manage"),
  vocabularyController.updateVocabulary,
);
router.delete(
  "/:id",
  authenticate,
  authorizePermission("content.manage"),
  vocabularyController.deleteVocabulary,
);

module.exports = router;

