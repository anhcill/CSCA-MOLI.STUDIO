'use client';

/**
 * Vivid golden-and-crimson Santa sleigh & 3 galloping reindeer gliding across
 * the upper winter sky with undulating flight bounce, glowing Rudolph red nose,
 * animated galloping motion, and a shimmering golden stardust trail.
 */
export default function ChristmasSantaSleigh() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-[5%] z-[16] hidden h-[126px] overflow-hidden select-none sm:block"
    >
      <div className="xmas-sleigh-flight absolute left-0 top-3 flex items-center">
        <div className="xmas-sleigh-bob flex items-center">
          <svg
            viewBox="0 0 360 88"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="h-[68px] w-[280px] drop-shadow-[0_0_16px_rgba(253,224,71,0.52)] md:h-[78px] md:w-[320px] lg:h-[88px] lg:w-[365px]"
          >
            <defs>
              <linearGradient id="sleighTrailGrad" x1="0%" y1="50%" x2="100%" y2="50%">
                <stop offset="0%" stopColor="#fde68a" stopOpacity="0" />
                <stop offset="45%" stopColor="#fde047" stopOpacity="0.55" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0.96" />
              </linearGradient>
              <linearGradient id="sleighCrimson" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ff6b7a" />
                <stop offset="45%" stopColor="#dc2626" />
                <stop offset="100%" stopColor="#7f1d1d" />
              </linearGradient>
              <linearGradient id="sleighGoldBody" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#fffbeb" />
                <stop offset="50%" stopColor="#fde047" />
                <stop offset="100%" stopColor="#d97706" />
              </linearGradient>
              <linearGradient id="reindeerCoat" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#fde68a" />
                <stop offset="45%" stopColor="#d97706" />
                <stop offset="100%" stopColor="#78350f" />
              </linearGradient>
              <radialGradient id="rudolphNoseGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#ff4d6d" stopOpacity="1" />
                <stop offset="45%" stopColor="#fb7185" stopOpacity="0.65" />
                <stop offset="100%" stopColor="#fb7185" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Long shimmering magic stardust ribbon trail */}
            <path
              d="M 4 56 Q 58 44 114 54"
              stroke="url(#sleighTrailGrad)"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeDasharray="3 6"
            />
            <path
              d="M 18 64 Q 68 58 112 60"
              stroke="url(#sleighTrailGrad)"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeDasharray="2 7"
            />
            <g className="xmas-sleigh-sparkles">
              <path d="M28 48l1.6 4.4 4.4 1.6-4.4 1.6-1.6 4.4-1.6-4.4-4.4-1.6 4.4-1.6 1.6-4.4Z" fill="#fffbeb" />
              <path d="M62 39l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9 1.9-5.1Z" fill="#fde047" />
              <path d="M92 55l1.6 4.4 4.4 1.6-4.4 1.6-1.6 4.4-1.6-4.4-4.4-1.6 4.4-1.6 1.6-4.4Z" fill="#ffffff" />
              <circle cx="44" cy="60" r="2.2" fill="#fde68a" />
              <circle cx="78" cy="46" r="2.5" fill="#fffbeb" />
              <circle cx="104" cy="48" r="2" fill="#fde047" />
            </g>

            {/* Santa's Crimson & Gold Sleigh */}
            <g>
              {/* Curved golden runners */}
              <path
                d="M 118 65 Q 146 71 174 65 Q 182 62 187 54"
                stroke="url(#sleighGoldBody)"
                strokeWidth="3"
                fill="none"
                strokeLinecap="round"
              />
              <path d="M 134 62 L 134 67 M 162 61 L 162 66" stroke="#fde68a" strokeWidth="2.2" strokeLinecap="round" />
              {/* Sleigh crimson body */}
              <path
                d="M 122 48 C 124 58, 134 63, 170 62 L 179 47 C 166 51, 155 49, 146 42 L 129 41 C 124 41, 121 44, 122 48 Z"
                fill="url(#sleighCrimson)"
                stroke="#fde68a"
                strokeWidth="1.6"
              />
              {/* Overflowing gift sack */}
              <circle cx="134" cy="39" r="8" fill="#b45309" stroke="#fde68a" strokeWidth="1.2" />
              <rect x="128" y="29" width="7" height="7" rx="1.5" fill="#10b981" stroke="#fde047" strokeWidth="1" />
              <rect x="136" y="27" width="6.5" height="6.5" rx="1.5" fill="#f59e0b" stroke="#fffbeb" strokeWidth="1" />
              {/* Santa seated & waving */}
              <circle cx="151" cy="37" r="6" fill="#dc2626" />
              <circle cx="151" cy="29" r="4.8" fill="#fed7aa" />
              {/* Santa beard */}
              <path d="M148 31 Q152 37 156 31 Z" fill="#ffffff" />
              {/* Santa hat */}
              <path d="M146 27 L151 19 L157 27 Z" fill="#dc2626" />
              <circle cx="145" cy="21" r="2.2" fill="#ffffff" />
              <rect x="145.5" y="25.5" width="11" height="2.6" rx="1.3" fill="#ffffff" />
            </g>

            {/* Glowing golden reins */}
            <path
              d="M 173 48 Q 204 52 232 44 Q 264 46 292 38 Q 312 36 330 30"
              stroke="#fde68a"
              strokeOpacity="0.88"
              strokeWidth="1.4"
              fill="none"
            />

            {/* Reindeer 1 (back) */}
            <g className="xmas-reindeer-1" style={{ transformOrigin: '216px 46px' }}>
              <g transform="translate(198 30)">
                <ellipse cx="18" cy="17" rx="11.5" ry="5.5" transform="rotate(-9 18 17)" fill="url(#reindeerCoat)" stroke="#fde68a" strokeWidth="0.9" />
                <path d="M 25 13 L 30 4 L 34 6 L 29 15 Z" fill="url(#reindeerCoat)" />
                <circle cx="33.5" cy="5.5" r="3.4" fill="url(#reindeerCoat)" />
                <path d="M 31 3 L 28 -4 M 31 -1 L 34 -5 M 33 2 L 36 -3" stroke="#fffbeb" strokeWidth="1.4" strokeLinecap="round" />
                <path d="M 10 21 L 4 30 M 14 21 L 12 30 M 23 19 L 31 27 M 26 18 L 35 23" stroke="#fde68a" strokeWidth="2.1" strokeLinecap="round" />
                {/* Red festive collar */}
                <path d="M24 12 L29 14" stroke="#ef4444" strokeWidth="2.5" strokeLinecap="round" />
              </g>
            </g>

            {/* Reindeer 2 (middle) */}
            <g className="xmas-reindeer-2" style={{ transformOrigin: '264px 40px' }}>
              <g transform="translate(246 24)">
                <ellipse cx="18" cy="17" rx="11.5" ry="5.5" transform="rotate(-11 18 17)" fill="url(#reindeerCoat)" stroke="#fde68a" strokeWidth="0.9" />
                <path d="M 25 13 L 30 4 L 34 6 L 29 15 Z" fill="url(#reindeerCoat)" />
                <circle cx="33.5" cy="5.5" r="3.4" fill="url(#reindeerCoat)" />
                <path d="M 31 3 L 28 -4 M 31 -1 L 34 -5 M 33 2 L 36 -3" stroke="#fffbeb" strokeWidth="1.4" strokeLinecap="round" />
                <path d="M 10 21 L 4 30 M 14 21 L 12 30 M 23 19 L 31 27 M 26 18 L 35 23" stroke="#fde68a" strokeWidth="2.1" strokeLinecap="round" />
                <path d="M24 12 L29 14" stroke="#ef4444" strokeWidth="2.5" strokeLinecap="round" />
              </g>
            </g>

            {/* Reindeer 3 (Rudolph lead with bright pulsing red nose!) */}
            <g className="xmas-reindeer-3" style={{ transformOrigin: '314px 34px' }}>
              <g transform="translate(296 18)">
                <ellipse cx="18" cy="17" rx="12" ry="5.8" transform="rotate(-12 18 17)" fill="url(#reindeerCoat)" stroke="#fffbeb" strokeWidth="1" />
                <path d="M 25 13 L 30 4 L 34 6 L 29 15 Z" fill="url(#reindeerCoat)" />
                <circle cx="33.5" cy="5.5" r="3.5" fill="url(#reindeerCoat)" />
                <path d="M 31 3 L 28 -4 M 31 -1 L 34 -5 M 33 2 L 36 -3" stroke="#fffbeb" strokeWidth="1.5" strokeLinecap="round" />
                <path d="M 10 21 L 4 30 M 14 21 L 12 30 M 23 19 L 31 27 M 26 18 L 35 23" stroke="#fde68a" strokeWidth="2.2" strokeLinecap="round" />
                <path d="M24 12 L29 14" stroke="#ef4444" strokeWidth="2.6" strokeLinecap="round" />
                {/* Glowing Rudolph red nose halo */}
                <circle cx="38" cy="6" r="8.5" fill="url(#rudolphNoseGlow)" className="xmas-rudolph-pulse" />
                <circle cx="37.8" cy="6" r="2.6" fill="#ff3b5c" />
              </g>
            </g>
          </svg>
        </div>
      </div>

      <style jsx global>{`
        .xmas-sleigh-flight {
          animation: xmas-sleigh-glide 16s linear -2.2s infinite;
          will-change: transform, opacity;
        }
        .xmas-sleigh-bob {
          animation: xmas-sleigh-wave 2.6s ease-in-out infinite;
          will-change: transform;
        }
        .xmas-reindeer-1 {
          animation: xmas-reindeer-gallop 0.9s ease-in-out infinite;
        }
        .xmas-reindeer-2 {
          animation: xmas-reindeer-gallop 0.9s ease-in-out -0.25s infinite;
        }
        .xmas-reindeer-3 {
          animation: xmas-reindeer-gallop 0.9s ease-in-out -0.5s infinite;
        }
        .xmas-rudolph-pulse {
          animation: xmas-rudolph-glow 1.2s ease-in-out infinite;
        }
        .xmas-sleigh-sparkles {
          animation: xmas-sleigh-twinkle 1.4s ease-in-out infinite;
        }
        @keyframes xmas-sleigh-glide {
          0% {
            transform: translate3d(-380px, 28px, 0) rotate(-3deg);
            opacity: 0;
          }
          6% {
            opacity: 0.96;
          }
          34% {
            transform: translate3d(34vw, -4px, 0) rotate(-1deg);
            opacity: 1;
          }
          68% {
            transform: translate3d(84vw, -16px, 0) rotate(-4deg);
            opacity: 0.95;
          }
          80% {
            transform: translate3d(110vw, -24px, 0) rotate(-5deg);
            opacity: 0;
          }
          100% {
            transform: translate3d(110vw, -24px, 0) rotate(-5deg);
            opacity: 0;
          }
        }
        @keyframes xmas-sleigh-wave {
          0%, 100% { transform: translateY(0px) rotate(0deg); }
          50% { transform: translateY(-9px) rotate(1.6deg); }
        }
        @keyframes xmas-reindeer-gallop {
          0%, 100% { transform: translateY(0px) rotate(-2deg); }
          50% { transform: translateY(-5px) rotate(4deg); }
        }
        @keyframes xmas-rudolph-glow {
          0%, 100% { opacity: 0.65; }
          50% { opacity: 1; }
        }
        @keyframes xmas-sleigh-twinkle {
          0%, 100% { opacity: 0.55; }
          50% { opacity: 1; }
        }
        @media (prefers-reduced-motion: reduce) {
          .xmas-sleigh-flight,
          .xmas-sleigh-bob,
          .xmas-reindeer-1,
          .xmas-reindeer-2,
          .xmas-reindeer-3,
          .xmas-rudolph-pulse,
          .xmas-sleigh-sparkles {
            animation: none !important;
          }
          .xmas-sleigh-flight {
            display: none !important;
          }
        }
      `}</style>
    </div>
  );
}
