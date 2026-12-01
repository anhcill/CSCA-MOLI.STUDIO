'use client';

import { useState } from 'react';
import { FiCheckCircle, FiPlay, FiXCircle } from 'react-icons/fi';
import { vocabularyReviewApi, type VocabularyReviewFilters } from '@/lib/api/vocabulary';
import type { MiniTestQuestion, MiniTestResult } from '@/lib/types/vocabulary';
import { useLanguage } from '@/context/LanguageContext';

interface Props {
  filters: VocabularyReviewFilters;
  onSubmitted?: () => void;
}

export default function MiniTestPanel({ filters, onSubmitted }: Props) {
  const { t, format } = useLanguage();
  const [questions, setQuestions] = useState<MiniTestQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [result, setResult] = useState<MiniTestResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const startTest = async () => {
    try {
      setLoading(true);
      setError('');
      setResult(null);
      setAnswers({});
      const data = await vocabularyReviewApi.getMiniTest({ ...filters, limit: 10 });
      setQuestions(data);
    } catch (err: any) {
      setError(err.response?.status === 401 ? t('vocab.loginRequiredTest') : t('vocab.loadTestError'));
    } finally {
      setLoading(false);
    }
  };

  const submit = async () => {
    try {
      setLoading(true);
      const payload = questions.map((q) => ({
        vocabulary_id: q.vocabulary_id,
        answer: answers[q.vocabulary_id] || '',
      }));
      const data = await vocabularyReviewApi.submitMiniTest(payload);
      setResult(data);
      onSubmitted?.();
    } catch {
      setError(t('vocab.submitTestError'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="rounded-3xl border border-slate-200/90 bg-white/95 p-5 shadow-sm dark:border-slate-800 dark:bg-[#11192c]/95">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-lg font-black text-slate-900 dark:text-white">{t('vocab.miniTestTitle')}</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('vocab.miniTestDesc')}</p>
        </div>
        <button
          type="button"
          onClick={startTest}
          disabled={loading}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60 dark:bg-violet-600 dark:hover:bg-violet-500 sm:w-auto"
        >
          <FiPlay size={14} /> {t('vocab.createTest')}
        </button>
      </div>

      {error && (
        <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-semibold text-rose-700 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-200">
          {error}
        </p>
      )}

      {result ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-5 dark:border-slate-800 dark:bg-slate-900/80">
          <p className="text-2xl font-black text-slate-900 dark:text-white">
            {format('vocab.correctCount', { score: result.score, total: result.total })}
          </p>
          <div className="mt-4 space-y-2.5">
            {result.results.map((item) => (
              <div
                key={item.vocabulary_id}
                className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-sm dark:border-slate-800 dark:bg-[#11192c]"
              >
                {item.correct ? (
                  <FiCheckCircle className="mt-0.5 shrink-0 text-emerald-500" size={16} />
                ) : (
                  <FiXCircle className="mt-0.5 shrink-0 text-rose-500" size={16} />
                )}
                <div className="min-w-0">
                  <span className="exam-content-text font-extrabold text-slate-900 dark:text-white">{item.word_cn}</span>
                  <span className="text-sky-600 dark:text-sky-300"> ({item.pinyin})</span>
                  <span className="text-slate-600 dark:text-slate-300"> · {t('vocab.answerLabel')} {item.correct_answer}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : questions.length ? (
        <>
          <div className="space-y-4">
            {questions.map((question, index) => (
              <div
                key={question.vocabulary_id}
                className="rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-900/70"
              >
                <div className="flex flex-wrap items-baseline gap-2 sm:gap-3">
                  <span className="rounded-md bg-sky-100 px-2 py-0.5 text-xs font-black text-sky-700 dark:bg-sky-500/20 dark:text-sky-200">
                    #{index + 1}
                  </span>
                  <span className="exam-content-text text-2xl font-black text-slate-900 dark:text-white">
                    {question.word_cn}
                  </span>
                  <span className="text-sm font-semibold italic text-sky-600 dark:text-sky-300">
                    {question.pinyin}
                  </span>
                  {question.word_en && (
                    <span className="text-sm text-slate-500 dark:text-slate-400">/ {question.word_en}</span>
                  )}
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {question.choices.map((choice) => {
                    const selected = answers[question.vocabulary_id] === choice;
                    return (
                      <button
                        key={choice}
                        type="button"
                        onClick={() => setAnswers((prev) => ({ ...prev, [question.vocabulary_id]: choice }))}
                        className={`rounded-xl border-2 px-3.5 py-2.5 text-left text-sm font-bold transition ${
                          selected
                            ? 'border-sky-500 bg-sky-50 text-sky-900 shadow-sm dark:border-sky-400 dark:bg-sky-500/20 dark:text-sky-100'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50/40 dark:border-slate-700 dark:bg-[#0f172a] dark:text-slate-200 dark:hover:border-sky-400/60 dark:hover:bg-slate-800'
                        }`}
                      >
                        {choice}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={submit}
            disabled={loading || questions.some((q) => !answers[q.vocabulary_id])}
            className="mt-4 w-full rounded-xl bg-sky-600 px-4 py-3 text-sm font-black text-white shadow-sm transition hover:bg-sky-700 disabled:opacity-45 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
          >
            {t('vocab.submitTest')}
          </button>
        </>
      ) : (
        <div className="rounded-2xl border border-dashed border-indigo-200 bg-indigo-50/40 py-12 text-center text-sm font-semibold text-slate-600 dark:border-violet-500/30 dark:bg-violet-500/5 dark:text-slate-300">
          {t('vocab.emptyTest')}
        </div>
      )}
    </section>
  );
}
