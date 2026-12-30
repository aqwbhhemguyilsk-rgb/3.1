import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  ArrowLeft,
  Calendar,
  Camera,
  ChevronRight,
  Eye,
  EyeOff,
  Ghost,
  Gift,
  Loader2,
  MoreVertical,
  Pencil,
  Settings,
  Snowflake,
  Star,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import {Api} from 'teleproto';
import type {MyFullProfileData, StarGiftItem, UserProfile} from '../types/telegram';
import {
  convertStarGiftToStars,
  fetchStarsBalance,
  saveStarGiftVisibility,
  telegramService,
} from '../services/telegramClient';
import {openExternalLink, triggerHaptic} from '../utils/native';
import {useLanguage} from '../utils/i18n';
import {useSnowEnabled} from '../utils/snowSettings';
import {
  getTelegramAvatarGradientClass,
  getTelegramAvatarInitials,
} from '../utils/avatarFallback';
import {
  TelegramPersonalChannelCard,
  TelegramProfileInfoCard,
} from './TelegramProfileCards';
import {ProfileMusicSection} from './ProfileMusicSection';
import {ProfilePublicationsSection} from './ProfilePublicationsSection';
import {StorySegmentedRing} from './StoriesBar';
import {ProfileEditForm} from './ProfileEditForm';
import {StarGiftMedia} from './StarGiftMedia';
import {StarsRatingBadge} from './StarsRatingBadge';
import {
  getCachedStarGifts,
  hasStickerDocsForGifts,
  isStarGiftsCacheFresh,
  setCachedStarGifts,
} from '../services/starGiftDocRegistry';
import {fetchSenderMiniAvatar} from '../services/profileSharedMediaService';
import type {ProfileTrackItem} from '../services/profileMusicService';
import {
  fetchPeerActiveStories,
  getCachedStoryGroup,
  subscribePeerStoryUpdates,
  type StoryPeerGroup,
} from '../services/storiesService';
import type {AvatarOriginRect} from './AvatarLightbox';
import {AvatarCropModal} from './AvatarCropModal';
import {AvatarMediaMenu} from './AvatarMediaMenu';
import {VideoAvatarEditorModal} from './VideoAvatarEditorModal';
import {
  isVideoAvatarFile,
  type EncodedVideoAvatarResult,
} from '../services/videoAvatarEncoder';

interface ProfileScreenProps {
  user: UserProfile | null;
  onBack: () => void;
  onOpenSettings?: () => void;
  onOpenStars?: (initialBalance?: number) => void;
  onNotify?: (msg: string) => void;
  onOpenAvatar?: (info: {
    entityId: string;
    title: string;
    imageUrl: string;
    originRect?: AvatarOriginRect;
  }) => void;
  onOpenUsername?: (username: string) => void;
  onOpenPhone?: (phone: string) => void;
  onOpenProfile?: (id: string, title?: string) => void;
  onForwardTrack?: (track: ProfileTrackItem) => void;
  onProfileUpdated?: (updated: {
    firstName: string;
    lastName: string;
    about: string;
    username?: string;
  }) => void;
  onAvatarUpdated?: (dataUrl: string) => void;
  onOpenStoryGroup?: (
    group: StoryPeerGroup,
    storyIndex: number,
    isActive?: boolean
  ) => void;
}

function formatGiftDate(unixSeconds: number): string {
  if (!unixSeconds) return 'Дата неизвестна';
  try {
    return new Date(unixSeconds * 1000).toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return 'Дата неизвестна';
  }
}

const SEVEN_DAYS_SEC = 604800; // stargifts_convert_period_max

function canConvertGiftToStars(gift: StarGiftItem): boolean {
  const nowSec = Math.floor(Date.now() / 1000);
  return (
    Boolean(gift.convertStars && Number(gift.convertStars) > 0) &&
    !gift.isUnique &&
    Boolean(gift.date) &&
    nowSec - gift.date < SEVEN_DAYS_SEC
  );
}

function isHiddenGiftTitle(title?: string): boolean {
  const trimmed = (title || '').trim();
  if (!trimmed) return true;
  return /^подарок(?:\s+в)?\s+telegram$/i.test(trimmed);
}

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  user,
  onBack,
  onOpenStars,
  onNotify,
  onOpenAvatar,
  onOpenUsername,
  onOpenPhone,
  onOpenProfile,
  onForwardTrack,
  onProfileUpdated,
  onAvatarUpdated,
  onOpenSettings,
  onOpenStoryGroup,
}) => {
  const {t} = useLanguage();
  const [snowEnabled, , toggleSnow] = useSnowEnabled();
  const [profile, setProfile] = useState<MyFullProfileData | null>(() => {
    const uid = user?.id || telegramService.getMyId() || '';
    if (!uid) return null;
    const cached = telegramService.getCachedFullProfile(uid);
    const cachedPhoto = telegramService.getCachedProfilePhotoUrl(uid);
    const cachedGifts = getCachedStarGifts(`me:${uid}`) || getCachedStarGifts('me');
    if (!cached && !cachedPhoto && !cachedGifts) return null;
    return {
      id: cached?.id || uid,
      firstName: cached?.firstName ?? user?.firstName ?? '',
      lastName: cached?.lastName ?? user?.lastName ?? '',
      username: cached?.username ?? user?.username,
      phone:
        cached?.phone ?? (user?.phone ? `+${user.phone.replace(/^\+/, '')}` : undefined),
      bio: cached?.bio,
      photoUrl: cachedPhoto,
      online: true,
      isPremium: cached?.isPremium,
      birthday: cached?.birthday,
      personalChannel: cached?.personalChannel,
      profileColorId: cached?.profileColorId,
      emojiStatusDocId: cached?.emojiStatusDocId,
      starsRating: cached?.starsRating,
      starsMyPendingRating: cached?.starsMyPendingRating,
      starsMyPendingRatingDate: cached?.starsMyPendingRatingDate,
      gifts: cachedGifts?.items ?? [],
      giftsTotalCount: cachedGifts?.totalCount ?? 0,
      giftsNextOffset: cachedGifts?.nextOffset ?? '',
    };
  });
  const myGiftCacheKey = user?.id ? `me:${user.id}` : 'me';
  const hasCachedGiftsRef = useRef(Boolean(getCachedStarGifts(user?.id ? `me:${user.id}` : 'me')));
  const [starsBalance, setStarsBalance] = useState<number | null>(null);
  const [loading, setLoading] = useState(() => !hasCachedGiftsRef.current);
  const [editing, setEditing] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [bigPhotoFallback, setBigPhotoFallback] = useState<string | null>(null);
  const [videoAvatarUrl, setVideoAvatarUrl] = useState<string | null>(null);
  const [videoAvatarReady, setVideoAvatarReady] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const [avatarCropFile, setAvatarCropFile] = useState<File | null>(null);
  const [videoEditorState, setVideoEditorState] = useState<{
    open: boolean;
    file: File | null;
    mode: 'edit' | 'camera';
  }>({open: false, file: null, mode: 'edit'});
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [profileTab, setProfileTab] = useState<'gifts' | 'pinned' | 'archive'>('gifts');
  const [giftsExpanded, setGiftsExpanded] = useState(false);
  const [loadingMoreGifts, setLoadingMoreGifts] = useState(false);
  const [selectedGift, setSelectedGift] = useState<StarGiftItem | null>(null);
  const [, setGiftImgErrors] = useState<Record<string, boolean>>({});
  const [togglingSaveGiftId, setTogglingSaveGiftId] = useState<string | null>(null);
  const [confirmDeleteGift, setConfirmDeleteGift] = useState<StarGiftItem | null>(null);
  const [confirmPermanentDeleteGift, setConfirmPermanentDeleteGift] =
    useState<StarGiftItem | null>(null);
  const [giftMenuOpen, setGiftMenuOpen] = useState(false);
  const [convertingGiftId, setConvertingGiftId] = useState<string | null>(null);
  const [deletingGiftId, setDeletingGiftId] = useState<string | null>(null);
  const [selectedGiftSenderAvatar, setSelectedGiftSenderAvatar] = useState<string | null>(
    null
  );
  const [activeStoryGroup, setActiveStoryGroup] = useState<StoryPeerGroup | null>(null);
  const [headerCollapsed, setHeaderCollapsed] = useState(false);
  const avatarTapTimerRef = useRef<number | null>(null);
  const profileRootRef = useRef<HTMLElement>(null);
  const profileScrollRef = useRef<HTMLDivElement>(null);
  const collapseRafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (avatarTapTimerRef.current !== null) {
        window.clearTimeout(avatarTapTimerRef.current);
        avatarTapTimerRef.current = null;
      }
      if (collapseRafRef.current !== null) {
        window.cancelAnimationFrame(collapseRafRef.current);
        collapseRafRef.current = null;
      }
    };
  }, []);

  const handleProfileScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const scrollTop = e.currentTarget.scrollTop;
    if (collapseRafRef.current !== null) return;
    collapseRafRef.current = window.requestAnimationFrame(() => {
      collapseRafRef.current = null;
      const root = profileRootRef.current;
      if (!root) return;
      const progress = Math.max(0, Math.min(1, scrollTop / 120));
      root.style.setProperty('--luna-profile-collapse', progress.toFixed(3));
      const nextCollapsed = scrollTop > 72;
      setHeaderCollapsed((prev) => (prev === nextCollapsed ? prev : nextCollapsed));
    });
  }, []);

  const handleScrollProfileTop = useCallback(() => {
    triggerHaptic('selection');
    profileScrollRef.current?.scrollTo({top: 0, behavior: 'smooth'});
  }, []);

  // Avatar click-to-open lightbox is preserved; pull-down overscroll expansion is disabled.

  useEffect(() => {
    if (!selectedGift?.fromId || selectedGift.nameHidden) {
      setSelectedGiftSenderAvatar(null);
      return;
    }
    const cached = telegramService.getCachedProfilePhotoUrl(selectedGift.fromId);
    setSelectedGiftSenderAvatar(cached);
    if (cached) return;
    const client = telegramService.getRawClient();
    if (!client) return;
    let cancelled = false;
    void fetchSenderMiniAvatar(client, selectedGift.fromId).then((url) => {
      if (!cancelled) setSelectedGiftSenderAvatar(url);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedGift]);

  const extrasMutationSeqRef = useRef(0);

  const loadProfile = useCallback(async () => {
    const startMutationSeq = extrasMutationSeqRef.current;
    const cachedFullMe = telegramService.getCachedFullProfile('me');
    const cachedGiftsEntry = getCachedStarGifts(myGiftCacheKey);
    const cacheFresh = isStarGiftsCacheFresh(cachedGiftsEntry);
    if (cachedFullMe) {
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              personalChannel: prev.personalChannel ?? cachedFullMe.personalChannel,
              profileColorId: prev.profileColorId ?? cachedFullMe.profileColorId,
              emojiStatusDocId: prev.emojiStatusDocId ?? cachedFullMe.emojiStatusDocId,
            }
          : prev
      );
    }
    if (cachedGiftsEntry) {
      hasCachedGiftsRef.current = true;
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              gifts: prev.gifts.length >= cachedGiftsEntry.items.length ? prev.gifts : cachedGiftsEntry.items,
              giftsTotalCount: Math.max(prev.giftsTotalCount ?? 0, cachedGiftsEntry.totalCount),
              giftsNextOffset: prev.gifts.length >= cachedGiftsEntry.items.length ? prev.giftsNextOffset : cachedGiftsEntry.nextOffset,
            }
          : prev
      );
      setLoading(false);
    } else {
      setLoading(true);
    }
    setGiftsExpanded(false);
    setLoadingMoreGifts(false);
    const client = telegramService.getRawClient();
    if (client) {
      void fetchStarsBalance(client)
        .then((balance) => {
          setStarsBalance(balance);
        })
        .catch(() => {});
    }
    if (
      cacheFresh &&
      cachedGiftsEntry &&
      hasStickerDocsForGifts(cachedGiftsEntry.items.slice(0, 6))
    ) {
      return;
    }
    try {
      const data = await telegramService.getMyFullProfile();
      if (data) {
        setImgError(false);
        setGiftImgErrors({});
        setProfile((prev) => {
          const prevGifts = prev?.gifts ?? cachedGiftsEntry?.items ?? [];
          let nextGifts = data.gifts;
          let nextTotal = data.giftsTotalCount ?? data.gifts.length;
          let nextOffset = data.giftsNextOffset ?? '';
          if (prevGifts.length > data.gifts.length) {
            const freshById = new Map(data.gifts.map((g) => [g.id, g]));
            nextGifts = [
              ...data.gifts,
              ...prevGifts.filter((g) => !freshById.has(g.id)),
            ];
            nextTotal = Math.max(nextTotal, prev?.giftsTotalCount ?? 0, nextGifts.length);
            nextOffset = prev?.giftsNextOffset ?? cachedGiftsEntry?.nextOffset ?? nextOffset;
          }
          setCachedStarGifts(myGiftCacheKey, {
            items: nextGifts,
            totalCount: nextTotal,
            nextOffset,
          });
          const extrasStale = extrasMutationSeqRef.current !== startMutationSeq;
          return {
            ...data,
            personalChannel: extrasStale
              ? prev?.personalChannel
              : data.personalChannel ?? cachedFullMe?.personalChannel,
            profileColorId: extrasStale
              ? prev?.profileColorId
              : data.profileColorId ?? prev?.profileColorId,
            emojiStatusDocId: extrasStale
              ? prev?.emojiStatusDocId
              : data.emojiStatusDocId ?? prev?.emojiStatusDocId,
            photoUrl: data.photoUrl ?? prev?.photoUrl ?? null,
            gifts: nextGifts,
            giftsTotalCount: nextTotal,
            giftsNextOffset: nextOffset,
          };
        });
      }
    } finally {
      setLoading(false);
    }
  }, [myGiftCacheKey]);

  const giftsSyncReadyRef = useRef(false);
  useEffect(() => {
    if (!profile) return;
    if (!giftsSyncReadyRef.current) {
      giftsSyncReadyRef.current = true;
      return;
    }
    if (profile.gifts.length > 0 || (profile.giftsTotalCount ?? 0) === 0) {
      setCachedStarGifts(myGiftCacheKey, {
        items: profile.gifts,
        totalCount: profile.giftsTotalCount ?? profile.gifts.length,
        nextOffset: profile.giftsNextOffset ?? '',
      });
    }
  }, [myGiftCacheKey, profile?.gifts, profile?.giftsTotalCount, profile?.giftsNextOffset]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile, user?.id]);

  const activeAccountId = profile?.id || user?.id || '';
  const storyFallbackName =
    [profile?.firstName || user?.firstName || '', profile?.lastName || user?.lastName || '']
      .filter(Boolean)
      .join(' ')
      .trim() || 'Мой профиль';
  useEffect(() => {
    if (!activeAccountId) {
      setActiveStoryGroup(null);
      return;
    }
    setActiveStoryGroup(getCachedStoryGroup(activeAccountId));
    const client = telegramService.getRawClient();
    if (!client) return;
    let cancelled = false;
    const sync = () => {
      void fetchPeerActiveStories(client, activeAccountId, storyFallbackName).then(
        (group) => {
          if (!cancelled) setActiveStoryGroup(group);
        }
      );
    };
    sync();
    const unsub = subscribePeerStoryUpdates(client, activeAccountId, sync);
    return () => {
      cancelled = true;
      unsub();
    };
  }, [activeAccountId, storyFallbackName]);

  useEffect(() => {
    if (!activeAccountId) return;
    setVideoAvatarReady(false);
    setBigPhotoFallback(null);
    const cachedVideo = telegramService.getCachedProfileVideoUrl(activeAccountId);
    setVideoAvatarUrl(cachedVideo);
    const unsubscribePhoto = telegramService.onProfilePhotoChange((changedId, url) => {
      if (
        changedId === activeAccountId ||
        (changedId === 'me' && activeAccountId === telegramService.getMyId())
      ) {
        setImgError(false);
        setProfile((prev) => (prev ? {...prev, photoUrl: url ?? undefined} : prev));
        if (url) setBigPhotoFallback(url);
      }
    });
    const unsubscribeVideo = telegramService.onProfileVideoChange((changedId, url) => {
      if (
        changedId === activeAccountId ||
        (changedId === 'me' && activeAccountId === telegramService.getMyId())
      ) {
        setVideoAvatarUrl((prev) => {
          if (prev === url) return prev;
          setVideoAvatarReady(false);
          return url;
        });
      }
    });
    let cancelled = false;
    const cachedBig = telegramService.getCachedProfilePhotoBigUrl(activeAccountId);
    if (cachedBig) {
      setBigPhotoFallback(cachedBig);
      setProfile((prev) =>
        prev && prev.photoUrl !== cachedBig ? {...prev, photoUrl: cachedBig} : prev
      );
    } else {
      void telegramService.getProfilePhotoBigUrl(activeAccountId).then((bigUrl) => {
        if (!cancelled && bigUrl) {
          setImgError(false);
          setBigPhotoFallback(bigUrl);
          setProfile((prev) =>
            prev && prev.photoUrl !== bigUrl ? {...prev, photoUrl: bigUrl} : prev
          );
        }
      });
    }
    void telegramService.getProfileVideoUrl(activeAccountId, 'high').then((url) => {
      if (!cancelled && url) {
        setVideoAvatarUrl((prev) => {
          if (prev === url) return prev;
          setVideoAvatarReady(false);
          return url;
        });
      }
    });
    return () => {
      cancelled = true;
      unsubscribePhoto();
      unsubscribeVideo();
    };
  }, [activeAccountId]);

  useEffect(() => {
    if (!selectedGift) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (convertingGiftId || deletingGiftId) return;
      if (giftMenuOpen) {
        setGiftMenuOpen(false);
      } else if (confirmPermanentDeleteGift) {
        setConfirmPermanentDeleteGift(null);
      } else if (confirmDeleteGift) {
        setConfirmDeleteGift(null);
      } else {
        setSelectedGift(null);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [
    selectedGift,
    confirmDeleteGift,
    confirmPermanentDeleteGift,
    giftMenuOpen,
    convertingGiftId,
    deletingGiftId,
  ]);

  const firstName = profile?.firstName || user?.firstName || '';
  const lastName = profile?.lastName || user?.lastName || '';
  const fullName =
    [firstName, lastName].filter(Boolean).join(' ').trim() || 'Мой профиль';
  const username = profile?.username || user?.username;
  const phone =
    profile?.phone || (user?.phone ? `+${user.phone.replace(/^\+/, '')}` : undefined);
  const accountId = profile?.id || user?.id || '';
  const bio = profile?.bio;
  const resolvedPhotoUrl = profile?.photoUrl || bigPhotoFallback || null;
  useEffect(() => {
    if (resolvedPhotoUrl) {
      setImgError(false);
    }
  }, [resolvedPhotoUrl]);
  const photoUrl = !imgError ? resolvedPhotoUrl : null;
  const INITIAL_GIFTS_LIMIT = 6;
  const gifts = useMemo(() => profile?.gifts ?? [], [profile?.gifts]);
  const regularGifts = useMemo(() => gifts.filter((g) => !g.isUnique), [gifts]);
  const displayedGifts = giftsExpanded
    ? regularGifts
    : regularGifts.slice(0, INITIAL_GIFTS_LIMIT);
  const hasUnloadedGifts = Boolean(profile?.giftsNextOffset);
  const remainingGiftsCount = hasUnloadedGifts
    ? Math.max(0, (profile?.giftsTotalCount ?? 0) - gifts.length)
    : Math.max(0, regularGifts.length - displayedGifts.length);
  const showExpandGiftsButton =
    hasUnloadedGifts || (!giftsExpanded && regularGifts.length > displayedGifts.length);

  const handleExpandAllGifts = useCallback(async () => {
    if (loadingMoreGifts) return;
    triggerHaptic('light');
    const nextOffset = profile?.giftsNextOffset;
    if (!nextOffset) {
      setGiftsExpanded(true);
      return;
    }
    setLoadingMoreGifts(true);
    try {
      const res = await telegramService.getSavedStarGiftsPageForPeer(
        'me',
        nextOffset,
        12,
        profile?.gifts.length ?? 0
      );
      setProfile((prev) => {
        if (!prev) return prev;
        const seenIds = new Set(prev.gifts.map((g) => g.id));
        const appended = res.items.filter((g) => !seenIds.has(g.id));
        const nextGifts = [...prev.gifts, ...appended];
        const updatedOffset =
          res.nextOffset && res.nextOffset !== nextOffset && appended.length > 0
            ? res.nextOffset
            : '';
        return {
          ...prev,
          gifts: nextGifts,
          giftsTotalCount: Math.max(
            res.totalCount ?? 0,
            prev.giftsTotalCount ?? 0,
            nextGifts.length
          ),
          giftsNextOffset: updatedOffset,
        };
      });
      setGiftsExpanded(true);
    } finally {
      setLoadingMoreGifts(false);
    }
  }, [loadingMoreGifts, profile?.giftsNextOffset, profile?.gifts.length]);

  const handleAvatarFileSelected = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploadingAvatar) return;
    triggerHaptic('light');
    if (isVideoAvatarFile(file)) {
      setVideoEditorState({open: true, file, mode: 'edit'});
      return;
    }
    if (!file.type.startsWith('image/')) {
      onNotify?.('Выберите изображение для фото профиля');
      return;
    }
    setAvatarCropFile(file);
  };

  const handleConfirmAvatarCrop = async (croppedFile: File, previewUrl: string) => {
    setAvatarCropFile(null);
    setUploadingAvatar(true);
    try {
      const {photoUrl: nextUrl, dataUrl} =
        await telegramService.uploadMyProfilePhoto(croppedFile);
      setImgError(false);
      setVideoAvatarUrl(null);
      setProfile((prev) => (prev ? {...prev, photoUrl: nextUrl} : prev));
      if (dataUrl) {
        onAvatarUpdated?.(dataUrl);
      }
      onNotify?.('Фото профиля обновлено');
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось обновить фото профиля';
      onNotify?.(msg);
    } finally {
      URL.revokeObjectURL(previewUrl);
      setUploadingAvatar(false);
    }
  };

  const handleSaveVideoAvatar = async (
    encoded: EncodedVideoAvatarResult,
    onUploadProgress: (pct: number) => void
  ) => {
    const {photoUrl: nextUrl, videoUrl: nextVideoUrl, dataUrl} =
      await telegramService.uploadMyProfileVideo({
        videoBlob: encoded.videoBlob,
        coverBlob: encoded.coverBlob,
        videoStartTs: encoded.videoStartTs,
        fileName: encoded.fileName,
        mimeType: encoded.mimeType,
        onProgress: onUploadProgress,
      });
    setImgError(false);
    setVideoAvatarReady(false);
    setVideoAvatarUrl(nextVideoUrl);
    setProfile((prev) => (prev ? {...prev, photoUrl: nextUrl} : prev));
    if (dataUrl) {
      onAvatarUpdated?.(dataUrl);
    }
  };

  const handleCopy = (field: string, value: string) => {
    if (!value) return;
    triggerHaptic('light');
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(value).catch(() => {
        try {
          const ta = document.createElement('textarea');
          ta.value = value;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.focus();
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        } catch {
          // ignore
        }
      });
    } else {
      try {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        // ignore
      }
    }
    setCopiedField(field);
    onNotify?.(field === 'id' ? 'ID скопирован' : 'Скопировано');
    window.setTimeout(() => setCopiedField(null), 1600);
  };

  const handleCloseGiftModal = useCallback(() => {
    if (convertingGiftId || deletingGiftId) return;
    setGiftMenuOpen(false);
    setConfirmDeleteGift(null);
    setConfirmPermanentDeleteGift(null);
    setSelectedGift(null);
  }, [convertingGiftId, deletingGiftId]);

  const handleToggleGiftVisibility = useCallback(
    async (gift: StarGiftItem) => {
      if (togglingSaveGiftId || convertingGiftId) return;
      const client = telegramService.getRawClient();
      if (!client) {
        onNotify?.('Нет подключения к Telegram');
        return;
      }
      const currentlyUnsaved = Boolean(gift.unsaved);
      const optimisticUnsaved = !currentlyUnsaved;
      triggerHaptic('light');
      setTogglingSaveGiftId(gift.id);

      // Instant local UI update
      setSelectedGift((prev) =>
        prev && prev.id === gift.id ? {...prev, unsaved: optimisticUnsaved} : prev
      );
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              gifts: prev.gifts.map((g) =>
                g.id === gift.id ? {...g, unsaved: optimisticUnsaved} : g
              ),
            }
          : prev
      );

      try {
        const nextUnsaved = await saveStarGiftVisibility(client, {
          msgId: gift.msgId,
          savedId: gift.savedId,
          currentlyUnsaved,
        });
        setSelectedGift((prev) =>
          prev && prev.id === gift.id ? {...prev, unsaved: nextUnsaved} : prev
        );
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                gifts: prev.gifts.map((g) =>
                  g.id === gift.id ? {...g, unsaved: nextUnsaved} : g
                ),
              }
            : prev
        );
        onNotify?.(
          nextUnsaved ? 'Подарок скрыт с профиля' : 'Подарок отображается в профиле'
        );
      } catch (err) {
        // Revert optimistic state on error
        setSelectedGift((prev) =>
          prev && prev.id === gift.id ? {...prev, unsaved: currentlyUnsaved} : prev
        );
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                gifts: prev.gifts.map((g) =>
                  g.id === gift.id ? {...g, unsaved: currentlyUnsaved} : g
                ),
              }
            : prev
        );
        const msg =
          err instanceof Error
            ? err.message
            : 'Не удалось изменить видимость подарка';
        onNotify?.(msg);
      } finally {
        setTogglingSaveGiftId(null);
      }
    },
    [togglingSaveGiftId, convertingGiftId, onNotify]
  );

  const handleConfirmConvertGift = useCallback(
    async (gift: StarGiftItem) => {
      if (convertingGiftId || deletingGiftId || togglingSaveGiftId) return;
      if (!canConvertGiftToStars(gift)) {
        onNotify?.('Срок обмена этого подарка на звёзды истёк (7 дней)');
        setConfirmDeleteGift(null);
        return;
      }
      const client = telegramService.getRawClient();
      if (!client) {
        onNotify?.('Нет подключения к Telegram');
        return;
      }
      const rewardStars = gift.convertStars ?? 0;
      triggerHaptic('medium');
      setConvertingGiftId(gift.id);
      try {
        await convertStarGiftToStars(client, {
          msgId: gift.msgId,
          savedId: gift.savedId,
        });
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                gifts: prev.gifts.filter((g) => g.id !== gift.id),
                giftsTotalCount: Math.max(
                  0,
                  (prev.giftsTotalCount ?? prev.gifts.length) - 1
                ),
              }
            : prev
        );
        if (rewardStars > 0) {
          setStarsBalance((prev) => (prev === null ? rewardStars : prev + rewardStars));
        }
        setGiftMenuOpen(false);
        setConfirmDeleteGift(null);
        setSelectedGift(null);
        onNotify?.(
          rewardStars > 0
            ? `Подарок обменян на ${rewardStars} ⭐`
            : 'Подарок удалён'
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Не удалось обменять подарок на звёзды';
        onNotify?.(msg);
      } finally {
        setConvertingGiftId(null);
      }
    },
    [convertingGiftId, deletingGiftId, togglingSaveGiftId, onNotify]
  );

  const handleConfirmPermanentDeleteGift = useCallback(
    async (gift: StarGiftItem) => {
      if (deletingGiftId || convertingGiftId || togglingSaveGiftId) return;
      const client = telegramService.getRawClient();
      if (!client) {
        onNotify?.('Нет подключения к Telegram');
        return;
      }
      triggerHaptic('medium');
      setDeletingGiftId(gift.id);
      try {
        if (typeof gift.msgId === 'number' && gift.msgId > 0) {
          try {
            await client.invoke(
              new Api.payments.SaveStarGift({
                stargift: new Api.InputSavedStarGiftUser({msgId: gift.msgId}),
                unsave: true,
              })
            );
          } catch {
            // Continue with permanent deletion even if already unsaved
          }
          await client.invoke(
            new Api.messages.DeleteMessages({
              id: [gift.msgId],
              revoke: true,
            })
          );
        } else if (gift.savedId) {
          await saveStarGiftVisibility(client, {
            savedId: gift.savedId,
            currentlyUnsaved: false,
          });
        } else {
          throw new Error('Не удалось определить идентификатор подарка');
        }

        setProfile((prev) =>
          prev
            ? {
                ...prev,
                gifts: prev.gifts.filter((g) => g.id !== gift.id),
                giftsTotalCount: Math.max(
                  0,
                  (prev.giftsTotalCount ?? prev.gifts.length) - 1
                ),
              }
            : prev
        );
        setGiftMenuOpen(false);
        setConfirmPermanentDeleteGift(null);
        setConfirmDeleteGift(null);
        setSelectedGift(null);
        onNotify?.('Подарок удалён');
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Не удалось удалить подарок';
        onNotify?.(msg);
      } finally {
        setDeletingGiftId(null);
      }
    },
    [deletingGiftId, convertingGiftId, togglingSaveGiftId, onNotify]
  );

  return (
    <aside
      ref={profileRootRef}
      style={{'--luna-profile-collapse': 0} as React.CSSProperties}
      className="luna-tg-profile-bg relative overflow-hidden flex h-full w-full flex-col border-r border-white/[0.06] safe-pl animate-modal-in"
    >
      {/* Floating Collapsing Glass Header */}
      <div
        style={{paddingTop: 'calc(env(safe-area-inset-top, 0px) + 8px)'}}
        className="luna-profile-collapse-bar absolute inset-x-0 top-0 z-30 px-3.5 pb-2"
      >
        <div
          aria-hidden="true"
          className="luna-profile-collapse-glass pointer-events-none absolute inset-0"
        />
        <div className="relative flex h-[42px] w-full items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onBack();
            }}
            aria-label={t('common.backToChats')}
            className="apple-button luna-profile-glass relative z-10 flex min-h-[40px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#7DD3FC] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" strokeWidth={1.9} />
            <span>{t('common.back')}</span>
          </button>

          <h1 className="luna-profile-static-title pointer-events-none absolute inset-x-[96px] top-1/2 z-10 -translate-y-1/2 truncate text-center text-[15px] font-semibold text-[#F3F4F6]">
            {t('profile.title')}
          </h1>

          {/* Compact identity revealed as hero scrolls into glass header */}
          <button
            type="button"
            onClick={handleScrollProfileTop}
            aria-label="Вернуться наверх профиля"
            tabIndex={headerCollapsed ? 0 : -1}
            className={`luna-profile-compact-identity absolute inset-x-[92px] top-1/2 z-20 flex h-[38px] items-center justify-center gap-2 rounded-full px-2 cursor-pointer ${
              headerCollapsed ? 'pointer-events-auto' : 'pointer-events-none'
            }`}
          >
            <span
              className={`luna-avatar-shape flex h-7 w-7 shrink-0 select-none items-center justify-center overflow-hidden rounded-full border border-white/25 ${
                photoUrl ? 'bg-white/[0.1]' : getTelegramAvatarGradientClass(accountId, fullName)
              } text-[10px] font-semibold tracking-tight text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.16)]`}
            >
              {photoUrl ? (
                <img src={photoUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                getTelegramAvatarInitials(fullName, 'Л')
              )}
            </span>
            <span className="min-w-0 text-left leading-tight">
              <span className="block truncate text-[13px] font-semibold text-[#F3F4F6]">
                {fullName}
              </span>
              <span className="luna-meta-text block truncate text-[10.5px] font-medium text-[#9CA3AF]">
                в сети
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              const next = toggleSnow();
              onNotify?.(next ? 'Снег включён' : 'Снег выключен');
            }}
            aria-pressed={snowEnabled}
            aria-label={snowEnabled ? 'Выключить снег' : 'Включить снег'}
            title={snowEnabled ? 'Выключить снег' : 'Включить снег'}
            className={`apple-button luna-profile-glass relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
              snowEnabled
                ? 'border-sky-400/35 bg-sky-500/15 text-[#7DD3FC]'
                : 'text-white/45 hover:text-white/75'
            }`}
          >
            <Snowflake className="h-[18px] w-[18px]" strokeWidth={1.9} />
          </button>
        </div>
      </div>

      {/* Scrollable content */}
      <div
        ref={profileScrollRef}
        onScroll={handleProfileScroll}
        style={{paddingTop: 'calc(env(safe-area-inset-top, 0px) + 64px)'}}
        className="relative z-10 flex-1 overflow-y-auto px-3.5 pb-[106px] tg-scroll"
      >
        <div>
        {/* Channel pill row scrolls smoothly under floating glass header */}
        <div className="luna-profile-channel-row mb-3 flex items-center gap-1.5 px-0.5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              openExternalLink('https://t.me/lunagramms');
            }}
            title="Канал клиента @lunagramms"
            aria-label="Открыть канал клиента @lunagramms в Telegram"
            className="apple-button inline-flex items-center gap-1 rounded-full border border-[rgba(56,189,248,0.22)] bg-[rgba(56,189,248,0.08)] px-2.5 py-0.5 text-[11px] font-medium leading-tight text-[#BAE6FD] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] transition-colors hover:border-[rgba(56,189,248,0.42)] hover:bg-[rgba(56,189,248,0.16)] hover:text-white cursor-pointer"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-[11px] w-[11px] shrink-0 text-[#38BDF8]"
              fill="none"
            >
              <path
                d="M21.4 3.6L2.9 10.7c-.8.3-.8 1.5.1 1.7l4.6 1.5 1.8 5.6c.2.7 1.1.9 1.6.3l2.6-2.8 4.8 3.5c.6.4 1.5.1 1.6-.6l3-15.1c.2-.9-.7-1.6-1.6-1.2Zm-3.8 4.2-8.2 7.4-.3 3.2-1.2-3.8 9.7-6.8Z"
                fill="currentColor"
              />
            </svg>
            <span className="truncate">@lunagramms</span>
          </button>
        </div>

        {/* Profile Hero */}
        <div className="relative flex flex-col items-center text-center">
          <div aria-hidden="true" className="luna-profile-snow" />
          <div className="luna-profile-hero-motion relative z-10 flex h-[106px] w-[106px] items-center justify-center">
            {activeStoryGroup && activeStoryGroup.stories.length > 0 && (
              <StorySegmentedRing
                stories={activeStoryGroup.stories}
                maxReadId={activeStoryGroup.maxReadId}
                size={106}
              />
            )}
            {photoUrl || videoAvatarUrl ? (
              <button
                type="button"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  const openAvatar = () => {
                    triggerHaptic('light');
                    onOpenAvatar?.({
                      entityId: accountId || 'me',
                      title: fullName,
                      imageUrl: photoUrl || bigPhotoFallback || '',
                      originRect: {
                        left: r.left,
                        top: r.top,
                        width: r.width,
                        height: r.height,
                      },
                    });
                  };
                  const hasStories = Boolean(
                    activeStoryGroup &&
                      activeStoryGroup.stories.length > 0 &&
                      onOpenStoryGroup
                  );
                  if (!hasStories) {
                    openAvatar();
                    return;
                  }
                  if (avatarTapTimerRef.current !== null) {
                    window.clearTimeout(avatarTapTimerRef.current);
                    avatarTapTimerRef.current = null;
                    triggerHaptic('light');
                    const firstUnreadIdx = activeStoryGroup!.stories.findIndex(
                      (s) => s.id > activeStoryGroup!.maxReadId
                    );
                    onOpenStoryGroup!(
                      activeStoryGroup!,
                      firstUnreadIdx >= 0 ? firstUnreadIdx : 0,
                      true
                    );
                    return;
                  }
                  avatarTapTimerRef.current = window.setTimeout(() => {
                    avatarTapTimerRef.current = null;
                    openAvatar();
                  }, 260);
                }}
                aria-label="Открыть фото профиля"
                className="relative block h-24 w-24 overflow-hidden rounded-full border border-white/20 shadow-[0_12px_32px_rgba(0,0,0,0.55)] transition-transform duration-150 active:scale-95 cursor-pointer"
              >
                {photoUrl && (
                  <img
                    src={photoUrl}
                    alt={fullName}
                    onError={() => setImgError(true)}
                    className="h-full w-full object-cover"
                  />
                )}
                {videoAvatarUrl && (
                  <video
                    src={videoAvatarUrl}
                    poster={photoUrl || undefined}
                    autoPlay
                    loop
                    muted
                    playsInline
                    preload="auto"
                    onLoadedData={() => setVideoAvatarReady(true)}
                    onError={() => setVideoAvatarUrl(null)}
                    className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ${
                      videoAvatarReady ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                )}
              </button>
            ) : (
              <div
                onDoubleClick={() => {
                  if (
                    activeStoryGroup &&
                    activeStoryGroup.stories.length > 0 &&
                    onOpenStoryGroup
                  ) {
                    triggerHaptic('light');
                    const firstUnreadIdx = activeStoryGroup.stories.findIndex(
                      (s) => s.id > activeStoryGroup.maxReadId
                    );
                    onOpenStoryGroup(
                      activeStoryGroup,
                      firstUnreadIdx >= 0 ? firstUnreadIdx : 0,
                      true
                    );
                  }
                }}
                className={`luna-avatar-shape flex h-24 w-24 select-none items-center justify-center rounded-full border border-white/[0.18] ${getTelegramAvatarGradientClass(accountId, fullName)} text-3xl font-semibold tracking-tight text-white shadow-[0_12px_32px_rgba(0,0,0,0.45)] [text-shadow:0_1px_2px_rgba(0,0,0,0.16)]`}
              >
                {getTelegramAvatarInitials(fullName, 'Л')}
              </div>
            )}
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={(e) => {
                void handleAvatarFileSelected(e);
              }}
            />
            <button
              type="button"
              disabled={uploadingAvatar}
              onClick={() => {
                triggerHaptic('light');
                setAvatarMenuOpen(true);
              }}
              title="Сменить фото или видео профиля"
              aria-label="Сменить фото или видео профиля"
              style={{transform: 'translate3d(-50%, 0, 0)'}}
              className="luna-profile-glass absolute left-1/2 -bottom-[14px] flex h-[34px] w-[34px] items-center justify-center rounded-full text-[#F3F4F6] transition-colors duration-150 disabled:opacity-75 cursor-pointer"
            >
              {uploadingAvatar ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#7DD3FC]" />
              ) : (
                <Camera className="h-4 w-4" />
              )}
            </button>
            <AvatarMediaMenu
              open={avatarMenuOpen}
              onClose={() => setAvatarMenuOpen(false)}
              onPickPhoto={() => {
                if (avatarInputRef.current) {
                  avatarInputRef.current.accept = 'image/*';
                  avatarInputRef.current.click();
                }
              }}
              onPickVideo={() => {
                if (avatarInputRef.current) {
                  avatarInputRef.current.accept = 'video/*';
                  avatarInputRef.current.click();
                }
              }}
            />
            {videoEditorState.open && (
              <VideoAvatarEditorModal
                initialFile={videoEditorState.file}
                initialMode={videoEditorState.mode}
                onClose={() =>
                  setVideoEditorState({open: false, file: null, mode: 'edit'})
                }
                onSave={handleSaveVideoAvatar}
                onNotify={onNotify}
              />
            )}
          </div>

          <div className="relative z-10 flex w-full flex-col items-center">
            <div className="mt-5 flex w-full justify-center px-4">
              <h2 className="luna-tg-value max-w-full text-center text-[24px] font-bold leading-tight tracking-tight break-words">
                {fullName}
              </h2>
            </div>
            <div className="mt-1 flex items-center justify-center gap-1.5">
              <StarsRatingBadge
                variant="inline"
                rating={profile?.starsRating}
                pendingRating={profile?.starsMyPendingRating}
                pendingRatingDate={profile?.starsMyPendingRatingDate}
                ownerName={fullName}
                isSelf
                onOpenStars={onOpenStars}
              />
              <p className="luna-tg-label text-center text-[13.5px] font-normal">
                в сети
              </p>
            </div>
          </div>
          {!editing && (
            <div className="relative z-10 mt-4 grid w-full max-w-[420px] grid-cols-3 gap-2 px-1">
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => {
                  triggerHaptic('light');
                  setAvatarMenuOpen(true);
                }}
                className="apple-button luna-tg-card flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-[26px] px-2 py-2.5 text-[#F5F5F7] transition-colors hover:bg-white/[0.12] disabled:opacity-60 cursor-pointer"
              >
                {uploadingAvatar ? (
                  <Loader2 className="h-[20px] w-[20px] animate-spin text-[#7DD3FC]" />
                ) : (
                  <Camera className="h-[20px] w-[20px]" strokeWidth={1.9} />
                )}
                <span className="truncate text-[11.5px] font-medium leading-tight">
                  Выбрать фото
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setEditing(true);
                }}
                className="apple-button luna-tg-card flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-[26px] px-2 py-2.5 text-[#F5F5F7] transition-colors hover:bg-white/[0.12] cursor-pointer"
              >
                <Pencil className="h-[20px] w-[20px]" strokeWidth={1.9} />
                <span className="truncate text-[11.5px] font-medium leading-tight">
                  Изменить
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  if (onOpenSettings) {
                    onOpenSettings();
                  } else {
                    onBack();
                  }
                }}
                className="apple-button luna-tg-card flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-[26px] px-2 py-2.5 text-[#F5F5F7] transition-colors hover:bg-white/[0.12] cursor-pointer"
              >
                <Settings className="h-[20px] w-[20px]" strokeWidth={1.9} />
                <span className="truncate text-[11.5px] font-medium leading-tight">
                  Настройки
                </span>
              </button>
            </div>
          )}
          {accountId && !editing && (
            <div className="relative z-10 flex w-full flex-col items-center">
              <ProfileMusicSection
                userId={accountId}
                ownerName={fullName}
                isSelf
                onForwardTrack={onForwardTrack}
                onNotify={onNotify}
              />
            </div>
          )}
        </div>

        {editing && (
          <ProfileEditForm
            initialFirstName={firstName}
            initialLastName={lastName}
            initialUsername={username ?? ''}
            initialAbout={bio ?? ''}
            initialBirthday={profile?.birthday}
            initialPersonalChannelId={profile?.personalChannel?.id ?? ''}
            initialPersonalChannel={profile?.personalChannel}
            initialProfileColorId={profile?.profileColorId}
            initialEmojiStatusDocId={profile?.emojiStatusDocId}
            isPremium={Boolean(profile?.isPremium)}
            onCancel={() => setEditing(false)}
            onNotify={onNotify}
            onExtrasUpdated={(extras) => {
              extrasMutationSeqRef.current += 1;
              const patch = {
                ...(extras.personalChannel !== undefined
                  ? {personalChannel: extras.personalChannel ?? undefined}
                  : {}),
                ...(extras.profileColorId !== undefined
                  ? {profileColorId: extras.profileColorId ?? undefined}
                  : {}),
                ...(extras.emojiStatusDocId !== undefined
                  ? {emojiStatusDocId: extras.emojiStatusDocId ?? undefined}
                  : {}),
              };
              telegramService.patchCachedFullProfile('me', patch);
              setProfile((prev) => (prev ? {...prev, ...patch} : prev));
            }}
            onSaved={(updated) => {
              setProfile((prev) =>
                prev
                  ? {
                      ...prev,
                      firstName: updated.firstName,
                      lastName: updated.lastName,
                      username: updated.username || undefined,
                      bio: updated.about || undefined,
                      birthday: updated.birthday,
                    }
                  : prev
              );
              setEditing(false);
              onProfileUpdated?.(updated);
            }}
          />
        )}

        {!editing && (
          <>
            {/* Telegram-style Personal Channel Card */}
            {profile?.personalChannel && (
              <TelegramPersonalChannelCard
                channel={profile.personalChannel}
                onOpen={(ch) => {
                  if (ch.username && onOpenUsername) {
                    onOpenUsername(ch.username);
                  } else if (onOpenProfile) {
                    onOpenProfile(ch.id, ch.title);
                  }
                }}
                className="mt-5"
              />
            )}

            {/* Telegram-style Grouped Info Card */}
            <TelegramProfileInfoCard
              phone={phone}
              username={username}
              birthday={profile?.birthday}
              bio={bio}
              accountId={accountId}
              displayName={fullName}
              copiedField={copiedField}
              onCopy={handleCopy}
              onOpenUsername={onOpenUsername}
              onOpenPhone={onOpenPhone}
              onNotify={onNotify}
              className={profile?.personalChannel ? 'mt-3.5' : 'mt-5'}
            />

            {/* Stars row card */}
            <div className="mt-3">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onOpenStars?.(starsBalance ?? undefined);
                }}
                aria-label="Открыть Звёзды"
                className="luna-tg-card tap-bounce flex h-[48px] w-full items-center justify-between gap-3 rounded-[20px] px-4 text-left transition-colors cursor-pointer"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center">
                    <svg
                      viewBox="0 0 24 24"
                      className="h-[21px] w-[21px] drop-shadow-[0_2px_6px_rgba(245,158,11,0.42)]"
                      fill="none"
                      aria-hidden="true"
                    >
                      <defs>
                        <linearGradient id="luna-profile-star-gold" x1="4" y1="2" x2="20" y2="22" gradientUnits="userSpaceOnUse">
                          <stop offset="0%" stopColor="#FFF08A" />
                          <stop offset="48%" stopColor="#FBBF24" />
                          <stop offset="100%" stopColor="#D97706" />
                        </linearGradient>
                        <linearGradient id="luna-profile-star-sheen" x1="7" y1="3" x2="15" y2="12" gradientUnits="userSpaceOnUse">
                          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.65" />
                          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
                        </linearGradient>
                      </defs>
                      <path
                        d="M12 2.4c.56 0 1.07.31 1.32.81l2.23 4.52c.1.2.29.34.51.37l4.99.72c.55.08 1.01.47 1.18 1 .17.53.03 1.12-.37 1.5l-3.61 3.52c-.16.16-.23.38-.19.6l.85 4.97c.09.55-.13 1.11-.58 1.44-.46.33-1.06.37-1.56.11l-4.46-2.34a.68.68 0 0 0-.64 0l-4.46 2.34c-.5.26-1.1.22-1.56-.11a1.47 1.47 0 0 1-.58-1.44l.85-4.97a.68.68 0 0 0-.19-.6L2.14 11.32a1.47 1.47 0 0 1-.37-1.5c.17-.53.63-.92 1.18-1l4.99-.72c.22-.03.41-.17.51-.37l2.23-4.52c.25-.5.76-.81 1.32-.81Z"
                        fill="url(#luna-profile-star-gold)"
                      />
                      <path
                        d="M12 3.3c.21 0 .4.12.5.31l2.06 4.18c.18.36.52.61.92.67l.26.04-7.9 4.99c-.4.25-.92.04-1.03-.42l-.26-1.07-3.68-1.11a.6.6 0 0 1 .27-1.15l4.61-.67c.4-.06.74-.31.92-.67l2.06-4.18c.1-.19.29-.31.5-.31Z"
                        fill="url(#luna-profile-star-sheen)"
                      />
                    </svg>
                  </span>
                  <span className="luna-tg-value truncate text-[15px] font-medium">
                    Звёзды
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="font-mono-num text-[14.5px] font-semibold text-[#FDE68A]">
                    {starsBalance === null ? '…' : starsBalance.toLocaleString('ru-RU')}
                  </span>
                  <ChevronRight className="luna-tg-label h-4 w-4" />
                </div>
              </button>
            </div>

            {/* Telegram-style rounded tab bar: Подарки | Публикации | Архив публикаций */}
            <div className="mt-4">
              <div className="mb-3.5">
                <div
                  role="tablist"
                  aria-label="Разделы профиля"
                  className="luna-tg-card flex w-full items-center gap-1 overflow-x-auto rounded-[20px] p-1.5 tg-no-scrollbar"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={profileTab === 'gifts'}
                    onClick={() => {
                      triggerHaptic('selection');
                      setProfileTab('gifts');
                    }}
                    className={`luna-profile-tab inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium cursor-pointer ${
                      profileTab === 'gifts' ? 'is-active' : ''
                    }`}
                  >
                    <span>Подарки</span>
                    {regularGifts.length > 0 && (
                      <span className="inline-flex items-center -space-x-1">
                        {regularGifts.slice(0, 3).map((g) => (
                          <span
                            key={g.id}
                            className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center overflow-hidden rounded-full"
                          >
                            <StarGiftMedia
                              docKey={g.stickerDocKey}
                              imageUrl={g.imageUrl}
                              isVideoSticker={g.isVideoSticker}
                              isTgsSticker={g.isTgsSticker}
                              alt=""
                              animateTgs={false}
                              className="h-[18px] w-[18px] object-contain drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]"
                            />
                          </span>
                        ))}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={profileTab === 'pinned'}
                    onClick={() => {
                      triggerHaptic('selection');
                      setProfileTab('pinned');
                    }}
                    className={`luna-profile-tab inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium cursor-pointer ${
                      profileTab === 'pinned' ? 'is-active' : ''
                    }`}
                  >
                    <span>Публикации</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={profileTab === 'archive'}
                    onClick={() => {
                      triggerHaptic('selection');
                      setProfileTab('archive');
                    }}
                    className={`luna-profile-tab inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium cursor-pointer ${
                      profileTab === 'archive' ? 'is-active' : ''
                    }`}
                  >
                    <span>Архив публикаций</span>
                  </button>
                </div>
              </div>

              {profileTab !== 'gifts' ? (
                activeAccountId ? (
                  <ProfilePublicationsSection
                    peerId={activeAccountId}
                    peerName={fullName}
                    isSelf
                    isPremium={Boolean(profile?.isPremium)}
                    controlledTab={profileTab}
                    onOpenStoryGroup={onOpenStoryGroup}
                    onNotify={onNotify}
                    onStoryPublished={() => {
                      const c = telegramService.getRawClient();
                      if (c && activeAccountId) {
                        void fetchPeerActiveStories(c, activeAccountId, storyFallbackName).then(
                          (group) => setActiveStoryGroup(group)
                        );
                      }
                    }}
                  />
                ) : null
              ) : loading ? (
                <div className="glass-subcard flex items-center justify-center gap-2 rounded-2xl py-10 text-xs text-[#9CA3AF]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#7DD3FC]" />
                  <span>Загрузка подарков…</span>
                </div>
              ) : regularGifts.length === 0 ? (
                <div className="luna-profile-glass glass-subcard flex flex-col items-center justify-center rounded-2xl px-4 py-8 text-center">
                  <div className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-2xl border border-white/[0.1] bg-white/[0.05] text-[#9CA3AF]">
                    <Gift className="h-5 w-5" />
                  </div>
                  <p className="text-[13px] font-medium text-[#E5E7EB]">
                    В профиле пока нет подарков
                  </p>
                  <p className="mt-1 text-[11px] text-[#9CA3AF]">
                    Полученные звёздные подарки появятся здесь
                  </p>
                </div>
              ) : (
                <div>
                  <div className="grid grid-cols-3 gap-2.5">
                    {displayedGifts.map((gift) => (
                      <button
                        key={gift.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setSelectedGift(gift);
                        }}
                        className="luna-profile-glass glass-subcard tap-bounce relative flex flex-col items-center justify-between overflow-hidden rounded-2xl p-2.5 text-center transition-transform active:scale-[0.97] cursor-pointer"
                      >
                        {gift.unsaved && (
                          <span
                            title="Скрыт с профиля"
                            aria-label="Скрыт с профиля"
                            className="absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/55 text-[#D1D5DB] backdrop-blur-sm"
                          >
                            <EyeOff className="h-3 w-3" />
                          </span>
                        )}

                        <div className="mt-1 flex h-14 w-14 items-center justify-center">
                          <StarGiftMedia
                            docKey={gift.stickerDocKey}
                            imageUrl={gift.imageUrl}
                            isVideoSticker={gift.isVideoSticker}
                            isTgsSticker={gift.isTgsSticker}
                            alt={isHiddenGiftTitle(gift.title) ? '' : gift.title}
                            animateTgs={false}
                            className="h-14 w-14 object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.45)]"
                          />
                        </div>

                        {!isHiddenGiftTitle(gift.title) && (
                          <div className="mt-1.5 w-full truncate text-[11px] font-medium text-[#F3F4F6] drop-shadow-sm">
                            {gift.title}
                          </div>
                        )}

                        <div className="mt-1 inline-flex items-center gap-0.5 rounded-full border border-white/[0.16] bg-black/35 px-1.5 py-0.5 font-mono-num text-[10px] text-[#F5F5F7]">
                          <span>⭐</span>
                          <span>{gift.stars}</span>
                        </div>
                      </button>
                    ))}
                  </div>

                  {showExpandGiftsButton && (
                    <button
                      type="button"
                      disabled={loadingMoreGifts}
                      onClick={() => {
                        void handleExpandAllGifts();
                      }}
                      className="luna-profile-glass tap-bounce mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-2xl text-[13px] font-medium text-[#F3F4F6] disabled:opacity-60 cursor-pointer"
                    >
                      {loadingMoreGifts ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin text-[#7DD3FC]" />
                          <span>Загрузка подарков…</span>
                        </>
                      ) : (
                        <span>
                          {remainingGiftsCount > 0
                            ? `Смотреть остальные (${remainingGiftsCount})`
                            : 'Смотреть остальные'}
                        </span>
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        )}
        </div>
      </div>

      {/* Gift Details Modal (rendered in body portal with maximum layer) */}
      {selectedGift &&
        typeof document !== 'undefined' &&
        ReactDOM.createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center overflow-hidden bg-black/75 p-4 backdrop-blur-sm animate-backdrop-in touch-none"
            onClick={handleCloseGiftModal}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={isHiddenGiftTitle(selectedGift.title) ? 'Подарок' : selectedGift.title}
              className="glass-card max-h-[90vh] w-full max-w-xs overflow-y-auto overscroll-contain rounded-3xl p-5 animate-modal-in touch-auto tg-scroll"
              onClick={(e) => {
                e.stopPropagation();
                if (giftMenuOpen) setGiftMenuOpen(false);
              }}
            >
              <div className="relative flex items-start justify-between">
                <button
                  type="button"
                  disabled={
                    convertingGiftId === selectedGift.id ||
                    deletingGiftId === selectedGift.id
                  }
                  onClick={handleCloseGiftModal}
                  aria-label="Закрыть"
                  className="dark-glass-btn tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full disabled:opacity-50 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
                <div className="relative flex h-28 w-28 items-center justify-center rounded-3xl border border-white/20 bg-white/[0.07] p-2.5 text-5xl shadow-[0_12px_32px_rgba(0,0,0,0.45)]">
                  <StarGiftMedia
                    docKey={selectedGift.stickerDocKey}
                    imageUrl={selectedGift.imageUrl}
                    isVideoSticker={selectedGift.isVideoSticker}
                    isTgsSticker={selectedGift.isTgsSticker}
                    alt={isHiddenGiftTitle(selectedGift.title) ? '' : selectedGift.title}
                    animateTgs={false}
                    className="h-full w-full object-contain drop-shadow-[0_6px_16px_rgba(0,0,0,0.5)]"
                  />
                </div>
                {Boolean(selectedGift.msgId) || Boolean(selectedGift.savedId) ? (
                  <div className="relative">
                    <button
                      type="button"
                      disabled={
                        convertingGiftId === selectedGift.id ||
                        deletingGiftId === selectedGift.id
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        triggerHaptic('selection');
                        setGiftMenuOpen((prev) => !prev);
                      }}
                      aria-label="Меню подарка"
                      aria-expanded={giftMenuOpen}
                      className="dark-glass-btn tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full disabled:opacity-50 cursor-pointer"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>

                    {giftMenuOpen && (
                      <div
                        role="menu"
                        onClick={(e) => e.stopPropagation()}
                        className="glass-popover absolute right-0 top-11 z-30 w-52 overflow-hidden rounded-2xl border border-white/[0.12] p-1.5 shadow-2xl animate-menu-in"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          disabled={
                            togglingSaveGiftId === selectedGift.id ||
                            convertingGiftId === selectedGift.id ||
                            deletingGiftId === selectedGift.id
                          }
                          onClick={() => {
                            setGiftMenuOpen(false);
                            void handleToggleGiftVisibility(selectedGift);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-[#E5E7EB] transition-colors hover:bg-white/[0.08] disabled:opacity-50 cursor-pointer"
                        >
                          {togglingSaveGiftId === selectedGift.id ? (
                            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                          ) : selectedGift.unsaved ? (
                            <Eye className="h-4 w-4 shrink-0 text-[#22C55E]" />
                          ) : (
                            <EyeOff className="h-4 w-4 shrink-0 text-[#9CA3AF]" />
                          )}
                          <span>
                            {selectedGift.unsaved
                              ? 'Показать в профиле'
                              : 'Скрыть из профиля'}
                          </span>
                        </button>

                        <div className="my-1 h-px bg-white/[0.08]" />

                        <button
                          type="button"
                          role="menuitem"
                          disabled={
                            togglingSaveGiftId === selectedGift.id ||
                            convertingGiftId === selectedGift.id ||
                            deletingGiftId === selectedGift.id
                          }
                          onClick={() => {
                            triggerHaptic('light');
                            setGiftMenuOpen(false);
                            setConfirmDeleteGift(null);
                            setConfirmPermanentDeleteGift(selectedGift);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-rose-400 transition-colors hover:bg-rose-500/15 disabled:opacity-50 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4 shrink-0" />
                          <span>Удалить подарок</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="h-9 w-9 shrink-0" />
                )}
              </div>

              {!isHiddenGiftTitle(selectedGift.title) && (
                <h4 className="mt-3 text-center text-[16px] font-semibold text-[#F3F4F6]">
                  {selectedGift.title}
                </h4>
              )}

              {selectedGift.message && (
                <div className="mt-3 rounded-2xl border border-white/[0.1] bg-white/[0.05] px-3.5 py-2.5 text-center text-[13px] leading-relaxed text-[#E5E7EB]">
                  «{selectedGift.message}»
                </div>
              )}

              <div className="mt-4 space-y-2 text-[12.5px]">

                {selectedGift.fromId && !selectedGift.nameHidden ? (
                  <button
                    type="button"
                    onClick={() => {
                      const senderId = selectedGift.fromId!;
                      const senderName = selectedGift.fromName;
                      triggerHaptic('light');
                      handleCloseGiftModal();
                      void (async () => {
                        await telegramService.prefetchEntity(senderId);
                        onOpenProfile?.(senderId, senderName);
                      })();
                    }}
                    className="glass-subcard tap-bounce flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition-colors hover:bg-white/[0.08] active:bg-white/[0.12] cursor-pointer"
                  >
                    <span className="flex shrink-0 items-center gap-1.5 text-[#9CA3AF]">
                      <UserIcon className="h-3.5 w-3.5" />
                      От кого
                    </span>
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="relative inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/[0.12]">
                        {selectedGiftSenderAvatar ? (
                          <img
                            src={selectedGiftSenderAvatar}
                            alt=""
                            className="absolute inset-0 block h-full w-full rounded-full object-cover object-center"
                          />
                        ) : (
                          <UserIcon className="h-3.5 w-3.5 text-white/75" />
                        )}
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/25"
                        />
                      </span>
                      <span className="truncate font-medium text-[#7DD3FC]">
                        {selectedGift.fromName || `ID ${selectedGift.fromId}`}
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]/80" />
                    </span>
                  </button>
                ) : (
                  <div className="glass-subcard flex items-center justify-between gap-2 rounded-xl px-3 py-2">
                    <span className="flex items-center gap-1.5 text-[#9CA3AF]">
                      <UserIcon className="h-3.5 w-3.5" />
                      От кого
                    </span>
                    <span className="inline-flex items-center gap-1.5 truncate font-medium text-[#9CA3AF]">
                      <Ghost className="h-3.5 w-3.5 shrink-0 text-[#9CA3AF]" />
                      <span className="truncate">Скрытый отправитель</span>
                    </span>
                  </div>
                )}

                <div className="glass-subcard flex items-center justify-between gap-2 rounded-xl px-3 py-2">
                  <span className="flex items-center gap-1.5 text-[#9CA3AF]">
                    <Calendar className="h-3.5 w-3.5" />
                    Дата
                  </span>
                  <span className="font-medium text-[#F3F4F6]">
                    {formatGiftDate(selectedGift.date)}
                  </span>
                </div>

                <div className="glass-subcard flex items-center justify-between gap-2 rounded-xl px-3 py-2">
                  <span className="flex items-center gap-1.5 text-[#9CA3AF]">
                    <Star className="h-3.5 w-3.5 text-amber-300" />
                    Стоимость
                  </span>
                  <span className="font-mono-num font-medium text-[#F3F4F6]">
                    {selectedGift.stars > 0
                      ? `⭐ ${selectedGift.stars}`
                      : 'Коллекционный'}
                  </span>
                </div>

                {(Boolean(selectedGift.msgId) || Boolean(selectedGift.savedId)) && (
                  <div className="glass-subcard flex items-center justify-between gap-2 rounded-xl px-3 py-2">
                    <span className="flex items-center gap-1.5 text-[#9CA3AF]">
                      {selectedGift.unsaved ? (
                        <EyeOff className="h-3.5 w-3.5 text-[#9CA3AF]" />
                      ) : (
                        <Eye className="h-3.5 w-3.5 text-[#22C55E]" />
                      )}
                      В профиле
                    </span>
                    <span
                      className={`font-medium ${
                        selectedGift.unsaved ? 'text-[#9CA3AF]' : 'text-[#22C55E]'
                      }`}
                    >
                      {selectedGift.unsaved ? 'Скрыт с профиля' : 'Отображается'}
                    </span>
                  </div>
                )}
              </div>

              {/* Own Gift Management Actions (Telegram-FOSS GiftSheet / StarGiftSheet logic) */}
              {(Boolean(selectedGift.msgId) || Boolean(selectedGift.savedId)) &&
                (confirmPermanentDeleteGift?.id === selectedGift.id ? (
                  <div className="mt-3 rounded-2xl border border-rose-400/30 bg-rose-500/10 p-3 text-center">
                    <p className="text-[12.5px] font-medium text-rose-100">
                      Вы уверены, что хотите навсегда удалить этот подарок?
                    </p>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={deletingGiftId === selectedGift.id}
                        onClick={() => setConfirmPermanentDeleteGift(null)}
                        className="dark-glass-btn tap-bounce flex min-h-[42px] items-center justify-center rounded-xl text-[12.5px] font-medium text-[#E5E7EB] disabled:opacity-50 cursor-pointer"
                      >
                        Отмена
                      </button>
                      <button
                        type="button"
                        disabled={deletingGiftId === selectedGift.id}
                        onClick={() =>
                          void handleConfirmPermanentDeleteGift(selectedGift)
                        }
                        className="tap-bounce flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/25 text-[12.5px] font-semibold text-rose-100 active:bg-rose-500/35 disabled:opacity-50 cursor-pointer"
                      >
                        {deletingGiftId === selectedGift.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <span>Удалить</span>
                        )}
                      </button>
                    </div>
                  </div>
                ) : confirmDeleteGift?.id === selectedGift.id &&
                  canConvertGiftToStars(selectedGift) ? (
                  <div className="mt-3 rounded-2xl border border-rose-400/30 bg-rose-500/10 p-3 text-center">
                    <p className="text-[12.5px] font-medium text-rose-100">
                      Обменять подарок на звёзды?
                    </p>
                    <p className="mt-1 text-[11.5px] leading-snug text-rose-200/80">
                      Он будет безвозвратно конвертирован в{' '}
                      <span className="font-mono-num font-semibold text-amber-200">
                        {selectedGift.convertStars} ⭐
                      </span>{' '}
                      на ваш баланс.
                    </p>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={convertingGiftId === selectedGift.id}
                        onClick={() => setConfirmDeleteGift(null)}
                        className="dark-glass-btn tap-bounce flex min-h-[42px] items-center justify-center rounded-xl text-[12.5px] font-medium text-[#E5E7EB] disabled:opacity-50 cursor-pointer"
                      >
                        Отмена
                      </button>
                      <button
                        type="button"
                        disabled={convertingGiftId === selectedGift.id}
                        onClick={() => void handleConfirmConvertGift(selectedGift)}
                        className="tap-bounce flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/25 text-[12.5px] font-semibold text-rose-100 active:bg-rose-500/35 disabled:opacity-50 cursor-pointer"
                      >
                        {convertingGiftId === selectedGift.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <span>Обменять</span>
                        )}
                      </button>
                    </div>
                  </div>
                ) : (
                  canConvertGiftToStars(selectedGift) && (
                    <div className="mt-3 space-y-2">
                      <button
                        type="button"
                        disabled={
                          togglingSaveGiftId === selectedGift.id ||
                          convertingGiftId === selectedGift.id ||
                          deletingGiftId === selectedGift.id
                        }
                        onClick={() => {
                          triggerHaptic('light');
                          setConfirmPermanentDeleteGift(null);
                          setConfirmDeleteGift(selectedGift);
                        }}
                        className="tap-bounce flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-amber-400/25 bg-amber-500/10 text-[13px] font-medium text-amber-200 transition-colors active:bg-amber-500/20 disabled:opacity-50 cursor-pointer"
                      >
                        <Star className="h-4 w-4" />
                        <span>
                          Обменять на {selectedGift.convertStars} звёзд
                        </span>
                      </button>
                    </div>
                  )
                ))}

              <button
                type="button"
                disabled={
                  convertingGiftId === selectedGift.id ||
                  deletingGiftId === selectedGift.id
                }
                onClick={handleCloseGiftModal}
                className="dark-glass-btn tap-bounce mt-2.5 flex min-h-[44px] w-full items-center justify-center rounded-2xl text-sm font-medium disabled:opacity-50 cursor-pointer"
              >
                Закрыть
              </button>
            </div>
          </div>,
          document.body
        )}
      <AvatarCropModal
        open={Boolean(avatarCropFile)}
        file={avatarCropFile}
        title="Фото профиля"
        onCancel={() => setAvatarCropFile(null)}
        onConfirm={(croppedFile, previewUrl) => {
          void handleConfirmAvatarCrop(croppedFile, previewUrl);
        }}
      />
    </aside>
  );
};
