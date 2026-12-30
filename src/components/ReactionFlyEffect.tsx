import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import lottie, { type AnimationItem } from 'lottie-web';
import {
  cloneLottieData,
  getCustomReactionDocId,
  getReactionAnimationData,
} from '../services/reactionsService';
import { AnimatedCustomEmoji } from './AnimatedCustomEmoji';
import { ReactionSticker } from './ReactionSticker';

export interface ReactionFlyPayload {
  id: number;
  emoticon: string;
  startRect: { x: number; y: number };
  endRect: { x: number; y: number };
}

interface ReactionFlyEffectProps {
  effect: ReactionFlyPayload | null;
  onComplete: (id: number) => void;
}

/**
 * Фирменная анимация постановки реакции (как в Telegram-FOSS / Web K):
 * 1) Стикер плавно вылетает из панели выбора (или над сообщением при двойном тапе),
 *    увеличивается с эффектом отскока и приземляется точно в плашку реакций.
 * 2) В момент приземления поверх плашки проигрывается официальный Lottie
 *    эффект centerIcon / aroundAnimation (если есть) и лёгкая вспышка-кольцо.
 */
export const ReactionFlyEffect: React.FC<ReactionFlyEffectProps> = ({
  effect,
  onComplete,
}) => {
  const [phase, setPhase] = useState<'start' | 'fly' | 'burst'>('start');
  const burstRef = useRef<HTMLDivElement>(null);
  const animRef = useRef<AnimationItem | null>(null);

  useEffect(() => {
    if (!effect) return;
    setPhase('start');

    const isAndroidApk =
      typeof document !== 'undefined' &&
      document.documentElement.classList.contains('is-android-apk');

    // Предзагружаем эффект взрыва (centerIcon / aroundAnimation) параллельно полёту
    let burstData: object | null = null;
    let cancelled = false;

    const customDocId = getCustomReactionDocId(effect.emoticon);
    if (!isAndroidApk && !customDocId) {
      const loadBurst = async () => {
        const center = await getReactionAnimationData(
          effect.emoticon,
          'center',
          'high',
          true
        );
        if (center) return center;
        return getReactionAnimationData(effect.emoticon, 'around', 'high', true);
      };
      void loadBurst().then((d) => {
        if (!cancelled) burstData = d;
      });
    }

    const raf = requestAnimationFrame(() => {
      if (!cancelled) setPhase('fly');
    });

    const burstTimer = window.setTimeout(() => {
      if (cancelled) return;
      setPhase('burst');
      if (!isAndroidApk && burstData && burstRef.current) {
        try {
          animRef.current?.destroy();
          animRef.current = lottie.loadAnimation({
            container: burstRef.current,
            renderer: 'svg',
            loop: false,
            autoplay: true,
            animationData: cloneLottieData(burstData),
            rendererSettings: {
              preserveAspectRatio: 'xMidYMid meet',
            },
          });
        } catch {
          // ignore
        }
      }
    }, 300);

    const doneTimer = window.setTimeout(() => {
      if (!cancelled) onComplete(effect.id);
    }, isAndroidApk ? 680 : 940);

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(burstTimer);
      window.clearTimeout(doneTimer);
      animRef.current?.destroy();
      animRef.current = null;
    };
  }, [effect, onComplete]);

  if (!effect || typeof document === 'undefined') return null;

  const isStart = phase === 'start';
  const isBurst = phase === 'burst';

  const dx = effect.startRect.x - effect.endRect.x;
  const dy = effect.startRect.y - effect.endRect.y;

  return createPortal(
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[99999] overflow-hidden"
    >
      {/* Летающий стикер реакции (строго GPU compositor transform/opacity) */}
      <div
        style={{
          position: 'fixed',
          left: effect.endRect.x,
          top: effect.endRect.y,
          transform: isStart
            ? `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) translate(-50%, -50%) scale3d(1.12, 1.12, 1)`
            : isBurst
              ? 'translate3d(0, 0, 0) translate(-50%, -50%) scale3d(0.92, 0.92, 1)'
              : 'translate3d(0, 0, 0) translate(-50%, -50%) scale3d(1.42, 1.42, 1)',
          opacity: isBurst ? 0 : 1,
          willChange: 'transform, opacity',
          transition: isStart
            ? 'none'
            : isBurst
              ? 'opacity 140ms ease-out, transform 150ms ease-out'
              : 'transform 300ms cubic-bezier(0.22, 1.28, 0.36, 1)',
        }}
      >
        {(() => {
          const flyCustomDocId = getCustomReactionDocId(effect.emoticon);
          if (flyCustomDocId) {
            return (
              <AnimatedCustomEmoji
                documentId={flyCustomDocId}
                fallback="✨"
                size={40}
                priority="high"
                lazy={false}
              />
            );
          }
          return (
            <ReactionSticker
              emoticon={effect.emoticon}
              size={40}
              kind="select"
              playMode="once"
              playKey={effect.id}
              priority="high"
            />
          );
        })()}
      </div>

      {/* Вспышка-кольцо (и Lottie burst на desktop) в точке приземления */}
      {isBurst && (
        <div
          style={{
            position: 'fixed',
            left: effect.endRect.x,
            top: effect.endRect.y,
            transform: 'translate3d(0, 0, 0) translate(-50%, -50%)',
          }}
          className="relative flex h-[96px] w-[96px] items-center justify-center"
        >
          <span className="animate-reaction-ring absolute h-10 w-10 rounded-full border-2 border-sky-300/75" />
          <div ref={burstRef} className="h-[96px] w-[96px]" />
        </div>
      )}
    </div>,
    document.body
  );
};
