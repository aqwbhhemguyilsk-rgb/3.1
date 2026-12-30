import React, {startTransition, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  ArrowLeft,
  Bluetooth,
  Check,
  Download,
  Forward,
  ListMusic,
  Loader2,
  Music,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  X,
} from 'lucide-react';
import {
  audioPlayer,
  formatAudioTime,
  type AudioPlayerSnapshot,
} from '../services/audioPlayer';
import {
  audioOutputService,
  type AudioOutputState,
} from '../services/audioOutputService';
import {
  MAX_USER_PLAYLIST_TRACKS,
  addCandidatesToPlaylist,
  fetchAllTelegramMusic,
  getProtectedPlaylistCoverUrlSync,
  getRuntimeMusicCatalog,
  loadCachedMusicCatalog,
  loadPlaylistPlayMode,
  loadProtectedPlaylistCoverUrl,
  loadUserPlaylist,
  pickerCandidateToPlaylistItem,
  preloadPlaylistIntoMemory,
  refreshSavedPlaylistDocument,
  removeTrackFromUserPlaylist,
  reorderUserPlaylist,
  resolveSavedPlaylistDocument,
  saveCachedMusicCatalog,
  savePlaylistPlayMode,
  saveProtectedPlaylistCover,
  savedTrackToPlaylistItem,
  subscribeUserPlaylist,
  type PlaylistPlayMode,
  type SavedPlaylistTrack,
  type TelegramMusicCandidate,
} from '../services/playlistService';
import {telegramService} from '../services/telegramClient';
import {saveAlbumCoverToGallery} from '../utils/audioCover';
import {
  DEFAULT_COVER_PALETTE,
  extractCoverPalette,
  extractCoverPaletteFromImage,
  getCachedCoverPalette,
  lerpCoverPalette,
  rgbCss,
  type CoverPalette,
} from '../utils/coverPalette';
import {pushBackHandler, triggerHaptic} from '../utils/native';
import {useSheetDragToDismiss} from '../utils/useSheetDragToDismiss';
import {MusicEqualizer} from './MusicEqualizer';
import {PlaylistInlineLyricLine, PlaylistLyricsView} from './PlaylistLyricsView';
import {SleepTimerButton} from './SleepTimerButton';
import {VinylTonearm} from './VinylTonearm';

interface PlaylistModalProps {
  open: boolean;
  accountKey: string;
  onClose: () => void;
  onNotify?: (msg: string) => void;
  onForwardTrack?: (track: SavedPlaylistTrack) => void;
  onForwardCover?: (coverUrl: string, track: SavedPlaylistTrack) => void;
}

const MODE_OPTIONS: Array<{
  id: PlaylistPlayMode;
  label: string;
  ariaLabel?: string;
  icon: React.FC<{className?: string}>;
}> = [
  {
    id: 'repeat_one',
    label: 'Зациклить',
    ariaLabel: 'Зациклить трек',
    icon: Repeat1,
  },
  {id: 'loop', label: 'По кругу', icon: Repeat},
  {id: 'shuffle', label: 'Рандом', icon: Shuffle},
];

const PauseBarsIcon: React.FC<{className?: string}> = ({className = 'h-4 w-4'}) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <rect x="5.5" y="4" width="4.8" height="16" rx="1.8" />
    <rect x="13.7" y="4" width="4.8" height="16" rx="1.8" />
  </svg>
);

const PICKER_PAGE_SIZE = 200;

const coverRetryAfterMap = new Map<string, number>();
const inFlightCoverMap = new Map<string, Promise<string | null>>();
const COVER_RETRY_COOLDOWN_MS = 20_000;

const MAX_CONCURRENT_COVER_LOADS = 3;
let activeCoverLoads = 0;
const coverLoadQueue: Array<() => void> = [];

function scheduleCoverTask(
  taskFn: () => Promise<void>,
  isCancelled: () => boolean
): void {
  const run = () => {
    if (isCancelled()) {
      drainCoverQueue();
      return;
    }
    activeCoverLoads += 1;
    void taskFn().finally(() => {
      activeCoverLoads = Math.max(0, activeCoverLoads - 1);
      drainCoverQueue();
    });
  };
  if (activeCoverLoads < MAX_CONCURRENT_COVER_LOADS) {
    run();
  } else {
    coverLoadQueue.push(run);
  }
}

function drainCoverQueue(): void {
  while (activeCoverLoads < MAX_CONCURRENT_COVER_LOADS && coverLoadQueue.length > 0) {
    const next = coverLoadQueue.shift();
    if (next) next();
  }
}

/**
 * Isolated spinning circular progress ring subscribed directly to audioPlayer
 * so download percentage updates never re-render the rest of the playlist.
 */
const TrackDownloadSpinner: React.FC<{
  trackKey?: string;
  sizeClass?: string;
  showPercent?: boolean;
  tone?: 'dark' | 'light' | 'auto';
}> = React.memo(({trackKey, sizeClass = 'h-7 w-7', showPercent = true, tone = 'auto'}) => {
  const [percent, setPercent] = useState<number | null>(() => {
    const s = audioPlayer.getSnapshot();
    if (!s.loading) return null;
    if (trackKey && s.loadingKey && s.loadingKey !== trackKey) return null;
    return s.loadingProgress;
  });

  useEffect(() => {
    return audioPlayer.subscribe((s) => {
      if (!s.loading || (trackKey && s.loadingKey && s.loadingKey !== trackKey)) {
        setPercent(null);
        return;
      }
      setPercent(s.loadingProgress);
    });
  }, [trackKey]);

  const pct = typeof percent === 'number' ? Math.max(0, Math.min(100, Math.round(percent))) : null;
  const r = 14;
  const circumference = 2 * Math.PI * r;
  const hasRealProgress = pct !== null && pct > 0;
  const dashOffset = hasRealProgress
    ? circumference * (1 - pct / 100)
    : circumference * 0.72;

  const strokeColor =
    tone === 'dark'
      ? 'text-[#0b1120]'
      : tone === 'light'
        ? 'text-white'
        : 'text-current';

  return (
    <span
      className={`relative inline-flex ${sizeClass} shrink-0 items-center justify-center ${strokeColor}`}
      aria-label={pct !== null ? `Загрузка ${pct}%` : 'Загрузка…'}
    >
      <svg
        viewBox="0 0 36 36"
        className={`h-full w-full ${hasRealProgress ? '' : 'luna-ring-spin'}`}
      >
        <circle
          cx="18"
          cy="18"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.24"
          strokeWidth="3.2"
        />
        <circle
          cx="18"
          cy="18"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          transform={hasRealProgress ? 'rotate(-90 18 18)' : undefined}
        />
      </svg>
      {hasRealProgress && (
        <svg
          viewBox="0 0 36 36"
          className="pointer-events-none absolute inset-0 h-full w-full luna-ring-spin opacity-45"
        >
          <circle
            cx="18"
            cy="18"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray={`${circumference * 0.22} ${circumference}`}
          />
        </svg>
      )}
      {showPercent && pct !== null && pct > 0 && pct < 100 && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center font-mono-num text-[7.5px] font-bold leading-none">
          {pct}
        </span>
      )}
    </span>
  );
});

const PlaylistCoverThumb: React.FC<{
  trackId: string;
  trackKey: string;
  savedTrack?: SavedPlaylistTrack;
  candidate?: TelegramMusicCandidate;
  isCurrent: boolean;
  isPlaying: boolean;
  isLoading: boolean;
  sizeClass?: string;
  fallbackIcon?: 'music' | 'play';
  onClick: (e: React.MouseEvent) => void;
  ariaLabel: string;
  title?: string;
}> = React.memo(({
  trackId,
  trackKey,
  savedTrack,
  candidate,
  isCurrent,
  isPlaying,
  isLoading,
  sizeClass = 'h-10 w-10',
  fallbackIcon = 'music',
  onClick,
  ariaLabel,
  title,
}) => {
  const [coverUrl, setCoverUrl] = useState<string | null>(() => {
    const protectedUrl = getProtectedPlaylistCoverUrlSync(trackId);
    if (protectedUrl) return protectedUrl;
    const cached = telegramService.getCachedAudioCoverUrl(trackId);
    if (cached) return cached;
    if (isCurrent) {
      const snap = audioPlayer.getSnapshot();
      if (snap.track?.key === trackKey && snap.track.coverUrl) {
        return snap.track.coverUrl;
      }
    }
    return null;
  });
  const [failed, setFailed] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const savedRef = useRef(savedTrack);
  const candRef = useRef(candidate);
  savedRef.current = savedTrack;
  candRef.current = candidate;

  useEffect(() => {
    setFailed(false);
    const protectedUrl = getProtectedPlaylistCoverUrlSync(trackId);
    if (protectedUrl) {
      setCoverUrl(protectedUrl);
      return;
    }
    if (isCurrent) {
      const snap = audioPlayer.getSnapshot();
      if (snap.track?.key === trackKey && snap.track.coverUrl) {
        setCoverUrl(snap.track.coverUrl);
        if (savedRef.current) {
          void saveProtectedPlaylistCover(trackId, snap.track.coverUrl);
        }
        return;
      }
    }
    const cached = telegramService.getCachedAudioCoverUrl(trackId);
    if (cached) {
      setCoverUrl(cached);
      if (savedRef.current) {
        void saveProtectedPlaylistCover(trackId, cached);
      }
      return;
    }
    if (cached === null && !savedRef.current) {
      return;
    }
    const retryAfter = coverRetryAfterMap.get(trackId) ?? 0;
    if (retryAfter > Date.now() && !savedRef.current) {
      return;
    }

    let cancelled = false;
    let started = false;
    let observer: IntersectionObserver | null = null;

    const startLoad = () => {
      if (started || cancelled) return;
      started = true;
      observer?.disconnect();
      observer = null;

      scheduleCoverTask(async () => {
        if (cancelled) return;
        // 1. Check protected persistent playlist cover store before any Telegram network call
        if (savedRef.current) {
          const restored = await loadProtectedPlaylistCoverUrl(trackId).catch(() => null);
          if (restored) {
            if (!cancelled) {
              setCoverUrl(restored);
            }
            return;
          }
        }
        if (cancelled) return;
        const retryAt = coverRetryAfterMap.get(trackId) ?? 0;
        if (retryAt > Date.now()) return;

        let task = inFlightCoverMap.get(trackId);
        if (!task) {
          task = (async () => {
            try {
              const cand = candRef.current;
              const meta: SavedPlaylistTrack | null =
                savedRef.current ??
                (cand && cand.sourceChatId && cand.msgId
                  ? {
                      id: cand.id,
                      title: cand.title || 'Без названия',
                      performer: cand.performer || 'Неизвестный исполнитель',
                      duration: cand.duration || 0,
                      mimeType: cand.mimeType || 'audio/mpeg',
                      fileName: cand.fileName,
                      size: cand.size,
                      msgId: cand.msgId,
                      sourceChatId: cand.sourceChatId,
                      sourceChatTitle: cand.sourceChatTitle,
                      addedAt: 0,
                    }
                  : null);

              const doc =
                cand?.document ??
                (meta ? await resolveSavedPlaylistDocument(meta) : null);
              if (!doc) {
                coverRetryAfterMap.set(trackId, Date.now() + COVER_RETRY_COOLDOWN_MS);
                return null;
              }
              const url = await telegramService.getAudioCoverUrl(doc, {
                priority: 'normal',
                probeEmbedded: true,
                onRefreshDocument: meta
                  ? () => refreshSavedPlaylistDocument(meta)
                  : undefined,
              });
              if (url) {
                coverRetryAfterMap.delete(trackId);
                if (savedRef.current) {
                  void saveProtectedPlaylistCover(trackId, url);
                }
              } else {
                coverRetryAfterMap.set(trackId, Date.now() + COVER_RETRY_COOLDOWN_MS);
              }
              return url;
            } catch {
              coverRetryAfterMap.set(trackId, Date.now() + COVER_RETRY_COOLDOWN_MS);
              return null;
            } finally {
              inFlightCoverMap.delete(trackId);
            }
          })();
          inFlightCoverMap.set(trackId, task);
        }
        const url = await task;
        if (!cancelled && url) {
          setCoverUrl(url);
        }
      }, () => cancelled);
    };

    const el = buttonRef.current;
    if (el && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            startLoad();
          }
        },
        {rootMargin: '220px 0px'}
      );
      observer.observe(el);
    } else {
      startLoad();
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [trackId, trackKey, isCurrent]);

  const showImage = Boolean(coverUrl && !failed);
  const activeNoCover = (isCurrent || isLoading) && !showImage;

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      title={title}
      className={`luna-playlist-cover relative flex ${sizeClass} shrink-0 items-center justify-center overflow-hidden border bg-clip-padding cursor-pointer ${
        showImage ? 'rounded-full' : 'rounded-xl'
      } ${
        isCurrent || isLoading
          ? showImage
            ? 'is-active border-white/75 bg-black/50 text-white shadow-[0_3px_10px_rgba(0,0,0,0.28)]'
            : 'is-active border-white/90 bg-white text-[#090d16] shadow-[0_3px_10px_rgba(0,0,0,0.18)]'
          : showImage
            ? 'border-white/[0.3] bg-black/35 text-white'
            : 'border-white/[0.22] bg-white/[0.14] text-white'
      }`}
    >
      {showImage && (
        <>
          <img
            src={coverUrl!}
            alt=""
            decoding="async"
            onError={() => setFailed(true)}
            className={`absolute inset-0 h-full w-full object-cover ${
              isPlaying ? 'luna-vinyl-spin' : ''
            }`}
          />
          <span
            aria-hidden="true"
            className="luna-vinyl-grooves pointer-events-none absolute inset-0 rounded-full opacity-75"
          />
          <span
            aria-hidden="true"
            className="luna-vinyl-sheen pointer-events-none absolute inset-0 rounded-full opacity-65"
          />
        </>
      )}
      {isLoading ? (
        <span
          className={`relative z-10 flex h-full w-full items-center justify-center ${
            showImage ? 'bg-black/42 text-white' : 'text-[#090d16]'
          }`}
        >
          <TrackDownloadSpinner
            trackKey={trackKey}
            sizeClass="h-7 w-7"
            showPercent
            tone={showImage ? 'light' : 'dark'}
          />
        </span>
      ) : isPlaying ? (
        <span
          className={`relative z-10 flex h-full w-full items-center justify-center overflow-hidden ${
            showImage ? 'bg-black/40' : ''
          }`}
        >
          <MusicEqualizer
            playing
            bars={4}
            size="sm"
            className={
              showImage
                ? 'music-eq-white-always'
                : activeNoCover
                  ? 'music-eq-dark'
                  : 'music-eq-white'
            }
          />
        </span>
      ) : fallbackIcon === 'play' ? (
        <span
          className={`relative z-10 flex items-center justify-center ${
            showImage
              ? 'h-6 w-6 rounded-full bg-black/38 text-white shadow-sm backdrop-blur-[2px]'
              : 'h-full w-full'
          }`}
        >
          <Play className="h-3.5 w-3.5 fill-current translate-x-[0.5px]" />
        </span>
      ) : !showImage ? (
        <Music className="h-4 w-4" />
      ) : (
        <span
          aria-hidden="true"
          className="luna-vinyl-hole-sm pointer-events-none relative z-10 h-[8px] w-[8px] shrink-0"
        />
      )}
    </button>
  );
});

/**
 * Minimal full-screen cover viewer with blurred backdrop and strictly
 * two actions: "Скачать" and "Переслать". Tap outside or press Esc/Back to close.
 */
const PlaylistCoverPreview: React.FC<{
  coverUrl: string;
  track: SavedPlaylistTrack;
  onClose: () => void;
  onDownload: () => void;
  downloading: boolean;
  onForward: () => void;
  onCoverUpgraded?: (hdUrl: string) => void;
}> = ({coverUrl, track, onClose, onDownload, downloading, onForward, onCoverUpgraded}) => {
  const [displayUrl, setDisplayUrl] = useState(coverUrl);
  const upgradedRef = useRef(false);

  useEffect(() => {
    setDisplayUrl(coverUrl);
    upgradedRef.current = false;
  }, [coverUrl]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    const removeBack = pushBackHandler(() => {
      onClose();
      return true;
    });
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      removeBack();
    };
  }, [onClose]);

  const handleImageLoad = useCallback(
    (e: React.SyntheticEvent<HTMLImageElement>) => {
      if (upgradedRef.current) return;
      const img = e.currentTarget;
      if (img.naturalWidth >= 500 && img.naturalHeight >= 500) return;
      upgradedRef.current = true;
      const snap = audioPlayer.getSnapshot();
      const matchUrl =
        snap.track?.url &&
        (snap.track.key.endsWith(`:${track.id}`) ||
          snap.activeItem?.profileTrack?.id === track.id)
          ? snap.track.url
          : null;
      void telegramService
        .upgradeAudioCoverFromEmbedded(null, {
          audioUrl: matchUrl,
          docId: track.id,
          chatId: track.sourceChatId,
          msgId: track.msgId,
          minCurrentArea: img.naturalWidth * img.naturalHeight,
        })
        .then((hdUrl) => {
          if (!hdUrl) return;
          setDisplayUrl(hdUrl);
          onCoverUpgraded?.(hdUrl);
          void saveProtectedPlaylistCover(track.id, hdUrl, {overwrite: true});
        });
    },
    [track.id, track.sourceChatId, track.msgId, onCoverUpgraded]
  );

  return ReactDOM.createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Обложка"
      onClick={onClose}
      className="luna-playlist-backdrop-enter fixed inset-0 z-[9999] flex flex-col items-center justify-center gap-5 overflow-hidden p-5 select-none"
      style={{contain: 'layout style paint'}}
    >
      {/* Pre-isolated GPU blurred ambient cover layer (no per-frame re-blur over live vinyl/equalizer!) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[#05070b]"
        style={{transform: 'translate3d(0,0,0)', contain: 'strict'}}
      >
        <img
          src={displayUrl}
          alt=""
          decoding="async"
          style={{transform: 'translate3d(0,0,0) scale(1.18)', willChange: 'opacity'}}
          className="absolute inset-0 h-full w-full object-cover opacity-55 blur-2xl"
        />
        <div className="absolute inset-0 bg-black/48" />
      </div>

      <div
        onClick={(e) => e.stopPropagation()}
        style={{willChange: 'transform, opacity'}}
        className="luna-playlist-modal-enter relative z-10 aspect-square w-[min(86vw,400px)] overflow-hidden rounded-3xl border border-white/25 bg-black/30 shadow-[0_24px_64px_rgba(0,0,0,0.55)]"
      >
        <img
          src={displayUrl}
          alt={track.title || 'Обложка'}
          draggable={false}
          decoding="async"
          fetchPriority="high"
          onLoad={handleImageLoad}
          className="h-full w-full object-cover"
        />
      </div>

      <div
        onClick={(e) => e.stopPropagation()}
        style={{willChange: 'transform, opacity'}}
        className="luna-playlist-modal-enter relative z-10 flex items-center justify-center gap-3"
      >
        <button
          type="button"
          disabled={downloading}
          onClick={onDownload}
          className="tap-bounce flex h-11 items-center gap-2 rounded-full border border-white/25 bg-white/15 px-5 text-[14px] font-medium text-white shadow-[0_8px_24px_rgba(0,0,0,0.3)] transition-colors hover:bg-white/25 disabled:opacity-60 cursor-pointer"
        >
          {downloading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          <span>Скачать</span>
        </button>

        <button
          type="button"
          onClick={onForward}
          className="tap-bounce flex h-11 items-center gap-2 rounded-full border border-white/25 bg-white/15 px-5 text-[14px] font-medium text-white shadow-[0_8px_24px_rgba(0,0,0,0.3)] transition-colors hover:bg-white/25 cursor-pointer"
        >
          <Forward className="h-4 w-4" />
          <span>Переслать</span>
        </button>
      </div>
    </div>,
    document.body
  );
};

/**
 * Large square album artwork shown above the "Воспроизвести всё" button
 * whenever the active (or first) playlist track has a real cover photo.
 * Renders nothing if no cover photo exists so the layout stays compact.
 */
const PlaylistHeroCover: React.FC<{
  track: SavedPlaylistTrack | null;
  accountKey: string;
  onNotify?: (msg: string) => void;
  onForwardCover?: (coverUrl: string, track: SavedPlaylistTrack) => void;
}> = React.memo(({track, accountKey, onNotify, onForwardCover}) => {
  const trackId = track?.id ?? '';
  const trackKey = track ? `luna-playlist:${accountKey}:${track.id}` : '';
  const [coverUrl, setCoverUrl] = useState<string | null>(() => {
    if (!trackId) return null;
    const protectedUrl = getProtectedPlaylistCoverUrlSync(trackId);
    if (protectedUrl) return protectedUrl;
    const snap = audioPlayer.getSnapshot();
    if (snap.track?.key === trackKey && snap.track.coverUrl) {
      return snap.track.coverUrl;
    }
    const cached = telegramService.getCachedAudioCoverUrl(trackId);
    return cached ?? null;
  });
  const [isHeroPlaying, setIsHeroPlaying] = useState<boolean>(() => {
    if (!trackId) return false;
    const s = audioPlayer.getSnapshot();
    return Boolean(s.playing && !s.loading && s.track?.key === trackKey);
  });
  const [failed, setFailed] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const trackRef = React.useRef(track);
  trackRef.current = track;

  useEffect(() => {
    setPreviewOpen(false);
  }, [trackId]);

  // Keep synced with live audioPlayer coverUrl (e.g. embedded ID3/FLAC artwork) and play state
  useEffect(() => {
    if (!trackId) {
      setCoverUrl(null);
      setIsHeroPlaying(false);
      return;
    }
    const checkSnap = (s: AudioPlayerSnapshot) => {
      const nextPlaying = Boolean(s.playing && !s.loading && s.track?.key === trackKey);
      setIsHeroPlaying((prev) => (prev === nextPlaying ? prev : nextPlaying));
      if (s.track?.key === trackKey && s.track.coverUrl) {
        setFailed(false);
        setCoverUrl(s.track.coverUrl);
        void saveProtectedPlaylistCover(trackId, s.track.coverUrl);
      }
    };
    checkSnap(audioPlayer.getSnapshot());
    return audioPlayer.subscribe(checkSnap);
  }, [trackId, trackKey]);

  useEffect(() => {
    setFailed(false);
    if (!trackId) {
      setCoverUrl(null);
      return;
    }
    const protectedUrl = getProtectedPlaylistCoverUrlSync(trackId);
    if (protectedUrl) {
      setCoverUrl(protectedUrl);
      return;
    }
    const snap = audioPlayer.getSnapshot();
    if (snap.track?.key === trackKey && snap.track.coverUrl) {
      setCoverUrl(snap.track.coverUrl);
      void saveProtectedPlaylistCover(trackId, snap.track.coverUrl);
      return;
    }
    const cached = telegramService.getCachedAudioCoverUrl(trackId);
    if (cached) {
      setCoverUrl(cached);
      void saveProtectedPlaylistCover(trackId, cached);
      return;
    }
    setCoverUrl(null);
    let cancelled = false;
    void (async () => {
      try {
        // 1. Check protected persistent IndexedDB store first (zero network latency)
        const restored = await loadProtectedPlaylistCoverUrl(trackId).catch(() => null);
        if (restored) {
          if (!cancelled) {
            setCoverUrl(restored);
          }
          return;
        }
        const current = trackRef.current;
        if (!current || cancelled) return;
        const doc = await resolveSavedPlaylistDocument(current);
        if (!doc || cancelled) return;
        const activeSnap = audioPlayer.getSnapshot();
        const audioUrl =
          activeSnap.track?.key === trackKey ? activeSnap.track.url : null;
        const url = await telegramService.getAudioCoverUrl(doc, {
          priority: 'high',
          audioUrl,
          probeEmbedded: true,
          onRefreshDocument: () => refreshSavedPlaylistDocument(current),
        });
        if (url) {
          void saveProtectedPlaylistCover(trackId, url);
        }
        if (!cancelled && url) {
          coverRetryAfterMap.delete(trackId);
          setCoverUrl(url);
        }
      } catch {
        // ignore cover fetch errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [trackId, trackKey]);

  const handleDownload = useCallback(async () => {
    if (!coverUrl || !track || downloading) return;
    setDownloading(true);
    triggerHaptic('light');
    try {
      const res = await saveAlbumCoverToGallery(coverUrl, track.title);
      onNotify?.(res.message);
    } finally {
      setDownloading(false);
    }
  }, [coverUrl, track, downloading, onNotify]);

  const handleForward = useCallback(() => {
    if (!track || !coverUrl) return;
    triggerHaptic('light');
    setPreviewOpen(false);
    onForwardCover?.(coverUrl, track);
  }, [coverUrl, track, onForwardCover]);

  const paletteHostRef = useRef<HTMLDivElement | null>(null);
  const beatWrapRef = useRef<HTMLDivElement | null>(null);
  const glowRef = useRef<HTMLDivElement | null>(null);
  const ring1Ref = useRef<HTMLDivElement | null>(null);
  const ring2Ref = useRef<HTMLDivElement | null>(null);
  const ring3Ref = useRef<HTMLDivElement | null>(null);
  const barRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const currentPaletteRef = useRef<CoverPalette>(DEFAULT_COVER_PALETTE);
  const targetPaletteRef = useRef<CoverPalette>(DEFAULT_COVER_PALETTE);
  const paletteRafRef = useRef<number | null>(null);
  const EQ_BAR_COUNT = 24;

  const eqAngles = useMemo(
    () => Array.from({length: EQ_BAR_COUNT}, (_, i) => (i * 360) / EQ_BAR_COUNT),
    []
  );

  const applyPaletteVars = useCallback((p: CoverPalette) => {
    const host = paletteHostRef.current;
    if (!host) return;
    host.style.setProperty('--beat-primary', rgbCss(p.primary));
    host.style.setProperty('--beat-secondary', rgbCss(p.secondary));
    host.style.setProperty('--beat-highlight', rgbCss(p.highlight));
    host.style.setProperty('--beat-ring-2', rgbCss(p.ringSecondary));
    host.style.setProperty('--beat-bar-base', rgbCss(p.barBase));
    host.style.setProperty('--beat-border', rgbCss(p.border));
    host.style.setProperty('--beat-accent-light', rgbCss(p.accentLight));
    host.style.setProperty('--beat-secondary-light', rgbCss(p.secondaryLight));
  }, []);

  const transitionToPalette = useCallback(
    (next: CoverPalette, instant = false) => {
      const prevTarget = targetPaletteRef.current;
      const sameTarget =
        !instant &&
        prevTarget.primary[0] === next.primary[0] &&
        prevTarget.primary[1] === next.primary[1] &&
        prevTarget.primary[2] === next.primary[2] &&
        prevTarget.secondary[0] === next.secondary[0] &&
        prevTarget.secondary[1] === next.secondary[1] &&
        prevTarget.secondary[2] === next.secondary[2];
      if (sameTarget && paletteHostRef.current) return;

      targetPaletteRef.current = next;
      if (paletteRafRef.current !== null) {
        window.cancelAnimationFrame(paletteRafRef.current);
        paletteRafRef.current = null;
      }
      if (instant) {
        currentPaletteRef.current = next;
        applyPaletteVars(next);
        return;
      }
      const from = currentPaletteRef.current;
      const start = performance.now();
      const durationMs = 420;
      const step = (now: number) => {
        const rawT = Math.min(1, (now - start) / durationMs);
        // Smooth cubic ease-out
        const eased = 1 - Math.pow(1 - rawT, 3);
        const blended = lerpCoverPalette(from, next, eased);
        currentPaletteRef.current = blended;
        applyPaletteVars(blended);
        if (rawT < 1) {
          paletteRafRef.current = window.requestAnimationFrame(step);
        } else {
          paletteRafRef.current = null;
        }
      };
      paletteRafRef.current = window.requestAnimationFrame(step);
    },
    [applyPaletteVars]
  );

  // Extract and smoothly apply the track cover's dominant color palette
  useEffect(() => {
    if (!coverUrl || failed) {
      transitionToPalette(DEFAULT_COVER_PALETTE, true);
      return;
    }
    let cancelled = false;
    const cached = getCachedCoverPalette(coverUrl);
    if (cached) {
      transitionToPalette(cached, !paletteHostRef.current);
      return;
    }
    void extractCoverPalette(coverUrl).then((extracted) => {
      if (cancelled) return;
      if (extracted) {
        transitionToPalette(extracted, false);
      } else {
        transitionToPalette(DEFAULT_COVER_PALETTE, false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [coverUrl, failed, transitionToPalette]);

  // Cancel any in-flight palette transition on unmount
  useEffect(() => {
    return () => {
      if (paletteRafRef.current !== null) {
        window.cancelAnimationFrame(paletteRafRef.current);
        paletteRafRef.current = null;
      }
    };
  }, []);

  // Re-apply current palette whenever the host node mounts (e.g. cover becomes available)
  useEffect(() => {
    if (coverUrl && !failed) {
      applyPaletteVars(currentPaletteRef.current);
    }
  }, [coverUrl, failed, applyPaletteVars]);

  useEffect(() => {
    const el = beatWrapRef.current;
    if (!el || !trackId || !coverUrl || failed) return;

    let rafId: number | null = null;
    let running = false;
    let isPlaying = false;
    let playRamp = 0;
    let isDocVisible = typeof document === 'undefined' ? true : !document.hidden;
    let isInView = true;
    let smoothScale = 1;
    let smoothGlow = 0;
    let bassFast = 0;
    let bassSlow = 0.18;
    let prevRawBass = 0;
    let kickFluxAvg = 0.04;
    let kickFluxDev = 0.03;
    let peakBass = 0.42;
    let hitImpulse = 0;
    let snareFast = 0;
    let snareSlow = 0.14;
    let prevRawSnare = 0;
    let snareFluxAvg = 0.03;
    let snareImpulse = 0;
    let lastTs = 0;
    let lastKickAt = 0;
    let lastRingAt = 0;
    let lastSnareAt = 0;
    let lastWrapScale = -1;
    let lastGlowScale = -1;
    let lastGlowOp = -1;
    let prevBins: Float32Array | null = null;
    const barSlow = new Float32Array(EQ_BAR_COUNT).fill(0.16);
    const barPeak = new Float32Array(EQ_BAR_COUNT).fill(0.38);
    const barSmooth = new Float32Array(EQ_BAR_COUNT);
    const barDisplay = new Float32Array(EQ_BAR_COUNT);
    const lastBarSy = new Float32Array(EQ_BAR_COUNT).fill(-1);
    const lastBarOp = new Float32Array(EQ_BAR_COUNT).fill(-1);
    // Non-uniform reach profile so some bars shoot out farther on beats while others stay compact
    const barReach = new Float32Array([
      1.38, 0.82, 1.18, 0.72, 1.48, 0.88,
      1.12, 0.68, 1.42, 0.78, 1.24, 0.86,
      1.34, 0.76, 1.16, 0.92, 1.46, 0.74,
      1.22, 0.84, 1.32, 0.70, 1.14, 0.88,
    ]);
    // Per-bar transient sensitivity bias so neighbors react distinctly on kicks vs snares/hats
    const barBeatWeight = new Float32Array([
      0.95, 0.35, 0.78, 0.28, 1.0, 0.42,
      0.66, 0.22, 0.88, 0.38, 0.72, 0.30,
      0.92, 0.32, 0.80, 0.45, 0.98, 0.26,
      0.74, 0.36, 0.86, 0.24, 0.68, 0.40,
    ]);
    const rings = [
      {active: false, progress: 0, strength: 0.7},
      {active: false, progress: 0, strength: 0.7},
      {active: false, progress: 0, strength: 0.7},
    ];
    const lastRingScale = new Float32Array(3).fill(-1);
    const lastRingOp = new Float32Array(3).fill(-1);
    const ringEls: Array<HTMLDivElement | null> = [
      ring1Ref.current,
      ring2Ref.current,
      ring3Ref.current,
    ];

    // Cache precomputed logarithmic EQ band bounds so we never call Math.pow() per frame
    let cachedBandsKey = '';
    let cachedKickStart = 1;
    let cachedKickEnd = 6;
    let cachedPunchEnd = 12;
    let cachedSnareStart = 60;
    let cachedSnareEnd = 220;
    const bandB0 = new Uint16Array(EQ_BAR_COUNT);
    const bandB1 = new Uint16Array(EQ_BAR_COUNT);
    const bandGain = new Float32Array(EQ_BAR_COUNT);

    const ensureBands = (sampleRate: number, fftSize: number, len: number) => {
      const key = `${sampleRate}:${fftSize}:${len}`;
      if (key === cachedBandsKey) return;
      cachedBandsKey = key;
      const hzPerBin = sampleRate / fftSize;
      // Sharp sub-bass + kick body (34–130 Hz) and upper punch (130–255 Hz)
      cachedKickStart = Math.max(1, Math.floor(34 / hzPerBin));
      cachedKickEnd = Math.min(len, Math.max(cachedKickStart + 2, Math.ceil(130 / hzPerBin)));
      cachedPunchEnd = Math.min(len, Math.max(cachedKickEnd + 2, Math.ceil(255 / hzPerBin)));
      // Snare snap / clap / hi-hat presence (1.5–7.5 kHz)
      cachedSnareStart = Math.max(cachedPunchEnd, Math.floor(1500 / hzPerBin));
      cachedSnareEnd = Math.min(len, Math.max(cachedSnareStart + 4, Math.ceil(7500 / hzPerBin)));

      if (!prevBins || prevBins.length !== cachedSnareEnd) {
        prevBins = new Float32Array(cachedSnareEnd);
      } else {
        prevBins.fill(0);
      }

      const minFreq = 40;
      const maxFreq = Math.min(12000, sampleRate * 0.45);
      const freqRatio = maxFreq / minFreq;
      // Scramble frequency slots cleanly around the circle so tall bass & crisp treble spikes alternate organically
      const half = EQ_BAR_COUNT / 2;
      for (let i = 0; i < EQ_BAR_COUNT; i++) {
        const pairIdx = i < half ? i : EQ_BAR_COUNT - 1 - i;
        const mappedSlot = ((pairIdx * 5) % half) / half;
        const nextSlot = mappedSlot + 1 / half;
        const f0 = minFreq * Math.pow(freqRatio, mappedSlot);
        const f1 = minFreq * Math.pow(freqRatio, Math.min(1, nextSlot));
        const b0 = Math.max(1, Math.min(len - 1, Math.floor(f0 / hzPerBin)));
        const b1 = Math.max(b0 + 1, Math.min(len, Math.ceil(f1 / hzPerBin)));
        bandB0[i] = b0;
        bandB1[i] = b1;
        bandGain[i] = 0.92 + mappedSlot * 0.88;
      }
    };

    const damp = (current: number, target: number, lambda: number, dt: number) =>
      current + (target - current) * (1 - Math.exp(-lambda * dt));

    const resetStyle = () => {
      el.style.transform = 'translate3d(0,0,0) scale(1)';
      lastWrapScale = 1;
      const glowEl = glowRef.current;
      if (glowEl) {
        glowEl.style.opacity = '0';
        glowEl.style.transform = 'translate3d(0,0,0) scale(0.92)';
        lastGlowScale = 0.92;
        lastGlowOp = 0;
      }
      ringEls[0] = ring1Ref.current;
      ringEls[1] = ring2Ref.current;
      ringEls[2] = ring3Ref.current;
      for (let i = 0; i < 3; i++) {
        rings[i].active = false;
        rings[i].progress = 0;
        lastRingScale[i] = 0.92;
        lastRingOp[i] = 0;
        const rEl = ringEls[i];
        if (rEl) {
          rEl.style.opacity = '0';
          rEl.style.transform = 'translate3d(0,0,0) scale(0.92)';
        }
      }
      playRamp = 0;
      for (let i = 0; i < EQ_BAR_COUNT; i++) {
        barSlow[i] = 0.16;
        barPeak[i] = 0.38;
        barSmooth[i] = 0;
        barDisplay[i] = 0;
        lastBarSy[i] = 0.28;
        lastBarOp[i] = 0.30;
        const bar = barRefs.current[i];
        if (bar) {
          bar.style.transform = 'translate3d(0,0,0) scaleY(0.28)';
          bar.style.opacity = '0.30';
        }
      }
    };

    resetStyle();

    const triggerRing = (now: number, strength: number) => {
      const minCooldown = strength > 0.72 ? 220 : 300;
      if (now - lastRingAt < minCooldown || strength < 0.28) return;
      // Pick an inactive ring or recycle the oldest one if a rapid drop arrives
      let targetIdx = -1;
      let maxProg = -1;
      for (let i = 0; i < 3; i++) {
        if (!rings[i].active) {
          targetIdx = i;
          break;
        }
        if (rings[i].progress > maxProg) {
          maxProg = rings[i].progress;
          targetIdx = i;
        }
      }
      if (targetIdx < 0) return;
      if (rings[targetIdx].active && rings[targetIdx].progress < 0.65) return;
      lastRingAt = now;
      rings[targetIdx].active = true;
      rings[targetIdx].progress = 0;
      rings[targetIdx].strength = Math.max(0.35, Math.min(1, strength));
    };

    const stopLoop = () => {
      running = false;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const tick = (now: number) => {
      if (!running) return;
      if (!isDocVisible || !isInView) {
        stopLoop();
        return;
      }

      // Refresh cached refs only if React swapped them (normally identical pointers)
      ringEls[0] = ring1Ref.current;
      ringEls[1] = ring2Ref.current;
      ringEls[2] = ring3Ref.current;

      const dt =
        lastTs > 0 ? Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000)) : 1 / 60;
      lastTs = now;

      let targetScale = 1;
      let targetGlow = 0;

      if (isPlaying) {
        // Smooth ~0.28s ramp on Play so bars rise organically into the beat
        playRamp = Math.min(1, playRamp + dt / 0.28);
        const startEnv = playRamp * playRamp * (3 - 2 * playRamp);

        const node = audioPlayer.getAudioAnalyser();
        if (node && node.analyser.context.state === 'running') {
          node.analyser.getByteFrequencyData(node.data);
          const data = node.data;
          const len = data.length;
          const sampleRate = node.analyser.context.sampleRate || 48000;
          const fftSize = node.analyser.fftSize || 2048;
          ensureBands(sampleRate, fftSize, len);

          // 1. Sub-bass / Kick energy + true positive spectral flux
          let kickSum = 0;
          let kickPeak = 0;
          let kickFluxSum = 0;
          const pBins = prevBins!;
          for (let i = cachedKickStart; i < cachedKickEnd; i++) {
            const v = data[i] * (1 / 255);
            kickSum += v;
            if (v > kickPeak) kickPeak = v;
            const d = v - pBins[i];
            if (d > 0) kickFluxSum += d;
            pBins[i] = v;
          }
          const kickBins = Math.max(1, cachedKickEnd - cachedKickStart);
          const kickAvg = kickSum / kickBins;
          const kickFlux = kickFluxSum / kickBins;
          const kickEnergy = kickPeak * 0.65 + kickAvg * 0.35;

          let punchSum = 0;
          let punchFluxSum = 0;
          for (let i = cachedKickEnd; i < cachedPunchEnd; i++) {
            const v = data[i] * (1 / 255);
            punchSum += v;
            const d = v - pBins[i];
            if (d > 0) punchFluxSum += d;
            pBins[i] = v;
          }
          const punchBins = Math.max(1, cachedPunchEnd - cachedKickEnd);
          const punchAvg = punchSum / punchBins;
          const punchFlux = punchFluxSum / punchBins;
          const rawBass = kickEnergy * 0.78 + punchAvg * 0.22;
          const rawKickFlux = kickFlux * 0.76 + punchFlux * 0.24;

          // 2. Snare / Clap / Hi-hat presence + positive spectral flux
          let snareSum = 0;
          let snarePeak = 0;
          let snareFluxSum = 0;
          for (let i = cachedSnareStart; i < cachedSnareEnd; i++) {
            const v = data[i] * (1 / 255);
            snareSum += v;
            if (v > snarePeak) snarePeak = v;
            const d = v - pBins[i];
            if (d > 0) snareFluxSum += d;
            pBins[i] = v;
          }
          const snareBins = Math.max(1, cachedSnareEnd - cachedSnareStart);
          const snareAvg = snareSum / snareBins;
          const rawSnare = snarePeak * 0.58 + snareAvg * 0.42;
          const rawSnareFlux = snareFluxSum / snareBins;

          // Fast attack, smooth decay envelopes
          bassFast = damp(bassFast, rawBass, rawBass > bassFast ? 48 : 13, dt);
          snareFast = damp(snareFast, rawSnare, rawSnare > snareFast ? 44 : 15, dt);

          const snareRise = Math.max(0, rawSnare - prevRawSnare);
          prevRawSnare = rawSnare;
          snareFluxAvg = damp(snareFluxAvg, rawSnareFlux, 2.2, dt);
          if (snareFast < 0.035) {
            snareImpulse *= Math.exp(-10.5 * dt);
          } else {
            snareSlow = damp(snareSlow, snareFast, 2.1, dt);
            const snareExcess = Math.max(0, snareFast - snareSlow * 1.12);
            const snareHit = rawSnareFlux > snareFluxAvg * 1.6 + 0.025 || snareRise > 0.12 || snareExcess > 0.14;
            if (snareHit && now - lastSnareAt > 140) {
              lastSnareAt = now;
              const sStr = Math.min(1, Math.max(snareExcess * 3.8, rawSnareFlux * 7.2, snareRise * 3.4));
              snareImpulse = Math.max(snareImpulse, sStr);
            }
            snareImpulse *= Math.exp(-9.4 * dt);
          }

          const bassRise = Math.max(0, rawBass - prevRawBass);
          prevRawBass = rawBass;

          if (bassFast < 0.04) {
            hitImpulse *= Math.exp(-10 * dt);
          } else {
            bassSlow = damp(bassSlow, bassFast, 1.9, dt);
            peakBass = Math.max(bassFast, peakBass * Math.exp(-0.48 * dt));
            kickFluxAvg = damp(kickFluxAvg, rawKickFlux, 2.4, dt);
            const fluxAbsDev = Math.abs(rawKickFlux - kickFluxAvg);
            kickFluxDev = damp(kickFluxDev, fluxAbsDev, 2.0, dt);

            const adaptiveFluxThresh = Math.max(0.028, kickFluxAvg + kickFluxDev * 1.45);
            const excess = Math.max(0, bassFast - bassSlow * 1.05);
            const span = Math.max(0.09, peakBass - bassSlow * 0.52);
            const relBass = Math.max(0, Math.min(1, (bassFast - bassSlow * 0.58) / span));

            const fluxScore = Math.min(1, Math.max(0, (rawKickFlux - adaptiveFluxThresh * 0.72) * 9.5));
            const energyScore = Math.min(1, excess * 3.6 + bassRise * 3.2);
            const onsetScore = Math.max(fluxScore, energyScore);

            // Refractory cooldown prevents double-triggering on a single thick 808 boom
            const isKickOnset =
              (rawKickFlux > adaptiveFluxThresh || onsetScore > 0.36) &&
              now - lastKickAt > 195 &&
              bassFast > bassSlow * 0.92;

            if (isKickOnset) {
              lastKickAt = now;
              const kickStrength = Math.min(1, Math.max(onsetScore, relBass * 0.92));
              hitImpulse = Math.max(hitImpulse, kickStrength);
              if (playRamp > 0.35) {
                triggerRing(now, kickStrength);
              }
            }

            hitImpulse *= Math.exp(-7.2 * dt);

            const pulse = Math.pow(
              Math.min(1, Math.max(relBass * 0.85, hitImpulse)),
              1.04
            );
            targetScale = 1 + pulse * 0.13 * startEnv;
            targetGlow = pulse * startEnv;

            if (playRamp > 0.4 && pulse > 0.82 && now - lastKickAt > 240) {
              triggerRing(now, pulse);
            }
          }

          // 3. Per-bar logarithmic spectrum with snappy attack + silky decay
          for (let i = 0; i < EQ_BAR_COUNT; i++) {
            const b0 = bandB0[i];
            const b1 = bandB1[i];
            let sum = 0;
            let peak = 0;
            for (let b = b0; b < b1; b++) {
              const v = data[b] * (1 / 255);
              sum += v;
              if (v > peak) peak = v;
            }
            const avg = sum / (b1 - b0);
            const rawBand = Math.min(1, (avg * 0.42 + peak * 0.58) * bandGain[i]);

            barSlow[i] = damp(barSlow[i], rawBand, 1.55, dt);
            barPeak[i] = Math.max(rawBand, barPeak[i] * Math.exp(-0.46 * dt));
            const bandSpan = Math.max(0.12, barPeak[i] - barSlow[i] * 0.42);
            const relBand = Math.max(0, Math.min(1, (rawBand - barSlow[i] * 0.40) / bandSpan));

            const beatAccent =
              i % 2 === 0
                ? hitImpulse * barBeatWeight[i] * 0.84
                : snareImpulse * barBeatWeight[i] * 0.78 + hitImpulse * barBeatWeight[i] * 0.28;

            const combined = Math.min(1, Math.max(rawBand * 0.40 + relBand * 0.60, beatAccent));
            const shaped = Math.pow(combined, 1.38);
            const prev = barSmooth[i];
            barSmooth[i] = damp(prev, shaped, shaped > prev ? 52 : 12, dt);
          }

          for (let i = 0; i < EQ_BAR_COUNT; i++) {
            const left = barSmooth[(i - 1 + EQ_BAR_COUNT) % EQ_BAR_COUNT];
            const mid = barSmooth[i];
            const right = barSmooth[(i + 1) % EQ_BAR_COUNT];
            const blended = left * 0.08 + mid * 0.84 + right * 0.08;
            const prevDisp = barDisplay[i];
            const next = damp(prevDisp, blended, blended > prevDisp ? 44 : 11.5, dt);
            barDisplay[i] = next;

            const bar = barRefs.current[i];
            if (bar) {
              const sy = Math.min(2.25, 0.28 + next * 1.44 * barReach[i] * startEnv);
              const op = Math.min(0.98, 0.30 + next * 0.68 * startEnv);
              if (Math.abs(sy - lastBarSy[i]) > 0.003) {
                lastBarSy[i] = sy;
                bar.style.transform = `translate3d(0,0,0) scaleY(${sy.toFixed(3)})`;
              }
              if (Math.abs(op - lastBarOp[i]) > 0.006) {
                lastBarOp[i] = op;
                bar.style.opacity = op.toFixed(3);
              }
            }
          }
        }
      } else {
        playRamp = 0;
        hitImpulse *= Math.exp(-8.5 * dt);
        snareImpulse *= Math.exp(-9.5 * dt);
        bassFast = damp(bassFast, 0, 9, dt);
        snareFast = damp(snareFast, 0, 10, dt);
        for (let i = 0; i < EQ_BAR_COUNT; i++) {
          barSmooth[i] = damp(barSmooth[i], 0, 9, dt);
          const next = damp(barDisplay[i], 0, 9.5, dt);
          barDisplay[i] = next;
          const bar = barRefs.current[i];
          if (bar) {
            const sy = Math.min(2.25, 0.28 + next * 1.44 * barReach[i]);
            const op = Math.min(0.98, 0.30 + next * 0.68);
            if (Math.abs(sy - lastBarSy[i]) > 0.003) {
              lastBarSy[i] = sy;
              bar.style.transform = `translate3d(0,0,0) scaleY(${sy.toFixed(3)})`;
            }
            if (Math.abs(op - lastBarOp[i]) > 0.006) {
              lastBarOp[i] = op;
              bar.style.opacity = op.toFixed(3);
            }
          }
        }
      }

      smoothScale = damp(smoothScale, targetScale, targetScale > smoothScale ? 26 : 8, dt);
      smoothGlow = damp(smoothGlow, targetGlow, targetGlow > smoothGlow ? 20 : 6.2, dt);
      if (Math.abs(smoothScale - lastWrapScale) > 0.0012) {
        lastWrapScale = smoothScale;
        el.style.transform = `translate3d(0,0,0) scale(${smoothScale.toFixed(4)})`;
      }

      const glowEl = glowRef.current;
      if (glowEl) {
        const gScale = 0.93 + smoothGlow * 0.30;
        const gOpacity = isPlaying ? 0.16 + smoothGlow * 0.76 : smoothGlow * 0.76;
        if (Math.abs(gScale - lastGlowScale) > 0.002) {
          lastGlowScale = gScale;
          glowEl.style.transform = `translate3d(0,0,0) scale(${gScale.toFixed(3)})`;
        }
        if (Math.abs(gOpacity - lastGlowOp) > 0.006) {
          lastGlowOp = gOpacity;
          glowEl.style.opacity = gOpacity.toFixed(3);
        }
      }

      let anyRingActive = false;
      for (let i = 0; i < 3; i++) {
        const r = rings[i];
        const rEl = ringEls[i];
        if (!rEl || !r.active) continue;
        r.progress += dt * (1.22 + r.strength * 0.28);
        if (r.progress >= 1) {
          r.active = false;
          r.progress = 0;
          if (lastRingOp[i] !== 0) {
            lastRingOp[i] = 0;
            rEl.style.opacity = '0';
          }
          if (lastRingScale[i] !== 0.92) {
            lastRingScale[i] = 0.92;
            rEl.style.transform = 'translate3d(0,0,0) scale(0.92)';
          }
        } else {
          anyRingActive = true;
          const easeOut = 1 - Math.pow(1 - r.progress, 3);
          const rScale = 0.94 + easeOut * (0.34 + r.strength * 0.18);
          const fadeIn = Math.min(1, r.progress / 0.10);
          const fadeOut = Math.pow(1 - r.progress, 1.75);
          const rOpacity = fadeIn * fadeOut * (0.58 + r.strength * 0.32);
          if (Math.abs(rScale - lastRingScale[i]) > 0.0018) {
            lastRingScale[i] = rScale;
            rEl.style.transform = `translate3d(0,0,0) scale(${rScale.toFixed(3)})`;
          }
          if (Math.abs(rOpacity - lastRingOp[i]) > 0.005) {
            lastRingOp[i] = rOpacity;
            rEl.style.opacity = rOpacity.toFixed(3);
          }
        }
      }

      if (!isPlaying && !anyRingActive && smoothGlow < 0.01 && Math.abs(smoothScale - 1) < 0.002) {
        let barsQuiet = true;
        for (let i = 0; i < EQ_BAR_COUNT; i++) {
          if (barDisplay[i] > 0.01) {
            barsQuiet = false;
            break;
          }
        }
        if (barsQuiet) {
          stopLoop();
          resetStyle();
          return;
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const ensureLoopRunning = () => {
      if (!isPlaying || !isDocVisible || !isInView || running) return;
      running = true;
      lastTs = 0;
      playRamp = 0;
      bassFast = 0;
      bassSlow = 0.18;
      prevRawBass = 0;
      kickFluxAvg = 0.04;
      kickFluxDev = 0.03;
      peakBass = 0.42;
      hitImpulse = 0;
      snareFast = 0;
      snareSlow = 0.14;
      prevRawSnare = 0;
      snareFluxAvg = 0.03;
      snareImpulse = 0;
      lastKickAt = 0;
      lastSnareAt = 0;
      if (prevBins) prevBins.fill(0);
      rafId = window.requestAnimationFrame(tick);
    };

    const syncPlaying = (s: AudioPlayerSnapshot) => {
      const shouldPulse = s.playing && !s.loading && s.track?.key === trackKey;
      if (shouldPulse) {
        if (!isPlaying) {
          playRamp = 0;
        }
        isPlaying = true;
        ensureLoopRunning();
      } else {
        isPlaying = false;
      }
    };

    const handleVisibilityChange = () => {
      isDocVisible = !document.hidden;
      if (!isDocVisible) {
        stopLoop();
      } else {
        ensureLoopRunning();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    let observer: IntersectionObserver | null = null;
    const hostEl = paletteHostRef.current;
    if (hostEl && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          isInView = entry ? entry.isIntersecting : true;
          if (!isInView) {
            stopLoop();
          } else {
            ensureLoopRunning();
          }
        },
        {threshold: 0.05}
      );
      observer.observe(hostEl);
    }

    syncPlaying(audioPlayer.getSnapshot());
    const unsub = audioPlayer.subscribe(syncPlaying);

    return () => {
      isPlaying = false;
      stopLoop();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      observer?.disconnect();
      unsub();
      resetStyle();
    };
  }, [trackId, trackKey, coverUrl, failed]);

  if (!track || !coverUrl || failed) return null;

  return (
    <>
      <div className="flex justify-center py-0.5">
        <div
          ref={paletteHostRef}
          className="relative flex h-[168px] w-[168px] sm:h-[184px] sm:w-[184px] shrink-0 items-center justify-center [contain:layout_style_paint]"
        >
          {/* GPU-only pulsing radial glow halo tinted to the cover palette */}
          <div
            ref={glowRef}
            aria-hidden="true"
            className="luna-playlist-beat-glow pointer-events-none absolute inset-1 rounded-full will-change-[transform,opacity] [backface-visibility:hidden]"
            style={{opacity: 0, transform: 'translate3d(0,0,0) scale(0.92)'}}
          />

          {/* Three expanding shockwave rings fired on strong beats (prevents mid-flight popping) */}
          <div
            ref={ring1Ref}
            aria-hidden="true"
            className="luna-playlist-beat-ring-1 pointer-events-none absolute h-28 w-28 sm:h-32 sm:w-32 rounded-full border-2 will-change-[transform,opacity] [backface-visibility:hidden]"
            style={{opacity: 0, transform: 'translate3d(0,0,0) scale(0.92)'}}
          />
          <div
            ref={ring2Ref}
            aria-hidden="true"
            className="luna-playlist-beat-ring-2 pointer-events-none absolute h-28 w-28 sm:h-32 sm:w-32 rounded-full border-[1.5px] will-change-[transform,opacity] [backface-visibility:hidden]"
            style={{opacity: 0, transform: 'translate3d(0,0,0) scale(0.92)'}}
          />
          <div
            ref={ring3Ref}
            aria-hidden="true"
            className="luna-playlist-beat-ring-1 pointer-events-none absolute h-28 w-28 sm:h-32 sm:w-32 rounded-full border-[1.5px] will-change-[transform,opacity] [backface-visibility:hidden]"
            style={{opacity: 0, transform: 'translate3d(0,0,0) scale(0.92)'}}
          />

          {/* 24 radial equalizer bars around the circle */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            {eqAngles.map((deg, idx) => (
              <div
                key={idx}
                className="absolute inset-0 flex items-start justify-center"
                style={{transform: `rotate(${deg}deg)`}}
              >
                <span
                  ref={(el) => {
                    barRefs.current[idx] = el;
                  }}
                  className="luna-playlist-beat-bar mt-[16px] block h-[11px] w-[3px] origin-bottom rounded-full will-change-[transform,opacity] [backface-visibility:hidden]"
                  style={{transform: 'translate3d(0,0,0) scaleY(0.28)', opacity: 0.30}}
                />
              </div>
            ))}
          </div>

          {/* Pulsing circular vinyl cover with center spindle hole */}
          <div
            ref={beatWrapRef}
            className="relative z-10 rounded-full will-change-transform"
            style={{transform: 'scale(1)'}}
          >
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setPreviewOpen(true);
              }}
              aria-label="Открыть обложку"
              className="luna-playlist-hero-cover tap-bounce relative block h-28 w-28 sm:h-32 sm:w-32 shrink-0 aspect-square overflow-hidden rounded-full border bg-black/30 shadow-[0_10px_28px_rgba(0,0,0,0.45)] cursor-pointer transition-[border-color] duration-300"
            >
              <div
                className={`relative h-full w-full luna-vinyl-spin ${
                  isHeroPlaying ? '' : 'is-paused'
                }`}
              >
                <img
                  src={coverUrl}
                  alt={track.title || 'Обложка трека'}
                  decoding="async"
                  onLoad={(e) => {
                    if (getCachedCoverPalette(coverUrl)) return;
                    const extracted = extractCoverPaletteFromImage(e.currentTarget, coverUrl);
                    if (extracted) {
                      transitionToPalette(extracted, false);
                    }
                  }}
                  onError={() => setFailed(true)}
                  className="h-full w-full object-cover"
                />
                <span
                  aria-hidden="true"
                  className="luna-vinyl-grooves pointer-events-none absolute inset-0 rounded-full opacity-90"
                />
              </div>
              {/* Stationary vinyl glossy light sheen */}
              <span
                aria-hidden="true"
                className="luna-vinyl-sheen pointer-events-none absolute inset-0 rounded-full opacity-85"
              />
              <span
                aria-hidden="true"
                className="luna-playlist-hero-cover-ring pointer-events-none absolute inset-0 rounded-full"
              />
              {/* Center vinyl spindle hole */}
              <span
                aria-hidden="true"
                className="luna-vinyl-hole pointer-events-none absolute left-1/2 top-1/2 z-10 h-[16px] w-[16px] sm:h-[18px] sm:w-[18px] -translate-x-1/2 -translate-y-1/2"
              />
            </button>
          </div>

          {/* Animated turntable tonearm with finger-lift handle */}
          <VinylTonearm
            playing={isHeroPlaying}
            className="absolute -right-2 sm:-right-1 top-[8px] sm:top-[10px] z-20 h-[126px] w-[90px] sm:h-[138px] sm:w-[98px]"
          />
        </div>
      </div>

      {previewOpen && (
        <PlaylistCoverPreview
          coverUrl={coverUrl}
          track={track}
          downloading={downloading}
          onClose={() => setPreviewOpen(false)}
          onDownload={() => void handleDownload()}
          onForward={handleForward}
          onCoverUpgraded={(hdUrl) => setCoverUrl(hdUrl)}
        />
      )}
    </>
  );
});

function applyPlayModeToAudioPlayer(mode: PlaylistPlayMode): void {
  if (mode === 'repeat_one') {
    audioPlayer.setShuffle(false);
    audioPlayer.setRepeatMode('repeat_one');
  } else if (mode === 'loop') {
    audioPlayer.setShuffle(false);
    audioPlayer.setRepeatMode('loop_all');
  } else {
    audioPlayer.setShuffle(true);
    audioPlayer.setRepeatMode('loop_all');
  }
}

function formatTotalDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) {
    return `${hours} ч ${minutes} мин`;
  }
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function pluralizeTracks(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} трек`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} трека`;
  }
  return `${count} треков`;
}

interface PlaybackStatus {
  trackKey: string | null;
  playing: boolean;
  loading: boolean;
  loadingKey: string | null;
  sourceType: AudioPlayerSnapshot['playlistSourceType'];
  canPrev: boolean;
  canNext: boolean;
}

function readPlaybackStatus(snap: AudioPlayerSnapshot): PlaybackStatus {
  return {
    trackKey: snap.track?.key ?? null,
    playing: snap.playing,
    loading: snap.loading,
    loadingKey: snap.loadingKey,
    sourceType: snap.playlistSourceType,
    canPrev: snap.canPrev,
    canNext: snap.canNext,
  };
}

function readSeekBarProgress(s: AudioPlayerSnapshot) {
  const loadingItem =
    s.loading && s.loadingKey
      ? (s.playlist.find((p) => p.key === s.loadingKey) ?? null)
      : null;
  return {
    title: loadingItem?.title ?? s.track?.title ?? s.activeItem?.title ?? '',
    performer:
      loadingItem?.performer ??
      s.track?.performer ??
      s.activeItem?.performer ??
      '',
    currentTime: s.currentTime,
    duration: s.duration,
    playing: s.playing,
    loading: s.loading,
    loadingKey: s.loadingKey,
    loadingProgress: s.loadingProgress,
    isVoice: loadingItem ? false : Boolean(s.track?.isVoice),
    hasTrack: Boolean(s.track),
    sourceType: s.playlistSourceType,
  };
}

/**
 * Isolated seekable progress bar subscribed directly to audioPlayer so frequent
 * `timeupdate` events only update this bar instead of re-rendering the whole list.
 */
const PlaylistSeekBar: React.FC<{
  onForward?: () => void;
  forwardTitle?: string;
}> = React.memo(({onForward, forwardTitle}) => {
  const [progress, setProgress] = useState(() =>
    readSeekBarProgress(audioPlayer.getSnapshot())
  );
  const [dragFraction, setDragFraction] = useState<number | null>(null);
  const trackRef = React.useRef<HTMLDivElement>(null);
  const draggingRef = React.useRef(false);

  useEffect(() => {
    return audioPlayer.subscribe((s) => {
      const next = readSeekBarProgress(s);
      setProgress((prev) =>
        prev.title === next.title &&
        prev.performer === next.performer &&
        Math.abs(prev.currentTime - next.currentTime) < 0.08 &&
        Math.abs(prev.duration - next.duration) < 0.25 &&
        prev.playing === next.playing &&
        prev.loading === next.loading &&
        prev.loadingKey === next.loadingKey &&
        prev.loadingProgress === next.loadingProgress &&
        prev.isVoice === next.isVoice &&
        prev.hasTrack === next.hasTrack &&
        prev.sourceType === next.sourceType
          ? prev
          : next
      );
    });
  }, []);

  const isLoadingPlaylist =
    progress.loading &&
    (progress.sourceType === 'playlist' ||
      Boolean(progress.loadingKey?.startsWith('luna-playlist:')));

  if (
    !isLoadingPlaylist &&
    (!progress.hasTrack || progress.isVoice || progress.sourceType !== 'playlist')
  ) {
    return null;
  }

  if (isLoadingPlaylist) {
    const pct =
      typeof progress.loadingProgress === 'number'
        ? Math.max(0, Math.min(100, Math.round(progress.loadingProgress)))
        : 0;
    return (
      <div className="luna-playlist-seek-card rounded-2xl border border-white/[0.2] bg-white/[0.12] px-3.5 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]">
        <div className="mb-1.5 flex items-center justify-between gap-2 text-[11.5px]">
          <div className="flex min-w-0 items-center gap-2">
            <TrackDownloadSpinner
              trackKey={progress.loadingKey ?? undefined}
              sizeClass="h-4.5 w-4.5"
              showPercent={false}
              tone="auto"
            />
            <span className="luna-playlist-track-title truncate font-semibold text-white">
              {progress.title || 'Загрузка трека…'}
            </span>
          </div>
          <span className="luna-playlist-subtitle shrink-0 font-mono-num text-[11px] text-white/85">
            {pct > 0 ? `Загрузка ${pct}%` : 'Загрузка…'}
          </span>
        </div>
        <div className="luna-playlist-seek-track relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.22]">
          <div
            className="luna-playlist-seek-fill h-full w-full origin-left rounded-full bg-white/[0.94] transition-transform duration-150"
            style={{
              transform: `scaleX(${pct > 0 ? pct / 100 : 0.14})`,
            }}
          />
        </div>
      </div>
    );
  }

  const effectiveDuration = Math.max(0, progress.duration || 0);
  const displayTime =
    dragFraction !== null && effectiveDuration > 0
      ? dragFraction * effectiveDuration
      : progress.currentTime;
  const fraction =
    dragFraction !== null
      ? Math.max(0, Math.min(1, dragFraction))
      : effectiveDuration > 0
        ? Math.max(0, Math.min(1, progress.currentTime / effectiveDuration))
        : 0;
  const pct = fraction * 100;

  const fractionFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const commitSeek = (frac: number) => {
    if (effectiveDuration > 0) {
      audioPlayer.seek(frac * effectiveDuration);
    } else {
      audioPlayer.setPendingSeekFraction(frac);
    }
  };

  return (
    <div className="luna-playlist-seek-card rounded-2xl border border-white/[0.2] bg-white/[0.12] px-3.5 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]">
      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11.5px]">
        <div className="flex min-w-0 items-center gap-1.5">
          {progress.playing && (
            <MusicEqualizer playing bars={4} size="sm" className="music-eq-white shrink-0" />
          )}
          <span className="luna-playlist-track-title truncate font-semibold text-white">
            {progress.title || 'Без названия'}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="luna-playlist-subtitle shrink-0 font-mono-num text-[11px] text-white/80">
            {formatAudioTime(displayTime)}
            {effectiveDuration > 0 ? ` / ${formatAudioTime(effectiveDuration)}` : ''}
          </span>
          {onForward && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onForward();
              }}
              aria-label={forwardTitle ? `Переслать ${forwardTitle}` : 'Переслать трек'}
              title="Переслать трек"
              className="luna-playlist-action-btn tap-bounce flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/[0.24] bg-white/[0.14] text-white transition-colors hover:bg-white/[0.26] cursor-pointer"
            >
              <Forward className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Перемотка трека"
        aria-valuemin={0}
        aria-valuemax={Math.round(effectiveDuration)}
        aria-valuenow={Math.round(displayTime)}
        onPointerDown={(e) => {
          e.preventDefault();
          draggingRef.current = true;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          const frac = fractionFromClientX(e.clientX);
          setDragFraction(frac);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          setDragFraction(fractionFromClientX(e.clientX));
        }}
        onPointerUp={(e) => {
          if (!draggingRef.current) return;
          draggingRef.current = false;
          try {
            e.currentTarget.releasePointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          const frac = fractionFromClientX(e.clientX);
          setDragFraction(null);
          commitSeek(frac);
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
          setDragFraction(null);
        }}
        onKeyDown={(e) => {
          if (effectiveDuration <= 0) return;
          if (e.key === 'ArrowRight') {
            audioPlayer.seek(Math.min(effectiveDuration, progress.currentTime + 5));
          } else if (e.key === 'ArrowLeft') {
            audioPlayer.seek(Math.max(0, progress.currentTime - 5));
          }
        }}
        className="group relative flex h-6 w-full touch-none items-center cursor-pointer select-none"
      >
        <div className="luna-playlist-seek-track relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.22]">
          <div
            className="luna-playlist-seek-fill h-full w-full origin-left rounded-full bg-white/[0.94]"
            style={{transform: `scaleX(${fraction})`}}
          />
        </div>
        <div
          className="luna-playlist-seek-thumb pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white bg-white shadow-[0_2px_8px_rgba(0,0,0,0.35)]"
          style={{left: `${pct}%`}}
        />
      </div>
    </div>
  );
});

interface PlaylistPickerRowProps {
  candidate: TelegramMusicCandidate;
  alreadyAdded: boolean;
  isSelected: boolean;
  isPreviewCurrent: boolean;
  isPreviewPlaying: boolean;
  isPreviewLoading: boolean;
  onToggleSelect: (id: string) => void;
  onPreview: (e: React.MouseEvent, candidate: TelegramMusicCandidate) => void;
}

const PlaylistPickerRow: React.FC<PlaylistPickerRowProps> = React.memo(
  ({
    candidate,
    alreadyAdded,
    isSelected,
    isPreviewCurrent,
    isPreviewPlaying,
    isPreviewLoading,
    onToggleSelect,
    onPreview,
  }) => {
    const previewKey = `picker-preview:${candidate.id}`;
    return (
      <div
        role="checkbox"
        aria-checked={alreadyAdded || isSelected}
        aria-disabled={alreadyAdded}
        tabIndex={alreadyAdded ? -1 : 0}
        onClick={() => onToggleSelect(candidate.id)}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !alreadyAdded) {
            e.preventDefault();
            onToggleSelect(candidate.id);
          }
        }}
        className={`luna-playlist-row relative flex items-center gap-2.5 overflow-hidden rounded-2xl border bg-clip-padding px-3 py-2 text-left transition-colors [content-visibility:auto] [contain-intrinsic-size:auto_62px] ${
          alreadyAdded
            ? 'border-emerald-300/30 bg-emerald-400/[0.12] opacity-80'
            : isSelected
              ? 'is-selected border-white/60 bg-white/[0.24] shadow-[inset_0_1px_1px_rgba(255,255,255,0.44),0_4px_14px_rgba(0,0,0,0.16)] cursor-pointer'
              : 'border-white/[0.18] bg-white/[0.1] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:bg-white/[0.16] cursor-pointer'
        }`}
      >
        <PlaylistCoverThumb
          trackId={candidate.id}
          trackKey={previewKey}
          candidate={candidate}
          isCurrent={isPreviewCurrent}
          isPlaying={isPreviewPlaying}
          isLoading={isPreviewLoading}
          sizeClass="h-10 w-10"
          fallbackIcon="play"
          onClick={(e) => onPreview(e, candidate)}
          ariaLabel={isPreviewPlaying ? 'Пауза' : 'Прослушать'}
          title={isPreviewPlaying ? 'Пауза' : 'Прослушать'}
        />

        <div className="min-w-0 flex-1">
          <div className="luna-playlist-track-title truncate text-[13px] font-semibold text-white">
            {candidate.title}
          </div>
          <div className="luna-playlist-subtitle mt-0.5 flex items-center gap-1.5 text-[11px] text-white/65">
            <span className="truncate">{candidate.performer}</span>
            {candidate.duration > 0 && (
              <span className="shrink-0 font-mono-num">
                · {formatAudioTime(candidate.duration)}
              </span>
            )}
          </div>
          {candidate.sourceChatTitle && (
            <div className="luna-playlist-chat-label mt-0.5 truncate text-[10.5px] text-white/55">
              {candidate.sourceChatTitle}
            </div>
          )}
        </div>

        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-colors ${
            alreadyAdded
              ? 'border-emerald-300/60 bg-emerald-400/25 text-emerald-200'
              : isSelected
                ? 'border-white/95 bg-white/[0.94] text-[#0b1120] shadow-[0_4px_12px_rgba(255,255,255,0.28)]'
                : 'border-white/35 bg-white/[0.08] text-transparent'
          }`}
        >
          <Check className="h-4 w-4" strokeWidth={2.75} />
        </span>
      </div>
    );
  }
);

PlaylistPickerRow.displayName = 'PlaylistPickerRow';

interface PlaylistTrackRowProps {
  track: SavedPlaylistTrack;
  trackKey: string;
  idx: number;
  isCurrent: boolean;
  isLoading: boolean;
  isPlaying: boolean;
  isGrabbed: boolean;
  isJiggling: boolean;
  isAnyDragging: boolean;
  showForward: boolean;
  onRegisterRef: (trackId: string, el: HTMLDivElement | null) => void;
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>, trackId: string, idx: number) => void;
  onPlayById: (trackId: string) => void;
  onForwardByTrack?: (track: SavedPlaylistTrack) => void;
  onRequestDelete: (track: SavedPlaylistTrack) => void;
}

const PlaylistTrackRow: React.FC<PlaylistTrackRowProps> = React.memo(
  ({
    track,
    trackKey,
    idx,
    isCurrent,
    isLoading,
    isPlaying,
    isGrabbed,
    isJiggling,
    isAnyDragging,
    showForward,
    onRegisterRef,
    onPointerDown,
    onPlayById,
    onForwardByTrack,
    onRequestDelete,
  }) => {
    const jiggleClass = isJiggling
      ? idx % 2 === 0
        ? 'luna-playlist-row-jiggle-a'
        : 'luna-playlist-row-jiggle-b'
      : '';

    const handlePlay = useCallback(() => {
      onPlayById(track.id);
    }, [onPlayById, track.id]);

    const handleForward = useCallback(() => {
      triggerHaptic('light');
      onForwardByTrack?.(track);
    }, [onForwardByTrack, track]);

    const handleDelete = useCallback(() => {
      triggerHaptic('light');
      onRequestDelete(track);
    }, [onRequestDelete, track]);

    const handleRef = useCallback(
      (el: HTMLDivElement | null) => {
        onRegisterRef(track.id, el);
      },
      [onRegisterRef, track.id]
    );

    const handleRowPointerDown = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        onPointerDown(e, track.id, idx);
      },
      [onPointerDown, track.id, idx]
    );

    return (
      <div
        ref={handleRef}
        onPointerDown={handleRowPointerDown}
        onContextMenu={(e) => e.preventDefault()}
        className={`luna-playlist-track-item relative select-none ${
          isGrabbed ? 'z-40 cursor-grabbing' : ''
        }`}
      >
        <div
          style={
            isJiggling ? {animationDelay: `-${(idx % 5) * 42}ms`} : undefined
          }
          className={`luna-playlist-row relative flex items-center gap-2.5 overflow-hidden rounded-2xl border bg-clip-padding px-3 py-2.5 transition-colors ${
            isCurrent || isLoading
              ? 'is-active border-white/55 bg-white/[0.24] shadow-[0_6px_18px_rgba(0,0,0,0.18),inset_0_1px_1px_rgba(255,255,255,0.44)]'
              : 'border-white/[0.18] bg-white/[0.1] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:bg-white/[0.16]'
          } ${isGrabbed ? 'luna-playlist-row-grabbed' : jiggleClass}`}
        >
          {/* Index / Album Cover / Playing Equalizer / Loading Progress Wheel */}
          <div className={isAnyDragging ? 'pointer-events-none shrink-0' : 'shrink-0'}>
            <PlaylistCoverThumb
              trackId={track.id}
              trackKey={trackKey}
              savedTrack={track}
              isCurrent={isCurrent}
              isPlaying={isPlaying}
              isLoading={isLoading}
              sizeClass="h-10 w-10"
              fallbackIcon="music"
              onClick={handlePlay}
              ariaLabel={
                isLoading
                  ? 'Загрузка…'
                  : isPlaying
                    ? 'Пауза'
                    : `Воспроизвести ${track.title}`
              }
            />
          </div>

          {/* Track metadata */}
          <button
            type="button"
            onClick={handlePlay}
            className={`min-w-0 flex-1 text-left cursor-pointer ${
              isAnyDragging ? 'pointer-events-none' : ''
            }`}
          >
            <div className="luna-playlist-track-title truncate text-[13.5px] font-semibold leading-tight text-white">
              {track.title}
            </div>
            <div className="luna-playlist-subtitle mt-0.5 flex items-center gap-1.5 text-[11.5px] text-white/65">
              <span className="truncate">{track.performer}</span>
              {track.duration > 0 && (
                <span className="shrink-0 font-mono-num">
                  · {formatAudioTime(track.duration)}
                </span>
              )}
            </div>
          </button>

          {/* Play / Pause / Loading progress button */}
          <button
            type="button"
            data-no-drag="true"
            onClick={handlePlay}
            aria-label={isLoading ? 'Загрузка…' : isPlaying ? 'Пауза' : 'Воспроизвести'}
            title={isLoading ? 'Загрузка…' : isPlaying ? 'Пауза' : 'Воспроизвести'}
            className={`luna-playlist-action-btn flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full border bg-clip-padding transition-colors cursor-pointer ${
              isCurrent || isLoading
                ? 'is-active border-white bg-white text-[#090d16] shadow-[0_3px_10px_rgba(0,0,0,0.22)] hover:bg-slate-100'
                : 'border-white/[0.24] bg-white/[0.15] text-white hover:bg-white/[0.26]'
            } ${isAnyDragging ? 'pointer-events-none' : ''}`}
          >
            {isLoading ? (
              <TrackDownloadSpinner
                trackKey={trackKey}
                sizeClass="h-6 w-6"
                showPercent
                tone="dark"
              />
            ) : isPlaying ? (
              <PauseBarsIcon className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current translate-x-[0.75px]" />
            )}
          </button>

          {/* Forward track (audio file) button */}
          {showForward && (
            <button
              type="button"
              data-no-drag="true"
              onClick={handleForward}
              aria-label={`Переслать ${track.title}`}
              title="Переслать трек"
              className={`luna-playlist-action-btn tap-bounce flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full border border-white/[0.26] bg-white/[0.14] text-white transition-colors hover:bg-white/[0.26] hover:text-white cursor-pointer ${
                isAnyDragging ? 'pointer-events-none' : ''
              }`}
            >
              <Forward className="h-3.5 w-3.5" />
            </button>
          )}

          {/* Delete button */}
          <button
            type="button"
            data-no-drag="true"
            onClick={handleDelete}
            aria-label={`Удалить ${track.title}`}
            title="Удалить из плейлиста"
            className={`luna-playlist-delete-btn tap-bounce flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full border border-white/[0.18] bg-white/[0.1] text-rose-200 transition-colors hover:border-rose-300/50 hover:bg-rose-500/28 hover:text-white cursor-pointer ${
              isAnyDragging ? 'pointer-events-none' : ''
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }
);

PlaylistTrackRow.displayName = 'PlaylistTrackRow';

export const PlaylistModal: React.FC<PlaylistModalProps> = ({
  open,
  accountKey,
  onClose,
  onNotify,
  onForwardTrack,
  onForwardCover,
}) => {
  const [tracks, setTracks] = useState<SavedPlaylistTrack[]>(() =>
    loadUserPlaylist(accountKey)
  );
  const [playMode, setPlayMode] = useState<PlaylistPlayMode>(() =>
    loadPlaylistPlayMode(accountKey)
  );
  // Only track discrete state changes here (NOT currentTime ticks!) to prevent list lag/flicker
  const [playback, setPlayback] = useState<PlaybackStatus>(() =>
    readPlaybackStatus(audioPlayer.getSnapshot())
  );

  // Picker & lyrics state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [audioOutput, setAudioOutput] = useState<AudioOutputState>(() =>
    audioOutputService.getState()
  );

  useEffect(() => {
    if (!open) return;
    const unsub = audioOutputService.subscribe(setAudioOutput);
    audioOutputService.refresh();
    return unsub;
  }, [open]);
  const [pendingDeleteTrack, setPendingDeleteTrack] = useState<SavedPlaylistTrack | null>(null);
  const {sheetRef, backdropRef, dragHandleProps} = useSheetDragToDismiss({
    onClose,
    resetKey: open,
  });
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [pickerTracks, setPickerTracks] = useState<TelegramMusicCandidate[]>([]);
  const [visiblePickerCount, setVisiblePickerCount] = useState(PICKER_PAGE_SIZE);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [pickerSearch, setPickerSearch] = useState('');
  const loadTokenRef = useRef(0);
  const openFrameRef = useRef<number | null>(null);

  // Long-press drag-to-reorder state (only toggles on drag start/end for 60fps smoothness)
  const [draggingTrackId, setDraggingTrackId] = useState<string | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const rowWrapRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const tracksRef = useRef<SavedPlaylistTrack[]>(tracks);
  tracksRef.current = tracks;
  const holdTimerRef = useRef<number | null>(null);
  const suppressClickUntilRef = useRef(0);
  const pendingHoldRef = useRef<{
    pointerId: number;
    trackId: string;
    fromIndex: number;
    startX: number;
    startY: number;
  } | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    trackId: string;
    fromIndex: number;
    targetIndex: number;
    startClientY: number;
    startScrollTop: number;
    currentClientY: number;
    initialMids: number[];
    rowPitch: number;
    idsSnapshot: string[];
    minDeltaY: number;
    maxDeltaY: number;
    autoScrollRafId: number | null;
  } | null>(null);

  useEffect(() => {
    setTracks(loadUserPlaylist(accountKey));
    setPlayMode(loadPlaylistPlayMode(accountKey));
    void preloadPlaylistIntoMemory(accountKey);
    return subscribeUserPlaylist(accountKey, () => {
      setTracks(loadUserPlaylist(accountKey));
    });
  }, [accountKey]);

  useEffect(() => {
    return audioPlayer.subscribe((snap) => {
      const next = readPlaybackStatus(snap);
      setPlayback((prev) =>
        prev.trackKey === next.trackKey &&
        prev.playing === next.playing &&
        prev.loading === next.loading &&
        prev.loadingKey === next.loadingKey &&
        prev.sourceType === next.sourceType &&
        prev.canPrev === next.canPrev &&
        prev.canNext === next.canNext
          ? prev
          : next
      );
    });
  }, []);

  // Reset sub-view when modal closes
  useEffect(() => {
    if (!open) {
      if (openFrameRef.current !== null) {
        window.cancelAnimationFrame(openFrameRef.current);
        openFrameRef.current = null;
      }
      setPickerOpen(false);
      setLyricsOpen(false);
      setPickerTracks([]);
      setVisiblePickerCount(PICKER_PAGE_SIZE);
      setSelectedIds(new Set());
      setPickerSearch('');
      setPickerError(null);
    } else {
      setTracks(loadUserPlaylist(accountKey));
    }
  }, [open, accountKey]);

  useEffect(() => {
    return () => {
      if (openFrameRef.current !== null) {
        window.cancelAnimationFrame(openFrameRef.current);
        openFrameRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!open) {
      setPendingDeleteTrack(null);
    }
  }, [open]);

  // Escape & hardware back handling
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingDeleteTrack) {
          setPendingDeleteTrack(null);
        } else if (lyricsOpen) {
          setLyricsOpen(false);
        } else if (pickerOpen) {
          setPickerOpen(false);
        } else {
          onClose();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    const removeBack = pushBackHandler(() => {
      if (pendingDeleteTrack) {
        setPendingDeleteTrack(null);
        return true;
      }
      if (lyricsOpen) {
        setLyricsOpen(false);
        return true;
      }
      if (pickerOpen) {
        setPickerOpen(false);
        return true;
      }
      onClose();
      return true;
    });
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      removeBack();
    };
  }, [open, pickerOpen, lyricsOpen, pendingDeleteTrack, onClose]);

  const existingIdSet = useMemo(
    () => new Set(tracks.map((t) => t.id)),
    [tracks]
  );

  const totalDuration = useMemo(
    () => tracks.reduce((sum, t) => sum + (t.duration || 0), 0),
    [tracks]
  );

  const isPlaylistActive = playback.sourceType === 'playlist';
  const isPlaylistPlaying = isPlaylistActive && playback.playing;
  const isPlaylistActiveRef = useRef(isPlaylistActive);
  isPlaylistActiveRef.current = isPlaylistActive;

  const clearRowTransforms = useCallback(() => {
    rowWrapRefs.current.forEach((el) => {
      el.style.transform = '';
      el.style.transition = '';
      el.style.zIndex = '';
    });
  }, []);

  const updateDragTransforms = useCallback(() => {
    const drag = dragStateRef.current;
    const scroller = scrollBodyRef.current;
    if (!drag || !scroller) return;

    const scrollDelta = scroller.scrollTop - drag.startScrollTop;
    const rawDeltaY = drag.currentClientY - drag.startClientY + scrollDelta;
    const clampedDeltaY = Math.max(
      drag.minDeltaY,
      Math.min(drag.maxDeltaY, rawDeltaY)
    );
    const draggedMid = drag.initialMids[drag.fromIndex] + clampedDeltaY;

    let newTarget = drag.fromIndex;
    if (clampedDeltaY > 0) {
      for (let i = drag.fromIndex + 1; i < drag.initialMids.length; i++) {
        if (draggedMid > drag.initialMids[i]) {
          newTarget = i;
        } else {
          break;
        }
      }
    } else if (clampedDeltaY < 0) {
      for (let i = drag.fromIndex - 1; i >= 0; i--) {
        if (draggedMid < drag.initialMids[i]) {
          newTarget = i;
        } else {
          break;
        }
      }
    }

    if (newTarget !== drag.targetIndex) {
      drag.targetIndex = newTarget;
      triggerHaptic('selection');
    }

    const {fromIndex, targetIndex, rowPitch, idsSnapshot} = drag;
    for (let i = 0; i < idsSnapshot.length; i++) {
      const el = rowWrapRefs.current.get(idsSnapshot[i]);
      if (!el) continue;
      if (i === fromIndex) {
        el.style.transition = 'none';
        el.style.zIndex = '40';
        el.style.transform = `translate3d(0, ${clampedDeltaY.toFixed(1)}px, 0)`;
      } else {
        let shiftY = 0;
        if (fromIndex < targetIndex && i > fromIndex && i <= targetIndex) {
          shiftY = -rowPitch;
        } else if (fromIndex > targetIndex && i >= targetIndex && i < fromIndex) {
          shiftY = rowPitch;
        }
        el.style.zIndex = '';
        el.style.transition = 'transform 210ms cubic-bezier(0.22, 1, 0.36, 1)';
        el.style.transform = shiftY === 0 ? 'translate3d(0, 0, 0)' : `translate3d(0, ${shiftY.toFixed(1)}px, 0)`;
      }
    }
  }, []);

  const cancelPendingHold = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    pendingHoldRef.current = null;
  }, []);

  const finishDragReorder = useCallback(
    (cancelled: boolean) => {
      cancelPendingHold();
      const drag = dragStateRef.current;
      if (!drag) return;
      dragStateRef.current = null;

      if (drag.autoScrollRafId !== null) {
        window.cancelAnimationFrame(drag.autoScrollRafId);
        drag.autoScrollRafId = null;
      }

      clearRowTransforms();
      setDraggingTrackId(null);
      suppressClickUntilRef.current = Date.now() + 350;

      if (!cancelled && drag.fromIndex !== drag.targetIndex) {
        const next = reorderUserPlaylist(
          accountKey,
          tracksRef.current,
          drag.fromIndex,
          drag.targetIndex
        );
        tracksRef.current = next;
        setTracks(next);
        if (isPlaylistActiveRef.current) {
          audioPlayer.syncPlaylistTracks(
            next.map((t) => savedTrackToPlaylistItem(t, accountKey)),
            {title: 'Мой плейлист', sourceType: 'playlist'}
          );
        }
        triggerHaptic('light');
      }
    },
    [accountKey, cancelPendingHold, clearRowTransforms]
  );

  // Stop any pending hold or active drag when modal closes or switches to picker
  useEffect(() => {
    if (!open || pickerOpen || lyricsOpen) {
      finishDragReorder(true);
    }
  }, [open, pickerOpen, lyricsOpen, finishDragReorder]);

  useEffect(() => {
    return () => {
      cancelPendingHold();
      const drag = dragStateRef.current;
      if (drag?.autoScrollRafId != null) {
        window.cancelAnimationFrame(drag.autoScrollRafId);
      }
      dragStateRef.current = null;
    };
  }, [cancelPendingHold]);

  // Global listeners while holding or actively dragging a track row
  useEffect(() => {
    const startAutoScroll = () => {
      const tick = () => {
        const drag = dragStateRef.current;
        const scroller = scrollBodyRef.current;
        if (!drag || !scroller) return;

        const rect = scroller.getBoundingClientRect();
        const edge = 68;
        let speed = 0;
        if (drag.currentClientY < rect.top + edge) {
          const factor = Math.min(1, (rect.top + edge - drag.currentClientY) / edge);
          speed = -(2.5 + factor * 10);
        } else if (drag.currentClientY > rect.bottom - edge) {
          const factor = Math.min(1, (drag.currentClientY - (rect.bottom - edge)) / edge);
          speed = 2.5 + factor * 10;
        }

        if (speed !== 0) {
          const prevScroll = scroller.scrollTop;
          scroller.scrollTop += speed;
          if (scroller.scrollTop !== prevScroll) {
            updateDragTransforms();
          }
        }
        drag.autoScrollRafId = window.requestAnimationFrame(tick);
      };
      const drag = dragStateRef.current;
      if (drag && drag.autoScrollRafId === null) {
        drag.autoScrollRafId = window.requestAnimationFrame(tick);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (drag && e.pointerId === drag.pointerId) {
        e.preventDefault();
        drag.currentClientY = e.clientY;
        updateDragTransforms();
        startAutoScroll();
        return;
      }

      const pending = pendingHoldRef.current;
      if (pending && e.pointerId === pending.pointerId) {
        const dx = e.clientX - pending.startX;
        const dy = e.clientY - pending.startY;
        if (dx * dx + dy * dy > 64) {
          cancelPendingHold();
        }
      }
    };

    const handlePointerUpOrCancel = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (drag && e.pointerId === drag.pointerId) {
        finishDragReorder(e.type === 'pointercancel');
        return;
      }
      const pending = pendingHoldRef.current;
      if (pending && e.pointerId === pending.pointerId) {
        cancelPendingHold();
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (dragStateRef.current) {
        e.preventDefault();
      }
    };

    window.addEventListener('pointermove', handlePointerMove, {passive: false});
    window.addEventListener('pointerup', handlePointerUpOrCancel);
    window.addEventListener('pointercancel', handlePointerUpOrCancel);
    window.addEventListener('touchmove', handleTouchMove, {passive: false});

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUpOrCancel);
      window.removeEventListener('pointercancel', handlePointerUpOrCancel);
      window.removeEventListener('touchmove', handleTouchMove);
    };
  }, [cancelPendingHold, finishDragReorder, updateDragTransforms]);

  const handleTrackPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, trackId: string, idx: number) => {
      if (tracksRef.current.length < 2 || dragStateRef.current) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-no-drag="true"]')) return;

      cancelPendingHold();
      pendingHoldRef.current = {
        pointerId: e.pointerId,
        trackId,
        fromIndex: idx,
        startX: e.clientX,
        startY: e.clientY,
      };

      const startX = e.clientX;
      const startY = e.clientY;
      const pointerId = e.pointerId;

      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        const pending = pendingHoldRef.current;
        if (!pending || pending.pointerId !== pointerId) return;
        pendingHoldRef.current = null;

        const scroller = scrollBodyRef.current;
        const currentTracks = tracksRef.current;
        if (!scroller || currentTracks.length < 2) return;

        const idsSnapshot = currentTracks.map((t) => t.id);
        const scrollerRect = scroller.getBoundingClientRect();
        const startScrollTop = scroller.scrollTop;
        const initialMids: number[] = [];

        for (let i = 0; i < idsSnapshot.length; i++) {
          const el = rowWrapRefs.current.get(idsSnapshot[i]);
          if (!el) return;
          const r = el.getBoundingClientRect();
          initialMids.push(r.top + r.height * 0.5 - scrollerRect.top + startScrollTop);
        }

        let pitchSum = 0;
        let pitchCount = 0;
        for (let i = 1; i < initialMids.length; i++) {
          const diff = initialMids[i] - initialMids[i - 1];
          if (diff > 20) {
            pitchSum += diff;
            pitchCount += 1;
          }
        }
        const rowPitch = pitchCount > 0 ? pitchSum / pitchCount : 68;
        const grabbedMid = initialMids[idx] ?? 0;
        const minDeltaY = initialMids[0] - grabbedMid - 20;
        const maxDeltaY = initialMids[initialMids.length - 1] - grabbedMid + 20;

        try {
          window.getSelection()?.removeAllRanges();
        } catch {
          // ignore
        }

        dragStateRef.current = {
          pointerId,
          trackId,
          fromIndex: idx,
          targetIndex: idx,
          startClientY: startY,
          startScrollTop,
          currentClientY: startY,
          initialMids,
          rowPitch,
          idsSnapshot,
          minDeltaY,
          maxDeltaY,
          autoScrollRafId: null,
        };

        // Keep coordinates consistent even if a tiny micro-move happened before hold fired
        void startX;
        suppressClickUntilRef.current = Date.now() + 600;
        triggerHaptic('medium');
        setDraggingTrackId(trackId);
        updateDragTransforms();
      }, 650);
    },
    [cancelPendingHold, updateDragTransforms]
  );

  const heroTrack = useMemo<SavedPlaylistTrack | null>(() => {
    if (tracks.length === 0) return null;
    if (isPlaylistActive && playback.trackKey) {
      const active = tracks.find(
        (t) => `luna-playlist:${accountKey}:${t.id}` === playback.trackKey
      );
      if (active) return active;
    }
    return tracks[0];
  }, [tracks, isPlaylistActive, playback.trackKey, accountKey]);

  const heroPerformer = useMemo(() => {
    const raw = (heroTrack?.performer ?? '').trim();
    if (!raw || raw.toLowerCase() === 'неизвестный исполнитель') return '';
    return raw;
  }, [heroTrack]);

  const filteredPickerTracks = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return pickerTracks;
    return pickerTracks.filter(
      (t) =>
        (t.title || '').toLowerCase().includes(q) ||
        (t.performer || '').toLowerCase().includes(q) ||
        (t.sourceChatTitle || '').toLowerCase().includes(q)
    );
  }, [pickerTracks, pickerSearch]);

  const visiblePickerTracks = useMemo(
    () => filteredPickerTracks.slice(0, visiblePickerCount),
    [filteredPickerTracks, visiblePickerCount]
  );

  const remainingPickerCount = Math.max(
    0,
    filteredPickerTracks.length - visiblePickerTracks.length
  );

  const selectableFilteredIds = useMemo(
    () =>
      filteredPickerTracks
        .filter((t) => !existingIdSet.has(t.id))
        .map((t) => t.id),
    [filteredPickerTracks, existingIdSet]
  );

  const allSelectableChosen =
    selectableFilteredIds.length > 0 &&
    selectableFilteredIds.every((id) => selectedIds.has(id));

  const existingIdSetRef = useRef(existingIdSet);
  existingIdSetRef.current = existingIdSet;
  const filteredPickerTracksRef = useRef(filteredPickerTracks);
  filteredPickerTracksRef.current = filteredPickerTracks;
  const playbackTrackKeyRef = useRef(playback.trackKey);
  playbackTrackKeyRef.current = playback.trackKey;

  const loadTelegramMusic = useCallback(
    async (opts?: {preserveExisting?: boolean}) => {
      const token = ++loadTokenRef.current;
      const preserveExisting = Boolean(opts?.preserveExisting);
      setPickerLoading(true);
      setPickerError(null);
      if (!preserveExisting) {
        setPickerTracks([]);
      }
      let lastSavedCount = 0;
      try {
        const client = telegramService.getRawClient();
        if (!client) {
          setPickerError('Нет подключения к Telegram');
          return;
        }
        const found = await fetchAllTelegramMusic(client, 0, {
          shouldContinue: () => loadTokenRef.current === token,
          onProgress: (partial) => {
            if (loadTokenRef.current === token) {
              if (preserveExisting) {
                setPickerTracks((prev) => {
                  const seenIds = new Set(partial.map((t) => t.id));
                  const extras = prev.filter((t) => !seenIds.has(t.id));
                  return extras.length > 0 ? [...partial, ...extras] : partial;
                });
              } else {
                setPickerTracks(partial);
                if (partial.length - lastSavedCount >= 150) {
                  lastSavedCount = partial.length;
                  void saveCachedMusicCatalog(accountKey, partial, false);
                }
              }
            }
          },
        });
        if (loadTokenRef.current === token) {
          setPickerTracks(found);
          void saveCachedMusicCatalog(accountKey, found, true);
        }
      } catch {
        if (loadTokenRef.current === token) {
          if (preserveExisting) {
            onNotify?.('Не удалось обновить список музыки');
          } else {
            setPickerError((prev) =>
              prev ? prev : 'Не удалось загрузить музыку из чатов'
            );
          }
        }
      } finally {
        if (loadTokenRef.current === token) {
          setPickerLoading(false);
        }
      }
    },
    [accountKey, onNotify]
  );

  useEffect(() => {
    if (!open || !pickerOpen) {
      loadTokenRef.current += 1;
    }
  }, [open, pickerOpen]);

  const handleOpenPicker = () => {
    triggerHaptic('light');
    if (tracks.length >= MAX_USER_PLAYLIST_TRACKS) {
      onNotify?.(`В плейлисте уже максимум — ${MAX_USER_PLAYLIST_TRACKS} треков`);
      return;
    }
    if (openFrameRef.current !== null) {
      window.cancelAnimationFrame(openFrameRef.current);
      openFrameRef.current = null;
    }
    const token = ++loadTokenRef.current;
    setSelectedIds(new Set());
    setPickerSearch('');
    setPickerError(null);
    setVisiblePickerCount(PICKER_PAGE_SIZE);
    setPickerTracks([]);
    setPickerLoading(true);
    setPickerOpen(true);

    // Defer mounting the picker rows by 1 frame so the button tap & transition stay silky smooth
    openFrameRef.current = window.requestAnimationFrame(() => {
      openFrameRef.current = null;
      if (loadTokenRef.current !== token) return;

      const mem = getRuntimeMusicCatalog(accountKey);
      if (mem && mem.tracks.length > 0) {
        startTransition(() => {
          setPickerTracks(mem.tracks);
          setPickerLoading(false);
        });
        if (!mem.complete) {
          void loadTelegramMusic({preserveExisting: true});
        }
        return;
      }

      void loadCachedMusicCatalog(accountKey).then((cached) => {
        if (loadTokenRef.current !== token) return;
        if (cached && cached.tracks.length > 0) {
          startTransition(() => {
            setPickerTracks(cached.tracks);
            setPickerLoading(false);
          });
          if (!cached.complete) {
            void loadTelegramMusic({preserveExisting: true});
          }
        } else {
          void loadTelegramMusic({preserveExisting: false});
        }
      });
    });
  };

  const handleToggleSelect = useCallback(
    (id: string) => {
      if (existingIdSetRef.current.has(id)) return;
      const remainingSlots = Math.max(
        0,
        MAX_USER_PLAYLIST_TRACKS - tracksRef.current.length
      );
      let hitLimit = false;
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) {
          next.delete(id);
        } else {
          if (next.size >= remainingSlots) {
            hitLimit = true;
            return prev;
          }
          next.add(id);
        }
        return next;
      });
      if (hitLimit) {
        onNotify?.(`Лимит плейлиста — ${MAX_USER_PLAYLIST_TRACKS} треков`);
      } else {
        triggerHaptic('selection');
      }
    },
    [onNotify]
  );

  const handleToggleSelectAll = () => {
    triggerHaptic('selection');
    const remainingSlots = Math.max(0, MAX_USER_PLAYLIST_TRACKS - tracks.length);
    let capped = false;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelectableChosen) {
        for (const id of selectableFilteredIds) next.delete(id);
      } else {
        for (const id of selectableFilteredIds) {
          if (next.has(id)) continue;
          if (next.size >= remainingSlots) {
            capped = true;
            break;
          }
          next.add(id);
        }
      }
      return next;
    });
    if (capped) {
      onNotify?.(`Можно добавить ещё максимум ${remainingSlots} (лимит ${MAX_USER_PLAYLIST_TRACKS})`);
    }
  };

  const handleConfirmAdd = () => {
    if (selectedIds.size === 0) {
      setPickerOpen(false);
      return;
    }
    triggerHaptic('medium');
    const prevCount = tracks.length;
    const chosen = pickerTracks.filter((t) => selectedIds.has(t.id));
    const next = addCandidatesToPlaylist(accountKey, tracks, chosen);
    const addedCount = next.length - prevCount;
    setTracks(next);
    if (isPlaylistActive) {
      audioPlayer.syncPlaylistTracks(
        next.map((t) => savedTrackToPlaylistItem(t, accountKey)),
        {title: 'Мой плейлист', sourceType: 'playlist'}
      );
    }
    setSelectedIds(new Set());
    setPickerOpen(false);
    if (addedCount <= 0) {
      onNotify?.(`В плейлисте максимум ${MAX_USER_PLAYLIST_TRACKS} треков`);
    } else if (addedCount < chosen.length) {
      onNotify?.(
        `Добавлено: ${pluralizeTracks(addedCount)} (лимит ${MAX_USER_PLAYLIST_TRACKS})`
      );
    } else {
      onNotify?.(`Добавлено: ${pluralizeTracks(addedCount)}`);
    }
  };

  const handlePreviewPickerTrack = useCallback(
    async (e: React.MouseEvent, candidate: TelegramMusicCandidate) => {
      e.stopPropagation();
      triggerHaptic('light');
      const previewKey = `picker-preview:${candidate.id}`;
      if (playbackTrackKeyRef.current === previewKey) {
        audioPlayer.togglePlayPause();
        return;
      }
      const items = filteredPickerTracksRef.current.map((t) =>
        pickerCandidateToPlaylistItem(t)
      );
      const idx = items.findIndex((i) => i.key === previewKey);
      if (idx < 0) return;
      await audioPlayer.playFromPlaylist(items, idx, {
        title: 'Предпрослушивание',
        sourceType: 'chat',
      });
    },
    []
  );

  const handleLoadMorePickerTracks = () => {
    triggerHaptic('light');
    startTransition(() => {
      setVisiblePickerCount((prev) => prev + PICKER_PAGE_SIZE);
    });
  };

  const handleChangeMode = (mode: PlaylistPlayMode) => {
    triggerHaptic('selection');
    setPlayMode(mode);
    savePlaylistPlayMode(accountKey, mode);
    if (isPlaylistActive) {
      applyPlayModeToAudioPlayer(mode);
    }
    const label =
      mode === 'repeat_one'
        ? 'Режим: зациклить трек'
        : mode === 'loop'
          ? 'Режим: по кругу'
          : 'Режим: рандом';
    onNotify?.(label);
  };

  const handlePlayAll = async () => {
    if (tracks.length === 0) return;
    triggerHaptic('medium');
    if (isPlaylistActive && playback.trackKey) {
      applyPlayModeToAudioPlayer(playMode);
      audioPlayer.togglePlayPause();
      return;
    }
    applyPlayModeToAudioPlayer(playMode);
    const items = tracks.map((t) => savedTrackToPlaylistItem(t, accountKey));
    const startIndex =
      playMode === 'shuffle' && items.length > 1
        ? Math.floor(Math.random() * items.length)
        : 0;
    await audioPlayer.playFromPlaylist(items, startIndex, {
      title: 'Мой плейлист',
      sourceType: 'playlist',
    });
  };

  const playbackRef = useRef(playback);
  playbackRef.current = playback;
  const playModeRef = useRef(playMode);
  playModeRef.current = playMode;

  const registerRowWrapRef = useCallback(
    (trackId: string, el: HTMLDivElement | null) => {
      if (el) {
        rowWrapRefs.current.set(trackId, el);
      } else {
        rowWrapRefs.current.delete(trackId);
      }
    },
    []
  );

  const handlePlaySingleById = useCallback(
    async (trackId: string) => {
      if (Date.now() < suppressClickUntilRef.current || dragStateRef.current) {
        return;
      }
      const currentTracks = tracksRef.current;
      const index = currentTracks.findIndex((t) => t.id === trackId);
      if (index < 0) return;
      const target = currentTracks[index];
      triggerHaptic('light');
      const targetKey = `luna-playlist:${accountKey}:${target.id}`;
      const pb = playbackRef.current;
      if (pb.loading && pb.loadingKey === targetKey) {
        return;
      }
      if (pb.trackKey === targetKey) {
        audioPlayer.togglePlayPause();
        return;
      }
      applyPlayModeToAudioPlayer(playModeRef.current);
      const items = currentTracks.map((t) =>
        savedTrackToPlaylistItem(t, accountKey)
      );
      await audioPlayer.playFromPlaylist(items, index, {
        title: 'Мой плейлист',
        sourceType: 'playlist',
      });
    },
    [accountKey]
  );

  const handleRequestDeleteTrack = useCallback((track: SavedPlaylistTrack) => {
    setPendingDeleteTrack(track);
  }, []);

  const handlePrevTrack = async () => {
    if (tracks.length === 0) return;
    triggerHaptic('light');
    if (isPlaylistActive) {
      await audioPlayer.prevTrack();
      return;
    }
    applyPlayModeToAudioPlayer(playMode);
    const items = tracks.map((t) => savedTrackToPlaylistItem(t, accountKey));
    await audioPlayer.playFromPlaylist(items, tracks.length - 1, {
      title: 'Мой плейлист',
      sourceType: 'playlist',
    });
  };

  const handleNextTrack = async () => {
    if (tracks.length === 0) return;
    triggerHaptic('light');
    if (isPlaylistActive) {
      await audioPlayer.nextTrack();
      return;
    }
    applyPlayModeToAudioPlayer(playMode);
    const items = tracks.map((t) => savedTrackToPlaylistItem(t, accountKey));
    await audioPlayer.playFromPlaylist(items, Math.min(1, tracks.length - 1), {
      title: 'Мой плейлист',
      sourceType: 'playlist',
    });
  };

  const handleDeleteTrack = (track: SavedPlaylistTrack) => {
    triggerHaptic('light');
    const next = removeTrackFromUserPlaylist(accountKey, tracks, track.id);
    setTracks(next);
    if (isPlaylistActive) {
      const removedKey = `luna-playlist:${accountKey}:${track.id}`;
      if (next.length === 0) {
        if (playback.trackKey === removedKey) {
          audioPlayer.stop();
        }
      } else {
        audioPlayer.syncPlaylistTracks(
          next.map((t) => savedTrackToPlaylistItem(t, accountKey)),
          {title: 'Мой плейлист', sourceType: 'playlist'}
        );
      }
    }
    onNotify?.('Трек удалён из плейлиста');
  };

  if (!open) return null;

  return ReactDOM.createPortal(
    <div
      ref={backdropRef}
      className="luna-playlist-backdrop luna-playlist-backdrop-enter fixed inset-0 z-[85] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label="Плейлист"
        data-no-flow-modal=""
        onClick={(e) => e.stopPropagation()}
        className="luna-playlist-modal luna-playlist-modal-enter isolate relative flex h-[88dvh] sm:h-[78vh] sm:max-h-[760px] w-full sm:max-w-[460px] flex-col overflow-hidden rounded-t-[32px] sm:rounded-[32px] border border-white/[0.26] bg-gradient-to-b from-white/[0.35] via-slate-200/[0.27] to-[#0f172a]/[0.67] shadow-[inset_0_1px_1px_rgba(255,255,255,0.46),inset_0_-1px_1px_rgba(255,255,255,0.12),0_26px_74px_rgba(0,0,0,0.48)] backdrop-blur-2xl safe-pb"
      >
        {/* Specular top glass edge sheen & soft radial glow aura (zero-flicker CSS gradient) */}
        <div
          aria-hidden="true"
          className="luna-playlist-glow pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/75 to-transparent"
        />
        <div
          aria-hidden="true"
          className="luna-playlist-glow pointer-events-none absolute inset-x-0 -top-20 h-44 bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.22)_0%,rgba(255,255,255,0.06)_45%,transparent_72%)]"
        />

        {/* Drag handle indicator on mobile */}
        <div
          {...dragHandleProps}
          role="button"
          tabIndex={-1}
          aria-label="Потяните вниз, чтобы закрыть"
          className="group flex shrink-0 justify-center pt-2.5 pb-2 touch-none select-none cursor-grab active:cursor-grabbing sm:hidden"
        >
          <div className="h-[4px] w-10 rounded-full bg-white/45 shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-all duration-150 group-active:scale-x-110 group-active:bg-white/70" />
        </div>

        {lyricsOpen ? (
          <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden">
            <PlaylistLyricsView
              track={heroTrack}
              accountKey={accountKey}
              onBack={() => setLyricsOpen(false)}
              onNotify={onNotify}
            />
            <div className="luna-playlist-lyrics-bar relative z-20 shrink-0 space-y-2 border-t border-white/[0.1] bg-[#0b101d]/65 px-4 pb-3 pt-2.5 backdrop-blur-xl">
              <PlaylistSeekBar
                onForward={
                  onForwardTrack && heroTrack
                    ? () => onForwardTrack(heroTrack)
                    : undefined
                }
                forwardTitle={heroTrack?.title}
              />
              <div className="flex items-center justify-center gap-5 pt-0.5">
                <button
                  type="button"
                  disabled={
                    tracks.length === 0 ||
                    (isPlaylistActive ? !playback.canPrev : tracks.length < 2)
                  }
                  onClick={() => void handlePrevTrack()}
                  aria-label="Предыдущий трек"
                  className="tap-bounce flex h-10 w-10 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/[0.1] hover:text-white disabled:opacity-35 cursor-pointer disabled:cursor-default"
                >
                  <SkipBack className="h-[19px] w-[19px] fill-current" strokeWidth={1.8} />
                </button>
                <button
                  type="button"
                  disabled={tracks.length === 0}
                  onClick={() => void handlePlayAll()}
                  aria-label={isPlaylistPlaying ? 'Пауза' : 'Воспроизвести'}
                  className="tap-bounce flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#090d16] shadow-[0_8px_24px_rgba(255,255,255,0.22)] transition-transform active:scale-95 disabled:opacity-45 cursor-pointer"
                >
                  {isPlaylistPlaying ? (
                    <PauseBarsIcon className="h-5 w-5" />
                  ) : isPlaylistActive && playback.loading ? (
                    <TrackDownloadSpinner
                      trackKey={playback.loadingKey ?? undefined}
                      sizeClass="h-5 w-5"
                      showPercent={false}
                      tone="dark"
                    />
                  ) : (
                    <Play className="h-5 w-5 fill-current translate-x-[1px]" strokeWidth={1.8} />
                  )}
                </button>
                <button
                  type="button"
                  disabled={
                    tracks.length === 0 ||
                    (isPlaylistActive ? !playback.canNext : tracks.length < 2)
                  }
                  onClick={() => void handleNextTrack()}
                  aria-label="Следующий трек"
                  className="tap-bounce flex h-10 w-10 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/[0.1] hover:text-white disabled:opacity-35 cursor-pointer disabled:cursor-default"
                >
                  <SkipForward className="h-[19px] w-[19px] fill-current" strokeWidth={1.8} />
                </button>
              </div>
            </div>
          </div>
        ) : !pickerOpen ? (
          <>
            {/* Header */}
            <div className="luna-playlist-header relative z-10 flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.16] px-5 pb-3.5 pt-2.5 sm:pt-4">
              <div className="flex min-w-0 items-center gap-3">
                <div className="luna-playlist-icon-badge flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/[0.28] bg-white/[0.16] text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.38)]">
                  <ListMusic className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="truncate font-display text-[17px] font-semibold leading-tight text-white drop-shadow-sm">
                    Плейлист
                  </h2>
                  <p className="luna-playlist-subtitle mt-0.5 truncate text-[12px] text-white/65">
                    {tracks.length === 0
                      ? `Пока нет треков · до ${MAX_USER_PLAYLIST_TRACKS}`
                      : `${tracks.length} / ${MAX_USER_PLAYLIST_TRACKS}${
                          totalDuration > 0 ? ` · ${formatTotalDuration(totalDuration)}` : ''
                        }`}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {audioOutput.bluetoothConnected && (
                  <span
                    role="status"
                    aria-label={
                      audioOutput.deviceLabel
                        ? `Bluetooth подключён: ${audioOutput.deviceLabel}`
                        : 'Bluetooth-аудио подключено'
                    }
                    title={
                      audioOutput.deviceLabel
                        ? `Подключено: ${audioOutput.deviceLabel}`
                        : 'Подключено по Bluetooth'
                    }
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-sky-400/35 bg-sky-400/18 px-2.5 text-[11.5px] font-medium text-[#7DD3FC] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
                  >
                    <Bluetooth className="h-[15px] w-[15px] shrink-0" strokeWidth={2.2} />
                    {audioOutput.deviceLabel && (
                      <span className="hidden max-w-[84px] truncate sm:inline">
                        {audioOutput.deviceLabel}
                      </span>
                    )}
                  </span>
                )}
                <SleepTimerButton variant="playlist" onNotify={onNotify} />
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Закрыть плейлист"
                  className="luna-playlist-circle-btn tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/[0.26] bg-white/[0.14] text-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.34)] transition-colors hover:bg-white/[0.24] hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Unified Scrollable Body: Hero Controls + Full Track List */}
            <div
              ref={scrollBodyRef}
              onScroll={() => {
                if (pendingHoldRef.current) {
                  cancelPendingHold();
                }
              }}
              className="relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain tg-scroll"
            >
              <div className="space-y-2.5 border-b border-white/[0.12] px-4 pb-3 pt-2.5">
                {/* Circular album cover directly above the play button (only shown when track has a photo) */}
                <PlaylistHeroCover
                  track={heroTrack}
                  accountKey={accountKey}
                  onNotify={onNotify}
                  onForwardCover={onForwardCover}
                />

                {/* Single-line live synced lyric fading cleanly between vinyl and track title */}
                <PlaylistInlineLyricLine
                  track={heroTrack}
                  accountKey={accountKey}
                  onOpenFullLyrics={() => setLyricsOpen(true)}
                />

                {/* Current track title & optional performer between vinyl and transport buttons */}
                {heroTrack && (
                  <div className="min-w-0 px-3 pt-0.5 text-center">
                    <div className="luna-playlist-track-title mx-auto max-w-full truncate text-[15px] font-semibold leading-snug text-white">
                      {heroTrack.title || 'Без названия'}
                    </div>
                    {heroPerformer && (
                      <div className="luna-playlist-subtitle mx-auto mt-0.5 max-w-full truncate text-[12px] font-medium leading-tight text-white/65">
                        {heroPerformer}
                      </div>
                    )}
                  </div>
                )}

              {/* Floating liquid-glass transport controls: Prev / Play-Pause / Next */}
              <div className="flex justify-center pt-0.5">
                <div
                  role="group"
                  aria-label="Управление воспроизведением"
                  className="luna-playlist-nav-group relative flex items-center justify-center gap-4 rounded-full border border-white/[0.26] bg-gradient-to-b from-white/[0.16] via-white/[0.08] to-white/[0.05] px-3.5 py-2 shadow-[inset_0_1px_1px_rgba(255,255,255,0.44),inset_0_-1px_1px_rgba(255,255,255,0.08),0_16px_38px_rgba(0,0,0,0.28)]"
                >
                  {/* Specular top glass edge highlight */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-7 top-0 h-px bg-gradient-to-r from-transparent via-white/65 to-transparent"
                  />

                  <button
                    type="button"
                    disabled={
                      tracks.length === 0 ||
                      (isPlaylistActive ? !playback.canPrev : tracks.length < 2)
                    }
                    onClick={() => void handlePrevTrack()}
                    aria-label="Предыдущий трек"
                    title="Предыдущий трек"
                    className="luna-playlist-nav-btn tap-bounce flex h-12 w-12 items-center justify-center rounded-full border border-white/[0.2] bg-white/[0.1] text-white/95 shadow-[inset_0_1px_0_rgba(255,255,255,0.34),0_6px_16px_rgba(0,0,0,0.18)] transition-all duration-150 hover:bg-white/[0.2] hover:text-white active:scale-95 disabled:opacity-35 disabled:hover:bg-white/[0.1] cursor-pointer disabled:cursor-default"
                  >
                    <SkipBack className="h-[22px] w-[22px] fill-current" strokeWidth={1.8} />
                  </button>

                  <button
                    type="button"
                    disabled={tracks.length === 0}
                    onClick={() => void handlePlayAll()}
                    aria-label={isPlaylistPlaying ? 'Пауза' : 'Воспроизвести'}
                    title={isPlaylistPlaying ? 'Пауза' : 'Воспроизвести'}
                    className={`luna-playlist-play-all tap-bounce relative flex h-[62px] w-[62px] items-center justify-center rounded-full border transition-all duration-150 active:scale-95 disabled:opacity-45 cursor-pointer ${
                      isPlaylistPlaying
                        ? 'is-playing border-white/95 bg-gradient-to-b from-white via-white/[0.94] to-slate-100/[0.9] text-[#090d16] shadow-[0_12px_32px_rgba(255,255,255,0.28),inset_0_1.5px_1px_rgba(255,255,255,1),inset_0_-2px_6px_rgba(15,23,42,0.08)]'
                        : 'border-white/90 bg-gradient-to-b from-white/[0.96] via-white/[0.9] to-slate-100/[0.84] text-[#090d16] shadow-[0_10px_28px_rgba(255,255,255,0.22),inset_0_1.5px_1px_rgba(255,255,255,1),inset_0_-2px_6px_rgba(15,23,42,0.08)] hover:from-white hover:to-white/[0.94]'
                    }`}
                  >
                    {isPlaylistPlaying ? (
                      <PauseBarsIcon className="h-[26px] w-[26px]" />
                    ) : isPlaylistActive && playback.loading ? (
                      <TrackDownloadSpinner
                        trackKey={playback.loadingKey ?? undefined}
                        sizeClass="h-6 w-6"
                        showPercent={false}
                        tone="auto"
                      />
                    ) : (
                      <Play className="h-[26px] w-[26px] fill-current translate-x-[1.5px]" strokeWidth={1.8} />
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={
                      tracks.length === 0 ||
                      (isPlaylistActive ? !playback.canNext : tracks.length < 2)
                    }
                    onClick={() => void handleNextTrack()}
                    aria-label="Следующий трек"
                    title="Следующий трек"
                    className="luna-playlist-nav-btn tap-bounce flex h-12 w-12 items-center justify-center rounded-full border border-white/[0.2] bg-white/[0.1] text-white/95 shadow-[inset_0_1px_0_rgba(255,255,255,0.34),0_6px_16px_rgba(0,0,0,0.18)] transition-all duration-150 hover:bg-white/[0.2] hover:text-white active:scale-95 disabled:opacity-35 disabled:hover:bg-white/[0.1] cursor-pointer disabled:cursor-default"
                  >
                    <SkipForward className="h-[22px] w-[22px] fill-current" strokeWidth={1.8} />
                  </button>
                </div>
              </div>

              {/* Playback mode selector: Зациклить / По кругу / Рандом */}
              <div
                role="radiogroup"
                aria-label="Режим воспроизведения"
                className="luna-playlist-mode-group grid grid-cols-3 gap-1 rounded-[22px] border border-white/[0.26] bg-white/[0.12] p-1 shadow-[inset_0_1px_1px_rgba(255,255,255,0.34),0_8px_24px_rgba(0,0,0,0.22)]"
              >
                {MODE_OPTIONS.map(({id, label, ariaLabel, icon: Icon}) => {
                  const active = playMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      aria-label={ariaLabel || label}
                      title={ariaLabel || label}
                      onClick={() => handleChangeMode(id)}
                      className={`luna-playlist-mode-btn tap-bounce flex h-[46px] flex-col items-center justify-center gap-0.5 rounded-[18px] px-1 text-[10.5px] font-semibold leading-none transition-colors duration-150 cursor-pointer ${
                        active
                          ? 'is-active border border-white/90 bg-white/[0.92] text-[#090d16] shadow-[0_4px_14px_rgba(255,255,255,0.26),inset_0_1px_0_rgba(255,255,255,1)]'
                          : 'border border-transparent bg-white/[0.04] text-white/85 hover:bg-white/[0.14] hover:text-white'
                      }`}
                    >
                      <Icon className="h-[15px] w-[15px] shrink-0" />
                      <span className="max-w-full truncate">{label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Add music from Telegram button */}
              <button
                type="button"
                onClick={handleOpenPicker}
                className="luna-playlist-add-btn tap-bounce flex h-10 w-full items-center justify-center gap-2 rounded-full border border-white/[0.26] bg-white/[0.14] px-3 text-[13px] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.32)] transition-colors hover:bg-white/[0.22] cursor-pointer"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/[0.24] text-white">
                  <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
                </span>
                <span>Добавить музыку из Telegram</span>
              </button>

              {/* Live seekable progress bar / download progress below Add Music */}
              <PlaylistSeekBar
                onForward={
                  onForwardTrack && heroTrack
                    ? () => onForwardTrack(heroTrack)
                    : undefined
                }
                forwardTitle={heroTrack?.title}
              />
              </div>

              {/* Track List */}
              <div className="px-4 pb-6 pt-3">
              {tracks.length === 0 ? (
                <div className="flex h-full min-h-[210px] flex-col items-center justify-center px-4 text-center">
                  <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-3xl border border-white/[0.24] bg-white/[0.14] text-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.32)]">
                    <Music className="h-7 w-7" />
                  </div>
                  <p className="text-[14.5px] font-semibold text-white">
                    Ваш плейлист пуст
                  </p>
                  <p className="luna-playlist-subtitle mt-1.5 max-w-[260px] text-[12.5px] leading-relaxed text-white/65">
                    Нажмите «Добавить музыку из Telegram», чтобы выбрать треки из чатов, ботов и Избранного
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {tracks.map((track, idx) => {
                    const trackKey = `luna-playlist:${accountKey}:${track.id}`;
                    const isCurrent = playback.trackKey === trackKey;
                    const isLoading =
                      playback.loading &&
                      (playback.loadingKey === trackKey ||
                        (!playback.loadingKey && isCurrent));
                    const isPlaying = isCurrent && playback.playing;
                    const isGrabbed = draggingTrackId === track.id;
                    const isJiggling = draggingTrackId !== null && !isGrabbed;

                    return (
                      <PlaylistTrackRow
                        key={track.id}
                        track={track}
                        trackKey={trackKey}
                        idx={idx}
                        isCurrent={isCurrent}
                        isLoading={isLoading}
                        isPlaying={isPlaying}
                        isGrabbed={isGrabbed}
                        isJiggling={isJiggling}
                        isAnyDragging={draggingTrackId !== null}
                        showForward={Boolean(onForwardTrack)}
                        onRegisterRef={registerRowWrapRef}
                        onPointerDown={handleTrackPointerDown}
                        onPlayById={handlePlaySingleById}
                        onForwardByTrack={onForwardTrack}
                        onRequestDelete={handleRequestDeleteTrack}
                      />
                    );
                  })}
                </div>
              )}
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Telegram Music Picker View */}
            <div className="luna-playlist-header relative z-10 flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.16] px-4 pb-3 pt-2.5 sm:pt-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  aria-label="Назад к плейлисту"
                  className="luna-playlist-circle-btn tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/[0.26] bg-white/[0.14] text-white/95 shadow-[inset_0_1px_0_rgba(255,255,255,0.32)] hover:bg-white/[0.24] cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <div className="min-w-0">
                  <h2 className="truncate text-[15px] font-semibold leading-tight text-white drop-shadow-sm">
                    Добавить музыку из Telegram
                  </h2>
                  <p className="luna-playlist-subtitle mt-0.5 truncate text-[11.5px] text-white/65">
                    Чаты, личные диалоги, боты и Избранное
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  void loadTelegramMusic({preserveExisting: pickerTracks.length > 0})
                }
                disabled={pickerLoading}
                aria-label="Обновить список музыки"
                title="Обновить"
                className="luna-playlist-circle-btn tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/[0.26] bg-white/[0.14] text-white/95 shadow-[inset_0_1px_0_rgba(255,255,255,0.32)] hover:bg-white/[0.24] disabled:opacity-45 cursor-pointer"
              >
                <RefreshCw className={`h-4 w-4 ${pickerLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {/* Search + Quick Select All */}
            <div className="relative z-10 shrink-0 space-y-2 border-b border-white/[0.12] px-4 py-2.5">
              <div className="luna-playlist-search flex h-10 items-center gap-2 rounded-full border border-white/[0.24] bg-white/[0.14] px-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]">
                <Search className="h-4 w-4 shrink-0 text-white/70" />
                <input
                  type="text"
                  value={pickerSearch}
                  onChange={(e) => {
                    setPickerSearch(e.target.value);
                    setVisiblePickerCount(PICKER_PAGE_SIZE);
                  }}
                  placeholder="Поиск по названию, артисту или чату…"
                  className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-white placeholder-white/60 outline-none"
                />
                {pickerSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setPickerSearch('');
                      setVisiblePickerCount(PICKER_PAGE_SIZE);
                    }}
                    aria-label="Очистить поиск"
                    className="flex h-6 w-6 items-center justify-center rounded-full text-white/70 hover:bg-white/15 hover:text-white cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {!pickerLoading && selectableFilteredIds.length > 0 && (
                <div className="flex items-center justify-between px-1 text-[11.5px]">
                  <span className="luna-playlist-subtitle text-white/70">
                    {remainingPickerCount > 0
                      ? `Показано ${visiblePickerTracks.length} из ${filteredPickerTracks.length}`
                      : `Найдено: ${filteredPickerTracks.length}`}
                  </span>
                  <button
                    type="button"
                    onClick={handleToggleSelectAll}
                    className="luna-playlist-link font-semibold text-white transition-opacity hover:opacity-80 cursor-pointer"
                  >
                    {allSelectableChosen ? 'Снять выделение' : 'Выбрать все'}
                  </button>
                </div>
              )}
            </div>

            {/* Picker List */}
            <div className="relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 tg-scroll">
              {pickerLoading && pickerTracks.length === 0 ? (
                <div className="luna-playlist-subtitle flex h-full min-h-[220px] flex-col items-center justify-center gap-2.5 text-center text-[13px] text-white/75">
                  <Loader2 className="h-6 w-6 animate-spin text-white" />
                  <span>Загрузка музыки из чатов Telegram…</span>
                </div>
              ) : pickerError && pickerTracks.length === 0 ? (
                <div className="flex h-full min-h-[220px] flex-col items-center justify-center px-4 text-center">
                  <p className="text-[13.5px] font-medium text-rose-200">{pickerError}</p>
                  <button
                    type="button"
                    onClick={() => void loadTelegramMusic()}
                    className="luna-playlist-circle-btn tap-bounce mt-3 h-9 rounded-full border border-white/[0.26] bg-white/[0.16] px-4 text-xs font-medium text-white cursor-pointer"
                  >
                    Повторить
                  </button>
                </div>
              ) : filteredPickerTracks.length === 0 ? (
                <div className="flex h-full min-h-[220px] flex-col items-center justify-center px-4 text-center">
                  <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/[0.22] bg-white/[0.14] text-white/80">
                    <Music className="h-6 w-6" />
                  </div>
                  <p className="text-[14px] font-semibold text-white">
                    Музыка не найдена
                  </p>
                  <p className="luna-playlist-subtitle mt-1 max-w-[260px] text-[12px] leading-relaxed text-white/65">
                    {pickerSearch
                      ? 'Попробуйте другой поисковый запрос'
                      : 'Отправьте или перешлите аудиофайлы в «Избранное» или любой чат Telegram'}
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {pickerLoading && (
                    <div className="luna-playlist-subtitle mb-2 flex items-center justify-center gap-2 rounded-full border border-white/[0.2] bg-white/[0.12] px-3 py-1.5 text-[11.5px] text-white/85">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
                      <span>Загружаются остальные треки ({pickerTracks.length})…</span>
                    </div>
                  )}
                  {visiblePickerTracks.map((candidate) => {
                    const previewKey = `picker-preview:${candidate.id}`;
                    const isPreviewCurrent = playback.trackKey === previewKey;
                    return (
                      <PlaylistPickerRow
                        key={candidate.id}
                        candidate={candidate}
                        alreadyAdded={existingIdSet.has(candidate.id)}
                        isSelected={selectedIds.has(candidate.id)}
                        isPreviewCurrent={isPreviewCurrent}
                        isPreviewPlaying={isPreviewCurrent && playback.playing}
                        isPreviewLoading={
                          playback.loading && playback.loadingKey === previewKey
                        }
                        onToggleSelect={handleToggleSelect}
                        onPreview={handlePreviewPickerTrack}
                      />
                    );
                  })}
                  {remainingPickerCount > 0 && (
                    <button
                      type="button"
                      onClick={handleLoadMorePickerTracks}
                      className="luna-playlist-circle-btn tap-bounce mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-white/[0.24] bg-white/[0.12] px-4 text-[13px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] hover:bg-white/[0.2] cursor-pointer"
                    >
                      <span>
                        Загрузить ещё{' '}
                        {Math.min(PICKER_PAGE_SIZE, remainingPickerCount)}
                      </span>
                      <span className="font-mono-num text-[11.5px] font-medium text-white/65">
                        (осталось {remainingPickerCount})
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Sticky bottom bar with count and OK button */}
            <div className="luna-playlist-footer relative z-10 flex shrink-0 items-center justify-between gap-3 border-t border-white/[0.16] px-4 py-3">
              <div className="luna-playlist-subtitle min-w-0 text-[13px] text-white/75">
                {selectedIds.size > 0 ? (
                  <span className="font-semibold text-white">
                    Выбрано: {selectedIds.size} из {Math.max(0, MAX_USER_PLAYLIST_TRACKS - tracks.length)}
                  </span>
                ) : (
                  <span>
                    Доступно мест: {Math.max(0, MAX_USER_PLAYLIST_TRACKS - tracks.length)} из {MAX_USER_PLAYLIST_TRACKS}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  className="luna-playlist-circle-btn tap-bounce flex h-10 items-center justify-center rounded-full border border-white/[0.24] bg-white/[0.14] px-4 text-[13px] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] hover:bg-white/[0.22] cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  onClick={handleConfirmAdd}
                  className={`luna-playlist-ok-btn tap-bounce flex h-10 min-w-[88px] items-center justify-center gap-1.5 rounded-full border px-5 text-[13.5px] font-semibold transition-all cursor-pointer ${
                    selectedIds.size > 0
                      ? 'border-white/95 bg-white/[0.94] text-[#0b1120] shadow-[0_6px_20px_rgba(255,255,255,0.3),inset_0_1px_0_rgba(255,255,255,1)] hover:bg-white'
                      : 'border-white/[0.24] bg-white/[0.14] text-white/85 hover:bg-white/[0.22]'
                  }`}
                >
                  <Check className="h-4 w-4" strokeWidth={2.5} />
                  <span>{selectedIds.size > 0 ? `ОК (${selectedIds.size})` : 'ОК'}</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {pendingDeleteTrack &&
        ReactDOM.createPortal(
          <div
            className="luna-context-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4 animate-backdrop-in"
            onClick={(e) => {
              e.stopPropagation();
              setPendingDeleteTrack(null);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="luna-playlist-delete-title"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              className="luna-context-menu luna-playlist-delete-confirm animate-ctx-menu-in w-[264px] max-w-[calc(100vw-32px)] overflow-hidden rounded-2xl p-3"
            >
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-rose-400/25 bg-rose-500/15 text-rose-300 luna-playlist-delete-confirm-icon">
                  <Trash2 className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p
                    id="luna-playlist-delete-title"
                    className="luna-playlist-delete-confirm-title text-[13.5px] font-semibold leading-snug text-[#F3F4F6]"
                  >
                    Вы точно хотите удалить?
                  </p>
                  {pendingDeleteTrack.title && (
                    <p className="luna-playlist-delete-confirm-sub mt-0.5 truncate text-[11.5px] leading-tight text-[#9CA3AF]">
                      {pendingDeleteTrack.title}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setPendingDeleteTrack(null);
                  }}
                  className="luna-playlist-delete-confirm-cancel tap-bounce flex h-9 items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.08] px-3 text-[13px] font-medium text-[#F3F4F6] transition-colors hover:bg-white/[0.14] active:bg-white/[0.18] cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = pendingDeleteTrack;
                    setPendingDeleteTrack(null);
                    handleDeleteTrack(target);
                  }}
                  className="luna-playlist-delete-confirm-ok tap-bounce flex h-9 items-center justify-center rounded-xl border border-rose-400/40 bg-rose-500/85 px-3 text-[13px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] transition-colors hover:bg-rose-500 active:bg-rose-600 cursor-pointer"
                >
                  Точно
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>,
    document.body
  );
};
