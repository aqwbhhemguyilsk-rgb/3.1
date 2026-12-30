import bigInt from 'big-integer';
import {Api} from 'teleproto';
import type {
  ChatMessage,
  InlineBotEntity,
  InlineBotResultItem,
  InlineBotResultsResponse,
  InlineBotSwitchPm,
} from '../types/telegram';
import {parseReplyMarkup, telegramService} from './telegramClient';

const INLINE_QUERY_RE = /^@([a-zA-Z0-9_]{3,32})\s+([\s\S]*)$/;

const BOT_CACHE_TTL_OK_MS = 10 * 60_000;
const BOT_CACHE_TTL_MISS_MS = 60_000;
const THUMB_CACHE_LIMIT = 220;

interface CachedBotEntry {
  bot: InlineBotEntity | null;
  expiresAt: number;
}

const resolvedBotCache = new Map<string, CachedBotEntry>();
const inlineResultsCache = new Map<
  string,
  {data: InlineBotResultsResponse; expiresAt: number}
>();
const RESULTS_CACHE_TTL_MS = 20_000;
const thumbUrlCache = new Map<string, string | null>();
const inFlightThumbs = new Map<string, Promise<string | null>>();

function trimThumbCache(): void {
  while (thumbUrlCache.size > THUMB_CACHE_LIMIT) {
    const oldestKey = thumbUrlCache.keys().next().value;
    if (oldestKey === undefined) break;
    const val = thumbUrlCache.get(oldestKey);
    thumbUrlCache.delete(oldestKey);
    if (val && val.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(val);
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Checks whether the composer text matches `@username <query>` (including trailing space with empty query).
 */
export function parseInlineBotQuery(
  text: string
): {username: string; query: string} | null {
  if (!text || text[0] !== '@') return null;
  const match = INLINE_QUERY_RE.exec(text);
  if (!match) return null;
  return {
    username: match[1],
    query: match[2] ?? '',
  };
}

function getSafeExternalImageUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Resolves a Telegram @username and verifies that it is a bot with inline mode enabled.
 */
export async function resolveInlineBot(
  username: string
): Promise<InlineBotEntity | null> {
  const clean = username.trim().replace(/^@+/, '');
  if (!/^[a-zA-Z0-9_]{3,32}$/.test(clean)) return null;
  const key = clean.toLowerCase();

  const cached = resolvedBotCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.bot;
  }

  const client = telegramService.getRawClient();
  if (!client) return null;

  try {
    await telegramService.ensureConnected();
    const resolved = await client.invoke(
      new Api.contacts.ResolveUsername({username: clean})
    );
    const user = (resolved.users ?? []).find(
      (u): u is Api.User => u instanceof Api.User && Boolean(u.bot)
    );
    if (!user) {
      resolvedBotCache.set(key, {
        bot: null,
        expiresAt: Date.now() + BOT_CACHE_TTL_MISS_MS,
      });
      return null;
    }

    // Inline mode is enabled when botInlinePlaceholder is present (even if empty string)
    const placeholder = (user as {botInlinePlaceholder?: string | null})
      .botInlinePlaceholder;
    if (placeholder === undefined || placeholder === null) {
      resolvedBotCache.set(key, {
        bot: null,
        expiresAt: Date.now() + BOT_CACHE_TTL_MISS_MS,
      });
      return null;
    }

    const entity: InlineBotEntity = {
      id: user.id.toString(),
      username: user.username || clean,
      firstName: user.firstName || user.username || clean,
      placeholder: placeholder || undefined,
      rawUser: user,
    };

    resolvedBotCache.set(key, {
      bot: entity,
      expiresAt: Date.now() + BOT_CACHE_TTL_OK_MS,
    });
    return entity;
  } catch {
    resolvedBotCache.set(key, {
      bot: null,
      expiresAt: Date.now() + 15_000,
    });
    return null;
  }
}

/**
 * Fetches inline bot results via MTProto messages.getInlineBotResults.
 */
export async function getInlineBotResults(
  bot: InlineBotEntity,
  chatId: string,
  query: string,
  offset = ''
): Promise<InlineBotResultsResponse | null> {
  const resultsCacheKey = `${chatId}:${bot.id}:${query}:${offset}`;
  if (!offset) {
    const cachedRes = inlineResultsCache.get(resultsCacheKey);
    if (cachedRes && cachedRes.expiresAt > Date.now()) {
      return cachedRes.data;
    }
  }

  const client = telegramService.getRawClient();
  if (!client) return null;

  try {
    if (!client.connected) {
      await telegramService.ensureConnected();
    }

    const rawBotUser = bot.rawUser instanceof Api.User ? bot.rawUser : null;
    const botInputUser: Api.TypeInputUser =
      rawBotUser && rawBotUser.accessHash
        ? new Api.InputUser({
            userId: rawBotUser.id,
            accessHash: rawBotUser.accessHash,
          })
        : ((await client.getInputEntity(bot.rawUser as never)) as unknown as Api.TypeInputUser);

    let peerInput: Api.TypeInputPeer;
    const rawPeer = telegramService.resolvePeer(chatId);
    if (rawPeer) {
      peerInput = await client.getInputEntity(rawPeer as never);
    } else if (/^-?\d+$/.test(chatId)) {
      peerInput = await client.getInputEntity(bigInt(chatId) as never);
    } else {
      peerInput = new Api.InputPeerSelf();
    }

    const res = await client.invoke(
      new Api.messages.GetInlineBotResults({
        bot: botInputUser,
        peer: peerInput,
        query: query ?? '',
        offset: offset ?? '',
      })
    );

    const switchPm: InlineBotSwitchPm | undefined = res.switchPm
      ? {
          text: res.switchPm.text || 'Перейти к боту',
          startParam: res.switchPm.startParam || '',
        }
      : undefined;

    const results: InlineBotResultItem[] = [];
    for (const raw of res.results ?? []) {
      if (raw instanceof Api.BotInlineMediaResult) {
        results.push({
          id: raw.id,
          type: raw.type || 'photo',
          title: raw.title || undefined,
          description: raw.description || undefined,
          isMediaResult: true,
          rawPhoto: raw.photo,
          rawDocument: raw.document,
          rawResult: raw,
        });
      } else if (raw instanceof Api.BotInlineResult) {
        const mime =
          (raw.thumb as {mimeType?: string} | undefined)?.mimeType ||
          (raw.content as {mimeType?: string} | undefined)?.mimeType;
        results.push({
          id: raw.id,
          type: raw.type || 'article',
          title: raw.title || undefined,
          description: raw.description || undefined,
          url: raw.url || undefined,
          mimeType: mime,
          isMediaResult: false,
          rawThumb: raw.thumb,
          rawContent: raw.content,
          rawResult: raw,
        });
      }
    }

    const payload: InlineBotResultsResponse = {
      queryId: res.queryId.toString(),
      nextOffset: res.nextOffset || undefined,
      gallery: Boolean(res.gallery),
      switchPm,
      results,
    };
    if (!offset) {
      if (inlineResultsCache.size > 60) {
        const oldest = inlineResultsCache.keys().next().value;
        if (oldest !== undefined) inlineResultsCache.delete(oldest);
      }
      inlineResultsCache.set(resultsCacheKey, {
        data: payload,
        expiresAt: Date.now() + RESULTS_CACHE_TTL_MS,
      });
    }
    return payload;
  } catch {
    return null;
  }
}

/**
 * Builds an instant local optimistic ChatMessage for Optimistic UI (0 ms delay)
 * without downloading any external thumbnail or content before RPC send.
 */
export function buildOptimisticInlineMessage(
  chatId: string,
  item: InlineBotResultItem,
  bot: InlineBotEntity,
  options?: {
    tempId?: number;
    senderId?: string;
    replyToMsgId?: number;
  }
): ChatMessage {
  const tempId = options?.tempId ?? -Math.floor(Date.now() % 1_000_000_000);
  const rawResult = item.rawResult as
    | {sendMessage?: {message?: string; replyMarkup?: unknown}}
    | undefined;
  const rawSendMsg = rawResult?.sendMessage;
  const text =
    rawSendMsg instanceof Api.BotInlineMessageText
      ? rawSendMsg.message || ''
      : (typeof rawSendMsg?.message === 'string' && rawSendMsg.message) ||
        item.title ||
        item.description ||
        '';
  const replyMarkup = rawSendMsg?.replyMarkup
    ? parseReplyMarkup(rawSendMsg.replyMarkup)
    : undefined;
  const cachedThumb = getCachedInlineThumbUrl(item);

  return {
    id: tempId,
    chatId,
    text,
    date: Math.floor(Date.now() / 1000),
    out: true,
    senderId: options?.senderId,
    replyToMsgId: options?.replyToMsgId,
    isRead: false,
    replyMarkup,
    viaBotId: bot.id,
    viaBotUsername: bot.username,
    viaBotName: bot.firstName,
    ...(cachedThumb && !item.rawDocument
      ? {localPreviewUrl: cachedThumb}
      : {}),
  };
}

/**
 * Sends a chosen inline bot result via MTProto messages.sendInlineBotResult.
 */
export async function sendInlineBotResult(
  chatId: string,
  queryId: string,
  resultId: string,
  options?: {replyToMsgId?: number; clearDraft?: boolean}
): Promise<unknown> {
  const client = telegramService.getRawClient();
  if (!client) {
    throw new Error('Нет подключения к Telegram');
  }
  if (!client.connected) {
    await telegramService.ensureConnected();
  }

  let peerInput: Api.TypeInputPeer;
  const rawPeer = telegramService.resolvePeer(chatId);
  if (rawPeer) {
    peerInput = await client.getInputEntity(rawPeer as never);
  } else if (/^-?\d+$/.test(chatId)) {
    peerInput = await client.getInputEntity(bigInt(chatId) as never);
  } else {
    throw new Error('Чат не найден');
  }

  const randBytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(randBytes);
  } else {
    for (let i = 0; i < 8; i++) randBytes[i] = Math.floor(Math.random() * 256);
  }
  // Keep positive signed int64
  randBytes[0] &= 0x7f;
  let randomId = bigInt(0);
  for (let i = 0; i < 8; i++) {
    randomId = randomId.shiftLeft(8).or(randBytes[i]);
  }
  if (randomId.isZero()) {
    randomId = bigInt(Date.now());
  }

  const replyTo =
    options?.replyToMsgId && options.replyToMsgId > 0
      ? new Api.InputReplyToMessage({replyToMsgId: options.replyToMsgId})
      : undefined;

  return client.invoke(
    new Api.messages.SendInlineBotResult({
      peer: peerInput,
      replyTo,
      randomId,
      queryId: bigInt(queryId),
      id: resultId,
      clearDraft: options?.clearDraft ?? true,
    })
  );
}

/**
 * Starts a bot DM with a deep-link start parameter (used by `switch_pm`).
 */
export async function startInlineBotPm(
  bot: InlineBotEntity,
  startParam: string
): Promise<boolean> {
  const client = telegramService.getRawClient();
  if (!client) return false;
  try {
    await telegramService.ensureConnected();
    const rawBotUser = bot.rawUser instanceof Api.User ? bot.rawUser : null;
    const botInput = await client.getInputEntity(bot.rawUser as never);
    const botInputUser: Api.TypeInputUser =
      rawBotUser && rawBotUser.accessHash
        ? new Api.InputUser({
            userId: rawBotUser.id,
            accessHash: rawBotUser.accessHash,
          })
        : (botInput as unknown as Api.TypeInputUser);
    const trimmedParam = (startParam || '').trim();
    if (trimmedParam) {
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
      await client.invoke(
        new Api.messages.StartBot({
          bot: botInputUser,
          peer: botInput,
          randomId: randomId.isZero() ? bigInt(Date.now()) : randomId,
          startParam: trimmedParam,
        })
      );
      return true;
    }
    await client.sendMessage(botInput as never, {message: '/start'});
    return true;
  } catch {
    try {
      const fallbackText = startParam.trim() ? `/start ${startParam.trim()}` : '/start';
      await telegramService.sendMessage(bot.id, fallbackText);
      return true;
    } catch {
      return false;
    }
  }
}

function getThumbCacheKey(item: InlineBotResultItem): string {
  const rawThumb = item.rawThumb as {url?: string} | undefined;
  if (rawThumb?.url) return `web:${rawThumb.url}`;
  const rawContent = item.rawContent as {url?: string} | undefined;
  if (rawContent?.url) return `web:${rawContent.url}`;
  const rawPhoto = item.rawPhoto as {id?: {toString: () => string}} | undefined;
  if (rawPhoto?.id) return `photo:${rawPhoto.id.toString()}`;
  const rawDoc = item.rawDocument as {id?: {toString: () => string}} | undefined;
  if (rawDoc?.id) return `doc:${rawDoc.id.toString()}`;
  return `res:${item.id}`;
}

export function getCachedInlineThumbUrl(item: InlineBotResultItem): string | null | undefined {
  return thumbUrlCache.get(getThumbCacheKey(item));
}

async function fetchWebDocumentUrl(webDoc: unknown): Promise<string | null> {
  if (!webDoc) return null;
  if (webDoc instanceof Api.WebDocumentNoProxy) {
    return getSafeExternalImageUrl(webDoc.url);
  }
  if (webDoc instanceof Api.WebDocument) {
    const client = telegramService.getRawClient();
    if (!client) return getSafeExternalImageUrl(webDoc.url);
    try {
      await telegramService.ensureConnected();
      const res = await client.invoke(
        new Api.upload.GetWebFile({
          location: new Api.InputWebFileLocation({
            url: webDoc.url,
            accessHash: webDoc.accessHash,
          }),
          offset: 0,
          limit: 512 * 1024,
        })
      );
      if (res?.bytes && res.bytes.length > 0) {
        const mime =
          (webDoc.mimeType && webDoc.mimeType.startsWith('image/')
            ? webDoc.mimeType
            : 'image/jpeg');
        const copy = new Uint8Array(res.bytes.length);
        copy.set(res.bytes);
        return URL.createObjectURL(new Blob([copy], {type: mime}));
      }
    } catch {
      return getSafeExternalImageUrl(webDoc.url);
    }
  }
  return null;
}

/**
 * Loads preview image for an inline bot result (supports WebDocument, WebDocumentNoProxy, Photo, Document).
 */
export async function loadInlineResultThumbUrl(
  item: InlineBotResultItem
): Promise<string | null> {
  const key = getThumbCacheKey(item);
  if (thumbUrlCache.has(key)) {
    return thumbUrlCache.get(key) ?? null;
  }
  const existing = inFlightThumbs.get(key);
  if (existing) return existing;

  const task = (async (): Promise<string | null> => {
    try {
      let url: string | null = null;

      if (item.rawThumb) {
        url = await fetchWebDocumentUrl(item.rawThumb);
      }

      if (!url && item.rawContent) {
        const mime = (item.rawContent as {mimeType?: string}).mimeType || '';
        if (mime.startsWith('image/')) {
          url = await fetchWebDocumentUrl(item.rawContent);
        }
      }

      const client = telegramService.getRawClient();
      if (!url && client && item.rawPhoto instanceof Api.Photo) {
        try {
          const mediaPhoto = new Api.MessageMediaPhoto({photo: item.rawPhoto});
          const buf = await client.downloadMedia(mediaPhoto, {thumb: 0});
          if (buf instanceof Uint8Array && buf.length > 0) {
            const copy = new Uint8Array(buf.length);
            copy.set(buf);
            url = URL.createObjectURL(new Blob([copy], {type: 'image/jpeg'}));
          }
        } catch {
          // ignore
        }
      }

      if (!url && client && item.rawDocument instanceof Api.Document) {
        try {
          const doc = item.rawDocument;
          const hasThumbs = Array.isArray(doc.thumbs) && doc.thumbs.length > 0;
          if (hasThumbs) {
            const mediaDoc = new Api.MessageMediaDocument({document: doc});
            const buf = await client.downloadMedia(mediaDoc, {thumb: 0});
            if (buf instanceof Uint8Array && buf.length > 0) {
              const copy = new Uint8Array(buf.length);
              copy.set(buf);
              url = URL.createObjectURL(new Blob([copy], {type: 'image/jpeg'}));
            }
          }
        } catch {
          // ignore
        }
      }

      thumbUrlCache.set(key, url);
      trimThumbCache();
      return url;
    } catch {
      thumbUrlCache.set(key, null);
      trimThumbCache();
      return null;
    } finally {
      inFlightThumbs.delete(key);
    }
  })();

  inFlightThumbs.set(key, task);
  return task;
}

const botUsernameCache = new Map<string, string | null>();

/**
 * Fallback lookup when a message arrives with viaBotId before the bot entity was in entityMap.
 */
export async function resolveBotUsernameById(botId: string): Promise<string | null> {
  const clean = botId.trim();
  if (!clean) return null;
  if (botUsernameCache.has(clean)) {
    return botUsernameCache.get(clean) ?? null;
  }
  const client = telegramService.getRawClient();
  if (!client) return null;
  try {
    const entity = await client.getEntity(bigInt(clean) as never);
    if (entity instanceof Api.User && entity.username) {
      botUsernameCache.set(clean, entity.username);
      return entity.username;
    }
  } catch {
    // ignore
  }
  botUsernameCache.set(clean, null);
  return null;
}
