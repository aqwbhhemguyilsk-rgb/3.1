import React, {useEffect, useRef, useState} from 'react';

interface ZoomableImageProps {
  src: string;
  alt?: string;
  scale?: number;
  onScaleChange?: (nextScale: number) => void;
  onSwipeDownClose?: () => void;
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  canSwipeLeft?: boolean;
  canSwipeRight?: boolean;
}

const MIN_SCALE = 1;
const MAX_SCALE = 5;
const DOUBLE_TAP_SCALE = 2.5;
const DOUBLE_TAP_MS = 280;
const SWIPE_CLOSE_THRESHOLD = 110;
const SWIPE_NAV_THRESHOLD = 65;
const SWIPE_NAV_FLICK_THRESHOLD = 38;
const SWIPE_NAV_FLICK_MS = 260;

function clampScale(val: number): number {
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.round(val * 100) / 100));
}

export const ZoomableImage: React.FC<ZoomableImageProps> = ({
  src,
  alt = 'Фото',
  scale: externalScale,
  onScaleChange,
  onSwipeDownClose,
  onSwipeLeft,
  onSwipeRight,
  canSwipeLeft = true,
  canSwipeRight = true,
}) => {
  const [internalScale, setInternalScale] = useState(1);
  const scale = externalScale !== undefined ? externalScale : internalScale;

  const [translate, setTranslate] = useState({x: 0, y: 0});
  const [swipeOffsetY, setSwipeOffsetY] = useState(0);
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const [isAnimating, setIsAnimating] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const pointers = useRef<Map<number, {x: number; y: number}>>(new Map());
  const startDist = useRef<number>(0);
  const startScale = useRef<number>(1);
  const lastPan = useRef<{x: number; y: number}>({x: 0, y: 0});
  const swipeStartY = useRef<number>(0);
  const swipeStartX = useRef<number>(0);
  const swipeStartTime = useRef<number>(0);
  const gestureAxis = useRef<'none' | 'x' | 'y'>('none');
  const movedSignificantly = useRef<boolean>(false);
  const lastTapTime = useRef<number>(0);
  const lastTapPos = useRef<{x: number; y: number}>({x: 0, y: 0});
  const tapCandidate = useRef<boolean>(false);
  const hadMultiTouch = useRef<boolean>(false);
  const pinchActive = useRef<boolean>(false);
  const lastSwipeNavTime = useRef<number>(0);

  const setScale = (next: number) => {
    const clamped = clampScale(next);
    if (externalScale === undefined) {
      setInternalScale(clamped);
    }
    onScaleChange?.(clamped);
    if (clamped <= 1) {
      setTranslate({x: 0, y: 0});
    }
  };

  useEffect(() => {
    if (scale <= 1) {
      setTranslate({x: 0, y: 0});
    }
  }, [scale]);

  useEffect(() => {
    setTranslate({x: 0, y: 0});
    setSwipeOffsetX(0);
    setSwipeOffsetY(0);
    setIsAnimating(false);
    gestureAxis.current = 'none';
    pointers.current.clear();
    startDist.current = 0;
    tapCandidate.current = false;
    hadMultiTouch.current = false;
    pinchActive.current = false;
    lastTapTime.current = 0;
  }, [src]);

  const clampTranslate = (x: number, y: number, currentScale: number) => {
    if (currentScale <= 1) return {x: 0, y: 0};
    const rect = containerRef.current?.getBoundingClientRect();
    const maxOffsetX = rect
      ? Math.max(120, ((currentScale - 1) * rect.width) / 2)
      : (currentScale - 1) * 180;
    const maxOffsetY = rect
      ? Math.max(120, ((currentScale - 1) * rect.height) / 2)
      : (currentScale - 1) * 180;
    return {
      x: Math.max(-maxOffsetX, Math.min(maxOffsetX, x)),
      y: Math.max(-maxOffsetY, Math.min(maxOffsetY, y)),
    };
  };

  const hasHorizontalSwipe = Boolean(onSwipeLeft || onSwipeRight);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture is unsupported
    }
    pointers.current.set(e.pointerId, {x: e.clientX, y: e.clientY});
    setIsAnimating(false);

    if (pointers.current.size === 1) {
      lastPan.current = {x: e.clientX - translate.x, y: e.clientY - translate.y};
      swipeStartY.current = e.clientY;
      swipeStartX.current = e.clientX;
      swipeStartTime.current = Date.now();
      gestureAxis.current = 'none';
      movedSignificantly.current = false;
      tapCandidate.current = true;
      hadMultiTouch.current = false;
      pinchActive.current = false;
    } else if (pointers.current.size >= 2) {
      const pts = Array.from(pointers.current.values());
      startDist.current = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      startScale.current = scale;
      tapCandidate.current = false;
      hadMultiTouch.current = true;
      lastTapTime.current = 0;
      if (gestureAxis.current !== 'x') {
        pinchActive.current = true;
        gestureAxis.current = 'none';
        setSwipeOffsetY(0);
        setSwipeOffsetX(0);
      } else {
        // Wait for a clear deliberate pinch delta before hijacking an active horizontal swipe
        pinchActive.current = false;
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, {x: e.clientX, y: e.clientY});

    // Two-finger pinch-to-zoom (ignore accidental brush during an active horizontal swipe)
    if (pointers.current.size === 2) {
      const pts = Array.from(pointers.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (!pinchActive.current) {
        if (startDist.current > 0 && Math.abs(dist - startDist.current) > 28) {
          pinchActive.current = true;
          startDist.current = dist;
          startScale.current = scale;
          gestureAxis.current = 'none';
          setSwipeOffsetX(0);
          setSwipeOffsetY(0);
        } else {
          return;
        }
      }
      if (startDist.current > 0) {
        const nextScale = clampScale(startScale.current * (dist / startDist.current));
        setScale(nextScale);
        if (nextScale <= 1) {
          setTranslate({x: 0, y: 0});
        }
      }
      return;
    }

    if (pointers.current.size === 1) {
      const dx = e.clientX - swipeStartX.current;
      const dy = e.clientY - swipeStartY.current;
      if (Math.hypot(dx, dy) > 8) {
        movedSignificantly.current = true;
        tapCandidate.current = false;
        lastTapTime.current = 0;
      }

      if (scale > 1.01) {
        // Single-finger pan when zoomed in
        const rawX = e.clientX - lastPan.current.x;
        const rawY = e.clientY - lastPan.current.y;
        setTranslate(clampTranslate(rawX, rawY, scale));
        return;
      }

      if (gestureAxis.current === 'none' && Math.hypot(dx, dy) > 10) {
        if (hasHorizontalSwipe && Math.abs(dx) > Math.abs(dy) * 1.1) {
          gestureAxis.current = 'x';
        } else if (onSwipeDownClose && dy > 0 && Math.abs(dy) >= Math.abs(dx)) {
          gestureAxis.current = 'y';
        }
      }

      if (gestureAxis.current === 'x' && hasHorizontalSwipe) {
        const resisting =
          (dx < 0 && (!onSwipeLeft || !canSwipeLeft)) ||
          (dx > 0 && (!onSwipeRight || !canSwipeRight));
        setSwipeOffsetX(resisting ? dx * 0.24 : dx * 0.9);
      } else if (gestureAxis.current === 'y' && onSwipeDownClose && dy > 0) {
        setSwipeOffsetY(dy);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const now = Date.now();
    const isLastPointer = pointers.current.size === 1;
    const isCancelled = e.type === 'pointercancel';
    const deltaY = e.clientY - swipeStartY.current;
    const deltaX = e.clientX - swipeStartX.current;
    const dt = now - swipeStartTime.current;
    const axis = gestureAxis.current;

    if (isLastPointer && scale <= 1.01 && !pinchActive.current) {
      if (axis === 'x' && hasHorizontalSwipe && movedSignificantly.current) {
        const trigger =
          Math.abs(deltaX) > SWIPE_NAV_THRESHOLD ||
          (Math.abs(deltaX) > SWIPE_NAV_FLICK_THRESHOLD && dt < SWIPE_NAV_FLICK_MS);
        if (trigger && deltaX < 0 && onSwipeLeft && canSwipeLeft) {
          setSwipeOffsetX(0);
          gestureAxis.current = 'none';
          pointers.current.delete(e.pointerId);
          lastTapTime.current = 0;
          tapCandidate.current = false;
          lastSwipeNavTime.current = now;
          onSwipeLeft();
          return;
        }
        if (trigger && deltaX > 0 && onSwipeRight && canSwipeRight) {
          setSwipeOffsetX(0);
          gestureAxis.current = 'none';
          pointers.current.delete(e.pointerId);
          lastTapTime.current = 0;
          tapCandidate.current = false;
          lastSwipeNavTime.current = now;
          onSwipeRight();
          return;
        }
      }

      if (axis === 'y' && onSwipeDownClose && deltaY > SWIPE_CLOSE_THRESHOLD && movedSignificantly.current) {
        setSwipeOffsetY(0);
        gestureAxis.current = 'none';
        pointers.current.delete(e.pointerId);
        lastTapTime.current = 0;
        tapCandidate.current = false;
        onSwipeDownClose();
        return;
      }

      if (swipeOffsetY !== 0 || swipeOffsetX !== 0) {
        setIsAnimating(true);
        setSwipeOffsetY(0);
        setSwipeOffsetX(0);
      }
    }

    // Trigger double-tap zoom ONLY on two completed, stationary, single-finger taps
    if (
      !isCancelled &&
      isLastPointer &&
      tapCandidate.current &&
      !movedSignificantly.current &&
      !hadMultiTouch.current &&
      !pinchActive.current &&
      axis === 'none' &&
      dt < 260 &&
      now - lastSwipeNavTime.current > 350
    ) {
      const tapDist = Math.hypot(
        e.clientX - lastTapPos.current.x,
        e.clientY - lastTapPos.current.y
      );
      if (now - lastTapTime.current < DOUBLE_TAP_MS && tapDist < 34) {
        setIsAnimating(true);
        setSwipeOffsetY(0);
        setSwipeOffsetX(0);
        if (scale > 1.05) {
          setScale(1);
        } else {
          setScale(DOUBLE_TAP_SCALE);
          setTranslate({x: 0, y: 0});
        }
        lastTapTime.current = 0;
      } else {
        lastTapTime.current = now;
        lastTapPos.current = {x: e.clientX, y: e.clientY};
      }
    } else if (isLastPointer) {
      lastTapTime.current = 0;
    }

    gestureAxis.current = 'none';
    tapCandidate.current = false;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) {
      startDist.current = 0;
      pinchActive.current = false;
    }
    if (pointers.current.size === 0) {
      hadMultiTouch.current = false;
    } else if (pointers.current.size === 1) {
      const remaining = Array.from(pointers.current.values())[0];
      lastPan.current = {x: remaining.x - translate.x, y: remaining.y - translate.y};
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsAnimating(false);
    const delta = e.deltaY < 0 ? 0.25 : -0.25;
    setScale(scale + delta);
  };

  const effectiveX = scale > 1.01 ? translate.x : swipeOffsetX;
  const effectiveY = scale > 1.01 ? translate.y : swipeOffsetY;
  const swipeOpacity =
    scale <= 1.01 && swipeOffsetY > 0
      ? Math.max(0.45, 1 - swipeOffsetY / 420)
      : scale <= 1.01 && swipeOffsetX !== 0
        ? Math.max(0.65, 1 - Math.abs(swipeOffsetX) / 680)
        : 1;

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      style={{touchAction: 'none'}}
      className={`touch-no-callout flex h-full w-full items-center justify-center overflow-hidden select-none ${
        scale > 1.01 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
      }`}
    >
      <img
        src={src}
        alt={alt}
        draggable={false}
        style={{
          transform: `translate3d(${effectiveX}px, ${effectiveY}px, 0) scale(${scale})`,
          transition: isAnimating
            ? 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease'
            : 'none',
          opacity: swipeOpacity,
        }}
        className="pointer-events-none max-h-full max-w-full rounded-xl object-contain"
      />
    </div>
  );
};
