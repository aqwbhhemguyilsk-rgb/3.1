import React, {useCallback, useEffect, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  AudioLines,
  Check,
  ChevronRight,
  Forward,
  ListPlus,
  Loader2,
  Music,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  audioPlayer,
  formatAudioTime,
  type AudioPlayerSnapshot,
} from '../services/audioPlayer';
import {
  addTrackToProfile,
  fetchAudioTracksFromTelegramChats,
  fetchUserProfileMusic,
  getCachedProfileTracks,
  hasCachedProfileTracks,
  isTrackInProfile,
  moveTrackInProfile,
  profileTrackToPlaylistItem,
  registerVisibleProfileMusic,
  removeTrackFromProfile,
  subscribeProfileMusic,
  type ProfileTrackItem,
} from '../services/profileMusicService';
import {
  addMusicItemToUserPlaylist,
  getProtectedPlaylistCoverUrlSync,
  loadProtectedPlaylistCoverUrl,
  loadUserPlaylist,
  subscribeUserPlaylist,
} from '../services/playlistService';
import {telegramService} from '../services/telegramClient';
import {triggerHaptic} from '../utils/native';
import {MusicEqualizer} from './MusicEqualizer';

function findScrollContainer(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement ?? null;
  while (node) {
    const overflowY = window.getComputedStyle(node).overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      node.scrollHeight >= node.clientHeight
    ) {
      return node;
    }
    node = node.parentElement;
  }
  return (document.scrollingElement as HTMLElement | null) ?? null;
}

const inFlightProfileCoverMap = new Map<string, Promise<string | null>>();

const ProfileTrackCoverThumb: React.FC<{
  track: ProfileTrackItem;
  trackKey: string;
  isCurrent: boolean;
  isPlaying: boolean;
  isLoading: boolean;
  liveCoverUrl?: string | null;
  onClick?: () => void;
  ariaLabel?: string;
  asStatic?: boolean;
}> = React.memo(({
  track,
  trackKey,
  isCurrent,
  isPlaying,
  isLoading,
  liveCoverUrl,
  onClick,
  ariaLabel,
  asStatic = false,
}) => {
  const [coverUrl, setCoverUrl] = useState<string | null>(() => {
    const protectedUrl = getProtectedPlaylistCoverUrlSync(track.id);
    if (protectedUrl) return protectedUrl;
    if (isCurrent && liveCoverUrl) return liveCoverUrl;
    const cached = telegramService.getCachedAudioCoverUrl(track.id);
    return cached ?? null;
  });
  const [failed, setFailed] = useState(false);
  const hostRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setFailed(false);
    const protectedUrl = getProtectedPlaylistCoverUrlSync(track.id);
    if (protectedUrl) {
      setCoverUrl(protectedUrl);
      return;
    }
    if (isCurrent && liveCoverUrl) {
      setCoverUrl(liveCoverUrl);
      return;
    }
    const cached = telegramService.getCachedAudioCoverUrl(track.id);
    if (cached) {
      setCoverUrl(cached);
      return;
    }
    if (cached === null && !track.document) {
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

      void (async () => {
        const restored = await loadProtectedPlaylistCoverUrl(track.id).catch(() => null);
        if (restored) {
          if (!cancelled) setCoverUrl(restored);
          return;
        }
        if (cancelled || !track.document || cached === null) return;

        let task = inFlightProfileCoverMap.get(track.id);
        if (!task) {
          task = telegramService
            .getAudioCoverUrl(track.document, {
              priority: 'normal',
              probeEmbedded: true,
            })
            .catch(() => null)
            .finally(() => {
              inFlightProfileCoverMap.delete(track.id);
            });
          inFlightProfileCoverMap.set(track.id, task);
        }
        const url = await task;
        if (!cancelled && url) {
          setCoverUrl(url);
        }
      })();
    };

    const el = hostRef.current;
    if (el && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            startLoad();
          }
        },
        {rootMargin: '180px 0px'}
      );
      observer.observe(el);
    } else {
      startLoad();
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [track.id, track.document, trackKey, isCurrent, liveCoverUrl]);

  const showImage = Boolean(coverUrl && !failed);
  const activeNoCover = (isCurrent || isLoading) && !showImage;

  const className = `luna-playlist-cover relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden border bg-clip-padding ${
    asStatic ? '' : 'cursor-pointer'
  } ${showImage ? 'rounded-full' : 'rounded-xl'} ${
    isCurrent || isLoading
      ? showImage
        ? 'is-active border-white/75 bg-black/50 text-white shadow-[0_3px_10px_rgba(0,0,0,0.28)]'
        : 'is-active border-white/90 bg-white text-[#090d16] shadow-[0_3px_10px_rgba(0,0,0,0.18)]'
      : showImage
        ? 'border-white/[0.3] bg-black/35 text-white'
        : 'border-white/[0.22] bg-white/[0.14] text-white'
  }`;

  const inner = (
    <>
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
          <Loader2 className="h-4 w-4 animate-spin" />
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
      ) : !showImage ? (
        <Music className="h-4 w-4" />
      ) : (
        <span
          aria-hidden="true"
          className="luna-vinyl-hole-sm pointer-events-none relative z-10 h-[8px] w-[8px] shrink-0"
        />
      )}
    </>
  );

  if (asStatic) {
    return (
      <span
        ref={(el) => {
          hostRef.current = el;
        }}
        className={className}
      >
        {inner}
      </span>
    );
  }

  return (
    <button
      ref={(el) => {
        hostRef.current = el;
      }}
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-busy={isLoading}
      className={className}
    >
      {inner}
    </button>
  );
});

ProfileTrackCoverThumb.displayName = 'ProfileTrackCoverThumb';

interface ProfileMusicSectionProps {
  userId: string;
  ownerName?: string;
  isSelf: boolean;
  onForwardTrack?: (track: ProfileTrackItem) => void;
  onNotify?: (msg: string) => void;
}

export const ProfileMusicSection: React.FC<ProfileMusicSectionProps> = ({
  userId,
  ownerName,
  isSelf,
  onForwardTrack,
  onNotify,
}) => {
  const [tracks, setTracks] = useState<ProfileTrackItem[]>(() =>
    userId ? getCachedProfileTracks(userId) : []
  );
  const [loading, setLoading] = useState(() =>
    userId ? !hasCachedProfileTracks(userId) : false
  );
  const [expanded, setExpanded] = useState(false);
  const [busyTrackId, setBusyTrackId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const [audioSnap, setAudioSnap] = useState<AudioPlayerSnapshot>(() =>
    audioPlayer.getSnapshot()
  );

  // Picker modal for selecting tracks from Saved Messages & Telegram chats
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerTracks, setPickerTracks] = useState<ProfileTrackItem[]>([]);
  const [pickerBusyId, setPickerBusyId] = useState<string | null>(null);

  const myUserId = telegramService.getMyId() || '';
  const accountKey = myUserId || 'default';

  const [playlistIds, setPlaylistIds] = useState<Set<string>>(
    () => new Set(loadUserPlaylist(accountKey).map((t) => t.id))
  );

  // Long-press drag-to-reorder state (mirrors PlaylistModal for smooth 60fps dragging)
  const [draggingTrackId, setDraggingTrackId] = useState<string | null>(null);
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const rowWrapRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const tracksRef = useRef<ProfileTrackItem[]>(tracks);
  tracksRef.current = tracks;
  const reorderingRef = useRef(false);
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
    scroller: HTMLElement;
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
    const prefix = `profile:${userId}:`;
    setAudioSnap(audioPlayer.getSnapshot());
    return audioPlayer.subscribe((next) => {
      setAudioSnap((prev) => {
        const involvesProfile =
          Boolean(prev.track?.key?.startsWith(prefix)) ||
          Boolean(next.track?.key?.startsWith(prefix)) ||
          Boolean(prev.loadingKey?.startsWith(prefix)) ||
          Boolean(next.loadingKey?.startsWith(prefix));
        return involvesProfile ? next : prev;
      });
    });
  }, [userId]);

  useEffect(() => {
    setPlaylistIds(new Set(loadUserPlaylist(accountKey).map((t) => t.id)));
    return subscribeUserPlaylist(accountKey, () => {
      setPlaylistIds(new Set(loadUserPlaylist(accountKey).map((t) => t.id)));
    });
  }, [accountKey]);

  useEffect(() => {
    if (!userId || (tracks.length === 0 && !loading)) return;
    return registerVisibleProfileMusic(userId);
  }, [userId, tracks.length, loading]);

  const loadReqRef = React.useRef(0);

  const loadTracks = useCallback(async () => {
    const reqId = ++loadReqRef.current;
    if (!userId) {
      setTracks([]);
      setLoading(false);
      return;
    }
    if (!hasCachedProfileTracks(userId)) {
      setLoading(true);
    } else {
      setTracks(getCachedProfileTracks(userId));
      setLoading(false);
    }
    try {
      const client = telegramService.getRawClient();
      const list = await fetchUserProfileMusic(client, userId, isSelf);
      if (reqId !== loadReqRef.current) return;
      setTracks(list);
      if (!isSelf && myUserId) {
        const nextSaved: Record<string, boolean> = {};
        for (const t of list) {
          nextSaved[t.id] = isTrackInProfile(myUserId, t.id);
        }
        setSavedIds(nextSaved);
      }
    } catch (e) {
      console.debug('[ProfileMusicSection] loadTracks error:', e);
    } finally {
      if (reqId === loadReqRef.current) {
        setLoading(false);
      }
    }
  }, [userId, isSelf, myUserId]);

  useEffect(() => {
    void loadTracks();
    if (!userId) return;
    // Sync from memory cache only — do NOT call loadTracks() here (that caused an infinite network loop!)
    return subscribeProfileMusic(userId, () => {
      const cached = getCachedProfileTracks(userId);
      setTracks(cached);
    });
  }, [userId, loadTracks]);

  const openChatAudioPicker = async () => {
    triggerHaptic('light');
    setPickerOpen(true);
    setPickerLoading(true);
    try {
      const client = telegramService.getRawClient();
      if (!client) {
        setPickerTracks([]);
        onNotify?.('Нет подключения к Telegram');
        return;
      }
      const found = await fetchAudioTracksFromTelegramChats(client, 40);
      setPickerTracks(found);
    } catch {
      onNotify?.('Не удалось загрузить список аудио из чатов');
      setPickerTracks([]);
    } finally {
      setPickerLoading(false);
    }
  };

  const handleTogglePickTrack = async (track: ProfileTrackItem) => {
    if (pickerBusyId || !myUserId) return;
    const client = telegramService.getRawClient();
    if (!client) {
      onNotify?.('Нет подключения к Telegram');
      return;
    }
    const alreadyInProfile = tracks.some((t) => t.id === track.id);
    setPickerBusyId(track.id);
    triggerHaptic('light');
    try {
      if (alreadyInProfile) {
        const next = await removeTrackFromProfile(client, myUserId, track, tracks);
        setTracks(next);
        onNotify?.('Трек убран из профиля');
      } else {
        const next = await addTrackToProfile(client, myUserId, track);
        setTracks(next);
        onNotify?.('Трек добавлен в профиль');
      }
    } catch (err: unknown) {
      onNotify?.(
        err instanceof Error && err.message
          ? err.message
          : 'Ошибка синхронизации с Telegram'
      );
    } finally {
      setPickerBusyId(null);
    }
  };

  const handlePlayTrack = async (index: number) => {
    if (Date.now() < suppressClickUntilRef.current) return;
    const playlist = tracks.map((t) =>
      profileTrackToPlaylistItem(t, userId, isSelf, ownerName)
    );
    const target = playlist[index];
    if (!target) return;

    triggerHaptic('light');
    if (audioSnap.loading && audioSnap.loadingKey === target.key) {
      return;
    }
    if (audioSnap.track?.key === target.key) {
      audioPlayer.togglePlayPause();
      return;
    }

    const canPlay =
      Boolean(target.profileTrack?.document) ||
      Boolean(target.profileTrack?.message?.rawMessage);
    if (!canPlay) {
      onNotify?.('Аудиофайл временно недоступен для воспроизведения');
      return;
    }

    await audioPlayer.playFromPlaylist(playlist, index, {
      title: isSelf ? 'Мой профиль' : ownerName || 'Профиль',
      sourceType: 'profile',
      ownerUserId: userId,
      isSelfProfile: isSelf,
    });
  };

  const clearRowTransforms = useCallback(() => {
    rowWrapRefs.current.forEach((el) => {
      el.style.transform = '';
      el.style.transition = '';
      el.style.zIndex = '';
    });
  }, []);

  const updateDragTransforms = useCallback(() => {
    const drag = dragStateRef.current;
    if (!drag) return;

    const scrollDelta = drag.scroller.scrollTop - drag.startScrollTop;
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
        el.style.transform =
          shiftY === 0 ? 'translate3d(0, 0, 0)' : `translate3d(0, ${shiftY.toFixed(1)}px, 0)`;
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

      if (!cancelled && isSelf && drag.fromIndex !== drag.targetIndex) {
        const prevTracks = tracksRef.current.slice();
        if (
          drag.fromIndex < 0 ||
          drag.targetIndex < 0 ||
          drag.fromIndex >= prevTracks.length ||
          drag.targetIndex >= prevTracks.length
        ) {
          return;
        }
        const optimistic = prevTracks.slice();
        const [moved] = optimistic.splice(drag.fromIndex, 1);
        optimistic.splice(drag.targetIndex, 0, moved);
        tracksRef.current = optimistic;
        setTracks(optimistic);
        triggerHaptic('light');

        reorderingRef.current = true;
        const client = telegramService.getRawClient();
        void moveTrackInProfile(
          client,
          myUserId || userId,
          prevTracks,
          drag.fromIndex,
          drag.targetIndex
        )
          .then((next) => {
            tracksRef.current = next;
            setTracks(next);
          })
          .catch((err: unknown) => {
            tracksRef.current = prevTracks;
            setTracks(prevTracks);
            onNotify?.(
              err instanceof Error && err.message
                ? err.message
                : 'Не удалось изменить порядок треков'
            );
          })
          .finally(() => {
            reorderingRef.current = false;
          });
      }
    },
    [cancelPendingHold, clearRowTransforms, isSelf, myUserId, onNotify, userId]
  );

  useEffect(() => {
    if (!expanded || !isSelf) {
      finishDragReorder(true);
    }
  }, [expanded, isSelf, finishDragReorder]);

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

  useEffect(() => {
    const startAutoScroll = () => {
      const tick = () => {
        const drag = dragStateRef.current;
        if (!drag) return;
        const scroller = drag.scroller;
        const rect =
          scroller === document.scrollingElement
            ? {top: 0, bottom: window.innerHeight}
            : scroller.getBoundingClientRect();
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
      if (!isSelf || tracksRef.current.length < 2 || dragStateRef.current || reorderingRef.current) {
        return;
      }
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

      const startY = e.clientY;
      const pointerId = e.pointerId;

      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        const pending = pendingHoldRef.current;
        if (!pending || pending.pointerId !== pointerId) return;
        pendingHoldRef.current = null;

        const container = listContainerRef.current;
        const scroller = findScrollContainer(container);
        const currentTracks = tracksRef.current;
        if (!scroller || currentTracks.length < 2) return;

        const idsSnapshot = currentTracks.map((t) => t.id);
        const scrollerTop =
          scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
        const startScrollTop = scroller.scrollTop;
        const initialMids: number[] = [];

        for (let i = 0; i < idsSnapshot.length; i++) {
          const el = rowWrapRefs.current.get(idsSnapshot[i]);
          if (!el) return;
          const r = el.getBoundingClientRect();
          initialMids.push(r.top + r.height * 0.5 - scrollerTop + startScrollTop);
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
          scroller,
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

        suppressClickUntilRef.current = Date.now() + 600;
        triggerHaptic('medium');
        setDraggingTrackId(trackId);
        updateDragTransforms();
      }, 650);
    },
    [cancelPendingHold, isSelf, updateDragTransforms]
  );

  const handleAddToPlaylist = (track: ProfileTrackItem) => {
    triggerHaptic('light');
    const item = profileTrackToPlaylistItem(track, userId, isSelf, ownerName);
    const res = addMusicItemToUserPlaylist(accountKey, item);
    if (res.added) {
      setPlaylistIds((prev) => {
        const next = new Set(prev);
        next.add(res.trackId || track.id);
        return next;
      });
      onNotify?.('Трек добавлен в плейлист');
    } else if (res.limitReached) {
      onNotify?.('В плейлисте максимум 70 треков');
    } else if (res.trackId) {
      setPlaylistIds((prev) => {
        const next = new Set(prev);
        next.add(res.trackId);
        return next;
      });
      onNotify?.('Трек уже в плейлисте');
    } else {
      onNotify?.('Не удалось добавить трек в плейлист');
    }
  };

  const handleRemove = async (track: ProfileTrackItem) => {
    if (!isSelf || busyTrackId) return;
    triggerHaptic('light');
    setBusyTrackId(track.id);
    try {
      const client = telegramService.getRawClient();
      const next = await removeTrackFromProfile(client, myUserId || userId, track, tracks);
      setTracks(next);
      onNotify?.('Трек удалён из профиля');
    } catch (err: unknown) {
      onNotify?.(
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось удалить трек из профиля'
      );
    } finally {
      setBusyTrackId(null);
    }
  };

  const handleSaveToMyProfile = async (track: ProfileTrackItem) => {
    if (isSelf || !myUserId || busyTrackId) return;
    triggerHaptic('light');
    setBusyTrackId(track.id);
    try {
      const client = telegramService.getRawClient();
      await addTrackToProfile(client, myUserId, track);
      setSavedIds((prev) => ({...prev, [track.id]: true}));
      onNotify?.('Трек добавлен в ваш профиль');
    } catch (err: unknown) {
      onNotify?.(
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось добавить трек в профиль'
      );
    } finally {
      setBusyTrackId(null);
    }
  };

  // For another user's profile, hide completely when no tracks exist
  if (!isSelf && !loading && tracks.length === 0) {
    return null;
  }

  // Determine the active/loading/featured track for the compact capsule under the name
  const loadingProfileIndex = audioSnap.loadingKey
    ? tracks.findIndex((t) => audioSnap.loadingKey === `profile:${userId}:${t.id}`)
    : -1;
  const currentPlayingIndex = tracks.findIndex(
    (t) => audioSnap.track?.key === `profile:${userId}:${t.id}`
  );
  const featuredIndex =
    loadingProfileIndex >= 0
      ? loadingProfileIndex
      : currentPlayingIndex >= 0
        ? currentPlayingIndex
        : 0;
  const featuredTrack = tracks[featuredIndex];
  const featuredKey = featuredTrack ? `profile:${userId}:${featuredTrack.id}` : '';
  const isFeaturedCurrent = Boolean(featuredTrack && audioSnap.track?.key === featuredKey);
  const isFeaturedLoading = Boolean(
    featuredTrack &&
      audioSnap.loading &&
      (audioSnap.loadingKey === featuredKey ||
        (!audioSnap.loadingKey && isFeaturedCurrent))
  );
  const isFeaturedPlaying = isFeaturedCurrent && audioSnap.playing;

  const pickerModal =
    pickerOpen &&
    ReactDOM.createPortal(
      <div
        className="luna-playlist-backdrop luna-playlist-backdrop-enter fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4 backdrop-blur-2xl"
        onClick={() => setPickerOpen(false)}
      >
        <div
          className="luna-playlist-modal luna-playlist-modal-enter isolate relative flex max-h-[82dvh] w-full max-w-[460px] flex-col overflow-hidden rounded-t-[32px] sm:rounded-[32px] border border-white/[0.26] bg-gradient-to-b from-white/[0.2] via-slate-200/[0.12] to-[#0f172a]/52 shadow-[inset_0_1px_1px_rgba(255,255,255,0.46),inset_0_-1px_1px_rgba(255,255,255,0.12),0_26px_74px_rgba(0,0,0,0.48)] backdrop-blur-2xl safe-pb"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="luna-playlist-header relative z-10 flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.16] px-4 pb-3 pt-3.5 sm:pt-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="luna-playlist-icon-badge flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-white/[0.28] bg-white/[0.16] text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.38)]">
                <Music className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h4 className="truncate text-[14.5px] font-semibold leading-tight text-white">
                  Выбрать музыку из Telegram
                </h4>
                <p className="luna-playlist-subtitle mt-0.5 truncate text-[11.5px] text-white/65">
                  Чаты и Избранное
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPickerOpen(false)}
              aria-label="Закрыть"
              className="luna-playlist-circle-btn tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/[0.26] bg-white/[0.14] text-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.34)] transition-colors hover:bg-white/[0.24] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 tg-scroll">
            {pickerLoading ? (
              <div className="flex flex-col items-center justify-center gap-2 py-10 text-xs text-white/65">
                <Loader2 className="h-5 w-5 animate-spin text-white/85" />
                <span>Поиск музыки в Избранном и чатах…</span>
              </div>
            ) : pickerTracks.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-3xl border border-white/[0.24] bg-white/[0.14] text-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.32)]">
                  <Music className="h-6 w-6" />
                </div>
                <p className="text-[13.5px] font-semibold text-white">
                  Аудиозаписи не найдены
                </p>
                <p className="luna-playlist-subtitle mt-1.5 max-w-[270px] text-[11.5px] leading-relaxed text-white/65">
                  Отправьте или перешлите любой трек в «Избранное», затем выберите его здесь или нажмите «Добавить в профиль» в меню трека
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {pickerTracks.map((item) => {
                  const inProfile = tracks.some((t) => t.id === item.id);
                  const busy = pickerBusyId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={busy}
                      onClick={() => void handleTogglePickTrack(item)}
                      className={`luna-playlist-row flex w-full items-center gap-2.5 overflow-hidden rounded-2xl border bg-clip-padding px-3 py-2 text-left transition-colors active:scale-[0.99] disabled:opacity-60 cursor-pointer ${
                        inProfile
                          ? 'border-emerald-300/35 bg-emerald-400/[0.14]'
                          : 'border-white/[0.18] bg-white/[0.1] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:bg-white/[0.16]'
                      }`}
                    >
                      <ProfileTrackCoverThumb
                        track={item}
                        trackKey={`picker:${item.id}`}
                        isCurrent={false}
                        isPlaying={false}
                        isLoading={false}
                        asStatic
                      />
                      <div className="min-w-0 flex-1">
                        <div className="luna-playlist-track-title truncate text-[13px] font-semibold text-white">
                          {item.title}
                        </div>
                        <div className="luna-playlist-subtitle mt-0.5 flex items-center gap-1.5 text-[11px] text-white/65">
                          <span className="truncate">{item.performer}</span>
                          {item.duration > 0 && (
                            <span className="shrink-0 font-mono-num">
                              · {formatAudioTime(item.duration)}
                            </span>
                          )}
                        </div>
                      </div>
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-colors ${
                          inProfile
                            ? 'border-emerald-300/60 bg-emerald-400/25 text-emerald-200'
                            : 'border-white/[0.26] bg-white/[0.14] text-white'
                        }`}
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : inProfile ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Plus className="h-3.5 w-3.5" />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>,
      document.body
    );

  // Loading state (compact capsule)
  if (loading) {
    return (
      <div className="mt-2.5 flex w-full justify-center">
        <div className="luna-tg-music-pill inline-flex h-[30px] max-w-full items-center gap-2 rounded-full px-3">
          <Loader2 className="h-3.5 w-3.5 animate-spin opacity-75" />
          <span className="luna-tg-label text-[12.5px]">Загрузка…</span>
        </div>
      </div>
    );
  }

  // Empty self profile: compact Telegram-style pill
  if (isSelf && tracks.length === 0) {
    return (
      <>
        <div className="mt-2.5 flex w-full justify-center">
          <button
            type="button"
            onClick={() => void openChatAudioPicker()}
            className="luna-tg-music-pill tap-bounce inline-flex h-[30px] max-w-full items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={2.3} />
            <span className="truncate">Добавить музыку</span>
          </button>
        </div>
        {pickerModal}
      </>
    );
  }

  if (!featuredTrack) return null;

  const hasArtist =
    Boolean(featuredTrack.performer) &&
    featuredTrack.performer !== 'Неизвестный исполнитель';
  const artistLabel = hasArtist ? featuredTrack.performer : 'Неизвестен';

  return (
    <div className="mt-2.5 w-full">
      {/* Telegram-style compact centered music pill under online status */}
      <div className="flex w-full justify-center px-3">
        <div
          className={`luna-tg-music-pill inline-flex h-[30px] max-w-[92%] items-center rounded-full px-3 transition-colors ${
            isFeaturedCurrent || isFeaturedLoading ? 'is-active' : ''
          }`}
        >
          <button
            type="button"
            onClick={() => void handlePlayTrack(featuredIndex)}
            aria-label={
              isFeaturedLoading
                ? 'Загрузка…'
                : isFeaturedPlaying
                  ? 'Пауза'
                  : 'Воспроизвести'
            }
            aria-busy={isFeaturedLoading}
            className="flex min-w-0 items-center gap-1.5 text-center transition-opacity active:opacity-75 cursor-pointer"
          >
            {isFeaturedLoading ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin opacity-90" />
            ) : isFeaturedPlaying ? (
              <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                <MusicEqualizer playing bars={4} size="sm" className="music-eq-white" />
              </span>
            ) : (
              <AudioLines className="h-3.5 w-3.5 shrink-0 opacity-90" strokeWidth={2.2} />
            )}
            <span className="max-w-[235px] sm:max-w-[270px] truncate text-[12.5px] leading-none tracking-[-0.01em]">
              <span className="luna-tg-value font-semibold">{featuredTrack.title}</span>
              <span className="luna-tg-label font-normal"> - {artistLabel}</span>
            </span>
          </button>

          {(tracks.length > 1 || isSelf) && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setExpanded((v) => !v);
              }}
              aria-label={expanded ? 'Скрыть список треков' : 'Показать все треки'}
              className="luna-tg-label ml-1 -mr-1 flex h-5 shrink-0 items-center gap-0.5 rounded-full px-1 transition-colors hover:bg-white/[0.1] hover:text-white cursor-pointer"
            >
              {tracks.length > 1 && (
                <span className="font-mono-num text-[10px] leading-none opacity-80">
                  {tracks.length}
                </span>
              )}
              <ChevronRight
                className={`h-3 w-3 shrink-0 transition-transform duration-200 ${
                  expanded ? 'rotate-90' : ''
                }`}
              />
            </button>
          )}
        </div>
      </div>

      {/* Expandable full list of synced profile tracks */}
      {expanded && (
        <div
          ref={listContainerRef}
          className="luna-profile-music-list mt-2.5 rounded-[24px] border border-white/[0.16] bg-[#0a0c12]/[0.68] p-2.5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.18),0_16px_42px_rgba(0,0,0,0.5)] backdrop-blur-2xl text-left"
        >
          <div className="space-y-2">
            {tracks.map((track, idx) => {
              const trackKey = `profile:${userId}:${track.id}`;
              const isCurrent = audioSnap.track?.key === trackKey;
              const isItemLoading =
                audioSnap.loading &&
                (audioSnap.loadingKey === trackKey ||
                  (!audioSnap.loadingKey && isCurrent));
              const isPlaying = isCurrent && audioSnap.playing;
              const isBusy = busyTrackId === track.id;
              const isSavedInMine = Boolean(savedIds[track.id]);
              const isInPlaylist = playlistIds.has(track.id);
              const canForward =
                Boolean(onForwardTrack) &&
                Boolean(track.msgId && track.sourceChatId);
              const isGrabbed = isSelf && draggingTrackId === track.id;
              const isJiggling = isSelf && draggingTrackId !== null && !isGrabbed;
              const jiggleClass = isJiggling
                ? idx % 2 === 0
                  ? 'luna-playlist-row-jiggle-a'
                  : 'luna-playlist-row-jiggle-b'
                : '';

              return (
                <div
                  key={track.id}
                  ref={(el) => {
                    if (el) {
                      rowWrapRefs.current.set(track.id, el);
                    } else {
                      rowWrapRefs.current.delete(track.id);
                    }
                  }}
                  onPointerDown={
                    isSelf ? (e) => handleTrackPointerDown(e, track.id, idx) : undefined
                  }
                  onContextMenu={isSelf ? (e) => e.preventDefault() : undefined}
                  className={`luna-playlist-track-item relative select-none ${
                    isGrabbed ? 'z-40 cursor-grabbing' : ''
                  }`}
                >
                <div
                  style={
                    isJiggling
                      ? {animationDelay: `-${(idx % 5) * 42}ms`}
                      : undefined
                  }
                  className={`luna-playlist-row luna-profile-music-row relative flex items-center gap-2.5 overflow-hidden rounded-2xl border bg-clip-padding px-3 py-2.5 transition-colors ${
                    isCurrent || isItemLoading
                      ? 'is-active border-white/55 bg-white/[0.24] shadow-[0_6px_18px_rgba(0,0,0,0.18),inset_0_1px_1px_rgba(255,255,255,0.44)]'
                      : 'border-white/[0.18] bg-white/[0.1] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:bg-white/[0.16]'
                  } ${isGrabbed ? 'luna-playlist-row-grabbed' : jiggleClass}`}
                >
                  <div className={draggingTrackId ? 'pointer-events-none shrink-0' : 'shrink-0'}>
                    <ProfileTrackCoverThumb
                      track={track}
                      trackKey={trackKey}
                      isCurrent={isCurrent}
                      isPlaying={isPlaying}
                      isLoading={isItemLoading}
                      liveCoverUrl={
                        audioSnap.track?.key === trackKey ? audioSnap.track.coverUrl : null
                      }
                      onClick={() => void handlePlayTrack(idx)}
                      ariaLabel={
                        isItemLoading
                          ? 'Загрузка…'
                          : isPlaying
                            ? 'Пауза'
                            : `Воспроизвести ${track.title}`
                      }
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => void handlePlayTrack(idx)}
                    className={`min-w-0 flex-1 text-left cursor-pointer ${
                      draggingTrackId ? 'pointer-events-none' : ''
                    }`}
                  >
                    <div className="luna-playlist-track-title truncate text-[13.5px] font-semibold leading-tight text-white">
                      {track.title}
                    </div>
                    <div className="luna-playlist-subtitle mt-0.5 flex items-center gap-1.5 text-[11.5px] text-white/65">
                      <span className="truncate">{track.performer}</span>
                      {track.duration > 0 && (
                        <span className="shrink-0 font-mono-num">
                          · {formatAudioTime(isCurrent ? audioSnap.currentTime : track.duration)}
                        </span>
                      )}
                    </div>
                  </button>

                  {isSelf ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        data-no-drag="true"
                        onClick={() => handleAddToPlaylist(track)}
                        title={isInPlaylist ? 'Уже в плейлисте' : 'Добавить в плейлист'}
                        aria-label={isInPlaylist ? 'Уже в плейлисте' : 'Добавить в плейлист'}
                        className={`luna-playlist-action-btn tap-bounce flex h-8 w-8 items-center justify-center rounded-full border transition-colors cursor-pointer ${
                          isInPlaylist
                            ? 'border-white/90 bg-gradient-to-b from-white/95 to-neutral-200/90 text-black shadow-[inset_0_1px_0_rgba(255,255,255,1)] hover:from-white hover:to-neutral-100'
                            : 'border-white/[0.24] bg-white/[0.14] text-white/90 hover:bg-white/[0.24] hover:text-white'
                        }`}
                      >
                        {isInPlaylist ? (
                          <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                        ) : (
                          <ListPlus className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        data-no-drag="true"
                        disabled={isBusy}
                        onClick={() => void handleRemove(track)}
                        title="Убрать из профиля"
                        aria-label="Убрать из профиля"
                        className="luna-playlist-delete-btn tap-bounce flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.18] bg-white/[0.1] text-rose-200 transition-colors hover:border-rose-300/50 hover:bg-rose-500/28 hover:text-white disabled:opacity-40 cursor-pointer"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  ) : (
                    <div className="flex shrink-0 items-center gap-1">
                      {canForward && (
                        <button
                          type="button"
                          onClick={() => onForwardTrack?.(track)}
                          title="Переслать"
                          aria-label="Переслать трек"
                          className="luna-playlist-action-btn tap-bounce flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.26] bg-white/[0.14] text-white transition-colors hover:bg-white/[0.26] hover:text-white cursor-pointer"
                        >
                          <Forward className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {myUserId && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveToMyProfile(track)}
                          title={isSavedInMine ? 'Уже в вашем профиле' : 'Добавить в свой профиль'}
                          aria-label={isSavedInMine ? 'Уже в вашем профиле' : 'Добавить в свой профиль'}
                          className={`luna-playlist-action-btn tap-bounce flex h-8 w-8 items-center justify-center rounded-full border transition-colors disabled:opacity-50 cursor-pointer ${
                            isSavedInMine
                              ? 'border-emerald-300/60 bg-emerald-400/25 text-emerald-200'
                              : 'border-white/[0.26] bg-white/[0.14] text-white hover:bg-white/[0.26]'
                          }`}
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : isSavedInMine ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Plus className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </div>
                </div>
              );
            })}
          </div>

          {isSelf && (
            <button
              type="button"
              onClick={() => void openChatAudioPicker()}
              className="luna-playlist-add-btn luna-profile-music-add-btn tap-bounce mt-2.5 flex h-10 w-full items-center justify-center gap-2 rounded-full border border-white/[0.16] bg-[#0a0c12]/[0.65] px-3 text-[13px] font-medium text-white shadow-[0_6px_18px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.18)] backdrop-blur-xl transition-colors hover:border-white/[0.26] hover:bg-[#121620]/[0.72] cursor-pointer"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full border border-white/[0.18] bg-white/[0.12] text-white">
                <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
              </span>
              <span>Выбрать из чатов / Избранного</span>
            </button>
          )}
        </div>
      )}

      {pickerModal}
    </div>
  );
};
