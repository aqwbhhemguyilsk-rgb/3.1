
export type AuthStep = 'credentials' | 'code' | 'password' | 'connecting';

export type AppTheme = 'black-optimized' | 'chocolate';

export function isOptimizedTheme(theme: AppTheme): boolean {
  return theme === 'black-optimized';
}

export function toggleThemeOptimized(theme: AppTheme): AppTheme {
  return theme === 'black-optimized' ? 'chocolate' : 'black-optimized';
}

export function parseSavedTheme(raw: string | null): AppTheme {
  if (raw === 'chocolate') {
    return 'chocolate';
  }
  return 'black-optimized';
}

export interface SavedCredentials {
  apiId: number;
  apiHash: string;
  session: string;
  phoneNumber?: string;
}

export interface SavedAccount {
  id: string;
  slotId?: string;
  userId?: string;
  apiId: number;
  apiHash: string;
  session: string;
  firstName: string;
  lastName?: string;
  username?: string;
  phoneNumber?: string;
  phone?: string;
  avatar?: string;
}

export interface AccountSlotMeta {
  slotId: string;
  userId: string;
  apiId: number;
  apiHash: string;
  firstName: string;
  lastName: string;
  username: string;
  phone: string;
  avatar?: string;
}

export interface GhostChatOverride {
  hideOnline?: boolean;
  hideRead?: boolean;
  hideTyping?: boolean;
  hideStoriesRead?: boolean;
  hideMediaListen?: boolean;
}

export interface GhostSettings {
  hideOnline: boolean;
  hideRead: boolean;
  hideTyping: boolean;
  hideStoriesRead?: boolean;
  hideMediaListen?: boolean;
  perChat?: Record<string, GhostChatOverride>;
}

export type DeletedTrashColor =
  | 'white'
  | 'red'
  | 'amber'
  | 'emerald'
  | 'sky'
  | 'violet'
  | 'pink';

export interface LunaClientSettings {
  deletedTrashColor: DeletedTrashColor;
  hideArchiveInFolders: boolean;
  showTimeSeconds: boolean;
}

export interface EditHistoryEntry {
  text: string;
  editedAt: number;
}

export interface MessageMediaInfo {
  type: 'photo' | 'video' | 'audio' | 'voice' | 'document' | 'sticker' | 'other';
  docId?: string;
  fileName?: string;
  mimeType?: string;
  size?: number;
  width?: number;
  height?: number;
  duration?: number;
  waveform?: number[];
  title?: string;
  performer?: string;
  isImage?: boolean;
  isRound?: boolean;
  isVideoSticker?: boolean;
  isAnimatedTgs?: boolean;
}

export interface PollOptionInfo {
  optionHex: string;
  text: string;
  voters: number;
  chosen?: boolean;
  correct?: boolean;
}

export type RichMessageMedia =
  | {
      kind: 'poll';
      pollId: string;
      question: string;
      options: PollOptionInfo[];
      totalVoters: number;
      closed?: boolean;
      publicVoters?: boolean;
      multipleChoice?: boolean;
      quiz?: boolean;
      revotingDisabled?: boolean;
      creator?: boolean;
      closeDate?: number;
      solution?: string;
    }
  | {
      kind: 'geo';
      lat: number;
      lng: number;
      isLive?: boolean;
      period?: number;
      heading?: number;
    }
  | {
      kind: 'venue';
      lat: number;
      lng: number;
      title: string;
      address: string;
      provider?: string;
    }
  | {
      kind: 'contact';
      firstName: string;
      lastName: string;
      phoneNumber: string;
      userId?: string;
    }
  | {
      kind: 'dice';
      emoticon: string;
      value: number;
    }
  | {
      kind: 'invoice';
      title: string;
      description: string;
      currency: string;
      totalAmount: number;
      isTest?: boolean;
      receiptMsgId?: number;
    }
  | {
      kind: 'webpage';
      url: string;
      displayUrl?: string;
      siteName?: string;
      title?: string;
      description?: string;
    }
  | {
      kind: 'game';
      title: string;
      description: string;
      shortName?: string;
    }
  | {
      kind: 'story';
      peerId: string;
      storyId: number;
      viaMention?: boolean;
    }
  | {
      kind: 'paidMedia';
      starsAmount: number;
      itemsCount: number;
    }
  | {
      kind: 'giveaway';
      quantity: number;
      months?: number;
      stars?: number;
      untilDate?: number;
      prizeDescription?: string;
      winnersCount?: number;
      isResults?: boolean;
      refunded?: boolean;
    }
  | {
      kind: 'todo';
      title: string;
      itemsCount: number;
    }
  | {
      kind: 'newFormat';
      label: string;
      detail?: string;
    };

export interface ServiceGiftInfo {
  giftId?: string;
  title: string;
  emoji?: string;
  description?: string;
  stars: number;
  isUnique?: boolean;
  num?: number;
  slug?: string;
  fromName?: string;
  toName?: string;
  nameHidden?: boolean;
  stickerDocKey?: string;
  isVideoSticker?: boolean;
  isTgsSticker?: boolean;
  limited?: boolean;
  availabilityTotal?: number;
  converted?: boolean;
  convertStars?: number;
  saved?: boolean;
  upgraded?: boolean;
  transferred?: boolean;
  modelName?: string;
  backdropName?: string;
  patternName?: string;
  backdropCenterColor?: string;
  backdropEdgeColor?: string;
}

export interface ServiceActionInfo {
  text: string;
  icon?:
    | 'pin'
    | 'users'
    | 'user-plus'
    | 'user-minus'
    | 'edit'
    | 'photo'
    | 'gift'
    | 'star'
    | 'call'
    | 'shield'
    | 'trophy'
    | 'timer'
    | 'theme'
    | 'topic'
    | 'info';
  actionClass?: string;
  actorId?: string;
  targetUserId?: string;
  giftInfo?: ServiceGiftInfo;
  wallpaperInfo?: {
    wallpaperId?: string;
    cssBackground?: string;
    imageUrl?: string;
  };
}

export interface PersonalChannelInfo {
  id: string;
  title: string;
  username?: string;
  participantsCount?: number;
}

export interface FullProfileInfo {
  id: string;
  name: string;
  firstName?: string;
  lastName?: string;
  username?: string;
  phone?: string;
  bio?: string;
  participantsCount?: number;
  isUser: boolean;
  isBot: boolean;
  isGroup: boolean;
  isChannel: boolean;
  isSelf: boolean;
  isPremium?: boolean;
  online?: boolean;
  statusText?: string;
  wasOnline?: number;
  isContact?: boolean;
  birthday?: UserBirthday;
  blocked?: boolean;
  personalChannel?: PersonalChannelInfo;
  profileColorId?: number;
  emojiStatusDocId?: string;
  starsRating?: StarsRatingInfo;
  starsMyPendingRating?: StarsRatingInfo;
  starsMyPendingRatingDate?: number;
}

export interface StarsRatingInfo {
  level: number;
  currentLevelStars: number;
  stars: number;
  nextLevelStars?: number;
}

export interface BlockedPeerItem {
  id: string;
  name: string;
  username?: string;
  isBot: boolean;
  date?: number;
}

export interface UserBirthday {
  day: number;
  month: number;
  year?: number;
}

export interface StarGiftItem {
  id: string;
  giftId?: string;
  msgId?: number;
  savedId?: string;
  unsaved?: boolean;
  convertStars?: number;
  title: string;
  emoji: string;
  fallbackEmoji?: string;
  imageUrl?: string;
  isVideoSticker?: boolean;
  isTgsSticker?: boolean;
  stickerDocKey?: string;
  stars: number;
  message?: string;
  date: number; // unix seconds
  fromId?: string;
  fromName?: string;
  nameHidden?: boolean;
  isUnique?: boolean;
  slug?: string;
  modelName?: string;
  modelRarity?: number; // в процентах, например 1.5
  backdropName?: string;
  backdropCenterHex?: string;
  backdropEdgeHex?: string;
  patternName?: string;
  isLimited?: boolean;
  availabilityRemains?: number;
  availabilityTotal?: number;
  num?: number;
}

export interface StarsTransactionItem {
  id: string;
  stars: number; // со знаком + (поступление) или - (списание)
  date: number; // unix seconds
  peerName: string;
  peerId?: string;
  description: string;
  isIncoming: boolean;
  isGift?: boolean;
  isReaction?: boolean;
  paidMessages?: number;
  giftEmoji?: string;
  giftImageUrl?: string;
  giftIsVideo?: boolean;
  giftDocKey?: string;
  giftIsTgsSticker?: boolean;
  pending?: boolean;
  refunded?: boolean;
  failed?: boolean;
}

export interface StarsSubscriptionItem {
  id: string;
  peerId?: string;
  title: string;
  untilDate: number; // unix seconds
  period: number; // seconds
  amount: number; // stars per period
  canceled: boolean;
  botCanceled?: boolean;
  missingBalance?: boolean;
  chatInviteHash?: string;
}

export interface AvailableStarGift {
  id: string;
  docKey?: string;
  stars: number;
  convertStars: number;
  imageUrl?: string;
  isVideoSticker?: boolean;
  isTgsSticker?: boolean;
  fallbackEmoji: string;
  limited?: boolean;
  soldOut?: boolean;
  birthday?: boolean;
  availabilityRemains?: number;
  availabilityTotal?: number;
  upgradeStars?: number;
}

export interface NftCollectionItem {
  giftId: string;
  title: string;
  imageUrl?: string;
  isVideoSticker?: boolean;
  fallbackEmoji: string;
  stars?: number;
}

export interface NftMarketListing {
  slug: string;
  giftId: string;
  title: string;
  num: number;
  priceStars: number;
  imageUrl?: string;
  isVideoSticker?: boolean;
  fallbackEmoji: string;
  modelName?: string;
  modelRarity?: number;
  backdropName?: string;
  backdropCenterHex?: string;
  backdropEdgeHex?: string;
  patternName?: string;
}

export interface MyFullProfileData {
  id: string;
  firstName: string;
  lastName: string;
  username?: string;
  phone?: string;
  bio?: string;
  photoUrl?: string | null;
  online?: boolean;
  isPremium?: boolean;
  birthday?: UserBirthday;
  personalChannel?: PersonalChannelInfo;
  profileColorId?: number;
  emojiStatusDocId?: string;
  starsRating?: StarsRatingInfo;
  starsMyPendingRating?: StarsRatingInfo;
  starsMyPendingRatingDate?: number;
  gifts: StarGiftItem[];
  giftsTotalCount?: number;
  giftsNextOffset?: string;
}

export interface ActiveSession {
  hash: unknown; // BigInteger из GramJS (для текущей сессии равен 0)
  current: boolean;
  officialApp: boolean;
  passwordPending: boolean;
  deviceModel: string;
  platform: string;
  systemVersion: string;
  appName: string;
  appVersion: string;
  dateCreated: number;
  dateActive: number;
  ip: string;
  country: string;
  region: string;
}

export interface AccountDialogFilter {
  id: number;
  title: string;
  emoticon?: string;
  color?: number;
  isChatlist: boolean;
  pinnedPeerKeys: string[];
  includePeerKeys: string[];
  excludePeerKeys: string[];
  contacts: boolean;
  nonContacts: boolean;
  groups: boolean;
  broadcasts: boolean;
  bots: boolean;
  excludeMuted: boolean;
  excludeRead: boolean;
  excludeArchived: boolean;
}

export type CallStatus =
  | 'idle'
  | 'requesting'
  | 'ringing'
  | 'incoming'
  | 'connecting'
  | 'connected'
  | 'failed'
  | 'ended';

export type VideoSource = 'none' | 'front' | 'back' | 'screen';

export interface ConferenceParticipantInfo {
  peerId: string;
  name: string;
  status: 'self' | 'listening' | 'speaking' | 'invited';
  muted: boolean;
  isSelf: boolean;
  invited: boolean;
}

export interface ConferenceCallMessage {
  id: string;
  fromPeerId: string;
  fromName: string;
  text: string;
  date: number; // unix seconds
  isSelf?: boolean;
}

export interface CallState {
  status: CallStatus;
  peerId: string;
  peerName: string;
  isIncoming: boolean;
  muted: boolean;
  speakerOn: boolean;
  isCameraOn: boolean;
  videoSource: VideoSource;
  remoteVideoSource: VideoSource;
  facingMode: 'user' | 'environment';
  remoteVideoEnabled: boolean;
  remoteMuted: boolean;
  cameraBusy: boolean;
  startedAt: number | null; // unix ms
  error: string | null;
  notLunaUser?: boolean;
  verificationEmojis?: [string, string, string, string] | null;
  signalBars?: number;
  engineMode?: 'native' | 'web' | 'unavailable';
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isConference?: boolean;
  conferenceCallId?: string | null;
  conferenceInviteLink?: string | null;
  conferenceParticipants?: ConferenceParticipantInfo[];
  conferenceMessages?: ConferenceCallMessage[];
  conferenceBusy?: boolean;
}

export interface PhoneCallActionInfo {
  duration: number;
  reasonClassName: string;
  callId?: string;
  video?: boolean;
  isLuna?: boolean;
}

export type NativeButtonStyle = 'default' | 'primary' | 'success' | 'danger';

export interface InlineButton {
  text: string;
  type: 'callback' | 'url' | 'switchInline' | 'webApp' | 'text' | 'unsupported';
  style: NativeButtonStyle; // точный цвет из MTProto KeyboardButtonStyle
  data?: Uint8Array | Buffer;
  url?: string;
  simpleWebView?: boolean;
  query?: string;
  samePeer?: boolean;
}

export interface BotCommandItem {
  command: string;
  description: string;
}

export type BotMenuButtonInfo =
  | {type: 'default'}
  | {type: 'commands'}
  | {type: 'webview'; text: string; url: string};

export interface BotMenuData {
  botId: string;
  botTitle: string;
  botUsername?: string;
  isVerified?: boolean;
  commands: BotCommandItem[];
  menuButton: BotMenuButtonInfo;
}

export interface MiniAppLaunchParams {
  botId: string;
  peerId?: string;
  botTitle?: string;
  botUsername?: string;
  isVerified?: boolean;
  url?: string;
  shortName?: string;
  startParam?: string;
  buttonText?: string;
  mode: 'webview' | 'simple' | 'app';
  fromBotMenu?: boolean;
  fullscreen?: boolean;
}

export interface ReplyMarkupData {
  type: 'inline' | 'keyboard' | 'hide';
  rows: InlineButton[][];
  resize?: boolean;
  singleUse?: boolean;
}

export interface CustomEmojiEntityRef {
  offset: number;
  length: number;
  documentId: string;
}

export type MessageFormatType =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strikethrough'
  | 'code'
  | 'blockquote'
  | 'spoiler'
  | 'textUrl';

export interface MessageFormatEntityRef {
  type: MessageFormatType;
  offset: number;
  length: number;
  url?: string;
}

export interface StoryReplyInfo {
  peerId: string;
  storyId: number;
  senderName?: string;
}

export interface ChatMessage {
  id: number;
  chatId: string;
  text: string;
  date: number; // unix seconds
  out: boolean;
  senderId?: string;
  senderName?: string;
  replyToMsgId?: number;
  replyToSenderName?: string;
  replyToQuoteText?: string;
  replyToStory?: StoryReplyInfo;
  mentioned?: boolean;
  forwardedFrom?: string;
  forwardedFromId?: string;
  forwardedFromDate?: number;
  isRead?: boolean;
  media?: MessageMediaInfo;
  richMedia?: RichMessageMedia;
  serviceAction?: ServiceActionInfo;
  hasDownloadableMedia?: boolean;
  callAction?: PhoneCallActionInfo;
  isDeleted?: boolean;
  deletedAt?: number;
  ttlSeconds?: number;
  isSelfDestructing?: boolean;
  editDate?: number;
  senderIsBot?: boolean;
  editHistory?: EditHistoryEntry[];
  replyMarkup?: ReplyMarkupData;
  localPreviewUrl?: string;
  uploadProgress?: number;
  cachedMediaUrl?: string;
  cachedMediaMimeType?: string;
  views?: number;
  repliesCount?: number;
  commentsEnabled?: boolean;
  discussionChannelId?: string;
  recentReplierIds?: string[];
  parsedReactions?: Array<{
    emoticon: string;
    count: number;
    chosen: boolean;
    reactorUserIds?: string[];
    customEmojiDocId?: string;
    isPaid?: boolean;
  }>;
  viaBotId?: string;
  viaBotUsername?: string;
  viaBotName?: string;
  customEmojiEntities?: CustomEmojiEntityRef[];
  effectId?: string;
  rawMessage?: unknown;
}

export interface InlineBotEntity {
  id: string;
  username: string;
  firstName: string;
  placeholder?: string;
  rawUser: unknown;
}

export interface InlineBotSwitchPm {
  text: string;
  startParam: string;
}

export interface InlineBotResultItem {
  id: string;
  type: string;
  title?: string;
  description?: string;
  url?: string;
  mimeType?: string;
  isMediaResult: boolean;
  rawThumb?: unknown;
  rawContent?: unknown;
  rawPhoto?: unknown;
  rawDocument?: unknown;
  rawResult: unknown;
}

export interface InlineBotResultsResponse {
  queryId: string;
  nextOffset?: string;
  gallery: boolean;
  switchPm?: InlineBotSwitchPm;
  results: InlineBotResultItem[];
}

export interface ChatDialog {
  id: string;
  peerKey: string; // normalized "user:<id>" | "chat:<id>" | "channel:<id>"
  title: string;
  username?: string;
  emojiStatusDocId?: string;
  isUser: boolean;
  isContact: boolean;
  isBot: boolean;
  isGroup: boolean;
  isChannel: boolean;
  isSaved: boolean;
  isPinned?: boolean;
  isArchived: boolean;
  folderId?: number; // 1 = папка "Архив", 0 или undefined = основной список чатов
  isMuted?: boolean;
  muteUntil?: number; // Unix timestamp в секундах (0 = звук включён, 2147483647 = выключен навсегда)
  unreadMark: boolean;
  unreadCount: number;
  unreadMentionsCount?: number;
  lastMessageId?: number;
  lastMessageText: string;
  lastMessageEntities?: CustomEmojiEntityRef[];
  lastMessageDate: number; // unix seconds
  lastMessageOut: boolean;
  lastMessageRead?: boolean;
  lastMessageDeleted?: boolean;
  readOutboxMaxId?: number;
  online?: boolean;
  isOnline?: boolean;
  statusText?: string;
  wasOnline?: number; // Unix timestamp в секундах
  participantsCount?: number;
  isGlobalResult?: boolean;
  isLeft?: boolean;
  entity?: unknown;
}

export interface UserProfile {
  id: string;
  firstName: string;
  lastName?: string;
  username?: string;
  phone?: string;
  isPremium?: boolean;
}
