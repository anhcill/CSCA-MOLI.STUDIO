'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FiAward,
  FiBookOpen,
  FiCheck,
  FiChevronLeft,
  FiChevronRight,
  FiExternalLink,
  FiMessageCircle,
  FiPause,
  FiPlay,
  FiStar,
  FiX,
} from 'react-icons/fi';
import { MOLY_ZALO_DISPLAY, MOLY_ZALO_URL } from '@/lib/constants/moly';
import { MOLY_TUTORS, type TutorProfile } from '@/lib/data/molyTutors';

const TUTOR_CARD_THEMES = [
  'from-[#1e3a8a] via-[#1d4ed8] to-[#0284c7]',
  'from-[#0f766e] via-[#0d9488] to-[#10b981]',
  'from-[#9f1239] via-[#be123c] to-[#ea580c]',
  'from-[#312e81] via-[#4338ca] to-[#2563eb]',
  'from-[#581c87] via-[#7c3aed] to-[#4f46e5]',
  'from-[#115e59] via-[#0369a1] to-[#1d4ed8]',
];

function getTutorInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ML';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[parts.length - 2][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

function TutorAvatarBackdrop({
  tutor,
  index,
  large = false,
}: {
  tutor: TutorProfile;
  index: number;
  large?: boolean;
}) {
  const gradient = TUTOR_CARD_THEMES[index % TUTOR_CARD_THEMES.length];
  const initials = getTutorInitials(tutor.name);
  const topBadge = tutor.achievements[0]?.split('·')[0]?.trim() || 'Giảng viên CSCA';

  return (
    <div className={`absolute inset-0 overflow-hidden bg-gradient-to-br ${gradient}`}>
      {/* Subtle academic grid & ambient circles */}
      <div
        aria-hidden="true"
        className="absolute inset-0 opacity-20"
        style={{
          backgroundImage: 'radial-gradient(rgba(255,255,255,0.6) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      />
      <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-white/15 blur-2xl" />
      <div className="pointer-events-none absolute -left-10 bottom-8 h-36 w-36 rounded-full bg-black/20 blur-2xl" />

      {/* Top credential chip */}
      <div className={`absolute left-4 ${large ? 'top-5' : 'top-4'} right-4 flex items-center justify-between gap-2`}>
        <span className="max-w-full truncate rounded-full border border-white/25 bg-white/15 px-3 py-1 text-[10px] font-black tracking-wide text-white backdrop-blur-md">
          {topBadge}
        </span>
      </div>

      {/* Stylized scholar avatar emblem */}
      <div className={`absolute inset-0 flex flex-col items-center justify-center ${large ? '-translate-y-12' : '-translate-y-6'}`}>
        <div className={`relative flex items-center justify-center rounded-full border-2 border-white/35 bg-white/15 shadow-[0_14px_34px_rgba(0,0,0,0.22)] backdrop-blur-md transition duration-500 group-hover:scale-105 ${large ? 'h-32 w-32' : 'h-24 w-24'}`}>
          {/* Minimalist stylized mentor SVG silhouette behind monogram */}
          <svg
            aria-hidden="true"
            viewBox="0 0 96 96"
            className="absolute inset-0 h-full w-full text-white/20"
            fill="currentColor"
          >
            <path d="M48 14L20 26L48 38L76 26L48 14Z" />
            <path d="M30 33V43C30 47 38 51 48 51C58 51 66 47 66 43V33L48 41L30 33Z" />
            <circle cx="48" cy="54" r="12" opacity="0.45" />
            <path d="M24 84C26 70 35 64 48 64C61 64 70 70 72 84H24Z" opacity="0.45" />
          </svg>
          <span className={`relative font-sans font-black tracking-tight text-white drop-shadow ${large ? 'text-4xl' : 'text-3xl'}`}>
            {initials}
          </span>
        </div>
        {!large && tutor.subjects[0] && (
          <span className="mt-2.5 rounded-full bg-black/25 px-2.5 py-0.5 text-[10px] font-bold text-white/90 backdrop-blur-sm">
            {tutor.subjects[0]}
          </span>
        )}
      </div>
    </div>
  );
}

export function CourseTutorShowcase({ courseTitle }: { courseTitle: string }) {
  const [selectedTutorId, setSelectedTutorId] = useState<string | null>(null);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [tutorsPerPage, setTutorsPerPage] = useState(3);
  const [carouselPaused, setCarouselPaused] = useState(false);
  const [carouselHovered, setCarouselHovered] = useState(false);
  const [carouselFocused, setCarouselFocused] = useState(false);
  const carouselRef = useRef<HTMLDivElement>(null);
  const activePageIndexRef = useRef(0);
  const programmaticScrollUntilRef = useRef(0);
  const selectedTutor = MOLY_TUTORS.find((tutor) => tutor.id === selectedTutorId);
  const pageCount = Math.ceil(MOLY_TUTORS.length / tutorsPerPage);

  const scrollToPage = useCallback((requestedIndex: number) => {
    const carousel = carouselRef.current;
    if (!carousel || pageCount === 0) return;

    const nextIndex = ((requestedIndex % pageCount) + pageCount) % pageCount;
    const nextCard = carousel.querySelector<HTMLElement>(`[data-tutor-index="${nextIndex * tutorsPerPage}"]`);
    if (!nextCard) return;

    activePageIndexRef.current = nextIndex;
    programmaticScrollUntilRef.current = Date.now() + 900;
    setActivePageIndex(nextIndex);
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    carousel.scrollTo({ left: nextCard.offsetLeft, behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [pageCount, tutorsPerPage]);

  const syncActivePage = useCallback(() => {
    const carousel = carouselRef.current;
    if (!carousel || Date.now() < programmaticScrollUntilRef.current) return;

    const cards = Array.from(carousel.querySelectorAll<HTMLElement>('[data-tutor-index]'))
      .filter((card) => Number(card.dataset.tutorIndex) % tutorsPerPage === 0);
    if (!cards.length) return;

    const nearestCard = cards.reduce((nearest, card) => (
      Math.abs(card.offsetLeft - carousel.scrollLeft) < Math.abs(nearest.offsetLeft - carousel.scrollLeft)
        ? card
        : nearest
    ));
    const nearestIndex = Number(nearestCard.dataset.tutorIndex || 0) / tutorsPerPage;
    if (nearestIndex !== activePageIndexRef.current) {
      activePageIndexRef.current = nearestIndex;
      setActivePageIndex(nearestIndex);
    }
  }, [tutorsPerPage]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 640px)');
    const syncPageSize = () => setTutorsPerPage(desktop.matches ? 3 : 1);
    syncPageSize();
    desktop.addEventListener('change', syncPageSize);
    return () => desktop.removeEventListener('change', syncPageSize);
  }, []);

  useEffect(() => {
    scrollToPage(0);
  }, [scrollToPage]);

  useEffect(() => {
    if (carouselPaused || carouselHovered || carouselFocused || selectedTutorId || pageCount < 2) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;

    const timer = window.setInterval(() => {
      scrollToPage(activePageIndexRef.current + 1);
    }, 4500);

    return () => window.clearInterval(timer);
  }, [activePageIndex, carouselPaused, carouselHovered, carouselFocused, pageCount, scrollToPage, selectedTutorId]);

  return (
    <>
    <section className="relative mt-8 overflow-hidden rounded-[2rem] border border-[#e4d5c8] bg-[#fffaf4] p-5 shadow-[0_20px_60px_-38px_rgba(81,45,28,.6)] dark:border-[#2d3b52] dark:bg-[#0b172b] sm:p-8" aria-labelledby="course-tutors-heading">
      <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-rose-200/35 blur-3xl dark:bg-indigo-700/15" />
      <div className="relative flex flex-wrap items-end justify-between gap-5">
        <div className="max-w-2xl">
          <p className="inline-flex items-center gap-2 rounded-full border border-[#f0c8b9] bg-[#fff1eb] px-3 py-1.5 text-[11px] font-black uppercase tracking-[.16em] text-[#a34239] dark:border-[#633c4b] dark:bg-[#281a2c] dark:text-[#f3a5a5]">
            <FiStar className="fill-current" /> Đội ngũ gia sư MOLY
          </p>
          <h2 id="course-tutors-heading" className="mt-4 font-sans text-2xl font-black leading-tight text-[#1d2941] dark:text-[#f7e7d4] sm:text-3xl">
            Học cùng người hiểu bạn cần gì
          </h2>
          <p className="mt-3 text-sm leading-6 text-[#71665d] dark:text-slate-300 sm:text-base">
            Gặp gỡ các gia sư đồng hành cùng <span className="font-black text-[#a34239] dark:text-[#f3a5a5]">{courseTitle}</span>. Vuốt ngang để gặp thêm các thầy cô, rồi nhấn vào thẻ để xem profile chi tiết nha ✨ Cần tư vấn lớp và lộ trình phù hợp, nhắn Zalo MOLY: <span className="font-black text-[#a34239] dark:text-[#f3a5a5]">{MOLY_ZALO_DISPLAY}</span>.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <a href={MOLY_ZALO_URL} target="_blank" rel="noopener noreferrer" className="hidden items-center gap-2 rounded-full border border-[#d9c8b9] bg-white px-4 py-2.5 text-sm font-black text-[#6b493b] transition hover:border-[#a34239] hover:text-[#a34239] dark:border-[#40506a] dark:bg-[#101e33] dark:text-[#f1d6bc] dark:hover:border-[#e79a92] sm:inline-flex">
            <FiMessageCircle className="text-[#cf543f]" /> Đăng ký qua Zalo
          </a>
          <div className="inline-flex items-center rounded-full border border-[#d9c8b9] bg-white/85 p-1 shadow-sm dark:border-[#40506a] dark:bg-[#101e33]" aria-label="Điều khiển danh sách gia sư">
            <button type="button" onClick={() => scrollToPage(activePageIndex - 1)} aria-label="Xem nhóm gia sư trước" className="grid h-9 w-9 place-items-center rounded-full text-[#6b493b] transition hover:bg-[#fff1eb] hover:text-[#a34239] dark:text-[#f1d6bc] dark:hover:bg-[#192a42]">
              <FiChevronLeft className="h-5 w-5" />
            </button>
            <span className="min-w-11 text-center text-[11px] font-black tabular-nums text-[#8a6d5d] dark:text-slate-300">
              {activePageIndex + 1}/{pageCount}
            </span>
            <button type="button" onClick={() => scrollToPage(activePageIndex + 1)} aria-label="Xem nhóm gia sư tiếp theo" className="grid h-9 w-9 place-items-center rounded-full text-[#6b493b] transition hover:bg-[#fff1eb] hover:text-[#a34239] dark:text-[#f1d6bc] dark:hover:bg-[#192a42]">
              <FiChevronRight className="h-5 w-5" />
            </button>
            <button type="button" onClick={() => setCarouselPaused(paused => !paused)} aria-label={carouselPaused ? 'Tiếp tục tự động chuyển gia sư' : 'Tạm dừng tự động chuyển gia sư'} aria-pressed={carouselPaused} className="grid h-9 w-9 place-items-center rounded-full text-[#6b493b] transition hover:bg-[#fff1eb] hover:text-[#a34239] dark:text-[#f1d6bc] dark:hover:bg-[#192a42]">
              {carouselPaused ? <FiPlay className="h-4 w-4" /> : <FiPause className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

      <div
        ref={carouselRef}
        onScroll={syncActivePage}
        onMouseEnter={() => setCarouselHovered(true)}
        onMouseLeave={() => setCarouselHovered(false)}
        onFocusCapture={() => setCarouselFocused(true)}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setCarouselFocused(false);
        }}
        className="relative mt-7 flex h-[286px] snap-x snap-mandatory items-end gap-4 overflow-x-auto pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:h-[338px]"
        aria-label="Danh sách gia sư tự động chuyển"
      >
        {MOLY_TUTORS.map((tutor, index) => (
          <button
            type="button"
            key={tutor.id}
            data-tutor-index={index}
            onClick={() => setSelectedTutorId(tutor.id)}
            aria-label={`Xem hồ sơ giảng viên ${tutor.name}`}
            className={`group relative block h-[252px] min-w-0 shrink-0 basis-full overflow-hidden rounded-[1.35rem] bg-[#19233a] shadow-[0_10px_22px_rgba(0,0,0,.16)] transition duration-300 hover:-translate-y-1 hover:shadow-[0_18px_30px_rgba(0,0,0,.28)] sm:h-[300px] sm:basis-[calc((100%-2rem)/3)] ${index % tutorsPerPage === 0 ? 'snap-start' : ''}`}
            style={{
              clipPath: index % 2 === 0
                ? 'polygon(0 0, 100% 4%, 100% 100%, 0 100%)'
                : 'polygon(0 4%, 100% 0, 100% 100%, 0 100%)',
            }}
          >
            <TutorAvatarBackdrop tutor={tutor} index={index} />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />

            <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-[#202020]/90 px-2.5 py-1 text-[10px] font-black text-[#ffd23f] shadow-lg backdrop-blur">
              <FiCheck /> CSCA
            </span>

            <div className="absolute inset-x-0 bottom-0 p-4 pr-14 text-white">
              <p className="line-clamp-1 text-[9px] font-black uppercase tracking-[.12em] text-white/75">{tutor.role}</p>
              <h3 className="mt-1 line-clamp-2 font-sans text-lg font-black leading-tight drop-shadow">{tutor.name}</h3>
            </div>
          </button>
        ))}
      </div>

    </section>

    {selectedTutor && (
      <div className="fixed inset-0 z-[100] flex items-end bg-[#071228]/65 p-0 backdrop-blur-sm sm:items-center sm:justify-center sm:p-6" role="presentation" onMouseDown={() => setSelectedTutorId(null)}>
        <article
          role="dialog"
          aria-modal="true"
          aria-labelledby="tutor-profile-name"
          className="relative max-h-[92dvh] w-full overflow-y-auto rounded-t-[2rem] bg-[#fffaf4] shadow-2xl dark:bg-[#0b172b] sm:max-w-5xl sm:rounded-[2rem] lg:h-[min(720px,calc(100dvh-3rem))] lg:max-h-none lg:overflow-hidden"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <button type="button" onClick={() => setSelectedTutorId(null)} aria-label="Đóng hồ sơ giảng viên" className="absolute right-4 top-4 z-10 grid h-11 w-11 place-items-center rounded-full border border-white/30 bg-[#071228]/75 text-white backdrop-blur transition hover:bg-[#a34239]">
            <FiX className="h-5 w-5" />
          </button>

          <div className="grid lg:h-full lg:grid-cols-[minmax(280px,.82fr)_1.35fr]">
            <div className="relative min-h-[280px] overflow-hidden bg-[#18253d] lg:min-h-0">
              <TutorAvatarBackdrop tutor={selectedTutor} index={Math.max(0, MOLY_TUTORS.findIndex((t) => t.id === selectedTutor.id))} large />
              <div className="absolute inset-0 bg-gradient-to-t from-[#071228]/92 via-[#071228]/25 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-6 text-white sm:p-8">
                <p className="text-[11px] font-black uppercase tracking-[.15em] text-[#ffe2c4]">{selectedTutor.role}</p>
                <h3 id="tutor-profile-name" className="mt-2 font-sans text-3xl font-black leading-tight sm:text-4xl">{selectedTutor.name}</h3>
                <p className="mt-3 text-sm font-bold leading-6 text-white/85">“{selectedTutor.tagline}”</p>
              </div>
            </div>

            <div className="p-5 sm:p-6 lg:p-5">
              <p className="text-sm leading-6 text-[#61584f] dark:text-slate-300">{selectedTutor.bio}</p>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-[#eadbd0] bg-white/70 p-3.5 dark:border-[#35445b] dark:bg-[#101e33]">
                  <p className="inline-flex items-center gap-2 text-[11px] font-black uppercase tracking-[.12em] text-[#a34239] dark:text-[#f09a96]"><FiBookOpen /> Chuyên môn</p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {selectedTutor.subjects.map((subject) => <span key={subject} className="rounded-full bg-[#f5eee7] px-2.5 py-1 text-[11px] font-bold text-[#715b4e] dark:bg-[#192a42] dark:text-[#dfc6a9]">{subject}</span>)}
                  </div>
                  <p className="mt-3 text-xs font-bold text-[#453d37] dark:text-slate-200">Dạy bằng {selectedTutor.teachingLanguage} · {selectedTutor.experience}</p>
                </div>

                <div className="rounded-2xl border border-[#eadbd0] bg-white/70 p-3.5 dark:border-[#35445b] dark:bg-[#101e33]">
                  <p className="inline-flex items-center gap-2 text-[11px] font-black uppercase tracking-[.12em] text-[#a34239] dark:text-[#f09a96]"><FiAward /> Thành tích nổi bật</p>
                  <ul className="mt-2.5 space-y-1.5">
                    {selectedTutor.achievements.map((achievement) => <li key={achievement} className="flex gap-2 text-xs leading-5 text-[#61584f] dark:text-slate-300"><FiCheck className="mt-0.5 shrink-0 text-[#2d8a84]" /> {achievement}</li>)}
                  </ul>
                  {selectedTutor.proof && (
                    <a
                      href={selectedTutor.proof.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-[#d9c8b9] bg-white px-3 py-2 text-[11px] font-black text-[#a34239] transition hover:border-[#a34239] dark:border-[#40506a] dark:bg-[#192a42] dark:text-[#f3a5a5]"
                    >
                      <FiExternalLink /> {selectedTutor.proof.label}
                    </a>
                  )}
                </div>
              </div>

              <section className="mt-4">
                <p className="text-[11px] font-black uppercase tracking-[.12em] text-[#a34239] dark:text-[#f09a96]">Phong cách giảng dạy</p>
                <p className="mt-2 rounded-2xl border-l-4 border-[#d35b46] bg-[#fff1eb] px-4 py-2.5 text-xs leading-5 text-[#604a41] dark:bg-[#281a2c] dark:text-slate-200">{selectedTutor.teachingStyle}</p>
              </section>

              <section className="mt-4">
                <p className="text-[11px] font-black uppercase tracking-[.12em] text-[#a34239] dark:text-[#f09a96]">Khóa học online của giảng viên</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {selectedTutor.courses.map((course) => (
                    <div key={course.title} className="rounded-2xl border border-[#eadbd0] bg-white/70 p-3 dark:border-[#35445b] dark:bg-[#101e33]">
                      <p className="font-sans text-sm font-black text-[#1b2942] dark:text-[#f7e4cd]">{course.title}</p>
                      <p className="mt-1 text-[11px] leading-4 text-[#776d64] dark:text-slate-400">{course.detail}</p>
                    </div>
                  ))}
                </div>
              </section>

              <a href={MOLY_ZALO_URL} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#c9503e] px-5 py-3.5 text-sm font-black text-white shadow-lg shadow-rose-900/15 transition hover:bg-[#a83b35] sm:w-auto">
                <FiMessageCircle /> Đăng ký học cùng {selectedTutor.name} qua Zalo
              </a>
            </div>
          </div>
        </article>
      </div>
    )}
    </>
  );
}
