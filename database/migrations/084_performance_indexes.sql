-- Performance indexes for exam history, statistics, attempt review, and AI cache lookups
CREATE INDEX IF NOT EXISTS idx_exam_attempts_user_completed_submit
  ON exam_attempts(user_id, submit_time DESC)
  WHERE status = 'completed';

CREATE INDEX IF NOT EXISTS idx_exam_attempts_exam_status
  ON exam_attempts(exam_id, status);

CREATE INDEX IF NOT EXISTS idx_ai_insights_user_type_attempt
  ON ai_insights(user_id, insight_type, attempt_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_answers_attempt_correct
  ON user_answers(attempt_id, is_correct);

-- Drop exact duplicate / fully covered indexes that slow down writes without read benefit
DROP INDEX IF EXISTS idx_questions_exam;
DROP INDEX IF EXISTS idx_user_answers_attempt;
DROP INDEX IF EXISTS idx_answers_question;
