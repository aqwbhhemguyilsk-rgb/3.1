import React, {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {Download, Loader2, MoreVertical, X} from 'lucide-react';
import {saveAlbumCoverToGallery} from '../utils/audioCover';
import {pushBackHandler, triggerHaptic} from '../utils/native';

export interface CoverOriginRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface CoverViewerModalProps {
  open: boolean;
  coverUrl: string;
  title?: string;
  performer?: string;
  originRect?: CoverOriginRect | null;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

export const CoverViewerModal: React.FC<CoverViewerModalProps> = ({
  open,
  coverUrl,
  title = 'Обложка трека',
  performer = '',
  originRect = null,
  onClose,
  onNotify,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);
  const [phase, setPhase] = useState<'pre' | 'open' | 'closing'>('pre');
  const [originTransform, setOriginTransform] = useState<string>(
    'translate3d(0, 0, 0) scale3d(0.75, 0.75, 1)'
  );

  const cardRef = useRef<HTMLDivElement>(null);
  const mediaLayerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const closingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);

  const zoomRef = useRef({scale: 1, x: 0, y: 0});
  const gestureRef = useRef<{
    mode: 'none' | 'pinch' | 'pan';
    startDist: number;
    startScale: number;
    startX: number;
    startY: number;
    startMidX: number;
    startMidY: number;
    pointerX: number;
    pointerY: number;
    moved: boolean;
  }>({
    mode: 'none',
    startDist: 1,
    startScale: 1,
    startX: 0,
    startY: 0,
    startMidX: 0,
    startMidY: 0,
    pointerX: 0,
    pointerY: 0,
    moved: false,
  });
  const swipeCloseRef = useRef<{startY: number; currentY: number; active: boolean}>({
    startY: 0,
    currentY: 0,
    active: false,
  });
  const lastTapRef = useRef<{ts: number; x: number; y: number}>({ts: 0, x: 0, y: 0});
  const mousePanRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const clampPan = useCallback((x: number, y: number, scale: number) => {
    const el = cardRef.current;
    const w = el?.clientWidth || 320;
    const h = el?.clientHeight || 320;
    const maxX = Math.max(0, (w * (scale - 1)) / 2);
    const maxY = Math.max(0, (h * (scale - 1)) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  }, []);

  const applyTransform = useCallback(
    (scale: number, x: number, y: number, animate: boolean) => {
      zoomRef.current = {scale, x, y};
      const layer = mediaLayerRef.current;
      if (layer) {
        layer.style.transition = animate
          ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)'
          : 'none';
        layer.style.transform =
          scale === 1 && x === 0 && y === 0
            ? 'translate3d(0, 0, 0) scale3d(1, 1, 1)'
            : `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale3d(${scale.toFixed(4)}, ${scale.toFixed(4)}, 1)`;
      }
      setIsZoomed(scale > 1.02);
    },
    []
  );

  const zoomToPoint = useCallback(
    (targetScale: number, clientX: number, clientY: number, animate = true) => {
      const card = cardRef.current;
      const clampedScale = Math.max(1, Math.min(4.5, targetScale));
      if (clampedScale <= 1.02 || !card) {
        applyTransform(1, 0, 0, animate);
        return;
      }
      const rect = card.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const cur = zoomRef.current;
      const ratio = clampedScale / cur.scale;
      const rawX = (clientX - cx) * (1 - ratio) + cur.x * ratio;
      const rawY = (clientY - cy) * (1 - ratio) + cur.y * ratio;
      const clamped = clampPan(rawX, rawY, clampedScale);
      applyTransform(clampedScale, clamped.x, clamped.y, animate);
    },
    [applyTransform, clampPan]
  );

  useLayoutEffect(() => {
    if (!open) return;
    closingRef.current = false;
    setMenuOpen(false);
    applyTransform(1, 0, 0, false);

    const card = cardRef.current;
    let startT = 'translate3d(0, 0, 0) scale3d(0.72, 0.72, 1)';
    if (card && originRect && originRect.width > 0 && originRect.height > 0) {
      const finalRect = card.getBoundingClientRect();
      if (finalRect.width > 0 && finalRect.height > 0) {
        const dx =
          originRect.left +
          originRect.width / 2 -
          (finalRect.left + finalRect.width / 2);
        const dy =
          originRect.top +
          originRect.height / 2 -
          (finalRect.top + finalRect.height / 2);
        const s = Math.max(0.18, Math.min(1, originRect.width / finalRect.width));
        startT = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale3d(${s.toFixed(4)}, ${s.toFixed(4)}, 1)`;
      }
    }
    setOriginTransform(startT);
    setPhase('pre');

    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (!closingRef.current) setPhase('open');
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [open, originRect, applyTransform]);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setMenuOpen(false);
    applyTransform(1, 0, 0, false);
    setPhase('closing');
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      onClose();
    }, 220);
  }, [applyTransform, onClose]);

  useEffect(() => {
    if (!open) {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      closingRef.current = false;
      setMenuOpen(false);
      setPhase('pre');
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        if (menuOpen) {
          setMenuOpen(false);
        } else {
          requestClose();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    const removeBack = pushBackHandler(() => {
      if (menuOpen) {
        setMenuOpen(false);
        return true;
      }
      requestClose();
      return true;
    });
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey, true);
      removeBack();
    };
  }, [open, menuOpen, requestClose]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!open) return;
    const card = cardRef.current;
    if (!card) return;

    const getDist = (a: Touch, b: Touch) =>
      Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));

    const startPinch = (t0: Touch, t1: Touch) => {
      const cur = zoomRef.current;
      gestureRef.current = {
        mode: 'pinch',
        startDist: getDist(t0, t1),
        startScale: cur.scale,
        startX: cur.x,
        startY: cur.y,
        startMidX: (t0.clientX + t1.clientX) / 2,
        startMidY: (t0.clientY + t1.clientY) / 2,
        pointerX: (t0.clientX + t1.clientX) / 2,
        pointerY: (t0.clientY + t1.clientY) / 2,
        moved: true,
      };
      swipeCloseRef.current.active = false;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        e.preventDefault();
        startPinch(e.touches[0], e.touches[1]);
        return;
      }
      if (e.touches.length === 1) {
        const t = e.touches[0];
        if (zoomRef.current.scale > 1.02) {
          e.preventDefault();
          gestureRef.current = {
            mode: 'pan',
            startDist: 1,
            startScale: zoomRef.current.scale,
            startX: zoomRef.current.x,
            startY: zoomRef.current.y,
            startMidX: t.clientX,
            startMidY: t.clientY,
            pointerX: t.clientX,
            pointerY: t.clientY,
            moved: false,
          };
        } else {
          gestureRef.current.mode = 'none';
          swipeCloseRef.current = {
            startY: t.clientY,
            currentY: t.clientY,
            active: true,
          };
        }
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const g = gestureRef.current;
      if (e.touches.length >= 2) {
        e.preventDefault();
        if (g.mode !== 'pinch') {
          startPinch(e.touches[0], e.touches[1]);
          return;
        }
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = getDist(t0, t1);
        const midX = (t0.clientX + t1.clientX) / 2;
        const midY = (t0.clientY + t1.clientY) / 2;
        const nextScale = Math.max(0.85, Math.min(4.8, g.startScale * (dist / g.startDist)));
        const rect = card.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const ratio = nextScale / g.startScale;
        const rawX =
          (g.startMidX - cx) * (1 - ratio) + g.startX * ratio + (midX - g.startMidX);
        const rawY =
          (g.startMidY - cy) * (1 - ratio) + g.startY * ratio + (midY - g.startMidY);
        const clamped = clampPan(rawX, rawY, Math.max(1, nextScale));
        applyTransform(nextScale, clamped.x, clamped.y, false);
        return;
      }

      if (e.touches.length === 1 && g.mode === 'pan') {
        e.preventDefault();
        const t = e.touches[0];
        const clamped = clampPan(
          g.startX + (t.clientX - g.pointerX),
          g.startY + (t.clientY - g.pointerY),
          zoomRef.current.scale
        );
        applyTransform(zoomRef.current.scale, clamped.x, clamped.y, false);
        return;
      }

      if (e.touches.length === 1 && swipeCloseRef.current.active) {
        const t = e.touches[0];
        const dy = t.clientY - swipeCloseRef.current.startY;
        swipeCloseRef.current.currentY = t.clientY;
        if (Math.abs(dy) > 8) {
          e.preventDefault();
          const layer = mediaLayerRef.current;
          if (layer) {
            layer.style.transition = 'none';
            layer.style.transform = `translate3d(0, ${(dy * 0.72).toFixed(1)}px, 0) scale3d(${Math.max(0.86, 1 - Math.abs(dy) / 1400).toFixed(3)}, ${Math.max(0.86, 1 - Math.abs(dy) / 1400).toFixed(3)}, 1)`;
          }
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      const g = gestureRef.current;
      if (e.touches.length === 0) {
        if (g.mode === 'pinch' || g.mode === 'pan') {
          const cur = zoomRef.current;
          if (cur.scale < 1.05) {
            applyTransform(1, 0, 0, true);
          } else {
            const finalScale = Math.min(4.5, cur.scale);
            const clamped = clampPan(cur.x, cur.y, finalScale);
            applyTransform(finalScale, clamped.x, clamped.y, true);
          }
          g.mode = 'none';
          return;
        }

        if (swipeCloseRef.current.active) {
          const dy = swipeCloseRef.current.currentY - swipeCloseRef.current.startY;
          swipeCloseRef.current.active = false;
          if (Math.abs(dy) > 95) {
            requestClose();
            return;
          }
          applyTransform(1, 0, 0, true);
        }

        if (e.changedTouches.length === 1) {
          const t = e.changedTouches[0];
          const now = Date.now();
          const prev = lastTapRef.current;
          if (
            now - prev.ts < 280 &&
            Math.hypot(t.clientX - prev.x, t.clientY - prev.y) < 32
          ) {
            lastTapRef.current = {ts: 0, x: 0, y: 0};
            if (zoomRef.current.scale > 1.05) {
              applyTransform(1, 0, 0, true);
            } else {
              zoomToPoint(2.5, t.clientX, t.clientY, true);
            }
          } else {
            lastTapRef.current = {ts: now, x: t.clientX, y: t.clientY};
          }
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const factor = Math.exp(-e.deltaY * 0.0025);
      zoomToPoint(zoomRef.current.scale * factor, e.clientX, e.clientY, false);
    };

    card.addEventListener('touchstart', onTouchStart, {passive: false});
    card.addEventListener('touchmove', onTouchMove, {passive: false});
    card.addEventListener('touchend', onTouchEnd, {passive: false});
    card.addEventListener('wheel', onWheel, {passive: false});
    return () => {
      card.removeEventListener('touchstart', onTouchStart);
      card.removeEventListener('touchmove', onTouchMove);
      card.removeEventListener('touchend', onTouchEnd);
      card.removeEventListener('wheel', onWheel);
    };
  }, [open, applyTransform, clampPan, zoomToPoint, requestClose]);

  const handleSave = async () => {
    if (saving || !coverUrl) return;
    setMenuOpen(false);
    setSaving(true);
    triggerHaptic('light');
    try {
      const res = await saveAlbumCoverToGallery(coverUrl, title);
      onNotify?.(res.message);
    } finally {
      setSaving(false);
    }
  };

  if (!open || !coverUrl) return null;

  const isShown = phase === 'open';

  return ReactDOM.createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Просмотр обложки трека"
      onClick={(e) => {
        e.stopPropagation();
        requestClose();
      }}
      className="fixed inset-0 z-[9999] flex flex-col justify-between overflow-hidden select-none"
    >
      {/* Ambient blurred cover backdrop */}
      <div
        aria-hidden="true"
        style={{
          opacity: isShown ? 1 : 0,
          transform: 'translate3d(0,0,0)',
          willChange: 'opacity',
          contain: 'strict',
          transition:
            phase === 'closing'
              ? 'opacity 200ms cubic-bezier(0.32, 0, 0.67, 0)'
              : 'opacity 260ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="pointer-events-none absolute inset-0 bg-[#05070b]"
      >
        <img
          src={coverUrl}
          alt=""
          decoding="async"
          style={{transform: 'translate3d(0,0,0) scale(1.15)'}}
          className="absolute inset-0 h-full w-full object-cover opacity-45 blur-2xl"
        />
        <div className="absolute inset-0 bg-black/58" />
      </div>

      {/* Top chrome: Track title + 3-dots menu ("Сохранить в галерею") + Close */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          opacity: isShown ? 1 : 0,
          transform: isShown ? 'translate3d(0,0,0)' : 'translate3d(0,-8px,0)',
          willChange: 'opacity, transform',
          transition: 'opacity 200ms ease, transform 220ms cubic-bezier(0.22,1,0.36,1)',
        }}
        className="relative z-20 flex w-full items-center justify-between gap-3 px-4 pt-4 pb-2 safe-pt"
      >
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold text-white">
            {title || 'Обложка трека'}
          </div>
          {performer && (
            <div className="truncate text-[12px] text-white/70">{performer}</div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div ref={menuRef} className="relative">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                triggerHaptic('selection');
                setMenuOpen((prev) => !prev);
              }}
              aria-label="Меню обложки"
              title="Ещё"
              className="tap-bounce flex h-10 w-10 items-center justify-center rounded-full border border-white/18 bg-black/55 text-white transition-colors hover:bg-white/16 disabled:opacity-50 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="h-4.5 w-4.5 animate-spin" />
              ) : (
                <MoreVertical className="h-4.5 w-4.5" />
              )}
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-12 z-30 min-w-[210px] overflow-hidden rounded-2xl border border-white/20 bg-[#111827]/92 p-1.5 text-white shadow-[0_18px_48px_rgba(0,0,0,0.6)] backdrop-blur-xl animate-modal-in">
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13.5px] font-medium text-white transition-colors hover:bg-white/12 cursor-pointer"
                >
                  <Download className="h-4 w-4 shrink-0 text-[#7DD3FC]" />
                  <span>Сохранить в галерею</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={requestClose}
            aria-label="Закрыть просмотр"
            title="Закрыть"
            className="tap-bounce flex h-10 w-10 items-center justify-center rounded-full border border-white/18 bg-black/55 text-white transition-colors hover:bg-white/16 cursor-pointer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>
      </div>

      {/* Center zoomable square album cover */}
      <div className="relative z-10 flex flex-1 items-center justify-center px-5 py-4">
        <div
          ref={cardRef}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (zoomRef.current.scale > 1.05) {
              applyTransform(1, 0, 0, true);
            } else {
              zoomToPoint(2.5, e.clientX, e.clientY, true);
            }
          }}
          onMouseDown={(e) => {
            if (e.button !== 0 || zoomRef.current.scale <= 1.02) return;
            mousePanRef.current = {
              active: true,
              startX: e.clientX,
              startY: e.clientY,
              origX: zoomRef.current.x,
              origY: zoomRef.current.y,
            };
          }}
          onMouseMove={(e) => {
            const mp = mousePanRef.current;
            if (!mp?.active) return;
            const clamped = clampPan(
              mp.origX + (e.clientX - mp.startX),
              mp.origY + (e.clientY - mp.startY),
              zoomRef.current.scale
            );
            applyTransform(zoomRef.current.scale, clamped.x, clamped.y, false);
          }}
          onMouseUp={() => {
            mousePanRef.current = null;
          }}
          onMouseLeave={() => {
            mousePanRef.current = null;
          }}
          style={{
            transform: isShown ? 'translate3d(0,0,0) scale3d(1,1,1)' : originTransform,
            opacity: phase === 'pre' && originRect ? 1 : isShown ? 1 : 0,
            transition:
              phase === 'pre'
                ? 'none'
                : phase === 'closing'
                  ? 'transform 220ms cubic-bezier(0.32,0,0.67,0), opacity 190ms ease-out'
                  : 'transform 300ms cubic-bezier(0.22,1,0.36,1), opacity 220ms ease-out',
            willChange: 'transform, opacity',
            contain: 'layout style paint',
          }}
          className={`relative aspect-square w-[min(90vw,460px)] overflow-hidden rounded-3xl border border-white/20 bg-black/40 shadow-[0_28px_72px_rgba(0,0,0,0.65)] touch-none ${
            isZoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
          }`}
        >
          <div
            ref={mediaLayerRef}
            className="h-full w-full origin-center"
            style={{
              transform: 'translate3d(0,0,0) scale3d(1,1,1)',
              willChange: 'transform',
            }}
          >
            <img
              src={coverUrl}
              alt={title || 'Обложка трека'}
              draggable={false}
              decoding="async"
              fetchPriority="high"
              className="block h-full w-full object-contain bg-black/30"
            />
          </div>
        </div>
      </div>

      {/* Bottom quick save action */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          opacity: isShown ? 1 : 0,
          transform: isShown ? 'translate3d(0,0,0)' : 'translate3d(0,10px,0)',
          willChange: 'opacity, transform',
          transition: 'opacity 200ms ease, transform 220ms cubic-bezier(0.22,1,0.36,1)',
        }}
        className="relative z-10 flex justify-center px-4 pb-6 pt-2 safe-pb"
      >
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="tap-bounce flex h-11 items-center gap-2 rounded-full border border-white/22 bg-black/55 px-5 text-[13.5px] font-medium text-white backdrop-blur-md transition-colors hover:bg-white/16 disabled:opacity-50 cursor-pointer"
        >
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4 text-[#7DD3FC]" />
          )}
          <span>Сохранить в галерею</span>
        </button>
      </div>
    </div>,
    document.body
  );
};
