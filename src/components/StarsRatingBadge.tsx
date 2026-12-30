import React, {useEffect, useId, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Gift,
  Sparkles,
  Star,
  TrendingUp,
  X,
} from 'lucide-react';
import type {StarsRatingInfo} from '../types/telegram';
import {triggerHaptic} from '../utils/native';

interface StarsRatingBadgeProps {
  rating?: StarsRatingInfo;
  pendingRating?: StarsRatingInfo;
  pendingRatingDate?: number;
  ownerName?: string;
  isSelf?: boolean;
  variant?: 'default' | 'inline';
  onOpenStars?: () => void;
}

function formatNum(n: number): string {
  return Math.round(n).toLocaleString('ru-RU');
}

function formatPendingDate(unixSec: number): string {
  try {
    return new Date(unixSec * 1000).toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
    });
  } catch {
    return '';
  }
}

/** Rounded shield-triangle crest path (wider rounded top, soft tapered bottom point) */
const CREST_PATH =
  'M16 28.4C14.8 28.4 13.7 27.9 12.9 27.0C8.4 22.1 4.2 16.9 3.1 11.4C2.4 7.7 4.7 4.2 8.4 3.5C11.2 3.0 13.6 3.0 16 3.0C18.4 3.0 20.8 3.0 23.6 3.5C27.3 4.2 29.6 7.7 28.9 11.4C27.8 16.9 23.6 22.1 19.1 27.0C18.3 27.9 17.2 28.4 16 28.4Z';

/** Rounded upward warning triangle path for negative ratings */
const WARNING_TRIANGLE_PATH =
  'M13.6 4.4C14.7 2.5 17.3 2.5 18.4 4.4L28.7 22.2C29.8 24.1 28.4 26.5 26.3 26.5H5.7C3.6 26.5 2.2 24.1 3.3 22.2L13.6 4.4Z';

interface GlassCrestProps {
  level: number;
  size: 'inline' | 'sm' | 'lg';
  uid: string;
}

const GlassRatingCrest: React.FC<GlassCrestProps> = ({level, size, uid}) => {
  const isNegative = level < 0;
  const fillId = `${uid}-${size}-fill`;
  const sheenId = `${uid}-${size}-sheen`;
  const strokeId = `${uid}-${size}-stroke`;

  const levelStr = isNegative ? '!' : String(level);
  const isLarge = size === 'lg';
  const isInline = size === 'inline';

  const svgWidth = isLarge
    ? 104
    : isInline
      ? levelStr.length >= 3
        ? 23
        : levelStr.length === 2
          ? 20
          : 17
      : levelStr.length >= 3
        ? 33
        : levelStr.length === 2
          ? 29
          : 25;
  const svgHeight = isLarge ? 104 : isInline ? 17 : 25;

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center select-none ${
        isLarge
          ? 'h-[104px] w-[104px] drop-shadow-[0_18px_38px_rgba(0,0,0,0.62)]'
          : isInline
            ? ''
            : 'drop-shadow-[0_2px_6px_rgba(0,0,0,0.5)]'
      }`}
      style={!isLarge ? {width: `${svgWidth}px`, height: `${svgHeight}px`} : undefined}
    >
      {/* Subtle ambient backlight for hero glass crest */}
      {isLarge && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-3 rounded-full blur-2xl ${
            isNegative ? 'bg-rose-400/25' : 'bg-white/20'
          }`}
        />
      )}

      <svg
        viewBox="0 0 32 32"
        width={svgWidth}
        height={svgHeight}
        fill="none"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
        className="relative z-0 block h-full w-full"
      >
        <defs>
          {isNegative ? (
            <>
              <linearGradient id={fillId} x1="16" y1="3" x2="16" y2="27" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="rgba(255,205,215,0.45)" />
                <stop offset="38%" stopColor="rgba(225,55,85,0.52)" />
                <stop offset="100%" stopColor="rgba(68,14,24,0.88)" />
              </linearGradient>
              <linearGradient id={strokeId} x1="8" y1="3" x2="24" y2="27" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="rgba(255,235,240,0.9)" />
                <stop offset="50%" stopColor="rgba(251,113,133,0.48)" />
                <stop offset="100%" stopColor="rgba(255,255,255,0.18)" />
              </linearGradient>
              <linearGradient id={sheenId} x1="16" y1="4" x2="16" y2="16" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="rgba(255,255,255,0.42)" />
                <stop offset="100%" stopColor="rgba(255,255,255,0)" />
              </linearGradient>
            </>
          ) : (
            <>
              {/* Liquid white-to-dark frosted glass gradient */}
              <linearGradient id={fillId} x1="6" y1="2.5" x2="26" y2="28.5" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="rgba(255,255,255,0.72)" />
                <stop offset="32%" stopColor="rgba(226,229,235,0.38)" />
                <stop offset="68%" stopColor="rgba(52,55,64,0.68)" />
                <stop offset="100%" stopColor="rgba(16,18,24,0.92)" />
              </linearGradient>
              <linearGradient id={strokeId} x1="5" y1="2.5" x2="27" y2="28.5" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="rgba(255,255,255,0.95)" />
                <stop offset="42%" stopColor="rgba(220,224,232,0.52)" />
                <stop offset="78%" stopColor="rgba(120,126,138,0.35)" />
                <stop offset="100%" stopColor="rgba(255,255,255,0.28)" />
              </linearGradient>
              <linearGradient id={sheenId} x1="16" y1="3.2" x2="16" y2="15.5" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="rgba(255,255,255,0.58)" />
                <stop offset="100%" stopColor="rgba(255,255,255,0)" />
              </linearGradient>
            </>
          )}
        </defs>

        <path
          d={isNegative ? WARNING_TRIANGLE_PATH : CREST_PATH}
          fill={`url(#${fillId})`}
          stroke={`url(#${strokeId})`}
          strokeWidth={isLarge ? 0.95 : 1.35}
          strokeLinejoin="round"
        />

        {/* Top liquid-glass highlight sheen */}
        {isNegative ? (
          <path
            d="M16 5.6C16.7 5.6 17.3 5.9 17.7 6.6L22.2 14.5C18.3 15.6 13.7 15.6 9.8 14.5L14.3 6.6C14.7 5.9 15.3 5.6 16 5.6Z"
            fill={`url(#${sheenId})`}
          />
        ) : (
          <path
            d="M16 4.2C18.2 4.2 20.4 4.3 22.8 4.7C25.5 5.2 27.2 7.5 26.8 10.2C23.5 12.6 19.8 13.8 16 13.8C12.2 13.8 8.5 12.6 5.2 10.2C4.8 7.5 6.5 5.2 9.2 4.7C11.6 4.3 13.8 4.2 16 4.2Z"
            fill={`url(#${sheenId})`}
          />
        )}
      </svg>

      {/* Level value centered cleanly inside the crest */}
      <span
        className={`pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center leading-none ${
          isNegative
            ? isInline
              ? 'pt-[3px]'
              : 'pt-[6px]'
            : isLarge
              ? '-mt-[5px]'
              : '-mt-[1px]'
        }`}
      >
        {isNegative ? (
          <AlertTriangle
            className={
              isLarge
                ? 'h-9 w-9 text-rose-100 drop-shadow-[0_2px_10px_rgba(0,0,0,0.45)]'
                : isInline
                  ? 'h-[9px] w-[9px] text-rose-100'
                  : 'h-[11px] w-[11px] text-rose-100 drop-shadow'
            }
          />
        ) : (
          <>
            {isLarge && (
              <Star className="mb-1 h-4 w-4 fill-white/95 text-white drop-shadow-[0_2px_8px_rgba(255,255,255,0.45)]" />
            )}
            <span
              className={`font-mono-num font-bold tracking-tight text-white ${
                isLarge
                  ? levelStr.length >= 3
                    ? 'text-[26px]'
                    : 'text-[34px]'
                  : isInline
                    ? levelStr.length >= 3
                      ? 'text-[7.5px]'
                      : 'text-[9.5px]'
                    : levelStr.length >= 3
                      ? 'text-[8.5px]'
                      : levelStr.length === 2
                        ? 'text-[9.5px]'
                        : 'text-[10.5px]'
              } ${isInline ? '' : 'drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]'}`}
            >
              {levelStr}
            </span>
          </>
        )}
      </span>
    </span>
  );
};

export const StarsRatingBadge: React.FC<StarsRatingBadgeProps> = ({
  rating,
  pendingRating,
  pendingRatingDate,
  ownerName,
  isSelf = false,
  variant = 'default',
  onOpenStars,
}) => {
  const [open, setOpen] = useState(false);
  const rawId = useId();
  const safeUid = rawId.replace(/[^a-zA-Z0-9_-]/g, '');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!rating) return null;
  if (rating.level === 0 && rating.stars === 0 && !pendingRating) return null;

  const isNegative = rating.level < 0;
  const hasNextLevel =
    typeof rating.nextLevelStars === 'number' &&
    rating.nextLevelStars > rating.currentLevelStars;
  const progressSpan = hasNextLevel
    ? rating.nextLevelStars! - rating.currentLevelStars
    : 1;
  const earnedInLevel = rating.stars - rating.currentLevelStars;
  const progressPct = isNegative
    ? 0
    : hasNextLevel
      ? Math.max(0, Math.min(100, (earnedInLevel / progressSpan) * 100))
      : 100;
  const remainingStars =
    !isNegative && hasNextLevel
      ? Math.max(0, rating.nextLevelStars! - rating.stars)
      : 0;

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          triggerHaptic('light');
          setOpen(true);
        }}
        title={
          isNegative
            ? 'Отрицательный рейтинг Telegram Stars'
            : `Рейтинг звёзд: уровень ${rating.level}`
        }
        aria-label={
          isNegative
            ? 'Отрицательный рейтинг звёзд'
            : `Рейтинг звёзд: уровень ${rating.level}`
        }
        className={`tap-bounce inline-flex shrink-0 items-center justify-center rounded-full bg-transparent align-middle leading-none transition-transform hover:scale-105 focus:outline-none cursor-pointer ${
          variant === 'inline' ? 'p-0' : 'p-0.5'
        }`}
      >
        <GlassRatingCrest
          level={rating.level}
          size={variant === 'inline' ? 'inline' : 'sm'}
          uid={safeUid}
        />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        ReactDOM.createPortal(
          <div
            className="fixed inset-0 z-[10000] flex items-center justify-center overflow-hidden bg-black/75 p-4 backdrop-blur-md animate-backdrop-in"
            onClick={() => setOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Рейтинг звёзд Telegram"
              className="relative max-h-[min(90dvh,680px)] w-full max-w-[348px] overflow-y-auto overscroll-contain rounded-[28px] border border-white/[0.15] bg-[linear-gradient(165deg,rgba(30,32,39,0.92)_0%,rgba(12,13,18,0.95)_100%)] p-5 text-center shadow-[0_28px_80px_rgba(0,0,0,0.78),inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-blur-2xl animate-modal-in tg-scroll"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Soft specular top edge inside modal */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/45 to-transparent"
              />

              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Закрыть"
                className="tap-bounce absolute right-3.5 top-3.5 z-20 flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.08] text-white/80 backdrop-blur-md transition-colors hover:bg-white/[0.16] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>

              {/* Hero glass crest */}
              <div className="mx-auto mt-2 flex flex-col items-center">
                <GlassRatingCrest level={rating.level} size="lg" uid={safeUid} />

                <h3 className="mt-3 px-6 text-[19px] font-bold tracking-tight text-white">
                  {isNegative
                    ? 'Отрицательный рейтинг'
                    : `Уровень ${rating.level}`}
                </h3>
                {ownerName && (
                  <p className="mt-0.5 max-w-[260px] truncate text-[12.5px] text-white/55">
                    {ownerName}
                  </p>
                )}
              </div>

              {/* Current score glass pill */}
              <div className="mt-4 inline-flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-full border border-white/[0.16] bg-white/[0.07] px-4 py-1.5 text-[13px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-md">
                <Star
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isNegative
                      ? 'text-rose-300'
                      : 'fill-white/90 text-white'
                  }`}
                />
                <span className="font-mono-num tabular-nums">{formatNum(rating.stars)}</span>
                <span className="text-[11.5px] font-normal text-white/60">
                  очков рейтинга
                </span>
              </div>

              {/* Progress to next level */}
              {!isNegative && (
                <div className="mt-4 rounded-2xl border border-white/[0.1] bg-white/[0.045] p-3.5 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-medium text-white/85">
                    <span>Уровень {rating.level}</span>
                    {hasNextLevel ? (
                      <span className="inline-flex items-center gap-1 text-white/55">
                        <ArrowRight className="h-3 w-3 shrink-0" />
                        <span>Уровень {rating.level + 1}</span>
                      </span>
                    ) : (
                      <span className="text-white/85">Макс. уровень</span>
                    )}
                  </div>

                  <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full border border-white/[0.08] bg-black/45 p-[1px]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-white/95 via-zinc-200/90 to-zinc-400/75 shadow-[0_0_12px_rgba(255,255,255,0.35)] transition-all duration-300"
                      style={{width: `${Math.max(progressPct, earnedInLevel > 0 ? 5 : 0)}%`}}
                    />
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2 font-mono-num text-[11px] tabular-nums text-white/55">
                    <span className="truncate">{formatNum(rating.currentLevelStars)} ★</span>
                    {hasNextLevel && (
                      <span className="truncate text-right">{formatNum(rating.nextLevelStars!)} ★</span>
                    )}
                  </div>

                  {hasNextLevel && (
                    <div className="mt-2 border-t border-white/[0.07] pt-2 text-center text-[11.5px] text-white/60">
                      До следующего уровня:{' '}
                      <span className="font-mono-num font-semibold tabular-nums text-white">
                        {formatNum(remainingStars)} ★
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Pending rating update (self only, directly from Telegram UserFull) */}
              {isSelf && pendingRating && (
                <div className="mt-3 flex items-start gap-2.5 rounded-2xl border border-amber-300/25 bg-amber-400/[0.08] p-3 text-left">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-200" />
                  <div className="min-w-0 flex-1 text-[12px] leading-snug text-amber-50/95 break-words">
                    <div className="font-semibold">
                      Ожидается обновление
                      {pendingRatingDate ? ` · ${formatPendingDate(pendingRatingDate)}` : ''}
                    </div>
                    <div className="mt-0.5 text-amber-100/70">
                      Уровень {pendingRating.level} ({formatNum(pendingRating.stars)} ★)
                    </div>
                  </div>
                </div>
              )}

              {/* Rules card */}
              <div className="mt-3 space-y-2.5 rounded-2xl border border-white/[0.09] bg-white/[0.03] p-3.5 text-left text-[12px] leading-relaxed text-white/70">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.06] text-white/90">
                    <Gift className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1 break-words">
                    <strong className="font-semibold text-white/95">Подарки и покупки у Telegram</strong>{' '}
                    — повышают звёздный рейтинг аккаунта.
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.06] text-white/90">
                    <TrendingUp className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1 break-words">
                    <strong className="font-semibold text-white/95">Активность со звёздами</strong>{' '}
                    — учитываются покупки, подарки друзьям, реакции и платные сообщения.
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.06] text-white/90">
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1 break-words">
                    Возврат средств или конвертация подаренных подарков обратно в звёзды могут снижать рейтинг.
                  </span>
                </div>
              </div>

              {/* Actions */}
              <div className="mt-4 flex flex-col gap-2">
                {isSelf && onOpenStars && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('medium');
                      setOpen(false);
                      onOpenStars();
                    }}
                    className="tap-bounce flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-white/40 bg-[linear-gradient(180deg,rgba(255,255,255,0.96)_0%,rgba(220,224,232,0.88)_100%)] text-[13.5px] font-semibold text-[#0B0C10] shadow-[0_8px_24px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.9)] transition-all hover:brightness-105 cursor-pointer"
                  >
                    <Star className="h-4 w-4 fill-[#0B0C10]" />
                    <span>Открыть звёзды и подарки</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="tap-bounce flex h-10 w-full items-center justify-center rounded-2xl border border-white/[0.12] bg-white/[0.07] text-[13px] font-medium text-white/85 backdrop-blur-md transition-colors hover:bg-white/[0.12] hover:text-white cursor-pointer"
                >
                  Понятно
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
