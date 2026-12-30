import React, {useCallback, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {
  ChevronsLeft,
  ChevronsRight,
  Download,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  announceMediaPlay,
  audioPlayer,
  clearActiveMediaOwner,
  formatAudioTime,
  MEDIA_PLAY_EVENT,
} from '../services/audioPlayer';
import {pushBackHandler, triggerHaptic} from '../utils/native';

export interface VideoPlayerCloseState {
  currentTime: number;
  muted: boolean;
  playbackRate: number;
  wasPlaying: boolean;
}

interface VideoPlayerModalProps {
  src: string;
  poster?: string | null;
  title?: string;
  subtitle?: string;
  initialTime?: number;
  initialMuted?: boolean;
  initialRate?: number;
  initialAutoPlay?: boolean;
  downloading?: boolean;
  canDownload?: boolean;
  onDownload?: () => void;
  onRetry?: () => void;
  onClose: (state: VideoPlayerCloseState) => void;
}

const PLAYBACK_RATES = [0.5, 1, 1.25, 1.5, 2] as const;

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  src,
  poster,
  title,
  subtitle,
  initialTime = 0,
  initialMuted = false,
  initialRate = 1,
  initialAutoPlay = true,
  downloading = false,
  canDownload = false,
  onDownload,
  onRetry,
  onClose,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const seekBarRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const swipeStartRef = useRef<{y: number; active: boolean} | null>(null);
  const singleTapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{side: 'left' | 'right'; time: number} | null>(null);
  const seekFeedbackTimerRef = useRef<number | null>(null);
  const seekFeedbackRef = useRef<{side: 'left' | 'right'; amount: number; time: number} | null>(null);
  const wasFullscreenRef = useRef(false);
  const lastFsExitAtRef = useRef(0);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [seekFeedback, setSeekFeedback] = useState<{
    side: 'left' | 'right';
    amount: number;
    key: number;
  } | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [currentTime, setCurrentTime] = useState(initialTime);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [muted, setMuted] = useState(initialMuted);
  const [volume, setVolume] = useState(initialMuted ? 0 : 1);
  const [playbackRate, setPlaybackRate] = useState(initialRate);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isSeeking, setIsSeeking] = useState(false);
  const [hoverSeekRatio, setHoverSeekRatio] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const stateRef = useRef<VideoPlayerCloseState>({
    currentTime: initialTime,
    muted: initialMuted,
    playbackRate: initialRate,
    wasPlaying: false,
  });
  stateRef.current = {
    currentTime,
    muted,
    playbackRate,
    wasPlaying: isPlaying,
  };

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(() => {
    clearHideTimer();
    if (isSeeking) return;
    hideTimerRef.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused && !videoRef.current.ended) {
        setControlsVisible(false);
      }
    }, 2800);
  }, [clearHideTimer, isSeeking]);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    scheduleHide();
  }, [scheduleHide]);

  const handleClose = useCallback(() => {
    clearHideTimer();
    if (singleTapTimerRef.current !== null) {
      window.clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }
    if (seekFeedbackTimerRef.current !== null) {
      window.clearTimeout(seekFeedbackTimerRef.current);
      seekFeedbackTimerRef.current = null;
    }
    const v = videoRef.current;
    clearActiveMediaOwner('fullscreen-video');
    onClose({
      currentTime: v ? v.currentTime : stateRef.current.currentTime,
      muted: v ? v.muted : stateRef.current.muted,
      playbackRate: v ? v.playbackRate : stateRef.current.playbackRate,
      wasPlaying: v ? !v.paused && !v.ended : false,
    });
  }, [clearHideTimer, onClose]);

  useEffect(() => {
    const onOtherMediaPlay = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail !== 'fullscreen-video' && videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
      }
    };
    window.addEventListener(MEDIA_PLAY_EVENT, onOtherMediaPlay);
    return () => {
      window.removeEventListener(MEDIA_PLAY_EVENT, onOtherMediaPlay);
      clearActiveMediaOwner('fullscreen-video');
    };
  }, []);

  const togglePlayPause = useCallback(() => {
    const v = videoRef.current;
    if (!v || hasError) return;
    revealControls();
    if (v.paused || v.ended) {
      audioPlayer.pause();
      if (v.ended) v.currentTime = 0;
      const p = v.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          setIsPlaying(false);
        });
      }
    } else {
      v.pause();
    }
  }, [hasError, revealControls]);

  const seekBy = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v) return;
      const dur = Number.isFinite(v.duration) ? v.duration : duration;
      const next = Math.max(0, Math.min(dur || 0, v.currentTime + delta));
      v.currentTime = next;
      setCurrentTime(next);
      revealControls();
    },
    [duration, revealControls]
  );

  const triggerDoubleTapSeek = useCallback(
    (side: 'left' | 'right') => {
      const delta = side === 'left' ? -10 : 10;
      const v = videoRef.current;
      if (!v || hasError) return;
      const dur = Number.isFinite(v.duration) ? v.duration : duration;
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
      }, 720);
    },
    [duration, hasError]
  );

  const handleViewportClick = useCallback(
    (e: React.MouseEvent<HTMLVideoElement>) => {
      e.stopPropagation();
      if (hasError || dragOffsetY > 8) return;
      const v = e.currentTarget;
      const rect = v.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        togglePlayPause();
        return;
      }
      // Compute the actual visible video frame inside object-contain box so letterbox bars don't pause
      let contentLeft = rect.left;
      let contentWidth = rect.width;
      let contentTop = rect.top;
      let contentHeight = rect.height;
      if (v.videoWidth > 0 && v.videoHeight > 0) {
        const videoRatio = v.videoWidth / v.videoHeight;
        const boxRatio = rect.width / rect.height;
        if (videoRatio > boxRatio) {
          contentHeight = rect.width / videoRatio;
          contentTop = rect.top + (rect.height - contentHeight) / 2;
        } else {
          contentWidth = rect.height * videoRatio;
          contentLeft = rect.left + (rect.width - contentWidth) / 2;
        }
      }
      if (
        e.clientX < contentLeft ||
        e.clientX > contentLeft + contentWidth ||
        e.clientY < contentTop ||
        e.clientY > contentTop + contentHeight
      ) {
        revealControls();
        return;
      }
      const relX = (e.clientX - contentLeft) / contentWidth;
      const side: 'left' | 'center' | 'right' =
        relX < 0.35 ? 'left' : relX > 0.65 ? 'right' : 'center';

      if (side === 'center') {
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        lastTapRef.current = null;
        togglePlayPause();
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
        togglePlayPause();
      }, 260);
    },
    [dragOffsetY, hasError, revealControls, togglePlayPause, triggerDoubleTapSeek]
  );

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

  const toggleMute = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    const nextMuted = !v.muted;
    v.muted = nextMuted;
    setMuted(nextMuted);
    if (!nextMuted && v.volume === 0) {
      v.volume = 1;
      setVolume(1);
    }
    revealControls();
  }, [revealControls]);

  const handleVolumeChange = useCallback(
    (nextVal: number) => {
      const v = videoRef.current;
      if (!v) return;
      const clamped = Math.max(0, Math.min(1, nextVal));
      v.volume = clamped;
      v.muted = clamped === 0;
      setVolume(clamped);
      setMuted(clamped === 0);
      revealControls();
    },
    [revealControls]
  );

  const cycleRate = useCallback(() => {
    const v = videoRef.current;
    const idx = PLAYBACK_RATES.indexOf(playbackRate as (typeof PLAYBACK_RATES)[number]);
    const next = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    setPlaybackRate(next);
    if (v) v.playbackRate = next;
    triggerHaptic('selection');
    revealControls();
  }, [playbackRate, revealControls]);

  const togglePiP = useCallback(async () => {
    const v = videoRef.current as
      | (HTMLVideoElement & {
          requestPictureInPicture?: () => Promise<unknown>;
        })
      | null;
    if (!v || typeof document === 'undefined') return;
    try {
      const docAny = document as Document & {
        pictureInPictureElement?: Element | null;
        exitPictureInPicture?: () => Promise<void>;
      };
      if (docAny.pictureInPictureElement) {
        await docAny.exitPictureInPicture?.();
      } else if (typeof v.requestPictureInPicture === 'function') {
        await v.requestPictureInPicture();
      }
    } catch {
      // ignore PiP errors on unsupported WebViews
    }
    revealControls();
  }, [revealControls]);

  const getFullscreenElement = (): Element | null => {
    if (typeof document === 'undefined') return null;
    const doc = document as Document & {webkitFullscreenElement?: Element | null};
    return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
  };

  const exitAnyFullscreen = useCallback(async () => {
    if (typeof document === 'undefined') return;
    const doc = document as Document & {webkitExitFullscreen?: () => Promise<void> | void};
    if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
    } else if (typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
    }
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const el = rootRef.current as
      | (HTMLDivElement & {webkitRequestFullscreen?: () => Promise<void> | void})
      | null;
    if (!el || typeof document === 'undefined') return;
    swipeStartRef.current = null;
    setDragOffsetY(0);
    try {
      if (getFullscreenElement()) {
        await exitAnyFullscreen();
      } else if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
      } else if (typeof el.webkitRequestFullscreen === 'function') {
        await el.webkitRequestFullscreen();
      }
    } catch {
      // ignore fullscreen errors
    }
    revealControls();
  }, [exitAnyFullscreen, revealControls]);

  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(getFullscreenElement());
      if (wasFullscreenRef.current && !active) {
        lastFsExitAtRef.current = Date.now();
        // Reset any stale swipe state so exiting fullscreen never triggers swipe-to-close
        swipeStartRef.current = null;
        setDragOffsetY(0);
        setControlsVisible(true);
      }
      wasFullscreenRef.current = active;
      setIsFullscreen(active);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  // Initialize video time, rate, mute, and optional autoplay on mount
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    setHasError(false);
    v.muted = initialMuted;
    v.playbackRate = initialRate;
    const applyStart = () => {
      if (initialTime > 0 && Number.isFinite(v.duration) && initialTime < v.duration - 0.15) {
        v.currentTime = initialTime;
        setCurrentTime(initialTime);
      }
      if (initialAutoPlay) {
        audioPlayer.pause();
        const p = v.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            setIsPlaying(false);
            setControlsVisible(true);
          });
        }
      }
    };
    if (v.readyState >= 1) {
      applyStart();
    } else {
      v.addEventListener('loadedmetadata', applyStart, {once: true});
    }
    return () => {
      v.removeEventListener('loadedmetadata', applyStart);
      clearHideTimer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  // Keyboard shortcuts & back button
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (getFullscreenElement()) {
          void exitAnyFullscreen().catch(() => {});
          return;
        }
        // Some browsers/WebViews fire Escape right after exiting native fullscreen
        if (Date.now() - lastFsExitAtRef.current < 450) {
          return;
        }
        handleClose();
      } else if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekBy(-5);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekBy(5);
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        void toggleFullscreen();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    const removeBack = pushBackHandler(() => {
      if (getFullscreenElement()) {
        void exitAnyFullscreen().catch(() => {});
        return true;
      }
      if (Date.now() - lastFsExitAtRef.current < 500) {
        return true;
      }
      handleClose();
      return true;
    });
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      removeBack();
    };
  }, [handleClose, exitAnyFullscreen, togglePlayPause, seekBy, toggleMute, toggleFullscreen]);

  const computeSeekRatio = useCallback((clientX: number): number => {
    const bar = seekBarRef.current;
    if (!bar) return 0;
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }, []);

  const applySeekRatio = useCallback(
    (ratio: number) => {
      const v = videoRef.current;
      const dur = v && Number.isFinite(v.duration) ? v.duration : duration;
      if (!dur || dur <= 0) return;
      const target = ratio * dur;
      if (v) v.currentTime = target;
      setCurrentTime(target);
    },
    [duration]
  );

  const handleSeekPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsSeeking(true);
    clearHideTimer();
    setControlsVisible(true);
    const ratio = computeSeekRatio(e.clientX);
    setHoverSeekRatio(ratio);
    applySeekRatio(ratio);
  };

  const handleSeekPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ratio = computeSeekRatio(e.clientX);
    setHoverSeekRatio(ratio);
    if (isSeeking) {
      applySeekRatio(ratio);
    }
  };

  const handleSeekPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isSeeking) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsSeeking(false);
    scheduleHide();
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
  const canPiP =
    typeof document !== 'undefined' &&
    Boolean((document as Document & {pictureInPictureEnabled?: boolean}).pictureInPictureEnabled);
  const canFullscreen =
    typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);

  const backdropAlpha = isFullscreen
    ? 1
    : dragOffsetY > 0
      ? Math.max(0.55, 0.98 - Math.abs(dragOffsetY) / 420)
      : 0.98;
  const canExitBySwipe = !isFullscreen && Date.now() - lastFsExitAtRef.current >= 450;

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label="Видеоплеер"
      data-no-double-tap="true"
      onMouseMove={revealControls}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      style={{backgroundColor: `rgba(5, 5, 7, ${backdropAlpha})`}}
      className="fixed inset-0 z-[120] flex flex-col select-none"
    >
      {/* Top bar */}
      <div
        className={`flex shrink-0 items-center justify-between gap-3 px-3 sm:px-5 py-3 safe-pt safe-pl safe-pr transition-opacity duration-200 ${
          controlsVisible || !isPlaying || hasError ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-white">
            {title || 'Видео'}
          </div>
          {subtitle && (
            <div className="truncate text-[11px] text-white/60">{subtitle}</div>
          )}
        </div>

        <div className="flex items-center gap-1 rounded-2xl border border-white/[0.12] bg-[#121215]/92 p-1 shrink-0">
          {canDownload && onDownload && (
            <button
              type="button"
              onClick={onDownload}
              disabled={downloading}
              title="Скачать видео"
              aria-label="Скачать видео"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-white/90 transition-colors hover:bg-white/[0.1] hover:text-white disabled:opacity-40 cursor-pointer"
            >
              {downloading ? (
                <Loader2 className="h-[18px] w-[18px] animate-spin text-white/90" />
              ) : (
                <Download className="h-[18px] w-[18px]" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={handleClose}
            title="Закрыть (Esc)"
            aria-label="Закрыть видеоплеер"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-white/90 transition-colors hover:bg-white/[0.12] hover:text-white cursor-pointer"
          >
            <X className="h-[19px] w-[19px]" />
          </button>
        </div>
      </div>

      {/* Center viewport */}
      <div
        className="relative flex flex-1 min-h-0 items-center justify-center overflow-hidden px-2 sm:px-6"
        onClick={(e) => {
          e.stopPropagation();
          revealControls();
        }}
        onTouchStart={(e) => {
          if (e.touches.length === 1 && !isFullscreen) {
            swipeStartRef.current = {y: e.touches[0].clientY, active: true};
          }
        }}
        onTouchMove={(e) => {
          const st = swipeStartRef.current;
          if (!st || !st.active || isFullscreen || e.touches.length !== 1) return;
          const dy = e.touches[0].clientY - st.y;
          if (dy > 12) {
            setDragOffsetY(dy);
          }
        }}
        onTouchEnd={() => {
          const st = swipeStartRef.current;
          swipeStartRef.current = null;
          if (st && canExitBySwipe && dragOffsetY > 110) {
            handleClose();
          } else {
            setDragOffsetY(0);
          }
        }}
        onTouchCancel={() => {
          swipeStartRef.current = null;
          setDragOffsetY(0);
        }}
      >
        <video
          ref={videoRef}
          src={src}
          poster={poster || undefined}
          playsInline
          preload="auto"
          onClick={handleViewportClick}
          style={
            dragOffsetY > 0
              ? {transform: `translate3d(0, ${dragOffsetY}px, 0) scale(${Math.max(0.88, 1 - dragOffsetY / 900)})`}
              : undefined
          }
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            if (Number.isFinite(v.duration)) setDuration(v.duration);
            setMuted(v.muted);
            setVolume(v.muted ? 0 : v.volume);
          }}
          onDurationChange={(e) => {
            const v = e.currentTarget;
            if (Number.isFinite(v.duration)) setDuration(v.duration);
          }}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (!isSeeking) setCurrentTime(v.currentTime);
            if (v.buffered.length > 0) {
              setBufferedEnd(v.buffered.end(v.buffered.length - 1));
            }
          }}
          onProgress={(e) => {
            const v = e.currentTarget;
            if (v.buffered.length > 0) {
              setBufferedEnd(v.buffered.end(v.buffered.length - 1));
            }
          }}
          onPlay={() => {
            audioPlayer.pause();
            announceMediaPlay('fullscreen-video');
            setIsPlaying(true);
            setHasError(false);
            scheduleHide();
          }}
          onPlaying={() => {
            setIsPlaying(true);
            setIsBuffering(false);
            setHasError(false);
            scheduleHide();
          }}
          onPause={() => {
            clearActiveMediaOwner('fullscreen-video');
            setIsPlaying(false);
            setControlsVisible(true);
            clearHideTimer();
          }}
          onWaiting={() => setIsBuffering(true)}
          onCanPlay={() => setIsBuffering(false)}
          onEnded={() => {
            clearActiveMediaOwner('fullscreen-video');
            setIsPlaying(false);
            setIsBuffering(false);
            setControlsVisible(true);
            clearHideTimer();
          }}
          onError={() => {
            setIsPlaying(false);
            setIsBuffering(false);
            setHasError(true);
            setControlsVisible(true);
            clearHideTimer();
          }}
          className={`max-h-full max-w-full bg-black object-contain ${
            isFullscreen ? 'rounded-none' : 'rounded-lg'
          }`}
        />

        {/* Centered playback state overlay */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          {hasError ? (
            <div
              onClick={(e) => e.stopPropagation()}
              className="pointer-events-auto flex flex-col items-center gap-3 rounded-2xl border border-white/15 bg-[#0e0e10]/95 px-5 py-4 text-center"
            >
              <span className="text-sm font-medium text-white">
                Не удалось воспроизвести видео
              </span>
              {onRetry && (
                <button
                  type="button"
                  onClick={() => {
                    setHasError(false);
                    onRetry();
                  }}
                  className="rounded-xl bg-white/90 px-4 py-1.5 text-xs font-semibold text-black transition hover:bg-white cursor-pointer"
                >
                  Повторить загрузку
                </button>
              )}
            </div>
          ) : isBuffering ? (
            <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/20 bg-black/70">
              <Loader2 className="h-7 w-7 animate-spin text-white" />
            </div>
          ) : !isPlaying ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                togglePlayPause();
              }}
              aria-label="Воспроизвести"
              className="pointer-events-auto flex h-16 w-16 items-center justify-center rounded-full border border-white/25 bg-black/70 text-white transition-transform hover:scale-105 active:scale-95 cursor-pointer"
            >
              <Play className="h-7 w-7 translate-x-[1.5px] fill-white" />
            </button>
          ) : null}
        </div>

        {/* Double-tap seek feedback (Telegram style) */}
        {seekFeedback && (
          <div
            key={seekFeedback.key}
            className={`pointer-events-none absolute inset-y-0 z-20 flex w-[38%] max-w-[300px] items-center justify-center ${
              seekFeedback.side === 'left'
                ? 'left-0 rounded-r-[999px] bg-gradient-to-r from-white/[0.11] via-white/[0.06] to-transparent'
                : 'right-0 rounded-l-[999px] bg-gradient-to-l from-white/[0.11] via-white/[0.06] to-transparent'
            }`}
          >
            <div className="flex flex-col items-center gap-1 rounded-2xl border border-white/[0.14] bg-black/70 px-4 py-2.5 text-white">
              {seekFeedback.side === 'left' ? (
                <ChevronsLeft className="h-6 w-6 text-white/95" />
              ) : (
                <ChevronsRight className="h-6 w-6 text-white/95" />
              )}
              <span className="font-mono-num text-xs font-medium text-white/95 whitespace-nowrap">
                {seekFeedback.side === 'left' ? '-' : '+'}
                {seekFeedback.amount} сек
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Bottom control bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`shrink-0 px-3 sm:px-6 pb-3 sm:pb-5 pt-2 safe-pb safe-pl safe-pr transition-opacity duration-200 ${
          controlsVisible || !isPlaying || hasError ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="mx-auto max-w-4xl rounded-2xl border border-white/[0.14] bg-[#101012]/90 px-3.5 sm:px-4 py-2.5 sm:py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
          {/* Interactive seek bar (neutral white + dark smoked glass) */}
          <div
            ref={seekBarRef}
            onPointerDown={handleSeekPointerDown}
            onPointerMove={handleSeekPointerMove}
            onPointerUp={handleSeekPointerUp}
            onPointerLeave={() => {
              if (!isSeeking) setHoverSeekRatio(null);
            }}
            role="slider"
            aria-label="Перемотка видео"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            className="group relative flex h-6 w-full cursor-pointer items-center touch-none"
          >
            {hoverSeekRatio !== null && duration > 0 && (
              <div
                style={{left: `${Math.max(4, Math.min(96, hoverSeekRatio * 100))}%`}}
                className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded-md border border-white/[0.14] bg-[#141416]/95 px-1.5 py-0.5 font-mono-num text-[10px] text-white/95"
              >
                {formatAudioTime(hoverSeekRatio * duration)}
              </div>
            )}
            <div className="relative h-1.5 w-full overflow-hidden rounded-full border border-white/[0.1] bg-black/60 shadow-[inset_0_1px_2px_rgba(0,0,0,0.55)] transition-[height] duration-150 group-hover:h-2">
              {hoverSeekRatio !== null && (
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-white/[0.1]"
                  style={{width: `${hoverSeekRatio * 100}%`}}
                />
              )}
              <div
                className="absolute inset-y-0 left-0 rounded-full bg-white/[0.18]"
                style={{width: `${bufferedPct}%`}}
              />
              <div
                className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-white/[0.72] via-white/[0.86] to-white/[0.95] shadow-[inset_0_1px_0_rgba(255,255,255,0.4)]"
                style={{width: `${progressPct}%`}}
              />
            </div>
            <div
              className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/35 bg-white/[0.94] ring-1 ring-white/45 shadow-[0_1px_4px_rgba(0,0,0,0.65)] transition-transform duration-150 ${
                isSeeking ? 'scale-125' : 'group-hover:scale-110'
              }`}
              style={{left: `${progressPct}%`}}
            />
          </div>

          {/* Controls row */}
          <div className="mt-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 sm:gap-1.5 min-w-0">
              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white transition-colors hover:bg-white/[0.12] cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="h-[19px] w-[19px] fill-white" />
                ) : (
                  <Play className="h-[19px] w-[19px] translate-x-[1px] fill-white" />
                )}
              </button>

              <button
                type="button"
                onClick={() => seekBy(-10)}
                title="Назад 10 сек"
                aria-label="Назад 10 секунд"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white/85 transition-colors hover:bg-white/[0.1] hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => seekBy(10)}
                title="Вперёд 10 сек"
                aria-label="Вперёд 10 секунд"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white/85 transition-colors hover:bg-white/[0.1] hover:text-white cursor-pointer"
              >
                <RotateCw className="h-4 w-4" />
              </button>

              <span className="ml-1 font-mono-num text-[11px] sm:text-xs text-white/85 whitespace-nowrap">
                {formatAudioTime(currentTime)}
                <span className="text-white/45"> / {formatAudioTime(duration)}</span>
              </span>
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <button
                type="button"
                onClick={cycleRate}
                title="Скорость воспроизведения"
                aria-label="Скорость воспроизведения"
                className="flex h-8 min-w-[42px] items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] px-2 font-mono-num text-[11px] font-semibold text-white/90 transition-colors hover:bg-white/[0.14] cursor-pointer"
              >
                {playbackRate}x
              </button>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted ? 'Включить звук' : 'Выключить звук'}
                  className="flex h-8 w-8 items-center justify-center rounded-xl text-white/85 transition-colors hover:bg-white/[0.1] hover:text-white cursor-pointer"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="h-[17px] w-[17px]" />
                  ) : (
                    <Volume2 className="h-[17px] w-[17px]" />
                  )}
                </button>
                <div className="relative hidden sm:flex h-5 w-16 items-center">
                  <div className="relative h-1 w-full overflow-hidden rounded-full border border-white/[0.1] bg-black/55">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-white/70 to-white/95"
                      style={{width: `${(muted ? 0 : volume) * 100}%`}}
                    />
                  </div>
                  <div
                    className="pointer-events-none absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/35 bg-white/95 ring-1 ring-white/40 shadow-[0_1px_3px_rgba(0,0,0,0.6)]"
                    style={{left: `${(muted ? 0 : volume) * 100}%`}}
                  />
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(e) => handleVolumeChange(Number(e.target.value))}
                    aria-label="Громкость"
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                </div>
              </div>

              {canPiP && (
                <button
                  type="button"
                  onClick={() => void togglePiP()}
                  title="Картинка в картинке"
                  aria-label="Картинка в картинке"
                  className="hidden sm:flex h-8 w-8 items-center justify-center rounded-xl text-white/85 transition-colors hover:bg-white/[0.1] hover:text-white cursor-pointer"
                >
                  <PictureInPicture2 className="h-4 w-4" />
                </button>
              )}

              {canFullscreen && (
                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  title={isFullscreen ? 'Выйти из полного экрана' : 'Во весь экран'}
                  aria-label={isFullscreen ? 'Выйти из полного экрана' : 'Во весь экран'}
                  className="flex h-8 w-8 items-center justify-center rounded-xl text-white/85 transition-colors hover:bg-white/[0.1] hover:text-white cursor-pointer"
                >
                  {isFullscreen ? (
                    <Minimize className="h-4 w-4" />
                  ) : (
                    <Maximize className="h-4 w-4" />
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
