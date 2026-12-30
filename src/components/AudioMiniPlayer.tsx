import React, {useEffect, useState, useSyncExternalStore} from 'react';
import {
  Check,
  ListPlus,
  Loader2,
  Music,
  Pause,
  Play,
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
} from '../services/audioPlayer';
import {
  addMusicItemToUserPlaylist,
  getMusicItemPlaylistId,
  isTrackInUserPlaylist,
  subscribeUserPlaylist,
} from '../services/playlistService';
import {
  isProfileMusicOwnerVisible,
  subscribeVisibleProfileMusic,
} from '../services/profileMusicService';
import {triggerHaptic} from '../utils/native';
import {MusicEqualizer} from './MusicEqualizer';

interface AudioMiniPlayerProps {
  myUserId?: string;
  onOpenFullPlayer?: () => void;
  onNotify?: (msg: string) => void;
}

export const AudioMiniPlayer: React.FC<AudioMiniPlayerProps> = ({
  myUserId,
  onOpenFullPlayer,
  onNotify,
}) => {
  const [snap, setSnap] = useState<AudioPlayerSnapshot>(() => audioPlayer.getSnapshot());
  const [coverFailed, setCoverFailed] = useState(false);
  const [inPlaylist, setInPlaylist] = useState(false);

  const accountKey = myUserId || 'default';
  const activePlaylistTrackId = getMusicItemPlaylistId(snap.activeItem);

  useEffect(() => audioPlayer.subscribe(setSnap), []);
  useEffect(() => {
    setCoverFailed(false);
  }, [snap.track?.coverUrl, snap.track?.key]);

  useEffect(() => {
    if (!activePlaylistTrackId) {
      setInPlaylist(false);
      return;
    }
    setInPlaylist(isTrackInUserPlaylist(accountKey, activePlaylistTrackId));
    return subscribeUserPlaylist(accountKey, () => {
      setInPlaylist(isTrackInUserPlaylist(accountKey, activePlaylistTrackId));
    });
  }, [accountKey, activePlaylistTrackId]);

  const isProfileTrack =
    !snap.track?.isVoice &&
    (Boolean(snap.track?.key?.startsWith('profile:')) ||
      Boolean(snap.loadingKey?.startsWith('profile:')) ||
      snap.activeItem?.sourceType === 'profile' ||
      (snap.playlistSourceType === 'profile' && !snap.track && !snap.activeItem));

  const activeProfileKey =
    (snap.loading && snap.loadingKey?.startsWith('profile:') ? snap.loadingKey : null) ??
    (snap.track?.key?.startsWith('profile:') ? snap.track.key : null);
  const activeProfileOwnerId =
    (activeProfileKey ? activeProfileKey.split(':')[1] : null) ||
    snap.playlistOwnerId ||
    null;

  const isProfileOwnerOpen = useSyncExternalStore(
    subscribeVisibleProfileMusic,
    () =>
      isProfileMusicOwnerVisible(activeProfileOwnerId) ||
      (snap.playlistIsSelf && Boolean(myUserId) && isProfileMusicOwnerVisible(myUserId)),
    () => false
  );

  if (!snap.track && !snap.loading && !snap.error) return null;
  if (isProfileTrack && isProfileOwnerOpen) return null;

  const progress =
    snap.duration > 0 ? Math.min(100, (snap.currentTime / snap.duration) * 100) : 0;
  const isMusic = Boolean(snap.track && !snap.track.isVoice);
  const canAddToPlaylist =
    isMusic && Boolean(snap.activeItem && activePlaylistTrackId);

  const handleAddToPlaylist = () => {
    if (!snap.activeItem) return;
    triggerHaptic('light');
    const res = addMusicItemToUserPlaylist(accountKey, snap.activeItem);
    if (res.added) {
      setInPlaylist(true);
      onNotify?.('Трек добавлен в плейлист');
    } else if (res.limitReached) {
      onNotify?.('В плейлисте максимум 70 треков');
    } else if (res.trackId) {
      setInPlaylist(true);
      onNotify?.('Трек уже в плейлисте');
    } else {
      onNotify?.('Не удалось добавить трек в плейлист');
    }
  };

  return (
    <div className="glass-panel luna-music-mini-bar z-30 flex min-h-[54px] md:min-h-[50px] shrink-0 items-center gap-2 border-b px-3 sm:px-4 py-1 safe-pt">
      {/* Compact 3-button Dark Liquid Glass transport controls */}
      <div className="flex shrink-0 items-center gap-1.5">
        {isMusic && (
          <button
            type="button"
            disabled={!snap.canPrev || snap.loading}
            onClick={() => {
              triggerHaptic('light');
              void audioPlayer.prevTrack();
            }}
            title="Предыдущий трек"
            aria-label="Предыдущий трек"
            className="dark-glass-btn dark-glass-btn-round flex shrink-0 items-center justify-center disabled:opacity-35 cursor-pointer"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>
        )}

        <button
          type="button"
          disabled={snap.loading}
          onClick={() => {
            triggerHaptic('light');
            audioPlayer.togglePlayPause();
          }}
          aria-label={snap.playing ? 'Пауза' : 'Воспроизвести'}
          className="dark-glass-btn dark-glass-btn-round flex shrink-0 items-center justify-center disabled:opacity-60 cursor-pointer"
        >
          {snap.loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : snap.playing ? (
            <Pause className="h-3.5 w-3.5 fill-current" strokeWidth={1.6} />
          ) : (
            <Play className="h-3.5 w-3.5 fill-current translate-x-[1px]" strokeWidth={1.6} />
          )}
        </button>

        {isMusic && (
          <button
            type="button"
            disabled={!snap.canNext || snap.loading}
            onClick={() => {
              triggerHaptic('light');
              void audioPlayer.nextTrack();
            }}
            title="Следующий трек"
            aria-label="Следующий трек"
            className="dark-glass-btn dark-glass-btn-round flex shrink-0 items-center justify-center disabled:opacity-35 cursor-pointer"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Roomier clickable track area separated from seek slider */}
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 px-1">
        <div
          role={isMusic && onOpenFullPlayer ? 'button' : undefined}
          tabIndex={isMusic && onOpenFullPlayer ? 0 : undefined}
          onClick={
            isMusic && onOpenFullPlayer
              ? () => {
                  triggerHaptic('light');
                  onOpenFullPlayer();
                }
              : undefined
          }
          onKeyDown={
            isMusic && onOpenFullPlayer
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenFullPlayer();
                  }
                }
              : undefined
          }
          className={`flex min-w-0 items-center justify-between gap-2 py-0.5 text-xs ${
            isMusic && onOpenFullPlayer
              ? 'cursor-pointer rounded-lg transition-colors hover:bg-white/[0.04]'
              : ''
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            {isMusic &&
              (snap.track?.coverUrl && !coverFailed ? (
                <div className="relative flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-lg ring-1 ring-white/15 bg-black/40">
                  <img
                    src={snap.track.coverUrl}
                    alt={snap.track.title || 'Обложка'}
                    onError={() => setCoverFailed(true)}
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : (
                <div className="luna-music-cover-box flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.07] ring-1 ring-white/10">
                  {snap.playing ? (
                    <MusicEqualizer playing bars={4} size="sm" />
                  ) : (
                    <Music className="h-3.5 w-3.5 text-white/75" />
                  )}
                </div>
              ))}
            <div className="min-w-0 flex-1">
              <div className="luna-music-title truncate font-medium leading-tight text-white/95">
                {snap.track
                  ? snap.track.title
                  : snap.loading
                    ? 'Загрузка трека…'
                    : snap.error || 'Ошибка загрузки'}
              </div>
              {snap.track?.performer && (
                <div className="luna-music-meta truncate text-[10.5px] leading-tight text-[#94A3B8]">
                  {snap.track.performer}
                </div>
              )}
            </div>
          </div>
          <span className={`shrink-0 font-mono-num text-[11px] ${snap.error ? 'text-red-400' : 'text-[#94A3B8]'}`}>
            {snap.error
              ? 'Ошибка'
              : `${formatAudioTime(snap.currentTime)} / ${formatAudioTime(snap.duration)}`}
          </span>
        </div>

        <input
          type="range"
          min={0}
          max={snap.duration > 0 ? snap.duration : 1}
          step={0.1}
          disabled={snap.duration <= 0}
          value={snap.duration > 0 ? Math.min(snap.currentTime, snap.duration) : 0}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => audioPlayer.seek(Number(e.target.value))}
          aria-label="Перемотка"
          className="ios-music-slider block w-full disabled:opacity-40"
          style={{'--slider-progress': `${progress}%`} as React.CSSProperties}
        />
      </div>

      {isMusic && (
        <button
          type="button"
          onClick={() => {
            triggerHaptic('selection');
            audioPlayer.cycleRepeatMode();
          }}
          title="Режим повтора"
          aria-label="Режим повтора"
          className={`dark-glass-btn dark-glass-btn-round hidden sm:flex shrink-0 items-center justify-center cursor-pointer ${
            snap.repeatMode !== 'order' ? 'text-[#7DD3FC]' : ''
          }`}
        >
          {snap.repeatMode === 'repeat_one' ? (
            <Repeat1 className="h-3.5 w-3.5" />
          ) : (
            <Repeat className="h-3.5 w-3.5" />
          )}
        </button>
      )}

      {canAddToPlaylist && (
        <button
          type="button"
          onClick={handleAddToPlaylist}
          title={inPlaylist ? 'Уже в плейлисте' : 'Добавить в плейлист'}
          aria-label={inPlaylist ? 'Уже в плейлисте' : 'Добавить в плейлист'}
          className={`dark-glass-btn dark-glass-btn-round flex shrink-0 items-center justify-center cursor-pointer ${
            inPlaylist ? 'text-emerald-400 border-emerald-400/35' : 'text-[#7DD3FC]'
          }`}
        >
          {inPlaylist ? (
            <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
          ) : (
            <ListPlus className="h-3.5 w-3.5" />
          )}
        </button>
      )}

      <button
        type="button"
        onClick={() => audioPlayer.cyclePlaybackRate()}
        title="Скорость воспроизведения"
        aria-label="Скорость воспроизведения"
        className="dark-glass-btn flex h-8 min-w-[38px] shrink-0 items-center justify-center rounded-full px-2 font-mono-num text-[11px] font-medium cursor-pointer"
      >
        {snap.playbackRate}x
      </button>

      <button
        type="button"
        onClick={() => audioPlayer.stop()}
        aria-label="Закрыть плеер"
        className="dark-glass-btn dark-glass-btn-round flex shrink-0 items-center justify-center cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
