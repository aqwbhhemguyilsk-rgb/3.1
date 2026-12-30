import React, {useEffect, useMemo} from 'react';
import {createPortal} from 'react-dom';
import {RefreshCw, X} from 'lucide-react';
import {triggerHaptic} from '../utils/native';

export type PingQuality = 'good' | 'medium' | 'bad';

interface PingModalProps {
  open: boolean;
  pingMs: number | null;
  wsOnline: boolean;
  pinging: boolean;
  pingLevel: PingQuality;
  onRefresh: () => void;
  onClose: () => void;
}

interface SnowflakeSpec {
  id: number;
  leftPct: number;
  sizePx: number;
  opacity: number;
  durationSec: number;
  delaySec: number;
  driftPx: number;
}

const SNOWFLAKE_COUNT = 28;

function buildSnowflakes(): SnowflakeSpec[] {
  const list: SnowflakeSpec[] = [];
  for (let i = 0; i < SNOWFLAKE_COUNT; i += 1) {
    // Deterministic pseudo-random distribution so snowflakes don't jump on re-renders
    const seed = (i + 1) * 9301 + 49297;
    const r1 = (seed % 233280) / 233280;
    const r2 = (((i + 3) * 16807) % 2147483647) / 2147483647;
    const r3 = (((i + 7) * 48271) % 2147483647) / 2147483647;
    list.push({
      id: i,
      leftPct: Math.round((r1 * 96 + 2) * 10) / 10,
      sizePx: Math.round((2.6 + r2 * 4.2) * 10) / 10,
      opacity: Math.round((0.42 + r3 * 0.5) * 100) / 100,
      durationSec: Math.round((5.8 + r2 * 6.8) * 10) / 10,
      // Negative delay so snow is already mid-fall when modal opens
      delaySec: -Math.round(r3 * 12 * 10) / 10,
      driftPx: Math.round((r1 * 2 - 1) * 28),
    });
  }
  return list;
}

const QUALITY_META: Record<
  PingQuality,
  {
    label: string;
    dotClass: string;
    textClass: string;
    ringClass: string;
  }
> = {
  good: {
    label: 'Хорошо',
    dotClass: 'bg-emerald-400 shadow-[0_0_14px_rgba(52,211,153,0.9)]',
    textClass: 'luna-ping-label-good text-emerald-300',
    ringClass: 'border-emerald-400/35 bg-emerald-500/12',
  },
  medium: {
    label: 'Средне',
    dotClass: 'bg-amber-400 shadow-[0_0_14px_rgba(251,191,36,0.9)]',
    textClass: 'luna-ping-label-medium text-amber-300',
    ringClass: 'border-amber-400/35 bg-amber-500/12',
  },
  bad: {
    label: 'Плохо',
    dotClass: 'bg-red-500 shadow-[0_0_14px_rgba(239,68,68,0.92)]',
    textClass: 'luna-ping-label-bad text-red-400',
    ringClass: 'border-red-500/35 bg-red-500/12',
  },
};

export const PingModal: React.FC<PingModalProps> = ({
  open,
  pingMs,
  wsOnline,
  pinging,
  pingLevel,
  onRefresh,
  onClose,
}) => {
  const snowflakes = useMemo(() => buildSnowflakes(), []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const isCheckingInitial = pinging && pingMs === null && wsOnline;
  const meta = QUALITY_META[pingLevel];

  return createPortal(
    <div
      className="luna-ping-backdrop fixed inset-0 z-[120] flex items-center justify-center p-4 animate-backdrop-in"
      onClick={() => {
        triggerHaptic('light');
        onClose();
      }}
    >
      {/* Ambient snowfall over the blurred background */}
      <div
        aria-hidden="true"
        className="luna-ping-snow-layer pointer-events-none fixed inset-0 overflow-hidden"
      >
        {snowflakes.map((flake) => (
          <span
            key={flake.id}
            className="luna-ping-snowflake"
            style={
              {
                left: `${flake.leftPct}%`,
                width: `${flake.sizePx}px`,
                height: `${flake.sizePx}px`,
                opacity: flake.opacity,
                animationDuration: `${flake.durationSec}s`,
                animationDelay: `${flake.delaySec}s`,
                '--snow-drift': `${flake.driftPx}px`,
              } as React.CSSProperties
            }
          />
        ))}
      </div>

      {/* Compact centered ping window */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Пинг соединения"
        className="glass-card luna-ping-modal relative z-10 w-full max-w-[276px] rounded-3xl p-5 text-center animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close (X) button */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onClose();
          }}
          aria-label="Закрыть окно пинга"
          className="dark-glass-btn luna-ping-close-btn tap-bounce absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="luna-ping-title text-[11.5px] font-semibold uppercase tracking-wider text-white/60">
          Пинг
        </div>

        {/* Big ping numbers */}
        <div className="mt-3 flex items-baseline justify-center gap-1.5">
          <span className="luna-ping-value font-mono-num text-[42px] font-bold leading-none tracking-tight text-white">
            {pingMs !== null ? pingMs : isCheckingInitial ? '…' : '—'}
          </span>
          {pingMs !== null && (
            <span className="luna-ping-unit text-[15px] font-medium text-white/65">
              мс
            </span>
          )}
        </div>

        {/* Colored status circle + Хорошо / Средне / Плохо */}
        <div className="mt-4 flex justify-center">
          <div
            className={`luna-ping-status-pill inline-flex items-center gap-2.5 rounded-full border px-4 py-1.5 ${
              isCheckingInitial
                ? 'border-white/20 bg-white/10'
                : meta.ringClass
            }`}
          >
            <span
              className={`h-3 w-3 shrink-0 rounded-full transition-colors duration-200 ${
                isCheckingInitial
                  ? 'bg-sky-400 animate-pulse shadow-[0_0_10px_rgba(56,189,248,0.8)]'
                  : `${meta.dotClass} ${pingLevel === 'bad' && !wsOnline ? 'animate-pulse' : ''}`
              }`}
            />
            <span
              className={`text-[13.5px] font-semibold leading-none ${
                isCheckingInitial
                  ? 'luna-ping-label-checking text-white/85'
                  : meta.textClass
              }`}
            >
              {isCheckingInitial ? 'Проверка…' : meta.label}
            </span>
          </div>
        </div>

        {/* Subtle status caption */}
        <p className="luna-ping-subtitle mt-2.5 text-[11.5px] text-white/55">
          {!wsOnline
            ? 'Нет ответа от Telegram'
            : pinging
              ? 'Измеряем задержку…'
              : 'Соединение с Telegram'}
        </p>

        {/* Manual re-measure button */}
        <button
          type="button"
          disabled={pinging}
          onClick={() => {
            triggerHaptic('light');
            onRefresh();
          }}
          className="dark-glass-btn luna-ping-refresh-btn tap-bounce mt-4 flex h-9 w-full items-center justify-center gap-2 rounded-2xl text-[12.5px] font-medium disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${pinging ? 'animate-spin' : ''}`} />
          <span>{pinging ? 'Проверка…' : 'Проверить ещё раз'}</span>
        </button>
      </div>
    </div>,
    document.body
  );
};
