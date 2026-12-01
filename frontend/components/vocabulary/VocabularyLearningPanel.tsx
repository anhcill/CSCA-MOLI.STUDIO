'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { FiBarChart2, FiBookOpen, FiCheckSquare, FiLayers } from 'react-icons/fi';
import { vocabularyReviewApi, type VocabularyReviewFilters } from '@/lib/api/vocabulary';
import type { VocabularyReviewDashboard } from '@/lib/types/vocabulary';
import FlashcardSession from './FlashcardSession';
import MiniTestPanel from './MiniTestPanel';
import ReviewStatsPanel from './ReviewStatsPanel';

export type VocabTopicTab = 'words' | 'flashcard' | 'test' | 'stats';

interface Props {
  subject?: string;
  topic?: string;
  wordCount?: number;
  activeTab?: VocabTopicTab;
  onTabChange?: (tab: VocabTopicTab) => void;
}

export default function VocabularyLearningPanel({
  subject,
  topic,
  wordCount = 0,
  activeTab: controlledTab,
  onTabChange,
}: Props) {
  const filters = useMemo<VocabularyReviewFilters>(() => ({ subject, topic }), [subject, topic]);
  const [dashboard, setDashboard] = useState<VocabularyReviewDashboard | null>(null);
  const [loading, setLoading] = useState(false);
  const [internalTab, setInternalTab] = useState<VocabTopicTab>('words');

  const activeTab = controlledTab ?? internalTab;
  const setTab = (next: VocabTopicTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  const loadDashboard = useCallback(async () => {
    try {
      setLoading(true);
      const data = await vocabularyReviewApi.getDashboard(filters);
      setDashboard(data);
    } catch {
      setDashboard(null);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const tabs: Array<{ key: VocabTopicTab; label: string; icon: typeof FiBookOpen; badge?: number }> = [
    { key: 'words', label: 'Danh sách từ', icon: FiBookOpen, badge: wordCount > 0 ? wordCount : undefined },
    { key: 'flashcard', label: 'Flashcard', icon: FiLayers },
    { key: 'test', label: 'Mini Test', icon: FiCheckSquare },
    { key: 'stats', label: 'Tiến độ ôn tập', icon: FiBarChart2 },
  ];

  return (
    <div className="mb-6 space-y-4">
      {/* Compact 4-metric overview strip */}
      <ReviewStatsPanel data={dashboard} loading={loading} onRefresh={loadDashboard} compact />

      {/* Clean high-contrast sub-tabs */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200/90 bg-white/95 p-1.5 shadow-sm dark:border-slate-800 dark:bg-[#11192c]/95">
        {tabs.map(({ key, label, icon: Icon, badge }) => {
          const isActive = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-extrabold transition-all sm:flex-none sm:text-sm ${
                isActive
                  ? 'bg-sky-600 text-white shadow-sm dark:bg-sky-500 dark:text-slate-950'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
              }`}
            >
              <Icon size={15} />
              <span>{label}</span>
              {badge !== undefined && (
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[11px] font-black tabular-nums ${
                    isActive
                      ? 'bg-white/20 text-white dark:bg-slate-950/20 dark:text-slate-950'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active sub-tab panel (when not viewing word list) */}
      {activeTab === 'flashcard' && (
        <FlashcardSession filters={filters} onReviewed={loadDashboard} />
      )}
      {activeTab === 'test' && (
        <MiniTestPanel filters={filters} onSubmitted={loadDashboard} />
      )}
      {activeTab === 'stats' && (
        <ReviewStatsPanel data={dashboard} loading={loading} onRefresh={loadDashboard} />
      )}
    </div>
  );
}
