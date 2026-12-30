import React, {useEffect, useRef} from 'react';

interface SnowFlake {
  x: number;
  y: number;
  r: number;
  speedY: number;
  driftX: number;
  phase: number;
  swayAmp: number;
  swaySpeed: number;
  alpha: number;
  tint: string;
  fillStyle: string;
}

interface SnowOverlayProps {
  /** Number of tiny flakes on screen (kept light for smooth mobile rendering) */
  count?: number;
  className?: string;
}

const FLAKE_TINTS = [
  '255, 255, 255',
  '224, 242, 254',
  '186, 230, 253',
];

function createFlake(width: number, height: number, scatterY: boolean): SnowFlake {
  const depth = Math.random(); // 0 = far/tiny/slow, 1 = closer/slightly larger/faster
  const alpha = 0.16 + depth * 0.42;
  const tint = FLAKE_TINTS[Math.floor(Math.random() * FLAKE_TINTS.length)];
  return {
    x: Math.random() * width,
    y: scatterY ? Math.random() * height : -10 - Math.random() * 24,
    r: 0.75 + depth * 1.65,
    speedY: 14 + depth * 28,
    driftX: (Math.random() - 0.5) * 6,
    phase: Math.random() * Math.PI * 2,
    swayAmp: 6 + depth * 14,
    swaySpeed: 0.45 + Math.random() * 0.55,
    alpha,
    tint,
    fillStyle: `rgba(${tint}, ${alpha.toFixed(3)})`,
  };
}

/**
 * Lightweight GPU-friendly canvas overlay rendering subtle, smoothly drifting small snowflakes.
 * Respects prefers-reduced-motion and pauses automatically when the document is hidden.
 */
export const SnowOverlay: React.FC<SnowOverlayProps> = ({
  count = 58,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isLowPowerDevice =
      document.documentElement.classList.contains('is-android-apk') ||
      window.matchMedia?.('(hover: none) and (pointer: coarse)').matches;
    const minFrameMs = isLowPowerDevice ? 36 : 20;
    const maxDpr = isLowPowerDevice ? 1.25 : 2;

    let width = 0;
    let height = 0;
    let rafId = 0;
    let lastTime = performance.now();
    let flakes: SnowFlake[] = [];
    let running = true;

    const resize = () => {
      const parent = canvas.parentElement;
      const nextW = parent?.clientWidth || window.innerWidth;
      const nextH = parent?.clientHeight || window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);

      width = Math.max(1, nextW);
      height = Math.max(1, nextH);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (flakes.length === 0) {
        flakes = Array.from({length: count}, () => createFlake(width, height, true));
      } else {
        for (const f of flakes) {
          if (f.x > width) f.x = Math.random() * width;
          if (f.y > height) f.y = Math.random() * height;
        }
      }
    };

    const draw = (now: number) => {
      if (!running) return;
      if (now - lastTime < minFrameMs) {
        rafId = window.requestAnimationFrame(draw);
        return;
      }
      const dt = Math.min(0.06, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.speedY * dt;
        f.phase += f.swaySpeed * dt;
        f.x += (f.driftX + Math.sin(f.phase) * f.swayAmp) * dt;

        if (f.y > height + 8) {
          flakes[i] = createFlake(width, height, false);
          continue;
        }
        if (f.x < -12) f.x = width + 8;
        else if (f.x > width + 12) f.x = -8;

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = f.fillStyle;
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(draw);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        running = false;
        if (rafId) window.cancelAnimationFrame(rafId);
        rafId = 0;
      } else if (!running) {
        running = true;
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(draw);
      }
    };

    resize();
    rafId = window.requestAnimationFrame(draw);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      running = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [count]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-[1] ${className}`}
    />
  );
};
