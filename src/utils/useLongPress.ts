import {useCallback, useEffect, useRef} from 'react';
import type React from 'react';
import {triggerHaptic} from './native';

interface LongPressOptions {
  delayMs?: number;
  moveThresholdPx?: number;
  haptic?: boolean;
}

/**
 * Unified Pointer-based long-press hook (350ms, 10px tolerance by default).
 * Eliminates touch + mouse + contextmenu race conditions on Android WebView
 * and prevents accidental instant dismissal when lifting the finger.
 */
export function useLongPress(
  onLongPress: () => void,
  {delayMs = 340, moveThresholdPx = 18, haptic = true}: LongPressOptions = {}
) {
  const timerRef = useRef<number | null>(null);
  const resetTriggeredTimerRef = useRef<number | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const startPosRef = useRef<{x: number; y: number} | null>(null);
  const triggeredRef = useRef(false);
  const callbackRef = useRef(onLongPress);
  callbackRef.current = onLongPress;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    activePointerIdRef.current = null;
    startPosRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (resetTriggeredTimerRef.current !== null) {
        window.clearTimeout(resetTriggeredTimerRef.current);
        resetTriggeredTimerRef.current = null;
      }
    };
  }, []);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      // Ignore right/middle mouse clicks (handled by contextmenu)
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      // Ignore secondary simultaneous touches during pinch/multi-touch
      if (activePointerIdRef.current !== null && activePointerIdRef.current !== e.pointerId) {
        clearTimer();
        return;
      }

      clearTimer();
      triggeredRef.current = false;
      if (resetTriggeredTimerRef.current !== null) {
        window.clearTimeout(resetTriggeredTimerRef.current);
        resetTriggeredTimerRef.current = null;
      }

      activePointerIdRef.current = e.pointerId;
      startPosRef.current = {x: e.clientX, y: e.clientY};
      timerRef.current = window.setTimeout(() => {
        triggeredRef.current = true;
        timerRef.current = null;
        startPosRef.current = null;
        activePointerIdRef.current = null;
        if (haptic) {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            try {
              navigator.vibrate(15);
            } catch {
              triggerHaptic('light');
            }
          } else {
            triggerHaptic('light');
          }
        }
        callbackRef.current();
        // Safety reset in case Android WebView skips the synthetic click after long-press
        resetTriggeredTimerRef.current = window.setTimeout(() => {
          triggeredRef.current = false;
          resetTriggeredTimerRef.current = null;
        }, 800);
      }, delayMs);
    },
    [clearTimer, delayMs, haptic]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (
        activePointerIdRef.current !== e.pointerId ||
        !startPosRef.current
      ) {
        return;
      }
      const dx = e.clientX - startPosRef.current.x;
      const dy = e.clientY - startPosRef.current.y;
      if (dx * dx + dy * dy > moveThresholdPx * moveThresholdPx) {
        clearTimer();
      }
    },
    [clearTimer, moveThresholdPx]
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent) => {
      if (activePointerIdRef.current === e.pointerId) {
        clearTimer();
      }
    },
    [clearTimer]
  );

  const onPointerCancel = useCallback(() => {
    clearTimer();
  }, [clearTimer]);

  const consumeLongPress = useCallback((): boolean => {
    if (triggeredRef.current) {
      triggeredRef.current = false;
      if (resetTriggeredTimerRef.current !== null) {
        window.clearTimeout(resetTriggeredTimerRef.current);
        resetTriggeredTimerRef.current = null;
      }
      return true;
    }
    return false;
  }, []);

  return {
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
    },
    consumeLongPress,
  };
}
