import React, {useEffect, useState} from 'react';
import ReactDOM from 'react-dom';
import QRCode from 'qrcode';
import {Check, Copy, QrCode, X} from 'lucide-react';
import {Api} from 'teleproto';
import bigInt from 'big-integer';
import type {PersonalChannelInfo, UserBirthday} from '../types/telegram';
import {telegramService} from '../services/telegramClient';
import {triggerHaptic} from '../utils/native';
import {Avatar} from './Avatar';
import {BioTextRenderer} from './BioTextRenderer';
import {computeAgeFromBirthday} from './BirthdayRow';

const MONTHS_SHORT_RU = [
  'янв',
  'фев',
  'мар',
  'апр',
  'мая',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
];

const WEEKDAYS_SHORT_RU = ['ВС', 'ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ'];

function pluralRu(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.floor(n));
  const mod100 = abs % 100;
  const mod10 = abs % 10;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

export function formatSubscribersRu(count: number): string {
  return `${count.toLocaleString('ru-RU')} ${pluralRu(
    count,
    'подписчик',
    'подписчика',
    'подписчиков'
  )}`;
}

export function formatMembersRu(count: number): string {
  return `${count.toLocaleString('ru-RU')} ${pluralRu(
    count,
    'участник',
    'участника',
    'участников'
  )}`;
}

export function formatBirthdayShortRu(birthday: UserBirthday): string {
  const monthIdx = Math.max(0, Math.min(11, birthday.month - 1));
  const monthName = MONTHS_SHORT_RU[monthIdx];
  const base = `${birthday.day} ${monthName}`;
  if (!birthday.year || birthday.year <= 0) {
    return base;
  }
  const age = computeAgeFromBirthday(birthday);
  if (age === null) {
    return `${base} ${birthday.year}`;
  }
  return `${base} ${birthday.year} (${age} ${pluralRu(age, 'год', 'года', 'лет')})`;
}

export function formatPhonePretty(raw: string): string {
  const clean = raw.replace(/[^\d+]/g, '');
  if (/^\+380\d{9}$/.test(clean)) {
    return `+380 ${clean.slice(4, 6)} ${clean.slice(6, 9)} ${clean.slice(9, 11)} ${clean.slice(11, 13)}`;
  }
  if (/^\+7\d{10}$/.test(clean)) {
    return `+7 ${clean.slice(2, 5)} ${clean.slice(5, 8)} ${clean.slice(8, 10)} ${clean.slice(10, 12)}`;
  }
  return raw;
}

function formatShortPostDate(unixSec?: number): string {
  if (!unixSec) return '';
  const date = new Date(unixSec * 1000);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'});
  }
  if (diffMs >= 0 && diffMs < 6 * 24 * 60 * 60 * 1000) {
    return WEEKDAYS_SHORT_RU[date.getDay()];
  }
  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getDate()} ${MONTHS_SHORT_RU[date.getMonth()]}`;
  }
  return `${date.getDate()} ${MONTHS_SHORT_RU[date.getMonth()]} ${date.getFullYear()}`;
}

interface ChannelPreviewData {
  previewText: string;
  dateLabel: string;
  participantsCount?: number;
}

const channelPreviewCache = new Map<string, ChannelPreviewData>();

function describeApiMessage(msg: Api.TypeMessage, channelTitle: string): string {
  if (msg instanceof Api.MessageService) {
    const action = msg.action;
    if (action instanceof Api.MessageActionPinMessage) {
      return `${channelTitle} закрепил(а) сообщение`;
    }
    if (action instanceof Api.MessageActionChatEditPhoto) {
      return 'Фотография канала обновлена';
    }
    if (action instanceof Api.MessageActionChatEditTitle) {
      return 'Название канала обновлено';
    }
    return '';
  }
  if (msg instanceof Api.Message) {
    const text = (msg.message || '').trim().replace(/\s+/g, ' ');
    if (text) return text;
    if (msg.media instanceof Api.MessageMediaPhoto) return 'Фотография';
    if (msg.media instanceof Api.MessageMediaDocument) {
      const doc = msg.media.document;
      if (doc instanceof Api.Document) {
        const mime = doc.mimeType || '';
        const isVideo = doc.attributes?.some((a) => a instanceof Api.DocumentAttributeVideo);
        const isAudio = doc.attributes?.some((a) => a instanceof Api.DocumentAttributeAudio);
        const isSticker = doc.attributes?.some((a) => a instanceof Api.DocumentAttributeSticker);
        if (isSticker) return 'Стикер';
        if (isVideo || mime.startsWith('video/')) return 'Видео';
        if (isAudio || mime.startsWith('audio/')) return 'Аудио';
      }
      return 'Файл';
    }
    if (msg.media instanceof Api.MessageMediaPoll) return 'Опрос';
  }
  return '';
}

interface TelegramPersonalChannelCardProps {
  channel: PersonalChannelInfo;
  onOpen: (channel: PersonalChannelInfo) => void;
  className?: string;
}

export const TelegramPersonalChannelCard: React.FC<TelegramPersonalChannelCardProps> = ({
  channel,
  onOpen,
  className = '',
}) => {
  const [preview, setPreview] = useState<ChannelPreviewData | null>(
    () => channelPreviewCache.get(channel.id) ?? null
  );

  useEffect(() => {
    const cached = channelPreviewCache.get(channel.id);
    if (cached) {
      setPreview(cached);
      return;
    }
    const client = telegramService.getRawClient();
    if (!client) return;
    let cancelled = false;
    void (async () => {
      try {
        const target = channel.username ? channel.username : channel.id;
        const entity = await client.getInputEntity(
          target as Parameters<typeof client.getInputEntity>[0]
        );
        const history = await client.invoke(
          new Api.messages.GetHistory({
            peer: entity,
            limit: 1,
            offsetId: 0,
            offsetDate: 0,
            addOffset: 0,
            maxId: 0,
            minId: 0,
            hash: bigInt.zero,
          })
        );
        if (cancelled) return;
        const msgs = (history as {messages?: Api.TypeMessage[]}).messages ?? [];
        const chats = (history as {chats?: Api.TypeChat[]}).chats ?? [];
        const first = msgs[0];
        let participantsCount: number | undefined;
        const chObj = chats.find((c): c is Api.Channel => c instanceof Api.Channel);
        if (chObj && typeof chObj.participantsCount === 'number') {
          participantsCount = chObj.participantsCount;
        }
        const rawText = first ? describeApiMessage(first, channel.title) : '';
        const dateSec = first && 'date' in first ? Number(first.date) : 0;
        const data: ChannelPreviewData = {
          previewText: rawText || (channel.username ? `@${channel.username}` : 'Открыть канал'),
          dateLabel: formatShortPostDate(dateSec),
          participantsCount,
        };
        channelPreviewCache.set(channel.id, data);
        setPreview(data);
      } catch {
        // Silent fallback if channel history is unavailable
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [channel.id, channel.title, channel.username]);

  const subsCount =
    typeof channel.participantsCount === 'number'
      ? channel.participantsCount
      : preview?.participantsCount;
  const subtitle =
    preview?.previewText || (channel.username ? `@${channel.username}` : 'Личный канал');

  return (
    <div className={className}>
      <div className="mb-1.5 flex items-center justify-between px-3 text-[12px] tracking-[0.02em]">
        <span className="luna-tg-section-label font-medium uppercase">Канал</span>
        {typeof subsCount === 'number' && (
          <span className="luna-tg-section-label font-normal">
            {formatSubscribersRu(subsCount)}
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={() => {
          triggerHaptic('light');
          onOpen(channel);
        }}
        className="luna-tg-card tap-bounce flex w-full items-center gap-3 rounded-[20px] px-3.5 py-3 text-left transition-colors cursor-pointer"
      >
        <div className="shrink-0">
          <Avatar id={channel.id} title={channel.title} size="md" showStatus={false} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="luna-tg-value truncate text-[15.5px] font-semibold leading-snug">
              {channel.title}
            </span>
            {preview?.dateLabel && (
              <span className="luna-tg-label shrink-0 text-[12px] font-normal uppercase">
                {preview.dateLabel}
              </span>
            )}
          </div>
          <p className="luna-tg-label mt-0.5 line-clamp-2 text-[14px] leading-[1.3]">
            {subtitle}
          </p>
        </div>
      </button>
    </div>
  );
};

interface UsernameQrModalProps {
  username: string;
  displayName?: string;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

export const UsernameQrModal: React.FC<UsernameQrModalProps> = ({
  username,
  displayName,
  onClose,
  onNotify,
}) => {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const link = `https://t.me/${username}`;

  useEffect(() => {
    let cancelled = false;
    void QRCode.toDataURL(link, {
      width: 480,
      margin: 2,
      color: {
        dark: '#0A0A0D',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [link]);

  const handleCopyLink = () => {
    triggerHaptic('light');
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(link).catch(() => {});
    }
    setCopied(true);
    onNotify?.('Ссылка скопирована');
    window.setTimeout(() => setCopied(false), 1600);
  };

  if (typeof document === 'undefined') return null;

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-backdrop-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`QR-код @${username}`}
        onClick={(e) => e.stopPropagation()}
        className="luna-tg-card w-full max-w-[300px] rounded-[26px] p-5 text-center shadow-2xl animate-modal-in"
      >
        <div className="flex items-center justify-between">
          <span className="luna-tg-value truncate text-[15px] font-semibold">
            {displayName || `@${username}`}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.08] text-white/75 hover:bg-white/[0.14] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mx-auto mt-4 flex h-[220px] w-[220px] items-center justify-center overflow-hidden rounded-[22px] bg-white p-2.5 shadow-lg">
          {qrUrl ? (
            <img src={qrUrl} alt={`QR-код @${username}`} className="h-full w-full object-contain" />
          ) : (
            <div className="h-full w-full animate-pulse rounded-xl bg-black/10" />
          )}
        </div>

        <div className="mt-3.5 text-[15px] font-semibold text-[#7DD3FC]">@{username}</div>

        <button
          type="button"
          onClick={handleCopyLink}
          className="tap-bounce mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-2xl bg-white/[0.1] text-[13.5px] font-medium text-white hover:bg-white/[0.16] cursor-pointer"
        >
          {copied ? <Check className="h-4 w-4 text-[#22C55E]" /> : <Copy className="h-4 w-4" />}
          <span>{copied ? 'Ссылка скопирована' : 'Копировать ссылку'}</span>
        </button>
      </div>
    </div>,
    document.body
  );
};

interface TelegramProfileInfoCardProps {
  phone?: string;
  username?: string;
  birthday?: UserBirthday;
  bio?: string;
  accountId?: string;
  participantsCount?: number;
  isChannel?: boolean;
  isGroup?: boolean;
  displayName?: string;
  copiedField: string | null;
  onCopy: (field: string, value: string) => void;
  onOpenUsername?: (username: string) => void;
  onOpenPhone?: (phone: string) => void;
  onNotify?: (msg: string) => void;
  className?: string;
}

export const TelegramProfileInfoCard: React.FC<TelegramProfileInfoCardProps> = ({
  phone,
  username,
  birthday,
  bio,
  accountId,
  participantsCount,
  isChannel,
  isGroup,
  displayName,
  copiedField,
  onCopy,
  onOpenUsername,
  onOpenPhone,
  onNotify,
  className = '',
}) => {
  const [qrOpen, setQrOpen] = useState(false);

  const hasAny =
    Boolean(phone) ||
    Boolean(username) ||
    Boolean(birthday) ||
    Boolean(bio) ||
    Boolean(accountId) ||
    (typeof participantsCount === 'number' && (isChannel || isGroup));

  if (!hasAny) return null;

  const rows: React.ReactNode[] = [];

  if (phone) {
    rows.push(
      <button
        key="phone"
        type="button"
        onClick={() => onCopy('phone', phone)}
        className="luna-tg-row flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors cursor-pointer"
      >
        <div className="min-w-0 flex-1">
          <div className="luna-tg-label text-[12.5px] font-normal leading-tight">мобильный</div>
          <div className="luna-tg-value mt-0.5 truncate text-[15.5px] font-normal leading-snug tracking-[0.01em]">
            {formatPhonePretty(phone)}
          </div>
        </div>
        {copiedField === 'phone' && (
          <Check className="h-4 w-4 shrink-0 text-[#22C55E]" />
        )}
      </button>
    );
  }

  if (username) {
    rows.push(
      <div
        key="username"
        className="luna-tg-row flex w-full items-center justify-between gap-2 px-4 py-3 transition-colors"
      >
        <button
          type="button"
          onClick={() => onCopy('username', `@${username}`)}
          className="min-w-0 flex-1 text-left cursor-pointer"
        >
          <div className="luna-tg-label text-[12.5px] font-normal leading-tight">
            имя пользователя
          </div>
          <div className="luna-tg-value mt-0.5 truncate text-[15.5px] font-normal leading-snug">
            @{username}
          </div>
        </button>
        <div className="flex shrink-0 items-center gap-1.5">
          {copiedField === 'username' && (
            <Check className="h-4 w-4 shrink-0 text-[#22C55E]" />
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              triggerHaptic('light');
              setQrOpen(true);
            }}
            aria-label="Показать QR-код"
            title="QR-код"
            className="luna-tg-label tap-bounce flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/[0.08] hover:text-white cursor-pointer"
          >
            <QrCode className="h-[19px] w-[19px]" strokeWidth={1.7} />
          </button>
        </div>
      </div>
    );
  }

  if (birthday) {
    rows.push(
      <div key="birthday" className="px-4 py-3 text-left">
        <div className="luna-tg-label text-[12.5px] font-normal leading-tight">день рождения</div>
        <div className="luna-tg-value mt-0.5 truncate text-[15.5px] font-normal leading-snug">
          {formatBirthdayShortRu(birthday)}
        </div>
      </div>
    );
  }

  if (bio) {
    rows.push(
      <div key="bio" className="px-4 py-3 text-left">
        <div className="luna-tg-label text-[12.5px] font-normal leading-tight">о себе</div>
        <div className="luna-tg-value luna-tg-bio mt-0.5 text-[15px] font-normal leading-[1.38] break-words">
          <BioTextRenderer
            text={bio}
            onOpenUsername={(u) => onOpenUsername?.(u)}
            onOpenPhone={onOpenPhone}
          />
        </div>
      </div>
    );
  }

  if (typeof participantsCount === 'number' && (isChannel || isGroup)) {
    rows.push(
      <div key="participants" className="px-4 py-3 text-left">
        <div className="luna-tg-label text-[12.5px] font-normal leading-tight">
          {isChannel ? 'подписчики' : 'участники'}
        </div>
        <div className="luna-tg-value mt-0.5 font-mono-num text-[15.5px] font-normal leading-snug">
          {participantsCount.toLocaleString('ru-RU')}
        </div>
      </div>
    );
  }

  if (accountId) {
    rows.push(
      <button
        key="id"
        type="button"
        onClick={() => onCopy('id', accountId)}
        className="luna-tg-row flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors cursor-pointer"
      >
        <div className="min-w-0 flex-1">
          <div className="luna-tg-label text-[12.5px] font-normal leading-tight">id</div>
          <div className="luna-tg-value mt-0.5 truncate font-mono-num text-[14.5px] font-normal leading-snug">
            {accountId}
          </div>
        </div>
        {copiedField === 'id' ? (
          <Check className="h-4 w-4 shrink-0 text-[#22C55E]" />
        ) : (
          <Copy className="luna-tg-label h-3.5 w-3.5 shrink-0 opacity-65" />
        )}
      </button>
    );
  }

  return (
    <>
      <div className={`luna-tg-card overflow-hidden rounded-[20px] ${className}`}>
        {rows.map((row, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && <div className="luna-tg-divider ml-4 h-px" />}
            {row}
          </React.Fragment>
        ))}
      </div>

      {qrOpen && username && (
        <UsernameQrModal
          username={username}
          displayName={displayName}
          onClose={() => setQrOpen(false)}
          onNotify={onNotify}
        />
      )}
    </>
  );
};
