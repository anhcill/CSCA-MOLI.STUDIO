'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { FiArrowRight, FiCheckCircle, FiCompass, FiLayers, FiLock, FiSliders, FiZap } from 'react-icons/fi';
import Header from '@/components/layout/Header';
import SubjectStudyShell from '@/components/layout/SubjectStudyShell';
import AIRoadmapWorkspace from '@/components/roadmap/AIRoadmapWorkspace';
import {
  createCustomStudyPlan,
  getRecommendations,
  getStudyPlan,
  getTopicAnalysis,
  toggleStudyPlanTask,
  type CreateStudyPlanPayload,
  type ExamRecommendation,
  type StudyPlanData,
  type TopicAnalysisData,
} from '@/lib/api/insights';
import { useAuthStore } from '@/lib/store/authStore';
import { getExamSubjectCode, getSubjectMeta, normalizeContentSubject } from '@/lib/utils/subjectScope';
import axiosInstance from '@/lib/utils/axios';
import { useLanguage } from '@/context/LanguageContext';

export default function LoTrinhPage() {
  const { isAuthenticated, user } = useAuthStore();
  const { t } = useLanguage();
  const searchParams = useSearchParams();
  const subjectParam = searchParams.get('subject');
  const normalizedSubject = normalizeContentSubject(subjectParam);
  const subjectMeta = getSubjectMeta(normalizedSubject);
  const subjectCode = normalizedSubject ? getExamSubjectCode(normalizedSubject) : undefined;
  const cacheKey = user?.id ? `moli:roadmap:v2:${user.id}:${subjectCode || 'all'}` : null;

  const [mounted, setMounted] = useState(false);
  const [roadmapMilestones, setRoadmapMilestones] = useState<any[]>([]);
  const [roadmapStats, setRoadmapStats] = useState<any>(null);
  const [studyPlan, setStudyPlan] = useState<StudyPlanData | null>(null);
  const [topicData, setTopicData] = useState<TopicAnalysisData | null>(null);
  const [recommendations, setRecommendations] = useState<ExamRecommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const activeRunIdRef = useRef(0);

  const persistLocalPlan = (plan: StudyPlanData | null) => {
    if (!cacheKey || !plan) return;
    try {
      localStorage.setItem(cacheKey, JSON.stringify(plan));
    } catch {}
  };

  useEffect(() => {
    setMounted(true);
    if (isAuthenticated) {
      // Paint immediately from warm local cache if available (0ms repeat load)
      let hasWarmCache = false;
      if (cacheKey) {
        try {
          const cachedRaw = localStorage.getItem(cacheKey);
          if (cachedRaw) {
            const parsed = JSON.parse(cachedRaw) as StudyPlanData;
            if (parsed?.days?.length) {
              setStudyPlan(parsed);
              setLoading(false);
              hasWarmCache = true;
            }
          }
        } catch {}
      }
      void loadRoadmapData(false, hasWarmCache);
    } else {
      setLoading(false);
    }
  }, [isAuthenticated, subjectCode, cacheKey]);

  const upgradeWithAIInBackground = async (runId: number) => {
    try {
      setGenerating(true);
      const aiPlan = await getStudyPlan(subjectCode, true, false);
      if (activeRunIdRef.current !== runId) return;
      setStudyPlan(aiPlan);
      persistLocalPlan(aiPlan);
    } catch {
      // Keep the already-rendered instant DB roadmap quietly without disrupting the user
    } finally {
      if (activeRunIdRef.current === runId) {
        setGenerating(false);
      }
    }
  };

  const loadRoadmapData = async (forcePlan = false, hasWarmCache = false) => {
    const runId = ++activeRunIdRef.current;
    try {
      setErrorMessage(null);
      if (forcePlan) {
        setGenerating(true);
      } else if (!hasWarmCache) {
        setLoading(true);
      }

      // Fast-path: fetch DB analytics + instant/cached plan (<200ms) so UI renders right away!
      const [roadmapRes, planRes, topicsRes, recRes] = await Promise.allSettled([
        axiosInstance.get('/users/roadmap', { params: subjectCode ? { subject: subjectCode } : undefined }),
        getStudyPlan(subjectCode, forcePlan, !forcePlan),
        getTopicAnalysis(subjectCode),
        getRecommendations(subjectCode),
      ]);

      if (activeRunIdRef.current !== runId) return;

      if (roadmapRes.status === 'fulfilled' && roadmapRes.value.data?.success) {
        setRoadmapMilestones(roadmapRes.value.data.data.milestones || []);
        setRoadmapStats(roadmapRes.value.data.data.stats || null);
      }
      if (topicsRes.status === 'fulfilled') setTopicData(topicsRes.value);
      if (recRes.status === 'fulfilled') {
        setRecommendations((recRes.value.recommendations || []).slice(0, 4));
      }

      if (planRes.status === 'fulfilled') {
        const loadedPlan = planRes.value;
        setStudyPlan(loadedPlan);
        persistLocalPlan(loadedPlan);
        setLoading(false);
        if (forcePlan) {
          setGenerating(false);
        } else if (loadedPlan?.needsAiUpgrade) {
          // Non-blocking background AI analysis after the instant roadmap is already on screen
          void upgradeWithAIInBackground(runId);
        }
      } else {
        if (forcePlan) {
          setErrorMessage('Chưa tạo mới được lộ trình AI lúc này, bạn thử lại sau vài giây nhé.');
          setGenerating(false);
        }
        setLoading(false);
      }
    } catch {
      if (activeRunIdRef.current === runId) {
        setLoading(false);
        setGenerating(false);
      }
    }
  };

  const handleCreateCustomPlan = async (payload: CreateStudyPlanPayload) => {
    const runId = ++activeRunIdRef.current;
    try {
      setGenerating(true);
      setErrorMessage(null);
      const nextPlan = await createCustomStudyPlan({
        ...payload,
        subject: subjectCode || payload.subject,
      });
      if (activeRunIdRef.current !== runId) return;
      setStudyPlan(nextPlan);
      persistLocalPlan(nextPlan);
    } catch (err: any) {
      if (activeRunIdRef.current === runId) {
        setErrorMessage(err?.response?.data?.message || 'Không thể tạo lộ trình AI lúc này, vui lòng thử lại.');
      }
    } finally {
      if (activeRunIdRef.current === runId) {
        setGenerating(false);
      }
    }
  };

  const handleToggleTask = async (taskId: string, completed: boolean) => {
    const previous = studyPlan?.completedTaskIds || [];
    const nextSet = new Set(previous);
    if (completed) nextSet.add(taskId);
    else nextSet.delete(taskId);
    const optimisticIds = Array.from(nextSet);

    // Optimistic update for instant feel
    setStudyPlan((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, completedTaskIds: optimisticIds };
      persistLocalPlan(updated);
      return updated;
    });

    try {
      const res = await toggleStudyPlanTask({
        subject: subjectCode,
        taskId,
        completed,
      });
      if (res?.id && Array.isArray(res?.completedTaskIds)) {
        setStudyPlan((prev) => {
          if (!prev) return prev;
          const synced = { ...prev, completedTaskIds: res.completedTaskIds };
          persistLocalPlan(synced);
          return synced;
        });
      }
    } catch {
      // Revert if network failed
      setStudyPlan((prev) => {
        if (!prev) return prev;
        const reverted = { ...prev, completedTaskIds: previous };
        persistLocalPlan(reverted);
        return reverted;
      });
    }
  };

  const skeletonBlock = (
    <div className="space-y-6 animate-pulse">
      <div className="h-64 rounded-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="h-64 rounded-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
        <div className="h-64 rounded-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
      </div>
      <div className="h-80 rounded-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
    </div>
  );

  const guestView = (
    <section className="relative w-full overflow-hidden rounded-3xl border border-slate-200/90 bg-white p-6 shadow-sm sm:p-10 lg:p-12 dark:border-slate-800 dark:bg-slate-900">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-blue-500/10 blur-3xl dark:bg-blue-500/15"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 left-1/4 h-72 w-72 rounded-full bg-cyan-400/10 blur-3xl dark:bg-cyan-500/10"
      />

      <div className="relative z-10 grid items-center gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] xl:gap-12">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3.5 py-1 text-xs font-black uppercase tracking-wider text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-blue-300">
            <FiZap size={13} /> Moly AI Roadmap
          </span>
          <h1 className="mt-4 text-3xl font-black tracking-tight text-slate-900 sm:text-4xl xl:text-5xl dark:text-white">
            Lộ trình ôn thi CSCA cá nhân hóa bằng AI
          </h1>
          <p className="mt-3 max-w-2xl text-sm font-medium leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
            Đăng nhập để Moly AI phân tích kết quả làm bài thật của bạn, chẩn đoán chính xác chủ đề đang mất điểm và lên lịch học chi tiết từng ngày theo đúng mục tiêu học bổng.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link
              href="/login?redirect=/lo-trinh"
              className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 px-7 py-3.5 text-sm font-black text-white shadow-lg shadow-blue-600/25 transition hover:-translate-y-0.5 hover:from-blue-700 hover:to-indigo-700"
            >
              <FiLock size={15} />
              Đăng nhập để mở lộ trình AI
              <FiArrowRight size={15} />
            </Link>
            <Link
              href="/register"
              className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-6 py-3.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <FiLayers size={15} />
              Tạo tài khoản miễn phí
            </Link>
          </div>
        </div>

        {/* Right visual preview card */}
        <div className="rounded-3xl border border-slate-200/80 bg-slate-50/80 p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-950/70">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-black uppercase tracking-wider text-blue-600 dark:text-blue-400">
                Mẫu lộ trình 4 tuần · 90 phút/ngày
              </div>
              <div className="mt-0.5 text-base font-black text-slate-900 dark:text-white">
                Mục tiêu 85+ Khối Tự nhiên CSCA
              </div>
            </div>
            <span className="rounded-xl bg-emerald-100 px-2.5 py-1 text-xs font-black text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              +18 điểm
            </span>
          </div>

          <div className="mt-4 space-y-2.5">
            {[
              { day: 'Ngày 1', tag: 'Toán CSCA', title: 'Vá lỗ hổng Hàm số & Cực trị + 15 câu chuyên đề', mins: '90p' },
              { day: 'Ngày 2', tag: 'Tiếng Trung TN', title: 'Thuật ngữ KHTN & đọc hiểu đề thi mẫu', mins: '90p' },
              { day: 'Ngày 3', tag: 'Thi thử', title: 'Full đề mô phỏng bấm giờ + chữa 100% câu sai', mins: '90p' },
            ].map((row) => (
              <div
                key={row.day}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/70 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11px] font-black text-blue-600 dark:text-blue-400">
                    <span>{row.day}</span>
                    <span className="text-slate-300 dark:text-slate-700">•</span>
                    <span className="text-slate-500 dark:text-slate-400">{row.tag}</span>
                  </div>
                  <div className="mt-0.5 truncate text-xs font-bold text-slate-800 dark:text-slate-200">
                    {row.title}
                  </div>
                </div>
                <span className="shrink-0 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-black text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {row.mins}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Full-width 3-column horizontal highlights */}
      <div className="relative z-10 mt-8 grid gap-4 border-t border-slate-100 pt-8 md:grid-cols-3 dark:border-slate-800">
        {[
          {
            icon: FiSliders,
            title: 'Tùy chỉnh mục tiêu linh hoạt',
            desc: 'Chọn khối Tự nhiên / Xã hội hoặc từng môn riêng, mốc điểm 75–95+, số tuần và quỹ phút học mỗi ngày.',
          },
          {
            icon: FiCompass,
            title: 'Chẩn đoán đúng lỗ hổng thực tế',
            desc: 'Tự động tổng hợp câu sai theo chuyên đề, phân bổ % thời lượng từng môn và gắn thẳng đề thi phù hợp.',
          },
          {
            icon: FiCheckCircle,
            title: 'Checklist 7 ngày lưu tiến độ',
            desc: 'Chia nhỏ từng nhiệm vụ kèm thời lượng và link vào học trực tiếp, đồng bộ trạng thái hoàn thành mọi thiết bị.',
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="flex items-start gap-3.5 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
                <Icon size={17} />
              </div>
              <div>
                <h2 className="text-sm font-black text-slate-900 dark:text-white">{item.title}</h2>
                <p className="mt-1 text-xs font-medium leading-relaxed text-slate-500 dark:text-slate-400">
                  {item.desc}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );

  if (subjectParam) {
    return (
      <SubjectStudyShell
        title={t('roadmap.title')}
        subjectSlug={subjectParam}
        activeSection="lo-trinh"
        searchPlaceholder={t('roadmap.searchPlaceholder')}
      >
        {!mounted || loading ? (
          skeletonBlock
        ) : !isAuthenticated ? (
          guestView
        ) : (
          <AIRoadmapWorkspace
            subjectCode={subjectCode}
            subjectLabel={subjectMeta?.label || subjectParam}
            milestones={roadmapMilestones}
            stats={roadmapStats}
            studyPlan={studyPlan}
            topicData={topicData}
            recommendations={recommendations}
            loading={loading}
            generating={generating}
            errorMessage={errorMessage}
            onRefreshPlan={() => loadRoadmapData(true)}
            onCreateCustomPlan={handleCreateCustomPlan}
            onToggleTask={handleToggleTask}
          />
        )}
      </SubjectStudyShell>
    );
  }

  return (
    <div className="min-h-screen bg-[#f6f9ff] transition-colors dark:bg-slate-950">
      <Header />
      <main className="w-full px-4 py-6 sm:px-6 lg:px-8 2xl:px-10">
        {!mounted || loading ? (
          skeletonBlock
        ) : !isAuthenticated ? (
          guestView
        ) : (
          <AIRoadmapWorkspace
            milestones={roadmapMilestones}
            stats={roadmapStats}
            studyPlan={studyPlan}
            topicData={topicData}
            recommendations={recommendations}
            loading={loading}
            generating={generating}
            errorMessage={errorMessage}
            onRefreshPlan={() => loadRoadmapData(true)}
            onCreateCustomPlan={handleCreateCustomPlan}
            onToggleTask={handleToggleTask}
          />
        )}
      </main>
    </div>
  );
}
