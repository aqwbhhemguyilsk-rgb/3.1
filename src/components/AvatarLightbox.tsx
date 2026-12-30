import React, {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Forward,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {ChatDialog, ChatMessage} from '../types/telegram';
import {
  telegramService,
  type ProfilePhotoGalleryItem,
} from '../services/telegramClient';
import {triggerHaptic} from '../utils/native';
import {canForwardToDialog} from '../utils/chatPermissions';
import {Avatar} from './Avatar';

export interface AvatarOriginRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface AvatarLightboxProps {
  entityId: string;
  initialImageUrl: string;
  alt?: string;
  isSelf?: boolean;
  myId?: string;
  dialogs?: ChatDialog[];
  originRect?: AvatarOriginRect | null;
  onClose: () => void;
  onNotify?: (msg: string) => void;
  onAvatarUpdated?: (dataUrl: string) => void;
  onPhotoShared?: (
    targetChatId: string,
    sent: ChatMessage | null,
    targetTitle: string
  ) => void;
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

export const AvatarLightbox: React.FC<AvatarLightboxProps> = ({
  entityId,
  initialImageUrl,
  alt = 'Аватар',
  isSelf = false,
  myId = '',
  dialogs = [],
  originRect = null,
  onClose,
  onNotify,
  onAvatarUpdated,
  onPhotoShared,
}) => {
  const [items, setItems] = useState<ProfilePhotoGalleryItem[]>(() => {
    const cached = telegramService.getCachedUserProfilePhotos(entityId);
    if (cached && cached.length > 0) {
      return cached;
    }
    return initialImageUrl
      ? [{id: '__initial__', date: 0, photo: null, url: initialImageUrl}]
      : [];
  });
  const [activeIndex, setActiveIndex] = useState(0);
  const [loadingGallery, setLoadingGallery] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareSearch, setShareSearch] = useState('');
  const [shareBusyId, setShareBusyId] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [fallbackBigUrl, setFallbackBigUrl] = useState<string | null>(null);

  const reducedMotionRef = useRef(
    typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
  const [phase, setPhase] = useState<'pre-expand' | 'expanding' | 'open' | 'closing'>(
    () => (reducedMotionRef.current ? 'open' : 'pre-expand')
  );
  const [controlsVisible, setControlsVisible] = useState(() => reducedMotionRef.current);
  const [originTransform, setOriginTransform] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const mediaLayerRef = useRef<HTMLDivElement>(null);
  const closingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);

  const mountedRef = useRef(true);
  const failedPhotoIdsRef = useRef<Set<string>>(new Set());
  const failedVideoIdsRef = useRef<Set<string>>(new Set());
  const dragStartRef = useRef<{x: number; y: number; active: boolean; moved: boolean} | null>(
    null
  );

  // Smooth zoom/pan state (no percentage indicator shown anywhere)
  const [isZoomed, setIsZoomed] = useState(false);
  const zoomRef = useRef({scale: 1, x: 0, y: 0});
  const gestureRef = useRef<{
    mode: 'none' | 'pinch' | 'pan' | 'swipe';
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
  const lastTapRef = useRef<{ts: number; x: number; y: number}>({ts: 0, x: 0, y: 0});
  const singleTapTimerRef = useRef<number | null>(null);
  const mousePanRef = useRef<{active: boolean; startX: number; startY: number; origX: number; origY: number} | null>(null);

  const clampPanForScale = useCallback((x: number, y: number, scale: number, allowRubber = false) => {
    const el = cardRef.current;
    const w = el?.clientWidth || 320;
    const h = el?.clientHeight || 320;
    const maxX = Math.max(0, (w * (scale - 1)) / 2);
    const maxY = Math.max(0, (h * (scale - 1)) / 2);
    if (!allowRubber) {
      return {
        x: Math.max(-maxX, Math.min(maxX, x)),
        y: Math.max(-maxY, Math.min(maxY, y)),
      };
    }
    const rubber = (val: number, max: number) => {
      if (val > max) return max + (val - max) * 0.35;
      if (val < -max) return -max + (val + max) * 0.35;
      return val;
    };
    return {
      x: rubber(x, maxX),
      y: rubber(y, maxY),
    };
  }, []);

  const applyMediaTransform = useCallback(
    (scale: number, x: number, y: number, animate: boolean) => {
      zoomRef.current = {scale, x, y};
      const layer = mediaLayerRef.current;
      if (layer) {
        layer.style.transition = animate
          ? 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)'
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

  const resetZoom = useCallback(
    (animate = true) => {
      applyMediaTransform(1, 0, 0, animate);
    },
    [applyMediaTransform]
  );

  const zoomToPoint = useCallback(
    (targetScale: number, clientX: number, clientY: number, animate = true) => {
      const card = cardRef.current;
      const clampedScale = Math.max(1, Math.min(5, targetScale));
      if (clampedScale <= 1.02 || !card) {
        applyMediaTransform(1, 0, 0, animate);
        return;
      }
      const rect = card.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const cur = zoomRef.current;
      const ratio = clampedScale / cur.scale;
      const rawX = (clientX - cx) * (1 - ratio) + cur.x * ratio;
      const rawY = (clientY - cy) * (1 - ratio) + cur.y * ratio;
      const clamped = clampPanForScale(rawX, rawY, clampedScale, false);
      applyMediaTransform(clampedScale, clamped.x, clamped.y, animate);
    },
    [applyMediaTransform, clampPanForScale]
  );

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, []);

  // Use the full origin morph for self avatars; for other users use a lightweight,
  // guaranteed-smooth centered scale+fade with zero cross-screen blur/layout jank.
  const useOriginMorph = Boolean(isSelf && originRect && originRect.width > 0 && originRect.height > 0);

  useLayoutEffect(() => {
    if (reducedMotionRef.current) return;
    const cardEl = cardRef.current;
    let startTransform = 'translate3d(0, 0, 0) scale3d(0.92, 0.92, 1)';
    if (useOriginMorph && cardEl && originRect) {
      const finalRect = cardEl.getBoundingClientRect();
      if (finalRect.width > 0 && finalRect.height > 0) {
        const dx =
          originRect.left +
          originRect.width / 2 -
          (finalRect.left + finalRect.width / 2);
        const dy =
          originRect.top +
          originRect.height / 2 -
          (finalRect.top + finalRect.height / 2);
        const scale = Math.max(0.1, Math.min(1, originRect.width / finalRect.width));
        startTransform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale3d(${scale.toFixed(4)}, ${scale.toFixed(4)}, 1)`;
      }
    }

    if (cardEl) {
      cardEl.style.transition = 'none';
      cardEl.style.transform = startTransform;
      cardEl.style.opacity = useOriginMorph ? '1' : '0';
    }
    setOriginTransform(startTransform);

    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (!mountedRef.current || closingRef.current) return;
        setPhase('expanding');
      });
    });

    const controlsDelay = useOriginMorph ? 260 : 120;
    const openDelay = useOriginMorph ? 360 : 230;

    const controlsTimer = window.setTimeout(() => {
      if (!mountedRef.current || closingRef.current) return;
      setControlsVisible(true);
    }, controlsDelay);

    const openTimer = window.setTimeout(() => {
      if (!mountedRef.current || closingRef.current) return;
      setPhase('open');
    }, openDelay);

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      window.clearTimeout(controlsTimer);
      window.clearTimeout(openTimer);
    };
  }, [originRect, useOriginMorph]);

  const handleRequestClose = useCallback(() => {
    if (closingRef.current) return;
    if (singleTapTimerRef.current !== null) {
      window.clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }
    resetZoom(false);
    if (reducedMotionRef.current) {
      onClose();
      return;
    }
    closingRef.current = true;
    setControlsVisible(false);
    setPhase('closing');
    const duration = useOriginMorph && activeIndex === 0 ? 260 : 180;
    closeTimerRef.current = window.setTimeout(() => {
      onClose();
    }, duration);
  }, [activeIndex, useOriginMorph, onClose, resetZoom]);

  // Lock body scroll while viewer is open
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Hydrate cached avatar history immediately and fetch updates in parallel
  // without blocking the opening morph animation.
  useEffect(() => {
    if (!entityId) {
      setLoadingGallery(false);
      return;
    }
    let cancelled = false;
    setActiveIndex(0);
    failedPhotoIdsRef.current.clear();
    failedVideoIdsRef.current.clear();

    const applyPhotoUrl = (photoId: string, url: string) => {
      if (cancelled || !mountedRef.current) return;
      setItems((prev) =>
        prev.map((entry) => (entry.id === photoId ? {...entry, url} : entry))
      );
    };

    const applyVideoUrl = (photoId: string, videoUrl: string) => {
      if (cancelled || !mountedRef.current) return;
      setItems((prev) =>
        prev.map((entry) => (entry.id === photoId ? {...entry, videoUrl} : entry))
      );
    };

    const hydrateEntryMedia = (entry: ProfilePhotoGalleryItem, priority: 'high' | 'normal' | 'low') => {
      if (!entry.photo) return;
      if (!entry.url) {
        void telegramService.downloadProfilePhotoById(entry.photo, priority).then((url) => {
          if (url) applyPhotoUrl(entry.id, url);
        });
      }
      if (entry.isVideo && !entry.videoUrl) {
        void telegramService.downloadProfileVideoById(entry.photo, priority).then((videoUrl) => {
          if (videoUrl) applyVideoUrl(entry.id, videoUrl);
        });
      }
    };

    // Hydrate cached history synchronously on open / entity change so active
    // photo & video start immediately before getUserProfilePhotos finishes.
    const cached = telegramService.getCachedUserProfilePhotos(entityId);
    if (cached && cached.length > 0) {
      setItems(cached);
      setLoadingGallery(false);
      hydrateEntryMedia(cached[0], 'high');
      if (cached[1]) hydrateEntryMedia(cached[1], 'low');
    } else {
      setLoadingGallery(true);
    }

    void telegramService
      .getUserProfilePhotos(entityId)
      .then(async (list) => {
        if (cancelled || !mountedRef.current) return;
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
          setLoadingGallery(false);

          // Download active (index 0) photo & video immediately in parallel
          hydrateEntryMedia(list[0], 'high');
          if (list[1]) hydrateEntryMedia(list[1], 'low');

          // Preload remaining static history photos at low priority in small batches
          const rest = list.slice(1);
          const batchSize = 3;
          for (let i = 0; i < rest.length; i += batchSize) {
            if (cancelled || !mountedRef.current) break;
            const batch = rest.slice(i, i + batchSize);
            await Promise.all(
              batch.map(async (entry) => {
                if (entry.photo && !entry.url) {
                  const url = await telegramService.downloadProfilePhotoById(entry.photo, 'low');
                  if (url) applyPhotoUrl(entry.id, url);
                }
              })
            );
          }
        } else {
          // Group/channel or no history returned: ensure full-size current avatar
          const big = await telegramService.getProfilePhotoBigUrl(entityId);
          if (cancelled || !mountedRef.current) return;
          if (big) {
            setFallbackBigUrl(big);
            setItems((prev) => {
              if (prev.length === 0) {
                return [{id: '__initial__', date: 0, photo: null, url: big}];
              }
              return prev.map((entry, idx) =>
                idx === 0 && !entry.photo ? {...entry, url: big} : entry
              );
            });
          }
          setLoadingGallery(false);
        }
      })
      .catch(() => {
        if (!cancelled && mountedRef.current) {
          setLoadingGallery(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [entityId]);

  const activeItem = items[activeIndex] ?? items[0] ?? null;
  const totalCount = items.length;

  // Ensure the currently viewed photo/video and immediate neighbors are downloaded
  useEffect(() => {
    if (!activeItem?.photo) return;
    let cancelled = false;
    const targets = [items[activeIndex], items[activeIndex + 1], items[activeIndex - 1]];
    for (const target of targets) {
      if (!target?.photo) continue;
      const isCurrent = target.id === activeItem.id;
      const priority = isCurrent ? 'high' : 'low';
      if (!target.url && !failedPhotoIdsRef.current.has(target.id)) {
        void telegramService.downloadProfilePhotoById(target.photo, priority).then((url) => {
          if (cancelled || !mountedRef.current) return;
          if (!url) {
            failedPhotoIdsRef.current.add(target.id);
            return;
          }
          setItems((prev) =>
            prev.map((entry) => (entry.id === target.id ? {...entry, url} : entry))
          );
        });
      }
      if (target.isVideo && !target.videoUrl && !failedVideoIdsRef.current.has(target.id)) {
        void telegramService.downloadProfileVideoById(target.photo, priority).then((videoUrl) => {
          if (cancelled || !mountedRef.current) return;
          if (!videoUrl) {
            failedVideoIdsRef.current.add(target.id);
            return;
          }
          setItems((prev) =>
            prev.map((entry) => (entry.id === target.id ? {...entry, videoUrl} : entry))
          );
        });
      }
    }
    return () => {
      cancelled = true;
    };
  }, [activeIndex, activeItem?.id, activeItem?.photo, items]);

  const activeDisplayUrl =
    activeItem?.url ||
    (activeIndex === 0 ? fallbackBigUrl || initialImageUrl : '') ||
    '';
  const bgUrl = activeDisplayUrl || fallbackBigUrl || initialImageUrl;

  // Reset zoom smoothly whenever the active photo changes
  useEffect(() => {
    resetZoom(false);
  }, [activeIndex, entityId, resetZoom]);

  const goPrev = useCallback(() => {
    resetZoom(false);
    setActiveIndex((prev) => (prev > 0 ? prev - 1 : prev));
  }, [resetZoom]);

  const goNext = useCallback(() => {
    resetZoom(false);
    setActiveIndex((prev) => (prev < items.length - 1 ? prev + 1 : prev));
  }, [items.length, resetZoom]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        if (confirmDeleteOpen) {
          if (!deleting) setConfirmDeleteOpen(false);
        } else if (shareOpen) {
          if (!shareBusyId) setShareOpen(false);
        } else {
          handleRequestClose();
        }
        return;
      }
      if (shareOpen || confirmDeleteOpen || closingRef.current) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [confirmDeleteOpen, deleting, shareOpen, shareBusyId, handleRequestClose, goPrev, goNext]);

  const handleDownloadCurrent = async () => {
    if (downloading) return;
    triggerHaptic('light');
    setDownloading(true);
    try {
      const res = await telegramService.downloadSpecificAvatarToGallery(
        activeItem,
        entityId,
        activeDisplayUrl || initialImageUrl
      );
      onNotify?.(res.message);
    } finally {
      if (mountedRef.current) setDownloading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!activeItem?.photo || deleting) return;
    triggerHaptic('medium');
    setDeleting(true);
    try {
      const result = await telegramService.deleteMyProfilePhoto(activeItem.photo);
      if (!mountedRef.current) return;
      setConfirmDeleteOpen(false);
      onAvatarUpdated?.(result.newDataUrl);
      onNotify?.('Фото профиля удалено');

      if (result.remainingPhotos.length === 0) {
        handleRequestClose();
        return;
      }
      setItems(result.remainingPhotos);
      setActiveIndex((prev) =>
        Math.min(prev, result.remainingPhotos.length - 1)
      );
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось удалить фото';
      onNotify?.(msg);
    } finally {
      if (mountedRef.current) setDeleting(false);
    }
  };

  const handleSendToDialog = async (targetId: string, targetTitle: string) => {
    if (shareBusyId) return;
    triggerHaptic('light');
    setShareBusyId(targetId);
    try {
      const sent = await telegramService.shareProfilePhotoToPeer(
        targetId,
        activeItem,
        entityId,
        activeDisplayUrl || initialImageUrl
      );
      onPhotoShared?.(targetId, sent, targetTitle);
      onNotify?.(`Отправлено в «${targetTitle}»`);
      if (mountedRef.current) {
        setShareOpen(false);
        setShareSearch('');
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось отправить фото';
      onNotify?.(msg);
    } finally {
      if (mountedRef.current) setShareBusyId(null);
    }
  };

  const filteredShareDialogs = useMemo(() => {
    const q = shareSearch.trim().toLowerCase();
    const seen = new Set<string>();
    const list: ChatDialog[] = [];
    for (const d of dialogs) {
      if (seen.has(d.id)) continue;
      seen.add(d.id);
      if (d.isSaved || (myId && d.id === myId)) continue;
      if (!canForwardToDialog(d, {photo: true})) continue;
      if (q) {
        const hitTitle = d.title.toLowerCase().includes(q);
        const hitUser = (d.username || '').toLowerCase().includes(q);
        if (!hitTitle && !hitUser) continue;
      }
      list.push(d);
    }
    return list;
  }, [dialogs, shareSearch, myId]);

  const savedDialog = useMemo(
    () => dialogs.find((d) => d.isSaved || (myId && d.id === myId)) ?? null,
    [dialogs, myId]
  );
  const showSavedRow = useMemo(() => {
    const q = shareSearch.trim().toLowerCase();
    return Boolean(myId || savedDialog) && (!q || 'избранное'.includes(q) || 'saved'.includes(q));
  }, [myId, savedDialog, shareSearch]);

  // Swipe handlers (touch + mouse/pointer)
  const beginDrag = (clientX: number, clientY: number) => {
    dragStartRef.current = {x: clientX, y: clientY, active: true, moved: false};
  };

  const moveDrag = (clientX: number, clientY: number) => {
    const st = dragStartRef.current;
    if (!st || !st.active || totalCount <= 1) return;
    const dx = clientX - st.x;
    const dy = clientY - st.y;
    if (!st.moved && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) {
      st.active = false;
      setDragOffsetX(0);
      return;
    }
    if (Math.abs(dx) > 6) st.moved = true;
    // Slight resistance at edges
    const atStart = activeIndex === 0 && dx > 0;
    const atEnd = activeIndex === totalCount - 1 && dx < 0;
    setDragOffsetX(atStart || atEnd ? dx * 0.25 : dx * 0.85);
  };

  const endDrag = () => {
    const st = dragStartRef.current;
    if (st && st.active && st.moved && totalCount > 1) {
      const threshold = 48;
      if (dragOffsetX < -threshold) {
        goNext();
      } else if (dragOffsetX > threshold) {
        goPrev();
      }
    }
    setDragOffsetX(0);
    window.setTimeout(() => {
      if (dragStartRef.current === st) {
        dragStartRef.current = null;
      }
    }, 0);
  };

  // Non-passive touch & wheel listeners on the card so pinch-zoom is immediate,
  // smooth (1:1 finger tracking), elastic on release, and never triggers browser page zoom.
  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;

    const getDist = (a: Touch, b: Touch) =>
      Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));

    const startPinch = (t0: Touch, t1: Touch) => {
      const dist = getDist(t0, t1);
      const midX = (t0.clientX + t1.clientX) / 2;
      const midY = (t0.clientY + t1.clientY) / 2;
      const cur = zoomRef.current;
      gestureRef.current = {
        mode: 'pinch',
        startDist: dist,
        startScale: cur.scale,
        startX: cur.x,
        startY: cur.y,
        startMidX: midX,
        startMidY: midY,
        pointerX: midX,
        pointerY: midY,
        moved: true,
      };
      if (dragStartRef.current) {
        dragStartRef.current.active = false;
        dragStartRef.current.moved = true;
      }
      setDragOffsetX(0);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (closingRef.current || shareOpen || confirmDeleteOpen) return;
      // Ignore gestures that start on the download button
      if ((e.target as HTMLElement | null)?.closest('button')) return;

      if (e.touches.length >= 2) {
        e.preventDefault();
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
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
          gestureRef.current = {
            mode: 'swipe',
            startDist: 1,
            startScale: 1,
            startX: 0,
            startY: 0,
            startMidX: t.clientX,
            startMidY: t.clientY,
            pointerX: t.clientX,
            pointerY: t.clientY,
            moved: false,
          };
        }
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (closingRef.current || shareOpen || confirmDeleteOpen) return;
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

        // Soft elastic bounds during active pinch (0.85x .. 5.5x)
        const rawScale = g.startScale * (dist / g.startDist);
        let nextScale = rawScale;
        if (rawScale < 1) {
          nextScale = Math.max(0.85, 1 - (1 - rawScale) * 0.35);
        } else if (rawScale > 5) {
          nextScale = Math.min(5.5, 5 + (rawScale - 5) * 0.25);
        }

        const rect = card.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const ratio = nextScale / g.startScale;
        const rawX = (g.startMidX - cx) * (1 - ratio) + g.startX * ratio + (midX - g.startMidX);
        const rawY = (g.startMidY - cy) * (1 - ratio) + g.startY * ratio + (midY - g.startMidY);
        const clamped = clampPanForScale(rawX, rawY, Math.max(1, nextScale), true);
        applyMediaTransform(nextScale, clamped.x, clamped.y, false);
        return;
      }

      if (e.touches.length === 1 && g.mode === 'pan') {
        e.preventDefault();
        const t = e.touches[0];
        const dx = t.clientX - g.pointerX;
        const dy = t.clientY - g.pointerY;
        if (Math.hypot(dx, dy) > 4) g.moved = true;
        const clamped = clampPanForScale(g.startX + dx, g.startY + dy, zoomRef.current.scale, true);
        applyMediaTransform(zoomRef.current.scale, clamped.x, clamped.y, false);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      const g = gestureRef.current;

      // Transition seamlessly from 2-finger pinch to 1-finger pan if user lifts one finger
      if (e.touches.length === 1 && g.mode === 'pinch') {
        const cur = zoomRef.current;
        const targetScale = cur.scale < 1.04 ? 1 : Math.min(5, cur.scale);
        if (targetScale === 1) {
          applyMediaTransform(1, 0, 0, true);
          gestureRef.current.mode = 'none';
        } else {
          const clamped = clampPanForScale(cur.x, cur.y, targetScale, false);
          if (targetScale !== cur.scale || clamped.x !== cur.x || clamped.y !== cur.y) {
            applyMediaTransform(targetScale, clamped.x, clamped.y, true);
          }
          const t = e.touches[0];
          gestureRef.current = {
            mode: 'pan',
            startDist: 1,
            startScale: targetScale,
            startX: clamped.x,
            startY: clamped.y,
            startMidX: t.clientX,
            startMidY: t.clientY,
            pointerX: t.clientX,
            pointerY: t.clientY,
            moved: true,
          };
        }
        return;
      }

      if (e.touches.length === 0) {
        const cur = zoomRef.current;
        if (g.mode === 'pinch' || g.mode === 'pan') {
          if (cur.scale < 1.04) {
            applyMediaTransform(1, 0, 0, true);
          } else {
            const finalScale = Math.min(5, cur.scale);
            const clamped = clampPanForScale(cur.x, cur.y, finalScale, false);
            applyMediaTransform(finalScale, clamped.x, clamped.y, true);
          }
        }
        // Double-tap detection for quick smooth zoom in/out
        if (
          e.changedTouches.length === 1 &&
          !g.moved &&
          !dragStartRef.current?.moved &&
          g.mode !== 'pinch'
        ) {
          const t = e.changedTouches[0];
          const now = Date.now();
          const prev = lastTapRef.current;
          if (
            now - prev.ts < 280 &&
            Math.hypot(t.clientX - prev.x, t.clientY - prev.y) < 32
          ) {
            e.preventDefault();
            if (singleTapTimerRef.current !== null) {
              window.clearTimeout(singleTapTimerRef.current);
              singleTapTimerRef.current = null;
            }
            lastTapRef.current = {ts: 0, x: 0, y: 0};
            if (zoomRef.current.scale > 1.04) {
              applyMediaTransform(1, 0, 0, true);
            } else {
              zoomToPoint(2.5, t.clientX, t.clientY, true);
            }
          } else {
            lastTapRef.current = {ts: now, x: t.clientX, y: t.clientY};
          }
        }
        gestureRef.current.mode = 'none';
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (closingRef.current || shareOpen || confirmDeleteOpen) return;
      e.preventDefault();
      e.stopPropagation();
      const factor = Math.exp(-e.deltaY * 0.0025);
      const nextScale = zoomRef.current.scale * factor;
      zoomToPoint(nextScale, e.clientX, e.clientY, false);
    };

    card.addEventListener('touchstart', onTouchStart, {passive: false});
    card.addEventListener('touchmove', onTouchMove, {passive: false});
    card.addEventListener('touchend', onTouchEnd, {passive: false});
    card.addEventListener('touchcancel', onTouchEnd, {passive: false});
    card.addEventListener('wheel', onWheel, {passive: false});
    return () => {
      card.removeEventListener('touchstart', onTouchStart);
      card.removeEventListener('touchmove', onTouchMove);
      card.removeEventListener('touchend', onTouchEnd);
      card.removeEventListener('touchcancel', onTouchEnd);
      card.removeEventListener('wheel', onWheel);
    };
  }, [shareOpen, confirmDeleteOpen, clampPanForScale, applyMediaTransform, zoomToPoint]);

  const handleCardClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (dragStartRef.current?.moved) return;
    if (zoomRef.current.scale > 1.02) return;
    if (totalCount <= 1) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    if (relX < 0.35) {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
      singleTapTimerRef.current = window.setTimeout(() => {
        singleTapTimerRef.current = null;
        if (zoomRef.current.scale <= 1.02) goPrev();
      }, 220);
    } else if (relX > 0.65) {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
      singleTapTimerRef.current = window.setTimeout(() => {
        singleTapTimerRef.current = null;
        if (zoomRef.current.scale <= 1.02) goNext();
      }, 220);
    }
  };

  const handleCardDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if ((e.target as HTMLElement | null)?.closest('button')) return;
    if (singleTapTimerRef.current !== null) {
      window.clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }
    if (zoomRef.current.scale > 1.04) {
      resetZoom(true);
    } else {
      zoomToPoint(2.5, e.clientX, e.clientY, true);
    }
  };

  const dateLabel = formatPhotoDate(activeItem?.date ?? 0);
  const canDeleteCurrent = Boolean(isSelf && activeItem?.photo);

  if (!bgUrl && items.length === 0) return null;

  const isBackdropShown = phase === 'expanding' || phase === 'open';
  const isReturningToOrigin = phase === 'closing' && activeIndex === 0 && useOriginMorph;
  const canDrag = phase === 'open' && totalCount > 1 && !isZoomed;

  const cardStyle: React.CSSProperties =
    phase === 'pre-expand'
      ? {
          transform: originTransform ?? (useOriginMorph ? 'translate3d(0, 0, 0) scale3d(0.32, 0.32, 1)' : 'translate3d(0, 0, 0) scale3d(0.92, 0.92, 1)'),
          borderRadius: '20px',
          opacity: useOriginMorph && originTransform ? 1 : 0,
          transition: 'none',
          willChange: 'transform, opacity',
        }
      : phase === 'expanding'
        ? {
            transform: 'translate3d(0, 0, 0) scale3d(1, 1, 1)',
            borderRadius: '20px',
            opacity: 1,
            transition: useOriginMorph
              ? 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)'
              : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease-out',
            willChange: 'transform, opacity',
          }
        : phase === 'closing'
          ? isReturningToOrigin
            ? {
                transform: originTransform ?? 'translate3d(0, 0, 0) scale3d(0.32, 0.32, 1)',
                borderRadius: '20px',
                opacity: 0,
                transition:
                  'transform 230ms cubic-bezier(0.32, 0, 0.67, 0), opacity 210ms ease-out',
                willChange: 'transform, opacity',
              }
            : {
                transform: 'translate3d(0, 0, 0) scale3d(0.94, 0.94, 1)',
                borderRadius: '20px',
                opacity: 0,
                transition:
                  'transform 170ms cubic-bezier(0.32, 0, 0.67, 0), opacity 160ms ease-out',
                willChange: 'transform, opacity',
              }
          : {
              transform: dragOffsetX ? `translate3d(${dragOffsetX}px, 0, 0)` : undefined,
              borderRadius: '20px',
              opacity: 1,
              boxShadow: '0 24px 60px rgba(0,0,0,0.68), inset 0 1px 1px rgba(255,255,255,0.2)',
              transition: dragOffsetX
                ? 'none'
                : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 220ms ease-out',
            };

  const backdropStyle: React.CSSProperties = {
    opacity: isBackdropShown ? 1 : 0,
    transition:
      phase === 'closing'
        ? 'opacity 170ms cubic-bezier(0.32, 0, 0.67, 0)'
        : useOriginMorph
          ? 'opacity 280ms cubic-bezier(0.22, 1, 0.36, 1)'
          : 'opacity 190ms ease-out',
    willChange: phase === 'open' ? undefined : 'opacity',
    contain: 'strict',
  };

  const chromeTopStyle: React.CSSProperties = {
    opacity: controlsVisible ? 1 : 0,
    transform: controlsVisible
      ? 'translate3d(0, 0, 0)'
      : 'translate3d(0, -8px, 0)',
    pointerEvents: controlsVisible ? 'auto' : 'none',
    transition: controlsVisible
      ? 'opacity 200ms cubic-bezier(0.22, 1, 0.36, 1), transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
      : 'opacity 90ms ease-out, transform 100ms ease-out',
  };

  const chromeBottomStyle: React.CSSProperties = {
    opacity: controlsVisible ? 1 : 0,
    transform: controlsVisible
      ? 'translate3d(0, 0, 0)'
      : 'translate3d(0, 10px, 0)',
    pointerEvents: controlsVisible ? 'auto' : 'none',
    transition: controlsVisible
      ? 'opacity 200ms cubic-bezier(0.22, 1, 0.36, 1) 20ms, transform 220ms cubic-bezier(0.22, 1, 0.36, 1) 20ms'
      : 'opacity 90ms ease-out, transform 100ms ease-out',
  };

  const chromeCornerStyle: React.CSSProperties = {
    opacity: controlsVisible ? 1 : 0,
    transform: controlsVisible ? 'scale3d(1, 1, 1)' : 'scale3d(0.86, 0.86, 1)',
    pointerEvents: controlsVisible ? 'auto' : 'none',
    transition: controlsVisible
      ? 'opacity 180ms cubic-bezier(0.22, 1, 0.36, 1) 20ms, transform 200ms cubic-bezier(0.22, 1.2, 0.36, 1) 20ms'
      : 'opacity 80ms ease-out, transform 90ms ease-out',
  };

  const chromeSideStyle: React.CSSProperties = {
    opacity: controlsVisible ? 1 : 0,
    pointerEvents: controlsVisible ? 'auto' : 'none',
    transition: controlsVisible
      ? 'opacity 180ms cubic-bezier(0.22, 1, 0.36, 1) 20ms'
      : 'opacity 80ms ease-out',
  };

  const content = (
    <div
      onClick={() => {
        if (phase === 'pre-expand' || phase === 'closing') return;
        handleRequestClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Просмотр аватарок профиля"
      style={{contain: 'layout style paint'}}
      className="fixed inset-0 z-[9999] flex flex-col justify-between overflow-hidden select-none"
    >
      {/* Blurred ambient backdrop for self avatars; lightweight solid scrim for other users (zero Android frame drops) */}
      <div
        aria-hidden="true"
        style={backdropStyle}
        className={`pointer-events-none absolute inset-0 ${useOriginMorph ? 'bg-[#05070b]' : 'bg-[rgba(4,6,10,0.94)]'}`}
      >
        {useOriginMorph && bgUrl && (
          <img
            src={bgUrl}
            alt=""
            aria-hidden="true"
            decoding="async"
            onLoad={(e) => {
              e.currentTarget.style.display = '';
            }}
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55"
            style={{
              transform: 'translate3d(0, 0, 0) scale3d(1.16, 1.16, 1)',
              filter: 'blur(18px)',
            }}
          />
        )}
        {useOriginMorph && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background: 'rgba(0, 0, 0, 0.58)',
            }}
          />
        )}
      </div>

      {/* Top header: story-style segments + counter/date + delete + close */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={chromeTopStyle}
        className="relative z-10 flex w-full flex-col gap-2.5 px-4 pt-4 pb-2 safe-pt"
      >
        {totalCount > 1 && (
          <div className="mx-auto flex w-full max-w-[460px] items-center gap-1">
            {items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                aria-label={`Фото ${idx + 1} из ${totalCount}`}
                onClick={() => setActiveIndex(idx)}
                className="group flex h-3 flex-1 items-center cursor-pointer"
              >
                <span
                  className={`block h-[2.5px] w-full rounded-full transition-colors duration-200 ${
                    idx <= activeIndex
                      ? 'bg-white shadow-[0_0_6px_rgba(255,255,255,0.45)]'
                      : 'bg-white/30 group-hover:bg-white/50'
                  }`}
                />
              </button>
            ))}
          </div>
        )}

        <div className="mx-auto flex w-full max-w-[520px] items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-[14px] font-semibold text-white">
              {alt}
            </div>
            <div className="flex items-center gap-2 text-[11.5px] text-white/70">
              {totalCount > 1 && (
                <span className="font-mono-num">
                  {activeIndex + 1} / {totalCount}
                </span>
              )}
              {dateLabel && <span>{totalCount > 1 ? `· ${dateLabel}` : dateLabel}</span>}
              {loadingGallery && (
                <span className="inline-flex items-center gap-1 text-white/60">
                  <Loader2 className="h-3 w-3 animate-spin" />
                </span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {canDeleteCurrent && (
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  triggerHaptic('light');
                  setConfirmDeleteOpen(true);
                }}
                title="Удалить фото"
                aria-label="Удалить фото"
                className={`tap-bounce flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/55 text-rose-300 transition-colors hover:bg-rose-500/25 hover:text-rose-200 disabled:opacity-50 cursor-pointer ${useOriginMorph ? 'backdrop-blur-md' : ''}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={handleRequestClose}
              title="Закрыть"
              aria-label="Закрыть"
              className={`tap-bounce flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/55 text-white transition-colors hover:bg-white/15 cursor-pointer ${useOriginMorph ? 'backdrop-blur-md' : ''}`}
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Center area with desktop chevrons & rounded square card */}
      <div className="relative z-10 flex flex-1 items-center justify-center px-4 py-2">
        {totalCount > 1 && activeIndex > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            style={chromeSideStyle}
            aria-label="Предыдущее фото"
            className="tap-bounce hidden sm:flex absolute left-4 md:left-8 h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white backdrop-blur-md transition hover:bg-white/15 cursor-pointer"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        <div
          ref={cardRef}
          onClick={(e) => {
            if (phase !== 'open') {
              e.stopPropagation();
              return;
            }
            handleCardClick(e);
          }}
          onDoubleClick={handleCardDoubleClick}
          onTouchStart={(e) => {
            if (!canDrag || e.touches.length !== 1) return;
            const t = e.touches[0];
            if (t) beginDrag(t.clientX, t.clientY);
          }}
          onTouchMove={(e) => {
            if (!canDrag || e.touches.length !== 1) return;
            const t = e.touches[0];
            if (t) moveDrag(t.clientX, t.clientY);
          }}
          onTouchEnd={() => {
            if (canDrag) endDrag();
          }}
          onTouchCancel={() => {
            if (canDrag) endDrag();
          }}
          onMouseDown={(e) => {
            if (e.button !== 0 || (e.target as HTMLElement | null)?.closest('button')) return;
            if (zoomRef.current.scale > 1.02) {
              mousePanRef.current = {
                active: true,
                startX: e.clientX,
                startY: e.clientY,
                origX: zoomRef.current.x,
                origY: zoomRef.current.y,
              };
              return;
            }
            if (!canDrag) return;
            beginDrag(e.clientX, e.clientY);
          }}
          onMouseMove={(e) => {
            if (mousePanRef.current?.active) {
              const mp = mousePanRef.current;
              const clamped = clampPanForScale(
                mp.origX + (e.clientX - mp.startX),
                mp.origY + (e.clientY - mp.startY),
                zoomRef.current.scale,
                false
              );
              applyMediaTransform(zoomRef.current.scale, clamped.x, clamped.y, false);
              return;
            }
            if (canDrag && dragStartRef.current?.active) moveDrag(e.clientX, e.clientY);
          }}
          onMouseUp={() => {
            mousePanRef.current = null;
            if (canDrag) endDrag();
          }}
          onMouseLeave={() => {
            mousePanRef.current = null;
            if (canDrag && dragStartRef.current?.active) endDrag();
          }}
          style={cardStyle}
          className={`relative aspect-square h-[min(88vw,420px)] w-[min(88vw,420px)] overflow-hidden border border-white/20 bg-black/40 touch-none ${
            isZoomed ? 'cursor-grab active:cursor-grabbing' : ''
          }`}
        >
          {/* GPU-accelerated inner media wrapper for instant smooth pinch-zoom on photo & video avatars */}
          <div
            ref={mediaLayerRef}
            className="h-full w-full origin-center"
            style={{
              transform: 'translate3d(0, 0, 0) scale3d(1, 1, 1)',
              willChange: 'transform',
            }}
          >
            {activeDisplayUrl || activeItem?.videoUrl ? (
              <>
                {activeDisplayUrl && (
                  <img
                    src={activeDisplayUrl}
                    alt={alt}
                    draggable={false}
                    decoding="async"
                    onError={() => {
                      if (activeItem?.url && activeItem.url === activeDisplayUrl) {
                        failedPhotoIdsRef.current.add(activeItem.id);
                        setItems((prev) =>
                          prev.map((entry) =>
                            entry.id === activeItem.id ? {...entry, url: null} : entry
                          )
                        );
                      }
                    }}
                    className="block h-full w-full object-cover"
                  />
                )}
                {activeItem?.isVideo && activeItem.videoUrl && (
                  <video
                    key={activeItem.id}
                    src={activeItem.videoUrl}
                    poster={activeDisplayUrl || undefined}
                    autoPlay
                    loop
                    muted
                    playsInline
                    preload="auto"
                    className="pointer-events-none absolute inset-0 block h-full w-full object-cover"
                  />
                )}
              </>
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-black/40">
                <Loader2 className="h-7 w-7 animate-spin text-white/75" />
              </div>
            )}
          </div>

          {/* Circular translucent dark Download button in top-right corner of the photo */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void handleDownloadCurrent();
            }}
            style={chromeCornerStyle}
            disabled={downloading}
            title="Скачать в галерею"
            aria-label="Скачать в галерею"
            className="tap-bounce absolute right-[12px] top-[12px] z-20 flex h-[42px] w-[42px] items-center justify-center rounded-full border border-white/20 bg-[rgba(8,10,14,0.72)] text-white hover:bg-[rgba(14,18,26,0.86)] disabled:opacity-60 cursor-pointer"
          >
            {downloading ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 3v12" />
                <path d="M7 10l5 5 5-5" />
                <path d="M5 20h14" />
              </svg>
            )}
          </button>
        </div>

        {totalCount > 1 && activeIndex < totalCount - 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            style={chromeSideStyle}
            aria-label="Следующее фото"
            className="tap-bounce hidden sm:flex absolute right-4 md:right-8 h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white backdrop-blur-md transition hover:bg-white/15 cursor-pointer"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Bottom controls bar: Share button */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={chromeBottomStyle}
        className="relative z-10 flex w-full items-center justify-center gap-3 px-4 pb-6 pt-2 safe-pb"
      >
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            setShareOpen(true);
          }}
          className={`tap-bounce inline-flex h-11 items-center gap-2 rounded-full border border-white/20 bg-black/60 px-5 text-[13.5px] font-medium text-white shadow-[0_8px_28px_rgba(0,0,0,0.45)] transition hover:bg-white/15 cursor-pointer ${useOriginMorph ? 'backdrop-blur-xl' : ''}`}
        >
          <Forward className="h-4.5 w-4.5" />
          <span>Поделиться</span>
        </button>
      </div>

      {/* Share / Forward avatar picker modal */}
      {shareOpen && (
        <div
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-backdrop-in"
          onClick={(e) => {
            e.stopPropagation();
            if (!shareBusyId) setShareOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Поделиться фото"
            onClick={(e) => e.stopPropagation()}
            className="glass-card flex max-h-[80dvh] w-full max-w-sm flex-col overflow-hidden rounded-3xl animate-modal-in"
          >
            <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <Forward className="h-4 w-4 shrink-0 text-sky-400" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">
                    Поделиться фото
                  </div>
                  <div className="truncate text-[11px] text-white/55">
                    Выберите чат или «Избранное»
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={Boolean(shareBusyId)}
                onClick={() => setShareOpen(false)}
                aria-label="Закрыть"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="px-3 pt-3 pb-2">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-white/40" />
                <input
                  type="text"
                  value={shareSearch}
                  onChange={(e) => setShareSearch(e.target.value)}
                  placeholder="Поиск чата..."
                  className="h-9 w-full rounded-xl border border-white/10 bg-white/5 pl-9 pr-3 text-xs text-white placeholder:text-white/40 focus:border-sky-400/50 focus:outline-none"
                />
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 tg-scroll">
              <div className="space-y-1">
                {showSavedRow && (
                  <button
                    type="button"
                    disabled={Boolean(shareBusyId)}
                    onClick={() =>
                      void handleSendToDialog(
                        savedDialog?.id ?? myId,
                        'Избранное'
                      )
                    }
                    className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-white/10 disabled:opacity-60 cursor-pointer"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-500/20 text-sky-400">
                      <Bookmark className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-white">
                        Избранное
                      </div>
                      <div className="text-[11px] text-white/45">
                        Сохранить себе
                      </div>
                    </div>
                    {shareBusyId === (savedDialog?.id ?? myId) && (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-400" />
                    )}
                  </button>
                )}

                {filteredShareDialogs.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    disabled={Boolean(shareBusyId)}
                    onClick={() => void handleSendToDialog(d.id, d.title)}
                    className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-white/10 disabled:opacity-60 cursor-pointer"
                  >
                    <Avatar id={d.id} title={d.title} size="sm" cacheOnly />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-white">
                        {d.title}
                      </div>
                      {d.username && (
                        <div className="truncate text-[11px] text-white/45">
                          @{d.username}
                        </div>
                      )}
                    </div>
                    {shareBusyId === d.id && (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-400" />
                    )}
                  </button>
                ))}

                {!showSavedRow && filteredShareDialogs.length === 0 && (
                  <div className="py-8 text-center text-xs text-white/45">
                    Чаты не найдены
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete own avatar confirmation modal */}
      {confirmDeleteOpen && (
        <div
          className="fixed inset-0 z-[10001] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-backdrop-in"
          onClick={(e) => {
            e.stopPropagation();
            if (!deleting) setConfirmDeleteOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Удалить фото профиля"
            onClick={(e) => e.stopPropagation()}
            className="glass-card w-full max-w-xs space-y-4 rounded-3xl p-5 animate-modal-in"
          >
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/15 text-rose-300">
                <Trash2 className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h4 className="text-[15px] font-semibold text-white">
                  Удалить фото?
                </h4>
                <p className="mt-1 text-[12.5px] leading-relaxed text-[#9CA3AF]">
                  Эта фотография будет безвозвратно удалена из вашего профиля Telegram.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDeleteOpen(false)}
                className="dark-glass-btn tap-bounce h-9 rounded-xl px-4 text-[13px] font-medium text-[#E5E7EB] disabled:opacity-50 cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="tap-bounce inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/20 px-4 text-[13px] font-semibold text-rose-200 hover:bg-rose-500/30 disabled:opacity-60 cursor-pointer"
              >
                {deleting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  'Удалить'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return typeof document !== 'undefined'
    ? ReactDOM.createPortal(content, document.body)
    : content;
};
