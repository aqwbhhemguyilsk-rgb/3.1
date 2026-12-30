import React, {useEffect, useRef, useState} from 'react';
import {Api} from 'teleproto';
import {Check, CheckCheck, Eye, Loader2, Play, Volume2, VolumeX, X} from 'lucide-react';
import type {ChatMessage} from '../types/telegram';
import {telegramService} from '../services/telegramClient';
import {
  extractStrippedVideoThumb,
  fetchVideoBlobUrl,
  fetchVideoThumbnail,
  getCachedVideoThumb,
  getCachedVideoUrl,
  getPersistedVideoUrl,
} from '../services/videoMediaCache';
import {
  announceMediaPlay,
  audioPlayer,
  clearActiveMediaOwner,
  formatAudioTime,
  getActiveMediaOwner,
  MEDIA_PLAY_EVENT,
} from '../services/audioPlayer';
import {formatCompactCount, formatTimeWithPref, useShowTimeSeconds} from '../utils/timeFormat';

interface RoundVideoMessageProps {
  message: ChatMessage;
  duration: number;
  mimeType: string;
  canShowReadReceipt: boolean;
  onOpenReadReceipt?: (e: React.MouseEvent) => void;
  onCancelUpload?: (msg: ChatMessage) => void;
}

const CIRCLE_SIZE = 224; // w-56 h-56
const RING_STROKE = 2.5;
const RING_RADIUS = CIRCLE_SIZE / 2 - RING_STROKE / 2 - 0.5;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export const RoundVideoMessage: React.FC<RoundVideoMessageProps> = ({
  message,
  duration,
  mimeType,
  canShowReadReceipt,
  onOpenReadReceipt,
  onCancelUpload,
}) => {
  const showSeconds = useShowTimeSeconds();
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const instanceKey = `round:${message.chatId}:${message.id}`;

  const rawMsg =
    message.rawMessage instanceof Api.Message ? message.rawMessage : null;

  const [inView, setInView] = useState(false);
  const [thumbUrl, setThumbUrl] = useState<string | null>(() => {
    const cached = getCachedVideoThumb(message.chatId, message.id);
    if (cached) return cached.url;
    if (rawMsg) return extractStrippedVideoThumb(rawMsg);
    return null;
  });
  const [thumbIsStripped, setThumbIsStripped] = useState<boolean>(() => {
    const cached = getCachedVideoThumb(message.chatId, message.id);
    return cached ? cached.isStripped : true;
  });

  const [videoUrl, setVideoUrl] = useState<string | null>(
    () =>
      message.localPreviewUrl ||
      message.cachedMediaUrl ||
      getCachedVideoUrl(message.chatId, message.id)
  );
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [downloadFailed, setDownloadFailed] = useState(false);

  const [isMuted, setIsMuted] = useState(true);
  const [isPaused, setIsPaused] = useState(false);
  const [playbackProgress, setPlaybackProgress] = useState(0);
  const [remainingSec, setRemainingSec] = useState<number>(Math.max(0, Math.round(duration)));

  const isUploading =
    typeof message.uploadProgress === 'number' && message.uploadProgress < 100;

  // Observe visibility to auto-download & autoplay muted round videos cleanly
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setInView(entry.isIntersecting);
        }
      },
      {threshold: 0.3}
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Load instant thumbnail poster when entering viewport
  useEffect(() => {
    if (!inView || !rawMsg) return;
    const client = telegramService.getRawClient();
    if (!client) return;

    let cancelled = false;
    void fetchVideoThumbnail(client, rawMsg, message.chatId).then((res) => {
      if (cancelled || !res) return;
      setThumbUrl(res.url);
      setThumbIsStripped(res.isStripped);
    });
    return () => {
      cancelled = true;
    };
  }, [inView, rawMsg, message.chatId, message.id]);

  // Auto-download round video when scrolled into view
  useEffect(() => {
    if (message.localPreviewUrl || message.cachedMediaUrl) {
      setVideoUrl(message.localPreviewUrl || message.cachedMediaUrl || null);
      return;
    }
    const cached = getCachedVideoUrl(message.chatId, message.id);
    if (cached) {
      setVideoUrl(cached);
      return;
    }
    if (!inView || downloadFailed) return;

    let cancelled = false;
    void getPersistedVideoUrl(message.chatId, message.id).then((persisted) => {
      if (cancelled) return;
      if (persisted) {
        setVideoUrl(persisted);
        setDownloadFailed(false);
        return;
      }
      if (!rawMsg) return;
      const client = telegramService.getRawClient();
      if (!client) return;

      setDownloadProgress((prev) => (prev === null ? 0 : prev));
      void fetchVideoBlobUrl(client, rawMsg, message.chatId, mimeType, (pct) => {
        if (!cancelled) setDownloadProgress(pct);
      }).then((url) => {
        if (cancelled) return;
        setDownloadProgress(null);
        if (url) {
          setVideoUrl(url);
          setDownloadFailed(false);
        } else {
          setDownloadFailed(true);
        }
      });
    });

    return () => {
      cancelled = true;
    };
  }, [
    inView,
    rawMsg,
    message.chatId,
    message.id,
    message.localPreviewUrl,
    message.cachedMediaUrl,
    mimeType,
    downloadFailed,
  ]);

  // Pause and mute immediately whenever any other round video, video, or audio starts playing
  useEffect(() => {
    const onOtherMediaPlay = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail === instanceKey) return;
      setIsPaused(true);
      setIsMuted(true);
      const video = videoRef.current;
      if (video) {
        video.muted = true;
        if (!video.paused) {
          video.pause();
        }
      }
    };
    window.addEventListener(MEDIA_PLAY_EVENT, onOtherMediaPlay);
    return () => {
      window.removeEventListener(MEDIA_PLAY_EVENT, onOtherMediaPlay);
      clearActiveMediaOwner(instanceKey);
    };
  }, [instanceKey]);

  // Smoothly play/pause based on viewport visibility
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !videoUrl || isUploading) return;
    const activeOwner = getActiveMediaOwner();
    const anotherMediaActive = Boolean(activeOwner && activeOwner !== instanceKey);
    if (inView && !isPaused && !anotherMediaActive) {
      video.muted = isMuted;
      if (!isMuted) {
        audioPlayer.pause();
        announceMediaPlay(instanceKey);
      }
      void video.play().catch(() => {
        // Fallback: browsers require muted autoplay if user hasn't interacted yet
        video.muted = true;
        setIsMuted(true);
        clearActiveMediaOwner(instanceKey);
        void video.play().catch(() => {});
      });
    } else {
      video.pause();
      if (activeOwner === instanceKey) {
        clearActiveMediaOwner(instanceKey);
      }
    }
  }, [inView, videoUrl, isMuted, isPaused, isUploading, instanceKey]);

  // Update circular progress ring smoothly while playing
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !videoUrl) return;
    let rafId = 0;

    const update = () => {
      if (video.duration && Number.isFinite(video.duration)) {
        const frac = Math.max(0, Math.min(1, video.currentTime / video.duration));
        setPlaybackProgress(frac);
        setRemainingSec(Math.max(0, Math.ceil(video.duration - video.currentTime)));
      }
      if (!video.paused && !video.ended) {
        rafId = window.requestAnimationFrame(update);
      }
    };

    const onPlay = () => {
      if (!video.muted) {
        audioPlayer.pause();
        announceMediaPlay(instanceKey);
      }
      rafId = window.requestAnimationFrame(update);
    };
    const onPause = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      clearActiveMediaOwner(instanceKey);
      update();
    };
    const onTimeUpdate = () => update();
    const onEnded = () => {
      clearActiveMediaOwner(instanceKey);
      setPlaybackProgress(0);
      setRemainingSec(Math.max(0, Math.round(video.duration || duration)));
    };

    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('ended', onEnded);

    if (!video.paused) {
      rafId = window.requestAnimationFrame(update);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('ended', onEnded);
    };
  }, [videoUrl, duration, instanceKey]);

  const handleCircleClick = () => {
    if (isUploading) return;

    if (!videoUrl) {
      if (downloadFailed) {
        setDownloadFailed(false);
        setDownloadProgress(0);
      }
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    if (isMuted) {
      // Exact Telegram UX: tap muted round video -> unmute and restart from beginning
      audioPlayer.pause();
      announceMediaPlay(instanceKey);
      setIsMuted(false);
      setIsPaused(false);
      video.muted = false;
      try {
        video.currentTime = 0;
      } catch {
        // ignore seek error before ready
      }
      void video.play().catch(() => {});
    } else if (video.paused || isPaused) {
      audioPlayer.pause();
      announceMediaPlay(instanceKey);
      setIsPaused(false);
      void video.play().catch(() => {});
    } else {
      setIsPaused(true);
      clearActiveMediaOwner(instanceKey);
      video.pause();
    }
  };

  const handleMuteBadgeClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const video = videoRef.current;
    const nextMuted = !isMuted;
    if (!nextMuted) {
      audioPlayer.pause();
      announceMediaPlay(instanceKey);
    } else {
      clearActiveMediaOwner(instanceKey);
    }
    setIsMuted(nextMuted);
    if (video) {
      video.muted = nextMuted;
      if (!nextMuted && (video.paused || isPaused)) {
        setIsPaused(false);
        void video.play().catch(() => {});
      }
    }
  };

  const ringActiveProgress = isUploading
    ? (message.uploadProgress ?? 0) / 100
    : downloadProgress !== null && !videoUrl
      ? downloadProgress / 100
      : !isMuted || playbackProgress > 0
        ? playbackProgress
        : 0;

  const dashOffset = RING_CIRCUMFERENCE * (1 - Math.max(0, Math.min(1, ringActiveProgress)));
  const showProgressRing =
    isUploading || (downloadProgress !== null && !videoUrl) || (!isMuted && videoUrl !== null);

  return (
    <div
      ref={rootRef}
      onClick={handleCircleClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleCircleClick();
        }
      }}
      aria-label={isMuted ? 'Включить звук видеосообщения' : 'Пауза видеосообщения'}
      className="relative h-56 w-56 shrink-0 cursor-pointer select-none"
    >
      {/* Perfect circular 1:1 video frame wrapped in Dark Glassmorphism bezel */}
      <div
        className={`relative h-full w-full rounded-full p-[6px] backdrop-blur-[12px] ${
          message.isDeleted
            ? 'border border-red-400/35 bg-[rgba(15,20,30,0.55)] shadow-[0_10px_28px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.12)]'
            : 'border border-[rgba(255,255,255,0.15)] bg-[rgba(15,20,30,0.55)] shadow-[0_12px_30px_rgba(0,0,0,0.5),0_2px_10px_rgba(0,0,0,0.32),inset_0_1px_0_rgba(255,255,255,0.16)]'
        }`}
      >
        <div className="relative h-full w-full overflow-hidden rounded-full bg-black/90 border border-white/[0.08]">
        {thumbUrl && !videoUrl && (
          <img
            src={thumbUrl}
            alt="Видеосообщение"
            className={`h-full w-full object-cover ${
              thumbIsStripped ? 'scale-110 blur-sm' : ''
            }`}
          />
        )}

        {videoUrl && (
          <video
            ref={videoRef}
            src={videoUrl}
            poster={thumbUrl || undefined}
            playsInline
            loop
            muted={isMuted}
            preload="metadata"
            onError={() => {
              setVideoUrl(null);
              setDownloadFailed(true);
            }}
            className="h-full w-full rounded-full object-cover"
          />
        )}

        {/* Loading / uploading overlay */}
        {(isUploading || (downloadProgress !== null && !videoUrl)) && (
          <div
            className={`${
              isUploading && onCancelUpload ? 'z-20' : 'pointer-events-none'
            } absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/45 backdrop-blur-[2px]`}
          >
            {isUploading && onCancelUpload ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCancelUpload(message);
                }}
                title="Отменить отправку"
                aria-label="Отменить отправку"
                className="flex h-12 w-12 items-center justify-center rounded-full border border-white/25 bg-black/60 text-white backdrop-blur-md transition-transform hover:scale-105 hover:bg-black/75 active:scale-95 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            ) : (
              <Loader2 className="h-7 w-7 animate-spin text-white" />
            )}
            <span className="pointer-events-none font-mono-num text-xs font-semibold text-white">
              {isUploading ? `${message.uploadProgress}%` : `${downloadProgress ?? 0}%`}
            </span>
          </div>
        )}

        {/* Failed / paused play overlay */}
        {!isUploading && downloadProgress === null && (!videoUrl || isPaused) && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/28">
            <span className="flex h-12 w-12 items-center justify-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur-md">
              <Play className="h-5 w-5 translate-x-[1px] fill-white" />
            </span>
          </div>
        )}
        </div>
      </div>

      {/* Thin translucent muted-icy SVG progress arc overlaid on the glass frame */}
      {showProgressRing && (
        <svg
          width={CIRCLE_SIZE}
          height={CIRCLE_SIZE}
          viewBox={`0 0 ${CIRCLE_SIZE} ${CIRCLE_SIZE}`}
          className="pointer-events-none absolute inset-0 -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx={CIRCLE_SIZE / 2}
            cy={CIRCLE_SIZE / 2}
            r={RING_RADIUS}
            fill="none"
            stroke="rgba(255, 255, 255, 0.12)"
            strokeWidth={RING_STROKE}
          />
          <circle
            cx={CIRCLE_SIZE / 2}
            cy={CIRCLE_SIZE / 2}
            r={RING_RADIUS}
            fill="none"
            stroke={isUploading ? 'rgba(226, 232, 240, 0.78)' : 'rgba(203, 213, 225, 0.68)'}
            strokeWidth={RING_STROKE}
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={dashOffset}
            className="transition-[stroke-dashoffset] duration-100 ease-linear"
          />
        </svg>
      )}

      {/* Bottom-left timer + mute badge */}
      <button
        type="button"
        onClick={handleMuteBadgeClick}
        aria-label={isMuted ? 'Включить звук' : 'Выключить звук'}
        className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full border border-[rgba(255,255,255,0.15)] bg-[rgba(15,20,30,0.55)] px-2 py-0.5 text-white backdrop-blur-[12px] shadow-[0_4px_12px_rgba(0,0,0,0.35)] transition-colors hover:bg-[rgba(15,20,30,0.75)] cursor-pointer"
      >
        {isMuted ? (
          <VolumeX className="h-3 w-3 text-white/80" />
        ) : (
          <Volume2 className="h-3 w-3 text-[#CBD5E1]" />
        )}
        <span className="font-mono-num text-[11px] font-medium leading-tight">
          {formatAudioTime(remainingSec)}
        </span>
      </button>

      {/* Bottom-right timestamp + read checkmarks */}
      <div
        onClick={
          canShowReadReceipt && onOpenReadReceipt
            ? (e) => {
                e.stopPropagation();
                onOpenReadReceipt(e);
              }
            : undefined
        }
        role={canShowReadReceipt ? 'button' : undefined}
        aria-label={canShowReadReceipt ? 'Статус прочтения' : undefined}
        className={`absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full border border-[rgba(255,255,255,0.15)] bg-[rgba(15,20,30,0.55)] px-2 py-0.5 backdrop-blur-[12px] shadow-[0_4px_12px_rgba(0,0,0,0.35)] ${
          canShowReadReceipt ? 'cursor-pointer hover:bg-[rgba(15,20,30,0.75)]' : ''
        }`}
      >
        {typeof message.views === 'number' && message.views > 0 && (
          <span
            className="inline-flex items-center gap-0.5 font-mono-num text-[10px] leading-tight text-[#E5E7EB]/90"
            title={`${message.views.toLocaleString('ru-RU')} просмотров`}
          >
            <Eye className="h-3 w-3 shrink-0 opacity-80" />
            <span>{formatCompactCount(message.views)}</span>
          </span>
        )}
        <span className="font-mono-num text-[10px] leading-tight text-[#E5E7EB]">
          {formatTimeWithPref(message.date, showSeconds, 'ru-RU')}
        </span>
        {message.out && (
          <span className="inline-flex items-center">
            {message.isRead ? (
              <CheckCheck className="luna-read-check-glow h-3.5 w-3.5 text-[#38bdf8]" />
            ) : (
              <Check className="h-3 w-3 text-white/70 transition-colors" />
            )}
          </span>
        )}
      </div>
    </div>
  );
};
