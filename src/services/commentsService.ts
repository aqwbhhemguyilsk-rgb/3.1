import { Buffer } from 'buffer';
import bigInt from 'big-integer';
import { Api, TelegramClient } from 'teleproto';
import { CustomFile } from 'teleproto/client/uploads';
import type { ChatMessage } from '../types/telegram';
import { formatCompactCount } from '../utils/timeFormat';
import { telegramService } from './telegramClient';

export interface DiscussionPermissions {
  canSendMessages: boolean;
  canSendPhotos: boolean;
  canSendVideos: boolean;
  canSendFiles: boolean;
  canSendMedia: boolean;
  needsJoin: boolean;
  isRestricted: boolean;
  restrictionReason?: string;
}

export interface DiscussionThread {
  channelChatId: string;
  channelPostMsgId: number;
  discussionChatId: string;
  discussionPeer: Api.TypeInputPeer;
  discussionEntity: Api.Channel | Api.Chat | null;
  discussionTitle: string;
  rootMessageId: number;
  postMessage: ChatMessage | null;
  messages: ChatMessage[];
  totalCount: number;
  hasMoreOlder: boolean;
  permissions: DiscussionPermissions;
}

export interface ParsedCommentError {
  message: string;
  disableWrite?: boolean;
  disablePhotos?: boolean;
  disableVideos?: boolean;
  disableFiles?: boolean;
  disableMedia?: boolean;
  needsJoin?: boolean;
}

function getEntityChatId(entity: Api.Channel | Api.Chat): string {
  const rawId = entity.id?.toString?.() ?? '';
  if (!rawId) return '';
  if (entity instanceof Api.Channel) {
    return `-100${rawId.replace(/^-100|^-/, '')}`;
  }
  return `-${rawId.replace(/^-/, '')}`;
}

function registerApiEntities(
  users?: unknown[],
  chats?: unknown[]
): void {
  const entries: Array<{ id: string; entity: unknown }> = [];
  if (Array.isArray(users)) {
    for (const u of users) {
      if (!u || typeof u !== 'object') continue;
      const uid = (u as { id?: { toString?: () => string } }).id?.toString?.();
      if (uid) {
        entries.push({ id: uid, entity: u });
      }
    }
  }
  if (Array.isArray(chats)) {
    for (const c of chats) {
      if (!c || typeof c !== 'object') continue;
      const cid = (c as { id?: { toString?: () => string } }).id?.toString?.();
      if (!cid) continue;
      const clean = cid.replace(/^-100|^-/, '');
      if (c instanceof Api.Channel || (c as { className?: string }).className === 'Channel') {
        entries.push({ id: `-100${clean}`, entity: c });
      } else {
        entries.push({ id: `-${clean}`, entity: c });
      }
      entries.push({ id: clean, entity: c });
    }
  }
  if (entries.length > 0) {
    telegramService.registerEntities(entries);
  }
}

export function checkDiscussionPermissions(
  entity: Api.Channel | Api.Chat | null
): DiscussionPermissions {
  if (!entity) {
    return {
      canSendMessages: true,
      canSendPhotos: true,
      canSendVideos: true,
      canSendFiles: true,
      canSendMedia: true,
      needsJoin: false,
      isRestricted: false,
    };
  }

  if (entity instanceof Api.Channel) {
    // Создатель и администраторы могут писать и прикреплять медиа
    if (entity.creator || entity.adminRights) {
      return {
        canSendMessages: true,
        canSendPhotos: true,
        canSendVideos: true,
        canSendFiles: true,
        canSendMedia: true,
        needsJoin: false,
        isRestricted: false,
      };
    }

    const left = Boolean(entity.left);
    const joinToSend = Boolean(
      (entity as unknown as { joinToSend?: boolean }).joinToSend
    );
    const joinRequest = Boolean(
      (entity as unknown as { joinRequest?: boolean }).joinRequest
    );

    const banned = entity.bannedRights as
      | (Api.ChatBannedRights & {
          sendPhotos?: boolean;
          sendVideos?: boolean;
          sendDocs?: boolean;
        })
      | undefined;
    const defaults = entity.defaultBannedRights as
      | (Api.ChatBannedRights & {
          sendPhotos?: boolean;
          sendVideos?: boolean;
          sendDocs?: boolean;
        })
      | undefined;

    if (banned?.viewMessages) {
      return {
        canSendMessages: false,
        canSendPhotos: false,
        canSendVideos: false,
        canSendFiles: false,
        canSendMedia: false,
        needsJoin: false,
        isRestricted: true,
        restrictionReason: 'Вы заблокированы в группе обсуждения',
      };
    }

    if (left && (joinToSend || joinRequest)) {
      return {
        canSendMessages: false,
        canSendPhotos: false,
        canSendVideos: false,
        canSendFiles: false,
        canSendMedia: false,
        needsJoin: true,
        isRestricted: true,
        restrictionReason: joinRequest
          ? 'Подайте заявку на вступление, чтобы комментировать'
          : 'Вступите в группу обсуждения, чтобы писать комментарии',
      };
    }

    const sendMessagesBanned = Boolean(
      banned?.sendMessages || defaults?.sendMessages
    );
    if (sendMessagesBanned) {
      return {
        canSendMessages: false,
        canSendPhotos: false,
        canSendVideos: false,
        canSendFiles: false,
        canSendMedia: false,
        needsJoin: false,
        isRestricted: true,
        restrictionReason: 'Администраторы запретили отправку комментариев',
      };
    }

    const sendMediaBanned = Boolean(banned?.sendMedia || defaults?.sendMedia);
    const sendPhotosBanned = Boolean(
      sendMediaBanned || banned?.sendPhotos || defaults?.sendPhotos
    );
    const sendVideosBanned = Boolean(
      sendMediaBanned || banned?.sendVideos || defaults?.sendVideos
    );
    const sendDocsBanned = Boolean(
      sendMediaBanned || banned?.sendDocs || defaults?.sendDocs
    );

    return {
      canSendMessages: true,
      canSendPhotos: !sendPhotosBanned,
      canSendVideos: !sendVideosBanned,
      canSendFiles: !sendDocsBanned,
      canSendMedia: !sendPhotosBanned || !sendVideosBanned || !sendDocsBanned,
      needsJoin: false,
      isRestricted: sendPhotosBanned || sendVideosBanned || sendDocsBanned,
    };
  }

  if (entity instanceof Api.Chat) {
    const isKicked = Boolean((entity as unknown as { kicked?: boolean }).kicked);
    if (entity.deactivated || isKicked) {
      return {
        canSendMessages: false,
        canSendPhotos: false,
        canSendVideos: false,
        canSendFiles: false,
        canSendMedia: false,
        needsJoin: false,
        isRestricted: true,
        restrictionReason: 'Вы не можете писать в этой группе',
      };
    }
    if (!entity.creator && !entity.adminRights) {
      const defaults = entity.defaultBannedRights as
        | (Api.ChatBannedRights & {
            sendPhotos?: boolean;
            sendVideos?: boolean;
            sendDocs?: boolean;
          })
        | undefined;
      if (defaults?.sendMessages) {
        return {
          canSendMessages: false,
          canSendPhotos: false,
          canSendVideos: false,
          canSendFiles: false,
          canSendMedia: false,
          needsJoin: false,
          isRestricted: true,
          restrictionReason: 'Администраторы запретили отправку сообщений',
        };
      }
      const sendMediaBanned = Boolean(defaults?.sendMedia);
      const sendPhotosBanned = Boolean(sendMediaBanned || defaults?.sendPhotos);
      const sendVideosBanned = Boolean(sendMediaBanned || defaults?.sendVideos);
      const sendDocsBanned = Boolean(sendMediaBanned || defaults?.sendDocs);
      return {
        canSendMessages: true,
        canSendPhotos: !sendPhotosBanned,
        canSendVideos: !sendVideosBanned,
        canSendFiles: !sendDocsBanned,
        canSendMedia: !sendPhotosBanned || !sendVideosBanned || !sendDocsBanned,
        needsJoin: false,
        isRestricted: sendPhotosBanned || sendVideosBanned || sendDocsBanned,
      };
    }
  }

  return {
    canSendMessages: true,
    canSendPhotos: true,
    canSendVideos: true,
    canSendFiles: true,
    canSendMedia: true,
    needsJoin: false,
    isRestricted: false,
  };
}

export function formatCommentsButtonLabel(count: number): string {
  const safe = Math.max(0, Math.floor(count || 0));
  if (safe === 0) return 'Прокомментировать';
  if (safe >= 1000) return `${formatCompactCount(safe)} комментариев`;
  const mod100 = safe % 100;
  const mod10 = safe % 10;
  if (mod100 >= 11 && mod100 <= 19) return `${safe} комментариев`;
  if (mod10 === 1) return `${safe} комментарий`;
  if (mod10 >= 2 && mod10 <= 4) return `${safe} комментария`;
  return `${safe} комментариев`;
}

export function humanizeCommentError(err: unknown): ParsedCommentError {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : String(err ?? '');
  const upper = raw.toUpperCase();

  if (upper.includes('CHAT_SEND_PHOTOS_FORBIDDEN')) {
    return {
      message: 'В этой группе обсуждения запрещено отправлять фото',
      disablePhotos: true,
    };
  }
  if (upper.includes('CHAT_SEND_VIDEOS_FORBIDDEN')) {
    return {
      message: 'В этой группе обсуждения запрещено отправлять видео',
      disableVideos: true,
    };
  }
  if (upper.includes('CHAT_SEND_DOCS_FORBIDDEN')) {
    return {
      message: 'В этой группе обсуждения запрещено отправлять файлы',
      disableFiles: true,
    };
  }
  if (upper.includes('CHAT_SEND_MEDIA_FORBIDDEN')) {
    return {
      message: 'В этой группе обсуждения запрещено отправлять медиафайлы',
      disableMedia: true,
      disablePhotos: true,
      disableVideos: true,
      disableFiles: true,
    };
  }
  if (upper.includes('CHAT_GUEST_SEND_FORBIDDEN')) {
    return {
      message: 'Вступите в группу обсуждения, чтобы отправлять комментарии',
      disableWrite: true,
      needsJoin: true,
    };
  }
  if (
    upper.includes('CHAT_WRITE_FORBIDDEN') ||
    upper.includes('USER_BANNED_IN_CHANNEL') ||
    upper.includes('CHAT_RESTRICTED')
  ) {
    return {
      message: 'Администраторы ограничили отправку комментариев в этой группе',
      disableWrite: true,
    };
  }
  if (upper.includes('ALLOW_PAYMENT_REQUIRED')) {
    return {
      message: 'В этом канале комментарии доступны только за Telegram Stars',
      disableWrite: true,
    };
  }
  const slowMatch = upper.match(/SLOWMODE_WAIT_(\d+)/);
  if (slowMatch) {
    return {
      message: `Медленный режим: подождите ${slowMatch[1]} сек. перед следующим комментарием`,
    };
  }
  if (upper.includes('MSG_ID_INVALID')) {
    return {
      message: 'Комментарии для этого поста отключены или пост удалён',
      disableWrite: true,
    };
  }
  if (upper.includes('CHANNEL_PRIVATE')) {
    return {
      message: 'Группа обсуждения закрыта или недоступна',
      disableWrite: true,
    };
  }
  return {
    message: raw || 'Не удалось выполнить действие с комментариями',
  };
}

function makeRandomId() {
  const high = Math.floor(Math.random() * 0x7fffffff);
  const low = Math.floor(Math.random() * 0xffffffff);
  return bigInt(high).shiftLeft(32).or(bigInt(low));
}

function withRpcTimeout<T>(
  promise: Promise<T>,
  ms = 12_000,
  label = 'TIMEOUT'
): Promise<T> {
  let timerId: number | null = null;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timerId = window.setTimeout(() => reject(new Error(label)), ms);
    }),
  ]).finally(() => {
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
  });
}

async function resolveInputPeer(
  client: TelegramClient,
  chatId: string
): Promise<Api.TypeInputPeer> {
  const cachedPeer = telegramService.resolvePeer(chatId);
  if (cachedPeer) {
    try {
      return await client.getInputEntity(
        cachedPeer as Parameters<TelegramClient['getInputEntity']>[0]
      );
    } catch {
      // fall through to numeric lookup
    }
  }
  const trimmed = chatId.trim();
  const arg: unknown = /^-?\d+$/.test(trimmed) ? bigInt(trimmed) : trimmed;
  return client.getInputEntity(
    arg as Parameters<TelegramClient['getInputEntity']>[0]
  );
}

function extractMessagesFromResult(
  rawMessages: unknown[] | undefined,
  chatId: string
): ChatMessage[] {
  if (!Array.isArray(rawMessages)) return [];
  const mapped: ChatMessage[] = [];
  for (const raw of rawMessages) {
    if (!raw || typeof raw !== 'object') continue;
    const isMsg =
      raw instanceof Api.Message ||
      (raw as { className?: string }).className === 'Message';
    if (!isMsg) continue;
    const msg = telegramService.mapRawMessageForDiscussion(
      raw as Api.Message,
      chatId
    );
    if (msg) mapped.push(msg);
  }
  return mapped;
}

export async function openDiscussionThread(
  channelChatId: string,
  channelPostMsgId: number,
  initialLimit = 35
): Promise<DiscussionThread> {
  const connected = await telegramService.ensureConnected();
  const client = telegramService.getRawClient();
  if (!client || !connected) {
    throw new Error('Нет подключения к серверу Telegram');
  }

  const channelPeer = await resolveInputPeer(client, channelChatId);
  const discRes = await withRpcTimeout(
    client.invoke(
      new Api.messages.GetDiscussionMessage({
        peer: channelPeer,
        msgId: channelPostMsgId,
      })
    ),
    15_000,
    'Таймаут загрузки обсуждения'
  );

  registerApiEntities(discRes.users, discRes.chats);

  const rootRaw = Array.isArray(discRes.messages) ? discRes.messages[0] : undefined;
  const rootMsgId =
    rootRaw && typeof (rootRaw as { id?: unknown }).id === 'number'
      ? (rootRaw as { id: number }).id
      : 0;
  if (!rootMsgId) {
    throw new Error('Комментарии для этого поста недоступны');
  }

  let discussionEntity: Api.Channel | Api.Chat | null = null;
  if (Array.isArray(discRes.chats)) {
    const rootPeerId = (
      rootRaw as {
        peerId?: {
          channelId?: { toString?: () => string };
          chatId?: { toString?: () => string };
        };
      }
    )?.peerId;
    const targetRawId =
      rootPeerId?.channelId?.toString?.() ??
      rootPeerId?.chatId?.toString?.() ??
      '';
    for (const c of discRes.chats) {
      if (!(c instanceof Api.Channel) && !(c instanceof Api.Chat)) continue;
      if (targetRawId && c.id?.toString?.() === targetRawId) {
        discussionEntity = c;
        break;
      }
      if (!discussionEntity) discussionEntity = c;
    }
  }

  const discussionChatId = discussionEntity
    ? getEntityChatId(discussionEntity)
    : channelChatId;
  const discussionTitle =
    (discussionEntity as { title?: string } | null)?.title?.trim() ||
    'Комментарии';

  let discussionPeer: Api.TypeInputPeer;
  const discIsMin = Boolean(
    discussionEntity && (discussionEntity as { min?: boolean }).min
  );
  if (
    discussionEntity instanceof Api.Channel &&
    discussionEntity.accessHash &&
    !discIsMin
  ) {
    discussionPeer = new Api.InputPeerChannel({
      channelId: discussionEntity.id,
      accessHash: discussionEntity.accessHash,
    });
  } else if (discussionEntity instanceof Api.Chat) {
    discussionPeer = new Api.InputPeerChat({ chatId: discussionEntity.id });
  } else if (discussionEntity) {
    try {
      discussionPeer = await client.getInputEntity(discussionEntity);
    } catch {
      discussionPeer = await resolveInputPeer(client, discussionChatId);
    }
  } else {
    discussionPeer = await resolveInputPeer(client, discussionChatId);
  }

  const postMapped =
    rootRaw &&
    (rootRaw instanceof Api.Message ||
      (rootRaw as { className?: string }).className === 'Message')
      ? telegramService.mapRawMessageForDiscussion(
          rootRaw as Api.Message,
          discussionChatId
        )
      : null;

  const repliesRes = await withRpcTimeout(
    client.invoke(
      new Api.messages.GetReplies({
        peer: discussionPeer,
        msgId: rootMsgId,
        offsetId: 0,
        offsetDate: 0,
        addOffset: 0,
        limit: initialLimit,
        maxId: 0,
        minId: 0,
        hash: bigInt(0),
      })
    ),
    15_000,
    'Таймаут загрузки комментариев'
  );

  const resObj = repliesRes as {
    messages?: unknown[];
    users?: unknown[];
    chats?: unknown[];
    count?: number;
  };
  registerApiEntities(resObj.users, resObj.chats);

  // Обновляем сущность группы обсуждения, если GetReplies вернул более свежие права
  if (Array.isArray(resObj.chats) && discussionEntity) {
    const targetId = discussionEntity.id?.toString?.();
    for (const c of resObj.chats) {
      if (
        (c instanceof Api.Channel || c instanceof Api.Chat) &&
        c.id?.toString?.() === targetId
      ) {
        discussionEntity = c;
        break;
      }
    }
  }

  const comments = extractMessagesFromResult(resObj.messages, discussionChatId)
    .filter((m) => m.id !== rootMsgId)
    .sort((a, b) => a.id - b.id);

  const totalCount =
    typeof resObj.count === 'number' && Number.isFinite(resObj.count)
      ? Math.max(resObj.count, comments.length)
      : comments.length;

  return {
    channelChatId,
    channelPostMsgId,
    discussionChatId,
    discussionPeer,
    discussionEntity,
    discussionTitle,
    rootMessageId: rootMsgId,
    postMessage: postMapped,
    messages: comments,
    totalCount,
    hasMoreOlder: comments.length < totalCount && comments.length >= initialLimit,
    permissions: checkDiscussionPermissions(discussionEntity),
  };
}

export async function loadMoreDiscussionReplies(
  thread: DiscussionThread,
  offsetId: number,
  limit = 40
): Promise<{ messages: ChatMessage[]; hasMoreOlder: boolean; totalCount: number }> {
  const client = telegramService.getRawClient();
  if (!client) throw new Error('Клиент не подключён');

  const repliesRes = await client.invoke(
    new Api.messages.GetReplies({
      peer: thread.discussionPeer,
      msgId: thread.rootMessageId,
      offsetId,
      offsetDate: 0,
      addOffset: 0,
      limit,
      maxId: 0,
      minId: 0,
      hash: bigInt(0),
    })
  );

  const resObj = repliesRes as {
    messages?: unknown[];
    users?: unknown[];
    chats?: unknown[];
    count?: number;
  };
  registerApiEntities(resObj.users, resObj.chats);

  const older = extractMessagesFromResult(resObj.messages, thread.discussionChatId)
    .filter((m) => m.id !== thread.rootMessageId && m.id < offsetId)
    .sort((a, b) => a.id - b.id);

  const totalCount =
    typeof resObj.count === 'number' && Number.isFinite(resObj.count)
      ? resObj.count
      : thread.totalCount;

  return {
    messages: older,
    hasMoreOlder: older.length >= limit,
    totalCount,
  };
}

export async function refreshDiscussionLatest(
  thread: DiscussionThread,
  limit = 40
): Promise<{ messages: ChatMessage[]; totalCount: number; permissions: DiscussionPermissions }> {
  const fresh = await openDiscussionThread(
    thread.channelChatId,
    thread.channelPostMsgId,
    limit
  );
  return {
    messages: fresh.messages,
    totalCount: fresh.totalCount,
    permissions: fresh.permissions,
  };
}

export async function joinDiscussionGroup(
  thread: DiscussionThread
): Promise<DiscussionPermissions> {
  const client = telegramService.getRawClient();
  if (!client) throw new Error('Клиент не подключён');
  if (!(thread.discussionEntity instanceof Api.Channel)) {
    return checkDiscussionPermissions(thread.discussionEntity);
  }
  const inputChannel = new Api.InputChannel({
    channelId: thread.discussionEntity.id,
    accessHash: thread.discussionEntity.accessHash ?? bigInt(0),
  });
  const res = await client.invoke(
    new Api.channels.JoinChannel({ channel: inputChannel })
  );
  const resObj = res as { chats?: unknown[]; users?: unknown[] };
  registerApiEntities(resObj.users, resObj.chats);
  const updatedEntity = Array.isArray(resObj.chats)
    ? resObj.chats.find(
        (c): c is Api.Channel =>
          c instanceof Api.Channel &&
          c.id?.toString?.() === thread.discussionEntity?.id?.toString?.()
      ) ?? null
    : null;
  if (updatedEntity) {
    return checkDiscussionPermissions(updatedEntity);
  }
  return {
    ...thread.permissions,
    canSendMessages: true,
    canSendPhotos: true,
    canSendVideos: true,
    canSendFiles: true,
    canSendMedia: true,
    needsJoin: false,
    isRestricted: false,
    restrictionReason: undefined,
  };
}

export async function sendCommentText(
  thread: DiscussionThread,
  text: string,
  replyToCommentId?: number
): Promise<ChatMessage | null> {
  const client = telegramService.getRawClient();
  if (!client) throw new Error('Клиент не подключён');
  const trimmed = text.trim();
  if (!trimmed) return null;

  const targetReplyId =
    replyToCommentId && replyToCommentId > 0
      ? replyToCommentId
      : thread.rootMessageId;
  const topMsgId =
    targetReplyId !== thread.rootMessageId ? thread.rootMessageId : undefined;

  const res = await client.invoke(
    new Api.messages.SendMessage({
      peer: thread.discussionPeer,
      message: trimmed,
      randomId: makeRandomId(),
      replyTo: new Api.InputReplyToMessage({
        replyToMsgId: targetReplyId,
        ...(topMsgId ? { topMsgId } : {}),
      }),
    })
  );

  // Extract the sent Api.Message from Updates
  const updatesObj = res as {
    updates?: Array<{ className?: string; message?: unknown }>;
    users?: unknown[];
    chats?: unknown[];
    id?: number;
    date?: number;
  };
  registerApiEntities(updatesObj.users, updatesObj.chats);

  if (Array.isArray(updatesObj.updates)) {
    for (const u of updatesObj.updates) {
      if (
        (u.className === 'UpdateNewChannelMessage' ||
          u.className === 'UpdateNewMessage') &&
        u.message &&
        typeof u.message === 'object'
      ) {
        const mapped = telegramService.mapRawMessageForDiscussion(
          u.message as Api.Message,
          thread.discussionChatId
        );
        if (mapped) {
          if (
            replyToCommentId &&
            replyToCommentId !== thread.rootMessageId &&
            !mapped.replyToMsgId
          ) {
            return { ...mapped, replyToMsgId: replyToCommentId };
          }
          return mapped;
        }
      }
    }
  }

  const myProfile = telegramService.getCachedMe();
  return {
    id: typeof updatesObj.id === 'number' ? updatesObj.id : Date.now(),
    chatId: thread.discussionChatId,
    text: trimmed,
    date:
      typeof updatesObj.date === 'number'
        ? updatesObj.date
        : Math.floor(Date.now() / 1000),
    out: true,
    senderId: myProfile?.id,
    senderName: myProfile
      ? [myProfile.firstName, myProfile.lastName].filter(Boolean).join(' ')
      : 'Вы',
    replyToMsgId:
      replyToCommentId && replyToCommentId !== thread.rootMessageId
        ? replyToCommentId
        : undefined,
    isRead: true,
  };
}

export async function sendCommentMedia(
  thread: DiscussionThread,
  file: File,
  kind: 'photo' | 'video' | 'file',
  caption = '',
  replyToCommentId?: number,
  onProgress?: (progress: number) => void
): Promise<ChatMessage | null> {
  const client = telegramService.getRawClient();
  if (!client) throw new Error('Клиент не подключён');

  const arrayBuffer = await file.arrayBuffer();
  const ext = file.name.includes('.') ? file.name.split('.').pop() || 'bin' : kind === 'photo' ? 'jpg' : kind === 'video' ? 'mp4' : 'bin';
  const safeName = file.name || `comment_${Date.now()}.${ext}`;
  const customFile = new CustomFile(safeName, arrayBuffer.byteLength, '', Buffer.from(arrayBuffer));

  const replyId =
    replyToCommentId && replyToCommentId > 0
      ? replyToCommentId
      : thread.rootMessageId;

  const sent = await client.sendFile(thread.discussionPeer, {
    file: customFile,
    caption: caption.trim(),
    forceDocument: kind === 'file',
    supportsStreaming: kind === 'video' ? true : undefined,
    replyTo: replyId,
    progressCallback: (progress: number) => {
      if (onProgress) {
        onProgress(Math.min(100, Math.max(0, Math.round(progress * 100))));
      }
    },
  });

  if (sent && typeof sent === 'object') {
    const mapped = telegramService.mapRawMessageForDiscussion(
      sent as unknown as Api.Message,
      thread.discussionChatId
    );
    if (mapped) {
      if (
        replyToCommentId &&
        replyToCommentId !== thread.rootMessageId &&
        !mapped.replyToMsgId
      ) {
        return { ...mapped, replyToMsgId: replyToCommentId };
      }
      return mapped;
    }
  }
  return null;
}
