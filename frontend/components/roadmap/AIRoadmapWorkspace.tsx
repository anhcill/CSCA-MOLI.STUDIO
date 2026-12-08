'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  FiAlertTriangle,
  FiArrowRight,
  FiAward,
  FiBookOpen,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiClock,
  FiCompass,
  FiFlag,
  FiLayers,
  FiLock,
  FiPlayCircle,
  FiRefreshCw,
  FiShield,
  FiSliders,
  FiStar,
  FiTarget,
  FiTrendingUp,
  FiZap,
} from 'react-icons/fi';
import type {
  CreateStudyPlanPayload,
  ExamRecommendation,
  StudyPlanData,
  StudyPlanDay,
  StudyPlanTaskItem,
  TopicAnalysisData,
} from '@/lib/api/insights';
import { AIInsights } from '@/components/ai/AIInsights';
import LearningActionsPanel from '@/components/insights/LearningActionsPanel';
import RoadmapBuilderModal from './RoadmapBuilderModal';

interface RoadmapMilestone {
  id: number;
  title: string;
  description: string;
  status: 'completed' | 'current' | 'locked';
  icon?: string;
  color?: string;
}

interface RoadmapStats {
  attempts?: number;
  avgScore?: number;
  weeklyChange?: number;
}

interface AIRoadmapWorkspaceProps {
  subjectCode?: string;
  subjectLabel?: string;
  milestones: RoadmapMilestone[];
  stats: RoadmapStats | null;
  studyPlan: StudyPlanData | null;
  topicData: TopicAnalysisData | null;
  recommendations: ExamRecommendation[];
  loading: boolean;
  generating: boolean;
  errorMessage?: string | null;
  onRefreshPlan: () => Promise<void>;
  onCreateCustomPlan: (payload: CreateStudyPlanPayload) => Promise<void>;
  onToggleTask: (taskId: string, completed: boolean) => Promise<void>;
}

const ALLOCATION_COLORS = [
  { bar: 'bg-blue-600', dot: 'bg-blue-600', soft: 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300' },
  { bar: 'bg-indigo-500', dot: 'bg-indigo-500', soft: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300' },
  { bar: 'bg-cyan-500', dot: 'bg-cyan-500', soft: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-950/40 dark:text-cyan-300' },
  { bar: 'bg-emerald-500', dot: 'bg-emerald-500', soft: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' },
  { bar: 'bg-amber-500', dot: 'bg-amber-500', soft: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300' },
];

const DAY_TYPE_META: Record<string, { label: string; badge: string }> = {
  theory: {
    label: 'Lý thuyết & Nền tảng',
    badge: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60',
  },
  practice: {
    label: 'Luyện chuyên đề',
    badge: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800/60',
  },
  exam: {
    label: 'Thi thử áp lực',
    badge: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
  },
  review: {
    label: 'Tổng ôn & Sửa lỗi',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
  },
};

const TASK_CATEGORY_LABEL: Record<string, string> = {
  theory: 'Lý thuyết',
  practice: 'Luyện tập',
  exam: 'Thi thử',
  vocab: 'Từ vựng',
  review: 'Ôn lỗi sai',
};

function getNormalizedDayTasks(day: StudyPlanDay): StudyPlanTaskItem[] {
  if (Array.isArray(day.taskItems) && day.taskItems.length > 0) {
    return day.taskItems;
  }
  return (day.tasks || []).map((title, idx) => ({
    id: `d${day.day}-t${idx + 1}`,
    title,
    minutes: Math.max(15, Math.round((day.estimatedMinutes || 60) / Math.max(day.tasks?.length || 1, 1))),
    category: day.type || 'practice',
    actionHref: day.targetExam ? `/exam/${day.targetExam.id}` : '/exam-room',
    actionLabel: day.targetExam ? 'Làm đề ngay' : 'Bắt đầu học',
  }));
}

function formatDateShort(dateStr?: string) {
  if (!dateStr) return '';
  const parts = String(dateStr).split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}`;
}

export default function AIRoadmapWorkspace({
  subjectCode,
  subjectLabel,
  milestones,
  stats,
  studyPlan,
  topicData,
  recommendations,
  loading,
  generating,
  errorMessage,
  onRefreshPlan,
  onCreateCustomPlan,
  onToggleTask,
}: AIRoadmapWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<'roadmap' | 'actions' | 'analytics'>('roadmap');
  const [visitedTabs, setVisitedTabs] = useState<Set<'roadmap' | 'actions' | 'analytics'>>(() => new Set(['roadmap']));
  const [selectedDayNum, setSelectedDayNum] = useState<number>(1);
  const [builderOpen, setBuilderOpen] = useState(false);

  const handleSelectTab = (tabId: 'roadmap' | 'actions' | 'analytics') => {
    setActiveTab(tabId);
    setVisitedTabs((prev) => {
      if (prev.has(tabId)) return prev;
      const next = new Set(prev);
      next.add(tabId);
      return next;
    });
  };

  const days = studyPlan?.days || [];
  const completedSet = useMemo(
    () => new Set(studyPlan?.completedTaskIds || []),
    [studyPlan?.completedTaskIds],
  );

  // Auto-select today's day when plan loads
  useEffect(() => {
    if (!days.length) return;
    const today = days.find((d) => d.isToday) || days[0];
    setSelectedDayNum(today.day);
  }, [studyPlan?.id, studyPlan?.generatedAt, days.length]);

  const activeDay = useMemo(
    () => days.find((d) => d.day === selectedDayNum) || days[0] || null,
    [days, selectedDayNum],
  );

  const activeDayTasks = useMemo(
    () => (activeDay ? getNormalizedDayTasks(activeDay) : []),
    [activeDay],
  );

  const totalWeekTasks = useMemo(
    () => days.reduce((sum, day) => sum + getNormalizedDayTasks(day).length, 0),
    [days],
  );

  const completedWeekTasks = useMemo(
    () =>
      days.reduce(
        (sum, day) =>
          sum + getNormalizedDayTasks(day).filter((task) => completedSet.has(task.id)).length,
        0,
      ),
    [days, completedSet],
  );

  const weekCompletionPct = totalWeekTasks > 0 ? Math.round((completedWeekTasks / totalWeekTasks) * 100) : 0;
  const diagnostic = studyPlan?.diagnostic;
  const allocation = studyPlan?.weeklyAllocation || [];
  const phases = studyPlan?.phases || [];
  const examStrategy = studyPlan?.examStrategy;
  const weakTopics = topicData?.weaknesses?.slice(0, 5) || [];
  const nextExamHref = recommendations[0]?.examId ? `/exam/${recommendations[0].examId}` : '/exam-room';

  const handleBuilderSubmit = async (payload: CreateStudyPlanPayload) => {
    setBuilderOpen(false);
    await onCreateCustomPlan(payload);
  };

  return (
    <div className="space-y-6">
      {/* ── 1. Executive AI Roadmap Header ── */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-200/90 bg-white p-6 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-blue-500/10 blur-3xl dark:bg-blue-500/15"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-cyan-400/10 blur-3xl dark:bg-cyan-500/10"
        />

        <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-blue-300">
                <FiZap size={12} />
                {studyPlan?.aiPowered ? 'Moly AI Coach' : 'Lộ trình CSCA cá nhân hóa'}
              </span>
              {studyPlan?.profile && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  <FiClock size={12} />
                  {studyPlan.profile.weeks} tuần · {studyPlan.profile.dailyMinutes} phút/ngày
                </span>
              )}
              {studyPlan?.startsAt && studyPlan?.endsAt && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-bold text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                  <FiCalendar size={12} />
                  {formatDateShort(studyPlan.startsAt)} – {formatDateShort(studyPlan.endsAt)}
                </span>
              )}
            </div>

            <h1 className="text-2xl font-black tracking-tight text-slate-900 sm:text-3xl lg:text-4xl dark:text-white">
              {studyPlan?.planTitle || `Lộ trình chinh phục CSCA${subjectLabel ? ` · ${subjectLabel}` : ''}`}
            </h1>
            <p className="mt-2.5 max-w-4xl text-sm font-medium leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
              {studyPlan?.tagline ||
                'Hệ thống tự động phân tích điểm mạnh, lỗ hổng kiến thức và lịch sử làm đề để lập kế hoạch ôn tập chuẩn xác từng ngày.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setBuilderOpen(true)}
              disabled={generating}
              className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 px-5 py-3 text-sm font-black text-white shadow-lg shadow-blue-600/25 transition hover:-translate-y-0.5 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-60"
            >
              <FiSliders size={16} />
              Tùy chỉnh mục tiêu AI
            </button>
            <button
              type="button"
              onClick={onRefreshPlan}
              disabled={loading || generating}
              className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <FiRefreshCw size={15} className={generating ? 'animate-spin' : ''} />
              {generating ? 'Đang tạo mới…' : 'Tạo lại bằng AI'}
            </button>
          </div>
        </div>

        {/* Live AI Generating Banner (non-blocking — user can already interact below) */}
        {generating && (
          <div className="relative z-10 mt-5 flex items-center gap-3 rounded-2xl border border-blue-200 bg-blue-50/90 px-4 py-3.5 text-sm font-bold text-blue-800 dark:border-blue-800/60 dark:bg-blue-950/50 dark:text-blue-200">
            <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-blue-300 border-t-blue-600" />
            <span>Moly AI đang phân tích sâu dữ liệu học của bạn ở nền để nâng cấp lộ trình — bạn vẫn có thể xem và bắt đầu học ngay bên dưới nhé!</span>
          </div>
        )}

        {errorMessage && (
          <div className="relative z-10 mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
            {errorMessage}
          </div>
        )}

        {/* 4 Key Metrics */}
        <div className="relative z-10 mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
              <span>Độ sẵn sàng mục tiêu</span>
              <FiTarget className="text-blue-600 dark:text-blue-400" size={15} />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900 dark:text-white">
                {diagnostic?.currentReadiness ?? 50}%
              </span>
              <span className="text-xs font-bold text-blue-600 dark:text-blue-400">
                Mục tiêu {diagnostic?.targetScore ?? 85}/100
              </span>
            </div>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 transition-all duration-500"
                style={{ width: `${Math.min(100, Math.max(8, diagnostic?.currentReadiness ?? 50))}%` }}
              />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
              <span>Tiến độ lịch tuần này</span>
              <FiCheckCircle className="text-emerald-600 dark:text-emerald-400" size={15} />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900 dark:text-white">
                {completedWeekTasks}/{totalWeekTasks}
              </span>
              <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                {weekCompletionPct}% hoàn thành
              </span>
            </div>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all duration-500"
                style={{ width: `${weekCompletionPct}%` }}
              />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
              <span>Lịch sử luyện đề</span>
              <FiAward className="text-indigo-600 dark:text-indigo-400" size={15} />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900 dark:text-white">{stats?.attempts || 0} đề</span>
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                TB {stats?.avgScore ? `${stats.avgScore}` : '--'} điểm
              </span>
            </div>
            <p className="mt-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              {stats?.weeklyChange
                ? `7 ngày gần nhất: ${stats.weeklyChange > 0 ? '+' : ''}${stats.weeklyChange} điểm`
                : 'Hoàn thành đề để cập nhật xu hướng'}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
              <span>Tiềm năng tăng điểm</span>
              <FiTrendingUp className="text-amber-500" size={15} />
            </div>
            <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white">
              {diagnostic?.estimatedGain || '+12 đến +18 điểm'}
            </div>
            <p className="mt-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              Nếu bám sát tối thiểu 80% lịch mỗi tuần
            </p>
          </div>
        </div>

        {/* Clean Section Switcher Tabs */}
        <div className="relative z-10 mt-6 flex flex-wrap gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          {[
            { id: 'roadmap', label: 'Lộ trình & Lịch 7 ngày', icon: FiCompass },
            { id: 'actions', label: 'Hành động ôn tập ngay', icon: FiZap },
            { id: 'analytics', label: 'Phân tích AI chuyên sâu', icon: FiLayers },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id as typeof activeTab)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-black transition ${
                  active
                    ? 'bg-slate-900 text-white shadow-sm dark:bg-blue-600 dark:text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                <Icon size={14} />
                {tab.label}
              </button>
            );
          })}
        </div>
      </section>

      {visitedTabs.has('actions') && (
        <div className={activeTab === 'actions' ? '' : 'hidden'}>
          <LearningActionsPanel subjectCode={subjectCode} />
        </div>
      )}

      {visitedTabs.has('analytics') && (
        <div className={activeTab === 'analytics' ? '' : 'hidden'}>
          <AIInsights subjectCode={subjectCode} />
        </div>
      )}

      <div className={activeTab === 'roadmap' ? 'space-y-6' : 'hidden'}>
          {/* ── 2. AI Diagnostic & Weekly Time Allocation ── */}
          {(diagnostic || allocation.length > 0) && (
            <section className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
              {diagnostic && (
                <div className="rounded-3xl border border-slate-200/90 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-3 flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400">
                      <FiCompass size={18} />
                    </div>
                    <div>
                      <h2 className="text-base font-black text-slate-900 dark:text-white">Chẩn đoán năng lực từ Moly AI</h2>
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Tổng hợp từ dữ liệu làm bài và mục tiêu bạn đã chọn</p>
                    </div>
                  </div>
                  <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {diagnostic.summary}
                  </p>

                  <div className="mt-5 grid gap-3 sm:grid-cols-2">
                    <div className="rounded-2xl border border-rose-100 bg-rose-50/50 p-4 dark:border-rose-900/40 dark:bg-rose-950/20">
                      <h3 className="mb-2 flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-rose-700 dark:text-rose-300">
                        <FiAlertTriangle size={13} /> Ưu tiên vá lỗ hổng
                      </h3>
                      <ul className="space-y-1.5">
                        {(diagnostic.keyGaps || []).map((gap, idx) => (
                          <li key={idx} className="flex items-start gap-2 text-xs font-semibold leading-relaxed text-slate-700 dark:text-slate-300">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
                            <span>{gap}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4 dark:border-emerald-900/40 dark:bg-emerald-950/20">
                      <h3 className="mb-2 flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                        <FiStar size={13} /> Điểm mạnh cần phát huy
                      </h3>
                      <ul className="space-y-1.5">
                        {(diagnostic.strengthsToLeverage || []).map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2 text-xs font-semibold leading-relaxed text-slate-700 dark:text-slate-300">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {allocation.length > 0 && (
                <div className="rounded-3xl border border-slate-200/90 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-4 flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-black text-slate-900 dark:text-white">Phân bổ quỹ thời gian / tuần</h2>
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Ưu tiên thêm thời lượng cho môn đang yếu</p>
                    </div>
                    <span className="rounded-xl bg-slate-100 px-2.5 py-1 text-xs font-black text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {allocation.reduce((sum, a) => sum + (a.minutesPerWeek || 0), 0)} phút
                    </span>
                  </div>

                  {/* Stacked Horizontal Allocation Bar */}
                  <div className="mb-5 flex h-3.5 w-full overflow-hidden rounded-full bg-slate-100 p-0.5 dark:bg-slate-800">
                    {allocation.map((item, idx) => {
                      const tone = ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length];
                      return (
                        <div
                          key={item.subjectCode}
                          style={{ width: `${item.percent}%` }}
                          title={`${item.subjectName}: ${item.percent}%`}
                          className={`h-full first:rounded-l-full last:rounded-r-full ${tone.bar}`}
                        />
                      );
                    })}
                  </div>

                  <div className="space-y-2.5">
                    {allocation.map((item, idx) => {
                      const tone = ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length];
                      return (
                        <div
                          key={item.subjectCode}
                          className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${tone.dot}`} />
                              <span className="truncate text-sm font-black text-slate-900 dark:text-white">
                                {item.subjectName}
                              </span>
                            </div>
                            <span className={`shrink-0 rounded-lg px-2 py-0.5 text-xs font-black ${tone.soft}`}>
                              {item.percent}% · {item.minutesPerWeek}p
                            </span>
                          </div>
                          <p className="mt-1 pl-4 text-xs font-medium text-slate-500 dark:text-slate-400">
                            {item.focus}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* ── 3. Interactive 7-Day Actionable Mission Planner ── */}
          {days.length > 0 && (
            <section className="rounded-3xl border border-slate-200/90 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-black text-slate-900 dark:text-white">
                    <FiCalendar className="text-blue-600 dark:text-blue-400" />
                    Lịch học thực chiến 7 ngày tới
                  </h2>
                  <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                    Chọn từng ngày để xem nhiệm vụ chi tiết và tick hoàn thành — tiến độ tự động lưu vào tài khoản
                  </p>
                </div>
                <span className="inline-flex w-fit items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-black text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <FiCheckCircle size={14} />
                  Đã xong {completedWeekTasks}/{totalWeekTasks} nhiệm vụ
                </span>
              </div>

              {/* 7-Day Selector Strip */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                {days.map((day) => {
                  const dayTasks = getNormalizedDayTasks(day);
                  const doneCount = dayTasks.filter((t) => completedSet.has(t.id)).length;
                  const allDone = dayTasks.length > 0 && doneCount === dayTasks.length;
                  const selected = activeDay?.day === day.day;

                  return (
                    <button
                      key={day.day}
                      type="button"
                      onClick={() => setSelectedDayNum(day.day)}
                      className={`group flex flex-col justify-between rounded-2xl border p-3 text-left transition ${
                        selected
                          ? 'border-blue-600 bg-blue-600 text-white shadow-lg shadow-blue-600/20'
                          : day.isToday
                            ? 'border-blue-300 bg-blue-50/70 text-slate-900 hover:border-blue-400 dark:border-blue-800 dark:bg-blue-950/30 dark:text-white'
                            : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:border-blue-300 hover:bg-white dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className={`text-[11px] font-black uppercase ${selected ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'}`}>
                          Ngày {day.day}
                        </span>
                        {day.isToday ? (
                          <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-black uppercase ${selected ? 'bg-white text-blue-700' : 'bg-blue-600 text-white'}`}>
                            Hôm nay
                          </span>
                        ) : allDone ? (
                          <FiCheckCircle size={13} className={selected ? 'text-emerald-200' : 'text-emerald-500'} />
                        ) : (
                          <span className={`text-[10px] font-bold ${selected ? 'text-blue-100' : 'text-slate-400'}`}>
                            {formatDateShort(day.date)}
                          </span>
                        )}
                      </div>

                      <p className="mt-2 line-clamp-2 text-xs font-extrabold leading-snug">
                        {day.subjectName || day.title}
                      </p>

                      <div className={`mt-2.5 flex items-center justify-between text-[11px] font-bold ${selected ? 'text-blue-100' : 'text-slate-400'}`}>
                        <span>{day.estimatedMinutes}p</span>
                        <span>{doneCount}/{dayTasks.length}</span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Active Day Mission Board — Horizontal split on wide screens */}
              {activeDay && (
                <div className="mt-5 grid gap-5 rounded-3xl border border-slate-200/80 bg-slate-50/60 p-5 sm:p-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)] dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-black ${DAY_TYPE_META[activeDay.type]?.badge || DAY_TYPE_META.practice.badge}`}>
                          {DAY_TYPE_META[activeDay.type]?.label || 'Luyện tập'}
                        </span>
                        {activeDay.subjectName && (
                          <span className="rounded-full bg-slate-200/70 px-2.5 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                            {activeDay.subjectName}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 dark:text-slate-400">
                          <FiClock size={12} /> {activeDay.estimatedMinutes} phút · {formatDateShort(activeDay.date)}
                        </span>
                      </div>

                      <h3 className="mt-2.5 text-lg font-black text-slate-900 sm:text-xl dark:text-white">
                        Ngày {activeDay.day}: {activeDay.title}
                      </h3>
                      <p className="mt-1.5 text-sm font-medium leading-relaxed text-slate-600 dark:text-slate-300">
                        {activeDay.description}
                      </p>

                      {/* Focus Topic Chips */}
                      {activeDay.focusTopics?.length > 0 && (
                        <div className="mt-3.5 flex flex-wrap gap-1.5">
                          {activeDay.focusTopics.map((topic) => (
                            <span
                              key={topic}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                            >
                              #{topic}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-3">
                      {activeDay.targetExam && (
                        <Link
                          href={`/exam/${activeDay.targetExam.id}`}
                          className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 px-4 py-3 text-xs font-black text-white shadow-md shadow-blue-600/20 transition hover:bg-blue-700"
                        >
                          <FiPlayCircle size={15} />
                          Làm đề: {activeDay.targetExam.title}
                        </Link>
                      )}

                      {/* Pro Tip Box */}
                      {activeDay.proTip && (
                        <div className="flex items-start gap-3 rounded-2xl border border-amber-200/80 bg-amber-50/70 px-4 py-3 text-xs font-semibold leading-relaxed text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                          <FiZap className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" size={15} />
                          <div>
                            <span className="font-black">Mẹo thực chiến từ Moly: </span>
                            {activeDay.proTip}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Checkable Tasks List */}
                  <div className="space-y-2.5">
                    {activeDayTasks.map((task) => {
                      const done = completedSet.has(task.id);
                      return (
                        <div
                          key={task.id}
                          className={`flex flex-col gap-3 rounded-2xl border p-4 transition sm:flex-row sm:items-center sm:justify-between ${
                            done
                              ? 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-900/50 dark:bg-emerald-950/20'
                              : 'border-slate-200 bg-white hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-start gap-3.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => onToggleTask(task.id, !done)}
                              aria-label={done ? 'Bỏ đánh dấu hoàn thành' : 'Đánh dấu hoàn thành'}
                              className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border-2 transition ${
                                done
                                  ? 'border-emerald-500 bg-emerald-500 text-white'
                                  : 'border-slate-300 bg-white text-transparent hover:border-blue-500 dark:border-slate-600 dark:bg-slate-950'
                              }`}
                            >
                              <FiCheck size={14} strokeWidth={3} />
                            </button>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`text-sm font-black ${
                                    done
                                      ? 'text-slate-400 line-through dark:text-slate-500'
                                      : 'text-slate-900 dark:text-white'
                                  }`}
                                >
                                  {task.title}
                                </span>
                                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                  {TASK_CATEGORY_LABEL[task.category] || 'Học tập'} · {task.minutes}p
                                </span>
                              </div>
                              {task.detail && (
                                <p className="mt-1 text-xs font-medium leading-relaxed text-slate-500 dark:text-slate-400">
                                  {task.detail}
                                </p>
                              )}
                            </div>
                          </div>

                          <Link
                            href={task.actionHref || '/exam-room'}
                            className="inline-flex shrink-0 items-center justify-center gap-1.5 self-end rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:border-blue-500 hover:bg-blue-50 hover:text-blue-700 sm:self-center dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500 dark:hover:bg-blue-950/40 dark:hover:text-blue-300"
                          >
                            <span>{task.actionLabel || 'Bắt đầu'}</span>
                            <FiArrowRight size={13} />
                          </Link>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* ── 4. Multi-Phase Roadmap Timeline ── */}
          {phases.length > 0 && (
            <section className="rounded-3xl border border-slate-200/90 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-5">
                <h2 className="flex items-center gap-2 text-lg font-black text-slate-900 dark:text-white">
                  <FiFlag className="text-blue-600 dark:text-blue-400" />
                  Các chặng bứt phá ({studyPlan?.profile?.weeks || 4} tuần)
                </h2>
                <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                  Mỗi giai đoạn có mục tiêu đầu ra rõ ràng để bạn đo lường tiến bộ thực tế
                </p>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                {phases.map((phase, idx) => (
                  <div
                    key={phase.phase}
                    className={`flex flex-col justify-between rounded-2xl border p-5 transition ${
                      idx === 0
                        ? 'border-blue-200 bg-gradient-to-b from-blue-50/70 to-white dark:border-blue-900/60 dark:from-blue-950/30 dark:to-slate-900'
                        : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/50'
                    }`}
                  >
                    <div>
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <span className={`rounded-xl px-2.5 py-1 text-[11px] font-black uppercase ${idx === 0 ? 'bg-blue-600 text-white' : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>
                          Chặng {phase.phase}
                        </span>
                        <span className="text-xs font-bold text-slate-500 dark:text-slate-400">{phase.weekRange}</span>
                      </div>
                      <h3 className="text-base font-black text-slate-900 dark:text-white">{phase.title}</h3>
                      <p className="mt-1.5 text-xs font-medium leading-relaxed text-slate-600 dark:text-slate-300">
                        {phase.objective}
                      </p>

                      {phase.kpis?.length > 0 && (
                        <ul className="mt-4 space-y-1.5 border-t border-slate-200/70 pt-3 dark:border-slate-800">
                          {phase.kpis.map((kpi, kIdx) => (
                            <li key={kIdx} className="flex items-start gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                              <FiCheckCircle className="mt-0.5 shrink-0 text-emerald-500" size={13} />
                              <span>{kpi}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {phase.keyTopics?.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {phase.keyTopics.map((topic) => (
                            <span
                              key={topic}
                              className="rounded-md bg-white px-2 py-0.5 text-[10px] font-bold text-slate-500 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-400 dark:ring-slate-800"
                            >
                              {topic}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {phase.recommendedAction && (
                      <Link
                        href={phase.recommendedAction.href || '/exam-room'}
                        className="mt-5 inline-flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-black text-slate-800 transition hover:border-blue-500 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-500 dark:hover:text-blue-400"
                      >
                        <span>{phase.recommendedAction.label}</span>
                        <FiArrowRight size={14} />
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* ── 5. Exam Strategy + Weak Topics & Recommended Exams ── */}
          <section className="grid gap-6 lg:grid-cols-2">
            {/* Exam Strategy */}
            {examStrategy && (
              <div className="rounded-3xl border border-slate-200/90 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <h2 className="mb-4 flex items-center gap-2 text-base font-black text-slate-900 dark:text-white">
                  <FiShield className="text-blue-600 dark:text-blue-400" />
                  Chiến thuật phòng thi CSCA
                </h2>

                <div className="space-y-4">
                  <div className="rounded-2xl border border-blue-100 bg-blue-50/50 p-4 dark:border-blue-900/40 dark:bg-blue-950/20">
                    <div className="text-xs font-black uppercase tracking-wider text-blue-700 dark:text-blue-300">
                      Phân bổ thời gian làm bài
                    </div>
                    <p className="mt-1.5 text-xs font-medium leading-relaxed text-slate-700 dark:text-slate-300">
                      {examStrategy.timeSplit}
                    </p>
                  </div>

                  <div>
                    <div className="mb-2 text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Bẫy cần tuyệt đối tránh
                    </div>
                    <ul className="space-y-2">
                      {(examStrategy.avoidMistakes || []).map((mistake, idx) => (
                        <li key={idx} className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 text-xs font-semibold text-slate-700 dark:bg-slate-950/60 dark:text-slate-300">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-rose-100 text-[10px] font-black text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                            {idx + 1}
                          </span>
                          <span>{mistake}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4 dark:border-emerald-900/40 dark:bg-emerald-950/20">
                    <div className="text-xs font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                      Nguyên tắc ôn lặp khóa kiến thức
                    </div>
                    <p className="mt-1.5 text-xs font-medium leading-relaxed text-slate-700 dark:text-slate-300">
                      {examStrategy.reviewRule}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Weak Topics & Recommended Exams */}
            <div className="space-y-6">
              <div className="rounded-3xl border border-slate-200/90 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-base font-black text-slate-900 dark:text-white">
                    <FiBookOpen className="text-indigo-600 dark:text-indigo-400" />
                    Đề thi gợi ý tiếp theo
                  </h2>
                  <Link href="/exam-room" className="text-xs font-bold text-blue-600 hover:underline dark:text-blue-400">
                    Xem tất cả →
                  </Link>
                </div>
                {recommendations.length > 0 ? (
                  <div className="space-y-2.5">
                    {recommendations.map((exam) => (
                      <Link
                        key={exam.examId}
                        href={`/exam/${exam.examId}`}
                        className="group flex items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5 transition hover:border-blue-300 hover:bg-blue-50/40 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-blue-800"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-black text-slate-900 group-hover:text-blue-600 dark:text-white dark:group-hover:text-blue-400">
                            {exam.examTitle}
                          </div>
                          <p className="mt-0.5 truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                            {exam.reason?.text || `${exam.subjectName} · ${exam.totalQuestions} câu`}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-xl bg-white px-3 py-1.5 text-xs font-black text-blue-600 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:text-blue-400 dark:ring-slate-700">
                          {exam.totalQuestions} câu
                        </span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-dashed border-slate-200 p-5 text-center dark:border-slate-800">
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Làm thêm 1 đề thi thử để Moly AI gợi ý đúng bộ đề tiếp theo cho bạn.
                    </p>
                    <Link
                      href="/exam-room"
                      className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-black text-white hover:bg-blue-700"
                    >
                      Vào phòng thi ngay <FiArrowRight size={13} />
                    </Link>
                  </div>
                )}
              </div>

              {weakTopics.length > 0 && (
                <div className="rounded-3xl border border-slate-200/90 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <h2 className="mb-3 flex items-center gap-2 text-base font-black text-slate-900 dark:text-white">
                    <FiAlertTriangle className="text-amber-500" />
                    Chủ đề cần cải thiện (Dữ liệu thật)
                  </h2>
                  <div className="space-y-2.5">
                    {weakTopics.map((topic) => (
                      <div
                        key={topic.topicId}
                        className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-black text-slate-900 dark:text-white">{topic.topicName}</span>
                          <span className="rounded-lg bg-rose-100 px-2 py-0.5 text-[11px] font-black text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                            Sai {Math.round(topic.errorRate)}%
                          </span>
                        </div>
                        {topic.advice && (
                          <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">{topic.advice}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* ── 6. Milestone Journey (with real working links) ── */}
          {milestones.length > 0 && (
            <section className="rounded-3xl border border-slate-200/90 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-5 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-black text-slate-900 dark:text-white">Cột mốc hành trình CSCA</h2>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Mở khóa từng chặng khi bạn hoàn thành số đề và điểm trung bình yêu cầu
                  </p>
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                {milestones.map((ms, idx) => {
                  const isComplete = ms.status === 'completed';
                  const isCurrent = ms.status === 'current';
                  return (
                    <div
                      key={ms.id}
                      className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
                        isCurrent
                          ? 'border-blue-300 bg-blue-50/60 dark:border-blue-800 dark:bg-blue-950/30'
                          : isComplete
                            ? 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/40 dark:bg-emerald-950/20'
                            : 'border-slate-200 bg-slate-50/60 opacity-75 dark:border-slate-800 dark:bg-slate-950/40'
                      }`}
                    >
                      <div>
                        <div className="mb-2.5 flex items-center justify-between">
                          <span className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Mốc {idx + 1}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black ${
                              isComplete
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : isCurrent
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {isComplete ? <FiCheck size={10} /> : isCurrent ? <FiZap size={10} /> : <FiLock size={10} />}
                            {isComplete ? 'Đã đạt' : isCurrent ? 'Đang chinh phục' : 'Chưa mở'}
                          </span>
                        </div>
                        <h3 className="text-sm font-black text-slate-900 dark:text-white">{ms.title}</h3>
                        <p className="mt-1 text-xs font-medium leading-relaxed text-slate-500 dark:text-slate-400">
                          {ms.description}
                        </p>
                      </div>

                      {isCurrent && (
                        <Link
                          href={nextExamHref}
                          className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-black text-white shadow-sm transition hover:bg-blue-700"
                        >
                          Tiếp tục chinh phục <FiArrowRight size={13} />
                        </Link>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>

      <RoadmapBuilderModal
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        onSubmit={handleBuilderSubmit}
        generating={generating}
        scopedSubjectCode={subjectCode}
        scopedSubjectLabel={subjectLabel}
        initialProfile={studyPlan?.profile}
      />
    </div>
  );
}
