import React, {useEffect, useMemo, useRef, useState} from 'react';
import type {Api, TelegramClient} from 'teleproto';
import lottie, {type AnimationItem} from 'lottie-web';
import {
  cloneLottieData,
  extractStickerThumbDataUrl,
  getCachedTgsAnimationData,
  getCachedWebmStickerUrl,
  getStickerSnapshot,
  isAnimatedStickerDocument,
  isTgsStickerDocument,
  isWebmStickerDocument,
  loadTgsStickerAnimationData,
  loadWebmStickerUrl,
  saveStickerSnapshot,
} from '../services/stickerAnimationService';
import type {WsDownloadPriority} from '../services/wsDownloadQueue';
import {serializeLottieSvgToDataUrl} from '../utils/lottieSvg';

interface AnimatedStickerViewProps {
  document: Api.Document | null | undefined;
  /** Optional static fallback URL (e.g. WebP thumb for anti-delete or offline fallback) */
  fallbackUrl?: string | null;
  /** Fixed logical decode/render size in px (e.g. 170 in chat, 64 in picker) */
  size: number;
  client: TelegramClient | null | undefined;
  priority?: WsDownloadPriority;
  /**
   * 'full' (default) — normal full-quality, full-FPS, full-loop animation for chat messages.
   * 'preview' — optimized, lightweight, trimmed animation for the sticker picker grid.
   */
  quality?: 'full' | 'preview';
  alt?: string;
  className?: string;
}

/**
 * Renders strictly TGS/Lottie (`application/x-tgsticker`) and WEBM (`video/webm`)
 * animated stickers with:
 * - Instant zero-network placeholder (`snapshot` -> `fallbackUrl` -> `PhotoStrippedSize`/`PhotoPathSize`)
 * - Shared RAM LRU + IndexedDB persistent disk cache
 * - Fixed target resolution (`size` x `size`) with capped DPR
 * - Viewport-aware play/pause via `IntersectionObserver` + `visibilitychange`
 *
 * Custom emojis (`DocumentAttributeCustomEmoji`) are strictly rejected and never rendered here.
 */
export const AnimatedStickerView: React.FC<AnimatedStickerViewProps> = ({
  document: doc,
  fallbackUrl = null,
  size,
  client,
  priority = 'normal',
  quality = 'full',
  alt = 'Стикер',
  className = '',
}) => {
  const isPreview = quality === 'preview';
  const hostRef = useRef<HTMLDivElement | null>(null);
  const lottieContainerRef = useRef<HTMLDivElement | null>(null);
  const animRef = useRef<AnimationItem | null>(null);
  const previewRafRef = useRef<number | null>(null);
  const previewSettleTimerRef = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const snapshotSavedRef = useRef(false);

  const isAnimated = isAnimatedStickerDocument(doc);
  const isTgs = isTgsStickerDocument(doc);
  const isWebm = isWebmStickerDocument(doc);
  const docId = doc ? doc.id.toString() : '';

  const [inView, setInView] = useState(false);
  const [pageVisible, setPageVisible] = useState(() =>
    typeof window !== 'undefined' && typeof document !== 'undefined'
      ? document.visibilityState !== 'hidden'
      : true
  );
  const [packLoadingPaused, setPackLoadingPaused] = useState(() =>
    typeof window !== 'undefined'
      ? Boolean((window as Window & {__lunaStickerPackLoading?: boolean}).__lunaStickerPackLoading)
      : false
  );

  // Sync RAM hits for instant 0ms mount without layout flash
  const [tgsData, setTgsData] = useState<object | null>(() =>
    isTgs && docId ? getCachedTgsAnimationData(docId) : null
  );
  const [webmUrl, setWebmUrl] = useState<string | null>(() =>
    isWebm && docId ? getCachedWebmStickerUrl(docId) : null
  );
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(() =>
    docId ? getStickerSnapshot(docId, size) : null
  );
  const [animReady, setAnimReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const embeddedThumb = useMemo(() => {
    if (!isAnimated || !doc) return null;
    return extractStickerThumbDataUrl(doc);
  }, [isAnimated, doc]);

  // Reset local state when sticker document changes
  useEffect(() => {
    snapshotSavedRef.current = false;
    setAnimReady(false);
    setLoadFailed(false);
    if (!docId || !isAnimated) {
      setTgsData(null);
      setWebmUrl(null);
      setSnapshotUrl(null);
      return;
    }
    setTgsData(isTgs ? getCachedTgsAnimationData(docId) : null);
    setWebmUrl(isWebm ? getCachedWebmStickerUrl(docId) : null);
    setSnapshotUrl(getStickerSnapshot(docId, size));
  }, [docId, isAnimated, isTgs, isWebm, size]);

  // Track viewport visibility so offscreen stickers pause without dropping caches
  useEffect(() => {
    const node = hostRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setInView(entry.isIntersecting);
        }
      },
      {
        threshold: 0.05,
        rootMargin: isPreview ? '16px' : '80px',
      }
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [docId, isPreview]);

  // Pause animations when the browser tab / WebView is backgrounded
  // or when a sticker pack is actively loading on its dedicated black screen.
  useEffect(() => {
    const handleVisibility = () => {
      setPageVisible(document.visibilityState !== 'hidden');
    };
    const handlePackLoading = (evt: Event) => {
      const detail = (evt as CustomEvent<{active?: boolean}>).detail;
      setPackLoadingPaused(Boolean(detail?.active));
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('luna:sticker-pack-loading', handlePackLoading);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('luna:sticker-pack-loading', handlePackLoading);
    };
  }, []);

  const shouldPlay = inView && pageVisible && !packLoadingPaused;

  // Fetch & decode sticker once visible (or immediately if already cached in RAM/high priority)
  useEffect(() => {
    if (!isAnimated || !doc || !docId) return;
    if (isTgs && tgsData) return;
    if (isWebm && webmUrl) return;
    // In picker preview mode, always wait until the tile is visible (and settles briefly during fast scroll)
    if (!inView && (isPreview || priority === 'low')) return;

    let cancelled = false;
    let delayTimer: number | null = null;

    const startFetch = () => {
      if (cancelled) return;
      if (isTgs) {
        loadTgsStickerAnimationData(client, doc, priority).then((data) => {
          if (cancelled) return;
          if (data) {
            setTgsData(data);
            setLoadFailed(false);
          } else {
            setLoadFailed(true);
          }
        });
      } else if (isWebm) {
        loadWebmStickerUrl(client, doc, priority).then((url) => {
          if (cancelled) return;
          if (url) {
            setWebmUrl(url);
            setLoadFailed(false);
          } else {
            setLoadFailed(true);
          }
        });
      }
    };

    if (isPreview && priority !== 'high') {
      delayTimer = window.setTimeout(startFetch, 150);
    } else {
      startFetch();
    }

    return () => {
      cancelled = true;
      if (delayTimer !== null) {
        window.clearTimeout(delayTimer);
      }
    };
  }, [isAnimated, doc, docId, isTgs, isWebm, tgsData, webmUrl, inView, client, priority, isPreview]);

  // Mount / destroy Lottie canvas animation while keeping RAM + IndexedDB caches warm
  useEffect(() => {
    if (!isTgs || !tgsData || !lottieContainerRef.current) return;
    const container = lottieContainerRef.current;

    // Clean any previous instance first
    if (animRef.current) {
      try {
        animRef.current.destroy();
      } catch {
        // ignore
      }
      animRef.current = null;
    }

    let anim: AnimationItem | null = null;
    try {
      anim = lottie.loadAnimation({
        container,
        renderer: 'svg',
        loop: !isPreview,
        autoplay: false,
        animationData: cloneLottieData(tgsData),
        rendererSettings: {
          preserveAspectRatio: 'xMidYMid meet',
          progressiveLoad: false,
        },
      });
      animRef.current = anim;

      const handleDomLoaded = () => {
        if (animRef.current !== anim) return;
        // Force a clean first frame render at the fixed size
        try {
          anim?.resize();
          anim?.goToAndStop(0, true);
        } catch {
          // ignore
        }

        // Capture a fast SVG snapshot once for future 0ms mounts at this size
        if (!snapshotSavedRef.current && docId) {
          snapshotSavedRef.current = true;
          try {
            const svg = container.querySelector('svg');
            const snap = serializeLottieSvgToDataUrl(svg, size, size);
            if (snap) {
              saveStickerSnapshot(docId, size, snap);
              setSnapshotUrl(snap);
            }
          } catch {
            // ignore empty SVG errors
          }
        }

        setAnimReady(true);
        if (!isPreview && inView && document.visibilityState !== 'hidden') {
          try {
            anim?.play();
          } catch {
            // ignore
          }
        }
      };

      anim.addEventListener('DOMLoaded', handleDomLoaded);

      // Some synchronous animationData builds fire DOMLoaded before listener attaches
      if (anim.isLoaded) {
        handleDomLoaded();
      }

      return () => {
        if (previewRafRef.current !== null) {
          cancelAnimationFrame(previewRafRef.current);
          previewRafRef.current = null;
        }
        if (previewSettleTimerRef.current !== null) {
          window.clearTimeout(previewSettleTimerRef.current);
          previewSettleTimerRef.current = null;
        }
        try {
          anim?.removeEventListener('DOMLoaded', handleDomLoaded);
          anim?.destroy();
        } catch {
          // ignore
        }
        if (animRef.current === anim) {
          animRef.current = null;
        }
      };
    } catch {
      setLoadFailed(true);
      return undefined;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTgs, tgsData, docId, size, isPreview]);

  // Play / pause Lottie smoothly with visibility changes.
  // In 'preview' mode, step at ~18 FPS over a trimmed loop (~60% of long animations) to save CPU/GPU.
  useEffect(() => {
    const anim = animRef.current;
    if (!anim || !isTgs) return;

    if (previewRafRef.current !== null) {
      cancelAnimationFrame(previewRafRef.current);
      previewRafRef.current = null;
    }
    if (previewSettleTimerRef.current !== null) {
      window.clearTimeout(previewSettleTimerRef.current);
      previewSettleTimerRef.current = null;
    }

    if (!isPreview) {
      try {
        if (shouldPlay && animReady) {
          anim.play();
        } else {
          anim.pause();
        }
      } catch {
        // ignore
      }
      return;
    }

    if (!shouldPlay || !animReady) {
      return;
    }

    const totalFrames = Math.max(1, Number(anim.totalFrames) || 1);
    const nativeFps = Math.max(12, Number(anim.frameRate) || 30);
    // Trim very long stickers in the picker to ~60% (min 30 frames) for a snappy lightweight loop
    const maxFrame =
      totalFrames > 50 ? Math.max(30, Math.round(totalFrames * 0.6)) : totalFrames;
    const PREVIEW_INTERVAL_MS = 56; // ~18 FPS instead of 60 FPS
    const frameStep = Math.max(1, (nativeFps / 1000) * PREVIEW_INTERVAL_MS);

    let currentFrame = 0;
    let lastTick = performance.now();

    const loopStep = (now: number) => {
      if (animRef.current !== anim) return;
      if (now - lastTick >= PREVIEW_INTERVAL_MS) {
        lastTick = now;
        currentFrame = (currentFrame + frameStep) % maxFrame;
        try {
          anim.goToAndStop(currentFrame, true);
        } catch {
          return;
        }
      }
      previewRafRef.current = requestAnimationFrame(loopStep);
    };

    previewSettleTimerRef.current = window.setTimeout(() => {
      previewSettleTimerRef.current = null;
      if (animRef.current === anim) {
        lastTick = performance.now();
        previewRafRef.current = requestAnimationFrame(loopStep);
      }
    }, 60);

    return () => {
      if (previewRafRef.current !== null) {
        cancelAnimationFrame(previewRafRef.current);
        previewRafRef.current = null;
      }
      if (previewSettleTimerRef.current !== null) {
        window.clearTimeout(previewSettleTimerRef.current);
        previewSettleTimerRef.current = null;
      }
    };
  }, [shouldPlay, animReady, isTgs, isPreview]);

  // Play / pause WEBM video sticker smoothly with visibility changes
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isWebm || !webmUrl) return;
    if (shouldPlay) {
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // ignore autoplay restriction errors
        });
      }
    } else {
      try {
        video.pause();
      } catch {
        // ignore
      }
    }
  }, [shouldPlay, isWebm, webmUrl]);

  // Strict guard fallback: never process custom emojis or non-animated documents
  if (!isAnimated) {
    return fallbackUrl ? (
      <img
        src={fallbackUrl}
        alt={alt}
        className={`object-contain ${className}`}
      />
    ) : null;
  }

  const placeholderUrl = snapshotUrl || fallbackUrl || embeddedThumb || null;
  const showLiveLayer =
    (isTgs && Boolean(tgsData) && animReady) ||
    (isWebm && Boolean(webmUrl) && animReady);

  return (
    <div
      ref={hostRef}
      className={`relative flex items-center justify-center overflow-hidden ${className}`}
    >
      {/* Instant zero-network placeholder / cached PNG snapshot */}
      {placeholderUrl && !showLiveLayer && (
        <img
          src={placeholderUrl}
          alt={alt}
          draggable={false}
          className="h-full w-full object-contain pointer-events-none select-none"
        />
      )}

      {!placeholderUrl && !showLiveLayer && !loadFailed && (
        <div className="h-[68%] w-[68%] animate-pulse rounded-2xl bg-white/[0.06]" />
      )}

      {isTgs && tgsData && (
        <div
          ref={lottieContainerRef}
          aria-hidden={!showLiveLayer}
          className={`h-full w-full pointer-events-none [&>svg]:!h-full [&>svg]:!w-full [&>canvas]:!h-full [&>canvas]:!w-full [&>canvas]:object-contain ${
            showLiveLayer ? 'opacity-100' : 'opacity-0 absolute inset-0'
          }`}
        />
      )}

      {isWebm && webmUrl && (
        <video
          ref={videoRef}
          src={webmUrl}
          loop
          muted
          playsInline
          preload={isPreview ? 'metadata' : 'auto'}
          onTimeUpdate={
            isPreview
              ? (e) => {
                  // Trim long WEBM stickers in picker preview to the first ~2.2s
                  const v = e.currentTarget;
                  if (v.duration > 2.5 && v.currentTime >= 2.2) {
                    try {
                      v.currentTime = 0;
                    } catch {
                      // ignore seek error
                    }
                  }
                }
              : undefined
          }
          onLoadedData={() => setAnimReady(true)}
          onCanPlay={() => setAnimReady(true)}
          onError={() => setLoadFailed(true)}
          className={`h-full w-full object-contain pointer-events-none ${
            showLiveLayer ? 'opacity-100' : 'opacity-0 absolute inset-0'
          }`}
        />
      )}

      {loadFailed && !placeholderUrl && (
        <div className="flex h-full w-full items-center justify-center text-xs text-[#9CA3AF]">
          Стикер
        </div>
      )}
    </div>
  );
};
