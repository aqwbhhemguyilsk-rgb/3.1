import React, {useCallback, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {ChevronLeft, ChevronRight, Loader2} from 'lucide-react';
import {
  telegramService,
  type ProfilePhotoGalleryItem,
} from '../services/telegramClient';
import {triggerHaptic} from '../utils/native';
import type {AvatarOriginRect} from './AvatarLightbox';

export interface ProfileHeroGalleryHandle {
  /** Imperatively update morph progress (0..1) without React re-renders. */
  setProgress: (p: number, expandedHeight: number, origin: AvatarOriginRect, containerWidth: number) => void;
  /** Snap morph cleanly to 0 or 1 with EASE_OUT_QUINT. */
  resetLayers: () => void;
}

interface ProfileHeroGalleryProps {
  accountId: string;
  fullName: string;
  currentPhotoUrl: string | null;
  statusText: string;
  isExpanded: boolean;
  onDragProgressDelta?: (clientYDelta: number) => void;
  onDragStart?: (clientY: number) => void;
  onDragEnd?: () => void;
  onOpenLightbox: (info: {
    entityId: string;
    title: string;
    imageUrl: string;
    originRect?: AvatarOriginRect;
  }) => void;
}

function formatPhotoDate(unixSeconds: number): string {
  if (!unixSeconds || unixSeconds <= 0) return '';
  try {
    return new Date(unixSeconds * 1000).toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export const ProfileHeroGallery = React.forwardRef<
  ProfileHeroGalleryHandle,
  ProfileHeroGalleryProps
>(
  (
    {
      accountId,
      fullName,
      currentPhotoUrl,
      statusText,
      isExpanded,
      onDragStart,
      onDragProgressDelta,
      onDragEnd,
      onOpenLightbox,
    },
    ref
  ) => {
    const rootRef = useRef<HTMLDivElement>(null);
    const clipLayerRef = useRef<HTMLDivElement>(null);
    const topGradRef = useRef<HTMLDivElement>(null);
    const bottomOverlayRef = useRef<HTMLDivElement>(null);
    const barsRef = useRef<HTMLDivElement>(null);
    const mediaScaleRef = useRef<HTMLDivElement>(null);

    const [items, setItems] = useState<ProfilePhotoGalleryItem[]>(() => {
      const cached = accountId
        ? telegramService.getCachedUserProfilePhotos(accountId)
        : null;
      if (cached && cached.length > 0) return cached;
      return currentPhotoUrl
        ? [{id: '__current__', date: 0, photo: null, url: currentPhotoUrl}]
        : [];
    });
    const [activeIndex, setActiveIndex] = useState(0);
    const [loading, setLoading] = useState(false);
    const [swipeDx, setSwipeDx] = useState(0);
    const [isSwiping, setIsSwiping] = useState(false);

    const gestureRef = useRef<{
      pointerId: number;
      startX: number;
      startY: number;
      lastY: number;
      mode: 'pending' | 'horizontal' | 'vertical';
      moved: boolean;
    } | null>(null);

    const totalCount = items.length;
    const activeItem = items[activeIndex] ?? items[0] ?? null;
    const activeUrl =
      activeItem?.url || (activeIndex === 0 ? currentPhotoUrl || '' : '') || '';
    const bgPreviewUrl = activeUrl || currentPhotoUrl || '';

    // Load full gallery list when accountId or currentPhotoUrl changes
    useEffect(() => {
      if (!accountId) {
        setItems(
          currentPhotoUrl
            ? [{id: '__current__', date: 0, photo: null, url: currentPhotoUrl}]
            : []
        );
        return;
      }
      let cancelled = false;
      const startMediaFetch = (
        entry: ProfilePhotoGalleryItem,
        priority: 'high' | 'normal' | 'low'
      ) => {
        if (!entry.photo) return;
        if (!entry.url) {
          void telegramService.downloadProfilePhotoById(entry.photo, priority).then((url) => {
            if (url && !cancelled) {
              setItems((prev) =>
                prev.map((p) => (p.id === entry.id ? {...p, url} : p))
              );
            }
          });
        }
        if (entry.isVideo && !entry.videoUrl) {
          void telegramService.downloadProfileVideoById(entry.photo, priority).then((videoUrl) => {
            if (videoUrl && !cancelled) {
              setItems((prev) =>
                prev.map((p) => (p.id === entry.id ? {...p, videoUrl} : p))
              );
            }
          });
        }
      };

      const cached = telegramService.getCachedUserProfilePhotos(accountId);
      if (cached && cached.length > 0) {
        setItems(cached);
        startMediaFetch(cached[0], 'high');
        if (isExpanded && cached[1]) {
          startMediaFetch(cached[1], 'low');
        }
      } else if (currentPhotoUrl) {
        setItems([{id: '__current__', date: 0, photo: null, url: currentPhotoUrl}]);
      }

      if (isExpanded) {
        setLoading(true);
      }

      void telegramService
        .getUserProfilePhotos(accountId)
        .then((list) => {
          if (cancelled) return;
          if (list.length > 0) {
            setItems((prev) => {
              const prevById = new Map(prev.map((p) => [p.id, p]));
              return list.map((entry) => {
                const old = prevById.get(entry.id);
                return {
                  ...entry,
                  url: entry.url || old?.url || null,
                  videoUrl: entry.videoUrl || old?.videoUrl || null,
                };
              });
            });
            setActiveIndex((prev) => Math.min(prev, list.length - 1));
            setLoading(false);
            // Download primary photo + video immediately in parallel
            startMediaFetch(list[0], 'high');
            if (isExpanded && list[1]) {
              startMediaFetch(list[1], 'low');
            }
          } else {
            setLoading(false);
          }
        })
        .catch(() => {
          if (!cancelled) setLoading(false);
        });

      return () => {
        cancelled = true;
      };
    }, [accountId, currentPhotoUrl, isExpanded]);

    // Preload active photo/video and immediate neighbors on slide change
    useEffect(() => {
      if (!isExpanded || items.length === 0) return;
      let cancelled = false;
      const targets = [items[activeIndex], items[activeIndex + 1], items[activeIndex - 1]];
      for (const target of targets) {
        if (!target?.photo) continue;
        const isCurrent = target.id === items[activeIndex]?.id;
        const priority = isCurrent ? 'high' : 'low';
        if (!target.url) {
          void telegramService.downloadProfilePhotoById(target.photo, priority).then((url) => {
            if (cancelled || !url) return;
            setItems((prev) =>
              prev.map((entry) => (entry.id === target.id ? {...entry, url} : entry))
            );
          });
        }
        if (target.isVideo && !target.videoUrl) {
          void telegramService.downloadProfileVideoById(target.photo, priority).then((videoUrl) => {
            if (cancelled || !videoUrl) return;
            setItems((prev) =>
              prev.map((entry) => (entry.id === target.id ? {...entry, videoUrl} : entry))
            );
          });
        }
      }
      return () => {
        cancelled = true;
      };
    }, [isExpanded, activeIndex, items]);

    // Imperative 120 FPS style updates (zero React re-renders during drag/snap)
    useImperativeHandle(ref, () => ({
      setProgress(rawP, expandedHeight, origin, containerWidth) {
        const root = rootRef.current;
        const clip = clipLayerRef.current;
        const topGrad = topGradRef.current;
        const bottomOverlay = bottomOverlayRef.current;
        const bars = barsRef.current;
        const mediaScale = mediaScaleRef.current;
        if (!root || !clip) return;

        const p = Math.max(0, Math.min(1, rawP));
        const overscrollExtra = rawP > 1 ? Math.min(48, (rawP - 1) * 90) : 0;
        const targetH = expandedHeight + overscrollExtra;

        root.style.height = `${expandedHeight}px`;
        root.style.visibility = p <= 0.002 ? 'hidden' : 'visible';
        root.style.pointerEvents = p >= 0.96 ? 'auto' : 'none';

        const topInset = origin.top * (1 - p);
        const leftInset = origin.left * (1 - p);
        const rightInset = Math.max(0, containerWidth - (origin.left + origin.width)) * (1 - p);
        const bottomInset =
          Math.max(0, expandedHeight - (origin.top + origin.height)) * (1 - p);
        const radius = (origin.width / 2) * (1 - p);

        const clipPath = `inset(${topInset.toFixed(2)}px ${rightInset.toFixed(2)}px ${bottomInset.toFixed(2)}px ${leftInset.toFixed(2)}px round ${radius.toFixed(2)}px)`;
        clip.style.clipPath = clipPath;
        clip.style.setProperty('-webkit-clip-path', clipPath);
        clip.style.opacity = p < 0.08 ? (p / 0.08).toFixed(3) : '1';
        clip.style.transform =
          overscrollExtra > 0
            ? `translate3d(0, ${(overscrollExtra * 0.15).toFixed(2)}px, 0) scale3d(${(targetH / expandedHeight).toFixed(4)}, ${(targetH / expandedHeight).toFixed(4)}, 1)`
            : 'translate3d(0, 0, 0) scale3d(1, 1, 1)';

        if (mediaScale) {
          // Subtle zoom-out feel as the avatar lands into the wide gallery
          const s = 1 + (1 - p) * 0.08 + (overscrollExtra > 0 ? overscrollExtra / 900 : 0);
          mediaScale.style.transform = `scale3d(${s.toFixed(4)}, ${s.toFixed(4)}, 1)`;
        }

        const gradOpacity = Math.max(0, Math.min(1, (p - 0.15) / 0.65));
        if (topGrad) {
          topGrad.style.opacity = gradOpacity.toFixed(3);
        }

        const infoOpacity = Math.max(0, Math.min(1, (p - 0.42) / 0.52));
        if (bottomOverlay) {
          bottomOverlay.style.opacity = infoOpacity.toFixed(3);
          bottomOverlay.style.transform = `translate3d(0, ${((1 - infoOpacity) * 14).toFixed(2)}px, 0)`;
        }

        if (bars) {
          const barsOpacity = Math.max(0, Math.min(1, (p - 0.5) / 0.45));
          bars.style.opacity = barsOpacity.toFixed(3);
          bars.style.transform = `translate3d(0, ${((1 - barsOpacity) * -6).toFixed(2)}px, 0)`;
        }
      },
      resetLayers() {
        const root = rootRef.current;
        if (root) {
          root.style.visibility = 'hidden';
          root.style.pointerEvents = 'none';
        }
      },
    }));

    const goPrev = useCallback(() => {
      setActiveIndex((prev) => {
        if (prev <= 0) return 0;
        triggerHaptic('selection');
        return prev - 1;
      });
    }, []);

    const goNext = useCallback(() => {
      setActiveIndex((prev) => {
        if (prev >= items.length - 1) return prev;
        triggerHaptic('selection');
        return prev + 1;
      });
    }, [items.length]);

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isExpanded || e.button !== 0) return;
      if ((e.target as HTMLElement).closest('button')) return;
      gestureRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastY: e.clientY,
        mode: 'pending',
        moved: false,
      };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore capture errors on synthetic events
      }
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      const g = gestureRef.current;
      if (!g || g.pointerId !== e.pointerId) return;
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;

      if (g.mode === 'pending') {
        if (Math.hypot(dx, dy) < 8) return;
        g.moved = true;
        if (Math.abs(dy) > Math.abs(dx) * 1.15 && dy < 0) {
          g.mode = 'vertical';
          onDragStart?.(g.startY);
        } else if (Math.abs(dx) >= Math.abs(dy)) {
          g.mode = 'horizontal';
          if (totalCount > 1) setIsSwiping(true);
        } else {
          // downward pull while already expanded gives subtle rubber band
          g.mode = 'vertical';
          onDragStart?.(g.startY);
        }
      }

      if (g.mode === 'vertical') {
        const deltaFromLast = e.clientY - g.lastY;
        g.lastY = e.clientY;
        onDragProgressDelta?.(deltaFromLast);
      } else if (g.mode === 'horizontal' && totalCount > 1) {
        const atStart = activeIndex === 0 && dx > 0;
        const atEnd = activeIndex === totalCount - 1 && dx < 0;
        setSwipeDx(atStart || atEnd ? dx * 0.25 : dx * 0.92);
      }
    };

    const finishGesture = (e: React.PointerEvent<HTMLDivElement>) => {
      const g = gestureRef.current;
      if (!g || g.pointerId !== e.pointerId) return;
      gestureRef.current = null;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }

      if (g.mode === 'vertical') {
        onDragEnd?.();
      } else if (g.mode === 'horizontal') {
        setIsSwiping(false);
        if (totalCount > 1) {
          if (swipeDx < -48) {
            goNext();
          } else if (swipeDx > 48) {
            goPrev();
          }
        }
        setSwipeDx(0);
      } else if (!g.moved && isExpanded) {
        // Tap navigation: left/right edges switch photo, center opens full viewer
        const rect = e.currentTarget.getBoundingClientRect();
        const relX = (e.clientX - rect.left) / rect.width;
        if (totalCount > 1 && relX < 0.28) {
          goPrev();
        } else if (totalCount > 1 && relX > 0.72) {
          goNext();
        } else if (activeUrl || currentPhotoUrl) {
          triggerHaptic('light');
          onOpenLightbox({
            entityId: accountId,
            title: fullName,
            imageUrl: activeUrl || currentPhotoUrl || '',
            originRect: {
              left: rect.left,
              top: rect.top,
              width: rect.width,
              height: rect.height,
            },
          });
        }
      }
    };

    const dateLabel = formatPhotoDate(activeItem?.date ?? 0);

    return (
      <div
        ref={rootRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishGesture}
        onPointerCancel={finishGesture}
        style={{
          visibility: 'hidden',
          pointerEvents: 'none',
          touchAction: 'none',
        }}
        className="absolute left-0 right-0 top-0 z-20 overflow-hidden select-none"
      >
        <div
          ref={clipLayerRef}
          style={{
            willChange: isExpanded ? undefined : 'clip-path, transform, opacity',
            transformOrigin: 'center top',
          }}
          className="relative h-full w-full overflow-hidden bg-[#06090f]"
        >
          {/* Blurred ambient preview background so there are never black voids */}
          {bgPreviewUrl && (
            <img
              src={bgPreviewUrl}
              alt=""
              aria-hidden="true"
              draggable={false}
              decoding="async"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-85"
              style={{
                transform: 'translate3d(0, 0, 0) scale3d(1.18, 1.18, 1)',
                filter: 'blur(18px) saturate(1.16)',
              }}
            />
          )}

          {/* Swipeable gallery slides */}
          <div ref={mediaScaleRef} className="relative h-full w-full">
            <div
              style={{
                transform: `translate3d(calc(-${activeIndex * 100}% + ${swipeDx}px), 0, 0)`,
                transition: isSwiping
                  ? 'none'
                  : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
                willChange: isExpanded ? 'transform' : undefined,
              }}
              className="flex h-full w-full"
            >
              {(items.length > 0
                ? items
                : currentPhotoUrl
                  ? [{id: '__fallback__', date: 0, photo: null, url: currentPhotoUrl}]
                  : []
              ).map((entry, idx) => {
                const src =
                  entry.url || (idx === 0 ? currentPhotoUrl || '' : '') || '';
                const videoSrc = entry.isVideo ? entry.videoUrl || null : null;
                return (
                  <div
                    key={entry.id}
                    className="relative flex h-full w-full shrink-0 items-center justify-center overflow-hidden"
                  >
                    {src || videoSrc ? (
                      <>
                        {src && (
                          <img
                            src={src}
                            alt={fullName}
                            draggable={false}
                            className="h-full w-full object-cover object-center"
                          />
                        )}
                        {videoSrc && idx === activeIndex && (
                          <video
                            src={videoSrc}
                            poster={src || undefined}
                            autoPlay
                            loop
                            muted
                            playsInline
                            preload="auto"
                            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
                          />
                        )}
                      </>
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Loader2 className="h-7 w-7 animate-spin text-white/80" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Top gradient overlay for white header icons & story bars */}
          <div
            ref={topGradRef}
            aria-hidden="true"
            style={{
              opacity: 0,
              background:
                'linear-gradient(to bottom, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.22) 55%, rgba(0,0,0,0) 100%)',
            }}
            className="pointer-events-none absolute left-0 right-0 top-0 h-28"
          />

          {/* Story-style progress segments */}
          {totalCount > 1 && (
            <div
              ref={barsRef}
              style={{opacity: 0}}
              className="absolute left-3 right-3 top-2 z-20 flex items-center gap-1 safe-pt"
            >
              {items.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  aria-label={`Фото ${idx + 1} из ${totalCount}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerHaptic('selection');
                    setActiveIndex(idx);
                  }}
                  className="flex h-4 flex-1 items-center cursor-pointer"
                >
                  <span
                    className={`block h-[2.5px] w-full rounded-full transition-colors duration-200 ${
                      idx <= activeIndex
                        ? 'bg-white shadow-[0_0_6px_rgba(255,255,255,0.55)]'
                        : 'bg-white/35'
                    }`}
                  />
                </button>
              ))}
            </div>
          )}

          {/* Desktop left/right chevrons when expanded */}
          {isExpanded && totalCount > 1 && activeIndex > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goPrev();
              }}
              aria-label="Предыдущее фото"
              className="tap-bounce hidden sm:flex absolute left-3 top-1/2 z-20 h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/40 text-white backdrop-blur-md hover:bg-black/60 cursor-pointer"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}
          {isExpanded && totalCount > 1 && activeIndex < totalCount - 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goNext();
              }}
              aria-label="Следующее фото"
              className="tap-bounce hidden sm:flex absolute right-3 top-1/2 z-20 h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/40 text-white backdrop-blur-md hover:bg-black/60 cursor-pointer"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}

          {/* Bottom dark gradient + Name / Online status / Photo counter */}
          <div
            ref={bottomOverlayRef}
            style={{
              opacity: 0,
              background:
                'linear-gradient(to top, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.34) 55%, rgba(0,0,0,0) 100%)',
            }}
            className="pointer-events-none absolute bottom-0 left-0 right-0 z-10 flex items-end justify-between gap-3 px-4 pb-4 pt-16"
          >
            <div className="min-w-0 drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)]">
              <div className="truncate text-[21px] font-bold leading-tight text-white">
                {fullName}
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-[12.5px] font-medium text-white/85">
                <span className="text-[#4ADE80]">{statusText}</span>
                {totalCount > 1 && (
                  <span className="font-mono-num text-white/75">
                    · {activeIndex + 1} / {totalCount}
                  </span>
                )}
                {dateLabel && (
                  <span className="truncate text-white/65">· {dateLabel}</span>
                )}
                {loading && (
                  <Loader2 className="h-3 w-3 animate-spin text-white/70" />
                )}
              </div>
            </div>
            <div className="shrink-0 rounded-full border border-white/20 bg-black/40 px-2.5 py-1 text-[11px] font-medium text-white/90 backdrop-blur-md">
              Открыть
            </div>
          </div>
        </div>
      </div>
    );
  }
);

ProfileHeroGallery.displayName = 'ProfileHeroGallery';
