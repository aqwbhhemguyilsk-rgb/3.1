import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Forward,
  Images,
  LayoutGrid,
  Loader2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {ChatMessage} from '../types/telegram';
import {telegramService} from '../services/telegramClient';
import {getCachedMessageMediaDataUrl} from '../services/storage';
import {hapticSelection, pushBackHandler, triggerHaptic} from '../utils/native';
import {formatDateTimeWithPref, useShowTimeSeconds} from '../utils/timeFormat';
import {downloadMultiplePhotos, getAlbumPhotosForMessage} from '../utils/mediaAlbum';
import {ZoomableImage} from './ZoomableImage';

interface MediaViewerProps {
  message: ChatMessage;
  photoUrl: string;
  items?: ChatMessage[];
  onClose: () => void;
  onForward?: (msg: ChatMessage) => void;
  onNotify?: (msg: string) => void;
  onNeedLoadMoreOlder?: () => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 5;
const ZOOM_STEP = 0.5;

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(z * 100) / 100));
}

function getPhotoKey(msg: ChatMessage): string {
  return `${msg.chatId}:${msg.id}`;
}

function getCachedPhotoSync(msg: ChatMessage): string | null {
  return (
    msg.cachedMediaUrl ||
    telegramService.getCachedMessageMediaUrl(msg) ||
    getCachedMessageMediaDataUrl(msg.chatId, msg.id) ||
    msg.localPreviewUrl ||
    null
  );
}

export const MediaViewer: React.FC<MediaViewerProps> = ({
  message,
  photoUrl,
  items,
  onClose,
  onForward,
  onNotify,
  onNeedLoadMoreOlder,
}) => {
  const showSeconds = useShowTimeSeconds();
  const gallery = useMemo<ChatMessage[]>(() => {
    if (!items || items.length === 0) return [message];
    const hasInitial = items.some((m) => m.id === message.id && m.chatId === message.chatId);
    return hasInitial ? items : [...items, message];
  }, [items, message]);

  const initialKey = getPhotoKey(message);
  const [activeKey, setActiveKey] = useState<string>(initialKey);
  const [urlMap, setUrlMap] = useState<Record<string, string>>(() => ({
    [initialKey]: photoUrl,
  }));
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [failedKeys, setFailedKeys] = useState<Set<string>>(() => new Set());
  const [zoom, setZoom] = useState(1);
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<{done: number; total: number} | null>(
    null
  );
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSelectedKeys, setPickerSelectedKeys] = useState<Set<string>>(() => new Set());
  const inFlightKeysRef = useRef<Set<string>>(new Set());
  const downloadMenuRef = useRef<HTMLDivElement | null>(null);

  const activeIndex = useMemo(() => {
    const idx = gallery.findIndex((m) => getPhotoKey(m) === activeKey);
    if (idx >= 0) return idx;
    const initIdx = gallery.findIndex((m) => m.id === message.id && m.chatId === message.chatId);
    return initIdx >= 0 ? initIdx : Math.max(0, gallery.length - 1);
  }, [gallery, activeKey, message.id, message.chatId]);

  const activeMessage = gallery[activeIndex] ?? message;
  const currentKey = getPhotoKey(activeMessage);
  const activeUrl = urlMap[currentKey] || getCachedPhotoSync(activeMessage) || null;
  const isCurrentLoading = !activeUrl && loadingKey === currentKey;
  const isCurrentFailed = !activeUrl && failedKeys.has(currentKey);

  const albumPhotos = useMemo(
    () => getAlbumPhotosForMessage(activeMessage, gallery),
    [activeMessage, gallery]
  );
  const hasMultiplePhotos = gallery.length > 1;
  const hasAlbum = albumPhotos.length > 1;
  const pickerPool = hasAlbum ? albumPhotos : gallery;

  // Natural touch swipe: Swipe LEFT reveals RIGHT (next/newer, index + 1); Swipe RIGHT reveals LEFT (previous/older, index - 1)
  const canGoOlder = activeIndex > 0;
  const canGoNewer = activeIndex < gallery.length - 1;

  const loadPhotoForMessage = useCallback(async (target: ChatMessage, isActive: boolean) => {
    const key = getPhotoKey(target);
    const syncUrl = getCachedPhotoSync(target);
    if (syncUrl) {
      setUrlMap((prev) => (prev[key] === syncUrl ? prev : {...prev, [key]: syncUrl}));
      return;
    }
    if (inFlightKeysRef.current.has(key)) return;
    inFlightKeysRef.current.add(key);
    if (isActive) {
      setLoadingKey(key);
    }
    try {
      const res = await telegramService.getMessageMediaUrl(target);
      if (res?.url) {
        setUrlMap((prev) => (prev[key] === res.url ? prev : {...prev, [key]: res.url}));
        setFailedKeys((prev) => {
          if (!prev.has(key)) return prev;
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      } else if (isActive) {
        setFailedKeys((prev) => {
          const next = new Set(prev);
          next.add(key);
          return next;
        });
      }
    } catch {
      if (isActive) {
        setFailedKeys((prev) => {
          const next = new Set(prev);
          next.add(key);
          return next;
        });
      }
    } finally {
      inFlightKeysRef.current.delete(key);
      if (isActive) {
        setLoadingKey((curr) => (curr === key ? null : curr));
      }
    }
  }, []);

  // Load current photo + silently preload adjacent older/newer photos
  useEffect(() => {
    void loadPhotoForMessage(activeMessage, true);
    if (activeIndex > 0) {
      void loadPhotoForMessage(gallery[activeIndex - 1], false);
    }
    if (activeIndex < gallery.length - 1) {
      void loadPhotoForMessage(gallery[activeIndex + 1], false);
    }
    if (activeIndex <= 1 && onNeedLoadMoreOlder) {
      onNeedLoadMoreOlder();
    }
  }, [activeMessage, activeIndex, gallery, loadPhotoForMessage, onNeedLoadMoreOlder]);

  // Preload thumbnails for the photo picker when it opens
  useEffect(() => {
    if (!pickerOpen) return;
    for (const msg of pickerPool.slice(0, 24)) {
      void loadPhotoForMessage(msg, false);
    }
  }, [pickerOpen, pickerPool, loadPhotoForMessage]);

  // Close download dropdown on outside click
  useEffect(() => {
    if (!downloadMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(e.target as Node)) {
        setDownloadMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [downloadMenuOpen]);

  const goOlder = useCallback(() => {
    if (activeIndex <= 0) return;
    const prevMsg = gallery[activeIndex - 1];
    if (!prevMsg) return;
    triggerHaptic('selection');
    setDownloadMenuOpen(false);
    setZoom(1);
    setActiveKey(getPhotoKey(prevMsg));
  }, [activeIndex, gallery]);

  const goNewer = useCallback(() => {
    if (activeIndex >= gallery.length - 1) return;
    const nextMsg = gallery[activeIndex + 1];
    if (!nextMsg) return;
    triggerHaptic('selection');
    setDownloadMenuOpen(false);
    setZoom(1);
    setActiveKey(getPhotoKey(nextMsg));
  }, [activeIndex, gallery]);

  const resetView = () => {
    setZoom(1);
  };

  const handleZoomIn = () => {
    setZoom((prev) => clampZoom(prev + ZOOM_STEP));
  };

  const handleZoomOut = () => {
    setZoom((prev) => clampZoom(prev - ZOOM_STEP));
  };

  const handleDownloadSingle = async () => {
    if (downloading || !activeMessage.rawMessage) return;
    setDownloadMenuOpen(false);
    setDownloading(true);
    setDownloadProgress({done: 0, total: 1});
    try {
      const res = await telegramService.downloadOriginalPhoto(activeMessage);
      onNotify?.(res.message);
    } finally {
      setDownloading(false);
      setDownloadProgress(null);
    }
  };

  const handleDownloadBatch = async (targets: ChatMessage[]) => {
    if (downloading || targets.length === 0) return;
    setDownloadMenuOpen(false);
    setDownloading(true);
    setDownloadProgress({done: 0, total: targets.length});
    try {
      const res = await downloadMultiplePhotos(targets, (done, total) => {
        setDownloadProgress({done, total});
      });
      onNotify?.(res.summary);
      setPickerOpen(false);
    } finally {
      setDownloading(false);
      setDownloadProgress(null);
    }
  };

  const handleDownloadButtonClick = () => {
    if (downloading || !activeMessage.rawMessage) return;
    if (hasMultiplePhotos || hasAlbum) {
      hapticSelection();
      setDownloadMenuOpen((v) => !v);
      return;
    }
    void handleDownloadSingle();
  };

  const handleOpenPicker = () => {
    hapticSelection();
    setDownloadMenuOpen(false);
    setPickerSelectedKeys(new Set([getPhotoKey(activeMessage)]));
    setPickerOpen(true);
  };

  const handleTogglePickerItem = (msg: ChatMessage) => {
    hapticSelection();
    const key = getPhotoKey(msg);
    setPickerSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleForward = () => {
    if (!onForward) return;
    onClose();
    onForward(activeMessage);
  };

  useEffect(() => {
    const handleBack = (): boolean => {
      if (pickerOpen) {
        setPickerOpen(false);
        return true;
      }
      if (downloadMenuOpen) {
        setDownloadMenuOpen(false);
        return true;
      }
      onClose();
      return true;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        handleBack();
      } else if (pickerOpen) {
        return;
      } else if (e.key === 'ArrowLeft') {
        if (canGoOlder) {
          e.preventDefault();
          goOlder();
        }
      } else if (e.key === 'ArrowRight') {
        if (canGoNewer) {
          e.preventDefault();
          goNewer();
        }
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoom((prev) => clampZoom(prev + ZOOM_STEP));
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        setZoom((prev) => clampZoom(prev - ZOOM_STEP));
      } else if (e.key === '0') {
        e.preventDefault();
        setZoom(1);
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    const removeBack = pushBackHandler(handleBack);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      removeBack();
    };
  }, [onClose, pickerOpen, downloadMenuOpen, canGoOlder, canGoNewer, goOlder, goNewer]);

  const label = activeMessage.media?.fileName || `photo_${activeMessage.id}.jpg`;
  const formattedDate = formatDateTimeWithPref(
    activeMessage.date,
    {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    },
    showSeconds,
    'ru-RU'
  );

  const selectedPickerMessages = pickerPool.filter((m) => pickerSelectedKeys.has(getPhotoKey(m)));
  const allPickerSelected =
    pickerPool.length > 0 && pickerPool.every((m) => pickerSelectedKeys.has(getPhotoKey(m)));

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Просмотр фотографии"
      className="fixed inset-0 z-[100] flex flex-col bg-black/88 backdrop-blur-md animate-backdrop-in"
      onClick={onClose}
    >
      {/* Dedicated top header bar — controls never overlap the photo */}
      <div
        className="relative z-30 flex shrink-0 items-center justify-between gap-3 px-3 sm:px-5 py-3 safe-pt safe-pl safe-pr"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-[#F3F4F6] hidden sm:block">
            {label}
          </div>
          <div className="flex items-center gap-2 text-[11px] text-[#9CA3AF]">
            {gallery.length > 1 && (
              <span className="font-mono-num rounded-full border border-white/15 bg-white/[0.08] px-2 py-0.5 text-[11px] font-medium text-white/90">
                {activeIndex + 1} / {gallery.length}
              </span>
            )}
            {hasAlbum && (
              <span className="rounded-full border border-sky-400/25 bg-sky-500/15 px-2 py-0.5 text-[10.5px] font-medium text-sky-200">
                Альбом · {albumPhotos.length}
              </span>
            )}
            <span className="hidden sm:inline">{formattedDate}</span>
          </div>
        </div>

        {/* Unified Liquid Glass action bar (top-right) */}
        <div
          data-no-flow=""
          className="glass-popover animate-modal-in ml-auto flex items-center gap-1 rounded-2xl p-1"
        >
          <div className="flex items-center gap-0.5 pr-1 border-r border-white/[0.12]">
            <button
              type="button"
              onClick={handleZoomOut}
              disabled={zoom <= MIN_ZOOM}
              title="Уменьшить (-)"
              aria-label="Уменьшить"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[#E5E7EB] transition-colors active:bg-white/[0.14] md:hover:bg-white/[0.1] md:hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <ZoomOut className="h-[18px] w-[18px]" />
            </button>

            <button
              type="button"
              onClick={resetView}
              title="Сбросить масштаб (0)"
              aria-label="Сбросить масштаб"
              className="flex h-10 min-w-[46px] items-center justify-center rounded-xl px-1.5 font-mono-num text-xs font-medium text-[#F3F4F6] transition-colors active:bg-white/[0.14] md:hover:bg-white/[0.1] cursor-pointer"
            >
              {Math.round(zoom * 100)}%
            </button>

            <button
              type="button"
              onClick={handleZoomIn}
              disabled={zoom >= MAX_ZOOM}
              title="Увеличить (+)"
              aria-label="Увеличить"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[#E5E7EB] transition-colors active:bg-white/[0.14] md:hover:bg-white/[0.1] md:hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <ZoomIn className="h-[18px] w-[18px]" />
            </button>
          </div>

          <div ref={downloadMenuRef} className="relative">
            <button
              type="button"
              onClick={handleDownloadButtonClick}
              disabled={downloading || !activeMessage.rawMessage}
              title={hasMultiplePhotos || hasAlbum ? 'Скачать фото' : 'Скачать в оригинале'}
              aria-label="Скачать фото"
              aria-expanded={downloadMenuOpen}
              className="flex h-10 items-center justify-center gap-1 rounded-xl px-2.5 text-[#E5E7EB] transition-colors active:bg-white/[0.14] md:hover:bg-white/[0.1] md:hover:text-white disabled:opacity-40 cursor-pointer"
            >
              {downloading ? (
                <>
                  <Loader2 className="h-[18px] w-[18px] animate-spin text-[#38BDF8]" />
                  {downloadProgress && downloadProgress.total > 1 && (
                    <span className="font-mono-num text-[11px] font-medium text-sky-200">
                      {downloadProgress.done}/{downloadProgress.total}
                    </span>
                  )}
                </>
              ) : (
                <Download className="h-[18px] w-[18px]" />
              )}
            </button>

            {downloadMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-[calc(100%+8px)] z-50 w-64 overflow-hidden rounded-[22px] border border-white/[0.22] bg-[#171a21]/90 p-1.5 backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.32),0_20px_50px_rgba(0,0,0,0.65)] animate-modal-in"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleDownloadSingle()}
                  className="flex w-full items-center gap-2.5 rounded-[14px] px-3 py-2.5 text-left text-[13px] font-medium text-white transition hover:bg-white/[0.10] active:bg-white/[0.14] cursor-pointer"
                >
                  <Download className="h-4 w-4 shrink-0 text-sky-300" />
                  <span className="truncate">Скачать это фото</span>
                </button>

                {hasAlbum && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleDownloadBatch(albumPhotos)}
                    className="flex w-full items-center gap-2.5 rounded-[14px] px-3 py-2.5 text-left text-[13px] font-medium text-white transition hover:bg-white/[0.10] active:bg-white/[0.14] cursor-pointer"
                  >
                    <Images className="h-4 w-4 shrink-0 text-emerald-300" />
                    <span className="truncate">Скачать все из альбома ({albumPhotos.length})</span>
                  </button>
                )}

                {!hasAlbum && hasMultiplePhotos && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleDownloadBatch(gallery)}
                    className="flex w-full items-center gap-2.5 rounded-[14px] px-3 py-2.5 text-left text-[13px] font-medium text-white transition hover:bg-white/[0.10] active:bg-white/[0.14] cursor-pointer"
                  >
                    <Images className="h-4 w-4 shrink-0 text-emerald-300" />
                    <span className="truncate">Скачать все фото ({gallery.length})</span>
                  </button>
                )}

                <div className="my-1 h-px bg-white/[0.10]" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={handleOpenPicker}
                  className="flex w-full items-center gap-2.5 rounded-[14px] px-3 py-2.5 text-left text-[13px] font-medium text-white/90 transition hover:bg-white/[0.10] active:bg-white/[0.14] cursor-pointer"
                >
                  <LayoutGrid className="h-4 w-4 shrink-0 text-amber-300" />
                  <span className="truncate">
                    {hasAlbum ? 'Выбрать из альбома…' : 'Выбрать фотографии…'}
                  </span>
                </button>
              </div>
            )}
          </div>

          {onForward && (
            <button
              type="button"
              onClick={handleForward}
              title="Переслать"
              aria-label="Переслать фото"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[#E5E7EB] transition-colors active:bg-white/[0.14] md:hover:bg-white/[0.1] md:hover:text-[#7DD3FC] cursor-pointer"
            >
              <Forward className="h-[18px] w-[18px]" />
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            title="Закрыть (Esc)"
            aria-label="Закрыть"
            className="tap-bounce flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl text-[#E5E7EB] transition-colors active:bg-white/[0.16] md:hover:bg-white/[0.12] md:hover:text-white cursor-pointer"
          >
            <X className="h-[19px] w-[19px]" />
          </button>
        </div>
      </div>

      {/* Central image viewport below the header bar */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-3 sm:p-6 safe-pb">
        {gallery.length > 1 && canGoOlder && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goOlder();
            }}
            aria-label="Предыдущее фото"
            title="Предыдущее фото (←)"
            className="hidden sm:flex absolute left-4 top-1/2 z-20 h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white/90 backdrop-blur-md transition hover:bg-black/65 hover:text-white active:scale-95 cursor-pointer"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}

        {activeUrl ? (
          <ZoomableImage
            src={activeUrl}
            alt={label}
            scale={zoom}
            onScaleChange={setZoom}
            onSwipeDownClose={onClose}
            onSwipeLeft={gallery.length > 1 ? goNewer : undefined}
            onSwipeRight={gallery.length > 1 ? goOlder : undefined}
            canSwipeLeft={canGoNewer}
            canSwipeRight={canGoOlder}
          />
        ) : isCurrentLoading ? (
          <div className="flex flex-col items-center gap-2 text-white/75">
            <Loader2 className="h-8 w-8 animate-spin text-[#38BDF8]" />
            <span className="text-xs">Загрузка фото…</span>
          </div>
        ) : isCurrentFailed ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setFailedKeys((prev) => {
                const next = new Set(prev);
                next.delete(currentKey);
                return next;
              });
              void loadPhotoForMessage(activeMessage, true);
            }}
            className="rounded-2xl border border-white/20 bg-white/10 px-4 py-2 text-xs text-white/90 hover:bg-white/20 cursor-pointer"
          >
            Не удалось загрузить фото. Нажмите, чтобы повторить
          </button>
        ) : (
          <Loader2 className="h-8 w-8 animate-spin text-white/60" />
        )}

        {gallery.length > 1 && canGoNewer && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goNewer();
            }}
            aria-label="Следующее фото"
            title="Более новое фото (→)"
            className="hidden sm:flex absolute right-4 top-1/2 z-20 h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white/90 backdrop-blur-md transition hover:bg-black/65 hover:text-white active:scale-95 cursor-pointer"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}
      </div>

      {/* Optional caption bar below the image */}
      {activeMessage.text && (
        <div
          className="flex shrink-0 justify-center px-4 pb-4 safe-pb"
          onClick={(e) => e.stopPropagation()}
        >
          <p
            data-no-flow=""
            className="glass-popover max-h-24 max-w-xl overflow-y-auto rounded-2xl px-4 py-2 text-center text-xs leading-relaxed text-[#F3F4F6] tg-scroll"
          >
            {activeMessage.text}
          </p>
        </div>
      )}

      {/* Multi-photo Download Picker Modal */}
      {pickerOpen && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/72 p-4 backdrop-blur-md animate-backdrop-in"
          onClick={(e) => {
            e.stopPropagation();
            if (!downloading) setPickerOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Выбор фотографий для скачивания"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-[26px] border border-white/[0.18] bg-[#14171e]/94 backdrop-blur-2xl shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.24),0_28px_70px_rgba(0,0,0,0.72)] animate-modal-in"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-white/[0.10] px-4 py-3">
              <div>
                <h3 className="text-[15px] font-semibold text-white">
                  {hasAlbum ? 'Фото из альбома' : 'Выбор фотографий'}
                </h3>
                <p className="text-[11.5px] text-white/55">
                  Выбрано {selectedPickerMessages.length} из {pickerPool.length}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    if (allPickerSelected) {
                      setPickerSelectedKeys(new Set());
                    } else {
                      setPickerSelectedKeys(new Set(pickerPool.map(getPhotoKey)));
                    }
                  }}
                  className="rounded-xl border border-white/[0.14] bg-white/[0.07] px-2.5 py-1.5 text-[11.5px] font-medium text-sky-200 transition hover:bg-white/[0.12] cursor-pointer"
                >
                  {allPickerSelected ? 'Снять все' : 'Выбрать все'}
                </button>
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => setPickerOpen(false)}
                  aria-label="Закрыть выбор"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.08] text-white/80 hover:bg-white/[0.14] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-3 gap-2 overflow-y-auto p-3.5 tg-scroll">
              {pickerPool.map((msg, idx) => {
                const key = getPhotoKey(msg);
                const thumb = urlMap[key] || getCachedPhotoSync(msg);
                const selected = pickerSelectedKeys.has(key);
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={downloading}
                    onClick={() => handleTogglePickerItem(msg)}
                    className={`group relative aspect-square overflow-hidden rounded-[14px] border transition active:scale-[0.97] cursor-pointer ${
                      selected
                        ? 'border-sky-400 ring-2 ring-sky-400/50'
                        : 'border-white/[0.12] hover:border-white/[0.28]'
                    }`}
                  >
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={`Фото ${idx + 1}`}
                        className={`h-full w-full object-cover transition-transform ${
                          selected ? 'scale-[0.94] rounded-[10px]' : ''
                        }`}
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-white/[0.06] text-white/40">
                        <Loader2 className="h-5 w-5 animate-spin" />
                      </div>
                    )}
                    <span
                      className={`absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 transition ${
                        selected
                          ? 'border-white bg-[#2B9AF3] text-white shadow-md'
                          : 'border-white/80 bg-black/35 text-transparent'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5 stroke-[3]" />
                    </span>
                    <span className="absolute bottom-1 left-1.5 rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-sm">
                      {idx + 1}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex shrink-0 items-center gap-2 border-t border-white/[0.10] p-3.5">
              <button
                type="button"
                disabled={downloading}
                onClick={() => setPickerOpen(false)}
                className="flex h-11 flex-1 items-center justify-center rounded-[16px] border border-white/[0.14] bg-white/[0.07] text-[13.5px] font-medium text-white/85 transition hover:bg-white/[0.12] cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={downloading || selectedPickerMessages.length === 0}
                onClick={() => void handleDownloadBatch(selectedPickerMessages)}
                className="flex h-11 flex-[1.5] items-center justify-center gap-2 rounded-[16px] bg-[#2B9AF3] text-[13.5px] font-semibold text-white shadow-[0_8px_20px_rgba(43,154,243,0.3)] transition hover:bg-[#1e88e5] disabled:opacity-45 cursor-pointer"
              >
                {downloading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>
                      Сохранение {downloadProgress?.done ?? 0}/{downloadProgress?.total ?? selectedPickerMessages.length}…
                    </span>
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" />
                    <span>
                      Скачать ({selectedPickerMessages.length})
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
};
