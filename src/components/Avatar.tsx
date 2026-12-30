import React, {useEffect, useState} from 'react';
import {Bookmark} from 'lucide-react';
import {telegramService} from '../services/telegramClient';
import type {WsDownloadPriority} from '../services/wsDownloadQueue';
import {
  getTelegramAvatarGradientClass,
  getTelegramAvatarInitials,
} from '../utils/avatarFallback';

interface AvatarPreviewPayload {
  entityId: string;
  title: string;
  imageUrl: string;
  originRect?: {left: number; top: number; width: number; height: number};
}

interface AvatarProps {
  id: string;
  title: string;
  isSaved?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  showStatus?: boolean;
  cacheOnly?: boolean;
  /** When true, fetches & plays animated looping muted video avatar if available (keep false in ChatList/compact lists). */
  allowVideo?: boolean;
  priority?: WsDownloadPriority;
  fill?: boolean;
  onPreview?: (info: AvatarPreviewPayload) => void;
}

export const Avatar: React.FC<AvatarProps> = ({
  id,
  title,
  isSaved,
  size = 'md',
  online,
  showStatus = false,
  cacheOnly = false,
  allowVideo = false,
  priority = 'low',
  fill = false,
  onPreview,
}) => {
  const [photoUrl, setPhotoUrl] = useState<string | null>(() =>
    !isSaved && id && id !== 'call'
      ? telegramService.getCachedProfilePhotoUrl(id)
      : null
  );
  const [videoUrl, setVideoUrl] = useState<string | null>(() =>
    allowVideo && !isSaved && id && id !== 'call'
      ? telegramService.getCachedProfileVideoUrl(id)
      : null
  );
  const [videoReady, setVideoReady] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
    if (isSaved || !id || id === 'call') {
      setPhotoUrl(null);
      return;
    }
    let cancelled = false;
    const fetchPhoto = () => {
      telegramService.getProfilePhotoUrl(id, priority).then((url) => {
        if (!cancelled && url) {
          setImgError(false);
          setPhotoUrl(url);
        }
      });
    };
    const unsubscribePhoto = telegramService.onProfilePhotoChange((changedId, url) => {
      if (changedId === id) {
        setImgError(false);
        setPhotoUrl(url);
      }
    });
    const unsubscribeEntity = telegramService.onEntityAvailable((readyId) => {
      if (readyId === id && !cacheOnly) {
        fetchPhoto();
      }
    });
    if (cacheOnly) {
      setPhotoUrl(telegramService.getCachedProfilePhotoUrl(id));
      return () => {
        cancelled = true;
        unsubscribePhoto();
        unsubscribeEntity();
      };
    }
    const cached = telegramService.getCachedProfilePhotoUrl(id);
    setPhotoUrl(cached);
    if (!cached) {
      fetchPhoto();
    }
    return () => {
      cancelled = true;
      unsubscribePhoto();
      unsubscribeEntity();
    };
  }, [id, isSaved, cacheOnly, priority]);

  // Opt-in video avatar loading (only used in Profile, ChatWindow header, etc.)
  useEffect(() => {
    setVideoReady(false);
    setVideoError(false);
    if (!allowVideo || isSaved || !id || id === 'call') {
      setVideoUrl(null);
      return;
    }
    let cancelled = false;
    const cached = telegramService.getCachedProfileVideoUrl(id);
    setVideoUrl(cached);

    const unsubscribeVideo = telegramService.onProfileVideoChange((changedId, nextUrl) => {
      if (changedId === id) {
        setVideoUrl((prev) => {
          if (prev === nextUrl) return prev;
          setVideoReady(false);
          setVideoError(false);
          return nextUrl;
        });
      }
    });

    if (!cacheOnly && !cached) {
      void telegramService.getProfileVideoUrl(id, priority).then((nextUrl) => {
        if (!cancelled && nextUrl) {
          setVideoError(false);
          setVideoUrl(nextUrl);
        }
      });
    }

    return () => {
      cancelled = true;
      unsubscribeVideo();
    };
  }, [allowVideo, id, isSaved, cacheOnly, priority]);

  const sizeClass = fill
    ? 'h-full w-full text-[11px]'
    : size === 'xs'
      ? 'h-7 w-7 text-[10px]'
      : size === 'sm'
        ? 'h-9 w-9 text-xs'
        : size === 'lg'
          ? 'h-12 w-12 text-base'
          : size === 'xl'
            ? 'h-20 w-20 text-2xl'
            : 'h-10 w-10 text-xs';

  const innerBorderClass = fill ? '' : 'border border-white/[0.08]';
  const fallbackBorderClass = fill ? '' : 'border border-white/[0.12]';

  const tone = getTelegramAvatarGradientClass(id, title);
  const shouldPlayVideo = Boolean(allowVideo && videoUrl && !videoError && !isSaved);
  const hasClickablePhoto = Boolean(
    onPreview && ((photoUrl && !imgError) || shouldPlayVideo) && !isSaved
  );
  const isOnline = Boolean(online);
  const shouldRenderStatusDot = !isSaved && (showStatus || isOnline);

  const handlePreviewClick = (e: React.MouseEvent | React.KeyboardEvent) => {
    if (!hasClickablePhoto || !onPreview) return;
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    onPreview({
      entityId: id,
      title,
      imageUrl: photoUrl || '',
      originRect: {
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
      },
    });
  };

  const mediaNode = (
    <span className={`luna-avatar-shape relative block ${sizeClass} overflow-hidden rounded-full ${innerBorderClass}`}>
      {photoUrl && !imgError && (
        <img
          src={photoUrl}
          alt={title}
          decoding="async"
          onError={() => setImgError(true)}
          className="block h-full w-full object-cover object-center"
        />
      )}
      {shouldPlayVideo && (
        <video
          src={videoUrl!}
          poster={photoUrl && !imgError ? photoUrl : undefined}
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          onLoadedData={() => setVideoReady(true)}
          onError={() => setVideoError(true)}
          className={`pointer-events-none absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-200 ${
            videoReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </span>
  );

  return (
    <div className={fill ? 'relative h-full w-full shrink-0' : 'relative shrink-0'}>
      {isSaved ? (
        <div
          className={`luna-avatar-shape ${sizeClass} flex items-center justify-center rounded-full bg-[rgba(14,116,144,0.25)] ${fill ? '' : 'border border-[rgba(56,189,248,0.25)]'} text-[#7DD3FC]`}
        >
          <Bookmark className={size === 'xl' ? 'h-8 w-8' : 'h-4 w-4'} />
        </div>
      ) : (photoUrl && !imgError) || shouldPlayVideo ? (
        hasClickablePhoto ? (
          <span
            role="button"
            tabIndex={0}
            aria-label={`Открыть аватарку: ${title}`}
            onClick={handlePreviewClick}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handlePreviewClick(e);
              }
            }}
            className="luna-avatar-shape block h-full w-full rounded-full cursor-pointer transition-transform duration-150 hover:scale-105 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(255,255,255,0.45)]"
          >
            {mediaNode}
          </span>
        ) : (
          mediaNode
        )
      ) : (
        <div
          className={`luna-avatar-shape ${sizeClass} flex select-none items-center justify-center rounded-full ${fallbackBorderClass} ${tone} font-semibold tracking-tight text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.16)]`}
        >
          {getTelegramAvatarInitials(title)}
        </div>
      )}

      {shouldRenderStatusDot && (
        <span
          role="status"
          aria-label={isOnline ? 'В сети' : 'Не в сети'}
          className={`online-glass-dot ${isOnline ? 'is-online' : 'is-offline'} ${
            size === 'xl' ? 'online-glass-dot--xl' : ''
          }`}
        />
      )}
    </div>
  );
};
