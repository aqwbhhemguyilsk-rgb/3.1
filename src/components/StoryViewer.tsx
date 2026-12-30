import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {
  BadgeCheck,
  Eye,
  Heart,
  Link2,
  Loader2,
  MoreVertical,
  Pause,
  Send,
  Share2,
  User as UserIcon,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {Capacitor} from '@capacitor/core';
import {Share} from '@capacitor/share';
import {telegramService} from '../services/telegramClient';
import {audioPlayer} from '../services/audioPlayer';
import {
  DEFAULT_TG_REACTIONS,
  getAvailableReactionsList,
  isSameReactionEmoji,
  loadAvailableReactions,
  subscribeAvailableReactions,
} from '../services/reactionsService';
import {
  activateStoriesStealthMode,
  copyTextUniversal,
  downloadStoryMediaUrl,
  downloadStoryThumbUrl,
  exportStoryShareLinkDetailed,
  formatStoryRelativeTime,
  getCachedStoryMedia,
  getCachedStoryThumb,
  markStoryRead,
  prefetchStoryMedia,
  sendStoryReaction,
  sendStoryReply,
  type CachedStoryMedia,
  type StoryPeerGroup,
} from '../services/storiesService';
import {hapticSelection, pushBackHandler, triggerHaptic} from '../utils/native';
import {Avatar} from './Avatar';
import {CloseFriendsModal, StoryViewsModal} from './MessageExtrasModals';
import {PurpleGhostIcon} from './PurpleGhostIcon';
import {ReactionSticker} from './ReactionSticker';

export interface ActiveStoryRef {
  peerIndex: number;
  storyIndex: number;
}

interface StoryViewerProps {
  peers: StoryPeerGroup[];
  active: ActiveStoryRef | null;
  onChangeActive: (next: ActiveStoryRef | null) => void;
  onClose: () => void;
  onMarkRead: (peerId: string, maxId: number) => void;
  onReactionSent?: (peerId: string, storyId: number, emoticon: string) => void;
  onOpenProfile?: (id: string, title?: string) => void;
  onForwardStory?: (peer: StoryPeerGroup, storyId: number, thumbUrl?: string) => void;
  externalPaused?: boolean;
  onNotify?: (msg: string) => void;
  hideStoriesRead?: boolean;
}

const PHOTO_DURATION_MS = 6000;
const ALLOWED_STORY_REACTIONS = [
  '😢',
  '💔',
  '❤️',
  '👍',
  '💋',
  '👎',
];

export const StoryViewer: React.FC<StoryViewerProps> = ({
  peers,
  active,
  onChangeActive,
  onClose,
  onMarkRead,
  onReactionSent,
  onOpenProfile,
  onForwardStory,
  externalPaused = false,
  onNotify,
  hideStoriesRead = false,
}) => {
  const [mediaEntry, setMediaEntry] = useState<CachedStoryMedia | null>(null);
  const [previewThumbUrl, setPreviewThumbUrl] = useState<string | null>(null);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [photoReady, setPhotoReady] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [progress, setProgress] = useState(0); // 0..1
  const [holdPaused, setHoldPaused] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reactionPickerOpen, setReactionPickerOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyFocused, setReplyFocused] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [copyingLink, setCopyingLink] = useState(false);
  const [muted, setMuted] = useState(false);
  const [viewsModalOpen, setViewsModalOpen] = useState(false);
  const [closeFriendsOpen, setCloseFriendsOpen] = useState(false);
  const [stealthBusy, setStealthBusy] = useState(false);
  const [stealthActive, setStealthActive] = useState(false);
  const [availableEmojis, setAvailableEmojis] = useState<string[]>(() => {
    const loaded = getAvailableReactionsList().map((r) => r.reaction);
    return loaded.length > 0 ? loaded : DEFAULT_TG_REACTIONS.slice(0, 18);
  });
  const [reactionBurst, setReactionBurst] = useState<{key: number; emoticon: string} | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const replyInputRef = useRef<HTMLInputElement | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const isHoldingRef = useRef(false);
  const pointerDownAtRef = useRef<number>(0);
  const pointerDownXRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number | null>(null);
  const progressRef = useRef<number>(0);
  const markedReadKeysRef = useRef<Set<string>>(new Set());
  const durationMsRef = useRef<number>(PHOTO_DURATION_MS);
  const burstTimerRef = useRef<number | null>(null);
  const endedHandledKeyRef = useRef<string | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const excludedDocIdsRef = useRef<Set<string>>(new Set());
  const switchingFallbackRef = useRef(false);
  const videoWatchdogRef = useRef<number | null>(null);
  const lastHandledReloadRef = useRef(0);

  const currentPeer = useMemo(
    () => (active ? peers[active.peerIndex] ?? null : null),
    [active, peers]
  );
  const currentStory = useMemo(
    () =>
      active && currentPeer ? currentPeer.stories[active.storyIndex] ?? null : null,
    [active, currentPeer]
  );

  const isOwnStory = useMemo(() => {
    if (!currentPeer) return false;
    const myId = telegramService.getMyId();
    return Boolean(
      currentPeer.peerId === 'me' ||
        (myId && String(currentPeer.peerId) === String(myId)) ||
        (currentPeer.isUser &&
          currentPeer.rawEntity &&
          'self' in currentPeer.rawEntity &&
          Boolean(currentPeer.rawEntity.self))
    );
  }, [currentPeer]);

  // Sync available base reactions from Telegram server (no Premium)
  useEffect(() => {
    if (!active) return;
    const client = telegramService.getRawClient();
    const list = getAvailableReactionsList();
    if (list.length > 0) {
      setAvailableEmojis(list.map((r) => r.reaction));
    } else if (client) {
      void loadAvailableReactions(client).then((loaded) => {
        if (loaded.length > 0) {
          setAvailableEmojis(loaded.map((r) => r.reaction));
        }
      });
    }
    return subscribeAvailableReactions((updated) => {
      if (updated.length > 0) {
        setAvailableEmojis(updated.map((r) => r.reaction));
      }
    });
  }, [active]);

  const isPaused =
    externalPaused ||
    holdPaused ||
    menuOpen ||
    viewsModalOpen ||
    closeFriendsOpen ||
    reactionPickerOpen ||
    replyFocused ||
    replyText.length > 0 ||
    sendingReply ||
    copyingLink ||
    mediaLoading ||
    !mediaEntry;

  const pickerEmojis = useMemo(() => {
    const out: string[] = [];
    for (const target of ALLOWED_STORY_REACTIONS) {
      const match = availableEmojis.find((em) => isSameReactionEmoji(em, target));
      out.push(match ?? target);
    }
    return out;
  }, [availableEmojis]);

  const goNext = useCallback(() => {
    if (!active || !currentPeer) return;
    if (active.storyIndex + 1 < currentPeer.stories.length) {
      onChangeActive({peerIndex: active.peerIndex, storyIndex: active.storyIndex + 1});
      return;
    }
    if (active.peerIndex + 1 < peers.length) {
      const nextPeer = peers[active.peerIndex + 1];
      const firstUnread = nextPeer.stories.findIndex((s) => s.id > nextPeer.maxReadId);
      onChangeActive({
        peerIndex: active.peerIndex + 1,
        storyIndex: firstUnread >= 0 ? firstUnread : 0,
      });
      return;
    }
    onClose();
  }, [active, currentPeer, onChangeActive, onClose, peers]);

  const goPrev = useCallback(() => {
    if (!active || !currentPeer) return;
    if (active.storyIndex > 0) {
      onChangeActive({peerIndex: active.peerIndex, storyIndex: active.storyIndex - 1});
      return;
    }
    if (active.peerIndex > 0) {
      const prevPeer = peers[active.peerIndex - 1];
      onChangeActive({
        peerIndex: active.peerIndex - 1,
        storyIndex: Math.max(0, prevPeer.stories.length - 1),
      });
      return;
    }
    // Restart first story
    progressRef.current = 0;
    setProgress(0);
    if (videoRef.current) {
      try {
        videoRef.current.currentTime = 0;
      } catch {
        // ignore
      }
    }
  }, [active, currentPeer, onChangeActive, peers]);

  // Reset UI overlays when story changes
  useEffect(() => {
    setMenuOpen(false);
    setReactionPickerOpen(false);
    setHoldPaused(false);
    setVideoReady(false);
    setPhotoReady(false);
    setReplyText('');
    setReplyFocused(false);
    progressRef.current = 0;
    setProgress(0);
    lastFrameRef.current = null;
    endedHandledKeyRef.current = null;
    excludedDocIdsRef.current.clear();
    switchingFallbackRef.current = false;
    if (videoWatchdogRef.current !== null) {
      window.clearTimeout(videoWatchdogRef.current);
      videoWatchdogRef.current = null;
    }
  }, [currentPeer?.peerId, currentStory?.id]);

  // Clear timers on unmount & safety reset on tab/app backgrounding
  useEffect(() => {
    const resetHold = () => {
      if (holdTimerRef.current !== null) {
        window.clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      isHoldingRef.current = false;
      activePointerIdRef.current = null;
      setHoldPaused(false);
    };
    window.addEventListener('blur', resetHold);
    document.addEventListener('visibilitychange', resetHold);
    return () => {
      window.removeEventListener('blur', resetHold);
      document.removeEventListener('visibilitychange', resetHold);
      if (burstTimerRef.current !== null) window.clearTimeout(burstTimerRef.current);
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
      if (videoWatchdogRef.current !== null) window.clearTimeout(videoWatchdogRef.current);
    };
  }, []);

  // Android back button handler
  useEffect(() => {
    if (!active) return;
    return pushBackHandler(() => {
      if (menuOpen) {
        setMenuOpen(false);
        return true;
      }
      if (reactionPickerOpen) {
        setReactionPickerOpen(false);
        return true;
      }
      if (replyFocused) {
        replyInputRef.current?.blur();
        return true;
      }
      onClose();
      return true;
    });
  }, [active, menuOpen, onClose, reactionPickerOpen, replyFocused]);

  // Keyboard shortcuts for web desktop
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (replyFocused) return;
      if (e.key === 'Escape') {
        if (menuOpen) setMenuOpen(false);
        else if (reactionPickerOpen) setReactionPickerOpen(false);
        else onClose();
      } else if (e.key === 'ArrowRight') {
        goNext();
      } else if (e.key === 'ArrowLeft') {
        goPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, goNext, goPrev, menuOpen, onClose, reactionPickerOpen, replyFocused]);

  // Download active story media, prefetch next, and mark read on display
  useEffect(() => {
    if (!active || !currentPeer || !currentStory) return;
    let cancelled = false;
    const client = telegramService.getRawClient();

    const cached = getCachedStoryMedia(currentPeer.peerId, currentStory.id);
    const cachedThumb = getCachedStoryThumb(currentPeer.peerId, currentStory.id);
    setMediaEntry(cached);
    setPreviewThumbUrl(cachedThumb);
    setMediaError(null);
    setVideoReady(false);
    setPhotoReady(false);
    setMediaLoading(!cached);
    durationMsRef.current =
      currentStory.mediaKind === 'video'
        ? Math.max(2000, (currentStory.durationSec ?? 15) * 1000)
        : PHOTO_DURATION_MS;

    // Fetch poster/preview thumb in parallel if not cached yet (avoids black screen while video loads/decodes)
    if (client && !cachedThumb) {
      void downloadStoryThumbUrl(client, currentPeer, currentStory).then((thumbUrl) => {
        if (!cancelled && thumbUrl) {
          setPreviewThumbUrl((prev) => prev || thumbUrl);
        }
      });
    }

    // Mark read right away on display if unread (strictly skipped in Ghost Mode)
    const readKey = `${currentPeer.peerId}:${currentStory.id}`;
    if (
      !hideStoriesRead &&
      currentStory.id > currentPeer.maxReadId &&
      !markedReadKeysRef.current.has(readKey)
    ) {
      markedReadKeysRef.current.add(readKey);
      onMarkRead(currentPeer.peerId, currentStory.id);
      if (client) {
        void markStoryRead(client, currentPeer, currentStory.id);
      }
    }

    if (!client) {
      setMediaLoading(false);
      setMediaError('Нет подключения к Telegram');
      return;
    }

    const triggerPrefetchNext = () => {
      if (active.storyIndex + 1 < currentPeer.stories.length) {
        prefetchStoryMedia(client, currentPeer, currentPeer.stories[active.storyIndex + 1]);
      } else if (active.peerIndex + 1 < peers.length) {
        const nextPeer = peers[active.peerIndex + 1];
        const firstUnread = nextPeer.stories.findIndex((s) => s.id > nextPeer.maxReadId);
        const nextStory = nextPeer.stories[firstUnread >= 0 ? firstUnread : 0];
        if (nextStory) prefetchStoryMedia(client, nextPeer, nextStory);
      }
    };

    const isRetry = reloadNonce !== lastHandledReloadRef.current;
    if (isRetry) {
      lastHandledReloadRef.current = reloadNonce;
    }

    if (cached && !isRetry) {
      triggerPrefetchNext();
      return () => {
        cancelled = true;
      };
    }

    void downloadStoryMediaUrl(client, currentPeer, currentStory, 'high', {
      bypassCache: isRetry,
    })
      .then((entry) => {
        if (cancelled) return;
        if (!entry) {
          setMediaError('Не удалось загрузить историю');
        } else {
          setMediaEntry(entry);
          triggerPrefetchNext();
        }
      })
      .catch(() => {
        if (!cancelled) setMediaError('Ошибка загрузки медиа');
      })
      .finally(() => {
        if (!cancelled) setMediaLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [active?.peerIndex, active?.storyIndex, currentPeer?.peerId, currentStory?.id, reloadNonce]);

  const handleVideoDecodeFailure = useCallback(() => {
    if (!currentPeer || !currentStory || switchingFallbackRef.current) return;
    const client = telegramService.getRawClient();
    const failedEntry = mediaEntry;

    if (failedEntry?.isVideo && failedEntry.docId && failedEntry.hasAltVideo && client) {
      switchingFallbackRef.current = true;
      excludedDocIdsRef.current.add(failedEntry.docId);
      setVideoReady(false);
      setMediaLoading(true);
      setMediaError(null);
      const excluded = Array.from(excludedDocIdsRef.current);
      const storyIdSnapshot = currentStory.id;
      const peerIdSnapshot = currentPeer.peerId;
      void downloadStoryMediaUrl(client, currentPeer, currentStory, 'high', {
        excludeDocIds: excluded,
        bypassCache: true,
      })
        .then((altEntry) => {
          if (currentStory.id !== storyIdSnapshot || currentPeer.peerId !== peerIdSnapshot) return;
          if (altEntry) {
            setMediaEntry(altEntry);
          } else {
            setMediaEntry(null);
            setMediaError('Не удалось воспроизвести видео');
          }
        })
        .catch(() => {
          if (currentStory.id !== storyIdSnapshot || currentPeer.peerId !== peerIdSnapshot) return;
          setMediaEntry(null);
          setMediaError('Не удалось воспроизвести видео');
        })
        .finally(() => {
          switchingFallbackRef.current = false;
          if (currentStory.id === storyIdSnapshot && currentPeer.peerId === peerIdSnapshot) {
            setMediaLoading(false);
          }
        });
      return;
    }

    setMediaEntry(null);
    setMediaError('Формат видео не поддерживается на этом устройстве');
  }, [currentPeer, currentStory, mediaEntry]);

  // Watchdog: if a loaded video blob still has videoWidth === 0 (unsupported codec / silent black screen), fall back
  useEffect(() => {
    if (videoWatchdogRef.current !== null) {
      window.clearTimeout(videoWatchdogRef.current);
      videoWatchdogRef.current = null;
    }
    if (!active || !mediaEntry?.isVideo || videoReady || mediaLoading || mediaError) {
      return;
    }
    videoWatchdogRef.current = window.setTimeout(() => {
      videoWatchdogRef.current = null;
      const vid = videoRef.current;
      if (vid && vid.videoWidth > 0 && vid.videoHeight > 0) {
        setVideoReady(true);
        return;
      }
      handleVideoDecodeFailure();
    }, 3500);
    return () => {
      if (videoWatchdogRef.current !== null) {
        window.clearTimeout(videoWatchdogRef.current);
        videoWatchdogRef.current = null;
      }
    };
  }, [active, handleVideoDecodeFailure, mediaEntry, mediaError, mediaLoading, videoReady]);

  // Sync HTMLVideoElement play/pause
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !mediaEntry?.isVideo) return;
    vid.muted = muted;
    if (isPaused) {
      vid.pause();
    } else {
      const p = vid.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          // Fallback to muted autoplay if WebView blocks sound
          vid.muted = true;
          setMuted(true);
          void vid.play().catch(() => {});
        });
      }
    }
  }, [isPaused, mediaEntry, muted]);

  // Progress animation loop (photo timer & video sync)
  useEffect(() => {
    if (!active || !currentStory) return;

    const tick = (now: number) => {
      if (!isPaused) {
        if (mediaEntry?.isVideo && videoRef.current) {
          const vid = videoRef.current;
          if (!videoReady && vid.videoWidth > 0 && vid.videoHeight > 0) {
            setVideoReady(true);
          }
          const dur =
            Number.isFinite(vid.duration) && vid.duration > 0
              ? vid.duration
              : durationMsRef.current / 1000;
          const ratio = Math.min(1, Math.max(0, vid.currentTime / Math.max(0.1, dur)));
          progressRef.current = ratio;
          setProgress(ratio);
          if (vid.ended) {
            const key = `${currentPeer?.peerId ?? ''}:${currentStory.id}`;
            if (endedHandledKeyRef.current !== key) {
              endedHandledKeyRef.current = key;
              goNext();
            }
            return;
          }
        } else {
          if (lastFrameRef.current === null) {
            lastFrameRef.current = now;
          }
          const delta = Math.max(0, now - lastFrameRef.current);
          lastFrameRef.current = now;
          const nextRatio = Math.min(
            1,
            progressRef.current + delta / Math.max(1000, durationMsRef.current)
          );
          progressRef.current = nextRatio;
          setProgress(nextRatio);
          if (nextRatio >= 1) {
            goNext();
            return;
          }
        }
      } else {
        lastFrameRef.current = now;
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    lastFrameRef.current = null;
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [active, currentStory?.id, goNext, isPaused, mediaEntry, videoReady]);

  const handleCopyStoryLink = useCallback(async () => {
    if (!currentPeer || !currentStory || copyingLink) return;
    const client = telegramService.getRawClient();
    if (!client) {
      onNotify?.('Нет подключения к Telegram');
      return;
    }
    setMenuOpen(false);
    setCopyingLink(true);
    try {
      const res = await exportStoryShareLinkDetailed(client, currentPeer, currentStory.id);
      if (!res.link) {
        onNotify?.(res.error || 'Ссылка на эту историю недоступна');
        return;
      }
      const ok = await copyTextUniversal(res.link);
      triggerHaptic('light');
      onNotify?.(ok ? 'Ссылка на историю скопирована' : res.link);
    } finally {
      setCopyingLink(false);
    }
  }, [copyingLink, currentPeer, currentStory, onNotify]);

  const handleShareStoryExternal = useCallback(async () => {
    if (!currentPeer || !currentStory || copyingLink) return;
    const client = telegramService.getRawClient();
    if (!client) {
      onNotify?.('Нет подключения к Telegram');
      return;
    }
    setMenuOpen(false);
    setCopyingLink(true);
    try {
      const res = await exportStoryShareLinkDetailed(client, currentPeer, currentStory.id);
      if (!res.link) {
        onNotify?.(res.error || 'Ссылка на эту историю недоступна');
        return;
      }
      const shareTitle = currentPeer.displayName
        ? `История: ${currentPeer.displayName}`
        : 'История в Telegram';

      if (Capacitor.isNativePlatform()) {
        try {
          await Share.share({
            title: shareTitle,
            url: res.link,
            dialogTitle: 'Поделиться историей',
          });
          return;
        } catch (err) {
          const msg = err instanceof Error ? err.message.toLowerCase() : String(err ?? '').toLowerCase();
          // User dismissed the system share sheet — stay quiet
          if (msg.includes('cancel') || msg.includes('abort') || msg.includes('dismiss')) {
            return;
          }
        }
      } else if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          await navigator.share({title: shareTitle, url: res.link});
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
        }
      }

      const ok = await copyTextUniversal(res.link);
      triggerHaptic('light');
      onNotify?.(ok ? 'Ссылка скопирована (поделиться недоступно)' : res.link);
    } finally {
      setCopyingLink(false);
    }
  }, [copyingLink, currentPeer, currentStory, onNotify]);

  const handleSendReply = useCallback(async () => {
    if (!currentPeer || !currentStory || sendingReply) return;
    const text = replyText.trim();
    if (!text) return;
    const client = telegramService.getRawClient();
    if (!client) {
      onNotify?.('Нет подключения к Telegram');
      return;
    }
    setSendingReply(true);
    try {
      const ok = await sendStoryReply(client, currentPeer, currentStory.id, text);
      if (ok) {
        triggerHaptic('light');
        setReplyText('');
        setReplyFocused(false);
        replyInputRef.current?.blur();
        onNotify?.('Ответ отправлен');
      } else {
        triggerHaptic('medium');
        onNotify?.('Не удалось отправить ответ');
      }
    } finally {
      setSendingReply(false);
    }
  }, [currentPeer, currentStory, onNotify, replyText, sendingReply]);

  const handleSendReaction = useCallback(
    async (emoticon: string) => {
      if (!currentPeer || !currentStory || isOwnStory) return;
      const client = telegramService.getRawClient();
      if (!client) {
        onNotify?.('Нет подключения к Telegram');
        return;
      }
      const isSame =
        Boolean(currentStory.sentReaction) &&
        isSameReactionEmoji(currentStory.sentReaction!, emoticon);
      const nextEmotion = isSame ? '' : emoticon;

      hapticSelection();
      setReactionPickerOpen(false);
      onReactionSent?.(currentPeer.peerId, currentStory.id, nextEmotion);

      if (nextEmotion) {
        setReactionBurst({key: Date.now(), emoticon: nextEmotion});
        if (burstTimerRef.current !== null) window.clearTimeout(burstTimerRef.current);
        burstTimerRef.current = window.setTimeout(() => setReactionBurst(null), 950);
      }

      const ok = await sendStoryReaction(client, currentPeer, currentStory.id, nextEmotion);
      if (!ok) {
        onReactionSent?.(
          currentPeer.peerId,
          currentStory.id,
          currentStory.sentReaction ?? ''
        );
        onNotify?.('Не удалось отправить реакцию');
      }
    },
    [currentPeer, currentStory, isOwnStory, onNotify, onReactionSent]
  );

  const releaseHoldPause = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    isHoldingRef.current = false;
    setHoldPaused(false);
    // Resume video synchronously inside pointerup gesture so WebViews don't block playback
    const vid = videoRef.current;
    if (vid && mediaEntry?.isVideo && !menuOpen && !reactionPickerOpen && !replyFocused && replyText.length === 0) {
      const p = vid.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          vid.muted = true;
          setMuted(true);
          void vid.play().catch(() => {});
        });
      }
    }
  }, [mediaEntry, menuOpen, reactionPickerOpen, replyFocused, replyText.length]);

  const handleStagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (menuOpen || reactionPickerOpen) {
        setMenuOpen(false);
        setReactionPickerOpen(false);
        return;
      }
      if (replyFocused) {
        replyInputRef.current?.blur();
        return;
      }
      activePointerIdRef.current = e.pointerId;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore if pointer capture is unsupported
      }
      pointerDownAtRef.current = Date.now();
      pointerDownXRef.current = e.clientX;
      isHoldingRef.current = false;
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        isHoldingRef.current = true;
        setHoldPaused(true);
        // Pause video synchronously without waiting for React render
        const vid = videoRef.current;
        if (vid && !vid.paused) {
          vid.pause();
        }
      }, 130);
    },
    [menuOpen, reactionPickerOpen, replyFocused]
  );

  const handleStagePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
        return;
      }
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if already released
      }
      activePointerIdRef.current = null;
      const wasHolding = isHoldingRef.current;
      releaseHoldPause();
      if (wasHolding) {
        return;
      }
      const elapsed = Date.now() - pointerDownAtRef.current;
      if (elapsed > 260) return;
      if (menuOpen || reactionPickerOpen || replyFocused) return;

      const rect = e.currentTarget.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
      hapticSelection();
      if (relX < 0.32) {
        goPrev();
      } else {
        goNext();
      }
    },
    [goNext, goPrev, menuOpen, reactionPickerOpen, releaseHoldPause, replyFocused]
  );

  const handleStagePointerCancel = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
        return;
      }
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      activePointerIdRef.current = null;
      releaseHoldPause();
    },
    [releaseHoldPause]
  );

  if (!active || !currentPeer || !currentStory || typeof document === 'undefined') {
    return null;
  }

  const activeReaction = currentStory.sentReaction || '';

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/55 p-3 backdrop-blur-2xl select-none touch-none sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`История: ${currentPeer.displayName}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      {/* Compact floating iOS liquid-glass story window */}
      <div className="relative flex h-[min(82dvh,640px)] w-full max-w-[380px] flex-col overflow-hidden rounded-[28px] border border-white/35 bg-[#080d16]/85 shadow-[inset_0_1px_1px_rgba(255,255,255,0.52),inset_0_-1px_1px_rgba(255,255,255,0.14),0_24px_64px_rgba(0,0,0,0.65)]">
        {/* Media layer */}
        <div
          className="relative flex flex-1 items-center justify-center overflow-hidden touch-none select-none"
          onPointerDown={handleStagePointerDown}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerCancel}
          onContextMenu={(e) => e.preventDefault()}
        >
          {/* Background preview/poster kept visible until photo/video paints a real frame (prevents black screens) */}
          {previewThumbUrl && (!mediaEntry || (mediaEntry.isVideo ? !videoReady : !photoReady) || mediaLoading || Boolean(mediaError)) && (
            <img
              src={previewThumbUrl}
              alt=""
              aria-hidden="true"
              draggable={false}
              className={`pointer-events-none absolute inset-0 h-full w-full object-contain ${
                mediaError ? 'opacity-65' : mediaLoading ? 'opacity-65' : 'opacity-90'
              }`}
            />
          )}

          {(mediaLoading || (!mediaError && !mediaEntry)) && (
            <div className="relative z-10 flex flex-col items-center gap-2 rounded-2xl bg-black/45 px-4 py-3 text-white/90">
              <Loader2 className="h-7 w-7 animate-spin" />
              <span className="text-xs">Загрузка истории...</span>
            </div>
          )}

          {!mediaLoading && mediaError && (
            <div className="relative z-30 flex flex-col items-center gap-3 rounded-2xl bg-black/55 px-6 py-4 text-center text-sm text-white/90 backdrop-blur-sm">
              <span>{mediaError}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  hapticSelection();
                  excludedDocIdsRef.current.clear();
                  setReloadNonce((n) => n + 1);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                className="tap-bounce rounded-full border border-white/25 bg-white/15 px-4 py-1.5 text-xs font-medium text-white hover:bg-white/25 cursor-pointer"
              >
                Повторить
              </button>
            </div>
          )}

          {!mediaLoading && !mediaError && mediaEntry && !mediaEntry.isVideo && (
            <img
              key={mediaEntry.url}
              src={mediaEntry.url}
              alt={currentStory.caption || currentPeer.displayName}
              draggable={false}
              onLoad={(e) => {
                if (e.currentTarget.naturalWidth === 0 || e.currentTarget.naturalHeight === 0) {
                  setMediaEntry(null);
                  setMediaError('Не удалось отобразить фото');
                } else {
                  setPhotoReady(true);
                }
              }}
              onError={() => {
                setMediaEntry(null);
                setMediaError('Не удалось отобразить фото');
              }}
              className={`h-full w-full object-contain pointer-events-none transition-opacity duration-150 ${
                photoReady ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}

          {!mediaLoading && !mediaError && mediaEntry?.isVideo && (
            <video
              key={mediaEntry.url}
              ref={videoRef}
              src={mediaEntry.url}
              poster={previewThumbUrl || undefined}
              preload="auto"
              playsInline
              autoPlay
              muted={muted}
              onPlay={() => {
                if (!muted) audioPlayer.pause();
                const vid = videoRef.current;
                if (vid && vid.videoWidth > 0 && vid.videoHeight > 0) {
                  setVideoReady(true);
                }
              }}
              onLoadedMetadata={(e) => {
                const vid = e.currentTarget;
                const dur = vid.duration;
                if (Number.isFinite(dur) && dur > 0) {
                  durationMsRef.current = dur * 1000;
                }
                if (vid.videoWidth > 0 && vid.videoHeight > 0) {
                  setVideoReady(true);
                }
              }}
              onLoadedData={(e) => {
                const vid = e.currentTarget;
                if (vid.videoWidth > 0 && vid.videoHeight > 0) {
                  setVideoReady(true);
                }
              }}
              onCanPlay={(e) => {
                const vid = e.currentTarget;
                if (vid.videoWidth > 0 && vid.videoHeight > 0) {
                  setVideoReady(true);
                }
              }}
              onPlaying={(e) => {
                const vid = e.currentTarget;
                if (vid.videoWidth > 0 && vid.videoHeight > 0) {
                  setVideoReady(true);
                }
              }}
              onError={() => {
                handleVideoDecodeFailure();
              }}
              onEnded={() => {
                const key = `${currentPeer.peerId}:${currentStory.id}`;
                if (endedHandledKeyRef.current !== key) {
                  endedHandledKeyRef.current = key;
                  goNext();
                }
              }}
              className={`h-full w-full object-contain pointer-events-none transition-opacity duration-150 ${
                videoReady ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}

          {!mediaLoading && !mediaError && mediaEntry?.isVideo && !videoReady && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white/90">
                <Loader2 className="h-5 w-5 animate-spin" />
              </span>
            </div>
          )}

          {/* Subtle pause indicator when held down */}
          {holdPaused && !mediaLoading && !mediaError && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/50 text-white/95">
                <Pause className="h-6 w-6 fill-white" />
              </span>
            </div>
          )}

          {/* Top & bottom readability gradients */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/70 via-black/30 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />

          {/* Floating reaction burst animation */}
          {reactionBurst && (
            <div
              key={reactionBurst.key}
              className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center animate-bounce"
            >
              <div className="flex h-24 w-24 items-center justify-center rounded-full bg-black/35 backdrop-blur-md">
                <ReactionSticker
                  emoticon={reactionBurst.emoticon}
                  size={68}
                  kind="select"
                  playMode="once"
                  playKey={reactionBurst.key}
                />
              </div>
            </div>
          )}

          {/* Story caption */}
          {currentStory.caption && (
            <div className="pointer-events-none absolute inset-x-4 bottom-24 z-10 text-center">
              <p className="inline-block max-w-full rounded-2xl bg-black/50 px-3.5 py-2 text-[14px] leading-snug text-white backdrop-blur-sm">
                {currentStory.caption}
              </p>
            </div>
          )}
        </div>

        {/* Top overlay: segmented progress bars + author header */}
        <div className="absolute inset-x-0 top-0 z-30 px-3 pt-3">
          {/* Segmented progress bars */}
          <div className="mb-2.5 flex items-center gap-1">
            {currentPeer.stories.map((st, idx) => {
              const fill =
                idx < active.storyIndex
                  ? 1
                  : idx === active.storyIndex
                    ? progress
                    : 0;
              return (
                <div
                  key={st.id}
                  className="h-[2.5px] flex-1 overflow-hidden rounded-full bg-white/30"
                >
                  <div
                    className="h-full rounded-full bg-white transition-none"
                    style={{width: `${Math.max(0, Math.min(100, fill * 100))}%`}}
                  />
                </div>
              );
            })}
          </div>

          {/* Author header row */}
          <div className="flex items-center justify-between gap-2 px-0.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                hapticSelection();
                onClose();
                onOpenProfile?.(currentPeer.peerId, currentPeer.displayName);
              }}
              className="flex min-w-0 items-center gap-2.5 rounded-full py-0.5 pr-2 text-left active:opacity-80 cursor-pointer"
            >
              <span className="block h-8 w-8 shrink-0 overflow-hidden rounded-full ring-1 ring-white/45 bg-white/10">
                <Avatar
                  id={currentPeer.peerId}
                  title={currentPeer.displayName}
                  size="xs"
                  priority="high"
                  fill
                />
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-1 text-[13.5px] font-semibold leading-tight text-white">
                  <span className="truncate">{currentPeer.displayName}</span>
                  {currentPeer.isVerified && (
                    <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
                  )}
                </span>
                <span className="block text-[11px] leading-tight text-white/75">
                  {formatStoryRelativeTime(currentStory.date)}
                </span>
              </span>
            </button>

            <div className="relative flex shrink-0 items-center gap-1.5">
              {stealthActive && (
                <span
                  title="Режим невидимки активен"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-purple-400/45 bg-purple-500/25 backdrop-blur-md"
                >
                  <PurpleGhostIcon className="h-4 w-4" active />
                </span>
              )}
              {mediaEntry?.isVideo && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    hapticSelection();
                    setMuted((m) => !m);
                  }}
                  aria-label={muted ? 'Включить звук' : 'Выключить звук'}
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-white/25 bg-white/[0.12] text-white backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.38)] hover:bg-white/[0.2] cursor-pointer"
                >
                  {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
              )}

              <button
                type="button"
                disabled={copyingLink}
                onClick={(e) => {
                  e.stopPropagation();
                  hapticSelection();
                  void handleShareStoryExternal();
                }}
                aria-label="Поделиться историей"
                title="Поделиться"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/25 bg-white/[0.12] text-white backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.38)] hover:bg-white/[0.2] disabled:opacity-60 cursor-pointer"
              >
                {copyingLink ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Share2 className="h-4 w-4" />
                )}
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  hapticSelection();
                  setReactionPickerOpen(false);
                  setMenuOpen((o) => !o);
                }}
                aria-label="Меню истории"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/25 bg-white/[0.12] text-white backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.38)] hover:bg-white/[0.2] cursor-pointer"
              >
                <MoreVertical className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  hapticSelection();
                  onClose();
                }}
                aria-label="Закрыть историю"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/25 bg-white/[0.12] text-white backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.38)] hover:bg-white/[0.2] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>

              {menuOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 top-10 z-50 min-w-[220px] overflow-hidden rounded-2xl border border-white/30 bg-white/[0.14] p-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_16px_40px_rgba(0,0,0,0.45)] backdrop-blur-2xl"
                >
                  {isOwnStory && currentStory && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setViewsModalOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-white hover:bg-white/10 cursor-pointer"
                    >
                      <Eye className="h-4 w-4 text-[#7DD3FC]" />
                      <span>Просмотры и реакции</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={stealthBusy}
                    onClick={async () => {
                      const client = telegramService.getRawClient();
                      if (!client) return;
                      setStealthBusy(true);
                      setMenuOpen(false);
                      try {
                        await activateStoriesStealthMode(client, {past: true, future: true});
                        setStealthActive(true);
                        onNotify?.('Режим невидимки Stories активирован');
                      } catch (err: unknown) {
                        onNotify?.(
                          err instanceof Error
                            ? err.message
                            : 'Режим невидимки требует Telegram Premium'
                        );
                      } finally {
                        setStealthBusy(false);
                      }
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-white hover:bg-purple-500/15 disabled:opacity-50 cursor-pointer"
                  >
                    <PurpleGhostIcon className="h-[18px] w-[18px]" active />
                    <span>{stealthActive ? 'Невидимка активна' : 'Режим невидимки'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setCloseFriendsOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-white hover:bg-white/10 cursor-pointer"
                  >
                    <Users className="h-4 w-4 text-[#34D399]" />
                    <span>Близкие друзья</span>
                  </button>
                  {onForwardStory && currentStory && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onForwardStory(
                          currentPeer,
                          currentStory.id,
                          previewThumbUrl ?? undefined
                        );
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-white hover:bg-white/10 cursor-pointer"
                    >
                      <Send className="h-4 w-4 text-[#7DD3FC]" />
                      <span>Переслать в чат</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyStoryLink()}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-white hover:bg-white/10 cursor-pointer"
                  >
                    <Link2 className="h-4 w-4 text-[#7DD3FC]" />
                    <span>Копировать ссылку</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onClose();
                      onOpenProfile?.(currentPeer.peerId, currentPeer.displayName);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-white hover:bg-white/10 cursor-pointer"
                  >
                    <UserIcon className="h-4 w-4 text-[#9CA3AF]" />
                    <span>Открыть профиль</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Bottom bar: reply input + reaction / views */}
        <div
          className="absolute inset-x-0 bottom-0 z-30 px-3 pb-3"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Free base reactions picker */}
          {!isOwnStory && reactionPickerOpen && (
            <div className="mx-auto mb-2 flex w-fit max-w-full items-center gap-1.5 overflow-x-auto rounded-full border border-white/30 bg-white/[0.14] px-2.5 py-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_12px_32px_rgba(0,0,0,0.4)] backdrop-blur-2xl tg-no-scrollbar">
              {pickerEmojis.map((em) => {
                const selected =
                  Boolean(activeReaction) && isSameReactionEmoji(activeReaction, em);
                return (
                  <button
                    key={em}
                    type="button"
                    onClick={() => void handleSendReaction(em)}
                    className={`tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#38BDF8]/30 ring-1 ring-white/60'
                        : 'hover:bg-white/15'
                    }`}
                  >
                    <ReactionSticker
                      emoticon={em}
                      size={26}
                      kind="select"
                      playMode={selected ? 'once' : 'idle'}
                    />
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-2">
            {currentPeer.canReply ? (
              <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-full border border-white/30 bg-white/[0.12] pl-3.5 pr-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] backdrop-blur-xl">
                <input
                  ref={replyInputRef}
                  type="text"
                  value={replyText}
                  onFocus={() => setReplyFocused(true)}
                  onBlur={() => setReplyFocused(false)}
                  onChange={(e) => setReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendReply();
                    }
                  }}
                  placeholder="Отправить сообщение..."
                  className="h-10 min-w-0 flex-1 bg-transparent text-[14px] text-white placeholder-white/60 outline-none"
                />
                {replyText.trim().length > 0 && (
                  <button
                    type="button"
                    disabled={sendingReply}
                    onClick={() => void handleSendReply()}
                    aria-label="Отправить ответ"
                    className="tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2AABEE] text-white disabled:opacity-60 cursor-pointer"
                  >
                    {sendingReply ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-1 items-center px-2 text-xs text-white/65">
                {currentPeer.isChannel ? 'История канала' : ''}
              </div>
            )}

            {!isOwnStory && (
              <button
                type="button"
                onClick={() => {
                  hapticSelection();
                  setMenuOpen(false);
                  setReactionPickerOpen((o) => !o);
                }}
                aria-label="Реакция на историю"
                className={`tap-bounce flex h-10 w-10 shrink-0 items-center justify-center rounded-full border shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] backdrop-blur-xl cursor-pointer ${
                  activeReaction
                    ? 'border-white/45 bg-[#F43F5E]/35 text-white'
                    : 'border-white/30 bg-white/[0.12] text-white'
                }`}
              >
                {activeReaction ? (
                  <ReactionSticker
                    emoticon={activeReaction}
                    size={24}
                    kind="select"
                    playMode="idle"
                  />
                ) : (
                  <Heart className="h-5 w-5" />
                )}
              </button>
            )}
            {isOwnStory && currentStory && (
              <button
                type="button"
                onClick={() => {
                  hapticSelection();
                  setMenuOpen(false);
                  setViewsModalOpen(true);
                }}
                aria-label="Просмотры истории"
                title="Просмотры"
                className="tap-bounce flex h-10 items-center gap-1.5 rounded-full border border-white/30 bg-white/[0.12] px-3 text-xs font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] backdrop-blur-xl active:bg-white/20 cursor-pointer"
              >
                <Eye className="h-4 w-4 text-[#7DD3FC]" />
                <span>Просмотры</span>
              </button>
            )}
          </div>
        </div>
      </div>
      {currentStory && (
        <StoryViewsModal
          open={viewsModalOpen}
          storyId={currentStory.id}
          onClose={() => setViewsModalOpen(false)}
        />
      )}
      <CloseFriendsModal
        open={closeFriendsOpen}
        onClose={() => setCloseFriendsOpen(false)}
        onNotify={onNotify}
      />
    </div>,
    document.body
  );
};
