'use client';

import { useState, useEffect, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  FiBook,
  FiBookmark,
  FiSearch,
  FiChevronRight,
  FiChevronLeft,
  FiX,
  FiArrowLeft,
  FiVolume2,
  FiPrinter,
} from 'react-icons/fi';
import { FaCrown } from 'react-icons/fa';
import SubjectStudyShell from '@/components/layout/SubjectStudyShell';
import axios from '@/lib/utils/axios';
import VocabularyLearningPanel, { type VocabTopicTab } from '@/components/vocabulary/VocabularyLearningPanel';
import { deleteBookmark, saveBookmark } from '@/lib/api/insights';
import { useLanguage } from '@/context/LanguageContext';

interface VocabItem {
  id: number;
  word_cn: string;
  pinyin: string;
  word_vn: string;
  word_en: string;
  subject: string;
  topic: string;
  example_cn: string;
  example_vn: string;
  is_premium?: boolean;
  vip_tier?: string;
}

const SUBJECT_META: Record<
  string,
  { icon: string; color: string; pill: string; accentBorder: string; accentText: string }
> = {
  toan: {
    icon: '📐',
    color: 'from-blue-500 to-indigo-600',
    pill: 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-200',
    accentBorder: 'hover:border-blue-400/80 dark:hover:border-blue-400/60',
    accentText: 'text-blue-600 dark:text-blue-300',
  },
  'vat-ly': {
    icon: '⚡',
    color: 'from-amber-500 to-orange-600',
    pill: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-200',
    accentBorder: 'hover:border-amber-400/80 dark:hover:border-amber-400/60',
    accentText: 'text-amber-600 dark:text-amber-300',
  },
  'hoa-hoc': {
    icon: '🧪',
    color: 'from-emerald-500 to-teal-600',
    pill: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-200',
    accentBorder: 'hover:border-emerald-400/80 dark:hover:border-emerald-400/60',
    accentText: 'text-emerald-600 dark:text-emerald-300',
  },
  'tieng-trung-xh': {
    icon: '📖',
    color: 'from-rose-500 to-red-600',
    pill: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-200',
    accentBorder: 'hover:border-rose-400/80 dark:hover:border-rose-400/60',
    accentText: 'text-rose-600 dark:text-rose-300',
  },
  'tieng-trung-tn': {
    icon: '🔬',
    color: 'from-violet-500 to-purple-600',
    pill: 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-200',
    accentBorder: 'hover:border-violet-400/80 dark:hover:border-violet-400/60',
    accentText: 'text-violet-600 dark:text-violet-300',
  },
};

const SUBJECT_LABEL_KEYS: Record<string, string> = {
  toan: 'subject.math',
  'vat-ly': 'subject.physics',
  'hoa-hoc': 'subject.chemistry',
  'tieng-trung-xh': 'subject.chineseSoc',
  'tieng-trung-tn': 'subject.chineseSci',
};

function speakWord(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'zh-CN';
    utterance.rate = 0.88;
    const voices = synth.getVoices();
    const zhVoice =
      voices.find(v => v.lang.toLowerCase() === 'zh-cn') ||
      voices.find(v => v.lang.toLowerCase().startsWith('zh'));
    if (zhVoice) utterance.voice = zhVoice;
    synth.speak(utterance);
  } catch {}
}

function VocabularyContent() {
  const { t, format } = useLanguage();
  const router = useRouter();
  const searchParams = useSearchParams();
  const subjectParam = searchParams.get('subject');
  const isStrictSubject = !!subjectParam;

  const [topics, setTopics] = useState<Array<{ topic: string; subject: string }>>([]);
  const [words, setWords] = useState<VocabItem[]>([]);
  const [selectedSubject, setSelectedSubject] = useState(subjectParam || '');
  const [selectedTopic, setSelectedTopic] = useState('');
  const [activeTopicTab, setActiveTopicTab] = useState<VocabTopicTab>('words');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [bookmarkedWords, setBookmarkedWords] = useState<Set<number>>(new Set());

  useEffect(() => {
    setSelectedSubject(subjectParam || '');
    setSelectedTopic('');
  }, [subjectParam]);

  useEffect(() => {
    loadTopics();
  }, [selectedSubject]);

  useEffect(() => {
    if (selectedTopic || searchQuery.trim()) loadWords();
    else setWords([]);
  }, [selectedSubject, selectedTopic, searchQuery]);

  const loadWords = async () => {
    try {
      setLoading(true);
      const params: Record<string, string | number> = { limit: 200 };
      if (selectedSubject) params.subject = selectedSubject;
      if (selectedTopic) params.topic = selectedTopic;
      if (searchQuery) params.search = searchQuery;
      const res = await axios.get('/vocabulary', { params });
      setWords(res.data.data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const loadTopics = async () => {
    try {
      setLoading(true);
      const params: Record<string, string> = {};
      if (selectedSubject) params.subject = selectedSubject;
      const res = await axios.get('/vocabulary/topics', { params });
      setTopics(res.data.data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const openTopic = (topic: string, subject: string) => {
    setSelectedTopic(topic);
    setSelectedSubject(subject);
    setActiveTopicTab('words');
    setSearchQuery('');
  };

  const closeTopic = () => {
    setSelectedTopic('');
    setActiveTopicTab('words');
    setWords([]);
    setSearchQuery('');
  };

  const getMeta = (subject: string) =>
    SUBJECT_META[subject] || {
      icon: '📚',
      color: 'from-sky-500 to-indigo-600',
      pill: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-200',
      accentBorder: 'hover:border-sky-400/80 dark:hover:border-sky-400/60',
      accentText: 'text-sky-600 dark:text-sky-300',
    };

  const subjectLabel = (subject: string) => {
    const key = SUBJECT_LABEL_KEYS[subject];
    return key ? t(key) : subject;
  };

  const exportPdf = () => {
    const params = new URLSearchParams();
    if (selectedSubject) params.set('subject', selectedSubject);
    if (selectedTopic) params.set('topic', selectedTopic);
    window.open(`/tu-vung/print?${params.toString()}`, '_blank');
  };

  const toggleWordBookmark = async (word: VocabItem) => {
    const next = new Set(bookmarkedWords);
    const shouldBookmark = !next.has(word.id);
    if (shouldBookmark) next.add(word.id);
    else next.delete(word.id);
    setBookmarkedWords(next);

    try {
      if (shouldBookmark) {
        await saveBookmark({
          entity_type: 'vocabulary',
          entity_id: word.id,
          title: `${word.word_cn} - ${word.word_vn}`,
          metadata: { pinyin: word.pinyin, subject: word.subject, topic: word.topic },
        });
      } else {
        await deleteBookmark('vocabulary', word.id);
      }
    } catch {
      const rollback = new Set(bookmarkedWords);
      setBookmarkedWords(rollback);
    }
  };

  const groupedTopics = topics.reduce((acc, item) => {
    if (!acc[item.subject]) acc[item.subject] = [];
    if (!acc[item.subject].find((x) => x.topic === item.topic)) acc[item.subject].push(item);
    return acc;
  }, {} as Record<string, typeof topics>);

  const activeMeta = isStrictSubject ? getMeta(subjectParam || '') : null;

  const page = (
    <div className={isStrictSubject ? '' : 'min-h-screen bg-[#f8fafc] dark:bg-[#0b1120]'}>
      {/* Custom Top Navigation (only when browsing /tu-vung directly without SubjectStudyShell) */}
      {!isStrictSubject && (
        <div className="sticky top-0 z-40 border-b border-slate-200/90 bg-white/90 shadow-sm backdrop-blur-xl dark:border-slate-800 dark:bg-[#0f172a]/90">
          <div className="container mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-2 px-3 py-2 sm:px-6">
            <button
              type="button"
              onClick={() => (selectedTopic ? closeTopic() : router.back())}
              className="inline-flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm font-bold text-slate-600 transition hover:bg-slate-100 hover:text-sky-600 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-sky-300"
            >
              <FiChevronLeft size={20} />
              <span className="hidden sm:inline">{selectedTopic ? 'Chủ đề' : t('vocab.back')}</span>
            </button>
            <div className="pointer-events-none min-w-0 flex-1 px-2 text-center text-base font-black sm:text-xl">
              <span className="inline-flex max-w-full items-center justify-center gap-2 truncate bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-transparent dark:from-sky-300 dark:to-indigo-300">
                <FiBook className="shrink-0 text-sky-600 dark:text-sky-300" />
                {t('vocab.courseTitle')}
              </span>
            </div>
            <div className="w-16" />
          </div>
        </div>
      )}

      <main className={isStrictSubject ? 'w-full pb-8' : 'container mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8'}>
        {selectedTopic ? (
          /* Chi tiết topic */
          <div className="animate-in fade-in slide-in-from-bottom-3 duration-300">
            {/* Compact Sticky Topic Header & Tools */}
            <div className="sticky top-2 z-20 mb-5 flex flex-col items-stretch justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white/95 p-3.5 shadow-sm backdrop-blur-xl dark:border-slate-800 dark:bg-[#0f172a]/95 md:flex-row md:items-center">
              <div className="flex min-w-0 items-center gap-3">
                <button
                  type="button"
                  onClick={closeTopic}
                  title="Quay lại danh sách chủ đề"
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-extrabold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-sky-400/50 dark:hover:text-sky-300"
                >
                  <FiArrowLeft size={15} />
                  <span>Chủ đề</span>
                </button>
                <div className="min-w-0">
                  <h2 className="truncate text-base font-black text-slate-900 dark:text-white sm:text-lg">
                    {selectedTopic}
                  </h2>
                  <p className={`mt-0.5 flex items-center gap-1.5 text-xs font-bold ${getMeta(selectedSubject).accentText}`}>
                    <span>{getMeta(selectedSubject).icon}</span>
                    <span>{subjectLabel(selectedSubject)}</span>
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <div className="relative flex-1 md:w-64">
                  <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                  <input
                    type="text"
                    placeholder={t('vocab.searchWords')}
                    value={searchQuery}
                    onChange={e => {
                      setSearchQuery(e.target.value);
                      if (e.target.value.trim() && activeTopicTab !== 'words') {
                        setActiveTopicTab('words');
                      }
                    }}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-8 text-sm font-medium text-slate-900 outline-none transition focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Xóa tìm kiếm"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <FiX size={15} />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={exportPdf}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-900 px-3.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-slate-800 dark:border-sky-400/30 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25"
                  title={t('vocab.exportPdfTitle')}
                >
                  <FiPrinter size={14} />
                  <span>{t('vocab.exportPdf')}</span>
                </button>
              </div>
            </div>

            {/* Sub-Tabs: Danh sách từ · Flashcard · Mini Test · Tiến độ */}
            <VocabularyLearningPanel
              subject={selectedSubject}
              topic={selectedTopic}
              wordCount={words.length}
              activeTab={activeTopicTab}
              onTabChange={setActiveTopicTab}
            />

            {/* Word List (shown cleanly when activeTopicTab === 'words') */}
            {activeTopicTab === 'words' && (
              <div>
                {loading ? (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {[...Array(6)].map((_, idx) => (
                      <div key={idx} className="h-44 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
                    ))}
                  </div>
                ) : words.length === 0 ? (
                  <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-700 dark:bg-[#11192c]">
                    <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-slate-800">
                      <FiSearch size={24} />
                    </div>
                    <h3 className="mb-1 text-lg font-black text-slate-900 dark:text-white">{t('vocab.noWordsFound')}</h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400">{t('vocab.tryAnotherKeyword')}</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {words.map((word) => {
                      const isBookmarked = bookmarkedWords.has(word.id);
                      return (
                        <article
                          key={word.id}
                          className="group relative flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm transition-all hover:border-sky-300 hover:shadow-md dark:border-slate-800 dark:bg-[#11192c] dark:shadow-none dark:hover:border-sky-500/50"
                        >
                          <div className="mb-3 flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="exam-content-text text-3xl font-black tracking-tight text-slate-950 transition-colors group-hover:text-sky-700 dark:text-white dark:group-hover:text-sky-300">
                                  {word.word_cn}
                                </span>
                                {word.is_premium && (
                                  <span
                                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-amber-400 to-orange-500 shadow-sm"
                                    title={t('vocab.vipContent')}
                                  >
                                    <FaCrown size={11} className="text-white" />
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 text-sm font-bold italic text-sky-600 dark:text-sky-300">
                                {word.pinyin}
                              </p>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => speakWord(word.word_cn)}
                                title={t('vocab.speak')}
                                aria-label={t('vocab.speak')}
                                className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-sky-600 transition hover:border-sky-300 hover:bg-sky-50 dark:border-slate-700 dark:bg-slate-800/90 dark:text-sky-300 dark:hover:border-sky-400/60 dark:hover:bg-slate-800"
                              >
                                <FiVolume2 size={16} />
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleWordBookmark(word)}
                                title={isBookmarked ? 'Bỏ lưu từ' : 'Lưu từ vựng'}
                                aria-label={isBookmarked ? 'Bỏ lưu từ' : 'Lưu từ vựng'}
                                className={`flex h-9 w-9 items-center justify-center rounded-xl border transition ${
                                  isBookmarked
                                    ? 'border-amber-300 bg-amber-50 text-amber-600 dark:border-amber-400/50 dark:bg-amber-500/20 dark:text-amber-300'
                                    : 'border-slate-200 bg-slate-50 text-slate-400 hover:border-amber-300 hover:text-amber-600 dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-400 dark:hover:border-amber-400/50 dark:hover:text-amber-300'
                                }`}
                              >
                                <FiBookmark size={16} className={isBookmarked ? 'fill-current' : ''} />
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <div className="flex items-start gap-2">
                              <span className="mt-0.5 inline-flex w-8 shrink-0 justify-center rounded bg-sky-100 py-0.5 text-[10px] font-black uppercase text-sky-700 dark:bg-sky-500/20 dark:text-sky-200">
                                VN
                              </span>
                              <span className="text-sm font-bold leading-snug text-slate-800 dark:text-slate-100">
                                {word.word_vn}
                              </span>
                            </div>
                            {word.word_en && (
                              <div className="flex items-start gap-2">
                                <span className="mt-0.5 inline-flex w-8 shrink-0 justify-center rounded bg-slate-100 py-0.5 text-[10px] font-black uppercase text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                  EN
                                </span>
                                <span className="text-sm leading-snug text-slate-600 dark:text-slate-300">
                                  {word.word_en}
                                </span>
                              </div>
                            )}
                          </div>

                          {word.example_cn && (
                            <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/70">
                              <p className="exam-content-text text-sm font-medium text-slate-800 dark:text-slate-100">
                                {word.example_cn}
                              </p>
                              {word.example_vn && (
                                <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
                                  {word.example_vn}
                                </p>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          /* Danh sách topics */
          <div className="animate-in fade-in duration-300">
            {/* Compact Filter + Search Bar */}
            <div className="mb-6 rounded-2xl border border-slate-200/90 bg-white/95 p-3.5 shadow-sm backdrop-blur-xl dark:border-slate-800 dark:bg-[#11192c]/95">
              {!isStrictSubject && (
                <div className="mb-3 flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
                  <button
                    type="button"
                    onClick={() => setSelectedSubject('')}
                    className={`shrink-0 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition-all sm:text-sm ${
                      !selectedSubject
                        ? 'border-sky-600 bg-sky-600 text-white shadow-sm dark:border-sky-400 dark:bg-sky-500 dark:text-slate-950'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-sky-300 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-sky-400/60 dark:hover:text-white'
                    }`}
                  >
                    {t('vocab.allSubjects')}
                  </button>
                  {Object.entries(SUBJECT_META).map(([key, meta]) => {
                    const isSelected = selectedSubject === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSelectedSubject(isSelected ? '' : key)}
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition-all sm:text-sm ${
                          isSelected
                            ? `border-transparent bg-gradient-to-r ${meta.color} text-white shadow-sm`
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-sky-300 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-sky-400/60 dark:hover:text-white'
                        }`}
                      >
                        <span>{meta.icon}</span>
                        <span>{subjectLabel(key)}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="relative">
                <FiSearch className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input
                  type="text"
                  placeholder={t('vocab.searchWords')}
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-10 text-sm font-semibold text-slate-900 outline-none transition focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Xóa tìm kiếm"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    <FiX size={16} />
                  </button>
                )}
              </div>
            </div>

            {loading ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[...Array(6)].map((_, idx) => (
                  <div key={idx} className="h-36 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
                ))}
              </div>
            ) : searchQuery.trim() ? (
              words.length === 0 ? (
                <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-700 dark:bg-[#11192c]">
                  <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-slate-800">
                    <FiSearch size={24} />
                  </div>
                  <h3 className="mb-1 text-lg font-black text-slate-900 dark:text-white">{t('vocab.noWordsFound')}</h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400">{t('vocab.tryAnotherKeyword')}</p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between px-1">
                    <h3 className="text-base font-black text-slate-900 dark:text-white">{t('vocab.wordList')}</h3>
                    <span className="rounded-full bg-sky-100 px-3 py-1 text-xs font-extrabold text-sky-700 dark:bg-sky-500/20 dark:text-sky-200">
                      {format('vocab.wordsCount', { count: words.length })}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {words.map((word) => (
                      <button
                        key={word.id}
                        type="button"
                        onClick={() => openTopic(word.topic, word.subject)}
                        className="group relative rounded-2xl border border-slate-200/90 bg-white p-5 text-left shadow-sm transition-all hover:border-sky-400 hover:shadow-md dark:border-slate-800 dark:bg-[#11192c] dark:hover:border-sky-400/60"
                      >
                        <div className="mb-2.5 flex items-start justify-between gap-3">
                          <div>
                            <p className="exam-content-text text-3xl font-black text-slate-950 transition-colors group-hover:text-sky-600 dark:text-white dark:group-hover:text-sky-300">
                              {word.word_cn}
                            </p>
                            <p className="mt-1 text-sm font-bold italic text-sky-600 dark:text-sky-300">{word.pinyin}</p>
                          </div>
                          {word.is_premium && (
                            <span
                              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-amber-400 to-orange-500 shadow-sm"
                              title={t('vocab.vipContent')}
                            >
                              <FaCrown size={12} className="text-white" />
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-bold text-slate-800 dark:text-slate-100">{word.word_vn}</p>
                        {word.word_en && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{word.word_en}</p>}
                        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs font-extrabold text-sky-600 dark:border-slate-800 dark:text-sky-300">
                          <span className="truncate">{subjectLabel(word.subject)} · {word.topic}</span>
                          <FiChevronRight size={16} className="shrink-0 transition-transform group-hover:translate-x-0.5" />
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )
            ) : topics.length === 0 ? (
              <div className="mx-auto mt-6 max-w-2xl rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-[#11192c] sm:p-14">
                <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-slate-800">
                  <FiBook size={28} />
                </div>
                <h3 className="mb-2 text-xl font-black text-slate-900 dark:text-white">{t('vocab.noWords')}</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400">{t('vocab.updatingWords')}</p>
              </div>
            ) : (
              <div className="space-y-6">
                {Object.entries(groupedTopics).map(([subject, subjectTopics]) => {
                  const meta = getMeta(subject);
                  return (
                    <section
                      key={subject}
                      className="rounded-3xl border border-slate-200/90 bg-white/95 p-5 shadow-sm dark:border-slate-800 dark:bg-[#11192c]/95 sm:p-6"
                    >
                      <div className="mb-5 flex items-center gap-3.5 border-b border-slate-100 pb-4 dark:border-slate-800">
                        <div
                          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br ${meta.color} text-2xl shadow-md`}
                        >
                          {meta.icon}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h2 className="text-lg font-black text-slate-950 dark:text-white sm:text-xl">
                            {subjectLabel(subject)}
                          </h2>
                          <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                            {format('vocab.topicsCount', { count: subjectTopics.length })}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                        {subjectTopics.map((topicItem, idx) => (
                          <button
                            key={topicItem.topic}
                            type="button"
                            onClick={() => openTopic(topicItem.topic, topicItem.subject)}
                            className={`group flex h-full flex-col rounded-2xl border border-slate-200/90 bg-slate-50/70 p-4 text-left transition-all hover:-translate-y-0.5 hover:bg-white hover:shadow-md dark:border-slate-700/80 dark:bg-[#0f172a] dark:hover:bg-[#162138] ${meta.accentBorder}`}
                          >
                            <div className="mb-2.5 flex items-center justify-between gap-2">
                              <span className={`rounded-lg px-2 py-0.5 text-[11px] font-black tabular-nums ${meta.pill}`}>
                                #{String(idx + 1).padStart(2, '0')}
                              </span>
                              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-slate-400 shadow-sm transition group-hover:bg-sky-600 group-hover:text-white dark:bg-slate-800 dark:text-slate-300 dark:group-hover:bg-sky-500 dark:group-hover:text-slate-950">
                                <FiChevronRight size={15} />
                              </span>
                            </div>

                            <h3 className="mb-3 text-base font-extrabold leading-snug text-slate-900 transition-colors group-hover:text-sky-700 dark:text-slate-100 dark:group-hover:text-sky-300">
                              {topicItem.topic}
                            </h3>

                            <div className={`mt-auto text-xs font-extrabold ${meta.accentText}`}>
                              {t('vocab.startLearning')} →
                            </div>
                          </button>
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );

  if (isStrictSubject) {
    return (
      <SubjectStudyShell
        title={activeMeta ? format('course.title.vocabulary', { subject: subjectLabel(selectedSubject || subjectParam || '') }) : t('vocab.courseTitle')}
        subtitle="Học từ vựng chuyên ngành CSCA theo chủ đề — nghe phát âm chuẩn, ôn Flashcard và làm Mini Test ngay trên cùng một giao diện."
        subjectSlug={selectedSubject || subjectParam}
        activeSection="tu-vung"
        searchPlaceholder={t('vocab.searchWords')}
        headerAction={
          <div className="flex flex-wrap items-center gap-1.5">
            {Object.entries(SUBJECT_META).map(([key, meta]) => {
              const isSelected = (selectedSubject || subjectParam) === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setSelectedSubject(key);
                    setSelectedTopic('');
                    setSearchQuery('');
                    if (typeof window !== 'undefined') {
                      const url = new URL(window.location.href);
                      url.searchParams.set('subject', key);
                      window.history.replaceState({}, '', url.toString());
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition-all ${
                    isSelected
                      ? `border-transparent bg-gradient-to-r ${meta.color} text-white shadow-sm`
                      : 'border-slate-200 bg-white/90 text-slate-600 hover:border-sky-300 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-300 dark:hover:border-sky-400/60 dark:hover:text-white'
                  }`}
                >
                  <span>{meta.icon}</span>
                  <span>{subjectLabel(key)}</span>
                </button>
              );
            })}
          </div>
        }
      >
        {page}
      </SubjectStudyShell>
    );
  }

  return page;
}

export default function VocabularyPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#f8fafc] dark:bg-[#0b1120]">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-sky-500 border-t-transparent" />
        </div>
      }
    >
      <VocabularyContent />
    </Suspense>
  );
}
