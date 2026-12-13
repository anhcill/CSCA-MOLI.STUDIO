'use client';

import { useEffect, useRef } from 'react';

interface Snowflake {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  opacity: number;
  phase: number;
  swayAmp: number;
  layer: 'far' | 'mid' | 'bokeh';
}

/**
 * Lightweight 60fps Canvas snowfall overlay with 3 natural depth layers
 * (fine distant flurries, crisp midground snow, and soft foreground bokeh).
 * Automatically pauses when tab is hidden or prefers-reduced-motion is set.
 */
export default function ChristmasSnowfall({ count = 82 }: { count?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let isMobile = false;
    let isVisible = true;
    let rafId = 0;
    let lastRenderTs = 0;

    const createFlake = (randomY = true): Snowflake => {
      const roll = Math.random();
      if (roll > 0.8) {
        // Foreground dreamy soft bokeh flakes
        return {
          x: Math.random() * Math.max(width, 1),
          y: randomY ? Math.random() * Math.max(height, 1) : -16,
          r: 3.1 + Math.random() * 2.5,
          vy: 0.65 + Math.random() * 0.65,
          vx: -0.22 + Math.random() * 0.44,
          opacity: 0.34 + Math.random() * 0.26,
          phase: Math.random() * Math.PI * 2,
          swayAmp: 0.35 + Math.random() * 0.55,
          layer: 'bokeh',
        };
      }
      if (roll > 0.35) {
        // Midground crisp clearly visible flakes
        return {
          x: Math.random() * Math.max(width, 1),
          y: randomY ? Math.random() * Math.max(height, 1) : -12,
          r: 1.6 + Math.random() * 1.4,
          vy: 0.45 + Math.random() * 0.6,
          vx: -0.18 + Math.random() * 0.36,
          opacity: 0.62 + Math.random() * 0.3,
          phase: Math.random() * Math.PI * 2,
          swayAmp: 0.25 + Math.random() * 0.45,
          layer: 'mid',
        };
      }
      // Background delicate winter snow dust
      return {
        x: Math.random() * Math.max(width, 1),
        y: randomY ? Math.random() * Math.max(height, 1) : -8,
        r: 0.95 + Math.random() * 0.9,
        vy: 0.25 + Math.random() * 0.38,
        vx: -0.12 + Math.random() * 0.24,
        opacity: 0.42 + Math.random() * 0.28,
        phase: Math.random() * Math.PI * 2,
        swayAmp: 0.14 + Math.random() * 0.26,
        layer: 'far',
      };
    };

    const flakes: Snowflake[] = [];

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      isMobile = width < 768;
      dpr = isMobile ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount = isMobile ? Math.min(44, Math.max(28, Math.floor(count * 0.35))) : count;
      while (flakes.length < targetCount) flakes.push(createFlake(true));
      if (flakes.length > targetCount) flakes.length = targetCount;
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let tick = 0;
    const render = (now = performance.now()) => {
      if (document.hidden || !isVisible) {
        rafId = 0;
        return;
      }

      // Throttle to ~30fps on mobile to keep scrolling butter-smooth and save battery
      const minFrameMs = isMobile ? 33 : 16;
      if (lastRenderTs && now - lastRenderTs < minFrameMs) {
        if (!prefersReducedMotion) rafId = window.requestAnimationFrame(render);
        return;
      }
      const stepScale = lastRenderTs ? Math.min(2.2, (now - lastRenderTs) / 16.67) : 1;
      lastRenderTs = now;

      ctx.clearRect(0, 0, width, height);
      tick += 0.014 * stepScale;

      for (const f of flakes) {
        if (!prefersReducedMotion) {
          f.y += f.vy * stepScale;
          f.x += (f.vx + Math.sin(tick + f.phase) * f.swayAmp) * stepScale;

          if (f.y > height + 14) {
            f.y = -12;
            f.x = Math.random() * width;
          }
          if (f.x < -16) f.x = width + 12;
          if (f.x > width + 16) f.x = -12;
        }

        if (f.layer === 'bokeh' && !isMobile) {
          const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 2.2);
          grad.addColorStop(0, `rgba(255, 253, 248, ${f.opacity})`);
          grad.addColorStop(0.5, `rgba(255, 250, 240, ${f.opacity * 0.45})`);
          grad.addColorStop(1, 'rgba(255, 250, 240, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * 2.2, 0, Math.PI * 2);
          ctx.fill();
        } else if (f.layer === 'mid' && !isMobile) {
          // Soft subtle halo around crisp white flake on desktop
          const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 1.9);
          grad.addColorStop(0, `rgba(255, 255, 255, ${f.opacity})`);
          grad.addColorStop(0.55, `rgba(248, 251, 255, ${f.opacity * 0.55})`);
          grad.addColorStop(1, 'rgba(248, 251, 255, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * 1.9, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = `rgba(255, 253, 250, ${f.opacity})`;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    const resumeIfActive = () => {
      if (prefersReducedMotion || document.hidden || !isVisible || rafId) return;
      lastRenderTs = performance.now();
      rafId = window.requestAnimationFrame(render);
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

    render();

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        resumeIfActive();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [count]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[12] h-full w-full"
    />
  );
}
