import { Api, TelegramClient } from 'teleproto';
import bigInt from 'big-integer';
import { enqueueWsDownload, type WsDownloadPriority } from './wsDownloadQueue';
import { getMediaRecordFromCache, saveMediaToCache } from './androidMediaCache';
import { getClosestStickerThumb } from './stickerAnimationService';

export interface LoadedStickerPack {
  id: string;
  accessHash: bigInt.BigInteger;
  title: string;
  shortName: string;
  count: number;
  installed: boolean; // true = набор уже добавлен у пользователя
  stickers: Api.Document[];
  inputStickerSet: Api.TypeInputStickerSet;
}

export interface StickerPreviewEntry {
  url: string;
  isVideo: boolean;
}

export const MAX_FAVED_STICKERS_DISPLAY = 8;

const stickerPackPreviewCache = new Map<string, StickerPreviewEntry>();
const inFlightStickerPreviews = new Map<string, Promise<StickerPreviewEntry | null>>();
const stickerSetsListeners = new Set<() => void>();

export function getCachedStickerPreview(docId: string): StickerPreviewEntry | null {
  return stickerPackPreviewCache.get(docId) ?? null;
}

let cachedFavedStickers: Api.Document[] = [];
let cachedFavedIds = new Set<string>();
let favedLoaded = false;
const favedStickersListeners = new Set<(docs: Api.Document[]) => void>();

function notifyFavedStickersChanged(): void {
  const snapshot = cachedFavedStickers.slice();
  for (const listener of favedStickersListeners) {
    try {
      listener(snapshot);
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeFavedStickersChanged(
  listener: (docs: Api.Document[]) => void
): () => void {
  favedStickersListeners.add(listener);
  return () => {
    favedStickersListeners.delete(listener);
  };
}

export function getCachedFavedStickers(): Api.Document[] {
  return cachedFavedStickers.slice();
}

export function isStickerFaved(docId: string): boolean {
  return cachedFavedIds.has(docId);
}

export function clearFavedStickersCache(): void {
  cachedFavedStickers = [];
  cachedFavedIds = new Set<string>();
  favedLoaded = false;
  notifyFavedStickersChanged();
}

export function notifyStickerSetsChanged(): void {
  for (const listener of stickerSetsListeners) {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeStickerSetsChanged(listener: () => void): () => void {
  stickerSetsListeners.add(listener);
  return () => {
    stickerSetsListeners.delete(listener);
  };
}

export function clearStickerPackPreviewCache(): void {
  for (const entry of stickerPackPreviewCache.values()) {
    try {
      if (entry.url.startsWith('blob:')) {
        URL.revokeObjectURL(entry.url);
      }
    } catch {
      // ignore
    }
  }
  stickerPackPreviewCache.clear();
  inFlightStickerPreviews.clear();
  clearFavedStickersCache();
}

export function formatStickerCount(count: number): string {
  const abs = Math.abs(count) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return `${count} стикеров`;
  if (last === 1) return `${count} стикер`;
  if (last >= 2 && last <= 4) return `${count} стикера`;
  return `${count} стикеров`;
}

/**
 * Извлекает InputStickerSet из сырого сообщения Telegram (Api.Message) или документа.
 */
export function extractStickerSetInputFromMessage(
  rawMessage: unknown
): Api.TypeInputStickerSet | null {
  if (!rawMessage) return null;

  let doc: Api.Document | null = null;
  if (rawMessage instanceof Api.Document) {
    doc = rawMessage;
  } else if (rawMessage instanceof Api.MessageMediaDocument) {
    if (rawMessage.document instanceof Api.Document) {
      doc = rawMessage.document;
    }
  } else {
    const media = (rawMessage as { media?: unknown }).media;
    if (media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document) {
      doc = media.document;
    }
  }

  if (!doc || !Array.isArray(doc.attributes)) return null;

  const stickerAttr = doc.attributes.find(
    (a): a is Api.DocumentAttributeSticker => a instanceof Api.DocumentAttributeSticker
  );
  const inputStickerSet = stickerAttr?.stickerset;

  if (!inputStickerSet || inputStickerSet instanceof Api.InputStickerSetEmpty) {
    return null;
  }

  return inputStickerSet;
}

/**
 * Загружает полный стикерпак по InputStickerSet (messages.getStickerSet).
 */
export async function fetchStickerPackByInput(
  client: TelegramClient,
  stickerset: Api.TypeInputStickerSet
): Promise<LoadedStickerPack | null> {
  if (!stickerset || stickerset instanceof Api.InputStickerSetEmpty) return null;

  const res = await client.invoke(
    new Api.messages.GetStickerSet({
      stickerset,
      hash: 0,
    })
  );

  if (res instanceof Api.messages.StickerSet) {
    const docs = res.documents.filter((d): d is Api.Document => d instanceof Api.Document);
    return {
      id: res.set.id.toString(),
      accessHash: res.set.accessHash,
      title: res.set.title,
      shortName: res.set.shortName,
      count: res.set.count,
      installed: Boolean(res.set.installedDate),
      stickers: docs,
      inputStickerSet: new Api.InputStickerSetID({
        id: res.set.id,
        accessHash: res.set.accessHash,
      }),
    };
  }

  return null;
}

/**
 * Добавить стикерпак себе (messages.installStickerSet).
 */
export async function installStickerPack(
  client: TelegramClient,
  inputStickerSet: Api.TypeInputStickerSet
): Promise<void> {
  await client.invoke(
    new Api.messages.InstallStickerSet({
      stickerset: inputStickerSet,
      archived: false,
    })
  );
  notifyStickerSetsChanged();
}

/**
 * Удалить стикерпак из своих наборов (messages.uninstallStickerSet).
 */
export async function uninstallStickerPack(
  client: TelegramClient,
  inputStickerSet: Api.TypeInputStickerSet
): Promise<void> {
  await client.invoke(
    new Api.messages.UninstallStickerSet({
      stickerset: inputStickerSet,
    })
  );
  notifyStickerSetsChanged();
}

/**
 * Загрузить избранные стикеры пользователя (messages.getFavedStickers).
 */
export async function fetchFavedStickers(
  client: TelegramClient,
  forceRefresh = false
): Promise<Api.Document[]> {
  if (favedLoaded && !forceRefresh) {
    return cachedFavedStickers.slice();
  }

  const res = await client.invoke(
    new Api.messages.GetFavedStickers({
      hash: bigInt(0),
    })
  );

  if (res instanceof Api.messages.FavedStickers) {
    const docs = res.stickers.filter(
      (d): d is Api.Document => d instanceof Api.Document
    );
    cachedFavedStickers = docs;
    cachedFavedIds = new Set(docs.map((d) => d.id.toString()));
    favedLoaded = true;
    notifyFavedStickersChanged();
    return docs.slice();
  }

  return cachedFavedStickers.slice();
}

/**
 * Добавить или убрать стикер из избранного (messages.faveSticker).
 * Возвращает true, если после операции стикер находится в избранном.
 */
export async function toggleFaveSticker(
  client: TelegramClient,
  doc: Api.Document,
  unfave: boolean
): Promise<boolean> {
  const docId = doc.id.toString();
  const prevList = cachedFavedStickers.slice();
  const prevIds = new Set(cachedFavedIds);

  if (unfave) {
    cachedFavedStickers = cachedFavedStickers.filter((d) => d.id.toString() !== docId);
    cachedFavedIds = new Set(cachedFavedStickers.map((d) => d.id.toString()));
  } else {
    const without = cachedFavedStickers.filter((d) => d.id.toString() !== docId);
    cachedFavedStickers = [doc, ...without];
    cachedFavedIds = new Set(cachedFavedStickers.map((d) => d.id.toString()));
  }
  favedLoaded = true;
  notifyFavedStickersChanged();

  try {
    await client.invoke(
      new Api.messages.FaveSticker({
        id: new Api.InputDocument({
          id: doc.id,
          accessHash: doc.accessHash,
          fileReference: doc.fileReference,
        }),
        unfave,
      })
    );
    return !unfave;
  } catch (err) {
    cachedFavedStickers = prevList;
    cachedFavedIds = prevIds;
    notifyFavedStickersChanged();
    throw err;
  }
}

/**
 * Загружает лёгкое превью стикера (thumb ~90px весом 2–4 КБ вместо 512×512 файла)
 * с высоким приоритетом, дедупликацией параллельных запросов и кэшированием в RAM + IndexedDB.
 */
export async function downloadStickerDocPreview(
  client: TelegramClient,
  doc: Api.Document,
  priority: WsDownloadPriority = 'high',
  preferFull = false
): Promise<StickerPreviewEntry | null> {
  const docId = doc.id.toString();
  const cached = stickerPackPreviewCache.get(docId);
  if (cached && !preferFull) return cached;

  const inflightKey = preferFull ? `full_${docId}` : `thumb_${docId}`;
  const existing = inFlightStickerPreviews.get(inflightKey);
  if (existing) return existing;

  const isTgs = doc.mimeType === 'application/x-tgsticker';
  const isVideo = doc.mimeType === 'video/webm';
  const thumbCacheKey = `sticker_thumb_${docId}`;
  const fullCacheKey = `sticker_${docId}`;

  const toBytes = (raw: unknown): Uint8Array | null => {
    if (!raw) return null;
    if (raw instanceof Uint8Array) return raw;
    if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
    if (typeof Buffer !== 'undefined' && Buffer.isBuffer(raw)) {
      return new Uint8Array(raw);
    }
    return null;
  };

  const detectMime = (bytes: Uint8Array, fallback: string): string => {
    if (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46
    ) {
      return 'image/webp';
    }
    if (
      bytes.length >= 4 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      return 'image/png';
    }
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8) {
      return 'image/jpeg';
    }
    return fallback;
  };

  const task = (async (): Promise<StickerPreviewEntry | null> => {
    const cacheAndReturn = (
      bytes: Uint8Array,
      cacheKey: string,
      forceRaster: boolean
    ): StickerPreviewEntry | null => {
      if (!bytes || bytes.byteLength === 0) return null;
      const useVideo = !forceRaster && isVideo;
      const fallbackMime =
        forceRaster || isTgs ? 'image/webp' : doc.mimeType || 'image/webp';
      const mime = useVideo ? doc.mimeType || 'video/webm' : detectMime(bytes, fallbackMime);
      const copyBuf = bytes.slice().buffer as ArrayBuffer;
      const blob = new Blob([copyBuf], { type: mime });
      const url = URL.createObjectURL(blob);
      const entry: StickerPreviewEntry = { url, isVideo: useVideo };
      if (!preferFull || !stickerPackPreviewCache.has(docId)) {
        stickerPackPreviewCache.set(docId, entry);
      }
      void saveMediaToCache(cacheKey, copyBuf, mime, 'stickers');
      return entry;
    };

    // 1. Instant IndexedDB hit (prefer lightweight thumb cache, then full cache)
    const keysToCheck = preferFull ? [fullCacheKey] : [thumbCacheKey, fullCacheKey];
    for (const key of keysToCheck) {
      try {
        const record = await getMediaRecordFromCache(key);
        if (record && record.buffer && record.buffer.byteLength > 0) {
          const recIsVideo = record.mimeType.startsWith('video/');
          const blob = new Blob([record.buffer], {
            type: record.mimeType || 'image/webp',
          });
          const url = URL.createObjectURL(blob);
          const entry: StickerPreviewEntry = { url, isVideo: recIsVideo };
          if (!preferFull || !stickerPackPreviewCache.has(docId)) {
            stickerPackPreviewCache.set(docId, entry);
          }
          return entry;
        }
      } catch {
        // ignore cache read error and proceed to download
      }
    }

    // 2. Fast path for grid previews: inline PhotoCachedSize or lightweight ~90px PhotoSize
    let triedThumbRef: Api.TypePhotoSize | null = null;
    if (!preferFull) {
      const closestThumb = getClosestStickerThumb(doc, 90);
      if (closestThumb) {
        if (
          closestThumb.thumb instanceof Api.PhotoCachedSize &&
          closestThumb.thumb.bytes &&
          closestThumb.thumb.bytes.length > 0
        ) {
          const inlineBytes = toBytes(closestThumb.thumb.bytes);
          if (inlineBytes && inlineBytes.byteLength > 32) {
            return cacheAndReturn(inlineBytes, thumbCacheKey, true);
          }
        }
        triedThumbRef = closestThumb.thumb;
        try {
          const thumbRaw = await enqueueWsDownload(
            () =>
              client.downloadMedia(doc as never, {
                thumb: closestThumb.thumb as never,
                workers: 1,
              } as Parameters<TelegramClient['downloadMedia']>[1]),
            priority,
            3_500
          );
          const thumbBytes = toBytes(thumbRaw);
          if (thumbBytes && thumbBytes.byteLength > 32) {
            return cacheAndReturn(thumbBytes, thumbCacheKey, true);
          }
        } catch {
          // Fall through to full document download below
        }
      }
    }

    // 3. Full document download (used for preview/full mode or when no thumb exists)
    const media = new Api.MessageMediaDocument({ document: doc });
    try {
      const buffer = await enqueueWsDownload(
        () =>
          client.downloadMedia(media, {
            thumb: isTgs ? 0 : undefined,
            workers: 1,
          } as Parameters<TelegramClient['downloadMedia']>[1]),
        priority,
        preferFull ? 15_000 : 8_000
      );
      const bytes = toBytes(buffer);
      if (bytes) {
        return cacheAndReturn(bytes, fullCacheKey, isTgs);
      }
    } catch {
      // Fallback below if direct download failed
    }

    if (Array.isArray(doc.thumbs) && doc.thumbs.length > 0) {
      const rasterThumb = doc.thumbs.find(
        (t) =>
          t !== triedThumbRef &&
          (t instanceof Api.PhotoSize ||
            t instanceof Api.PhotoCachedSize ||
            t instanceof Api.PhotoSizeProgressive)
      );
      if (rasterThumb) {
        try {
          const thumbBuf = await enqueueWsDownload(
            () =>
              client.downloadMedia(doc as never, {
                thumb: rasterThumb as never,
                workers: 1,
              } as Parameters<TelegramClient['downloadMedia']>[1]),
            priority,
            8_000
          );
          const bytes = toBytes(thumbBuf);
          if (bytes) {
            return cacheAndReturn(bytes, thumbCacheKey, true);
          }
        } catch {
          return null;
        }
      }
    }

    return null;
  })();

  inFlightStickerPreviews.set(inflightKey, task);
  void task.finally(() => {
    inFlightStickerPreviews.delete(inflightKey);
  });
  return task;
}
