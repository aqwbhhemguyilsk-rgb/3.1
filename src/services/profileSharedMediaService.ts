import {Api, TelegramClient} from 'teleproto';
import bigInt from 'big-integer';
import {formatBytes} from './androidMediaCache';
import {enqueueWsDownload} from './wsDownloadQueue';
import {telegramService} from './telegramClient';

export type ProfileMediaTab = 'gifts' | 'media' | 'saved' | 'files' | 'links' | 'voice' | 'gifs';

export interface SharedMediaItem {
  id: number;
  chatId: string;
  date: number; // unix seconds
  kind: 'photo' | 'video' | 'file' | 'link' | 'voice' | 'round' | 'text';
  text?: string;
  caption?: string;
  duration?: number; // seconds
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  url?: string;
  linkTitle?: string;
  linkDomain?: string;
  rawMessage: Api.Message;
}

export interface SharedMediaPageResult {
  items: SharedMediaItem[];
  hasMore: boolean;
  nextOffsetId: number;
}

const thumbUrlCache = new Map<string, string>();
const inFlightThumbs = new Map<string, Promise<string | null>>();
const failedThumbRetryAt = new Map<string, number>();
const fullMediaUrlCache = new Map<string, string>();
const inFlightFull = new Map<string, Promise<{url: string; blob: Blob} | null>>();
const avatarMiniCache = new Map<string, string>();
const inFlightMiniAvatars = new Map<string, Promise<string | null>>();
const PAGE_SIZE = 30;
const THUMB_RETRY_COOLDOWN_MS = 2500;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: number | undefined;
  return new Promise<T>((resolve, reject) => {
    timer = window.setTimeout(() => reject(new Error('MEDIA_TIMEOUT')), ms);
    promise.then(
      (val) => {
        if (timer !== undefined) window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        if (timer !== undefined) window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function resolveInputPeerSafe(
  client: TelegramClient,
  chatId: string
): Promise<Api.TypeInputPeer> {
  const trimmed = chatId.trim();
  const candidates: unknown[] = [telegramService.resolvePeer(trimmed)];
  if (/^-?\d+$/.test(trimmed)) {
    candidates.push(bigInt(trimmed));
  }
  candidates.push(trimmed);

  let lastErr: unknown;
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      return await client.getInputEntity(
        candidate as Parameters<TelegramClient['getInputEntity']>[0]
      );
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr ?? new Error('Не удалось определить чат');
}

function getDownloadableThumbSizes(
  rawSizes: unknown[] | undefined
): Array<Api.TypePhotoSize> {
  if (!Array.isArray(rawSizes) || rawSizes.length === 0) return [];
  const candidates = rawSizes.filter((s): s is Api.TypePhotoSize => {
    if (!s || typeof s !== 'object') return false;
    const cls = (s as {className?: string}).className;
    return (
      s instanceof Api.PhotoSize ||
      s instanceof Api.PhotoSizeProgressive ||
      s instanceof Api.PhotoCachedSize ||
      cls === 'PhotoSize' ||
      cls === 'PhotoSizeProgressive' ||
      cls === 'PhotoCachedSize'
    );
  });
  const rank = (t?: string): number => {
    switch (t) {
      case 'm':
        return 0;
      case 'x':
        return 1;
      case 'y':
        return 2;
      case 's':
        return 3;
      case 'w':
        return 4;
      default:
        return 5;
    }
  };
  return candidates.sort((a, b) => {
    const ta = (a as {type?: string}).type;
    const tb = (b as {type?: string}).type;
    return rank(ta) - rank(tb);
  });
}

function toBytes(raw: unknown): Uint8Array | null {
  if (!raw) return null;
  if (raw instanceof Uint8Array) return raw;
  if (typeof ArrayBuffer !== 'undefined' && raw instanceof ArrayBuffer) {
    return new Uint8Array(raw);
  }
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(raw)) {
    return new Uint8Array(raw);
  }
  return null;
}

function getMediaCacheKey(msg: Api.Message): string {
  const m = msg.media;
  if (m instanceof Api.MessageMediaPhoto && m.photo instanceof Api.Photo) {
    return `photo:${m.photo.id.toString()}`;
  }
  if (m instanceof Api.MessageMediaDocument && m.document instanceof Api.Document) {
    return `doc:${m.document.id.toString()}`;
  }
  return `msg:${msg.id}`;
}

export function formatMediaDuration(sec?: number): string {
  const total = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  return formatBytes(bytes);
}

function extractDomain(rawUrl: string): string {
  try {
    const u = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
    return u.hostname.replace(/^www\./i, '');
  } catch {
    return rawUrl.slice(0, 40);
  }
}

function extractFirstUrlFromMessage(msg: Api.Message): {
  url: string;
  title?: string;
  domain: string;
} | null {
  if (
    msg.media instanceof Api.MessageMediaWebPage &&
    msg.media.webpage instanceof Api.WebPage
  ) {
    const wp = msg.media.webpage;
    if (wp.url) {
      return {
        url: wp.url,
        title: wp.title || wp.siteName || undefined,
        domain: wp.displayUrl ? extractDomain(wp.displayUrl) : extractDomain(wp.url),
      };
    }
  }

  const text = msg.message || '';
  if (Array.isArray(msg.entities)) {
    for (const ent of msg.entities) {
      if (ent instanceof Api.MessageEntityTextUrl && ent.url) {
        const snippet = text.slice(ent.offset, ent.offset + ent.length).trim();
        return {
          url: ent.url,
          title: snippet || undefined,
          domain: extractDomain(ent.url),
        };
      }
      if (ent instanceof Api.MessageEntityUrl) {
        const raw = text.slice(ent.offset, ent.offset + ent.length).trim();
        if (raw) {
          const full = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
          return {
            url: full,
            title: undefined,
            domain: extractDomain(full),
          };
        }
      }
    }
  }

  const match = text.match(/((?:https?:\/\/|t\.me\/|www\.)[^\s<>"']+)/i);
  if (match?.[1]) {
    const clean = match[1].replace(/[.,;:!?)]+$/, '');
    const full = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
    return {
      url: full,
      title: undefined,
      domain: extractDomain(full),
    };
  }

  return null;
}

export function classifyMessageForTab(
  msg: Api.Message,
  chatId: string,
  tab: Exclude<ProfileMediaTab, 'gifts'>
): SharedMediaItem | null {
  if (!msg || typeof msg.id !== 'number') return null;
  const media = msg.media;

  if (tab === 'media') {
    if (media instanceof Api.MessageMediaPhoto && media.photo instanceof Api.Photo) {
      return {
        id: msg.id,
        chatId,
        date: msg.date || 0,
        kind: 'photo',
        caption: msg.message?.trim() || undefined,
        rawMessage: msg,
      };
    }
    if (media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document) {
      const doc = media.document;
      const mime = doc.mimeType || '';
      const videoAttr = doc.attributes?.find(
        (a): a is Api.DocumentAttributeVideo => a instanceof Api.DocumentAttributeVideo
      );
      if ((videoAttr && !videoAttr.roundMessage) || mime.startsWith('video/')) {
        if (videoAttr?.roundMessage) return null;
        return {
          id: msg.id,
          chatId,
          date: msg.date || 0,
          kind: 'video',
          caption: msg.message?.trim() || undefined,
          duration: typeof videoAttr?.duration === 'number' ? videoAttr.duration : undefined,
          mimeType: mime || 'video/mp4',
          fileSize:
            typeof doc.size === 'number'
              ? doc.size
              : typeof doc.size?.toJSNumber === 'function'
                ? doc.size.toJSNumber()
                : undefined,
          rawMessage: msg,
        };
      }
    }
    return null;
  }

  if (tab === 'gifs') {
    if (media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document) {
      const doc = media.document;
      const mime = doc.mimeType || '';
      const isAnimated = doc.attributes?.some((a) => a instanceof Api.DocumentAttributeAnimated);
      const videoAttr = doc.attributes?.find(
        (a): a is Api.DocumentAttributeVideo => a instanceof Api.DocumentAttributeVideo
      );
      if (isAnimated || mime === 'image/gif' || (mime.startsWith('video/') && videoAttr?.nosound)) {
        return {
          id: msg.id,
          chatId,
          date: msg.date || 0,
          kind: 'video',
          caption: msg.message?.trim() || undefined,
          duration: typeof videoAttr?.duration === 'number' ? videoAttr.duration : undefined,
          mimeType: mime || 'video/mp4',
          fileSize:
            typeof doc.size === 'number'
              ? doc.size
              : typeof doc.size?.toJSNumber === 'function'
                ? doc.size.toJSNumber()
                : undefined,
          rawMessage: msg,
        };
      }
    }
    return null;
  }

  if (tab === 'files') {
    if (media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document) {
      const doc = media.document;
      const fileNameAttr = doc.attributes?.find(
        (a): a is Api.DocumentAttributeFilename => a instanceof Api.DocumentAttributeFilename
      );
      const isSticker = doc.attributes?.some((a) => a instanceof Api.DocumentAttributeSticker);
      const isVoice = doc.attributes?.some(
        (a) => a instanceof Api.DocumentAttributeAudio && a.voice
      );
      const isRound = doc.attributes?.some(
        (a) => a instanceof Api.DocumentAttributeVideo && a.roundMessage
      );
      if (isSticker || isVoice || isRound) return null;
      return {
        id: msg.id,
        chatId,
        date: msg.date || 0,
        kind: 'file',
        fileName: fileNameAttr?.fileName || `document_${doc.id.toString()}`,
        fileSize:
          typeof doc.size === 'number'
            ? doc.size
            : typeof doc.size?.toJSNumber === 'function'
              ? doc.size.toJSNumber()
              : undefined,
        mimeType: doc.mimeType || 'application/octet-stream',
        caption: msg.message?.trim() || undefined,
        rawMessage: msg,
      };
    }
    return null;
  }

  if (tab === 'links') {
    const linkMeta = extractFirstUrlFromMessage(msg);
    if (!linkMeta) return null;
    return {
      id: msg.id,
      chatId,
      date: msg.date || 0,
      kind: 'link',
      url: linkMeta.url,
      linkTitle: linkMeta.title,
      linkDomain: linkMeta.domain,
      text: msg.message?.trim() || undefined,
      rawMessage: msg,
    };
  }

  if (tab === 'voice') {
    if (media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document) {
      const doc = media.document;
      const audioAttr = doc.attributes?.find(
        (a): a is Api.DocumentAttributeAudio => a instanceof Api.DocumentAttributeAudio
      );
      const videoAttr = doc.attributes?.find(
        (a): a is Api.DocumentAttributeVideo => a instanceof Api.DocumentAttributeVideo
      );
      if (audioAttr?.voice) {
        return {
          id: msg.id,
          chatId,
          date: msg.date || 0,
          kind: 'voice',
          duration: typeof audioAttr.duration === 'number' ? audioAttr.duration : 0,
          mimeType: doc.mimeType || 'audio/ogg',
          rawMessage: msg,
        };
      }
      if (videoAttr?.roundMessage) {
        return {
          id: msg.id,
          chatId,
          date: msg.date || 0,
          kind: 'round',
          duration: typeof videoAttr.duration === 'number' ? videoAttr.duration : 0,
          mimeType: doc.mimeType || 'video/mp4',
          rawMessage: msg,
        };
      }
    }
    return null;
  }

  // tab === 'saved'
  const linkMeta = extractFirstUrlFromMessage(msg);
  let kind: SharedMediaItem['kind'] = 'text';
  let duration: number | undefined;
  let fileName: string | undefined;
  let fileSize: number | undefined;
  let mimeType: string | undefined;

  if (media instanceof Api.MessageMediaPhoto) {
    kind = 'photo';
  } else if (media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document) {
    const doc = media.document;
    mimeType = doc.mimeType || undefined;
    fileSize =
      typeof doc.size === 'number'
        ? doc.size
        : typeof doc.size?.toJSNumber === 'function'
          ? doc.size.toJSNumber()
          : undefined;
    const videoAttr = doc.attributes?.find(
      (a): a is Api.DocumentAttributeVideo => a instanceof Api.DocumentAttributeVideo
    );
    const audioAttr = doc.attributes?.find(
      (a): a is Api.DocumentAttributeAudio => a instanceof Api.DocumentAttributeAudio
    );
    const fnAttr = doc.attributes?.find(
      (a): a is Api.DocumentAttributeFilename => a instanceof Api.DocumentAttributeFilename
    );
    if (videoAttr?.roundMessage) {
      kind = 'round';
      duration = videoAttr.duration;
    } else if (videoAttr) {
      kind = 'video';
      duration = videoAttr.duration;
    } else if (audioAttr?.voice) {
      kind = 'voice';
      duration = audioAttr.duration;
    } else {
      kind = 'file';
      fileName = fnAttr?.fileName || `document_${doc.id.toString()}`;
    }
  } else if (linkMeta) {
    kind = 'link';
  }

  return {
    id: msg.id,
    chatId,
    date: msg.date || 0,
    kind,
    text: msg.message?.trim() || undefined,
    caption: msg.message?.trim() || undefined,
    duration,
    fileName,
    fileSize,
    mimeType,
    url: linkMeta?.url,
    linkTitle: linkMeta?.title,
    linkDomain: linkMeta?.domain,
    rawMessage: msg,
  };
}

export async function fetchSharedProfileMedia(
  client: TelegramClient,
  chatId: string,
  tab: Exclude<ProfileMediaTab, 'gifts'>,
  offsetId = 0,
  limit = PAGE_SIZE
): Promise<SharedMediaPageResult> {
  await telegramService.ensureConnected();
  const inputPeer = await resolveInputPeerSafe(client, chatId);

  if (tab === 'saved') {
    const res = await client.invoke(
      new Api.messages.GetSavedHistory({
        peer: inputPeer,
        offsetId,
        offsetDate: 0,
        addOffset: 0,
        limit,
        maxId: 0,
        minId: 0,
        hash: bigInt.zero,
      })
    );
    const rawMsgs =
      'messages' in res && Array.isArray(res.messages) ? res.messages : [];
    const items = rawMsgs
      .filter((m): m is Api.Message => m instanceof Api.Message)
      .map((m) => classifyMessageForTab(m, chatId, 'saved'))
      .filter((x): x is SharedMediaItem => Boolean(x));
    const lastId = rawMsgs.length > 0 ? rawMsgs[rawMsgs.length - 1]?.id ?? 0 : 0;
    return {
      items,
      hasMore: rawMsgs.length >= limit && lastId > 0,
      nextOffsetId: lastId,
    };
  }

  let filter: Api.TypeMessagesFilter;
  switch (tab) {
    case 'media':
      filter = new Api.InputMessagesFilterPhotoVideo();
      break;
    case 'files':
      filter = new Api.InputMessagesFilterDocument();
      break;
    case 'links':
      filter = new Api.InputMessagesFilterUrl();
      break;
    case 'voice':
      filter = new Api.InputMessagesFilterRoundVoice();
      break;
    case 'gifs':
      filter = new Api.InputMessagesFilterGif();
      break;
  }

  const res = await client.invoke(
    new Api.messages.Search({
      peer: inputPeer,
      q: '',
      filter,
      minDate: 0,
      maxDate: 0,
      offsetId,
      addOffset: 0,
      limit,
      maxId: 0,
      minId: 0,
      hash: bigInt.zero,
    })
  );

  const rawMsgs =
    'messages' in res && Array.isArray(res.messages) ? res.messages : [];
  const items = rawMsgs
    .filter((m): m is Api.Message => m instanceof Api.Message)
    .map((m) => classifyMessageForTab(m, chatId, tab))
    .filter((x): x is SharedMediaItem => Boolean(x));
  const lastId = rawMsgs.length > 0 ? rawMsgs[rawMsgs.length - 1]?.id ?? 0 : 0;

  return {
    items,
    hasMore: rawMsgs.length >= limit && lastId > 0,
    nextOffsetId: lastId,
  };
}

export async function downloadSharedMediaThumb(
  client: TelegramClient,
  msg: Api.Message,
  options?: {force?: boolean}
): Promise<string | null> {
  const key = getMediaCacheKey(msg);
  if (thumbUrlCache.has(key)) {
    return thumbUrlCache.get(key)!;
  }
  if (!options?.force) {
    const retryAt = failedThumbRetryAt.get(key) ?? 0;
    if (retryAt > Date.now()) {
      return null;
    }
  }
  const existingTask = inFlightThumbs.get(key);
  if (existingTask) return existingTask;

  const media = msg.media;
  const isPhoto = media instanceof Api.MessageMediaPhoto && media.photo instanceof Api.Photo;
  const isDoc =
    media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document;
  if (!isPhoto && !isDoc) return null;

  const task = enqueueWsDownload<string | null>(async () => {
    await telegramService.ensureConnected();

    const tryDownload = async (
      params: Parameters<TelegramClient['downloadMedia']>[1]
    ): Promise<Uint8Array | null> => {
      try {
        const raw = await withTimeout(client.downloadMedia(media, params), 16000);
        const bytes = toBytes(raw);
        return bytes && bytes.byteLength > 0 ? bytes : null;
      } catch {
        return null;
      }
    };

    const rawSizes =
      media instanceof Api.MessageMediaPhoto && media.photo instanceof Api.Photo
        ? media.photo.sizes
        : media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document
          ? media.document.thumbs
          : undefined;
    const preferredSizes = getDownloadableThumbSizes(rawSizes);

    let bytes: Uint8Array | null = null;
    // Try up to 2 best downloadable thumbnail sizes first (avoids PhotoStrippedSize failures)
    for (const sz of preferredSizes.slice(0, 2)) {
      bytes = await tryDownload({thumb: sz});
      if (bytes) break;
    }

    // For photos, fall back to full image download when thumbnail sizes are missing or fail
    if (!bytes && isPhoto) {
      bytes = await tryDownload({});
      if (!bytes) {
        await new Promise((r) => window.setTimeout(r, 400));
        bytes = await tryDownload({});
      }
    }

    if (!bytes || bytes.byteLength === 0) {
      failedThumbRetryAt.set(key, Date.now() + THUMB_RETRY_COOLDOWN_MS);
      return null;
    }

    failedThumbRetryAt.delete(key);
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], {type: 'image/jpeg'}));
    thumbUrlCache.set(key, url);
    return url;
  }, 'normal', 35_000)
    .catch(() => {
      failedThumbRetryAt.set(key, Date.now() + THUMB_RETRY_COOLDOWN_MS);
      return null;
    })
    .finally(() => {
      if (inFlightThumbs.get(key) === task) {
        inFlightThumbs.delete(key);
      }
    });

  inFlightThumbs.set(key, task);
  return task;
}

export async function downloadSharedMediaFull(
  client: TelegramClient,
  msg: Api.Message,
  fallbackMime = 'application/octet-stream'
): Promise<{url: string; blob: Blob} | null> {
  const key = getMediaCacheKey(msg);
  const existingUrl = fullMediaUrlCache.get(key);
  const media = msg.media;
  const mime =
    media instanceof Api.MessageMediaPhoto
      ? 'image/jpeg'
      : media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document
        ? media.document.mimeType || fallbackMime
        : fallbackMime;

  if (existingUrl) {
    try {
      const resp = await fetch(existingUrl);
      const blob = await resp.blob();
      return {url: existingUrl, blob};
    } catch {
      fullMediaUrlCache.delete(key);
    }
  }

  const pending = inFlightFull.get(key);
  if (pending) return pending;

  const task = enqueueWsDownload<{url: string; blob: Blob} | null>(async () => {
    try {
      await telegramService.ensureConnected();
      const raw = await withTimeout(client.downloadMedia(msg, {}), 45000);
      const bytes = toBytes(raw);
      if (!bytes || bytes.byteLength === 0) return null;
      const blob = new Blob([bytes as BlobPart], {type: mime});
      const url = URL.createObjectURL(blob);
      fullMediaUrlCache.set(key, url);
      return {url, blob};
    } catch {
      return null;
    }
  }, 'high', 50_000)
    .catch(() => null)
    .finally(() => {
      if (inFlightFull.get(key) === task) {
        inFlightFull.delete(key);
      }
    });

  inFlightFull.set(key, task);
  return task;
}

export async function fetchSenderMiniAvatar(
  client: TelegramClient,
  fromId: string
): Promise<string | null> {
  if (!fromId) return null;
  if (avatarMiniCache.has(fromId)) {
    return avatarMiniCache.get(fromId)!;
  }
  const pending = inFlightMiniAvatars.get(fromId);
  if (pending) return pending;

  const task = enqueueWsDownload<string | null>(async () => {
    try {
      await telegramService.ensureConnected();
      const peerArg =
        telegramService.resolvePeer(fromId) ??
        (/^-?\d+$/.test(fromId) ? bigInt(fromId) : fromId);
      const raw = await withTimeout(
        client.downloadProfilePhoto(
          peerArg as Parameters<TelegramClient['downloadProfilePhoto']>[0],
          {isBig: false}
        ),
        12000
      );
      const bytes = toBytes(raw);
      if (!bytes || bytes.byteLength === 0) return null;
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], {type: 'image/jpeg'}));
      avatarMiniCache.set(fromId, url);
      return url;
    } catch {
      return null;
    }
  }, 'low', 15_000)
    .catch(() => null)
    .finally(() => {
      if (inFlightMiniAvatars.get(fromId) === task) {
        inFlightMiniAvatars.delete(fromId);
      }
    });

  inFlightMiniAvatars.set(fromId, task);
  return task;
}

function getPeerChatIdFromMessage(msg: Api.Message): string | null {
  const peer = msg.peerId;
  if (peer instanceof Api.PeerUser) return peer.userId.toString();
  if (peer instanceof Api.PeerChat) return `-${peer.chatId.toString()}`;
  if (peer instanceof Api.PeerChannel) return `-100${peer.channelId.toString()}`;
  return null;
}

/**
 * Real-time sync with official Telegram clients:
 * listens for new/deleted messages in this exact peer conversation.
 */
export function subscribeProfileMediaUpdates(
  client: TelegramClient,
  chatId: string,
  callbacks: {
    onNewMessage: (msg: Api.Message) => void;
    onDeleteMessages: (msgIds: number[]) => void;
  }
): () => void {
  const handler = (update: unknown) => {
    if (
      update instanceof Api.UpdateNewMessage ||
      update instanceof Api.UpdateNewChannelMessage
    ) {
      const msg = update.message;
      if (msg instanceof Api.Message) {
        const peerKey = getPeerChatIdFromMessage(msg);
        if (peerKey === chatId) {
          callbacks.onNewMessage(msg);
        }
      }
      return;
    }

    if (update instanceof Api.UpdateShortMessage) {
      const peerKey = update.userId?.toString();
      if (peerKey === chatId) {
        const synthetic = new Api.Message({
          id: update.id,
          message: update.message,
          date: update.date,
          out: update.out,
          entities: update.entities,
          peerId: new Api.PeerUser({userId: update.userId}),
        });
        callbacks.onNewMessage(synthetic);
      }
      return;
    }

    if (update instanceof Api.UpdateDeleteMessages) {
      if (Array.isArray(update.messages) && update.messages.length > 0) {
        callbacks.onDeleteMessages(update.messages);
      }
      return;
    }

    if (update instanceof Api.UpdateDeleteChannelMessages) {
      const channelPeerKey = `-100${update.channelId?.toString()}`;
      if (
        channelPeerKey === chatId &&
        Array.isArray(update.messages) &&
        update.messages.length > 0
      ) {
        callbacks.onDeleteMessages(update.messages);
      }
    }
  };

  client.addEventHandler(handler);
  return () => {
    try {
      client.removeEventHandler(handler, undefined as never);
    } catch {
      // ignore cleanup error
    }
  };
}
