'use client';

import { useEffect, useRef } from 'react';

type MoundPhase = 'waiting' | 'accumulating' | 'settled' | 'melting';

interface SnowMound {
  xRatio: number; // 0.06 .. 0.88 across banner width
  maxWidth: number;
  maxHeight: number;
  phase: MoundPhase;
  progress: number; // 0..1 within current phase
  phaseDuration: number; // seconds
  skew: number; // subtle natural asymmetry (-0.18..0.18)
  subBumpOffset: number; // secondary snow crest offset
  subBumpScale: number;
  sparklePhase: number;
  meltDrift: number;
}

interface FeedFlake {
  moundIdx: number;
  xOffset: number; // -0.5..0.5 of mound width
  y: number; // 0..1 normalized above mound
  speed: number;
  radius: number;
  swaySeed: number;
}

interface MistParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  life: number;
  maxLife: number;
}

const MOUND_COUNT = 6;

function pickNonOverlappingX(mounds: SnowMound[], skipIndex: number): number {
  for (let attempt = 0; attempt < 24; attempt++) {
    // Spread organically across left/center/right (leave far-right edge gentle near Santa's mound)
    const candidate = 0.06 + Math.random() * 0.78;
    const tooClose = mounds.some(
      (m, idx) => idx !== skipIndex && m.phase !== 'waiting' && Math.abs(m.xRatio - candidate) < 0.115,
    );
    if (!tooClose) return candidate;
  }
  return 0.08 + Math.random() * 0.74;
}

function createMound(index: number, initial = false): SnowMound {
  const zones = [0.1, 0.24, 0.39, 0.54, 0.69, 0.81];
  const xRatio = initial
    ? zones[index % zones.length] + (Math.random() * 0.06 - 0.03)
    : 0.08 + Math.random() * 0.76;

  const initialPhases: MoundPhase[] = ['accumulating', 'settled', 'melting', 'accumulating', 'waiting', 'settled'];
  const phase: MoundPhase = initial ? initialPhases[index % initialPhases.length] : 'accumulating';
  const durationByPhase: Record<MoundPhase, number> = {
    waiting: 1.2 + Math.random() * 2.2,
    accumulating: 5.2 + Math.random() * 3.6,
    settled: 2.8 + Math.random() * 2.4,
    melting: 4.5 + Math.random() * 3.0,
  };

  return {
    xRatio,
    maxWidth: 185 + Math.random() * 155,
    maxHeight: 44 + Math.random() * 38,
    phase,
    progress: initial ? Math.random() * 0.85 : 0,
    phaseDuration: durationByPhase[phase],
    skew: (Math.random() - 0.5) * 0.24,
    subBumpOffset: (Math.random() > 0.5 ? 1 : -1) * (0.26 + Math.random() * 0.14),
    subBumpScale: 0.62 + Math.random() * 0.24,
    sparklePhase: Math.random() * Math.PI * 2,
    meltDrift: 0,
  };
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
}

function easeInOutQuad(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

/**
 * Dynamic canvas layer along the bottom of the Christmas Hero Banner:
 * Snowflakes gather into soft organic snowdrifts at random positions,
 * sparkle softly at peak height, then smoothly melt away into winter mist
 * before new piles form randomly elsewhere.
 */
export default function ChristmasSnowPiles() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    let width = 0;
    let height = 0;
    let isMobile = false;
    let isVisible = true;
    let rafId = 0;
    let lastTs = performance.now();

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      width = Math.max(320, Math.floor(rect.width));
      height = Math.max(120, Math.floor(rect.height));
      isMobile = width < 768;
      const dpr = isMobile ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const mounds: SnowMound[] = Array.from({ length: MOUND_COUNT }, (_, i) => createMound(i, true));
    const feedFlakes: FeedFlake[] = Array.from({ length: 42 }, (_, i) => ({
      moundIdx: i % MOUND_COUNT,
      xOffset: (Math.random() - 0.5) * 0.9,
      y: Math.random(),
      speed: 0.24 + Math.random() * 0.28,
      radius: 1.2 + Math.random() * 1.9,
      swaySeed: Math.random() * Math.PI * 2,
    }));
    const mist: MistParticle[] = [];

    const drawMoundShape = (
      cx: number,
      baseY: number,
      halfW: number,
      peakH: number,
      skew: number,
      alpha: number,
      glintTime: number,
      isMelting: boolean,
    ) => {
      if (halfW < 8 || peakH < 1.5 || alpha <= 0.01) return;

      const peakX = cx + halfW * skew;
      const topY = baseY - peakH;

      ctx.save();
      ctx.globalAlpha = alpha;

      // Soft ambient shadow right under the snow pile
      const shadowGrad = ctx.createRadialGradient(cx, baseY + 1, halfW * 0.1, cx, baseY + 1, halfW * 1.05);
      shadowGrad.addColorStop(0, 'rgba(15, 23, 42, 0.26)');
      shadowGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = shadowGrad;
      ctx.beginPath();
      ctx.ellipse(cx, baseY + 2, halfW * 1.02, Math.max(4, peakH * 0.24), 0, 0, Math.PI * 2);
      ctx.fill();

      // Main sculpted snowdrift curve
      const bodyGrad = ctx.createLinearGradient(cx, topY, cx, baseY + 4);
      bodyGrad.addColorStop(0, '#ffffff');
      bodyGrad.addColorStop(0.55, '#eef6ff');
      bodyGrad.addColorStop(1, '#c8daf0');

      ctx.beginPath();
      ctx.moveTo(cx - halfW, baseY + 4);
      ctx.bezierCurveTo(
        cx - halfW * 0.62,
        baseY + 1,
        peakX - halfW * 0.42,
        topY,
        peakX,
        topY,
      );
      ctx.bezierCurveTo(
        peakX + halfW * 0.42,
        topY,
        cx + halfW * 0.62,
        baseY + 1,
        cx + halfW,
        baseY + 4,
      );
      ctx.closePath();
      ctx.fillStyle = bodyGrad;
      ctx.fill();

      // Crisp frosted specular highlight along the snow crest
      ctx.beginPath();
      ctx.moveTo(cx - halfW * 0.65, baseY - peakH * 0.28);
      ctx.quadraticCurveTo(peakX, topY - 1, cx + halfW * 0.58, baseY - peakH * 0.3);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = Math.max(1.2, Math.min(2.6, peakH * 0.08));
      ctx.lineCap = 'round';
      ctx.stroke();

      // Subtle glossy wet melt sheen at base when melting
      if (isMelting) {
        const sheen = ctx.createLinearGradient(cx - halfW, baseY, cx + halfW, baseY);
        sheen.addColorStop(0, 'rgba(186, 230, 253, 0)');
        sheen.addColorStop(0.5, 'rgba(186, 230, 253, 0.55)');
        sheen.addColorStop(1, 'rgba(186, 230, 253, 0)');
        ctx.fillStyle = sheen;
        ctx.beginPath();
        ctx.ellipse(cx, baseY + 2, halfW * 0.92, 3.2, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Delicate crystalline sparkles twinkling on the snow surface
      const glint = 0.5 + 0.5 * Math.sin(glintTime * 3.4);
      if (peakH > 8 && glint > 0.35) {
        const sx = peakX - halfW * 0.16;
        const sy = topY + peakH * 0.28;
        const sr = 2.8 * glint;
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.85 * glint).toFixed(2)})`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(sx - sr, sy);
        ctx.lineTo(sx + sr, sy);
        ctx.moveTo(sx, sy - sr);
        ctx.lineTo(sx, sy + sr);
        ctx.stroke();
      }

      ctx.restore();
    };

    const tick = (now: number) => {
      if (document.hidden || !isVisible) {
        rafId = 0;
        return;
      }

      // ~30fps is silky-smooth for slow accumulating/melting snow while cutting GPU/CPU work in half
      if (now - lastTs < 32) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      const dt = Math.min(0.08, (now - lastTs) / 1000);
      lastTs = now;
      const tSec = now / 1000;

      ctx.clearRect(0, 0, width, height);

      // Baseline sits softly atop the bottom snowdrift lip
      const baseY = height - 6;
      const activeCount = isMobile ? 3 : mounds.length;

      for (let i = 0; i < activeCount; i++) {
        const m = mounds[i];
        m.progress += dt / m.phaseDuration;
        m.sparklePhase += dt;

        if (m.progress >= 1) {
          m.progress = 0;
          if (m.phase === 'waiting') {
            m.xRatio = pickNonOverlappingX(mounds, i);
            m.maxWidth = 185 + Math.random() * 160;
            m.maxHeight = 42 + Math.random() * 40;
            m.skew = (Math.random() - 0.5) * 0.24;
            m.subBumpOffset = (Math.random() > 0.5 ? 1 : -1) * (0.26 + Math.random() * 0.14);
            m.subBumpScale = 0.62 + Math.random() * 0.24;
            m.phase = 'accumulating';
            m.phaseDuration = 5.2 + Math.random() * 3.8;
            m.meltDrift = 0;
          } else if (m.phase === 'accumulating') {
            m.phase = 'settled';
            m.phaseDuration = 2.6 + Math.random() * 2.6;
          } else if (m.phase === 'settled') {
            m.phase = 'melting';
            m.phaseDuration = 4.4 + Math.random() * 3.2;
          } else {
            m.phase = 'waiting';
            m.phaseDuration = 1.0 + Math.random() * 2.2;
          }
        }

        if (m.phase === 'waiting') continue;

        let heightFactor = 0;
        let widthFactor = 0;
        let alpha = 1;
        const isMelting = m.phase === 'melting';

        if (m.phase === 'accumulating') {
          const e = easeOutCubic(m.progress);
          heightFactor = e;
          widthFactor = 0.42 + 0.58 * e;
          alpha = Math.min(1, m.progress * 2.4);
        } else if (m.phase === 'settled') {
          heightFactor = 1 + Math.sin(m.progress * Math.PI) * 0.04;
          widthFactor = 1;
          alpha = 1;
        } else if (m.phase === 'melting') {
          const e = easeInOutQuad(m.progress);
          heightFactor = Math.max(0, 1 - e);
          // As snow melts it flattens and spreads slightly wider before fading out
          widthFactor = 1 + e * 0.16;
          alpha = Math.max(0, 1 - Math.pow(e, 1.35));

          // Spawn delicate rising frost mist while melting
          if (Math.random() < dt * 7 && mist.length < 48) {
            const cx = m.xRatio * width;
            const halfW = (m.maxWidth * widthFactor) / 2;
            mist.push({
              x: cx + (Math.random() - 0.5) * halfW * 1.4,
              y: baseY - m.maxHeight * heightFactor * (0.3 + Math.random() * 0.5),
              vx: (Math.random() - 0.5) * 12,
              vy: -10 - Math.random() * 14,
              radius: 2 + Math.random() * 4.5,
              alpha: 0.35 + Math.random() * 0.25,
              life: 0,
              maxLife: 1.1 + Math.random() * 0.9,
            });
          }
        }

        const responsiveScale = width < 640 ? 0.68 : width < 1024 ? 0.85 : 1;
        const cx = m.xRatio * width;
        const halfW = (m.maxWidth * widthFactor * responsiveScale) / 2;
        const peakH = m.maxHeight * heightFactor * responsiveScale;

        // Draw flanking shoulder drifts behind primary crest for fuller, thicker snowbank depth
        drawMoundShape(
          cx + halfW * m.subBumpOffset,
          baseY + 2,
          halfW * m.subBumpScale,
          peakH * (m.subBumpScale + 0.12),
          -m.skew * 0.7,
          alpha * 0.9,
          tSec + m.sparklePhase + 1.4,
          isMelting,
        );
        if (!isMobile) {
          drawMoundShape(
            cx - halfW * m.subBumpOffset * 0.82,
            baseY + 3,
            halfW * (m.subBumpScale * 0.82),
            peakH * (m.subBumpScale * 0.78),
            m.skew * 0.6,
            alpha * 0.84,
            tSec + m.sparklePhase + 2.6,
            isMelting,
          );
        }
        // Primary snowdrift mound
        drawMoundShape(cx, baseY, halfW, peakH, m.skew, alpha * 0.98, tSec + m.sparklePhase, isMelting);
      }

      // Draw localized snowflakes feeding into mounds currently accumulating
      const flakeLimit = isMobile ? 16 : feedFlakes.length;
      for (let fi = 0; fi < flakeLimit; fi++) {
        const flake = feedFlakes[fi];
        if (flake.moundIdx >= activeCount) continue;
        const target = mounds[flake.moundIdx];
        if (!target || target.phase !== 'accumulating') continue;

        flake.y += flake.speed * dt;
        if (flake.y >= 1) {
          flake.y = 0;
          flake.xOffset = (Math.random() - 0.5) * 0.92;
        }

        const cx = target.xRatio * width;
        const sway = Math.sin(tSec * 2.4 + flake.swaySeed) * 8;
        const fx = cx + flake.xOffset * target.maxWidth + sway;
        const fy = flake.y * (baseY - 4);
        const fadeIn = Math.min(1, flake.y * 4);
        const fadeOut = Math.min(1, (1 - flake.y) * 5);

        ctx.beginPath();
        ctx.arc(fx, fy, flake.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.78 * fadeIn * fadeOut).toFixed(2)})`;
        ctx.fill();
      }

      // Update and render gentle melting mist wisps
      for (let i = mist.length - 1; i >= 0; i--) {
        const p = mist[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          mist.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const ratio = p.life / p.maxLife;
        const currentAlpha = p.alpha * (1 - ratio);
        const r = p.radius * (1 + ratio * 0.9);
        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        grad.addColorStop(0, `rgba(224, 242, 254, ${currentAlpha.toFixed(2)})`);
        grad.addColorStop(1, 'rgba(224, 242, 254, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const resumeIfActive = () => {
      if (document.hidden || !isVisible || rafId) return;
      lastTs = performance.now();
      rafId = window.requestAnimationFrame(tick);
    };

    const io = new IntersectionObserver(
      (entries) => {
        isVisible = Boolean(entries[0]?.isIntersecting);
        if (!isVisible && rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        } else if (isVisible) {
          resumeIfActive();
        }
      },
      { threshold: 0.01 },
    );
    io.observe(canvas);

    const onVisibility = () => {
      if (document.hidden && rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      } else if (!document.hidden) {
        resumeIfActive();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 z-[14] h-[210px] overflow-hidden select-none sm:h-[245px]"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
