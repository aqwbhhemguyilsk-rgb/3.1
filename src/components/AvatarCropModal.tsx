import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  Check,
  ChevronLeft,
  FlipHorizontal2,
  Loader2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
} from 'lucide-react';
import {hapticImpactLight, hapticSelection, pushBackHandler} from '../utils/native';

export interface AvatarCropModalProps {
  open: boolean;
  file: File | null;
  title?: string;
  outputSize?: number;
  onCancel: () => void;
  onConfirm: (croppedFile: File, previewUrl: string) => void;
}

interface Offset {
  x: number;
  y: number;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function getTouchDistance(a: {clientX: number; clientY: number}, b: {clientX: number; clientY: number}): number {
  const dx = a.clientX - b.clientX;
  const dy = a.clientY - b.clientY;
  return Math.hypot(dx, dy);
}

export const AvatarCropModal: React.FC<AvatarCropModalProps> = ({
  open,
  file,
  title = 'Фото',
  outputSize = 640,
  onCancel,
  onConfirm,
}) => {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{w: number; h: number} | null>(null);
  const [viewport, setViewport] = useState<{w: number; h: number}>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? window.innerHeight : 844,
  }));

  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<Offset>({x: 0, y: 0});
  const [rotation, setRotation] = useState(0); // degrees: 0, 90, 180, 270
  const [flipX, setFlipX] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [showAdjust, setShowAdjust] = useState(false);
  const [exporting, setExporting] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const activePointersRef = useRef<Map<number, {clientX: number; clientY: number}>>(new Map());
  const dragStartRef = useRef<{x: number; y: number; offsetX: number; offsetY: number} | null>(null);
  const pinchStartRef = useRef<{dist: number; zoom: number} | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    if (!open) return;
    const updateSize = () => {
      setViewport({w: window.innerWidth, h: window.innerHeight});
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [open]);

  useEffect(() => {
    if (!open || !file) {
      setImageUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setNaturalSize(null);
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    setImageUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return nextUrl;
    });
    setNaturalSize(null);
    setZoom(1);
    setOffset({x: 0, y: 0});
    setRotation(0);
    setFlipX(false);
    setBrightness(100);
    setContrast(100);
    setShowAdjust(false);
    setExporting(false);

    return () => {
      URL.revokeObjectURL(nextUrl);
    };
  }, [open, file]);

  // LIFO back / Escape handler
  useEffect(() => {
    if (!open) return;
    const unregister = pushBackHandler(() => {
      onCancelRef.current();
      return true;
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        onCancelRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      unregister();
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const circleSize = useMemo(() => {
    const maxW = viewport.w - 24;
    const maxH = viewport.h - 210;
    return clamp(Math.floor(Math.min(maxW, maxH, 420)), 220, 420);
  }, [viewport.h, viewport.w]);

  const rotatedDims = useMemo(() => {
    if (!naturalSize) return {w: 1, h: 1};
    const isSideways = Math.abs(rotation % 180) === 90;
    return isSideways
      ? {w: naturalSize.h, h: naturalSize.w}
      : {w: naturalSize.w, h: naturalSize.h};
  }, [naturalSize, rotation]);

  const baseScale = useMemo(() => {
    if (!naturalSize) return 1;
    // Scale so the shorter side always covers the circle completely
    return Math.max(circleSize / rotatedDims.w, circleSize / rotatedDims.h);
  }, [circleSize, naturalSize, rotatedDims.h, rotatedDims.w]);

  const clampOffset = useCallback(
    (next: Offset, z: number): Offset => {
      if (!naturalSize) return {x: 0, y: 0};
      const dispW = rotatedDims.w * baseScale * z;
      const dispH = rotatedDims.h * baseScale * z;
      const maxX = Math.max(0, (dispW - circleSize) / 2);
      const maxY = Math.max(0, (dispH - circleSize) / 2);
      return {
        x: clamp(next.x, -maxX, maxX),
        y: clamp(next.y, -maxY, maxY),
      };
    },
    [baseScale, circleSize, naturalSize, rotatedDims.h, rotatedDims.w]
  );

  // Re-clamp when zoom/rotation/circleSize change
  useEffect(() => {
    setOffset((prev) => clampOffset(prev, zoom));
  }, [clampOffset, zoom]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (exporting) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, {clientX: e.clientX, clientY: e.clientY});

    const pts = Array.from(activePointersRef.current.values());
    if (pts.length === 1) {
      dragStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        offsetX: offset.x,
        offsetY: offset.y,
      };
      pinchStartRef.current = null;
    } else if (pts.length === 2) {
      dragStartRef.current = null;
      pinchStartRef.current = {
        dist: Math.max(10, getTouchDistance(pts[0], pts[1])),
        zoom,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    activePointersRef.current.set(e.pointerId, {clientX: e.clientX, clientY: e.clientY});
    const pts = Array.from(activePointersRef.current.values());

    if (pts.length === 2 && pinchStartRef.current) {
      const dist = getTouchDistance(pts[0], pts[1]);
      const nextZoom = clamp(
        pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist),
        MIN_ZOOM,
        MAX_ZOOM
      );
      setZoom(nextZoom);
      setOffset((prev) => clampOffset(prev, nextZoom));
    } else if (pts.length === 1 && dragStartRef.current) {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      setOffset(
        clampOffset(
          {
            x: dragStartRef.current.offsetX + dx,
            y: dragStartRef.current.offsetY + dy,
          },
          zoom
        )
      );
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    const pts = Array.from(activePointersRef.current.values());
    if (pts.length === 1) {
      pinchStartRef.current = null;
      dragStartRef.current = {
        x: pts[0].clientX,
        y: pts[0].clientY,
        offsetX: offset.x,
        offsetY: offset.y,
      };
    } else {
      pinchStartRef.current = null;
      dragStartRef.current = null;
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    const nextZoom = clamp(zoom * factor, MIN_ZOOM, MAX_ZOOM);
    setZoom(nextZoom);
    setOffset((prev) => clampOffset(prev, nextZoom));
  };

  const handleRotate = () => {
    hapticSelection();
    setRotation((prev) => (prev + 90) % 360);
    setOffset({x: 0, y: 0});
  };

  const handleFlip = () => {
    hapticSelection();
    setFlipX((prev) => !prev);
  };

  const handleReset = () => {
    hapticSelection();
    setZoom(1);
    setOffset({x: 0, y: 0});
    setRotation(0);
    setFlipX(false);
    setBrightness(100);
    setContrast(100);
  };

  const handleConfirm = async () => {
    const img = imgRef.current;
    if (!img || !naturalSize || exporting) return;
    hapticImpactLight();
    setExporting(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = outputSize;
      canvas.height = outputSize;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, outputSize, outputSize);

      const ratio = outputSize / circleSize;
      const totalScale = baseScale * zoom * ratio;

      ctx.save();
      ctx.filter = `brightness(${brightness}%) contrast(${contrast}%)`;
      ctx.translate(outputSize / 2 + offset.x * ratio, outputSize / 2 + offset.y * ratio);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.scale(flipX ? -totalScale : totalScale, totalScale);
      ctx.drawImage(img, -naturalSize.w / 2, -naturalSize.h / 2, naturalSize.w, naturalSize.h);
      ctx.restore();

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Не удалось сохранить изображение'))),
          'image/jpeg',
          0.92
        );
      });

      const baseName = (file?.name || 'avatar').replace(/\.[^.]+$/, '');
      const croppedFile = new File([blob], `${baseName}_avatar.jpg`, {
        type: 'image/jpeg',
        lastModified: Date.now(),
      });
      const previewUrl = URL.createObjectURL(blob);
      onConfirm(croppedFile, previewUrl);
    } catch {
      onCancel();
    } finally {
      setExporting(false);
    }
  };

  if (!open || !file || !imageUrl || typeof document === 'undefined') return null;

  const totalDisplayScale = baseScale * zoom;

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[10120] flex flex-col overflow-hidden bg-black text-white select-none touch-none animate-backdrop-in"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Top subtle title */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center justify-center pt-4 safe-pt"
      >
        <span className="rounded-full bg-black/45 px-3.5 py-1 text-[13.5px] font-medium text-white/85 backdrop-blur-md">
          {title}
        </span>
      </div>

      {/* Interactive Pan/Pinch Stage */}
      <div
        className="relative flex flex-1 items-center justify-center overflow-hidden cursor-grab active:cursor-grabbing"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
      >
        {/* Image layer */}
        <img
          ref={imgRef}
          src={imageUrl}
          alt="Предпросмотр аватара"
          draggable={false}
          onLoad={(e) => {
            const el = e.currentTarget;
            if (el.naturalWidth > 0 && el.naturalHeight > 0) {
              setNaturalSize({w: el.naturalWidth, h: el.naturalHeight});
            }
          }}
          style={{
            width: naturalSize ? `${naturalSize.w}px` : 'auto',
            height: naturalSize ? `${naturalSize.h}px` : 'auto',
            maxWidth: 'none',
            maxHeight: 'none',
            filter: `brightness(${brightness}%) contrast(${contrast}%)`,
            transform: `translate3d(${offset.x}px, ${offset.y}px, 0) rotate(${rotation}deg) scale(${
              flipX ? -totalDisplayScale : totalDisplayScale
            }, ${totalDisplayScale})`,
            willChange: 'transform',
          }}
          className="pointer-events-none select-none"
        />

        {/* Dark circular cutout overlay matching iOS Telegram screenshot */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center"
        >
          <div
            style={{
              width: `${circleSize}px`,
              height: `${circleSize}px`,
              borderRadius: '9999px',
              boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.72)',
            }}
            className="ring-1 ring-white/25"
          />
        </div>

        {/* Loading indicator before image dimensions are ready */}
        {!naturalSize && (
          <div className="pointer-events-none absolute z-20 flex items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-white/75" />
          </div>
        )}
      </div>

      {/* Bottom Floating Liquid Glass Controls matching attached photo */}
      <div
        className="relative z-30 flex shrink-0 flex-col items-center gap-3 px-4 pt-2"
        style={{paddingBottom: 'max(18px, env(safe-area-inset-bottom))'}}
      >
        {showAdjust && (
          <div className="w-full max-w-[340px] space-y-2.5 rounded-[22px] border border-white/[0.16] bg-[#1c1c1e]/88 px-4 py-3 backdrop-blur-2xl shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.22),0_12px_36px_rgba(0,0,0,0.65)] animate-modal-in">
            <label className="flex items-center gap-3 text-[12px] text-white/75">
              <span className="w-20 shrink-0">Масштаб</span>
              <input
                type="range"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={0.02}
                value={zoom}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setZoom(next);
                  setOffset((prev) => clampOffset(prev, next));
                }}
                className="h-1.5 flex-1 accent-[#2B9AF3]"
              />
              <span className="w-9 text-right tabular-nums text-white/90">
                {zoom.toFixed(1)}×
              </span>
            </label>
            <label className="flex items-center gap-3 text-[12px] text-white/75">
              <span className="w-20 shrink-0">Яркость</span>
              <input
                type="range"
                min={60}
                max={150}
                step={1}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
                className="h-1.5 flex-1 accent-[#2B9AF3]"
              />
              <span className="w-9 text-right tabular-nums text-white/90">{brightness}%</span>
            </label>
            <label className="flex items-center gap-3 text-[12px] text-white/75">
              <span className="w-20 shrink-0">Контраст</span>
              <input
                type="range"
                min={60}
                max={150}
                step={1}
                value={contrast}
                onChange={(e) => setContrast(Number(e.target.value))}
                className="h-1.5 flex-1 accent-[#2B9AF3]"
              />
              <span className="w-9 text-right tabular-nums text-white/90">{contrast}%</span>
            </label>
          </div>
        )}

        <div className="flex w-full max-w-[380px] items-center justify-between gap-3">
          {/* Left Cancel (<) */}
          <button
            type="button"
            disabled={exporting}
            onClick={() => {
              hapticSelection();
              onCancel();
            }}
            aria-label="Отмена"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/[0.16] bg-[#1e1e20]/85 text-white backdrop-blur-2xl shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.22),0_8px_24px_rgba(0,0,0,0.45)] transition hover:bg-white/[0.18] active:scale-95 cursor-pointer"
          >
            <ChevronLeft className="h-6 w-6 -ml-0.5" strokeWidth={2.2} />
          </button>

          {/* Center Pill Dock */}
          <div className="flex h-12 items-center gap-1 rounded-full border border-white/[0.16] bg-[#1e1e20]/85 px-2.5 backdrop-blur-2xl shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.22),0_8px_24px_rgba(0,0,0,0.45)]">
            <button
              type="button"
              onClick={handleRotate}
              title="Повернуть"
              aria-label="Повернуть на 90°"
              className="flex h-10 w-11 items-center justify-center rounded-full text-white/90 transition hover:bg-white/[0.12] active:scale-90 cursor-pointer"
            >
              <RotateCw className="h-5 w-5" strokeWidth={1.9} />
            </button>
            <button
              type="button"
              onClick={handleFlip}
              title="Отразить"
              aria-label="Отразить по горизонтали"
              className={`flex h-10 w-11 items-center justify-center rounded-full transition active:scale-90 cursor-pointer ${
                flipX ? 'bg-white/[0.18] text-[#54aef7]' : 'text-white/90 hover:bg-white/[0.12]'
              }`}
            >
              <FlipHorizontal2 className="h-5 w-5" strokeWidth={1.9} />
            </button>
            <button
              type="button"
              onClick={handleReset}
              title="Сбросить"
              aria-label="Сбросить изменения"
              className="flex h-10 w-11 items-center justify-center rounded-full text-white/90 transition hover:bg-white/[0.12] active:scale-90 cursor-pointer"
            >
              <RotateCcw className="h-[19px] w-[19px]" strokeWidth={1.9} />
            </button>
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setShowAdjust((v) => !v);
              }}
              title="Коррекция и масштаб"
              aria-label="Коррекция и масштаб"
              className={`flex h-10 w-11 items-center justify-center rounded-full transition active:scale-90 cursor-pointer ${
                showAdjust ? 'bg-white/[0.18] text-[#54aef7]' : 'text-white/90 hover:bg-white/[0.12]'
              }`}
            >
              <SlidersHorizontal className="h-5 w-5" strokeWidth={1.9} />
            </button>
          </div>

          {/* Right Blue Check (✓) */}
          <button
            type="button"
            disabled={exporting || !naturalSize}
            onClick={() => void handleConfirm()}
            aria-label="Применить фото"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#0A84FF] text-white shadow-[0_8px_24px_rgba(10,132,255,0.45),inset_0_1px_0.5px_rgba(255,255,255,0.35)] transition hover:bg-[#1f90ff] active:scale-95 disabled:opacity-50 cursor-pointer"
          >
            {exporting ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Check className="h-6 w-6" strokeWidth={2.5} />
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
