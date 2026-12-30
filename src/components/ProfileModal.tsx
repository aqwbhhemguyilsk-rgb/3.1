
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AudioLines,
  Ban,
  Bell,
  BellOff,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Copy,
  Loader2,
  LogIn,
  LogOut,
  MessageCircle,
  MoreHorizontal,
  MoreVertical,
  Pencil,
  Phone,
  QrCode,
  Radio,
  ScanSearch,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Snowflake,
  Star,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {FullProfileInfo, SavedAccount, StarGiftItem} from '../types/telegram';
import {
  getChatNotifyMuted,
  parseUserStatus,
  setChatNotifyMute,
  telegramService,
} from '../services/telegramClient';
import {
  fetchChannelStarsBalance,
  fetchGroupAdminOverview,
  type GroupAdminOverview,
} from '../services/groupAdminService';
import {
  getCachedStarGifts,
  hasStickerDocsForGifts,
  isStarGiftsCacheFresh,
  setCachedStarGifts,
} from '../services/starGiftDocRegistry';
import {useSnowEnabled} from '../utils/snowSettings';
import {AccountSwitcher} from './AccountSwitcher';
import {Avatar} from './Avatar';
import {AvatarCropModal} from './AvatarCropModal';
import {BioTextRenderer} from './BioTextRenderer';
import {
  formatSubscribersRu,
  TelegramPersonalChannelCard,
  TelegramProfileInfoCard,
  UsernameQrModal,
} from './TelegramProfileCards';
import {ProfileMusicSection} from './ProfileMusicSection';
import {ProfileEditForm} from './ProfileEditForm';
import {ProfileSharedTabs} from './ProfileSharedTabs';
import {ProfilePublicationsSection} from './ProfilePublicationsSection';
import {StorySegmentedRing} from './StoriesBar';
import {StarsRatingBadge} from './StarsRatingBadge';
import type {ProfileTrackItem} from '../services/profileMusicService';
import {
  fetchPeerActiveStories,
  getCachedStoryGroup,
  subscribePeerStoryUpdates,
  type StoryPeerGroup,
} from '../services/storiesService';
import {AvatarMediaMenu} from './AvatarMediaMenu';
import {GroupAdminModal, type AdminPage} from './GroupAdminModal';
import {GroupCallOverlay} from './GroupCallOverlay';
import {VideoAvatarEditorModal} from './VideoAvatarEditorModal';
import {ProfileAnalysisModal} from './ProfileAnalysisModal';
import {recordProfileSnapshot} from '../services/osintService';
import {isVideoAvatarFile} from '../services/videoAvatarEncoder';
import {initAppleButtons} from '../utils/appleButtons';
import {pushBackHandler, triggerHaptic} from '../utils/native';

interface ProfileModalProps {
  targetId: string | 'me' | null;
  fallbackTitle?: string;
  accounts?: SavedAccount[];
  activeAccountId?: string | null;
  maxAccounts?: number;
  switchingAccount?: boolean;
  switchingAccountId?: string | null;
  onClose: () => void;
  onOpenSettings?: () => void;
  onOpenChat?: (id: string, title?: string, isSelf?: boolean) => void;
  onCall?: (id: string, name: string, withVideo?: boolean) => void;
  onAddAccount?: () => void;
  onSwitchAccount?: (accountId: string) => void;
  onRemoveAccount?: (accountId: string) => void;
  onOpenAvatar?: (info: {
    entityId: string;
    title: string;
    imageUrl: string;
    originRect?: {left: number; top: number; width: number; height: number};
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
  onShowMessageInChat?: (peerId: string, messageId: number) => void;
  onForwardMessage?: (peerId: string, messageId: number, label?: string) => void;
  onNotify?: (msg: string) => void;
  blockedIds?: Set<string>;
  onBlockStatusChanged?: (peerId: string, blocked: boolean) => void;
  onContactUpdated?: (info: {
    id: string;
    name: string;
    firstName: string;
    lastName: string;
    isContact: boolean;
  }) => void;
  onOpenStoryGroup?: (
    group: StoryPeerGroup,
    storyIndex: number,
    isActive?: boolean
  ) => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  targetId,
  fallbackTitle,
  accounts = [],
  activeAccountId = null,
  maxAccounts = 5,
  switchingAccount = false,
  switchingAccountId = null,
  onClose,
  onOpenChat,
  onCall,
  onAddAccount,
  onSwitchAccount,
  onRemoveAccount,
  onOpenAvatar,
  onOpenUsername,
  onOpenPhone,
  onOpenProfile,
  onForwardTrack,
  onProfileUpdated,
  onAvatarUpdated,
  onOpenSettings,
  onShowMessageInChat,
  onForwardMessage,
  onNotify,
  blockedIds,
  onBlockStatusChanged,
  onContactUpdated,
  onOpenStoryGroup,
}) => {
  // All React hooks strictly at top level BEFORE any conditional returns
  const [snowEnabled, , toggleSnow] = useSnowEnabled();
  const [profile, setProfile] = useState<FullProfileInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const [avatarCropFile, setAvatarCropFile] = useState<File | null>(null);
  const [videoEditorState, setVideoEditorState] = useState<{
    open: boolean;
    file: File | null;
    mode: 'edit' | 'camera';
  }>({open: false, file: null, mode: 'edit'});
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [gifts, setGifts] = useState<StarGiftItem[]>([]);
  const [giftsTotalCount, setGiftsTotalCount] = useState(0);
  const [giftsNextOffset, setGiftsNextOffset] = useState('');
  const [giftsLoading, setGiftsLoading] = useState(false);
  const [giftsLoadingMore, setGiftsLoadingMore] = useState(false);
  const [editing, setEditing] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [confirmBlockOpen, setConfirmBlockOpen] = useState(false);
  const [contactDialogMode, setContactDialogMode] = useState<'add' | 'edit' | null>(null);
  const [contactFirstName, setContactFirstName] = useState('');
  const [contactLastName, setContactLastName] = useState('');
  const [contactBusy, setContactBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [adminModalPage, setAdminModalPage] = useState<AdminPage>('main');
  const [groupCallOpen, setGroupCallOpen] = useState(false);
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [channelOverview, setChannelOverview] = useState<GroupAdminOverview | null>(null);
  const [channelBalance, setChannelBalance] = useState<number | null>(null);
  const [channelMuted, setChannelMuted] = useState(false);
  const [channelMuteBusy, setChannelMuteBusy] = useState(false);
  const [channelQrOpen, setChannelQrOpen] = useState(false);
  const [confirmLeaveChannelOpen, setConfirmLeaveChannelOpen] = useState(false);
  const [channelMembershipBusy, setChannelMembershipBusy] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const avatarTapTimerRef = useRef<number | null>(null);
  const [activeStoryGroup, setActiveStoryGroup] = useState<StoryPeerGroup | null>(null);
  const activeTargetRef = useRef<string | null>(targetId);
  activeTargetRef.current = targetId;
  const onBlockStatusChangedRef = useRef(onBlockStatusChanged);
  onBlockStatusChangedRef.current = onBlockStatusChanged;

  useEffect(() => {
    initAppleButtons();
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      if (avatarTapTimerRef.current !== null) {
        window.clearTimeout(avatarTapTimerRef.current);
        avatarTapTimerRef.current = null;
      }
    };
  }, []);

  // Load and live-sync active stories for the viewed profile (seed from cache immediately)
  const resolvedStoryPeerId = profile
    ? profile.isSelf
      ? telegramService.getMyId() || profile.id
      : profile.id
    : targetId
      ? targetId === 'me'
        ? telegramService.getMyId() || 'me'
        : targetId
      : '';

  useEffect(() => {
    if (avatarTapTimerRef.current !== null) {
      window.clearTimeout(avatarTapTimerRef.current);
      avatarTapTimerRef.current = null;
    }
    if (!targetId || !resolvedStoryPeerId) {
      setActiveStoryGroup(null);
      return;
    }
    setActiveStoryGroup(getCachedStoryGroup(resolvedStoryPeerId));
    const client = telegramService.getRawClient();
    if (!client) return;
    let cancelled = false;
    const syncStories = () => {
      void fetchPeerActiveStories(client, resolvedStoryPeerId, fallbackTitle).then(
        (group) => {
          if (!cancelled) setActiveStoryGroup(group);
        }
      );
    };
    syncStories();
    const unsub = subscribePeerStoryUpdates(client, resolvedStoryPeerId, syncStories);
    return () => {
      cancelled = true;
      unsub();
    };
  }, [targetId, resolvedStoryPeerId, fallbackTitle]);

  const handleOpenActiveStories = useCallback(() => {
    if (!activeStoryGroup || activeStoryGroup.stories.length === 0 || !onOpenStoryGroup) {
      return;
    }
    triggerHaptic('light');
    const firstUnreadIdx = activeStoryGroup.stories.findIndex(
      (s) => s.id > activeStoryGroup.maxReadId
    );
    onOpenStoryGroup(activeStoryGroup, firstUnreadIdx >= 0 ? firstUnreadIdx : 0, true);
  }, [activeStoryGroup, onOpenStoryGroup]);

  const handleAvatarPreview = useCallback(
    (info: {
      entityId: string;
      title: string;
      imageUrl: string;
      originRect?: {left: number; top: number; width: number; height: number};
    }) => {
      const hasStories = Boolean(
        activeStoryGroup && activeStoryGroup.stories.length > 0 && onOpenStoryGroup
      );
      if (!hasStories) {
        onOpenAvatar?.(info);
        return;
      }
      if (avatarTapTimerRef.current !== null) {
        window.clearTimeout(avatarTapTimerRef.current);
        avatarTapTimerRef.current = null;
        handleOpenActiveStories();
        return;
      }
      avatarTapTimerRef.current = window.setTimeout(() => {
        avatarTapTimerRef.current = null;
        onOpenAvatar?.(info);
      }, 260);
    },
    [activeStoryGroup, onOpenStoryGroup, onOpenAvatar, handleOpenActiveStories]
  );

  useEffect(() => {
    if (!targetId) {
      setProfile(null);
      setLoading(false);
      setGifts([]);
      setGiftsTotalCount(0);
      setGiftsNextOffset('');
      setGiftsLoading(false);
      setGiftsLoadingMore(false);
      setEditing(false);
      setConfirmBlockOpen(false);
      setContactDialogMode(null);
      setContactFirstName('');
      setContactLastName('');
      setContactBusy(false);
      setMenuOpen(false);
      setBlockBusy(false);
      setChannelOverview(null);
      setChannelBalance(null);
      setChannelMuted(false);
      setChannelQrOpen(false);
      setAdminModalPage('main');
      return;
    }
    let cancelled = false;
    const cachedProfile = telegramService.getCachedFullProfile(targetId);
    setEditing(false);
    setConfirmBlockOpen(false);
    setContactDialogMode(null);
    setContactFirstName('');
    setContactLastName('');
    setContactBusy(false);
    setMenuOpen(false);
    setBlockBusy(false);
    setChannelOverview(null);
    setChannelBalance(null);
    setChannelMuted(false);
    setChannelQrOpen(false);
    setAdminModalPage('main');
    setProfile(cachedProfile);
    setLoading(!cachedProfile);
    const initialPeerKey =
      cachedProfile && cachedProfile.isUser && !cachedProfile.isBot
        ? cachedProfile.isSelf
          ? 'me'
          : cachedProfile.id
        : targetId;
    const initialCachedGifts = getCachedStarGifts(initialPeerKey);
    if (initialCachedGifts) {
      setGifts(initialCachedGifts.items);
      setGiftsTotalCount(initialCachedGifts.totalCount);
      setGiftsNextOffset(initialCachedGifts.nextOffset);
    } else {
      setGifts([]);
      setGiftsTotalCount(0);
      setGiftsNextOffset('');
    }
    setGiftsLoadingMore(false);

    let giftsStarted = false;
    const startGiftsFetch = (peerKey: string) => {
      if (giftsStarted) return;
      giftsStarted = true;
      const existing = getCachedStarGifts(peerKey);
      if (existing) {
        setGifts(existing.items);
        setGiftsTotalCount(existing.totalCount);
        setGiftsNextOffset(existing.nextOffset);
        if (
          isStarGiftsCacheFresh(existing) &&
          hasStickerDocsForGifts(existing.items.slice(0, 6))
        ) {
          setGiftsLoading(false);
          return;
        }
      }
      setGiftsLoading(!existing);
      void telegramService
        .getSavedStarGiftsPageForPeer(peerKey, '', 6)
        .then((page) => {
          if (cancelled) return;
          if (existing && existing.items.length > page.items.length) {
            const freshById = new Map(page.items.map((g) => [g.id, g]));
            const merged = [
              ...page.items,
              ...existing.items.filter((g) => !freshById.has(g.id)),
            ];
            const total = Math.max(page.totalCount, existing.totalCount, merged.length);
            const nextOffset = existing.nextOffset;
            setGifts(merged);
            setGiftsTotalCount(total);
            setGiftsNextOffset(nextOffset);
            setCachedStarGifts(peerKey, {items: merged, totalCount: total, nextOffset});
          } else {
            setGifts(page.items);
            setGiftsTotalCount(page.totalCount);
            setGiftsNextOffset(page.nextOffset);
            setCachedStarGifts(peerKey, page);
          }
        })
        .finally(() => {
          if (!cancelled) setGiftsLoading(false);
        });
    };

    if (cachedProfile && cachedProfile.isUser && !cachedProfile.isBot) {
      startGiftsFetch(cachedProfile.isSelf ? 'me' : cachedProfile.id);
    } else {
      setGiftsLoading(false);
    }

    const isLikelyUser = targetId === 'me' || !targetId.startsWith('-');
    let photoPrefetchTimer: number | null = null;
    if (isLikelyUser) {
      const photoKey = targetId;
      photoPrefetchTimer = window.setTimeout(() => {
        if (cancelled) return;
        const cachedPhotos = telegramService.getCachedUserProfilePhotos(photoKey);
        if (cachedPhotos?.[0]?.isVideo && cachedPhotos[0].photo && !cachedPhotos[0].videoUrl) {
          void telegramService.downloadProfileVideoById(cachedPhotos[0].photo, 'high');
        }
        void telegramService.getUserProfilePhotos(photoKey).then((list) => {
          if (cancelled) return;
          const primary = list[0];
          if (primary?.isVideo && primary.photo && !primary.videoUrl) {
            void telegramService.downloadProfileVideoById(primary.photo, 'high');
          }
        });
      }, 240);
    }

    telegramService
      .getFullProfile(targetId)
      .then((info) => {
        if (cancelled) return;
        if (info) {
          setProfile(info);
          if (info.isUser && !info.isSelf && typeof info.blocked === 'boolean') {
            onBlockStatusChangedRef.current?.(info.id, info.blocked);
          }
          if (info.isUser && !info.isBot) {
            startGiftsFetch(info.isSelf ? 'me' : info.id);
          }
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      if (photoPrefetchTimer !== null) {
        window.clearTimeout(photoPrefetchTimer);
      }
    };
  }, [targetId]);

  useEffect(() => {
    if (!targetId || (!profile?.isChannel && !profile?.isGroup)) return;
    const client = telegramService.getRawClient();
    if (!client) return;
    let cancelled = false;

    if (profile.isChannel) {
      void getChatNotifyMuted(client, profile.id).then((muted) => {
        if (!cancelled) setChannelMuted(muted);
      });
    }

    void fetchGroupAdminOverview(client, profile.id)
      .then((ov) => {
        if (cancelled) return;
        setChannelOverview(ov);
        if (profile.isChannel && ov.canManage) {
          void fetchChannelStarsBalance(client, profile.id)
            .then((info) => {
              if (cancelled) return;
              info.entities.forEach((e) => telegramService.registerEntity(e.id, e.entity));
              setChannelBalance(info.balance);
            })
            .catch(() => {});
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [targetId, profile?.id, profile?.isChannel, profile?.isGroup]);

  const handleLoadAllGifts = () => {
    if (!profile || !giftsNextOffset || giftsLoadingMore) return;
    const requestedTarget = targetId;
    const peerKey = profile.isSelf ? 'me' : profile.id;
    const currentOffset = giftsNextOffset;
    setGiftsLoadingMore(true);
    void telegramService
      .getSavedStarGiftsPageForPeer(peerKey, currentOffset, 12, gifts.length)
      .then((res) => {
        if (activeTargetRef.current !== requestedTarget) return;
        let appendedCount = 0;
        let nextMerged: StarGiftItem[] = [];
        let nextTotal = 0;
        setGifts((prev) => {
          const seenIds = new Set(prev.map((g) => g.id));
          const appended = res.items.filter((g) => !seenIds.has(g.id));
          appendedCount = appended.length;
          const merged = [...prev, ...appended];
          nextMerged = merged;
          nextTotal = Math.max(res.totalCount ?? 0, giftsTotalCount, merged.length);
          setGiftsTotalCount((prevTotal) =>
            Math.max(res.totalCount ?? 0, prevTotal, merged.length)
          );
          return merged;
        });
        const next =
          res.nextOffset && res.nextOffset !== currentOffset && appendedCount > 0
            ? res.nextOffset
            : '';
        setGiftsNextOffset(next);
        setCachedStarGifts(peerKey, {
          items: nextMerged,
          totalCount: nextTotal,
          nextOffset: next,
        });
      })
      .finally(() => {
        if (activeTargetRef.current === requestedTarget) {
          setGiftsLoadingMore(false);
        }
      });
  };

  const profileBackRefs = useRef({
    adminModalOpen,
    groupCallOpen,
    channelQrOpen,
    confirmLeaveChannelOpen,
    channelMembershipBusy,
    contactDialogMode,
    contactBusy,
    confirmBlockOpen,
    menuOpen,
    editing,
    onClose,
  });
  profileBackRefs.current = {
    adminModalOpen,
    groupCallOpen,
    channelQrOpen,
    confirmLeaveChannelOpen,
    channelMembershipBusy,
    contactDialogMode,
    contactBusy,
    confirmBlockOpen,
    menuOpen,
    editing,
    onClose,
  };

  useEffect(() => {
    if (!targetId) return;
    const handleBack = () => {
      const r = profileBackRefs.current;
      // Child portals handle their own back/close; do not swallow or close parent profile.
      if (r.adminModalOpen || r.groupCallOpen || r.channelQrOpen) {
        return false;
      }
      if (r.confirmLeaveChannelOpen) {
        if (!r.channelMembershipBusy) setConfirmLeaveChannelOpen(false);
        return true;
      }
      if (r.contactDialogMode) {
        if (!r.contactBusy) setContactDialogMode(null);
        return true;
      }
      if (r.confirmBlockOpen) {
        setConfirmBlockOpen(false);
        return true;
      }
      if (r.menuOpen) {
        setMenuOpen(false);
        return true;
      }
      if (r.editing) {
        setEditing(false);
        return true;
      }
      r.onClose();
      return true;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const r = profileBackRefs.current;
        if (r.adminModalOpen || r.groupCallOpen || r.channelQrOpen) return;
        handleBack();
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (menuOpen && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onMouseDown);
    const removeBack = pushBackHandler(handleBack);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onMouseDown);
      removeBack();
    };
  }, [targetId, menuOpen]);

  const handleCopy = useCallback(
    (label: string, value: string) => {
      if (!value) return;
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
      setCopiedField(label);
      onNotify?.(label === 'id' ? 'ID скопирован' : 'Скопировано');
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedField(null);
        copyTimerRef.current = null;
      }, 1600);
    },
    [onNotify]
  );

  const subtitle = useMemo(() => {
    if (!profile) return loading ? 'Загрузка…' : '';
    if (profile.isSelf) return 'ваш аккаунт';
    if (profile.isBot) return 'бот';
    if (profile.isChannel) {
      return profile.participantsCount
        ? `Канал · ${profile.participantsCount.toLocaleString('ru-RU')} подп.`
        : 'Канал';
    }
    if (profile.isGroup) {
      return profile.participantsCount
        ? `Группа · ${profile.participantsCount.toLocaleString('ru-RU')} уч.`
        : 'Группа';
    }
    if (profile.online) return 'в сети';
    if (profile.wasOnline) {
      return parseUserStatus({
        status: {className: 'UserStatusOffline', wasOnline: profile.wasOnline},
      }).statusText;
    }
    if (profile.statusText) return profile.statusText;
    return 'был(а) недавно';
  }, [profile, loading]);

  if (!targetId) return null;

  const isMe = targetId === 'me' || Boolean(profile?.isSelf);
  const displayName = profile?.name || fallbackTitle || (isMe ? 'Мой профиль' : 'Профиль');
  const avatarId = profile?.id || (targetId === 'me' ? telegramService.getMyId() || '' : targetId);
  const canCall =
    Boolean(onCall) &&
    Boolean(profile) &&
    profile!.isUser &&
    !profile!.isBot &&
    !profile!.isSelf;
  const canBlock = Boolean(profile) && profile!.isUser && !profile!.isSelf;
  const canManageContact =
    Boolean(profile) && profile!.isUser && !profile!.isBot && !profile!.isSelf;
  const isBlocked = Boolean(
    profile && (blockedIds ? blockedIds.has(profile.id) : profile.blocked)
  );

  const openContactDialog = (mode: 'add' | 'edit') => {
    if (!profile) return;
    setContactFirstName(profile.firstName || profile.name || '');
    setContactLastName(profile.lastName || '');
    setContactDialogMode(mode);
  };

  const handleSaveContact = async () => {
    if (!profile || contactBusy) return;
    const trimmedFirst = contactFirstName.trim();
    const trimmedLast = contactLastName.trim();
    if (!trimmedFirst) {
      onNotify?.('Введите имя контакта');
      return;
    }
    const mode = contactDialogMode;
    setContactBusy(true);
    try {
      const updated = await telegramService.saveContact({
        userId: profile.id,
        firstName: trimmedFirst,
        lastName: trimmedLast,
        phone: profile.phone,
      });
      const nextName =
        updated?.name ||
        [trimmedFirst, trimmedLast].filter(Boolean).join(' ').trim() ||
        trimmedFirst;
      const nextFirst = updated?.firstName ?? trimmedFirst;
      const nextLast = updated?.lastName ?? trimmedLast;
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              name: nextName,
              firstName: nextFirst,
              lastName: nextLast,
              isContact: true,
              ...(updated?.statusText ? {statusText: updated.statusText} : {}),
              ...(typeof updated?.online === 'boolean' ? {online: updated.online} : {}),
              ...(updated?.wasOnline ? {wasOnline: updated.wasOnline} : {}),
            }
          : prev
      );
      onContactUpdated?.({
        id: profile.id,
        name: nextName,
        firstName: nextFirst,
        lastName: nextLast,
        isContact: true,
      });
      setContactDialogMode(null);
      onNotify?.(mode === 'edit' ? 'Контакт изменён' : 'Контакт добавлен');
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось сохранить контакт';
      onNotify?.(msg);
    } finally {
      setContactBusy(false);
    }
  };

  const handleConfirmBlock = async () => {
    if (!profile || blockBusy) return;
    setBlockBusy(true);
    try {
      await telegramService.blockPeer(profile.id);
      setProfile((prev) => (prev ? {...prev, blocked: true} : prev));
      onBlockStatusChanged?.(profile.id, true);
      setConfirmBlockOpen(false);
      onNotify?.(
        profile.isBot
          ? `${profile.name} остановлен и заблокирован`
          : `${profile.name} заблокирован`
      );
    } catch {
      onNotify?.('Не удалось заблокировать пользователя');
    } finally {
      setBlockBusy(false);
    }
  };

  const handleUnblock = async () => {
    if (!profile || blockBusy) return;
    setBlockBusy(true);
    try {
      await telegramService.unblockPeer(profile.id);
      setProfile((prev) => (prev ? {...prev, blocked: false} : prev));
      onBlockStatusChanged?.(profile.id, false);
      onNotify?.(`${profile.name} разблокирован`);
    } catch {
      onNotify?.('Не удалось разблокировать пользователя');
    } finally {
      setBlockBusy(false);
    }
  };

  const isChannelView = Boolean(profile?.isChannel && !loading);
  const canManageChannel = Boolean(
    channelOverview?.canManage || channelOverview?.isCreator
  );
  const canShowChannelBroadcast = Boolean(
    channelOverview?.hasActiveCall ||
      channelOverview?.isCreator ||
      channelOverview?.myAdminRights?.manageCall
  );
  const channelSubsCount =
    channelOverview?.participantsCount || profile?.participantsCount || 0;
  const channelAdminsCount = channelOverview?.adminsCount || 0;
  const channelUsername = channelOverview?.username || profile?.username || '';
  const channelLink = channelUsername ? `https://t.me/${channelUsername}` : '';

  const openChannelAdmin = (page: AdminPage) => {
    triggerHaptic('light');
    setMenuOpen(false);
    setAdminModalPage(page);
    setAdminModalOpen(true);
  };

  const handleToggleChannelMute = async () => {
    if (!profile || channelMuteBusy) return;
    const client = telegramService.getRawClient();
    if (!client) return;
    triggerHaptic('light');
    setChannelMuteBusy(true);
    const nextMuted = !channelMuted;
    setChannelMuted(nextMuted);
    try {
      const res = await setChatNotifyMute(client, profile.id, nextMuted ? -1 : null);
      if (!res.success) {
        setChannelMuted(!nextMuted);
        onNotify?.('Не удалось изменить уведомления');
      } else {
        onNotify?.(nextMuted ? 'Уведомления отключены' : 'Уведомления включены');
      }
    } catch {
      setChannelMuted(!nextMuted);
      onNotify?.('Не удалось изменить уведомления');
    } finally {
      setChannelMuteBusy(false);
    }
  };

  const handleJoinChannel = async () => {
    if (!profile || channelMembershipBusy) return;
    triggerHaptic('light');
    setChannelMembershipBusy(true);
    try {
      await telegramService.joinChannel(profile.id);
      setChannelOverview((prev) => (prev ? {...prev, isLeft: false} : prev));
      onNotify?.(`Вы подписались на «${displayName}»`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Не удалось подписаться на канал');
    } finally {
      setChannelMembershipBusy(false);
    }
  };

  const handleLeaveChannel = async () => {
    if (!profile || channelMembershipBusy) return;
    triggerHaptic('light');
    setChannelMembershipBusy(true);
    try {
      await telegramService.deleteChatHistory(profile.id, false, {
        isChannel: true,
        isUser: false,
        isBot: false,
        isGroup: false,
      });
      setChannelOverview((prev) => (prev ? {...prev, isLeft: true} : prev));
      setConfirmLeaveChannelOpen(false);
      onNotify?.(`Вы покинули «${displayName}»`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Не удалось покинуть канал');
    } finally {
      setChannelMembershipBusy(false);
    }
  };

  return (
    <div
      data-profile-modal="true"
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-backdrop-in"
      onClick={onClose}
    >
      <div
        className={`flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-3xl border shadow-2xl animate-modal-in ${
          isChannelView
            ? 'border-white/[0.14] bg-[#0e1217]/82 backdrop-blur-2xl backdrop-saturate-[180%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.18),0_28px_80px_rgba(0,0,0,0.72)]'
            : 'border-white/[0.08] luna-tg-profile-bg'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {isChannelView && profile ? (
          <div className="overflow-y-auto overflow-x-hidden px-4 pb-5 pt-3.5 tg-scroll">
            {/* Top Bar */}
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onClose();
                }}
                aria-label="Назад"
                className="tap-bounce flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.22] bg-white/[0.10] text-white backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.36),inset_0_-1px_0.5px_rgba(255,255,255,0.08),0_8px_22px_rgba(0,0,0,0.38)] transition-all hover:bg-white/[0.16] cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5 -ml-0.5" strokeWidth={2.2} />
              </button>

              {canManageChannel ? (
                <button
                  type="button"
                  onClick={() => openChannelAdmin('main')}
                  className="tap-bounce flex h-10 items-center justify-center rounded-full border border-white/[0.22] bg-white/[0.10] px-4 text-[15px] font-medium text-white backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.36),inset_0_-1px_0.5px_rgba(255,255,255,0.08),0_8px_22px_rgba(0,0,0,0.38)] transition-all hover:bg-white/[0.16] cursor-pointer"
                >
                  Изм.
                </button>
              ) : (
                <div className="w-10" />
              )}
            </div>

            {/* Hero */}
            <div className="relative mt-1 flex flex-col items-center text-center">
              <div aria-hidden="true" className="luna-profile-snow" />
              <div className="relative z-10 h-[96px] w-[96px] overflow-hidden rounded-full bg-[#2C2C2E] ring-1 ring-white/[0.08]">
                <Avatar
                  id={avatarId}
                  title={displayName}
                  fill
                  showStatus={false}
                  priority="high"
                  onPreview={handleAvatarPreview}
                />
              </div>

              <h4 className="relative z-10 mt-3.5 inline-flex max-w-full items-center justify-center gap-1.5 px-3 text-[25px] font-bold leading-tight tracking-[-0.02em] text-white break-words">
                {channelOverview?.verified && (
                  <svg
                    viewBox="0 0 24 24"
                    className="h-[22px] w-[22px] shrink-0 text-white/85"
                    fill="currentColor"
                    aria-label="Верифицирован"
                  >
                    <path d="M12 2.2l2.35 1.85 2.97-.35 1.08 2.8 2.68 1.33-.7 2.91 1.44 2.62-2.22 2.02-.17 2.99-2.96.51-1.82 2.38-2.65-1.4-2.65 1.4-1.82-2.38-2.96-.51-.17-2.99-2.22-2.02 1.44-2.62-.7-2.91 2.68-1.33 1.08-2.8 2.97.35L12 2.2zm-1.1 13.4l5.4-5.4-1.4-1.4-4 4-1.8-1.8-1.4 1.4 3.2 3.2z" />
                  </svg>
                )}
                <span className="min-w-0 truncate">{displayName}</span>
              </h4>

              <p className="relative z-10 mt-0.5 text-[15px] font-normal text-white/45">
                {channelSubsCount > 0 ? formatSubscribersRu(channelSubsCount) : 'канал'}
              </p>

              {/* Circular Action Buttons */}
              <div className="relative z-10 mt-5 flex items-start justify-center gap-4">
                {canManageChannel ? (
                  <>
                    {canShowChannelBroadcast && (
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setGroupCallOpen(true);
                        }}
                        className="tap-bounce flex w-[68px] flex-col items-center gap-1.5 cursor-pointer"
                      >
                        <span className="flex h-[56px] w-[56px] items-center justify-center rounded-full border border-white/[0.22] bg-white/[0.10] text-white backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.38),inset_0_-1px_0.5px_rgba(255,255,255,0.08),0_10px_26px_rgba(0,0,0,0.42)] transition-all hover:bg-white/[0.16]">
                          <AudioLines className="h-[24px] w-[24px]" strokeWidth={2.2} />
                        </span>
                        <span className="text-[11.5px] leading-tight text-white/90">
                          трансляция
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={channelMuteBusy}
                      onClick={() => void handleToggleChannelMute()}
                      className="tap-bounce flex w-[68px] flex-col items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                    >
                      <span className="flex h-[56px] w-[56px] items-center justify-center rounded-full border border-white/[0.22] bg-white/[0.10] text-white backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.38),inset_0_-1px_0.5px_rgba(255,255,255,0.08),0_10px_26px_rgba(0,0,0,0.42)] transition-all hover:bg-white/[0.16]">
                        {channelMuted ? (
                          <BellOff className="h-[23px] w-[23px]" strokeWidth={2.1} />
                        ) : (
                          <Bell className="h-[23px] w-[23px] fill-current" strokeWidth={1.8} />
                        )}
                      </span>
                      <span className="text-[11.5px] leading-tight text-white/90">
                        {channelMuted ? 'без звука' : 'звук'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        if (channelOverview?.linkedChatId) {
                          onClose();
                          onOpenChat?.(
                            channelOverview.linkedChatId,
                            channelOverview.linkedChatTitle || `Чат: ${displayName}`,
                            false
                          );
                        } else {
                          onClose();
                          onOpenChat?.(profile.id, displayName, false);
                        }
                      }}
                      className="tap-bounce flex w-[68px] flex-col items-center gap-1.5 cursor-pointer"
                    >
                      <span className="flex h-[56px] w-[56px] items-center justify-center rounded-full border border-white/[0.22] bg-white/[0.10] text-white backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.38),inset_0_-1px_0.5px_rgba(255,255,255,0.08),0_10px_26px_rgba(0,0,0,0.42)] transition-all hover:bg-white/[0.16]">
                        <MessageCircle className="h-[23px] w-[23px] fill-current" strokeWidth={1.8} />
                      </span>
                      <span className="text-[11.5px] leading-tight text-white/90">
                        чат
                      </span>
                    </button>
                  </>
                ) : (
                  <>
                    {channelOverview?.hasActiveCall && (
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setGroupCallOpen(true);
                        }}
                        className="tap-bounce flex w-[68px] flex-col items-center gap-1.5 cursor-pointer"
                      >
                        <span className="flex h-[56px] w-[56px] items-center justify-center rounded-full border border-white/[0.22] bg-white/[0.10] text-white backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.38),inset_0_-1px_0.5px_rgba(255,255,255,0.08),0_10px_26px_rgba(0,0,0,0.42)] transition-all hover:bg-white/[0.16]">
                          <AudioLines className="h-[24px] w-[24px]" strokeWidth={2.2} />
                        </span>
                        <span className="text-[11.5px] leading-tight text-white/90">
                          трансляция
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={channelMuteBusy}
                      onClick={() => void handleToggleChannelMute()}
                      className="tap-bounce flex w-[68px] flex-col items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                    >
                      <span className="flex h-[56px] w-[56px] items-center justify-center rounded-full border border-white/[0.22] bg-white/[0.10] text-white backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.38),inset_0_-1px_0.5px_rgba(255,255,255,0.08),0_10px_26px_rgba(0,0,0,0.42)] transition-all hover:bg-white/[0.16]">
                        {channelMuted ? (
                          <BellOff className="h-[23px] w-[23px]" strokeWidth={2.1} />
                        ) : (
                          <Bell className="h-[23px] w-[23px] fill-current" strokeWidth={1.8} />
                        )}
                      </span>
                      <span className="text-[11.5px] leading-tight text-white/90">
                        {channelMuted ? 'без звука' : 'звук'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        onClose();
                        onOpenChat?.(profile.id, displayName, false);
                      }}
                      className="tap-bounce flex w-[68px] flex-col items-center gap-1.5 cursor-pointer"
                    >
                      <span className="flex h-[56px] w-[56px] items-center justify-center rounded-full border border-white/[0.22] bg-white/[0.10] text-white backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.38),inset_0_-1px_0.5px_rgba(255,255,255,0.08),0_10px_26px_rgba(0,0,0,0.42)] transition-all hover:bg-white/[0.16]">
                        <Search className="h-[23px] w-[23px]" strokeWidth={2.1} />
                      </span>
                      <span className="text-[11.5px] leading-tight text-white/90">
                        поиск
                      </span>
                    </button>

                    {channelOverview?.isLeft ? (
                      <button
                        type="button"
                        disabled={channelMembershipBusy}
                        onClick={() => void handleJoinChannel()}
                        className="tap-bounce flex w-[68px] flex-col items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                      >
                        <span className="flex h-[56px] w-[56px] items-center justify-center rounded-full border border-white/[0.22] bg-white/[0.10] text-white backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.38),inset_0_-1px_0.5px_rgba(255,255,255,0.08),0_10px_26px_rgba(0,0,0,0.42)] transition-all hover:bg-white/[0.16]">
                          {channelMembershipBusy ? (
                            <Loader2 className="h-5 w-5 animate-spin" />
                          ) : (
                            <LogIn className="h-[23px] w-[23px]" strokeWidth={2.1} />
                          )}
                        </span>
                        <span className="text-[11.5px] leading-tight text-white/90">
                          вступить
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={channelMembershipBusy}
                        onClick={() => {
                          triggerHaptic('light');
                          setConfirmLeaveChannelOpen(true);
                        }}
                        className="tap-bounce flex w-[68px] flex-col items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                      >
                        <span className="flex h-[56px] w-[56px] items-center justify-center rounded-full border border-white/[0.22] bg-white/[0.10] text-white backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.38),inset_0_-1px_0.5px_rgba(255,255,255,0.08),0_10px_26px_rgba(0,0,0,0.42)] transition-all hover:bg-white/[0.16]">
                          <LogOut className="h-[22px] w-[22px]" strokeWidth={2.1} />
                        </span>
                        <span className="text-[11.5px] leading-tight text-white/90">
                          покинуть
                        </span>
                      </button>
                    )}
                  </>
                )}

                <div ref={menuRef} className="relative flex w-[68px] flex-col items-center">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setMenuOpen((prev) => !prev);
                    }}
                    aria-expanded={menuOpen}
                    className="tap-bounce flex flex-col items-center gap-1.5 cursor-pointer"
                  >
                    <span className="flex h-[56px] w-[56px] items-center justify-center rounded-full border border-white/[0.22] bg-white/[0.10] text-white backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.38),inset_0_-1px_0.5px_rgba(255,255,255,0.08),0_10px_26px_rgba(0,0,0,0.42)] transition-all hover:bg-white/[0.16]">
                      <MoreHorizontal className="h-[24px] w-[24px]" strokeWidth={2.3} />
                    </span>
                    <span className="text-[11.5px] leading-tight text-white/90">
                      ещё
                    </span>
                  </button>

                  {menuOpen && (
                    <div className="absolute right-0 top-[62px] z-30 min-w-[215px] rounded-2xl border border-white/[0.18] bg-[#141920]/80 p-1.5 shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.22),0_18px_48px_rgba(0,0,0,0.62)] backdrop-blur-2xl backdrop-saturate-[180%] animate-modal-in">
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onClose();
                          onOpenChat?.(profile.id, displayName, false);
                        }}
                        className="tap-bounce flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13.5px] font-medium text-white hover:bg-white/[0.08] cursor-pointer"
                      >
                        <MessageCircle className="h-4 w-4 shrink-0 text-white/75" />
                        <span>Открыть канал</span>
                      </button>
                      {!canManageChannel && channelOverview?.linkedChatId && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onClose();
                            onOpenChat?.(
                              channelOverview.linkedChatId!,
                              channelOverview.linkedChatTitle || `Чат: ${displayName}`,
                              false
                            );
                          }}
                          className="tap-bounce flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13.5px] font-medium text-white hover:bg-white/[0.08] cursor-pointer"
                        >
                          <Users className="h-4 w-4 shrink-0 text-white/75" />
                          <span>Чат обсуждения</span>
                        </button>
                      )}
                      {channelLink && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            handleCopy('username', channelLink);
                          }}
                          className="tap-bounce flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13.5px] font-medium text-white hover:bg-white/[0.08] cursor-pointer"
                        >
                          <Copy className="h-4 w-4 shrink-0 text-white/75" />
                          <span>Копировать ссылку</span>
                        </button>
                      )}
                      {canManageChannel && (
                        <button
                          type="button"
                          onClick={() => openChannelAdmin('main')}
                          className="tap-bounce flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13.5px] font-medium text-white hover:bg-white/[0.08] cursor-pointer"
                        >
                          <SlidersHorizontal className="h-4 w-4 shrink-0 text-white/75" />
                          <span>Настройки канала</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          handleCopy('id', profile.id);
                        }}
                        className="tap-bounce flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13.5px] font-medium text-white/80 hover:bg-white/[0.08] cursor-pointer"
                      >
                        <Copy className="h-4 w-4 shrink-0 text-white/55" />
                        <span>Скопировать ID</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {canManageChannel ? (
              <>
                {/* Admin: Link & Channel ID Liquid Glass Card */}
                {(channelLink || profile.id) && (
                  <div className="mt-5 overflow-hidden rounded-[22px] border border-white/[0.11] bg-white/[0.06] divide-y divide-white/[0.08] backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                    {channelLink && (
                      <div className="flex items-center justify-between gap-3 px-4 py-3">
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            handleCopy('username', channelLink);
                          }}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="text-[12px] leading-tight text-white/45">ссылка</div>
                          <div className="mt-0.5 truncate text-[15.5px] font-normal text-white/85">
                            {copiedField === 'username' ? 'Скопировано' : channelLink}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            setChannelQrOpen(true);
                          }}
                          aria-label="QR-код ссылки"
                          className="tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/75 transition-colors hover:bg-white/[0.10] hover:text-white cursor-pointer"
                        >
                          <QrCode className="h-[22px] w-[22px]" strokeWidth={1.8} />
                        </button>
                      </div>
                    )}

                    {profile.id && (
                      <div className="flex items-center justify-between gap-3 px-4 py-3">
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            handleCopy('id', profile.id);
                          }}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="text-[12px] leading-tight text-white/45">ID канала</div>
                          <div className="mt-0.5 truncate font-mono text-[15px] font-normal text-white/85">
                            {copiedField === 'id' ? 'Скопировано' : profile.id}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            handleCopy('id', profile.id);
                          }}
                          aria-label="Скопировать ID канала"
                          className="tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/65 transition-colors hover:bg-white/[0.10] hover:text-white cursor-pointer"
                        >
                          {copiedField === 'id' ? (
                            <Check className="h-[18px] w-[18px] text-[#34C759]" strokeWidth={2.2} />
                          ) : (
                            <Copy className="h-[18px] w-[18px]" strokeWidth={1.8} />
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Admin: Separate Bio Card */}
                {profile.bio && (
                  <div className="mt-3 rounded-[22px] border border-white/[0.11] bg-white/[0.06] px-4 py-3 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                    <div className="text-[12px] leading-tight text-white/45">описание</div>
                    <div className="mt-1 whitespace-pre-wrap break-words text-[14.5px] leading-snug text-white/90">
                      <BioTextRenderer
                        text={profile.bio}
                        onOpenUsername={(u) => {
                          onClose();
                          onOpenUsername?.(u);
                        }}
                        onOpenPhone={onOpenPhone}
                        className="text-white/90"
                      />
                    </div>
                  </div>
                )}

                {/* Admin Grouped Menu Card */}
                <div className="mt-3.5 overflow-hidden rounded-[22px] border border-white/[0.11] bg-white/[0.06] divide-y divide-white/[0.08] backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                  <button
                    type="button"
                    onClick={() => openChannelAdmin('admins')}
                    className="flex w-full items-center gap-3.5 px-4 py-3 text-left transition-colors active:bg-white/[0.06] hover:bg-white/[0.04] cursor-pointer"
                  >
                    <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[8px] bg-[#34C759]">
                      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none">
                        <path
                          d="M12 2.5L4.5 5.6V11.2C4.5 16 7.7 20.4 12 21.8C16.3 20.4 19.5 16 19.5 11.2V5.6L12 2.5Z"
                          fill="white"
                        />
                        <path
                          d="M12 7.3L13.25 10.05L16.25 10.35L14 12.35L14.65 15.3L12 13.75L9.35 15.3L10 12.35L7.75 10.35L10.75 10.05L12 7.3Z"
                          fill="#34C759"
                        />
                      </svg>
                    </span>
                    <span className="flex-1 text-[16px] font-normal text-white">
                      Администраторы
                    </span>
                    <span className="text-[16px] text-white/40">
                      {channelAdminsCount > 0 ? channelAdminsCount : ''}
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-white/30" strokeWidth={2.2} />
                  </button>

                  <button
                    type="button"
                    onClick={() => openChannelAdmin('members')}
                    className="flex w-full items-center gap-3.5 px-4 py-3 text-left transition-colors active:bg-white/[0.06] hover:bg-white/[0.04] cursor-pointer"
                  >
                    <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[8px] bg-[#0A84FF] text-white">
                      <Users className="h-[17px] w-[17px]" strokeWidth={2.2} />
                    </span>
                    <span className="flex-1 text-[16px] font-normal text-white">
                      Подписчики
                    </span>
                    <span className="text-[16px] text-white/40">
                      {channelSubsCount > 0 ? channelSubsCount : ''}
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-white/30" strokeWidth={2.2} />
                  </button>

                  <button
                    type="button"
                    onClick={() => openChannelAdmin('balance')}
                    className="flex w-full items-center gap-3.5 px-4 py-3 text-left transition-colors active:bg-white/[0.06] hover:bg-white/[0.04] cursor-pointer"
                  >
                    <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[8px] bg-[#34C759] text-white">
                      <CircleDollarSign className="h-[18px] w-[18px]" strokeWidth={2.1} />
                    </span>
                    <span className="flex-1 text-[16px] font-normal text-white">
                      Баланс
                    </span>
                    <span className="inline-flex items-center gap-1 text-[16px] text-white/45">
                      <Star className="h-[15px] w-[15px] fill-[#FFB800] text-[#FFB800]" />
                      <span>{channelBalance !== null ? channelBalance : '—'}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-white/30" strokeWidth={2.2} />
                  </button>

                  <button
                    type="button"
                    onClick={() => openChannelAdmin('main')}
                    className="flex w-full items-center gap-3.5 px-4 py-3 text-left transition-colors active:bg-white/[0.06] hover:bg-white/[0.04] cursor-pointer"
                  >
                    <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[8px] bg-[#FF9F0A] text-white">
                      <SlidersHorizontal className="h-[17px] w-[17px]" strokeWidth={2.2} />
                    </span>
                    <span className="flex-1 text-[16px] font-normal text-white">
                      Настройки канала
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-white/30" strokeWidth={2.2} />
                  </button>
                </div>
              </>
            ) : (
              <>
                {/* Regular User: Unified Link + ID + Bio Liquid Glass Card */}
                {(channelLink || profile.id || profile.bio) && (
                  <div className="mt-5 overflow-hidden rounded-[22px] border border-white/[0.11] bg-white/[0.06] divide-y divide-white/[0.08] backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                    {channelLink && (
                      <div className="flex items-center justify-between gap-3 px-4 py-3">
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            handleCopy('username', channelLink);
                          }}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="text-[12px] leading-tight text-white/45">ссылка</div>
                          <div className="mt-0.5 truncate text-[15.5px] font-normal text-white/85">
                            {copiedField === 'username' ? 'Скопировано' : channelLink}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            setChannelQrOpen(true);
                          }}
                          aria-label="QR-код ссылки"
                          className="tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/75 transition-colors hover:bg-white/[0.10] hover:text-white cursor-pointer"
                        >
                          <QrCode className="h-[22px] w-[22px]" strokeWidth={1.8} />
                        </button>
                      </div>
                    )}

                    {profile.id && (
                      <div className="flex items-center justify-between gap-3 px-4 py-3">
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            handleCopy('id', profile.id);
                          }}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="text-[12px] leading-tight text-white/45">ID канала</div>
                          <div className="mt-0.5 truncate font-mono text-[15px] font-normal text-white/85">
                            {copiedField === 'id' ? 'Скопировано' : profile.id}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            handleCopy('id', profile.id);
                          }}
                          aria-label="Скопировать ID канала"
                          className="tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/65 transition-colors hover:bg-white/[0.10] hover:text-white cursor-pointer"
                        >
                          {copiedField === 'id' ? (
                            <Check className="h-[18px] w-[18px] text-[#34C759]" strokeWidth={2.2} />
                          ) : (
                            <Copy className="h-[18px] w-[18px]" strokeWidth={1.8} />
                          )}
                        </button>
                      </div>
                    )}

                    {profile.bio && (
                      <div className="px-4 py-3">
                        <div className="text-[12px] leading-tight text-white/45">описание</div>
                        <div className="mt-1 whitespace-pre-wrap break-words text-[14.5px] leading-[1.42] text-white/90">
                          <BioTextRenderer
                            text={profile.bio}
                            onOpenUsername={(u) => {
                              onClose();
                              onOpenUsername?.(u);
                            }}
                            onOpenPhone={onOpenPhone}
                            className="text-white/90"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {channelOverview?.verified && (
                  <div className="mt-2.5 flex items-center gap-2 px-3 text-[13px] leading-snug text-white/45">
                    <svg
                      viewBox="0 0 24 24"
                      className="h-[16px] w-[16px] shrink-0 text-white/50"
                      fill="currentColor"
                    >
                      <path d="M12 2.2l2.35 1.85 2.97-.35 1.08 2.8 2.68 1.33-.7 2.91 1.44 2.62-2.22 2.02-.17 2.99-2.96.51-1.82 2.38-2.65-1.4-2.65 1.4-1.82-2.38-2.96-.51-.17-2.99-2.22-2.02 1.44-2.62-.7-2.91 2.68-1.33 1.08-2.8 2.97.35L12 2.2zm-1.1 13.4l5.4-5.4-1.4-1.4-4 4-1.8-1.8-1.4 1.4 3.2 3.2z" />
                    </svg>
                    <span>Официальный верифицированный канал.</span>
                  </div>
                )}
              </>
            )}

            {/* Segmented Media / Links Tabs */}
            <ProfileSharedTabs
              variant="channel-segmented"
              peerId={profile.id}
              isUser={false}
              isBot={false}
              isSelf={false}
              gifts={[]}
              onShowInChat={onShowMessageInChat}
              onForwardMessage={onForwardMessage}
              onOpenProfile={onOpenProfile}
              onNotify={onNotify}
            />
          </div>
        ) : (
        <>
        <div className="relative z-20 flex shrink-0 items-center justify-between border-b border-white/[0.07] px-4 py-3">
          <h3 className="text-sm font-medium text-[#F3F4F6]">
            {isMe
              ? 'Мой профиль'
              : profile?.isChannel
                ? 'Информация о канале'
                : profile?.isGroup
                  ? 'Информация о группе'
                  : 'Профиль'}
          </h3>
          <div className="flex items-center gap-2">
            {profile && !loading && (profile.isGroup || profile.isChannel) && (
              <>
                <button
                  type="button"
                  onClick={() => setGroupCallOpen(true)}
                  title={profile.isChannel ? 'Трансляция' : 'Видеочат'}
                  aria-label={profile.isChannel ? 'Трансляция' : 'Видеочат'}
                  className="apple-button dark-glass-btn flex min-h-[42px] min-w-[42px] md:min-h-0 md:min-w-0 md:h-9 md:w-9 items-center justify-center rounded-full cursor-pointer text-[#7DD3FC]"
                >
                  <Radio className="h-4 w-4" />
                </button>
                {canManageChannel && (
                  <button
                    type="button"
                    onClick={() => setAdminModalOpen(true)}
                    title="Управление"
                    aria-label="Управление группой или каналом"
                    className="apple-button dark-glass-btn flex min-h-[42px] min-w-[42px] md:min-h-0 md:min-w-0 md:h-9 md:w-9 items-center justify-center rounded-full cursor-pointer text-[#7DD3FC]"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                )}
              </>
            )}
            {canBlock && !loading && (
              <div ref={menuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-label="Меню профиля"
                  aria-expanded={menuOpen}
                  className="apple-button dark-glass-btn flex min-h-[42px] min-w-[42px] md:min-h-0 md:min-w-0 md:h-9 md:w-9 items-center justify-center rounded-full cursor-pointer"
                >
                  <MoreVertical className="h-4 w-4" />
                </button>

                {menuOpen && (
                  <div className="glass-popover absolute right-0 top-full mt-1.5 z-30 min-w-[230px] rounded-2xl border border-white/[0.14] p-1.5 shadow-2xl animate-modal-in">
                    {canCall && profile && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onClose();
                          onCall!(profile.id, profile.name, false);
                        }}
                        className="tap-bounce flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-[#F3F4F6] transition-colors hover:bg-white/[0.08] cursor-pointer"
                      >
                        <Phone className="h-4 w-4 shrink-0 text-[#7DD3FC]" />
                        <span>Позвонить</span>
                      </button>
                    )}
                    {canManageContact && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          openContactDialog(profile?.isContact ? 'edit' : 'add');
                        }}
                        className="tap-bounce flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-[#F3F4F6] transition-colors hover:bg-white/[0.08] cursor-pointer"
                      >
                        {profile?.isContact ? (
                          <>
                            <Pencil className="h-4 w-4 shrink-0 text-[#7DD3FC]" />
                            <span>Изменить контакт</span>
                          </>
                        ) : (
                          <>
                            <UserPlus className="h-4 w-4 shrink-0 text-[#7DD3FC]" />
                            <span>Добавить контакт</span>
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={blockBusy}
                      onClick={() => {
                        setMenuOpen(false);
                        if (isBlocked) {
                          void handleUnblock();
                        } else {
                          setConfirmBlockOpen(true);
                        }
                      }}
                      className={`tap-bounce flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium transition-colors disabled:opacity-60 cursor-pointer ${
                        isBlocked
                          ? 'text-[#7DD3FC] hover:bg-[#38BDF8]/12'
                          : 'text-[#FCA5A5] hover:bg-red-500/15'
                      }`}
                    >
                      {isBlocked ? (
                        <>
                          <ShieldCheck className="h-4 w-4 shrink-0" />
                          <span>
                            {profile?.isBot
                              ? 'Разблокировать бота'
                              : 'Разблокировать пользователя'}
                          </span>
                        </>
                      ) : (
                        <>
                          <Ban className="h-4 w-4 shrink-0" />
                          <span>
                            {profile?.isBot
                              ? 'Остановить и заблокировать'
                              : 'Заблокировать пользователя'}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}
            {isMe && (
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
                className={`dark-glass-btn tap-bounce flex min-h-[42px] min-w-[42px] md:min-h-0 md:min-w-0 md:h-9 md:w-9 items-center justify-center rounded-full transition-colors cursor-pointer ${
                  snowEnabled
                    ? 'border-sky-400/35 bg-sky-500/15 text-[#7DD3FC]'
                    : 'text-white/45 hover:text-white/75'
                }`}
              >
                <Snowflake className="h-4 w-4" strokeWidth={1.9} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="dark-glass-btn tap-bounce flex min-h-[42px] min-w-[42px] md:min-h-0 md:min-w-0 md:h-9 md:w-9 items-center justify-center rounded-full cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto overflow-x-hidden px-3.5 py-4 tg-scroll">
          <div className="relative flex flex-col items-center text-center">
            <div aria-hidden="true" className="luna-profile-snow" />
            <div className="relative z-10 flex h-[90px] w-[90px] items-center justify-center">
              {activeStoryGroup && activeStoryGroup.stories.length > 0 && (
                <StorySegmentedRing
                  stories={activeStoryGroup.stories}
                  maxReadId={activeStoryGroup.maxReadId}
                  size={90}
                />
              )}
              <div
                className="relative flex items-center justify-center"
                onDoubleClick={() => {
                  if (activeStoryGroup && activeStoryGroup.stories.length > 0) {
                    if (avatarTapTimerRef.current !== null) {
                      window.clearTimeout(avatarTapTimerRef.current);
                      avatarTapTimerRef.current = null;
                    }
                    handleOpenActiveStories();
                  }
                }}
              >
                <Avatar
                  id={avatarId}
                  title={displayName}
                  size="xl"
                  online={isMe ? false : profile?.online}
                  showStatus={false}
                  allowVideo={Boolean(isMe || (avatarId && !avatarId.startsWith('-')))}
                  priority="high"
                  onPreview={handleAvatarPreview}
                />
              </div>
              {isMe && !loading && (
                <>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*,video/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file || uploadingAvatar) return;
                      if (isVideoAvatarFile(file)) {
                        setVideoEditorState({open: true, file, mode: 'edit'});
                        return;
                      }
                      if (!file.type.startsWith('image/')) {
                        onNotify?.('Выберите изображение для фото профиля');
                        return;
                      }
                      setAvatarCropFile(file);
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={() => setAvatarMenuOpen(true)}
                    title="Сменить фото или видео профиля"
                    aria-label="Сменить фото или видео профиля"
                    className="luna-profile-glass absolute left-1/2 -bottom-[14px] flex h-[34px] w-[34px] -translate-x-1/2 items-center justify-center rounded-full text-[#F3F4F6] transition-transform duration-150 active:scale-95 disabled:opacity-75 cursor-pointer"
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
                      onSave={async (encoded, onUploadProgress) => {
                        const {dataUrl} = await telegramService.uploadMyProfileVideo({
                          videoBlob: encoded.videoBlob,
                          coverBlob: encoded.coverBlob,
                          videoStartTs: encoded.videoStartTs,
                          fileName: encoded.fileName,
                          mimeType: encoded.mimeType,
                          onProgress: onUploadProgress,
                        });
                        if (dataUrl) {
                          onAvatarUpdated?.(dataUrl);
                        }
                      }}
                      onNotify={onNotify}
                    />
                  )}
                  <AvatarCropModal
                    open={Boolean(avatarCropFile)}
                    file={avatarCropFile}
                    title="Фото профиля"
                    onCancel={() => setAvatarCropFile(null)}
                    onConfirm={async (croppedFile, previewUrl) => {
                      setAvatarCropFile(null);
                      setUploadingAvatar(true);
                      try {
                        const {dataUrl} =
                          await telegramService.uploadMyProfilePhoto(croppedFile);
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
                    }}
                  />
                </>
              )}
            </div>
            <div className={`relative z-10 ${isMe ? 'mt-5' : 'mt-3.5'} flex w-full justify-center px-4`}>
              <h4 className="luna-tg-value max-w-full text-center text-[22px] font-bold leading-tight tracking-tight break-words">
                {displayName}
              </h4>
            </div>
            {(subtitle || (profile?.isUser && !profile.isBot && profile.starsRating)) && (
              <div className="relative z-10 mt-1 flex items-center justify-center gap-1.5">
                {profile?.isUser && !profile.isBot && (
                  <StarsRatingBadge
                    variant="inline"
                    rating={profile.starsRating}
                    pendingRating={isMe ? profile.starsMyPendingRating : undefined}
                    pendingRatingDate={isMe ? profile.starsMyPendingRatingDate : undefined}
                    ownerName={displayName}
                    isSelf={isMe}
                  />
                )}
                {subtitle && (
                  <p className="luna-tg-label text-center text-[13.5px] font-normal">
                    {subtitle}
                  </p>
                )}
              </div>
            )}
            {isMe && !editing && (
              <div className="relative z-10 mt-4 grid w-full max-w-[420px] grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => setAvatarMenuOpen(true)}
                  className="apple-button luna-tg-card flex min-h-[58px] flex-col items-center justify-center gap-1 rounded-[26px] px-2 py-2 text-[#F5F5F7] transition-colors hover:bg-white/[0.12] disabled:opacity-60 cursor-pointer"
                >
                  {uploadingAvatar ? (
                    <Loader2 className="h-[19px] w-[19px] animate-spin text-[#7DD3FC]" />
                  ) : (
                    <Camera className="h-[19px] w-[19px]" strokeWidth={1.9} />
                  )}
                  <span className="truncate text-[11.5px] font-medium leading-tight">
                    Выбрать фото
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="apple-button luna-tg-card flex min-h-[58px] flex-col items-center justify-center gap-1 rounded-[26px] px-2 py-2 text-[#F5F5F7] transition-colors hover:bg-white/[0.12] cursor-pointer"
                >
                  <Pencil className="h-[19px] w-[19px]" strokeWidth={1.9} />
                  <span className="truncate text-[11.5px] font-medium leading-tight">
                    Изменить
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSettings?.();
                  }}
                  className="apple-button luna-tg-card flex min-h-[58px] flex-col items-center justify-center gap-1 rounded-[26px] px-2 py-2 text-[#F5F5F7] transition-colors hover:bg-white/[0.12] cursor-pointer"
                >
                  <Settings className="h-[19px] w-[19px]" strokeWidth={1.9} />
                  <span className="truncate text-[11.5px] font-medium leading-tight">
                    Настройки
                  </span>
                </button>
              </div>
            )}
            {profile && !loading && profile.isUser && !profile.isBot && (
              <ProfileMusicSection
                userId={profile.id}
                ownerName={profile.name}
                isSelf={isMe}
                onForwardTrack={onForwardTrack}
                onNotify={onNotify}
              />
            )}
            {((onOpenChat && !isMe) || canCall || profile) && !editing && (
              <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                {onOpenChat && !isMe && (
                  <button
                    type="button"
                    onClick={() => {
                      const openId =
                        profile?.id ||
                        (targetId === 'me' ? telegramService.getMyId() || 'me' : targetId);
                      onOpenChat(openId, displayName, isMe);
                    }}
                    className="apple-button luna-tg-card inline-flex h-10 items-center justify-center gap-2 rounded-full px-6 text-[13.5px] font-medium text-[#F5F5F7] transition-colors cursor-pointer"
                  >
                    <MessageCircle className="h-4 w-4 shrink-0" />
                    <span>Чат</span>
                  </button>
                )}
                {canCall && profile && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onCall!(profile.id, profile.name, false);
                    }}
                    className="apple-button luna-tg-card inline-flex h-10 items-center justify-center gap-2 rounded-full px-5 text-[13.5px] font-medium text-[#F5F5F7] transition-colors cursor-pointer"
                  >
                    <Phone className="h-4 w-4 shrink-0" />
                    <span>Звонок</span>
                  </button>
                )}
                {profile &&
                  profile.isUser &&
                  !profile.isBot &&
                  !profile.isChannel &&
                  !profile.isGroup &&
                  !profile.isSelf && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      recordProfileSnapshot({
                        id: profile.id,
                        name: profile.name,
                        username: profile.username,
                        bio: profile.bio,
                      });
                      setAnalysisOpen(true);
                    }}
                    className="apple-button luna-tg-card inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-[13.5px] font-medium text-[#7DD3FC] transition-colors cursor-pointer"
                  >
                    <ScanSearch className="h-4 w-4 shrink-0" />
                    <span>Анализ</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {loading ? (
            <div className="mt-6 flex items-center justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
            </div>
          ) : profile ? (
            editing && isMe ? (
              <ProfileEditForm
                initialFirstName={profile.firstName ?? ''}
                initialLastName={profile.lastName ?? ''}
                initialUsername={profile.username ?? ''}
                initialAbout={profile.bio ?? ''}
                initialBirthday={profile.birthday}
                initialPersonalChannelId={profile.personalChannel?.id ?? ''}
                initialPersonalChannel={profile.personalChannel}
                initialProfileColorId={profile.profileColorId}
                initialEmojiStatusDocId={profile.emojiStatusDocId}
                isPremium={Boolean(profile.isPremium)}
                onCancel={() => setEditing(false)}
                onNotify={onNotify}
                onExtrasUpdated={(extras) => {
                  telegramService.patchCachedFullProfile('me', {
                    ...(extras.personalChannel !== undefined
                      ? {personalChannel: extras.personalChannel ?? undefined}
                      : {}),
                    ...(extras.profileColorId !== undefined
                      ? {profileColorId: extras.profileColorId ?? undefined}
                      : {}),
                    ...(extras.emojiStatusDocId !== undefined
                      ? {emojiStatusDocId: extras.emojiStatusDocId ?? undefined}
                      : {}),
                  });
                  setProfile((prev) =>
                    prev
                      ? {
                          ...prev,
                          ...(extras.personalChannel !== undefined
                            ? {personalChannel: extras.personalChannel ?? undefined}
                            : {}),
                          ...(extras.profileColorId !== undefined
                            ? {profileColorId: extras.profileColorId ?? undefined}
                            : {}),
                          ...(extras.emojiStatusDocId !== undefined
                            ? {emojiStatusDocId: extras.emojiStatusDocId ?? undefined}
                            : {}),
                        }
                      : prev
                  );
                }}
                onSaved={(updated) => {
                  const nextUsername = updated.username || undefined;
                  const nextName =
                    [updated.firstName, updated.lastName].filter(Boolean).join(' ').trim() ||
                    nextUsername ||
                    'Мой профиль';
                  setProfile((prev) =>
                    prev
                      ? {
                          ...prev,
                          name: nextName,
                          firstName: updated.firstName,
                          lastName: updated.lastName,
                          username: nextUsername,
                          bio: updated.about || undefined,
                          birthday: updated.birthday,
                        }
                      : prev
                  );
                  setEditing(false);
                  onProfileUpdated?.(updated);
                }}
              />
            ) : (
            <div className="mt-5">
              {profile.personalChannel && (
                <TelegramPersonalChannelCard
                  channel={profile.personalChannel}
                  onOpen={(ch) => {
                    if (ch.username && onOpenUsername) {
                      onClose();
                      onOpenUsername(ch.username);
                    } else if (onOpenChat) {
                      onClose();
                      onOpenChat(ch.id, ch.title, false);
                    }
                  }}
                  className="mb-3.5"
                />
              )}

              <TelegramProfileInfoCard
                phone={profile.phone}
                username={profile.username}
                birthday={profile.birthday}
                bio={profile.bio}
                accountId={profile.id}
                participantsCount={profile.participantsCount}
                isChannel={profile.isChannel}
                isGroup={profile.isGroup}
                displayName={displayName}
                copiedField={copiedField}
                onCopy={handleCopy}
                onOpenUsername={onOpenUsername}
                onOpenPhone={onOpenPhone}
                onNotify={onNotify}
              />

              <ProfilePublicationsSection
                peerId={profile.isSelf ? telegramService.getMyId() || profile.id : profile.id}
                peerName={displayName}
                isSelf={isMe}
                isPremium={Boolean(profile.isPremium)}
                onOpenStoryGroup={onOpenStoryGroup}
                onNotify={onNotify}
                className="mt-4"
              />

              <ProfileSharedTabs
                peerId={profile.isSelf ? telegramService.getMyId() || profile.id : profile.id}
                isUser={profile.isUser}
                isBot={profile.isBot}
                isSelf={isMe}
                gifts={gifts}
                giftsTotalCount={giftsTotalCount}
                hasMoreGifts={Boolean(giftsNextOffset)}
                giftsLoading={giftsLoading}
                giftsLoadingMore={giftsLoadingMore}
                onLoadAllGifts={handleLoadAllGifts}
                onShowInChat={onShowMessageInChat}
                onForwardMessage={onForwardMessage}
                onOpenProfile={onOpenProfile}
                onNotify={onNotify}
              />
            </div>
            )
          ) : (
            <p className="mt-6 text-center text-xs text-[#6B7280]">
              Не удалось загрузить информацию профиля
            </p>
          )}

          {isMe && (onAddAccount || onSwitchAccount) && (
            <div className="mt-5 border-t border-white/[0.1] pt-4 space-y-2.5">
              <AccountSwitcher
                accounts={accounts}
                activeAccountId={activeAccountId}
                maxAccounts={maxAccounts}
                switchingAccountId={
                  switchingAccountId ?? (switchingAccount ? '__busy__' : null)
                }
                onSwitchAccount={onSwitchAccount}
                onAddAccount={onAddAccount}
                onRemoveAccount={onRemoveAccount}
              />

              <p className="pt-1 text-center text-[11px] leading-relaxed text-[rgba(255,255,255,0.45)]">
                Выход завершает только сессию этого аккаунта — остальные сохранённые аккаунты и устройства останутся в сети.
              </p>
            </div>
          )}
        </div>
        </>
        )}
      </div>

      {confirmBlockOpen && profile && (
        <div
          className="luna-ios-scrim fixed inset-0 z-[68] flex items-center justify-center p-4 animate-backdrop-in"
          onClick={() => !blockBusy && setConfirmBlockOpen(false)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="profile-block-title"
            data-no-flow=""
            className="luna-ios-modal animate-modal-in"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 id="profile-block-title" className="luna-ios-modal-title">
              {profile.isBot
                ? 'Остановить и заблокировать?'
                : 'Заблокировать пользователя?'}
            </h4>
            <p className="luna-ios-modal-body">
              {profile.isBot
                ? `${profile.name} перестанет присылать вам сообщения. Вы сможете перезапустить его позже.`
                : `${profile.name} не сможет писать вам сообщения, видеть статус и звонить.`}
            </p>

            <div className="luna-ios-modal-actions">
              <button
                type="button"
                disabled={blockBusy}
                onClick={() => setConfirmBlockOpen(false)}
                className="luna-ios-modal-btn"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={blockBusy}
                onClick={() => void handleConfirmBlock()}
                className="luna-ios-modal-btn luna-ios-modal-btn-danger !px-2 !text-[14px]"
              >
                {blockBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : profile.isBot ? (
                  'Остановить'
                ) : (
                  'Заблокировать'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {contactDialogMode && profile && (
        <div
          className="fixed inset-0 z-[68] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-backdrop-in"
          onClick={() => !contactBusy && setContactDialogMode(null)}
        >
          <form
            className="glass-card w-full max-w-sm rounded-3xl p-5 animate-modal-in space-y-4"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              void handleSaveContact();
            }}
          >
            <div className="flex items-center gap-3">
              <Avatar
                id={profile.id}
                title={displayName}
                size="md"
                online={false}
                showStatus={false}
              />
              <div className="min-w-0">
                <h4 className="text-[15px] font-semibold text-[#F3F4F6]">
                  {contactDialogMode === 'edit'
                    ? 'Изменить контакт'
                    : 'Добавить контакт'}
                </h4>
                {(profile.username || profile.phone) && (
                  <p className="mt-0.5 truncate text-[12px] text-[#9CA3AF]">
                    {profile.username ? `@${profile.username}` : profile.phone}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="mb-1 block text-[11.5px] font-medium text-[#9CA3AF]">
                  Имя
                </label>
                <input
                  type="text"
                  autoFocus
                  value={contactFirstName}
                  onChange={(e) => setContactFirstName(e.target.value)}
                  placeholder="Имя контакта"
                  maxLength={64}
                  disabled={contactBusy}
                  className="w-full rounded-xl border border-white/[0.12] bg-white/[0.06] px-3.5 py-2.5 text-[13.5px] text-[#F3F4F6] placeholder:text-[#6B7280] focus:border-[#38BDF8]/60 focus:outline-none disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-medium text-[#9CA3AF]">
                  Фамилия (необязательно)
                </label>
                <input
                  type="text"
                  value={contactLastName}
                  onChange={(e) => setContactLastName(e.target.value)}
                  placeholder="Фамилия"
                  maxLength={64}
                  disabled={contactBusy}
                  className="w-full rounded-xl border border-white/[0.12] bg-white/[0.06] px-3.5 py-2.5 text-[13.5px] text-[#F3F4F6] placeholder:text-[#6B7280] focus:border-[#38BDF8]/60 focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={contactBusy}
                onClick={() => setContactDialogMode(null)}
                className="dark-glass-btn tap-bounce h-9 rounded-xl px-4 text-[13px] font-medium text-[#E5E7EB] disabled:opacity-50 cursor-pointer"
              >
                Отменить
              </button>
              <button
                type="submit"
                disabled={contactBusy || !contactFirstName.trim()}
                className="tap-bounce inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#38BDF8]/40 bg-[#38BDF8]/20 px-4 text-[13px] font-semibold text-[#7DD3FC] hover:bg-[#38BDF8]/30 disabled:opacity-50 cursor-pointer"
              >
                {contactBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  'ОК'
                )}
              </button>
            </div>
          </form>
        </div>
      )}
      {profile && (profile.isGroup || profile.isChannel) && (
        <>
          <GroupAdminModal
            open={adminModalOpen}
            chatId={profile.id}
            chatTitle={profile.name}
            initialPage={adminModalPage}
            onClose={() => setAdminModalOpen(false)}
            onNotify={onNotify}
            onBalanceLoaded={(bal) => setChannelBalance(bal)}
            onOpenUserProfile={(uid, name) => {
              setAdminModalOpen(false);
              onOpenProfile?.(uid, name);
            }}
            onUpdatedTitle={(newTitle) =>
              setProfile((prev) => (prev ? {...prev, name: newTitle} : prev))
            }
            onOpenChannel={(ch) => {
              setAdminModalOpen(false);
              onClose();
              onOpenChat?.(ch.id, ch.title, false);
            }}
          />
          <GroupCallOverlay
            open={groupCallOpen}
            chatId={profile.id}
            chatTitle={profile.name}
            isChannel={Boolean(profile.isChannel)}
            onClose={() => setGroupCallOpen(false)}
            onNotify={onNotify}
          />
          {channelQrOpen && channelUsername && (
            <UsernameQrModal
              username={channelUsername}
              displayName={displayName}
              onClose={() => setChannelQrOpen(false)}
              onNotify={onNotify}
            />
          )}
          {confirmLeaveChannelOpen && profile.isChannel && (
            <div
              className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-backdrop-in"
              onClick={(e) => {
                e.stopPropagation();
                if (!channelMembershipBusy) setConfirmLeaveChannelOpen(false);
              }}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-[320px] rounded-[24px] border border-white/[0.16] bg-[#14171D]/92 p-5 shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.22),0_24px_64px_rgba(0,0,0,0.72)] backdrop-blur-2xl animate-modal-in"
              >
                <h5 className="text-center text-[17px] font-semibold text-white">
                  Покинуть канал?
                </h5>
                <p className="mt-2 text-center text-[13.5px] leading-snug text-white/55">
                  Вы уверены, что хотите отписаться от канала «{displayName}»?
                </p>
                <div className="mt-5 flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={channelMembershipBusy}
                    onClick={() => void handleLeaveChannel()}
                    className="tap-bounce flex h-11 w-full items-center justify-center rounded-2xl border border-[#FF453A]/35 bg-[#FF453A]/15 text-[15px] font-semibold text-[#FF453A] transition-colors hover:bg-[#FF453A]/25 disabled:opacity-60 cursor-pointer"
                  >
                    {channelMembershipBusy ? (
                      <Loader2 className="h-4.5 w-4.5 animate-spin" />
                    ) : (
                      'Покинуть канал'
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={channelMembershipBusy}
                    onClick={() => setConfirmLeaveChannelOpen(false)}
                    className="tap-bounce flex h-11 w-full items-center justify-center rounded-2xl border border-white/[0.14] bg-white/[0.08] text-[15px] font-medium text-white/90 transition-colors hover:bg-white/[0.13] disabled:opacity-60 cursor-pointer"
                  >
                    Отмена
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
      {profile &&
        profile.isUser &&
        !profile.isBot &&
        !profile.isChannel &&
        !profile.isGroup &&
        !profile.isSelf && (
        <ProfileAnalysisModal
          open={analysisOpen}
          profile={profile}
          onClose={() => setAnalysisOpen(false)}
          onOpenChat={(id, title) => {
            setAnalysisOpen(false);
            onClose();
            onOpenChat?.(id, title, false);
          }}
          onOpenUsername={
            onOpenUsername
              ? (username) => {
                  setAnalysisOpen(false);
                  onClose();
                  onOpenUsername(username);
                }
              : undefined
          }
          onNotify={onNotify}
        />
      )}
    </div>
  );
};
