
import {Buffer} from 'buffer';
import {Api, TelegramClient, password as tgPassword} from 'teleproto';
import {CustomFile} from 'teleproto/client/uploads';
import {Raw} from 'teleproto/events';
import {UpdateConnectionState} from 'teleproto/network';
import {StringSession} from 'teleproto/sessions';
import {LogLevel} from 'teleproto/extensions/Logger';
import bigInt, {type BigInteger} from 'big-integer';
import {
  clearCustomEmojiCache,
  extractCustomEmojiEntities,
  setCustomEmojiClient,
} from './customEmojiService';
import {isLunaCallSignalText} from '../utils/lunaCallSignal';
import {resolveGhostForChat} from '../utils/ghostRules';
import {normalizeDiceEmoji} from './diceStickerService';
import {formatTimeWithPref} from '../utils/timeFormat';
import {detectCoverMime, extractEmbeddedAlbumCover} from '../utils/audioCover';
import type {ChatExportItem} from '../utils/chatExport';
import {clearVideoMediaCache} from './videoMediaCache';
import {
  createCancellableProgress,
  deleteMediaFromCache,
  downloadAndCacheTelegramMedia,
  downloadAndCacheTelegramMediaBlob,
  getMediaFromCache,
  getMediaRecordFromCache,
  isUploadCancelledError,
  preloadCachedMediaByPrefix,
  prepareCustomUploadFile,
  revokeCachedBlobUrls,
  saveAndResolveMediaCacheUrl,
  saveMediaToCache,
  sendVideoMessageAndroid,
  sendVoiceMessageAndroid,
  UploadCancelledError,
  type MediaCategory,
  type StorageDisplayCategory,
} from './androidMediaCache';

export {UploadCancelledError, isUploadCancelledError};
import {
  forwardToSavedMessages as mtpForwardToSaved,
  searchMessagesInChat as mtpSearchMessagesInChat,
  type ChatSearchFilterType,
} from './chatSearch';
import {
  clearReactionsCache,
  fetchChatAllowedReactions as mtpFetchChatAllowedReactions,
  fetchPaidReactionTopSenders,
  loadAvailableReactions,
  parseMessageReactions,
  sendOrRemoveReactionDetailed,
  sendPaidReaction as mtpSendPaidReaction,
  togglePaidReactionPrivacy as mtpTogglePaidReactionPrivacy,
  translateReactionError,
  type ChatAllowedReactions,
  type PaidReactionLeaderboard,
  type ParsedReaction,
} from './reactionsService';
import {
  isChatPinned,
  togglePinChatSmart,
} from './pinnedChatsService';
import {
  enqueueWsDownload,
  resetWsDownloadQueue,
  setPingInFlight,
  type WsDownloadPriority,
} from './wsDownloadQueue';

function mapMessageMediaCategory(type?: MessageMediaInfo['type']): MediaCategory {
  switch (type) {
    case 'photo':
      return 'photos';
    case 'video':
      return 'videos';
    case 'voice':
    case 'audio':
      return 'voice';
    case 'sticker':
      return 'stickers';
    case 'document':
      return 'files';
    default:
      return 'stickers';
  }
}

function makeMessageMediaCacheKey(msg: ChatMessage): string {
  const type = msg.media?.type || 'other';
  if (type === 'video') return `video_${msg.chatId}_${msg.id}`;
  if (type === 'sticker' && msg.media?.docId) return `sticker_${msg.media.docId}`;
  if (msg.media?.docId) return `${type}_${msg.media.docId}`;
  return `${type}_${msg.chatId}_${msg.id}`;
}

declare global {
  interface Window {
    __lunaClient?: TelegramClient;
    __lunaConnectPromise?: Promise<TelegramClient>;
    __lunaClientKey?: string;
  }
}
import type {
  AccountDialogFilter,
  ActiveSession,
  AvailableStarGift,
  BlockedPeerItem,
  ChatDialog,
  ChatMessage,
  CustomEmojiEntityRef,
  FullProfileInfo,
  GhostSettings,
  InlineButton,
  MessageMediaInfo,
  MyFullProfileData,
  NativeButtonStyle,
  NftCollectionItem,
  NftMarketListing,
  ReplyMarkupData,
  RichMessageMedia,
  ServiceActionInfo,
  StarGiftItem,
  StarsRatingInfo,
  StarsSubscriptionItem,
  StarsTransactionItem,
  UserBirthday,
  UserProfile,
  MessageFormatEntityRef,
} from '../types/telegram';
import {registerStarGiftStickerDoc} from './starGiftDocRegistry';
export type {
  ActiveSession,
  NativeButtonStyle,
  InlineButton,
  ReplyMarkupData,
  MyFullProfileData,
  StarGiftItem,
};
import {
  DEFAULT_GHOST,
  cacheMessageMediaDataUrl,
  clearInMemoryMediaDataCache,
  estimateInMemoryMediaDataBytes,
  getCachedMessagesForChat,
  getEditHistory,
  hasLunaCallId,
  loadCachedFullProfile,
  loadGhostSettings,
  saveCachedFullProfile,
  saveCachedMessagesBatch,
} from './storage';
import type {MessageDraft} from './draftsService';
import {saveBlobUniversal, type SaveFileResult} from '../utils/native';

export interface ProfilePhotoGalleryItem {
  id: string;
  date: number;
  photo: Api.Photo | null;
  url: string | null;
  isVideo?: boolean;
  videoStartTs?: number;
  videoUrl?: string | null;
}

export interface ClientEventCallbacks {
  onNewMessage?: (msg: ChatMessage) => void;
  onMessageEdited?: (
    chatId: string,
    msgId: number,
    newText: string,
    date: number,
    replyMarkup?: ReplyMarkupData,
    editDate?: number,
    senderIsBot?: boolean,
    customEmojiEntities?: CustomEmojiEntityRef[],
    media?: MessageMediaInfo,
    rawMessage?: unknown
  ) => void;
  onMessageDeleted?: (chatId: string | null, msgIds: number[]) => void;
  onLunaCallSignal?: (signal: {
    chatId: string;
    msgId: number;
    text: string;
    out: boolean;
    date: number;
  }) => void;
  onPhoneCallUpdate?: (update: Api.UpdatePhoneCall, accountUserId?: string | null) => void;
  onPhoneCallSignalingData?: (
    update: Api.UpdatePhoneCallSignalingData,
    accountUserId?: string | null
  ) => void;
  onGroupCallUpdate?: (update: Api.UpdateGroupCall, accountUserId?: string | null) => void;
  onGroupCallParticipantsUpdate?: (
    update: Api.UpdateGroupCallParticipants,
    accountUserId?: string | null
  ) => void;
  onGroupCallMessageUpdate?: (
    update: Api.UpdateGroupCallMessage,
    accountUserId?: string | null
  ) => void;
  onGroupCallEncryptedMessageUpdate?: (
    update: Api.UpdateGroupCallEncryptedMessage,
    accountUserId?: string | null
  ) => void;
  onPeerBlockedUpdated?: (update: {peerId: string; blocked: boolean}) => void;
  onFolderPeersUpdated?: (updates: Array<{chatId: string; folderId: number}>) => void;
  onNotifySettingsUpdated?: (update: {
    chatId: string;
    isMuted: boolean;
    muteUntil: number;
  }) => void;
  onUserStatusUpdated?: (update: {
    userId: string;
    isOnline: boolean;
    statusText: string;
    wasOnline?: number;
  }) => void;
  onUserTyping?: (update: {
    chatId: string;
    userId: string;
    actionText: string | null;
  }) => void;
  onMessageReactionsUpdated?: (
    chatId: string,
    msgId: number,
    reactions: ParsedReaction[]
  ) => void;
  onReadHistoryOutbox?: (chatId: string, maxId: number) => void;
  onReadHistoryInbox?: (chatId: string, maxId: number, stillUnreadCount: number) => void;
  onPinnedMessagesUpdated?: (chatId: string, messages: number[], pinned: boolean) => void;
  onDialogPinnedUpdated?: (chatId: string, pinned: boolean) => void;
  onUpdatesGap?: (chatId: string | null) => void;
  onConnectionRestored?: () => void;
  onPollUpdated?: (
    pollId: string,
    results: {
      options: Array<{optionHex: string; voters: number; chosen?: boolean; correct?: boolean}>;
      totalVoters: number;
      solution?: string;
      min?: boolean;
    }
  ) => void;
  onDraftUpdated?: (chatId: string, draft: MessageDraft | null) => void;
  onDialogFiltersChanged?: () => void;
}

export async function setChatArchiveStatus(
  client: TelegramClient,
  chatId: string | number | unknown,
  shouldArchive: boolean
): Promise<boolean> {
  try {
    let entityArg: unknown = chatId;
    if (typeof chatId === 'string' && /^-?\d+$/.test(chatId.trim())) {
      entityArg = bigInt(chatId.trim());
    }
    const inputPeer = await client.getInputEntity(
      entityArg as Parameters<TelegramClient['getInputEntity']>[0]
    );
    await client.invoke(
      new Api.folders.EditPeerFolders({
        folderPeers: [
          new Api.InputFolderPeer({
            peer: inputPeer,
            folderId: shouldArchive ? 1 : 0,
          }),
        ],
      })
    );
    return true;
  } catch (error) {
    console.error('[MTProto] Ошибка при перемещении чата в архив:', error);
    return false;
  }
}

export async function fetchFirstChatMessages(
  client: TelegramClient,
  chatId: string | number | unknown,
  limit = 30
): Promise<Api.Message[]> {
  try {
    let entityArg: unknown = chatId;
    if (typeof chatId === 'string' && /^-?\d+$/.test(chatId.trim())) {
      entityArg = bigInt(chatId.trim());
    }
    const inputPeer = await client.getInputEntity(
      entityArg as Parameters<TelegramClient['getInputEntity']>[0]
    );
    // reverse: true в GramJS запрашивает сообщения с самого начала истории (от старых к новым)
    const earliestMessages = await client.getMessages(inputPeer, {
      limit,
      offsetId: 0,
      reverse: true,
    });
    return Array.from(earliestMessages).filter(
      (m): m is Api.Message => Boolean(m && typeof (m as Api.Message).id === 'number')
    );
  } catch (error) {
    console.error('[MTProto] Ошибка загрузки первого сообщения чата:', error);
    return [];
  }
}

function extractButtonStyle(btn: unknown): NativeButtonStyle {
  const s = (
    btn as {
      style?: {
        bgSuccess?: boolean;
        bg_success?: boolean;
        bgDanger?: boolean;
        bg_danger?: boolean;
        bgPrimary?: boolean;
        bg_primary?: boolean;
      };
    }
  )?.style;
  if (!s) return 'default';
  if (s.bgSuccess || s.bg_success) return 'success';
  if (s.bgDanger || s.bg_danger) return 'danger';
  if (s.bgPrimary || s.bg_primary) return 'primary';
  return 'default';
}

export function parseReplyMarkup(replyMarkup: unknown): ReplyMarkupData | undefined {
  if (!replyMarkup || typeof replyMarkup !== 'object') return undefined;

  const rmClass = (replyMarkup as {className?: string}).className;
  if (replyMarkup instanceof Api.ReplyKeyboardHide || rmClass === 'ReplyKeyboardHide') {
    return {type: 'hide', rows: []};
  }

  const isInline =
    replyMarkup instanceof Api.ReplyInlineMarkup || rmClass === 'ReplyInlineMarkup';
  const isKeyboard =
    replyMarkup instanceof Api.ReplyKeyboardMarkup || rmClass === 'ReplyKeyboardMarkup';
  if (!isInline && !isKeyboard) return undefined;

  const rawRows = (replyMarkup as {rows?: unknown[]}).rows;
  if (!Array.isArray(rawRows) || rawRows.length === 0) return undefined;

  const rows: InlineButton[][] = [];
  for (const row of rawRows) {
    const buttons = (row as {buttons?: unknown[]})?.buttons;
    if (!Array.isArray(buttons) || buttons.length === 0) continue;
    const parsedRow: InlineButton[] = [];
    for (const btn of buttons) {
      if (!btn || typeof btn !== 'object') continue;
      const btnObj = btn as {
        className?: string;
        text?: unknown;
        type?: {
          className?: string;
          data?: Uint8Array | Buffer;
          url?: string;
          query?: string;
          samePeer?: boolean;
        };
        data?: Uint8Array | Buffer;
        url?: string;
        query?: string;
        samePeer?: boolean;
      };
      const btnClass = btnObj.className;
      const btnType = btnObj.type;
      const btnTypeClass = btnType?.className;
      const text = typeof btnObj.text === 'string' ? btnObj.text : '';
      const style = extractButtonStyle(btn);

      if (
        btnType instanceof Api.InlineButtonTypeCallback ||
        btnTypeClass === 'InlineButtonTypeCallback' ||
        btnClass === 'KeyboardButtonCallback'
      ) {
        parsedRow.push({
          text,
          type: 'callback',
          style,
          data: btnType?.data ?? btnObj.data,
        });
      } else if (
        btnType instanceof Api.InlineButtonTypeUrl ||
        btnTypeClass === 'InlineButtonTypeUrl' ||
        btnClass === 'KeyboardButtonUrl'
      ) {
        parsedRow.push({
          text,
          type: 'url',
          style,
          url: btnType?.url ?? btnObj.url,
        });
      } else if (
        btnType instanceof Api.InlineButtonTypeWebView ||
        btnTypeClass === 'InlineButtonTypeWebView' ||
        btnTypeClass === 'InlineButtonTypeSimpleWebView' ||
        btnClass === 'KeyboardButtonWebView' ||
        btnClass === 'KeyboardButtonSimpleWebView'
      ) {
        parsedRow.push({
          text,
          type: 'webApp',
          style,
          url: btnType?.url ?? btnObj.url,
          simpleWebView:
            btnTypeClass === 'InlineButtonTypeSimpleWebView' ||
            btnClass === 'KeyboardButtonSimpleWebView',
        });
      } else if (
        btnType instanceof Api.InlineButtonTypeSwitchInline ||
        btnTypeClass === 'InlineButtonTypeSwitchInline' ||
        btnClass === 'KeyboardButtonSwitchInline'
      ) {
        parsedRow.push({
          text,
          type: 'switchInline',
          style,
          query: btnType?.query ?? btnObj.query,
          samePeer: Boolean(btnType?.samePeer ?? btnObj.samePeer),
        });
      } else if (
        btn instanceof Api.KeyboardButton ||
        btnClass === 'KeyboardButton' ||
        (isKeyboard && text.trim().length > 0 && !btnClass?.startsWith('KeyboardButtonRequest'))
      ) {
        parsedRow.push({
          text,
          type: 'text',
          style,
        });
      } else {
        parsedRow.push({
          text: text || 'Кнопка',
          type: 'unsupported',
          style,
        });
      }
    }
    if (parsedRow.length > 0) {
      rows.push(parsedRow);
    }
  }

  if (rows.length === 0) return undefined;

  if (isInline) {
    return {type: 'inline', rows};
  }

  const kb = replyMarkup as Api.ReplyKeyboardMarkup;
  return {
    type: 'keyboard',
    rows,
    resize: Boolean(kb.resize),
    singleUse: Boolean(kb.singleUse),
  };
}

export async function pressCallbackButton(
  client: TelegramClient,
  chatId: string | number | unknown,
  msgId: number,
  data: Uint8Array | Buffer
): Promise<{message?: string; alert?: boolean; url?: string} | null> {
  try {
    let entityArg: unknown = chatId;
    if (typeof chatId === 'string' && /^-?\d+$/.test(chatId.trim())) {
      entityArg = bigInt(chatId.trim());
    }
    const inputPeer = await client.getInputEntity(
      entityArg as Parameters<TelegramClient['getInputEntity']>[0]
    );
    const result = await client.invoke(
      new Api.messages.GetBotCallbackAnswer({
        peer: inputPeer,
        msgId,
        data: Buffer.isBuffer(data) ? data : Buffer.from(data),
      })
    );
    return {
      message: result.message,
      alert: result.alert,
      url: result.url,
    };
  } catch (error) {
    console.error('[MTProto] Ошибка при нажатии на кнопку:', error);
    return null;
  }
}

function extractStarGiftEmoji(doc: Api.TypeDocument | undefined): string {
  if (!doc || !(doc instanceof Api.Document)) return '🎁';
  for (const attr of doc.attributes || []) {
    if (attr instanceof Api.DocumentAttributeSticker && attr.alt) {
      return attr.alt;
    }
    if (attr instanceof Api.DocumentAttributeCustomEmoji && attr.alt) {
      return attr.alt;
    }
  }
  return '🎁';
}

function resolveRegularStarGiftTitle(
  rawTitle: unknown,
  emoji: string,
  options: {birthday?: boolean; limited?: boolean; fallback: string}
): string {
  if (typeof rawTitle === 'string' && rawTitle.trim()) {
    return rawTitle.trim();
  }
  const normalizedEmoji = emoji.replace(/\uFE0F/g, '').trim();
  if (normalizedEmoji === '🎂' || normalizedEmoji === '🍰') {
    return 'Торт';
  }
  if (normalizedEmoji === '🧁') {
    return 'Кекс';
  }
  if (options.birthday) {
    return 'Подарок на день рождения';
  }
  if (options.limited) {
    return 'Редкий подарок';
  }
  return options.fallback;
}

function resolveGiftSenderName(
  fromId: Api.TypePeer | undefined,
  nameHidden: boolean | undefined,
  users: Api.TypeUser[],
  chats: Api.TypeChat[]
): string | undefined {
  if (nameHidden) return 'Скрытый отправитель';
  if (!fromId) return undefined;

  if (fromId instanceof Api.PeerUser) {
    const uid = fromId.userId.toString();
    const u = users.find((item): item is Api.User => item instanceof Api.User && item.id.toString() === uid);
    if (u) {
      const full = [u.firstName, u.lastName].filter(Boolean).join(' ').trim();
      return full || (u.username ? `@${u.username}` : `ID ${uid}`);
    }
    return `ID ${uid}`;
  }

  if (fromId instanceof Api.PeerChannel) {
    const cid = fromId.channelId.toString();
    const c = chats.find(
      (item): item is Api.Channel => item instanceof Api.Channel && item.id.toString() === cid
    );
    return c?.title || `Канал ${cid}`;
  }

  if (fromId instanceof Api.PeerChat) {
    const gid = fromId.chatId.toString();
    const g = chats.find(
      (item): item is Api.Chat => item instanceof Api.Chat && item.id.toString() === gid
    );
    return g?.title || `Группа ${gid}`;
  }

  return undefined;
}

export function intColorToHex(color?: number): string {
  if (typeof color !== 'number') return '#1c1c22';
  return '#' + (color & 0x00ffffff).toString(16).padStart(6, '0');
}

const starGiftImageCache = new Map<string, {url: string; isVideo: boolean}>();

export async function downloadGiftStickerCached(
  client: TelegramClient,
  cacheKey: string,
  stickerDoc: Api.Document | undefined
): Promise<string | undefined> {
  const entry = await downloadStarGiftImage(client, cacheKey, stickerDoc);
  return entry?.url;
}

function detectStarGiftMime(
  bytes: Uint8Array
): {mime: string; isVideo: boolean} | null {
  if (bytes.byteLength < 4) return null;
  // Gzipped Lottie (.tgs) cannot be rendered inside <img>
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return null;
  // JPEG
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return {mime: 'image/jpeg', isVideo: false};
  }
  // PNG
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return {mime: 'image/png', isVideo: false};
  }
  // WebP (RIFF....WEBP)
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return {mime: 'image/webp', isVideo: false};
  }
  // WebM (EBML header)
  if (
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return {mime: 'video/webm', isVideo: true};
  }
  // MP4 (ftyp box at offset 4)
  if (
    bytes.byteLength >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return {mime: 'video/mp4', isVideo: true};
  }
  // Never blindly tag unknown/PhotoPathSize/PhotoStrippedSize bytes as image/webp
  return null;
}

function toUint8Bytes(raw: unknown): Uint8Array | null {
  if (!raw) return null;
  if (raw instanceof Uint8Array) return raw;
  if (Buffer.isBuffer(raw)) return new Uint8Array(raw);
  if (typeof raw === 'string' && raw.length > 0) {
    return new Uint8Array(Buffer.from(raw));
  }
  return null;
}

async function downloadStarGiftImage(
  client: TelegramClient,
  cacheKey: string,
  stickerDoc: Api.Document | undefined
): Promise<{url: string; isVideo: boolean} | null> {
  if (!stickerDoc) return null;
  if (starGiftImageCache.has(cacheKey)) {
    return starGiftImageCache.get(cacheKey)!;
  }

  const media = new Api.MessageMediaDocument({document: stickerDoc});
  const docMime = stickerDoc.mimeType || 'image/webp';
  const isTgs = docMime === 'application/x-tgsticker';
  const thumbs = Array.isArray(stickerDoc.thumbs) ? stickerDoc.thumbs : [];

  const candidateThumbIndices: number[] = [];
  if (thumbs.length > 1) {
    candidateThumbIndices.push(1);
  }
  for (let i = 0; i < thumbs.length; i++) {
    if (i === 1) continue;
    const t = thumbs[i] as {className?: string};
    if (
      t?.className === 'PhotoSize' ||
      t?.className === 'PhotoSizeProgressive' ||
      t?.className === 'PhotoCachedSize'
    ) {
      candidateThumbIndices.unshift(i);
    }
  }
  if (thumbs.length > 0 && !candidateThumbIndices.includes(0)) {
    candidateThumbIndices.push(0);
  }

  const tryCreateCached = (
    raw: unknown
  ): {url: string; isVideo: boolean} | null => {
    const bytes = toUint8Bytes(raw);
    if (!bytes || bytes.byteLength === 0) return null;
    const detected = detectStarGiftMime(bytes);
    if (!detected) return null;
    const blob = new Blob([bytes as BlobPart], {type: detected.mime});
    const entry = {url: URL.createObjectURL(blob), isVideo: detected.isVideo};
    starGiftImageCache.set(cacheKey, entry);
    return entry;
  };

  // Prefer full raster/webm sticker if not .tgs and small, or raster thumbnail first for speed
  for (const thumbIdx of candidateThumbIndices) {
    try {
      const raw = await enqueueWsDownload(
        () => client.downloadMedia(media, {thumb: thumbIdx}),
        'low',
        15_000
      );
      const entry = tryCreateCached(raw);
      if (entry && !entry.isVideo) return entry;
    } catch {
      // try next thumbnail index
    }
  }

  // Fallback: download full sticker document (works for static WebP & video WebM gifts)
  if (!isTgs) {
    try {
      const raw = await enqueueWsDownload(
        () => client.downloadMedia(media, {}),
        'low',
        20_000
      );
      const entry = tryCreateCached(raw);
      if (entry) return entry;
    } catch {
      // ignore failed gift download, keep emoji fallback
    }
  }

  return null;
}

interface MappedGiftWithDoc {
  item: StarGiftItem;
  cacheKey: string;
  stickerDoc?: Api.Document;
}

function mapSavedStarGift(
  raw: Api.TypeSavedStarGift,
  index: number,
  users: Api.TypeUser[],
  chats: Api.TypeChat[]
): MappedGiftWithDoc | null {
  if (!(raw instanceof Api.SavedStarGift)) return null;
  const gift = raw.gift;
  const giftRec = gift as unknown as {
    id?: {toString: () => string};
    stars?: {toString: () => string};
    slug?: string;
    className?: string;
    title?: string;
    num?: number;
    limited?: boolean;
    birthday?: boolean;
    availabilityRemains?: number;
    availabilityTotal?: number;
    sticker?: Api.TypeDocument;
    attributes?: Api.TypeStarGiftAttribute[];
  };
  const messageText = raw.message?.text?.trim() || undefined;
  const fromName = resolveGiftSenderName(raw.fromId, raw.nameHidden, users, chats);
  const fromId = !raw.nameHidden ? peerIdToChatId(raw.fromId) ?? undefined : undefined;
  const rawGiftId = giftRec?.id?.toString() || `${index}`;

  const isUnique = Boolean(
    gift instanceof Api.StarGiftUnique ||
      giftRec?.slug ||
      giftRec?.className === 'StarGiftUnique'
  );

  const savedIdStr = raw.savedId ? raw.savedId.toString() : undefined;
  const convertStarsNum = raw.convertStars
    ? Number(raw.convertStars.toString())
    : undefined;

  if (isUnique && gift instanceof Api.StarGiftUnique) {
    const modelAttr = gift.attributes?.find(
      (a): a is Api.StarGiftAttributeModel => a instanceof Api.StarGiftAttributeModel
    );
    const backdropAttr = gift.attributes?.find(
      (a): a is Api.StarGiftAttributeBackdrop => a instanceof Api.StarGiftAttributeBackdrop
    );
    const patternAttr = gift.attributes?.find(
      (a): a is Api.StarGiftAttributePattern => a instanceof Api.StarGiftAttributePattern
    );
    const stickerDoc =
      modelAttr?.document instanceof Api.Document ? modelAttr.document : undefined;
    const isTgs = stickerDoc?.mimeType === 'application/x-tgsticker';
    if (stickerDoc) {
      registerStarGiftStickerDoc(rawGiftId, stickerDoc);
    }
    const emoji = extractStarGiftEmoji(stickerDoc);
    const fallbackEmoji = emoji === '🎁' ? '✨' : emoji;
    const cached = starGiftImageCache.get(rawGiftId);
    return {
      cacheKey: rawGiftId,
      stickerDoc,
      item: {
        id: `${rawGiftId}-${raw.date}-${index}`,
        giftId: rawGiftId,
        msgId: raw.msgId,
        savedId: savedIdStr,
        unsaved: Boolean(raw.unsaved),
        convertStars: undefined,
        title: gift.title || 'Коллекционный подарок',
        emoji: fallbackEmoji,
        fallbackEmoji,
        imageUrl: cached?.url,
        isVideoSticker: cached?.isVideo,
        isTgsSticker: isTgs,
        stickerDocKey: stickerDoc ? rawGiftId : undefined,
        stars: Number(giftRec.stars?.toString() || raw.convertStars?.toString() || 0),
        message: messageText,
        date: raw.date || 0,
        fromId,
        fromName,
        nameHidden: Boolean(raw.nameHidden),
        isUnique: true,
        slug: gift.slug || undefined,
        modelName: modelAttr?.name || undefined,
        modelRarity: (() => {
          const rarity = modelAttr?.rarity;
          const permille =
            rarity instanceof Api.StarGiftAttributeRarity
              ? rarity.permille
              : (modelAttr as {rarityPermille?: number} | undefined)?.rarityPermille;
          return typeof permille === 'number'
            ? Number((permille / 10).toFixed(1))
            : undefined;
        })(),
        backdropName: backdropAttr?.name || undefined,
        backdropCenterHex: backdropAttr ? intColorToHex(backdropAttr.centerColor) : '#2a2a36',
        backdropEdgeHex: backdropAttr ? intColorToHex(backdropAttr.edgeColor) : '#121218',
        patternName: patternAttr?.name || undefined,
        num: Number(gift.num || 0),
        availabilityTotal: gift.availabilityTotal,
      },
    };
  }

  if (gift instanceof Api.StarGift) {
    const stickerDoc =
      gift.sticker instanceof Api.Document ? gift.sticker : undefined;
    const isTgs = stickerDoc?.mimeType === 'application/x-tgsticker';
    if (stickerDoc) {
      registerStarGiftStickerDoc(rawGiftId, stickerDoc);
    }
    const emoji = extractStarGiftEmoji(stickerDoc);
    const title = resolveRegularStarGiftTitle(gift.title, emoji, {
      birthday: Boolean(gift.birthday),
      limited: Boolean(gift.limited),
      fallback: '',
    });
    const cached = starGiftImageCache.get(rawGiftId);
    return {
      cacheKey: rawGiftId,
      stickerDoc,
      item: {
        id: `${rawGiftId}-${raw.date}-${index}`,
        giftId: rawGiftId,
        msgId: raw.msgId,
        savedId: savedIdStr,
        unsaved: Boolean(raw.unsaved),
        convertStars: convertStarsNum,
        title,
        emoji,
        fallbackEmoji: emoji,
        imageUrl: cached?.url,
        isVideoSticker: cached?.isVideo,
        isTgsSticker: isTgs,
        stickerDocKey: stickerDoc ? rawGiftId : undefined,
        stars: Number(gift.stars?.toString() || raw.convertStars?.toString() || 0),
        message: messageText,
        date: raw.date || 0,
        fromId,
        fromName,
        nameHidden: Boolean(raw.nameHidden),
        isUnique: false,
        isLimited: Boolean(gift.limited),
        availabilityRemains: gift.availabilityRemains,
        availabilityTotal: gift.availabilityTotal,
      },
    };
  }

  return null;
}

export async function fetchMyFullProfile(
  client: TelegramClient,
  photoLoader?: (userId: string) => Promise<string | null>,
  hintUserId?: string,
  onSelfEntity?: (userId: string, user: Api.User) => void,
  resolveChannelFallback?: (channelId: string) => MyFullProfileData['personalChannel']
): Promise<MyFullProfileData> {
  const mePromise = client.getMe().catch(() => null);
  const fullUserPromise = client.invoke(
    new Api.users.GetFullUser({
      id: new Api.InputUserSelf(),
    })
  );
  const giftsPromise = fetchSavedStarGiftsPage(
    client,
    new Api.InputPeerSelf(),
    '',
    6,
    0
  ).catch((e) => {
    console.warn('[MTProto] Подарки профиля не загружены или отсутствуют:', e);
    return {items: [] as StarGiftItem[], totalCount: 0, nextOffset: ''};
  });
  const earlyPhotoPromise =
    photoLoader && hintUserId
      ? photoLoader(hintUserId).catch(() => null)
      : null;

  const [meRaw, fullUserRes, firstPage] = await Promise.all([
    mePromise,
    fullUserPromise,
    giftsPromise,
  ]);

  const meUser = meRaw instanceof Api.User ? meRaw : null;
  const meId = meUser?.id?.toString() ?? '';

  const userFromFull =
    fullUserRes.users.find((u): u is Api.User => u instanceof Api.User && Boolean(u.self)) ||
    meUser ||
    (fullUserRes.users[0] instanceof Api.User ? fullUserRes.users[0] : null);

  const id = userFromFull?.id?.toString() ?? meId;
  if (id && userFromFull) {
    onSelfEntity?.(id, userFromFull);
  }
  const firstName = userFromFull?.firstName ?? meUser?.firstName ?? '';
  const lastName = userFromFull?.lastName ?? meUser?.lastName ?? '';
  const username = (userFromFull?.username ?? meUser?.username)?.replace(/^@/, '') || undefined;
  const rawPhone = userFromFull?.phone ?? meUser?.phone;
  const phone = rawPhone ? `+${rawPhone.replace(/^\+/, '')}` : undefined;
  const bio = fullUserRes.fullUser?.about?.trim() || undefined;
  const statusClass =
    userFromFull?.status && typeof userFromFull.status === 'object'
      ? (userFromFull.status as {className?: string}).className
      : undefined;

  let photoUrl: string | null = null;
  if (earlyPhotoPromise && (!id || id === hintUserId)) {
    photoUrl = await earlyPhotoPromise;
  } else if (photoLoader && id) {
    photoUrl = await photoLoader(id).catch(() => null);
  } else {
    try {
      const downloaded = await enqueueWsDownload(
        () => client.downloadProfilePhoto('me', {isBig: true}),
        'high',
        18_000
      );
      if (downloaded) {
        const uint8 =
          downloaded instanceof Uint8Array
            ? downloaded
            : new Uint8Array(Buffer.from(downloaded as string));
        if (uint8.byteLength > 0) {
          photoUrl = URL.createObjectURL(new Blob([uint8 as BlobPart], {type: 'image/jpeg'}));
        }
      }
    } catch {
      photoUrl = null;
    }
  }

  const gifts = firstPage.items;
  const giftsTotalCount = firstPage.totalCount;
  const giftsNextOffset = firstPage.nextOffset;

  const rawFullUser = fullUserRes.fullUser as {
    birthday?: unknown;
    personalChannelId?: unknown;
    starsRating?: unknown;
    starsMyPendingRating?: unknown;
    starsMyPendingRatingDate?: unknown;
  } | undefined;
  let personalChannel: MyFullProfileData['personalChannel'];
  if (rawFullUser?.personalChannelId && rawFullUser.personalChannelId.toString() !== '0') {
    const pchIdStr = rawFullUser.personalChannelId.toString();
    const fullChId = `-100${pchIdStr}`;
    const foundChat = (fullUserRes.chats ?? []).find(
      (c): c is Api.Channel => c instanceof Api.Channel && c.id.toString() === pchIdStr
    );
    if (foundChat) {
      personalChannel = {
        id: fullChId,
        title: foundChat.title,
        username: foundChat.username || undefined,
        participantsCount: foundChat.participantsCount,
      };
    } else {
      personalChannel = resolveChannelFallback?.(fullChId) ?? {
        id: fullChId,
        title: `Канал ${pchIdStr}`,
      };
    }
  }
  const rawUserColor = userFromFull as {profileColor?: {color?: number}; color?: {color?: number}; emojiStatus?: unknown} | null;
  const profileColorId =
    typeof rawUserColor?.profileColor?.color === 'number'
      ? rawUserColor.profileColor.color
      : typeof rawUserColor?.color?.color === 'number'
        ? rawUserColor.color.color
        : undefined;
  const emojiStatusDocId =
    rawUserColor?.emojiStatus instanceof Api.EmojiStatus && rawUserColor.emojiStatus.documentId
      ? rawUserColor.emojiStatus.documentId.toString()
      : undefined;
  const birthday = parseApiBirthday(rawFullUser?.birthday);
  const starsRating = parseApiStarsRating(rawFullUser?.starsRating);
  const starsMyPendingRating = parseApiStarsRating(rawFullUser?.starsMyPendingRating);
  const starsMyPendingRatingDate =
    typeof rawFullUser?.starsMyPendingRatingDate === 'number' &&
    rawFullUser.starsMyPendingRatingDate > 0
      ? rawFullUser.starsMyPendingRatingDate
      : undefined;

  return {
    id,
    firstName,
    lastName,
    username,
    phone,
    bio,
    photoUrl,
    online: statusClass === 'UserStatusOnline' || true,
    isPremium: Boolean((userFromFull as {premium?: boolean} | null)?.premium),
    birthday,
    personalChannel,
    profileColorId,
    emojiStatusDocId,
    starsRating,
    starsMyPendingRating,
    starsMyPendingRatingDate,
    gifts,
    giftsTotalCount,
    giftsNextOffset,
  };
}

function parseApiBirthday(raw: unknown): UserBirthday | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const b = raw as {day?: number; month?: number; year?: number};
  if (typeof b.day !== 'number' || typeof b.month !== 'number') return undefined;
  if (b.day < 1 || b.day > 31 || b.month < 1 || b.month > 12) return undefined;
  const year = typeof b.year === 'number' && b.year > 0 ? b.year : undefined;
  return {day: b.day, month: b.month, year};
}

function parseBigIntLike(val: unknown): number | undefined {
  if (val === null || val === undefined) return undefined;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : undefined;
  }
  if (typeof val === 'bigint') {
    const n = Number(val);
    return Number.isFinite(n) ? n : undefined;
  }
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val.trim());
    return Number.isFinite(n) ? n : undefined;
  }
  if (typeof val === 'object' && 'toString' in val && typeof (val as {toString: () => string}).toString === 'function') {
    const str = (val as {toString: () => string}).toString();
    if (str.trim() !== '') {
      const n = Number(str.trim());
      return Number.isFinite(n) ? n : undefined;
    }
  }
  return undefined;
}

function parseApiStarsRating(raw: unknown): StarsRatingInfo | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as {
    level?: unknown;
    currentLevelStars?: unknown;
    stars?: unknown;
    nextLevelStars?: unknown;
  };
  const level = parseBigIntLike(r.level);
  const currentLevelStars = parseBigIntLike(r.currentLevelStars);
  const stars = parseBigIntLike(r.stars);
  if (level === undefined || currentLevelStars === undefined || stars === undefined) {
    return undefined;
  }
  const nextLevelStars = parseBigIntLike(r.nextLevelStars);
  return {
    level: Math.trunc(level),
    currentLevelStars,
    stars,
    nextLevelStars,
  };
}

export async function updateMyTelegramBirthday(
  client: TelegramClient,
  birthday: UserBirthday | null
): Promise<void> {
  await client.invoke(
    new Api.account.UpdateBirthday({
      birthday: birthday
        ? new Api.Birthday({
            day: birthday.day,
            month: birthday.month,
            year: birthday.year && birthday.year > 0 ? birthday.year : undefined,
          })
        : undefined,
    })
  );
}

async function fetchAllSavedStarGiftsPages(
  client: TelegramClient,
  inputPeer: Api.TypeInputPeer
): Promise<{
  rawGifts: Api.TypeSavedStarGift[];
  users: Api.TypeUser[];
  chats: Api.TypeChat[];
}> {
  const rawGifts: Api.TypeSavedStarGift[] = [];
  const users: Api.TypeUser[] = [];
  const chats: Api.TypeChat[] = [];
  const seenOffsets = new Set<string>();
  let offset = '';
  const MAX_PAGES = 50;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const res = await client.invoke(
      new Api.payments.GetSavedStarGifts({
        peer: inputPeer,
        offset,
        limit: 100,
      })
    );
    if (!(res instanceof Api.payments.SavedStarGifts)) break;
    const pageGifts = res.gifts || [];
    rawGifts.push(...pageGifts);
    if (res.users) users.push(...res.users);
    if (res.chats) chats.push(...res.chats);

    const nextOffset = typeof res.nextOffset === 'string' ? res.nextOffset : '';
    if (
      !nextOffset ||
      nextOffset === offset ||
      seenOffsets.has(nextOffset) ||
      pageGifts.length === 0
    ) {
      break;
    }
    seenOffsets.add(nextOffset);
    offset = nextOffset;
  }

  return {rawGifts, users, chats};
}

export interface SavedStarGiftsPageResult {
  items: StarGiftItem[];
  totalCount: number;
  nextOffset: string;
}

function registerGiftPeerEntities(
  users: Api.TypeUser[],
  chats: Api.TypeChat[]
): void {
  const entries: Array<{id: string; entity: unknown}> = [];
  for (const u of users) {
    if (u instanceof Api.User) {
      entries.push({id: u.id.toString(), entity: u});
    }
  }
  for (const c of chats) {
    if (c instanceof Api.Channel) {
      entries.push({id: `-100${c.id.toString()}`, entity: c});
    } else if (c instanceof Api.Chat) {
      entries.push({id: `-${c.id.toString()}`, entity: c});
    }
  }
  if (entries.length > 0 && typeof telegramService !== 'undefined') {
    telegramService.registerEntities(entries);
  }
}

async function resolveInputPeerForGifts(
  client: TelegramClient,
  peerId: string | 'me'
): Promise<Api.TypeInputPeer> {
  if (peerId === 'me') {
    return new Api.InputPeerSelf();
  }
  return client.getInputEntity(
    (/^-?\d+$/.test(peerId.trim()) ? bigInt(peerId.trim()) : peerId.trim()) as Parameters<
      TelegramClient['getInputEntity']
    >[0]
  );
}

async function downloadGiftPreviewsInBatches(
  client: TelegramClient,
  mapped: MappedGiftWithDoc[]
): Promise<StarGiftItem[]> {
  const BATCH_SIZE = 4;
  for (let i = 0; i < mapped.length; i += BATCH_SIZE) {
    const slice = mapped.slice(i, i + BATCH_SIZE);
    await Promise.all(
      slice.map(async (entry) => {
        if (entry.item.imageUrl || !entry.stickerDoc) return;
        const loaded = await downloadStarGiftImage(client, entry.cacheKey, entry.stickerDoc);
        if (loaded) {
          entry.item.imageUrl = loaded.url;
          entry.item.isVideoSticker = loaded.isVideo;
        }
      })
    );
  }
  return mapped.map((entry) => entry.item);
}

async function fetchSavedStarGiftsPage(
  client: TelegramClient,
  inputPeer: Api.TypeInputPeer,
  offset = '',
  limit = 6,
  startIndex = 0
): Promise<SavedStarGiftsPageResult> {
  const res = await client.invoke(
    new Api.payments.GetSavedStarGifts({
      peer: inputPeer,
      offset,
      limit,
    })
  );
  if (!(res instanceof Api.payments.SavedStarGifts)) {
    return {items: [], totalCount: 0, nextOffset: ''};
  }
  const rawGifts = res.gifts || [];
  const users = res.users || [];
  const chats = res.chats || [];
  registerGiftPeerEntities(users, chats);
  const mapped = rawGifts
    .map((item, idx) => mapSavedStarGift(item, startIndex + idx, users, chats))
    .filter((entry): entry is MappedGiftWithDoc => Boolean(entry));
  const items = mapped.map((entry) => entry.item);
  const nextOffset = typeof res.nextOffset === 'string' ? res.nextOffset : '';
  const totalCount =
    typeof res.count === 'number' && Number.isFinite(res.count) && res.count >= 0
      ? res.count
      : items.length;
  return {
    items,
    totalCount: Math.max(totalCount, items.length),
    nextOffset: nextOffset && nextOffset !== offset && rawGifts.length > 0 ? nextOffset : '',
  };
}

export async function fetchSavedStarGiftsPageForPeer(
  client: TelegramClient,
  peerId: string | 'me',
  offset = '',
  limit = 6,
  startIndex = 0
): Promise<SavedStarGiftsPageResult> {
  const inputPeer = await resolveInputPeerForGifts(client, peerId);
  return fetchSavedStarGiftsPage(client, inputPeer, offset, limit, startIndex);
}

export async function fetchRemainingSavedStarGiftsForPeer(
  client: TelegramClient,
  peerId: string | 'me',
  initialOffset: string,
  startIndex = 0
): Promise<{items: StarGiftItem[]; totalCount?: number}> {
  if (!initialOffset) return {items: []};
  const inputPeer = await resolveInputPeerForGifts(client, peerId);
  const allMapped: MappedGiftWithDoc[] = [];
  const seenOffsets = new Set<string>();
  let offset = initialOffset;
  let totalCount: number | undefined;
  let runningIdx = startIndex;
  const MAX_PAGES = 50;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    if (!offset || seenOffsets.has(offset)) break;
    seenOffsets.add(offset);
    const res = await client.invoke(
      new Api.payments.GetSavedStarGifts({
        peer: inputPeer,
        offset,
        limit: 100,
      })
    );
    if (!(res instanceof Api.payments.SavedStarGifts)) break;
    if (
      totalCount === undefined &&
      typeof res.count === 'number' &&
      Number.isFinite(res.count) &&
      res.count >= 0
    ) {
      totalCount = res.count;
    }
    const pageGifts = res.gifts || [];
    const users = res.users || [];
    const chats = res.chats || [];
    registerGiftPeerEntities(users, chats);
    const mapped = pageGifts
      .map((item, idx) => mapSavedStarGift(item, runningIdx + idx, users, chats))
      .filter((entry): entry is MappedGiftWithDoc => Boolean(entry));
    runningIdx += pageGifts.length;
    allMapped.push(...mapped);

    const nextOffset = typeof res.nextOffset === 'string' ? res.nextOffset : '';
    if (!nextOffset || nextOffset === offset || pageGifts.length === 0) {
      break;
    }
    offset = nextOffset;
  }

  const items = allMapped.map((entry) => entry.item);
  return {items, totalCount};
}

export async function fetchSavedStarGiftsForPeer(
  client: TelegramClient,
  peerId: string | 'me'
): Promise<StarGiftItem[]> {
  const inputPeer = await resolveInputPeerForGifts(client, peerId);
  const {rawGifts, users, chats} = await fetchAllSavedStarGiftsPages(client, inputPeer);
  registerGiftPeerEntities(users, chats);

  const mapped = rawGifts
    .map((item, idx) => mapSavedStarGift(item, idx, users, chats))
    .filter((entry): entry is MappedGiftWithDoc => Boolean(entry));

  return downloadGiftPreviewsInBatches(client, mapped);
}

export interface UpdateProfilePayload {
  firstName: string;
  lastName?: string;
  about?: string;
}

export async function updateMyTelegramProfile(
  client: TelegramClient,
  payload: UpdateProfilePayload
): Promise<{firstName: string; lastName: string; about: string}> {
  const cleanFirstName = payload.firstName.trim();
  if (!cleanFirstName) {
    throw new Error('Имя не может быть пустым');
  }
  const cleanLastName = (payload.lastName ?? '').trim();
  const cleanAbout = (payload.about ?? '').trim();

  try {
    await client.invoke(
      new Api.account.UpdateProfile({
        firstName: cleanFirstName,
        lastName: cleanLastName,
        about: cleanAbout,
      })
    );
    return {
      firstName: cleanFirstName,
      lastName: cleanLastName,
      about: cleanAbout,
    };
  } catch (err: unknown) {
    throw new Error(humanizeTelegramError(extractErrorMessage(err)));
  }
}

// 1. Получение всех активных устройств с сервера Telegram
export async function fetchActiveSessions(
  client: TelegramClient
): Promise<ActiveSession[]> {
  try {
    const result = await client.invoke(new Api.account.GetAuthorizations());
    return (result.authorizations || []).map((auth) => ({
      hash: auth.hash,
      current: Boolean(auth.current),
      officialApp: Boolean(auth.officialApp),
      passwordPending: Boolean(auth.passwordPending),
      deviceModel: auth.deviceModel || 'Неизвестное устройство',
      platform: auth.platform || '',
      systemVersion: auth.systemVersion || '',
      appName: auth.appName || 'Telegram',
      appVersion: auth.appVersion || '',
      dateCreated: auth.dateCreated || 0,
      dateActive: auth.dateActive || 0,
      ip: auth.ip || '',
      country: auth.country || '',
      region: auth.region || '',
    }));
  } catch (error) {
    console.error('[MTProto] Ошибка загрузки списка устройств:', error);
    return [];
  }
}

function normalizeSessionHash(hash: unknown): BigInteger | null {
  if (hash === null || hash === undefined) return null;
  if (bigInt.isInstance(hash)) {
    return hash.isZero() ? null : hash;
  }
  if (typeof hash === 'bigint') {
    if (hash === 0n) return null;
    return bigInt(hash.toString());
  }
  if (typeof hash === 'string' || typeof hash === 'number') {
    const raw = String(hash).trim();
    if (!/^-?\d+$/.test(raw)) return null;
    const parsed = bigInt(raw);
    return parsed.isZero() ? null : parsed;
  }
  try {
    const raw = String((hash as {toString?: () => string}).toString?.() ?? '').trim();
    if (!/^-?\d+$/.test(raw)) return null;
    const parsed = bigInt(raw);
    return parsed.isZero() ? null : parsed;
  } catch {
    return null;
  }
}

// 2. Завершение одного конкретного сеанса по его hash
export async function terminateSessionStrict(
  client: TelegramClient,
  hash: unknown
): Promise<void> {
  const normalizedHash = normalizeSessionHash(hash);
  if (!normalizedHash) {
    throw new Error('Не удалось определить идентификатор сеанса.');
  }
  try {
    const ok = await client.invoke(
      new Api.account.ResetAuthorization({
        hash: normalizedHash,
      })
    );
    if (!ok) {
      throw new Error('Telegram отклонил завершение этого сеанса.');
    }
  } catch (error) {
    console.error('[MTProto] Ошибка завершения сеанса:', error);
    const raw = extractErrorMessage(error);
    if (raw.includes('Telegram отклонил')) {
      throw error instanceof Error ? error : new Error(raw);
    }
    throw new Error(humanizeTelegramError(raw));
  }
}

export async function terminateSession(
  client: TelegramClient,
  hash: unknown
): Promise<boolean> {
  try {
    await terminateSessionStrict(client, hash);
    return true;
  } catch {
    return false;
  }
}

// 3. Завершение ВСЕХ других сеансов кроме текущего (как в настоящем Telegram)
export async function terminateAllOtherSessionsStrict(
  client: TelegramClient
): Promise<void> {
  try {
    const ok = await client.invoke(new Api.auth.ResetAuthorizations());
    if (!ok) {
      throw new Error('Telegram отклонил завершение других сеансов.');
    }
  } catch (error) {
    console.error('[MTProto] Ошибка завершения всех других сеансов:', error);
    const raw = extractErrorMessage(error);
    if (raw.includes('Telegram отклонил')) {
      throw error instanceof Error ? error : new Error(raw);
    }
    throw new Error(humanizeTelegramError(raw));
  }
}

export async function terminateAllOtherSessions(
  client: TelegramClient
): Promise<boolean> {
  try {
    await terminateAllOtherSessionsStrict(client);
    return true;
  } catch {
    return false;
  }
}

export async function sendPhotoMessage(
  client: TelegramClient,
  chatId: string | number | unknown,
  file: File,
  caption: string = '',
  replyToMsgId?: number,
  onProgress?: (progress: number) => void,
  abortSignal?: AbortSignal
) {
  const progressCtrl = createCancellableProgress(onProgress, abortSignal);
  try {
    if (abortSignal?.aborted) throw new UploadCancelledError();
    let entityArg: unknown = chatId;
    if (typeof chatId === 'string' && /^-?\d+$/.test(chatId.trim())) {
      entityArg = bigInt(chatId.trim());
    }
    const inputPeer = await client.getInputEntity(
      entityArg as Parameters<TelegramClient['getInputEntity']>[0]
    );
    if (abortSignal?.aborted) throw new UploadCancelledError();
    const prepared = await prepareCustomUploadFile(file, `photo_${Date.now()}`, 'jpg');
    if (abortSignal?.aborted) throw new UploadCancelledError();

    const sentMessage = await client.sendFile(inputPeer, {
      file: prepared.customFile,
      caption: caption.trim(),
      forceDocument: false, // строго как фото, а не файл
      replyTo: replyToMsgId,
      progressCallback: progressCtrl.callback,
    });
    if (abortSignal?.aborted) throw new UploadCancelledError();

    return sentMessage;
  } catch (error) {
    if (isUploadCancelledError(error) || abortSignal?.aborted) {
      throw new UploadCancelledError();
    }
    console.error('[MTProto] Ошибка при отправке фотографии:', error);
    throw error;
  } finally {
    progressCtrl.cleanup();
  }
}

export interface VideoMetadata {
  duration: number;
  width: number;
  height: number;
  thumbFile?: File;
}

/**
 * Extracts real video duration, dimensions, and a JPEG thumbnail frame in browser / Android WebView.
 * Uses a timeout guard so WebView never hangs if `onseeked` fails to fire.
 */
export async function extractVideoMetadata(file: File): Promise<VideoMetadata> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    const url = URL.createObjectURL(file);
    let settled = false;

    const cleanup = () => {
      window.clearTimeout(safetyTimer);
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    };

    const finish = (meta: VideoMetadata) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(meta);
    };

    const safetyTimer = window.setTimeout(() => {
      const duration = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      const width = video.videoWidth || 1280;
      const height = video.videoHeight || 720;
      finish({duration, width, height});
    }, 6000);

    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      const width = video.videoWidth || 1280;
      const height = video.videoHeight || 720;

      const captureFrame = () => {
        try {
          const canvas = document.createElement('canvas');
          const targetW = Math.min(width, 320);
          const targetH = Math.max(1, Math.round((targetW / width) * height));
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(video, 0, 0, targetW, targetH);
          canvas.toBlob(
            (blob) => {
              const thumbFile = blob
                ? new File([blob], 'thumb.jpg', {type: 'image/jpeg'})
                : undefined;
              finish({duration, width, height, thumbFile});
            },
            'image/jpeg',
            0.8
          );
        } catch {
          finish({duration, width, height});
        }
      };

      video.onseeked = captureFrame;
      try {
        // Seek to 0.2s (or midpoint for very short clips) to avoid a black first frame
        video.currentTime = Math.min(0.2, (video.duration || 1) / 2);
      } catch {
        captureFrame();
      }
    };

    video.onerror = () => {
      finish({duration: 0, width: 1280, height: 720});
    };

    video.src = url;
  });
}

/**
 * Sends a video file as a real streamable Telegram video message with duration, dimensions, and JPEG cover.
 */
export async function sendVideoToChat(
  client: TelegramClient,
  peer: string | number | unknown,
  file: File,
  caption: string = '',
  replyToMsgId?: number,
  onProgress?: (percent: number) => void,
  abortSignal?: AbortSignal
) {
  try {
    if (abortSignal?.aborted) throw new UploadCancelledError();
    let entityArg: unknown = peer;
    if (typeof peer === 'string' && /^-?\d+$/.test(peer.trim())) {
      entityArg = bigInt(peer.trim());
    }
    const inputPeer = await client.getInputEntity(
      entityArg as Parameters<TelegramClient['getInputEntity']>[0]
    );
    if (abortSignal?.aborted) throw new UploadCancelledError();

    const {duration, width, height, thumbFile} = await extractVideoMetadata(file);
    if (abortSignal?.aborted) throw new UploadCancelledError();
    return await sendVideoMessageAndroid(
      client,
      inputPeer,
      file,
      caption,
      duration,
      width,
      height,
      thumbFile,
      replyToMsgId,
      onProgress,
      false,
      abortSignal
    );
  } catch (error) {
    if (isUploadCancelledError(error) || abortSignal?.aborted) {
      throw new UploadCancelledError();
    }
    console.error('[MTProto] Ошибка при отправке видео:', error);
    throw error;
  }
}

class TelegraphffClient {
  private client: TelegramClient | null = null;
  private me: UserProfile | null = null;
  private entityMap = new Map<string, unknown>();
  private senderMessageContext = new Map<string, {chatId: string; msgId: number}>();
  private folderInputPeers = new Map<string, Api.TypeInputPeer>();
  private readOutboxMaxIdByChat = new Map<string, number>();
  private userStatusExpiryTimers = new Map<string, number>();
  private personalChannelOverride: {
    accountId: string;
    value: FullProfileInfo['personalChannel'] | null;
    setAt: number;
  } | null = null;
  private ghost: GhostSettings = loadGhostSettings();
  private callbacks: ClientEventCallbacks = {};
  private handlersAttached = false;
  private registeredHandlers: Array<{callback: CallableFunction; event: unknown}> = [];
  private currentClientKey: string | null = null;
  private pinnedCallClient: TelegramClient | null = null;
  private pinnedCallClientKey: string | null = null;
  private pinnedCallOwnerUserId: string | null = null;
  private pinnedCallHandlers: Array<{callback: CallableFunction; event: unknown}> = [];
  private connectInFlight: Promise<boolean> | null = null;
  private updateState: {pts: number; qts: number; date: number; seq: number} | null = null;
  private diffInFlight: Promise<{hasUpdates: boolean; tooLong: boolean}> | null = null;
  private diffDebounceTimer: number | null = null;
  private lastConnectionState: number | null = null;
  private ghostOfflineTimer: number | null = null;

  private isGhostOnlineHidden(): boolean {
    return Boolean(
      this.ghost.hideOnline || this.ghost.hideRead || this.ghost.hideTyping
    );
  }

  private clearGhostOfflineTimer(): void {
    if (this.ghostOfflineTimer !== null) {
      window.clearTimeout(this.ghostOfflineTimer);
      this.ghostOfflineTimer = null;
    }
  }

  private scheduleForceOffline(delayMs = 400): void {
    if (!this.client || !this.isGhostOnlineHidden()) return;
    this.clearGhostOfflineTimer();
    this.ghostOfflineTimer = window.setTimeout(() => {
      this.ghostOfflineTimer = null;
      if (this.client && this.isGhostOnlineHidden()) {
        this.setOfflineStatus(true).catch(() => {});
      }
    }, delayMs);
  }

  public async forceOfflineIfGhost(): Promise<void> {
    if (!this.client || !this.isGhostOnlineHidden()) return;
    await this.setOfflineStatus(true);
  }

  private clearUpdateSyncState(): void {
    this.updateState = null;
    this.diffInFlight = null;
    this.lastConnectionState = null;
    this.clearGhostOfflineTimer();
    if (this.diffDebounceTimer !== null) {
      window.clearTimeout(this.diffDebounceTimer);
      this.diffDebounceTimer = null;
    }
  }

  private noteIncomingPts(pts?: number, ptsCount?: number): void {
    if (typeof pts !== 'number' || !Number.isFinite(pts) || pts <= 0) return;
    const count =
      typeof ptsCount === 'number' && Number.isFinite(ptsCount) && ptsCount >= 0
        ? ptsCount
        : 0;
    if (!this.updateState) {
      this.scheduleDifferenceSync(120);
      return;
    }
    if (pts <= this.updateState.pts) return;
    if (count > 0 && pts === this.updateState.pts + count) {
      this.updateState = {...this.updateState, pts};
    } else if (pts > this.updateState.pts + count) {
      // Gap detected in global MTProto pts sequence; fetch exact difference without skipping.
      this.scheduleDifferenceSync(100);
    }
  }

  private scheduleDifferenceSync(delayMs = 150): void {
    if (this.diffDebounceTimer !== null) return;
    this.diffDebounceTimer = window.setTimeout(() => {
      this.diffDebounceTimer = null;
      void this.syncUpdatesDifference();
    }, delayMs);
  }

  public async initUpdateState(): Promise<void> {
    const client = this.client;
    if (!client || !client.connected) return;
    try {
      const state = await client.invoke(new Api.updates.GetState());
      if (state instanceof Api.updates.State) {
        this.updateState = {
          pts: state.pts,
          qts: state.qts,
          date: state.date,
          seq: state.seq,
        };
      }
    } catch {
      // ignore transient state fetch errors
    }
  }

  private hydrateEntityList(entities?: unknown[]): void {
    if (!Array.isArray(entities)) return;
    const entries: Array<{id: string; entity: unknown}> = [];
    for (const ent of entities) {
      if (!ent || typeof ent !== 'object' || !('id' in ent)) continue;
      const rec = ent as {id?: {toString?: () => string}};
      const rawId = rec.id?.toString?.();
      if (!rawId) continue;
      const cleanId = rawId.replace(/^-/, '');
      if (ent instanceof Api.Channel || ent instanceof Api.ChannelForbidden) {
        entries.push({id: `-100${cleanId}`, entity: ent});
      } else if (ent instanceof Api.Chat || ent instanceof Api.ChatForbidden) {
        entries.push({id: `-${cleanId}`, entity: ent});
      } else {
        entries.push({id: rawId, entity: ent});
      }
    }
    if (entries.length > 0) {
      this.registerEntities(entries);
    }
  }

  private hydrateAttachedEntities(obj: unknown): void {
    try {
      const ents = (obj as {_entities?: Map<string, unknown>})?._entities;
      if (ents && typeof ents.forEach === 'function') {
        const entries: Array<{id: string; entity: unknown}> = [];
        ents.forEach((entity, key) => {
          if (key && entity) {
            entries.push({id: String(key), entity});
          }
        });
        if (entries.length > 0) {
          this.registerEntities(entries);
        }
      }
    } catch {
      // ignore malformed entity cache
    }
  }

  private dispatchNewMessageFromApi(rawMsg: unknown): boolean {
    const msg = rawMsg as Api.Message & {
      peerId?: unknown;
      chatId?: {toString?: () => string};
    };
    if (!msg || typeof msg.id !== 'number') return false;
    this.hydrateAttachedEntities(msg);
    const chatId = msg.chatId?.toString?.() || peerIdToChatId(msg.peerId);
    if (!chatId) return false;
    const rawText = typeof msg.message === 'string' ? msg.message : '';
    if (isLunaCallSignalText(rawText)) return false;
    const mapped = this.mapGramMessage(msg, chatId);
    if (mapped) {
      this.callbacks.onNewMessage?.(mapped);
      return true;
    }
    return false;
  }

  private dispatchEditedMessageFromApi(rawMsg: unknown): void {
    try {
      const message = rawMsg as Api.Message & {
        peerId?: unknown;
        chatId?: {toString?: () => string};
        replyMarkup?: unknown;
        entities?: unknown;
        media?: unknown;
        editDate?: unknown;
        editHide?: unknown;
        out?: boolean;
        senderId?: {toString?: () => string};
        sender?: {bot?: boolean};
      };
      if (!message || typeof message.id !== 'number') return;
      this.hydrateAttachedEntities(message);
      const chatId = message.chatId?.toString?.() || peerIdToChatId(message.peerId);
      if (!chatId) return;
      const newText = typeof message.message === 'string' ? message.message : '';
      if (isLunaCallSignalText(newText)) return;
      const date =
        typeof message.date === 'number' ? message.date : Math.floor(Date.now() / 1000);
      let replyMarkup: ReplyMarkupData | undefined;
      try {
        replyMarkup = parseReplyMarkup(message.replyMarkup);
      } catch {
        replyMarkup = undefined;
      }
      let customEmojiEntities: CustomEmojiEntityRef[] | undefined;
      try {
        const parsedEntities = extractCustomEmojiEntities(message.entities);
        if (parsedEntities.length > 0) customEmojiEntities = parsedEntities;
      } catch {
        customEmojiEntities = undefined;
      }
      let media: MessageMediaInfo | undefined;
      try {
        media = parseMediaInfo(message.media);
      } catch {
        media = undefined;
      }
      const rawEditDate = message.editDate;
      const editDate =
        !message.editHide && typeof rawEditDate === 'number' && rawEditDate > 0
          ? rawEditDate
          : undefined;
      const senderIdStr = message.senderId?.toString?.();
      const senderEntity = (
        message.sender ?? (senderIdStr ? this.entityMap.get(senderIdStr) : undefined)
      ) as {bot?: boolean} | undefined;
      const chatEntity = this.entityMap.get(chatId) as {bot?: boolean} | undefined;
      const senderIsBot = Boolean(
        senderEntity?.bot || (!message.out && chatEntity?.bot)
      );
      this.callbacks.onMessageEdited?.(
        chatId,
        message.id,
        newText,
        date,
        replyMarkup,
        editDate,
        senderIsBot,
        customEmojiEntities,
        media,
        message
      );
      const editedReactionsRaw = (
        message as unknown as {reactions?: Api.TypeMessageReactions | null}
      ).reactions;
      if (editedReactionsRaw) {
        const freshReactions = parseMessageReactions(editedReactionsRaw, this.me?.id);
        this.callbacks.onMessageReactionsUpdated?.(chatId, message.id, freshReactions);
      }
    } catch {
      // ignore malformed edit update
    }
  }

  private replayOtherUpdate(update: unknown): boolean {
    if (!update || typeof update !== 'object') return false;
    let relevant = false;
    try {
      this.hydrateAttachedEntities(update);
      if (
        update instanceof Api.UpdateNewMessage ||
        update instanceof Api.UpdateNewChannelMessage
      ) {
        if (this.dispatchNewMessageFromApi(update.message)) {
          relevant = true;
        }
      } else if (
        update instanceof Api.UpdateEditMessage ||
        update instanceof Api.UpdateEditChannelMessage
      ) {
        this.dispatchEditedMessageFromApi(update.message);
        relevant = true;
      } else if (update instanceof Api.UpdateDeleteMessages) {
        const ids = Array.isArray(update.messages)
          ? update.messages
              .map((id) => Number(id))
              .filter((id) => Number.isFinite(id) && id > 0)
          : [];
        if (ids.length > 0) {
          this.callbacks.onMessageDeleted?.(null, ids);
          relevant = true;
        }
      } else if (update instanceof Api.UpdateDeleteChannelMessages && update.channelId) {
        const cleanChannelId = update.channelId.toString().replace(/^-/, '');
        const ids = Array.isArray(update.messages)
          ? update.messages
              .map((id) => Number(id))
              .filter((id) => Number.isFinite(id) && id > 0)
          : [];
        if (cleanChannelId && ids.length > 0) {
          this.callbacks.onMessageDeleted?.(`-100${cleanChannelId}`, ids);
          relevant = true;
        }
      } else if (update instanceof Api.UpdateReadHistoryInbox) {
        const chatId = peerIdToChatId(update.peer);
        if (chatId && typeof update.maxId === 'number') {
          this.callbacks.onReadHistoryInbox?.(
            chatId,
            update.maxId,
            typeof update.stillUnreadCount === 'number' ? update.stillUnreadCount : 0
          );
          relevant = true;
        }
      } else if (update instanceof Api.UpdateReadChannelInbox && update.channelId) {
        const cleanId = update.channelId.toString().replace(/^-/, '');
        if (cleanId && typeof update.maxId === 'number') {
          this.callbacks.onReadHistoryInbox?.(
            `-100${cleanId}`,
            update.maxId,
            typeof update.stillUnreadCount === 'number' ? update.stillUnreadCount : 0
          );
          relevant = true;
        }
      } else if (update instanceof Api.UpdateReadHistoryOutbox) {
        const chatId = peerIdToChatId(update.peer);
        const maxId = typeof update.maxId === 'number' ? update.maxId : 0;
        if (chatId && maxId > 0) {
          const nextMax = this.setReadOutboxMaxId(chatId, maxId);
          this.callbacks.onReadHistoryOutbox?.(chatId, nextMax);
          relevant = true;
        }
      } else if (update instanceof Api.UpdateReadChannelOutbox && update.channelId) {
        const cleanId = update.channelId.toString().replace(/^-/, '');
        const maxId = typeof update.maxId === 'number' ? update.maxId : 0;
        if (cleanId && maxId > 0) {
          const chatId = `-100${cleanId}`;
          const nextMax = this.setReadOutboxMaxId(chatId, maxId);
          this.callbacks.onReadHistoryOutbox?.(chatId, nextMax);
          relevant = true;
        }
      } else if (update instanceof Api.UpdateFolderPeers && Array.isArray(update.folderPeers)) {
        const changes: Array<{chatId: string; folderId: number}> = [];
        for (const fp of update.folderPeers) {
          if (!fp || !fp.peer) continue;
          const chatId = peerIdToChatId(fp.peer);
          if (!chatId) continue;
          changes.push({
            chatId,
            folderId: typeof fp.folderId === 'number' ? fp.folderId : 0,
          });
        }
        if (changes.length > 0) {
          this.callbacks.onFolderPeersUpdated?.(changes);
          relevant = true;
        }
      } else if (
        update instanceof Api.UpdateDialogPinned &&
        update.peer instanceof Api.DialogPeer
      ) {
        const chatId = peerIdToChatId(update.peer.peer);
        if (chatId) {
          this.callbacks.onDialogPinnedUpdated?.(chatId, Boolean(update.pinned));
          relevant = true;
        }
      } else if (
        update instanceof Api.UpdateNotifySettings &&
        update.peer instanceof Api.NotifyPeer
      ) {
        const chatId = peerIdToChatId(update.peer.peer);
        if (chatId) {
          const settings = update.notifySettings;
          const nowSec = Math.floor(Date.now() / 1000);
          const rawMuteUntil =
            typeof settings?.muteUntil === 'number' ? settings.muteUntil : 0;
          const isMuted = Boolean(settings?.silent || rawMuteUntil > nowSec);
          const muteUntil = rawMuteUntil > nowSec ? rawMuteUntil : 0;
          this.callbacks.onNotifySettingsUpdated?.({chatId, isMuted, muteUntil});
          relevant = true;
        }
      } else if (update instanceof Api.UpdatePinnedMessages) {
        const chatId = peerIdToChatId(update.peer);
        if (chatId) {
          this.callbacks.onPinnedMessagesUpdated?.(
            chatId,
            Array.isArray(update.messages) ? update.messages : [],
            Boolean(update.pinned)
          );
          relevant = true;
        }
      } else if (update instanceof Api.UpdatePinnedChannelMessages && update.channelId) {
        const cleanId = update.channelId.toString().replace(/^-/, '');
        if (cleanId) {
          this.callbacks.onPinnedMessagesUpdated?.(
            `-100${cleanId}`,
            Array.isArray(update.messages) ? update.messages : [],
            Boolean(update.pinned)
          );
          relevant = true;
        }
      } else if (update instanceof Api.UpdateChannelTooLong && update.channelId) {
        const cleanId = update.channelId.toString().replace(/^-/, '');
        if (cleanId) {
          this.callbacks.onUpdatesGap?.(`-100${cleanId}`);
          relevant = true;
        }
      }
    } catch {
      // ignore malformed replayed update
    }
    return relevant;
  }

  public async syncUpdatesDifference(): Promise<{hasUpdates: boolean; tooLong: boolean}> {
    const client = this.client;
    if (!client || !client.connected) {
      return {hasUpdates: false, tooLong: false};
    }
    if (this.diffInFlight) {
      return this.diffInFlight;
    }

    const task = (async (): Promise<{hasUpdates: boolean; tooLong: boolean}> => {
      let hasUpdates = false;
      let tooLong = false;

      if (!this.updateState) {
        await this.initUpdateState();
        return {hasUpdates: false, tooLong: false};
      }

      const maxSlices = 5;
      for (let i = 0; i < maxSlices; i += 1) {
        const curState = this.updateState;
        if (!this.client || !this.client.connected || !curState) break;
        try {
          const res: Api.updates.TypeDifference = await this.client.invoke(
            new Api.updates.GetDifference({
              pts: curState.pts,
              qts: curState.qts,
              date: curState.date,
            })
          );

          if (res instanceof Api.updates.DifferenceEmpty) {
            this.updateState = {
              pts: curState.pts,
              qts: curState.qts,
              date: res.date,
              seq: res.seq,
            };
            break;
          }

          if (res instanceof Api.updates.DifferenceTooLong) {
            tooLong = true;
            hasUpdates = true;
            await this.initUpdateState();
            this.callbacks.onUpdatesGap?.(null);
            break;
          }

          if (
            res instanceof Api.updates.Difference ||
            res instanceof Api.updates.DifferenceSlice
          ) {
            try {
              this.client.session.processEntities(res);
            } catch {
              // ignore session entity cache error
            }
            this.hydrateEntityList(res.users);
            this.hydrateEntityList(res.chats);

            if (Array.isArray(res.newMessages)) {
              for (const m of res.newMessages) {
                try {
                  if (this.dispatchNewMessageFromApi(m)) {
                    hasUpdates = true;
                  }
                } catch {
                  // ignore single malformed message
                }
              }
            }

            if (Array.isArray(res.otherUpdates)) {
              for (const upd of res.otherUpdates) {
                if (this.replayOtherUpdate(upd)) {
                  hasUpdates = true;
                }
              }
            }

            const nextState: Api.updates.TypeState =
              res instanceof Api.updates.Difference
                ? res.state
                : res.intermediateState;
            if (nextState instanceof Api.updates.State) {
              this.updateState = {
                pts: nextState.pts,
                qts: nextState.qts,
                date: nextState.date,
                seq: nextState.seq,
              };
            }

            if (res instanceof Api.updates.Difference) {
              break;
            }
          } else {
            break;
          }
        } catch {
          break;
        }
      }

      return {hasUpdates, tooLong};
    })();

    this.diffInFlight = task;
    task.finally(() => {
      if (this.diffInFlight === task) {
        this.diffInFlight = null;
      }
    });
    return task;
  }

  private setReadOutboxMaxId(chatId: string, maxId: number): number {
    if (!chatId || typeof maxId !== 'number' || !Number.isFinite(maxId) || maxId <= 0) {
      return this.readOutboxMaxIdByChat.get(chatId) ?? 0;
    }
    const prev = this.readOutboxMaxIdByChat.get(chatId) ?? 0;
    const next = Math.max(prev, maxId);
    this.readOutboxMaxIdByChat.set(chatId, next);
    return next;
  }

  public getReadOutboxMaxId(chatId: string): number {
    return this.readOutboxMaxIdByChat.get(chatId) ?? 0;
  }

  // In-memory sticker, media, and profile photo caches (cleared & revoked on logout)
  private stickerUrlCache = new Map<string, {url: string; mimeType: string}>();
  private mediaUrlCache = new Map<string, {url: string; mimeType: string}>();
  private inFlightMedia = new Map<string, Promise<{url: string; mimeType: string} | null>>();
  private profilePhotoCache = new Map<string, string | null>();
  private avatarsPreloadPromise: Promise<void> | null = null;
  private profilePhotoListeners = new Set<(entityId: string, url: string | null) => void>();
  private entityReadyListeners = new Set<(entityId: string) => void>();
  private inFlightPhotos = new Map<string, Promise<string | null>>();
  private failedPhotoRetryAt = new Map<string, number>();
  private profilePhotoBigCache = new Map<string, string | null>();
  private inFlightBigPhotos = new Map<string, Promise<string | null>>();
  private profilePhotoGalleryCache = new Map<string, ProfilePhotoGalleryItem[]>();
  private profilePhotoByIdUrlCache = new Map<string, string>();
  private profilePhotoByIdBlobCache = new Map<string, Blob>();
  private inFlightPhotoById = new Map<string, Promise<string | null>>();
  private profileVideoUrlCache = new Map<string, string | null>();
  private profileVideoByIdUrlCache = new Map<string, string>();
  private profileVideoByIdBlobCache = new Map<string, Blob>();
  private profileVideoListeners = new Set<(entityId: string, url: string | null) => void>();
  private inFlightProfileVideos = new Map<string, Promise<string | null>>();
  private inFlightProfilePhotos = new Map<string, Promise<ProfilePhotoGalleryItem[]>>();
  private inFlightVideoById = new Map<string, Promise<string | null>>();
  private entityPrimaryPhotoIdCache = new Map<string, string>();
  private audioCoverCache = new Map<string, string | null>();
  private inFlightAudioCovers = new Map<string, Promise<string | null>>();
  private connectionStatusListeners = new Set<(connected: boolean) => void>();

  public subscribeConnectionStatus(listener: (connected: boolean) => void): () => void {
    this.connectionStatusListeners.add(listener);
    return () => {
      this.connectionStatusListeners.delete(listener);
    };
  }

  private notifyConnectionStatus(): void {
    const connected = Boolean(this.client?.connected);
    for (const listener of this.connectionStatusListeners) {
      try {
        listener(connected);
      } catch {
        // ignore listener errors
      }
    }
  }

  public getRawClient(): TelegramClient | null {
    return this.client;
  }

  public getMyId(): string | null {
    return this.me?.id ?? null;
  }

  public getCachedMe(): UserProfile | null {
    return this.me;
  }

  public registerEntity(id: string, entity: unknown): void {
    if (!id || !entity) return;
    const existing = this.entityMap.get(id) as
      | {min?: boolean; accessHash?: unknown}
      | undefined;
    const incoming = entity as {min?: boolean; accessHash?: unknown};
    if (
      existing &&
      !existing.min &&
      incoming.min &&
      existing.accessHash !== undefined
    ) {
      return;
    }
    this.entityMap.set(id, entity);
  }

  public mapRawMessageForDiscussion(
    m: Api.Message,
    chatId: string
  ): ChatMessage | null {
    return this.mapGramMessage(m, chatId);
  }

  public setGhostSettings(ghost: GhostSettings): void {
    this.ghost = ghost;
    if (!this.isGhostOnlineHidden()) {
      this.clearGhostOfflineTimer();
    }
  }

  public setCallbacks(callbacks: ClientEventCallbacks): void {
    this.callbacks = callbacks;
  }

  public getSessionString(): string {
    if (!this.client) return '';
    return String(this.client.session.save() ?? '');
  }

  public async initClient(
    apiId: number,
    apiHash: string,
    sessionString = '',
    slotId?: string
  ): Promise<TelegramClient> {
    const isFreshAuth = slotId === '__new__';
    const nextKey = isFreshAuth
      ? `__new__:${Date.now()}`
      : slotId
        ? `slot:${slotId}:${apiId}:${apiHash}`
        : `${apiId}:${apiHash}:${sessionString}`;

    // Strict global singleton: reuse existing client only for the exact same active slot/session
    if (!isFreshAuth && window.__lunaClient && window.__lunaClientKey === nextKey) {
      this.client = window.__lunaClient;
      this.currentClientKey = nextKey;
      return window.__lunaClient;
    }

    // Switching back to an account that already has a pinned live call client:
    // re-promote it directly without tearing down or duplicating the WebSocket.
    if (!isFreshAuth && this.pinnedCallClient && this.pinnedCallClientKey === nextKey) {
      const prevSingleton = window.__lunaClient;
      const prevLocal = this.client;
      if (prevSingleton && prevSingleton !== this.pinnedCallClient) {
        await this.safelyDisconnectClient(prevSingleton);
      }
      if (prevLocal && prevLocal !== prevSingleton && prevLocal !== this.pinnedCallClient) {
        await this.safelyDisconnectClient(prevLocal);
      }
      this.detachPinnedCallHandlers();
      this.client = this.pinnedCallClient;
      window.__lunaClient = this.pinnedCallClient;
      window.__lunaConnectPromise = undefined;
      window.__lunaClientKey = nextKey;
      this.currentClientKey = nextKey;
      this.handlersAttached = false;
      this.registeredHandlers = [];
      this.clearUpdateSyncState();
      this.me = null;
      this.entityMap.clear();
      this.signalInputPeerCache.clear();
      this.folderInputPeers.clear();
      this.readOutboxMaxIdByChat.clear();
      for (const timerId of this.userStatusExpiryTimers.values()) {
        window.clearTimeout(timerId);
      }
      this.userStatusExpiryTimers.clear();
      return this.pinnedCallClient;
    }

    // Switching to a different account/session (or adding a new account):
    // detach all handlers and cleanly disconnect previous client first (unless pinned for an active call).
    const prevSingleton = window.__lunaClient;
    const prevLocal = this.client;
    if (prevSingleton) {
      if (prevSingleton === this.pinnedCallClient) {
        this.parkPinnedCallClient();
      } else {
        await this.safelyDisconnectClient(prevSingleton);
      }
    }
    if (prevLocal && prevLocal !== prevSingleton) {
      if (prevLocal === this.pinnedCallClient) {
        this.parkPinnedCallClient();
      } else {
        await this.safelyDisconnectClient(prevLocal);
      }
    }
    window.__lunaClient = undefined;
    window.__lunaConnectPromise = undefined;
    window.__lunaClientKey = undefined;
    this.currentClientKey = null;
    this.handlersAttached = false;
    this.registeredHandlers = [];
    this.clearUpdateSyncState();

    this.me = null;
    this.entityMap.clear();
    this.signalInputPeerCache.clear();
    this.folderInputPeers.clear();
    this.readOutboxMaxIdByChat.clear();
    for (const timerId of this.userStatusExpiryTimers.values()) {
      window.clearTimeout(timerId);
    }
    this.userStatusExpiryTimers.clear();

    const stringSession = new StringSession(isFreshAuth ? '' : sessionString);
    const client = new TelegramClient(stringSession, apiId, apiHash, {
      connectionRetries: 12,
      reconnectRetries: 50,
      requestRetries: 3,
      downloadRetries: 3,
      retryDelay: 350,
      timeout: 7,
      keepAliveInterval: 15_000,
      autoReconnect: true,
      maxConcurrentDownloads: 3,
      downloadPool: {
        sessions: 1,
        maxSessions: 3,
        inflightPerDc: 3,
        download: {sessions: 1, inFlight: 3},
        upload: {sessions: 1, inFlight: 2},
        requestRetries: 2,
        requestDeadlineMs: 10_000,
      },
      deviceModel: 'Luna',
      systemVersion: 'Android',
      appVersion: '1.0.0',
      langCode: 'ru',
      systemLangCode: 'ru-RU',
    });
    client.setLogLevel(LogLevel.NONE);
    client.onConnect(() => this.notifyConnectionStatus());
    client.onDisconnect(() => this.notifyConnectionStatus());
    client.onReconnect(() => this.notifyConnectionStatus());
    client.onError = async (err: Error) => {
      const msg = String(err?.message ?? err ?? '');
      if (
        msg === 'TIMEOUT' ||
        /TIMEOUT|NOT_CONNECTED|Not connected|CONNECTION_CLOSED|DISCONNECTED|Connection closed/i.test(
          msg
        )
      ) {
        return;
      }
      console.warn('[Telegram]', err);
    };

    // Helper to resolve a normalized chatId from MTProto request peer/channel fields
    const extractRequestChatId = (request: Api.AnyRequest): string | null => {
      const rec = request as unknown as {
        peer?: {
          userId?: {toString(): string};
          chatId?: {toString(): string};
          channelId?: {toString(): string};
        };
        channel?: {channelId?: {toString(): string}};
      };
      const target = rec?.peer ?? rec?.channel;
      if (!target || typeof target !== 'object') return null;
      if (target.channelId) {
        return `-100${target.channelId.toString().replace(/^-100|^-/, '')}`;
      }
      if ('chatId' in target && target.chatId) {
        return `-${target.chatId.toString().replace(/^-/, '')}`;
      }
      if ('userId' in target && target.userId) {
        return target.userId.toString();
      }
      return null;
    };

    // Intercept MTProto requests globally so Ghost Mode (including per-chat overrides,
    // Anti-Listen for voice/round messages, and Stories read blocking) never leaks.
    const rawInvoke = client.invoke.bind(client);
    client.invoke = (async <R extends Api.AnyRequest>(
      request: R,
      dcId?: number
    ): Promise<R['__response']> => {
      const targetChatId = extractRequestChatId(request);
      const effectiveGhost = resolveGhostForChat(this.ghost, targetChatId);

      if (this.isGhostOnlineHidden()) {
        if (request instanceof Api.account.UpdateStatus && request.offline === false) {
          request.offline = true;
        }
      }

      if (
        request instanceof Api.messages.SetTyping &&
        (effectiveGhost.hideTyping || effectiveGhost.hideOnline)
      ) {
        return true as R['__response'];
      }

      // Block read receipts per chat when hideRead is effective
      if (
        (request instanceof Api.messages.ReadHistory ||
          request instanceof Api.channels.ReadHistory ||
          request instanceof Api.messages.ReadMentions) &&
        effectiveGhost.hideRead
      ) {
        if (request instanceof Api.messages.ReadHistory || request instanceof Api.messages.ReadMentions) {
          return new Api.messages.AffectedMessages({pts: 0, ptsCount: 0}) as R['__response'];
        }
        return true as R['__response'];
      }

      // Анти-«прослушка»: block voice/round listen receipts (messages.ReadMessageContents)
      if (
        request instanceof Api.messages.ReadMessageContents &&
        (effectiveGhost.hideMediaListen || this.ghost.hideMediaListen)
      ) {
        return new Api.messages.AffectedMessages({pts: 0, ptsCount: 0}) as R['__response'];
      }

      // Block Stories read receipts (stories.ReadStories) when hideStoriesRead or hideRead is active
      if (
        request instanceof Api.stories.ReadStories &&
        (effectiveGhost.hideStoriesRead || effectiveGhost.hideRead)
      ) {
        return [] as unknown as R['__response'];
      }

      const result = await rawInvoke(request, dcId);

      if (
        this.isGhostOnlineHidden() &&
        (request instanceof Api.messages.SendMessage ||
          request instanceof Api.messages.SendMedia ||
          request instanceof Api.messages.SendMultiMedia ||
          request instanceof Api.messages.ForwardMessages ||
          request instanceof Api.messages.EditMessage ||
          request instanceof Api.messages.SendReaction ||
          request instanceof Api.messages.SendVote ||
          request instanceof Api.messages.SendInlineBotResult ||
          request instanceof Api.messages.ReadHistory ||
          request instanceof Api.channels.ReadHistory ||
          request instanceof Api.messages.ReadMentions ||
          request instanceof Api.stories.ReadStories)
      ) {
        this.scheduleForceOffline(400);
      }

      return result;
    }) as TelegramClient['invoke'];

    this.client = client;
    window.__lunaClient = client;
    window.__lunaClientKey = nextKey;
    this.currentClientKey = nextKey;
    return client;
  }

  private async connectSingleton(client: TelegramClient): Promise<TelegramClient> {
    if (client.connected) return client;
    if (window.__lunaConnectPromise) return window.__lunaConnectPromise;

    let timerId: number | null = null;
    const promise = Promise.race([
      client.connect().then(() => {
        this.notifyConnectionStatus();
        return client;
      }),
      new Promise<TelegramClient>((_, reject) => {
        timerId = window.setTimeout(
          () => reject(new Error('CONNECT_TIMEOUT')),
          12_000
        );
      }),
    ]).finally(() => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      if (window.__lunaConnectPromise === promise) {
        window.__lunaConnectPromise = undefined;
      }
    });
    window.__lunaConnectPromise = promise;
    return promise;
  }

  public isConnected(): boolean {
    return Boolean(this.client?.connected);
  }

  public isBotChat(chatId: string): boolean {
    if (!chatId) return false;
    const entity = this.entityMap.get(chatId) as {bot?: boolean} | undefined;
    return Boolean(entity?.bot);
  }

  public async ensureConnected(): Promise<boolean> {
    const client = window.__lunaClient ?? this.client;
    if (!client) return false;
    this.client = client;
    if (client.connected) {
      if (!this.handlersAttached) {
        this.attachEventHandlers();
      }
      return true;
    }
    if (this.connectInFlight) return this.connectInFlight;
    const task: Promise<boolean> = (async () => {
      try {
        await this.connectSingleton(client);
        const isNowConnected = Boolean(client.connected);
        if (isNowConnected) {
          if (!this.handlersAttached) {
            this.attachEventHandlers();
          }
          this.warmUpConnectionSalts(client);
          if (this.me) {
            void this.syncUpdatesDifference();
          }
        }
        return isNowConnected;
      } catch {
        return false;
      }
    })();
    this.connectInFlight = task;
    task.finally(() => {
      if (this.connectInFlight === task) {
        this.connectInFlight = null;
      }
    });
    return task;
  }

  /**
   * Triggers teleproto's built-in GetFutureSalts(64) refill on the main session
   * right after connecting so outgoing messages avoid an extra bad_server_salt RTT.
   */
  private warmUpConnectionSalts(client: TelegramClient): void {
    try {
      const mainSession = (
        client as unknown as {
          _network?: {main?: {refreshSalt?: () => void}};
          _sender?: {refreshSalt?: () => void};
        }
      );
      mainSession._network?.main?.refreshSalt?.();
      mainSession._sender?.refreshSalt?.();
    } catch {
      // Safe best-effort warm-up; Session.js also refreshes salts automatically
    }
  }

  private pingSeq = 0;

  private async runSinglePing(client: TelegramClient, timeoutMs = 5000): Promise<number | null> {
    if (!client.connected) return null;
    this.pingSeq = (this.pingSeq + 1) % 10000;
    const pingId = bigInt(Date.now()).multiply(10000).add(this.pingSeq);
    setPingInFlight(true);
    let pingFlagReleased = false;
    const releasePingFlag = () => {
      if (!pingFlagReleased) {
        pingFlagReleased = true;
        setPingInFlight(false);
      }
    };
    const pingPauseCapId = window.setTimeout(releasePingFlag, 600);
    const started = performance.now();
    const pingTask = client.invoke(new Api.Ping({pingId}));
    let timerId: number | null = null;
    const timeout = new Promise<never>((_, reject) => {
      timerId = window.setTimeout(() => reject(new Error('PING_TIMEOUT')), timeoutMs);
    });
    try {
      await Promise.race([pingTask, timeout]);
      return Math.max(1, Math.round(performance.now() - started));
    } catch {
      return null;
    } finally {
      window.clearTimeout(pingPauseCapId);
      if (timerId !== null) window.clearTimeout(timerId);
      releasePingFlag();
    }
  }

  public async measurePing(samples = 1): Promise<number | null> {
    const client = this.client;
    if (!client || !client.connected) return null;

    const count = Math.max(1, Math.min(3, Math.round(samples)));
    const results: number[] = [];

    for (let i = 0; i < count; i += 1) {
      if (!client.connected) break;
      const ms = await this.runSinglePing(client);
      if (ms !== null) {
        results.push(ms);
      } else if (i === 0 && count === 1) {
        // Brief single retry to avoid reporting false offline on a transient socket hiccup
        await new Promise<void>((resolve) => window.setTimeout(resolve, 120));
        if (!client.connected) return null;
        return await this.runSinglePing(client, 5000);
      }
      if (i < count - 1) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 80));
      }
    }

    if (results.length === 0) return null;
    if (results.length === 1) return results[0];

    // Queue wait on GramJS's shared MTProto WebSocket can only inflate latency, never lower it.
    results.sort((a, b) => a - b);
    if (results.length === 2) {
      return results[0];
    }
    return Math.round((results[0] + results[1]) / 2);
  }

  public async connectSavedSession(
    apiId: number,
    apiHash: string,
    sessionString: string,
    slotId?: string,
    options?: {cachedProfile?: UserProfile}
  ): Promise<UserProfile> {
    if (!sessionString || !sessionString.trim()) {
      throw new Error('SESSION_REVOKED');
    }
    const client = await this.initClient(apiId, apiHash, sessionString, slotId);
    try {
      await this.connectSingleton(client);
    } catch (err: unknown) {
      if (isSessionRevokedError(err)) {
        throw err;
      }
      throw err;
    }

    this.attachEventHandlers();
    this.warmUpConnectionSalts(client);
    this.notifyConnectionStatus();

    if (options?.cachedProfile) {
      this.me = options.cachedProfile;
      setCustomEmojiClient(client);
      void this.initUpdateState();
      if (this.isGhostOnlineHidden()) {
        this.setOfflineStatus(true).catch(() => {});
      }
      return options.cachedProfile;
    }

    let me: UserProfile;
    try {
      me = await this.fetchMe();
    } catch (err: unknown) {
      if (isSessionRevokedError(err)) {
        throw err;
      }
      // Retry once quickly after brief handshake delay; never wipe session on transient failure.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 350));
      if (!client.connected) {
        await this.connectSingleton(client);
      }
      me = await this.fetchMe();
    }

    void this.initUpdateState();
    if (this.isGhostOnlineHidden()) {
      this.setOfflineStatus(true).catch(() => {});
    }
    return me;
  }

  private parseCodeDeliveryType(
    type: Api.auth.TypeSentCodeType | Api.auth.TypeCodeType | undefined
  ): AuthCodeDeliveryType | null {
    if (!type) return null;
    if (type instanceof Api.auth.SentCodeTypeApp) return 'app';
    if (
      type instanceof Api.auth.SentCodeTypeSms ||
      type instanceof Api.auth.SentCodeTypeFirebaseSms ||
      type instanceof Api.auth.CodeTypeSms
    ) {
      return 'sms';
    }
    if (type instanceof Api.auth.SentCodeTypeCall || type instanceof Api.auth.CodeTypeCall) {
      return 'call';
    }
    if (
      type instanceof Api.auth.SentCodeTypeFlashCall ||
      type instanceof Api.auth.CodeTypeFlashCall
    ) {
      return 'flashCall';
    }
    if (
      type instanceof Api.auth.SentCodeTypeMissedCall ||
      type instanceof Api.auth.CodeTypeMissedCall
    ) {
      return 'missedCall';
    }
    if (
      type instanceof Api.auth.SentCodeTypeFragmentSms ||
      type instanceof Api.auth.CodeTypeFragmentSms
    ) {
      return 'fragment';
    }
    if (type instanceof Api.auth.SentCodeTypeEmailCode) return 'email';
    if (type instanceof Api.auth.SentCodeTypeSetUpEmailRequired) return 'emailRequired';
    if (type instanceof Api.auth.SentCodeTypeSmsWord) return 'smsWord';
    if (type instanceof Api.auth.SentCodeTypeSmsPhrase) return 'smsPhrase';
    return 'other';
  }

  private parseSentCodeResult(result: Api.auth.TypeSentCode): AuthSendCodeResult {
    if (result instanceof Api.auth.SentCodeSuccess) {
      throw new Error('Вы уже авторизованы. Перезапустите вход.');
    }
    if (!(result instanceof Api.auth.SentCode)) {
      throw new Error(
        'Telegram требует оплату для отправки кода подтверждения на этот номер. Попробуйте войти с официального клиента.'
      );
    }

    const deliveryType = this.parseCodeDeliveryType(result.type) ?? 'other';
    if (deliveryType === 'emailRequired') {
      throw new Error(
        'Для этого номера Telegram требует сначала привязать электронную почту в официальном приложении Telegram, после чего код сможет прийти.'
      );
    }

    const nextDeliveryType = this.parseCodeDeliveryType(result.nextType);
    const rawLength = (result.type as {length?: unknown} | undefined)?.length;
    const parsedLength =
      rawLength !== undefined && rawLength !== null ? Number(rawLength) : NaN;
    const codeLength =
      Number.isFinite(parsedLength) && parsedLength >= 4 && parsedLength <= 8
        ? Math.round(parsedLength)
        : deliveryType === 'email'
          ? 6
          : 5;

    const rawTimeout = (result as {timeout?: unknown}).timeout;
    const parsedTimeout =
      rawTimeout !== undefined && rawTimeout !== null ? Number(rawTimeout) : NaN;
    const timeoutSec =
      Number.isFinite(parsedTimeout) && parsedTimeout > 0
        ? Math.min(300, Math.round(parsedTimeout))
        : 60;

    const emailPattern =
      result.type instanceof Api.auth.SentCodeTypeEmailCode
        ? result.type.emailPattern
        : undefined;
    const fragmentUrl =
      result.type instanceof Api.auth.SentCodeTypeFragmentSms
        ? result.type.url
        : undefined;

    return {
      phoneCodeHash: result.phoneCodeHash,
      isCodeViaApp: deliveryType === 'app',
      codeLength,
      deliveryType,
      nextDeliveryType,
      timeoutSec,
      emailPattern,
      fragmentUrl,
    };
  }

  public async sendAuthCode(
    apiId: number,
    apiHash: string,
    phoneNumber: string
  ): Promise<AuthSendCodeResult> {
    // Always start new login with a completely blank StringSession('') so existing account sessions are untouched.
    const client = await this.initClient(apiId, apiHash, '', '__new__');
    try {
      await this.connectSingleton(client);
    } catch (connErr: unknown) {
      throw new Error(humanizeTelegramError(extractErrorMessage(connErr)));
    }
    const trimmedPhone = phoneNumber.trim();
    const codeSettings = new Api.CodeSettings({
      allowFlashcall: false,
      currentNumber: false,
      allowAppHash: false,
      allowMissedCall: false,
    });
    const invokeSendCode = async (): Promise<Api.auth.TypeSentCode> => {
      try {
        return await client.invoke(
          new Api.auth.SendCode({
            phoneNumber: trimmedPhone,
            apiId,
            apiHash,
            settings: codeSettings,
          })
        );
      } catch (innerErr: unknown) {
        if (extractErrorMessage(innerErr).includes('AUTH_RESTART')) {
          return await client.invoke(
            new Api.auth.SendCode({
              phoneNumber: trimmedPhone,
              apiId,
              apiHash,
              settings: codeSettings,
            })
          );
        }
        throw innerErr;
      }
    };
    try {
      const result = await invokeSendCode();
      return this.parseSentCodeResult(result);
    } catch (err: unknown) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  public async resendAuthCode(
    apiId: number,
    apiHash: string,
    phoneNumber: string,
    phoneCodeHash: string
  ): Promise<AuthSendCodeResult> {
    const trimmedPhone = phoneNumber.trim();
    try {
      if (!this.client) {
        return await this.sendAuthCode(apiId, apiHash, trimmedPhone);
      }
      if (!this.client.connected) {
        await this.connectSingleton(this.client);
      }
      const result = await this.client.invoke(
        new Api.auth.ResendCode({
          phoneNumber: trimmedPhone,
          phoneCodeHash,
        })
      );
      return this.parseSentCodeResult(result);
    } catch (err: unknown) {
      const raw = extractErrorMessage(err);
      if (raw.includes('AUTH_RESTART') || raw.includes('PHONE_CODE_EXPIRED') || raw.includes('PHONE_CODE_HASH_EMPTY')) {
        return await this.sendAuthCode(apiId, apiHash, trimmedPhone);
      }
      throw new Error(humanizeTelegramError(raw));
    }
  }

  public async signInWithCode(
    _apiId: number,
    _apiHash: string,
    phoneNumber: string,
    phoneCodeHash: string,
    phoneCode: string
  ): Promise<{
    needsPassword: boolean;
    passwordHint?: string;
    session?: string;
    user?: UserProfile;
  }> {
    if (!this.client) {
      throw new Error('Клиент не инициализирован. Попробуйте снова.');
    }
    try {
      await this.client.invoke(
        new Api.auth.SignIn({
          phoneNumber: phoneNumber.trim(),
          phoneCodeHash,
          phoneCode: phoneCode.trim(),
        })
      );
      const user = await this.fetchMe();
      this.attachEventHandlers();
      void this.initUpdateState();
      return {
        needsPassword: false,
        session: this.getSessionString(),
        user,
      };
    } catch (err: unknown) {
      const msg = extractErrorMessage(err);
      if (msg.includes('SESSION_PASSWORD_NEEDED')) {
        let passwordHint: string | undefined;
        try {
          const pwInfo = await this.client.invoke(new Api.account.GetPassword());
          if (pwInfo && typeof pwInfo.hint === 'string' && pwInfo.hint.trim()) {
            passwordHint = pwInfo.hint.trim();
          }
        } catch {
          // ignore optional hint fetch failure
        }
        return {needsPassword: true, passwordHint};
      }
      throw new Error(humanizeTelegramError(msg));
    }
  }

  public async signInWithPassword(
    apiId: number,
    apiHash: string,
    password: string
  ): Promise<{session: string; user: UserProfile}> {
    if (!this.client) {
      throw new Error('Клиент не инициализирован. Начните вход заново.');
    }
    try {
      await this.client.signInWithPassword(
        {apiId, apiHash},
        {
          password: async () => password,
          onError: (err) => {
            throw err;
          },
        }
      );
      const user = await this.fetchMe();
      this.attachEventHandlers();
      void this.initUpdateState();
      return {
        session: this.getSessionString(),
        user,
      };
    } catch (err: unknown) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  public adoptAuthClient(client: TelegramClient): void {
    this.client = client;
  }

  public async fetchMe(): Promise<UserProfile> {
    if (!this.client) throw new Error('Клиент не подключён');
    const me = (await this.client.getMe()) as Api.User;
    const profile: UserProfile = {
      id: me.id?.toString() ?? '0',
      firstName: me.firstName || 'Пользователь',
      lastName: me.lastName || undefined,
      username: me.username || undefined,
      phone: me.phone || undefined,
      isPremium: Boolean(me.premium),
    };
    this.me = profile;
    this.entityMap.set(profile.id, me);
    setCustomEmojiClient(this.client);
    return profile;
  }

  public async resolveUserDisplayName(userId: string | BigInteger): Promise<string> {
    const idStr = userId.toString();
    const cached = this.entityMap.get(idStr) as Api.User | undefined;
    if (cached) {
      return [cached.firstName, cached.lastName].filter(Boolean).join(' ').trim() || `ID ${idStr}`;
    }
    if (!this.client) return `ID ${idStr}`;
    try {
      const entity = (await this.client.getEntity(bigInt(idStr))) as Api.User;
      if (entity) {
        this.entityMap.set(idStr, entity);
        return (
          [entity.firstName, entity.lastName].filter(Boolean).join(' ').trim() ||
          entity.username ||
          `ID ${idStr}`
        );
      }
    } catch {
      // fallback below
    }
    return `ID ${idStr}`;
  }

  public resolvePeer(chatId: string): unknown {
    const cached = this.entityMap.get(chatId);
    if (cached) return cached;
    if (chatId === 'me' || chatId === this.me?.id) return 'me';
    try {
      return bigInt(chatId);
    } catch {
      return chatId;
    }
  }

  public async setDialogArchived(chatId: string, archived: boolean): Promise<void> {
    if (!this.client) throw new Error('Клиент не подключён');
    await this.ensureConnected();
    const peer = this.resolvePeer(chatId);
    const ok = await setChatArchiveStatus(this.client, peer, archived);
    if (!ok) {
      throw new Error(
        archived
          ? 'Не удалось переместить чат в архив'
          : 'Не удалось вернуть чат из архива'
      );
    }
  }

  public async toggleDialogPin(
    chatId: string,
    currentlyPinned: boolean,
    totalCurrentlyPinnedCount: number
  ): Promise<{pinned: boolean; error?: string}> {
    if (!this.client) return {pinned: currentlyPinned, error: 'Клиент не подключён'};
    await this.ensureConnected();
    const myUserId = this.me?.id ?? '';
    const isSelf = chatId === 'me' || (myUserId && chatId === myUserId);
    const inputPeer: Api.TypeInputPeer = isSelf
      ? new Api.InputPeerSelf()
      : await this.client.getInputEntity(
          this.resolvePeer(chatId) as Parameters<TelegramClient['getInputEntity']>[0]
        );
    return togglePinChatSmart(
      this.client,
      inputPeer,
      chatId,
      myUserId,
      currentlyPinned,
      totalCurrentlyPinnedCount
    );
  }

  private mapRawDialogToChatDialog(params: {
    id: string;
    entity: unknown;
    title?: string;
    isGroupHint?: boolean;
    isChannelHint?: boolean;
    isUserHint?: boolean;
    message?: unknown;
    dialogObj?: Api.Dialog;
    folderId?: number;
    pinnedHint?: boolean;
    unreadCount?: number;
    unreadMentionsCount?: number;
    dateHint?: number;
    nowSec: number;
  }): ChatDialog {
    const myId = this.me?.id;
    const {id, entity, message, dialogObj, nowSec} = params;
    const entityRec = entity as unknown as Record<string, unknown> | undefined;
    if (entity && id) {
      this.registerEntities([{id, entity}]);
    }

    const isSaved =
      Boolean(myId && id === myId) ||
      (entity instanceof Api.User && Boolean(entity.self));
    const isContact = entity instanceof Api.User && Boolean(entity.contact);
    const isBot = Boolean(entity instanceof Api.User && entity.bot);
    const isChannel =
      entity instanceof Api.Channel
        ? Boolean(entity.broadcast && !entity.megagroup)
        : Boolean(params.isChannelHint && !params.isGroupHint);
    const isGroup =
      entity instanceof Api.Chat ||
      (entity instanceof Api.Channel && Boolean(entity.megagroup)) ||
      (entityRec as {className?: string} | undefined)?.className === 'Chat' ||
      Boolean(params.isGroupHint);
    const isUser =
      !isBot &&
      !isChannel &&
      !isGroup &&
      (entity instanceof Api.User || Boolean(params.isUserHint));

    const peerKey = getEntityPeerKey(entity, id, myId);

    const msg = message as unknown as Record<string, unknown> | undefined;
    const msgTextData = extractRichTextAndEntities(msg?.message);
    let rawText = msgTextData.text;
    let rawMsgEntities: unknown[] = [
      ...(Array.isArray(msg?.entities) ? msg.entities : []),
      ...msgTextData.entities,
    ];
    if (!rawText && msg?.richMessage) {
      try {
        const richExtracted = extractRichMessageContent(msg.richMessage);
        if (richExtracted.text) {
          rawText = richExtracted.text;
          rawMsgEntities = richExtracted.entities;
        }
      } catch {
        // ignore richMessage extraction errors
      }
    }
    if (!rawText && msg?.media) {
      const maybeRich = parseRichMessageMedia(msg.media);
      if (maybeRich?.kind === 'newFormat') {
        const rescued = extractFallbackContentFromUnsupportedMedia(msg.media);
        if (rescued.text) {
          rawText = rescued.text;
          rawMsgEntities = rescued.entities;
        }
      }
    }
    const isLunaSignal = isLunaCallSignalText(rawText);
    const visibleRawText = isLunaSignal ? '' : rawText;
    const rawAction = msg?.action as
      | {
          className?: string;
          duration?: number;
          video?: boolean;
          callId?: {toString?: () => string} | string | number;
          reason?: {className?: string};
        }
      | undefined;
    const isCallAction =
      rawAction instanceof Api.MessageActionPhoneCall ||
      rawAction?.className === 'MessageActionPhoneCall';
    const isPinAction =
      rawAction instanceof Api.MessageActionPinMessage ||
      rawAction?.className === 'MessageActionPinMessage';
    const callPreview =
      !visibleRawText && isCallAction
        ? formatPhoneCallMessage({
            date: typeof msg?.date === 'number' ? msg.date : nowSec,
            out: Boolean(msg?.out),
            action: rawAction,
          }).title
        : '';

    const resolveEntityDisplay = (ent: unknown): string | undefined => {
      if (!ent || typeof ent !== 'object') return undefined;
      if (ent instanceof Api.User) {
        return (
          [ent.firstName, ent.lastName].filter(Boolean).join(' ').trim() ||
          ent.username ||
          undefined
        );
      }
      if (ent instanceof Api.Channel || ent instanceof Api.Chat) {
        return ent.title || undefined;
      }
      const rec = ent as {
        firstName?: string;
        lastName?: string;
        title?: string;
        username?: string;
      };
      return (
        rec.title ||
        [rec.firstName, rec.lastName].filter(Boolean).join(' ').trim() ||
        rec.username ||
        undefined
      );
    };

    const lookupActorName = (idStr?: string): string | undefined => {
      if (!idStr) return undefined;
      if (this.me && idStr === this.me.id) {
        return (
          [this.me.firstName, this.me.lastName].filter(Boolean).join(' ').trim() ||
          this.me.username ||
          undefined
        );
      }
      return resolveEntityDisplay(this.entityMap.get(idStr));
    };

    let actionPreview = '';
    if (!visibleRawText && !callPreview && rawAction?.className && rawAction.className !== 'MessageActionEmpty') {
      const senderIdRaw =
        (msg?.senderId as {toString?: () => string} | undefined)?.toString?.() ??
        (msg?.fromId ? peerIdToChatId(msg.fromId) : '') ??
        '';
      let actorName =
        resolveEntityDisplay(msg?.sender) ||
        lookupActorName(senderIdRaw || undefined);
      if (!actorName && Boolean(msg?.out) && this.me) {
        actorName =
          [this.me.firstName, this.me.lastName].filter(Boolean).join(' ').trim() ||
          this.me.username ||
          undefined;
      }
      if (!actorName && !Boolean(msg?.out)) {
        actorName = resolveEntityDisplay(entity) || params.title || undefined;
      }
      if (isPinAction) {
        actionPreview = `${actorName || 'Участник'} Закреп...`;
      } else {
        actionPreview = formatServiceAction(rawAction, actorName, lookupActorName)?.text || '';
      }
    }

    const mediaLabel =
      !visibleRawText && !callPreview && !actionPreview && msg?.media
        ? describeMediaShort(msg.media)
        : '';
    const lastMsgId = typeof msg?.id === 'number' ? msg.id : 0;
    const rawReadOutboxMaxId = dialogObj?.readOutboxMaxId ?? 0;
    const readOutboxMaxId = this.setReadOutboxMaxId(id, rawReadOutboxMaxId);
    const isOut = isSaved ? true : Boolean(msg?.out);
    const isRead = isOut
      ? isSaved || (readOutboxMaxId > 0 && lastMsgId > 0 && lastMsgId <= readOutboxMaxId)
      : true;

    const actualFolderId = params.folderId ?? dialogObj?.folderId ?? 0;
    const isArchived = actualFolderId === 1;
    const serverPinned = Boolean(
      dialogObj && 'pinned' in dialogObj ? dialogObj.pinned : params.pinnedHint
    );
    const isPinned = isChatPinned(id, serverPinned, myId || '');
    const unreadMark = Boolean(dialogObj?.unreadMark);
    const notifySettings = dialogObj?.notifySettings;
    const rawMuteUntil =
      typeof notifySettings?.muteUntil === 'number' ? notifySettings.muteUntil : 0;
    const isMuted = Boolean(
      notifySettings && (notifySettings.silent || rawMuteUntil > nowSec)
    );
    const muteUntil = rawMuteUntil > nowSec ? rawMuteUntil : 0;

    const parsedStatus = isUser
      ? parseUserStatus(entity)
      : {
          isOnline: false,
          statusText:
            typeof entityRec?.participantsCount === 'number'
              ? `${entityRec.participantsCount.toLocaleString('ru-RU')} ${isChannel ? 'подп.' : 'уч.'}`
              : isChannel
                ? 'канал'
                : 'группа',
          wasOnline: undefined,
        };
    const online = parsedStatus.isOnline;

    const participantsCount =
      typeof entityRec?.participantsCount === 'number'
        ? entityRec.participantsCount
        : undefined;

    const username =
      entity instanceof Api.User || entity instanceof Api.Channel
        ? entity.username || undefined
        : undefined;
    const rawEmojiStatus =
      entity instanceof Api.User || entity instanceof Api.Channel
        ? (entity as {emojiStatus?: unknown}).emojiStatus
        : undefined;
    const emojiStatusDocId =
      (rawEmojiStatus instanceof Api.EmojiStatus ||
        rawEmojiStatus instanceof Api.EmojiStatusCollectible) &&
      rawEmojiStatus.documentId
        ? rawEmojiStatus.documentId.toString()
        : undefined;
    const isLeft = this.isLeftOrUnavailableDialogEntity(entity);

    const entityTitle =
      entity instanceof Api.User
        ? [entity.firstName, entity.lastName].filter(Boolean).join(' ').trim() ||
          entity.username ||
          ''
        : entity instanceof Api.Channel ||
            entity instanceof Api.Chat ||
            entity instanceof Api.ChatForbidden ||
            entity instanceof Api.ChannelForbidden
          ? entity.title || ''
          : '';

    const msgDate =
      typeof msg?.date === 'number' ? msg.date : undefined;

    return {
      id,
      peerKey,
      title: isSaved ? 'Избранное' : params.title || entityTitle || 'Без названия',
      username,
      emojiStatusDocId,
      isUser,
      isContact,
      isBot,
      isGroup,
      isChannel,
      isSaved,
      isPinned,
      isArchived,
      folderId: actualFolderId,
      isMuted,
      muteUntil,
      unreadMark,
      unreadCount: params.unreadCount ?? dialogObj?.unreadCount ?? 0,
      unreadMentionsCount:
        params.unreadMentionsCount ?? dialogObj?.unreadMentionsCount ?? 0,
      lastMessageId: lastMsgId || undefined,
      lastMessageText:
        visibleRawText ||
        callPreview ||
        actionPreview ||
        mediaLabel ||
        (isLunaSignal ? 'Звонок Luna' : 'Нет сообщений'),
      lastMessageEntities: !isLunaSignal && visibleRawText
        ? (() => {
            const list = extractCustomEmojiEntities(rawMsgEntities);
            return list.length > 0 ? list : undefined;
          })()
        : undefined,
      lastMessageDate:
        typeof params.dateHint === 'number'
          ? params.dateHint
          : msgDate ?? 0,
      lastMessageOut: isOut,
      lastMessageRead: isRead,
      readOutboxMaxId,
      online,
      isOnline: parsedStatus.isOnline,
      statusText: parsedStatus.statusText,
      wasOnline: parsedStatus.wasOnline,
      participantsCount,
      isLeft,
      entity,
    };
  }

  private isLeftOrUnavailableDialogEntity(entity: unknown): boolean {
    if (
      entity instanceof Api.ChannelForbidden ||
      entity instanceof Api.ChatForbidden
    ) {
      return true;
    }
    if (entity instanceof Api.Channel) {
      return Boolean(entity.left);
    }
    if (entity instanceof Api.Chat) {
      const kicked = Boolean((entity as unknown as {kicked?: boolean}).kicked);
      return Boolean(entity.left || entity.deactivated || kicked);
    }
    return false;
  }

  public async getDialogs(limit = 100, folderId = 0): Promise<ChatDialog[]> {
    if (!this.client) throw new Error('Клиент не подключён');
    const dialogs = await this.client.getDialogs({limit, folder: folderId});
    const nowSec = Math.floor(Date.now() / 1000);

    // Strict filtering: GramJS sets dialog.archived = (folderId != undefined),
    // which falsely marks folderId === 0 chats as archived. Also drop channels/groups
    // the user has already left or been kicked from.
    const strictDialogs = dialogs.filter((d) => {
      const actualFolderId = d.folderId ?? d.dialog?.folderId ?? 0;
      if (actualFolderId !== folderId) return false;
      if (this.isLeftOrUnavailableDialogEntity(d.entity)) return false;
      return true;
    });

    return strictDialogs.map((d) =>
      this.mapRawDialogToChatDialog({
        id: d.id?.toString() ?? '',
        entity: d.entity,
        title: d.title,
        isGroupHint: Boolean(d.isGroup),
        isChannelHint: Boolean(d.isChannel),
        isUserHint: Boolean(d.isUser),
        message: d.message,
        dialogObj: d.dialog,
        folderId: d.folderId ?? d.dialog?.folderId ?? 0,
        pinnedHint: Boolean((d as {pinned?: boolean}).pinned),
        unreadCount: d.unreadCount || 0,
        unreadMentionsCount: d.dialog?.unreadMentionsCount ?? 0,
        dateHint: typeof d.date === 'number' ? d.date : nowSec,
        nowSec,
      })
    );
  }

  public async getMissingFolderDialogs(
    existingPeerKeys: Set<string>
  ): Promise<ChatDialog[]> {
    if (!this.client || this.folderInputPeers.size === 0) return [];
    const missingPeers: Api.TypeInputPeer[] = [];
    for (const [key, peer] of this.folderInputPeers.entries()) {
      if (!existingPeerKeys.has(key)) {
        missingPeers.push(peer);
      }
    }
    if (missingPeers.length === 0) return [];

    const nowSec = Math.floor(Date.now() / 1000);
    const results: ChatDialog[] = [];
    const seenIds = new Set<string>();
    const chunkSize = 50;

    for (let i = 0; i < missingPeers.length; i += chunkSize) {
      const chunk = missingPeers.slice(i, i + chunkSize);
      try {
        const res = await this.client.invoke(
          new Api.messages.GetPeerDialogs({
            peers: chunk,
          })
        );
        if (!(res instanceof Api.messages.PeerDialogs)) continue;

        const entityById = new Map<string, unknown>();
        for (const u of res.users || []) {
          if (u && 'id' in u && u.id) {
            entityById.set(u.id.toString(), u);
          }
        }
        for (const c of res.chats || []) {
          if (c && 'id' in c && c.id) {
            const rawId = c.id.toString().replace(/^-/, '');
            if (c instanceof Api.Channel || c instanceof Api.ChannelForbidden) {
              entityById.set(`-100${rawId}`, c);
            } else {
              entityById.set(`-${rawId}`, c);
            }
          }
        }

        const msgByKey = new Map<string, unknown>();
        for (const m of res.messages || []) {
          if (!m || typeof m !== 'object' || !('id' in m)) continue;
          const mAny = m as {id?: number; peerId?: unknown};
          const chatId = peerIdToChatId(mAny.peerId);
          if (chatId && typeof mAny.id === 'number') {
            msgByKey.set(`${chatId}:${mAny.id}`, m);
          }
        }

        for (const rawDialog of res.dialogs || []) {
          if (!(rawDialog instanceof Api.Dialog)) continue;
          const chatId = peerIdToChatId(rawDialog.peer);
          if (!chatId || seenIds.has(chatId)) continue;
          const entity = entityById.get(chatId);
          if (!entity || this.isLeftOrUnavailableDialogEntity(entity)) continue;
          seenIds.add(chatId);
          const topMsg =
            rawDialog.topMessage > 0
              ? msgByKey.get(`${chatId}:${rawDialog.topMessage}`)
              : undefined;
          const isChan =
            entity instanceof Api.Channel || entity instanceof Api.ChannelForbidden;
          const isGrp =
            entity instanceof Api.Chat ||
            entity instanceof Api.ChatForbidden ||
            (entity instanceof Api.Channel && Boolean(entity.megagroup));
          results.push(
            this.mapRawDialogToChatDialog({
              id: chatId,
              entity,
              isGroupHint: isGrp,
              isChannelHint: isChan && !isGrp,
              isUserHint: entity instanceof Api.User,
              message: topMsg,
              dialogObj: rawDialog,
              folderId: rawDialog.folderId ?? 0,
              pinnedHint: Boolean(rawDialog.pinned),
              unreadCount: rawDialog.unreadCount || 0,
              unreadMentionsCount: rawDialog.unreadMentionsCount ?? 0,
              nowSec,
            })
          );
        }
      } catch {
        // Ignore a failing batch without breaking the rest of the dialog list
      }
    }

    return results;
  }

  public async globalSearch(q: string): Promise<ChatDialog[]> {
    if (!this.client) return [];
    const query = q.trim();
    if (query.length < 3) return [];

    try {
      const res = await this.client.invoke(
        new Api.contacts.Search({q: query, limit: 20})
      );
      const myId = this.me?.id;
      const seen = new Set<string>();
      const results: ChatDialog[] = [];

      const pushDialog = (dialog: ChatDialog, entity: unknown) => {
        if (!dialog.id || seen.has(dialog.id)) return;
        seen.add(dialog.id);
        this.registerEntities([{id: dialog.id, entity}]);
        results.push(dialog);
      };

      for (const chat of res.chats ?? []) {
        if (chat instanceof Api.Channel) {
          const id = `-100${chat.id.toString()}`;
          const isGroup = Boolean(chat.megagroup);
          const metaParts: string[] = [];
          if (chat.username) metaParts.push(`@${chat.username}`);
          if (typeof chat.participantsCount === 'number') {
            metaParts.push(
              `${chat.participantsCount.toLocaleString('ru-RU')} ${isGroup ? 'уч.' : 'подп.'}`
            );
          }
          pushDialog(
            {
              id,
              peerKey: `channel:${chat.id.toString()}`,
              title: chat.title || 'Без названия',
              username: chat.username || undefined,
              isUser: false,
              isContact: false,
              isBot: false,
              isGroup,
              isChannel: !isGroup,
              isSaved: false,
              isArchived: false,
              isMuted: false,
              unreadMark: false,
              unreadCount: 0,
              lastMessageText:
                metaParts.join(' · ') || (isGroup ? 'Публичная группа' : 'Публичный канал'),
              lastMessageDate: 0,
              lastMessageOut: false,
              participantsCount:
                typeof chat.participantsCount === 'number'
                  ? chat.participantsCount
                  : undefined,
              isGlobalResult: true,
              isLeft: Boolean(chat.left),
              entity: chat,
            },
            chat
          );
        } else if (chat instanceof Api.Chat) {
          const id = `-${chat.id.toString()}`;
          pushDialog(
            {
              id,
              peerKey: `chat:${chat.id.toString()}`,
              title: chat.title || 'Группа',
              isUser: false,
              isContact: false,
              isBot: false,
              isGroup: true,
              isChannel: false,
              isSaved: false,
              isArchived: false,
              isMuted: false,
              unreadMark: false,
              unreadCount: 0,
              lastMessageText:
                typeof chat.participantsCount === 'number'
                  ? `${chat.participantsCount.toLocaleString('ru-RU')} уч.`
                  : 'Группа',
              lastMessageDate: 0,
              lastMessageOut: false,
              participantsCount:
                typeof chat.participantsCount === 'number'
                  ? chat.participantsCount
                  : undefined,
              isGlobalResult: true,
              isLeft: Boolean(chat.left),
              entity: chat,
            },
            chat
          );
        }
      }

      for (const user of res.users ?? []) {
        if (!(user instanceof Api.User)) continue;
        const id = user.id.toString();
        const isSaved = Boolean(myId && id === myId) || Boolean(user.self);
        const title = isSaved
          ? 'Избранное'
          : [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
            user.username ||
            'Пользователь';
        const parsedStatus = parseUserStatus(user);
        pushDialog(
          {
            id,
            peerKey: `user:${id}`,
            title,
            username: user.username || undefined,
            isUser: !Boolean(user.bot),
            isContact: Boolean(user.contact),
            isBot: Boolean(user.bot),
            isGroup: false,
            isChannel: false,
            isSaved,
            isArchived: false,
            isMuted: false,
            unreadMark: false,
            unreadCount: 0,
            lastMessageText: user.username
              ? `@${user.username}${user.bot ? ' · бот' : ''}`
              : user.bot
                ? 'Бот'
                : 'Пользователь',
            lastMessageDate: 0,
            lastMessageOut: false,
            online: parsedStatus.isOnline,
            isOnline: parsedStatus.isOnline,
            statusText: parsedStatus.statusText,
            wasOnline: parsedStatus.wasOnline,
            isGlobalResult: true,
            isLeft: false,
            entity: user,
          },
          user
        );
      }

      return results;
    } catch (err: unknown) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  public async openChatByUsername(username: string): Promise<ChatDialog | null> {
    const clean = username.trim().replace(/^@+/, '');
    if (!clean || !/^[a-zA-Z0-9_]{3,32}$/.test(clean)) return null;
    if (!this.client) return null;

    await this.ensureConnected();

    try {
      const resolved = await this.client.invoke(
        new Api.contacts.ResolveUsername({ username: clean })
      );
      const myId = this.me?.id;
      const peer = resolved.peer;

      if (peer instanceof Api.PeerChannel) {
        const targetId = peer.channelId.toString();
        const chat = (resolved.chats ?? []).find(
          (c): c is Api.Channel =>
            c instanceof Api.Channel && c.id.toString() === targetId
        );
        if (chat) {
          const id = `-100${chat.id.toString()}`;
          this.entityMap.set(id, chat);
          const isGroup = Boolean(chat.megagroup || chat.gigagroup);
          const metaParts: string[] = [];
          if (chat.username) metaParts.push(`@${chat.username}`);
          if (typeof chat.participantsCount === 'number' && chat.participantsCount > 0) {
            metaParts.push(
              `${chat.participantsCount.toLocaleString('ru-RU')} ${isGroup ? 'уч.' : 'подп.'}`
            );
          }
          return {
            id,
            peerKey: `channel:${chat.id.toString()}`,
            title: chat.title || 'Без названия',
            username: chat.username || undefined,
            isUser: false,
            isContact: false,
            isBot: false,
            isGroup,
            isChannel: !isGroup,
            isSaved: false,
            isArchived: false,
            isMuted: false,
            unreadMark: false,
            unreadCount: 0,
            lastMessageText:
              metaParts.join(' · ') || (isGroup ? 'Публичная группа' : 'Публичный канал'),
            lastMessageDate: 0,
            lastMessageOut: false,
            participantsCount:
              typeof chat.participantsCount === 'number'
                ? chat.participantsCount
                : undefined,
            isGlobalResult: true,
            isLeft: Boolean(chat.left),
            entity: chat,
          };
        }
      }

      if (peer instanceof Api.PeerChat) {
        const targetId = peer.chatId.toString();
        const chat = (resolved.chats ?? []).find(
          (c): c is Api.Chat =>
            c instanceof Api.Chat && c.id.toString() === targetId
        );
        if (chat) {
          const id = `-${chat.id.toString()}`;
          this.entityMap.set(id, chat);
          return {
            id,
            peerKey: `chat:${chat.id.toString()}`,
            title: chat.title || 'Группа',
            isUser: false,
            isContact: false,
            isBot: false,
            isGroup: true,
            isChannel: false,
            isSaved: false,
            isArchived: false,
            isMuted: false,
            unreadMark: false,
            unreadCount: 0,
            lastMessageText:
              typeof chat.participantsCount === 'number'
                ? `${chat.participantsCount.toLocaleString('ru-RU')} уч.`
                : 'Группа',
            lastMessageDate: 0,
            lastMessageOut: false,
            participantsCount:
              typeof chat.participantsCount === 'number'
                ? chat.participantsCount
                : undefined,
            isGlobalResult: true,
            isLeft: Boolean(chat.left),
            entity: chat,
          };
        }
      }

      if (peer instanceof Api.PeerUser) {
        const targetId = peer.userId.toString();
        const user = (resolved.users ?? []).find(
          (u): u is Api.User =>
            u instanceof Api.User && u.id.toString() === targetId
        );
        if (user) {
          const id = user.id.toString();
          this.entityMap.set(id, user);
          const isSaved = Boolean(myId && id === myId) || Boolean(user.self);
          const title = isSaved
            ? 'Избранное'
            : [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
              user.username ||
              'Пользователь';
          const parsedStatus = parseUserStatus(user);
          return {
            id,
            peerKey: `user:${id}`,
            title,
            username: user.username || undefined,
            isUser: !Boolean(user.bot),
            isContact: Boolean(user.contact),
            isBot: Boolean(user.bot),
            isGroup: false,
            isChannel: false,
            isSaved,
            isArchived: false,
            isMuted: false,
            unreadMark: false,
            unreadCount: 0,
            lastMessageText: user.username
              ? `@${user.username}${user.bot ? ' · бот' : ''}`
              : user.bot
                ? 'Бот'
                : 'Пользователь',
            lastMessageDate: 0,
            lastMessageOut: false,
            online: parsedStatus.isOnline,
            isOnline: parsedStatus.isOnline,
            statusText: parsedStatus.statusText,
            wasOnline: parsedStatus.wasOnline,
            isGlobalResult: true,
            isLeft: false,
            entity: user,
          };
        }
      }

      return null;
    } catch (err: unknown) {
      const raw = extractErrorMessage(err);
      if (
        raw.includes('USERNAME_NOT_OCCUPIED') ||
        raw.includes('USERNAME_INVALID') ||
        raw.includes('CHANNEL_INVALID')
      ) {
        return null;
      }
      throw new Error(humanizeTelegramError(raw));
    }
  }

  public registerResolvedUser(user: Api.User): ChatDialog {
    const id = user.id.toString();
    this.entityMap.set(id, user);
    const myId = this.me?.id;
    const isSaved = Boolean(myId && id === myId) || Boolean(user.self);
    const title = isSaved
      ? 'Избранное'
      : [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
        user.username ||
        'Пользователь';
    const parsedStatus = parseUserStatus(user);
    return {
      id,
      peerKey: `user:${id}`,
      title,
      username: user.username || undefined,
      isUser: !Boolean(user.bot),
      isContact: Boolean(user.contact),
      isBot: Boolean(user.bot),
      isGroup: false,
      isChannel: false,
      isSaved,
      isArchived: false,
      isMuted: false,
      unreadMark: false,
      unreadCount: 0,
      lastMessageText: user.username
        ? `@${user.username}${user.bot ? ' · бот' : ''}`
        : user.bot
          ? 'Бот'
          : 'Пользователь',
      lastMessageDate: 0,
      lastMessageOut: false,
      online: parsedStatus.isOnline,
      isOnline: parsedStatus.isOnline,
      statusText: parsedStatus.statusText,
      wasOnline: parsedStatus.wasOnline,
      isGlobalResult: true,
      isLeft: false,
      entity: user,
    };
  }

  public registerResolvedEntity(entity: unknown): ChatDialog | null {
    if (entity instanceof Api.User) {
      return this.registerResolvedUser(entity);
    }
    if (entity instanceof Api.Channel) {
      const id = `-100${entity.id.toString()}`;
      this.entityMap.set(id, entity);
      const isGroup = Boolean(entity.megagroup || entity.gigagroup);
      const metaParts: string[] = [];
      if (entity.username) metaParts.push(`@${entity.username}`);
      if (typeof entity.participantsCount === 'number' && entity.participantsCount > 0) {
        metaParts.push(
          `${entity.participantsCount.toLocaleString('ru-RU')} ${isGroup ? 'уч.' : 'подп.'}`
        );
      }
      return {
        id,
        peerKey: `channel:${entity.id.toString()}`,
        title: entity.title || 'Без названия',
        username: entity.username || undefined,
        isUser: false,
        isContact: false,
        isBot: false,
        isGroup,
        isChannel: !isGroup,
        isSaved: false,
        isArchived: false,
        isMuted: false,
        unreadMark: false,
        unreadCount: 0,
        lastMessageText:
          metaParts.join(' · ') || (isGroup ? 'Группа' : 'Канал'),
        lastMessageDate: 0,
        lastMessageOut: false,
        participantsCount:
          typeof entity.participantsCount === 'number'
            ? entity.participantsCount
            : undefined,
        isGlobalResult: true,
        isLeft: Boolean(entity.left),
        entity,
      };
    }
    if (entity instanceof Api.Chat) {
      const id = `-${entity.id.toString()}`;
      this.entityMap.set(id, entity);
      return {
        id,
        peerKey: `chat:${entity.id.toString()}`,
        title: entity.title || 'Группа',
        isUser: false,
        isContact: false,
        isBot: false,
        isGroup: true,
        isChannel: false,
        isSaved: false,
        isArchived: false,
        isMuted: false,
        unreadMark: false,
        unreadCount: 0,
        lastMessageText:
          typeof entity.participantsCount === 'number'
            ? `${entity.participantsCount.toLocaleString('ru-RU')} уч.`
            : 'Группа',
        lastMessageDate: 0,
        lastMessageOut: false,
        participantsCount:
          typeof entity.participantsCount === 'number'
            ? entity.participantsCount
            : undefined,
        isGlobalResult: true,
        isLeft: Boolean(entity.left),
        entity,
      };
    }
    return null;
  }

  public async joinChannel(chatId: string): Promise<boolean> {
    if (!this.client) throw new Error('Клиент не подключён');
    const entity = this.resolvePeer(chatId);
    if (!(entity instanceof Api.Channel)) {
      return false;
    }
    try {
      const inputEntity = await this.client.getInputEntity(entity);
      const inputChannel: Api.TypeInputChannel =
        inputEntity instanceof Api.InputPeerChannel
          ? new Api.InputChannel({
              channelId: inputEntity.channelId,
              accessHash: inputEntity.accessHash,
            })
          : (() => {
              throw new Error('CHANNEL_INVALID');
            })();
      await this.client.invoke(
        new Api.channels.JoinChannel({
          channel: inputChannel,
        })
      );
      entity.left = false;
      this.entityMap.set(chatId, entity);
      return true;
    } catch (err: unknown) {
      const raw = extractErrorMessage(err);
      if (raw.includes('USER_ALREADY_PARTICIPANT')) {
        entity.left = false;
        this.entityMap.set(chatId, entity);
        return true;
      }
      throw new Error(humanizeTelegramError(raw));
    }
  }

  public async getDialogFilters(): Promise<AccountDialogFilter[]> {
    if (!this.client) return [];
    const result = await this.client.invoke(new Api.messages.GetDialogFilters());
    const rawFilters: Api.TypeDialogFilter[] =
      result instanceof Api.messages.DialogFilters && Array.isArray(result.filters)
        ? result.filters
        : Array.isArray(result)
          ? (result as Api.TypeDialogFilter[])
          : [];

    const myId = this.me?.id;
    const mapped: AccountDialogFilter[] = [];
    const nextFolderInputPeers = new Map<string, Api.TypeInputPeer>();

    const recordPeers = (peers: Api.TypeInputPeer[] | undefined) => {
      if (!Array.isArray(peers)) return;
      for (const p of peers) {
        const key = mapInputPeerToKey(p, myId);
        if (key && !nextFolderInputPeers.has(key)) {
          nextFolderInputPeers.set(key, p);
        }
      }
    };

    for (const f of rawFilters) {
      if (f instanceof Api.DialogFilter) {
        const title = extractFilterTitle(f.title);
        if (!title) continue;
        recordPeers(f.pinnedPeers);
        recordPeers(f.includePeers);
        mapped.push({
          id: f.id,
          title,
          emoticon: f.emoticon || undefined,
          color: typeof f.color === 'number' ? f.color : undefined,
          isChatlist: false,
          pinnedPeerKeys: mapInputPeersToKeys(f.pinnedPeers, myId),
          includePeerKeys: mapInputPeersToKeys(f.includePeers, myId),
          excludePeerKeys: mapInputPeersToKeys(f.excludePeers, myId),
          contacts: Boolean(f.contacts),
          nonContacts: Boolean(f.nonContacts),
          groups: Boolean(f.groups),
          broadcasts: Boolean(f.broadcasts),
          bots: Boolean(f.bots),
          excludeMuted: Boolean(f.excludeMuted),
          excludeRead: Boolean(f.excludeRead),
          excludeArchived: Boolean(f.excludeArchived),
        });
      } else if (f instanceof Api.DialogFilterChatlist) {
        const title = extractFilterTitle(f.title);
        if (!title) continue;
        recordPeers(f.pinnedPeers);
        recordPeers(f.includePeers);
        mapped.push({
          id: f.id,
          title,
          emoticon: f.emoticon || undefined,
          color: typeof f.color === 'number' ? f.color : undefined,
          isChatlist: true,
          pinnedPeerKeys: mapInputPeersToKeys(f.pinnedPeers, myId),
          includePeerKeys: mapInputPeersToKeys(f.includePeers, myId),
          excludePeerKeys: [],
          contacts: false,
          nonContacts: false,
          groups: false,
          broadcasts: false,
          bots: false,
          excludeMuted: false,
          excludeRead: false,
          excludeArchived: false,
        });
      }
    }

    this.folderInputPeers = nextFolderInputPeers;
    return mapped;
  }

  private async resolveInputPeerByPeerKey(
    peerKey: string
  ): Promise<Api.TypeInputPeer | null> {
    if (!this.client || !peerKey) return null;
    const cached = this.folderInputPeers.get(peerKey);
    if (cached) return cached;

    const myId = this.me?.id;
    const [kind, rawId] = peerKey.split(':');
    if (!rawId) return null;
    if (kind === 'user' && (rawId === 'me' || (myId && rawId === myId))) {
      return new Api.InputPeerSelf();
    }

    const chatId =
      kind === 'channel'
        ? `-100${rawId}`
        : kind === 'chat'
          ? `-${rawId}`
          : rawId;
    try {
      const resolved = await this.resolveHistoryInputPeer(chatId);
      if (resolved) {
        this.folderInputPeers.set(peerKey, resolved);
      }
      return resolved;
    } catch {
      return null;
    }
  }

  private async resolveInputPeersList(
    peerKeys: string[]
  ): Promise<Api.TypeInputPeer[]> {
    const out: Api.TypeInputPeer[] = [];
    const seen = new Set<string>();
    for (const key of peerKeys) {
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const input = await this.resolveInputPeerByPeerKey(key);
      if (input) out.push(input);
    }
    return out;
  }

  public async saveDialogFilter(filter: AccountDialogFilter): Promise<boolean> {
    if (!this.client) throw new Error('Клиент не подключён');
    await this.ensureConnected();

    const cleanTitle = filter.title.replace(/\s+/g, ' ').trim().slice(0, 12);
    if (!cleanTitle) {
      throw new Error('Введите название папки');
    }

    const [pinnedPeers, includePeers, excludePeers] = await Promise.all([
      this.resolveInputPeersList(filter.pinnedPeerKeys),
      this.resolveInputPeersList(filter.includePeerKeys),
      this.resolveInputPeersList(filter.excludePeerKeys),
    ]);

    const hasInclusion =
      filter.contacts ||
      filter.nonContacts ||
      filter.groups ||
      filter.broadcasts ||
      filter.bots ||
      pinnedPeers.length > 0 ||
      includePeers.length > 0;
    if (!hasInclusion) {
      throw new Error('Выберите хотя бы один тип чатов или отдельный чат');
    }

    const id = Math.max(2, Math.min(255, Math.floor(filter.id)));
    const dialogFilter = new Api.DialogFilter({
      id,
      title: new Api.TextWithEntities({text: cleanTitle, entities: []}),
      emoticon: filter.emoticon?.trim() || undefined,
      color: typeof filter.color === 'number' ? filter.color : undefined,
      contacts: Boolean(filter.contacts),
      nonContacts: Boolean(filter.nonContacts),
      groups: Boolean(filter.groups),
      broadcasts: Boolean(filter.broadcasts),
      bots: Boolean(filter.bots),
      excludeMuted: Boolean(filter.excludeMuted),
      excludeRead: Boolean(filter.excludeRead),
      excludeArchived: Boolean(filter.excludeArchived),
      pinnedPeers,
      includePeers,
      excludePeers,
    });

    try {
      await this.client.invoke(
        new Api.messages.UpdateDialogFilter({
          id,
          filter: dialogFilter,
        })
      );
      return true;
    } catch (err: unknown) {
      const msg = extractErrorMessage(err);
      if (msg.includes('DIALOG_FILTERS_TOO_MUCH')) {
        throw new Error('Достигнут лимит папок Telegram');
      }
      if (msg.includes('FILTER_INCLUDE_EMPTY')) {
        throw new Error('Выберите хотя бы один тип чатов или отдельный чат');
      }
      if (msg.includes('FILTER_TITLE_EMPTY')) {
        throw new Error('Введите название папки');
      }
      throw new Error(humanizeTelegramError(msg));
    }
  }

  public async deleteDialogFilter(
    filterId: number,
    isChatlist = false
  ): Promise<boolean> {
    if (!this.client) throw new Error('Клиент не подключён');
    await this.ensureConnected();
    try {
      await this.client.invoke(
        new Api.messages.UpdateDialogFilter({
          id: filterId,
        })
      );
      return true;
    } catch (err: unknown) {
      if (isChatlist) {
        try {
          await this.client.invoke(
            new Api.chatlists.LeaveChatlist({
              chatlist: new Api.InputChatlistDialogFilter({filterId}),
              peers: [],
            })
          );
          return true;
        } catch {
          // fall through to humanized error below
        }
      }
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  public async reorderDialogFilters(orderedIds: number[]): Promise<boolean> {
    if (!this.client) throw new Error('Клиент не подключён');
    await this.ensureConnected();
    try {
      await this.client.invoke(
        new Api.messages.UpdateDialogFiltersOrder({
          order: orderedIds,
        })
      );
      return true;
    } catch (err: unknown) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  private async resolveHistoryInputPeer(chatId: string): Promise<Api.TypeInputPeer> {
    if (!this.client) throw new Error('Клиент не подключён');
    const isSelf = chatId === 'me' || Boolean(this.me?.id && chatId === this.me.id);
    if (isSelf) return new Api.InputPeerSelf();
    const peer = this.resolvePeer(chatId);
    try {
      return await this.client.getInputEntity(
        peer as Parameters<TelegramClient['getInputEntity']>[0]
      );
    } catch {
      const cleaned = chatId.trim();
      if (/^-?\d+$/.test(cleaned)) {
        try {
          return await this.client.getInputEntity(
            bigInt(cleaned) as Parameters<TelegramClient['getInputEntity']>[0]
          );
        } catch {
          const entity = await this.client.getEntity(bigInt(cleaned) as never);
          return await this.client.getInputEntity(entity as never);
        }
      }
      throw new Error('Не удалось определить чат для загрузки истории');
    }
  }

  private isDefinitelyCompleteMessages(
    res: unknown,
    rawMsgsLength: number,
    limit: number
  ): boolean {
    if (!res || typeof res !== 'object') return false;
    const isMessagesClass =
      res instanceof Api.messages.Messages ||
      (res as {className?: string}).className === 'messages.Messages';
    return isMessagesClass && rawMsgsLength < limit;
  }

  private cacheHistoryEntities(res: unknown): void {
    if (!res || typeof res !== 'object') return;
    const obj = res as {users?: unknown[]; chats?: unknown[]};
    const entries: Array<{id: string; entity: unknown}> = [];
    if (Array.isArray(obj.users)) {
      for (const u of obj.users) {
        if (u && typeof u === 'object' && 'id' in u && (u as {id?: unknown}).id != null) {
          const uid = (u as {id: {toString: () => string}}).id.toString();
          if (uid) entries.push({id: uid, entity: u});
        }
      }
    }
    if (Array.isArray(obj.chats)) {
      for (const c of obj.chats) {
        if (c && typeof c === 'object' && 'id' in c && (c as {id?: unknown}).id != null) {
          const rawId = (c as {id: {toString: () => string}}).id.toString();
          if (!rawId) continue;
          const isChannel =
            c instanceof Api.Channel ||
            (c as {className?: string}).className === 'Channel';
          const key = isChannel
            ? rawId.startsWith('-100')
              ? rawId
              : `-100${rawId}`
            : rawId.startsWith('-')
              ? rawId
              : `-${rawId}`;
          entries.push({id: key, entity: c});
        }
      }
    }
    if (entries.length > 0) {
      this.registerEntities(entries);
    }
  }

  public async getLatestMessagesWithMeta(
    chatId: string,
    limit = 100,
    readOutboxMaxId = 0
  ): Promise<{
    messages: ChatMessage[];
    hasMoreOlder: boolean;
    rawMinId: number | null;
    rawMaxId: number | null;
    totalCount: number | null;
  }> {
    if (!this.client) throw new Error('Клиент не подключён');
    await this.ensureConnected();
    const inputPeer = await this.resolveHistoryInputPeer(chatId);
    let res: Api.messages.TypeMessages;
    try {
      res = await this.client.invoke(
        new Api.messages.GetHistory({
          peer: inputPeer,
          offsetId: 0,
          offsetDate: 0,
          addOffset: 0,
          limit,
          maxId: 0,
          minId: 0,
          hash: bigInt.zero,
        })
      );
    } catch (err) {
      console.warn('[MTProto History] getLatestMessagesWithMeta failed:', chatId, err);
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
    this.cacheHistoryEntities(res);
    const rawMsgs =
      'messages' in res && Array.isArray(res.messages) ? res.messages : [];
    const isCompleteMessages = this.isDefinitelyCompleteMessages(
      res,
      rawMsgs.length,
      limit
    );
    const totalCount =
      'count' in res && typeof res.count === 'number'
        ? res.count
        : isCompleteMessages
          ? rawMsgs.length
          : null;

    let rawMinId: number | null = null;
    let rawMaxId: number | null = null;
    const mappedList: ChatMessage[] = [];
    for (const m of rawMsgs) {
      if (!m || typeof (m as {id?: unknown}).id !== 'number') continue;
      const id = (m as {id: number}).id;
      if (id > 0) {
        if (rawMinId === null || id < rawMinId) rawMinId = id;
        if (rawMaxId === null || id > rawMaxId) rawMaxId = id;
      }
      const mapped = this.mapGramMessage(m as Api.Message, chatId, readOutboxMaxId);
      if (mapped) mappedList.push(mapped);
    }

    // Do NOT trust res.count for stopping pagination — Telegram can mark it inexact
    // or report counts skewed by deleted/service messages. Stop only on an explicit
    // complete messages.Messages response (< limit) or when we hit message ID 1.
    const hasMoreOlder =
      !isCompleteMessages &&
      rawMsgs.length > 0 &&
      rawMinId !== null &&
      rawMinId > 1;

    return {
      messages: mappedList.sort((a, b) => a.date - b.date || a.id - b.id),
      hasMoreOlder,
      rawMinId,
      rawMaxId,
      totalCount,
    };
  }

  public async getMessages(
    chatId: string,
    limit = 100,
    readOutboxMaxId = 0
  ): Promise<ChatMessage[]> {
    const res = await this.getLatestMessagesWithMeta(chatId, limit, readOutboxMaxId);
    return res.messages;
  }

  public async getOlderMessages(
    chatId: string,
    offsetId: number,
    limit = 100,
    readOutboxMaxId = 0
  ): Promise<{messages: ChatMessage[]; hasMore: boolean; rawMinId: number | null; totalCount: number | null}> {
    if (!this.client || offsetId <= 0) {
      return {messages: [], hasMore: false, rawMinId: null, totalCount: null};
    }
    await this.ensureConnected();
    let inputPeer = await this.resolveHistoryInputPeer(chatId);

    let cursor = offsetId;
    let totalCount: number | null = null;
    let finalRawMinId: number | null = null;
    let hasMore = false;
    const byId = new Map<number, ChatMessage>();

    // Step past up to 5 consecutive pages if a chunk contained only empty/hidden/signal messages
    for (let attempt = 0; attempt < 5; attempt++) {
      let res: Api.messages.TypeMessages;
      try {
        res = await this.client.invoke(
          new Api.messages.GetHistory({
            peer: inputPeer,
            offsetId: cursor,
            offsetDate: 0,
            addOffset: 0,
            limit,
            maxId: 0,
            minId: 0,
            hash: bigInt.zero,
          })
        );
      } catch (err) {
        const rawErr = extractErrorMessage(err);
        if (attempt === 0 && /PEER_ID_INVALID|CHANNEL_INVALID|INPUT_USER_DEACTIVATED/i.test(rawErr)) {
          try {
            inputPeer = await this.resolveHistoryInputPeer(chatId);
            res = await this.client.invoke(
              new Api.messages.GetHistory({
                peer: inputPeer,
                offsetId: cursor,
                offsetDate: 0,
                addOffset: 0,
                limit,
                maxId: 0,
                minId: 0,
                hash: bigInt.zero,
              })
            );
          } catch (retryErr) {
            console.warn('[MTProto History] getOlderMessages retry failed:', chatId, cursor, retryErr);
            throw new Error(humanizeTelegramError(extractErrorMessage(retryErr)));
          }
        } else {
          // If we already gathered messages on an earlier attempt inside the loop, return them safely
          if (byId.size > 0) {
            hasMore = finalRawMinId !== null && finalRawMinId > 1;
            break;
          }
          console.warn('[MTProto History] getOlderMessages failed:', chatId, cursor, err);
          throw new Error(humanizeTelegramError(rawErr));
        }
      }

      this.cacheHistoryEntities(res);
      const rawMsgs =
        'messages' in res && Array.isArray(res.messages) ? res.messages : [];
      const isCompleteMessages = this.isDefinitelyCompleteMessages(
        res,
        rawMsgs.length,
        limit
      );
      if (totalCount === null) {
        totalCount =
          'count' in res && typeof res.count === 'number'
            ? res.count
            : isCompleteMessages
              ? rawMsgs.length
              : null;
      }

      let pageMinId: number | null = null;
      for (const m of rawMsgs) {
        if (!m || typeof (m as {id?: unknown}).id !== 'number') continue;
        const id = (m as {id: number}).id;
        if (id <= 0 || id >= cursor) continue;
        if (pageMinId === null || id < pageMinId) pageMinId = id;
        const mapped = this.mapGramMessage(m as Api.Message, chatId, readOutboxMaxId);
        if (mapped && !byId.has(mapped.id)) {
          byId.set(mapped.id, mapped);
        }
      }

      hasMore =
        !isCompleteMessages &&
        rawMsgs.length > 0 &&
        pageMinId !== null &&
        pageMinId < cursor &&
        pageMinId > 1;

      if (pageMinId !== null) {
        finalRawMinId = pageMinId;
        cursor = pageMinId;
      }
      if (byId.size > 0 || !hasMore || pageMinId === null) {
        break;
      }
    }

    return {
      messages: Array.from(byId.values()).sort((a, b) => a.date - b.date || a.id - b.id),
      hasMore,
      rawMinId: finalRawMinId,
      totalCount,
    };
  }

  /**
   * Fetches all messages from a chat (for export), paging backward from the latest
   * message until Telegram reports history is complete.
   */
  public async getAllChatMessagesForExport(
    chatId: string,
    onProgress?: (loadedCount: number) => void
  ): Promise<ChatMessage[]> {
    if (!this.client || !chatId) return [];
    await this.ensureConnected();

    const byId = new Map<number, ChatMessage>();
    const PAGE_SIZE = 100;

    const firstPage = await this.getLatestMessagesWithMeta(chatId, PAGE_SIZE);
    for (const m of firstPage.messages) {
      byId.set(m.id, m);
    }
    onProgress?.(byId.size);

    let cursor = firstPage.rawMinId ?? (firstPage.messages[0]?.id ?? 0);
    let hasMore = firstPage.hasMoreOlder;

    while (hasMore && cursor > 1) {
      let page: {
        messages: ChatMessage[];
        hasMore: boolean;
        rawMinId: number | null;
        totalCount: number | null;
      };
      try {
        page = await this.getOlderMessages(chatId, cursor, PAGE_SIZE);
      } catch (err) {
        const msg = extractErrorMessage(err);
        const flood = /FLOOD_WAIT_(\d+)/i.exec(msg);
        if (flood) {
          const waitSec = Math.min(Number(flood[1]) + 1, 20);
          await new Promise<void>((r) => window.setTimeout(r, waitSec * 1000));
          continue;
        }
        throw err;
      }

      for (const m of page.messages) {
        if (!byId.has(m.id)) {
          byId.set(m.id, m);
        }
      }
      onProgress?.(byId.size);

      const nextCursor = page.rawMinId ?? (page.messages[0]?.id ?? 0);
      if (!page.hasMore || nextCursor <= 1 || nextCursor >= cursor) {
        break;
      }
      cursor = nextCursor;
      await new Promise<void>((r) => window.setTimeout(r, 60));
    }

    return Array.from(byId.values()).sort((a, b) => a.date - b.date || a.id - b.id);
  }

  /**
   * High-speed raw MTProto history exporter for large chats (e.g. 20k+ messages).
   * Fetches lightweight export records directly via GetHistory with adaptive
   * parallel addOffset waves, AbortSignal support, and instant partial snapshots.
   */
  public async exportChatHistoryFast(
    chatId: string,
    options?: {
      signal?: AbortSignal;
      onProgress?: (progress: {
        loadedCount: number;
        totalCount: number | null;
        oldestDate: number | null;
        newestDate: number | null;
        floodWaitSec: number | null;
        getSnapshot: () => ChatExportItem[];
      }) => void;
    }
  ): Promise<{
    items: ChatExportItem[];
    totalCount: number | null;
    isPartial: boolean;
  }> {
    if (!this.client || !chatId) {
      return {items: [], totalCount: 0, isPartial: false};
    }
    await this.ensureConnected();
    const inputPeer = await this.resolveHistoryInputPeer(chatId);
    const signal = options?.signal;
    const byId = new Map<number, ChatExportItem>();
    const userLabels = new Map<string, string>();
    const chatLabels = new Map<string, string>();
    let totalCount: number | null = null;
    let oldestDate: number | null = null;
    let newestDate: number | null = null;
    let lastEmitTs = 0;

    const getSnapshot = (): ChatExportItem[] => Array.from(byId.values());

    const emitProgress = (floodWaitSec: number | null, force = false) => {
      if (!options?.onProgress) return;
      const now = Date.now();
      if (!force && floodWaitSec === null && now - lastEmitTs < 120) return;
      lastEmitTs = now;
      options.onProgress({
        loadedCount: byId.size,
        totalCount,
        oldestDate,
        newestDate,
        floodWaitSec,
        getSnapshot,
      });
    };

    const sleepAbortable = async (ms: number): Promise<void> => {
      const end = Date.now() + ms;
      while (Date.now() < end && !signal?.aborted) {
        const remaining = end - Date.now();
        await new Promise<void>((r) => window.setTimeout(r, Math.min(250, remaining)));
      }
    };

    const collectEntities = (res: Api.messages.TypeMessages) => {
      if ('users' in res && Array.isArray(res.users)) {
        for (const u of res.users) {
          if (!u || !('id' in u) || u.id === undefined) continue;
          const uid = u.id.toString();
          const rec = u as {firstName?: string; lastName?: string; username?: string};
          const fullName = [rec.firstName, rec.lastName].filter(Boolean).join(' ').trim();
          const uname = (rec.username || '').trim().replace(/^@+/, '');
          const label =
            fullName && uname
              ? `${fullName} (@${uname})`
              : uname
                ? `@${uname}`
                : fullName;
          if (label) userLabels.set(uid, label);
        }
      }
      if ('chats' in res && Array.isArray(res.chats)) {
        for (const c of res.chats) {
          if (!c || !('id' in c) || c.id === undefined) continue;
          const cid = c.id.toString();
          const rec = c as {title?: string; username?: string};
          const title = (rec.title || '').trim();
          const uname = (rec.username || '').trim().replace(/^@+/, '');
          const label =
            title && uname ? `${title} (@${uname})` : uname ? `@${uname}` : title;
          if (label) chatLabels.set(cid, label);
        }
      }
    };

    const extractMediaLabel = (media: unknown): string => {
      if (!media || typeof media !== 'object') return '';
      const m = media as {
        className?: string;
        document?: {
          attributes?: Array<{
            className?: string;
            voice?: boolean;
            title?: string;
            performer?: string;
            fileName?: string;
            roundMessage?: boolean;
          }>;
        };
        geo?: {lat?: number; long?: number};
        title?: string;
        address?: string;
        poll?: {question?: {text?: string} | string};
        firstName?: string;
        lastName?: string;
        phoneNumber?: string;
        emoticon?: string;
        value?: number;
        webpage?: {url?: string};
        starsAmount?: {toString?: () => string} | number;
      };
      switch (m.className) {
        case 'MessageMediaPhoto':
          return '[Фото]';
        case 'MessageMediaGeo':
        case 'MessageMediaGeoLive': {
          const lat = typeof m.geo?.lat === 'number' ? m.geo.lat.toFixed(5) : '';
          const lng = typeof m.geo?.long === 'number' ? m.geo.long.toFixed(5) : '';
          return lat && lng ? `[Геолокация: ${lat}, ${lng}]` : '[Геолокация]';
        }
        case 'MessageMediaVenue':
          return `[Место: ${m.title || ''}${m.address ? ` — ${m.address}` : ''}]`;
        case 'MessageMediaPoll': {
          const q =
            typeof m.poll?.question === 'string'
              ? m.poll.question
              : m.poll?.question?.text || '';
          return q ? `[Опрос: ${q}]` : '[Опрос]';
        }
        case 'MessageMediaContact':
          return `[Контакт: ${[m.firstName, m.lastName].filter(Boolean).join(' ')}${m.phoneNumber ? ` (${m.phoneNumber})` : ''}]`;
        case 'MessageMediaDice':
          return `[Бросок ${m.emoticon || ''}${typeof m.value === 'number' ? `: ${m.value}` : ''}]`;
        case 'MessageMediaStory':
          return '[История]';
        case 'MessageMediaWebPage':
          return m.webpage?.url ? `[Ссылка: ${m.webpage.url}]` : '';
        case 'MessageMediaInvoice':
          return m.title ? `[Счёт: ${m.title}]` : '[Счёт]';
        case 'MessageMediaGame':
          return m.title ? `[Игра: ${m.title}]` : '[Игра]';
        case 'MessageMediaPaidMedia':
          return '[Платный контент]';
        case 'MessageMediaGiveaway':
          return '[Розыгрыш]';
        case 'MessageMediaGiveawayResults':
          return '[Результаты розыгрыша]';
        case 'MessageMediaDocument': {
          const attrs = Array.isArray(m.document?.attributes) ? m.document.attributes : [];
          let fileName = '';
          for (const a of attrs) {
            if (!a) continue;
            if (a.className === 'DocumentAttributeSticker') return '[Стикер]';
            if (a.className === 'DocumentAttributeAudio') {
              if (a.voice) return '[Голосовое сообщение]';
              const label =
                [a.performer, a.title].filter(Boolean).join(' — ') || a.fileName || '';
              return label ? `[Аудио: ${label}]` : '[Аудио]';
            }
            if (a.className === 'DocumentAttributeVideo') {
              return a.roundMessage ? '[Видеосообщение]' : '[Видео]';
            }
            if (a.className === 'DocumentAttributeFilename' && a.fileName) {
              fileName = a.fileName;
            }
          }
          return fileName ? `[Файл: ${fileName}]` : '[Файл]';
        }
        default:
          return '';
      }
    };

    const ingestPage = (res: Api.messages.TypeMessages): {rawCount: number; minId: number} => {
      collectEntities(res);
      if ('count' in res && typeof res.count === 'number' && totalCount === null) {
        totalCount = res.count;
      }
      const rawMsgs =
        'messages' in res && Array.isArray(res.messages) ? res.messages : [];
      let minId = Number.POSITIVE_INFINITY;
      for (const raw of rawMsgs) {
        if (!raw || typeof (raw as {id?: unknown}).id !== 'number') continue;
        const msg = raw as {
          id: number;
          className?: string;
          date?: number;
          out?: boolean;
          message?: string;
          media?: unknown;
          fromId?: {userId?: {toString: () => string}; chatId?: {toString: () => string}; channelId?: {toString: () => string}};
          action?: {className?: string; title?: string};
        };
        if (msg.id > 0 && msg.id < minId) {
          minId = msg.id;
        }
        if (msg.className === 'MessageEmpty' || byId.has(msg.id)) continue;

        const date = typeof msg.date === 'number' && msg.date > 0 ? msg.date : 0;
        if (date > 0) {
          if (oldestDate === null || date < oldestDate) oldestDate = date;
          if (newestDate === null || date > newestDate) newestDate = date;
        }

        let senderLabel: string | undefined;
        if (msg.fromId?.userId) {
          senderLabel = userLabels.get(msg.fromId.userId.toString());
        } else if (msg.fromId?.chatId) {
          senderLabel = chatLabels.get(msg.fromId.chatId.toString());
        } else if (msg.fromId?.channelId) {
          senderLabel = chatLabels.get(msg.fromId.channelId.toString());
        }

        if (msg.className === 'MessageService') {
          const actionText = msg.action?.title
            ? msg.action.title
            : msg.action?.className
              ? msg.action.className.replace(/^MessageAction/, '')
              : 'Сервисное сообщение';
          byId.set(msg.id, {
            id: msg.id,
            date,
            out: Boolean(msg.out),
            senderLabel,
            text: actionText,
            isService: true,
          });
          continue;
        }

        const mediaLabel = extractMediaLabel(msg.media);
        byId.set(msg.id, {
          id: msg.id,
          date,
          out: Boolean(msg.out),
          senderLabel,
          text: typeof msg.message === 'string' ? msg.message : '',
          mediaLabel: mediaLabel || undefined,
        });
      }
      return {rawCount: rawMsgs.length, minId};
    };

    const fetchSlice = async (
      offsetId: number,
      addOffset: number,
      limit: number
    ): Promise<Api.messages.TypeMessages> => {
      if (!this.client) throw new Error('Клиент не подключён');
      return this.client.invoke(
        new Api.messages.GetHistory({
          peer: inputPeer,
          offsetId,
          offsetDate: 0,
          addOffset,
          limit,
          maxId: 0,
          minId: 0,
          hash: bigInt.zero,
        })
      );
    };

    const PAGE_SIZE = 100;
    // Initial anchored page (gives newest 100 messages + totalCount)
    let firstRes: Api.messages.TypeMessages;
    try {
      firstRes = await fetchSlice(0, 0, PAGE_SIZE);
    } catch (err) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
    const first = ingestPage(firstRes);
    emitProgress(null, true);

    if (
      first.rawCount < PAGE_SIZE ||
      !Number.isFinite(first.minId) ||
      first.minId <= 1 ||
      signal?.aborted
    ) {
      return {
        items: getSnapshot(),
        totalCount: totalCount ?? byId.size,
        isPartial: Boolean(signal?.aborted),
      };
    }

    let cursor = first.minId;
    let concurrency = 4;
    let cleanWaves = 0;
    let consecutiveErrors = 0;

    while (!signal?.aborted && cursor > 1) {
      const waveOffsets = Array.from({length: concurrency}, (_, i) => i * PAGE_SIZE);
      let waveResults: Array<{res?: Api.messages.TypeMessages; err?: unknown}>;

      try {
        waveResults = await Promise.all(
          waveOffsets.map(async (addOffset) => {
            try {
              const res = await fetchSlice(cursor, addOffset, PAGE_SIZE);
              return {res};
            } catch (err) {
              return {err};
            }
          })
        );
      } catch (err) {
        waveResults = [{err}];
      }

      if (signal?.aborted) break;

      let floodWaitSeconds = 0;
      let nonFloodError: unknown = null;
      let contiguousMinId = cursor;
      let contiguousOpen = true;
      let reachedStart = false;
      let okCount = 0;

      for (const entry of waveResults) {
        if (entry.err) {
          contiguousOpen = false;
          const msg = extractErrorMessage(entry.err);
          const flood = /FLOOD_WAIT_(\d+)/i.exec(msg);
          if (flood) {
            floodWaitSeconds = Math.max(floodWaitSeconds, Number(flood[1]) + 1);
          } else if (!nonFloodError) {
            nonFloodError = entry.err;
          }
          continue;
        }
        if (entry.res) {
          okCount += 1;
          const stats = ingestPage(entry.res);
          if (contiguousOpen) {
            if (Number.isFinite(stats.minId) && stats.minId < contiguousMinId) {
              contiguousMinId = stats.minId;
            }
            if (stats.rawCount < PAGE_SIZE) {
              reachedStart = true;
            }
          }
        }
      }

      if (okCount > 0) {
        consecutiveErrors = 0;
        emitProgress(null);
      }

      if (floodWaitSeconds > 0) {
        // Immediately back off concurrency to avoid further rate limits
        concurrency = 1;
        cleanWaves = 0;
        const cappedWait = Math.min(floodWaitSeconds, 30);
        for (let remaining = cappedWait; remaining > 0 && !signal?.aborted; remaining--) {
          emitProgress(remaining, true);
          await sleepAbortable(1000);
        }
        emitProgress(null, true);
        if (contiguousMinId < cursor) {
          cursor = contiguousMinId;
        }
        if (reachedStart) break;
        continue;
      }

      if (okCount === 0 && nonFloodError) {
        consecutiveErrors += 1;
        if (consecutiveErrors >= 3) {
          throw new Error(humanizeTelegramError(extractErrorMessage(nonFloodError)));
        }
        concurrency = 1;
        await sleepAbortable(500 * consecutiveErrors);
        continue;
      }

      if (!contiguousOpen && contiguousMinId < cursor) {
        // Partial wave: advance only past contiguous pages and retry failed tail safely
        cursor = contiguousMinId;
        concurrency = Math.max(1, concurrency - 1);
        cleanWaves = 0;
        continue;
      }

      if (
        reachedStart ||
        !Number.isFinite(contiguousMinId) ||
        contiguousMinId <= 1 ||
        contiguousMinId >= cursor
      ) {
        break;
      }

      cursor = contiguousMinId;
      // Gently ramp concurrency back up after clean waves
      if (concurrency < 4) {
        cleanWaves += 1;
        if (cleanWaves >= 4) {
          concurrency = Math.min(4, concurrency + 1);
          cleanWaves = 0;
        }
      }
    }

    emitProgress(null, true);
    const isPartial = Boolean(signal?.aborted);
    return {
      items: getSnapshot(),
      totalCount: isPartial ? totalCount : (totalCount ?? byId.size),
      isPartial,
    };
  }

  /**
   * Forward pagination (MTProto load_type = 1): fetches messages strictly NEWER than offsetId
   * in chronological order using negative addOffset = -limit so scrolling down from an old
   * message (e.g. April 20) steps sequentially through May, June, July... without jumping to today.
   */
  public async getNewerMessages(
    chatId: string,
    offsetId: number,
    limit = 100,
    readOutboxMaxId = 0,
    knownTopMessageId = 0
  ): Promise<{
    messages: ChatMessage[];
    hasMore: boolean;
    rawMaxId: number | null;
    totalCount: number | null;
  }> {
    if (!this.client || offsetId <= 0) {
      return {messages: [], hasMore: false, rawMaxId: null, totalCount: null};
    }
    await this.ensureConnected();
    let inputPeer = await this.resolveHistoryInputPeer(chatId);

    let cursor = offsetId;
    let totalCount: number | null = null;
    let finalRawMaxId: number | null = null;
    let hasMore = false;
    const byId = new Map<number, ChatMessage>();

    for (let attempt = 0; attempt < 5; attempt++) {
      let res: Api.messages.TypeMessages;
      try {
        res = await this.client.invoke(
          new Api.messages.GetHistory({
            peer: inputPeer,
            offsetId: cursor,
            offsetDate: 0,
            addOffset: -limit,
            limit,
            maxId: 0,
            minId: 0,
            hash: bigInt.zero,
          })
        );
      } catch (err) {
        const rawErr = extractErrorMessage(err);
        if (attempt === 0 && /PEER_ID_INVALID|CHANNEL_INVALID|INPUT_USER_DEACTIVATED/i.test(rawErr)) {
          try {
            inputPeer = await this.resolveHistoryInputPeer(chatId);
            res = await this.client.invoke(
              new Api.messages.GetHistory({
                peer: inputPeer,
                offsetId: cursor,
                offsetDate: 0,
                addOffset: -limit,
                limit,
                maxId: 0,
                minId: 0,
                hash: bigInt.zero,
              })
            );
          } catch (retryErr) {
            console.warn('[MTProto History] getNewerMessages retry failed:', chatId, cursor, retryErr);
            throw new Error(humanizeTelegramError(extractErrorMessage(retryErr)));
          }
        } else {
          if (byId.size > 0) {
            hasMore =
              knownTopMessageId <= 0 ||
              (finalRawMaxId !== null && finalRawMaxId < knownTopMessageId);
            break;
          }
          console.warn('[MTProto History] getNewerMessages failed:', chatId, cursor, err);
          throw new Error(humanizeTelegramError(rawErr));
        }
      }
      this.cacheHistoryEntities(res);
      const rawMsgs =
        'messages' in res && Array.isArray(res.messages) ? res.messages : [];
      const isCompleteMessages = this.isDefinitelyCompleteMessages(
        res,
        rawMsgs.length,
        limit
      );
      if (totalCount === null) {
        totalCount =
          'count' in res && typeof res.count === 'number'
            ? res.count
            : isCompleteMessages
              ? rawMsgs.length
              : null;
      }

      // In MTProto messages.getHistory with negative addOffset = -limit, the anchor
      // message (id === cursor) is normally included in the response as the oldest item.
      // Only a strictly older message (id < cursor) means Telegram clamped to the top of
      // history because fewer than `limit` newer messages remain.
      let pageMaxId: number | null = null;
      let sawStrictlyOlder = false;
      for (const m of rawMsgs) {
        if (!m || typeof (m as {id?: unknown}).id !== 'number') continue;
        const id = (m as {id: number}).id;
        if (id <= 0) continue;
        if (id === cursor) {
          continue;
        }
        if (id < cursor) {
          sawStrictlyOlder = true;
          continue;
        }
        if (pageMaxId === null || id > pageMaxId) pageMaxId = id;
        const mapped = this.mapGramMessage(m as Api.Message, chatId, readOutboxMaxId);
        if (mapped && !byId.has(mapped.id)) {
          byId.set(mapped.id, mapped);
        }
      }

      const reachedKnownTop =
        knownTopMessageId > 0 && pageMaxId !== null && pageMaxId >= knownTopMessageId;
      hasMore =
        !isCompleteMessages &&
        rawMsgs.length >= limit &&
        !sawStrictlyOlder &&
        pageMaxId !== null &&
        pageMaxId > cursor &&
        !reachedKnownTop;

      if (pageMaxId !== null) {
        finalRawMaxId = pageMaxId;
        cursor = pageMaxId;
      }
      if (byId.size > 0 || !hasMore || pageMaxId === null) {
        break;
      }
    }

    return {
      messages: Array.from(byId.values()).sort((a, b) => a.date - b.date || a.id - b.id),
      hasMore,
      rawMaxId: finalRawMaxId,
      totalCount,
    };
  }

  public async getChatTotalMessagesCount(chatId: string): Promise<number | null> {
    if (!this.client || !chatId) return null;
    try {
      await this.ensureConnected();
      const isSelf = chatId === 'me' || Boolean(this.me?.id && chatId === this.me.id);
      const inputPeer: Api.TypeInputPeer = isSelf
        ? new Api.InputPeerSelf()
        : await this.client.getInputEntity(
            this.resolvePeer(chatId) as Parameters<TelegramClient['getInputEntity']>[0]
          );
      const res = await this.client.invoke(
        new Api.messages.GetHistory({
          peer: inputPeer,
          offsetId: 0,
          offsetDate: 0,
          addOffset: 0,
          limit: 1,
          maxId: 0,
          minId: 0,
          hash: bigInt.zero,
        })
      );
      if (
        res instanceof Api.messages.MessagesSlice ||
        res instanceof Api.messages.ChannelMessages
      ) {
        return typeof res.count === 'number' ? res.count : null;
      }
      if (res instanceof Api.messages.Messages) {
        return Array.isArray(res.messages) ? res.messages.length : 0;
      }
      return null;
    } catch {
      return null;
    }
  }

  public async getMessagesByIds(
    chatId: string,
    msgIds: number[],
    readOutboxMaxId = 0
  ): Promise<ChatMessage[]> {
    if (!this.client || msgIds.length === 0) return [];
    await this.ensureConnected();
    try {
      const peer = this.resolvePeer(chatId);
      const msgs = await this.client.getMessages(peer as never, {ids: msgIds});
      const list: ChatMessage[] = [];
      for (const m of msgs) {
        if (!m || typeof m.id !== 'number') continue;
        const mapped = this.mapGramMessage(m as unknown as Api.Message, chatId, readOutboxMaxId);
        if (mapped) list.push(mapped);
      }
      return list;
    } catch {
      return [];
    }
  }

  public async getMessagesAroundIdWithMeta(
    chatId: string,
    targetMsgId: number,
    limit = 60,
    readOutboxMaxId = 0,
    knownTopMessageId = 0
  ): Promise<{
    messages: ChatMessage[];
    rawMinId: number | null;
    rawMaxId: number | null;
    hasMoreOlder: boolean;
    hasMoreNewer: boolean;
  }> {
    if (!this.client || targetMsgId <= 0) {
      return {
        messages: [],
        rawMinId: null,
        rawMaxId: null,
        hasMoreOlder: false,
        hasMoreNewer: false,
      };
    }
    await this.ensureConnected();
    try {
      const inputPeer = await this.resolveHistoryInputPeer(chatId);
      const half = Math.max(10, Math.floor(limit / 2));
      const res = await this.client.invoke(
        new Api.messages.GetHistory({
          peer: inputPeer,
          offsetId: targetMsgId,
          offsetDate: 0,
          addOffset: -half,
          limit,
          maxId: 0,
          minId: 0,
          hash: bigInt.zero,
        })
      );
      this.cacheHistoryEntities(res);
      const rawMsgs =
        'messages' in res && Array.isArray(res.messages) ? res.messages : [];
      let rawMinId: number | null = null;
      let rawMaxId: number | null = null;
      let newerThanTargetCount = 0;
      let olderOrEqualTargetCount = 0;
      const list: ChatMessage[] = [];
      for (const m of rawMsgs) {
        if (!m || typeof (m as {id?: unknown}).id !== 'number') continue;
        const id = (m as {id: number}).id;
        if (rawMinId === null || id < rawMinId) rawMinId = id;
        if (rawMaxId === null || id > rawMaxId) rawMaxId = id;
        if (id > targetMsgId) newerThanTargetCount++;
        else olderOrEqualTargetCount++;
        const mapped = this.mapGramMessage(m as Api.Message, chatId, readOutboxMaxId);
        if (mapped) list.push(mapped);
      }
      if (!list.some((m) => m.id === targetMsgId)) {
        const exact = await this.getMessagesByIds(chatId, [targetMsgId], readOutboxMaxId);
        for (const em of exact) {
          if (rawMinId === null || em.id < rawMinId) rawMinId = em.id;
          if (rawMaxId === null || em.id > rawMaxId) rawMaxId = em.id;
          list.push(em);
        }
      }
      const isCompleteMessages = this.isDefinitelyCompleteMessages(
        res,
        rawMsgs.length,
        limit
      );
      const reachedKnownTop =
        knownTopMessageId > 0 && rawMaxId !== null && rawMaxId >= knownTopMessageId;
      // When addOffset = -half returns fewer than `half` strictly newer messages, we already reached the top.
      // Otherwise (full newer half returned and below knownTopMessageId), there may be more newer messages!
      const hasMoreNewer =
        !isCompleteMessages &&
        !reachedKnownTop &&
        rawMaxId !== null &&
        (knownTopMessageId > 0 ? rawMaxId < knownTopMessageId : newerThanTargetCount >= half - 1);
      const hasMoreOlder =
        !isCompleteMessages &&
        rawMinId !== null &&
        rawMinId > 1;

      return {
        messages: list.sort((a, b) => a.date - b.date || a.id - b.id),
        rawMinId,
        rawMaxId,
        hasMoreOlder,
        hasMoreNewer,
      };
    } catch {
      const exact = await this.getMessagesByIds(chatId, [targetMsgId], readOutboxMaxId);
      let rawMinId: number | null = null;
      let rawMaxId: number | null = null;
      for (const em of exact) {
        if (rawMinId === null || em.id < rawMinId) rawMinId = em.id;
        if (rawMaxId === null || em.id > rawMaxId) rawMaxId = em.id;
      }
      return {
        messages: exact,
        rawMinId,
        rawMaxId,
        hasMoreOlder: rawMinId !== null && rawMinId > 1,
        hasMoreNewer:
          rawMaxId !== null && (knownTopMessageId <= 0 || rawMaxId < knownTopMessageId),
      };
    }
  }

  public async getMessagesAroundId(
    chatId: string,
    targetMsgId: number,
    limit = 40,
    readOutboxMaxId = 0
  ): Promise<ChatMessage[]> {
    const res = await this.getMessagesAroundIdWithMeta(
      chatId,
      targetMsgId,
      limit,
      readOutboxMaxId
    );
    return res.messages;
  }

  public async fetchFirstMessageSliceWithMeta(
    chatId: string,
    limit = 60,
    readOutboxMaxId = 0
  ): Promise<{
    messages: ChatMessage[];
    rawMinId: number | null;
    rawMaxId: number | null;
    rawCount: number;
  }> {
    if (!this.client) {
      return {messages: [], rawMinId: null, rawMaxId: null, rawCount: 0};
    }
    await this.ensureConnected();
    const inputPeer = await this.resolveHistoryInputPeer(chatId);
    const earliestMessages = await fetchFirstChatMessages(this.client, inputPeer, limit);
    let rawMinId: number | null = null;
    let rawMaxId: number | null = null;
    const byId = new Map<number, ChatMessage>();
    for (const m of earliestMessages) {
      if (!m || typeof m.id !== 'number' || m.id <= 0) continue;
      if (rawMinId === null || m.id < rawMinId) rawMinId = m.id;
      if (rawMaxId === null || m.id > rawMaxId) rawMaxId = m.id;
      const mapped = this.mapGramMessage(m as unknown as Api.Message, chatId, readOutboxMaxId);
      if (mapped) {
        byId.set(mapped.id, mapped);
      }
    }
    return {
      messages: Array.from(byId.values()).sort((a, b) => a.date - b.date || a.id - b.id),
      rawMinId,
      rawMaxId,
      rawCount: earliestMessages.length,
    };
  }

  public async fetchFirstMessageAndContext(
    chatId: string,
    limit = 30,
    readOutboxMaxId = 0
  ): Promise<ChatMessage[]> {
    const res = await this.fetchFirstMessageSliceWithMeta(chatId, limit, readOutboxMaxId);
    return res.messages;
  }

  public async sendMessage(
    chatId: string,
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
  ): Promise<ChatMessage | null> {
    if (!this.client) throw new Error('Клиент не подключён');
    await this.ensureConnected();
    try {
      const peer = this.resolvePeer(chatId);
      const inputPeer = await this.client.getInputEntity(
        peer as Parameters<TelegramClient['getInputEntity']>[0]
      );
      const validCustom =
        Array.isArray(customEmojiEntities) && customEmojiEntities.length > 0
          ? customEmojiEntities.filter(
              (ce) =>
                ce.offset >= 0 &&
                ce.length > 0 &&
                ce.offset + ce.length <= text.length &&
                /^\d+$/.test(ce.documentId)
            )
          : [];
      const builtEntities: Api.TypeMessageEntity[] = [];
      for (const ce of validCustom) {
        builtEntities.push(
          new Api.MessageEntityCustomEmoji({
            offset: ce.offset,
            length: ce.length,
            documentId: bigInt(ce.documentId),
          })
        );
      }
      if (Array.isArray(options?.formatEntities)) {
        for (const fe of options.formatEntities) {
          if (!fe || fe.offset < 0 || fe.length <= 0 || fe.offset + fe.length > text.length) {
            continue;
          }
          switch (fe.type) {
            case 'bold':
              builtEntities.push(new Api.MessageEntityBold({offset: fe.offset, length: fe.length}));
              break;
            case 'italic':
              builtEntities.push(new Api.MessageEntityItalic({offset: fe.offset, length: fe.length}));
              break;
            case 'underline':
              builtEntities.push(new Api.MessageEntityUnderline({offset: fe.offset, length: fe.length}));
              break;
            case 'strikethrough':
              builtEntities.push(new Api.MessageEntityStrike({offset: fe.offset, length: fe.length}));
              break;
            case 'code':
              builtEntities.push(new Api.MessageEntityCode({offset: fe.offset, length: fe.length}));
              break;
            case 'blockquote':
              builtEntities.push(new Api.MessageEntityBlockquote({offset: fe.offset, length: fe.length}));
              break;
            case 'spoiler':
              builtEntities.push(new Api.MessageEntitySpoiler({offset: fe.offset, length: fe.length}));
              break;
            case 'textUrl':
              if (fe.url && /^(?:https?:\/\/|tg:\/\/)/i.test(fe.url)) {
                builtEntities.push(
                  new Api.MessageEntityTextUrl({
                    offset: fe.offset,
                    length: fe.length,
                    url: fe.url,
                  })
                );
              }
              break;
          }
        }
      }
      builtEntities.sort((a, b) => a.offset - b.offset || b.length - a.length);

      let sent: unknown;
      const diceEmoticon = builtEntities.length === 0 ? normalizeDiceEmoji(text) : null;
      if (diceEmoticon) {
        const randHigh = Math.floor(Math.random() * 0x7fffffff);
        const randLow = Math.floor(Math.random() * 0xffffffff);
        const randomId = bigInt(randHigh).shiftLeft(32).or(bigInt(randLow));
        const res = await this.client.invoke(
          new Api.messages.SendMedia({
            peer: inputPeer,
            media: new Api.InputMediaDice({emoticon: diceEmoticon}),
            message: '',
            randomId,
            ...(replyToMsgId
              ? {replyTo: new Api.InputReplyToMessage({replyToMsgId})}
              : {}),
            ...(options?.silent ? {silent: true} : {}),
            ...(options?.scheduleDate ? {scheduleDate: options.scheduleDate} : {}),
          })
        );
        let msgId: number | null = null;
        if (res instanceof Api.Updates || res instanceof Api.UpdatesCombined) {
          for (const u of res.updates) {
            if (u instanceof Api.UpdateNewMessage || u instanceof Api.UpdateNewChannelMessage) {
              sent = u.message;
              break;
            }
            if (u instanceof Api.UpdateMessageID && typeof u.id === 'number') {
              msgId = u.id;
            }
          }
        }
        if (!sent && msgId) {
          const msgPeer: Api.TypePeer | undefined =
            inputPeer instanceof Api.InputPeerUser
              ? new Api.PeerUser({userId: inputPeer.userId})
              : inputPeer instanceof Api.InputPeerChat
                ? new Api.PeerChat({chatId: inputPeer.chatId})
                : inputPeer instanceof Api.InputPeerChannel
                  ? new Api.PeerChannel({channelId: inputPeer.channelId})
                  : inputPeer instanceof Api.InputPeerSelf && this.me?.id
                    ? new Api.PeerUser({userId: bigInt(this.me.id)})
                    : undefined;
          sent = new Api.Message({
            id: msgId,
            ...(msgPeer ? {peerId: msgPeer} : {}),
            message: '',
            date: Math.floor(Date.now() / 1000),
            out: true,
            media: new Api.MessageMediaDice({emoticon: diceEmoticon, value: 0}),
            ...(replyToMsgId
              ? {replyTo: new Api.MessageReplyHeader({replyToMsgId})}
              : {}),
          });
        }
      } else if (
        builtEntities.length > 0 ||
        options?.effectId ||
        options?.quoteText ||
        options?.topMsgId
      ) {
        const randHigh = Math.floor(Math.random() * 0x7fffffff);
        const randLow = Math.floor(Math.random() * 0xffffffff);
        const randomId = bigInt(randHigh).shiftLeft(32).or(bigInt(randLow));
        const replyToHeader =
          replyToMsgId || options?.topMsgId
            ? new Api.InputReplyToMessage({
                replyToMsgId: replyToMsgId || options!.topMsgId!,
                ...(options?.topMsgId ? {topMsgId: options.topMsgId} : {}),
                ...(options?.quoteText ? {quoteText: options.quoteText.slice(0, 1024)} : {}),
              })
            : undefined;
        const res = await this.client.invoke(
          new Api.messages.SendMessage({
            peer: inputPeer,
            message: text,
            randomId,
            ...(builtEntities.length > 0 ? {entities: builtEntities} : {}),
            ...(replyToHeader ? {replyTo: replyToHeader} : {}),
            ...(options?.silent ? {silent: true} : {}),
            ...(options?.scheduleDate ? {scheduleDate: options.scheduleDate} : {}),
            ...(options?.effectId && /^\d+$/.test(options.effectId)
              ? {effect: bigInt(options.effectId)}
              : {}),
          })
        );
        let msgId: number | null = null;
        if (res instanceof Api.UpdateShortSentMessage && typeof res.id === 'number') {
          msgId = res.id;
        } else if (res instanceof Api.Updates || res instanceof Api.UpdatesCombined) {
          for (const u of res.updates) {
            if (u instanceof Api.UpdateNewMessage || u instanceof Api.UpdateNewChannelMessage) {
              sent = u.message;
              break;
            }
            if (u instanceof Api.UpdateMessageID && typeof u.id === 'number') {
              msgId = u.id;
            }
          }
        }
        if (!sent && msgId) {
          const msgPeer: Api.TypePeer | undefined =
            inputPeer instanceof Api.InputPeerUser
              ? new Api.PeerUser({userId: inputPeer.userId})
              : inputPeer instanceof Api.InputPeerChat
                ? new Api.PeerChat({chatId: inputPeer.chatId})
                : inputPeer instanceof Api.InputPeerChannel
                  ? new Api.PeerChannel({channelId: inputPeer.channelId})
                  : inputPeer instanceof Api.InputPeerSelf && this.me?.id
                    ? new Api.PeerUser({userId: bigInt(this.me.id)})
                    : undefined;
          sent = new Api.Message({
            id: msgId,
            ...(msgPeer ? {peerId: msgPeer} : {}),
            message: text,
            date: Math.floor(Date.now() / 1000),
            out: true,
            entities: builtEntities,
            ...(replyToMsgId
              ? {replyTo: new Api.MessageReplyHeader({replyToMsgId})}
              : {}),
          });
        }
      } else {
        sent = await this.client.sendMessage(inputPeer as never, {
          message: text,
          replyTo: replyToMsgId,
          ...(options?.silent ? {silent: true} : {}),
          ...(options?.scheduleDate ? {scheduleDate: options.scheduleDate} : {}),
        });
      }
      if (this.isGhostOnlineHidden()) {
        this.scheduleForceOffline(400);
      }
      const mappedSent = this.preserveReplyMeta(
        sent
          ? this.mapGramMessage(sent as unknown as Api.Message, chatId, 0, {
              forceUnread: true,
            })
          : null,
        replyToMsgId
      );
      if (mappedSent && options?.effectId && !mappedSent.effectId) {
        mappedSent.effectId = options.effectId;
      }
      return mappedSent;
    } catch (err: unknown) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  // GramJS omits `replyTo` when synthesizing Api.Message from UpdateShortSentMessage,
  // so ensure the outgoing message keeps replyToMsgId immediately in UI state.
  private preserveReplyMeta(
    mapped: ChatMessage | null,
    replyToMsgId?: number
  ): ChatMessage | null {
    if (!mapped) return null;
    if (replyToMsgId && !mapped.replyToMsgId) {
      return {...mapped, replyToMsgId};
    }
    return mapped;
  }

  public async editMessage(
    chatId: string,
    msgId: number,
    newText: string
  ): Promise<ChatMessage | null> {
    if (!this.client) throw new Error('Клиент не подключён');
    await this.ensureConnected();
    const peer = this.resolvePeer(chatId);
    try {
      const inputPeer = await this.client.getInputEntity(
        peer as Parameters<TelegramClient['getInputEntity']>[0]
      );
      const edited = await this.client.editMessage(inputPeer as never, {
        message: msgId,
        text: newText,
      });
      if (this.isGhostOnlineHidden()) {
        this.scheduleForceOffline(400);
      }
      return edited ? this.mapGramMessage(edited as unknown as Api.Message, chatId) : null;
    } catch (err: unknown) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  public async deleteMessageForEveryone(chatId: string, msgId: number): Promise<void> {
    return this.deleteMessages(chatId, [msgId], true);
  }

  public async deleteMessages(
    chatId: string,
    msgIds: number[],
    revoke = true
  ): Promise<void> {
    if (!this.client) throw new Error('Клиент не подключён');
    const uniqueIds = Array.from(
      new Set(msgIds.filter((id) => typeof id === 'number' && Number.isFinite(id) && id > 0))
    );
    if (uniqueIds.length === 0) return;
    await this.ensureConnected();
    const peer = this.resolvePeer(chatId);
    try {
      const inputPeer = await this.client.getInputEntity(
        peer as Parameters<TelegramClient['getInputEntity']>[0]
      );
      const CHUNK_SIZE = 100;
      for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
        const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
        await this.client.deleteMessages(inputPeer as never, chunk, {revoke});
      }
    } catch (err: unknown) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  private signalInputPeerCache = new Map<string, Api.TypeInputPeer>();

  private async resolveCallSignalInputPeer(chatId: string): Promise<Api.TypeInputPeer | null> {
    if (!this.client) return null;
    const cached = this.signalInputPeerCache.get(chatId);
    if (cached) return cached;
    const peer = this.resolvePeer(chatId);
    const inputPeer = await this.client.getInputEntity(
      peer as Parameters<TelegramClient['getInputEntity']>[0]
    );
    if (inputPeer) {
      this.signalInputPeerCache.set(chatId, inputPeer);
    }
    return inputPeer;
  }

  /**
   * Legacy DM-message call signaling is permanently disabled so call codes
   * are NEVER sent into user chats. All call signaling uses Telegram's
   * native MTProto phone.sendSignalingData channel instead.
   */
  public async sendLunaCallSignal(
    _chatId: string,
    _payloadText: string,
    _revokeDelayMs = 0
  ): Promise<number | null> {
    return null;
  }

  public async deleteLunaCallSignalMessage(chatId: string, msgId: number): Promise<void> {
    if (!this.client || !chatId || !msgId || msgId <= 0) return;
    try {
      const inputPeer = await this.resolveCallSignalInputPeer(chatId);
      if (!inputPeer) return;
      await this.client.deleteMessages(inputPeer as never, [msgId], {revoke: true});
    } catch {
      this.signalInputPeerCache.delete(chatId);
      // Ignore already deleted or network errors during signal cleanup
    }
  }

  public async getDhConfig(ownerUserId?: string | null): Promise<{
    g: number;
    p: Uint8Array;
    random: Uint8Array;
  } | null> {
    const client = this.resolveCallClient(ownerUserId);
    if (!client) return null;
    if (!client.connected) {
      if (client === this.client) {
        await this.ensureConnected();
      } else {
        await client.connect();
      }
    }
    const res = await client.invoke(
      new Api.messages.GetDhConfig({version: 0, randomLength: 256})
    );
    if (res instanceof Api.messages.DhConfig) {
      return {
        g: res.g,
        p: new Uint8Array(res.p),
        random: new Uint8Array(res.random),
      };
    }
    return null;
  }

  public async requestPhoneCall(
    userId: string,
    randomId: number,
    gAHash: Buffer,
    protocol: Api.PhoneCallProtocol,
    video = false
  ): Promise<Api.phone.PhoneCall> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram.');
    }
    if (!this.client.connected) {
      await this.ensureConnected();
    }
    const peer = this.resolvePeer(userId);
    const inputUser = await this.client.getInputEntity(
      peer as Parameters<TelegramClient['getInputEntity']>[0]
    );
    return this.client.invoke(
      new Api.phone.RequestCall({
        userId: inputUser,
        randomId,
        gAHash,
        protocol,
        video,
      })
    );
  }

  public async receivedPhoneCall(
    peer: Api.InputPhoneCall,
    ownerUserId?: string | null
  ): Promise<void> {
    const client = this.resolveCallClient(ownerUserId);
    if (!client) return;
    try {
      await client.invoke(new Api.phone.ReceivedCall({peer}));
    } catch {
      // Non-critical ack
    }
  }

  public async acceptPhoneCall(
    peer: Api.InputPhoneCall,
    gB: Buffer,
    protocol: Api.PhoneCallProtocol,
    ownerUserId?: string | null
  ): Promise<Api.phone.PhoneCall> {
    const client = this.resolveCallClient(ownerUserId);
    if (!client) {
      throw new Error('Нет подключения к Telegram.');
    }
    if (!client.connected) {
      if (client === this.client) {
        await this.ensureConnected();
      } else {
        await client.connect();
      }
    }
    return client.invoke(
      new Api.phone.AcceptCall({
        peer,
        gB,
        protocol,
      })
    );
  }

  public async confirmPhoneCall(
    peer: Api.InputPhoneCall,
    gA: Buffer,
    keyFingerprint: bigInt.BigInteger,
    protocol: Api.PhoneCallProtocol,
    ownerUserId?: string | null
  ): Promise<Api.phone.PhoneCall> {
    const client = this.resolveCallClient(ownerUserId);
    if (!client) {
      throw new Error('Нет подключения к Telegram.');
    }
    if (!client.connected) {
      if (client === this.client) {
        await this.ensureConnected();
      } else {
        await client.connect();
      }
    }
    return client.invoke(
      new Api.phone.ConfirmCall({
        peer,
        gA,
        keyFingerprint,
        protocol,
      })
    );
  }

  public async discardPhoneCall(
    peer: Api.InputPhoneCall,
    duration: number,
    reason: Api.TypePhoneCallDiscardReason,
    connectionId: bigInt.BigInteger,
    video = false,
    ownerUserId?: string | null
  ): Promise<void> {
    const client = this.resolveCallClient(ownerUserId);
    if (!client) return;
    try {
      await client.invoke(
        new Api.phone.DiscardCall({
          peer,
          duration: Math.max(0, Math.floor(duration)),
          reason,
          connectionId,
          video,
        })
      );
    } catch {
      // Ignore already-discarded or disconnected errors during hangup
    }
  }

  public async sendPhoneCallSignalingData(
    peer: Api.InputPhoneCall,
    data: Uint8Array,
    ownerUserId?: string | null
  ): Promise<boolean> {
    const client = this.resolveCallClient(ownerUserId);
    if (!client) return false;
    try {
      if (!client.connected) {
        if (client === this.client) {
          await this.ensureConnected();
        } else {
          await client.connect();
        }
      }
      await client.invoke(
        new Api.phone.SendSignalingData({
          peer,
          data: Buffer.from(data.buffer, data.byteOffset, data.byteLength),
        })
      );
      return true;
    } catch (err) {
      console.warn('[LunaCall] Ошибка отправки signalingData:', err);
      return false;
    }
  }

  public async getCachedUserDisplayName(
    userId: string,
    ownerUserId?: string | null
  ): Promise<string> {
    const cleanId = userId?.toString() ?? '';
    if (!cleanId) return '';
    const formatEntity = (ent: unknown): string => {
      if (!ent || typeof ent !== 'object') return '';
      if (ent instanceof Api.User) {
        return (
          [ent.firstName, ent.lastName].filter(Boolean).join(' ').trim() ||
          (ent.username ? `@${ent.username}` : '')
        );
      }
      const rec = ent as {firstName?: string; lastName?: string; username?: string};
      return (
        [rec.firstName, rec.lastName].filter(Boolean).join(' ').trim() ||
        (rec.username ? `@${rec.username}` : '')
      );
    };
    const activeOwnerMatches = !ownerUserId || this.me?.id === ownerUserId;
    if (activeOwnerMatches) {
      const cached = formatEntity(this.entityMap.get(cleanId));
      if (cached) return cached;
    }
    const client = this.resolveCallClient(ownerUserId);
    if (!client) return '';
    try {
      const entity = await client.getEntity(this.resolvePeer(cleanId) as never);
      if (entity) {
        if (activeOwnerMatches) {
          this.entityMap.set(cleanId, entity as never);
        }
        return formatEntity(entity);
      }
    } catch {
      // ignore lookup errors
    }
    return '';
  }

  /**
   * Performs the official Telegram removal/leave/block action matching the peer type:
   * - Bot: contacts.Block + messages.DeleteHistory(revoke: true)
   * - Channel: channels.LeaveChannel
   * - Supergroup: channels.LeaveChannel
   * - Basic group (Api.Chat): messages.DeleteChatUser(InputUserSelf) + messages.DeleteHistory(revoke: true)
   * - User: messages.DeleteHistory(revoke: forEveryone)
   */
  public async deleteChatHistory(
    chatId: string,
    forEveryone: boolean,
    dialogHint?: Pick<ChatDialog, 'isBot' | 'isChannel' | 'isGroup' | 'isUser'>
  ): Promise<void> {
    if (!this.client) throw new Error('Клиент не подключён');
    const peer = this.resolvePeer(chatId);
    try {
      const inputPeer = await this.client.getInputEntity(
        peer as Parameters<TelegramClient['getInputEntity']>[0]
      );

      const isBot = Boolean(dialogHint?.isBot || (peer instanceof Api.User && peer.bot));
      const isChannel = Boolean(
        dialogHint?.isChannel ||
          (peer instanceof Api.Channel && peer.broadcast && !peer.megagroup)
      );
      const isGroup = Boolean(
        dialogHint?.isGroup ||
          peer instanceof Api.Chat ||
          (peer as {className?: string} | undefined)?.className === 'Chat' ||
          (peer instanceof Api.Channel && peer.megagroup)
      );

      // 1. Бот: сначала блокировка, затем удаление истории
      if (isBot) {
        await this.client.invoke(new Api.contacts.Block({id: inputPeer}));
        await this.client.invoke(
          new Api.messages.DeleteHistory({
            peer: inputPeer,
            maxId: 0,
            revoke: true,
          })
        );
        return;
      }

      // 2. Канал или супергруппа
      if (inputPeer instanceof Api.InputPeerChannel && (isChannel || isGroup || peer instanceof Api.Channel)) {
        const inputChannel = new Api.InputChannel({
          channelId: inputPeer.channelId,
          accessHash: inputPeer.accessHash,
        });
        await this.client.invoke(
          new Api.channels.LeaveChannel({
            channel: inputChannel,
          })
        );
        if (peer instanceof Api.Channel) {
          peer.left = true;
        }
        this.folderInputPeers.delete(`channel:${inputPeer.channelId.toString()}`);
        return;
      }

      // 3. Обычная базовая группа (Api.Chat)
      if (isGroup || inputPeer instanceof Api.InputPeerChat || peer instanceof Api.Chat) {
        const rawChatId =
          inputPeer instanceof Api.InputPeerChat
            ? inputPeer.chatId
            : bigInt(chatId.replace(/^-/, ''));
        await this.client.invoke(
          new Api.messages.DeleteChatUser({
            chatId: rawChatId,
            userId: new Api.InputUserSelf(),
          })
        );
        await this.client.invoke(
          new Api.messages.DeleteHistory({
            peer: inputPeer,
            maxId: 0,
            revoke: true,
          })
        );
        if (peer instanceof Api.Chat) {
          peer.left = true;
        }
        this.folderInputPeers.delete(`chat:${rawChatId.toString()}`);
        return;
      }

      // 4. Обычный личный чат с пользователем
      await this.client.invoke(
        new Api.messages.DeleteHistory({
          peer: inputPeer,
          maxId: 0,
          justClear: false,
          revoke: forEveryone,
        })
      );
    } catch (err: unknown) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  /**
   * Searches messages inside a specific chat using official Api.messages.Search.
   * Returns matching message IDs sorted newest-first.
   */
  public async searchMessagesInChat(
    chatId: string,
    query: string,
    limit = 50
  ): Promise<number[]> {
    const clean = query.trim();
    if (!this.client || !clean) return [];
    const peer = this.resolvePeer(chatId);
    try {
      const inputPeer = await this.client.getInputEntity(
        peer as Parameters<TelegramClient['getInputEntity']>[0]
      );
      const res = await this.client.invoke(
        new Api.messages.Search({
          peer: inputPeer,
          q: clean,
          filter: new Api.InputMessagesFilterEmpty(),
          minDate: 0,
          maxDate: 0,
          offsetId: 0,
          addOffset: 0,
          limit,
          maxId: 0,
          minId: 0,
          hash: bigInt.zero,
        })
      );
      const msgs = (res as {messages?: unknown[]}).messages;
      if (!Array.isArray(msgs)) return [];
      const ids: number[] = [];
      for (const m of msgs) {
        if (m instanceof Api.Message && typeof m.id === 'number') {
          ids.push(m.id);
        }
      }
      return ids;
    } catch (err: unknown) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  public async searchChatWithFilter(
    chatId: string,
    query: string,
    filterType: ChatSearchFilterType = 'all',
    limit = 50,
    offsetId = 0
  ): Promise<{messages: ChatMessage[]; count: number}> {
    if (!this.client) return {messages: [], count: 0};
    const clean = query.trim();
    if (!clean && filterType === 'all') return {messages: [], count: 0};
    try {
      const isSelf = chatId === 'me' || Boolean(this.me?.id && chatId === this.me.id);
      const inputPeer: Api.TypeInputPeer = isSelf
        ? new Api.InputPeerSelf()
        : await this.client.getInputEntity(
            this.resolvePeer(chatId) as Parameters<TelegramClient['getInputEntity']>[0]
          );
      const {messages: rawMsgs, count, users, chats} = await mtpSearchMessagesInChat(
        this.client,
        inputPeer,
        clean,
        filterType,
        limit,
        offsetId
      );
      if (Array.isArray(users)) {
        for (const u of users) {
          if (u && 'id' in u && u.id !== undefined) {
            this.registerEntity(u.id.toString(), u);
          }
        }
      }
      if (Array.isArray(chats)) {
        for (const c of chats) {
          if (c && 'id' in c && c.id !== undefined) {
            const isChannel = c instanceof Api.Channel || c instanceof Api.ChannelForbidden;
            const key = isChannel ? `-100${c.id.toString()}` : `-${c.id.toString()}`;
            this.registerEntity(key, c);
          }
        }
      }
      const targetChatId = isSelf && this.me?.id ? this.me.id : chatId;
      const mapped: ChatMessage[] = [];
      for (const m of rawMsgs) {
        const item = this.mapGramMessage(m, targetChatId);
        if (item) mapped.push(item);
      }
      return {messages: mapped, count};
    } catch (err: unknown) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  public async forwardToSavedMessages(
    sourceChatId: string,
    msgId: number
  ): Promise<ChatMessage | null> {
    if (!this.client) throw new Error('Клиент не подключён');
    await this.ensureConnected();
    const isSelf = sourceChatId === 'me' || Boolean(this.me?.id && sourceChatId === this.me.id);
    const savedChatId = this.me?.id ?? 'me';
    try {
      const inputSource: Api.TypeInputPeer = isSelf
        ? new Api.InputPeerSelf()
        : await this.client.getInputEntity(
            this.resolvePeer(sourceChatId) as Parameters<TelegramClient['getInputEntity']>[0]
          );
      const forwarded = await mtpForwardToSaved(this.client, inputSource, [msgId]);
      if (this.isGhostOnlineHidden()) {
        this.scheduleForceOffline(400);
      }
      const first = forwarded[0];
      return first ? this.mapGramMessage(first, savedChatId) : null;
    } catch (err: unknown) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  public async fetchChatAllowedReactions(
    chatId: string,
    force = false
  ): Promise<ChatAllowedReactions | null> {
    if (!this.client || !chatId) return null;
    try {
      const isSelf = chatId === 'me' || Boolean(this.me?.id && chatId === this.me.id);
      if (isSelf) return null;
      const inputPeer: Api.TypeInputPeer = await this.client.getInputEntity(
        this.resolvePeer(chatId) as Parameters<TelegramClient['getInputEntity']>[0]
      );
      return await mtpFetchChatAllowedReactions(this.client, inputPeer, chatId, force);
    } catch {
      return null;
    }
  }

  public async toggleMessageReactionDetailed(
    chatId: string,
    msgId: number,
    emoticon: string,
    currentlyChosen: boolean
  ): Promise<{ok: boolean; error?: string}> {
    if (!this.client) return {ok: false, error: 'Нет подключения к Telegram'};
    try {
      const isSelf = chatId === 'me' || Boolean(this.me?.id && chatId === this.me.id);
      const inputPeer: Api.TypeInputPeer = isSelf
        ? new Api.InputPeerSelf()
        : await this.client.getInputEntity(
            this.resolvePeer(chatId) as Parameters<TelegramClient['getInputEntity']>[0]
          );
      return await sendOrRemoveReactionDetailed(
        this.client,
        inputPeer,
        msgId,
        emoticon,
        currentlyChosen
      );
    } catch (err) {
      console.warn('[Reactions] Ошибка отправки реакции:', err);
      return {ok: false, error: translateReactionError(err)};
    }
  }

  public async toggleMessageReaction(
    chatId: string,
    msgId: number,
    emoticon: string,
    currentlyChosen: boolean
  ): Promise<boolean> {
    const res = await this.toggleMessageReactionDetailed(
      chatId,
      msgId,
      emoticon,
      currentlyChosen
    );
    return res.ok;
  }

  public async sendPaidReaction(
    chatId: string,
    msgId: number,
    count: number,
    anonymous?: boolean
  ): Promise<{ok: boolean; error?: string}> {
    if (!this.client) return {ok: false, error: 'Нет подключения к Telegram'};
    try {
      const inputPeer: Api.TypeInputPeer = await this.client.getInputEntity(
        this.resolvePeer(chatId) as Parameters<TelegramClient['getInputEntity']>[0]
      );
      return await mtpSendPaidReaction(this.client, inputPeer, msgId, count, anonymous);
    } catch (err) {
      console.warn('[PaidReactions] Ошибка получения peer:', err);
      return {ok: false, error: 'Не удалось отправить звёзды'};
    }
  }

  public async togglePaidReactionPrivacy(
    chatId: string,
    msgId: number,
    anonymous: boolean
  ): Promise<{ok: boolean; error?: string}> {
    if (!this.client) return {ok: false, error: 'Нет подключения к Telegram'};
    try {
      const inputPeer: Api.TypeInputPeer = await this.client.getInputEntity(
        this.resolvePeer(chatId) as Parameters<TelegramClient['getInputEntity']>[0]
      );
      return await mtpTogglePaidReactionPrivacy(this.client, inputPeer, msgId, anonymous);
    } catch (err) {
      console.warn('[PaidReactions] Ошибка смены видимости:', err);
      return {ok: false, error: 'Не удалось обновить приватность'};
    }
  }

  public async getPaidReactionTopSenders(
    chatId: string,
    msgId: number
  ): Promise<PaidReactionLeaderboard> {
    if (!this.client) {
      return {reactors: [], totalStars: 0, myAnonymous: false, myCount: 0};
    }
    try {
      const inputPeer: Api.TypeInputPeer = await this.client.getInputEntity(
        this.resolvePeer(chatId) as Parameters<TelegramClient['getInputEntity']>[0]
      );
      return await fetchPaidReactionTopSenders(this.client, inputPeer, msgId, this.me?.id);
    } catch (err) {
      console.warn('[PaidReactions] Ошибка загрузки лидеров:', err);
      return {reactors: [], totalStars: 0, myAnonymous: false, myCount: 0};
    }
  }

  public async getStarsBalance(): Promise<number | null> {
    if (!this.client) return null;
    try {
      return await fetchStarsBalance(this.client);
    } catch {
      return null;
    }
  }

  public async forwardMessage(
    targetChatId: string,
    sourceChatId: string,
    msgId: number,
    options?: {
      dropAuthor?: boolean;
      dropMediaCaptions?: boolean;
      silent?: boolean;
    }
  ): Promise<ChatMessage | null> {
    const list = await this.forwardMessages(targetChatId, sourceChatId, [msgId], options);
    return list[0] ?? null;
  }

  public async forwardMessages(
    targetChatId: string,
    sourceChatId: string,
    msgIds: number[],
    options?: {
      dropAuthor?: boolean;
      dropMediaCaptions?: boolean;
      silent?: boolean;
    }
  ): Promise<ChatMessage[]> {
    if (!this.client) throw new Error('Клиент не подключён');
    const cleanIds = Array.from(new Set(msgIds.filter((id) => id > 0))).sort((a, b) => a - b);
    if (cleanIds.length === 0) return [];
    await this.ensureConnected();
    const targetPeer = this.resolvePeer(targetChatId);
    const sourcePeer = this.resolvePeer(sourceChatId);
    try {
      const [inputTarget, inputSource] = await Promise.all([
        this.client.getInputEntity(targetPeer as Parameters<TelegramClient['getInputEntity']>[0]),
        this.client.getInputEntity(sourcePeer as Parameters<TelegramClient['getInputEntity']>[0]),
      ]);

      let rawList: unknown[] = [];
      if (options?.dropAuthor || options?.dropMediaCaptions || options?.silent) {
        const randomIds = cleanIds.map(() => {
          const hi = Math.floor(Math.random() * 0x7fffffff);
          const lo = Math.floor(Math.random() * 0xffffffff);
          return bigInt(hi).shiftLeft(32).or(bigInt(lo));
        });
        const upd = await this.client.invoke(
          new Api.messages.ForwardMessages({
            fromPeer: inputSource,
            id: cleanIds,
            randomId: randomIds,
            toPeer: inputTarget,
            dropAuthor: Boolean(options.dropAuthor),
            dropMediaCaptions: Boolean(options.dropMediaCaptions),
            silent: Boolean(options.silent),
          })
        );
        if (upd instanceof Api.Updates || upd instanceof Api.UpdatesCombined) {
          rawList = upd.updates
            .filter(
              (u): u is Api.UpdateNewMessage | Api.UpdateNewChannelMessage =>
                u instanceof Api.UpdateNewMessage || u instanceof Api.UpdateNewChannelMessage
            )
            .map((u) => u.message);
        }
      } else {
        const res = await this.client.forwardMessages(inputTarget as never, {
          messages: cleanIds,
          fromPeer: inputSource as never,
        });
        rawList = Array.isArray(res) ? res : res ? [res] : [];
      }

      if (this.isGhostOnlineHidden()) {
        this.scheduleForceOffline(400);
      }
      const mapped: ChatMessage[] = [];
      for (const item of rawList) {
        if (!item) continue;
        const msg = this.mapGramMessage(item as unknown as Api.Message, targetChatId, 0, {
          forceUnread: true,
        });
        if (msg) mapped.push(msg);
      }
      return mapped;
    } catch (err: unknown) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  public async sendPhoto(
    chatId: string,
    file: File,
    caption = '',
    replyToMsgId?: number,
    onProgress?: (progress: number) => void,
    abortSignal?: AbortSignal
  ): Promise<ChatMessage | null> {
    if (!this.client) throw new Error('Клиент не подключён');
    await this.ensureConnected();
    const peer = this.resolvePeer(chatId);
    try {
      const sent = await sendPhotoMessage(
        this.client,
        peer,
        file,
        caption,
        replyToMsgId,
        onProgress,
        abortSignal
      );
      if (this.isGhostOnlineHidden()) {
        this.scheduleForceOffline(400);
      }
      return this.preserveReplyMeta(
        this.mapGramMessage(sent as unknown as Api.Message, chatId, 0, {
          forceUnread: true,
        }),
        replyToMsgId
      );
    } catch (err: unknown) {
      if (isUploadCancelledError(err) || abortSignal?.aborted) {
        throw new UploadCancelledError();
      }
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  public async sendMediaAlbum(
    chatId: string,
    files: File[],
    caption = '',
    replyToMsgId?: number,
    onProgress?: (progress: number) => void,
    abortSignal?: AbortSignal
  ): Promise<ChatMessage[]> {
    if (!this.client) throw new Error('Клиент не подключён');
    if (files.length === 0) return [];
    if (files.length === 1) {
      const single = await this.sendPhoto(chatId, files[0], caption, replyToMsgId, onProgress, abortSignal);
      return single ? [single] : [];
    }
    await this.ensureConnected();
    const peer = this.resolvePeer(chatId);
    const inputPeer = await this.client.getInputEntity(
      peer as Parameters<TelegramClient['getInputEntity']>[0]
    );

    const multiMedia: Api.InputSingleMedia[] = [];
    const total = files.length;

    try {
      for (let i = 0; i < total; i++) {
        if (abortSignal?.aborted) throw new UploadCancelledError();
        const file = files[i];
        const prepared = await prepareCustomUploadFile(file, `album_${Date.now()}_${i}`, 'jpg');
        if (abortSignal?.aborted) throw new UploadCancelledError();

        const uploaded = await this.client.uploadFile({
          file: prepared.customFile,
          workers: 1,
          onProgress: (p: number) => {
            if (abortSignal?.aborted) return;
            const overall = Math.round(((i + Math.min(1, Math.max(0, p))) / total) * 95);
            onProgress?.(overall);
          },
        });
        if (abortSignal?.aborted) throw new UploadCancelledError();

        const uploadedMedia = await this.client.invoke(
          new Api.messages.UploadMedia({
            peer: inputPeer,
            media: new Api.InputMediaUploadedPhoto({file: uploaded}),
          })
        );

        if (!(uploadedMedia instanceof Api.MessageMediaPhoto) || !(uploadedMedia.photo instanceof Api.Photo)) {
          throw new Error('Telegram не принял одно из изображений альбома');
        }

        const photo = uploadedMedia.photo;
        const inputPhoto = new Api.InputMediaPhoto({
          id: new Api.InputPhoto({
            id: photo.id,
            accessHash: photo.accessHash,
            fileReference: photo.fileReference,
          }),
        });

        const hi = Math.floor(Math.random() * 0x7fffffff);
        const lo = Math.floor(Math.random() * 0xffffffff);
        const randomId = bigInt(hi).shiftLeft(32).or(bigInt(lo));

        multiMedia.push(
          new Api.InputSingleMedia({
            media: inputPhoto,
            randomId,
            message: i === 0 ? caption.trim() : '',
          })
        );
      }

      if (abortSignal?.aborted) throw new UploadCancelledError();
      onProgress?.(98);

      const updates = await this.client.invoke(
        new Api.messages.SendMultiMedia({
          peer: inputPeer,
          replyTo: replyToMsgId
            ? new Api.InputReplyToMessage({replyToMsgId})
            : undefined,
          multiMedia,
        })
      );

      onProgress?.(100);
      if (this.isGhostOnlineHidden()) {
        this.scheduleForceOffline(400);
      }

      const rawMessages: Api.Message[] = [];
      if (updates instanceof Api.Updates || updates instanceof Api.UpdatesCombined) {
        for (const u of updates.updates) {
          if (u instanceof Api.UpdateNewMessage && u.message instanceof Api.Message) {
            rawMessages.push(u.message);
          } else if (u instanceof Api.UpdateNewChannelMessage && u.message instanceof Api.Message) {
            rawMessages.push(u.message);
          }
        }
      }

      const mapped: ChatMessage[] = [];
      for (const raw of rawMessages) {
        const msg = this.preserveReplyMeta(
          this.mapGramMessage(raw, chatId, 0, {forceUnread: true}),
          replyToMsgId
        );
        if (msg) mapped.push(msg);
      }
      return mapped.sort((a, b) => a.id - b.id);
    } catch (err: unknown) {
      if (isUploadCancelledError(err) || abortSignal?.aborted) {
        throw new UploadCancelledError();
      }
      console.error('[MTProto] Ошибка при отправке альбома:', err);
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  public async sendVideo(
    chatId: string,
    file: File,
    caption = '',
    replyToMsgId?: number,
    onProgress?: (progress: number) => void,
    abortSignal?: AbortSignal
  ): Promise<ChatMessage | null> {
    if (!this.client) throw new Error('Клиент не подключён');
    await this.ensureConnected();
    const peer = this.resolvePeer(chatId);
    try {
      const sent = await sendVideoToChat(
        this.client,
        peer,
        file,
        caption,
        replyToMsgId,
        onProgress,
        abortSignal
      );
      if (this.isGhostOnlineHidden()) {
        this.scheduleForceOffline(400);
      }
      return this.preserveReplyMeta(
        this.mapGramMessage(sent as unknown as Api.Message, chatId, 0, {
          forceUnread: true,
        }),
        replyToMsgId
      );
    } catch (err: unknown) {
      if (isUploadCancelledError(err) || abortSignal?.aborted) {
        throw new UploadCancelledError();
      }
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  public async sendRoundVideo(
    chatId: string,
    file: File,
    duration: number,
    thumbFile?: File,
    replyToMsgId?: number,
    onProgress?: (progress: number) => void,
    abortSignal?: AbortSignal
  ): Promise<ChatMessage | null> {
    if (!this.client) throw new Error('Клиент не подключён');
    await this.ensureConnected();
    const peer = this.resolvePeer(chatId);
    try {
      if (abortSignal?.aborted) throw new UploadCancelledError();
      const entityArg: unknown =
        typeof peer === 'string' && /^-?\d+$/.test(peer.trim())
          ? bigInt(peer.trim())
          : peer;
      const inputPeer = await this.client.getInputEntity(
        entityArg as Parameters<TelegramClient['getInputEntity']>[0]
      );
      if (abortSignal?.aborted) throw new UploadCancelledError();
      const sent = await sendVideoMessageAndroid(
        this.client,
        inputPeer,
        file,
        '',
        Math.max(1, Math.round(duration)),
        384,
        384,
        thumbFile,
        replyToMsgId,
        onProgress,
        true,
        abortSignal
      );
      if (this.isGhostOnlineHidden()) {
        this.scheduleForceOffline(400);
      }
      return this.preserveReplyMeta(
        this.mapGramMessage(sent as unknown as Api.Message, chatId, 0, {
          forceUnread: true,
        }),
        replyToMsgId
      );
    } catch (err: unknown) {
      if (isUploadCancelledError(err) || abortSignal?.aborted) {
        throw new UploadCancelledError();
      }
      console.error('[MTProto] Ошибка при отправке кружочка:', err);
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  public async sendFile(
    chatId: string,
    file: File,
    caption = '',
    replyToMsgId?: number,
    onProgress?: (progress: number) => void,
    forceDocument = false,
    abortSignal?: AbortSignal
  ): Promise<ChatMessage | null> {
    if (!this.client) throw new Error('Клиент не подключён');
    if (!forceDocument && file.type.startsWith('image/')) {
      return this.sendPhoto(chatId, file, caption, replyToMsgId, onProgress, abortSignal);
    }
    if (
      !forceDocument &&
      (file.type.startsWith('video/') ||
        /\.(mp4|mov|webm|m4v|mkv|avi|3gp)$/i.test(file.name))
    ) {
      return this.sendVideo(chatId, file, caption, replyToMsgId, onProgress, abortSignal);
    }
    await this.ensureConnected();
    const peer = this.resolvePeer(chatId);
    const progressCtrl = createCancellableProgress(onProgress, abortSignal);
    try {
      if (abortSignal?.aborted) throw new UploadCancelledError();
      const inputPeer = await this.client.getInputEntity(
        peer as Parameters<TelegramClient['getInputEntity']>[0]
      );
      if (abortSignal?.aborted) throw new UploadCancelledError();
      const prepared = await prepareCustomUploadFile(
        file,
        `file_${Date.now()}`,
        'bin'
      );
      if (abortSignal?.aborted) throw new UploadCancelledError();
      const sent = await this.client.sendFile(inputPeer as never, {
        file: prepared.customFile,
        caption: caption.trim() || undefined,
        forceDocument: forceDocument ? true : !file.type.startsWith('video/'),
        replyTo: replyToMsgId,
        progressCallback: progressCtrl.callback,
      });
      if (abortSignal?.aborted) throw new UploadCancelledError();
      if (this.isGhostOnlineHidden()) {
        this.scheduleForceOffline(400);
      }
      return this.preserveReplyMeta(
        this.mapGramMessage(sent as unknown as Api.Message, chatId, 0, {
          forceUnread: true,
        }),
        replyToMsgId
      );
    } catch (err: unknown) {
      if (isUploadCancelledError(err) || abortSignal?.aborted) {
        throw new UploadCancelledError();
      }
      console.error('[MTProto] Ошибка при отправке файла:', err);
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    } finally {
      progressCtrl.cleanup();
    }
  }

  public async sendVoiceMessage(
    chatId: string,
    audioBlob: Blob,
    durationSec: number,
    recordedWaveform?: number[],
    replyToMsgId?: number
  ): Promise<ChatMessage | null> {
    if (!this.client) throw new Error('Клиент не подключён');
    await this.ensureConnected();
    const peer = this.resolvePeer(chatId);
    const duration = Math.max(1, Math.round(durationSec));
    const bars = await computeWaveformFromBlob(audioBlob, recordedWaveform);
    const waveform = encodeWaveform(bars);

    try {
      const inputPeer = await this.client.getInputEntity(
        peer as Parameters<TelegramClient['getInputEntity']>[0]
      );
      const sent = await sendVoiceMessageAndroid(
        this.client,
        inputPeer,
        audioBlob,
        duration,
        waveform,
        replyToMsgId
      );
      if (this.isGhostOnlineHidden()) {
        this.scheduleForceOffline(400);
      }
      return this.preserveReplyMeta(
        this.mapGramMessage(sent as unknown as Api.Message, chatId, 0, {
          forceUnread: true,
        }),
        replyToMsgId
      );
    } catch (err: unknown) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  public async sendAudioFileToSaved(
    file: File,
    onProgress?: (progress: number) => void
  ): Promise<ChatMessage | null> {
    if (!this.client) throw new Error('Клиент не подключён');
    await this.ensureConnected();
    const savedChatId = this.me?.id ?? 'me';

    // Probe audio duration in browser before uploading
    let duration = 0;
    try {
      const tempUrl = URL.createObjectURL(file);
      duration = await new Promise<number>((resolve) => {
        const audio = new Audio();
        audio.preload = 'metadata';
        const done = (val: number) => {
          URL.revokeObjectURL(tempUrl);
          resolve(Number.isFinite(val) && val > 0 ? Math.round(val) : 0);
        };
        audio.onloadedmetadata = () => done(audio.duration);
        audio.onerror = () => done(0);
        audio.src = tempUrl;
        window.setTimeout(() => done(0), 4000);
      });
    } catch {
      duration = 0;
    }

    const baseName = file.name.replace(/\.[^/.]+$/, '').trim() || 'Аудиозапись';
    let performer = '';
    let title = baseName;
    if (baseName.includes(' - ')) {
      const [artist, ...rest] = baseName.split(' - ');
      performer = artist.trim();
      title = rest.join(' - ').trim() || baseName;
    }

    try {
      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const safeName = file.name || `track_${Date.now()}.mp3`;
      const customFile = new CustomFile(safeName, buffer.length || file.size, '', buffer);
      const sent = await this.client.sendFile(new Api.InputPeerSelf() as never, {
        file: customFile,
        forceDocument: false,
        attributes: [
          new Api.DocumentAttributeAudio({
            voice: false,
            duration,
            title,
            performer: performer || undefined,
          }),
          new Api.DocumentAttributeFilename({fileName: safeName}),
        ],
        progressCallback: (progress: number) => {
          if (onProgress) {
            onProgress(Math.min(100, Math.max(0, Math.round(progress * 100))));
          }
        },
      });
      if (this.isGhostOnlineHidden()) {
        this.scheduleForceOffline(400);
      }
      return this.mapGramMessage(sent as unknown as Api.Message, savedChatId);
    } catch (err: unknown) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  // ===================== REAL MTPROTO STICKERS =====================

  /**
   * Downloads a received sticker message directly via client.downloadMedia(message.media)
   * and caches it by document ID.
   */
  public async downloadStickerMessageUrl(
    msg: ChatMessage
  ): Promise<{url: string; mimeType: string} | null> {
    const docId = msg.media?.docId;
    if (docId) {
      const cached = this.stickerUrlCache.get(docId);
      if (cached) return cached;
    }
    const cacheKey = docId ? `sticker_${docId}` : `sticker_${msg.chatId}_${msg.id}`;
    const fallbackMime =
      msg.media?.mimeType === 'application/x-tgsticker'
        ? 'image/webp'
        : msg.media?.mimeType || 'image/webp';

    try {
      const idbRecord = await getMediaRecordFromCache(cacheKey);
      if (idbRecord && idbRecord.buffer && idbRecord.buffer.byteLength > 0) {
        const idbUrl = await getMediaFromCache(cacheKey);
        if (idbUrl) {
          const entry = {url: idbUrl, mimeType: idbRecord.mimeType || fallbackMime};
          if (docId) this.stickerUrlCache.set(docId, entry);
          if (idbUrl.startsWith('data:')) {
            cacheMessageMediaDataUrl(msg.chatId, msg.id, idbUrl);
          }
          return entry;
        }
      }
    } catch {
      // ignore IndexedDB read error
    }

    if (!this.client || !msg.rawMessage) return null;
    const rawMsg = msg.rawMessage as Api.Message;
    if (
      !(rawMsg.media instanceof Api.MessageMediaDocument) ||
      !(rawMsg.media.document instanceof Api.Document)
    ) {
      return null;
    }

    const doc = rawMsg.media.document;
    const isTgs = doc.mimeType === 'application/x-tgsticker';
    const mimeType = isTgs ? 'image/webp' : doc.mimeType || 'image/webp';

    try {
      const url = await downloadAndCacheTelegramMedia(
        this.client,
        new Api.MessageMediaDocument({document: doc}),
        cacheKey,
        mimeType,
        'stickers',
        undefined,
        isTgs ? 0 : undefined
      );
      if (!url) return null;
      const entry = {url, mimeType};
      if (docId) this.stickerUrlCache.set(docId, entry);
      if (url.startsWith('data:')) {
        cacheMessageMediaDataUrl(msg.chatId, msg.id, url);
      }
      return entry;
    } catch {
      return null;
    }
  }

  public async sendSticker(
    chatId: string,
    stickerDoc: Api.Document,
    replyToMsgId?: number,
    options?: {silent?: boolean; scheduleDate?: number}
  ): Promise<ChatMessage | null> {
    if (!this.client) throw new Error('Клиент не подключён');
    await this.ensureConnected();
    const peer = this.resolvePeer(chatId);
    try {
      const inputPeer = await this.client.getInputEntity(
        peer as Parameters<TelegramClient['getInputEntity']>[0]
      );
      const sent = await this.client.sendFile(inputPeer as never, {
        file: stickerDoc,
        replyTo: replyToMsgId,
        ...(options?.silent ? {silent: true} : {}),
        ...(options?.scheduleDate ? {scheduleDate: options.scheduleDate} : {}),
      });
      if (this.isGhostOnlineHidden()) {
        this.scheduleForceOffline(400);
      }
      return this.preserveReplyMeta(
        this.mapGramMessage(sent as unknown as Api.Message, chatId, 0, {
          forceUnread: true,
        }),
        replyToMsgId
      );
    } catch (err: unknown) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  // ===================== GHOST MODE & MEDIA =====================

  public async setOfflineStatus(offline: boolean): Promise<void> {
    if (!this.client || !this.client.connected) return;
    const effectiveOffline = this.isGhostOnlineHidden() ? true : offline;
    try {
      await this.client.invoke(new Api.account.UpdateStatus({offline: effectiveOffline}));
    } catch {
      // ignore status errors
    }
  }

  public async handleGhostMode(
    currentChatId: string | null,
    isGhost: boolean
  ): Promise<boolean> {
    if (!this.client) return false;
    if (isGhost) {
      await this.setOfflineStatus(true);
      return true;
    }
    if (currentChatId) {
      return this.markChatAsRead(currentChatId, true);
    }
    return false;
  }

  public async markChatAsRead(
    chatId: string,
    forceManual = false,
    clearMentions = false,
    clearUnreadMark = false
  ): Promise<boolean> {
    if (!this.client) return false;
    if (resolveGhostForChat(this.ghost, chatId).hideRead && !forceManual) return false;
    try {
      const peer = this.resolvePeer(chatId);
      await this.client.markAsRead(peer as never);
      if (clearMentions || clearUnreadMark) {
        try {
          const inputPeer = await this.client.getInputEntity(
            peer as Parameters<TelegramClient['getInputEntity']>[0]
          );
          if (clearMentions) {
            try {
              await this.client.invoke(new Api.messages.ReadMentions({peer: inputPeer}));
            } catch {
              // ignore ReadMentions errors on chats that don't support it
            }
          }
          if (clearUnreadMark) {
            try {
              await this.client.invoke(
                new Api.messages.MarkDialogUnread({
                  peer: inputPeer,
                  unread: false,
                })
              );
            } catch {
              // ignore MarkDialogUnread errors on unsupported peers
            }
          }
        } catch {
          // ignore input entity lookup failure
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  public async markDialogsAsRead(
    items: Array<{id: string; unreadCount: number; unreadMentionsCount?: number; unreadMark?: boolean}>,
    forceManual = true
  ): Promise<{succeededIds: string[]; failedIds: string[]}> {
    if (!this.client || items.length === 0) {
      return {succeededIds: [], failedIds: items.map((i) => i.id)};
    }
    try {
      await this.ensureConnected();
    } catch {
      return {succeededIds: [], failedIds: items.map((i) => i.id)};
    }
    const succeededIds: string[] = [];
    const failedIds: string[] = [];
    const queue = [...items];
    const workerCount = Math.min(4, queue.length);

    const runWorker = async () => {
      while (queue.length > 0) {
        const item = queue.shift();
        if (!item) break;
        const ok = await this.markChatAsRead(
          item.id,
          forceManual,
          (item.unreadMentionsCount ?? 0) > 0,
          Boolean(item.unreadMark)
        );
        if (ok) {
          succeededIds.push(item.id);
        } else {
          failedIds.push(item.id);
        }
      }
    };

    await Promise.all(Array.from({length: workerCount}, () => runWorker()));
    return {succeededIds, failedIds};
  }

  public async votePoll(
    chatId: string,
    msgId: number,
    options: Uint8Array[]
  ): Promise<boolean> {
    if (!this.client || !chatId || !msgId) return false;
    try {
      await this.ensureConnected();
      const peer = this.resolvePeer(chatId);
      const inputPeer = await this.client.getInputEntity(
        peer as Parameters<TelegramClient['getInputEntity']>[0]
      );
      const result = await this.client.invoke(
        new Api.messages.SendVote({
          peer: inputPeer,
          msgId,
          options: options.map((opt) => Buffer.from(opt)),
        })
      );
      let handledUpdate = false;
      const updatesList = (result as {updates?: unknown[]})?.updates;
      if (Array.isArray(updatesList)) {
        for (const u of updatesList) {
          if (u instanceof Api.UpdateMessagePoll && u.pollId && u.results) {
            const parsed = parsePollResultsUpdate(u.results);
            if (parsed) {
              handledUpdate = true;
              this.callbacks.onPollUpdated?.(u.pollId.toString(), parsed);
            }
          }
        }
      }
      if (!handledUpdate) {
        try {
          const fresh = await this.client.invoke(
            new Api.messages.GetPollResults({
              peer: inputPeer,
              msgId,
            })
          );
          const freshUpdates = (fresh as {updates?: unknown[]})?.updates;
          if (Array.isArray(freshUpdates)) {
            for (const u of freshUpdates) {
              if (u instanceof Api.UpdateMessagePoll && u.pollId && u.results) {
                const parsed = parsePollResultsUpdate(u.results);
                if (parsed) {
                  this.callbacks.onPollUpdated?.(u.pollId.toString(), parsed);
                }
              }
            }
          }
        } catch {
          // ignore fallback poll results error
        }
      }
      return true;
    } catch (err) {
      console.warn('votePoll failed:', err);
      return false;
    }
  }

  public async sendPoll(
    chatId: string,
    params: {
      question: string;
      options: string[];
      anonymous: boolean;
      multipleChoice: boolean;
      quiz: boolean;
      correctOptionIndex?: number;
      solution?: string;
      replyToMsgId?: number;
    }
  ): Promise<ChatMessage | null> {
    if (!chatId) {
      throw new Error('Не указан чат для отправки опроса');
    }
    const question = params.question.trim();
    const cleanedOptions = params.options.map((o) => o.trim()).filter(Boolean);
    if (!question) {
      throw new Error('Введите вопрос опроса');
    }
    if (cleanedOptions.length < 2) {
      throw new Error('Добавьте минимум 2 варианта ответа');
    }
    const uniqueOptions = new Set(cleanedOptions.map((o) => o.toLowerCase()));
    if (uniqueOptions.size !== cleanedOptions.length) {
      throw new Error('Варианты ответа не должны повторяться');
    }
    if (!this.client) {
      throw new Error('Нет подключения к Telegram. Повторите попытку.');
    }

    try {
      await this.ensureConnected();
      const peer = this.resolvePeer(chatId);
      const inputPeer = await this.client.getInputEntity(
        peer as Parameters<TelegramClient['getInputEntity']>[0]
      );
      if (
        inputPeer instanceof Api.InputPeerSelf ||
        inputPeer instanceof Api.InputPeerUser
      ) {
        throw new Error(
          'В Telegram создавать опросы можно только в группах и каналах. В личных чатах и «Избранном» это не поддерживается.'
        );
      }

      const randomId = bigInt(Date.now())
        .multiply(1_000_000)
        .add(Math.floor(Math.random() * 1_000_000));
      const pollId = bigInt(Date.now())
        .multiply(1000)
        .add(Math.floor(Math.random() * 1000));

      const answers = cleanedOptions.map(
        (text, idx) =>
          new Api.PollAnswer({
            text: new Api.TextWithEntities({text, entities: []}),
            option: Buffer.from(String(idx)),
          })
      );

      const poll = new Api.Poll({
        id: pollId,
        question: new Api.TextWithEntities({text: question, entities: []}),
        answers,
        publicVoters: !params.anonymous,
        multipleChoice: params.quiz ? false : params.multipleChoice,
        quiz: params.quiz,
        hash: bigInt(0),
      });

      const correctIdx =
        params.quiz &&
        typeof params.correctOptionIndex === 'number' &&
        params.correctOptionIndex >= 0 &&
        params.correctOptionIndex < answers.length
          ? params.correctOptionIndex
          : undefined;

      const media = new Api.InputMediaPoll({
        poll,
        ...(correctIdx !== undefined ? {correctAnswers: [correctIdx]} : {}),
        ...(params.quiz && params.solution?.trim()
          ? {solution: params.solution.trim(), solutionEntities: []}
          : {}),
      });

      const result = await this.client.invoke(
        new Api.messages.SendMedia({
          peer: inputPeer,
          media,
          message: '',
          randomId,
          ...(params.replyToMsgId
            ? {replyTo: new Api.InputReplyToMessage({replyToMsgId: params.replyToMsgId})}
            : {}),
        })
      );

      let mapped: ChatMessage | null = null;
      const updatesList = (result as {updates?: unknown[]})?.updates;
      if (Array.isArray(updatesList)) {
        for (const u of updatesList) {
          if (
            u instanceof Api.UpdateNewMessage ||
            u instanceof Api.UpdateNewChannelMessage
          ) {
            const msg = u.message as unknown as Api.Message;
            if (msg && typeof msg.id === 'number') {
              const candidate = this.mapGramMessage(msg, chatId);
              if (candidate) {
                mapped = candidate;
                this.callbacks.onNewMessage?.(candidate);
                break;
              }
            }
          }
        }
      }
      return mapped;
    } catch (err) {
      const raw = extractErrorMessage(err);
      if (raw.includes('MEDIA_INVALID')) {
        throw new Error(
          'Не удалось создать опрос в этом чате. В Telegram опросы поддерживаются только в группах и каналах.'
        );
      }
      throw new Error(humanizeTelegramError(raw));
    }
  }

  public async sendLocation(
    chatId: string,
    lat: number,
    lng: number,
    accuracyRadius?: number,
    replyToMsgId?: number
  ): Promise<ChatMessage | null> {
    if (!chatId || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw new Error('Некорректные координаты геопозиции');
    }
    if (!this.client) {
      throw new Error('Нет подключения к Telegram. Повторите попытку.');
    }
    const safeLat = Math.max(-90, Math.min(90, lat));
    const safeLng = Math.max(-180, Math.min(180, lng));
    try {
      await this.ensureConnected();
      const peer = this.resolvePeer(chatId);
      const inputPeer = await this.client.getInputEntity(
        peer as Parameters<TelegramClient['getInputEntity']>[0]
      );
      const randomId = bigInt(Date.now())
        .multiply(1_000_000)
        .add(Math.floor(Math.random() * 1_000_000));
      const geoPoint = new Api.InputGeoPoint({
        lat: safeLat,
        long: safeLng,
        ...(typeof accuracyRadius === 'number' && Number.isFinite(accuracyRadius) && accuracyRadius > 0
          ? {accuracyRadius: Math.round(accuracyRadius)}
          : {}),
      });
      const result = await this.client.invoke(
        new Api.messages.SendMedia({
          peer: inputPeer,
          media: new Api.InputMediaGeoPoint({geoPoint}),
          message: '',
          randomId,
          ...(replyToMsgId
            ? {replyTo: new Api.InputReplyToMessage({replyToMsgId})}
            : {}),
        })
      );

      let mapped: ChatMessage | null = null;
      const updatesList = (result as {updates?: unknown[]})?.updates;
      if (Array.isArray(updatesList)) {
        for (const u of updatesList) {
          if (
            u instanceof Api.UpdateNewMessage ||
            u instanceof Api.UpdateNewChannelMessage
          ) {
            const msg = u.message as unknown as Api.Message;
            if (msg && typeof msg.id === 'number') {
              const candidate = this.mapGramMessage(msg, chatId);
              if (candidate) {
                mapped = candidate;
                this.callbacks.onNewMessage?.(candidate);
                break;
              }
            }
          }
        }
      }
      if (!mapped && result instanceof Api.UpdateShortSentMessage && typeof result.id === 'number') {
        mapped = {
          id: result.id,
          chatId,
          text: '',
          date: typeof result.date === 'number' ? result.date : Math.floor(Date.now() / 1000),
          out: true,
          senderId: this.me?.id,
          isRead: false,
          replyToMsgId,
          richMedia: {kind: 'geo', lat, lng},
        };
        this.callbacks.onNewMessage?.(mapped);
      }
      return mapped;
    } catch (err) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  public async sendContact(
    chatId: string,
    contact: {
      firstName: string;
      lastName?: string;
      phoneNumber: string;
      userId?: string;
    },
    replyToMsgId?: number,
    options?: {silent?: boolean; topMsgId?: number}
  ): Promise<ChatMessage | null> {
    if (!this.client) throw new Error('Клиент не подключён');
    const cleanFirstName = contact.firstName.trim();
    const cleanLastName = (contact.lastName ?? '').trim();
    const rawPhone = contact.phoneNumber.trim();
    const hasPlus = rawPhone.startsWith('+');
    const phoneDigits = rawPhone.replace(/\D/g, '');
    if (!cleanFirstName) {
      throw new Error('Укажите имя контакта');
    }
    if (!phoneDigits) {
      throw new Error('Укажите корректный номер телефона');
    }
    const cleanPhone = hasPlus ? `+${phoneDigits}` : phoneDigits;

    try {
      await this.ensureConnected();
      const peer = this.resolvePeer(chatId);
      const inputPeer = await this.client.getInputEntity(
        peer as Parameters<TelegramClient['getInputEntity']>[0]
      );
      const randomId = bigInt(Date.now())
        .multiply(1_000_000)
        .add(Math.floor(Math.random() * 1_000_000));
      const replyTo =
        replyToMsgId || options?.topMsgId
          ? new Api.InputReplyToMessage({
              replyToMsgId: replyToMsgId || options!.topMsgId!,
              ...(options?.topMsgId ? {topMsgId: options.topMsgId} : {}),
            })
          : undefined;

      const result = await this.client.invoke(
        new Api.messages.SendMedia({
          peer: inputPeer,
          media: new Api.InputMediaContact({
            firstName: cleanFirstName,
            lastName: cleanLastName,
            phoneNumber: cleanPhone,
            vcard: '',
          }),
          message: '',
          randomId,
          silent: Boolean(options?.silent),
          ...(replyTo ? {replyTo} : {}),
        })
      );

      // Register any users/chats returned alongside the sent message so the contact avatar loads immediately
      const resUsers = (result as {users?: unknown[]})?.users;
      if (Array.isArray(resUsers) && resUsers.length > 0) {
        const entries: Array<{id: string; entity: Api.TypeUser | Api.TypeChat}> = [];
        for (const u of resUsers) {
          if (u instanceof Api.User && u.id) {
            entries.push({id: u.id.toString(), entity: u});
          }
        }
        if (entries.length > 0) {
          this.registerEntities(entries);
        }
      }

      let mapped: ChatMessage | null = null;
      const updatesList = (result as {updates?: unknown[]})?.updates;
      if (Array.isArray(updatesList)) {
        for (const u of updatesList) {
          if (
            u instanceof Api.UpdateNewMessage ||
            u instanceof Api.UpdateNewChannelMessage
          ) {
            const msg = u.message as unknown as Api.Message;
            if (msg && typeof msg.id === 'number') {
              const candidate = this.mapGramMessage(msg, chatId);
              if (candidate) {
                mapped = candidate;
                this.callbacks.onNewMessage?.(candidate);
                break;
              }
            }
          }
        }
      }
      if (!mapped && result instanceof Api.UpdateShortSentMessage && typeof result.id === 'number') {
        mapped = {
          id: result.id,
          chatId,
          text: '',
          date: typeof result.date === 'number' ? result.date : Math.floor(Date.now() / 1000),
          out: true,
          senderId: this.me?.id,
          isRead: false,
          replyToMsgId,
          richMedia: {
            kind: 'contact',
            firstName: cleanFirstName,
            lastName: cleanLastName,
            phoneNumber: cleanPhone,
            userId: contact.userId && contact.userId !== '0' ? contact.userId : undefined,
          },
        };
        this.callbacks.onNewMessage?.(mapped);
      }
      return mapped;
    } catch (err) {
      throw new Error(humanizeTelegramError(extractErrorMessage(err)));
    }
  }

  public async saveDraft(
    chatId: string,
    text: string,
    replyToMsgId?: number,
    customEmojiEntities?: CustomEmojiEntityRef[]
  ): Promise<boolean> {
    if (!this.client || !chatId) return false;
    try {
      await this.ensureConnected();
      const peer = this.resolvePeer(chatId);
      const inputPeer = await this.client.getInputEntity(
        peer as Parameters<TelegramClient['getInputEntity']>[0]
      );
      const cleanText = text ?? '';
      const entities: Api.TypeMessageEntity[] = [];
      if (cleanText && customEmojiEntities && customEmojiEntities.length > 0) {
        for (const ce of customEmojiEntities) {
          if (!ce.documentId || ce.length <= 0 || ce.offset < 0) continue;
          try {
            entities.push(
              new Api.MessageEntityCustomEmoji({
                offset: ce.offset,
                length: ce.length,
                documentId: bigInt(ce.documentId),
              })
            );
          } catch {
            // ignore malformed custom emoji entity
          }
        }
      }
      await this.client.invoke(
        new Api.messages.SaveDraft({
          peer: inputPeer,
          message: cleanText,
          ...(entities.length > 0 ? {entities} : {}),
          ...(typeof replyToMsgId === 'number' && replyToMsgId > 0
            ? {replyTo: new Api.InputReplyToMessage({replyToMsgId})}
            : {}),
        })
      );
      return true;
    } catch {
      return false;
    }
  }

  private parseDraftFromApi(chatId: string, rawDraft: unknown): MessageDraft | null {
    if (!chatId || !rawDraft || typeof rawDraft !== 'object') return null;
    if (rawDraft instanceof Api.DraftMessageEmpty) return null;
    if (!(rawDraft instanceof Api.DraftMessage)) return null;
    const text = typeof rawDraft.message === 'string' ? rawDraft.message : '';
    const replyTo = rawDraft.replyTo as {replyToMsgId?: number} | undefined;
    const replyToMsgId =
      typeof replyTo?.replyToMsgId === 'number' && replyTo.replyToMsgId > 0
        ? replyTo.replyToMsgId
        : undefined;
    if (!text.trim() && !replyToMsgId) return null;
    let customEmojiEntities: CustomEmojiEntityRef[] = [];
    try {
      customEmojiEntities = extractCustomEmojiEntities(rawDraft.entities);
    } catch {
      customEmojiEntities = [];
    }
    return {
      chatId,
      text,
      replyToMsgId,
      customEmojiEntities:
        customEmojiEntities.length > 0 ? customEmojiEntities : undefined,
      date:
        typeof rawDraft.date === 'number' && rawDraft.date > 0
          ? rawDraft.date
          : Math.floor(Date.now() / 1000),
      synced: true,
    };
  }

  public async getAllDrafts(): Promise<MessageDraft[]> {
    if (!this.client) return [];
    try {
      await this.ensureConnected();
      const res = await this.client.invoke(new Api.messages.GetAllDrafts());
      const out: MessageDraft[] = [];
      const updatesList = (res as {updates?: unknown[]})?.updates;
      if (Array.isArray(updatesList)) {
        for (const u of updatesList) {
          if (u instanceof Api.UpdateDraftMessage) {
            const chatId = peerIdToChatId(u.peer);
            if (!chatId) continue;
            const parsed = this.parseDraftFromApi(chatId, u.draft);
            if (parsed) out.push(parsed);
          }
        }
      }
      return out;
    } catch {
      return [];
    }
  }

  private prefetchRunning = false;

  public prefetchDialogsStartup(dialogs: ChatDialog[], limit = 25): void {
    if (this.prefetchRunning || !this.client || !Array.isArray(dialogs) || dialogs.length === 0) {
      return;
    }
    this.prefetchRunning = true;
    const accountId = this.me?.id;
    const targets = dialogs.slice(0, Math.max(1, Math.min(30, limit)));
    void (async () => {
      try {
        // Warm avatars first in small low-priority batches (no UI blocking)
        for (let i = 0; i < targets.length; i += 4) {
          if (!this.client?.connected) break;
          const chunk = targets.slice(i, i + 4);
          await Promise.all(
            chunk.map((d) =>
              this.getAvatarDataUrl(d.id).catch(() => undefined)
            )
          );
        }

        // Prefetch recent messages for top dialogs so opening any chat is instantaneous
        const msgTargets = targets.slice(0, Math.min(20, targets.length));
        for (const d of msgTargets) {
          if (!this.client?.connected) break;
          const existing = getCachedMessagesForChat(d.id, accountId);
          const maxCached = existing.reduce((mx, m) => (m.id > mx ? m.id : mx), 0);
          const dialogTop = typeof d.lastMessageId === 'number' ? d.lastMessageId : 0;
          if (existing.length >= 20 && (dialogTop === 0 || maxCached >= dialogTop)) {
            continue;
          }
          try {
            const fetched = await this.getMessages(d.id, 30, d.readOutboxMaxId ?? 0);
            if (fetched.length > 0) {
              saveCachedMessagesBatch(d.id, fetched, accountId);
            }
          } catch {
            // ignore individual dialog prefetch errors
          }
          await new Promise((r) => window.setTimeout(r, 140));
        }
      } finally {
        this.prefetchRunning = false;
      }
    })();
  }

  public async sendTyping(chatId: string): Promise<void> {
    if (!this.client || this.ghost.hideTyping || this.ghost.hideOnline) return;
    try {
      const peer = this.resolvePeer(chatId);
      const inputPeer = await this.client.getInputEntity(
        peer as Parameters<TelegramClient['getInputEntity']>[0]
      );
      await this.client.invoke(
        new Api.messages.SetTyping({
          peer: inputPeer,
          action: new Api.SendMessageTypingAction(),
        })
      );
    } catch {
      // ignore typing errors
    }
  }

  public async sendRecordAudioAction(chatId: string): Promise<void> {
    if (!this.client || this.ghost.hideTyping || this.ghost.hideOnline) return;
    try {
      const peer = this.resolvePeer(chatId);
      const inputPeer = await this.client.getInputEntity(
        peer as Parameters<TelegramClient['getInputEntity']>[0]
      );
      await this.client.invoke(
        new Api.messages.SetTyping({
          peer: inputPeer,
          action: new Api.SendMessageRecordAudioAction(),
        })
      );
    } catch {
      // ignore action errors
    }
  }

  public onProfilePhotoChange(
    listener: (entityId: string, url: string | null) => void
  ): () => void {
    this.profilePhotoListeners.add(listener);
    return () => {
      this.profilePhotoListeners.delete(listener);
    };
  }

  public onEntityAvailable(listener: (entityId: string) => void): () => void {
    this.entityReadyListeners.add(listener);
    return () => {
      this.entityReadyListeners.delete(listener);
    };
  }

  public registerEntities(entries: Array<{id: string; entity: unknown}>): void {
    for (const {id, entity} of entries) {
      if (!id || !entity || typeof entity !== 'object') continue;
      const existing = this.entityMap.get(id) as {min?: boolean} | undefined;
      const incoming = entity as {min?: boolean};
      // Don't overwrite a full non-min entity with a min entity
      if (existing && !existing.min && incoming.min) continue;
      const wasMissingOrMin = !existing || Boolean(existing.min && !incoming.min);
      this.entityMap.set(id, entity);
      if (wasMissingOrMin) {
        // Clear stale null cache / cooldown caused by trying to fetch photo before entity existed
        if (this.profilePhotoCache.get(id) === null) {
          this.profilePhotoCache.delete(id);
        }
        this.failedPhotoRetryAt.delete(id);
        this.entityReadyListeners.forEach((listener) => {
          try {
            listener(id);
          } catch {
            // ignore listener error
          }
        });
      }
    }
  }

  public async prefetchEntity(entityId: string): Promise<void> {
    const trimmed = entityId.trim();
    if (!trimmed || !this.client) return;
    const cached = this.resolvePeer(trimmed);
    if (cached && !(cached as {min?: boolean}).min) return;
    try {
      await this.ensureConnected();
      const arg = /^-?\d+$/.test(trimmed) ? bigInt(trimmed) : trimmed;
      const entity = await this.client.getEntity(arg as unknown as Parameters<TelegramClient['getInputEntity']>[0]);
      if (entity) {
        this.registerEntities([{id: trimmed, entity}]);
      }
    } catch {
      // ignore; getFullProfile handles fallback lookup
    }
  }

  public getCachedProfilePhotoUrl(entityId: string): string | null {
    if (!entityId) return null;
    return this.profilePhotoCache.get(entityId) ?? null;
  }

  public getCachedProfilePhotoBigUrl(entityId: string): string | null {
    if (!entityId) return null;
    return this.profilePhotoBigCache.get(entityId) ?? null;
  }

  public setCachedChatAvatar(entityId: string, jpegBlob: Blob): string {
    const cleanId = String(entityId || '').trim();
    const photoUrl = URL.createObjectURL(jpegBlob);
    if (!cleanId) return photoUrl;
    const prevSmall = this.profilePhotoCache.get(cleanId);
    const prevBig = this.profilePhotoBigCache.get(cleanId);
    this.profilePhotoCache.set(cleanId, photoUrl);
    this.profilePhotoBigCache.set(cleanId, photoUrl);
    this.failedPhotoRetryAt.delete(cleanId);
    void jpegBlob
      .arrayBuffer()
      .then((buf) => saveMediaToCache(`avatar_${cleanId}`, buf, 'image/jpeg', 'files'))
      .catch(() => undefined);
    this.emitProfilePhotoChange(cleanId, photoUrl);
    if (prevSmall && prevSmall.startsWith('blob:') && prevSmall !== photoUrl) {
      window.setTimeout(() => URL.revokeObjectURL(prevSmall), 3000);
    }
    if (prevBig && prevBig.startsWith('blob:') && prevBig !== photoUrl && prevBig !== prevSmall) {
      window.setTimeout(() => URL.revokeObjectURL(prevBig), 3000);
    }
    return photoUrl;
  }

  private emitProfilePhotoChange(entityId: string, url: string | null): void {
    this.profilePhotoListeners.forEach((listener) => {
      try {
        listener(entityId, url);
      } catch {
        // ignore listener error
      }
    });
  }

  private toNonEmptyUint8(result: unknown): Uint8Array | null {
    if (!result) return null;
    if (result instanceof Uint8Array) {
      return result.byteLength > 0 ? result : null;
    }
    if (typeof result === 'string' && result.length > 0) {
      const buf = new Uint8Array(Buffer.from(result));
      return buf.byteLength > 0 ? buf : null;
    }
    return null;
  }

  private toInputUser(
    inputEntity: unknown,
    isSelf = false
  ): Api.TypeInputUser | null {
    if (isSelf) {
      return new Api.InputUserSelf();
    }
    if (!inputEntity || typeof inputEntity !== 'object') {
      return null;
    }
    if (
      inputEntity instanceof Api.InputUserSelf ||
      inputEntity instanceof Api.InputUser ||
      inputEntity instanceof Api.InputUserFromMessage
    ) {
      return inputEntity;
    }
    if (inputEntity instanceof Api.InputPeerSelf) {
      return new Api.InputUserSelf();
    }
    if (inputEntity instanceof Api.InputPeerUser) {
      return new Api.InputUser({
        userId: inputEntity.userId,
        accessHash: inputEntity.accessHash,
      });
    }
    if (inputEntity instanceof Api.InputPeerUserFromMessage) {
      return new Api.InputUserFromMessage({
        peer: inputEntity.peer,
        msgId: inputEntity.msgId,
        userId: inputEntity.userId,
      });
    }
    const raw = inputEntity as {
      className?: string;
      userId?: bigInt.BigInteger;
      accessHash?: bigInt.BigInteger;
      peer?: Api.TypeInputPeer;
      msgId?: number;
    };
    if (raw.className === 'InputPeerSelf' || raw.className === 'InputUserSelf') {
      return new Api.InputUserSelf();
    }
    if (raw.className === 'InputPeerUser' && raw.userId !== undefined && raw.accessHash !== undefined) {
      return new Api.InputUser({
        userId: raw.userId,
        accessHash: raw.accessHash,
      });
    }
    if (
      raw.className === 'InputPeerUserFromMessage' &&
      raw.peer &&
      raw.msgId !== undefined &&
      raw.userId !== undefined
    ) {
      return new Api.InputUserFromMessage({
        peer: raw.peer,
        msgId: raw.msgId,
        userId: raw.userId,
      });
    }
    return null;
  }

  private selectBestStaticPhotoSize(
    photo: Api.Photo,
    preferSmall = false
  ): {thumbSize: string; fileSize: number} | null {
    const sizes = Array.isArray(photo.sizes) ? photo.sizes : [];
    const candidates: Array<{thumbSize: string; area: number; fileSize: number}> = [];
    for (const s of sizes) {
      if (s instanceof Api.PhotoSizeProgressive) {
        const maxSize = Array.isArray(s.sizes) && s.sizes.length > 0
          ? Math.max(...s.sizes)
          : 0;
        candidates.push({
          thumbSize: s.type,
          area: (Number(s.w) || 0) * (Number(s.h) || 0),
          fileSize: Number(maxSize) || 0,
        });
      } else if (s instanceof Api.PhotoSize) {
        candidates.push({
          thumbSize: s.type,
          area: (Number(s.w) || 0) * (Number(s.h) || 0),
          fileSize: Number(s.size) || 0,
        });
      }
    }
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => {
      const areaDiff = a.area - b.area;
      if (areaDiff !== 0) return areaDiff;
      return a.fileSize - b.fileSize;
    });
    if (preferSmall) {
      // Pick 'a'/'m' (~160-320px) when available, otherwise the smallest static size
      const small =
        candidates.find((c) => c.thumbSize === 'a') ??
        candidates.find((c) => c.thumbSize === 'm') ??
        candidates[0];
      return {thumbSize: small.thumbSize, fileSize: small.fileSize};
    }
    const largest = candidates[candidates.length - 1];
    return {thumbSize: largest.thumbSize, fileSize: largest.fileSize};
  }

  private async downloadStaticPhotoBytes(
    client: TelegramClient,
    photo: Api.Photo,
    preferSmall = false
  ): Promise<Uint8Array | null> {
    const chosen = this.selectBestStaticPhotoSize(photo, preferSmall);
    if (chosen?.thumbSize) {
      try {
        const location = new Api.InputPhotoFileLocation({
          id: photo.id,
          accessHash: photo.accessHash,
          fileReference: photo.fileReference,
          thumbSize: chosen.thumbSize,
        });
        const raw = await client.downloadFile(location, {
          dcId: photo.dcId,
          fileSize: chosen.fileSize > 0 ? bigInt(chosen.fileSize) : undefined,
        });
        const bytes = this.toNonEmptyUint8(raw);
        if (bytes) return bytes;
      } catch {
        // fall through to cached/stripped size or media fallback
      }
    }
    // Fallback for photos that only expose PhotoCachedSize / PhotoStrippedSize (still excluding videoSizes)
    const sizes = Array.isArray(photo.sizes) ? photo.sizes : [];
    const staticOnly = sizes.filter(
      (s) =>
        !(s instanceof Api.PhotoSizeEmpty) &&
        !(s instanceof Api.PhotoPathSize) &&
        !(s instanceof Api.VideoSize)
    );
    if (staticOnly.length > 0) {
      try {
        const clone = new Api.Photo({
          ...photo,
          sizes: staticOnly,
          videoSizes: undefined,
        });
        const raw = await client.downloadMedia(new Api.MessageMediaPhoto({photo: clone}));
        const bytes = this.toNonEmptyUint8(raw);
        if (bytes) return bytes;
      } catch {
        // ignore
      }
    }
    return null;
  }

  private async tryFetchUserPhotoFallback(
    peer: unknown,
    entityId: string,
    preferSmall = true
  ): Promise<{bytes: Uint8Array | null; confirmedEmpty: boolean}> {
    if (!this.client) return {bytes: null, confirmedEmpty: false};
    try {
      const isSelf =
        entityId === 'me' ||
        peer === 'me' ||
        Boolean(this.me?.id && entityId === this.me.id);

      let inputUser: Api.TypeInputUser | null = isSelf
        ? new Api.InputUserSelf()
        : null;

      if (!inputUser) {
        let inputEntity =
          peer && typeof peer === 'object'
            ? await this.client
                .getInputEntity(peer as Parameters<TelegramClient['getInputEntity']>[0])
                .catch(() => null)
            : await this.client
                .getInputEntity(entityId as Parameters<TelegramClient['getInputEntity']>[0])
                .catch(() => null);

        const isMinPeer = Boolean((peer as {min?: boolean} | null)?.min);
        if (
          (!inputEntity || isMinPeer) &&
          /^\d+$/.test(entityId) &&
          this.senderMessageContext.has(entityId)
        ) {
          const ctx = this.senderMessageContext.get(entityId)!;
          const chatPeer = await this.resolveHistoryInputPeer(ctx.chatId).catch(() => null);
          if (chatPeer) {
            inputEntity = new Api.InputPeerUserFromMessage({
              peer: chatPeer,
              msgId: ctx.msgId,
              userId: bigInt(entityId),
            });
          }
        }
        inputUser = this.toInputUser(inputEntity, false);
      }

      if (!inputUser) return {bytes: null, confirmedEmpty: false};

      const res = await this.client.invoke(
        new Api.photos.GetUserPhotos({
          userId: inputUser,
          offset: 0,
          maxId: bigInt.zero,
          limit: 1,
        })
      );
      const photos =
        res && 'photos' in res && Array.isArray(res.photos) ? res.photos : [];
      if (photos.length === 0) {
        return {bytes: null, confirmedEmpty: true};
      }
      const latest = this.extractApiPhoto(photos[0]);
      if (!latest) {
        return {bytes: null, confirmedEmpty: false};
      }
      // Download strictly static JPEG photo size (never videoSizes MP4!)
      const activeClient = this.client;
      let bytes = await enqueueWsDownload(
        () => this.downloadStaticPhotoBytes(activeClient, latest, preferSmall),
        'normal',
        12_000
      ).catch(() => null);
      if (!bytes && preferSmall) {
        bytes = await enqueueWsDownload(
          () => this.downloadStaticPhotoBytes(activeClient, latest, false),
          'normal',
          12_000
        ).catch(() => null);
      }
      return {bytes, confirmedEmpty: false};
    } catch {
      return {bytes: null, confirmedEmpty: false};
    }
  }

  public preloadCachedAvatars(): Promise<void> {
    if (this.avatarsPreloadPromise) return this.avatarsPreloadPromise;
    this.avatarsPreloadPromise = preloadCachedMediaByPrefix('avatar_', 800)
      .then((items) => {
        for (const {key, url} of items) {
          const entityId = key.slice('avatar_'.length);
          if (!entityId) continue;
          const prev = this.profilePhotoCache.get(entityId);
          if (!prev) {
            this.profilePhotoCache.set(entityId, url);
            this.failedPhotoRetryAt.delete(entityId);
            this.emitProfilePhotoChange(entityId, url);
          }
        }
      })
      .catch(() => {});
    return this.avatarsPreloadPromise;
  }

  public prefetchAvatars(
    entityIds: string[],
    priority: WsDownloadPriority = 'normal'
  ): void {
    if (!Array.isArray(entityIds) || entityIds.length === 0) return;
    void this.preloadCachedAvatars();
    const seen = new Set<string>();
    for (const rawId of entityIds) {
      const id = (rawId || '').trim();
      if (!id || id === 'call' || seen.has(id)) continue;
      seen.add(id);
      if (this.profilePhotoCache.has(id) || this.inFlightPhotos.has(id)) continue;
      void this.getProfilePhotoUrl(id, priority);
    }
  }

  public async getProfilePhotoUrl(
    entityId: string,
    priority: WsDownloadPriority = 'low'
  ): Promise<string | null> {
    if (!entityId) return null;
    if (this.profilePhotoCache.has(entityId)) {
      return this.profilePhotoCache.get(entityId) ?? null;
    }
    const existing = this.inFlightPhotos.get(entityId);
    if (existing) return existing;

    // Warm all persisted avatars from IndexedDB (Data & Storage) into RAM once
    if (!this.avatarsPreloadPromise) {
      void this.preloadCachedAvatars();
    }

    const avatarCacheKey = `avatar_${entityId}`;
    const promise = (async (): Promise<string | null> => {
      try {
        const idbUrl = await getMediaFromCache(avatarCacheKey);
        if (idbUrl) {
          this.profilePhotoCache.set(entityId, idbUrl);
          this.failedPhotoRetryAt.delete(entityId);
          this.emitProfilePhotoChange(entityId, idbUrl);
          return idbUrl;
        }
      } catch {
        // ignore IndexedDB read error
      }

      if (!this.client) return null;
      const retryAfter = this.failedPhotoRetryAt.get(entityId);
      if (retryAfter && Date.now() < retryAfter) {
        return null;
      }

      return enqueueWsDownload(async (): Promise<string | null> => {
        try {
          if (!this.client) return null;
          if (!this.client.connected) {
            await this.ensureConnected().catch(() => {});
            if (!this.client.connected) return null;
          }
          const cachedEntity = this.entityMap.get(entityId);
          let peer: unknown = cachedEntity ?? this.resolvePeer(entityId);
          const isPositiveUserId = /^\d+$/.test(entityId) || entityId === 'me';
          if (!peer && isPositiveUserId && this.senderMessageContext.has(entityId)) {
            const ctx = this.senderMessageContext.get(entityId)!;
            const chatPeer = await this.resolveHistoryInputPeer(ctx.chatId).catch(() => null);
            if (chatPeer) {
              peer = new Api.InputPeerUserFromMessage({
                peer: chatPeer,
                msgId: ctx.msgId,
                userId: bigInt(entityId),
              });
            }
          }
          if (!peer) {
            return null;
          }

          let entityObj = peer as {
            photo?: Api.TypeUserProfilePhoto | Api.TypeChatPhoto;
            min?: boolean;
            bot?: boolean;
            className?: string;
          };
          const isUserPeer =
            peer instanceof Api.User ||
            peer instanceof Api.InputPeerUserFromMessage ||
            entityObj?.className === 'User' ||
            isPositiveUserId;
          const isBotPeer = Boolean(
            (peer instanceof Api.User && peer.bot) || entityObj?.bot
          );

          const isSelfPeer =
            entityId === 'me' ||
            Boolean(this.me?.id && entityId === this.me.id);

          // If a user/bot entity is missing, min, or has no photo field yet, try refreshing it once
          if (
            isUserPeer &&
            !(peer instanceof Api.InputPeerUserFromMessage) &&
            (!cachedEntity || entityObj?.min || entityObj?.photo === undefined)
          ) {
            try {
              const refreshTarget = isSelfPeer ? 'me' : (peer ?? entityId);
              const refreshed = await this.client.getEntity(
                refreshTarget as Parameters<TelegramClient['getEntity']>[0]
              );
              if (refreshed) {
                this.registerEntities([{id: entityId, entity: refreshed}]);
                peer = refreshed;
                entityObj = refreshed as typeof entityObj;
              }
            } catch {
              // keep existing peer
            }
          }

          const hasExplicitEmptyPhoto =
            typeof peer === 'object' &&
            !(peer instanceof Api.InputPeerUserFromMessage) &&
            entityObj.photo &&
            (entityObj.photo instanceof Api.UserProfilePhotoEmpty ||
              entityObj.photo instanceof Api.ChatPhotoEmpty);

          // For bots or self, double-check via photos.GetUserPhotos before declaring no avatar
          if (hasExplicitEmptyPhoto && !isBotPeer && !isSelfPeer && !entityObj?.min) {
            this.profilePhotoCache.set(entityId, null);
            return null;
          }

          let uint8: Uint8Array | null = null;
          let confirmedEmpty = false;

          if (!hasExplicitEmptyPhoto) {
            try {
              const result = await this.client.downloadProfilePhoto(peer as never, {
                isBig: false,
              });
              uint8 = this.toNonEmptyUint8(result);
            } catch {
              uint8 = null;
            }

            // For own profile, retry with explicit 'me' and full-size fallback
            if (!uint8 && isSelfPeer && peer !== 'me') {
              try {
                const meResult = await this.client.downloadProfilePhoto('me', {
                  isBig: false,
                });
                uint8 = this.toNonEmptyUint8(meResult);
              } catch {
                uint8 = null;
              }
            }

            // For min group members, retry with InputPeerUserFromMessage from sender context
            if (
              !uint8 &&
              isUserPeer &&
              /^\d+$/.test(entityId) &&
              !(peer instanceof Api.InputPeerUserFromMessage) &&
              this.senderMessageContext.has(entityId)
            ) {
              try {
                const ctx = this.senderMessageContext.get(entityId)!;
                const chatPeer = await this.resolveHistoryInputPeer(ctx.chatId).catch(() => null);
                if (chatPeer) {
                  const fromMsgPeer = new Api.InputPeerUserFromMessage({
                    peer: chatPeer,
                    msgId: ctx.msgId,
                    userId: bigInt(entityId),
                  });
                  const result = await this.client.downloadProfilePhoto(
                    fromMsgPeer as never,
                    {isBig: false}
                  );
                  uint8 = this.toNonEmptyUint8(result);
                }
              } catch {
                uint8 = null;
              }
            }

            // Some bots and self cross-DC accounts fail small InputPeerPhotoFileLocation downloads; try isBig: true
            if (!uint8 && (isBotPeer || isSelfPeer)) {
              try {
                const bigResult = await this.client.downloadProfilePhoto(
                  (isSelfPeer ? 'me' : peer) as never,
                  {isBig: true}
                );
                uint8 = this.toNonEmptyUint8(bigResult);
              } catch {
                uint8 = null;
              }
            }
          }

          // Fallback via photos.GetUserPhotos for self/bots/users whose photo field is missing/empty/cross-DC
          if (!uint8 && (isSelfPeer || isBotPeer || (isUserPeer && (!entityObj.photo || entityObj.min)))) {
            const fallback = await this.tryFetchUserPhotoFallback(peer, entityId, true);
            uint8 = fallback.bytes;
            confirmedEmpty = fallback.confirmedEmpty;
          } else if (hasExplicitEmptyPhoto && isBotPeer) {
            const fallback = await this.tryFetchUserPhotoFallback(peer, entityId, true);
            uint8 = fallback.bytes;
            confirmedEmpty = fallback.confirmedEmpty;
          }

          if (!uint8) {
            if (confirmedEmpty && !entityObj?.min) {
              this.profilePhotoCache.set(entityId, null);
            } else {
              // Never permanently poison cache on transient/cross-DC failure
              this.failedPhotoRetryAt.set(entityId, Date.now() + 15_000);
            }
            return null;
          }

          const ab = uint8.slice().buffer as ArrayBuffer;
          const url = await saveAndResolveMediaCacheUrl(
            avatarCacheKey,
            ab,
            'image/jpeg',
            'files'
          );
          this.profilePhotoCache.set(entityId, url);
          this.failedPhotoRetryAt.delete(entityId);
          this.emitProfilePhotoChange(entityId, url);
          return url;
        } catch {
          // Cooldown on failure so cross-DC errors never storm WebSockets
          this.failedPhotoRetryAt.set(entityId, Date.now() + 20_000);
          return null;
        }
      }, priority, 18_000).catch(() => {
        this.failedPhotoRetryAt.set(entityId, Date.now() + 20_000);
        return null;
      });
    })().finally(() => {
      if (this.inFlightPhotos.get(entityId) === promise) {
        this.inFlightPhotos.delete(entityId);
      }
    });

    this.inFlightPhotos.set(entityId, promise);
    return promise;
  }

  public async getProfilePhotoBigUrl(entityId: string): Promise<string | null> {
    if (!this.client || !entityId) return null;
    const key = this.normalizeUserIdKey(entityId);
    const cached =
      this.profilePhotoBigCache.get(entityId) ??
      (key !== entityId ? this.profilePhotoBigCache.get(key) : undefined);
    if (cached) {
      return cached;
    }
    const existing =
      this.inFlightBigPhotos.get(key) ?? this.inFlightBigPhotos.get(entityId);
    if (existing) return existing;

    const isSelf =
      entityId === 'me' || Boolean(this.me?.id && key === this.me.id);

    const promise = enqueueWsDownload(async (): Promise<string | null> => {
      try {
        if (!this.client) return null;
        if (!this.client.connected) {
          await this.ensureConnected().catch(() => {});
          if (!this.client.connected) return null;
        }
        const cachedEntity =
          this.entityMap.get(key) ?? this.entityMap.get(entityId);
        let peer: unknown = cachedEntity ?? this.resolvePeer(key);
        if (!peer && isSelf) {
          peer = 'me';
        }
        if (!peer) {
          return null;
        }

        let uint8: Uint8Array | null = null;
        try {
          const result = await this.client.downloadProfilePhoto(peer as never, {
            isBig: true,
          });
          uint8 = this.toNonEmptyUint8(result);
        } catch {
          uint8 = null;
        }

        if (!uint8 && isSelf && peer !== 'me') {
          try {
            const meResult = await this.client.downloadProfilePhoto('me', {
              isBig: true,
            });
            uint8 = this.toNonEmptyUint8(meResult);
          } catch {
            uint8 = null;
          }
        }

        if (!uint8 && (isSelf || !key.startsWith('-'))) {
          const fallback = await this.tryFetchUserPhotoFallback(peer, key, false);
          uint8 = fallback.bytes;
        }

        if (!uint8) {
          return null;
        }
        const blob = new Blob([uint8 as BlobPart], {type: 'image/jpeg'});
        const url = URL.createObjectURL(blob);
        this.profilePhotoBigCache.set(key, url);
        if (entityId !== key) {
          this.profilePhotoBigCache.set(entityId, url);
        }
        return url;
      } catch {
        return null;
      }
    }, 'high', 20_000)
      .catch(() => null)
      .finally(() => {
        if (this.inFlightBigPhotos.get(key) === promise) {
          this.inFlightBigPhotos.delete(key);
        }
        if (entityId !== key && this.inFlightBigPhotos.get(entityId) === promise) {
          this.inFlightBigPhotos.delete(entityId);
        }
      });

    this.inFlightBigPhotos.set(key, promise);
    if (entityId !== key) {
      this.inFlightBigPhotos.set(entityId, promise);
    }
    return promise;
  }

  public async downloadAvatarToGallery(
    entityId: string,
    fallbackUrl?: string
  ): Promise<{ok: boolean; message: string}> {
    try {
      let blob: Blob | null = null;

      if (this.client && entityId) {
        const client = this.client;
        const peer = this.resolvePeer(entityId);
        if (peer) {
          const result = await enqueueWsDownload(
            async () => {
              if (!client.connected) return null;
              return client.downloadProfilePhoto(peer as never, {
                isBig: true,
              });
            },
            'high',
            20_000
          );
          if (result) {
            const uint8 =
              result instanceof Uint8Array
                ? result
                : new Uint8Array(Buffer.from(result as string));
            if (uint8.byteLength > 0) {
              blob = new Blob([uint8 as BlobPart], {type: 'image/jpeg'});
            }
          }
        }
      }

      if (!blob && fallbackUrl) {
        const resp = await fetch(fallbackUrl);
        if (resp.ok) {
          blob = await resp.blob();
        }
      }

      if (!blob || blob.size === 0) {
        return {ok: false, message: 'Не удалось скачать аватарку'};
      }

      const safeId = (entityId || String(Date.now())).replace(/[^a-zA-Z0-9_-]/g, '');
      const saved = await saveBlobUniversal(blob, `avatar_${safeId || Date.now()}.jpg`);
      return saved.ok
        ? {ok: true, message: 'Аватарка сохранена'}
        : saved;
    } catch {
      return {ok: false, message: 'Не удалось скачать аватарку'};
    }
  }

  public async getAvatarDataUrl(entityId?: string): Promise<string | undefined> {
    if (!this.client) return undefined;
    const targetId = entityId || this.me?.id;
    if (!targetId) return undefined;
    try {
      const client = this.client;
      const peer = this.resolvePeer(targetId) ?? 'me';
      const result = await enqueueWsDownload(
        async () => {
          if (!client.connected) return null;
          return client.downloadProfilePhoto(peer as never, {
            isBig: false,
          });
        },
        'low',
        15_000
      );
      if (!result) return undefined;
      const uint8 =
        result instanceof Uint8Array
          ? result
          : new Uint8Array(Buffer.from(result as string));
      if (uint8.byteLength === 0) return undefined;

      const blob = new Blob([uint8 as BlobPart], {type: 'image/jpeg'});
      const objUrl = URL.createObjectURL(blob);
      try {
        const dataUrl = await new Promise<string | undefined>((resolve) => {
          const img = new Image();
          img.onload = () => {
            try {
              const size = 96;
              const canvas = document.createElement('canvas');
              canvas.width = size;
              canvas.height = size;
              const ctx = canvas.getContext('2d');
              if (!ctx) {
                resolve(undefined);
                return;
              }
              const minSide = Math.min(img.width, img.height);
              const sx = (img.width - minSide) / 2;
              const sy = (img.height - minSide) / 2;
              ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
              resolve(canvas.toDataURL('image/jpeg', 0.72));
            } catch {
              resolve(undefined);
            }
          };
          img.onerror = () => resolve(undefined);
          img.src = objUrl;
        });
        return dataUrl;
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    } catch {
      return undefined;
    }
  }

  private normalizeUserIdKey(userId: string): string {
    if (!userId) return '';
    if (userId === 'me') return this.me?.id || 'me';
    return userId;
  }

  private extractApiPhoto(raw: unknown): Api.Photo | null {
    if (!raw || typeof raw !== 'object') return null;
    if (
      raw instanceof Api.Photo ||
      (raw as {className?: string}).className === 'Photo'
    ) {
      return raw as Api.Photo;
    }
    return null;
  }

  public extractProfileVideoMeta(
    photo: Api.Photo | null
  ): {type: string; w: number; h: number; size: number; videoStartTs: number} | null {
    if (!photo || !Array.isArray(photo.videoSizes) || photo.videoSizes.length === 0) {
      return null;
    }
    const videoSizes = photo.videoSizes.filter(
      (vs): vs is Api.VideoSize =>
        vs instanceof Api.VideoSize ||
        (vs as {className?: string} | null)?.className === 'VideoSize'
    );
    if (videoSizes.length === 0) return null;

    // Telegram uses 'u' for full animated profile photo MP4, 'v' for compact size
    const preferred =
      videoSizes.find((v) => v.type === 'u') ??
      videoSizes.find((v) => v.type === 'v') ??
      videoSizes.slice().sort((a, b) => (b.w || 0) - (a.w || 0))[0];

    if (!preferred?.type) return null;
    return {
      type: preferred.type,
      w: Number(preferred.w) || 640,
      h: Number(preferred.h) || 640,
      size: Number(preferred.size) || 0,
      videoStartTs:
        typeof preferred.videoStartTs === 'number' && Number.isFinite(preferred.videoStartTs)
          ? preferred.videoStartTs
          : 0,
    };
  }

  public getCachedProfileVideoUrl(entityId: string): string | null {
    const key = this.normalizeUserIdKey(entityId);
    if (!key) return null;
    const direct = this.profileVideoUrlCache.get(key);
    if (direct) return direct;
    const primaryPhotoId = this.entityPrimaryPhotoIdCache.get(key);
    if (primaryPhotoId) {
      const byId = this.profileVideoByIdUrlCache.get(primaryPhotoId);
      if (byId) return byId;
    }
    const list = this.profilePhotoGalleryCache.get(key);
    if (list && list[0]?.isVideo) {
      return this.profileVideoByIdUrlCache.get(list[0].id) ?? list[0].videoUrl ?? null;
    }
    return null;
  }

  public onProfileVideoChange(
    listener: (entityId: string, url: string | null) => void
  ): () => void {
    this.profileVideoListeners.add(listener);
    return () => {
      this.profileVideoListeners.delete(listener);
    };
  }

  private emitProfileVideoChange(entityId: string, url: string | null): void {
    for (const listener of this.profileVideoListeners) {
      listener(entityId, url);
    }
  }

  private isUrlReferencedByGallery(url: string): boolean {
    for (const cachedUrl of this.profilePhotoByIdUrlCache.values()) {
      if (cachedUrl === url) return true;
    }
    return false;
  }

  private isUrlReferencedByPrimary(url: string): boolean {
    for (const cachedUrl of this.profilePhotoCache.values()) {
      if (cachedUrl === url) return true;
    }
    for (const cachedUrl of this.profilePhotoBigCache.values()) {
      if (cachedUrl === url) return true;
    }
    return false;
  }

  private async blobToAvatarDataUrl(blob: Blob): Promise<string> {
    const objUrl = URL.createObjectURL(blob);
    try {
      return await new Promise<string>((resolve) => {
        const img = new Image();
        img.onload = () => {
          try {
            const size = 96;
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve('');
              return;
            }
            const srcW = img.naturalWidth || img.width;
            const srcH = img.naturalHeight || img.height;
            const minSide = Math.min(srcW, srcH);
            const sx = (srcW - minSide) / 2;
            const sy = (srcH - minSide) / 2;
            ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
            resolve(canvas.toDataURL('image/jpeg', 0.72));
          } catch {
            resolve('');
          }
        };
        img.onerror = () => resolve('');
        img.src = objUrl;
      });
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  public getCachedUserProfilePhotos(userId: string): ProfilePhotoGalleryItem[] | null {
    const key = this.normalizeUserIdKey(userId);
    if (!key) return null;
    const list = this.profilePhotoGalleryCache.get(key);
    if (!list) return null;
    return list.map((item) => ({
      ...item,
      url: this.profilePhotoByIdUrlCache.get(item.id) ?? item.url,
      videoUrl: item.isVideo
        ? this.profileVideoByIdUrlCache.get(item.id) ?? item.videoUrl ?? null
        : null,
    }));
  }

  public async getUserProfilePhotos(
    userId: string
  ): Promise<ProfilePhotoGalleryItem[]> {
    if (!this.client || !userId) return [];
    const key = this.normalizeUserIdKey(userId);
    if (!key || key.startsWith('-')) return [];

    const existing = this.inFlightProfilePhotos.get(key);
    if (existing) return existing;

    const promise = (async (): Promise<ProfilePhotoGalleryItem[]> => {
      try {
        await this.ensureConnected();
        if (!this.client) return [];
        const isSelf =
          userId === 'me' || Boolean(this.me?.id && (userId === this.me.id || key === this.me.id));

        let inputUser: Api.TypeInputUser | null = isSelf
          ? new Api.InputUserSelf()
          : null;

        if (!inputUser) {
          const peerArg = this.resolvePeer(userId);
          if (!peerArg) return [];

          const inputEntity = await this.client.getInputEntity(
            peerArg as Parameters<TelegramClient['getInputEntity']>[0]
          );

          // Only user peers support photos.GetUserPhotos
          const className = (inputEntity as {className?: string})?.className;
          if (
            className === 'InputPeerChannel' ||
            className === 'InputPeerChat' ||
            className === 'InputChannel'
          ) {
            return [];
          }
          inputUser = this.toInputUser(inputEntity, false);
        }

        if (!inputUser) return [];

        const photosResult = await this.client.invoke(
          new Api.photos.GetUserPhotos({
            userId: inputUser,
            offset: 0,
            maxId: bigInt(0),
            limit: 100,
          })
        );

        const rawPhotos = Array.isArray(photosResult?.photos)
          ? photosResult.photos
          : [];
        const items: ProfilePhotoGalleryItem[] = [];
        for (const raw of rawPhotos) {
          const photo = this.extractApiPhoto(raw);
          if (!photo) continue;
          const id = photo.id.toString();
          const videoMeta = this.extractProfileVideoMeta(photo);
          items.push({
            id,
            date: typeof photo.date === 'number' ? photo.date : 0,
            photo,
            url: this.profilePhotoByIdUrlCache.get(id) ?? null,
            isVideo: Boolean(videoMeta),
            videoStartTs: videoMeta?.videoStartTs ?? 0,
            videoUrl: videoMeta
              ? this.profileVideoByIdUrlCache.get(id) ?? null
              : null,
          });
        }

        this.profilePhotoGalleryCache.set(key, items);
        if (items[0]) {
          const prevPrimaryId = this.entityPrimaryPhotoIdCache.get(key);
          this.entityPrimaryPhotoIdCache.set(key, items[0].id);
          if (!items[0].isVideo) {
            const prevVideoUrl = this.profileVideoUrlCache.get(key);
            this.profileVideoUrlCache.set(key, null);
            if (prevPrimaryId && prevPrimaryId !== items[0].id && prevVideoUrl !== null) {
              this.emitProfileVideoChange(key, null);
            }
          } else if (items[0].videoUrl) {
            const prevVideoUrl = this.profileVideoUrlCache.get(key);
            this.profileVideoUrlCache.set(key, items[0].videoUrl);
            if (prevVideoUrl !== items[0].videoUrl) {
              this.emitProfileVideoChange(key, items[0].videoUrl);
            }
          }
        } else {
          this.entityPrimaryPhotoIdCache.delete(key);
          this.profileVideoUrlCache.set(key, null);
        }
        return items;
      } catch {
        return this.getCachedUserProfilePhotos(key) ?? [];
      }
    })().finally(() => {
      if (this.inFlightProfilePhotos.get(key) === promise) {
        this.inFlightProfilePhotos.delete(key);
      }
    });

    this.inFlightProfilePhotos.set(key, promise);
    return promise;
  }

  /**
   * Downloads and persistently caches (IndexedDB) the animated MP4 video avatar
   * attached to an Api.Photo (`photo.videoSizes`).
   */
  public async downloadProfileVideoById(
    photo: Api.Photo,
    priority: WsDownloadPriority = 'low'
  ): Promise<string | null> {
    if (!photo) return null;
    const videoMeta = this.extractProfileVideoMeta(photo);
    if (!videoMeta) return null;

    const photoId = photo.id.toString();
    const cachedUrl = this.profileVideoByIdUrlCache.get(photoId);
    if (cachedUrl) return cachedUrl;

    const existing = this.inFlightVideoById.get(photoId);
    if (existing) return existing;

    const cacheKey = `vavatar_${photoId}`;
    const promise = (async (): Promise<string | null> => {
      // 1. Check persistent IndexedDB cache first (single read for both Blob & URL)
      try {
        const record = await getMediaRecordFromCache(cacheKey);
        if (record && record.buffer && record.buffer.byteLength > 0) {
          const persistedBlob = new Blob([record.buffer], {
            type: record.mimeType || 'video/mp4',
          });
          const persistedUrl = URL.createObjectURL(persistedBlob);
          this.profileVideoByIdBlobCache.set(photoId, persistedBlob);
          this.profileVideoByIdUrlCache.set(photoId, persistedUrl);
          for (const [uid, list] of this.profilePhotoGalleryCache.entries()) {
            for (const entry of list) {
              if (entry.id === photoId) {
                entry.videoUrl = persistedUrl;
                if (list[0]?.id === photoId) {
                  const prevUrl = this.profileVideoUrlCache.get(uid);
                  this.profileVideoUrlCache.set(uid, persistedUrl);
                  if (prevUrl !== persistedUrl) {
                    this.emitProfileVideoChange(uid, persistedUrl);
                  }
                }
              }
            }
          }
          return persistedUrl;
        }
      } catch {
        // continue to network fetch
      }

      if (!this.client) return null;
      const client = this.client;

      return enqueueWsDownload(async (): Promise<string | null> => {
        try {
          if (!client.connected) {
            await this.ensureConnected().catch(() => {});
            if (!client.connected) return null;
          }

          const location = new Api.InputPhotoFileLocation({
            id: photo.id,
            accessHash: photo.accessHash,
            fileReference: photo.fileReference,
            thumbSize: videoMeta.type,
          });

          const raw = await client.downloadFile(location, {
            dcId: photo.dcId,
            fileSize: videoMeta.size > 0 ? bigInt(videoMeta.size) : undefined,
          });
          if (!raw) return null;

          const uint8 =
            raw instanceof Uint8Array
              ? raw
              : new Uint8Array(Buffer.from(raw as string));
          if (uint8.byteLength === 0) return null;

          const arrayBuffer = uint8.slice().buffer;
          const mimeType = 'video/mp4';

          const blob = new Blob([arrayBuffer], {type: mimeType});
          const url = URL.createObjectURL(blob);
          this.profileVideoByIdBlobCache.set(photoId, blob);
          this.profileVideoByIdUrlCache.set(photoId, url);

          // Persist to IndexedDB in background so playback starts immediately
          void saveMediaToCache(cacheKey, arrayBuffer, mimeType, 'videos');

          for (const [uid, list] of this.profilePhotoGalleryCache.entries()) {
            for (const entry of list) {
              if (entry.id === photoId) {
                entry.videoUrl = url;
                if (list[0]?.id === photoId) {
                  const prevUrl = this.profileVideoUrlCache.get(uid);
                  this.profileVideoUrlCache.set(uid, url);
                  if (prevUrl !== url) {
                    this.emitProfileVideoChange(uid, url);
                  }
                }
              }
            }
          }
          return url;
        } catch {
          return null;
        }
      }, priority, 30_000).catch(() => null);
    })().finally(() => {
      if (this.inFlightVideoById.get(photoId) === promise) {
        this.inFlightVideoById.delete(photoId);
      }
    });

    this.inFlightVideoById.set(photoId, promise);
    return promise;
  }

  /**
   * Resolves and caches the primary animated video avatar URL for a user, bot,
   * group, or channel entity. Fast-skips entities whose photo lacks `hasVideo`.
   */
  public async getProfileVideoUrl(
    entityId: string,
    priority: WsDownloadPriority = 'low'
  ): Promise<string | null> {
    const key = this.normalizeUserIdKey(entityId);
    if (!key || !this.client) return null;

    const cached = this.profileVideoUrlCache.get(key);
    if (cached) return cached;
    if (cached === null && this.entityPrimaryPhotoIdCache.has(key)) {
      return null;
    }

    const cachedEntity = this.entityMap.get(key) ?? this.entityMap.get(entityId);
    if (cachedEntity instanceof Api.User) {
      if (!(cachedEntity.photo instanceof Api.UserProfilePhoto) || !cachedEntity.photo.hasVideo) {
        this.profileVideoUrlCache.set(key, null);
        return null;
      }
    } else if (cachedEntity instanceof Api.Channel || cachedEntity instanceof Api.Chat) {
      if (!(cachedEntity.photo instanceof Api.ChatPhoto) || !cachedEntity.photo.hasVideo) {
        this.profileVideoUrlCache.set(key, null);
        return null;
      }
    } else if (key.startsWith('-')) {
      return null;
    }

    const existing = this.inFlightProfileVideos.get(key);
    if (existing) return existing;

    const client = this.client;
    const promise = (async (): Promise<string | null> => {
      try {
        let primaryPhoto: Api.Photo | null = null;
        if (cachedEntity instanceof Api.Channel) {
          const full = await client.invoke(
            new Api.channels.GetFullChannel({channel: cachedEntity})
          );
          const chatPhoto = full.fullChat?.chatPhoto;
          if (chatPhoto instanceof Api.Photo) {
            primaryPhoto = chatPhoto;
          }
        } else if (cachedEntity instanceof Api.Chat) {
          const full = await client.invoke(
            new Api.messages.GetFullChat({chatId: cachedEntity.id})
          );
          const chatPhoto = full.fullChat?.chatPhoto;
          if (chatPhoto instanceof Api.Photo) {
            primaryPhoto = chatPhoto;
          }
        } else {
          let items = this.profilePhotoGalleryCache.get(key);
          if (!items || items.length === 0) {
            items = await this.getUserProfilePhotos(key);
          }
          const primary = items[0];
          if (primary?.photo && primary.isVideo) {
            primaryPhoto = primary.photo;
          }
        }

        if (!primaryPhoto || !Array.isArray(primaryPhoto.videoSizes) || primaryPhoto.videoSizes.length === 0) {
          this.profileVideoUrlCache.set(key, null);
          return null;
        }
        const photoId = primaryPhoto.id.toString();
        this.entityPrimaryPhotoIdCache.set(key, photoId);
        const videoUrl = await this.downloadProfileVideoById(primaryPhoto, priority);
        const prevUrl = this.profileVideoUrlCache.get(key);
        this.profileVideoUrlCache.set(key, videoUrl);
        if (videoUrl && prevUrl !== videoUrl) {
          this.emitProfileVideoChange(key, videoUrl);
        }
        return videoUrl;
      } catch {
        return null;
      }
    })().finally(() => {
      if (this.inFlightProfileVideos.get(key) === promise) {
        this.inFlightProfileVideos.delete(key);
      }
    });

    this.inFlightProfileVideos.set(key, promise);
    return promise;
  }

  public async downloadProfilePhotoById(
    photo: Api.Photo,
    priority: WsDownloadPriority = 'high'
  ): Promise<string | null> {
    if (!this.client || !photo) return null;
    const photoId = photo.id.toString();
    const cached = this.profilePhotoByIdUrlCache.get(photoId);
    if (cached) return cached;

    const existing = this.inFlightPhotoById.get(photoId);
    if (existing) return existing;

    const client = this.client;
    const promise = enqueueWsDownload(async (): Promise<string | null> => {
      try {
        if (!client.connected) {
          await this.ensureConnected().catch(() => {});
          if (!client.connected) return null;
        }
        const uint8 = await this.downloadStaticPhotoBytes(client, photo, false);
        if (!uint8 || uint8.byteLength === 0) return null;

        const blob = new Blob([uint8 as BlobPart], {type: 'image/jpeg'});
        const url = URL.createObjectURL(blob);
        this.profilePhotoByIdBlobCache.set(photoId, blob);
        this.profilePhotoByIdUrlCache.set(photoId, url);

        // Reflect downloaded URL inside cached gallery lists
        for (const list of this.profilePhotoGalleryCache.values()) {
          for (const entry of list) {
            if (entry.id === photoId) {
              entry.url = url;
            }
          }
        }
        return url;
      } catch {
        return null;
      }
    }, priority, 20_000)
      .catch(() => null)
      .finally(() => {
        if (this.inFlightPhotoById.get(photoId) === promise) {
          this.inFlightPhotoById.delete(photoId);
        }
      });

    this.inFlightPhotoById.set(photoId, promise);
    return promise;
  }

  public async downloadSpecificAvatarToGallery(
    item: ProfilePhotoGalleryItem | null,
    entityId: string,
    fallbackUrl?: string
  ): Promise<{ok: boolean; message: string}> {
    try {
      if (item?.isVideo && item.photo) {
        const photoId = item.id || item.photo.id.toString();
        let videoBlob = this.profileVideoByIdBlobCache.get(photoId) ?? null;
        if (!videoBlob) {
          const url = await this.downloadProfileVideoById(item.photo, 'high');
          videoBlob = this.profileVideoByIdBlobCache.get(photoId) ?? null;
          if (!videoBlob && url) {
            const resp = await fetch(url);
            if (resp.ok) videoBlob = await resp.blob();
          }
        }
        if (videoBlob && videoBlob.size > 0) {
          const safeId = photoId.replace(/[^a-zA-Z0-9_-]/g, '') || String(Date.now());
          const saved = await saveBlobUniversal(videoBlob, `avatar_video_${safeId}.mp4`);
          return saved.ok
            ? {ok: true, message: 'Видеоаватарка сохранена'}
            : saved;
        }
      }
      if (item?.photo) {
        const photoId = item.id || item.photo.id.toString();
        let blob = this.profilePhotoByIdBlobCache.get(photoId) ?? null;
        if (!blob) {
          const url = await this.downloadProfilePhotoById(item.photo);
          blob = this.profilePhotoByIdBlobCache.get(photoId) ?? null;
          if (!blob && url) {
            const resp = await fetch(url);
            if (resp.ok) blob = await resp.blob();
          }
        }
        if (blob && blob.size > 0) {
          const safeId = photoId.replace(/[^a-zA-Z0-9_-]/g, '') || String(Date.now());
          const saved = await saveBlobUniversal(blob, `avatar_${safeId}.jpg`);
          return saved.ok
            ? {ok: true, message: 'Аватарка сохранена'}
            : saved;
        }
      }
      return await this.downloadAvatarToGallery(entityId, fallbackUrl);
    } catch {
      return {ok: false, message: 'Не удалось скачать аватарку'};
    }
  }

  public async shareProfilePhotoToPeer(
    targetChatId: string,
    item: ProfilePhotoGalleryItem | null,
    ownerUserId?: string,
    fallbackUrl?: string
  ): Promise<ChatMessage | null> {
    if (!this.client) throw new Error('Клиент не подключён');
    await this.ensureConnected();

    const peer =
      this.me?.id && targetChatId === this.me.id
        ? 'me'
        : this.resolvePeer(targetChatId);
    const inputPeer = await this.client.getInputEntity(
      peer as Parameters<TelegramClient['getInputEntity']>[0]
    );

    const trySendInputPhoto = async (photo: Api.Photo) => {
      const inputPhoto = new Api.InputPhoto({
        id: photo.id,
        accessHash: photo.accessHash,
        fileReference: photo.fileReference,
      });
      try {
        return await this.client!.sendMessage(inputPeer as never, {
          file: inputPhoto as unknown as Api.TypeInputMedia,
        });
      } catch {
        return await this.client!.sendMessage(inputPeer as never, {
          file: new Api.InputMediaPhoto({
            id: inputPhoto,
          }) as unknown as Api.TypeInputMedia,
        });
      }
    };

    let sent: unknown = null;
    if (item?.photo) {
      try {
        sent = await trySendInputPhoto(item.photo);
      } catch (err) {
        const msg = extractErrorMessage(err);
        if (ownerUserId && msg.includes('FILE_REFERENCE')) {
          try {
            const freshList = await this.getUserProfilePhotos(ownerUserId);
            const matched = freshList.find((p) => p.id === item.id);
            if (matched?.photo) {
              sent = await trySendInputPhoto(matched.photo);
            }
          } catch {
            // Fall through to blob upload fallback
          }
        }
      }
    }

    if (!sent) {
      let blob: Blob | null = item?.id
        ? this.profilePhotoByIdBlobCache.get(item.id) ?? null
        : null;
      if (!blob && item?.photo) {
        await this.downloadProfilePhotoById(item.photo);
        blob = this.profilePhotoByIdBlobCache.get(item.id) ?? null;
      }
      const srcUrl = blob ? null : item?.url || fallbackUrl || null;
      if (!blob && srcUrl) {
        const resp = await fetch(srcUrl);
        if (resp.ok) blob = await resp.blob();
      }
      if (!blob || blob.size === 0) {
        throw new Error('Не удалось подготовить фото для отправки');
      }
      const arrBuf = await blob.arrayBuffer();
      const buf = Buffer.from(arrBuf);
      const customFile = new CustomFile('avatar.jpg', buf.length, '', buf);
      sent = await this.client.sendMessage(inputPeer as never, {
        file: customFile,
      });
    }

    if (this.isGhostOnlineHidden()) {
      this.scheduleForceOffline(400);
    }

    return sent
      ? this.mapGramMessage(sent as unknown as Api.Message, targetChatId, 0, {
          forceUnread: true,
        })
      : null;
  }

  public async deleteMyProfilePhoto(
    photo: Api.Photo
  ): Promise<{
    remainingPhotos: ProfilePhotoGalleryItem[];
    newPrimaryUrl: string | null;
    newDataUrl: string;
  }> {
    if (!this.client) throw new Error('Нет подключения к Telegram');
    const myId = this.me?.id;
    if (!myId) throw new Error('Не удалось определить текущий аккаунт');
    await this.ensureConnected();

    const targetId = photo.id.toString();

    const invokeDelete = async (p: Api.Photo) => {
      await this.client!.invoke(
        new Api.photos.DeletePhotos({
          id: [
            new Api.InputPhoto({
              id: p.id,
              accessHash: p.accessHash,
              fileReference: p.fileReference,
            }),
          ],
        })
      );
    };

    try {
      await invokeDelete(photo);
    } catch (err) {
      const msg = extractErrorMessage(err);
      if (msg.includes('FILE_REFERENCE')) {
        const fresh = await this.getUserProfilePhotos(myId);
        const refreshed = fresh.find((p) => p.id === targetId)?.photo;
        if (!refreshed) throw err;
        await invokeDelete(refreshed);
      } else {
        throw new Error(humanizeTelegramError(msg));
      }
    }

    const currentList = this.profilePhotoGalleryCache.get(myId) ?? [];
    const wasPrimary =
      currentList.length === 0 || currentList[0]?.id === targetId;
    const remainingPhotos = currentList.filter((item) => item.id !== targetId);
    this.profilePhotoGalleryCache.set(myId, remainingPhotos);

    const deletedUrl = this.profilePhotoByIdUrlCache.get(targetId);
    const deletedVideoUrl = this.profileVideoByIdUrlCache.get(targetId);
    this.profilePhotoByIdUrlCache.delete(targetId);
    this.profilePhotoByIdBlobCache.delete(targetId);
    this.profileVideoByIdUrlCache.delete(targetId);
    this.profileVideoByIdBlobCache.delete(targetId);

    let newPrimaryUrl: string | null = this.profilePhotoBigCache.get(myId) ?? null;
    let newPrimaryVideoUrl: string | null = null;
    let newDataUrl = '';

    if (wasPrimary) {
      const prevSmall = this.profilePhotoCache.get(myId);
      const prevBig = this.profilePhotoBigCache.get(myId);

      const nextEntry = remainingPhotos[0];
      if (nextEntry && nextEntry.photo) {
        this.entityPrimaryPhotoIdCache.set(myId, nextEntry.id);
        const nextUrl =
          this.profilePhotoByIdUrlCache.get(nextEntry.id) ??
          (await this.downloadProfilePhotoById(nextEntry.photo));
        nextEntry.url = nextUrl;
        newPrimaryUrl = nextUrl;
        this.profilePhotoCache.set(myId, nextUrl);
        this.profilePhotoBigCache.set(myId, nextUrl);
        this.failedPhotoRetryAt.delete(myId);

        if (nextEntry.isVideo) {
          newPrimaryVideoUrl =
            this.profileVideoByIdUrlCache.get(nextEntry.id) ??
            (await this.downloadProfileVideoById(nextEntry.photo));
          nextEntry.videoUrl = newPrimaryVideoUrl;
        }
        this.profileVideoUrlCache.set(myId, newPrimaryVideoUrl);

        const nextBlob = this.profilePhotoByIdBlobCache.get(nextEntry.id);
        if (nextBlob) {
          newDataUrl = await this.blobToAvatarDataUrl(nextBlob);
          void nextBlob.arrayBuffer().then((ab) => {
            void saveMediaToCache(`avatar_${myId}`, ab.slice(0), 'image/jpeg', 'files');
          }).catch(() => {});
        } else {
          void deleteMediaFromCache(`avatar_${myId}`);
        }
      } else {
        this.entityPrimaryPhotoIdCache.delete(myId);
        newPrimaryUrl = null;
        this.profilePhotoCache.set(myId, null);
        this.profilePhotoBigCache.set(myId, null);
        this.profileVideoUrlCache.set(myId, null);
        this.failedPhotoRetryAt.delete(myId);
        void deleteMediaFromCache(`avatar_${myId}`);
      }

      if (
        prevSmall &&
        prevSmall.startsWith('blob:') &&
        prevSmall !== newPrimaryUrl &&
        !this.isUrlReferencedByGallery(prevSmall) &&
        !this.isUrlReferencedByPrimary(prevSmall)
      ) {
        try {
          URL.revokeObjectURL(prevSmall);
        } catch {
          // ignore
        }
      }
      if (
        prevBig &&
        prevBig.startsWith('blob:') &&
        prevBig !== prevSmall &&
        prevBig !== newPrimaryUrl &&
        !this.isUrlReferencedByGallery(prevBig) &&
        !this.isUrlReferencedByPrimary(prevBig)
      ) {
        try {
          URL.revokeObjectURL(prevBig);
        } catch {
          // ignore
        }
      }

      for (const listener of this.profilePhotoListeners) {
        listener(myId, newPrimaryUrl);
      }
      this.emitProfileVideoChange(myId, newPrimaryVideoUrl);
    }

    if (
      deletedUrl &&
      deletedUrl.startsWith('blob:') &&
      !this.isUrlReferencedByPrimary(deletedUrl)
    ) {
      try {
        URL.revokeObjectURL(deletedUrl);
      } catch {
        // ignore
      }
    }
    if (deletedVideoUrl && deletedVideoUrl.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(deletedVideoUrl);
      } catch {
        // ignore
      }
    }

    return {remainingPhotos, newPrimaryUrl, newDataUrl};
  }

  public async uploadMyProfilePhoto(
    file: File
  ): Promise<{photoUrl: string; dataUrl: string; photo?: Api.Photo}> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram');
    }
    const myId = this.me?.id;
    if (!myId) {
      throw new Error('Не удалось определить текущий аккаунт');
    }
    if (!file.type.startsWith('image/')) {
      throw new Error('Выберите файл изображения');
    }

    const objUrl = URL.createObjectURL(file);
    let img: HTMLImageElement;
    try {
      img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Не удалось прочитать изображение'));
        el.src = objUrl;
      });
    } finally {
      URL.revokeObjectURL(objUrl);
    }

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const minSide = Math.min(srcW, srcH);
    const sx = (srcW - minSide) / 2;
    const sy = (srcH - minSide) / 2;

    // 1. Подготовка квадратного JPEG до 1024×1024 px (качество 0.9) для серверов Telegram
    const targetSize = Math.min(1024, Math.max(1, minSide));
    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Не удалось подготовить изображение');
    }
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, targetSize, targetSize);

    const jpegBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob && blob.size > 0) resolve(blob);
          else reject(new Error('Не удалось сжать изображение'));
        },
        'image/jpeg',
        0.9
      );
    });

    const arrayBuffer = await jpegBlob.arrayBuffer();
    const jpegBuffer = Buffer.from(arrayBuffer);
    const customFile = new CustomFile(
      'avatar.jpg',
      jpegBuffer.length,
      '',
      jpegBuffer
    );

    const uploadedFile = await this.client.uploadFile({
      file: customFile,
      workers: 1,
    });

    const uploadResult = await this.client.invoke(
      new Api.photos.UploadProfilePhoto({
        file: uploadedFile,
      })
    );

    // 2. Компактный dataUrl (96×96 JPEG) для кэша мультиаккаунтов (tg_accounts_list)
    const dataUrl = await this.blobToAvatarDataUrl(jpegBlob);

    // 3. Мгновенно обновляем локальные кэши аватарки и уведомляем все компоненты <Avatar />
    const prevSmall = this.profilePhotoCache.get(myId);
    const prevBig = this.profilePhotoBigCache.get(myId);
    const photoUrl = URL.createObjectURL(jpegBlob);
    this.profilePhotoCache.set(myId, photoUrl);
    this.profilePhotoBigCache.set(myId, photoUrl);
    this.failedPhotoRetryAt.delete(myId);
    void saveMediaToCache(`avatar_${myId}`, arrayBuffer.slice(0), 'image/jpeg', 'files');

    // 4. Синхронизируем галерею GetUserPhotos: добавляем новое фото в начало списка
    const uploadedPhoto = this.extractApiPhoto(
      (uploadResult as {photo?: unknown} | undefined)?.photo
    );
    if (uploadedPhoto) {
      const uploadedId = uploadedPhoto.id.toString();
      this.profilePhotoByIdBlobCache.set(uploadedId, jpegBlob);
      this.profilePhotoByIdUrlCache.set(uploadedId, photoUrl);
      const existingList = this.profilePhotoGalleryCache.get(myId) ?? [];
      const newEntry: ProfilePhotoGalleryItem = {
        id: uploadedId,
        date:
          typeof uploadedPhoto.date === 'number'
            ? uploadedPhoto.date
            : Math.floor(Date.now() / 1000),
        photo: uploadedPhoto,
        url: photoUrl,
      };
      this.profilePhotoGalleryCache.set(myId, [
        newEntry,
        ...existingList.filter((item) => item.id !== uploadedId),
      ]);
    } else {
      // Quietly refresh list from Telegram if API didn't return full Api.Photo
      void this.getUserProfilePhotos(myId);
    }

    if (
      prevSmall &&
      prevSmall.startsWith('blob:') &&
      prevSmall !== photoUrl &&
      prevSmall !== prevBig &&
      !this.isUrlReferencedByGallery(prevSmall)
    ) {
      try {
        URL.revokeObjectURL(prevSmall);
      } catch {
        // ignore revoke error
      }
    }
    if (
      prevBig &&
      prevBig.startsWith('blob:') &&
      prevBig !== photoUrl &&
      !this.isUrlReferencedByGallery(prevBig)
    ) {
      try {
        URL.revokeObjectURL(prevBig);
      } catch {
        // ignore revoke error
      }
    }

    for (const listener of this.profilePhotoListeners) {
      listener(myId, photoUrl);
    }
    this.profileVideoUrlCache.set(myId, null);
    this.emitProfileVideoChange(myId, null);

    return {photoUrl, dataUrl, photo: uploadedPhoto ?? undefined};
  }

  /**
   * Uploads an animated silent MP4 profile video using GramJS uploadFile
   * (upload.saveFilePart / upload.saveBigFilePart -> InputFile) and
   * photos.uploadProfilePhoto({ video, videoStartTs }).
   */
  public async uploadMyProfileVideo(params: {
    videoBlob: Blob;
    coverBlob: Blob;
    videoStartTs: number;
    fileName?: string;
    mimeType?: string;
    onProgress?: (percent: number) => void;
  }): Promise<{
    photoUrl: string;
    videoUrl: string;
    dataUrl: string;
    photo?: Api.Photo;
  }> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram');
    }
    const myId = this.me?.id;
    if (!myId) {
      throw new Error('Не удалось определить текущий аккаунт');
    }
    await this.ensureConnected();

    const {videoBlob, coverBlob, videoStartTs, onProgress} = params;
    if (!videoBlob || videoBlob.size === 0) {
      throw new Error('Пустой видеофайл');
    }

    const safeFileName = params.fileName?.trim() || 'avatar_video.mp4';
    const videoArrayBuffer = await videoBlob.arrayBuffer();
    const videoBuffer = Buffer.from(videoArrayBuffer);
    const customVideoFile = new CustomFile(
      safeFileName,
      videoBuffer.length,
      '',
      videoBuffer
    );

    const uploadedVideoFile = await this.client.uploadFile({
      file: customVideoFile,
      workers: 1,
      onProgress: (p: number) => {
        if (onProgress && Number.isFinite(p)) {
          onProgress(Math.max(0, Math.min(92, Math.round(p * 92))));
        }
      },
    });

    const safeStartTs =
      Number.isFinite(videoStartTs) && videoStartTs >= 0
        ? Number(videoStartTs.toFixed(2))
        : 0;

    let uploadResult: unknown;
    try {
      uploadResult = await this.client.invoke(
        new Api.photos.UploadProfilePhoto({
          video: uploadedVideoFile,
          videoStartTs: safeStartTs,
        })
      );
    } catch (err) {
      // Fallback: if server rejects video-only upload (e.g. unsupported container), retry with cover photo attached
      const coverBuf = Buffer.from(await coverBlob.arrayBuffer());
      const customCoverFile = new CustomFile('avatar_cover.jpg', coverBuf.length, '', coverBuf);
      const uploadedCoverFile = await this.client.uploadFile({
        file: customCoverFile,
        workers: 1,
      });
      try {
        uploadResult = await this.client.invoke(
          new Api.photos.UploadProfilePhoto({
            file: uploadedCoverFile,
            video: uploadedVideoFile,
            videoStartTs: safeStartTs,
          })
        );
      } catch {
        throw err;
      }
    }

    onProgress?.(98);

    const dataUrl = await this.blobToAvatarDataUrl(coverBlob);
    const photoUrl = URL.createObjectURL(coverBlob);
    const videoUrl = URL.createObjectURL(videoBlob);

    const prevSmall = this.profilePhotoCache.get(myId);
    const prevBig = this.profilePhotoBigCache.get(myId);
    this.profilePhotoCache.set(myId, photoUrl);
    this.profilePhotoBigCache.set(myId, photoUrl);
    this.profileVideoUrlCache.set(myId, videoUrl);
    this.failedPhotoRetryAt.delete(myId);
    if (coverBlob && coverBlob.size > 0) {
      void coverBlob.arrayBuffer().then((ab) => {
        void saveMediaToCache(`avatar_${myId}`, ab.slice(0), 'image/jpeg', 'files');
      }).catch(() => {});
    }

    const uploadedPhoto = this.extractApiPhoto(
      (uploadResult as {photo?: unknown} | undefined)?.photo
    );
    if (uploadedPhoto) {
      const uploadedId = uploadedPhoto.id.toString();
      this.entityPrimaryPhotoIdCache.set(myId, uploadedId);
      this.profilePhotoByIdBlobCache.set(uploadedId, coverBlob);
      this.profilePhotoByIdUrlCache.set(uploadedId, photoUrl);
      this.profileVideoByIdBlobCache.set(uploadedId, videoBlob);
      this.profileVideoByIdUrlCache.set(uploadedId, videoUrl);

      // Persist video avatar in local IndexedDB cache immediately
      void saveMediaToCache(
        `vavatar_${uploadedId}`,
        videoArrayBuffer.slice(0),
        params.mimeType || 'video/mp4',
        'videos'
      );

      const existingList = this.profilePhotoGalleryCache.get(myId) ?? [];
      const newEntry: ProfilePhotoGalleryItem = {
        id: uploadedId,
        date:
          typeof uploadedPhoto.date === 'number'
            ? uploadedPhoto.date
            : Math.floor(Date.now() / 1000),
        photo: uploadedPhoto,
        url: photoUrl,
        isVideo: true,
        videoStartTs: safeStartTs,
        videoUrl,
      };
      this.profilePhotoGalleryCache.set(myId, [
        newEntry,
        ...existingList.filter((item) => item.id !== uploadedId),
      ]);
    } else {
      void this.getUserProfilePhotos(myId);
    }

    if (
      prevSmall &&
      prevSmall.startsWith('blob:') &&
      prevSmall !== photoUrl &&
      prevSmall !== prevBig &&
      !this.isUrlReferencedByGallery(prevSmall)
    ) {
      try {
        URL.revokeObjectURL(prevSmall);
      } catch {
        // ignore
      }
    }
    if (
      prevBig &&
      prevBig.startsWith('blob:') &&
      prevBig !== photoUrl &&
      !this.isUrlReferencedByGallery(prevBig)
    ) {
      try {
        URL.revokeObjectURL(prevBig);
      } catch {
        // ignore
      }
    }

    for (const listener of this.profilePhotoListeners) {
      listener(myId, photoUrl);
    }
    this.emitProfileVideoChange(myId, videoUrl);
    onProgress?.(100);

    return {
      photoUrl,
      videoUrl,
      dataUrl,
      photo: uploadedPhoto ?? undefined,
    };
  }

  public setPersonalChannelOverride(
    value: FullProfileInfo['personalChannel'] | null
  ): void {
    const accountId = this.me?.id || '';
    if (!accountId) return;
    this.personalChannelOverride = {
      accountId,
      value: value ? {...value} : null,
      setAt: Date.now(),
    };
  }

  private resolveEffectiveSelfPersonalChannel(
    serverChannel: FullProfileInfo['personalChannel'] | undefined,
    accountId: string | undefined
  ): FullProfileInfo['personalChannel'] | undefined {
    const ov = this.personalChannelOverride;
    if (!ov || !accountId || ov.accountId !== accountId) {
      return serverChannel;
    }
    const ageMs = Date.now() - ov.setAt;
    // Keep explicit local mutation protected from stale/empty GetFullUser responses
    // for 10 minutes, unless the server reports a different non-empty channel.
    if (ageMs > 10 * 60 * 1000) {
      this.personalChannelOverride = null;
      return serverChannel;
    }
    if (!ov.value) {
      if (!serverChannel) {
        this.personalChannelOverride = null;
        return undefined;
      }
      return undefined;
    }
    if (serverChannel && serverChannel.id === ov.value.id) {
      this.personalChannelOverride = null;
      return serverChannel;
    }
    if (serverChannel && serverChannel.id !== ov.value.id) {
      this.personalChannelOverride = null;
      return serverChannel;
    }
    return ov.value;
  }

  public getCachedFullProfile(entityId: string | 'me'): FullProfileInfo | null {
    const isMe = entityId === 'me' || (this.me?.id && entityId === this.me.id);
    const targetId = isMe ? this.me?.id || 'me' : entityId.trim();
    if (!targetId || targetId === 'me') return null;
    return loadCachedFullProfile(targetId, this.me?.id);
  }

  public patchCachedFullProfile(
    entityId: string | 'me',
    patch: Partial<FullProfileInfo>
  ): void {
    const isMe = entityId === 'me' || (this.me?.id && entityId === this.me.id);
    const targetId = isMe ? this.me?.id || 'me' : entityId.trim();
    if (!targetId || targetId === 'me') return;
    if (isMe && 'personalChannel' in patch) {
      this.setPersonalChannelOverride(patch.personalChannel ?? null);
    }
    const prev = loadCachedFullProfile(targetId, this.me?.id);
    if (!prev) return;
    saveCachedFullProfile(
      targetId,
      {
        ...prev,
        ...patch,
      },
      this.me?.id,
      true
    );
  }

  public async getMyFullProfile(): Promise<MyFullProfileData | null> {
    if (!this.client) return null;
    try {
      const hintId = this.me?.id;
      const data = await fetchMyFullProfile(
        this.client,
        async (uid) => {
          const cachedBig = this.getCachedProfilePhotoBigUrl(uid);
          if (cachedBig) return cachedBig;
          const cachedSmall = this.getCachedProfilePhotoUrl(uid);
          if (cachedSmall) {
            void this.getProfilePhotoBigUrl(uid);
            return cachedSmall;
          }
          void this.getProfilePhotoBigUrl(uid);
          return this.getProfilePhotoUrl(uid, 'high');
        },
        hintId,
        (uid, userEntity) => {
          this.registerEntities([{id: uid, entity: userEntity}]);
          const hasPhoto =
            userEntity.photo instanceof Api.UserProfilePhoto;
          if (hasPhoto && this.profilePhotoCache.get(uid) === null) {
            this.profilePhotoCache.delete(uid);
          }
          this.failedPhotoRetryAt.delete(uid);
        },
        (fullChId) => {
          const mapped = this.entityMap.get(fullChId);
          if (mapped instanceof Api.Channel) {
            return {
              id: fullChId,
              title: mapped.title,
              username: mapped.username || undefined,
              participantsCount: mapped.participantsCount,
            };
          }
          const prevCached = hintId ? loadCachedFullProfile(hintId, hintId) : null;
          if (prevCached?.personalChannel?.id === fullChId) {
            return prevCached.personalChannel;
          }
          return undefined;
        }
      );
      const effectiveAccountId = data.id || this.me?.id;
      const effectivePersonalChannel = this.resolveEffectiveSelfPersonalChannel(
        data.personalChannel,
        effectiveAccountId
      );
      data.personalChannel = effectivePersonalChannel;
      if (data.id) {
        saveCachedFullProfile(
          data.id,
          {
            id: data.id,
            name:
              [data.firstName, data.lastName].filter(Boolean).join(' ').trim() ||
              data.username ||
              'Мой профиль',
            firstName: data.firstName,
            lastName: data.lastName,
            username: data.username,
            phone: data.phone,
            bio: data.bio,
            isUser: true,
            isBot: false,
            isGroup: false,
            isChannel: false,
            isSelf: true,
            isPremium: data.isPremium,
            online: true,
            birthday: data.birthday,
            personalChannel: effectivePersonalChannel,
            profileColorId: data.profileColorId,
            emojiStatusDocId: data.emojiStatusDocId,
            starsRating: data.starsRating,
            starsMyPendingRating: data.starsMyPendingRating,
            starsMyPendingRatingDate: data.starsMyPendingRatingDate,
          },
          this.me?.id,
          true
        );
      }
      return data;
    } catch (e) {
      console.error('[MTProto] Не удалось загрузить полный профиль:', e);
      return null;
    }
  }

  public async updateMyProfile(
    payload: UpdateProfilePayload
  ): Promise<{firstName: string; lastName: string; about: string}> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram');
    }
    const updated = await updateMyTelegramProfile(this.client, payload);
    if (this.me) {
      this.me = {
        ...this.me,
        firstName: updated.firstName,
        lastName: updated.lastName || undefined,
      };
      const cached = this.entityMap.get(this.me.id);
      if (cached instanceof Api.User) {
        cached.firstName = updated.firstName;
        cached.lastName = updated.lastName || undefined;
        this.entityMap.set(this.me.id, cached);
      }
    }
    return updated;
  }

  public async updateMyBirthday(birthday: UserBirthday | null): Promise<void> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram');
    }
    await updateMyTelegramBirthday(this.client, birthday);
  }

  public extractMessageFromUpdates(
    updates: unknown,
    chatId: string
  ): ChatMessage | null {
    if (!updates || typeof updates !== 'object') return null;
    if (updates instanceof Api.Updates || updates instanceof Api.UpdatesCombined) {
      if (Array.isArray(updates.users)) {
        for (const u of updates.users) {
          if (u instanceof Api.User) {
            this.entityMap.set(u.id.toString(), u);
          }
        }
      }
      if (Array.isArray(updates.chats)) {
        for (const c of updates.chats) {
          if (c instanceof Api.Chat) {
            this.entityMap.set(`-${c.id.toString()}`, c);
          } else if (c instanceof Api.Channel) {
            this.entityMap.set(`-100${c.id.toString()}`, c);
          }
        }
      }
      for (const u of updates.updates ?? []) {
        if (
          (u instanceof Api.UpdateNewMessage || u instanceof Api.UpdateNewChannelMessage) &&
          u.message instanceof Api.Message
        ) {
          const effectiveChatId = peerIdToChatId(u.message.peerId) || chatId;
          return this.mapGramMessage(u.message, effectiveChatId);
        }
      }
    }
    return null;
  }

  public async checkMyUsername(
    rawUsername: string
  ): Promise<{available: boolean; error?: string}> {
    const clean = rawUsername.trim().replace(/^@+/, '');
    if (!clean) return {available: true};
    if (this.me?.username && this.me.username.toLowerCase() === clean.toLowerCase()) {
      return {available: true};
    }
    if (!/^[a-zA-Z]/.test(clean)) {
      return {available: false, error: 'Имя должно начинаться с латинской буквы'};
    }
    if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(clean)) {
      return {available: false, error: 'Допустимы только латиница, цифры и «_»'};
    }
    if (clean.length < 5) {
      return {available: false, error: 'Минимум 5 символов'};
    }
    if (clean.length > 32) {
      return {available: false, error: 'Максимум 32 символа'};
    }
    if (clean.endsWith('_')) {
      return {available: false, error: 'Имя не может заканчиваться на «_»'};
    }
    if (!this.client) {
      return {available: false, error: 'Нет подключения к Telegram'};
    }
    try {
      await this.ensureConnected();
      const ok = await this.client.invoke(
        new Api.account.CheckUsername({username: clean})
      );
      return ok
        ? {available: true}
        : {available: false, error: 'Это имя уже занято'};
    } catch (err: unknown) {
      const msg = extractErrorMessage(err);
      if (msg.includes('USERNAME_OCCUPIED')) {
        return {available: false, error: 'Это имя уже занято'};
      }
      if (msg.includes('USERNAME_PURCHASE_AVAILABLE')) {
        return {available: false, error: 'Это имя доступно только на Fragment'};
      }
      if (msg.includes('USERNAME_INVALID')) {
        return {available: false, error: 'Недопустимое имя пользователя'};
      }
      if (msg.includes('USERNAME_NOT_MODIFIED')) {
        return {available: true};
      }
      return {available: false, error: humanizeTelegramError(msg)};
    }
  }

  public async updateMyUsername(rawUsername: string): Promise<string> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram');
    }
    const clean = rawUsername.trim().replace(/^@+/, '');
    if (clean) {
      if (!/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(clean) || clean.endsWith('_')) {
        throw new Error(
          'Имя пользователя: 5–32 символа, начинается с буквы, только латиница, цифры и «_»'
        );
      }
    }
    await this.ensureConnected();
    try {
      const res = await this.client.invoke(
        new Api.account.UpdateUsername({username: clean})
      );
      const nextUsername =
        res instanceof Api.User ? res.username || '' : clean;
      if (this.me) {
        this.me = {
          ...this.me,
          username: nextUsername || undefined,
        };
        const cached = this.entityMap.get(this.me.id);
        if (cached instanceof Api.User) {
          cached.username = nextUsername || undefined;
          this.entityMap.set(this.me.id, cached);
        }
      }
      return nextUsername;
    } catch (err: unknown) {
      const msg = extractErrorMessage(err);
      if (msg.includes('USERNAME_NOT_MODIFIED')) {
        return clean;
      }
      throw new Error(humanizeTelegramError(msg));
    }
  }

  public async getSavedStarGiftsForPeer(peerId: string | 'me'): Promise<StarGiftItem[]> {
    if (!this.client) return [];
    try {
      return await fetchSavedStarGiftsForPeer(this.client, peerId);
    } catch (e) {
      console.warn('[MTProto] Не удалось загрузить подарки пользователя:', e);
      return [];
    }
  }

  public async getSavedStarGiftsPageForPeer(
    peerId: string | 'me',
    offset = '',
    limit = 6,
    startIndex = 0
  ): Promise<SavedStarGiftsPageResult> {
    if (!this.client) return {items: [], totalCount: 0, nextOffset: ''};
    try {
      return await fetchSavedStarGiftsPageForPeer(
        this.client,
        peerId,
        offset,
        limit,
        startIndex
      );
    } catch (e) {
      console.warn('[MTProto] Не удалось загрузить страницу подарков пользователя:', e);
      return {items: [], totalCount: 0, nextOffset: ''};
    }
  }

  public async getRemainingSavedStarGiftsForPeer(
    peerId: string | 'me',
    initialOffset: string,
    startIndex = 0
  ): Promise<{items: StarGiftItem[]; totalCount?: number}> {
    if (!this.client) return {items: []};
    try {
      return await fetchRemainingSavedStarGiftsForPeer(
        this.client,
        peerId,
        initialOffset,
        startIndex
      );
    } catch (e) {
      console.warn('[MTProto] Не удалось догрузить остальные подарки:', e);
      return {items: []};
    }
  }

  private parseTwoFactorError(err: unknown): {
    isEmailUnconfirmed: boolean;
    codeLength: number;
    message: string;
  } {
    const raw =
      err && typeof err === 'object' && 'errorMessage' in err
        ? String((err as {errorMessage?: unknown}).errorMessage ?? '')
        : err instanceof Error
          ? err.message
          : String(err ?? '');

    const unconfirmedMatch = /EMAIL_UNCONFIRMED_(\d+)/i.exec(raw);
    if (unconfirmedMatch) {
      return {
        isEmailUnconfirmed: true,
        codeLength: Math.max(4, Number(unconfirmedMatch[1]) || 6),
        message: 'Подтвердите электронную почту кодом из письма.',
      };
    }
    if (/PASSWORD_HASH_INVALID/i.test(raw)) {
      return {
        isEmailUnconfirmed: false,
        codeLength: 0,
        message: 'Неверный текущий облачный пароль.',
      };
    }
    if (/PASSWORD_EMPTY/i.test(raw)) {
      return {
        isEmailUnconfirmed: false,
        codeLength: 0,
        message: 'Введите пароль.',
      };
    }
    if (/PASSWORD_MISSING/i.test(raw)) {
      return {
        isEmailUnconfirmed: false,
        codeLength: 0,
        message: 'Сначала установите облачный пароль.',
      };
    }
    if (/PASSWORD_RECOVERY_NA/i.test(raw)) {
      return {
        isEmailUnconfirmed: false,
        codeLength: 0,
        message: 'Почта для восстановления не подключена.',
      };
    }
    if (/EMAIL_INVALID/i.test(raw)) {
      return {
        isEmailUnconfirmed: false,
        codeLength: 0,
        message: 'Некорректный адрес электронной почты.',
      };
    }
    if (/EMAIL_NOT_ALLOWED/i.test(raw)) {
      return {
        isEmailUnconfirmed: false,
        codeLength: 0,
        message: 'Этот адрес почты нельзя использовать.',
      };
    }
    if (/CODE_INVALID|EMAIL_CODE_INVALID/i.test(raw)) {
      return {
        isEmailUnconfirmed: false,
        codeLength: 0,
        message: 'Неверный код подтверждения из письма.',
      };
    }
    if (/EMAIL_HASH_EXPIRED|CODE_EXPIRED/i.test(raw)) {
      return {
        isEmailUnconfirmed: false,
        codeLength: 0,
        message: 'Срок действия кода истёк. Запросите код повторно.',
      };
    }
    if (/NEW_SETTINGS_EMPTY/i.test(raw)) {
      return {
        isEmailUnconfirmed: false,
        codeLength: 0,
        message: 'Данные не изменились.',
      };
    }
    if (/FLOOD_WAIT/i.test(raw)) {
      return {
        isEmailUnconfirmed: false,
        codeLength: 0,
        message: 'Слишком много попыток. Подождите немного и повторите.',
      };
    }
    return {
      isEmailUnconfirmed: false,
      codeLength: 0,
      message: raw.trim() || 'Не удалось обновить настройки двухэтапной аутентификации.',
    };
  }

  private createFreshSaltedNewAlgo(
    pwd: Api.account.Password
  ): Api.PasswordKdfAlgoSHA256SHA256PBKDF2HMACSHA512iter100000SHA256ModPow {
    if (!(pwd.newAlgo instanceof Api.PasswordKdfAlgoSHA256SHA256PBKDF2HMACSHA512iter100000SHA256ModPow)) {
      throw new Error('Telegram вернул неподдерживаемый алгоритм шифрования пароля.');
    }
    const extra = new Uint8Array(32);
    crypto.getRandomValues(extra);
    return new Api.PasswordKdfAlgoSHA256SHA256PBKDF2HMACSHA512iter100000SHA256ModPow({
      salt1: Buffer.concat([Buffer.from(pwd.newAlgo.salt1), Buffer.from(extra)]),
      salt2: Buffer.from(pwd.newAlgo.salt2),
      g: pwd.newAlgo.g,
      p: Buffer.from(pwd.newAlgo.p),
    });
  }

  public async getTwoFactorStatus(): Promise<{
    hasPassword: boolean;
    hasRecovery: boolean;
    hint: string;
    emailUnconfirmedPattern: string;
    pendingResetDate: number;
    loginEmailPattern: string;
  }> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram.');
    }
    await this.ensureConnected();
    const pwd = await this.client.invoke(new Api.account.GetPassword());
    return {
      hasPassword: Boolean(pwd.hasPassword),
      hasRecovery: Boolean(pwd.hasRecovery),
      hint: pwd.hint ?? '',
      emailUnconfirmedPattern: pwd.emailUnconfirmedPattern ?? '',
      pendingResetDate: pwd.pendingResetDate ?? 0,
      loginEmailPattern: pwd.loginEmailPattern ?? '',
    };
  }

  public async verifyTwoFactorPassword(currentPassword: string): Promise<boolean> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram.');
    }
    await this.ensureConnected();
    const pwd = await this.client.invoke(new Api.account.GetPassword());
    if (!pwd.hasPassword) return true;
    try {
      const check = await tgPassword.computeCheck(pwd, currentPassword);
      await this.client.invoke(new Api.auth.CheckPassword({password: check}));
      return true;
    } catch (err) {
      const parsed = this.parseTwoFactorError(err);
      throw new Error(parsed.message);
    }
  }

  public async getTwoFactorRecoveryEmail(currentPassword: string): Promise<string> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram.');
    }
    await this.ensureConnected();
    const pwd = await this.client.invoke(new Api.account.GetPassword());
    if (!pwd.hasPassword) return '';
    try {
      const check = await tgPassword.computeCheck(pwd, currentPassword);
      const settings = await this.client.invoke(
        new Api.account.GetPasswordSettings({password: check})
      );
      return settings.email ?? '';
    } catch (err) {
      const parsed = this.parseTwoFactorError(err);
      throw new Error(parsed.message);
    }
  }

  public async enableTwoFactorPassword(params: {
    newPassword: string;
    hint?: string;
    email?: string;
  }): Promise<{needsEmailConfirmation: boolean; codeLength?: number}> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram.');
    }
    await this.ensureConnected();
    const pwd = await this.client.invoke(new Api.account.GetPassword());
    const newAlgo = this.createFreshSaltedNewAlgo(pwd);
    const newPasswordHash = await tgPassword.computeDigest(newAlgo, params.newPassword);
    const cleanEmail = params.email?.trim() || undefined;
    try {
      await this.client.invoke(
        new Api.account.UpdatePasswordSettings({
          password: new Api.InputCheckPasswordEmpty(),
          newSettings: new Api.account.PasswordInputSettings({
            newAlgo,
            newPasswordHash,
            hint: params.hint?.trim() ?? '',
            ...(cleanEmail ? {email: cleanEmail} : {}),
          }),
        })
      );
      return {needsEmailConfirmation: false};
    } catch (err) {
      const parsed = this.parseTwoFactorError(err);
      if (parsed.isEmailUnconfirmed) {
        return {needsEmailConfirmation: true, codeLength: parsed.codeLength};
      }
      throw new Error(parsed.message);
    }
  }

  public async changeTwoFactorPassword(params: {
    currentPassword: string;
    newPassword: string;
    hint?: string;
  }): Promise<void> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram.');
    }
    await this.ensureConnected();
    const pwd = await this.client.invoke(new Api.account.GetPassword());
    if (!pwd.hasPassword) {
      throw new Error('Облачный пароль ещё не установлен.');
    }
    try {
      const check = await tgPassword.computeCheck(pwd, params.currentPassword);
      const newAlgo = this.createFreshSaltedNewAlgo(pwd);
      const newPasswordHash = await tgPassword.computeDigest(newAlgo, params.newPassword);
      await this.client.invoke(
        new Api.account.UpdatePasswordSettings({
          password: check,
          newSettings: new Api.account.PasswordInputSettings({
            newAlgo,
            newPasswordHash,
            hint: params.hint?.trim() ?? '',
          }),
        })
      );
    } catch (err) {
      const parsed = this.parseTwoFactorError(err);
      throw new Error(parsed.message);
    }
  }

  public async updateTwoFactorEmail(params: {
    currentPassword: string;
    email: string;
  }): Promise<{needsEmailConfirmation: boolean; codeLength?: number}> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram.');
    }
    await this.ensureConnected();
    const pwd = await this.client.invoke(new Api.account.GetPassword());
    if (!pwd.hasPassword) {
      throw new Error('Сначала установите облачный пароль.');
    }
    try {
      const check = await tgPassword.computeCheck(pwd, params.currentPassword);
      await this.client.invoke(
        new Api.account.UpdatePasswordSettings({
          password: check,
          newSettings: new Api.account.PasswordInputSettings({
            email: params.email.trim(),
          }),
        })
      );
      return {needsEmailConfirmation: false};
    } catch (err) {
      const parsed = this.parseTwoFactorError(err);
      if (parsed.isEmailUnconfirmed) {
        return {needsEmailConfirmation: true, codeLength: parsed.codeLength};
      }
      throw new Error(parsed.message);
    }
  }

  public async disableTwoFactorPassword(currentPassword: string): Promise<void> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram.');
    }
    await this.ensureConnected();
    const pwd = await this.client.invoke(new Api.account.GetPassword());
    if (!pwd.hasPassword) return;
    try {
      const check = await tgPassword.computeCheck(pwd, currentPassword);
      await this.client.invoke(
        new Api.account.UpdatePasswordSettings({
          password: check,
          newSettings: new Api.account.PasswordInputSettings({
            newAlgo: new Api.PasswordKdfAlgoUnknown(),
            newPasswordHash: Buffer.alloc(0),
            hint: '',
            email: '',
          }),
        })
      );
    } catch (err) {
      const parsed = this.parseTwoFactorError(err);
      throw new Error(parsed.message);
    }
  }

  public async confirmTwoFactorEmail(code: string): Promise<void> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram.');
    }
    await this.ensureConnected();
    try {
      await this.client.invoke(
        new Api.account.ConfirmPasswordEmail({code: code.trim()})
      );
    } catch (err) {
      const parsed = this.parseTwoFactorError(err);
      throw new Error(parsed.message);
    }
  }

  public async resendTwoFactorEmail(): Promise<void> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram.');
    }
    await this.ensureConnected();
    try {
      await this.client.invoke(new Api.account.ResendPasswordEmail());
    } catch (err) {
      const parsed = this.parseTwoFactorError(err);
      throw new Error(parsed.message);
    }
  }

  public async cancelTwoFactorEmail(): Promise<void> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram.');
    }
    await this.ensureConnected();
    try {
      await this.client.invoke(new Api.account.CancelPasswordEmail());
    } catch (err) {
      const parsed = this.parseTwoFactorError(err);
      throw new Error(parsed.message);
    }
  }

  public async declineTwoFactorReset(): Promise<void> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram.');
    }
    await this.ensureConnected();
    try {
      await this.client.invoke(new Api.account.DeclinePasswordReset());
    } catch (err) {
      const parsed = this.parseTwoFactorError(err);
      throw new Error(parsed.message);
    }
  }

  public async getActiveSessions(): Promise<ActiveSession[]> {
    if (!this.client) return [];
    return fetchActiveSessions(this.client);
  }

  public async terminateSession(hash: unknown): Promise<boolean> {
    if (!this.client) return false;
    try {
      await this.ensureConnected();
    } catch {
      return false;
    }
    return terminateSession(this.client, hash);
  }

  public async terminateSessionStrict(hash: unknown): Promise<void> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram');
    }
    await this.ensureConnected();
    return terminateSessionStrict(this.client, hash);
  }

  public async terminateAllOtherSessions(): Promise<boolean> {
    if (!this.client) return false;
    try {
      await this.ensureConnected();
    } catch {
      return false;
    }
    return terminateAllOtherSessions(this.client);
  }

  public async terminateAllOtherSessionsStrict(): Promise<void> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram');
    }
    await this.ensureConnected();
    return terminateAllOtherSessionsStrict(this.client);
  }

  public async blockPeer(peerId: string): Promise<boolean> {
    if (!this.client) throw new Error('Нет подключения к Telegram');
    const clean = peerId.trim();
    const cached = this.resolvePeer(clean);
    const targetArg =
      cached ?? (/^-?\d+$/.test(clean) ? bigInt(clean) : clean);
    const inputEntity = await this.client.getInputEntity(
      targetArg as Parameters<TelegramClient['getInputEntity']>[0]
    );
    await this.client.invoke(
      new Api.contacts.Block({
        id: inputEntity,
      })
    );
    this.callbacks.onPeerBlockedUpdated?.({peerId: clean, blocked: true});
    return true;
  }

  public async unblockPeer(peerId: string): Promise<boolean> {
    if (!this.client) throw new Error('Нет подключения к Telegram');
    const clean = peerId.trim();
    const cached = this.resolvePeer(clean);
    const targetArg =
      cached ?? (/^-?\d+$/.test(clean) ? bigInt(clean) : clean);
    const inputEntity = await this.client.getInputEntity(
      targetArg as Parameters<TelegramClient['getInputEntity']>[0]
    );
    await this.client.invoke(
      new Api.contacts.Unblock({
        id: inputEntity,
      })
    );
    this.callbacks.onPeerBlockedUpdated?.({peerId: clean, blocked: false});
    return true;
  }

  public async startBot(peerId: string, startParam?: string): Promise<boolean> {
    if (!this.client) throw new Error('Нет подключения к Telegram');
    await this.ensureConnected();
    const clean = peerId.trim();
    const trimmedParam = (startParam ?? '').trim();
    const cached = this.resolvePeer(clean);
    const targetArg =
      cached ?? (/^-?\d+$/.test(clean) ? bigInt(clean) : clean);
    const inputPeer = await this.client.getInputEntity(
      targetArg as Parameters<TelegramClient['getInputEntity']>[0]
    );
    const inputUser =
      cached instanceof Api.User && cached.accessHash
        ? new Api.InputUser({
            userId: cached.id,
            accessHash: cached.accessHash,
          })
        : (inputPeer as unknown as Api.TypeInputUser);

    if (trimmedParam) {
      try {
        const randBytes = new Uint8Array(8);
        if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
          crypto.getRandomValues(randBytes);
        } else {
          for (let i = 0; i < 8; i++) randBytes[i] = Math.floor(Math.random() * 256);
        }
        randBytes[0] &= 0x7f;
        let randomId = bigInt(0);
        for (let i = 0; i < 8; i++) {
          randomId = randomId.shiftLeft(8).or(randBytes[i]);
        }
        await this.client.invoke(
          new Api.messages.StartBot({
            bot: inputUser,
            peer: inputPeer,
            randomId: randomId.isZero() ? bigInt(Date.now()) : randomId,
            startParam: trimmedParam,
          })
        );
        return true;
      } catch (err) {
        console.warn('[TelegramService] messages.StartBot error, falling back to /start:', err);
        try {
          await this.sendMessage(clean, `/start ${trimmedParam}`);
          return true;
        } catch {
          return false;
        }
      }
    }

    try {
      const randBytes = new Uint8Array(8);
      if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        crypto.getRandomValues(randBytes);
      } else {
        for (let i = 0; i < 8; i++) randBytes[i] = Math.floor(Math.random() * 256);
      }
      randBytes[0] &= 0x7f;
      let randomId = bigInt(0);
      for (let i = 0; i < 8; i++) {
        randomId = randomId.shiftLeft(8).or(randBytes[i]);
      }
      await this.client.invoke(
        new Api.messages.StartBot({
          bot: inputUser,
          peer: inputPeer,
          randomId: randomId.isZero() ? bigInt(Date.now()) : randomId,
          startParam: '',
        })
      );
      return true;
    } catch {
      try {
        await this.sendMessage(clean, '/start');
        return true;
      } catch {
        return false;
      }
    }
  }

  public async saveContact(params: {
    userId: string;
    firstName: string;
    lastName?: string;
    phone?: string;
  }): Promise<FullProfileInfo | null> {
    if (!this.client) throw new Error('Нет подключения к Telegram');
    await this.ensureConnected();

    const cleanId = params.userId.trim();
    const cleanFirst = params.firstName.trim();
    const cleanLast = (params.lastName ?? '').trim();
    const cleanPhone = (params.phone ?? '').replace(/[^\d]/g, '');

    if (!cleanFirst) {
      throw new Error('Введите имя контакта');
    }

    let cached: unknown = this.resolvePeer(cleanId);
    if (!cached && /^\d+$/.test(cleanId)) {
      try {
        cached = await this.client.getEntity(bigInt(cleanId));
        if (cached) {
          this.registerEntities([{id: cleanId, entity: cached}]);
        }
      } catch {
        // Fallback below via InputUserFromMessage
      }
    }

    let inputUser: Api.TypeInputUser | null = null;
    if (cached instanceof Api.User) {
      try {
        const inputPeer = await this.client.getInputEntity(cached);
        if (inputPeer instanceof Api.InputPeerUser) {
          inputUser = new Api.InputUser({
            userId: inputPeer.userId,
            accessHash: inputPeer.accessHash,
          });
        } else if (inputPeer instanceof Api.InputPeerSelf) {
          inputUser = new Api.InputUserSelf();
        }
      } catch {
        // Try message-context fallback below
      }
    }

    if (!inputUser && /^\d+$/.test(cleanId) && this.senderMessageContext.has(cleanId)) {
      const ctx = this.senderMessageContext.get(cleanId)!;
      const ctxEntity = this.resolvePeer(ctx.chatId);
      if (ctxEntity) {
        try {
          const ctxPeer = await this.client.getInputEntity(
            ctxEntity as Parameters<TelegramClient['getInputEntity']>[0]
          );
          inputUser = new Api.InputUserFromMessage({
            peer: ctxPeer,
            msgId: ctx.msgId,
            userId: bigInt(cleanId),
          });
        } catch {
          // ignore
        }
      }
    }

    if (!inputUser) {
      throw new Error('Не удалось найти пользователя');
    }

    const res = await this.client.invoke(
      new Api.contacts.AddContact({
        id: inputUser,
        firstName: cleanFirst,
        lastName: cleanLast,
        phone: cleanPhone,
        addPhonePrivacyException: false,
      })
    );

    const updatedUsers = (res as {users?: unknown[]}).users;
    const updatedUser = Array.isArray(updatedUsers)
      ? updatedUsers.find(
          (u): u is Api.User => u instanceof Api.User && u.id.toString() === cleanId
        )
      : undefined;

    if (updatedUser) {
      this.registerEntities([{id: cleanId, entity: updatedUser}]);
      const parsedStatus = parseUserStatus(updatedUser);
      const prevCached = loadCachedFullProfile(cleanId, this.me?.id);
      const fullName =
        [updatedUser.firstName ?? cleanFirst, updatedUser.lastName ?? cleanLast]
          .filter(Boolean)
          .join(' ')
          .trim() ||
        updatedUser.username ||
        cleanFirst;
      const updatedInfo: FullProfileInfo = {
        ...(prevCached ?? {}),
        id: cleanId,
        name: fullName,
        firstName: updatedUser.firstName ?? cleanFirst,
        lastName: updatedUser.lastName ?? cleanLast,
        username: updatedUser.username || prevCached?.username || undefined,
        phone: updatedUser.phone
          ? `+${updatedUser.phone.replace(/^\+/, '')}`
          : prevCached?.phone,
        isUser: true,
        isBot: Boolean(updatedUser.bot),
        isGroup: false,
        isChannel: false,
        isSelf: Boolean(updatedUser.self),
        isPremium: Boolean((updatedUser as {premium?: boolean}).premium),
        online: parsedStatus.isOnline,
        statusText: parsedStatus.statusText,
        wasOnline: parsedStatus.wasOnline,
        isContact: true,
      };
      saveCachedFullProfile(cleanId, updatedInfo, this.me?.id);
      return updatedInfo;
    }

    const prevCached = loadCachedFullProfile(cleanId, this.me?.id);
    if (prevCached) {
      const fullName = [cleanFirst, cleanLast].filter(Boolean).join(' ').trim() || cleanFirst;
      const updatedInfo: FullProfileInfo = {
        ...prevCached,
        name: fullName,
        firstName: cleanFirst,
        lastName: cleanLast,
        isContact: true,
      };
      saveCachedFullProfile(cleanId, updatedInfo, this.me?.id);
      return updatedInfo;
    }
    return null;
  }

  public async getBlockedUsers(
    offset = 0,
    limit = 100
  ): Promise<{items: BlockedPeerItem[]; totalCount: number}> {
    if (!this.client) return {items: [], totalCount: 0};
    const res = await this.client.invoke(
      new Api.contacts.GetBlocked({offset, limit})
    );
    const users = Array.isArray(res.users) ? res.users : [];
    const chats = Array.isArray(res.chats) ? res.chats : [];
    const userMap = new Map<string, Api.User>();
    const chatMap = new Map<string, Api.Chat | Api.Channel>();

    for (const u of users) {
      if (u instanceof Api.User) {
        const uid = u.id.toString();
        userMap.set(uid, u);
        this.entityMap.set(uid, u);
      }
    }
    for (const c of chats) {
      if (c instanceof Api.Chat || c instanceof Api.Channel) {
        const cid = c instanceof Api.Channel ? `-100${c.id.toString()}` : `-${c.id.toString()}`;
        chatMap.set(c.id.toString(), c);
        this.entityMap.set(cid, c);
      }
    }

    const blockedEntries = Array.isArray(res.blocked) ? res.blocked : [];
    const items: BlockedPeerItem[] = [];
    for (const entry of blockedEntries) {
      if (!entry || !entry.peerId) continue;
      const peerId = entry.peerId;
      if (peerId instanceof Api.PeerUser) {
        const uid = peerId.userId.toString();
        const u = userMap.get(uid);
        if (!u) continue;
        items.push({
          id: uid,
          name:
            [u.firstName, u.lastName].filter(Boolean).join(' ').trim() ||
            u.username ||
            `ID ${uid}`,
          username: u.username || undefined,
          isBot: Boolean(u.bot),
          date: typeof entry.date === 'number' ? entry.date : undefined,
        });
      } else if (peerId instanceof Api.PeerChannel) {
        const c = chatMap.get(peerId.channelId.toString());
        if (!c) continue;
        items.push({
          id: `-100${peerId.channelId.toString()}`,
          name: c.title || 'Канал',
          username: c instanceof Api.Channel ? c.username || undefined : undefined,
          isBot: false,
          date: typeof entry.date === 'number' ? entry.date : undefined,
        });
      }
    }

    const totalCount =
      (res instanceof Api.contacts.BlockedSlice ||
        (res as {className?: string})?.className === 'contacts.BlockedSlice') &&
      typeof (res as Api.contacts.BlockedSlice).count === 'number'
        ? (res as Api.contacts.BlockedSlice).count
        : items.length;

    return {items, totalCount};
  }

  public async searchUsersForBlock(query: string): Promise<BlockedPeerItem[]> {
    if (!this.client) return [];
    const trimmed = query.trim();
    const lower = trimmed.toLowerCase();
    const myId = this.me?.id || '';
    const out: BlockedPeerItem[] = [];
    const seen = new Set<string>();

    const pushUser = (u: Api.User) => {
      const uid = u.id.toString();
      if (!uid || uid === myId || seen.has(uid) || u.deleted || u.self) return;
      seen.add(uid);
      this.entityMap.set(uid, u);
      out.push({
        id: uid,
        name:
          [u.firstName, u.lastName].filter(Boolean).join(' ').trim() ||
          u.username ||
          `ID ${uid}`,
        username: u.username || undefined,
        isBot: Boolean(u.bot),
      });
    };

    const matchesQuery = (u: Api.User): boolean => {
      if (!lower) return true;
      const fullName = [u.firstName, u.lastName].filter(Boolean).join(' ').toLowerCase();
      const uname = (u.username || '').toLowerCase();
      const phone = (u.phone || '').toLowerCase();
      return (
        fullName.includes(lower) ||
        uname.includes(lower) ||
        phone.includes(lower) ||
        u.id.toString().includes(lower)
      );
    };

    // Include users from loaded dialogs/chats cache first (covers non-contacts too)
    for (const ent of this.entityMap.values()) {
      if (ent instanceof Api.User && matchesQuery(ent)) {
        pushUser(ent);
      }
    }

    if (!trimmed) {
      try {
        const contacts = await this.client.invoke(
          new Api.contacts.GetContacts({hash: bigInt.zero})
        );
        if (contacts instanceof Api.contacts.Contacts && Array.isArray(contacts.users)) {
          for (const u of contacts.users) {
            if (u instanceof Api.User) pushUser(u);
          }
        }
      } catch {
        // Keep cached dialog users even if GetContacts fails
      }
      return out;
    }

    try {
      const res = await this.client.invoke(
        new Api.contacts.Search({q: trimmed, limit: 25})
      );
      if (Array.isArray(res.users)) {
        for (const u of res.users) {
          if (u instanceof Api.User) pushUser(u);
        }
      }
    } catch {
      // Keep local matches if global search fails
    }
    return out;
  }

  public async getFullProfile(entityId: string | 'me'): Promise<FullProfileInfo | null> {
    const isMe = entityId === 'me' || (this.me?.id && entityId === this.me.id);
    const targetId = isMe ? this.me?.id || 'me' : entityId.trim();
    const accountId = this.me?.id;
    const persistProfile = (info: FullProfileInfo): FullProfileInfo => {
      if (targetId && targetId !== 'me') {
        saveCachedFullProfile(targetId, info, accountId);
      }
      return info;
    };

    if (!this.client) {
      return loadCachedFullProfile(targetId, accountId);
    }
    try {
      await this.ensureConnected();
    } catch {
      return loadCachedFullProfile(targetId, accountId);
    }
    let cached: unknown = isMe ? this.entityMap.get(targetId) ?? 'me' : this.resolvePeer(targetId);

    const buildUserResult = (
      userObj: Api.User,
      fullUser?: Api.UserFull,
      chatsList?: Api.TypeChat[]
    ): FullProfileInfo => {
      this.registerEntities([{id: userObj.id.toString(), entity: userObj}]);
      const parsedStatus = parseUserStatus(userObj);
      const rawPersonalChId = (fullUser as {personalChannelId?: unknown} | undefined)?.personalChannelId;
      const prevCachedForUser = loadCachedFullProfile(userObj.id.toString(), accountId);
      let personalChannel: FullProfileInfo['personalChannel'];
      if (rawPersonalChId && rawPersonalChId.toString() !== '0') {
        const pchIdStr = rawPersonalChId.toString();
        const fullChId = `-100${pchIdStr}`;
        const foundChat = (chatsList ?? []).find(
          (c): c is Api.Channel => c instanceof Api.Channel && c.id.toString() === pchIdStr
        );
        const mappedChat = this.entityMap.get(fullChId);
        const channelEntity =
          foundChat ?? (mappedChat instanceof Api.Channel ? mappedChat : undefined);
        if (channelEntity) {
          this.registerEntities([{id: fullChId, entity: channelEntity}]);
          personalChannel = {
            id: fullChId,
            title: channelEntity.title,
            username: channelEntity.username || undefined,
            participantsCount: channelEntity.participantsCount,
          };
        } else if (prevCachedForUser?.personalChannel?.id === fullChId) {
          personalChannel = prevCachedForUser.personalChannel;
        } else {
          personalChannel = {
            id: fullChId,
            title: `Канал ${pchIdStr}`,
          };
        }
      }
      if (userObj.self) {
        personalChannel = this.resolveEffectiveSelfPersonalChannel(
          personalChannel,
          userObj.id.toString()
        );
      }
      const rawProfileColor = (userObj as {profileColor?: {color?: number}; color?: {color?: number}});
      const profileColorId =
        typeof rawProfileColor?.profileColor?.color === 'number'
          ? rawProfileColor.profileColor.color
          : typeof rawProfileColor?.color?.color === 'number'
            ? rawProfileColor.color.color
            : undefined;
      const rawEmojiStatus = (userObj as {emojiStatus?: unknown})?.emojiStatus;
      const emojiStatusDocId =
        rawEmojiStatus instanceof Api.EmojiStatus && rawEmojiStatus.documentId
          ? rawEmojiStatus.documentId.toString()
          : undefined;
      return persistProfile({
        id: userObj.id.toString(),
        name:
          [userObj.firstName, userObj.lastName].filter(Boolean).join(' ').trim() ||
          userObj.username ||
          'Пользователь',
        firstName: userObj.firstName || '',
        lastName: userObj.lastName || '',
        username: userObj.username || undefined,
        phone: userObj.phone ? `+${userObj.phone.replace(/^\+/, '')}` : undefined,
        bio: fullUser?.about || undefined,
        isUser: true,
        isBot: Boolean(userObj.bot),
        isGroup: false,
        isChannel: false,
        isSelf: Boolean(userObj.self),
        isPremium: Boolean((userObj as {premium?: boolean}).premium),
        online: parsedStatus.isOnline,
        statusText: parsedStatus.statusText,
        wasOnline: parsedStatus.wasOnline,
        isContact: Boolean(userObj.contact),
        birthday: parseApiBirthday((fullUser as {birthday?: unknown} | undefined)?.birthday),
        blocked: Boolean((fullUser as {blocked?: boolean} | undefined)?.blocked),
        personalChannel,
        profileColorId,
        emojiStatusDocId,
        starsRating: parseApiStarsRating(
          (fullUser as {starsRating?: unknown} | undefined)?.starsRating
        ),
        starsMyPendingRating: parseApiStarsRating(
          (fullUser as {starsMyPendingRating?: unknown} | undefined)?.starsMyPendingRating
        ),
        starsMyPendingRatingDate: (() => {
          const d = (fullUser as {starsMyPendingRatingDate?: unknown} | undefined)
            ?.starsMyPendingRatingDate;
          return typeof d === 'number' && d > 0 ? d : undefined;
        })(),
      });
    };

    const resolveFromMessageContext = async (
      idStr: string
    ): Promise<Api.TypeInputPeer | null> => {
      const ctx = this.senderMessageContext.get(idStr);
      if (!ctx || !this.client) return null;
      const ctxEntity = this.resolvePeer(ctx.chatId);
      if (!ctxEntity) return null;
      try {
        return await this.client.getInputEntity(
          ctxEntity as Parameters<TelegramClient['getInputEntity']>[0]
        );
      } catch {
        return null;
      }
    };

    if (!isMe && !cached && /^-?\d+$/.test(targetId)) {
      try {
        const fetched = await this.client.getEntity(bigInt(targetId));
        if (fetched) {
          cached = fetched;
          this.registerEntities([{id: targetId, entity: fetched}]);
        }
      } catch {
        // Leave cached undefined and try message-context fallback below
      }
    }

    try {
      const isPositiveUserId = /^\d+$/.test(targetId);
      const isNegativeChannelId = /^-100\d+$/.test(targetId);

      // 1. User profile (full, min commenter via InputUserFromMessage, or username fallback)
      if (isMe || cached instanceof Api.User || cached === 'me' || (!cached && isPositiveUserId)) {
        const candidates: Api.TypeInputUser[] = [];
        if (isMe || cached === 'me') {
          candidates.push(new Api.InputUserSelf());
        } else {
          if (cached instanceof Api.User && !(cached as {min?: boolean}).min) {
            try {
              const inputEntity = await this.client.getInputEntity(cached);
              if (inputEntity instanceof Api.InputPeerUser) {
                candidates.push(
                  new Api.InputUser({
                    userId: inputEntity.userId,
                    accessHash: inputEntity.accessHash,
                  })
                );
              } else if (inputEntity instanceof Api.InputPeerSelf) {
                candidates.push(new Api.InputUserSelf());
              }
            } catch {
              // ignore and try other candidates
            }
          }
          if (isPositiveUserId && this.senderMessageContext.has(targetId)) {
            const ctx = this.senderMessageContext.get(targetId)!;
            const ctxPeer = await resolveFromMessageContext(targetId);
            if (ctxPeer) {
              candidates.push(
                new Api.InputUserFromMessage({
                  peer: ctxPeer,
                  msgId: ctx.msgId,
                  userId: bigInt(targetId),
                })
              );
            }
          }
          if (cached instanceof Api.User) {
            try {
              const inputEntity = await this.client.getInputEntity(cached);
              if (inputEntity instanceof Api.InputPeerUser) {
                candidates.push(
                  new Api.InputUser({
                    userId: inputEntity.userId,
                    accessHash: inputEntity.accessHash,
                  })
                );
              }
            } catch {
              // ignore
            }
          }
        }

        for (const inputUser of candidates) {
          try {
            const res = await this.client.invoke(
              new Api.users.GetFullUser({id: inputUser})
            );
            const userObj =
              res.users.find((u): u is Api.User =>
                isMe
                  ? u instanceof Api.User && Boolean(u.self)
                  : u instanceof Api.User && u.id.toString() === targetId
              ) || (res.users[0] instanceof Api.User ? res.users[0] : undefined);
            if (userObj) {
              return buildUserResult(userObj, res.fullUser, res.chats);
            }
          } catch {
            // Try next candidate (e.g. InputUserFromMessage)
          }
        }

        // Last-chance username lookup if the user had a username on a min stub
        if (cached instanceof Api.User && cached.username) {
          try {
            const resolved = await this.client.invoke(
              new Api.contacts.ResolveUsername({username: cached.username})
            );
            const u = resolved.users.find(
              (item): item is Api.User => item instanceof Api.User
            );
            if (u) {
              this.registerEntities([{id: u.id.toString(), entity: u}]);
              const res = await this.client.invoke(
                new Api.users.GetFullUser({
                  id: new Api.InputUser({
                    userId: u.id,
                    accessHash: u.accessHash ?? bigInt(0),
                  }),
                })
              );
              const fullUserObj =
                res.users.find((x): x is Api.User => x instanceof Api.User) ?? u;
              return buildUserResult(fullUserObj, res.fullUser, res.chats);
            }
          } catch {
            // Fall through to cached entity fallback
          }
        }
      }

      // 2. Channel / Supergroup profile (including commenters writing as a channel)
      if (cached instanceof Api.Channel || (!cached && isNegativeChannelId)) {
        const channelCandidates: Api.TypeInputChannel[] = [];
        if (cached instanceof Api.Channel && !(cached as {min?: boolean}).min) {
          try {
            const inputEntity = await this.client.getInputEntity(cached);
            if (inputEntity instanceof Api.InputPeerChannel) {
              channelCandidates.push(
                new Api.InputChannel({
                  channelId: inputEntity.channelId,
                  accessHash: inputEntity.accessHash,
                })
              );
            }
          } catch {
            // ignore
          }
        }
        if (isNegativeChannelId && this.senderMessageContext.has(targetId)) {
          const ctx = this.senderMessageContext.get(targetId)!;
          const ctxPeer = await resolveFromMessageContext(targetId);
          if (ctxPeer) {
            channelCandidates.push(
              new Api.InputChannelFromMessage({
                peer: ctxPeer,
                msgId: ctx.msgId,
                channelId: bigInt(targetId.replace(/^-100/, '')),
              })
            );
          }
        }
        if (cached instanceof Api.Channel) {
          try {
            const inputEntity = await this.client.getInputEntity(cached);
            if (inputEntity instanceof Api.InputPeerChannel) {
              channelCandidates.push(
                new Api.InputChannel({
                  channelId: inputEntity.channelId,
                  accessHash: inputEntity.accessHash,
                })
              );
            }
          } catch {
            // ignore
          }
        }

        for (const ch of channelCandidates) {
          try {
            const res = await this.client.invoke(
              new Api.channels.GetFullChannel({channel: ch})
            );
            const fullChat = res.fullChat as Api.ChannelFull | undefined;
            const freshChannel =
              res.chats.find(
                (c): c is Api.Channel =>
                  c instanceof Api.Channel &&
                  `-100${c.id.toString()}` === targetId
              ) ?? (cached instanceof Api.Channel ? cached : undefined);
            if (freshChannel) {
              this.registerEntities([{id: targetId, entity: freshChannel}]);
            }
            const isGroup = Boolean(freshChannel?.megagroup);
            return persistProfile({
              id: targetId,
              name: freshChannel?.title || 'Без названия',
              username: freshChannel?.username || undefined,
              bio: fullChat?.about || undefined,
              participantsCount:
                typeof fullChat?.participantsCount === 'number'
                  ? fullChat.participantsCount
                  : undefined,
              isUser: false,
              isBot: false,
              isGroup,
              isChannel: !isGroup,
              isSelf: false,
            });
          } catch {
            // try next candidate
          }
        }
      }

      if (cached instanceof Api.Chat) {
        const res = await this.client.invoke(
          new Api.messages.GetFullChat({chatId: cached.id})
        );
        const fullChat = res.fullChat as Api.ChatFull | undefined;
        const participantsCount =
          fullChat?.participants && 'participants' in fullChat.participants
            ? fullChat.participants.participants.length
            : typeof cached.participantsCount === 'number'
              ? cached.participantsCount
              : undefined;
        return persistProfile({
          id: targetId,
          name: cached.title || 'Группа',
          bio: fullChat?.about || undefined,
          participantsCount,
          isUser: false,
          isBot: false,
          isGroup: true,
          isChannel: false,
          isSelf: false,
        });
      }
    } catch {
      // Fallback below using basic cached entity fields
    }

    if (cached instanceof Api.User) {
      const parsedStatus = parseUserStatus(cached);
      const prevCached = loadCachedFullProfile(cached.id.toString(), accountId);
      return {
        ...(prevCached ?? {}),
        id: cached.id.toString(),
        name:
          [cached.firstName, cached.lastName].filter(Boolean).join(' ').trim() ||
          cached.username ||
          prevCached?.name ||
          'Пользователь',
        firstName: cached.firstName || prevCached?.firstName || '',
        lastName: cached.lastName || prevCached?.lastName || '',
        username: cached.username || prevCached?.username || undefined,
        phone: cached.phone
          ? `+${cached.phone.replace(/^\+/, '')}`
          : prevCached?.phone,
        isUser: true,
        isBot: Boolean(cached.bot),
        isGroup: false,
        isChannel: false,
        isSelf: Boolean(cached.self),
        isPremium: Boolean((cached as {premium?: boolean}).premium ?? prevCached?.isPremium),
        online: parsedStatus.isOnline,
        statusText: parsedStatus.statusText,
        wasOnline: parsedStatus.wasOnline,
        isContact: Boolean(cached.contact),
      };
    }

    if (cached instanceof Api.Channel || cached instanceof Api.Chat) {
      const isGroup =
        cached instanceof Api.Chat || (cached instanceof Api.Channel && Boolean(cached.megagroup));
      return {
        id: targetId,
        name: cached.title || 'Без названия',
        username: cached instanceof Api.Channel ? cached.username || undefined : undefined,
        participantsCount:
          typeof cached.participantsCount === 'number' ? cached.participantsCount : undefined,
        isUser: false,
        isBot: false,
        isGroup,
        isChannel: !isGroup,
        isSelf: false,
      };
    }

    const fallbackCached = loadCachedFullProfile(targetId, accountId);
    if (fallbackCached) return fallbackCached;
    return null;
  }

  public getCachedMessageMediaUrl(msg: ChatMessage): string | null {
    const cacheKey = makeMessageMediaCacheKey(msg);
    return this.mediaUrlCache.get(cacheKey)?.url ?? null;
  }

  public async getMessageMediaUrl(
    msg: ChatMessage,
    onProgress?: (percent: number) => void
  ): Promise<{url: string; mimeType: string} | null> {
    const cacheKey = makeMessageMediaCacheKey(msg);
    const cached = this.mediaUrlCache.get(cacheKey);
    if (cached) {
      onProgress?.(100);
      return cached;
    }

    const inFlight = this.inFlightMedia.get(cacheKey);
    if (inFlight) return inFlight;

    const mimeType = msg.media?.mimeType || guessMimeType(msg.media?.type);
    const category = mapMessageMediaCategory(msg.media?.type);
    const priority =
      msg.media?.type === 'photo' || Boolean(onProgress) ? 'high' : 'normal';

    const promise = (async (): Promise<{url: string; mimeType: string} | null> => {
      try {
        // Check IndexedDB before requiring live client/rawMessage so cached media renders on reload
        try {
          const idbUrl = await getMediaFromCache(cacheKey);
          if (idbUrl) {
            const entry = {url: idbUrl, mimeType};
            this.mediaUrlCache.set(cacheKey, entry);
            onProgress?.(100);
            if (
              (msg.media?.type === 'photo' || mimeType.startsWith('image/')) &&
              idbUrl.startsWith('data:') &&
              idbUrl.length <= 360_000
            ) {
              cacheMessageMediaDataUrl(msg.chatId, msg.id, idbUrl);
            }
            return entry;
          }
        } catch {
          // ignore IndexedDB read error
        }

        if (!this.client || !msg.rawMessage) return null;
        if (!this.client.connected) {
          await this.ensureConnected().catch(() => {});
        }
        if (!this.client) return null;
        const url = await downloadAndCacheTelegramMedia(
          this.client,
          msg.rawMessage as Api.Message,
          cacheKey,
          mimeType,
          category,
          onProgress,
          undefined,
          priority
        );
        if (!url) return null;
        const entry = {url, mimeType};
        this.mediaUrlCache.set(cacheKey, entry);
        // Persist compact DataURL in memory for Anti-Delete photos
        if (
          (msg.media?.type === 'photo' || mimeType.startsWith('image/')) &&
          url.startsWith('data:') &&
          url.length <= 360_000
        ) {
          cacheMessageMediaDataUrl(msg.chatId, msg.id, url);
        }
        return entry;
      } catch {
        return null;
      } finally {
        this.inFlightMedia.delete(cacheKey);
      }
    })();

    this.inFlightMedia.set(cacheKey, promise);
    return promise;
  }

  public async createOwnedMediaUrl(
    msg: ChatMessage,
    onProgress?: (percent: number) => void
  ): Promise<string | null> {
    const entry = await this.getMessageMediaUrl(msg, onProgress);
    return entry?.url ?? null;
  }

  public async createDocumentMediaUrl(
    doc: Api.Document,
    mimeType = 'audio/mpeg',
    onProgress?: (percent: number) => void
  ): Promise<string | null> {
    if (!this.client) return null;
    const cacheKey = `audio_doc_${doc.id.toString()}`;
    const existing = this.mediaUrlCache.get(cacheKey);
    if (existing?.url) {
      onProgress?.(100);
      return existing.url;
    }

    const inflight = this.inFlightMedia.get(cacheKey);
    if (inflight) {
      const res = await inflight;
      return res?.url ?? null;
    }

    const client = this.client;
    const resolvedMime = doc.mimeType || mimeType;
    const promise = (async () => {
      try {
        if (!client.connected) {
          await this.ensureConnected().catch(() => {});
        }
        const url = await downloadAndCacheTelegramMedia(
          client,
          new Api.MessageMediaDocument({document: doc}),
          cacheKey,
          resolvedMime,
          'files',
          onProgress,
          undefined,
          'high'
        );
        if (url) {
          const entry = {url, mimeType: resolvedMime};
          this.mediaUrlCache.set(cacheKey, entry);
          return entry;
        }
        return null;
      } catch {
        return null;
      } finally {
        this.inFlightMedia.delete(cacheKey);
      }
    })();

    this.inFlightMedia.set(cacheKey, promise);
    const result = await promise;
    return result?.url ?? null;
  }

  public getCachedAudioCoverUrl(docId: string): string | null | undefined {
    if (!docId) return undefined;
    return this.audioCoverCache.get(docId);
  }

  public async getAudioCoverUrl(
    docOrMsg: Api.Document | ChatMessage | undefined | null,
    options?: {
      priority?: 'high' | 'normal' | 'low';
      audioUrl?: string | null;
      probeEmbedded?: boolean;
      onRefreshDocument?: () => Promise<Api.Document | null>;
    }
  ): Promise<string | null> {
    if (!docOrMsg) return null;
    const rawDoc =
      'rawMessage' in docOrMsg
        ? (
            docOrMsg.rawMessage as {
              media?: {document?: Api.Document};
            } | undefined
          )?.media?.document
        : docOrMsg;

    let doc = rawDoc as
      | (Api.Document & {
          id?: {toString: () => string};
          thumbs?: unknown[];
          dcId?: number;
        })
      | undefined;

    const docId = doc?.id ? doc.id.toString() : '';

    // Return cached cover URL immediately if available
    if (docId) {
      const cached = this.audioCoverCache.get(docId);
      if (cached) return cached;
      // Only honor cached null when no local audioUrl is available for ID3 fallback
      if (cached === null && !options?.audioUrl) {
        return null;
      }
    }

    const extractFromAudioUrl = async (audioUrl: string): Promise<string | null> => {
      try {
        const res = await fetch(audioUrl);
        if (!res.ok) return null;
        const fullBlob = await res.blob();
        // ID3v2 / FLAC PICTURE blocks sit at the start of the file
        const headBlob =
          fullBlob.size > 4 * 1024 * 1024 ? fullBlob.slice(0, 4 * 1024 * 1024) : fullBlob;
        const buf = await headBlob.arrayBuffer();
        const coverBlob = extractEmbeddedAlbumCover(new Uint8Array(buf));
        if (!coverBlob) return null;
        const url = URL.createObjectURL(coverBlob);
        if (docId) {
          this.audioCoverCache.set(docId, url);
        }
        return url;
      } catch {
        return null;
      }
    };

    const extractPhotoThumbs = (targetDoc: typeof doc) => {
      const thumbs = Array.isArray(targetDoc?.thumbs) ? targetDoc.thumbs : [];
      return thumbs.filter((t) => {
        if (!t || typeof t !== 'object') return false;
        const cls = (t as {className?: string}).className;
        return (
          t instanceof Api.PhotoSize ||
          t instanceof Api.PhotoCachedSize ||
          t instanceof Api.PhotoSizeProgressive ||
          cls === 'PhotoSize' ||
          cls === 'PhotoCachedSize' ||
          cls === 'PhotoSizeProgressive'
        );
      }) as Array<
        Api.PhotoSize | Api.PhotoCachedSize | Api.PhotoSizeProgressive
      >;
    };

    const getThumbScore = (
      t: Api.PhotoSize | Api.PhotoCachedSize | Api.PhotoSizeProgressive
    ): number => {
      const rec = t as {w?: number; h?: number; size?: number; sizes?: number[]; bytes?: Uint8Array; className?: string};
      const isInlineCached =
        t instanceof Api.PhotoCachedSize || rec.className === 'PhotoCachedSize';
      // Inline PhotoCachedSize is always a tiny low-res preview (40–160px); always prefer real PhotoSize/Progressive
      const penalty = isInlineCached ? 0.01 : 1;
      const w = typeof rec.w === 'number' ? rec.w : 0;
      const h = typeof rec.h === 'number' ? rec.h : 0;
      if (w > 0 && h > 0) return w * h * penalty;
      if (Array.isArray(rec.sizes) && rec.sizes.length > 0) {
        const last = rec.sizes[rec.sizes.length - 1] ?? 0;
        if (last > 0) return (100_000 + last) * penalty;
      }
      if (typeof rec.size === 'number' && rec.size > 0) return (100_000 + rec.size) * penalty;
      if (rec.bytes?.byteLength) return rec.bytes.byteLength * penalty;
      return isInlineCached ? 0 : 1;
    };

    const getThumbByteSize = (
      t: Api.PhotoSize | Api.PhotoCachedSize | Api.PhotoSizeProgressive
    ): number => {
      const rec = t as {size?: number; sizes?: number[]};
      if (typeof rec.size === 'number' && rec.size > 0) return rec.size;
      if (Array.isArray(rec.sizes) && rec.sizes.length > 0) {
        const last = rec.sizes[rec.sizes.length - 1];
        if (typeof last === 'number' && last > 0) return last;
      }
      return 0;
    };

    const isFileRefError = (err: unknown): boolean => {
      const msg = extractErrorMessage(err);
      return /FILE_REFERENCE_(EXPIRED|INVALID|EMPTY)/i.test(msg);
    };

    const probeEmbeddedHeader = async (
      client: TelegramClient,
      targetDoc: Api.Document & {dcId?: number}
    ): Promise<{url: string | null; definiteMiss: boolean}> => {
      const CHUNK_SIZE = 64 * 1024;
      const MAX_ID3_READ = 3584 * 1024;
      const MAX_FLAC_READ = 1536 * 1024;
      try {
        if (!client.connected) {
          await this.ensureConnected().catch(() => {});
          if (!client.connected) return {url: null, definiteMiss: false};
        }
        const location = new Api.InputDocumentFileLocation({
          id: targetDoc.id,
          accessHash: targetDoc.accessHash,
          fileReference: targetDoc.fileReference,
          thumbSize: '',
        });
        const chunks: Uint8Array[] = [];
        let totalRead = 0;
        let maxNeeded = CHUNK_SIZE;
        let decided = false;

        for await (const rawChunk of client.iterDownload(location, {
          requestSize: CHUNK_SIZE,
          dcId: targetDoc.dcId,
        })) {
          const chunk =
            rawChunk instanceof Uint8Array
              ? rawChunk
              : new Uint8Array(rawChunk as ArrayBufferLike);
          if (chunk.byteLength === 0) break;
          chunks.push(chunk);
          totalRead += chunk.byteLength;

          if (!decided && totalRead >= 10) {
            const head = chunks[0];
            const isId3 = head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33;
            const isFlac =
              head[0] === 0x66 && head[1] === 0x4c && head[2] === 0x61 && head[3] === 0x43;
            if (isId3) {
              const tagSize =
                ((head[6] & 0x7f) << 21) |
                ((head[7] & 0x7f) << 14) |
                ((head[8] & 0x7f) << 7) |
                (head[9] & 0x7f);
              maxNeeded = Math.min(Math.max(10 + tagSize, CHUNK_SIZE), MAX_ID3_READ);
              decided = true;
            } else if (isFlac) {
              maxNeeded = MAX_FLAC_READ;
              decided = true;
            } else {
              return {url: null, definiteMiss: true};
            }
          }

          if (totalRead >= maxNeeded) break;
        }

        if (totalRead < 16) return {url: null, definiteMiss: true};
        const merged = new Uint8Array(totalRead);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.byteLength;
        }
        const coverBlob = extractEmbeddedAlbumCover(merged);
        if (!coverBlob) return {url: null, definiteMiss: true};
        const url = URL.createObjectURL(coverBlob);
        if (docId) {
          this.audioCoverCache.set(docId, url);
        }
        return {url, definiteMiss: false};
      } catch (err) {
        if (isFileRefError(err)) {
          throw err;
        }
        return {url: null, definiteMiss: false};
      }
    };

    const photoThumbs = extractPhotoThumbs(doc);

    if (!doc || !docId || !this.client) {
      if (options?.audioUrl) {
        const embedded = await extractFromAudioUrl(options.audioUrl);
        if (embedded) return embedded;
        if (docId) this.audioCoverCache.set(docId, null);
      }
      return null;
    }

    if (photoThumbs.length === 0 && !options?.probeEmbedded) {
      if (options?.audioUrl) {
        const embedded = await extractFromAudioUrl(options.audioUrl);
        if (embedded) return embedded;
        this.audioCoverCache.set(docId, null);
      }
      return null;
    }

    const existingFlight = this.inFlightAudioCovers.get(docId);
    if (existingFlight) {
      const res = await existingFlight;
      if (res) return res;
      if (options?.audioUrl) {
        const embedded = await extractFromAudioUrl(options.audioUrl);
        if (embedded) return embedded;
        this.audioCoverCache.set(docId, null);
      }
      return null;
    }

    const client = this.client;
    const priority = options?.priority ?? 'normal';

    const downloadThumbForDoc = async (
      targetDoc: Api.Document & {dcId?: number}
    ): Promise<{url: string | null; sawFileRefError: boolean; hasThumbs: boolean}> => {
      const thumbs = extractPhotoThumbs(targetDoc);
      if (thumbs.length === 0) {
        return {url: null, sawFileRefError: false, hasThumbs: false};
      }
      const sorted = [...thumbs].sort((a, b) => getThumbScore(b) - getThumbScore(a));
      let sawFileRefError = false;

      for (const candidate of sorted) {
        // Fast path: inline PhotoCachedSize bytes require zero network calls
        const rec = candidate as {type?: string; bytes?: Uint8Array};
        if (
          (candidate instanceof Api.PhotoCachedSize ||
            (candidate as {className?: string}).className === 'PhotoCachedSize') &&
          rec.bytes &&
          rec.bytes.byteLength > 16
        ) {
          const copy = new Uint8Array(rec.bytes.byteLength);
          copy.set(rec.bytes);
          const blob = new Blob([copy], {type: detectCoverMime(copy)});
          const url = URL.createObjectURL(blob);
          this.audioCoverCache.set(docId, url);
          return {url, sawFileRefError: false, hasThumbs: true};
        }

        const thumbType = typeof rec.type === 'string' ? rec.type : '';
        if (!thumbType) continue;

        try {
          if (!client.connected) {
            await this.ensureConnected().catch(() => {});
            if (!client.connected) {
              return {url: null, sawFileRefError: false, hasThumbs: true};
            }
          }
          // Download directly via InputDocumentFileLocation so PhotoSizeProgressive works reliably
          // (GramJS downloadMedia's getThumb() omits PhotoSizeProgressive and downloads the whole MP3!)
          const declaredSize = getThumbByteSize(candidate);
          const location = new Api.InputDocumentFileLocation({
            id: targetDoc.id,
            accessHash: targetDoc.accessHash,
            fileReference: targetDoc.fileReference,
            thumbSize: thumbType,
          });
          const raw = await client.downloadFile(location, {
            dcId: targetDoc.dcId,
            ...(declaredSize > 0 ? {fileSize: bigInt(declaredSize)} : {}),
          });
          if (!raw) continue;
          const bytes =
            raw instanceof Uint8Array
              ? raw
              : typeof raw === 'string'
                ? null
                : new Uint8Array(raw as ArrayBufferLike);
          if (!bytes || bytes.byteLength < 16) continue;
          const copy = new Uint8Array(bytes.byteLength);
          copy.set(bytes);
          const blob = new Blob([copy], {type: detectCoverMime(copy)});
          const url = URL.createObjectURL(blob);
          this.audioCoverCache.set(docId, url);
          return {url, sawFileRefError: false, hasThumbs: true};
        } catch (err) {
          if (isFileRefError(err)) {
            sawFileRefError = true;
            break;
          }
          // Try next thumbnail size
        }
      }

      return {url: null, sawFileRefError, hasThumbs: true};
    };

    const task = enqueueWsDownload(async (): Promise<string | null> => {
      try {
        let activeDoc = doc!;
        let attempt = await downloadThumbForDoc(activeDoc);
        if (attempt.url) return attempt.url;

        if (attempt.sawFileRefError && options?.onRefreshDocument) {
          const refreshed = await options.onRefreshDocument().catch(() => null);
          if (refreshed) {
            activeDoc = refreshed as Api.Document & {dcId?: number};
            attempt = await downloadThumbForDoc(activeDoc);
            if (attempt.url) return attempt.url;
          }
        }

        if (!attempt.hasThumbs && options?.probeEmbedded) {
          try {
            const probed = await probeEmbeddedHeader(client, activeDoc);
            if (probed.url) return probed.url;
            if (probed.definiteMiss) {
              this.audioCoverCache.set(docId, null);
            }
          } catch (err) {
            if (isFileRefError(err) && options?.onRefreshDocument) {
              const refreshed = await options.onRefreshDocument().catch(() => null);
              if (refreshed) {
                activeDoc = refreshed as Api.Document & {dcId?: number};
                try {
                  const probed = await probeEmbeddedHeader(client, activeDoc);
                  if (probed.url) return probed.url;
                  if (probed.definiteMiss) {
                    this.audioCoverCache.set(docId, null);
                  }
                } catch {
                  // transient error: don't cache null
                }
              }
            }
          }
        }
        return null;
      } catch {
        return null;
      }
    }, priority, 15_000)
      .catch(() => null)
      .finally(() => {
        if (this.inFlightAudioCovers.get(docId) === task) {
          this.inFlightAudioCovers.delete(docId);
        }
      });

    this.inFlightAudioCovers.set(docId, task);
    const thumbUrl = await task;
    if (thumbUrl) return thumbUrl;

    if (options?.audioUrl) {
      const embedded = await extractFromAudioUrl(options.audioUrl);
      if (embedded) return embedded;
      this.audioCoverCache.set(docId, null);
    }
    return null;
  }

  /**
   * Attempts to extract full-resolution embedded album artwork (ID3v2 APIC / FLAC PICTURE)
   * when the displayed Telegram thumbnail is small (< 500px). Returns a new object URL only
   * if the embedded image has strictly higher resolution than minCurrentArea.
   */
  public async upgradeAudioCoverFromEmbedded(
    docOrMsg: Api.Document | ChatMessage | undefined | null,
    options?: {
      audioUrl?: string | null;
      docId?: string;
      chatId?: string;
      msgId?: number;
      minCurrentArea?: number;
    }
  ): Promise<string | null> {
    const minArea = options?.minCurrentArea ?? 0;

    const measureBlobUrl = (url: string): Promise<number> =>
      new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img.naturalWidth * img.naturalHeight);
        img.onerror = () => resolve(0);
        img.src = url;
      });

    // 1. Fast path: already-downloaded audio blob (zero network traffic)
    if (options?.audioUrl) {
      try {
        const res = await fetch(options.audioUrl);
        if (res.ok) {
          const fullBlob = await res.blob();
          const headBlob =
            fullBlob.size > 4 * 1024 * 1024 ? fullBlob.slice(0, 4 * 1024 * 1024) : fullBlob;
          const buf = await headBlob.arrayBuffer();
          const coverBlob = extractEmbeddedAlbumCover(new Uint8Array(buf));
          if (coverBlob) {
            const url = URL.createObjectURL(coverBlob);
            const area = await measureBlobUrl(url);
            if (area > minArea && area >= 100 * 100) {
              if (options.docId) this.audioCoverCache.set(options.docId, url);
              return url;
            }
            URL.revokeObjectURL(url);
          }
        }
      } catch {
        // fall through to MTProto header probe
      }
    }

    // 2. MTProto header probe for ID3v2 / FLAC PICTURE blocks (up to 3.5MB)
    const client = this.client;
    if (!client) return null;

    let targetDoc: (Api.Document & {dcId?: number}) | null = null;
    const rawFromArg = docOrMsg
      ? 'rawMessage' in docOrMsg
        ? (docOrMsg.rawMessage as {media?: {document?: Api.Document}} | undefined)?.media?.document
        : docOrMsg
      : null;
    if (rawFromArg instanceof Api.Document) {
      targetDoc = rawFromArg as Api.Document & {dcId?: number};
    } else if (options?.chatId && options?.msgId) {
      try {
        if (!client.connected) {
          await this.ensureConnected().catch(() => {});
        }
        if (client.connected) {
          const isSelf = options.chatId === 'me' || Boolean(this.me?.id && options.chatId === this.me.id);
          const peer = isSelf
            ? new Api.InputPeerSelf()
            : await client.getInputEntity(
                this.resolvePeer(options.chatId) as Parameters<TelegramClient['getInputEntity']>[0]
              );
          const msgs = await client.getMessages(peer, {ids: [options.msgId]});
          const mediaDoc = (msgs?.[0] as {media?: {document?: Api.Document}} | undefined)?.media?.document;
          if (mediaDoc instanceof Api.Document) {
            targetDoc = mediaDoc as Api.Document & {dcId?: number};
          }
        }
      } catch {
        return null;
      }
    }

    if (!targetDoc) return null;
    const docId = options?.docId || (targetDoc.id ? targetDoc.id.toString() : '');

    try {
      if (!client.connected) {
        await this.ensureConnected().catch(() => {});
        if (!client.connected) return null;
      }
      const location = new Api.InputDocumentFileLocation({
        id: targetDoc.id,
        accessHash: targetDoc.accessHash,
        fileReference: targetDoc.fileReference,
        thumbSize: '',
      });
      const CHUNK_SIZE = 64 * 1024;
      const MAX_READ = 3584 * 1024;
      const chunks: Uint8Array[] = [];
      let totalRead = 0;
      let maxNeeded = CHUNK_SIZE;
      let decided = false;

      for await (const rawChunk of client.iterDownload(location, {
        requestSize: CHUNK_SIZE,
        dcId: targetDoc.dcId,
      })) {
        const chunk =
          rawChunk instanceof Uint8Array
            ? rawChunk
            : new Uint8Array(rawChunk as ArrayBufferLike);
        if (chunk.byteLength === 0) break;
        chunks.push(chunk);
        totalRead += chunk.byteLength;
        if (!decided && totalRead >= 10) {
          const head = chunks[0];
          const isId3 = head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33;
          const isFlac =
            head[0] === 0x66 && head[1] === 0x4c && head[2] === 0x61 && head[3] === 0x43;
          if (isId3) {
            const tagSize =
              ((head[6] & 0x7f) << 21) |
              ((head[7] & 0x7f) << 14) |
              ((head[8] & 0x7f) << 7) |
              (head[9] & 0x7f);
            maxNeeded = Math.min(Math.max(10 + tagSize, CHUNK_SIZE), MAX_READ);
            decided = true;
          } else if (isFlac) {
            maxNeeded = 1536 * 1024;
            decided = true;
          } else {
            return null;
          }
        }
        if (totalRead >= maxNeeded) break;
      }

      if (totalRead < 16) return null;
      const merged = new Uint8Array(totalRead);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
      }
      const coverBlob = extractEmbeddedAlbumCover(merged);
      if (!coverBlob) return null;
      const url = URL.createObjectURL(coverBlob);
      const area = await measureBlobUrl(url);
      if (area > minArea && area >= 100 * 100) {
        if (docId) this.audioCoverCache.set(docId, url);
        return url;
      }
      URL.revokeObjectURL(url);
      return null;
    } catch {
      return null;
    }
  }

  public async transcribeMessageAudio(
    chatId: string,
    msgId: number
  ): Promise<{transcriptionId: string; text: string; pending: boolean}> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram.');
    }
    await this.ensureConnected();
    const isSelf = chatId === 'me' || Boolean(this.me?.id && chatId === this.me.id);
    let peer: Api.TypeInputPeer;
    if (isSelf) {
      peer = new Api.InputPeerSelf();
    } else {
      try {
        peer = await this.client.getInputEntity(
          this.resolvePeer(chatId) as Parameters<TelegramClient['getInputEntity']>[0]
        );
      } catch {
        peer = await this.client.getInputEntity(
          chatId as Parameters<TelegramClient['getInputEntity']>[0]
        );
      }
    }
    const res = await this.client.invoke(
      new Api.messages.TranscribeAudio({
        peer,
        msgId,
      })
    );
    return {
      transcriptionId: res.transcriptionId?.toString?.() ?? '',
      text: typeof res.text === 'string' ? res.text : '',
      pending: Boolean(res.pending),
    };
  }

  public async rateTranscribedAudio(
    chatId: string,
    msgId: number,
    transcriptionId: string,
    good: boolean
  ): Promise<void> {
    if (!this.client || !transcriptionId) return;
    const isSelf = chatId === 'me' || Boolean(this.me?.id && chatId === this.me.id);
    const peer: Api.TypeInputPeer = isSelf
      ? new Api.InputPeerSelf()
      : await this.client.getInputEntity(
          this.resolvePeer(chatId) as Parameters<TelegramClient['getInputEntity']>[0]
        );
    await this.client.invoke(
      new Api.messages.RateTranscribedAudio({
        peer,
        msgId,
        transcriptionId: bigInt(transcriptionId),
        good,
      })
    );
  }

  public async translateMessages(
    chatId: string,
    msgIds: number[],
    toLang: string,
    fallbackTexts?: string[]
  ): Promise<string[]> {
    if (!this.client) {
      throw new Error('Нет подключения к Telegram.');
    }
    await this.ensureConnected();
    const cleanLang = (toLang || 'ru').trim().slice(0, 8);
    const isSelf = chatId === 'me' || Boolean(this.me?.id && chatId === this.me.id);
    const validIds = msgIds.filter((id) => typeof id === 'number' && id > 0);

    if (validIds.length > 0) {
      try {
        const peer: Api.TypeInputPeer = isSelf
          ? new Api.InputPeerSelf()
          : await this.client.getInputEntity(
              this.resolvePeer(chatId) as Parameters<TelegramClient['getInputEntity']>[0]
            );
        const res = await this.client.invoke(
          new Api.messages.TranslateText({
            peer,
            id: validIds,
            toLang: cleanLang,
          })
        );
        const list = Array.isArray(res.result) ? res.result : [];
        return list.map((item) => (typeof item?.text === 'string' ? item.text : ''));
      } catch (err) {
        const msg = extractErrorMessage(err);
        // If message-id form isn't supported/allowed, try plain text form only when not Premium-gated
        if (/PREMIUM_ACCOUNT_REQUIRED|FLOOD_WAIT_|TO_LANG_INVALID/i.test(msg)) {
          throw err;
        }
        if (!fallbackTexts || fallbackTexts.length === 0) {
          throw err;
        }
      }
    }

    const texts = (fallbackTexts ?? []).map((t) => new Api.TextWithEntities({text: t, entities: []}));
    if (texts.length === 0) return [];
    const res = await this.client.invoke(
      new Api.messages.TranslateText({
        text: texts,
        toLang: cleanLang,
      })
    );
    const list = Array.isArray(res.result) ? res.result : [];
    return list.map((item) => (typeof item?.text === 'string' ? item.text : ''));
  }

  public async togglePeerTranslations(chatId: string, disabled: boolean): Promise<void> {
    if (!this.client) return;
    const isSelf = chatId === 'me' || Boolean(this.me?.id && chatId === this.me.id);
    const peer: Api.TypeInputPeer = isSelf
      ? new Api.InputPeerSelf()
      : await this.client.getInputEntity(
          this.resolvePeer(chatId) as Parameters<TelegramClient['getInputEntity']>[0]
        );
    await this.client.invoke(
      new Api.messages.TogglePeerTranslations({
        peer,
        disabled,
      })
    );
  }

  public async searchChatMusicMessages(
    chatId: string,
    maxLimit = 0,
    onProgress?: (messages: ChatMessage[]) => void
  ): Promise<ChatMessage[]> {
    if (!this.client || !chatId) return [];
    const byId = new Map<number, ChatMessage>();
    const seenRawIds = new Set<number>();
    const PAGE_SIZE = 100;
    let offsetId = 0;
    let serverCount: number | null = null;
    const isSelf = chatId === 'me' || Boolean(this.me?.id && chatId === this.me.id);

    const extractFloodSeconds = (err: unknown): number | null => {
      if (!err) return null;
      const obj = err as {seconds?: unknown; message?: unknown; errorMessage?: unknown};
      if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds) && obj.seconds > 0) {
        return obj.seconds;
      }
      const text = String(obj.errorMessage || obj.message || err);
      const match = /FLOOD_WAIT_(\d+)/i.exec(text);
      return match ? Number(match[1]) : null;
    };

    try {
      const inputPeer: Api.TypeInputPeer = isSelf
        ? new Api.InputPeerSelf()
        : await this.client.getInputEntity(
            this.resolvePeer(chatId) as Parameters<TelegramClient['getInputEntity']>[0]
          );

      // Paginate through ALL music tracks in the chat without stopping at 100
      while (true) {
        if (!this.client) break;
        const remaining = maxLimit > 0 ? maxLimit - byId.size : PAGE_SIZE;
        if (maxLimit > 0 && remaining <= 0) break;
        const pageLimit = Math.min(PAGE_SIZE, remaining);

        let res: unknown = null;
        let attempt = 0;
        while (attempt < 3) {
          try {
            res = await this.client.invoke(
              new Api.messages.Search({
                peer: inputPeer,
                q: '',
                filter: new Api.InputMessagesFilterMusic(),
                minDate: 0,
                maxDate: 0,
                offsetId,
                addOffset: 0,
                limit: pageLimit,
                maxId: 0,
                minId: 0,
                hash: bigInt.zero,
              })
            );
            break;
          } catch (err) {
            attempt += 1;
            const floodSec = extractFloodSeconds(err);
            if (floodSec !== null && attempt < 3) {
              await new Promise<void>((resolve) =>
                window.setTimeout(resolve, Math.min(floodSec + 1, 15) * 1000)
              );
              continue;
            }
            if (attempt < 2) {
              await new Promise<void>((resolve) => window.setTimeout(resolve, 400));
              continue;
            }
            throw err;
          }
        }

        if (!res) break;

        const isFullResponse = res instanceof Api.messages.Messages;
        if (
          'count' in (res as Record<string, unknown>) &&
          typeof (res as {count?: unknown}).count === 'number'
        ) {
          serverCount = (res as {count: number}).count;
        }

        const rawMessages =
          (res as {messages?: unknown[]})?.messages &&
          Array.isArray((res as {messages?: unknown[]}).messages)
            ? (res as {messages: unknown[]}).messages
            : [];

        if (rawMessages.length === 0) break;

        let batchMinId = offsetId;
        let addedAny = false;
        for (const m of rawMessages) {
          if (!m || typeof (m as {id?: unknown}).id !== 'number') continue;
          const id = (m as {id: number}).id;
          seenRawIds.add(id);
          if (batchMinId === 0 || id < batchMinId) {
            batchMinId = id;
          }
          if (!byId.has(id)) {
            const mapped = this.mapGramMessage(m as Api.Message, chatId);
            if (mapped) {
              byId.set(id, mapped);
              addedAny = true;
            }
          }
        }

        if (onProgress && addedAny) {
          const sortedSoFar = Array.from(byId.values()).sort(
            (a, b) => a.date - b.date || a.id - b.id
          );
          onProgress(sortedSoFar);
        }

        if (isFullResponse) break;
        if (batchMinId <= 0 || (offsetId !== 0 && batchMinId >= offsetId)) break;
        if (
          rawMessages.length < pageLimit &&
          serverCount !== null &&
          seenRawIds.size >= serverCount
        ) {
          break;
        }
        offsetId = batchMinId;

        // Brief yield so real-time chat events and UI stay responsive on huge music channels
        await new Promise<void>((resolve) => window.setTimeout(resolve, 40));
      }

      return Array.from(byId.values()).sort((a, b) => a.date - b.date || a.id - b.id);
    } catch {
      return Array.from(byId.values()).sort((a, b) => a.date - b.date || a.id - b.id);
    }
  }

  public async downloadDocumentBlob(
    doc: Api.Document,
    fallbackName = 'track.mp3',
    mimeType = 'audio/mpeg'
  ): Promise<{blob: Blob; fileName: string} | null> {
    if (!this.client) return null;
    try {
      const cacheKey = `audio_doc_${doc.id.toString()}`;
      const blob = await downloadAndCacheTelegramMediaBlob(
        this.client,
        new Api.MessageMediaDocument({document: doc}),
        cacheKey,
        doc.mimeType || mimeType,
        'files'
      );
      const fileNameAttr = doc.attributes.find(
        (a): a is Api.DocumentAttributeFilename => a instanceof Api.DocumentAttributeFilename
      );
      return {blob, fileName: fileNameAttr?.fileName || fallbackName};
    } catch {
      return null;
    }
  }

  public async downloadMediaBlob(
    msg: ChatMessage
  ): Promise<{blob: Blob; fileName: string} | null> {
    if (!this.client || !msg.rawMessage) return null;
    try {
      const mimeType = msg.media?.mimeType || guessMimeType(msg.media?.type);
      const category = mapMessageMediaCategory(msg.media?.type);
      const cacheKey = makeMessageMediaCacheKey(msg);
      const blob = await downloadAndCacheTelegramMediaBlob(
        this.client,
        msg.rawMessage as Api.Message,
        cacheKey,
        mimeType,
        category
      );
      const fileName = msg.media?.fileName || defaultFileName(msg);
      return {blob, fileName};
    } catch {
      return null;
    }
  }

  public async downloadOriginalPhoto(msg: ChatMessage): Promise<SaveFileResult> {
    if (!this.client || !msg.rawMessage) {
      return {ok: false, message: 'Файл недоступен'};
    }
    try {
      const mimeType = msg.media?.mimeType || 'image/jpeg';
      const cacheKey = makeMessageMediaCacheKey(msg);
      const blob = await downloadAndCacheTelegramMediaBlob(
        this.client,
        msg.rawMessage as Api.Message,
        cacheKey,
        mimeType,
        'photos'
      );
      if (!blob || blob.size === 0) return {ok: false, message: 'Пустой файл'};
      const fileName = msg.media?.fileName || `photo_${msg.id}.jpg`;
      return await saveBlobUniversal(blob, fileName);
    } catch {
      return {ok: false, message: 'Ошибка скачивания фото'};
    }
  }

  public async triggerDownload(msg: ChatMessage): Promise<SaveFileResult> {
    if (msg.media?.type === 'photo') {
      return this.downloadOriginalPhoto(msg);
    }
    const res = await this.downloadMediaBlob(msg);
    if (!res) return {ok: false, message: 'Не удалось загрузить файл'};
    return await saveBlobUniversal(res.blob, res.fileName);
  }

  public estimateRuntimeMediaCacheBytes(): Record<StorageDisplayCategory, number> {
    const out: Record<StorageDisplayCategory, number> = {
      photos: 0,
      videos: 0,
      voice: 0,
      stickers: 0,
      files: 0,
    };

    const estimateUrlBytes = (url: string | null | undefined): number => {
      if (!url || !url.startsWith('data:')) return 0;
      const commaIdx = url.indexOf(',');
      if (commaIdx === -1) return url.length;
      const meta = url.slice(0, commaIdx);
      const payload = url.slice(commaIdx + 1);
      return meta.includes(';base64')
        ? Math.floor((payload.length * 3) / 4)
        : payload.length * 2;
    };

    out.photos += estimateInMemoryMediaDataBytes();

    for (const entry of this.stickerUrlCache.values()) {
      out.stickers += estimateUrlBytes(entry.url);
    }
    for (const entry of starGiftImageCache.values()) {
      out.stickers += estimateUrlBytes(entry.url);
    }
    for (const url of this.profilePhotoCache.values()) {
      out.files += estimateUrlBytes(url);
    }
    for (const [k, entry] of this.mediaUrlCache.entries()) {
      const sz = estimateUrlBytes(entry.url);
      if (sz <= 0) continue;
      if (k.startsWith('photo_')) out.photos += sz;
      else if (k.startsWith('video_') || k.startsWith('round_')) out.videos += sz;
      else if (k.startsWith('voice_') || k.startsWith('audio_')) out.voice += sz;
      else if (k.startsWith('sticker_') || k.startsWith('gift_')) out.stickers += sz;
      else out.files += sz;
    }

    return out;
  }

  public clearRuntimeMediaCaches(
    categories?: MediaCategory[],
    options?: {allowStickerDelete?: boolean}
  ): void {
    const clearAll = !categories || categories.length === 0;
    const allowStickerDelete = Boolean(options?.allowStickerDelete);
    const clearStickers =
      allowStickerDelete &&
      (clearAll || categories.includes('stickers') || categories.includes('other'));
    const clearPhotos = clearAll || categories.includes('photos');
    const clearVideos = clearAll || categories.includes('videos');
    const clearVoice = clearAll || categories.includes('voice');
    const clearFiles = clearAll || categories.includes('files');

    if (clearStickers) {
      for (const entry of this.stickerUrlCache.values()) {
        try {
          if (entry.url.startsWith('blob:')) URL.revokeObjectURL(entry.url);
        } catch {
          // ignore
        }
      }
      this.stickerUrlCache.clear();
      for (const entry of starGiftImageCache.values()) {
        try {
          if (entry.url.startsWith('blob:')) URL.revokeObjectURL(entry.url);
        } catch {
          // ignore
        }
      }
      starGiftImageCache.clear();
      clearReactionsCache();
    }

    if (clearFiles) {
      for (const url of this.profilePhotoCache.values()) {
        try {
          if (url && url.startsWith('blob:')) URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
      this.profilePhotoCache.clear();
      this.failedPhotoRetryAt.clear();
      this.avatarsPreloadPromise = null;
    }

    for (const [k, entry] of this.mediaUrlCache.entries()) {
      const isStickerEntry =
        k.startsWith('sticker_') ||
        k.startsWith('tgs_sticker_') ||
        k.startsWith('custom_emoji_') ||
        k.startsWith('gift_') ||
        k.startsWith('other_');
      if (isStickerEntry && !allowStickerDelete) {
        continue;
      }
      const match =
        (clearAll && (!isStickerEntry || allowStickerDelete)) ||
        (clearPhotos && k.startsWith('photo_')) ||
        (clearVideos && (k.startsWith('video_') || k.startsWith('round_'))) ||
        (clearVoice && (k.startsWith('voice_') || k.startsWith('audio_'))) ||
        (clearStickers && isStickerEntry) ||
        (clearFiles && (k.startsWith('document_') || k.startsWith('file_')));
      if (match) {
        try {
          if (entry.url.startsWith('blob:')) URL.revokeObjectURL(entry.url);
        } catch {
          // ignore
        }
        this.mediaUrlCache.delete(k);
      }
    }

    if (clearPhotos) {
      clearInMemoryMediaDataCache();
    }
    if (clearVideos) {
      clearVideoMediaCache();
    }
    if (clearAll && allowStickerDelete) {
      revokeCachedBlobUrls();
    }
  }

  private detachAllEventHandlers(client: TelegramClient | null): void {
    if (!client) return;
    for (const entry of this.registeredHandlers) {
      try {
        client.removeEventHandler(
          entry.callback as Parameters<TelegramClient['removeEventHandler']>[0],
          entry.event as Parameters<TelegramClient['removeEventHandler']>[1]
        );
      } catch {
        // ignore
      }
    }
    this.registeredHandlers = [];
    try {
      const activeHandlers = client.listEventHandlers?.();
      if (Array.isArray(activeHandlers)) {
        for (const [ev, cb] of [...activeHandlers]) {
          try {
            client.removeEventHandler(cb, ev);
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // ignore
    }
    this.handlersAttached = false;
  }

  private async safelyDisconnectClient(client: TelegramClient | null): Promise<void> {
    if (!client) return;
    this.detachAllEventHandlers(client);
    try {
      (client as unknown as {_autoReconnect?: boolean})._autoReconnect = false;
    } catch {
      // ignore
    }
    const disconnectTask = (async () => {
      try {
        await client.disconnect();
      } catch {
        // ignore
      }
      try {
        const destroyFn = (client as unknown as {destroy?: () => Promise<void>}).destroy;
        if (typeof destroyFn === 'function') {
          await destroyFn.call(client);
        }
      } catch {
        // ignore
      }
    })();
    let timerId: number | null = null;
    const timeout = new Promise<void>((resolve) => {
      timerId = window.setTimeout(resolve, 3500);
    });
    await Promise.race([disconnectTask, timeout]);
    if (timerId !== null) window.clearTimeout(timerId);
  }

  private addTrackedHandler(callback: CallableFunction, event: unknown): void {
    if (!this.client) return;
    this.registeredHandlers.push({callback, event});
    this.client.addEventHandler(
      callback as Parameters<TelegramClient['addEventHandler']>[0],
      event as Parameters<TelegramClient['addEventHandler']>[1]
    );
  }

  public pinCurrentClientForCall(ownerUserId?: string | null): void {
    if (!this.client) return;
    const resolvedOwner = ownerUserId ?? this.me?.id ?? null;
    if (
      this.pinnedCallClient &&
      resolvedOwner &&
      this.pinnedCallOwnerUserId === resolvedOwner
    ) {
      return;
    }
    if (this.pinnedCallClient === this.client) {
      if (resolvedOwner) this.pinnedCallOwnerUserId = resolvedOwner;
      return;
    }
    this.releasePinnedCallClient();
    this.pinnedCallClient = this.client;
    this.pinnedCallClientKey = this.currentClientKey ?? window.__lunaClientKey ?? null;
    this.pinnedCallOwnerUserId = resolvedOwner;
  }

  public releasePinnedCallClient(): void {
    const oldPinned = this.pinnedCallClient;
    if (!oldPinned) return;
    this.detachPinnedCallHandlers();
    this.pinnedCallClient = null;
    this.pinnedCallClientKey = null;
    this.pinnedCallOwnerUserId = null;
    if (oldPinned !== this.client && oldPinned !== window.__lunaClient) {
      void this.safelyDisconnectClient(oldPinned);
    }
  }

  private resolveCallClient(ownerUserId?: string | null): TelegramClient | null {
    if (ownerUserId) {
      if (this.pinnedCallClient && this.pinnedCallOwnerUserId === ownerUserId) {
        return this.pinnedCallClient;
      }
      if (this.me?.id === ownerUserId && this.client) {
        return this.client;
      }
    }
    return this.client ?? this.pinnedCallClient;
  }

  private detachPinnedCallHandlers(): void {
    const client = this.pinnedCallClient;
    if (client) {
      for (const entry of this.pinnedCallHandlers) {
        try {
          client.removeEventHandler(
            entry.callback as Parameters<TelegramClient['removeEventHandler']>[0],
            entry.event as Parameters<TelegramClient['removeEventHandler']>[1]
          );
        } catch {
          // ignore
        }
      }
    }
    this.pinnedCallHandlers = [];
  }

  private parkPinnedCallClient(): void {
    const client = this.pinnedCallClient;
    if (!client) return;
    this.detachAllEventHandlers(client);
    this.detachPinnedCallHandlers();
    const ownerId = this.pinnedCallOwnerUserId;
    const handler = (update: unknown) => {
      try {
        if (update instanceof Api.UpdatePhoneCall) {
          this.callbacks.onPhoneCallUpdate?.(update, ownerId);
        } else if (update instanceof Api.UpdatePhoneCallSignalingData) {
          this.callbacks.onPhoneCallSignalingData?.(update, ownerId);
        } else if (update instanceof Api.UpdateGroupCall) {
          this.callbacks.onGroupCallUpdate?.(update, ownerId);
        } else if (update instanceof Api.UpdateGroupCallParticipants) {
          this.callbacks.onGroupCallParticipantsUpdate?.(update, ownerId);
        } else if (update instanceof Api.UpdateGroupCallMessage) {
          this.callbacks.onGroupCallMessageUpdate?.(update, ownerId);
        } else if (update instanceof Api.UpdateGroupCallEncryptedMessage) {
          this.callbacks.onGroupCallEncryptedMessageUpdate?.(update, ownerId);
        }
      } catch {
        // ignore malformed phone/group call update
      }
    };
    const event = new Raw({
      types: [
        Api.UpdatePhoneCall,
        Api.UpdatePhoneCallSignalingData,
        Api.UpdateGroupCall,
        Api.UpdateGroupCallParticipants,
        Api.UpdateGroupCallMessage,
        Api.UpdateGroupCallEncryptedMessage,
      ],
    });
    this.pinnedCallHandlers.push({callback: handler, event});
    client.addEventHandler(
      handler as Parameters<TelegramClient['addEventHandler']>[0],
      event as Parameters<TelegramClient['addEventHandler']>[1]
    );
  }

  public async disconnectForSwitch(opts?: {preservePinnedCall?: boolean}): Promise<void> {
    const localClient = this.client;
    const singletonClient = window.__lunaClient;
    const preserve = Boolean(opts?.preservePinnedCall && this.pinnedCallClient);
    if (localClient) {
      if (preserve && localClient === this.pinnedCallClient) {
        this.parkPinnedCallClient();
      } else {
        await this.safelyDisconnectClient(localClient);
      }
    }
    if (singletonClient && singletonClient !== localClient) {
      if (preserve && singletonClient === this.pinnedCallClient) {
        this.parkPinnedCallClient();
      } else {
        await this.safelyDisconnectClient(singletonClient);
      }
    }
    if (!preserve && this.pinnedCallClient) {
      this.releasePinnedCallClient();
    }
    this.resetMemoryState();
  }

  public async logout(): Promise<void> {
    const client = this.client;
    if (client && client === this.pinnedCallClient) {
      this.releasePinnedCallClient();
    }
    if (client) {
      this.detachAllEventHandlers(client);
      // Stop reconnection attempts before logging out ONLY this account's session
      try {
        (client as unknown as {_autoReconnect?: boolean})._autoReconnect = false;
      } catch {
        // ignore
      }
      const apiLogout = (async () => {
        try {
          // Terminates ONLY this client's current session (auth key); other devices stay active.
          await client.invoke(new Api.auth.LogOut());
        } catch (err) {
          console.warn('Ошибка завершения сессии API, очищаем локально:', err);
        }
        try {
          await client.disconnect();
        } catch {
          // ignore disconnect errors
        }
        try {
          const destroyFn = (client as unknown as {destroy?: () => Promise<void>}).destroy;
          if (typeof destroyFn === 'function') {
            await destroyFn.call(client);
          }
        } catch {
          // ignore destroy errors
        }
      })();
      let timerId: number | null = null;
      const timeout = new Promise<void>((resolve) => {
        timerId = window.setTimeout(resolve, 4000);
      });
      await Promise.race([apiLogout, timeout]);
      if (timerId !== null) window.clearTimeout(timerId);
    }
    if (window.__lunaClient === client) {
      window.__lunaClient = undefined;
      window.__lunaConnectPromise = undefined;
      window.__lunaClientKey = undefined;
      this.currentClientKey = null;
    }
    this.resetMemoryState();
  }

  /**
   * Revokes ONLY the specified saved account's session created for this client (Api.auth.LogOut).
   * Never calls ResetAuthorizations, so all other devices/sessions remain untouched.
   */
  public async terminateSavedAccountSession(
    apiId: number,
    apiHash: string,
    sessionString: string
  ): Promise<void> {
    if (!sessionString) return;
    let tempClient: TelegramClient;
    try {
      tempClient = new TelegramClient(
        new StringSession(sessionString),
        apiId,
        apiHash,
        {
          connectionRetries: 2,
          autoReconnect: false,
          deviceModel: 'Luna',
          systemVersion: 'Android',
          appVersion: '1.0.0',
          langCode: 'ru',
          systemLangCode: 'ru-RU',
        }
      );
      tempClient.setLogLevel(LogLevel.NONE);
    } catch (err) {
      console.warn('Не удалось инициализировать клиент для выхода:', err);
      return;
    }
    const task = (async () => {
      try {
        await tempClient.connect();
        await tempClient.invoke(new Api.auth.LogOut());
      } catch (err) {
        console.warn('Не удалось завершить удалённую сессию API:', err);
      } finally {
        try {
          await tempClient.disconnect();
        } catch {
          // ignore
        }
        try {
          const destroyFn = (tempClient as unknown as {destroy?: () => Promise<void>}).destroy;
          if (typeof destroyFn === 'function') {
            await destroyFn.call(tempClient);
          }
        } catch {
          // ignore
        }
      }
    })();
    let timerId: number | null = null;
    const timeout = new Promise<void>((resolve) => {
      timerId = window.setTimeout(resolve, 4500);
    });
    await Promise.race([task, timeout]);
    if (timerId !== null) window.clearTimeout(timerId);
  }

  private resetMemoryState(): void {
    window.__lunaClient = undefined;
    window.__lunaConnectPromise = undefined;
    window.__lunaClientKey = undefined;
    this.currentClientKey = null;
    this.client = null;
    this.me = null;
    this.entityMap.clear();
    this.signalInputPeerCache.clear();
    this.folderInputPeers.clear();
    this.readOutboxMaxIdByChat.clear();
    for (const timerId of this.userStatusExpiryTimers.values()) {
      window.clearTimeout(timerId);
    }
    this.userStatusExpiryTimers.clear();
    this.handlersAttached = false;
    this.connectInFlight = null;
    this.clearUpdateSyncState();
    resetWsDownloadQueue();
    this.failedPhotoRetryAt.clear();
    this.ghost = {...DEFAULT_GHOST};
    for (const entry of this.stickerUrlCache.values()) {
      try {
        URL.revokeObjectURL(entry.url);
      } catch {
        // ignore
      }
    }
    this.stickerUrlCache.clear();
    for (const entry of this.mediaUrlCache.values()) {
      try {
        if (entry.url.startsWith('blob:')) URL.revokeObjectURL(entry.url);
      } catch {
        // ignore
      }
    }
    this.mediaUrlCache.clear();
    this.inFlightMedia.clear();
    clearVideoMediaCache();
    revokeCachedBlobUrls();
    for (const url of this.profilePhotoCache.values()) {
      if (url && url.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
    }
    this.profilePhotoCache.clear();
    this.failedPhotoRetryAt.clear();
    this.avatarsPreloadPromise = null;
    this.inFlightPhotos.clear();
    for (const url of this.profilePhotoBigCache.values()) {
      if (url) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
    }
    this.profilePhotoBigCache.clear();
    this.inFlightBigPhotos.clear();
    for (const url of this.profilePhotoByIdUrlCache.values()) {
      if (url && url.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
    }
    this.profilePhotoByIdUrlCache.clear();
    this.profilePhotoByIdBlobCache.clear();
    this.profilePhotoGalleryCache.clear();
    this.inFlightPhotoById.clear();
    for (const url of this.profileVideoByIdUrlCache.values()) {
      if (url && url.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
    }
    this.profileVideoUrlCache.clear();
    this.profileVideoByIdUrlCache.clear();
    this.profileVideoByIdBlobCache.clear();
    this.inFlightProfileVideos.clear();
    this.inFlightProfilePhotos.clear();
    this.inFlightVideoById.clear();
    this.entityPrimaryPhotoIdCache.clear();
    for (const url of this.audioCoverCache.values()) {
      if (url && url.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
    }
    this.audioCoverCache.clear();
    this.inFlightAudioCovers.clear();
    clearReactionsCache();
    clearCustomEmojiCache();
    setCustomEmojiClient(null);
    this.registeredHandlers = [];
  }

  private attachEventHandlers(): void {
    if (!this.client || this.handlersAttached) return;
    this.handlersAttached = true;

    setCustomEmojiClient(this.client);
    // Загружаем официальные бесплатные анимированные реакции Telegram в фоне
    void loadAvailableReactions(this.client);

    const dispatchLunaSignal = (
      _chatId: string,
      _msgId: number,
      text: string,
      _out: boolean,
      _date: number
    ): boolean => {
      // Never show legacy call signal messages in chats and never process chat-based call signaling
      return isLunaCallSignalText(text);
    };

    const hydrateEntities = (obj: unknown) => this.hydrateAttachedEntities(obj);
    const dispatchEditedRawMessage = (rawMsg: unknown) => this.dispatchEditedMessageFromApi(rawMsg);

    // Single deduplicated Raw listener handles all new messages (incl. MessageService), edits, short updates, and live poll votes.
    this.addTrackedHandler(
      (update: unknown) => {
        try {
          hydrateEntities(update);
          if (update instanceof Api.UpdateNewMessage) {
            this.noteIncomingPts(update.pts, update.ptsCount);
            this.dispatchNewMessageFromApi(update.message);
          } else if (update instanceof Api.UpdateNewChannelMessage) {
            this.dispatchNewMessageFromApi(update.message);
          } else if (update instanceof Api.UpdateEditMessage) {
            this.noteIncomingPts(update.pts, update.ptsCount);
            dispatchEditedRawMessage(update.message);
          } else if (update instanceof Api.UpdateEditChannelMessage) {
            dispatchEditedRawMessage(update.message);
          } else if (update instanceof Api.UpdateShortMessage) {
            this.noteIncomingPts(update.pts, update.ptsCount);
            const chatId = update.userId?.toString() ?? '';
            if (!chatId || typeof update.id !== 'number') return;
            const text = typeof update.message === 'string' ? update.message : '';
            if (!text) {
              // Empty text in UpdateShortMessage (e.g. media/service or stripped update): fetch full message via GetDifference.
              this.scheduleDifferenceSync(80);
              return;
            }
            const msgDate =
              typeof update.date === 'number'
                ? update.date
                : Math.floor(Date.now() / 1000);
            if (dispatchLunaSignal(chatId, update.id, text, Boolean(update.out), msgDate)) {
              return;
            }
            const editHistory = getEditHistory(chatId, update.id, this.me?.id);
            const isSaved = chatId === 'me' || Boolean(this.me?.id && chatId === this.me.id);
            const isOut = isSaved ? true : Boolean(update.out);
            const knownMax = this.readOutboxMaxIdByChat.get(chatId) ?? 0;
            let customEmojiEntities: CustomEmojiEntityRef[] = [];
            try {
              customEmojiEntities = extractCustomEmojiEntities(update.entities);
            } catch {
              customEmojiEntities = [];
            }
            this.callbacks.onNewMessage?.({
              id: update.id,
              chatId,
              text,
              date: msgDate,
              out: isOut,
              senderId: isOut ? this.me?.id : chatId,
              isRead: isOut ? isSaved || (knownMax > 0 && update.id <= knownMax) : true,
              editHistory: editHistory.length > 0 ? editHistory : undefined,
              customEmojiEntities:
                customEmojiEntities.length > 0 ? customEmojiEntities : undefined,
            });
          } else if (update instanceof Api.UpdateShortChatMessage) {
            this.noteIncomingPts(update.pts, update.ptsCount);
            const chatId = update.chatId ? `-${update.chatId.toString().replace(/^-/, '')}` : '';
            if (!chatId || typeof update.id !== 'number') return;
            const text = typeof update.message === 'string' ? update.message : '';
            if (!text) {
              this.scheduleDifferenceSync(80);
              return;
            }
            const editHistory = getEditHistory(chatId, update.id, this.me?.id);
            const isOut = Boolean(update.out);
            const knownMax = this.readOutboxMaxIdByChat.get(chatId) ?? 0;
            let customEmojiEntities: CustomEmojiEntityRef[] = [];
            try {
              customEmojiEntities = extractCustomEmojiEntities(update.entities);
            } catch {
              customEmojiEntities = [];
            }
            this.callbacks.onNewMessage?.({
              id: update.id,
              chatId,
              text,
              date:
                typeof update.date === 'number'
                  ? update.date
                  : Math.floor(Date.now() / 1000),
              out: isOut,
              senderId: update.fromId?.toString?.() ?? (isOut ? this.me?.id : undefined),
              isRead: isOut ? knownMax > 0 && update.id <= knownMax : true,
              editHistory: editHistory.length > 0 ? editHistory : undefined,
              customEmojiEntities:
                customEmojiEntities.length > 0 ? customEmojiEntities : undefined,
            });
          } else if (update instanceof Api.UpdateShortSentMessage) {
            this.noteIncomingPts(update.pts, update.ptsCount);
            this.scheduleDifferenceSync(120);
          } else if (update instanceof Api.UpdateMessagePoll) {
            if (update.pollId && update.results) {
              const parsed = parsePollResultsUpdate(update.results);
              if (parsed) {
                this.callbacks.onPollUpdated?.(update.pollId.toString(), parsed);
              }
            }
          } else if (update instanceof Api.UpdateTranscribedAudio) {
            const p = update.peer;
            const peerChatId =
              p instanceof Api.PeerUser
                ? p.userId.toString()
                : p instanceof Api.PeerChat
                  ? `-${p.chatId.toString()}`
                  : p instanceof Api.PeerChannel
                    ? `-100${p.channelId.toString()}`
                    : '';
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('luna-transcribed-audio', {
                  detail: {
                    chatId: peerChatId || undefined,
                    msgId: typeof update.msgId === 'number' ? update.msgId : undefined,
                    transcriptionId: update.transcriptionId?.toString?.() ?? '',
                    text: typeof update.text === 'string' ? update.text : '',
                    pending: Boolean(update.pending),
                  },
                })
              );
            }
          }
        } catch {
          // ignore malformed raw updates
        }
      },
      new Raw({
        types: [
          Api.UpdateNewMessage,
          Api.UpdateNewChannelMessage,
          Api.UpdateEditMessage,
          Api.UpdateEditChannelMessage,
          Api.UpdateShortMessage,
          Api.UpdateShortChatMessage,
          Api.UpdateShortSentMessage,
          Api.UpdateMessagePoll,
          Api.UpdateTranscribedAudio,
        ],
      })
    );

    this.addTrackedHandler(
      (update: unknown) => {
        try {
          if (!update || typeof update !== 'object') return;
          const raw = update as {
            className?: string;
            messages?: unknown;
            channelId?: {toString: () => string};
            pts?: number;
            ptsCount?: number;
          };
          const isDeleteChannel =
            update instanceof Api.UpdateDeleteChannelMessages ||
            raw.className === 'UpdateDeleteChannelMessages';
          const isDeleteMessages =
            update instanceof Api.UpdateDeleteMessages ||
            raw.className === 'UpdateDeleteMessages';

          if (!isDeleteMessages && !isDeleteChannel) return;

          if (isDeleteMessages) {
            this.noteIncomingPts(raw.pts, raw.ptsCount);
          }

          const ids = Array.isArray(raw.messages)
            ? raw.messages
                .map((id) => Number(id))
                .filter((id) => Number.isFinite(id) && id > 0)
            : [];
          if (ids.length === 0) return;

          if (isDeleteMessages) {
            // In MTProto, UpdateDeleteMessages carries NO peer/chatId; IDs are unique across DMs & basic groups.
            this.callbacks.onMessageDeleted?.(null, ids);
          } else if (isDeleteChannel && raw.channelId) {
            const cleanChannelId = raw.channelId.toString().replace(/^-/, '');
            if (cleanChannelId) {
              const chatId = `-100${cleanChannelId}`;
              this.callbacks.onMessageDeleted?.(chatId, ids);
            }
          }
        } catch {
          // ignore malformed update
        }
      },
      new Raw({types: [Api.UpdateDeleteMessages, Api.UpdateDeleteChannelMessages]})
    );

    // Sync unread counters immediately when chats are read on another Telegram client.
    this.addTrackedHandler(
      (update: unknown) => {
        try {
          if (update instanceof Api.UpdateReadHistoryInbox) {
            this.noteIncomingPts(update.pts, update.ptsCount);
            const chatId = peerIdToChatId(update.peer);
            if (!chatId || typeof update.maxId !== 'number') return;
            this.callbacks.onReadHistoryInbox?.(
              chatId,
              update.maxId,
              typeof update.stillUnreadCount === 'number' ? update.stillUnreadCount : 0
            );
          } else if (update instanceof Api.UpdateReadChannelInbox && update.channelId) {
            const cleanId = update.channelId.toString().replace(/^-/, '');
            if (!cleanId || typeof update.maxId !== 'number') return;
            this.callbacks.onReadHistoryInbox?.(
              `-100${cleanId}`,
              update.maxId,
              typeof update.stillUnreadCount === 'number' ? update.stillUnreadCount : 0
            );
          }
        } catch {
          // ignore malformed read inbox updates
        }
      },
      new Raw({types: [Api.UpdateReadHistoryInbox, Api.UpdateReadChannelInbox]})
    );

    // GramJS does not implement catchUp() / GetDifference on UpdatesTooLong or UpdatePtsChanged;
    // run GetDifference and notify the app layer so both chat list and active chat resync immediately.
    this.addTrackedHandler(
      (update: unknown) => {
        try {
          if (
            update instanceof Api.UpdatesTooLong ||
            update instanceof Api.UpdatePtsChanged
          ) {
            void this.syncUpdatesDifference();
            this.callbacks.onUpdatesGap?.(null);
          } else if (update instanceof Api.UpdateChannelTooLong && update.channelId) {
            const cleanId = update.channelId.toString().replace(/^-/, '');
            this.callbacks.onUpdatesGap?.(cleanId ? `-100${cleanId}` : null);
          }
        } catch {
          // ignore malformed gap update
        }
      },
      new Raw({
        types: [Api.UpdatesTooLong, Api.UpdatePtsChanged, Api.UpdateChannelTooLong],
      })
    );

    // Real-time draft synchronization across Telegram devices
    this.addTrackedHandler(
      (update: unknown) => {
        try {
          if (!(update instanceof Api.UpdateDraftMessage)) return;
          const chatId = peerIdToChatId(update.peer);
          if (!chatId) return;
          const parsed = this.parseDraftFromApi(chatId, update.draft);
          this.callbacks.onDraftUpdated?.(chatId, parsed);
        } catch {
          // ignore malformed draft update
        }
      },
      new Raw({types: [Api.UpdateDraftMessage]})
    );

    // Detect silent WebSocket drops/reconnects inside GramJS and catch up missed updates.
    this.addTrackedHandler(
      (update: unknown) => {
        try {
          if (!(update instanceof UpdateConnectionState)) return;
          const prev = this.lastConnectionState;
          this.lastConnectionState = update.state;
          if (
            update.state === UpdateConnectionState.connected &&
            prev !== UpdateConnectionState.connected
          ) {
            if (this.isGhostOnlineHidden()) {
              this.scheduleForceOffline(200);
            }
            void this.syncUpdatesDifference().finally(() => {
              this.callbacks.onConnectionRestored?.();
            });
          }
        } catch {
          // ignore malformed connection state update
        }
      },
      new Raw({types: [UpdateConnectionState]})
    );

    // Native MTProto VoIP signaling channel (zero messages in DM chats!)
    const activeCallOwnerId = this.me?.id ?? null;
    this.addTrackedHandler(
      (update: unknown) => {
        try {
          const ownerId = this.me?.id ?? activeCallOwnerId;
          if (update instanceof Api.UpdatePhoneCall) {
            this.callbacks.onPhoneCallUpdate?.(update, ownerId);
          } else if (update instanceof Api.UpdatePhoneCallSignalingData) {
            this.callbacks.onPhoneCallSignalingData?.(update, ownerId);
          } else if (update instanceof Api.UpdateGroupCall) {
            this.callbacks.onGroupCallUpdate?.(update, ownerId);
          } else if (update instanceof Api.UpdateGroupCallParticipants) {
            this.callbacks.onGroupCallParticipantsUpdate?.(update, ownerId);
          } else if (update instanceof Api.UpdateGroupCallMessage) {
            this.callbacks.onGroupCallMessageUpdate?.(update, ownerId);
          } else if (update instanceof Api.UpdateGroupCallEncryptedMessage) {
            this.callbacks.onGroupCallEncryptedMessageUpdate?.(update, ownerId);
          }
        } catch {
          // ignore malformed phone/group call update
        }
      },
      new Raw({
        types: [
          Api.UpdatePhoneCall,
          Api.UpdatePhoneCallSignalingData,
          Api.UpdateGroupCall,
          Api.UpdateGroupCallParticipants,
          Api.UpdateGroupCallMessage,
          Api.UpdateGroupCallEncryptedMessage,
        ],
      })
    );

    this.addTrackedHandler(
      (update: unknown) => {
        try {
          if (update instanceof Api.UpdatePeerBlocked && update.peerId) {
            const peerId = peerIdToChatId(update.peerId);
            if (peerId) {
              this.callbacks.onPeerBlockedUpdated?.({
                peerId,
                blocked: Boolean(update.blocked),
              });
            }
          }
        } catch {
          // ignore malformed UpdatePeerBlocked
        }
      },
      new Raw({types: [Api.UpdatePeerBlocked]})
    );

    this.addTrackedHandler(
      () => {
        try {
          this.callbacks.onDialogFiltersChanged?.();
        } catch {
          // ignore dialog filters sync callback error
        }
      },
      new Raw({
        types: [
          Api.UpdateDialogFilter,
          Api.UpdateDialogFilterOrder,
          Api.UpdateDialogFilters,
        ],
      })
    );

    this.addTrackedHandler(
      (update: unknown) => {
        try {
          if (update instanceof Api.UpdateFolderPeers && Array.isArray(update.folderPeers)) {
            const changes: Array<{chatId: string; folderId: number}> = [];
            for (const fp of update.folderPeers) {
              if (!fp || !fp.peer) continue;
              const chatId = peerIdToChatId(fp.peer);
              if (!chatId) continue;
              changes.push({
                chatId,
                folderId: typeof fp.folderId === 'number' ? fp.folderId : 0,
              });
            }
            if (changes.length > 0) {
              this.callbacks.onFolderPeersUpdated?.(changes);
            }
          }
        } catch {
          // ignore malformed folder updates
        }
      },
      new Raw({types: [Api.UpdateFolderPeers]})
    );

    this.addTrackedHandler(
      (update: unknown) => {
        try {
          if (
            update instanceof Api.UpdateNotifySettings &&
            update.peer instanceof Api.NotifyPeer
          ) {
            const chatId = peerIdToChatId(update.peer.peer);
            if (!chatId) return;
            const settings = update.notifySettings;
            const nowSec = Math.floor(Date.now() / 1000);
            const rawMuteUntil =
              typeof settings?.muteUntil === 'number' ? settings.muteUntil : 0;
            const isMuted = Boolean(settings?.silent || rawMuteUntil > nowSec);
            const muteUntil = rawMuteUntil > nowSec ? rawMuteUntil : 0;
            this.callbacks.onNotifySettingsUpdated?.({chatId, isMuted, muteUntil});
          }
        } catch {
          // ignore malformed notify settings updates
        }
      },
      new Raw({types: [Api.UpdateNotifySettings]})
    );

    this.addTrackedHandler(
      (update: unknown) => {
        try {
          if (update instanceof Api.UpdateUserStatus) {
            const targetId = update.userId.toString().replace(/^-/, '');
            const prevTimer = this.userStatusExpiryTimers.get(targetId);
            if (prevTimer !== undefined) {
              window.clearTimeout(prevTimer);
              this.userStatusExpiryTimers.delete(targetId);
            }
            const cached = this.entityMap.get(targetId);
            if (cached instanceof Api.User) {
              cached.status = update.status;
            }
            const parsed = parseUserStatus(
              cached instanceof Api.User ? cached : {status: update.status}
            );
            this.callbacks.onUserStatusUpdated?.({
              userId: targetId,
              isOnline: parsed.isOnline,
              statusText: parsed.statusText,
              wasOnline: parsed.wasOnline,
            });
            if (
              update.status instanceof Api.UserStatusOnline &&
              typeof update.status.expires === 'number'
            ) {
              const expiresMs = update.status.expires * 1000;
              const remainingMs = expiresMs - Date.now();
              if (remainingMs > 0) {
                const timerId = window.setTimeout(() => {
                  this.userStatusExpiryTimers.delete(targetId);
                  this.callbacks.onUserStatusUpdated?.({
                    userId: targetId,
                    isOnline: false,
                    statusText: 'был(а) только что',
                    wasOnline: update.status instanceof Api.UserStatusOnline
                      ? Number(update.status.expires || 0)
                      : undefined,
                  });
                }, Math.min(remainingMs + 250, 2_147_483_000));
                this.userStatusExpiryTimers.set(targetId, timerId);
              }
            }
          } else if (update instanceof Api.UpdateUserTyping) {
            const targetId = update.userId.toString().replace(/^-/, '');
            const actionText = formatSendMessageAction(update.action);
            this.callbacks.onUserTyping?.({
              chatId: targetId,
              userId: targetId,
              actionText,
            });
          } else if (update instanceof Api.UpdateChatUserTyping) {
            const chatId = `-${update.chatId.toString().replace(/^-/, '')}`;
            const userId = peerIdToChatId(update.fromId) || '';
            const actionText = formatSendMessageAction(update.action);
            this.callbacks.onUserTyping?.({chatId, userId, actionText});
          } else if (update instanceof Api.UpdateChannelUserTyping) {
            const chatId = `-100${update.channelId.toString().replace(/^-/, '')}`;
            const userId = peerIdToChatId(update.fromId) || '';
            const actionText = formatSendMessageAction(update.action);
            this.callbacks.onUserTyping?.({chatId, userId, actionText});
          }
        } catch {
          // ignore malformed status/typing updates
        }
      },
      new Raw({
        types: [
          Api.UpdateUserStatus,
          Api.UpdateUserTyping,
          Api.UpdateChatUserTyping,
          Api.UpdateChannelUserTyping,
        ],
      })
    );

    this.addTrackedHandler(
      (update: unknown) => {
        try {
          const isReactionUpdate =
            update instanceof Api.UpdateMessageReactions ||
            (typeof update === 'object' &&
              update !== null &&
              (update as {className?: string}).className === 'UpdateMessageReactions');
          if (isReactionUpdate) {
            const u = update as Api.UpdateMessageReactions;
            const msgId = u.msgId;
            const chatId = peerIdToChatId(u.peer);
            if (!chatId || typeof msgId !== 'number') return;
            const freshReactions = parseMessageReactions(u.reactions, this.me?.id);
            this.callbacks.onMessageReactionsUpdated?.(chatId, msgId, freshReactions);
          }
        } catch {
          // ignore malformed reaction updates
        }
      },
      new Raw({types: [Api.UpdateMessageReactions]})
    );

    this.addTrackedHandler(
      (update: unknown) => {
        try {
          if (update instanceof Api.UpdateReadHistoryOutbox) {
            const chatId = peerIdToChatId(update.peer);
            const maxId = typeof update.maxId === 'number' ? update.maxId : 0;
            if (!chatId || maxId <= 0) return;
            const nextMax = this.setReadOutboxMaxId(chatId, maxId);
            this.callbacks.onReadHistoryOutbox?.(chatId, nextMax);
          } else if (update instanceof Api.UpdateReadChannelOutbox) {
            const rawId = update.channelId?.toString?.() ?? '';
            const chatId = rawId ? `-100${rawId.replace(/^-/, '')}` : '';
            const maxId = typeof update.maxId === 'number' ? update.maxId : 0;
            if (!chatId || maxId <= 0) return;
            const nextMax = this.setReadOutboxMaxId(chatId, maxId);
            this.callbacks.onReadHistoryOutbox?.(chatId, nextMax);
          }
        } catch {
          // ignore malformed read outbox updates
        }
      },
      new Raw({types: [Api.UpdateReadHistoryOutbox, Api.UpdateReadChannelOutbox]})
    );

    this.addTrackedHandler(
      (update: unknown) => {
        try {
          if (update instanceof Api.UpdatePinnedMessages) {
            const chatId = peerIdToChatId(update.peer);
            const ids = Array.isArray(update.messages) ? update.messages : [];
            if (!chatId) return;
            this.callbacks.onPinnedMessagesUpdated?.(
              chatId,
              ids,
              Boolean(update.pinned)
            );
          } else if (update instanceof Api.UpdatePinnedChannelMessages) {
            const rawId = update.channelId?.toString?.() ?? '';
            const chatId = rawId ? `-100${rawId.replace(/^-/, '')}` : '';
            const ids = Array.isArray(update.messages) ? update.messages : [];
            if (!chatId) return;
            this.callbacks.onPinnedMessagesUpdated?.(
              chatId,
              ids,
              Boolean(update.pinned)
            );
          }
        } catch {
          // ignore malformed pinned message updates
        }
      },
      new Raw({types: [Api.UpdatePinnedMessages, Api.UpdatePinnedChannelMessages]})
    );

    this.addTrackedHandler(
      (update: unknown) => {
        try {
          if (
            update instanceof Api.UpdateDialogPinned &&
            update.peer instanceof Api.DialogPeer
          ) {
            const chatId = peerIdToChatId(update.peer.peer);
            if (!chatId) return;
            this.callbacks.onDialogPinnedUpdated?.(chatId, Boolean(update.pinned));
          }
        } catch {
          // ignore malformed pin updates
        }
      },
      new Raw({types: [Api.UpdateDialogPinned]})
    );
  }

  private mapGramMessage(
    m: Api.Message,
    chatId: string,
    readOutboxMaxId = 0,
    options?: {forceUnread?: boolean}
  ): ChatMessage | null {
    const rawAny = m as unknown as {
      action?: {
        className?: string;
        duration?: number;
        video?: boolean;
        callId?: {toString?: () => string} | string | number;
        reason?: {className?: string};
      };
      message?: unknown;
      media?: unknown;
      date?: number;
      out?: boolean;
    };

    const action = rawAny.action;
    const isPhoneCallService =
      action instanceof Api.MessageActionPhoneCall ||
      action?.className === 'MessageActionPhoneCall';

    if (isPhoneCallService) {
      const date = typeof rawAny.date === 'number' ? rawAny.date : Math.floor(Date.now() / 1000);
      const out = Boolean(rawAny.out);
      const duration = typeof action?.duration === 'number' ? action.duration : 0;
      const reasonClassName = action?.reason?.className || '';
      const rawCallId = action?.callId;
      const callId =
        rawCallId !== undefined && rawCallId !== null
          ? typeof rawCallId === 'object'
            ? rawCallId.toString?.()
            : String(rawCallId)
          : undefined;
      const video = Boolean(action?.video);
      const isLuna = callId ? hasLunaCallId(callId, this.me?.id) : false;
      const formatted = formatPhoneCallMessage({
        date,
        out,
        action: {duration, video, reason: {className: reasonClassName}},
      });

      return {
        id: m.id,
        chatId,
        text: formatted.title,
        date,
        out,
        isRead: true,
        callAction: {
          duration,
          reasonClassName,
          callId,
          video,
          isLuna,
        },
        rawMessage: m,
      };
    }

    if (action && action.className && action.className !== 'MessageActionEmpty') {
      const date = typeof rawAny.date === 'number' ? rawAny.date : Math.floor(Date.now() / 1000);
      const out = Boolean(rawAny.out);
      const senderIdRaw =
        m.senderId?.toString?.() ??
        (m.fromId && 'userId' in m.fromId ? m.fromId.userId?.toString() : undefined);
      const lookupName = (idStr?: string): string | undefined => {
        if (!idStr) return undefined;
        const ent = this.entityMap.get(idStr) as
          | {firstName?: string; lastName?: string; title?: string; username?: string}
          | undefined;
        if (!ent) return undefined;
        return (
          ent.title ||
          [ent.firstName, ent.lastName].filter(Boolean).join(' ').trim() ||
          ent.username ||
          undefined
        );
      };
      const myDisplayName = this.me
        ? [this.me.firstName, this.me.lastName].filter(Boolean).join(' ').trim() ||
          (this.me.username ? `@${this.me.username}` : 'Вы')
        : 'Вы';
      const chatEnt = this.entityMap.get(chatId);
      const isChannelChat =
        chatEnt instanceof Api.Channel && Boolean(chatEnt.broadcast);
      const serviceAction = formatServiceAction(action, lookupName(senderIdRaw), lookupName, {
        out,
        chatId,
        chatName: lookupName(chatId),
        senderId: senderIdRaw,
        myId: this.me?.id?.toString?.(),
        myName: myDisplayName,
        isChannel: isChannelChat,
      });
      if (serviceAction) {
        return {
          id: m.id,
          chatId,
          text: serviceAction.text,
          date,
          out,
          senderId: senderIdRaw,
          isRead: true,
          serviceAction,
          rawMessage: m,
        };
      }
    }

    const msgTextData = extractRichTextAndEntities(m.message);
    let text = msgTextData.text;
    let mergedRawEntities: unknown[] = [
      ...(Array.isArray((m as unknown as {entities?: unknown}).entities)
        ? ((m as unknown as {entities: unknown[]}).entities)
        : []),
      ...msgTextData.entities,
    ];
    const rawRichMessage = (m as unknown as {richMessage?: unknown}).richMessage;
    let populatedFromRichMessage = false;
    if (!text && rawRichMessage) {
      try {
        const richExtracted = extractRichMessageContent(rawRichMessage);
        if (richExtracted.text) {
          text = richExtracted.text;
          if (richExtracted.entities.length > 0) {
            mergedRawEntities = richExtracted.entities;
          }
          populatedFromRichMessage = true;
        }
      } catch {
        // ignore richMessage extraction errors
      }
    }
    if (populatedFromRichMessage) {
      const mRec = m as unknown as {entities?: unknown[]};
      if (!Array.isArray(mRec.entities) || mRec.entities.length === 0) {
        mRec.entities = mergedRawEntities;
      }
    }
    if (isLunaCallSignalText(text)) return null;
    let media: MessageMediaInfo | undefined;
    try {
      media = parseMediaInfo(m.media);
    } catch {
      media = undefined;
    }
    let richMedia: RichMessageMedia | undefined;
    if (!media && m.media) {
      try {
        richMedia = parseRichMessageMedia(m.media);
      } catch {
        richMedia = undefined;
      }
    }
    if (!text && m.media && (!richMedia || richMedia.kind === 'newFormat')) {
      try {
        const rescued = extractFallbackContentFromUnsupportedMedia(m.media);
        if (rescued.text) {
          text = rescued.text;
          if (rescued.entities.length > 0) {
            mergedRawEntities = rescued.entities;
          }
        }
      } catch {
        // ignore fallback extraction errors
      }
    }
    const rawMarkupCheck = (m as unknown as {replyMarkup?: unknown}).replyMarkup;
    const hasReplyMarkupRows = Boolean(
      rawMarkupCheck &&
        typeof rawMarkupCheck === 'object' &&
        Array.isArray((rawMarkupCheck as {rows?: unknown[]}).rows) &&
        (rawMarkupCheck as {rows: unknown[]}).rows.length > 0
    );
    if (richMedia?.kind === 'newFormat' && (text || hasReplyMarkupRows)) {
      richMedia = undefined;
    }
    if (!text && !media && !richMedia && !hasReplyMarkupRows && m.media) {
      const mClass = (m.media as {className?: string}).className || '';
      if (mClass && mClass !== 'MessageMediaEmpty') {
        richMedia = {
          kind: 'newFormat',
          label: 'Медиа нового формата Telegram',
          detail: 'Откройте в официальном Telegram, чтобы просмотреть',
        };
      }
    }
    if (!text && !media && !richMedia && !rawMarkupCheck) return null;

    const isSavedChatEarly = chatId === 'me' || Boolean(this.me?.id && chatId === this.me.id);
    const isOut = isSavedChatEarly ? true : Boolean(m.out);
    const senderId =
      (isSavedChatEarly ? this.me?.id : undefined) ??
      m.senderId?.toString?.() ??
      (m.fromId && 'userId' in m.fromId ? m.fromId.userId?.toString() : undefined);

    const resolveEntityDisplayName = (ent: unknown): string | undefined => {
      if (!ent || typeof ent !== 'object') return undefined;
      if (ent instanceof Api.User) {
        return (
          [ent.firstName, ent.lastName].filter(Boolean).join(' ').trim() ||
          ent.username ||
          undefined
        );
      }
      if (ent instanceof Api.Channel || ent instanceof Api.Chat) {
        return ent.title || undefined;
      }
      const rec = ent as {
        firstName?: string;
        lastName?: string;
        title?: string;
        username?: string;
      };
      return (
        rec.title ||
        [rec.firstName, rec.lastName].filter(Boolean).join(' ').trim() ||
        rec.username ||
        undefined
      );
    };

    let senderName: string | undefined;
    const senderObj = (
      m as unknown as {
        sender?: {
          firstName?: string;
          lastName?: string;
          title?: string;
          username?: string;
        };
      }
    ).sender;
    if (senderId && !isOut && m.id > 0 && chatId) {
      this.senderMessageContext.set(senderId, {chatId, msgId: m.id});
    }
    if (senderObj) {
      if (senderId) {
        this.registerEntities([{id: senderId, entity: senderObj}]);
      }
      senderName = resolveEntityDisplayName(senderObj);
    }
    if (!senderName && senderId) {
      senderName = resolveEntityDisplayName(this.entityMap.get(senderId));
    }
    if (!senderName && !isOut) {
      const chatEntity = this.entityMap.get(chatId);
      if (chatEntity instanceof Api.User) {
        senderName = resolveEntityDisplayName(chatEntity);
      }
    }

    const replyToObj = m.replyTo as
      | {
          className?: string;
          replyToMsgId?: number;
          quoteText?: string;
          storyId?: number;
          peer?: {
            userId?: {toString(): string};
            channelId?: {toString(): string};
            chatId?: {toString(): string};
          };
          replyFrom?: {
            fromName?: string;
            fromId?: {
              userId?: {toString(): string};
              channelId?: {toString(): string};
              chatId?: {toString(): string};
            };
          };
        }
      | undefined;

    const replyToMsgId =
      replyToObj && 'replyToMsgId' in replyToObj
        ? replyToObj.replyToMsgId
        : undefined;
    const replyToQuoteText =
      typeof replyToObj?.quoteText === 'string' && replyToObj.quoteText.trim()
        ? replyToObj.quoteText.trim()
        : undefined;
    let replyToStory: {peerId: string; storyId: number; senderName?: string} | undefined;
    if (
      replyToObj &&
      (replyToObj instanceof Api.MessageReplyStoryHeader ||
        replyToObj.className === 'MessageReplyStoryHeader' ||
        ('storyId' in replyToObj && 'peer' in replyToObj))
    ) {
      const sp = replyToObj.peer;
      const storyPeerId = sp
        ? 'userId' in sp && sp.userId
          ? sp.userId.toString()
          : 'channelId' in sp && sp.channelId
            ? `-100${sp.channelId.toString()}`
            : 'chatId' in sp && sp.chatId
              ? `-${sp.chatId.toString()}`
              : undefined
        : undefined;
      const rawStoryId = Number(replyToObj.storyId);
      if (storyPeerId && Number.isFinite(rawStoryId) && rawStoryId > 0) {
        const storySenderEntity = this.entityMap.get(storyPeerId);
        replyToStory = {
          peerId: storyPeerId,
          storyId: rawStoryId,
          senderName: resolveEntityDisplayName(storySenderEntity) || undefined,
        };
      }
    }
    let replyToSenderName: string | undefined;
    if (replyToObj?.replyFrom) {
      if (replyToObj.replyFrom.fromName) {
        replyToSenderName = replyToObj.replyFrom.fromName;
      } else if (replyToObj.replyFrom.fromId) {
        const rf = replyToObj.replyFrom.fromId;
        const rfKey =
          'userId' in rf
            ? rf.userId?.toString()
            : 'channelId' in rf
              ? `-100${rf.channelId?.toString()}`
              : 'chatId' in rf
                ? `-${rf.chatId?.toString()}`
                : undefined;
        if (rfKey) {
          replyToSenderName = resolveEntityDisplayName(this.entityMap.get(rfKey));
        }
      }
    }

    let forwardedFrom: string | undefined;
    let forwardedFromId: string | undefined;
    let forwardedFromDate: number | undefined;
    if (m.fwdFrom) {
      if (typeof m.fwdFrom.date === 'number' && m.fwdFrom.date > 0) {
        forwardedFromDate = m.fwdFrom.date;
      }
      if (m.fwdFrom.fromName) {
        forwardedFrom = m.fwdFrom.fromName;
      } else if (m.fwdFrom.fromId) {
        const fwd = m.fwdFrom.fromId;
        const fwdKey =
          'userId' in fwd
            ? fwd.userId?.toString()
            : 'channelId' in fwd
              ? `-100${fwd.channelId?.toString()}`
              : 'chatId' in fwd
                ? `-${fwd.chatId?.toString()}`
                : undefined;
        forwardedFromId = fwdKey;
        const cachedEntity = fwdKey ? this.entityMap.get(fwdKey) : undefined;
        forwardedFrom =
          resolveEntityDisplayName(cachedEntity) || 'Пересланное сообщение';
      }
    }

    const rawSenderEntity = (senderObj ??
      (senderId ? this.entityMap.get(senderId) : undefined)) as
      | {bot?: boolean}
      | undefined;
    const rawChatEntity = this.entityMap.get(chatId) as {bot?: boolean} | undefined;
    const senderIsBot = Boolean(
      rawSenderEntity?.bot || (!isOut && rawChatEntity?.bot)
    );
    const rawEditMeta = m as unknown as {editDate?: unknown; editHide?: unknown};
    const editDate =
      !rawEditMeta.editHide &&
      typeof rawEditMeta.editDate === 'number' &&
      rawEditMeta.editDate > 0
        ? rawEditMeta.editDate
        : undefined;
    const editHistory = senderIsBot ? [] : getEditHistory(chatId, m.id, this.me?.id);
    let replyMarkup: ReplyMarkupData | undefined;
    try {
      replyMarkup = parseReplyMarkup(
        (m as unknown as {replyMarkup?: unknown}).replyMarkup
      );
    } catch {
      replyMarkup = undefined;
    }
    let parsedReactions: ReturnType<typeof parseMessageReactions> = [];
    try {
      parsedReactions = parseMessageReactions(
        (m as unknown as {reactions?: Api.TypeMessageReactions | null}).reactions,
        this.me?.id
      );
    } catch {
      parsedReactions = [];
    }
    const mentioned = Boolean((m as unknown as {mentioned?: boolean}).mentioned);
    const isSavedChat = isSavedChatEarly;
    const effectiveMaxId =
      readOutboxMaxId > 0
        ? this.setReadOutboxMaxId(chatId, readOutboxMaxId)
        : (this.readOutboxMaxIdByChat.get(chatId) ?? 0);
    const isRead = isOut
      ? !options?.forceUnread &&
        (isSavedChat || (effectiveMaxId > 0 && m.id > 0 && m.id <= effectiveMaxId))
      : true;

    let customEmojiEntities: CustomEmojiEntityRef[] = [];
    try {
      customEmojiEntities = extractCustomEmojiEntities(mergedRawEntities);
    } catch {
      customEmojiEntities = [];
    }

    const rawViews = (m as unknown as {views?: unknown}).views;
    const views =
      typeof rawViews === 'number' && Number.isFinite(rawViews) && rawViews > 0
        ? Math.floor(rawViews)
        : undefined;

    const rawReplies = (m as unknown as {
      replies?: {
        comments?: boolean;
        replies?: number;
        channelId?: {toString?: () => string} | string | number;
        recentRepliers?: unknown[];
      };
    }).replies;
    const commentsEnabled = Boolean(rawReplies?.comments);
    const repliesCount =
      typeof rawReplies?.replies === 'number' &&
      Number.isFinite(rawReplies.replies) &&
      rawReplies.replies >= 0
        ? Math.floor(rawReplies.replies)
        : undefined;
    const rawDiscId = rawReplies?.channelId?.toString?.() ?? '';
    const discussionChannelId = rawDiscId
      ? `-100${rawDiscId.replace(/^-100|^-/, '')}`
      : undefined;
    const recentReplierIds: string[] = [];
    if (Array.isArray(rawReplies?.recentRepliers)) {
      for (const peer of rawReplies.recentRepliers) {
        const pid = peerIdToChatId(peer);
        if (pid && !recentReplierIds.includes(pid)) {
          recentReplierIds.push(pid);
        }
        if (recentReplierIds.length >= 3) break;
      }
    }

    const rawViaBotId = (m as unknown as {viaBotId?: {toString?: () => string}}).viaBotId;
    const viaBotId =
      rawViaBotId && typeof rawViaBotId.toString === 'function'
        ? rawViaBotId.toString()
        : undefined;
    const viaBotEntity = viaBotId
      ? (this.entityMap.get(viaBotId) as
          | {username?: string; firstName?: string; lastName?: string}
          | undefined)
      : undefined;
    const viaBotUsername = viaBotEntity?.username || undefined;
    const viaBotName = viaBotEntity
      ? resolveEntityDisplayName(viaBotEntity) || undefined
      : undefined;

    const rawEffect = (m as unknown as {effect?: {toString?: () => string} | number | string})
      .effect;
    const effectStr =
      rawEffect !== undefined && rawEffect !== null
        ? typeof rawEffect === 'object' && typeof rawEffect.toString === 'function'
          ? rawEffect.toString()
          : String(rawEffect)
        : '';
    const effectId = effectStr && effectStr !== '0' ? effectStr : undefined;

    const mediaWithTtl = m.media as {ttlSeconds?: unknown} | undefined;
    const rawMediaTtl =
      typeof mediaWithTtl?.ttlSeconds === 'number' && mediaWithTtl.ttlSeconds > 0
        ? Math.floor(mediaWithTtl.ttlSeconds)
        : undefined;
    const rawMsgTtl = (m as unknown as {ttlPeriod?: unknown}).ttlPeriod;
    const msgTtlPeriod =
      typeof rawMsgTtl === 'number' && rawMsgTtl > 0 ? Math.floor(rawMsgTtl) : undefined;
    const ttlSeconds = rawMediaTtl ?? msgTtlPeriod;
    const isSelfDestructing = Boolean(rawMediaTtl && rawMediaTtl > 0);
    return {
      id: m.id,
      chatId,
      text,
      date: typeof m.date === 'number' ? m.date : Math.floor(Date.now() / 1000),
      out: isOut,
      senderId,
      senderName,
      replyToMsgId,
      replyToSenderName,
      replyToQuoteText,
      replyToStory,
      mentioned,
      forwardedFrom,
      forwardedFromId,
      forwardedFromDate,
      isRead,
      media,
      richMedia,
      hasDownloadableMedia: Boolean(media),
      ttlSeconds,
      isSelfDestructing: isSelfDestructing || undefined,
      editDate,
      senderIsBot: senderIsBot || undefined,
      editHistory: editHistory.length > 0 ? editHistory : undefined,
      replyMarkup,
      views,
      repliesCount,
      commentsEnabled: commentsEnabled || undefined,
      discussionChannelId,
      recentReplierIds: recentReplierIds.length > 0 ? recentReplierIds : undefined,
      parsedReactions: parsedReactions.length > 0 ? parsedReactions : undefined,
      customEmojiEntities: customEmojiEntities.length > 0 ? customEmojiEntities : undefined,
      viaBotId,
      viaBotUsername,
      viaBotName,
      effectId,
      rawMessage: m,
    };
  }
}

function extractFilterTitle(title: unknown): string {
  if (typeof title === 'string') return title.trim();
  if (title && typeof title === 'object' && 'text' in title) {
    const text = (title as {text?: unknown}).text;
    if (typeof text === 'string') return text.trim();
  }
  return '';
}

function getEntityPeerKey(entity: unknown, fallbackId: string, myId?: string): string {
  if (entity instanceof Api.User) {
    return `user:${entity.id.toString()}`;
  }
  if (entity instanceof Api.Chat) {
    return `chat:${entity.id.toString()}`;
  }
  if (entity instanceof Api.Channel) {
    return `channel:${entity.id.toString()}`;
  }
  if (fallbackId.startsWith('-100') && fallbackId.length > 4) {
    return `channel:${fallbackId.slice(4)}`;
  }
  if (fallbackId.startsWith('-')) {
    return `chat:${fallbackId.slice(1)}`;
  }
  if (fallbackId === 'me' && myId) {
    return `user:${myId}`;
  }
  return `user:${fallbackId}`;
}

function mapInputPeerToKey(p: Api.TypeInputPeer | undefined, myId?: string): string {
  if (!p) return '';
  if (p instanceof Api.InputPeerUser) {
    return `user:${p.userId.toString()}`;
  }
  if (p instanceof Api.InputPeerChat) {
    return `chat:${p.chatId.toString()}`;
  }
  if (p instanceof Api.InputPeerChannel) {
    return `channel:${p.channelId.toString()}`;
  }
  if (p instanceof Api.InputPeerSelf && myId) {
    return `user:${myId}`;
  }
  if (p instanceof Api.InputPeerUserFromMessage) {
    return `user:${p.userId.toString()}`;
  }
  if (p instanceof Api.InputPeerChannelFromMessage) {
    return `channel:${p.channelId.toString()}`;
  }
  return '';
}

function mapInputPeersToKeys(peers: Api.TypeInputPeer[] | undefined, myId?: string): string[] {
  if (!Array.isArray(peers)) return [];
  const keys: string[] = [];
  for (const p of peers) {
    const key = mapInputPeerToKey(p, myId);
    if (key) keys.push(key);
  }
  return keys;
}

function parseMediaInfo(media: unknown): MessageMediaInfo | undefined {
  if (!media || typeof media !== 'object') return undefined;
  if (media instanceof Api.MessageMediaPhoto) {
    return {type: 'photo', mimeType: 'image/jpeg', isImage: true};
  }
  if (media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document) {
    const doc = media.document;
    const mime = doc.mimeType || '';
    const attrs = doc.attributes || [];
    let fileName: string | undefined;
    let isSticker = false;
    let isVoice = false;
    let hasAudioAttr = false;
    let isRound = false;
    let hasVideoAttr = false;
    let duration: number | undefined;
    let videoWidth: number | undefined;
    let videoHeight: number | undefined;
    let waveform: number[] | undefined;
    let title: string | undefined;
    let performer: string | undefined;

    for (const a of attrs) {
      if (a instanceof Api.DocumentAttributeFilename && a.fileName) {
        fileName = a.fileName;
      }
      if (a instanceof Api.DocumentAttributeSticker) isSticker = true;
      if (
        a instanceof Api.DocumentAttributeAudio ||
        (a as {className?: string} | null)?.className === 'DocumentAttributeAudio'
      ) {
        hasAudioAttr = true;
        const audioAttr = a as Api.DocumentAttributeAudio;
        if (audioAttr.voice) isVoice = true;
        if (typeof audioAttr.duration === 'number') duration = audioAttr.duration;
        if (audioAttr.waveform) {
          const decoded = decodeWaveform(audioAttr.waveform);
          if (decoded.length > 0) waveform = decoded;
        }
        if (audioAttr.title) title = audioAttr.title;
        if (audioAttr.performer) performer = audioAttr.performer;
      }
      if (a instanceof Api.DocumentAttributeVideo) {
        hasVideoAttr = true;
        if (typeof a.duration === 'number') duration = a.duration;
        if (typeof a.w === 'number' && a.w > 0) videoWidth = a.w;
        if (typeof a.h === 'number' && a.h > 0) videoHeight = a.h;
        if (a.roundMessage) isRound = true;
      }
    }
    const size =
      typeof doc.size === 'number'
        ? doc.size
        : typeof doc.size?.toJSNumber === 'function'
          ? doc.size.toJSNumber()
          : undefined;

    if (isSticker) {
      return {
        type: 'sticker',
        docId: doc.id.toString(),
        fileName,
        mimeType: mime || 'image/webp',
        size,
        isImage: mime.startsWith('image/') || !mime,
        isVideoSticker: mime === 'video/webm',
        isAnimatedTgs: mime === 'application/x-tgsticker',
      };
    }
    if (isVoice && !isRound && !hasVideoAttr) {
      return {
        type: 'voice',
        docId: doc.id.toString(),
        fileName,
        mimeType: mime || 'audio/ogg',
        size,
        duration,
        waveform,
      };
    }
    const looksLikeAudioExt = Boolean(
      fileName && /\.(mp3|m4a|flac|wav|ogg|opus|aac|wma|alac)$/i.test(fileName)
    );
    if ((hasAudioAttr && !isVoice && !hasVideoAttr) || mime.startsWith('audio/') || (!hasVideoAttr && !mime.startsWith('video/') && looksLikeAudioExt)) {
      return {
        type: 'audio',
        docId: doc.id.toString(),
        fileName,
        mimeType: mime && mime.startsWith('audio/') ? mime : 'audio/mpeg',
        size,
        duration,
        title,
        performer,
      };
    }
    if (mime.startsWith('image/')) {
      return {type: 'photo', docId: doc.id.toString(), fileName, mimeType: mime, size, isImage: true};
    }
    if (hasVideoAttr || mime.startsWith('video/')) {
      return {
        type: 'video',
        docId: doc.id.toString(),
        fileName,
        mimeType: mime || 'video/mp4',
        size,
        width: videoWidth,
        height: videoHeight,
        duration,
        isRound: isRound || undefined,
      };
    }
    return {type: 'document', docId: doc.id.toString(), fileName, mimeType: mime, size};
  }
  return undefined;
}

function extractRichTextAndEntities(value: unknown): {
  text: string;
  entities: unknown[];
} {
  if (typeof value === 'string') return {text: value, entities: []};
  if (value && typeof value === 'object' && 'text' in value) {
    const rec = value as {text?: unknown; entities?: unknown};
    if (typeof rec.text === 'string') {
      return {
        text: rec.text,
        entities: Array.isArray(rec.entities) ? rec.entities : [],
      };
    }
  }
  return {text: '', entities: []};
}

function extractRichTextString(value: unknown): string {
  return extractRichTextAndEntities(value).text;
}

function shiftEntityOffsets(entities: unknown[], delta: number): unknown[] {
  if (!delta || entities.length === 0) return entities;
  return entities.map((ent) => {
    if (!ent || typeof ent !== 'object') return ent;
    const rec = ent as Record<string, unknown>;
    if (typeof rec.offset !== 'number') return ent;
    return {
      ...rec,
      className:
        typeof rec.className === 'string'
          ? rec.className
          : ent.constructor?.name,
      offset: rec.offset + delta,
    };
  });
}

function extractRichMessageContent(richMessage: unknown): {
  text: string;
  entities: Api.TypeMessageEntity[];
} {
  if (!richMessage || typeof richMessage !== 'object') {
    return {text: '', entities: []};
  }
  const blocks = (richMessage as {blocks?: unknown}).blocks;
  if (!Array.isArray(blocks) || blocks.length === 0) {
    return {text: '', entities: []};
  }

  let out = '';
  const entities: Api.TypeMessageEntity[] = [];

  const getCls = (obj: unknown): string => {
    if (!obj || typeof obj !== 'object') return '';
    const rec = obj as {className?: unknown; constructor?: {name?: string}};
    return typeof rec.className === 'string'
      ? rec.className
      : rec.constructor?.name || '';
  };

  const appendNewline = (count = 1) => {
    if (!out) return;
    let trailing = 0;
    for (let i = out.length - 1; i >= 0 && out[i] === '\n'; i -= 1) {
      trailing += 1;
    }
    const needed = count - trailing;
    if (needed > 0) {
      out += '\n'.repeat(needed);
    }
  };

  const appendRichText = (node: unknown) => {
    if (!node) return;
    if (typeof node === 'string') {
      out += node;
      return;
    }
    if (typeof node !== 'object') return;
    const cls = getCls(node);
    const rec = node as Record<string, unknown>;

    if (cls === 'TextEmpty') return;

    if (cls === 'TextPlain') {
      if (typeof rec.text === 'string') {
        out += rec.text;
      }
      return;
    }

    if (cls === 'TextConcat') {
      if (Array.isArray(rec.texts)) {
        for (const child of rec.texts) {
          appendRichText(child);
        }
      }
      return;
    }

    if (cls === 'TextCustomEmoji') {
      const alt = typeof rec.alt === 'string' && rec.alt ? rec.alt : '✨';
      const offset = out.length;
      out += alt;
      const docId = rec.documentId;
      if (docId !== undefined && docId !== null) {
        try {
          entities.push(
            new Api.MessageEntityCustomEmoji({
              offset,
              length: alt.length,
              documentId: docId as Api.long,
            })
          );
        } catch {
          // ignore invalid custom emoji entity
        }
      }
      return;
    }

    if (cls === 'TextImage') {
      return;
    }

    if (cls === 'TextAnchor') {
      if (rec.text) appendRichText(rec.text);
      return;
    }

    const start = out.length;
    if ('text' in rec && rec.text !== undefined) {
      appendRichText(rec.text);
    }
    const len = out.length - start;
    if (len <= 0) return;

    try {
      switch (cls) {
        case 'TextBold':
          entities.push(new Api.MessageEntityBold({offset: start, length: len}));
          break;
        case 'TextItalic':
          entities.push(new Api.MessageEntityItalic({offset: start, length: len}));
          break;
        case 'TextUnderline':
          entities.push(new Api.MessageEntityUnderline({offset: start, length: len}));
          break;
        case 'TextStrike':
          entities.push(new Api.MessageEntityStrike({offset: start, length: len}));
          break;
        case 'TextFixed':
          entities.push(new Api.MessageEntityCode({offset: start, length: len}));
          break;
        case 'TextSpoiler':
          entities.push(new Api.MessageEntitySpoiler({offset: start, length: len}));
          break;
        case 'TextUrl':
          if (typeof rec.url === 'string' && rec.url) {
            entities.push(
              new Api.MessageEntityTextUrl({
                offset: start,
                length: len,
                url: rec.url,
              })
            );
          }
          break;
        default:
          break;
      }
    } catch {
      // ignore malformed entity
    }
  };

  const hasNonEmptyRichText = (node: unknown): boolean => {
    if (!node) return false;
    if (typeof node === 'string') return node.trim().length > 0;
    if (typeof node !== 'object') return false;
    const cls = getCls(node);
    const rec = node as Record<string, unknown>;
    if (cls === 'TextEmpty' || cls === 'TextImage') return false;
    if (cls === 'TextPlain') return typeof rec.text === 'string' && rec.text.trim().length > 0;
    if (cls === 'TextCustomEmoji') return true;
    if (cls === 'TextConcat') {
      return Array.isArray(rec.texts) && rec.texts.some(hasNonEmptyRichText);
    }
    return hasNonEmptyRichText(rec.text);
  };

  const appendBlock = (block: unknown, depth: number) => {
    if (!block || typeof block !== 'object' || depth > 8) return;
    const cls = getCls(block);
    const rec = block as Record<string, unknown>;

    switch (cls) {
      case 'PageBlockUnsupported':
      case 'PageBlockAnchor':
      case 'PageBlockButtonRow':
        return;

      case 'PageBlockDivider':
        appendNewline(1);
        return;

      case 'PageBlockTitle':
      case 'PageBlockSubtitle':
      case 'PageBlockHeader':
      case 'PageBlockSubheader':
      case 'PageBlockHeading1':
      case 'PageBlockHeading2':
      case 'PageBlockHeading3':
      case 'PageBlockHeading4':
      case 'PageBlockHeading5':
      case 'PageBlockHeading6':
      case 'PageBlockKicker':
      case 'PageBlockParagraph':
      case 'PageBlockFooter': {
        if (!hasNonEmptyRichText(rec.text)) return;
        appendNewline(1);
        const start = out.length;
        appendRichText(rec.text);
        const len = out.length - start;
        if (
          len > 0 &&
          (cls === 'PageBlockTitle' ||
            cls === 'PageBlockHeader' ||
            cls.startsWith('PageBlockHeading'))
        ) {
          entities.push(new Api.MessageEntityBold({offset: start, length: len}));
        }
        return;
      }

      case 'PageBlockPreformatted': {
        if (!hasNonEmptyRichText(rec.text)) return;
        appendNewline(1);
        const start = out.length;
        appendRichText(rec.text);
        const len = out.length - start;
        if (len > 0) {
          entities.push(
            new Api.MessageEntityPre({
              offset: start,
              length: len,
              language: typeof rec.language === 'string' ? rec.language : '',
            })
          );
        }
        return;
      }

      case 'PageBlockBlockquote':
      case 'PageBlockPullquote': {
        if (!hasNonEmptyRichText(rec.text)) return;
        appendNewline(1);
        const start = out.length;
        appendRichText(rec.text);
        const len = out.length - start;
        if (len > 0) {
          entities.push(
            new Api.MessageEntityBlockquote({
              offset: start,
              length: len,
            })
          );
        }
        if (hasNonEmptyRichText(rec.caption)) {
          appendNewline(1);
          appendRichText(rec.caption);
        }
        return;
      }

      case 'PageBlockBlockquoteBlocks': {
        const inner = Array.isArray(rec.blocks) ? rec.blocks : [];
        if (inner.length === 0) return;
        appendNewline(1);
        const start = out.length;
        for (const child of inner) {
          appendBlock(child, depth + 1);
        }
        const len = out.length - start;
        if (len > 0) {
          entities.push(
            new Api.MessageEntityBlockquote({
              offset: start,
              length: len,
            })
          );
        }
        if (hasNonEmptyRichText(rec.caption)) {
          appendNewline(1);
          appendRichText(rec.caption);
        }
        return;
      }

      case 'PageBlockList': {
        const items = Array.isArray(rec.items) ? rec.items : [];
        for (const item of items) {
          if (!item || typeof item !== 'object') continue;
          const iCls = getCls(item);
          const iRec = item as Record<string, unknown>;
          const prefix = iRec.checkbox ? (iRec.checked ? '☑ ' : '☐ ') : '• ';
          if (iCls === 'PageListItemText') {
            if (!hasNonEmptyRichText(iRec.text)) continue;
            appendNewline(1);
            out += prefix;
            appendRichText(iRec.text);
          } else if (iCls === 'PageListItemBlocks' && Array.isArray(iRec.blocks)) {
            appendNewline(1);
            out += prefix;
            let first = true;
            for (const child of iRec.blocks) {
              if (first) {
                const cRec = child as Record<string, unknown>;
                if (cRec && 'text' in cRec && hasNonEmptyRichText(cRec.text)) {
                  appendRichText(cRec.text);
                } else {
                  appendBlock(child, depth + 1);
                }
                first = false;
              } else {
                appendBlock(child, depth + 1);
              }
            }
          }
        }
        return;
      }

      case 'PageBlockOrderedList': {
        const items = Array.isArray(rec.items) ? rec.items : [];
        let num = typeof rec.start === 'number' && rec.start > 0 ? rec.start : 1;
        for (const item of items) {
          if (!item || typeof item !== 'object') continue;
          const iCls = getCls(item);
          const iRec = item as Record<string, unknown>;
          const marker =
            typeof iRec.num === 'string' && iRec.num.trim()
              ? `${iRec.num.trim()}. `
              : `${num}. `;
          num += 1;
          if (iCls === 'PageListOrderedItemText') {
            if (!hasNonEmptyRichText(iRec.text)) continue;
            appendNewline(1);
            out += marker;
            appendRichText(iRec.text);
          } else if (
            iCls === 'PageListOrderedItemBlocks' &&
            Array.isArray(iRec.blocks)
          ) {
            appendNewline(1);
            out += marker;
            let first = true;
            for (const child of iRec.blocks) {
              if (first) {
                const cRec = child as Record<string, unknown>;
                if (cRec && 'text' in cRec && hasNonEmptyRichText(cRec.text)) {
                  appendRichText(cRec.text);
                } else {
                  appendBlock(child, depth + 1);
                }
                first = false;
              } else {
                appendBlock(child, depth + 1);
              }
            }
          }
        }
        return;
      }

      case 'PageBlockDetails': {
        if (hasNonEmptyRichText(rec.title)) {
          appendNewline(1);
          const start = out.length;
          appendRichText(rec.title);
          const len = out.length - start;
          if (len > 0) {
            entities.push(new Api.MessageEntityBold({offset: start, length: len}));
          }
        }
        if (Array.isArray(rec.blocks)) {
          for (const child of rec.blocks) {
            appendBlock(child, depth + 1);
          }
        }
        return;
      }

      case 'PageBlockTable': {
        if (hasNonEmptyRichText(rec.title)) {
          appendNewline(1);
          const start = out.length;
          appendRichText(rec.title);
          const len = out.length - start;
          if (len > 0) {
            entities.push(new Api.MessageEntityBold({offset: start, length: len}));
          }
        }
        const rows = Array.isArray(rec.rows) ? rec.rows : [];
        for (const row of rows) {
          const cells =
            row && typeof row === 'object' && Array.isArray((row as {cells?: unknown[]}).cells)
              ? (row as {cells: unknown[]}).cells
              : [];
          const nonEmptyCells = cells.filter(
            (c) =>
              c &&
              typeof c === 'object' &&
              hasNonEmptyRichText((c as {text?: unknown}).text)
          );
          if (nonEmptyCells.length === 0) continue;
          appendNewline(1);
          nonEmptyCells.forEach((cell, idx) => {
            if (idx > 0) out += ' | ';
            appendRichText((cell as {text?: unknown}).text);
          });
        }
        return;
      }

      case 'PageBlockAuthorDate': {
        if (hasNonEmptyRichText(rec.author)) {
          appendNewline(1);
          appendRichText(rec.author);
        }
        return;
      }

      case 'PageBlockMath': {
        if (typeof rec.expr === 'string' && rec.expr.trim()) {
          appendNewline(1);
          out += rec.expr.trim();
        }
        return;
      }

      case 'PageBlockPhoto':
      case 'PageBlockVideo':
      case 'PageBlockDocument':
      case 'PageBlockEmbed':
      case 'PageBlockEmbedPost':
      case 'PageBlockMap': {
        const cap = rec.caption as {text?: unknown; credit?: unknown} | undefined;
        if (cap && hasNonEmptyRichText(cap.text)) {
          appendNewline(1);
          appendRichText(cap.text);
        }
        if (cap && hasNonEmptyRichText(cap.credit)) {
          appendNewline(1);
          appendRichText(cap.credit);
        }
        return;
      }

      case 'PageBlockCollage':
      case 'PageBlockSlideshow': {
        if (Array.isArray(rec.items)) {
          for (const child of rec.items) {
            appendBlock(child, depth + 1);
          }
        }
        return;
      }

      case 'PageBlockRelatedArticles': {
        if (hasNonEmptyRichText(rec.title)) {
          appendNewline(1);
          appendRichText(rec.title);
        }
        const articles = Array.isArray(rec.articles) ? rec.articles : [];
        for (const art of articles) {
          if (art && typeof art === 'object') {
            const title = (art as {title?: unknown}).title;
            if (typeof title === 'string' && title.trim()) {
              appendNewline(1);
              out += `• ${title.trim()}`;
            }
          }
        }
        return;
      }

      default: {
        if ('text' in rec && hasNonEmptyRichText(rec.text)) {
          appendNewline(1);
          appendRichText(rec.text);
        }
        if (Array.isArray(rec.blocks)) {
          for (const child of rec.blocks) {
            appendBlock(child, depth + 1);
          }
        }
      }
    }
  };

  for (const block of blocks) {
    appendBlock(block, 0);
  }

  return {text: out.trim(), entities};
}

function extractFallbackContentFromUnsupportedMedia(media: unknown): {
  text: string;
  entities: unknown[];
} {
  if (!media || typeof media !== 'object') return {text: '', entities: []};
  const parts: string[] = [];
  const entities: unknown[] = [];
  const seen = new Set<string>();
  const visited = new WeakSet<object>();
  let cursor = 0;

  const pushPiece = (raw: unknown) => {
    const piece = extractRichTextAndEntities(raw);
    const trimmed = piece.text.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    const leadingTrim = piece.text.indexOf(trimmed);
    if (parts.length > 0) {
      cursor += 1; // '\n' separator
    }
    const pieceStart = parts.length > 0 ? cursor : 0;
    parts.push(trimmed);
    if (piece.entities.length > 0) {
      const adjusted = pieceStart - (leadingTrim > 0 ? leadingTrim : 0);
      entities.push(...shiftEntityOffsets(piece.entities, adjusted));
    }
    cursor = pieceStart + trimmed.length;
  };

  const pushNumber = (raw: unknown) => {
    if (typeof raw === 'number') {
      if (Number.isFinite(raw) && raw > 0) {
        pushPiece(String(raw));
      }
      return;
    }
    if (raw && typeof raw === 'object' && typeof (raw as {toString?: () => string}).toString === 'function') {
      const str = String((raw as {toString: () => string}).toString()).trim();
      if (/^\d+(\.\d+)?$/.test(str) && Number(str) > 0) {
        pushPiece(str);
      }
    }
  };

  const TEXT_KEYS = [
    'caption',
    'message',
    'text',
    'title',
    'description',
    'question',
    'prizeDescription',
    'solution',
    'emoticon',
    'address',
    'firstName',
    'lastName',
    'phoneNumber',
    'shortName',
    'siteName',
    'displayUrl',
    'url',
  ];

  const NUMBER_KEYS = [
    'value',
    'amount',
    'totalAmount',
    'starsAmount',
    'stars',
    'quantity',
    'count',
    'winnersCount',
    'months',
    'price',
  ];

  const NESTED_KEYS = [
    'webpage',
    'game',
    'gift',
    'todo',
    'poll',
    'extendedMedia',
    'list',
    'answers',
    'results',
    'media',
  ];

  const walk = (node: unknown, depth: number) => {
    if (!node || typeof node !== 'object' || depth > 3) return;
    if (node instanceof Uint8Array || ArrayBuffer.isView(node)) return;
    if (visited.has(node)) return;
    visited.add(node);

    if (Array.isArray(node)) {
      for (const item of node) {
        walk(item, depth + 1);
      }
      return;
    }

    const rec = node as Record<string, unknown>;
    for (const key of TEXT_KEYS) {
      if (key in rec) pushPiece(rec[key]);
    }
    for (const key of NUMBER_KEYS) {
      if (key in rec) pushNumber(rec[key]);
    }
    for (const key of NESTED_KEYS) {
      if (key in rec) walk(rec[key], depth + 1);
    }
  };

  walk(media, 0);

  return {text: parts.join('\n'), entities};
}

function bytesToHex(bytes: unknown): string {
  if (!bytes) return '';
  if (typeof bytes === 'string') return bytes;
  const arr =
    bytes instanceof Uint8Array
      ? bytes
      : Array.isArray(bytes)
        ? Uint8Array.from(bytes)
        : null;
  if (!arr) return '';
  let hex = '';
  for (let i = 0; i < arr.length; i += 1) {
    hex += arr[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function parsePollResultsUpdate(results: unknown): {
  options: Array<{optionHex: string; voters: number; chosen?: boolean; correct?: boolean}>;
  totalVoters: number;
  solution?: string;
  min?: boolean;
} | null {
  if (!results || typeof results !== 'object') return null;
  const r = results as {
    min?: boolean;
    results?: Array<{option?: unknown; voters?: number; chosen?: boolean; correct?: boolean}>;
    totalVoters?: number;
    solution?: unknown;
  };
  const options = Array.isArray(r.results)
    ? r.results.map((item) => ({
        optionHex: bytesToHex(item.option),
        voters: typeof item.voters === 'number' ? item.voters : 0,
        chosen: Boolean(item.chosen),
        correct: Boolean(item.correct),
      }))
    : [];
  const totalVoters = typeof r.totalVoters === 'number' ? r.totalVoters : 0;
  const solution = extractRichTextString(r.solution) || undefined;
  return {options, totalVoters, solution, min: Boolean(r.min)};
}

function parseRichMessageMedia(media: unknown): RichMessageMedia | undefined {
  if (!media || typeof media !== 'object') return undefined;
  const rec = media as Record<string, unknown>;
  const cls = typeof rec.className === 'string' ? rec.className : '';
  if (!cls || cls === 'MessageMediaEmpty' || cls === 'MessageMediaPhoto' || cls === 'MessageMediaDocument') {
    return undefined;
  }

  if (cls === 'MessageMediaPoll' || media instanceof Api.MessageMediaPoll) {
    const poll = rec.poll as {
      id?: {toString?: () => string} | string | number;
      question?: unknown;
      answers?: Array<{text?: unknown; option?: unknown}>;
      closed?: boolean;
      publicVoters?: boolean;
      multipleChoice?: boolean;
      quiz?: boolean;
      revotingDisabled?: boolean;
      creator?: boolean;
      closeDate?: number;
    } | undefined;
    if (!poll) return undefined;
    const parsedResults = parsePollResultsUpdate(rec.results);
    const resultMap = new Map(
      (parsedResults?.options ?? []).map((item) => [item.optionHex, item])
    );
    const options = Array.isArray(poll.answers)
      ? poll.answers.map((ans) => {
          const optionHex = bytesToHex(ans.option);
          const stat = resultMap.get(optionHex);
          return {
            optionHex,
            text: extractRichTextString(ans.text) || 'Вариант',
            voters: stat?.voters ?? 0,
            chosen: Boolean(stat?.chosen),
            correct: Boolean(stat?.correct),
          };
        })
      : [];
    return {
      kind: 'poll',
      pollId: poll.id?.toString?.() ?? String(poll.id ?? ''),
      question: extractRichTextString(poll.question) || 'Опрос',
      options,
      totalVoters: parsedResults?.totalVoters ?? 0,
      closed: Boolean(poll.closed),
      publicVoters: Boolean(poll.publicVoters),
      multipleChoice: Boolean(poll.multipleChoice),
      quiz: Boolean(poll.quiz),
      revotingDisabled: Boolean(poll.revotingDisabled),
      creator: Boolean(poll.creator),
      closeDate: typeof poll.closeDate === 'number' ? poll.closeDate : undefined,
      solution: parsedResults?.solution,
    };
  }

  if (cls === 'MessageMediaGeo' || cls === 'MessageMediaGeoLive') {
    const geo = rec.geo as {lat?: number; long?: number} | undefined;
    const lat = typeof geo?.lat === 'number' ? geo.lat : 0;
    const lng = typeof geo?.long === 'number' ? geo.long : 0;
    return {
      kind: 'geo',
      lat,
      lng,
      isLive: cls === 'MessageMediaGeoLive',
      period: typeof rec.period === 'number' ? rec.period : undefined,
      heading: typeof rec.heading === 'number' ? rec.heading : undefined,
    };
  }

  if (cls === 'MessageMediaVenue') {
    const geo = rec.geo as {lat?: number; long?: number} | undefined;
    return {
      kind: 'venue',
      lat: typeof geo?.lat === 'number' ? geo.lat : 0,
      lng: typeof geo?.long === 'number' ? geo.long : 0,
      title: typeof rec.title === 'string' ? rec.title : 'Место',
      address: typeof rec.address === 'string' ? rec.address : '',
      provider: typeof rec.provider === 'string' ? rec.provider : undefined,
    };
  }

  if (cls === 'MessageMediaContact') {
    return {
      kind: 'contact',
      firstName: typeof rec.firstName === 'string' ? rec.firstName : '',
      lastName: typeof rec.lastName === 'string' ? rec.lastName : '',
      phoneNumber: typeof rec.phoneNumber === 'string' ? rec.phoneNumber : '',
      userId: rec.userId?.toString?.(),
    };
  }

  if (cls === 'MessageMediaDice') {
    return {
      kind: 'dice',
      emoticon: typeof rec.emoticon === 'string' ? rec.emoticon : '🎲',
      value: typeof rec.value === 'number' ? rec.value : 0,
    };
  }

  if (cls === 'MessageMediaInvoice') {
    const rawAmount = rec.totalAmount;
    const totalAmount =
      typeof rawAmount === 'number'
        ? rawAmount
        : Number(rawAmount?.toString?.() ?? 0) || 0;
    return {
      kind: 'invoice',
      title: typeof rec.title === 'string' ? rec.title : 'Счёт',
      description: typeof rec.description === 'string' ? rec.description : '',
      currency: typeof rec.currency === 'string' ? rec.currency : 'RUB',
      totalAmount,
      isTest: Boolean(rec.test),
      receiptMsgId: typeof rec.receiptMsgId === 'number' ? rec.receiptMsgId : undefined,
    };
  }

  if (cls === 'MessageMediaWebPage') {
    const wp = rec.webpage as {
      className?: string;
      url?: string;
      displayUrl?: string;
      siteName?: string;
      title?: string;
      description?: string;
    } | undefined;
    if (!wp || wp.className === 'WebPageEmpty' || !wp.url) return undefined;
    return {
      kind: 'webpage',
      url: wp.url,
      displayUrl: typeof wp.displayUrl === 'string' ? wp.displayUrl : undefined,
      siteName: typeof wp.siteName === 'string' ? wp.siteName : undefined,
      title: typeof wp.title === 'string' ? wp.title : undefined,
      description: typeof wp.description === 'string' ? wp.description : undefined,
    };
  }

  if (cls === 'MessageMediaGame') {
    const game = rec.game as {title?: string; description?: string; shortName?: string} | undefined;
    return {
      kind: 'game',
      title: typeof game?.title === 'string' ? game.title : 'Игра',
      description: typeof game?.description === 'string' ? game.description : '',
      shortName: typeof game?.shortName === 'string' ? game.shortName : undefined,
    };
  }

  if (cls === 'MessageMediaStory') {
    return {
      kind: 'story',
      peerId: peerIdToChatId(rec.peer) ?? '',
      storyId: typeof rec.id === 'number' ? rec.id : 0,
      viaMention: Boolean(rec.viaMention),
    };
  }

  if (cls === 'MessageMediaPaidMedia') {
    const starsAmount = Number(rec.starsAmount?.toString?.() ?? 0) || 0;
    const extendedMedia = Array.isArray(rec.extendedMedia) ? rec.extendedMedia : [];
    return {
      kind: 'paidMedia',
      starsAmount,
      itemsCount: extendedMedia.length,
    };
  }

  if (cls === 'MessageMediaGiveaway' || cls === 'MessageMediaGiveawayResults') {
    const isResults = cls === 'MessageMediaGiveawayResults';
    const quantity =
      typeof rec.quantity === 'number'
        ? rec.quantity
        : typeof rec.winnersCount === 'number'
          ? rec.winnersCount
          : 0;
    const stars = rec.stars !== undefined ? Number(rec.stars?.toString?.() ?? 0) || undefined : undefined;
    return {
      kind: 'giveaway',
      quantity,
      months: typeof rec.months === 'number' ? rec.months : undefined,
      stars,
      untilDate: typeof rec.untilDate === 'number' ? rec.untilDate : undefined,
      prizeDescription: typeof rec.prizeDescription === 'string' ? rec.prizeDescription : undefined,
      winnersCount: typeof rec.winnersCount === 'number' ? rec.winnersCount : undefined,
      isResults,
      refunded: Boolean(rec.refunded),
    };
  }

  if (cls === 'MessageMediaToDo') {
    const todo = rec.todo as {title?: unknown; list?: unknown[]} | undefined;
    return {
      kind: 'todo',
      title: extractRichTextString(todo?.title) || 'Список задач',
      itemsCount: Array.isArray(todo?.list) ? todo.list.length : 0,
    };
  }

  if (cls === 'MessageMediaUnsupported') {
    return {
      kind: 'newFormat',
      label: 'Медиа нового формата Telegram',
      detail: 'Откройте в официальном Telegram, чтобы просмотреть',
    };
  }

  return {
    kind: 'newFormat',
    label: 'Вложение Telegram',
    detail: 'Новый формат контента',
  };
}

function formatServiceAction(
  action: unknown,
  actorName: string | undefined,
  lookupName: (id?: string) => string | undefined,
  ctx?: {
    out?: boolean;
    chatId?: string;
    chatName?: string;
    senderId?: string;
    myId?: string;
    myName?: string;
    isChannel?: boolean;
  }
): ServiceActionInfo | null {
  if (!action || typeof action !== 'object') return null;
  const a = action as Record<string, unknown>;
  const cls = typeof a.className === 'string' ? a.className : '';
  if (!cls || cls === 'MessageActionEmpty' || cls === 'MessageActionPhoneCall') return null;

  const actor = actorName || 'Участник';
  const validActorId =
    ctx?.senderId && !ctx.senderId.startsWith('-') ? ctx.senderId : undefined;
  const make = (
    text: string,
    icon: ServiceActionInfo['icon'],
    targetUserId?: string
  ): ServiceActionInfo => ({
    text,
    icon,
    actionClass: cls,
    actorId: validActorId,
    targetUserId:
      targetUserId && !targetUserId.startsWith('-') ? targetUserId : undefined,
  });

  switch (cls) {
    case 'MessageActionPinMessage':
      return make(`${actor} закрепил(а) сообщение`, 'pin');
    case 'MessageActionChatCreate':
      return make(`Создана группа «${String(a.title || '')}»`, 'users');
    case 'MessageActionChannelCreate':
      return make(`Создан канал «${String(a.title || '')}»`, 'users');
    case 'MessageActionChatEditTitle':
      return make(`${actor} изменил(а) название на «${String(a.title || '')}»`, 'edit');
    case 'MessageActionChatEditPhoto':
      return make(
        ctx?.isChannel
          ? actorName && validActorId
            ? `${actor} обновил(а) фото канала`
            : 'Фотография канала обновлена'
          : `${actor} обновил(а) фото группы`,
        'photo'
      );
    case 'MessageActionChatDeletePhoto':
      return make(
        ctx?.isChannel
          ? actorName && validActorId
            ? `${actor} удалил(а) фото канала`
            : 'Фотография канала удалена'
          : `${actor} удалил(а) фото группы`,
        'photo'
      );
    case 'MessageActionChatAddUser': {
      const users = Array.isArray(a.users) ? a.users : [];
      const userIds = users
        .map((u) => u?.toString?.())
        .filter((u): u is string => Boolean(u));
      const names = userIds
        .map((u) => lookupName(u))
        .filter(Boolean)
        .join(', ');
      return make(
        names ? `${actor} добавил(а) ${names}` : `${actor} добавил(а) участника`,
        'user-plus',
        userIds.length === 1 ? userIds[0] : undefined
      );
    }
    case 'MessageActionChatDeleteUser': {
      const uid = a.userId?.toString?.();
      const target = lookupName(uid);
      return make(
        target && target !== actor ? `${actor} исключил(а) ${target}` : `${actor} покинул(а) чат`,
        'user-minus',
        uid
      );
    }
    case 'MessageActionChatJoinedByLink':
      return make(`${actor} присоединился(лась) по ссылке`, 'user-plus', validActorId);
    case 'MessageActionChatJoinedByRequest':
      return make(`${actor} вступил(а) по заявке`, 'user-plus', validActorId);
    case 'MessageActionChatMigrateTo':
    case 'MessageActionChannelMigrateFrom':
      return make('Группа преобразована в супергруппу', 'users');
    case 'MessageActionHistoryClear':
      return make('История переписки очищена', 'info');
    case 'MessageActionGameScore':
      return make(`${actor} набрал(а) ${Number(a.score || 0)} очков в игре`, 'trophy');
    case 'MessageActionPaymentSent':
    case 'MessageActionPaymentSentMe': {
      const amount = Number(a.totalAmount?.toString?.() ?? 0);
      const currency = String(a.currency || '');
      const formatted =
        currency.toUpperCase() === 'XTR'
          ? `${amount} Stars`
          : `${(amount / 100).toFixed(2)} ${currency}`.trim();
      return make(`Оплачено: ${formatted}`, 'star');
    }
    case 'MessageActionPaymentRefunded':
      return make('Выполнен возврат оплаты', 'star');
    case 'MessageActionScreenshotTaken':
      return make(`${actor} сделал(а) снимок экрана`, 'photo');
    case 'MessageActionCustomAction':
      return make(String(a.message || 'Служебное сообщение'), 'info');
    case 'MessageActionBotAllowed':
      return make('Разрешён доступ для бота', 'shield');
    case 'MessageActionContactSignUp':
      return make(`${actor} присоединился(лась) к Telegram`, 'user-plus', validActorId);
    case 'MessageActionGeoProximityReached':
      return make('Достигнуто заданное расстояние', 'info');
    case 'MessageActionGroupCall': {
      const dur = typeof a.duration === 'number' ? a.duration : 0;
      return make(
        dur > 0
          ? `Групповой звонок завершён (${Math.floor(dur / 60)}:${String(dur % 60).padStart(2, '0')})`
          : 'Начат групповой звонок',
        'call'
      );
    }
    case 'MessageActionInviteToGroupCall':
      return make(`${actor} пригласил(а) в групповой звонок`, 'call');
    case 'MessageActionGroupCallScheduled':
      return make('Запланирован групповой звонок', 'call');
    case 'MessageActionSetMessagesTTL': {
      const period = Number(a.period || 0);
      return make(
        period > 0 ? 'Включено автоудаление сообщений' : 'Автоудаление сообщений отключено',
        'timer'
      );
    }
    case 'MessageActionSetChatTheme':
      return make(`${actor} изменил(а) тему чата`, 'theme');
    case 'MessageActionSetChatWallPaper': {
      const wpRaw = a.wallpaper as
        | {
            className?: string;
            id?: {toString?: () => string};
            settings?: {
              backgroundColor?: number;
              secondBackgroundColor?: number;
              thirdBackgroundColor?: number;
              fourthBackgroundColor?: number;
              rotation?: number;
            };
          }
        | undefined;
      const toHex = (n?: number): string | null =>
        typeof n === 'number' && Number.isFinite(n)
          ? `#${(n & 0xffffff).toString(16).padStart(6, '0')}`
          : null;
      const wpColors = [
        toHex(wpRaw?.settings?.backgroundColor),
        toHex(wpRaw?.settings?.secondBackgroundColor),
        toHex(wpRaw?.settings?.thirdBackgroundColor),
        toHex(wpRaw?.settings?.fourthBackgroundColor),
      ].filter((c): c is string => Boolean(c));
      const rot = wpRaw?.settings?.rotation ?? 135;
      const cssBackground =
        wpColors.length === 1
          ? wpColors[0]
          : wpColors.length >= 2
            ? `linear-gradient(${rot}deg, ${wpColors.join(', ')})`
            : undefined;
      const wallpaperId = wpRaw?.id?.toString?.();
      const text = ctx?.out
        ? 'Вы установили новые обои для этого чата'
        : `${actor} установил(а) новые обои для этого чата`;
      return {
        text,
        icon: 'theme',
        actionClass: cls,
        wallpaperInfo: {
          wallpaperId,
          cssBackground,
        },
      };
    }
    case 'MessageActionWebViewDataSent':
    case 'MessageActionWebViewDataSentMe':
      return make('Данные из мини-приложения отправлены', 'info');
    case 'MessageActionGiftPremium': {
      const months = Number(a.months || 0);
      return make(
        months > 0 ? `Подарена подписка Telegram Premium (${months} мес.)` : 'Подарена подписка Telegram Premium',
        'gift'
      );
    }
    case 'MessageActionGiftCode':
      return make('Получен подарочный код Telegram Premium', 'gift');
    case 'MessageActionGiftStars':
    case 'MessageActionPrizeStars': {
      const stars = Number(a.stars?.toString?.() ?? 0);
      return make(stars > 0 ? `Подарено ${stars} Telegram Stars` : 'Подарок Telegram Stars', 'star');
    }
    case 'MessageActionStarGift':
    case 'MessageActionStarGiftUnique': {
      const isUnique = cls === 'MessageActionStarGiftUnique';
      const rawGift = a.gift as Record<string, unknown> | undefined;
      const rawGiftId = rawGift?.id?.toString?.();
      const nameHidden = Boolean(a.nameHidden);
      const rawMessage = a.message as {text?: string} | string | undefined;
      const description =
        typeof rawMessage === 'string'
          ? rawMessage.trim()
          : typeof rawMessage?.text === 'string'
            ? rawMessage.text.trim()
            : '';

      const resolvePeerObjName = (peerObj: unknown): string | undefined => {
        if (!peerObj || typeof peerObj !== 'object') return undefined;
        const p = peerObj as {
          userId?: {toString?: () => string};
          channelId?: {toString?: () => string};
          chatId?: {toString?: () => string};
        };
        const idStr =
          p.userId?.toString?.() ?? p.channelId?.toString?.() ?? p.chatId?.toString?.();
        if (!idStr) return undefined;
        if (ctx?.myId && idStr === ctx.myId) return ctx.myName || 'Вы';
        return lookupName(idStr);
      };

      const explicitFrom = resolvePeerObjName(a.fromId);
      const isOut = Boolean(ctx?.out);
      let fromName: string | undefined;
      let toName: string | undefined;

      if (nameHidden && !isOut) {
        fromName = 'Скрытый отправитель';
        toName = ctx?.myName || 'Вы';
      } else if (isOut) {
        fromName = explicitFrom || ctx?.myName || 'Вы';
        toName = ctx?.chatName || lookupName(ctx?.chatId) || 'Получатель';
      } else {
        fromName = explicitFrom || actorName || ctx?.chatName || 'Отправитель';
        toName = ctx?.myName || 'Вы';
      }

      if (isUnique && rawGift) {
        const giftTitle = String(rawGift.title || 'Коллекционный подарок');
        const num = typeof rawGift.num === 'number' ? rawGift.num : Number(rawGift.num || 0) || undefined;
        const slug = typeof rawGift.slug === 'string' ? rawGift.slug : undefined;
        let modelName: string | undefined;
        let backdropName: string | undefined;
        let patternName: string | undefined;
        let backdropCenterColor: string | undefined;
        let backdropEdgeColor: string | undefined;
        let stickerDoc: Api.Document | undefined;

        const attrs = Array.isArray(rawGift.attributes) ? rawGift.attributes : [];
        for (const attr of attrs) {
          if (!attr || typeof attr !== 'object') continue;
          const ar = attr as Record<string, unknown>;
          const aCls = String(ar.className || '');
          if (aCls === 'StarGiftAttributeModel') {
            if (typeof ar.name === 'string') modelName = ar.name;
            if (ar.document instanceof Api.Document) stickerDoc = ar.document;
          } else if (aCls === 'StarGiftAttributeBackdrop') {
            if (typeof ar.name === 'string') backdropName = ar.name;
            if (typeof ar.centerColor === 'number') backdropCenterColor = intColorToHex(ar.centerColor);
            if (typeof ar.edgeColor === 'number') backdropEdgeColor = intColorToHex(ar.edgeColor);
          } else if (aCls === 'StarGiftAttributePattern') {
            if (typeof ar.name === 'string') patternName = ar.name;
          }
        }

        const docKey = rawGiftId ? `svc_unique_${rawGiftId}` : undefined;
        if (docKey && stickerDoc) {
          registerStarGiftStickerDoc(docKey, stickerDoc);
        }
        const starsVal =
          Number(a.upgradeStars?.toString?.() ?? rawGift.valueAmount?.toString?.() ?? 0) || 0;
        const label = num ? `${giftTitle} #${num}` : giftTitle;

        return {
          text: `Отправлен подарок ${label}`,
          icon: 'gift',
          actionClass: cls,
          giftInfo: {
            giftId: rawGiftId,
            title: giftTitle,
            emoji: extractStarGiftEmoji(stickerDoc),
            description: description || undefined,
            stars: starsVal,
            isUnique: true,
            num,
            slug,
            fromName,
            toName,
            nameHidden,
            stickerDocKey: docKey && stickerDoc ? docKey : undefined,
            isVideoSticker: stickerDoc?.mimeType === 'video/webm',
            isTgsSticker: stickerDoc?.mimeType === 'application/x-tgsticker',
            saved: Boolean(a.saved),
            upgraded: Boolean(a.upgrade),
            transferred: Boolean(a.transferred),
            modelName,
            backdropName,
            patternName,
            backdropCenterColor,
            backdropEdgeColor,
          },
        };
      }

      const stickerDoc =
        rawGift?.sticker instanceof Api.Document ? (rawGift.sticker as Api.Document) : undefined;
      const docKey = rawGiftId ? `svc_gift_${rawGiftId}` : undefined;
      if (docKey && stickerDoc) {
        registerStarGiftStickerDoc(docKey, stickerDoc);
      }
      const stars = Number(rawGift?.stars?.toString?.() ?? a.stars?.toString?.() ?? 0) || 0;
      const convertStars =
        Number(a.convertStars?.toString?.() ?? rawGift?.convertStars?.toString?.() ?? 0) || 0;
      const giftEmoji = extractStarGiftEmoji(stickerDoc);
      const giftTitle = resolveRegularStarGiftTitle(rawGift?.title, giftEmoji, {
        birthday: Boolean(rawGift?.birthday),
        limited: Boolean(rawGift?.limited),
        fallback: '',
      });
      const limited = Boolean(rawGift?.limited);
      const availabilityTotal =
        typeof rawGift?.availabilityTotal === 'number'
          ? rawGift.availabilityTotal
          : undefined;

      return {
        text: stars > 0 ? `Отправлен подарок Telegram · ${stars} ★` : 'Отправлен подарок Telegram',
        icon: 'gift',
        actionClass: cls,
        giftInfo: {
          giftId: rawGiftId,
          title: giftTitle,
          emoji: giftEmoji,
          description: description || undefined,
          stars,
          isUnique: false,
          fromName,
          toName,
          nameHidden,
          stickerDocKey: docKey && stickerDoc ? docKey : undefined,
          isVideoSticker: stickerDoc?.mimeType === 'video/webm',
          isTgsSticker: stickerDoc?.mimeType === 'application/x-tgsticker',
          limited,
          availabilityTotal,
          converted: Boolean(a.converted),
          convertStars: convertStars > 0 ? convertStars : undefined,
          saved: Boolean(a.saved),
        },
      };
    }
    case 'MessageActionTopicCreate':
      return make(`Создана тема «${String(a.title || '')}»`, 'topic');
    case 'MessageActionTopicEdit':
      return make(
        a.closed ? 'Тема закрыта' : a.title ? `Тема переименована в «${String(a.title)}»` : 'Тема обновлена',
        'topic'
      );
    case 'MessageActionSuggestProfilePhoto':
      return make(`${actor} предложил(а) фото профиля`, 'photo');
    case 'MessageActionRequestedPeer':
    case 'MessageActionRequestedPeerSentMe':
      return make('Выбран чат для бота', 'users');
    case 'MessageActionGiveawayLaunch':
      return make('Запущен розыгрыш Telegram', 'trophy');
    case 'MessageActionGiveawayResults':
      return make(`Итоги розыгрыша · победителей: ${Number(a.winnersCount || 0)}`, 'trophy');
    case 'MessageActionBoostApply':
      return make(`${actor} усилил(а) канал`, 'star');
    default:
      return make('Системное событие Telegram', 'info');
  }
}

function describeMediaShort(media: unknown): string {
  const info = parseMediaInfo(media);
  if (info) {
    switch (info.type) {
      case 'photo':
        return 'Фотография';
      case 'video':
        return info.isRound ? 'Видеосообщение' : 'Видео';
      case 'voice':
        return 'Голосовое сообщение';
      case 'audio':
        return 'Аудио';
      case 'sticker':
        return 'Стикер';
      default:
        return info.fileName || 'Файл';
    }
  }
  const rich = parseRichMessageMedia(media);
  if (rich) {
    switch (rich.kind) {
      case 'poll':
        return `Опрос: ${rich.question}`;
      case 'geo':
        return rich.isLive ? 'Трансляция геопозиции' : 'Геопозиция';
      case 'venue':
        return `Место: ${rich.title}`;
      case 'contact':
        return `Контакт: ${[rich.firstName, rich.lastName].filter(Boolean).join(' ').trim() || rich.phoneNumber}`;
      case 'dice':
        return `${rich.emoticon} ${rich.value > 0 ? rich.value : ''}`.trim();
      case 'invoice':
        return `Счёт: ${rich.title}`;
      case 'webpage':
        return rich.title || rich.siteName || 'Ссылка';
      case 'game':
        return `Игра: ${rich.title}`;
      case 'story':
        return 'История';
      case 'paidMedia':
        return 'Платный контент';
      case 'giveaway':
        return rich.isResults ? 'Итоги розыгрыша' : 'Розыгрыш';
      case 'todo':
        return `Задачи: ${rich.title}`;
      case 'newFormat':
        return rich.label;
    }
  }
  return 'Вложение';
}

function guessMimeType(type?: MessageMediaInfo['type']): string {
  switch (type) {
    case 'photo':
      return 'image/jpeg';
    case 'video':
      return 'video/mp4';
    case 'voice':
      return 'audio/ogg';
    case 'audio':
      return 'audio/mpeg';
    case 'sticker':
      return 'image/webp';
    default:
      return 'application/octet-stream';
  }
}

function defaultFileName(msg: ChatMessage): string {
  const extMap: Record<MessageMediaInfo['type'], string> = {
    photo: 'jpg',
    video: 'mp4',
    voice: 'ogg',
    audio: 'mp3',
    sticker: 'webp',
    document: 'bin',
    other: 'bin',
  };
  const ext = extMap[msg.media?.type || 'other'];
  return `telegraphff_${msg.chatId}_${msg.id}.${ext}`;
}

function extractErrorMessage(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as {errorMessage?: string; message?: string};
    return e.errorMessage || e.message || String(err);
  }
  return String(err);
}

const SESSION_REVOKED_CODES = [
  'AUTH_KEY_UNREGISTERED',
  'AUTH_KEY_INVALID',
  'SESSION_REVOKED',
  'SESSION_EXPIRED',
  'AUTH_KEY_DUPLICATED',
  'USER_DEACTIVATED',
  'USER_DEACTIVATED_BAN',
];

export function isSessionRevokedError(err: unknown): boolean {
  const msg = extractErrorMessage(err).toUpperCase();
  return SESSION_REVOKED_CODES.some((code) => msg.includes(code));
}

function humanizeTelegramError(raw: string): string {
  if (raw.includes('API_ID_INVALID')) {
    return 'Ошибка конфигурации приложения. Обратитесь к разработчику сборки.';
  }
  if (raw.includes('PHONE_NUMBER_INVALID')) {
    return 'Неверный формат номера телефона. Используйте международный формат (+7..., +380...).';
  }
  if (raw.includes('PHONE_NUMBER_BANNED')) {
    return 'Этот номер телефона заблокирован в Telegram.';
  }
  if (raw.includes('PHONE_NUMBER_FLOOD')) {
    return 'Слишком много попыток входа с этим номером. Попробуйте позже.';
  }
  if (raw.includes('PHONE_NUMBER_UNOCCUPIED')) {
    return 'На этот номер не зарегистрирован аккаунт Telegram.';
  }
  if (raw.includes('SEND_CODE_UNAVAILABLE')) {
    return 'Telegram временно не может отправить код этим способом. Попробуйте позже или запросите повторную отправку.';
  }
  if (raw.includes('SMS_CODE_CREATE_FAILED')) {
    return 'Не удалось отправить SMS. Попробуйте запросить код повторно или проверьте чат «Telegram» на другом устройстве.';
  }
  if (raw.includes('AUTH_RESTART')) {
    return 'Не удалось завершить запрос кода. Попробуйте нажать «Получить код» ещё раз.';
  }
  if (raw.includes('RECAPTCHA_CHECK_')) {
    return 'Telegram запросил дополнительную проверку (reCAPTCHA). Войдите сначала в официальном приложении.';
  }
  if (raw.includes('PHONE_CODE_EMPTY')) return 'Введите код подтверждения.';
  if (raw.includes('PHONE_CODE_HASH_EMPTY')) {
    return 'Сессия запроса кода сброшена. Запросите код заново.';
  }
  if (raw.includes('PHONE_CODE_INVALID')) return 'Неверный код подтверждения.';
  if (raw.includes('PHONE_CODE_EXPIRED')) return 'Срок действия кода истёк. Запросите код заново.';
  if (raw.includes('PASSWORD_HASH_INVALID')) return 'Неверный облачный пароль (2FA).';
  if (raw.includes('MESSAGE_EDIT_TIME_EXPIRED')) {
    return 'Время для редактирования этого сообщения истекло.';
  }
  if (raw.includes('MESSAGE_NOT_MODIFIED')) {
    return 'Текст сообщения не изменился.';
  }
  if (raw.includes('MESSAGE_AUTHOR_REQUIRED')) {
    return 'Можно редактировать только свои сообщения.';
  }
  if (raw.includes('MESSAGE_DELETE_FORBIDDEN') || raw.includes('CHAT_ADMIN_REQUIRED')) {
    return 'Недостаточно прав для этого действия.';
  }
  if (raw.includes('CHANNEL_PRIVATE')) {
    return 'Канал или группа приватные — доступ запрещён.';
  }
  if (raw.includes('CHAT_WRITE_FORBIDDEN')) {
    return 'В этом чате запрещено отправлять сообщения.';
  }
  if (raw.includes('USERNAME_OCCUPIED')) {
    return 'Это имя пользователя уже занято.';
  }
  if (raw.includes('USERNAME_INVALID')) {
    return 'Недопустимое имя пользователя. Используйте 5–32 символа (латиница, цифры, «_»).';
  }
  if (raw.includes('USERNAME_PURCHASE_AVAILABLE')) {
    return 'Это имя пользователя доступно только для покупки на Fragment.';
  }
  if (raw.includes('USERNAMES_TOO_MUCH')) {
    return 'Достигнут лимит имён пользователя для этого аккаунта.';
  }
  if (raw.includes('USERNAME_NOT_MODIFIED')) {
    return 'Имя пользователя не изменилось.';
  }
  if (raw.includes('FLOOD_WAIT')) {
    const sec = raw.match(/\d+/)?.[0] || 'несколько';
    return `Слишком много попыток. Подождите ${sec} сек.`;
  }
  if (raw.includes('FRESH_RESET_AUTHORISATION_FORBIDDEN')) {
    return 'Нельзя завершать другие сеансы в течение 24 часов после входа с этого устройства.';
  }
  if (raw.includes('HASH_INVALID')) {
    return 'Сеанс уже завершён или недействителен.';
  }
  if (raw.includes('SESSION_EXPIRED')) return 'Сессия истекла. Войдите снова.';
  if (raw.includes('BROADCAST_PUBLIC_VOTERS_FORBIDDEN')) {
    return 'В каналах доступны только анонимные опросы.';
  }
  if (raw.includes('POLL_OPTION_DUPLICATE')) {
    return 'Варианты ответа не должны повторяться.';
  }
  if (raw.includes('POLL_OPTION_INVALID')) {
    return 'Один из вариантов ответа слишком длинный или пустой.';
  }
  if (raw.includes('POLL_ANSWERS_INVALID')) {
    return 'Добавьте от 2 до 10 вариантов ответа.';
  }
  if (raw.includes('POLL_QUESTION_INVALID')) {
    return 'Некорректный вопрос опроса.';
  }
  if (raw.includes('QUIZ_ANSWER_MISSING') || raw.includes('QUIZ_CORRECT_ANSWERS_EMPTY')) {
    return 'Выберите правильный ответ для викторины.';
  }
  if (raw.includes('QUIZ_CORRECT_ANSWERS_TOO_MUCH')) {
    return 'В викторине можно выбрать только один правильный ответ.';
  }
  if (raw.includes('CHAT_SEND_POLL_FORBIDDEN')) {
    return 'В этом чате запрещено создавать опросы.';
  }
  if (raw.includes('MEDIA_INVALID')) {
    return 'Неверный формат вложения или этот тип вложения недоступен в данном чате.';
  }
  if (raw.includes('CONNECT_TIMEOUT') || raw.includes('TIMEOUT')) {
    return 'Серверы Telegram не ответили вовремя. Проверьте интернет или VPN и попробуйте снова.';
  }
  if (raw.includes('WebSocket') || raw.includes('NETWORK')) {
    return 'Нет соединения с серверами Telegram. Проверьте интернет.';
  }
  return raw || 'Произошла ошибка подключения к Telegram.';
}

const DEFAULT_VOICE_WAVEFORM = [4, 10, 18, 12, 24, 28, 16, 22, 14, 26, 20, 12, 8, 15, 22, 18, 10, 6];

export function resampleWaveform(input: number[], targetLength: number): number[] {
  if (input.length === 0 || targetLength <= 0) return [];
  if (input.length === targetLength) {
    return input.map((v) => Math.max(0, Math.min(31, Math.round(v))));
  }
  const result: number[] = new Array(targetLength);
  const ratio = input.length / targetLength;
  for (let i = 0; i < targetLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.max(start + 1, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end && j < input.length; j++) {
      sum += input[j];
      count++;
    }
    const avg = count > 0 ? sum / count : input[Math.min(start, input.length - 1)];
    result[i] = Math.max(0, Math.min(31, Math.round(avg)));
  }
  return result;
}

/**
 * Decodes Telegram's 5-bit packed voice waveform (same algorithm as Telegram WebK / WebA).
 */
export function decodeWaveform(raw: Uint8Array | Buffer): number[] {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (bytes.length === 0) return [];
  const totalValues = Math.floor((bytes.length * 8) / 5);
  const values: number[] = new Array(totalValues);
  for (let i = 0; i < totalValues; i++) {
    const byteIndex = Math.floor((i * 5) / 8);
    const bitOffset = (i * 5) % 8;
    const low = bytes[byteIndex] ?? 0;
    const high = bytes[byteIndex + 1] ?? 0;
    values[i] = ((low | (high << 8)) >> bitOffset) & 0x1f;
  }
  return values;
}

/**
 * Encodes integer bar heights (0..31) into Telegram's 5-bit packed waveform Buffer.
 */
export function encodeWaveform(samples: number[]): Buffer {
  const normalized = resampleWaveform(
    samples.length > 0 ? samples : DEFAULT_VOICE_WAVEFORM,
    63
  );
  const byteLength = Math.ceil((normalized.length * 5) / 8);
  const out = Buffer.alloc(byteLength);
  for (let i = 0; i < normalized.length; i++) {
    const val = Math.max(0, Math.min(31, Math.round(normalized[i])));
    const byteIndex = Math.floor((i * 5) / 8);
    const bitOffset = (i * 5) % 8;
    out[byteIndex] |= (val << bitOffset) & 0xff;
    if (bitOffset > 3 && byteIndex + 1 < byteLength) {
      out[byteIndex + 1] |= val >> (8 - bitOffset);
    }
  }
  return out;
}

async function computeWaveformFromBlob(
  blob: Blob,
  fallbackSamples?: number[]
): Promise<number[]> {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      try {
        const arr = await blob.arrayBuffer();
        const audioBuffer = await ctx.decodeAudioData(arr);
        const channel = audioBuffer.getChannelData(0);
        const barsCount = 63;
        const step = Math.max(1, Math.floor(channel.length / barsCount));
        const peaks: number[] = [];
        let maxPeak = 0;
        for (let i = 0; i < barsCount; i++) {
          const start = i * step;
          const end = Math.min(channel.length, start + step);
          let peak = 0;
          for (let j = start; j < end; j++) {
            const abs = Math.abs(channel[j]);
            if (abs > peak) peak = abs;
          }
          peaks.push(peak);
          if (peak > maxPeak) maxPeak = peak;
        }
        if (maxPeak > 0) {
          return peaks.map((p) => Math.max(1, Math.min(31, Math.round((p / maxPeak) * 31))));
        }
      } finally {
        ctx.close().catch(() => {});
      }
    }
  } catch {
    // Browser may not decode MediaRecorder OGG/WebM in AudioContext; fall back below.
  }
  if (fallbackSamples && fallbackSamples.length > 0) {
    return resampleWaveform(fallbackSamples, 63);
  }
  return DEFAULT_VOICE_WAVEFORM;
}

function peerIdToChatId(peer: unknown): string {
  if (!peer || typeof peer !== 'object') return '';
  const p = peer as {
    userId?: {toString: () => string};
    chatId?: {toString: () => string};
    channelId?: {toString: () => string};
  };
  if (p.userId) return p.userId.toString();
  if (p.channelId) return `-100${p.channelId.toString()}`;
  if (p.chatId) return `-${p.chatId.toString()}`;
  return '';
}

export interface FormattedPhoneCall {
  title: string;
  subtitle: string;
  isMissed: boolean;
}

export function formatPhoneCallMessage(
  msg: {
    date: number;
    out: boolean;
    action?: {duration?: number; video?: boolean; reason?: {className?: string}};
  },
  showSeconds?: boolean
): FormattedPhoneCall {
  const action = msg.action;
  const isOutgoing = Boolean(msg.out);
  const isVideo = Boolean(action?.video);
  const duration = Math.max(0, Math.floor(action?.duration || 0));
  const reasonName = action?.reason?.className || '';

  const callTime = formatTimeWithPref(msg.date, showSeconds, 'ru-RU');

  const formatDuration = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) {
      return s > 0 ? `${h} ч ${m} мин ${s} сек` : m > 0 ? `${h} ч ${m} мин` : `${h} ч`;
    }
    if (m > 0) {
      return s > 0 ? `${m} мин ${s} сек` : `${m} мин`;
    }
    return `${s} сек`;
  };

  const noun = isVideo ? 'видеозвонок' : 'звонок';

  if (reasonName === 'PhoneCallDiscardReasonBusy') {
    return {
      title: isVideo ? 'Видеозвонок отклонён' : 'Звонок отклонён',
      subtitle: callTime,
      isMissed: true,
    };
  }

  if (reasonName === 'PhoneCallDiscardReasonDisconnect' && duration === 0) {
    return {
      title: isVideo ? 'Видеозвонок прерван' : 'Звонок прерван',
      subtitle: callTime,
      isMissed: true,
    };
  }

  if (reasonName === 'PhoneCallDiscardReasonMissed' || duration === 0) {
    return {
      title: isOutgoing
        ? isVideo
          ? 'Отменённый видеозвонок'
          : 'Отменённый звонок'
        : isVideo
          ? 'Пропущенный видеозвонок'
          : 'Пропущенный звонок',
      subtitle: callTime,
      isMissed: !isOutgoing,
    };
  }

  if (reasonName === 'PhoneCallDiscardReasonDisconnect') {
    return {
      title: isVideo ? 'Видеозвонок прерван' : 'Звонок прерван',
      subtitle: `${callTime} · ${formatDuration(duration)}`,
      isMissed: false,
    };
  }

  return {
    title: isOutgoing ? `Исходящий ${noun}` : `Входящий ${noun}`,
    subtitle: `${callTime} · ${formatDuration(duration)}`,
    isMissed: false,
  };
}

export interface TelegramContactItem {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  username?: string;
  phone?: string;
  isOnline: boolean;
  statusText: string;
  photoUrl?: string;
  rawUser: Api.User;
}

export type AuthCodeDeliveryType =
  | 'app'
  | 'sms'
  | 'call'
  | 'flashCall'
  | 'missedCall'
  | 'fragment'
  | 'email'
  | 'emailRequired'
  | 'smsWord'
  | 'smsPhrase'
  | 'other';

export interface AuthSendCodeResult {
  phoneCodeHash: string;
  isCodeViaApp: boolean;
  codeLength: number;
  deliveryType: AuthCodeDeliveryType;
  nextDeliveryType: AuthCodeDeliveryType | null;
  timeoutSec: number;
  emailPattern?: string;
  fragmentUrl?: string;
}

export interface ParsedUserStatus {
  isOnline: boolean;
  statusText: string;
  wasOnline?: number; // Unix timestamp в секундах
}

function pluralMinutes(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} минуту`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${n} минуты`;
  return `${n} минут`;
}

export function parseUserStatus(
  entity: unknown,
  showSeconds?: boolean
): ParsedUserStatus {
  if (!entity || typeof entity !== 'object') {
    return {isOnline: false, statusText: ''};
  }

  const rec = entity as {
    bot?: boolean;
    broadcast?: boolean;
    participantsCount?: number;
    status?: {
      className?: string;
      expires?: number;
      wasOnline?: number;
    };
  };

  // Бот
  if (rec.bot) {
    return {isOnline: false, statusText: 'бот'};
  }

  // Канал или группа
  if (!('status' in rec)) {
    const count = rec.participantsCount;
    return {
      isOnline: false,
      statusText:
        typeof count === 'number' && count > 0
          ? `${count.toLocaleString('ru-RU')} ${rec.broadcast ? 'подп.' : 'уч.'}`
          : rec.broadcast
            ? 'канал'
            : 'группа',
    };
  }

  const status = rec.status;

  // Если статус пустой (UserStatusEmpty) — пользователь не заходил больше месяца
  if (
    !status ||
    status instanceof Api.UserStatusEmpty ||
    status.className === 'UserStatusEmpty'
  ) {
    return {isOnline: false, statusText: 'был(а) давно'};
  }

  // 1. В сети (UserStatusOnline)
  if (
    status instanceof Api.UserStatusOnline ||
    status.className === 'UserStatusOnline'
  ) {
    const expires = Number(status.expires || 0);
    if (!expires || expires * 1000 > Date.now()) {
      return {isOnline: true, statusText: 'в сети'};
    }
    return {
      isOnline: false,
      statusText: 'был(а) только что',
      wasOnline: expires,
    };
  }

  // 2. Точное время последнего визита (UserStatusOffline)
  if (
    status instanceof Api.UserStatusOffline ||
    status.className === 'UserStatusOffline'
  ) {
    const wasOnline = Number(status.wasOnline || 0);
    if (!wasOnline) {
      return {isOnline: false, statusText: 'был(а) недавно'};
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const diffSec = Math.max(0, nowSec - wasOnline);

    if (diffSec < 60) {
      return {isOnline: false, statusText: 'был(а) только что', wasOnline};
    }
    if (diffSec < 3600) {
      const mins = Math.floor(diffSec / 60);
      return {
        isOnline: false,
        statusText: `был(а) ${pluralMinutes(mins)} назад`,
        wasOnline,
      };
    }

    const date = new Date(wasOnline * 1000);
    const now = new Date();
    const timeStr = formatTimeWithPref(date, showSeconds, 'ru-RU');

    const isToday =
      date.getDate() === now.getDate() &&
      date.getMonth() === now.getMonth() &&
      date.getFullYear() === now.getFullYear();

    if (isToday) {
      return {isOnline: false, statusText: `был(а) сегодня в ${timeStr}`, wasOnline};
    }

    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const isYesterday =
      date.getDate() === yesterday.getDate() &&
      date.getMonth() === yesterday.getMonth() &&
      date.getFullYear() === yesterday.getFullYear();

    if (isYesterday) {
      return {isOnline: false, statusText: `был(а) вчера в ${timeStr}`, wasOnline};
    }

    const dateStr = date.toLocaleDateString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
    return {isOnline: false, statusText: `был(а) ${dateStr}`, wasOnline};
  }

  // 3. Был(а) недавно (UserStatusRecently)
  if (
    status instanceof Api.UserStatusRecently ||
    status.className === 'UserStatusRecently'
  ) {
    return {isOnline: false, statusText: 'был(а) недавно'};
  }

  // 4. Был(а) на этой неделе (UserStatusLastWeek)
  if (
    status instanceof Api.UserStatusLastWeek ||
    status.className === 'UserStatusLastWeek'
  ) {
    return {isOnline: false, statusText: 'был(а) на этой неделе'};
  }

  // 5. Был(а) в этом месяце (UserStatusLastMonth)
  if (
    status instanceof Api.UserStatusLastMonth ||
    status.className === 'UserStatusLastMonth'
  ) {
    return {isOnline: false, statusText: 'был(а) в этом месяце'};
  }

  return {isOnline: false, statusText: 'был(а) давно'};
}

export async function fetchFreshUserStatus(
  client: TelegramClient,
  chatId: string | number | unknown
): Promise<ParsedUserStatus | null> {
  try {
    let entityArg: unknown = chatId;
    if (typeof chatId === 'string' && /^-?\d+$/.test(chatId.trim())) {
      entityArg = bigInt(chatId.trim());
    }
    const entity = await client.getEntity(
      entityArg as Parameters<TelegramClient['getEntity']>[0]
    );
    return parseUserStatus(entity);
  } catch (error) {
    console.warn('[MTProto] Не удалось загрузить статус пользователя:', error);
    return null;
  }
}

export function formatSendMessageAction(
  action: Api.TypeSendMessageAction | undefined
): string | null {
  if (!action) return null;
  const className = (action as {className?: string}).className;
  if (
    action instanceof Api.SendMessageCancelAction ||
    className === 'SendMessageCancelAction'
  ) {
    return null;
  }
  if (
    action instanceof Api.SendMessageTypingAction ||
    className === 'SendMessageTypingAction'
  ) {
    return 'печатает...';
  }
  if (
    action instanceof Api.SendMessageRecordAudioAction ||
    className === 'SendMessageRecordAudioAction'
  ) {
    return 'записывает голосовое...';
  }
  if (
    action instanceof Api.SendMessageRecordRoundAction ||
    className === 'SendMessageRecordRoundAction' ||
    action instanceof Api.SendMessageRecordVideoAction ||
    className === 'SendMessageRecordVideoAction'
  ) {
    return 'записывает видео...';
  }
  if (
    action instanceof Api.SendMessageUploadAudioAction ||
    className === 'SendMessageUploadAudioAction'
  ) {
    return 'отправляет аудио...';
  }
  if (
    action instanceof Api.SendMessageUploadPhotoAction ||
    className === 'SendMessageUploadPhotoAction'
  ) {
    return 'отправляет фото...';
  }
  if (
    action instanceof Api.SendMessageUploadVideoAction ||
    className === 'SendMessageUploadVideoAction' ||
    action instanceof Api.SendMessageUploadRoundAction ||
    className === 'SendMessageUploadRoundAction'
  ) {
    return 'отправляет видео...';
  }
  if (
    action instanceof Api.SendMessageUploadDocumentAction ||
    className === 'SendMessageUploadDocumentAction'
  ) {
    return 'отправляет файл...';
  }
  if (
    action instanceof Api.SendMessageChooseStickerAction ||
    className === 'SendMessageChooseStickerAction'
  ) {
    return 'выбирает стикер...';
  }
  if (
    action instanceof Api.SendMessageGamePlayAction ||
    className === 'SendMessageGamePlayAction'
  ) {
    return 'играет...';
  }
  return 'печатает...';
}

export function formatTelegramUserStatus(status: Api.TypeUserStatus | undefined): {
  isOnline: boolean;
  statusText: string;
} {
  const parsed = parseUserStatus({status});
  return {isOnline: parsed.isOnline, statusText: parsed.statusText};
}

export async function fetchTelegramContacts(
  client: TelegramClient
): Promise<TelegramContactItem[]> {
  try {
    const result = await client.invoke(
      new Api.contacts.GetContacts({hash: bigInt.zero})
    );
    if (!(result instanceof Api.contacts.Contacts)) return [];

    const users = (result.users || []).filter(
      (u): u is Api.User => u instanceof Api.User && !u.deleted
    );
    if (users.length > 0) {
      telegramService.registerEntities(
        users.map((u) => ({id: u.id.toString(), entity: u}))
      );
    }

    return users
      .map((u) => {
        const firstName = u.firstName || '';
        const lastName = u.lastName || '';
        const fullName =
          [firstName, lastName].filter(Boolean).join(' ') || u.username || 'Без имени';
        const statusInfo = formatTelegramUserStatus(u.status);
        return {
          id: u.id.toString(),
          firstName,
          lastName,
          fullName,
          username: u.username,
          phone: u.phone ? `+${u.phone.replace(/^\+/, '')}` : undefined,
          isOnline: statusInfo.isOnline,
          statusText: statusInfo.statusText,
          rawUser: u,
        };
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'ru'));
  } catch (error) {
    console.error('[MTProto] Ошибка загрузки контактов:', error);
    return [];
  }
}

export async function createNewContact(
  client: TelegramClient,
  phone: string,
  firstName: string,
  lastName: string = ''
): Promise<{success: boolean; user?: Api.User; error?: string}> {
  try {
    const cleanPhone = phone.replace(/[^\d+]/g, '');
    const result = await client.invoke(
      new Api.contacts.ImportContacts({
        contacts: [
          new Api.InputPhoneContact({
            clientId: bigInt(Date.now()),
            phone: cleanPhone,
            firstName: firstName.trim(),
            lastName: lastName.trim(),
          }),
        ],
      })
    );
    const matchedUser = (result.users || []).find(
      (u): u is Api.User => u instanceof Api.User
    );
    if (matchedUser) {
      return {success: true, user: matchedUser};
    }
    return {
      success: false,
      error: 'Этот номер телефона ещё не зарегистрирован в Telegram',
    };
  } catch (error: unknown) {
    console.error('[MTProto] Ошибка создания контакта:', error);
    return {
      success: false,
      error: humanizeTelegramError(extractErrorMessage(error)) || 'Не удалось добавить контакт',
    };
  }
}

export async function checkChannelUsernameAvailable(
  client: TelegramClient,
  channelInput: Api.TypeInputChannel,
  username: string
): Promise<boolean> {
  try {
    const clean = username.replace(/^@/, '').trim();
    if (clean.length < 5 || !/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(clean)) return false;

    try {
      const isAvailable = await client.invoke(
        new Api.channels.CheckUsername({
          channel: channelInput,
          username: clean,
        })
      );
      return Boolean(isAvailable);
    } catch (innerErr: unknown) {
      const msg = extractErrorMessage(innerErr);
      if (
        msg.includes('USERNAME_OCCUPIED') ||
        msg.includes('USERNAME_INVALID') ||
        msg.includes('USERNAME_PURCHASE_AVAILABLE')
      ) {
        return false;
      }
      if (channelInput instanceof Api.InputChannelEmpty) {
        try {
          await client.invoke(new Api.contacts.ResolveUsername({username: clean}));
          return false;
        } catch (resolveErr: unknown) {
          return extractErrorMessage(resolveErr).includes('USERNAME_NOT_OCCUPIED');
        }
      }
      return false;
    }
  } catch {
    return false;
  }
}

export async function createTelegramChannel(
  client: TelegramClient,
  params: {
    title: string;
    about: string;
    isPublic: boolean;
    username?: string;
    photoFile?: File | null;
  }
): Promise<{channelId: string; inviteLink?: string; rawChannel: Api.Channel}> {
  // 1. Создаём сам канал (broadcast: true означает именно канал, а не супергруппу)
  const updates = (await client.invoke(
    new Api.channels.CreateChannel({
      broadcast: true,
      megagroup: false,
      title: params.title.trim(),
      about: params.about.trim(),
    })
  )) as {chats?: unknown[]};

  const createdChannel = updates.chats?.[0];
  if (!(createdChannel instanceof Api.Channel)) {
    throw new Error('Сервер не вернул созданный канал');
  }

  const inputChannel = new Api.InputChannel({
    channelId: createdChannel.id,
    accessHash: createdChannel.accessHash ?? bigInt.zero,
  });

  // 2. Если выбрана аватарка канала — загружаем и устанавливаем через Api.channels.EditPhoto
  if (params.photoFile) {
    const arrayBuffer = await params.photoFile.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const customFile = new CustomFile(
      params.photoFile.name || 'channel_avatar.jpg',
      buffer.length || params.photoFile.size,
      '',
      buffer
    );
    const uploadedFile = await client.uploadFile({
      file: customFile,
      workers: 1,
    });
    await client.invoke(
      new Api.channels.EditPhoto({
        channel: inputChannel,
        photo: new Api.InputChatUploadedPhoto({
          file: uploadedFile,
        }),
      })
    );
  }

  // 3. Оформляем тип канала: Публичный (@username) или Частный (пригласительная ссылка)
  let inviteLink: string | undefined;
  if (params.isPublic && params.username) {
    const cleanUsername = params.username.replace(/^@/, '').trim();
    await client.invoke(
      new Api.channels.UpdateUsername({
        channel: inputChannel,
        username: cleanUsername,
      })
    );
    createdChannel.username = cleanUsername;
    inviteLink = `https://t.me/${cleanUsername}`;
  } else {
    const inputPeer = await client.getInputEntity(createdChannel);
    const exported = await client.invoke(
      new Api.messages.ExportChatInvite({
        peer: inputPeer,
      })
    );
    if (exported instanceof Api.ChatInviteExported) {
      inviteLink = exported.link;
    }
  }

  return {
    channelId: createdChannel.id.toString(),
    inviteLink,
    rawChannel: createdChannel,
  };
}

export async function setChatNotifyMute(
  client: TelegramClient,
  chatId: string | number | unknown,
  muteSeconds: number | null // null = включить звук (muteUntil: 0), число = на сколько секунд выключить, -1 = выключить навсегда
): Promise<{success: boolean; muteUntil: number}> {
  try {
    let entityArg: unknown = chatId;
    if (typeof chatId === 'string' && /^-?\d+$/.test(chatId.trim())) {
      entityArg = bigInt(chatId.trim());
    }
    const inputPeer = await client.getInputEntity(
      entityArg as Parameters<TelegramClient['getInputEntity']>[0]
    );
    let muteUntil = 0;

    if (muteSeconds === -1) {
      muteUntil = 2147483647; // Максимальный timestamp (навсегда в MTProto)
    } else if (muteSeconds && muteSeconds > 0) {
      muteUntil = Math.floor(Date.now() / 1000) + muteSeconds;
    }

    await client.invoke(
      new Api.account.UpdateNotifySettings({
        peer: inputPeer,
        settings: new Api.InputPeerNotifySettings({
          muteUntil,
          showPreviews: true,
        }),
      })
    );

    return {success: true, muteUntil};
  } catch (error) {
    console.error('[MTProto] Ошибка изменения настроек звука чата:', error);
    return {success: false, muteUntil: 0};
  }
}

export async function getChatNotifyMuted(
  client: TelegramClient,
  chatId: string | number | unknown
): Promise<boolean> {
  try {
    let entityArg: unknown = chatId;
    if (typeof chatId === 'string' && /^-?\d+$/.test(chatId.trim())) {
      entityArg = bigInt(chatId.trim());
    }
    const inputPeer = await client.getInputEntity(
      entityArg as Parameters<TelegramClient['getInputEntity']>[0]
    );
    const settings = (await client.invoke(
      new Api.account.GetNotifySettings({
        peer: inputPeer,
      })
    )) as {silent?: boolean; muteUntil?: number};
    const nowSec = Math.floor(Date.now() / 1000);
    const rawMuteUntil = typeof settings?.muteUntil === 'number' ? settings.muteUntil : 0;
    return Boolean(settings?.silent || rawMuteUntil > nowSec);
  } catch {
    return false;
  }
}

export interface ChatRemovalMeta {
  kind: 'bot' | 'channel' | 'group' | 'user';
  actionLabel: string;
  confirmTitle: string;
  confirmText: string;
  confirmButtonLabel: string;
  successToast: string;
  allowRevokeCheckbox: boolean;
}

export function getChatRemovalMeta(
  dialog: Pick<ChatDialog, 'title' | 'isBot' | 'isChannel' | 'isGroup' | 'isSaved'>
): ChatRemovalMeta {
  if (dialog.isBot) {
    return {
      kind: 'bot',
      actionLabel: 'Заблокировать и удалить',
      confirmTitle: 'Заблокировать и удалить',
      confirmText: 'Вы точно хотите заблокировать бота и удалить переписку?',
      confirmButtonLabel: 'Заблокировать и удалить',
      successToast: 'Бот заблокирован, переписка удалена',
      allowRevokeCheckbox: false,
    };
  }
  if (dialog.isChannel) {
    return {
      kind: 'channel',
      actionLabel: 'Покинуть канал',
      confirmTitle: 'Покинуть канал',
      confirmText: `Вы точно хотите покинуть канал «${dialog.title}»?`,
      confirmButtonLabel: 'Покинуть канал',
      successToast: `Вы покинули канал «${dialog.title}»`,
      allowRevokeCheckbox: false,
    };
  }
  if (dialog.isGroup) {
    return {
      kind: 'group',
      actionLabel: 'Выйти из группы',
      confirmTitle: 'Выйти из группы',
      confirmText: `Вы точно хотите выйти из группы «${dialog.title}»?`,
      confirmButtonLabel: 'Выйти из группы',
      successToast: `Вы вышли из группы «${dialog.title}»`,
      allowRevokeCheckbox: false,
    };
  }
  return {
    kind: 'user',
    actionLabel: 'Удалить чат',
    confirmTitle: 'Удалить чат',
    confirmText: `Удалить чат с пользователем «${dialog.title}»?`,
    confirmButtonLabel: 'Удалить чат',
    successToast: 'Чат удалён',
    allowRevokeCheckbox: !dialog.isSaved,
  };
}

export function starsAmountToNumber(val: unknown): number {
  if (typeof val === 'number') return val;
  if (!val || typeof val !== 'object') return 0;
  const rec = val as {amount?: {toString: () => string}; nanos?: number};
  const whole = rec.amount ? Number(rec.amount.toString()) : 0;
  const nanos = typeof rec.nanos === 'number' ? rec.nanos / 1e9 : 0;
  if (!Number.isFinite(whole)) return 0;
  const total = whole + (Number.isFinite(nanos) ? nanos : 0);
  return Math.round(total * 100) / 100;
}

function resolveStarsTxPeerInfo(
  peer: Api.TypeStarsTransactionPeer | undefined,
  users: Api.TypeUser[],
  chats: Api.TypeChat[]
): {name: string; peerId?: string} {
  if (!peer) return {name: 'Telegram'};
  if (peer instanceof Api.StarsTransactionPeer) {
    const inner = peer.peer;
    if (inner instanceof Api.PeerUser) {
      const uid = inner.userId.toString();
      const u = users.find(
        (item): item is Api.User => item instanceof Api.User && item.id.toString() === uid
      );
      if (u) {
        return {
          name:
            [u.firstName, u.lastName].filter(Boolean).join(' ').trim() ||
            (u.username ? `@${u.username}` : `ID ${uid}`),
          peerId: uid,
        };
      }
      return {name: `ID ${uid}`, peerId: uid};
    }
    if (inner instanceof Api.PeerChannel) {
      const cid = inner.channelId.toString();
      const c = chats.find(
        (item): item is Api.Channel =>
          item instanceof Api.Channel && item.id.toString() === cid
      );
      return {name: c?.title || `Канал ${cid}`, peerId: `-100${cid}`};
    }
    if (inner instanceof Api.PeerChat) {
      const gid = inner.chatId.toString();
      const g = chats.find(
        (item): item is Api.Chat => item instanceof Api.Chat && item.id.toString() === gid
      );
      return {name: g?.title || `Группа ${gid}`, peerId: `-${gid}`};
    }
  }
  if (peer instanceof Api.StarsTransactionPeerAppStore) return {name: 'App Store'};
  if (peer instanceof Api.StarsTransactionPeerPlayMarket) return {name: 'Google Play'};
  if (peer instanceof Api.StarsTransactionPeerPremiumBot) return {name: 'Premium Bot'};
  if (peer instanceof Api.StarsTransactionPeerFragment) return {name: 'Fragment'};
  if (peer instanceof Api.StarsTransactionPeerAds) return {name: 'Telegram Ads'};
  if (peer instanceof Api.StarsTransactionPeerAPI) return {name: 'Telegram API'};
  return {name: 'Telegram'};
}

function resolveSimplePeerInfo(
  peer: Api.TypePeer | undefined,
  users: Api.TypeUser[],
  chats: Api.TypeChat[]
): {name: string; peerId?: string} {
  if (!peer) return {name: 'Подписка'};
  if (peer instanceof Api.PeerUser) {
    const uid = peer.userId.toString();
    const u = users.find(
      (item): item is Api.User => item instanceof Api.User && item.id.toString() === uid
    );
    return {
      name: u
        ? [u.firstName, u.lastName].filter(Boolean).join(' ').trim() ||
          (u.username ? `@${u.username}` : `ID ${uid}`)
        : `ID ${uid}`,
      peerId: uid,
    };
  }
  if (peer instanceof Api.PeerChannel) {
    const cid = peer.channelId.toString();
    const c = chats.find(
      (item): item is Api.Channel =>
        item instanceof Api.Channel && item.id.toString() === cid
    );
    return {name: c?.title || `Канал ${cid}`, peerId: `-100${cid}`};
  }
  if (peer instanceof Api.PeerChat) {
    const gid = peer.chatId.toString();
    const g = chats.find(
      (item): item is Api.Chat => item instanceof Api.Chat && item.id.toString() === gid
    );
    return {name: g?.title || `Группа ${gid}`, peerId: `-${gid}`};
  }
  return {name: 'Подписка'};
}

export async function fetchStarsBalance(client: TelegramClient): Promise<number> {
  try {
    const statusRes = await client.invoke(
      new Api.payments.GetStarsStatus({peer: new Api.InputPeerSelf()})
    );
    if (statusRes instanceof Api.payments.StarsStatus) {
      return starsAmountToNumber(statusRes.balance);
    }
  } catch (err) {
    console.warn('[MTProto] Не удалось загрузить баланс звёзд:', err);
  }
  return 0;
}

export async function fetchStarsBalanceAndHistory(client: TelegramClient): Promise<{
  balance: number;
  transactions: StarsTransactionItem[];
}> {
  let balance = 0;
  try {
    const statusRes = await client.invoke(
      new Api.payments.GetStarsStatus({peer: new Api.InputPeerSelf()})
    );
    if (statusRes instanceof Api.payments.StarsStatus) {
      balance = starsAmountToNumber(statusRes.balance);
    }
  } catch (err) {
    console.warn('[MTProto] Не удалось загрузить баланс звёзд:', err);
  }

  let transactions: StarsTransactionItem[] = [];
  try {
    const txRes = await client.invoke(
      new Api.payments.GetStarsTransactions({
        peer: new Api.InputPeerSelf(),
        offset: '',
        limit: 60,
      })
    );
    if (txRes instanceof Api.payments.StarsStatus) {
      if (!balance && txRes.balance) {
        balance = starsAmountToNumber(txRes.balance);
      }
      const users = txRes.users || [];
      const chats = txRes.chats || [];
      for (const u of users) {
        if (u && 'id' in u && u.id !== undefined) {
          telegramService.registerEntity(u.id.toString(), u);
        }
      }
      for (const c of chats) {
        if (c && 'id' in c && c.id !== undefined) {
          const isChannel = c instanceof Api.Channel || c instanceof Api.ChannelForbidden;
          const key = isChannel ? `-100${c.id.toString()}` : `-${c.id.toString()}`;
          telegramService.registerEntity(key, c);
        }
      }
      transactions = (txRes.history || []).map((tx) => {
        const stars = starsAmountToNumber(tx.amount);
        const isIncoming = stars >= 0;
        const peerInfo = resolveStarsTxPeerInfo(tx.peer, users, chats);
        const isGift = Boolean(tx.gift || tx.stargift);
        const isReaction = Boolean(tx.reaction);
        const paidMessages =
          typeof tx.paidMessages === 'number' && tx.paidMessages > 0
            ? tx.paidMessages
            : undefined;

        let giftEmoji: string | undefined;
        let giftImageUrl: string | undefined;
        let giftIsVideo: boolean | undefined;
        let giftDocKey: string | undefined;
        let giftIsTgsSticker: boolean | undefined;
        if (tx.stargift instanceof Api.StarGift) {
          const gid = tx.stargift.id.toString();
          const stickerDoc =
            tx.stargift.sticker instanceof Api.Document
              ? tx.stargift.sticker
              : undefined;
          if (stickerDoc) {
            giftDocKey = `gift:${gid}`;
            giftIsTgsSticker = stickerDoc.mimeType === 'application/x-tgsticker';
            giftIsVideo = (stickerDoc.mimeType || '').startsWith('video/');
            registerStarGiftStickerDoc(giftDocKey, stickerDoc);
          }
          giftEmoji = extractStarGiftEmoji(stickerDoc);
          const cached = starGiftImageCache.get(gid);
          if (cached) {
            giftImageUrl = cached.url;
            giftIsVideo = cached.isVideo;
          }
        } else if (tx.stargift instanceof Api.StarGiftUnique) {
          const attrs = Array.isArray(tx.stargift.attributes)
            ? tx.stargift.attributes
            : [];
          const modelAttr = attrs.find(
            (a): a is Api.StarGiftAttributeModel =>
              a instanceof Api.StarGiftAttributeModel
          );
          const modelDoc =
            modelAttr?.document instanceof Api.Document
              ? modelAttr.document
              : undefined;
          if (modelDoc) {
            giftDocKey = `nft:${tx.stargift.id.toString()}`;
            giftIsTgsSticker = modelDoc.mimeType === 'application/x-tgsticker';
            giftIsVideo = (modelDoc.mimeType || '').startsWith('video/');
            registerStarGiftStickerDoc(giftDocKey, modelDoc);
          }
          giftEmoji = '💎';
        }

        let description = tx.title || tx.description || '';
        if (!description) {
          if (tx.refund) description = 'Возврат звёзд';
          else if (paidMessages) {
            description = `Плата за ${paidMessages} сообщ.`;
          } else if (tx.stargiftUpgrade) description = 'Улучшение подарка до NFT';
          else if (tx.stargift && isIncoming) description = 'Подарок переведён в звёзды';
          else if (tx.gift)
            description = isIncoming ? 'Получен подарок' : 'Отправлен подарок';
          else if (isReaction) description = 'Звёздная реакция';
          else if (tx.subscriptionPeriod) description = 'Оплата подписки';
          else description = isIncoming ? 'Поступление звёзд' : 'Списание звёзд';
        }
        return {
          id: tx.id,
          stars,
          date: tx.date || 0,
          peerName: peerInfo.name,
          peerId: peerInfo.peerId,
          description,
          isIncoming,
          isGift,
          isReaction,
          paidMessages,
          giftEmoji,
          giftImageUrl,
          giftIsVideo,
          giftDocKey,
          giftIsTgsSticker,
          pending: Boolean(tx.pending),
          refunded: Boolean(tx.refund),
          failed: Boolean(tx.failed),
        };
      });
    }
  } catch (err) {
    console.warn('[MTProto] Не удалось загрузить историю звёзд:', err);
  }

  return {balance, transactions};
}

export async function fetchStarsSubscriptions(
  client: TelegramClient
): Promise<StarsSubscriptionItem[]> {
  try {
    const res = await client.invoke(
      new Api.payments.GetStarsSubscriptions({
        peer: new Api.InputPeerSelf(),
        offset: '',
      })
    );
    if (!(res instanceof Api.payments.StarsStatus)) return [];
    const users = res.users || [];
    const chats = res.chats || [];
    const subs = res.subscriptions || [];
    return subs
      .filter((s): s is Api.StarsSubscription => s instanceof Api.StarsSubscription)
      .map((s) => {
        const peerInfo = resolveSimplePeerInfo(s.peer, users, chats);
        return {
          id: s.id,
          peerId: peerInfo.peerId,
          title: s.title?.trim() || peerInfo.name,
          untilDate: s.untilDate || 0,
          period: s.pricing?.period || 0,
          amount: Number(s.pricing?.amount?.toString() || 0),
          canceled: Boolean(s.canceled || s.botCanceled),
          botCanceled: Boolean(s.botCanceled),
          missingBalance: Boolean(s.missingBalance),
          chatInviteHash: s.chatInviteHash,
        };
      });
  } catch (err) {
    console.warn('[MTProto] Не удалось загрузить подписки за звёзды:', err);
    return [];
  }
}

export async function fetchAvailableStarGifts(
  client: TelegramClient
): Promise<AvailableStarGift[]> {
  try {
    const res = await client.invoke(new Api.payments.GetStarGifts({hash: 0}));
    if (!(res instanceof Api.payments.StarGifts)) return [];
    const mapped = res.gifts
      .filter((g): g is Api.StarGift => {
        if (!(g instanceof Api.StarGift)) return false;
        const isSoldOut =
          Boolean(g.soldOut) ||
          (Boolean(g.limited) && (g.availabilityRemains ?? 0) <= 0);
        return !isSoldOut;
      })
      .map((g) => {
        const id = g.id.toString();
        const stickerDoc =
          g.sticker instanceof Api.Document ? g.sticker : undefined;
        const docKey = stickerDoc ? `gift:${id}` : undefined;
        const isTgsSticker = stickerDoc?.mimeType === 'application/x-tgsticker';
        const isVideoDoc = (stickerDoc?.mimeType || '').startsWith('video/');
        if (stickerDoc && docKey) {
          registerStarGiftStickerDoc(docKey, stickerDoc);
        }
        const fallbackEmoji = extractStarGiftEmoji(stickerDoc);
        const cached = starGiftImageCache.get(id);
        return {
          stickerDoc,
          item: {
            id,
            docKey,
            stars: Number(g.stars?.toString() || 0),
            convertStars: Number(g.convertStars?.toString() || 0),
            imageUrl: cached?.url,
            isVideoSticker: cached?.isVideo ?? isVideoDoc,
            isTgsSticker,
            fallbackEmoji,
            limited: Boolean(g.limited),
            soldOut: Boolean(g.soldOut),
            birthday: Boolean(g.birthday),
            availabilityRemains: g.availabilityRemains,
            availabilityTotal: g.availabilityTotal,
            upgradeStars: g.upgradeStars ? Number(g.upgradeStars.toString()) : undefined,
          } as AvailableStarGift,
        };
      });

    // Return immediately so <StarGiftMedia /> renders authentic Telegram gift stickers
    // progressively from IndexedDB cache or MTProto without blocking on slow batch downloads.
    return mapped
      .map((entry) => entry.item)
      .sort((a, b) => a.stars - b.stars);
  } catch (err) {
    console.warn('[MTProto] Не удалось загрузить каталог подарков:', err);
    return [];
  }
}

export async function sendStarGiftToFriend(
  client: TelegramClient,
  friendUserId: string,
  giftId: string,
  messageText?: string,
  hideName?: boolean,
  isSelf?: boolean
): Promise<void> {
  const trimmed = friendUserId.trim();
  const useSelf = Boolean(isSelf) || trimmed === 'self' || trimmed === 'me';
  const inputPeer = useSelf
    ? new Api.InputPeerSelf()
    : await client.getInputEntity(
        (/^-?\d+$/.test(trimmed) ? bigInt(trimmed) : trimmed) as Parameters<
          TelegramClient['getInputEntity']
        >[0]
      );
  const cleanMessage = messageText?.trim();
  const invoice = new Api.InputInvoiceStarGift({
    peer: inputPeer,
    giftId: bigInt(giftId),
    message: cleanMessage
      ? new Api.TextWithEntities({text: cleanMessage, entities: []})
      : undefined,
    hideName: Boolean(hideName),
  });
  const form = await client.invoke(new Api.payments.GetPaymentForm({invoice}));
  const formId = (form as {formId?: bigInt.BigInteger}).formId;
  if (!formId) {
    throw new Error('Не удалось получить форму оплаты звёздами');
  }
  await client.invoke(new Api.payments.SendStarsForm({formId, invoice}));
}

async function resolveInputSavedStarGift(
  client: TelegramClient,
  params: {
    msgId?: number;
    savedId?: string;
    chatPeerId?: string;
  }
): Promise<Api.TypeInputSavedStarGift> {
  if (typeof params.msgId === 'number' && params.msgId > 0) {
    return new Api.InputSavedStarGiftUser({
      msgId: params.msgId,
    });
  }
  if (params.savedId && params.chatPeerId) {
    const entityArg = /^-?\d+$/.test(params.chatPeerId.trim())
      ? bigInt(params.chatPeerId.trim())
      : params.chatPeerId.trim();
    const chatInputPeer = await client.getInputEntity(
      entityArg as Parameters<TelegramClient['getInputEntity']>[0]
    );
    return new Api.InputSavedStarGiftChat({
      peer: chatInputPeer,
      savedId: bigInt(params.savedId),
    });
  }
  throw new Error(
    'Не удалось определить идентификатор подарка (отсутствует msgId или savedId)'
  );
}

export async function saveStarGiftVisibility(
  client: TelegramClient,
  params: {
    msgId?: number;
    savedId?: string;
    chatPeerId?: string;
    currentlyUnsaved: boolean;
  }
): Promise<boolean> {
  const inputSavedGift = await resolveInputSavedStarGift(client, params);
  const nextUnsave = !params.currentlyUnsaved;
  await client.invoke(
    new Api.payments.SaveStarGift({
      stargift: inputSavedGift,
      unsave: nextUnsave,
    })
  );
  return nextUnsave;
}

export async function convertStarGiftToStars(
  client: TelegramClient,
  params: {
    msgId?: number;
    savedId?: string;
    chatPeerId?: string;
  }
): Promise<void> {
  const inputSavedGift = await resolveInputSavedStarGift(client, params);
  await client.invoke(
    new Api.payments.ConvertStarGift({
      stargift: inputSavedGift,
    })
  );
}

export function isNftResaleSupported(): boolean {
  const paymentsAny = Api.payments as unknown as Record<string, unknown>;
  const apiAny = Api as unknown as Record<string, unknown>;
  return (
    typeof paymentsAny.GetResaleStarGifts === 'function' &&
    typeof apiAny.InputInvoiceStarGiftResale === 'function'
  );
}

export async function fetchNftCollections(
  client: TelegramClient
): Promise<NftCollectionItem[]> {
  try {
    const res = await client.invoke(new Api.payments.GetStarGifts({hash: 0}));
    if (!(res instanceof Api.payments.StarGifts)) return [];
    const upgradeable = res.gifts.filter(
      (g): g is Api.StarGift =>
        g instanceof Api.StarGift && Boolean(g.upgradeStars || g.limited)
    );
    const items: Array<{item: NftCollectionItem; doc?: Api.Document}> = upgradeable.map(
      (g) => {
        const id = g.id.toString();
        const doc = g.sticker instanceof Api.Document ? g.sticker : undefined;
        const cached = starGiftImageCache.get(id);
        const fallbackEmoji = extractStarGiftEmoji(doc);
        return {
          doc,
          item: {
            giftId: id,
            title: resolveRegularStarGiftTitle(g.title, fallbackEmoji, {
              birthday: Boolean(g.birthday),
              fallback: 'Коллекция',
            }),
            imageUrl: cached?.url,
            isVideoSticker: cached?.isVideo,
            fallbackEmoji,
            stars: Number(g.stars?.toString() || 0),
          },
        };
      }
    );
    const BATCH = 4;
    for (let i = 0; i < Math.min(items.length, 16); i += BATCH) {
      await Promise.all(
        items.slice(i, i + BATCH).map(async (entry) => {
          if (entry.item.imageUrl || !entry.doc) return;
          const loaded = await downloadStarGiftImage(client, entry.item.giftId, entry.doc);
          if (loaded) {
            entry.item.imageUrl = loaded.url;
            entry.item.isVideoSticker = loaded.isVideo;
          }
        })
      );
    }
    return items.map((x) => x.item);
  } catch {
    return [];
  }
}

export async function fetchNftMarketListings(
  client: TelegramClient,
  params: {
    giftId?: string;
    sortByPrice?: boolean;
    sortByNum?: boolean;
    offset?: string;
  }
): Promise<{
  listings: NftMarketListing[];
  nextOffset?: string;
  unsupported?: boolean;
}> {
  if (!isNftResaleSupported()) {
    return {listings: [], unsupported: true};
  }
  const GetResale = (
    Api.payments as unknown as Record<string, new (args: Record<string, unknown>) => Api.AnyRequest>
  ).GetResaleStarGifts;
  const res = (await client.invoke(
    new GetResale({
      giftId: params.giftId ? bigInt(params.giftId) : undefined,
      sortByPrice: Boolean(params.sortByPrice),
      sortByNum: Boolean(params.sortByNum),
      offset: params.offset || '',
      limit: 30,
    })
  )) as {gifts?: Api.TypeStarGift[]; nextOffset?: string};

  const uniqueGifts = (res.gifts || []).filter(
    (g): g is Api.StarGiftUnique => g instanceof Api.StarGiftUnique
  );

  const mapped = uniqueGifts.map((gift) => {
    const modelAttr = gift.attributes?.find(
      (a): a is Api.StarGiftAttributeModel => a instanceof Api.StarGiftAttributeModel
    );
    const backdropAttr = gift.attributes?.find(
      (a): a is Api.StarGiftAttributeBackdrop => a instanceof Api.StarGiftAttributeBackdrop
    );
    const patternAttr = gift.attributes?.find(
      (a): a is Api.StarGiftAttributePattern => a instanceof Api.StarGiftAttributePattern
    );
    const doc =
      modelAttr?.document instanceof Api.Document ? modelAttr.document : undefined;
    const rawGift = gift as unknown as {
      resellStars?: {toString: () => string};
      resellAmount?: Array<{amount?: {toString: () => string}}>;
      giftId?: {toString: () => string};
    };
    const priceStars = rawGift.resellStars
      ? Number(rawGift.resellStars.toString())
      : rawGift.resellAmount?.[0]
        ? starsAmountToNumber(rawGift.resellAmount[0])
        : 0;
    const cacheKey = gift.id.toString();
    const cached = starGiftImageCache.get(cacheKey);
    const fallbackEmoji = extractStarGiftEmoji(doc);

    return {
      cacheKey,
      doc,
      item: {
        slug: gift.slug,
        giftId: rawGift.giftId?.toString() || cacheKey,
        title: gift.title || 'Коллекционный NFT',
        num: Number(gift.num || 0),
        priceStars,
        imageUrl: cached?.url,
        isVideoSticker: cached?.isVideo,
        fallbackEmoji: fallbackEmoji === '🎁' ? '✨' : fallbackEmoji,
        modelName: modelAttr?.name || undefined,
        modelRarity: (() => {
          const rarity = modelAttr?.rarity;
          const permille =
            rarity instanceof Api.StarGiftAttributeRarity
              ? rarity.permille
              : (modelAttr as {rarityPermille?: number} | undefined)?.rarityPermille;
          return typeof permille === 'number'
            ? Number((permille / 10).toFixed(1))
            : undefined;
        })(),
        backdropName: backdropAttr?.name || undefined,
        backdropCenterHex: backdropAttr ? intColorToHex(backdropAttr.centerColor) : '#2a2a36',
        backdropEdgeHex: backdropAttr ? intColorToHex(backdropAttr.edgeColor) : '#121218',
        patternName: patternAttr?.name || undefined,
      } as NftMarketListing,
    };
  });

  const BATCH = 4;
  for (let i = 0; i < mapped.length; i += BATCH) {
    await Promise.all(
      mapped.slice(i, i + BATCH).map(async (entry) => {
        if (entry.item.imageUrl || !entry.doc) return;
        const loaded = await downloadStarGiftImage(client, entry.cacheKey, entry.doc);
        if (loaded) {
          entry.item.imageUrl = loaded.url;
          entry.item.isVideoSticker = loaded.isVideo;
        }
      })
    );
  }

  return {
    listings: mapped.map((x) => x.item),
    nextOffset: res.nextOffset,
  };
}

export async function buyNftFromMarket(
  client: TelegramClient,
  slug: string,
  toUserId?: string
): Promise<void> {
  if (!isNftResaleSupported()) {
    throw new Error(
      'Рынок перепродажи NFT требует обновления библиотеки telegram (TL Layer 201+)'
    );
  }
  const toPeer = toUserId
    ? await client.getInputEntity(
        (/^-?\d+$/.test(toUserId.trim()) ? bigInt(toUserId.trim()) : toUserId.trim()) as Parameters<
          TelegramClient['getInputEntity']
        >[0]
      )
    : new Api.InputPeerSelf();

  const InputInvoiceResale = (Api as unknown as Record<string, new (args: Record<string, unknown>) => Api.TypeInputInvoice>).InputInvoiceStarGiftResale;
  const invoice = new InputInvoiceResale({slug, toId: toPeer});
  const form = await client.invoke(new Api.payments.GetPaymentForm({invoice}));
  const formId = (form as {formId?: bigInt.BigInteger}).formId;
  if (!formId) {
    throw new Error('Не удалось получить форму оплаты NFT');
  }
  await client.invoke(new Api.payments.SendStarsForm({formId, invoice}));
}

export const telegramService = new TelegraphffClient();
