const db = require('../config/database');
const aiService = require('../services/aiService');
const { cache, TTL } = require('../config/cache');
const { canUseAIFeatures } = require('../middleware/authMiddleware');
const coinService = require('../services/coinService');
const dailyGiftLetterService = require('../services/dailyGiftLetterService');
const aiAskCacheService = require('../services/aiAskCacheService');
const { getSettings, DEFAULT_SETTINGS } = require('../services/siteSettingsService');
const ExamAttempt = require('../models/ExamAttempt');
const { reviewAllowedSql, restrictedReviewSql } = require('../services/examAccessGuard');
const { PROVIDERS, MODELS } = require('../config/aiModelPolicy');

// ─── Per-user cooldown ──────────────────────────────────────────────────────────────
const userCooldowns = new Map();
const REFRESH_COOLDOWN_MS = 30 * 60 * 1000;
const chatWindows = new Map();
const chatInFlightUsers = new Set();
const AI_CHAT_WINDOW_MS = 60 * 1000;
const AI_CHAT_MAX_PER_WINDOW = 12;
const AI_CHAT_MIN_INTERVAL_MS = 2500;
const AI_CHAT_MAX_QUESTION_LENGTH = 6000;
const AI_CHAT_MAX_IMAGE_DATA_URL_LENGTH = Number.parseInt(process.env.AI_CHAT_MAX_IMAGE_DATA_URL_LENGTH, 10) || 1_600_000;
const moliPetWindows = new Map();
const moliPetInFlightUsers = new Set();
const MOLI_PET_WINDOW_MS = 24 * 60 * 60 * 1000;
const MOLI_PET_MAX_PER_WINDOW = Number.parseInt(process.env.MOLI_PET_DAILY_LIMIT, 10) || 20;
const MOLI_PET_MIN_INTERVAL_MS = Number.parseInt(process.env.MOLI_PET_MIN_INTERVAL_MS, 10) || 3000;
const MOLI_PET_BURST_WINDOW_MS = 60 * 1000;
const MOLI_PET_MAX_PER_BURST = Number.parseInt(process.env.MOLI_PET_BURST_LIMIT, 10) || 6;
const MOLI_PET_REPEAT_WINDOW_MS = Number.parseInt(process.env.MOLI_PET_REPEAT_WINDOW_MS, 10) || 45 * 1000;
const MOLI_PET_MAX_MESSAGE_LENGTH = Number.parseInt(process.env.MOLI_PET_MAX_MESSAGE_LENGTH, 10) || 600;
const INSIGHT_TYPES = {
  fullAnalysis: 'full_analysis',
  examAnalysis: 'exam_analysis',
  wrongAnswerExplanations: 'wrong_answer_explanations',
};

async function getUserAIRouting(user) {
  const settings = await getSettings([
    'premium_ai_provider',
    'premium_ai_deepseek_model',
    'public_ai_9router_model',
    'public_ai_free_9router_model',
    'public_ai_fallback_provider',
  ]).catch(() => DEFAULT_SETTINGS);

  if (canUseAIFeatures(user)) {
    const provider = [PROVIDERS.DEEPSEEK, PROVIDERS.NINE_ROUTER].includes(settings.premium_ai_provider)
      ? settings.premium_ai_provider
      : PROVIDERS.NINE_ROUTER;
    const configuredFallback = [PROVIDERS.DEEPSEEK, PROVIDERS.NINE_ROUTER].includes(settings.public_ai_fallback_provider)
      ? settings.public_ai_fallback_provider
      : PROVIDERS.DEEPSEEK;
    const fallbackProvider = configuredFallback === provider
      ? (provider === PROVIDERS.NINE_ROUTER ? PROVIDERS.DEEPSEEK : PROVIDERS.NINE_ROUTER)
      : configuredFallback;
    const models = {
      deepseek: settings.premium_ai_deepseek_model || 'deepseek-v4-pro',
      '9router': settings.public_ai_9router_model || MODELS.PREMIUM,
    };
    return {
      aiTier: 'premium',
      aiProvider: provider,
      aiModel: models[provider],
      aiFallbackProvider: fallbackProvider,
      aiFallbackModel: models[fallbackProvider],
    };
  }

  return {
    aiTier: 'free',
    aiProvider: '9router',
    aiModel: process.env.PUBLIC_AI_FREE_9ROUTER_MODEL || settings.public_ai_free_9router_model || MODELS.FREE,
    aiFallbackProvider: 'deepseek',
    aiFallbackModel: settings.premium_ai_deepseek_model || 'deepseek-v4-pro',
  };
}

function normalizeAiImageDataUrl(value) {
  if (!value) return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false, message: 'Ảnh không hợp lệ.' };
  const dataUrl = value.trim();
  if (Buffer.byteLength(dataUrl, 'utf8') > AI_CHAT_MAX_IMAGE_DATA_URL_LENGTH) {
    return { ok: false, message: 'Ảnh quá lớn. Hãy cắt nhỏ hoặc nén ảnh rồi gửi lại.' };
  }
  if (!/^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(dataUrl)) {
    return { ok: false, message: 'Chỉ chấp nhận ảnh PNG, JPG hoặc WEBP.' };
  }
  return { ok: true, value: dataUrl.replace(/\s+/g, '') };
}

// ─── In-flight deduplication ────────────────────────────────────────────────────
const inFlightRequests = new Map();

// ─── Shared helpers ───────────────────────────────────────────────────────────────
async function getStaleCache(userId, insightType = INSIGHT_TYPES.fullAnalysis, attemptId = null) {
  const params = [userId, insightType];
  const attemptClause = attemptId ? 'AND attempt_id = $3' : '';
  if (attemptId) params.push(String(attemptId));
  const r = await db.query(
    `SELECT data, created_at FROM ai_insights
     WHERE user_id = $1 AND insight_type = $2
     ${attemptClause}
     ORDER BY created_at DESC LIMIT 1`,
    params,
  );
  return r.rows[0] || null;
}

async function handleRateLimit(res, userId, retryAfter, message, insightType = INSIGHT_TYPES.fullAnalysis, attemptId = null) {
  const stale = await getStaleCache(userId, insightType, attemptId);
  if (stale) {
    const age = Math.floor((Date.now() - new Date(stale.created_at)) / 60000);
    return res.json({
      success: true, cached: true, cacheSource: 'stale',
      cacheAge: age, rateLimited: true, retryAfter,
      message, data: aiService.sanitizePublicAIValue(stale.data),
    });
  }
  return res.json({ success: false, rateLimited: true, retryAfter, message });
}

function buildExamAttemptPayload(attempt, duration) {
  return {
    id: attempt.id,
    examTitle: attempt.exam_title,
    subjectName: attempt.subject_name,
    totalScore: attempt.total_score,
    scorePercentage: Number(attempt.score_percentage) || 0,
    totalQuestions: attempt.total_questions,
    correctCount: attempt.total_correct,
    duration,
    submittedAt: attempt.submit_time,
  };
}

async function getPreviousAttemptSummary(userId, attemptId, attempt) {
  try {
    const prevResult = await db.query(
      `SELECT ea.id, ea.total_score, ea.total_correct, ea.total_incorrect,
              COALESCE(ea.score_percentage, ea.total_score / NULLIF(COALESCE(ea.total_possible_score, e.total_points), 0) * 100, 0) AS score_percentage,
              ea.submit_time, e.title as exam_title, e.total_questions
       FROM exam_attempts ea
       JOIN exams e ON ea.exam_id = e.id AND e.is_hidden IS NOT TRUE
       WHERE ea.user_id = $1 AND ea.id != $2 AND ea.status = 'completed'
       ORDER BY ea.submit_time DESC LIMIT 1`,
      [userId, attemptId],
    );

    if (!prevResult.rows[0]) return null;

    const p = prevResult.rows[0];
    const prevPct = Math.round(Number(p.score_percentage) || 0);
    const currPct = Math.round(Number(attempt.score_percentage) || 0);

    return {
      examTitle: p.exam_title,
      date: p.submit_time,
      score: prevPct,
      correct: p.total_correct,
      total: p.total_questions,
      delta: currPct - prevPct,
    };
  } catch {
    return null;
  }
}

function tryStartAIChat(userId) {
  if (chatInFlightUsers.has(userId)) return false;
  chatInFlightUsers.add(userId);
  return true;
}

function finishAIChat(userId) {
  chatInFlightUsers.delete(userId);
}

function checkAIChatSpam(userId) {
  const now = Date.now();
  const current = chatWindows.get(userId) || { windowStart: now, count: 0, lastAt: 0 };
  const state = now - current.windowStart >= AI_CHAT_WINDOW_MS
    ? { windowStart: now, count: 0, lastAt: current.lastAt || 0 }
    : current;

  const nextAllowedAt = state.lastAt + AI_CHAT_MIN_INTERVAL_MS;
  if (state.lastAt && now < nextAllowedAt) {
    chatWindows.set(userId, state);
    return {
      allowed: false,
      retryAfter: Math.ceil((nextAllowedAt - now) / 1000),
      message: 'Bạn hỏi hơi nhanh. Đợi vài giây rồi gửi tiếp nhé.',
    };
  }

  if (state.count >= AI_CHAT_MAX_PER_WINDOW) {
    chatWindows.set(userId, state);
    return {
      allowed: false,
      retryAfter: Math.ceil((state.windowStart + AI_CHAT_WINDOW_MS - now) / 1000),
      message: `Bạn đã hỏi AI ${AI_CHAT_MAX_PER_WINDOW} lần trong 1 phút. Đợi một chút rồi hỏi tiếp nhé.`,
    };
  }

  state.count += 1;
  state.lastAt = now;
  chatWindows.set(userId, state);
  return { allowed: true };
}

function tryStartMoliPet(userId) {
  if (moliPetInFlightUsers.has(userId)) return false;
  moliPetInFlightUsers.add(userId);
  return true;
}

function finishMoliPet(userId) {
  moliPetInFlightUsers.delete(userId);
}

function normalizeMoliPetFingerprint(message) {
  return String(message || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function checkMoliPetLimit(userId, message) {
  const now = Date.now();
  const fingerprint = normalizeMoliPetFingerprint(message);
  const current = moliPetWindows.get(userId) || {
    windowStart: now,
    count: 0,
    lastAt: 0,
    burstStart: now,
    burstCount: 0,
    lastFingerprint: '',
    lastFingerprintAt: 0,
  };
  const state = now - current.windowStart >= MOLI_PET_WINDOW_MS
    ? {
        ...current,
        windowStart: now,
        count: 0,
        burstStart: now,
        burstCount: 0,
      }
    : {
        ...current,
        burstStart: now - (current.burstStart || now) >= MOLI_PET_BURST_WINDOW_MS ? now : (current.burstStart || now),
        burstCount: now - (current.burstStart || now) >= MOLI_PET_BURST_WINDOW_MS ? 0 : (current.burstCount || 0),
      };

  const nextAllowedAt = state.lastAt + MOLI_PET_MIN_INTERVAL_MS;
  if (state.lastAt && now < nextAllowedAt) {
    moliPetWindows.set(userId, state);
    return {
      allowed: false,
      retryAfter: Math.ceil((nextAllowedAt - now) / 1000),
      message: 'Moly nghe kịp nhưng nói chưa kịp. Đợi vài giây rồi nhắn tiếp nhé.',
    };
  }

  const repeated = fingerprint
    && fingerprint === state.lastFingerprint
    && state.lastFingerprintAt
    && now - state.lastFingerprintAt < MOLI_PET_REPEAT_WINDOW_MS;
  if (repeated) {
    moliPetWindows.set(userId, state);
    return {
      allowed: false,
      retryAfter: Math.ceil((state.lastFingerprintAt + MOLI_PET_REPEAT_WINDOW_MS - now) / 1000),
      message: 'Tin này vừa gửi rồi. Đợi một chút hoặc hỏi ý khác nhé.',
    };
  }

  if (state.burstCount >= MOLI_PET_MAX_PER_BURST) {
    moliPetWindows.set(userId, state);
    return {
      allowed: false,
      retryAfter: Math.ceil((state.burstStart + MOLI_PET_BURST_WINDOW_MS - now) / 1000),
      message: `Bạn đang nhắn hơi nhanh. Moly chỉ nhận ${MOLI_PET_MAX_PER_BURST} tin/phút để tránh spam.`,
    };
  }

  if (state.count >= MOLI_PET_MAX_PER_WINDOW) {
    moliPetWindows.set(userId, state);
    return {
      allowed: false,
      retryAfter: Math.ceil((state.windowStart + MOLI_PET_WINDOW_MS - now) / 1000),
      message: `Hôm nay Moly đã chat đủ ${MOLI_PET_MAX_PER_WINDOW} tin rồi. Mai mình nói tiếp nhé.`,
    };
  }

  state.count += 1;
  state.burstCount += 1;
  state.lastAt = now;
  state.lastFingerprint = fingerprint;
  state.lastFingerprintAt = now;
  moliPetWindows.set(userId, state);
  return {
    allowed: true,
    remaining: Math.max(0, MOLI_PET_MAX_PER_WINDOW - state.count),
    limit: MOLI_PET_MAX_PER_WINDOW,
  };
}

function normalizeMoliPetHistory(history) {
  if (!Array.isArray(history)) return [];
  return history.slice(-6).map((item) => ({
    role: item?.role === 'assistant' ? 'assistant' : 'user',
    content: String(item?.content || '').trim().slice(0, 500),
  })).filter((item) => item.content);
}

async function getAttemptAIContext(userId, attemptId) {
  const attemptResult = await db.query(
    `SELECT e.title as exam_title, s.name as subject_name,
            ea.total_score, ea.total_correct, ea.total_incorrect,
            COALESCE(ea.score_percentage, ea.total_score / NULLIF(COALESCE(ea.total_possible_score, e.total_points), 0) * 100, 0) AS score_percentage,
            e.total_questions
     FROM exam_attempts ea
     JOIN exams e ON ea.exam_id = e.id AND e.is_hidden IS NOT TRUE
     LEFT JOIN subjects s ON e.subject_id = s.id
     WHERE ea.id = $1 AND ea.user_id = $2 AND ${reviewAllowedSql}`,
    [attemptId, userId],
  );

  if (!attemptResult.rows[0]) return {};

  const a = attemptResult.rows[0];
  const questionsResult = await db.query(
    `SELECT
        q.question_number,
        q.question_text,
        q.question_text_cn,
        q.question_text_en,
        q.question_type,
        COALESCE(q.passage_text, parent.passage_text) AS passage_text,
        COALESCE(options.answer_options, '[]'::jsonb) AS answer_options,
        ua.selected_answer_key,
        ua.is_correct,
        ca.answer_key AS correct_answer_key,
        COALESCE(ca.answer_text_cn, ca.answer_text) AS correct_answer_text,
        COALESCE(sa.answer_text_cn, sa.answer_text) AS selected_answer_text,
        CASE
          WHEN ua.id IS NULL OR ua.selected_answer_key IS NULL THEN 'unanswered'
          WHEN ua.is_correct = true THEN 'correct'
          ELSE 'incorrect'
        END AS status
     FROM exam_attempts ea
     JOIN exams visible_exam ON visible_exam.id = ea.exam_id AND visible_exam.is_hidden IS NOT TRUE
       JOIN questions q ON q.exam_id = ea.exam_id
     LEFT JOIN questions parent ON parent.id = q.passage_group_id
     LEFT JOIN user_answers ua ON ua.attempt_id = ea.id AND ua.question_id = q.id
     LEFT JOIN LATERAL (
       SELECT jsonb_agg(
         jsonb_build_object(
           'answer_key', a.answer_key,
           'answer_text', a.answer_text,
           'answer_text_cn', a.answer_text_cn,
           'answer_text_en', a.answer_text_en
         ) ORDER BY a.answer_key
       ) AS answer_options
       FROM answers a
       WHERE a.question_id = q.id
     ) options ON true
     LEFT JOIN LATERAL (
       SELECT answer_key, answer_text, answer_text_cn
       FROM answers
       WHERE question_id = q.id AND is_correct = true
       ORDER BY answer_key
       LIMIT 1
     ) ca ON true
     LEFT JOIN answers sa ON sa.question_id = q.id AND sa.answer_key = ua.selected_answer_key
     WHERE ea.id = $1 AND ea.user_id = $2
       AND q.question_type NOT IN ('reading_passage', 'fill_blank_pool')
     ORDER BY q.question_number
     LIMIT 80`,
    [attemptId, userId],
  );

  const questions = questionsResult.rows.map((q) => ({
    question_number: q.question_number,
    question_text: q.question_text || q.question_text_cn || q.question_text_en || '',
    question_text_cn: q.question_text_cn,
    question_text_en: q.question_text_en,
    question_type: q.question_type,
    passage_text: q.passage_text,
    answer_options: Array.isArray(q.answer_options) ? q.answer_options : [],
    selected_answer_key: q.selected_answer_key,
    selected_answer_text: q.selected_answer_text,
    correct_answer_key: q.correct_answer_key,
    correct_answer_text: q.correct_answer_text,
    is_correct: q.status === 'correct',
    status: q.status,
  }));

  return {
    examTitle: a.exam_title,
    subjectName: a.subject_name,
    userScore: Math.round(Number(a.score_percentage) || 0),
    questions,
    questionStats: {
      correct: questions.filter((q) => q.status === 'correct').length,
      incorrect: questions.filter((q) => q.status === 'incorrect').length,
      unanswered: questions.filter((q) => q.status === 'unanswered').length,
    },
  };
}

// ─── FEATURE 1: Phân tích kết quả bài thi ───────────────────────────────────────
/**
 * POST /api/ai/exam-result
 * Phân tích kết quả 1 bài thi cụ thể (hiển thị ngay sau khi nộp bài)
 */
async function analyzeExamResult(req, res) {
  try {
    const userId = req.user.id;
    const { attemptId } = req.params;
    const isVip = canUseAIFeatures(req.user);

    if (!attemptId) {
      return res.status(400).json({ success: false, message: 'Thiếu attemptId' });
    }

    // Lấy chi tiết bài thi
    const attemptResult = await db.query(
      `SELECT
         ea.id, ea.total_score, ea.total_correct, ea.total_incorrect,
         COALESCE(ea.score_percentage, ea.total_score / NULLIF(COALESCE(ea.total_possible_score, e.total_points), 0) * 100, 0) AS score_percentage,
         ea.start_time, ea.submit_time,
         e.id as exam_id, e.title as exam_title, e.title_cn,
         e.subject_id, e.total_questions, e.duration,
         (e.start_time IS NOT NULL AND (e.end_time IS NULL OR e.end_time > CURRENT_TIMESTAMP)) AS review_locked,
         (e.start_time IS NOT NULL AND EXISTS (
           SELECT 1
           FROM admin_exam_source_files sf
           WHERE sf.exam_id = e.id
             AND sf.is_exam_paper = TRUE
             AND sf.file_type = 'pdf'
             AND sf.file_data IS NOT NULL
         )) AS is_room_exam,
         s.name as subject_name, s.name_cn
       FROM exam_attempts ea
       JOIN exams e ON ea.exam_id = e.id AND e.is_hidden IS NOT TRUE
       LEFT JOIN subjects s ON e.subject_id = s.id
       WHERE ea.id = $1 AND ea.user_id = $2
         AND ea.status = 'completed' AND NOT ${restrictedReviewSql}`,
      [attemptId, userId],
    );

    if (!attemptResult.rows[0]) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy bài thi' });
    }

    const attempt = attemptResult.rows[0];
    if (attempt.review_locked) {
      return res.status(423).json({
        success: false,
        message: 'Chi tiet bai thi chi mo sau khi ky thi ket thuc.',
        code: 'EXAM_REVIEW_LOCKED',
      });
    }
    if (attempt.is_room_exam) {
      return res.status(403).json({
        success: false,
        message: 'Phan tich AI da duoc tat cho ky thi PDF phong thi.',
        code: 'ROOM_EXAM_AI_DISABLED',
      });
    }
    // Package access must be checked before cached data is read. Otherwise a
    // free or expired account could still receive an older AI analysis.
    if (!isVip) {
      return res.status(403).json({
        success: false,
        message: 'Cần nâng cấp Premium/VIP để sử dụng phân tích bài thi bằng AI.',
        code: 'PREMIUM_REQUIRED',
      });
    }

    const duration = attempt.submit_time && attempt.start_time
      ? Math.round((new Date(attempt.submit_time) - new Date(attempt.start_time)) / 60000)
      : null;
    const attemptPayload = buildExamAttemptPayload(attempt, duration);

    // Check cache trước khi lấy chi tiết câu hỏi/options để mở trang kết quả nhanh hơn.
    const cacheResult = await db.query(
      `SELECT data, created_at FROM ai_insights
       WHERE user_id = $1 AND insight_type IN ($3, 'full_analysis')
       AND attempt_id = $2
       ORDER BY CASE WHEN insight_type = $3 THEN 0 ELSE 1 END, created_at DESC LIMIT 1`,
      [userId, String(attemptId), INSIGHT_TYPES.examAnalysis],
    );
    if (cacheResult.rows[0]) {
      const age = Math.floor((Date.now() - new Date(cacheResult.rows[0].created_at)) / 60000);
      const previousAttempt = await getPreviousAttemptSummary(userId, attemptId, attempt);
      return res.json({
        success: true,
        cached: true,
        cacheAge: age,
        attempt: attemptPayload,
        previousAttempt,
        aiAnalysis: aiService.sanitizePublicAIValue(cacheResult.rows[0].data),
      });
    }

    // Nếu AI đang bận thì trả sớm, không tải chi tiết toàn bộ câu hỏi.
    if (aiService.isRateLimited()) {
      const retryAfter = aiService.getRateLimitRemaining();
      const previousAttempt = await getPreviousAttemptSummary(userId, attemptId, attempt);
      const stale = await getStaleCache(userId, INSIGHT_TYPES.examAnalysis, attemptId);
      if (stale) {
        const age = Math.floor((Date.now() - new Date(stale.created_at)) / 60000);
        return res.json({
          success: true,
          cached: true,
          cacheSource: 'stale',
          cacheAge: age,
          rateLimited: true,
          retryAfter,
          attempt: attemptPayload,
          previousAttempt,
          aiAnalysis: aiService.sanitizePublicAIValue(stale.data),
          message: 'AI đang bận, đang hiển thị phân tích đã lưu.',
        });
      }
      return res.json({
        success: true, rateLimited: true, retryAfter,
        attempt: attemptPayload,
        previousAttempt,
        aiAnalysis: {
          score: Math.round(Number(attempt.score_percentage) || 0),
        },
        message: 'AI đang bận, hiển thị kết quả cơ bản.',
      });
    }

    // Lấy câu hỏi chi tiết (ALL questions in exam, with user answer if exists)
    let questions = [];
    try {
      const questionsResult = await db.query(
        `SELECT
           q.id, q.question_number, q.question_text, q.question_text_cn,
           q.question_type, q.difficulty,
           q.points, q.explanation, q.explanation_cn,
           q.passage_text,
           ua.selected_answer_key,
           ua.is_correct as user_is_correct
         FROM questions q
         LEFT JOIN user_answers ua ON ua.question_id = q.id AND ua.attempt_id = $1
         WHERE q.exam_id = $2
           AND q.question_type NOT IN ('reading_passage', 'fill_blank_pool')
         ORDER BY q.question_number`,
        [attemptId, attempt.exam_id],
      );
      // Lấy tất cả options cho exam này trong 1 query
      const answersResult = await db.query(
        `SELECT a.id, a.question_id, a.answer_key, a.answer_text, a.answer_text_cn, a.is_correct
         FROM answers a
         WHERE a.question_id IN (
           SELECT q2.id FROM questions q2 WHERE q2.exam_id = $1
         )
         ORDER BY a.question_id, a.answer_key`,
        [attempt.exam_id],
      );
      // Group answers by question_id
      const answersByQ = {};
      for (const a of answersResult.rows) {
        if (!answersByQ[a.question_id]) answersByQ[a.question_id] = [];
        answersByQ[a.question_id].push({
          key: a.answer_key,
          text: a.answer_text || '',
          text_cn: a.answer_text_cn && a.answer_text_cn !== a.answer_text ? a.answer_text_cn : null,
          is_correct: a.is_correct,
        });
      }
      questions = questionsResult.rows.map(q => {
        const opts = answersByQ[q.id] || [];
        const userKey = q.selected_answer_key;
        const correctOpt = opts.find(o => o.is_correct);
        return {
          question_number: q.question_number,
          question_text: q.question_text,
          question_text_cn: q.question_text_cn,
          question_type: q.question_type,
          difficulty: q.difficulty,
          points: q.points,
          passage_text: q.passage_text,
          selected_answer_key: userKey,
          correct_answer_key: correctOpt?.key || '',
          correct_answer_text: correctOpt ? `${correctOpt.key}. ${correctOpt.text}` : '',
          is_correct: q.user_is_correct || false,
          options: opts,
        };
      });
    } catch (e) {
      console.error('Error fetching questions for AI:', e);
    }

    const previousAttempt = await getPreviousAttemptSummary(userId, attemptId, attempt);
    const attemptData = {
      attemptId: attempt.id,
      examTitle: attempt.exam_title,
      subjectName: attempt.subject_name,
      totalScore: parseFloat(attempt.total_score) || 0,
      scorePercentage: Number(attempt.score_percentage) || 0,
      totalQuestions: attempt.total_questions,
      correctCount: attempt.total_correct,
      duration,
      questions,
      previousAttempt,
    };

    const inflightKey = `${INSIGHT_TYPES.examAnalysis}:${userId}:${attemptId}`;
    const aiRouting = await getUserAIRouting(req.user);
    let aiAnalysis;
    let fromInflight = false;
    if (inFlightRequests.has(inflightKey)) {
      fromInflight = true;
      aiAnalysis = await inFlightRequests.get(inflightKey);
    } else {
      const analysisPromise = aiService.analyzeExamResult(attemptData, aiRouting)
        .finally(() => inFlightRequests.delete(inflightKey));
      inFlightRequests.set(inflightKey, analysisPromise);
      aiAnalysis = await analysisPromise;
    }
    aiAnalysis = aiService.sanitizePublicAIValue(aiAnalysis);

    // Lưu vào DB cache để lần sau không phải gọi AI lại
    try {
      if (!fromInflight) {
        await db.query(
          `INSERT INTO ai_insights (user_id, insight_type, data, attempt_id)
           VALUES ($1, $2, $3, $4)`,
          [userId, INSIGHT_TYPES.examAnalysis, JSON.stringify(aiAnalysis), attemptId],
        );
      }
    } catch (e) {
      console.error('Failed to save AI insight:', e);
    }

    res.json({
      success: true,
      cached: false,
      attempt: attemptPayload,
      previousAttempt,
      aiAnalysis,
    });
  } catch (error) {
    console.error('analyzeExamResult error:', error);
    if (error.status) {
      return res.status(error.status).json({
        success: false,
        message: aiService.getPublicAIErrorMessage(error, 'Lỗi phân tích bài thi'),
        code: error.code,
      });
    }
    res.status(500).json({ success: false, message: 'Lỗi phân tích bài thi' });
  }
}

// ─── FEATURE 2: Giải thích câu sai ─────────────────────────────────────────────
/**
 * GET /api/ai/exam/:attemptId/explanations
 * Giải thích chi tiết từng câu sai
 */
async function explainWrongAnswers(req, res) {
  try {
    const userId = req.user.id;
    const { attemptId } = req.params;

    if (!canUseAIFeatures(req.user)) {
      return res.status(403).json({ success: false, message: 'Cần nâng cấp Premium hoặc VIP để sử dụng tính năng này.', code: 'PREMIUM_REQUIRED' });
    }

    const attemptResult = await db.query(
      `SELECT ea.id, e.title as exam_title, e.subject_id
       FROM exam_attempts ea
       JOIN exams e ON ea.exam_id = e.id AND e.is_hidden IS NOT TRUE
       WHERE ea.id = $1 AND ea.user_id = $2 AND ${reviewAllowedSql}`,
      [attemptId, userId],
    );
    if (!attemptResult.rows[0]) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy bài thi' });
    }

    // Lấy tất cả câu hỏi + đáp án + câu trả lời user
    const questionsResult = await db.query(
      `SELECT
         q.id, q.question_number,
         q.question_text, q.question_text_cn,
         q.question_type, q.difficulty,
         q.explanation, q.explanation_cn,
         q.points,
         ua.selected_answer_key,
         ua.is_correct,
         ca.answer_key as correct_answer_key,
         ca.answer_text as correct_answer_text
       FROM user_answers ua
       JOIN questions q ON ua.question_id = q.id
       LEFT JOIN answers ca ON ca.question_id = q.id AND ca.is_correct = true
       WHERE ua.attempt_id = $1
       ORDER BY q.question_number`,
      [attemptId],
    );

    // Lấy toàn bộ options trong 1 query duy nhất (tránh N+1 cạn pool)
    const questionIds = questionsResult.rows.map(q => q.id);
    const answersByQ = {};
    if (questionIds.length > 0) {
      const answersResult = await db.query(
        `SELECT question_id, answer_key, answer_text, answer_text_cn, is_correct
         FROM answers
         WHERE question_id = ANY($1::int[])
         ORDER BY question_id, answer_key`,
        [questionIds],
      ).catch(() => ({ rows: [] }));

      for (const a of answersResult.rows) {
        if (!answersByQ[a.question_id]) answersByQ[a.question_id] = [];
        answersByQ[a.question_id].push({
          key: a.answer_key,
          text: a.answer_text,
          text_cn: a.answer_text_cn,
          is_correct: a.is_correct,
        });
      }
    }

    const questions = questionsResult.rows.map(q => ({
      ...q,
      options: answersByQ[q.id] || [],
    }));

    const wrongCount = questions.filter(q => !q.is_correct && q.selected_answer_key).length;

    const cached = await getStaleCache(userId, INSIGHT_TYPES.wrongAnswerExplanations, attemptId);
    if (cached) {
      const age = Math.floor((Date.now() - new Date(cached.created_at)) / 60000);
      return res.json({
        success: true,
        cached: true,
        cacheAge: age,
        wrongCount,
        questions,
        explanations: aiService.sanitizePublicAIValue(cached.data),
      });
    }

    if (aiService.isRateLimited()) {
      return res.json({
        success: true, rateLimited: true,
        retryAfter: aiService.getRateLimitRemaining(),
        data: { explanations: [], wrongCount },
        message: 'AI đang bận, hiển thị kết quả cơ bản.',
      });
    }

    const aiRouting = await getUserAIRouting(req.user);
    const explanations = aiService.sanitizePublicAIValue(await aiService.explainWrongAnswers(questions, aiRouting));

    try {
      await db.query(
        `INSERT INTO ai_insights (user_id, insight_type, data, attempt_id)
         VALUES ($1, $2, $3, $4)`,
        [userId, INSIGHT_TYPES.wrongAnswerExplanations, JSON.stringify(explanations), attemptId],
      );
    } catch (e) {
      console.error('Failed to save AI explanations:', e);
    }

    res.json({
      success: true,
      wrongCount,
      questions,
      explanations,
    });
  } catch (error) {
    console.error('explainWrongAnswers error:', error);
    res.status(500).json({ success: false, message: 'Lỗi giải thích câu sai' });
  }
}

// ─── FEATURE 3: Phân tích theo chủ đề ───────────────────────────────────────────
/**
 * POST /api/ai/topics
 * Phân tích điểm mạnh/yếu theo môn từ nhiều bài thi
 */
async function analyzeTopics(req, res) {
  try {
    const userId = req.user.id;

    if (!canUseAIFeatures(req.user)) {
      return res.status(403).json({ success: false, message: 'Cần nâng cấp Premium hoặc VIP để sử dụng tính năng này.', code: 'PREMIUM_REQUIRED' });
    }

    const attempts = await db.query(
      `SELECT ea.id, ea.total_score, ea.total_correct, ea.total_incorrect,
              COALESCE(ea.score_percentage, ea.total_score / NULLIF(COALESCE(ea.total_possible_score, e.total_points), 0) * 100, 0) AS score_percentage,
              ea.submit_time, e.title as exam_title, e.total_questions,
              s.name as subject_name, s.name_cn
       FROM exam_attempts ea
       JOIN exams e ON ea.exam_id = e.id AND e.is_hidden IS NOT TRUE
       LEFT JOIN subjects s ON e.subject_id = s.id
       WHERE ea.user_id = $1 AND ea.status = 'completed'
       ORDER BY ea.submit_time DESC
       LIMIT 50`,
      [userId],
    );

    if (attempts.rows.length === 0) {
      return res.json({ success: true, hasEnoughData: false, message: 'Chưa có bài thi nào.' });
    }

    if (aiService.isRateLimited()) {
      return handleRateLimit(res, userId, aiService.getRateLimitRemaining(), 'AI đang bận.');
    }

    const result = await aiService.analyzeTopics(attempts.rows, await getUserAIRouting(req.user));
    res.json({ success: true, ...result });
  } catch (error) {
    console.error('analyzeTopics error:', error);
    res.status(500).json({ success: false, message: 'Lỗi phân tích chủ đề' });
  }
}

// ─── FEATURE 4: Gợi ý luyện tập ──────────────────────────────────────────────────
/**
 * POST /api/ai/practice
 * Gợi ý bài học và dạng bài cần luyện
 */
async function getPracticeRecommendations(req, res) {
  try {
    const userId = req.user.id;

    if (!canUseAIFeatures(req.user)) {
      return res.status(403).json({ success: false, message: 'Cần nâng cấp Premium hoặc VIP để sử dụng tính năng này.', code: 'PREMIUM_REQUIRED' });
    }

    const { weaknesses, examId } = req.body;

    // Lấy danh sách đề thi để gợi ý
    const exams = await db.query(
      `SELECT e.id, e.title, e.title_cn, e.difficulty_level, e.total_questions,
              e.duration, s.name as subject_name, e.status
       FROM exams e
       LEFT JOIN subjects s ON e.subject_id = s.id
       WHERE e.status = 'published' AND e.is_hidden IS NOT TRUE
       ORDER BY e.created_at DESC
       LIMIT 30`,
    );

    if (aiService.isRateLimited()) {
      return res.json({
        success: true, rateLimited: true,
        retryAfter: aiService.getRateLimitRemaining(),
        data: { recommendations: [], studyPlan: '' },
      });
    }

    const result = await aiService.getPracticeRecommendations(
      weaknesses || [],
      exams.rows,
      await getUserAIRouting(req.user),
    );

    res.json({ success: true, ...result });
  } catch (error) {
    console.error('getPracticeRecommendations error:', error);
    res.status(500).json({ success: false, message: 'Lỗi gợi ý luyện tập' });
  }
}

// ─── FEATURE 5: Chatbot hỏi đáp ────────────────────────────────────────────────
/**
 * POST /api/ai/ask
 * Chatbot AI trả lời câu hỏi của user về bài thi
 */
async function askAI(req, res) {
  let chatLockUserId = null;
  try {
    const userId = req.user.id;

    const { question, attemptId, conversationHistory, imageDataUrl, cacheContext } = req.body;
    const imageCheck = normalizeAiImageDataUrl(imageDataUrl);
    if (!imageCheck.ok) {
      return res.status(400).json({ success: false, message: imageCheck.message, answer: imageCheck.message });
    }

    if (!question || question.trim().length < 3) {
      return res.status(400).json({ success: false, message: 'Câu hỏi quá ngắn' });
    }

    if (question.trim().length > AI_CHAT_MAX_QUESTION_LENGTH) {
      return res.status(400).json({ success: false, message: `Câu hỏi quá dài. Tối đa ${AI_CHAT_MAX_QUESTION_LENGTH} ký tự.` });
    }

    let context = {};
    if (attemptId) {
      context = await getAttemptAIContext(userId, attemptId);
    }
    const aiRouting = await getUserAIRouting(req.user);
    Object.assign(context, aiRouting, { userId });
    context.conversationHistory = conversationHistory;
    context.imageDataUrl = imageCheck.value;
    const tieredCacheContext = cacheContext && typeof cacheContext === 'object'
      ? { ...cacheContext, aiTier: aiRouting.aiTier }
      : cacheContext;

    const useAskCache = aiAskCacheService.shouldUseAskCache({
      imageDataUrl: imageCheck.value,
      conversationHistory,
    });
    if (useAskCache) {
      try {
        const cached = await aiAskCacheService.getCachedAskAnswer({
          question,
          context,
          cacheContext: tieredCacheContext,
        });
        if (cached) {
          const cachedAnswer = String(cached.answer || '').trim();
          const isPrivacyQuestion = aiService.isAIPrivacyQuestion(question);
          const isBadForStudyQuestion = !isPrivacyQuestion && (
            !cachedAnswer ||
            cachedAnswer === aiService.PUBLIC_AI_UNAVAILABLE_MESSAGE ||
            cachedAnswer === aiService.PUBLIC_AI_BUSY_MESSAGE ||
            aiService.hasPrivateAIOutputDetails(cachedAnswer) ||
            aiService.isPublicAIIdentityResponse(cachedAnswer)
          );
          // Do not keep serving a legacy cache entry that was replaced by the
          // privacy notice. The next request regenerates the answer and
          // overwrites the same cache key with the corrected response.
          if (!isBadForStudyQuestion) {
            const age = Math.floor((Date.now() - new Date(cached.createdAt)) / 60000);
            const answer = aiService.prependFocusedQuestionRestatement(
              aiService.sanitizeAIAnswerForQuestion(cachedAnswer, question),
              question,
              context,
            );
            return res.json({
              success: true,
              cached: true,
              cacheSource: 'db',
              cacheAge: age,
              answer,
              timestamp: new Date().toISOString(),
              error: false,
            });
          }
        }
      } catch (error) {
        console.error('AI ask cache lookup failed:', error.message);
      }
    }

    if (!tryStartAIChat(userId)) {
      return res.status(429).json({
        success: false,
        rateLimited: true,
        retryAfter: 3,
        answer: 'AI đang trả lời câu trước của bạn. Đợi trả lời xong rồi hỏi tiếp nhé.',
      });
    }
    chatLockUserId = userId;

    const chatLimit = checkAIChatSpam(userId);
    if (!chatLimit.allowed) {
      return res.status(429).json({
        success: false,
        rateLimited: true,
        retryAfter: chatLimit.retryAfter,
        answer: chatLimit.message,
      });
    }

    if (aiService.isRateLimited()) {
      return res.json({
        success: false, rateLimited: true,
        retryAfter: aiService.getRateLimitRemaining(),
        answer: 'Xin lỗi, AI đang bận lúc này. Bạn hãy thử lại sau nhé! 🤖',
      });
    }

    const result = await aiService.askAI(question, context);
    if (useAskCache && !result.error) {
      await aiAskCacheService.saveAskAnswer({
        question,
        context,
        cacheContext: tieredCacheContext,
        answer: result.answer,
        userId,
        attemptId,
      }).catch((error) => console.error('Failed to save AI ask cache:', error.message));
    }

    const failed = Boolean(result.error);
    res.status(failed ? 503 : 200).json({
      success: !failed,
      cached: false,
      answer: result.answer,
      message: failed ? result.answer : undefined,
      timestamp: result.timestamp,
      error: failed,
    });
  } catch (error) {
    console.error('askAI error:', error);
    if (error.message === 'RATE_LIMITED') {
      return res.status(429).json({
        success: false,
        rateLimited: true,
        retryAfter: error.retryAfter || aiService.getRateLimitRemaining(),
        answer: 'AI đang bận lúc này. Bạn hãy thử lại sau nhé.',
      });
    }
    res.status(500).json({ success: false, message: 'Lỗi chatbot AI' });
  } finally {
    if (chatLockUserId) finishAIChat(chatLockUserId);
  }
}

// ─── FEATURE 6: Phân tích tiến bộ ───────────────────────────────────────────────
/**
 * GET /api/ai/progress
 * So sánh kết quả giữa các lần thi
 */
async function askMoliPet(req, res) {
  let petLockUserId = null;
  try {
    const userId = req.user.id;
    const { message, imageDataUrl, page, pageType, subject, routeHint, localTime, petName, mood, conversationHistory } = req.body || {};
    const imageCheck = normalizeAiImageDataUrl(imageDataUrl);
    if (!imageCheck.ok) {
      return res.status(400).json({ success: false, message: imageCheck.message, answer: imageCheck.message });
    }
    const trimmedMessage = String(message || '').trim();

    if (trimmedMessage.length < 2) {
      return res.status(400).json({ success: false, message: 'Tin nhắn quá ngắn.' });
    }

    if (trimmedMessage.length > MOLI_PET_MAX_MESSAGE_LENGTH) {
      return res.status(400).json({
        success: false,
        message: `Tin nhắn quá dài. Tối đa ${MOLI_PET_MAX_MESSAGE_LENGTH} ký tự.`,
      });
    }

    if (!tryStartMoliPet(userId)) {
      return res.status(429).json({
        success: false,
        rateLimited: true,
        retryAfter: 3,
        answer: 'Moly đang trả lời tin trước. Đợi mình một xíu nhé.',
      });
    }
    petLockUserId = userId;

    const petLimit = checkMoliPetLimit(userId, trimmedMessage);
    if (!petLimit.allowed) {
      return res.status(429).json({
        success: false,
        rateLimited: true,
        retryAfter: petLimit.retryAfter,
        answer: petLimit.message,
      });
    }

    if (aiService.isRateLimited()) {
      return res.status(429).json({
        success: false,
        rateLimited: true,
        retryAfter: aiService.getRateLimitRemaining(),
        answer: 'Moly đang bị kết nối chậm. Thử lại sau một chút nhé.',
      });
    }

    const safePetName = String(petName || 'Moly').trim().slice(0, 24) || 'Moly';
    const safeMood = String(mood || 'friendly').trim().slice(0, 32) || 'friendly';
    const safePage = String(page || '').split(/[?#]/)[0].trim().slice(0, 120);
    const safePageType = String(pageType || '').trim().slice(0, 80);
    const safeSubject = String(subject || '').trim().slice(0, 80);
    const safeRouteHint = String(routeHint || '').trim().slice(0, 240);
    const safeLocalTime = String(localTime || '').trim().slice(0, 80);

    const petContext = {
      petName: safePetName,
      page: safePage,
      pageType: safePageType,
      subject: safeSubject,
      routeHint: safeRouteHint,
      localTime: safeLocalTime,
      mood: safeMood,
      conversationHistory: normalizeMoliPetHistory(conversationHistory),
      imageDataUrl: imageCheck.value,
    };

    const wantsStream = String(req.get('accept') || '').includes('text/event-stream');
    if (wantsStream) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      await aiService.streamMoliPet(trimmedMessage, petContext, (content) => {
        if (res.destroyed || res.writableEnded) {
          const disconnectError = new Error('MOLI_PET_CLIENT_DISCONNECTED');
          disconnectError.code = 'CLIENT_DISCONNECTED';
          throw disconnectError;
        }
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
        res.flush?.();
      });
      if (!res.destroyed && !res.writableEnded) {
        res.write(`data: ${JSON.stringify({ quota: { limit: petLimit.limit, remaining: petLimit.remaining } })}\n\n`);
        res.write('data: [DONE]\n\n');
        res.flush?.();
        res.end();
      }
      return;
    }

    const result = await aiService.askMoliPet(trimmedMessage, petContext);

    return res.json({
      success: true,
      answer: result.answer,
      timestamp: result.timestamp,
      error: result.error || false,
      quota: {
        limit: petLimit.limit,
        remaining: petLimit.remaining,
      },
    });
  } catch (error) {
    console.error('askMoliPet error:', error);
    if (res.headersSent) {
      if (!res.destroyed && !res.writableEnded) {
        res.write(`data: ${JSON.stringify({ error: 'Moly bị ngắt kết nối. Bạn thử lại nhé.' })}\n\n`);
        res.write('data: [DONE]\n\n');
        res.flush?.();
        res.end();
      }
      return;
    }
    if (error.message === 'RATE_LIMITED') {
      return res.status(429).json({
        success: false,
        rateLimited: true,
        retryAfter: error.retryAfter || aiService.getRateLimitRemaining(),
        answer: 'Moly đang bận xíu. Bạn thử lại sau nhé.',
      });
    }
    return res.status(500).json({ success: false, message: 'Lỗi MoliPet chat.' });
  } finally {
    if (petLockUserId) finishMoliPet(petLockUserId);
  }
}

async function getDailyGiftLetter(req, res) {
  try {
    const userId = req.user.id;
    const giftDate = dailyGiftLetterService.getVietnamDateKey();
    const letter = await dailyGiftLetterService.getOrCreateDailyGiftLetter(giftDate);

    if (!letter) {
      return res.status(500).json({
        success: false,
        message: 'Chưa thể tạo thư hôm nay.',
      });
    }

    const openedToday = await dailyGiftLetterService.hasOpened(userId, giftDate);

    return res.json({
      success: true,
      data: {
        letter,
        giftDate,
        openedToday,
      },
    });
  } catch (error) {
    console.error('getDailyGiftLetter error:', error);
    return res.status(500).json({
      success: false,
      message: 'Lỗi tải quà hằng ngày',
    });
  }
}

async function markDailyGiftLetterOpened(req, res) {
  try {
    const userId = req.user.id;
    const giftDate = dailyGiftLetterService.getVietnamDateKey();
    await dailyGiftLetterService.getOrCreateDailyGiftLetter(giftDate);
    await dailyGiftLetterService.markOpened(userId, giftDate);

    return res.json({
      success: true,
      data: {
        giftDate,
        openedToday: true,
      },
    });
  } catch (error) {
    console.error('markDailyGiftLetterOpened error:', error);
    return res.status(500).json({
      success: false,
      message: 'Lỗi lưu trạng thái quà hằng ngày',
    });
  }
}

async function analyzeProgress(req, res) {
  try {
    const userId = req.user.id;

    if (!canUseAIFeatures(req.user)) {
      return res.status(403).json({ success: false, message: 'Cần nâng cấp Premium hoặc VIP để sử dụng tính năng này.', code: 'PREMIUM_REQUIRED' });
    }

    const attempts = await db.query(
      `SELECT ea.id, ea.total_score, ea.total_correct, ea.total_incorrect,
              COALESCE(ea.score_percentage, ea.total_score / NULLIF(COALESCE(ea.total_possible_score, e.total_points), 0) * 100, 0) AS score_percentage,
              ea.submit_time, e.title as exam_title, e.total_questions
       FROM exam_attempts ea
       JOIN exams e ON ea.exam_id = e.id AND e.is_hidden IS NOT TRUE
       WHERE ea.user_id = $1 AND ea.status = 'completed'
       ORDER BY ea.submit_time ASC
       LIMIT 20`,
      [userId],
    );

    if (attempts.rows.length < 2) {
      return res.json({
        success: true,
        hasEnoughData: false,
        message: 'Cần ít nhất 2 bài thi để so sánh tiến bộ.',
        history: attempts.rows.map(a => ({
          examTitle: a.exam_title,
          date: a.submit_time,
          score: Math.round(Number(a.score_percentage) || 0),
        })),
      });
    }

    if (aiService.isRateLimited()) {
      return res.json({
        success: true, rateLimited: true,
        retryAfter: aiService.getRateLimitRemaining(),
        data: { history: [] },
        message: 'AI đang bận.',
      });
    }

    const result = await aiService.analyzeProgress(attempts.rows, await getUserAIRouting(req.user));
    res.json({ success: true, ...result });
  } catch (error) {
    console.error('analyzeProgress error:', error);
    res.status(500).json({ success: false, message: 'Lỗi phân tích tiến bộ' });
  }
}

// ─── FEATURE 7: Gợi ý đề tiếp theo ─────────────────────────────────────────────
/**
 * GET /api/ai/next-exam
 * Gợi ý đề thi phù hợp với trình độ
 */
async function recommendNextExam(req, res) {
  try {
    const userId = req.user.id;

    if (!canUseAIFeatures(req.user)) {
      return res.status(403).json({ success: false, message: 'Cần nâng cấp Premium hoặc VIP để sử dụng tính năng này.', code: 'PREMIUM_REQUIRED' });
    }

    // Lấy điểm mới nhất
    const latestAttempt = await db.query(
      `SELECT ea.total_correct, ea.total_score, ea.total_incorrect, e.total_questions,
              COALESCE(ea.score_percentage, ea.total_score / NULLIF(COALESCE(ea.total_possible_score, e.total_points), 0) * 100, 0) AS score_percentage,
              e.subject_id, s.name as subject_name
       FROM exam_attempts ea
       JOIN exams e ON ea.exam_id = e.id AND e.is_hidden IS NOT TRUE
       LEFT JOIN subjects s ON e.subject_id = s.id
       WHERE ea.user_id = $1 AND ea.status = 'completed'
       ORDER BY ea.submit_time DESC LIMIT 1`,
      [userId],
    );

    const last = latestAttempt.rows[0];
    const userScore = last ? Math.round(Number(last.score_percentage) || 0) : 60;

    // Lấy danh sách đề thi
    const exams = await db.query(
      `SELECT e.id, e.title, e.title_cn, e.difficulty_level, e.total_questions,
              e.duration, e.status, s.name as subject_name
       FROM exams e
       LEFT JOIN subjects s ON e.subject_id = s.id
       WHERE e.status = 'published' AND e.is_hidden IS NOT TRUE
       ORDER BY e.created_at DESC
       LIMIT 50`,
    );

    if (aiService.isRateLimited()) {
      return res.json({
        success: true, rateLimited: true,
        retryAfter: aiService.getRateLimitRemaining(),
        data: { recommendedExam: null, studyAdvice: 'Hãy thử lại sau.' },
      });
    }

    const result = await aiService.recommendNextExam({
      userScore,
      subjectName: last?.subject_name,
      allExams: exams.rows,
    }, await getUserAIRouting(req.user));

    res.json({ success: true, userScore, ...result });
  } catch (error) {
    console.error('recommendNextExam error:', error);
    res.status(500).json({ success: false, message: 'Lỗi gợi ý đề tiếp theo' });
  }
}

// ─── FULL ANALYSIS (legacy endpoint - vẫn giữ) ─────────────────────────────────
async function analyzeUserPerformance(req, res) {
  let chargedLedger = null;
  let chargeCommittedToInsight = false;
  try {
    const userId = req.user.id;
    const isVip = canUseAIFeatures(req.user);
    const useCoins = req.query.useCoins === 'true';
    const skipCache = req._skipAnalysisCache === true;

    const memKey = `ai:full_analysis:${userId}`;

    const memCached = skipCache ? null : cache.get(memKey);
    if (memCached) {
      return res.json({ success: true, cached: true, cacheSource: 'memory', cacheAge: memCached.cacheAge, data: aiService.sanitizePublicAIValue(memCached.data) });
    }

    if (!skipCache) {
      const cached = await db.query(
        `SELECT data, created_at FROM ai_insights WHERE user_id = $1 AND insight_type = 'full_analysis'
         AND created_at > NOW() - INTERVAL '24 hours' ORDER BY created_at DESC LIMIT 1`,
        [userId],
      );
      if (cached.rows.length > 0) {
        const age = Math.floor((Date.now() - new Date(cached.rows[0].created_at)) / 60000);
        const safeData = aiService.sanitizePublicAIValue(cached.rows[0].data);
        cache.set(memKey, { data: safeData, cacheAge: age }, TTL.VERY_LONG);
        return res.json({ success: true, cached: true, cacheSource: 'db', cacheAge: age, data: safeData });
      }
    }

    // Nếu không có cache, user phải là VIP hoặc trả 50 Xu
    if (!isVip) {
      if (!useCoins) {
        if (req._resolveInflight) req._resolveInflight(null);
        return res.status(403).json({ success: false, message: 'Cần nâng cấp Premium/VIP hoặc dùng 50 Xu để phân tích.', code: 'PREMIUM_REQUIRED', cost: 50 });
      }

      // Kiểm tra và trừ 50 Xu
      const [currentCoins, reservedCoins] = await Promise.all([
        coinService.getBalance(userId),
        coinService.getReservedPaymentCoins(userId),
      ]);
      if (Math.max(0, currentCoins - reservedCoins) < 50) {
        if (req._resolveInflight) req._resolveInflight(null);
        return res.status(403).json({ success: false, message: 'Bạn không đủ 50 Xu.', code: 'INSUFFICIENT_COINS', cost: 50 });
      }

      // Coin charge happens after analysis succeeds.
    }

    if (aiService.isRateLimited()) {
      return handleRateLimit(res, userId, aiService.getRateLimitRemaining(),
        'Hệ thống AI đang tạm thời bận.');
    }

    if (inFlightRequests.has(userId)) {
      const data = await inFlightRequests.get(userId);
      if (data) {
        const safeData = aiService.sanitizePublicAIValue(data);
        cache.set(memKey, { data: safeData, cacheAge: 0 }, TTL.VERY_LONG);
        return res.json({ success: true, cached: true, cacheSource: 'inflight', cacheAge: 0, data: safeData });
      }
      if (aiService.isRateLimited()) return handleRateLimit(res, userId, aiService.getRateLimitRemaining(), 'AI đang bận.');
    } else {
      let resolveInflight; const inflightPromise = new Promise(r => { resolveInflight = r; });
      inFlightRequests.set(userId, inflightPromise);
      req._resolveInflight = resolveInflight;
      req._inflightPromise = inflightPromise;
    }

    if (aiService.isRateLimited()) {
      if (req._resolveInflight) req._resolveInflight(null);
      return handleRateLimit(res, userId, aiService.getRateLimitRemaining(), 'AI đang bận.');
    }

    const attempts = await db.query(
      `SELECT ea.id, ea.total_score, ea.total_correct, ea.total_incorrect,
              COALESCE(ea.score_percentage, ea.total_score / NULLIF(COALESCE(ea.total_possible_score, e.total_points), 0) * 100, 0) AS score_percentage,
              ea.submit_time, e.title as exam_title, e.total_questions,
              s.name as subject_name, s.name_cn
       FROM exam_attempts ea
       JOIN exams e ON ea.exam_id = e.id AND e.is_hidden IS NOT TRUE
       LEFT JOIN subjects s ON e.subject_id = s.id
       WHERE ea.user_id = $1 AND ea.status = 'completed'
       ORDER BY ea.submit_time DESC LIMIT 20`,
      [userId],
    );

    if (attempts.rows.length === 0) {
      if (req._resolveInflight) req._resolveInflight(null);
      inFlightRequests.delete(userId);
      return res.json({ success: true, hasEnoughData: false, message: 'Chưa có bài thi nào.' });
    }

    let fullAnalysis;
    try {
      const analysisRouting = await getUserAIRouting(req.user);
      fullAnalysis = await aiService.generateFullAnalysis(attempts.rows, [], analysisRouting);
    } catch (analysisError) {
      console.error('generateFullAnalysis fallback:', analysisError.message);
      const subjects = new Map();
      attempts.rows.forEach((attempt) => {
        const name = attempt.subject_name || 'Tổng hợp';
        const score = Math.round(Number(attempt.score_percentage) || 0);
        const current = subjects.get(name) || { subject: name, scores: [], count: 0 };
        current.scores.push(score);
        current.count += 1;
        subjects.set(name, current);
      });
      const subjectStats = [...subjects.values()].map((item) => ({
        subject: item.subject,
        average: Math.round(item.scores.reduce((sum, score) => sum + score, 0) / item.scores.length),
        count: item.count,
      }));
      const weaknesses = subjectStats
        .filter((item) => item.average < 75)
        .map((item) => ({
          subject: item.subject,
          percentage: item.average,
          advice: 'Ôn lại lý thuyết, làm thêm bài tập cùng môn và xem kỹ các câu sai gần đây.',
        }));
      const strengths = subjectStats
        .filter((item) => item.average >= 75)
        .map((item) => ({
          subject: item.subject,
          percentage: item.average,
          praise: 'Bạn đang làm tốt phần này, hãy duy trì nhịp luyện đề.',
        }));
      fullAnalysis = {
        totalExams: attempts.rows.length,
        subjectStats,
        weaknesses,
        strengths,
        suggestions: weaknesses.length
          ? weaknesses.slice(0, 3).map((item) => `Ưu tiên cải thiện ${item.subject} trong 3 ngày tới.`)
          : ['Duy trì luyện đề đều đặn và thử các đề khó hơn.'],
        roadmap: [
          {
            phase: 1,
            days: '1-3',
            title: 'Sửa lỗi sai gần đây',
            description: 'Tập trung xem lại câu sai và ghi chú nguyên nhân.',
            tasks: ['Xem lại câu sai', 'Ghi chú lỗi lặp lại', 'Làm lại 10 câu liên quan'],
          },
          {
            phase: 2,
            days: '4-7',
            title: 'Luyện đề củng cố',
            description: 'Làm đề mới để kiểm tra tiến bộ sau khi ôn.',
            tasks: ['Làm 1 đề mô phỏng', 'So sánh điểm với lần trước', 'Cập nhật kế hoạch học'],
          },
        ],
        recommendedMaterials: [],
        analyzedAt: new Date().toISOString(),
        fallback: true,
        fallbackReason: 'AI_ANALYSIS_FALLBACK',
      };
    }
    fullAnalysis = aiService.sanitizePublicAIValue(fullAnalysis);

    if (!isVip) {
      chargedLedger = await coinService.debit(userId, 50, 'ai_analysis', {
        description: 'Dùng 50 xu để phân tích AI',
        metadata: { insightType: 'full_analysis' },
      });
    }

    await db.query(`INSERT INTO ai_insights (user_id, insight_type, data) VALUES ($1, $2, $3)`,
      [userId, 'full_analysis', JSON.stringify(fullAnalysis)]);
    chargeCommittedToInsight = true;

    cache.set(memKey, { data: fullAnalysis, cacheAge: 0 }, TTL.VERY_LONG);
    if (req._resolveInflight) req._resolveInflight(fullAnalysis);
    inFlightRequests.delete(userId);
    res.json({
      success: true,
      cached: false,
      cacheSource: 'none',
      data: fullAnalysis,
      coin_charged: Boolean(chargedLedger),
      coin_balance: chargedLedger?.balance_after,
    });
  } catch (error) {
    if (chargedLedger && !chargeCommittedToInsight) {
      await coinService.credit(req.user.id, Math.abs(Number(chargedLedger.amount) || 50), 'ai_analysis_refund', {
        description: 'Hoàn xu do phân tích AI thất bại',
        metadata: { originalLedgerId: chargedLedger.id, insightType: 'full_analysis' },
        idempotencyKey: `ai_analysis_refund:${chargedLedger.id}`,
      }).catch(refundError => {
        console.error('AI coin refund failed:', refundError);
      });
    }
    if (req._resolveInflight) req._resolveInflight(null);
    inFlightRequests.delete(req.user?.id);
    console.error('analyzeUserPerformance error:', error);
    if (error.status) {
      return res.status(error.status).json({
        success: false,
        message: aiService.getPublicAIErrorMessage(error, 'Loi phan tich.'),
        code: error.code,
      });
    }
    res.status(500).json({ success: false, message: 'Lỗi phân tích.' });
  }
}

async function refreshAnalysis(req, res) {
  try {
    const userId = req.user.id;
    const isVip = canUseAIFeatures(req.user);
    const useCoins = req.query.useCoins === 'true';

    if (!isVip) {
      if (!useCoins) {
        return res.status(403).json({
          success: false,
          message: 'Cần nâng cấp Premium/VIP hoặc dùng 50 Xu để phân tích.',
          code: 'PREMIUM_REQUIRED',
          cost: 50,
        });
      }

      const [currentCoins, reservedCoins] = await Promise.all([
        coinService.getBalance(userId),
        coinService.getReservedPaymentCoins(userId),
      ]);
      if (Math.max(0, currentCoins - reservedCoins) < 50) {
        return res.status(403).json({
          success: false,
          message: 'Bạn không đủ 50 Xu.',
          code: 'INSUFFICIENT_COINS',
          cost: 50,
        });
      }
    }

    const cooldownUntil = userCooldowns.get(userId) || 0;
    if (Date.now() < cooldownUntil) {
      const remainMin = Math.ceil((cooldownUntil - Date.now()) / 60000);
      return res.json({ success: false, rateLimited: true, message: `Đợi ${remainMin} phút.` });
    }

    if (aiService.isRateLimited()) {
      return handleRateLimit(res, userId, aiService.getRateLimitRemaining(), 'AI đang bận.');
    }

    userCooldowns.set(userId, Date.now() + REFRESH_COOLDOWN_MS);
    cache.del(`ai:full_analysis:${userId}`);
    req._skipAnalysisCache = true;
    await analyzeUserPerformance(req, res);
  } catch (error) {
    console.error('refreshAnalysis error:', error);
    res.status(500).json({ success: false, message: 'Lỗi làm mới.' });
  }
}

async function askAIStream(req, res) {
  let chatLockUserId = null;
  try {
    const userId = req.user.id;

    const { question, attemptId, conversationHistory, imageDataUrl } = req.body;
    const imageCheck = normalizeAiImageDataUrl(imageDataUrl);
    if (!imageCheck.ok) {
      return res.status(400).json({ success: false, message: imageCheck.message });
    }

    if (!question || question.trim().length < 3) {
      return res.status(400).json({ success: false, message: 'Câu hỏi quá ngắn' });
    }

    if (question.trim().length > AI_CHAT_MAX_QUESTION_LENGTH) {
      return res.status(400).json({ success: false, message: `Câu hỏi quá dài. Tối đa ${AI_CHAT_MAX_QUESTION_LENGTH} ký tự.` });
    }

    if (!tryStartAIChat(userId)) {
      return res.status(429).json({
        success: false,
        rateLimited: true,
        retryAfter: 3,
        message: 'AI đang trả lời câu trước của bạn. Đợi trả lời xong rồi hỏi tiếp nhé.',
      });
    }
    chatLockUserId = userId;

    const chatLimit = checkAIChatSpam(userId);
    if (!chatLimit.allowed) {
      return res.status(429).json({
        success: false,
        rateLimited: true,
        retryAfter: chatLimit.retryAfter,
        message: chatLimit.message,
      });
    }

    let context = {};
    if (attemptId) {
      context = await getAttemptAIContext(userId, attemptId);
    }
    Object.assign(context, await getUserAIRouting(req.user), { userId });
    context.conversationHistory = conversationHistory;
    context.imageDataUrl = imageCheck.value;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    await aiService.askAIStream(question, context, res);
  } catch (error) {
    console.error('askAIStream error:', error);
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: aiService.PUBLIC_AI_UNAVAILABLE_MESSAGE });
    } else {
      res.write(`data: ${JSON.stringify({ error: aiService.PUBLIC_AI_UNAVAILABLE_MESSAGE })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    }
  } finally {
    if (chatLockUserId) finishAIChat(chatLockUserId);
  }
}

// ─── FEATURE 8: Chấm điểm tự luận / Dịch thuật ───────────────────────────
/**
 * POST /api/ai/grade-essay
 * AI chấm điểm câu trả lời tự luận hoặc bài dịch
 */
async function gradeEssay(req, res) {
  try {
    const userId = req.user.id;

    if (!canUseAIFeatures(req.user)) {
      return res.status(403).json({ success: false, message: 'Cần nâng cấp Premium hoặc VIP để sử dụng tính năng này.', code: 'PREMIUM_REQUIRED' });
    }

    const attemptId = Number.parseInt(req.body?.attemptId, 10);
    const questionId = Number.parseInt(req.body?.questionId, 10);
    if (!Number.isFinite(attemptId) || attemptId <= 0 || !Number.isFinite(questionId) || questionId <= 0) {
      return res.status(400).json({ success: false, message: 'Lượt thi hoặc câu hỏi không hợp lệ' });
    }

    const contextResult = await db.query(
      `SELECT q.question_text, q.question_text_cn, q.question_type,
              ua.essay_answer,
              (SELECT a.answer_text FROM answers a
               WHERE a.question_id = q.id AND a.is_correct = TRUE LIMIT 1) AS correct_answer
       FROM exam_attempts ea
       JOIN exams visible_exam ON visible_exam.id = ea.exam_id AND visible_exam.is_hidden IS NOT TRUE
       JOIN questions q ON q.exam_id = ea.exam_id AND q.id = $2
       JOIN user_answers ua ON ua.attempt_id = ea.id AND ua.question_id = q.id
       WHERE ea.id = $1 AND ea.user_id = $3
         AND q.question_type IN ('essay', 'translation')
       LIMIT 1`,
      [attemptId, questionId, userId],
    );
    const context = contextResult.rows[0];
    if (!context) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy câu trả lời tự luận' });
    }

    if (!context.essay_answer || context.essay_answer.trim().length < 3) {
      return res.status(400).json({ success: false, message: 'Câu trả lời quá ngắn' });
    }

    if (aiService.isRateLimited()) {
      return res.json({
        success: true, rateLimited: true,
        retryAfter: aiService.getRateLimitRemaining(),
        totalScore: 0,
        feedback: 'AI đang bận, vui lòng thử lại sau!',
      });
    }

    const result = await aiService.gradeEssay({
      questionText: context.question_text,
      questionTextCn: context.question_text_cn,
      userAnswer: context.essay_answer,
      correctAnswer: context.correct_answer,
      questionType: context.question_type,
      routing: await getUserAIRouting(req.user),
    });

    const persisted = await ExamAttempt.applySubjectiveGrade(
      attemptId,
      questionId,
      userId,
      result,
    );
    res.json({ success: true, ...persisted });
  } catch (error) {
    console.error('gradeEssay error:', error);
    res.status(error.statusCode || 500).json({ success: false, message: 'Lỗi chấm bài tự luận' });
  }
}

// ─── FEATURE 9: Giảng lại lý thuyết ───────────────────────────────────
/**
 * POST /api/ai/teach-grammar
 * AI tạo bài giảng ngắn về ngữ pháp liên quan đến câu hỏi
 */
async function teachGrammar(req, res) {
  try {
    const userId = req.user.id;

    const { question, topic, wrongAnswer, correctAnswer, userLevel, cacheContext } = req.body;
    const aiRouting = await getUserAIRouting(req.user);
    const tieredCacheContext = {
      ...(cacheContext && typeof cacheContext === 'object' ? cacheContext : {}),
      aiTier: aiRouting.aiTier,
    };

    try {
      const cached = await aiAskCacheService.getCachedAskAnswer({
        question,
        context: { subjectName: topic || '', examTitle: '' },
        cacheContext: {
          ...tieredCacheContext,
          mode: 'theory',
          topic,
        },
      });
      if (cached) {
        const age = Math.floor((Date.now() - new Date(cached.createdAt)) / 60000);
        const parsed = JSON.parse(cached.answer);
        return res.json({
          success: true,
          cached: true,
          cacheSource: 'db',
          cacheAge: age,
          ...aiService.sanitizePublicAIValue(parsed),
        });
      }
    } catch (error) {
      console.error('AI theory cache lookup failed:', error.message);
    }

    if (aiService.isRateLimited()) {
      return res.json({
        success: true, rateLimited: true,
        retryAfter: aiService.getRateLimitRemaining(),
        grammarRule: 'AI đang bận, vui lòng thử lại sau!',
      });
    }

    const result = await aiService.teachGrammar({
      question,
      topic,
      wrongAnswer,
      correctAnswer,
      userLevel,
      ...aiRouting,
      userId,
    });

    if (result?.success !== false) {
      await aiAskCacheService.saveAskAnswer({
        question,
        context: { subjectName: topic || '', examTitle: '' },
        cacheContext: {
          ...tieredCacheContext,
          mode: 'theory',
          topic,
        },
        answer: result,
        userId,
        attemptId: cacheContext?.attemptId || cacheContext?.attempt_id || null,
      }).catch((error) => console.error('Failed to save AI theory cache:', error.message));
    }

    res.json({ success: true, cached: false, ...result });
  } catch (error) {
    console.error('teachGrammar error:', error);
    res.status(500).json({ success: false, message: 'Lỗi tạo bài giảng' });
  }
}

module.exports = {
  analyzeExamResult,
  explainWrongAnswers,
  analyzeTopics,
  getPracticeRecommendations,
  askAI,
  askAIStream,
  askMoliPet,
  getDailyGiftLetter,
  markDailyGiftLetterOpened,
  analyzeProgress,
  recommendNextExam,
  analyzeUserPerformance,
  refreshAnalysis,
  gradeEssay,
  teachGrammar,
};
