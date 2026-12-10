'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { FiArrowRight, FiAward, FiChevronLeft, FiChevronRight, FiTarget, FiTrendingUp } from 'react-icons/fi';
import { useLanguage } from '@/context/LanguageContext';
import type { SeasonalThemeId } from '@/lib/seasonal/seasonalThemes';
import ChristmasHeroOverlay from '@/components/seasonal/christmas/ChristmasHeroOverlay';
import ChristmasCountdownBadge from '@/components/seasonal/christmas/ChristmasCountdownBadge';

const SLIDE_COPY = [
  {
    id: 1,
    title: {
      vi: 'Du học Trung Quốc',
      en: 'Study in China',
      zh: '留学中国',
    },
    subtitle: {
      vi: 'Học bổng toàn phần tại các trường đại học hàng đầu thế giới',
      en: 'Full scholarships at leading universities around the world',
      zh: '世界一流大学全额奖学金机会',
    },
    badge: {
      vi: '95% đạt học bổng',
      en: '95% scholarship success',
      zh: '95%获得奖学金',
    },
    cta: {
      vi: 'Bắt đầu ôn thi',
      en: 'Start preparing',
      zh: '开始备考',
    },
    ctaHref: '/toan/de-mo-phong',
    icon: FiTarget,
    bgImage: '/images/du-hoc-trung-quoc-1200x799.jpg',
    accentColor: 'from-blue-500 to-indigo-600',
  },
  {
    id: 2,
    title: {
      vi: 'Trường top 100 Châu Á',
      en: 'Top 100 Asian universities',
      zh: '亚洲百强大学',
    },
    subtitle: {
      vi: 'Hàng trăm cơ hội học bổng từ các trường danh tiếng đang chờ bạn',
      en: 'Hundreds of scholarship opportunities from prestigious universities are waiting for you',
      zh: '众多名校奖学金机会正在等待你',
    },
    badge: {
      vi: 'Tương lai rộng mở',
      en: 'A broader future',
      zh: '更广阔的未来',
    },
    cta: {
      vi: 'Xem tài liệu',
      en: 'View materials',
      zh: '查看资料',
    },
    ctaHref: '/tailieu',
    icon: FiAward,
    bgImage: '/images/university-6699377_1920.jpg',
    accentColor: 'from-amber-500 to-orange-600',
  },
  {
    id: 3,
    title: {
      vi: 'Chinh phục CSCA 2026',
      en: 'Conquer CSCA 2026',
      zh: '攻克 CSCA 2026',
    },
    subtitle: {
      vi: 'Cùng hơn 10,000 học viên luyện thi mỗi ngày với hệ thống thông minh',
      en: 'Practice every day with 10,000+ students on an intelligent learning system',
      zh: '与超过10,000名学员一起使用智能系统每日备考',
    },
    badge: {
      vi: '10,000+ học viên',
      en: '10,000+ students',
      zh: '10,000+学员',
    },
    cta: {
      vi: 'Làm đề thử ngay',
      en: 'Try an exam now',
      zh: '立即试做',
    },
    ctaHref: '/de-mo-phong',
    icon: FiTrendingUp,
    bgImage: '/images/pexels-markus-winkler-1430818-30855414.jpg',
    accentColor: 'from-emerald-500 to-teal-600',
  },
  {
    id: 4,
    title: {
      vi: 'Đại học Nhân Dân Trung Quốc',
      en: 'Renmin University of China',
      zh: '中国人民大学',
    },
    subtitle: {
      vi: 'Môi trường học tập hiện đại, chất lượng quốc tế thuộc nhóm Top 1% thế giới',
      en: 'A modern learning environment with international quality in the global Top 1%',
      zh: '现代化学习环境，国际化教育质量位居全球前1%',
    },
    badge: {
      vi: 'Top 1% thế giới',
      en: 'Global Top 1%',
      zh: '全球前1%',
    },
    cta: {
      vi: 'Lộ trình học của tôi',
      en: 'My study roadmap',
      zh: '我的学习路径',
    },
    ctaHref: '/lo-trinh',
    icon: FiAward,
    bgImage: '/images/h-nhan-dan.jpg',
    accentColor: 'from-rose-500 to-pink-600',
  },
  {
    id: 5,
    title: {
      vi: 'Trạm Động Lực & Phòng Học 24/7',
      en: 'Study Station & Motivation Room',
      zh: '自习动力站与全天候自习室',
    },
    subtitle: {
      vi: 'Không gian học tập ảo chuẩn TikTok — Bật cam, giữ kỷ luật và bứt phá mục tiêu cùng cộng đồng CSCA',
      en: 'TikTok-style virtual study space — Keep discipline, hit daily goals with CSCA community',
      zh: 'TikTok风格沉浸式自习室 — 保持自律，与CSCA社群共同冲刺目标',
    },
    badge: {
      vi: '🔥 Không gian học tập 24/7',
      en: '🔥 24/7 Study Space',
      zh: '🔥 24/7 全天候自习空间',
    },
    cta: {
      vi: 'Vào Trạm Động Lực',
      en: 'Enter Study Station',
      zh: '进入自习动力站',
    },
    ctaHref: '/tram-dong-luc',
    icon: FiTarget,
    bgImage: '/images/pexels-markus-winkler-1430818-30855414.jpg',
    accentColor: 'from-rose-500 to-amber-500',
  },
];

const BANNER_IMAGES = [
  { src: '/images/banner/campus-01.jpg', objectPosition: 'center 48%', accentColor: 'from-amber-500 to-red-600' },
  { src: '/images/banner/campus-02.jpg', objectPosition: '65% center', accentColor: 'from-sky-500 to-cyan-600' },
  { src: '/images/banner/campus-03.jpg', objectPosition: 'center center', accentColor: 'from-emerald-500 to-lime-600' },
  { src: '/images/banner/campus-04.jpg', objectPosition: 'center 45%', accentColor: 'from-pink-400 to-rose-600' },
  { src: '/images/banner/campus-05.jpg', objectPosition: 'center 45%', accentColor: 'from-cyan-500 to-teal-600' },
  { src: '/images/banner/campus-06.jpg', objectPosition: 'center center', accentColor: 'from-rose-400 to-orange-500' },
  { src: '/images/banner/campus-07.jpg', objectPosition: 'center center', accentColor: 'from-green-500 to-emerald-600' },
  { src: '/images/banner/campus-08.jpg', objectPosition: 'center 54%', accentColor: 'from-yellow-400 to-emerald-600' },
  { src: '/images/banner/campus-09.jpg', objectPosition: 'center 47%', accentColor: 'from-violet-500 to-rose-500' },
  { src: '/images/banner/campus-10.jpg', objectPosition: 'center center', accentColor: 'from-blue-400 to-slate-600' },
  { src: '/images/banner/campus-11.jpg', objectPosition: 'center center', accentColor: 'from-amber-400 to-green-600' },
  { src: '/images/banner/campus-12.jpg', objectPosition: 'center center', accentColor: 'from-orange-400 to-emerald-600' },
  { src: '/images/banner/campus-13.jpg', objectPosition: 'center center', accentColor: 'from-lime-500 to-stone-600' },
  { src: '/images/banner/campus-14.jpg', objectPosition: 'center center', accentColor: 'from-yellow-400 to-red-600' },
];

const SLIDES = BANNER_IMAGES.map((image, index) => ({
  ...SLIDE_COPY[index % SLIDE_COPY.length],
  id: index + 1,
  bgImage: image.src,
  objectPosition: image.objectPosition,
  accentColor: image.accentColor,
}));

export default function Banner({ seasonalTheme = 'none' }: { seasonalTheme?: SeasonalThemeId }) {
  const { t, pick } = useLanguage();
  const isChristmas = seasonalTheme === 'christmas';
  const [current, setCurrent] = useState(0);
  const [previous, setPrevious] = useState<number | null>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [isTouch, setIsTouch] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const transitionRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentRef = useRef(0);

  const commitSlide = (index: number) => {
    const next = (index + SLIDES.length) % SLIDES.length;
    if (next === currentRef.current) return;

    setPrevious(currentRef.current);
    currentRef.current = next;
    setCurrent(next);

    if (transitionRef.current) clearTimeout(transitionRef.current);
    transitionRef.current = setTimeout(() => setPrevious(null), 800);
  };

  const startTimer = () => {
    timerRef.current = setInterval(() => {
      commitSlide(currentRef.current + 1);
    }, 5000);
  };

  useEffect(() => {
    startTimer();
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (transitionRef.current) clearTimeout(transitionRef.current);
    };
  }, []);

  useEffect(() => {
    [current, current + 1, current - 1].forEach((index) => {
      const slideToPreload = SLIDES[(index + SLIDES.length) % SLIDES.length];
      const image = new window.Image();
      image.src = slideToPreload.bgImage;
    });
  }, [current]);

  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)');
    setIsTouch(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setIsTouch(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const slide = SLIDES[current];
  const Icon = slide.icon;
  const showArrows = isHovered || isTouch;

  const go = (dir: number) => {
    if (timerRef.current) clearInterval(timerRef.current);
    commitSlide(currentRef.current + dir);
    startTimer();
  };

  const goTo = (index: number) => {
    if (timerRef.current) clearInterval(timerRef.current);
    commitSlide(index);
    startTimer();
  };

  return (
    <div
      className={`relative w-full overflow-hidden ${isChristmas ? 'h-[calc(100svh-72px)] min-h-[520px] xl:h-[calc(100svh-104px)] max-h-[820px]' : ''}`}
      style={isChristmas ? undefined : { height: 'calc(100svh - 68px)', minHeight: '480px' }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {[previous, current].filter((index, position, indexes): index is number => index !== null && indexes.indexOf(index) === position).map((index) => {
        const item = SLIDES[index];
        const isActive = index === current;

        return (
          <div
            key={item.id}
            className={`absolute inset-0 transition-opacity duration-500 ease-out ${isActive ? 'z-[1] opacity-100' : 'z-0 opacity-0'}`}
          >
            <Image
              src={item.bgImage}
              alt={pick(item.title)}
              fill
              priority={index === 0}
              quality={90}
              sizes="100vw"
              className="object-cover"
              style={{ objectPosition: item.objectPosition }}
            />
            <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/50 to-black/10" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
            <div className={`absolute inset-0 bg-gradient-to-br ${item.accentColor} opacity-[0.08]`} />
          </div>
        );
      })}

      <div className={`relative z-[16] flex h-full items-center ${isChristmas ? 'pb-16 sm:pb-20' : ''}`}>
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-8 md:px-12 lg:px-16">
          <div className={`${isChristmas ? 'max-w-2xl lg:max-w-[60%]' : 'max-w-3xl'} opacity-100 transition-all delay-100 duration-700`}>
            <div className="mb-5 flex flex-wrap items-center gap-2.5 sm:mb-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/15 px-4 py-2 backdrop-blur-md sm:px-5">
                <Icon className="text-white" size={15} />
                <span className="text-xs font-semibold text-white sm:text-sm">{pick(slide.badge)}</span>
              </div>
              {isChristmas && <ChristmasCountdownBadge />}
            </div>

            <h1 className="mb-4 text-2xl font-black leading-tight tracking-tight text-white xs:text-3xl sm:text-4xl md:mb-5 md:text-5xl lg:text-6xl">
              {pick(slide.title)}
            </h1>

            <p className="mb-6 text-base font-light leading-relaxed text-white/80 sm:text-lg md:mb-8 md:text-xl">
              {pick(slide.subtitle)}
            </p>

            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              <Link
                href={slide.ctaHref}
                className={`flex items-center gap-2 whitespace-nowrap rounded-xl bg-white text-sm font-bold text-gray-900 shadow-2xl transition-all hover:scale-105 hover:bg-gray-100 active:scale-95 sm:text-base ${isChristmas ? 'px-5 py-3 sm:px-6 sm:py-3.5' : 'px-6 py-3 sm:px-8 sm:py-4'}`}
              >
                {pick(slide.cta)} <FiArrowRight size={18} />
              </Link>
              <Link
                href="/tram-dong-luc"
                className={`group flex items-center gap-2 whitespace-nowrap rounded-xl border border-amber-400/60 bg-gradient-to-r from-amber-500/25 to-orange-500/25 text-sm font-bold text-white shadow-xl backdrop-blur-md transition-all hover:scale-105 hover:from-amber-500/40 hover:to-orange-500/40 active:scale-95 sm:text-base ${isChristmas ? 'px-4 py-3 sm:px-5 sm:py-3.5' : 'px-5 py-3 sm:px-6 sm:py-4'}`}
              >
                <span className="relative flex h-2 w-2">
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-400" />
                </span>
                <span>Trạm Động Lực</span>

              </Link>
              <Link
                href="/register"
                className={`flex items-center gap-2 whitespace-nowrap rounded-xl border border-white/40 bg-white/10 text-sm font-semibold text-white backdrop-blur-sm transition-all hover:bg-white/20 sm:text-base ${isChristmas ? 'px-5 py-3 sm:px-6 sm:py-3.5' : 'px-6 py-3 sm:px-8 sm:py-4'}`}
              >
                {t('home.hero.signup')}
              </Link>
            </div>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => go(-1)}
        className={`absolute left-4 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-white/15 backdrop-blur-md transition-all hover:bg-white/30 sm:left-5 sm:h-12 sm:w-12 ${showArrows ? 'opacity-100' : 'opacity-0'}`}
        aria-label="Previous slide"
      >
        <FiChevronLeft className="text-white" size={22} />
      </button>
      <button
        type="button"
        onClick={() => go(1)}
        className={`absolute right-4 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-white/15 backdrop-blur-md transition-all hover:bg-white/30 sm:right-5 sm:h-12 sm:w-12 ${showArrows ? 'opacity-100' : 'opacity-0'}`}
        aria-label="Next slide"
      >
        <FiChevronRight className="text-white" size={22} />
      </button>

      <div className={`absolute ${isChristmas ? 'bottom-16 sm:bottom-[4.5rem]' : 'bottom-8'} left-1/2 z-20 flex max-w-[calc(100%-7rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 sm:gap-3`}>
        {SLIDES.map((item, index) => (
          <button
            key={item.id}
            type="button"
            onClick={() => goTo(index)}
            className={`rounded-full transition-all duration-300 ${
              index === current ? 'h-2.5 w-8 bg-white' : 'h-2.5 w-2.5 bg-white/45 hover:bg-white/70'
            }`}
            aria-label={`Slide ${index + 1}`}
          />
        ))}
      </div>
      {!isChristmas && (
        <div className="absolute bottom-8 right-8 z-20 hidden font-mono text-sm text-white/50 sm:block">
          {String(current + 1).padStart(2, '0')} / {String(SLIDES.length).padStart(2, '0')}
        </div>
      )}

      {isChristmas ? (
        <ChristmasHeroOverlay />
      ) : (
        <div className="pointer-events-none absolute bottom-0 left-0 right-0 z-10">
          <svg viewBox="0 0 1440 60" fill="none" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none" className="block h-16 w-full">
            <path
              d="M0,40 C360,80 1080,0 1440,40 L1440,60 L0,60 Z"
              className="fill-white transition-colors dark:fill-gray-900"
            />
          </svg>
        </div>
      )}
    </div>
  );
}
