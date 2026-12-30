/**
 * Apple iOS (--g = 0) modal close animation & spring-grow button physics.
 * Matches the timing and spring curves from the iOS modal reference:
 * - Open:  opacity 0->1, scale 1.05->1, 250ms cubic-bezier(.25,.46,.45,.94) (via CSS .animate-modal-in)
 * - Scrim: opacity 0->dim, 150ms ease-out (via CSS .animate-backdrop-in)
 * - Close: opacity 1->0, scale 1->0.95, 100ms cubic-bezier(.25,.46,.45,.94)
 * - Scrim close: opacity dim->0, 100ms ease-out
 * - Button press grow: Spring(k = 800, z = 0.6), min hold 110ms, +20px visual width expand
 *
 * Strictly applies to compact floating dialog modals — excludes ghosts, mini-menus,
 * galleries/media viewers, sticker/emoji pickers, attach sheets, playlist sheets, and
 * full-viewport screens.
 */

const QUAD_EASING = 'cubic-bezier(0.25, 0.46, 0.45, 0.94)';
const CLOSE_DURATION_MS = 100;
const CLOSE_CLEANUP_MS = 180;
const MODAL_SELECTOR = '[role="dialog"], [role="alertdialog"], .luna-ios-modal';
const EXCLUDED_SELECTOR =
  '[data-ios-ghost], .luna-ios-modal-ghost, .luna-ios-scrim-ghost, [role="menu"], [role="listbox"], .luna-context-menu, .glass-popover, .luna-attach-sheet, .luna-stories-el, .luna-playlist-modal, [data-no-flow-modal], [data-flow-menu="true"]';

interface SpringState {
  v: number;
  to: number;
  s: number;
  k: number;
  c: number;
  btn: HTMLElement;
  releaseTimer: number | null;
  until: number;
  pressed: boolean;
}

interface TrackedModal {
  el: HTMLElement;
  backdrop: HTMLElement | null;
  rect: DOMRect;
  zIndex: number;
  backdropBg: string;
  backdropOpacity: string;
  backdropBlur: string;
  backdropZ: number;
}

let initialized = false;
let observer: MutationObserver | null = null;
const tracked = new Map<HTMLElement, TrackedModal>();
const activeGhosts = new Set<HTMLElement>();
const activeSprings = new Map<HTMLElement, SpringState>();
let springRafId: number | null = null;
let lastSpringFrame = 0;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isGhostNode(node: Node | null): boolean {
  if (!(node instanceof Element)) return false;
  if (activeGhosts.has(node as HTMLElement)) return true;
  if (
    node.hasAttribute('data-ios-ghost') ||
    node.classList.contains('luna-ios-modal-ghost') ||
    node.classList.contains('luna-ios-scrim-ghost')
  ) {
    return true;
  }
  return Boolean(node.closest('[data-ios-ghost], .luna-ios-modal-ghost, .luna-ios-scrim-ghost'));
}

function isExcluded(el: HTMLElement): boolean {
  if (isGhostNode(el)) return true;
  if (el.matches(EXCLUDED_SELECTOR) || el.closest(EXCLUDED_SELECTOR)) return true;
  if (el.querySelector('video, iframe')) return true;
  return false;
}

function isModalCandidate(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (isGhostNode(el)) return false;
  if (!el.matches(MODAL_SELECTOR)) return false;
  if (isExcluded(el)) return false;
  return true;
}

function isLargeOrFullScreenOverlay(rect: DOMRect): boolean {
  if (rect.width >= window.innerWidth * 0.92 && rect.height >= window.innerHeight * 0.9) {
    return true;
  }
  // Skip tall bottom sheets / full-height panels (e.g. playlist, settings drawers)
  if (rect.height >= window.innerHeight * 0.78) {
    return true;
  }
  return false;
}

function findBackdrop(el: HTMLElement): HTMLElement | null {
  const parent = el.parentElement;
  if (!parent || parent === document.body || parent === document.documentElement) {
    return null;
  }
  if (isGhostNode(parent)) return null;
  const cs = window.getComputedStyle(parent);
  if (cs.position !== 'fixed') return null;
  const r = parent.getBoundingClientRect();
  if (r.width >= window.innerWidth * 0.9 && r.height >= window.innerHeight * 0.9) {
    return parent;
  }
  return null;
}

function parseZIndex(el: HTMLElement, fallback: number): number {
  const raw = window.getComputedStyle(el).zIndex;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

function snapshotModal(el: HTMLElement): TrackedModal | null {
  if (!el.isConnected || isExcluded(el)) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width < 120 || rect.height < 64) return null;
  if (isLargeOrFullScreenOverlay(rect)) return null;

  const backdrop = findBackdrop(el);
  const bStyle = backdrop ? window.getComputedStyle(backdrop) : null;
  const backdropZ = backdrop ? parseZIndex(backdrop, 80) : 80;
  const zIndex = Math.max(backdropZ + 1, parseZIndex(el, backdropZ + 1));

  const snap: TrackedModal = {
    el,
    backdrop,
    rect: new DOMRect(rect.left, rect.top, rect.width, rect.height),
    zIndex,
    backdropBg: bStyle?.backgroundColor || 'rgba(0, 0, 0, 0.4)',
    backdropOpacity: bStyle?.opacity || '1',
    backdropBlur: bStyle?.backdropFilter || 'none',
    backdropZ,
  };
  tracked.set(el, snap);
  return snap;
}

function trackSubtree(node: Node): void {
  if (!(node instanceof Element) || isGhostNode(node)) return;
  if (isModalCandidate(node)) {
    window.requestAnimationFrame(() => {
      if (node.isConnected && !isGhostNode(node)) {
        snapshotModal(node);
      }
    });
  }
  const nested = node.querySelectorAll(MODAL_SELECTOR);
  for (let i = 0; i < nested.length; i += 1) {
    const m = nested[i];
    if (isModalCandidate(m)) {
      window.requestAnimationFrame(() => {
        if (m.isConnected && !isGhostNode(m)) {
          snapshotModal(m);
        }
      });
    }
  }
}

function refreshAllSnapshots(): void {
  tracked.forEach((entry, el) => {
    if (!el.isConnected || isGhostNode(el)) {
      tracked.delete(el);
      return;
    }
    snapshotModal(entry.el);
  });
}

function clearGhosts(): void {
  activeGhosts.forEach((g) => {
    if (g.isConnected) g.remove();
  });
  activeGhosts.clear();
}

function sanitizeGhostClone(root: HTMLElement): void {
  root.removeAttribute('id');
  root.removeAttribute('role');
  root.removeAttribute('aria-modal');
  root.removeAttribute('aria-label');
  root.removeAttribute('aria-labelledby');
  root.removeAttribute('aria-describedby');
  root.setAttribute('aria-hidden', 'true');
  root.dataset.iosGhost = '1';

  const withIds = root.querySelectorAll('[id], [role="dialog"], [role="alertdialog"]');
  for (let i = 0; i < withIds.length; i += 1) {
    const child = withIds[i];
    child.removeAttribute('id');
    const role = child.getAttribute('role');
    if (role === 'dialog' || role === 'alertdialog') {
      child.removeAttribute('role');
    }
  }
}

function playCloseGhost(snap: TrackedModal): void {
  if (prefersReducedMotion()) return;
  if (isGhostNode(snap.el)) return;
  if (activeGhosts.size >= 4) return;
  if (snap.el.querySelector('video, iframe')) return;

  const { rect } = snap;
  if (rect.width < 120 || rect.height < 64) return;
  if (isLargeOrFullScreenOverlay(rect)) return;

  const clone = snap.el.cloneNode(true);
  if (!(clone instanceof HTMLElement)) return;
  sanitizeGhostClone(clone);
  clone.classList.remove(
    'animate-modal-in',
    'animate-backdrop-in',
    'luna-playlist-modal-enter',
    'luna-playlist-backdrop-enter'
  );
  clone.classList.add('luna-ios-modal-ghost');
  clone.style.left = `${rect.left}px`;
  clone.style.top = `${rect.top}px`;
  clone.style.width = `${rect.width}px`;
  clone.style.height = `${rect.height}px`;
  clone.style.maxWidth = 'none';
  clone.style.maxHeight = 'none';
  clone.style.zIndex = String(snap.zIndex);
  clone.style.pointerEvents = 'none';
  clone.style.animation = 'none';

  let scrimGhost: HTMLDivElement | null = null;
  if (snap.backdrop && !snap.backdrop.isConnected) {
    scrimGhost = document.createElement('div');
    scrimGhost.className = 'luna-ios-scrim-ghost';
    scrimGhost.dataset.iosGhost = '1';
    scrimGhost.setAttribute('aria-hidden', 'true');
    scrimGhost.style.zIndex = String(snap.backdropZ);
    scrimGhost.style.backgroundColor = snap.backdropBg;
    scrimGhost.style.pointerEvents = 'none';
    if (snap.backdropBlur && snap.backdropBlur !== 'none') {
      scrimGhost.style.backdropFilter = snap.backdropBlur;
      scrimGhost.style.setProperty('-webkit-backdrop-filter', snap.backdropBlur);
    }
    activeGhosts.add(scrimGhost);
    document.body.appendChild(scrimGhost);
  }

  activeGhosts.add(clone);
  document.body.appendChild(clone);

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    clone.remove();
    activeGhosts.delete(clone);
    if (scrimGhost) {
      scrimGhost.remove();
      activeGhosts.delete(scrimGhost);
    }
  };

  if (scrimGhost && typeof scrimGhost.animate === 'function') {
    const startOpacity = Number.parseFloat(snap.backdropOpacity);
    scrimGhost.animate(
      [
        { opacity: Number.isFinite(startOpacity) ? startOpacity : 1 },
        { opacity: 0 },
      ],
      {
        duration: CLOSE_DURATION_MS,
        easing: 'ease-out',
        fill: 'both',
      }
    );
  }

  if (typeof clone.animate === 'function') {
    const anim = clone.animate(
      [
        { opacity: 1, scale: '1' },
        { opacity: 0, scale: '0.95' },
      ],
      {
        duration: CLOSE_DURATION_MS,
        easing: QUAD_EASING,
        fill: 'both',
      }
    );
    anim.onfinish = cleanup;
    anim.oncancel = cleanup;
  } else {
    cleanup();
    return;
  }

  window.setTimeout(cleanup, CLOSE_CLEANUP_MS);
}

/* ==================== APPLE SPRING BUTTON GROW (k=800, z=0.6) ==================== */

function findModalButton(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  if (isGhostNode(target)) return null;
  const btn = target.closest<HTMLElement>('button, [role="button"]');
  if (!btn) return null;
  if (btn.classList.contains('apple-button')) return null;
  if ((btn as HTMLButtonElement).disabled || btn.getAttribute('aria-disabled') === 'true') {
    return null;
  }
  const modal = btn.closest<HTMLElement>(MODAL_SELECTOR);
  if (!modal || isExcluded(modal)) return null;
  return btn;
}

function getOrCreateSpring(btn: HTMLElement): SpringState {
  let state = activeSprings.get(btn);
  if (!state) {
    const k = 800;
    const z = 0.6;
    state = {
      v: 0,
      to: 0,
      s: 0,
      k,
      c: 2 * z * Math.sqrt(k),
      btn,
      releaseTimer: null,
      until: 0,
      pressed: false,
    };
    activeSprings.set(btn, state);
  }
  return state;
}

function ensureSpringLoop(): void {
  if (springRafId !== null) return;
  lastSpringFrame = performance.now();

  const tick = (now: number) => {
    const dt = Math.min(0.032, Math.max(0.001, (now - lastSpringFrame) / 1000 || 0.016));
    lastSpringFrame = now;
    const reduced = prefersReducedMotion();

    activeSprings.forEach((st, btn) => {
      if (!btn.isConnected) {
        if (st.releaseTimer !== null) window.clearTimeout(st.releaseTimer);
        activeSprings.delete(btn);
        return;
      }

      if (reduced) {
        st.v = st.to;
        st.s = 0;
      } else {
        for (let i = 0; i < 4; i += 1) {
          const h = dt / 4;
          st.s += ((st.to - st.v) * st.k - st.s * st.c) * h;
          st.v += st.s * h;
        }
      }

      const settled =
        st.to === 0 &&
        !st.pressed &&
        Math.abs(st.v) < 0.001 &&
        Math.abs(st.s) < 0.005;

      if (settled) {
        btn.style.scale = '';
        delete btn.dataset.iosPress;
        if (st.releaseTimer !== null) window.clearTimeout(st.releaseTimer);
        activeSprings.delete(btn);
        return;
      }

      const width = Math.max(btn.offsetWidth, 1);
      const scaleVal = 1 + (20 / width) * st.v;
      btn.style.scale = scaleVal.toFixed(4);
    });

    if (activeSprings.size > 0) {
      springRafId = window.requestAnimationFrame(tick);
    } else {
      springRafId = null;
    }
  };

  springRafId = window.requestAnimationFrame(tick);
}

function handleSpringDown(e: PointerEvent): void {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const btn = findModalButton(e.target);
  if (!btn || prefersReducedMotion()) return;

  const st = getOrCreateSpring(btn);
  if (st.releaseTimer !== null) {
    window.clearTimeout(st.releaseTimer);
    st.releaseTimer = null;
  }
  st.pressed = true;
  st.to = 1;
  st.until = performance.now() + 110;
  btn.dataset.iosPress = '1';
  ensureSpringLoop();
}

function releaseSpring(btn: HTMLElement): void {
  const st = activeSprings.get(btn);
  if (!st) return;
  const wait = Math.max(0, st.until - performance.now());
  if (st.releaseTimer !== null) window.clearTimeout(st.releaseTimer);
  st.releaseTimer = window.setTimeout(() => {
    st.releaseTimer = null;
    st.pressed = false;
    st.to = 0;
    ensureSpringLoop();
  }, wait);
}

function handleSpringReleaseAll(): void {
  activeSprings.forEach((_, btn) => {
    releaseSpring(btn);
  });
}

function handleSpringLeave(e: PointerEvent): void {
  const btn = findModalButton(e.target);
  if (btn) releaseSpring(btn);
}

export function initAppleModals(): void {
  if (initialized || typeof document === 'undefined') return;
  initialized = true;

  // Snapshot existing dialogs if any are already mounted
  trackSubtree(document.body);

  // Refresh snapshots right before user-triggered closes
  document.addEventListener('pointerdown', refreshAllSnapshots, { capture: true, passive: true });
  document.addEventListener('click', refreshAllSnapshots, { capture: true, passive: true });
  document.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') refreshAllSnapshots();
    },
    { capture: true }
  );
  window.addEventListener('resize', refreshAllSnapshots, { passive: true });

  // Button press spring grow inside modal dialogs
  document.addEventListener('pointerdown', handleSpringDown, { capture: true, passive: true });
  document.addEventListener('pointerup', handleSpringReleaseAll, { capture: true, passive: true });
  document.addEventListener('pointercancel', handleSpringReleaseAll, { capture: true, passive: true });
  document.addEventListener('pointerleave', handleSpringLeave, { capture: true, passive: true });

  // Cleanup safety on tab hide / navigation
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearGhosts();
  });
  window.addEventListener('pagehide', clearGhosts);

  observer = new MutationObserver((mutations) => {
    const removedToAnimate: TrackedModal[] = [];

    for (let i = 0; i < mutations.length; i += 1) {
      const m = mutations[i];
      if (m.addedNodes.length > 0) {
        for (let j = 0; j < m.addedNodes.length; j += 1) {
          const an = m.addedNodes[j];
          if (!isGhostNode(an)) {
            trackSubtree(an);
          }
        }
      }
      if (m.removedNodes.length > 0 && tracked.size > 0) {
        for (let j = 0; j < m.removedNodes.length; j += 1) {
          const rn = m.removedNodes[j];
          if (!(rn instanceof Node) || isGhostNode(rn)) continue;
          tracked.forEach((snap, el) => {
            if (rn === el || (rn instanceof Element && rn.contains(el))) {
              removedToAnimate.push(snap);
              tracked.delete(el);
            }
          });
        }
      }
    }

    for (let i = 0; i < removedToAnimate.length; i += 1) {
      playCloseGhost(removedToAnimate[i]);
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });
}
