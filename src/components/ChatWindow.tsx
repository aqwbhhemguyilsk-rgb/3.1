
import React, {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {Api} from 'teleproto';
import {
  AppWindow,
  ArrowDown,
  ArrowLeft,
  ArrowUpToLine,
  BarChart3,
  Bell,
  BellOff,
  Bookmark,
  Calendar,
  CalendarClock,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Film,
  Forward,
  Image as ImageIcon,
  Keyboard,
  Loader2,
  Lock,
  Menu,
  Mic,
  MoreVertical,
  Palette,
  Paperclip,
  Pause,
  Pencil,
  Phone,
  Play,
  Radio,
  Reply,
  RotateCw,
  Search,
  Send,
  Settings,
  Smile,
  Sparkles,
  Square,
  Trash2,
  Type,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import type {
  AppTheme,
  BotMenuData,
  ChatDialog,
  ChatMessage,
  CustomEmojiEntityRef,
  GhostSettings,
  InlineBotEntity,
  InlineBotResultItem,
  InlineBotResultsResponse,
  InlineBotSwitchPm,
  MessageFormatEntityRef,
  MessageFormatType,
  UserProfile,
} from '../types/telegram';
import {
  fetchBotMenuData,
  openMiniAppGlobally,
} from '../services/botMiniAppService';
import {
  audioPlayer,
  buildMusicPlaylistItem,
  formatAudioTime,
  isMusicMessage,
} from '../services/audioPlayer';
import {
  fetchFreshUserStatus,
  getChatRemovalMeta,
  parseUserStatus,
  setChatNotifyMute,
  telegramService,
  type ParsedUserStatus,
} from '../services/telegramClient';
import type {ChatSearchFilterType} from '../services/chatSearch';
import {
  canForwardMessage,
  canForwardToDialog,
  checkChatWritePermissions,
  getForwardRequirementsForMessages,
  isChannelOrGroupCreateMessage,
  isServiceMessage,
  type ChatPermissionsState,
} from '../utils/chatPermissions';
import {
  downloadChatExportItemsFile,
  type ChatExportItem,
} from '../utils/chatExport';
import {ChatExportModal, type ChatExportModalStatus} from './ChatExportModal';
import {ChatStatsModal} from './ChatStatsModal';
import {Avatar} from './Avatar';
import {ForwardTargetModal, type ForwardChatTarget} from './ForwardTargetModal';
import {LinkActionModal, type LinkActionTarget} from './LinkActionModal';
import {PhotoEditorModal} from './PhotoEditorModal';
import {ChatStars} from './ChatStars';
import {MessageBubble, getButtonStyleClass, getReplySnippet} from './MessageBubble';
import {PinnedMessageBanner} from './PinnedMessageBanner';
import {isSendOnEnterEnabled} from '../utils/clientCustomization';
import {StickerPicker} from './StickerPicker';
import {StandardEmojiPicker} from './StandardEmojiPicker';
import {StickerPackModal} from './StickerPackModal';
import {EmojiPackModal, type SelectedCustomEmojiItem} from './EmojiPackModal';
import {PremiumEmojiInfoModal} from './PremiumEmojiInfoModal';
import {AnimatedCustomEmoji} from './AnimatedCustomEmoji';
import {ChatAttachAlert, type AttachSendItem} from './ChatAttachAlert';
import {ChatAppearanceModal} from './ChatAppearanceModal';
import {ChatWallpaperSheet} from './ChatWallpaperSheet';
import {
  getBgPresetById,
  getInBubblePresetById,
  getOutBubblePresetById,
  useChatAppearance,
} from '../services/chatAppearanceService';
import {
  fetchAndSyncPeerCloudWallpaper,
  getEffectiveChatCloudWallpaper,
  loadChatCloudWallpaper,
  loadGlobalCloudWallpaper,
  type AppliedCloudWallpaper,
} from '../services/cloudAppearanceService';
import {
  buildThemedPatternDataUrl,
  isDarkCssBackground,
  resolveThemePatternKey,
} from '../utils/telegramPattern';
import {
  ensureMessageEffectsLoaded,
  exportTelegramMessageLink,
  fetchAvailableMessageEffects,
  findMessageIdByDate,
  getCachedMessageEffects,
  resolveMessageEffectEmoticon,
  sendLiveLocationMessage,
  sendUploadedPhotoWithOptions,
  type MessageEffectItem,
} from '../services/messageExtrasService';
import {ForumTopicsBar} from './ForumTopicsBar';
import {GroupAdminModal} from './GroupAdminModal';
import {GroupCallOverlay} from './GroupCallOverlay';
import {
  ContactAttachModal,
  JumpToDateModal,
  MessageEffectBar,
} from './MessageExtrasModals';
import {InlineBotResultsPopup} from './InlineBotResultsPopup';
import {StickerSuggestPopup} from './StickerSuggestPopup';
import {
  fetchSuggestedStickersForQuery,
  getCachedSuggestedStickers,
  normalizeStickerQuery,
} from '../services/stickerSuggestService';
import {
  loadStickerEmojiPrefs,
  subscribeStickerEmojiPrefs,
} from '../utils/settingsPrefs';
import {
  createVoiceModProcessor,
  isVoiceModActiveFor,
  type VoiceModProcessor,
} from '../services/voiceModService';
import {
  getInlineBotResults,
  parseInlineBotQuery,
  resolveInlineBot,
  sendInlineBotResult,
  startInlineBotPm,
} from '../services/inlineBotService';
import {CommentsModal} from './CommentsModal';
import {MediaAlbumBubble} from './MediaAlbumBubble';
import {MediaViewer} from './MediaViewer';
import {
  buildAlbumPhotosMap,
  downloadMultipleMedia,
  downloadMultiplePhotos,
  getMessageGroupedId,
} from '../utils/mediaAlbum';
import {RoundVideoRecorder} from './RoundVideoRecorder';
import {
  fetchPinnedMessagesInChat,
  togglePinMessageInChat,
} from '../services/pinnedMessagesService';
import {resolveInputPeerForChat} from '../services/readReceipts';
import {fetchScheduledMessages} from '../services/scheduledMessagesService';
import {ScheduleMessageModal} from './ScheduleMessageModal';
import {ScheduledMessagesModal} from './ScheduledMessagesModal';
import {FormattingToolbar} from './FormattingToolbar';
import {
  normalizeFormatEntitiesForSend,
  shiftFormatEntities,
  toggleFormatEntityOnRange,
} from '../utils/textFormatting';
import {useLongPress} from '../utils/useLongPress';
import {
  copyTextToClipboard,
  hapticImpactLight,
  hapticImpactMedium,
  pushBackHandler,
  triggerHaptic,
} from '../utils/native';
import {
  classifyMediaError,
  ensureMediaPermissions,
  getBrowserPermissionHint,
  openAppPermissionSettings,
} from '../utils/permissions';
import {useShowTimeSeconds} from '../utils/timeFormat';
import {
  clearLocalDraft,
  getDraft,
  markDraftSynced,
  saveLocalDraft,
  type MessageDraft,
} from '../services/draftsService';
import {
  flushChatScrollPositions,
  loadChatScrollPosition,
  saveChatScrollPosition,
  type SavedScrollPosition,
} from '../services/storage';

interface ChatWindowProps {
  dialog: ChatDialog | null;
  isClosing?: boolean;
  typingAction?: string | null;
  onStatusUpdated?: (chatId: string, status: ParsedUserStatus) => void;
  allDialogs: ChatDialog[];
  messages: ChatMessage[];
  loading: boolean;
  hasMoreOlder?: boolean;
  loadingOlder?: boolean;
  hasMoreNewer?: boolean;
  loadingNewer?: boolean;
  isViewingSlice?: boolean;
  onLoadOlderMessages?: (chatId: string) => Promise<number>;
  onLoadNewerMessages?: (chatId: string) => Promise<number>;
  onReturnToLatest?: (chatId: string) => Promise<void>;
  sending: boolean;
  joiningChannel?: boolean;
  ghost: GhostSettings;
  onBack: () => void;
  onLoadFirstMessages?: (dialog: ChatDialog) => Promise<ChatMessage[]>;
  onLoadAroundMessage?: (chatId: string, msgId: number) => Promise<ChatMessage[]>;
  pendingJumpToMessage?: {chatId: string; msgId: number; nonce: number} | null;
  onConsumePendingJump?: (nonce: number) => void;
  pinnedRefreshVersion?: number;
  theme?: AppTheme;
  isPremium?: boolean;
  onSendMessage: (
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
  ) => Promise<boolean>;
  onEditMessage: (msgId: number, newText: string) => Promise<boolean>;
  onDeleteMessage: (msgId: number) => Promise<void>;
  onDeleteMessages?: (msgIds: number[], revoke?: boolean) => Promise<void>;
  onDeleteChat: (chatId: string, forEveryone: boolean) => Promise<boolean>;
  onForwardMessage: (
    targetChatId: string,
    msgId: number,
    options?: {dropAuthor?: boolean; dropMediaCaptions?: boolean}
  ) => Promise<boolean>;
  onForwardMessageMultiple?: (
    targetChatIds: string[],
    msgId: number,
    options?: {dropAuthor?: boolean; dropMediaCaptions?: boolean}
  ) => Promise<boolean>;
  onForwardMessagesMultiple?: (
    targetChatIds: string[],
    msgIds: number[],
    options?: {dropAuthor?: boolean; dropMediaCaptions?: boolean}
  ) => Promise<boolean>;
  onJoinChannel: (dialog: ChatDialog) => Promise<void>;
  onMuteChat?: (dialog: ChatDialog, muteSeconds: number | null) => Promise<void> | void;
  onSendFile: (
    file: File,
    caption: string,
    replyToMsgId?: number,
    forceDocument?: boolean
  ) => Promise<void>;
  onSendPhoto?: (
    file: File,
    caption: string,
    replyToMsgId: number | undefined,
    previewUrl: string,
    onProgress: (progress: number) => void
  ) => Promise<boolean>;
  onSendMediaAlbum?: (
    files: File[],
    caption: string,
    replyToMsgId: number | undefined,
    previewUrls: string[],
    onProgress: (progress: number) => void
  ) => Promise<boolean>;
  onSendVideo?: (
    file: File,
    caption: string,
    replyToMsgId: number | undefined,
    previewUrl: string,
    onProgress: (progress: number) => void
  ) => Promise<boolean>;
  onSendRoundVideo?: (
    file: File,
    duration: number,
    thumbFile: File | undefined,
    replyToMsgId: number | undefined
  ) => Promise<boolean>;
  onCancelUpload?: (msg: ChatMessage) => void;
  onSendVoice: (
    blob: Blob,
    durationSec: number,
    waveform?: number[],
    replyToMsgId?: number
  ) => Promise<void>;
  onSendSticker: (sticker: Api.Document, replyToMsgId?: number) => Promise<void>;
  onSendInlineResult?: (
    chatId: string,
    queryId: string,
    item: InlineBotResultItem,
    bot: InlineBotEntity,
    replyToMsgId?: number
  ) => void;
  onStartCall: (dialog: ChatDialog) => void;
  onTyping: () => void;
  onMarkAsRead: () => void;
  onOpenProfile: (dialog: ChatDialog) => void;
  onOpenUsername?: (username: string) => void;
  onOpenPhone?: (phone: string) => void;
  onOpenChatById?: (peerId: string, fallbackTitle?: string, isSelf?: boolean) => void;
  onOpenAvatar?: (info: {
    entityId: string;
    title: string;
    imageUrl: string;
    originRect?: {left: number; top: number; width: number; height: number};
  }) => void;
  onSaveToFavorites?: (msg: ChatMessage) => void;
  onOpenStoryReply?: (peerId: string, storyId: number, fallbackName?: string) => void | Promise<void>;
  onNotify: (msg: string) => void;
  isPeerBlocked?: boolean;
  onUnblockPeer?: (peerId: string, isBot: boolean) => Promise<void> | void;
  historyLoaded?: boolean;
  onStartBot?: (chatId: string, startPayload?: string) => Promise<boolean>;
  activeAccountId?: string;
  currentUser?: UserProfile | null;
}

const SEARCH_FILTER_CHIPS: ReadonlyArray<{id: ChatSearchFilterType; label: string}> = [
  {id: 'all', label: 'Все'},
  {id: 'photos', label: 'Фото'},
  {id: 'videos', label: 'Видео'},
  {id: 'files', label: 'Файлы'},
  {id: 'links', label: 'Ссылки'},
  {id: 'voice', label: 'Голосовые'},
];

function formatDateHeading(unixSec: number): string {
  const date = new Date(unixSec * 1000);
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();
  if (isToday) return 'Сегодня';

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear()
  ) {
    return 'Вчера';
  }
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : {year: 'numeric'}),
  });
}

interface PendingMediaItem {
  id: string;
  file: File;
  previewUrl: string;
  kind: 'photo' | 'video';
}

function isImageFile(file: File): boolean {
  return (
    file.type.startsWith('image/') ||
    /\.(jpe?g|png|webp|gif|bmp|heic)$/i.test(file.name)
  );
}

function isVideoFile(file: File): boolean {
  return (
    file.type.startsWith('video/') ||
    /\.(mp4|mov|webm|m4v|mkv|avi|3gp)$/i.test(file.name)
  );
}

function formatPreviewFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

export const ChatWindow: React.FC<ChatWindowProps> = ({
  dialog,
  isClosing = false,
  typingAction = null,
  onStatusUpdated,
  allDialogs,
  messages,
  loading,
  hasMoreOlder = false,
  loadingOlder = false,
  hasMoreNewer = false,
  loadingNewer = false,
  isViewingSlice = false,
  onLoadOlderMessages,
  onLoadNewerMessages,
  onReturnToLatest,
  sending,
  joiningChannel = false,
  ghost,
  onBack,
  onLoadFirstMessages,
  onLoadAroundMessage,
  pendingJumpToMessage,
  onConsumePendingJump,
  pinnedRefreshVersion = 0,
  theme = 'black-optimized',
  isPremium = false,
  onSendMessage,
  onEditMessage,
  onDeleteMessage,
  onDeleteMessages,
  onDeleteChat,
  onForwardMessage,
  onForwardMessageMultiple,
  onForwardMessagesMultiple,
  onJoinChannel,
  onMuteChat,
  onSendFile,
  onSendPhoto,
  onSendMediaAlbum,
  onSendVideo,
  onSendRoundVideo,
  onCancelUpload,
  onSendVoice,
  onSendSticker,
  onSendInlineResult,
  onStartCall,
  onTyping,
  onMarkAsRead,
  onOpenProfile,
  onOpenUsername,
  onOpenPhone,
  onOpenChatById,
  onOpenAvatar,
  onSaveToFavorites,
  onOpenStoryReply,
  onNotify,
  isPeerBlocked = false,
  onUnblockPeer,
  historyLoaded = false,
  onStartBot,
  activeAccountId,
  currentUser,
}) => {
  const [draft, setDraft] = useState('');
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [showStickers, setShowStickers] = useState(false);
  const [sendMenuOpen, setSendMenuOpen] = useState(false);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [scheduledQueueOpen, setScheduledQueueOpen] = useState(false);
  const [scheduledCount, setScheduledCount] = useState(0);
  const sendMenuRef = useRef<HTMLDivElement | null>(null);
  const [showFormatting, setShowFormatting] = useState(false);
  const [draftFormatEntities, setDraftFormatEntities] = useState<MessageFormatEntityRef[]>([]);
  const draftFormatEntitiesRef = useRef<MessageFormatEntityRef[]>([]);
  draftFormatEntitiesRef.current = draftFormatEntities;
  const savedSelectionRef = useRef<{start: number; end: number} | null>(null);
  const [showReplyKeyboard, setShowReplyKeyboard] = useState(false);
  const [botMenuData, setBotMenuData] = useState<BotMenuData | null>(null);
  const [showBotCommands, setShowBotCommands] = useState(false);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingRound, setRecordingRound] = useState(false);
  const [composerRecordMode, setComposerRecordMode] = useState<'voice' | 'video'>('voice');
  const [roundHoldReleaseNonce, setRoundHoldReleaseNonce] = useState(0);
  const [micPermError, setMicPermError] = useState<{
    message: string;
    hint?: string;
    canOpenSettings: boolean;
  } | null>(null);
  const roundHoldingRef = useRef(false);
  const roundPressedAtRef = useRef(0);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [liveLevels, setLiveLevels] = useState<number[]>([]);
  const [voicePreview, setVoicePreview] = useState<{
    blob: Blob;
    url: string;
    duration: number;
    waveform: number[];
    replyToId?: number;
  } | null>(null);
  const [voicePreviewPlaying, setVoicePreviewPlaying] = useState(false);
  const [voicePreviewTime, setVoicePreviewTime] = useState(0);
  const voicePreviewAudioRef = useRef<HTMLAudioElement | null>(null);
  const voicePreviewUrlRef = useRef<string | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [activeTopicId, setActiveTopicId] = useState<number | null>(null);
  const [silentSend, setSilentSend] = useState(false);
  const [showEffectsBar, setShowEffectsBar] = useState(false);
  const [effectsList, setEffectsList] = useState<MessageEffectItem[]>(() =>
    getCachedMessageEffects()
  );
  const [selectedEffectId, setSelectedEffectId] = useState<string | null>(null);
  const [jumpToDateOpen, setJumpToDateOpen] = useState(false);
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [groupAdminOpen, setGroupAdminOpen] = useState(false);
  const [groupCallOpen, setGroupCallOpen] = useState(false);
  const [mediaSpoiler, setMediaSpoiler] = useState(false);
  const [mediaTtlSeconds, setMediaTtlSeconds] = useState<number | undefined>(undefined);
  const [cloudWp, setCloudWp] = useState<AppliedCloudWallpaper | null>(() => {
    if (dialog?.id) {
      const raw = loadChatCloudWallpaper(dialog.id);
      if (raw?.clearedByUser) return null;
      if (raw) return raw;
    }
    return loadGlobalCloudWallpaper();
  });
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [forwardingMsg, setForwardingMsg] = useState<ChatMessage | null>(null);
  const [bulkForwardIds, setBulkForwardIds] = useState<number[] | null>(null);
  const [activeLinkAction, setActiveLinkAction] = useState<LinkActionTarget | null>(null);
  const [forwardingLinkUrl, setForwardingLinkUrl] = useState<string | null>(null);
  const [togglingMute, setTogglingMute] = useState(false);
  const [unblockingPeer, setUnblockingPeer] = useState(false);
  const [startingBot, setStartingBot] = useState(false);
  const [dismissedBotStartChatIds, setDismissedBotStartChatIds] = useState<Set<string>>(
    () => new Set()
  );
  const [activePhotoViewer, setActivePhotoViewer] = useState<{
    message: ChatMessage;
    photoUrl: string;
  } | null>(null);
  const [activeStickerSet, setActiveStickerSet] = useState<Api.TypeInputStickerSet | null>(null);
  const [activeEmojiPack, setActiveEmojiPack] = useState<{
    documentId?: string | null;
    stickerset?: Api.TypeInputStickerSet | null;
  } | null>(null);
  const [showPremiumEmojiInfo, setShowPremiumEmojiInfo] = useState(false);
  const [activeCommentsPost, setActiveCommentsPost] = useState<ChatMessage | null>(null);
  const [commentCountOverrides, setCommentCountOverrides] = useState<Record<number, number>>({});
  const [draftCustomEmojis, setDraftCustomEmojis] = useState<
    Array<{uid: string; documentId: string; alt: string; isFree: boolean; offset: number}>
  >([]);
  const draftCustomEmojisRef = useRef(draftCustomEmojis);
  draftCustomEmojisRef.current = draftCustomEmojis;
  const replyToRef = useRef<ChatMessage | null>(null);
  replyToRef.current = replyTo;
  const editingMsgRef = useRef<ChatMessage | null>(null);
  editingMsgRef.current = editingMsg;
  const activeAccountIdRef = useRef(activeAccountId);
  activeAccountIdRef.current = activeAccountId;
  const lastDraftChatIdRef = useRef<string | null>(null);
  const draftServerTimerRef = useRef<number | null>(null);
  const draftHydratingRef = useRef(false);
  const scrollRestorePendingChatRef = useRef<string | null>(null);
  const scrollRestoreTargetRef = useRef<(SavedScrollPosition & {chatId: string}) | null>(null);
  const scrollRestoreSettleTimersRef = useRef<number[]>([]);
  const messageListContentRef = useRef<HTMLDivElement | null>(null);
  const firstMsgId = messages[0]?.id ?? 0;
  const latestMsgId = messages[messages.length - 1]?.id ?? 0;
  const dialogLatestMsgIdRef = useRef<number>(0);
  dialogLatestMsgIdRef.current = Math.max(
    dialog?.lastMessageId ?? 0,
    latestMsgId
  );
  const [pinnedMessages, setPinnedMessages] = useState<Api.Message[]>([]);

  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteChatOpen, setDeleteChatOpen] = useState(false);
  const [deleteForBoth, setDeleteForBoth] = useState(false);
  const [deletingChat, setDeletingChat] = useState(false);
  const [msgSelectMode, setMsgSelectMode] = useState(false);
  const [selectedMsgIds, setSelectedMsgIds] = useState<Set<number>>(() => new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const rowHoldTimerRef = useRef<number | null>(null);
  const rowHoldStartRef = useRef<{x: number; y: number; pointerId: number} | null>(null);
  const suppressSelectClickUntilRef = useRef<number>(0);
  const [floatingDateLabel, setFloatingDateLabel] = useState<string>('');
  const [floatingDateVisible, setFloatingDateVisible] = useState(false);
  const floatingDateHideTimerRef = useRef<number | null>(null);
  const floatingDateDupHiddenRef = useRef(false);
  const autoOlderThrottleRef = useRef<number>(0);
  const autoNewerThrottleRef = useRef<number>(0);
  const [olderLoadError, setOlderLoadError] = useState(false);
  const [newerLoadError, setNewerLoadError] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFilter, setSearchFilter] = useState<ChatSearchFilterType>('all');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchMatchIds, setSearchMatchIds] = useState<number[]>([]);
  const [searchRemoteMessages, setSearchRemoteMessages] = useState<ChatMessage[]>([]);
  const [searchTotalCount, setSearchTotalCount] = useState<number>(0);
  const [searchActiveIdx, setSearchActiveIdx] = useState(0);
  const [chatTotalMessagesCount, setChatTotalMessagesCount] = useState<number | null>(null);
  const [chatTotalMessagesLoading, setChatTotalMessagesLoading] = useState(false);
  const [isJumpingToFirst, setIsJumpingToFirst] = useState(false);
  const [statsModalOpen, setStatsModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportStatus, setExportStatus] = useState<ChatExportModalStatus>('loading');
  const [exportProgressCount, setExportProgressCount] = useState(0);
  const [exportTotalCount, setExportTotalCount] = useState<number | null>(null);
  const [exportOldestDate, setExportOldestDate] = useState<number | null>(null);
  const [exportNewestDate, setExportNewestDate] = useState<number | null>(null);
  const [exportFloodWaitSec, setExportFloodWaitSec] = useState<number | null>(null);
  const [exportStartedAt, setExportStartedAt] = useState<number | null>(null);
  const [exportIsPartial, setExportIsPartial] = useState(false);
  const [exportSaving, setExportSaving] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);
  const exportSnapshotGetterRef = useRef<(() => ChatExportItem[]) | null>(null);
  const exportCompletedItemsRef = useRef<ChatExportItem[] | null>(null);
  const exportDialogRef = useRef<ChatDialog | null>(null);
  const isExportingChat = exportModalOpen && exportStatus === 'loading';
  const [highlightedMessageId, setHighlightedMessageId] = useState<number | null>(null);
  const [pendingMedia, setPendingMedia] = useState<PendingMediaItem[]>([]);
  const [activeMediaIdx, setActiveMediaIdx] = useState(0);
  const [editingMediaIdx, setEditingMediaIdx] = useState<number | null>(null);
  const [mediaCaption, setMediaCaption] = useState('');
  const [showMediaCaptionEmoji, setShowMediaCaptionEmoji] = useState(false);
  const [sendingMedia, setSendingMedia] = useState(false);
  const [edgeSwipeX, setEdgeSwipeX] = useState(0);
  const [isEdgeSwiping, setIsEdgeSwiping] = useState(false);
  const [suppressEnterAnimChatId, setSuppressEnterAnimChatId] = useState<string | null>(null);

  const edgeStartXRef = useRef<number | null>(null);
  const edgeStartYRef = useRef<number | null>(null);
  const edgeLockedRef = useRef<boolean | null>(null);
  const edgeModeRef = useRef<'left-exit' | 'right-exit' | null>(null);
  const edgeHapticDoneRef = useRef(false);
  const edgeSwipeXRef = useRef(0);
  edgeSwipeXRef.current = edgeSwipeX;

  const [showAttachAlert, setShowAttachAlert] = useState(false);
  const [showAppearanceModal, setShowAppearanceModal] = useState(false);
  const [showWallpaperSheet, setShowWallpaperSheet] = useState(false);
  const chatAppearance = useChatAppearance(dialog?.id ?? '', currentUser?.id);
  const chatBgPreset = getBgPresetById(chatAppearance.bgPreset);
  const chatOutBubbleClass = getOutBubblePresetById(chatAppearance.outBubblePreset).bubbleClass;
  const chatInBubbleClass = getInBubblePresetById(chatAppearance.inBubblePreset).bubbleClass;

  const scrollRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mediaCaptionRef = useRef<HTMLTextAreaElement>(null);
  const menuRootRef = useRef<HTMLDivElement>(null);
  const lastTypingSentRef = useRef(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const voiceModProcRef = useRef<VoiceModProcessor | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const levelTimerRef = useRef<number | null>(null);
  const recordActionTimerRef = useRef<number | null>(null);
  const recordedSamplesRef = useRef<number[]>([]);
  const chunksRef = useRef<BlobPart[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartedAtRef = useRef(0);
  const micPressedAtRef = useRef(0);
  const micHoldingRef = useRef(false);
  const recordHoldTimerRef = useRef<number | null>(null);
  const recordHoldTriggeredRef = useRef(false);
  const recordSuppressClickRef = useRef(false);
  const recordPointerStartRef = useRef<{x: number; y: number; mode: 'voice' | 'video'} | null>(null);
  const sendOnStopRef = useRef(false);
  const messagesRef = useRef<ChatMessage[]>(messages);
  messagesRef.current = messages;
  const activeDialogIdRef = useRef<string | null>(dialog?.id ?? null);
  activeDialogIdRef.current = dialog?.id ?? null;
  const dialogRef = useRef<ChatDialog | null>(dialog);
  dialogRef.current = dialog;
  const isNearBottomRef = useRef(true);
  const initialBottomLockedRef = useRef(true);
  const chatOpenGuardUntilRef = useRef(0);
  const bottomSettleTimersRef = useRef<number[]>([]);
  const lastScrolledChatRef = useRef<string | null>(null);
  const lastLatestMsgIdRef = useRef<number | null>(null);
  const lastFirstMsgIdRef = useRef<number | null>(null);
  const prependRestoreRef = useRef<{
    chatId: string;
    scrollHeight: number;
    scrollTop: number;
    firstMsgId: number | null;
    msgCount: number;
    anchorMsgId: number | null;
    anchorOffsetTop: number;
  } | null>(null);
  const prependRestoredThisRenderRef = useRef(false);
  const skipAutoScrollRef = useRef(false);
  const appendingNewerRef = useRef(false);
  const prevHasMoreNewerRef = useRef(hasMoreNewer);
  const prevIsViewingSliceRef = useRef(isViewingSlice);
  const prevLoadingNewerRef = useRef(loadingNewer);
  const lastJumpedSearchMsgIdRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const jumpScrollTimerRef = useRef<number | null>(null);
  const searchScrollRafRef = useRef<number | null>(null);
  const searchFocusTimerRef = useRef<number | null>(null);
  const activeSearchMsgIdRef = useRef<number | null>(null);

  const clearBottomSettleTimers = useCallback(() => {
    for (const id of bottomSettleTimersRef.current) {
      window.clearTimeout(id);
    }
    bottomSettleTimersRef.current = [];
  }, []);

  const clearScrollRestoreTimers = useCallback(() => {
    for (const tid of scrollRestoreSettleTimersRef.current) {
      window.clearTimeout(tid);
    }
    scrollRestoreSettleTimersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearBottomSettleTimers();
      clearScrollRestoreTimers();
      flushChatScrollPositions(activeAccountIdRef.current);
    };
  }, [clearBottomSettleTimers, clearScrollRestoreTimers]);

  const cancelSmoothScroll = useCallback(() => {
    if (searchScrollRafRef.current !== null) {
      window.cancelAnimationFrame(searchScrollRafRef.current);
      searchScrollRafRef.current = null;
    }
  }, []);

  const handleUserScrollIntent = useCallback(() => {
    cancelSmoothScroll();
    initialBottomLockedRef.current = false;
    chatOpenGuardUntilRef.current = 0;
    if (scrollRef.current) {
      scrollRef.current.style.overflowAnchor = '';
    }
    clearBottomSettleTimers();
    clearScrollRestoreTimers();
  }, [cancelSmoothScroll, clearBottomSettleTimers, clearScrollRestoreTimers]);

  const smoothScrollContainerToY = useCallback(
    (container: HTMLDivElement, rawTargetTop: number, fastJumpFar = true) => {
      cancelSmoothScroll();
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      const targetTop = Math.max(0, Math.min(maxScroll, rawTargetTop));
      let startTop = container.scrollTop;
      let delta = targetTop - startTop;

      if (Math.abs(delta) < 1.5) {
        container.scrollTop = targetTop;
        return;
      }

      // Telegram Android fast-jump trick: skip huge distances first, then glide smoothly
      const viewH = Math.max(320, container.clientHeight);
      if (fastJumpFar && Math.abs(delta) > viewH * 2.2) {
        startTop =
          delta > 0
            ? Math.max(0, targetTop - viewH * 1.25)
            : Math.min(maxScroll, targetTop + viewH * 1.25);
        container.scrollTop = startTop;
        delta = targetTop - startTop;
      }

      const duration = Math.max(190, Math.min(360, Math.abs(delta) * 0.42));
      const startTime = performance.now();

      const step = (now: number) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / duration);
        // CubicBezier / EASE_OUT_QUINT for silky deceleration on Android 60-120Hz
        const eased = 1 - Math.pow(1 - t, 5);
        container.scrollTop = startTop + delta * eased;
        if (t < 1) {
          searchScrollRafRef.current = window.requestAnimationFrame(step);
        } else {
          container.scrollTop = targetTop;
          searchScrollRafRef.current = null;
        }
      };

      searchScrollRafRef.current = window.requestAnimationFrame(step);
    },
    [cancelSmoothScroll]
  );

  const smoothScrollToElement = useCallback(
    (container: HTMLDivElement, targetEl: HTMLElement) => {
      const containerRect = container.getBoundingClientRect();
      const elRect = targetEl.getBoundingClientRect();
      const currentTop = container.scrollTop;
      const targetCenterOffset =
        elRect.top - containerRect.top - (container.clientHeight - elRect.height) / 2;
      smoothScrollContainerToY(container, currentTop + targetCenterOffset, true);
    },
    [smoothScrollContainerToY]
  );

  useEffect(() => {
    return () => {
      cancelSmoothScroll();
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
      if (jumpScrollTimerRef.current !== null) {
        window.clearTimeout(jumpScrollTimerRef.current);
      }
      if (searchFocusTimerRef.current !== null) {
        window.clearTimeout(searchFocusTimerRef.current);
      }
    };
  }, [cancelSmoothScroll]);

  const showSeconds = useShowTimeSeconds();

  const chatPerms = useMemo<ChatPermissionsState>(() => {
    if (!dialog) {
      return {canWrite: true, isBroadcastChannel: false, isLeftChannel: false};
    }
    if (dialog.entity) {
      const perms = checkChatWritePermissions(dialog.entity);
      if (perms.isBroadcastChannel) {
        return {
          ...perms,
          isLeftChannel:
            dialog.isLeft === false ? false : perms.isLeftChannel || Boolean(dialog.isLeft),
        };
      }
      return perms;
    }
    if (dialog.isChannel) {
      return {
        canWrite: false,
        isBroadcastChannel: true,
        isLeftChannel: Boolean(dialog.isLeft),
        canDeleteMessages: false,
      };
    }
    if (dialog.isLeft && dialog.isGroup) {
      return {
        canWrite: false,
        isBroadcastChannel: false,
        isLeftChannel: true,
        restrictionReason: 'Вы не состоите в этом чате',
      };
    }
    return {canWrite: true, isBroadcastChannel: false, isLeftChannel: false};
  }, [dialog, dialog?.entity, dialog?.isChannel, dialog?.isGroup, dialog?.isLeft]);

  const isBotDialog = useMemo(
    () =>
      Boolean(
        dialog &&
          (dialog.isBot ||
            (dialog.entity instanceof Api.User && dialog.entity.bot) ||
            Boolean((dialog.entity as {bot?: boolean} | undefined)?.bot))
      ),
    [dialog]
  );

  useEffect(() => {
    setActiveCommentsPost(null);
    setActivePhotoViewer(null);
    setCommentCountOverrides({});
    const id = dialog?.id;
    if (id) {
      setDismissedBotStartChatIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }, [dialog?.id]);

  useEffect(() => {
    const id = dialog?.id;
    if (!id || !isPeerBlocked) return;
    setDismissedBotStartChatIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, [dialog?.id, isPeerBlocked]);

  // Pre-warm and persistently cache group chat sender avatars (memory + IndexedDB Data & Storage)
  useEffect(() => {
    if (!dialog?.isGroup || messages.length === 0) return;
    const senderIds: string[] = [];
    const seen = new Set<string>();
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (!m || m.out || !m.senderId || seen.has(m.senderId)) continue;
      seen.add(m.senderId);
      senderIds.push(m.senderId);
      if (senderIds.length >= 60) break;
    }
    if (senderIds.length > 0) {
      telegramService.prefetchAvatars(senderIds, 'normal');
    }
  }, [dialog?.id, dialog?.isGroup, messages]);

  const handleOpenUserProfileById = useCallback(
    (userId: string, title: string) => {
      if (!dialog || !userId) return;
      onOpenProfile({
        ...dialog,
        id: userId,
        title: title || 'Участник',
      });
    },
    [dialog, onOpenProfile]
  );

  const handleCommentCountChange = useCallback((postMsgId: number, nextCount: number) => {
    setCommentCountOverrides((prev) =>
      prev[postMsgId] === nextCount ? prev : {...prev, [postMsgId]: nextCount}
    );
  }, []);

  const [localStatus, setLocalStatus] = useState<ParsedUserStatus | null>(() => {
    if (!dialog || dialog.isSaved || dialog.isGroup || dialog.isChannel) return null;
    if (dialog.isBot) return {isOnline: false, statusText: 'бот'};
    const isOnline = Boolean(dialog.isOnline ?? dialog.online);
    return {
      isOnline,
      statusText:
        dialog.statusText || (isOnline ? 'в сети' : 'был(а) недавно'),
      wasOnline: dialog.wasOnline,
    };
  });

  const onStatusUpdatedRef = useRef(onStatusUpdated);
  onStatusUpdatedRef.current = onStatusUpdated;

  const isPrivateUserChat = Boolean(
    dialog && !dialog.isSaved && !dialog.isGroup && !dialog.isChannel && !dialog.isBot
  );

  // Sync status whenever real-time dialog props change (e.g. UpdateUserStatus)
  useEffect(() => {
    if (!dialog || dialog.isSaved || dialog.isGroup || dialog.isChannel) {
      setLocalStatus(null);
      return;
    }
    if (dialog.isBot) {
      setLocalStatus({isOnline: false, statusText: 'бот'});
      return;
    }
    const isOnline = Boolean(dialog.isOnline ?? dialog.online);
    setLocalStatus({
      isOnline,
      statusText: dialog.statusText || (isOnline ? 'в сети' : 'был(а) недавно'),
      wasOnline: dialog.wasOnline,
    });
  }, [
    dialog?.id,
    dialog?.isSaved,
    dialog?.isGroup,
    dialog?.isChannel,
    dialog?.isBot,
    dialog?.online,
    dialog?.isOnline,
    dialog?.statusText,
    dialog?.wasOnline,
  ]);

  // Fetch fresh entity status immediately on opening any chat
  useEffect(() => {
    if (!dialog?.id || dialog.isSaved || dialog.isGroup || dialog.isChannel) {
      return;
    }
    let cancelled = false;
    const chatId = dialog.id;

    const loadFresh = async () => {
      const client = telegramService.getRawClient();
      if (!client) return;
      const fresh = await fetchFreshUserStatus(client, chatId);
      if (cancelled || !fresh) return;
      setLocalStatus(fresh);
      onStatusUpdatedRef.current?.(chatId, fresh);
    };

    void loadFresh();
    return () => {
      cancelled = true;
    };
  }, [dialog?.id, dialog?.isSaved, dialog?.isGroup, dialog?.isChannel]);

  // Recalculate relative "был(а) X минут назад" status every 20 seconds when visible
  useEffect(() => {
    if (!isPrivateUserChat) return;
    const recalc = () => {
      if (document.hidden) return;
      setLocalStatus((prev) => {
        if (!prev || prev.isOnline || !prev.wasOnline) return prev;
        const next = parseUserStatus({
          status: new Api.UserStatusOffline({wasOnline: prev.wasOnline}),
        });
        if (next.statusText === prev.statusText && next.isOnline === prev.isOnline) {
          return prev;
        }
        return next;
      });
    };
    const intervalId = window.setInterval(recalc, 20000);
    document.addEventListener('visibilitychange', recalc);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', recalc);
    };
  }, [isPrivateUserChat, dialog?.id]);

  const headerIsOnline = isPrivateUserChat
    ? Boolean(localStatus?.isOnline ?? dialog?.isOnline ?? dialog?.online)
    : false;

  const offlineWasOnline = localStatus?.wasOnline ?? dialog?.wasOnline;
  const formattedOfflineStatus =
    isPrivateUserChat && !headerIsOnline && offlineWasOnline
      ? parseUserStatus(
          {status: new Api.UserStatusOffline({wasOnline: offlineWasOnline})},
          showSeconds
        ).statusText
      : localStatus?.statusText || dialog?.statusText || 'был(а) недавно';

  const headerStatusText = dialog?.isSaved
    ? 'Облачное хранилище'
    : dialog?.isChannel
      ? dialog.participantsCount
        ? `Канал · ${dialog.participantsCount.toLocaleString('ru-RU')} подп.`
        : 'Канал'
      : dialog?.isGroup
        ? dialog.participantsCount
          ? `Группа · ${dialog.participantsCount.toLocaleString('ru-RU')} уч.`
          : 'Группа'
        : dialog?.isBot
          ? 'бот'
          : headerIsOnline
            ? 'в сети'
            : formattedOfflineStatus;

  const stopRecordingResources = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (levelTimerRef.current !== null) {
      window.clearInterval(levelTimerRef.current);
      levelTimerRef.current = null;
    }
    if (recordActionTimerRef.current !== null) {
      window.clearInterval(recordActionTimerRef.current);
      recordActionTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (voiceModProcRef.current) {
      voiceModProcRef.current.dispose();
      voiceModProcRef.current = null;
    }
    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) {
        track.stop();
      }
      micStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    micHoldingRef.current = false;
    setRecording(false);
    setRecordSeconds(0);
    setLiveLevels([]);
  };

  const clearVoicePreview = useCallback(() => {
    if (voicePreviewAudioRef.current) {
      try {
        voicePreviewAudioRef.current.pause();
        voicePreviewAudioRef.current.removeAttribute('src');
        voicePreviewAudioRef.current.load();
      } catch {
        // ignore
      }
      voicePreviewAudioRef.current = null;
    }
    if (voicePreviewUrlRef.current) {
      try {
        URL.revokeObjectURL(voicePreviewUrlRef.current);
      } catch {
        // ignore
      }
      voicePreviewUrlRef.current = null;
    }
    setVoicePreview(null);
    setVoicePreviewPlaying(false);
    setVoicePreviewTime(0);
  }, []);

  const capturePrependAnchor = useCallback((el: HTMLDivElement, chatId: string) => {
    const containerRect = el.getBoundingClientRect();
    let anchorMsgId: number | null = null;
    let anchorOffsetTop = 0;
    const rows = el.querySelectorAll<HTMLElement>('[data-message-id]');
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rect = row.getBoundingClientRect();
      if (rect.bottom > containerRect.top + 4) {
        const rawId = Number(row.dataset.messageId);
        if (Number.isFinite(rawId) && rawId > 0) {
          anchorMsgId = rawId;
          anchorOffsetTop = rect.top - containerRect.top;
          break;
        }
      }
    }
    prependRestoreRef.current = {
      chatId,
      scrollHeight: el.scrollHeight,
      scrollTop: el.scrollTop,
      firstMsgId: messagesRef.current[0]?.id ?? null,
      msgCount: messagesRef.current.length,
      anchorMsgId,
      anchorOffsetTop,
    };
  }, []);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    const restore = prependRestoreRef.current;
    if (!el || !dialog?.id || !restore) return;
    if (restore.chatId !== dialog.id) {
      prependRestoreRef.current = null;
      return;
    }
    const curFirstId = messages[0]?.id ?? null;
    if (curFirstId !== restore.firstMsgId || messages.length > restore.msgCount) {
      let restoredByAnchor = false;
      if (restore.anchorMsgId !== null) {
        const anchorEl = el.querySelector<HTMLElement>(
          `[data-message-id="${restore.anchorMsgId}"]`
        );
        if (anchorEl) {
          const containerRect = el.getBoundingClientRect();
          const anchorRect = anchorEl.getBoundingClientRect();
          const nextOffset = anchorRect.top - containerRect.top;
          const shift = nextOffset - restore.anchorOffsetTop;
          if (Math.abs(shift) > 0.5) {
            el.scrollTop += shift;
          }
          restoredByAnchor = true;
        }
      }
      if (!restoredByAnchor) {
        const delta = el.scrollHeight - restore.scrollHeight;
        if (delta > 0) {
          el.scrollTop = restore.scrollTop + delta;
        }
      }
      prependRestoredThisRenderRef.current = true;
      prependRestoreRef.current = null;
    }
  }, [dialog?.id, messages]);

  const applyAnchorScroll = useCallback(
    (el: HTMLDivElement, anchorMsgId: number, anchorOffset: number): boolean => {
      const anchorEl = el.querySelector<HTMLElement>(`[data-message-id="${anchorMsgId}"]`);
      if (!anchorEl) return false;
      const containerRect = el.getBoundingClientRect();
      const anchorRect = anchorEl.getBoundingClientRect();
      const shift = anchorRect.top - containerRect.top - anchorOffset;
      if (Math.abs(shift) > 0.5) {
        el.scrollTop += shift;
      }
      return true;
    },
    []
  );

  // Restore saved scrolled-up position OR pin immediately to newest message BEFORE paint
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !dialog?.id) return;

    const switchedChat = lastScrolledChatRef.current !== dialog.id;
    const list = messagesRef.current;
    const firstMsg = list[0];
    const firstId = firstMsg?.id ?? null;
    const latestMsg = list[list.length - 1];
    const latestId = latestMsg?.id ?? null;
    const currentLatestId = Math.max(dialog.lastMessageId ?? 0, latestId ?? 0);

    const wasSliceBefore =
      prevHasMoreNewerRef.current || prevIsViewingSliceRef.current || prevLoadingNewerRef.current;
    const wasPrepended =
      !switchedChat &&
      (prependRestoredThisRenderRef.current ||
        (firstId !== null &&
          lastFirstMsgIdRef.current !== null &&
          firstId !== lastFirstMsgIdRef.current &&
          latestId === lastLatestMsgIdRef.current));
    const wasAppendedNewerSlice =
      !switchedChat &&
      (appendingNewerRef.current ||
        (latestId !== null &&
          lastLatestMsgIdRef.current !== null &&
          latestId !== lastLatestMsgIdRef.current &&
          (hasMoreNewer || isViewingSlice || loadingNewer || wasSliceBefore)));
    const isNewOutgoing =
      Boolean(latestMsg?.out) &&
      latestId !== null &&
      latestId !== lastLatestMsgIdRef.current &&
      !wasAppendedNewerSlice &&
      !wasSliceBefore;

    prependRestoredThisRenderRef.current = false;

    if (switchedChat) {
      flushChatScrollPositions(activeAccountIdRef.current);
      clearScrollRestoreTimers();
      clearBottomSettleTimers();
      prependRestoreRef.current = null;
      appendingNewerRef.current = false;
      cancelSmoothScroll();
      if (!pendingJumpToMessage) {
        const saved = loadChatScrollPosition(dialog.id, activeAccountIdRef.current);
        const hasNewMessages =
          (dialog.unreadCount ?? 0) > 0 ||
          Boolean(saved?.latestMsgId && currentLatestId > saved.latestMsgId);
        if (saved && !saved.isNearBottom && !hasNewMessages) {
          scrollRestorePendingChatRef.current = dialog.id;
          scrollRestoreTargetRef.current = {...saved, chatId: dialog.id};
          initialBottomLockedRef.current = false;
          chatOpenGuardUntilRef.current = 0;
          skipAutoScrollRef.current = true;
          el.style.overflowAnchor = '';
        } else {
          scrollRestorePendingChatRef.current = null;
          scrollRestoreTargetRef.current = null;
          skipAutoScrollRef.current = false;
          initialBottomLockedRef.current = true;
          chatOpenGuardUntilRef.current = Date.now() + 700;
          el.style.overflowAnchor = 'none';
        }
      } else {
        scrollRestorePendingChatRef.current = null;
        scrollRestoreTargetRef.current = null;
        skipAutoScrollRef.current = false;
        initialBottomLockedRef.current = false;
        chatOpenGuardUntilRef.current = 0;
        el.style.overflowAnchor = '';
      }
    }

    const target = scrollRestoreTargetRef.current;
    if (target && target.chatId === dialog.id && !isNewOutgoing) {
      const hasNewNow =
        (dialog.unreadCount ?? 0) > 0 ||
        Boolean(target.latestMsgId && currentLatestId > target.latestMsgId);
      if (hasNewNow) {
        clearScrollRestoreTimers();
        scrollRestoreTargetRef.current = null;
        scrollRestorePendingChatRef.current = null;
        skipAutoScrollRef.current = false;
        initialBottomLockedRef.current = true;
        chatOpenGuardUntilRef.current = Date.now() + 500;
        el.style.overflowAnchor = 'none';
        el.scrollTop = el.scrollHeight;
        isNearBottomRef.current = true;
        setShowScrollBtn(false);
        lastScrolledChatRef.current = dialog.id;
        lastFirstMsgIdRef.current = firstId;
        lastLatestMsgIdRef.current = latestId;
        prevHasMoreNewerRef.current = hasMoreNewer;
        prevIsViewingSliceRef.current = isViewingSlice;
        prevLoadingNewerRef.current = loadingNewer;
        return;
      }

      if (list.length === 0) {
        lastScrolledChatRef.current = dialog.id;
        prevHasMoreNewerRef.current = hasMoreNewer;
        prevIsViewingSliceRef.current = isViewingSlice;
        prevLoadingNewerRef.current = loadingNewer;
        return;
      }

      let restored = false;
      if (target.anchorMsgId && target.anchorMsgId > 0) {
        restored = applyAnchorScroll(el, target.anchorMsgId, target.anchorOffset ?? 0);
        if (restored) {
          const anchorId = target.anchorMsgId;
          const anchorOff = target.anchorOffset ?? 0;
          const targetChatId = dialog.id;
          clearScrollRestoreTimers();
          const realign = () => {
            const curEl = scrollRef.current;
            if (!curEl || activeDialogIdRef.current !== targetChatId) return;
            applyAnchorScroll(curEl, anchorId, anchorOff);
            const dist = curEl.scrollHeight - curEl.scrollTop - curEl.clientHeight;
            const near = dist < 160 && !hasMoreNewer && !isViewingSlice;
            isNearBottomRef.current = near;
            setShowScrollBtn(dist > 240 || isViewingSlice || hasMoreNewer);
          };
          scrollRestoreSettleTimersRef.current = [
            window.setTimeout(realign, 120),
            window.setTimeout(realign, 320),
          ];
        }
      }

      if (!restored && !loading) {
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        el.scrollTop = Math.max(0, Math.min(maxScroll, target.scrollTop));
        restored = true;
      }

      if (restored) {
        const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
        const near = dist < 160 && !hasMoreNewer && !isViewingSlice;
        isNearBottomRef.current = near;
        setShowScrollBtn(dist > 240 || isViewingSlice || hasMoreNewer);
        lastScrolledChatRef.current = dialog.id;
        lastFirstMsgIdRef.current = firstId;
        lastLatestMsgIdRef.current = latestId;
        if (!loading) {
          scrollRestoreTargetRef.current = null;
          scrollRestorePendingChatRef.current = null;
          skipAutoScrollRef.current = false;
        }
      } else {
        lastScrolledChatRef.current = dialog.id;
      }
      prevHasMoreNewerRef.current = hasMoreNewer;
      prevIsViewingSliceRef.current = isViewingSlice;
      prevLoadingNewerRef.current = loadingNewer;
      return;
    }

    const hasPendingRestore =
      scrollRestorePendingChatRef.current === dialog.id ||
      scrollRestoreTargetRef.current?.chatId === dialog.id;

    const shouldSkipScroll =
      (hasPendingRestore && !isNewOutgoing) ||
      (skipAutoScrollRef.current && !switchedChat) ||
      wasPrepended ||
      wasAppendedNewerSlice;

    prevHasMoreNewerRef.current = hasMoreNewer;
    prevIsViewingSliceRef.current = isViewingSlice;
    prevLoadingNewerRef.current = loadingNewer;

    if (shouldSkipScroll) {
      if (switchedChat) {
        lastScrolledChatRef.current = dialog.id;
      }
      if (!loadingNewer && latestId !== lastLatestMsgIdRef.current) {
        appendingNewerRef.current = false;
      }
      lastFirstMsgIdRef.current = firstId;
      lastLatestMsgIdRef.current = latestId;
      return;
    }

    const shouldPinBottom =
      !pendingJumpToMessage &&
      !hasMoreNewer &&
      !isViewingSlice &&
      (switchedChat ||
        isNewOutgoing ||
        initialBottomLockedRef.current ||
        isNearBottomRef.current);

    if (shouldPinBottom) {
      if (initialBottomLockedRef.current || switchedChat) {
        el.style.overflowAnchor = 'none';
      }
      lastScrolledChatRef.current = dialog.id;
      lastFirstMsgIdRef.current = firstId;
      lastLatestMsgIdRef.current = latestId;
      el.scrollTop = el.scrollHeight;
      isNearBottomRef.current = true;
      setShowScrollBtn(false);

      if (switchedChat || isNewOutgoing) {
        clearBottomSettleTimers();
        const chatIdNow = dialog.id;
        window.requestAnimationFrame(() => {
          const curEl = scrollRef.current;
          if (
            !curEl ||
            activeDialogIdRef.current !== chatIdNow ||
            (!initialBottomLockedRef.current && !isNearBottomRef.current)
          ) {
            return;
          }
          curEl.scrollTop = curEl.scrollHeight;
          isNearBottomRef.current = true;
          setShowScrollBtn(false);
        });
      }
    } else {
      if (switchedChat) {
        lastScrolledChatRef.current = dialog.id;
      }
      lastFirstMsgIdRef.current = firstId;
      lastLatestMsgIdRef.current = latestId;
    }
  }, [
    dialog?.id,
    dialog?.lastMessageId,
    dialog?.unreadCount,
    messages.length,
    firstMsgId,
    latestMsgId,
    loading,
    hasMoreNewer,
    isViewingSlice,
    loadingNewer,
    pendingJumpToMessage,
    applyAnchorScroll,
    cancelSmoothScroll,
    clearScrollRestoreTimers,
    clearBottomSettleTimers,
  ]);

  // Keep pinned smoothly to the newest message while images/videos/stickers/fonts expand on chat open
  useEffect(() => {
    const contentEl = messageListContentRef.current;
    const scrollEl = scrollRef.current;
    if (!contentEl || !scrollEl || !dialog?.id) return;
    if (typeof ResizeObserver === 'undefined') return;

    const chatIdNow = dialog.id;
    const ro = new ResizeObserver(() => {
      const curScroll = scrollRef.current;
      if (
        !curScroll ||
        activeDialogIdRef.current !== chatIdNow ||
        !initialBottomLockedRef.current ||
        loadingOlder ||
        prependRestoreRef.current ||
        scrollRestoreTargetRef.current ||
        pendingJumpToMessage ||
        hasMoreNewer ||
        isViewingSlice
      ) {
        return;
      }
      curScroll.scrollTop = curScroll.scrollHeight;
      isNearBottomRef.current = true;
    });

    ro.observe(contentEl);
    ro.observe(scrollEl);
    return () => {
      ro.disconnect();
    };
  }, [
    dialog?.id,
    messages.length > 0,
    loadingOlder,
    pendingJumpToMessage,
    hasMoreNewer,
    isViewingSlice,
  ]);

  const flushDraftForChat = useCallback((targetChatId: string | null, syncServer: boolean) => {
    if (!targetChatId || editingMsgRef.current) return;
    const text = draftRef.current;
    const reply = replyToRef.current;
    const customList = draftCustomEmojisRef.current;
    const acctId = activeAccountIdRef.current;
    const hasContent = text.trim().length > 0 || Boolean(reply?.id && reply.id > 0);

    if (!hasContent) {
      const removed = clearLocalDraft(targetChatId, acctId);
      if (removed && syncServer) {
        void telegramService.saveDraft(targetChatId, '', undefined);
      }
      return;
    }

    const entities: CustomEmojiEntityRef[] = customList
      .filter((c) => c.documentId && c.alt && text.includes(c.alt))
      .map((c) => ({offset: c.offset, length: c.alt.length, documentId: c.documentId}));

    saveLocalDraft(
      {
        chatId: targetChatId,
        text,
        replyToMsgId: reply?.id && reply.id > 0 ? reply.id : undefined,
        replyPreviewText: reply
          ? (reply.text || reply.media?.fileName || (reply.media ? 'Медиафайл' : '')).slice(0, 120)
          : undefined,
        replySenderName: reply?.senderName || undefined,
        customEmojiEntities: entities.length > 0 ? entities : undefined,
        date: Math.floor(Date.now() / 1000),
        synced: false,
      },
      acctId
    );

    if (syncServer) {
      void telegramService
        .saveDraft(targetChatId, text, reply?.id, entities.length > 0 ? entities : undefined)
        .then((ok) => {
          if (ok) markDraftSynced(targetChatId, acctId);
        });
    }
  }, []);

  const hydrateReplyFromDraft = useCallback(
    (chatId: string, saved: MessageDraft): ChatMessage | null => {
      if (!saved.replyToMsgId || saved.replyToMsgId <= 0) return null;
      const found = messagesRef.current.find((m) => m.id === saved.replyToMsgId);
      if (found) return found;
      return {
        id: saved.replyToMsgId,
        chatId,
        text: saved.replyPreviewText || 'Сообщение',
        date: saved.date,
        out: false,
        senderName: saved.replySenderName,
      };
    },
    []
  );

  useEffect(() => {
    const prevChatId = lastDraftChatIdRef.current;
    const nextChatId = dialog?.id ?? null;

    if (prevChatId && prevChatId !== nextChatId) {
      if (draftServerTimerRef.current !== null) {
        window.clearTimeout(draftServerTimerRef.current);
        draftServerTimerRef.current = null;
      }
      flushDraftForChat(prevChatId, true);
    }
    lastDraftChatIdRef.current = nextChatId;

    setShowStickers(false);
    setShowReplyKeyboard(false);
    setShowBotCommands(false);
    setBotMenuData(null);
    setEditingMsg(null);
    setForwardingMsg(null);
    setBulkForwardIds(null);
    setActiveLinkAction(null);
    setForwardingLinkUrl(null);
    setActiveStickerSet(null);
    setMenuOpen(false);
    setDeleteChatOpen(false);
    setDeletingChat(false);
    setFloatingDateVisible(false);
    setFloatingDateLabel('');
    if (floatingDateHideTimerRef.current !== null) {
      window.clearTimeout(floatingDateHideTimerRef.current);
      floatingDateHideTimerRef.current = null;
    }
    autoOlderThrottleRef.current = 0;
    autoNewerThrottleRef.current = 0;
    setOlderLoadError(false);
    setNewerLoadError(false);
    lastJumpedSearchMsgIdRef.current = null;
    setSearchOpen(false);
    setSearchQuery('');
    setSearchMatchIds([]);
    setSearchActiveIdx(0);
    setIsJumpingToFirst(false);
    setHighlightedMessageId(null);
    if (!nextChatId) {
      skipAutoScrollRef.current = false;
      lastLatestMsgIdRef.current = null;
      lastFirstMsgIdRef.current = null;
    }
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
    if (jumpScrollTimerRef.current !== null) {
      window.clearTimeout(jumpScrollTimerRef.current);
      jumpScrollTimerRef.current = null;
    }

    // Restore saved draft for the newly opened chat (text, reply, custom emojis)
    draftHydratingRef.current = true;
    const savedDraft = nextChatId ? getDraft(nextChatId, activeAccountIdRef.current) : null;
    if (savedDraft) {
      setDraft(savedDraft.text);
      draftRef.current = savedDraft.text;
      setReplyTo(nextChatId ? hydrateReplyFromDraft(nextChatId, savedDraft) : null);
      if (savedDraft.customEmojiEntities && savedDraft.customEmojiEntities.length > 0) {
        setDraftCustomEmojis(
          savedDraft.customEmojiEntities.map((ce, idx) => ({
            uid: `draft_${ce.documentId}_${idx}`,
            documentId: ce.documentId,
            alt: savedDraft.text.slice(ce.offset, ce.offset + ce.length),
            isFree: true,
            offset: ce.offset,
          }))
        );
      } else {
        setDraftCustomEmojis([]);
      }
    } else {
      setDraft('');
      draftRef.current = '';
      setReplyTo(null);
      setDraftCustomEmojis([]);
    }
    window.setTimeout(() => {
      draftHydratingRef.current = false;
    }, 0);

    if (!nextChatId) {
      isNearBottomRef.current = true;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      sendOnStopRef.current = false;
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    stopRecordingResources();
    clearVoicePreview();
  }, [dialog?.id, flushDraftForChat, hydrateReplyFromDraft, clearVoicePreview]);

  // Auto-save draft locally (fast debounce) & to Telegram MTProto (longer debounce)
  useEffect(() => {
    const cid = dialog?.id;
    if (!cid || editingMsg || draftHydratingRef.current) return;
    const localTimer = window.setTimeout(() => {
      flushDraftForChat(cid, false);
    }, 250);
    if (draftServerTimerRef.current !== null) {
      window.clearTimeout(draftServerTimerRef.current);
    }
    draftServerTimerRef.current = window.setTimeout(() => {
      draftServerTimerRef.current = null;
      flushDraftForChat(cid, true);
    }, 1500);
    return () => {
      window.clearTimeout(localTimer);
    };
  }, [dialog?.id, draft, replyTo, draftCustomEmojis, editingMsg, flushDraftForChat]);

  // Persist draft when app goes to background, page unloads, or ChatWindow unmounts
  useEffect(() => {
    const handleFlush = () => {
      if (lastDraftChatIdRef.current) {
        flushDraftForChat(lastDraftChatIdRef.current, false);
      }
    };
    const handleVis = () => {
      if (document.visibilityState === 'hidden') {
        handleFlush();
      }
    };
    document.addEventListener('visibilitychange', handleVis);
    window.addEventListener('beforeunload', handleFlush);
    return () => {
      document.removeEventListener('visibilitychange', handleVis);
      window.removeEventListener('beforeunload', handleFlush);
      if (draftServerTimerRef.current !== null) {
        window.clearTimeout(draftServerTimerRef.current);
        draftServerTimerRef.current = null;
      }
      if (lastDraftChatIdRef.current) {
        flushDraftForChat(lastDraftChatIdRef.current, true);
      }
    };
  }, [flushDraftForChat]);

  useEffect(() => {
    if (chatPerms.canWrite) return;
    setShowStickers(false);
    setShowReplyKeyboard(false);
    setReplyTo(null);
    setEditingMsg(null);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      sendOnStopRef.current = false;
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    stopRecordingResources();
    clearVoicePreview();
  }, [chatPerms.canWrite, clearVoicePreview]);

  // Load bot commands & menu button (BotMenuButton / BotMenuButtonCommands / BotMenuButtonDefault)
  useEffect(() => {
    if (!dialog?.isBot || !dialog.id) {
      setBotMenuData(null);
      setShowBotCommands(false);
      return;
    }
    const client = telegramService.getRawClient();
    if (!client) return;
    let cancelled = false;
    void fetchBotMenuData(client, dialog.id).then((data) => {
      if (!cancelled && data) {
        setBotMenuData(data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [dialog?.id, dialog?.isBot]);

  const filteredBotCommands = useMemo(() => {
    const all = botMenuData?.commands ?? [];
    if (all.length === 0) return [];
    const trimmed = draft.trimStart();
    if (trimmed.startsWith('/')) {
      const token = trimmed.slice(1).split(/\s+/)[0].toLowerCase();
      if (!trimmed.includes(' ')) {
        return all.filter(
          (c) =>
            !token ||
            c.command.toLowerCase().startsWith(token) ||
            c.description.toLowerCase().includes(token)
        );
      }
      return [];
    }
    return showBotCommands ? all : [];
  }, [botMenuData, draft, showBotCommands]);

  const isSlashAutocompleteActive = useMemo(() => {
    if (!dialog?.isBot || !botMenuData?.commands.length) return false;
    const trimmed = draft.trimStart();
    return trimmed.startsWith('/') && !trimmed.includes(' ');
  }, [dialog?.isBot, botMenuData, draft]);

  const showCommandsPopup =
    Boolean(dialog?.isBot) &&
    filteredBotCommands.length > 0 &&
    (showBotCommands || isSlashAutocompleteActive) &&
    !recording;

  // --- Inline Bots (@username query) ---
  const [inlineBot, setInlineBot] = useState<InlineBotEntity | null>(null);
  const [inlineResults, setInlineResults] = useState<InlineBotResultsResponse | null>(null);
  const [inlineLoading, setInlineLoading] = useState(false);
  const [inlineLoadingMore, setInlineLoadingMore] = useState(false);
  const [inlineSendingId, setInlineSendingId] = useState<string | null>(null);
  const [inlineDismissedKey, setInlineDismissedKey] = useState<string | null>(null);
  const inlineReqSeqRef = useRef(0);
  const inlineBotCacheRef = useRef<InlineBotEntity | null>(null);

  const inlineParsed = useMemo(() => {
    if (!dialog || editingMsg || recording || showStickers || !chatPerms.canWrite) {
      return null;
    }
    return parseInlineBotQuery(draft);
  }, [dialog, editingMsg, recording, showStickers, chatPerms.canWrite, draft]);

  const inlineQueryKey = inlineParsed
    ? `${inlineParsed.username.toLowerCase()}:${inlineParsed.query}`
    : '';

  useEffect(() => {
    if (!inlineParsed || !dialog) {
      inlineReqSeqRef.current += 1;
      setInlineBot(null);
      setInlineResults(null);
      setInlineLoading(false);
      setInlineLoadingMore(false);
      setInlineSendingId(null);
      inlineBotCacheRef.current = null;
      return;
    }

    if (inlineDismissedKey === inlineQueryKey) {
      return;
    }

    const seq = ++inlineReqSeqRef.current;
    const {username, query} = inlineParsed;
    const targetChatId = dialog.id;

    setInlineLoading(true);
    const cachedBotMatch =
      inlineBotCacheRef.current &&
      inlineBotCacheRef.current.username.toLowerCase() === username.toLowerCase();
    const debounceMs = cachedBotMatch ? 180 : 300;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          let bot = inlineBotCacheRef.current;
          if (!bot || bot.username.toLowerCase() !== username.toLowerCase()) {
            bot = await resolveInlineBot(username);
            if (inlineReqSeqRef.current !== seq) return;
            inlineBotCacheRef.current = bot;
          }
          setInlineBot(bot);
          if (!bot) {
            setInlineResults(null);
            setInlineLoading(false);
            return;
          }

          const res = await getInlineBotResults(bot, targetChatId, query, '');
          if (inlineReqSeqRef.current !== seq) return;
          setInlineResults(res);
          setInlineLoading(false);
        } catch {
          if (inlineReqSeqRef.current === seq) {
            setInlineResults(null);
            setInlineLoading(false);
          }
        }
      })();
    }, debounceMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [inlineParsed, inlineQueryKey, inlineDismissedKey, dialog]);

  const showInlinePopup =
    Boolean(inlineParsed) &&
    inlineDismissedKey !== inlineQueryKey &&
    (inlineLoading || Boolean(inlineBot && inlineResults));

  const [suggestStickersEnabled, setSuggestStickersEnabled] = useState<boolean>(
    () => loadStickerEmojiPrefs().suggestByEmoji
  );
  const [suggestedStickers, setSuggestedStickers] = useState<Api.Document[]>([]);
  const [suggestDismissedQuery, setSuggestDismissedQuery] = useState<string>('');
  const suggestReqSeqRef = useRef(0);

  useEffect(() => {
    return subscribeStickerEmojiPrefs((next) => {
      setSuggestStickersEnabled(next.suggestByEmoji);
    });
  }, []);

  const stickerSuggestQuery = useMemo(() => {
    if (
      !suggestStickersEnabled ||
      !dialog ||
      !chatPerms.canWrite ||
      editingMsg ||
      recording ||
      voicePreview ||
      showStickers ||
      showInlinePopup ||
      showCommandsPopup
    ) {
      return null;
    }
    return normalizeStickerQuery(draft);
  }, [
    suggestStickersEnabled,
    dialog,
    chatPerms.canWrite,
    editingMsg,
    recording,
    voicePreview,
    showStickers,
    showInlinePopup,
    showCommandsPopup,
    draft,
  ]);

  useEffect(() => {
    const reqSeq = ++suggestReqSeqRef.current;

    if (!stickerSuggestQuery) {
      setSuggestedStickers([]);
      if (!draft.trim()) {
        setSuggestDismissedQuery('');
      }
      return;
    }

    if (suggestDismissedQuery === stickerSuggestQuery) {
      setSuggestedStickers([]);
      return;
    }

    const client = telegramService.getRawClient();
    if (!client) {
      setSuggestedStickers([]);
      return;
    }

    const cached = getCachedSuggestedStickers(stickerSuggestQuery);
    if (cached) {
      setSuggestedStickers(cached);
      return;
    }

    const timer = window.setTimeout(() => {
      void fetchSuggestedStickersForQuery(client, stickerSuggestQuery)
        .then((docs) => {
          if (suggestReqSeqRef.current !== reqSeq) return;
          setSuggestedStickers(docs);
        })
        .catch(() => {
          if (suggestReqSeqRef.current !== reqSeq) return;
          setSuggestedStickers([]);
        });
    }, 220);

    return () => {
      window.clearTimeout(timer);
    };
  }, [stickerSuggestQuery, suggestDismissedQuery, draft]);

  const showStickerSuggestPopup =
    Boolean(stickerSuggestQuery) &&
    suggestDismissedQuery !== stickerSuggestQuery &&
    suggestedStickers.length > 0;

  const handleLoadMoreInlineResults = useCallback(() => {
    if (
      !dialog ||
      !inlineBot ||
      !inlineResults?.nextOffset ||
      inlineLoading ||
      inlineLoadingMore ||
      !inlineParsed
    ) {
      return;
    }
    const seq = inlineReqSeqRef.current;
    const nextOffset = inlineResults.nextOffset;
    const query = inlineParsed.query;
    const targetChatId = dialog.id;

    setInlineLoadingMore(true);
    void (async () => {
      try {
        const more = await getInlineBotResults(inlineBot, targetChatId, query, nextOffset);
        if (inlineReqSeqRef.current !== seq || !more) return;
        setInlineResults((prev) => {
          if (!prev || prev.queryId !== more.queryId) {
            return more;
          }
          const seen = new Set(prev.results.map((r) => r.id));
          const merged = [...prev.results];
          for (const item of more.results) {
            if (!seen.has(item.id)) {
              seen.add(item.id);
              merged.push(item);
            }
          }
          return {
            ...prev,
            nextOffset: more.nextOffset,
            results: merged,
          };
        });
      } finally {
        if (inlineReqSeqRef.current === seq) {
          setInlineLoadingMore(false);
        }
      }
    })();
  }, [dialog, inlineBot, inlineResults, inlineLoading, inlineLoadingMore, inlineParsed]);

  const handleSelectInlineResult = useCallback(
    (item: InlineBotResultItem) => {
      if (!dialog || !inlineResults || !inlineBot) return;
      hapticImpactLight();
      const replyId = replyTo?.id;
      const queryId = inlineResults.queryId;
      const targetChatId = dialog.id;
      const targetBot = inlineBot;

      // Clear composer & close popup synchronously (0 ms delay, Optimistic UI)
      inlineReqSeqRef.current += 1;
      setInlineSendingId(null);
      setDraft('');
      setDraftCustomEmojis([]);
      setReplyTo(null);
      setInlineBot(null);
      setInlineResults(null);
      setInlineDismissedKey(null);
      clearLocalDraft(targetChatId, activeAccountIdRef.current);
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
      isNearBottomRef.current = true;
      window.requestAnimationFrame(() => {
        const el = scrollRef.current;
        if (el) el.scrollTop = el.scrollHeight;
      });

      if (onSendInlineResult) {
        onSendInlineResult(targetChatId, queryId, item, targetBot, replyId);
        return;
      }

      void sendInlineBotResult(targetChatId, queryId, item.id, {
        replyToMsgId: replyId,
        clearDraft: true,
      }).catch((err: unknown) => {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Не удалось отправить результат бота';
        onNotify(msg);
      });
    },
    [dialog, inlineResults, inlineBot, replyTo, onSendInlineResult, onNotify]
  );

  const handleClickInlineSwitchPm = useCallback(
    async (switchPm: InlineBotSwitchPm) => {
      if (!inlineBot) return;
      triggerHaptic('light');
      setInlineDismissedKey(inlineQueryKey);
      setInlineResults(null);
      setDraft('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
      if (inlineBot.username && onOpenUsername) {
        onOpenUsername(inlineBot.username);
      }
      await startInlineBotPm(inlineBot, switchPm.startParam);
    },
    [inlineBot, inlineQueryKey, onOpenUsername]
  );

  const handleViaBotClick = useCallback((botUsername: string) => {
    const clean = botUsername.replace(/^@+/, '').trim();
    if (!clean) return;
    triggerHaptic('light');
    setShowStickers(false);
    setShowBotCommands(false);
    setShowReplyKeyboard(false);
    setInlineDismissedKey(null);
    setDraft(`@${clean} `);
    window.requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus();
        const len = ta.value.length;
        try {
          ta.setSelectionRange(len, len);
        } catch {
          // ignore
        }
      }
    });
  }, []);

  const handleSwitchInlineButton = useCallback((botUsername: string, query: string) => {
    const clean = botUsername.replace(/^@+/, '').trim();
    if (!clean) return;
    triggerHaptic('light');
    setShowStickers(false);
    setShowBotCommands(false);
    setShowReplyKeyboard(false);
    setInlineDismissedKey(null);
    setDraft(query ? `@${clean} ${query}` : `@${clean} `);
    window.requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus();
        const len = ta.value.length;
        try {
          ta.setSelectionRange(len, len);
        } catch {
          // ignore
        }
      }
    });
  }, []);

  const handleSendBotCommand = useCallback(
    async (command: string) => {
      const cleanCmd = command.replace(/^\/+/, '').trim();
      if (!cleanCmd) return;
      triggerHaptic('light');
      setShowBotCommands(false);
      setShowStickers(false);
      setDraft('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
      await onSendMessage(`/${cleanCmd}`);
    },
    [onSendMessage]
  );

  const handleOpenBotMenuWebApp = useCallback(() => {
    if (!dialog || botMenuData?.menuButton.type !== 'webview') return;
    triggerHaptic('light');
    setShowBotCommands(false);
    setShowStickers(false);
    openMiniAppGlobally({
      botId: dialog.id,
      peerId: dialog.id,
      botTitle: botMenuData.botTitle || dialog.title,
      botUsername: botMenuData.botUsername,
      isVerified: botMenuData.isVerified,
      url: botMenuData.menuButton.url,
      buttonText: botMenuData.menuButton.text,
      mode: 'webview',
      fromBotMenu: true,
    });
  }, [dialog, botMenuData]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (menuRootRef.current && !menuRootRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleEsc);
    const removeBack = pushBackHandler(() => {
      setMenuOpen(false);
      return true;
    });
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleEsc);
      removeBack();
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!deleteChatOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deletingChat) setDeleteChatOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const removeBack = pushBackHandler(() => {
      if (!deletingChat) setDeleteChatOpen(false);
      return true;
    });
    return () => {
      document.removeEventListener('keydown', onKey);
      removeBack();
    };
  }, [deleteChatOpen, deletingChat]);

  const closeChatSearch = useCallback(() => {
    cancelSmoothScroll();
    if (searchFocusTimerRef.current !== null) {
      window.clearTimeout(searchFocusTimerRef.current);
      searchFocusTimerRef.current = null;
    }
    searchInputRef.current?.blur();
    setSearchOpen(false);
    setSearchQuery('');
    setSearchFilter('all');
    setSearchMatchIds([]);
    setSearchRemoteMessages([]);
    setSearchTotalCount(0);
    setSearchActiveIdx(0);
    setSearchLoading(false);
    activeSearchMsgIdRef.current = null;
    lastJumpedSearchMsgIdRef.current = null;
  }, [cancelSmoothScroll]);

  const openChatSearch = useCallback(
    (initialQuery?: string) => {
      setSearchOpen(true);
      if (typeof initialQuery === 'string') {
        setSearchQuery(initialQuery);
      }
      if (searchFocusTimerRef.current !== null) {
        window.clearTimeout(searchFocusTimerRef.current);
      }
      // Let the slide-down GPU transition finish before Android opens the soft keyboard
      searchFocusTimerRef.current = window.setTimeout(() => {
        searchFocusTimerRef.current = null;
        searchInputRef.current?.focus({preventScroll: true});
      }, 220);
    },
    []
  );

  useEffect(() => {
    if (!searchOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeChatSearch();
      }
    };
    document.addEventListener('keydown', onKey);
    const removeBack = pushBackHandler(() => {
      closeChatSearch();
      return true;
    });
    return () => {
      document.removeEventListener('keydown', onKey);
      removeBack();
    };
  }, [searchOpen, closeChatSearch]);

  // Reset search state when switching chats
  useEffect(() => {
    closeChatSearch();
    setChatTotalMessagesCount(null);
    setChatTotalMessagesLoading(false);
  }, [dialog?.id, closeChatSearch]);

  // Fetch total count of all messages in this chat as soon as the search magnifier is tapped
  useEffect(() => {
    const dialogId = dialog?.id;
    if (!searchOpen || !dialogId) return;
    let cancelled = false;
    setChatTotalMessagesLoading(true);
    void telegramService
      .getChatTotalMessagesCount(dialogId)
      .then((count) => {
        if (cancelled) return;
        if (typeof count === 'number' && Number.isFinite(count)) {
          setChatTotalMessagesCount(Math.max(count, messagesRef.current.length));
        } else {
          setChatTotalMessagesCount(messagesRef.current.length);
        }
      })
      .finally(() => {
        if (!cancelled) setChatTotalMessagesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [searchOpen, dialog?.id]);

  useEffect(() => {
    const dialogId = dialog?.id;
    if (!searchOpen || !dialogId) return;
    const q = searchQuery.trim();
    if (!q && searchFilter === 'all') {
      cancelSmoothScroll();
      setSearchMatchIds([]);
      setSearchRemoteMessages([]);
      setSearchTotalCount(0);
      setSearchActiveIdx(0);
      setSearchLoading(false);
      activeSearchMsgIdRef.current = null;
      return;
    }

    const lower = q.toLowerCase();
    const matchesLocalFilter = (m: ChatMessage): boolean => {
      if (lower && !(m.text || '').toLowerCase().includes(lower)) return false;
      switch (searchFilter) {
        case 'photos':
          return m.media?.type === 'photo';
        case 'videos':
          return m.media?.type === 'video';
        case 'files':
          return m.media?.type === 'document' || m.media?.type === 'audio';
        case 'voice':
          return m.media?.type === 'voice';
        case 'links':
          return /(?:https?:\/\/|t\.me\/)/i.test(m.text || '');
        case 'all':
        default:
          return true;
      }
    };

    let cancelled = false;
    let localIds: number[] = [];

    // Debounce local filter+scroll while typing so the chat doesn't jerk on every Android keystroke
    const localDelayMs = q && searchFilter === 'all' ? 120 : 0;
    const localTimer = window.setTimeout(() => {
      if (cancelled) return;
      const localMatches = messagesRef.current.filter(matchesLocalFilter);
      localIds = localMatches.map((m) => m.id).reverse();
      setSearchMatchIds(localIds);
      setSearchRemoteMessages([]);
      setSearchTotalCount(localIds.length);
      setSearchActiveIdx(0);
    }, localDelayMs);

    const timer = window.setTimeout(async () => {
      setSearchLoading(true);
      try {
        const res = await telegramService.searchChatWithFilter(
          dialogId,
          q,
          searchFilter,
          50
        );
        if (cancelled) return;
        const mergedIds: number[] = [];
        const seen = new Set<number>();
        for (const m of res.messages) {
          if (!seen.has(m.id)) {
            seen.add(m.id);
            mergedIds.push(m.id);
          }
        }
        if (searchFilter === 'all') {
          for (const id of localIds) {
            if (!seen.has(id)) {
              seen.add(id);
              mergedIds.push(id);
            }
          }
        }
        setSearchRemoteMessages(res.messages);
        setSearchMatchIds(mergedIds);
        setSearchTotalCount(Math.max(res.count, mergedIds.length));
        // Keep the user on the same message they were already viewing when remote results merge
        const prevActiveId = activeSearchMsgIdRef.current;
        const preservedIdx =
          prevActiveId !== null ? mergedIds.indexOf(prevActiveId) : -1;
        setSearchActiveIdx(preservedIdx >= 0 ? preservedIdx : 0);
      } catch {
        // Fallback to local matches already displayed
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(localTimer);
      window.clearTimeout(timer);
    };
  }, [searchOpen, searchQuery, searchFilter, dialog?.id, cancelSmoothScroll]);

  const activeSearchMsgId =
    searchOpen && searchMatchIds.length > 0 ? searchMatchIds[searchActiveIdx] ?? null : null;
  activeSearchMsgIdRef.current = activeSearchMsgId;

  const activeDialogId = dialog?.id ?? null;
  const handleJumpToMessageRef = useRef<((targetMsgId: number, highlightMs?: number) => Promise<void>) | null>(null);

  useEffect(() => {
    if (!activeSearchMsgId || !activeDialogId) return;
    let rafId: number | null = null;
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      const container = scrollRef.current;
      const el = document.getElementById(`msg-${activeDialogId}-${activeSearchMsgId}`);
      if (container && el) {
        initialBottomLockedRef.current = false;
        chatOpenGuardUntilRef.current = 0;
        clearBottomSettleTimers();
        isNearBottomRef.current = false;
        smoothScrollToElement(container, el);
        return;
      }
      if (
        searchFilter === 'all' &&
        lastJumpedSearchMsgIdRef.current !== activeSearchMsgId &&
        handleJumpToMessageRef.current
      ) {
        lastJumpedSearchMsgIdRef.current = activeSearchMsgId;
        void handleJumpToMessageRef.current(activeSearchMsgId, 2000);
      }
    });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [activeSearchMsgId, activeDialogId, searchFilter, smoothScrollToElement]);



  useEffect(() => {
    return () => {
      sendOnStopRef.current = false;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopRecordingResources();
      if (voicePreviewAudioRef.current) {
        try {
          voicePreviewAudioRef.current.pause();
          voicePreviewAudioRef.current.removeAttribute('src');
        } catch {
          // ignore
        }
        voicePreviewAudioRef.current = null;
      }
      if (voicePreviewUrlRef.current) {
        try {
          URL.revokeObjectURL(voicePreviewUrlRef.current);
        } catch {
          // ignore
        }
        voicePreviewUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 128)}px`;
  }, [draft]);

  const isSearchFilteredView = searchOpen && searchFilter !== 'all';

  const displayedMessages = useMemo(() => {
    if (!searchOpen || searchFilter === 'all') return messages;
    const byId = new Map<number, ChatMessage>();
    for (const m of searchRemoteMessages) byId.set(m.id, m);
    if (byId.size === 0 && searchMatchIds.length > 0) {
      const idSet = new Set(searchMatchIds);
      for (const m of messages) {
        if (idSet.has(m.id)) byId.set(m.id, m);
      }
    }
    return Array.from(byId.values()).sort((a, b) => a.date - b.date || a.id - b.id);
  }, [searchOpen, searchFilter, messages, searchRemoteMessages, searchMatchIds]);

  const savedSearchResults = useMemo(() => {
    if (!dialog?.isSaved || !searchOpen) return [];
    const q = searchQuery.trim();
    if (!q) return [];
    const byId = new Map<number, ChatMessage>();
    for (const m of searchRemoteMessages) byId.set(m.id, m);
    for (const m of messages) {
      if (!byId.has(m.id) && searchMatchIds.includes(m.id)) {
        byId.set(m.id, m);
      }
    }
    const ordered: ChatMessage[] = [];
    for (const id of searchMatchIds) {
      const msg = byId.get(id);
      if (msg) ordered.push(msg);
    }
    return ordered.slice(0, 30);
  }, [dialog?.isSaved, searchOpen, searchQuery, searchRemoteMessages, messages, searchMatchIds]);

  const formatSavedSearchDate = useCallback((unixSec: number): string => {
    if (!unixSec) return '';
    const d = new Date(unixSec * 1000);
    const now = new Date();
    const sameYear = d.getFullYear() === now.getFullYear();
    return new Intl.DateTimeFormat('ru-RU', sameYear
      ? {day: 'numeric', month: 'short'}
      : {day: 'numeric', month: 'short', year: 'numeric'}
    ).format(d).replace('.', '');
  }, []);

  const renderHighlightedSnippet = useCallback((text: string, query: string) => {
    const clean = (text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return <span className="italic opacity-70">Медиафайл</span>;
    const q = query.trim();
    if (!q) return clean;
    const lower = clean.toLowerCase();
    const qLower = q.toLowerCase();
    const matchIdx = lower.indexOf(qLower);
    if (matchIdx === -1) return clean;

    const start = Math.max(0, matchIdx - 28);
    const end = Math.min(clean.length, matchIdx + q.length + 52);
    const prefix = start > 0 ? '…' : '';
    const suffix = end < clean.length ? '…' : '';
    const slice = clean.slice(start, end);
    const relIdx = matchIdx - start;

    return (
      <>
        {prefix}
        {slice.slice(0, relIdx)}
        <span className="font-semibold text-[#2AABEE]">
          {slice.slice(relIdx, relIdx + q.length)}
        </span>
        {slice.slice(relIdx + q.length)}
        {suffix}
      </>
    );
  }, []);

  const groupedMessages = useMemo(() => {
    const items: Array<
      | {type: 'date'; label: string; dayKey: string; key: string}
      | {type: 'album'; msgs: ChatMessage[]; dayKey: string; key: string}
      | {type: 'msg'; msg: ChatMessage; dayKey: string; key: string}
    > = [];
    let lastDay = '';
    for (let i = 0; i < displayedMessages.length; i++) {
      const msg = displayedMessages[i];
      const d = new Date(msg.date * 1000);
      const dayKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (dayKey !== lastDay) {
        lastDay = dayKey;
        items.push({type: 'date', label: formatDateHeading(msg.date), dayKey, key: `d-${dayKey}`});
      }

      const gid = msg.media?.type === 'photo' ? getMessageGroupedId(msg) : null;
      if (gid && !msgSelectMode) {
        const albumMsgs: ChatMessage[] = [msg];
        while (i + 1 < displayedMessages.length) {
          const next = displayedMessages[i + 1];
          const nextGid = next.media?.type === 'photo' ? getMessageGroupedId(next) : null;
          if (nextGid === gid && next.chatId === msg.chatId) {
            albumMsgs.push(next);
            i += 1;
          } else {
            break;
          }
        }
        if (albumMsgs.length > 1) {
          items.push({
            type: 'album',
            msgs: albumMsgs,
            dayKey,
            key: `album-${msg.chatId}-${gid}-${msg.id}`,
          });
          continue;
        }
      }

      items.push({type: 'msg', msg, dayKey, key: `m-${msg.chatId}-${msg.id}`});
    }
    return items;
  }, [displayedMessages, msgSelectMode]);

  const messageById = useMemo(() => {
    const map = new Map<number, ChatMessage>();
    for (const m of messages) map.set(m.id, m);
    for (const m of displayedMessages) {
      if (!map.has(m.id)) map.set(m.id, m);
    }
    return map;
  }, [messages, displayedMessages]);

  const musicPlaylist = useMemo(
    () => messages.filter(isMusicMessage).map(buildMusicPlaylistItem),
    [messages]
  );

  const photoMessages = useMemo(
    () =>
      messages.filter(
        (m) =>
          m.media?.type === 'photo' &&
          (typeof m.uploadProgress !== 'number' || m.uploadProgress >= 100)
      ),
    [messages]
  );

  const albumPhotosByGroupId = useMemo(() => buildAlbumPhotosMap(messages), [messages]);

  const handleDownloadAlbum = useCallback(
    (photos: ChatMessage[]) => {
      if (photos.length === 0) return;
      onNotify?.(`Сохранение 0/${photos.length} фото…`);
      void downloadMultiplePhotos(photos, (done, total) => {
        if (done > 0 && done < total) {
          onNotify?.(`Сохранение ${done}/${total} фото…`);
        }
      }).then((res) => {
        onNotify?.(res.summary);
      });
    },
    [onNotify]
  );

  const handleOpenPhotoViewer = useCallback((msg: ChatMessage, url: string) => {
    setActivePhotoViewer({message: msg, photoUrl: url});
  }, []);

  const handleViewerLoadMoreOlder = useCallback(() => {
    if (!dialog || !hasMoreOlder || loadingOlder || !onLoadOlderMessages) return;
    void onLoadOlderMessages(dialog.id);
  }, [dialog, hasMoreOlder, loadingOlder, onLoadOlderMessages]);

  const activeReplyKeyboard = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.out || !m.replyMarkup) continue;
      if (m.replyMarkup.type === 'hide') return null;
      if (m.replyMarkup.type === 'keyboard' && m.replyMarkup.rows.length > 0) {
        return m.replyMarkup;
      }
    }
    return null;
  }, [messages]);

  useEffect(() => {
    if (!activeReplyKeyboard) {
      setShowReplyKeyboard(false);
    }
  }, [activeReplyKeyboard]);

  useEffect(() => {
    audioPlayer.setTrackLoader((msg) => telegramService.createOwnedMediaUrl(msg));
    audioPlayer.setDocumentLoader((doc, mimeType) =>
      telegramService.createDocumentMediaUrl(doc, mimeType)
    );
  }, []);

  useEffect(() => {
    if (!dialog) return;
    audioPlayer.setMusicPlaylist(musicPlaylist, {
      sourceType: 'chat',
      chatId: dialog.id,
      title: dialog.title,
    });
  }, [musicPlaylist, dialog?.id, dialog?.title]);

  const handlePlayChatMusic = useCallback(
    async (msg: ChatMessage) => {
      if (!dialog) return;
      const chatId = dialog.id;
      const chatTitle = dialog.title;
      const clickedItem = buildMusicPlaylistItem(msg);
      const baseList =
        musicPlaylist.some((i) => i.key === clickedItem.key)
          ? musicPlaylist
          : [...musicPlaylist, clickedItem];
      const startIndex = Math.max(
        0,
        baseList.findIndex((i) => i.key === clickedItem.key)
      );

      // Immediately overwrite any previous profile/chat source with this chat/bot
      await audioPlayer.playFromPlaylist(baseList, startIndex, {
        sourceType: 'chat',
        chatId,
        title: chatTitle,
      });

      // Fetch ALL music tracks for this chat/bot via paginated Api.messages.Search + InputMessagesFilterMusic
      const mergeAndReplacePlaylist = (found: ChatMessage[]) => {
        if (found.length === 0) return;
        const foundItems = found.filter(isMusicMessage).map(buildMusicPlaylistItem);
        if (foundItems.length === 0) return;
        const byKey = new Map<string, typeof clickedItem>();
        for (const item of foundItems) byKey.set(item.key, item);
        for (const item of baseList) {
          if (!byKey.has(item.key)) byKey.set(item.key, item);
        }
        const merged = Array.from(byKey.values()).sort(
          (a, b) =>
            (a.message?.date ?? 0) - (b.message?.date ?? 0) ||
            (a.message?.id ?? 0) - (b.message?.id ?? 0)
        );
        audioPlayer.replacePlaylistForChat(chatId, merged, {
          sourceType: 'chat',
          chatId,
          title: chatTitle,
        });
      };

      void telegramService
        .searchChatMusicMessages(chatId, 0, mergeAndReplacePlaylist)
        .then(mergeAndReplacePlaylist);
    },
    [dialog, musicPlaylist]
  );

  const forwardRequirements = useMemo(() => {
    const list: ChatMessage[] = [];
    if (forwardingMsg) {
      list.push(forwardingMsg);
    } else if (bulkForwardIds && bulkForwardIds.length > 0) {
      for (const id of bulkForwardIds) {
        const found = messageById.get(id);
        if (found) list.push(found);
      }
    }
    return list.length > 0 ? getForwardRequirementsForMessages(list) : undefined;
  }, [forwardingMsg, bulkForwardIds, messageById]);

  const forwardTargets = useMemo<ForwardChatTarget[]>(
    () =>
      allDialogs
        .filter((d) => canForwardToDialog(d, forwardRequirements))
        .map((d) => ({
          id: d.id,
          title: d.title,
          username: d.username,
          isSaved: d.isSaved,
          subtitle: d.isSaved ? 'Сохранить себе' : undefined,
        })),
    [allDialogs, forwardRequirements]
  );

  const updateFloatingDateFromScroll = useCallback((el: HTMLDivElement) => {
    const containerRect = el.getBoundingClientRect();
    const probeTop = containerRect.top + 18;
    const rows = el.querySelectorAll<HTMLElement>('[data-msg-date]');
    let topDateSec: number | null = null;
    let topDayKey: string | null = null;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rect = row.getBoundingClientRect();
      if (rect.bottom <= probeTop) continue;
      const rawDate = Number(row.dataset.msgDate || 0);
      if (rawDate > 0) {
        topDateSec = rawDate;
        topDayKey = row.dataset.msgDay || null;
        break;
      }
    }

    if (topDateSec === null) {
      setFloatingDateVisible(false);
      return;
    }

    const nextLabel = formatDateHeading(topDateSec);
    setFloatingDateLabel((prev) => (prev === nextLabel ? prev : nextLabel));

    // Avoid showing duplicate floating date when the exact same static divider is already visible right at top
    let duplicateAtTop = false;
    if (topDayKey) {
      const divider = el.querySelector<HTMLElement>(`[data-date-day="${topDayKey}"]`);
      if (divider) {
        const dRect = divider.getBoundingClientRect();
        const relTop = dRect.top - containerRect.top;
        if (relTop >= -10 && relTop <= 54) {
          duplicateAtTop = true;
        }
      }
    }
    floatingDateDupHiddenRef.current = duplicateAtTop;
    setFloatingDateVisible(!duplicateAtTop);

    if (floatingDateHideTimerRef.current !== null) {
      window.clearTimeout(floatingDateHideTimerRef.current);
    }
    floatingDateHideTimerRef.current = window.setTimeout(() => {
      floatingDateHideTimerRef.current = null;
      setFloatingDateVisible(false);
    }, 1350);
  }, []);

  useEffect(() => {
    return () => {
      if (floatingDateHideTimerRef.current !== null) {
        window.clearTimeout(floatingDateHideTimerRef.current);
      }
    };
  }, []);

  const triggerLoadOlder = useCallback(
    (el: HTMLDivElement | null, isManual = false) => {
      if (!dialog || !onLoadOlderMessages) return;
      if (!isManual && Date.now() < autoOlderThrottleRef.current) return;
      autoOlderThrottleRef.current = Date.now() + 120;
      if (isManual) setOlderLoadError(false);
      if (el) {
        capturePrependAnchor(el, dialog.id);
      }
      const targetId = dialog.id;
      void onLoadOlderMessages(targetId).then((loadedCount) => {
        if (loadedCount <= 0 && prependRestoreRef.current?.chatId === targetId) {
          prependRestoreRef.current = null;
        }
        if (activeDialogIdRef.current !== targetId) return;
        if (loadedCount < 0) {
          setOlderLoadError(true);
          autoOlderThrottleRef.current = Date.now() + 8000;
        } else {
          setOlderLoadError(false);
        }
      });
    },
    [capturePrependAnchor, dialog, onLoadOlderMessages]
  );

  const triggerLoadNewer = useCallback(
    (isManual = false) => {
      if (!dialog || !onLoadNewerMessages) return;
      if (!isManual && Date.now() < autoNewerThrottleRef.current) return;
      autoNewerThrottleRef.current = Date.now() + 120;
      if (isManual) setNewerLoadError(false);
      appendingNewerRef.current = true;
      const targetId = dialog.id;
      void onLoadNewerMessages(targetId).then((loadedCount) => {
        if (activeDialogIdRef.current !== targetId) return;
        if (loadedCount <= 0) {
          appendingNewerRef.current = false;
        }
        if (loadedCount < 0) {
          setNewerLoadError(true);
          autoNewerThrottleRef.current = Date.now() + 8000;
        } else {
          setNewerLoadError(false);
        }
      });
    },
    [dialog, onLoadNewerMessages]
  );

  // Auto-chain loading older messages if scroll container is still near top or under-filled
  useEffect(() => {
    const el = scrollRef.current;
    if (
      !el ||
      !dialog ||
      !hasMoreOlder ||
      loadingOlder ||
      loading ||
      isSearchFilteredView ||
      !onLoadOlderMessages ||
      messages.length === 0 ||
      olderLoadError ||
      skipAutoScrollRef.current ||
      lastScrolledChatRef.current !== dialog.id ||
      prependRestoreRef.current?.chatId === dialog.id ||
      Date.now() < chatOpenGuardUntilRef.current
    ) {
      return;
    }
    const underFilled = el.scrollHeight <= el.clientHeight + 120;
    // Never treat initial scrollTop=0 while opening at bottom as scrolling to the top
    if (initialBottomLockedRef.current && !underFilled) return;
    const nearTop = el.scrollTop < 260 || underFilled;
    if (!nearTop) return;
    triggerLoadOlder(el, false);
  }, [
    dialog,
    hasMoreOlder,
    loadingOlder,
    loading,
    isSearchFilteredView,
    messages.length,
    onLoadOlderMessages,
    olderLoadError,
    triggerLoadOlder,
  ]);

  // Auto-chain loading newer messages when browsing a historical slice and near bottom or under-filled
  useEffect(() => {
    const el = scrollRef.current;
    if (
      !el ||
      !dialog ||
      !hasMoreNewer ||
      loadingNewer ||
      loading ||
      isSearchFilteredView ||
      !onLoadNewerMessages ||
      messages.length === 0 ||
      newerLoadError ||
      skipAutoScrollRef.current
    ) {
      return;
    }
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distFromBottom < 260 || el.scrollHeight <= el.clientHeight + 120;
    if (!nearBottom) return;
    triggerLoadNewer(false);
  }, [
    dialog,
    hasMoreNewer,
    loadingNewer,
    loading,
    isSearchFilteredView,
    messages.length,
    onLoadNewerMessages,
    newerLoadError,
    triggerLoadNewer,
  ]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el || !dialog) return;
    // Ignore spurious layout/transition scroll events fired immediately on chat open
    if (initialBottomLockedRef.current && Date.now() < chatOpenGuardUntilRef.current) {
      return;
    }
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distFromBottom < 160 && !hasMoreNewer && !isViewingSlice;
    isNearBottomRef.current = nearBottom;
    setShowScrollBtn(distFromBottom > 240 || isViewingSlice || hasMoreNewer);
    if (
      !isSearchFilteredView &&
      !isViewingSlice &&
      !hasMoreNewer &&
      scrollRestorePendingChatRef.current !== dialog.id
    ) {
      let anchorMsgId: number | undefined;
      let anchorOffset: number | undefined;
      if (!nearBottom) {
        const containerRect = el.getBoundingClientRect();
        const rows = el.querySelectorAll<HTMLElement>('[data-message-id]');
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          const rect = row.getBoundingClientRect();
          if (rect.bottom > containerRect.top + 4) {
            const rawId = Number(row.dataset.messageId);
            if (Number.isFinite(rawId) && rawId > 0) {
              anchorMsgId = rawId;
              anchorOffset = Math.round(rect.top - containerRect.top);
              break;
            }
          }
        }
      }
      const latestMsgId = dialogLatestMsgIdRef.current;
      saveChatScrollPosition(
        dialog.id,
        el.scrollTop,
        nearBottom,
        activeAccountIdRef.current,
        {
          latestMsgId: latestMsgId > 0 ? latestMsgId : undefined,
          anchorMsgId,
          anchorOffset,
        }
      );
    }

    if (loadingOlder && prependRestoreRef.current?.chatId === dialog.id) {
      capturePrependAnchor(el, dialog.id);
    }

    if (messages.length > 0) {
      updateFloatingDateFromScroll(el);
    }

    if (skipAutoScrollRef.current) return;

    if (
      el.scrollTop < 1400 &&
      hasMoreOlder &&
      !loadingOlder &&
      !loading &&
      !isSearchFilteredView &&
      !olderLoadError &&
      !initialBottomLockedRef.current &&
      lastScrolledChatRef.current === dialog.id &&
      Date.now() >= chatOpenGuardUntilRef.current &&
      onLoadOlderMessages &&
      messages.length > 0
    ) {
      triggerLoadOlder(el, false);
    }

    if (
      distFromBottom < 1400 &&
      hasMoreNewer &&
      !loadingNewer &&
      !loading &&
      !isSearchFilteredView &&
      !newerLoadError &&
      onLoadNewerMessages &&
      messages.length > 0
    ) {
      triggerLoadNewer(false);
    }
  };

  const scrollToBottom = useCallback(() => {
    if (isViewingSlice && dialog && onReturnToLatest) {
      isNearBottomRef.current = true;
      prependRestoreRef.current = null;
      appendingNewerRef.current = false;
      setOlderLoadError(false);
      setNewerLoadError(false);
      autoOlderThrottleRef.current = 0;
      autoNewerThrottleRef.current = 0;
      void onReturnToLatest(dialog.id);
      return;
    }
    const el = scrollRef.current;
    if (el) {
      smoothScrollContainerToY(el, el.scrollHeight, true);
    }
  }, [isViewingSlice, dialog, onReturnToLatest, smoothScrollContainerToY]);

  const handleJumpToFirstMessage = async () => {
    if (!dialog || isJumpingToFirst) return;
    setMenuOpen(false);
    setIsJumpingToFirst(true);
    initialBottomLockedRef.current = false;
    chatOpenGuardUntilRef.current = 0;
    clearBottomSettleTimers();
    isNearBottomRef.current = false;
    skipAutoScrollRef.current = true;
    prependRestoreRef.current = null;
    appendingNewerRef.current = false;
    setOlderLoadError(false);
    setNewerLoadError(false);
    autoOlderThrottleRef.current = 0;
    autoNewerThrottleRef.current = 0;

    const startDialogId = dialog.id;
    try {
      const mergedList = onLoadFirstMessages
        ? await onLoadFirstMessages(dialog)
        : messagesRef.current;

      if (activeDialogIdRef.current !== startDialogId) return;

      const candidates = mergedList.length > 0 ? mergedList : messagesRef.current;
      if (candidates.length === 0) {
        skipAutoScrollRef.current = false;
        onNotify('В этом чате пока нет сообщений');
        return;
      }

      const firstMsg = candidates.reduce((min, cur) => (cur.id < min.id ? cur : min), candidates[0]);

      if (jumpScrollTimerRef.current !== null) {
        window.clearTimeout(jumpScrollTimerRef.current);
      }

      window.requestAnimationFrame(() => {
        jumpScrollTimerRef.current = window.setTimeout(() => {
          jumpScrollTimerRef.current = null;
          if (activeDialogIdRef.current !== startDialogId) return;

          const container = scrollRef.current;
          const targetEl = container?.querySelector<HTMLElement>(
            `[data-message-id="${firstMsg.id}"]`
          );

          if (container && targetEl) {
            smoothScrollToElement(container, targetEl);
          } else if (container) {
            smoothScrollContainerToY(container, 0, true);
          }

          setHighlightedMessageId(firstMsg.id);
          if (highlightTimerRef.current !== null) {
            window.clearTimeout(highlightTimerRef.current);
          }
          highlightTimerRef.current = window.setTimeout(() => {
            highlightTimerRef.current = null;
            setHighlightedMessageId(null);
          }, 1500);
          skipAutoScrollRef.current = false;
        }, 80);
      });
    } catch {
      skipAutoScrollRef.current = false;
      onNotify('Не удалось перейти к началу чата');
    } finally {
      setIsJumpingToFirst(false);
    }
  };

  const loadPinnedMessages = useCallback(async (chatId: string, isSaved?: boolean) => {
    const client = telegramService.getRawClient();
    if (!client || !chatId) {
      setPinnedMessages([]);
      return;
    }
    try {
      const peer: Api.TypeInputPeer | null = isSaved
        ? new Api.InputPeerSelf()
        : await resolveInputPeerForChat(chatId);
      if (!peer || activeDialogIdRef.current !== chatId) return;
      const list = await fetchPinnedMessagesInChat(client, peer);
      if (activeDialogIdRef.current === chatId) {
        setPinnedMessages(list);
      }
    } catch {
      // ignore transient pinned fetch errors
    }
  }, []);

  useEffect(() => {
    if (!dialog) {
      setPinnedMessages([]);
      return;
    }
    setPinnedMessages([]);
    void loadPinnedMessages(dialog.id, dialog.isSaved);
  }, [dialog?.id, dialog?.isSaved, loadPinnedMessages]);

  useEffect(() => {
    if (!dialog || pinnedRefreshVersion === 0) return;
    void loadPinnedMessages(dialog.id, dialog.isSaved);
  }, [dialog?.id, dialog?.isSaved, pinnedRefreshVersion, loadPinnedMessages]);

  const pinnedMessageIdSet = useMemo(
    () => new Set(pinnedMessages.map((m) => m.id)),
    [pinnedMessages]
  );

  const handleTogglePinMessage = useCallback(
    async (msgId: number, shouldPin: boolean) => {
      if (!dialog || msgId <= 0) return;
      const client = telegramService.getRawClient();
      if (!client) {
        onNotify('Нет подключения к Telegram');
        return;
      }
      try {
        const peer: Api.TypeInputPeer | null = dialog.isSaved
          ? new Api.InputPeerSelf()
          : await resolveInputPeerForChat(dialog.id);
        if (!peer) {
          onNotify('Не удалось определить чат для закрепления');
          return;
        }
        await togglePinMessageInChat(client, peer, msgId, shouldPin, true);
        onNotify(shouldPin ? 'Сообщение закреплено' : 'Сообщение откреплено');
        await loadPinnedMessages(dialog.id, dialog.isSaved);
      } catch (err: unknown) {
        onNotify(
          err instanceof Error && err.message
            ? err.message
            : 'Нет прав на закрепление сообщений'
        );
      }
    },
    [dialog, loadPinnedMessages, onNotify]
  );

  const triggerHighlightMessage = useCallback((msgId: number, durationMs = 1500) => {
    setHighlightedMessageId(msgId);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      highlightTimerRef.current = null;
      setHighlightedMessageId((prev) => (prev === msgId ? null : prev));
    }, durationMs);
  }, []);

  const handleJumpToMessage = useCallback(
    async (targetMsgId: number, highlightMs = 1500) => {
      const currentDialogId = activeDialogIdRef.current;
      if (!currentDialogId || targetMsgId <= 0) return;
      const startDialogId = currentDialogId;

      const findAndScroll = (): boolean => {
        const container = scrollRef.current;
        const targetEl =
          container?.querySelector<HTMLElement>(`[data-msg-id="${targetMsgId}"]`) ||
          container?.querySelector<HTMLElement>(`[data-message-id="${targetMsgId}"]`);
        if (container && targetEl) {
          isNearBottomRef.current = false;
          smoothScrollToElement(container, targetEl);
          triggerHighlightMessage(targetMsgId, highlightMs);
          return true;
        }
        return false;
      };

      if (findAndScroll()) return;

      // Target message is not currently loaded: fetch history around it
      if (!onLoadAroundMessage) {
        onNotify('Исходное сообщение не найдено в загруженной истории');
        return;
      }

      isNearBottomRef.current = false;
      skipAutoScrollRef.current = true;
      prependRestoreRef.current = null;
      appendingNewerRef.current = false;
      setOlderLoadError(false);
      setNewerLoadError(false);
      autoOlderThrottleRef.current = 0;
      autoNewerThrottleRef.current = 0;
      try {
        await onLoadAroundMessage(startDialogId, targetMsgId);
        if (activeDialogIdRef.current !== startDialogId) return;
        window.requestAnimationFrame(() => {
          window.setTimeout(() => {
            if (activeDialogIdRef.current !== startDialogId) return;
            if (!findAndScroll()) {
              onNotify('Исходное сообщение недоступно или было удалено');
            }
            skipAutoScrollRef.current = false;
          }, 80);
        });
      } catch {
        skipAutoScrollRef.current = false;
        onNotify('Не удалось перейти к исходному сообщению');
      }
    },
    [onLoadAroundMessage, onNotify, smoothScrollToElement, triggerHighlightMessage]
  );
  handleJumpToMessageRef.current = handleJumpToMessage;

  const lastConsumedJumpNonceRef = useRef<number | null>(null);
  const onConsumePendingJumpRef = useRef(onConsumePendingJump);
  useEffect(() => {
    onConsumePendingJumpRef.current = onConsumePendingJump;
  }, [onConsumePendingJump]);

  useEffect(() => {
    if (!pendingJumpToMessage || !dialog || loading) return;
    if (pendingJumpToMessage.chatId !== dialog.id) return;
    const {msgId, nonce} = pendingJumpToMessage;
    if (lastConsumedJumpNonceRef.current === nonce) return;

    const timer = window.setTimeout(() => {
      if (lastConsumedJumpNonceRef.current === nonce) return;
      lastConsumedJumpNonceRef.current = nonce;
      onConsumePendingJumpRef.current?.(nonce);
      void handleJumpToMessage(msgId, 2000);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [pendingJumpToMessage, dialog?.id, loading, handleJumpToMessage]);

  useEffect(() => {
    setActiveTopicId(null);
    let cancelled = false;
    const refreshWp = () => {
      const rawChatWp = dialog?.id ? loadChatCloudWallpaper(dialog.id) : null;
      if (rawChatWp?.clearedByUser) {
        setCloudWp(null);
        return;
      }
      const chatWp = dialog?.id ? getEffectiveChatCloudWallpaper(dialog.id) : null;
      const globalWp = loadGlobalCloudWallpaper();
      setCloudWp(chatWp ?? globalWp ?? null);
    };
    refreshWp();
    // Fetch real synced wallpaper directly from Telegram server for this chat
    const client = telegramService.getRawClient();
    if (client && dialog?.id && !dialog.isSaved) {
      void fetchAndSyncPeerCloudWallpaper(client, dialog.id).then((synced) => {
        if (!cancelled) {
          if (synced && !synced.clearedByUser) {
            setCloudWp(synced);
          } else {
            refreshWp();
          }
        }
      });
    }
    window.addEventListener('luna:cloud-wallpaper-changed', refreshWp);
    return () => {
      cancelled = true;
      window.removeEventListener('luna:cloud-wallpaper-changed', refreshWp);
    };
  }, [dialog?.id, dialog?.isSaved]);

  useEffect(() => {
    const client = telegramService.getRawClient();
    if (!client) return;
    let cancelled = false;
    void ensureMessageEffectsLoaded(client).then((items) => {
      if (!cancelled && items.length > 0) {
        setEffectsList(items);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [dialog?.id]);

  const handleToggleEffectsBar = useCallback(async () => {
    const next = !showEffectsBar;
    setShowEffectsBar(next);
    if (next) {
      const client = telegramService.getRawClient();
      if (client) {
        try {
          const items = await fetchAvailableMessageEffects(client);
          setEffectsList(items);
        } catch {
          onNotify('Не удалось загрузить эффекты сообщений');
        }
      }
    }
  }, [showEffectsBar, onNotify]);

  const handleStartReply = useCallback(
    (msg: ChatMessage) => {
      if (!chatPerms.canWrite) return;
      setEditingMsg(null);
      setReplyTo(msg);
      textareaRef.current?.focus();
    },
    [chatPerms.canWrite]
  );

  const handleCopyMessageLink = useCallback(
    async (msg: ChatMessage) => {
      const client = telegramService.getRawClient();
      if (!client || !dialog?.id) return;
      try {
        const link = await exportTelegramMessageLink(
          client,
          dialog.id,
          msg.id,
          dialog.username
        );
        if (!link) {
          onNotify('Для этого чата нельзя создать ссылку на сообщение');
          return;
        }
        const copied = await copyTextToClipboard(link);
        if (copied) {
          onNotify('Ссылка на сообщение скопирована');
        } else {
          onNotify('Не удалось скопировать ссылку');
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Не удалось скопировать ссылку');
      }
    },
    [dialog?.id, dialog?.username, onNotify]
  );

  const handleStartEdit = useCallback(
    (msg: ChatMessage) => {
      if (!chatPerms.canWrite) return;
      if (dialog?.id && !editingMsgRef.current) {
        flushDraftForChat(dialog.id, false);
      }
      setReplyTo(null);
      setEditingMsg(msg);
      setDraft(msg.text || '');
      window.setTimeout(() => textareaRef.current?.focus(), 0);
    },
    [chatPerms.canWrite, dialog?.id, flushDraftForChat]
  );

  const handleForwardBubble = useCallback(
    (m: ChatMessage) => {
      if (!canForwardMessage(m)) {
        onNotify('Это сообщение нельзя переслать');
        return;
      }
      setBulkForwardIds(null);
      setForwardingMsg(m);
    },
    [onNotify]
  );

  const handleSaveToFavoritesBubble = useCallback(
    (m: ChatMessage) => {
      onSaveToFavorites?.(m);
    },
    [onSaveToFavorites]
  );

  const handleTogglePinBubble = useCallback(
    (m: ChatMessage, shouldPin: boolean) => {
      void handleTogglePinMessage(m.id, shouldPin);
    },
    [handleTogglePinMessage]
  );

  const handleDeleteBubble = useCallback(
    (m: ChatMessage) => {
      void onDeleteMessage(m.id);
    },
    [onDeleteMessage]
  );

  const clearRowHold = useCallback(() => {
    if (rowHoldTimerRef.current !== null) {
      window.clearTimeout(rowHoldTimerRef.current);
      rowHoldTimerRef.current = null;
    }
    rowHoldStartRef.current = null;
  }, []);

  useEffect(() => clearRowHold, [clearRowHold]);

  const handleEnterSelectMode = useCallback(
    (m: ChatMessage) => {
      if (m.id <= 0 || isChannelOrGroupCreateMessage(m)) return;
      if (isServiceMessage(m) && !chatPerms.canDeleteMessages) return;
      clearRowHold();
      suppressSelectClickUntilRef.current = Date.now() + 500;
      triggerHaptic('light');
      setMenuOpen(false);
      setMsgSelectMode(true);
      setSelectedMsgIds(new Set([m.id]));
    },
    [chatPerms.canDeleteMessages, clearRowHold]
  );

  const handleRowPointerDown = useCallback(
    (e: React.PointerEvent, m: ChatMessage) => {
      if (msgSelectMode || m.id <= 0) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (isChannelOrGroupCreateMessage(m)) return;
      if (isServiceMessage(m) && !chatPerms.canDeleteMessages) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest?.('[data-link-long-press="true"]')) return;
      clearRowHold();
      rowHoldStartRef.current = {x: e.clientX, y: e.clientY, pointerId: e.pointerId};
      rowHoldTimerRef.current = window.setTimeout(() => {
        rowHoldTimerRef.current = null;
        rowHoldStartRef.current = null;
        handleEnterSelectMode(m);
      }, 340);
    },
    [msgSelectMode, chatPerms.canDeleteMessages, clearRowHold, handleEnterSelectMode]
  );

  const handleRowPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const start = rowHoldStartRef.current;
      if (!start || start.pointerId !== e.pointerId) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (dx * dx + dy * dy > 16 * 16) {
        clearRowHold();
      }
    },
    [clearRowHold]
  );

  const handleToggleSelectMsg = useCallback(
    (msgId: number) => {
      if (msgId <= 0) return;
      const target = messageById.get(msgId);
      if (target && isChannelOrGroupCreateMessage(target)) return;
      if (target && isServiceMessage(target) && !chatPerms.canDeleteMessages) return;
      triggerHaptic('light');
      setSelectedMsgIds((prev) => {
        const next = new Set(prev);
        if (next.has(msgId)) {
          next.delete(msgId);
        } else {
          next.add(msgId);
        }
        if (next.size === 0) {
          setMsgSelectMode(false);
        }
        return next;
      });
    },
    [messageById, chatPerms.canDeleteMessages]
  );

  const handleCancelSelectMode = useCallback(() => {
    setMsgSelectMode(false);
    setSelectedMsgIds(new Set());
    setBulkDeleteOpen(false);
    setBulkForwardIds(null);
  }, []);

  useEffect(() => {
    if (!msgSelectMode && !bulkDeleteOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !bulkDeleting) {
        if (bulkDeleteOpen) {
          setBulkDeleteOpen(false);
        } else {
          handleCancelSelectMode();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [msgSelectMode, bulkDeleteOpen, bulkDeleting, handleCancelSelectMode]);

  const handleCallBackBubble = useCallback(() => {
    const current = dialogRef.current;
    if (current) onStartCall(current);
  }, [onStartCall]);

  const handleHashtagBubble = useCallback(
    (tag: string) => {
      openChatSearch(tag);
    },
    [openChatSearch]
  );

  const handleBotCommandBubble = useCallback(
    (command: string) => {
      const trimmed = command.trim();
      if (!trimmed) return;
      const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
      triggerHaptic('light');
      setShowBotCommands(false);
      void onSendMessage(normalized);
    },
    [onSendMessage]
  );

  const handleOpenStickerPackBubble = useCallback(
    (set: Api.TypeInputStickerSet) => {
      setActiveStickerSet(set);
    },
    []
  );

  const handleJumpBubble = useCallback(
    (msgId: number) => {
      void handleJumpToMessage(msgId);
    },
    [handleJumpToMessage]
  );

  const handlePlayMusicBubble = useCallback(
    (m: ChatMessage) => {
      void handlePlayChatMusic(m);
    },
    [handlePlayChatMusic]
  );

  const handleToggleChannelMute = async () => {
    if (!dialog || togglingMute) return;
    const muteSeconds = dialog.isMuted ? null : -1;
    triggerHaptic('light');
    setTogglingMute(true);
    try {
      if (onMuteChat) {
        await onMuteChat(dialog, muteSeconds);
      } else {
        await telegramService.ensureConnected();
        const client = telegramService.getRawClient();
        if (!client) {
          onNotify('Нет подключения к Telegram');
          return;
        }
        const res = await setChatNotifyMute(client, dialog.id, muteSeconds);
        if (!res.success) {
          onNotify('Не удалось изменить настройки уведомлений');
          return;
        }
        onNotify(
          muteSeconds === null
            ? 'Уведомления для канала включены'
            : 'Уведомления для канала отключены'
        );
      }
    } finally {
      setTogglingMute(false);
    }
  };

  const handleCancelComposerMode = () => {
    if (editingMsg) {
      setEditingMsg(null);
      setDraft('');
    } else {
      setReplyTo(null);
    }
  };

  const selectedMessages = useMemo(() => {
    if (!msgSelectMode || selectedMsgIds.size === 0) return [];
    const list: ChatMessage[] = [];
    for (const id of selectedMsgIds) {
      const found = messageById.get(id);
      if (found) list.push(found);
    }
    return list.sort((a, b) => a.date - b.date || a.id - b.id);
  }, [msgSelectMode, selectedMsgIds, messageById]);

  const forwardableSelectedIds = useMemo(
    () => selectedMessages.filter(canForwardMessage).map((m) => m.id),
    [selectedMessages]
  );

  const downloadableSelectedMessages = useMemo(
    () => selectedMessages.filter((m) => Boolean(m.hasDownloadableMedia && m.rawMessage)),
    [selectedMessages]
  );

  const handleDownloadSelected = useCallback(() => {
    if (downloadableSelectedMessages.length === 0) return;
    triggerHaptic('light');
    const items = [...downloadableSelectedMessages];
    setMsgSelectMode(false);
    setSelectedMsgIds(new Set());
    onNotify?.(
      items.length === 1 ? 'Скачивание файла…' : `Сохранение 0/${items.length}…`
    );
    void downloadMultipleMedia(items, (done, total) => {
      if (total > 1 && done > 0 && done < total) {
        onNotify?.(`Сохранение ${done}/${total}…`);
      }
    }).then((res) => {
      onNotify?.(res.summary);
    });
  }, [downloadableSelectedMessages, onNotify]);

  const canDeleteSelectedMessages = useMemo(() => {
    if (selectedMsgIds.size === 0) return false;
    if (chatPerms.isBroadcastChannel || dialog?.isChannel) {
      return Boolean(chatPerms.canDeleteMessages);
    }
    if (dialog?.isGroup) {
      return (
        Boolean(chatPerms.canDeleteMessages) ||
        (selectedMessages.length > 0 && selectedMessages.every((m) => m.out))
      );
    }
    return true;
  }, [
    selectedMsgIds.size,
    chatPerms.isBroadcastChannel,
    chatPerms.canDeleteMessages,
    dialog?.isChannel,
    dialog?.isGroup,
    selectedMessages,
  ]);

  const singleSelectedMsg = selectedMessages.length === 1 ? selectedMessages[0] : null;

  const canEditSelected = useMemo(() => {
    if (!singleSelectedMsg || !chatPerms.canWrite) return false;
    if (singleSelectedMsg.isDeleted || !singleSelectedMsg.out) return false;
    if (singleSelectedMsg.media?.type === 'sticker') return false;
    return true;
  }, [singleSelectedMsg, chatPerms.canWrite]);

  const selectedCopyText = useMemo(() => {
    const parts = selectedMessages
      .map((m) => (m.text || '').trim())
      .filter(Boolean);
    return parts.join('\n\n');
  }, [selectedMessages]);

  const handleCopySelected = useCallback(async () => {
    if (!selectedCopyText) return;
    triggerHaptic('light');
    try {
      await navigator.clipboard.writeText(selectedCopyText);
      onNotify(
        selectedMessages.length > 1
          ? `Скопировано сообщений: ${selectedMessages.length}`
          : 'Текст скопирован'
      );
    } catch {
      onNotify('Не удалось скопировать');
    }
    handleCancelSelectMode();
  }, [selectedCopyText, selectedMessages.length, onNotify, handleCancelSelectMode]);

  const handleReplySelected = useCallback(() => {
    if (!singleSelectedMsg || !chatPerms.canWrite) return;
    triggerHaptic('light');
    const target = singleSelectedMsg;
    handleCancelSelectMode();
    handleStartReply(target);
  }, [singleSelectedMsg, chatPerms.canWrite, handleCancelSelectMode, handleStartReply]);

  const handleEditSelected = useCallback(() => {
    if (!singleSelectedMsg || !canEditSelected) return;
    triggerHaptic('light');
    const target = singleSelectedMsg;
    handleCancelSelectMode();
    handleStartEdit(target);
  }, [singleSelectedMsg, canEditSelected, handleCancelSelectMode, handleStartEdit]);

  const handleStartBulkForward = useCallback(() => {
    if (forwardableSelectedIds.length === 0) {
      onNotify('Выбранные сообщения нельзя переслать');
      return;
    }
    triggerHaptic('light');
    setForwardingMsg(null);
    setBulkForwardIds(forwardableSelectedIds);
  }, [forwardableSelectedIds, onNotify]);

  const handleLinkLongPress = useCallback((url: string, label?: string) => {
    setActiveLinkAction({url, label});
  }, []);

  const handleConfirmForward = useCallback(
    async (
      targetIds: string[],
      forwardOptions?: {dropAuthor?: boolean; dropMediaCaptions?: boolean}
    ) => {
      if (forwardingLinkUrl) {
        if (targetIds.length === 0) return;
        const urlToSend = forwardingLinkUrl;
        const results = await Promise.allSettled(
          targetIds.map((targetId) =>
            dialog?.id && targetId === dialog.id
              ? onSendMessage(urlToSend).then((ok) => {
                  if (!ok) throw new Error('Не удалось отправить ссылку');
                })
              : telegramService.sendMessage(targetId, urlToSend)
          )
        );
        const successCount = results.filter((r) => r.status === 'fulfilled').length;
        if (successCount > 0) {
          onNotify(
            successCount === 1
              ? 'Ссылка переслана'
              : `Ссылка переслана в ${successCount} чатов`
          );
          setForwardingLinkUrl(null);
        } else {
          onNotify('Не удалось переслать ссылку');
        }
        return;
      }
      const idsToForward =
        bulkForwardIds && bulkForwardIds.length > 0
          ? bulkForwardIds
          : forwardingMsg && canForwardMessage(forwardingMsg)
            ? [forwardingMsg.id]
            : [];
      if (idsToForward.length === 0 || targetIds.length === 0) return;
      let ok = false;
      if (idsToForward.length === 1) {
        const singleId = idsToForward[0];
        if (onForwardMessageMultiple) {
          ok = await onForwardMessageMultiple(targetIds, singleId, forwardOptions);
        } else {
          const results = await Promise.allSettled(
            targetIds.map((targetId) => onForwardMessage(targetId, singleId, forwardOptions))
          );
          ok = results.some((r) => r.status === 'fulfilled' && r.value);
        }
      } else if (onForwardMessagesMultiple) {
        ok = await onForwardMessagesMultiple(targetIds, idsToForward, forwardOptions);
      } else if (dialog?.id) {
        const results = await Promise.allSettled(
          targetIds.map((targetId) =>
            telegramService.forwardMessages(targetId, dialog.id, idsToForward, forwardOptions)
          )
        );
        ok = results.some((r) => r.status === 'fulfilled');
        if (ok) {
          onNotify(
            targetIds.length === 1
              ? `Переслано (${idsToForward.length})`
              : `Переслано в ${targetIds.length} чатов`
          );
        } else {
          onNotify('Не удалось переслать выбранные сообщения');
        }
      }
      if (ok) {
        setForwardingMsg(null);
        setBulkForwardIds(null);
        if (msgSelectMode) {
          handleCancelSelectMode();
        }
      }
    },
    [
      forwardingLinkUrl,
      onSendMessage,
      bulkForwardIds,
      forwardingMsg,
      onForwardMessage,
      onForwardMessageMultiple,
      onForwardMessagesMultiple,
      dialog?.id,
      onNotify,
      msgSelectMode,
      handleCancelSelectMode,
    ]
  );

  const handleInsertCustomEmoji = useCallback(
    (emoji: SelectedCustomEmojiItem) => {
      const isSavedChat = Boolean(dialog?.isSaved);
      if (!isPremium && !isSavedChat && !emoji.isFree) {
        setShowPremiumEmojiInfo(true);
        return;
      }
      const nextOffset = draftRef.current.length;
      const uid = `${emoji.documentId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      draftRef.current = draftRef.current + emoji.alt;
      setDraft((prev) => prev + emoji.alt);
      setDraftCustomEmojis((list) => {
        const nextList = [
          ...list,
          {
            uid,
            documentId: emoji.documentId,
            alt: emoji.alt,
            isFree: emoji.isFree,
            offset: nextOffset,
          },
        ];
        draftCustomEmojisRef.current = nextList;
        return nextList;
      });
    },
    [dialog?.isSaved, isPremium]
  );

  const handleInsertStandardEmoji = useCallback((emoji: string) => {
    const el = textareaRef.current;
    const current = draftRef.current;
    const start =
      el && typeof el.selectionStart === 'number'
        ? el.selectionStart
        : current.length;
    const end =
      el && typeof el.selectionEnd === 'number' ? el.selectionEnd : start;
    const next = current.slice(0, start) + emoji + current.slice(end);
    const delta = emoji.length - (end - start);

    draftRef.current = next;
    setDraft(next);
    if (draftFormatEntitiesRef.current.length > 0) {
      const shifted = shiftFormatEntities(current, next, draftFormatEntitiesRef.current);
      setDraftFormatEntities(shifted);
      draftFormatEntitiesRef.current = shifted;
    }
    if (start < current.length || start !== end) {
      setDraftCustomEmojis((list) => {
        if (list.length === 0) return list;
        const nextList = list
          .filter((ce) => {
            const ceEnd = ce.offset + ce.alt.length;
            return ceEnd <= start || ce.offset >= end;
          })
          .map((ce) =>
            ce.offset >= end ? {...ce, offset: ce.offset + delta} : ce
          );
        draftCustomEmojisRef.current = nextList;
        return nextList;
      });
    }

    const caret = start + emoji.length;
    window.requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (!target) return;
      target.style.height = 'auto';
      target.style.height = `${Math.min(120, target.scrollHeight)}px`;
      if (document.activeElement === target) {
        try {
          target.setSelectionRange(caret, caret);
        } catch {
          // ignore
        }
      }
    });
  }, []);

  const handleBackspaceDraft = useCallback(() => {
    const current = draftRef.current;
    if (!current) return;
    const chars = Array.from(current);
    const removed = chars.pop() ?? '';
    const next = chars.join('');
    draftRef.current = next;
    setDraft(next);
    if (draftCustomEmojisRef.current.length > 0) {
      const nextLen = next.length;
      const filtered = draftCustomEmojisRef.current.filter(
        (ce) => ce.offset + ce.alt.length <= nextLen
      );
      if (filtered.length !== draftCustomEmojisRef.current.length) {
        draftCustomEmojisRef.current = filtered;
        setDraftCustomEmojis(filtered);
      }
    }
    if (removed && draftFormatEntitiesRef.current.length > 0) {
      const shifted = shiftFormatEntities(current, next, draftFormatEntitiesRef.current);
      draftFormatEntitiesRef.current = shifted;
      setDraftFormatEntities(shifted);
    }
  }, []);

  const handleInsertMediaCaptionEmoji = useCallback((emoji: string) => {
    const el = mediaCaptionRef.current;
    setMediaCaption((prev) => {
      const start =
        el && typeof el.selectionStart === 'number'
          ? el.selectionStart
          : prev.length;
      const end =
        el && typeof el.selectionEnd === 'number' ? el.selectionEnd : start;
      const next = prev.slice(0, start) + emoji + prev.slice(end);
      const caret = start + emoji.length;
      window.requestAnimationFrame(() => {
        const target = mediaCaptionRef.current;
        if (!target) return;
        target.focus();
        try {
          target.setSelectionRange(caret, caret);
        } catch {
          // ignore
        }
      });
      return next;
    });
  }, []);

  const handleOpenCustomEmoji = useCallback((documentId: string) => {
    setActiveEmojiPack({documentId, stickerset: null});
  }, []);

  useEffect(() => {
    const targetId = dialog?.id;
    setSendMenuOpen(false);
    setScheduleModalOpen(false);
    setScheduledQueueOpen(false);
    setScheduledCount(0);
    setDraftFormatEntities([]);
    draftFormatEntitiesRef.current = [];
    setShowFormatting(false);
    if (!targetId) return;
    let cancelled = false;
    void fetchScheduledMessages(targetId)
      .then((list) => {
        if (!cancelled) setScheduledCount(list.length);
      })
      .catch(() => {
        if (!cancelled) setScheduledCount(0);
      });
    return () => {
      cancelled = true;
    };
  }, [dialog?.id]);

  useEffect(() => {
    if (!draft.trim() && showFormatting) {
      setShowFormatting(false);
    }
  }, [draft, showFormatting]);

  useEffect(() => {
    if (!sendMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (sendMenuRef.current && !sendMenuRef.current.contains(e.target as Node)) {
        setSendMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSendMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [sendMenuOpen]);

  const sendBtnLongPress = useLongPress(() => {
    if (!editingMsgRef.current && draftRef.current.trim()) {
      setSendMenuOpen(true);
    }
  });

  const handleSubmit = async (sendOptions?: {silent?: boolean; scheduleDate?: number}) => {
    const clean = draft.trim();
    if (!clean || sending) return;
    setSendMenuOpen(false);
    triggerHaptic('light');
    if (editingMsg) {
      const targetMsg = editingMsg;
      const ok = await onEditMessage(targetMsg.id, clean);
      if (ok) {
        setEditingMsg(null);
        setDraft('');
        setDraftCustomEmojis([]);
        draftCustomEmojisRef.current = [];
        setDraftFormatEntities([]);
        draftFormatEntitiesRef.current = [];
        savedSelectionRef.current = null;
      }
      return;
    }
    const leadingTrim = draft.length - draft.trimStart().length;
    const resolvedEntities: CustomEmojiEntityRef[] = [];
    if (draftCustomEmojis.length > 0) {
      const usedRanges: Array<[number, number]> = [];
      for (const ce of draftCustomEmojis) {
        if (!ce.alt) continue;
        const preferred = Math.max(0, ce.offset - leadingTrim);
        let matchIdx = -1;
        if (clean.slice(preferred, preferred + ce.alt.length) === ce.alt) {
          const overlaps = usedRanges.some(
            ([s, e]) => preferred < e && preferred + ce.alt.length > s
          );
          if (!overlaps) matchIdx = preferred;
        }
        if (matchIdx === -1) {
          let searchFrom = 0;
          while (searchFrom <= clean.length - ce.alt.length) {
            const idx = clean.indexOf(ce.alt, searchFrom);
            if (idx === -1) break;
            const overlaps = usedRanges.some(
              ([s, e]) => idx < e && idx + ce.alt.length > s
            );
            if (!overlaps) {
              matchIdx = idx;
              break;
            }
            searchFrom = idx + 1;
          }
        }
        if (matchIdx !== -1) {
          usedRanges.push([matchIdx, matchIdx + ce.alt.length]);
          resolvedEntities.push({
            offset: matchIdx,
            length: ce.alt.length,
            documentId: ce.documentId,
          });
        }
      }
      resolvedEntities.sort((a, b) => a.offset - b.offset);
    }

    const replySnapshot = replyTo;
    const rawDraftSnapshot = draft;
    const prevCustom = draftCustomEmojis;
    const prevFormat = draftFormatEntities;
    const normalizedFormat = normalizeFormatEntitiesForSend(rawDraftSnapshot, prevFormat);
    const sentChatId = dialog?.id;
    if (draftServerTimerRef.current !== null) {
      window.clearTimeout(draftServerTimerRef.current);
      draftServerTimerRef.current = null;
    }
    setDraft('');
    draftRef.current = '';
    setDraftCustomEmojis([]);
    draftCustomEmojisRef.current = [];
    setDraftFormatEntities([]);
    draftFormatEntitiesRef.current = [];
    savedSelectionRef.current = null;
    const effectSnapshot = selectedEffectId;
    const topicSnapshot = activeTopicId;
    setReplyTo(null);
    setSelectedEffectId(null);
    replyToRef.current = null;
    if (sentChatId) {
      clearLocalDraft(sentChatId, activeAccountIdRef.current);
      void telegramService.saveDraft(sentChatId, '', undefined);
    }
    const mergedSendOptions = {
      ...(sendOptions ?? {}),
      ...(silentSend && sendOptions?.silent === undefined ? {silent: true} : {}),
      ...(normalizedFormat.length > 0 ? {formatEntities: normalizedFormat} : {}),
      ...(effectSnapshot ? {effectId: effectSnapshot} : {}),
      ...(topicSnapshot ? {topMsgId: topicSnapshot} : {}),
    };
    const ok = await onSendMessage(
      clean,
      replySnapshot?.id,
      resolvedEntities.length > 0 ? resolvedEntities : undefined,
      Object.keys(mergedSendOptions).length > 0 ? mergedSendOptions : undefined
    );
    if (ok && sendOptions?.scheduleDate) {
      setScheduledCount((prev) => prev + 1);
    }
    if (!ok) {
      setDraft(rawDraftSnapshot);
      draftRef.current = rawDraftSnapshot;
      setDraftCustomEmojis(prevCustom);
      draftCustomEmojisRef.current = prevCustom;
      setDraftFormatEntities(prevFormat);
      draftFormatEntitiesRef.current = prevFormat;
      setReplyTo(replySnapshot);
      setSelectedEffectId(effectSnapshot);
      if (sentChatId) {
        saveLocalDraft(
          {
            chatId: sentChatId,
            text: clean,
            replyToMsgId: replySnapshot?.id,
            replyPreviewText: replySnapshot?.text?.slice(0, 120),
            replySenderName: replySnapshot?.senderName,
            customEmojiEntities: resolvedEntities.length > 0 ? resolvedEntities : undefined,
            date: Math.floor(Date.now() / 1000),
            synced: false,
          },
          activeAccountIdRef.current
        );
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const sendOnEnter = isSendOnEnterEnabled();
    if (e.key === 'Enter' && (sendOnEnter ? !e.shiftKey : e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleApplyFormatStyle = useCallback(
    (type: MessageFormatType, url?: string) => {
      const text = draftRef.current;
      if (!text.trim()) {
        onNotify('Сначала введите текст сообщения');
        return;
      }
      const ta = textareaRef.current;
      let start = 0;
      let end = 0;
      if (ta && document.activeElement === ta) {
        start = ta.selectionStart ?? 0;
        end = ta.selectionEnd ?? 0;
      } else if (savedSelectionRef.current) {
        start = Math.max(0, Math.min(text.length, savedSelectionRef.current.start));
        end = Math.max(start, Math.min(text.length, savedSelectionRef.current.end));
      } else if (ta) {
        start = ta.selectionStart ?? 0;
        end = ta.selectionEnd ?? 0;
      }
      if (start === end) {
        start = 0;
        end = text.length;
      }
      setDraftFormatEntities((prev) => {
        const next = toggleFormatEntityOnRange(prev, type, start, end, url);
        draftFormatEntitiesRef.current = next;
        return next;
      });
      savedSelectionRef.current = null;
      ta?.focus();
    },
    [onNotify]
  );

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const nextValue = e.target.value;
    const prevValue = draftRef.current;
    setDraft(nextValue);
    if (draftFormatEntitiesRef.current.length > 0) {
      const shifted = shiftFormatEntities(prevValue, nextValue, draftFormatEntitiesRef.current);
      setDraftFormatEntities(shifted);
      draftFormatEntitiesRef.current = shifted;
    }
    const now = Date.now();
    if (now - lastTypingSentRef.current > 4000) {
      lastTypingSentRef.current = now;
      onTyping();
    }
  };

  const closePendingMedia = useCallback((revoke = true) => {
    setPendingMedia((curr) => {
      if (revoke) {
        for (const item of curr) {
          URL.revokeObjectURL(item.previewUrl);
        }
      }
      return [];
    });
    setActiveMediaIdx(0);
    setMediaCaption('');
    setShowMediaCaptionEmoji(false);
    setSendingMedia(false);
  }, []);

  const removePendingMediaAt = useCallback((index: number) => {
    setPendingMedia((curr) => {
      const target = curr[index];
      if (target) URL.revokeObjectURL(target.previewUrl);
      const next = curr.filter((_, i) => i !== index);
      setActiveMediaIdx((prevIdx) =>
        next.length === 0 ? 0 : Math.min(prevIdx, next.length - 1)
      );
      if (next.length === 0) {
        setMediaCaption('');
        setShowMediaCaptionEmoji(false);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (pendingMedia.length === 0) return;
    const timer = window.setTimeout(() => {
      mediaCaptionRef.current?.focus();
    }, 60);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sendingMedia) {
        closePendingMedia(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKey);
    };
  }, [pendingMedia.length, sendingMedia, closePendingMedia]);

  useEffect(() => {
    closePendingMedia(true);
    setDraftCustomEmojis([]);
    setShowAttachAlert(false);
    setMsgSelectMode(false);
    setSelectedMsgIds(new Set());
    setBulkDeleteOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialog?.id]);

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    const previewItems: PendingMediaItem[] = [];
    const otherFiles: File[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (isVideoFile(file)) {
        previewItems.push({
          id: `${Date.now()}-${i}-${file.name}`,
          file,
          previewUrl: URL.createObjectURL(file),
          kind: 'video',
        });
      } else if (isImageFile(file)) {
        previewItems.push({
          id: `${Date.now()}-${i}-${file.name}`,
          file,
          previewUrl: URL.createObjectURL(file),
          kind: 'photo',
        });
      } else {
        otherFiles.push(file);
      }
    }

    if (previewItems.length > 0) {
      const carriedCaption = draft.trim();
      if (carriedCaption) {
        setMediaCaption(carriedCaption);
        setDraft('');
      } else {
        setMediaCaption('');
      }
      setActiveMediaIdx(0);
      setPendingMedia((prev) => {
        for (const item of prev) URL.revokeObjectURL(item.previewUrl);
        return previewItems;
      });
    }

    if (otherFiles.length > 0) {
      const fallbackCaption = previewItems.length === 0 ? draft.trim() : '';
      const replySnapshot = replyTo?.id;
      if (previewItems.length === 0) {
        setDraft('');
        setReplyTo(null);
      }
      for (let i = 0; i < otherFiles.length; i++) {
        void onSendFile(
          otherFiles[i],
          i === 0 ? fallbackCaption : '',
          i === 0 ? replySnapshot : undefined
        );
      }
    }
  };

  const handleConfirmSendMedia = async () => {
    if (pendingMedia.length === 0 || sendingMedia) return;
    const itemsToSend = pendingMedia.slice();
    const captionText = mediaCaption.trim();
    const replySnapshot = replyTo?.id;

    setSendingMedia(true);
    setReplyTo(null);

    // Close preview modal immediately so live upload progress appears on the chat message card(s)
    const canHandOffPhoto = Boolean(onSendPhoto);
    const canHandOffVideo = Boolean(onSendVideo);
    const useSpecialPhotoOpts = Boolean(mediaSpoiler || mediaTtlSeconds);
    const spoilerSnapshot = mediaSpoiler;
    const ttlSnapshot = mediaTtlSeconds;
    setPendingMedia([]);
    setActiveMediaIdx(0);
    setMediaCaption('');
    setMediaSpoiler(false);
    setMediaTtlSeconds(undefined);
    setShowMediaCaptionEmoji(false);
    setSendingMedia(false);

    // Group multiple plain photos into a single real Telegram album (SendMultiMedia)
    const allPlainPhotos =
      itemsToSend.length > 1 &&
      !useSpecialPhotoOpts &&
      Boolean(onSendMediaAlbum) &&
      itemsToSend.every((it) => it.kind === 'photo');

    if (allPlainPhotos && onSendMediaAlbum) {
      void onSendMediaAlbum(
        itemsToSend.map((it) => it.file),
        captionText,
        replySnapshot,
        itemsToSend.map((it) => it.previewUrl),
        () => {}
      );
      return;
    }

    for (let i = 0; i < itemsToSend.length; i++) {
      const item = itemsToSend[i];
      const itemCaption = i === 0 ? captionText : '';
      const itemReply = i === 0 ? replySnapshot : undefined;

      try {
        if (item.kind === 'video') {
          if (canHandOffVideo && onSendVideo) {
            void onSendVideo(
              item.file,
              itemCaption,
              itemReply,
              item.previewUrl,
              () => {}
            );
          } else {
            void onSendFile(item.file, itemCaption);
            URL.revokeObjectURL(item.previewUrl);
          }
        } else if (useSpecialPhotoOpts && dialog?.id && rawClient) {
          void sendUploadedPhotoWithOptions(rawClient, dialog.id, item.file, {
            caption: itemCaption,
            spoiler: spoilerSnapshot,
            ttlSeconds: ttlSnapshot,
            replyToMsgId: itemReply,
            silent: silentSend,
            topMsgId: activeTopicId ?? undefined,
          })
            .then(() => {
              onNotify(
                ttlSnapshot === 1
                  ? 'Фото для однократного просмотра отправлено'
                  : spoilerSnapshot
                    ? 'Фото со спойлером отправлено'
                    : 'Фото отправлено'
              );
            })
            .catch((err) => {
              onNotify(err instanceof Error ? err.message : 'Не удалось отправить фото');
            })
            .finally(() => {
              URL.revokeObjectURL(item.previewUrl);
            });
        } else if (canHandOffPhoto && onSendPhoto) {
          void onSendPhoto(
            item.file,
            itemCaption,
            itemReply,
            item.previewUrl,
            () => {}
          );
        } else {
          void onSendFile(item.file, itemCaption);
          URL.revokeObjectURL(item.previewUrl);
        }
      } catch {
        URL.revokeObjectURL(item.previewUrl);
      }
    }
  };

  const handleSendAttachItems = useCallback(
    async (items: AttachSendItem[], attachCaption: string) => {
      if (!items.length) return;
      const replySnapshot = replyTo?.id;
      setReplyTo(null);

      // Bundle multiple gallery photos into one grouped Telegram album message!
      const photoItems = items.filter(
        (it) => !it.forceDocument && it.kind === 'photo'
      );
      const otherItems = items.filter(
        (it) => it.forceDocument || it.kind !== 'photo'
      );

      if (photoItems.length > 1 && onSendMediaAlbum) {
        const previews = photoItems.map((it) => URL.createObjectURL(it.file));
        void onSendMediaAlbum(
          photoItems.map((it) => it.file),
          attachCaption,
          replySnapshot,
          previews,
          () => {}
        );
        for (let i = 0; i < otherItems.length; i++) {
          const item = otherItems[i];
          if (item.forceDocument || item.kind === 'file' || item.kind === 'audio') {
            void onSendFile(item.file, '', undefined, true);
          } else if (item.kind === 'video' && onSendVideo) {
            const previewUrl = URL.createObjectURL(item.file);
            void onSendVideo(item.file, '', undefined, previewUrl, () => {});
          } else {
            void onSendFile(item.file, '', undefined, item.forceDocument);
          }
        }
        return;
      }

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const itemCaption = i === 0 ? attachCaption : '';
        const itemReply = i === 0 ? replySnapshot : undefined;

        if (item.forceDocument || item.kind === 'file' || item.kind === 'audio') {
          void onSendFile(item.file, itemCaption, itemReply, true);
        } else if (item.kind === 'video' && onSendVideo) {
          const previewUrl = URL.createObjectURL(item.file);
          void onSendVideo(item.file, itemCaption, itemReply, previewUrl, () => {});
        } else if (item.kind === 'photo' && onSendPhoto) {
          const previewUrl = URL.createObjectURL(item.file);
          void onSendPhoto(item.file, itemCaption, itemReply, previewUrl, () => {});
        } else {
          void onSendFile(item.file, itemCaption, itemReply, item.forceDocument);
        }
      }
    },
    [onSendFile, onSendMediaAlbum, onSendPhoto, onSendVideo, replyTo?.id]
  );

  const handleSelectSticker = async (sticker: Api.Document) => {
    setShowStickers(false);
    const replySnapshot = replyTo?.id;
    setReplyTo(null);
    await onSendSticker(sticker, replySnapshot);
  };

  const handleSelectSuggestedSticker = async (sticker: Api.Document) => {
    setSuggestedStickers([]);
    setSuggestDismissedQuery('');
    setDraft('');
    draftRef.current = '';
    setDraftCustomEmojis([]);
    draftCustomEmojisRef.current = [];
    setDraftFormatEntities([]);
    const replySnapshot = replyTo?.id;
    setReplyTo(null);
    replyToRef.current = null;
    if (dialog?.id) {
      flushDraftForChat(dialog.id, true);
    }
    await onSendSticker(sticker, replySnapshot);
  };

  const handleStartVoice = async () => {
    if (recording || sending || !dialog || voicePreview) return;
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setMicPermError({
        message: classifyMediaError(null, 'microphone').message,
        hint: getBrowserPermissionHint('microphone'),
        canOpenSettings: false,
      });
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onNotify('Микрофон не поддерживается в этом браузере или WebView.');
      return;
    }

    const startDialogId = dialog.id;
    try {
      const permOutcome = await ensureMediaPermissions({video: false, audio: true});
      if (permOutcome === 'denied' || permOutcome === 'permanently_denied') {
        setMicPermError({
          message:
            permOutcome === 'permanently_denied'
              ? 'Доступ к микрофону заблокирован в настройках приложения.'
              : 'Нет доступа к микрофону. Разрешите доступ для записи голосовых.',
          canOpenSettings: true,
        });
        return;
      }

      audioPlayer.pause();
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      setMicPermError(null);
      if (activeDialogIdRef.current !== startDialogId) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      micStreamRef.current = stream;

      // Apply real-time Voice Mod (Signalsmith Stretch WASM) to voice messages
      let recordStream = stream;
      if (isVoiceModActiveFor('voice')) {
        try {
          const proc = createVoiceModProcessor(stream, 'voice');
          voiceModProcRef.current = proc;
          await Promise.race([
            proc.ready,
            new Promise<void>((resolve) => window.setTimeout(resolve, 650)),
          ]);
          if (activeDialogIdRef.current !== startDialogId) {
            proc.dispose();
            voiceModProcRef.current = null;
            for (const track of stream.getTracks()) track.stop();
            return;
          }
          if (proc.stream.getAudioTracks().length > 0) {
            recordStream = proc.stream;
          }
        } catch {
          recordStream = stream;
        }
      }

      const candidates = [
        'audio/ogg;codecs=opus',
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
      ];
      const mimeType =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? candidates.find((c) => {
              try {
                return MediaRecorder.isTypeSupported(c);
              } catch {
                return false;
              }
            })
          : undefined;
      let recorder: MediaRecorder;
      if (mimeType) {
        try {
          recorder = new MediaRecorder(recordStream, {mimeType});
        } catch {
          recorder = new MediaRecorder(recordStream);
        }
      } else {
        recorder = new MediaRecorder(recordStream);
      }

      chunksRef.current = [];
      recordedSamplesRef.current = [];
      sendOnStopRef.current = false;
      recordStartedAtRef.current = Date.now();

      // Live microphone waveform capture via Web Audio API
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          levelTimerRef.current = window.setInterval(() => {
            analyser.getByteTimeDomainData(dataArray);
            let sum = 0;
            for (let i = 0; i < dataArray.length; i++) {
              const norm = (dataArray[i] - 128) / 128;
              sum += norm * norm;
            }
            const rms = Math.sqrt(sum / dataArray.length);
            const scaled = Math.max(2, Math.min(31, Math.round(rms * 95)));
            recordedSamplesRef.current.push(scaled);
            setLiveLevels((prev) => [...prev.slice(-27), scaled]);
          }, 80);
        }
      } catch {
        // Live visualizer is optional; recording still proceeds
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const shouldSend = sendOnStopRef.current;
        const elapsedMs = Date.now() - recordStartedAtRef.current;
        const durationSec = Math.max(1, elapsedMs / 1000);
        const type = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, {type});
        const capturedSamples = recordedSamplesRef.current.slice();
        chunksRef.current = [];
        recordedSamplesRef.current = [];
        stopRecordingResources();

        if (shouldSend && elapsedMs >= 400 && blob.size > 0) {
          clearVoicePreview();
          const url = URL.createObjectURL(blob);
          voicePreviewUrlRef.current = url;
          setVoicePreview({
            blob,
            url,
            duration: durationSec,
            waveform: capturedSamples,
            replyToId: replyTo?.id,
          });
          setVoicePreviewPlaying(false);
          setVoicePreviewTime(0);
        } else if (shouldSend && elapsedMs < 400) {
          onNotify('Удерживайте кнопку дольше для записи голосового.');
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(200);
      setRecording(true);
      setRecordSeconds(0);
      hapticImpactMedium();
      telegramService.sendRecordAudioAction(dialog.id).catch(() => {});
      recordActionTimerRef.current = window.setInterval(() => {
        telegramService.sendRecordAudioAction(dialog.id).catch(() => {});
      }, 4000);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds(Math.floor((Date.now() - recordStartedAtRef.current) / 1000));
      }, 250);
    } catch (err: unknown) {
      stopRecordingResources();
      const classified = classifyMediaError(err, 'microphone');
      setMicPermError({
        message: classified.message,
        canOpenSettings:
          classified.kind === 'denied' ||
          classified.kind === 'permanently_denied' ||
          classified.kind === 'insecure',
      });
    }
  };

  const handleCancelVoice = () => {
    sendOnStopRef.current = false;
    hapticImpactLight();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        stopRecordingResources();
      }
    } else {
      stopRecordingResources();
    }
  };

  const handleFinishVoice = () => {
    sendOnStopRef.current = true;
    hapticImpactLight();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        stopRecordingResources();
      }
    } else {
      stopRecordingResources();
    }
  };

  const handleToggleVoicePreviewPlay = () => {
    if (!voicePreview) return;
    hapticImpactLight();
    let audio = voicePreviewAudioRef.current;
    if (!audio || audio.src !== voicePreview.url) {
      audio = new Audio(voicePreview.url);
      audio.preload = 'metadata';
      audio.addEventListener('timeupdate', () => {
        setVoicePreviewTime(Number.isFinite(audio!.currentTime) ? audio!.currentTime : 0);
      });
      audio.addEventListener('play', () => setVoicePreviewPlaying(true));
      audio.addEventListener('pause', () => setVoicePreviewPlaying(false));
      audio.addEventListener('ended', () => {
        setVoicePreviewPlaying(false);
        setVoicePreviewTime(0);
        try {
          audio!.currentTime = 0;
        } catch {
          // ignore
        }
      });
      voicePreviewAudioRef.current = audio;
    }
    if (audio.paused) {
      audioPlayer.pause();
      void audio.play().catch(() => {
        onNotify('Не удалось воспроизвести запись');
      });
    } else {
      audio.pause();
    }
  };

  const handleSeekVoicePreview = (fraction: number) => {
    if (!voicePreview) return;
    const clamped = Math.max(0, Math.min(1, fraction));
    const targetSec = clamped * voicePreview.duration;
    setVoicePreviewTime(targetSec);
    if (voicePreviewAudioRef.current) {
      const dur =
        Number.isFinite(voicePreviewAudioRef.current.duration) &&
        voicePreviewAudioRef.current.duration > 0
          ? voicePreviewAudioRef.current.duration
          : voicePreview.duration;
      try {
        voicePreviewAudioRef.current.currentTime = clamped * dur;
      } catch {
        // ignore
      }
    }
  };

  const handleDiscardVoicePreview = () => {
    hapticImpactLight();
    clearVoicePreview();
  };

  const handleConfirmSendVoicePreview = async () => {
    if (!voicePreview || sending) return;
    hapticImpactMedium();
    const {blob, duration, waveform, replyToId} = voicePreview;
    clearVoicePreview();
    if (replyTo && replyTo.id === replyToId) {
      setReplyTo(null);
    }
    await onSendVoice(blob, duration, waveform, replyToId);
  };

  const handleMicPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    micPressedAtRef.current = Date.now();
    micHoldingRef.current = true;
    if (!recording) {
      handleStartVoice();
    }
  };

  const handleMicPointerUp = () => {
    if (!micHoldingRef.current) return;
    micHoldingRef.current = false;
    const heldMs = Date.now() - micPressedAtRef.current;
    const recMs =
      recordStartedAtRef.current > 0 ? Date.now() - recordStartedAtRef.current : 0;
    // Hold-to-record: auto-send only if user actually held while recording >= 350ms
    if (
      heldMs >= 350 &&
      recMs >= 350 &&
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== 'inactive'
    ) {
      handleFinishVoice();
    }
  };

  const handleMicPointerCancel = () => {
    micHoldingRef.current = false;
  };

  const handleRoundPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (sending) return;
    roundPressedAtRef.current = Date.now();
    roundHoldingRef.current = true;
    triggerHaptic('light');
    setShowStickers(false);
    if (!recordingRound) {
      setRecordingRound(true);
    }
  };

  const clearRecordHoldTimer = () => {
    if (recordHoldTimerRef.current !== null) {
      window.clearTimeout(recordHoldTimerRef.current);
      recordHoldTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearRecordHoldTimer();
    };
  }, []);

  const activeRecordMode: 'voice' | 'video' =
    onSendRoundVideo && composerRecordMode === 'video' ? 'video' : 'voice';

  const handleRecordBtnPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (sending) return;
    const mode = activeRecordMode;
    clearRecordHoldTimer();
    recordHoldTriggeredRef.current = false;
    recordSuppressClickRef.current = false;
    recordPointerStartRef.current = {x: e.clientX, y: e.clientY, mode};

    recordHoldTimerRef.current = window.setTimeout(() => {
      recordHoldTimerRef.current = null;
      recordHoldTriggeredRef.current = true;
      recordSuppressClickRef.current = true;
      triggerHaptic('light');
      if (mode === 'video' && onSendRoundVideo) {
        roundPressedAtRef.current = Date.now();
        roundHoldingRef.current = true;
        setShowStickers(false);
        if (!recordingRound) {
          setRecordingRound(true);
        }
      } else {
        micPressedAtRef.current = Date.now();
        micHoldingRef.current = true;
        if (!recording) {
          void handleStartVoice();
        }
      }
    }, 220);
  };

  const handleRecordBtnPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (recordHoldTimerRef.current === null || !recordPointerStartRef.current) return;
    const dx = e.clientX - recordPointerStartRef.current.x;
    const dy = e.clientY - recordPointerStartRef.current.y;
    if (Math.hypot(dx, dy) > 24) {
      clearRecordHoldTimer();
      recordPointerStartRef.current = null;
    }
  };

  const handleRecordBtnPointerUp = () => {
    const mode = recordPointerStartRef.current?.mode ?? activeRecordMode;
    clearRecordHoldTimer();
    recordPointerStartRef.current = null;
    if (recordHoldTriggeredRef.current) {
      recordHoldTriggeredRef.current = false;
      if (mode === 'voice') {
        handleMicPointerUp();
      }
    }
  };

  const handleRecordBtnPointerCancel = () => {
    clearRecordHoldTimer();
    recordPointerStartRef.current = null;
    recordHoldTriggeredRef.current = false;
    recordSuppressClickRef.current = false;
    handleMicPointerCancel();
  };

  const handleRecordBtnClick = () => {
    if (recordSuppressClickRef.current) {
      recordSuppressClickRef.current = false;
      return;
    }
    if (sending || !onSendRoundVideo) return;
    triggerHaptic('selection');
    setComposerRecordMode((prev) => (prev === 'voice' ? 'video' : 'voice'));
  };

  // Keep references to legacy helper handlers alive for voice hold/cancel flow
  void handleMicPointerDown;
  void handleRoundPointerDown;

  useEffect(() => {
    if (!recordingRound) {
      roundHoldingRef.current = false;
      return;
    }
    const onWindowPointerUp = () => {
      if (!roundHoldingRef.current) return;
      roundHoldingRef.current = false;
      const heldMs = Date.now() - roundPressedAtRef.current;
      if (heldMs >= 450) {
        setRoundHoldReleaseNonce((n) => n + 1);
      }
    };
    const onWindowPointerCancel = () => {
      roundHoldingRef.current = false;
    };
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerCancel);
    return () => {
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerCancel);
    };
  }, [recordingRound]);

  useEffect(() => {
    if (!micPermError) return;
    const clearOnResume = () => {
      if (document.visibilityState === 'visible') {
        setMicPermError(null);
      }
    };
    window.addEventListener('luna-permissions-resume', clearOnResume);
    document.addEventListener('visibilitychange', clearOnResume);
    return () => {
      window.removeEventListener('luna-permissions-resume', clearOnResume);
      document.removeEventListener('visibilitychange', clearOnResume);
    };
  }, [micPermError]);

  if (!dialog) {
    return (
      <main className="luna-chat-bg hidden md:flex flex-1 flex-col items-center justify-center bg-transparent px-6 text-center">
        <div className="glass-subcard rounded-2xl px-5 py-3 backdrop-blur-xl">
          <p className="text-sm text-[#D1D5DB]">Выберите чат, чтобы начать переписку</p>
        </div>
      </main>
    );
  }

  const canCall =
    dialog.entity instanceof Api.User && !dialog.entity.bot && !dialog.entity.self;
  const rawClient = telegramService.getRawClient();

  const handleEdgeTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (window.innerWidth >= 768 || e.touches.length !== 1) return;
    if (activePhotoViewer || activeCommentsPost || showAttachAlert || msgSelectMode) return;
    const t = e.touches[0];
    const fromLeftEdge = t.clientX <= 28;
    const fromRightEdge = t.clientX >= window.innerWidth - 28;
    const target = e.target instanceof Element ? e.target : null;
    if (
      target &&
      target.closest(
        'input, textarea, select, [contenteditable="true"], [data-msg-reply-swipe="true"], pre, code, .overflow-x-auto'
      )
    ) {
      return;
    }

    if (fromLeftEdge) {
      edgeModeRef.current = 'right-exit';
    } else if (fromRightEdge) {
      edgeModeRef.current = 'left-exit';
    } else {
      return;
    }

    edgeStartXRef.current = t.clientX;
    edgeStartYRef.current = t.clientY;
    edgeLockedRef.current = null;
    edgeHapticDoneRef.current = false;
  };

  const handleEdgeTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    if (
      edgeStartXRef.current === null ||
      edgeStartYRef.current === null ||
      edgeModeRef.current === null ||
      e.touches.length !== 1
    ) {
      return;
    }
    const t = e.touches[0];
    const dx = t.clientX - edgeStartXRef.current;
    const dy = t.clientY - edgeStartYRef.current;

    if (edgeLockedRef.current === null) {
      if (Math.abs(dx) < 14 && Math.abs(dy) < 14) return;
      const validDir =
        edgeModeRef.current === 'right-exit' ? dx > 0 : dx < 0;
      if (validDir && Math.abs(dx) > Math.abs(dy) * 1.65) {
        edgeLockedRef.current = true;
        setSuppressEnterAnimChatId(dialog.id);
        setIsEdgeSwiping(true);
      } else {
        edgeLockedRef.current = false;
        edgeStartXRef.current = null;
        edgeStartYRef.current = null;
        edgeModeRef.current = null;
        return;
      }
    }
    if (!edgeLockedRef.current) return;

    const clamped =
      edgeModeRef.current === 'right-exit'
        ? Math.max(0, Math.min(window.innerWidth, dx))
        : Math.min(0, Math.max(-window.innerWidth, dx));
    setEdgeSwipeX(clamped);
    if (Math.abs(clamped) >= 75 && !edgeHapticDoneRef.current) {
      edgeHapticDoneRef.current = true;
      hapticImpactLight();
    } else if (Math.abs(clamped) < 75 && edgeHapticDoneRef.current) {
      edgeHapticDoneRef.current = false;
    }
  };

  const handleEdgeTouchEnd = () => {
    const shouldClose =
      edgeLockedRef.current === true && Math.abs(edgeSwipeXRef.current) >= 75;
    edgeStartXRef.current = null;
    edgeStartYRef.current = null;
    edgeLockedRef.current = null;
    edgeModeRef.current = null;
    edgeHapticDoneRef.current = false;
    setIsEdgeSwiping(false);
    setEdgeSwipeX(0);
    if (shouldClose) {
      onBack();
    }
  };

  return (
    <main
      key={dialog.id}
      onTouchStart={handleEdgeTouchStart}
      onTouchMove={handleEdgeTouchMove}
      onTouchEnd={handleEdgeTouchEnd}
      onTouchCancel={handleEdgeTouchEnd}
      style={
        edgeSwipeX !== 0
          ? {
              transform: `translate3d(${edgeSwipeX}px, 0, 0)`,
              transition: isEdgeSwiping ? 'none' : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
            }
          : undefined
      }
      onAnimationEnd={(e) => {
        if (e.currentTarget === e.target && e.animationName === 'slideInFromRight') {
          setSuppressEnterAnimChatId(dialog.id);
        }
      }}
      className={`luna-chat-bg relative flex h-full w-full flex-1 flex-col overflow-hidden bg-transparent safe-pr ${
        isClosing
          ? 'animate-chat-exit'
          : isEdgeSwiping || edgeSwipeX !== 0 || suppressEnterAnimChatId === dialog.id
            ? ''
            : 'animate-chat-enter'
      }`}
    >
      {chatAppearance.customBgDataUrl ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
        >
          <img
            src={chatAppearance.customBgDataUrl}
            alt=""
            className="h-full w-full scale-105 object-cover"
            style={{filter: `blur(${chatAppearance.bgBlur}px)`}}
          />
          <div
            className="absolute inset-0 bg-black"
            style={{opacity: chatAppearance.bgDim / 100}}
          />
        </div>
      ) : cloudWp ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
          style={{background: cloudWp.cssBackground}}
        >
          {cloudWp.isPattern ? (
            (() => {
              const isDarkBg =
                typeof cloudWp.isDark === 'boolean'
                  ? cloudWp.isDark
                  : isDarkCssBackground(cloudWp.cssBackground);
              const patternTint = isDarkBg
                ? cloudWp.accentHex || '#ffffff'
                : '#0f172a';
              const patternOpacity = Math.max(
                isDarkBg ? 0.2 : 0.12,
                Math.min(0.42, Math.abs(cloudWp.intensity ?? 32) / 100)
              );

              const themePatternKey = cloudWp.themeEmoticon
                ? resolveThemePatternKey(cloudWp.themeEmoticon, cloudWp.title)
                : 'default';
              const hasDedicatedThemePattern =
                themePatternKey !== 'default' && themePatternKey !== 'unknown';

              if (cloudWp.imageUrl && cloudWp.isSvgPattern && !hasDedicatedThemePattern) {
                return (
                  <div
                    className="absolute inset-0"
                    style={{
                      backgroundColor: patternTint,
                      opacity: patternOpacity,
                      WebkitMaskImage: `url("${cloudWp.imageUrl}")`,
                      maskImage: `url("${cloudWp.imageUrl}")`,
                      WebkitMaskSize: '360px auto',
                      maskSize: '360px auto',
                      WebkitMaskRepeat: 'repeat',
                      maskRepeat: 'repeat',
                    }}
                  />
                );
              }

              if (cloudWp.imageUrl && !cloudWp.themeEmoticon) {
                return (
                  <img
                    src={cloudWp.imageUrl}
                    alt=""
                    className="h-full w-full scale-105 object-cover mix-blend-soft-light"
                    style={{
                      filter: cloudWp.blur ? 'blur(8px)' : undefined,
                      opacity: Math.max(0.16, Math.min(0.6, Math.abs(cloudWp.intensity ?? 40) / 100)),
                    }}
                  />
                );
              }

              const themedPatternUrl = buildThemedPatternDataUrl({
                emoticon: cloudWp.themeEmoticon,
                title: cloudWp.title,
                strokeColor: patternTint,
                strokeWidth: 1.65,
              });
              return (
                <div
                  className="absolute inset-0"
                  style={{
                    backgroundImage: `url("${themedPatternUrl}")`,
                    backgroundSize: '280px 280px',
                    backgroundRepeat: 'repeat',
                    opacity: isDarkBg ? 0.28 : 0.16,
                  }}
                />
              );
            })()
          ) : (
            <>
              {cloudWp.imageUrl && (
                <img
                  src={cloudWp.imageUrl}
                  alt=""
                  className="h-full w-full scale-105 object-cover"
                  style={{
                    filter: cloudWp.blur ? 'blur(8px)' : undefined,
                    opacity: 1,
                  }}
                />
              )}
              {cloudWp.imageUrl && typeof cloudWp.dim === 'number' && cloudWp.dim > 0 && (
                <div
                  className="absolute inset-0 bg-black"
                  style={{opacity: Math.min(0.65, cloudWp.dim / 100)}}
                />
              )}
            </>
          )}
        </div>
      ) : chatBgPreset.layerClass ? (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 z-0 ${chatBgPreset.layerClass}`}
        />
      ) : null}

      <div
        aria-hidden="true"
        className="luna-chat-extra-dim-layer pointer-events-none absolute inset-0 z-0"
      />

      {!chatAppearance.customBgDataUrl && !cloudWp && !chatBgPreset.layerClass && (
        <ChatStars theme={theme} />
      )}

      {/* Header */}
      <div className="luna-chat-header-shell pointer-events-none relative z-40 shrink-0 px-2.5 sm:px-3">
        <header className={`pointer-events-auto relative flex min-h-[54px] items-center justify-between gap-2 rounded-full ${
          msgSelectMode
            ? 'bg-transparent'
            : dialog.isSaved && searchOpen
              ? 'luna-chat-header-pill px-1.5 py-1 sm:px-2'
              : 'luna-chat-header-pill pl-1.5 pr-2 py-1 sm:pl-2 sm:pr-2.5'
        }`}>
        {dialog.isSaved && searchOpen && !msgSelectMode ? (
          <div className="relative flex w-full items-center gap-2 animate-fade-in">
            <button
              type="button"
              onClick={closeChatSearch}
              aria-label="Закрыть поиск"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#38BDF8] to-[#2563EB] text-white shadow-[0_3px_10px_rgba(37,99,235,0.35)] transition active:scale-95 cursor-pointer"
            >
              <Bookmark className="h-[19px] w-[19px] fill-white" />
            </button>

            <div className="luna-saved-search-input-pill relative flex h-10 min-w-0 flex-1 items-center rounded-full px-3">
              <Search className="mr-2 h-[18px] w-[18px] shrink-0 text-[#9CA3AF]" strokeWidth={2} />
              <input
                ref={searchInputRef}
                type="text"
                enterKeyHint="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchMatchIds.length > 0) {
                    e.preventDefault();
                    const target = searchMatchIds[searchActiveIdx] ?? searchMatchIds[0];
                    if (target) void handleJumpToMessage(target, 2000);
                  } else if (e.key === 'Escape') {
                    closeChatSearch();
                  }
                }}
                placeholder="Поиск"
                className="min-w-0 flex-1 bg-transparent text-[15px] text-current placeholder-[#9CA3AF] outline-none"
              />

              {searchLoading && (
                <Loader2 className="mr-1.5 h-4 w-4 shrink-0 animate-spin text-[#2AABEE]" />
              )}

              {searchQuery.trim().length > 0 && searchMatchIds.length > 0 && (
                <div className="mr-1 flex shrink-0 items-center">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setSearchActiveIdx((i) => {
                        const next = (i + 1) % searchMatchIds.length;
                        const id = searchMatchIds[next];
                        if (id) void handleJumpToMessage(id, 1800);
                        return next;
                      });
                    }}
                    aria-label="Предыдущее совпадение"
                    className="flex h-7 w-7 items-center justify-center rounded-full text-[#9CA3AF] transition hover:bg-white/[0.1] cursor-pointer"
                  >
                    <ChevronUp className="h-[18px] w-[18px]" strokeWidth={1.9} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setSearchActiveIdx((i) => {
                        const next = (i - 1 + searchMatchIds.length) % searchMatchIds.length;
                        const id = searchMatchIds[next];
                        if (id) void handleJumpToMessage(id, 1800);
                        return next;
                      });
                    }}
                    aria-label="Следующее совпадение"
                    className="flex h-7 w-7 items-center justify-center rounded-full text-[#9CA3AF] transition hover:bg-white/[0.1] cursor-pointer"
                  >
                    <ChevronDown className="h-[18px] w-[18px]" strokeWidth={1.9} />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  if (searchQuery) {
                    setSearchQuery('');
                    searchInputRef.current?.focus({preventScroll: true});
                  } else {
                    closeChatSearch();
                  }
                }}
                aria-label={searchQuery ? 'Очистить поиск' : 'Закрыть поиск'}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] transition hover:bg-white/[0.1] cursor-pointer"
              >
                <X className="h-[18px] w-[18px]" strokeWidth={1.9} />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setJumpToDateOpen(true);
              }}
              title="Перейти к дате"
              aria-label="Перейти к дате"
              className="luna-header-icon-btn tap-bounce flex h-10 w-10 shrink-0 items-center justify-center rounded-full cursor-pointer"
            >
              <Calendar className="h-[20px] w-[20px]" strokeWidth={1.85} />
            </button>

            {/* Floating dropdown card directly under search pill matching Telegram */}
            {searchQuery.trim().length > 0 && (
              <div className="luna-saved-search-dropdown absolute left-11 right-11 top-[calc(100%+10px)] z-50 max-h-[60dvh] overflow-y-auto rounded-[22px] p-1.5 tg-scroll animate-modal-in">
                {searchLoading && savedSearchResults.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 py-6 text-[13px] text-[#9CA3AF]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#2AABEE]" />
                    <span>Поиск сообщений…</span>
                  </div>
                ) : savedSearchResults.length === 0 ? (
                  <div className="py-6 text-center text-[13px] text-[#9CA3AF]">
                    Ничего не найдено
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    {savedSearchResults.map((msg, idx) => {
                      const isActive = idx === searchActiveIdx;
                      const isFwd = Boolean(msg.forwardedFrom);
                      const sourceTitle =
                        msg.forwardedFrom ||
                        [currentUser?.firstName, currentUser?.lastName].filter(Boolean).join(' ').trim() ||
                        'Избранное';
                      const avatarId = msg.forwardedFromId || (isFwd ? `fwd-${msg.id}` : 'me');
                      const displayDate = formatSavedSearchDate(msg.date);

                      return (
                        <button
                          key={msg.id}
                          type="button"
                          onClick={() => {
                            triggerHaptic('selection');
                            setSearchActiveIdx(idx);
                            void handleJumpToMessage(msg.id, 2200);
                            closeChatSearch();
                          }}
                          className={`luna-saved-search-item flex w-full items-center gap-3 rounded-[16px] px-2.5 py-2 text-left transition-colors cursor-pointer ${
                            isActive ? 'is-active' : ''
                          }`}
                        >
                          <div className="shrink-0">
                            {isFwd && msg.forwardedFromId ? (
                              <Avatar id={avatarId} title={sourceTitle} size="md" />
                            ) : isFwd ? (
                              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-[#38BDF8] to-[#6366F1] text-[15px] font-bold text-white">
                                {sourceTitle.charAt(0).toUpperCase()}
                              </span>
                            ) : (
                              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-[#38BDF8] to-[#2563EB] text-white">
                                <Bookmark className="h-[18px] w-[18px] fill-white" />
                              </span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[14.5px] font-semibold leading-tight">
                                {sourceTitle}
                              </span>
                              <span className="shrink-0 text-[12px] text-[#9CA3AF]">
                                {displayDate}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-1 truncate text-[13px] leading-snug text-[#9CA3AF]">
                              {isFwd && (
                                <Forward className="h-3.5 w-3.5 shrink-0 opacity-75" strokeWidth={2.2} />
                              )}
                              <span className="truncate">
                                {renderHighlightedSnippet(msg.text || '', searchQuery)}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : msgSelectMode ? (
          <div className="flex w-full items-center gap-2 py-0.5 animate-fade-in">
            <button
              type="button"
              onClick={handleCancelSelectMode}
              aria-label="Отменить выбор"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.12] text-white backdrop-blur-xl transition active:scale-95 hover:bg-white/[0.2] cursor-pointer"
            >
              <X className="h-[18px] w-[18px]" strokeWidth={2.2} />
            </button>

            <div className="flex h-10 min-w-0 flex-1 items-center rounded-full border border-white/15 bg-white/[0.12] px-4 backdrop-blur-xl">
              <span className="truncate text-[15px] font-semibold text-white">
                Выбрано {selectedMsgIds.size}
              </span>
            </div>

            <div className="flex h-10 shrink-0 items-center gap-0.5 rounded-full border border-white/15 bg-white/[0.12] px-1.5 backdrop-blur-xl">
              {canEditSelected && (
                <button
                  type="button"
                  onClick={handleEditSelected}
                  title="Изменить"
                  aria-label="Изменить"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-white transition hover:bg-white/[0.15] active:scale-95 cursor-pointer"
                >
                  <Pencil className="h-[17px] w-[17px]" strokeWidth={2} />
                </button>
              )}

              {selectedCopyText.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleCopySelected()}
                  title="Копировать"
                  aria-label="Копировать"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-white transition hover:bg-white/[0.15] active:scale-95 cursor-pointer"
                >
                  <Copy className="h-[17px] w-[17px]" strokeWidth={2} />
                </button>
              )}

              {downloadableSelectedMessages.length > 0 && (
                <button
                  type="button"
                  disabled={bulkDeleting}
                  onClick={handleDownloadSelected}
                  title={`Скачать (${downloadableSelectedMessages.length})`}
                  aria-label="Скачать выбранные"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-white transition hover:bg-white/[0.15] active:scale-95 disabled:opacity-40 cursor-pointer"
                >
                  <Download className="h-[17px] w-[17px]" strokeWidth={2} />
                </button>
              )}

              {forwardableSelectedIds.length > 0 && (
                <button
                  type="button"
                  disabled={bulkDeleting}
                  onClick={handleStartBulkForward}
                  title="Переслать"
                  aria-label="Переслать"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-white transition hover:bg-white/[0.15] active:scale-95 disabled:opacity-40 cursor-pointer"
                >
                  <Forward className="h-[18px] w-[18px]" strokeWidth={2} />
                </button>
              )}

              {canDeleteSelectedMessages && (
                <button
                  type="button"
                  disabled={selectedMsgIds.size === 0 || bulkDeleting}
                  onClick={() => {
                    triggerHaptic('light');
                    setBulkDeleteOpen(true);
                  }}
                  title="Удалить"
                  aria-label="Удалить"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-white transition hover:bg-rose-500/30 active:scale-95 disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="h-[17px] w-[17px]" strokeWidth={2} />
                </button>
              )}
            </div>
          </div>
        ) : (
        <>
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Назад к списку чатов"
            className="luna-header-icon-btn tap-bounce flex md:hidden h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] cursor-pointer"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="flex items-center gap-2.5 min-w-0 rounded-full py-0.5 pr-2">
            <div
              onClick={() => onOpenProfile(dialog)}
              className="shrink-0 cursor-pointer"
            >
              <Avatar
                id={dialog.id}
                title={dialog.title}
                isSaved={dialog.isSaved}
                showStatus={isPrivateUserChat}
                online={isPrivateUserChat ? headerIsOnline : false}
                size="sm"
                allowVideo={!dialog.isSaved}
                priority="high"
                onPreview={onOpenAvatar}
              />
            </div>

            <button
              type="button"
              onClick={() => onOpenProfile(dialog)}
              className="min-w-0 rounded-lg py-0.5 pr-1 text-left transition-colors cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <h2 className="truncate text-[15px] font-semibold leading-tight text-[#F3F4F6]">
                  {dialog.title}
                </h2>
                {dialog.emojiStatusDocId && (
                  <AnimatedCustomEmoji
                    documentId={dialog.emojiStatusDocId}
                    fallback=""
                    size={16}
                    animate
                    priority="high"
                    className="shrink-0"
                  />
                )}
              </div>
              <div
                className={`mt-[1px] block truncate text-[12.5px] leading-tight ${
                  !dialog.isSaved && typingAction
                    ? 'font-medium text-[#38BDF8]'
                    : isPrivateUserChat && headerIsOnline
                      ? 'font-medium text-[#22C55E]'
                      : 'text-[#9CA3AF]'
                }`}
              >
                {!dialog.isSaved && typingAction ? typingAction : headerStatusText}
              </div>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {dialog.isLeft && dialog.isGroup && !chatPerms.isBroadcastChannel && (
            <button
              type="button"
              disabled={joiningChannel}
              onClick={() => onJoinChannel(dialog)}
              className="glass-btn-accent flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-white disabled:opacity-50 cursor-pointer"
            >
              {joiningChannel ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <span>Вступить</span>
              )}
            </button>
          )}

          {(dialog.unreadCount > 0 || (dialog.unreadMentionsCount ?? 0) > 0) && !dialog.isSaved && (
            <button
              type="button"
              onClick={onMarkAsRead}
              title="Прочитать"
              aria-label="Прочитать"
              className="luna-header-icon-btn tap-bounce flex h-9 w-9 sm:w-auto items-center justify-center gap-1.5 rounded-full sm:px-3 text-xs font-medium text-[#E5E7EB] cursor-pointer"
            >
              <CheckCheck className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-[#38BDF8]" />
              <span className="hidden sm:inline">Прочитать</span>
            </button>
          )}

          {canCall && (
            <button
              type="button"
              onClick={() => onStartCall(dialog)}
              title="Голосовой звонок"
              aria-label="Позвонить"
              className="luna-header-icon-btn tap-bounce flex h-9 w-9 items-center justify-center rounded-full text-[#E5E7EB] cursor-pointer"
            >
              <Phone className="h-[19px] w-[19px]" strokeWidth={1.85} />
            </button>
          )}

          {(scheduledCount > 0 || dialog.isSaved) && (
            <button
              type="button"
              onClick={() => {
                hapticImpactLight();
                setScheduledQueueOpen(true);
              }}
              title={dialog.isSaved ? 'Напоминания' : 'Отложенные сообщения'}
              aria-label={dialog.isSaved ? 'Напоминания' : 'Отложенные сообщения'}
              className="luna-header-icon-btn tap-bounce relative flex h-9 w-9 items-center justify-center rounded-full text-[#E5E7EB] cursor-pointer"
            >
              <CalendarClock className="h-[19px] w-[19px]" strokeWidth={1.85} />
              {scheduledCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#38BDF8] px-1 text-[9.5px] font-bold leading-none text-[#050507] font-mono-num">
                  {scheduledCount > 99 ? '99+' : scheduledCount}
                </span>
              )}
            </button>
          )}

          {(dialog.isGroup || dialog.isChannel) && (
            <button
              type="button"
              onClick={() => {
                hapticImpactLight();
                setGroupCallOpen(true);
              }}
              title={dialog.isChannel ? 'Трансляция канала' : 'Видеочат группы'}
              aria-label={dialog.isChannel ? 'Трансляция канала' : 'Видеочат группы'}
              className="luna-header-icon-btn tap-bounce flex h-9 w-9 items-center justify-center rounded-full text-[#E5E7EB] cursor-pointer"
            >
              <Radio className="h-[19px] w-[19px]" strokeWidth={1.85} />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (searchOpen) {
                closeChatSearch();
              } else {
                openChatSearch();
              }
            }}
            title="Поиск в чате"
            aria-label="Поиск в чате"
            className={`luna-header-icon-btn tap-bounce flex h-9 w-9 items-center justify-center rounded-full cursor-pointer ${
              searchOpen ? 'is-active text-[#38BDF8]' : 'text-[#E5E7EB]'
            }`}
          >
            <Search className="h-[19px] w-[19px]" strokeWidth={1.85} />
          </button>

          <div ref={menuRootRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              disabled={isJumpingToFirst}
              title="Меню чата"
              aria-label="Меню чата"
              className="luna-header-icon-btn tap-bounce flex h-9 w-9 items-center justify-center rounded-full text-[#E5E7EB] disabled:opacity-70 cursor-pointer"
            >
              {isJumpingToFirst ? (
                <Loader2 className="h-[18px] w-[18px] animate-spin text-[#38BDF8]" />
              ) : (
                <MoreVertical className="h-[19px] w-[19px]" strokeWidth={1.85} />
              )}
            </button>

            {menuOpen && (
              <div className="glass-popover absolute right-0 top-[calc(100%+8px)] z-50 w-52 rounded-2xl p-1.5 animate-modal-in">
                <button
                  type="button"
                  onClick={handleJumpToFirstMessage}
                  disabled={isJumpingToFirst}
                  className="tap-bounce flex h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] active:bg-white/[0.1] md:hover:bg-white/[0.07] transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <ArrowUpToLine className="h-4 w-4 text-[#7DD3FC]" />
                  <span>В начало чата</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    openChatSearch();
                  }}
                  className="tap-bounce flex h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] active:bg-white/[0.1] md:hover:bg-white/[0.07] transition-colors cursor-pointer"
                >
                  <Search className="h-4 w-4 text-[#7DD3FC]" />
                  <span>Поиск</span>
                </button>

                {!dialog.isGroup && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setShowAppearanceModal(true);
                    }}
                    className="tap-bounce flex h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] active:bg-white/[0.1] md:hover:bg-white/[0.07] transition-colors cursor-pointer"
                  >
                    <Palette className="h-4 w-4 text-[#7DD3FC]" />
                    <span>Оформление чата</span>
                  </button>
                )}

                {dialog.isUser &&
                  !dialog.isBot &&
                  !dialog.isSaved &&
                  !dialog.isGroup &&
                  !dialog.isChannel && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setShowWallpaperSheet(true);
                      }}
                      className="tap-bounce flex h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] active:bg-white/[0.1] md:hover:bg-white/[0.07] transition-colors cursor-pointer"
                    >
                      <ImageIcon className="h-4 w-4 text-[#7DD3FC]" />
                      <span>Обои</span>
                    </button>
                  )}

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setJumpToDateOpen(true);
                  }}
                  className="tap-bounce flex h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] active:bg-white/[0.1] md:hover:bg-white/[0.07] transition-colors cursor-pointer"
                >
                  <Calendar className="h-4 w-4 text-[#7DD3FC]" />
                  <span>Перейти к дате</span>
                </button>

                {(dialog.isGroup || dialog.isChannel) && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setGroupCallOpen(true);
                      }}
                      className="tap-bounce flex h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] active:bg-white/[0.1] md:hover:bg-white/[0.07] transition-colors cursor-pointer"
                    >
                      <Radio className="h-4 w-4 text-[#7DD3FC]" />
                      <span>{dialog.isChannel ? 'Трансляция' : 'Видеочат'}</span>
                    </button>
                    {Boolean(chatPerms.canManage) && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setGroupAdminOpen(true);
                        }}
                        className="tap-bounce flex h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] active:bg-white/[0.1] md:hover:bg-white/[0.07] transition-colors cursor-pointer"
                      >
                        <Pencil className="h-4 w-4 text-[#7DD3FC]" />
                        <span>Управление</span>
                      </button>
                    )}
                  </>
                )}

                {chatPerms.canWrite && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setContactModalOpen(true);
                    }}
                    className="tap-bounce flex h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] active:bg-white/[0.1] md:hover:bg-white/[0.07] transition-colors cursor-pointer"
                  >
                    <UserPlus className="h-4 w-4 text-[#7DD3FC]" />
                    <span>Отправить контакт</span>
                  </button>
                )}

                {!dialog.isGroup && !dialog.isChannel && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setStatsModalOpen(true);
                    }}
                    className="tap-bounce flex h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] active:bg-white/[0.1] md:hover:bg-white/[0.07] transition-colors cursor-pointer"
                  >
                    <BarChart3 className="h-4 w-4 shrink-0 text-[#7DD3FC]" />
                    <span>Статистика чата</span>
                  </button>
                )}

                {dialog.isUser &&
                  !dialog.isBot &&
                  !dialog.isSaved &&
                  !dialog.isGroup &&
                  !dialog.isChannel && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        if (isExportingChat) {
                          setExportModalOpen(true);
                          return;
                        }
                        if (exportAbortRef.current) {
                          exportAbortRef.current.abort();
                        }
                        const controller = new AbortController();
                        exportAbortRef.current = controller;
                        exportDialogRef.current = dialog;
                        exportCompletedItemsRef.current = null;
                        exportSnapshotGetterRef.current = null;
                        setExportError(null);
                        setExportIsPartial(false);
                        setExportSaving(false);
                        setExportProgressCount(0);
                        setExportTotalCount(chatTotalMessagesCount);
                        setExportOldestDate(null);
                        setExportNewestDate(null);
                        setExportFloodWaitSec(null);
                        setExportStartedAt(Date.now());
                        setExportStatus('loading');
                        setExportModalOpen(true);
                        void (async () => {
                          try {
                            const result = await telegramService.exportChatHistoryFast(
                              dialog.id,
                              {
                                signal: controller.signal,
                                onProgress: (p) => {
                                  if (exportAbortRef.current !== controller) return;
                                  exportSnapshotGetterRef.current = p.getSnapshot;
                                  setExportProgressCount(p.loadedCount);
                                  if (p.totalCount !== null) {
                                    setExportTotalCount(p.totalCount);
                                  }
                                  if (p.oldestDate !== null) {
                                    setExportOldestDate(p.oldestDate);
                                  }
                                  if (p.newestDate !== null) {
                                    setExportNewestDate(p.newestDate);
                                  }
                                  setExportFloodWaitSec(p.floodWaitSec);
                                },
                              }
                            );
                            if (exportAbortRef.current !== controller) return;
                            exportCompletedItemsRef.current = result.items;
                            setExportProgressCount(result.items.length);
                            if (result.totalCount !== null) {
                              setExportTotalCount(result.totalCount);
                            }
                            setExportFloodWaitSec(null);
                            if (controller.signal.aborted) {
                              setExportIsPartial(true);
                              setExportStatus((prev) =>
                                prev === 'saved' ? 'saved' : 'stopped'
                              );
                            } else {
                              setExportIsPartial(false);
                              setExportStatus('done');
                            }
                          } catch (err: unknown) {
                            if (exportAbortRef.current !== controller) return;
                            setExportFloodWaitSec(null);
                            if (controller.signal.aborted) {
                              setExportIsPartial(true);
                              setExportStatus((prev) =>
                                prev === 'saved' ? 'saved' : 'stopped'
                              );
                              return;
                            }
                            setExportError(
                              err instanceof Error
                                ? err.message
                                : 'Не удалось скачать историю чата'
                            );
                            setExportStatus('error');
                          }
                        })();
                      }}
                      className="tap-bounce flex h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] active:bg-white/[0.1] md:hover:bg-white/[0.07] transition-colors cursor-pointer"
                    >
                      {isExportingChat ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#7DD3FC]" />
                      ) : (
                        <Download className="h-4 w-4 shrink-0 text-[#7DD3FC]" />
                      )}
                      <span>
                        {isExportingChat
                          ? `Экспорт (${exportProgressCount})…`
                          : 'Скачать чат'}
                      </span>
                    </button>
                  )}

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setDeleteForBoth(false);
                    setDeleteChatOpen(true);
                  }}
                  className="tap-bounce flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] font-medium text-red-300 active:bg-red-500/15 transition-colors cursor-pointer"
                >
                  <Trash2 className="h-4 w-4 shrink-0 text-red-400" />
                  <span>{getChatRemovalMeta(dialog).actionLabel}</span>
                </button>
              </div>
            )}
          </div>
        </div>
        </>
        )}
        </header>
      </div>

      <PinnedMessageBanner
        chatId={dialog.id}
        pinnedMessages={pinnedMessages}
        canUnpin
        onJumpToMessage={(msgId) => void handleJumpToMessage(msgId, 2000)}
        onUnpinMessage={(msgId) => handleTogglePinMessage(msgId, false)}
        onOpenUsername={onOpenUsername}
        onOpenPhone={onOpenPhone}
        onHashtagClick={handleHashtagBubble}
      />

      {dialog.isGroup && (
        <ForumTopicsBar
          chatId={dialog.id}
          activeTopicId={activeTopicId}
          onSelectTopic={(topicId) => setActiveTopicId(topicId)}
          onNotify={onNotify}
        />
      )}

      <div
        aria-hidden={!searchOpen || Boolean(dialog.isSaved)}
        className={`luna-search-shell relative z-10 shrink-0 ${searchOpen && !dialog.isSaved ? 'is-open' : ''}`}
      >
        <div className="luna-search-shell-inner">
          <div className="luna-search-bar flex flex-col gap-2 border-b border-white/[0.1] px-3 py-2 sm:px-4">
            <div className="flex items-center gap-2">
              <div className="relative flex min-w-0 flex-1 items-center">
                <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[#9CA3AF]" />
                <input
                  ref={searchInputRef}
                  type="text"
                  tabIndex={searchOpen ? 0 : -1}
                  enterKeyHint="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchMatchIds.length > 0) {
                      e.preventDefault();
                      setSearchActiveIdx((i) => (i + 1) % searchMatchIds.length);
                    }
                  }}
                  placeholder={
                    dialog.isSaved ? 'Поиск в Избранном...' : 'Поиск в чате...'
                  }
                  className="glass-input h-9 w-full pl-9 pr-8 text-[13px] text-[#F3F4F6] placeholder-[#9CA3AF]/70 outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      searchInputRef.current?.focus({preventScroll: true});
                    }}
                    aria-label="Очистить поиск"
                    className="absolute right-2 flex h-5 w-5 items-center justify-center rounded-full text-[#9CA3AF] active:bg-white/[0.12] hover:bg-white/[0.1] hover:text-[#F3F4F6] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {searchLoading ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#38BDF8]" />
              ) : searchQuery.trim() || searchFilter !== 'all' ? (
                <span className="font-mono-num shrink-0 whitespace-nowrap text-[11px] text-[#9CA3AF]">
                  {searchMatchIds.length > 0
                    ? `${searchActiveIdx + 1} из ${Math.max(searchTotalCount, searchMatchIds.length)}`
                    : '0'}
                </span>
              ) : null}

              <button
                type="button"
                disabled={searchMatchIds.length === 0}
                onClick={() => {
                  triggerHaptic('selection');
                  setSearchActiveIdx((i) => (i + 1) % searchMatchIds.length);
                }}
                aria-label="Предыдущее совпадение"
                className="dark-glass-btn tap-bounce flex min-h-[38px] min-w-[38px] md:min-h-0 md:min-w-0 md:h-8 md:w-8 shrink-0 items-center justify-center rounded-xl disabled:opacity-35 cursor-pointer"
              >
                <ChevronUp className="h-4 w-4" />
              </button>

              <button
                type="button"
                disabled={searchMatchIds.length === 0}
                onClick={() => {
                  triggerHaptic('selection');
                  setSearchActiveIdx(
                    (i) => (i - 1 + searchMatchIds.length) % searchMatchIds.length
                  );
                }}
                aria-label="Следующее совпадение"
                className="dark-glass-btn tap-bounce flex min-h-[38px] min-w-[38px] md:min-h-0 md:min-w-0 md:h-8 md:w-8 shrink-0 items-center justify-center rounded-xl disabled:opacity-35 cursor-pointer"
              >
                <ChevronDown className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={closeChatSearch}
                aria-label="Отмена поиска"
                className="dark-glass-btn tap-bounce flex min-h-[38px] min-w-[38px] md:min-h-0 md:min-w-0 md:h-8 md:w-8 shrink-0 items-center justify-center rounded-xl cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
              {SEARCH_FILTER_CHIPS.map((chip) => {
                const active = searchFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    tabIndex={searchOpen ? 0 : -1}
                    onClick={() => {
                      triggerHaptic('selection');
                      setSearchFilter(chip.id);
                    }}
                    className={`tap-bounce shrink-0 rounded-full border px-3 py-1 text-[12px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-[#38BDF8]/55 bg-[#38BDF8]/20 text-[#7DD3FC]'
                        : 'border-white/[0.1] bg-white/[0.04] text-[#9CA3AF] active:bg-white/[0.1] hover:bg-white/[0.09] hover:text-[#E5E7EB]'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            {!searchQuery.trim() && searchFilter === 'all' && (
              <div className="flex items-center justify-between px-1 pt-0.5 text-[11.5px] text-[#9CA3AF]">
                <span>Всего сообщений в чате:</span>
                {chatTotalMessagesLoading && chatTotalMessagesCount === null ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#38BDF8]" />
                ) : (
                  <span className="font-mono-num font-semibold text-[#E5E7EB]">
                    {(chatTotalMessagesCount ?? messages.length).toLocaleString('ru-RU')}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Message list viewport with iOS depth edge fade + floating glass date capsule */}
      <div className="luna-chat-viewport relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {floatingDateLabel && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 top-2.5 z-20 flex justify-center transition-all duration-300 ease-out ${
              floatingDateVisible
                ? 'translate-y-0 scale-100 opacity-100'
                : '-translate-y-2 scale-95 opacity-0'
            }`}
          >
            <span className="glass-subcard luna-date-pill luna-floating-date rounded-full px-3.5 py-1 text-[11.5px] font-medium tracking-[0.01em] text-[#F3F4F6]">
              {floatingDateLabel}
            </span>
          </div>
        )}
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          onTouchStart={handleUserScrollIntent}
          onWheel={handleUserScrollIntent}
          onPointerDown={handleUserScrollIntent}
          className="luna-chat-scroll relative z-10 flex-1 overflow-y-auto overflow-x-hidden overscroll-x-none touch-pan-y px-3 sm:px-6 pt-6 pb-6 tg-scroll"
        >
        {loading && displayedMessages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2.5 text-[#9CA3AF]">
            <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
            <span className="text-xs">Загрузка сообщений…</span>
          </div>
        ) : displayedMessages.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <p className="glass-subcard luna-empty-pill rounded-2xl px-4 py-2 text-xs text-[#D1D5DB] backdrop-blur-xl">
              {isSearchFilteredView
                ? searchLoading
                  ? 'Поиск…'
                  : 'Ничего не найдено'
                : 'Сообщений пока нет'}
            </p>
          </div>
        ) : (
          <div ref={messageListContentRef} className="mx-auto flex max-w-3xl flex-col gap-2">
            {!isSearchFilteredView && loadingOlder && (
              <div className="flex items-center justify-center gap-2 py-2 text-[11.5px] text-[#9CA3AF]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#38BDF8]" />
                <span>Загрузка старых сообщений…</span>
              </div>
            )}
            {!isSearchFilteredView && !loadingOlder && hasMoreOlder && messages.length > 0 && onLoadOlderMessages && (
              <div className="my-1 flex justify-center">
                <button
                  type="button"
                  onClick={() => triggerLoadOlder(scrollRef.current, true)}
                  className="glass-subcard luna-date-pill rounded-full px-3.5 py-1 text-[11.5px] font-medium text-[#7DD3FC] hover:opacity-90 active:scale-95 transition cursor-pointer"
                >
                  {olderLoadError
                    ? 'Ошибка загрузки — повторить'
                    : 'Загрузить ещё старые сообщения'}
                </button>
              </div>
            )}
            {!isSearchFilteredView && !loadingOlder && !hasMoreOlder && messages.length > 0 && (
              <div className="my-1 flex justify-center">
                <span className="glass-subcard luna-date-pill rounded-xl px-3 py-0.5 text-[11px] text-[#9CA3AF]">
                  Начало переписки
                </span>
              </div>
            )}
            {groupedMessages.map((item) =>
              item.type === 'date' ? (
                <div key={item.key} data-date-day={item.dayKey} className="my-2.5 flex justify-center">
                  <span className="glass-subcard luna-date-pill rounded-xl px-3 py-0.5 text-[11px] text-[#E5E7EB] backdrop-blur-md">
                    {item.label}
                  </span>
                </div>
              ) : item.type === 'album' ? (
                <div
                  key={item.key}
                  id={`msg-${dialog.id}-${item.msgs[0].id}`}
                  data-msg-id={item.msgs[0].id}
                  data-message-id={item.msgs[0].id}
                  data-msg-date={item.msgs[0].date}
                  data-msg-day={item.dayKey}
                >
                  <MediaAlbumBubble
                    messages={item.msgs}
                    showSenderName={dialog.isGroup}
                    customOutBubbleClass={chatOutBubbleClass}
                    customInBubbleClass={chatInBubbleClass}
                    onOpenPhoto={handleOpenPhotoViewer}
                    onDownloadAlbum={handleDownloadAlbum}
                    onOpenSenderProfile={
                      dialog.isGroup ? handleOpenUserProfileById : undefined
                    }
                  />
                </div>
              ) : (
                <div
                  key={item.key}
                  id={`msg-${dialog.id}-${item.msg.id}`}
                  data-msg-id={item.msg.id}
                  data-message-id={item.msg.id}
                  data-msg-date={item.msg.date}
                  data-msg-day={item.dayKey}
                  onPointerDown={(e) => handleRowPointerDown(e, item.msg)}
                  onPointerMove={handleRowPointerMove}
                  onPointerUp={clearRowHold}
                  onPointerCancel={clearRowHold}
                  onClick={
                    msgSelectMode &&
                    item.msg.id > 0 &&
                    !isChannelOrGroupCreateMessage(item.msg) &&
                    (!isServiceMessage(item.msg) || Boolean(chatPerms.canDeleteMessages))
                      ? (e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (Date.now() < suppressSelectClickUntilRef.current) return;
                          handleToggleSelectMsg(item.msg.id);
                        }
                      : undefined
                  }
                  className={`luna-msg-row relative ${
                    msgSelectMode &&
                    item.msg.id > 0 &&
                    !isChannelOrGroupCreateMessage(item.msg) &&
                    (!isServiceMessage(item.msg) || Boolean(chatPerms.canDeleteMessages))
                      ? 'flex items-center gap-2.5 rounded-2xl px-1.5 py-0.5 cursor-pointer select-none transition-colors ' +
                        (selectedMsgIds.has(item.msg.id)
                          ? 'luna-msg-row-selected bg-white/[0.08]'
                          : 'hover:bg-white/[0.035]')
                      : 'select-none'
                  } ${
                    activeSearchMsgId === item.msg.id
                      ? 'luna-search-match-active'
                      : highlightedMessageId === item.msg.id
                        ? 'luna-message-highlight'
                        : ''
                  }`}
                >
                  {msgSelectMode &&
                    item.msg.id > 0 &&
                    !isChannelOrGroupCreateMessage(item.msg) &&
                    (!isServiceMessage(item.msg) || Boolean(chatPerms.canDeleteMessages)) && (
                      <span
                        aria-hidden="true"
                        className={`luna-msg-select-check flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-[2px] transition-all ${
                          selectedMsgIds.has(item.msg.id)
                            ? 'border-[#34C759] bg-[#34C759] text-white shadow-[0_2px_8px_rgba(52,199,89,0.45)]'
                            : 'border-white/75 bg-black/20 text-transparent'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5 stroke-[3]" />
                      </span>
                    )}
                  <div
                    className={`min-w-0 flex-1 ${
                      msgSelectMode && item.msg.id > 0 ? 'pointer-events-none' : ''
                    }`}
                  >
                    <MessageBubble
                      message={
                        commentCountOverrides[item.msg.id] !== undefined &&
                        commentCountOverrides[item.msg.id] !== item.msg.repliesCount
                          ? {...item.msg, repliesCount: commentCountOverrides[item.msg.id]}
                          : item.msg
                      }
                      chatKind={
                        dialog.isSaved
                          ? 'saved'
                          : dialog.isChannel
                            ? 'channel'
                            : dialog.isGroup
                              ? 'group'
                              : dialog.isBot
                                ? 'bot'
                                : 'private'
                      }
                      showSenderName={dialog.isGroup}
                      peerTitle={
                        dialog.isGroup || dialog.isChannel || dialog.isSaved
                          ? undefined
                          : dialog.title
                      }
                      replyToMessage={
                        item.msg.replyToMsgId
                          ? messageById.get(item.msg.replyToMsgId)
                          : undefined
                      }
                      canDeleteEveryone={
                        chatPerms.isBroadcastChannel || dialog.isChannel
                          ? Boolean(chatPerms.canDeleteMessages)
                          : dialog.isGroup
                            ? Boolean(chatPerms.canDeleteMessages)
                            : true
                      }
                      isPinned={pinnedMessageIdSet.has(item.msg.id)}
                      canPin
                      onReply={chatPerms.canWrite ? handleStartReply : undefined}
                      onCopyLink={handleCopyMessageLink}
                      onForward={canForwardMessage(item.msg) ? handleForwardBubble : undefined}
                      onSaveToFavorites={
                        !dialog.isSaved && onSaveToFavorites && canForwardMessage(item.msg)
                          ? handleSaveToFavoritesBubble
                          : undefined
                      }
                      onTogglePin={handleTogglePinBubble}
                      onEdit={chatPerms.canWrite ? handleStartEdit : undefined}
                      onSelect={
                        item.msg.id > 0 &&
                        !isChannelOrGroupCreateMessage(item.msg) &&
                        (!isServiceMessage(item.msg) || Boolean(chatPerms.canDeleteMessages))
                          ? handleEnterSelectMode
                          : undefined
                      }
                      onDelete={
                        chatPerms.isBroadcastChannel || dialog.isChannel
                          ? chatPerms.canDeleteMessages
                            ? handleDeleteBubble
                            : undefined
                          : handleDeleteBubble
                      }
                      onCallBack={canCall ? handleCallBackBubble : undefined}
                      onOpenStoryReply={onOpenStoryReply}
                      onOpenUsername={onOpenUsername}
                      onOpenPhone={onOpenPhone}
                      onOpenContactChat={onOpenChatById}
                      onHashtagClick={handleHashtagBubble}
                      onBotCommandClick={
                        (isBotDialog || dialog.isGroup) &&
                        chatPerms.canWrite &&
                        !isPeerBlocked
                          ? handleBotCommandBubble
                          : undefined
                      }
                      onLinkLongPress={handleLinkLongPress}
                      onOpenAvatar={onOpenAvatar}
                      onOpenSenderProfile={
                        dialog.isGroup ? handleOpenUserProfileById : undefined
                      }
                      onOpenComments={
                        dialog.isChannel ? setActiveCommentsPost : undefined
                      }
                      onOpenStickerPack={handleOpenStickerPackBubble}
                      onOpenCustomEmoji={handleOpenCustomEmoji}
                      onJumpToMessage={handleJumpBubble}
                      onPlayMusic={handlePlayMusicBubble}
                      onViaBotClick={chatPerms.canWrite ? handleViaBotClick : undefined}
                      onSwitchInline={chatPerms.canWrite ? handleSwitchInlineButton : undefined}
                      onOpenPhotoViewer={handleOpenPhotoViewer}
                      albumPhotos={(() => {
                        const gid = getMessageGroupedId(item.msg);
                        if (!gid) return undefined;
                        const list = albumPhotosByGroupId.get(`${item.msg.chatId}:${gid}`);
                        return list && list.length > 1 ? list : undefined;
                      })()}
                      onDownloadAlbum={handleDownloadAlbum}
                      onCancelUpload={onCancelUpload}
                      customOutBubbleClass={chatOutBubbleClass}
                      customInBubbleClass={chatInBubbleClass}
                      onNotify={onNotify}
                    />
                  </div>
                </div>
              )
            )}
            {!isSearchFilteredView && loadingNewer && (
              <div className="my-2 flex items-center justify-center gap-2 text-[11px] text-[#9CA3AF]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#38BDF8]" />
                <span>Загрузка более новых сообщений…</span>
              </div>
            )}
            {!isSearchFilteredView && !loadingNewer && hasMoreNewer && messages.length > 0 && onLoadNewerMessages && (
              <div className="my-1.5 flex justify-center">
                <button
                  type="button"
                  onClick={() => triggerLoadNewer(true)}
                  className="glass-subcard luna-date-pill rounded-full px-3.5 py-1 text-[11.5px] font-medium text-[#7DD3FC] hover:opacity-90 active:scale-95 transition cursor-pointer"
                >
                  {newerLoadError
                    ? 'Ошибка загрузки — повторить'
                    : 'Загрузить более новые сообщения'}
                </button>
              </div>
            )}
          </div>
        )}
        </div>
      </div>

      {(showScrollBtn || isViewingSlice || hasMoreNewer) && (
        <button
          type="button"
          onClick={scrollToBottom}
          aria-label={isViewingSlice ? 'К последним сообщениям' : 'Вниз'}
          title={isViewingSlice ? 'К последним сообщениям' : 'Вниз'}
          className="glass-btn luna-scroll-down-btn absolute right-4 z-20 flex h-10 w-10 items-center justify-center text-[#E5E7EB] backdrop-blur-xl cursor-pointer"
        >
          <ArrowDown className="h-4 w-4" />
        </button>
      )}

      {/* Composer / Channel Bottom Bar */}
      <footer className="glass-panel luna-chat-composer relative z-20 shrink-0 border-t px-3 sm:px-4 pt-2.5">
        {msgSelectMode ? (
          <div className="luna-select-bar mx-auto flex max-w-3xl items-center gap-2.5 py-1 animate-fade-in">
            <button
              type="button"
              disabled={!singleSelectedMsg || !chatPerms.canWrite || bulkDeleting}
              onClick={handleReplySelected}
              className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-white text-[14.5px] font-semibold text-[#111827] shadow-lg shadow-black/25 transition hover:bg-white/90 active:scale-[0.98] disabled:opacity-45 cursor-pointer"
            >
              <span>Ответить</span>
              <Reply className="h-4 w-4" strokeWidth={2.2} />
            </button>

            <button
              type="button"
              disabled={forwardableSelectedIds.length === 0 || bulkDeleting}
              onClick={handleStartBulkForward}
              className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-white text-[14.5px] font-semibold text-[#111827] shadow-lg shadow-black/25 transition hover:bg-white/90 active:scale-[0.98] disabled:opacity-45 cursor-pointer"
            >
              <Forward className="h-4 w-4" strokeWidth={2.2} />
              <span>Переслать</span>
            </button>
          </div>
        ) : isPeerBlocked && (dialog.isUser || isBotDialog) && !dialog.isGroup && !dialog.isChannel && !dialog.isSaved ? (
          <div className="mx-auto flex max-w-3xl items-center justify-center">
            <button
              type="button"
              disabled={unblockingPeer}
              onClick={() => {
                if (!onUnblockPeer || unblockingPeer) return;
                triggerHaptic('light');
                setUnblockingPeer(true);
                Promise.resolve(onUnblockPeer(dialog.id, isBotDialog)).finally(() => {
                  setUnblockingPeer(false);
                });
              }}
              className="dark-glass-btn tap-bounce flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl border border-[#38BDF8]/35 bg-[#38BDF8]/12 px-4 text-[15px] font-bold text-[#7DD3FC] uppercase tracking-wide hover:bg-[#38BDF8]/18 disabled:opacity-60 cursor-pointer"
            >
              {unblockingPeer ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#38BDF8]" />
              ) : (
                <span>{isBotDialog ? 'Перезапустить' : 'Разблокировать'}</span>
              )}
            </button>
          </div>
        ) : isBotDialog &&
          !isPeerBlocked &&
          !loading &&
          historyLoaded &&
          messages.length === 0 &&
          !dismissedBotStartChatIds.has(dialog.id) ? (
          <div className="mx-auto flex max-w-3xl items-center justify-center">
            <button
              type="button"
              disabled={startingBot}
              onClick={() => {
                if (startingBot) return;
                triggerHaptic('light');
                const chatId = dialog.id;
                setStartingBot(true);
                setDismissedBotStartChatIds((prev) => {
                  const next = new Set(prev);
                  next.add(chatId);
                  return next;
                });
                const runner = onStartBot
                  ? onStartBot(chatId, '')
                  : onSendMessage('/start');
                Promise.resolve(runner).finally(() => {
                  setStartingBot(false);
                });
              }}
              className="dark-glass-btn tap-bounce flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl border border-[#38BDF8]/35 bg-[#38BDF8]/12 px-4 text-[15px] font-bold text-[#7DD3FC] uppercase tracking-wide hover:bg-[#38BDF8]/18 disabled:opacity-60 cursor-pointer"
            >
              {startingBot ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#38BDF8]" />
              ) : (
                <span>Начать</span>
              )}
            </button>
          </div>
        ) : !chatPerms.canWrite ? (
          chatPerms.isBroadcastChannel ? (
            chatPerms.isLeftChannel ? (
              <div className="mx-auto flex max-w-3xl items-center justify-center">
                <button
                  type="button"
                  disabled={joiningChannel}
                  onClick={() => {
                    triggerHaptic('light');
                    void onJoinChannel(dialog);
                  }}
                  className="glass-btn-accent tap-bounce flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-[14px] font-semibold tracking-wide text-white uppercase disabled:opacity-60 cursor-pointer"
                >
                  {joiningChannel ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <span>Подписаться</span>
                  )}
                </button>
              </div>
            ) : (
              <div className="mx-auto flex max-w-3xl items-center justify-center">
                <button
                  type="button"
                  disabled={togglingMute}
                  onClick={() => void handleToggleChannelMute()}
                  className="dark-glass-btn tap-bounce flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-[14px] font-semibold text-[#7DD3FC] active:bg-white/[0.12] md:hover:bg-white/[0.08] disabled:opacity-60 cursor-pointer"
                >
                  {togglingMute ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#38BDF8]" />
                  ) : dialog.isMuted ? (
                    <>
                      <Bell className="h-[18px] w-[18px] shrink-0 text-[#38BDF8]" />
                      <span>Включить уведомления</span>
                    </>
                  ) : (
                    <>
                      <BellOff className="h-[18px] w-[18px] shrink-0 text-[#9CA3AF]" />
                      <span>Выключить уведомления</span>
                    </>
                  )}
                </button>
              </div>
            )
          ) : (
            <div className="mx-auto flex min-h-[44px] max-w-3xl items-center justify-center px-2">
              <div className="glass-subcard flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-center text-[13px] font-medium text-[#9CA3AF]">
                <Lock className="h-4 w-4 shrink-0 text-[#6B7280]" />
                <span>{chatPerms.restrictionReason || 'Отправка сообщений запрещена'}</span>
              </div>
            </div>
          )
        ) : (
          <>
            {showStickers && rawClient && (
              <StickerPicker
                client={rawClient}
                chatId={dialog.id}
                isPremium={isPremium}
                isSavedChat={Boolean(dialog.isSaved)}
                onSelectSticker={handleSelectSticker}
                onSendInlineResult={
                  onSendInlineResult
                    ? (targetChatId, queryId, item, bot) => {
                        const replySnapshot = replyTo?.id;
                        setReplyTo(null);
                        onSendInlineResult(targetChatId, queryId, item, bot, replySnapshot);
                      }
                    : undefined
                }
                onSelectCustomEmoji={handleInsertCustomEmoji}
                onSelectStandardEmoji={handleInsertStandardEmoji}
                onBackspace={handleBackspaceDraft}
                onOpenEmojiPack={(stickerset) =>
                  setActiveEmojiPack({documentId: null, stickerset})
                }
                onRequirePremium={() => setShowPremiumEmojiInfo(true)}
                onNotify={onNotify}
                onClose={() => setShowStickers(false)}
              />
            )}

            {draftCustomEmojis.length > 0 && (
              <div className="mx-auto mb-1.5 flex max-w-3xl items-center gap-1.5 overflow-x-auto px-1 tg-no-scrollbar">
                {draftCustomEmojis.map((ce) => (
                  <span
                    key={ce.uid}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.06] py-0.5 pl-1.5 pr-1"
                  >
                    <AnimatedCustomEmoji
                      documentId={ce.documentId}
                      fallback={ce.alt}
                      size={18}
                      animate={false}
                      priority="high"
                    />
                    <button
                      type="button"
                      aria-label="Убрать эмодзи"
                      onClick={() => {
                        setDraftCustomEmojis((prev) =>
                          prev.filter((item) => item.uid !== ce.uid)
                        );
                        setDraft((prev) => {
                          let idx = prev.indexOf(ce.alt, Math.max(0, ce.offset - 2));
                          if (idx === -1) {
                            idx = prev.indexOf(ce.alt);
                          }
                          if (idx !== -1) {
                            return prev.slice(0, idx) + prev.slice(idx + ce.alt.length);
                          }
                          return prev;
                        });
                      }}
                      className="flex h-4 w-4 items-center justify-center rounded-full text-white/60 hover:bg-white/15 hover:text-white cursor-pointer"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {micPermError && !recording && (
              <div className="mx-auto mb-2 flex max-w-3xl flex-col gap-1.5 rounded-2xl border border-[rgba(255,255,255,0.15)] bg-[rgba(15,20,30,0.68)] px-3.5 py-2.5 backdrop-blur-[12px] shadow-[0_8px_24px_rgba(0,0,0,0.4)]">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    <Mic className="mt-0.5 h-4 w-4 shrink-0 text-white/70" />
                    <div className="min-w-0">
                      <p className="text-[12px] leading-snug text-white/90">
                        {micPermError.message}
                      </p>
                      {micPermError.hint && (
                        <p className="mt-0.5 text-[11px] leading-snug text-white/60">
                          {micPermError.hint}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMicPermError(null)}
                    aria-label="Закрыть предупреждение"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white/55 hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pl-6">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setMicPermError(null);
                      void handleStartVoice();
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-[rgba(255,255,255,0.2)] bg-[rgba(255,255,255,0.12)] px-3 py-1 text-[11px] font-medium text-white/95 hover:bg-[rgba(255,255,255,0.18)] active:scale-95 cursor-pointer"
                  >
                    <RotateCw className="h-3 w-3" />
                    <span>Повторить</span>
                  </button>
                  {micPermError.canOpenSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        const openedNative = openAppPermissionSettings();
                        if (!openedNative) {
                          setMicPermError((prev) =>
                            prev
                              ? {...prev, hint: getBrowserPermissionHint('microphone')}
                              : prev
                          );
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-[rgba(255,255,255,0.15)] bg-[rgba(15,20,30,0.72)] px-3 py-1 text-[11px] font-medium text-white/85 hover:bg-[rgba(255,255,255,0.12)] active:scale-95 cursor-pointer"
                    >
                      <Settings className="h-3 w-3" />
                      <span>Открыть настройки</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {(replyTo || editingMsg) && !recording && (
              <div className="glass-subcard mx-auto mb-2 flex max-w-3xl items-center justify-between gap-2.5 rounded-2xl px-3 py-1.5">
                <div className="flex min-w-0 items-center gap-2">
                  {editingMsg ? (
                    <Pencil className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
                  ) : (
                    <Reply className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-medium text-[#7DD3FC]">
                      {editingMsg
                        ? 'Редактирование сообщения'
                        : `Ответ: ${
                            dialog.isSaved
                              ? replyTo?.forwardedFrom ||
                                (replyTo?.senderName && replyTo.senderName !== 'Избранное'
                                  ? replyTo.senderName
                                  : 'Вы')
                              : replyTo?.senderName || (replyTo?.out ? 'Вы' : dialog.title)
                          }`}
                    </div>
                    <div className="truncate text-xs text-[#9CA3AF]">
                      {getReplySnippet((editingMsg ?? replyTo) ?? undefined)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCancelComposerMode}
                  aria-label="Отменить"
                  className="flex min-h-[42px] min-w-[42px] md:min-h-0 md:min-w-0 md:h-6 md:w-6 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] active:bg-white/[0.12] md:hover:bg-white/[0.08] md:hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4 md:h-3.5 md:w-3.5" />
                </button>
              </div>
            )}

            {/* Inline bot results popup (@username query) */}
            {showInlinePopup && inlineParsed && (
              <InlineBotResultsPopup
                bot={inlineBot}
                usernameHint={inlineParsed.username}
                results={inlineResults?.results ?? []}
                switchPm={inlineResults?.switchPm}
                gallery={Boolean(inlineResults?.gallery)}
                loading={inlineLoading}
                loadingMore={inlineLoadingMore}
                hasMore={Boolean(inlineResults?.nextOffset)}
                sendingId={inlineSendingId}
                onSelectResult={(item) => void handleSelectInlineResult(item)}
                onClickSwitchPm={(spm) => void handleClickInlineSwitchPm(spm)}
                onLoadMore={handleLoadMoreInlineResults}
                onClose={() => setInlineDismissedKey(inlineQueryKey)}
              />
            )}

            {/* Bot commands popup / slash autocomplete (Telegram layout) */}
            {showCommandsPopup && !showInlinePopup && (
              <div
                style={
                  theme === 'black-optimized'
                    ? undefined
                    : {backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)'}
                }
                className={`animate-modal-in mx-auto mb-2 max-h-[268px] max-w-3xl overflow-hidden overflow-y-auto rounded-[18px] border border-white/[0.1] shadow-[0_14px_38px_rgba(0,0,0,0.52)] tg-scroll ${
                  theme === 'black-optimized' ? 'bg-[#171A21]' : 'bg-[#141821]/92'
                }`}
              >
                <div className="divide-y divide-white/[0.05]">
                  {filteredBotCommands.map((cmd) => (
                    <button
                      key={cmd.command}
                      type="button"
                      onClick={() => void handleSendBotCommand(cmd.command)}
                      className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-white/[0.08] active:bg-white/[0.12] cursor-pointer"
                    >
                      <div className="relative h-[34px] w-[34px] shrink-0">
                        <Avatar
                          id={dialog.id}
                          title={botMenuData?.botTitle || dialog.title}
                          fill
                        />
                        {botMenuData?.isVerified && (
                          <span
                            aria-hidden="true"
                            className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#2B9AF3] text-white ring-[1.5px] ring-[#171A21]"
                          >
                            <Check className="h-2.5 w-2.5 stroke-[3]" />
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14.5px] font-semibold leading-snug text-[#F3F4F6]">
                          /{cmd.command}
                        </div>
                        {cmd.description && (
                          <div className="truncate text-[13px] leading-snug text-[#9CA3AF]">
                            {cmd.description}
                          </div>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Telegram sticker suggestions popup while typing (stickers only) */}
            {showStickerSuggestPopup && stickerSuggestQuery && (
              <StickerSuggestPopup
                client={rawClient}
                stickers={suggestedStickers}
                optimized={theme === 'black-optimized'}
                onSelectSticker={(doc) => void handleSelectSuggestedSticker(doc)}
                onClose={() => setSuggestDismissedQuery(stickerSuggestQuery)}
              />
            )}

            {recording ? (
              <div className="mx-auto flex max-w-3xl items-center gap-2">
                <button
                  type="button"
                  onClick={handleCancelVoice}
                  title="Отменить запись"
                  aria-label="Отменить запись"
                  className="glass-btn flex h-10 w-10 shrink-0 items-center justify-center border-red-500/35 text-red-400 hover:bg-red-500/15 cursor-pointer"
                >
                  <Trash2 className="h-[18px] w-[18px]" />
                </button>

                <div className="glass-input flex h-10 flex-1 items-center gap-2.5 border-red-500/35 px-3.5 overflow-hidden">
                  <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-red-500" />
                  <span className="font-mono-num shrink-0 text-sm text-[#F3F4F6]">
                    {formatAudioTime(recordSeconds)}
                  </span>
                  {liveLevels.length > 0 ? (
                    <div className="flex h-6 flex-1 items-center justify-end gap-[2px] overflow-hidden">
                      {liveLevels.map((lvl, idx) => (
                        <span
                          key={idx}
                          style={{height: `${Math.max(16, Math.round((lvl / 31) * 100))}%`}}
                          className="w-[3px] shrink-0 rounded-full bg-[#38BDF8]/85 transition-all duration-75"
                        />
                      ))}
                    </div>
                  ) : (
                    <span className="truncate text-xs text-[#9CA3AF]">Запись голосового…</span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleFinishVoice}
                  title="Остановить и прослушать"
                  aria-label="Остановить и прослушать"
                  className="glass-btn tap-bounce flex h-10 w-10 shrink-0 items-center justify-center border-white/25 text-white cursor-pointer"
                >
                  <Square className="h-4 w-4 fill-rose-400 text-rose-400 rounded-[2px]" />
                </button>
              </div>
            ) : voicePreview ? (
              <div className="mx-auto flex max-w-3xl items-center gap-2">
                <button
                  type="button"
                  onClick={handleDiscardVoicePreview}
                  title="Удалить голосовое"
                  aria-label="Удалить голосовое"
                  className="glass-btn flex h-10 w-10 shrink-0 items-center justify-center border-red-500/35 text-red-400 hover:bg-red-500/15 cursor-pointer"
                >
                  <Trash2 className="h-[18px] w-[18px]" />
                </button>

                <div className="glass-input flex h-10 flex-1 items-center gap-2.5 border-[#38BDF8]/35 px-2.5 overflow-hidden">
                  <button
                    type="button"
                    onClick={handleToggleVoicePreviewPlay}
                    title={voicePreviewPlaying ? 'Пауза' : 'Прослушать'}
                    aria-label={voicePreviewPlaying ? 'Пауза' : 'Прослушать'}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#38BDF8]/25 text-[#7DD3FC] transition-colors hover:bg-[#38BDF8]/35 cursor-pointer"
                  >
                    {voicePreviewPlaying ? (
                      <Pause className="h-3.5 w-3.5 fill-current" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current translate-x-[1px]" />
                    )}
                  </button>

                  <div
                    role="slider"
                    aria-label="Позиция предпросмотра"
                    aria-valuemin={0}
                    aria-valuemax={Math.round(voicePreview.duration)}
                    aria-valuenow={Math.round(voicePreviewTime)}
                    tabIndex={0}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      if (rect.width > 0) {
                        handleSeekVoicePreview((e.clientX - rect.left) / rect.width);
                      }
                    }}
                    className="flex h-6 flex-1 items-center gap-[2px] overflow-hidden cursor-pointer"
                  >
                    {(() => {
                      const bars = 28;
                      const src = voicePreview.waveform;
                      const progressFrac =
                        voicePreview.duration > 0
                          ? Math.min(1, voicePreviewTime / voicePreview.duration)
                          : 0;
                      return Array.from({length: bars}, (_, i) => {
                        const raw =
                          src.length > 0
                            ? src[Math.floor((i / bars) * src.length)] ?? 6
                            : 8 + Math.round(Math.sin(i * 0.7) * 5 + 5);
                        const hPct = Math.max(18, Math.min(100, Math.round((raw / 31) * 100)));
                        const played = i / bars <= progressFrac;
                        return (
                          <span
                            key={i}
                            style={{height: `${hPct}%`}}
                            className={`flex-1 max-w-[4px] min-w-[2px] rounded-full transition-colors duration-100 ${
                              played ? 'bg-[#38BDF8]' : 'bg-white/25'
                            }`}
                          />
                        );
                      });
                    })()}
                  </div>

                  <span className="font-mono-num shrink-0 pr-1 text-xs text-[#E5E7EB]">
                    {formatAudioTime(
                      voicePreviewPlaying || voicePreviewTime > 0
                        ? voicePreviewTime
                        : voicePreview.duration
                    )}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={sending}
                  onClick={() => void handleConfirmSendVoicePreview()}
                  title="Отправить голосовое"
                  aria-label="Отправить голосовое"
                  className="glass-btn-accent tap-bounce flex h-10 w-10 shrink-0 items-center justify-center text-white disabled:opacity-50 cursor-pointer"
                >
                  <Send className="h-[17px] w-[17px]" />
                </button>
              </div>
            ) : (
              <>
                <FormattingToolbar
                  open={showFormatting && !editingMsg && draft.trim().length > 0}
                  draft={draft}
                  entities={draftFormatEntities}
                  onApplyStyle={handleApplyFormatStyle}
                  onRemoveEntity={(index) => {
                    setDraftFormatEntities((prev) => {
                      const next = prev.filter((_, idx) => idx !== index);
                      draftFormatEntitiesRef.current = next;
                      return next;
                    });
                  }}
                  onClearAll={() => {
                    setDraftFormatEntities([]);
                    draftFormatEntitiesRef.current = [];
                  }}
                  onClose={() => setShowFormatting(false)}
                  onNotify={onNotify}
                />
                {showEffectsBar && !editingMsg && (
                  <div className="mx-auto mb-2 w-full max-w-3xl">
                    <MessageEffectBar
                      effects={effectsList}
                      selectedId={selectedEffectId}
                      onSelect={(id) => {
                        setSelectedEffectId(id);
                        setShowEffectsBar(false);
                      }}
                    />
                  </div>
                )}
                <div className="mx-auto flex w-full max-w-3xl items-end gap-1.5 sm:gap-2">
                {dialog.isBot && botMenuData?.menuButton.type === 'webview' ? (
                  <button
                    type="button"
                    onClick={handleOpenBotMenuWebApp}
                    title={botMenuData.menuButton.text}
                    aria-label={botMenuData.menuButton.text}
                    className="glass-btn-accent tap-bounce flex h-9 w-9 sm:h-10 sm:w-auto sm:max-w-[132px] shrink-0 items-center justify-center gap-1.5 rounded-full sm:px-3 text-[12.5px] font-semibold text-white shadow-[0_6px_18px_rgba(59,130,246,0.38)] cursor-pointer"
                  >
                    <AppWindow className="h-[18px] w-[18px] shrink-0" />
                    <span className="hidden sm:inline truncate">{botMenuData.menuButton.text}</span>
                  </button>
                ) : dialog.isBot && botMenuData && botMenuData.commands.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setShowStickers(false);
                      setShowBotCommands((v) => !v);
                    }}
                    title="Меню команд бота"
                    aria-label="Меню команд бота"
                    className={`tap-bounce flex h-9 w-9 sm:h-10 sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-full sm:px-3 text-[12.5px] font-semibold transition-all duration-200 cursor-pointer ${
                      showBotCommands
                        ? 'bg-[#38BDF8] text-[#050507] shadow-[0_6px_18px_rgba(56,189,248,0.4)]'
                        : 'glass-btn-accent text-white shadow-[0_6px_18px_rgba(59,130,246,0.35)]'
                    }`}
                  >
                    {showBotCommands ? (
                      <X className="h-[18px] w-[18px] shrink-0" />
                    ) : (
                      <Menu className="h-[18px] w-[18px] shrink-0" />
                    )}
                    <span className="hidden sm:inline">Меню</span>
                  </button>
                ) : null}

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  onChange={handleFilePick}
                  className="hidden"
                />

                <div className="glass-input flex min-w-0 flex-1 items-end gap-1 rounded-[22px] px-1.5 py-1 sm:px-2 sm:py-1">
                  <button
                    type="button"
                    onClick={() => {
                      hapticImpactLight();
                      setShowStickers(false);
                      setShowBotCommands(false);
                      setShowReplyKeyboard(false);
                      setShowAttachAlert(true);
                    }}
                    title="Прикрепить"
                    aria-label="Открыть меню вложений"
                    className={`tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-full cursor-pointer transition-colors ${
                      showAttachAlert
                        ? 'bg-white/[0.16] text-white'
                        : 'text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    <Paperclip className="h-[18px] w-[18px] -rotate-45" />
                  </button>

                  <textarea
                    ref={textareaRef}
                    rows={1}
                    value={draft}
                    onChange={handleInputChange}
                    onKeyDown={handleKeyDown}
                    onSelect={(e) => {
                      const el = e.currentTarget;
                      savedSelectionRef.current = {
                        start: el.selectionStart ?? 0,
                        end: el.selectionEnd ?? 0,
                      };
                    }}
                    onBlur={(e) => {
                      const el = e.currentTarget;
                      savedSelectionRef.current = {
                        start: el.selectionStart ?? 0,
                        end: el.selectionEnd ?? 0,
                      };
                    }}
                    placeholder={
                      ghost.hideTyping ? 'Сообщение (скрыт)…' : 'Сообщение…'
                    }
                    className="block max-h-28 min-h-[32px] min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[14.5px] leading-[1.32] text-[#F3F4F6] placeholder-[#9CA3AF]/75 placeholder:whitespace-nowrap placeholder:overflow-hidden placeholder:text-ellipsis outline-none tg-scroll"
                  />

                  {activeReplyKeyboard && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        triggerHaptic('selection');
                        setShowStickers(false);
                        setShowBotCommands(false);
                        setShowReplyKeyboard((prev) => {
                          const next = !prev;
                          if (next) {
                            textareaRef.current?.blur();
                            requestAnimationFrame(() => {
                              const el = scrollRef.current;
                              if (el) {
                                el.scrollTop = el.scrollHeight;
                                isNearBottomRef.current = true;
                              }
                            });
                          }
                          return next;
                        });
                      }}
                      title="Клавиатура бота"
                      aria-label={showReplyKeyboard ? 'Скрыть клавиатуру бота' : 'Открыть клавиатуру бота'}
                      aria-expanded={showReplyKeyboard}
                      className={`tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-full cursor-pointer transition-colors ${
                        showReplyKeyboard
                          ? 'bg-[rgba(56,189,248,0.22)] text-[#7DD3FC]'
                          : 'text-[#CBD5E1] hover:bg-white/[0.08] hover:text-[#F3F4F6]'
                      }`}
                    >
                      <Keyboard className="h-[18px] w-[18px]" />
                    </button>
                  )}

                  {!editingMsg && draft.trim().length > 0 && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        triggerHaptic('selection');
                        setShowFormatting((prev) => !prev);
                      }}
                      title="Форматирование текста и спойлеры"
                      aria-label="Форматирование текста"
                      aria-pressed={showFormatting}
                      className={`tap-bounce relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full cursor-pointer transition-colors ${
                        showFormatting || draftFormatEntities.length > 0
                          ? 'bg-[rgba(56,189,248,0.22)] text-[#7DD3FC]'
                          : 'text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white'
                      }`}
                    >
                      <Type className="h-[17px] w-[17px]" />
                      {draftFormatEntities.length > 0 && (
                        <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-[#38BDF8]" />
                      )}
                    </button>
                  )}

                  {!editingMsg && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setSilentSend((v) => !v);
                          onNotify(!silentSend ? 'Тихая отправка включена' : 'Звук уведомлений включён');
                        }}
                        title={silentSend ? 'Тихая отправка вкл.' : 'Отправлять без звука'}
                        aria-label="Переключить тихую отправку"
                        className={`tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-full cursor-pointer transition-colors ${
                          silentSend
                            ? 'bg-[rgba(56,189,248,0.22)] text-[#7DD3FC]'
                            : 'text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white'
                        }`}
                      >
                        {silentSend ? (
                          <BellOff className="h-[16px] w-[16px]" />
                        ) : (
                          <Bell className="h-[16px] w-[16px]" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleEffectsBar()}
                        title={
                          selectedEffectId
                            ? `Выбран эффект: ${resolveMessageEffectEmoticon(selectedEffectId) ?? '✨'}`
                            : 'Эффект сообщения'
                        }
                        aria-label="Выбрать эффект сообщения"
                        className={`tap-bounce relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full cursor-pointer transition-all ${
                          showEffectsBar || selectedEffectId
                            ? 'bg-[rgba(167,139,250,0.26)] text-[#DDD6FE] ring-1 ring-[#A78BFA]/70 shadow-[0_0_10px_rgba(167,139,250,0.3)]'
                            : 'text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white'
                        }`}
                      >
                        {selectedEffectId ? (
                          <span className="text-[16px] leading-none">
                            {resolveMessageEffectEmoticon(selectedEffectId) ?? '✨'}
                          </span>
                        ) : (
                          <Sparkles className="h-[16px] w-[16px]" />
                        )}
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setShowReplyKeyboard(false);
                      setShowBotCommands(false);
                      setShowStickers((v) => !v);
                    }}
                    title="Эмодзи и стикеры"
                    aria-label="Открыть эмодзи и стикеры"
                    className={`tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-full cursor-pointer transition-colors ${
                      showStickers
                        ? 'bg-white/[0.16] text-white'
                        : 'text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className={`h-[20px] w-[20px] transition-transform duration-200 ${
                        showStickers ? 'scale-105' : ''
                      }`}
                      aria-hidden="true"
                    >
                      <defs>
                        <linearGradient id="lunaSmileGlass" x1="0%" y1="0%" x2="100%" y2="100%">
                          <stop offset="0%" stopColor="rgba(255,255,255,0.96)" />
                          <stop offset="55%" stopColor="rgba(241,245,249,0.88)" />
                          <stop offset="100%" stopColor="rgba(203,213,225,0.78)" />
                        </linearGradient>
                      </defs>
                      <circle
                        cx="12"
                        cy="12"
                        r="9.25"
                        fill="url(#lunaSmileGlass)"
                        stroke="rgba(255,255,255,0.88)"
                        strokeWidth="0.9"
                      />
                      <circle cx="8.9" cy="10.2" r="1.25" fill="rgba(15,23,42,0.82)" />
                      <circle cx="15.1" cy="10.2" r="1.25" fill="rgba(15,23,42,0.82)" />
                      <path
                        d="M8.1 13.7C9.1 15.6 10.5 16.5 12 16.5C13.5 16.5 14.9 15.6 15.9 13.7"
                        fill="none"
                        stroke="rgba(15,23,42,0.82)"
                        strokeWidth="1.65"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                </div>

                {(() => {
                  const hasDraftOrEdit = Boolean(draft.trim() || editingMsg);
                  const morphMode: 'loading' | 'edit' | 'send' | 'video' | 'voice' = sending
                    ? 'loading'
                    : editingMsg
                      ? 'edit'
                      : hasDraftOrEdit
                        ? 'send'
                        : activeRecordMode === 'video'
                          ? 'video'
                          : 'voice';
                  return (
                    <div ref={sendMenuRef} className="relative shrink-0">
                      {sendMenuOpen && hasDraftOrEdit && !editingMsg && (
                        <div
                          role="menu"
                          className="glass-popover animate-modal-in absolute bottom-12 right-0 z-[60] w-56 rounded-2xl border border-white/[0.14] bg-[#0b1322]/95 p-1.5 shadow-[0_18px_48px_rgba(0,0,0,0.65)]"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              void handleSubmit({silent: true});
                            }}
                            className="tap-bounce flex h-10 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[13px] font-medium text-[#F3F4F6] active:bg-white/[0.12] md:hover:bg-white/[0.08] cursor-pointer"
                          >
                            <BellOff className="h-4 w-4 shrink-0 text-[#7DD3FC]" strokeWidth={1.85} />
                            <span>Отправить без звука</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setSendMenuOpen(false);
                              setScheduleModalOpen(true);
                            }}
                            className="tap-bounce flex h-10 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[13px] font-medium text-[#F3F4F6] active:bg-white/[0.12] md:hover:bg-white/[0.08] cursor-pointer"
                          >
                            <CalendarClock className="h-4 w-4 shrink-0 text-[#7DD3FC]" strokeWidth={1.85} />
                            <span>{dialog.isSaved ? 'Задать напоминание' : 'Запланировать'}</span>
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        onPointerDown={(e) => {
                          if (hasDraftOrEdit) {
                            if (!editingMsg) sendBtnLongPress.handlers.onPointerDown(e);
                          } else {
                            handleRecordBtnPointerDown(e);
                          }
                        }}
                        onPointerMove={(e) => {
                          if (hasDraftOrEdit) {
                            if (!editingMsg) sendBtnLongPress.handlers.onPointerMove(e);
                          } else {
                            handleRecordBtnPointerMove(e);
                          }
                        }}
                        onPointerUp={(e) => {
                          if (hasDraftOrEdit) {
                            if (!editingMsg) sendBtnLongPress.handlers.onPointerUp(e);
                          } else {
                            handleRecordBtnPointerUp();
                          }
                        }}
                        onPointerCancel={() => {
                          if (hasDraftOrEdit) {
                            if (!editingMsg) sendBtnLongPress.handlers.onPointerCancel();
                          } else {
                            handleRecordBtnPointerCancel();
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          if (hasDraftOrEdit && !editingMsg && draft.trim()) {
                            setSendMenuOpen(true);
                          }
                        }}
                        onClick={() => {
                          if (hasDraftOrEdit) {
                            if (!editingMsg && sendBtnLongPress.consumeLongPress()) return;
                            void handleSubmit();
                          } else {
                            handleRecordBtnClick();
                          }
                        }}
                        disabled={sending || (hasDraftOrEdit && !draft.trim())}
                        data-morph-mode={morphMode}
                        title={
                          editingMsg
                            ? 'Сохранить изменения'
                            : hasDraftOrEdit
                              ? 'Отправить (удерживайте для тихой или отложенной отправки)'
                              : activeRecordMode === 'video'
                                ? 'Нажмите для голосового, удерживайте для кружочка'
                                : onSendRoundVideo
                                  ? 'Нажмите для кружочка, удерживайте для голосового'
                                  : 'Удерживайте для записи голосового'
                        }
                        aria-label={
                          editingMsg
                            ? 'Сохранить изменения'
                            : hasDraftOrEdit
                              ? 'Отправить сообщение'
                              : activeRecordMode === 'video'
                                ? 'Записать кружочек (удерживайте) или переключить на микрофон'
                                : onSendRoundVideo
                                  ? 'Записать голосовое (удерживайте) или переключить на кружочек'
                                  : 'Записать голосовое сообщение'
                        }
                        className={`luna-composer-morph-btn tap-bounce relative flex aspect-square h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border backdrop-blur-[18px] disabled:opacity-40 cursor-pointer touch-none select-none ${
                          hasDraftOrEdit
                            ? 'glass-btn-accent border-[rgba(56,189,248,0.34)] text-white'
                            : activeRecordMode === 'video'
                              ? 'border-white/[0.18] bg-[rgba(15,20,30,0.66)] text-[#F1F5F9] shadow-[inset_0_1px_1px_rgba(255,255,255,0.18)] hover:bg-[rgba(255,255,255,0.12)]'
                              : 'border-[rgba(56,189,248,0.28)] bg-[rgba(14,116,144,0.28)] text-[#7DD3FC] shadow-[inset_0_1px_1px_rgba(186,230,253,0.2)] hover:bg-[rgba(14,116,144,0.38)]'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`luna-morph-layer ${morphMode === 'loading' ? 'is-active' : ''}`}
                        >
                          <Loader2 className="h-[18px] w-[18px] animate-spin" strokeWidth={1.9} />
                        </span>
                        <span
                          aria-hidden="true"
                          className={`luna-morph-layer luna-morph-check ${morphMode === 'edit' ? 'is-active' : ''}`}
                        >
                          <Check className="h-[18px] w-[18px]" strokeWidth={2.05} />
                        </span>
                        <span
                          aria-hidden="true"
                          className={`luna-morph-layer luna-morph-send ${morphMode === 'send' ? 'is-active' : ''}`}
                        >
                          <Send className="h-[17px] w-[17px] -translate-x-[0.5px] translate-y-[0.5px]" strokeWidth={1.9} />
                        </span>
                        <span
                          aria-hidden="true"
                          className={`luna-morph-layer luna-morph-video ${morphMode === 'video' ? 'is-active' : ''}`}
                        >
                          <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full border-[1.75px] border-current">
                            <Video className="h-[11px] w-[11px]" strokeWidth={2.1} />
                          </span>
                        </span>
                        <span
                          aria-hidden="true"
                          className={`luna-morph-layer luna-morph-mic ${morphMode === 'voice' ? 'is-active' : ''}`}
                        >
                          <Mic className="h-[18px] w-[18px]" strokeWidth={1.9} />
                        </span>
                      </button>
                    </div>
                  );
                })()}
              </div>
              </>
            )}

            {showReplyKeyboard && activeReplyKeyboard && !recording && (
              <div
                role="group"
                aria-label="Клавиатура бота"
                className="animate-message-in relative z-10 mx-auto mt-2 flex max-h-[40vh] max-w-3xl flex-col gap-[5px] overflow-y-auto border-t border-white/[0.08] pt-2 pb-1 tg-scroll"
              >
                {activeReplyKeyboard.rows.map((row, rIdx) => (
                  <div key={`rkb-${rIdx}`} className="flex w-full shrink-0 items-center gap-[5px]">
                    {row.map((btn, bIdx) => (
                      <button
                        key={`rkb-${rIdx}-${bIdx}`}
                        type="button"
                        disabled={sending}
                        onClick={async () => {
                          triggerHaptic('light');
                          if (btn.type === 'webApp') {
                            const launched = openMiniAppGlobally({
                              botId: dialog.id,
                              peerId: dialog.id,
                              botTitle: botMenuData?.botTitle || dialog.title,
                              botUsername: botMenuData?.botUsername,
                              isVerified: botMenuData?.isVerified,
                              url: btn.url,
                              buttonText: btn.text,
                              mode: btn.simpleWebView ? 'simple' : 'webview',
                            });
                            if (!launched) {
                              onNotify('Не удалось открыть Mini App');
                            }
                            if (activeReplyKeyboard.singleUse) {
                              setShowReplyKeyboard(false);
                            }
                            return;
                          }
                          if (!btn.text.trim()) {
                            onNotify('Этот тип кнопки пока не поддерживается');
                            return;
                          }
                          isNearBottomRef.current = true;
                          const ok = await onSendMessage(btn.text);
                          if (ok && activeReplyKeyboard.singleUse) {
                            setShowReplyKeyboard(false);
                          }
                        }}
                        title={btn.text}
                        className={getButtonStyleClass(btn.style)}
                      >
                        <span className="truncate">{btn.text}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </footer>

      <LinkActionModal
        link={activeLinkAction}
        onClose={() => setActiveLinkAction(null)}
        onForward={(url) => {
          setActiveLinkAction(null);
          setForwardingLinkUrl(url);
        }}
        onNotify={onNotify}
      />

      <ForwardTargetModal
        open={
          Boolean(forwardingLinkUrl) ||
          Boolean(forwardingMsg) ||
          Boolean(bulkForwardIds && bulkForwardIds.length > 0)
        }
        title={
          forwardingLinkUrl
            ? 'Переслать ссылку'
            : bulkForwardIds && bulkForwardIds.length > 1
              ? `Переслать сообщения (${bulkForwardIds.length})`
              : 'Переслать сообщение'
        }
        subtitle={
          forwardingLinkUrl
            ? forwardingLinkUrl
            : bulkForwardIds && bulkForwardIds.length > 1
              ? `Выбрано сообщений: ${bulkForwardIds.length}`
              : forwardingMsg
                ? getReplySnippet(forwardingMsg)
                : bulkForwardIds && bulkForwardIds.length === 1 && messageById.get(bulkForwardIds[0])
                  ? getReplySnippet(messageById.get(bulkForwardIds[0])!)
                  : undefined
        }
        headerIcon="forward"
        targets={forwardTargets}
        zIndexClass="z-50"
        onClose={() => {
          setForwardingLinkUrl(null);
          setForwardingMsg(null);
          setBulkForwardIds(null);
        }}
        onSubmit={handleConfirmForward}
      />

      {deleteChatOpen && (() => {
        const meta = getChatRemovalMeta(dialog);
        return (
          <div
            className="luna-ios-scrim fixed inset-0 z-[85] flex items-center justify-center p-4 animate-backdrop-in"
            onClick={() => {
              if (!deletingChat) setDeleteChatOpen(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-chat-title"
              data-no-flow=""
              className="luna-ios-modal animate-modal-in"
              onClick={(e) => e.stopPropagation()}
            >
              <h3
                id="delete-chat-title"
                className="luna-ios-modal-title"
              >
                {meta.confirmTitle}
              </h3>
              <p className="luna-ios-modal-body">
                {meta.confirmText}
              </p>

              {meta.allowRevokeCheckbox && (
                <label className="luna-ios-modal-option">
                  <input
                    type="checkbox"
                    checked={deleteForBoth}
                    disabled={deletingChat}
                    onChange={(e) => {
                      triggerHaptic('light');
                      setDeleteForBoth(e.target.checked);
                    }}
                    className="h-4 w-4 shrink-0 accent-[#0a84ff] rounded"
                  />
                  <span>Также удалить для собеседника</span>
                </label>
              )}

              <div className="luna-ios-modal-actions">
                <button
                  type="button"
                  disabled={deletingChat}
                  onClick={() => setDeleteChatOpen(false)}
                  className="luna-ios-modal-btn"
                >
                  Отмена
                </button>

                <button
                  type="button"
                  disabled={deletingChat}
                  onClick={async () => {
                    setDeletingChat(true);
                    try {
                      const forBoth = meta.kind === 'bot' ? true : meta.allowRevokeCheckbox ? deleteForBoth : false;
                      const ok = await onDeleteChat(dialog.id, forBoth);
                      if (ok) setDeleteChatOpen(false);
                    } finally {
                      setDeletingChat(false);
                    }
                  }}
                  className="luna-ios-modal-btn luna-ios-modal-btn-danger"
                >
                  {deletingChat ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <span>
                      {meta.kind === 'channel'
                        ? 'Покинуть'
                        : meta.kind === 'group'
                          ? 'Выйти'
                          : 'Удалить'}
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {bulkDeleteOpen && (
        <div
          className="luna-ios-scrim fixed inset-0 z-[88] flex items-center justify-center p-4 animate-backdrop-in"
          onClick={() => {
            if (!bulkDeleting) setBulkDeleteOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-delete-title"
            data-no-flow=""
            className="luna-ios-modal animate-modal-in"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="bulk-delete-title"
              className="luna-ios-modal-title"
            >
              Удалить сообщения ({selectedMsgIds.size})?
            </h3>
            <p className="luna-ios-modal-body">
              Выбранные сообщения будут удалены одним действием. Копии останутся в Anti-Delete.
            </p>

            <div className="luna-ios-modal-actions-stack">
              {!dialog.isSaved && !chatPerms.isBroadcastChannel && (
                <button
                  type="button"
                  disabled={bulkDeleting || selectedMsgIds.size === 0}
                  onClick={async () => {
                    const ids = Array.from(selectedMsgIds);
                    if (ids.length === 0) return;
                    setBulkDeleting(true);
                    try {
                      if (onDeleteMessages) {
                        await onDeleteMessages(ids, false);
                      }
                      handleCancelSelectMode();
                    } finally {
                      setBulkDeleting(false);
                    }
                  }}
                  className="luna-ios-modal-btn luna-ios-modal-btn-danger"
                >
                  Удалить только у себя
                </button>
              )}

              <button
                type="button"
                disabled={bulkDeleting || selectedMsgIds.size === 0}
                onClick={async () => {
                  const ids = Array.from(selectedMsgIds);
                  if (ids.length === 0) return;
                  setBulkDeleting(true);
                  try {
                    if (onDeleteMessages) {
                      await onDeleteMessages(ids, true);
                    } else {
                      for (const id of ids) {
                        await onDeleteMessage(id);
                      }
                    }
                    handleCancelSelectMode();
                  } finally {
                    setBulkDeleting(false);
                  }
                }}
                className="luna-ios-modal-btn luna-ios-modal-btn-danger"
              >
                {bulkDeleting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <span>Удалить для всех</span>
                )}
              </button>

              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => setBulkDeleteOpen(false)}
                className="luna-ios-modal-btn"
              >
                Отмена
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingMedia.length > 0 && (() => {
        const activeItem = pendingMedia[activeMediaIdx] ?? pendingMedia[0];
        const hasMultiple = pendingMedia.length > 1;
        const headerTitle = hasMultiple
          ? `Отправить медиа (${pendingMedia.length})`
          : activeItem.kind === 'video'
            ? 'Отправить видео'
            : 'Отправить фото';

        return (
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md animate-backdrop-in"
            onClick={() => {
              if (!sendingMedia) closePendingMedia(true);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={headerTitle}
              className="glass-card flex w-full max-w-md flex-col overflow-hidden rounded-3xl animate-modal-in"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="flex shrink-0 items-center gap-3 border-b border-white/[0.1] px-4 py-3">
                <button
                  type="button"
                  disabled={sendingMedia}
                  onClick={() => closePendingMedia(true)}
                  aria-label="Закрыть предпросмотр"
                  className="dark-glass-btn tap-bounce flex min-h-[42px] min-w-[42px] md:min-h-0 md:min-w-0 md:h-9 md:w-9 shrink-0 items-center justify-center rounded-full disabled:opacity-50 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-[15px] font-semibold text-[#F3F4F6]">
                    {headerTitle}
                  </h3>
                  <p className="truncate text-[11px] text-[#9CA3AF]">
                    {activeItem.file.name ||
                      (activeItem.kind === 'video' ? 'Видео' : 'Изображение')}{' '}
                    · {formatPreviewFileSize(activeItem.file.size)}
                  </p>
                </div>
                {activeItem.kind === 'photo' && (
                  <button
                    type="button"
                    disabled={sendingMedia}
                    onClick={() => setEditingMediaIdx(activeMediaIdx)}
                    title="Редактировать фото"
                    aria-label="Редактировать фото"
                    className="dark-glass-btn tap-bounce flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-[#7DD3FC] disabled:opacity-50 cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Изменить</span>
                  </button>
                )}
              </div>

              {/* Preview Stage */}
              <div className="relative flex min-h-[180px] items-center justify-center bg-black/40 p-3">
                {activeItem.kind === 'video' ? (
                  <video
                    key={activeItem.id}
                    src={activeItem.previewUrl}
                    controls
                    playsInline
                    muted
                    className="max-h-72 w-full rounded-xl bg-black"
                  />
                ) : (
                  <img
                    key={activeItem.id}
                    src={activeItem.previewUrl}
                    alt={activeItem.file.name || 'Предпросмотр фото'}
                    className="h-auto w-auto max-h-[60vh] max-w-full rounded-[14px] object-contain"
                  />
                )}
              </div>

              {/* Thumbnail strip for multiple files */}
              {hasMultiple && (
                <div className="flex gap-2 overflow-x-auto border-t border-white/[0.08] bg-black/20 px-3 py-2 tg-scroll">
                  {pendingMedia.map((item, idx) => {
                    const isSelected = idx === activeMediaIdx;
                    return (
                      <div
                        key={item.id}
                        className={`relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border transition-all ${
                          isSelected
                            ? 'border-[#38BDF8] ring-1 ring-[#38BDF8]/60'
                            : 'border-white/15 opacity-75 hover:opacity-100'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveMediaIdx(idx)}
                          className="block h-full w-full cursor-pointer"
                          aria-label={`Выбрать файл ${idx + 1}`}
                        >
                          {item.kind === 'video' ? (
                            <video
                              src={item.previewUrl}
                              muted
                              playsInline
                              preload="metadata"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <img
                              src={item.previewUrl}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          )}
                          {item.kind === 'video' && (
                            <span className="absolute bottom-0.5 left-0.5 flex h-4 w-4 items-center justify-center rounded bg-black/65 text-white">
                              <Film className="h-2.5 w-2.5" />
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => removePendingMediaAt(idx)}
                          aria-label="Убрать из отправки"
                          className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/75 text-white hover:bg-red-500/85 cursor-pointer"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Caption & Send Row */}
              <div className="relative border-t border-white/[0.1] p-3">
                {pendingMedia.some((m) => m.kind === 'photo') && (
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setMediaSpoiler((v) => !v)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        mediaSpoiler
                          ? 'bg-[#38BDF8]/25 text-[#7DD3FC] ring-1 ring-[#38BDF8]/40'
                          : 'bg-white/[0.06] text-[#9CA3AF] hover:bg-white/[0.1]'
                      }`}
                    >
                      Спойлер {mediaSpoiler ? '✓' : ''}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMediaTtlSeconds((v) => (v === 1 ? undefined : 1))}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        mediaTtlSeconds === 1
                          ? 'bg-[#A78BFA]/25 text-[#C4B5FD] ring-1 ring-[#A78BFA]/40'
                          : 'bg-white/[0.06] text-[#9CA3AF] hover:bg-white/[0.1]'
                      }`}
                    >
                      1 просмотр {mediaTtlSeconds === 1 ? '✓' : ''}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMediaTtlSeconds((v) => (v === 10 ? undefined : 10))}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        mediaTtlSeconds === 10
                          ? 'bg-[#A78BFA]/25 text-[#C4B5FD] ring-1 ring-[#A78BFA]/40'
                          : 'bg-white/[0.06] text-[#9CA3AF] hover:bg-white/[0.1]'
                      }`}
                    >
                      Таймер 10с {mediaTtlSeconds === 10 ? '✓' : ''}
                    </button>
                  </div>
                )}
                {showMediaCaptionEmoji && (
                  <div className="absolute inset-x-3 bottom-full z-30 mb-2">
                    <StandardEmojiPicker
                      compact
                      onSelectEmoji={handleInsertMediaCaptionEmoji}
                      onClose={() => setShowMediaCaptionEmoji(false)}
                    />
                  </div>
                )}
                <div className="flex items-end gap-2.5">
                  <div className="glass-input flex min-w-0 flex-1 items-end gap-1.5 px-3 py-2">
                    <button
                      type="button"
                      disabled={sendingMedia}
                      onClick={() => setShowMediaCaptionEmoji((v) => !v)}
                      title="Эмодзи"
                      aria-label="Добавить эмодзи в подпись"
                      className={`tap-bounce flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                        showMediaCaptionEmoji
                          ? 'bg-sky-400/20 text-sky-300'
                          : 'text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      <Smile className="h-[18px] w-[18px]" />
                    </button>
                    <textarea
                      ref={mediaCaptionRef}
                      rows={1}
                      disabled={sendingMedia}
                      value={mediaCaption}
                      onChange={(e) => setMediaCaption(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleConfirmSendMedia();
                        }
                      }}
                      placeholder="Добавить подпись..."
                      className="block max-h-24 w-full resize-none bg-transparent text-[14px] leading-snug text-[#F3F4F6] placeholder-[#9CA3AF]/70 outline-none tg-scroll disabled:opacity-60"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={sendingMedia}
                    onClick={() => void handleConfirmSendMedia()}
                    aria-label={headerTitle}
                    className="glass-btn-accent tap-bounce flex h-11 min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-2xl px-3.5 text-white disabled:opacity-60 cursor-pointer"
                  >
                    <Send className="h-[18px] w-[18px]" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {editingMediaIdx !== null && pendingMedia[editingMediaIdx]?.kind === 'photo' && (
        <PhotoEditorModal
          file={pendingMedia[editingMediaIdx].file}
          client={rawClient}
          onCancel={() => setEditingMediaIdx(null)}
          onSave={(editedFile) => {
            const targetIdx = editingMediaIdx;
            const newPreviewUrl = URL.createObjectURL(editedFile);
            setPendingMedia((prev) =>
              prev.map((item, idx) => {
                if (idx !== targetIdx) return item;
                if (item.previewUrl.startsWith('blob:')) {
                  URL.revokeObjectURL(item.previewUrl);
                }
                return {
                  ...item,
                  id: `${Date.now()}-${idx}-edited`,
                  file: editedFile,
                  previewUrl: newPreviewUrl,
                };
              })
            );
            setEditingMediaIdx(null);
          }}
        />
      )}

      <StickerPackModal
        isOpen={Boolean(activeStickerSet)}
        client={rawClient}
        stickerset={activeStickerSet}
        canWrite={chatPerms.canWrite}
        onClose={() => setActiveStickerSet(null)}
        onSendSticker={handleSelectSticker}
        onNotify={onNotify}
      />

      <EmojiPackModal
        isOpen={Boolean(activeEmojiPack)}
        client={rawClient}
        documentId={activeEmojiPack?.documentId}
        stickerset={activeEmojiPack?.stickerset}
        canWrite={chatPerms.canWrite}
        isPremium={isPremium}
        isSavedChat={Boolean(dialog?.isSaved)}
        onClose={() => setActiveEmojiPack(null)}
        onSelectEmoji={handleInsertCustomEmoji}
        onRequirePremium={() => setShowPremiumEmojiInfo(true)}
        onNotify={onNotify}
      />

      <PremiumEmojiInfoModal
        isOpen={showPremiumEmojiInfo}
        onClose={() => setShowPremiumEmojiInfo(false)}
      />

      <RoundVideoRecorder
        open={recordingRound}
        holdReleaseNonce={roundHoldReleaseNonce}
        onClose={() => setRecordingRound(false)}
        onNotify={onNotify}
        onSend={(file, duration, thumbFile) => {
          const replyId = replyTo?.id;
          setReplyTo(null);
          void onSendRoundVideo?.(file, duration, thumbFile, replyId);
        }}
      />

      <ChatAttachAlert
        open={showAttachAlert}
        onClose={() => setShowAttachAlert(false)}
        onSendItems={(items, attachCaption) => {
          void handleSendAttachItems(items, attachCaption);
        }}
        onSendLocation={async (lat, lng, accuracyRadius) => {
          const replySnapshot = replyTo?.id;
          setReplyTo(null);
          try {
            await telegramService.sendLocation(
              dialog.id,
              lat,
              lng,
              accuracyRadius,
              replySnapshot
            );
            onNotify('Геопозиция отправлена');
          } catch (err) {
            onNotify(err instanceof Error ? err.message : 'Не удалось отправить геопозицию');
          }
        }}
        onSendLiveLocation={async (lat, lng, periodSec) => {
          const client = telegramService.getRawClient();
          if (!client || !dialog?.id) return;
          const replySnapshot = replyTo?.id;
          setReplyTo(null);
          await sendLiveLocationMessage(
            client,
            dialog.id,
            {lat, lng, periodSec},
            {replyToMsgId: replySnapshot, silent: silentSend, topMsgId: activeTopicId ?? undefined}
          );
          onNotify('Трансляция геопозиции запущена');
        }}
        isChannel={Boolean(dialog.isChannel)}
        pollUnsupportedReason={
          !dialog.isGroup && !dialog.isChannel
            ? 'В Telegram создавать опросы и викторины можно только в группах и каналах. В личных чатах, ботах и «Избранном» можно просматривать пересланные опросы.'
            : undefined
        }
        onSendPoll={
          chatPerms.canWrite
            ? async (payload) => {
                const replySnapshot = replyTo?.id;
                setReplyTo(null);
                await telegramService.sendPoll(dialog.id, {
                  ...payload,
                  replyToMsgId: replySnapshot,
                });
                onNotify(payload.quiz ? 'Викторина создана' : 'Опрос создан');
              }
            : undefined
        }
        onNotify={onNotify}
      />

      <ChatAppearanceModal
        open={showAppearanceModal}
        chatId={dialog.id}
        chatTitle={dialog.title}
        userId={currentUser?.id}
        onClose={() => setShowAppearanceModal(false)}
        onNotify={onNotify}
      />

      <ChatWallpaperSheet
        open={showWallpaperSheet}
        chatId={dialog.id}
        chatTitle={dialog.title}
        userId={currentUser?.id}
        onClose={() => setShowWallpaperSheet(false)}
        onNotify={onNotify}
      />

      {activeCommentsPost && dialog && (
        <CommentsModal
          channelChatId={dialog.id}
          channelTitle={dialog.title}
          postMessage={
            commentCountOverrides[activeCommentsPost.id] !== undefined
              ? {
                  ...activeCommentsPost,
                  repliesCount: commentCountOverrides[activeCommentsPost.id],
                }
              : activeCommentsPost
          }
          onClose={() => setActiveCommentsPost(null)}
          onOpenUserProfile={handleOpenUserProfileById}
          onOpenAvatar={onOpenAvatar}
          onOpenUsername={onOpenUsername}
          onOpenPhone={onOpenPhone}
          onCommentCountChange={handleCommentCountChange}
          onNotify={onNotify}
        />
      )}
      {activePhotoViewer && (
        <MediaViewer
          message={activePhotoViewer.message}
          photoUrl={activePhotoViewer.photoUrl}
          items={photoMessages}
          onClose={() => setActivePhotoViewer(null)}
          onForward={handleForwardBubble}
          onNotify={onNotify}
          onNeedLoadMoreOlder={hasMoreOlder ? handleViewerLoadMoreOlder : undefined}
        />
      )}

      {dialog && (
        <>
          <ScheduleMessageModal
            open={scheduleModalOpen}
            isSavedChat={Boolean(dialog.isSaved)}
            previewText={draft.trim() || undefined}
            onConfirm={(scheduleDate) => {
              setScheduleModalOpen(false);
              void handleSubmit({scheduleDate});
            }}
            onClose={() => setScheduleModalOpen(false)}
          />
          <ScheduledMessagesModal
            open={scheduledQueueOpen}
            chatId={dialog.id}
            chatTitle={dialog.title}
            isSavedChat={Boolean(dialog.isSaved)}
            onClose={() => setScheduledQueueOpen(false)}
            onCountChange={setScheduledCount}
            onNotify={onNotify}
          />
          <ChatExportModal
            open={exportModalOpen}
            chatTitle={exportDialogRef.current?.title || dialog.title}
            status={exportStatus}
            loadedCount={exportProgressCount}
            totalCount={exportTotalCount}
            oldestDate={exportOldestDate}
            newestDate={exportNewestDate}
            floodWaitSec={exportFloodWaitSec}
            startedAt={exportStartedAt}
            isPartial={exportIsPartial}
            saving={exportSaving}
            error={exportError}
            onDownloadNow={() => {
              const targetDialog = exportDialogRef.current || dialog;
              const wasStillLoading = exportStatus === 'loading';
              const items =
                exportCompletedItemsRef.current ??
                exportSnapshotGetterRef.current?.() ??
                [];
              if (items.length === 0) {
                onNotify('Нет сообщений для сохранения');
                return;
              }
              if (wasStillLoading && exportAbortRef.current) {
                exportAbortRef.current.abort();
                exportCompletedItemsRef.current = items;
              }
              const partialFlag = wasStillLoading || exportIsPartial;
              setExportIsPartial(partialFlag);
              setExportSaving(true);
              void (async () => {
                try {
                  const res = await downloadChatExportItemsFile(
                    targetDialog,
                    items,
                    currentUser,
                    {
                      isPartial: partialFlag,
                      totalCount: exportTotalCount,
                    }
                  );
                  if (res.ok) {
                    setExportProgressCount(items.length);
                    setExportStatus('saved');
                    onNotify(
                      partialFlag
                        ? `Сохранена часть чата (${items.length} сообщ.)`
                        : `Чат сохранён (${items.length} сообщ.)`
                    );
                  } else {
                    setExportError(res.message);
                    onNotify(res.message);
                  }
                } catch (err: unknown) {
                  const msg =
                    err instanceof Error ? err.message : 'Не удалось сохранить файл';
                  setExportError(msg);
                  onNotify(msg);
                } finally {
                  setExportSaving(false);
                }
              })();
            }}
            onClose={() => {
              if (exportAbortRef.current) {
                exportAbortRef.current.abort();
                exportAbortRef.current = null;
              }
              setExportModalOpen(false);
              setExportFloodWaitSec(null);
            }}
          />
        </>
      )}

      <ChatStatsModal
        open={statsModalOpen}
        dialog={dialog}
        messages={messages}
        currentUser={currentUser}
        totalServerCount={chatTotalMessagesCount}
        onClose={() => setStatsModalOpen(false)}
      />

      <JumpToDateModal
        open={jumpToDateOpen}
        onClose={() => setJumpToDateOpen(false)}
        onPickDate={async (unixSec) => {
          setJumpToDateOpen(false);
          const client = telegramService.getRawClient();
          if (!client || !dialog?.id) return;
          try {
            const targetId = await findMessageIdByDate(client, dialog.id, unixSec);
            if (targetId) {
              void handleJumpToMessage(targetId, 2000);
            } else {
              onNotify('Сообщения за эту дату не найдены');
            }
          } catch (err) {
            onNotify(err instanceof Error ? err.message : 'Ошибка поиска по дате');
          }
        }}
      />

      <ContactAttachModal
        open={contactModalOpen}
        onClose={() => setContactModalOpen(false)}
        onSubmit={async (contact) => {
          if (!dialog?.id) return;
          await telegramService.sendContact(
            dialog.id,
            {
              firstName: contact.firstName,
              lastName: contact.lastName,
              phoneNumber: contact.phoneNumber,
              userId: contact.userId,
            },
            replyTo?.id
          );
          setReplyTo(null);
          onNotify('Контакт отправлен');
        }}
      />

      {(dialog.isGroup || dialog.isChannel) && (
        <>
          <GroupAdminModal
            open={groupAdminOpen}
            chatId={dialog.id}
            chatTitle={dialog.title}
            onClose={() => setGroupAdminOpen(false)}
            onNotify={onNotify}
            onOpenUserProfile={(uid, name) => {
              setGroupAdminOpen(false);
              handleOpenUserProfileById(uid, name || 'Участник');
            }}
            onOpenChannel={(ch) => {
              setGroupAdminOpen(false);
              if (ch.username) {
                onOpenUsername?.(ch.username);
              }
            }}
          />
          <GroupCallOverlay
            open={groupCallOpen}
            chatId={dialog.id}
            chatTitle={dialog.title}
            isChannel={Boolean(dialog.isChannel)}
            onClose={() => setGroupCallOpen(false)}
            onNotify={onNotify}
          />
        </>
      )}
    </main>
  );
};
