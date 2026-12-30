import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Api} from 'teleproto';
import {Loader2, Play} from 'lucide-react';
import type {ChatMessage} from '../types/telegram';
import {telegramService} from '../services/telegramClient';
import {
  downloadGifPreviewUrl,
  getCachedGifUrl,
  getGifDimensions,
  invalidateGifCacheEntry,
} from '../services/gifService';
import {extractStrippedVideoThumb} from '../services/videoMediaCache';
import {extractStickerThumbDataUrl} from '../services/stickerAnimationService';

interface ChatGifPlayerProps {
  message: ChatMessage;
  doc: Api.Document;
  onDoubleClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
}

/**
 * Telegram-native inline GIF renderer for chat bubbles.
 * Auto-plays silently in an infinite loop with no video player controls,
 * no duration/size overlay, and zero interruption to background audio.
 */
export const ChatGifPlayer: React.FC<ChatGifPlayerProps> = React.memo(
  ({message, doc, onDoubleClick, onClick}) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const pointerDownAtRef = useRef<number>(0);
    const docId = doc.id.toString();
    const isImageGif = doc.mimeType === 'image/gif';

    const {width, height} = useMemo(() => getGifDimensions(doc), [doc]);
    const clampedRatio = Math.max(0.55, Math.min(2.2, width / Math.max(1, height)));

    const rawMsg =
      message.rawMessage instanceof Api.Message ? message.rawMessage : null;

    const [inView, setInView] = useState(false);
    const [mediaUrl, setMediaUrl] = useState<string | null>(
      () =>
        message.localPreviewUrl ||
        message.cachedMediaUrl ||
        getCachedGifUrl(docId)
    );
    const [loading, setLoading] = useState(false);
    const [loadFailed, setLoadFailed] = useState(false);
    const [retryNonce, setRetryNonce] = useState(0);
    const [userPaused, setUserPaused] = useState(false);

    const thumbUrl = useMemo(() => {
      const fromDoc = extractStickerThumbDataUrl(doc);
      if (fromDoc) return fromDoc;
      if (rawMsg) return extractStrippedVideoThumb(rawMsg);
      return null;
    }, [doc, rawMsg]);

    // Track visibility to lazy-download and pause offscreen GIF playback
    useEffect(() => {
      const el = containerRef.current;
      if (!el || typeof IntersectionObserver === 'undefined') {
        setInView(true);
        return;
      }
      const observer = new IntersectionObserver(
        (entries) => {
          setInView(Boolean(entries[0]?.isIntersecting));
        },
        {rootMargin: '160px'}
      );
      observer.observe(el);
      return () => observer.disconnect();
    }, []);

    // Keep in sync with local/cached preview URL updates (skip when retrying fresh download)
    useEffect(() => {
      if (retryNonce > 0) return;
      const direct =
        message.localPreviewUrl ||
        message.cachedMediaUrl ||
        getCachedGifUrl(docId);
      if (direct) {
        setMediaUrl(direct);
        setLoadFailed(false);
      }
    }, [docId, message.localPreviewUrl, message.cachedMediaUrl, retryNonce]);

    // Automatically download GIF into shared RAM + IndexedDB cache once visible
    useEffect(() => {
      if (!inView || mediaUrl || loadFailed) return;
      const client = telegramService.getRawClient();
      if (!client) return;

      let cancelled = false;
      setLoading(true);
      void downloadGifPreviewUrl(client, doc, 'high', retryNonce > 0)
        .then((url) => {
          if (cancelled) return;
          if (url) {
            setMediaUrl(url);
            setLoadFailed(false);
          } else {
            setLoadFailed(true);
          }
        })
        .catch(() => {
          if (!cancelled) setLoadFailed(true);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });

      return () => {
        cancelled = true;
      };
    }, [inView, mediaUrl, loadFailed, doc, retryNonce]);

    // Smoothly auto-pause when scrolled far offscreen, auto-resume when back in view
    useEffect(() => {
      const video = videoRef.current;
      if (!video || !mediaUrl || isImageGif) return;
      if (inView && !userPaused) {
        const playPromise = video.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            // Autoplay blocked by WebView policy; stays on first frame
          });
        }
      } else {
        video.pause();
      }
    }, [inView, userPaused, mediaUrl, isImageGif]);

    const handleContainerClick = (e: React.MouseEvent<HTMLDivElement>) => {
      const heldMs =
        pointerDownAtRef.current > 0 ? Date.now() - pointerDownAtRef.current : 0;
      pointerDownAtRef.current = 0;
      onClick?.(e);
      if (heldMs > 380) return;
      if (loadFailed) {
        invalidateGifCacheEntry(docId);
        setLoadFailed(false);
        setRetryNonce((n) => n + 1);
        return;
      }
      if (e.detail >= 2) return;
      if (!isImageGif && mediaUrl && videoRef.current) {
        setUserPaused((prev) => !prev);
      }
    };

    const isUploading =
      typeof message.uploadProgress === 'number' && message.uploadProgress < 100;

    return (
      <div
        ref={containerRef}
        style={{aspectRatio: `${clampedRatio}`}}
        onPointerDown={() => {
          pointerDownAtRef.current = Date.now();
        }}
        onPointerCancel={() => {
          pointerDownAtRef.current = 0;
        }}
        onClick={handleContainerClick}
        onDoubleClick={onDoubleClick}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (loadFailed) {
              invalidateGifCacheEntry(docId);
              setLoadFailed(false);
              setRetryNonce((n) => n + 1);
            } else if (!isImageGif && mediaUrl) {
              setUserPaused((prev) => !prev);
            }
          }
        }}
        aria-label={userPaused ? 'Возобновить GIF' : 'GIF-анимация'}
        className="relative w-full min-w-[180px] max-w-[300px] max-h-[360px] overflow-hidden rounded-xl border border-white/[0.12] bg-black/50 cursor-pointer select-none"
      >
        {mediaUrl ? (
          isImageGif ? (
            <img
              src={mediaUrl}
              alt="GIF"
              loading="lazy"
              decoding="async"
              draggable={false}
              onError={() => {
                invalidateGifCacheEntry(docId);
                setMediaUrl(null);
                setLoadFailed(true);
              }}
              className="block h-full w-full object-cover"
            />
          ) : (
            <video
              ref={videoRef}
              src={mediaUrl}
              poster={thumbUrl || undefined}
              autoPlay
              loop
              muted
              playsInline
              disablePictureInPicture
              preload="auto"
              onError={() => {
                invalidateGifCacheEntry(docId);
                setMediaUrl(null);
                setLoadFailed(true);
              }}
              className="block h-full w-full object-cover pointer-events-none"
            />
          )
        ) : thumbUrl ? (
          <img
            src={thumbUrl}
            alt="GIF"
            draggable={false}
            className="block h-full w-full scale-105 object-cover blur-[6px] brightness-90"
          />
        ) : (
          <div className="h-full w-full bg-gradient-to-br from-[#0f172a] via-[#090d16] to-black" />
        )}

        {/* Minimal Telegram-style GIF corner pill */}
        <div className="pointer-events-none absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white/95 backdrop-blur-sm">
          {(loading || isUploading) && (
            <Loader2 className="h-2.5 w-2.5 animate-spin text-[#7DD3FC]" />
          )}
          <span>GIF</span>
        </div>

        {/* Show subtle center icon only if user explicitly paused or load failed */}
        {!isImageGif && mediaUrl && userPaused && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md">
              <Play className="h-5 w-5 translate-x-[1px] fill-white" />
            </span>
          </div>
        )}

        {loadFailed && !loading && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35">
            <span className="rounded-xl border border-white/15 bg-black/65 px-2.5 py-1 text-[11px] font-medium text-white/90 backdrop-blur-sm">
              Повторить загрузку GIF
            </span>
          </div>
        )}

        {isUploading && typeof message.uploadProgress === 'number' && (
          <div className="pointer-events-none absolute bottom-2 left-2 right-2 h-1 overflow-hidden rounded-full bg-black/50">
            <div
              className="h-full rounded-full bg-[#38BDF8] transition-[width] duration-150"
              style={{width: `${Math.max(4, message.uploadProgress)}%`}}
            />
          </div>
        )}
      </div>
    );
  }
);

ChatGifPlayer.displayName = 'ChatGifPlayer';
