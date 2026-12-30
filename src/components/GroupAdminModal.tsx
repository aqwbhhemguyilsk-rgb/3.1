import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  BarChart3,
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clock,
  Copy,
  Crown,
  Eye,
  FileText,
  Globe,
  Heart,
  History,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  Lock,
  MessageCircle,
  MessageSquare,
  Mic,
  MicOff,
  MoreHorizontal,
  Music,
  Pin,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Smile,
  Sparkles,
  Star,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
  Zap,
} from 'lucide-react';
import {Api} from 'teleproto';
import {telegramService} from '../services/telegramClient';
import {
  applyBoostToPeer,
  checkChannelUsername,
  createExportedInvite,
  deleteChatOrChannel,
  demoteParticipantAdmin,
  fetchAdminLog,
  fetchBoostsStatus,
  fetchChannelRecommendations,
  fetchChannelStarsBalance,
  fetchChatStats,
  fetchDiscussionGroups,
  fetchExportedInvites,
  fetchGroupAdminOverview,
  fetchGroupParticipants,
  fetchJoinRequests,
  handleJoinRequest,
  revokeExportedInvite,
  setChannelDiscussionGroup,
  setChatHistoryTTL,
  updateChannelAntiSpam,
  updateChannelForum,
  updateChannelJoinRequest,
  updateChannelJoinToSend,
  updateChannelParticipantsHidden,
  updateChannelPreHistoryHidden,
  updateChannelSignatures,
  updateChannelSlowMode,
  updateChannelUsername,
  updateChatAbout,
  updateChatDefaultBannedRights,
  updateChatNoForwards,
  updateChatPhoto,
  updateChatReactions,
  updateChatTitle,
  updateParticipantAdmin,
  updateParticipantRestriction,
  type AdminLogEventItem,
  type AdminRightsInput,
  type BoostsStatusInfo,
  type ChannelStarsBalanceInfo,
  type ChannelStatsInfo,
  type ChatReactionsMode,
  type DefaultPermissionsState,
  type DiscussionGroupCandidate,
  type ExportedInviteItem,
  type GroupAdminOverview,
  type GroupParticipantItem,
  type JoinRequestItem,
  type RecommendedChannelItem,
} from '../services/groupAdminService';
import {AvatarCropModal} from './AvatarCropModal';
import {
  getAvailableReactionsList,
  loadAvailableReactions,
  translateReactionError,
  type AvailableReactionMeta,
} from '../services/reactionsService';
import {generateLinkQrDataUrl} from '../services/qrAuthService';
import {copyTextUniversal} from '../services/storiesService';
import {Share} from '@capacitor/share';
import {Capacitor} from '@capacitor/core';
import {hapticImpactLight, hapticSelection, pushBackHandler} from '../utils/native';
import {Avatar} from './Avatar';
import {
  fetchInstalledEmojiPacks,
  getCachedEmojiPackDocs,
  getCachedInstalledEmojiPacks,
  registerCustomEmojiDocument,
  setCachedEmojiPackDocs,
  type EmojiPackSummary,
} from '../services/customEmojiService';
import {AnimatedCustomEmoji} from './AnimatedCustomEmoji';
import {ChannelStatsView} from './ChannelStatsView';
import {TgEmoji, TgStarIcon} from './TgEmoji';
import {
  TgBadge,
  TgSettingsGroup,
  TgSettingsRow,
  TgSettingsToggleRow,
} from './settings/SettingsPrimitives';

interface GroupAdminModalProps {
  open: boolean;
  chatId: string;
  chatTitle: string;
  initialPage?: AdminPage;
  onClose: () => void;
  onNotify?: (msg: string) => void;
  onUpdatedTitle?: (title: string) => void;
  onOpenChannel?: (channel: RecommendedChannelItem) => void;
  onOpenUserProfile?: (userId: string, name?: string) => void;
  onBalanceLoaded?: (balance: number) => void;
}

export type AdminPage =
  | 'main'
  | 'type'
  | 'discussion'
  | 'reactions'
  | 'permissions'
  | 'admins'
  | 'admin_edit'
  | 'members'
  | 'removed'
  | 'invites'
  | 'recent'
  | 'boosts'
  | 'stats'
  | 'similar'
  | 'balance';

const SLOW_MODE_OPTIONS = [
  {sec: 0, label: 'Выкл.'},
  {sec: 10, label: '10с'},
  {sec: 30, label: '30с'},
  {sec: 60, label: '1м'},
  {sec: 300, label: '5м'},
  {sec: 900, label: '15м'},
  {sec: 3600, label: '1ч'},
];

const INVITE_EXPIRE_OPTIONS = [
  {sec: 0, label: 'Без срока'},
  {sec: 3600, label: '1 час'},
  {sec: 86400, label: '1 день'},
  {sec: 604800, label: '7 дней'},
];

const MUTE_DURATION_OPTIONS = [
  {sec: 3600, label: '1 час'},
  {sec: 86400, label: '1 день'},
  {sec: 604800, label: '7 дней'},
  {sec: 0, label: 'Навсегда'},
];

const LOG_CATEGORIES: Array<{id: 'all' | AdminLogEventItem['category']; label: string}> = [
  {id: 'all', label: 'Все'},
  {id: 'messages', label: 'Сообщения'},
  {id: 'members', label: 'Участники'},
  {id: 'admins', label: 'Админы'},
  {id: 'settings', label: 'Настройки'},
  {id: 'invites', label: 'Ссылки'},
];

const PAGE_TITLES: Record<AdminPage, string> = {
  main: 'Управление',
  type: 'Тип группы',
  discussion: 'Обсуждение',
  reactions: 'Реакции',
  permissions: 'Разрешения',
  admins: 'Администраторы',
  admin_edit: 'Права администратора',
  members: 'Участники',
  removed: 'Чёрный список',
  invites: 'Пригласительные ссылки',
  recent: 'Недавние действия',
  boosts: 'Голоса (Бусты)',
  stats: 'Статистика',
  similar: 'Похожие каналы',
  balance: 'Баланс',
};

const FALLBACK_REACTION_EMOJIS = [
  '👍', '👎', '❤️', '🔥', '🥰', '👏', '😁', '🤔', '🤯', '😱',
  '🤬', '😢', '🎉', '🤩', '🤮', '💩', '🙏', '👌', '🕊', '🤡',
  '🥱', '🥴', '😍', '🐳', '❤️‍🔥', '🌚', '🌭', '💯', '🤣', '⚡',
  '🍌', '🏆', '💔', '🤨', '😐', '🍓', '🍾', '💋', '🖕', '😈',
  '😴', '😭', '🤓', '👻', '👨‍💻', '👀', '🎃', '🙈', '😇', '😨',
  '🤝', '✍️', '🤗', '🫡', '🎅', '🎄', '☃️', '💅', '🤪', '🗿',
  '🆒', '💘', '🙉', '🦄', '😘', '💊', '🙊', '😎', '👾', '🤷',
  '😡',
];

function formatStarTxDate(unixSec: number): string {
  if (!unixSec) return '';
  try {
    const d = new Date(unixSec * 1000);
    const now = new Date();
    const sameYear = d.getFullYear() === now.getFullYear();
    const datePart = d.toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'short',
      ...(sameYear ? {} : {year: 'numeric'}),
    });
    const timePart = d.toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
    });
    return `${datePart}, ${timePart}`;
  } catch {
    return '';
  }
}

function formatSlowModeShort(sec: number): string {
  if (!sec || sec <= 0) return 'Выкл.';
  if (sec < 60) return `${sec}с`;
  if (sec < 3600) return `${Math.round(sec / 60)}м`;
  return `${Math.round(sec / 3600)}ч`;
}

function formatTtlShort(sec?: number): string {
  if (!sec || sec <= 0) return 'Выкл.';
  if (sec === 86400) return '1 день';
  if (sec === 604800) return '1 нед.';
  if (sec === 2592000) return '1 месяц';
  if (sec % 86400 === 0) return `${sec / 86400} дн.`;
  if (sec % 3600 === 0) return `${sec / 3600} ч.`;
  return `${Math.max(1, Math.round(sec / 60))} мин.`;
}

function formatInviteDisplay(link: string): string {
  const clean = link.replace(/^https?:\/\//, '');
  if (clean.length <= 22) return clean;
  return `${clean.slice(0, 11)}...${clean.slice(-7)}`;
}

async function shareLinkUniversal(link: string, notify?: (msg: string) => void): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Share.share({url: link, title: link});
      return;
    } catch {
      // Fallback to copy
    }
  } else if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({url: link});
      return;
    } catch {
      // User dismissed or unsupported -> copy fallback below
    }
  }
  await copyTextUniversal(link);
  notify?.('Ссылка скопирована');
}

function pluralReactionsRu(count: number): string {
  const n = Math.abs(count) % 100;
  const n1 = n % 10;
  if (n > 10 && n < 20) return 'реакций';
  if (n1 > 1 && n1 < 5) return 'реакции';
  if (n1 === 1) return 'реакция';
  return 'реакций';
}

const IosGreenSwitch: React.FC<{
  checked: boolean;
  disabled?: boolean;
  label: string;
  onToggle: () => void;
}> = ({checked, disabled, label, onToggle}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => {
      hapticSelection();
      onToggle();
    }}
    className={`relative inline-flex h-[32px] w-[54px] shrink-0 items-center rounded-full p-[3px] transition-all duration-200 cursor-pointer disabled:opacity-55 ${
      checked
        ? 'bg-[#30D158] shadow-[inset_0_1px_1px_rgba(255,255,255,0.28),0_2px_10px_rgba(48,209,88,0.28)]'
        : 'border border-white/[0.14] bg-white/[0.14] shadow-[inset_0_1px_2px_rgba(0,0,0,0.35)]'
    }`}
  >
    <span
      className={`h-[26px] w-[30px] rounded-full bg-white shadow-[0_2px_8px_rgba(0,0,0,0.32)] transition-transform duration-200 ease-out ${
        checked ? 'translate-x-[18px]' : 'translate-x-0'
      }`}
    />
  </button>
);

export const GroupAdminModal: React.FC<GroupAdminModalProps> = ({
  open,
  chatId,
  chatTitle,
  initialPage = 'main',
  onClose,
  onNotify,
  onUpdatedTitle,
  onOpenChannel,
  onOpenUserProfile,
  onBalanceLoaded,
}) => {
  const [page, setPage] = useState<AdminPage>(initialPage);
  const [, setPageHistory] = useState<AdminPage[]>([]);
  const [overview, setOverview] = useState<GroupAdminOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Basic Info
  const [title, setTitle] = useState(chatTitle);
  const [about, setAbout] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [cropSourceFile, setCropSourceFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Type & Username
  const [isPublicMode, setIsPublicMode] = useState(false);
  const [usernameInput, setUsernameInput] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<{
    checking: boolean;
    available?: boolean;
    message?: string;
  }>({checking: false});

  // Discussion groups
  const [discussionGroups, setDiscussionGroups] = useState<DiscussionGroupCandidate[]>([]);
  const [discussionBusy, setDiscussionBusy] = useState<string | null>(null);

  // Reactions
  const [rxMode, setRxMode] = useState<ChatReactionsMode>('all');
  const [rxCustom, setRxCustom] = useState(false);
  const [rxPaid, setRxPaid] = useState(false);
  const [rxSelected, setRxSelected] = useState<string[]>([]);
  const [rxCustomIds, setRxCustomIds] = useState<string[]>([]);
  const [rxLimit, setRxLimit] = useState<number>(11);
  const [rxPickerOpen, setRxPickerOpen] = useState(false);
  const [rxPickerTab, setRxPickerTab] = useState<'standard' | 'custom'>('standard');
  const [rxEmojiPacks, setRxEmojiPacks] = useState<EmojiPackSummary[]>(() =>
    getCachedInstalledEmojiPacks()
  );
  const [rxActivePackId, setRxActivePackId] = useState<string>('');
  const [rxPackDocs, setRxPackDocs] = useState<Api.Document[]>([]);
  const [rxPacksLoading, setRxPacksLoading] = useState(false);
  const [rxPackDocsLoading, setRxPackDocsLoading] = useState(false);
  const [availableRx, setAvailableRx] = useState<AvailableReactionMeta[]>(() =>
    getAvailableReactionsList()
  );

  // Channel stars balance
  const [balanceInfo, setBalanceInfo] = useState<ChannelStarsBalanceInfo | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);

  // Default permissions
  const [permsDraft, setPermsDraft] = useState<DefaultPermissionsState | null>(null);

  // Participants / Admins / Removed
  const [adminsList, setAdminsList] = useState<GroupParticipantItem[]>([]);
  const [membersList, setMembersList] = useState<GroupParticipantItem[]>([]);
  const [removedTab, setRemovedTab] = useState<'kicked' | 'banned'>('kicked');
  const [removedList, setRemovedList] = useState<GroupParticipantItem[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [memberBusyId, setMemberBusyId] = useState<string | null>(null);
  const [muteTarget, setMuteTarget] = useState<GroupParticipantItem | null>(null);

  // Admin editor
  const [editingAdmin, setEditingAdmin] = useState<GroupParticipantItem | null>(null);
  const [editRank, setEditRank] = useState('');
  const [editRights, setEditRights] = useState<AdminRightsInput>({});

  // Invites & Join requests
  const [invites, setInvites] = useState<ExportedInviteItem[]>([]);
  const [joinRequests, setJoinRequests] = useState<JoinRequestItem[]>([]);
  const [inviteTitle, setInviteTitle] = useState('');
  const [inviteLimit, setInviteLimit] = useState('');
  const [inviteExpireSec, setInviteExpireSec] = useState(0);
  const [inviteReqNeeded, setInviteReqNeeded] = useState(false);
  const [showNewInviteForm, setShowNewInviteForm] = useState(false);
  const [inviteActionMenuLink, setInviteActionMenuLink] = useState<string | null>(null);
  const [qrPreview, setQrPreview] = useState<{link: string; url: string} | null>(null);

  // Admin log, Boosts, Stats, Similar
  const [adminLog, setAdminLog] = useState<AdminLogEventItem[]>([]);
  const [logFilter, setLogFilter] = useState<'all' | AdminLogEventItem['category']>('all');
  const [boosts, setBoosts] = useState<BoostsStatusInfo | null>(null);
  const [boostsLoading, setBoostsLoading] = useState(false);
  const [boostsError, setBoostsError] = useState<string | null>(null);
  const [stats, setStats] = useState<ChannelStatsInfo | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [recs, setRecs] = useState<RecommendedChannelItem[]>([]);

  // Delete confirmation
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingChat, setDeletingChat] = useState(false);

  const navigateTo = useCallback(
    (next: AdminPage) => {
      hapticSelection();
      setError(null);
      setPageHistory((prev) => [...prev, page]);
      setPage(next);
    },
    [page]
  );

  const navigateBack = useCallback(() => {
    hapticSelection();
    setError(null);
    if (qrPreview) {
      setQrPreview(null);
      return;
    }
    if (muteTarget) {
      setMuteTarget(null);
      return;
    }
    if (confirmDeleteOpen) {
      setConfirmDeleteOpen(false);
      return;
    }
    setPageHistory((prev) => {
      if (prev.length === 0) {
        onClose();
        return prev;
      }
      const next = prev[prev.length - 1];
      setPage(next);
      return prev.slice(0, -1);
    });
  }, [confirmDeleteOpen, muteTarget, onClose, qrPreview]);

  const loadOverview = useCallback(async () => {
    const client = telegramService.getRawClient();
    if (!client) return;
    setLoading(true);
    setError(null);
    try {
      const ov = await fetchGroupAdminOverview(client, chatId);
      setOverview(ov);
      setTitle(ov.title || chatTitle);
      setAbout(ov.about || '');
      setIsPublicMode(Boolean(ov.username));
      setUsernameInput(ov.username || '');
      setRxMode(ov.reactionsMode);
      setRxCustom(ov.allowCustomReactions);
      setRxSelected(ov.selectedReactionEmojis ?? []);
      setRxCustomIds(ov.selectedCustomReactionIds ?? []);
      setRxPaid(ov.paidReactionsAvailable);
      setRxLimit(
        typeof ov.reactionsLimit === 'number' && ov.reactionsLimit >= 1
          ? Math.max(1, Math.min(11, Math.round(ov.reactionsLimit)))
          : 11
      );
      setRxPickerOpen(false);
      setPermsDraft({...ov.defaultPermissions});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить данные чата');
    } finally {
      setLoading(false);
    }
  }, [chatId, chatTitle]);

  const loadAdmins = useCallback(async () => {
    const client = telegramService.getRawClient();
    if (!client) return;
    setLoading(true);
    try {
      const list = await fetchGroupParticipants(client, chatId, 100, 'admins');
      list.sort((a, b) => (a.role === 'creator' ? -1 : b.role === 'creator' ? 1 : 0));
      setAdminsList(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить администраторов');
    } finally {
      setLoading(false);
    }
  }, [chatId]);

  const loadMembers = useCallback(
    async (query = '') => {
      const client = telegramService.getRawClient();
      if (!client) return;
      setLoading(true);
      try {
        const list = await fetchGroupParticipants(client, chatId, 100, 'recent', query);
        setMembersList(list);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Не удалось загрузить участников');
      } finally {
        setLoading(false);
      }
    },
    [chatId]
  );

  const loadRemoved = useCallback(
    async (kind: 'kicked' | 'banned') => {
      const client = telegramService.getRawClient();
      if (!client) return;
      setLoading(true);
      try {
        const list = await fetchGroupParticipants(client, chatId, 100, kind);
        setRemovedList(list);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Не удалось загрузить список');
      } finally {
        setLoading(false);
      }
    },
    [chatId]
  );

  const loadInvites = useCallback(async () => {
    const client = telegramService.getRawClient();
    if (!client) return;
    setLoading(true);
    try {
      const [invList, reqList] = await Promise.all([
        fetchExportedInvites(client, chatId, false).catch(() => []),
        fetchJoinRequests(client, chatId).catch(() => []),
      ]);
      setInvites(invList);
      setJoinRequests(reqList);
    } finally {
      setLoading(false);
    }
  }, [chatId]);

  const loadDiscussion = useCallback(async () => {
    const client = telegramService.getRawClient();
    if (!client) return;
    setLoading(true);
    try {
      const groups = await fetchDiscussionGroups(client);
      setDiscussionGroups(groups);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить группы');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadRecentLog = useCallback(async () => {
    const client = telegramService.getRawClient();
    if (!client) return;
    setLoading(true);
    try {
      const list = await fetchAdminLog(client, chatId, 60);
      setAdminLog(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Журнал действий недоступен');
    } finally {
      setLoading(false);
    }
  }, [chatId]);

  const loadBoosts = useCallback(async (silent = false) => {
    const client = telegramService.getRawClient();
    if (!client) return;
    setBoostsLoading(true);
    setBoostsError(null);
    if (!silent) setLoading(true);
    try {
      const b = await fetchBoostsStatus(client, chatId);
      setBoosts(b);
      if (!b) {
        setBoostsError('Не удалось получить уровень бустов');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось загрузить бусты';
      setBoostsError(msg);
      if (!silent) setError(msg);
    } finally {
      setBoostsLoading(false);
      if (!silent) setLoading(false);
    }
  }, [chatId]);

  const loadStats = useCallback(async () => {
    const client = telegramService.getRawClient();
    if (!client || !overview || overview.isBasicChat) return;
    setLoading(true);
    setStatsError(null);
    try {
      const s = await fetchChatStats(client, chatId, overview.isChannel);
      setStats(s);
      if (!s) {
        setStatsError('Статистика пока недоступна для этого чата');
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Статистика пока недоступна для этого чата';
      setStatsError(msg);
      setStats(null);
    } finally {
      setLoading(false);
    }
  }, [chatId, overview]);

  const loadSimilar = useCallback(async () => {
    const client = telegramService.getRawClient();
    if (!client) return;
    setLoading(true);
    try {
      const list = await fetchChannelRecommendations(client, chatId);
      setRecs(list);
    } catch {
      setRecs([]);
    } finally {
      setLoading(false);
    }
  }, [chatId]);

  const loadBalance = useCallback(async () => {
    const client = telegramService.getRawClient();
    if (!client) return;
    setBalanceLoading(true);
    setError(null);
    try {
      const info = await fetchChannelStarsBalance(client, chatId);
      for (const item of info.entities) {
        telegramService.registerEntity(item.id, item.entity);
      }
      setBalanceInfo(info);
      onBalanceLoaded?.(info.balance);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Баланс звёзд недоступен для этого канала'
      );
    } finally {
      setBalanceLoading(false);
    }
  }, [chatId, onBalanceLoaded]);

  const backRefs = useRef({
    page,
    initialPage,
    qrPreview,
    muteTarget,
    confirmDeleteOpen,
    navigateBack,
    onClose,
  });
  backRefs.current = {
    page,
    initialPage,
    qrPreview,
    muteTarget,
    confirmDeleteOpen,
    navigateBack,
    onClose,
  };

  useEffect(() => {
    if (!open) return;
    setPage(initialPage);
    setPageHistory([]);
    setQrPreview(null);
    setMuteTarget(null);
    setConfirmDeleteOpen(false);
    setShowNewInviteForm(false);
    setMemberSearch('');
    setBoosts(null);
    setBoostsLoading(false);
    setBoostsError(null);
    void loadOverview();

    const handleBack = () => {
      const r = backRefs.current;
      if (r.qrPreview) {
        setQrPreview(null);
        return true;
      }
      if (r.muteTarget) {
        setMuteTarget(null);
        return true;
      }
      if (r.confirmDeleteOpen) {
        setConfirmDeleteOpen(false);
        return true;
      }
      if (r.page !== 'main' && r.page !== r.initialPage) {
        r.navigateBack();
        return true;
      }
      r.onClose();
      return true;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        handleBack();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    const removeBack = pushBackHandler(handleBack);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      removeBack();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, chatId]);

  useEffect(() => {
    if (!open) return;
    if (page === 'admins') void loadAdmins();
    if (page === 'members') void loadMembers(memberSearch);
    if (page === 'removed') void loadRemoved(removedTab);
    if (page === 'invites' || page === 'type' || page === 'main') void loadInvites();
    if (page === 'discussion') void loadDiscussion();
    if (page === 'recent') void loadRecentLog();
    if (page === 'boosts') void loadBoosts();
    if (page === 'stats') void loadStats();
    if (page === 'similar') void loadSimilar();
    if (page === 'balance') void loadBalance();
    if (page === 'reactions') {
      const client = telegramService.getRawClient();
      if (client) {
        void loadAvailableReactions(client).then((list) => {
          if (list.length > 0) setAvailableRx(list);
        });
      }
      setRxPickerOpen(false);
      if (overview && !overview.isBasicChat) {
        void loadBoosts(true);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, page, removedTab]);

  useEffect(() => {
    if (!open || page !== 'reactions' || !overview || overview.isBasicChat) return;
    if (boosts === null && !boostsLoading && !boostsError) {
      void loadBoosts(true);
    }
  }, [open, page, overview, boosts, boostsLoading, boostsError, loadBoosts]);

  const loadReactionEmojiPack = useCallback(async (pack: EmojiPackSummary) => {
    setRxActivePackId(pack.id);
    const cached = getCachedEmojiPackDocs(pack.id);
    if (cached) {
      setRxPackDocs(cached);
      return;
    }
    const client = telegramService.getRawClient();
    if (!client) return;
    setRxPackDocsLoading(true);
    try {
      const res = await client.invoke(
        new Api.messages.GetStickerSet({
          stickerset: pack.inputStickerSet,
          hash: 0,
        })
      );
      if (res instanceof Api.messages.StickerSet) {
        const docs = res.documents.filter(
          (d): d is Api.Document => d instanceof Api.Document
        );
        for (const d of docs) registerCustomEmojiDocument(d);
        setCachedEmojiPackDocs(pack.id, docs);
        setRxPackDocs(docs);
      } else {
        setRxPackDocs([]);
      }
    } catch {
      setRxPackDocs([]);
    } finally {
      setRxPackDocsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open || page !== 'reactions' || !rxPickerOpen || rxPickerTab !== 'custom') return;
    if (!overview || overview.isBasicChat || (boosts?.level ?? 0) < 1) return;
    const client = telegramService.getRawClient();
    if (!client) return;
    let cancelled = false;
    const cached = getCachedInstalledEmojiPacks();
    if (cached.length > 0) {
      setRxEmojiPacks(cached);
      if (!rxActivePackId) {
        void loadReactionEmojiPack(cached[0]);
      }
    }
    setRxPacksLoading(cached.length === 0);
    void fetchInstalledEmojiPacks(client)
      .then((packs) => {
        if (cancelled) return;
        setRxEmojiPacks(packs);
        if (packs.length > 0 && !rxActivePackId) {
          void loadReactionEmojiPack(packs[0]);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setRxPacksLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, page, rxPickerOpen, rxPickerTab, rxActivePackId, loadReactionEmojiPack, overview, boosts?.level]);

  // Debounced member search
  useEffect(() => {
    if (!open || page !== 'members') return;
    const t = window.setTimeout(() => {
      void loadMembers(memberSearch);
    }, 320);
    return () => window.clearTimeout(t);
  }, [memberSearch, open, page, loadMembers]);

  const infoDirty = useMemo(() => {
    if (!overview) return false;
    return (
      title.trim() !== (overview.title || '').trim() ||
      about.trim() !== (overview.about || '').trim()
    );
  }, [about, overview, title]);

  const filteredLog = useMemo(() => {
    if (logFilter === 'all') return adminLog;
    return adminLog.filter((ev) => ev.category === logFilter);
  }, [adminLog, logFilter]);

  if (!open || typeof document === 'undefined') return null;

  const handleSaveInfo = async () => {
    const client = telegramService.getRawClient();
    if (!client || saving || !overview) return;
    setSaving(true);
    setError(null);
    try {
      const nextTitle = title.trim();
      const nextAbout = about.trim();
      if (nextTitle && nextTitle !== overview.title) {
        await updateChatTitle(client, chatId, nextTitle);
        onUpdatedTitle?.(nextTitle);
      }
      if (nextAbout !== (overview.about || '').trim()) {
        await updateChatAbout(client, chatId, nextAbout);
      }
      setOverview((prev) => (prev ? {...prev, title: nextTitle, about: nextAbout} : prev));
      onNotify?.('Изменения сохранены');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить изменения');
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify?.('Выберите изображение для аватарки');
      return;
    }
    setCropSourceFile(file);
  };

  const handleConfirmCroppedPhoto = async (croppedFile: File, previewUrl: string) => {
    setCropSourceFile(null);
    const client = telegramService.getRawClient();
    if (!client) {
      URL.revokeObjectURL(previewUrl);
      return;
    }
    setPhotoBusy(true);
    try {
      const blob = await updateChatPhoto(client, chatId, croppedFile);
      telegramService.setCachedChatAvatar(chatId, blob);
      onNotify?.('Фотография обновлена');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Не удалось обновить фото');
    } finally {
      URL.revokeObjectURL(previewUrl);
      setPhotoBusy(false);
    }
  };

  const safeToggle = async (
    label: string,
    fn: () => Promise<void>,
    patch: Partial<GroupAdminOverview>
  ) => {
    if (!overview) return;
    setSaving(true);
    try {
      await fn();
      setOverview((prev) => (prev ? {...prev, ...patch} : prev));
      onNotify?.(label);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Недостаточно прав для изменения');
    } finally {
      setSaving(false);
    }
  };

  const handleCheckUsername = async () => {
    const client = telegramService.getRawClient();
    if (!client) return;
    const clean = usernameInput.trim().replace(/^@/, '');
    if (clean === (overview?.username || '')) {
      setUsernameStatus({checking: false, available: true, message: 'Текущая ссылка'});
      return;
    }
    setUsernameStatus({checking: true});
    const res = await checkChannelUsername(client, chatId, clean);
    setUsernameStatus({
      checking: false,
      available: res.available,
      message: res.available ? 'Ссылка свободна' : res.error,
    });
  };

  const handleSaveTypeSettings = async () => {
    const client = telegramService.getRawClient();
    if (!client || !overview) return;
    const nextUser = isPublicMode ? usernameInput.trim().replace(/^@/, '') : '';
    setSaving(true);
    setError(null);
    try {
      if (nextUser !== (overview.username || '')) {
        await updateChannelUsername(client, chatId, nextUser);
        setOverview((prev) => (prev ? {...prev, username: nextUser || undefined} : prev));
      }
      onNotify?.(nextUser ? `Установлена ссылка @${nextUser}` : 'Чат переведён в частный');
      navigateBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось обновить тип чата');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveReactions = async () => {
    const client = telegramService.getRawClient();
    if (!client || !overview) return;
    if (rxMode === 'some' && rxSelected.length === 0 && rxCustomIds.length === 0) {
      setError('Выберите хотя бы одну реакцию или выключите переключатель «Включить реакции»');
      return;
    }

    const boostLevel = !overview.isBasicChat ? (boosts?.level ?? 0) : 0;
    const canUseCustom = !overview.isBasicChat && boosts !== null && boosts.level >= 1;
    const initialCustomSet = new Set(overview.selectedCustomReactionIds ?? []);
    const addedCustomIds =
      rxMode === 'some'
        ? rxCustomIds.filter((id) => !initialCustomSet.has(id))
        : [];

    if (addedCustomIds.length > 0 && !canUseCustom) {
      setError(
        overview.isBasicChat
          ? 'Обычные группы не поддерживают пользовательские (Premium) эмодзи-реакции'
          : 'Для добавления пользовательских (Premium) эмодзи-реакций нужен минимум 1 уровень бустов'
      );
      return;
    }

    if (
      overview.isChannel &&
      rxMode === 'some' &&
      addedCustomIds.length > 0 &&
      rxCustomIds.length > boostLevel
    ) {
      setError(
        `На уровне бустов ${boostLevel} доступно до ${boostLevel} пользовательских реакций`
      );
      return;
    }

    if (
      rxMode === 'all' &&
      rxCustom &&
      !overview.allowCustomReactions &&
      !canUseCustom
    ) {
      setError(
        overview.isBasicChat
          ? 'Обычные группы не поддерживают пользовательские (Premium) эмодзи-реакции'
          : 'Чтобы разрешить пользовательские эмодзи-реакции, нужен минимум 1 уровень бустов'
      );
      return;
    }

    const effectiveAllowCustom =
      rxMode === 'all'
        ? Boolean(rxCustom && (canUseCustom || overview.allowCustomReactions))
        : false;

    setSaving(true);
    setError(null);
    try {
      await updateChatReactions(client, chatId, {
        mode: rxMode,
        allowCustom: effectiveAllowCustom,
        selectedEmojis: rxMode === 'some' ? rxSelected : undefined,
        selectedCustomIds: rxMode === 'some' ? rxCustomIds : undefined,
        reactionsLimit: rxMode === 'none' ? undefined : rxLimit,
        paidEnabled: overview.isChannel ? rxPaid : undefined,
      });
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              reactionsMode: rxMode,
              allowCustomReactions: effectiveAllowCustom,
              selectedReactionEmojis: rxMode === 'some' ? [...rxSelected] : [],
              selectedCustomReactionIds: rxMode === 'some' ? [...rxCustomIds] : [],
              reactionsLimit: rxMode === 'none' ? prev.reactionsLimit : rxLimit,
              paidReactionsAvailable: overview.isChannel ? rxPaid : prev.paidReactionsAvailable,
            }
          : prev
      );
      onNotify?.('Настройки реакций сохранены');
      navigateBack();
    } catch (err) {
      setError(translateReactionError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSavePermissions = async () => {
    const client = telegramService.getRawClient();
    if (!client || !permsDraft) return;
    setSaving(true);
    try {
      await updateChatDefaultBannedRights(client, chatId, permsDraft);
      setOverview((prev) =>
        prev ? {...prev, defaultPermissions: {...permsDraft}} : prev
      );
      onNotify?.('Разрешения участников сохранены');
      navigateBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить разрешения');
    } finally {
      setSaving(false);
    }
  };

  const openAdminEditor = (m: GroupParticipantItem) => {
    hapticSelection();
    setEditingAdmin(m);
    setEditRank(m.rank || '');
    setEditRights(
      m.adminRights
        ? {...m.adminRights}
        : {
            changeInfo: true,
            deleteMessages: true,
            banUsers: !overview?.isChannel,
            inviteUsers: true,
            pinMessages: !overview?.isChannel,
            manageCall: true,
            manageTopics: Boolean(overview?.isForum),
            postMessages: Boolean(overview?.isChannel),
            editMessages: Boolean(overview?.isChannel),
            postStories: Boolean(overview?.isChannel),
            editStories: Boolean(overview?.isChannel),
            deleteStories: Boolean(overview?.isChannel),
            addAdmins: false,
            anonymous: false,
          }
    );
    navigateTo('admin_edit');
  };

  const handleSaveAdminRights = async () => {
    if (!editingAdmin) return;
    const client = telegramService.getRawClient();
    if (!client) return;
    setSaving(true);
    setError(null);
    try {
      await updateParticipantAdmin(client, chatId, editingAdmin.userId, editRights, editRank);
      onNotify?.(`Права для ${editingAdmin.name} обновлены`);
      await loadAdmins();
      navigateBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить права');
    } finally {
      setSaving(false);
    }
  };

  const handleDemoteAdmin = async () => {
    if (!editingAdmin) return;
    const client = telegramService.getRawClient();
    if (!client) return;
    setSaving(true);
    try {
      await demoteParticipantAdmin(client, chatId, editingAdmin.userId);
      onNotify?.(`${editingAdmin.name} больше не администратор`);
      await loadAdmins();
      navigateBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось снять администратора');
    } finally {
      setSaving(false);
    }
  };

  const handleMemberRestrict = async (
    m: GroupParticipantItem,
    mode: 'ban' | 'mute' | 'unban',
    durationSec = 0
  ) => {
    const client = telegramService.getRawClient();
    if (!client) return;
    setMemberBusyId(m.userId);
    const untilDate = durationSec > 0 ? Math.floor(Date.now() / 1000) + durationSec : 0;
    try {
      await updateParticipantRestriction(client, chatId, m.userId, mode, untilDate);
      onNotify?.(
        mode === 'ban'
          ? `${m.name} заблокирован`
          : mode === 'mute'
            ? `${m.name} ограничен`
            : `Ограничения сняты с ${m.name}`
      );
      setMuteTarget(null);
      if (page === 'removed') await loadRemoved(removedTab);
      else await loadMembers(memberSearch);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Недостаточно прав');
    } finally {
      setMemberBusyId(null);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const client = telegramService.getRawClient();
    if (!client) return;
    hapticImpactLight();
    setSaving(true);
    try {
      const created = await createExportedInvite(client, chatId, {
        title: inviteTitle || undefined,
        usageLimit: inviteLimit ? Number(inviteLimit) : undefined,
        expireDate:
          inviteExpireSec > 0 ? Math.floor(Date.now() / 1000) + inviteExpireSec : undefined,
        requestNeeded: inviteReqNeeded,
      });
      setInvites((prev) => [created, ...prev]);
      setInviteTitle('');
      setInviteLimit('');
      setInviteExpireSec(0);
      setInviteReqNeeded(false);
      setShowNewInviteForm(false);
      onNotify?.('Пригласительная ссылка создана');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Не удалось создать ссылку');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteChat = async () => {
    const client = telegramService.getRawClient();
    if (!client) return;
    setDeletingChat(true);
    try {
      await deleteChatOrChannel(client, chatId);
      onNotify?.(overview?.isChannel ? 'Канал удалён' : 'Группа удалена');
      setConfirmDeleteOpen(false);
      onClose();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Не удалось удалить');
    } finally {
      setDeletingChat(false);
    }
  };

  const allowedPermsCount = permsDraft
    ? Object.values(permsDraft).filter(Boolean).length
    : 0;
  const totalPermsCount = permsDraft ? Object.keys(permsDraft).length : 0;

  const isChan = Boolean(overview?.isChannel);
  const chatKindLabel = overview
    ? overview.isChannel
      ? 'Канал'
      : overview.isForum
        ? 'Форум'
        : overview.isMegagroup
          ? 'Супергруппа'
          : 'Группа'
    : '';

  const pageTitle =
    page === 'main'
      ? chatKindLabel || 'Управление'
      : page === 'stats'
        ? overview?.title || chatTitle || 'Статистика'
        : PAGE_TITLES[page];

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[10018] flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 backdrop-blur-sm animate-backdrop-in"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Управление чатом"
        onClick={(e) => e.stopPropagation()}
        className={`relative animate-modal-in flex h-[92dvh] sm:h-auto sm:max-h-[88dvh] w-full sm:max-w-[460px] flex-col overflow-hidden rounded-t-[28px] sm:rounded-[28px] border shadow-[0_28px_80px_rgba(0,0,0,0.78),inset_0_1px_0.5px_rgba(255,255,255,0.16)] backdrop-blur-2xl backdrop-saturate-[180%] ${
          page === 'reactions' || page === 'discussion' || page === 'stats'
            ? 'border-white/[0.14] bg-[#0e1013]/88'
            : 'border-white/[0.12] bg-[#0E1015]/96'
        }`}
      >
        {/* Telegram iOS-style Navigation Header */}
        <div
          className="flex h-[64px] shrink-0 items-center justify-between px-4"
        >
          <button
            type="button"
            onClick={page === 'main' || page === initialPage ? onClose : navigateBack}
            aria-label={page === 'main' || page === initialPage ? 'Закрыть' : 'Назад'}
            className="tap-bounce flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.18] bg-white/[0.10] text-white backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.30),0_8px_22px_rgba(0,0,0,0.34)] transition-all hover:bg-white/[0.16] cursor-pointer"
          >
            {page === 'main' || page === initialPage ? (
              <X className="h-5 w-5" strokeWidth={2.2} />
            ) : (
              <ChevronLeft className="h-5 w-5 -ml-0.5" strokeWidth={2.2} />
            )}
          </button>

          <h3 className="truncate px-3 text-[17.5px] font-semibold tracking-[-0.015em] text-white">
            {page === 'type' && isChan ? 'Тип канала' : pageTitle}
          </h3>

          <div className="flex min-w-[40px] items-center justify-end">
            {page === 'main' && infoDirty && (overview?.canManage || overview?.isCreator) && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveInfo()}
                aria-label="Сохранить"
                className="tap-bounce flex h-10 w-10 items-center justify-center rounded-full border border-[#54aef7]/50 bg-[#2B9AF3] text-white shadow-[0_6px_18px_rgba(43,154,243,0.36),inset_0_1px_0.5px_rgba(255,255,255,0.3)] cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : <Check className="h-5 w-5" strokeWidth={2.5} />}
              </button>
            )}
            {page === 'type' && (
              <button
                type="button"
                disabled={saving || (isPublicMode && usernameStatus.available === false)}
                onClick={() => void handleSaveTypeSettings()}
                aria-label="Готово"
                className="tap-bounce flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.18] bg-white/[0.12] text-white shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.3)] hover:bg-white/[0.2] cursor-pointer disabled:opacity-45"
              >
                {saving ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : <Check className="h-5 w-5" strokeWidth={2.5} />}
              </button>
            )}
            {page === 'permissions' && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSavePermissions()}
                aria-label="Готово"
                className="tap-bounce flex h-10 w-10 items-center justify-center rounded-full border border-[#54aef7]/50 bg-[#2B9AF3] text-white shadow-[0_6px_18px_rgba(43,154,243,0.36)] cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : <Check className="h-5 w-5" strokeWidth={2.5} />}
              </button>
            )}
            {page === 'admin_edit' && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveAdminRights()}
                aria-label="Готово"
                className="tap-bounce flex h-10 w-10 items-center justify-center rounded-full border border-[#54aef7]/50 bg-[#2B9AF3] text-white shadow-[0_6px_18px_rgba(43,154,243,0.36)] cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : <Check className="h-5 w-5" strokeWidth={2.5} />}
              </button>
            )}
            {page === 'invites' && (
              <button
                type="button"
                onClick={() => {
                  hapticSelection();
                  setShowNewInviteForm((v) => !v);
                }}
                className="tap-bounce flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.08] text-[#7DD3FC] hover:bg-white/[0.14] cursor-pointer"
                title="Создать ссылку"
              >
                <Plus className="h-4.5 w-4.5" />
              </button>
            )}
            {page === 'recent' && (
              <button
                type="button"
                onClick={() => void loadRecentLog()}
                className="tap-bounce flex h-8 w-8 items-center justify-center rounded-full text-white/65 hover:bg-white/[0.08] hover:text-white cursor-pointer"
                title="Обновить"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            )}
            {page === 'balance' && (
              <button
                type="button"
                onClick={() => void loadBalance()}
                className="tap-bounce flex h-8 w-8 items-center justify-center rounded-full text-white/65 hover:bg-white/[0.08] hover:text-white cursor-pointer"
                title="Обновить"
              >
                <RefreshCw className={`h-4 w-4 ${balanceLoading ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
        </div>

        {/* Dedicated full-height Stats Screen with pinned tabs */}
        {page === 'stats' ? (
          <ChannelStatsView
            chatId={chatId}
            isChannel={isChan}
            stats={stats}
            statsLoading={loading}
            statsError={statsError}
            onRetryStats={() => void loadStats()}
            boosts={boosts}
            boostsLoading={loading}
            onLoadBoosts={() => void loadBoosts()}
            balanceInfo={balanceInfo}
            balanceLoading={balanceLoading}
            onLoadBalance={() => void loadBalance()}
            onNotify={onNotify}
          />
        ) : (
        /* Scrollable Content */
        <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-4 space-y-5 tg-scroll safe-pb">
          {error && (
            <div className="rounded-2xl border border-rose-400/30 bg-rose-500/15 px-3.5 py-2.5 text-[12.5px] text-rose-200">
              {error}
            </div>
          )}

          {loading && !overview && (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-white/55">
              <Loader2 className="h-7 w-7 animate-spin text-[#38BDF8]" />
              <span className="text-[12.5px]">Загрузка настроек...</span>
            </div>
          )}

          {/* ==================== NON-ADMIN GUARD ==================== */}
          {overview && !overview.canManage && !overview.isCreator && (
            <div className="flex flex-col items-center justify-center gap-3 rounded-[22px] border border-white/[0.11] bg-white/[0.06] px-6 py-12 text-center backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.08] text-white/70">
                <Lock className="h-5 w-5" />
              </div>
              <div className="text-[16px] font-semibold text-white">Нет доступа</div>
              <p className="max-w-[260px] text-[13px] leading-relaxed text-[#8E95A2]">
                Только владелец и администраторы с соответствующими правами могут изменять настройки.
              </p>
            </div>
          )}

          {/* ==================== MAIN HUB ==================== */}
          {page === 'main' && overview && (overview.canManage || overview.isCreator) && (
            <>
              {/* Hero Photo + "Выбрать фотографию" + Separate Rounded Inputs (Screenshot 4) */}
              <div className="flex flex-col items-center pt-1">
                <button
                  type="button"
                  disabled={photoBusy}
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Выбрать фотографию"
                  className="group relative flex h-[106px] w-[106px] items-center justify-center overflow-hidden rounded-full bg-[#2C2C2E] ring-1 ring-white/[0.10] transition active:scale-95 cursor-pointer disabled:opacity-60"
                >
                  <Avatar id={chatId} title={overview.title || chatTitle} fill />
                  {photoBusy && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/50">
                      <Loader2 className="h-6 w-6 animate-spin text-white" />
                    </div>
                  )}
                </button>
                <button
                  type="button"
                  disabled={photoBusy}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-3 text-[15px] font-normal text-white/80 transition hover:text-white cursor-pointer"
                >
                  Выбрать фотографию
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handlePhotoPicked(e)}
                />
                <div className="mt-1 text-[12px] text-[#8E95A2]">
                  {chatKindLabel}
                  {overview.participantsCount > 0
                    ? ` · ${overview.participantsCount.toLocaleString('ru-RU')} ${
                        isChan ? 'подп.' : 'уч.'
                      }`
                    : ''}
                  {overview.username ? ` · @${overview.username}` : ''}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="rounded-[22px] border border-white/[0.07] bg-[#222225] px-4 py-3">
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={isChan ? 'Название канала' : 'Название группы'}
                    className="w-full bg-transparent text-[16px] font-normal text-white placeholder-white/38 outline-none"
                  />
                </div>
                <div className="rounded-[22px] border border-white/[0.07] bg-[#222225] px-4 py-3">
                  <textarea
                    rows={1}
                    value={about}
                    onChange={(e) => setAbout(e.target.value)}
                    placeholder="Описание"
                    className="w-full resize-none bg-transparent text-[16px] text-white placeholder-white/38 outline-none"
                  />
                </div>
              </div>

              {/* Primary Channel/Group Settings (Screenshot 4) */}
              <TgSettingsGroup>
                {!overview.isBasicChat && (
                  <TgSettingsRow
                    badge={
                      <TgBadge color="blue">
                        {overview.username ? <Globe className="h-4 w-4 text-white" /> : <Users className="h-4 w-4 text-white" />}
                      </TgBadge>
                    }
                    title={isChan ? 'Тип канала' : 'Тип группы'}
                    value={overview.username ? 'Публичная' : 'Частная'}
                    showChevron
                    onClick={() => navigateTo('type')}
                  />
                )}

                <TgSettingsRow
                  badge={
                    <TgBadge color="orange">
                      <Link2 className="h-4 w-4 text-white" />
                    </TgBadge>
                  }
                  title="Пригласительные ссылки"
                  value={
                    overview.requestsPending > 0
                      ? `+${overview.requestsPending} заявок`
                      : invites.length > 0
                        ? String(invites.length)
                        : '1'
                  }
                  showChevron
                  onClick={() => navigateTo('invites')}
                />

                {overview.isMegagroup && (
                  <TgSettingsRow
                    badge={
                      <TgBadge color="green">
                        <MessageCircle className="h-4 w-4 text-white" />
                      </TgBadge>
                    }
                    title="История чата"
                    value={overview.preHistoryHidden ? 'Скрыта' : 'Видна'}
                    showChevron
                    onClick={() => {
                      const client = telegramService.getRawClient();
                      if (!client) return;
                      const next = !overview.preHistoryHidden;
                      void safeToggle(
                        next ? 'История скрыта для новых участников' : 'История видна новым участникам',
                        () => updateChannelPreHistoryHidden(client, chatId, next),
                        {preHistoryHidden: next}
                      );
                    }}
                  />
                )}

                {overview.isMegagroup && (
                  <TgSettingsRow
                    badge={
                      <TgBadge color="blue">
                        <Layers className="h-4 w-4 text-white" />
                      </TgBadge>
                    }
                    title="Темы"
                    value={overview.isForum ? 'Включены' : 'Отключены'}
                    showChevron
                    onClick={() => {
                      const client = telegramService.getRawClient();
                      if (!client) return;
                      const next = !overview.isForum;
                      void safeToggle(
                        next ? 'Темы включены' : 'Темы отключены',
                        () => updateChannelForum(client, chatId, next),
                        {isForum: next}
                      );
                    }}
                  />
                )}

                {!isChan && (
                  <TgSettingsRow
                    badge={
                      <TgBadge color="slate">
                        <Clock className="h-4 w-4 text-white" />
                      </TgBadge>
                    }
                    title="Автоудаление сообщений"
                    value={formatTtlShort(overview.ttlPeriod)}
                    showChevron
                    onClick={() => {
                      const client = telegramService.getRawClient();
                      if (!client) return;
                      const cycle = [0, 86400, 604800, 2592000];
                      const curIdx = cycle.indexOf(overview.ttlPeriod ?? 0);
                      const nextSec = cycle[(curIdx + 1) % cycle.length];
                      void safeToggle(
                        `Автоудаление: ${formatTtlShort(nextSec)}`,
                        () => setChatHistoryTTL(client, chatId, nextSec),
                        {ttlPeriod: nextSec}
                      );
                    }}
                  />
                )}

                {isChan && (
                  <TgSettingsRow
                    badge={
                      <TgBadge color="green">
                        <MessageSquare className="h-4 w-4 text-white" />
                      </TgBadge>
                    }
                    title="Обсуждение"
                    value={overview.linkedChatTitle || (overview.linkedChatId ? 'Привязана' : 'Добавить')}
                    showChevron
                    onClick={() => navigateTo('discussion')}
                  />
                )}

                <TgSettingsRow
                  badge={
                    <TgBadge color="pink">
                      <Heart className="h-4 w-4 text-white" />
                    </TgBadge>
                  }
                  title="Реакции"
                  value={
                    overview.reactionsMode === 'none'
                      ? 'Выкл.'
                      : overview.reactionsMode === 'some'
                        ? `${overview.selectedReactionEmojis.length} выбр.${overview.paidReactionsAvailable ? ' + ★' : ''}`
                        : overview.paidReactionsAvailable
                          ? 'Все + ★'
                          : 'Все'
                  }
                  showChevron
                  onClick={() => navigateTo('reactions')}
                />

                {!isChan && (
                  <TgSettingsRow
                    badge={
                      <TgBadge color="orange">
                        <ShieldCheck className="h-4 w-4 text-white" />
                      </TgBadge>
                    }
                    title="Разрешения"
                    value={
                      overview.slowmodeSeconds > 0
                        ? `${allowedPermsCount}/${totalPermsCount} · ${formatSlowModeShort(overview.slowmodeSeconds)}`
                        : `${allowedPermsCount}/${totalPermsCount}`
                    }
                    showChevron
                    onClick={() => navigateTo('permissions')}
                  />
                )}

                {isChan && (
                  <>
                    <TgSettingsToggleRow
                      badge={
                        <TgBadge color="indigo">
                          <FileText className="h-4 w-4 text-white" />
                        </TgBadge>
                      }
                      title="Подписывать сообщения"
                      subtitle="Показывать имя автора поста"
                      checked={overview.signaturesEnabled}
                      disabled={saving}
                      onToggle={() => {
                        const client = telegramService.getRawClient();
                        if (!client) return;
                        const next = !overview.signaturesEnabled;
                        void safeToggle(
                          next ? 'Подписи включены' : 'Подписи выключены',
                          () =>
                            updateChannelSignatures(
                              client,
                              chatId,
                              next,
                              next ? overview.signatureProfilesEnabled : false
                            ),
                          {
                            signaturesEnabled: next,
                            signatureProfilesEnabled: next
                              ? overview.signatureProfilesEnabled
                              : false,
                          }
                        );
                      }}
                    />
                    {overview.signaturesEnabled && (
                      <TgSettingsToggleRow
                        badge={
                          <TgBadge color="cyan">
                            <Users className="h-4 w-4 text-white" />
                          </TgBadge>
                        }
                        title="Ссылки на профили авторов"
                        subtitle="Показывать фото и ссылку на профиль"
                        checked={overview.signatureProfilesEnabled}
                        disabled={saving}
                        onToggle={() => {
                          const client = telegramService.getRawClient();
                          if (!client) return;
                          const next = !overview.signatureProfilesEnabled;
                          void safeToggle(
                            next ? 'Профили в подписях включены' : 'Профили в подписях выключены',
                            () => updateChannelSignatures(client, chatId, true, next),
                            {signatureProfilesEnabled: next}
                          );
                        }}
                      />
                    )}
                  </>
                )}

              </TgSettingsGroup>

              {/* Moderation & Privacy Group */}
              <TgSettingsGroup title="Модерация и безопасность">
                <TgSettingsToggleRow
                  badge={
                    <TgBadge color="red">
                      <Lock className="h-4 w-4 text-white" />
                    </TgBadge>
                  }
                  title="Защита контента"
                  subtitle="Запрет пересылки, копирования и сохранения"
                  checked={overview.noForwards}
                  disabled={saving}
                  onToggle={() => {
                    const client = telegramService.getRawClient();
                    if (!client) return;
                    const next = !overview.noForwards;
                    void safeToggle(
                      next ? 'Защита контента включена' : 'Защита контента выключена',
                      () => updateChatNoForwards(client, chatId, next),
                      {noForwards: next}
                    );
                  }}
                />

                {overview.isMegagroup && (
                  <>
                    <TgSettingsToggleRow
                      badge={
                        <TgBadge color="orange">
                          <ShieldAlert className="h-4 w-4 text-white" />
                        </TgBadge>
                      }
                      title="Агрессивный антиспам"
                      subtitle="Автоматическое удаление спама Telegram"
                      checked={overview.antispam}
                      disabled={saving}
                      onToggle={() => {
                        const client = telegramService.getRawClient();
                        if (!client) return;
                        const next = !overview.antispam;
                        void safeToggle(
                          next ? 'Антиспам включён' : 'Антиспам выключен',
                          () => updateChannelAntiSpam(client, chatId, next),
                          {antispam: next}
                        );
                      }}
                    />
                    <TgSettingsToggleRow
                      badge={
                        <TgBadge color="purple">
                          <Eye className="h-4 w-4 text-white" />
                        </TgBadge>
                      }
                      title="Скрыть участников"
                      subtitle="Список виден только администраторам"
                      checked={overview.participantsHidden}
                      disabled={saving}
                      onToggle={() => {
                        const client = telegramService.getRawClient();
                        if (!client) return;
                        const next = !overview.participantsHidden;
                        void safeToggle(
                          next ? 'Список участников скрыт' : 'Список участников открыт',
                          () => updateChannelParticipantsHidden(client, chatId, next),
                          {participantsHidden: next}
                        );
                      }}
                    />
                    {overview.linkedChatId || overview.username ? (
                      <TgSettingsToggleRow
                        badge={
                          <TgBadge color="cyan">
                            <UserPlus className="h-4 w-4 text-white" />
                          </TgBadge>
                        }
                        title="Вступление для отправки"
                        subtitle="Писать могут только участники группы"
                        checked={overview.joinToSend}
                        disabled={saving}
                        onToggle={() => {
                          const client = telegramService.getRawClient();
                          if (!client) return;
                          const next = !overview.joinToSend;
                          void safeToggle(
                            next ? 'Вступление перед отправкой включено' : 'Отключено',
                            () => updateChannelJoinToSend(client, chatId, next),
                            {joinToSend: next}
                          );
                        }}
                      />
                    ) : null}
                    <TgSettingsToggleRow
                      badge={
                        <TgBadge color="gold">
                          <UserCheck className="h-4 w-4 text-white" />
                        </TgBadge>
                      }
                      title="Одобрение заявок"
                      subtitle="Новые участники ждут подтверждения админа"
                      checked={overview.joinRequest}
                      disabled={saving}
                      onToggle={() => {
                        const client = telegramService.getRawClient();
                        if (!client) return;
                        const next = !overview.joinRequest;
                        void safeToggle(
                          next ? 'Вступление по заявкам включено' : 'Вступление по заявкам выключено',
                          () => updateChannelJoinRequest(client, chatId, next),
                          {joinRequest: next}
                        );
                      }}
                    />
                  </>
                )}
              </TgSettingsGroup>

              {/* People, Links & Log */}
              <TgSettingsGroup title="Управление">
                <TgSettingsRow
                  badge={
                    <TgBadge color="blue">
                      <Link2 className="h-4 w-4 text-white" />
                    </TgBadge>
                  }
                  title="Пригласительные ссылки"
                  value={overview.requestsPending > 0 ? `+${overview.requestsPending} заявок` : undefined}
                  showChevron
                  onClick={() => navigateTo('invites')}
                />
                <TgSettingsRow
                  badge={
                    <TgBadge color="gold">
                      <Shield className="h-4 w-4 text-white" />
                    </TgBadge>
                  }
                  title="Администраторы"
                  value={overview.adminsCount > 0 ? overview.adminsCount : undefined}
                  showChevron
                  onClick={() => navigateTo('admins')}
                />
                <TgSettingsRow
                  badge={
                    <TgBadge color="green">
                      <Users className="h-4 w-4 text-white" />
                    </TgBadge>
                  }
                  title={isChan ? 'Подписчики' : 'Участники'}
                  value={overview.participantsCount > 0 ? overview.participantsCount : undefined}
                  showChevron
                  onClick={() => navigateTo('members')}
                />
                {isChan && (
                  <TgSettingsRow
                    badge={
                      <TgBadge color="green">
                        <CircleDollarSign className="h-4 w-4 text-white" />
                      </TgBadge>
                    }
                    title="Баланс"
                    value={
                      <span className="inline-flex items-center gap-1 text-white/75">
                        <Star className="h-3.5 w-3.5 fill-[#FFB800] text-[#FFB800]" />
                        <span>{balanceInfo ? balanceInfo.balance : '—'}</span>
                      </span>
                    }
                    showChevron
                    onClick={() => navigateTo('balance')}
                  />
                )}
                {!overview.isBasicChat && (
                  <>
                    <TgSettingsRow
                      badge={
                        <TgBadge color="red">
                          <Ban className="h-4 w-4 text-white" />
                        </TgBadge>
                      }
                      title="Чёрный список"
                      value={
                        overview.kickedCount + overview.bannedCount > 0
                          ? overview.kickedCount + overview.bannedCount
                          : undefined
                      }
                      showChevron
                      onClick={() => navigateTo('removed')}
                    />
                    <TgSettingsRow
                      badge={
                        <TgBadge color="slate">
                          <History className="h-4 w-4 text-white" />
                        </TgBadge>
                      }
                      title="Недавние действия"
                      showChevron
                      onClick={() => navigateTo('recent')}
                    />
                  </>
                )}
              </TgSettingsGroup>

              {/* Boosts, Stats & Recommendations */}
              {!overview.isBasicChat && (
                <TgSettingsGroup title="Рост и аналитика">
                  <TgSettingsRow
                    badge={
                      <TgBadge color="premium">
                        <Zap className="h-4 w-4 text-white" />
                      </TgBadge>
                    }
                    title="Голоса (Бусты)"
                    showChevron
                    onClick={() => navigateTo('boosts')}
                  />
                  {overview.canViewStats && (
                    <TgSettingsRow
                      badge={
                        <TgBadge color="teal">
                          <BarChart3 className="h-4 w-4 text-white" />
                        </TgBadge>
                      }
                      title="Статистика"
                      showChevron
                      onClick={() => navigateTo('stats')}
                    />
                  )}
                  {isChan && (
                    <TgSettingsRow
                      badge={
                        <TgBadge color="indigo">
                          <Sparkles className="h-4 w-4 text-white" />
                        </TgBadge>
                      }
                      title="Похожие каналы"
                      showChevron
                      onClick={() => navigateTo('similar')}
                    />
                  )}
                </TgSettingsGroup>
              )}

              {/* Danger Zone */}
              {overview.canDeleteChannel && (
                <TgSettingsGroup>
                  <TgSettingsRow
                    badge={
                      <TgBadge color="red">
                        <Trash2 className="h-4 w-4 text-white" />
                      </TgBadge>
                    }
                    title={isChan ? 'Удалить канал' : 'Удалить группу'}
                    danger
                    onClick={() => setConfirmDeleteOpen(true)}
                  />
                </TgSettingsGroup>
              )}
            </>
          )}

          {/* ==================== TYPE & USERNAME (Screenshot 2) ==================== */}
          {page === 'type' && overview && (() => {
            const primaryInvite = invites.find((i) => i.permanent) ?? invites[0] ?? null;
            return (
              <div className="space-y-5">
                <div className="space-y-2">
                  <div className="px-2 text-[12px] font-medium uppercase tracking-wide text-white/48">
                    {isChan ? 'ТИП КАНАЛА' : 'ТИП ГРУППЫ'}
                  </div>
                  <div className="divide-y divide-white/[0.07] overflow-hidden rounded-[22px] border border-white/[0.07] bg-[#222225]">
                    <button
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setIsPublicMode(true);
                      }}
                      className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-white/[0.05] cursor-pointer"
                    >
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                        {isPublicMode && <Check className="h-4.5 w-4.5 text-white" strokeWidth={2.6} />}
                      </span>
                      <span className="text-[16.5px] font-normal text-white">Публичный</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setIsPublicMode(false);
                      }}
                      className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-white/[0.05] cursor-pointer"
                    >
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                        {!isPublicMode && <Check className="h-4.5 w-4.5 text-white" strokeWidth={2.6} />}
                      </span>
                      <span className="text-[16.5px] font-normal text-white">Частный</span>
                    </button>
                  </div>
                  <p className="px-2 text-[12.5px] leading-relaxed text-white/48">
                    {isPublicMode
                      ? 'Любой пользователь сможет найти этот чат через поиск и вступить по публичной ссылке.'
                      : isChan
                        ? 'В частные каналы можно попасть только по приглашению или пригласительной ссылке.'
                        : 'В частные группы можно попасть только по приглашению или пригласительной ссылке.'}
                  </p>
                </div>

                {isPublicMode ? (
                  <TgSettingsGroup title="Публичная ссылка">
                    <div className="flex items-center gap-2 px-3.5 py-2.5">
                      <span className="text-[15px] text-white/45">t.me/</span>
                      <input
                        type="text"
                        value={usernameInput}
                        onChange={(e) => {
                          setUsernameInput(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''));
                          setUsernameStatus({checking: false});
                        }}
                        placeholder="username"
                        className="min-w-0 flex-1 bg-transparent text-[15.5px] text-white outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCheckUsername()}
                        className="rounded-xl bg-white/[0.09] px-3 py-1.5 text-[12px] font-medium text-[#7DD3FC] hover:bg-white/[0.15] cursor-pointer"
                      >
                        {usernameStatus.checking ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          'Проверить'
                        )}
                      </button>
                    </div>
                    {usernameStatus.message && (
                      <div
                        className={`border-t border-white/[0.06] px-4 py-2 text-[12px] ${
                          usernameStatus.available ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {usernameStatus.message}
                      </div>
                    )}
                  </TgSettingsGroup>
                ) : (
                  <div className="space-y-2">
                    <div className="px-2 text-[12px] font-medium uppercase tracking-wide text-white/48">
                      ССЫЛКА-ПРИГЛАШЕНИЕ
                    </div>
                    <div className="space-y-3 rounded-[24px] border border-white/[0.07] bg-[#222225] p-3.5">
                      <div className="relative flex h-12 items-center justify-center rounded-[18px] bg-[#16212c] px-11">
                        <button
                          type="button"
                          onClick={async () => {
                            if (!primaryInvite) return;
                            await copyTextUniversal(primaryInvite.link);
                            onNotify?.('Ссылка скопирована');
                          }}
                          className="truncate font-mono-num text-[16px] font-medium text-white cursor-pointer"
                        >
                          {primaryInvite ? formatInviteDisplay(primaryInvite.link) : 'Загрузка ссылки…'}
                        </button>
                        {primaryInvite && (
                          <button
                            type="button"
                            aria-label="Действия со ссылкой"
                            onClick={() =>
                              setInviteActionMenuLink((prev) =>
                                prev === primaryInvite.link ? null : primaryInvite.link
                              )
                            }
                            className="absolute right-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.18] text-white hover:bg-white/[0.28] cursor-pointer"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                        )}
                      </div>

                      {primaryInvite && inviteActionMenuLink === primaryInvite.link && (
                        <div className="flex flex-wrap gap-1.5 px-1">
                          <button
                            type="button"
                            onClick={async () => {
                              await copyTextUniversal(primaryInvite.link);
                              setInviteActionMenuLink(null);
                              onNotify?.('Ссылка скопирована');
                            }}
                            className="flex-1 rounded-xl bg-white/[0.09] px-3 py-2 text-[12.5px] font-medium text-white cursor-pointer"
                          >
                            Копировать
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setInviteActionMenuLink(null);
                              try {
                                const url = await generateLinkQrDataUrl(primaryInvite.link);
                                setQrPreview({link: primaryInvite.link, url});
                              } catch {
                                onNotify?.('Не удалось создать QR-код');
                              }
                            }}
                            className="flex-1 rounded-xl bg-white/[0.09] px-3 py-2 text-[12.5px] font-medium text-white cursor-pointer"
                          >
                            QR-код
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const client = telegramService.getRawClient();
                              if (!client) return;
                              setInviteActionMenuLink(null);
                              await revokeExportedInvite(client, chatId, primaryInvite.link);
                              void loadInvites();
                              onNotify?.('Ссылка сброшена');
                            }}
                            className="flex-1 rounded-xl bg-rose-500/20 px-3 py-2 text-[12.5px] font-medium text-rose-200 cursor-pointer"
                          >
                            Сбросить
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={!primaryInvite}
                        onClick={() =>
                          primaryInvite && void shareLinkUniversal(primaryInvite.link, onNotify)
                        }
                        className="flex h-11 w-full items-center justify-center rounded-[18px] bg-[#b8b8bc] text-[15.5px] font-semibold text-[#111214] transition hover:bg-[#cbcbd0] active:scale-[0.99] disabled:opacity-45 cursor-pointer"
                      >
                        Поделиться
                      </button>

                      <div className="pt-0.5 text-center text-[13.5px] text-white/48">
                        {primaryInvite && primaryInvite.usage > 0
                          ? `Присоединились: ${primaryInvite.usage}`
                          : 'никто пока не присоединился'}
                      </div>
                    </div>
                    <p className="px-2 text-[12.5px] leading-relaxed text-white/48">
                      По этой ссылке можно вступить в Вашу группу. Вы можете сбросить ссылку в любой момент.
                    </p>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => navigateTo('invites')}
                  className="flex w-full items-center justify-between rounded-[22px] border border-white/[0.07] bg-[#222225] px-4 py-3.5 text-left transition hover:bg-[#28282c] cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <Link2 className="h-5 w-5 text-white/80" />
                    <span className="text-[16px] font-normal text-white">
                      Управление приглашениями
                    </span>
                  </div>
                  <ChevronRight className="h-4.5 w-4.5 text-white/40" />
                </button>

                <TgSettingsGroup title="Копирование и сохранение">
                  <TgSettingsToggleRow
                    badge={
                      <TgBadge color="red">
                        <Lock className="h-4 w-4 text-white" />
                      </TgBadge>
                    }
                    title="Запретить копирование"
                    subtitle="Участники не смогут сохранять и пересылать сообщения"
                    checked={overview.noForwards}
                    onToggle={() => {
                      const client = telegramService.getRawClient();
                      if (!client) return;
                      const next = !overview.noForwards;
                      void safeToggle(
                        next ? 'Защита контента включена' : 'Защита контента выключена',
                        () => updateChatNoForwards(client, chatId, next),
                        {noForwards: next}
                      );
                    }}
                  />
                </TgSettingsGroup>
              </div>
            );
          })()}

          {/* ==================== DISCUSSION GROUP ==================== */}
          {page === 'discussion' && overview && (() => {
            const linkedCandidate = overview.linkedChatId
              ? discussionGroups.find((g) => g.id === overview.linkedChatId)
              : undefined;
            const linkedUsername = overview.linkedChatUsername || linkedCandidate?.username;
            const linkedTitle = overview.linkedChatTitle || linkedCandidate?.title || 'группа';
            return (
              <div className="space-y-4 pb-6 pt-1">
                {/* Centered Discussion Illustration */}
                <div className="flex flex-col items-center text-center">
                  <div className="flex h-[116px] w-[148px] items-center justify-center">
                    <svg viewBox="0 0 160 124" className="h-full w-full drop-shadow-[0_12px_28px_rgba(0,0,0,0.45)]" fill="none">
                      {/* Channel Screen Frame */}
                      <rect x="26" y="10" width="108" height="62" rx="12" fill="#0B0E14" stroke="#2D3440" strokeWidth="3.5" />
                      <rect x="31" y="15" width="98" height="52" rx="8" fill="#E8EEF6" />
                      {/* Post lines inside screen */}
                      <rect x="38" y="22" width="38" height="6" rx="3" fill="#46B3E6" />
                      <rect x="38" y="33" width="84" height="4.5" rx="2.25" fill="#1F2937" opacity="0.72" />
                      <rect x="38" y="42" width="66" height="4.5" rx="2.25" fill="#1F2937" opacity="0.52" />
                      {/* Floating Comment Bubbles */}
                      <g>
                        <path
                          d="M42 36C42 29.373 47.373 24 54 24H82C88.627 24 94 29.373 94 36V44C94 50.627 88.627 56 82 56H58L47 64V54.5C43.9 52.3 42 48.4 42 44V36Z"
                          fill="#FFFFFF"
                          stroke="#94A3B8"
                          strokeWidth="2"
                        />
                        <rect x="52" y="34" width="32" height="3.8" rx="1.9" fill="#CBD5E1" />
                        <rect x="52" y="42" width="24" height="3.8" rx="1.9" fill="#CBD5E1" />
                      </g>
                      <g>
                        <path
                          d="M78 44C78 39.029 82.029 35 87 35H107C111.971 35 116 39.029 116 44V49C116 53.971 111.971 58 107 58H103V64L95 58H87C82.029 58 78 53.971 78 49V44Z"
                          fill="#E2E8F0"
                          stroke="#94A3B8"
                          strokeWidth="1.8"
                        />
                        <rect x="86" y="44.5" width="22" height="3.2" rx="1.6" fill="#94A3B8" />
                      </g>
                      {/* Left yellow duckling */}
                      <g transform="translate(26, 56)">
                        <ellipse cx="26" cy="40" rx="19" ry="16" fill="#FFCA28" stroke="#E09F00" strokeWidth="1.5" />
                        <circle cx="24" cy="20" r="15" fill="#FFD54F" stroke="#E09F00" strokeWidth="1.5" />
                        <path d="M19 6C21 2 26 2 28 7" stroke="#E09F00" strokeWidth="2.5" strokeLinecap="round" fill="#FFD54F" />
                        <circle cx="30" cy="18" r="2.2" fill="#1F2937" />
                        <path d="M35 20C40 19.5 44 21.5 43.5 23.5C43 25.5 39 26 35 25Z" fill="#FF8F00" stroke="#D96B00" strokeWidth="1" />
                        <path d="M13 38C8 36 7 43 13 46" fill="#FFCA28" stroke="#E09F00" strokeWidth="1.5" />
                      </g>
                      {/* Right yellow duckling */}
                      <g transform="translate(86, 56)">
                        <ellipse cx="22" cy="40" rx="19" ry="16" fill="#FFCA28" stroke="#E09F00" strokeWidth="1.5" />
                        <circle cx="24" cy="20" r="15" fill="#FFD54F" stroke="#E09F00" strokeWidth="1.5" />
                        <path d="M20 7C22 2 27 2 29 6" stroke="#E09F00" strokeWidth="2.5" strokeLinecap="round" fill="#FFD54F" />
                        <path d="M15 18C16.5 16.5 19 16.5 20.5 18" stroke="#1F2937" strokeWidth="2.1" strokeLinecap="round" />
                        <path d="M13 20C8 19.5 4 21.5 4.5 23.5C5 25.5 9 26 13 25Z" fill="#FF8F00" stroke="#D96B00" strokeWidth="1" />
                        <path d="M35 38C40 36 41 43 35 46" fill="#FFCA28" stroke="#E09F00" strokeWidth="1.5" />
                      </g>
                      {/* Popcorn bucket in middle */}
                      <g transform="translate(65, 80)">
                        <circle cx="10" cy="4" r="4.5" fill="#FFF8E1" />
                        <circle cx="15" cy="2" r="5" fill="#FFFDF5" />
                        <circle cx="20" cy="4.5" r="4.5" fill="#FFF8E1" />
                        <circle cx="12" cy="7" r="4" fill="#FFEFA8" />
                        <circle cx="18" cy="7" r="4" fill="#FFFDF5" />
                        <path d="M4 9H26L23 33H7L4 9Z" fill="#FFFFFF" stroke="#D1D5DB" strokeWidth="1" />
                        <path d="M8 9H12L11.2 33H8.8L8 9Z" fill="#EF4444" />
                        <path d="M16 9H20L19 33H16.2L16 9Z" fill="#EF4444" />
                      </g>
                    </svg>
                  </div>

                  <p className="mt-3 max-w-[310px] text-[13.5px] leading-[1.38] text-white/50">
                    {overview.linkedChatId
                      ? `В группе «${linkedTitle}» будут появляться комментарии к публикациям канала.`
                      : 'Привяжите группу, чтобы в канале появились комментарии к публикациям.'}
                  </p>
                </div>

                {overview.linkedChatId ? (
                  <>
                    {/* Linked Group Liquid Glass Card */}
                    <div className="overflow-hidden rounded-[22px] border border-white/[0.11] bg-white/[0.06] px-4 py-3 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                      <div className="flex items-center gap-3.5">
                        <div className="shrink-0">
                          <Avatar id={overview.linkedChatId} title={linkedTitle} size="md" showStatus={false} />
                        </div>
                        <div className="min-w-0 flex-1 text-left">
                          <div className="truncate text-[16.5px] font-semibold leading-tight text-white">
                            {linkedTitle}
                          </div>
                          <div className="mt-0.5 truncate text-[14px] text-white/45">
                            {linkedUsername ? `@${linkedUsername}` : 'частная группа'}
                          </div>
                        </div>
                      </div>
                    </div>

                    <p className="px-4 text-[13.5px] leading-[1.38] text-white/45">
                      Всё, что Вы публикуете в канале, будет автоматически пересылаться в группу.
                    </p>

                    {/* Full-width Liquid Glass Unlink Button */}
                    <button
                      type="button"
                      disabled={discussionBusy !== null}
                      onClick={async () => {
                        const client = telegramService.getRawClient();
                        if (!client) return;
                        hapticSelection();
                        setDiscussionBusy('unlink');
                        try {
                          await setChannelDiscussionGroup(client, chatId, null);
                          setOverview((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  linkedChatId: undefined,
                                  linkedChatTitle: undefined,
                                  linkedChatUsername: undefined,
                                }
                              : prev
                          );
                          onNotify?.('Группа обсуждения отвязана');
                        } catch (err) {
                          onNotify?.(err instanceof Error ? err.message : 'Не удалось отвязать группу');
                        } finally {
                          setDiscussionBusy(null);
                        }
                      }}
                      className="tap-bounce mt-2 flex h-[54px] w-full items-center justify-center rounded-[27px] border border-white/[0.16] bg-white/[0.08] text-[17px] font-medium text-[#FF453A] backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.28),inset_0_-1px_0.5px_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.40)] transition-all hover:bg-white/[0.13] disabled:opacity-60 cursor-pointer"
                    >
                      {discussionBusy === 'unlink' ? (
                        <Loader2 className="h-5 w-5 animate-spin text-[#FF453A]" />
                      ) : (
                        'Отвязать группу'
                      )}
                    </button>
                  </>
                ) : (
                  <div className="space-y-2">
                    <div className="px-4 text-[12px] font-medium uppercase tracking-[0.04em] text-white/45">
                      Доступные группы
                    </div>
                    <div className="overflow-hidden rounded-[22px] border border-white/[0.11] bg-white/[0.06] divide-y divide-white/[0.08] backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                      {loading ? (
                        <div className="flex justify-center py-8">
                          <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
                        </div>
                      ) : discussionGroups.length === 0 ? (
                        <div className="px-4 py-6 text-center text-[13.5px] text-white/45">
                          У вас нет подходящих групп для привязки
                        </div>
                      ) : (
                        discussionGroups.map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            disabled={discussionBusy !== null}
                            onClick={async () => {
                              const client = telegramService.getRawClient();
                              if (!client) return;
                              hapticSelection();
                              setDiscussionBusy(g.id);
                              try {
                                await setChannelDiscussionGroup(client, chatId, g.id);
                                setOverview((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        linkedChatId: g.id,
                                        linkedChatTitle: g.title,
                                        linkedChatUsername: g.username || undefined,
                                      }
                                    : prev
                                );
                                onNotify?.(`Привязана группа «${g.title}»`);
                              } catch (err) {
                                onNotify?.(err instanceof Error ? err.message : 'Не удалось привязать группу');
                              } finally {
                                setDiscussionBusy(null);
                              }
                            }}
                            className="flex w-full items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-white/[0.05] active:bg-white/[0.08] disabled:opacity-60 cursor-pointer"
                          >
                            <div className="shrink-0">
                              <Avatar id={g.id} title={g.title} size="sm" showStatus={false} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[15.5px] font-medium text-white">
                                {g.title}
                              </div>
                              <div className="truncate text-[13px] text-white/45">
                                {g.username ? `@${g.username}` : 'частная группа'}
                                {g.participantsCount ? ` · ${g.participantsCount} уч.` : ''}
                              </div>
                            </div>
                            {discussionBusy === g.id && (
                              <Loader2 className="h-4.5 w-4.5 shrink-0 animate-spin text-[#38BDF8]" />
                            )}
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* ==================== REACTIONS ==================== */}
          {page === 'reactions' && overview && (() => {
            const allStandardEmojis =
              availableRx.length > 0
                ? availableRx.map((r) => r.reaction)
                : FALLBACK_REACTION_EMOJIS;
            const reactionsEnabled = rxMode !== 'none';
            const displayedStandardEmojis =
              rxMode === 'all' ? allStandardEmojis.slice(0, 18) : rxSelected;
            const isBasicChat = Boolean(overview.isBasicChat);
            const boostLevel = !isBasicChat ? (boosts?.level ?? 0) : 0;
            const boostCount = !isBasicChat ? (boosts?.boosts ?? 0) : 0;
            const canUseCustomReactions =
              !isBasicChat && boosts !== null && boosts.level >= 1;
            const initialCustomSet = new Set(overview.selectedCustomReactionIds ?? []);
            const maxCustomForChannel = overview.isChannel ? boostLevel : null;
            const sliderPercent = ((rxLimit - 1) / 10) * 100;

            const toggleStandardEmoji = (emoji: string) => {
              hapticSelection();
              if (rxMode === 'all') {
                // Switching from "all" directly removes just the tapped emoji
                const base = allStandardEmojis.slice(0, 18);
                setRxMode('some');
                setRxSelected(base.filter((e) => e !== emoji));
                return;
              }
              setRxSelected((prev) =>
                prev.includes(emoji)
                  ? prev.filter((e) => e !== emoji)
                  : [...prev, emoji]
              );
            };

            const toggleCustomEmoji = (docId: string) => {
              hapticSelection();
              const isAlreadySelected = rxMode === 'some' && rxCustomIds.includes(docId);
              // Always allow removing an existing custom emoji reaction
              if (isAlreadySelected) {
                setRxCustomIds((prev) => prev.filter((id) => id !== docId));
                return;
              }
              // Block adding new custom emoji reactions without boosts
              if (!canUseCustomReactions) {
                const msg = isBasicChat
                  ? 'Обычные группы не поддерживают пользовательские эмодзи-реакции'
                  : boostsLoading
                    ? 'Подождите, проверяем уровень бустов…'
                    : boostsError
                      ? 'Не удалось проверить бусты — обновите статус перед добавлением'
                      : 'Для добавления премиум-эмодзи реакций нужен минимум 1 уровень бустов';
                onNotify?.(msg);
                setError(msg);
                return;
              }
              const nextCustomCount = rxMode === 'all' ? 1 : rxCustomIds.length + 1;
              if (
                maxCustomForChannel !== null &&
                !initialCustomSet.has(docId) &&
                nextCustomCount > maxCustomForChannel
              ) {
                const msg = `На уровне бустов ${boostLevel} доступно до ${boostLevel} премиум-реакций`;
                onNotify?.(msg);
                setError(msg);
                return;
              }
              setError(null);
              if (rxMode === 'all') {
                setRxMode('some');
                setRxSelected(allStandardEmojis.slice(0, 11));
                setRxCustomIds([docId]);
                return;
              }
              setRxCustomIds((prev) =>
                prev.includes(docId) ? prev : [...prev, docId]
              );
            };

            return (
              <div className="space-y-5 pb-[88px]">
                {/* Section 1: Enable reactions toggle */}
                <div>
                  <div className="flex items-center justify-between gap-3 rounded-[22px] border border-white/[0.11] bg-white/[0.06] px-4 py-3 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                    <span className="text-[16px] font-normal text-white">
                      Включить реакции
                    </span>
                    <IosGreenSwitch
                      checked={reactionsEnabled}
                      label="Включить реакции"
                      onToggle={() => {
                        if (reactionsEnabled) {
                          setRxMode('none');
                          setRxPickerOpen(false);
                        } else {
                          if (rxSelected.length > 0 || rxCustomIds.length > 0) {
                            setRxMode('some');
                          } else {
                            setRxMode('all');
                          }
                        }
                      }}
                    />
                  </div>
                  <p className="mt-2 px-3.5 text-[12.5px] leading-snug text-white/45">
                    {isBasicChat
                      ? 'В обычной группе доступны стандартные реакции Telegram.'
                      : canUseCustomReactions
                        ? overview.isChannel
                          ? `Уровень бустов канала: ${boostLevel}. Можно добавить до ${boostLevel} пользовательских (Premium) эмодзи-реакций.`
                          : `Уровень бустов группы: ${boostLevel}. Пользовательские (Premium) эмодзи-реакции разблокированы.`
                        : boostsLoading
                          ? 'Проверяем уровень бустов для пользовательских эмодзи-реакций…'
                          : 'Пользовательские (Premium) эмодзи-реакции становятся доступны с 1 уровня бустов.'}
                  </p>
                </div>

                {reactionsEnabled && (
                  <>
                    {/* Section 2: Available reactions card */}
                    <div>
                      <div className="mb-2 px-3.5 text-[12px] font-medium uppercase tracking-[0.04em] text-white/45">
                        Доступные реакции
                      </div>
                      <div className="overflow-hidden rounded-[22px] border border-white/[0.11] bg-white/[0.06] backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                        <div className="flex flex-wrap items-center gap-1.5 px-3.5 pt-3.5 pb-2.5">
                          {overview.isChannel && rxPaid && (
                            <button
                              type="button"
                              onClick={() => {
                                hapticSelection();
                                setRxPaid(false);
                              }}
                              title="Платные звёздные реакции (нажмите, чтобы выключить)"
                              className="tap-bounce flex h-[34px] w-[34px] items-center justify-center rounded-xl transition-colors hover:bg-white/[0.08] cursor-pointer"
                            >
                              <TgStarIcon className="h-[25px] w-[25px]" variant="gold" />
                            </button>
                          )}

                          {displayedStandardEmojis.map((emoji) => (
                            <button
                              key={`sel-std-${emoji}`}
                              type="button"
                              onClick={() => toggleStandardEmoji(emoji)}
                              title={`Убрать реакцию ${emoji}`}
                              className="tap-bounce flex h-[34px] w-[34px] items-center justify-center rounded-xl transition-all hover:bg-white/[0.09] active:scale-90 cursor-pointer"
                            >
                              <TgEmoji emoji={emoji} size={26} />
                            </button>
                          ))}

                          {rxMode === 'some' &&
                            rxCustomIds.map((docId) => (
                              <button
                                key={`sel-cust-${docId}`}
                                type="button"
                                onClick={() => toggleCustomEmoji(docId)}
                                title="Убрать эмодзи-реакцию"
                                className="tap-bounce flex h-[34px] w-[34px] items-center justify-center rounded-xl transition-all hover:bg-white/[0.09] active:scale-90 cursor-pointer"
                              >
                                <AnimatedCustomEmoji
                                  documentId={docId}
                                  fallback="✨"
                                  size={26}
                                  animate={false}
                                  priority="high"
                                  lazy
                                />
                              </button>
                            ))}

                          {rxMode === 'all' && allStandardEmojis.length > 18 && (
                            <button
                              type="button"
                              onClick={() => {
                                hapticSelection();
                                setRxPickerTab('standard');
                                setRxPickerOpen(true);
                              }}
                              className="rounded-full bg-white/[0.08] px-2.5 py-1 text-[12px] font-medium text-white/60 hover:bg-white/[0.14] hover:text-white cursor-pointer"
                            >
                              +{allStandardEmojis.length - 18}
                            </button>
                          )}

                          {rxMode === 'some' &&
                            rxSelected.length === 0 &&
                            rxCustomIds.length === 0 &&
                            !(overview.isChannel && rxPaid) && (
                              <span className="py-1 text-[13.5px] text-white/40">
                                Пока нет выбранных реакций
                              </span>
                            )}
                        </div>

                        {/* Add reactions trigger */}
                        <button
                          type="button"
                          onClick={() => {
                            hapticSelection();
                            setRxPickerOpen((prev) => !prev);
                          }}
                          className="flex w-full items-center justify-between border-t border-white/[0.07] px-4 py-3 text-left transition-colors hover:bg-white/[0.04] cursor-pointer"
                        >
                          <span className="text-[16px] font-normal text-white/40">
                            {rxPickerOpen ? 'Скрыть выбор реакций' : 'Добавить реакции...'}
                          </span>
                          <Plus
                            className={`h-4.5 w-4.5 text-white/40 transition-transform duration-200 ${
                              rxPickerOpen ? 'rotate-45 text-white/75' : ''
                            }`}
                          />
                        </button>

                        {/* Inline frosted reaction picker */}
                        {rxPickerOpen && (
                          <div className="border-t border-white/[0.08] bg-black/25 px-3 pt-2.5 pb-3">
                            <div className="mb-2.5 flex items-center justify-between gap-2">
                              <div className="inline-flex items-center rounded-full border border-white/[0.14] bg-white/[0.07] p-0.5 backdrop-blur-xl">
                                <button
                                  type="button"
                                  onClick={() => {
                                    hapticSelection();
                                    setRxPickerTab('standard');
                                  }}
                                  className={`rounded-full px-3 py-1 text-[12px] font-medium transition-all cursor-pointer ${
                                    rxPickerTab === 'standard'
                                      ? 'bg-white/[0.22] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.38)]'
                                      : 'text-white/60 hover:text-white'
                                  }`}
                                >
                                  Стандартные
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    hapticSelection();
                                    setRxPickerTab('custom');
                                  }}
                                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-medium transition-all cursor-pointer ${
                                    rxPickerTab === 'custom'
                                      ? 'bg-white/[0.22] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.38)]'
                                      : 'text-white/60 hover:text-white'
                                  }`}
                                >
                                  {!canUseCustomReactions && (
                                    <Lock className="h-3 w-3 shrink-0 opacity-75" />
                                  )}
                                  <span>Мои эмодзи</span>
                                </button>
                              </div>

                              {rxPickerTab === 'custom' &&
                                canUseCustomReactions &&
                                maxCustomForChannel !== null && (
                                  <span className="text-[12px] font-medium text-white/55 tabular-nums">
                                    {rxCustomIds.length} / {maxCustomForChannel}
                                  </span>
                                )}

                              {rxPickerTab === 'standard' && (
                                <div className="flex items-center gap-2.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      hapticSelection();
                                      setRxMode('all');
                                      setRxSelected(allStandardEmojis);
                                    }}
                                    className="text-[12px] font-medium text-[#7DD3FC] hover:opacity-80 cursor-pointer"
                                  >
                                    Все
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      hapticSelection();
                                      setRxMode('some');
                                      setRxSelected([]);
                                      setRxCustomIds([]);
                                    }}
                                    className="text-[12px] font-medium text-white/45 hover:text-white cursor-pointer"
                                  >
                                    Сброс
                                  </button>
                                </div>
                              )}
                            </div>

                            {rxPickerTab === 'standard' ? (
                              <div className="grid max-h-[200px] grid-cols-7 gap-1.5 overflow-y-auto pr-0.5 tg-scroll">
                                {allStandardEmojis.map((emoji) => {
                                  const active =
                                    rxMode === 'all' || rxSelected.includes(emoji);
                                  return (
                                    <button
                                      key={`pick-std-${emoji}`}
                                      type="button"
                                      onClick={() => toggleStandardEmoji(emoji)}
                                      className={`tap-bounce relative flex aspect-square items-center justify-center rounded-xl border transition-all cursor-pointer ${
                                        active
                                          ? 'border-white/[0.28] bg-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.32)]'
                                          : 'border-transparent bg-white/[0.04] opacity-55 hover:opacity-100 hover:bg-white/[0.09]'
                                      }`}
                                      title={emoji}
                                    >
                                      <TgEmoji emoji={emoji} size={24} />
                                      {active && (
                                        <span className="absolute -right-0.5 -top-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#30D158] text-white shadow-sm">
                                          <Check className="h-2.5 w-2.5" strokeWidth={3} />
                                        </span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            ) : isBasicChat ? (
                              <div className="flex flex-col items-center gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.04] px-4 py-5 text-center">
                                <Lock className="h-5 w-5 text-white/45" />
                                <p className="text-[13px] font-medium text-white/85">
                                  Недоступно в обычных группах
                                </p>
                                <p className="text-[12px] leading-snug text-white/45">
                                  Пользовательские (Premium) эмодзи-реакции поддерживаются только в каналах и супергруппах с бустами.
                                </p>
                              </div>
                            ) : boostsLoading && boosts === null ? (
                              <div className="flex flex-col items-center justify-center gap-2 py-6">
                                <Loader2 className="h-5 w-5 animate-spin text-[#7DD3FC]" />
                                <span className="text-[12px] text-white/50">
                                  Проверяем уровень бустов…
                                </span>
                              </div>
                            ) : !canUseCustomReactions ? (
                              <div className="flex flex-col items-center gap-2.5 rounded-2xl border border-white/[0.10] bg-white/[0.04] px-4 py-5 text-center">
                                <div className="flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.07]">
                                  <Lock className="h-4.5 w-4.5 text-white/75" />
                                </div>
                                <div className="space-y-1">
                                  <p className="text-[13.5px] font-semibold text-white">
                                    {boostsError
                                      ? 'Не удалось проверить бусты'
                                      : 'Нужен минимум 1 уровень бустов'}
                                  </p>
                                  <p className="text-[12px] leading-snug text-white/50">
                                    {boostsError
                                      ? boostsError
                                      : `Сейчас: уровень ${boostLevel} (${boostCount} ${boostCount === 1 ? 'буст' : boostCount >= 2 && boostCount <= 4 ? 'буста' : 'бустов'}). В Telegram нельзя добавлять премиум-эмодзи реакции без бустов.`}
                                  </p>
                                </div>
                                <div className="flex items-center gap-2 pt-0.5">
                                  {boostsError ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        hapticSelection();
                                        void loadBoosts(true);
                                      }}
                                      className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.20] bg-white/[0.10] px-3.5 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-white/[0.16] cursor-pointer"
                                    >
                                      <RefreshCw className="h-3.5 w-3.5" />
                                      <span>Повторить</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => navigateTo('boosts')}
                                      className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.22] bg-white/[0.10] px-3.5 py-1.5 text-[12px] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] transition-colors hover:bg-white/[0.16] cursor-pointer"
                                    >
                                      <Zap className="h-3.5 w-3.5 text-[#FBBF24]" />
                                      <span>Перейти к бустам</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            ) : rxPacksLoading ? (
                              <div className="flex items-center justify-center py-6">
                                <Loader2 className="h-5 w-5 animate-spin text-[#7DD3FC]" />
                              </div>
                            ) : rxEmojiPacks.length === 0 ? (
                              <div className="py-5 text-center text-[12.5px] text-white/45">
                                У вас пока нет установленных наборов эмодзи
                              </div>
                            ) : (
                              <div className="space-y-2.5">
                                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 tg-no-scrollbar">
                                  {rxEmojiPacks.map((pack) => {
                                    const isActive = rxActivePackId === pack.id;
                                    return (
                                      <button
                                        key={pack.id}
                                        type="button"
                                        onClick={() => {
                                          hapticSelection();
                                          void loadReactionEmojiPack(pack);
                                        }}
                                        title={pack.title}
                                        className={`tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-all cursor-pointer ${
                                          isActive
                                            ? 'border border-white/[0.24] bg-white/[0.18]'
                                            : 'border border-transparent hover:bg-white/[0.08]'
                                        }`}
                                      >
                                        {pack.thumbDocId ? (
                                          <AnimatedCustomEmoji
                                            documentId={pack.thumbDocId}
                                            fallback="✨"
                                            size={22}
                                            animate={false}
                                            priority="high"
                                            lazy
                                          />
                                        ) : (
                                          <span className="text-[11px] font-semibold text-white/75">
                                            {pack.title.slice(0, 1)}
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                                {rxPackDocsLoading ? (
                                  <div className="flex items-center justify-center py-6">
                                    <Loader2 className="h-5 w-5 animate-spin text-[#7DD3FC]" />
                                  </div>
                                ) : (
                                  <div className="grid max-h-[175px] grid-cols-7 gap-1.5 overflow-y-auto pr-0.5 tg-scroll">
                                    {rxPackDocs.slice(0, 70).map((doc) => {
                                      const id = doc.id.toString();
                                      const active = rxCustomIds.includes(id);
                                      return (
                                        <button
                                          key={`pick-cust-${id}`}
                                          type="button"
                                          onClick={() => toggleCustomEmoji(id)}
                                          className={`tap-bounce relative flex aspect-square items-center justify-center rounded-xl border transition-all cursor-pointer ${
                                            active
                                              ? 'border-white/[0.28] bg-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.32)]'
                                              : 'border-transparent bg-white/[0.04] hover:bg-white/[0.09]'
                                          }`}
                                        >
                                          <AnimatedCustomEmoji
                                            documentId={id}
                                            fallback="✨"
                                            size={24}
                                            animate={false}
                                            priority="high"
                                            lazy
                                          />
                                          {active && (
                                            <span className="absolute -right-0.5 -top-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#30D158] text-white shadow-sm">
                                              <Check className="h-2.5 w-2.5" strokeWidth={3} />
                                            </span>
                                          )}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      <p className="mt-2 px-3.5 text-[12.5px] leading-snug text-white/45">
                        {isBasicChat
                          ? 'Чтобы использовать собственные наборы эмодзи для реакций, сначала преобразуйте группу в супергруппу и наберите бусты.'
                          : canUseCustomReactions
                            ? 'Вы можете выбирать пользовательские эмодзи из установленных наборов в пределах уровня бустов.'
                            : 'Нажмите на уже выбранную реакцию выше, чтобы убрать её. Добавление новых премиум-эмодзи откроется после достижения 1 уровня бустов.'}
                      </p>
                    </div>

                    {rxMode === 'all' && !isBasicChat && (
                      <div>
                        <div className="flex items-center justify-between gap-3 rounded-[22px] border border-white/[0.11] bg-white/[0.06] px-4 py-3 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[15.5px] font-normal text-white">
                              {!canUseCustomReactions && (
                                <Lock className="h-3.5 w-3.5 shrink-0 text-white/45" />
                              )}
                              <span>Разрешить пользовательские эмодзи</span>
                            </div>
                            {!canUseCustomReactions && (
                              <div className="mt-0.5 text-[12px] text-white/45">
                                Требуется минимум 1 уровень бустов (сейчас: {boostLevel})
                              </div>
                            )}
                          </div>
                          <IosGreenSwitch
                            checked={Boolean(rxCustom && canUseCustomReactions)}
                            label="Разрешить пользовательские эмодзи"
                            onToggle={() => {
                              if (!canUseCustomReactions && !rxCustom) {
                                const msg =
                                  'Для пользовательских (Premium) эмодзи-реакций нужен минимум 1 уровень бустов';
                                onNotify?.(msg);
                                setError(msg);
                                return;
                              }
                              setRxCustom((v) => !v);
                            }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Section 3: Max reactions per post slider */}
                    <div>
                      <div className="mb-2 px-3.5 text-[12px] font-medium uppercase tracking-[0.04em] text-white/45">
                        Количество реакций на публикацию
                      </div>
                      <div className="rounded-[22px] border border-white/[0.11] bg-white/[0.06] px-4 py-4 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                        <div className="flex items-center justify-between text-[13.5px]">
                          <span className="w-6 text-left text-white/40 tabular-nums">1</span>
                          <span className="text-[16px] font-medium text-white tabular-nums">
                            {rxLimit} {pluralReactionsRu(rxLimit)}
                          </span>
                          <span className="w-6 text-right text-white/40 tabular-nums">11</span>
                        </div>

                        <div className="relative mt-4 flex h-[30px] items-center">
                          {/* Track background */}
                          <div className="h-[5px] w-full overflow-hidden rounded-full bg-white/[0.16]">
                            <div
                              className="h-full rounded-full bg-white/85 transition-[width] duration-100"
                              style={{width: `${sliderPercent}%`}}
                            />
                          </div>

                          {/* Step notch dots */}
                          <div className="pointer-events-none absolute inset-x-[4px] flex items-center justify-between">
                            {Array.from({length: 11}, (_, i) => {
                              const step = i + 1;
                              return (
                                <span
                                  key={step}
                                  className={`h-[3px] w-[3px] rounded-full ${
                                    step <= rxLimit ? 'bg-black/25' : 'bg-white/25'
                                  }`}
                                />
                              );
                            })}
                          </div>

                          {/* iOS-style white pill thumb */}
                          <div
                            className="pointer-events-none absolute top-1/2 h-[22px] w-[36px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_3px_12px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.9)] transition-[left] duration-100"
                            style={{
                              left: `calc(${sliderPercent}% + ${(0.5 - sliderPercent / 100) * 36}px)`,
                            }}
                          />

                          {/* Accessible native range overlay */}
                          <input
                            type="range"
                            min={1}
                            max={11}
                            step={1}
                            value={rxLimit}
                            aria-label="Количество реакций на публикацию"
                            onChange={(e) => {
                              const nextVal = Number(e.target.value);
                              if (nextVal !== rxLimit) {
                                hapticSelection();
                                setRxLimit(nextVal);
                              }
                            }}
                            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                          />
                        </div>
                      </div>
                      <p className="mt-2 px-3.5 text-[12.5px] leading-snug text-white/45">
                        Задайте максимальное количество разных реакций на публикацию, в том числе для ранее опубликованных сообщений.
                      </p>
                    </div>

                    {/* Section 4: Paid star reactions toggle (channels only) */}
                    {overview.isChannel && (
                      <div>
                        <div className="flex items-center justify-between gap-3 rounded-[22px] border border-white/[0.11] bg-white/[0.06] px-4 py-3 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                          <span className="text-[16px] font-normal text-white">
                            Включить платные реакции
                          </span>
                          <IosGreenSwitch
                            checked={rxPaid}
                            label="Включить платные реакции"
                            onToggle={() => setRxPaid((v) => !v)}
                          />
                        </div>
                        <p className="mt-2 px-3.5 text-[12.5px] leading-snug text-white/45">
                          Включите, чтобы подписчики могли отправлять Звёзды Telegram в качестве реакций. Вы получите 100% от суммы.
                        </p>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })()}

          {/* ==================== CHANNEL STARS BALANCE ==================== */}
          {page === 'balance' && (
            <div className="space-y-4">
              <div className="rounded-[24px] border border-white/[0.08] bg-[#1C1C1E] px-5 py-6 text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-[#FFD23F] to-[#FF9800] shadow-[0_8px_24px_rgba(255,160,0,0.38)]">
                  <Star className="h-7 w-7 fill-white text-white" />
                </div>
                <div className="mt-3 flex items-center justify-center gap-1.5 font-mono-num text-[34px] font-bold leading-none text-white tabular-nums">
                  <Star className="h-6 w-6 fill-[#FFB800] text-[#FFB800]" />
                  <span>{balanceInfo ? balanceInfo.balance.toLocaleString('ru-RU') : '—'}</span>
                </div>
                <p className="mt-1.5 text-[13px] text-[#8E95A2]">
                  Баланс звёзд канала
                </p>
                {balanceInfo && balanceInfo.reactionsCount > 0 && (
                  <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 py-1 text-[12px] text-white/80">
                    <Star className="h-3.5 w-3.5 fill-[#FFB800] text-[#FFB800]" />
                    <span>
                      {balanceInfo.reactionsTotal.toLocaleString('ru-RU')} звёзд из{' '}
                      {balanceInfo.reactionsCount} реакций
                    </span>
                  </div>
                )}
              </div>

              {balanceLoading && !balanceInfo ? (
                <div className="flex flex-col items-center justify-center gap-2 py-12 text-white/55">
                  <Loader2 className="h-6 w-6 animate-spin text-[#FFB800]" />
                  <span className="text-[12.5px]">Загрузка истории звёзд...</span>
                </div>
              ) : balanceInfo && balanceInfo.transactions.length > 0 ? (
                <div className="overflow-hidden rounded-[22px] border border-white/[0.08] bg-[#1C1C1E] divide-y divide-white/[0.06]">
                  {balanceInfo.transactions.map((tx) => {
                    const canOpenSender = Boolean(
                      tx.senderId && !tx.isAnonymous && onOpenUserProfile
                    );
                    const isPositive = tx.stars >= 0;
                    const rowContent = (
                      <>
                        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-[#2C2C2E]">
                          {tx.senderId && !tx.isAnonymous ? (
                            <Avatar id={tx.senderId} title={tx.senderName} fill />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[#8E95A2]">
                              {tx.isReaction ? (
                                <Star className="h-5 w-5 fill-[#FFB800]/80 text-[#FFB800]" />
                              ) : (
                                <CircleDollarSign className="h-5 w-5 text-[#3DBB54]" />
                              )}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1 text-left">
                          <div className="truncate text-[14.5px] font-medium text-white">
                            {tx.senderName}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-[#8E95A2]">
                            <span>
                              {tx.isReaction
                                ? 'Звёздная реакция'
                                : tx.isGift
                                  ? 'Подарок'
                                  : tx.title || tx.description || 'Транзакция'}
                            </span>
                            {tx.msgId ? <span>· Пост #{tx.msgId}</span> : null}
                            {tx.date ? <span>· {formatStarTxDate(tx.date)}</span> : null}
                          </div>
                        </div>
                        <div
                          className={`inline-flex shrink-0 items-center gap-1 font-mono-num text-[14px] font-semibold tabular-nums ${
                            isPositive ? 'text-[#34C759]' : 'text-[#FF6B6B]'
                          }`}
                        >
                          <span>
                            {isPositive ? '+' : ''}
                            {tx.stars}
                          </span>
                          <Star className="h-3.5 w-3.5 fill-[#FFB800] text-[#FFB800]" />
                        </div>
                      </>
                    );

                    return canOpenSender ? (
                      <button
                        key={tx.id}
                        type="button"
                        onClick={() => {
                          hapticSelection();
                          onOpenUserProfile!(tx.senderId!, tx.senderName);
                        }}
                        className="flex w-full items-center gap-3 px-4 py-3 transition-colors hover:bg-white/[0.05] cursor-pointer"
                      >
                        {rowContent}
                      </button>
                    ) : (
                      <div key={tx.id} className="flex w-full items-center gap-3 px-4 py-3">
                        {rowContent}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-[22px] border border-white/[0.08] bg-[#1C1C1E] px-4 py-10 text-center text-[13.5px] text-[#8E95A2]">
                  Пока нет входящих звёздных реакций или транзакций
                </div>
              )}
            </div>
          )}

          {/* ==================== GROUP PERMISSIONS + SLOW MODE ==================== */}
          {page === 'permissions' && overview && permsDraft && (
            <div className="space-y-4">
              <TgSettingsGroup title="Что могут участники этой группы?">
                {([
                  {key: 'sendMessages', label: 'Отправка сообщений', Icon: Send, color: 'blue'},
                  {key: 'sendPhotos', label: 'Фотографии', Icon: ImageIcon, color: 'green'},
                  {key: 'sendVideos', label: 'Видеозаписи', Icon: Video, color: 'cyan'},
                  {key: 'sendRoundvideos', label: 'Видеосообщения', Icon: Video, color: 'teal'},
                  {key: 'sendVoices', label: 'Голосовые сообщения', Icon: Mic, color: 'indigo'},
                  {key: 'sendAudios', label: 'Музыка (аудиофайлы)', Icon: Music, color: 'pink'},
                  {key: 'sendDocs', label: 'Файлы', Icon: FileText, color: 'slate'},
                  {key: 'sendStickers', label: 'Стикеры', Icon: Smile, color: 'orange'},
                  {key: 'sendGifs', label: 'GIF-анимации', Icon: Sparkles, color: 'purple'},
                  {key: 'embedLinks', label: 'Предпросмотр ссылок', Icon: Link2, color: 'blue'},
                  {key: 'sendPolls', label: 'Создание опросов', Icon: BarChart3, color: 'gold'},
                  {key: 'inviteUsers', label: 'Добавление участников', Icon: UserPlus, color: 'green'},
                  {key: 'pinMessages', label: 'Закрепление сообщений', Icon: Pin, color: 'orange'},
                  {key: 'changeInfo', label: 'Изменение профиля группы', Icon: Shield, color: 'red'},
                  ...(overview.isForum
                    ? [{key: 'manageTopics', label: 'Создание тем', Icon: Layers, color: 'teal'} as const]
                    : []),
                ] as const).map(({key, label, Icon, color}) => (
                  <TgSettingsToggleRow
                    key={key}
                    badge={
                      <TgBadge color={color}>
                        <Icon className="h-4 w-4 text-white" />
                      </TgBadge>
                    }
                    title={label}
                    checked={Boolean(permsDraft[key])}
                    onToggle={() =>
                      setPermsDraft((prev) =>
                        prev ? {...prev, [key]: !prev[key]} : prev
                      )
                    }
                  />
                ))}
              </TgSettingsGroup>

              {overview.isMegagroup && (
                <TgSettingsGroup
                  title="Медленный режим"
                  footer="Интервал, через который участники могут отправлять следующее сообщение."
                >
                  <div className="p-3">
                    <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
                      {SLOW_MODE_OPTIONS.map((opt) => (
                        <button
                          key={opt.sec}
                          type="button"
                          onClick={async () => {
                            const client = telegramService.getRawClient();
                            if (!client) return;
                            hapticSelection();
                            try {
                              await updateChannelSlowMode(client, chatId, opt.sec);
                              setOverview((prev) =>
                                prev ? {...prev, slowmodeSeconds: opt.sec} : prev
                              );
                              onNotify?.(
                                opt.sec === 0
                                  ? 'Медленный режим выключен'
                                  : `Медленный режим: ${opt.label}`
                              );
                            } catch (err) {
                              onNotify?.(err instanceof Error ? err.message : 'Недостаточно прав');
                            }
                          }}
                          className={`rounded-xl py-2 text-[12px] font-semibold transition cursor-pointer ${
                            overview.slowmodeSeconds === opt.sec
                              ? 'bg-[#2B9AF3] text-white'
                              : 'bg-white/[0.06] text-white/75 hover:bg-white/[0.12]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </TgSettingsGroup>
              )}
            </div>
          )}

          {/* ==================== ADMINS LIST ==================== */}
          {page === 'admins' && (
            <div className="space-y-4">
              {!overview?.isBasicChat && overview?.canManage && (
                <TgSettingsGroup>
                  <TgSettingsRow
                    badge={
                      <TgBadge color="blue">
                        <UserPlus className="h-4 w-4 text-white" />
                      </TgBadge>
                    }
                    title="Добавить администратора"
                    subtitle="Выберите участника из списка"
                    showChevron
                    onClick={() => navigateTo('members')}
                  />
                </TgSettingsGroup>
              )}

              <TgSettingsGroup title="Команда администраторов">
                {loading && adminsList.length === 0 ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
                  </div>
                ) : (
                  adminsList.map((m) => (
                    <button
                      key={m.userId}
                      type="button"
                      disabled={m.role === 'creator' || overview?.isBasicChat}
                      onClick={() => openAdminEditor(m)}
                      className="tg-settings-row cursor-pointer disabled:cursor-default disabled:opacity-95"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <Avatar id={m.userId} title={m.name} size="sm" />
                        <div className="min-w-0 text-left">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[14.5px] font-medium text-white">
                              {m.name}
                            </span>
                            {m.role === 'creator' ? (
                              <Crown className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                            ) : (
                              <Shield className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
                            )}
                          </div>
                          <div className="truncate text-[11.5px] text-[#8E95A2]">
                            {m.rank || (m.role === 'creator' ? 'Владелец' : 'Администратор')}
                            {m.promotedBy && m.role !== 'creator'
                              ? ` · от ${m.promotedBy}`
                              : ''}
                          </div>
                        </div>
                      </div>
                      {m.role !== 'creator' && !overview?.isBasicChat && (
                        <span className="text-[12px] text-[#7DD3FC]">Права</span>
                      )}
                    </button>
                  ))
                )}
              </TgSettingsGroup>
            </div>
          )}

          {/* ==================== ADMIN RIGHTS EDITOR ==================== */}
          {page === 'admin_edit' && editingAdmin && overview && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3">
                <Avatar id={editingAdmin.userId} title={editingAdmin.name} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-semibold text-white">
                    {editingAdmin.name}
                  </div>
                  <div className="truncate text-[12px] text-[#8E95A2]">
                    {editingAdmin.username ? `@${editingAdmin.username}` : 'Участник'}
                  </div>
                </div>
              </div>

              <TgSettingsGroup
                title="Должность (до 16 символов)"
                footer="Отображается рядом с именем администратора."
              >
                <input
                  type="text"
                  maxLength={16}
                  value={editRank}
                  onChange={(e) => setEditRank(e.target.value)}
                  placeholder="Например: Модератор"
                  className="w-full bg-transparent px-4 py-3 text-[14.5px] text-white placeholder-white/35 outline-none"
                />
              </TgSettingsGroup>

              <TgSettingsGroup title="Что может этот администратор?">
                {([
                  {key: 'changeInfo', label: 'Изменение профиля', show: true},
                  {key: 'postMessages', label: 'Публикация сообщений', show: isChan},
                  {key: 'editMessages', label: 'Изменение сообщений', show: isChan},
                  {key: 'deleteMessages', label: 'Удаление сообщений', show: true},
                  {key: 'banUsers', label: 'Блокировка пользователей', show: true},
                  {key: 'inviteUsers', label: 'Пригласительные ссылки', show: true},
                  {key: 'pinMessages', label: 'Закрепление сообщений', show: !isChan},
                  {key: 'manageTopics', label: 'Управление темами', show: overview.isForum},
                  {key: 'manageCall', label: 'Управление видеочатами', show: true},
                  {key: 'postStories', label: 'Публикация историй', show: isChan},
                  {key: 'editStories', label: 'Изменение историй', show: isChan},
                  {key: 'deleteStories', label: 'Удаление историй', show: isChan},
                  {key: 'addAdmins', label: 'Назначение администраторов', show: true},
                  {key: 'anonymous', label: 'Анонимность', show: !isChan},
                ] as const)
                  .filter((item) => item.show)
                  .map(({key, label}) => (
                    <TgSettingsToggleRow
                      key={key}
                      title={label}
                      checked={Boolean(editRights[key])}
                      onToggle={() =>
                        setEditRights((prev) => ({...prev, [key]: !prev[key]}))
                      }
                    />
                  ))}
              </TgSettingsGroup>

              {editingAdmin.role === 'admin' && (
                <TgSettingsGroup>
                  <TgSettingsRow
                    badge={
                      <TgBadge color="red">
                        <ShieldOff className="h-4 w-4 text-white" />
                      </TgBadge>
                    }
                    title="Снять с должности администратора"
                    danger
                    disabled={saving}
                    onClick={() => void handleDemoteAdmin()}
                  />
                </TgSettingsGroup>
              )}
            </div>
          )}

          {/* ==================== MEMBERS LIST ==================== */}
          {page === 'members' && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 rounded-2xl border border-white/[0.1] bg-white/[0.05] px-3 py-2">
                <Search className="h-4 w-4 shrink-0 text-white/45" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Поиск участников..."
                  className="min-w-0 flex-1 bg-transparent text-[14px] text-white placeholder-white/40 outline-none"
                />
                {memberSearch && (
                  <button
                    type="button"
                    onClick={() => setMemberSearch('')}
                    className="text-white/45 hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <TgSettingsGroup>
                {loading && membersList.length === 0 ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
                  </div>
                ) : membersList.length === 0 ? (
                  <div className="px-4 py-6 text-center text-[13px] text-[#8E95A2]">
                    Участники не найдены
                  </div>
                ) : (
                  membersList.map((m) => (
                    <div key={m.userId} className="tg-settings-row">
                      <button
                        type="button"
                        disabled={!onOpenUserProfile}
                        onClick={() => {
                          if (!onOpenUserProfile) return;
                          hapticSelection();
                          onOpenUserProfile(m.userId, m.name);
                        }}
                        className={`flex min-w-0 flex-1 items-center gap-3 text-left transition-opacity ${
                          onOpenUserProfile ? 'cursor-pointer active:opacity-75' : 'cursor-default'
                        }`}
                      >
                        <Avatar id={m.userId} title={m.name} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[14px] font-medium text-white">
                              {m.name}
                            </span>
                            {m.role === 'creator' && (
                              <Crown className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                            )}
                            {m.role === 'admin' && (
                              <Shield className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
                            )}
                          </div>
                          <div className="truncate text-[11.5px] text-[#8E95A2]">
                            {m.rank ||
                              (m.role === 'creator'
                                ? 'Владелец'
                                : m.role === 'admin'
                                  ? 'Администратор'
                                  : m.username
                                    ? `@${m.username}`
                                    : m.isBot
                                      ? 'Бот'
                                      : 'Участник')}
                          </div>
                        </div>
                      </button>

                      {!m.isSelf &&
                        m.role !== 'creator' &&
                        overview?.canManage &&
                        !overview.isBasicChat && (
                          <div className="flex shrink-0 items-center gap-1">
                            {memberBusyId === m.userId ? (
                              <Loader2 className="h-4 w-4 animate-spin text-[#38BDF8]" />
                            ) : (
                              <>
                                <button
                                  type="button"
                                  title="Настроить права админа"
                                  onClick={() => openAdminEditor(m)}
                                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/15 text-[#7DD3FC] hover:bg-sky-500/25 cursor-pointer"
                                >
                                  <Shield className="h-3.5 w-3.5" />
                                </button>
                                {!isChan && (
                                  <button
                                    type="button"
                                    title="Ограничить (мут)"
                                    onClick={() => setMuteTarget(m)}
                                    className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 cursor-pointer"
                                  >
                                    <MicOff className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  title="Заблокировать"
                                  onClick={() => void handleMemberRestrict(m, 'ban')}
                                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        )}
                    </div>
                  ))
                )}
              </TgSettingsGroup>
            </div>
          )}

          {/* ==================== REMOVED / BANNED ==================== */}
          {page === 'removed' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-white/[0.06] p-1">
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setRemovedTab('kicked');
                  }}
                  className={`rounded-xl py-2 text-[13px] font-semibold transition cursor-pointer ${
                    removedTab === 'kicked' ? 'bg-[#2B9AF3] text-white' : 'text-white/65'
                  }`}
                >
                  Заблокированы
                </button>
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setRemovedTab('banned');
                  }}
                  className={`rounded-xl py-2 text-[13px] font-semibold transition cursor-pointer ${
                    removedTab === 'banned' ? 'bg-[#2B9AF3] text-white' : 'text-white/65'
                  }`}
                >
                  Ограничены
                </button>
              </div>

              <TgSettingsGroup>
                {loading && removedList.length === 0 ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
                  </div>
                ) : removedList.length === 0 ? (
                  <div className="px-4 py-6 text-center text-[13px] text-[#8E95A2]">
                    Список пуст
                  </div>
                ) : (
                  removedList.map((m) => (
                    <div key={m.userId} className="tg-settings-row">
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <Avatar id={m.userId} title={m.name} size="sm" />
                        <div className="min-w-0">
                          <div className="truncate text-[14px] font-medium text-white">
                            {m.name}
                          </div>
                          <div className="truncate text-[11.5px] text-[#8E95A2]">
                            {m.kickedBy ? `От: ${m.kickedBy}` : m.username ? `@${m.username}` : 'Ограничен'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={memberBusyId === m.userId}
                        onClick={() => void handleMemberRestrict(m, 'unban')}
                        className="rounded-xl bg-emerald-500/20 px-3 py-1.5 text-[12px] font-medium text-emerald-300 hover:bg-emerald-500/30 cursor-pointer disabled:opacity-50"
                      >
                        Снять
                      </button>
                    </div>
                  ))
                )}
              </TgSettingsGroup>
            </div>
          )}

          {/* ==================== INVITES & JOIN REQUESTS (Screenshot 5) ==================== */}
          {page === 'invites' && (() => {
            const primaryInvite = invites.find((i) => i.permanent) ?? invites[0] ?? null;
            const extraInvites = primaryInvite
              ? invites.filter((i) => i.link !== primaryInvite.link)
              : [];
            return (
              <div className="space-y-5">
                {/* Friendly header section */}
                <div className="flex flex-col items-center px-3 text-center">
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-[#2B9AF3] to-[#6366F1] text-white shadow-[0_12px_30px_rgba(43,154,243,0.3)]">
                    <Link2 className="h-8 w-8" />
                  </div>
                  <p className="mt-3 max-w-[290px] text-[13px] leading-relaxed text-white/55">
                    Любой пользователь Telegram сможет вступить в Вашу {isChan ? 'канал' : 'группу'}, перейдя по этой ссылке.
                  </p>
                </div>

                {/* Primary Invite Card (Screenshot 5) */}
                <div className="space-y-2">
                  <div className="px-2 text-[12px] font-medium uppercase tracking-wide text-white/48">
                    ССЫЛКА-ПРИГЛАШЕНИЕ
                  </div>
                  <div className="space-y-3 rounded-[24px] border border-white/[0.07] bg-[#222225] p-3.5">
                    <div className="relative flex h-12 items-center justify-center rounded-[18px] bg-[#16212c] px-11">
                      <button
                        type="button"
                        onClick={async () => {
                          if (!primaryInvite) return;
                          await copyTextUniversal(primaryInvite.link);
                          onNotify?.('Ссылка скопирована');
                        }}
                        className="truncate font-mono-num text-[16px] font-medium text-white cursor-pointer"
                      >
                        {primaryInvite ? formatInviteDisplay(primaryInvite.link) : 'Ссылок пока нет'}
                      </button>
                      {primaryInvite && (
                        <button
                          type="button"
                          aria-label="Действия со ссылкой"
                          onClick={() =>
                            setInviteActionMenuLink((prev) =>
                              prev === primaryInvite.link ? null : primaryInvite.link
                            )
                          }
                          className="absolute right-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.18] text-white hover:bg-white/[0.28] cursor-pointer"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    {primaryInvite && inviteActionMenuLink === primaryInvite.link && (
                      <div className="flex flex-wrap gap-1.5 px-1">
                        <button
                          type="button"
                          onClick={async () => {
                            setInviteActionMenuLink(null);
                            try {
                              const url = await generateLinkQrDataUrl(primaryInvite.link);
                              setQrPreview({link: primaryInvite.link, url});
                            } catch {
                              onNotify?.('Не удалось создать QR-код');
                            }
                          }}
                          className="flex-1 rounded-xl bg-white/[0.09] px-3 py-2 text-[12.5px] font-medium text-white cursor-pointer"
                        >
                          QR-код
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const client = telegramService.getRawClient();
                            if (!client) return;
                            setInviteActionMenuLink(null);
                            await revokeExportedInvite(client, chatId, primaryInvite.link);
                            void loadInvites();
                            onNotify?.('Ссылка сброшена');
                          }}
                          className="flex-1 rounded-xl bg-rose-500/20 px-3 py-2 text-[12.5px] font-medium text-rose-200 cursor-pointer"
                        >
                          Сбросить
                        </button>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={!primaryInvite}
                        onClick={async () => {
                          if (!primaryInvite) return;
                          await copyTextUniversal(primaryInvite.link);
                          onNotify?.('Ссылка скопирована');
                        }}
                        className="flex h-11 items-center justify-center rounded-[18px] bg-[#b8b8bc] text-[15px] font-semibold text-[#111214] transition hover:bg-[#cbcbd0] active:scale-[0.98] disabled:opacity-45 cursor-pointer"
                      >
                        Копировать
                      </button>
                      <button
                        type="button"
                        disabled={!primaryInvite}
                        onClick={() =>
                          primaryInvite && void shareLinkUniversal(primaryInvite.link, onNotify)
                        }
                        className="flex h-11 items-center justify-center rounded-[18px] bg-[#b8b8bc] text-[15px] font-semibold text-[#111214] transition hover:bg-[#cbcbd0] active:scale-[0.98] disabled:opacity-45 cursor-pointer"
                      >
                        Поделиться
                      </button>
                    </div>

                    <div className="pt-0.5 text-center text-[13.5px] text-white/48">
                      {primaryInvite && primaryInvite.usage > 0
                        ? `Присоединились: ${primaryInvite.usage}`
                        : 'никто пока не присоединился'}
                    </div>
                  </div>
                </div>

                {/* Join Requests */}
                {joinRequests.length > 0 && (
                  <TgSettingsGroup title={`Заявки на вступление (${joinRequests.length})`}>
                    {joinRequests.map((req) => (
                      <div key={req.userId} className="tg-settings-row">
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <Avatar id={req.userId} title={req.name} size="sm" />
                          <div className="min-w-0">
                            <div className="truncate text-[13.5px] font-medium text-white">
                              {req.name}
                            </div>
                            {req.username && (
                              <div className="truncate text-[11px] text-[#8E95A2]">
                                @{req.username}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              const client = telegramService.getRawClient();
                              if (!client) return;
                              await handleJoinRequest(client, chatId, req.userId, true);
                              setJoinRequests((prev) => prev.filter((r) => r.userId !== req.userId));
                              onNotify?.(`${req.name} принят`);
                            }}
                            className="rounded-lg bg-emerald-500/20 px-2.5 py-1 text-[11.5px] font-medium text-emerald-300 cursor-pointer"
                          >
                            Принять
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const client = telegramService.getRawClient();
                              if (!client) return;
                              await handleJoinRequest(client, chatId, req.userId, false);
                              setJoinRequests((prev) => prev.filter((r) => r.userId !== req.userId));
                            }}
                            className="rounded-lg bg-rose-500/20 px-2 py-1 text-[11.5px] font-medium text-rose-300 cursor-pointer"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    ))}
                  </TgSettingsGroup>
                )}

                {/* Additional Invite Links (Screenshot 5) */}
                <div className="space-y-2">
                  <div className="px-2 text-[12px] font-medium uppercase tracking-wide text-white/48">
                    ДОПОЛНИТЕЛЬНЫЕ ССЫЛКИ
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setShowNewInviteForm((v) => !v);
                    }}
                    className="flex w-full items-center gap-3 rounded-[22px] border border-white/[0.07] bg-[#222225] px-4 py-3.5 text-left transition hover:bg-[#28282c] cursor-pointer"
                  >
                    <Plus className="h-5 w-5 text-white/80" />
                    <span className="text-[16px] font-normal text-white">Создать ссылку</span>
                  </button>

                  {showNewInviteForm && (
                    <form
                      onSubmit={handleCreateInvite}
                      className="space-y-3 rounded-[22px] border border-white/[0.12] bg-[#222225] p-3.5"
                    >
                      <div className="text-[13.5px] font-semibold text-white">
                        Новая пригласительная ссылка
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={inviteTitle}
                          onChange={(e) => setInviteTitle(e.target.value)}
                          placeholder="Название"
                          className="h-9 rounded-xl border border-white/12 bg-black/30 px-3 text-[13px] text-white outline-none"
                        />
                        <input
                          type="number"
                          min={1}
                          value={inviteLimit}
                          onChange={(e) => setInviteLimit(e.target.value)}
                          placeholder="Лимит входов"
                          className="h-9 rounded-xl border border-white/12 bg-black/30 px-3 text-[13px] text-white outline-none"
                        />
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {INVITE_EXPIRE_OPTIONS.map((opt) => (
                          <button
                            key={opt.sec}
                            type="button"
                            onClick={() => setInviteExpireSec(opt.sec)}
                            className={`rounded-lg py-1.5 text-[11px] font-medium cursor-pointer ${
                              inviteExpireSec === opt.sec
                                ? 'bg-[#2B9AF3] text-white'
                                : 'bg-white/[0.07] text-white/70'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      <label className="flex items-center gap-2 text-[12.5px] text-white/80 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={inviteReqNeeded}
                          onChange={(e) => setInviteReqNeeded(e.target.checked)}
                          className="accent-[#2B9AF3]"
                        />
                        <span>Запрашивать одобрение администратора</span>
                      </label>
                      <button
                        type="submit"
                        disabled={saving}
                        className="h-10 w-full rounded-xl bg-[#2B9AF3] text-[13px] font-semibold text-white cursor-pointer disabled:opacity-50"
                      >
                        Создать ссылку
                      </button>
                    </form>
                  )}

                  {extraInvites.length > 0 && (
                    <div className="divide-y divide-white/[0.06] overflow-hidden rounded-[22px] border border-white/[0.07] bg-[#222225]">
                      {extraInvites.map((inv) => (
                        <div key={inv.link} className="flex items-center justify-between gap-2 px-4 py-3">
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[14px] font-medium text-white">
                              {inv.title || 'Дополнительная ссылка'}
                            </div>
                            <div className="truncate font-mono-num text-[12px] text-[#7DD3FC]">
                              {formatInviteDisplay(inv.link)}
                            </div>
                            <div className="text-[11px] text-white/48">
                              Переходов: {inv.usage}
                              {inv.usageLimit ? ` / ${inv.usageLimit}` : ''}
                              {inv.requestNeeded ? ' · По заявкам' : ''}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              title="QR-код"
                              onClick={async () => {
                                try {
                                  const url = await generateLinkQrDataUrl(inv.link);
                                  setQrPreview({link: inv.link, url});
                                } catch {
                                  onNotify?.('Не удалось создать QR-код');
                                }
                              }}
                              className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/[0.08] text-white/80 hover:bg-white/[0.15] cursor-pointer"
                            >
                              <QrCode className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Копировать"
                              onClick={async () => {
                                await copyTextUniversal(inv.link);
                                onNotify?.('Ссылка скопирована');
                              }}
                              className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/[0.08] text-[#7DD3FC] hover:bg-white/[0.15] cursor-pointer"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Отозвать"
                              onClick={async () => {
                                const client = telegramService.getRawClient();
                                if (!client) return;
                                await revokeExportedInvite(client, chatId, inv.link);
                                setInvites((prev) => prev.filter((x) => x.link !== inv.link));
                                onNotify?.('Ссылка отозвана');
                              }}
                              className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <p className="px-2 text-[12.5px] leading-relaxed text-white/48">
                    Вы можете создать дополнительные ссылки и задать для них срок действия или ограничение на число пользователей.
                  </p>
                </div>
              </div>
            );
          })()}

          {/* ==================== RECENT ACTIONS ==================== */}
          {page === 'recent' && (
            <div className="space-y-3">
              <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {LOG_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setLogFilter(cat.id);
                    }}
                    className={`shrink-0 rounded-full px-3 py-1 text-[12px] font-medium transition cursor-pointer ${
                      logFilter === cat.id
                        ? 'bg-[#2B9AF3] text-white'
                        : 'bg-white/[0.07] text-white/65 hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {loading && adminLog.length === 0 ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
                </div>
              ) : filteredLog.length === 0 ? (
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-8 text-center text-[13px] text-[#8E95A2]">
                  Событий за последние 48 часов не найдено
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredLog.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-2xl border border-white/[0.08] bg-white/[0.04] px-3.5 py-2.5"
                    >
                      <div className="flex items-center justify-between text-[11.5px]">
                        <span className="font-semibold text-[#7DD3FC]">{ev.userName}</span>
                        <span className="font-mono-num text-[#8E95A2]">
                          {new Date(ev.date * 1000).toLocaleString('ru-RU', {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[13px] text-white/90">{ev.summary}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ==================== BOOSTS ==================== */}
          {page === 'boosts' && (
            <div className="space-y-4">
              {loading && !boosts ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="h-6 w-6 animate-spin text-[#A78BFA]" />
                </div>
              ) : boosts ? (
                <>
                  <div className="rounded-3xl border border-violet-400/25 bg-gradient-to-br from-violet-500/20 via-indigo-500/15 to-sky-500/10 p-5 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#7B61FF] to-[#C06AF8] shadow-lg">
                      <Zap className="h-6 w-6 text-white" />
                    </div>
                    <div className="mt-3 text-[20px] font-bold text-white">
                      Уровень {boosts.level}
                    </div>
                    <div className="mt-1 text-[13px] text-white/75">
                      Голосов: <span className="font-mono-num font-semibold text-white">{boosts.boosts}</span>
                      {boosts.nextLevelBoosts ? ` / ${boosts.nextLevelBoosts}` : ''}
                    </div>
                    {boosts.nextLevelBoosts && boosts.nextLevelBoosts > 0 && (
                      <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#7B61FF] to-[#C06AF8]"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round((boosts.boosts / boosts.nextLevelBoosts) * 100)
                            )}%`,
                          }}
                        />
                      </div>
                    )}
                    {typeof boosts.premiumAudiencePercent === 'number' && (
                      <div className="mt-3 text-[12px] text-white/60">
                        Доля подписчиков с Telegram Premium: {boosts.premiumAudiencePercent}%
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        const client = telegramService.getRawClient();
                        if (!client) return;
                        try {
                          await applyBoostToPeer(client, chatId);
                          onNotify?.('Голос отправлен!');
                          void loadBoosts();
                        } catch (err) {
                          onNotify?.(
                            err instanceof Error ? err.message : 'Нет доступных слотов буста'
                          );
                        }
                      }}
                      className="mt-4 h-11 w-full rounded-2xl bg-gradient-to-r from-[#7B61FF] to-[#B667F8] text-[14px] font-semibold text-white shadow-lg cursor-pointer"
                    >
                      Отдать голос
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          )}

          {/* ==================== SIMILAR CHANNELS ==================== */}
          {page === 'similar' && (
            <TgSettingsGroup title="Рекомендованные Telegram">
              {loading && recs.length === 0 ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
                </div>
              ) : recs.length === 0 ? (
                <div className="px-4 py-6 text-center text-[13px] text-[#8E95A2]">
                  Похожие каналы пока не найдены
                </div>
              ) : (
                recs.map((rc) => (
                  <button
                    key={rc.id}
                    type="button"
                    onClick={() => {
                      onOpenChannel?.(rc);
                      onClose();
                    }}
                    className="tg-settings-row cursor-pointer"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar id={rc.id} title={rc.title} size="sm" />
                      <div className="min-w-0 text-left">
                        <div className="truncate text-[14px] font-medium text-white">
                          {rc.title}
                        </div>
                        <div className="truncate text-[11.5px] text-[#8E95A2]">
                          {rc.username ? `@${rc.username}` : ''}
                          {rc.participantsCount ? ` · ${rc.participantsCount} подп.` : ''}
                        </div>
                      </div>
                    </div>
                    <MessageCircle className="h-4 w-4 text-[#7DD3FC]" />
                  </button>
                ))
              )}
            </TgSettingsGroup>
          )}
        </div>
        )}

        {/* QR Code Overlay */}
        {qrPreview && (
          <div
            className="absolute inset-0 z-20 flex items-center justify-center bg-black/75 p-5 backdrop-blur-sm"
            onClick={() => setQrPreview(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex flex-col items-center rounded-3xl border border-white/15 bg-[#1C1C1E] p-5 shadow-2xl"
            >
              <img
                src={qrPreview.url}
                alt="QR приглашения"
                className="h-48 w-48 rounded-2xl bg-white p-2.5"
              />
              <p className="mt-3 max-w-[220px] truncate font-mono-num text-[12px] text-[#7DD3FC]">
                {qrPreview.link}
              </p>
              <button
                type="button"
                onClick={() => setQrPreview(null)}
                className="mt-4 h-9 rounded-full bg-white/10 px-6 text-[13px] font-medium text-white cursor-pointer"
              >
                Закрыть
              </button>
            </div>
          </div>
        )}

        {/* Mute Duration Sheet */}
        {muteTarget && (
          <div
            className="absolute inset-0 z-20 flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm"
            onClick={() => setMuteTarget(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-3xl border border-white/12 bg-[#1C1C1E] p-4 shadow-2xl"
            >
              <div className="mb-3 flex items-center gap-2.5">
                <Clock className="h-4.5 w-4.5 text-amber-300" />
                <div className="truncate text-[15px] font-semibold text-white">
                  Ограничить: {muteTarget.name}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {MUTE_DURATION_OPTIONS.map((opt) => (
                  <button
                    key={opt.sec}
                    type="button"
                    onClick={() => void handleMemberRestrict(muteTarget, 'mute', opt.sec)}
                    className="h-10 rounded-xl bg-white/[0.08] text-[13px] font-medium text-white hover:bg-white/[0.15] cursor-pointer"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setMuteTarget(null)}
                className="mt-3 h-10 w-full rounded-xl bg-white/[0.04] text-[13px] text-white/70 cursor-pointer"
              >
                Отмена
              </button>
            </div>
          </div>
        )}

        {/* Delete Confirmation */}
        {confirmDeleteOpen && overview && (
          <div
            className="absolute inset-0 z-20 flex items-center justify-center bg-black/75 p-5 backdrop-blur-sm"
            onClick={() => !deletingChat && setConfirmDeleteOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xs rounded-3xl border border-white/15 bg-[#1C1C1E] p-5 text-center shadow-2xl"
            >
              <Trash2 className="mx-auto h-8 w-8 text-rose-400" />
              <h4 className="mt-3 text-[16px] font-semibold text-white">
                {isChan ? 'Удалить канал?' : 'Удалить группу?'}
              </h4>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#8E95A2]">
                «{overview.title}» и вся история сообщений будут удалены навсегда для всех.
              </p>
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  disabled={deletingChat}
                  onClick={() => setConfirmDeleteOpen(false)}
                  className="h-10 flex-1 rounded-xl bg-white/[0.08] text-[13px] font-medium text-white cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  disabled={deletingChat}
                  onClick={() => void handleDeleteChat()}
                  className="flex h-10 flex-1 items-center justify-center rounded-xl bg-rose-500 text-[13px] font-semibold text-white cursor-pointer disabled:opacity-50"
                >
                  {deletingChat ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Удалить'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Floating Liquid Glass Save Button on Reactions page */}
        {page === 'reactions' && overview && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-[#0e1013]/85 via-[#0e1013]/40 to-transparent px-4 pb-5 pt-8 safe-pb">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveReactions()}
              className="tap-bounce pointer-events-auto flex h-[52px] w-full items-center justify-center gap-2 rounded-full border border-white/[0.26] bg-white/[0.22] text-[16.5px] font-semibold text-white backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.44),inset_0_-1px_0.5px_rgba(255,255,255,0.10),0_12px_32px_rgba(0,0,0,0.48)] transition-all hover:bg-white/[0.28] disabled:opacity-60 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="h-5 w-5 animate-spin text-white" />
              ) : (
                'Сохранить изменения'
              )}
            </button>
          </div>
        )}
      </div>

      <AvatarCropModal
        open={Boolean(cropSourceFile)}
        file={cropSourceFile}
        title={isChan ? 'Фото канала' : 'Фото группы'}
        onCancel={() => setCropSourceFile(null)}
        onConfirm={(croppedFile, previewUrl) => {
          void handleConfirmCroppedPhoto(croppedFile, previewUrl);
        }}
      />
    </div>,
    document.body
  );
};
