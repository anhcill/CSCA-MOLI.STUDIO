'use client';

/**
 * Subtle golden-lit Santa sleigh & galloping reindeer silhouette gliding
 * gracefully across the upper sky every ~24 seconds with a delicate stardust trail.
 */
export default function ChristmasSantaSleigh() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-[7%] z-[12] hidden h-[92px] overflow-hidden select-none md:block"
    >
      <div className="xmas-sleigh-flight absolute left-0 top-2 flex items-center">
        {/* Shimmering golden stardust trail behind the sleigh */}
        <svg
          viewBox="0 0 260 66"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="h-[54px] w-[220px] opacity-70 lg:h-[62px] lg:w-[250px]"
        >
          <defs>
            <linearGradient id="sleighTrailGrad" x1="0%" y1="50%" x2="100%" y2="50%">
              <stop offset="0%" stopColor="#fde68a" stopOpacity="0" />
              <stop offset="65%" stopColor="#fde68a" stopOpacity="0.42" />
              <stop offset="100%" stopColor="#fffbeb" stopOpacity="0.85" />
            </linearGradient>
            <linearGradient id="sleighGoldBody" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fff7d6" />
              <stop offset="55%" stopColor="#fcd34d" />
              <stop offset="100%" stopColor="#d97706" />
            </linearGradient>
          </defs>

          {/* Soft golden stardust trail */}
          <path
            d="M 6 42 Q 46 36 86 41"
            stroke="url(#sleighTrailGrad)"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeDasharray="2 5"
          />
          <circle cx="24" cy="36" r="1.5" fill="#fef3c7" fillOpacity="0.65" />
          <circle cx="44" cy="45" r="1.8" fill="#fde68a" fillOpacity="0.72" />
          <circle cx="62" cy="34" r="1.3" fill="#ffffff" fillOpacity="0.8" />
          <circle cx="76" cy="44" r="2.1" fill="#fde047" fillOpacity="0.85" />

          {/* Santa's Sleigh silhouette */}
          <g fill="url(#sleighGoldBody)">
            {/* Sleigh curved runner */}
            <path d="M 88 47 Q 108 51 128 47 Q 134 45 137 40" stroke="#fde68a" strokeWidth="2.1" fill="none" strokeLinecap="round" />
            {/* Sleigh body */}
            <path d="M 90 36 C 92 43, 99 46, 125 45 L 131 35 C 122 38, 114 37, 108 32 L 95 31 C 92 31, 90 33, 90 36 Z" />
            {/* Gift sack + Santa silhouette */}
            <circle cx="99" cy="29" r="5.5" />
            <circle cx="111" cy="26" r="4.3" />
            <path d="M 107 23 L 111 17 L 115 23 Z" />
          </g>

          {/* Golden harness reins */}
          <path
            d="M 127 36 Q 152 38 174 33 Q 198 34 218 28"
            stroke="#fde68a"
            strokeOpacity="0.65"
            strokeWidth="1"
            fill="none"
          />

          {/* Reindeer 1 (back) */}
          <g transform="translate(154 22)" fill="url(#sleighGoldBody)">
            <ellipse cx="14" cy="13" rx="8.5" ry="4.2" transform="rotate(-8 14 13)" />
            <path d="M 19 10 L 23 3 L 26 4 L 23 11 Z" />
            <circle cx="25.5" cy="3.5" r="2.4" />
            {/* Antlers */}
            <path d="M 24 2 L 22 -3 M 24 -1 L 26 -4" stroke="#fef3c7" strokeWidth="1.1" strokeLinecap="round" />
            {/* Galloping legs */}
            <path d="M 8 16 L 3 23 M 11 16 L 9 23 M 18 15 L 24 21 M 20 14 L 27 18" stroke="#fde68a" strokeWidth="1.6" strokeLinecap="round" />
          </g>

          {/* Reindeer 2 (middle) */}
          <g transform="translate(186 18)" fill="url(#sleighGoldBody)">
            <ellipse cx="14" cy="13" rx="8.5" ry="4.2" transform="rotate(-10 14 13)" />
            <path d="M 19 10 L 23 3 L 26 4 L 23 11 Z" />
            <circle cx="25.5" cy="3.5" r="2.4" />
            <path d="M 24 2 L 22 -3 M 24 -1 L 26 -4" stroke="#fef3c7" strokeWidth="1.1" strokeLinecap="round" />
            <path d="M 8 16 L 3 23 M 11 16 L 9 23 M 18 15 L 24 21 M 20 14 L 27 18" stroke="#fde68a" strokeWidth="1.6" strokeLinecap="round" />
          </g>

          {/* Reindeer 3 (Rudolph lead with subtle glowing red nose!) */}
          <g transform="translate(218 14)" fill="url(#sleighGoldBody)">
            <ellipse cx="14" cy="13" rx="8.5" ry="4.2" transform="rotate(-12 14 13)" />
            <path d="M 19 10 L 23 3 L 26 4 L 23 11 Z" />
            <circle cx="25.5" cy="3.5" r="2.4" />
            <path d="M 24 2 L 22 -3 M 24 -1 L 26 -4" stroke="#fef3c7" strokeWidth="1.1" strokeLinecap="round" />
            <path d="M 8 16 L 3 23 M 11 16 L 9 23 M 18 15 L 24 21 M 20 14 L 27 18" stroke="#fde68a" strokeWidth="1.6" strokeLinecap="round" />
            {/* Tiny Rudolph red glowing nose */}
            <circle cx="28.5" cy="3.8" r="1.8" fill="#fb7185" />
          </g>
        </svg>
      </div>

      <style jsx global>{`
        .xmas-sleigh-flight {
          animation: xmas-sleigh-glide 24s linear infinite;
          will-change: transform, opacity;
        }
        @keyframes xmas-sleigh-glide {
          0% {
            transform: translate3d(-260px, 22px, 0) rotate(-3deg);
            opacity: 0;
          }
          5% {
            opacity: 0.72;
          }
          28% {
            transform: translate3d(38vw, -4px, 0) rotate(-1deg);
            opacity: 0.78;
          }
          52% {
            transform: translate3d(88vw, -16px, 0) rotate(-4deg);
            opacity: 0.65;
          }
          60% {
            transform: translate3d(108vw, -22px, 0) rotate(-5deg);
            opacity: 0;
          }
          100% {
            transform: translate3d(108vw, -22px, 0) rotate(-5deg);
            opacity: 0;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .xmas-sleigh-flight {
            display: none !important;
          }
        }
      `}</style>
    </div>
  );
}
