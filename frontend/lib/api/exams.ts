import axios from '../utils/axios';

export interface Exam {
  id: number;
  code: string;
  title: string;
  title_cn?: string;
  description?: string;
  duration: number;
  total_questions: number;
  total_points: number;
  difficulty_level: string;
  status: string;
  subject_name: string;
  subject_code?: string;
  question_count: number;
  user_attempt_count: number;
  has_used_official_attempt?: boolean;
  user_best_score: number;
  publish_date?: string;
  start_time?: string | null;
  end_time?: string | null;
  max_participants?: number | null;
  is_premium?: boolean;
  solution_video_url?: string;
  solution_description?: string;
  shuffle_mode?: boolean;
  vip_tier?: string; // 'basic' | 'vip' | 'premium'
  language_mode?: string;
  explanation_language_mode?: string;
  exam_type?: string;
  has_exam_pdf?: boolean;
  paper_languages?: string[];
  ready_paper_languages?: string[];
  // New: Stats
  pass_rate?: number;
  overall_difficulty?: string;
  user_last_score?: number;
  in_progress_attempt?: {
    id: number;
    attempt_number: number;
    start_time: string;
    paper_language_mode?: string | null;
    answered_count: number;
  } | null;
}

export interface Question {
  id: number;
  question_number: number;
  question_text: string;
  question_text_cn?: string;
  question_text_en?: string;
  passage_text?: string;
  effective_passage_text?: string;
  image_url?: string;
  points: number;
  answers?: Answer[];
}

export interface Answer {
  id: number;
  answer_key: string;
  answer_text: string;
  answer_text_cn?: string;
  answer_text_en?: string;
  image_url?: string;
  is_correct?: boolean | null;
}

export interface ExamAttempt {
  id: number;
  exam_id: number;
  attempt_number: number;
  start_time: string;
  total_score?: number;
  total_correct?: number;
  total_incorrect?: number;
  status: string;
}

export interface SavedAnswer {
  question_id: number;
  selected_answer_id?: number | null;
  selected_answer_key?: string | null;
  essay_answer?: string | null;
}

export interface ExamStartOptions {
  restart?: boolean;
  practiceMode?: boolean;
  mode?: 'resume' | 'restart' | 'practice';
  pdfWorkspace?: boolean;
  paperLanguageMode?: string;
}

export interface PracticeFeedback {
  is_correct: boolean;
  correct_answer_key?: string;
  correct_answer_text?: string;
  correct_answer_text_cn?: string;
  correct_answer_text_en?: string;
  explanation?: string;
  explanation_cn?: string;
  explanation_en?: string;
  explanation_image_url?: string;
}

export interface TopicStats {
  topic_name: string;
  topic_name_cn?: string;
  total_questions: number;
  correct_answers: number;
  incorrect_answers: number;
  error_percentage: number;
}

export type QuestionReportType =
  | 'wrong_answer'
  | 'formula_error'
  | 'translation_error'
  | 'missing_image'
  | 'missing_data'
  | 'duplicate_question'
  | 'answer_mismatch'
  | 'other';

export interface SubmitQuestionReportData {
  question_id: number;
  exam_id: number;
  report_type: QuestionReportType;
  description?: string;
}

export interface SubmittedQuestionReport {
  id: number;
  question_id: number;
  exam_id: number;
  reporter_id: number;
  report_type: QuestionReportType;
  description: string | null;
  status: string;
  severity: string;
  created_at: string;
}

// Map URL slug → DB subject code
export const SUBJECT_SLUG_TO_CODE: Record<string, string> = {
  toan: 'MATH',
  'vat-ly': 'PHYSICS',
  hoa: 'CHEMISTRY',
  'hoa-hoc': 'CHEMISTRY',
  'tiengtrung-xahoi': 'CHINESE_SOC',
  'tiengtrung-tunhien': 'CHINESE_SCI',
  'tieng-trung-xh': 'CHINESE_SOC',
  'tieng-trung-tn': 'CHINESE_SCI',
};

// Reverse map
export const SUBJECT_CODE_TO_SLUG: Record<string, string> = Object.fromEntries(
  Object.entries(SUBJECT_SLUG_TO_CODE).map(([slug, code]) => [code, slug])
);

// Keep only in-flight reads and one short, single-use navigation preview.
// A completed list must be fetched again after returning from an exam.
const pendingLists = new Map<string, Promise<Exam[]>>();
let preview: { key: string; until: number; request: Promise<Exam[]> } | null = null;

function getExamsBySubject(subjectCode: string, subjectSlug?: string, userId?: string | number, preload = false) {
  const key = JSON.stringify([userId ?? null, subjectCode, subjectSlug]);
  if (preview && preview.key === key && preview.until > Date.now()) {
    const { request } = preview;
    if (!preload) preview = null;
    return request;
  }
  preview = null;
  const pending = pendingLists.get(key);
  if (pending) return pending;

  const request = axios.get(`/subjects/${encodeURIComponent(subjectCode)}/exams`, {
    params: subjectSlug ? { subjectSlug } : undefined,
  }).then(({ data }) => {
    if (!Array.isArray(data?.data)) throw new Error('Invalid exam list');
    return data.data as Exam[];
  }).finally(() => pendingLists.delete(key));
  pendingLists.set(key, request);
  if (preload) {
    preview = { key, until: Date.now() + 5000, request };
    const clear = () => { if (preview?.request === request) preview = null; };
    request.catch(clear);
    setTimeout(clear, 5000);
  }
  return request;
}

export function preloadSubjectExams(path: string, userId?: string | number) {
  const slug = /^\/(toan|vat-ly|hoa|tiengtrung-xahoi|tiengtrung-tunhien)\/de-mo-phong\/?$/.exec(path)?.[1];
  if (!slug) return;
  const code = slug.startsWith('tiengtrung-') ? 'CHINESE' : SUBJECT_SLUG_TO_CODE[slug];
  void getExamsBySubject(code, slug, userId, true).catch(() => {});
}

const examApi = {
  getExamsBySubject,

  // Lấy chi tiết đề thi
  async getExamDetail(examId: number, includeAnswers = false) {
    const response = await axios.get(`/exams/${examId}`, {
      params: { answers: includeAnswers }
    });
    return response.data.data;
  },

  // Bắt đầu làm bài
  async getExamPreflight(examId: number): Promise<Exam> {
    const response = await axios.get(`/exams/${examId}/preflight`);
    return response.data.data;
  },

  async startExam(examId: number, options: ExamStartOptions = {}): Promise<{
    exam: Exam;
    questions: Question[];
    attemptId: number;
    savedAnswers?: SavedAnswer[];
    isResume?: boolean;
    practiceMode?: boolean;
    timeLeftSeconds?: number | null;
    deadlineAt?: string | null;
  }> {
    const response = await axios.post(`/exams/${examId}/start`, options);
    return response.data.data;
  },

  async getExamPaper(examId: number, topicPractice = false, attemptId?: number): Promise<Blob> {
    const response = await axios.get(`/exams/${examId}/paper`, {
      params: topicPractice || attemptId ? { ...(topicPractice ? { workspace: 'topic' } : {}), ...(attemptId ? { attemptId } : {}) } : undefined,
      responseType: 'blob',
      headers: { Accept: 'application/pdf' },
    });
    return response.data;
  },

  async getExamSolution(examId: number, attemptId?: number): Promise<Blob> {
    const response = await axios.get(`/exams/${examId}/solution`, {
      params: attemptId ? { attemptId } : undefined,
      responseType: 'blob',
      headers: { Accept: 'application/pdf' },
    });
    return response.data;
  },

  // Lưu câu trả lời
  async saveAnswer(attemptId: number, questionId: number, answerKey: string, timeSpent: number, essayAnswer?: string, practiceMode = false): Promise<any & { feedback?: PracticeFeedback }> {
    const response = await axios.post(`/attempts/${attemptId}/answers`, {
      questionId,
      answerKey,
      timeSpent,
      essayAnswer,
      practiceMode,
    });
    return response.data.data;
  },

  // Nộp bài
  async submitExam(attemptId: number) {
    const response = await axios.post(`/attempts/${attemptId}/submit`);
    return response.data.data;
  },

  // Lấy lịch sử làm bài
  async getHistory(subjectCode?: string, limit = 10, type?: 'room' | 'practice') {
    const response = await axios.get('/history', {
      params: { subjectCode, limit, type }
    });
    return response.data.data;
  },

  // Lấy thống kê theo topic
  async deleteHistoryAttempt(attemptId: number) {
    const response = await axios.delete(`/attempts/${attemptId}/history`);
    return response.data.data;
  },

  async getTopicStats(subjectCode: string): Promise<TopicStats[]> {
    const response = await axios.get(`/subjects/${subjectCode}/stats`);
    return response.data.data;
  },

  // Lấy chi tiết kết quả
  async getAttemptDetail(attemptId: number) {
    const response = await axios.get(`/attempts/${attemptId}`);
    return response.data.data;
  },

  async submitQuestionReport(data: SubmitQuestionReportData): Promise<SubmittedQuestionReport> {
    const response = await axios.post('/question-reports', data);
    return response.data.data;
  },

  // Alias for getAttemptDetail
  async getAttemptDetails(attemptId: string) {
    return this.getAttemptDetail(parseInt(attemptId));
  }
};

export default examApi;
