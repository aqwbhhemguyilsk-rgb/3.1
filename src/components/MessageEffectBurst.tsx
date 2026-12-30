import React, {useEffect, useMemo, useState} from 'react';
import {createPortal} from 'react-dom';

const playedEffectKeys = new Set<string>();

export function shouldAutoPlayMessageEffect(
  messageKey: string,
  messageDateSec: number
): boolean {
  if (!messageKey || playedEffectKeys.has(messageKey)) return false;
  const ageSec = Date.now() / 1000 - messageDateSec;
  if (ageSec > 20 || ageSec < -60) return false;
  playedEffectKeys.add(messageKey);
  return true;
}

function getEffectGlowColor(emoticon: string): string {
  switch (emoticon) {
    case '🔥':
      return 'rgba(251, 146, 60, 0.72)';
    case '❤️':
    case '❤':
    case '💖':
    case '💘':
    case '😍':
      return 'rgba(244, 63, 94, 0.72)';
    case '🎉':
    case '🎊':
    case '✨':
    case '⭐':
    case '🌟':
      return 'rgba(250, 204, 21, 0.72)';
    case '👍':
    case '👏':
    case '🤝':
      return 'rgba(56, 189, 248, 0.72)';
    case '👎':
      return 'rgba(129, 140, 248, 0.65)';
    case '💩':
      return 'rgba(217, 119, 6, 0.65)';
    default:
      return 'rgba(167, 139, 250, 0.72)';
  }
}

interface BurstParticle {
  id: number;
  dx: number;
  dy: number;
  rot: number;
  scale: number;
  delayMs: number;
  durationMs: number;
  sizePx: number;
}

const PARTICLE_COUNT = 12;

function buildParticles(seed: number): BurstParticle[] {
  const out: BurstParticle[] = [];
  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const baseAngle = (Math.PI * 2 * i) / PARTICLE_COUNT;
    const jitter = (((seed * 31 + i * 17) % 100) / 100 - 0.5) * 0.34;
    const angle = baseAngle + jitter;
    const dist = 54 + (((seed * 13 + i * 29) % 100) / 100) * 54;
    out.push({
      id: i,
      dx: Math.round(Math.cos(angle) * dist),
      dy: Math.round(Math.sin(angle) * dist - 18),
      rot: Math.round((((seed + i * 23) % 100) / 100 - 0.5) * 70),
      scale: 0.78 + (((seed * 7 + i * 19) % 100) / 100) * 0.42,
      delayMs: (i % 4) * 35,
      durationMs: 760 + (((seed + i * 11) % 100) / 100) * 260,
      sizePx: 16 + (i % 3) * 4,
    });
  }
  return out;
}

interface MessageEffectBurstProps {
  triggerKey: number;
  emoticon: string;
  anchorEl: HTMLElement | null;
  onComplete?: () => void;
}

export const MessageEffectBurst: React.FC<MessageEffectBurstProps> = ({
  triggerKey,
  emoticon,
  anchorEl,
  onComplete,
}) => {
  const [origin, setOrigin] = useState<{x: number; y: number} | null>(null);

  const particles = useMemo(() => buildParticles(triggerKey), [triggerKey]);
  const glowColor = getEffectGlowColor(emoticon);

  useEffect(() => {
    if (!triggerKey || typeof document === 'undefined') {
      setOrigin(null);
      return;
    }
    if (anchorEl) {
      const rect = anchorEl.getBoundingClientRect();
      setOrigin({
        x: Math.round(rect.left + rect.width / 2),
        y: Math.round(rect.top + Math.min(rect.height / 2, 48)),
      });
    } else {
      setOrigin({
        x: Math.round(window.innerWidth / 2),
        y: Math.round(window.innerHeight / 2),
      });
    }
    const timer = window.setTimeout(() => {
      setOrigin(null);
      onComplete?.();
    }, 1250);
    return () => window.clearTimeout(timer);
  }, [triggerKey, anchorEl, onComplete]);

  if (!origin || typeof document === 'undefined') return null;

  return createPortal(
    <div
      key={triggerKey}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[99990] overflow-hidden"
    >
      <div
        style={{
          position: 'fixed',
          left: origin.x,
          top: origin.y,
          transform: 'translate(-50%, -50%)',
        }}
        className="relative flex h-0 w-0 items-center justify-center"
      >
        {/* Expanding tinted glow ring */}
        <span
          className="luna-effect-ring absolute h-14 w-14 rounded-full"
          style={{
            borderColor: glowColor,
            boxShadow: `0 0 26px ${glowColor}`,
          }}
        />

        {/* Center hero emoji pop */}
        <span
          className="luna-effect-hero absolute select-none text-[42px] leading-none"
          style={{
            filter: `drop-shadow(0 0 14px ${glowColor})`,
          }}
        >
          {emoticon}
        </span>

        {/* Radial bursting emoji particles */}
        {particles.map((p) => (
          <span
            key={p.id}
            className="luna-effect-particle absolute select-none leading-none"
            style={
              {
                fontSize: `${p.sizePx}px`,
                animationDelay: `${p.delayMs}ms`,
                animationDuration: `${p.durationMs}ms`,
                '--fx-dx': `${p.dx}px`,
                '--fx-dy': `${p.dy}px`,
                '--fx-rot': `${p.rot}deg`,
                '--fx-scale': `${p.scale}`,
              } as React.CSSProperties
            }
          >
            {emoticon}
          </span>
        ))}
      </div>
    </div>,
    document.body
  );
};
