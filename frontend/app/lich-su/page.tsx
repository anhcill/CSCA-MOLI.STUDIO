'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Header from '@/components/layout/Header';
import SubjectStudyShell from '@/components/layout/SubjectStudyShell';
import { useAuthStore } from '@/lib/store/authStore';
import examApi, { SUBJECT_SLUG_TO_CODE } from '@/lib/api/exams';
import {
  FiArrowRight,
  FiBarChart2,
  FiBookOpen,
  FiChevronRight,
  FiClock,
  FiLayers,
  FiLock,
  FiMonitor,
  FiRefreshCw,
  FiSearch,
  FiTrash2,
  FiX,
} from 'react-icons/fi';
import { useLanguage } from '@/context/LanguageContext';

interface HistoryItem {
  id: number;
  exam_id: number;
  exam_title: string;
  subject_name: string;
  subject_code: string;
  total_score: number;
  total_possible_score?: number | string;
  score_percentage?: number | string;
  total_correct: number;
  total_questions: number;
  time_spent: number;
  status: string;
  submitted_at?: string | null;
  submit_time?: string | null;
  attempt_number: number;
  is_room_exam?: boolean;
  review_locked?: boolean;
  exam_end_time?: string | null;
}

interface SubjectVisualMeta {
  hanzi: string;
  cnName: string;
  viName: string;
  stampCls: string;
}

const SUBJECT_META: Record<string, SubjectVisualMeta> = {
  MATH: {
    hanzi: '数',
    cnName: '数学',
    viName: 'Toán học',
    stampCls:
      'border-[#dfd0ba] bg-[#f8f0e3] text-[#7c3f1c] dark:border-amber-400/25 dark:bg-amber-500/12 dark:text-amber-200',
  },
  PHYSICS: {
    hanzi: '物',
    cnName: '物理',
    viName: 'Vật lý',
    stampCls:
      'border-sky-200/90 bg-sky-50/90 text-sky-800 dark:border-sky-400/25 dark:bg-sky-500/12 dark:text-sky-200',
  },
  CHEMISTRY: {
    hanzi: '化',
    cnName: '化学',
    viName: 'Hóa học',
    stampCls:
      'border-emerald-200/90 bg-emerald-50/90 text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-500/12 dark:text-emerald-200',
  },
  CHINESE_SOC: {
    hanzi: '文',
    cnName: '文科中文',
    viName: 'Tiếng Trung XH',
    stampCls:
      'border-rose-200/90 bg-rose-50/90 text-[#9f1239] dark:border-rose-400/25 dark:bg-rose-500/12 dark:text-rose-200',
  },
  CHINESE_SCI: {
    hanzi: '理',
    cnName: '理科中文',
    viName: 'Tiếng Trung TN',
    stampCls:
      'border-red-200/90 bg-red-50/90 text-[#991b1b] dark:border-red-400/25 dark:bg-red-500/12 dark:text-red-200',
  },
  CHINESE: {
    hanzi: '汉',
    cnName: '中文',
    viName: 'Tiếng Trung',
    stampCls:
      'border-rose-200/90 bg-rose-50/90 text-[#9f1239] dark:border-rose-400/25 dark:bg-rose-500/12 dark:text-rose-200',
  },
};

const DEFAULT_SUBJECT_META: SubjectVisualMeta = {
  hanzi: '卷',
  cnName: '综合',
  viName: 'Đề thi',
  stampCls:
    'border-stone-200 bg-stone-100 text-stone-700 dark:border-white/10 dark:bg-slate-800 dark:text-slate-300',
};

const HANZI_FONT_STYLE = {
  fontFamily:
    'var(--font-noto-sc), "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", serif',
} as const;

function attemptAccuracy(
  item: Pick<
    HistoryItem,
    'total_correct' | 'total_questions' | 'total_score' | 'total_possible_score' | 'score_percentage'
  >,
): number {
  const storedPercentage = Number(item.score_percentage);
  if (Number.isFinite(storedPercentage)) {
    return Math.max(0, Math.min(100, storedPercentage));
  }
  const possibleScore = Number(item.total_possible_score) || 0;
  if (possibleScore > 0) {
    return Math.max(0, Math.min(100, ((Number(item.total_score) || 0) / possibleScore) * 100));
  }
  const totalQuestions = Number(item.total_questions) || 0;
  if (totalQuestions > 0) {
    return Math.max(0, Math.min(100, ((Number(item.total_correct) || 0) / totalQuestions) * 100));
  }
  return Math.max(0, Math.min(100, (Number(item.total_score) || 0) * 10));
}

function attemptPassed(item: HistoryItem): boolean {
  return attemptAccuracy(item) >= 50;
}

function attemptScore(item: HistoryItem): number {
  return attemptAccuracy(item);
}

function formatScore100(score: number): string {
  const value = Math.max(0, Math.min(100, Number(score) || 0));
  return Number.isInteger(value) ? `${value}` : value.toFixed(1);
}

function scoreBadge(
  item: HistoryItem,
  t: (key: string) => string,
): { label: string; cls: string; scoreTextCls: string; barCls: string } {
  const accuracy = attemptAccuracy(item);
  if (accuracy >= 80) {
    return {
      label: t('history.excellent'),
      cls: 'border-emerald-200/90 bg-emerald-50/90 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/12 dark:text-emerald-300',
      scoreTextCls: 'text-emerald-700 dark:text-emerald-400',
      barCls: 'bg-emerald-500 dark:bg-emerald-400',
    };
  }
  if (accuracy >= 65) {
    return {
      label: t('history.good'),
      cls: 'border-sky-200/90 bg-sky-50/90 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/12 dark:text-sky-300',
      scoreTextCls: 'text-sky-700 dark:text-sky-300',
      barCls: 'bg-sky-500 dark:bg-sky-400',
    };
  }
  if (accuracy >= 50) {
    return {
      label: t('history.average'),
      cls: 'border-amber-200/90 bg-amber-50/90 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/12 dark:text-amber-300',
      scoreTextCls: 'text-amber-700 dark:text-amber-300',
      barCls: 'bg-amber-500 dark:bg-amber-400',
    };
  }
  return {
    label: t('history.weak'),
    cls: 'border-rose-200/80 bg-rose-50/85 text-[#b91c1c] dark:border-rose-500/25 dark:bg-rose-500/12 dark:text-rose-300',
    scoreTextCls: 'text-slate-900 dark:text-slate-100',
    barCls: 'bg-[#c81e2b] dark:bg-rose-400',
  };
}

function timeAgo(
  ts: string,
  t: (key: string) => string,
  format: (key: string, values: Record<string, string | number>) => string,
) {
  if (!ts) return t('history.noTime');
  const time = new Date(ts).getTime();
  if (Number.isNaN(time)) return t('history.noTime');
  const s = Math.max(0, (Date.now() - time) / 1000);
  if (s < 60) return t('history.justNow');
  if (s < 3600) return format('history.minutesAgo', { count: Math.floor(s / 60) });
  if (s < 86400) return format('history.hoursAgo', { count: Math.floor(s / 3600) });
  const d = Math.floor(s / 86400);
  if (d < 30) return format('history.daysAgo', { count: d });
  if (d < 365) return format('history.monthsAgo', { count: Math.floor(d / 30) });
  return format('history.yearsAgo', { count: Math.floor(d / 365) });
}

function formatTime(seconds: number) {
  if (!seconds) return '—';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function getAttemptResultHref(item: Pick<HistoryItem, 'id' | 'exam_id'>) {
  const examId = Number(item.exam_id);
  return Number.isFinite(examId) && examId > 0
    ? `/exam/${examId}/result?attemptId=${item.id}`
    : `/exam/result/${item.id}`;
}

function ChineseSealChop({ text = '考绩', compact = false }: { text?: string; compact?: boolean }) {
  return (
    <span
      aria-hidden="true"
      style={HANZI_FONT_STYLE}
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-[4px] border border-[#f5d0c5]/40 bg-[#b91c1c] font-bold leading-none text-[#fff8ee] shadow-[0_2px_8px_rgba(185,28,28,0.22)] dark:border-rose-300/25 dark:bg-[#c81e2b] dark:shadow-[0_2px_10px_rgba(200,30,43,0.3)] ${
        compact ? 'h-7 w-5 text-[9px] tracking-[0.06em]' : 'h-9 w-6 text-[10px] tracking-[0.08em]'
      }`}
    >
      <span className="[writing-mode:vertical-rl]">{text}</span>
    </span>
  );
}

function LatticeCornerOrnament() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 120 120"
      fill="none"
      className="pointer-events-none absolute right-0 top-0 h-28 w-28 text-[#b91c1c]/[0.055] dark:text-amber-200/[0.05]"
    >
      <path
        d="M120 12H76V36H96V24H86V28M120 44H56V12M120 76H88V56H108V66H98"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <rect x="64" y="44" width="14" height="14" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="44" cy="24" r="3" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

const HISTORY_CACHE_TTL_MS = 60_000;
const historyCache = new Map<string, { data: HistoryItem[]; fetchedAt: number }>();

export default function LichSuPage() {
  const router = useRouter();
  const { isAuthenticated, user } = useAuthStore();
  const { t, format } = useLanguage();
  const searchParams = useSearchParams();
  const subjectParam = searchParams.get('subject');
  const rawTypeParam = searchParams.get('type');
  const historyType = rawTypeParam === 'room' || rawTypeParam === 'practice' ? rawTypeParam : 'all';

  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [deletingAttemptId, setDeletingAttemptId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<HistoryItem | null>(null);
  const [page, setPage] = useState(1);
  const PER_PAGE = 10;

  const subjectCode = useMemo(
    () => (subjectParam ? (SUBJECT_SLUG_TO_CODE[subjectParam] || subjectParam.toUpperCase()) : undefined),
    [subjectParam],
  );

  const cacheKey = `${user?.id || 0}:${subjectCode || 'ALL'}:${historyType}`;

  const loadHistory = useCallback(
    async (forceRefresh = false) => {
      try {
        const cached = !forceRefresh ? historyCache.get(cacheKey) : null;
        if (cached && Date.now() - cached.fetchedAt < HISTORY_CACHE_TTL_MS) {
          setHistory(cached.data);
          setLoading(false);
          return;
        }

        setLoading(true);
        const data = await examApi.getHistory(
          subjectCode,
          100,
          historyType === 'all' ? undefined : historyType,
        );
        const list = data || [];
        historyCache.set(cacheKey, { data: list, fetchedAt: Date.now() });
        setHistory(list);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    },
    [cacheKey, subjectCode, historyType],
  );

  useEffect(() => {
    setPage(1);
    if (isAuthenticated) loadHistory();
    else setLoading(false);
  }, [isAuthenticated, loadHistory]);

  const displayFiltered = useMemo(() => {
    if (!subjectCode) return history;
    return history.filter((h) => h.subject_code === subjectCode);
  }, [history, subjectCode]);

  const searchedFiltered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return displayFiltered;
    return displayFiltered.filter((item) => {
      const title = (item.exam_title || `Đề #${item.exam_id}`).toLowerCase();
      const subject = (item.subject_name || item.subject_code || '').toLowerCase();
      return title.includes(q) || subject.includes(q);
    });
  }, [displayFiltered, searchQuery]);

  const passCount = useMemo(() => history.filter(attemptPassed).length, [history]);
  const filteredPassCount = useMemo(
    () => displayFiltered.filter(attemptPassed).length,
    [displayFiltered],
  );
  const roomCount = useMemo(
    () => displayFiltered.filter((h) => Boolean(h.is_room_exam)).length,
    [displayFiltered],
  );
  const practiceCount = displayFiltered.length - roomCount;

  const avgNumeric = useMemo(
    () =>
      displayFiltered.length
        ? displayFiltered.reduce((sum, h) => sum + attemptScore(h), 0) / displayFiltered.length
        : 0,
    [displayFiltered],
  );
  const bestNumeric = useMemo(
    () => (displayFiltered.length ? Math.max(...displayFiltered.map(attemptScore)) : 0),
    [displayFiltered],
  );
  const avgScore = formatScore100(avgNumeric);
  const bestScore = formatScore100(bestNumeric);
  const passRate = displayFiltered.length
    ? Math.round((filteredPassCount / displayFiltered.length) * 100)
    : 0;

  const totalPages = Math.ceil(searchedFiltered.length / PER_PAGE);
  const paged = useMemo(
    () => searchedFiltered.slice((page - 1) * PER_PAGE, page * PER_PAGE),
    [searchedFiltered, page],
  );

  useEffect(() => {
    setPage(1);
  }, [searchQuery]);

  useEffect(() => {
    if (totalPages > 0 && page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const subjects = useMemo(
    () => ['ALL', ...Array.from(new Set(history.map((h) => h.subject_code).filter(Boolean)))],
    [history],
  );

  const updateFilter = (key: 'type' | 'subject', value?: string) => {
    const url = new URL(window.location.href);
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
    const query = url.searchParams.toString();
    router.push(query ? `${url.pathname}?${query}` : url.pathname);
  };

  const handleDeleteAttempt = async (item: HistoryItem) => {
    if (deletingAttemptId) return;

    try {
      setDeletingAttemptId(item.id);
      await examApi.deleteHistoryAttempt(item.id);
      historyCache.clear();
      setHistory((current) => current.filter((attempt) => attempt.id !== item.id));
      setDeleteTarget(null);
    } catch (error) {
      console.error('Delete attempt history error:', error);
      alert((error as any)?.response?.data?.message || 'Không thể xóa lịch sử thi lúc này.');
    } finally {
      setDeletingAttemptId(null);
    }
  };

  const statsHref = subjectParam ? `/lich-su/thong-ke?subject=${subjectParam}` : '/lich-su/thong-ke';
  const activeSubjectVisual = subjectCode ? SUBJECT_META[subjectCode] : undefined;
  const headerSubtitle = loading
    ? t('history.loading')
    : format('history.subtitle', { total: displayFiltered.length, passed: filteredPassCount });

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2.5">
      <button
        type="button"
        onClick={() => loadHistory(true)}
        disabled={loading}
        className="inline-flex items-center gap-2 rounded-xl border border-[#e3d5c1] bg-[#fffdf9]/90 px-3.5 py-2 text-xs font-bold text-[#5a4533] transition-colors hover:border-[#b91c1c]/40 hover:text-[#b91c1c] disabled:opacity-50 dark:border-white/[0.1] dark:bg-[#0f172a]/85 dark:text-slate-200 dark:hover:border-rose-400/40 dark:hover:text-rose-200 sm:text-sm"
      >
        <FiRefreshCw size={14} className={loading ? 'animate-spin' : ''} />
        <span>{t('common.refresh')}</span>
      </button>
      <Link
        href={statsHref}
        className="inline-flex items-center gap-2 rounded-xl bg-[#b91c1c] px-4 py-2 text-xs font-bold text-[#fffdf9] shadow-sm shadow-[#b91c1c]/20 transition-colors hover:bg-[#991b1b] dark:bg-[#c81e2b] dark:hover:bg-[#b91c1c] sm:text-sm"
      >
        <FiBarChart2 size={14} />
        <span>{t('history.detailStats')}</span>
      </Link>
    </div>
  );

  if (!isAuthenticated && !loading) {
    const loginPrompt = (
      <div className="relative mx-auto max-w-2xl overflow-hidden rounded-2xl border border-[#e7dac7] bg-[#fffdf9]/95 p-8 text-center shadow-[0_14px_36px_-14px_rgba(92,58,28,0.12)] backdrop-blur-xl dark:border-white/[0.08] dark:bg-[#11192b]/92 dark:shadow-[0_16px_40px_-14px_rgba(0,0,0,0.45)] sm:p-11">
        <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#b91c1c] via-[#c9973e]/80 to-transparent" />
        <LatticeCornerOrnament />
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-rose-200/80 bg-rose-50 text-[#b91c1c] dark:border-rose-500/25 dark:bg-rose-500/12 dark:text-rose-300">
          <FiLock size={24} />
        </div>
        <p
          style={HANZI_FONT_STYLE}
          className="text-xs font-semibold tracking-[0.2em] text-[#9a7b5c] dark:text-amber-200/60"
        >
          成绩档案 · HỒ SƠ HỌC TẬP CSCA
        </p>
        <h2 className="mt-2 text-xl font-extrabold text-slate-900 dark:text-[#f7f3eb]">
          {t('history.loginTitle')}
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-stone-600 dark:text-slate-400">
          {t('history.loginDesc')}
        </p>
        <Link
          href="/login"
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#b91c1c] px-7 py-2.5 text-sm font-bold text-[#fffdf9] shadow-sm shadow-[#b91c1c]/20 transition-colors hover:bg-[#991b1b] dark:bg-[#c81e2b] dark:hover:bg-[#b91c1c]"
        >
          <span>{t('history.loginNow')}</span>
          <FiArrowRight size={15} />
        </Link>
      </div>
    );

    if (subjectParam) {
      return (
        <SubjectStudyShell
          title={t('history.title')}
          subtitle={t('history.loginDesc')}
          subjectSlug={subjectParam}
          activeSection="lich-su"
          searchPlaceholder={t('history.searchPlaceholder')}
        >
          {loginPrompt}
        </SubjectStudyShell>
      );
    }

    return (
      <div className="relative min-h-screen overflow-x-clip bg-[#fdfaf5] text-slate-800 dark:bg-[#0b1120] dark:text-slate-100">
        <div
          className="pointer-events-none fixed inset-0 z-0 bg-cover bg-center bg-no-repeat opacity-85 dark:hidden"
          style={{ backgroundImage: "url('/images/study-bg-20260705b.webp')" }}
        />
        <div className="pointer-events-none fixed inset-0 z-0 bg-gradient-to-b from-[#fdfaf5]/60 via-[#fdfaf5]/35 to-[#fdfaf5]/75 dark:hidden" />
        <Header />
        <main className="relative z-10 mx-auto w-full max-w-[1380px] px-4 py-10 sm:px-6">
          {loginPrompt}
        </main>
      </div>
    );
  }

  const bestScoreTierLabel =
    displayFiltered.length === 0
      ? 'Chưa có bài thi'
      : bestNumeric >= 80
        ? 'Đạt ngưỡng học bổng CSC'
        : bestNumeric >= 65
          ? 'Mức Khá · gần mốc 80'
          : bestNumeric >= 50
            ? 'Đạt chuẩn CSCA (≥50)'
            : 'Mục tiêu đầu tiên: 50/100';

  const historyContent = (
    <div className="space-y-5">
      {/* Standalone Header (only shown when outside SubjectStudyShell to prevent duplicate headers) */}
      {!subjectParam && (
        <section className="relative overflow-hidden rounded-2xl border border-[#e7dac7] bg-[#fffdf9]/95 px-5 py-5 shadow-[0_12px_32px_-12px_rgba(92,58,28,0.10)] backdrop-blur-xl dark:border-white/[0.08] dark:bg-[#11192b]/92 dark:shadow-[0_14px_34px_-14px_rgba(0,0,0,0.45)] sm:px-7 sm:py-6">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#b91c1c] via-[#c9973e]/80 to-transparent" />
          <LatticeCornerOrnament />
          <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3.5">
              <ChineseSealChop text="考绩" />
              <div className="min-w-0">
                <p
                  style={HANZI_FONT_STYLE}
                  className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#9a7b5c] dark:text-amber-200/65"
                >
                  成绩档案 · HỒ SƠ LUYỆN THI CSCA
                </p>
                <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-[#f7f3eb] sm:text-[28px]">
                  {t('history.title')}
                </h1>
                <p className="mt-1 text-sm font-medium text-stone-600 dark:text-slate-400">
                  {format('history.subtitle', { total: history.length, passed: passCount })}
                </p>
              </div>
            </div>
            {headerActions}
          </div>
        </section>
      )}

      {/* Panel 1: Unified Academic Performance Ledger (Phiếu tổng hợp thành tích) */}
      <section className="relative overflow-hidden rounded-2xl border border-[#e7dac7] bg-[#fffdf9]/95 shadow-[0_10px_28px_-12px_rgba(92,58,28,0.10)] backdrop-blur-xl dark:border-white/[0.08] dark:bg-[#11192b]/92 dark:shadow-[0_14px_34px_-14px_rgba(0,0,0,0.48)]">
        <div className="h-[2px] w-full bg-gradient-to-r from-[#b91c1c] via-[#c9973e]/80 to-transparent dark:from-[#c81e2b] dark:via-[#d4a359]/75 dark:to-transparent" />
        <LatticeCornerOrnament />

        <div className="relative flex flex-wrap items-center justify-between gap-3 border-b border-[#efe5d7] px-5 py-3.5 dark:border-white/[0.06] sm:px-6">
          <div className="flex items-center gap-2.5">
            <ChineseSealChop text="考绩" compact />
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h2 className="text-sm font-bold tracking-tight text-[#3f2a1d] dark:text-[#f5efe6]">
                Bảng tổng hợp thành tích
              </h2>
              <span
                style={HANZI_FONT_STYLE}
                className="text-xs font-medium text-[#9a7b5c] dark:text-amber-200/60"
              >
                成绩档案{activeSubjectVisual ? ` · ${activeSubjectVisual.cnName}` : ''}
              </span>
            </div>
          </div>

          <div className="inline-flex items-center gap-2 rounded-full border border-[#e7dac7] bg-[#faf4ea]/90 px-3 py-1 text-[11px] font-semibold text-[#6e553e] dark:border-amber-300/15 dark:bg-amber-500/[0.07] dark:text-amber-200/80">
            <span className="h-1.5 w-1.5 rounded-full bg-[#c9973e]" />
            <span>Chuẩn đạt 50 · Học bổng CSC 80+</span>
          </div>
        </div>

        {/* 4-column architectural metric ledger with crisp hairline grid */}
        <div className="grid grid-cols-2 gap-px bg-[#efe5d7] dark:bg-white/[0.07] lg:grid-cols-4">
          {/* Metric 1: Total attempts */}
          <div className="bg-[#fffdf9] px-5 py-4 dark:bg-[#11192b] sm:px-6 sm:py-5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-stone-500 dark:text-slate-400">
                {t('history.totalAttempts')}
              </span>
              <span
                style={HANZI_FONT_STYLE}
                className="text-[11px] text-stone-400 dark:text-slate-500"
              >
                考试次数
              </span>
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums tracking-tight text-slate-900 dark:text-[#f7f3eb] sm:text-[28px]">
              {displayFiltered.length}
            </p>
            <p className="mt-1.5 text-xs text-stone-500 dark:text-slate-400">
              {historyType === 'all'
                ? `${roomCount} phòng thi · ${practiceCount} luyện tập`
                : historyType === 'room'
                  ? 'Chỉ tính lượt phòng thi'
                  : 'Chỉ tính lượt luyện tập'}
            </p>
          </div>

          {/* Metric 2: Average score + CSCA threshold track */}
          <div className="bg-[#fffdf9] px-5 py-4 dark:bg-[#11192b] sm:px-6 sm:py-5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-stone-500 dark:text-slate-400">
                {t('history.avgScore')}
              </span>
              <span
                style={HANZI_FONT_STYLE}
                className="text-[11px] text-stone-400 dark:text-slate-500"
              >
                平均分
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-1 tabular-nums">
              <span className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-[#f7f3eb] sm:text-[28px]">
                {avgScore}
              </span>
              <span className="text-xs font-semibold text-stone-400 dark:text-slate-500">/100</span>
            </div>
            <div className="mt-2.5">
              <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-[#eee5d8] dark:bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    avgNumeric >= 80
                      ? 'bg-emerald-500 dark:bg-emerald-400'
                      : avgNumeric >= 50
                        ? 'bg-[#c9973e] dark:bg-amber-400'
                        : 'bg-[#c81e2b] dark:bg-rose-400'
                  }`}
                  style={{ width: `${Math.max(avgNumeric > 0 ? 3 : 0, Math.min(100, avgNumeric))}%` }}
                />
                <span
                  title="Mốc đạt chuẩn 50"
                  className="absolute inset-y-0 left-1/2 w-[1.5px] bg-stone-400/70 dark:bg-slate-500/80"
                />
                <span
                  title="Mốc học bổng CSC 80"
                  className="absolute inset-y-0 left-[80%] w-[1.5px] bg-amber-500/80 dark:bg-amber-400/70"
                />
              </div>
            </div>
          </div>

          {/* Metric 3: Best score */}
          <div className="bg-[#fffdf9] px-5 py-4 dark:bg-[#11192b] sm:px-6 sm:py-5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-stone-500 dark:text-slate-400">
                {t('history.bestScore')}
              </span>
              <span
                style={HANZI_FONT_STYLE}
                className="text-[11px] text-stone-400 dark:text-slate-500"
              >
                最高分
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-1 tabular-nums">
              <span
                className={`text-2xl font-extrabold tracking-tight sm:text-[28px] ${
                  bestNumeric >= 80
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : bestNumeric > 0
                      ? 'text-[#a16207] dark:text-[#e5b567]'
                      : 'text-slate-900 dark:text-[#f7f3eb]'
                }`}
              >
                {bestScore}
              </span>
              <span className="text-xs font-semibold text-stone-400 dark:text-slate-500">/100</span>
            </div>
            <p className="mt-1.5 truncate text-xs text-stone-500 dark:text-slate-400">
              {bestScoreTierLabel}
            </p>
          </div>

          {/* Metric 4: Passed attempts */}
          <div className="bg-[#fffdf9] px-5 py-4 dark:bg-[#11192b] sm:px-6 sm:py-5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-stone-500 dark:text-slate-400">
                {t('history.passedAttempts')}
              </span>
              <span
                style={HANZI_FONT_STYLE}
                className="text-[11px] text-stone-400 dark:text-slate-500"
              >
                及格记录
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2 tabular-nums">
              <span
                className={`text-2xl font-extrabold tracking-tight sm:text-[28px] ${
                  filteredPassCount > 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-900 dark:text-[#f7f3eb]'
                }`}
              >
                {filteredPassCount}
              </span>
              <span className="rounded-md border border-[#e7dac7] bg-[#faf4ea] px-1.5 py-0.5 text-[11px] font-bold text-[#7c5c3e] dark:border-white/[0.08] dark:bg-white/[0.05] dark:text-slate-300">
                {passRate}%
              </span>
            </div>
            <p className="mt-1.5 text-xs text-stone-500 dark:text-slate-400">
              {filteredPassCount > 0 ? 'Đã đạt mốc tối thiểu ≥50%' : 'Chưa có lượt đạt mốc ≥50%'}
            </p>
          </div>
        </div>
      </section>

      {/* Panel 2: Transcript Registry (Filter + Search + Table + Pagination) */}
      <section className="overflow-hidden rounded-2xl border border-[#e7dac7] bg-[#fffdf9]/95 shadow-[0_10px_28px_-12px_rgba(92,58,28,0.10)] backdrop-blur-xl dark:border-white/[0.08] dark:bg-[#11192b]/92 dark:shadow-[0_14px_34px_-14px_rgba(0,0,0,0.48)]">
        {/* Top Control Toolbar */}
        <div className="flex flex-col gap-3 border-b border-[#efe5d7] px-4 py-3.5 dark:border-white/[0.07] sm:px-6 md:flex-row md:items-center md:justify-between">
          {/* Mode Segmented Control */}
          <div
            role="tablist"
            aria-label="Loại bài làm"
            className="inline-flex w-full items-center gap-1 rounded-xl border border-[#e7dac7] bg-[#f7f1e6]/85 p-1 dark:border-white/[0.07] dark:bg-[#0b1220]/85 md:w-auto"
          >
            {[
              { value: 'all', label: t('history.all'), cn: '全部', icon: FiLayers },
              { value: 'room', label: 'Phòng thi', cn: '考场', icon: FiMonitor },
              { value: 'practice', label: 'Luyện tập', cn: '练习', icon: FiBookOpen },
            ].map((option) => {
              const Icon = option.icon;
              const active = historyType === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => updateFilter('type', option.value === 'all' ? undefined : option.value)}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-all sm:text-sm md:flex-initial ${
                    active
                      ? 'bg-[#b91c1c] text-[#fffdf9] shadow-sm dark:bg-[#c81e2b] dark:text-white'
                      : 'text-stone-600 hover:bg-white/70 hover:text-stone-900 dark:text-slate-400 dark:hover:bg-white/[0.05] dark:hover:text-slate-100'
                  }`}
                >
                  <Icon size={14} />
                  <span>{option.label}</span>
                  <span
                    style={HANZI_FONT_STYLE}
                    className={`hidden text-[10px] font-medium lg:inline ${
                      active ? 'text-[#fde8e8]/80' : 'text-stone-400 dark:text-slate-500'
                    }`}
                  >
                    {option.cn}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search Input & Result Count */}
          <div className="flex items-center gap-3">
            <div className="relative flex-1 md:w-64 lg:w-72">
              <FiSearch
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-slate-500"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={t('history.searchPlaceholder')}
                className="w-full rounded-xl border border-[#e5d9c7] bg-white py-2 pl-9 pr-8 text-sm text-slate-800 placeholder:text-stone-400 transition-colors focus:border-[#b91c1c]/50 focus:outline-none focus:ring-2 focus:ring-[#b91c1c]/15 dark:border-white/[0.09] dark:bg-[#0c1322] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-rose-400/50 dark:focus:ring-rose-500/15"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Xóa tìm kiếm"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-stone-400 hover:text-stone-700 dark:text-slate-500 dark:hover:text-slate-200"
                >
                  <FiX size={14} />
                </button>
              )}
            </div>
            <span className="hidden shrink-0 text-xs font-semibold tabular-nums text-stone-500 dark:text-slate-400 sm:inline">
              {searchedFiltered.length} bài
            </span>
          </div>
        </div>

        {/* Secondary Subject Filter (only on standalone /lich-su when multiple subjects exist) */}
        {!subjectParam && subjects.length > 2 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-[#efe5d7] bg-[#faf4ea]/55 px-4 py-2.5 dark:border-white/[0.06] dark:bg-white/[0.015] sm:px-6">
            {subjects.map((s) => {
              const meta = SUBJECT_META[s] || DEFAULT_SUBJECT_META;
              const isActive = s === 'ALL' ? !subjectCode : s === subjectCode;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => updateFilter('subject', s === 'ALL' ? undefined : s)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                    isActive
                      ? 'border-[#b91c1c] bg-[#b91c1c] text-[#fffdf9] dark:border-[#c81e2b] dark:bg-[#c81e2b] dark:text-white'
                      : 'border-[#e5d9c7] bg-white/85 text-stone-600 hover:border-[#b91c1c]/40 hover:text-[#b91c1c] dark:border-white/[0.08] dark:bg-[#0d1526] dark:text-slate-300 dark:hover:border-rose-400/35 dark:hover:text-rose-200'
                  }`}
                >
                  <span
                    style={HANZI_FONT_STYLE}
                    className={`inline-flex h-4 w-4 items-center justify-center rounded text-[10px] font-bold ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-[#f4ece0] text-[#7c3f1c] dark:bg-white/[0.08] dark:text-amber-200'
                    }`}
                  >
                    {s === 'ALL' ? '全' : meta.hanzi}
                  </span>
                  <span>{s === 'ALL' ? t('history.all') : meta.viName}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Table Body */}
        {loading ? (
          <div className="divide-y divide-[#f2eadf] dark:divide-white/[0.05]">
            {[1, 2, 3, 4, 5].map((skeleton) => (
              <div key={skeleton} className="flex items-center justify-between gap-4 px-5 py-4 sm:px-6">
                <div className="flex min-w-0 flex-1 items-center gap-3.5">
                  <div className="h-10 w-10 shrink-0 animate-pulse rounded-xl bg-[#efe6d8] dark:bg-slate-800" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="h-4 w-48 max-w-full animate-pulse rounded bg-[#efe6d8] dark:bg-slate-800" />
                    <div className="h-3 w-32 animate-pulse rounded bg-[#f5efe6] dark:bg-slate-800/70" />
                  </div>
                </div>
                <div className="h-6 w-16 animate-pulse rounded bg-[#efe6d8] dark:bg-slate-800" />
                <div className="hidden h-5 w-24 animate-pulse rounded bg-[#f5efe6] dark:bg-slate-800/70 md:block" />
              </div>
            ))}
          </div>
        ) : paged.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <div
              style={HANZI_FONT_STYLE}
              className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-[#e7dac7] bg-[#faf4ea] text-2xl font-bold text-[#9a7b5c] dark:border-white/[0.08] dark:bg-[#0d1526] dark:text-amber-200/70"
            >
              卷
            </div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-[#f7f3eb]">
              {history.length === 0 ? t('history.emptyTitle') : t('history.noResults')}
            </h3>
            <p className="mx-auto mt-1.5 max-w-sm text-sm text-stone-500 dark:text-slate-400">
              {history.length === 0 ? t('history.emptyDesc') : t('history.filterDesc')}
            </p>
            <div className="mt-5 flex justify-center gap-2.5">
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="rounded-xl border border-[#e3d5c1] bg-white px-5 py-2.5 text-sm font-bold text-stone-700 transition-colors hover:border-[#b91c1c]/40 hover:text-[#b91c1c] dark:border-white/[0.1] dark:bg-[#0d1526] dark:text-slate-200"
                >
                  Xóa bộ lọc tìm kiếm
                </button>
              ) : history.length === 0 ? (
                <Link
                  href="/de-mo-phong"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#b91c1c] px-6 py-2.5 text-sm font-bold text-[#fffdf9] shadow-sm transition-colors hover:bg-[#991b1b] dark:bg-[#c81e2b] dark:hover:bg-[#b91c1c]"
                >
                  <span>{t('history.startExam')}</span>
                  <FiArrowRight size={15} />
                </Link>
              ) : null}
            </div>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block">
              <div className="grid grid-cols-12 items-center gap-3 border-b border-[#efe5d7] bg-[#faf4ea]/80 px-6 py-3 text-[11px] font-bold uppercase tracking-[0.08em] text-[#7c6a58] dark:border-white/[0.07] dark:bg-white/[0.025] dark:text-slate-400">
                <div className="col-span-5">{t('history.exam')}</div>
                <div className="col-span-2 text-center">{t('history.score')}</div>
                <div className="col-span-2">{t('history.correct')}</div>
                <div className="col-span-1 text-center">{t('history.time')}</div>
                <div className="col-span-1 text-center">{t('history.result')}</div>
                <div className="col-span-1 text-right">Thao tác</div>
              </div>

              <div className="divide-y divide-[#f2eadf] dark:divide-white/[0.05]">
                {paged.map((item) => {
                  const meta = SUBJECT_META[item.subject_code] || DEFAULT_SUBJECT_META;
                  const badge = scoreBadge(item, t);
                  const pct = Math.round(attemptAccuracy(item));

                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => router.push(getAttemptResultHref(item))}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          router.push(getAttemptResultHref(item));
                        }
                      }}
                      className="group relative grid cursor-pointer grid-cols-12 items-center gap-3 px-6 py-3.5 transition-colors hover:bg-[#fdf8f0] dark:hover:bg-white/[0.03]"
                    >
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-[#b91c1c] opacity-0 transition-opacity group-hover:opacity-100 dark:bg-rose-500"
                      />

                      {/* Exam Info */}
                      <div className="col-span-5 flex min-w-0 items-center gap-3.5">
                        <div
                          style={HANZI_FONT_STYLE}
                          title={item.subject_name || meta.viName}
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-[15px] font-bold ${meta.stampCls}`}
                        >
                          {meta.hanzi}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-bold text-slate-900 transition-colors group-hover:text-[#b91c1c] dark:text-[#f5f0e6] dark:group-hover:text-rose-300">
                            {item.exam_title || `Đề #${item.exam_id}`}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="font-semibold text-stone-500 dark:text-slate-400">
                              {item.subject_name || meta.viName}
                            </span>
                            <span
                              className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                                item.is_room_exam
                                  ? 'border-rose-200/90 bg-rose-50/90 text-[#b91c1c] dark:border-rose-500/25 dark:bg-rose-500/12 dark:text-rose-300'
                                  : 'border-stone-200/90 bg-stone-100/80 text-stone-600 dark:border-white/[0.08] dark:bg-slate-800/85 dark:text-slate-300'
                              }`}
                            >
                              {item.is_room_exam ? 'Phòng thi' : 'Luyện tập'}
                            </span>
                            <span className="inline-flex items-center gap-1 text-stone-400 dark:text-slate-500">
                              <FiClock size={10} />
                              {timeAgo(item.submitted_at || item.submit_time || '', t, format)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Score */}
                      <div className="col-span-2 text-center tabular-nums">
                        <span className={`text-lg font-extrabold ${badge.scoreTextCls}`}>
                          {formatScore100(attemptScore(item))}
                        </span>
                        <span className="ml-0.5 text-xs font-medium text-stone-400 dark:text-slate-500">
                          /100
                        </span>
                      </div>

                      {/* Accuracy */}
                      <div className="col-span-2 tabular-nums">
                        {item.review_locked ? (
                          <span className="text-xs font-semibold text-stone-400 dark:text-slate-500">
                            --
                          </span>
                        ) : (
                          <div className="max-w-[140px]">
                            <div className="flex items-baseline justify-between text-xs">
                              <span>
                                <span className="font-bold text-slate-800 dark:text-slate-200">
                                  {item.total_correct || 0}
                                </span>
                                <span className="text-stone-400 dark:text-slate-500">
                                  /{item.total_questions || '?'}
                                </span>
                              </span>
                              <span className="text-[11px] font-semibold text-stone-400 dark:text-slate-500">
                                {pct}%
                              </span>
                            </div>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#eee5d8] dark:bg-slate-800">
                              <div
                                className={`h-full rounded-full transition-all ${badge.barCls}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Time */}
                      <div className="col-span-1 text-center text-sm font-medium tabular-nums text-stone-600 dark:text-slate-400">
                        {item.review_locked ? '--' : formatTime(item.time_spent)}
                      </div>

                      {/* Result Seal */}
                      <div className="col-span-1 flex justify-center">
                        {item.review_locked ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-stone-100 px-2 py-0.5 text-[11px] font-bold text-stone-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                            <FiLock size={10} />
                            Khóa
                          </span>
                        ) : (
                          <span
                            className={`whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-bold ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                        )}
                      </div>

                      {/* Actions */}
                      <div className="col-span-1 flex items-center justify-end gap-1">
                        {!item.is_room_exam ? (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              setDeleteTarget(item);
                            }}
                            disabled={deletingAttemptId === item.id}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-500 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                            aria-label="Xóa lịch sử thi"
                            title="Xóa lịch sử thi"
                          >
                            {deletingAttemptId === item.id ? (
                              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-rose-300 border-t-rose-600" />
                            ) : (
                              <FiTrash2 size={15} />
                            )}
                          </button>
                        ) : (
                          <span
                            className="inline-flex h-8 w-8 items-center justify-center text-xs text-stone-300 dark:text-slate-600"
                            title="Lịch sử phòng thi được giữ lại để bảo đảm giới hạn một lượt thi"
                          >
                            <FiLock size={13} />
                          </span>
                        )}
                        <FiChevronRight
                          size={15}
                          className="text-stone-300 transition-transform group-hover:translate-x-0.5 group-hover:text-[#b91c1c] dark:text-slate-600 dark:group-hover:text-rose-300"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Mobile Card List */}
            <div className="divide-y divide-[#f2eadf] dark:divide-white/[0.06] md:hidden">
              {paged.map((item) => {
                const meta = SUBJECT_META[item.subject_code] || DEFAULT_SUBJECT_META;
                const badge = scoreBadge(item, t);
                const pct = Math.round(attemptAccuracy(item));

                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => router.push(getAttemptResultHref(item))}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        router.push(getAttemptResultHref(item));
                      }
                    }}
                    className="cursor-pointer px-4 py-4 transition-colors active:bg-[#fdf8f0] dark:active:bg-white/[0.03]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <div
                          style={HANZI_FONT_STYLE}
                          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-sm font-bold ${meta.stampCls}`}
                        >
                          {meta.hanzi}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-slate-900 dark:text-[#f5f0e6]">
                            {item.exam_title || `Đề #${item.exam_id}`}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="font-semibold text-stone-500 dark:text-slate-400">
                              {item.subject_name || meta.viName}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                                item.is_room_exam
                                  ? 'border-rose-200 bg-rose-50 text-[#b91c1c] dark:border-rose-500/25 dark:bg-rose-500/12 dark:text-rose-300'
                                  : 'border-stone-200 bg-stone-100 text-stone-600 dark:border-white/[0.08] dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {item.is_room_exam ? 'Phòng thi' : 'Luyện tập'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right tabular-nums">
                        <div className={`text-lg font-extrabold leading-none ${badge.scoreTextCls}`}>
                          {formatScore100(attemptScore(item))}
                          <span className="text-[11px] font-medium text-stone-400 dark:text-slate-500">
                            /100
                          </span>
                        </div>
                        <div className="mt-1.5">
                          {item.review_locked ? (
                            <span className="inline-flex items-center gap-1 rounded border border-stone-200 bg-stone-100 px-1.5 py-0.5 text-[10px] font-bold text-stone-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                              Đang khóa
                            </span>
                          ) : (
                            <span
                              className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-bold ${badge.cls}`}
                            >
                              {badge.label}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-3 pl-12">
                      <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums text-stone-500 dark:text-slate-400">
                        {!item.review_locked && (
                          <span>
                            Đúng{' '}
                            <strong className="text-slate-800 dark:text-slate-200">
                              {item.total_correct || 0}/{item.total_questions || '?'}
                            </strong>{' '}
                            ({pct}%)
                          </span>
                        )}
                        <span>{item.review_locked ? '--' : formatTime(item.time_spent)}</span>
                        <span className="inline-flex items-center gap-1 text-stone-400 dark:text-slate-500">
                          <FiClock size={10} />
                          {timeAgo(item.submitted_at || item.submit_time || '', t, format)}
                        </span>
                      </div>

                      {!item.is_room_exam && (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            setDeleteTarget(item);
                          }}
                          disabled={deletingAttemptId === item.id}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:text-slate-500 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                          aria-label="Xóa lịch sử thi"
                        >
                          <FiTrash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination Footer */}
            {totalPages > 1 && (
              <div className="flex flex-col items-center justify-between gap-3 border-t border-[#efe5d7] bg-[#faf4ea]/60 px-4 py-3.5 dark:border-white/[0.07] dark:bg-white/[0.02] sm:flex-row sm:px-6">
                <p className="text-xs font-medium tabular-nums text-stone-500 dark:text-slate-400">
                  {format('history.pageCount', {
                    from: (page - 1) * PER_PAGE + 1,
                    to: Math.min(page * PER_PAGE, searchedFiltered.length),
                    total: searchedFiltered.length,
                  })}
                </p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page === 1}
                    className="rounded-lg border border-[#e3d5c1] bg-white px-3 py-1.5 text-xs font-bold text-stone-700 transition-colors hover:border-[#b91c1c]/40 hover:text-[#b91c1c] disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/[0.09] dark:bg-[#0d1526] dark:text-slate-300 dark:hover:border-rose-400/40 dark:hover:text-rose-200"
                  >
                    ←
                  </button>
                  {(() => {
                    const windowSize = Math.min(5, totalPages);
                    const startPage = Math.max(1, Math.min(page - 2, totalPages - windowSize + 1));
                    return Array.from({ length: windowSize }, (_, i) => {
                      const p = startPage + i;
                      return (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setPage(p)}
                          className={`min-w-[32px] rounded-lg border px-2.5 py-1.5 text-xs font-bold tabular-nums transition-colors ${
                            p === page
                              ? 'border-[#b91c1c] bg-[#b91c1c] text-[#fffdf9] dark:border-[#c81e2b] dark:bg-[#c81e2b] dark:text-white'
                              : 'border-[#e3d5c1] bg-white text-stone-700 hover:border-[#b91c1c]/40 hover:text-[#b91c1c] dark:border-white/[0.09] dark:bg-[#0d1526] dark:text-slate-300 dark:hover:border-rose-400/40 dark:hover:text-rose-200'
                          }`}
                        >
                          {p}
                        </button>
                      );
                    });
                  })()}
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page === totalPages}
                    className="rounded-lg border border-[#e3d5c1] bg-white px-3 py-1.5 text-xs font-bold text-stone-700 transition-colors hover:border-[#b91c1c]/40 hover:text-[#b91c1c] disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/[0.09] dark:bg-[#0d1526] dark:text-slate-300 dark:hover:border-rose-400/40 dark:hover:text-rose-200"
                  >
                    →
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 px-4 backdrop-blur-sm"
          onClick={() => {
            if (!deletingAttemptId) setDeleteTarget(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-history-title"
            onClick={(event) => event.stopPropagation()}
            className="relative w-full max-w-md overflow-hidden rounded-2xl border border-[#e7dac7] bg-[#fffdf9] shadow-2xl dark:border-white/[0.1] dark:bg-[#11192b]"
          >
            <div className="h-[2px] w-full bg-gradient-to-r from-[#b91c1c] via-[#c9973e]/75 to-transparent" />
            <div className="px-6 pt-6">
              <div className="flex items-start gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-rose-200/90 bg-rose-50 text-[#b91c1c] dark:border-rose-500/25 dark:bg-rose-500/12 dark:text-rose-300">
                  <FiTrash2 size={19} />
                </div>
                <div className="min-w-0">
                  <h2
                    id="delete-history-title"
                    className="text-base font-extrabold text-slate-900 dark:text-[#f7f3eb]"
                  >
                    Xóa lượt làm bài này?
                  </h2>
                  <p className="mt-1 line-clamp-2 text-sm font-semibold text-stone-600 dark:text-slate-300">
                    {deleteTarget.exam_title || `Đề #${deleteTarget.exam_id}`}
                  </p>
                </div>
              </div>

              <div className="mt-4 rounded-xl border border-[#efe5d7] bg-[#faf4ea]/80 p-3.5 text-sm leading-relaxed text-stone-600 dark:border-white/[0.07] dark:bg-white/[0.03] dark:text-slate-400">
                Bài làm, điểm số và dữ liệu thống kê liên quan đến lượt thi này sẽ bị xóa vĩnh viễn và không thể hoàn tác.
              </div>
            </div>

            <div className="flex flex-col-reverse gap-2.5 px-6 py-5 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deletingAttemptId === deleteTarget.id}
                className="rounded-xl border border-[#e3d5c1] bg-white px-4 py-2.5 text-sm font-bold text-stone-700 transition-colors hover:bg-[#faf4ea] disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/[0.1] dark:bg-[#0d1526] dark:text-slate-300 dark:hover:bg-white/[0.06]"
              >
                Giữ lại
              </button>
              <button
                type="button"
                onClick={() => handleDeleteAttempt(deleteTarget)}
                disabled={deletingAttemptId === deleteTarget.id}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#b91c1c] px-5 py-2.5 text-sm font-bold text-[#fffdf9] shadow-sm transition-colors hover:bg-[#991b1b] disabled:cursor-not-allowed disabled:opacity-70 dark:bg-[#c81e2b] dark:hover:bg-[#b91c1c]"
              >
                {deletingAttemptId === deleteTarget.id && (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                )}
                <span>Xóa lịch sử</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (subjectParam) {
    return (
      <SubjectStudyShell
        title={t('history.title')}
        subtitle={headerSubtitle}
        subjectSlug={subjectParam}
        activeSection="lich-su"
        searchPlaceholder={t('history.searchPlaceholder')}
        headerAction={headerActions}
      >
        {historyContent}
      </SubjectStudyShell>
    );
  }

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#fdfaf5] text-slate-800 dark:bg-[#0b1120] dark:text-slate-100">
      <div
        className="pointer-events-none fixed inset-0 z-0 bg-cover bg-center bg-no-repeat opacity-85 dark:hidden"
        style={{ backgroundImage: "url('/images/study-bg-20260705b.webp')" }}
      />
      <div className="pointer-events-none fixed inset-0 z-0 bg-gradient-to-b from-[#fdfaf5]/60 via-[#fdfaf5]/35 to-[#fdfaf5]/75 dark:hidden" />
      <div className="pointer-events-none fixed inset-0 z-0 hidden dark:block dark:bg-[radial-gradient(ellipse_at_top_right,_rgba(200,30,43,0.10),_transparent_55%),radial-gradient(ellipse_at_bottom_left,_rgba(212,163,89,0.06),_transparent_55%)]" />
      <Header />

      <main className="relative z-10 mx-auto w-full max-w-[1380px] px-4 py-6 sm:px-6 sm:py-8">
        {historyContent}
      </main>
    </div>
  );
}
