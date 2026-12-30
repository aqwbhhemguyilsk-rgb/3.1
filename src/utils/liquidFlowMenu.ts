/**
 * Global liquid metaball mini-menu morph engine.
 * Spring physics & smooth-minimum SDF contour ported from menu_27d6ffdf.html
 * (Inigo Quilez smin metaball bridge between trigger button A and frosted mini-menu B).
 *
 * Scoped strictly to compact mini-menus (context menus, dropdowns, popovers) —
 * never runs on full modals, galleries, media viewers, sticker/emoji pickers, or toasts.
 *
 * Closing animation uses a crisp damped retraction that shrinks and fades the
 * glass blob completely before reaching the origin point, with a hard wall-clock
 * safety deadline so no circle/overlay can ever linger over a message or button.
 */

export const LiquidFlowConfig = {
  speed: 22,       // opening spring frequency
  bounce: 0.8,     // opening damping ratio: 1 = no overshoot, 0.3 = jelly
  closeSpeed: 28,  // crisp closing retraction frequency
  closeBounce: 0.96, // nearly critically damped so closing doesn't bounce/linger
  neck: 1,         // smooth-min bridge strength between drop and trigger remnant
};

const clamp = (x: number, a = 0, b = 1): number => Math.max(a, Math.min(b, x));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
}

interface VisualSnap {
  bgColor: string;
  bgImage: string;
  backdropFilter: string;
  borderColor: string;
  radius: number;
  isLight: boolean;
  isOptimized: boolean;
  isChocolate: boolean;
  zIndex: string;
  rect: { left: number; top: number; width: number; height: number };
}

interface TriggerRecord {
  elRef: WeakRef<Element> | null;
  box: Box;
  pointerX: number;
  pointerY: number;
  time: number;
  isSmallButton: boolean;
}

interface TrackedMeta {
  originBox: Box;
  originElRef: WeakRef<Element> | null;
  originIsSmallButton: boolean;
  snap: VisualSnap;
  mountedAt: number;
  lastBox: Box;
  lastRect: { left: number; top: number; width: number; height: number };
}

class Spring {
  x = 0;
  v = 0;
  to = 0;

  step(dt: number, speed: number, bounce: number): void {
    this.v += (speed * speed * (this.to - this.x) - 2 * bounce * speed * this.v) * dt;
    this.x += this.v * dt;
  }

  still(near = 0.004): boolean {
    return Math.abs(this.to - this.x) < near && Math.abs(this.v) < near * 25;
  }

  stop(): void {
    this.x = this.to;
    this.v = 0;
  }
}

/** Signed distance from point (x, y) to rounded rectangle g. Negative inside. */
function edge(x: number, y: number, g: Box): number {
  const a = Math.abs(x - g.x) - g.w / 2 + g.r;
  const b = Math.abs(y - g.y) - g.h / 2 + g.r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - g.r;
}

/** Smooth-minimum union of drop and trigger remnant (creates the liquid neck). */
function both(x: number, y: number, drop: Box, rest: Box, neck: number): number {
  const a = edge(x, y, drop);
  const b = edge(x, y, rest);
  const near = Math.max(0, neck - Math.abs(a - b));
  return Math.min(a, b) - (near * near) / 4 / neck;
}

/** Interpolated metaball geometry between origin A and mini-menu B at progress t. */
function between(t: number, sag: number, lift: number, A: Box, B: Box, isClosing: boolean) {
  const tt = Math.max(t, 0);
  const q = Math.min(tt, 1);
  const R = Math.min(A.w, A.h) / 2;
  const down = B.y < A.y ? -1 : 1;

  // On close, shrink both blobs smoothly toward zero as t approaches 0 so no circle lingers
  const tailScale = isClosing ? clamp(tt / 0.42) : 1;
  const restLess = (1 - 0.34 * q) * tailScale;
  const dropSeed = isClosing ? 0.55 * R * tailScale : 0.85 * R;

  const w = Math.max(2, mix(dropSeed, B.w, tt));
  const h = Math.max(2, mix(dropSeed, B.h, tt));
  const y = mix(A.y, B.y, tt);
  const top = mix(A.y, B.y, 0.37 * q);
  const early = clamp(tt / 0.05 / Math.max(1, LiquidFlowConfig.neck));
  const rawHang = Math.min(sag * Math.abs(B.y - A.y), Math.max(0, h / 2 - (y - top) * down));
  const hang = isClosing ? Math.min(rawHang, 26) : rawHang;

  return {
    drop: {
      x: mix(A.x, B.x, tt),
      y: y + hang * down,
      w,
      h,
      r: Math.min(B.r + hang, w / 2, h / 2),
    },
    rest: {
      x: mix(A.x, B.x, 0.37 * q),
      y: top + (isClosing ? lift * R * 0.45 : lift * R) * down,
      w: Math.max(1, A.w * restLess),
      h: Math.max(1, A.h * restLess),
      r: Math.max(0.5, A.r * restLess),
    },
    neck: Math.max(
      0.001,
      LiquidFlowConfig.neck *
        R *
        1.1 *
        early *
        tailScale *
        (1 - clamp((tt - 0.55) / 0.45))
    ),
  };
}

interface ActiveAnim {
  el: HTMLElement;
  isClosing: boolean;
  startedAt: number;
  maxDurationMs: number;
  layer: HTMLElement;
  cast: HTMLElement;
  castPath: SVGPathElement;
  pane: HTMLElement;
  rim: HTMLElement;
  rimPath: SVGPathElement;
  A: Box;
  B: Box;
  snap: VisualSnap;
  t: Spring;
  sag: Spring;
  lift: Spring;
  way: Spring;
  px: Spring;
  py: Spring;
  lastOriginRect: { left: number; top: number };
  step: (dt: number) => void;
  rest: () => boolean;
  put: () => void;
  draw: () => void;
  cleanup: () => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const TRIGGER_MAX_AGE_MS = 900;
const MIN_CLOSE_LIFETIME_MS = 65;
const MAX_CONCURRENT_CLOSES = 2;
const MAX_OPEN_MS = 650;
const MAX_CLOSE_MS = 280;
const PAD = 26;

const MINI_MENU_MAX_W = 340;
const MINI_MENU_MAX_H = 560;
const MINI_MENU_MIN_W = 92;
const MINI_MENU_MIN_H = 40;

const EXCLUDED_TAGS = new Set([
  'ASIDE',
  'INPUT',
  'TEXTAREA',
  'SELECT',
  'OPTION',
  'SVG',
  'PATH',
  'IMG',
  'VIDEO',
  'AUDIO',
  'CANVAS',
  'IFRAME',
  'SCRIPT',
  'STYLE',
  'LINK',
  'META',
  'BUTTON',
  'SPAN',
  'A',
  'P',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'LABEL',
  'LI',
  'UL',
  'OL',
  'BR',
  'HR',
  'I',
  'B',
  'STRONG',
  'EM',
]);

const TRIGGER_SELECTOR =
  'button, [role="button"], a[href], [role="tab"], [role="menuitem"], .luna-chat-row, .glass-btn, .dark-glass-btn, .glass-btn-accent, .apple-button, [data-chat-id], [data-msg-id]';

// Strictly mini-menus only (context menus, popovers, dropdowns, explicit [data-flow-menu])
const CANDIDATE_SELECTOR =
  '[data-flow-menu="true"], [role="menu"], [role="listbox"], .luna-context-menu, .glass-popover';

const busy = new Set<ActiveAnim>();
const activeByEl = new WeakMap<HTMLElement, ActiveAnim>();
const trackedMeta = new WeakMap<HTMLElement, TrackedMeta>();
const trackedEls = new Set<HTMLElement>();
const activeClosesByTrigger = new Map<string, ActiveAnim>();
let closingCount = 0;

let initialized = false;
let rafRunning = false;
let lastFrameTime = 0;
let lastTrigger: TriggerRecord | null = null;
let pointerCurrentlyDown = false;
let pointerDownId: number | null = null;
let pointerDownX = 0;
let pointerDownY = 0;
let activeDragSession: {
  anim: ActiveAnim;
  el: HTMLElement;
  at: HTMLElement | null;
  far: boolean;
  cleanup: () => void;
} | null = null;
let deafUntil = 0;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getContourSamples(): number {
  if (typeof window === 'undefined') return 128;
  return window.matchMedia?.('(pointer: coarse)').matches ? 96 : 144;
}

function getThemeFlags(): { isLight: boolean; isOptimized: boolean; isChocolate: boolean } {
  const theme = document.documentElement.getAttribute('data-theme') || '';
  return {
    isLight: theme === 'white-glass' || theme === 'white-optimized',
    isOptimized: theme === 'black-optimized' || theme === 'white-optimized',
    isChocolate: theme === 'chocolate',
  };
}

function rectToBox(rect: { left: number; top: number; width: number; height: number }, radius: number): Box {
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  return {
    x: rect.left + w / 2,
    y: rect.top + h / 2,
    w,
    h,
    r: clamp(radius, 0, Math.min(w, h) / 2),
  };
}

function triggerKey(box: Box): string {
  return `${Math.round(box.x / 12)}:${Math.round(box.y / 12)}`;
}

function isTransparentColor(color: string): boolean {
  if (!color || color === 'transparent') return true;
  const m = color.match(/rgba?\(([^)]+)\)/);
  if (!m) return false;
  const parts = m[1].split(/[,\s/]+/).filter(Boolean);
  if (parts.length >= 4) {
    const alpha = parseFloat(parts[3]);
    return Number.isFinite(alpha) && alpha <= 0.02;
  }
  return false;
}

function forceCleanupAllCloses(): void {
  for (const anim of Array.from(busy)) {
    if (anim.isClosing) {
      busy.delete(anim);
      anim.cleanup();
    }
  }
}

function wake(anim: ActiveAnim): void {
  busy.add(anim);
  if (!rafRunning) {
    rafRunning = true;
    lastFrameTime = performance.now();
    window.requestAnimationFrame(frame);
  }
}

function frame(now: number): void {
  const dt = clamp((now - lastFrameTime) / 1000, 0, 0.04);
  lastFrameTime = now;

  for (const anim of Array.from(busy)) {
    if (!anim.isClosing && !anim.el.isConnected) {
      busy.delete(anim);
      anim.cleanup();
      continue;
    }

    const timedOut = now - anim.startedAt >= anim.maxDurationMs;
    if (timedOut) {
      anim.t.stop();
      anim.way.stop();
      anim.sag.stop();
      anim.lift.stop();
      anim.px.stop();
      anim.py.stop();
      busy.delete(anim);
      anim.cleanup();
      continue;
    }

    for (let i = 0; i < 10; i += 1) {
      anim.step(dt / 10);
    }

    const done = anim.rest();
    anim.put();
    anim.draw();

    if (done) {
      busy.delete(anim);
      anim.cleanup();
    }
  }

  if (busy.size > 0) {
    window.requestAnimationFrame(frame);
  } else {
    rafRunning = false;
  }
}

function makeSmallPointerDroplet(
  px: number,
  py: number,
  rect?: DOMRect
): Box {
  const vw = window.innerWidth || 1;
  const vh = window.innerHeight || 1;
  const size = 28;
  const cx = rect && rect.width > 0
    ? clamp(px, Math.max(size / 2, rect.left + 8), Math.min(vw - size / 2, rect.right - 8))
    : clamp(px, size / 2, vw - size / 2);
  const cy = rect && rect.height > 0
    ? clamp(py, Math.max(size / 2, rect.top + 8), Math.min(vh - size / 2, rect.bottom - 8))
    : clamp(py, size / 2, vh - size / 2);
  return { x: cx, y: cy, w: size, h: size, r: size / 2 };
}

function captureTrigger(
  target: EventTarget | null,
  clientX?: number,
  clientY?: number
): void {
  if (!(target instanceof Element)) return;
  if (target.closest('.luna-flow-layer, .luna-flow-ghost')) return;

  const triggerEl = target.closest(TRIGGER_SELECTOR) || target;
  const rect = triggerEl.getBoundingClientRect();

  const px = typeof clientX === 'number' && clientX > 0 ? clientX : rect.left + rect.width / 2;
  const py = typeof clientY === 'number' && clientY > 0 ? clientY : rect.top + rect.height / 2;

  // Treat only genuinely compact buttons (<= 64x52) as button origins.
  // Large elements (message bubbles, chat rows, etc.) get a small 28px droplet at the touch point.
  const isSmallButton =
    rect.width >= 16 &&
    rect.height >= 16 &&
    rect.width <= 64 &&
    rect.height <= 52;

  let box: Box;
  if (isSmallButton) {
    const cs = window.getComputedStyle(triggerEl);
    const radius = parseFloat(cs.borderTopLeftRadius) || Math.min(rect.width, rect.height) / 2;
    const w = Math.min(rect.width, 46);
    const h = Math.min(rect.height, 46);
    box = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      w,
      h,
      r: clamp(radius, 0, Math.min(w, h) / 2),
    };
  } else {
    box = makeSmallPointerDroplet(px, py, rect);
  }

  lastTrigger = {
    elRef: typeof WeakRef !== 'undefined' ? new WeakRef(triggerEl) : null,
    box,
    pointerX: px,
    pointerY: py,
    time: performance.now(),
    isSmallButton,
  };
}

function resolveOriginBox(
  el: HTMLElement,
  panelBox: Box
): { box: Box; elRef: WeakRef<Element> | null; isSmallButton: boolean } {
  const now = performance.now();
  const vw = window.innerWidth || 1;
  const vh = window.innerHeight || 1;

  if (lastTrigger && now - lastTrigger.time <= TRIGGER_MAX_AGE_MS) {
    const liveEl = lastTrigger.elRef?.deref() ?? null;
    if (liveEl && liveEl.isConnected && liveEl !== el && !el.contains(liveEl)) {
      const rect = liveEl.getBoundingClientRect();
      if (lastTrigger.isSmallButton && rect.width >= 16 && rect.height >= 16 && rect.width <= 64 && rect.height <= 52) {
        const cs = window.getComputedStyle(liveEl);
        const radius = parseFloat(cs.borderTopLeftRadius) || Math.min(rect.width, rect.height) / 2;
        const w = Math.min(rect.width, 46);
        const h = Math.min(rect.height, 46);
        return {
          box: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, w, h, r: clamp(radius, 0, Math.min(w, h) / 2) },
          elRef: lastTrigger.elRef,
          isSmallButton: true,
        };
      }
      if (rect.width > 0 && rect.height > 0) {
        return {
          box: makeSmallPointerDroplet(lastTrigger.pointerX, lastTrigger.pointerY, rect),
          elRef: lastTrigger.elRef,
          isSmallButton: false,
        };
      }
    }
    if (lastTrigger.box.w > 0 && lastTrigger.box.h > 0) {
      return {
        box: { ...lastTrigger.box },
        elRef: lastTrigger.elRef,
        isSmallButton: lastTrigger.isSmallButton,
      };
    }
  }

  const parent = el.parentElement;
  if (parent) {
    const expanded = parent.querySelector('[aria-expanded="true"]');
    if (expanded && expanded !== el && !el.contains(expanded)) {
      const rect = expanded.getBoundingClientRect();
      if (rect.width >= 16 && rect.height >= 16 && rect.width <= 64 && rect.height <= 52) {
        const cs = window.getComputedStyle(expanded);
        const radius = parseFloat(cs.borderTopLeftRadius) || Math.min(rect.width, rect.height) / 2;
        return {
          box: rectToBox(rect, radius),
          elRef: typeof WeakRef !== 'undefined' ? new WeakRef(expanded) : null,
          isSmallButton: true,
        };
      }
    }
  }

  const seed = 28;
  const offsetDir = panelBox.y > vh * 0.55 ? 1 : -1;
  const seedY = clamp(
    panelBox.y + offsetDir * Math.min(panelBox.h * 0.36, 56),
    seed / 2 + 8,
    vh - seed / 2 - 8
  );
  return {
    box: { x: clamp(panelBox.x, seed / 2 + 8, vw - seed / 2 - 8), y: seedY, w: seed, h: seed, r: seed / 2 },
    elRef: null,
    isSmallButton: false,
  };
}

function captureVisualSnap(el: HTMLElement, rect: DOMRect): VisualSnap {
  const cs = window.getComputedStyle(el);
  const theme = getThemeFlags();
  const radius = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, rect.width / 2, rect.height / 2);

  const rawBg = cs.backgroundColor;
  const rawImg = cs.backgroundImage;
  const hasImg = Boolean(rawImg && rawImg !== 'none');
  const hasBg = !isTransparentColor(rawBg);

  let bgColor = hasBg ? rawBg : '';
  const bgImage = hasImg ? rawImg : '';
  if (!bgColor && !bgImage) {
    bgColor = theme.isLight
      ? 'rgba(240, 244, 249, 0.9)'
      : theme.isChocolate
        ? 'rgba(28, 13, 6, 0.9)'
        : theme.isOptimized
          ? '#101013'
          : 'rgba(10, 12, 18, 0.86)';
  }

  const rawBackdrop =
    cs.backdropFilter ||
    (cs as CSSStyleDeclaration & { webkitBackdropFilter?: string }).webkitBackdropFilter ||
    '';
  const backdropFilter = theme.isOptimized
    ? 'none'
    : rawBackdrop && rawBackdrop !== 'none'
      ? rawBackdrop
      : 'blur(18px) saturate(160%)';

  const borderColor =
    cs.borderTopColor && !isTransparentColor(cs.borderTopColor)
      ? cs.borderTopColor
      : theme.isLight
        ? 'rgba(148, 163, 184, 0.55)'
        : theme.isChocolate
          ? 'rgba(253, 230, 138, 0.2)'
          : 'rgba(255, 255, 255, 0.16)';

  return {
    bgColor,
    bgImage,
    backdropFilter,
    borderColor,
    radius: Math.max(radius, 12),
    isLight: theme.isLight,
    isOptimized: theme.isOptimized,
    isChocolate: theme.isChocolate,
    zIndex: cs.zIndex,
    rect: {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    },
  };
}

function hasFlowAncestor(el: HTMLElement): boolean {
  let cur = el.parentElement;
  while (cur && cur !== document.body) {
    if (activeByEl.has(cur) || cur.classList.contains('luna-flow-animating')) return true;
    cur = cur.parentElement;
  }
  return false;
}

function isFlowCandidate(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  if (EXCLUDED_TAGS.has(el.tagName)) return false;
  if (el.dataset.lunaFlowDone === '1' || el.dataset.noFlow !== undefined) return false;

  // Never animate anything inside excluded areas (gallery, stickers, emojis, attach sheet, stories)
  if (
    el.closest(
      '.luna-flow-layer, .luna-flow-ghost, [data-no-flow], [data-luna-flow-ignore], .luna-stories-el, .luna-attach-sheet'
    )
  ) {
    return false;
  }

  const cls = el.classList;
  if (
    cls.contains('luna-context-backdrop') ||
    cls.contains('animate-backdrop-in') ||
    cls.contains('luna-chat-composer') ||
    cls.contains('luna-bottom-nav') ||
    cls.contains('luna-search-bar') ||
    cls.contains('luna-chat-row') ||
    cls.contains('luna-playlist-delete-confirm') ||
    cls.contains('glass-bubble-in') ||
    cls.contains('glass-bubble-out') ||
    cls.contains('glass-bubble-deleted')
  ) {
    return false;
  }

  const role = el.getAttribute('role');
  if (role === 'dialog' || role === 'alertdialog' || role === 'status') {
    return false;
  }

  const isMiniMenu =
    el.dataset.flowMenu === 'true' ||
    role === 'menu' ||
    role === 'listbox' ||
    cls.contains('luna-context-menu') ||
    cls.contains('glass-popover');

  if (!isMiniMenu) return false;

  const cs = window.getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden') return false;

  const rect = el.getBoundingClientRect();
  if (
    rect.width < MINI_MENU_MIN_W ||
    rect.height < MINI_MENU_MIN_H ||
    rect.width > MINI_MENU_MAX_W ||
    rect.height > MINI_MENU_MAX_H
  ) {
    return false;
  }

  // Must be floating (fixed/absolute) or explicitly marked data-flow-menu or inside a fixed backdrop
  if (el.dataset.flowMenu !== 'true' && cs.position !== 'fixed' && cs.position !== 'absolute') {
    const parent = el.parentElement;
    const parentCs = parent ? window.getComputedStyle(parent) : null;
    if (!parentCs || parentCs.position !== 'fixed') {
      return false;
    }
  }

  if (hasFlowAncestor(el)) return false;

  return true;
}

function buildLayer(snap: VisualSnap): {
  layer: HTMLElement;
  cast: HTMLElement;
  castPath: SVGPathElement;
  pane: HTMLElement;
  rim: HTMLElement;
  rimPath: SVGPathElement;
} {
  const layer = document.createElement('i');
  layer.className = 'luna-flow-layer';
  layer.setAttribute('aria-hidden', 'true');
  if (snap.zIndex && snap.zIndex !== 'auto') {
    layer.style.zIndex = snap.zIndex;
  }

  const cast = document.createElement('i');
  cast.className = 'luna-flow-cast';
  if (snap.isLight) cast.classList.add('is-light');
  if (snap.isOptimized) cast.classList.add('is-opt');

  const castSvg = document.createElementNS(SVG_NS, 'svg');
  castSvg.setAttribute('aria-hidden', 'true');
  const castPath = document.createElementNS(SVG_NS, 'path');
  castSvg.appendChild(castPath);
  cast.appendChild(castSvg);

  const pane = document.createElement('i');
  pane.className = 'luna-flow-pane';
  if (snap.bgImage) {
    pane.style.backgroundImage = snap.bgImage;
    if (snap.bgColor) pane.style.backgroundColor = snap.bgColor;
  } else {
    pane.style.backgroundColor = snap.bgColor;
  }
  pane.style.backdropFilter = snap.backdropFilter;
  (pane.style as CSSStyleDeclaration & { webkitBackdropFilter?: string }).webkitBackdropFilter =
    snap.backdropFilter;

  const rim = document.createElement('i');
  rim.className = 'luna-flow-rim';
  const rimSvg = document.createElementNS(SVG_NS, 'svg');
  rimSvg.setAttribute('aria-hidden', 'true');
  const rimPath = document.createElementNS(SVG_NS, 'path');
  rimPath.setAttribute('stroke', snap.borderColor);
  rimPath.setAttribute('stroke-width', '1');
  rimPath.setAttribute('fill', 'none');
  rimSvg.appendChild(rimPath);
  rim.appendChild(rimSvg);

  layer.appendChild(cast);
  layer.appendChild(pane);
  layer.appendChild(rim);

  return { layer, cast, castPath, pane, rim, rimPath };
}

function drawMetaball(anim: ActiveAnim): void {
  const { t, sag, lift, A, B, px, py, isClosing } = anim;
  const s = between(t.x, sag.x, lift.x, A, B, isClosing);
  const drop: Box = {
    x: s.drop.x + px.x,
    y: s.drop.y + py.x,
    w: Math.max(2, s.drop.w + Math.abs(px.x) * 0.5),
    h: Math.max(2, s.drop.h + Math.abs(py.x) * 0.5),
    r: s.drop.r,
  };
  const rest = s.rest;
  const neck = s.neck;

  // Smoothly fade the glass silhouette itself as closing reaches the origin point
  const glassOpacity = isClosing ? clamp(t.x / 0.36) : 1;
  anim.pane.style.opacity = String(glassOpacity);
  anim.cast.style.opacity = String(glassOpacity);
  anim.rim.style.opacity = String(glassOpacity);

  if (glassOpacity <= 0.01) {
    return;
  }

  const minX = Math.min(drop.x - drop.w / 2, rest.x - rest.w / 2) - PAD;
  const minY = Math.min(drop.y - drop.h / 2, rest.y - rest.h / 2) - PAD;
  const maxX = Math.max(drop.x + drop.w / 2, rest.x + rest.w / 2) + PAD;
  const maxY = Math.max(drop.y + drop.h / 2, rest.y + rest.h / 2) + PAD;
  const w = Math.max(4, Math.ceil(maxX - minX));
  const h = Math.max(4, Math.ceil(maxY - minY));

  const lx = minX - anim.lastOriginRect.left;
  const ly = minY - anim.lastOriginRect.top;

  const far = drop.w + drop.h + rest.w;
  const samples = getContourSamples();
  const stepAngle = (Math.PI * 2) / samples;
  const points: string[] = [];

  for (let i = 0; i < samples; i += 1) {
    const a = i * stepAngle;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    let r = far;
    for (let j = 0; j < 26; j += 1) {
      const d = both(drop.x + c * r, drop.y + sn * r, drop, rest, neck);
      r -= d;
      if (d < 0.05) break;
    }
    const pxOut = drop.x + c * r - minX;
    const pyOut = drop.y + sn * r - minY;
    points.push(`${pxOut.toFixed(1)} ${pyOut.toFixed(1)}`);
  }

  const d = `M${points.join('L')}Z`;

  for (const child of [anim.cast, anim.pane, anim.rim]) {
    child.style.left = `${lx.toFixed(1)}px`;
    child.style.top = `${ly.toFixed(1)}px`;
    child.style.width = `${w}px`;
    child.style.height = `${h}px`;
  }

  const paneClip = `path("${d}")`;
  anim.pane.style.clipPath = paneClip;
  (anim.pane.style as CSSStyleDeclaration & { webkitClipPath?: string }).webkitClipPath = paneClip;

  const castClip = `path(evenodd, "M0 0H${w}V${h}H0Z${d}")`;
  anim.cast.style.clipPath = castClip;
  (anim.cast.style as CSSStyleDeclaration & { webkitClipPath?: string }).webkitClipPath = castClip;
  anim.castPath.setAttribute('d', d);
  anim.rimPath.setAttribute('d', d);
}

function applyContentTransform(anim: ActiveAnim): void {
  const { t, sag, lift, way, px, py, A, B, el, isClosing } = anim;
  const s = between(t.x, sag.x, lift.x, A, B, isClosing);
  const dropX = s.drop.x + px.x;
  const dropY = s.drop.y + py.x;
  const dropW = s.drop.w + Math.abs(px.x) * 0.5;
  const dropH = s.drop.h + Math.abs(py.x) * 0.5;

  const tt = clamp(t.x);
  const wv = clamp(way.x);
  const dx = dropX - B.x;
  const dy = dropY - B.y;
  const sx = Math.max(0.05, dropW / Math.max(1, B.w));
  const sy = Math.max(0.05, dropH / Math.max(1, B.h));

  const moving = Math.abs(dx) + Math.abs(dy) + Math.abs(sx - 1) + Math.abs(sy - 1) > 0.001;
  el.style.transform = moving
    ? `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`
    : '';

  const come = clamp((tt - 0.3) / 0.7);
  const leave = clamp((tt - 0.74) / 0.22);
  el.style.opacity = String(mix(leave, come, wv));

  const blur = 10 * (1 - tt);
  el.style.filter = blur > 0.3 ? `blur(${blur.toFixed(2)}px)` : '';
}

function endDragSession(): void {
  if (!activeDragSession) return;
  activeDragSession.cleanup();
  activeDragSession = null;
}

function startDragToSelect(anim: ActiveAnim): void {
  if (!pointerCurrentlyDown) return;
  endDragSession();

  const el = anim.el;
  const fromX = pointerDownX;
  const fromY = pointerDownY;
  const session = {
    anim,
    el,
    at: null as HTMLElement | null,
    far: false,
    cleanup: () => {},
  };

  const setMark = (item: HTMLElement | null) => {
    const valid = item && el.contains(item) ? item : null;
    if (valid !== session.at) {
      session.at?.classList.remove('luna-flow-at');
      valid?.classList.add('luna-flow-at');
      session.at = valid;
    }
  };

  const onMove = (m: PointerEvent) => {
    if (pointerDownId !== null && m.pointerId !== pointerDownId) return;
    const dx = m.clientX - fromX;
    const dy = m.clientY - fromY;
    if (!session.far && Math.hypot(dx, dy) < 10) return;
    session.far = true;

    const hit = document
      .elementFromPoint(m.clientX, m.clientY)
      ?.closest<HTMLElement>('button, [role="menuitem"], [role="menuitemcheckbox"], [role="option"]');
    setMark(hit ?? null);

    const over = (p: number, c: number, half: number) =>
      26 * Math.tanh((Math.sign(p - c) * Math.max(0, Math.abs(p - c) - half)) / 75);
    anim.px.to = over(m.clientX, anim.B.x, anim.B.w / 2);
    anim.py.to = over(m.clientY, anim.B.y, anim.B.h / 2);
    wake(anim);
  };

  const onUp = (m: PointerEvent) => {
    if (pointerDownId !== null && m.pointerId !== pointerDownId) return;
    const chosen = m.type === 'pointerup' && session.far ? session.at : null;
    const wasFar = session.far;
    setMark(null);
    anim.px.to = 0;
    anim.py.to = 0;
    if (anim.el.isConnected) wake(anim);
    endDragSession();
    if (wasFar) {
      deafUntil = performance.now() + 350;
      if (chosen) chosen.click();
    }
  };

  session.cleanup = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    setMark(null);
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  activeDragSession = session;
}

function createAnimation(
  el: HTMLElement,
  A: Box,
  B: Box,
  snap: VisualSnap,
  isClosing: boolean
): ActiveAnim {
  const { layer, cast, castPath, pane, rim, rimPath } = buildLayer(snap);

  if (isClosing) {
    if (el.style.zIndex) {
      layer.style.zIndex = el.style.zIndex;
    }
    document.body.appendChild(layer);
    document.body.appendChild(el);
  } else if (el.parentNode) {
    el.parentNode.insertBefore(layer, el);
  } else {
    document.body.appendChild(layer);
  }

  el.classList.add('luna-flow-animating');
  el.style.transformOrigin = '50% 50%';
  el.style.willChange = 'transform, opacity, filter';

  const t = new Spring();
  const sag = new Spring();
  const lift = new Spring();
  const way = new Spring();
  const px = new Spring();
  const py = new Spring();

  if (isClosing) {
    t.x = 1;
    t.to = 0;
    way.x = 1;
    way.to = 0;
  } else {
    t.x = 0;
    t.to = 1;
    way.x = 0;
    way.to = 1;
  }

  const originRect = layer.getBoundingClientRect();
  const tKey = triggerKey(A);

  const anim: ActiveAnim = {
    el,
    isClosing,
    startedAt: performance.now(),
    maxDurationMs: isClosing ? MAX_CLOSE_MS : MAX_OPEN_MS,
    layer,
    cast,
    castPath,
    pane,
    rim,
    rimPath,
    A,
    B,
    snap,
    t,
    sag,
    lift,
    way,
    px,
    py,
    lastOriginRect: { left: originRect.left, top: originRect.top },
    step(dt: number) {
      const opening = !this.isClosing;
      this.t.step(
        dt,
        opening ? LiquidFlowConfig.speed : LiquidFlowConfig.closeSpeed,
        opening ? LiquidFlowConfig.bounce : LiquidFlowConfig.closeBounce
      );
      this.way.step(dt, 46, 1);
      this.sag.to = opening
        ? Math.max(0, (1.9 * this.t.v) / LiquidFlowConfig.speed)
        : Math.max(0, (-0.55 * this.t.v) / LiquidFlowConfig.closeSpeed) *
          Math.pow(clamp(this.t.x), 1.8);
      this.sag.step(dt, opening ? 45 : 76, 1);
      this.lift.to = opening ? 0 : (0.9 * this.t.v) / LiquidFlowConfig.closeSpeed;
      this.lift.step(dt, 30, 0.9);
      this.px.step(dt, 22, 0.7);
      this.py.step(dt, 22, 0.7);
    },
    rest() {
      if (this.isClosing && this.t.x <= 0.045) {
        return true;
      }
      return (
        [this.t, this.sag, this.lift, this.way].every((s) => s.still()) &&
        this.px.still(0.08) &&
        this.py.still(0.08)
      );
    },
    put() {
      applyContentTransform(this);
    },
    draw() {
      drawMetaball(this);
    },
    cleanup() {
      if (this.isClosing) {
        closingCount = Math.max(0, closingCount - 1);
        if (activeClosesByTrigger.get(tKey) === this) {
          activeClosesByTrigger.delete(tKey);
        }
        this.layer.remove();
        this.el.remove();
      } else {
        this.layer.remove();
        this.el.classList.remove('luna-flow-animating');
        this.el.style.transform = '';
        this.el.style.opacity = '';
        this.el.style.filter = '';
        this.el.style.transformOrigin = '';
        this.el.style.willChange = '';
        activeByEl.delete(this.el);

        const meta = trackedMeta.get(this.el);
        if (meta && this.el.isConnected) {
          const r = this.el.getBoundingClientRect();
          if (r.width >= 24 && r.height >= 24) {
            meta.lastBox = rectToBox(r, meta.snap.radius);
            meta.lastRect = { left: r.left, top: r.top, width: r.width, height: r.height };
          }
        }
      }
    },
  };

  if (isClosing) {
    closingCount += 1;
    const prev = activeClosesByTrigger.get(tKey);
    if (prev) {
      busy.delete(prev);
      prev.cleanup();
    }
    activeClosesByTrigger.set(tKey, anim);
  } else {
    const prevClose = activeClosesByTrigger.get(tKey);
    if (prevClose) {
      busy.delete(prevClose);
      prevClose.cleanup();
    }
    activeByEl.set(el, anim);
  }

  anim.put();
  anim.draw();
  wake(anim);

  if (!isClosing) {
    startDragToSelect(anim);
  }

  return anim;
}

function animateOpen(el: HTMLElement): void {
  if (!isFlowCandidate(el)) return;
  el.dataset.lunaFlowDone = '1';

  const rect = el.getBoundingClientRect();
  const snap = captureVisualSnap(el, rect);
  const B = rectToBox(rect, snap.radius);
  const { box: A, elRef, isSmallButton } = resolveOriginBox(el, B);

  trackedMeta.set(el, {
    originBox: A,
    originElRef: elRef,
    originIsSmallButton: isSmallButton,
    snap,
    mountedAt: performance.now(),
    lastBox: B,
    lastRect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
  });
  trackedEls.add(el);

  if (prefersReducedMotion()) return;
  createAnimation(el, A, B, snap, false);
}

function refreshTrackedBounds(): void {
  for (const el of Array.from(trackedEls)) {
    if (!el.isConnected) {
      trackedEls.delete(el);
      continue;
    }
    if (activeByEl.has(el)) continue;
    const meta = trackedMeta.get(el);
    if (!meta) continue;
    const r = el.getBoundingClientRect();
    if (r.width >= 24 && r.height >= 24) {
      meta.lastBox = rectToBox(r, meta.snap.radius);
      meta.lastRect = { left: r.left, top: r.top, width: r.width, height: r.height };
    }
  }
}

function sanitizeGhostClone(clone: HTMLElement): void {
  clone.removeAttribute('id');
  clone.removeAttribute('tabindex');
  clone.removeAttribute('autofocus');
  clone.setAttribute('aria-hidden', 'true');
  clone.setAttribute('inert', '');

  clone.querySelectorAll('[id], [autofocus], [tabindex], video, audio, iframe').forEach((node) => {
    node.removeAttribute('id');
    node.removeAttribute('autofocus');
    node.removeAttribute('tabindex');
    if (node instanceof HTMLMediaElement) {
      try {
        node.pause();
        node.muted = true;
      } catch {
        // ignore
      }
    } else if (node instanceof HTMLIFrameElement) {
      node.remove();
    }
  });
}

function animateClose(el: HTMLElement): void {
  trackedEls.delete(el);
  if (prefersReducedMotion() || document.hidden) return;
  if (closingCount >= MAX_CONCURRENT_CLOSES) return;

  const running = activeByEl.get(el);
  if (running) {
    busy.delete(running);
    running.layer.remove();
    activeByEl.delete(el);
  }

  const meta = trackedMeta.get(el);
  if (!meta) return;
  if (performance.now() - meta.mountedAt < MIN_CLOSE_LIFETIME_MS) return;

  const { lastRect, lastBox, snap, originElRef, originIsSmallButton } = meta;
  if (lastRect.width < 40 || lastRect.height < 28) return;

  // Keep closing origin compact: never let a message bubble or large card turn into a huge circle!
  let A = meta.originBox;
  if (originIsSmallButton) {
    const liveOrigin = originElRef?.deref() ?? null;
    if (liveOrigin && liveOrigin.isConnected) {
      const or = liveOrigin.getBoundingClientRect();
      if (or.width >= 16 && or.height >= 16 && or.width <= 64 && or.height <= 52) {
        const ocs = window.getComputedStyle(liveOrigin);
        const w = Math.min(or.width, 46);
        const h = Math.min(or.height, 46);
        A = {
          x: or.left + or.width / 2,
          y: or.top + or.height / 2,
          w,
          h,
          r: clamp(parseFloat(ocs.borderTopLeftRadius) || Math.min(w, h) / 2, 0, Math.min(w, h) / 2),
        };
      }
    }
  } else {
    // Message / large area origin -> compact 26px droplet
    A = { x: A.x, y: A.y, w: 26, h: 26, r: 13 };
  }

  const hasHeavyEmbed = Boolean(el.querySelector('iframe, video'));
  const ghost = hasHeavyEmbed ? document.createElement('div') : (el.cloneNode(true) as HTMLElement);
  if (!hasHeavyEmbed) {
    sanitizeGhostClone(ghost);
  }

  ghost.className = `${ghost.className} luna-flow-ghost`.trim();
  ghost.style.position = 'fixed';
  ghost.style.left = `${lastRect.left.toFixed(1)}px`;
  ghost.style.top = `${lastRect.top.toFixed(1)}px`;
  ghost.style.width = `${lastRect.width.toFixed(1)}px`;
  ghost.style.height = `${lastRect.height.toFixed(1)}px`;
  ghost.style.right = 'auto';
  ghost.style.bottom = 'auto';
  ghost.style.margin = '0';
  ghost.style.pointerEvents = 'none';
  ghost.style.zIndex = snap.zIndex && snap.zIndex !== 'auto' ? snap.zIndex : '9998';

  createAnimation(ghost, A, lastBox, snap, true);
}

function scanAddedNode(node: Node, out: HTMLElement[]): void {
  if (!(node instanceof HTMLElement)) return;
  if (node.classList.contains('luna-flow-layer') || node.classList.contains('luna-flow-ghost')) {
    return;
  }

  if (node.matches(CANDIDATE_SELECTOR)) {
    out.push(node);
  }
  node.querySelectorAll<HTMLElement>(CANDIDATE_SELECTOR).forEach((el) => out.push(el));
}

function scanRemovedNode(node: Node): void {
  if (!(node instanceof HTMLElement)) return;
  if (node.classList.contains('luna-flow-layer') || node.classList.contains('luna-flow-ghost')) {
    return;
  }

  if (trackedMeta.has(node)) {
    animateClose(node);
    return;
  }

  node.querySelectorAll<HTMLElement>('[data-luna-flow-done="1"]').forEach((el) => {
    if (trackedMeta.has(el)) {
      animateClose(el);
    }
  });
}

export function initLiquidFlowMenus(): void {
  if (initialized || typeof document === 'undefined' || typeof window === 'undefined') return;
  initialized = true;

  document.addEventListener(
    'pointerdown',
    (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pointerCurrentlyDown = true;
      pointerDownId = e.pointerId;
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
      refreshTrackedBounds();
      captureTrigger(e.target, e.clientX, e.clientY);
    },
    true
  );

  const endPointer = (e: PointerEvent) => {
    if (pointerDownId === null || e.pointerId === pointerDownId) {
      pointerCurrentlyDown = false;
      pointerDownId = null;
    }
  };
  window.addEventListener('pointerup', endPointer, true);
  window.addEventListener('pointercancel', endPointer, true);

  document.addEventListener(
    'contextmenu',
    (e: MouseEvent) => {
      refreshTrackedBounds();
      captureTrigger(e.target, e.clientX, e.clientY);
    },
    true
  );

  document.addEventListener(
    'click',
    (e: MouseEvent) => {
      if (performance.now() < deafUntil && e.isTrusted) {
        e.stopPropagation();
        e.preventDefault();
        return;
      }
      if (!e.detail) {
        refreshTrackedBounds();
        captureTrigger(e.target);
      }
    },
    true
  );

  document.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        captureTrigger(e.target);
      } else if (e.key === 'Escape') {
        refreshTrackedBounds();
      }
    },
    true
  );

  window.addEventListener('resize', refreshTrackedBounds, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) forceCleanupAllCloses();
  });
  window.addEventListener('pagehide', forceCleanupAllCloses);

  const observer = new MutationObserver((mutations) => {
    const added: HTMLElement[] = [];
    for (const m of mutations) {
      if (m.removedNodes.length > 0) {
        m.removedNodes.forEach((n) => scanRemovedNode(n));
      }
      if (m.addedNodes.length > 0) {
        m.addedNodes.forEach((n) => scanAddedNode(n, added));
      }
    }

    if (added.length === 0) return;

    const unique = Array.from(new Set(added));
    for (const el of unique) {
      if (!el.isConnected) continue;
      if (el.dataset.lunaFlowDone === '1') continue;
      animateOpen(el);
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });
}
