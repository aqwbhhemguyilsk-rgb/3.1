import { Api, TelegramClient } from 'teleproto';
import bigInt from 'big-integer';
import {
  downloadAndCacheTelegramMedia,
  getMediaFromCache,
} from './androidMediaCache';
import {
  extractStrippedVideoThumb,
  fetchVideoThumbnail,
  getCachedVideoThumb,
  getMessageVideoInfo,
} from './videoMediaCache';

export type PinnedMediaKind =
  | 'photo'
  | 'video'
  | 'round'
  | 'voice'
  | 'sticker'
  | 'audio'
  | 'file'
  | null;

export interface PinnedMessageMeta {
  kind: PinnedMediaKind;
  hasThumb: boolean;
  previewText: string;
}

const thumbUrlMemoryCache = new Map<string, string>();
const inFlightThumbRequests = new Map<string, Promise<string | null>>();

export function extractPinnedMediaKind(msg: Api.Message): PinnedMediaKind {
  const media = msg.media;
  if (!media) return null;

  if (media instanceof Api.MessageMediaPhoto && media.photo instanceof Api.Photo) {
    return 'photo';
  }

  if (
    media instanceof Api.MessageMediaDocument &&
    media.document instanceof Api.Document
  ) {
    const doc = media.document;
    const videoInfo = getMessageVideoInfo(msg);
    if (videoInfo) {
      return videoInfo.isRoundVideo ? 'round' : 'video';
    }
    const attrs = Array.isArray(doc.attributes) ? doc.attributes : [];
    const isSticker = attrs.some(
      (a) =>
        a instanceof Api.DocumentAttributeSticker ||
        (a as { className?: string } | null)?.className === 'DocumentAttributeSticker'
    );
    if (isSticker) return 'sticker';

    const audioAttr = attrs.find(
      (a) =>
        a instanceof Api.DocumentAttributeAudio ||
        (a as { className?: string } | null)?.className === 'DocumentAttributeAudio'
    ) as { voice?: boolean } | undefined;
    if (audioAttr) {
      return audioAttr.voice ? 'voice' : 'audio';
    }

    if (doc.mimeType?.startsWith('image/')) return 'photo';
    if (doc.mimeType?.startsWith('video/')) return 'video';
    return 'file';
  }

  return null;
}

export function getPinnedMessageMeta(msg: Api.Message): PinnedMessageMeta {
  const kind = extractPinnedMediaKind(msg);
  const rawText = typeof msg.message === 'string' ? msg.message.trim() : '';

  let mediaLabel = '';
  switch (kind) {
    case 'photo':
      mediaLabel = 'Фотография';
      break;
    case 'video':
      mediaLabel = 'Видео';
      break;
    case 'round':
      mediaLabel = 'Видеосообщение';
      break;
    case 'voice':
      mediaLabel = 'Голосовое сообщение';
      break;
    case 'sticker':
      mediaLabel = 'Стикер';
      break;
    case 'audio':
      mediaLabel = 'Аудиозапись';
      break;
    case 'file':
      mediaLabel = 'Файл';
      break;
    default:
      mediaLabel = 'Сообщение';
      break;
  }

  const hasThumb =
    kind === 'photo' || kind === 'video' || kind === 'round' || kind === 'sticker';

  return {
    kind,
    hasThumb,
    previewText: rawText || mediaLabel,
  };
}

export function getPinnedMessagePreviewText(msg: Api.Message): string {
  return getPinnedMessageMeta(msg).previewText;
}

export async function fetchPinnedMessagesInChat(
  client: TelegramClient,
  peer: Api.TypeInputPeer
): Promise<Api.Message[]> {
  try {
    const res = await client.invoke(
      new Api.messages.Search({
        peer,
        q: '',
        filter: new Api.InputMessagesFilterPinned(),
        minDate: 0,
        maxDate: 0,
        offsetId: 0,
        addOffset: 0,
        limit: 30,
        maxId: 0,
        minId: 0,
        hash: bigInt.zero,
      })
    );

    if ('messages' in res && Array.isArray(res.messages)) {
      return res.messages
        .filter((m): m is Api.Message => m instanceof Api.Message)
        .sort((a, b) => b.id - a.id); // от самого нового закрепа к старому
    }
    return [];
  } catch (err) {
    console.warn('[PinnedMessages] Ошибка загрузки закрепов:', err);
    return [];
  }
}

export async function togglePinMessageInChat(
  client: TelegramClient,
  peer: Api.TypeInputPeer,
  msgId: number,
  shouldPin: boolean,
  silent: boolean = true
): Promise<void> {
  try {
    await client.invoke(
      new Api.messages.UpdatePinnedMessage({
        peer,
        id: msgId,
        unpin: !shouldPin,
        silent,
        pmOneside: false,
      })
    );
  } catch (err: unknown) {
    const errRec = err as { errorMessage?: unknown; message?: unknown } | null;
    const rawMsg = String(errRec?.errorMessage || errRec?.message || '');
    if (
      rawMsg.includes('CHAT_ADMIN_REQUIRED') ||
      rawMsg.includes('CHAT_WRITE_FORBIDDEN') ||
      rawMsg.includes('RIGHT_FORBIDDEN')
    ) {
      throw new Error('Нет прав на закрепление сообщений');
    }
    throw err instanceof Error ? err : new Error('Не удалось изменить закреп');
  }
}

function getCachedThumbSync(chatId: string, msg: Api.Message): string | null {
  const memKey = `${chatId}:${msg.id}`;
  const mem = thumbUrlMemoryCache.get(memKey);
  if (mem) return mem;

  const videoCached = getCachedVideoThumb(chatId, msg.id);
  if (videoCached?.url) return videoCached.url;

  const stripped = extractStrippedVideoThumb(msg);
  if (stripped) return stripped;

  return null;
}

export function getPinnedMessageThumbSync(
  chatId: string,
  msg: Api.Message
): string | null {
  return getCachedThumbSync(chatId, msg);
}

/**
 * Loads a compact square thumbnail (thumb: 0) for photo/video/round/sticker pinned messages,
 * prioritizing persistent cache (getMediaFromCache) before hitting MTProto.
 */
export async function fetchPinnedMessageThumbUrl(
  client: TelegramClient,
  msg: Api.Message,
  chatId: string
): Promise<string | null> {
  const kind = extractPinnedMediaKind(msg);
  if (kind !== 'photo' && kind !== 'video' && kind !== 'round' && kind !== 'sticker') {
    return null;
  }

  const memKey = `${chatId}:${msg.id}`;
  const memHit = thumbUrlMemoryCache.get(memKey);
  if (memHit) return memHit;

  const existingFlight = inFlightThumbRequests.get(memKey);
  if (existingFlight) return existingFlight;

  const task = (async (): Promise<string | null> => {
    try {
      // 1. Reuse video thumbnail pipeline for videos / round video notes
      if (kind === 'video' || kind === 'round') {
        const videoThumb = await fetchVideoThumbnail(client, msg, chatId);
        if (videoThumb?.url) {
          thumbUrlMemoryCache.set(memKey, videoThumb.url);
          return videoThumb.url;
        }
      }

      // 2. Check persistent IndexedDB cache for full photo / sticker / thumb
      const thumbCacheKey = `pin_thumb_${chatId}_${msg.id}`;
      const cachedThumb = await getMediaFromCache(thumbCacheKey);
      if (cachedThumb) {
        thumbUrlMemoryCache.set(memKey, cachedThumb);
        return cachedThumb;
      }

      const fullCacheKeys = [
        `msg_${chatId}_${msg.id}`,
        `media_${chatId}_${msg.id}`,
      ];
      for (const k of fullCacheKeys) {
        const hit = await getMediaFromCache(k);
        if (hit) {
          thumbUrlMemoryCache.set(memKey, hit);
          return hit;
        }
      }

      // 3. Determine mime & category and fetch compact thumbnail (thumb: 0) from Telegram
      let mimeType = 'image/jpeg';
      let category: 'photos' | 'videos' | 'other' = 'photos';
      let thumbIndex: number | undefined = 0;

      if (kind === 'sticker') {
        category = 'other';
        const doc =
          msg.media instanceof Api.MessageMediaDocument &&
          msg.media.document instanceof Api.Document
            ? msg.media.document
            : null;
        if (doc?.mimeType === 'video/webm') {
          mimeType = 'image/webp';
          thumbIndex = 0;
        } else {
          mimeType = doc?.mimeType || 'image/webp';
          thumbIndex = undefined;
        }
      } else if (kind === 'video' || kind === 'round') {
        category = 'videos';
        mimeType = 'image/jpeg';
        thumbIndex = 0;
      }

      const url = await downloadAndCacheTelegramMedia(
        client,
        msg,
        thumbCacheKey,
        mimeType,
        category,
        undefined,
        thumbIndex,
        'high'
      );
      if (url) {
        thumbUrlMemoryCache.set(memKey, url);
        return url;
      }
      return null;
    } catch {
      return getCachedThumbSync(chatId, msg);
    } finally {
      inFlightThumbRequests.delete(memKey);
    }
  })();

  inFlightThumbRequests.set(memKey, task);
  return task;
}

export function clearPinnedThumbMemoryCache(): void {
  thumbUrlMemoryCache.clear();
  inFlightThumbRequests.clear();
}
