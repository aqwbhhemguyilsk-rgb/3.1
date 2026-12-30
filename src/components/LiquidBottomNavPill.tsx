import React, { useCallback, useEffect, useRef } from 'react';
import { triggerHaptic } from '../utils/native';

export interface LiquidBottomNavPillProps {
  activeIndex: number;
  tabCount: number;
  onSelectIndex: (index: number) => void;
  children: React.ReactNode;
}

const DRAG_THRESHOLD_PX = 7;

/**
 * Interactive iOS 26-style Liquid Glass floating tab pill.
 * - Quick taps behave normally (preserving button onClick and Profile long-press).
 * - Dragging horizontally lifts the glass lens droplet under your finger with
 *   real-time velocity stretch, rubber-band edge resistance, moving specular glint,
 *   haptic ticks when crossing tabs, and spring-snap selection on release.
 */
export const LiquidBottomNavPill: React.FC<LiquidBottomNavPillProps> = ({
  activeIndex,
  tabCount,
  onSelectIndex,
  children,
}) => {
  const pillRef = useRef<HTMLDivElement | null>(null);
  const lensRef = useRef<HTMLSpanElement | null>(null);
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  const onSelectRef = useRef(onSelectIndex);
  onSelectRef.current = onSelectIndex;

  const suppressClickRef = useRef(false);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastTime: number;
    grabOffsetX: number;
    isDragging: boolean;
    slotWidth: number;
    innerLeft: number;
    currentIdx: number;
    hoverIdx: number;
    velocity: number;
    rafId: number | null;
    targetX: number;
    renderX: number;
  } | null>(null);

  const clearHoverAttrs = useCallback(() => {
    const pill = pillRef.current;
    if (!pill) return;
    const buttons = pill.querySelectorAll<HTMLElement>('.luna-nav-square');
    buttons.forEach((btn) => btn.removeAttribute('data-liquid-hover'));
  }, []);

  const markHoverTab = useCallback((idx: number) => {
    const pill = pillRef.current;
    if (!pill) return;
    const buttons = pill.querySelectorAll<HTMLElement>('.luna-nav-square');
    buttons.forEach((btn, i) => {
      if (i === idx) btn.setAttribute('data-liquid-hover', 'true');
      else btn.removeAttribute('data-liquid-hover');
    });
  }, []);

  const applyLensFrame = useCallback(
    (xPx: number, velocity: number, pillWidth: number, slotWidth: number) => {
      const pill = pillRef.current;
      const lens = lensRef.current;
      if (!pill || !lens) return;

      // Rubber-band stretch at edges like iOS UIScrollView / Kyant DampedDragAnimation
      const minX = 0;
      const maxX = Math.max(0, (tabCount - 1) * slotWidth);
      let clampedX = xPx;
      if (xPx < minX) {
        const over = minX - xPx;
        clampedX = minX - Math.tanh(over / (slotWidth * 1.4)) * (slotWidth * 0.24);
      } else if (xPx > maxX) {
        const over = xPx - maxX;
        clampedX = maxX + Math.tanh(over / (slotWidth * 1.4)) * (slotWidth * 0.24);
      }

      // Liquid droplet magnification + subtle velocity squash & stretch
      const speed = Math.min(1, Math.abs(velocity) / 1.8);
      const scaleX = 1.1 + speed * 0.14;
      const scaleY = 1.18 - speed * 0.06;

      lens.style.setProperty('--luna-nav-drag-x', `${clampedX.toFixed(2)}px`);
      lens.style.setProperty('--luna-nav-scale-x', scaleX.toFixed(3));
      lens.style.setProperty('--luna-nav-scale-y', scaleY.toFixed(3));

      const centerPx = clampedX + slotWidth * 0.5 + 4;
      const spotPct = Math.max(0, Math.min(100, (centerPx / Math.max(1, pillWidth)) * 100));
      pill.style.setProperty('--luna-nav-spot-x', `${spotPct.toFixed(1)}%`);
    },
    [tabCount]
  );

  const finishDrag = useCallback(
    (shouldCommit: boolean) => {
      const state = dragStateRef.current;
      if (!state) return;
      if (state.rafId !== null) {
        window.cancelAnimationFrame(state.rafId);
      }
      dragStateRef.current = null;

      const pill = pillRef.current;
      const lens = lensRef.current;
      clearHoverAttrs();

      if (pill) {
        pill.removeAttribute('data-dragging');
        if (pill.hasPointerCapture?.(state.pointerId)) {
          try {
            pill.releasePointerCapture(state.pointerId);
          } catch {
            // ignore
          }
        }
      }

      if (state.isDragging) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 120);

        const snappedIdx = Math.max(0, Math.min(tabCount - 1, state.hoverIdx));
        if (lens) {
          lens.style.removeProperty('--luna-nav-drag-x');
          lens.style.removeProperty('--luna-nav-scale-x');
          lens.style.removeProperty('--luna-nav-scale-y');
        }
        if (pill) {
          pill.style.setProperty('--luna-nav-idx', String(snappedIdx));
        }

        if (shouldCommit) {
          if (snappedIdx !== activeIndexRef.current) {
            triggerHaptic('light');
          }
          onSelectRef.current(snappedIdx);
        }
      }
    },
    [clearHoverAttrs, tabCount]
  );

  useEffect(() => {
    return () => {
      const state = dragStateRef.current;
      if (state?.rafId != null) {
        window.cancelAnimationFrame(state.rafId);
      }
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const pill = pillRef.current;
    if (!pill) return;

    const rect = pill.getBoundingClientRect();
    const pad = 4;
    const innerWidth = Math.max(1, rect.width - pad * 2);
    const slotWidth = innerWidth / tabCount;
    const localX = e.clientX - (rect.left + pad);
    const activeCenterX = activeIndexRef.current * slotWidth + slotWidth * 0.5;
    const grabbedOnLens = Math.abs(localX - activeCenterX) <= slotWidth * 0.6;

    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastTime: performance.now(),
      grabOffsetX: grabbedOnLens ? localX - activeCenterX : 0,
      isDragging: false,
      slotWidth,
      innerLeft: rect.left + pad,
      currentIdx: activeIndexRef.current,
      hoverIdx: activeIndexRef.current,
      velocity: 0,
      rafId: null,
      targetX: activeIndexRef.current * slotWidth,
      renderX: activeIndexRef.current * slotWidth,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    const pill = pillRef.current;
    if (!pill) return;

    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;

    if (!state.isDragging) {
      if (Math.abs(dx) < DRAG_THRESHOLD_PX || Math.abs(dy) > Math.abs(dx) * 1.6) {
        return;
      }
      state.isDragging = true;
      pill.setAttribute('data-dragging', 'true');
      triggerHaptic('selection');
      try {
        pill.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }

      // Smooth damped animation loop for liquid inertia
      const tick = () => {
        const s = dragStateRef.current;
        const p = pillRef.current;
        if (!s || !s.isDragging || !p) return;
        const rect = p.getBoundingClientRect();
        // Damped lerp toward target finger position (feels like viscous liquid glass)
        s.renderX += (s.targetX - s.renderX) * 0.38;
        s.velocity *= 0.84;
        applyLensFrame(s.renderX, s.velocity, rect.width, s.slotWidth);
        s.rafId = window.requestAnimationFrame(tick);
      };
      state.rafId = window.requestAnimationFrame(tick);
    }

    const now = performance.now();
    const dt = Math.max(4, now - state.lastTime);
    const instantVel = (e.clientX - state.lastX) / dt;
    state.velocity = state.velocity * 0.55 + instantVel * 0.45;
    state.lastX = e.clientX;
    state.lastTime = now;

    const localX = e.clientX - state.innerLeft - state.grabOffsetX;
    state.targetX = localX - state.slotWidth * 0.5;

    const hovered = Math.max(
      0,
      Math.min(tabCount - 1, Math.floor(localX / state.slotWidth))
    );
    if (hovered !== state.hoverIdx) {
      state.hoverIdx = hovered;
      markHoverTab(hovered);
      triggerHaptic('selection');
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    finishDrag(true);
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    finishDrag(false);
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickRef.current = false;
    }
  };

  return (
    <div
      ref={pillRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onClickCapture={handleClickCapture}
      onDragStart={(e) => e.preventDefault()}
      className="luna-nav-pill pointer-events-auto relative flex w-full max-w-[388px] items-center justify-between p-1"
      style={{ '--luna-nav-idx': activeIndex } as React.CSSProperties}
    >
      <span ref={lensRef} aria-hidden="true" className="luna-nav-sliding-pill" />
      {children}
    </div>
  );
};
