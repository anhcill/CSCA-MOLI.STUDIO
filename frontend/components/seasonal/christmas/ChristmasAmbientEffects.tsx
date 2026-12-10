'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { FiMusic, FiVolume2, FiVolumeX } from 'react-icons/fi';

// Gentle warm music-box / celesta melody:
// "We Wish You a Merry Christmas" + "Jingle Bells" phrase (frequencies in Hz, duration in beats)
const CHRISTMAS_MELODY: ReadonlyArray<[number, number]> = [
  // We Wish You a Merry Christmas
  [392.0, 1], [523.25, 1], [523.25, 0.5], [587.33, 0.5], [523.25, 0.5], [493.88, 0.5],
  [440.0, 1], [440.0, 1], [440.0, 1],
  [587.33, 1], [587.33, 0.5], [659.25, 0.5], [587.33, 0.5], [523.25, 0.5],
  [493.88, 1], [392.0, 1], [392.0, 1],
  [659.25, 1], [659.25, 0.5], [698.46, 0.5], [659.25, 0.5], [587.33, 0.5],
  [523.25, 1], [440.0, 1], [392.0, 0.5], [392.0, 0.5],
  [440.0, 1], [587.33, 1], [493.88, 1],
  [523.25, 2.2], [0, 0.8],
  // Jingle Bells chorus
  [659.25, 1], [659.25, 1], [659.25, 2],
  [659.25, 1], [659.25, 1], [659.25, 2],
  [659.25, 1], [783.99, 1], [523.25, 1.4], [587.33, 0.6],
  [659.25, 3], [0, 0.8],
  [698.46, 1], [698.46, 1], [698.46, 1.4], [698.46, 0.6],
  [698.46, 1], [659.25, 1], [659.25, 1], [659.25, 0.5], [659.25, 0.5],
  [587.33, 1], [587.33, 1], [659.25, 1], [587.33, 1.6], [783.99, 1.8], [0, 1.2],
];

/**
 * Subtle Christmas ambient layer for the public homepage & pages:
 * 1. Delicate slow winter flakes drifting down the page so the festive mood
 *    continues smoothly when scrolling past the hero (homepage only, non-intrusive).
 * 2. Optional muted-by-default cozy Christmas music-box toggle (pure Web Audio API —
 *    zero external audio downloads, soft celesta timbre).
 */
export default function ChristmasAmbientEffects() {
  const pathname = usePathname();
  const isHome = pathname === '/';
  const [isPlaying, setIsPlaying] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noteIdxRef = useRef(0);
  const playingRef = useRef(false);

  const pageFlakes = useMemo(
    () =>
      Array.from({ length: 34 }, (_, i) => ({
        id: i,
        left: `${((i * 13.7 + 2.5) % 95) + 2.5}%`,
        size: 3.2 + (i % 3) * 1.9,
        duration: `${11 + (i % 6) * 2.2}s`,
        delay: `${-((i * 1.4) % 15)}s`,
        opacity: 0.3 + (i % 4) * 0.09,
      })),
    [],
  );

  const stopMusic = useCallback(() => {
    playingRef.current = false;
    setIsPlaying(false);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state === 'running') {
      void audioCtxRef.current.suspend();
    }
  }, []);

  const playNote = useCallback((ctx: AudioContext, freq: number, durationSec: number) => {
    if (freq <= 0) return;
    const now = ctx.currentTime;

    // Soft music-box / celesta voice (fundamental sine + faint shimmering 2nd harmonic)
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    const harmonicGain = ctx.createGain();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);

    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, now);
    harmonicGain.gain.setValueAtTime(0.08, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.075, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + Math.max(0.45, durationSec * 1.35));

    osc1.connect(gain);
    osc2.connect(harmonicGain);
    harmonicGain.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    const stopAt = now + Math.max(0.5, durationSec * 1.4);
    osc1.stop(stopAt);
    osc2.stop(stopAt);
  }, []);

  const scheduleNextNote = useCallback(() => {
    if (!playingRef.current) return;
    const ctx = audioCtxRef.current;
    if (!ctx) return;

    const [freq, beats] = CHRISTMAS_MELODY[noteIdxRef.current % CHRISTMAS_MELODY.length];
    noteIdxRef.current = (noteIdxRef.current + 1) % CHRISTMAS_MELODY.length;

    const beatMs = 430;
    const durationMs = beats * beatMs;
    playNote(ctx, freq, durationMs / 1000);

    timerRef.current = setTimeout(scheduleNextNote, durationMs);
  }, [playNote]);

  const toggleMusic = async () => {
    if (playingRef.current) {
      stopMusic();
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtx();
    }
    if (audioCtxRef.current.state === 'suspended') {
      await audioCtxRef.current.resume();
    }

    playingRef.current = true;
    setIsPlaying(true);
    scheduleNextNote();
  };

  useEffect(() => {
    return () => {
      stopMusic();
      if (audioCtxRef.current) {
        void audioCtxRef.current.close();
        audioCtxRef.current = null;
      }
    };
  }, [stopMusic]);

  return (
    <>
      {/* Gentle ambient snow across the homepage when scrolling below the hero */}
      {isHome && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[5] overflow-hidden select-none"
        >
          {pageFlakes.map((flake) => (
            <span
              key={flake.id}
              className="xmas-page-flake absolute -top-3 rounded-full bg-sky-100/90 dark:bg-white/80"
              style={{
                left: flake.left,
                width: `${flake.size}px`,
                height: `${flake.size}px`,
                opacity: flake.opacity,
                animationDuration: flake.duration,
                animationDelay: flake.delay,
                boxShadow: '0 0 6px rgba(186, 230, 253, 0.55)',
              }}
            />
          ))}
        </div>
      )}

      {/* Compact optional Christmas Music Box pill (bottom-left, muted by default) */}
      {isHome && (
        <div className="fixed bottom-5 left-4 z-[65] sm:bottom-6 sm:left-6">
          <button
            type="button"
            onClick={() => void toggleMusic()}
            aria-pressed={isPlaying}
            aria-label={isPlaying ? 'Tắt nhạc Giáng Sinh' : 'Bật nhạc Giáng Sinh nhẹ nhàng'}
            className={`group flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-bold shadow-lg backdrop-blur-md transition-all duration-300 hover:scale-[1.03] active:scale-95 ${
              isPlaying
                ? 'border-amber-300/80 bg-[linear-gradient(125deg,rgba(153,15,31,0.94),rgba(102,8,19,0.94))] text-amber-50 shadow-[0_8px_24px_rgba(140,12,26,0.45)]'
                : 'border-amber-200/70 bg-white/90 text-slate-800 hover:border-amber-300 dark:border-amber-400/30 dark:bg-slate-900/88 dark:text-amber-100'
            }`}
          >
            <span
              className={`flex h-6 w-6 items-center justify-center rounded-full ${
                isPlaying
                  ? 'bg-amber-300/20 text-amber-200'
                  : 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-amber-300'
              }`}
            >
              {isPlaying ? <FiVolume2 size={14} className="animate-pulse" /> : <FiMusic size={13} />}
            </span>
            <span className="hidden sm:inline">
              {isPlaying ? 'Đang phát nhạc Noel' : 'Nhạc Noel'}
            </span>
            {isPlaying && <FiVolumeX size={13} className="opacity-70 transition-opacity group-hover:opacity-100" />}
          </button>
        </div>
      )}

      <style jsx global>{`
        .xmas-page-flake {
          animation: xmas-page-snow-fall linear infinite;
          will-change: transform;
        }
        @keyframes xmas-page-snow-fall {
          0% {
            transform: translate3d(0, -10px, 0);
          }
          50% {
            transform: translate3d(18px, 52vh, 0);
          }
          100% {
            transform: translate3d(-12px, 106vh, 0);
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .xmas-page-flake {
            display: none !important;
          }
        }
      `}</style>
    </>
  );
}
