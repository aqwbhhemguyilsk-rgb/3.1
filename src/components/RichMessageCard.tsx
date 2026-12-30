import React, {useMemo, useState} from 'react';
import {
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Gamepad2,
  Gift,
  Globe,
  History,
  Info,
  ListTodo,
  Lock,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Receipt,
  Sparkles,
  Star,
  Trophy,
  UserRound,
} from 'lucide-react';
import type {RichMessageMedia} from '../types/telegram';
import {openExternalLink} from '../utils/native';
import {telegramService} from '../services/telegramClient';
import {Avatar} from './Avatar';
import {DiceMessage} from './DiceMessage';
import {LocationViewerModal, type LocationViewerData} from './LocationViewerModal';

interface RichMessageCardProps {
  chatId: string;
  messageId: number;
  messageDate?: number;
  media: RichMessageMedia;
  isOutgoing: boolean;
  onNotify?: (text: string) => void;
  onOpenPhone?: (phone: string) => void;
  onOpenContactChat?: (userId: string, name?: string) => void;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/[^0-9a-f]/gi, '');
  const len = Math.floor(clean.length / 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function formatInvoicePrice(currency: string, totalAmount: number): string {
  const code = (currency || '').toUpperCase();
  if (code === 'XTR') {
    return `${totalAmount.toLocaleString('ru-RU')} ⭐`;
  }
  const zeroDecimals = new Set(['JPY', 'KRW', 'VND', 'CLP', 'ISK']);
  const divisor = zeroDecimals.has(code) ? 1 : 100;
  const amount = totalAmount / divisor;
  try {
    return new Intl.NumberFormat('ru-RU', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: divisor === 1 ? 0 : 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(divisor === 1 ? 0 : 2)} ${code}`;
  }
}

function formatShortDate(unixSeconds?: number): string {
  if (!unixSeconds || !Number.isFinite(unixSeconds)) return '';
  try {
    return new Date(unixSeconds * 1000).toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function formatVotesCount(count: number): string {
  const n = Math.max(0, Math.floor(count));
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} голос`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} голоса`;
  return `${n} голосов`;
}

const PollCard: React.FC<{
  chatId: string;
  messageId: number;
  media: Extract<RichMessageMedia, {kind: 'poll'}>;
  onNotify?: (text: string) => void;
}> = React.memo(({chatId, messageId, media, onNotify}) => {
  const [selectedHexes, setSelectedHexes] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const hasVoted = useMemo(
    () => media.options.some((opt) => opt.chosen),
    [media.options]
  );
  const quizResult = useMemo(() => {
    if (!media.quiz || !hasVoted) return null;
    const chosenCorrect = media.options.some((opt) => opt.chosen && opt.correct);
    return chosenCorrect ? 'correct' : 'wrong';
  }, [media.quiz, media.options, hasVoted]);

  const showResults = hasVoted || Boolean(media.closed);
  const totalVoters = Math.max(0, media.totalVoters || 0);
  const canRetract = hasVoted && !media.quiz && !media.closed && !media.revotingDisabled;

  const submitVote = async (optionHexList: string[]) => {
    if (submitting || media.closed) return;
    setSubmitting(true);
    try {
      const ok = await telegramService.votePoll(
        chatId,
        messageId,
        optionHexList.map(hexToBytes)
      );
      if (ok) {
        setSelectedHexes([]);
        onNotify?.(optionHexList.length === 0 ? 'Голос отменён' : 'Голос учтён');
      } else {
        onNotify?.('Не удалось обновить голос');
      }
    } catch {
      onNotify?.('Не удалось обновить голос');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOptionClick = (optHex: string) => {
    if (showResults || submitting) return;
    if (media.multipleChoice) {
      setSelectedHexes((prev) =>
        prev.includes(optHex) ? prev.filter((x) => x !== optHex) : [...prev, optHex]
      );
    } else {
      void submitVote([optHex]);
    }
  };

  return (
    <div className="glass-subcard w-full min-w-[235px] max-w-[330px] rounded-2xl p-3">
      <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-medium text-white/60">
        <span className="inline-flex items-center gap-1.5">
          <BarChart3 className={`h-3.5 w-3.5 shrink-0 ${media.quiz ? 'text-emerald-300' : 'text-white/70'}`} />
          <span>
            {media.quiz
              ? 'Викторина'
              : media.publicVoters
                ? 'Публичный опрос'
                : 'Анонимный опрос'}
            {media.closed ? ' · завершён' : ''}
          </span>
        </span>
        {quizResult && (
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
              quizResult === 'correct'
                ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                : 'bg-rose-500/20 text-rose-200 border border-rose-400/35'
            }`}
          >
            {quizResult === 'correct' ? 'Верно!' : 'Неверно'}
          </span>
        )}
      </div>

      <div className="mb-2.5 text-[14px] font-semibold leading-snug text-white break-words">
        {media.question || 'Опрос'}
      </div>

      <div className="space-y-1.5">
        {media.options.map((opt) => {
          const pct =
            showResults && totalVoters > 0
              ? Math.round((opt.voters / totalVoters) * 100)
              : 0;
          const isPicked = selectedHexes.includes(opt.optionHex);
          const isCorrect = Boolean(opt.correct);
          const isChosen = Boolean(opt.chosen);
          const isWrongChosen = Boolean(media.quiz && isChosen && !isCorrect);

          return (
            <button
              key={opt.optionHex}
              type="button"
              disabled={showResults || submitting}
              onClick={() => handleOptionClick(opt.optionHex)}
              className={`relative flex w-full flex-col overflow-hidden rounded-xl border px-2.5 py-2 text-left transition-colors ${
                isCorrect
                  ? 'border-emerald-400/45 bg-emerald-500/15'
                  : isWrongChosen
                    ? 'border-rose-400/45 bg-rose-500/15'
                    : isChosen || isPicked
                      ? 'border-white/40 bg-white/14'
                      : 'border-white/12 bg-white/[0.04] enabled:cursor-pointer enabled:hover:border-white/25 enabled:hover:bg-white/[0.09]'
              }`}
            >
              {showResults && (
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-300 ${
                    isCorrect
                      ? 'bg-emerald-400/22'
                      : isWrongChosen
                        ? 'bg-rose-400/22'
                        : isChosen
                          ? 'bg-white/20'
                          : 'bg-white/10'
                  }`}
                  style={{width: `${pct > 0 ? Math.max(4, pct) : 0}%`}}
                />
              )}
              <div className="relative z-10 flex items-center justify-between gap-2 text-[13px] text-white">
                <span className="flex min-w-0 items-center gap-2">
                  {showResults ? (
                    isChosen || isCorrect ? (
                      <CheckCircle2
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isCorrect
                            ? 'text-emerald-300'
                            : isWrongChosen
                              ? 'text-rose-300'
                              : 'text-white'
                        }`}
                      />
                    ) : null
                  ) : (
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center border ${
                        media.multipleChoice ? 'rounded-md' : 'rounded-full'
                      } ${
                        isPicked
                          ? 'border-white bg-white text-black'
                          : 'border-white/35'
                      }`}
                    >
                      {isPicked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                    </span>
                  )}
                  <span className="break-words">{opt.text}</span>
                </span>
                {showResults && (
                  <span className="shrink-0 font-mono-num text-[11px] font-medium text-white/85">
                    {pct}%
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {!showResults && media.multipleChoice && selectedHexes.length > 0 && (
        <button
          type="button"
          disabled={submitting}
          onClick={() => void submitVote(selectedHexes)}
          className="mt-2.5 w-full rounded-xl border border-white/25 bg-white/16 py-2 text-[12.5px] font-semibold text-white transition-colors hover:bg-white/24 cursor-pointer disabled:opacity-50"
        >
          {submitting ? 'Отправка…' : 'Проголосовать'}
        </button>
      )}

      {showResults && media.solution && (
        <div className="mt-2 rounded-xl border border-white/12 bg-black/30 px-2.5 py-2 text-[12px] leading-snug text-white/85">
          {media.solution}
        </div>
      )}

      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] font-mono-num text-white/55">
        <span>
          {totalVoters > 0 ? formatVotesCount(totalVoters) : 'Пока нет голосов'}
        </span>
        {canRetract ? (
          <button
            type="button"
            disabled={submitting}
            onClick={() => void submitVote([])}
            className="font-sans text-[11px] font-medium text-sky-300/90 hover:text-sky-200 cursor-pointer disabled:opacity-50"
          >
            Отменить голос
          </button>
        ) : !showResults && media.multipleChoice ? (
          <span className="font-sans">Можно несколько</span>
        ) : null}
      </div>
    </div>
  );
});
PollCard.displayName = 'PollCard';

export const RichMessageCard: React.FC<RichMessageCardProps> = React.memo(
  ({chatId, messageId, messageDate, media, onNotify, onOpenPhone, onOpenContactChat}) => {
    const [copied, setCopied] = useState(false);
    const [openLocation, setOpenLocation] = useState<LocationViewerData | null>(null);

    if (media.kind === 'poll') {
      return (
        <PollCard
          chatId={chatId}
          messageId={messageId}
          media={media}
          onNotify={onNotify}
        />
      );
    }

    if (media.kind === 'dice') {
      return (
        <div className="flex items-center justify-center py-0.5">
          <DiceMessage
            chatId={chatId}
            messageId={messageId}
            emoticon={media.emoticon || '🎲'}
            value={media.value}
            date={messageDate ?? 0}
            size={130}
            onNotify={onNotify}
          />
        </div>
      );
    }

    if (media.kind === 'geo' || media.kind === 'venue') {
      const isVenue = media.kind === 'venue';
      return (
        <>
          <button
            type="button"
            onClick={() =>
              setOpenLocation({
                lat: media.lat,
                lng: media.lng,
                title: isVenue ? media.title : undefined,
                address: isVenue ? media.address : undefined,
                isLive: media.kind === 'geo' ? Boolean(media.isLive) : false,
              })
            }
            className="glass-subcard flex w-full min-w-[215px] max-w-[300px] items-center gap-3 rounded-2xl p-2.5 text-left transition-colors hover:bg-white/[0.08] cursor-pointer"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.08] text-white">
              {media.kind === 'geo' && media.isLive ? (
                <Navigation className="h-5 w-5" />
              ) : (
                <MapPin className="h-5 w-5" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-semibold text-white">
                {isVenue
                  ? media.title || 'Место'
                  : media.isLive
                    ? 'Трансляция геопозиции'
                    : 'Геопозиция'}
              </div>
              <div className="truncate text-[11px] text-white/60">
                {isVenue && media.address
                  ? media.address
                  : `${media.lat.toFixed(5)}, ${media.lng.toFixed(5)}`}
              </div>
              <div className="mt-0.5 text-[10.5px] font-medium text-sky-300/90">
                Нажмите, чтобы открыть карту
              </div>
            </div>
            <MapPin className="h-4 w-4 shrink-0 text-white/45" />
          </button>

          <LocationViewerModal
            location={openLocation}
            onClose={() => setOpenLocation(null)}
            onNotify={onNotify}
          />
        </>
      );
    }

    if (media.kind === 'contact') {
      const fullName =
        [media.firstName, media.lastName].filter(Boolean).join(' ').trim() || 'Контакт';
      const phone = media.phoneNumber?.trim() || '';
      const contactUserId =
        media.userId && media.userId !== '0' ? media.userId : null;
      const canMessage = Boolean(contactUserId && onOpenContactChat);
      const handleOpenChat = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (!contactUserId || !onOpenContactChat) return;
        onOpenContactChat(contactUserId, fullName);
      };
      const copyPhone = async (e: React.MouseEvent) => {
        e.stopPropagation();
        if (!phone) return;
        try {
          await navigator.clipboard.writeText(phone);
          setCopied(true);
          onNotify?.('Номер скопирован');
          window.setTimeout(() => setCopied(false), 1600);
        } catch {
          onNotify?.(phone);
        }
      };

      return (
        <div className="glass-subcard w-full min-w-[225px] max-w-[300px] overflow-hidden rounded-2xl">
          <div className="flex items-center gap-3 p-2.5">
            {contactUserId ? (
              <button
                type="button"
                onClick={canMessage ? handleOpenChat : undefined}
                className={`shrink-0 rounded-full ${canMessage ? 'cursor-pointer' : ''}`}
                aria-label={canMessage ? `Написать ${fullName}` : undefined}
              >
                <Avatar id={contactUserId} title={fullName} size="md" priority="normal" />
              </button>
            ) : (
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] text-white">
                <UserRound className="h-5 w-5" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              {canMessage ? (
                <button
                  type="button"
                  onClick={handleOpenChat}
                  className="block max-w-full truncate text-left text-[13.5px] font-semibold text-white hover:underline cursor-pointer"
                >
                  {fullName}
                </button>
              ) : (
                <div className="truncate text-[13.5px] font-semibold text-white">
                  {fullName}
                </div>
              )}
              {phone && (
                <button
                  type="button"
                  onClick={() => (onOpenPhone ? onOpenPhone(phone) : openExternalLink(`tel:${phone}`))}
                  className="flex items-center gap-1 truncate font-mono-num text-[12px] text-white/70 hover:text-white cursor-pointer"
                >
                  <Phone className="h-3 w-3 shrink-0" />
                  <span>{phone}</span>
                </button>
              )}
            </div>
            {phone && (
              <button
                type="button"
                onClick={copyPhone}
                title="Скопировать номер"
                aria-label="Скопировать номер"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/[0.06] text-white/80 hover:bg-white/[0.12] cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            )}
          </div>
          {canMessage && (
            <button
              type="button"
              onClick={handleOpenChat}
              className="flex h-9 w-full items-center justify-center gap-1.5 border-t border-white/[0.1] bg-white/[0.04] text-[12.5px] font-medium text-[#7DD3FC] transition-colors hover:bg-white/[0.09] active:bg-white/[0.13] cursor-pointer"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>Написать</span>
            </button>
          )}
        </div>
      );
    }

    if (media.kind === 'invoice') {
      const priceLabel = formatInvoicePrice(media.currency, media.totalAmount);
      return (
        <div className="glass-subcard w-full min-w-[220px] max-w-[300px] rounded-2xl p-3">
          <div className="flex items-center justify-between gap-2 text-[11px] text-white/60">
            <span className="inline-flex items-center gap-1">
              <Receipt className="h-3.5 w-3.5" />
              <span>{media.receiptMsgId ? 'Оплаченный счёт' : 'Счёт'}</span>
            </span>
            {media.isTest && <span className="text-amber-300/90">ТЕСТ</span>}
          </div>
          <div className="mt-1 text-[14px] font-semibold text-white">
            {media.title || 'Счёт к оплате'}
          </div>
          {media.description && (
            <div className="mt-0.5 line-clamp-3 text-[12px] leading-snug text-white/70">
              {media.description}
            </div>
          )}
          <div className="mt-2 inline-flex items-center rounded-lg border border-white/15 bg-white/[0.08] px-2.5 py-1 font-mono-num text-[12px] font-semibold text-white">
            {priceLabel}
          </div>
        </div>
      );
    }

    if (media.kind === 'webpage') {
      return (
        <button
          type="button"
          onClick={() => openExternalLink(media.url)}
          className="glass-subcard flex w-full min-w-[210px] max-w-[320px] flex-col rounded-xl border-l-2 border-l-white/45 px-2.5 py-2 text-left transition-colors hover:bg-white/[0.08] cursor-pointer"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-white/60">
            <Globe className="h-3 w-3 shrink-0" />
            <span className="truncate">{media.siteName || media.displayUrl || media.url}</span>
          </div>
          {media.title && (
            <div className="mt-0.5 line-clamp-2 text-[13px] font-semibold leading-snug text-white">
              {media.title}
            </div>
          )}
          {media.description && (
            <div className="mt-0.5 line-clamp-3 text-[12px] leading-snug text-white/70">
              {media.description}
            </div>
          )}
        </button>
      );
    }

    if (media.kind === 'game') {
      return (
        <div className="glass-subcard flex w-full min-w-[210px] max-w-[300px] items-start gap-2.5 rounded-2xl p-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.08] text-white">
            <Gamepad2 className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-white/55">Игра Telegram</div>
            <div className="truncate text-[13px] font-semibold text-white">
              {media.title || 'Игра'}
            </div>
            {media.description && (
              <div className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-white/70">
                {media.description}
              </div>
            )}
          </div>
        </div>
      );
    }

    if (media.kind === 'story') {
      return (
        <div className="glass-subcard flex w-full min-w-[200px] max-w-[280px] items-center gap-2.5 rounded-2xl p-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/[0.09] text-white">
            <History className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold text-white">
              {media.viaMention ? 'Упоминание в истории' : 'История'}
            </div>
            <div className="truncate font-mono-num text-[11px] text-white/55">
              #{media.storyId}
            </div>
          </div>
        </div>
      );
    }

    if (media.kind === 'paidMedia') {
      return (
        <div className="glass-subcard flex w-full min-w-[215px] max-w-[300px] items-center gap-3 rounded-2xl p-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/[0.09] text-white">
            <Lock className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold text-white">Платный контент</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-white/65">
              <Star className="h-3 w-3 text-amber-300" />
              <span className="font-mono-num">
                {media.starsAmount.toLocaleString('ru-RU')} Stars
              </span>
              {media.itemsCount > 0 && <span>· {media.itemsCount} шт.</span>}
            </div>
          </div>
        </div>
      );
    }

    if (media.kind === 'giveaway') {
      const dateStr = formatShortDate(media.untilDate);
      return (
        <div className="glass-subcard w-full min-w-[225px] max-w-[310px] rounded-2xl p-3">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-white/65">
            {media.isResults ? (
              <Trophy className="h-3.5 w-3.5 text-amber-300" />
            ) : (
              <Gift className="h-3.5 w-3.5 text-white/80" />
            )}
            <span>
              {media.isResults ? 'Итоги розыгрыша' : 'Розыгрыш Telegram'}
              {media.refunded ? ' · возвращён' : ''}
            </span>
          </div>
          <div className="mt-1 text-[14px] font-semibold text-white">
            {media.isResults
              ? `Победителей: ${media.winnersCount ?? media.quantity}`
              : media.stars
                ? `${media.stars.toLocaleString('ru-RU')} Stars · ${media.quantity} призов`
                : media.months
                  ? `Telegram Premium (${media.months} мес.) · ${media.quantity} шт.`
                  : `Призов: ${media.quantity}`}
          </div>
          {media.prizeDescription && (
            <div className="mt-1 text-[12px] leading-snug text-white/75">
              {media.prizeDescription}
            </div>
          )}
          {dateStr && (
            <div className="mt-1.5 font-mono-num text-[11px] text-white/50">
              До {dateStr}
            </div>
          )}
        </div>
      );
    }

    if (media.kind === 'todo') {
      return (
        <div className="glass-subcard flex w-full min-w-[210px] max-w-[300px] items-center gap-2.5 rounded-2xl p-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.08] text-white">
            <ListTodo className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold text-white">
              {media.title || 'Список задач'}
            </div>
            <div className="font-mono-num text-[11px] text-white/60">
              {media.itemsCount > 0 ? `Пунктов: ${media.itemsCount}` : 'Чек-лист'}
            </div>
          </div>
        </div>
      );
    }

    // newFormat (MessageMediaUnsupported or future TL types) — never show "Неподдерживаемое сообщение"
    return (
      <div className="glass-subcard flex w-full min-w-[200px] max-w-[300px] items-center gap-2.5 rounded-2xl px-3 py-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.07] text-white/80">
          {media.label.includes('обнов') ? (
            <Sparkles className="h-4 w-4" />
          ) : (
            <Info className="h-4 w-4" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-white/90">{media.label}</div>
          {media.detail && (
            <div className="text-[11px] leading-snug text-white/55">{media.detail}</div>
          )}
        </div>
      </div>
    );
  }
);

RichMessageCard.displayName = 'RichMessageCard';
