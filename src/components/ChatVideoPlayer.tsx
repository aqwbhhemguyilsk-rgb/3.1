import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Api} from 'teleproto';
import {
  ChevronsLeft,
  ChevronsRight,
  Download,
  Loader2,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {ChatMessage} from '../types/telegram';
import {telegramService} from '../services/telegramClient';
import {
  extractStrippedVideoThumb,
  fetchVideoBlobUrl,
  fetchVideoThumbnail,
  getCachedVideoThumb,
  getCachedVideoUrl,
  getPersistedVideoUrl,
  invalidateVideoCacheEntry,
} from '../services/videoMediaCache';
import {
  announceMediaPlay,
  audioPlayer,
  clearActiveMediaOwner,
  formatAudioTime,
  MEDIA_PLAY_EVENT,
} from '../services/audioPlayer';
import {triggerHaptic} from '../utils/native';
import {VideoPlayerModal, type VideoPlayerCloseState} from './VideoPlayerModal';

interface ChatVideoPlayerProps {
  message: ChatMessage;
  width: number;
  height: number;
  duration: number;
  mimeType: string;
  size: number;
  downloading: boolean;
  onDownload: () => void;
  onCancelUpload?: (msg: ChatMessage) => void;
  onNotify?: (msg: string) => void;
}

const AUTO_DOWNLOAD_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const PROGRESS_RING_SIZE = 56;
const PROGRESS_RING_STROKE = 3.5;
const PROGRESS_RING_RADIUS = (PROGRESS_RING_SIZE - PROGRESS_RING_STROKE) / 2;
const PROGRESS_RING_CIRCUMFERENCE = 2 * Math.PI * PROGRESS_RING_RADIUS;
const VIDEO_PLAY_EVENT = MEDIA_PLAY_EVENT;

function formatVideoSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

export const ChatVideoPlayer: React.FC<ChatVideoPlayerProps> = ({
  message,
  width,
  height,
  duration,
  mimeType,
  size,
  downloading,
  onDownload,
  onCancelUpload,
  onNotify,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const seekBarRef = useRef<HTMLDivElement>(null);
  const hideControlsTimerRef = useRef<number | null>(null);
  const singleTapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{side: 'left' | 'right'; time: number} | null>(null);
  const seekFeedbackTimerRef = useRef<number | null>(null);
  const seekFeedbackRef = useRef<{side: 'left' | 'right'; amount: number; time: number} | null>(null);
  const pendingAutoPlayRef = useRef(false);
  const instanceKey = `${message.chatId}:${message.id}`;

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
  // Whether inline <video> player surface is mounted
  const [playerActive, setPlayerActive] = useState<boolean>(false);
  // Strictly synced to real <video> events — never falsely claims to be playing
  const [isActuallyPlaying, setIsActuallyPlaying] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [hasLoadError, setHasLoadError] = useState<boolean>(false);
  const [shouldAutoPlay, setShouldAutoPlay] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [autoDownloadAttempted, setAutoDownloadAttempted] = useState(false);

  const [currentTime, setCurrentTime] = useState(0);
  const [realDuration, setRealDuration] = useState(duration > 0 ? duration : 0);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isSeeking, setIsSeeking] = useState(false);
  const [seekFeedback, setSeekFeedback] = useState<{
    side: 'left' | 'right';
    amount: number;
    key: number;
  } | null>(null);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [fullscreenInit, setFullscreenInit] = useState<{
    time: number;
    muted: boolean;
    rate: number;
    autoPlay: boolean;
  }>({time: 0, muted: false, rate: 1, autoPlay: true});

  const isUploading =
    typeof message.uploadProgress === 'number' && message.uploadProgress < 100;

  const safeW = width > 0 ? width : 640;
  const safeH = height > 0 ? height : 360;
  const clampedRatio = Math.max(0.56, Math.min(2.2, safeW / safeH));

  useEffect(() => {
    if (duration > 0 && realDuration === 0) {
      setRealDuration(duration);
    }
  }, [duration, realDuration]);

  const clearHideTimer = useCallback(() => {
    if (hideControlsTimerRef.current !== null) {
      window.clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
  }, []);

  const scheduleHideControls = useCallback(() => {
    clearHideTimer();
    if (isSeeking) return;
    hideControlsTimerRef.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused && !videoRef.current.ended) {
        setControlsVisible(false);
      }
    }, 2400);
  }, [clearHideTimer, isSeeking]);

  useEffect(() => {
    return () => clearHideTimer();
  }, [clearHideTimer]);

  // Pause this inline video whenever another inline video starts playing
  useEffect(() => {
    const onOtherPlay = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail !== instanceKey && videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
      }
    };
    window.addEventListener(VIDEO_PLAY_EVENT, onOtherPlay);
    return () => {
      window.removeEventListener(VIDEO_PLAY_EVENT, onOtherPlay);
      clearActiveMediaOwner(instanceKey);
    };
  }, [instanceKey]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setInView(true);
          observer.disconnect();
        }
      },
      {threshold: 0.1}
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Load poster thumbnail when visible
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

  // Sync with local preview URL or persistent IndexedDB cache
  useEffect(() => {
    const directUrl = message.localPreviewUrl || message.cachedMediaUrl;
    if (directUrl) {
      setVideoUrl(directUrl);
      setHasLoadError(false);
      return;
    }
    const cached = getCachedVideoUrl(message.chatId, message.id);
    if (cached) {
      setVideoUrl(cached);
      return;
    }
    let cancelled = false;
    void getPersistedVideoUrl(message.chatId, message.id).then((persisted) => {
      if (!cancelled && persisted) {
        setVideoUrl(persisted);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [message.chatId, message.id, message.localPreviewUrl, message.cachedMediaUrl]);

  const refreshChannelMessage = useCallback(async (): Promise<Api.Message | null> => {
    try {
      const fresh = await telegramService.getMessagesByIds(message.chatId, [
        message.id,
      ]);
      const m = fresh[0]?.rawMessage;
      return m instanceof Api.Message ? m : null;
    } catch {
      return null;
    }
  }, [message.chatId, message.id]);

  const activateAndPlayInline = useCallback(
    (autoPlayAfter: boolean) => {
      if (!autoPlayAfter) return;
      audioPlayer.pause();
      window.dispatchEvent(new CustomEvent(VIDEO_PLAY_EVENT, {detail: instanceKey}));
      setHasLoadError(false);
      setShouldAutoPlay(true);
      setControlsVisible(true);
      setPlayerActive(true);
      const v = videoRef.current;
      if (v) {
        const p = v.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            setIsActuallyPlaying(false);
            setControlsVisible(true);
          });
        }
      }
    },
    [instanceKey]
  );

  const startDownload = useCallback(
    async (autoPlayAfter: boolean, forceRetry = false) => {
      if (videoUrl && !forceRetry) {
        activateAndPlayInline(autoPlayAfter);
        return;
      }
      if (downloadProgress !== null) {
        if (autoPlayAfter) pendingAutoPlayRef.current = true;
        return;
      }
      if (!rawMsg) {
        if (autoPlayAfter) {
          setHasLoadError(true);
          onNotify?.('Не удалось загрузить видео');
        }
        return;
      }
      const client = telegramService.getRawClient();
      if (!client) {
        if (autoPlayAfter) {
          setHasLoadError(true);
          onNotify?.('Нет подключения к Telegram');
        }
        return;
      }

      if (forceRetry) {
        setHasLoadError(false);
        setPlayerActive(false);
        setIsActuallyPlaying(false);
        setVideoUrl(null);
        await invalidateVideoCacheEntry(message.chatId, message.id);
      }

      pendingAutoPlayRef.current = autoPlayAfter;
      setHasLoadError(false);
      setDownloadProgress(0);

      const url = await fetchVideoBlobUrl(
        client,
        rawMsg,
        message.chatId,
        mimeType,
        (pct) => setDownloadProgress(pct),
        {
          priority: autoPlayAfter ? 'high' : 'normal',
          forceRetry,
          refreshMessage: refreshChannelMessage,
        }
      );

      setDownloadProgress(null);
      const wantsAutoPlay = pendingAutoPlayRef.current;
      pendingAutoPlayRef.current = false;

      if (url) {
        setVideoUrl(url);
        setHasLoadError(false);
        if (wantsAutoPlay) {
          activateAndPlayInline(true);
        }
      } else if (wantsAutoPlay) {
        setHasLoadError(true);
        onNotify?.('Не удалось загрузить видео. Нажмите для повтора');
      }
    },
    [
      videoUrl,
      downloadProgress,
      rawMsg,
      message.chatId,
      message.id,
      mimeType,
      activateAndPlayInline,
      refreshChannelMessage,
      onNotify,
    ]
  );

  // Auto-download compact videos (< 5 MB) when scrolled into view
  useEffect(() => {
    if (
      !inView ||
      videoUrl ||
      isUploading ||
      !rawMsg ||
      autoDownloadAttempted ||
      hasLoadError ||
      size <= 0 ||
      size >= AUTO_DOWNLOAD_MAX_BYTES
    ) {
      return;
    }
    setAutoDownloadAttempted(true);
    void startDownload(false);
  }, [
    inView,
    videoUrl,
    isUploading,
    rawMsg,
    autoDownloadAttempted,
    hasLoadError,
    size,
    startDownload,
  ]);

  // Trigger play once inline <video> mounts with shouldAutoPlay
  useEffect(() => {
    if (!playerActive || !shouldAutoPlay || !videoUrl) return;
    const v = videoRef.current;
    if (!v) return;
    setShouldAutoPlay(false);
    audioPlayer.pause();
    window.dispatchEvent(new CustomEvent(VIDEO_PLAY_EVENT, {detail: instanceKey}));
    const p = v.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        // Autoplay policy blocked async start after download — stay honestly paused
        setIsActuallyPlaying(false);
        setControlsVisible(true);
      });
    }
  }, [playerActive, shouldAutoPlay, videoUrl, instanceKey]);

  const togglePlayPause = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const v = videoRef.current;
    if (!v) {
      void startDownload(true, hasLoadError);
      return;
    }
    setControlsVisible(true);
    if (v.paused || v.ended) {
      audioPlayer.pause();
      window.dispatchEvent(new CustomEvent(VIDEO_PLAY_EVENT, {detail: instanceKey}));
      if (v.ended) v.currentTime = 0;
      const p = v.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          setIsActuallyPlaying(false);
          setControlsVisible(true);
        });
      }
    } else {
      v.pause();
    }
  };

  const handleOpenFullscreen = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!videoUrl) {
      void startDownload(true, hasLoadError);
      return;
    }
    const v = videoRef.current;
    const curTime = v ? v.currentTime : currentTime;
    const curMuted = v ? v.muted : muted;
    const curRate = v ? v.playbackRate : playbackRate;
    if (v && !v.paused) v.pause();
    setFullscreenInit({
      time: curTime,
      muted: curMuted,
      rate: curRate,
      autoPlay: true,
    });
    setFullscreenOpen(true);
  };

  const handleCloseFullscreen = (state: VideoPlayerCloseState) => {
    setFullscreenOpen(false);
    setMuted(state.muted);
    setPlaybackRate(state.playbackRate);
    setCurrentTime(state.currentTime);
    setPlayerActive(true);
    requestAnimationFrame(() => {
      const v = videoRef.current;
      if (!v) return;
      v.muted = state.muted;
      v.playbackRate = state.playbackRate;
      if (Number.isFinite(v.duration) && state.currentTime < v.duration - 0.1) {
        v.currentTime = state.currentTime;
      }
      if (state.wasPlaying) {
        const p = v.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => setIsActuallyPlaying(false));
        }
      } else {
        v.pause();
      }
    });
  };

  const computeSeekRatio = (clientX: number): number => {
    const bar = seekBarRef.current;
    if (!bar) return 0;
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const handleSeekPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsSeeking(true);
    clearHideTimer();
    setControlsVisible(true);
    const v = videoRef.current;
    const dur = v && Number.isFinite(v.duration) && v.duration > 0 ? v.duration : realDuration;
    if (v && dur > 0) {
      const next = computeSeekRatio(e.clientX) * dur;
      v.currentTime = next;
      setCurrentTime(next);
    }
  };

  const handleSeekPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isSeeking) return;
    e.stopPropagation();
    const v = videoRef.current;
    const dur = v && Number.isFinite(v.duration) && v.duration > 0 ? v.duration : realDuration;
    if (v && dur > 0) {
      const next = computeSeekRatio(e.clientX) * dur;
      v.currentTime = next;
      setCurrentTime(next);
    }
  };

  const handleSeekPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isSeeking) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsSeeking(false);
    scheduleHideControls();
  };

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = videoRef.current;
    const next = !muted;
    setMuted(next);
    if (v) v.muted = next;
    scheduleHideControls();
  };

  const triggerDoubleTapSeek = (side: 'left' | 'right') => {
    const v = videoRef.current;
    if (!v) return;
    const delta = side === 'left' ? -10 : 10;
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : realDuration;
    const next = Math.max(0, Math.min(dur || 0, v.currentTime + delta));
    v.currentTime = next;
    setCurrentTime(next);
    triggerHaptic('light');

    const now = Date.now();
    const prev = seekFeedbackRef.current;
    const nextAmount =
      prev && prev.side === side && now - prev.time < 700 ? prev.amount + 10 : 10;
    seekFeedbackRef.current = {side, amount: nextAmount, time: now};
    setSeekFeedback((curr) => ({
      side,
      amount: nextAmount,
      key: (curr?.key ?? 0) + 1,
    }));

    if (seekFeedbackTimerRef.current !== null) {
      window.clearTimeout(seekFeedbackTimerRef.current);
    }
    seekFeedbackTimerRef.current = window.setTimeout(() => {
      seekFeedbackRef.current = null;
      seekFeedbackTimerRef.current = null;
      setSeekFeedback(null);
    }, 700);
  };

  const handleInlineSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
    const side: 'left' | 'center' | 'right' =
      relX < 0.35 ? 'left' : relX > 0.65 ? 'right' : 'center';

    const performSingleTap = () => {
      if (controlsVisible) {
        togglePlayPause();
      } else {
        setControlsVisible(true);
        scheduleHideControls();
      }
    };

    if (side === 'center') {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapRef.current = null;
      performSingleTap();
      return;
    }

    const now = Date.now();
    const activeFb = seekFeedbackRef.current;
    if (activeFb && activeFb.side === side && now - activeFb.time < 650) {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapRef.current = null;
      triggerDoubleTapSeek(side);
      return;
    }

    const prevTap = lastTapRef.current;
    if (prevTap && prevTap.side === side && now - prevTap.time < 320) {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapRef.current = null;
      triggerDoubleTapSeek(side);
      return;
    }

    if (singleTapTimerRef.current !== null) {
      window.clearTimeout(singleTapTimerRef.current);
    }
    lastTapRef.current = {side, time: now};
    singleTapTimerRef.current = window.setTimeout(() => {
      singleTapTimerRef.current = null;
      lastTapRef.current = null;
      performSingleTap();
    }, 260);
  };

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
      if (seekFeedbackTimerRef.current !== null) {
        window.clearTimeout(seekFeedbackTimerRef.current);
      }
    };
  }, []);

  const activeProgress = isUploading
    ? message.uploadProgress ?? 0
    : downloadProgress;
  const ringOffset =
    PROGRESS_RING_CIRCUMFERENCE *
    (1 - Math.max(0, Math.min(1, (activeProgress ?? 0) / 100)));

  const sizeLabel = formatVideoSize(size);
  const displayTotal = realDuration > 0 ? realDuration : duration;
  const durationLabel = displayTotal > 0 ? formatAudioTime(displayTotal) : '';
  const progressPct =
    displayTotal > 0 ? Math.min(100, (currentTime / displayTotal) * 100) : 0;

  return (
    <>
      <div
        ref={containerRef}
        style={{aspectRatio: `${clampedRatio}`}}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className="relative w-full min-w-[220px] max-w-[320px] max-h-[380px] overflow-hidden rounded-xl border border-white/[0.14] bg-black select-none"
      >
        {playerActive && videoUrl && !isUploading && !hasLoadError ? (
          <div
            onClick={handleInlineSurfaceClick}
            onMouseMove={() => {
              setControlsVisible(true);
              scheduleHideControls();
            }}
            className="relative h-full w-full bg-black cursor-pointer"
          >
            <video
              ref={videoRef}
              src={videoUrl}
              poster={thumbUrl || undefined}
              playsInline
              preload="auto"
              muted={muted}
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                if (Number.isFinite(v.duration) && v.duration > 0) {
                  setRealDuration(v.duration);
                }
                v.playbackRate = playbackRate;
              }}
              onTimeUpdate={(e) => {
                if (!isSeeking) {
                  setCurrentTime(e.currentTarget.currentTime);
                }
              }}
              onPlay={() => {
                audioPlayer.pause();
                announceMediaPlay(instanceKey);
                setIsActuallyPlaying(true);
                scheduleHideControls();
              }}
              onPlaying={() => {
                setIsActuallyPlaying(true);
                setIsBuffering(false);
                scheduleHideControls();
              }}
              onPause={() => {
                clearActiveMediaOwner(instanceKey);
                setIsActuallyPlaying(false);
                setControlsVisible(true);
                clearHideTimer();
              }}
              onWaiting={() => setIsBuffering(true)}
              onCanPlay={() => setIsBuffering(false)}
              onEnded={() => {
                clearActiveMediaOwner(instanceKey);
                setIsActuallyPlaying(false);
                setIsBuffering(false);
                setControlsVisible(true);
                clearHideTimer();
              }}
              onError={() => {
                clearActiveMediaOwner(instanceKey);
                setIsActuallyPlaying(false);
                setIsBuffering(false);
                setHasLoadError(true);
                setPlayerActive(false);
                clearHideTimer();
                onNotify?.('Не удалось воспроизвести видео');
              }}
              className="absolute inset-0 block h-full w-full bg-black object-contain"
            />

            {/* Top-right actions (Fullscreen + Download) */}
            <div
              className={`absolute right-2 top-2 z-20 flex items-center gap-1.5 transition-opacity duration-200 ${
                controlsVisible || !isActuallyPlaying
                  ? 'opacity-100'
                  : 'opacity-0 pointer-events-none'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={handleOpenFullscreen}
                title="Во весь экран"
                aria-label="Открыть видео во весь экран"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md transition-colors hover:bg-black/80 cursor-pointer"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
              {message.hasDownloadableMedia && Boolean(message.rawMessage) && (
                <button
                  type="button"
                  onClick={onDownload}
                  disabled={downloading}
                  title="Скачать видео"
                  aria-label="Скачать видео"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md transition-colors hover:bg-black/80 disabled:opacity-50 cursor-pointer"
                >
                  {downloading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                </button>
              )}
            </div>

            {/* Strictly centered Play / Pause / Buffering overlay */}
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
              {isBuffering ? (
                <span className="flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </span>
              ) : !isActuallyPlaying ? (
                <button
                  type="button"
                  onClick={togglePlayPause}
                  aria-label="Воспроизвести"
                  className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full border border-white/25 bg-black/55 text-white shadow-[0_8px_28px_rgba(0,0,0,0.5)] backdrop-blur-md transition-transform duration-150 hover:scale-105 active:scale-95 cursor-pointer"
                >
                  <Play className="h-6 w-6 translate-x-[1.5px] fill-white" />
                </button>
              ) : null}
            </div>

            {/* Double-tap seek feedback */}
            {seekFeedback && (
              <div
                key={seekFeedback.key}
                className={`pointer-events-none absolute inset-y-0 z-[15] flex w-[42%] items-center justify-center ${
                  seekFeedback.side === 'left'
                    ? 'left-0 rounded-r-[999px] bg-gradient-to-r from-white/[0.12] via-white/[0.06] to-transparent'
                    : 'right-0 rounded-l-[999px] bg-gradient-to-l from-white/[0.12] via-white/[0.06] to-transparent'
                }`}
              >
                <div className="flex flex-col items-center gap-0.5 rounded-xl border border-white/[0.14] bg-black/55 px-2.5 py-1.5 text-white backdrop-blur-md">
                  {seekFeedback.side === 'left' ? (
                    <ChevronsLeft className="h-4 w-4 text-white/95" />
                  ) : (
                    <ChevronsRight className="h-4 w-4 text-white/95" />
                  )}
                  <span className="font-mono-num text-[10px] font-medium text-white/95 whitespace-nowrap">
                    {seekFeedback.side === 'left' ? '-' : '+'}
                    {seekFeedback.amount}с
                  </span>
                </div>
              </div>
            )}

            {/* Compact frosted bottom control bar */}
            <div
              onClick={(e) => e.stopPropagation()}
              className={`absolute inset-x-1.5 bottom-1.5 z-20 rounded-xl border border-white/[0.14] bg-[#0e0e10]/78 px-2.5 py-1.5 backdrop-blur-md transition-opacity duration-200 ${
                controlsVisible || !isActuallyPlaying
                  ? 'opacity-100'
                  : 'opacity-0 pointer-events-none'
              }`}
            >
              <div
                ref={seekBarRef}
                onPointerDown={handleSeekPointerDown}
                onPointerMove={handleSeekPointerMove}
                onPointerUp={handleSeekPointerUp}
                role="slider"
                aria-label="Перемотка видео"
                aria-valuemin={0}
                aria-valuemax={Math.round(displayTotal)}
                aria-valuenow={Math.round(currentTime)}
                className="group relative flex h-4 w-full cursor-pointer items-center touch-none"
              >
                <div className="relative h-1 w-full overflow-hidden rounded-full border border-white/[0.1] bg-black/55 shadow-[inset_0_1px_1px_rgba(0,0,0,0.55)]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-white/[0.72] to-white/[0.95] shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]"
                    style={{width: `${progressPct}%`}}
                  />
                </div>
                <div
                  className={`pointer-events-none absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/35 bg-white/[0.94] ring-1 ring-white/40 shadow-[0_1px_3px_rgba(0,0,0,0.6)] transition-transform duration-150 ${
                    isSeeking ? 'scale-125' : 'group-hover:scale-110'
                  }`}
                  style={{left: `${progressPct}%`}}
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={togglePlayPause}
                    aria-label={isActuallyPlaying ? 'Пауза' : 'Воспроизвести'}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-white hover:bg-white/15 cursor-pointer"
                  >
                    {isActuallyPlaying ? (
                      <Pause className="h-3.5 w-3.5 fill-white" />
                    ) : (
                      <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-white" />
                    )}
                  </button>
                  <span className="font-mono-num text-[10px] text-white/90 whitespace-nowrap">
                    {formatAudioTime(currentTime)}
                    {displayTotal > 0 ? ` / ${formatAudioTime(displayTotal)}` : ''}
                  </span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={muted ? 'Включить звук' : 'Выключить звук'}
                    className="flex h-6 w-6 items-center justify-center rounded-md text-white/90 hover:bg-white/15 cursor-pointer"
                  >
                    {muted ? (
                      <VolumeX className="h-3.5 w-3.5" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div
            onClick={() => {
              if (isUploading) return;
              void startDownload(true, hasLoadError);
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (!isUploading) void startDownload(true, hasLoadError);
              }
            }}
            aria-label={hasLoadError ? 'Повторить загрузку видео' : 'Воспроизвести видео'}
            className="relative h-full w-full cursor-pointer bg-black"
          >
            {/* Full-bleed background thumbnail / uploading preview (absolute so center controls NEVER shift!) */}
            {videoUrl && isUploading ? (
              <video
                src={videoUrl}
                muted
                playsInline
                preload="metadata"
                className="absolute inset-0 h-full w-full object-cover"
              />
            ) : thumbUrl ? (
              <img
                src={thumbUrl}
                alt={message.media?.fileName || 'Видео'}
                className={`absolute inset-0 h-full w-full object-cover ${
                  thumbIsStripped ? 'scale-110 blur-sm' : ''
                }`}
              />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-[#0f172a] via-[#090d16] to-black" />
            )}

            {/* Subtle vignette */}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/45 via-black/10 to-black/45" />

            {/* Top-left duration & size badge */}
            {(durationLabel || sizeLabel) && (
              <div className="pointer-events-none absolute left-2 top-2 z-10 rounded-lg border border-white/15 bg-black/55 px-2 py-0.5 font-mono-num text-[11px] font-medium text-white backdrop-blur-md">
                {durationLabel}
                {durationLabel && sizeLabel ? ' · ' : ''}
                {sizeLabel}
              </div>
            )}

            {/* Top-right actions */}
            {!isUploading && (
              <div
                className="absolute right-2 top-2 z-20 flex items-center gap-1.5"
                onClick={(e) => e.stopPropagation()}
              >
                {videoUrl && !hasLoadError && (
                  <button
                    type="button"
                    onClick={handleOpenFullscreen}
                    title="Во весь экран"
                    aria-label="Открыть видео во весь экран"
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md transition-colors hover:bg-black/80 cursor-pointer"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                )}
                {message.hasDownloadableMedia && Boolean(message.rawMessage) && (
                  <button
                    type="button"
                    onClick={onDownload}
                    disabled={downloading}
                    title="Скачать видео"
                    aria-label="Скачать видео"
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md transition-colors hover:bg-black/80 disabled:opacity-50 cursor-pointer"
                  >
                    {downloading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
              </div>
            )}

            {/* Strictly centered Play button, progress ring, or retry state */}
            <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5">
              {activeProgress !== null ? (
                <>
                  {isUploading && onCancelUpload ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCancelUpload(message);
                      }}
                      title="Отменить отправку"
                      aria-label="Отменить отправку"
                      className="pointer-events-auto relative flex h-[56px] w-[56px] items-center justify-center rounded-full border border-white/25 bg-black/60 text-white backdrop-blur-md transition-transform hover:scale-105 active:scale-95 cursor-pointer"
                    >
                      <svg
                        width={PROGRESS_RING_SIZE}
                        height={PROGRESS_RING_SIZE}
                        viewBox={`0 0 ${PROGRESS_RING_SIZE} ${PROGRESS_RING_SIZE}`}
                        className="pointer-events-none absolute inset-0 -rotate-90"
                        aria-hidden="true"
                      >
                        <circle
                          cx={PROGRESS_RING_SIZE / 2}
                          cy={PROGRESS_RING_SIZE / 2}
                          r={PROGRESS_RING_RADIUS}
                          fill="none"
                          stroke="rgba(255,255,255,0.22)"
                          strokeWidth={PROGRESS_RING_STROKE}
                        />
                        <circle
                          cx={PROGRESS_RING_SIZE / 2}
                          cy={PROGRESS_RING_SIZE / 2}
                          r={PROGRESS_RING_RADIUS}
                          fill="none"
                          stroke="#FFFFFF"
                          strokeWidth={PROGRESS_RING_STROKE}
                          strokeLinecap="round"
                          strokeDasharray={PROGRESS_RING_CIRCUMFERENCE}
                          strokeDashoffset={ringOffset}
                          className="transition-[stroke-dashoffset] duration-150 ease-linear"
                        />
                      </svg>
                      <X className="h-5 w-5" />
                    </button>
                  ) : (
                    <div className="relative flex h-[56px] w-[56px] items-center justify-center rounded-full border border-white/20 bg-black/60 backdrop-blur-md">
                      <svg
                        width={PROGRESS_RING_SIZE}
                        height={PROGRESS_RING_SIZE}
                        viewBox={`0 0 ${PROGRESS_RING_SIZE} ${PROGRESS_RING_SIZE}`}
                        className="absolute inset-0 -rotate-90"
                        aria-hidden="true"
                      >
                        <circle
                          cx={PROGRESS_RING_SIZE / 2}
                          cy={PROGRESS_RING_SIZE / 2}
                          r={PROGRESS_RING_RADIUS}
                          fill="none"
                          stroke="rgba(255,255,255,0.22)"
                          strokeWidth={PROGRESS_RING_STROKE}
                        />
                        <circle
                          cx={PROGRESS_RING_SIZE / 2}
                          cy={PROGRESS_RING_SIZE / 2}
                          r={PROGRESS_RING_RADIUS}
                          fill="none"
                          stroke="#FFFFFF"
                          strokeWidth={PROGRESS_RING_STROKE}
                          strokeLinecap="round"
                          strokeDasharray={PROGRESS_RING_CIRCUMFERENCE}
                          strokeDashoffset={ringOffset}
                          className="transition-[stroke-dashoffset] duration-150 ease-linear"
                        />
                      </svg>
                      <span className="font-mono-num text-[11px] font-semibold text-white">
                        {activeProgress}%
                      </span>
                    </div>
                  )}
                  {isUploading ? (
                    <span className="rounded-md bg-black/60 px-1.5 py-0.5 font-mono-num text-[10px] font-medium text-white/95 backdrop-blur-sm">
                      {activeProgress}%
                    </span>
                  ) : (
                    sizeLabel && (
                      <span className="rounded-md bg-black/60 px-1.5 py-0.5 font-mono-num text-[10px] text-white/85 backdrop-blur-sm">
                        {sizeLabel}
                      </span>
                    )
                  )}
                </>
              ) : hasLoadError ? (
                <div className="flex flex-col items-center gap-1.5">
                  <span className="flex h-14 w-14 items-center justify-center rounded-full border border-white/25 bg-black/65 text-white shadow-[0_8px_28px_rgba(0,0,0,0.5)] backdrop-blur-md">
                    <RotateCcw className="h-6 w-6" />
                  </span>
                  <span className="rounded-md bg-black/65 px-2 py-0.5 text-[11px] font-medium text-white/90 backdrop-blur-sm">
                    Повторить загрузку
                  </span>
                </div>
              ) : (
                <span className="flex h-14 w-14 items-center justify-center rounded-full border border-white/25 bg-black/55 text-white shadow-[0_8px_28px_rgba(0,0,0,0.5)] backdrop-blur-md transition-transform duration-150 hover:scale-105 active:scale-95">
                  <Play className="h-6 w-6 translate-x-[1.5px] fill-white" />
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {fullscreenOpen && videoUrl && (
        <VideoPlayerModal
          src={videoUrl}
          poster={thumbUrl}
          title={message.media?.fileName || 'Видео'}
          subtitle={[durationLabel, sizeLabel].filter(Boolean).join(' · ') || undefined}
          initialTime={fullscreenInit.time}
          initialMuted={fullscreenInit.muted}
          initialRate={fullscreenInit.rate}
          initialAutoPlay={fullscreenInit.autoPlay}
          canDownload={Boolean(message.hasDownloadableMedia && message.rawMessage)}
          downloading={downloading}
          onDownload={onDownload}
          onRetry={() => {
            setFullscreenOpen(false);
            void startDownload(true, true);
          }}
          onClose={handleCloseFullscreen}
        />
      )}
    </>
  );
};
