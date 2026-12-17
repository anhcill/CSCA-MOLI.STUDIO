'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Header from '@/components/layout/Header';
import SubjectStudyShell from '@/components/layout/SubjectStudyShell';
import { useAuthStore } from '@/lib/store/authStore';
import {
  getHistoryStats,
  type HistoryStatsData,
} from '@/lib/api/insights';
import { SUBJECT_SLUG_TO_CODE } from '@/lib/api/exams';
import {
  FiActivity,
  FiAlertCircle,
  FiArrowLeft,
  FiArrowRight,
  FiAward,
  FiBarChart2,
  FiCheck,
  FiChevronRight,
  FiClock,
  FiLock,
  FiMinus,
  FiPieChart,
  FiRefreshCw,
  FiTarget,
  FiTrendingDown,
  FiTrendingUp,
  FiXCircle,
} from 'react-icons/fi';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const HANZI_FONT_STYLE = {
  fontFamily:
    'var(--font-noto-sc), "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", serif',
} as const;

const CHART_COLORS = ['#c81e2b', '#c9973e', '#0d9488', '#0284c7', '#b45309', '#64748b'];

function formatTime(seconds: number): string {
  if (!seconds || isNaN(seconds) || seconds < 0) return '—';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return `${Math.round(s)}s`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatDuration(seconds: number): string {
  if (!seconds || isNaN(seconds) || seconds < 0) return '—';
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.round(seconds % 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function formatPercent(value: number): string {
  if (!value || isNaN(value)) return '—';
  return `${value.toFixed(1)}%`;
}

function getAttemptResultHref(examId?: number, attemptId?: number) {
  if (examId && examId > 0) {
    return `/exam/${examId}/result?attemptId=${attemptId}`;
  }
  return `/exam/result/${attemptId}`;
}

function ChineseSealChop({ text = '统计', compact = false }: { text?: string; compact?: boolean }) {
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

function CustomTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-[#e7dac7] bg-[#fffdf9]/95 px-3.5 py-2.5 text-xs shadow-lg backdrop-blur-md dark:border-white/[0.12] dark:bg-[#0f172a]/95">
      <p className="mb-1.5 font-bold text-slate-900 dark:text-[#f7f3eb]">{label}</p>
      {payload.map((p: any, i: number) => (
        <p key={i} className="flex items-center justify-between gap-4 py-0.5 tabular-nums text-stone-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} />
            <span>{p.name}</span>
          </span>
          <span className="font-bold text-slate-900 dark:text-white">
            {typeof p.value === 'number' ? p.value.toFixed(1) : p.value}
          </span>
        </p>
      ))}
    </div>
  );
}

function PanelHeader({
  icon: Icon,
  title,
  cn,
  subtitle,
  right,
}: {
  icon: React.ElementType;
  title: string;
  cn: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div>
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#e7dac7] bg-[#faf4ea] text-[#b91c1c] dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-rose-300">
            <Icon size={14} />
          </span>
          <h2 className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-[#f7f3eb]">
            {title}
          </h2>
          <span
            style={HANZI_FONT_STYLE}
            className="hidden text-[11px] font-medium text-[#9a7b5c] dark:text-amber-200/55 sm:inline"
          >
            {cn}
          </span>
        </div>
        {subtitle && (
          <p className="mt-1 pl-9 text-xs text-stone-500 dark:text-slate-400">{subtitle}</p>
        )}
      </div>
      {right}
    </div>
  );
}

const HISTORY_STATS_CACHE_TTL_MS = 60_000;
const historyStatsCache = new Map<string, { data: HistoryStatsData; fetchedAt: number }>();

const PANEL_CLS =
  'rounded-2xl border border-[#e7dac7] bg-[#fffdf9]/95 shadow-[0_10px_28px_-12px_rgba(92,58,28,0.10)] backdrop-blur-xl dark:border-white/[0.08] dark:bg-[#11192b]/92 dark:shadow-[0_14px_34px_-14px_rgba(0,0,0,0.48)]';

export default function ThongKePage() {
  const router = useRouter();
  const { isAuthenticated, user } = useAuthStore();
  const searchParams = useSearchParams();
  const [stats, setStats] = useState<HistoryStatsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const subjectParam = searchParams.get('subject');

  const loadStats = useCallback(
    async (forceRefresh = false) => {
      setError(null);
      try {
        const subjectCode = subjectParam
          ? SUBJECT_SLUG_TO_CODE[subjectParam] || subjectParam.toUpperCase()
          : undefined;
        const cacheKey = `${user?.id || 0}:${subjectCode || 'ALL'}`;
        const cached = !forceRefresh ? historyStatsCache.get(cacheKey) : null;
        if (cached && Date.now() - cached.fetchedAt < HISTORY_STATS_CACHE_TTL_MS) {
          setStats(cached.data);
          setLoading(false);
          return;
        }

        setLoading(true);
        const data = await getHistoryStats(subjectCode);
        historyStatsCache.set(cacheKey, { data, fetchedAt: Date.now() });
        setStats(data);
      } catch (e: any) {
        console.error(e);
        setError(e?.response?.data?.message || e?.message || 'Lỗi khi tải thống kê');
      } finally {
        setLoading(false);
      }
    },
    [subjectParam, user?.id],
  );

  useEffect(() => {
    if (isAuthenticated) loadStats();
    else setLoading(false);
  }, [isAuthenticated, loadStats]);

  const displayStats: HistoryStatsData | null = stats;
  const backHref = subjectParam ? `/lich-su?subject=${subjectParam}` : '/lich-su';
  const summarySubtitle = displayStats
    ? `${displayStats.overview.totalAttempts} lần thi · ${displayStats.overview.activeDays} ngày hoạt động · Điểm TB ${displayStats.overview.avgScore.toFixed(1)}/10`
    : loading
      ? 'Đang tải phân tích thành tích...'
      : 'Phân tích tiến độ và hiệu suất luyện thi CSCA';

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2.5">
      <Link
        href={backHref}
        className="inline-flex items-center gap-2 rounded-xl border border-[#e3d5c1] bg-[#fffdf9]/90 px-3.5 py-2 text-xs font-bold text-[#5a4533] transition-colors hover:border-[#b91c1c]/40 hover:text-[#b91c1c] dark:border-white/[0.1] dark:bg-[#0f172a]/85 dark:text-slate-200 dark:hover:border-rose-400/40 dark:hover:text-rose-200 sm:text-sm"
      >
        <FiArrowLeft size={14} />
        <span>Lịch sử thi</span>
      </Link>
      <button
        type="button"
        onClick={() => loadStats(true)}
        disabled={loading}
        className="inline-flex items-center gap-2 rounded-xl bg-[#b91c1c] px-4 py-2 text-xs font-bold text-[#fffdf9] shadow-sm shadow-[#b91c1c]/20 transition-colors hover:bg-[#991b1b] disabled:opacity-50 dark:bg-[#c81e2b] dark:hover:bg-[#b91c1c] sm:text-sm"
      >
        <FiRefreshCw size={14} className={loading ? 'animate-spin' : ''} />
        <span>Tải lại</span>
      </button>
    </div>
  );

  if (!isAuthenticated && !loading) {
    const loginPrompt = (
      <div className={`relative mx-auto max-w-2xl overflow-hidden p-8 text-center sm:p-11 ${PANEL_CLS}`}>
        <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#b91c1c] via-[#c9973e]/80 to-transparent" />
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-rose-200/80 bg-rose-50 text-[#b91c1c] dark:border-rose-500/25 dark:bg-rose-500/12 dark:text-rose-300">
          <FiLock size={24} />
        </div>
        <p
          style={HANZI_FONT_STYLE}
          className="text-xs font-semibold tracking-[0.2em] text-[#9a7b5c] dark:text-amber-200/60"
        >
          统计分析 · PHÂN TÍCH HỌC TẬP CSCA
        </p>
        <h2 className="mt-2 text-xl font-extrabold text-slate-900 dark:text-[#f7f3eb]">
          Đăng nhập để xem thống kê
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-stone-600 dark:text-slate-400">
          Theo dõi tiến trình học tập và phân tích chi tiết kết quả thi của bạn.
        </p>
        <Link
          href="/login"
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#b91c1c] px-7 py-2.5 text-sm font-bold text-[#fffdf9] shadow-sm transition-colors hover:bg-[#991b1b] dark:bg-[#c81e2b] dark:hover:bg-[#b91c1c]"
        >
          <span>Đăng nhập ngay</span>
          <FiArrowRight size={15} />
        </Link>
      </div>
    );

    if (subjectParam) {
      return (
        <SubjectStudyShell
          title="Thống Kê Chi Tiết"
          subtitle="Theo dõi tiến trình học tập và phân tích chi tiết kết quả thi CSCA."
          subjectSlug={subjectParam}
          activeSection="lich-su"
          useCustomTitle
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

  const content = (
    <div className="space-y-5">
      {/* Standalone Header */}
      {!subjectParam && (
        <section className={`relative overflow-hidden px-5 py-5 sm:px-7 sm:py-6 ${PANEL_CLS}`}>
          <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#b91c1c] via-[#c9973e]/80 to-transparent" />
          <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3.5">
              <ChineseSealChop text="统计" />
              <div>
                <p
                  style={HANZI_FONT_STYLE}
                  className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#9a7b5c] dark:text-amber-200/65"
                >
                  统计分析 · PHÂN TÍCH THÀNH TÍCH CSCA
                </p>
                <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-[#f7f3eb] sm:text-[28px]">
                  Thống Kê Chi Tiết
                </h1>
                <p className="mt-1 text-sm font-medium text-stone-600 dark:text-slate-400">
                  {summarySubtitle}
                </p>
              </div>
            </div>
            {headerActions}
          </div>
        </section>
      )}

      {/* Error State */}
      {error && (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/90 p-5 dark:border-rose-500/25 dark:bg-rose-500/10">
          <FiAlertCircle className="mt-0.5 shrink-0 text-[#b91c1c] dark:text-rose-300" size={20} />
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-[#991b1b] dark:text-rose-200">
              Lỗi khi tải dữ liệu
            </h3>
            <p className="mt-1 text-sm text-[#7f1d1d] dark:text-rose-200/80">{error}</p>
          </div>
          <button
            type="button"
            onClick={() => loadStats(true)}
            className="shrink-0 rounded-xl border border-rose-200 bg-white px-4 py-2 text-xs font-bold text-[#b91c1c] transition-colors hover:bg-rose-50 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-200"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* Empty State */}
      {!loading && (!displayStats || displayStats.overview.totalAttempts === 0) && !error && (
        <div className={`px-6 py-14 text-center ${PANEL_CLS}`}>
          <div
            style={HANZI_FONT_STYLE}
            className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-[#e7dac7] bg-[#faf4ea] text-2xl font-bold text-[#9a7b5c] dark:border-white/[0.08] dark:bg-[#0d1526] dark:text-amber-200/70"
          >
            析
          </div>
          <h3 className="text-base font-extrabold text-slate-900 dark:text-[#f7f3eb]">
            Chưa có dữ liệu thống kê
          </h3>
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-stone-500 dark:text-slate-400">
            Hãy hoàn thành ít nhất 1 bài thi để xem biểu đồ phân tích thành tích chi tiết.
          </p>
          <Link
            href="/de-mo-phong"
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#b91c1c] px-6 py-2.5 text-sm font-bold text-[#fffdf9] shadow-sm transition-colors hover:bg-[#991b1b] dark:bg-[#c81e2b] dark:hover:bg-[#b91c1c]"
          >
            <span>Làm đề ngay</span>
            <FiArrowRight size={15} />
          </Link>
        </div>
      )}

      {/* Loading Skeletons */}
      {loading && (
        <div className="space-y-5">
          <div className="h-32 animate-pulse rounded-2xl border border-[#e7dac7] bg-[#fffdf9]/90 dark:border-white/[0.08] dark:bg-[#11192b]/90" />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-72 animate-pulse rounded-2xl border border-[#e7dac7] bg-[#fffdf9]/90 dark:border-white/[0.08] dark:bg-[#11192b]/90"
              />
            ))}
          </div>
        </div>
      )}

      {displayStats && !loading && displayStats.overview.totalAttempts > 0 && (
        <>
          {/* ROW 1: Unified Academic Overview Ledger */}
          <section className={`overflow-hidden ${PANEL_CLS}`}>
            <div className="h-[2px] w-full bg-gradient-to-r from-[#b91c1c] via-[#c9973e]/80 to-transparent" />
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#efe5d7] px-5 py-3.5 dark:border-white/[0.06] sm:px-6">
              <div className="flex items-center gap-2.5">
                <ChineseSealChop text="总览" compact />
                <span className="text-sm font-bold text-[#3f2a1d] dark:text-[#f5efe6]">
                  Tổng quan quá trình luyện thi
                </span>
                <span
                  style={HANZI_FONT_STYLE}
                  className="text-xs text-[#9a7b5c] dark:text-amber-200/60"
                >
                  成绩总览
                </span>
              </div>
              <span className="text-xs font-semibold tabular-nums text-stone-500 dark:text-slate-400">
                {displayStats.overview.totalCorrect.toLocaleString()} câu đúng ·{' '}
                {displayStats.overview.totalIncorrect.toLocaleString()} câu sai
              </span>
            </div>

            <div className="grid grid-cols-2 gap-px bg-[#efe5d7] dark:bg-white/[0.07] lg:grid-cols-4">
              <div className="bg-[#fffdf9] px-5 py-4 dark:bg-[#11192b] sm:px-6 sm:py-5">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-semibold text-stone-500 dark:text-slate-400">
                    Tổng lần thi
                  </span>
                  <span style={HANZI_FONT_STYLE} className="text-[11px] text-stone-400 dark:text-slate-500">
                    总次数
                  </span>
                </div>
                <p className="mt-2 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-[#f7f3eb] sm:text-[28px]">
                  {displayStats.overview.totalAttempts}
                </p>
                <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">
                  {displayStats.overview.uniqueExams} đề riêng biệt
                </p>
              </div>

              <div className="bg-[#fffdf9] px-5 py-4 dark:bg-[#11192b] sm:px-6 sm:py-5">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-semibold text-stone-500 dark:text-slate-400">
                    Điểm trung bình
                  </span>
                  <span style={HANZI_FONT_STYLE} className="text-[11px] text-stone-400 dark:text-slate-500">
                    平均分
                  </span>
                </div>
                <div className="mt-2 flex items-baseline gap-1 tabular-nums">
                  <span className="text-2xl font-extrabold text-[#a16207] dark:text-[#e5b567] sm:text-[28px]">
                    {displayStats.overview.avgScore.toFixed(1)}
                  </span>
                  <span className="text-xs font-semibold text-stone-400 dark:text-slate-500">/10</span>
                </div>
                <p className="mt-1 text-xs tabular-nums text-stone-500 dark:text-slate-400">
                  Cao: {displayStats.overview.maxScore.toFixed(1)} · Thấp:{' '}
                  {displayStats.overview.minScore.toFixed(1)}
                </p>
              </div>

              <div className="bg-[#fffdf9] px-5 py-4 dark:bg-[#11192b] sm:px-6 sm:py-5">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-semibold text-stone-500 dark:text-slate-400">
                    Ngày hoạt động
                  </span>
                  <span style={HANZI_FONT_STYLE} className="text-[11px] text-stone-400 dark:text-slate-500">
                    学习天数
                  </span>
                </div>
                <p className="mt-2 text-2xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400 sm:text-[28px]">
                  {displayStats.overview.activeDays}
                </p>
                <p className="mt-1 text-xs tabular-nums text-stone-500 dark:text-slate-400">
                  {(displayStats.overview.totalCorrect + displayStats.overview.totalIncorrect).toLocaleString()} câu đã làm
                </p>
              </div>

              <div className="bg-[#fffdf9] px-5 py-4 dark:bg-[#11192b] sm:px-6 sm:py-5">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-semibold text-stone-500 dark:text-slate-400">
                    Tổng thời gian
                  </span>
                  <span style={HANZI_FONT_STYLE} className="text-[11px] text-stone-400 dark:text-slate-500">
                    总用时
                  </span>
                </div>
                <p className="mt-2 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-[#f7f3eb] sm:text-[28px]">
                  {formatDuration(displayStats.overview.totalDurationSeconds)}
                </p>
                <p className="mt-1 text-xs tabular-nums text-stone-500 dark:text-slate-400">
                  TB {formatTime(displayStats.overview.avgDurationSeconds)}/bài
                </p>
              </div>
            </div>
          </section>

          {/* ROW 2: Score Distribution + Pass/Fail */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
            <div className={`p-5 sm:p-6 lg:col-span-3 ${PANEL_CLS}`}>
              <PanelHeader
                icon={FiBarChart2}
                title="Phân bố điểm số"
                cn="分数分布"
                subtitle="Số lần thi theo từng khoảng điểm"
                right={
                  <span className="rounded-lg border border-[#e7dac7] bg-[#faf4ea] px-2.5 py-1 text-xs font-semibold tabular-nums text-stone-600 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-300">
                    {displayStats.scoreDistribution.reduce((s, d) => s + d.count, 0)} lượt thi
                  </span>
                }
              />
              <ResponsiveContainer width="100%" height={220}>
                <BarChart
                  data={displayStats.scoreDistribution.map((d) => ({
                    name: d.range,
                    Số_lần: d.count,
                    'Tỷ lệ (%)': parseFloat(d.percentage.toFixed(1)),
                  }))}
                  margin={{ top: 5, right: 10, left: -12, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 12, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                  <Tooltip content={<CustomTooltip />} />
                  <Bar dataKey="Số_lần" fill="#c81e2b" radius={[6, 6, 0, 0]} name="Số lần thi" />
                </BarChart>
              </ResponsiveContainer>
              <div className="mt-3 flex flex-wrap gap-3 border-t border-[#efe5d7] pt-3 dark:border-white/[0.07]">
                {displayStats.scoreDistribution.map((d, i) => (
                  <div key={d.range} className="flex items-center gap-1.5 text-xs tabular-nums">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ background: CHART_COLORS[i % CHART_COLORS.length] }}
                    />
                    <span className="text-stone-500 dark:text-slate-400">{d.range}:</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      {d.count} ({d.percentage.toFixed(0)}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className={`p-5 sm:p-6 lg:col-span-2 ${PANEL_CLS}`}>
              <PanelHeader
                icon={FiPieChart}
                title="Tỷ lệ đỗ / chưa đỗ"
                cn="通过率"
                subtitle="≥60% = Đạt · <60% = Chưa đạt"
              />
              <div className="flex items-center gap-4">
                <ResponsiveContainer width="50%" height={180}>
                  <PieChart>
                    <Pie
                      data={[
                        { name: 'Đạt', value: displayStats.passFail.passCount },
                        { name: 'Chưa đạt', value: displayStats.passFail.failCount },
                      ]}
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={74}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      <Cell fill="#10b981" />
                      <Cell fill="#e11d48" />
                    </Pie>
                    <Tooltip content={<CustomTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="space-y-3">
                  <div className="flex items-center gap-2.5">
                    <div className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500" />
                    <div>
                      <p className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {displayStats.passFail.passCount} lần đạt
                      </p>
                      <p className="text-xs text-stone-500 dark:text-slate-400">≥60%</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <div className="h-2.5 w-2.5 shrink-0 rounded-full bg-rose-500" />
                    <div>
                      <p className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {displayStats.passFail.failCount} chưa đạt
                      </p>
                      <p className="text-xs text-stone-500 dark:text-slate-400">&lt;60%</p>
                    </div>
                  </div>
                  <div className="border-t border-[#efe5d7] pt-2 dark:border-white/[0.07]">
                    <p className="text-xs tabular-nums text-stone-500 dark:text-slate-400">
                      Tổng:{' '}
                      <strong className="text-slate-800 dark:text-slate-200">
                        {displayStats.passFail.totalCount} lần thi
                      </strong>
                    </p>
                  </div>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[#efe5d7] pt-4 dark:border-white/[0.07]">
                <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/80 p-3 text-center dark:border-emerald-500/25 dark:bg-emerald-500/10">
                  <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    Tỷ lệ đạt
                  </p>
                  <p className="mt-0.5 text-xl font-extrabold tabular-nums text-emerald-800 dark:text-emerald-300">
                    {displayStats.passFail.passRate.toFixed(1)}%
                  </p>
                </div>
                <div className="rounded-xl border border-amber-200/80 bg-amber-50/80 p-3 text-center dark:border-amber-500/25 dark:bg-amber-500/10">
                  <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                    Xuất sắc (≥80%)
                  </p>
                  <p className="mt-0.5 text-xl font-extrabold tabular-nums text-amber-900 dark:text-amber-200">
                    {displayStats.passFail.excellentRate.toFixed(1)}%
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* ROW 3: Monthly Trend + Improvement */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
            <div className={`p-5 sm:p-6 lg:col-span-3 ${PANEL_CLS}`}>
              <PanelHeader
                icon={FiTrendingUp}
                title="Xu hướng điểm số theo tháng"
                cn="月度趋势"
                subtitle="Điểm TB qua 6 tháng gần nhất"
                right={
                  displayStats.improvement && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold ${
                        displayStats.improvement.trend === 'improving'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/25 dark:bg-emerald-500/12 dark:text-emerald-300'
                          : displayStats.improvement.trend === 'declining'
                            ? 'border-rose-200 bg-rose-50 text-[#b91c1c] dark:border-rose-500/25 dark:bg-rose-500/12 dark:text-rose-300'
                            : 'border-[#e7dac7] bg-[#faf4ea] text-stone-600 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-300'
                      }`}
                    >
                      {displayStats.improvement.trend === 'improving' ? (
                        <FiTrendingUp size={12} />
                      ) : displayStats.improvement.trend === 'declining' ? (
                        <FiTrendingDown size={12} />
                      ) : (
                        <FiMinus size={12} />
                      )}
                      {displayStats.improvement.trend === 'improving'
                        ? 'Tiến bộ'
                        : displayStats.improvement.trend === 'declining'
                          ? 'Cần cải thiện'
                          : 'Ổn định'}
                    </span>
                  )
                }
              />
              {displayStats.monthlyTrend.length > 1 ? (
                <ResponsiveContainer width="100%" height={220}>
                  <AreaChart
                    data={displayStats.monthlyTrend.map((m) => ({
                      tháng: m.monthLabel,
                      'Điểm TB': parseFloat(m.avgScore.toFixed(1)),
                      'Điểm cao nhất': parseFloat(m.maxScore.toFixed(1)),
                    }))}
                    margin={{ top: 5, right: 10, left: -12, bottom: 5 }}
                  >
                    <defs>
                      <linearGradient id="cscaScoreArea" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#c81e2b" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#c81e2b" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                    <XAxis dataKey="tháng" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 10]} tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <Tooltip content={<CustomTooltip />} />
                    <Area
                      type="monotone"
                      dataKey="Điểm TB"
                      stroke="#c81e2b"
                      strokeWidth={2.5}
                      fill="url(#cscaScoreArea)"
                      name="Điểm TB"
                    />
                    <Line
                      type="monotone"
                      dataKey="Điểm cao nhất"
                      stroke="#c9973e"
                      strokeWidth={1.75}
                      dot={{ r: 3, fill: '#c9973e' }}
                      name="Điểm cao nhất"
                      strokeDasharray="4 4"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-52 items-center justify-center text-sm text-stone-400 dark:text-slate-500">
                  Cần thêm dữ liệu qua nhiều tháng để hiển thị xu hướng
                </div>
              )}
            </div>

            <div className={`p-5 sm:p-6 lg:col-span-2 ${PANEL_CLS}`}>
              <PanelHeader icon={FiAward} title="Mức độ tiến bộ" cn="进步评估" />
              {displayStats.improvement ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-[#efe5d7] bg-[#faf4ea]/75 p-3.5 text-center dark:border-white/[0.07] dark:bg-white/[0.03]">
                      <p className="text-xs font-medium text-stone-500 dark:text-slate-400">Nửa đầu</p>
                      <p className="mt-1 text-xl font-extrabold tabular-nums text-slate-800 dark:text-slate-200">
                        {displayStats.improvement.firstHalfAvg.toFixed(1)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#e7dac7] bg-[#f8efe2] p-3.5 text-center dark:border-amber-400/20 dark:bg-amber-500/[0.08]">
                      <p className="text-xs font-medium text-[#8a6539] dark:text-amber-200/80">Nửa sau</p>
                      <p className="mt-1 text-xl font-extrabold tabular-nums text-[#7c3f1c] dark:text-amber-200">
                        {displayStats.improvement.secondHalfAvg.toFixed(1)}
                      </p>
                    </div>
                  </div>
                  <div
                    className={`rounded-xl border p-5 text-center ${
                      displayStats.improvement.improvement > 0
                        ? 'border-emerald-200 bg-emerald-50/80 dark:border-emerald-500/25 dark:bg-emerald-500/10'
                        : displayStats.improvement.improvement < 0
                          ? 'border-rose-200 bg-rose-50/80 dark:border-rose-500/25 dark:bg-rose-500/10'
                          : 'border-[#efe5d7] bg-[#faf4ea]/70 dark:border-white/[0.07] dark:bg-white/[0.03]'
                    }`}
                  >
                    <p
                      className={`text-3xl font-extrabold tabular-nums ${
                        displayStats.improvement.improvement > 0
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : displayStats.improvement.improvement < 0
                            ? 'text-[#b91c1c] dark:text-rose-300'
                            : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {displayStats.improvement.improvement > 0 ? '+' : ''}
                      {displayStats.improvement.improvement.toFixed(1)}
                    </p>
                    <p className="mt-1.5 text-xs font-semibold text-stone-600 dark:text-slate-300">
                      {displayStats.improvement.improvement > 0
                        ? 'Điểm số của bạn đang cải thiện tích cực.'
                        : displayStats.improvement.improvement < 0
                          ? 'Điểm gần đây giảm nhẹ so với giai đoạn đầu.'
                          : 'Phong độ điểm số đang giữ ở mức ổn định.'}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="py-10 text-center text-sm text-stone-400 dark:text-slate-500">
                  Chưa đủ dữ liệu đánh giá
                </p>
              )}
            </div>
          </div>

          {/* ROW 4: Subject Stats + Difficulty */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
            <div className={`p-5 sm:p-6 lg:col-span-3 ${PANEL_CLS}`}>
              <PanelHeader
                icon={FiTarget}
                title="Điểm trung bình theo môn học"
                cn="学科表现"
                subtitle="So sánh điểm TB và điểm cao nhất giữa các môn"
              />
              {displayStats.subjects.length > 0 ? (
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart
                    data={displayStats.subjects.map((s) => ({
                      name: s.subjectName,
                      'Điểm TB': parseFloat(s.avgScore.toFixed(1)),
                      'Điểm cao nhất': parseFloat(s.maxScore.toFixed(1)),
                    }))}
                    layout="vertical"
                    margin={{ top: 5, right: 24, left: 68, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" horizontal={false} />
                    <XAxis type="number" domain={[0, 10]} tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis type="category" dataKey="name" tick={{ fontSize: 12, fill: '#94a3b8' }} width={70} axisLine={false} tickLine={false} />
                    <Tooltip content={<CustomTooltip />} />
                    <Bar dataKey="Điểm TB" fill="#c81e2b" radius={[0, 6, 6, 0]} name="Điểm TB" />
                    <Bar dataKey="Điểm cao nhất" fill="#d4a359" radius={[0, 6, 6, 0]} name="Điểm cao nhất" />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-52 items-center justify-center text-sm text-stone-400 dark:text-slate-500">
                  Chưa có dữ liệu theo môn học
                </div>
              )}

              {displayStats.subjects.length > 0 && (
                <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[#efe5d7] pt-4 dark:border-white/[0.07] sm:grid-cols-2">
                  {displayStats.subjects.map((s) => {
                    const scoreColor =
                      s.avgScore >= 8
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : s.avgScore >= 6
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-[#b91c1c] dark:text-rose-300';
                    return (
                      <div
                        key={s.subjectId}
                        className="rounded-xl border border-[#efe5d7] bg-[#faf4ea]/65 p-3.5 dark:border-white/[0.07] dark:bg-white/[0.03]"
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-bold text-slate-900 dark:text-[#f7f3eb]">
                            {s.subjectName}
                          </p>
                          <span className={`text-lg font-extrabold tabular-nums ${scoreColor}`}>
                            {s.avgScore.toFixed(1)}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 text-xs tabular-nums text-stone-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <FiCheck className="text-emerald-600 dark:text-emerald-400" size={11} />
                            {s.totalCorrect} đúng
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <FiXCircle className="text-rose-500 dark:text-rose-400" size={11} />
                            {s.totalIncorrect} sai
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <FiClock size={11} />
                            {formatTime(s.avgDurationSeconds)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className={`p-5 sm:p-6 lg:col-span-2 ${PANEL_CLS}`}>
              <PanelHeader
                icon={FiActivity}
                title="Phân tích theo độ khó"
                cn="难度分析"
                subtitle="Hiệu suất với từng mức độ đề thi"
              />
              {displayStats.difficulties.length > 0 ? (
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart
                    data={displayStats.difficulties.map((d) => ({
                      name: d.difficulty === 'easy' ? 'Dễ' : d.difficulty === 'medium' ? 'TB' : 'Khó',
                      'Tỷ lệ đạt (%)': parseFloat(d.passRate.toFixed(1)),
                      'Điểm TB (%)': parseFloat(d.avgPercentage.toFixed(1)),
                    }))}
                    margin={{ top: 5, right: 10, left: -12, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                    <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <Tooltip content={<CustomTooltip />} />
                    <Bar dataKey="Tỷ lệ đạt (%)" fill="#10b981" radius={[4, 4, 0, 0]} name="Tỷ lệ đạt (%)" />
                    <Bar dataKey="Điểm TB (%)" fill="#c9973e" radius={[4, 4, 0, 0]} name="Điểm TB (%)" />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-48 items-center justify-center text-sm text-stone-400 dark:text-slate-500">
                  Chưa có dữ liệu theo độ khó
                </div>
              )}

              {displayStats.difficulties.length > 0 && (
                <div className="mt-3 space-y-2.5 border-t border-[#efe5d7] pt-3 dark:border-white/[0.07]">
                  {displayStats.difficulties.map((d) => {
                    const color =
                      d.difficulty === 'easy'
                        ? '#10b981'
                        : d.difficulty === 'medium'
                          ? '#d97706'
                          : '#e11d48';
                    const label =
                      d.difficulty === 'easy'
                        ? 'Dễ'
                        : d.difficulty === 'medium'
                          ? 'Trung bình'
                          : 'Khó';
                    return (
                      <div key={d.difficulty} className="flex items-center justify-between text-xs tabular-nums">
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />
                          <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                            {label}
                          </span>
                          <span className="text-stone-400 dark:text-slate-500">
                            ({d.attemptCount} lần)
                          </span>
                        </div>
                        <div className="flex items-center gap-3 text-stone-500 dark:text-slate-400">
                          <span>
                            Đạt:{' '}
                            <strong className="text-slate-800 dark:text-slate-200">
                              {d.passRate.toFixed(0)}%
                            </strong>
                          </span>
                          <span>
                            TB:{' '}
                            <strong className="text-slate-800 dark:text-slate-200">
                              {d.avgPercentage.toFixed(0)}%
                            </strong>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* ROW 5: Time Management + Recent Attempts */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
            <div className={`p-5 sm:p-6 lg:col-span-2 ${PANEL_CLS}`}>
              <PanelHeader
                icon={FiClock}
                title="Quản lý thời gian"
                cn="用时分析"
                subtitle="Phân bổ tốc độ giữa câu đúng và câu sai"
              />
              <div className="space-y-2.5">
                {[
                  {
                    label: 'TB thời gian / bài',
                    value: formatDuration(displayStats.timeStats.avgDurationSeconds),
                    color: 'text-slate-900 dark:text-slate-100',
                  },
                  {
                    label: 'TB thời gian / câu',
                    value:
                      displayStats.timeStats.avgSecondsPerQuestion > 120
                        ? `${Math.round(displayStats.timeStats.avgSecondsPerQuestion / 60)} phút`
                        : `${Math.round(displayStats.timeStats.avgSecondsPerQuestion)}s`,
                    color:
                      displayStats.timeStats.avgSecondsPerQuestion > 120
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-slate-900 dark:text-slate-100',
                  },
                  {
                    label: 'Tỷ lệ thời gian sử dụng',
                    value: formatPercent(displayStats.timeStats.avgTimeUsedPercent),
                    color:
                      displayStats.timeStats.avgTimeUsedPercent > 100
                        ? 'text-[#b91c1c] dark:text-rose-300'
                        : 'text-slate-900 dark:text-slate-100',
                  },
                  {
                    label: 'Câu đúng (TB)',
                    value: formatTime(displayStats.timeStats.correctAvgSeconds),
                    color: 'text-emerald-700 dark:text-emerald-400',
                  },
                  {
                    label: 'Câu sai (TB)',
                    value: formatTime(displayStats.timeStats.incorrectAvgSeconds),
                    color: 'text-[#b91c1c] dark:text-rose-300',
                  },
                ].map((item, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between rounded-xl border border-[#efe5d7] bg-[#faf4ea]/65 px-3.5 py-2.5 dark:border-white/[0.06] dark:bg-white/[0.025]"
                  >
                    <span className="text-xs font-medium text-stone-600 dark:text-slate-400">
                      {item.label}
                    </span>
                    <span className={`text-sm font-bold tabular-nums ${item.color}`}>{item.value}</span>
                  </div>
                ))}
              </div>

              {displayStats.timeStats.correctAvgSeconds > 0 &&
                displayStats.timeStats.incorrectAvgSeconds > 0 && (
                  <div
                    className={`mt-4 rounded-xl border p-3.5 text-xs font-medium leading-relaxed ${
                      displayStats.timeStats.incorrectAvgSeconds >
                      displayStats.timeStats.correctAvgSeconds * 1.3
                        ? 'border-amber-200 bg-amber-50/85 text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200'
                        : 'border-emerald-200 bg-emerald-50/85 text-emerald-900 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-200'
                    }`}
                  >
                    {displayStats.timeStats.incorrectAvgSeconds >
                    displayStats.timeStats.correctAvgSeconds * 1.3
                      ? `Câu sai mất nhiều thời gian hơn ${((displayStats.timeStats.incorrectAvgSeconds / displayStats.timeStats.correctAvgSeconds - 1) * 100).toFixed(0)}% — nên đánh dấu câu khó để quay lại sau nhằm tối ưu điểm số.`
                      : 'Thời gian phân bổ hợp lý giữa câu đúng và câu sai.'}
                  </div>
                )}
            </div>

            <div className={`overflow-hidden lg:col-span-3 ${PANEL_CLS}`}>
              <div className="flex items-center justify-between border-b border-[#efe5d7] px-5 py-4 dark:border-white/[0.07] sm:px-6">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#e7dac7] bg-[#faf4ea] text-[#b91c1c] dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-rose-300">
                    <FiActivity size={14} />
                  </span>
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-[#f7f3eb]">
                    Các lần thi gần đây
                  </h2>
                  <span
                    style={HANZI_FONT_STYLE}
                    className="hidden text-[11px] text-[#9a7b5c] dark:text-amber-200/55 sm:inline"
                  >
                    近期记录
                  </span>
                </div>
                <Link
                  href={backHref}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#b91c1c] transition-colors hover:text-[#991b1b] dark:text-rose-300 dark:hover:text-rose-200"
                >
                  <span>Xem tất cả</span>
                  <FiChevronRight size={13} />
                </Link>
              </div>
              <div className="max-h-96 overflow-x-auto overflow-y-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-[#faf4ea]/95 backdrop-blur-sm dark:bg-[#0e1525]/95">
                    <tr className="border-b border-[#efe5d7] text-left text-[11px] font-bold uppercase tracking-[0.06em] text-[#7c6a58] dark:border-white/[0.07] dark:text-slate-400">
                      <th className="px-4 py-3">Đề thi</th>
                      <th className="px-3 py-3">Môn</th>
                      <th className="px-3 py-3 text-center">Điểm</th>
                      <th className="px-3 py-3 text-center">%</th>
                      <th className="px-3 py-3 text-center">Đ/S</th>
                      <th className="px-3 py-3 text-center">Thời gian</th>
                      <th className="px-3 py-3 text-center">Kết quả</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f2eadf] dark:divide-white/[0.05]">
                    {displayStats.recentAttempts.slice(0, 10).map((a) => {
                      const isPass = a.percentage >= 60;
                      return (
                        <tr
                          key={a.id}
                          onClick={() => router.push(getAttemptResultHref(a.examId, a.id))}
                          className="cursor-pointer transition-colors hover:bg-[#fdf8f0] dark:hover:bg-white/[0.03]"
                        >
                          <td className="max-w-[170px] truncate px-4 py-3 font-semibold text-slate-900 dark:text-[#f5f0e6]">
                            {a.examTitle || `Đề #${a.examId}`}
                          </td>
                          <td className="px-3 py-3">
                            <span className="rounded-md border border-[#e7dac7] bg-[#faf4ea] px-2 py-0.5 text-[11px] font-semibold text-stone-600 dark:border-white/[0.08] dark:bg-slate-800 dark:text-slate-300">
                              {a.subjectName}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-center font-extrabold tabular-nums text-slate-900 dark:text-white">
                            {a.score.toFixed(1)}
                          </td>
                          <td className="px-3 py-3 text-center tabular-nums">
                            <span
                              className={`text-xs font-bold ${
                                a.percentage >= 80
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : a.percentage >= 60
                                    ? 'text-amber-700 dark:text-amber-300'
                                    : 'text-[#b91c1c] dark:text-rose-300'
                              }`}
                            >
                              {a.percentage.toFixed(0)}%
                            </span>
                          </td>
                          <td className="px-3 py-3 text-center text-xs tabular-nums">
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                              {a.totalCorrect}
                            </span>
                            <span className="mx-1 text-stone-300 dark:text-slate-600">/</span>
                            <span className="font-semibold text-[#b91c1c] dark:text-rose-300">
                              {a.totalIncorrect}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-center text-xs tabular-nums text-stone-500 dark:text-slate-400">
                            {formatTime(a.durationSeconds)}
                          </td>
                          <td className="px-3 py-3 text-center">
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                                isPass
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/12 dark:text-emerald-300'
                                  : 'border-rose-200 bg-rose-50 text-[#b91c1c] dark:border-rose-500/25 dark:bg-rose-500/12 dark:text-rose-300'
                              }`}
                            >
                              {isPass ? 'Đạt' : 'Chưa'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );

  if (subjectParam) {
    return (
      <SubjectStudyShell
        title="Thống Kê Chi Tiết"
        subtitle={summarySubtitle}
        subjectSlug={subjectParam}
        activeSection="lich-su"
        headerAction={headerActions}
        useCustomTitle
      >
        {content}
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
        {content}
      </main>
    </div>
  );
}
