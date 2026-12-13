'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import ChristmasSnowfall from './ChristmasSnowfall';
import ChristmasHangingOrnaments from './ChristmasHangingOrnaments';
import ChristmasSantaSleigh from './ChristmasSantaSleigh';
import ChristmasSnowPiles from './ChristmasSnowPiles';

const FESTIVE_BOKEH = [
  { left: '12%', top: '26%', size: 22, color: 'rgba(253, 224, 71, 0.28)', duration: '7.2s', delay: '-1s' },
  { left: '28%', top: '68%', size: 16, color: 'rgba(186, 230, 253, 0.25)', duration: '8.4s', delay: '-3s' },
  { left: '46%', top: '18%', size: 26, color: 'rgba(251, 191, 36, 0.22)', duration: '9.1s', delay: '-4.2s' },
  { left: '58%', top: '64%', size: 18, color: 'rgba(248, 113, 113, 0.22)', duration: '7.8s', delay: '-2.1s' },
  { left: '72%', top: '22%', size: 20, color: 'rgba(254, 240, 138, 0.28)', duration: '6.8s', delay: '-0.5s' },
  { left: '84%', top: '42%', size: 15, color: 'rgba(167, 243, 208, 0.24)', duration: '8.8s', delay: '-5s' },
  { left: '38%', top: '44%', size: 14, color: 'rgba(255, 251, 235, 0.24)', duration: '7.5s', delay: '-2.6s' },
] as const;

const TREE_SPARKLES = [
  { left: '63.0%', top: '7.5%', size: 38, delay: '0s', isStar: true },
  { left: '61.5%', top: '24%', size: 15, delay: '0.4s', isStar: false },
  { left: '67.5%', top: '31%', size: 16, delay: '1.2s', isStar: false },
  { left: '57.5%', top: '39%', size: 14, delay: '2.0s', isStar: false },
  { left: '72.0%', top: '44%', size: 16, delay: '0.8s', isStar: false },
  { left: '63.5%', top: '50%', size: 15, delay: '1.7s', isStar: false },
  { left: '55.5%', top: '57%', size: 14, delay: '2.4s', isStar: false },
  { left: '76.5%', top: '56%', size: 16, delay: '0.2s', isStar: false },
  { left: '67.0%', top: '63%', size: 15, delay: '1.5s', isStar: false },
  { left: '59.0%', top: '68%', size: 13, delay: '2.1s', isStar: false },
  { left: '74.5%', top: '69%', size: 14, delay: '0.9s', isStar: false },
] as const;

const MAGIC_MOTES = [
  { left: '19%', bottom: '28%', size: 5, duration: '4.8s', delay: '0s' },
  { left: '34%', bottom: '36%', size: 4, duration: '5.6s', delay: '-1.4s' },
  { left: '48%', bottom: '22%', size: 5, duration: '5.1s', delay: '-2.8s' },
  { left: '62%', bottom: '32%', size: 4, duration: '6.0s', delay: '-0.9s' },
  { left: '76%', bottom: '25%', size: 5, duration: '4.6s', delay: '-3.1s' },
  { left: '84%', bottom: '34%', size: 4, duration: '5.4s', delay: '-2.0s' },
  { left: '26%', bottom: '48%', size: 4, duration: '5.8s', delay: '-4.0s' },
] as const;

const SANTA_WISHES = [
  'Ho Ho Ho! Chúc bạn đỗ Học bổng CSC! 🎄✨',
  'Giáng Sinh ấm áp — CSCA điểm thật cao nhé! ⭐',
  'Mỗi ngày tiến bộ một chút, học bổng đang chờ bạn! 🎁',
  'Merry Christmas cùng Moly CSCA! ❄️🎅',
] as const;

interface MagicBurstParticle {
  id: number;
  dx: number;
  dy: number;
  rotate: number;
  scale: number;
  glyph: string;
}

const BURST_GLYPHS = ['✨', '❄️', '⭐', '🎄', '✨', '❄️', '⭐', '🎁'] as const;

/**
 * Christmas Hero Overlay — sits organically over the campus Banner carousel:
 * - Multi-depth 60fps drifting snowfall canvas
 * - Lush 3D crimson velvet corner ribbon & bow (top-left)
 * - Sweeping winter snowdrift & curved crimson velvet ribbon along the bottom edge
 * - High-craft 3D-rendered Santa Claus + lit Christmas tree + vintage lanterns + gift boxes
 *   with living breathing motion, rising magic stardust, twinkling tree lights, warm candle
 *   flicker, 3D mouse parallax tilt, and interactive click/hover holiday wishes & sparkle burst!
 */
export default function ChristmasHeroOverlay() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, tx: 0, ty: 0 });
  const [isSantaHovered, setIsSantaHovered] = useState(false);
  const [isCheering, setIsCheering] = useState(false);
  const [wishIndex, setWishIndex] = useState(0);
  const [showWish, setShowWish] = useState(false);
  const [bursts, setBursts] = useState<MagicBurstParticle[]>([]);
  const wishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cheerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const burstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const burstSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      if (wishTimerRef.current) clearTimeout(wishTimerRef.current);
      if (cheerTimerRef.current) clearTimeout(cheerTimerRef.current);
      if (burstTimerRef.current) clearTimeout(burstTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
    if (prefersReducedMotion || isCoarsePointer) return;

    const parent = containerRef.current?.parentElement;
    if (!parent) return;

    let rafId = 0;
    const onMove = (event: MouseEvent) => {
      const rect = parent.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = (event.clientX - rect.left) / rect.width - 0.5;
      const ny = (event.clientY - rect.top) / rect.height - 0.5;

      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        setTilt({
          rx: -ny * 4.5,
          ry: nx * 5.8,
          tx: -nx * 8,
          ty: -ny * 4.5,
        });
      });
    };

    const onLeave = () => {
      window.cancelAnimationFrame(rafId);
      setTilt({ rx: 0, ry: 0, tx: 0, ty: 0 });
    };

    parent.addEventListener('mousemove', onMove, { passive: true });
    parent.addEventListener('mouseleave', onLeave);
    return () => {
      window.cancelAnimationFrame(rafId);
      parent.removeEventListener('mousemove', onMove);
      parent.removeEventListener('mouseleave', onLeave);
    };
  }, []);

  const triggerSantaCheer = () => {
    setIsCheering(false);
    // Trigger fresh hop animation on next frame
    window.requestAnimationFrame(() => setIsCheering(true));

    if (cheerTimerRef.current) clearTimeout(cheerTimerRef.current);
    cheerTimerRef.current = setTimeout(() => setIsCheering(false), 780);

    setWishIndex((prev) => (showWish ? (prev + 1) % SANTA_WISHES.length : prev));
    setShowWish(true);
    if (wishTimerRef.current) clearTimeout(wishTimerRef.current);
    wishTimerRef.current = setTimeout(() => setShowWish(false), 4500);

    // Spawn 12 festive golden stars / snowflakes bursting gently from Santa's waving hand
    const batchBase = ++burstSeqRef.current * 100;
    const nextParticles: MagicBurstParticle[] = Array.from({ length: 12 }, (_, idx) => {
      const angle = (-150 + idx * 24 + (Math.random() * 14 - 7)) * (Math.PI / 180);
      const dist = 54 + Math.random() * 68;
      return {
        id: batchBase + idx,
        dx: Math.cos(angle) * dist,
        dy: Math.sin(angle) * dist - 18,
        rotate: -45 + Math.random() * 90,
        scale: 0.78 + Math.random() * 0.55,
        glyph: BURST_GLYPHS[idx % BURST_GLYPHS.length],
      };
    });
    setBursts(nextParticles);
    if (burstTimerRef.current) clearTimeout(burstTimerRef.current);
    burstTimerRef.current = setTimeout(() => setBursts([]), 1050);
  };

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      {/* Warm winter-night festive vignette + subtle animated northern aurora shimmer */}
      <div
        className="absolute inset-0 z-[10]"
        style={{
          background:
            'radial-gradient(ellipse at 50% 0%, rgba(10, 18, 42, 0.34) 0%, transparent 56%), radial-gradient(ellipse at 84% 84%, rgba(251, 191, 36, 0.3) 0%, rgba(185, 28, 28, 0.14) 38%, transparent 72%), radial-gradient(ellipse at 14% 88%, rgba(125, 211, 252, 0.22) 0%, transparent 52%)',
        }}
      />
      <div
        className="xmas-aurora-ribbon pointer-events-none absolute -inset-x-[15%] -top-10 z-[10] hidden h-[54%] md:block"
        style={{
          background:
            'linear-gradient(108deg, transparent 12%, rgba(56, 189, 248, 0.16) 32%, rgba(253, 224, 71, 0.14) 52%, rgba(52, 211, 153, 0.14) 70%, transparent 88%)',
          filter: 'blur(34px)',
          mixBlendMode: 'screen',
        }}
      />

      {/* Floating warm holiday bokeh lights across the banner (desktop only to keep mobile GPU light) */}
      <div className="pointer-events-none absolute inset-0 z-[11] hidden overflow-hidden md:block">
        {FESTIVE_BOKEH.map((orb, idx) => (
          <span
            key={idx}
            className="xmas-bokeh-float absolute rounded-full"
            style={{
              left: orb.left,
              top: orb.top,
              width: `${orb.size}px`,
              height: `${orb.size}px`,
              background: `radial-gradient(circle, ${orb.color} 0%, transparent 72%)`,
              filter: 'blur(2px)',
              animationDuration: orb.duration,
              animationDelay: orb.delay,
            }}
          />
        ))}
      </div>

      {/* Crisp 60fps drifting snowfall canvas */}
      <ChristmasSnowfall count={156} />

      {/* Vivid Santa sleigh & galloping reindeer gliding across the upper sky */}
      <ChristmasSantaSleigh />

      {/* Top-Left 3D Crimson Velvet Ribbon & Bow with gentle breeze sway */}
      <div className="xmas-bow-sway absolute -left-2 -top-2 z-[14] w-[140px] sm:w-[195px] md:w-[235px] lg:w-[275px] xl:w-[305px]">
        <Image
          src="/images/seasonal/christmas/top-left-ribbon.webp"
          alt=""
          width={519}
          height={529}
          priority
          unoptimized
          className="block h-auto w-full object-contain drop-shadow-[0_14px_24px_rgba(0,0,0,0.48)]"
        />
      </div>

      {/* Top-Right swaying glossy Christmas baubles & crystal snowflake */}
      <ChristmasHangingOrnaments />

      {/* Dynamic random snowdrifts accumulating from falling snow and melting smoothly */}
      <ChristmasSnowPiles />

      {/* Bottom Sweeping Snowdrift & Flowing Crimson Velvet Ribbon */}
      <div className="absolute inset-x-0 bottom-0 z-[13] w-full">
        <svg
          viewBox="0 0 1440 150"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          preserveAspectRatio="none"
          className="block h-[76px] w-full sm:h-[98px] md:h-[116px] lg:h-[128px]"
        >
          <defs>
            <linearGradient id="xmasSnowBack" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.96" />
              <stop offset="55%" stopColor="#e8eef7" stopOpacity="0.98" />
              <stop offset="100%" stopColor="#cfdbe9" stopOpacity="1" />
            </linearGradient>
            <linearGradient id="xmasSnowFront" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.98" />
              <stop offset="100%" stopColor="#e2eaf4" stopOpacity="1" />
            </linearGradient>
            <linearGradient id="xmasRibbonMain" x1="0%" y1="0%" x2="100%" y2="12%">
              <stop offset="0%" stopColor="#7f0915" />
              <stop offset="20%" stopColor="#b91122" />
              <stop offset="44%" stopColor="#7c0713" />
              <stop offset="68%" stopColor="#c81629" />
              <stop offset="86%" stopColor="#8d0b19" />
              <stop offset="100%" stopColor="#5e050e" />
            </linearGradient>
            <linearGradient id="xmasRibbonGold" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#d9a13b" />
              <stop offset="30%" stopColor="#fce29a" />
              <stop offset="60%" stopColor="#c5892a" />
              <stop offset="85%" stopColor="#fde6a4" />
              <stop offset="100%" stopColor="#b87c22" />
            </linearGradient>
            <filter id="xmasRibbonShadow" x="-5%" y="-25%" width="110%" height="170%">
              <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#180205" floodOpacity="0.42" />
            </filter>
          </defs>

          {/* Back snowdrift hill rising softly toward the right where Santa & Tree stand */}
          <path
            d="M 0 112 C 210 74, 410 132, 690 106 C 920 84, 1105 40, 1295 44 C 1368 46, 1412 58, 1440 66 L 1440 150 L 0 150 Z"
            fill="url(#xmasSnowBack)"
          />

          {/* Subtle golden bounce-light on right snow mound beneath tree & lanterns */}
          <ellipse cx="1185" cy="96" rx="235" ry="38" fill="#fde68a" fillOpacity="0.22" />

          {/* Sweeping 3D crimson velvet ribbon draping across bottom-left to bottom-right */}
          <g filter="url(#xmasRibbonShadow)">
            <path
              d="M -12 54 C 115 92, 232 138, 415 124 C 585 111, 705 70, 895 104 C 1030 128, 1185 138, 1452 72 L 1452 108 C 1188 156, 1020 154, 882 132 C 700 103, 588 139, 412 148 C 220 158, 105 118, -12 88 Z"
              fill="url(#xmasRibbonMain)"
            />
            <path
              d="M -12 58 C 115 96, 232 141, 415 128 C 585 115, 705 74, 895 108 C 1030 132, 1185 142, 1452 76"
              stroke="#ff9aa4"
              strokeOpacity="0.24"
              strokeWidth="4.5"
              fill="none"
            />
            <path
              d="M -12 55 C 115 93, 232 139, 415 125 C 585 112, 705 71, 895 105 C 1030 129, 1185 139, 1452 73"
              stroke="url(#xmasRibbonGold)"
              strokeWidth="2.2"
              fill="none"
            />
            <path
              d="M -12 87 C 105 117, 220 157, 412 147 C 588 138, 700 102, 882 131 C 1020 153, 1188 155, 1452 107"
              stroke="url(#xmasRibbonGold)"
              strokeWidth="2.1"
              fill="none"
            />
          </g>

          {/* Foreground snow lip softening the seam into the page background */}
          <path
            d="M 0 132 C 310 150, 560 122, 845 138 C 1120 152, 1295 126, 1440 134 L 1440 150 L 0 150 Z"
            fill="url(#xmasSnowFront)"
            fillOpacity="0.72"
          />
          <path
            d="M 0 144 C 360 150, 1080 138, 1440 144 L 1440 150 L 0 150 Z"
            className="fill-white transition-colors dark:fill-gray-900"
          />
        </svg>
      </div>

      {/* Bottom-Right Interactive 3D Santa Claus + Glowing Christmas Tree + Lanterns + Gifts */}
      <div
        className="pointer-events-auto absolute bottom-[12px] right-2 z-[15] hidden cursor-pointer sm:block sm:w-[300px] md:bottom-[16px] md:right-4 md:w-[390px] lg:bottom-[20px] lg:right-6 lg:w-[475px] xl:bottom-[22px] xl:right-10 xl:w-[545px] 2xl:right-14 2xl:w-[605px]"
        style={{ perspective: '1100px' }}
        onMouseEnter={() => setIsSantaHovered(true)}
        onMouseLeave={() => setIsSantaHovered(false)}
        onClick={triggerSantaCheer}
        title="Nhấn vào Ông già Noel để nhận lời chúc Giáng Sinh!"
      >
        {/* Interactive frosted-glass festive greeting bubble above Santa */}
        <div
          className={`pointer-events-none absolute -top-2 left-[4%] z-[25] max-w-[235px] -translate-y-1/2 rounded-2xl border border-amber-200/70 bg-[#11192e]/88 px-3.5 py-2 text-xs font-semibold leading-snug text-amber-50 shadow-[0_12px_30px_rgba(0,0,0,0.45)] backdrop-blur-md transition-all duration-300 lg:left-[2%] lg:max-w-[260px] lg:text-[13px] ${
            showWish || isSantaHovered
              ? 'translate-y-0 scale-100 opacity-100'
              : 'translate-y-2 scale-95 opacity-0'
          }`}
        >
          <span className="block">{SANTA_WISHES[wishIndex]}</span>
          <span className="mt-0.5 block text-[10px] font-medium text-amber-300/80">
            {showWish ? 'Bấm tiếp để đổi lời chúc ✨' : 'Bấm vào Ông già Noel nhận quà chúc 🎅'}
          </span>
          {/* Speech bubble tail pointing down toward Santa */}
          <span className="absolute -bottom-1.5 left-10 h-3 w-3 rotate-45 border-b border-r border-amber-200/70 bg-[#11192e]/90" />
        </div>

        {/* Click magic burst particles popping from Santa's waving hand */}
        {bursts.length > 0 && (
          <div className="pointer-events-none absolute left-[24%] top-[32%] z-[24]">
            {bursts.map((p) => (
              <span
                key={p.id}
                className="xmas-magic-burst absolute left-0 top-0 text-base sm:text-lg"
                style={
                  {
                    '--dx': `${p.dx.toFixed(1)}px`,
                    '--dy': `${p.dy.toFixed(1)}px`,
                    '--rot': `${p.rotate.toFixed(0)}deg`,
                    '--sc': p.scale.toFixed(2),
                  } as React.CSSProperties
                }
              >
                {p.glyph}
              </span>
            ))}
          </div>
        )}

        {/* 3D parallax wrapper */}
        <div
          className="relative transition-transform duration-300 ease-out will-change-transform"
          style={{
            transform: `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg) translate3d(${tilt.tx.toFixed(1)}px, ${tilt.ty.toFixed(1)}px, 0) scale(${isSantaHovered ? 1.03 : 1})`,
            transformStyle: 'preserve-3d',
          }}
        >
          {/* Living gentle sway + joyful cheer hop on click */}
          <div className={`xmas-diorama-alive relative ${isCheering ? 'xmas-santa-cheer' : ''}`}>
            {/* Soft golden magic aura behind Santa & Tree that brightens on hover */}
            <div
              className={`pointer-events-none absolute inset-[8%] z-[0] rounded-full transition-opacity duration-500 ${
                isSantaHovered ? 'opacity-95' : 'opacity-55'
              }`}
              style={{
                background:
                  'radial-gradient(circle at 52% 56%, rgba(253, 224, 71, 0.34) 0%, rgba(245, 158, 11, 0.14) 48%, transparent 74%)',
                filter: 'blur(18px)',
              }}
            />

            {/* Living lantern candlelight glow — Left lantern */}
            <div
              className="xmas-lantern-pulse pointer-events-none absolute z-[1] rounded-full"
              style={{
                left: '11%',
                bottom: '13%',
                width: '15%',
                height: '17%',
                background:
                  'radial-gradient(circle, rgba(255, 246, 196, 0.85) 0%, rgba(251, 191, 36, 0.42) 45%, transparent 76%)',
                filter: 'blur(7px)',
              }}
            />

            {/* Living lantern candlelight glow — Right lantern */}
            <div
              className="xmas-lantern-pulse-alt pointer-events-none absolute z-[1] rounded-full"
              style={{
                right: '9%',
                bottom: '15%',
                width: '15%',
                height: '17%',
                background:
                  'radial-gradient(circle, rgba(255, 246, 196, 0.85) 0%, rgba(251, 191, 36, 0.42) 45%, transparent 76%)',
                filter: 'blur(7px)',
              }}
            />

            {/* Main 3D-rendered Santa + Christmas Tree + Lanterns + Gifts diorama */}
            <Image
              src="/images/seasonal/christmas/santa-tree-scene.webp"
              alt="Ông già Noel và cây thông Giáng Sinh 3D"
              width={920}
              height={784}
              priority
              unoptimized
              className="relative z-[2] block h-auto w-full object-contain drop-shadow-[0_16px_28px_rgba(0,0,0,0.45)]"
            />

            {/* Twinkling star topper + fairy lights on the Christmas tree */}
            <div className="pointer-events-none absolute inset-0 z-[3]">
              {TREE_SPARKLES.map((sp, i) => (
                <span
                  key={i}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full ${
                    sp.isStar ? 'xmas-topper-star' : 'xmas-tree-sparkle'
                  }`}
                  style={{
                    left: sp.left,
                    top: sp.top,
                    width: `${sp.size}px`,
                    height: `${sp.size}px`,
                    animationDelay: sp.delay,
                    background: sp.isStar
                      ? 'radial-gradient(circle, rgba(255, 255, 238, 1) 0%, rgba(253, 224, 71, 0.72) 32%, rgba(245, 158, 11, 0.18) 62%, transparent 78%)'
                      : 'radial-gradient(circle, rgba(255, 253, 230, 0.98) 0%, rgba(253, 224, 71, 0.56) 38%, transparent 74%)',
                    mixBlendMode: 'screen',
                  }}
                />
              ))}
            </div>

            {/* Rising warm golden Christmas stardust motes floating lazily around Santa & Tree */}
            <div className="pointer-events-none absolute inset-0 z-[4] overflow-hidden">
              {MAGIC_MOTES.map((mote, i) => (
                <span
                  key={i}
                  className="xmas-magic-mote absolute rounded-full"
                  style={{
                    left: mote.left,
                    bottom: mote.bottom,
                    width: `${mote.size}px`,
                    height: `${mote.size}px`,
                    animationDuration: mote.duration,
                    animationDelay: mote.delay,
                    background:
                      'radial-gradient(circle, #fffef0 0%, #fde047 55%, rgba(245, 158, 11, 0) 100%)',
                    boxShadow: '0 0 8px rgba(253, 224, 71, 0.85)',
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      <style jsx global>{`
        .xmas-aurora-ribbon {
          animation: xmas-aurora-drift 13s ease-in-out infinite;
          will-change: transform, opacity;
        }
        .xmas-bokeh-float {
          animation: xmas-bokeh-drift ease-in-out infinite;
          will-change: transform, opacity;
        }
        .xmas-bow-sway {
          transform-origin: 18% 12%;
          animation: xmas-bow-gentle 5.8s ease-in-out infinite;
        }
        .xmas-diorama-alive {
          transform-origin: center 92%;
          animation: xmas-santa-idle 5.4s ease-in-out infinite;
        }
        .xmas-santa-cheer {
          animation: xmas-santa-hop 0.76s cubic-bezier(0.22, 1.28, 0.36, 1) !important;
        }
        .xmas-lantern-pulse {
          animation: xmas-candle-flicker 2.6s ease-in-out infinite;
        }
        .xmas-lantern-pulse-alt {
          animation: xmas-candle-flicker 3.1s ease-in-out 0.85s infinite;
        }
        .xmas-topper-star {
          animation: xmas-topper-pulse 2.8s ease-in-out infinite;
        }
        .xmas-tree-sparkle {
          animation: xmas-star-twinkle 2.9s ease-in-out infinite;
        }
        .xmas-magic-mote {
          animation: xmas-mote-rise linear infinite;
          will-change: transform, opacity;
        }
        .xmas-magic-burst {
          animation: xmas-burst-pop 0.98s cubic-bezier(0.16, 1, 0.3, 1) forwards;
          will-change: transform, opacity;
        }
        @keyframes xmas-santa-idle {
          0%, 100% {
            transform: translateY(0px) rotate(0deg);
            filter: drop-shadow(0 0 12px rgba(251, 191, 36, 0.14));
          }
          33% {
            transform: translateY(-4px) rotate(-0.65deg);
            filter: drop-shadow(0 0 20px rgba(251, 191, 36, 0.24));
          }
          66% {
            transform: translateY(-2px) rotate(0.65deg);
            filter: drop-shadow(0 0 17px rgba(251, 191, 36, 0.2));
          }
        }
        @keyframes xmas-santa-hop {
          0% {
            transform: translateY(0) scale(1, 1) rotate(0deg);
          }
          18% {
            transform: translateY(3px) scale(1.04, 0.95) rotate(-1.5deg);
          }
          48% {
            transform: translateY(-16px) scale(0.98, 1.04) rotate(2.2deg);
          }
          72% {
            transform: translateY(2px) scale(1.02, 0.98) rotate(-1deg);
          }
          100% {
            transform: translateY(0) scale(1, 1) rotate(0deg);
          }
        }
        @keyframes xmas-candle-flicker {
          0%, 100% {
            opacity: 0.62;
            transform: scale(0.92);
          }
          45% {
            opacity: 1;
            transform: scale(1.12);
          }
          70% {
            opacity: 0.82;
            transform: scale(1.02);
          }
        }
        @keyframes xmas-topper-pulse {
          0%, 100% {
            opacity: 0.6;
            transform: translate(-50%, -50%) scale(0.88);
          }
          50% {
            opacity: 1;
            transform: translate(-50%, -50%) scale(1.26);
          }
        }
        @keyframes xmas-star-twinkle {
          0%, 100% {
            opacity: 0.22;
            transform: translate(-50%, -50%) scale(0.75);
          }
          50% {
            opacity: 0.98;
            transform: translate(-50%, -50%) scale(1.22);
          }
        }
        @keyframes xmas-mote-rise {
          0% {
            transform: translate(0px, 0px) scale(0.6);
            opacity: 0;
          }
          20% {
            opacity: 0.92;
          }
          70% {
            transform: translate(8px, -48px) scale(1.05);
            opacity: 0.72;
          }
          100% {
            transform: translate(-4px, -84px) scale(0.45);
            opacity: 0;
          }
        }
        @keyframes xmas-burst-pop {
          0% {
            transform: translate(0px, 0px) scale(0.3) rotate(0deg);
            opacity: 1;
          }
          65% {
            opacity: 1;
          }
          100% {
            transform: translate(var(--dx), var(--dy)) scale(var(--sc)) rotate(var(--rot));
            opacity: 0;
          }
        }
        @keyframes xmas-aurora-drift {
          0%, 100% {
            transform: translate3d(-4%, 0, 0) skewX(-6deg) scaleY(0.95);
            opacity: 0.52;
          }
          50% {
            transform: translate3d(5%, 10px, 0) skewX(6deg) scaleY(1.12);
            opacity: 0.92;
          }
        }
        @keyframes xmas-bokeh-drift {
          0%, 100% {
            transform: translate3d(0, 0, 0) scale(0.88);
            opacity: 0.35;
          }
          50% {
            transform: translate3d(10px, -18px, 0) scale(1.22);
            opacity: 0.95;
          }
        }
        @keyframes xmas-bow-gentle {
          0%, 100% { transform: rotate(0deg); }
          50% { transform: rotate(1.8deg); }
        }
        @media (prefers-reduced-motion: reduce) {
          .xmas-aurora-ribbon,
          .xmas-bokeh-float,
          .xmas-bow-sway,
          .xmas-diorama-alive,
          .xmas-santa-cheer,
          .xmas-lantern-pulse,
          .xmas-lantern-pulse-alt,
          .xmas-topper-star,
          .xmas-tree-sparkle,
          .xmas-magic-mote,
          .xmas-magic-burst {
            animation: none !important;
          }
        }
      `}</style>
    </div>
  );
}
