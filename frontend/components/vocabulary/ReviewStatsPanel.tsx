'use client';

import { FiActivity, FiCalendar, FiCheckCircle, FiRefreshCw, FiTarget } from 'react-icons/fi';
import type { VocabularyReviewDashboard } from '@/lib/types/vocabulary';
import { type AppLanguage, useLanguage } from '@/context/LanguageContext';

interface Props {
  data: VocabularyReviewDashboard | null;
  loading?: boolean;
  onRefresh?: () => void;
  compact?: boolean;
}

const NUMBER_LOCALES: Record<AppLanguage, string> = {
  vi: 'vi-VN',
  en: 'en-US',
  zh: 'zh-CN',
};

const numberValue = (value: number | undefined, language: AppLanguage) =>
  Number(value || 0).toLocaleString(NUMBER_LOCALES[language]);

export default function ReviewStatsPanel({ data, loading, onRefresh, compact = false }: Props) {
  const { language, t } = useLanguage();
  const summary = data?.summary;
  const stats = [
    {
      labelKey: 'vocab.dueToday',
      value: summary?.due_today,
      icon: FiCalendar,
      iconTone: 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300',
      valueTone: 'text-sky-700 dark:text-sky-300',
      cardTone: 'border-sky-100/90 bg-sky-50/40 dark:border-sky-500/20 dark:bg-sky-500/5',
    },
    {
      labelKey: 'vocab.weakWords',
      value: summary?.weak_words,
      icon: FiTarget,
      iconTone: 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300',
      valueTone: 'text-rose-700 dark:text-rose-300',
      cardTone: 'border-rose-100/90 bg-rose-50/40 dark:border-rose-500/20 dark:bg-rose-500/5',
    },
    {
      labelKey: 'vocab.mastered',
      value: summary?.mastered_words,
      icon: FiCheckCircle,
      iconTone: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
      valueTone: 'text-emerald-700 dark:text-emerald-300',
      cardTone: 'border-emerald-100/90 bg-emerald-50/40 dark:border-emerald-500/20 dark:bg-emerald-500/5',
    },
    {
      labelKey: 'vocab.started',
      value: summary?.started_words,
      icon: FiActivity,
      iconTone: 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300',
      valueTone: 'text-violet-700 dark:text-violet-300',
      cardTone: 'border-violet-100/90 bg-violet-50/40 dark:border-violet-500/20 dark:bg-violet-500/5',
    },
  ];

  if (compact) {
    return (
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {stats.map(({ labelKey, value, icon: Icon, iconTone, valueTone, cardTone }) => (
          <div
            key={labelKey}
            className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 ${cardTone}`}
          >
            <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${iconTone}`}>
              <Icon size={16} />
            </div>
            <div className="min-w-0">
              <p className={`text-lg font-black leading-tight tabular-nums ${valueTone}`}>
                {numberValue(value, language)}
              </p>
              <p className="truncate text-[11px] font-bold text-slate-500 dark:text-slate-400">
                {t(labelKey)}
              </p>
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <section className="rounded-3xl border border-slate-200/90 bg-white/95 p-5 shadow-sm dark:border-slate-800 dark:bg-[#11192c]/95">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-slate-900 dark:text-white">{t('vocab.reviewTitle')}</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('vocab.reviewDesc')}</p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-sky-600 transition hover:bg-sky-50 dark:border-slate-700 dark:bg-slate-800 dark:text-sky-300 dark:hover:bg-slate-700"
          title={t('vocab.refreshStats')}
        >
          <FiRefreshCw size={15} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(({ labelKey, value, icon: Icon, iconTone, valueTone, cardTone }) => (
          <div key={labelKey} className={`rounded-2xl border p-4 ${cardTone}`}>
            <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${iconTone}`}>
              <Icon size={18} />
            </div>
            <p className={`mt-3 text-2xl font-black tabular-nums ${valueTone}`}>{numberValue(value, language)}</p>
            <p className="mt-0.5 text-xs font-bold text-slate-600 dark:text-slate-300">{t(labelKey)}</p>
          </div>
        ))}
      </div>

      {data?.topics?.length ? (
        <div className="mt-5 overflow-x-auto rounded-2xl border border-slate-100 dark:border-slate-800">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/80 text-left text-xs font-extrabold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
                <th className="py-2.5 pl-4 pr-3">{t('vocab.topic')}</th>
                <th className="px-3 py-2.5 text-right">{t('vocab.due')}</th>
                <th className="px-3 py-2.5 text-right">{t('vocab.weak')}</th>
                <th className="py-2.5 pl-3 pr-4 text-right">{t('vocab.mastered')}</th>
              </tr>
            </thead>
            <tbody>
              {data.topics.slice(0, 8).map((topic) => (
                <tr key={`${topic.subject}-${topic.topic}`} className="border-b border-slate-100 last:border-0 dark:border-slate-800/80">
                  <td className="py-2.5 pl-4 pr-3 font-bold text-slate-800 dark:text-slate-100">{topic.topic}</td>
                  <td className="px-3 py-2.5 text-right font-bold tabular-nums text-sky-600 dark:text-sky-300">{numberValue(topic.due_now, language)}</td>
                  <td className="px-3 py-2.5 text-right font-bold tabular-nums text-rose-600 dark:text-rose-300">{numberValue(topic.weak_words, language)}</td>
                  <td className="py-2.5 pl-3 pr-4 text-right font-bold tabular-nums text-emerald-600 dark:text-emerald-300">{numberValue(topic.mastered_words, language)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
