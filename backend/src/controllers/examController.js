const Exam = require("../models/Exam");
const ExamAttempt = require("../models/ExamAttempt");
const UserActivity = require("../models/UserActivity");
const { cache, TTL } = require("../config/cache");
const { checkVipContentAccess } = require("../middleware/authMiddleware");
const insightService = require("../services/insightService");
const { pool } = require("../config/database");
const { getAttemptDeadline, getTimeLeftSeconds } = require("../utils/examTiming");
const examGuard = require('../services/examAccessGuard');

function withoutSolutions(exam) {
  if (!exam) return exam;
  const { solution_description, solution_video_url, ...visible } = exam;
  return visible;
}

function sanitizeQuestionForAttempt(question) {
  const {
    explanation,
    explanation_cn,
    explanation_en,
    explanation_image_url,
    correct_answer,
    correct_answer_key,
    ...safeQuestion
  } = question;

  return {
    ...safeQuestion,
    answers: (question.answers || []).map((answer) => {
      const { is_correct, ...safeAnswer } = answer;
      return safeAnswer;
    }),
  };
}

function getRequiredVipTier(exam) {
  const tier = String(exam?.vip_tier || '').trim().toLowerCase();
  if (tier === 'premium' || tier === 'pre') return 'premium';
  if (tier === 'vip') return 'vip';
  return exam?.is_premium ? 'vip' : 'basic';
}

function getExamAllowDownload(requiredTier) {
  return requiredTier === 'basic';
}

function isLearnerVisibleExam(exam) {
  return Boolean(exam && exam.status === 'published' && !exam.deleted_at && !exam.is_hidden);
}

function buildVipAccessError(requiredTier) {
  return {
    success: false,
    message: requiredTier === 'premium'
      ? "Noi dung nay chi danh cho thanh vien Premium"
      : "Noi dung nay chi danh cho thanh vien VIP dung mon",
    code: requiredTier === 'premium' ? "PREMIUM_REQUIRED" : "VIP_REQUIRED",
    is_vip_required: true,
  };
}

function normalizePdfLanguageMode(value, fallback = 'zh') {
  const mode = String(value || '').trim().toLowerCase().replace(/-/g, '_');
  return ['vi', 'en', 'zh'].includes(mode) ? mode : fallback;
}

const examController = {
  // Lấy dữ liệu sảnh thi (Lobby)
  async getExamLobby(req, res) {
    try {
      // Dùng cache để giảm tải vì sảnh thi ai cũng xem
      const cacheKey = "exams:lobby";
      const cached = cache.get(cacheKey);
      if (cached) {
        return res.json({ success: true, data: cached, fromCache: true });
      }

      const Exam = require("../models/Exam");
      const lobby = await Exam.getLobby();
      const lobbyData = Object.fromEntries(Object.entries(lobby).map(([key, value]) =>
        [key, Array.isArray(value) ? value.map(withoutSolutions) : withoutSolutions(value)]));
      cache.set(cacheKey, lobbyData, 60);

      res.json({
        success: true,
        data: lobbyData,
      });
    } catch (error) {
      console.error("Get exam lobby error:", error);
      res.status(500).json({
        success: false,
        message: "Lỗi khi lấy dữ liệu sảnh thi",
        error: error.message,
      });
    }
  },

  // Lấy danh sách đề thi theo môn
  async getExamsBySubject(req, res) {
    try {
      const { subjectCode } = req.params;
      const { subjectSlug } = req.query;
      const userId = req.user?.id;

      // Cache key theo subjectCode/subjectSlug và userId
      const cacheKey = `exams:${subjectSlug || subjectCode}:${userId || "guest"}`;
      const cached = cache.get(cacheKey);
      if (cached) {
        return res.json({ success: true, data: cached, fromCache: true });
      }

      const exams = (await Exam.getBySubject(subjectCode, userId, subjectSlug)).map(withoutSolutions);

      // Cache 5 phút
      cache.set(cacheKey, exams, TTL.MEDIUM);

      res.json({
        success: true,
        data: exams,
      });
    } catch (error) {
      console.error("Get exams error:", error);
      res.status(500).json({
        success: false,
        message: "Lỗi khi lấy danh sách đề thi",
        error: error.message,
      });
    }
  },

  // Lấy chi tiết đề thi (để làm bài)
  async getExamDetail(req, res) {
    try {
      const { examId } = req.params;
      const exam = withoutSolutions(await Exam.getById(examId, false, false));

      if (!isLearnerVisibleExam(exam)) {
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy đề thi",
        });
      }

      const requiredTier = getRequiredVipTier(exam);
      if (!checkVipContentAccess(req.user, requiredTier, exam.subject_code)) {
        return res.status(403).json(buildVipAccessError(requiredTier));
      }

      if (exam.start_time && req.user?.role !== 'admin' &&
          (!exam.end_time || new Date(exam.end_time).getTime() > Date.now())) {
        return res.status(403).json({ success: false, message: 'Vui lòng vào phòng thi để làm bài.' });
      }
      if (!await examGuard.allowOpen(req, res, exam)) return;
      exam.allow_download = getExamAllowDownload(requiredTier);
      exam.questions = (await Exam.getQuestions(exam.id)).map(sanitizeQuestionForAttempt);

      res.json({
        success: true,
        data: exam,
      });
    } catch (error) {
      console.error("Get exam detail error:", error);
      res.status(500).json({
        success: false,
        message: "Lỗi khi lấy chi tiết đề thi",
        error: error.message,
      });
    }
  },

  // Download is available only for free exams after the learner has submitted it.
  async getDownloadableExam(req, res) {
    try {
      const examId = Number.parseInt(req.params.examId, 10);
      if (!Number.isFinite(examId) || examId <= 0) {
        return res.status(400).json({ success: false, message: "ID đề thi không hợp lệ" });
      }

      const exam = withoutSolutions(await Exam.getById(examId, false, false));
      if (!isLearnerVisibleExam(exam)) {
        return res.status(404).json({ success: false, message: "Không tìm thấy đề thi" });
      }

      const requiredTier = getRequiredVipTier(exam);
      if (!getExamAllowDownload(requiredTier)) {
        return res.status(403).json({ success: false, message: "Chỉ đề miễn phí mới được tải xuống" });
      }

      if (exam.start_time && (!exam.end_time || Date.now() < new Date(exam.end_time).getTime())) {
        return res.status(423).json({
          success: false,
          code: 'EXAM_REVIEW_LOCKED',
          message: 'Chi tiết bài thi chỉ mở sau khi kỳ thi kết thúc',
        });
      }

      const completed = await pool.query(
        `SELECT 1
         FROM exam_attempts ea JOIN exams e ON e.id = ea.exam_id
         WHERE ea.exam_id = $1 AND ea.user_id = $2 AND ${examGuard.reviewAllowedSql}
         LIMIT 1`,
        [examId, req.user.id],
      );
      if (completed.rowCount === 0) {
        return res.status(403).json({
          success: false,
          code: "EXAM_NOT_COMPLETED",
          message: "Bạn cần hoàn thành đề thi trước khi tải PDF",
        });
      }

      if (!await examGuard.allowOpen(req, res, exam, { review: true })) return;
      exam.allow_download = true;
      exam.questions = (await Exam.getQuestions(exam.id)).map(sanitizeQuestionForAttempt);
      return res.json({ success: true, data: exam });
    } catch (error) {
      console.error("Get downloadable exam error:", error);
      return res.status(500).json({ success: false, message: "Không thể tải đề thi" });
    }
  },

  // Serve the original PDF only during a valid active attempt. A completed room
  // exam can fetch it again only after its scheduled end time for PDF comparison.
  // The file is never exposed through a public/static URL.
  async getExamPaper(req, res) {
    try {
      const examId = parseInt(req.params.examId, 10);
      const topicPractice = req.query.workspace === "topic";
      const attemptId = Number.parseInt(req.query.attemptId, 10) || null;
      if (!Number.isFinite(examId) || examId <= 0) {
        return res.status(400).json({ success: false, message: "ID de thi khong hop le" });
      }

      const result = await pool.query(
        `SELECT sf.file_name, sf.file_data
         FROM admin_exam_source_files sf
         JOIN exams e ON e.id = sf.exam_id AND e.status = 'published' AND e.deleted_at IS NULL AND e.is_hidden IS NOT TRUE
         JOIN LATERAL (
           SELECT ea.paper_language_mode
           FROM exam_attempts ea
           WHERE ea.exam_id = sf.exam_id
             AND ea.user_id = $2
             AND ($5::int IS NULL OR ea.id = $5)
             AND (
               ea.status = 'in_progress'
               OR (
                 $3::boolean = TRUE
                 AND e.start_time IS NULL
                 AND ea.status = ANY($4::varchar[])
                 AND NOT ${examGuard.restrictedReviewSql}
               )
               OR (
                 e.start_time IS NOT NULL
                 AND e.end_time IS NOT NULL
                 AND e.end_time <= CURRENT_TIMESTAMP
                 AND ea.status = 'completed'
               )
             )
           ORDER BY ea.start_time DESC, ea.id DESC
           LIMIT 1
         ) attempt ON TRUE
         WHERE sf.exam_id = $1
           AND (e.start_time IS NOT NULL OR ($3::boolean = TRUE AND e.start_time IS NULL))
           AND sf.is_exam_paper = TRUE
           AND sf.file_type = 'pdf'
           AND sf.file_data IS NOT NULL
           AND COALESCE(sf.language_mode, e.language_mode, 'zh') = COALESCE(attempt.paper_language_mode, e.language_mode, 'zh')
         ORDER BY sf.created_at DESC, sf.id DESC
         LIMIT 1`,
        [examId, req.user.id, topicPractice, topicPractice ? ['in_progress', 'practice', 'completed'] : ['in_progress'], attemptId],
      );

      const paper = result.rows[0];
      if (!paper) {
        return res.status(403).json({
          success: false,
          code: "EXAM_PAPER_NOT_AVAILABLE",
          message: "File de thi chi mo khi ban dang trong luot thi hop le",
        });
      }

      const originalName = String(paper.file_name || `exam-${examId}.pdf`).replace(/[\r\n"]/g, "_");
      const safeName = originalName.replace(/[^\x20-\x7E]/g, "_");
      res.set({
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(originalName)}`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      });
      return res.send(paper.file_data);
    } catch (error) {
      console.error("Get exam paper error:", error);
      return res.status(500).json({ success: false, message: "Khong tai duoc file de thi" });
    }
  },

  // A solution PDF is available only after a completed practice file, or after
  // the scheduled room exam has ended. It is never a public/static asset.
  async getExamSolution(req, res) {
    try {
      const examId = parseInt(req.params.examId, 10);
      const attemptId = Number.parseInt(req.query.attemptId, 10) || null;
      if (!Number.isFinite(examId) || examId <= 0) {
        return res.status(400).json({ success: false, message: "ID de thi khong hop le" });
      }

      const result = await pool.query(
        `SELECT sf.file_name, sf.file_data
         FROM admin_exam_source_files sf
         JOIN exams e ON e.id = sf.exam_id AND e.status = 'published' AND e.deleted_at IS NULL AND e.is_hidden IS NOT TRUE
         JOIN LATERAL (
           SELECT ea.paper_language_mode
           FROM exam_attempts ea
           WHERE ea.exam_id = sf.exam_id
             AND ea.user_id = $2
             AND ${examGuard.reviewAllowedSql}
             AND ($3::int IS NULL OR ea.id = $3)
           ORDER BY ea.submit_time DESC NULLS LAST, ea.id DESC
           LIMIT 1
         ) attempt ON TRUE
         WHERE sf.exam_id = $1
           AND (
             e.start_time IS NULL
             OR (e.end_time IS NOT NULL AND e.end_time <= CURRENT_TIMESTAMP)
           )
           AND sf.is_solution_file = TRUE
           AND sf.file_type = 'pdf'
           AND sf.file_data IS NOT NULL
           AND COALESCE(sf.language_mode, e.language_mode, 'zh') = COALESCE(attempt.paper_language_mode, e.language_mode, 'zh')
         ORDER BY sf.created_at DESC, sf.id DESC
         LIMIT 1`,
        [examId, req.user.id, attemptId],
      );

      const solution = result.rows[0];
      if (!solution) {
        return res.status(403).json({
          success: false,
          code: "EXAM_SOLUTION_NOT_AVAILABLE",
          message: "File lời giải chỉ mở sau khi bạn hoàn thành bài luyện hoặc kỳ thi kết thúc.",
        });
      }

      const originalName = String(solution.file_name || `exam-${examId}-solution.pdf`).replace(/[\r\n"]/g, "_");
      const safeName = originalName.replace(/[^\x20-\x7E]/g, "_");
      res.set({
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(originalName)}`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      });
      return res.send(solution.file_data);
    } catch (error) {
      console.error("Get exam solution error:", error);
      return res.status(500).json({ success: false, message: "Khong tai duoc file loi giai" });
    }
  },

  async getExamPreflight(req, res) {
    try {
      const parsedId = parseInt(req.params.examId, 10);
      if (!Number.isFinite(parsedId) || parsedId <= 0) {
        return res.status(400).json({
          success: false,
          message: "ID de thi khong hop le",
        });
      }

      let exam = await Exam.getSummaryForUser(parsedId, req.user.id);
      if (!isLearnerVisibleExam(exam)) {
        return res.status(404).json({
          success: false,
          message: "Khong tim thay de thi",
        });
      }

      const requiredTier = getRequiredVipTier(exam);
      if (!checkVipContentAccess(req.user, requiredTier, exam.subject_code)) {
        return res.status(403).json(buildVipAccessError(requiredTier));
      }

      // Do not show a stale timed attempt as resumable. A tab can be closed
      // before the client-side timer auto-submits, leaving it in_progress.
      const expiredAttemptIds = await ExamAttempt.expireOverdueInProgress(req.user.id, parsedId);
      if (expiredAttemptIds.length > 0) {
        exam = await Exam.getSummaryForUser(parsedId, req.user.id);
      }

      res.json({
        success: true,
        data: withoutSolutions(exam),
      });
    } catch (error) {
      console.error("Get exam preflight error:", error);
      res.status(500).json({
        success: false,
        message: "Loi khi lay thong tin de thi",
        error: error.message,
      });
    }
  },

  async createExam(req, res) {
    try {
      const examData = {
        ...req.body,
        created_by: req.user.id,
      };

      const exam = await Exam.create(examData);

      // Xóa cache exams vì có dữ liệu mới
      cache.delByPrefix("exams:");

      res.status(201).json({
        success: true,
        message: "Tạo đề thi thành công",
        data: exam,
      });
    } catch (error) {
      console.error("Create exam error:", error);
      res.status(500).json({
        success: false,
        message: "Lỗi khi tạo đề thi",
        error: error.message,
      });
    }
  },

  // Tạo câu hỏi cho đề thi (Admin only)
  async createQuestion(req, res) {
    try {
      const { examId } = req.params;
      const questionData = {
        ...req.body,
        exam_id: examId,
      };

      const question = await Exam.createQuestion(questionData);

      // Create answers if provided
      if (req.body.answers && Array.isArray(req.body.answers)) {
        for (const answerData of req.body.answers) {
          await Exam.createAnswer({
            ...answerData,
            question_id: question.id,
          });
        }
      }

      res.status(201).json({
        success: true,
        message: "Tạo câu hỏi thành công",
        data: question,
      });
    } catch (error) {
      console.error("Create question error:", error);
      res.status(500).json({
        success: false,
        message: "Lỗi khi tạo câu hỏi",
        error: error.message,
      });
    }
  },

  // Bắt đầu làm bài thi
  async startExam(req, res) {
    try {
      const { examId } = req.params;
      const userId = req.user.id;
      const isAdmin = req.user.role === 'admin';
      const restart = req.body?.restart === true || req.body?.mode === "restart";
      const practiceMode = req.body?.practiceMode === true || req.body?.mode === "practice";
      const pdfWorkspace = req.body?.pdfWorkspace === true;

      // Guard: reject NaN / non-integer IDs before touching the DB
      const parsedId = parseInt(examId, 10);
      if (!Number.isFinite(parsedId) || parsedId <= 0) {
        return res.status(400).json({
          success: false,
          message: "ID đề thi không hợp lệ",
        });
      }

      // Get exam details with questions
      const exam = withoutSolutions(await Exam.getById(parsedId, false, false));

      if (!isLearnerVisibleExam(exam)) {
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy đề thi",
        });
      }

      const requiredTier = getRequiredVipTier(exam);
      if (!checkVipContentAccess(req.user, requiredTier, exam.subject_code)) {
        return res.status(403).json(buildVipAccessError(requiredTier));
      }

      // Keep the start endpoint safe against a race where a learner reaches
      // the timeout after the preflight page was loaded but before pressing
      // “Tiếp tục bài đang làm”.
      await ExamAttempt.expireOverdueInProgress(userId, parsedId);

      if (exam.start_time) {
        if (practiceMode) {
          return res.status(403).json({
            success: false,
            message: 'Kỳ thi chính thức không hỗ trợ chế độ luyện tập.',
            code: 'OFFICIAL_PRACTICE_DISABLED',
          });
        }

        const now = Date.now();
        const startsAt = new Date(exam.start_time).getTime();
        const endsAt = exam.end_time ? new Date(exam.end_time).getTime() : null;
        if (Number.isFinite(startsAt) && now < startsAt) {
          return res.status(403).json({
            success: false,
            message: "Kỳ thi chưa đến giờ bắt đầu",
            code: "EXAM_NOT_STARTED",
          });
        }
        if (endsAt && Number.isFinite(endsAt) && now > endsAt) {
          return res.status(403).json({
            success: false,
            message: "Kỳ thi đã kết thúc",
            code: "EXAM_ENDED",
          });
        }

      }

      const existingAttempt = !practiceMode && (!restart || Boolean(exam.start_time))
        ? await ExamAttempt.getInProgress(userId, parsedId)
        : null;
      const paperLanguageMode = (exam.start_time || pdfWorkspace)
        ? normalizePdfLanguageMode(
          existingAttempt?.paper_language_mode || req.body?.paperLanguageMode,
          normalizePdfLanguageMode(exam.language_mode),
        )
        : null;

      if (exam.start_time || pdfWorkspace) {
        const db = require("../config/database");
        const roomPaperResult = await db.query(
          `SELECT COUNT(*)::int AS question_count,
                  COUNT(*) FILTER (
                    WHERE EXISTS (
                      SELECT 1 FROM exam_pdf_answer_keys ak
                      WHERE ak.exam_id = q.exam_id
                        AND ak.question_number = q.question_number
                        AND ak.language_mode = $3
                    )
                  )::int AS answered_count
           FROM questions q
           WHERE q.exam_id = $1
             AND q.question_number > 0
             AND q.deleted_at IS NULL
             AND q.question_type <> ALL($2::varchar[])`,
          [parsedId, ['reading_passage', 'fill_blank_pool'], paperLanguageMode],
        );
        const roomPaper = roomPaperResult.rows[0] || {};
        if (!exam.has_exam_pdf
          || Number(roomPaper.question_count) < 1
          || Number(roomPaper.answered_count) !== Number(roomPaper.question_count)) {
          return res.status(409).json({
            success: false,
            message: pdfWorkspace
              ? 'File luyện chưa có đủ PDF và đáp án. Vui lòng chọn file khác hoặc báo quản trị viên.'
              : 'Phòng thi chưa có đủ file PDF và đáp án. Vui lòng báo quản trị viên.',
            code: 'ROOM_PAPER_NOT_CONFIGURED',
          });
        }

        const languagePaperResult = await db.query(
          `SELECT 1
           FROM admin_exam_source_files sf
           WHERE sf.exam_id = $1
             AND sf.is_exam_paper = TRUE
             AND sf.file_type = 'pdf'
             AND sf.file_data IS NOT NULL
             AND COALESCE(sf.language_mode, 'zh') = $2
           LIMIT 1`,
          [parsedId, paperLanguageMode],
        );
        if (languagePaperResult.rows.length === 0) {
          return res.status(409).json({
            success: false,
            message: `Chưa có file PDF ${paperLanguageMode === 'vi' ? 'tiếng Việt' : paperLanguageMode === 'en' ? 'tiếng Anh' : 'tiếng Trung'} cho bài này. Hãy chọn ngôn ngữ khác.`,
            code: 'PDF_LANGUAGE_NOT_AVAILABLE',
          });
        }
      }

      if (!existingAttempt && !await examGuard.allowOpen(req, res, exam, { starting: true })) return;
      exam.questions = await Exam.getQuestions(parsedId);
      const attempt = await ExamAttempt.start(userId, parsedId, {
        restart,
        practiceMode,
        singleAttempt: Boolean(exam.start_time && !isAdmin),
        paperLanguageMode,
      });
      // The exam list is ranked by total attempts. Invalidate all variants of
      // that list as soon as an attempt starts so the ranking is immediately fresh.
      cache.delByPrefix("exams:");
      const savedAnswers = existingAttempt
        ? await ExamAttempt.getSavedAnswers(attempt.id)
        : [];
      const timing = {
        examStartTime: exam.start_time,
        examEndTime: exam.end_time,
        attemptStartTime: attempt.start_time,
        durationMinutes: exam.duration,
      };
      const deadline = practiceMode ? null : getAttemptDeadline(timing);
      const timeLeftSeconds = practiceMode
        ? null
        : getTimeLeftSeconds(timing);

      // Log hành vi bắt đầu thi
      UserActivity.log(userId, 'exam_start', {
        examId: parsedId,
        examTitle: exam.title,
        attemptId: attempt.id,
      });
      if (exam.start_time) {
        req.app.locals.io?.to(`exam-monitor:${parsedId}`).emit('exam_attempt_changed', {
          examId: parsedId,
          attemptId: attempt.id,
          status: attempt.status,
        });
      }

      // Shuffle questions if exam has shuffle_mode enabled
      let questions = (exam.questions || [])
        .filter((q) => q.question_type !== 'reading_passage' && q.question_type !== 'fill_blank_pool')
        .map(sanitizeQuestionForAttempt);
      if (exam.shuffle_mode) {
        // Fisher-Yates shuffle
        questions = [...questions];
        for (let i = questions.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [questions[i], questions[j]] = [questions[j], questions[i]];
        }
        // Also shuffle answer options for each question
        questions = questions.map((q) => ({
          ...q,
          answers: q.answers
            ? [...q.answers].sort(() => Math.random() - 0.5)
            : [],
        }));
      }

      const { questions: _rawQuestions, ...safeExam } = exam;
      safeExam.allow_download = getExamAllowDownload(requiredTier);

      res.json({
        success: true,
        message: "Bắt đầu làm bài",
        data: {
          attemptId: attempt.id,
          exam: safeExam,
          questions: questions,
          savedAnswers,
          isResume: Boolean(existingAttempt),
          practiceMode,
          pdfWorkspace,
          timeLeftSeconds,
          deadlineAt: deadline === null ? null : new Date(deadline).toISOString(),
        },
      });
    } catch (error) {
      if (error.appCode === 'DEPLOY_IN_PROGRESS') {
        res.set('Retry-After', String(error.retryAfter));
      } else {
        console.error("Start exam error:", error);
      }
      res.status(error.statusCode || 500).json({
        success: false,
        message: error.statusCode ? error.message : "Lỗi khi bắt đầu làm bài",
        code: error.appCode,
        error: error.message,
      });
    }
  },

  // Lưu câu trả lời
  async saveAnswer(req, res) {
    try {
      const { attemptId } = req.params;
      const { questionId, answerKey, timeSpent, essayAnswer } = req.body;
      const parsedAttemptId = parseInt(attemptId, 10);
      const parsedQuestionId = parseInt(questionId, 10);

      if (!Number.isFinite(parsedAttemptId) || parsedAttemptId <= 0 || !Number.isFinite(parsedQuestionId) || parsedQuestionId <= 0) {
        return res.status(400).json({
          success: false,
          message: "Du lieu luu cau tra loi khong hop le",
        });
      }

      const answer = await ExamAttempt.saveAnswer(
        parsedAttemptId,
        parsedQuestionId,
        answerKey,
        timeSpent || 0,
        essayAnswer ?? null,
        req.user.id
      );

      const db = require("../config/database");
      const attemptModeResult = await db.query(
        `SELECT status
         FROM exam_attempts
         WHERE id = $1 AND user_id = $2
         LIMIT 1`,
        [parsedAttemptId, req.user.id]
      );
      const isPracticeAttempt = attemptModeResult.rows[0]?.status === "practice";

      let feedback = null;
      if (isPracticeAttempt && (answer.selected_answer_id || answer.essay_answer?.trim())) {
        const feedbackResult = await db.query(
          `SELECT
             q.explanation,
             q.explanation_cn,
             q.explanation_en,
             q.explanation_image_url,
             a.answer_key AS correct_answer_key,
             a.answer_text AS correct_answer_text,
             a.answer_text_cn AS correct_answer_text_cn,
             a.answer_text_en AS correct_answer_text_en
           FROM questions q
           LEFT JOIN answers a ON a.question_id = q.id AND a.is_correct = TRUE
           WHERE q.id = $1
           LIMIT 1`,
          [parsedQuestionId]
        );

        feedback = {
          is_correct: answer.is_correct,
          ...(feedbackResult.rows[0] || {}),
        };
      }

      // Timed saves acknowledge the student's selection without grading it in the response.
      const { is_correct, score_awarded, grading_result, grading_feedback, ...saved } = answer;
      res.json({
        success: true,
        message: "Lưu câu trả lời thành công",
        data: feedback ? { ...saved, feedback } : saved,
      });
    } catch (error) {
      console.error("Save answer error:", error);
      console.error("Error details:", error.message);
      res.status(error.statusCode || 500).json({
        success: false,
        message: "Lỗi khi lưu câu trả lời",
        error: error.message,
      });
    }
  },

  // Nộp bài
  async saveAnswersBatch(req, res) {
    try {
      const { attemptId } = req.params;
      const parsedAttemptId = parseInt(attemptId, 10);
      const answers = Array.isArray(req.body?.answers) ? req.body.answers : [];

      if (!Number.isFinite(parsedAttemptId) || parsedAttemptId <= 0) {
        return res.status(400).json({
          success: false,
          message: "ID lan thi khong hop le",
        });
      }

      if (answers.length === 0) {
        return res.json({
          success: true,
          message: "Khong co dap an can dong bo",
          data: { savedClientIds: [], failed: [] },
        });
      }

      if (answers.length > 300) {
        return res.status(400).json({
          success: false,
          message: "Qua nhieu dap an trong mot lan dong bo",
        });
      }

      const savedClientIds = [];
      const failed = [];

      for (const [index, item] of answers.entries()) {
        const parsedQuestionId = parseInt(item?.questionId, 10);
        const clientId = item?.clientId ?? index;

        if (!Number.isFinite(parsedQuestionId) || parsedQuestionId <= 0) {
          failed.push({ clientId, questionId: item?.questionId, message: "Question ID khong hop le" });
          continue;
        }

        try {
          await ExamAttempt.saveAnswer(
            parsedAttemptId,
            parsedQuestionId,
            item?.answerKey,
            item?.timeSpent || 0,
            item?.essayAnswer ?? null,
            req.user.id,
          );
          savedClientIds.push(clientId);
        } catch (error) {
          failed.push({
            clientId,
            questionId: parsedQuestionId,
            message: error.message || "Khong luu duoc dap an",
          });
        }
      }

      res.status(failed.length > 0 ? 207 : 200).json({
        success: failed.length === 0,
        message: failed.length > 0
          ? "Mot so dap an chua dong bo duoc"
          : "Dong bo dap an thanh cong",
        data: { savedClientIds, failed },
      });
    } catch (error) {
      console.error("Save answers batch error:", error);
      res.status(error.statusCode || 500).json({
        success: false,
        message: "Loi khi dong bo dap an",
        error: error.message,
      });
    }
  },

  async submitExam(req, res) {
    try {
      const { attemptId } = req.params;
      const parsedAttemptId = parseInt(attemptId, 10);

      if (!Number.isFinite(parsedAttemptId) || parsedAttemptId <= 0) {
        return res.status(400).json({
          success: false,
          message: "ID lan thi khong hop le",
        });
      }

      console.log('Submit exam request:', { attemptId });

      const result = await ExamAttempt.submit(parsedAttemptId, req.user.id);
      // A scoring commit must never be reported as failed due to an alert.
      await examGuard.recordSubmission(req, result).catch(err => {
        console.error('[ExamGuard] submission:', err.message);
      });

      req.app.locals.io?.to(`exam-monitor:${result.exam_id}`).emit('exam_attempt_changed', {
        examId: result.exam_id,
        attemptId: parsedAttemptId,
        status: result.status,
        score: result.score_scale_100,
      });

      // Log hành vi nộp bài
      if (!result.already_completed) {
        UserActivity.log(req.user.id, 'exam_submit', {
          examId: result.exam_id,
          attemptId: parsedAttemptId,
          score: result.total_score,
          status: result.status,
        });

        insightService.onExamSubmitted(req.user.id, parsedAttemptId).catch((err) => {
          console.error("Failed to update learning insights after submit:", err);
        });
      }

      // Cập nhật tiến độ nhiệm vụ "do_exam"
      if (!result.already_completed) {
        try {
          const db = require("../config/database");
          await db.query(
            `UPDATE user_quests SET progress = progress + 1
             WHERE user_id = $1 AND quest_type = 'do_exam' AND date = CURRENT_DATE AND progress < target`,
            [req.user.id]
          );
        } catch (err) {
          console.error("Failed to update quest progress for do_exam:", err);
        }
      }

      res.json({
        success: true,
        message: "Nộp bài thành công",
        data: result,
      });
    } catch (error) {
      console.error("Submit exam error:", error);
      console.error("Error details:", error.message);
      res.status(error.statusCode || 500).json({
        success: false,
        message: "Lỗi khi nộp bài",
        error: error.message,
      });
    }
  },

  // Lấy lịch sử làm bài
  async getHistory(req, res) {
    try {
      const userId = req.user.id;
      const { subjectCode } = req.query;
      const requestedType = String(req.query.type || '').toLowerCase();
      const historyType = ['room', 'practice'].includes(requestedType) ? requestedType : null;
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));

      const history = await ExamAttempt.getUserHistory(
        userId,
        subjectCode,
        limit,
        historyType,
      );

      res.json({
        success: true,
        data: history,
      });
    } catch (error) {
      console.error("Get history error:", error);
      res.status(500).json({
        success: false,
        message: "Lỗi khi lấy lịch sử",
        error: error.message,
      });
    }
  },

  // Lấy thống kê theo chủ đề
  async deleteHistoryAttempt(req, res) {
    try {
      const userId = req.user.id;
      const attemptId = parseInt(req.params.attemptId, 10);

      if (!Number.isFinite(attemptId) || attemptId <= 0) {
        return res.status(400).json({
          success: false,
          message: "ID lan thi khong hop le",
        });
      }

      const deleted = await ExamAttempt.deleteHistoryAttempt(attemptId, userId);

      res.json({
        success: true,
        message: "Da xoa lich su thi",
        data: deleted,
      });
    } catch (error) {
      console.error("Delete history attempt error:", error);
      res.status(error.statusCode || 500).json({
        success: false,
        message: error.statusCode ? error.message : "Loi khi xoa lich su thi",
        error: error.message,
      });
    }
  },

  async getTopicStats(req, res) {
    try {
      const userId = req.user.id;
      const { subjectCode } = req.params;

      const stats = await ExamAttempt.getUserTopicStats(userId, subjectCode);

      res.json({
        success: true,
        data: stats,
      });
    } catch (error) {
      console.error("Get topic stats error:", error);
      res.status(500).json({
        success: false,
        message: "Lỗi khi lấy thống kê",
        error: error.message,
      });
    }
  },

  // Lấy chi tiết kết quả một lần thi
  async getAttemptDetail(req, res) {
    try {
      const { attemptId } = req.params;
      const userId = req.user.id;

      const detail = await ExamAttempt.getAttemptDetail(attemptId, userId);

      if (!detail) {
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy kết quả thi",
        });
      }

      detail.allow_download = !detail.review_locked && detail.status === "completed"
        && getExamAllowDownload(getRequiredVipTier(detail));

      res.json({
        success: true,
        data: detail,
      });
    } catch (error) {
      console.error("Get attempt detail error:", error);
      res.status(500).json({
        success: false,
        message: "Lỗi khi lấy chi tiết kết quả",
        error: error.message,
      });
    }
  },

  // Cập nhật đề thi (Admin only)
  async updateExam(req, res) {
    try {
      const { examId } = req.params;

      const exam = await Exam.update(examId, req.body);

      if (!exam) {
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy đề thi",
        });
      }

      // Xóa cache exams khi có cập nhật
      cache.delByPrefix("exams:");

      res.json({
        success: true,
        message: "Cập nhật đề thi thành công",
        data: exam,
      });
    } catch (error) {
      console.error("Update exam error:", error);
      res.status(500).json({
        success: false,
        message: "Lỗi khi cập nhật đề thi",
        error: error.message,
      });
    }
  },

  // Xóa đề thi (Admin only)
  async deleteExam(req, res) {
    try {
      const { examId } = req.params;

      const exam = await Exam.delete(examId, req.user.id, req.body?.reason || req.query?.reason || null);

      if (!exam) {
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy đề thi",
        });
      }

      // Xóa cache exams khi xóa đề thi
      cache.delByPrefix("exams:");

      res.json({
        success: true,
        message: "Xóa đề thi thành công",
      });
    } catch (error) {
      console.error("Delete exam error:", error);
      res.status(500).json({
        success: false,
        message: "Lỗi khi xóa đề thi",
        error: error.message,
      });
    }
  },
};

module.exports = examController;
