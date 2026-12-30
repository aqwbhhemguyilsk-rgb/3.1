
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {Suspense, lazy, startTransition, useCallback, useEffect, useRef, useState} from 'react';
import {flushSync} from 'react-dom';
import {Check, CircleUserRound, ListMusic, Loader2, MessageCircle, Plus, Settings} from 'lucide-react';
import {Api} from 'teleproto';
import bigInt from 'big-integer';
import {ErrorBoundary} from './components/ErrorBoundary';
import {MusicPlayerProvider} from './components/MusicPlayerContext';
import {AuthScreen} from './components/AuthScreen';
import {Avatar} from './components/Avatar';
import {type ExternalUpdateState} from './components/AppUpdateModal';
import {type AvatarOriginRect} from './components/AvatarLightbox';
import {BetaModal, BrandName} from './components/BetaModal';
import {ChatList} from './components/ChatList';
import {ChatWindow} from './components/ChatWindow';
import {type ForwardChatTarget} from './components/ForwardTargetModal';
import {getReplySnippet} from './components/MessageBubble';
import {LiquidBottomNavPill} from './components/LiquidBottomNavPill';
import {markDicePending, normalizeDiceEmoji} from './services/diceStickerService';
import {
  buildOptimisticInlineMessage,
  sendInlineBotResult,
} from './services/inlineBotService';
import {type ActiveStoryRef} from './components/StoryViewer';
import {hasAnyGhostEnabled} from './utils/ghostRules';

const AppUpdateModal = lazy(() =>
  import('./components/AppUpdateModal').then((m) => ({default: m.AppUpdateModal}))
);
const AvatarLightbox = lazy(() =>
  import('./components/AvatarLightbox').then((m) => ({default: m.AvatarLightbox}))
);
const CallOverlayHost = lazy(() =>
  import('./components/CallOverlay').then((m) => ({default: m.CallOverlayHost}))
);
const ContactsScreen = lazy(() =>
  import('./components/ContactsScreen').then((m) => ({default: m.ContactsScreen}))
);
const ForwardTargetModal = lazy(() =>
  import('./components/ForwardTargetModal').then((m) => ({default: m.ForwardTargetModal}))
);
const InvitePreviewModal = lazy(() =>
  import('./components/InvitePreviewModal').then((m) => ({default: m.InvitePreviewModal}))
);
const PhoneActionModal = lazy(() =>
  import('./components/PhoneActionModal').then((m) => ({default: m.PhoneActionModal}))
);
const PlaylistModal = lazy(() =>
  import('./components/PlaylistModal').then((m) => ({default: m.PlaylistModal}))
);
const ProfileModal = lazy(() =>
  import('./components/ProfileModal').then((m) => ({default: m.ProfileModal}))
);
const ProfileScreen = lazy(() =>
  import('./components/ProfileScreen').then((m) => ({default: m.ProfileScreen}))
);
const SettingsScreen = lazy(() =>
  import('./components/SettingsScreen').then((m) => ({default: m.SettingsScreen}))
);
const StarsScreen = lazy(() =>
  import('./components/StarsScreen').then((m) => ({default: m.StarsScreen}))
);
const StickerPackModal = lazy(() =>
  import('./components/StickerPackModal').then((m) => ({default: m.StickerPackModal}))
);
const MiniAppSheet = lazy(() =>
  import('./components/MiniAppSheet').then((m) => ({default: m.MiniAppSheet}))
);
const StoryComposerModal = lazy(() =>
  import('./components/StoryComposerModal').then((m) => ({default: m.StoryComposerModal}))
);
const BirthdayGiftModal = lazy(() =>
  import('./components/BirthdayGiftModal').then((m) => ({default: m.BirthdayGiftModal}))
);
const StoryViewer = lazy(() =>
  import('./components/StoryViewer').then((m) => ({default: m.StoryViewer}))
);
import {
  dismissBirthdaysBannerToday,
  fetchTodayContactBirthdays,
  isBirthdaysBannerDismissed,
  type ContactBirthdayItem,
} from './services/birthdayService';
import {registerGlobalMiniAppHandler} from './services/botMiniAppService';
import {groupCallEvents} from './services/groupCallEvents';
import {
  clearStoryMediaCache,
  fetchAllStories,
  fetchStoryById,
  forwardStoryToChat,
  type StoryPeerGroup,
} from './services/storiesService';
import {
  isTelegramInternalUrl,
  openTelegramLinkInApp,
  registerGlobalTelegramLinkHandler,
} from './services/telegramLinkRouter';
import {audioPlayer, type MusicPlaylistItem} from './services/audioPlayer';
import {
  refreshMyProfileMusicIds,
  type ProfileTrackItem,
} from './services/profileMusicService';
import {preloadPlaylistIntoMemory} from './services/playlistService';
import {callManager} from './services/callManager';
import {clearStickerPickerCache} from './components/StickerPicker';
import {clearGifCache} from './services/gifService';
import {PasscodeLockScreen} from './components/PasscodeLockScreen';
import {isPasscodeEnabled, loadPasscodeConfig} from './services/passcodeService';
import {
  getBundledTelegramConfig,
  loadTelegramConfigFromServer,
  subscribeTelegramConfig,
} from './config';
import {
  checkForAppUpdate,
  consumePendingUpdateTrigger,
  detectPostUpdateUpgrade,
  getInstalledAppVersion,
  type UpdateReleaseInfo,
} from './services/appUpdater';
import {
  isGlobalMuted,
  onDeepLinkOpen,
  onNotificationTap,
  pushBackHandler,
  sendIncomingMessageNotification,
  syncStatusBarTheme,
  triggerHaptic,
} from './utils/native';
import {requestSystemPermissionsAfterLogin} from './utils/permissions';
import {setShowTimeSeconds} from './utils/timeFormat';
import {isLunaCallSignalText} from './utils/lunaCallSignal';
import {useLongPress} from './utils/useLongPress';
import {useLanguage} from './utils/i18n';
import {
  DEFAULT_GHOST,
  MAX_ACCOUNTS,
  appendEditHistory,
  clearAllStorage,
  clearAntiDeleteCache,
  clearCredentials,
  countDeletedMessages,
  clearInMemoryMediaDataCache,
  generateAccountSlotId,
  getActiveAccount,
  getAllCachedMessages,
  getCachedMessage,
  getCachedMessagesForChat,
  getCachedMessageMediaDataUrl,
  hasDeletedMessageId,
  loadAccountSession,
  loadAccounts,
  loadActiveSlotId,
  loadCachedDialogs,
  loadChatScrollPosition,
  loadCredentials,
  isAppearanceServiceMessage,
  loadGhostSettings,
  loadLunaSettings,
  loadUiState,
  markMessageIdDeleted,
  mergeDeletedMessagesForChat,
  patchAccountAvatar,
  patchAccountProfile,
  recordGlobalDeletedIds,
  removeAccount,
  removeCachedMessagesForChat,
  saveCachedDialogs,
  saveCachedMessage,
  saveCachedMessagesBatch,
  saveDeletedMessage,
  saveGhostSettings,
  saveLunaSettings,
  saveUiState,
  setActiveSlotId,
  updateCachedMessageText,
  upsertAccount,
} from './services/storage';
import {
  applyRemoteDraftUpdate,
  mergeServerDrafts,
} from './services/draftsService';
import {clearPinnedThumbMemoryCache} from './services/pinnedMessagesService';
import {clearStickerPackPreviewCache} from './services/stickerPackService';
import {
  getChatRemovalMeta,
  isSessionRevokedError,
  isUploadCancelledError,
  setChatArchiveStatus,
  setChatNotifyMute,
  telegramService,
  type AuthCodeDeliveryType,
  type ParsedUserStatus,
} from './services/telegramClient';
import {isChatPinned, sortDialogsWithPins} from './services/pinnedChatsService';
import {canForwardToDialog} from './utils/chatPermissions';
import {matchesDialogFilter} from './utils/dialogFilters';
import {
  parseSavedTheme,
  type AccountDialogFilter,
  type AppTheme,
  type AuthStep,
  type ChatDialog,
  type ChatMessage,
  type CustomEmojiEntityRef,
  type GhostSettings,
  type InlineBotEntity,
  type InlineBotResultItem,
  type LunaClientSettings,
  type MiniAppLaunchParams,
  type SavedAccount,
  type UserProfile,
  type MessageFormatEntityRef,
} from './types/telegram';

const CLIENT_ENABLED = true;

function formatNotificationBody(msg: ChatMessage, isGroup?: boolean): string {
  let body = msg.text.trim();
  if (!body) {
    switch (msg.media?.type) {
      case 'photo':
        body = '📷 Фотография';
        break;
      case 'video':
        body = msg.media.isRound ? '⭕ Видеосообщение' : '🎥 Видео';
        break;
      case 'voice':
        body = '🎤 Голосовое сообщение';
        break;
      case 'audio':
        body = '🎵 Аудио';
        break;
      case 'sticker':
        body = 'Стикер';
        break;
      case 'document':
        body = msg.media.fileName || '📎 Файл';
        break;
      default:
        body = 'Новое сообщение';
    }
  }
  if (isGroup && msg.senderName && msg.senderName.trim()) {
    return `${msg.senderName.trim()}: ${body}`;
  }
  return body;
}

export default function App() {
  if (!CLIENT_ENABLED) {
    return <ClientDisabledScreen />;
  }
  return <TelegraphffApp />;
}

function ClientDisabledScreen() {
  const [cleared, setCleared] = useState(false);

  const handleClear = () => {
    clearAllStorage();
    setCleared(true);
  };

  return (
    <div className="relative flex min-h-full w-full items-center justify-center overflow-hidden bg-[linear-gradient(160deg,#060d18_0%,#0a192f_55%,#0f2942_100%)] px-4 py-8 safe-pt safe-pb">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="liquid-ambient-orb liquid-orb-1" />
        <div className="liquid-ambient-orb liquid-orb-2" />
        <div className="liquid-ambient-orb liquid-orb-3" />
      </div>

      <div className="glass-card relative z-10 w-full max-w-sm rounded-3xl p-7 text-center">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-[#7DD3FC]">
          <BrandName />
        </h1>
        <p className="mt-2.5 text-sm text-[#D1D5DB]">
          Клиент временно отключён
        </p>
        <p className="mt-1.5 text-xs leading-relaxed text-[#9CA3AF]">
          Подключение к Telegram приостановлено, все файлы проекта сохранены.
        </p>

        <button
          type="button"
          onClick={handleClear}
          disabled={cleared}
          className="glass-btn mt-5 h-10 w-full px-4 text-xs font-medium text-[#E5E7EB] disabled:opacity-60 cursor-pointer"
        >
          {cleared ? 'Локальные данные очищены' : 'Очистить сохранённую сессию'}
        </button>
      </div>
    </div>
  );
}

function TelegraphffApp() {
  const {t} = useLanguage();
  const [theme, setTheme] = useState<AppTheme>(() => {
    try {
      return parseSavedTheme(localStorage.getItem('luna_theme_v2'));
    } catch {
      return 'black-optimized';
    }
  });
  const themeTransitionTimerRef = useRef<number | null>(null);
  const themeRef = useRef<AppTheme>(theme);
  themeRef.current = theme;

  const applyThemeDom = useCallback((nextTheme: AppTheme) => {
    document.documentElement.setAttribute('data-theme', nextTheme);
    document.documentElement.classList.add('dark');
    document.documentElement.style.colorScheme = 'dark';
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute(
        'content',
        nextTheme === 'black-optimized'
          ? '#000000'
          : nextTheme === 'chocolate'
            ? '#120804'
            : '#020203'
      );
    }
    syncStatusBarTheme(nextTheme);
    try {
      localStorage.setItem('luna_theme_v2', nextTheme);
    } catch {
      // ignore storage quota/privacy errors
    }
  }, []);

  const transitionThemeTo = useCallback(
    (nextTheme: AppTheme) => {
      if (nextTheme === themeRef.current) return;

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      if (prefersReducedMotion) {
        applyThemeDom(nextTheme);
        setTheme(nextTheme);
        return;
      }

      const root = document.documentElement;
      const startViewTransition = (
        document as Document & {
          startViewTransition?: (cb: () => void) => {finished: Promise<void>};
        }
      ).startViewTransition;

      if (typeof startViewTransition === 'function') {
        try {
          root.classList.add('theme-vt-active');
          const vt = startViewTransition.call(document, () => {
            flushSync(() => {
              setTheme(nextTheme);
            });
            applyThemeDom(nextTheme);
          });
          vt.finished.finally(() => {
            root.classList.remove('theme-vt-active');
          });
          return;
        } catch {
          root.classList.remove('theme-vt-active');
        }
      }

      // Smooth CSS fallback when View Transitions API is unavailable
      root.classList.add('theme-transitioning');
      if (themeTransitionTimerRef.current !== null) {
        window.clearTimeout(themeTransitionTimerRef.current);
      }
      applyThemeDom(nextTheme);
      setTheme(nextTheme);
      themeTransitionTimerRef.current = window.setTimeout(() => {
        root.classList.remove('theme-transitioning');
        themeTransitionTimerRef.current = null;
      }, 420);
    },
    [applyThemeDom]
  );

  useEffect(() => {
    return () => {
      if (themeTransitionTimerRef.current !== null) {
        window.clearTimeout(themeTransitionTimerRef.current);
      }
    };
  }, []);

  const [weakDeviceMode, setWeakDeviceMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('luna_weak_device') === '1';
    } catch {
      return false;
    }
  });
  const handleToggleWeakDevice = useCallback((enabled: boolean) => {
    setWeakDeviceMode(enabled);
    try {
      localStorage.setItem('luna_weak_device', enabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    applyThemeDom(theme);
  }, [theme, applyThemeDom]);

  const [lunaSettings, setLunaSettings] = useState<LunaClientSettings>(() =>
    loadLunaSettings()
  );

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-trash-color',
      lunaSettings.deletedTrashColor
    );
    setShowTimeSeconds(lunaSettings.showTimeSeconds);
    saveLunaSettings(lunaSettings);
  }, [lunaSettings]);

  const [authStep, setAuthStep] = useState<AuthStep>(() =>
    loadCredentials() ? 'connecting' : 'credentials'
  );
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isCodeViaApp, setIsCodeViaApp] = useState(false);
  const [authCodeLength, setAuthCodeLength] = useState(5);
  const [authDeliveryType, setAuthDeliveryType] = useState<AuthCodeDeliveryType>('app');
  const [authNextDeliveryType, setAuthNextDeliveryType] =
    useState<AuthCodeDeliveryType | null>(null);
  const [authResendTimeout, setAuthResendTimeout] = useState(60);
  const [authResendNonce, setAuthResendNonce] = useState(0);
  const [authEmailPattern, setAuthEmailPattern] = useState<string | undefined>(undefined);
  const [authFragmentUrl, setAuthFragmentUrl] = useState<string | undefined>(undefined);
  const [authResending, setAuthResending] = useState(false);

  const [pendingAuth, setPendingAuth] = useState<{
    apiId: number;
    apiHash: string;
    phone: string;
    phoneCodeHash: string;
    passwordHint?: string;
  } | null>(null);

  const [accounts, setAccounts] = useState<SavedAccount[]>(() => loadAccounts());
  const [activeSlotId, setActiveSlotIdState] = useState<string | null>(
    () => getActiveAccount()?.slotId ?? loadActiveSlotId()
  );
  const pendingNewSlotIdRef = useRef<string | null>(null);
  const accountSwitchGenRef = useRef(0);
  const dialogsLoadReqRef = useRef(0);
  const dialogsBgRefreshTimerRef = useRef<number | null>(null);
  const [addingAccount, setAddingAccount] = useState(false);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [switchingAccountId, setSwitchingAccountId] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(() => {
    const active = getActiveAccount();
    if (!active) return null;
    return {
      id: active.id,
      firstName: active.firstName || 'Пользователь',
      lastName: active.lastName || undefined,
      username: active.username || undefined,
      phone: active.phone || active.phoneNumber || undefined,
    };
  });
  const [dialogs, setDialogs] = useState<ChatDialog[]>(() => {
    const active = getActiveAccount();
    if (!active) return [];
    const cached = loadCachedDialogs(active.id);
    return cached ? cached.main.filter((d) => !d.isLeft) : [];
  });
  const [archivedDialogs, setArchivedDialogs] = useState<ChatDialog[]>(() => {
    const active = getActiveAccount();
    if (!active) return [];
    const cached = loadCachedDialogs(active.id);
    return cached ? cached.archived.filter((d) => !d.isLeft) : [];
  });
  const [archiveView, setArchiveView] = useState(false);
  const [archiveBusyId, setArchiveBusyId] = useState<string | null>(null);
  const [sidebarTab, setSidebarTab] = useState<'chats' | 'profile' | 'settings'>('chats');
  const [playlistOpen, setPlaylistOpen] = useState(false);
  const [contactsOpen, setContactsOpen] = useState(false);
  const [starsOpen, setStarsOpen] = useState(false);
  const [starsInitialBalance, setStarsInitialBalance] = useState<number | undefined>(undefined);
  const [starsInitialTab, setStarsInitialTab] = useState<'gifts' | 'history'>('gifts');
  const [tgConfigReady, setTgConfigReady] = useState<boolean>(
    () => getBundledTelegramConfig() !== null
  );
  useEffect(() => {
    const unsubscribe = subscribeTelegramConfig((cfg) => {
      setTgConfigReady(cfg !== null);
    });
    void loadTelegramConfigFromServer().then((cfg) => {
      if (cfg) setTgConfigReady(true);
    });
    return unsubscribe;
  }, []);
  useEffect(() => {
    const onOpenStars = (ev: Event) => {
      const detail = (ev as CustomEvent<{balance?: number}>).detail;
      if (typeof detail?.balance === 'number') {
        setStarsInitialBalance(detail.balance);
      }
      setStarsInitialTab('gifts');
      setStarsOpen(true);
    };
    window.addEventListener('luna:open-stars', onOpenStars);
    return () => window.removeEventListener('luna:open-stars', onOpenStars);
  }, []);
  const [betaOpen, setBetaOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [folders, setFolders] = useState<AccountDialogFilter[]>(() => {
    const active = getActiveAccount();
    if (!active) return [];
    const cached = loadCachedDialogs(active.id);
    return cached?.folders ?? [];
  });
  const foldersRef = useRef(folders);
  foldersRef.current = folders;
  const [dialogsLoading, setDialogsLoading] = useState(false);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [closingChat, setClosingChat] = useState(false);
  const [messagesByChat, setMessagesByChat] = useState<Record<string, ChatMessage[]>>({});
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [historyLoadedByChat, setHistoryLoadedByChat] = useState<Record<string, boolean>>({});
  const pendingDeepLinkUrlRef = useRef<string | null>(null);
  const botStartInFlightRef = useRef<Set<string>>(new Set());
  const uploadAbortControllersRef = useRef<Map<number, AbortController>>(new Map());
  const uploadCancelledIdsRef = useRef<Set<number>>(new Set());
  const uploadSeqRef = useRef<number>(0);
  const [hasMoreOlderByChat, setHasMoreOlderByChat] = useState<Record<string, boolean>>({});
  const [loadingOlderByChat, setLoadingOlderByChat] = useState<Record<string, boolean>>({});
  const [hasMoreNewerByChat, setHasMoreNewerByChat] = useState<Record<string, boolean>>({});
  const [loadingNewerByChat, setLoadingNewerByChat] = useState<Record<string, boolean>>({});
  const [isViewingSliceByChat, setIsViewingSliceByChat] = useState<Record<string, boolean>>({});
  const isViewingSliceByChatRef = useRef<Record<string, boolean>>({});
  const olderCursorByChatRef = useRef<Record<string, number>>({});
  const newerCursorByChatRef = useRef<Record<string, number>>({});
  const historyEpochByChatRef = useRef<Record<string, number>>({});
  const loadingOlderInFlightRef = useRef<Record<string, boolean>>({});
  const loadingNewerInFlightRef = useRef<Record<string, boolean>>({});
  const [sending, setSending] = useState(false);

  const setSliceViewingFlag = useCallback((chatId: string, viewing: boolean) => {
    isViewingSliceByChatRef.current[chatId] = viewing;
    setIsViewingSliceByChat((prev) =>
      prev[chatId] === viewing ? prev : {...prev, [chatId]: viewing}
    );
  }, []);

  const getKnownTopMessageId = useCallback((chatId: string): number => {
    const d =
      dialogsRef.current.find((item) => item.id === chatId) ??
      archivedDialogsRef.current.find((item) => item.id === chatId);
    return typeof d?.lastMessageId === 'number' && d.lastMessageId > 0 ? d.lastMessageId : 0;
  }, []);

  const [search, setSearch] = useState('');
  const [globalResults, setGlobalResults] = useState<ChatDialog[]>([]);
  const [globalLoading, setGlobalLoading] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [ephemeralDialog, setEphemeralDialog] = useState<ChatDialog | null>(null);
  const [joiningChannel, setJoiningChannel] = useState(false);
  const [activeFolderId, setActiveFolderId] = useState<number | 'all'>(() => {
    const active = getActiveAccount();
    if (!active) return 'all';
    const savedUi = loadUiState(active.id);
    return savedUi.activeFolderId ?? 'all';
  });
  const [ghost, setGhost] = useState<GhostSettings>(() => loadGhostSettings());
  const [profileTarget, setProfileTarget] = useState<{id: string | 'me'; title?: string} | null>(
    null
  );
  const [profileAccountPickerOpen, setProfileAccountPickerOpen] = useState(false);
  const profileLongPress = useLongPress(
    () => {
      setProfileAccountPickerOpen(true);
    },
    {delayMs: 1200, moveThresholdPx: 20, haptic: true}
  );
  const [phoneActionTarget, setPhoneActionTarget] = useState<string | null>(null);
  const [invitePreview, setInvitePreview] = useState<{
    hash: string;
    info: Api.ChatInvite | Api.ChatInvitePeek;
  } | null>(null);
  const [globalStickerSet, setGlobalStickerSet] = useState<Api.TypeInputStickerSet | null>(
    null
  );
  const [miniAppTarget, setMiniAppTarget] = useState<MiniAppLaunchParams | null>(null);
  const [storyPeers, setStoryPeers] = useState<StoryPeerGroup[]>([]);
  const [birthdayContacts, setBirthdayContacts] = useState<ContactBirthdayItem[]>([]);
  const [birthdaysDismissed, setBirthdaysDismissed] = useState<boolean>(() => {
    const active = getActiveAccount();
    return active ? isBirthdaysBannerDismissed(active.id) : false;
  });
  const [birthdayGiftModal, setBirthdayGiftModal] = useState<{
    open: boolean;
    initialUserId?: string;
  } | null>(null);
  const [storiesExpanded, setStoriesExpanded] = useState(false);
  const [storyComposerOpen, setStoryComposerOpen] = useState(false);
  const [activeStoryState, setActiveStoryState] = useState<ActiveStoryRef | null>(null);
  const [overrideStory, setOverrideStory] = useState<{
    group: StoryPeerGroup;
    storyIndex: number;
    isActive: boolean;
  } | null>(null);
  const [pendingJumpToMessage, setPendingJumpToMessage] = useState<{
    chatId: string;
    msgId: number;
    nonce: number;
  } | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<{
    entityId: string;
    title: string;
    imageUrl: string;
    originRect?: AvatarOriginRect;
  } | null>(null);
  const [updateModalRelease, setUpdateModalRelease] = useState<UpdateReleaseInfo | null>(null);
  const [updateAutoStartDownload, setUpdateAutoStartDownload] = useState(false);
  const [externalUpdateState, setExternalUpdateState] = useState<ExternalUpdateState | null>(null);
  const [availableUpdateRelease, setAvailableUpdateRelease] = useState<UpdateReleaseInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installedAppVersion] = useState(() => getInstalledAppVersion().versionName);
  const [toast, setToast] = useState<{
    text: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);
  const [appLocked, setAppLocked] = useState<boolean>(() => isPasscodeEnabled());
  const hiddenAtRef = useRef<number | null>(null);

  useEffect(() => {
    const onVisibilityChange = () => {
      const cfg = loadPasscodeConfig();
      if (!cfg.enabled) {
        hiddenAtRef.current = null;
        return;
      }
      if (document.hidden) {
        hiddenAtRef.current = Date.now();
        if (cfg.autoLockSec === 0) {
          setAppLocked(true);
        }
      } else if (hiddenAtRef.current !== null) {
        const elapsed = Date.now() - hiddenAtRef.current;
        hiddenAtRef.current = null;
        if (cfg.autoLockSec >= 0 && elapsed >= cfg.autoLockSec * 1000) {
          setAppLocked(true);
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);
  const [forwardTrackTarget, setForwardTrackTarget] = useState<{
    sourceChatId?: string;
    msgId?: number;
    photoUrl?: string;
    photoFileName?: string;
    story?: {group: StoryPeerGroup; storyId: number};
    title: string;
    modalTitle?: string;
    toastLabel?: string;
  } | null>(null);
  const [pinnedRefreshByChat, setPinnedRefreshByChat] = useState<Record<string, number>>({});
  const [typingByChat, setTypingByChat] = useState<Record<string, string>>({});
  const typingTimersRef = useRef<Map<string, number>>(new Map());
  const [deletedCount, setDeletedCount] = useState<number>(() =>
    countDeletedMessages(getActiveAccount()?.id)
  );
  const [blockedUserIds, setBlockedUserIds] = useState<Set<string>>(() => new Set());
  const blockedUserIdsRef = useRef<Set<string>>(blockedUserIds);
  blockedUserIdsRef.current = blockedUserIds;
  const [blockedTotalCount, setBlockedTotalCount] = useState<number>(0);
  const handleBlockStatusChanged = useCallback((peerId: string, blocked: boolean) => {
    const clean = peerId.trim();
    if (!clean) return;
    const prev = blockedUserIdsRef.current;
    const has = prev.has(clean);
    if (blocked && has) return;
    if (!blocked && !has) return;
    const next = new Set(prev);
    if (blocked) next.add(clean);
    else next.delete(clean);
    blockedUserIdsRef.current = next;
    setBlockedUserIds(next);
    setBlockedTotalCount((c) => {
      if (blocked) return Math.max(next.size, c + 1);
      return Math.max(0, c - 1);
    });
  }, []);

  const handleContactUpdated = useCallback(
    (info: {
      id: string;
      name: string;
      firstName: string;
      lastName: string;
      isContact: boolean;
    }) => {
      const targetId = info.id.trim();
      if (!targetId) return;
      const patchList = (prev: ChatDialog[]) =>
        prev.map((d) =>
          d.id === targetId
            ? {...d, title: info.name, isContact: info.isContact}
            : d
        );
      setDialogs(patchList);
      setArchivedDialogs(patchList);
      setEphemeralDialog((prev) =>
        prev && prev.id === targetId
          ? {...prev, title: info.name, isContact: info.isContact}
          : prev
      );
      setProfileTarget((prev) =>
        prev && prev.id === targetId ? {...prev, title: info.name} : prev
      );
    },
    []
  );

  const selectedChatIdRef = useRef<string | null>(null);
  selectedChatIdRef.current = selectedChatId;

  const userIdRef = useRef<string | null>(null);
  userIdRef.current = user?.id ?? null;

  const ghostRef = useRef<GhostSettings>(ghost);
  ghostRef.current = ghost;

  const knownDialogIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const next = new Set<string>();
    for (const d of dialogs) next.add(d.id);
    for (const d of archivedDialogs) next.add(d.id);
    knownDialogIdsRef.current = next;
  }, [dialogs, archivedDialogs]);

  const dialogsRef = useRef<ChatDialog[]>(dialogs);
  dialogsRef.current = dialogs;

  const archivedDialogsRef = useRef<ChatDialog[]>(archivedDialogs);
  archivedDialogsRef.current = archivedDialogs;

  const ephemeralDialogRef = useRef<ChatDialog | null>(ephemeralDialog);
  ephemeralDialogRef.current = ephemeralDialog;

  const messagesByChatRef = useRef<Record<string, ChatMessage[]>>(messagesByChat);
  messagesByChatRef.current = messagesByChat;

  // Tracks `${chatId}:${msgId}` for messages deleted by the user inside bot chats
  // so Telegram's UpdateDeleteMessages echo never resurrects them as Anti-Delete.
  const selfDeletedBotMsgIdsRef = useRef<Set<string>>(new Set());

  const isBotChatId = useCallback((chatId: string): boolean => {
    if (!chatId) return false;
    const d =
      dialogsRef.current.find((item) => item.id === chatId) ??
      archivedDialogsRef.current.find((item) => item.id === chatId) ??
      (ephemeralDialogRef.current?.id === chatId ? ephemeralDialogRef.current : null);
    if (d?.isBot) return true;
    return telegramService.isBotChat(chatId);
  }, []);

  const closeChatTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (closeChatTimerRef.current !== null) {
        window.clearTimeout(closeChatTimerRef.current);
      }
    };
  }, []);

  const handleCloseChat = useCallback(() => {
    if (!selectedChatIdRef.current) return;
    if (closeChatTimerRef.current !== null) return;
    setClosingChat(true);
    closeChatTimerRef.current = window.setTimeout(() => {
      closeChatTimerRef.current = null;
      setSelectedChatId(null);
      setClosingChat(false);
    }, 220);
  }, []);

  const globalSearchReqRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback(
    (text: string, options?: {actionLabel?: string; onAction?: () => void; durationMs?: number}) => {
      setToast({text, actionLabel: options?.actionLabel, onAction: options?.onAction});
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(
        () => setToast(null),
        options?.durationMs ?? (options?.onAction ? 3600 : 2800)
      );
    },
    []
  );

  const syncDeletedCount = useCallback((accountId?: string) => {
    setDeletedCount(countDeletedMessages(accountId ?? userIdRef.current ?? undefined));
  }, []);

  const loadDialogsList = useCallback(
    async (
      limit?: number,
      options?: {silent?: boolean; fastFirstBatch?: boolean}
    ) => {
      const reqGen = accountSwitchGenRef.current;
      const reqId = ++dialogsLoadReqRef.current;
      const silent = Boolean(options?.silent);
      const fastFirstBatch = Boolean(options?.fastFirstBatch);
      const safeLimit =
        typeof limit === 'number' && Number.isFinite(limit) && limit > 0
          ? Math.floor(limit)
          : 150;
      const effectiveMainLimit = fastFirstBatch
        ? Math.min(80, Math.max(40, safeLimit))
        : Math.min(400, Math.max(safeLimit, dialogsRef.current.length, 150));
      const effectiveArchiveLimit = Math.min(
        200,
        Math.max(safeLimit, archivedDialogsRef.current.length, 100)
      );

      if (!silent) {
        setDialogsLoading(true);
      }
      try {
        const [mainList, archivedList, accountFolders, blockedRes] = fastFirstBatch
          ? await Promise.all([
              telegramService.getDialogs(effectiveMainLimit, 0),
              Promise.resolve(null),
              telegramService.getDialogFilters().catch(() => null),
              Promise.resolve(null),
            ])
          : await Promise.all([
              telegramService.getDialogs(effectiveMainLimit, 0),
              telegramService.getDialogs(effectiveArchiveLimit, 1).catch(() => null),
              telegramService.getDialogFilters().catch(() => null),
              telegramService.getBlockedUsers(0, 100).catch(() => null),
            ]);
        // Ignore stale dialog results if the user switched accounts or a newer load finished
        if (
          accountSwitchGenRef.current !== reqGen ||
          dialogsLoadReqRef.current !== reqId
        ) {
          return;
        }

        const effectiveArchived = archivedList ?? archivedDialogsRef.current;
        let nextMain = mainList;
        let nextArchived = effectiveArchived;

        if (accountFolders !== null && accountFolders.length > 0) {
          const existingPeerKeys = new Set<string>();
          for (const d of nextMain) existingPeerKeys.add(d.peerKey);
          for (const d of nextArchived) existingPeerKeys.add(d.peerKey);
          const missingFolderDialogs =
            await telegramService.getMissingFolderDialogs(existingPeerKeys);
          if (
            accountSwitchGenRef.current !== reqGen ||
            dialogsLoadReqRef.current !== reqId
          ) {
            return;
          }
          if (missingFolderDialogs.length > 0) {
            const mainIds = new Set(nextMain.map((d) => d.id));
            const archivedIds = new Set(nextArchived.map((d) => d.id));
            const extraMain: ChatDialog[] = [];
            const extraArchived: ChatDialog[] = [];
            for (const d of missingFolderDialogs) {
              if (mainIds.has(d.id) || archivedIds.has(d.id)) continue;
              if ((d.folderId ?? (d.isArchived ? 1 : 0)) === 1) {
                archivedIds.add(d.id);
                extraArchived.push(d);
              } else {
                mainIds.add(d.id);
                extraMain.push(d);
              }
            }
            if (extraMain.length > 0) {
              nextMain = [...nextMain, ...extraMain];
            }
            if (extraArchived.length > 0) {
              nextArchived = [...nextArchived, ...extraArchived];
            }
          }
        }

        const mergeLiveDialogFreshness = (
          fetchedList: ChatDialog[],
          currentList: ChatDialog[]
        ): ChatDialog[] => {
          if (currentList.length === 0) return fetchedList;
          const currentById = new Map<string, ChatDialog>();
          for (const d of currentList) currentById.set(d.id, d);
          let needsReorder = false;
          const merged = fetchedList.map((fetched) => {
            const live = currentById.get(fetched.id);
            if (!live) return fetched;
            const liveId = typeof live.lastMessageId === 'number' ? live.lastMessageId : 0;
            const fetchedId =
              typeof fetched.lastMessageId === 'number' ? fetched.lastMessageId : 0;
            const liveIsNewer =
              (liveId > 0 && fetchedId > 0 && liveId > fetchedId) ||
              (liveId > 0 && fetchedId === 0) ||
              (liveId === fetchedId && live.lastMessageDate > fetched.lastMessageDate);
            if (!liveIsNewer) return fetched;
            needsReorder = true;
            return {
              ...fetched,
              lastMessageId: live.lastMessageId,
              lastMessageText: live.lastMessageText,
              lastMessageEntities: live.lastMessageEntities,
              lastMessageDate: live.lastMessageDate,
              lastMessageOut: live.lastMessageOut,
              lastMessageRead: live.lastMessageRead,
              lastMessageDeleted: live.lastMessageDeleted,
              unreadCount: Math.max(fetched.unreadCount, live.unreadCount),
              unreadMentionsCount: Math.max(
                fetched.unreadMentionsCount ?? 0,
                live.unreadMentionsCount ?? 0
              ),
            };
          });
          if (!needsReorder) return merged;
          return [...merged].sort((a, b) => {
            if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
              return a.isPinned ? -1 : 1;
            }
            return b.lastMessageDate - a.lastMessageDate;
          });
        };

        const mergedMain = mergeLiveDialogFreshness(nextMain, dialogsRef.current).filter(
          (d) => !d.isLeft
        );
        const mergedArchived = (
          archivedList !== null || nextArchived !== effectiveArchived
            ? mergeLiveDialogFreshness(nextArchived, archivedDialogsRef.current)
            : nextArchived
        ).filter((d) => !d.isLeft);

        const nextKnown = new Set<string>();
        for (const d of mergedMain) nextKnown.add(d.id);
        for (const d of mergedArchived) nextKnown.add(d.id);
        knownDialogIdsRef.current = nextKnown;

        setDialogs(mergedMain);
        if (archivedList !== null || nextArchived !== effectiveArchived) {
          setArchivedDialogs(mergedArchived);
        }
        const activeAcctId = userIdRef.current ?? undefined;
        saveCachedDialogs(
          mergedMain,
          mergedArchived,
          accountFolders ?? foldersRef.current ?? [],
          activeAcctId
        );
        if (fastFirstBatch) {
          // Immediately kick off full background hydration (150 main + archive + blocked + drafts + stories)
          window.setTimeout(() => {
            if (accountSwitchGenRef.current !== reqGen) return;
            void loadDialogsList(150, {silent: true});
          }, 120);
        } else {
          window.setTimeout(() => {
            if (
              accountSwitchGenRef.current !== reqGen ||
              !telegramService.getRawClient()?.connected
            ) {
              return;
            }
            telegramService.prefetchDialogsStartup(mergedMain, 20);
          }, 900);
          void telegramService.getAllDrafts().then((srvDrafts) => {
            if (srvDrafts.length > 0 && accountSwitchGenRef.current === reqGen) {
              mergeServerDrafts(srvDrafts, userIdRef.current ?? undefined);
            }
          });
          const storiesClient = telegramService.getRawClient();
          if (storiesClient?.connected) {
            void fetchAllStories(storiesClient).then((groups) => {
              if (
                accountSwitchGenRef.current === reqGen &&
                telegramService.getRawClient()?.connected
              ) {
                setStoryPeers(groups);
              }
            });
            const activeAccId = userIdRef.current ?? undefined;
            setBirthdaysDismissed(isBirthdaysBannerDismissed(activeAccId));
            void fetchTodayContactBirthdays(storiesClient)
              .then((items) => {
                if (
                  accountSwitchGenRef.current === reqGen &&
                  telegramService.getRawClient()?.connected
                ) {
                  setBirthdayContacts(items);
                }
              })
              .catch(() => {
                // Keep empty or existing state on transient error
              });
          }
        }
        // Only update folders when GetDialogFilters succeeded (never wipe on transient error)
        if (accountFolders !== null) {
          setFolders(accountFolders);
          setActiveFolderId((prev) =>
            prev === 'all' || accountFolders.some((f) => f.id === prev) ? prev : 'all'
          );
        }
        if (blockedRes) {
          const nextSet = new Set(blockedRes.items.map((item) => item.id));
          blockedUserIdsRef.current = nextSet;
          setBlockedUserIds(nextSet);
          setBlockedTotalCount(Math.max(blockedRes.totalCount, nextSet.size));
        }
      } catch {
        if (
          !silent &&
          accountSwitchGenRef.current === reqGen &&
          dialogsLoadReqRef.current === reqId
        ) {
          showToast('Не удалось загрузить список чатов');
        }
      } finally {
        if (
          !silent &&
          accountSwitchGenRef.current === reqGen &&
          dialogsLoadReqRef.current === reqId
        ) {
          setDialogsLoading(false);
        }
      }
    },
    [showToast]
  );

  const scheduleSilentDialogsRefresh = useCallback(() => {
    if (dialogsBgRefreshTimerRef.current !== null) return;
    dialogsBgRefreshTimerRef.current = window.setTimeout(() => {
      dialogsBgRefreshTimerRef.current = null;
      void loadDialogsList(undefined, {silent: true});
    }, 350);
  }, [loadDialogsList]);

  useEffect(() => {
    return () => {
      if (dialogsBgRefreshTimerRef.current !== null) {
        window.clearTimeout(dialogsBgRefreshTimerRef.current);
        dialogsBgRefreshTimerRef.current = null;
      }
    };
  }, []);

  const handleOpenArchive = useCallback(async () => {
    setArchiveView(true);
    setSearch('');
    setDialogsLoading(true);
    try {
      const archivedLimit = Math.min(200, Math.max(100, archivedDialogsRef.current.length));
      const archivedList = (await telegramService.getDialogs(archivedLimit, 1)).filter(
        (d) => !d.isLeft
      );
      setArchivedDialogs(archivedList);
    } catch {
      showToast('Не удалось загрузить архив');
    } finally {
      setDialogsLoading(false);
    }
  }, [showToast]);

  const handleCloseArchive = useCallback(async () => {
    setArchiveView(false);
    setSearch('');
    await loadDialogsList(undefined, {silent: false});
  }, [loadDialogsList]);

  const applyFolderPeerUpdates = useCallback(
    (updates: Array<{chatId: string; folderId: number}>) => {
      if (updates.length === 0) return;
      const updateMap = new Map<string, number>();
      for (const u of updates) {
        updateMap.set(u.chatId, u.folderId);
      }

      const byId = new Map<string, ChatDialog>();
      for (const d of dialogsRef.current) byId.set(d.id, d);
      for (const d of archivedDialogsRef.current) {
        if (!byId.has(d.id)) byId.set(d.id, d);
      }

      const nextMain: ChatDialog[] = [];
      const nextArchived: ChatDialog[] = [];
      let anyChanged = false;

      for (const d of byId.values()) {
        const updatedFolderId = updateMap.get(d.id);
        const currentFolderId = d.folderId ?? (d.isArchived ? 1 : 0);
        const finalFolderId =
          updatedFolderId !== undefined ? updatedFolderId : currentFolderId;
        const isArchived = finalFolderId === 1;
        if (updatedFolderId !== undefined && (updatedFolderId !== currentFolderId || d.isArchived !== isArchived)) {
          anyChanged = true;
        }
        const nextDialog: ChatDialog =
          updatedFolderId !== undefined
            ? {...d, folderId: finalFolderId, isArchived}
            : d;
        if (isArchived) {
          nextArchived.push(nextDialog);
        } else {
          nextMain.push(nextDialog);
        }
      }

      if (anyChanged) {
        nextMain.sort((a, b) => b.lastMessageDate - a.lastMessageDate);
        nextArchived.sort((a, b) => b.lastMessageDate - a.lastMessageDate);
        setDialogs(nextMain);
        setArchivedDialogs(nextArchived);
      }
    },
    []
  );

  const handleToggleArchive = useCallback(
    async (dialog: ChatDialog, archive: boolean) => {
      if (archiveBusyId === dialog.id) return;
      const targetFolderId = archive ? 1 : 0;
      const prevDialogs = dialogsRef.current;
      const prevArchived = archivedDialogsRef.current;

      setArchiveBusyId(dialog.id);
      applyFolderPeerUpdates([{chatId: dialog.id, folderId: targetFolderId}]);

      try {
        await telegramService.ensureConnected();
        const client = telegramService.getRawClient();
        const ok = client
          ? await setChatArchiveStatus(client, dialog.id, archive)
          : false;
        if (!ok) {
          setDialogs(prevDialogs);
          setArchivedDialogs(prevArchived);
          showToast(
            archive
              ? 'Не удалось переместить чат в архив'
              : 'Не удалось вернуть чат из архива'
          );
          return;
        }
        showToast(archive ? 'Чат перенесён в архив' : 'Чат возвращён из архива');
      } catch {
        setDialogs(prevDialogs);
        setArchivedDialogs(prevArchived);
        showToast(
          archive
            ? 'Не удалось переместить чат в архив'
            : 'Не удалось вернуть чат из архива'
        );
      } finally {
        setArchiveBusyId((curr) => (curr === dialog.id ? null : curr));
      }
    },
    [archiveBusyId, applyFolderPeerUpdates, showToast]
  );

  const handleBulkArchive = useCallback(
    async (targetDialogs: ChatDialog[], archive: boolean) => {
      const eligible = targetDialogs.filter((d) => !d.isSaved);
      if (eligible.length === 0) return;
      const targetFolderId = archive ? 1 : 0;
      const prevDialogs = dialogsRef.current;
      const prevArchived = archivedDialogsRef.current;

      applyFolderPeerUpdates(
        eligible.map((d) => ({chatId: d.id, folderId: targetFolderId}))
      );

      try {
        await telegramService.ensureConnected();
        const client = telegramService.getRawClient();
        if (!client) {
          setDialogs(prevDialogs);
          setArchivedDialogs(prevArchived);
          showToast('Нет подключения');
          return;
        }
        const results = await Promise.all(
          eligible.map((d) => setChatArchiveStatus(client, d.id, archive).catch(() => false))
        );
        const failedIds = new Set<string>();
        eligible.forEach((d, idx) => {
          if (!results[idx]) failedIds.add(d.id);
        });
        if (failedIds.size > 0) {
          applyFolderPeerUpdates(
            [...failedIds].map((id) => ({chatId: id, folderId: archive ? 0 : 1}))
          );
        }
        const okCount = eligible.length - failedIds.size;
        if (okCount > 0) {
          showToast(
            archive
              ? `В архив перенесено: ${okCount}`
              : `Из архива возвращено: ${okCount}`
          );
        } else {
          showToast(
            archive
              ? 'Не удалось переместить чаты в архив'
              : 'Не удалось вернуть чаты из архива'
          );
        }
      } catch {
        setDialogs(prevDialogs);
        setArchivedDialogs(prevArchived);
        showToast('Не удалось обновить архив');
      }
    },
    [applyFolderPeerUpdates, showToast]
  );

  const handleTogglePin = useCallback(
    async (dialog: ChatDialog, nextPinned: boolean) => {
      const myUserId = userIdRef.current ?? '';
      const currentFolder =
        !archiveView && activeFolderId !== 'all'
          ? foldersRef.current.find((f) => f.id === activeFolderId) ?? null
          : null;

      // Inside a custom Telegram folder: manage folder-level pinnedPeerKeys just like official Telegram
      if (currentFolder && !currentFolder.isChatlist) {
        const prevFolders = foldersRef.current;
        const wasInFolderPins = currentFolder.pinnedPeerKeys.includes(dialog.peerKey);
        const rawDialog =
          dialogsRef.current.find((d) => d.id === dialog.id) ??
          archivedDialogsRef.current.find((d) => d.id === dialog.id);
        const wasGloballyPinned = isChatPinned(
          dialog.id,
          Boolean(rawDialog?.isPinned),
          myUserId
        );

        if (nextPinned) {
          const nextPinnedPeerKeys = [
            dialog.peerKey,
            ...currentFolder.pinnedPeerKeys.filter((k) => k !== dialog.peerKey),
          ];
          const updatedFolder: AccountDialogFilter = {
            ...currentFolder,
            pinnedPeerKeys: nextPinnedPeerKeys,
          };
          const nextFolders = prevFolders.map((f) =>
            f.id === currentFolder.id ? updatedFolder : f
          );
          setFolders(nextFolders);
          try {
            await telegramService.saveDialogFilter(updatedFolder);
            saveCachedDialogs(
              dialogsRef.current,
              archivedDialogsRef.current,
              nextFolders,
              myUserId || undefined
            );
            showToast('Чат закреплён');
            return;
          } catch {
            // Roll back folder pin and fall through to global/local pin fallback
            setFolders(prevFolders);
          }
        } else {
          let folderUnpinned = false;
          if (wasInFolderPins) {
            const updatedFolder: AccountDialogFilter = {
              ...currentFolder,
              pinnedPeerKeys: currentFolder.pinnedPeerKeys.filter(
                (k) => k !== dialog.peerKey
              ),
            };
            const nextFolders = prevFolders.map((f) =>
              f.id === currentFolder.id ? updatedFolder : f
            );
            setFolders(nextFolders);
            try {
              await telegramService.saveDialogFilter(updatedFolder);
              saveCachedDialogs(
                dialogsRef.current,
                archivedDialogsRef.current,
                nextFolders,
                myUserId || undefined
              );
              folderUnpinned = true;
            } catch {
              setFolders(prevFolders);
            }
          }
          if (!wasGloballyPinned) {
            if (folderUnpinned || !wasInFolderPins) {
              showToast('Чат откреплён');
            } else {
              showToast('Не удалось открепить чат');
            }
            return;
          }
        }
      }

      const currentList = dialogsRef.current;
      const currentlyPinned = !nextPinned;
      const totalPinnedCount = currentList.filter((d) =>
        isChatPinned(d.id, Boolean(d.isPinned), myUserId)
      ).length;

      const result = await telegramService.toggleDialogPin(
        dialog.id,
        currentlyPinned,
        totalPinnedCount
      );

      if (result.error) {
        showToast(result.error);
        return;
      }

      const patch = (list: ChatDialog[]) => {
        const updated = list.map((d) =>
          d.id === dialog.id ? {...d, isPinned: result.pinned} : d
        );
        if (result.pinned) {
          const targetIdx = updated.findIndex((d) => d.id === dialog.id);
          if (targetIdx > 0) {
            const [target] = updated.splice(targetIdx, 1);
            updated.unshift(target);
          }
        }
        return sortDialogsWithPins(updated, myUserId);
      };
      setDialogs(patch);
      setArchivedDialogs(patch);
      showToast(result.pinned ? 'Чат закреплён' : 'Чат откреплён');
    },
    [activeFolderId, archiveView, showToast]
  );

  const handleMuteChat = useCallback(
    async (dialog: ChatDialog, muteSeconds: number | null) => {
      const prevDialogs = dialogsRef.current;
      const prevArchived = archivedDialogsRef.current;
      const nowSec = Math.floor(Date.now() / 1000);
      const nextMuteUntil =
        muteSeconds === null
          ? 0
          : muteSeconds === -1
            ? 2147483647
            : nowSec + muteSeconds;
      const nextMuted = nextMuteUntil > nowSec;

      const patchDialog = (list: ChatDialog[], isMuted: boolean, muteUntil: number) =>
        list.map((d) => (d.id === dialog.id ? {...d, isMuted, muteUntil} : d));

      setDialogs((prev) => patchDialog(prev, nextMuted, nextMuteUntil));
      setArchivedDialogs((prev) => patchDialog(prev, nextMuted, nextMuteUntil));
      setEphemeralDialog((prev) =>
        prev && prev.id === dialog.id ? {...prev, isMuted: nextMuted, muteUntil: nextMuteUntil} : prev
      );

      try {
        await telegramService.ensureConnected();
        const client = telegramService.getRawClient();
        if (!client) {
          setDialogs(prevDialogs);
          setArchivedDialogs(prevArchived);
          setEphemeralDialog((prev) =>
            prev && prev.id === dialog.id
              ? {...prev, isMuted: dialog.isMuted, muteUntil: dialog.muteUntil}
              : prev
          );
          showToast('Нет подключения к Telegram');
          return;
        }

        const res = await setChatNotifyMute(client, dialog.id, muteSeconds);
        if (!res.success) {
          setDialogs(prevDialogs);
          setArchivedDialogs(prevArchived);
          setEphemeralDialog((prev) =>
            prev && prev.id === dialog.id
              ? {...prev, isMuted: dialog.isMuted, muteUntil: dialog.muteUntil}
              : prev
          );
          showToast('Не удалось изменить настройки уведомлений');
          return;
        }

        const confirmedMuted = res.muteUntil > Math.floor(Date.now() / 1000);
        setDialogs((prev) => patchDialog(prev, confirmedMuted, res.muteUntil));
        setArchivedDialogs((prev) => patchDialog(prev, confirmedMuted, res.muteUntil));
        setEphemeralDialog((prev) =>
          prev && prev.id === dialog.id
            ? {...prev, isMuted: confirmedMuted, muteUntil: res.muteUntil}
            : prev
        );

        if (muteSeconds === null) {
          if (isGlobalMuted()) {
            showToast(
              'Звук чата включён (выключите общий режим „Не беспокоить“ в шапке, чтобы слышать все звуки)'
            );
          } else {
            showToast('Уведомления для чата включены');
          }
        } else {
          showToast(
            muteSeconds === -1
              ? 'Уведомления отключены навсегда'
              : 'Уведомления для чата отключены'
          );
        }
      } catch {
        setDialogs(prevDialogs);
        setArchivedDialogs(prevArchived);
        showToast('Не удалось изменить настройки уведомлений');
      }
    },
    [showToast]
  );

  const normalizeChatId = useCallback(
    (id: string | number | unknown): string => String(id ?? '').replace(/^-/, ''),
    []
  );

  const clearTypingForChat = useCallback((rawChatId: string) => {
    const key = String(rawChatId ?? '').replace(/^-/, '');
    if (!key) return;
    const prevTimer = typingTimersRef.current.get(key);
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
      typingTimersRef.current.delete(key);
    }
    setTypingByChat((prev) => {
      if (!(key in prev)) return prev;
      const next = {...prev};
      delete next[key];
      return next;
    });
  }, []);

  const applyUserStatusUpdate = useCallback(
    (userId: string, parsed: ParsedUserStatus) => {
      const targetId = String(userId ?? '').replace(/^-/, '');
      if (!targetId) return;
      const patchList = (prev: ChatDialog[]) =>
        prev.map((d) => {
          if (d.isGroup || d.isChannel || d.isSaved) return d;
          const dialogNorm = d.id.toString().replace(/^-/, '');
          if (dialogNorm !== targetId) return d;
          return {
            ...d,
            online: parsed.isOnline,
            isOnline: parsed.isOnline,
            statusText: parsed.statusText,
            wasOnline: parsed.wasOnline,
          };
        });
      setDialogs(patchList);
      setArchivedDialogs(patchList);
      setEphemeralDialog((prev) => {
        if (!prev || prev.isGroup || prev.isChannel || prev.isSaved) return prev;
        if (prev.id.toString().replace(/^-/, '') !== targetId) return prev;
        return {
          ...prev,
          online: parsed.isOnline,
          isOnline: parsed.isOnline,
          statusText: parsed.statusText,
          wasOnline: parsed.wasOnline,
        };
      });
    },
    []
  );

  useEffect(() => {
    const timers = typingTimersRef.current;
    return () => {
      for (const timerId of timers.values()) {
        window.clearTimeout(timerId);
      }
      timers.clear();
    };
  }, []);

  const promoteDialogPreview = useCallback(
    (chatId: string, updater: (d: ChatDialog) => ChatDialog) => {
      const bump = (prev: ChatDialog[]) => {
        const idx = prev.findIndex((d) => d.id === chatId);
        if (idx === -1) return prev;
        const next = [...prev];
        const [item] = next.splice(idx, 1);
        return [updater(item), ...next];
      };
      setDialogs(bump);
      setArchivedDialogs(bump);
    },
    []
  );

  const botSyncRef = useRef<{
    chatId: string;
    cancel: () => void;
    trigger: (delays: number[]) => void;
  } | null>(null);
  const scheduleBotSyncRef = useRef<(chatId: string, delays?: number[]) => void>(() => {});
  useEffect(() => {
    return () => {
      botSyncRef.current?.cancel();
      botSyncRef.current = null;
    };
  }, []);

  const seenLiveMsgKeysRef = useRef<Set<string>>(new Set());
  const rememberLiveMsgKey = useCallback((chatId: string, msgId: number) => {
    const msgKey = `${chatId}:${msgId}`;
    seenLiveMsgKeysRef.current.add(msgKey);
    if (seenLiveMsgKeysRef.current.size > 400) {
      const oldest = seenLiveMsgKeysRef.current.values().next().value;
      if (oldest) seenLiveMsgKeysRef.current.delete(oldest);
    }
  }, []);

  const mergeRichMessage = (existing: ChatMessage, incoming: ChatMessage): ChatMessage | null => {
    if (existing.isDeleted && !incoming.isDeleted) return null;
    const textChanged = Boolean(incoming.text && incoming.text !== existing.text);
    const markupGained =
      Boolean(incoming.replyMarkup) &&
      JSON.stringify(incoming.replyMarkup) !== JSON.stringify(existing.replyMarkup ?? null);
    const entitiesGained =
      Boolean(incoming.customEmojiEntities?.length) &&
      JSON.stringify(incoming.customEmojiEntities) !==
        JSON.stringify(existing.customEmojiEntities ?? null);
    const mediaGained = Boolean(incoming.media && !existing.media);
    const rawGained = Boolean(incoming.rawMessage && !existing.rawMessage);
    const editDateNewer = Boolean(
      typeof incoming.editDate === 'number' &&
        incoming.editDate > 0 &&
        incoming.editDate !== existing.editDate
    );
    const deletedFlipped = Boolean(incoming.isDeleted && !existing.isDeleted);
    const callActionChanged =
      Boolean(incoming.callAction) &&
      JSON.stringify(incoming.callAction) !== JSON.stringify(existing.callAction ?? null);
    const richMediaChanged =
      Boolean(incoming.richMedia) &&
      JSON.stringify(incoming.richMedia) !== JSON.stringify(existing.richMedia ?? null);
    const serviceActionChanged =
      Boolean(incoming.serviceAction) &&
      JSON.stringify(incoming.serviceAction) !== JSON.stringify(existing.serviceAction ?? null);
    const effectChanged =
      Boolean(incoming.effectId) && incoming.effectId !== existing.effectId;
    const replyGained =
      (Boolean(incoming.replyToMsgId) && incoming.replyToMsgId !== existing.replyToMsgId) ||
      (Boolean(incoming.replyToSenderName) &&
        incoming.replyToSenderName !== existing.replyToSenderName) ||
      (Boolean(incoming.replyToQuoteText) &&
        incoming.replyToQuoteText !== existing.replyToQuoteText);

    if (
      !textChanged &&
      !markupGained &&
      !entitiesGained &&
      !mediaGained &&
      !rawGained &&
      !editDateNewer &&
      !deletedFlipped &&
      !callActionChanged &&
      !richMediaChanged &&
      !serviceActionChanged &&
      !effectChanged &&
      !replyGained
    ) {
      return null;
    }

    return {
      ...existing,
      ...incoming,
      text: incoming.text || existing.text,
      media: incoming.media ?? existing.media,
      richMedia: incoming.richMedia ?? existing.richMedia,
      serviceAction: incoming.serviceAction ?? existing.serviceAction,
      callAction: incoming.callAction ?? existing.callAction,
      hasDownloadableMedia: Boolean(
        incoming.hasDownloadableMedia || existing.hasDownloadableMedia || incoming.media || existing.media
      ),
      replyMarkup: incoming.replyMarkup ?? existing.replyMarkup,
      replyToMsgId: incoming.replyToMsgId ?? existing.replyToMsgId,
      replyToSenderName: incoming.replyToSenderName ?? existing.replyToSenderName,
      replyToQuoteText: incoming.replyToQuoteText ?? existing.replyToQuoteText,
      customEmojiEntities: incoming.customEmojiEntities ?? existing.customEmojiEntities,
      effectId: incoming.effectId ?? existing.effectId,
      rawMessage: incoming.rawMessage ?? existing.rawMessage,
      cachedMediaUrl: existing.cachedMediaUrl || incoming.cachedMediaUrl,
      isDeleted: existing.isDeleted || incoming.isDeleted,
      deletedAt: existing.deletedAt ?? incoming.deletedAt,
      editHistory: existing.editHistory ?? incoming.editHistory,
    };
  };

  useEffect(() => {
    const timers: number[] = [];
    const unsubscribe = callManager.onCallEnded(({peerId, callId, isLuna, ownerUserId}) => {
      if (!peerId) return;
      const accountId = userIdRef.current ?? undefined;
      if (ownerUserId && accountId && ownerUserId !== accountId) {
        return;
      }

      if (callId) {
        const patchExisting = (prev: Record<string, ChatMessage[]>) => {
          const list = prev[peerId];
          if (!list || list.length === 0) return prev;
          let changed = false;
          const next = list.map((m) => {
            if (m.callAction?.callId === callId && Boolean(m.callAction.isLuna) !== isLuna) {
              changed = true;
              const updated: ChatMessage = {
                ...m,
                callAction: {...m.callAction, isLuna},
              };
              saveCachedMessage(updated, accountId);
              return updated;
            }
            return m;
          });
          return changed ? {...prev, [peerId]: next} : prev;
        };
        setMessagesByChat(patchExisting);
      }

      const syncCallMessages = async () => {
        try {
          const fetched = await telegramService.getMessages(peerId, 20);
          if (!fetched || fetched.length === 0) return;
          const normalized = fetched.map((m) =>
            callId && m.callAction?.callId === callId
              ? {...m, callAction: {...m.callAction, isLuna}}
              : m
          );
          saveCachedMessagesBatch(peerId, normalized, accountId);

          for (const m of normalized) {
            if (m.callAction) {
              rememberLiveMsgKey(peerId, m.id);
            }
          }

          setMessagesByChat((prev) => {
            const viewingSlice = Boolean(isViewingSliceByChatRef.current[peerId]);
            const sliceMaxId = newerCursorByChatRef.current[peerId] ?? 0;
            const current = prev[peerId] ?? [];
            const byId = new Map<number, ChatMessage>();
            for (const m of current) byId.set(m.id, m);
            let changed = false;
            for (const m of normalized) {
              const existing = byId.get(m.id);
              if (!existing) {
                if (viewingSlice && sliceMaxId > 0 && m.id > sliceMaxId + 2) {
                  continue;
                }
                byId.set(m.id, m);
                changed = true;
              } else {
                const merged = mergeRichMessage(existing, m);
                if (merged) {
                  byId.set(m.id, merged);
                  changed = true;
                }
              }
            }
            if (!changed) return prev;
            const nextList = Array.from(byId.values()).sort(
              (a, b) => a.date - b.date || a.id - b.id
            );
            return {...prev, [peerId]: nextList};
          });

          const newestCall = [...normalized]
            .filter((m) => Boolean(m.callAction))
            .sort((a, b) => b.date - a.date || b.id - a.id)[0];
          if (newestCall) {
            const patchDialogCall = (prev: ChatDialog[]) => {
              const idx = prev.findIndex((d) => d.id === peerId);
              if (idx === -1) return prev;
              const target = prev[idx];
              const isNewer =
                !target.lastMessageId ||
                newestCall.id >= target.lastMessageId ||
                newestCall.date >= target.lastMessageDate;
              if (!isNewer) return prev;
              const next = [...prev];
              next[idx] = {
                ...target,
                lastMessageId: newestCall.id,
                lastMessageText: getReplySnippet(newestCall),
                lastMessageDate: newestCall.date,
                lastMessageOut: newestCall.out,
                lastMessageRead: true,
                lastMessageDeleted: false,
              };
              const [moved] = next.splice(idx, 1);
              return [moved, ...next];
            };
            setDialogs(patchDialogCall);
            setArchivedDialogs(patchDialogCall);
          }
        } catch {
          // ignore transient sync error
        }
      };

      for (const delay of [450, 1600]) {
        const id = window.setTimeout(() => void syncCallMessages(), delay);
        timers.push(id);
      }
    });

    return () => {
      unsubscribe();
      for (const id of timers) window.clearTimeout(id);
    };
  }, [rememberLiveMsgKey]);

  useEffect(() => {
    scheduleBotSyncRef.current = (targetChatId: string, delays = [250, 800, 1800, 3500, 5500]) => {
      if (!targetChatId) return;
      if (botSyncRef.current?.chatId === targetChatId) {
        botSyncRef.current.trigger(delays);
        return;
      }
      botSyncRef.current?.cancel();
      botSyncRef.current = null;

      const timers = new Set<number>();
      let cancelled = false;
      let inFlight = false;
      let rerunRequested = false;

      const runSync = async (): Promise<void> => {
        if (cancelled || selectedChatIdRef.current !== targetChatId) return;
        if (inFlight) {
          rerunRequested = true;
          return;
        }
        inFlight = true;
        try {
          await telegramService.ensureConnected().catch(() => {});
          const targetDialog =
            dialogsRef.current.find((d) => d.id === targetChatId) ??
            archivedDialogsRef.current.find((d) => d.id === targetChatId) ??
            (ephemeralDialogRef.current?.id === targetChatId
              ? ephemeralDialogRef.current
              : undefined);
          const readMax = Math.max(
            targetDialog?.readOutboxMaxId ?? 0,
            telegramService.getReadOutboxMaxId(targetChatId)
          );
          const latest = await telegramService.getMessages(targetChatId, 25, readMax);
          if (cancelled || selectedChatIdRef.current !== targetChatId || latest.length === 0) {
            return;
          }

          const accountId = userIdRef.current ?? undefined;
          const currentList = messagesByChatRef.current[targetChatId] ?? [];
          const existingById = new Map<number, ChatMessage>();
          for (const m of currentList) existingById.set(m.id, m);

          const toUpsert: ChatMessage[] = [];
          for (const m of latest) {
            const existing = existingById.get(m.id);
            if (!existing) {
              const normalized =
                !isAppearanceServiceMessage(m) &&
                (m.isDeleted || hasDeletedMessageId(targetChatId, m.id, accountId))
                  ? {...m, isDeleted: true}
                  : m;
              toUpsert.push(normalized);
            } else {
              const merged = mergeRichMessage(existing, m);
              if (merged) toUpsert.push(merged);
            }
          }

          if (toUpsert.length === 0) return;

          for (const m of toUpsert) {
            rememberLiveMsgKey(m.chatId, m.id);
            saveCachedMessage(m, accountId);
          }
          const viewingSlice = Boolean(isViewingSliceByChatRef.current[targetChatId]);
          const sliceMaxId = newerCursorByChatRef.current[targetChatId] ?? 0;
          setMessagesByChat((prev) => {
            const cur = prev[targetChatId] ?? [];
            const byId = new Map<number, ChatMessage>();
            for (const m of cur) byId.set(m.id, m);
            let changed = false;
            for (const m of toUpsert) {
              const existing = byId.get(m.id);
              if (!existing) {
                if (viewingSlice && sliceMaxId > 0 && m.id > sliceMaxId + 2) {
                  continue;
                }
                byId.set(m.id, m);
                changed = true;
              } else {
                const merged = mergeRichMessage(existing, m);
                if (merged) {
                  byId.set(m.id, merged);
                  changed = true;
                }
              }
            }
            if (!changed) return prev;
            return {
              ...prev,
              [targetChatId]: Array.from(byId.values()).sort(
                (a, b) => a.date - b.date || a.id - b.id
              ),
            };
          });

          const newest = [...latest].reverse().find((m) => m.id > 0);
          if (newest) {
            const patchPreview = (list: ChatDialog[]) =>
              list.map((d) => {
                if (d.id !== targetChatId) return d;
                if (typeof d.lastMessageId === 'number' && newest.id < d.lastMessageId) {
                  return d;
                }
                return {
                  ...d,
                  lastMessageId: newest.id,
                  lastMessageText: getReplySnippet(newest),
                  lastMessageEntities: newest.text ? newest.customEmojiEntities : undefined,
                  lastMessageDate: newest.date,
                  lastMessageOut: newest.out,
                  lastMessageRead: newest.out ? Boolean(newest.isRead) : true,
                  lastMessageDeleted: false,
                };
              });
            setDialogs(patchPreview);
            setArchivedDialogs(patchPreview);
          }
        } catch {
          // ignore transient sync failure
        } finally {
          inFlight = false;
          if (rerunRequested && !cancelled && selectedChatIdRef.current === targetChatId) {
            rerunRequested = false;
            void runSync();
          }
        }
      };

      const scheduleTimers = (nextDelays: number[]) => {
        for (const ms of nextDelays) {
          if (ms <= 0) {
            void runSync();
            continue;
          }
          const id = window.setTimeout(() => {
            timers.delete(id);
            void runSync();
          }, ms);
          timers.add(id);
        }
      };

      const cancel = () => {
        cancelled = true;
        for (const t of timers) window.clearTimeout(t);
        timers.clear();
      };

      scheduleTimers(delays);
      botSyncRef.current = {
        chatId: targetChatId,
        cancel,
        trigger: (nextDelays: number[]) => {
          if (cancelled) return;
          scheduleTimers(nextDelays);
        },
      };
    };
  }, [rememberLiveMsgKey]);

  useEffect(() => {
    telegramService.setCallbacks({
      onNewMessage: (msg) => {
        if (isLunaCallSignalText(msg.text)) return;
        const msgKey = `${msg.chatId}:${msg.id}`;
        const alreadySeen = seenLiveMsgKeysRef.current.has(msgKey);
        if (!alreadySeen) {
          rememberLiveMsgKey(msg.chatId, msg.id);
        }

        const accountId = userIdRef.current ?? undefined;
        const normalizedMsg: ChatMessage =
          !isAppearanceServiceMessage(msg) &&
          (msg.isDeleted || hasDeletedMessageId(msg.chatId, msg.id, accountId))
            ? {...msg, isDeleted: true}
            : msg;

        const ensureDialogReflected = () => {
          const isOpen = selectedChatIdRef.current === msg.chatId;
          const patchExisting = (prev: ChatDialog[]) => {
            const idx = prev.findIndex((d) => d.id === msg.chatId);
            if (idx === -1) return prev;
            const target = prev[idx];
            const prevLastId = typeof target.lastMessageId === 'number' ? target.lastMessageId : 0;
            const isNewer =
              (prevLastId === 0 || msg.id > prevLastId) ||
              msg.date > target.lastMessageDate;
            if (!isNewer) return prev;
            const isSaved = Boolean(
              target.isSaved || (userIdRef.current && msg.chatId === userIdRef.current)
            );
            const msgOut = isSaved ? true : msg.out;
            const readMax = target.readOutboxMaxId ?? 0;
            const updated: ChatDialog = {
              ...target,
              lastMessageId: msg.id,
              lastMessageText: getReplySnippet(msg),
              lastMessageEntities: msg.text ? msg.customEmojiEntities : undefined,
              lastMessageDate: msg.date,
              lastMessageOut: msgOut,
              lastMessageRead: msgOut
                ? isSaved || Boolean(msg.isRead) || (readMax > 0 && msg.id <= readMax)
                : true,
              lastMessageDeleted: false,
              unreadCount:
                msgOut || msg.callAction || (isOpen && !ghostRef.current.hideRead)
                  ? msg.callAction
                    ? target.unreadCount
                    : 0
                  : target.unreadCount + 1,
            };
            const next = [...prev];
            next.splice(idx, 1);
            return [updated, ...next];
          };
          const existsInState =
            dialogsRef.current.some((d) => d.id === msg.chatId) ||
            archivedDialogsRef.current.some((d) => d.id === msg.chatId);
          setDialogs(patchExisting);
          setArchivedDialogs(patchExisting);
          if (!existsInState) {
            scheduleSilentDialogsRefresh();
          }
        };

        if (alreadySeen) {
          // Allow richer follow-up updates (e.g. UpdateNewMessage arriving after UpdateShortMessage)
          // to fill in replyMarkup, customEmojiEntities, media, or rawMessage.
          // If the key was remembered before React committed it (or wiped by a concurrent history load),
          // do NOT drop it — fall through and insert it below.
          const currentList = messagesByChatRef.current[normalizedMsg.chatId] ?? [];
          const existing = currentList.find((m) => m.id === normalizedMsg.id);
          if (existing) {
            const enriched = mergeRichMessage(existing, normalizedMsg);
            if (enriched) {
              saveCachedMessage(enriched, accountId);
              setMessagesByChat((prev) => {
                const cur = prev[normalizedMsg.chatId] ?? [];
                const idx = cur.findIndex((m) => m.id === normalizedMsg.id);
                if (idx === -1) return prev;
                const merged = mergeRichMessage(cur[idx], normalizedMsg);
                if (!merged) return prev;
                const nextList = [...cur];
                nextList[idx] = merged;
                return {...prev, [normalizedMsg.chatId]: nextList};
              });
            }
            ensureDialogReflected();
            return;
          }
        }

        // Immediately persist every live incoming/outgoing message locally BEFORE React commits state,
        // so even if the sender deletes it 1s later or while the chat is closed, Anti-Delete keeps it.
        saveCachedMessage(normalizedMsg, accountId);
        if (
          normalizedMsg.isDeleted ||
          normalizedMsg.isSelfDestructing ||
          (typeof normalizedMsg.ttlSeconds === 'number' && normalizedMsg.ttlSeconds > 0)
        ) {
          saveDeletedMessage(normalizedMsg, accountId);
          syncDeletedCount();
        }

        // CRITICAL: Never glue a live message from today onto the bottom of an old historical slice
        // (e.g. April 20). Persist it in Anti-Delete cache and update dialog preview, keeping the slice gap intact.
        const viewingHistoricalSlice = Boolean(
          isViewingSliceByChatRef.current[normalizedMsg.chatId]
        );
        if (viewingHistoricalSlice) {
          const sliceMaxId = newerCursorByChatRef.current[normalizedMsg.chatId] ?? 0;
          if (sliceMaxId > 0 && normalizedMsg.id > sliceMaxId + 2) {
            ensureDialogReflected();
            return;
          }
        }

        setMessagesByChat((prev) => {
          const current = prev[normalizedMsg.chatId] ?? [];
          const existingIdx = current.findIndex((m) => m.id === normalizedMsg.id);
          if (existingIdx !== -1) {
            const merged = mergeRichMessage(current[existingIdx], normalizedMsg);
            if (!merged) return prev;
            const nextList = [...current];
            nextList[existingIdx] = merged;
            return {...prev, [normalizedMsg.chatId]: nextList};
          }
          if (isViewingSliceByChatRef.current[normalizedMsg.chatId]) {
            const localMax = newerCursorByChatRef.current[normalizedMsg.chatId] ?? 0;
            if (localMax > 0 && normalizedMsg.id > localMax + 2) {
              return prev;
            }
          }
          return {
            ...prev,
            [normalizedMsg.chatId]: [...current, normalizedMsg].sort(
              (a, b) => a.date - b.date || a.id - b.id
            ),
          };
        });

        const isReplyToMyMessage = Boolean(
          msg.replyToMsgId &&
            (messagesByChatRef.current[msg.chatId] ?? []).some(
              (m) => m.id === msg.replyToMsgId && m.out
            )
        );
        const isUnreadMention =
          !msg.out &&
          !msg.callAction &&
          (Boolean(msg.mentioned) || isReplyToMyMessage);

        const patchDialog = (prev: ChatDialog[]) => {
          const idx = prev.findIndex((d) => d.id === msg.chatId);
          if (idx === -1) return prev;
          const target = prev[idx];
          const prevLastId = typeof target.lastMessageId === 'number' ? target.lastMessageId : 0;
          const isNewerOrEqual =
            (prevLastId === 0 || msg.id >= prevLastId) ||
            msg.date >= target.lastMessageDate;
          if (!isNewerOrEqual) {
            if (!isUnreadMention || (selectedChatIdRef.current === msg.chatId && !ghostRef.current.hideRead)) {
              return prev;
            }
            const next = [...prev];
            next[idx] = {
              ...target,
              unreadMentionsCount: (target.unreadMentionsCount ?? 0) + 1,
            };
            return next;
          }
          const isOpen = selectedChatIdRef.current === msg.chatId;
          const isSaved = Boolean(target.isSaved || (userIdRef.current && msg.chatId === userIdRef.current));
          const readMax = target.readOutboxMaxId ?? 0;
          const prevMentions = target.unreadMentionsCount ?? 0;
          const updated: ChatDialog = {
            ...target,
            lastMessageId: msg.id,
            lastMessageText: getReplySnippet(msg),
            lastMessageEntities: msg.text ? msg.customEmojiEntities : undefined,
            lastMessageDate: msg.date,
            lastMessageOut: msg.out,
            lastMessageRead: msg.out
              ? isSaved || Boolean(msg.isRead) || (readMax > 0 && msg.id <= readMax)
              : true,
            lastMessageDeleted: false,
            unreadCount:
              msg.out || msg.callAction || (isOpen && !ghostRef.current.hideRead)
                ? msg.callAction
                  ? target.unreadCount
                  : 0
                : target.unreadCount + 1,
            unreadMentionsCount:
              isOpen && !ghostRef.current.hideRead
                ? 0
                : isUnreadMention
                  ? prevMentions + 1
                  : prevMentions,
          };
          const next = [...prev];
          next.splice(idx, 1);
          return [updated, ...next];
        };

        const foundInLoaded =
          dialogsRef.current.some((d) => d.id === msg.chatId) ||
          archivedDialogsRef.current.some((d) => d.id === msg.chatId);
        setDialogs(patchDialog);
        setArchivedDialogs(patchDialog);
        if (!foundInLoaded) {
          scheduleSilentDialogsRefresh();
        }

        if (!msg.out && selectedChatIdRef.current === msg.chatId && !ghostRef.current.hideRead) {
          telegramService.markChatAsRead(msg.chatId, false, isUnreadMention);
        }

        const myId = userIdRef.current;
        const isIncoming = !msg.out && (!myId || (msg.senderId !== myId && msg.chatId !== myId));
        if (isIncoming) {
          clearTypingForChat(msg.chatId);
        }
        const isLookingAtThisChat =
          selectedChatIdRef.current === msg.chatId && !document.hidden;
        if (myId && isIncoming && !isLookingAtThisChat && !isGlobalMuted()) {
          const targetDialog =
            dialogsRef.current.find((d) => d.id === msg.chatId) ??
            archivedDialogsRef.current.find((d) => d.id === msg.chatId);
          if (!targetDialog?.isMuted) {
            const title = targetDialog?.title || msg.senderName || 'Луна';
            const body = formatNotificationBody(msg, targetDialog?.isGroup);
            void sendIncomingMessageNotification({
              chatId: msg.chatId,
              msgId: msg.id,
              title,
              body,
            });
          }
        }
      },

      onMessageEdited: (
        chatId,
        msgId,
        newText,
        date,
        replyMarkup,
        editDate,
        senderIsBot,
        customEmojiEntities,
        media,
        rawMessage
      ) => {
        const targetDialog =
          dialogsRef.current.find((d) => d.id === chatId) ??
          archivedDialogsRef.current.find((d) => d.id === chatId);
        setMessagesByChat((prev) => {
          const list = prev[chatId];
          if (!list) return prev;
          let changed = false;
          const updated = list.map((m) => {
            if (m.id !== msgId) return m;
            const textChanged = m.text !== newText;
            const markupChanged =
              JSON.stringify(m.replyMarkup ?? null) !== JSON.stringify(replyMarkup ?? null);
            const entitiesChanged =
              customEmojiEntities !== undefined &&
              JSON.stringify(m.customEmojiEntities ?? null) !==
                JSON.stringify(customEmojiEntities ?? null);
            const mediaChanged = Boolean(media && !m.media);
            const rawChanged = Boolean(rawMessage && rawMessage !== m.rawMessage);
            const isBotEdited = Boolean(
              senderIsBot || m.senderIsBot || (!m.out && targetDialog?.isBot)
            );
            const nextEditDate =
              typeof editDate === 'number' && editDate > 0
                ? editDate
                : m.editDate;
            const editDateChanged = nextEditDate !== m.editDate;
            const botFlagChanged = isBotEdited && !m.senderIsBot;
            const shouldDropBotHistory = Boolean(
              isBotEdited && m.editHistory && m.editHistory.length > 0
            );
            if (
              !textChanged &&
              !markupChanged &&
              !entitiesChanged &&
              !mediaChanged &&
              !rawChanged &&
              !editDateChanged &&
              !botFlagChanged &&
              !shouldDropBotHistory
            ) {
              return m;
            }
            changed = true;
            const history = isBotEdited
              ? undefined
              : textChanged
                ? appendEditHistory(
                    chatId,
                    msgId,
                    m.text,
                    userIdRef.current ?? undefined
                  )
                : m.editHistory;
            return {
              ...m,
              text: newText,
              date: m.date || date,
              editDate: nextEditDate,
              senderIsBot: isBotEdited || m.senderIsBot,
              editHistory: history,
              replyMarkup,
              customEmojiEntities:
                customEmojiEntities !== undefined
                  ? customEmojiEntities.length > 0
                    ? customEmojiEntities
                    : undefined
                  : m.customEmojiEntities,
              media: media ?? m.media,
              hasDownloadableMedia: Boolean(
                media || m.media || m.hasDownloadableMedia
              ),
              rawMessage: rawMessage ?? m.rawMessage,
            };
          });
          return changed ? {...prev, [chatId]: updated} : prev;
        });
        updateCachedMessageText(chatId, msgId, newText, userIdRef.current ?? undefined);

        const patchEdited = (prev: ChatDialog[]) =>
          prev.map((d) =>
            d.id === chatId && (!d.lastMessageId || d.lastMessageId === msgId)
              ? {...d, lastMessageText: newText || d.lastMessageText}
              : d
          );
        setDialogs(patchEdited);
        setArchivedDialogs(patchEdited);
      },

      onMessageReactionsUpdated: (chatId, msgId, reactions) => {
        setMessagesByChat((prev) => {
          const list = prev[chatId];
          if (!list) return prev;
          let changed = false;
          const updated = list.map((m) => {
            if (m.id !== msgId) return m;
            changed = true;
            return {
              ...m,
              parsedReactions: reactions.length > 0 ? reactions : undefined,
            };
          });
          return changed ? {...prev, [chatId]: updated} : prev;
        });
      },

      onReadHistoryOutbox: (chatId, maxId) => {
        if (!chatId || maxId <= 0) return;

        setMessagesByChat((prev) => {
          const list = prev[chatId];
          if (!list) return prev;
          let changed = false;
          const updated = list.map((m) => {
            if (m.out && !m.isRead && m.id > 0 && m.id <= maxId) {
              changed = true;
              return {...m, isRead: true};
            }
            return m;
          });
          return changed ? {...prev, [chatId]: updated} : prev;
        });

        const patchReadOutbox = (prev: ChatDialog[]) => {
          let changed = false;
          const next = prev.map((d) => {
            if (d.id !== chatId) return d;
            const nextMax = Math.max(d.readOutboxMaxId ?? 0, maxId);
            const shouldMarkLastRead =
              d.lastMessageOut &&
              (d.isSaved ||
                (typeof d.lastMessageId === 'number'
                  ? d.lastMessageId <= nextMax
                  : true));
            const nextLastRead = shouldMarkLastRead ? true : d.lastMessageRead;
            if (
              nextMax === (d.readOutboxMaxId ?? 0) &&
              nextLastRead === d.lastMessageRead
            ) {
              return d;
            }
            changed = true;
            return {
              ...d,
              readOutboxMaxId: nextMax,
              lastMessageRead: nextLastRead,
            };
          });
          return changed ? next : prev;
        };

        setDialogs(patchReadOutbox);
        setArchivedDialogs(patchReadOutbox);
        setEphemeralDialog((prev) => {
          if (!prev || prev.id !== chatId) return prev;
          const nextMax = Math.max(prev.readOutboxMaxId ?? 0, maxId);
          const nextLastRead =
            prev.lastMessageOut &&
            (prev.isSaved ||
              (typeof prev.lastMessageId === 'number'
                ? prev.lastMessageId <= nextMax
                : true))
              ? true
              : prev.lastMessageRead;
          if (
            nextMax === (prev.readOutboxMaxId ?? 0) &&
            nextLastRead === prev.lastMessageRead
          ) {
            return prev;
          }
          return {...prev, readOutboxMaxId: nextMax, lastMessageRead: nextLastRead};
        });
      },

      onReadHistoryInbox: (chatId, _maxId, stillUnreadCount) => {
        if (!chatId) return;
        const nextUnread = Math.max(0, Number.isFinite(stillUnreadCount) ? stillUnreadCount : 0);
        const patchUnread = (prev: ChatDialog[]) => {
          let changed = false;
          const next = prev.map((d) => {
            if (d.id !== chatId) return d;
            const nextMentions = nextUnread === 0 ? 0 : d.unreadMentionsCount ?? 0;
            if (
              d.unreadCount === nextUnread &&
              (d.unreadMentionsCount ?? 0) === nextMentions
            ) {
              return d;
            }
            changed = true;
            return {
              ...d,
              unreadCount: nextUnread,
              unreadMentionsCount: nextMentions,
            };
          });
          return changed ? next : prev;
        };
        setDialogs(patchUnread);
        setArchivedDialogs(patchUnread);
      },

      onPinnedMessagesUpdated: (chatId) => {
        if (!chatId) return;
        setPinnedRefreshByChat((prev) => ({
          ...prev,
          [chatId]: (prev[chatId] ?? 0) + 1,
        }));
      },

      onDialogPinnedUpdated: (chatId, pinned) => {
        const myUserId = userIdRef.current ?? '';
        const patch = (list: ChatDialog[]) =>
          sortDialogsWithPins(
            list.map((d) =>
              d.id === chatId ? {...d, isPinned: isChatPinned(chatId, pinned, myUserId)} : d
            ),
            myUserId
          );
        setDialogs(patch);
        setArchivedDialogs(patch);
      },

      onMessageDeleted: (chatId, msgIds) => {
        const cleanIds = msgIds
          .map((id) => Number(id))
          .filter((id) => Number.isFinite(id) && id > 0);
        if (cleanIds.length === 0) return;

        const idSet = new Set(cleanIds);
        const accountId = userIdRef.current ?? undefined;
        const deletedAt = Math.floor(Date.now() / 1000);
        const snapshot = messagesByChatRef.current;
        const cachedAll = getAllCachedMessages(accountId);

        const selfBotKeys = selfDeletedBotMsgIdsRef.current;
        const selfBotIds = new Set<number>();
        if (selfBotKeys.size > 0) {
          for (const key of selfBotKeys) {
            const sepIdx = key.lastIndexOf(':');
            if (sepIdx <= 0) continue;
            const keyCid = key.slice(0, sepIdx);
            const keyMid = Number(key.slice(sepIdx + 1));
            if (Number.isFinite(keyMid) && idSet.has(keyMid) && (!chatId || keyCid === chatId)) {
              selfBotIds.add(keyMid);
            }
          }
        }
        const appearanceKeys = new Set<string>();
        const appearanceIds = new Set<number>();
        const preCandidateChats = chatId
          ? [chatId]
          : Array.from(
              new Set([...Object.keys(snapshot), ...Object.keys(cachedAll)])
            ).filter((cid) => !cid.startsWith('-100'));

        for (const cid of preCandidateChats) {
          const lists = [snapshot[cid], cachedAll[cid]];
          for (const lst of lists) {
            if (!lst) continue;
            for (const m of lst) {
              if (idSet.has(m.id) && isAppearanceServiceMessage(m)) {
                appearanceKeys.add(`${cid}:${m.id}`);
                appearanceIds.add(m.id);
              }
            }
          }
        }
        const preAllDialogs = [...dialogsRef.current, ...archivedDialogsRef.current];
        for (const d of preAllDialogs) {
          if (chatId ? d.id !== chatId : d.id.startsWith('-100')) continue;
          if (
            typeof d.lastMessageId === 'number' &&
            idSet.has(d.lastMessageId) &&
            isAppearanceServiceMessage({text: d.lastMessageText})
          ) {
            appearanceKeys.add(`${d.id}:${d.lastMessageId}`);
            appearanceIds.add(d.lastMessageId);
          }
        }

        const nonSilentIds = cleanIds.filter(
          (id) => !selfBotIds.has(id) && !appearanceIds.has(id)
        );

        // In MTProto:
        // - UpdateDeleteMessages (chatId === null) has NO peer/channelId; IDs are unique across DMs & basic groups only.
        // - UpdateDeleteChannelMessages (chatId !== null) targets a specific channel/supergroup (-100...).
        if (chatId === null) {
          if (nonSilentIds.length > 0) {
            recordGlobalDeletedIds(nonSilentIds, accountId);
          }
        } else {
          for (const id of cleanIds) {
            if (selfBotKeys.has(`${chatId}:${id}`)) continue;
            if (appearanceKeys.has(`${chatId}:${id}`)) continue;
            markMessageIdDeleted(chatId, id, accountId);
          }
        }

        // Remove deleted theme/wallpaper service messages silently from cache & React state
        if (appearanceKeys.size > 0) {
          const idsByChat = new Map<string, number[]>();
          for (const key of appearanceKeys) {
            const sepIdx = key.lastIndexOf(':');
            if (sepIdx <= 0) continue;
            const cid = key.slice(0, sepIdx);
            const mid = Number(key.slice(sepIdx + 1));
            if (!Number.isFinite(mid)) continue;
            const arr = idsByChat.get(cid);
            if (arr) arr.push(mid);
            else idsByChat.set(cid, [mid]);
          }
          for (const [cid, mids] of idsByChat.entries()) {
            removeCachedMessagesForChat(cid, mids, accountId);
          }
          setMessagesByChat((prev) => {
            let changed = false;
            const next = {...prev};
            for (const [cid, mids] of idsByChat.entries()) {
              const list = next[cid];
              if (!list) continue;
              const dropSet = new Set(mids);
              const filtered = list.filter((m) => !dropSet.has(m.id));
              if (filtered.length !== list.length) {
                next[cid] = filtered;
                changed = true;
              }
            }
            return changed ? next : prev;
          });
        }

        const candidateChatIds = preCandidateChats;

        const matchedByKey = new Map<string, ChatMessage>();
        const affectedChats = new Map<string, Set<number>>();

        const recordMatch = (cid: string, msg: ChatMessage) => {
          const key = `${cid}:${msg.id}`;
          // Skip messages the user themselves deleted in a bot chat or theme/wallpaper service messages
          if (selfBotKeys.has(key) || appearanceKeys.has(key) || isAppearanceServiceMessage(msg)) return;
          if (!affectedChats.has(cid)) affectedChats.set(cid, new Set());
          affectedChats.get(cid)!.add(msg.id);

          const cachedMediaUrl =
            msg.cachedMediaUrl ||
            getCachedMessageMediaDataUrl(cid, msg.id) ||
            (msg.localPreviewUrl?.startsWith('data:') ? msg.localPreviewUrl : undefined);
          const existing = matchedByKey.get(key);
          if (!existing) {
            matchedByKey.set(key, {
              ...msg,
              chatId: cid,
              cachedMediaUrl,
              isDeleted: true,
              deletedAt: msg.deletedAt ?? deletedAt,
            });
          } else {
            matchedByKey.set(key, {
              ...existing,
              ...msg,
              chatId: cid,
              text: existing.text || msg.text,
              cachedMediaUrl: existing.cachedMediaUrl || cachedMediaUrl,
              isDeleted: true,
              deletedAt: existing.deletedAt ?? msg.deletedAt ?? deletedAt,
            });
          }
        };

        // 1. Search all loaded chats in React state (never only the currently open chat!)
        for (const cid of candidateChatIds) {
          const list = snapshot[cid];
          if (!list) continue;
          for (const m of list) {
            if (idSet.has(m.id)) {
              recordMatch(cid, m);
            }
          }
        }

        // 2. Search all chats in persistent local cache (catches closed/unopened chats & post-reload deletes)
        for (const cid of candidateChatIds) {
          const cachedList = cachedAll[cid];
          if (!cachedList) continue;
          for (const m of cachedList) {
            if (idSet.has(m.id)) {
              recordMatch(cid, m);
            }
          }
        }

        // 3. Fallback: check loaded dialog previews so even an unopened chat's last message is preserved
        const allLoadedDialogs = [...dialogsRef.current, ...archivedDialogsRef.current];
        for (const d of allLoadedDialogs) {
          if (chatId ? d.id !== chatId : d.id.startsWith('-100')) continue;
          if (typeof d.lastMessageId === 'number' && idSet.has(d.lastMessageId)) {
            const key = `${d.id}:${d.lastMessageId}`;
            if (
              !matchedByKey.has(key) &&
              !appearanceKeys.has(key) &&
              d.lastMessageText &&
              !isLunaCallSignalText(d.lastMessageText) &&
              !isAppearanceServiceMessage({text: d.lastMessageText})
            ) {
              recordMatch(d.id, {
                id: d.lastMessageId,
                chatId: d.id,
                text: d.lastMessageText,
                date: d.lastMessageDate || deletedAt,
                out: Boolean(d.lastMessageOut),
                isDeleted: true,
                deletedAt,
              });
            }
          }
        }

        if (matchedByKey.size > 0) {
          for (const marked of matchedByKey.values()) {
            saveDeletedMessage(marked, accountId);
            markMessageIdDeleted(marked.chatId, marked.id, accountId);
          }

          // Never filter out regular deleted messages — flip isDeleted = true in place!
          setMessagesByChat((prev) => {
            let anyChatChanged = false;
            const next = {...prev};
            const targetStateChats = chatId
              ? [chatId]
              : Object.keys(prev).filter((cid) => !cid.startsWith('-100'));

            for (const cid of targetStateChats) {
              const list = next[cid];
              if (!list) continue;
              let chatChanged = false;
              const updatedList = list
                .filter((m) => !(idSet.has(m.id) && isAppearanceServiceMessage(m)))
                .map((m) => {
                  if (!idSet.has(m.id)) return m;
                  if (selfBotKeys.has(`${cid}:${m.id}`)) return m;
                  if (appearanceKeys.has(`${cid}:${m.id}`)) return m;
                  if (m.isDeleted && m.deletedAt) return m;
                  chatChanged = true;
                  const cachedMediaUrl =
                    m.cachedMediaUrl ||
                    getCachedMessageMediaDataUrl(cid, m.id) ||
                    (m.localPreviewUrl?.startsWith('data:') ? m.localPreviewUrl : undefined);
                  return {
                    ...m,
                    cachedMediaUrl,
                    isDeleted: true,
                    deletedAt: m.deletedAt ?? deletedAt,
                  };
                });
              if (updatedList.length !== list.length || chatChanged) {
                next[cid] = updatedList;
                anyChatChanged = true;
              }
            }
            return anyChatChanged ? next : prev;
          });

          syncDeletedCount();
        }

        // Update chat list preview even when UpdateDeleteMessages has chatId === null
        const patchDeleted = (prevDialogs: ChatDialog[]) =>
          prevDialogs.map((d) => {
            if (chatId ? d.id !== chatId : d.id.startsWith('-100')) return d;
            if (
              typeof d.lastMessageId === 'number' &&
              selfBotKeys.has(`${d.id}:${d.lastMessageId}`)
            ) {
              return d;
            }
            if (
              typeof d.lastMessageId === 'number' &&
              appearanceKeys.has(`${d.id}:${d.lastMessageId}`)
            ) {
              const chatMsgs = (snapshot[d.id] ?? cachedAll[d.id] ?? []).filter(
                (m) => !idSet.has(m.id) && !appearanceKeys.has(`${d.id}:${m.id}`)
              );
              const nextLast = chatMsgs[chatMsgs.length - 1];
              return {
                ...d,
                lastMessageId: nextLast?.id,
                lastMessageText: nextLast?.text || '',
                lastMessageDate: nextLast?.date ?? d.lastMessageDate,
                lastMessageOut: Boolean(nextLast?.out),
                lastMessageDeleted: false,
              };
            }
            const directMatch =
              typeof d.lastMessageId === 'number' && idSet.has(d.lastMessageId);
            const matchedIds = affectedChats.get(d.id);
            let isLatestInSnapshot = false;
            if (matchedIds && matchedIds.size > 0) {
              const chatMsgs = snapshot[d.id] ?? cachedAll[d.id] ?? [];
              const maxId = chatMsgs.reduce((mx, item) => (item.id > mx ? item.id : mx), 0);
              if (matchedIds.has(maxId)) isLatestInSnapshot = true;
            }
            if (directMatch || isLatestInSnapshot) {
              return {...d, lastMessageDeleted: true};
            }
            return d;
          });
        setDialogs(patchDeleted);
        setArchivedDialogs(patchDeleted);

        // Bots commonly delete the user's reply-keyboard message and immediately post replacement message(s).
        const openChatId = selectedChatIdRef.current;
        if (openChatId && (chatId === null || chatId === openChatId)) {
          const openDialog =
            dialogsRef.current.find((d) => d.id === openChatId) ??
            archivedDialogsRef.current.find((d) => d.id === openChatId) ??
            (ephemeralDialogRef.current?.id === openChatId
              ? ephemeralDialogRef.current
              : undefined);
          const chatHasBotActivity = (messagesByChatRef.current[openChatId] ?? []).some(
            (m) => Boolean(m.senderIsBot || m.replyMarkup)
          );
          if (
            openDialog?.isBot ||
            telegramService.isBotChat(openChatId) ||
            (affectedChats.has(openChatId) && chatHasBotActivity)
          ) {
            scheduleBotSyncRef.current(openChatId, [120, 450, 1100, 2400, 4500]);
          }
        }
      },

      onUpdatesGap: (gapChatId) => {
        // Always refresh the chat list so missed messages in closed chats appear immediately.
        scheduleSilentDialogsRefresh();
        const openChatId = selectedChatIdRef.current;
        if (openChatId && (gapChatId === null || gapChatId === openChatId)) {
          scheduleBotSyncRef.current(openChatId, [0, 600, 1800]);
        }
      },

      onConnectionRestored: () => {
        scheduleSilentDialogsRefresh();
        const openChatId = selectedChatIdRef.current;
        if (openChatId) {
          scheduleBotSyncRef.current(openChatId, [150, 900]);
        }
      },

      onDraftUpdated: (chatId, draft) => {
        applyRemoteDraftUpdate(chatId, draft, userIdRef.current ?? undefined);
      },

      onPollUpdated: (pollId, results) => {
        if (!pollId) return;
        const statMap = new Map(results.options.map((o) => [o.optionHex, o]));
        setMessagesByChat((prev) => {
          let anyChatChanged = false;
          const nextState: Record<string, ChatMessage[]> = {...prev};
          for (const chatId of Object.keys(prev)) {
            const list = prev[chatId];
            if (!list || list.length === 0) continue;
            let chatChanged = false;
            const nextList = list.map((m) => {
              if (m.richMedia?.kind !== 'poll' || m.richMedia.pollId !== pollId) {
                return m;
              }
              chatChanged = true;
              const nextOptions = m.richMedia.options.map((opt) => {
                const stat = statMap.get(opt.optionHex);
                if (!stat) return opt;
                return {
                  ...opt,
                  voters: stat.voters,
                  chosen: results.min ? Boolean(opt.chosen || stat.chosen) : Boolean(stat.chosen),
                  correct: results.min ? Boolean(opt.correct || stat.correct) : Boolean(stat.correct),
                };
              });
              return {
                ...m,
                richMedia: {
                  ...m.richMedia,
                  options: nextOptions,
                  totalVoters: results.totalVoters,
                  solution: results.solution ?? m.richMedia.solution,
                },
              };
            });
            if (chatChanged) {
              anyChatChanged = true;
              nextState[chatId] = nextList;
            }
          }
          return anyChatChanged ? nextState : prev;
        });
      },

      onPhoneCallUpdate: (update, accountUserId) => {
        void callManager.handleUpdatePhoneCall(update, accountUserId);
      },

      onPhoneCallSignalingData: (update, accountUserId) => {
        callManager.handleUpdatePhoneCallSignalingData(update, accountUserId);
      },

      onGroupCallUpdate: (update, accountUserId) => {
        groupCallEvents.emitGroupCall(update, accountUserId);
      },

      onGroupCallParticipantsUpdate: (update, accountUserId) => {
        groupCallEvents.emitGroupCallParticipants(update, accountUserId);
      },

      onGroupCallMessageUpdate: (update, accountUserId) => {
        groupCallEvents.emitGroupCallMessage(update, accountUserId);
      },

      onGroupCallEncryptedMessageUpdate: (update, accountUserId) => {
        groupCallEvents.emitGroupCallEncryptedMessage(update, accountUserId);
      },

      onPeerBlockedUpdated: ({peerId, blocked}) => {
        handleBlockStatusChanged(peerId, blocked);
      },

      onDialogFiltersChanged: () => {
        void telegramService
          .getDialogFilters()
          .then((fresh) => {
            setFolders(fresh);
            setActiveFolderId((prev) =>
              prev === 'all' || fresh.some((f) => f.id === prev) ? prev : 'all'
            );
            saveCachedDialogs(
              dialogsRef.current,
              archivedDialogsRef.current,
              fresh,
              userIdRef.current ?? undefined
            );
          })
          .catch(() => {});
      },

      onFolderPeersUpdated: (updates) => {
        applyFolderPeerUpdates(updates);
        const hasUnknown = updates.some((u) => !knownDialogIdsRef.current.has(u.chatId));
        if (hasUnknown) {
          scheduleSilentDialogsRefresh();
        }
      },

      onNotifySettingsUpdated: ({chatId, isMuted, muteUntil}) => {
        const patch = (prev: ChatDialog[]) =>
          prev.map((d) => (d.id === chatId ? {...d, isMuted, muteUntil} : d));
        setDialogs(patch);
        setArchivedDialogs(patch);
        setEphemeralDialog((prev) =>
          prev && prev.id === chatId ? {...prev, isMuted, muteUntil} : prev
        );
      },

      onUserStatusUpdated: ({userId, isOnline, statusText, wasOnline}) => {
        applyUserStatusUpdate(userId, {isOnline, statusText, wasOnline});
      },

      onUserTyping: ({chatId, actionText}) => {
        const key = normalizeChatId(chatId);
        if (!key) return;
        const prevTimer = typingTimersRef.current.get(key);
        if (prevTimer !== undefined) {
          window.clearTimeout(prevTimer);
          typingTimersRef.current.delete(key);
        }
        if (!actionText) {
          setTypingByChat((prev) => {
            if (!(key in prev)) return prev;
            const next = {...prev};
            delete next[key];
            return next;
          });
          return;
        }
        setTypingByChat((prev) =>
          prev[key] === actionText ? prev : {...prev, [key]: actionText}
        );
        const timerId = window.setTimeout(() => {
          typingTimersRef.current.delete(key);
          setTypingByChat((prev) => {
            if (!(key in prev)) return prev;
            const next = {...prev};
            delete next[key];
            return next;
          });
        }, 6000);
        typingTimersRef.current.set(key, timerId);
      },
    });
  }, [
    applyFolderPeerUpdates,
    applyUserStatusUpdate,
    clearTypingForChat,
    scheduleSilentDialogsRefresh,
    normalizeChatId,
    rememberLiveMsgKey,
    syncDeletedCount,
  ]);

  useEffect(() => {
    telegramService.setGhostSettings(ghost);
  }, [ghost]);

  // Debounced global Telegram search (500ms) for queries of 3+ chars
  useEffect(() => {
    const query = search.trim();
    if (!user || archiveView || query.length < 3) {
      globalSearchReqRef.current += 1;
      setGlobalResults([]);
      setGlobalLoading(false);
      setGlobalError(null);
      return;
    }

    const reqId = ++globalSearchReqRef.current;
    setGlobalLoading(true);
    setGlobalError(null);

    const timer = window.setTimeout(async () => {
      try {
        const res = await telegramService.globalSearch(query);
        if (globalSearchReqRef.current === reqId) {
          setGlobalResults(res);
        }
      } catch (err: unknown) {
        if (globalSearchReqRef.current === reqId) {
          setGlobalResults([]);
          setGlobalError(
            err instanceof Error ? err.message : 'Ошибка глобального поиска'
          );
        }
      } finally {
        if (globalSearchReqRef.current === reqId) {
          setGlobalLoading(false);
        }
      }
    }, 500);

    return () => {
      window.clearTimeout(timer);
    };
  }, [search, user, archiveView]);

  // Android hardware Back button navigation stack (registered ONCE so it stays at
  // the bottom of the LIFO stack and never jumps above open modals).
  const appBackStateRef = useRef({
    profileAccountPickerOpen,
    avatarPreview,
    logoutConfirmOpen,
    loggingOut,
    betaOpen,
    profileTarget,
    selectedChatId,
    starsOpen,
    contactsOpen,
    sidebarTab,
    archiveView,
    handleCloseChat,
  });
  appBackStateRef.current = {
    profileAccountPickerOpen,
    avatarPreview,
    logoutConfirmOpen,
    loggingOut,
    betaOpen,
    profileTarget,
    selectedChatId,
    starsOpen,
    contactsOpen,
    sidebarTab,
    archiveView,
    handleCloseChat,
  };

  useEffect(() => {
    return pushBackHandler(() => {
      const s = appBackStateRef.current;
      if (s.profileAccountPickerOpen) {
        setProfileAccountPickerOpen(false);
        return true;
      }
      if (s.avatarPreview) {
        setAvatarPreview(null);
        return true;
      }
      if (s.logoutConfirmOpen) {
        if (!s.loggingOut) setLogoutConfirmOpen(false);
        return true;
      }
      if (s.betaOpen) {
        setBetaOpen(false);
        return true;
      }
      if (s.profileTarget) {
        setProfileTarget(null);
        return true;
      }
      if (s.selectedChatId) {
        s.handleCloseChat();
        return true;
      }
      if (s.starsOpen) {
        setStarsOpen(false);
        return true;
      }
      if (s.contactsOpen) {
        setContactsOpen(false);
        return true;
      }
      if (s.sidebarTab !== 'chats') {
        setSidebarTab('chats');
        return true;
      }
      if (s.archiveView) {
        setArchiveView(false);
        return true;
      }
      return false;
    });
  }, []);

  useEffect(() => {
    if (!profileAccountPickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileAccountPickerOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [profileAccountPickerOpen]);

  useEffect(() => {
    if (!logoutConfirmOpen || loggingOut) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLogoutConfirmOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [logoutConfirmOpen, loggingOut]);

  const handleGhostChange = useCallback((next: GhostSettings) => {
    const prev = ghostRef.current;
    const prevActive = hasAnyGhostEnabled(prev);
    const nextActive = hasAnyGhostEnabled(next);

    setGhost(next);
    saveGhostSettings(next);
    telegramService.setGhostSettings(next);

    if (nextActive && (!prevActive || (next.hideOnline && !prev.hideOnline))) {
      telegramService.handleGhostMode(selectedChatIdRef.current, true);
    } else if (!nextActive && prevActive) {
      telegramService.setOfflineStatus(false).catch(() => {});
    }

    if (!next.hideRead && prev.hideRead && selectedChatIdRef.current) {
      const chatId = selectedChatIdRef.current;
      telegramService.handleGhostMode(chatId, false).then((ok) => {
        if (ok) {
          const markRead = (list: ChatDialog[]) =>
            list.map((d) =>
              d.id === chatId ? {...d, unreadCount: 0, unreadMentionsCount: 0} : d
            );
          setDialogs(markRead);
          setArchivedDialogs(markRead);
        }
      });
    }
  }, []);

  const resetWorkspaceUi = useCallback(() => {
    if (dialogsBgRefreshTimerRef.current !== null) {
      window.clearTimeout(dialogsBgRefreshTimerRef.current);
      dialogsBgRefreshTimerRef.current = null;
    }
    dialogsLoadReqRef.current += 1;
    seenLiveMsgKeysRef.current.clear();
    knownDialogIdsRef.current.clear();
    setDialogs([]);
    setArchivedDialogs([]);
    setStoryPeers([]);
    setBirthdayContacts([]);
    setBirthdaysDismissed(false);
    setBirthdayGiftModal(null);
    setStoriesExpanded(false);
    setActiveStoryState(null);
    setOverrideStory(null);
    clearStoryMediaCache();
    setArchiveView(false);
    setArchiveBusyId(null);
    setContactsOpen(false);
    setStarsOpen(false);
    setStarsInitialBalance(undefined);
    setFolders([]);
    setActiveFolderId('all');
    setSearch('');
    setGlobalResults([]);
    setGlobalLoading(false);
    setGlobalError(null);
    setEphemeralDialog(null);
    setJoiningChannel(false);
    if (closeChatTimerRef.current !== null) {
      window.clearTimeout(closeChatTimerRef.current);
      closeChatTimerRef.current = null;
    }
    setClosingChat(false);
    setSelectedChatId(null);
    setProfileTarget(null);
    setMessagesByChat({});
    setHistoryLoadedByChat({});
    for (const timerId of typingTimersRef.current.values()) {
      window.clearTimeout(timerId);
    }
    typingTimersRef.current.clear();
    setTypingByChat({});
    const emptyBlocked = new Set<string>();
    blockedUserIdsRef.current = emptyBlocked;
    setBlockedUserIds(emptyBlocked);
    setBlockedTotalCount(0);
  }, []);

  const connectAccount = useCallback(
    async (acc: SavedAccount) => {
      const nextGen = ++accountSwitchGenRef.current;
      const targetSlotId = acc.slotId || acc.id;

      audioPlayer.stop();
      const preserveCall = callManager.isCallActive();
      if (preserveCall) {
        telegramService.pinCurrentClientForCall(callManager.getCallOwnerUserId());
      }
      clearStickerPickerCache();
      clearStickerPackPreviewCache();
      clearGifCache();
      clearPinnedThumbMemoryCache();
      clearInMemoryMediaDataCache();
      await telegramService.disconnectForSwitch({preservePinnedCall: preserveCall});
      resetWorkspaceUi();

      const cachedProfile: UserProfile = {
        id: acc.id,
        firstName: acc.firstName || 'Пользователь',
        lastName: acc.lastName || undefined,
        username: acc.username || undefined,
        phone: acc.phone || acc.phoneNumber || undefined,
      };
      const cachedSnapshot = loadCachedDialogs(acc.id);
      callManager.setMyUserId(acc.id);
      setActiveSlotId(targetSlotId);
      setActiveSlotIdState(targetSlotId);
      setUser(cachedProfile);
      setDeletedCount(countDeletedMessages(acc.id));
      if (cachedSnapshot) {
        setDialogs(cachedSnapshot.main.filter((d) => !d.isLeft));
        setArchivedDialogs(cachedSnapshot.archived.filter((d) => !d.isLeft));
        if (cachedSnapshot.folders.length > 0) setFolders(cachedSnapshot.folders);
      }
      const savedUi = loadUiState(acc.id);
      if (savedUi.activeFolderId !== 'all') {
        setActiveFolderId(savedUi.activeFolderId);
      }

      const isolatedSession = loadAccountSession(targetSlotId) || acc.session;
      if (!isolatedSession) {
        throw new Error('SESSION_REVOKED');
      }

      await telegramService.connectSavedSession(
        acc.apiId,
        acc.apiHash,
        isolatedSession,
        targetSlotId,
        {cachedProfile}
      );
      if (accountSwitchGenRef.current !== nextGen) return;

      const latestSession = telegramService.getSessionString() || isolatedSession;
      void telegramService
        .fetchMe()
        .then((freshProfile) => {
          if (accountSwitchGenRef.current !== nextGen) return;
          const updated = upsertAccount({
            id: freshProfile.id,
            slotId: targetSlotId,
            userId: freshProfile.id,
            apiId: acc.apiId,
            apiHash: acc.apiHash,
            session: latestSession,
            firstName: freshProfile.firstName,
            lastName: freshProfile.lastName,
            username: freshProfile.username,
            phoneNumber: freshProfile.phone ?? acc.phoneNumber,
            phone: freshProfile.phone ?? acc.phone ?? acc.phoneNumber,
            avatar: acc.avatar,
          });
          const savedEntry = updated.find(
            (a) => a.slotId === targetSlotId || a.id === freshProfile.id
          );
          const effectiveSlotId = savedEntry?.slotId || targetSlotId;
          setAccounts(updated);
          setActiveSlotId(effectiveSlotId);
          setActiveSlotIdState(effectiveSlotId);
          callManager.setMyUserId(freshProfile.id);
          setUser(freshProfile);
          telegramService.getAvatarDataUrl(freshProfile.id).then((avatar) => {
            if (!avatar || accountSwitchGenRef.current !== nextGen) return;
            setAccounts(patchAccountAvatar(effectiveSlotId, avatar));
          });
        })
        .catch(() => {
          // Non-fatal during switch; dialogs request will surface revoked session if needed
        });

      await loadDialogsList(50, {
        silent: Boolean(cachedSnapshot),
        fastFirstBatch: true,
      });
    },
    [loadDialogsList, resetWorkspaceUi]
  );

  const autoConnectAttemptedRef = useRef(false);
  const retryTimerRef = useRef<number | null>(null);
  const retryCountRef = useRef(0);
  const [hasSavedRetry, setHasSavedRetry] = useState(false);

  const restoreSavedSession = useCallback(async () => {
    const active = getActiveAccount();
    const activeSlot = active?.slotId;
    const isolatedSession = activeSlot ? loadAccountSession(activeSlot) : '';
    const saved = active
      ? {...active, session: isolatedSession || active.session}
      : loadCredentials();
    if (!saved) {
      setHasSavedRetry(false);
      setUser(null);
      setAuthStep('credentials');
      return;
    }

    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    const reqGen = ++accountSwitchGenRef.current;
    const cachedProfile: UserProfile | undefined = active
      ? {
          id: active.id,
          firstName: active.firstName || 'Пользователь',
          lastName: active.lastName || undefined,
          username: active.username || undefined,
          phone: active.phone || active.phoneNumber || undefined,
        }
      : undefined;
    const cachedSnapshot = active ? loadCachedDialogs(active.id) : null;

    if (cachedProfile) {
      callManager.setMyUserId(cachedProfile.id);
      setDeletedCount(countDeletedMessages(cachedProfile.id));
    } else {
      setAuthLoading(true);
      setAuthStep('connecting');
    }
    setAuthError(null);

    const handleRevokedSession = async () => {
      retryCountRef.current = 0;
      setHasSavedRetry(false);
      setUser(null);
      if (active) {
        const {accounts: remaining, nextActive} = removeAccount(
          active.slotId || active.id
        );
        setAccounts(remaining);
        if (nextActive) {
          try {
            await connectAccount(nextActive);
            showToast('Сессия первого аккаунта завершена — выполнен переход к следующему');
            return;
          } catch (nextErr: unknown) {
            if (isSessionRevokedError(nextErr)) {
              removeAccount(nextActive.slotId || nextActive.id);
              setAccounts(loadAccounts());
              setActiveSlotIdState(null);
            } else {
              setActiveSlotIdState(nextActive.slotId ?? null);
              setHasSavedRetry(true);
              setAuthStep('connecting');
              setAuthError(
                'Нет соединения с Telegram. Сохранённая сессия оставлена на устройстве.'
              );
              return;
            }
          }
        } else {
          setActiveSlotIdState(null);
        }
      } else {
        setAccounts([]);
        setActiveSlotIdState(null);
      }
      setGhost({...DEFAULT_GHOST});
      setDeletedCount(0);
      setAuthStep('credentials');
      setAuthError('Сохранённая сессия истекла или была завершена. Войдите заново.');
    };

    try {
      const profile = await telegramService.connectSavedSession(
        saved.apiId,
        saved.apiHash,
        saved.session,
        activeSlot,
        cachedProfile ? {cachedProfile} : undefined
      );
      if (accountSwitchGenRef.current !== reqGen) return;

      retryCountRef.current = 0;
      setHasSavedRetry(false);
      const latestSession = telegramService.getSessionString() || saved.session;
      setUser(profile);
      setDeletedCount(countDeletedMessages(profile.id));

      // Load a fast first batch of dialogs immediately (single MTProto packet), then expand in background
      loadDialogsList(50, {
        silent: Boolean(cachedSnapshot),
        fastFirstBatch: true,
      }).catch(() => {
        showToast('Не удалось загрузить чаты — попробуйте обновить');
      });

      // Verify session & refresh profile metadata in parallel without blocking chats
      const verifyProfileTask = cachedProfile
        ? telegramService.fetchMe()
        : Promise.resolve(profile);
      void verifyProfileTask
        .then((freshProfile) => {
          if (accountSwitchGenRef.current !== reqGen) return;
          const updated = upsertAccount({
            id: freshProfile.id,
            slotId: activeSlot,
            userId: freshProfile.id,
            apiId: saved.apiId,
            apiHash: saved.apiHash,
            session: latestSession,
            firstName: freshProfile.firstName,
            lastName: freshProfile.lastName,
            username: freshProfile.username,
            phoneNumber: freshProfile.phone ?? saved.phoneNumber,
            phone: freshProfile.phone ?? saved.phoneNumber,
            avatar: active?.avatar,
          });
          const savedEntry = updated.find(
            (a) => (activeSlot && a.slotId === activeSlot) || a.id === freshProfile.id
          );
          const effectiveSlotId = savedEntry?.slotId ?? activeSlot ?? null;
          setAccounts(updated);
          setActiveSlotIdState(effectiveSlotId);
          if (effectiveSlotId) setActiveSlotId(effectiveSlotId);
          callManager.setMyUserId(freshProfile.id);
          setUser(freshProfile);
          telegramService.getAvatarDataUrl(freshProfile.id).then((avatar) => {
            if (!avatar || accountSwitchGenRef.current !== reqGen) return;
            setAccounts(patchAccountAvatar(effectiveSlotId ?? freshProfile.id, avatar));
          });
        })
        .catch((verifyErr: unknown) => {
          if (accountSwitchGenRef.current !== reqGen) return;
          if (isSessionRevokedError(verifyErr)) {
            void handleRevokedSession();
          }
        });

      void requestSystemPermissionsAfterLogin();
    } catch (err: unknown) {
      if (isSessionRevokedError(err)) {
        await handleRevokedSession();
        return;
      }

      // Transient network/WebSocket error: NEVER wipe tg_accounts_list or tg_session_${slotId}!
      setHasSavedRetry(true);
      if (!cachedProfile) {
        setAuthStep('connecting');
        setAuthError(
          'Не удалось подключиться к Telegram. Аккаунт сохранён — проверьте интернет и повторите.'
        );
      }
      if (retryCountRef.current < 3) {
        const delayMs = 1200 * (retryCountRef.current + 1);
        retryCountRef.current += 1;
        retryTimerRef.current = window.setTimeout(() => {
          retryTimerRef.current = null;
          if (!telegramService.isConnected()) {
            void restoreSavedSession();
          }
        }, delayMs);
      }
    } finally {
      setAuthLoading(false);
    }
  }, [connectAccount, loadDialogsList, showToast]);

  useEffect(() => {
    if (autoConnectAttemptedRef.current) return;
    autoConnectAttemptedRef.current = true;
    const saved = getActiveAccount() ?? loadCredentials();
    if (!saved) return;
    restoreSavedSession();
    return () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [restoreSavedSession]);

  useEffect(() => {
    if (!user) return;
    let tickCount = 0;
    const syncAll = async (forceDialogRefresh: boolean) => {
      if (document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      try {
        const connected = await telegramService.ensureConnected();
        if (!connected) return;
        if (forceDialogRefresh) {
          void telegramService.forceOfflineIfGhost();
        }
        const diff = await telegramService.syncUpdatesDifference();
        if (forceDialogRefresh || diff.hasUpdates || diff.tooLong) {
          scheduleSilentDialogsRefresh();
        }
        if (forceDialogRefresh && selectedChatIdRef.current) {
          scheduleBotSyncRef.current(selectedChatIdRef.current, [250]);
        }
      } catch {
        // ignore transient background sync error
      }
    };

    const handleReconnect = () => {
      if (document.visibilityState === 'hidden') return;
      void syncAll(true);
    };

    // Lightweight visibility-aware keep-alive sync catches up silently-stalled WebSockets
    // and channel updates without sending read receipts or affecting Ghost Mode.
    const intervalId = window.setInterval(() => {
      tickCount += 1;
      const shouldRefreshDialogs = tickCount % 3 === 0;
      void syncAll(shouldRefreshDialogs);
    }, 12_000);

    window.addEventListener('online', handleReconnect);
    document.addEventListener('visibilitychange', handleReconnect);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('online', handleReconnect);
      document.removeEventListener('visibilitychange', handleReconnect);
    };
  }, [user, scheduleSilentDialogsRefresh]);

  const handleSendCode = async (phone: string) => {
    const config = getBundledTelegramConfig() ?? (await loadTelegramConfigFromServer(true));
    if (config && !tgConfigReady) {
      setTgConfigReady(true);
    }
    if (!config) {
      setAuthError(
        'Не найдены ключи приложения (VITE_TG_API_ID и VITE_TG_API_HASH). Проверьте секреты проекта и перезапустите сервер.'
      );
      return;
    }

    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await telegramService.sendAuthCode(config.apiId, config.apiHash, phone);
      setPendingAuth({
        apiId: config.apiId,
        apiHash: config.apiHash,
        phone,
        phoneCodeHash: res.phoneCodeHash,
      });
      setIsCodeViaApp(res.isCodeViaApp);
      setAuthCodeLength(res.codeLength);
      setAuthDeliveryType(res.deliveryType);
      setAuthNextDeliveryType(res.nextDeliveryType);
      setAuthResendTimeout(res.timeoutSec);
      setAuthResendNonce((n) => n + 1);
      setAuthEmailPattern(res.emailPattern);
      setAuthFragmentUrl(res.fragmentUrl);
      setAuthStep('code');
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Ошибка отправки кода.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleResendCode = async () => {
    if (!pendingAuth) return;
    setAuthResending(true);
    setAuthError(null);
    try {
      const res = await telegramService.resendAuthCode(
        pendingAuth.apiId,
        pendingAuth.apiHash,
        pendingAuth.phone,
        pendingAuth.phoneCodeHash
      );
      setPendingAuth((prev) =>
        prev ? {...prev, phoneCodeHash: res.phoneCodeHash} : prev
      );
      setIsCodeViaApp(res.isCodeViaApp);
      setAuthCodeLength(res.codeLength);
      setAuthDeliveryType(res.deliveryType);
      setAuthNextDeliveryType(res.nextDeliveryType);
      setAuthResendTimeout(res.timeoutSec);
      setAuthResendNonce((n) => n + 1);
      setAuthEmailPattern(res.emailPattern);
      setAuthFragmentUrl(res.fragmentUrl);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Не удалось отправить код повторно.');
    } finally {
      setAuthResending(false);
    }
  };

  const finalizeSignedInAccount = async (
    signedUser: UserProfile,
    session: string,
    apiId: number,
    apiHash: string,
    phone: string
  ) => {
    const newSlotId = pendingNewSlotIdRef.current || generateAccountSlotId();
    pendingNewSlotIdRef.current = null;

    const updated = upsertAccount({
      id: signedUser.id,
      slotId: newSlotId,
      userId: signedUser.id,
      apiId,
      apiHash,
      session,
      firstName: signedUser.firstName,
      lastName: signedUser.lastName,
      username: signedUser.username,
      phoneNumber: signedUser.phone ?? phone,
      phone: signedUser.phone ?? phone,
    });
    const savedEntry = updated.find((a) => a.id === signedUser.id);
    const effectiveSlotId = savedEntry?.slotId || newSlotId;

    accountSwitchGenRef.current += 1;
    setAccounts(updated);
    setActiveSlotId(effectiveSlotId);
    setActiveSlotIdState(effectiveSlotId);
    setAddingAccount(false);
    setPendingAuth(null);
    setAuthError(null);
    setAuthCodeLength(5);
    setAuthDeliveryType('app');
    setAuthNextDeliveryType(null);
    setAuthEmailPattern(undefined);
    setAuthFragmentUrl(undefined);
    setAuthStep('credentials');
    resetWorkspaceUi();
    if (weakDeviceMode) {
      setTheme('black-optimized');
      try {
        localStorage.setItem('luna_theme_v2', 'black-optimized');
      } catch {
        // ignore storage errors
      }
    }
    callManager.setMyUserId(signedUser.id);
    setUser(signedUser);
    setDeletedCount(countDeletedMessages(signedUser.id));
    telegramService.getAvatarDataUrl(signedUser.id).then((avatar) => {
      if (!avatar) return;
      setAccounts(patchAccountAvatar(effectiveSlotId, avatar));
    });
    await loadDialogsList(150);
    void requestSystemPermissionsAfterLogin();
  };

  const handleSubmitCode = async (code: string) => {
    if (!pendingAuth) return;
    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await telegramService.signInWithCode(
        pendingAuth.apiId,
        pendingAuth.apiHash,
        pendingAuth.phone,
        pendingAuth.phoneCodeHash,
        code
      );
      if (res.needsPassword) {
        setPendingAuth((prev) =>
          prev ? {...prev, passwordHint: res.passwordHint} : prev
        );
        setAuthStep('password');
      } else if (res.user && res.session) {
        await finalizeSignedInAccount(
          res.user,
          res.session,
          pendingAuth.apiId,
          pendingAuth.apiHash,
          pendingAuth.phone
        );
      }
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Неверный код.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSubmitPassword = async (password: string) => {
    if (!pendingAuth) return;
    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await telegramService.signInWithPassword(
        pendingAuth.apiId,
        pendingAuth.apiHash,
        password
      );
      await finalizeSignedInAccount(
        res.user,
        res.session,
        pendingAuth.apiId,
        pendingAuth.apiHash,
        pendingAuth.phone
      );
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Неверный пароль 2FA.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleResetAuth = () => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    setHasSavedRetry(false);
    setPendingAuth(null);
    setAuthError(null);
    setAuthCodeLength(5);
    setAuthDeliveryType('app');
    setAuthNextDeliveryType(null);
    setAuthEmailPattern(undefined);
    setAuthFragmentUrl(undefined);
    setAuthStep('credentials');
  };

  const handleStartAddAccount = async () => {
    if (accounts.length >= MAX_ACCOUNTS) {
      showToast(`Можно добавить максимум ${MAX_ACCOUNTS} аккаунтов`);
      return;
    }
    pendingNewSlotIdRef.current = generateAccountSlotId();
    setProfileTarget(null);
    setPendingAuth(null);
    setAuthError(null);
    setAuthCodeLength(5);
    setAuthStep('credentials');
    setAddingAccount(true);
  };

  const handleCancelAddAccount = async () => {
    pendingNewSlotIdRef.current = null;
    setAddingAccount(false);
    setPendingAuth(null);
    setAuthError(null);
    setAuthStep('credentials');
    const active = getActiveAccount();
    if (!active) return;
    // If user already started sendCode for the new account, restore the active account session
    if (telegramService.getMyId() !== active.id) {
      setSwitchingAccount(true);
      setSwitchingAccountId(active.id);
      try {
        await connectAccount(active);
      } catch {
        showToast('Не удалось вернуться к аккаунту');
        setUser(null);
        setHasSavedRetry(true);
        setAuthStep('connecting');
      } finally {
        setSwitchingAccount(false);
        setSwitchingAccountId(null);
      }
    }
  };

  const handleSwitchAccount = async (accountId: string) => {
    if (switchingAccount || switchingAccountId || accountId === user?.id) return;
    const target = accounts.find(
      (a) => a.id === accountId || a.slotId === accountId
    );
    if (!target) return;
    setSwitchingAccount(true);
    setSwitchingAccountId(target.id);
    try {
      await connectAccount(target);
      const name = [target.firstName, target.lastName].filter(Boolean).join(' ').trim();
      showToast(`Переключено на ${name}`);
    } catch (err: unknown) {
      if (isSessionRevokedError(err)) {
        const {accounts: remaining, nextActive} = removeAccount(
          target.slotId || target.id
        );
        setAccounts(remaining);
        showToast('Сессия этого аккаунта была отозвана');
        if (nextActive) {
          try {
            await connectAccount(nextActive);
          } catch {
            setUser(null);
            setHasSavedRetry(true);
            setAuthStep('connecting');
          }
        } else {
          setActiveSlotIdState(null);
          setUser(null);
          setAuthStep('credentials');
        }
      } else {
        // Keep the target account saved in tg_accounts_list; switch to connecting retry screen instead of leaving stale UI
        const targetSlot = target.slotId || target.id;
        setActiveSlotId(targetSlot);
        setActiveSlotIdState(targetSlot);
        setUser(null);
        setHasSavedRetry(true);
        setAuthStep('connecting');
        setAuthError(
          'Нет соединения с Telegram. Аккаунт сохранён — проверьте интернет и повторите.'
        );
        showToast('Не удалось переключиться — проверьте соединение');
      }
    } finally {
      setSwitchingAccount(false);
      setSwitchingAccountId(null);
    }
  };

  const handleLoadFirstMessages = useCallback(
    async (dialog: ChatDialog): Promise<ChatMessage[]> => {
      const requestEpoch = (historyEpochByChatRef.current[dialog.id] ?? 0) + 1;
      historyEpochByChatRef.current[dialog.id] = requestEpoch;
      try {
        const firstSlice = await telegramService.fetchFirstMessageSliceWithMeta(
          dialog.id,
          100,
          dialog.readOutboxMaxId ?? 0
        );
        if ((historyEpochByChatRef.current[dialog.id] ?? 0) !== requestEpoch) {
          return messagesByChatRef.current[dialog.id] ?? [];
        }
        const earliest = firstSlice.messages;
        if (earliest.length === 0) {
          return messagesByChatRef.current[dialog.id] ?? [];
        }
        const accountId = userIdRef.current ?? undefined;
        window.setTimeout(() => saveCachedMessagesBatch(dialog.id, earliest, accountId), 0);

        const existing = messagesByChatRef.current[dialog.id] ?? [];
        const oldestExistingId =
          olderCursorByChatRef.current[dialog.id] > 0
            ? olderCursorByChatRef.current[dialog.id]
            : existing.reduce(
                (mn, m) => (m.id > 0 && (mn === 0 || m.id < mn) ? m.id : mn),
                0
              );
        const maxEarliestId =
          firstSlice.rawMaxId ?? earliest.reduce((mx, m) => (m.id > mx ? m.id : mx), 0);
        const isContiguous = oldestExistingId === 0 || maxEarliestId >= oldestExistingId - 2;

        if (isContiguous) {
          const merged = mergeDeletedMessagesForChat(
            dialog.id,
            [...existing, ...earliest],
            accountId,
            {
              maxVisibleId:
                isViewingSliceByChatRef.current[dialog.id] &&
                (newerCursorByChatRef.current[dialog.id] ?? 0) > 0
                  ? newerCursorByChatRef.current[dialog.id]
                  : 0,
            }
          );
          setMessagesByChat((prev) => ({
            ...prev,
            [dialog.id]: mergeDeletedMessagesForChat(
              dialog.id,
              [...(prev[dialog.id] ?? []), ...earliest],
              accountId,
              {
                maxVisibleId:
                  isViewingSliceByChatRef.current[dialog.id] &&
                  (newerCursorByChatRef.current[dialog.id] ?? 0) > 0
                    ? newerCursorByChatRef.current[dialog.id]
                    : 0,
              }
            ),
          }));
          olderCursorByChatRef.current[dialog.id] = 0;
          setHasMoreOlderByChat((prev) => ({...prev, [dialog.id]: false}));
          // Preserve hasMoreNewer / isViewingSlice when we were already browsing an older slice
          return merged;
        }

        // Non-contiguous jump to the start: show the earliest contiguous slice cleanly
        // so April messages never get stitched directly above December messages with a missing year
        const slice = mergeDeletedMessagesForChat(dialog.id, earliest, accountId, {
          skipDeletedSnapshots: true,
        });
        const knownTopId = getKnownTopMessageId(dialog.id);
        const canLoadNewer =
          maxEarliestId > 0 &&
          (knownTopId > 0 ? maxEarliestId < knownTopId : firstSlice.rawCount >= 100);
        olderCursorByChatRef.current[dialog.id] = 0;
        newerCursorByChatRef.current[dialog.id] = maxEarliestId;
        setMessagesByChat((prev) => {
          const pendingUploads = (prev[dialog.id] ?? []).filter(
            (m) => m.id < 0 && typeof m.uploadProgress === 'number'
          );
          return {
            ...prev,
            [dialog.id]: pendingUploads.length > 0 ? [...slice, ...pendingUploads] : slice,
          };
        });
        setHasMoreOlderByChat((prev) => ({...prev, [dialog.id]: false}));
        setHasMoreNewerByChat((prev) => ({...prev, [dialog.id]: canLoadNewer}));
        setSliceViewingFlag(dialog.id, canLoadNewer);
        return slice;
      } catch {
        showToast('Не удалось загрузить начало чата');
        return messagesByChatRef.current[dialog.id] ?? [];
      }
    },
    [getKnownTopMessageId, setSliceViewingFlag, showToast]
  );

  const handleLoadOlderMessages = useCallback(
    async (chatId: string): Promise<number> => {
      if (!chatId || loadingOlderInFlightRef.current[chatId]) return 0;
      const currentList = messagesByChatRef.current[chatId] ?? [];
      const fallbackOldest = currentList.reduce(
        (mn, m) => (m.id > 0 && (mn === 0 || m.id < mn) ? m.id : mn),
        0
      );
      const storedCursor = olderCursorByChatRef.current[chatId] ?? 0;
      // Trust the contiguous slice cursor whenever available so a stray cached/deleted
      // message from much earlier can never skip years of chat history.
      const cursor = storedCursor > 0 ? storedCursor : fallbackOldest;
      if (!cursor || cursor <= 1) {
        setHasMoreOlderByChat((prev) => ({...prev, [chatId]: false}));
        return 0;
      }

      const requestEpoch = historyEpochByChatRef.current[chatId] ?? 0;
      loadingOlderInFlightRef.current[chatId] = true;
      setLoadingOlderByChat((prev) => ({...prev, [chatId]: true}));
      try {
        const effectiveReadMax = telegramService.getReadOutboxMaxId(chatId);
        const page = await telegramService.getOlderMessages(
          chatId,
          cursor,
          100,
          effectiveReadMax
        );
        if ((historyEpochByChatRef.current[chatId] ?? 0) !== requestEpoch) {
          return 0;
        }
        const accountId = userIdRef.current ?? undefined;

        const nextCursor = page.rawMinId ?? cursor;
        if (page.rawMinId !== null && page.rawMinId < cursor) {
          olderCursorByChatRef.current[chatId] = page.rawMinId;
        }

        const minVisibleId = page.hasMore ? nextCursor : 0;
        const maxVisibleId =
          isViewingSliceByChatRef.current[chatId] &&
          (newerCursorByChatRef.current[chatId] ?? 0) > 0
            ? newerCursorByChatRef.current[chatId]
            : 0;
        setHasMoreOlderByChat((prev) => ({...prev, [chatId]: page.hasMore}));

        setMessagesByChat((prev) => {
          const existing = prev[chatId] ?? [];
          if (page.messages.length === 0 && page.hasMore) return prev;
          return {
            ...prev,
            [chatId]: mergeDeletedMessagesForChat(
              chatId,
              [...page.messages, ...existing],
              accountId,
              {minVisibleId, maxVisibleId}
            ),
          };
        });

        if (page.messages.length > 0) {
          window.setTimeout(() => saveCachedMessagesBatch(chatId, page.messages, accountId), 0);
        }

        return page.messages.length;
      } catch (err: unknown) {
        if ((historyEpochByChatRef.current[chatId] ?? 0) !== requestEpoch) {
          return 0;
        }
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Не удалось загрузить старые сообщения';
        console.warn('[History] handleLoadOlderMessages error:', chatId, cursor, err);
        showToast(msg);
        return -1;
      } finally {
        loadingOlderInFlightRef.current[chatId] = false;
        setLoadingOlderByChat((prev) => ({...prev, [chatId]: false}));
      }
    },
    [showToast]
  );

  const handleLoadNewerMessages = useCallback(
    async (chatId: string): Promise<number> => {
      if (!chatId || loadingNewerInFlightRef.current[chatId]) return 0;
      const currentList = messagesByChatRef.current[chatId] ?? [];
      const fallbackNewest = currentList.reduce((mx, m) => (m.id > mx ? m.id : mx), 0);
      const storedCursor = newerCursorByChatRef.current[chatId] ?? 0;
      // Trust the contiguous slice cursor whenever available so a stray live/cached
      // message from today can never jump straight to the newest messages.
      const cursor = storedCursor > 0 ? storedCursor : fallbackNewest;
      if (!cursor || cursor <= 0) {
        setHasMoreNewerByChat((prev) => ({...prev, [chatId]: false}));
        setSliceViewingFlag(chatId, false);
        return 0;
      }

      const requestEpoch = historyEpochByChatRef.current[chatId] ?? 0;
      loadingNewerInFlightRef.current[chatId] = true;
      setLoadingNewerByChat((prev) => ({...prev, [chatId]: true}));
      try {
        const effectiveReadMax = telegramService.getReadOutboxMaxId(chatId);
        const knownTopId = getKnownTopMessageId(chatId);
        const page = await telegramService.getNewerMessages(
          chatId,
          cursor,
          100,
          effectiveReadMax,
          knownTopId
        );
        if ((historyEpochByChatRef.current[chatId] ?? 0) !== requestEpoch) {
          return 0;
        }
        const accountId = userIdRef.current ?? undefined;

        const nextNewerCursor =
          page.rawMaxId !== null && page.rawMaxId > cursor ? page.rawMaxId : cursor;
        if (nextNewerCursor > cursor) {
          newerCursorByChatRef.current[chatId] = nextNewerCursor;
        }

        const hasMoreNewer = page.hasMore;
        setHasMoreNewerByChat((prev) => ({...prev, [chatId]: hasMoreNewer}));
        setSliceViewingFlag(chatId, hasMoreNewer);

        const olderCursor = olderCursorByChatRef.current[chatId] ?? 0;
        const minVisibleId = olderCursor > 1 ? olderCursor : 0;
        const maxVisibleId = hasMoreNewer ? nextNewerCursor : 0;

        setMessagesByChat((prev) => {
          const existing = prev[chatId] ?? [];
          if (page.messages.length === 0 && hasMoreNewer) return prev;
          return {
            ...prev,
            [chatId]: mergeDeletedMessagesForChat(
              chatId,
              [...existing, ...page.messages],
              accountId,
              {minVisibleId, maxVisibleId}
            ),
          };
        });

        if (page.messages.length > 0) {
          window.setTimeout(() => saveCachedMessagesBatch(chatId, page.messages, accountId), 0);
        }

        return page.messages.length;
      } catch (err: unknown) {
        if ((historyEpochByChatRef.current[chatId] ?? 0) !== requestEpoch) {
          return 0;
        }
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Не удалось загрузить более новые сообщения';
        console.warn('[History] handleLoadNewerMessages error:', chatId, cursor, err);
        showToast(msg);
        return -1;
      } finally {
        loadingNewerInFlightRef.current[chatId] = false;
        setLoadingNewerByChat((prev) => ({...prev, [chatId]: false}));
      }
    },
    [getKnownTopMessageId, setSliceViewingFlag, showToast]
  );

  const handleSelectChat = useCallback(
    async (dialog: ChatDialog) => {
      if (closeChatTimerRef.current !== null) {
        window.clearTimeout(closeChatTimerRef.current);
        closeChatTimerRef.current = null;
      }
      const requestEpoch = (historyEpochByChatRef.current[dialog.id] ?? 0) + 1;
      historyEpochByChatRef.current[dialog.id] = requestEpoch;
      setClosingChat(false);
      setSelectedChatId(dialog.id);
      setSliceViewingFlag(dialog.id, false);
      setHasMoreNewerByChat((prev) => ({...prev, [dialog.id]: false}));
      if (dialog.isGlobalResult) {
        setEphemeralDialog(dialog);
      } else {
        const existsInLoaded =
          dialogsRef.current.some((d) => d.id === dialog.id) ||
          archivedDialogsRef.current.some((d) => d.id === dialog.id);
        setEphemeralDialog(existsInLoaded ? null : dialog);
      }
      const accountIdForCache = userIdRef.current ?? undefined;
      const existingInMem = messagesByChatRef.current[dialog.id] ?? [];
      let hasLocalMessages = existingInMem.length > 0;
      if (!hasLocalMessages) {
        const cachedMsgs = getCachedMessagesForChat(dialog.id, accountIdForCache);
        if (cachedMsgs.length > 0) {
          hasLocalMessages = true;
          const hydrated = mergeDeletedMessagesForChat(dialog.id, cachedMsgs, accountIdForCache);
          setMessagesByChat((prev) => ({
            ...prev,
            [dialog.id]: hydrated,
          }));
        }
      }
      setMessagesLoading(!hasLocalMessages);
      saveUiState({lastSelectedChatId: dialog.id}, accountIdForCache);
      try {
        const effectiveReadMax = Math.max(
          dialog.readOutboxMaxId ?? 0,
          telegramService.getReadOutboxMaxId(dialog.id)
        );
        const initial = await telegramService.getLatestMessagesWithMeta(
          dialog.id,
          100,
          effectiveReadMax
        );
        if ((historyEpochByChatRef.current[dialog.id] ?? 0) !== requestEpoch) {
          return;
        }
        const fetched = initial.messages;
        const accountId = userIdRef.current ?? undefined;
        saveCachedMessagesBatch(dialog.id, fetched, accountId);
        const maxFetchedId =
          initial.rawMaxId ?? fetched.reduce((mx, m) => (m.id > mx ? m.id : mx), 0);
        const minFetchedId =
          initial.rawMinId ??
          fetched.reduce(
            (mn, m) => (m.id > 0 && (mn === 0 || m.id < mn) ? m.id : mn),
            0
          );
        olderCursorByChatRef.current[dialog.id] = minFetchedId > 0 ? minFetchedId : 0;
        newerCursorByChatRef.current[dialog.id] = maxFetchedId > 0 ? maxFetchedId : 0;
        const probablyHasMore = initial.hasMoreOlder;
        setHasMoreOlderByChat((prev) => ({...prev, [dialog.id]: probablyHasMore}));
        setHasMoreNewerByChat((prev) => ({...prev, [dialog.id]: false}));

        const savedScroll = loadChatScrollPosition(dialog.id, accountId);
        const hasNewForRestore =
          (dialog.unreadCount ?? 0) > 0 ||
          Boolean(savedScroll?.latestMsgId && maxFetchedId > savedScroll.latestMsgId);
        const shouldPreserveOlder = Boolean(
          savedScroll && !savedScroll.isNearBottom && !hasNewForRestore && minFetchedId > 0
        );

        const keepExistingForMerge = (list: ChatMessage[]) => {
          const base = list.filter(
            (m) =>
              (m.id < 0 && typeof m.uploadProgress === 'number') ||
              (m.isDeleted && (minFetchedId === 0 || m.id >= minFetchedId)) ||
              (maxFetchedId > 0 && m.id > maxFetchedId)
          );
          if (!shouldPreserveOlder) return base;
          const overlapsFetched = list.some(
            (m) => m.id >= minFetchedId && (maxFetchedId === 0 || m.id <= maxFetchedId)
          );
          if (!overlapsFetched) return base;
          const olderContiguous = list.filter((m) => m.id > 0 && m.id < minFetchedId);
          return olderContiguous.length > 0 ? [...olderContiguous, ...base] : base;
        };

        const liveCurrent = messagesByChatRef.current[dialog.id] ?? [];
        const keptFromLive = keepExistingForMerge(liveCurrent);
        const keptMinId = keptFromLive.reduce(
          (mn, m) => (m.id > 0 && (mn === 0 || m.id < mn) ? m.id : mn),
          0
        );
        if (shouldPreserveOlder && keptMinId > 0 && (minFetchedId === 0 || keptMinId < minFetchedId)) {
          olderCursorByChatRef.current[dialog.id] = keptMinId;
        }
        const effectiveMinVisibleId =
          probablyHasMore
            ? keptMinId > 0 && (minFetchedId === 0 || keptMinId < minFetchedId)
              ? keptMinId
              : minFetchedId
            : 0;
        const merged = mergeDeletedMessagesForChat(
          dialog.id,
          [...keptFromLive, ...fetched],
          accountId,
          {minVisibleId: effectiveMinVisibleId}
        );
        setMessagesByChat((prev) => {
          const prevKept = keepExistingForMerge(prev[dialog.id] ?? []);
          const prevMin = prevKept.reduce(
            (mn, m) => (m.id > 0 && (mn === 0 || m.id < mn) ? m.id : mn),
            0
          );
          const minVis =
            probablyHasMore
              ? prevMin > 0 && (minFetchedId === 0 || prevMin < minFetchedId)
                ? prevMin
                : minFetchedId
              : 0;
          return {
            ...prev,
            [dialog.id]: mergeDeletedMessagesForChat(
              dialog.id,
              [...prevKept, ...fetched],
              accountId,
              {minVisibleId: minVis}
            ),
          };
        });

        setHistoryLoadedByChat((prev) =>
          prev[dialog.id] ? prev : {...prev, [dialog.id]: true}
        );

        // Keep dialog preview & readOutboxMaxId in sync with the latest fetched message
        const latestMsg = [...merged].reverse().find((m) => m.id > 0);
        if (latestMsg) {
          const isSavedChat = Boolean(
            dialog.isSaved || (userIdRef.current && dialog.id === userIdRef.current)
          );
          const syncPreview = (prev: ChatDialog[]) =>
            prev.map((d) => {
              if (d.id !== dialog.id) return d;
              const nextMax = Math.max(d.readOutboxMaxId ?? 0, effectiveReadMax);
              const isNewer =
                !d.lastMessageId ||
                latestMsg.id > d.lastMessageId ||
                latestMsg.date > d.lastMessageDate;
              if (!isNewer && nextMax === (d.readOutboxMaxId ?? 0)) return d;
              const nextLastId = isNewer ? latestMsg.id : d.lastMessageId;
              const nextOut = isSavedChat ? true : isNewer ? latestMsg.out : d.lastMessageOut;
              const nextRead = nextOut
                ? isSavedChat ||
                  (nextMax > 0 && typeof nextLastId === 'number' && nextLastId <= nextMax)
                : true;
              return {
                ...d,
                readOutboxMaxId: nextMax,
                lastMessageId: nextLastId,
                lastMessageText: isNewer ? getReplySnippet(latestMsg) : d.lastMessageText,
                lastMessageEntities: isNewer
                  ? latestMsg.text
                    ? latestMsg.customEmojiEntities
                    : undefined
                  : d.lastMessageEntities,
                lastMessageDate: isNewer ? latestMsg.date : d.lastMessageDate,
                lastMessageOut: nextOut,
                lastMessageRead: nextRead,
                lastMessageDeleted: isNewer ? Boolean(latestMsg.isDeleted) : d.lastMessageDeleted,
              };
            });
          setDialogs(syncPreview);
          setArchivedDialogs(syncPreview);
        }

        const hasUnreadMentions = (dialog.unreadMentionsCount ?? 0) > 0;
        if (!ghostRef.current.hideRead && (dialog.unreadCount > 0 || hasUnreadMentions)) {
          const ok = await telegramService.markChatAsRead(
            dialog.id,
            false,
            hasUnreadMentions
          );
          if (ok) {
            const markRead = (prev: ChatDialog[]) =>
              prev.map((d) =>
                d.id === dialog.id ? {...d, unreadCount: 0, unreadMentionsCount: 0} : d
              );
            setDialogs(markRead);
            setArchivedDialogs(markRead);
          }
        }
      } catch {
        if ((historyEpochByChatRef.current[dialog.id] ?? 0) === requestEpoch) {
          showToast('Ошибка загрузки сообщений');
        }
      } finally {
        if ((historyEpochByChatRef.current[dialog.id] ?? 0) === requestEpoch) {
          setMessagesLoading(false);
          setHistoryLoadedByChat((prev) =>
            prev[dialog.id] ? prev : {...prev, [dialog.id]: true}
          );
        }
      }
    },
    [setSliceViewingFlag, showToast]
  );

  const handleReturnToLatest = useCallback(
    async (chatId: string) => {
      const target =
        dialogsRef.current.find((d) => d.id === chatId) ??
        archivedDialogsRef.current.find((d) => d.id === chatId) ??
        (ephemeralDialog?.id === chatId ? ephemeralDialog : null);
      if (target) {
        await handleSelectChat(target);
      }
    },
    [ephemeralDialog, handleSelectChat]
  );

  const handleLoadAroundMessage = useCallback(
    async (chatId: string, targetMsgId: number): Promise<ChatMessage[]> => {
      const requestEpoch = (historyEpochByChatRef.current[chatId] ?? 0) + 1;
      historyEpochByChatRef.current[chatId] = requestEpoch;
      try {
        const effectiveReadMax = telegramService.getReadOutboxMaxId(chatId);
        const knownTopId = getKnownTopMessageId(chatId);
        const meta = await telegramService.getMessagesAroundIdWithMeta(
          chatId,
          targetMsgId,
          60,
          effectiveReadMax,
          knownTopId
        );
        if ((historyEpochByChatRef.current[chatId] ?? 0) !== requestEpoch) {
          return messagesByChatRef.current[chatId] ?? [];
        }
        const fetched = meta.messages;
        if (fetched.length === 0) {
          return messagesByChatRef.current[chatId] ?? [];
        }
        const accountId = userIdRef.current ?? undefined;
        saveCachedMessagesBatch(chatId, fetched, accountId);

        const current = messagesByChatRef.current[chatId] ?? [];
        const curMinId =
          olderCursorByChatRef.current[chatId] > 0
            ? olderCursorByChatRef.current[chatId]
            : current.reduce(
                (mn, m) => (m.id > 0 && (mn === 0 || m.id < mn) ? m.id : mn),
                0
              );
        const curMaxId =
          newerCursorByChatRef.current[chatId] > 0
            ? newerCursorByChatRef.current[chatId]
            : current.reduce((mx, m) => (m.id > mx ? m.id : mx), 0);
        const fetchedMinId =
          meta.rawMinId ??
          fetched.reduce(
            (mn, m) => (m.id > 0 && (mn === 0 || m.id < mn) ? m.id : mn),
            0
          );
        const fetchedMaxId =
          meta.rawMaxId ?? fetched.reduce((mx, m) => (m.id > mx ? m.id : mx), 0);

        const overlaps =
          curMinId === 0 ||
          (fetchedMaxId >= curMinId - 2 && fetchedMinId <= curMaxId + 2);

        if (overlaps) {
          let mergedResult: ChatMessage[] = [];
          const nextMin = Math.min(curMinId || fetchedMinId, fetchedMinId);
          const nextMax = Math.max(curMaxId, fetchedMaxId);
          const extendedOlder = curMinId === 0 || fetchedMinId < curMinId;
          const extendedNewer = curMaxId === 0 || fetchedMaxId > curMaxId;
          const nextHasMoreNewer =
            isViewingSliceByChatRef.current[chatId]
              ? extendedNewer
                ? meta.hasMoreNewer && (knownTopId <= 0 || nextMax < knownTopId)
                : knownTopId <= 0 || nextMax < knownTopId
              : false;
          if (nextMin > 0 && extendedOlder) olderCursorByChatRef.current[chatId] = nextMin;
          if (nextMax > 0 && extendedNewer) newerCursorByChatRef.current[chatId] = nextMax;
          setHasMoreOlderByChat((prev) => ({
            ...prev,
            [chatId]: extendedOlder ? meta.hasMoreOlder : (prev[chatId] ?? meta.hasMoreOlder),
          }));
          setHasMoreNewerByChat((prev) => ({...prev, [chatId]: nextHasMoreNewer}));
          setSliceViewingFlag(chatId, nextHasMoreNewer);
          setMessagesByChat((prev) => {
            const list = prev[chatId] ?? [];
            mergedResult = mergeDeletedMessagesForChat(
              chatId,
              [...list, ...fetched],
              accountId,
              {
                minVisibleId: nextMin > 1 ? nextMin : 0,
                maxVisibleId: nextHasMoreNewer ? nextMax : 0,
              }
            );
            return {...prev, [chatId]: mergedResult};
          });
          return mergedResult.length > 0 ? mergedResult : fetched;
        }

        // Non-contiguous jump (e.g. photo from April 20): show clean contiguous slice
        // and initialize BOTH backward (older) and forward (newer) pagination cursors.
        const slice = mergeDeletedMessagesForChat(chatId, fetched, accountId, {
          skipDeletedSnapshots: true,
        });
        olderCursorByChatRef.current[chatId] = fetchedMinId;
        newerCursorByChatRef.current[chatId] = fetchedMaxId;
        setHasMoreOlderByChat((prev) => ({...prev, [chatId]: meta.hasMoreOlder}));
        setHasMoreNewerByChat((prev) => ({...prev, [chatId]: meta.hasMoreNewer}));
        setSliceViewingFlag(chatId, meta.hasMoreNewer);
        setMessagesByChat((prev) => ({...prev, [chatId]: slice}));
        return slice;
      } catch {
        showToast('Не удалось загрузить сообщение');
        return messagesByChatRef.current[chatId] ?? [];
      }
    },
    [getKnownTopMessageId, setSliceViewingFlag, showToast]
  );

  const pendingNotificationChatIdRef = useRef<string | null>(null);

  useEffect(() => {
    return onNotificationTap((chatId) => {
      if (!userIdRef.current) {
        pendingNotificationChatIdRef.current = chatId;
        return;
      }
      const target =
        dialogsRef.current.find((d) => d.id === chatId) ??
        archivedDialogsRef.current.find((d) => d.id === chatId);
      if (target) {
        setSidebarTab('chats');
        void handleSelectChat(target);
        return;
      }
      pendingNotificationChatIdRef.current = chatId;
      void loadDialogsList();
    });
  }, [handleSelectChat, loadDialogsList]);

  useEffect(() => {
    const pendingId = pendingNotificationChatIdRef.current;
    if (!pendingId || !user) return;
    const target =
      dialogs.find((d) => d.id === pendingId) ??
      archivedDialogs.find((d) => d.id === pendingId);
    if (target) {
      pendingNotificationChatIdRef.current = null;
      setSidebarTab('chats');
      void handleSelectChat(target);
    }
  }, [user, dialogs, archivedDialogs, handleSelectChat]);

  const handleSendMessage = async (
    text: string,
    replyToMsgId?: number,
    customEmojiEntities?: CustomEmojiEntityRef[],
    options?: {
      silent?: boolean;
      scheduleDate?: number;
      formatEntities?: MessageFormatEntityRef[];
      effectId?: string;
      quoteText?: string;
      topMsgId?: number;
    }
  ): Promise<boolean> => {
    const targetChatId = selectedChatId;
    if (!targetChatId) return false;
    const isScheduled = Boolean(options?.scheduleDate);
    const diceEmoticon =
      !isScheduled && !customEmojiEntities?.length ? normalizeDiceEmoji(text) : null;
    const tempDiceId = diceEmoticon ? -Math.floor(Date.now() % 1000000000) : null;
    if (diceEmoticon && tempDiceId !== null && !isViewingSliceByChatRef.current[targetChatId]) {
      const pendingMsg: ChatMessage = {
        id: tempDiceId,
        chatId: targetChatId,
        text: '',
        date: Math.floor(Date.now() / 1000),
        out: true,
        senderId: userIdRef.current ?? undefined,
        replyToMsgId,
        richMedia: {kind: 'dice', emoticon: diceEmoticon, value: 0},
      };
      markDicePending(targetChatId, tempDiceId);
      setMessagesByChat((prev) => ({
        ...prev,
        [targetChatId]: [...(prev[targetChatId] ?? []), pendingMsg],
      }));
    }
    setSending(true);
    try {
      const sent = await telegramService.sendMessage(
        targetChatId,
        text,
        replyToMsgId,
        customEmojiEntities,
        options
      );
      if (isScheduled) {
        const targetDialog =
          dialogsRef.current.find((d) => d.id === targetChatId) ??
          archivedDialogsRef.current.find((d) => d.id === targetChatId) ??
          (ephemeralDialogRef.current?.id === targetChatId
            ? ephemeralDialogRef.current
            : undefined);
        const isSaved = Boolean(
          targetDialog?.isSaved || (userIdRef.current && targetChatId === userIdRef.current)
        );
        showToast(isSaved ? 'Напоминание установлено' : 'Сообщение запланировано');
        return true;
      }
      if (sent) {
        if (sent.richMedia?.kind === 'dice') {
          markDicePending(sent.chatId, sent.id);
        }
        rememberLiveMsgKey(sent.chatId, sent.id);
        saveCachedMessage(sent, userIdRef.current ?? undefined);
        if (isViewingSliceByChatRef.current[targetChatId]) {
          // Do not stitch a brand-new outgoing message right below an old historical slice.
          void handleReturnToLatest(targetChatId);
        } else {
          setMessagesByChat((prev) => {
            const current =
              tempDiceId !== null
                ? (prev[targetChatId] ?? []).filter((m) => m.id !== tempDiceId)
                : (prev[targetChatId] ?? []);
            const existingIdx = current.findIndex((m) => m.id === sent.id);
            if (existingIdx !== -1) {
              const merged = mergeRichMessage(current[existingIdx], sent);
              if (!merged) {
                return tempDiceId !== null ? {...prev, [targetChatId]: current} : prev;
              }
              const nextList = [...current];
              nextList[existingIdx] = merged;
              return {...prev, [targetChatId]: nextList};
            }
            return {
              ...prev,
              [targetChatId]: [...current, sent].sort(
                (a, b) => a.date - b.date || a.id - b.id
              ),
            };
          });
        }
        const previewText =
          sent.richMedia?.kind === 'dice'
            ? `${sent.richMedia.emoticon}${sent.richMedia.value > 0 ? ` ${sent.richMedia.value}` : ''}`
            : sent.text;
        promoteDialogPreview(targetChatId, (d) => ({
          ...d,
          lastMessageId: sent.id,
          lastMessageText: previewText,
          lastMessageEntities:
            sent.richMedia?.kind === 'dice' ? undefined : sent.customEmojiEntities,
          lastMessageDate: sent.date,
          lastMessageOut: true,
          lastMessageRead: Boolean(d.isSaved || (userIdRef.current && targetChatId === userIdRef.current)),
          lastMessageDeleted: false,
        }));
      } else if (tempDiceId !== null) {
        setMessagesByChat((prev) => ({
          ...prev,
          [targetChatId]: (prev[targetChatId] ?? []).filter((m) => m.id !== tempDiceId),
        }));
      }

      const targetDialog =
        dialogsRef.current.find((d) => d.id === targetChatId) ??
        archivedDialogsRef.current.find((d) => d.id === targetChatId) ??
        (ephemeralDialogRef.current?.id === targetChatId
          ? ephemeralDialogRef.current
          : undefined);
      const chatHasBotKeyboard = (messagesByChatRef.current[targetChatId] ?? []).some(
        (m) => m.replyMarkup?.type === 'keyboard' || Boolean(m.senderIsBot)
      );

      if (
        targetDialog?.isBot ||
        telegramService.isBotChat(targetChatId) ||
        chatHasBotKeyboard
      ) {
        scheduleBotSyncRef.current(targetChatId, [200, 700, 1600, 3200, 5200]);
      }
      return true;
    } catch (err: unknown) {
      if (tempDiceId !== null) {
        setMessagesByChat((prev) => ({
          ...prev,
          [targetChatId]: (prev[targetChatId] ?? []).filter((m) => m.id !== tempDiceId),
        }));
      }
      showToast(
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось отправить сообщение'
      );
      return false;
    } finally {
      setSending(false);
    }
  };

  const handleStartBot = useCallback(
    async (peerId: string, startPayload?: string): Promise<boolean> => {
      const cleanId = peerId.trim();
      if (!cleanId) return false;
      const trimmedPayload = (startPayload ?? '').trim();
      const flightKey = `${cleanId}:${trimmedPayload}`;
      if (botStartInFlightRef.current.has(flightKey)) {
        return false;
      }
      botStartInFlightRef.current.add(flightKey);
      try {
        if (blockedUserIdsRef.current.has(cleanId)) {
          try {
            await telegramService.unblockPeer(cleanId);
            handleBlockStatusChanged(cleanId, false);
          } catch {
            // continue trying to start bot
          }
        }
        const ok = await telegramService.startBot(cleanId, trimmedPayload);
        if (ok) {
          try {
            const fresh = await telegramService.getLatestMessagesWithMeta(cleanId, 50);
            const accountId = userIdRef.current ?? undefined;
            saveCachedMessagesBatch(cleanId, fresh.messages, accountId);
            setMessagesByChat((prev) => {
              const pendingUploads = (prev[cleanId] ?? []).filter(
                (m) => m.id < 0 && typeof m.uploadProgress === 'number'
              );
              return {
                ...prev,
                [cleanId]: mergeDeletedMessagesForChat(
                  cleanId,
                  [...pendingUploads, ...fresh.messages],
                  accountId
                ),
              };
            });
            setHistoryLoadedByChat((prev) =>
              prev[cleanId] ? prev : {...prev, [cleanId]: true}
            );
          } catch {
            // rely on live updates stream if immediate refresh fails
          }
        }
        return ok;
      } catch {
        showToast('Не удалось запустить бота');
        return false;
      } finally {
        botStartInFlightRef.current.delete(flightKey);
      }
    },
    [handleBlockStatusChanged, showToast]
  );

  const handleUnblockFromChat = async (peerId: string, isBot: boolean): Promise<void> => {
    try {
      await telegramService.unblockPeer(peerId);
      handleBlockStatusChanged(peerId, false);
      if (isBot) {
        await handleStartBot(peerId, '');
        showToast('Бот перезапущен');
      } else {
        showToast('Пользователь разблокирован');
      }
    } catch {
      showToast('Не удалось разблокировать');
    }
  };

  const handleEditMessage = async (msgId: number, newText: string): Promise<boolean> => {
    const targetChatId = selectedChatId;
    if (!targetChatId) return false;
    setSending(true);
    try {
      await telegramService.editMessage(targetChatId, msgId, newText);
      setMessagesByChat((prev) => {
        const list = prev[targetChatId];
        if (!list) return prev;
        return {
          ...prev,
          [targetChatId]: list.map((m) => {
            if (m.id !== msgId) return m;
            const history =
              m.text !== newText
                ? appendEditHistory(
                    targetChatId,
                    msgId,
                    m.text,
                    userIdRef.current ?? undefined
                  )
                : m.editHistory;
            return {...m, text: newText, editHistory: history};
          }),
        };
      });
      showToast('Сообщение изменено');
      return true;
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Не удалось изменить сообщение');
      return false;
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msgId: number) => {
    const targetChatId = selectedChatId;
    if (!targetChatId) return;
    const accountId = userIdRef.current ?? undefined;
    const deletedAt = Math.floor(Date.now() / 1000);
    const snapshotList = messagesByChatRef.current[targetChatId] ?? [];
    const targetMsg =
      snapshotList.find((m) => m.id === msgId) ??
      getCachedMessage(targetChatId, msgId, accountId);
    const maxMsgId = snapshotList.reduce((mx, m) => (m.id > mx ? m.id : mx), 0);
    const isBot = isBotChatId(targetChatId);
    const dropSilently = isBot || isAppearanceServiceMessage(targetMsg);

    try {
      if (dropSilently) {
        selfDeletedBotMsgIdsRef.current.add(`${targetChatId}:${msgId}`);
      }
      await telegramService.deleteMessageForEveryone(targetChatId, msgId);

      // Bot messages deleted by the user, as well as chat theme/wallpaper service messages,
      // are removed completely without showing "Удалено" or saving to Anti-Delete.
      if (dropSilently) {
        removeCachedMessagesForChat(targetChatId, [msgId], accountId);
        const remaining = snapshotList.filter((m) => m.id !== msgId);
        const nextLast = remaining[remaining.length - 1];

        setMessagesByChat((prev) => {
          const list = prev[targetChatId];
          if (!list) return prev;
          return {
            ...prev,
            [targetChatId]: list.filter((m) => m.id !== msgId),
          };
        });

        const patchBotDialog = (prevDialogs: ChatDialog[]) =>
          prevDialogs.map((d) => {
            if (d.id !== targetChatId) return d;
            const wasLast = d.lastMessageId === msgId || msgId === maxMsgId;
            if (!wasLast) return d;
            return {
              ...d,
              lastMessageId: nextLast?.id,
              lastMessageText: nextLast?.text || '',
              lastMessageDate: nextLast?.date ?? 0,
              lastMessageOut: Boolean(nextLast?.out),
              lastMessageDeleted: false,
            };
          });
        setDialogs(patchBotDialog);
        setArchivedDialogs(patchBotDialog);
        syncDeletedCount();
        showToast('Сообщение удалено');
        return;
      }

      markMessageIdDeleted(targetChatId, msgId, accountId);
      if (targetMsg) {
        const cachedMediaUrl =
          targetMsg.cachedMediaUrl ||
          getCachedMessageMediaDataUrl(targetChatId, msgId) ||
          (targetMsg.localPreviewUrl?.startsWith('data:')
            ? targetMsg.localPreviewUrl
            : undefined);
        const marked: ChatMessage = {
          ...targetMsg,
          cachedMediaUrl,
          isDeleted: true,
          deletedAt: targetMsg.deletedAt ?? deletedAt,
        };
        if (!isLunaCallSignalText(marked.text)) {
          saveDeletedMessage(marked, accountId);
          syncDeletedCount();
        }

        // Never filter out deleted messages — mark isDeleted = true in place!
        setMessagesByChat((prev) => {
          const list = prev[targetChatId];
          if (!list) return prev;
          return {
            ...prev,
            [targetChatId]: list.map((m) => (m.id === msgId ? marked : m)),
          };
        });
      }

      // Immediately update the chat list preview so deleted text doesn't look active!
      const patchDialogPreview = (prevDialogs: ChatDialog[]) =>
        prevDialogs.map((d) => {
          if (d.id !== targetChatId) return d;
          const isLast =
            d.lastMessageId === msgId ||
            msgId === maxMsgId ||
            (targetMsg && d.lastMessageText === targetMsg.text);
          return isLast ? {...d, lastMessageDeleted: true} : d;
        });
      setDialogs(patchDialogPreview);
      setArchivedDialogs(patchDialogPreview);

      showToast('Сообщение удалено (сохранено в Anti-Delete)');
    } catch (err: unknown) {
      if (dropSilently) {
        selfDeletedBotMsgIdsRef.current.delete(`${targetChatId}:${msgId}`);
      }
      showToast(err instanceof Error ? err.message : 'Не удалось удалить сообщение');
    }
  };

  const handleDeleteMessages = async (msgIds: number[], revoke = true) => {
    const targetChatId = selectedChatId;
    if (!targetChatId) return;
    const uniqueIds = Array.from(
      new Set(msgIds.filter((id) => typeof id === 'number' && Number.isFinite(id) && id > 0))
    );
    if (uniqueIds.length === 0) return;
    const accountId = userIdRef.current ?? undefined;
    const deletedAt = Math.floor(Date.now() / 1000);
    const snapshotList = messagesByChatRef.current[targetChatId] ?? [];
    const maxMsgId = snapshotList.reduce((mx, m) => (m.id > mx ? m.id : mx), 0);
    const isBot = isBotChatId(targetChatId);
    const silentIds: number[] = [];
    const trackedIds: number[] = [];

    for (const msgId of uniqueIds) {
      const targetMsg =
        snapshotList.find((m) => m.id === msgId) ??
        getCachedMessage(targetChatId, msgId, accountId);
      if (isBot || isAppearanceServiceMessage(targetMsg)) {
        silentIds.push(msgId);
      } else {
        trackedIds.push(msgId);
      }
    }
    const silentIdSet = new Set(silentIds);

    try {
      for (const msgId of silentIds) {
        selfDeletedBotMsgIdsRef.current.add(`${targetChatId}:${msgId}`);
      }
      await telegramService.deleteMessages(targetChatId, uniqueIds, revoke);

      // Remove bot messages and chat theme/wallpaper service messages completely
      // without showing "Удалено" or saving to Anti-Delete.
      if (silentIds.length > 0) {
        removeCachedMessagesForChat(targetChatId, silentIds, accountId);
      }

      const markedById = new Map<number, ChatMessage>();
      let savedAny = false;

      for (const msgId of trackedIds) {
        markMessageIdDeleted(targetChatId, msgId, accountId);
        const targetMsg =
          snapshotList.find((m) => m.id === msgId) ??
          getCachedMessage(targetChatId, msgId, accountId);
        if (!targetMsg) continue;
        const cachedMediaUrl =
          targetMsg.cachedMediaUrl ||
          getCachedMessageMediaDataUrl(targetChatId, msgId) ||
          (targetMsg.localPreviewUrl?.startsWith('data:')
            ? targetMsg.localPreviewUrl
            : undefined);
        const marked: ChatMessage = {
          ...targetMsg,
          cachedMediaUrl,
          isDeleted: true,
          deletedAt: targetMsg.deletedAt ?? deletedAt,
        };
        markedById.set(msgId, marked);
        if (!isLunaCallSignalText(marked.text)) {
          saveDeletedMessage(marked, accountId);
          savedAny = true;
        }
      }
      if (savedAny || silentIds.length > 0) {
        syncDeletedCount();
      }

      if (silentIdSet.size > 0 || markedById.size > 0) {
        setMessagesByChat((prev) => {
          const list = prev[targetChatId];
          if (!list) return prev;
          return {
            ...prev,
            [targetChatId]: list
              .filter((m) => !silentIdSet.has(m.id))
              .map((m) => markedById.get(m.id) ?? m),
          };
        });
      }

      const remainingAfterSilent =
        silentIdSet.size > 0
          ? snapshotList.filter((m) => !silentIdSet.has(m.id))
          : snapshotList;
      const nextLastAfterSilent =
        remainingAfterSilent[remainingAfterSilent.length - 1];

      const patchDialogPreview = (prevDialogs: ChatDialog[]) =>
        prevDialogs.map((d) => {
          if (d.id !== targetChatId) return d;
          const lastWasSilent =
            (d.lastMessageId !== undefined && silentIdSet.has(d.lastMessageId)) ||
            silentIdSet.has(maxMsgId);
          if (lastWasSilent && trackedIds.length === 0) {
            return {
              ...d,
              lastMessageId: nextLastAfterSilent?.id,
              lastMessageText: nextLastAfterSilent?.text || '',
              lastMessageDate: nextLastAfterSilent?.date ?? 0,
              lastMessageOut: Boolean(nextLastAfterSilent?.out),
              lastMessageDeleted: Boolean(nextLastAfterSilent?.isDeleted),
            };
          }
          const isLastTracked =
            (d.lastMessageId !== undefined &&
              trackedIds.includes(d.lastMessageId)) ||
            trackedIds.includes(maxMsgId);
          if (isLastTracked) {
            return {...d, lastMessageDeleted: true};
          }
          if (lastWasSilent && nextLastAfterSilent) {
            return {
              ...d,
              lastMessageId: nextLastAfterSilent.id,
              lastMessageText: nextLastAfterSilent.text || '',
              lastMessageDate: nextLastAfterSilent.date ?? 0,
              lastMessageOut: Boolean(nextLastAfterSilent.out),
              lastMessageDeleted: Boolean(nextLastAfterSilent.isDeleted),
            };
          }
          return d;
        });
      setDialogs(patchDialogPreview);
      setArchivedDialogs(patchDialogPreview);

      if (trackedIds.length === 0) {
        showToast(
          uniqueIds.length === 1
            ? 'Сообщение удалено'
            : `Удалено сообщений: ${uniqueIds.length}`
        );
      } else {
        showToast(
          revoke
            ? `Удалено для всех: ${uniqueIds.length} (сохранено в Anti-Delete)`
            : `Удалено у себя: ${uniqueIds.length} (сохранено в Anti-Delete)`
        );
      }
    } catch (err: unknown) {
      for (const msgId of silentIds) {
        selfDeletedBotMsgIdsRef.current.delete(`${targetChatId}:${msgId}`);
      }
      showToast(err instanceof Error ? err.message : 'Не удалось удалить сообщения');
    }
  };

  const handleDeleteChat = async (
    chatId: string,
    forEveryone: boolean
  ): Promise<boolean> => {
    const targetDialog =
      dialogsRef.current.find((d) => d.id === chatId) ??
      archivedDialogsRef.current.find((d) => d.id === chatId) ??
      (ephemeralDialog?.id === chatId ? ephemeralDialog : null);
    try {
      await telegramService.deleteChatHistory(
        chatId,
        forEveryone,
        targetDialog ?? undefined
      );
      triggerHaptic('medium');
      setDialogs((prev) => prev.filter((d) => d.id !== chatId));
      setArchivedDialogs((prev) => prev.filter((d) => d.id !== chatId));
      setMessagesByChat((prev) => {
        if (!(chatId in prev)) return prev;
        const next = {...prev};
        delete next[chatId];
        return next;
      });
      if (ephemeralDialog?.id === chatId) setEphemeralDialog(null);
      if (selectedChatId === chatId) setSelectedChatId(null);
      if (targetDialog) {
        const meta = getChatRemovalMeta(targetDialog);
        showToast(
          meta.kind === 'user'
            ? forEveryone
              ? 'Чат удалён для всех'
              : 'Чат удалён у вас'
            : meta.successToast
        );
      } else {
        showToast(forEveryone ? 'Чат удалён для всех' : 'Чат удалён у вас');
      }
      return true;
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Не удалось выполнить действие');
      return false;
    }
  };

  const handleBulkDeleteChats = async (chatIds: string[]): Promise<boolean> => {
    const unique = [...new Set(chatIds)];
    if (unique.length === 0) return false;
    let deletedCount = 0;
    const removedSet = new Set<string>();
    for (const chatId of unique) {
      const targetDialog =
        dialogsRef.current.find((d) => d.id === chatId) ??
        archivedDialogsRef.current.find((d) => d.id === chatId) ??
        (ephemeralDialog?.id === chatId ? ephemeralDialog : null);
      if (targetDialog?.isSaved) continue;
      try {
        await telegramService.deleteChatHistory(
          chatId,
          false,
          targetDialog ?? undefined
        );
        removedSet.add(chatId);
        deletedCount += 1;
      } catch {
        // continue deleting remaining selected chats
      }
    }
    if (removedSet.size > 0) {
      triggerHaptic('medium');
      setDialogs((prev) => prev.filter((d) => !removedSet.has(d.id)));
      setArchivedDialogs((prev) => prev.filter((d) => !removedSet.has(d.id)));
      setMessagesByChat((prev) => {
        const next = {...prev};
        let changed = false;
        for (const id of removedSet) {
          if (id in next) {
            delete next[id];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      if (ephemeralDialog && removedSet.has(ephemeralDialog.id)) {
        setEphemeralDialog(null);
      }
      if (selectedChatId && removedSet.has(selectedChatId)) {
        setSelectedChatId(null);
      }
      showToast(`Удалено чатов: ${deletedCount}`);
      return true;
    }
    showToast('Не удалось удалить выбранные чаты');
    return false;
  };

  const handleRemoveSavedAccount = async (accountId: string) => {
    const target = accounts.find(
      (a) => a.id === accountId || a.slotId === accountId
    );
    if (!target || target.id === user?.id || switchingAccount) return;
    setSwitchingAccount(true);
    try {
      // Terminates ONLY this account's session in this client (auth.LogOut), never other devices.
      await telegramService.terminateSavedAccountSession(
        target.apiId,
        target.apiHash,
        target.session
      );
      const {accounts: remaining} = removeAccount(target.slotId || target.id);
      setAccounts(remaining);
      showToast('Сессия аккаунта в клиенте завершена');
    } catch {
      showToast('Не удалось удалить аккаунт');
    } finally {
      setSwitchingAccount(false);
    }
  };

  const handleOpenUsername = useCallback(
    async (rawUsername: string) => {
      const clean = rawUsername.replace(/^@/, '').trim();
      if (!clean) return;
      const lower = clean.toLowerCase();
      const existing =
        dialogs.find((d) => d.username?.toLowerCase() === lower) ??
        archivedDialogs.find((d) => d.username?.toLowerCase() === lower);
      if (existing) {
        setProfileTarget(null);
        setSidebarTab('chats');
        await handleSelectChat(existing);
        return;
      }
      try {
        const resolved = await telegramService.openChatByUsername(clean);
        if (resolved) {
          setProfileTarget(null);
          setSidebarTab('chats');
          await handleSelectChat(resolved);
        } else {
          showToast(`Пользователь @${clean} не найден`);
        }
      } catch (err: unknown) {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : `Пользователь @${clean} не найден`;
        showToast(msg);
      }
    },
    [dialogs, archivedDialogs, handleSelectChat, showToast]
  );

  const handleOpenPhone = useCallback((phone: string) => {
    setPhoneActionTarget(phone);
  }, []);

  const handleOpenChatWithEntity = useCallback(
    (
      entity: Api.TypeUser | Api.TypeChat,
      scrollToMsgId?: number,
      botStartPayload?: string
    ) => {
      const dialog = telegramService.registerResolvedEntity(entity);
      if (!dialog) {
        showToast('Не удалось открыть этот чат');
        return;
      }
      const existing =
        dialogs.find((d) => d.id === dialog.id) ??
        archivedDialogs.find((d) => d.id === dialog.id);
      const mergedIsBot = Boolean(existing?.isBot || dialog.isBot);
      const targetDialog: ChatDialog = existing
        ? {
            ...existing,
            isBot: mergedIsBot,
            isUser: mergedIsBot ? false : existing.isUser,
            entity: existing.entity ?? dialog.entity,
          }
        : dialog;
      if (existing && ((!existing.isBot && dialog.isBot) || (!existing.entity && dialog.entity))) {
        const patchDialog = (prev: ChatDialog[]) =>
          prev.map((d) => (d.id === targetDialog.id ? targetDialog : d));
        setDialogs(patchDialog);
        setArchivedDialogs(patchDialog);
      }
      setProfileTarget(null);
      setSidebarTab('chats');
      void handleSelectChat(targetDialog);
      if (targetDialog.isBot && botStartPayload && botStartPayload.trim()) {
        const cleanPayload = botStartPayload.trim();
        void handleStartBot(targetDialog.id, cleanPayload);
      }
      if (scrollToMsgId && scrollToMsgId > 0) {
        setPendingJumpToMessage({
          chatId: targetDialog.id,
          msgId: scrollToMsgId,
          nonce: Date.now() + Math.floor(Math.random() * 1000),
        });
      }
    },
    [dialogs, archivedDialogs, handleSelectChat, handleStartBot, showToast]
  );

  // Глобальный роутер внутренних ссылок Telegram + перехват кликов по <a> и внешних Intent.ACTION_VIEW
  useEffect(() => {
    const runRoute = (url: string) =>
      openTelegramLinkInApp(url, telegramService.getRawClient(), {
        openChatWithEntity: handleOpenChatWithEntity,
        openStickerPackByShortName: async (shortName) => {
          setGlobalStickerSet(new Api.InputStickerSetShortName({shortName}));
        },
        openInvitePreviewModal: (hash, info) => {
          setInvitePreview({hash, info});
        },
        openMiniApp: (params) => {
          setMiniAppTarget(params);
        },
        openStoryByPeerId: async (peerId, storyId, fallbackName) => {
          const client = telegramService.getRawClient();
          if (!client) {
            showToast('Нет подключения к Telegram');
            return;
          }
          const fetched = await fetchStoryById(client, peerId, storyId, fallbackName);
          if (!fetched) {
            showToast('История удалена или недоступна');
            return;
          }
          if (fetched.isActive) {
            const idx = storyPeers.findIndex((p) => p.peerId === fetched.group.peerId);
            if (idx >= 0) {
              setOverrideStory(null);
              setActiveStoryState({peerIndex: idx, storyIndex: fetched.storyIndex});
              return;
            }
          }
          setActiveStoryState(null);
          setOverrideStory({
            group: fetched.group,
            storyIndex: fetched.storyIndex,
            isActive: fetched.isActive,
          });
        },
        showToast,
      });

    const unregister = registerGlobalTelegramLinkHandler(runRoute);
    const unregisterMiniApp = registerGlobalMiniAppHandler((params) => {
      setMiniAppTarget(params);
    });

    const unregisterDeepLink = onDeepLinkOpen((url) => {
      if (!isTelegramInternalUrl(url)) return;
      if (!telegramService.getRawClient()) {
        pendingDeepLinkUrlRef.current = url;
        return;
      }
      void runRoute(url);
    });

    if (user && pendingDeepLinkUrlRef.current && telegramService.getRawClient()) {
      const queuedUrl = pendingDeepLinkUrlRef.current;
      pendingDeepLinkUrlRef.current = null;
      void runRoute(queuedUrl);
    }

    const onDocumentClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute('href') || anchor.href || '';
      if (!href || !isTelegramInternalUrl(href)) return;
      e.preventDefault();
      e.stopPropagation();
      void runRoute(href);
    };

    document.addEventListener('click', onDocumentClick, true);
    return () => {
      document.removeEventListener('click', onDocumentClick, true);
      unregisterDeepLink();
      unregister();
      unregisterMiniApp();
    };
  }, [handleOpenChatWithEntity, showToast, storyPeers, user]);

  const handleConsumePendingJump = useCallback((nonce: number) => {
    setPendingJumpToMessage((prev) => (prev && prev.nonce === nonce ? null : prev));
  }, []);

  const handleShowMessageInChat = useCallback(
    async (peerId: string, messageId: number) => {
      if (!peerId || messageId <= 0) return;
      setProfileTarget(null);
      setSidebarTab('chats');

      const findDialog = () =>
        dialogs.find((d) => d.id === peerId) ??
        archivedDialogs.find((d) => d.id === peerId) ??
        (user?.id && peerId === user.id
          ? dialogs.find((d) => d.isSaved) ?? archivedDialogs.find((d) => d.isSaved)
          : undefined);

      let targetDialog = findDialog();

      if (!targetDialog) {
        const client = telegramService.getRawClient();
        if (client) {
          try {
            const entityArg: unknown = /^-?\d+$/.test(peerId.trim())
              ? bigInt(peerId.trim())
              : peerId;
            const rawEntity = await client.getEntity(
              entityArg as Parameters<typeof client.getEntity>[0]
            );
            const entity = Array.isArray(rawEntity) ? rawEntity[0] : rawEntity;
            if (entity) {
              targetDialog = telegramService.registerResolvedEntity(
                entity as Api.TypeUser | Api.TypeChat
              ) ?? undefined;
            }
          } catch (err) {
            console.warn('[ShowInChat] Failed to resolve entity for peer:', peerId, err);
          }
        }
      }

      if (!targetDialog) {
        showToast('Не удалось открыть чат с этим сообщением');
        return;
      }

      if (selectedChatIdRef.current !== targetDialog.id) {
        await handleSelectChat(targetDialog);
      }

      setPendingJumpToMessage({
        chatId: targetDialog.id,
        msgId: messageId,
        nonce: Date.now() + Math.floor(Math.random() * 1000),
      });
    },
    [dialogs, archivedDialogs, user?.id, handleSelectChat, showToast]
  );

  const handleOpenChatFromProfile = useCallback(
    async (peerId: string, _fallbackTitle?: string, isSelf?: boolean) => {
      if (!peerId) return;
      setProfileTarget(null);
      setActiveStoryState(null);
      setContactsOpen(false);
      setStarsOpen(false);
      setSidebarTab('chats');

      const wantsSaved =
        Boolean(isSelf) || peerId === 'me' || Boolean(user?.id && peerId === user.id);

      const findDialog = () => {
        if (wantsSaved) {
          return (
            dialogsRef.current.find((d) => d.isSaved) ??
            archivedDialogsRef.current.find((d) => d.isSaved) ??
            dialogsRef.current.find((d) => d.id === peerId) ??
            archivedDialogsRef.current.find((d) => d.id === peerId)
          );
        }
        return (
          dialogsRef.current.find((d) => d.id === peerId) ??
          archivedDialogsRef.current.find((d) => d.id === peerId)
        );
      };

      let targetDialog = findDialog();

      if (!targetDialog) {
        const client = telegramService.getRawClient();
        if (client) {
          try {
            const lookupKey = wantsSaved ? 'me' : peerId.trim();
            const entityArg: unknown = /^-?\d+$/.test(lookupKey)
              ? bigInt(lookupKey)
              : lookupKey;
            const rawEntity = await client.getEntity(
              entityArg as Parameters<typeof client.getEntity>[0]
            );
            const entity = Array.isArray(rawEntity) ? rawEntity[0] : rawEntity;
            if (entity) {
              targetDialog =
                telegramService.registerResolvedEntity(
                  entity as Api.TypeUser | Api.TypeChat
                ) ?? undefined;
            }
          } catch (err) {
            console.warn('[OpenChatFromProfile] Failed to resolve entity:', peerId, err);
          }
        }
      }

      if (!targetDialog) {
        showToast('Не удалось открыть чат');
        return;
      }

      void handleSelectChat(targetDialog);
    },
    [user?.id, handleSelectChat, showToast]
  );

  useEffect(() => {
    if (!user?.id) return;
    void preloadPlaylistIntoMemory(user.id);
    const client = telegramService.getRawClient();
    if (!client) return;
    void refreshMyProfileMusicIds(client, user.id);
  }, [user?.id]);

  const handleProfileUpdated = useCallback(
    (updated: {
      firstName: string;
      lastName: string;
      about: string;
      username?: string;
    }) => {
      const currentId = user?.id;
      setUser((prev) =>
        prev
          ? {
              ...prev,
              firstName: updated.firstName,
              lastName: updated.lastName || undefined,
              ...(updated.username !== undefined
                ? {username: updated.username || undefined}
                : {}),
            }
          : prev
      );
      if (currentId) {
        setAccounts(
          patchAccountProfile(currentId, {
            firstName: updated.firstName,
            lastName: updated.lastName,
            ...(updated.username !== undefined
              ? {username: updated.username}
              : {}),
          })
        );
      }
    },
    [user?.id]
  );

  const handleAvatarUpdated = useCallback(
    (dataUrl: string) => {
      const targetKey = activeSlotId || user?.id;
      if (!targetKey) return;
      setAccounts(patchAccountAvatar(targetKey, dataUrl));
    },
    [activeSlotId, user?.id]
  );

  const handleOpenAvatar = useCallback(
    (info: {
      entityId: string;
      title: string;
      imageUrl: string;
      originRect?: AvatarOriginRect;
    }) => {
      setAvatarPreview(info);
    },
    []
  );

  const handleCheckForUpdate = useCallback(
    async (silent = false) => {
      if (!silent && availableUpdateRelease) {
        setUpdateModalRelease(availableUpdateRelease);
        return;
      }
      if (checkingUpdate) return;
      setCheckingUpdate(true);
      try {
        const res = await checkForAppUpdate();
        if (res.status === 'update-available' && res.release) {
          setAvailableUpdateRelease(res.release);
          setUpdateModalRelease(res.release);
        } else if (res.status === 'up-to-date') {
          setAvailableUpdateRelease(null);
          if (!silent) {
            showToast(`Установлена последняя версия Luna v${res.currentVersion}`);
          }
        } else if (!silent) {
          showToast(res.error || 'Не удалось проверить обновления');
        }
      } finally {
        setCheckingUpdate(false);
      }
    },
    [availableUpdateRelease, checkingUpdate, showToast]
  );

  // Автоматическая фоновая проверка обновлений + обработка deep-link / APK intent
  useEffect(() => {
    const upgradeInfo = detectPostUpdateUpgrade();
    if (upgradeInfo.upgraded) {
      window.setTimeout(() => {
        showToast(
          upgradeInfo.previousVersionName
            ? `Lunagram обновлён: v${upgradeInfo.previousVersionName} → v${upgradeInfo.versionName}`
            : `Lunagram обновлён до v${upgradeInfo.versionName}`
        );
      }, 1200);
    }

    const triggerDeepLinkUpdate = async () => {
      setUpdateModalRelease(null);
      setExternalUpdateState({state: 'checking'});
      try {
        const res = await checkForAppUpdate();
        if (res.status === 'update-available' && res.release) {
          setAvailableUpdateRelease(res.release);
          setExternalUpdateState(null);
          setUpdateAutoStartDownload(true);
          setUpdateModalRelease(res.release);
        } else if (res.status === 'up-to-date') {
          setExternalUpdateState(null);
          showToast(`Установлена последняя версия Lunagram v${res.currentVersion}`);
        } else {
          setExternalUpdateState({
            state: 'error',
            error: res.error || 'network_error',
          });
        }
      } catch {
        setExternalUpdateState({state: 'error', error: 'network_error'});
      }
    };

    const onDeepLink = () => {
      void triggerDeepLinkUpdate();
    };

    const onExternalApk = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          state?: 'preparing' | 'ready' | 'error';
          versionName?: string;
          error?: string;
        }>
      ).detail;
      if (!detail?.state) return;
      setUpdateModalRelease(null);
      setUpdateAutoStartDownload(false);
      setExternalUpdateState({
        state: detail.state,
        versionName: detail.versionName,
        error: detail.error,
      });
    };

    window.addEventListener('luna-update-deeplink', onDeepLink);
    window.addEventListener('luna-external-apk-update', onExternalApk);

    const pending = consumePendingUpdateTrigger();
    if (pending) {
      if (pending.type === 'deeplink') {
        void triggerDeepLinkUpdate();
      } else if (pending.type === 'external-apk') {
        setExternalUpdateState({
          state: pending.state || 'preparing',
          versionName: pending.versionName,
          error: pending.error,
        });
      }
    }

    const timer = window.setTimeout(() => {
      void handleCheckForUpdate(true);
    }, 3500);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('luna-update-deeplink', onDeepLink);
      window.removeEventListener('luna-external-apk-update', onExternalApk);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAvatarPhotoShared = useCallback(
    (targetChatId: string, sent: ChatMessage | null) => {
      if (!sent) return;
      rememberLiveMsgKey(sent.chatId, sent.id);
      setMessagesByChat((prev) => {
        const current = prev[targetChatId] ?? [];
        if (current.some((m) => m.id === sent.id)) return prev;
        return {
          ...prev,
          [targetChatId]: [...current, sent].sort(
            (a, b) => a.date - b.date || a.id - b.id
          ),
        };
      });
      promoteDialogPreview(targetChatId, (d) => ({
        ...d,
        lastMessageId: sent.id,
        lastMessageText: getReplySnippet(sent) || 'Фото',
        lastMessageDate: sent.date,
        lastMessageOut: true,
        lastMessageRead: Boolean(
          d.isSaved || (userIdRef.current && targetChatId === userIdRef.current)
        ),
        lastMessageDeleted: false,
      }));
    },
    [promoteDialogPreview, rememberLiveMsgKey]
  );

  const handleForwardMessage = async (
    targetChatId: string,
    msgId: number,
    options?: {dropAuthor?: boolean; dropMediaCaptions?: boolean}
  ): Promise<boolean> => {
    if (!selectedChatId) return false;
    try {
      const forwarded = await telegramService.forwardMessage(
        targetChatId,
        selectedChatId,
        msgId,
        options
      );
      if (forwarded) {
        rememberLiveMsgKey(forwarded.chatId, forwarded.id);
        setMessagesByChat((prev) => {
          const current = prev[targetChatId] ?? [];
          if (current.some((m) => m.id === forwarded.id)) return prev;
          return {
            ...prev,
            [targetChatId]: [...current, forwarded].sort(
              (a, b) => a.date - b.date || a.id - b.id
            ),
          };
        });
        promoteDialogPreview(targetChatId, (d) => ({
          ...d,
          lastMessageId: forwarded.id,
          lastMessageText: getReplySnippet(forwarded),
          lastMessageDate: forwarded.date,
          lastMessageOut: true,
          lastMessageRead: Boolean(d.isSaved || (userIdRef.current && targetChatId === userIdRef.current)),
          lastMessageDeleted: false,
        }));
      }
      const targetTitle =
        dialogs.find((d) => d.id === targetChatId)?.title ||
        archivedDialogs.find((d) => d.id === targetChatId)?.title ||
        'чат';
      showToast(`Переслано в «${targetTitle}»`);
      return true;
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Не удалось переслать сообщение');
      return false;
    }
  };

  const pluralizeForwardChats = (count: number): string => {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return `${count} чат`;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
      return `${count} чата`;
    }
    return `${count} чатов`;
  };

  const handleForwardMessageMultiple = async (
    targetChatIds: string[],
    msgId: number,
    options?: {dropAuthor?: boolean; dropMediaCaptions?: boolean}
  ): Promise<boolean> => {
    if (!selectedChatId || targetChatIds.length === 0) return false;
    const results = await Promise.allSettled(
      targetChatIds.map(async (targetChatId) => {
        const forwarded = await telegramService.forwardMessage(
          targetChatId,
          selectedChatId,
          msgId,
          options
        );
        return {targetChatId, forwarded};
      })
    );
    let successCount = 0;
    let lastSuccessId = '';
    for (const r of results) {
      if (r.status !== 'fulfilled') continue;
      successCount += 1;
      const {targetChatId, forwarded} = r.value;
      lastSuccessId = targetChatId;
      if (forwarded) {
        rememberLiveMsgKey(forwarded.chatId, forwarded.id);
        setMessagesByChat((prev) => {
          const current = prev[targetChatId] ?? [];
          if (current.some((m) => m.id === forwarded.id)) return prev;
          return {
            ...prev,
            [targetChatId]: [...current, forwarded].sort(
              (a, b) => a.date - b.date || a.id - b.id
            ),
          };
        });
        promoteDialogPreview(targetChatId, (d) => ({
          ...d,
          lastMessageId: forwarded.id,
          lastMessageText: getReplySnippet(forwarded),
          lastMessageDate: forwarded.date,
          lastMessageOut: true,
          lastMessageRead: Boolean(
            d.isSaved || (userIdRef.current && targetChatId === userIdRef.current)
          ),
          lastMessageDeleted: false,
        }));
      }
    }
    if (successCount === 0) {
      const firstErr = results.find(
        (r): r is PromiseRejectedResult => r.status === 'rejected'
      );
      showToast(
        firstErr?.reason instanceof Error
          ? firstErr.reason.message
          : 'Не удалось переслать сообщение'
      );
      return false;
    }
    if (successCount === 1) {
      const targetTitle =
        dialogsRef.current.find((d) => d.id === lastSuccessId)?.title ||
        archivedDialogsRef.current.find((d) => d.id === lastSuccessId)?.title ||
        (userIdRef.current && lastSuccessId === userIdRef.current
          ? 'Избранное'
          : 'чат');
      showToast(`Переслано в «${targetTitle}»`);
    } else {
      showToast(`Переслано в ${pluralizeForwardChats(successCount)}`);
    }
    return true;
  };

  const handleForwardMessagesMultiple = async (
    targetChatIds: string[],
    msgIds: number[],
    options?: {dropAuthor?: boolean; dropMediaCaptions?: boolean}
  ): Promise<boolean> => {
    if (!selectedChatId || targetChatIds.length === 0 || msgIds.length === 0) return false;
    const results = await Promise.allSettled(
      targetChatIds.map(async (targetChatId) => {
        const forwardedList = await telegramService.forwardMessages(
          targetChatId,
          selectedChatId,
          msgIds,
          options
        );
        return {targetChatId, forwardedList};
      })
    );
    let successCount = 0;
    let lastSuccessId = '';
    for (const r of results) {
      if (r.status !== 'fulfilled') continue;
      successCount += 1;
      const {targetChatId, forwardedList} = r.value;
      lastSuccessId = targetChatId;
      if (forwardedList.length > 0) {
        for (const forwarded of forwardedList) {
          rememberLiveMsgKey(forwarded.chatId, forwarded.id);
        }
        setMessagesByChat((prev) => {
          const current = prev[targetChatId] ?? [];
          const existingIds = new Set(current.map((m) => m.id));
          const fresh = forwardedList.filter((m) => !existingIds.has(m.id));
          if (fresh.length === 0) return prev;
          return {
            ...prev,
            [targetChatId]: [...current, ...fresh].sort(
              (a, b) => a.date - b.date || a.id - b.id
            ),
          };
        });
        const latest = forwardedList[forwardedList.length - 1];
        promoteDialogPreview(targetChatId, (d) => ({
          ...d,
          lastMessageId: latest.id,
          lastMessageText: getReplySnippet(latest),
          lastMessageDate: latest.date,
          lastMessageOut: true,
          lastMessageRead: Boolean(
            d.isSaved || (userIdRef.current && targetChatId === userIdRef.current)
          ),
          lastMessageDeleted: false,
        }));
      }
    }
    if (successCount === 0) {
      const firstErr = results.find(
        (r): r is PromiseRejectedResult => r.status === 'rejected'
      );
      showToast(
        firstErr?.reason instanceof Error
          ? firstErr.reason.message
          : 'Не удалось переслать сообщения'
      );
      return false;
    }
    if (successCount === 1) {
      const targetTitle =
        dialogsRef.current.find((d) => d.id === lastSuccessId)?.title ||
        archivedDialogsRef.current.find((d) => d.id === lastSuccessId)?.title ||
        (userIdRef.current && lastSuccessId === userIdRef.current
          ? 'Избранное'
          : 'чат');
      showToast(`Переслано (${msgIds.length}) в «${targetTitle}»`);
    } else {
      showToast(`Переслано (${msgIds.length}) в ${pluralizeForwardChats(successCount)}`);
    }
    return true;
  };

  const handleOpenForwardProfileTrack = useCallback(
    (track: ProfileTrackItem) => {
      if (!track.sourceChatId || !track.msgId || track.msgId <= 0) {
        showToast('Пересылка доступна для треков из чатов или Избранного');
        return;
      }
      setForwardTrackTarget({
        sourceChatId: track.sourceChatId,
        msgId: track.msgId,
        title: track.performer ? `${track.performer} — ${track.title}` : track.title,
      });
    },
    [showToast]
  );

  const handleOpenForwardPlaylistItem = useCallback(
    (item: MusicPlaylistItem) => {
      const sourceChatId = item.message?.chatId || item.profileTrack?.sourceChatId;
      const msgId = item.message?.id || item.profileTrack?.msgId;
      if (!sourceChatId || !msgId || msgId <= 0) {
        showToast('Пересылка доступна для треков из чатов или Избранного');
        return;
      }
      setForwardTrackTarget({
        sourceChatId,
        msgId,
        title: item.performer ? `${item.performer} — ${item.title}` : item.title,
      });
    },
    [showToast]
  );

  const handleOpenForwardSharedMedia = useCallback(
    (sourceChatId: string, msgId: number, label?: string) => {
      if (!sourceChatId || !msgId || msgId <= 0) {
        showToast('Не удалось определить сообщение для пересылки');
        return;
      }
      setForwardTrackTarget({
        sourceChatId,
        msgId,
        title: label || 'Медиафайл',
        modalTitle: 'Переслать',
        toastLabel: 'Сообщение',
      });
    },
    [showToast]
  );

  const handleConfirmForwardTrack = useCallback(
    async (targetChatIds: string[]) => {
      if (!forwardTrackTarget || targetChatIds.length === 0) return;
      try {
        if (forwardTrackTarget.story) {
          const client = telegramService.getRawClient();
          if (!client) {
            throw new Error('Нет подключения к Telegram');
          }
          const {group, storyId} = forwardTrackTarget.story;
          const results = await Promise.allSettled(
            targetChatIds.map(async (targetChatId) => {
              const res = await forwardStoryToChat(client, group, storyId, targetChatId);
              if (res.mode === 'link') {
                const sent = await telegramService.sendMessage(targetChatId, res.link);
                return {targetChatId, sent, mode: 'link' as const};
              }
              return {targetChatId, sent: null, mode: 'media' as const};
            })
          );

          let successCount = 0;
          let lastSuccessId = '';
          let usedLinkFallback = false;
          for (const r of results) {
            if (r.status !== 'fulfilled') continue;
            successCount += 1;
            lastSuccessId = r.value.targetChatId;
            if (r.value.mode === 'link') {
              usedLinkFallback = true;
            }
            const sentMsg = r.value.sent;
            if (sentMsg) {
              rememberLiveMsgKey(sentMsg.chatId, sentMsg.id);
              setMessagesByChat((prev) => {
                const current = prev[r.value.targetChatId] ?? [];
                if (current.some((m) => m.id === sentMsg.id)) return prev;
                return {
                  ...prev,
                  [r.value.targetChatId]: [...current, sentMsg].sort(
                    (a, b) => a.date - b.date || a.id - b.id
                  ),
                };
              });
              promoteDialogPreview(r.value.targetChatId, (d) => ({
                ...d,
                lastMessageId: sentMsg.id,
                lastMessageText: sentMsg.text || 'История',
                lastMessageDate: sentMsg.date,
                lastMessageOut: true,
                lastMessageRead: Boolean(
                  d.isSaved ||
                    (userIdRef.current && r.value.targetChatId === userIdRef.current)
                ),
                lastMessageDeleted: false,
              }));
            }
          }

          if (successCount === 0) {
            const firstErr = results.find(
              (r): r is PromiseRejectedResult => r.status === 'rejected'
            );
            throw firstErr?.reason instanceof Error
              ? firstErr.reason
              : new Error('Не удалось переслать историю');
          }

          if (successCount === 1) {
            const targetTitle =
              dialogsRef.current.find((d) => d.id === lastSuccessId)?.title ||
              archivedDialogsRef.current.find((d) => d.id === lastSuccessId)
                ?.title ||
              (userIdRef.current && lastSuccessId === userIdRef.current
                ? 'Избранное'
                : 'чат');
            showToast(
              usedLinkFallback
                ? `Ссылка на историю отправлена в «${targetTitle}»`
                : `История переслана в «${targetTitle}»`
            );
          } else {
            const chatsLabel = pluralizeForwardChats(successCount);
            showToast(
              usedLinkFallback
                ? `Ссылка на историю отправлена в ${chatsLabel}`
                : `История переслана в ${chatsLabel}`
            );
          }
          setForwardTrackTarget(null);
          return;
        }

        let preparedPhotoFile: File | null = null;
        if (forwardTrackTarget.photoUrl) {
          const res = await fetch(forwardTrackTarget.photoUrl);
          if (!res.ok) {
            throw new Error('Не удалось подготовить обложку для отправки');
          }
          const blob = await res.blob();
          const mime =
            blob.type && blob.type.startsWith('image/') ? blob.type : 'image/jpeg';
          const ext = mime.includes('png')
            ? 'png'
            : mime.includes('webp')
              ? 'webp'
              : 'jpg';
          const baseName = (forwardTrackTarget.photoFileName || 'cover')
            .replace(/[\\/:*?"<>|]+/g, '_')
            .trim()
            .slice(0, 48);
          preparedPhotoFile = new File([blob], `${baseName || 'cover'}.${ext}`, {
            type: mime,
          });
        } else if (!forwardTrackTarget.sourceChatId || !forwardTrackTarget.msgId) {
          throw new Error('Не удалось определить объект для пересылки');
        }

        const results = await Promise.allSettled(
          targetChatIds.map(async (targetChatId) => {
            const forwarded = preparedPhotoFile
              ? await telegramService.sendPhoto(targetChatId, preparedPhotoFile, '')
              : await telegramService.forwardMessage(
                  targetChatId,
                  forwardTrackTarget.sourceChatId!,
                  forwardTrackTarget.msgId!
                );
            return {targetChatId, forwarded};
          })
        );

        let successCount = 0;
        let lastSuccessId = '';
        for (const r of results) {
          if (r.status !== 'fulfilled') continue;
          successCount += 1;
          const {targetChatId, forwarded} = r.value;
          lastSuccessId = targetChatId;
          if (forwarded) {
            rememberLiveMsgKey(forwarded.chatId, forwarded.id);
            setMessagesByChat((prev) => {
              const current = prev[targetChatId] ?? [];
              if (current.some((m) => m.id === forwarded.id)) return prev;
              return {
                ...prev,
                [targetChatId]: [...current, forwarded].sort(
                  (a, b) => a.date - b.date || a.id - b.id
                ),
              };
            });
            promoteDialogPreview(targetChatId, (d) => ({
              ...d,
              lastMessageId: forwarded.id,
              lastMessageText: forwardTrackTarget.photoUrl
                ? '📷 Фотография'
                : forwarded.media?.fileName ||
                  forwardTrackTarget.title ||
                  'Аудиозапись',
              lastMessageDate: forwarded.date,
              lastMessageOut: true,
              lastMessageRead: Boolean(
                d.isSaved ||
                  (userIdRef.current && targetChatId === userIdRef.current)
              ),
              lastMessageDeleted: false,
            }));
          }
        }

        if (successCount === 0) {
          const firstErr = results.find(
            (r): r is PromiseRejectedResult => r.status === 'rejected'
          );
          throw firstErr?.reason instanceof Error
            ? firstErr.reason
            : new Error('Не удалось переслать');
        }

        if (successCount === 1) {
          const targetTitle =
            dialogsRef.current.find((d) => d.id === lastSuccessId)?.title ||
            archivedDialogsRef.current.find((d) => d.id === lastSuccessId)
              ?.title ||
            (userIdRef.current && lastSuccessId === userIdRef.current
              ? 'Избранное'
              : 'чат');
          const toastMsg = forwardTrackTarget.photoUrl
            ? `Обложка отправлена в «${targetTitle}»`
            : forwardTrackTarget.toastLabel === 'Сообщение'
              ? `Сообщение переслано в «${targetTitle}»`
              : `Трек переслан в «${targetTitle}»`;
          showToast(toastMsg);
        } else {
          const chatsLabel = pluralizeForwardChats(successCount);
          const toastMsg = forwardTrackTarget.photoUrl
            ? `Обложка отправлена в ${chatsLabel}`
            : forwardTrackTarget.toastLabel === 'Сообщение'
              ? `Сообщение переслано в ${chatsLabel}`
              : `Трек переслан в ${chatsLabel}`;
          showToast(toastMsg);
        }
        setForwardTrackTarget(null);
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : 'Не удалось переслать');
      }
    },
    [forwardTrackTarget, promoteDialogPreview, showToast, rememberLiveMsgKey]
  );

  const handleOpenSavedMessages = useCallback(() => {
    if (!user) return;
    const existing =
      dialogsRef.current.find((d) => d.isSaved || d.id === user.id) ??
      archivedDialogsRef.current.find((d) => d.isSaved || d.id === user.id);
    const savedDialog: ChatDialog = existing ?? {
      id: user.id,
      peerKey: `user:${user.id}`,
      title: 'Избранное',
      username: user.username,
      isUser: true,
      isContact: false,
      isBot: false,
      isGroup: false,
      isChannel: false,
      isSaved: true,
      isPinned: false,
      isArchived: false,
      folderId: 0,
      unreadMark: false,
      unreadCount: 0,
      unreadMentionsCount: 0,
      lastMessageText: 'Облачное хранилище',
      lastMessageDate: Math.floor(Date.now() / 1000),
      lastMessageOut: true,
      lastMessageRead: true,
    };
    setSidebarTab('chats');
    setArchiveView(false);
    setEphemeralDialog(existing ? null : savedDialog);
    void handleSelectChat(savedDialog);
  }, [user, handleSelectChat]);

  const handleSaveToFavorites = useCallback(
    async (msg: ChatMessage) => {
      try {
        const forwarded = await telegramService.forwardToSavedMessages(msg.chatId, msg.id);
        const savedId = forwarded?.chatId ?? user?.id;
        if (forwarded && savedId) {
          rememberLiveMsgKey(savedId, forwarded.id);
          setMessagesByChat((prev) => {
            const current = prev[savedId] ?? [];
            if (current.some((m) => m.id === forwarded.id)) return prev;
            return {
              ...prev,
              [savedId]: [...current, forwarded].sort(
                (a, b) => a.date - b.date || a.id - b.id
              ),
            };
          });
          promoteDialogPreview(savedId, (d) => ({
            ...d,
            lastMessageText:
              forwarded.text || forwarded.media?.fileName || 'Пересланное сообщение',
            lastMessageDate: forwarded.date,
            lastMessageOut: true,
            lastMessageRead: true,
            lastMessageDeleted: false,
          }));
        }
        showToast('Переслано в Избранное', {
          actionLabel: 'Открыть',
          onAction: () => {
            setToast(null);
            handleOpenSavedMessages();
          },
        });
      } catch (err: unknown) {
        showToast(
          err instanceof Error ? err.message : 'Не удалось сохранить в Избранное'
        );
      }
    },
    [user?.id, handleOpenSavedMessages, promoteDialogPreview, rememberLiveMsgKey, showToast]
  );

  const handleJoinChannel = async (dialog: ChatDialog) => {
    if (joiningChannel) return;
    setJoiningChannel(true);
    try {
      await telegramService.joinChannel(dialog.id);
      setEphemeralDialog((prev) =>
        prev && prev.id === dialog.id ? {...prev, isLeft: false, isGlobalResult: false} : prev
      );
      await loadDialogsList();
      showToast(dialog.isChannel ? 'Вы подписались на канал' : 'Вы вступили в группу');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Не удалось подписаться');
    } finally {
      setJoiningChannel(false);
    }
  };

  const handleCancelUpload = useCallback((msg: ChatMessage) => {
    uploadCancelledIdsRef.current.add(msg.id);
    const controller = uploadAbortControllersRef.current.get(msg.id);
    if (controller) {
      controller.abort();
      uploadAbortControllersRef.current.delete(msg.id);
    }
    setMessagesByChat((prev) => {
      const current = prev[msg.chatId];
      if (!current) return prev;
      return {
        ...prev,
        [msg.chatId]: current.filter((m) => m.id !== msg.id),
      };
    });
    if (msg.localPreviewUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(msg.localPreviewUrl);
    }
    showToast('Отправка отменена');
  }, [showToast]);

  const handleSendFile = async (
    file: File,
    caption: string,
    replyToMsgId?: number,
    forceDocument = false
  ) => {
    const targetChatId = selectedChatId;
    if (!targetChatId) return;

    const isImg = !forceDocument && file.type.startsWith('image/');
    const isVid =
      !forceDocument &&
      (file.type.startsWith('video/') ||
        /\.(mp4|mov|webm|m4v|mkv|avi|3gp)$/i.test(file.name));
    const previewUrl =
      isImg || isVid ? URL.createObjectURL(file) : undefined;

    uploadSeqRef.current += 1;
    const tempId = -Date.now() - uploadSeqRef.current;
    const abortController = new AbortController();
    uploadAbortControllersRef.current.set(tempId, abortController);

    const optimisticMsg: ChatMessage = {
      id: tempId,
      chatId: targetChatId,
      text: caption,
      date: Math.floor(Date.now() / 1000),
      out: true,
      replyToMsgId,
      isRead: false,
      media: {
        type: isImg ? 'photo' : isVid ? 'video' : 'document',
        fileName: file.name || (isImg ? 'photo.jpg' : isVid ? 'video.mp4' : 'file'),
        mimeType: file.type || (isImg ? 'image/jpeg' : isVid ? 'video/mp4' : 'application/octet-stream'),
        size: file.size,
        isImage: isImg || undefined,
      },
      localPreviewUrl: previewUrl,
      uploadProgress: 0,
    };

    setMessagesByChat((prev) => ({
      ...prev,
      [targetChatId]: [...(prev[targetChatId] ?? []), optimisticMsg],
    }));

    const updateProgress = (pct: number) => {
      if (uploadCancelledIdsRef.current.has(tempId)) return;
      setMessagesByChat((prev) => {
        const current = prev[targetChatId];
        if (!current) return prev;
        return {
          ...prev,
          [targetChatId]: current.map((m) =>
            m.id === tempId ? {...m, uploadProgress: pct} : m
          ),
        };
      });
    };

    try {
      const sent = await telegramService.sendFile(
        targetChatId,
        file,
        caption,
        replyToMsgId,
        updateProgress,
        forceDocument,
        abortController.signal
      );
      if (uploadCancelledIdsRef.current.has(tempId)) {
        if (previewUrl?.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
        return;
      }
      if (sent) {
        rememberLiveMsgKey(sent.chatId, sent.id);
        const enrichedSent: ChatMessage = {
          ...sent,
          localPreviewUrl: previewUrl,
          uploadProgress: undefined,
        };
        setMessagesByChat((prev) => {
          const current = prev[targetChatId] ?? [];
          const withoutTemp = current.filter((m) => m.id !== tempId);
          if (withoutTemp.some((m) => m.id === sent.id)) {
            return {
              ...prev,
              [targetChatId]: withoutTemp.map((m) =>
                m.id === sent.id
                  ? {
                      ...m,
                      localPreviewUrl: m.localPreviewUrl || previewUrl,
                      uploadProgress: undefined,
                    }
                  : m
              ),
            };
          }
          return {...prev, [targetChatId]: [...withoutTemp, enrichedSent]};
        });
        promoteDialogPreview(targetChatId, (d) => ({
          ...d,
          lastMessageId: sent.id,
          lastMessageText: caption || sent.media?.fileName || 'Файл',
          lastMessageDate: sent.date,
          lastMessageOut: true,
          lastMessageRead: Boolean(d.isSaved || (userIdRef.current && targetChatId === userIdRef.current)),
          lastMessageDeleted: false,
        }));
        showToast(isImg ? 'Фото отправлено' : isVid ? 'Видео отправлено' : 'Файл отправлен');
        return;
      }

      setMessagesByChat((prev) => ({
        ...prev,
        [targetChatId]: (prev[targetChatId] ?? []).filter((m) => m.id !== tempId),
      }));
      if (previewUrl?.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
      showToast('Не удалось отправить файл');
    } catch (err: unknown) {
      setMessagesByChat((prev) => ({
        ...prev,
        [targetChatId]: (prev[targetChatId] ?? []).filter((m) => m.id !== tempId),
      }));
      if (previewUrl?.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
      if (uploadCancelledIdsRef.current.has(tempId) || isUploadCancelledError(err)) {
        return;
      }
      showToast(err instanceof Error && err.message ? err.message : 'Ошибка отправки файла');
    } finally {
      uploadAbortControllersRef.current.delete(tempId);
      uploadCancelledIdsRef.current.delete(tempId);
    }
  };

  const handleSendPhoto = async (
    file: File,
    caption: string,
    replyToMsgId: number | undefined,
    previewUrl: string,
    onProgress: (progress: number) => void
  ): Promise<boolean> => {
    const targetChatId = selectedChatId;
    if (!targetChatId) return false;

    uploadSeqRef.current += 1;
    const tempId = -Date.now() - uploadSeqRef.current;
    const abortController = new AbortController();
    uploadAbortControllersRef.current.set(tempId, abortController);

    const optimisticMsg: ChatMessage = {
      id: tempId,
      chatId: targetChatId,
      text: caption,
      date: Math.floor(Date.now() / 1000),
      out: true,
      replyToMsgId,
      isRead: false,
      media: {
        type: 'photo',
        fileName: file.name || 'photo.jpg',
        mimeType: file.type || 'image/jpeg',
        size: file.size,
        isImage: true,
      },
      localPreviewUrl: previewUrl,
      uploadProgress: 0,
    };

    setMessagesByChat((prev) => ({
      ...prev,
      [targetChatId]: [...(prev[targetChatId] ?? []), optimisticMsg],
    }));

    const updateProgress = (pct: number) => {
      if (uploadCancelledIdsRef.current.has(tempId)) return;
      onProgress(pct);
      setMessagesByChat((prev) => {
        const current = prev[targetChatId];
        if (!current) return prev;
        return {
          ...prev,
          [targetChatId]: current.map((m) =>
            m.id === tempId ? {...m, uploadProgress: pct} : m
          ),
        };
      });
    };

    try {
      const sent = await telegramService.sendPhoto(
        targetChatId,
        file,
        caption,
        replyToMsgId,
        updateProgress,
        abortController.signal
      );
      if (uploadCancelledIdsRef.current.has(tempId)) {
        if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
        return false;
      }
      if (sent) {
        rememberLiveMsgKey(sent.chatId, sent.id);
        const enrichedSent: ChatMessage = {
          ...sent,
          localPreviewUrl: previewUrl,
          uploadProgress: undefined,
        };
        setMessagesByChat((prev) => {
          const current = prev[targetChatId] ?? [];
          const withoutTemp = current.filter((m) => m.id !== tempId);
          if (withoutTemp.some((m) => m.id === sent.id)) {
            return {
              ...prev,
              [targetChatId]: withoutTemp.map((m) =>
                m.id === sent.id
                  ? {...m, localPreviewUrl: m.localPreviewUrl || previewUrl, uploadProgress: undefined}
                  : m
              ),
            };
          }
          return {...prev, [targetChatId]: [...withoutTemp, enrichedSent]};
        });
        promoteDialogPreview(targetChatId, (d) => ({
          ...d,
          lastMessageId: sent.id,
          lastMessageText: caption || 'Фото',
          lastMessageDate: sent.date,
          lastMessageOut: true,
          lastMessageRead: Boolean(d.isSaved || (userIdRef.current && targetChatId === userIdRef.current)),
          lastMessageDeleted: false,
        }));
        return true;
      }

      setMessagesByChat((prev) => ({
        ...prev,
        [targetChatId]: (prev[targetChatId] ?? []).filter((m) => m.id !== tempId),
      }));
      if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
      showToast('Не удалось отправить фото');
      return false;
    } catch (err: unknown) {
      setMessagesByChat((prev) => ({
        ...prev,
        [targetChatId]: (prev[targetChatId] ?? []).filter((m) => m.id !== tempId),
      }));
      if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
      if (uploadCancelledIdsRef.current.has(tempId) || isUploadCancelledError(err)) {
        return false;
      }
      showToast(err instanceof Error && err.message ? err.message : 'Ошибка отправки фото');
      return false;
    } finally {
      uploadAbortControllersRef.current.delete(tempId);
      uploadCancelledIdsRef.current.delete(tempId);
    }
  };

  const handleSendMediaAlbum = async (
    files: File[],
    caption: string,
    replyToMsgId: number | undefined,
    previewUrls: string[],
    onProgress: (progress: number) => void
  ): Promise<boolean> => {
    const targetChatId = selectedChatId;
    if (!targetChatId || files.length === 0) return false;
    if (files.length === 1) {
      return handleSendPhoto(files[0], caption, replyToMsgId, previewUrls[0], onProgress);
    }

    // Telegram limits a single album to 10 items
    const chunkSize = 10;
    let allOk = true;
    for (let offset = 0; offset < files.length; offset += chunkSize) {
      const chunkFiles = files.slice(offset, offset + chunkSize);
      const chunkPreviews = previewUrls.slice(offset, offset + chunkSize);
      const chunkCaption = offset === 0 ? caption : '';
      const chunkReply = offset === 0 ? replyToMsgId : undefined;

      uploadSeqRef.current += 1;
      const syntheticGroupId = `local_album_${Date.now()}_${uploadSeqRef.current}`;
      const tempIds = chunkFiles.map((_, idx) => -Date.now() - uploadSeqRef.current * 100 - idx);
      const abortController = new AbortController();
      for (const tid of tempIds) {
        uploadAbortControllersRef.current.set(tid, abortController);
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const optimisticMsgs: ChatMessage[] = chunkFiles.map((file, idx) => ({
        id: tempIds[idx],
        chatId: targetChatId,
        text: idx === 0 ? chunkCaption : '',
        date: nowSec,
        out: true,
        replyToMsgId: idx === 0 ? chunkReply : undefined,
        isRead: false,
        media: {
          type: 'photo',
          fileName: file.name || `photo_${idx + 1}.jpg`,
          mimeType: file.type || 'image/jpeg',
          size: file.size,
          isImage: true,
        },
        localPreviewUrl: chunkPreviews[idx],
        uploadProgress: 0,
        rawMessage: {groupedId: syntheticGroupId} as unknown as ChatMessage['rawMessage'],
      }));

      setMessagesByChat((prev) => ({
        ...prev,
        [targetChatId]: [...(prev[targetChatId] ?? []), ...optimisticMsgs],
      }));

      const updateProgress = (pct: number) => {
        if (tempIds.some((tid) => uploadCancelledIdsRef.current.has(tid))) return;
        onProgress(pct);
        setMessagesByChat((prev) => {
          const current = prev[targetChatId];
          if (!current) return prev;
          const idSet = new Set(tempIds);
          return {
            ...prev,
            [targetChatId]: current.map((m) =>
              idSet.has(m.id) ? {...m, uploadProgress: pct} : m
            ),
          };
        });
      };

      try {
        const sentList = await telegramService.sendMediaAlbum(
          targetChatId,
          chunkFiles,
          chunkCaption,
          chunkReply,
          updateProgress,
          abortController.signal
        );
        const tempSet = new Set(tempIds);
        if (sentList.length > 0) {
          const enriched = sentList.map((s, idx) => {
            rememberLiveMsgKey(s.chatId, s.id);
            return {
              ...s,
              localPreviewUrl: chunkPreviews[idx] || s.localPreviewUrl,
              uploadProgress: undefined,
            };
          });
          const enrichedIds = new Set(enriched.map((e) => e.id));
          setMessagesByChat((prev) => {
            const current = prev[targetChatId] ?? [];
            const withoutTemp = current.filter(
              (m) => !tempSet.has(m.id) && !enrichedIds.has(m.id)
            );
            return {
              ...prev,
              [targetChatId]: [...withoutTemp, ...enriched].sort((a, b) => a.id - b.id),
            };
          });
          const lastSent = enriched[enriched.length - 1];
          promoteDialogPreview(targetChatId, (d) => ({
            ...d,
            lastMessageId: lastSent.id,
            lastMessageText: chunkCaption || `Альбом (${enriched.length} фото)`,
            lastMessageDate: lastSent.date,
            lastMessageOut: true,
            lastMessageRead: Boolean(
              d.isSaved || (userIdRef.current && targetChatId === userIdRef.current)
            ),
            lastMessageDeleted: false,
          }));
        } else {
          allOk = false;
          setMessagesByChat((prev) => ({
            ...prev,
            [targetChatId]: (prev[targetChatId] ?? []).filter((m) => !tempSet.has(m.id)),
          }));
          for (const url of chunkPreviews) {
            if (url.startsWith('blob:')) URL.revokeObjectURL(url);
          }
          showToast('Не удалось отправить альбом');
        }
      } catch (err: unknown) {
        allOk = false;
        const tempSet = new Set(tempIds);
        setMessagesByChat((prev) => ({
          ...prev,
          [targetChatId]: (prev[targetChatId] ?? []).filter((m) => !tempSet.has(m.id)),
        }));
        for (const url of chunkPreviews) {
          if (url.startsWith('blob:')) URL.revokeObjectURL(url);
        }
        if (!isUploadCancelledError(err)) {
          showToast(err instanceof Error && err.message ? err.message : 'Ошибка отправки альбома');
        }
      } finally {
        for (const tid of tempIds) {
          uploadAbortControllersRef.current.delete(tid);
          uploadCancelledIdsRef.current.delete(tid);
        }
      }
    }
    return allOk;
  };

  const handleSendVideo = async (
    file: File,
    caption: string,
    replyToMsgId: number | undefined,
    previewUrl: string,
    onProgress: (progress: number) => void
  ): Promise<boolean> => {
    const targetChatId = selectedChatId;
    if (!targetChatId) return false;

    uploadSeqRef.current += 1;
    const tempId = -Date.now() - uploadSeqRef.current;
    const abortController = new AbortController();
    uploadAbortControllersRef.current.set(tempId, abortController);

    const optimisticMsg: ChatMessage = {
      id: tempId,
      chatId: targetChatId,
      text: caption,
      date: Math.floor(Date.now() / 1000),
      out: true,
      replyToMsgId,
      isRead: false,
      media: {
        type: 'video',
        fileName: file.name || 'video.mp4',
        mimeType: file.type || 'video/mp4',
        size: file.size,
      },
      localPreviewUrl: previewUrl,
      uploadProgress: 0,
    };

    setMessagesByChat((prev) => ({
      ...prev,
      [targetChatId]: [...(prev[targetChatId] ?? []), optimisticMsg],
    }));

    const updateProgress = (pct: number) => {
      if (uploadCancelledIdsRef.current.has(tempId)) return;
      onProgress(pct);
      setMessagesByChat((prev) => {
        const current = prev[targetChatId];
        if (!current) return prev;
        return {
          ...prev,
          [targetChatId]: current.map((m) =>
            m.id === tempId ? {...m, uploadProgress: pct} : m
          ),
        };
      });
    };

    try {
      const sent = await telegramService.sendVideo(
        targetChatId,
        file,
        caption,
        replyToMsgId,
        updateProgress,
        abortController.signal
      );
      if (uploadCancelledIdsRef.current.has(tempId)) {
        if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
        return false;
      }
      if (sent) {
        rememberLiveMsgKey(sent.chatId, sent.id);
        const enrichedSent: ChatMessage = {
          ...sent,
          localPreviewUrl: previewUrl,
          uploadProgress: undefined,
        };
        setMessagesByChat((prev) => {
          const current = prev[targetChatId] ?? [];
          const withoutTemp = current.filter((m) => m.id !== tempId);
          if (withoutTemp.some((m) => m.id === sent.id)) {
            return {
              ...prev,
              [targetChatId]: withoutTemp.map((m) =>
                m.id === sent.id
                  ? {...m, localPreviewUrl: m.localPreviewUrl || previewUrl, uploadProgress: undefined}
                  : m
              ),
            };
          }
          return {...prev, [targetChatId]: [...withoutTemp, enrichedSent]};
        });
        promoteDialogPreview(targetChatId, (d) => ({
          ...d,
          lastMessageId: sent.id,
          lastMessageText: caption || 'Видео',
          lastMessageDate: sent.date,
          lastMessageOut: true,
          lastMessageRead: Boolean(d.isSaved || (userIdRef.current && targetChatId === userIdRef.current)),
          lastMessageDeleted: false,
        }));
        return true;
      }

      setMessagesByChat((prev) => ({
        ...prev,
        [targetChatId]: (prev[targetChatId] ?? []).filter((m) => m.id !== tempId),
      }));
      if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
      showToast('Не удалось отправить видео');
      return false;
    } catch (err: unknown) {
      setMessagesByChat((prev) => ({
        ...prev,
        [targetChatId]: (prev[targetChatId] ?? []).filter((m) => m.id !== tempId),
      }));
      if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
      if (uploadCancelledIdsRef.current.has(tempId) || isUploadCancelledError(err)) {
        return false;
      }
      showToast(err instanceof Error && err.message ? err.message : 'Ошибка отправки видео');
      return false;
    } finally {
      uploadAbortControllersRef.current.delete(tempId);
      uploadCancelledIdsRef.current.delete(tempId);
    }
  };

  const handleSendRoundVideo = async (
    file: File,
    duration: number,
    thumbFile: File | undefined,
    replyToMsgId: number | undefined
  ): Promise<boolean> => {
    const targetChatId = selectedChatId;
    if (!targetChatId) return false;

    const previewUrl = URL.createObjectURL(file);
    uploadSeqRef.current += 1;
    const tempId = -Date.now() - uploadSeqRef.current;
    const abortController = new AbortController();
    uploadAbortControllersRef.current.set(tempId, abortController);

    const optimisticMsg: ChatMessage = {
      id: tempId,
      chatId: targetChatId,
      text: '',
      date: Math.floor(Date.now() / 1000),
      out: true,
      replyToMsgId,
      isRead: false,
      media: {
        type: 'video',
        isRound: true,
        duration: Math.max(1, Math.round(duration)),
        fileName: file.name || 'round.mp4',
        mimeType: file.type || 'video/mp4',
        size: file.size,
      },
      localPreviewUrl: previewUrl,
      uploadProgress: 0,
    };

    setMessagesByChat((prev) => ({
      ...prev,
      [targetChatId]: [...(prev[targetChatId] ?? []), optimisticMsg],
    }));

    const updateProgress = (pct: number) => {
      if (uploadCancelledIdsRef.current.has(tempId)) return;
      setMessagesByChat((prev) => {
        const current = prev[targetChatId];
        if (!current) return prev;
        return {
          ...prev,
          [targetChatId]: current.map((m) =>
            m.id === tempId ? {...m, uploadProgress: pct} : m
          ),
        };
      });
    };

    try {
      const sent = await telegramService.sendRoundVideo(
        targetChatId,
        file,
        duration,
        thumbFile,
        replyToMsgId,
        updateProgress,
        abortController.signal
      );
      if (uploadCancelledIdsRef.current.has(tempId)) {
        if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
        return false;
      }
      if (sent) {
        rememberLiveMsgKey(sent.chatId, sent.id);
        const enrichedSent: ChatMessage = {
          ...sent,
          media: sent.media ? {...sent.media, isRound: true} : sent.media,
          localPreviewUrl: previewUrl,
          uploadProgress: undefined,
        };
        setMessagesByChat((prev) => {
          const current = prev[targetChatId] ?? [];
          const withoutTemp = current.filter((m) => m.id !== tempId);
          if (withoutTemp.some((m) => m.id === sent.id)) {
            return {
              ...prev,
              [targetChatId]: withoutTemp.map((m) =>
                m.id === sent.id
                  ? {...m, localPreviewUrl: m.localPreviewUrl || previewUrl, uploadProgress: undefined}
                  : m
              ),
            };
          }
          return {...prev, [targetChatId]: [...withoutTemp, enrichedSent]};
        });
        promoteDialogPreview(targetChatId, (d) => ({
          ...d,
          lastMessageId: sent.id,
          lastMessageText: 'Видеосообщение',
          lastMessageDate: sent.date,
          lastMessageOut: true,
          lastMessageRead: Boolean(d.isSaved || (userIdRef.current && targetChatId === userIdRef.current)),
          lastMessageDeleted: false,
        }));
        return true;
      }

      setMessagesByChat((prev) => ({
        ...prev,
        [targetChatId]: (prev[targetChatId] ?? []).filter((m) => m.id !== tempId),
      }));
      if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
      showToast('Не удалось отправить кружочек');
      return false;
    } catch (err: unknown) {
      setMessagesByChat((prev) => ({
        ...prev,
        [targetChatId]: (prev[targetChatId] ?? []).filter((m) => m.id !== tempId),
      }));
      if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
      if (uploadCancelledIdsRef.current.has(tempId) || isUploadCancelledError(err)) {
        return false;
      }
      showToast(err instanceof Error && err.message ? err.message : 'Ошибка отправки кружочка');
      return false;
    } finally {
      uploadAbortControllersRef.current.delete(tempId);
      uploadCancelledIdsRef.current.delete(tempId);
    }
  };

  const handleSendVoice = async (
    audioBlob: Blob,
    durationSec: number,
    waveform?: number[],
    replyToMsgId?: number
  ) => {
    const targetChatId = selectedChatId;
    if (!targetChatId) return;
    setSending(true);
    showToast('Отправка голосового…');
    try {
      const sent = await telegramService.sendVoiceMessage(
        targetChatId,
        audioBlob,
        durationSec,
        waveform,
        replyToMsgId
      );
      if (sent) {
        rememberLiveMsgKey(sent.chatId, sent.id);
        setMessagesByChat((prev) => {
          const current = prev[targetChatId] ?? [];
          if (current.some((m) => m.id === sent.id)) return prev;
          return {...prev, [targetChatId]: [...current, sent]};
        });
        promoteDialogPreview(targetChatId, (d) => ({
          ...d,
          lastMessageId: sent.id,
          lastMessageText: 'Голосовое сообщение',
          lastMessageDate: sent.date,
          lastMessageOut: true,
          lastMessageRead: Boolean(d.isSaved || (userIdRef.current && targetChatId === userIdRef.current)),
          lastMessageDeleted: false,
        }));
      }
    } catch (err: unknown) {
      showToast(
        err instanceof Error ? err.message : 'Ошибка отправки голосового сообщения'
      );
    } finally {
      setSending(false);
    }
  };

  const handleSendSticker = async (sticker: Api.Document, replyToMsgId?: number) => {
    const targetChatId = selectedChatId;
    if (!targetChatId) return;
    setSending(true);
    try {
      const sent = await telegramService.sendSticker(targetChatId, sticker, replyToMsgId);
      if (sent) {
        rememberLiveMsgKey(sent.chatId, sent.id);
        setMessagesByChat((prev) => {
          const current = prev[targetChatId] ?? [];
          if (current.some((m) => m.id === sent.id)) return prev;
          return {...prev, [targetChatId]: [...current, sent]};
        });
        promoteDialogPreview(targetChatId, (d) => ({
          ...d,
          lastMessageId: sent.id,
          lastMessageText: 'Стикер',
          lastMessageDate: sent.date,
          lastMessageOut: true,
          lastMessageRead: Boolean(d.isSaved || (userIdRef.current && targetChatId === userIdRef.current)),
          lastMessageDeleted: false,
        }));
      }
    } catch (err: unknown) {
      showToast(
        err instanceof Error && err.message ? err.message : 'Не удалось отправить стикер'
      );
    } finally {
      setSending(false);
    }
  };

  const handleSendInlineResult = useCallback(
    (
      targetChatId: string,
      queryId: string,
      item: InlineBotResultItem,
      bot: InlineBotEntity,
      replyToMsgId?: number
    ) => {
      if (!targetChatId) return;
      const tempId = -(Math.floor(Date.now() % 1_000_000_000) + Math.floor(Math.random() * 999));
      const optimisticMsg = buildOptimisticInlineMessage(targetChatId, item, bot, {
        tempId,
        senderId: userIdRef.current ?? undefined,
        replyToMsgId,
      });

      const isSlice = Boolean(isViewingSliceByChatRef.current[targetChatId]);
      if (!isSlice) {
        setMessagesByChat((prev) => ({
          ...prev,
          [targetChatId]: [...(prev[targetChatId] ?? []), optimisticMsg],
        }));
      }

      void sendInlineBotResult(targetChatId, queryId, item.id, {
        replyToMsgId,
        clearDraft: true,
      })
        .then((updates) => {
          const confirmed = telegramService.extractMessageFromUpdates(
            updates,
            targetChatId
          );
          if (confirmed) {
            const enriched: ChatMessage = {
              ...confirmed,
              viaBotId: confirmed.viaBotId || bot.id,
              viaBotUsername: confirmed.viaBotUsername || bot.username,
              viaBotName: confirmed.viaBotName || bot.firstName,
              ...(optimisticMsg.localPreviewUrl && !confirmed.localPreviewUrl
                ? {localPreviewUrl: optimisticMsg.localPreviewUrl}
                : {}),
            };
            rememberLiveMsgKey(enriched.chatId, enriched.id);
            saveCachedMessage(enriched, userIdRef.current ?? undefined);
            if (isSlice) {
              void handleReturnToLatest(targetChatId);
            } else {
              setMessagesByChat((prev) => {
                const current = (prev[targetChatId] ?? []).filter((m) => m.id !== tempId);
                const existingIdx = current.findIndex((m) => m.id === enriched.id);
                if (existingIdx !== -1) {
                  const nextList = [...current];
                  const merged = mergeRichMessage(current[existingIdx], enriched);
                  nextList[existingIdx] = merged || enriched;
                  return {...prev, [targetChatId]: nextList};
                }
                return {
                  ...prev,
                  [targetChatId]: [...current, enriched].sort(
                    (a, b) => a.date - b.date || a.id - b.id
                  ),
                };
              });
            }
            promoteDialogPreview(targetChatId, (d) => ({
              ...d,
              lastMessageId: enriched.id,
              lastMessageText: enriched.text || item.title || 'Сообщение',
              lastMessageDate: enriched.date,
              lastMessageOut: true,
              lastMessageRead: Boolean(
                d.isSaved || (userIdRef.current && targetChatId === userIdRef.current)
              ),
              lastMessageDeleted: false,
            }));
          } else {
            // Fallback: remove temporary bubble once latest message syncs
            window.setTimeout(() => {
              setMessagesByChat((prev) => {
                const cur = prev[targetChatId];
                if (!cur || !cur.some((m) => m.id === tempId)) return prev;
                return {
                  ...prev,
                  [targetChatId]: cur.filter((m) => m.id !== tempId),
                };
              });
            }, 600);
          }
        })
        .catch((err: unknown) => {
          setMessagesByChat((prev) => {
            const cur = prev[targetChatId];
            if (!cur) return prev;
            return {
              ...prev,
              [targetChatId]: cur.filter((m) => m.id !== tempId),
            };
          });
          showToast(
            err instanceof Error && err.message
              ? err.message
              : 'Не удалось отправить результат бота'
          );
        });
    },
    [rememberLiveMsgKey, promoteDialogPreview, handleReturnToLatest, showToast]
  );

  const handleStartCall = (dialog: ChatDialog) => {
    callManager.startOutgoingCall(dialog.id, dialog.title);
  };

  const handleTyping = () => {
    if (!selectedChatId) return;
    telegramService.sendTyping(selectedChatId);
  };

  const handleManualMarkRead = async () => {
    if (!selectedChatId) return;
    const ok = await telegramService.markChatAsRead(selectedChatId, true, true);
    if (ok) {
      const markRead = (prev: ChatDialog[]) =>
        prev.map((d) =>
          d.id === selectedChatId ? {...d, unreadCount: 0, unreadMentionsCount: 0} : d
        );
      setDialogs(markRead);
      setArchivedDialogs(markRead);
      showToast('Отмечено прочитанным');
    }
  };

  const handleMarkDialogRead = useCallback(
    async (dialog: ChatDialog) => {
      const ok = await telegramService.markChatAsRead(dialog.id, true, true);
      if (ok) {
        triggerHaptic('light');
        const markRead = (prev: ChatDialog[]) =>
          prev.map((d) =>
            d.id === dialog.id ? {...d, unreadCount: 0, unreadMentionsCount: 0} : d
          );
        setDialogs(markRead);
        setArchivedDialogs(markRead);
        showToast('Чат отмечен прочитанным');
      } else {
        showToast('Не удалось отметить прочитанным');
      }
    },
    [showToast]
  );

  useEffect(() => {
    const onAccountsReordered = () => {
      setAccounts(loadAccounts());
    };
    window.addEventListener('luna-accounts-reordered', onAccountsReordered);
    return () => {
      window.removeEventListener('luna-accounts-reordered', onAccountsReordered);
    };
  }, []);

  const handleMarkFolderRead = useCallback(
    async (folderId: number | 'all', folderTitle: string) => {
      const isUnread = (d: ChatDialog) =>
        d.unreadCount > 0 || Boolean(d.unreadMark) || (d.unreadMentionsCount ?? 0) > 0;

      let candidates: ChatDialog[];
      if (folderId === 'all') {
        candidates = dialogsRef.current.filter(isUnread);
      } else {
        const filter = folders.find((f) => f.id === folderId);
        if (!filter) return;
        const combined = [...dialogsRef.current, ...archivedDialogsRef.current];
        const seen = new Set<string>();
        candidates = [];
        for (const d of combined) {
          if (seen.has(d.id)) continue;
          if (matchesDialogFilter(d, filter) && isUnread(d)) {
            seen.add(d.id);
            candidates.push(d);
          }
        }
      }

      if (candidates.length === 0) {
        showToast('В этой папке всё прочитано');
        return;
      }

      const targetIds = new Set(candidates.map((d) => d.id));
      const prevMainSnapshot = dialogsRef.current;
      const prevArchiveSnapshot = archivedDialogsRef.current;

      const applyRead = (list: ChatDialog[]) =>
        list.map((d) =>
          targetIds.has(d.id)
            ? {...d, unreadCount: 0, unreadMentionsCount: 0, unreadMark: false}
            : d
        );

      const nextMain = applyRead(prevMainSnapshot);
      const nextArchive = applyRead(prevArchiveSnapshot);
      setDialogs(nextMain);
      setArchivedDialogs(nextArchive);
      saveCachedDialogs(nextMain, nextArchive, folders, userIdRef.current ?? undefined);
      triggerHaptic('light');

      const {succeededIds, failedIds} = await telegramService.markDialogsAsRead(
        candidates.map((d) => ({
          id: d.id,
          unreadCount: d.unreadCount,
          unreadMentionsCount: d.unreadMentionsCount,
          unreadMark: d.unreadMark,
        })),
        true
      );

      if (failedIds.length > 0) {
        const failedSet = new Set(failedIds);
        const prevMainById = new Map(prevMainSnapshot.map((d) => [d.id, d]));
        const prevArchiveById = new Map(prevArchiveSnapshot.map((d) => [d.id, d]));
        const restore = (list: ChatDialog[], backup: Map<string, ChatDialog>) =>
          list.map((d) => (failedSet.has(d.id) ? backup.get(d.id) ?? d : d));
        setDialogs((curr) => restore(curr, prevMainById));
        setArchivedDialogs((curr) => restore(curr, prevArchiveById));
        if (succeededIds.length === 0) {
          showToast('Не удалось отметить чаты прочитанными');
          return;
        }
        showToast(`Прочитано: ${succeededIds.length}, ошибок: ${failedIds.length}`);
        return;
      }

      showToast(
        folderId === 'all'
          ? 'Все чаты отмечены прочитанными'
          : `Папка «${folderTitle}» отмечена прочитанной`
      );
    },
    [folders, showToast]
  );

  const handleClearAntiDelete = () => {
    clearAntiDeleteCache(user?.id);
    syncDeletedCount(user?.id);
    showToast('Кэш Anti-Delete очищен');
  };

  const handleLogout = () => {
    setLogoutConfirmOpen(true);
  };

  const handleConfirmLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    const currentId = user?.id ?? getActiveAccount()?.id ?? null;
    const currentSlot = activeSlotId ?? getActiveAccount()?.slotId ?? currentId;
    try {
      audioPlayer.stop();
      if (callManager.isCallOwnedBy(currentId)) {
        callManager.discardCall();
      }
      await telegramService.logout();
    } catch (err) {
      console.warn('Ошибка завершения сессии API, очищаем локально:', err);
    } finally {
      clearStickerPickerCache();
      clearStickerPackPreviewCache();
      clearGifCache();
      clearPinnedThumbMemoryCache();
      clearInMemoryMediaDataCache();
      if (currentSlot) {
        const {accounts: remaining, nextActive} = removeAccount(currentSlot);
        setAccounts(remaining);
        setLogoutConfirmOpen(false);
        setLoggingOut(false);
        if (nextActive) {
          resetWorkspaceUi();
          setSwitchingAccount(true);
          setSwitchingAccountId(nextActive.id);
          try {
            await connectAccount(nextActive);
            const name =
              [nextActive.firstName, nextActive.lastName].filter(Boolean).join(' ').trim() ||
              'другой аккаунт';
            showToast(`Вы вышли из аккаунта · открыт ${name}`);
            return;
          } catch {
            resetWorkspaceUi();
            setDeletedCount(0);
            showToast('Вы вышли из аккаунта');
            setActiveSlotIdState(nextActive.slotId ?? null);
            setUser(null);
            setHasSavedRetry(true);
            setAuthStep('connecting');
            return;
          } finally {
            setSwitchingAccount(false);
            setSwitchingAccountId(null);
          }
        }
      } else {
        clearCredentials();
        setLogoutConfirmOpen(false);
        setLoggingOut(false);
      }
      resetWorkspaceUi();
      setAppLocked(false);
      setActiveSlotIdState(null);
      setUser(null);
      setDeletedCount(0);
      setAuthError(null);
      setAuthStep('credentials');
    }
  };

  const selectedDialog =
    dialogs.find((d) => d.id === selectedChatId) ??
    archivedDialogs.find((d) => d.id === selectedChatId) ??
    (ephemeralDialog?.id === selectedChatId ? ephemeralDialog : null);
  const allDialogsForForward = [...dialogs, ...archivedDialogs];
  const activeMessages = selectedChatId ? messagesByChat[selectedChatId] ?? [] : [];

  if (!user || addingAccount) {
    const configReady = tgConfigReady || getBundledTelegramConfig() !== null;
    return (
      <AuthScreen
        step={authStep}
        configReady={configReady}
        addingAccount={addingAccount}
        isCodeViaApp={isCodeViaApp}
        deliveryType={authDeliveryType}
        nextDeliveryType={authNextDeliveryType}
        resendTimeoutSec={authResendTimeout}
        resendNonce={authResendNonce}
        emailPattern={authEmailPattern}
        fragmentUrl={authFragmentUrl}
        resending={authResending}
        codeLength={authCodeLength}
        passwordHint={pendingAuth?.passwordHint}
        loading={authLoading || switchingAccount}
        error={authError}
        onSendCode={handleSendCode}
        onResendCode={handleResendCode}
        onSubmitCode={handleSubmitCode}
        onSubmitPassword={handleSubmitPassword}
        onResetStep={handleResetAuth}
        onRetryConnect={hasSavedRetry ? restoreSavedSession : undefined}
        onCancelAddAccount={addingAccount ? handleCancelAddAccount : undefined}
        weakDeviceMode={weakDeviceMode}
        onToggleWeakDevice={handleToggleWeakDevice}
        onQrLoginSuccess={async (session) => {
          const cfg = getBundledTelegramConfig();
          if (!cfg) return;
          setAuthLoading(true);
          setAuthError(null);
          try {
            const signedUser = await telegramService.connectSavedSession(
              cfg.apiId,
              cfg.apiHash,
              session,
              pendingNewSlotIdRef.current || undefined
            );
            await finalizeSignedInAccount(
              signedUser,
              session,
              cfg.apiId,
              cfg.apiHash,
              signedUser.phone || ''
            );
          } catch (err: unknown) {
            setAuthError(err instanceof Error ? err.message : 'Не удалось завершить вход по QR');
          } finally {
            setAuthLoading(false);
          }
        }}
        onQrPasswordRequired={(qrClient, _session, hint) => {
          const cfg = getBundledTelegramConfig();
          if (!cfg) return;
          telegramService.adoptAuthClient(qrClient);
          setPendingAuth({
            apiId: cfg.apiId,
            apiHash: cfg.apiHash,
            phone: '',
            phoneCodeHash: '',
            passwordHint: hint,
          });
          setAuthError(null);
          setAuthStep('password');
        }}
      />
    );
  }

  return (
    <div
      key={activeSlotId ?? user.id}
      data-theme={theme}
      className="luna-app-shell relative flex h-[100dvh] w-full flex-col overflow-hidden bg-[linear-gradient(160deg,#060d18_0%,#0a192f_55%,#0f2942_100%)]"
    >
      {/* Blurred ambient background blobs in dark-blue/sapphire palette */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        <div className="liquid-ambient-orb liquid-orb-1" />
        <div className="liquid-ambient-orb liquid-orb-2" />
        <div className="liquid-ambient-orb liquid-orb-3" />
      </div>

      <MusicPlayerProvider
        myUserId={user.id}
        onForwardTrack={handleOpenForwardPlaylistItem}
        onOpenPlaylist={() => setPlaylistOpen(true)}
        onNotify={showToast}
      >
      <div className="relative z-10 flex min-h-0 flex-1 overflow-hidden">
        <div
          className={`relative h-full shrink-0 md:w-[330px] lg:w-[360px] ${
            selectedChatId ? 'hidden md:flex' : 'flex w-full'
          }`}
        >
          {starsOpen ? (
            <ErrorBoundary variant="inline" label="Звёзды">
              <Suspense fallback={null}>
                <StarsScreen
                  initialBalance={starsInitialBalance}
                  initialTab={starsInitialTab}
                  onBack={() => setStarsOpen(false)}
                  onNotify={showToast}
                />
              </Suspense>
            </ErrorBoundary>
          ) : contactsOpen ? (
            <ErrorBoundary variant="inline" label="Контакты">
              <Suspense fallback={null}>
                <ContactsScreen
                  onBack={() => setContactsOpen(false)}
                  onOpenChat={(dialog) => {
                    setContactsOpen(false);
                    setSidebarTab('chats');
                    setDialogs((prev) =>
                      prev.some((d) => d.id === dialog.id) ? prev : [dialog, ...prev]
                    );
                    void handleSelectChat(dialog);
                  }}
                  onChannelCreated={(dialog, inviteLink) => {
                    setContactsOpen(false);
                    setSidebarTab('chats');
                    setDialogs((prev) => [dialog, ...prev.filter((d) => d.id !== dialog.id)]);
                    if (inviteLink) {
                      showToast(`Канал создан · ${inviteLink}`);
                    } else {
                      showToast(`Канал «${dialog.title}» создан`);
                    }
                    void handleSelectChat(dialog);
                  }}
                  onNotify={showToast}
                />
              </Suspense>
            </ErrorBoundary>
          ) : sidebarTab === 'profile' ? (
            <ErrorBoundary variant="inline" label="Профиль">
              <Suspense fallback={null}>
                <ProfileScreen
                  user={user}
                  onBack={() => setSidebarTab('chats')}
                  onOpenSettings={() => setSidebarTab('settings')}
                  onNotify={showToast}
                  onOpenAvatar={handleOpenAvatar}
                  onOpenUsername={handleOpenUsername}
                  onOpenPhone={handleOpenPhone}
                  onOpenProfile={(id, title) => setProfileTarget({id, title})}
                  onProfileUpdated={handleProfileUpdated}
                  onAvatarUpdated={handleAvatarUpdated}
                  onForwardTrack={handleOpenForwardProfileTrack}
                  onOpenStars={(bal) => {
                    setStarsInitialBalance(bal);
                    setStarsInitialTab('gifts');
                    setStarsOpen(true);
                  }}
                  onOpenStoryGroup={(group, storyIndex, isActive) => {
                    if (isActive) {
                      const idx = storyPeers.findIndex((p) => p.peerId === group.peerId);
                      if (idx >= 0) {
                        setOverrideStory(null);
                        setActiveStoryState({peerIndex: idx, storyIndex});
                        return;
                      }
                    }
                    setActiveStoryState(null);
                    setOverrideStory({group, storyIndex, isActive: Boolean(isActive)});
                  }}
                />
              </Suspense>
            </ErrorBoundary>
          ) : sidebarTab === 'settings' ? (
            <ErrorBoundary variant="inline" label="Настройки">
              <Suspense fallback={null}>
                <SettingsScreen
                  theme={theme}
                  lunaSettings={lunaSettings}
                  ghost={ghost}
                  deletedCount={deletedCount}
              userProfile={user}
              accounts={accounts}
              activeAccountId={user.id}
              maxAccounts={MAX_ACCOUNTS}
              switchingAccountId={switchingAccountId}
              onBack={() => setSidebarTab('chats')}
              onSetTheme={transitionThemeTo}
              onLunaSettingsChange={setLunaSettings}
              onGhostChange={handleGhostChange}
              onClearAntiDelete={handleClearAntiDelete}
              onSwitchAccount={(id) => {
                setSidebarTab('chats');
                handleSwitchAccount(id);
              }}
              onAddAccount={handleStartAddAccount}
              onRemoveAccount={handleRemoveSavedAccount}
              onLogout={handleLogout}
              onOpenSavedMessages={handleOpenSavedMessages}
              onOpenBetaModal={() => setBetaOpen(true)}
              onOpenProfile={() => setSidebarTab('profile')}
              onOpenStars={(bal, tab) => {
                setStarsInitialBalance(bal);
                setStarsInitialTab(tab ?? 'gifts');
                setStarsOpen(true);
              }}
              onNotify={showToast}
              blockedIds={blockedUserIds}
              blockedCount={Math.max(blockedTotalCount, blockedUserIds.size)}
              onBlockStatusChanged={handleBlockStatusChanged}
              onBlockedTotalCountChange={setBlockedTotalCount}
              appVersion={installedAppVersion}
              checkingUpdate={checkingUpdate}
              updateAvailableVersion={availableUpdateRelease?.version ?? null}
              onCheckForUpdate={() => {
                void handleCheckForUpdate(false);
              }}
              onLockApp={() => {
                if (isPasscodeEnabled()) setAppLocked(true);
              }}
              folders={folders}
              dialogsForFolders={allDialogsForForward}
              onFoldersChange={(next) => {
                setFolders(next);
                setActiveFolderId((prev) =>
                  prev === 'all' || next.some((f) => f.id === prev) ? prev : 'all'
                );
                saveCachedDialogs(
                  dialogsRef.current,
                  archivedDialogsRef.current,
                  next,
                  userIdRef.current ?? undefined
                );
              }}
              onRefreshFolders={async () => {
                try {
                  const fresh = await telegramService.getDialogFilters();
                  setFolders(fresh);
                  setActiveFolderId((prev) =>
                    prev === 'all' || fresh.some((f) => f.id === prev) ? prev : 'all'
                  );
                  saveCachedDialogs(
                    dialogsRef.current,
                    archivedDialogsRef.current,
                    fresh,
                    userIdRef.current ?? undefined
                  );
                  return fresh;
                } catch {
                  return null;
                }
              }}
            />
              </Suspense>
            </ErrorBoundary>
          ) : null}

          <div
            className={
              !starsOpen && !contactsOpen && sidebarTab === 'chats'
                ? 'flex h-full min-h-0 w-full flex-1'
                : 'hidden'
            }
          >
            <ChatList
              dialogs={dialogs}
              archivedDialogs={archivedDialogs}
              archiveView={archiveView}
              archiveBusyId={archiveBusyId}
              folders={folders}
              loading={dialogsLoading}
              selectedChatId={selectedChatId}
              search={search}
              activeFolderId={activeFolderId}
              user={user}
              ghost={ghost}
              deletedCount={deletedCount}
              globalResults={globalResults}
              globalLoading={globalLoading}
              globalError={globalError}
              onSelectChat={handleSelectChat}
              onSearchChange={setSearch}
              onFolderChange={(fid) => {
                setActiveFolderId(fid);
                saveUiState({activeFolderId: fid}, userIdRef.current ?? undefined);
              }}
              onOpenArchive={handleOpenArchive}
              onCloseArchive={handleCloseArchive}
              onToggleArchive={handleToggleArchive}
              onBulkArchive={handleBulkArchive}
              onTogglePin={handleTogglePin}
              onMuteChat={handleMuteChat}
              onMarkChatRead={handleMarkDialogRead}
              onMarkFolderRead={handleMarkFolderRead}
              onDeleteChat={handleDeleteChat}
              onBulkDeleteChats={handleBulkDeleteChats}
              onOpenBetaModal={() => setBetaOpen(true)}
              onGhostChange={handleGhostChange}
              onRefresh={() => void loadDialogsList()}
              onOpenContacts={() => setContactsOpen(true)}
              onPublishStory={() => setStoryComposerOpen(true)}
              theme={theme}
              hideArchiveInFolders={lunaSettings.hideArchiveInFolders}
              storyPeers={storyPeers}
              storiesExpanded={storiesExpanded}
              onToggleStoriesExpanded={() => setStoriesExpanded((v) => !v)}
              onCollapseStories={() => setStoriesExpanded(false)}
              onOpenStory={(peerIndex, storyIndex) =>
                setActiveStoryState({peerIndex, storyIndex})
              }
              birthdayContacts={birthdaysDismissed ? [] : birthdayContacts}
              onOpenBirthdayGift={(uid) =>
                setBirthdayGiftModal({open: true, initialUserId: uid})
              }
              onDismissBirthdays={() => {
                dismissBirthdaysBannerToday(user?.id);
                setBirthdaysDismissed(true);
              }}
            />
          </div>

          {/* Floating Telegram-style dark-glass pill navigation bar */}
          {!starsOpen && (() => {
            const unreadChatsCount = dialogs.reduce(
              (acc, d) => (!d.isSaved && d.unreadCount > 0 ? acc + 1 : acc),
              0
            );
            const unreadBadgeLabel =
              unreadChatsCount > 999 ? '999+' : String(unreadChatsCount);
            const isChatsActive = !playlistOpen && !contactsOpen && sidebarTab === 'chats';
            const isContactsActive = !playlistOpen && contactsOpen;
            const isSettingsActive = !playlistOpen && !contactsOpen && sidebarTab === 'settings';
            const isPlaylistActive = playlistOpen;
            const isProfileActive = !playlistOpen && !contactsOpen && sidebarTab === 'profile';
            const activeNavIndex = isChatsActive
              ? 0
              : isContactsActive
                ? 1
                : isProfileActive
                  ? 2
                  : isPlaylistActive
                    ? 3
                    : isSettingsActive
                      ? 4
                      : 0;

            return (
              <nav
                aria-label={t('nav.aria')}
                className="luna-bottom-nav pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-end justify-center px-2.5"
              >
                <LiquidBottomNavPill
                  activeIndex={activeNavIndex}
                  tabCount={5}
                  onSelectIndex={(idx) => {
                    startTransition(() => {
                      if (idx === 0) {
                        setPlaylistOpen(false);
                        setContactsOpen(false);
                        setSidebarTab('chats');
                      } else if (idx === 1) {
                        setPlaylistOpen(false);
                        setStarsOpen(false);
                        setContactsOpen(true);
                      } else if (idx === 2) {
                        setPlaylistOpen(false);
                        setContactsOpen(false);
                        setSidebarTab('profile');
                      } else if (idx === 3) {
                        setPlaylistOpen(true);
                      } else if (idx === 4) {
                        setPlaylistOpen(false);
                        setContactsOpen(false);
                        setSidebarTab('settings');
                      }
                    });
                  }}
                >

                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      startTransition(() => {
                        setPlaylistOpen(false);
                        setContactsOpen(false);
                        setSidebarTab('chats');
                      });
                    }}
                    aria-current={isChatsActive ? 'page' : undefined}
                    className={`luna-nav-square tap-bounce relative z-10 flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                      isChatsActive ? 'luna-nav-square-active' : ''
                    }`}
                  >
                    <span className="luna-nav-snow luna-nav-snow-d1" aria-hidden="true" />
                    <div className="luna-nav-icon luna-nav-icon-chats relative flex h-6 w-6 items-center justify-center">
                      <MessageCircle className="h-[21px] w-[21px]" strokeWidth={isChatsActive ? 2.15 : 1.85} />
                      {unreadChatsCount > 0 && (
                        <span className="luna-nav-unread-badge font-mono-num">
                          {unreadBadgeLabel}
                        </span>
                      )}
                    </div>
                    <span className="luna-nav-label max-w-full truncate text-[10px] font-medium leading-tight tracking-[0.01em]">
                      {t('nav.chats')}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      startTransition(() => {
                        setPlaylistOpen(false);
                        setStarsOpen(false);
                        setContactsOpen(true);
                      });
                    }}
                    aria-current={isContactsActive ? 'page' : undefined}
                    className={`luna-nav-square tap-bounce relative z-10 flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                      isContactsActive ? 'luna-nav-square-active' : ''
                    }`}
                  >
                    <span className="luna-nav-snow luna-nav-snow-d2" aria-hidden="true" />
                    <CircleUserRound
                      className="luna-nav-icon luna-nav-icon-contacts h-[21px] w-[21px]"
                      strokeWidth={isContactsActive ? 2.15 : 1.85}
                    />
                    <span className="luna-nav-label max-w-full truncate text-[10px] font-medium leading-tight tracking-[0.01em]">
                      {t('nav.contacts')}
                    </span>
                  </button>

                  <button
                    type="button"
                    {...profileLongPress.handlers}
                    onContextMenu={(e) => e.preventDefault()}
                    onClick={() => {
                      if (profileLongPress.consumeLongPress()) return;
                      triggerHaptic('selection');
                      startTransition(() => {
                        setPlaylistOpen(false);
                        setContactsOpen(false);
                        setSidebarTab('profile');
                      });
                    }}
                    aria-current={isProfileActive ? 'page' : undefined}
                    className={`luna-nav-square tap-bounce relative z-10 flex select-none flex-col items-center justify-center gap-0.5 cursor-pointer ${
                      isProfileActive ? 'luna-nav-square-active' : ''
                    }`}
                  >
                    <span className="luna-nav-snow luna-nav-snow-d2" aria-hidden="true" />
                    <div className="luna-nav-icon luna-nav-icon-profile pointer-events-none flex h-[22px] w-[22px] items-center justify-center overflow-hidden rounded-full ring-1 ring-white/25">
                      <Avatar
                        id={user.id}
                        title={[user.firstName, user.lastName].filter(Boolean).join(' ') || t('nav.profile')}
                        size="xs"
                      />
                    </div>
                    <span className="luna-nav-label max-w-full truncate text-[10px] font-medium leading-tight tracking-[0.01em]">
                      {t('nav.profile')}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      startTransition(() => {
                        setPlaylistOpen((prev) => !prev);
                      });
                    }}
                    aria-current={isPlaylistActive ? 'page' : undefined}
                    aria-expanded={isPlaylistActive}
                    className={`luna-nav-square tap-bounce relative z-10 flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                      isPlaylistActive ? 'luna-nav-square-active' : ''
                    }`}
                  >
                    <span className="luna-nav-snow luna-nav-snow-d4" aria-hidden="true" />
                    <ListMusic
                      className="luna-nav-icon luna-nav-icon-playlist h-[21px] w-[21px]"
                      strokeWidth={isPlaylistActive ? 2.15 : 1.85}
                    />
                    <span className="luna-nav-label max-w-full truncate text-[10px] font-medium leading-tight tracking-[0.01em]">
                      {t('nav.playlist')}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      startTransition(() => {
                        setPlaylistOpen(false);
                        setContactsOpen(false);
                        setSidebarTab('settings');
                      });
                    }}
                    aria-current={isSettingsActive ? 'page' : undefined}
                    className={`luna-nav-square tap-bounce relative z-10 flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                      isSettingsActive ? 'luna-nav-square-active' : ''
                    }`}
                  >
                    <span className="luna-nav-snow luna-nav-snow-d3" aria-hidden="true" />
                    <Settings
                      className="luna-nav-icon luna-nav-icon-settings h-[21px] w-[21px]"
                      strokeWidth={isSettingsActive ? 2.15 : 1.85}
                    />
                    <span className="luna-nav-label max-w-full truncate text-[10px] font-medium leading-tight tracking-[0.01em]">
                      {t('nav.settings')}
                    </span>
                  </button>
                </LiquidBottomNavPill>
              </nav>
            );
          })()}
        </div>

        <div
          className={`h-full min-w-0 flex-1 ${
            selectedChatId ? 'flex w-full' : 'hidden md:flex'
          }`}
        >
          <ChatWindow
            dialog={selectedDialog}
            isClosing={closingChat}
            theme={theme}
            typingAction={
              selectedChatId
                ? typingByChat[selectedChatId.toString().replace(/^-/, '')] ?? null
                : null
            }
            pinnedRefreshVersion={
              selectedChatId ? pinnedRefreshByChat[selectedChatId] ?? 0 : 0
            }
            onStatusUpdated={applyUserStatusUpdate}
            allDialogs={allDialogsForForward}
            messages={activeMessages}
            loading={messagesLoading}
            hasMoreOlder={selectedChatId ? Boolean(hasMoreOlderByChat[selectedChatId]) : false}
            loadingOlder={selectedChatId ? Boolean(loadingOlderByChat[selectedChatId]) : false}
            hasMoreNewer={selectedChatId ? Boolean(hasMoreNewerByChat[selectedChatId]) : false}
            loadingNewer={selectedChatId ? Boolean(loadingNewerByChat[selectedChatId]) : false}
            isViewingSlice={selectedChatId ? Boolean(isViewingSliceByChat[selectedChatId]) : false}
            onLoadOlderMessages={handleLoadOlderMessages}
            onLoadNewerMessages={handleLoadNewerMessages}
            onReturnToLatest={handleReturnToLatest}
            sending={sending}
            joiningChannel={joiningChannel}
            ghost={ghost}
            isPremium={Boolean(user?.isPremium)}
            activeAccountId={user?.id}
            currentUser={user}
            onBack={handleCloseChat}
            onLoadFirstMessages={handleLoadFirstMessages}
            onSendMessage={handleSendMessage}
            onEditMessage={handleEditMessage}
            onDeleteMessage={handleDeleteMessage}
            onDeleteMessages={handleDeleteMessages}
            onDeleteChat={handleDeleteChat}
            onForwardMessage={handleForwardMessage}
            onForwardMessageMultiple={handleForwardMessageMultiple}
            onForwardMessagesMultiple={handleForwardMessagesMultiple}
            onJoinChannel={handleJoinChannel}
            onMuteChat={handleMuteChat}
            onSendFile={handleSendFile}
            onSendPhoto={handleSendPhoto}
            onSendMediaAlbum={handleSendMediaAlbum}
            onSendVideo={handleSendVideo}
            onSendRoundVideo={handleSendRoundVideo}
            onCancelUpload={handleCancelUpload}
            onSendVoice={handleSendVoice}
            onSendSticker={handleSendSticker}
            onSendInlineResult={handleSendInlineResult}
            onStartCall={handleStartCall}
            onTyping={handleTyping}
            onMarkAsRead={handleManualMarkRead}
            onOpenProfile={(d) => setProfileTarget({id: d.id, title: d.title})}
            onOpenUsername={handleOpenUsername}
            onOpenPhone={handleOpenPhone}
            onOpenChatById={(id, title, isSelf) => {
              void handleOpenChatFromProfile(id, title, isSelf);
            }}
            onOpenAvatar={handleOpenAvatar}
            onSaveToFavorites={handleSaveToFavorites}
            onOpenStoryReply={async (peerId, storyId, fallbackName) => {
              const activePeerIdx = storyPeers.findIndex((p) => p.peerId === peerId);
              if (activePeerIdx >= 0) {
                const activeStoryIdx = storyPeers[activePeerIdx].stories.findIndex(
                  (s) => s.id === storyId
                );
                if (activeStoryIdx >= 0) {
                  setOverrideStory(null);
                  setActiveStoryState({
                    peerIndex: activePeerIdx,
                    storyIndex: activeStoryIdx,
                  });
                  return;
                }
              }
              const client = telegramService.getRawClient();
              const fetched = await fetchStoryById(client, peerId, storyId, fallbackName);
              if (!fetched) {
                showToast('История удалена или недоступна');
                return;
              }
              if (fetched.isActive) {
                const idx = storyPeers.findIndex((p) => p.peerId === fetched.group.peerId);
                if (idx >= 0) {
                  setOverrideStory(null);
                  setActiveStoryState({peerIndex: idx, storyIndex: fetched.storyIndex});
                  return;
                }
              }
              setActiveStoryState(null);
              setOverrideStory({
                group: fetched.group,
                storyIndex: fetched.storyIndex,
                isActive: fetched.isActive,
              });
            }}
            onLoadAroundMessage={handleLoadAroundMessage}
            pendingJumpToMessage={pendingJumpToMessage}
            onConsumePendingJump={handleConsumePendingJump}
            onNotify={showToast}
            isPeerBlocked={Boolean(
              selectedDialog &&
                (selectedDialog.isUser || selectedDialog.isBot) &&
                !selectedDialog.isGroup &&
                !selectedDialog.isChannel &&
                !selectedDialog.isSaved &&
                blockedUserIds.has(selectedDialog.id)
            )}
            onUnblockPeer={handleUnblockFromChat}
            historyLoaded={selectedChatId ? Boolean(historyLoadedByChat[selectedChatId]) : false}
            onStartBot={handleStartBot}
          />
        </div>
      </div>

      {profileTarget && (
        <ErrorBoundary variant="inline" label="Профиль">
          <Suspense fallback={null}>
            <ProfileModal
              targetId={profileTarget.id}
              fallbackTitle={profileTarget.title}
              accounts={accounts}
              activeAccountId={user.id}
              maxAccounts={MAX_ACCOUNTS}
              switchingAccount={switchingAccount}
              switchingAccountId={switchingAccountId}
              onClose={() => setProfileTarget(null)}
              onOpenSettings={() => setSidebarTab('settings')}
              onOpenChat={(id, title, isSelf) => {
                void handleOpenChatFromProfile(id, title, isSelf);
              }}
              onCall={(id, name, withVideo) => callManager.startOutgoingCall(id, name, Boolean(withVideo))}
              onAddAccount={handleStartAddAccount}
              onSwitchAccount={handleSwitchAccount}
              onRemoveAccount={handleRemoveSavedAccount}
              onOpenAvatar={handleOpenAvatar}
              onOpenUsername={handleOpenUsername}
              onOpenPhone={handleOpenPhone}
              onOpenProfile={(id, title) => setProfileTarget({id, title})}
              onProfileUpdated={handleProfileUpdated}
              onAvatarUpdated={handleAvatarUpdated}
              onForwardTrack={handleOpenForwardProfileTrack}
              onShowMessageInChat={handleShowMessageInChat}
              onForwardMessage={handleOpenForwardSharedMedia}
              onNotify={showToast}
              blockedIds={blockedUserIds}
              onBlockStatusChanged={handleBlockStatusChanged}
              onContactUpdated={handleContactUpdated}
              onOpenStoryGroup={(group, storyIndex, isActive) => {
                if (isActive) {
                  const idx = storyPeers.findIndex((p) => p.peerId === group.peerId);
                  if (idx >= 0) {
                    setOverrideStory(null);
                    setActiveStoryState({peerIndex: idx, storyIndex});
                    return;
                  }
                }
                setActiveStoryState(null);
                setOverrideStory({group, storyIndex, isActive: Boolean(isActive)});
              }}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {phoneActionTarget && (
        <ErrorBoundary variant="inline" label="Телефон">
          <Suspense fallback={null}>
            <PhoneActionModal
              rawPhone={phoneActionTarget}
              onClose={() => setPhoneActionTarget(null)}
              onOpenChat={(dialog) => {
                setProfileTarget(null);
                setSidebarTab('chats');
                void handleSelectChat(dialog);
              }}
              onStartTelegramCall={(id, name) => callManager.startOutgoingCall(id, name)}
              onNotify={showToast}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {invitePreview && (
        <ErrorBoundary variant="inline" label="Приглашение">
          <Suspense fallback={null}>
            <InvitePreviewModal
              inviteHash={invitePreview.hash}
              inviteInfo={invitePreview.info}
              onClose={() => setInvitePreview(null)}
              onJoined={(chat) => {
                handleOpenChatWithEntity(chat);
              }}
              onNotify={showToast}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {globalStickerSet && (
        <ErrorBoundary variant="inline" label="Стикерпак">
          <Suspense fallback={null}>
            <StickerPackModal
              isOpen
              client={telegramService.getRawClient()}
              stickerset={globalStickerSet}
              canWrite={Boolean(selectedChatId)}
              onClose={() => setGlobalStickerSet(null)}
              onSendSticker={async (sticker) => {
                setGlobalStickerSet(null);
                if (selectedChatId) {
                  await handleSendSticker(sticker);
                }
              }}
              onNotify={showToast}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {miniAppTarget && (
        <ErrorBoundary variant="inline" label="Мини-приложение">
          <Suspense fallback={null}>
            <MiniAppSheet
              launch={miniAppTarget}
              onClose={() => setMiniAppTarget(null)}
              onNotify={showToast}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {(overrideStory || activeStoryState) && (
        <ErrorBoundary variant="inline" label="Истории">
          <Suspense fallback={null}>
            <StoryViewer
              peers={overrideStory ? [overrideStory.group] : storyPeers}
              active={
                overrideStory
                  ? {peerIndex: 0, storyIndex: overrideStory.storyIndex}
                  : activeStoryState
              }
              hideStoriesRead={Boolean(ghost.hideStoriesRead || ghost.hideRead)}
              externalPaused={Boolean(forwardTrackTarget?.story)}
              onForwardStory={(peer, storyId, thumbUrl) => {
                setForwardTrackTarget({
                  story: {group: peer, storyId},
                  photoUrl: thumbUrl,
                  title: peer.displayName,
                  modalTitle: 'Переслать историю',
                  toastLabel: 'История',
                });
              }}
        onChangeActive={(next) => {
          if (overrideStory) {
            setOverrideStory(
              next ? {...overrideStory, storyIndex: next.storyIndex} : null
            );
          } else {
            setActiveStoryState(next);
          }
        }}
        onClose={() => {
          setActiveStoryState(null);
          setOverrideStory(null);
        }}
        onMarkRead={(peerId, maxId) => {
          if (overrideStory && !overrideStory.isActive) return;
          if (overrideStory && overrideStory.group.peerId === peerId) {
            setOverrideStory((prev) => {
              if (!prev) return prev;
              const nextMaxReadId = Math.max(prev.group.maxReadId, maxId);
              const unreadCount = prev.group.stories.filter(
                (s) => s.id > nextMaxReadId
              ).length;
              return {
                ...prev,
                group: {
                  ...prev.group,
                  maxReadId: nextMaxReadId,
                  unreadCount,
                  hasUnread: unreadCount > 0,
                },
              };
            });
          }
          setStoryPeers((prev) =>
            prev.map((peer) => {
              if (peer.peerId !== peerId) return peer;
              const nextMaxReadId = Math.max(peer.maxReadId, maxId);
              const unreadCount = peer.stories.filter((s) => s.id > nextMaxReadId).length;
              return {
                ...peer,
                maxReadId: nextMaxReadId,
                unreadCount,
                hasUnread: unreadCount > 0,
              };
            })
          );
        }}
        onReactionSent={(peerId, storyId, emoticon) => {
          if (overrideStory && overrideStory.group.peerId === peerId) {
            setOverrideStory((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                group: {
                  ...prev.group,
                  stories: prev.group.stories.map((st) =>
                    st.id === storyId ? {...st, sentReaction: emoticon || undefined} : st
                  ),
                },
              };
            });
          }
          setStoryPeers((prev) =>
            prev.map((peer) => {
              if (peer.peerId !== peerId) return peer;
              return {
                ...peer,
                stories: peer.stories.map((st) =>
                  st.id === storyId ? {...st, sentReaction: emoticon || undefined} : st
                ),
              };
            })
          );
        }}
        onOpenProfile={(id, title) => setProfileTarget({id, title})}
        onNotify={showToast}
      />
          </Suspense>
        </ErrorBoundary>
      )}
      </MusicPlayerProvider>

      <ErrorBoundary variant="inline" label="Звонки">
        <Suspense fallback={null}>
          <CallOverlayHost />
        </Suspense>
      </ErrorBoundary>

      {storyComposerOpen && (
        <ErrorBoundary variant="inline" label="Редактор историй">
          <Suspense fallback={null}>
            <StoryComposerModal
              isOpen
              isPremium={Boolean(user?.isPremium)}
              onClose={() => setStoryComposerOpen(false)}
              onNotify={showToast}
              onPublished={() => {
                const storiesClient = telegramService.getRawClient();
                if (storiesClient?.connected) {
                  void fetchAllStories(storiesClient).then((groups) => {
                    if (telegramService.getRawClient()?.connected) {
                      setStoryPeers(groups);
                    }
                  });
                }
              }}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      <BetaModal open={betaOpen} onClose={() => setBetaOpen(false)} />

      {(updateModalRelease || externalUpdateState) && (
        <ErrorBoundary variant="inline" label="Обновление">
          <Suspense fallback={null}>
            <AppUpdateModal
              release={updateModalRelease}
              currentVersion={installedAppVersion}
              autoStartDownload={updateAutoStartDownload}
              externalState={externalUpdateState}
              onClose={() => {
                setUpdateModalRelease(null);
                setUpdateAutoStartDownload(false);
                setExternalUpdateState(null);
              }}
              onNotify={showToast}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {avatarPreview && (
        <ErrorBoundary variant="inline" label="Просмотр фото">
          <Suspense fallback={null}>
            <AvatarLightbox
              entityId={avatarPreview.entityId}
              initialImageUrl={avatarPreview.imageUrl}
              alt={avatarPreview.title}
              isSelf={Boolean(
                avatarPreview.entityId === 'me' ||
                  (user?.id && avatarPreview.entityId === user.id)
              )}
              myId={user?.id || ''}
              dialogs={allDialogsForForward}
              originRect={avatarPreview.originRect}
              onClose={() => setAvatarPreview(null)}
              onNotify={showToast}
              onAvatarUpdated={handleAvatarUpdated}
              onPhotoShared={handleAvatarPhotoShared}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {(() => {
        if (!forwardTrackTarget || !user) return null;
        const savedEntry = allDialogsForForward.find(
          (d) => d.isSaved || d.id === user.id
        );
        const forwardReq =
          forwardTrackTarget.toastLabel === 'Сообщение' ||
          forwardTrackTarget.toastLabel === 'История' ||
          Boolean(forwardTrackTarget.story)
            ? undefined
            : {audio: true};
        const modalTargets: ForwardChatTarget[] = [
          {
            id: savedEntry?.id ?? user.id,
            title: 'Избранное',
            subtitle: 'Сохранить себе',
            isSaved: true,
          },
          ...allDialogsForForward
            .filter(
              (d) =>
                !d.isSaved &&
                d.id !== user.id &&
                canForwardToDialog(d, forwardReq)
            )
            .map((d) => ({
              id: d.id,
              title: d.title,
              username: d.username,
            })),
        ];
        return (
          <ErrorBoundary variant="inline" label="Пересылка">
            <Suspense fallback={null}>
              <ForwardTargetModal
                open
                title={forwardTrackTarget.modalTitle || 'Переслать трек'}
                subtitle={forwardTrackTarget.title}
                headerIcon={
                  forwardTrackTarget.toastLabel === 'Сообщение' ||
                  forwardTrackTarget.toastLabel === 'История' ||
                  Boolean(forwardTrackTarget.story)
                    ? 'forward'
                    : 'music'
                }
                headerThumbUrl={forwardTrackTarget.photoUrl}
                targets={modalTargets}
                zIndexClass="z-[10002]"
                onClose={() => setForwardTrackTarget(null)}
                onSubmit={handleConfirmForwardTrack}
              />
            </Suspense>
          </ErrorBoundary>
        );
      })()}

      {birthdayGiftModal?.open && birthdayContacts.length > 0 && (
        <ErrorBoundary variant="inline" label="Подарки">
          <Suspense fallback={null}>
            <BirthdayGiftModal
              open
              contacts={birthdayContacts}
              initialUserId={birthdayGiftModal.initialUserId}
              onClose={() => setBirthdayGiftModal(null)}
              onOpenProfile={(id, title) => setProfileTarget({id, title})}
              onNotify={showToast}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {profileAccountPickerOpen && (
        <div
          className="fixed inset-0 z-[10005] flex items-center justify-center bg-black/50 p-6 backdrop-blur-xl animate-backdrop-in"
          onClick={() => setProfileAccountPickerOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Переключение аккаунта"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[300px] overflow-hidden rounded-[28px] border border-white/[0.16] bg-[rgba(14,16,21,0.78)] p-2.5 shadow-[0_24px_64px_rgba(0,0,0,0.72),inset_0_1px_1px_rgba(255,255,255,0.18)] backdrop-blur-2xl animate-modal-in"
          >
            <div className="max-h-[60dvh] space-y-1 overflow-y-auto tg-scroll">
              {(accounts.length > 0
                ? accounts
                : [
                    {
                      id: user.id,
                      userId: user.id,
                      firstName: user.firstName,
                      lastName: user.lastName,
                      username: user.username,
                      avatar: undefined,
                    },
                  ]
              ).map((acc) => {
                const isActive = acc.id === user.id;
                const isSwitchingRow = switchingAccountId === acc.id;
                const fullName =
                  [acc.firstName, acc.lastName].filter(Boolean).join(' ').trim() ||
                  acc.username ||
                  'Аккаунт';
                const initials =
                  [acc.firstName, acc.lastName]
                    .map((s) => (s ?? '').trim())
                    .filter(Boolean)
                    .map((s) => s[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase() ||
                  (acc.username ? acc.username.slice(0, 2).toUpperCase() : 'T');

                return (
                  <button
                    key={acc.id}
                    type="button"
                    disabled={Boolean(switchingAccountId)}
                    onClick={() => {
                      triggerHaptic('selection');
                      setProfileAccountPickerOpen(false);
                      if (!isActive) {
                        void handleSwitchAccount(acc.id);
                      }
                    }}
                    className={`tap-bounce flex w-full items-center gap-3 rounded-[20px] px-3 py-2.5 text-left transition-colors cursor-pointer disabled:opacity-60 ${
                      isActive
                        ? 'bg-white/[0.12]'
                        : 'hover:bg-white/[0.08] active:bg-white/[0.14]'
                    }`}
                  >
                    {acc.avatar ? (
                      <img
                        src={acc.avatar}
                        alt={fullName}
                        className="h-11 w-11 shrink-0 rounded-full border border-white/[0.16] object-cover"
                      />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/[0.14] bg-[linear-gradient(145deg,#2e323c_0%,#14171d_100%)] text-sm font-semibold text-white">
                        {initials}
                      </div>
                    )}

                    <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-white">
                      {fullName}
                    </span>

                    {isSwitchingRow ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-white/85" />
                    ) : isActive ? (
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/[0.14]">
                        <Check className="h-3.5 w-3.5 text-white" strokeWidth={2.5} />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {accounts.length < MAX_ACCOUNTS ? (
              <>
                <div className="my-1.5 mx-2 h-px bg-white/[0.1]" />
                <button
                  type="button"
                  disabled={Boolean(switchingAccountId)}
                  onClick={() => {
                    triggerHaptic('selection');
                    setProfileAccountPickerOpen(false);
                    void handleStartAddAccount();
                  }}
                  className="tap-bounce flex w-full items-center gap-3 rounded-[20px] px-3 py-2 text-left transition-colors hover:bg-white/[0.08] active:bg-white/[0.14] disabled:opacity-60 cursor-pointer"
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.08] text-white">
                    <Plus className="h-5 w-5" strokeWidth={2.2} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-white">
                    Добавить аккаунт
                  </span>
                  <span className="shrink-0 pr-1 font-mono-num text-[12px] text-white/45">
                    {accounts.length}/{MAX_ACCOUNTS}
                  </span>
                </button>
              </>
            ) : (
              <div className="mt-1.5 border-t border-white/[0.1] px-3 pt-2 pb-1 text-center text-[11.5px] text-white/45">
                Достигнут лимит: максимум {MAX_ACCOUNTS} аккаунтов
              </div>
            )}
          </div>
        </div>
      )}

      {logoutConfirmOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-backdrop-in"
          onClick={() => {
            if (!loggingOut) setLogoutConfirmOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="logout-modal-title"
            className="glass-card w-full max-w-xs rounded-3xl p-6 text-center animate-modal-in"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="logout-modal-title"
              className="text-[15px] font-semibold leading-snug text-white/92"
            >
              Вы точно хотите выйти из аккаунта?
            </h2>

            <div className="mt-5 flex items-center gap-2.5">
              <button
                type="button"
                disabled={loggingOut}
                onClick={() => setLogoutConfirmOpen(false)}
                className="dark-glass-btn tap-bounce flex h-10 flex-1 items-center justify-center text-sm font-medium disabled:opacity-50 cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={loggingOut}
                onClick={handleConfirmLogout}
                className="dark-glass-btn tap-bounce flex h-10 flex-1 items-center justify-center border-white/25 text-sm font-medium disabled:opacity-60 cursor-pointer"
              >
                {loggingOut ? (
                  <>
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    <span>Выход…</span>
                  </>
                ) : (
                  'Выйти'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {playlistOpen && (
        <ErrorBoundary variant="inline" label="Плейлист">
          <Suspense fallback={null}>
            <PlaylistModal
              open
              accountKey={user?.id || 'default'}
              onClose={() => setPlaylistOpen(false)}
              onNotify={showToast}
              onForwardTrack={(track) => {
                if (!track.sourceChatId || !track.msgId || track.msgId <= 0) {
                  showToast('Пересылка доступна для треков из чатов или Избранного');
                  return;
                }
                setForwardTrackTarget({
                  sourceChatId: track.sourceChatId,
                  msgId: track.msgId,
                  title: track.performer ? `${track.performer} — ${track.title}` : track.title,
                });
              }}
              onForwardCover={(coverUrl, track) => {
                setForwardTrackTarget({
                  photoUrl: coverUrl,
                  photoFileName: track.title ? `${track.title}_cover` : 'cover',
                  title: track.performer ? `${track.performer} — ${track.title}` : track.title,
                  modalTitle: 'Переслать обложку',
                  toastLabel: 'Обложка',
                });
              }}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {toast && (
        <div
          role="status"
          data-no-flow=""
          className={`glass-popover fixed bottom-20 left-1/2 z-[110] flex -translate-x-1/2 items-center gap-2.5 rounded-2xl px-4 py-2 text-xs text-[#F3F4F6] animate-menu-in ${
            toast.onAction ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          {toast.onAction ? (
            <button
              type="button"
              onClick={() => toast.onAction?.()}
              className="flex items-center gap-2 text-left cursor-pointer"
            >
              <span>{toast.text}</span>
              {toast.actionLabel && (
                <span className="font-semibold text-[#7DD3FC]">
                  {toast.actionLabel}
                </span>
              )}
            </button>
          ) : (
            <span>{toast.text}</span>
          )}
        </div>
      )}

      <PasscodeLockScreen
        open={appLocked}
        onUnlock={() => setAppLocked(false)}
      />
    </div>
  );
}
