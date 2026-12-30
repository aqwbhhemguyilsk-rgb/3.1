/**
 * Lightweight, zero-dependency iOS 26-style Liquid Glass spring-physics controller.
 * Adds frame-rate-independent outward lift ("grow"), responsive 360° elastic finger-follow
 * dragging ("lean" with velocity squash & stretch), radial specular spotlight tracking
 * (--ab-x / --ab-y), keyboard feedback (Space/Enter), click suppression after drag,
 * and smooth interruptible spring rebound on release.
 */

interface SpringState {
  x: number;
  vx: number;
  target: number;
}

interface ButtonAnim {
  el: HTMLElement;
  scaleX: SpringState;
  scaleY: SpringState;
  tx: SpringState;
  ty: SpringState;
  pressed: boolean;
  dragging: boolean;
  rafId: number | null;
  lastTime: number;
}

export const AppleButtonsConfig = {
  /** Outward expansion in pixels when pressed */
  grow: 10,
  /** Maximum damped elastic follow distance in pixels when dragged in any direction */
  lean: 56,
  /** Spring speed multiplier */
  speed: 1,
};

const ELASTIC_SELECTOR =
  '.apple-button, .glass-btn, .glass-btn-accent, .dark-glass-btn, .dark-glass-btn-round, [data-liquid-drag="true"]';
const DRAG_ENGAGE_PX = 6;
const CLICK_SUPPRESS_PX = 14;

let initialized = false;
const activeAnims = new WeakMap<HTMLElement, ButtonAnim>();
let currentPointerEl: HTMLElement | null = null;
let currentPointerId: number | null = null;
let originX = 0;
let originY = 0;
let maxDragDist = 0;
let lastMoveX = 0;
let lastMoveY = 0;
let lastMoveTime = 0;
let suppressClickEl: HTMLElement | null = null;
let suppressClickTimer: number | null = null;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isDisabled(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled) return true;
  if (el.getAttribute('aria-disabled') === 'true') return true;
  return false;
}

function findAppleButton(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest<HTMLElement>(ELASTIC_SELECTOR);
  if (!el) return null;
  // Never hijack buttons inside the draggable bottom nav pill or WebGL Studio canvas
  if (el.closest('.luna-nav-pill, [data-no-flow], [data-no-elastic]')) return null;
  // Skip tiny inline icon buttons inside dense text/rows or inputs
  if (el.matches('input, textarea, select')) return null;
  return el;
}

function stepSpring(s: SpringState, stiffness: number, damping: number, dt: number): boolean {
  const force = -stiffness * (s.x - s.target) - damping * s.vx;
  s.vx += force * dt;
  s.x += s.vx * dt;
  const settled = Math.abs(s.x - s.target) < 0.001 && Math.abs(s.vx) < 0.003;
  if (settled) {
    s.x = s.target;
    s.vx = 0;
  }
  return settled;
}

function getOrCreateAnim(el: HTMLElement): ButtonAnim {
  let anim = activeAnims.get(el);
  if (!anim) {
    anim = {
      el,
      scaleX: {x: 1, vx: 0, target: 1},
      scaleY: {x: 1, vx: 0, target: 1},
      tx: {x: 0, vx: 0, target: 0},
      ty: {x: 0, vx: 0, target: 0},
      pressed: false,
      dragging: false,
      rafId: null,
      lastTime: 0,
    };
    activeAnims.set(el, anim);
  }
  return anim;
}

function ensureLoop(anim: ButtonAnim): void {
  if (anim.rafId !== null) return;
  anim.lastTime = performance.now();

  const tick = (now: number) => {
    if (!anim.el.isConnected) {
      anim.rafId = null;
      return;
    }
    const rawDt = (now - anim.lastTime) / 1000;
    anim.lastTime = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt)) * AppleButtonsConfig.speed;

    // Pressed feels snappy and liquid; release springs back with crisp iOS overshoot
    const kPos = anim.pressed ? (anim.dragging ? 520 : 420) : 290;
    const cPos = anim.pressed ? (anim.dragging ? 28 : 24) : 17;
    const kScale = anim.pressed ? 400 : 280;
    const cScale = anim.pressed ? 24 : 16;

    let sxDone = true;
    let syDone = true;
    let xDone = true;
    let yDone = true;
    for (let i = 0; i < 4; i += 1) {
      sxDone = stepSpring(anim.scaleX, kScale, cScale, dt / 4);
      syDone = stepSpring(anim.scaleY, kScale, cScale, dt / 4);
      xDone = stepSpring(anim.tx, kPos, cPos, dt / 4);
      yDone = stepSpring(anim.ty, kPos, cPos, dt / 4);
    }

    if (sxDone && syDone && xDone && yDone && !anim.pressed) {
      anim.el.style.transform = '';
      anim.el.style.willChange = '';
      delete anim.el.dataset.abDragging;
      anim.rafId = null;
      return;
    }

    anim.el.style.transform = `translate3d(${anim.tx.x.toFixed(2)}px, ${anim.ty.x.toFixed(2)}px, 0) scale(${anim.scaleX.x.toFixed(4)}, ${anim.scaleY.x.toFixed(4)})`;
    anim.rafId = window.requestAnimationFrame(tick);
  };

  anim.rafId = window.requestAnimationFrame(tick);
}

function updateLightSpot(el: HTMLElement, clientX: number, clientY: number, knownRect?: DOMRect): void {
  const rect = knownRect ?? el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
  const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
  el.style.setProperty('--ab-x', `${x.toFixed(1)}px`);
  el.style.setProperty('--ab-y', `${y.toFixed(1)}px`);
}

function computePressedScale(el: HTMLElement, knownRect?: DOMRect): number {
  const rect = knownRect ?? el.getBoundingClientRect();
  const base = Math.max(rect.width, rect.height, 40);
  const grow = AppleButtonsConfig.grow;
  return Math.min(1.12, Math.max(1.035, (base + grow) / base));
}

function elasticFollow(delta: number, limit: number): number {
  if (limit <= 0) return 0;
  // Responsive near-1:1 follow for small/medium pulls, silky tanh cushion near max range
  return limit * Math.tanh(delta / (limit * 1.15));
}

function pressButton(el: HTMLElement, clientX?: number, clientY?: number): void {
  if (isDisabled(el)) return;
  el.dataset.abPressed = 'true';

  const rect = el.getBoundingClientRect();
  if (clientX !== undefined && clientY !== undefined) {
    updateLightSpot(el, clientX, clientY, rect);
  } else {
    el.style.setProperty('--ab-x', `${(rect.width / 2).toFixed(1)}px`);
    el.style.setProperty('--ab-y', `${(rect.height / 2).toFixed(1)}px`);
  }

  if (prefersReducedMotion()) return;

  const anim = getOrCreateAnim(el);
  anim.pressed = true;
  anim.dragging = false;
  anim.el.style.willChange = 'transform';
  const baseScale = computePressedScale(el, rect);
  anim.scaleX.target = baseScale;
  anim.scaleY.target = baseScale;
  ensureLoop(anim);
}

function releaseButton(el: HTMLElement): void {
  delete el.dataset.abPressed;
  if (prefersReducedMotion()) {
    delete el.dataset.abDragging;
    return;
  }

  const anim = getOrCreateAnim(el);
  anim.pressed = false;
  anim.dragging = false;
  anim.scaleX.target = 1;
  anim.scaleY.target = 1;
  anim.tx.target = 0;
  anim.ty.target = 0;
  ensureLoop(anim);
}

export function initAppleButtons(): void {
  if (initialized || typeof document === 'undefined') return;
  initialized = true;

  document.addEventListener(
    'pointerdown',
    (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const el = findAppleButton(e.target);
      if (!el || isDisabled(el)) return;
      currentPointerEl = el;
      currentPointerId = e.pointerId;
      originX = e.clientX;
      originY = e.clientY;
      lastMoveX = e.clientX;
      lastMoveY = e.clientY;
      lastMoveTime = performance.now();
      maxDragDist = 0;
      pressButton(el, e.clientX, e.clientY);
    },
    {passive: true}
  );

  document.addEventListener(
    'pointermove',
    (e: PointerEvent) => {
      const el = currentPointerEl;
      if (!el || e.pointerId !== currentPointerId) return;
      updateLightSpot(el, e.clientX, e.clientY);
      if (prefersReducedMotion()) return;
      const anim = getOrCreateAnim(el);
      if (!anim.pressed) return;

      const dx = e.clientX - originX;
      const dy = e.clientY - originY;
      const dist = Math.hypot(dx, dy);
      if (dist > maxDragDist) maxDragDist = dist;

      if (!anim.dragging && dist >= DRAG_ENGAGE_PX) {
        anim.dragging = true;
        el.dataset.abDragging = 'true';
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // ignore if unsupported
        }
      }

      if (!anim.dragging) return;

      const now = performance.now();
      const dt = Math.max(4, now - lastMoveTime);
      const vx = (e.clientX - lastMoveX) / dt;
      const vy = (e.clientY - lastMoveY) / dt;
      lastMoveX = e.clientX;
      lastMoveY = e.clientY;
      lastMoveTime = now;

      const pullX = elasticFollow(dx, AppleButtonsConfig.lean);
      const pullY = elasticFollow(dy, AppleButtonsConfig.lean);
      anim.tx.target = pullX;
      anim.ty.target = pullY;

      // Liquid tension squash & stretch along drag direction + velocity
      const baseScale = computePressedScale(el);
      const pullNorm = Math.min(1, dist / 90);
      const velMag = Math.min(1, Math.hypot(vx, vy) / 1.8);
      const stretchMag = pullNorm * 0.065 + velMag * 0.045;
      const angle = Math.atan2(dy, dx);
      const horizBias = Math.abs(Math.cos(angle)) - Math.abs(Math.sin(angle));

      anim.scaleX.target = baseScale + stretchMag * (0.45 + horizBias * 0.75);
      anim.scaleY.target = baseScale + stretchMag * (0.45 - horizBias * 0.75);
      ensureLoop(anim);
    },
    {passive: true}
  );

  const endPointer = (e: PointerEvent) => {
    if (!currentPointerEl) return;
    if (currentPointerId !== null && e.pointerId !== currentPointerId) return;
    const el = currentPointerEl;
    const draggedEnough = maxDragDist >= CLICK_SUPPRESS_PX;
    if (currentPointerId !== null && el.hasPointerCapture?.(currentPointerId)) {
      try {
        el.releasePointerCapture(currentPointerId);
      } catch {
        // ignore
      }
    }
    currentPointerEl = null;
    currentPointerId = null;
    maxDragDist = 0;

    if (draggedEnough) {
      suppressClickEl = el;
      if (suppressClickTimer !== null) window.clearTimeout(suppressClickTimer);
      suppressClickTimer = window.setTimeout(() => {
        suppressClickEl = null;
        suppressClickTimer = null;
      }, 180);
    }

    releaseButton(el);
  };

  document.addEventListener('pointerup', endPointer, {passive: true});
  document.addEventListener('pointercancel', endPointer, {passive: true});

  // Prevent accidental click trigger when user intentionally dragged a button around
  document.addEventListener(
    'click',
    (e: MouseEvent) => {
      if (!suppressClickEl) return;
      if (e.target instanceof Node && suppressClickEl.contains(e.target)) {
        e.preventDefault();
        e.stopPropagation();
      }
      suppressClickEl = null;
      if (suppressClickTimer !== null) {
        window.clearTimeout(suppressClickTimer);
        suppressClickTimer = null;
      }
    },
    true
  );

  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.repeat || (e.key !== ' ' && e.key !== 'Enter')) return;
    const el = findAppleButton(e.target);
    if (!el || isDisabled(el)) return;
    pressButton(el);
  });

  document.addEventListener('keyup', (e: KeyboardEvent) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    const el = findAppleButton(e.target);
    if (!el) return;
    releaseButton(el);
  });

  document.addEventListener(
    'blur',
    (e: FocusEvent) => {
      const el = findAppleButton(e.target);
      if (!el || el.dataset.abPressed !== 'true') return;
      releaseButton(el);
    },
    true
  );
}
