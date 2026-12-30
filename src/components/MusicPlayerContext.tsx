import React, {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {
  audioPlayer,
  type AudioPlayerSnapshot,
  type MusicPlaylistItem,
  type PlaylistMeta,
} from '../services/audioPlayer';
import {telegramService} from '../services/telegramClient';
import {audioOutputService} from '../services/audioOutputService';
import {SystemMediaSessionController} from '../services/mediaSession';
import {AudioMiniPlayer} from './AudioMiniPlayer';
import {FullMusicPlayerModal} from './FullMusicPlayerModal';

interface MusicPlayerContextValue {
  snapshot: AudioPlayerSnapshot;
  isFullPlayerOpen: boolean;
  openFullPlayer: () => void;
  closeFullPlayer: () => void;
  playPlaylist: (
    items: MusicPlaylistItem[],
    startIndex: number,
    meta?: PlaylistMeta
  ) => Promise<void>;
  togglePlayPause: () => void;
  nextTrack: () => Promise<void>;
  prevTrack: () => Promise<void>;
  cycleRepeatMode: () => void;
}

const MusicPlayerContext = createContext<MusicPlayerContextValue | null>(null);

interface MusicPlayerProviderProps {
  myUserId: string;
  onForwardTrack?: (item: MusicPlaylistItem) => void;
  onOpenPlaylist?: () => void;
  onNotify?: (msg: string) => void;
  children: React.ReactNode;
}

export const MusicPlayerProvider: React.FC<MusicPlayerProviderProps> = ({
  myUserId,
  onForwardTrack,
  onOpenPlaylist,
  onNotify,
  children,
}) => {
  const [snapshot, setSnapshot] = useState<AudioPlayerSnapshot>(() =>
    audioPlayer.getSnapshot()
  );
  const [isFullPlayerOpen, setIsFullPlayerOpen] = useState(false);
  const isFullPlayerOpenRef = useRef(false);
  isFullPlayerOpenRef.current = isFullPlayerOpen;

  useEffect(() => {
    audioPlayer.setTrackLoader((msg, onProgress) =>
      telegramService.createOwnedMediaUrl(msg, onProgress)
    );
    audioPlayer.setDocumentLoader((doc, mimeType, onProgress) =>
      telegramService.createDocumentMediaUrl(doc, mimeType, onProgress)
    );
    audioPlayer.setCoverLoader((item, audioUrl) => {
      if (item.profileTrack?.document) {
        return telegramService.getAudioCoverUrl(item.profileTrack.document, {
          priority: 'high',
          audioUrl,
        });
      }
      if (item.message) {
        return telegramService.getAudioCoverUrl(item.message, {
          priority: 'high',
          audioUrl,
        });
      }
      if (item.profileTrack?.message) {
        return telegramService.getAudioCoverUrl(item.profileTrack.message, {
          priority: 'high',
          audioUrl,
        });
      }
      if (item.resolveCover) {
        return item.resolveCover(audioUrl);
      }
      return Promise.resolve(null);
    });
    let lastNoisyToastAt = 0;
    const handleOutputDisconnect = (label?: string, isBluetooth?: boolean) => {
      if (!audioPlayer.isPlaying()) return;
      audioPlayer.pauseImmediate();
      const now = Date.now();
      if (now - lastNoisyToastAt < 1200) return;
      lastNoisyToastAt = now;
      if (label) {
        onNotify?.(`Отключено «${label}» — пауза`);
      } else if (isBluetooth) {
        onNotify?.('Bluetooth-устройство отключено — пауза');
      } else {
        onNotify?.('Наушники отключены — пауза');
      }
    };

    const mediaSession = new SystemMediaSessionController({
      onPlay: () => audioPlayer.playImmediate(),
      onPause: () => audioPlayer.pauseImmediate(),
      onToggle: () => audioPlayer.togglePlayPauseImmediate(),
      onPrev: () => {
        void audioPlayer.prevTrack();
      },
      onNext: () => {
        void audioPlayer.nextTrack();
      },
      onSeek: (seconds) => audioPlayer.seek(seconds),
      onStop: () => audioPlayer.stop(),
      onNoisyPause: () => handleOutputDisconnect(undefined, undefined),
    });
    mediaSession.init();

    const unsubDisconnect = audioOutputService.onDisconnect((ev) => {
      handleOutputDisconnect(ev.label || undefined, ev.reason === 'bluetooth');
    });

    const unsubError = audioPlayer.onError((msg) => {
      onNotify?.(msg);
    });
    const unsubSnap = audioPlayer.subscribe((next) => {
      mediaSession.sync(next);
      if (!next.track && !next.loading) {
        setIsFullPlayerOpen(false);
      }
      setSnapshot((prev) => {
        if (isFullPlayerOpenRef.current) return next;
        if (
          prev.track?.key === next.track?.key &&
          prev.playing === next.playing &&
          prev.loading === next.loading &&
          prev.loadingKey === next.loadingKey &&
          prev.error === next.error
        ) {
          return prev;
        }
        return next;
      });
    });
    return () => {
      unsubDisconnect();
      unsubError();
      unsubSnap();
      mediaSession.destroy();
    };
  }, [onNotify]);

  const openFullPlayer = useCallback(() => {
    setSnapshot(audioPlayer.getSnapshot());
    setIsFullPlayerOpen(true);
  }, []);
  const closeFullPlayer = useCallback(() => setIsFullPlayerOpen(false), []);
  const handleMiniPlayerOpen = useCallback(() => {
    const current = audioPlayer.getSnapshot();
    const isFromUserPlaylist =
      !current.track?.isVoice &&
      (current.playlistSourceType === 'playlist' ||
        current.activeItem?.sourceType === 'playlist' ||
        Boolean(current.track?.key?.startsWith('luna-playlist:')) ||
        Boolean(current.loadingKey?.startsWith('luna-playlist:')));
    if (isFromUserPlaylist && onOpenPlaylist) {
      onOpenPlaylist();
      return;
    }
    setIsFullPlayerOpen(true);
  }, [onOpenPlaylist]);

  const playPlaylist = useCallback(
    async (items: MusicPlaylistItem[], startIndex: number, meta?: PlaylistMeta) => {
      await audioPlayer.playFromPlaylist(items, startIndex, meta);
    },
    []
  );

  const togglePlayPause = useCallback(() => audioPlayer.togglePlayPause(), []);
  const nextTrack = useCallback(() => audioPlayer.nextTrack(), []);
  const prevTrack = useCallback(() => audioPlayer.prevTrack(), []);
  const cycleRepeatMode = useCallback(() => {
    audioPlayer.cycleRepeatMode();
  }, []);

  const contextValue = useMemo<MusicPlayerContextValue>(
    () => ({
      snapshot,
      isFullPlayerOpen,
      openFullPlayer,
      closeFullPlayer,
      playPlaylist,
      togglePlayPause,
      nextTrack,
      prevTrack,
      cycleRepeatMode,
    }),
    [
      snapshot,
      isFullPlayerOpen,
      openFullPlayer,
      closeFullPlayer,
      playPlaylist,
      togglePlayPause,
      nextTrack,
      prevTrack,
      cycleRepeatMode,
    ]
  );

  return (
    <MusicPlayerContext.Provider value={contextValue}>
      <AudioMiniPlayer
        myUserId={myUserId}
        onOpenFullPlayer={handleMiniPlayerOpen}
        onNotify={onNotify}
      />
      {children}
      <FullMusicPlayerModal
        open={isFullPlayerOpen}
        snap={snapshot}
        myUserId={myUserId}
        onClose={closeFullPlayer}
        onForwardItem={onForwardTrack}
        onNotify={onNotify}
      />
    </MusicPlayerContext.Provider>
  );
};

export function useMusicPlayer(): MusicPlayerContextValue {
  const ctx = useContext(MusicPlayerContext);
  if (!ctx) {
    throw new Error('useMusicPlayer must be used inside MusicPlayerProvider');
  }
  return ctx;
}
