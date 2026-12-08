'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Header from '@/components/layout/Header';
import SubjectStudyShell from '@/components/layout/SubjectStudyShell';
import { useAuthStore } from '@/lib/store/authStore';
import examApi, { SUBJECT_SLUG_TO_CODE } from '@/lib/api/exams';
import Link from 'next/link';
import {
  FiCalendar, FiCheckCircle, FiXCircle, FiClock,
  FiTrendingUp, FiAward, FiBarChart2, FiRefreshCw,
  FiArrowRight, FiTrash2,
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

const SUBJECT_META: Record<string, { color: string; bg: string; emoji: string }> = {
  MATH: { color: 'text-purple-700', bg: 'bg-purple-100', emoji: '📐' },
  PHYSICS: { color: 'text-yellow-700', bg: 'bg-yellow-100', emoji: '⚡' },
  CHEMISTRY: { color: 'text-green-700', bg: 'bg-green-100', emoji: '🧪' },
  CHINESE: { color: 'text-red-700', bg: 'bg-red-100', emoji: '🈶' },
};

function attemptAccuracy(item: Pick<HistoryItem, 'total_correct' | 'total_questions' | 'total_score' | 'total_possible_score' | 'score_percentage'>): number {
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

function scoreBadge(item: HistoryItem, t: (key: string) => string): { label: string; cls: string } {
  const accuracy = attemptAccuracy(item);
  if (accuracy >= 80) return { label: t('history.excellent'), cls: 'bg-emerald-100 text-emerald-700' };
  if (accuracy >= 65) return { label: t('history.good'), cls: 'bg-blue-100 text-blue-700' };
  if (accuracy >= 50) return { label: t('history.average'), cls: 'bg-yellow-100 text-yellow-700' };
  return { label: t('history.weak'), cls: 'bg-red-100 text-red-700' };
}

function timeAgo(ts: string, t: (key: string) => string, format: (key: string, values: Record<string, string | number>) => string) {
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

function StatCard({ icon: Icon, label, value, sub, color }: {
  icon: React.ElementType; label: string; value: string | number; sub?: string; color: string;
}) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
      <div className="flex items-center gap-3 mb-3">
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${color}`}>
          <Icon className="text-white" size={18} />
        </div>
        <span className="text-xs text-gray-500 font-medium">{label}</span>
      </div>
      <p className="text-2xl font-black text-gray-900 leading-tight">{value}</p>
      {sub && <p className="text-xs text-gray-400 mt-0.5">{sub}</p>}
    </div>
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
  const [deletingAttemptId, setDeletingAttemptId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<HistoryItem | null>(null);
  const [page, setPage] = useState(1);
  const PER_PAGE = 10;

  const subjectCode = useMemo(
    () => (subjectParam ? (SUBJECT_SLUG_TO_CODE[subjectParam] || subjectParam.toUpperCase()) : undefined),
    [subjectParam]
  );

  const cacheKey = `${user?.id || 0}:${subjectCode || 'ALL'}:${historyType}`;

  const loadHistory = useCallback(async (forceRefresh = false) => {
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
  }, [cacheKey, subjectCode, historyType]);

  useEffect(() => {
    setPage(1);
    if (isAuthenticated) loadHistory();
    else setLoading(false);
  }, [isAuthenticated, loadHistory]);

  const displayFiltered = useMemo(() => {
    if (!subjectCode) return history;
    return history.filter((h) => h.subject_code === subjectCode);
  }, [history, subjectCode]);

  const passCount = useMemo(() => history.filter(attemptPassed).length, [history]);
  const filteredPassCount = useMemo(() => displayFiltered.filter(attemptPassed).length, [displayFiltered]);
  const avgScore = useMemo(
    () => (displayFiltered.length ? formatScore100(displayFiltered.reduce((s, h) => s + attemptScore(h), 0) / displayFiltered.length) : '0'),
    [displayFiltered]
  );
  const bestScore = useMemo(
    () => (displayFiltered.length ? formatScore100(Math.max(...displayFiltered.map(attemptScore))) : '0'),
    [displayFiltered]
  );

  const totalPages = Math.ceil(displayFiltered.length / PER_PAGE);
  const paged = useMemo(
    () => displayFiltered.slice((page - 1) * PER_PAGE, page * PER_PAGE),
    [displayFiltered, page]
  );
  const subjects = useMemo(
    () => ['ALL', ...Array.from(new Set(history.map(h => h.subject_code).filter(Boolean)))],
    [history]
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
      alert((error as any)?.response?.data?.message || 'Khong the xoa lich su thi luc nay.');
    } finally {
      setDeletingAttemptId(null);
    }
  };

  if (!isAuthenticated && !loading) {
    const loginPrompt = (
      <div className="mx-auto max-w-3xl rounded-2xl border border-gray-200 bg-white p-10 text-center shadow-sm">
        <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-indigo-100 to-blue-100">
          <span className="text-4xl">🔒</span>
        </div>
        <h2 className="mb-3 text-xl font-bold text-gray-900">{t('history.loginTitle')}</h2>
        <p className="mx-auto mb-6 max-w-sm text-gray-500">{t('history.loginDesc')}</p>
        <Link href="/login" className="inline-block rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 px-8 py-3 font-bold text-white shadow-lg transition-all hover:opacity-90">
          {t('history.loginNow')}
        </Link>
      </div>
    );

    if (subjectParam) {
      return (
        <SubjectStudyShell
          title={t('history.title')}
          subjectSlug={subjectParam}
          activeSection="lich-su"
          searchPlaceholder={t('history.searchPlaceholder')}
        >
          {loginPrompt}
        </SubjectStudyShell>
      );
    }

    return (
      <div className="min-h-screen bg-gradient-to-br from-gray-50 via-indigo-50 to-blue-50">
        <Header />
        <main className="w-full mx-auto px-6 py-8 max-w-[1600px]">
          {loginPrompt}
        </main>
      </div>
    );
  }

  const historyContent = (
    <div className="space-y-6">
      {/* Hero Header */}
      <div className="rounded-2xl bg-gradient-to-r from-indigo-600 via-blue-600 to-cyan-600 p-6 text-white shadow-lg">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white/20 backdrop-blur-sm">
              <span className="text-3xl">📅</span>
            </div>
            <div>
              <h1 className="text-2xl font-black tracking-tight">{t('history.title')}</h1>
              <p className="mt-1 text-sm text-blue-100">
                {format('history.subtitle', { total: history.length, passed: passCount })}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => loadHistory(true)}
              disabled={loading}
              className="flex items-center gap-2 rounded-xl bg-white/20 px-4 py-2 text-sm font-medium transition-colors hover:bg-white/30 disabled:opacity-50"
            >
              <FiRefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              {t('common.refresh')}
            </button>
            <Link
              href={subjectParam ? `/lich-su/thong-ke?subject=${subjectParam}` : '/lich-su/thong-ke'}
              className="flex items-center gap-2 rounded-xl bg-white/20 px-4 py-2 text-sm font-medium transition-colors hover:bg-white/30"
            >
              <FiBarChart2 size={14} />
              {t('history.detailStats')}
            </Link>
          </div>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard icon={FiBarChart2} label={t('history.totalAttempts')} value={displayFiltered.length} color="bg-indigo-500" />
        <StatCard icon={FiTrendingUp} label={t('history.avgScore')} value={`${avgScore}/100`} color="bg-blue-500" />
        <StatCard icon={FiAward} label={t('history.bestScore')} value={`${bestScore}/100`} color="bg-green-500" />
        <StatCard icon={FiCheckCircle} label={t('history.passedAttempts')} value={filteredPassCount} color="bg-emerald-500" />
      </div>

      {/* Primary history type: subject remains a secondary filter below. */}
      <div className="rounded-2xl border border-gray-100 bg-white p-2 shadow-sm">
        <div className="flex flex-wrap gap-2">
          {[
            { value: 'all', label: 'Tất cả', icon: '📋' },
            { value: 'room', label: 'Phòng thi', icon: '🏢' },
            { value: 'practice', label: 'Luyện tập', icon: '📚' },
          ].map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => updateFilter('type', option.value === 'all' ? undefined : option.value)}
              className={`min-h-10 rounded-xl px-4 py-2 text-sm font-black transition-all ${historyType === option.value
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-gray-600 hover:bg-indigo-50 hover:text-indigo-700'
              }`}
            >
              {option.icon} {option.label}
            </button>
          ))}
        </div>
      </div>

      {/* Secondary subject filter */}
      {!subjectParam && (
        <div className="flex flex-wrap gap-2">
          {subjects.map(s => {
            const meta = SUBJECT_META[s];
            const isActive = s === 'ALL' ? !subjectParam : s === subjectParam;
            return (
              <button
                key={s}
                onClick={() => {
                  updateFilter('subject', s === 'ALL' ? undefined : s);
                }}
                className={`rounded-xl border px-4 py-2 text-sm font-semibold transition-all ${isActive
                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                    : 'border-gray-200 bg-white text-gray-600 hover:border-indigo-300'
                  }`}
              >
                {s === 'ALL' ? `📋 ${t('history.all')}` : `${meta?.emoji || ''} ${s}`}
              </button>
            );
          })}
        </div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
        {loading ? (
          <div className="p-10 text-center">
            <div className="mx-auto mb-3 h-10 w-10 animate-spin rounded-full border-4 border-indigo-200 border-t-indigo-600" />
            <p className="text-sm text-gray-500">{t('history.loading')}</p>
          </div>
        ) : paged.length === 0 ? (
          <div className="p-10 text-center">
            <div className="mb-3 text-5xl">📭</div>
            <h3 className="mb-1 text-lg font-bold text-gray-800">
              {history.length === 0 ? t('history.emptyTitle') : t('history.noResults')}
            </h3>
            <p className="mb-5 text-sm text-gray-500">
              {history.length === 0
                ? t('history.emptyDesc')
                : t('history.filterDesc')}
            </p>
            {history.length === 0 && (
              <Link href="/de-mo-phong" className="inline-block rounded-xl bg-indigo-600 px-6 py-2.5 font-bold text-white transition-colors hover:bg-indigo-700">
                {t('history.startExam')} →
              </Link>
            )}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-12 gap-2 border-b border-gray-100 bg-gray-50 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
              <div className="col-span-4">{t('history.exam')}</div>
              <div className="col-span-2 text-center">{t('history.score')}</div>
              <div className="col-span-2 text-center">{t('history.correct')}</div>
              <div className="col-span-2 text-center">{t('history.time')}</div>
              <div className="col-span-1 text-center">{t('history.result')}</div>
              <div className="col-span-1 text-center">Xóa</div>
            </div>

            {paged.map((item) => {
              const meta = SUBJECT_META[item.subject_code] || { color: 'text-gray-700', bg: 'bg-gray-100', emoji: '📝' };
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
                  className="grid cursor-pointer grid-cols-12 items-center gap-2 border-b border-gray-50 px-5 py-4 transition-colors hover:bg-indigo-50/60"
                >
                  <div className="col-span-4 min-w-0">
                    <p className="truncate text-sm font-semibold leading-snug text-gray-900">{item.exam_title || `Đề #${item.exam_id}`}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${meta.bg} ${meta.color}`}>
                        {meta.emoji} {item.subject_name || item.subject_code}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${item.is_room_exam ? 'bg-rose-50 text-rose-700' : 'bg-sky-50 text-sky-700'}`}>
                        {item.is_room_exam ? 'Phòng thi' : 'Luyện tập'}
                      </span>
                      <span className="flex items-center gap-1 text-[11px] text-gray-400">
                        <FiClock size={10} /> {timeAgo(item.submitted_at || item.submit_time || '', t, format)}
                      </span>
                    </div>
                  </div>

                  <div className="col-span-2 text-center">
                    <span className="text-lg font-black text-gray-900">{formatScore100(attemptScore(item))}</span>
                    <span className="text-xs text-gray-400">/100</span>
                  </div>

                  <div className="col-span-2 text-center text-sm text-gray-600">
                    {item.review_locked ? (
                      <span className="font-bold text-gray-400">--</span>
                    ) : (
                      <>
                        <span className="font-semibold text-gray-800">{item.total_correct || 0}</span>
                        <span className="text-gray-400">/{item.total_questions || '?'}</span>
                        <div className="mt-1 h-1 w-full rounded-full bg-gray-100">
                          <div
                            className={`h-1 rounded-full ${pct >= 70 ? 'bg-emerald-400' : pct >= 50 ? 'bg-yellow-400' : 'bg-red-400'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </>
                    )}
                  </div>

                  <div className="col-span-2 text-center text-sm text-gray-500">
                    {item.review_locked ? '--' : formatTime(item.time_spent)}
                  </div>

                  <div className="col-span-1 flex justify-center">
                    {item.review_locked ? (
                      <span className="text-xs font-bold text-gray-400">Đang khóa</span>
                    ) : (
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${badge.cls}`}>
                        {badge.label}
                      </span>
                    )}
                  </div>

                  <div className="col-span-1 flex justify-center">
                    {item.is_room_exam ? (
                      <span className="text-xs font-bold text-gray-300" title="Lịch sử phòng thi được giữ lại để bảo đảm giới hạn một lượt thi">—</span>
                    ) : (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          setDeleteTarget(item);
                        }}
                        disabled={deletingAttemptId === item.id}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-rose-500 transition-colors hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
                        aria-label="Xóa lịch sử thi"
                        title="Xóa lịch sử thi"
                      >
                        {deletingAttemptId === item.id ? (
                          <span className="h-4 w-4 animate-spin rounded-full border-2 border-rose-200 border-t-rose-600" />
                        ) : (
                          <FiTrash2 size={16} />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-gray-100 bg-gray-50 px-5 py-4">
                <p className="text-xs text-gray-500">
                  {format('history.pageCount', { from: (page - 1) * PER_PAGE + 1, to: Math.min(page * PER_PAGE, displayFiltered.length), total: displayFiltered.length })}
                </p>
                <div className="flex gap-1">
                  <button
                    onClick={() => setPage(p => Math.max(1, p - 1))}
                    disabled={page === 1}
                    className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    ←
                  </button>
                  {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                    const p = page <= 3 ? i + 1 : page + i - 2;
                    if (p < 1 || p > totalPages) return null;
                    return (
                      <button
                        key={p}
                        onClick={() => setPage(p)}
                        className={`rounded-lg border px-3 py-1.5 text-sm transition-colors ${p === page
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-gray-200 hover:bg-white'
                          }`}
                      >
                        {p}
                      </button>
                    );
                  })}
                  <button
                    onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                    disabled={page === totalPages}
                    className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    →
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 px-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-history-title"
            className="w-full max-w-md overflow-hidden rounded-3xl border border-rose-100 bg-white shadow-2xl shadow-rose-950/20"
          >
            <div className="bg-gradient-to-br from-rose-50 via-white to-indigo-50 px-6 pt-6">
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
                  <FiTrash2 size={22} />
                </div>
                <div className="min-w-0">
                  <h2 id="delete-history-title" className="text-lg font-black text-slate-950">
                    Xóa lịch sử thi này nhé?
                  </h2>
                  <p className="mt-1 line-clamp-2 text-sm font-semibold text-slate-600">
                    {deleteTarget.exam_title || `Đề #${deleteTarget.exam_id}`}
                  </p>
                </div>
              </div>

              <div className="mt-5 rounded-2xl border border-rose-100 bg-white/85 p-4 text-sm leading-6 text-slate-600">
                Mình sẽ xóa bài làm, phân tích AI và thống kê liên quan. Hành động này không thể hoàn tác.
              </div>
            </div>

            <div className="flex flex-col-reverse gap-3 bg-white px-6 py-5 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deletingAttemptId === deleteTarget.id}
                className="rounded-2xl border border-slate-200 px-5 py-2.5 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Giữ lại
              </button>
              <button
                type="button"
                onClick={() => handleDeleteAttempt(deleteTarget)}
                disabled={deletingAttemptId === deleteTarget.id}
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-rose-600 px-5 py-2.5 text-sm font-black text-white shadow-lg shadow-rose-200 transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {deletingAttemptId === deleteTarget.id && (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                )}
                Xóa luôn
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
        subjectSlug={subjectParam}
        activeSection="lich-su"
        searchPlaceholder={t('history.searchPlaceholder')}
      >
        {historyContent}
      </SubjectStudyShell>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 via-indigo-50 to-blue-50">
      <Header />

      <main className="w-full mx-auto px-6 py-8 max-w-[1600px]">
        {historyContent}
      </main>
    </div>
  );
}
