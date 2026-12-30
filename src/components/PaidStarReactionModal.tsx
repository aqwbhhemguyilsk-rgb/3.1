import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {Check, ChevronRight, ChevronsUpDown, Loader2, X} from 'lucide-react';
import {
  type PaidReactorEntry,
  type ParsedReaction,
} from '../services/reactionsService';
import {telegramService} from '../services/telegramClient';
import {formatCompactCount} from '../utils/timeFormat';
import {hapticImpactLight, hapticSelection} from '../utils/native';
import {Avatar} from './Avatar';

interface PaidStarReactionModalProps {
  chatId: string;
  msgId: number;
  reaction: ParsedReaction;
  onSendStars: (count: number, anonymous: boolean) => Promise<{ok: boolean; error?: string}>;
  onSelectUser: (userId: string, userName: string) => void;
  onNotify?: (text: string) => void;
  onClose: () => void;
}

const SLIDER_STOPS = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500];

function sliderToStars(pos: number): number {
  const clamped = Math.max(0, Math.min(1000, pos));
  const scaled = (clamped / 1000) * (SLIDER_STOPS.length - 1);
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  if (idx >= SLIDER_STOPS.length - 1) return SLIDER_STOPS[SLIDER_STOPS.length - 1];
  const lo = SLIDER_STOPS[idx];
  const hi = SLIDER_STOPS[idx + 1];
  const val = Math.round(lo + (hi - lo) * frac);
  return Math.max(1, Math.min(2500, val));
}

function starsToSlider(stars: number): number {
  const clamped = Math.max(1, Math.min(2500, stars));
  for (let i = 0; i < SLIDER_STOPS.length - 1; i += 1) {
    const lo = SLIDER_STOPS[i];
    const hi = SLIDER_STOPS[i + 1];
    if (clamped >= lo && clamped <= hi) {
      const frac = hi === lo ? 0 : (clamped - lo) / (hi - lo);
      return Math.round(((i + frac) / (SLIDER_STOPS.length - 1)) * 1000);
    }
  }
  return 1000;
}

function pluralizeStarsInstrumental(n: number): string {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return 'звёздами';
  if (last === 1) return 'звездой';
  return 'звёздами';
}

function pluralizeStarsGenitive(n: number): string {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return 'звёзд';
  if (last === 1) return 'звезда';
  if (last >= 2 && last <= 4) return 'звезды';
  return 'звёзд';
}

/** Crisp Telegram 5-point rounded star icon */
const TgStarGlyph: React.FC<{className?: string}> = ({className = 'h-4 w-4'}) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M12 2.2c.46 0 .88.25 1.09.66l2.48 4.86 5.38.86c.45.07.82.39.96.83.14.43.02.91-.3 1.23l-3.84 3.85.84 5.39c.07.45-.11.9-.48 1.17-.37.27-.86.3-1.27.09L12 18.67l-4.86 2.47c-.41.21-.9.18-1.27-.09-.37-.27-.55-.72-.48-1.17l.84-5.39-3.84-3.85c-.32-.32-.44-.8-.3-1.23.14-.44.51-.76.96-.83l5.38-.86 2.48-4.86c.21-.41.63-.66 1.09-.66z" />
  </svg>
);

/** Crisp 4-point sparkle glyph surrounding the floating golden bubble */
const SparkleGlyph: React.FC<{
  className?: string;
  style?: React.CSSProperties;
}> = ({className = '', style}) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={`luna-star-twinkle pointer-events-none select-none ${className}`}
    style={style}
  >
    <path d="M12 1.5l1.85 8.15L22 11.5l-8.15 1.85L12 21.5l-1.85-8.15L2 11.5l8.15-1.85L12 1.5z" />
  </svg>
);

/** Sleek Telegram incognito avatar silhouette for anonymous leaders */
const AnonymousIncognitoAvatar: React.FC = () => (
  <span className="flex h-[64px] w-[64px] items-center justify-center rounded-full bg-[#444447]">
    <svg
      viewBox="0 0 48 48"
      fill="#8E8E93"
      aria-hidden="true"
      className="h-9 w-9"
    >
      {/* Hat brim & crown */}
      <path d="M11 22h26c.8 0 1.4.6 1.4 1.3s-.6 1.3-1.4 1.3H11c-.8 0-1.4-.6-1.4-1.3S10.2 22 11 22z" />
      <path d="M16.2 21l2.1-8.2c.3-1.1 1.4-1.8 2.5-1.5l3.2.8 3.2-.8c1.1-.3 2.2.4 2.5 1.5L31.8 21H16.2z" />
      {/* Glasses */}
      <circle cx="17.8" cy="30.8" r="5" />
      <circle cx="30.2" cy="30.8" r="5" />
      <rect x="22" y="29.4" width="4" height="2.6" rx="1" />
    </svg>
  </span>
);

const BUBBLE_SPARKLES = [
  {x: -44, y: -22, size: 12, color: '#FFD60A', dur: '1.7s', delay: '0s'},
  {x: -24, y: -36, size: 9, color: '#FF9F0A', dur: '2.1s', delay: '0.35s'},
  {x: 6, y: -38, size: 11, color: '#FFE066', dur: '1.5s', delay: '0.7s'},
  {x: 34, y: -28, size: 10, color: '#FFB800', dur: '1.9s', delay: '0.2s'},
  {x: 52, y: -12, size: 12, color: '#FFD60A', dur: '1.6s', delay: '0.55s'},
  {x: -54, y: 2, size: 10, color: '#FFA000', dur: '2.0s', delay: '0.9s'},
  {x: 54, y: 12, size: 9, color: '#FFE066', dur: '1.8s', delay: '1.1s'},
  {x: -36, y: 24, size: 11, color: '#FFC433', dur: '1.65s', delay: '0.45s'},
  {x: 24, y: 22, size: 10, color: '#FF9F0A', dur: '2.2s', delay: '0.15s'},
  {x: -8, y: 28, size: 8, color: '#FFE066', dur: '1.45s', delay: '0.8s'},
  {x: 42, y: -4, size: 7, color: '#FFFFFF', dur: '1.55s', delay: '0.6s'},
  {x: -14, y: -24, size: 7, color: '#FFFFFF', dur: '1.75s', delay: '1.0s'},
];

export const PaidStarReactionModal: React.FC<PaidStarReactionModalProps> = ({
  chatId,
  msgId,
  reaction,
  onSendStars,
  onSelectUser,
  onNotify,
  onClose,
}) => {
  const cachedMe = useMemo(() => telegramService.getCachedMe(), []);
  const myDisplayName = useMemo(() => {
    if (!cachedMe) return 'Вашего аккаунта';
    const full = [cachedMe.firstName, cachedMe.lastName]
      .filter(Boolean)
      .join(' ')
      .trim();
    return full || cachedMe.username || 'Вашего аккаунта';
  }, [cachedMe]);

  const [amount, setAmount] = useState(50);
  const [anonymous, setAnonymous] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [loadingLeaders, setLoadingLeaders] = useState(true);
  const [leaders, setLeaders] = useState<PaidReactorEntry[]>(
    () => reaction.topReactors ?? []
  );
  const [totalStars, setTotalStars] = useState(reaction.count);
  const [mySentCount, setMySentCount] = useState(0);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const trackRef = useRef<HTMLDivElement>(null);
  const [trackWidth, setTrackWidth] = useState(320);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const measure = () => {
      setTrackWidth(Math.max(120, el.clientWidth));
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    return undefined;
  }, []);

  const loadData = useCallback(async () => {
    setLoadingLeaders(true);
    try {
      const [board, bal] = await Promise.all([
        telegramService.getPaidReactionTopSenders(chatId, msgId),
        telegramService.getStarsBalance(),
      ]);
      setLeaders(board.reactors);
      if (board.totalStars > 0) {
        setTotalStars(board.totalStars);
      }
      setMySentCount(board.myCount);
      if (board.myCount > 0) {
        setAnonymous(board.myAnonymous);
      }
      if (typeof bal === 'number') {
        setBalance(bal);
      }
    } catch {
      // keep existing optimistic snapshot
    } finally {
      setLoadingLeaders(false);
    }
  }, [chatId, msgId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, sending]);

  const sliderPos = useMemo(() => starsToSlider(amount), [amount]);
  const norm = Math.max(0, Math.min(1, sliderPos / 1000));
  const thumbSize = 30;
  const trackPad = 2;
  const usableTrack = Math.max(1, trackWidth - thumbSize - trackPad * 2);
  const thumbCenterPx = trackPad + thumbSize / 2 + norm * usableTrack;
  const fillWidthPx = thumbCenterPx + thumbSize / 2 + trackPad;

  // Keep speech bubble centered above thumb without overflowing the card
  const bubbleHalf = 42;
  const bubbleLeftPx = Math.max(
    bubbleHalf,
    Math.min(trackWidth - bubbleHalf, thumbCenterPx)
  );
  const arrowOffsetPx = Math.max(
    -24,
    Math.min(24, thumbCenterPx - bubbleLeftPx)
  );

  const insufficientBalance = balance !== null && amount > balance;
  const topThreeLeaders = useMemo(() => leaders.slice(0, 3), [leaders]);

  const handleOpenBuyStars = () => {
    hapticSelection();
    window.dispatchEvent(
      new CustomEvent('luna:open-stars', {
        detail: {balance: balance ?? undefined},
      })
    );
    onClose();
  };

  const handleTogglePrivacy = async () => {
    const nextAnon = !anonymous;
    hapticSelection();
    setAnonymous(nextAnon);
    if (mySentCount > 0) {
      setSavingPrivacy(true);
      const res = await telegramService.togglePaidReactionPrivacy(
        chatId,
        msgId,
        nextAnon
      );
      setSavingPrivacy(false);
      if (!res.ok) {
        setAnonymous(!nextAnon);
        onNotify?.(res.error || 'Не удалось обновить видимость');
      } else {
        setLeaders((prev) =>
          prev.map((entry) =>
            entry.my
              ? {
                  ...entry,
                  anonymous: nextAnon,
                  name: nextAnon
                    ? 'Аноним'
                    : entry.name.replace(/\s*\(анонимно\)$/, '') || myDisplayName,
                }
              : entry
          )
        );
        onNotify?.(
          nextAnon
            ? 'Вы скрыты из списка лидеров'
            : 'Вы снова видны в списке лидеров'
        );
      }
    }
  };

  const handleSend = async () => {
    if (sending) return;
    if (insufficientBalance) {
      handleOpenBuyStars();
      return;
    }
    setSendError(null);
    setSending(true);
    hapticImpactLight();
    const res = await onSendStars(amount, anonymous);
    setSending(false);
    if (!res.ok) {
      setSendError(res.error || 'Не удалось отправить звёзды');
      return;
    }
    setTotalStars((prev) => prev + amount);
    setMySentCount((prev) => prev + amount);
    if (balance !== null) {
      setBalance((prev) => (prev === null ? null : Math.max(0, prev - amount)));
    }
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[145] flex flex-col items-center justify-end sm:justify-center bg-black/58 px-3 pt-[max(14px,env(safe-area-inset-top))] pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur-[3px] animate-backdrop-in"
      onClick={() => {
        if (!sending) onClose();
      }}
    >
      {/* Top floating balance pill (exact Telegram iOS layout) */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          handleOpenBuyStars();
        }}
        className="tap-bounce mb-auto mt-1 sm:mb-5 sm:mt-0 flex flex-col items-center rounded-full border border-white/[0.08] bg-[#242426]/95 px-6 py-2 shadow-[0_10px_30px_rgba(0,0,0,0.52)] backdrop-blur-xl transition-transform active:scale-95 cursor-pointer"
      >
        <div className="flex items-center gap-1 text-[14.5px] leading-tight text-white/95">
          <span>У Вас</span>
          <TgStarGlyph className="h-[15px] w-[15px] text-[#FFB800] drop-shadow-[0_0_8px_rgba(255,184,0,0.45)]" />
          <span className="font-semibold font-mono-num tabular-nums text-white">
            {balance === null ? '…' : formatCompactCount(balance)}
          </span>
        </div>
        <div className="mt-0.5 flex items-center gap-0.5 text-[12.5px] leading-tight text-[#A1A1A6]">
          <span>Купить звёзды</span>
          <ChevronRight className="h-3.5 w-3.5 opacity-80" strokeWidth={2.2} />
        </div>
      </button>

      {/* Main Telegram iOS Star Reaction Card */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Звёздная реакция"
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in flex w-full max-w-[392px] flex-col overflow-hidden rounded-[34px] border border-white/[0.08] bg-[#1C1C1E]/[0.96] px-5 pt-4 pb-5 shadow-[0_28px_80px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl"
      >
        {/* Header row */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            aria-label="Закрыть"
            className="tap-bounce flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full bg-white/[0.09] text-white/90 transition-colors hover:bg-white/[0.15] active:scale-95 cursor-pointer disabled:opacity-50"
          >
            <X className="h-[20px] w-[20px]" strokeWidth={2.1} />
          </button>

          <div className="min-w-0 flex-1 text-center">
            <h2 className="truncate text-[17px] font-semibold leading-tight tracking-[-0.015em] text-white">
              Звёздная реакция
            </h2>
            <p className="mt-0.5 truncate text-[12.5px] leading-tight text-[#8E8E93]">
              от имени {myDisplayName}
            </p>
          </div>

          {/* Send-as profile avatar pill */}
          <button
            type="button"
            onClick={() => {
              hapticSelection();
              onNotify?.(`Отправка от имени ${myDisplayName}`);
            }}
            aria-label="Отправить от имени"
            className="tap-bounce flex h-[42px] shrink-0 items-center gap-1 rounded-full bg-white/[0.09] pl-1 pr-2 transition-colors hover:bg-white/[0.14] cursor-pointer"
          >
            {cachedMe?.id ? (
              <Avatar id={cachedMe.id} title={myDisplayName} size="sm" />
            ) : (
              <span className="flex h-[34px] w-[34px] items-center justify-center rounded-full bg-[#3A3A3C] text-[13px] font-semibold text-white">
                {myDisplayName.charAt(0).toUpperCase()}
              </span>
            )}
            <ChevronsUpDown className="h-3.5 w-3.5 text-white/65" strokeWidth={2.2} />
          </button>
        </div>

        {/* Floating Golden Speech Bubble + Sparkles + Thick Pill Slider */}
        <div className="relative mt-[68px] mb-5 select-none">
          {/* Floating golden tooltip bubble anchored above slider thumb */}
          <div
            className="pointer-events-none absolute bottom-[48px] z-20"
            style={{
              left: `${bubbleLeftPx}px`,
              transform: `translateX(-50%) scale(${dragging ? 1.07 : 1})`,
              transition: dragging
                ? 'transform 120ms cubic-bezier(0.22, 1, 0.36, 1)'
                : 'left 110ms ease-out, transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            {/* Orbiting golden sparkles */}
            {BUBBLE_SPARKLES.map((sp, i) => (
              <SparkleGlyph
                key={i}
                className="absolute"
                style={
                  {
                    width: `${sp.size}px`,
                    height: `${sp.size}px`,
                    color: sp.color,
                    left: `calc(50% + ${sp.x}px)`,
                    top: `calc(50% + ${sp.y}px)`,
                    '--tw-dur': sp.dur,
                    '--tw-delay': sp.delay,
                    filter: 'drop-shadow(0 0 4px rgba(255, 208, 40, 0.7))',
                  } as React.CSSProperties
                }
              />
            ))}

            {/* Speech bubble pill */}
            <div className="relative flex h-[48px] min-w-[92px] items-center justify-center gap-1 rounded-full bg-gradient-to-b from-[#FFD23F] via-[#FFB91A] to-[#FF9D0A] px-4 shadow-[0_8px_28px_rgba(255,159,10,0.46),inset_0_1px_0_rgba(255,255,255,0.45)]">
              <TgStarGlyph className="h-[22px] w-[22px] text-white drop-shadow-[0_1px_2px_rgba(180,90,0,0.28)]" />
              <span className="font-mono-num tabular-nums text-[23px] font-bold leading-none tracking-[-0.02em] text-white drop-shadow-[0_1px_2px_rgba(180,90,0,0.22)]">
                {amount}
              </span>

              {/* Downward pointer arrow */}
              <span
                aria-hidden="true"
                className="absolute -bottom-[6px] h-3.5 w-3.5 rotate-45 rounded-[2px] bg-[#FF9D0A]"
                style={{
                  left: `calc(50% + ${arrowOffsetPx}px - 7px)`,
                }}
              />
            </div>
          </div>

          {/* Thick pill slider track */}
          <div
            ref={trackRef}
            className="relative h-[34px] w-full overflow-hidden rounded-full bg-[#3A3A3C]"
          >
            {/* Golden-orange filled progress capsule */}
            <div
              className="pointer-events-none absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#FFCC29] via-[#FFB516] to-[#FF9800] shadow-[0_0_20px_rgba(255,160,0,0.35)]"
              style={{
                width: `${Math.min(trackWidth, Math.max(thumbSize + trackPad * 2, fillWidthPx))}px`,
              }}
            >
              {/* Subtle drifting sparkles inside the filled track */}
              <span
                className="luna-star-drift pointer-events-none absolute right-9 top-2 h-1.5 w-1.5 rounded-full bg-white/85"
                style={{'--dr-dur': '1.4s', '--dr-delay': '0s'} as React.CSSProperties}
              />
              <span
                className="luna-star-drift pointer-events-none absolute right-14 bottom-2 h-1 w-1 rounded-full bg-yellow-100/80"
                style={{'--dr-dur': '1.8s', '--dr-delay': '0.5s'} as React.CSSProperties}
              />
              <span
                className="luna-star-drift pointer-events-none absolute right-11 top-3.5 h-1 w-1 rounded-full bg-white/70"
                style={{'--dr-dur': '1.55s', '--dr-delay': '0.9s'} as React.CSSProperties}
              />
            </div>

            {/* "ЛИДЕР" uppercase label inside the track */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[13px] font-bold uppercase tracking-[0.04em] text-white/75"
              style={{
                opacity: norm < 0.09 ? 0.45 : 0.88,
                transition: 'opacity 140ms ease',
              }}
            >
              ЛИДЕР
            </span>

            {/* White glowing circular thumb */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-[2px] h-[30px] w-[30px] rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.32),0_0_16px_rgba(255,214,10,0.55)]"
              style={{
                left: `${trackPad + norm * usableTrack}px`,
                transform: dragging ? 'scale(1.06)' : 'scale(1)',
                transition: dragging ? 'none' : 'transform 160ms ease',
              }}
            />

            {/* Accessible native range input overlay */}
            <input
              type="range"
              min={0}
              max={1000}
              step={1}
              value={sliderPos}
              aria-label="Количество звёзд"
              onPointerDown={() => setDragging(true)}
              onPointerUp={() => setDragging(false)}
              onPointerCancel={() => setDragging(false)}
              onBlur={() => setDragging(false)}
              onChange={(e) => {
                setSendError(null);
                setAmount(sliderToStars(Number(e.target.value)));
              }}
              className="luna-star-range absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
            />
          </div>
        </div>

        {/* Status text line */}
        <p className="text-center text-[15px] leading-snug text-white/95">
          {mySentCount > 0 ? (
            <>
              Вы поддержали публикацию{' '}
              <span className="font-semibold font-mono-num tabular-nums">
                {mySentCount} {pluralizeStarsInstrumental(mySentCount)}
              </span>
              .
            </>
          ) : totalStars > 0 ? (
            <>
              Всего поддержали на{' '}
              <span className="font-semibold font-mono-num tabular-nums">
                {formatCompactCount(totalStars)} {pluralizeStarsGenitive(totalStars)}
              </span>
              .
            </>
          ) : (
            'Поддержите публикацию звёздами.'
          )}
        </p>

        {/* Leaders badge + 3-column avatar row */}
        <div className="mt-6 flex flex-col items-center">
          <div className="rounded-full bg-gradient-to-b from-[#FFC426] to-[#FFA000] px-5 py-1.5 text-[14px] font-semibold leading-tight text-white shadow-[0_4px_14px_rgba(255,160,0,0.34)]">
            Лидеры
          </div>

          <div className="mt-5 w-full">
            {loadingLeaders && topThreeLeaders.length === 0 ? (
              <div className="flex h-[96px] items-center justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-[#FFB800]" />
              </div>
            ) : topThreeLeaders.length === 0 ? (
              <div className="flex h-[92px] items-center justify-center text-center text-[13.5px] text-[#8E8E93]">
                Список лидеров пока пуст — станьте первым
              </div>
            ) : (
              <div
                className={`mx-auto grid gap-3 ${
                  topThreeLeaders.length === 1
                    ? 'max-w-[120px] grid-cols-1'
                    : topThreeLeaders.length === 2
                      ? 'max-w-[230px] grid-cols-2'
                      : 'grid-cols-3'
                }`}
              >
                {topThreeLeaders.map((entry, idx) => {
                  const isAnon = Boolean(entry.anonymous || !entry.id);
                  const displayName = isAnon
                    ? entry.my
                      ? 'Вы'
                      : 'Аноним'
                    : entry.name;
                  const canOpen = Boolean(entry.id && !entry.anonymous);

                  const inner = (
                    <div className="flex flex-col items-center">
                      <div className="relative">
                        {isAnon ? (
                          <AnonymousIncognitoAvatar />
                        ) : (
                          <div className="h-[64px] w-[64px] overflow-hidden rounded-full bg-[#3A3A3C] ring-1 ring-white/[0.08]">
                            <Avatar id={entry.id!} title={displayName} fill />
                          </div>
                        )}
                        <span className="absolute -bottom-1.5 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-full border-2 border-[#1C1C1E] bg-gradient-to-b from-[#FFC426] to-[#F59E0B] px-2 py-[1px] font-mono-num tabular-nums text-[11px] font-bold leading-tight text-white shadow-[0_2px_8px_rgba(0,0,0,0.4)]">
                          <TgStarGlyph className="h-[10px] w-[10px] text-white" />
                          <span>{formatCompactCount(entry.count)}</span>
                        </span>
                      </div>
                      <span className="mt-2.5 max-w-[96px] truncate text-center text-[12.5px] font-medium text-white/95">
                        {displayName}
                      </span>
                    </div>
                  );

                  if (canOpen && entry.id) {
                    return (
                      <button
                        key={`${entry.id}-${idx}`}
                        type="button"
                        onClick={() => {
                          hapticSelection();
                          onClose();
                          onSelectUser(entry.id!, displayName);
                        }}
                        className="tap-bounce flex justify-center transition-opacity hover:opacity-90 active:scale-95 cursor-pointer"
                      >
                        {inner}
                      </button>
                    );
                  }

                  return (
                    <div key={`anon-${idx}`} className="flex justify-center">
                      {inner}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* "Показывать меня среди лидеров" circular checkbox row */}
        <button
          type="button"
          role="checkbox"
          aria-checked={!anonymous}
          disabled={savingPrivacy}
          onClick={() => void handleTogglePrivacy()}
          className="tap-bounce mt-7 flex w-full items-center justify-center gap-3 px-2 py-1 text-left transition-opacity hover:opacity-90 cursor-pointer disabled:opacity-60"
        >
          <span
            className={`flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full transition-colors ${
              !anonymous
                ? 'bg-[#A1A1A6] text-white'
                : 'border-[1.75px] border-white/35 bg-transparent text-transparent'
            }`}
          >
            {savingPrivacy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
            ) : (
              <Check className="h-[14px] w-[14px]" strokeWidth={3} />
            )}
          </span>
          <span className="text-[16px] font-normal text-white/95">
            Показывать меня среди лидеров
          </span>
        </button>

        {sendError && (
          <p className="mt-3 rounded-2xl bg-rose-500/18 px-3.5 py-2 text-center text-[12.5px] text-rose-200">
            {sendError}
          </p>
        )}

        {/* Primary send pill button */}
        <button
          type="button"
          disabled={sending}
          onClick={() => void handleSend()}
          className={`tap-bounce mt-6 flex h-[54px] w-full items-center justify-center gap-1.5 rounded-full text-[17px] font-semibold tracking-[-0.01em] transition-all active:scale-[0.985] cursor-pointer disabled:opacity-60 ${
            insufficientBalance
              ? 'bg-[#A6A6AA] text-white/95 hover:bg-[#B2B2B6]'
              : 'bg-gradient-to-b from-[#FFC62B] to-[#FF9500] text-white shadow-[0_8px_26px_rgba(255,159,10,0.4)] hover:brightness-105'
          }`}
        >
          {sending ? (
            <Loader2 className="h-5 w-5 animate-spin text-white" />
          ) : (
            <>
              <span>Отправить</span>
              <TgStarGlyph className="h-[18px] w-[18px] text-white" />
              <span className="font-mono-num tabular-nums">{amount}</span>
            </>
          )}
        </button>

        {/* Terms footer */}
        <p className="mt-4 text-center text-[12.5px] leading-[1.35] text-[#6E6E73]">
          Отправляя звёзды, Вы принимаете{' '}
          <a
            href="https://telegram.org/tos/stars"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#AEAEB2] hover:text-white"
          >
            условия
          </a>
          <br />
          их покупки и использования.
        </p>
      </div>
    </div>,
    document.body
  );
};
