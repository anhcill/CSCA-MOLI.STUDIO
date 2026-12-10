'use client';

import Image from 'next/image';

const GARLAND_BULBS = [
  // Swoop 1 (left-center)
  { x: 148, y: 12, r: 3.2, group: 1 },
  { x: 196, y: 21, r: 3.6, group: 3 },
  { x: 248, y: 26, r: 3.3, group: 5 },
  { x: 302, y: 27, r: 3.7, group: 2 },
  { x: 356, y: 23, r: 3.2, group: 4 },
  { x: 406, y: 15, r: 3.4, group: 1 },
  // Swoop 2 (mid-left)
  { x: 468, y: 14, r: 3.3, group: 4 },
  { x: 524, y: 23, r: 3.7, group: 2 },
  { x: 582, y: 28, r: 3.5, group: 5 },
  { x: 640, y: 27, r: 3.6, group: 1 },
  { x: 696, y: 21, r: 3.3, group: 3 },
  { x: 748, y: 12, r: 3.4, group: 5 },
  // Swoop 3 (mid-right)
  { x: 806, y: 14, r: 3.5, group: 2 },
  { x: 862, y: 24, r: 3.7, group: 4 },
  { x: 920, y: 29, r: 3.4, group: 1 },
  { x: 978, y: 26, r: 3.6, group: 3 },
  { x: 1034, y: 19, r: 3.2, group: 5 },
  { x: 1086, y: 11, r: 3.3, group: 2 },
  // Swoop 4 (right)
  { x: 1144, y: 15, r: 3.4, group: 4 },
  { x: 1198, y: 23, r: 3.7, group: 1 },
  { x: 1254, y: 27, r: 3.5, group: 3 },
  { x: 1310, y: 25, r: 3.3, group: 5 },
  { x: 1364, y: 19, r: 3.6, group: 2 },
  { x: 1414, y: 11, r: 3.1, group: 4 },
] as const;

/**
 * Christmas header decorations:
 * - Frosted evergreen pine branches with red holly berries tucked at top-left & top-right corners
 * - Draping warm golden fairy-light garland with gentle, staggered brighten-and-dim twinkling
 */
export default function ChristmasHeaderDecor() {
  return (
    <>
      {/* Top-left & top-right frosted pine sprigs */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-[5] flex justify-between overflow-visible select-none"
      >
        <div className="relative -ml-2 -mt-1.5 w-[86px] sm:w-[104px] lg:w-[122px] xl:w-[134px] 2xl:w-[148px]">
          <Image
            src="/images/seasonal/christmas/pine-corner.webp"
            alt=""
            width={520}
            height={406}
            priority
            unoptimized
            className="block h-auto w-full object-contain drop-shadow-[0_6px_14px_rgba(0,0,0,0.38)]"
          />
        </div>
        <div className="relative -mr-2 -mt-1.5 w-[86px] sm:w-[104px] lg:w-[122px] xl:w-[134px] 2xl:w-[148px]">
          <Image
            src="/images/seasonal/christmas/pine-corner.webp"
            alt=""
            width={520}
            height={406}
            priority
            unoptimized
            className="block h-auto w-full -scale-x-100 object-contain drop-shadow-[0_6px_14px_rgba(0,0,0,0.38)]"
          />
        </div>
      </div>

      {/* Draping warm golden fairy-light garland positioned cleanly along the header divider */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-[47px] z-[6] overflow-visible select-none sm:top-[51px] xl:top-[50px]"
      >
        <svg
          viewBox="0 0 1560 46"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          preserveAspectRatio="none"
          className="block h-[32px] w-full overflow-visible sm:h-[36px] xl:h-[38px]"
        >
          <defs>
            <radialGradient id="xmasBulbHalo" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#fffbe0" stopOpacity="1" />
              <stop offset="28%" stopColor="#ffd966" stopOpacity="0.88" />
              <stop offset="62%" stopColor="#f59e0b" stopOpacity="0.36" />
              <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="xmasWireGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#b45309" stopOpacity="0.25" />
              <stop offset="12%" stopColor="#d99b38" stopOpacity="0.68" />
              <stop offset="50%" stopColor="#f0bd5e" stopOpacity="0.75" />
              <stop offset="88%" stopColor="#d99b38" stopOpacity="0.68" />
              <stop offset="100%" stopColor="#b45309" stopOpacity="0.25" />
            </linearGradient>
          </defs>

          {/* Gentle catenary fairy-light wire */}
          <path
            d="M 28 5 Q 112 22 148 11 Q 286 38 432 8 Q 604 40 776 8 Q 944 40 1112 8 Q 1278 38 1438 8 Q 1488 22 1534 5"
            stroke="url(#xmasWireGrad)"
            strokeWidth="1.4"
            strokeLinecap="round"
            fill="none"
          />

          {/* Subtle secondary accent wire for natural fullness */}
          <path
            d="M 86 7 Q 258 31 432 8 Q 604 33 776 8 Q 944 33 1112 8 Q 1276 31 1468 7"
            stroke="#fbbf24"
            strokeOpacity="0.22"
            strokeWidth="0.9"
            fill="none"
          />

          {/* Warm glowing fairy bulbs with staggered gentle brighten -> dim twinkle */}
          {GARLAND_BULBS.map((bulb, idx) => (
            <g key={idx}>
              {/* Fixed socket cap + faint warm ember base so dimmed bulbs still look real */}
              <rect
                x={bulb.x - 1.15}
                y={bulb.y - bulb.r * 0.9}
                width="2.3"
                height="2.2"
                rx="0.6"
                fill="#78350f"
                fillOpacity="0.78"
              />
              <circle cx={bulb.x} cy={bulb.y + 1.3} r={bulb.r * 0.85} fill="#d97706" fillOpacity="0.38" />

              {/* Animated gentle glow halo + warm filament */}
              <g
                className={`xmas-bulb-twinkle-${bulb.group}`}
                style={{
                  transformOrigin: `${bulb.x}px ${bulb.y + 1.3}px`,
                  transformBox: 'view-box',
                }}
              >
                <circle cx={bulb.x} cy={bulb.y + 1.3} r={bulb.r * 4.2} fill="url(#xmasBulbHalo)" />
                <circle cx={bulb.x} cy={bulb.y + 1.3} r={bulb.r * 0.96} fill="#fde68a" />
                <circle cx={bulb.x} cy={bulb.y + 1.0} r={bulb.r * 0.5} fill="#fffef7" />
              </g>
            </g>
          ))}
        </svg>
      </div>

      <style jsx global>{`
        .xmas-bulb-twinkle-1 {
          animation: xmas-bulb-breathe 2.9s ease-in-out 0s infinite;
        }
        .xmas-bulb-twinkle-2 {
          animation: xmas-bulb-breathe 3.5s ease-in-out -0.8s infinite;
        }
        .xmas-bulb-twinkle-3 {
          animation: xmas-bulb-breathe 3.1s ease-in-out -1.6s infinite;
        }
        .xmas-bulb-twinkle-4 {
          animation: xmas-bulb-breathe 3.8s ease-in-out -2.3s infinite;
        }
        .xmas-bulb-twinkle-5 {
          animation: xmas-bulb-breathe 2.7s ease-in-out -1.1s infinite;
        }
        @keyframes xmas-bulb-breathe {
          0%, 100% {
            opacity: 0.24;
            transform: scale(0.76);
          }
          45% {
            opacity: 1;
            transform: scale(1.18);
          }
          65% {
            opacity: 0.92;
            transform: scale(1.1);
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .xmas-bulb-twinkle-1,
          .xmas-bulb-twinkle-2,
          .xmas-bulb-twinkle-3,
          .xmas-bulb-twinkle-4,
          .xmas-bulb-twinkle-5 {
            animation: none !important;
            opacity: 0.92 !important;
            transform: none !important;
          }
        }
      `}</style>
    </>
  );
}
