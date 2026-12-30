import React, { useEffect, useRef, useState } from 'react';
import lottie, { type AnimationItem } from 'lottie-web';
import {
  cloneLottieData,
  getAvailableReactionMeta,
  getCachedReactionLottie,
  getCachedReactionStaticUrl,
  getReactionAnimationData,
  getReactionStaticUrl,
  subscribeAvailableReactions,
  type ReactionAnimationKind,
} from '../services/reactionsService';
import {renderLottieFrameToDataUrl} from '../utils/lottieSvg';
import {isPlainRedHeartEmoji, RED_HEART_DATA_URL} from './TgEmoji';

// Plain red heart uses shared RED_HEART_DATA_URL from TgEmoji (solid red base + glossy gradient).

// Кэш готовых статичных PNG-снимков ключевого кадра каждой реакции
// Позволяет отрисовывать десятки эмодзи как лёгкие <img> без живых Lottie-инстансов и лагов
const reactionSnapshotCache = new Map<string, string>();
const inFlightSnapshots = new Map<string, Promise<string | null>>();

const MAX_CONCURRENT_SNAPSHOTS = 1;
let activeSnapshots = 0;
const snapshotQueue: Array<() => void> = [];

function pumpSnapshots(): void {
  while (activeSnapshots < MAX_CONCURRENT_SNAPSHOTS && snapshotQueue.length > 0) {
    const next = snapshotQueue.shift();
    if (next) {
      activeSnapshots += 1;
      next();
    }
  }
}

function captureSnapshot(
  emoticon: string,
  kind: ReactionAnimationKind,
  data: object
): Promise<string | null> {
  const key = `${emoticon}:${kind}`;
  const cached = reactionSnapshotCache.get(key);
  if (cached) return Promise.resolve(cached);

  const existing = inFlightSnapshots.get(key);
  if (existing) return existing;

  const promise = new Promise<string | null>((resolve) => {
    const run = () => {
      try {
        const url = renderLottieFrameToDataUrl(data, {
          width: 72,
          height: 72,
          frame: (totalFrames) => {
            const total = Math.max(0, totalFrames - 1);
            return total > 5 ? Math.floor(total * 0.92) : 0;
          },
        });
        if (url) {
          reactionSnapshotCache.set(key, url);
          resolve(url);
          return;
        }
        resolve(null);
      } catch {
        resolve(null);
      } finally {
        inFlightSnapshots.delete(key);
        activeSnapshots = Math.max(0, activeSnapshots - 1);
        pumpSnapshots();
      }
    };

    snapshotQueue.push(run);
    pumpSnapshots();
  });

  inFlightSnapshots.set(key, promise);
  return promise;
}

interface ReactionStickerProps {
  emoticon: string;
  size?: number;
  kind?: ReactionAnimationKind;
  playMode?: 'loop' | 'once' | 'idle';
  playKey?: number;
  priority?: 'high' | 'low';
  lazy?: boolean;
  className?: string;
}

/**
 * Рендерит официальный стикер-реакцию Telegram (.tgs / Lottie) без лагов:
 * - В состоянии покоя ('idle' или 'once' при playKey === 0) показывает кэшированный PNG-снимок <img>
 *   (ноль живых Lottie-экземпляров, ноль SVG DOM-нагрузки, 60 FPS).
 * - Во время проигрывания ('loop' или активный 'once' при playKey > 0) использует лёгкий canvas-рендерер.
 * - Поддерживает lazy-загрузку через IntersectionObserver для длинных списков эмодзи.
 */
export const ReactionSticker: React.FC<ReactionStickerProps> = React.memo(({
  emoticon,
  size = 22,
  kind = 'select',
  playMode = 'once',
  playKey = 0,
  priority = 'high',
  lazy = false,
  className = '',
}) => {
  const rootRef = useRef<HTMLSpanElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const animRef = useRef<AnimationItem | null>(null);
  const [catalogTick, setCatalogTick] = useState(0);
  const [visible, setVisible] = useState(!lazy);
  const [isPlayingOnce, setIsPlayingOnce] = useState(false);
  const prevPlayKeyRef = useRef<number>(playKey);
  const isPlainRedHeart = isPlainRedHeartEmoji(emoticon);
  const cacheKey = `${emoticon}:${kind}`;

  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(() =>
    isPlainRedHeart
      ? RED_HEART_DATA_URL
      : reactionSnapshotCache.get(cacheKey) ?? getCachedReactionStaticUrl(emoticon)
  );
  const [lottieReady, setLottieReady] = useState(false);

  // Реагируем на playKey > 0 только для реального запуска анимации один раз
  useEffect(() => {
    if (playKey === prevPlayKeyRef.current) return;
    prevPlayKeyRef.current = playKey;
    if (playMode === 'once' && playKey > 0) {
      setIsPlayingOnce(true);
    }
  }, [playKey, playMode]);

  useEffect(() => {
    if (!isPlainRedHeart || playMode !== 'once' || !isPlayingOnce) return;
    const timer = window.setTimeout(() => {
      setIsPlayingOnce(false);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [isPlainRedHeart, playMode, isPlayingOnce, playKey]);

  const shouldAnimateLive =
    !isPlainRedHeart &&
    (playMode === 'loop' || (playMode === 'once' && isPlayingOnce));

  // Ленивая подгрузка только когда элемент попадает в область видимости (или близко к ней)
  useEffect(() => {
    if (!lazy || visible) return;
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '48px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [lazy, visible]);

  // Синхронизируем кэшированный снимок при смене эмодзи
  useEffect(() => {
    setSnapshotUrl(
      isPlainRedHeart
        ? RED_HEART_DATA_URL
        : reactionSnapshotCache.get(cacheKey) ?? getCachedReactionStaticUrl(emoticon)
    );
  }, [isPlainRedHeart, cacheKey, emoticon]);

  // Реагируем, когда каталог реакций догружается с серверов Telegram
  useEffect(() => {
    if (isPlainRedHeart || !visible || getAvailableReactionMeta(emoticon)) return;
    return subscribeAvailableReactions(() => {
      setCatalogTick((t) => t + 1);
    });
  }, [isPlainRedHeart, emoticon, visible]);

  // Загружаем лёгкий статичный снимок для состояния покоя (один раз на эмодзи)
  useEffect(() => {
    if (isPlainRedHeart || !visible || shouldAnimateLive) return;
    const existingSnap = reactionSnapshotCache.get(cacheKey);
    if (existingSnap) {
      setSnapshotUrl(existingSnap);
      return;
    }
    const existingRaster = getCachedReactionStaticUrl(emoticon);
    if (existingRaster) {
      setSnapshotUrl(existingRaster);
      return;
    }

    let cancelled = false;
    let deferTimer: number | null = null;
    const cachedData = getCachedReactionLottie(emoticon, kind);

    const processData = (data: object) => {
      // Yield off the current paint frame so menu open animation stays at 60 FPS
      const delayMs = priority === 'high' ? 32 : 190;
      deferTimer = window.setTimeout(() => {
        deferTimer = null;
        if (cancelled) return;
        void captureSnapshot(emoticon, kind, data).then((url) => {
          if (!cancelled && url) setSnapshotUrl(url);
        });
      }, delayMs);
    };

    if (cachedData) {
      processData(cachedData);
    } else {
      deferTimer = window.setTimeout(() => {
        deferTimer = null;
        if (cancelled) return;
        void getReactionStaticUrl(emoticon, priority).then((rasterUrl) => {
          if (cancelled) return;
          if (rasterUrl) {
            setSnapshotUrl(rasterUrl);
            return;
          }
          void getReactionAnimationData(emoticon, kind, priority).then((data) => {
            if (!cancelled && data) {
              void captureSnapshot(emoticon, kind, data).then((url) => {
                if (!cancelled && url) setSnapshotUrl(url);
              });
            }
          });
        });
      }, priority === 'high' ? 40 : 200);
    }

    return () => {
      cancelled = true;
      if (deferTimer !== null) {
        window.clearTimeout(deferTimer);
      }
    };
  }, [isPlainRedHeart, visible, shouldAnimateLive, emoticon, kind, cacheKey, priority, catalogTick]);

  // Живая Lottie-анимация на лёгком canvas-рендерере — только когда реально нужно анимировать
  useEffect(() => {
    if (isPlainRedHeart || !visible || !shouldAnimateLive) {
      animRef.current?.destroy();
      animRef.current = null;
      setLottieReady(false);
      return;
    }

    let cancelled = false;
    setLottieReady(false);

    const mount = (data: object) => {
      if (cancelled || !canvasHostRef.current) return;
      try {
        animRef.current?.destroy();
        const anim = lottie.loadAnimation({
          container: canvasHostRef.current,
          renderer: 'svg',
          loop: playMode === 'loop',
          autoplay: true,
          animationData: cloneLottieData(data),
          rendererSettings: {
            preserveAspectRatio: 'xMidYMid meet',
          },
        });
        animRef.current = anim;

        if (playMode === 'once') {
          anim.addEventListener('complete', () => {
            if (!cancelled) {
              setIsPlayingOnce(false);
            }
          });
        }
        setLottieReady(true);
      } catch {
        setLottieReady(false);
        if (playMode === 'once') setIsPlayingOnce(false);
      }
    };

    const cachedData = getCachedReactionLottie(emoticon, kind);
    if (cachedData) {
      mount(cachedData);
    } else {
      void getReactionAnimationData(emoticon, kind, 'high').then((data) => {
        if (cancelled) return;
        if (data) {
          mount(data);
        } else {
          if (playMode === 'once') setIsPlayingOnce(false);
          void getReactionStaticUrl(emoticon, 'high').then((url) => {
            if (!cancelled && url) setSnapshotUrl(url);
          });
        }
      });
    }

    return () => {
      cancelled = true;
      animRef.current?.destroy();
      animRef.current = null;
    };
  }, [isPlainRedHeart, visible, shouldAnimateLive, emoticon, kind, playMode, catalogTick]);

  const heartAnimClass = isPlainRedHeart
    ? playMode === 'loop'
      ? 'animate-heart-beat-loop'
      : playMode === 'once' && isPlayingOnce
        ? 'animate-heart-beat'
        : ''
    : '';

  return (
    <span
      ref={rootRef}
      style={{ width: size, height: size }}
      aria-label={emoticon}
      className={`relative inline-flex shrink-0 items-center justify-center overflow-visible ${className}`}
    >
      {isPlainRedHeart ? (
        <img
          key={playMode === 'once' && isPlayingOnce ? `hb-${playKey}` : 'hb-static'}
          src={RED_HEART_DATA_URL}
          alt={emoticon}
          draggable={false}
          decoding="async"
          className={`absolute inset-0 h-full w-full object-contain pointer-events-none select-none ${heartAnimClass}`}
        />
      ) : (
        <>
          {shouldAnimateLive && (
            <div
              ref={canvasHostRef}
              className={`h-full w-full pointer-events-none ${
                lottieReady ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}
          {snapshotUrl && (!shouldAnimateLive || !lottieReady) && (
            <img
              src={snapshotUrl}
              alt={emoticon}
              draggable={false}
              decoding="async"
              className="absolute inset-0 h-full w-full object-contain pointer-events-none select-none"
            />
          )}
          {!snapshotUrl && !lottieReady && (
            <span
              aria-hidden="true"
              className="inline-flex h-full w-full items-center justify-center text-[16px] leading-none opacity-85 pointer-events-none select-none"
            >
              {emoticon}
            </span>
          )}
        </>
      )}
    </span>
  );
});

ReactionSticker.displayName = 'ReactionSticker';
