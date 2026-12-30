import {Api, type TelegramClient} from 'teleproto';
import {strippedPhotoToJpg} from 'teleproto/Utils';
import {
  deleteMediaFromCache,
  downloadAndCacheTelegramMedia,
  getMediaFromCache,
  normalizeVideoMimeType,
} from './androidMediaCache';
import type {WsDownloadPriority} from './wsDownloadQueue';

export interface ParsedVideoInfo {
  isVideo: boolean;
  isRoundVideo: boolean; // true = кружочек Telegram, false = обычное видео
  duration: number;
  width: number;
  height: number;
  mimeType: string;
  size: number;
}

export interface VideoThumbResult {
  url: string;
  isStripped: boolean;
}

const MAX_CONCURRENT_VIDEOS = 2;
const MAX_CONCURRENT_THUMBS = 3;
const FAILED_RETRY_COOLDOWN_MS = 5_000;
const VIDEO_SLOT_TIMEOUT_MS = 95_000;
const THUMB_SLOT_TIMEOUT_MS = 25_000;

const videoBlobCache = new Map<string, string>();
const videoThumbCache = new Map<string, VideoThumbResult>();
const inFlightVideos = new Map<string, Promise<string | null>>();
const videoProgressListeners = new Map<string, Set<(percent: number) => void>>();
const inFlightThumbs = new Map<string, Promise<VideoThumbResult | null>>();
const failedVideoRetryAt = new Map<string, number>();
const failedThumbRetryAt = new Map<string, number>();

let slotGeneration = 0;
let activeVideoDownloads = 0;
const videoQueue: Array<() => void> = [];

let activeThumbDownloads = 0;
const thumbQueue: Array<() => void> = [];

function runWithVideoSlot<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const gen = slotGeneration;
    const start = () => {
      if (gen !== slotGeneration) {
        reject(new Error('VIDEO_QUEUE_RESET'));
        return;
      }
      activeVideoDownloads += 1;
      let settled = false;
      let timerId: number | null = null;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        if (timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
        }
        if (gen === slotGeneration) {
          activeVideoDownloads = Math.max(0, activeVideoDownloads - 1);
          const next = videoQueue.shift();
          if (next) next();
        }
        fn();
      };
      timerId = window.setTimeout(() => {
        finish(() => reject(new Error('VIDEO_SLOT_TIMEOUT')));
      }, VIDEO_SLOT_TIMEOUT_MS);
      Promise.resolve()
        .then(task)
        .then(
          (val) => finish(() => resolve(val)),
          (err) => finish(() => reject(err))
        );
    };
    if (activeVideoDownloads < MAX_CONCURRENT_VIDEOS) {
      start();
    } else {
      videoQueue.push(start);
    }
  });
}

function runWithThumbSlot<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const gen = slotGeneration;
    const start = () => {
      if (gen !== slotGeneration) {
        reject(new Error('THUMB_QUEUE_RESET'));
        return;
      }
      activeThumbDownloads += 1;
      let settled = false;
      let timerId: number | null = null;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        if (timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
        }
        if (gen === slotGeneration) {
          activeThumbDownloads = Math.max(0, activeThumbDownloads - 1);
          const next = thumbQueue.shift();
          if (next) next();
        }
        fn();
      };
      timerId = window.setTimeout(() => {
        finish(() => reject(new Error('THUMB_SLOT_TIMEOUT')));
      }, THUMB_SLOT_TIMEOUT_MS);
      Promise.resolve()
        .then(task)
        .then(
          (val) => finish(() => resolve(val)),
          (err) => finish(() => reject(err))
        );
    };
    if (activeThumbDownloads < MAX_CONCURRENT_THUMBS) {
      start();
    } else {
      thumbQueue.push(start);
    }
  });
}

export function makeVideoCacheKey(chatId: string, msgId: number): string {
  return `${chatId}_${msgId}`;
}

export function getMessageVideoInfo(message: Api.Message): ParsedVideoInfo | null {
  if (!(message.media instanceof Api.MessageMediaDocument)) return null;
  const doc = message.media.document;
  if (!(doc instanceof Api.Document)) return null;

  const isSticker =
    doc.mimeType === 'application/x-tgsticker' ||
    doc.attributes.some((attr) => attr instanceof Api.DocumentAttributeSticker);
  if (isSticker) return null;

  const isAnimatedGif =
    doc.mimeType === 'image/gif' ||
    doc.attributes.some((attr) => attr instanceof Api.DocumentAttributeAnimated);
  if (isAnimatedGif) return null;

  const videoAttr = doc.attributes.find(
    (attr): attr is Api.DocumentAttributeVideo =>
      attr instanceof Api.DocumentAttributeVideo
  );

  const isVideoMime = Boolean(doc.mimeType?.startsWith('video/'));
  if (!videoAttr && !isVideoMime) return null;

  const sizeNum =
    typeof doc.size === 'number'
      ? doc.size
      : typeof doc.size?.toJSNumber === 'function'
        ? doc.size.toJSNumber()
        : Number(doc.size || 0);

  return {
    isVideo: true,
    isRoundVideo: Boolean(videoAttr?.roundMessage),
    duration: videoAttr?.duration ?? 0,
    width: videoAttr?.w || 640,
    height: videoAttr?.h || 360,
    mimeType: doc.mimeType || 'video/mp4',
    size: Number.isFinite(sizeNum) ? sizeNum : 0,
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/**
 * Synchronously extracts Telegram's embedded stripped JPEG thumbnail (zero network cost).
 */
export function extractStrippedVideoThumb(message: Api.Message): string | null {
  if (!(message.media instanceof Api.MessageMediaDocument)) return null;
  const doc = message.media.document;
  if (!(doc instanceof Api.Document) || !Array.isArray(doc.thumbs)) return null;

  const stripped = doc.thumbs.find(
    (t): t is Api.PhotoStrippedSize => t instanceof Api.PhotoStrippedSize
  );
  if (!stripped?.bytes) return null;

  try {
    const jpgBuf = strippedPhotoToJpg(Buffer.from(stripped.bytes));
    const jpgBytes = new Uint8Array(
      jpgBuf.buffer,
      jpgBuf.byteOffset,
      jpgBuf.byteLength
    );
    if (jpgBytes.length === 0) return null;
    return `data:image/jpeg;base64,${bytesToBase64(jpgBytes)}`;
  } catch {
    return null;
  }
}

/**
 * Synchronously extracts Telegram's embedded stripped JPEG preview from an Api.Photo (zero network cost).
 */
export function extractStrippedThumbFromPhoto(photo: Api.TypePhoto | null | undefined): string | null {
  if (!(photo instanceof Api.Photo) || !Array.isArray(photo.sizes)) return null;

  const stripped = photo.sizes.find(
    (s): s is Api.PhotoStrippedSize => s instanceof Api.PhotoStrippedSize
  );
  if (!stripped?.bytes) return null;

  try {
    const jpgBuf = strippedPhotoToJpg(Buffer.from(stripped.bytes));
    const jpgBytes = new Uint8Array(
      jpgBuf.buffer,
      jpgBuf.byteOffset,
      jpgBuf.byteLength
    );
    if (jpgBytes.length === 0) return null;
    return `data:image/jpeg;base64,${bytesToBase64(jpgBytes)}`;
  } catch {
    return null;
  }
}

/**
 * Synchronously extracts Telegram's embedded stripped JPEG preview for MessageMediaPhoto (zero network cost).
 */
export function extractStrippedPhotoThumb(message: Api.Message): string | null {
  if (!(message.media instanceof Api.MessageMediaPhoto)) return null;
  return extractStrippedThumbFromPhoto(message.media.photo);
}

export function getCachedVideoUrl(chatId: string, msgId: number): string | null {
  return videoBlobCache.get(makeVideoCacheKey(chatId, msgId)) ?? null;
}

export async function getPersistedVideoUrl(
  chatId: string,
  msgId: number
): Promise<string | null> {
  const key = makeVideoCacheKey(chatId, msgId);
  const mem = videoBlobCache.get(key);
  if (mem) return mem;
  const cached = await getMediaFromCache(`video_${key}`);
  if (cached) {
    videoBlobCache.set(key, cached);
    return cached;
  }
  return null;
}

export function getCachedVideoThumb(
  chatId: string,
  msgId: number
): VideoThumbResult | null {
  return videoThumbCache.get(makeVideoCacheKey(chatId, msgId)) ?? null;
}

/**
 * Fetches the video poster thumbnail: first returns cached or instant stripped JPEG,
 * then upgrades to the full thumb index 0 via client.downloadMedia({ thumb: 0 }).
 */
export async function fetchVideoThumbnail(
  client: TelegramClient,
  message: Api.Message,
  chatId: string
): Promise<VideoThumbResult | null> {
  const key = makeVideoCacheKey(chatId, message.id);
  const existing = videoThumbCache.get(key);
  if (existing && !existing.isStripped) return existing;

  const retryAt = failedThumbRetryAt.get(key);
  if (retryAt && Date.now() < retryAt) {
    return existing ?? null;
  }

  const inflight = inFlightThumbs.get(key);
  if (inflight) return inflight;

  if (!(message.media instanceof Api.MessageMediaDocument)) return null;
  const doc = message.media.document;
  if (!(doc instanceof Api.Document) || !Array.isArray(doc.thumbs) || doc.thumbs.length === 0) {
    return existing ?? null;
  }

  // Pick a real non-stripped photo thumbnail index when available
  const realThumbIndex = doc.thumbs.findIndex(
    (t) =>
      t instanceof Api.PhotoSize ||
      t instanceof Api.PhotoSizeProgressive ||
      t instanceof Api.PhotoCachedSize
  );

  if (realThumbIndex < 0) {
    const strippedUrl = extractStrippedVideoThumb(message);
    if (strippedUrl) {
      const result: VideoThumbResult = {url: strippedUrl, isStripped: true};
      videoThumbCache.set(key, result);
      return result;
    }
    return existing ?? null;
  }

  const promise = runWithThumbSlot(async (): Promise<VideoThumbResult | null> => {
    try {
      const url = await downloadAndCacheTelegramMedia(
        client,
        message,
        `vthumb_${key}`,
        'image/jpeg',
        'other',
        undefined,
        realThumbIndex
      );
      if (!url) {
        failedThumbRetryAt.set(key, Date.now() + FAILED_RETRY_COOLDOWN_MS);
        return existing ?? null;
      }
      const result: VideoThumbResult = {url, isStripped: false};
      videoThumbCache.set(key, result);
      failedThumbRetryAt.delete(key);
      return result;
    } catch {
      failedThumbRetryAt.set(key, Date.now() + FAILED_RETRY_COOLDOWN_MS);
      return existing ?? null;
    } finally {
      inFlightThumbs.delete(key);
    }
  });

  inFlightThumbs.set(key, promise);
  return promise;
}

export interface FetchVideoOptions {
  priority?: WsDownloadPriority;
  forceRetry?: boolean;
  refreshMessage?: () => Promise<Api.Message | null>;
}

export async function invalidateVideoCacheEntry(
  chatId: string,
  msgId: number
): Promise<void> {
  const key = makeVideoCacheKey(chatId, msgId);
  const existing = videoBlobCache.get(key);
  if (existing && existing.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(existing);
    } catch {
      // ignore
    }
  }
  videoBlobCache.delete(key);
  failedVideoRetryAt.delete(key);
  await deleteMediaFromCache(`video_${key}`);
}

/**
 * Downloads a Telegram video / round video into an in-memory Blob URL cache
 * with progress callback fan-out and strict concurrency throttling.
 */
export async function fetchVideoBlobUrl(
  client: TelegramClient,
  message: Api.Message,
  chatId: string,
  mimeType?: string,
  onProgress?: (percent: number) => void,
  options?: FetchVideoOptions
): Promise<string | null> {
  const key = makeVideoCacheKey(chatId, message.id);
  const forceRetry = Boolean(options?.forceRetry);
  if (forceRetry) {
    failedVideoRetryAt.delete(key);
  }
  const cached = videoBlobCache.get(key);
  if (cached && !forceRetry) {
    onProgress?.(100);
    return cached;
  }

  if (!forceRetry) {
    const retryAt = failedVideoRetryAt.get(key);
    if (retryAt && Date.now() < retryAt) {
      return null;
    }
  }

  if (onProgress) {
    let listeners = videoProgressListeners.get(key);
    if (!listeners) {
      listeners = new Set();
      videoProgressListeners.set(key, listeners);
    }
    listeners.add(onProgress);
  }

  const existingFlight = inFlightVideos.get(key);
  if (existingFlight) {
    return existingFlight.finally(() => {
      if (onProgress) {
        videoProgressListeners.get(key)?.delete(onProgress);
      }
    });
  }

  const emitProgress = (percent: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    const listeners = videoProgressListeners.get(key);
    if (!listeners) return;
    for (const cb of listeners) {
      cb(clamped);
    }
  };

  const priority: WsDownloadPriority = options?.priority ?? 'normal';
  const refreshTarget = options?.refreshMessage;

  const promise = runWithVideoSlot(async (): Promise<string | null> => {
    try {
      const blobType = normalizeVideoMimeType(mimeType);
      const url = await downloadAndCacheTelegramMedia(
        client,
        message,
        `video_${key}`,
        blobType,
        'videos',
        (pct) => emitProgress(pct),
        undefined,
        priority,
        refreshTarget
      );
      if (!url) {
        failedVideoRetryAt.set(key, Date.now() + FAILED_RETRY_COOLDOWN_MS);
        return null;
      }

      videoBlobCache.set(key, url);
      failedVideoRetryAt.delete(key);
      emitProgress(100);
      return url;
    } catch {
      failedVideoRetryAt.set(key, Date.now() + FAILED_RETRY_COOLDOWN_MS);
      return null;
    } finally {
      inFlightVideos.delete(key);
      videoProgressListeners.delete(key);
    }
  });

  inFlightVideos.set(key, promise);
  return promise.finally(() => {
    if (onProgress) {
      videoProgressListeners.get(key)?.delete(onProgress);
    }
  });
}

/**
 * Revokes all cached video and thumbnail Blob URLs (called on logout / account switch).
 */
export function clearVideoMediaCache(): void {
  for (const url of videoBlobCache.values()) {
    try {
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
  videoBlobCache.clear();

  for (const entry of videoThumbCache.values()) {
    try {
      if (entry.url.startsWith('blob:')) URL.revokeObjectURL(entry.url);
    } catch {
      // ignore
    }
  }
  videoThumbCache.clear();

  inFlightVideos.clear();
  videoProgressListeners.clear();
  inFlightThumbs.clear();
  failedVideoRetryAt.clear();
  failedThumbRetryAt.clear();
  slotGeneration += 1;
  videoQueue.length = 0;
  thumbQueue.length = 0;
  activeVideoDownloads = 0;
  activeThumbDownloads = 0;
}
