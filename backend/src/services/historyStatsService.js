/**
 * HISTORY STATISTICS SERVICE
 * Thống kê chi tiết cho trang lịch sử thi
 * Hỗ trợ filter theo môn học (subjectCode)
 */

const { pool } = require("../config/database");

function round2(num) {
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

/**
 * Lấy tất cả thống kê chi tiết cho trang thống kê lịch sử thi
 * @param {number} userId
 * @param {string|null} subjectCode - mã môn học (MATH, PHYSICS, ...), null = tất cả
 * @returns {Promise<Object>}
 */
async function getHistoryStats(userId, subjectCode = null) {
  const [
    bundle,
    subjectStats,
    difficultyStats,
    monthlyTrend,
    timeStats,
    recentAttempts,
  ] = await Promise.all([
    getAttemptStatsBundle(pool, userId, subjectCode),
    getSubjectStats(pool, userId, subjectCode),
    getDifficultyStats(pool, userId, subjectCode),
    getMonthlyTrend(pool, userId, subjectCode),
    getTimeStats(pool, userId, subjectCode),
    getRecentAttempts(pool, userId, 20, subjectCode),
  ]);

  return {
    overview: bundle.overview,
    scoreDistribution: bundle.scoreDistribution,
    subjects: subjectStats,
    difficulties: difficultyStats,
    monthlyTrend,
    timeStats,
    passFail: bundle.passFail,
    recentAttempts,
    improvement: bundle.improvement,
  };
}

// ─── Shared WHERE clause builder ─────────────────────────────────────────────

/**
 * Builds shared JOIN + WHERE for subject filtering
 * @param {number} paramIndex - next $N index for subjectCode
 * @param {string|null} subjectCode
 * @returns {{ joins: string, where: string, params: any[] }}
 */
function buildSubjectFilter(paramIndex, subjectCode) {
  if (!subjectCode) {
    return { joins: '', where: '', params: [] };
  }
  return {
    joins: `JOIN exams e ON ea.exam_id = e.id JOIN subjects s ON e.subject_id = s.id`,
    where: ` AND s.code = $${paramIndex}`,
    params: [subjectCode],
  };
}

// ─── Overview + Score Distribution + Pass/Fail + Improvement (Single Scan) ───

async function getAttemptStatsBundle(dbClient, userId, subjectCode = null) {
  const queryParams = subjectCode ? [userId, subjectCode] : [userId];
  const subjectJoin = subjectCode ? `JOIN subjects s ON e.subject_id = s.id` : '';
  const subjectWhere = subjectCode ? ` AND s.code = $2` : '';

  const query = `
    WITH base AS (
      SELECT
        ea.exam_id,
        ea.total_score,
        ea.total_correct,
        ea.total_incorrect,
        ea.total_unanswered,
        ea.duration_seconds,
        ea.submit_time,
        COALESCE(ea.score_percentage, ea.total_score::DECIMAL / NULLIF(e.total_points, 0) * 100) AS pct_score,
        ROW_NUMBER() OVER (ORDER BY ea.submit_time ASC) AS rn_asc,
        ROW_NUMBER() OVER (ORDER BY ea.submit_time DESC) AS rn_desc,
        COUNT(*) OVER () AS total_count
      FROM exam_attempts ea
      JOIN exams e ON ea.exam_id = e.id
      ${subjectJoin}
      WHERE ea.user_id = $1 AND ea.status = 'completed'${subjectWhere}
    )
    SELECT
      COUNT(*)::INTEGER AS total_attempts,
      COUNT(DISTINCT exam_id)::INTEGER AS unique_exams,
      COUNT(DISTINCT DATE(submit_time))::INTEGER AS active_days,
      COALESCE(AVG(total_score), 0)::DECIMAL AS avg_score,
      COALESCE(MAX(total_score), 0)::DECIMAL AS max_score,
      COALESCE(MIN(total_score), 0)::DECIMAL AS min_score,
      COALESCE(AVG(pct_score), 0)::DECIMAL AS avg_percentage,
      COALESCE(SUM(total_correct), 0)::INTEGER AS total_correct,
      COALESCE(SUM(total_incorrect), 0)::INTEGER AS total_incorrect,
      COALESCE(SUM(total_unanswered), 0)::INTEGER AS total_unanswered,
      COALESCE(AVG(duration_seconds), 0)::INTEGER AS avg_duration_seconds,
      COALESCE(SUM(duration_seconds), 0)::INTEGER AS total_duration_seconds,
      COUNT(*) FILTER (WHERE total_score < 2)::INTEGER AS bucket_0_2,
      COUNT(*) FILTER (WHERE total_score >= 2 AND total_score < 4)::INTEGER AS bucket_2_4,
      COUNT(*) FILTER (WHERE total_score >= 4 AND total_score < 6)::INTEGER AS bucket_4_6,
      COUNT(*) FILTER (WHERE total_score >= 6 AND total_score < 8)::INTEGER AS bucket_6_8,
      COUNT(*) FILTER (WHERE total_score >= 8 AND total_score <= 10)::INTEGER AS bucket_8_10,
      COUNT(*) FILTER (WHERE pct_score >= 60)::INTEGER AS pass_count,
      COUNT(*) FILTER (WHERE pct_score < 60)::INTEGER AS fail_count,
      COUNT(*) FILTER (WHERE pct_score >= 80)::INTEGER AS excellent_count,
      AVG(total_score) FILTER (WHERE rn_asc <= CEIL(total_count::DECIMAL / 2)) AS first_half_avg,
      AVG(total_score) FILTER (WHERE rn_desc <= CEIL(total_count::DECIMAL / 2)) AS second_half_avg
    FROM base
  `;

  const result = await dbClient.query(query, queryParams);
  const r = result.rows[0] || {};
  const totalAttempts = parseInt(r.total_attempts) || 0;
  const passCount = parseInt(r.pass_count) || 0;
  const failCount = parseInt(r.fail_count) || 0;
  const excellentCount = parseInt(r.excellent_count) || 0;
  const firstHalf = parseFloat(r.first_half_avg) || 0;
  const secondHalf = parseFloat(r.second_half_avg) || 0;
  const improvement = round2(secondHalf - firstHalf);

  const buckets = [
    { range: '0-2', count: parseInt(r.bucket_0_2) || 0 },
    { range: '2-4', count: parseInt(r.bucket_2_4) || 0 },
    { range: '4-6', count: parseInt(r.bucket_4_6) || 0 },
    { range: '6-8', count: parseInt(r.bucket_6_8) || 0 },
    { range: '8-10', count: parseInt(r.bucket_8_10) || 0 },
  ];

  return {
    overview: {
      totalAttempts,
      uniqueExams: parseInt(r.unique_exams) || 0,
      activeDays: parseInt(r.active_days) || 0,
      avgScore: parseFloat(r.avg_score) || 0,
      maxScore: parseFloat(r.max_score) || 0,
      minScore: parseFloat(r.min_score) || 0,
      avgPercentage: parseFloat(r.avg_percentage) || 0,
      totalCorrect: parseInt(r.total_correct) || 0,
      totalIncorrect: parseInt(r.total_incorrect) || 0,
      totalUnanswered: parseInt(r.total_unanswered) || 0,
      avgDurationSeconds: parseInt(r.avg_duration_seconds) || 0,
      totalDurationSeconds: parseInt(r.total_duration_seconds) || 0,
    },
    scoreDistribution: buckets.map((b) => ({
      range: b.range,
      count: b.count,
      percentage: totalAttempts > 0 ? Math.round((b.count / totalAttempts) * 1000) / 10 : 0,
    })),
    passFail: {
      passCount,
      failCount,
      totalCount: totalAttempts,
      passRate: totalAttempts > 0 ? Math.round((passCount / totalAttempts) * 1000) / 10 : 0,
      excellentRate: totalAttempts > 0 ? Math.round((excellentCount / totalAttempts) * 1000) / 10 : 0,
    },
    improvement: {
      firstHalfAvg: firstHalf,
      secondHalfAvg: secondHalf,
      improvement,
      trend: improvement > 0.5 ? 'improving' : improvement < -0.5 ? 'declining' : 'stable',
    },
  };
}

// ─── Subject Stats ─────────────────────────────────────────────────────────

async function getSubjectStats(client, userId, subjectCode = null) {
  // Khi filter theo môn, chỉ trả về môn đó; không filter thì trả về tất cả
  const subjectWhere = subjectCode ? ` AND s.code = $2` : '';
  const queryParams = subjectCode ? [userId, subjectCode] : [userId];

  const query = `
    SELECT
      s.id as subject_id,
      s.code as subject_code,
      s.name as subject_name,
      COUNT(ea.id)::INTEGER as attempt_count,
      COALESCE(AVG(ea.total_score), 0)::DECIMAL as avg_score,
      COALESCE(MAX(ea.total_score), 0)::DECIMAL as max_score,
      COALESCE(
        AVG(COALESCE(ea.score_percentage, ea.total_score::DECIMAL / NULLIF(e.total_points, 0) * 100)), 0
      )::DECIMAL as avg_percentage,
      COALESCE(SUM(ea.total_correct), 0)::INTEGER as total_correct,
      COALESCE(SUM(ea.total_incorrect), 0)::INTEGER as total_incorrect,
      COALESCE(
        ROUND(
          COUNT(DISTINCT CASE WHEN
            ea.status = 'completed' AND
            COALESCE(ea.score_percentage, ea.total_score::DECIMAL / NULLIF(e.total_points, 0) * 100) >= 60
          THEN ea.id END)::DECIMAL /
          NULLIF(COUNT(DISTINCT CASE WHEN ea.status = 'completed' THEN ea.id END), 0) * 100, 1
        ), 0
      )::DECIMAL as pass_rate,
      COALESCE(AVG(ea.duration_seconds), 0)::INTEGER as avg_duration_seconds,
      (
        SELECT COALESCE(json_agg(ea2.total_score), '[]')
        FROM (
          SELECT ea2_inner.total_score
          FROM exam_attempts ea2_inner
          JOIN exams e2_inner ON ea2_inner.exam_id = e2_inner.id
          JOIN subjects s2_inner ON e2_inner.subject_id = s2_inner.id
          WHERE ea2_inner.user_id = $1${subjectCode ? ` AND s2_inner.code = $2` : ''} AND e2_inner.subject_id = s.id AND ea2_inner.status = 'completed'
          ORDER BY ea2_inner.submit_time DESC
          LIMIT 5
        ) ea2
      ) as recent_scores
    FROM exam_attempts ea
    JOIN exams e ON ea.exam_id = e.id
    JOIN subjects s ON e.subject_id = s.id
    WHERE ea.user_id = $1 AND ea.status = 'completed'${subjectWhere}
    GROUP BY s.id, s.code, s.name
    ORDER BY attempt_count DESC
  `;
  const result = await client.query(query, queryParams);

  return result.rows.map(r => ({
    subjectId: r.subject_id,
    subjectCode: r.subject_code,
    subjectName: r.subject_name,
    attemptCount: parseInt(r.attempt_count) || 0,
    avgScore: parseFloat(r.avg_score) || 0,
    maxScore: parseFloat(r.max_score) || 0,
    avgPercentage: parseFloat(r.avg_percentage) || 0,
    totalCorrect: parseInt(r.total_correct) || 0,
    totalIncorrect: parseInt(r.total_incorrect) || 0,
    passRate: parseFloat(r.pass_rate) || 0,
    avgDurationSeconds: parseInt(r.avg_duration_seconds) || 0,
    recentScores: r.recent_scores || [],
    progress: (r.recent_scores && r.recent_scores.length > 1)
      ? round2(r.recent_scores[0] - r.recent_scores[r.recent_scores.length - 1])
      : 0,
  }));
}

// ─── Difficulty Stats ─────────────────────────────────────────────────────

async function getDifficultyStats(client, userId, subjectCode = null) {
  const queryParams = subjectCode ? [userId, subjectCode] : [userId];
  const subjectJoin = subjectCode
    ? `JOIN subjects s ON e.subject_id = s.id`
    : '';
  const subjectWhere = subjectCode ? ` AND s.code = $2` : '';

  const query = `
    SELECT
      e.difficulty_level,
      COUNT(DISTINCT ea.id)::INTEGER as attempt_count,
      COALESCE(
        AVG(CASE WHEN ea.status = 'completed'
          THEN COALESCE(ea.score_percentage, ea.total_score::DECIMAL / NULLIF(e.total_points, 0) * 100)
        END), 0
      )::DECIMAL as avg_percentage,
      COALESCE(
        MAX(CASE WHEN ea.status = 'completed'
          THEN COALESCE(ea.score_percentage, ea.total_score::DECIMAL / NULLIF(e.total_points, 0) * 100)
        END), 0
      )::DECIMAL as max_percentage,
      COALESCE(
        ROUND(
          COUNT(DISTINCT CASE WHEN
            ea.status = 'completed' AND
            COALESCE(ea.score_percentage, ea.total_score::DECIMAL / NULLIF(e.total_points, 0) * 100) >= 60
          THEN ea.id END)::DECIMAL /
          NULLIF(COUNT(DISTINCT CASE WHEN ea.status = 'completed' THEN ea.id END), 0) * 100, 1
        ), 0
      )::DECIMAL as pass_rate,
      COALESCE(AVG(ea.duration_seconds), 0)::INTEGER as avg_duration_seconds
    FROM exam_attempts ea
    JOIN exams e ON ea.exam_id = e.id
    ${subjectJoin}
    WHERE ea.user_id = $1 AND ea.status = 'completed'${subjectWhere}
      AND e.difficulty_level IS NOT NULL
    GROUP BY e.difficulty_level
    ORDER BY
      CASE e.difficulty_level
        WHEN 'easy' THEN 1
        WHEN 'medium' THEN 2
        WHEN 'hard' THEN 3
        ELSE 4
      END
  `;
  const result = await client.query(query, queryParams);

  return result.rows.map(r => ({
    difficulty: r.difficulty_level,
    attemptCount: parseInt(r.attempt_count) || 0,
    avgPercentage: parseFloat(r.avg_percentage) || 0,
    maxPercentage: parseFloat(r.max_percentage) || 0,
    passRate: parseFloat(r.pass_rate) || 0,
    avgDurationSeconds: parseInt(r.avg_duration_seconds) || 0,
  }));
}

// ─── Monthly Trend ─────────────────────────────────────────────────────────

async function getMonthlyTrend(client, userId, subjectCode = null) {
  const queryParams = subjectCode ? [userId, subjectCode] : [userId];
  const subjectJoin = subjectCode
    ? `JOIN subjects s ON e.subject_id = s.id`
    : '';
  const subjectWhere = subjectCode ? ` AND s.code = $2` : '';

  const query = `
    SELECT
      TO_CHAR(ea.submit_time, 'YYYY-MM') as month,
      TO_CHAR(ea.submit_time, 'MM/YYYY') as month_label,
      COUNT(*)::INTEGER as attempt_count,
      COALESCE(AVG(ea.total_score), 0)::DECIMAL as avg_score,
      COALESCE(
        AVG(COALESCE(ea.score_percentage, ea.total_score::DECIMAL / NULLIF(e.total_points, 0) * 100)), 0
      )::DECIMAL as avg_percentage,
      COALESCE(MAX(ea.total_score), 0)::DECIMAL as max_score,
      COALESCE(SUM(ea.total_correct), 0)::INTEGER as total_correct,
      COALESCE(SUM(ea.total_incorrect), 0)::INTEGER as total_incorrect,
      COALESCE(
        ROUND(
          COUNT(DISTINCT CASE WHEN
            ea.status = 'completed' AND
            COALESCE(ea.score_percentage, ea.total_score::DECIMAL / NULLIF(e.total_points, 0) * 100) >= 60
          THEN ea.id END)::DECIMAL /
          NULLIF(COUNT(DISTINCT CASE WHEN ea.status = 'completed' THEN ea.id END), 0) * 100, 1
        ), 0
      )::DECIMAL as pass_rate
    FROM exam_attempts ea
    JOIN exams e ON ea.exam_id = e.id
    ${subjectJoin}
    WHERE ea.user_id = $1 AND ea.status = 'completed'${subjectWhere}
      AND ea.submit_time >= NOW() - INTERVAL '6 months'
    GROUP BY TO_CHAR(ea.submit_time, 'YYYY-MM'), TO_CHAR(ea.submit_time, 'MM/YYYY')
    ORDER BY month ASC
  `;
  const result = await client.query(query, queryParams);

  return result.rows.map(r => ({
    month: r.month,
    monthLabel: r.month_label,
    attemptCount: parseInt(r.attempt_count) || 0,
    avgScore: parseFloat(r.avg_score) || 0,
    avgPercentage: parseFloat(r.avg_percentage) || 0,
    maxScore: parseFloat(r.max_score) || 0,
    totalCorrect: parseInt(r.total_correct) || 0,
    totalIncorrect: parseInt(r.total_incorrect) || 0,
    passRate: parseFloat(r.pass_rate) || 0,
  }));
}

// ─── Time Stats ───────────────────────────────────────────────────────────

async function getTimeStats(client, userId, subjectCode = null) {
  const queryParams = subjectCode ? [userId, subjectCode] : [userId];
  const subjectJoin = subjectCode
    ? `JOIN subjects s ON e.subject_id = s.id`
    : '';
  const subjectWhere = subjectCode ? ` AND s.code = $2` : '';

  const query = `
    SELECT
      COALESCE(AVG(ea.duration_seconds), 0)::INTEGER as avg_duration_seconds,
      COALESCE(MAX(ea.duration_seconds), 0)::INTEGER as max_duration_seconds,
      COALESCE(MIN(ea.duration_seconds), 0)::INTEGER as min_duration_seconds,
      COALESCE(
        AVG(ea.duration_seconds::DECIMAL / NULLIF(e.total_questions, 0)), 0
      )::DECIMAL as avg_seconds_per_question,
      COALESCE(
        AVG(
          CASE WHEN e.duration > 0
          THEN ea.duration_seconds::DECIMAL / NULLIF(e.duration * 60, 0) * 100
          ELSE NULL
          END
        ), 0
      )::DECIMAL as avg_time_used_percent,
      COALESCE(
        AVG(ua.time_spent_seconds) FILTER (WHERE ua.is_correct = true), 0
      )::DECIMAL as correct_avg_seconds,
      COALESCE(
        AVG(ua.time_spent_seconds) FILTER (WHERE ua.is_correct = false), 0
      )::DECIMAL as incorrect_avg_seconds
    FROM exam_attempts ea
    JOIN exams e ON ea.exam_id = e.id
    LEFT JOIN user_answers ua ON ea.id = ua.attempt_id
    ${subjectJoin}
    WHERE ea.user_id = $1 AND ea.status = 'completed'${subjectWhere}
  `;
  const result = await client.query(query, queryParams);
  const r = result.rows[0];

  return {
    avgDurationSeconds: parseInt(r.avg_duration_seconds) || 0,
    maxDurationSeconds: parseInt(r.max_duration_seconds) || 0,
    minDurationSeconds: parseInt(r.min_duration_seconds) || 0,
    avgSecondsPerQuestion: parseFloat(r.avg_seconds_per_question) || 0,
    avgTimeUsedPercent: parseFloat(r.avg_time_used_percent) || 0,
    correctAvgSeconds: parseFloat(r.correct_avg_seconds) || 0,
    incorrectAvgSeconds: parseFloat(r.incorrect_avg_seconds) || 0,
  };
}

// ─── Recent Attempts ──────────────────────────────────────────────────────

async function getRecentAttempts(dbClient, userId, limit, subjectCode = null) {
  const queryParams = subjectCode ? [userId, subjectCode, limit] : [userId, limit];
  const subjectWhere = subjectCode ? ` AND s.code = $2` : '';

  const query = `
    SELECT
      ea.id,
      ea.total_score as score,
      ea.total_correct,
      ea.total_incorrect,
      ea.total_unanswered,
      ea.duration_seconds,
      ea.submit_time,
      e.id as exam_id,
      e.title as exam_title,
      e.difficulty_level,
      s.name as subject_name,
      s.code as subject_code,
      e.total_questions,
      COALESCE(
        COALESCE(ea.score_percentage, ea.total_score::DECIMAL / NULLIF(e.total_points, 0) * 100), 0
      )::DECIMAL as percentage
    FROM exam_attempts ea
    JOIN exams e ON ea.exam_id = e.id
    JOIN subjects s ON e.subject_id = s.id
    WHERE ea.user_id = $1 AND ea.status = 'completed'${subjectWhere}
    ORDER BY ea.submit_time DESC
    LIMIT ${subjectCode ? '$3' : '$2'}
  `;
  const result = await dbClient.query(query, queryParams);

  return result.rows.map(r => ({
    id: r.id,
    examId: r.exam_id,
    examTitle: r.exam_title,
    score: parseFloat(r.score) || 0,
    totalCorrect: parseInt(r.total_correct) || 0,
    totalIncorrect: parseInt(r.total_incorrect) || 0,
    totalUnanswered: parseInt(r.total_unanswered) || 0,
    totalQuestions: r.total_questions || 0,
    durationSeconds: parseInt(r.duration_seconds) || 0,
    percentage: parseFloat(r.percentage) || 0,
    difficultyLevel: r.difficulty_level,
    subjectName: r.subject_name,
    subjectCode: r.subject_code,
    submitTime: r.submit_time,
  }));
}

// The subject exam list only displays these two sections of the history report.
async function getHistorySummary(userId, subjectCode = null) {
  const { overview, passFail } = await getAttemptStatsBundle(pool, userId, subjectCode);
  return { overview, passFail };
}

module.exports = { getHistoryStats, getHistorySummary };
