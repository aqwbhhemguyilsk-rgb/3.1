import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { Api, TelegramClient } from 'teleproto';
import { Check, Loader2, Plus, Send, Star, Trash2, X } from 'lucide-react';
import {
  downloadStickerDocPreview,
  fetchFavedStickers,
  fetchStickerPackByInput,
  formatStickerCount,
  getCachedFavedStickers,
  getCachedStickerPreview,
  installStickerPack,
  subscribeFavedStickersChanged,
  toggleFaveSticker,
  uninstallStickerPack,
  type LoadedStickerPack,
  type StickerPreviewEntry,
} from '../services/stickerPackService';
import {
  extractStickerThumbDataUrl,
  isAnimatedStickerDocument,
} from '../services/stickerAnimationService';
import { setStickerPackFocusMode } from '../services/wsDownloadQueue';
import { AnimatedStickerView } from './AnimatedStickerView';
import { hapticImpactLight, hapticSelection, pushBackHandler } from '../utils/native';
import { useLongPress } from '../utils/useLongPress';
import { useSheetDragToDismiss } from '../utils/useSheetDragToDismiss';

const INITIAL_VISIBLE_COUNT = 60;
const VISIBLE_STEP = 48;
const PRIORITY_PRELOAD_COUNT = 48;
const HIGH_PRIORITY_CONCURRENCY = 6;
const BACKGROUND_CONCURRENCY = 3;
const PREVIEW_FLUSH_INTERVAL_MS = 90;
const PROGRESS_THROTTLE_MS = 120;

function getStickerSetKey(set: Api.TypeInputStickerSet | null): string {
  if (!set) return '';
  if (set instanceof Api.InputStickerSetID) {
    return `id:${set.id.toString()}:${set.accessHash.toString()}`;
  }
  if (set instanceof Api.InputStickerSetShortName) {
    return `short:${set.shortName}`;
  }
  return set.className || 'other';
}

interface StickerPackModalProps {
  isOpen: boolean;
  client: TelegramClient | null;
  stickerset: Api.TypeInputStickerSet | null;
  canWrite: boolean;
  onClose: () => void;
  onSendSticker: (sticker: Api.Document) => Promise<void> | void;
  onPackChanged?: (pack: LoadedStickerPack) => void;
  onNotify?: (msg: string) => void;
}

interface StickerPackGridItemProps {
  client: TelegramClient | null;
  doc: Api.Document;
  preview?: StickerPreviewEntry;
  canWrite: boolean;
  isFaved: boolean;
  faveBusy: boolean;
  isPrioritySlot: boolean;
  onTap: (doc: Api.Document) => void;
  onLongPress: (doc: Api.Document) => void;
  onUnfave: (doc: Api.Document) => void;
  onRequestVisiblePreview: (doc: Api.Document) => void;
}

const StickerPackGridItem: React.FC<StickerPackGridItemProps> = React.memo(
  ({
    client,
    doc,
    preview,
    canWrite,
    isFaved,
    faveBusy,
    isPrioritySlot,
    onTap,
    onLongPress,
    onUnfave,
    onRequestVisiblePreview,
  }) => {
    const longPress = useLongPress(() => onLongPress(doc), {
      delayMs: 340,
      moveThresholdPx: 14,
    });
    const isAnimated = isAnimatedStickerDocument(doc);
    const tileRef = useRef<HTMLDivElement | null>(null);
    const requestedRef = useRef(false);
    const docId = doc.id.toString();

    const embeddedThumb = useMemo(() => extractStickerThumbDataUrl(doc), [doc]);

    useEffect(() => {
      requestedRef.current = false;
    }, [docId]);

    // Prioritize downloading static previews that the user scrolls directly to
    useEffect(() => {
      if (isAnimated || preview || requestedRef.current) return;
      const el = tileRef.current;
      if (!el || typeof IntersectionObserver === 'undefined') {
        requestedRef.current = true;
        onRequestVisiblePreview(doc);
        return;
      }
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            if (!requestedRef.current) {
              requestedRef.current = true;
              onRequestVisiblePreview(doc);
            }
            obs.disconnect();
          }
        },
        { rootMargin: '200px' }
      );
      obs.observe(el);
      return () => obs.disconnect();
    }, [isAnimated, preview, doc, onRequestVisiblePreview]);

    const fallbackSrc = preview?.url ?? embeddedThumb ?? null;

    return (
      <div
        ref={tileRef}
        className="relative aspect-square [content-visibility:auto] [contain-intrinsic-size:76px_76px]"
      >
        <button
          type="button"
          {...longPress.handlers}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            hapticImpactLight();
            onLongPress(doc);
          }}
          onClick={() => {
            if (longPress.consumeLongPress()) return;
            onTap(doc);
          }}
          title={canWrite ? 'Отправить стикер (зажмите для действий)' : 'Зажмите для действий'}
          aria-label={canWrite ? 'Отправить стикер' : 'Стикер'}
          className={`tap-bounce flex h-full w-full select-none items-center justify-center rounded-2xl p-1.5 transition-colors cursor-pointer touch-manipulation ${
            canWrite
              ? 'active:bg-white/[0.12] md:hover:bg-white/[0.08]'
              : 'active:bg-white/[0.06]'
          }`}
        >
          {isAnimated ? (
            <AnimatedStickerView
              document={doc}
              fallbackUrl={fallbackSrc}
              size={64}
              client={client}
              priority={isPrioritySlot ? 'high' : 'normal'}
              quality="preview"
              alt="Стикер"
              className="h-full w-full pointer-events-none select-none"
            />
          ) : preview ? (
            preview.isVideo ? (
              <video
                src={preview.url}
                autoPlay
                loop
                muted
                playsInline
                className="h-full w-full object-contain pointer-events-none select-none"
              />
            ) : (
              <img
                src={preview.url}
                alt="Стикер"
                loading="lazy"
                decoding="async"
                draggable={false}
                className="h-full w-full object-contain pointer-events-none select-none"
              />
            )
          ) : embeddedThumb ? (
            <img
              src={embeddedThumb}
              alt="Стикер"
              decoding="async"
              draggable={false}
              className="h-full w-full object-contain opacity-70 pointer-events-none select-none"
            />
          ) : (
            <div className="h-12 w-12 animate-pulse rounded-xl bg-white/[0.06]" />
          )}
        </button>

        {isFaved && (
          <button
            type="button"
            disabled={faveBusy}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onUnfave(doc);
            }}
            title="Убрать из избранного"
            aria-label="Убрать из избранного"
            className="tap-bounce absolute right-0.5 top-0.5 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-amber-400 ring-1 ring-white/20 backdrop-blur-sm transition hover:bg-black/85 active:scale-90 disabled:opacity-60 cursor-pointer"
          >
            {faveBusy ? (
              <Loader2 className="h-3 w-3 animate-spin text-amber-300" />
            ) : (
              <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
            )}
          </button>
        )}
      </div>
    );
  }
);

StickerPackGridItem.displayName = 'StickerPackGridItem';

export const StickerPackModal: React.FC<StickerPackModalProps> = ({
  isOpen,
  client,
  stickerset,
  canWrite,
  onClose,
  onSendSticker,
  onPackChanged,
  onNotify,
}) => {
  const { sheetRef, backdropRef, dragHandleProps } = useSheetDragToDismiss({
    onClose,
    resetKey: isOpen,
  });
  const [pack, setPack] = useState<LoadedStickerPack | null>(null);
  const [loading, setLoading] = useState(false);
  const [preloading, setPreloading] = useState(false);
  const [preloadDone, setPreloadDone] = useState(0);
  const [preloadTotal, setPreloadTotal] = useState(0);
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_COUNT);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);
  const [previews, setPreviews] = useState<Record<string, StickerPreviewEntry>>({});
  const [favedIds, setFavedIds] = useState<Set<string>>(
    () => new Set(getCachedFavedStickers().map((d) => d.id.toString()))
  );
  const [selectedSticker, setSelectedSticker] = useState<Api.Document | null>(null);
  const [faveBusyId, setFaveBusyId] = useState<string | null>(null);

  const previewsRef = useRef<Record<string, StickerPreviewEntry>>({});
  previewsRef.current = previews;
  const pendingPreviewsRef = useRef<Record<string, StickerPreviewEntry>>({});
  const flushTimerRef = useRef<number | null>(null);
  const progressTimerRef = useRef<number | null>(null);
  const latestProgressRef = useRef(0);
  const selectedStickerRef = useRef<Api.Document | null>(null);
  selectedStickerRef.current = selectedSticker;
  const clientRef = useRef<TelegramClient | null>(client);
  clientRef.current = client;
  const stickersetRef = useRef<Api.TypeInputStickerSet | null>(stickerset);
  stickersetRef.current = stickerset;
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const stickersetKey = getStickerSetKey(stickerset);

  const flushPendingPreviews = useCallback(() => {
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const pending = pendingPreviewsRef.current;
    const keys = Object.keys(pending);
    if (keys.length === 0) return;
    pendingPreviewsRef.current = {};
    setPreviews((prev) => {
      let changed = false;
      let next: Record<string, StickerPreviewEntry> | null = null;
      for (const k of keys) {
        if (!prev[k]) {
          if (!next) next = { ...prev };
          next[k] = pending[k];
          changed = true;
        }
      }
      return changed && next ? next : prev;
    });
  }, []);

  const queuePreview = useCallback(
    (docId: string, entry: StickerPreviewEntry) => {
      if (previewsRef.current[docId] || pendingPreviewsRef.current[docId]) return;
      pendingPreviewsRef.current[docId] = entry;
      if (flushTimerRef.current === null) {
        flushTimerRef.current = window.setTimeout(() => {
          flushTimerRef.current = null;
          flushPendingPreviews();
        }, PREVIEW_FLUSH_INTERVAL_MS);
      }
    },
    [flushPendingPreviews]
  );

  useEffect(() => {
    return () => {
      if (flushTimerRef.current !== null) {
        window.clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      if (progressTimerRef.current !== null) {
        window.clearTimeout(progressTimerRef.current);
        progressTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const sync = (docs: Api.Document[]) => {
      setFavedIds(new Set(docs.map((d) => d.id.toString())));
    };
    sync(getCachedFavedStickers());
    return subscribeFavedStickersChanged(sync);
  }, []);

  useEffect(() => {
    if (!isOpen || !client) return;
    let cancelled = false;
    void fetchFavedStickers(client)
      .then((docs) => {
        if (!cancelled) {
          setFavedIds(new Set(docs.map((d) => d.id.toString())));
        }
      })
      .catch(() => {
        // Ignore transient favorites load error
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, client]);

  useEffect(() => {
    if (!isOpen) {
      setSelectedSticker(null);
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedStickerRef.current) {
          setSelectedSticker(null);
        } else {
          onClose();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);

    const removeBack = pushBackHandler(() => {
      if (selectedStickerRef.current) {
        setSelectedSticker(null);
        return true;
      }
      onClose();
      return true;
    });

    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
      removeBack();
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    const activeClient = clientRef.current;
    const activeSet = stickersetRef.current;
    if (!isOpen || !activeClient || !activeSet || !stickersetKey) {
      setPack(null);
      setError(null);
      setLoading(false);
      setPreloading(false);
      setPreloadDone(0);
      setPreloadTotal(0);
      setVisibleCount(INITIAL_VISIBLE_COUNT);
      setJustInstalled(false);
      setSelectedSticker(null);
      return;
    }

    let cancelled = false;
    let focusReleased = false;
    const releaseFocus = () => {
      if (!focusReleased) {
        focusReleased = true;
        setStickerPackFocusMode(false);
      }
    };

    pendingPreviewsRef.current = {};
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    if (progressTimerRef.current !== null) {
      window.clearTimeout(progressTimerRef.current);
      progressTimerRef.current = null;
    }

    setLoading(true);
    setPreloading(false);
    setPreloadDone(0);
    setPreloadTotal(0);
    latestProgressRef.current = 0;
    setVisibleCount(INITIAL_VISIBLE_COUNT);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
    setError(null);
    setPack(null);
    setJustInstalled(false);
    setSelectedSticker(null);

    const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T | null> =>
      new Promise((resolve) => {
        const timer = window.setTimeout(() => resolve(null), ms);
        promise
          .then((val) => {
            window.clearTimeout(timer);
            resolve(val);
          })
          .catch(() => {
            window.clearTimeout(timer);
            resolve(null);
          });
      });

    const scheduleProgress = (done: number, immediate = false) => {
      latestProgressRef.current = done;
      if (immediate) {
        if (progressTimerRef.current !== null) {
          window.clearTimeout(progressTimerRef.current);
          progressTimerRef.current = null;
        }
        if (!cancelled) setPreloadDone(done);
        return;
      }
      if (progressTimerRef.current === null) {
        progressTimerRef.current = window.setTimeout(() => {
          progressTimerRef.current = null;
          if (!cancelled) setPreloadDone(latestProgressRef.current);
        }, PROGRESS_THROTTLE_MS);
      }
    };

    const runWorkerPool = async (
      docs: Api.Document[],
      concurrency: number,
      priority: 'high' | 'normal',
      retries: number,
      onItemSettled: () => void
    ): Promise<void> => {
      if (docs.length === 0) return;
      let cursor = 0;
      const workerCount = Math.min(concurrency, docs.length);
      const workers = Array.from({ length: workerCount }, async () => {
        while (!cancelled) {
          const idx = cursor;
          cursor += 1;
          if (idx >= docs.length) break;
          const doc = docs[idx];
          const docId = doc.id.toString();
          try {
            const ramHit = getCachedStickerPreview(docId);
            if (ramHit) {
              queuePreview(docId, ramHit);
            } else {
              for (let attempt = 0; attempt <= retries; attempt += 1) {
                if (cancelled) return;
                const entry = await withTimeout(
                  downloadStickerDocPreview(activeClient, doc, priority, false),
                  12_000
                );
                if (entry) {
                  if (!cancelled) queuePreview(docId, entry);
                  break;
                }
                if (attempt < retries && !cancelled) {
                  await new Promise<void>((r) => window.setTimeout(r, 200));
                }
              }
            }
          } finally {
            if (!cancelled) onItemSettled();
          }
        }
      });
      await Promise.all(workers);
    };

    const loadPack = async () => {
      try {
        const loaded = await fetchStickerPackByInput(activeClient, activeSet);
        if (cancelled) return;
        if (!loaded) {
          setError('Не удалось загрузить набор стикеров');
          setLoading(false);
          return;
        }

        const docs = loaded.stickers;

        // Hydrate any RAM-cached previews synchronously in one state update for 0ms display
        const initialHits: Record<string, StickerPreviewEntry> = {};
        const pendingDocs: Api.Document[] = [];
        let cachedCount = 0;
        for (const doc of docs) {
          const docId = doc.id.toString();
          const hit = getCachedStickerPreview(docId);
          if (hit) {
            initialHits[docId] = hit;
            cachedCount += 1;
          } else {
            pendingDocs.push(doc);
          }
        }
        if (Object.keys(initialHits).length > 0) {
          setPreviews((prev) => ({ ...prev, ...initialHits }));
        }

        // Reveal pack grid immediately — never trap the user on a full-screen black overlay
        setPack(loaded);
        setLoading(false);
        setPreloadTotal(docs.length);
        setPreloadDone(cachedCount);
        latestProgressRef.current = cachedCount;

        if (pendingDocs.length === 0) {
          setPreloading(false);
          return;
        }

        setPreloading(true);
        let completed = cachedCount;
        const onSettled = () => {
          completed += 1;
          scheduleProgress(Math.min(docs.length, completed));
        };

        // Phase 1: First visible window streams at high priority (up to 6 WS slots)
        const priorityDocs = pendingDocs.slice(0, PRIORITY_PRELOAD_COUNT);
        const remainingDocs = pendingDocs.slice(PRIORITY_PRELOAD_COUNT);

        setStickerPackFocusMode(true);
        try {
          await runWorkerPool(
            priorityDocs,
            HIGH_PRIORITY_CONCURRENCY,
            'high',
            1,
            onSettled
          );
          if (!cancelled) flushPendingPreviews();
        } finally {
          releaseFocus();
        }

        // Phase 2: Stream the rest of a huge pack continuously without stalling chat/UI
        if (!cancelled && remainingDocs.length > 0) {
          await runWorkerPool(
            remainingDocs,
            BACKGROUND_CONCURRENCY,
            'normal',
            0,
            onSettled
          );
          if (!cancelled) flushPendingPreviews();
        }

        if (!cancelled) {
          scheduleProgress(docs.length, true);
        }
      } catch {
        if (!cancelled) {
          setError('Не удалось загрузить набор стикеров');
          setLoading(false);
        }
      } finally {
        releaseFocus();
        if (!cancelled) {
          flushPendingPreviews();
          setPreloading(false);
        }
      }
    };

    void loadPack();

    return () => {
      cancelled = true;
      releaseFocus();
    };
  }, [isOpen, stickersetKey, flushPendingPreviews, queuePreview]);

  // Progressive window expansion as the user scrolls near the bottom of huge packs
  useEffect(() => {
    if (!pack || visibleCount >= pack.stickers.length) return;
    const sentinel = loadMoreSentinelRef.current;
    const root = scrollContainerRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') {
      setVisibleCount(pack.stickers.length);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) => Math.min(pack.stickers.length, prev + VISIBLE_STEP));
        }
      },
      { root, rootMargin: '420px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [pack, visibleCount]);

  // On-demand high-priority load when the user scrolls deep into a huge pack
  const handleRequestVisiblePreview = useCallback(
    (doc: Api.Document) => {
      const activeClient = clientRef.current;
      if (!activeClient) return;
      const docId = doc.id.toString();
      if (previewsRef.current[docId] || pendingPreviewsRef.current[docId]) return;
      const ramHit = getCachedStickerPreview(docId);
      if (ramHit) {
        queuePreview(docId, ramHit);
        return;
      }
      void downloadStickerDocPreview(activeClient, doc, 'high', false).then((entry) => {
        if (entry) queuePreview(docId, entry);
      });
    },
    [queuePreview]
  );

  // If the user long-presses a static sticker whose preview hasn't finished yet, fetch it immediately
  useEffect(() => {
    if (!selectedSticker || !client || isAnimatedStickerDocument(selectedSticker)) return;
    const docId = selectedSticker.id.toString();
    if (previewsRef.current[docId]) return;
    let cancelled = false;
    void downloadStickerDocPreview(client, selectedSticker, 'high', true).then((entry) => {
      if (entry && !cancelled) {
        setPreviews((prev) => (prev[docId] ? prev : { ...prev, [docId]: entry }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedSticker, client]);

  const handleStickerTap = useCallback(
    async (doc: Api.Document) => {
      if (!canWrite) {
        hapticImpactLight();
        onNotify?.('В этом чате нельзя отправлять стикеры');
        return;
      }
      hapticSelection();
      setSelectedSticker(null);
      onClose();
      await onSendSticker(doc);
    },
    [canWrite, onClose, onNotify, onSendSticker]
  );

  const handleStickerLongPress = useCallback((doc: Api.Document) => {
    setSelectedSticker(doc);
  }, []);

  const handleToggleFave = useCallback(
    async (doc: Api.Document, unfave: boolean, closeOverlay = false) => {
      if (!client) return;
      const docId = doc.id.toString();
      if (faveBusyId === docId) return;
      hapticSelection();
      setFaveBusyId(docId);
      try {
        await toggleFaveSticker(client, doc, unfave);
        onNotify?.(
          unfave ? 'Стикер убран из избранного' : 'Стикер добавлен в избранное'
        );
        if (closeOverlay) {
          setSelectedSticker(null);
        }
      } catch {
        onNotify?.(
          unfave
            ? 'Не удалось убрать стикер из избранного'
            : 'Не удалось добавить стикер в избранное'
        );
      } finally {
        setFaveBusyId((cur) => (cur === docId ? null : cur));
      }
    },
    [client, faveBusyId, onNotify]
  );

  const handleUnfaveItem = useCallback(
    (doc: Api.Document) => {
      void handleToggleFave(doc, true, false);
    },
    [handleToggleFave]
  );

  const handleToggleInstall = async () => {
    if (!client || !pack || actionBusy) return;
    hapticSelection();
    setActionBusy(true);
    try {
      if (pack.installed) {
        await uninstallStickerPack(client, pack.inputStickerSet);
        const updated: LoadedStickerPack = { ...pack, installed: false };
        setPack(updated);
        setJustInstalled(false);
        onPackChanged?.(updated);
        onNotify?.('Стикерпак удалён из вашей коллекции');
      } else {
        await installStickerPack(client, pack.inputStickerSet);
        const updated: LoadedStickerPack = { ...pack, installed: true };
        setPack(updated);
        setJustInstalled(true);
        onPackChanged?.(updated);
        onNotify?.('Добавлено в ваши стикеры');
      }
    } catch {
      onNotify?.(
        pack.installed ? 'Не удалось удалить стикерпак' : 'Не удалось добавить стикерпак'
      );
    } finally {
      setActionBusy(false);
    }
  };

  if (!isOpen || !stickerset) return null;

  const selectedId = selectedSticker?.id.toString() ?? null;
  const selectedPreview = selectedId ? previews[selectedId] : undefined;
  const selectedIsFaved = selectedId ? favedIds.has(selectedId) : false;
  const selectedFaveBusy = selectedId ? faveBusyId === selectedId : false;

  const progressPercent =
    preloadTotal > 0 ? Math.min(100, Math.round((preloadDone / preloadTotal) * 100)) : 0;
  const visibleStickers = pack ? pack.stickers.slice(0, visibleCount) : [];
  const hasMoreStickers = pack ? visibleCount < pack.stickers.length : false;

  return ReactDOM.createPortal(
    <>
      <div
        ref={backdropRef}
        className="fixed inset-0 z-[9999] flex items-end justify-center bg-black/70 backdrop-blur-sm animate-backdrop-in sm:items-center sm:p-4"
        onClick={onClose}
      >
        <div
          ref={sheetRef}
          role="dialog"
          aria-modal="true"
          aria-label={pack ? pack.title : 'Набор стикеров'}
          className="glass-card animate-modal-in flex max-h-[84vh] w-full flex-col overflow-hidden rounded-t-3xl border border-white/[0.12] bg-[#0b1322]/95 shadow-[0_24px_80px_rgba(0,0,0,0.65)] sm:max-h-[78vh] sm:max-w-md sm:rounded-3xl"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Drag handle on mobile */}
          <div
            {...dragHandleProps}
            role="button"
            tabIndex={-1}
            aria-label="Потяните вниз, чтобы закрыть"
            className="group flex shrink-0 justify-center pt-2.5 pb-1.5 touch-none select-none cursor-grab active:cursor-grabbing sm:hidden"
          >
            <span className="h-[4px] w-10 rounded-full bg-white/30 transition-all duration-150 group-active:scale-x-110 group-active:bg-white/60" />
          </div>

          {/* Header */}
          <div className="relative flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3">
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-[16px] font-semibold text-[#F3F4F6]">
                {pack ? pack.title : 'Стикеры'}
              </h3>
              <p className="mt-0.5 truncate text-[12px] text-[#9CA3AF]">
                {pack
                  ? `${formatStickerCount(pack.count)}${
                      preloading && preloadTotal > 0
                        ? ` · ${preloadDone} / ${preloadTotal}`
                        : ''
                    } · зажмите для действий`
                  : loading
                  ? 'Загрузка набора…'
                  : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть набор стикеров"
              className="dark-glass-btn tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#D1D5DB] active:bg-white/[0.14] md:hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
            {preloading && preloadTotal > 0 && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-white/[0.06]">
                <div
                  className="h-full bg-[#38BDF8] transition-[width] duration-150 ease-out"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            )}
          </div>

          {/* Stickers grid */}
          <div
            ref={scrollContainerRef}
            className="flex-1 overflow-y-auto px-3 py-3 tg-scroll"
          >
            {loading ? (
              <div className="flex min-h-[240px] flex-col items-center justify-center gap-2.5 text-[#9CA3AF]">
                <Loader2 className="h-6 w-6 animate-spin text-[#38BDF8]" />
                <span className="text-xs">Загрузка стикеров…</span>
              </div>
            ) : error || !pack ? (
              <div className="flex min-h-[200px] items-center justify-center px-4 text-center text-sm text-[#9CA3AF]">
                {error || 'Набор стикеров недоступен'}
              </div>
            ) : pack.stickers.length === 0 ? (
              <div className="flex min-h-[200px] items-center justify-center text-sm text-[#9CA3AF]">
                В этом наборе нет стикеров
              </div>
            ) : (
              <>
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                  {visibleStickers.map((doc, idx) => {
                    const docId = doc.id.toString();
                    return (
                      <StickerPackGridItem
                        key={docId}
                        client={client}
                        doc={doc}
                        preview={previews[docId]}
                        canWrite={canWrite}
                        isFaved={favedIds.has(docId)}
                        faveBusy={faveBusyId === docId}
                        isPrioritySlot={idx < 20}
                        onTap={handleStickerTap}
                        onLongPress={handleStickerLongPress}
                        onUnfave={handleUnfaveItem}
                        onRequestVisiblePreview={handleRequestVisiblePreview}
                      />
                    );
                  })}
                </div>
                {hasMoreStickers && (
                  <div
                    ref={loadMoreSentinelRef}
                    className="flex h-12 w-full items-center justify-center"
                    aria-hidden="true"
                  >
                    <Loader2 className="h-4 w-4 animate-spin text-[#38BDF8]/70" />
                  </div>
                )}
              </>
            )}
          </div>

          {/* Bottom install / uninstall action */}
          {pack && !loading && (
            <div className="shrink-0 border-t border-white/[0.08] px-4 py-3 safe-pb">
              {pack.installed ? (
                <div className="flex flex-col gap-2">
                  {justInstalled && (
                    <div className="flex items-center justify-center gap-1.5 text-[12px] font-medium text-emerald-300">
                      <Check className="h-3.5 w-3.5" />
                      <span>Добавлено</span>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleToggleInstall()}
                    className="dark-glass-btn tap-bounce flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border-red-500/35 bg-red-500/12 px-4 text-[14px] font-semibold text-red-300 active:bg-red-500/20 disabled:opacity-60 cursor-pointer"
                  >
                    {actionBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin text-red-300" />
                    ) : (
                      <>
                        <Trash2 className="h-[17px] w-[17px] shrink-0 text-red-400" />
                        <span>Удалить {formatStickerCount(pack.count)}</span>
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleToggleInstall()}
                  className="glass-btn-accent tap-bounce flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-[14px] font-semibold text-white disabled:opacity-60 cursor-pointer"
                >
                  {actionBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      <Plus className="h-[18px] w-[18px] shrink-0" />
                      <span>Добавить стикеры ({pack.count})</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Long-press sticker action sheet */}
      {selectedSticker && (
        <div
          className="fixed inset-0 z-[10010] flex flex-col items-center justify-center bg-black/75 p-6 backdrop-blur-md animate-backdrop-in"
          onClick={() => setSelectedSticker(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            setSelectedSticker(null);
          }}
        >
          <div
            role="menu"
            data-no-flow=""
            aria-label="Действия со стикером"
            className="flex w-full max-w-[260px] flex-col items-center gap-4 animate-modal-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-44 w-44 items-center justify-center">
              {isAnimatedStickerDocument(selectedSticker) ? (
                <AnimatedStickerView
                  document={selectedSticker}
                  fallbackUrl={selectedPreview?.url ?? null}
                  size={168}
                  client={client}
                  priority="normal"
                  quality="full"
                  alt="Стикер"
                  className="h-full w-full drop-shadow-[0_12px_28px_rgba(0,0,0,0.65)]"
                />
              ) : selectedPreview ? (
                selectedPreview.isVideo ? (
                  <video
                    src={selectedPreview.url}
                    autoPlay
                    loop
                    muted
                    playsInline
                    className="h-full w-full object-contain drop-shadow-[0_12px_28px_rgba(0,0,0,0.65)]"
                  />
                ) : (
                  <img
                    src={selectedPreview.url}
                    alt="Стикер"
                    draggable={false}
                    className="h-full w-full object-contain drop-shadow-[0_12px_28px_rgba(0,0,0,0.65)]"
                  />
                )
              ) : (
                <Loader2 className="h-8 w-8 animate-spin text-[#38BDF8]" />
              )}
            </div>

            <div className="glass-card w-full overflow-hidden rounded-2xl border border-white/[0.14] bg-[#101828]/95 shadow-[0_20px_60px_rgba(0,0,0,0.6)]">
              <button
                type="button"
                role="menuitem"
                onClick={() => void handleStickerTap(selectedSticker)}
                className={`tap-bounce flex w-full items-center gap-3 px-4 py-3.5 text-left text-[15px] font-medium transition-colors cursor-pointer ${
                  canWrite
                    ? 'text-white hover:bg-white/[0.08] active:bg-white/[0.14]'
                    : 'text-[#9CA3AF] hover:bg-white/[0.04]'
                }`}
              >
                <Send className={`h-[18px] w-[18px] shrink-0 ${canWrite ? 'text-[#38BDF8]' : 'text-[#6B7280]'}`} />
                <span>Отправить</span>
              </button>

              <div className="h-px w-full bg-white/[0.08]" />

              <button
                type="button"
                role="menuitem"
                disabled={selectedFaveBusy}
                onClick={() =>
                  void handleToggleFave(selectedSticker, selectedIsFaved, true)
                }
                className="tap-bounce flex w-full items-center gap-3 px-4 py-3.5 text-left text-[15px] font-medium text-white transition-colors hover:bg-white/[0.08] active:bg-white/[0.14] disabled:opacity-60 cursor-pointer"
              >
                {selectedFaveBusy ? (
                  <Loader2 className="h-[18px] w-[18px] shrink-0 animate-spin text-amber-400" />
                ) : (
                  <Star
                    className={`h-[18px] w-[18px] shrink-0 ${
                      selectedIsFaved
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-amber-300'
                    }`}
                  />
                )}
                <span>
                  {selectedIsFaved ? 'Убрать из избранного' : 'В избранное'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>,
    document.body
  );
};
