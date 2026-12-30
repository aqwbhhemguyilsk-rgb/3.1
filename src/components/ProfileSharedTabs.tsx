import React, {useCallback, useEffect, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Forward,
  Ghost,
  Globe,
  Image as ImageIcon,
  Loader2,
  Mic,
  MoreVertical,
  Pause,
  Play,
  RotateCw,
  Sparkles,
  User as UserIcon,
  Video,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {StarGiftItem} from '../types/telegram';
import {telegramService} from '../services/telegramClient';
import {
  classifyMessageForTab,
  downloadSharedMediaFull,
  downloadSharedMediaThumb,
  fetchSenderMiniAvatar,
  fetchSharedProfileMedia,
  formatFileSize,
  formatMediaDuration,
  subscribeProfileMediaUpdates,
  type ProfileMediaTab,
  type SharedMediaItem,
} from '../services/profileSharedMediaService';
import {openExternalLink, saveBlobUniversal, triggerHaptic} from '../utils/native';
import {isTelegramInternalUrl, tryOpenTelegramLinkGlobally} from '../services/telegramLinkRouter';
import {StarGiftMedia} from './StarGiftMedia';
import {ZoomableImage} from './ZoomableImage';

interface ProfileSharedTabsProps {
  peerId: string;
  isUser: boolean;
  isBot: boolean;
  isSelf: boolean;
  gifts: StarGiftItem[];
  giftsTotalCount?: number;
  hasMoreGifts?: boolean;
  giftsLoading?: boolean;
  giftsLoadingMore?: boolean;
  onLoadAllGifts?: () => void;
  onShowInChat?: (peerId: string, messageId: number) => void;
  onForwardMessage?: (peerId: string, messageId: number, label?: string) => void;
  onOpenProfile?: (id: string, title?: string) => void;
  onNotify?: (msg: string) => void;
  variant?: 'default' | 'channel-segmented';
}

function formatDateRu(unixSec: number): string {
  if (!unixSec) return '';
  try {
    return new Date(unixSec * 1000).toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

function useItemContextTrigger(
  item: SharedMediaItem,
  onOpenMenu: (item: SharedMediaItem, x: number, y: number) => void
) {
  const timerRef = useRef<number | null>(null);
  const startPosRef = useRef<{x: number; y: number} | null>(null);
  const suppressClickRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPosRef.current = null;
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const onContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      clearTimer();
      triggerHaptic('light');
      onOpenMenu(item, e.clientX, e.clientY);
    },
    [item, onOpenMenu, clearTimer]
  );

  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      const touch = e.touches[0];
      if (!touch) return;
      startPosRef.current = {x: touch.clientX, y: touch.clientY};
      suppressClickRef.current = false;
      clearTimer();
      const tx = touch.clientX;
      const ty = touch.clientY;
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        suppressClickRef.current = true;
        triggerHaptic('medium');
        onOpenMenu(item, tx, ty);
      }, 460);
    },
    [item, onOpenMenu, clearTimer]
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (!startPosRef.current || timerRef.current === null) return;
      const touch = e.touches[0];
      if (!touch) return;
      const dx = touch.clientX - startPosRef.current.x;
      const dy = touch.clientY - startPosRef.current.y;
      if (dx * dx + dy * dy > 100) {
        clearTimer();
      }
    },
    [clearTimer]
  );

  const onTouchEnd = useCallback(() => {
    clearTimer();
  }, [clearTimer]);

  const consumeSuppressedClick = useCallback(() => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return true;
    }
    return false;
  }, []);

  return {
    onContextMenu,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel: onTouchEnd,
    consumeSuppressedClick,
  };
}

const MediaGridCell: React.FC<{
  item: SharedMediaItem;
  onOpen: (item: SharedMediaItem) => void;
  onOpenMenu: (item: SharedMediaItem, x: number, y: number) => void;
}> = React.memo(({item, onOpen, onOpenMenu}) => {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [retryNonce, setRetryNonce] = useState(0);
  const ctx = useItemContextTrigger(item, onOpenMenu);

  useEffect(() => {
    const client = telegramService.getRawClient();
    if (!client) {
      setStatus('error');
      return;
    }
    let cancelled = false;
    setStatus('loading');
    void downloadSharedMediaThumb(client, item.rawMessage, {
      force: retryNonce > 0,
    }).then((url) => {
      if (cancelled) return;
      if (url) {
        setThumbUrl(url);
        setStatus('loaded');
      } else {
        setStatus('error');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [item.rawMessage, retryNonce]);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => {
        if (ctx.consumeSuppressedClick()) return;
        if (status === 'error' && !thumbUrl) {
          setRetryNonce((n) => n + 1);
          return;
        }
        onOpen(item);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(item);
        }
      }}
      onContextMenu={ctx.onContextMenu}
      onTouchStart={ctx.onTouchStart}
      onTouchMove={ctx.onTouchMove}
      onTouchEnd={ctx.onTouchEnd}
      onTouchCancel={ctx.onTouchCancel}
      aria-label={item.kind === 'video' ? 'Открыть видео' : 'Открыть фото'}
      className="relative aspect-square w-full overflow-hidden bg-white/[0.06] cursor-pointer group select-none"
    >
      {thumbUrl ? (
        <img
          src={thumbUrl}
          alt={item.caption || 'Медиа'}
          loading="lazy"
          draggable={false}
          onError={() => {
            setThumbUrl(null);
            setStatus('error');
          }}
          className="h-full w-full object-cover transition-transform duration-200 group-active:scale-95"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-white/[0.04]">
          {item.kind === 'video' ? (
            <Video className="h-5 w-5 text-white/35" />
          ) : status === 'error' ? (
            <>
              <ImageIcon className="h-4 w-4 text-white/35" />
              <span className="text-[10px] text-white/40">Повтор</span>
            </>
          ) : (
            <span className="h-4 w-4 animate-pulse rounded-full bg-white/15" />
          )}
        </div>
      )}

      <button
        type="button"
        aria-label="Меню"
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          triggerHaptic('light');
          onOpenMenu(item, rect.right, rect.bottom + 4);
        }}
        className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/50 text-white/90 backdrop-blur-sm transition-opacity hover:bg-black/75 cursor-pointer"
      >
        <MoreVertical className="h-3.5 w-3.5" />
      </button>

      {item.kind === 'video' && (
        <span className="pointer-events-none absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-[6px] bg-black/60 px-1.5 py-[2px] text-[11px] font-medium leading-none text-white backdrop-blur-[4px]">
          <Play className="h-2.5 w-2.5 fill-white" />
          <span>{formatMediaDuration(item.duration)}</span>
        </span>
      )}
    </div>
  );
});

const GiftCard: React.FC<{
  gift: StarGiftItem;
  onSelect: (gift: StarGiftItem) => void;
}> = React.memo(({gift, onSelect}) => {
  const [senderAvatar, setSenderAvatar] = useState<string | null>(null);

  useEffect(() => {
    if (!gift.fromId) return;
    const client = telegramService.getRawClient();
    if (!client) return;
    let cancelled = false;
    void fetchSenderMiniAvatar(client, gift.fromId).then((url) => {
      if (!cancelled && url) setSenderAvatar(url);
    });
    return () => {
      cancelled = true;
    };
  }, [gift.fromId]);

  const bgStyle = gift.isUnique
    ? {
        backgroundImage: `radial-gradient(circle, ${gift.backdropCenterHex || '#2a2a36'}, ${gift.backdropEdgeHex || '#121218'})`,
      }
    : undefined;

  return (
    <button
      type="button"
      onClick={() => {
        triggerHaptic('light');
        onSelect(gift);
      }}
      style={bgStyle}
      className={`relative flex aspect-square flex-col items-center justify-center rounded-2xl border p-2 transition-transform active:scale-95 cursor-pointer overflow-hidden ${
        gift.isUnique
          ? 'border-white/25'
          : 'border-white/[0.12] bg-white/[0.06] hover:bg-white/[0.09]'
      }`}
    >
      {/* Top-left 22x22 round sender avatar (when non-anonymous) */}
      {gift.fromId && (
        <span
          className="absolute top-2 left-2 z-10 inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/[0.12] shadow-sm"
          title={gift.fromName || 'Отправитель'}
        >
          {senderAvatar ? (
            <img
              src={senderAvatar}
              alt={gift.fromName || 'Отправитель'}
              className="absolute inset-0 block h-full w-full rounded-full object-cover object-center"
            />
          ) : (
            <UserIcon className="h-3.5 w-3.5 text-white/75" />
          )}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/25"
          />
        </span>
      )}

      <div className="h-14 w-14 flex items-center justify-center">
        <StarGiftMedia
          docKey={gift.stickerDocKey}
          imageUrl={gift.imageUrl}
          isVideoSticker={gift.isVideoSticker}
          isTgsSticker={gift.isTgsSticker}
          alt={
            /^подарок(?:\s+в)?\s+telegram$/i.test((gift.title || '').trim())
              ? ''
              : gift.title
          }
          animateTgs={false}
          className="h-full w-full object-contain"
        />
      </div>

      <span className="mt-1 inline-flex items-center gap-0.5 rounded-full bg-black/40 px-1.5 py-[1px] font-mono-num text-[10px] text-white/90 backdrop-blur-sm">
        {gift.isUnique && gift.num ? `#${gift.num}` : `${gift.stars} ★`}
      </span>
    </button>
  );
});

const VoiceMediaRow: React.FC<{
  item: SharedMediaItem;
  onOpenMenu: (item: SharedMediaItem, x: number, y: number) => void;
}> = ({item, onOpenMenu}) => {
  const [srcUrl, setSrcUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const mediaElRef = useRef<HTMLAudioElement | HTMLVideoElement | null>(null);
  const ctx = useItemContextTrigger(item, onOpenMenu);

  const togglePlay = async () => {
    if (ctx.consumeSuppressedClick()) return;
    if (loading) return;
    if (!srcUrl) {
      const client = telegramService.getRawClient();
      if (!client) return;
      setLoading(true);
      const res = await downloadSharedMediaFull(
        client,
        item.rawMessage,
        item.kind === 'round' ? 'video/mp4' : 'audio/ogg'
      );
      setLoading(false);
      if (res) {
        setSrcUrl(res.url);
        setPlaying(true);
      }
      return;
    }
    const el = mediaElRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
      setPlaying(true);
    } else {
      el.pause();
      setPlaying(false);
    }
  };

  useEffect(() => {
    if (srcUrl && playing && mediaElRef.current) {
      void mediaElRef.current.play().catch(() => setPlaying(false));
    }
  }, [srcUrl, playing]);

  return (
    <div
      onContextMenu={ctx.onContextMenu}
      onTouchStart={ctx.onTouchStart}
      onTouchMove={ctx.onTouchMove}
      onTouchEnd={ctx.onTouchEnd}
      onTouchCancel={ctx.onTouchCancel}
      className="glass-subcard flex items-center gap-3 rounded-2xl px-3 py-2.5 select-none"
    >
      <button
        type="button"
        onClick={() => void togglePlay()}
        aria-label={playing ? 'Пауза' : 'Воспроизвести'}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.1] text-white hover:bg-white/[0.18] active:scale-95 cursor-pointer overflow-hidden"
      >
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : playing ? (
          <Pause className="h-4 w-4 fill-white" />
        ) : (
          <Play className="h-4 w-4 translate-x-[1px] fill-white" />
        )}
      </button>

      {item.kind === 'round' && srcUrl && (
        <video
          ref={mediaElRef as React.RefObject<HTMLVideoElement>}
          src={srcUrl}
          playsInline
          className="h-10 w-10 shrink-0 rounded-full object-cover border border-white/20"
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (v.duration > 0) setProgress(v.currentTime / v.duration);
          }}
          onEnded={() => {
            setPlaying(false);
            setProgress(0);
          }}
        />
      )}

      {item.kind === 'voice' && srcUrl && (
        <audio
          ref={mediaElRef as React.RefObject<HTMLAudioElement>}
          src={srcUrl}
          className="hidden"
          onTimeUpdate={(e) => {
            const a = e.currentTarget;
            if (a.duration > 0) setProgress(a.currentTime / a.duration);
          }}
          onEnded={() => {
            setPlaying(false);
            setProgress(0);
          }}
        />
      )}

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[12.5px] font-medium text-[#F3F4F6]">
            {item.kind === 'round' ? 'Видеосообщение' : 'Голосовое сообщение'}
          </span>
          <span className="font-mono-num text-[11px] text-white/55">
            {formatMediaDuration(item.duration)}
          </span>
        </div>
        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.12]">
          <div
            className="h-full rounded-full bg-[#CBD5E1] transition-[width] duration-100"
            style={{width: `${Math.round(progress * 100)}%`}}
          />
        </div>
        <div className="mt-1 text-[10px] text-white/45">{formatDateRu(item.date)}</div>
      </div>

      <button
        type="button"
        aria-label="Меню"
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          triggerHaptic('light');
          onOpenMenu(item, rect.right, rect.bottom + 4);
        }}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/55 hover:bg-white/[0.1] hover:text-white cursor-pointer"
      >
        <MoreVertical className="h-4 w-4" />
      </button>
    </div>
  );
};

const SharedFileRow: React.FC<{
  item: SharedMediaItem;
  onDownload: (item: SharedMediaItem) => void;
  onOpenMenu: (item: SharedMediaItem, x: number, y: number) => void;
}> = React.memo(({item, onDownload, onOpenMenu}) => {
  const ctx = useItemContextTrigger(item, onOpenMenu);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => {
        if (ctx.consumeSuppressedClick()) return;
        onDownload(item);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onDownload(item);
        }
      }}
      onContextMenu={ctx.onContextMenu}
      onTouchStart={ctx.onTouchStart}
      onTouchMove={ctx.onTouchMove}
      onTouchEnd={ctx.onTouchEnd}
      onTouchCancel={ctx.onTouchCancel}
      className="glass-subcard flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-white/[0.09] transition-colors cursor-pointer select-none"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.08] text-white/80">
        <FileText className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium text-[#F3F4F6]">
          {item.fileName || 'Файл'}
        </div>
        <div className="text-[11px] text-white/50">
          {formatFileSize(item.fileSize)} · {formatDateRu(item.date)}
        </div>
      </div>
      <Download className="h-4 w-4 shrink-0 text-white/55" />
      <button
        type="button"
        aria-label="Меню"
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          triggerHaptic('light');
          onOpenMenu(item, rect.right, rect.bottom + 4);
        }}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/55 hover:bg-white/[0.1] hover:text-white cursor-pointer"
      >
        <MoreVertical className="h-4 w-4" />
      </button>
    </div>
  );
});

const SharedLinkRow: React.FC<{
  item: SharedMediaItem;
  onOpenMenu: (item: SharedMediaItem, x: number, y: number) => void;
}> = React.memo(({item, onOpenMenu}) => {
  const ctx = useItemContextTrigger(item, onOpenMenu);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => {
        if (ctx.consumeSuppressedClick()) return;
        if (!item.url) return;
        if (isTelegramInternalUrl(item.url) && tryOpenTelegramLinkGlobally(item.url)) {
          return;
        }
        openExternalLink(item.url);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (!item.url) return;
          if (isTelegramInternalUrl(item.url) && tryOpenTelegramLinkGlobally(item.url)) {
            return;
          }
          openExternalLink(item.url);
        }
      }}
      onContextMenu={ctx.onContextMenu}
      onTouchStart={ctx.onTouchStart}
      onTouchMove={ctx.onTouchMove}
      onTouchEnd={ctx.onTouchEnd}
      onTouchCancel={ctx.onTouchCancel}
      className="glass-subcard flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-white/[0.09] transition-colors cursor-pointer select-none"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.08] text-sky-300">
        <Globe className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium text-[#F3F4F6]">
          {item.linkTitle || item.linkDomain || item.url}
        </div>
        <div className="truncate text-[11px] text-sky-300/80">
          {item.linkDomain || item.url}
        </div>
      </div>
      <button
        type="button"
        aria-label="Меню"
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          triggerHaptic('light');
          onOpenMenu(item, rect.right, rect.bottom + 4);
        }}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/55 hover:bg-white/[0.1] hover:text-white cursor-pointer"
      >
        <MoreVertical className="h-4 w-4" />
      </button>
    </div>
  );
});

const SharedSavedRow: React.FC<{
  item: SharedMediaItem;
  onOpenMenu: (item: SharedMediaItem, x: number, y: number) => void;
}> = React.memo(({item, onOpenMenu}) => {
  const ctx = useItemContextTrigger(item, onOpenMenu);
  return (
    <div
      onContextMenu={ctx.onContextMenu}
      onTouchStart={ctx.onTouchStart}
      onTouchMove={ctx.onTouchMove}
      onTouchEnd={ctx.onTouchEnd}
      onTouchCancel={ctx.onTouchCancel}
      className="glass-subcard flex items-start gap-2.5 rounded-2xl px-3 py-2.5 select-none"
    >
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.08] text-white/75">
        {item.kind === 'voice' || item.kind === 'round' ? (
          <Mic className="h-3.5 w-3.5" />
        ) : item.kind === 'file' ? (
          <FileText className="h-3.5 w-3.5" />
        ) : item.kind === 'link' ? (
          <Globe className="h-3.5 w-3.5" />
        ) : (
          <Bookmark className="h-3.5 w-3.5" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-[12.5px] text-[#E5E7EB]">
          {item.text ||
            item.fileName ||
            item.url ||
            (item.kind === 'photo' ? 'Фото' : item.kind === 'video' ? 'Видео' : 'Сообщение')}
        </p>
        <span className="mt-0.5 block text-[10.5px] text-white/45">
          {formatDateRu(item.date)}
        </span>
      </div>
      <button
        type="button"
        aria-label="Меню"
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          triggerHaptic('light');
          onOpenMenu(item, rect.right, rect.bottom + 4);
        }}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/55 hover:bg-white/[0.1] hover:text-white cursor-pointer"
      >
        <MoreVertical className="h-4 w-4" />
      </button>
    </div>
  );
});

export const ProfileSharedTabs: React.FC<ProfileSharedTabsProps> = ({
  peerId,
  isUser,
  isBot,
  gifts,
  giftsTotalCount,
  hasMoreGifts = false,
  giftsLoading = false,
  giftsLoadingMore = false,
  onLoadAllGifts,
  onShowInChat,
  onForwardMessage,
  onOpenProfile,
  onNotify,
  variant = 'default',
}) => {
  const isChannelSegmented = variant === 'channel-segmented';
  const INITIAL_GIFTS_LIMIT = 6;
  const totalGiftsCount = Math.max(giftsTotalCount ?? 0, gifts.length);
  const [giftsExpanded, setGiftsExpanded] = useState(false);

  useEffect(() => {
    setGiftsExpanded(false);
  }, [peerId]);

  const showGiftsTab =
    !isChannelSegmented && isUser && !isBot && (totalGiftsCount > 0 || giftsLoading);
  const [activeTab, setActiveTab] = useState<ProfileMediaTab>(
    !isChannelSegmented && totalGiftsCount > 0 ? 'gifts' : 'media'
  );

  // Switch to gifts automatically if gifts load and user hasn't picked another tab manually
  const userSelectedTabRef = useRef(false);
  useEffect(() => {
    if (isChannelSegmented) {
      if (activeTab !== 'media' && activeTab !== 'links' && activeTab !== 'gifs') {
        setActiveTab('media');
      }
      return;
    }
    if (!userSelectedTabRef.current && totalGiftsCount > 0) {
      setActiveTab('gifts');
    }
  }, [totalGiftsCount, isChannelSegmented, activeTab]);

  const [tabItems, setTabItems] = useState<Record<Exclude<ProfileMediaTab, 'gifts'>, SharedMediaItem[]>>({
    media: [],
    saved: [],
    files: [],
    links: [],
    voice: [],
    gifs: [],
  });
  const [tabMeta, setTabMeta] = useState<
    Record<
      Exclude<ProfileMediaTab, 'gifts'>,
      {loading: boolean; loaded: boolean; error: boolean; hasMore: boolean; nextOffsetId: number}
    >
  >({
    media: {loading: false, loaded: false, error: false, hasMore: false, nextOffsetId: 0},
    saved: {loading: false, loaded: false, error: false, hasMore: false, nextOffsetId: 0},
    files: {loading: false, loaded: false, error: false, hasMore: false, nextOffsetId: 0},
    links: {loading: false, loaded: false, error: false, hasMore: false, nextOffsetId: 0},
    voice: {loading: false, loaded: false, error: false, hasMore: false, nextOffsetId: 0},
    gifs: {loading: false, loaded: false, error: false, hasMore: false, nextOffsetId: 0},
  });
  const activePeerIdRef = useRef(peerId);
  activePeerIdRef.current = peerId;

  const [selectedGift, setSelectedGift] = useState<StarGiftItem | null>(null);
  const [selectedGiftSenderAvatar, setSelectedGiftSenderAvatar] = useState<string | null>(null);
  const [lightboxItem, setLightboxItem] = useState<SharedMediaItem | null>(null);
  const [lightboxFullUrl, setLightboxFullUrl] = useState<string | null>(null);
  const [lightboxLoading, setLightboxLoading] = useState(false);
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const [lightboxDownloading, setLightboxDownloading] = useState(false);
  const lightboxUrlCacheRef = useRef<Map<number, string>>(new Map());
  const videoSwipeRef = useRef<{x: number; y: number; ts: number; active: boolean} | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    item: SharedMediaItem;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    setLightboxZoom(1);
  }, [lightboxItem?.id]);

  const handleOpenItemMenu = useCallback((item: SharedMediaItem, x: number, y: number) => {
    const menuW = 204;
    const menuH = 148;
    const clampedX = Math.max(12, Math.min(x - menuW + 24, window.innerWidth - menuW - 12));
    const clampedY = Math.max(12, Math.min(y, window.innerHeight - menuH - 12));
    setContextMenu({item, x: clampedX, y: clampedY});
  }, []);

  const handleDownloadLightboxItem = useCallback(
    async (item: SharedMediaItem) => {
      const client = telegramService.getRawClient();
      if (!client) {
        onNotify?.('Нет подключения к Telegram');
        return;
      }
      setLightboxDownloading(true);
      try {
        const fallbackMime =
          item.mimeType || (item.kind === 'video' ? 'video/mp4' : 'image/jpeg');
        const res = await downloadSharedMediaFull(client, item.rawMessage, fallbackMime);
        if (!res?.blob) {
          onNotify?.('Не удалось скачать файл');
          return;
        }
        const ext =
          item.kind === 'video'
            ? 'mp4'
            : res.blob.type.includes('png')
              ? 'png'
              : res.blob.type.includes('webp')
                ? 'webp'
                : 'jpg';
        const fallbackName = `${item.kind === 'video' ? 'video' : 'photo'}_${item.id}.${ext}`;
        const fileName = item.fileName || fallbackName;
        await saveBlobUniversal(res.blob, fileName);
        triggerHaptic('light');
        onNotify?.(`Сохранено: ${fileName}`);
      } catch {
        onNotify?.('Ошибка при скачивании');
      } finally {
        setLightboxDownloading(false);
      }
    },
    [onNotify]
  );

  const handleShowInChat = useCallback(
    (item: SharedMediaItem) => {
      setContextMenu(null);
      setLightboxItem(null);
      triggerHaptic('light');
      onShowInChat?.(item.chatId || peerId, item.id);
    },
    [onShowInChat, peerId]
  );

  // Load sender mini-avatar inside Gift modal
  useEffect(() => {
    if (!selectedGift?.fromId || selectedGift.nameHidden) {
      setSelectedGiftSenderAvatar(null);
      return;
    }
    const cached = telegramService.getCachedProfilePhotoUrl(selectedGift.fromId);
    setSelectedGiftSenderAvatar(cached);
    if (cached) return;
    const client = telegramService.getRawClient();
    if (!client) return;
    let cancelled = false;
    void fetchSenderMiniAvatar(client, selectedGift.fromId).then((url) => {
      if (!cancelled) setSelectedGiftSenderAvatar(url);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedGift]);

  // Reset per-peer cache state when switching profile
  useEffect(() => {
    userSelectedTabRef.current = false;
    setTabItems({media: [], saved: [], files: [], links: [], voice: [], gifs: []});
    setTabMeta({
      media: {loading: false, loaded: false, error: false, hasMore: false, nextOffsetId: 0},
      saved: {loading: false, loaded: false, error: false, hasMore: false, nextOffsetId: 0},
      files: {loading: false, loaded: false, error: false, hasMore: false, nextOffsetId: 0},
      links: {loading: false, loaded: false, error: false, hasMore: false, nextOffsetId: 0},
      voice: {loading: false, loaded: false, error: false, hasMore: false, nextOffsetId: 0},
      gifs: {loading: false, loaded: false, error: false, hasMore: false, nextOffsetId: 0},
    });
    setSelectedGift(null);
    setLightboxItem(null);
    lightboxUrlCacheRef.current.clear();
  }, [peerId]);

  const loadTabPage = useCallback(
    async (tab: Exclude<ProfileMediaTab, 'gifts'>, append = false) => {
      const client = telegramService.getRawClient();
      const requestPeerId = peerId;
      if (!requestPeerId) return;
      if (!client) {
        setTabMeta((prev) => ({
          ...prev,
          [tab]: {...prev[tab], loading: false, loaded: true, error: true},
        }));
        return;
      }
      const currentMeta = tabMeta[tab];
      if (currentMeta.loading) return;
      const offsetId = append ? currentMeta.nextOffsetId : 0;

      setTabMeta((prev) => ({
        ...prev,
        [tab]: {...prev[tab], loading: true, error: false},
      }));

      try {
        const res = await fetchSharedProfileMedia(client, requestPeerId, tab, offsetId);
        if (activePeerIdRef.current !== requestPeerId) return;
        setTabItems((prev) => {
          const existing = append ? prev[tab] : [];
          const seen = new Set(existing.map((i) => i.id));
          const merged = [...existing, ...res.items.filter((i) => !seen.has(i.id))];
          return {...prev, [tab]: merged};
        });
        setTabMeta((prev) => ({
          ...prev,
          [tab]: {
            loading: false,
            loaded: true,
            error: false,
            hasMore: res.hasMore,
            nextOffsetId: res.nextOffsetId,
          },
        }));
      } catch {
        if (activePeerIdRef.current !== requestPeerId) return;
        setTabMeta((prev) => ({
          ...prev,
          [tab]: {...prev[tab], loading: false, loaded: true, error: true},
        }));
      }
    },
    [peerId, tabMeta]
  );

  useEffect(() => {
    if (activeTab === 'gifts') return;
    if (activeTab === 'media' && giftsLoading && !userSelectedTabRef.current) return;
    if (!tabMeta[activeTab].loaded && !tabMeta[activeTab].loading) {
      void loadTabPage(activeTab, false);
    }
  }, [activeTab, giftsLoading, tabMeta, loadTabPage]);

  // Real-time cloud sync via client.addEventHandler (UpdateNewMessage / UpdateDeleteMessages)
  useEffect(() => {
    const client = telegramService.getRawClient();
    if (!client || !peerId) return;
    return subscribeProfileMediaUpdates(client, peerId, {
      onNewMessage: (msg) => {
        (['media', 'files', 'links', 'voice'] as const).forEach((t) => {
          const classified = classifyMessageForTab(msg, peerId, t);
          if (!classified) return;
          setTabItems((prev) => {
            if (prev[t].some((i) => i.id === classified.id)) return prev;
            return {...prev, [t]: [classified, ...prev[t]]};
          });
        });
      },
      onDeleteMessages: (msgIds) => {
        const idSet = new Set(msgIds);
        setTabItems((prev) => ({
          media: prev.media.filter((i) => !idSet.has(i.id)),
          saved: prev.saved.filter((i) => !idSet.has(i.id)),
          files: prev.files.filter((i) => !idSet.has(i.id)),
          links: prev.links.filter((i) => !idSet.has(i.id)),
          voice: prev.voice.filter((i) => !idSet.has(i.id)),
          gifs: prev.gifs.filter((i) => !idSet.has(i.id)),
        }));
      },
    });
  }, [peerId]);

  // Open fullscreen photo/video lightbox and load real full resolution media (cached across swipes)
  const handleOpenLightbox = useCallback(async (item: SharedMediaItem) => {
    setLightboxItem(item);
    const cached = lightboxUrlCacheRef.current.get(item.id);
    if (cached) {
      setLightboxFullUrl(cached);
      setLightboxLoading(false);
      return;
    }
    setLightboxFullUrl(null);
    const client = telegramService.getRawClient();
    if (!client) return;
    setLightboxLoading(true);
    const targetId = item.id;
    const res = await downloadSharedMediaFull(
      client,
      item.rawMessage,
      item.kind === 'video' ? item.mimeType || 'video/mp4' : 'image/jpeg'
    );
    if (res?.url) {
      lightboxUrlCacheRef.current.set(targetId, res.url);
    }
    setLightboxLoading(false);
    setLightboxItem((curr) => {
      if (curr && curr.id === targetId && res?.url) {
        setLightboxFullUrl(res.url);
      }
      return curr;
    });
  }, []);

  // Shared media tab is ordered newest-first: index 0 is newest, length-1 is oldest
  // Swipe LEFT = older (index + 1), Swipe RIGHT = newer (index - 1)
  const lightboxPool = activeTab === 'gifs' ? tabItems.gifs : tabItems.media;
  const lightboxIndex = lightboxItem
    ? lightboxPool.findIndex((i) => i.id === lightboxItem.id)
    : -1;
  const canLightboxOlder = lightboxIndex >= 0 && lightboxIndex < lightboxPool.length - 1;
  const canLightboxNewer = lightboxIndex > 0;

  const handleLightboxOlder = useCallback(() => {
    if (!canLightboxOlder) return;
    const nextItem = lightboxPool[lightboxIndex + 1];
    if (!nextItem) return;
    triggerHaptic('selection');
    void handleOpenLightbox(nextItem);
    if (
      lightboxIndex + 2 >= lightboxPool.length &&
      tabMeta.media.hasMore &&
      !tabMeta.media.loading
    ) {
      void loadTabPage('media', true);
    }
  }, [
    canLightboxOlder,
    lightboxPool,
    lightboxIndex,
    handleOpenLightbox,
    tabMeta.media.hasMore,
    tabMeta.media.loading,
    loadTabPage,
  ]);

  const handleLightboxNewer = useCallback(() => {
    if (!canLightboxNewer) return;
    const prevItem = lightboxPool[lightboxIndex - 1];
    if (!prevItem) return;
    triggerHaptic('selection');
    void handleOpenLightbox(prevItem);
  }, [canLightboxNewer, lightboxPool, lightboxIndex, handleOpenLightbox]);

  const handleDownloadFile = useCallback(
    async (item: SharedMediaItem) => {
      const client = telegramService.getRawClient();
      if (!client) return;
      onNotify?.('Скачивание файла…');
      const res = await downloadSharedMediaFull(
        client,
        item.rawMessage,
        item.mimeType || 'application/octet-stream'
      );
      if (!res) {
        onNotify?.('Не удалось скачать файл');
        return;
      }
      const saved = await saveBlobUniversal(
        res.blob,
        item.fileName || `file_${item.id}`
      );
      onNotify?.(saved.message);
    },
    [onNotify]
  );

  // Close overlays with Escape & navigate lightbox with ArrowLeft (older) / ArrowRight (newer)
  useEffect(() => {
    if (!selectedGift && !lightboxItem && !contextMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        setSelectedGift(null);
        setLightboxItem(null);
      } else if (lightboxItem && !contextMenu && e.key === 'ArrowLeft' && canLightboxOlder) {
        e.preventDefault();
        e.stopPropagation();
        handleLightboxOlder();
      } else if (lightboxItem && !contextMenu && e.key === 'ArrowRight' && canLightboxNewer) {
        e.preventDefault();
        e.stopPropagation();
        handleLightboxNewer();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [
    selectedGift,
    lightboxItem,
    contextMenu,
    canLightboxOlder,
    canLightboxNewer,
    handleLightboxOlder,
    handleLightboxNewer,
  ]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('scroll', close, true);
    return () => window.removeEventListener('scroll', close, true);
  }, [contextMenu]);

  const tabs: Array<{key: ProfileMediaTab; label: string}> = isChannelSegmented
    ? [
        {key: 'media', label: 'Медиа'},
        {key: 'links', label: 'Ссылки'},
        {key: 'gifs', label: 'GIF'},
      ]
    : [
        ...(showGiftsTab
          ? [
              {
                key: 'gifts' as const,
                label: totalGiftsCount > 0 ? `Gifts ${totalGiftsCount}` : 'Gifts',
              },
            ]
          : []),
        {key: 'media', label: 'Media'},
        {key: 'saved', label: 'Saved'},
        {key: 'files', label: 'Files'},
        {key: 'links', label: 'Links'},
        {key: 'voice', label: 'Voice'},
      ];

  const miniGiftPreviews = gifts.slice(0, 3);
  const displayedGifts = giftsExpanded ? gifts : gifts.slice(0, INITIAL_GIFTS_LIMIT);
  const remainingGiftsCount = Math.max(0, totalGiftsCount - displayedGifts.length);
  const showExpandGiftsButton =
    hasMoreGifts || (!giftsExpanded && totalGiftsCount > displayedGifts.length);

  return (
    <div className={isChannelSegmented ? 'mt-5' : 'mt-4'}>
      {/* Telegram-style rounded pill tab bar */}
      {isChannelSegmented ? (
        <div className="flex justify-center">
          <div className="inline-flex items-center rounded-full border border-white/[0.20] bg-white/[0.09] p-1 backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.34),inset_0_-1px_0.5px_rgba(255,255,255,0.08),0_8px_24px_rgba(0,0,0,0.36)]">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    userSelectedTabRef.current = true;
                    setActiveTab(tab.key);
                  }}
                  className={`min-w-[78px] rounded-full px-4 py-1.5 text-[14px] font-medium transition-all cursor-pointer ${
                    isActive
                      ? 'border border-white/[0.22] bg-white/[0.22] text-white shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.44),0_2px_10px_rgba(0,0,0,0.22)]'
                      : 'border border-transparent text-white/70 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="luna-tg-card flex items-center gap-1 overflow-x-auto rounded-[20px] p-1.5 tg-no-scrollbar">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  userSelectedTabRef.current = true;
                  setActiveTab(tab.key);
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-all cursor-pointer ${
                  isActive
                    ? 'bg-white/[0.12] text-[#F5F5F7]'
                    : 'luna-tg-label hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                {tab.key === 'gifts' && miniGiftPreviews.length > 0 && (
                  <span className="inline-flex items-center -space-x-1">
                    {miniGiftPreviews.map((g) => (
                      <span
                        key={g.id}
                        className="inline-flex h-4 w-4 items-center justify-center overflow-hidden rounded-full border border-black/40 bg-white/[0.1]"
                      >
                        <StarGiftMedia
                          docKey={g.stickerDocKey}
                          imageUrl={g.imageUrl}
                          isVideoSticker={g.isVideoSticker}
                          isTgsSticker={g.isTgsSticker}
                          animateTgs={false}
                          className="h-4 w-4 object-contain"
                        />
                      </span>
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Active tab content */}
      <div className="mt-2">
        {activeTab === 'gifts' ? (
          giftsLoading && gifts.length === 0 ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-white/60" />
            </div>
          ) : gifts.length === 0 ? (
            <p className="py-6 text-center text-xs text-white/50">Подарков пока нет</p>
          ) : (
            <div>
              <div className="grid grid-cols-3 gap-2">
                {displayedGifts.map((gift) => (
                  <GiftCard key={gift.id} gift={gift} onSelect={setSelectedGift} />
                ))}
              </div>

              {showExpandGiftsButton && (
                <button
                  type="button"
                  disabled={giftsLoadingMore}
                  onClick={() => {
                    triggerHaptic('light');
                    if (hasMoreGifts && onLoadAllGifts) {
                      onLoadAllGifts();
                    }
                    setGiftsExpanded(true);
                  }}
                  className="dark-glass-btn tap-bounce mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-2xl text-[13px] font-medium text-white/90 disabled:opacity-60 cursor-pointer"
                >
                  {giftsLoadingMore ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-[#7DD3FC]" />
                      <span>Загрузка подарков…</span>
                    </>
                  ) : (
                    <span>
                      {remainingGiftsCount > 0
                        ? `Смотреть остальные (${remainingGiftsCount})`
                        : 'Смотреть остальные'}
                    </span>
                  )}
                </button>
              )}
            </div>
          )
        ) : (
          <>
            {tabMeta[activeTab].loading && tabItems[activeTab].length === 0 ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-white/60" />
              </div>
            ) : tabMeta[activeTab].error && tabItems[activeTab].length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-6">
                <p className="text-center text-xs text-white/55">Не удалось загрузить данные</p>
                <button
                  type="button"
                  onClick={() => void loadTabPage(activeTab, false)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.14] bg-white/[0.08] px-3 py-1.5 text-[11.5px] font-medium text-white/90 hover:bg-white/[0.14] cursor-pointer"
                >
                  <RotateCw className="h-3 w-3" />
                  <span>Повторить</span>
                </button>
              </div>
            ) : tabItems[activeTab].length === 0 ? (
              <p className="py-6 text-center text-xs text-white/50">
                {activeTab === 'media'
                  ? 'Фото и видео пока нет'
                  : activeTab === 'saved'
                    ? 'Сохранённых сообщений нет'
                    : activeTab === 'files'
                      ? 'Файлов пока нет'
                      : activeTab === 'links'
                        ? 'Ссылок пока нет'
                        : activeTab === 'gifs'
                          ? 'GIF пока нет'
                          : 'Голосовых и кружков пока нет'}
              </p>
            ) : activeTab === 'media' ? (
              <div className="grid grid-cols-3 gap-[2px] overflow-hidden rounded-2xl">
                {tabItems.media.map((item) => (
                  <MediaGridCell
                    key={item.id}
                    item={item}
                    onOpen={handleOpenLightbox}
                    onOpenMenu={handleOpenItemMenu}
                  />
                ))}
              </div>
            ) : activeTab === 'gifs' ? (
              <div className="grid grid-cols-3 gap-[2px] overflow-hidden rounded-2xl">
                {tabItems.gifs.map((item) => (
                  <MediaGridCell
                    key={item.id}
                    item={item}
                    onOpen={handleOpenLightbox}
                    onOpenMenu={handleOpenItemMenu}
                  />
                ))}
              </div>
            ) : activeTab === 'files' ? (
              <div className="space-y-1.5">
                {tabItems.files.map((item) => (
                  <SharedFileRow
                    key={item.id}
                    item={item}
                    onDownload={(it) => void handleDownloadFile(it)}
                    onOpenMenu={handleOpenItemMenu}
                  />
                ))}
              </div>
            ) : activeTab === 'links' ? (
              <div className="space-y-1.5">
                {tabItems.links.map((item) => (
                  <SharedLinkRow
                    key={item.id}
                    item={item}
                    onOpenMenu={handleOpenItemMenu}
                  />
                ))}
              </div>
            ) : activeTab === 'voice' ? (
              <div className="space-y-1.5">
                {tabItems.voice.map((item) => (
                  <VoiceMediaRow
                    key={item.id}
                    item={item}
                    onOpenMenu={handleOpenItemMenu}
                  />
                ))}
              </div>
            ) : (
              <div className="space-y-1.5">
                {tabItems.saved.map((item) => (
                  <SharedSavedRow
                    key={item.id}
                    item={item}
                    onOpenMenu={handleOpenItemMenu}
                  />
                ))}
              </div>
            )}

            {tabMeta[activeTab].hasMore && (
              <button
                type="button"
                disabled={tabMeta[activeTab].loading}
                onClick={() => void loadTabPage(activeTab, true)}
                className="mt-2.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-2xl border border-white/[0.12] bg-white/[0.06] text-[12px] font-medium text-white/85 hover:bg-white/[0.1] disabled:opacity-50 cursor-pointer"
              >
                {tabMeta[activeTab].loading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  'Загрузить ещё'
                )}
              </button>
            )}
          </>
        )}
      </div>

      {/* Fullscreen Gift Preview Modal at z-[9999] (read-only for peer profiles, no hide/delete) */}
      {selectedGift &&
        ReactDOM.createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/78 p-4 backdrop-blur-md animate-backdrop-in"
            onClick={() => setSelectedGift(null)}
          >
            <div
              className="glass-card relative w-full max-w-xs overflow-hidden rounded-3xl border border-white/20 bg-[#121620]/95 p-5 text-center shadow-2xl animate-modal-in"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setSelectedGift(null)}
                aria-label="Закрыть"
                className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.1] text-white/80 hover:bg-white/[0.18] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>

              <div
                className={`mx-auto flex h-36 w-36 items-center justify-center rounded-3xl p-3 ${
                  selectedGift.isUnique ? 'border border-white/20' : 'bg-white/[0.06]'
                }`}
                style={
                  selectedGift.isUnique
                    ? {
                        backgroundImage: `radial-gradient(circle, ${selectedGift.backdropCenterHex || '#2a2a36'}, ${selectedGift.backdropEdgeHex || '#121218'})`,
                      }
                    : undefined
                }
              >
                <StarGiftMedia
                  docKey={selectedGift.stickerDocKey}
                  imageUrl={selectedGift.imageUrl}
                  isVideoSticker={selectedGift.isVideoSticker}
                  isTgsSticker={selectedGift.isTgsSticker}
                  alt={
                    /^подарок(?:\s+в)?\s+telegram$/i.test((selectedGift.title || '').trim())
                      ? ''
                      : selectedGift.title
                  }
                  animateTgs={false}
                  className="h-full w-full object-contain"
                />
              </div>

              {(() => {
                const rawTitle = (selectedGift.title || '').trim();
                const hideTitle = !rawTitle || /^подарок(?:\s+в)?\s+telegram$/i.test(rawTitle);
                const numText = selectedGift.isUnique && selectedGift.num ? `#${selectedGift.num}` : '';
                if (hideTitle && !numText) return null;
                return (
                  <h4 className="mt-3 text-[16px] font-semibold text-[#F3F4F6]">
                    {hideTitle ? numText : `${rawTitle}${numText ? ` ${numText}` : ''}`}
                  </h4>
                );
              })()}

              {selectedGift.message && (
                <p className="mt-2 rounded-2xl border border-white/[0.1] bg-white/[0.05] px-3 py-2 text-[12.5px] leading-relaxed text-[#E5E7EB]">
                  {selectedGift.message}
                </p>
              )}

              <div className="mt-3 space-y-1.5 text-left text-[12px]">
                {selectedGift.fromId && !selectedGift.nameHidden ? (
                  <button
                    type="button"
                    onClick={() => {
                      const senderId = selectedGift.fromId!;
                      const senderName = selectedGift.fromName;
                      triggerHaptic('light');
                      setSelectedGift(null);
                      void (async () => {
                        await telegramService.prefetchEntity(senderId);
                        onOpenProfile?.(senderId, senderName);
                      })();
                    }}
                    className="tap-bounce flex w-full items-center justify-between gap-2 rounded-xl bg-white/[0.05] px-3 py-2 text-left transition-colors hover:bg-white/[0.09] active:bg-white/[0.13] cursor-pointer"
                  >
                    <span className="shrink-0 text-white/55">От кого</span>
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-[#7DD3FC]">
                      <span className="relative inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/[0.12]">
                        {selectedGiftSenderAvatar ? (
                          <img
                            src={selectedGiftSenderAvatar}
                            alt=""
                            className="absolute inset-0 block h-full w-full rounded-full object-cover object-center"
                          />
                        ) : (
                          <UserIcon className="h-3.5 w-3.5 text-white/75" />
                        )}
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/25"
                        />
                      </span>
                      <span className="truncate">
                        {selectedGift.fromName || `ID ${selectedGift.fromId}`}
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]/80" />
                    </span>
                  </button>
                ) : (
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] px-3 py-2">
                    <span className="text-white/55">От кого</span>
                    <span className="inline-flex items-center gap-1.5 truncate font-medium text-white/60">
                      <Ghost className="h-3.5 w-3.5 shrink-0 text-white/55" />
                      <span className="truncate">Скрытый отправитель</span>
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between rounded-xl bg-white/[0.05] px-3 py-2">
                  <span className="text-white/55">Дата</span>
                  <span className="text-[#F3F4F6]">{formatDateRu(selectedGift.date)}</span>
                </div>

                <div className="flex items-center justify-between rounded-xl bg-white/[0.05] px-3 py-2">
                  <span className="inline-flex items-center gap-1 text-white/55">
                    <Sparkles className="h-3 w-3 text-amber-300" />
                    Стоимость
                  </span>
                  <span className="font-mono-num font-medium text-[#F3F4F6]">
                    {selectedGift.stars > 0 ? `${selectedGift.stars} ★` : 'Коллекционный'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedGift(null)}
                className="mt-4 flex h-10 w-full items-center justify-center rounded-2xl border border-white/20 bg-white/[0.12] text-[13px] font-medium text-white hover:bg-white/[0.18] active:scale-[0.98] cursor-pointer"
              >
                Закрыть
              </button>
            </div>
          </div>,
          document.body
        )}

      {/* Fullscreen Media Lightbox at z-[9999] */}
      {lightboxItem &&
        ReactDOM.createPortal(
          <div
            className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-black/94 p-3 sm:p-4 backdrop-blur-md animate-backdrop-in"
            onClick={() => setLightboxItem(null)}
          >
            <div
              className="absolute inset-x-3 top-3 sm:inset-x-4 sm:top-4 z-20 flex flex-wrap items-center justify-between gap-2"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-2">
                {lightboxPool.length > 1 && lightboxIndex >= 0 && (
                  <span className="font-mono-num rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-[11.5px] font-medium text-white/90 backdrop-blur-md">
                    {lightboxPool.length - lightboxIndex} / {lightboxPool.length}
                  </span>
                )}
                {lightboxItem.kind !== 'video' && (
                  <div className="flex items-center gap-1 rounded-full border border-white/20 bg-white/10 p-1 backdrop-blur-md">
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxZoom((z) => Math.max(1, Number((z - 0.5).toFixed(2))))
                      }
                      disabled={lightboxZoom <= 1}
                      aria-label="Уменьшить"
                      className="flex h-8 w-8 items-center justify-center rounded-full text-white hover:bg-white/15 disabled:opacity-40 cursor-pointer"
                    >
                      <ZoomOut className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setLightboxZoom((z) => (z > 1 ? 1 : 2))}
                      title="Сбросить или приблизить"
                      className="min-w-[46px] px-1.5 text-center text-[12px] font-medium font-mono-num text-white/90 hover:text-white cursor-pointer"
                    >
                      {Math.round(lightboxZoom * 100)}%
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxZoom((z) => Math.min(4, Number((z + 0.5).toFixed(2))))
                      }
                      disabled={lightboxZoom >= 4}
                      aria-label="Увеличить"
                      className="flex h-8 w-8 items-center justify-center rounded-full text-white hover:bg-white/15 disabled:opacity-40 cursor-pointer"
                    >
                      <ZoomIn className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {onShowInChat && (
                  <button
                    type="button"
                    onClick={() => handleShowInChat(lightboxItem)}
                    aria-label="Показать в чате"
                    title="Показать в чате"
                    className="inline-flex h-9 sm:h-10 items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 text-[12px] sm:text-[13px] font-medium text-white backdrop-blur-md hover:bg-white/20 active:scale-95 cursor-pointer"
                  >
                    <Eye className="h-4 w-4 shrink-0" />
                    <span className="hidden sm:inline">Показать в чате</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={lightboxDownloading}
                  onClick={() => void handleDownloadLightboxItem(lightboxItem)}
                  aria-label="Скачать"
                  title="Скачать"
                  className="inline-flex h-9 sm:h-10 items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 text-[12px] sm:text-[13px] font-medium text-white backdrop-blur-md hover:bg-white/20 active:scale-95 disabled:opacity-50 cursor-pointer"
                >
                  {lightboxDownloading ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4 shrink-0" />
                  )}
                  <span className="hidden sm:inline">Скачать</span>
                </button>
                {onForwardMessage && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      const targetChatId = lightboxItem.chatId || peerId;
                      const label =
                        lightboxItem.caption ||
                        lightboxItem.fileName ||
                        (lightboxItem.kind === 'video' ? 'Видео' : 'Фото');
                      onForwardMessage(targetChatId, lightboxItem.id, label);
                    }}
                    aria-label="Переслать"
                    title="Переслать"
                    className="inline-flex h-9 sm:h-10 items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 text-[12px] sm:text-[13px] font-medium text-white backdrop-blur-md hover:bg-white/20 active:scale-95 cursor-pointer"
                  >
                    <Forward className="h-4 w-4 shrink-0" />
                    <span className="hidden sm:inline">Переслать</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLightboxItem(null)}
                  aria-label="Закрыть просмотр"
                  className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white hover:bg-white/20 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div
              className="relative flex h-[80vh] w-[94vw] items-center justify-center overflow-hidden"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => {
                if (lightboxItem.kind === 'video') {
                  videoSwipeRef.current = {
                    x: e.clientX,
                    y: e.clientY,
                    ts: Date.now(),
                    active: true,
                  };
                }
              }}
              onPointerUp={(e) => {
                const st = videoSwipeRef.current;
                videoSwipeRef.current = null;
                if (!st || !st.active || lightboxItem.kind !== 'video') return;
                const dx = e.clientX - st.x;
                const dy = e.clientY - st.y;
                const dt = Date.now() - st.ts;
                if (Math.abs(dx) < Math.abs(dy) * 1.2) return;
                const passed = Math.abs(dx) > 65 || (Math.abs(dx) > 38 && dt < 260);
                if (!passed) return;
                if (dx < 0 && canLightboxOlder) {
                  handleLightboxOlder();
                } else if (dx > 0 && canLightboxNewer) {
                  handleLightboxNewer();
                }
              }}
            >
              {lightboxPool.length > 1 && canLightboxOlder && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleLightboxOlder();
                  }}
                  aria-label="Предыдущее фото"
                  title="Предыдущее (←)"
                  className="hidden sm:flex absolute left-2 top-1/2 z-20 h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white/90 backdrop-blur-md transition hover:bg-black/65 hover:text-white active:scale-95 cursor-pointer"
                >
                  <ChevronLeft className="h-6 w-6" />
                </button>
              )}

              {lightboxLoading && !lightboxFullUrl ? (
                <Loader2 className="h-8 w-8 animate-spin text-white/80" />
              ) : lightboxFullUrl ? (
                lightboxItem.kind === 'video' ? (
                  <video
                    key={lightboxItem.id}
                    src={lightboxFullUrl}
                    controls
                    autoPlay
                    playsInline
                    className="max-h-[80vh] max-w-[94vw] rounded-2xl"
                  />
                ) : (
                  <ZoomableImage
                    src={lightboxFullUrl}
                    alt={lightboxItem.caption || 'Фото'}
                    scale={lightboxZoom}
                    onScaleChange={setLightboxZoom}
                    onSwipeDownClose={() => setLightboxItem(null)}
                    onSwipeLeft={lightboxPool.length > 1 ? handleLightboxOlder : undefined}
                    onSwipeRight={lightboxPool.length > 1 ? handleLightboxNewer : undefined}
                    canSwipeLeft={canLightboxOlder}
                    canSwipeRight={canLightboxNewer}
                  />
                )
              ) : (
                <p className="text-sm text-white/70">Не удалось загрузить медиафайл</p>
              )}

              {lightboxPool.length > 1 && canLightboxNewer && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleLightboxNewer();
                  }}
                  aria-label="Следующее фото"
                  title="Более новое (→)"
                  className="hidden sm:flex absolute right-2 top-1/2 z-20 h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white/90 backdrop-blur-md transition hover:bg-black/65 hover:text-white active:scale-95 cursor-pointer"
                >
                  <ChevronRight className="h-6 w-6" />
                </button>
              )}
            </div>

            {lightboxItem.caption && (
              <p className="pointer-events-none absolute bottom-5 left-1/2 z-20 max-w-lg -translate-x-1/2 rounded-2xl bg-black/55 px-3.5 py-1.5 text-center text-[13px] text-white/90 backdrop-blur-md">
                {lightboxItem.caption}
              </p>
            )}
          </div>,
          document.body
        )}
      {/* Context Menu Portal */}
      {contextMenu &&
        ReactDOM.createPortal(
          <div
            className="fixed inset-0 z-[10000]"
            onClick={() => setContextMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextMenu(null);
            }}
          >
            <div
              className="fixed min-w-[200px] overflow-hidden rounded-2xl border border-white/20 bg-[rgba(15,20,30,0.88)] p-1.5 shadow-[0_12px_36px_rgba(0,0,0,0.55)] backdrop-blur-xl animate-modal-in"
              style={{left: contextMenu.x, top: contextMenu.y}}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => handleShowInChat(contextMenu.item)}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-[#F3F4F6] hover:bg-white/[0.12] active:bg-white/[0.18] transition-colors cursor-pointer"
              >
                <Eye className="h-4 w-4 text-sky-300" />
                <span>Показать в чате</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  void handleDownloadLightboxItem(target);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-[#F3F4F6] hover:bg-white/[0.12] active:bg-white/[0.18] transition-colors cursor-pointer"
              >
                <Download className="h-4 w-4 text-sky-300" />
                <span>Скачать</span>
              </button>
              {onForwardMessage && (
                <button
                  type="button"
                  onClick={() => {
                    const target = contextMenu.item;
                    setContextMenu(null);
                    onForwardMessage(
                      target.chatId || peerId,
                      target.id,
                      target.caption || target.fileName || (target.kind === 'video' ? 'Видео' : 'Фото')
                    );
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-[#F3F4F6] hover:bg-white/[0.12] active:bg-white/[0.18] transition-colors cursor-pointer"
                >
                  <Forward className="h-4 w-4 text-sky-300" />
                  <span>Переслать</span>
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
