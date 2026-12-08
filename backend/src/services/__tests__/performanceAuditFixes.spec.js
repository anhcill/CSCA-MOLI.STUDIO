const mockPoolQuery = jest.fn();
const mockPoolConnect = jest.fn();

jest.mock('../../config/database', () => ({
  pool: {
    query: (...args) => mockPoolQuery(...args),
    connect: (...args) => mockPoolConnect(...args),
  },
  query: (...args) => mockPoolQuery(...args),
}));

jest.mock('../aiService', () => ({
  sanitizePublicAIValue: (v) => v,
  isRateLimited: () => false,
  getRateLimitRemaining: () => 0,
  explainWrongAnswers: jest.fn(async () => ({ items: [] })),
}));

const insightService = require('../insightService');
const historyStatsService = require('../historyStatsService');
const ExamAttempt = require('../../models/ExamAttempt');
const aiController = require('../../controllers/aiController');

describe('Performance & SQL audit fixes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('insightService.getOverview fixes AVG/NULLIF syntax and queries DATE(submit_time)', async () => {
    mockPoolQuery
      .mockResolvedValueOnce({
        rows: [{
          total_exams: 3,
          completed_exams: 2,
          total_correct: 80,
          total_incorrect: 20,
          total_time_seconds: 1800,
          avg_score: '8.0',
          highest_score: '9.0',
          lowest_score: '7.0',
          avg_percentage: '80.0',
        }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ below_count: 5, total_users: 10 }] })
      .mockResolvedValueOnce({ rows: [{ activity_date: new Date() }] });

    const res = await insightService.getOverview(5);
    expect(res.completedExams).toBe(2);
    expect(res.avgPercentage).toBe(80);
    expect(res.currentStreak).toBe(1);

    const overviewSql = mockPoolQuery.mock.calls[0][0];
    const streakSql = mockPoolQuery.mock.calls[3][0];
    expect(overviewSql).toContain('NULLIF(e.total_questions, 0) * 100');
    expect(streakSql).toContain('DATE(submit_time) AS activity_date');
    expect(streakSql).not.toContain('date::DATE');
  });

  test('insightService.analyzeDifficulty places FILTER outside AVG()', async () => {
    mockPoolQuery.mockResolvedValueOnce({
      rows: [
        { difficulty: 'easy', exam_count: 2, questions_answered: 20, correct_count: 18, incorrect_count: 2, accuracy: '90', avg_time_seconds: '25.5' },
      ],
    });

    const res = await insightService.analyzeDifficulty(5);
    const sql = mockPoolQuery.mock.calls[0][0];
    expect(sql).toContain('AVG(ua.time_spent_seconds) FILTER (WHERE ua.time_spent_seconds > 0)');
    expect(sql).not.toContain('AVG(ua.time_spent_seconds FILTER');
    expect(res.breakdown).toHaveLength(1);
    expect(res.breakdown[0].avgTimeSeconds).toBe(25.5);
  });

  test('historyStatsService.getHistoryStats aggregates in 6 parallel queries instead of 9 sequential', async () => {
    mockPoolQuery
      .mockResolvedValueOnce({
        rows: [{
          total_attempts: 2,
          unique_exams: 2,
          active_days: 2,
          avg_score: '7.5',
          max_score: '8.5',
          min_score: '6.5',
          avg_percentage: '75',
          total_correct: 60,
          total_incorrect: 20,
          total_unanswered: 0,
          avg_duration_seconds: 900,
          total_duration_seconds: 1800,
          bucket_0_2: 0,
          bucket_2_4: 0,
          bucket_4_6: 0,
          bucket_6_8: 1,
          bucket_8_10: 1,
          pass_count: 2,
          fail_count: 0,
          excellent_count: 1,
          first_half_avg: '6.5',
          second_half_avg: '8.5',
        }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ avg_duration_seconds: 900, max_duration_seconds: 1000, min_duration_seconds: 800, avg_seconds_per_question: '20', avg_time_used_percent: '50', correct_avg_seconds: '18', incorrect_avg_seconds: '25' }] })
      .mockResolvedValueOnce({ rows: [] });

    const stats = await historyStatsService.getHistoryStats(5, 'MATH');
    expect(mockPoolConnect).not.toHaveBeenCalled();
    expect(mockPoolQuery).toHaveBeenCalledTimes(6);
    expect(stats.overview.totalAttempts).toBe(2);
    expect(stats.scoreDistribution.find((b) => b.range === '8-10').percentage).toBe(50);
    expect(stats.passFail.passRate).toBe(100);
    expect(stats.improvement.trend).toBe('improving');
  });

  test('ExamAttempt.getAttemptDetail avoids correlated SubPlans and Seq Scan on answers', async () => {
    mockPoolQuery
      .mockResolvedValueOnce({
        rows: [{
          id: 99,
          exam_id: 10,
          exam_code: 'M1',
          exam_title: 'Math',
          paper_language_mode: null,
          total_score: 8,
          total_possible_score: 10,
          score_percentage: 80,
          total_questions: 1,
          review_locked: false,
          is_room_exam: false,
          has_solution_file: false,
          subject_name: 'Toán',
        }],
      })
      .mockResolvedValueOnce({
        rows: [{
          id: 501,
          raw_question_number: 1,
          question_number: 1,
          question_text: '1+1=?',
          question_type: 'single_choice',
          points: 1,
          user_answer: 'A',
          is_correct: true,
        }],
      })
      .mockResolvedValueOnce({
        rows: [
          { id: 1, question_id: 501, answer_key: 'A', answer_text: '2', is_correct: true },
          { id: 2, question_id: 501, answer_key: 'B', answer_text: '3', is_correct: false },
        ],
      })
      .mockResolvedValueOnce({
        rows: [{ question_id: 501, name: 'Đại số' }],
      });

    const detail = await ExamAttempt.getAttemptDetail(99, 5);
    expect(detail.answers[0].topic_name).toBe('Đại số');
    expect(detail.answers[0].correct_answer_key).toBe('A');

    const questionsSql = mockPoolQuery.mock.calls[1][0];
    const answersSql = mockPoolQuery.mock.calls[2][0];
    expect(questionsSql).not.toContain('question_topic_mapping');
    expect(answersSql).toContain('ANY($1::int[])');
  });

  test('aiController.explainWrongAnswers batches option lookup instead of N+1 per question', async () => {
    mockPoolQuery
      .mockResolvedValueOnce({ rows: [{ id: 99, exam_title: 'Test', subject_id: 1 }] })
      .mockResolvedValueOnce({
        rows: [
          { id: 101, question_number: 1, is_correct: false, selected_answer_key: 'A' },
          { id: 102, question_number: 2, is_correct: false, selected_answer_key: 'B' },
          { id: 103, question_number: 3, is_correct: true, selected_answer_key: 'C' },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          { question_id: 101, answer_key: 'A', answer_text: '1', answer_text_cn: null, is_correct: false },
          { question_id: 102, answer_key: 'B', answer_text: '2', answer_text_cn: null, is_correct: false },
        ],
      })
      .mockResolvedValueOnce({
        rows: [{ data: [{ questionNumber: 1 }], created_at: new Date().toISOString() }],
      });

    const req = { user: { id: 5, role: 'admin', is_vip: true }, params: { attemptId: 99 } };
    const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };

    await aiController.explainWrongAnswers(req, res);

    // 4 queries total: attempt check, questions, ONE batch answers ANY($1), cache lookup
    expect(mockPoolQuery).toHaveBeenCalledTimes(4);
    expect(mockPoolQuery.mock.calls[2][0]).toContain('ANY($1::int[])');
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      cached: true,
      wrongCount: 2,
    }));
  });
});
