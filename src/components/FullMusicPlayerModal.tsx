import React, {useEffect, useRef, useState} from 'react';
import {
  Check,
  Download,
  Forward,
  ListMusic,
  ListPlus,
  Loader2,
  Music,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import {
  audioPlayer,
  formatAudioTime,
  type AudioPlayerSnapshot,
  type MusicPlaylistItem,
  type RepeatMode,
} from '../services/audioPlayer';
import {
  addTrackToProfile,
  buildProfileTrackFromMessage,
  isTrackInProfile,
  subscribeProfileMusic,
} from '../services/profileMusicService';
import {
  addMusicItemToUserPlaylist,
  getMusicItemPlaylistId,
  isTrackInUserPlaylist,
  saveProtectedPlaylistCover,
  subscribeUserPlaylist,
} from '../services/playlistService';
import {telegramService} from '../services/telegramClient';
import {pushBackHandler, saveBlobUniversal, triggerHaptic} from '../utils/native';
import {MusicEqualizer} from './MusicEqualizer';
import {CoverViewerModal, type CoverOriginRect} from './CoverViewerModal';
import {VinylTonearm} from './VinylTonearm';

interface FullMusicPlayerModalProps {
  open: boolean;
  snap: AudioPlayerSnapshot;
  myUserId: string;
  onClose: () => void;
  onForwardItem?: (item: MusicPlaylistItem) => void;
  onNotify?: (msg: string) => void;
}

const REPEAT_LABELS: Record<RepeatMode, string> = {
  order: 'По порядку',
  loop_all: 'Зациклить список',
  repeat_one: 'Повтор одного трека',
};

interface ExtractedAccent {
  primary: string;
  dark: string;
  soft: string;
  glow: string;
}

const DEFAULT_PLAYER_ACCENT: ExtractedAccent = {
  primary: '#E5E7EB',
  dark: '#1F2937',
  soft: 'rgba(229, 231, 235, 0.22)',
  glow: 'rgba(186, 230, 253, 0.26)',
};

function extractCoverAccent(img: HTMLImageElement): ExtractedAccent {
  try {
    const size = 24;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    if (!ctx) return DEFAULT_PLAYER_ACCENT;
    ctx.drawImage(img, 0, 0, size, size);
    const {data} = ctx.getImageData(0, 0, size, size);
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let wSum = 0;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 180) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      // Prefer mid-bright vibrant pixels over pure black/white corners
      if (lum < 0.08 || lum > 0.94) continue;
      const weight = 0.25 + sat * 2.2;
      rSum += r * weight;
      gSum += g * weight;
      bSum += b * weight;
      wSum += weight;
    }
    if (wSum <= 0) return DEFAULT_PLAYER_ACCENT;
    const avgR = Math.round(rSum / wSum);
    const avgG = Math.round(gSum / wSum);
    const avgB = Math.round(bSum / wSum);
    // Lift brightness gently for dark background legibility
    const lift = Math.max(avgR, avgG, avgB) < 150 ? 1.32 : 1.05;
    const pR = Math.min(255, Math.round(avgR * lift + 26));
    const pG = Math.min(255, Math.round(avgG * lift + 26));
    const pB = Math.min(255, Math.round(avgB * lift + 26));
    // Darken slightly for light-theme slider contrast
    const dR = Math.max(18, Math.round(avgR * 0.62));
    const dG = Math.max(18, Math.round(avgG * 0.62));
    const dB = Math.max(18, Math.round(avgB * 0.62));
    return {
      primary: `rgb(${pR}, ${pG}, ${pB})`,
      dark: `rgb(${dR}, ${dG}, ${dB})`,
      soft: `rgba(${pR}, ${pG}, ${pB}, 0.28)`,
      glow: `rgba(${pR}, ${pG}, ${pB}, 0.42)`,
    };
  } catch {
    return DEFAULT_PLAYER_ACCENT;
  }
}

const PlaylistTrackCover: React.FC<{
  item: MusicPlaylistItem;
  isActive: boolean;
  isPlaying: boolean;
  isLoading: boolean;
}> = ({item, isActive, isPlaying, isLoading}) => {
  const [coverUrl, setCoverUrl] = useState<string | null>(item.coverUrl ?? null);
  const [coverFailed, setCoverFailed] = useState(false);

  useEffect(() => {
    setCoverFailed(false);
    if (item.coverUrl) {
      setCoverUrl(item.coverUrl);
      return;
    }
    let cancelled = false;
    const source =
      item.profileTrack?.document || item.message || item.profileTrack?.message;
    const promise = source
      ? telegramService.getAudioCoverUrl(source, {priority: 'normal'})
      : item.resolveCover
        ? item.resolveCover(null)
        : null;
    if (!promise) return;
    void promise.then((url) => {
      if (!cancelled && url) {
        setCoverUrl(url);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [item.key, item.coverUrl, item.profileTrack, item.message, item.resolveCover]);

  const hasCover = Boolean(coverUrl && !coverFailed);
  return (
    <div
      className={`luna-music-cover-box relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden border border-white/[0.18] bg-white/[0.06] ${
        hasCover ? 'rounded-full' : 'rounded-xl'
      }`}
    >
      {hasCover && (
        <>
          <img
            src={coverUrl!}
            alt={item.title}
            onError={() => setCoverFailed(true)}
            className={`h-full w-full object-cover ${
              isActive && isPlaying ? 'luna-vinyl-spin' : ''
            }`}
          />
          <span
            aria-hidden="true"
            className="luna-vinyl-grooves pointer-events-none absolute inset-0 rounded-full opacity-75"
          />
          <span
            aria-hidden="true"
            className="luna-vinyl-sheen pointer-events-none absolute inset-0 rounded-full opacity-60"
          />
        </>
      )}
      {isActive && isLoading ? (
        <div
          className={`flex items-center justify-center ${
            hasCover ? 'absolute inset-0 bg-black/45' : ''
          }`}
        >
          <Loader2 className="h-4 w-4 animate-spin text-white" />
        </div>
      ) : isActive ? (
        <div
          className={`flex items-center justify-center ${
            hasCover ? 'absolute inset-0 bg-black/50' : ''
          }`}
        >
          <MusicEqualizer
            playing={isPlaying}
            bars={4}
            size="sm"
            className={hasCover ? 'music-eq-white-always' : ''}
          />
        </div>
      ) : !hasCover ? (
        <Music className="h-4 w-4 text-[#9CA3AF]" />
      ) : (
        <span
          aria-hidden="true"
          className="luna-vinyl-hole-sm pointer-events-none absolute left-1/2 top-1/2 h-[8px] w-[8px] -translate-x-1/2 -translate-y-1/2"
        />
      )}
    </div>
  );
};

export const FullMusicPlayerModal: React.FC<FullMusicPlayerModalProps> = ({
  open,
  snap,
  myUserId,
  onClose,
  onForwardItem,
  onNotify,
}) => {
  const [downloading, setDownloading] = useState(false);
  const [savingToProfile, setSavingToProfile] = useState(false);
  const [savedToProfile, setSavedToProfile] = useState(false);
  const [savedToPlaylist, setSavedToPlaylist] = useState(false);
  const [heroCoverFailed, setHeroCoverFailed] = useState(false);
  const [upgradedCoverUrl, setUpgradedCoverUrl] = useState<string | null>(null);
  const upgradedCoverKeyRef = useRef<string | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerOrigin, setViewerOrigin] = useState<CoverOriginRect | null>(null);
  const [coverAccent, setCoverAccent] = useState<ExtractedAccent>(DEFAULT_PLAYER_ACCENT);
  const heroCoverRef = useRef<HTMLButtonElement>(null);

  const activeItem = snap.activeItem;
  const playlistAccountKey = myUserId || 'default';
  const activePlaylistTrackId = getMusicItemPlaylistId(activeItem);
  const activeTrackId =
    activeItem?.profileTrack?.id ||
    activeItem?.message?.media?.docId ||
    (activeItem?.message ? `msg_${activeItem.message.chatId}_${activeItem.message.id}` : '');
  const effectiveCoverUrl = upgradedCoverUrl || snap.track?.coverUrl || '';

  useEffect(() => {
    setHeroCoverFailed(false);
    setUpgradedCoverUrl(null);
    upgradedCoverKeyRef.current = null;
    setViewerOpen(false);
    setCoverAccent(DEFAULT_PLAYER_ACCENT);
  }, [snap.track?.coverUrl, snap.track?.key]);

  useEffect(() => {
    if (!open) {
      setViewerOpen(false);
      setViewerOrigin(null);
    }
  }, [open]);

  useEffect(() => {
    if (!myUserId || !activeTrackId) {
      setSavedToProfile(false);
      return;
    }
    setSavedToProfile(isTrackInProfile(myUserId, activeTrackId));
    return subscribeProfileMusic(myUserId, () => {
      setSavedToProfile(isTrackInProfile(myUserId, activeTrackId));
    });
  }, [myUserId, activeTrackId, open]);

  useEffect(() => {
    if (!activePlaylistTrackId) {
      setSavedToPlaylist(false);
      return;
    }
    setSavedToPlaylist(isTrackInUserPlaylist(playlistAccountKey, activePlaylistTrackId));
    return subscribeUserPlaylist(playlistAccountKey, () => {
      setSavedToPlaylist(isTrackInUserPlaylist(playlistAccountKey, activePlaylistTrackId));
    });
  }, [playlistAccountKey, activePlaylistTrackId, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (viewerOpen) {
          setViewerOpen(false);
        } else {
          onClose();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    const removeBack = pushBackHandler(() => {
      if (viewerOpen) {
        setViewerOpen(false);
        return true;
      }
      onClose();
      return true;
    });
    return () => {
      document.removeEventListener('keydown', onKey);
      removeBack();
    };
  }, [open, viewerOpen, onClose]);

  if (!open || (!snap.track && !snap.loading)) return null;

  const progress =
    snap.duration > 0 ? Math.min(100, (snap.currentTime / snap.duration) * 100) : 0;

  const showAddToProfile =
    Boolean(activeItem) &&
    Boolean(myUserId) &&
    !(snap.playlistSourceType === 'profile' && snap.playlistIsSelf);

  const handleDownload = async () => {
    if (downloading || !activeItem) return;
    setDownloading(true);
    triggerHaptic('light');
    try {
      if (activeItem.message && activeItem.message.rawMessage) {
        const res = await telegramService.triggerDownload(activeItem.message);
        onNotify?.(res.message);
      } else if (activeItem.profileTrack?.document) {
        const fallbackName =
          activeItem.profileTrack.fileName ||
          `${activeItem.performer ? `${activeItem.performer} - ` : ''}${activeItem.title}.mp3`;
        const blobRes = await telegramService.downloadDocumentBlob(
          activeItem.profileTrack.document,
          fallbackName,
          activeItem.profileTrack.mimeType
        );
        if (!blobRes) {
          onNotify?.('Не удалось загрузить файл');
          return;
        }
        const saved = await saveBlobUniversal(blobRes.blob, blobRes.fileName);
        onNotify?.(saved.message);
      } else {
        onNotify?.('Файл недоступен для скачивания');
      }
    } finally {
      setDownloading(false);
    }
  };

  const handleAddToProfile = async () => {
    if (savingToProfile || !activeItem || !myUserId) return;
    setSavingToProfile(true);
    triggerHaptic('light');
    try {
      const client = telegramService.getRawClient();
      const profileTrack = activeItem.profileTrack
        ? activeItem.profileTrack
        : activeItem.message
          ? buildProfileTrackFromMessage(activeItem.message)
          : null;
      if (!profileTrack) {
        onNotify?.('Не удалось добавить трек в профиль');
        return;
      }
      await addTrackToProfile(client, myUserId, profileTrack);
      setSavedToProfile(true);
      onNotify?.('Трек добавлен в ваш профиль');
    } catch (err: unknown) {
      onNotify?.(
        err instanceof Error && err.message
          ? err.message
          : 'Ошибка сохранения в профиль'
      );
    } finally {
      setSavingToProfile(false);
    }
  };

  const handleAddToPlaylist = () => {
    if (!activeItem) return;
    triggerHaptic('light');
    const res = addMusicItemToUserPlaylist(playlistAccountKey, activeItem);
    if (res.added) {
      setSavedToPlaylist(true);
      onNotify?.('Трек добавлен в плейлист');
    } else if (res.limitReached) {
      onNotify?.('В плейлисте максимум 70 треков');
    } else if (res.trackId) {
      setSavedToPlaylist(true);
      onNotify?.('Трек уже в плейлисте');
    } else {
      onNotify?.('Не удалось добавить трек в плейлист');
    }
  };

  const handleCycleRepeat = () => {
    triggerHaptic('selection');
    const next = audioPlayer.cycleRepeatMode();
    onNotify?.(REPEAT_LABELS[next]);
  };

  const canForward =
    Boolean(onForwardItem) &&
    Boolean(
      activeItem?.message ||
        (activeItem?.profileTrack?.msgId && activeItem?.profileTrack?.sourceChatId)
    );

  return (
    <>
    <div
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 backdrop-blur-md animate-backdrop-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Музыкальный плеер"
        onClick={(e) => e.stopPropagation()}
        style={
          {
            '--player-accent': coverAccent.primary,
            '--player-accent-dark': coverAccent.dark,
            '--player-accent-soft': coverAccent.soft,
            '--player-accent-glow': coverAccent.glow,
          } as React.CSSProperties
        }
        className="glass-card luna-music-modal relative flex h-[92dvh] sm:h-auto sm:max-h-[88vh] w-full sm:max-w-md flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl animate-modal-in safe-pb"
      >
        {/* Live Ambient Cover Backdrop */}
        <div aria-hidden="true" className="luna-music-ambient-layer">
          {Boolean(effectiveCoverUrl && !heroCoverFailed) && (
            <img
              src={effectiveCoverUrl}
              alt=""
              className={`luna-music-ambient-img ${snap.playing ? 'is-playing' : ''}`}
            />
          )}
          <div className="luna-music-ambient-glow" />
        </div>
        <div aria-hidden="true" className="luna-music-ambient-scrim" />

        {/* Header */}
        <div className="luna-music-modal-header relative z-10 flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.12] px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[#BAE6FD]">
              <ListMusic className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
              <span className="truncate">
                {snap.playlistSourceType === 'playlist'
                  ? 'Мой плейлист'
                  : snap.playlistSourceType === 'profile'
                    ? 'Музыка профиля'
                    : 'Музыка чата'}
                {snap.playlistLength > 0 ? ` · ${snap.playlistLength}` : ''}
              </span>
            </div>
            {snap.playlistTitle && (
              <p className="luna-meta-text truncate text-xs text-[#CBD5E1]">{snap.playlistTitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть плеер"
            className="dark-glass-btn tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.85} />
          </button>
        </div>

        {/* Scrollable body: Current track hero + controls + playlist */}
        <div className="relative z-10 flex-1 overflow-y-auto px-5 py-5 tg-scroll">
          {/* Album / Track art hero */}
          <div className="flex flex-col items-center text-center">
            {snap.track?.coverUrl && !heroCoverFailed ? (
              <div className="relative flex h-44 w-52 sm:h-52 sm:w-60 items-center justify-center">
                <button
                  ref={heroCoverRef}
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    const rect = heroCoverRef.current?.getBoundingClientRect();
                    setViewerOrigin(
                      rect
                        ? {
                            left: rect.left,
                            top: rect.top,
                            width: rect.width,
                            height: rect.height,
                          }
                        : null
                    );
                    setViewerOpen(true);
                  }}
                  aria-label="Открыть обложку на весь экран"
                  title="Открыть обложку"
                  className={`luna-music-hero-cover group relative flex h-40 w-40 sm:h-48 sm:w-48 items-center justify-center overflow-hidden rounded-full border border-white/25 bg-black/35 shadow-[0_14px_38px_rgba(0,0,0,0.48)] transition-transform duration-200 hover:scale-[1.02] active:scale-[0.98] cursor-pointer ${
                    snap.playing ? 'music-track-active-glow' : ''
                  }`}
                >
                  <div
                    className={`relative h-full w-full luna-vinyl-spin ${
                      snap.playing ? '' : 'is-paused'
                    }`}
                  >
                    <img
                      src={effectiveCoverUrl}
                      alt={snap.track.title || 'Обложка трека'}
                      decoding="async"
                      onLoad={(e) => {
                        const img = e.currentTarget;
                        setCoverAccent(extractCoverAccent(img));
                        const trackKey = snap.track?.key || '';
                        if (!trackKey || upgradedCoverKeyRef.current === trackKey) return;
                        if (img.naturalWidth >= 500 && img.naturalHeight >= 500) return;
                        upgradedCoverKeyRef.current = trackKey;
                        const docOrMsg =
                          activeItem?.message ?? activeItem?.profileTrack?.document ?? null;
                        void telegramService
                          .upgradeAudioCoverFromEmbedded(docOrMsg, {
                            audioUrl: snap.track?.url || null,
                            docId:
                              activeItem?.profileTrack?.id ||
                              activeItem?.message?.media?.docId,
                            chatId:
                              activeItem?.message?.chatId ||
                              activeItem?.profileTrack?.sourceChatId,
                            msgId:
                              activeItem?.message?.id ||
                              activeItem?.profileTrack?.msgId,
                            minCurrentArea: img.naturalWidth * img.naturalHeight,
                          })
                          .then((hdUrl) => {
                            if (!hdUrl || upgradedCoverKeyRef.current !== trackKey) return;
                            setUpgradedCoverUrl(hdUrl);
                            if (activePlaylistTrackId) {
                              void saveProtectedPlaylistCover(
                                activePlaylistTrackId,
                                hdUrl,
                                {overwrite: true}
                              );
                            }
                          });
                      }}
                      onError={() => setHeroCoverFailed(true)}
                      className="h-full w-full object-cover"
                    />
                    <span
                      aria-hidden="true"
                      className="luna-vinyl-grooves pointer-events-none absolute inset-0 rounded-full opacity-90"
                    />
                  </div>
                  <span
                    aria-hidden="true"
                    className="luna-vinyl-sheen pointer-events-none absolute inset-0 rounded-full opacity-85"
                  />
                  <span
                    aria-hidden="true"
                    className="luna-vinyl-hole pointer-events-none absolute left-1/2 top-1/2 z-10 h-[20px] w-[20px] sm:h-[24px] sm:w-[24px] -translate-x-1/2 -translate-y-1/2"
                  />
                </button>
                <VinylTonearm
                  playing={snap.playing}
                  className="absolute -right-2 sm:-right-1 top-[2px] z-20 h-[142px] w-[102px] sm:h-[164px] sm:w-[116px]"
                />
              </div>
            ) : (
              <div
                className={`luna-music-hero-cover relative flex h-36 w-36 sm:h-40 sm:w-40 items-center justify-center overflow-hidden rounded-2xl border border-white/20 bg-white/[0.06] transition-all duration-300 ${
                  snap.playing ? 'music-track-active-glow' : ''
                }`}
              >
                {snap.playing ? (
                  <MusicEqualizer playing bars={5} size="lg" />
                ) : (
                  <Music className="h-14 w-14 text-[#7DD3FC]/80" />
                )}
              </div>
            )}

            <h3 className="mt-4 max-w-full truncate text-[18px] font-semibold text-[#F3F4F6]">
              {snap.track?.title || 'Загрузка трека…'}
            </h3>
            <p className="mt-0.5 max-w-full truncate text-[13px] text-[#9CA3AF]">
              {snap.track?.performer || 'Неизвестный исполнитель'}
            </p>
            {snap.error && (
              <p className="mt-1.5 text-xs text-red-400">{snap.error}</p>
            )}
          </div>

          {/* Interactive Timeline (accented by album cover) */}
          <div className="mt-6">
            <input
              type="range"
              min={0}
              max={snap.duration > 0 ? snap.duration : 1}
              step={0.1}
              disabled={snap.duration <= 0}
              value={snap.duration > 0 ? Math.min(snap.currentTime, snap.duration) : 0}
              onChange={(e) => audioPlayer.seek(Number(e.target.value))}
              aria-label="Перемотка трека"
              className="ios-music-slider is-accented block w-full disabled:opacity-40"
              style={{'--slider-progress': `${progress}%`} as React.CSSProperties}
            />
            <div className="luna-meta-text mt-2 flex items-center justify-between font-mono-num text-[11.5px] text-[#CBD5E1]">
              <span>{formatAudioTime(snap.currentTime)}</span>
              <span>{formatAudioTime(snap.duration)}</span>
            </div>
          </div>

          {/* Transport Controls */}
          <div className="mt-4 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleCycleRepeat}
              title={`Режим повтора: ${REPEAT_LABELS[snap.repeatMode]}`}
              aria-label={`Режим повтора: ${REPEAT_LABELS[snap.repeatMode]}`}
              className={`dark-glass-btn tap-bounce flex h-11 w-11 items-center justify-center rounded-full cursor-pointer ${
                snap.repeatMode !== 'order'
                  ? 'luna-music-repeat-active border-[#38BDF8]/50 bg-[#38BDF8]/15 text-[#7DD3FC]'
                  : 'text-[#9CA3AF]'
              }`}
            >
              {snap.repeatMode === 'repeat_one' ? (
                <Repeat1 className="h-[18px] w-[18px]" />
              ) : (
                <Repeat className="h-[18px] w-[18px]" />
              )}
            </button>

            <button
              type="button"
              disabled={!snap.canPrev || snap.loading}
              onClick={() => {
                triggerHaptic('light');
                void audioPlayer.prevTrack();
              }}
              aria-label="Предыдущий трек"
              className="dark-glass-btn tap-bounce flex h-12 w-12 items-center justify-center rounded-full disabled:opacity-35 cursor-pointer"
            >
              <SkipBack className="h-5 w-5" />
            </button>

            <button
              type="button"
              disabled={snap.loading}
              onClick={() => {
                triggerHaptic('light');
                audioPlayer.togglePlayPause();
              }}
              aria-label={snap.playing ? 'Пауза' : 'Воспроизвести'}
              className="glass-btn-accent tap-bounce flex h-16 w-16 items-center justify-center rounded-full text-white disabled:opacity-60 cursor-pointer"
            >
              {snap.loading ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : snap.playing ? (
                <Pause className="h-6 w-6 fill-current" strokeWidth={1.6} />
              ) : (
                <Play className="h-6 w-6 fill-current translate-x-[1.5px]" strokeWidth={1.6} />
              )}
            </button>

            <button
              type="button"
              disabled={!snap.canNext || snap.loading}
              onClick={() => {
                triggerHaptic('light');
                void audioPlayer.nextTrack();
              }}
              aria-label="Следующий трек"
              className="dark-glass-btn tap-bounce flex h-12 w-12 items-center justify-center rounded-full disabled:opacity-35 cursor-pointer"
            >
              <SkipForward className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                audioPlayer.cyclePlaybackRate();
              }}
              title="Скорость воспроизведения"
              aria-label="Скорость воспроизведения"
              className="dark-glass-btn tap-bounce flex h-11 min-w-[44px] items-center justify-center rounded-full px-2 font-mono-num text-xs font-semibold cursor-pointer"
            >
              {snap.playbackRate}x
            </button>
          </div>

          <div className="mt-2 text-center text-[11px] text-[#9CA3AF]">
            {snap.shuffle ? 'Рандом · ' : ''}
            {REPEAT_LABELS[snap.repeatMode]}
          </div>

          {/* Full Playlist */}
          {snap.playlist.length > 0 && (
            <div className="mt-6">
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-[#E5E7EB]">
                  Список треков ({snap.playlist.length})
                </span>
              </div>
              <div className="space-y-1.5">
                {snap.playlist.map((item, idx) => {
                  const isActive = item.key === snap.track?.key;
                  const isItemLoading =
                    snap.loading &&
                    (snap.loadingKey === item.key ||
                      (!snap.loadingKey && isActive));
                  const isItemPlaying = isActive && snap.playing;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        void audioPlayer.playPlaylistItemAt(idx);
                      }}
                      className={`luna-music-track-row flex w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition-all cursor-pointer ${
                        isActive || isItemLoading
                          ? 'is-active music-track-active-glow border-[#38BDF8]/40'
                          : 'glass-subcard border-white/[0.08] hover:bg-white/[0.08]'
                      }`}
                    >
                      <PlaylistTrackCover
                        item={item}
                        isActive={isActive || isItemLoading}
                        isPlaying={isItemPlaying}
                        isLoading={isItemLoading}
                      />
                      <div className="min-w-0 flex-1">
                        <div
                          className={`truncate text-[13px] font-medium ${
                            isActive ? 'text-[#7DD3FC]' : 'text-[#F3F4F6]'
                          }`}
                        >
                          {item.title}
                        </div>
                        <div className="truncate text-[11.5px] text-[#9CA3AF]">
                          {item.performer || 'Неизвестный исполнитель'}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono-num text-[11px] text-[#9CA3AF]">
                        {item.duration > 0 ? formatAudioTime(item.duration) : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Action Bar: Add to Playlist / Forward / Download / Add to profile */}
        <div className="luna-music-modal-footer relative z-10 shrink-0 border-t border-white/[0.12] px-4 py-3">
          {Boolean(activeItem && activePlaylistTrackId) && (
            <button
              type="button"
              onClick={handleAddToPlaylist}
              className={`dark-glass-btn tap-bounce mb-2 flex h-10 w-full items-center justify-center gap-2 rounded-2xl px-3 text-[13px] font-medium cursor-pointer ${
                savedToPlaylist
                  ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                  : 'text-[#F3F4F6]'
              }`}
            >
              {savedToPlaylist ? (
                <Check className="h-4 w-4 shrink-0 text-emerald-400" strokeWidth={2.5} />
              ) : (
                <ListPlus className="h-4 w-4 shrink-0 text-[#7DD3FC]" />
              )}
              <span className="truncate">
                {savedToPlaylist ? 'В плейлисте' : 'Добавить в плейлист'}
              </span>
            </button>
          )}
          <div className="flex items-center gap-2">
            {canForward && activeItem && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onForwardItem?.(activeItem);
                }}
                className="dark-glass-btn tap-bounce flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-2xl px-3 text-xs font-medium text-[#E5E7EB] cursor-pointer"
              >
                <Forward className="h-4 w-4 shrink-0 text-[#7DD3FC]" />
                <span className="truncate">Переслать</span>
              </button>
            )}

            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownload()}
              className="dark-glass-btn tap-bounce flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-2xl px-3 text-xs font-medium text-[#E5E7EB] disabled:opacity-50 cursor-pointer"
            >
              {downloading ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#7DD3FC]" />
              ) : (
                <Download className="h-4 w-4 shrink-0 text-[#7DD3FC]" />
              )}
              <span className="truncate">Скачать</span>
            </button>

            {showAddToProfile && (
              <button
                type="button"
                disabled={savingToProfile}
                onClick={() => void handleAddToProfile()}
                className={`dark-glass-btn tap-bounce flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-2xl px-3 text-xs font-medium disabled:opacity-50 cursor-pointer ${
                  savedToProfile
                    ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                    : 'text-[#E5E7EB]'
                }`}
              >
                {savingToProfile ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                ) : savedToProfile ? (
                  <Check className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <Plus className="h-4 w-4 shrink-0 text-[#7DD3FC]" />
                )}
                <span className="truncate">
                  {savedToProfile ? 'В профиле' : 'В профиль'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>

    <CoverViewerModal
      open={viewerOpen && Boolean(effectiveCoverUrl && !heroCoverFailed)}
      coverUrl={effectiveCoverUrl}
      title={snap.track?.title || 'Обложка трека'}
      performer={snap.track?.performer || ''}
      originRect={viewerOrigin}
      onClose={() => setViewerOpen(false)}
      onNotify={onNotify}
    />
    </>
  );
};
