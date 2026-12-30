import React, {useEffect, useRef, useState} from 'react';
import lottie, {type AnimationItem} from 'lottie-web';
import {
  evictCustomEmojiSnapshot,
  getCachedCustomEmojiAnimation,
  getCachedCustomEmojiMeta,
  getCachedCustomEmojiSnapshot,
  loadCustomEmojiAnimation,
  loadCustomEmojiSnapshot,
  requestCustomEmojiMeta,
  subscribeCustomEmojiCacheHydrated,
  type CustomEmojiAnimation,
  type CustomEmojiMeta,
} from '../services/customEmojiService';
import {telegramService} from '../services/telegramClient';

interface AnimatedCustomEmojiProps {
  documentId: string;
  fallback: string;
  size?: number;
  animate?: boolean;
  priority?: 'high' | 'normal' | 'low';
  /** When true, wait for IntersectionObserver before loading even if priority is 'high'. */
  lazy?: boolean;
  className?: string;
  title?: string;
  onClick?: (documentId: string, meta: CustomEmojiMeta | null) => void;
}

function cloneLottieJson<T extends object>(data: T): T {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(data);
    } catch {
      // fall through
    }
  }
  return JSON.parse(JSON.stringify(data)) as T;
}

/**
 * Renders Telegram custom/Premium emojis with instant static previews backed by
 * persistent IndexedDB caching, and smoothly plays real `.tgs` (Lottie) and `.webm`
 * animations whenever `animate` is enabled and the emoji is visible on screen.
 */
export const AnimatedCustomEmoji: React.FC<AnimatedCustomEmojiProps> = React.memo(
  ({
    documentId,
    fallback,
    size = 20,
    animate = true,
    priority = 'normal',
    lazy = false,
    className = '',
    title,
    onClick,
  }) => {
    const rootRef = useRef<HTMLSpanElement>(null);
    const lottieHostRef = useRef<HTMLSpanElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);

    const [shouldLoad, setShouldLoad] = useState(
      () => (!lazy && priority === 'high') || Boolean(getCachedCustomEmojiSnapshot(documentId))
    );
    const [isVisible, setIsVisible] = useState(
      () => typeof IntersectionObserver === 'undefined'
    );
    const [pageVisible, setPageVisible] = useState(
      () => typeof document === 'undefined' || !document.hidden
    );
    const [meta, setMeta] = useState<CustomEmojiMeta | null>(() =>
      getCachedCustomEmojiMeta(documentId)
    );
    const [snapshotUrl, setSnapshotUrl] = useState<string | null>(() =>
      getCachedCustomEmojiSnapshot(documentId)
    );
    const [animData, setAnimData] = useState<CustomEmojiAnimation | null>(() =>
      animate ? getCachedCustomEmojiAnimation(documentId) : null
    );
    const [animReady, setAnimReady] = useState(false);

    // Pause live animations cleanly when tab/app goes to background
    useEffect(() => {
      if (!animate || typeof document === 'undefined') return;
      const onVis = () => setPageVisible(!document.hidden);
      document.addEventListener('visibilitychange', onVis);
      return () => document.removeEventListener('visibilitychange', onVis);
    }, [animate]);

    // Sync immediately once IndexedDB finishes hydrating on first app boot
    useEffect(() => {
      return subscribeCustomEmojiCacheHydrated(() => {
        const cachedUrl = getCachedCustomEmojiSnapshot(documentId);
        const cachedMeta = getCachedCustomEmojiMeta(documentId);
        if (cachedMeta) setMeta(cachedMeta);
        if (cachedUrl) {
          setSnapshotUrl(cachedUrl);
          setShouldLoad(true);
        }
      });
    }, [documentId]);

    useEffect(() => {
      const cachedUrl = getCachedCustomEmojiSnapshot(documentId);
      const cachedMeta = getCachedCustomEmojiMeta(documentId);
      setMeta(cachedMeta);
      setSnapshotUrl(cachedUrl);
      setAnimData(animate ? getCachedCustomEmojiAnimation(documentId) : null);
      setAnimReady(false);
      if (cachedUrl || (!lazy && priority === 'high')) {
        setShouldLoad(true);
      }
    }, [documentId, priority, lazy, animate]);

    // Track viewport visibility for both lazy loading and live animation lifecycle
    useEffect(() => {
      const el = rootRef.current;
      if (!el || typeof IntersectionObserver === 'undefined') {
        setShouldLoad(true);
        setIsVisible(true);
        return;
      }

      const obs = new IntersectionObserver(
        (entries) => {
          const visibleNow = entries.some((e) => e.isIntersecting);
          setIsVisible(visibleNow);
          if (visibleNow) {
            setShouldLoad(true);
          }
        },
        {rootMargin: animate ? '120px' : '240px'}
      );
      obs.observe(el);
      return () => obs.disconnect();
    }, [animate, documentId]);

    // Load metadata + static snapshot preview (0ms instant fallback)
    useEffect(() => {
      if (!shouldLoad) return;
      const needsSnapshot = !snapshotUrl;
      const needsDocForAnim = Boolean(animate && (!meta || (!meta.doc && (meta.isTgs || meta.isVideo))));
      if (!needsSnapshot && !needsDocForAnim) return;

      const client = telegramService.getRawClient();
      if (!client) return;

      let cancelled = false;
      const cachedMeta = getCachedCustomEmojiMeta(documentId);

      const loadWithMeta = (resolved: CustomEmojiMeta) => {
        if (cancelled) return;
        setMeta(resolved);
        if (!snapshotUrl) {
          const cachedSnap = getCachedCustomEmojiSnapshot(documentId);
          if (cachedSnap) {
            setSnapshotUrl(cachedSnap);
          } else if (resolved.doc) {
            void loadCustomEmojiSnapshot(client, resolved, priority).then((url) => {
              if (!cancelled && url) setSnapshotUrl(url);
            });
          }
        }
      };

      if (cachedMeta?.doc) {
        loadWithMeta(cachedMeta);
      } else {
        void requestCustomEmojiMeta(client, documentId, priority !== 'low', animate).then((fetched) => {
          if (!cancelled && fetched) loadWithMeta(fetched);
        });
      }

      return () => {
        cancelled = true;
      };
    }, [shouldLoad, snapshotUrl, meta, animate, documentId, priority]);

    // Load real playable animation (.tgs Lottie JSON / .webm Blob URL) when visible & animate=true
    useEffect(() => {
      if (!animate || !isVisible || !pageVisible) return;
      if (animData) return;

      const cached = getCachedCustomEmojiAnimation(documentId);
      if (cached) {
        setAnimData(cached);
        return;
      }

      const resolvedMeta = meta ?? getCachedCustomEmojiMeta(documentId);
      if (!resolvedMeta) return;
      if (!resolvedMeta.isTgs && !resolvedMeta.isVideo) return;

      const client = telegramService.getRawClient();
      if (!client) return;

      let cancelled = false;
      const startLoad = async (m: CustomEmojiMeta) => {
        if (cancelled || (!m.isTgs && !m.isVideo)) return;
        const loaded = await loadCustomEmojiAnimation(client, m, priority);
        if (cancelled) return;
        if (loaded) {
          setAnimData(loaded);
          return;
        }
        if (!m.doc) {
          const fetched = await requestCustomEmojiMeta(client, documentId, priority !== 'low', true);
          if (!cancelled && fetched?.doc) {
            setMeta(fetched);
            const retryLoaded = await loadCustomEmojiAnimation(client, fetched, priority);
            if (!cancelled && retryLoaded) {
              setAnimData(retryLoaded);
            }
          }
        }
      };

      void startLoad(resolvedMeta);

      return () => {
        cancelled = true;
      };
    }, [animate, isVisible, pageVisible, animData, meta, documentId, priority]);

    // Mount / destroy live lottie-web SVG player for animated .tgs custom emojis
    const shouldPlayTgs =
      animate && isVisible && pageVisible && animData?.type === 'tgs';

    useEffect(() => {
      if (!shouldPlayTgs || animData?.type !== 'tgs') {
        if (!animData || animData.type !== 'webm') {
          setAnimReady(false);
        }
        return;
      }

      const host = lottieHostRef.current;
      if (!host) return;
      host.innerHTML = '';

      let anim: AnimationItem | null = null;
      let disposed = false;

      try {
        anim = lottie.loadAnimation({
          container: host,
          renderer: 'svg',
          loop: true,
          autoplay: true,
          animationData: cloneLottieJson(animData.data),
          rendererSettings: {
            preserveAspectRatio: 'xMidYMid meet',
            progressiveLoad: true,
          },
        });
        anim.addEventListener('DOMLoaded', () => {
          if (!disposed) setAnimReady(true);
        });
        // Some synchronous builds emit SVG immediately without waiting for async DOMLoaded
        if (host.querySelector('svg')) {
          setAnimReady(true);
        }
      } catch {
        setAnimReady(false);
      }

      return () => {
        disposed = true;
        try {
          anim?.destroy();
        } catch {
          // ignore
        }
        if (host) host.innerHTML = '';
      };
    }, [shouldPlayTgs, animData]);

    // Enforce muted inline playback for .webm video emojis on iOS Safari
    const shouldPlayWebm =
      animate && isVisible && pageVisible && animData?.type === 'webm';

    useEffect(() => {
      if (!shouldPlayWebm || animData?.type !== 'webm') return;
      const el = videoRef.current;
      if (!el) return;
      el.muted = true;
      el.defaultMuted = true;
      el.playsInline = true;
      el.setAttribute('muted', '');
      el.setAttribute('playsinline', '');
      el.setAttribute('webkit-playsinline', '');
      void el.play().catch(() => {});
    }, [shouldPlayWebm, animData]);

    const interactive = Boolean(onClick);
    const handleClick = interactive
      ? (e: React.MouseEvent) => {
          e.stopPropagation();
          e.preventDefault();
          onClick?.(documentId, meta);
        }
      : undefined;

    const handleKeyDown = interactive
      ? (e: React.KeyboardEvent) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            onClick?.(documentId, meta);
          }
        }
      : undefined;

    const showStaticOverlay = !((shouldPlayTgs || shouldPlayWebm) && animReady);

    return (
      <span
        ref={rootRef}
        role={interactive ? 'button' : undefined}
        tabIndex={interactive ? 0 : undefined}
        title={title ?? (interactive ? 'Открыть набор эмодзи' : meta?.alt || fallback)}
        aria-label={meta?.alt || fallback}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        style={{
          width: size,
          height: size,
          fontSize: Math.max(12, Math.round(size * 0.86)),
          contain: 'layout paint style',
        }}
        className={`relative inline-flex shrink-0 items-center justify-center align-[-0.18em] leading-none select-none overflow-hidden ${
          interactive ? 'cursor-pointer transition-transform active:scale-90' : ''
        } ${className}`}
      >
        {shouldPlayTgs && (
          <span
            ref={lottieHostRef}
            aria-hidden="true"
            className={`absolute inset-0 h-full w-full pointer-events-none transition-opacity duration-100 ${
              animReady ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}

        {shouldPlayWebm && animData?.type === 'webm' && (
          <video
            ref={videoRef}
            src={animData.url}
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            onLoadedData={() => setAnimReady(true)}
            onError={() => {
              setAnimReady(false);
              setAnimData(null);
            }}
            className={`absolute inset-0 h-full w-full object-contain pointer-events-none transition-opacity duration-100 ${
              animReady ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}

        {showStaticOverlay && (
          snapshotUrl ? (
            <img
              src={snapshotUrl}
              alt={fallback || meta?.alt || ''}
              draggable={false}
              decoding="async"
              onError={() => {
                evictCustomEmojiSnapshot(documentId);
                setSnapshotUrl(null);
              }}
              className="h-full w-full object-contain pointer-events-none"
            />
          ) : (
            <span className="inline-flex h-full w-full items-center justify-center pointer-events-none">
              {fallback || meta?.alt || '✨'}
            </span>
          )
        )}
      </span>
    );
  }
);

AnimatedCustomEmoji.displayName = 'AnimatedCustomEmoji';
