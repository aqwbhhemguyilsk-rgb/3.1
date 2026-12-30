import React, {useEffect, useId, useRef, useState} from 'react';
import lottie, {type AnimationItem} from 'lottie-web';
import {
  cloneDiceLottieData,
  decodeSlotMachineReels,
  getCachedDiceFrame,
  getDiceAnimationData,
  getDiceHintLabel,
  getDiceOutcomeLabel,
  normalizeDiceEmoji,
  releaseLiveDiceSlot,
  renderDiceFinalFrameToCache,
  scheduleDiceBackgroundTask,
  setCachedDiceFrame,
  shouldPlayDiceAnimation,
  tryAcquireLiveDiceSlot,
} from '../services/diceStickerService';
import {serializeLottieSvgToDataUrl} from '../utils/lottieSvg';
import {triggerHaptic} from '../utils/native';

interface DiceMessageProps {
  chatId: string;
  messageId: number;
  emoticon: string;
  value: number;
  date: number;
  size?: number;
  onNotify?: (msg: string) => void;
}

const DIE_PIP_POSITIONS: Record<number, Array<[number, number]>> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [28, 24],
    [72, 24],
    [28, 50],
    [72, 50],
    [28, 76],
    [72, 76],
  ],
};

const DiceFallbackVisual: React.FC<{
  emoticon: string;
  value: number;
  size: number;
  spinning: boolean;
}> = React.memo(({emoticon, value, size, spinning}) => {
  const norm = normalizeDiceEmoji(emoticon) ?? '🎲';
  const gradientId = useId();

  if (norm === '🎲') {
    const face = value >= 1 && value <= 6 ? value : 5;
    const pips = DIE_PIP_POSITIONS[face] ?? DIE_PIP_POSITIONS[5];
    const boxSize = Math.round(size * 0.68);
    return (
      <div
        className={`flex items-center justify-center ${
          spinning ? 'animate-spin' : ''
        }`}
        style={{width: size, height: size, animationDuration: spinning ? '0.85s' : undefined}}
      >
        <svg
          width={boxSize}
          height={boxSize}
          viewBox="0 0 100 100"
          className="drop-shadow-[0_10px_22px_rgba(0,0,0,0.45)]"
        >
          <defs>
            <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ff5f6d" />
              <stop offset="100%" stopColor="#d92b4b" />
            </linearGradient>
          </defs>
          <rect
            x="4"
            y="4"
            width="92"
            height="92"
            rx="22"
            fill={`url(#${gradientId})`}
            stroke="rgba(255,255,255,0.45)"
            strokeWidth="3"
          />
          {value > 0 &&
            pips.map(([cx, cy], i) => (
              <circle key={i} cx={cx} cy={cy} r="9.2" fill="#FFFFFF" />
            ))}
          {value <= 0 && (
            <text
              x="50"
              y="62"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="44"
              fontWeight="700"
              fontFamily="system-ui, sans-serif"
            >
              ?
            </text>
          )}
        </svg>
      </div>
    );
  }

  if (norm === '🎰') {
    const reels = decodeSlotMachineReels(value);
    const isJackpot = value === 64;
    return (
      <div
        className="flex flex-col items-center justify-center gap-1.5 rounded-3xl border border-amber-300/40 bg-gradient-to-b from-amber-950/90 via-zinc-900/95 to-zinc-950/95 p-3 shadow-[0_12px_28px_rgba(0,0,0,0.55),inset_0_1px_1px_rgba(255,255,255,0.28)]"
        style={{width: size, height: Math.round(size * 0.86)}}
      >
        <div className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
          {isJackpot ? 'JACKPOT!' : 'SLOTS'}
        </div>
        <div className="flex w-full flex-1 items-center justify-center gap-1.5">
          {(reels ?? ['7', '7', '7']).map((sym, i) => (
            <div
              key={i}
              className={`flex h-full flex-1 items-center justify-center rounded-xl border border-white/15 bg-gradient-to-b from-zinc-100 via-white to-zinc-200 text-zinc-900 shadow-inner ${
                sym === 'BAR'
                  ? 'text-[11px] font-black tracking-tight'
                  : sym === '7'
                    ? 'text-[22px] font-black text-rose-600'
                    : 'text-[22px]'
              } ${spinning ? 'animate-pulse' : ''}`}
            >
              {spinning ? '?' : sym}
            </div>
          ))}
        </div>
        {value > 0 && (
          <div className="text-[10px] font-medium text-amber-200/85">
            {getDiceOutcomeLabel(norm, value)}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="relative flex flex-col items-center justify-center"
      style={{width: size, height: size}}
    >
      <span
        className={`select-none leading-none drop-shadow-[0_10px_20px_rgba(0,0,0,0.45)] ${
          spinning ? 'animate-bounce' : ''
        }`}
        style={{fontSize: Math.round(size * 0.62)}}
      >
        {norm}
      </span>
      {value > 0 && (
        <span className="mt-1 rounded-full border border-white/20 bg-black/75 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-md">
          {getDiceOutcomeLabel(norm, value)}
        </span>
      )}
    </div>
  );
});

DiceFallbackVisual.displayName = 'DiceFallbackVisual';

export const DiceMessage: React.FC<DiceMessageProps> = React.memo(
  ({chatId, messageId, emoticon, value, date, size = 150, onNotify}) => {
    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const lottieHostRef = useRef<HTMLDivElement | null>(null);
    const animRef = useRef<AnimationItem | null>(null);
    const holdsLiveSlotRef = useRef(false);

    const normEmoji = normalizeDiceEmoji(emoticon) ?? '🎲';

    // 0ms synchronous LRU raster bitmap cache hit check for resolved dice
    const [cachedFrameUrl, setCachedFrameUrl] = useState<string | null>(() =>
      value > 0 ? getCachedDiceFrame(normEmoji, value) : null
    );
    const [lottieActive, setLottieActive] = useState(false);
    const [replayNonce, setReplayNonce] = useState(0);
    const shouldPlayOnTransitionRef = useRef(false);
    const lastValueRef = useRef<number>(value);
    const lastCachePairRef = useRef<string>(`${normEmoji}_${value}`);

    // Detect pending (0) -> resolved (>0) transition or emoji/value change
    const currentPair = `${normEmoji}_${value}`;
    if (lastCachePairRef.current !== currentPair) {
      if (lastValueRef.current <= 0 && value > 0) {
        shouldPlayOnTransitionRef.current = true;
      }
      lastValueRef.current = value;
      lastCachePairRef.current = currentPair;
    }

    // Keep cachedFrameUrl synced immediately when emoticon/value changes
    useEffect(() => {
      setCachedFrameUrl(value > 0 ? getCachedDiceFrame(normEmoji, value) : null);
    }, [normEmoji, value]);

    useEffect(() => {
      let cancelled = false;
      let cancelSchedule: (() => void) | null = null;
      let observer: IntersectionObserver | null = null;
      const host = lottieHostRef.current;

      const cleanupAnim = () => {
        if (animRef.current) {
          try {
            animRef.current.destroy();
          } catch {
            // ignore
          }
          animRef.current = null;
        }
        if (holdsLiveSlotRef.current) {
          releaseLiveDiceSlot();
          holdsLiveSlotRef.current = false;
        }
        if (host) {
          host.innerHTML = '';
        }
      };

      const isReplay = replayNonce > 0;
      const isPending = value <= 0;
      const playFromStart =
        isPending ||
        isReplay ||
        shouldPlayOnTransitionRef.current ||
        shouldPlayDiceAnimation(chatId, messageId, value, date);
      shouldPlayOnTransitionRef.current = false;

      // Slot machine with resolved value uses lightweight crisp reel UI
      if (normEmoji === '🎰' && value > 0) {
        setLottieActive(false);
        return () => {
          cleanupAnim();
        };
      }

      // Fast path for historical dice:
      // 1) If final frame bitmap is already in LRU cache -> 0ms static <img>, NO Lottie engine!
      if (!playFromStart) {
        setLottieActive(false);
        const hit = getCachedDiceFrame(normEmoji, value);
        if (hit) {
          setCachedFrameUrl(hit);
          return () => {
            cleanupAnim();
          };
        }

        // 2) Cache miss -> wait until visible, then render final frame ONCE offscreen
        //    through the concurrency-capped background pool (max 2 parallel decodes).
        const startStaticPrewarm = () => {
          if (cancelled) return;
          cancelSchedule = scheduleDiceBackgroundTask(() => {
            if (cancelled) return;
            void renderDiceFinalFrameToCache(normEmoji, value, size).then(
              (dataUrl) => {
                if (!cancelled && dataUrl) {
                  setCachedFrameUrl(dataUrl);
                }
              }
            );
          }, 'low');
        };

        const el = buttonRef.current;
        if (el && typeof IntersectionObserver !== 'undefined') {
          observer = new IntersectionObserver(
            (entries) => {
              if (entries.some((entry) => entry.isIntersecting)) {
                observer?.disconnect();
                observer = null;
                startStaticPrewarm();
              }
            },
            {rootMargin: '120px 0px'}
          );
          observer.observe(el);
        } else {
          startStaticPrewarm();
        }

        return () => {
          cancelled = true;
          observer?.disconnect();
          cancelSchedule?.();
          cleanupAnim();
        };
      }

      // Live playback path (only for newly sent/pending dice or explicit user tap replay)
      cancelSchedule = scheduleDiceBackgroundTask(() => {
        if (cancelled) return;
        void getDiceAnimationData(normEmoji, value, 'high').then((data) => {
          if (cancelled || !host || !data) {
            return;
          }

          cleanupAnim();

          // Limit simultaneous live Lottie playback engines
          const acquired = tryAcquireLiveDiceSlot();
          if (!isReplay && !acquired) {
            // Fall back to static final-frame cache if pool is saturated
            if (!isPending) {
              void renderDiceFinalFrameToCache(normEmoji, value, size).then(
                (url) => {
                  if (!cancelled && url) setCachedFrameUrl(url);
                }
              );
            }
            return;
          }
          holdsLiveSlotRef.current = acquired;

          try {
            // SVG renderer preserves non-collapsible gradient opacity masks accurately
            const anim = lottie.loadAnimation({
              container: host,
              renderer: 'svg',
              loop: isPending,
              autoplay: true,
              animationData: cloneDiceLottieData(data),
              rendererSettings: {
                preserveAspectRatio: 'xMidYMid meet',
                progressiveLoad: false,
              },
            });
            animRef.current = anim;

            const finalizeRoll = () => {
              if (cancelled) return;
              const total = Math.max(0, Math.floor(anim.totalFrames) - 1);
              try {
                anim.goToAndStop(total, true);
              } catch {
                // ignore
              }
              window.requestAnimationFrame(() => {
                if (cancelled) return;
                const svg = host.querySelector('svg');
                const snapshot = serializeLottieSvgToDataUrl(svg, size, size);
                if (snapshot && value > 0) {
                  setCachedDiceFrame(normEmoji, value, snapshot);
                  setCachedFrameUrl(snapshot);
                  // Destroy live Lottie engine immediately and stay on crisp static <img>
                  setLottieActive(false);
                  cleanupAnim();
                }
              });
            };

            if (!isPending) {
              anim.addEventListener('complete', finalizeRoll);
              anim.goToAndPlay(0, true);
            }
            setLottieActive(true);
          } catch {
            cleanupAnim();
            setLottieActive(false);
          }
        });
      }, 'high');

      return () => {
        cancelled = true;
        observer?.disconnect();
        cancelSchedule?.();
        cleanupAnim();
      };
    }, [chatId, messageId, normEmoji, value, date, replayNonce, size]);

    const handleTap = () => {
      triggerHaptic('light');
      if (value > 0) {
        if (normEmoji !== '🎰') {
          setReplayNonce((n) => n + 1);
        }
        onNotify?.(getDiceHintLabel(normEmoji, value));
      } else {
        onNotify?.('Ожидание результата от сервера Telegram…');
      }
    };

    const showCachedImage = Boolean(cachedFrameUrl && !lottieActive && value > 0);

    return (
      <button
        ref={buttonRef}
        type="button"
        onClick={handleTap}
        aria-label={getDiceOutcomeLabel(normEmoji, value)}
        title={getDiceHintLabel(normEmoji, value)}
        style={{width: size, height: size}}
        className="relative flex select-none items-center justify-center overflow-visible bg-transparent p-0 transition-transform active:scale-95 cursor-pointer"
      >
        {/* Cached static final-frame raster image (0ms instant paint, zero Lottie overhead) */}
        {showCachedImage && (
          <img
            src={cachedFrameUrl!}
            alt={getDiceOutcomeLabel(normEmoji, value)}
            width={size}
            height={size}
            decoding="async"
            draggable={false}
            className="pointer-events-none h-full w-full select-none object-contain"
          />
        )}

        {/* Live Lottie canvas layer (mounted only during active roll / tap replay) */}
        <div
          ref={lottieHostRef}
          className={`pointer-events-none absolute inset-0 h-full w-full transition-opacity duration-150 ${
            lottieActive ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* Instant lightweight fallback shown before final frame is cached or for slot reels */}
        {!lottieActive && !showCachedImage && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <DiceFallbackVisual
              emoticon={normEmoji}
              value={value}
              size={size}
              spinning={value <= 0}
            />
          </div>
        )}
      </button>
    );
  }
);

DiceMessage.displayName = 'DiceMessage';
