const db = require("../config/database");

const capsCache = new WeakMap();

async function getEnrollmentCountCaps(runner = db) {
  const cacheKey = runner?.pool || runner;
  if (cacheKey && typeof cacheKey === "object") {
    const cached = capsCache.get(cacheKey);
    if (
      cached &&
      cached.hasCourseEnrollments &&
      cached.hasVideoEntitlements &&
      cached.hasExternalEntitlements &&
      cached.hasMappings
    ) {
      return cached;
    }
  }
  try {
    const res = await runner.query(
      `SELECT
         to_regclass('course_enrollments') IS NOT NULL AS has_course_enrollments,
         (to_regclass('user_video_entitlements') IS NOT NULL
           AND to_regclass('video_entitlement_courses') IS NOT NULL) AS has_video_entitlements,
         to_regclass('external_entitlements') IS NOT NULL AS has_external_entitlements,
         to_regclass('external_course_mappings') IS NOT NULL AS has_mappings`,
    );
    const row = res.rows[0] || {};
    const caps = {
      hasCourseEnrollments: row.has_course_enrollments === true,
      hasVideoEntitlements: row.has_video_entitlements === true,
      hasExternalEntitlements: row.has_external_entitlements === true,
      hasMappings: row.has_mappings === true,
    };
    if (
      cacheKey &&
      typeof cacheKey === "object" &&
      caps.hasCourseEnrollments &&
      caps.hasVideoEntitlements &&
      caps.hasExternalEntitlements &&
      caps.hasMappings
    ) {
      capsCache.set(cacheKey, caps);
    }
    return caps;
  } catch {
    return {
      hasCourseEnrollments: false,
      hasVideoEntitlements: false,
      hasExternalEntitlements: false,
      hasMappings: false,
    };
  }
}

/**
 * Builds a live deduplicated active learner count expression across:
 * 1. Direct/admin/native enrollments (`course_enrollments`)
 * 2. Active video package & combo entitlements (`user_video_entitlements` + `video_entitlement_courses`)
 * 3. Shared CSCA-Course ownership projections (`external_entitlements`)
 * Never drops below any explicitly stored `enrolled_count`.
 */
function buildLiveEnrolledCountSql(caps, courseAlias = "c") {
  const branches = [];

  if (caps?.hasCourseEnrollments) {
    branches.push(
      `SELECT ('u:' || ce_cnt.user_id::text) AS learner_key
       FROM course_enrollments ce_cnt
       WHERE ce_cnt.course_id = ${courseAlias}.id
         AND ce_cnt.status IN ('active', 'completed')
         AND (ce_cnt.expires_at IS NULL OR ce_cnt.expires_at > NOW())`,
    );
  }

  if (caps?.hasVideoEntitlements) {
    branches.push(
      `SELECT ('u:' || uve_cnt.user_id::text) AS learner_key
       FROM user_video_entitlements uve_cnt
       JOIN video_entitlement_courses vec_cnt ON vec_cnt.entitlement_id = uve_cnt.id
       WHERE vec_cnt.course_id = ${courseAlias}.id
         AND uve_cnt.status = 'active'
         AND (uve_cnt.starts_at IS NULL OR uve_cnt.starts_at <= NOW())
         AND (uve_cnt.expires_at IS NULL OR uve_cnt.expires_at > NOW())
         AND ${courseAlias}.subject_code = ANY(uve_cnt.allowed_subjects)`,
    );
  }

  if (caps?.hasExternalEntitlements) {
    const courseMatchClause = caps?.hasMappings
      ? `(ee_cnt.local_course_id = ${courseAlias}.id
           OR (
             ee_cnt.local_course_id IS NULL
             AND ee_cnt.course_mapping_id IS NOT NULL
             AND EXISTS (
               SELECT 1
               FROM external_course_mappings ecm_cnt
               WHERE ecm_cnt.id = ee_cnt.course_mapping_id
                 AND ecm_cnt.local_course_id = ${courseAlias}.id
                 AND ecm_cnt.deleted_at IS NULL
             )
           ))`
      : `ee_cnt.local_course_id = ${courseAlias}.id`;

    branches.push(
      `SELECT COALESCE(
           'u:' || ee_cnt.user_id::text,
           'ext:' || COALESCE(ee_cnt.source_system, 'csca-course') || ':' || COALESCE(ee_cnt.external_user_id, ee_cnt.id::text)
         ) AS learner_key
       FROM external_entitlements ee_cnt
       WHERE ${courseMatchClause}
         AND ee_cnt.status = 'active'
         AND COALESCE(ee_cnt.effective_owned, TRUE) = TRUE
         AND (ee_cnt.valid_from IS NULL OR ee_cnt.valid_from <= NOW())
         AND (ee_cnt.valid_until IS NULL OR ee_cnt.valid_until > NOW())`,
    );
  }

  if (!branches.length) {
    return `COALESCE(${courseAlias}.enrolled_count, 0)::int AS enrolled_count`;
  }

  return `GREATEST(
    COALESCE(${courseAlias}.enrolled_count, 0),
    COALESCE((
      SELECT COUNT(DISTINCT live_learners.learner_key)::int
      FROM (
        ${branches.join("\n        UNION\n        ")}
      ) live_learners
    ), 0)
  )::int AS enrolled_count`;
}

module.exports = {
  getEnrollmentCountCaps,
  buildLiveEnrolledCountSql,
};
