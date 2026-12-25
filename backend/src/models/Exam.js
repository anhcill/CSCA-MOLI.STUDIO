const pool = require("../config/database");
const { removeTrailingEmptyAnswerMarker } = require("../utils/questionText");

const Exam = {
  // Lấy danh sách sảnh thi (lobby)
  async getLobby() {
    // 1. Live Exams: starts_time <= NOW and end_time >= NOW
    const liveQuery = `
      SELECT 
        e.*,
        s.name as subject_name,
        s.code as subject_code,
        COALESCE(
          (SELECT COUNT(DISTINCT user_id) FROM exam_registrations WHERE exam_id = e.id AND status IN ('registered', 'approved', 'checked_in')),
          0
        ) as participants
      FROM exams e
      INNER JOIN subjects s ON e.subject_id = s.id
      WHERE e.status = 'published' AND e.is_hidden IS NOT TRUE
        AND e.deleted_at IS NULL
        AND e.start_time <= CURRENT_TIMESTAMP 
        AND e.end_time >= CURRENT_TIMESTAMP
        AND EXISTS (
          SELECT 1 FROM admin_exam_source_files sf
          WHERE sf.exam_id = e.id AND sf.is_exam_paper = TRUE
            AND sf.file_type = 'pdf' AND sf.file_data IS NOT NULL
        )
        AND EXISTS (
          SELECT 1 FROM questions q
          WHERE q.exam_id = e.id AND q.question_number > 0 AND q.deleted_at IS NULL
        )
        AND NOT EXISTS (
          SELECT 1 FROM questions q
          WHERE q.exam_id = e.id AND q.question_number > 0 AND q.deleted_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM answers a WHERE a.question_id = q.id AND a.is_correct = TRUE)
        )
    `;

    // 2. Upcoming Exams: start_time > NOW
    const upcomingQuery = `
      SELECT 
        e.*,
        s.name as subject_name,
        s.code as subject_code,
        COALESCE(
          (SELECT COUNT(DISTINCT user_id) FROM exam_registrations WHERE exam_id = e.id AND status IN ('registered', 'approved', 'checked_in')),
          0
        ) as registered
      FROM exams e
      INNER JOIN subjects s ON e.subject_id = s.id
      WHERE e.status = 'published' AND e.is_hidden IS NOT TRUE
        AND e.deleted_at IS NULL
        AND e.start_time > CURRENT_TIMESTAMP
        AND e.end_time > e.start_time
        AND EXISTS (
          SELECT 1 FROM admin_exam_source_files sf
          WHERE sf.exam_id = e.id AND sf.is_exam_paper = TRUE
            AND sf.file_type = 'pdf' AND sf.file_data IS NOT NULL
        )
        AND EXISTS (
          SELECT 1 FROM questions q
          WHERE q.exam_id = e.id AND q.question_number > 0 AND q.deleted_at IS NULL
        )
        AND NOT EXISTS (
          SELECT 1 FROM questions q
          WHERE q.exam_id = e.id AND q.question_number > 0 AND q.deleted_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM answers a WHERE a.question_id = q.id AND a.is_correct = TRUE)
        )
      ORDER BY e.start_time ASC
      LIMIT 10
    `;

    // 3. Public Exams: start_time IS NULL (Practice/Mock tests without strict schedule)
    const publicQuery = `
      SELECT 
        e.*,
        s.name as subject_name,
        s.code as subject_code,
        (SELECT COUNT(*) FROM questions WHERE exam_id = e.id AND question_number > 0 AND deleted_at IS NULL) as question_count
      FROM exams e
      INNER JOIN subjects s ON e.subject_id = s.id
      WHERE e.status = 'published' AND e.is_hidden IS NOT TRUE
        AND e.deleted_at IS NULL
        AND e.start_time IS NULL
        AND COALESCE(e.exam_type, 'mock') <> 'topic_practice'
        AND NOT (
          EXISTS (
            SELECT 1
            FROM admin_exam_source_files sf
            WHERE sf.exam_id = e.id
              AND sf.is_exam_paper = TRUE
              AND sf.file_type = 'pdf'
              AND sf.file_data IS NOT NULL
          )
          AND EXISTS (
            SELECT 1
            FROM question_topic_mapping qtm
            JOIN questions topic_q ON topic_q.id = qtm.question_id
            WHERE topic_q.exam_id = e.id
              AND topic_q.deleted_at IS NULL
              AND topic_q.question_number > 0
          )
        )
      ORDER BY e.publish_date DESC
      LIMIT 20
    `;

    // 4. The most recently finished scheduled exam. This is deliberately
    // separate from the global leaderboard: the exam-room lobby must only show
    // results belonging to one completed room exam.
    const latestCompletedMockQuery = `
      SELECT
        e.id,
        e.title,
        e.title_cn,
        e.start_time,
        e.end_time,
        s.name as subject_name,
        s.code as subject_code
      FROM exams e
      INNER JOIN subjects s ON e.subject_id = s.id
      WHERE e.status = 'published' AND e.is_hidden IS NOT TRUE
        AND e.deleted_at IS NULL
        AND e.start_time IS NOT NULL
        AND e.end_time IS NOT NULL
        AND e.end_time < CURRENT_TIMESTAMP
      ORDER BY e.end_time DESC
      LIMIT 1
    `;

    const [liveResult, upcomingResult, publicResult, latestCompletedMockResult] = await Promise.all([
      pool.query(liveQuery),
      pool.query(upcomingQuery),
      pool.query(publicQuery),
      pool.query(latestCompletedMockQuery)
    ]);

    return {
      live: liveResult.rows,
      upcoming: upcomingResult.rows,
      public: publicResult.rows,
      latest_completed_mock: latestCompletedMockResult.rows[0] || null
    };
  },

  // Lấy tất cả đề thi theo môn học
  async getBySubject(subjectCode, userId = null, subjectSlug = null) {
    // Aggregate each one-to-many relationship before joining it to the exam.
    // A question must not be counted once per attempt (or vice versa).
    const subjectColumn = subjectSlug ? 's.slug' : 's.code';
    const query = `
      WITH selected AS MATERIALIZED (
        SELECT e.*, s.name AS subject_name, s.code AS subject_code, u.full_name AS created_by_name
        FROM exams e
        JOIN subjects s ON s.id = e.subject_id
        LEFT JOIN users u ON u.id = e.created_by
        WHERE ${subjectColumn} = $1
          AND e.status = 'published' AND e.is_hidden IS NOT TRUE AND e.deleted_at IS NULL AND e.start_time IS NULL
          AND COALESCE(e.exam_type, 'mock') <> 'topic_practice'
          AND NOT (
            EXISTS (
              SELECT 1 FROM admin_exam_source_files sf
              WHERE sf.exam_id = e.id AND sf.is_exam_paper = TRUE
                AND sf.file_type = 'pdf' AND sf.file_data IS NOT NULL
            ) AND EXISTS (
              SELECT 1 FROM question_topic_mapping qtm
              JOIN questions q ON q.id = qtm.question_id
              WHERE q.exam_id = e.id AND q.deleted_at IS NULL AND q.question_number > 0
            )
          )
      ), difficulty_counts AS (
        SELECT q.exam_id, q.difficulty, COUNT(*) AS frequency,
               COUNT(*) FILTER (WHERE q.question_number > 0) AS numbered
        FROM questions q JOIN selected e ON e.id = q.exam_id
        WHERE q.deleted_at IS NULL
        GROUP BY q.exam_id, q.difficulty
      ), question_stats AS (
        SELECT exam_id, SUM(numbered)::bigint AS question_count,
               (array_agg(difficulty ORDER BY frequency DESC, difficulty)
                 FILTER (WHERE difficulty IS NOT NULL))[1] AS typical
        FROM difficulty_counts GROUP BY exam_id
      ), attempt_stats AS (
        SELECT a.exam_id,
               COUNT(*) FILTER (WHERE a.status <> 'practice')::int AS popularity,
               COUNT(*) FILTER (WHERE a.status = 'completed') AS completed,
               COUNT(*) FILTER (WHERE a.status = 'completed' AND
                 COALESCE(a.score_percentage, a.total_score::decimal / NULLIF(e.total_points, 0) * 100) >= 60) AS passed
        FROM exam_attempts a JOIN selected e ON e.id = a.exam_id
        GROUP BY a.exam_id
      ), personal AS (
        SELECT a.exam_id, COUNT(*) AS attempts, MAX(a.total_score) AS best,
               (array_agg(a.total_score ORDER BY a.submit_time DESC, a.id DESC))[1] AS latest
        FROM exam_attempts a JOIN selected e ON e.id = a.exam_id
        WHERE a.user_id = $2 AND a.status = 'completed'
        GROUP BY a.exam_id
      )
      SELECT e.*, COALESCE(q.question_count, 0) AS question_count,
             COALESCE(p.attempts, 0) AS user_attempt_count,
             COALESCE(a.popularity, 0) AS popularity_attempt_count,
             COALESCE(p.best, 0) AS user_best_score,
             COALESCE(ROUND(a.passed::decimal / NULLIF(a.completed, 0) * 100, 1), 0)::decimal AS pass_rate,
             COALESCE(CASE WHEN a.completed > 0 THEN q.typical END, e.difficulty_level) AS overall_difficulty,
             COALESCE(p.latest, 0) AS user_last_score
      FROM selected e
      LEFT JOIN question_stats q ON q.exam_id = e.id
      LEFT JOIN attempt_stats a ON a.exam_id = e.id
      LEFT JOIN personal p ON p.exam_id = e.id
      ORDER BY COALESCE(e.publish_date, e.created_at) DESC, e.id DESC
    `;
    const result = await pool.query(query, [subjectSlug || subjectCode, userId]);
    return result.rows;
  },

  async getSummaryForUser(examId, userId = null) {
    const examResult = await pool.query(
      `SELECT e.*,
              s.name AS subject_name,
              s.code AS subject_code,
              EXISTS (
                SELECT 1 FROM admin_exam_source_files sf
                WHERE sf.exam_id = e.id
                  AND sf.is_exam_paper = TRUE
                  AND sf.file_type = 'pdf'
                  AND sf.file_data IS NOT NULL
              ) AS has_exam_pdf,
              COALESCE((
                SELECT json_agg(DISTINCT COALESCE(sf.language_mode, e.language_mode, 'zh'))
                FROM admin_exam_source_files sf
                WHERE sf.exam_id = e.id
                  AND sf.is_exam_paper = TRUE
                  AND sf.file_type = 'pdf'
                  AND sf.file_data IS NOT NULL
              ), '[]'::json) AS paper_languages,
              COALESCE((
                SELECT json_agg(DISTINCT sf.language_mode)
                FROM admin_exam_source_files sf
                WHERE sf.exam_id = e.id
                  AND sf.is_exam_paper = TRUE
                  AND sf.file_type = 'pdf'
                  AND sf.file_data IS NOT NULL
                  AND EXISTS (
                    SELECT 1 FROM questions configured
                    WHERE configured.exam_id = e.id
                      AND configured.question_number > 0
                      AND configured.deleted_at IS NULL
                  )
                  AND NOT EXISTS (
                    SELECT 1 FROM questions missing
                    WHERE missing.exam_id = e.id
                      AND missing.question_number > 0
                      AND missing.deleted_at IS NULL
                      AND missing.question_type <> ALL(ARRAY['reading_passage', 'fill_blank_pool']::varchar[])
                      AND NOT EXISTS (
                        SELECT 1 FROM exam_pdf_answer_keys ak
                        WHERE ak.exam_id = e.id
                          AND ak.language_mode = sf.language_mode
                          AND ak.question_number = missing.question_number
                      )
                  )
              ), '[]'::json) AS ready_paper_languages,
              COUNT(DISTINCT CASE WHEN q.question_number > 0 AND q.deleted_at IS NULL THEN q.id END)::int AS question_count,
              COALESCE(
                (SELECT COUNT(*) FROM exam_attempts
                 WHERE exam_id = e.id AND user_id = $2 AND status = 'completed'),
                0
              )::int AS user_attempt_count,
              EXISTS (
                SELECT 1 FROM exam_attempts
                WHERE exam_id = e.id
                  AND user_id = $2
                  AND status <> 'practice'
              ) AS has_used_official_attempt,
              COALESCE(
                (SELECT MAX(total_score) FROM exam_attempts
                 WHERE exam_id = e.id AND user_id = $2 AND status = 'completed'),
                0
              )::decimal AS user_best_score,
              (
                SELECT jsonb_build_object(
                  'id', ea.id,
                  'attempt_number', ea.attempt_number,
                  'start_time', ea.start_time,
                  'paper_language_mode', ea.paper_language_mode,
                  'answered_count', COALESCE((
                    SELECT COUNT(*) FROM user_answers ua WHERE ua.attempt_id = ea.id
                  ), 0)
                )
                FROM exam_attempts ea
                WHERE ea.exam_id = e.id AND ea.user_id = $2 AND ea.status = 'in_progress'
                ORDER BY ea.start_time DESC
                LIMIT 1
              ) AS in_progress_attempt
       FROM exams e
       INNER JOIN subjects s ON e.subject_id = s.id
       LEFT JOIN questions q ON q.exam_id = e.id AND q.deleted_at IS NULL
       WHERE e.id = $1
         AND e.status = 'published' AND e.is_hidden IS NOT TRUE
         AND e.deleted_at IS NULL
       GROUP BY e.id, s.id`,
      [examId, userId],
    );

    return examResult.rows[0] || null;
  },

  // Lấy chi tiết đề thi kèm câu hỏi và đáp án
  async getById(examId, includeAnswers = false, withQuestions = true) {
    // Get exam info
    const examQuery = `
      SELECT e.*, s.name as subject_name, s.code as subject_code,
             EXISTS (
               SELECT 1 FROM admin_exam_source_files sf
               WHERE sf.exam_id = e.id
                 AND sf.is_exam_paper = TRUE
                 AND sf.file_type = 'pdf'
                 AND sf.file_data IS NOT NULL
             ) AS has_exam_pdf
      FROM exams e
      INNER JOIN subjects s ON e.subject_id = s.id
      WHERE e.id = $1
        AND e.status = 'published' AND e.is_hidden IS NOT TRUE
        AND e.deleted_at IS NULL
    `;
    const examResult = await pool.query(examQuery, [examId]);

    if (examResult.rows.length === 0) {
      return null;
    }

    const exam = examResult.rows[0];
    if (withQuestions) exam.questions = await this.getQuestions(examId, includeAnswers);
    return exam;
  },

  async getQuestions(examId, includeAnswers = false) {
    const answerCorrectField = includeAnswers ? `, 'is_correct', a.is_correct` : "";
    const questionsQuery = `
      SELECT q.*,
        COALESCE(
          q.passage_text,
          parent.passage_text
        ) as effective_passage_text,
        COALESCE(
          q.passage_image_url,
          parent.passage_image_url
        ) as effective_passage_image_url,
        COALESCE(
          q.linked_options,
          parent.linked_options
        ) as effective_linked_options,
        COALESCE(
          q.cloze_mode,
          parent.cloze_mode
        ) as effective_cloze_mode,
        COALESCE(
          jsonb_agg(
          jsonb_build_object(
            'id', a.id,
            'answer_key', a.answer_key,
            'answer_text', a.answer_text,
            'answer_text_cn', a.answer_text_cn,
            'answer_text_en', a.answer_text_en,
            'image_url', a.image_url
            ${answerCorrectField}
          ) ORDER BY a.answer_key
        ) FILTER (WHERE a.id IS NOT NULL), '[]'::jsonb) as answers
      FROM questions q
      LEFT JOIN questions parent ON parent.id = q.passage_group_id
      LEFT JOIN answers a ON q.id = a.question_id
      WHERE q.exam_id = $1
        AND q.deleted_at IS NULL
      GROUP BY q.id, parent.id
      ORDER BY q.question_number
    `;

    const questionsResult = await pool.query(questionsQuery, [examId]);
    return questionsResult.rows;
  },

  // Tạo đề thi mới
  async create(examData) {
    const query = `
      INSERT INTO exams (
        subject_id, code, title, title_cn, description,
        duration, total_questions, total_points, difficulty_level,
        status, publish_date, created_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      RETURNING *
    `;

    const values = [
      examData.subject_id,
      examData.code,
      examData.title,
      examData.title_cn,
      examData.description,
      examData.duration,
      examData.total_questions,
      examData.total_points,
      examData.difficulty_level,
      examData.status || "draft",
      examData.publish_date,
      examData.created_by,
    ];

    const result = await pool.query(query, values);
    return result.rows[0];
  },

  // Tạo câu hỏi cho đề thi
  async createQuestion(questionData) {
    const questionType = questionData.question_type || "single_choice";
    const query = `
      INSERT INTO questions (
        exam_id, question_number, question_type,
        question_text, question_text_cn, question_text_en,
        question_image_url, explanation, explanation_cn,
        points, difficulty
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      RETURNING *
    `;

    const values = [
      questionData.exam_id,
      questionData.question_number,
      questionType,
      ["single_choice", "reading_item"].includes(questionType)
        ? removeTrailingEmptyAnswerMarker(questionData.question_text)
        : questionData.question_text,
      ["single_choice", "reading_item"].includes(questionType)
        ? removeTrailingEmptyAnswerMarker(questionData.question_text_cn)
        : questionData.question_text_cn,
      ["single_choice", "reading_item"].includes(questionType)
        ? removeTrailingEmptyAnswerMarker(questionData.question_text_en)
        : questionData.question_text_en,
      questionData.question_image_url,
      questionData.explanation,
      questionData.explanation_cn,
      questionData.points || 3.0,
      questionData.difficulty,
    ];

    const result = await pool.query(query, values);
    return result.rows[0];
  },

  // Tạo đáp án cho câu hỏi
  async createAnswer(answerData) {
    const query = `
      INSERT INTO answers (
        question_id, answer_key, answer_text,
        answer_text_cn, answer_text_en, is_correct
      ) VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *
    `;

    const values = [
      answerData.question_id,
      answerData.answer_key,
      answerData.answer_text,
      answerData.answer_text_cn,
      answerData.answer_text_en,
      answerData.is_correct,
    ];

    const result = await pool.query(query, values);
    return result.rows[0];
  },

  // Cập nhật đề thi
  async update(examId, examData) {
    const query = `
      UPDATE exams 
      SET title = $1, title_cn = $2, description = $3,
          duration = $4, difficulty_level = $5, status = $6,
          publish_date = $7, updated_at = CURRENT_TIMESTAMP
      WHERE id = $8
      RETURNING *
    `;

    const values = [
      examData.title,
      examData.title_cn,
      examData.description,
      examData.duration,
      examData.difficulty_level,
      examData.status,
      examData.publish_date,
      examId,
    ];

    const result = await pool.query(query, values);
    return result.rows[0];
  },

  // Xóa đề thi
  async delete(examId, deletedBy = null, reason = null) {
    const query = `
      UPDATE exams
      SET status = 'archived',
          deleted_at = NOW(),
          deleted_by = $2,
          delete_reason = NULLIF($3, ''),
          deletion_status = 'soft_deleted',
          updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `;
    const result = await pool.query(query, [examId, deletedBy, reason || ""]);
    return result.rows[0];
  },
};

module.exports = Exam;
