import {Api, type TelegramClient} from 'teleproto';
import {strippedPhotoToJpg} from 'teleproto/Utils';
import {inflate, ungzip} from 'pako';
import {enqueueWsDownload, type WsDownloadPriority} from './wsDownloadQueue';
import {getMediaRecordFromCache, saveMediaToCache} from './androidMediaCache';

/**
 * Strict filter: matches ONLY true animated stickers (TGS/Lottie or WEBM video stickers)
 * and explicitly excludes custom emojis (DocumentAttributeCustomEmoji) so ordinary/custom
 * emoji rendering is never affected.
 */
export function isAnimatedStickerDocument(doc: unknown): boolean {
  if (!(doc instanceof Api.Document)) return false;
  const mime = doc.mimeType;
  if (mime !== 'application/x-tgsticker' && mime !== 'video/webm') {
    return false;
  }
  if (Array.isArray(doc.attributes)) {
    const isCustomEmoji = doc.attributes.some(
      (attr) => attr instanceof Api.DocumentAttributeCustomEmoji
    );
    if (isCustomEmoji) return false;
  }
  return true;
}

export function isTgsStickerDocument(doc: unknown): boolean {
  return (
    isAnimatedStickerDocument(doc) &&
    (doc as Api.Document).mimeType === 'application/x-tgsticker'
  );
}

export function isWebmStickerDocument(doc: unknown): boolean {
  return (
    isAnimatedStickerDocument(doc) &&
    (doc as Api.Document).mimeType === 'video/webm'
  );
}

export function getStickerDocFromMessage(rawMessage: unknown): Api.Document | null {
  if (!(rawMessage instanceof Api.Message)) return null;
  if (!(rawMessage.media instanceof Api.MessageMediaDocument)) return null;
  const doc = rawMessage.media.document;
  if (!(doc instanceof Api.Document)) return null;
  return doc;
}

// ---------------------------------------------------------------------------
// Instant 0ms embedded thumbnails (PhotoStrippedSize / PhotoPathSize contour)
// ---------------------------------------------------------------------------

const PATH_THUMB_LOOKUP =
  'AACAAAAHAAALMAAAQASTAVAAAZaacaaaahaaalmaaaqastava.az0123456789-,';

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/**
 * Decodes Telegram's compact RLE vector outline (`PhotoPathSize`) into an inline SVG
 * data URL for zero-network first-frame placeholders.
 */
export function decodePathThumbSvgDataUrl(
  bytes: Uint8Array,
  width = 512,
  height = 512
): string | null {
  if (!bytes || bytes.length === 0) return null;
  let d = 'M';
  for (let i = 0; i < bytes.length; i += 1) {
    const num = bytes[i];
    if (num >= 192) {
      const ch = PATH_THUMB_LOOKUP[num - 192];
      if (ch) d += ch;
    } else {
      if (num >= 128) {
        d += ',';
      } else if (num >= 64) {
        d += '-';
      }
      d += String(num & 63);
    }
  }
  d += 'z';
  if (!/^[MmLlHhVvCcSsQqTtZz0-9.,\- ]+$/.test(d)) return null;
  const w = Number.isFinite(width) && width > 0 ? Math.round(width) : 512;
  const h = Number.isFinite(height) && height > 0 ? Math.round(height) : 512;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">` +
    `<path d="${d}" fill="rgba(255,255,255,0.14)"/>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function getStickerDimensions(doc: Api.Document): {w: number; h: number} {
  if (Array.isArray(doc.attributes)) {
    for (const attr of doc.attributes) {
      if (attr instanceof Api.DocumentAttributeImageSize) {
        if (attr.w > 0 && attr.h > 0) return {w: attr.w, h: attr.h};
      } else if (attr instanceof Api.DocumentAttributeVideo) {
        if (attr.w > 0 && attr.h > 0) return {w: attr.w, h: attr.h};
      }
    }
  }
  return {w: 512, h: 512};
}

export interface StickerThumbMatch {
  index: number;
  thumb: Api.PhotoSize | Api.PhotoCachedSize | Api.PhotoSizeProgressive;
  size: number;
}

/**
 * Mirrors Telegram's `FileLoader.getClosestPhotoSizeWithSize(document.thumbs, targetSize)`.
 * Picks the lightest raster thumbnail close to `targetSize` (default 90px, ~2–4 KB)
 * instead of downloading the full 512×512 `.webp` sticker (50–150 KB) into small grid cells.
 */
export function getClosestStickerThumb(
  doc: Api.Document | null | undefined,
  targetSize = 90
): StickerThumbMatch | null {
  if (!doc || !(doc instanceof Api.Document) || !Array.isArray(doc.thumbs)) {
    return null;
  }

  let best: StickerThumbMatch | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let i = 0; i < doc.thumbs.length; i += 1) {
    const t = doc.thumbs[i];
    if (
      !(t instanceof Api.PhotoSize) &&
      !(t instanceof Api.PhotoCachedSize) &&
      !(t instanceof Api.PhotoSizeProgressive)
    ) {
      continue;
    }
    const maxDim = Math.max(Number(t.w) || 0, Number(t.h) || 0);
    if (maxDim <= 0) continue;
    // Skip thumbnails that are almost as big as full 512px stickers when searching for grid icons
    if (maxDim > 320 && targetSize <= 160) continue;
    // Prefer sizes >= targetSize slightly over tiny blurry thumbs, while minimizing distance
    const diff = maxDim >= targetSize ? maxDim - targetSize : (targetSize - maxDim) * 1.4;
    if (diff < bestScore) {
      bestScore = diff;
      best = {index: i, thumb: t, size: maxDim};
    }
  }

  return best;
}

// ---------------------------------------------------------------------------
// Generic LRU helper (O(1) get/set using Map insertion order)
// ---------------------------------------------------------------------------

class LruCache<V> {
  private map = new Map<string, {value: V; weight: number}>();
  private totalWeight = 0;

  constructor(
    private readonly maxEntries: number,
    private readonly maxWeight: number,
    private readonly onEvict?: (key: string, value: V) => void
  ) {}

  get(key: string): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    // Refresh recency
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V, weight = 1): void {
    const safeWeight = Math.max(1, weight);
    const existing = this.map.get(key);
    if (existing) {
      this.totalWeight -= existing.weight;
      this.map.delete(key);
    }
    this.map.set(key, {value, weight: safeWeight});
    this.totalWeight += safeWeight;
    this.evictIfNeeded();
  }

  private evictIfNeeded(): void {
    while (
      this.map.size > this.maxEntries ||
      this.totalWeight > this.maxWeight
    ) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      const entry = this.map.get(oldestKey);
      this.map.delete(oldestKey);
      if (entry) {
        this.totalWeight -= entry.weight;
        this.onEvict?.(oldestKey, entry.value);
      }
    }
  }

  clear(): void {
    if (this.onEvict) {
      for (const [key, entry] of this.map.entries()) {
        this.onEvict(key, entry.value);
      }
    }
    this.map.clear();
    this.totalWeight = 0;
  }
}

// ---------------------------------------------------------------------------
// RAM LRU caches (persisting across chat/picker close; evicted only by LRU)
// ---------------------------------------------------------------------------

// ~40 MB budget for decoded Lottie JSON objects (keyed by docId)
const MAX_LOTTIE_RAM_BYTES = 40 * 1024 * 1024;
const MAX_LOTTIE_ENTRIES = 140;
const lottieJsonCache = new LruCache<object>(
  MAX_LOTTIE_ENTRIES,
  MAX_LOTTIE_RAM_BYTES
);

// Rendered first-frame PNG snapshots (keyed by `${docId}_${size}x${size}`)
const MAX_SNAPSHOT_ENTRIES = 240;
const snapshotCache = new LruCache<string>(
  MAX_SNAPSHOT_ENTRIES,
  MAX_SNAPSHOT_ENTRIES
);

// Zero-network embedded thumbs (PhotoStrippedSize / PhotoPathSize) keyed by docId
const MAX_THUMB_ENTRIES = 320;
const embeddedThumbCache = new LruCache<string>(
  MAX_THUMB_ENTRIES,
  MAX_THUMB_ENTRIES
);

// WEBM blob URLs keyed by docId — revoke blob URLs ONLY on LRU eviction
const MAX_WEBM_ENTRIES = 140;
const webmUrlCache = new LruCache<string>(
  MAX_WEBM_ENTRIES,
  MAX_WEBM_ENTRIES,
  (_key, url) => {
    if (url && url.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }
  }
);

const inFlightTgs = new Map<string, Promise<object | null>>();
const inFlightWebm = new Map<string, Promise<string | null>>();

export function clearStickerAnimationRamCache(): void {
  lottieJsonCache.clear();
  snapshotCache.clear();
  embeddedThumbCache.clear();
  webmUrlCache.clear();
}

export function getCachedTgsAnimationData(docId: string): object | null {
  return lottieJsonCache.get(docId) ?? null;
}

export function getCachedWebmStickerUrl(docId: string): string | null {
  return webmUrlCache.get(docId) ?? null;
}

export function getStickerSnapshot(docId: string, size: number): string | null {
  return snapshotCache.get(`${docId}_${size}x${size}`) ?? null;
}

export function saveStickerSnapshot(
  docId: string,
  size: number,
  dataUrl: string
): void {
  if (!docId || !dataUrl || !dataUrl.startsWith('data:image/')) return;
  snapshotCache.set(`${docId}_${size}x${size}`, dataUrl, 1);
}

/**
 * Synchronously extracts an embedded placeholder (PhotoStrippedSize JPEG or
 * PhotoPathSize SVG vector contour) with zero network traffic.
 */
export function extractStickerThumbDataUrl(
  doc: Api.Document | null | undefined
): string | null {
  if (!doc || !(doc instanceof Api.Document)) return null;
  const docId = doc.id.toString();
  const cached = embeddedThumbCache.get(docId);
  if (cached) return cached;
  if (!Array.isArray(doc.thumbs) || doc.thumbs.length === 0) return null;

  // Prefer raster stripped JPEG thumbnail for soft preview when available
  const stripped = doc.thumbs.find(
    (t): t is Api.PhotoStrippedSize => t instanceof Api.PhotoStrippedSize
  );
  if (stripped?.bytes) {
    try {
      const jpgBuf = strippedPhotoToJpg(Buffer.from(stripped.bytes));
      const jpgBytes = new Uint8Array(
        jpgBuf.buffer,
        jpgBuf.byteOffset,
        jpgBuf.byteLength
      );
      if (jpgBytes.length > 0) {
        const url = `data:image/jpeg;base64,${bytesToBase64(jpgBytes)}`;
        embeddedThumbCache.set(docId, url, 1);
        return url;
      }
    } catch {
      // fall through to vector outline
    }
  }

  // Fallback to Telegram's vector contour thumbnail (PhotoPathSize)
  const pathThumb = doc.thumbs.find(
    (t): t is Api.PhotoPathSize => t instanceof Api.PhotoPathSize
  );
  if (pathThumb?.bytes) {
    try {
      const raw = new Uint8Array(
        pathThumb.bytes.buffer,
        pathThumb.bytes.byteOffset,
        pathThumb.bytes.byteLength
      );
      const {w, h} = getStickerDimensions(doc);
      const svgUrl = decodePathThumbSvgDataUrl(raw, w, h);
      if (svgUrl) {
        embeddedThumbCache.set(docId, svgUrl, 1);
        return svgUrl;
      }
    } catch {
      // ignore
    }
  }

  return null;
}

/**
 * Produces an isolated copy of a cached Lottie JSON object because lottie-web
 * mutates animationData in place during rendering.
 */
export function cloneLottieData<T extends object>(data: T): T {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(data);
    } catch {
      // fallback to JSON clone
    }
  }
  return JSON.parse(JSON.stringify(data)) as T;
}

// ---------------------------------------------------------------------------
// Background decode queue (mirrors DispatchQueuePool(4))
// ---------------------------------------------------------------------------

const MAX_CONCURRENT_DECODES = 4;
let activeDecodes = 0;
const decodeQueue: Array<() => void> = [];

function runInDecodePool<T>(task: () => Promise<T> | T): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      activeDecodes += 1;
      Promise.resolve()
        .then(task)
        .then(resolve, reject)
        .finally(() => {
          activeDecodes = Math.max(0, activeDecodes - 1);
          const next = decodeQueue.shift();
          if (next) next();
        });
    };
    if (activeDecodes < MAX_CONCURRENT_DECODES) {
      start();
    } else {
      decodeQueue.push(start);
    }
  });
}

const utf8Decoder = new TextDecoder('utf-8');

function inflateTgsBuffer(buffer: ArrayBuffer | Uint8Array): {
  data: object;
  estimatedBytes: number;
} {
  const bytes =
    buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let decompressed: Uint8Array;
  try {
    decompressed = ungzip(bytes);
  } catch {
    decompressed = inflate(bytes);
  }
  const inflated = utf8Decoder.decode(decompressed);
  const parsed = JSON.parse(inflated) as object;
  // Estimate in-memory size (JSON UTF-16 chars * 2 + object overhead)
  const estimatedBytes = Math.max(64 * 1024, inflated.length * 2);
  return {data: parsed, estimatedBytes};
}

function toArrayBufferCopy(raw: Uint8Array | Buffer): ArrayBuffer {
  const copy = new Uint8Array(raw.byteLength);
  copy.set(raw);
  return copy.buffer;
}

// ---------------------------------------------------------------------------
// Public loaders (RAM LRU -> IndexedDB disk cache -> MTProto WS download pool)
// ---------------------------------------------------------------------------

/**
 * Loads, caches (IndexedDB `tgs_sticker_${docId}` + RAM LRU), and inflates a TGS
 * animated sticker document into a reusable Lottie JSON object.
 */
export async function loadTgsStickerAnimationData(
  client: TelegramClient | null | undefined,
  doc: Api.Document,
  priority: WsDownloadPriority = 'normal'
): Promise<object | null> {
  if (!isTgsStickerDocument(doc)) return null;
  const docId = doc.id.toString();

  const ramHit = lottieJsonCache.get(docId);
  if (ramHit) return ramHit;

  const existing = inFlightTgs.get(docId);
  if (existing) return existing;

  const cacheKey = `tgs_sticker_${docId}`;

  const promise = (async (): Promise<object | null> => {
    try {
      // 1. Check persistent IndexedDB cache (raw gzipped .tgs bytes)
      const record = await getMediaRecordFromCache(cacheKey);
      if (record?.buffer && record.buffer.byteLength > 0) {
        try {
          const {data, estimatedBytes} = await runInDecodePool(() =>
            inflateTgsBuffer(record.buffer)
          );
          lottieJsonCache.set(docId, data, estimatedBytes);
          return data;
        } catch {
          // Corrupted cache entry — fall through to re-download
        }
      }

      if (!client) return null;

      // 2. Download full .tgs document (thumb: undefined, NOT thumb 0!)
      const media = new Api.MessageMediaDocument({document: doc});
      const raw = await enqueueWsDownload(
        () =>
          client.downloadMedia(media, {
            workers: 1,
          } as Parameters<TelegramClient['downloadMedia']>[1]),
        priority,
        priority === 'high' ? 25_000 : 18_000
      );

      if (!raw || !(raw instanceof Uint8Array || Buffer.isBuffer(raw))) {
        return null;
      }
      if (raw.byteLength === 0) return null;

      const copyBuf = toArrayBufferCopy(raw);

      // Persist raw .tgs bytes in IndexedDB without blocking animation startup
      void saveMediaToCache(
        cacheKey,
        copyBuf,
        'application/x-tgsticker',
        'stickers'
      );

      // 3. Inflate & parse JSON in background concurrency-limited pool
      const {data, estimatedBytes} = await runInDecodePool(() =>
        inflateTgsBuffer(copyBuf)
      );
      lottieJsonCache.set(docId, data, estimatedBytes);
      return data;
    } catch {
      return null;
    } finally {
      inFlightTgs.delete(docId);
    }
  })();

  inFlightTgs.set(docId, promise);
  return promise;
}

/**
 * Loads, caches (IndexedDB `sticker_${docId}` + RAM Blob URL LRU), and returns
 * a playable `blob:` URL for a WEBM video sticker.
 */
export async function loadWebmStickerUrl(
  client: TelegramClient | null | undefined,
  doc: Api.Document,
  priority: WsDownloadPriority = 'normal'
): Promise<string | null> {
  if (!isWebmStickerDocument(doc)) return null;
  const docId = doc.id.toString();

  const ramHit = webmUrlCache.get(docId);
  if (ramHit) return ramHit;

  const existing = inFlightWebm.get(docId);
  if (existing) return existing;

  const cacheKey = `sticker_${docId}`;

  const promise = (async (): Promise<string | null> => {
    try {
      // 1. Check persistent IndexedDB cache
      const record = await getMediaRecordFromCache(cacheKey);
      if (record?.buffer && record.buffer.byteLength > 0) {
        const mime =
          record.mimeType && record.mimeType.startsWith('video/')
            ? record.mimeType
            : 'video/webm';
        const blobUrl = URL.createObjectURL(
          new Blob([record.buffer], {type: mime})
        );
        webmUrlCache.set(docId, blobUrl, 1);
        return blobUrl;
      }

      if (!client) return null;

      // 2. Download full .webm document via WS queue
      const media = new Api.MessageMediaDocument({document: doc});
      const raw = await enqueueWsDownload(
        () =>
          client.downloadMedia(media, {
            workers: 1,
          } as Parameters<TelegramClient['downloadMedia']>[1]),
        priority,
        priority === 'high' ? 25_000 : 18_000
      );

      if (!raw || !(raw instanceof Uint8Array || Buffer.isBuffer(raw))) {
        return null;
      }
      if (raw.byteLength === 0) return null;

      const copyBuf = toArrayBufferCopy(raw);
      void saveMediaToCache(cacheKey, copyBuf, 'video/webm', 'stickers');

      const blobUrl = URL.createObjectURL(
        new Blob([copyBuf], {type: 'video/webm'})
      );
      webmUrlCache.set(docId, blobUrl, 1);
      return blobUrl;
    } catch {
      return null;
    } finally {
      inFlightWebm.delete(docId);
    }
  })();

  inFlightWebm.set(docId, promise);
  return promise;
}
