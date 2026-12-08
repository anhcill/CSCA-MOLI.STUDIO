import axios from '../utils/axios';
import { normalizeImportedItemsMath, normalizePdfImportPreviewMath } from '@/lib/pdf-import/normalizeImportedMath';
import type { PdfImportPreset } from '@/lib/pdf-import/presets';

export type PdfImportLanguageMode = 'auto' | 'vi' | 'en' | 'zh' | 'vi_en' | 'vi_zh' | 'zh_en';
export type AdminExamAiQualityMode = 'fast' | 'deep';
export type AdminExamAiFastModel = 'ag/gemini-4-hydrogen-medium' | 'ag/gemini-4-carbon-low';
export type AdminExamAiModePayload = {
    qualityMode?: AdminExamAiQualityMode;
    fastModel?: AdminExamAiFastModel;
};

export interface ExamCreateData {
    title: string;
    titleCn?: string;          // P0: hỗ trợ title tiếng Trung
    subjectId: number;
    duration?: number;
    totalPoints?: number;
    description?: string;
    allow_download?: boolean;
    is_premium?: boolean;
    is_simulated?: boolean;
    solution_video_url?: string;
    solution_description?: string;
    shuffle_mode?: boolean;
    vip_tier?: string; // 'basic' | 'vip' | 'premium'
    start_time?: string;
    end_time?: string;
    maxParticipants?: number;
    difficulty_level?: string; // P1: 'easy' | 'medium' | 'hard'
    languageMode?: string;
    language_mode?: string;
    explanationLanguageMode?: string;
    explanation_language_mode?: string;
    examType?: 'mock' | 'topic_practice';
    topicId?: number;
}

export interface QuestionData {
    questionType?: QuestionType;  // 'single_choice' | 'fill_blank_pool' | 'fill_blank_item' | 'reading_passage' | 'reading_item' | 'true_false'
    questionText: string;
    questionTextCn?: string;
    questionTextEn?: string;
    imageUrl?: string;
    points?: number;
    explanation?: string;
    explanationCn?: string;
    explanationEn?: string;
    explanationImageUrl?: string;
    answers?: AnswerData[];       // Cho single_choice, reading_item
    correctAnswer?: string;        // 'A','B','C','D' - cho single_choice
    passageText?: string;         // Đoạn văn đọc hiểu / điền từ
    passageImageUrl?: string;
    passageGroupType?: string;
    difficulty?: string;
    // Trường mới cho đề tiếng Trung
    linkedOptions?: LinkedOption[];   // Pool A-F cho fill_blank_pool
    correctAnswerKey?: string;        // 'A','B','C'... cho fill_blank_item
    subQuestionNumber?: number;       // Số câu con (34, 35, 36...)
}

export interface ImportedQuestionData extends QuestionData {
    itemType?: 'single_choice';
    needsImage?: boolean;
    imageHint?: string;
    reviewNotes?: string;
    aiReview?: ImportedQuestionAiReview;
    importIndex?: number;
}

export interface ImportedQuestionAiReview {
    path: string;
    label?: string;
    questionId?: number;
    questionNumber?: number;
    questionType?: string;
    parentQuestionId?: number;
    status: 'ok' | 'question_issue' | 'formula_issue' | 'answer_issue' | 'explanation_issue' | 'needs_review' | 'missing_from_db' | 'missing_answer_from_source' | 'source_mismatch' | 'needs_source_review';
    confidence: number;
    suggestedCorrectAnswer?: string;
    questionIssues?: string[];
    formulaIssues?: string[];
    explanationIssues?: string[];
    note?: string;
}

export interface ImportedItemsReviewDiagnostic {
    batch: number;
    range?: string;
    paths?: string[];
    labels?: string[];
    model?: string;
    status: 'ok' | 'failed' | 'invalid_response' | string;
    durationMs?: number;
    returnedReviews?: number;
    expectedReviews?: number;
    message?: string;
    rawPreview?: string;
    errorCode?: string;
    retryAfter?: number;
    providerStatus?: number;
    providerCode?: string;
    inputTokenEstimate?: number;
    outputTokenEstimate?: number;
    tokenEstimate?: number;
    maxOutputTokens?: number;
    maxTokenBudget?: number;
}

export interface FixQuestionExplanationResult {
    examId: number;
    questionId: number;
    questionNumber?: number;
    message: string;
    changedCount: number;
    confidence?: number;
    needsManualReview?: boolean;
    note?: string;
    proposed?: {
        explanation?: string;
        explanationCn?: string;
        explanationEn?: string;
    };
    changes?: Array<{
        path?: string;
        questionId?: number;
        questionNumber?: number;
        field: string;
        before?: string;
        after?: string;
    }>;
    diagnostics?: ImportedItemsReviewDiagnostic[];
}

export interface ImportedReadingGroupData {
    itemType: 'reading_group';
    passageText: string;
    passageImageUrl?: string;
    subQuestions: ImportedQuestionData[];
    needsImage?: boolean;
    imageHint?: string;
    reviewNotes?: string;
    importIndex?: number;
}

export interface ImportedFillBlankGroupData {
    itemType: 'fill_blank_group';
    clozeMode: 'sentences' | 'passage';
    passageText: string;
    passageImageUrl?: string;
    linkedOptions: LinkedOption[];
    subItems: {
        questionText: string;
        questionTextCn?: string;
        questionTextEn?: string;
        points?: number;
        explanation?: string;
        explanationCn?: string;
        explanationEn?: string;
        explanationImageUrl?: string;
        correctAnswerKey: string;
        difficulty?: string;
        subQuestionNumber?: number;
        reviewNotes?: string;
        aiReview?: ImportedQuestionAiReview;
    }[];
    needsImage?: boolean;
    imageHint?: string;
    reviewNotes?: string;
    importIndex?: number;
}

export type ImportedExamItem = ImportedQuestionData | ImportedReadingGroupData | ImportedFillBlankGroupData;

export interface PdfImportPreview {
    exam?: {
        title?: string;
        duration?: number;
        totalPoints?: number;
    };
    items: ImportedExamItem[];
    questions: ImportedQuestionData[];
    totalQuestionCount?: number;
    warnings?: string[];
    source?: {
        fileName?: string;
        pages?: number | null;
        textLength?: number;
        truncated?: boolean;
        importPreset?: PdfImportPreset;
        importLanguageMode?: PdfImportLanguageMode;
        fileType?: 'pdf' | 'doc' | 'docx' | string;
    };
}

export interface ImportReviewLedgerResult {
    key: string;
    source?: Record<string, unknown>;
    questionCount?: number;
    ledger: Record<string, unknown>;
    updatedAt?: string | null;
    saved?: boolean;
}

export interface NormalizeFormulaResult {
    message: string;
    examCount?: number;
    changedCount: number;
    warningCount: number;
    changes?: Array<{
        questionId?: number;
        answerId?: number;
        questionNumber?: number;
        answerKey?: string;
        field: string;
        before: string;
        after: string;
    }>;
    warnings?: Array<{
        questionId?: number;
        answerId?: number;
        questionNumber?: number;
        answerKey?: string;
        field: string;
        message: string;
        value?: string;
    }>;
    results?: any[];
}

export interface ImportedItemsReviewResult {
    items: ImportedExamItem[];
    reviews: ImportedQuestionAiReview[];
    diagnostics?: ImportedItemsReviewDiagnostic[];
    summary: {
        total: number;
        ok: number;
        issues: number;
        question_issue?: number;
        formula_issue?: number;
        answer_issue?: number;
        explanation_issue?: number;
        needs_review?: number;
        aiCalls?: number;
        failedBatches?: number;
        invalidBatches?: number;
        model?: string;
        questionTotal?: number;
        reviewedCount?: number;
        inputTokenEstimate?: number;
        outputTokenEstimate?: number;
        tokenEstimate?: number;
        maxTokenBudget?: number;
        batchSize?: number;
        parallelBatches?: number;
        timeoutMs?: number;
        sourceFileId?: number;
        sourceFileName?: string;
        sourceTextLength?: number;
    };
}

export interface StoredExamReviewResult {
    examId: number;
    exam?: {
        id: number;
        title?: string;
        subjectName?: string;
        subjectCode?: string;
    };
    sourceFile?: AdminExamSourceFile | null;
    reviews: ImportedQuestionAiReview[];
    diagnostics?: ImportedItemsReviewDiagnostic[];
    summary: ImportedItemsReviewResult['summary'];
    safeFixPreview?: NormalizeFormulaResult;
}

export interface AdminExamSourceFile {
    id: number;
    examId?: number;
    fileName: string;
    fileType: string;
    fileSize?: number;
    textLength?: number;
    pages?: number | null;
    isExamPaper?: boolean;
    isSolutionFile?: boolean;
    languageMode?: string;
    uploadedBy?: number | null;
    createdAt?: string;
}

export interface ExamSourceFileListResult {
    sourceFiles: AdminExamSourceFile[];
}

export interface ExamSourceFileUploadResult extends ExamSourceFileListResult {
    message: string;
    sourceFile?: AdminExamSourceFile;
    warnings?: string[];
    truncated?: boolean;
}

export interface RoomPaperAnswer {
    questionId?: number;
    questionNumber: number;
    answerKey: string;
    points?: number;
}

export interface RoomPaperConfig {
    paper: AdminExamSourceFile | null;
    solution: AdminExamSourceFile | null;
    paperLanguages: string[];
    solutionLanguages: string[];
    usedPaperLanguages: string[];
    selectedLanguageMode: string;
    questionCount: number;
    totalPoints: number;
    optionKeys: string[];
    answers: RoomPaperAnswer[];
    attemptCount: number;
    ready: boolean;
}

export interface RoomExamSchedule {
    id: number;
    title: string;
    status: string;
    duration: number;
    start_time: string | null;
    end_time: string | null;
    max_participants: number;
    change_log?: Array<{
        changed_by_name: string;
        old_start_time: string | null;
        old_end_time: string | null;
        new_start_time: string | null;
        new_end_time: string | null;
        reason?: string | null;
        changed_at: string;
    }>;
}

export interface TopicPracticeAdminItem {
    exam_id: number;
    title: string;
    description?: string | null;
    status: 'draft' | 'published' | 'archived' | string;
  language_mode?: string | null;
    duration: number;
    publish_date?: string | null;
    subject_id: number;
    subject_code: string;
    subject_name: string;
    topic_id?: number | null;
    topic_name?: string | null;
    file_name: string;
    pages?: number | null;
    question_count: number;
    answered_count: number;
    answers_ready: boolean;
    attempt_count: number;
    completed_count: number;
    learner_count: number;
    average_score: number;
    last_practiced_at?: string | null;
}

export interface TopicPracticeAdminTopic {
    id: number;
    name: string;
    name_cn?: string | null;
    description?: string | null;
    subject_id: number;
    subject_code: string;
    subject_name: string;
}

export interface TopicPracticeParticipant {
    user_id: number;
    user_name: string;
    user_email?: string | null;
    attempt_count: number;
    completed_count: number;
    best_score: number;
    last_activity_at?: string | null;
}

export interface ApplyExamReviewFixesResult {
    examId?: number;
    message: string;
    sourceFile?: AdminExamSourceFile | null;
    changedCount?: number;
    answerChangedCount?: number;
    formulaChangedCount?: number;
    warningCount?: number;
    skippedCount: number;
    fixedIssueCount?: number;
    remainingIssueCount?: number;
    items?: ImportedExamItem[];
    answerChanges?: Array<{
        questionId: number;
        questionNumber?: number;
        before?: string;
        after: string;
        confidence?: number;
    }>;
    changes?: Array<{
        path?: string;
        questionId?: number;
        questionNumber?: number;
        answerKey?: string;
        label?: string;
        status?: ImportedQuestionAiReview['status'];
        field: string;
        before?: string;
        after?: string;
    }>;
    skipped?: Array<{
        path?: string;
        label?: string;
        questionId?: number;
        questionNumber?: number;
        suggestedAnswer?: string;
        confidence?: number;
        status?: ImportedQuestionAiReview['status'];
        note?: string;
        reason: string;
    }>;
    remainingIssues?: ImportedQuestionAiReview[];
    diagnostics?: ImportedItemsReviewDiagnostic[];
    summary?: ImportedItemsReviewResult['summary'] & {
        fixed?: number;
        changedCount?: number;
        fixedIssueCount?: number;
        remainingIssueCount?: number;
        skippedCount?: number;
    };
    formulaResult?: NormalizeFormulaResult | null;
}

export interface GenerateMissingExplanationsResult {
    examId?: number;
    message: string;
    changedCount: number;
    questionChangedCount: number;
    skippedCount: number;
    changes?: Array<{
        path?: string;
        questionId?: number;
        questionNumber?: number;
        field: string;
        before?: string;
        after?: string;
    }>;
    skipped?: Array<{
        path?: string;
        questionId?: number;
        questionNumber?: number;
        reason: string;
    }>;
    diagnostics?: ImportedItemsReviewDiagnostic[];
    summary?: ImportedItemsReviewResult['summary'] & {
        generated?: number;
        changedCount?: number;
        questionChangedCount?: number;
        skippedCount?: number;
    };
}

export interface SingleQuestionImageOcrResult {
    text: string;
    source?: {
        fileName?: string;
        mimeType?: string;
        size?: number;
    };
}

export interface AdminExamAnalytics {
    overview: {
        totalExams: number;
        examsWithAttempts: number;
        totalAttempts: number;
        completedAttempts: number;
        uniqueUsers: number;
        avgScorePercentage: number;
        bestScorePercentage: number;
        lastSubmitAt: string | null;
    };
    popularExams: Array<{
        id: number;
        title: string;
        status: string;
        isPremium: boolean;
        vipTier: string;
        subjectName: string;
        subjectCode: string;
        totalAttempts: number;
        completedAttempts: number;
        uniqueUsers: number;
        avgScorePercentage: number;
        bestScorePercentage: number;
        lastAttemptAt: string | null;
        topUser: {
            id: number;
            name: string;
            email: string;
            score: number;
            scorePercentage: number;
            durationSeconds: number;
            submittedAt: string | null;
        } | null;
    }>;
    topUsers: Array<{
        userId: number;
        userName: string;
        userEmail: string;
        totalAttempts: number;
        completedAttempts: number;
        distinctExams: number;
        avgScorePercentage: number;
        bestScorePercentage: number;
        lastSubmitAt: string | null;
    }>;
    recentAttempts: Array<{
        id: number;
        examId: number;
        examTitle: string;
        subjectName: string;
        subjectCode: string;
        userId: number;
        userName: string;
        userEmail: string;
        status: string;
        totalScore: number;
        scorePercentage: number;
        durationSeconds: number;
        startedAt: string | null;
        submittedAt: string | null;
    }>;
}

// LinkedOption cho fill_blank_pool (A-F)
export interface LinkedOption {
    key: string;      // 'A', 'B', 'C', 'D', 'E', 'F'
    text: string;    // Tiếng Anh
    textCn: string;  // Tiếng Trung
    textEn?: string;
}

// Question type enum
export type QuestionType =
    | 'single_choice'      // Trắc nghiệm A-B-C-D
    | 'fill_blank_pool'   // Điền từ đầu nhóm (có pool A-F)
    | 'fill_blank_item'   // Điền từ con trong nhóm
    | 'reading_passage'    // Đọc hiểu đầu đoạn
    | 'reading_item'       // Câu con đọc hiểu
    | 'true_false';        // Đúng/Sai

export interface AnswerData {
    text: string;
    textCn?: string;
    textEn?: string;
    imageUrl?: string;
}

export const examAdminApi = {
    // Create exam
    createExam: async (data: ExamCreateData) => {
        const response = await axios.post('/admin/exams', data);
        return response.data;
    },

    // Update exam
    updateExam: async (examId: number, data: Partial<ExamCreateData>) => {
        const response = await axios.put(`/admin/exams/${examId}`, data);
        return response.data;
    },

    // Get exam with questions for editing
    getExamForEdit: async (examId: number) => {
        const response = await axios.get(`/admin/exams/${examId}/edit`);
        return response.data;
    },

    getExamSourceFiles: async (examId: number): Promise<ExamSourceFileListResult> => {
        const response = await axios.get(`/admin/exams/${examId}/source-file`);
        return response.data;
    },

    getRoomPaperConfig: async (examId: number, languageMode?: string): Promise<RoomPaperConfig> => {
        const response = await axios.get(`/admin/exams/${examId}/room-paper-config`, {
            params: languageMode ? { languageMode } : undefined,
        });
        return response.data;
    },

    saveRoomPaperConfig: async (
        examId: number,
        data: { languageMode: string; questionCount: number; answers: RoomPaperAnswer[] },
    ): Promise<{ message: string; questionCount: number; ready: boolean }> => {
        const response = await axios.put(`/admin/exams/${examId}/room-paper-config`, data);
        return response.data;
    },

    uploadExamSourceFile: async (examId: number, file: File): Promise<ExamSourceFileUploadResult> => {
        const formData = new FormData();
        formData.append('pdf', file);
        const response = await axios.post(`/admin/exams/${examId}/source-file`, formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: 180000,
        });
        return response.data;
    },

    uploadExamPaper: async (examId: number, file: File, languageMode?: string): Promise<ExamSourceFileUploadResult> => {
        const formData = new FormData();
        formData.append('pdf', file);
        if (languageMode) formData.append('languageMode', languageMode);
        const response = await axios.post(`/admin/exams/${examId}/exam-paper`, formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: 180000,
        });
        return response.data;
    },

    uploadExamSolutionFile: async (examId: number, file: File, languageMode?: string): Promise<ExamSourceFileUploadResult> => {
        const formData = new FormData();
        formData.append('pdf', file);
        if (languageMode) formData.append('languageMode', languageMode);
        const response = await axios.post(`/admin/exams/${examId}/exam-solution`, formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: 180000,
        });
        return response.data;
    },

    deleteExamSourceFile: async (examId: number, sourceFileId: number): Promise<ExamSourceFileListResult & { message?: string }> => {
        const response = await axios.delete(`/admin/exams/${examId}/source-file/${sourceFileId}`);
        return response.data;
    },

    // Add question to exam (append to end)
    addQuestion: async (examId: number, data: QuestionData) => {
        const response = await axios.post(`/admin/exams/${examId}/questions`, data);
        return response.data;
    },

    // Preview questions from a text PDF before saving
    previewPdfImport: async (
        file: File,
        importPreset: PdfImportPreset = 'auto',
        importLanguageMode: PdfImportLanguageMode = 'auto',
        signal?: AbortSignal,
        subject?: { subjectCode?: string; subjectName?: string },
    ): Promise<PdfImportPreview> => {
        const formData = new FormData();
        formData.append('pdf', file);
        formData.append('importPreset', importPreset);
        formData.append('importLanguageMode', importLanguageMode);
        if (subject?.subjectCode) formData.append('subjectCode', subject.subjectCode);
        if (subject?.subjectName) formData.append('subjectName', subject.subjectName);
        const response = await axios.post('/admin/exams/import/pdf/preview', formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: 300000,
            signal,
        });
        return normalizePdfImportPreviewMath(response.data);
    },

    getImportReviewLedger: async (key: string): Promise<ImportReviewLedgerResult> => {
        const response = await axios.get('/admin/exams/import/pdf/review-ledger', {
            params: { key },
        });
        return response.data;
    },

    saveImportReviewLedger: async (payload: {
        key: string;
        source?: Record<string, unknown>;
        questionCount?: number;
        ledger: Record<string, unknown>;
    }): Promise<ImportReviewLedgerResult> => {
        const response = await axios.post('/admin/exams/import/pdf/review-ledger', payload);
        return response.data;
    },

    reviewImportedItems: async (items: ImportedExamItem[], subject?: string): Promise<ImportedItemsReviewResult> => {
        const response = await axios.post('/admin/exams/import/pdf/review', {
            items,
            subject,
        }, {
            timeout: 900000,
        });
        return response.data;
    },

    applyImportedReviewFixes: async (
        items: ImportedExamItem[],
        reviews: ImportedQuestionAiReview[],
        subject?: string,
    ): Promise<ApplyExamReviewFixesResult> => {
        const response = await axios.post('/admin/exams/import/pdf/apply-review-fixes', {
            items,
            reviews,
            subject,
        }, {
            timeout: 900000,
        });
        return response.data;
    },

    // OCR one pasted/uploaded question image before parsing into the form
    ocrSingleQuestionImage: async (file: File): Promise<SingleQuestionImageOcrResult> => {
        const formData = new FormData();
        formData.append('image', file);
        const response = await axios.post('/admin/exams/import/image/ocr', formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: 150000,
        });
        return response.data;
    },

    // Save reviewed imported questions to an exam
    bulkImportQuestions: async (examId: number, items: ImportedExamItem[]) => {
        const response = await axios.post(
            `/admin/exams/${examId}/questions/bulk-import`,
            { items: normalizeImportedItemsMath(items) },
            { timeout: 600000 },
        );
        return response.data;
    },

    // Insert question at specific position (shifts existing questions)
    insertQuestion: async (examId: number, questionData: QuestionData, afterQuestionId?: number, atPosition?: number) => {
        const response = await axios.post(`/admin/exams/${examId}/questions/insert`, {
            questionData,
            afterQuestionId,
            atPosition,
        });
        return response.data;
    },

    // Update question
    updateQuestion: async (questionId: number, data: QuestionData) => {
        const response = await axios.put(`/admin/exams/questions/${questionId}`, data);
        return response.data;
    },

    // Delete question
    deleteQuestion: async (questionId: number) => {
        const response = await axios.delete(`/admin/exams/questions/${questionId}`);
        return response.data;
    },

    // Get all exams
    getAllExams: async (page = 1, limit = 20, type?: 'library' | 'phong-thi' | 'tu-do' | 'mo-phong' | 'luyen-chu-de' | 'delete-requests' | 'trash', subject?: string, access?: 'normal' | 'vip') => {
        const response = await axios.get('/admin/exams', {
            params: { page, limit, ...(type ? { type } : {}), ...(subject ? { subject } : {}), ...(access ? { access } : {}) }
        });
        return response.data;
    },

    // Delete exam
    deleteExam: async (examId: number, reason?: string) => {
        const response = await axios.delete(`/admin/exams/${examId}`, { data: { reason } });
        return response.data;
    },

    restoreExam: async (examId: number) => {
        const response = await axios.post(`/admin/exams/${examId}/restore`);
        return response.data;
    },

    permanentDeleteExam: async (examId: number, reason?: string) => {
        const response = await axios.delete(`/admin/exams/${examId}/permanent`, { data: { reason } });
        return response.data;
    },

    approveDeleteRequest: async (examId: number, reason?: string) => {
        const response = await axios.post(`/admin/exams/${examId}/delete-request/approve`, { reason });
        return response.data;
    },

    rejectDeleteRequest: async (examId: number, reason?: string) => {
        const response = await axios.post(`/admin/exams/${examId}/delete-request/reject`, { reason });
        return response.data;
    },

    // Get exam counts by type
    getCounts: async () => {
        const response = await axios.get('/admin/exams/counts');
        return response.data;
    },

    // Get overall exam statistics
    getStats: async () => {
        const response = await axios.get('/admin/exams/stats');
        return response.data;
    },

    getAnalytics: async (): Promise<{ success: boolean; data: AdminExamAnalytics }> => {
        const response = await axios.get('/admin/exams/analytics');
        return response.data;
    },

    getTopicPracticeOverview: async (subject?: string): Promise<TopicPracticeAdminItem[]> => {
        const response = await axios.get('/admin/exams/topic-practice', { params: subject ? { subject } : undefined });
        return response.data.data || [];
    },

    getTopicPracticeTopics: async (subject?: string): Promise<TopicPracticeAdminTopic[]> => {
        const response = await axios.get('/admin/exams/topic-practice/topics', { params: subject ? { subject } : undefined });
        return response.data.data || [];
    },

    createTopicPracticeTopic: async (payload: { subjectId: number; name: string; description?: string }): Promise<{ message: string; data: TopicPracticeAdminTopic }> => {
        const response = await axios.post('/admin/exams/topic-practice/topics', payload);
        return response.data;
    },

    getTopicPracticeParticipants: async (examId: number): Promise<TopicPracticeParticipant[]> => {
        const response = await axios.get(`/admin/exams/${examId}/topic-practice/participants`);
        return response.data.data || [];
    },

    setTopicPracticeTopic: async (examId: number, topicId: number): Promise<{ message: string; data: { topicId: number; topicName: string } }> => {
        const response = await axios.put(`/admin/exams/${examId}/topic-practice`, { topicId });
        return response.data;
    },

    // Update exam status
    updateExamStatus: async (examId: number, status: 'draft' | 'published' | 'archived') => {
        const response = await axios.put(`/admin/exams/${examId}`, { status });
        return response.data;
    },

    normalizeExamFormulas: async (examId: number): Promise<NormalizeFormulaResult> => {
        const response = await axios.post(`/admin/exams/${examId}/normalize-formulas`);
        return response.data;
    },

    reviewExamQuality: async (examId: number, data: AdminExamAiModePayload = {}): Promise<StoredExamReviewResult> => {
        const response = await axios.post(`/admin/exams/${examId}/review-quality`, data, {
            timeout: data.qualityMode === 'deep' ? 1800000 : 900000,
        });
        return response.data;
    },

    reviewQuestionQuality: async (examId: number, questionId: number, data: AdminExamAiModePayload = {}): Promise<StoredExamReviewResult> => {
        const response = await axios.post(`/admin/exams/${examId}/questions/${questionId}/ai-review`, data, {
            timeout: data.qualityMode === 'deep' ? 900000 : 300000,
        });
        return response.data;
    },

    fixQuestionExplanation: async (
        examId: number,
        questionId: number,
        data: AdminExamAiModePayload & { reviewNote?: string; explanationIssues?: string[] } = {},
    ): Promise<FixQuestionExplanationResult> => {
        const response = await axios.post(`/admin/exams/${examId}/questions/${questionId}/fix-explanation`, data, {
            timeout: data.qualityMode === 'deep' ? 900000 : 300000,
        });
        return response.data;
    },

    applyExamReviewFixes: async (
        examId: number,
        data: AdminExamAiModePayload & { reviews: ImportedQuestionAiReview[]; applySafeFormulas?: boolean; applySuggestedAnswers?: boolean },
    ): Promise<ApplyExamReviewFixesResult> => {
        const response = await axios.post(`/admin/exams/${examId}/apply-ai-review-fixes`, data, {
            timeout: data.qualityMode === 'deep' ? 1800000 : 900000,
        });
        return response.data;
    },

    applyDisplayFormatFixes: async (examId: number, data: AdminExamAiModePayload = {}): Promise<ApplyExamReviewFixesResult> => {
        const response = await axios.post(`/admin/exams/${examId}/apply-display-format-fixes`, data, {
            timeout: data.qualityMode === 'deep' ? 1800000 : 600000,
        });
        return response.data;
    },

    generateMissingExplanations: async (examId: number, data: AdminExamAiModePayload = {}): Promise<GenerateMissingExplanationsResult> => {
        const response = await axios.post(`/admin/exams/${examId}/generate-missing-explanations`, data, {
            timeout: data.qualityMode === 'deep' ? 1800000 : 1200000,
        });
        return response.data;
    },

    polishExplanations: async (examId: number, data: AdminExamAiModePayload = {}): Promise<GenerateMissingExplanationsResult> => {
        const response = await axios.post(`/admin/exams/${examId}/polish-explanations`, data, {
            timeout: data.qualityMode === 'deep' ? 1800000 : 600000,
        });
        return response.data;
    },

    normalizeManyExamFormulas: async (data: { subject?: string; limit?: number } = {}): Promise<NormalizeFormulaResult> => {
        const response = await axios.post('/admin/exams/normalize-formulas', data);
        return response.data;
    },

    // Set exam schedule (start/end time for phong-thi)
    getSchedule: async (examId: number): Promise<RoomExamSchedule> => {
        const response = await axios.get(`/admin/exams/${examId}/schedule`);
        return response.data.data;
    },

    setSchedule: async (examId: number, data: {
        start_time: string;
        end_time?: string | null;
        maxParticipants?: number;
        reason?: string;
    }) => {
        const response = await axios.put(`/admin/exams/${examId}/schedule`, data);
        return response.data;
    },

    clearSchedule: async (examId: number, reason?: string) => {
        const response = await axios.delete(`/admin/exams/${examId}/schedule`, { data: { reason } });
        return response.data;
    },

    // P2: Reorder questions
    reorderQuestions: async (examId: number, orderedIds: number[]) => {
        const response = await axios.put(`/admin/exams/${examId}/questions/reorder`, { orderedIds });
        return response.data;
    },

    // ── Fill blank group (pool + sub-items) ──────────────────────────────────
    insertFillBlankGroup: async (examId: number, data: any) => {
        const response = await axios.post(`/admin/exams/${examId}/fill-blank-group`, data);
        return response.data;
    },
    updateFillBlankGroup: async (examId: number, groupId: number, data: any) => {
        const response = await axios.put(`/admin/exams/${examId}/fill-blank-group/${groupId}`, data);
        return response.data;
    },
    deleteFillBlankGroup: async (examId: number, groupId: number) => {
        const response = await axios.delete(`/admin/exams/${examId}/fill-blank-group/${groupId}`);
        return response.data;
    },

    // ── Reading passage group (passage + sub-questions) ───────────────────────
    insertReadingPassageGroup: async (examId: number, data: any) => {
        const response = await axios.post(`/admin/exams/${examId}/reading-passage-group`, data);
        return response.data;
    },
    updateReadingPassageGroup: async (examId: number, groupId: number, data: any) => {
        const response = await axios.put(`/admin/exams/${examId}/reading-passage-group/${groupId}`, data);
        return response.data;
    },
    deleteReadingPassageGroup: async (examId: number, groupId: number) => {
        const response = await axios.delete(`/admin/exams/${examId}/reading-passage-group/${groupId}`);
        return response.data;
    },
};
