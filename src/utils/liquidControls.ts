/**
 * Exact spring-physics engine ported from the user's toggle_fc20d44e.html
 * (iOS Liquid Glass switch & slider with inner lens track, squash/stretch,
 * glass transparency transition, drag rubber-banding, and edge-stretching slider).
 */

export const clamp = (v: number, a = 0, b = 1): number => Math.max(a, Math.min(b, v));

export const rubber = (d: number, max: number): number =>
  (max * d) / (Math.abs(d) + max * 1.4);

export interface LiquidSpring {
  x: number;
  to: number;
  speed: number;
  force: number;
  brake: number;
  tune: (force: number, soft: number) => void;
  step: (dt: number) => void;
}

export function createSpring(x: number, force: number, soft: number): LiquidSpring {
  const s: LiquidSpring = {
    x,
    to: x,
    speed: 0,
    force,
    brake: 2 * soft * Math.sqrt(force),
    tune(f: number, sf: number) {
      s.force = f;
      s.brake = 2 * sf * Math.sqrt(f);
    },
    step(dt: number) {
      s.speed += (s.to - s.x) * s.force * dt;
      s.x += s.speed * dt;
      s.speed -= s.speed * s.brake * dt;
    },
  };
  return s;
}

export interface LiquidBallConfig {
  off: number;
  on: number;
  pressed: number;
  force: number;
  soft: number;
  glass: number;
  stretch: number;
  wide: number;
  track: number;
  way: number;
}

/** Compact iOS Liquid Glass tuning sized to fit cleanly inside app settings rows */
export const SWITCH_CONFIG: LiquidBallConfig = {
  off: 22,
  on: 22,
  pressed: 32,
  force: 380,
  soft: 0.8,
  glass: 1,
  stretch: 0.15,
  wide: 1.46,
  track: 56,
  way: 22,
};

/** Full iOS Liquid Glass tuning for sliders */
export const SLIDER_CONFIG: LiquidBallConfig = {
  off: 22,
  on: 22,
  pressed: 34,
  force: 380,
  soft: 0.8,
  glass: 1,
  stretch: 0.15,
  wide: 1.48,
  track: 64,
  way: 24,
};

export interface LiquidBallInstance {
  el: HTMLElement;
  go: LiquidSpring;
  size: LiquidSpring;
  clear: LiquidSpring;
  wave: LiquidSpring;
  all: LiquidSpring[];
  held: boolean;
  start: number;
  way: number;
  vars: Record<string, string>;
  press: () => void;
  step: (dt: number) => void;
  paint: () => void;
}

export function createLiquidBall(
  el: HTMLElement,
  initialX: number,
  n: LiquidBallConfig
): LiquidBallInstance {
  const go = createSpring(initialX, n.force, n.soft);
  const size = createSpring(initialX > 0.5 ? n.on : n.off, 700, n.soft);
  const clear = createSpring(0, 500, 1);
  const wave = createSpring(0, 330, 0.34);

  const b: LiquidBallInstance = {
    el,
    go,
    size,
    clear,
    wave,
    all: [go, size, clear, wave],
    held: false,
    start: 0,
    way: n.way,
    vars: {},
    press() {
      size.to = n.pressed;
      clear.to = n.glass;
    },
    step(dt: number) {
      if (!b.held && Math.abs(go.to - go.x) < 0.3) {
        size.to = go.to > 0.5 ? n.on : n.off;
        clear.to = 0;
      }
      wave.to = n.stretch * Math.min(1.2, (Math.abs(go.speed) * b.way) / 230);
      for (const s of b.all) s.step(dt);
    },
    paint() {
      const e = wave.x;
      const w = size.x * n.wide * (1 + e);
      const h = size.x / (1 + e);
      el.style.setProperty('--w', `${w.toFixed(2)}px`);
      el.style.setProperty('--h', `${h.toFixed(2)}px`);
      el.style.setProperty('--at', `${(b.start + go.x * b.way).toFixed(2)}px`);
      el.style.setProperty('--on', `${clamp(go.x).toFixed(4)}`);
      el.style.setProperty('--clear', `${clamp(clear.x).toFixed(4)}`);
      el.style.setProperty(
        '--press',
        `${clamp((size.x - n.on) / Math.max(1, n.pressed - n.on)).toFixed(4)}`
      );
      for (const k in b.vars) {
        el.style.setProperty(k, b.vars[k]);
      }
    },
  };
  return b;
}

const liveSet = new Set<LiquidBallInstance>();
let lastFrameTime = 0;
let rafRunning = false;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function tick(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
  lastFrameTime = now;
  const calm = prefersReducedMotion();

  for (const b of liveSet) {
    if (!b.el.isConnected) {
      liveSet.delete(b);
      continue;
    }
    for (let i = 0; i < 4; i += 1) {
      b.step(dt / 4);
    }
    if (calm && !b.held) {
      for (const s of b.all) {
        s.x = s.to;
        s.speed = 0;
      }
    }
    if (
      !b.held &&
      b.all.every((s) => Math.abs(s.to - s.x) + Math.abs(s.speed) / 60 < 0.002)
    ) {
      for (const s of b.all) {
        s.x = s.to;
        s.speed = 0;
      }
      liveSet.delete(b);
    }
    b.paint();
  }

  if (liveSet.size > 0) {
    window.requestAnimationFrame(tick);
  } else {
    rafRunning = false;
  }
}

export function wakeLiquidBall(b: LiquidBallInstance): void {
  if (typeof window === 'undefined') return;
  liveSet.add(b);
  if (!rafRunning) {
    rafRunning = true;
    lastFrameTime = performance.now();
    window.requestAnimationFrame(tick);
  }
}

export function cancelLiquidBall(b: LiquidBallInstance): void {
  liveSet.delete(b);
}
