'use client';

import { memo } from 'react';
import {
  FiBookOpen,
  FiCheckCircle,
  FiCpu,
  FiEye,
  FiFlag,
  FiRotateCw,
  FiStar,
  FiXCircle,
} from 'react-icons/fi';
import BilingualMathText from './BilingualMathText';
import QuestionExplanationBlock from './QuestionExplanationBlock';
import ReviewAIButtons from './ReviewAIButtons';
import RichMathText from '@/components/common/RichMathText';
import type { QuestionResult, QuestionReviewStatus, ReviewAIMode } from './types';
import { getOptionToneClass, getReviewCardClass } from './utils';

export interface IndexedReviewItem {
  q: QuestionResult;
  originalIndex: number;
  status: QuestionReviewStatus;
  qKey: string;
  isSavedInNotebook: boolean;
}

interface ReviewQuestionCardProps {
  item: IndexedReviewItem;
  showPassage: boolean;
  languageMode: string;
  explanationLanguageMode: string;
  retryMistakeMode: boolean;
  retryPickedKey: string | null;
  isManuallyRevealed: boolean;
  isReported: boolean;
  isRoomExam: boolean;
  onToggleMistakeNotebook: (question: QuestionResult, index: number) => void;
  onReportQuestion: (question: QuestionResult) => void;
  onSelectRetryOption: (qKey: string, optionKey: string) => void;
  onRevealRetryQuestion: (qKey: string) => void;
  onResetSingleRetryQuestion: (qKey: string) => void;
  onOpenReviewAI: (question: QuestionResult, mode: ReviewAIMode) => void;
  onOpenGradeModal: (question: QuestionResult) => void;
}

function ReviewQuestionCard({
  item,
  showPassage,
  languageMode,
  explanationLanguageMode,
  retryMistakeMode,
  retryPickedKey,
  isManuallyRevealed,
  isReported,
  isRoomExam,
  onToggleMistakeNotebook,
  onReportQuestion,
  onSelectRetryOption,
  onRevealRetryQuestion,
  onResetSingleRetryQuestion,
  onOpenReviewAI,
  onOpenGradeModal,
}: ReviewQuestionCardProps) {
  const { q, originalIndex, status, qKey, isSavedInNotebook } = item;
  const isEssayQuestion = q.question_type === 'essay' || q.question_type === 'translation';
  const questionId = q.question_id || q.id;

  const isRevealedInRetry = Boolean(retryPickedKey) || isManuallyRevealed;
  const hideAnswersForRetry = retryMistakeMode && !isRevealedInRetry;

  const retryPickedOption = retryPickedKey
    ? (q.options ?? []).find((o) => o.key === retryPickedKey)
    : undefined;
  const isRetryCorrect = retryPickedKey
    ? Boolean(retryPickedOption?.is_correct || retryPickedKey === q.correct_answer_key)
    : false;

  const borderCls = hideAnswersForRetry
    ? 'bg-amber-50/40 border-amber-300 dark:bg-slate-900/90 dark:border-amber-700/60'
    : retryMistakeMode && retryPickedKey
      ? isRetryCorrect
        ? 'bg-emerald-50/80 border-emerald-300 dark:bg-emerald-950/25 dark:border-emerald-800/70'
        : 'bg-rose-50/80 border-rose-300 dark:bg-rose-950/25 dark:border-rose-800/70'
      : getReviewCardClass(status);

  return (
    <div
      className={`rounded-xl border-2 p-5 transition-all ${borderCls}`}
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 320px' }}
    >
      {/* Passage */}
      {showPassage && (
        <div className="bg-purple-50 border border-purple-200 rounded-lg p-4 mb-4 dark:bg-purple-950/25 dark:border-purple-900/60">
          <p className="text-xs font-bold text-purple-700 mb-2 uppercase tracking-wide dark:text-purple-200">Đoạn văn</p>
          <p className="text-gray-800 leading-relaxed dark:text-gray-100">{q.passage_text}</p>
        </div>
      )}

      {/* Question Header */}
      <div className="flex items-start gap-3 mb-4">
        <div className="flex-shrink-0 mt-0.5">
          {hideAnswersForRetry ? (
            <div className="flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 border-amber-500 bg-amber-100 text-[11px] font-black text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              ?
            </div>
          ) : retryMistakeMode && retryPickedKey ? (
            isRetryCorrect ? (
              <FiCheckCircle className="text-emerald-600 dark:text-emerald-400" size={22} />
            ) : (
              <FiXCircle className="text-rose-600 dark:text-rose-400" size={22} />
            )
          ) : (
            <>
              {status === 'correct' && <FiCheckCircle className="text-green-600" size={22} />}
              {status === 'incorrect' && <FiXCircle className="text-red-600" size={22} />}
              {status === 'unanswered' && <div className="w-[22px] h-[22px] rounded-full border-2 border-gray-300" />}
            </>
          )}
        </div>
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide dark:text-gray-400">
              Câu {q.sub_question_number || q.question_number || originalIndex + 1}
              {q.difficulty && (
                <span className={`ml-2 px-1.5 py-0.5 rounded text-[10px] font-medium ${
                  q.difficulty === 'easy' ? 'bg-green-100 text-green-700 dark:bg-green-950/40 dark:text-green-300' :
                  q.difficulty === 'hard' ? 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300' :
                  'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                }`}>
                  {q.difficulty === 'easy' ? 'Dễ' : q.difficulty === 'hard' ? 'Khó' : 'TB'}
                </span>
              )}
            </span>
            {!hideAnswersForRetry && status === 'incorrect' && q.selected_answer_key && (
              <span className="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded dark:bg-red-950/40 dark:text-red-300">
                Bạn: {q.selected_answer_key}
              </span>
            )}
            {hideAnswersForRetry && (
              <span className="text-xs bg-amber-100 text-amber-800 px-2 py-0.5 rounded font-bold dark:bg-amber-950/60 dark:text-amber-300">
                🔥 Đang ẩn đáp án · Hãy chọn lại
              </span>
            )}
            {(q.topic_name || q.question_category) && (
              <span className="text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded dark:bg-slate-800 dark:text-slate-300">
                {q.topic_name || q.question_category}
              </span>
            )}
            <span className="ml-auto text-xs text-gray-400">{q.points} điểm</span>
          </div>
          <BilingualMathText
            primary={q.question_text}
            secondary={q.question_text_cn}
            tertiary={q.question_text_en}
            languageMode={languageMode}
            className="exam-math-readable text-gray-900 font-medium leading-relaxed dark:text-gray-100"
          />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleMistakeNotebook(q, originalIndex)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                isSavedInNotebook
                  ? 'border-amber-400 bg-amber-100 text-amber-900 hover:bg-amber-200 dark:border-amber-600 dark:bg-amber-950/60 dark:text-amber-200'
                  : 'border-amber-200 bg-white text-amber-800 hover:bg-amber-50 dark:border-slate-700 dark:bg-slate-800 dark:text-amber-300 dark:hover:bg-slate-700'
              }`}
            >
              <FiStar size={13} className={isSavedInNotebook ? 'fill-amber-500 text-amber-500' : 'text-amber-500'} />
              {isSavedInNotebook ? '⭐ Đã lưu vào Sổ Tay Câu Sai' : '⭐ Lưu vào Sổ Tay Câu Sai'}
            </button>

            <button
              type="button"
              onClick={() => onReportQuestion(q)}
              disabled={!questionId || isReported}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                isReported
                  ? 'cursor-default border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {isReported ? <FiCheckCircle size={13} /> : <FiFlag size={13} />}
              {isReported ? 'Đã báo lỗi' : 'Báo lỗi'}
            </button>
          </div>
        </div>
      </div>

      {/* Options */}
      <div className="space-y-2 ml-8">
        {(q.options ?? []).map((opt) => {
          const isCorrect = opt.is_correct || opt.key === q.correct_answer_key;
          const isOriginalUserPick = q.selected_answer_key === opt.key;
          const isRetryUserPick = retryPickedKey === opt.key;

          if (hideAnswersForRetry) {
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => onSelectRetryOption(qKey, opt.key)}
                className="group flex w-full items-start gap-2.5 rounded-lg border-2 border-gray-200 bg-white p-3 text-left transition-all hover:border-amber-500 hover:bg-amber-50/70 dark:border-gray-700 dark:bg-gray-900/80 dark:hover:border-amber-500 dark:hover:bg-amber-950/30"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-gray-300 bg-gray-50 text-xs font-black text-gray-700 transition-colors group-hover:border-amber-500 group-hover:bg-amber-500 group-hover:text-white dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200">
                  {opt.key}
                </span>
                <div className="flex-1 pt-0.5">
                  <BilingualMathText
                    primary={opt.text}
                    secondary={opt.text_cn}
                    tertiary={opt.text_en}
                    languageMode={languageMode}
                    className="exam-math-readable text-sm text-gray-800 dark:text-gray-100"
                    secondaryClassName="mt-1 text-xs text-gray-500 dark:text-gray-400"
                  />
                </div>
                <span className="ml-auto self-center text-xs font-bold text-amber-600 opacity-0 transition-opacity group-hover:opacity-100 dark:text-amber-400">
                  Chọn {opt.key} →
                </span>
              </button>
            );
          }

          const effectiveUserPick = retryMistakeMode && retryPickedKey ? isRetryUserPick : isOriginalUserPick;
          const tone = getOptionToneClass(isCorrect, effectiveUserPick);

          return (
            <div key={opt.key} className={`flex items-start gap-2 p-3 rounded-lg border-2 ${tone.bg} ${tone.border}`}>
              <span className={`font-bold text-sm shrink-0 ${tone.text}`}>{opt.key}.</span>
              <div className="flex-1">
                <BilingualMathText
                  primary={opt.text}
                  secondary={opt.text_cn}
                  tertiary={opt.text_en}
                  languageMode={languageMode}
                  className={`exam-math-readable text-sm ${tone.text}`}
                  secondaryClassName={`mt-1 text-xs ${tone.secondary}`}
                />
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-1.5 shrink-0">
                {isCorrect && (
                  <span className="text-green-700 font-bold text-xs dark:text-green-300">✓ Đúng</span>
                )}
                {retryMistakeMode && isRetryUserPick && !isCorrect && (
                  <span className="text-red-700 font-bold text-xs dark:text-red-300">✗ Bạn vừa chọn</span>
                )}
                {!retryMistakeMode && isOriginalUserPick && !isCorrect && (
                  <span className="text-red-700 font-bold text-xs dark:text-red-300">✗ Bạn chọn</span>
                )}
                {retryMistakeMode && isOriginalUserPick && (
                  <span className="rounded bg-gray-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                    Lần thi: {opt.key}
                  </span>
                )}
              </div>
            </div>
          );
        })}

        {/* Retry Result Feedback Banner */}
        {retryMistakeMode && retryPickedKey && (
          <div
            className={`mt-3 flex flex-col gap-2 rounded-xl border p-3.5 sm:flex-row sm:items-center sm:justify-between ${
              isRetryCorrect
                ? 'border-emerald-300 bg-emerald-100/80 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200'
                : 'border-rose-300 bg-rose-100/80 text-rose-900 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-200'
            }`}
          >
            <div className="text-xs font-bold sm:text-sm">
              {isRetryCorrect ? (
                <span>
                  🎉 Chính xác! Bạn đã chọn đúng đáp án <strong>{retryPickedKey}</strong> trong lần tự kiểm tra lại.
                </span>
              ) : (
                <span>
                  ❌ Chưa đúng! Bạn vừa chọn <strong>{retryPickedKey}</strong>, đáp án đúng là{' '}
                  <strong>{q.correct_answer_key}</strong>. Xem kỹ giải thích chi tiết bên dưới nhé!
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => onResetSingleRetryQuestion(qKey)}
              className="inline-flex w-fit shrink-0 items-center gap-1 rounded-lg border border-current/25 bg-white/80 px-2.5 py-1 text-xs font-black transition hover:bg-white dark:bg-slate-900/70"
            >
              <FiRotateCw size={12} /> Chọn lại câu này
            </button>
          </div>
        )}

        {!hideAnswersForRetry && !q.selected_answer_key && (
          <p className="text-sm text-gray-400 italic dark:text-gray-500">
            Bạn đã bỏ qua · Đáp án đúng: <strong className="text-gray-600 dark:text-gray-300">{q.correct_answer_key}</strong>
          </p>
        )}
      </div>

      {/* Essay/Translation answer display */}
      {isEssayQuestion && !hideAnswersForRetry && (
        <div className="mt-4 ml-8 space-y-3">
          <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 dark:bg-indigo-950/25 dark:border-indigo-900/60">
            <p className="text-xs font-bold text-indigo-700 mb-1 dark:text-indigo-200">✍️ Câu trả lời của bạn</p>
            <RichMathText value={q.selected_answer_text || 'Chưa trả lời'} className="text-sm text-gray-800 leading-relaxed dark:text-gray-100" />
          </div>
          <div className="bg-green-50 border border-green-200 rounded-xl p-4 dark:bg-green-950/25 dark:border-green-900/60">
            <p className="text-xs font-bold text-green-700 mb-1 dark:text-green-200">✓ Đáp án mẫu</p>
            <BilingualMathText
              primary={q.correct_answer_text}
              secondary={q.correct_answer_text_cn}
              tertiary={q.correct_answer_text_en}
              languageMode={languageMode}
              className="text-sm text-gray-800 dark:text-gray-100"
              secondaryClassName="mt-1 text-xs text-green-700 dark:text-green-300"
            />
          </div>
        </div>
      )}

      {/* Explanation or Hidden Retry Prompt */}
      {hideAnswersForRetry ? (
        <div className="mt-4 sm:ml-8 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-amber-300 bg-amber-50/70 px-4 py-3 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/25 dark:text-amber-200">
          <span>
            👆 Hãy bấm chọn một phương án <strong>A, B, C, D</strong> phía trên để kiểm tra đáp án và mở lời giải chi tiết.
          </span>
          <button
            type="button"
            onClick={() => onRevealRetryQuestion(qKey)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-100 dark:border-amber-600 dark:bg-slate-800 dark:text-amber-200"
          >
            <FiEye size={13} /> Xem đáp án &amp; lời giải
          </button>
        </div>
      ) : (
        <QuestionExplanationBlock question={q} languageMode={explanationLanguageMode} className="mt-4 sm:ml-8" />
      )}

      {/* AI buttons & Mistake Notebook action */}
      {!isRoomExam && !isEssayQuestion && (
        <div className="mt-3 ml-8 flex items-center gap-3 flex-wrap">
          <ReviewAIButtons
            status={status}
            onOpen={(mode) => onOpenReviewAI(q, mode)}
          />
          <button
            type="button"
            onClick={() => onToggleMistakeNotebook(q, originalIndex)}
            className={`text-sm font-medium flex items-center gap-1.5 transition-colors ${
              isSavedInNotebook
                ? 'text-amber-600 hover:text-amber-700 dark:text-amber-400'
                : 'text-red-600 hover:text-red-800 dark:text-rose-400 dark:hover:text-rose-300'
            }`}
          >
            <FiBookOpen size={14} />
            {isSavedInNotebook ? 'Đã lưu vào Sổ tay câu sai' : 'Lưu vào Sổ tay câu sai'}
          </button>
        </div>
      )}

      {/* Grade essay button */}
      {isEssayQuestion && (
        <div className="mt-3 ml-8">
          <button
            type="button"
            onClick={() => onOpenGradeModal(q)}
            className="text-sm text-orange-600 hover:text-orange-800 font-medium flex items-center gap-1.5"
          >
            <FiCpu size={14} /> Chấm bài bằng AI
          </button>
        </div>
      )}
    </div>
  );
}

export default memo(ReviewQuestionCard);
