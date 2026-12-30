import bigInt from 'big-integer';
import {Api, type TelegramClient} from 'teleproto';
import type {InlineBotEntity, InlineBotResultItem, InlineBotResultsResponse} from '../types/telegram';
import {getMediaRecordFromCache, saveMediaToCache} from './androidMediaCache';
import {getInlineBotResults, resolveInlineBot} from './inlineBotService';
import {enqueueWsDownload} from './wsDownloadQueue';

let cachedSavedGifs: Api.Document[] = [];
let cachedSavedGifIds = new Set<string>();
let cachedSavedGifsHash: bigInt.BigInteger = bigInt(0);
let savedGifsLoaded = false;

const savedGifsListeners = new Set<(docs: Api.Document[]) => void>();
const gifUrlCache = new Map<string, string>();
const inFlightGifDownloads = new Map<string, Promise<string | null>>();
const MAX_GIF_URL_CACHE = 90;

let cachedGifBot: InlineBotEntity | null | undefined = undefined;

function notifySavedGifsChanged(): void {
  const snapshot = cachedSavedGifs.slice();
  for (const listener of savedGifsListeners) {
    try {
      listener(snapshot);
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeSavedGifsChanged(
  listener: (docs: Api.Document[]) => void
): () => void {
  savedGifsListeners.add(listener);
  return () => {
    savedGifsListeners.delete(listener);
  };
}

export function getCachedSavedGifs(): Api.Document[] {
  return cachedSavedGifs.slice();
}

export function isGifSaved(docId: string): boolean {
  return cachedSavedGifIds.has(docId);
}

export function isGifDocument(doc: unknown): doc is Api.Document {
  if (!(doc instanceof Api.Document)) return false;
  const attrs = Array.isArray(doc.attributes) ? doc.attributes : [];
  if (attrs.some((a) => a instanceof Api.DocumentAttributeSticker)) return false;
  if (attrs.some((a) => a instanceof Api.DocumentAttributeCustomEmoji)) return false;
  if (attrs.some((a) => a instanceof Api.DocumentAttributeAnimated)) return true;
  return doc.mimeType === 'image/gif';
}

export function getGifDimensions(doc: Api.Document): {width: number; height: number} {
  const attrs = Array.isArray(doc.attributes) ? doc.attributes : [];
  for (const attr of attrs) {
    if (attr instanceof Api.DocumentAttributeVideo && attr.w > 0 && attr.h > 0) {
      return {width: attr.w, height: attr.h};
    }
    if (attr instanceof Api.DocumentAttributeImageSize && attr.w > 0 && attr.h > 0) {
      return {width: attr.w, height: attr.h};
    }
  }
  return {width: 320, height: 240};
}

export function clearGifCache(): void {
  for (const url of gifUrlCache.values()) {
    if (url.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }
  }
  gifUrlCache.clear();
  inFlightGifDownloads.clear();
  cachedSavedGifs = [];
  cachedSavedGifIds = new Set<string>();
  cachedSavedGifsHash = bigInt(0);
  savedGifsLoaded = false;
  notifySavedGifsChanged();
}

function rememberGifUrl(docId: string, url: string): string {
  if (gifUrlCache.has(docId)) {
    gifUrlCache.delete(docId);
  } else if (gifUrlCache.size >= MAX_GIF_URL_CACHE) {
    const oldestKey = gifUrlCache.keys().next().value;
    if (oldestKey) {
      const oldestUrl = gifUrlCache.get(oldestKey);
      gifUrlCache.delete(oldestKey);
      if (oldestUrl && oldestUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(oldestUrl);
        } catch {
          // ignore
        }
      }
    }
  }
  gifUrlCache.set(docId, url);
  return url;
}

export function getCachedGifUrl(docId: string): string | null {
  return gifUrlCache.get(docId) ?? null;
}

export function invalidateGifCacheEntry(docId: string): void {
  const existing = gifUrlCache.get(docId);
  if (existing) {
    gifUrlCache.delete(docId);
    if (existing.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(existing);
      } catch {
        // ignore
      }
    }
  }
}

export async function fetchSavedGifs(
  client: TelegramClient,
  forceRefresh = false
): Promise<Api.Document[]> {
  if (savedGifsLoaded && !forceRefresh) {
    return cachedSavedGifs.slice();
  }

  try {
    const res = await client.invoke(
      new Api.messages.GetSavedGifs({
        hash: forceRefresh ? bigInt(0) : cachedSavedGifsHash,
      })
    );
    if (res instanceof Api.messages.SavedGifs) {
      const docs = res.gifs.filter(
        (d): d is Api.Document => d instanceof Api.Document
      );
      cachedSavedGifs = docs;
      cachedSavedGifIds = new Set(docs.map((d) => d.id.toString()));
      cachedSavedGifsHash = res.hash ?? bigInt(0);
      savedGifsLoaded = true;
      notifySavedGifsChanged();
      return docs.slice();
    }
    savedGifsLoaded = true;
  } catch {
    // Keep last known cached list on transient error
  }
  return cachedSavedGifs.slice();
}

export async function saveGifToCollection(
  client: TelegramClient,
  doc: Api.Document,
  unsave: boolean
): Promise<boolean> {
  const docId = doc.id.toString();
  const prevList = cachedSavedGifs.slice();
  const prevIds = new Set(cachedSavedGifIds);

  if (unsave) {
    cachedSavedGifs = cachedSavedGifs.filter((d) => d.id.toString() !== docId);
  } else {
    const without = cachedSavedGifs.filter((d) => d.id.toString() !== docId);
    cachedSavedGifs = [doc, ...without];
  }
  cachedSavedGifIds = new Set(cachedSavedGifs.map((d) => d.id.toString()));
  savedGifsLoaded = true;
  notifySavedGifsChanged();

  try {
    await client.invoke(
      new Api.messages.SaveGif({
        id: new Api.InputDocument({
          id: doc.id,
          accessHash: doc.accessHash,
          fileReference: doc.fileReference,
        }),
        unsave,
      })
    );
    cachedSavedGifsHash = bigInt(0);
    return !unsave;
  } catch (err) {
    cachedSavedGifs = prevList;
    cachedSavedGifIds = prevIds;
    notifySavedGifsChanged();
    throw err;
  }
}

export async function downloadGifPreviewUrl(
  client: TelegramClient,
  doc: Api.Document,
  priority: 'high' | 'normal' = 'normal',
  forceRefresh = false
): Promise<string | null> {
  const docId = doc.id.toString();
  if (forceRefresh) {
    invalidateGifCacheEntry(docId);
  } else {
    const ramHit = gifUrlCache.get(docId);
    if (ramHit) return ramHit;
  }

  const inflight = inFlightGifDownloads.get(docId);
  if (inflight) return inflight;

  const cacheKey = `gif_${docId}`;
  const mime =
    doc.mimeType && (doc.mimeType.startsWith('video/') || doc.mimeType === 'image/gif')
      ? doc.mimeType
      : 'video/mp4';

  const task = (async (): Promise<string | null> => {
    try {
      if (!forceRefresh) {
        const record = await getMediaRecordFromCache(cacheKey);
        if (record?.buffer && record.buffer.byteLength > 0) {
          const blobUrl = URL.createObjectURL(
            new Blob([record.buffer], {type: record.mimeType || mime})
          );
          return rememberGifUrl(docId, blobUrl);
        }
      }

      const media = new Api.MessageMediaDocument({document: doc});
      const raw = await enqueueWsDownload(
        () =>
          client.downloadMedia(media, {
            workers: 1,
          } as Parameters<TelegramClient['downloadMedia']>[1]),
        priority,
        18_000
      );

      if (!raw || !(raw instanceof Uint8Array)) return null;
      if (raw.byteLength === 0) return null;

      const copyBuf = raw.slice().buffer as ArrayBuffer;
      void saveMediaToCache(cacheKey, copyBuf, mime, 'videos');
      const blobUrl = URL.createObjectURL(new Blob([copyBuf], {type: mime}));
      return rememberGifUrl(docId, blobUrl);
    } catch {
      return null;
    } finally {
      inFlightGifDownloads.delete(docId);
    }
  })();

  inFlightGifDownloads.set(docId, task);
  return task;
}

export async function searchGifsViaInlineBot(
  query: string,
  chatId?: string
): Promise<{
  bot: InlineBotEntity | null;
  response: InlineBotResultsResponse | null;
  results: InlineBotResultItem[];
}> {
  if (cachedGifBot === undefined) {
    cachedGifBot = await resolveInlineBot('gif');
  }
  const bot = cachedGifBot;
  if (!bot) {
    cachedGifBot = undefined;
    return {bot: null, response: null, results: []};
  }
  const response = await getInlineBotResults(bot, chatId || '', query.trim());
  if (!response) {
    return {bot, response: null, results: []};
  }
  return {
    bot,
    response,
    results: response.results ?? [],
  };
}
