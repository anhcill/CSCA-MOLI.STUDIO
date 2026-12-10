'use client';

type OrnamentKind = 'red' | 'gold' | 'emerald' | 'snowflake' | 'star';

interface HangingOrnament {
  id: string;
  x: number;
  lineLength: number;
  size: number;
  kind: OrnamentKind;
  swayGroup: 1 | 2 | 3 | 4 | 5;
  desktopOnly?: boolean;
}

/**
 * Curated, airy cluster of 7 hanging Christmas baubles, crystal snowflakes,
 * and golden star pendants framing the upper-right sky of the Hero banner.
 * Keeps the left headline area clean and breathable while balancing the top-left bow.
 */
const ORNAMENTS: readonly HangingOrnament[] = [
  // Cohesive, tightly clustered 7-piece ornament bouquet above Santa & Christmas Tree
  { id: 'c-1', x: 990, lineLength: 56, size: 15, kind: 'snowflake', swayGroup: 2, desktopOnly: true },
  { id: 'c-2', x: 1052, lineLength: 86, size: 19, kind: 'gold', swayGroup: 4, desktopOnly: true },
  { id: 'r-1', x: 1114, lineLength: 112, size: 25, kind: 'red', swayGroup: 1 },
  { id: 'r-2', x: 1174, lineLength: 142, size: 21, kind: 'snowflake', swayGroup: 5 },
  { id: 'r-3', x: 1234, lineLength: 78, size: 22, kind: 'gold', swayGroup: 3 },
  { id: 'r-4', x: 1294, lineLength: 114, size: 24, kind: 'red', swayGroup: 2 },
  { id: 'r-5', x: 1354, lineLength: 68, size: 16, kind: 'star', swayGroup: 4 },
];

function OrnamentShape({ item }: { item: HangingOrnament }) {
  const { x, lineLength, size, kind } = item;

  if (kind === 'snowflake') {
    const cy = lineLength + size * 0.9;
    const arm = size;
    return (
      <>
        <line x1={x} y1="0" x2={x} y2={lineLength} stroke="#fef3c7" strokeWidth="1.15" strokeOpacity="0.72" />
        <circle cx={x} cy={cy} r={size * 1.45} fill="url(#crystalGlow)" />
        <g transform={`translate(${x} ${cy})`} stroke="#fffdf5" strokeWidth="1.95" strokeLinecap="round">
          <line x1="0" y1={-arm} x2="0" y2={arm} />
          <line x1={-arm * 0.866} y1={-arm * 0.5} x2={arm * 0.866} y2={arm * 0.5} />
          <line x1={-arm * 0.866} y1={arm * 0.5} x2={arm * 0.866} y2={-arm * 0.5} />
          {/* Delicate crystal barbs */}
          <path
            d={`M ${-arm * 0.25} ${-arm * 0.65} L 0 ${-arm * 0.42} L ${arm * 0.25} ${-arm * 0.65} M ${-arm * 0.25} ${arm * 0.65} L 0 ${arm * 0.42} L ${arm * 0.25} ${arm * 0.65}`}
            strokeWidth="1.35"
            fill="none"
          />
          <path
            d={`M ${-arm * 0.68} ${-arm * 0.12} L ${-arm * 0.38} ${-arm * 0.24} L ${-arm * 0.52} ${-arm * 0.55} M ${arm * 0.68} ${arm * 0.12} L ${arm * 0.38} ${arm * 0.24} L ${arm * 0.52} ${arm * 0.55}`}
            strokeWidth="1.35"
            fill="none"
          />
          <path
            d={`M ${-arm * 0.52} ${arm * 0.55} L ${-arm * 0.38} ${arm * 0.24} L ${-arm * 0.68} ${arm * 0.12} M ${arm * 0.52} ${-arm * 0.55} L ${arm * 0.38} ${-arm * 0.24} L ${arm * 0.68} ${-arm * 0.12}`}
            strokeWidth="1.35"
            fill="none"
          />
          <circle cx="0" cy="0" r={Math.max(2.4, size * 0.17)} fill="#fde68a" stroke="none" />
        </g>
      </>
    );
  }

  if (kind === 'star') {
    const cy = lineLength + size * 0.85;
    const outer = size;
    const inner = size * 0.42;
    const pts: string[] = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const angle = (-90 + i * 36) * (Math.PI / 180);
      pts.push(`${(Math.cos(angle) * r).toFixed(1)},${(Math.sin(angle) * r).toFixed(1)}`);
    }
    return (
      <>
        <line x1={x} y1="0" x2={x} y2={lineLength} stroke="#fde68a" strokeWidth="1.1" strokeOpacity="0.76" />
        <circle cx={x} cy={cy} r={size * 1.45} fill="url(#starPendantGlow)" />
        <g transform={`translate(${x} ${cy})`}>
          <polygon points={pts.join(' ')} fill="url(#baubleGoldGrad)" stroke="#fffbeb" strokeOpacity="0.65" strokeWidth="0.9" />
          <circle cx="0" cy="0" r={size * 0.2} fill="#fffef5" fillOpacity="0.7" />
        </g>
      </>
    );
  }

  // Glossy glass bauble (red / gold / emerald)
  const capW = Math.max(10, size * 0.54);
  const capH = Math.max(6, size * 0.31);
  const cy = lineLength + capH + size * 0.94;
  const fillUrl =
    kind === 'red'
      ? 'url(#baubleRedGrad)'
      : kind === 'gold'
      ? 'url(#baubleGoldGrad)'
      : 'url(#baubleEmeraldGrad)';

  return (
    <>
      <line x1={x} y1="0" x2={x} y2={lineLength} stroke="#f5d07a" strokeWidth="1.3" strokeOpacity="0.82" />
      <circle cx={x} cy={lineLength + 1.5} r="2.8" stroke="#fde68a" strokeWidth="1.3" fill="none" />
      <rect
        x={x - capW / 2}
        y={lineLength + 3}
        width={capW}
        height={capH}
        rx="2.2"
        fill="url(#goldCapGrad)"
      />
      <circle cx={x} cy={cy} r={size} fill={fillUrl} />

      {/* Ornate surface detail */}
      {kind === 'red' && (
        <>
          <path
            d={`M ${x - size * 0.95} ${cy - size * 0.06} Q ${x} ${cy + size * 0.3} ${x + size * 0.95} ${cy - size * 0.06}`}
            stroke="#fde68a"
            strokeOpacity="0.62"
            strokeWidth="1.4"
            strokeDasharray="3 3"
            fill="none"
          />
          <path
            d={`M ${x - size * 0.92} ${cy + size * 0.14} Q ${x} ${cy + size * 0.48} ${x + size * 0.92} ${cy + size * 0.14}`}
            stroke="#f59e0b"
            strokeOpacity="0.45"
            strokeWidth="0.95"
            fill="none"
          />
        </>
      )}

      {kind === 'gold' && (
        <path
          d={`M ${x} ${cy - size * 0.42} L ${x + size * 0.1} ${cy - size * 0.14} L ${x + size * 0.38} ${cy - size * 0.13} L ${x + size * 0.16} ${cy + size * 0.05} L ${x + size * 0.24} ${cy + size * 0.32} L ${x} ${cy + size * 0.16} L ${x - size * 0.24} ${cy + size * 0.32} L ${x - size * 0.16} ${cy + size * 0.05} L ${x - size * 0.38} ${cy - size * 0.13} L ${x - size * 0.1} ${cy - size * 0.14} Z`}
          fill="#fffbeb"
          fillOpacity="0.62"
        />
      )}

      {kind === 'emerald' && (
        <path
          d={`M ${x - size * 0.9} ${cy} Q ${x} ${cy + size * 0.32} ${x + size * 0.9} ${cy}`}
          stroke="#fde68a"
          strokeOpacity="0.58"
          strokeWidth="1.25"
          fill="none"
        />
      )}

      {/* Glossy curved studio reflection */}
      <ellipse
        cx={x - size * 0.36}
        cy={cy - size * 0.42}
        rx={size * 0.22}
        ry={size * 0.37}
        transform={`rotate(-24 ${x - size * 0.36} ${cy - size * 0.42})`}
        fill="#ffffff"
        fillOpacity="0.3"
      />
      <circle cx={x - size * 0.44} cy={cy - size * 0.56} r={Math.max(1.6, size * 0.09)} fill="#ffffff" fillOpacity="0.65" />
    </>
  );
}

export default function ChristmasHangingOrnaments() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 z-[14] hidden overflow-visible select-none sm:block"
    >
      <svg
        viewBox="0 0 1440 215"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        preserveAspectRatio="xMidYMin meet"
        className="block h-auto w-full overflow-visible drop-shadow-[0_10px_18px_rgba(0,0,0,0.42)]"
      >
        <defs>
          <radialGradient id="baubleRedGrad" cx="34%" cy="28%" r="70%">
            <stop offset="0%" stopColor="#ff8a95" />
            <stop offset="22%" stopColor="#dc2626" />
            <stop offset="68%" stopColor="#880915" />
            <stop offset="100%" stopColor="#45040b" />
          </radialGradient>

          <radialGradient id="baubleGoldGrad" cx="35%" cy="26%" r="70%">
            <stop offset="0%" stopColor="#fffbeb" />
            <stop offset="24%" stopColor="#fde047" />
            <stop offset="64%" stopColor="#c5892a" />
            <stop offset="100%" stopColor="#6b3e0d" />
          </radialGradient>

          <radialGradient id="baubleEmeraldGrad" cx="34%" cy="28%" r="70%">
            <stop offset="0%" stopColor="#6ee7b7" />
            <stop offset="26%" stopColor="#059669" />
            <stop offset="70%" stopColor="#065f46" />
            <stop offset="100%" stopColor="#022c22" />
          </radialGradient>

          <linearGradient id="goldCapGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#925e15" />
            <stop offset="35%" stopColor="#fde68a" />
            <stop offset="65%" stopColor="#d99b38" />
            <stop offset="100%" stopColor="#78460b" />
          </linearGradient>

          <radialGradient id="crystalGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.92" />
            <stop offset="50%" stopColor="#fef3c7" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#fef3c7" stopOpacity="0" />
          </radialGradient>

          <radialGradient id="starPendantGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#fffbeb" stopOpacity="0.9" />
            <stop offset="48%" stopColor="#fde047" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
          </radialGradient>
        </defs>

        {ORNAMENTS.map((item) => (
          <g
            key={item.id}
            className={`xmas-ornament-sway-${item.swayGroup} ${item.desktopOnly ? 'hidden lg:inline' : ''}`}
            style={{ transformOrigin: `${item.x}px 0px` }}
          >
            <OrnamentShape item={item} />
          </g>
        ))}
      </svg>

      <style jsx global>{`
        .xmas-ornament-sway-1 {
          animation: xmas-pendulum-soft 4.6s ease-in-out infinite;
        }
        .xmas-ornament-sway-2 {
          animation: xmas-pendulum-soft 5.5s ease-in-out -1.2s infinite;
        }
        .xmas-ornament-sway-3 {
          animation: xmas-pendulum-soft 4.2s ease-in-out -2.1s infinite;
        }
        .xmas-ornament-sway-4 {
          animation: xmas-pendulum-soft 5.9s ease-in-out -0.7s infinite;
        }
        .xmas-ornament-sway-5 {
          animation: xmas-pendulum-soft 5.0s ease-in-out -3.0s infinite;
        }
        @keyframes xmas-pendulum-soft {
          0%, 100% {
            transform: rotate(-2.3deg);
          }
          50% {
            transform: rotate(2.5deg);
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .xmas-ornament-sway-1,
          .xmas-ornament-sway-2,
          .xmas-ornament-sway-3,
          .xmas-ornament-sway-4,
          .xmas-ornament-sway-5 {
            animation: none !important;
          }
        }
      `}</style>
    </div>
  );
}
