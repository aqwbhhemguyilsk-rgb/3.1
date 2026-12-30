import React, {useEffect, useMemo, useState} from 'react';
import {Check, CheckCheck, Download, Loader2} from 'lucide-react';
import type {ChatMessage} from '../types/telegram';
import {telegramService} from '../services/telegramClient';
import {hapticSelection} from '../utils/native';

interface MediaAlbumBubbleProps {
  messages: ChatMessage[];
  showSenderName?: boolean;
  customOutBubbleClass?: string;
  customInBubbleClass?: string;
  onOpenPhoto: (msg: ChatMessage, photoUrl: string) => void;
  onDownloadAlbum: (photos: ChatMessage[]) => void;
  onOpenSenderProfile?: (senderId: string, senderName: string) => void;
}

const formatTime = (unix: number): string => {
  const d = new Date(unix * 1000);
  return d.toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'});
};

interface AlbumTileProps {
  msg: ChatMessage;
  className: string;
  onOpen: (msg: ChatMessage, url: string) => void;
  badgeText?: string;
}

const AlbumTile: React.FC<AlbumTileProps> = ({msg, className, onOpen, badgeText}) => {
  const initialUrl = useMemo(
    () => msg.localPreviewUrl || telegramService.getCachedMessageMediaUrl(msg) || null,
    [msg]
  );
  const [url, setUrl] = useState<string | null>(initialUrl);
  const [loading, setLoading] = useState(!initialUrl);

  useEffect(() => {
    if (msg.localPreviewUrl) {
      setUrl(msg.localPreviewUrl);
      setLoading(false);
      return;
    }
    const cached = telegramService.getCachedMessageMediaUrl(msg);
    if (cached) {
      setUrl(cached);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    telegramService
      .getMessageMediaUrl(msg)
      .then((res) => {
        if (!cancelled) {
          setUrl(res?.url || null);
        }
      })
      .catch(() => {
        if (!cancelled) setUrl(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [msg]);

  const isUploading = typeof msg.uploadProgress === 'number' && msg.uploadProgress < 100;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (isUploading || !url) return;
        hapticSelection();
        onOpen(msg, url);
      }}
      className={`group relative overflow-hidden bg-black/30 cursor-pointer focus:outline-none ${className}`}
      aria-label="Открыть фотографию из альбома"
    >
      {url ? (
        <img
          src={url}
          alt={msg.media?.fileName || 'Фотография'}
          referrerPolicy="no-referrer"
          decoding="async"
          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-white/[0.04] text-white/40">
          {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
        </div>
      )}

      {badgeText && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/48 text-[20px] font-semibold text-white">
          {badgeText}
        </div>
      )}
    </button>
  );
};

export const MediaAlbumBubble: React.FC<MediaAlbumBubbleProps> = ({
  messages,
  showSenderName = false,
  customOutBubbleClass,
  customInBubbleClass,
  onOpenPhoto,
  onDownloadAlbum,
  onOpenSenderProfile,
}) => {
  const first = messages[0];
  const last = messages[messages.length - 1];
  const isOut = Boolean(first.out);

  // Caption may live on the first message (standard) or any item in the group
  const captionMsg = messages.find((m) => m.text && m.text.trim().length > 0) ?? null;
  const caption = captionMsg?.text?.trim() || '';

  const uploadingItem = messages.find(
    (m) => typeof m.uploadProgress === 'number' && m.uploadProgress < 100
  );
  const overallProgress = uploadingItem
    ? Math.round(
        messages.reduce(
          (acc, m) => acc + (typeof m.uploadProgress === 'number' ? m.uploadProgress : 100),
          0
        ) / messages.length
      )
    : null;

  const bubbleCls = isOut
    ? customOutBubbleClass || 'border-white/[0.14] bg-[rgba(18,20,26,0.78)]'
    : customInBubbleClass || 'border-white/[0.12] bg-[rgba(14,16,22,0.78)]';

  const count = messages.length;
  const visible = count > 6 ? messages.slice(0, 6) : messages;
  const extraCount = count > 6 ? count - 6 : 0;

  return (
    <div className={`flex w-full ${isOut ? 'justify-end' : 'justify-start'} px-1 my-1`}>
      <div
        className={`relative w-[min(320px,82vw)] overflow-hidden rounded-[18px] border p-1 shadow-[0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-xl ${bubbleCls}`}
      >
        {/* Sender header for groups */}
        {showSenderName && !isOut && first.senderName && (
          <div className="px-2 pb-1 pt-1">
            {onOpenSenderProfile && first.senderId ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenSenderProfile(first.senderId!, first.senderName || 'Участник');
                }}
                className="text-[12.5px] font-semibold text-[#7DD3FC] hover:underline cursor-pointer"
              >
                {first.senderName}
              </button>
            ) : (
              <span className="text-[12.5px] font-semibold text-[#7DD3FC]">
                {first.senderName}
              </span>
            )}
          </div>
        )}

        {/* Mosaic Grid */}
        <div
          className={`relative overflow-hidden ${
            caption ? 'rounded-t-[14px] rounded-b-[6px]' : 'rounded-[14px]'
          }`}
        >
          {count === 2 && (
            <div className="grid grid-cols-2 gap-[2px]">
              {visible.map((m) => (
                <AlbumTile
                  key={`${m.chatId}-${m.id}`}
                  msg={m}
                  className="aspect-[3/4] w-full"
                  onOpen={onOpenPhoto}
                />
              ))}
            </div>
          )}

          {count === 3 && (
            <div className="grid grid-cols-2 grid-rows-2 gap-[2px] h-[250px]">
              <AlbumTile
                msg={visible[0]}
                className="row-span-2 h-full w-full"
                onOpen={onOpenPhoto}
              />
              <AlbumTile
                msg={visible[1]}
                className="h-full w-full"
                onOpen={onOpenPhoto}
              />
              <AlbumTile
                msg={visible[2]}
                className="h-full w-full"
                onOpen={onOpenPhoto}
              />
            </div>
          )}

          {count === 4 && (
            <div className="grid grid-cols-2 gap-[2px]">
              {visible.map((m) => (
                <AlbumTile
                  key={`${m.chatId}-${m.id}`}
                  msg={m}
                  className="aspect-square w-full"
                  onOpen={onOpenPhoto}
                />
              ))}
            </div>
          )}

          {count >= 5 && (
            <div className="grid grid-cols-3 gap-[2px]">
              {visible.map((m, idx) => (
                <AlbumTile
                  key={`${m.chatId}-${m.id}`}
                  msg={m}
                  className="aspect-square w-full"
                  onOpen={onOpenPhoto}
                  badgeText={extraCount > 0 && idx === visible.length - 1 ? `+${extraCount}` : undefined}
                />
              ))}
            </div>
          )}

          {/* Save All floating glass button */}
          {overallProgress === null && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                hapticSelection();
                onDownloadAlbum(messages);
              }}
              title={`Скачать все (${count})`}
              aria-label={`Скачать все фотографии (${count})`}
              className="absolute right-2 top-2 z-10 flex h-8 items-center gap-1.5 rounded-full border border-white/25 bg-black/55 px-2.5 text-[11px] font-semibold text-white backdrop-blur-md transition hover:bg-black/75 active:scale-95 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{count}</span>
            </button>
          )}

          {/* Uploading overlay */}
          {overallProgress !== null && (
            <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-1.5 bg-black/48 backdrop-blur-[2px]">
              <Loader2 className="h-7 w-7 animate-spin text-white" />
              <span className="rounded-full bg-black/60 px-2.5 py-0.5 text-[11.5px] font-semibold text-white tabular-nums">
                {overallProgress}%
              </span>
            </div>
          )}

          {/* Overlay timestamp pill when no caption */}
          {!caption && (
            <div className="pointer-events-none absolute bottom-1.5 right-1.5 z-10 flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[10.5px] font-medium text-white/95 backdrop-blur-sm">
              <span>{formatTime(last.date)}</span>
              {isOut &&
                (last.isRead ? (
                  <CheckCheck className="h-3.5 w-3.5 text-[#7DD3FC]" />
                ) : (
                  <Check className="h-3.5 w-3.5 text-white/80" />
                ))}
            </div>
          )}
        </div>

        {/* Caption & footer */}
        {caption && (
          <div className="flex items-end justify-between gap-2 px-2 pb-1 pt-1.5">
            <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-[14.5px] leading-[1.35] text-white">
              {caption}
            </p>
            <span className="flex shrink-0 items-center gap-1 pb-0.5 text-[10.5px] text-white/55">
              <span>{formatTime(last.date)}</span>
              {isOut &&
                (last.isRead ? (
                  <CheckCheck className="h-3.5 w-3.5 text-[#7DD3FC]" />
                ) : (
                  <Check className="h-3.5 w-3.5 text-white/60" />
                ))}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
