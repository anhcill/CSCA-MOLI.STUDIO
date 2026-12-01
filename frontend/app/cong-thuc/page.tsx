'use client';

import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  FiArrowUp,
  FiBookmark,
  FiBookOpen,
  FiCheck,
  FiChevronLeft,
  FiChevronRight,
  FiCopy,
  FiDownload,
  FiExternalLink,
  FiFileText,
  FiGrid,
  FiLayers,
  FiList,
  FiSearch,
  FiX,
} from 'react-icons/fi';
import RichMathText from '@/components/common/RichMathText';
import SolidGeometryIllustration, { type SolidGeometryIllustrationKind } from '@/components/formulas/SolidGeometryIllustration';
import SubjectStudyShell from '@/components/layout/SubjectStudyShell';
import { useLanguage } from '@/context/LanguageContext';
import type {
  ChineseNaturalCscaFormulaTopic,
  ChineseNaturalFormulaGrade,
  ChineseNaturalFormulaLine,
} from '@/lib/formulas/chineseNaturalCscaFormulas';
import type {
  ChineseSocialCscaFormulaTopic,
  ChineseSocialFormulaGrade,
  ChineseSocialFormulaLine,
} from '@/lib/formulas/chineseSocialCscaFormulas';
import type {
  ChemistryCscaFormulaTopic,
  ChemistryFormulaGrade,
  ChemistryFormulaLine,
} from '@/lib/formulas/chemistryCscaFormulas';
import type {
  MathCscaFormulaTopic,
  MathFormulaGrade,
  MathFormulaLine,
} from '@/lib/formulas/mathCscaFormulas';
import type {
  PhysicsCscaFormulaTopic,
  PhysicsFormulaGrade,
  PhysicsFormulaLine,
} from '@/lib/formulas/physicsCscaFormulas';
import axios from '@/lib/utils/axios';
import {
  SUBJECT_OPTIONS,
  normalizeContentSubject,
  subjectMatches,
} from '@/lib/utils/subjectScope';

interface Material {
  id: number;
  title: string;
  description: string;
  file_url: string;
  file_type?: string;
  subject: string;
  topic: string;
  created_at: string;
  content_html?: string;
  content_text?: string;
  allow_download?: boolean;
}

type FormulaGrade = MathFormulaGrade | PhysicsFormulaGrade | ChemistryFormulaGrade | ChineseNaturalFormulaGrade | ChineseSocialFormulaGrade;
type FormulaLine = MathFormulaLine | PhysicsFormulaLine | ChemistryFormulaLine | ChineseNaturalFormulaLine | ChineseSocialFormulaLine;
type FormulaTopic = MathCscaFormulaTopic | PhysicsCscaFormulaTopic | ChemistryCscaFormulaTopic | ChineseNaturalCscaFormulaTopic | ChineseSocialCscaFormulaTopic;
type GradeFilter = FormulaGrade | 'all';
type ViewMode = 'focus' | 'all';

interface FilteredFormulaTopic {
  topic: FormulaTopic;
  formulas: FormulaLine[];
}

interface FormulaRepositoryData {
  topics: FormulaTopic[];
  areas: string[];
  gradeOptions: FormulaGrade[];
}

const FORMULA_CATEGORY = 'cong-thuc-on-thi';
const DEFAULT_FORMULA_SUBJECT = 'toan';
const FORMULA_SUBJECT_OPTIONS = SUBJECT_OPTIONS.filter(subject => subject.value);
const ALL_GRADE: GradeFilter = 'all';
const ALL_AREA = 'all';
const FORMULA_BOOKMARKS_STORAGE_KEY = 'moly:formula-bookmarks:v1';

const SUBJECT_LABEL_KEYS: Record<string, string> = {
  toan: 'subject.math',
  'vat-ly': 'subject.physics',
  'hoa-hoc': 'subject.chemistry',
  'tieng-trung-xh': 'subject.chineseSoc',
  'tieng-trung-tn': 'subject.chineseSci',
};

function isFormulaSubject(subject: string) {
  return subject === 'toan'
    || subject === 'vat-ly'
    || subject === 'hoa-hoc'
    || subject === 'tieng-trung-tn'
    || subject === 'tieng-trung-xh';
}

async function loadFormulaRepositoryData(subject: string): Promise<FormulaRepositoryData> {
  if (subject === 'vat-ly') {
    const module = await import('@/lib/formulas/physicsCscaFormulas');
    return {
      topics: module.PHYSICS_CSCA_FORMULA_TOPICS,
      areas: module.PHYSICS_FORMULA_AREAS,
      gradeOptions: module.PHYSICS_FORMULA_GRADE_OPTIONS,
    };
  }
  if (subject === 'hoa-hoc') {
    const module = await import('@/lib/formulas/chemistryCscaFormulas');
    return {
      topics: module.CHEMISTRY_CSCA_FORMULA_TOPICS,
      areas: module.CHEMISTRY_FORMULA_AREAS,
      gradeOptions: module.CHEMISTRY_FORMULA_GRADE_OPTIONS,
    };
  }
  if (subject === 'tieng-trung-tn') {
    const module = await import('@/lib/formulas/chineseNaturalCscaFormulas');
    return {
      topics: module.CHINESE_NATURAL_CSCA_FORMULA_TOPICS,
      areas: module.CHINESE_NATURAL_FORMULA_AREAS,
      gradeOptions: module.CHINESE_NATURAL_FORMULA_GRADE_OPTIONS,
    };
  }
  if (subject === 'tieng-trung-xh') {
    const module = await import('@/lib/formulas/chineseSocialCscaFormulas');
    return {
      topics: module.CHINESE_SOCIAL_CSCA_FORMULA_TOPICS,
      areas: module.CHINESE_SOCIAL_FORMULA_AREAS,
      gradeOptions: module.CHINESE_SOCIAL_FORMULA_GRADE_OPTIONS,
    };
  }

  const module = await import('@/lib/formulas/mathCscaFormulas');
  return {
    topics: module.MATH_CSCA_FORMULA_TOPICS,
    areas: module.MATH_FORMULA_AREAS,
    gradeOptions: module.MATH_FORMULA_GRADE_OPTIONS,
  };
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function textToHtml(value?: string) {
  return (value || '')
    .split(/\n{2,}/)
    .map(block => block.trim())
    .filter(Boolean)
    .map(block => `<p>${escapeHtml(block).replace(/\n/g, '<br />')}</p>`)
    .join('');
}

function hasWebContent(material?: Material | null) {
  return Boolean(material?.content_html || material?.content_text);
}

function normalizeSearchText(value?: string | null) {
  return (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd');
}

function getFormulaText(line: FormulaLine) {
  return `${line.label} ${line.value} ${line.note || ''}`;
}

function getTopicMetaText(topic: FormulaTopic) {
  return [
    topic.title,
    topic.grade,
    topic.area,
    topic.chinese,
    topic.summary,
    topic.keywords.join(' '),
    topic.notes?.join(' '),
  ].filter(Boolean).join(' ');
}

function topicMatchesSearch(topic: FormulaTopic, query: string) {
  if (!query) return true;
  const metaMatch = normalizeSearchText(getTopicMetaText(topic)).includes(query);
  const formulaMatch = topic.formulas.some(line => normalizeSearchText(getFormulaText(line)).includes(query));
  return metaMatch || formulaMatch;
}

function getVisibleFormulas(topic: FormulaTopic, query: string) {
  if (!query) return topic.formulas;
  const metaMatch = normalizeSearchText(getTopicMetaText(topic)).includes(query);
  if (metaMatch) return topic.formulas;
  return topic.formulas.filter(line => normalizeSearchText(getFormulaText(line)).includes(query));
}

function getGradeLabel(grade: GradeFilter) {
  if (grade === 'all') return 'Tất cả lớp';
  if (grade === 'Chung') return 'Chung';
  return `Lớp ${grade}`;
}

function getFormulaKey(subject: string, topicId: string, label: string) {
  return `${subject}::${topicId}::${label}`;
}

function readBookmarks(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(FORMULA_BOOKMARKS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeBookmarks(bookmarks: Set<string>) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FORMULA_BOOKMARKS_STORAGE_KEY, JSON.stringify(Array.from(bookmarks)));
  } catch {}
}

function FormulaValue({
  line,
  bookmarked,
  onToggleBookmark,
}: {
  line: FormulaLine;
  bookmarked: boolean;
  onToggleBookmark: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    const plain = `${line.label}: ${line.value}${line.note ? `\n(${line.note})` : ''}`;
    navigator.clipboard.writeText(plain).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }).catch(() => {});
  };

  return (
    <article
      className={`group relative flex min-w-0 flex-col rounded-2xl border p-4 transition-all ${
        bookmarked
          ? 'border-amber-300/90 bg-amber-50/40 shadow-sm dark:border-amber-400/45 dark:bg-amber-950/20'
          : 'border-slate-200/90 bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] hover:border-sky-300/80 hover:shadow-md dark:border-slate-800 dark:bg-[#0f172a]/95 dark:shadow-none dark:hover:border-sky-500/45'
      }`}
    >
      <div className="mb-2.5 flex items-start justify-between gap-2">
        <h3 className="min-w-0 text-[13px] font-extrabold uppercase tracking-wide text-sky-700 dark:text-sky-300">
          {line.label}
        </h3>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={handleCopy}
            title="Sao chép công thức"
            aria-label="Sao chép công thức"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 opacity-75 transition hover:bg-slate-100 hover:text-slate-700 group-hover:opacity-100 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            {copied ? <FiCheck size={14} className="text-emerald-500" /> : <FiCopy size={13} />}
          </button>
          <button
            type="button"
            onClick={onToggleBookmark}
            title={bookmarked ? 'Bỏ lưu công thức' : 'Lưu công thức hay quên'}
            aria-label={bookmarked ? 'Bỏ lưu công thức' : 'Lưu công thức hay quên'}
            className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
              bookmarked
                ? 'bg-amber-100 text-amber-600 dark:bg-amber-500/20 dark:text-amber-300'
                : 'text-slate-400 opacity-75 hover:bg-slate-100 hover:text-amber-600 group-hover:opacity-100 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-amber-300'
            }`}
          >
            <FiBookmark size={13} className={bookmarked ? 'fill-current' : ''} />
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-100 bg-slate-50/85 px-3.5 py-2.5 dark:border-slate-800/90 dark:bg-slate-950/75">
        <RichMathText
          value={line.value}
          className="exam-content-text min-w-0 overflow-x-auto text-[15px] font-semibold leading-7 text-slate-900 dark:text-slate-50 [&_.katex-display]:my-1.5 [&_.katex-display]:overflow-x-auto [&_.katex]:text-[1.12em] dark:[&_.katex]:text-slate-50"
        />
      </div>

      {line.note && (
        <div className="mt-2.5 pt-2 text-[13.5px] leading-6 text-slate-600 dark:text-slate-300">
          <RichMathText
            value={line.note}
            className="exam-content-text text-[13.5px] leading-6 text-slate-600 dark:text-slate-300 [&_.katex]:text-[1.06em] dark:[&_.katex]:text-slate-100"
          />
        </div>
      )}
    </article>
  );
}

function FormulaTopicView({
  item,
  subject,
  topicIndex,
  totalTopics,
  bookmarks,
  onToggleBookmark,
  onPrevTopic,
  onNextTopic,
  showPager,
}: {
  item: FilteredFormulaTopic;
  subject: string;
  topicIndex: number;
  totalTopics: number;
  bookmarks: Set<string>;
  onToggleBookmark: (key: string) => void;
  onPrevTopic?: () => void;
  onNextTopic?: () => void;
  showPager: boolean;
}) {
  const { topic, formulas } = item;
  const illustration = 'illustration' in topic
    ? topic.illustration as SolidGeometryIllustrationKind | undefined
    : undefined;

  return (
    <section
      id={`formula-${topic.id}`}
      className="scroll-mt-24 rounded-3xl border border-slate-200/90 bg-white/95 p-5 shadow-sm backdrop-blur-sm dark:border-slate-800 dark:bg-[#11192c]/95 sm:p-6"
    >
      {/* Topic Header */}
      <div className="mb-5 flex flex-col gap-3 border-b border-slate-100 pb-4 dark:border-slate-800/90 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <span className="rounded-lg bg-slate-900 px-2 py-0.5 text-[11px] font-black tabular-nums text-white dark:bg-sky-500/20 dark:text-sky-200">
              #{String(topicIndex + 1).padStart(2, '0')}
            </span>
            <span className="rounded-lg bg-sky-50 px-2.5 py-0.5 text-xs font-bold text-sky-700 dark:bg-sky-400/15 dark:text-sky-200">
              {getGradeLabel(topic.grade)}
            </span>
            <span className="rounded-lg bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-200">
              {topic.area}
            </span>
            {topic.chinese && (
              <span className="exam-content-text rounded-lg bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-700 dark:bg-amber-400/15 dark:text-amber-200">
                {topic.chinese}
              </span>
            )}
            <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300">
              {formulas.length} công thức
            </span>
          </div>
          <h2 className="text-xl font-black tracking-tight text-slate-950 dark:text-white sm:text-2xl">
            {topic.title}
          </h2>
          {topic.summary && (
            <p className="mt-1 max-w-3xl text-sm font-medium leading-6 text-slate-500 dark:text-slate-300">
              {topic.summary}
            </p>
          )}
        </div>

        {showPager && totalTopics > 1 && (
          <div className="flex shrink-0 items-center gap-1.5 self-start">
            <button
              type="button"
              onClick={onPrevTopic}
              disabled={topicIndex <= 0}
              title="Chủ đề trước"
              className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-35 dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <FiChevronLeft size={15} />
              <span className="hidden sm:inline">Trước</span>
            </button>
            <span className="px-1.5 text-xs font-bold tabular-nums text-slate-400 dark:text-slate-400">
              {topicIndex + 1}/{totalTopics}
            </span>
            <button
              type="button"
              onClick={onNextTopic}
              disabled={topicIndex >= totalTopics - 1}
              title="Chủ đề tiếp theo"
              className="inline-flex h-9 items-center gap-1 rounded-xl bg-sky-600 px-3 text-xs font-bold text-white shadow-sm transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-35 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
            >
              <span className="hidden sm:inline">Tiếp</span>
              <FiChevronRight size={15} />
            </button>
          </div>
        )}
      </div>

      {illustration ? (
        <div className="mb-4">
          <SolidGeometryIllustration kind={illustration} />
        </div>
      ) : null}

      {/* Formula Cards Grid */}
      <div className="grid gap-3.5 md:grid-cols-2 2xl:grid-cols-3">
        {formulas.map(line => {
          const formulaKey = getFormulaKey(subject, topic.id, line.label);
          return (
            <FormulaValue
              key={formulaKey}
              line={line}
              bookmarked={bookmarks.has(formulaKey)}
              onToggleBookmark={() => onToggleBookmark(formulaKey)}
            />
          );
        })}
      </div>

      {/* Topic Notes */}
      {topic.notes?.length ? (
        <div className="mt-4 rounded-2xl border border-amber-200/80 bg-amber-50/75 p-4 dark:border-amber-400/30 dark:bg-amber-500/10">
          <div className="mb-1.5 text-xs font-black uppercase tracking-wide text-amber-700 dark:text-amber-300">
            Lưu ý nhanh khi làm đề
          </div>
          <div className="space-y-1.5">
            {topic.notes.map(note => (
              <RichMathText
                key={note}
                value={note}
                className="exam-content-text text-sm font-medium leading-6 text-amber-950 dark:text-amber-100 [&_.katex]:text-[1.06em] dark:[&_.katex]:text-amber-50"
              />
            ))}
          </div>
        </div>
      ) : null}

      {/* Bottom Prev / Next Bar for effortless sequential reading */}
      {showPager && totalTopics > 1 && (
        <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800/90">
          <button
            type="button"
            onClick={onPrevTopic}
            disabled={topicIndex <= 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-35 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <FiChevronLeft size={16} />
            <span>Chủ đề trước</span>
          </button>

          <span className="text-xs font-bold tabular-nums text-slate-400">
            Chủ đề {topicIndex + 1} / {totalTopics}
          </span>

          <button
            type="button"
            onClick={onNextTopic}
            disabled={topicIndex >= totalTopics - 1}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-35 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
          >
            <span>Chủ đề tiếp theo</span>
            <FiChevronRight size={16} />
          </button>
        </div>
      )}
    </section>
  );
}

function FormulaRepository({
  subject,
  search,
  setSearch,
  topics,
  areas,
  gradeOptions,
  loading,
}: {
  subject: string;
  search: string;
  setSearch: (value: string) => void;
  topics: FormulaTopic[];
  areas: string[];
  gradeOptions: FormulaGrade[];
  loading: boolean;
}) {
  const [grade, setGrade] = useState<GradeFilter>(ALL_GRADE);
  const [area, setArea] = useState(ALL_AREA);
  const [onlyBookmarked, setOnlyBookmarked] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('focus');
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [bookmarks, setBookmarks] = useState<Set<string>>(new Set());
  const contentTopRef = useRef<HTMLDivElement | null>(null);
  const deferredSearch = useDeferredValue(search);
  const query = normalizeSearchText(deferredSearch);

  useEffect(() => {
    setBookmarks(readBookmarks());
  }, []);

  useEffect(() => {
    const onScroll = () => setShowBackToTop(window.scrollY > 420);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const toggleBookmark = (key: string) => {
    setBookmarks(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      writeBookmarks(next);
      return next;
    });
  };

  const subjectBookmarkCount = useMemo(() => {
    const prefix = `${subject}::`;
    let count = 0;
    bookmarks.forEach(key => {
      if (key.startsWith(prefix)) count += 1;
    });
    return count;
  }, [bookmarks, subject]);

  const filteredTopics = useMemo<FilteredFormulaTopic[]>(() => (
    topics
      .filter(topic => {
        const gradeMatch = grade === ALL_GRADE || topic.grade === grade || (grade !== 'Chung' && topic.grade === 'Chung');
        const areaMatch = area === ALL_AREA || topic.area === area;
        return gradeMatch && areaMatch && topicMatchesSearch(topic, query);
      })
      .map(topic => {
        let visible = getVisibleFormulas(topic, query);
        if (onlyBookmarked) {
          visible = visible.filter(line => bookmarks.has(getFormulaKey(subject, topic.id, line.label)));
        }
        return { topic, formulas: visible };
      })
      .filter(item => item.formulas.length > 0)
  ), [area, bookmarks, grade, onlyBookmarked, query, subject, topics]);

  // Group filtered topics by area for the clean sidebar directory
  const groupedDirectory = useMemo(() => {
    const map = new Map<string, Array<{ item: FilteredFormulaTopic; flatIndex: number }>>();
    filteredTopics.forEach((item, flatIndex) => {
      const groupKey = item.topic.area || 'Khác';
      if (!map.has(groupKey)) map.set(groupKey, []);
      map.get(groupKey)!.push({ item, flatIndex });
    });
    return Array.from(map.entries());
  }, [filteredTopics]);

  const totalFormulaCount = useMemo(
    () => topics.reduce((sum, topic) => sum + topic.formulas.length, 0),
    [topics],
  );
  const visibleFormulaCount = filteredTopics.reduce((sum, item) => sum + item.formulas.length, 0);

  // Respect URL hash (#formula-xxx) on first load
  useEffect(() => {
    if (typeof window === 'undefined' || !filteredTopics.length) return;
    const hash = window.location.hash;
    if (hash.startsWith('#formula-')) {
      const hashId = hash.replace('#formula-', '');
      if (filteredTopics.some(item => item.topic.id === hashId)) {
        setSelectedTopicId(hashId);
        return;
      }
    }
    setSelectedTopicId(prev => {
      if (prev && filteredTopics.some(item => item.topic.id === prev)) return prev;
      return filteredTopics[0].topic.id;
    });
  }, [filteredTopics]);

  const activeIndex = useMemo(() => {
    if (!filteredTopics.length) return -1;
    const found = filteredTopics.findIndex(item => item.topic.id === selectedTopicId);
    return found >= 0 ? found : 0;
  }, [filteredTopics, selectedTopicId]);

  const activeItem = activeIndex >= 0 ? filteredTopics[activeIndex] : null;
  const effectiveViewMode: ViewMode = query || onlyBookmarked ? 'all' : viewMode;

  const selectTopic = (topicId: string, scrollToTop = true) => {
    setSelectedTopicId(topicId);
    setMobileDrawerOpen(false);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#formula-${topicId}`);
    }

    if (effectiveViewMode === 'all') {
      window.requestAnimationFrame(() => {
        const el = document.getElementById(`formula-${topicId}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    } else if (scrollToTop && contentTopRef.current) {
      const rect = contentTopRef.current.getBoundingClientRect();
      if (rect.top < 0 || rect.top > 180) {
        contentTopRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  const resetFilters = () => {
    setSearch('');
    setGrade(ALL_GRADE);
    setArea(ALL_AREA);
    setOnlyBookmarked(false);
  };

  if (loading) {
    return (
      <section className="space-y-4">
        <div className="h-16 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
        <div className="grid gap-5 lg:grid-cols-[290px_1fr]">
          <div className="hidden h-[520px] animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:block" />
          <div className="grid gap-3.5 md:grid-cols-2">
            {[...Array(6)].map((_, index) => (
              <div key={index} className="h-36 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/80" />
            ))}
          </div>
        </div>
      </section>
    );
  }

  const renderDirectoryList = () => (
    <div className="space-y-4">
      {groupedDirectory.map(([areaName, entries]) => (
        <div key={areaName}>
          <div className="mb-1.5 flex items-center justify-between px-2">
            <span className="text-[11px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {areaName}
            </span>
            <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500">
              {entries.length}
            </span>
          </div>
          <div className="space-y-1">
            {entries.map(({ item, flatIndex }) => {
              const isActive = effectiveViewMode === 'focus' && activeItem?.topic.id === item.topic.id;
              return (
                <button
                  key={item.topic.id}
                  type="button"
                  onClick={() => selectTopic(item.topic.id)}
                  className={`flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-all ${
                    isActive
                      ? 'bg-sky-50 text-sky-900 ring-1 ring-sky-300/90 shadow-sm dark:bg-sky-500/15 dark:text-sky-100 dark:ring-sky-400/40'
                      : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-5 w-6 shrink-0 items-center justify-center rounded-md text-[10px] font-black tabular-nums ${
                      isActive
                        ? 'bg-sky-600 text-white dark:bg-sky-400 dark:text-slate-950'
                        : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {String(flatIndex + 1).padStart(2, '0')}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-bold leading-5">{item.topic.title}</div>
                    {item.topic.chinese && (
                      <div className="exam-content-text truncate text-[11px] font-medium text-slate-400 dark:text-slate-400">
                        {item.topic.chinese}
                      </div>
                    )}
                  </div>
                  <span
                    className={`mt-0.5 shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums ${
                      isActive
                        ? 'bg-sky-600/15 text-sky-700 dark:bg-sky-400/20 dark:text-sky-200'
                        : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {item.formulas.length}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <section className="space-y-4">
      {/* Compact Sticky Control Bar */}
      <div className="sticky top-2 z-20 rounded-2xl border border-slate-200/90 bg-white/95 p-3 shadow-sm backdrop-blur-xl dark:border-slate-800 dark:bg-[#0f172a]/95">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          {/* Search Input */}
          <div className="relative min-w-0 flex-1">
            <FiSearch className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input
              type="text"
              placeholder="Tìm nhanh công thức, chủ đề, từ khóa tiếng Trung..."
              value={search}
              onChange={event => setSearch(event.target.value)}
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-9 text-sm font-semibold text-slate-900 outline-none transition focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Xóa từ khóa"
                className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <FiX size={14} />
              </button>
            )}
          </div>

          {/* Inline Filters & Mode Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Grade Select */}
            <select
              aria-label="Lọc theo lớp"
              value={grade}
              onChange={event => setGrade(event.target.value as GradeFilter)}
              className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 outline-none transition hover:border-sky-300 focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              {[ALL_GRADE, ...gradeOptions].map(option => (
                <option key={option} value={option}>
                  {getGradeLabel(option)}
                </option>
              ))}
            </select>

            {/* Area Select */}
            <select
              aria-label="Lọc theo mảng kiến thức"
              value={area}
              onChange={event => setArea(event.target.value)}
              className="h-10 max-w-[200px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 outline-none transition hover:border-emerald-300 focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value={ALL_AREA}>Tất cả mảng ({areas.length})</option>
              {areas.map(option => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>

            {/* Saved Bookmarks Toggle */}
            <button
              type="button"
              onClick={() => setOnlyBookmarked(prev => !prev)}
              className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition ${
                onlyBookmarked
                  ? 'border-amber-400 bg-amber-500 text-white shadow-sm dark:text-slate-950'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-amber-300 hover:text-amber-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:border-amber-400/50 dark:hover:text-amber-300'
              }`}
            >
              <FiBookmark size={13} className={onlyBookmarked ? 'fill-current' : ''} />
              <span>Đã lưu{subjectBookmarkCount > 0 ? ` (${subjectBookmarkCount})` : ''}</span>
            </button>

            {/* Focus vs All View Toggle */}
            <div className="inline-flex h-10 items-center rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setViewMode('focus')}
                title="Xem gọn từng chủ đề (không cần cuộn dài)"
                className={`inline-flex h-full items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition ${
                  effectiveViewMode === 'focus'
                    ? 'bg-white text-sky-700 shadow-sm dark:bg-sky-500 dark:text-slate-950'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <FiLayers size={13} />
                <span>Từng chủ đề</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('all')}
                title="Hiển thị toàn bộ danh sách công thức"
                className={`inline-flex h-full items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition ${
                  effectiveViewMode === 'all'
                    ? 'bg-white text-sky-700 shadow-sm dark:bg-sky-500 dark:text-slate-950'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <FiGrid size={13} />
                <span>Tất cả</span>
              </button>
            </div>

            {/* Compact stats pill */}
            <div className="hidden items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-bold text-slate-600 dark:bg-slate-800/90 dark:text-slate-300 xl:inline-flex">
              <span className="text-sky-600 dark:text-sky-300">{filteredTopics.length}</span>
              <span>chủ đề ·</span>
              <span className="text-emerald-600 dark:text-emerald-300">{visibleFormulaCount}</span>
              <span className="text-slate-400">/ {totalFormulaCount}</span>
            </div>
          </div>
        </div>

        {/* Mobile/Tablet Quick Topic Switcher Trigger */}
        {filteredTopics.length > 0 && (
          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="inline-flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-left text-xs font-extrabold text-sky-800 dark:border-sky-500/35 dark:bg-sky-500/15 dark:text-sky-200"
            >
              <FiList size={15} className="shrink-0" />
              <span className="truncate">
                {activeItem
                  ? `Chủ đề ${activeIndex + 1}/${filteredTopics.length}: ${activeItem.topic.title}`
                  : `Chọn chủ đề (${filteredTopics.length})`}
              </span>
            </button>
            <span className="shrink-0 text-xs font-bold text-slate-400">
              {visibleFormulaCount} công thức
            </span>
          </div>
        )}
      </div>

      {/* Main Split-Pane Workspace */}
      <div ref={contentTopRef} className="scroll-mt-24">
        {filteredTopics.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white py-16 text-center dark:border-slate-700 dark:bg-slate-900">
            <div className="mb-3 text-5xl text-slate-300 dark:text-slate-600">∑</div>
            <p className="text-base font-bold text-slate-600 dark:text-slate-300">
              {onlyBookmarked ? 'Bạn chưa lưu công thức nào trong bộ lọc này.' : 'Không tìm thấy công thức phù hợp.'}
            </p>
            <button
              type="button"
              onClick={resetFilters}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700"
            >
              Xem lại tất cả công thức
            </button>
          </div>
        ) : (
          <div className="grid items-start gap-5 lg:grid-cols-[290px_1fr]">
            {/* Left Sticky Topic Directory (Desktop) */}
            <aside className="sticky top-[84px] hidden rounded-3xl border border-slate-200/90 bg-white/95 p-3.5 shadow-sm backdrop-blur-sm dark:border-slate-800 dark:bg-[#11192c]/95 lg:block">
              <div className="mb-3 flex items-center justify-between border-b border-slate-100 px-2 pb-2.5 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  <FiBookOpen className="text-sky-500" size={14} />
                  <span>Mục lục ({filteredTopics.length})</span>
                </div>
                <span className="text-[11px] font-bold text-slate-400">
                  {visibleFormulaCount} CT
                </span>
              </div>
              <div className="max-h-[calc(100vh-170px)] overflow-y-auto pr-1 custom-scrollbar">
                {renderDirectoryList()}
              </div>
            </aside>

            {/* Right Formula Reading Area */}
            <div className="min-w-0 space-y-5">
              {effectiveViewMode === 'focus' && activeItem ? (
                <FormulaTopicView
                  key={activeItem.topic.id}
                  item={activeItem}
                  subject={subject}
                  topicIndex={activeIndex}
                  totalTopics={filteredTopics.length}
                  bookmarks={bookmarks}
                  onToggleBookmark={toggleBookmark}
                  onPrevTopic={() => {
                    if (activeIndex > 0) selectTopic(filteredTopics[activeIndex - 1].topic.id);
                  }}
                  onNextTopic={() => {
                    if (activeIndex < filteredTopics.length - 1) selectTopic(filteredTopics[activeIndex + 1].topic.id);
                  }}
                  showPager={true}
                />
              ) : (
                filteredTopics.map((item, index) => (
                  <FormulaTopicView
                    key={item.topic.id}
                    item={item}
                    subject={subject}
                    topicIndex={index}
                    totalTopics={filteredTopics.length}
                    bookmarks={bookmarks}
                    onToggleBookmark={toggleBookmark}
                    showPager={false}
                  />
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Mobile Slide-Over Topic Drawer */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-[90] flex bg-slate-950/60 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div
            className="flex h-full w-[min(86vw,340px)] flex-col bg-white p-4 shadow-2xl dark:bg-[#0f172a]"
            onClick={event => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white">
                <FiBookOpen className="text-sky-500" />
                <span>Chọn chủ đề ({filteredTopics.length})</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Đóng mục lục"
                className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-300"
              >
                <FiX size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto pr-1">{renderDirectoryList()}</div>
          </div>
        </div>
      )}

      {/* Floating Back-to-Top Button when scrolled */}
      {showBackToTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Lên đầu trang"
          title="Lên đầu trang"
          className="fixed bottom-6 right-5 z-40 inline-flex h-11 items-center gap-1.5 rounded-full border border-sky-200 bg-white/95 px-4 text-xs font-extrabold text-sky-700 shadow-lg backdrop-blur-md transition hover:-translate-y-0.5 hover:bg-sky-50 dark:border-sky-400/40 dark:bg-slate-900/95 dark:text-sky-200 dark:hover:bg-slate-800"
        >
          <FiArrowUp size={15} />
          <span>Lên đầu</span>
        </button>
      )}
    </section>
  );
}

function MaterialCard({
  material,
  active,
  onView,
}: {
  material: Material;
  active: boolean;
  onView: (material: Material) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onView(material)}
      className={`w-full rounded-2xl border p-4 text-left transition-all ${
        active
          ? 'border-sky-400 bg-sky-50 shadow-sm dark:border-sky-400/60 dark:bg-sky-500/15'
          : 'border-slate-200 bg-white hover:border-sky-300 hover:shadow-sm dark:border-slate-800 dark:bg-[#11192c] dark:hover:border-sky-500/40'
      }`}
    >
      <div className="flex items-start gap-3">
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
          active ? 'bg-sky-600 text-white' : 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300'
        }`}>
          <FiFileText size={18} />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-extrabold leading-snug text-slate-950 dark:text-white">{material.title}</h3>
          {material.description && <p className="mt-1 line-clamp-2 text-xs font-medium leading-5 text-slate-500 dark:text-slate-400">{material.description}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-400">
            {material.topic && <span className="rounded-md bg-slate-100 px-2 py-0.5 text-sky-700 dark:bg-slate-800 dark:text-sky-300">{material.topic}</span>}
            {hasWebContent(material) && <span className="rounded-md bg-sky-100 px-2 py-0.5 text-sky-700 dark:bg-sky-500/20 dark:text-sky-200">OCR</span>}
            <span>{new Date(material.created_at).toLocaleDateString('vi-VN')}</span>
          </div>
        </div>
      </div>
    </button>
  );
}

function MaterialViewer({
  material,
  viewerLoaded,
  useGoogleViewer,
  setViewerLoaded,
  setUseGoogleViewer,
}: {
  material: Material;
  viewerLoaded: boolean;
  useGoogleViewer: boolean;
  setViewerLoaded: (value: boolean) => void;
  setUseGoogleViewer: (value: boolean) => void;
}) {
  const { t } = useLanguage();

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-3 border-b border-slate-800 bg-slate-950 px-4 py-3 text-white">
        <div className="min-w-0">
          <h2 className="truncate font-semibold">{material.title}</h2>
          {material.topic && <p className="truncate text-xs text-slate-300">{material.topic}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {material.file_url && (
            <>
              {material.allow_download !== false && <a href={material.file_url} download target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-bold transition-colors hover:bg-white/20"><FiDownload size={13} /> {t('materials.download')}</a>}
              <a href={material.file_url} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-bold transition-colors hover:bg-white/20"><FiExternalLink size={13} /> {t('materials.openFile')}</a>
            </>
          )}
        </div>
      </div>
      {hasWebContent(material) ? (
        <article
          className="max-h-[72vh] overflow-y-auto bg-white px-5 py-6 text-sm leading-7 text-slate-700 dark:bg-slate-900 dark:text-slate-200 sm:px-8 [&_h2]:mb-4 [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:text-slate-950 dark:[&_h2]:text-white [&_h3]:mb-3 [&_h3]:mt-6 [&_h3]:text-lg [&_h3]:font-bold [&_h3]:text-slate-900 dark:[&_h3]:text-slate-100 [&_li]:mb-2 [&_ol]:mb-4 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:mb-4 [&_ul]:mb-4 [&_ul]:list-disc [&_ul]:pl-6"
          dangerouslySetInnerHTML={{ __html: material.content_html || textToHtml(material.content_text) }}
        />
      ) : material.file_url ? (
        <div className="relative h-[72vh] bg-slate-800">
          {!viewerLoaded && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white">
              <div className="h-10 w-10 animate-spin rounded-full border-2 border-white border-t-transparent" />
              <p className="text-sm text-slate-300">{t('materials.loadingDoc')}</p>
            </div>
          )}
          <iframe
            src={useGoogleViewer ? `https://docs.google.com/viewer?url=${encodeURIComponent(material.file_url)}&embedded=true` : material.file_url}
            className="h-full w-full border-0"
            title={material.title}
            onLoad={() => setViewerLoaded(true)}
            onError={() => setUseGoogleViewer(true)}
          />
        </div>
      ) : (
        <div className="bg-white px-5 py-12 text-center text-sm text-slate-500 dark:bg-slate-900 dark:text-slate-400">
          {t('materials.none')}
        </div>
      )}
    </section>
  );
}

function MaterialLibrary({
  title,
  materials,
  grouped,
  loading,
  viewing,
  setViewing,
  viewerLoaded,
  useGoogleViewer,
  setViewerLoaded,
  setUseGoogleViewer,
  emptyText,
  hideWhenEmpty = false,
}: {
  title: string;
  materials: Material[];
  grouped: Map<string, Material[]>;
  loading: boolean;
  viewing: Material | null;
  setViewing: (material: Material) => void;
  viewerLoaded: boolean;
  useGoogleViewer: boolean;
  setViewerLoaded: (value: boolean) => void;
  setUseGoogleViewer: (value: boolean) => void;
  emptyText: string;
  hideWhenEmpty?: boolean;
}) {
  if (loading) {
    if (hideWhenEmpty) return null;
    return (
      <section className="space-y-3">
        <div className="h-7 w-48 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[...Array(6)].map((_, index) => <div key={index} className="h-24 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />)}
        </div>
      </section>
    );
  }

  if (materials.length === 0) {
    if (hideWhenEmpty) return null;
    return (
      <section className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 text-center dark:border-slate-700 dark:bg-slate-900">
        <div className="mb-3 text-5xl">∑</div>
        <p className="font-semibold text-slate-500 dark:text-slate-400">{emptyText}</p>
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-3xl border border-slate-200/90 bg-white/95 p-5 shadow-sm dark:border-slate-800 dark:bg-[#11192c]/95">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
        <div>
          <h2 className="text-base font-black text-slate-950 dark:text-white">{title}</h2>
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{materials.length} tài liệu</p>
        </div>
      </div>

      {viewing && (
        <MaterialViewer
          material={viewing}
          viewerLoaded={viewerLoaded}
          useGoogleViewer={useGoogleViewer}
          setViewerLoaded={setViewerLoaded}
          setUseGoogleViewer={setUseGoogleViewer}
        />
      )}

      {Array.from(grouped.entries()).map(([topic, items]) => (
        <div key={topic || 'common'} className="space-y-2.5">
          <div className="flex items-center gap-2">
            <span className="text-sm font-black text-slate-800 dark:text-slate-200">{topic || 'Chủ đề chung'}</span>
            <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">{items.length}</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {items.map(material => (
              <MaterialCard
                key={material.id}
                material={material}
                active={viewing?.id === material.id}
                onView={setViewing}
              />
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}

export default function CongThucPage() {
  const { t } = useLanguage();
  const searchParams = useSearchParams();
  const subjectParam = normalizeContentSubject(searchParams.get('subject')) || DEFAULT_FORMULA_SUBJECT;
  const [materials, setMaterials] = useState<Material[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeSubject, setActiveSubject] = useState(subjectParam);
  const [viewing, setViewing] = useState<Material | null>(null);
  const [viewerLoaded, setViewerLoaded] = useState(false);
  const [useGoogleViewer, setUseGoogleViewer] = useState(false);
  const [formulaRepositoryData, setFormulaRepositoryData] = useState<FormulaRepositoryData | null>(null);
  const [formulaRepositoryLoading, setFormulaRepositoryLoading] = useState(isFormulaSubject(subjectParam));
  const deferredSearch = useDeferredValue(search);
  const isFormulaRepositorySubject = isFormulaSubject(activeSubject);

  useEffect(() => {
    setActiveSubject(subjectParam);
  }, [subjectParam]);

  useEffect(() => {
    if (!isFormulaRepositorySubject) {
      setFormulaRepositoryData(null);
      setFormulaRepositoryLoading(false);
      return;
    }

    let cancelled = false;
    setFormulaRepositoryLoading(true);
    setFormulaRepositoryData(null);
    loadFormulaRepositoryData(activeSubject)
      .then(data => {
        if (!cancelled) setFormulaRepositoryData(data);
      })
      .catch(() => {
        if (!cancelled) setFormulaRepositoryData({ topics: [], areas: [], gradeOptions: [] });
      })
      .finally(() => {
        if (!cancelled) setFormulaRepositoryLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeSubject, isFormulaRepositorySubject]);

  const handleSubjectChange = (subject: string) => {
    const normalizedSubject = normalizeContentSubject(subject) || DEFAULT_FORMULA_SUBJECT;
    setActiveSubject(normalizedSubject);
    setViewing(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('subject', normalizedSubject);
      url.hash = '';
      window.history.replaceState({}, '', url.toString());
    }
  };

  useEffect(() => {
    const params = new URLSearchParams({ category: FORMULA_CATEGORY });
    params.set('subject', activeSubject || DEFAULT_FORMULA_SUBJECT);

    setLoading(true);
    axios.get(`/materials?${params.toString()}`)
      .then(response => {
        const data = response.data?.data;
        setMaterials(Array.isArray(data) ? data : []);
      })
      .catch(() => setMaterials([]))
      .finally(() => setLoading(false));
  }, [activeSubject]);

  const filteredMaterials = useMemo(() => materials.filter(material => {
    const query = normalizeSearchText(deferredSearch);
    const matchSubject = subjectMatches(material.subject, activeSubject);
    const matchSearch = !query ||
      normalizeSearchText(material.title).includes(query) ||
      normalizeSearchText(material.description).includes(query) ||
      normalizeSearchText(material.topic).includes(query) ||
      normalizeSearchText(material.content_text).includes(query);
    return matchSubject && matchSearch;
  }), [materials, activeSubject, deferredSearch]);

  useEffect(() => {
    if (isFormulaRepositorySubject) {
      if (viewing && !filteredMaterials.some(material => material.id === viewing.id)) {
        setViewing(null);
      }
      return;
    }

    if (filteredMaterials.length === 0) {
      setViewing(null);
      return;
    }
    if (!viewing || !filteredMaterials.some(material => material.id === viewing.id)) {
      setViewing(filteredMaterials[0]);
    }
  }, [filteredMaterials, isFormulaRepositorySubject, viewing]);

  useEffect(() => {
    setViewerLoaded(false);
    setUseGoogleViewer(false);
  }, [viewing?.id]);

  const groupedMaterials = useMemo(() => {
    const map = new Map<string, Material[]>();
    filteredMaterials.forEach(material => {
      const key = material.topic || '';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(material);
    });
    return map;
  }, [filteredMaterials]);

  const formulaTitle = t('course.title.formulas');

  return (
    <SubjectStudyShell
      title={formulaTitle}
      subtitle="Tra cứu công thức CSCA gọn theo từng chủ đề — bấm mục lục bên trái để chuyển nhanh, lưu công thức hay quên hoặc sao chép chỉ với 1 chạm."
      subjectSlug={activeSubject}
      activeSection="cong-thuc"
      searchPlaceholder="Tìm công thức..."
      headerAction={
        <div className="flex flex-wrap items-center gap-1.5">
          {FORMULA_SUBJECT_OPTIONS.map(subject => (
            <button
              key={subject.value}
              type="button"
              onClick={() => handleSubjectChange(subject.value)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition-all ${
                activeSubject === subject.value
                  ? 'border-sky-600 bg-sky-600 text-white shadow-sm dark:border-sky-400 dark:bg-sky-500 dark:text-slate-950'
                  : 'border-slate-200 bg-white/90 text-slate-600 hover:border-sky-300 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-300 dark:hover:border-sky-400/60 dark:hover:text-white'
              }`}
            >
              <span>{subject.emoji}</span>
              <span>{t(SUBJECT_LABEL_KEYS[subject.value] || subject.label)}</span>
            </button>
          ))}
        </div>
      }
    >
      <div className="w-full pb-8">
        {isFormulaRepositorySubject ? (
          <div className="space-y-6">
            <FormulaRepository
              key={activeSubject}
              subject={activeSubject}
              search={search}
              setSearch={setSearch}
              topics={formulaRepositoryData?.topics || []}
              areas={formulaRepositoryData?.areas || []}
              gradeOptions={formulaRepositoryData?.gradeOptions || []}
              loading={formulaRepositoryLoading}
            />
            <MaterialLibrary
              title="Tài liệu bổ sung từ admin"
              materials={filteredMaterials}
              grouped={groupedMaterials}
              loading={loading}
              viewing={viewing}
              setViewing={setViewing}
              viewerLoaded={viewerLoaded}
              useGoogleViewer={useGoogleViewer}
              setViewerLoaded={setViewerLoaded}
              setUseGoogleViewer={setUseGoogleViewer}
              emptyText="Chưa có tài liệu bổ sung cho môn này."
              hideWhenEmpty={true}
            />
          </div>
        ) : (
          <div className="space-y-5">
            <div className="relative">
              <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input
                type="text"
                placeholder="Tìm tài liệu, chủ đề, từ khóa..."
                value={search}
                onChange={event => setSearch(event.target.value)}
                className="h-11 w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm font-semibold outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>
            <MaterialLibrary
              title="Công thức đã upload"
              materials={filteredMaterials}
              grouped={groupedMaterials}
              loading={loading}
              viewing={viewing}
              setViewing={setViewing}
              viewerLoaded={viewerLoaded}
              useGoogleViewer={useGoogleViewer}
              setViewerLoaded={setViewerLoaded}
              setUseGoogleViewer={setUseGoogleViewer}
              emptyText={search ? t('materials.noMatch') : t('materials.none')}
            />
          </div>
        )}
      </div>
    </SubjectStudyShell>
  );
}
