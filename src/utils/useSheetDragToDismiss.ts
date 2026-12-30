import React, {useCallback, useEffect, useRef} from 'react';
import {hapticSelection} from './native';

interface UseSheetDragToDismissOptions {
  onClose: () => void;
  disabled?: boolean;
  /** Change this value (e.g. `open`) to reset any residual inline styles when reopening. */
  resetKey?: unknown;
  /** Distance in pixels required to dismiss even with low velocity. */
  threshold?: number;
  /** Upward flick callback (used by expandable sheets if needed). */
  onFlickUp?: () => void;
}

const DISMISS_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
const SPRING_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const DISMISS_DURATION_MS = 250;
const SPRING_DURATION_MS = 290;
const FLICK_VELOCITY_THRESHOLD = 0.52; // px / ms

/**
 * Smooth 60fps pointer-driven drag-to-dismiss hook for bottom-sheet handles.
 * Mutates DOM transform & backdrop opacity directly during drag to avoid React re-renders.
 */
export function useSheetDragToDismiss({
  onClose,
  disabled = false,
  resetKey,
  threshold = 120,
  onFlickUp,
}: UseSheetDragToDismissOptions) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const backdropElRef = useRef<HTMLElement | null>(null);
  const backdropRef = useCallback((el: HTMLElement | null) => {
    backdropElRef.current = el;
  }, []);
  const onCloseRef = useRef(onClose);
  const onFlickUpRef = useRef(onFlickUp);
  onCloseRef.current = onClose;
  onFlickUpRef.current = onFlickUp;

  const dragStateRef = useRef<{
    pointerId: number;
    startY: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    dy: number;
    hapticFired: boolean;
  } | null>(null);
  const closingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const springTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (springTimerRef.current !== null) {
      window.clearTimeout(springTimerRef.current);
      springTimerRef.current = null;
    }
  }, []);

  const resetStyles = useCallback(() => {
    const sheet = sheetRef.current;
    if (sheet) {
      sheet.style.transition = '';
      sheet.style.transform = '';
      sheet.style.willChange = '';
    }
    const backdrop = backdropElRef.current;
    if (backdrop) {
      backdrop.style.transition = '';
      backdrop.style.opacity = '';
    }
  }, []);

  useEffect(() => {
    closingRef.current = false;
    dragStateRef.current = null;
    clearTimers();
    const sheet = sheetRef.current;
    if (sheet) {
      sheet.style.animation = '';
    }
    const backdrop = backdropElRef.current;
    if (backdrop) {
      backdrop.style.animation = '';
    }
    resetStyles();
  }, [resetKey, clearTimers, resetStyles]);

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  const finishClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    clearTimers();
    onCloseRef.current();
  }, [clearTimers]);

  const animateDismiss = useCallback(
    (sheetHeight: number) => {
      if (closingRef.current) return;
      const sheet = sheetRef.current;
      const backdrop = backdropElRef.current;
      const targetY = Math.max(sheetHeight + 60, window.innerHeight * 0.65);

      if (sheet) {
        sheet.style.animation = 'none';
        sheet.style.willChange = 'transform';
        sheet.style.transition = `transform ${DISMISS_DURATION_MS}ms ${DISMISS_EASE}`;
        sheet.style.transform = `translate3d(0, ${targetY}px, 0)`;
      }
      if (backdrop) {
        backdrop.style.animation = 'none';
        backdrop.style.transition = `opacity ${DISMISS_DURATION_MS}ms ease-out`;
        backdrop.style.opacity = '0';
      }

      hapticSelection();
      clearTimers();
      closeTimerRef.current = window.setTimeout(finishClose, DISMISS_DURATION_MS);
    },
    [clearTimers, finishClose]
  );

  const springBack = useCallback(() => {
    const sheet = sheetRef.current;
    const backdrop = backdropElRef.current;
    if (sheet) {
      sheet.style.transition = `transform ${SPRING_DURATION_MS}ms ${SPRING_EASE}`;
      sheet.style.transform = 'translate3d(0, 0, 0)';
    }
    if (backdrop) {
      backdrop.style.transition = `opacity ${SPRING_DURATION_MS}ms ${SPRING_EASE}`;
      backdrop.style.opacity = '1';
    }
    if (springTimerRef.current !== null) {
      window.clearTimeout(springTimerRef.current);
    }
    springTimerRef.current = window.setTimeout(() => {
      springTimerRef.current = null;
      if (!dragStateRef.current && !closingRef.current) {
        resetStyles();
      }
    }, SPRING_DURATION_MS + 20);
  }, [resetStyles]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (disabled || closingRef.current) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      e.stopPropagation();
      if (springTimerRef.current !== null) {
        window.clearTimeout(springTimerRef.current);
        springTimerRef.current = null;
      }

      const now = performance.now();
      dragStateRef.current = {
        pointerId: e.pointerId,
        startY: e.clientY,
        lastY: e.clientY,
        lastTime: now,
        velocityY: 0,
        dy: 0,
        hapticFired: false,
      };

      const sheet = sheetRef.current;
      if (sheet) {
        // Cancel entry keyframe so its forwards/both fill never overrides live transform.
        sheet.style.animation = 'none';
        sheet.style.willChange = 'transform';
        sheet.style.transition = 'none';
      }
      const backdrop = backdropElRef.current;
      if (backdrop) {
        backdrop.style.animation = 'none';
        backdrop.style.transition = 'none';
      }

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }
    },
    [disabled]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const state = dragStateRef.current;
      if (!state || e.pointerId !== state.pointerId || closingRef.current) return;

      const now = performance.now();
      const dt = now - state.lastTime;
      const rawDy = e.clientY - state.startY;
      if (dt > 0) {
        const instantV = (e.clientY - state.lastY) / dt;
        state.velocityY = state.velocityY * 0.4 + instantV * 0.6;
        state.lastY = e.clientY;
        state.lastTime = now;
      }
      state.dy = rawDy;

      const sheet = sheetRef.current;
      const backdrop = backdropElRef.current;
      const sheetHeight = sheet?.getBoundingClientRect().height || 520;
      const dismissThreshold = Math.min(threshold, Math.max(72, sheetHeight * 0.24));

      // Apply downward 1:1 follow, with gentle rubber-band resistance upward.
      const offsetY =
        rawDy >= 0
          ? rawDy
          : -Math.min(18, Math.pow(Math.abs(rawDy), 0.72));

      if (sheet) {
        sheet.style.transform = `translate3d(0, ${offsetY}px, 0)`;
      }
      if (backdrop && rawDy >= 0) {
        const progress = Math.min(1, rawDy / Math.max(240, sheetHeight * 0.85));
        backdrop.style.opacity = String(Math.max(0.08, 1 - progress * 0.82));
      }

      if (!state.hapticFired && rawDy > dismissThreshold) {
        state.hapticFired = true;
        hapticSelection();
      } else if (state.hapticFired && rawDy < dismissThreshold * 0.82) {
        state.hapticFired = false;
      }
    },
    [threshold]
  );

  const endDrag = useCallback(
    (e: React.PointerEvent<HTMLElement>, cancelled: boolean) => {
      const state = dragStateRef.current;
      if (!state || e.pointerId !== state.pointerId) return;
      dragStateRef.current = null;

      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }

      if (cancelled || closingRef.current) {
        springBack();
        return;
      }

      const sheetHeight = sheetRef.current?.getBoundingClientRect().height || 520;
      const dismissThreshold = Math.min(threshold, Math.max(72, sheetHeight * 0.24));

      // Support fast downward flicks even on shorter drags.
      const shouldDismiss =
        state.dy > dismissThreshold ||
        (state.dy > 28 && state.velocityY > FLICK_VELOCITY_THRESHOLD);

      if (shouldDismiss) {
        animateDismiss(sheetHeight);
      } else if (state.dy < -56 && onFlickUpRef.current) {
        springBack();
        onFlickUpRef.current();
      } else {
        springBack();
      }
    },
    [animateDismiss, springBack, threshold]
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent<HTMLElement>) => endDrag(e, false),
    [endDrag]
  );

  const onPointerCancel = useCallback(
    (e: React.PointerEvent<HTMLElement>) => endDrag(e, true),
    [endDrag]
  );

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    const sheetHeight = sheetRef.current?.getBoundingClientRect().height || 520;
    animateDismiss(sheetHeight);
  }, [animateDismiss]);

  const dragHandleProps = {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
  };

  return {
    sheetRef,
    backdropRef,
    dragHandleProps,
    requestClose,
  };
}
