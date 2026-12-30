import {Buffer} from 'buffer';
import {Capacitor} from '@capacitor/core';
import {Api, type TelegramClient} from 'teleproto';
import {CustomFile} from 'teleproto/client/uploads';
import {
  enqueueWsDownload,
  SMALL_ASSET_PRIORITY_BYTES,
  type WsDownloadPriority,
} from './wsDownloadQueue';

const DB_NAME = 'luna_android_media_cache';
const STORE_NAME = 'media_blobs';
const DB_VERSION = 1;
const DATA_URL_THRESHOLD_BYTES = 4 * 1024 * 1024; // 4 MB
const MAX_DOWNLOAD_RETRIES = 2;

export type KeepMediaPeriod = 'forever' | '30d' | '7d';

export interface MediaCacheSettings {
  maxBytes: number; // 0 = unlimited
  keepMedia: KeepMediaPeriod;
}

const CACHE_SETTINGS_KEY = 'luna_media_cache_settings_v1';

export const DEFAULT_MEDIA_CACHE_SETTINGS: MediaCacheSettings = {
  maxBytes: 0, // Без ограничений по умолчанию
  keepMedia: 'forever', // Никогда не удалять автоматически
};

export const CACHE_LIMIT_OPTIONS: Array<{value: number; label: string}> = [
  {value: 0, label: 'Без ограничений'},
  {value: 64 * 1024 * 1024 * 1024, label: '64 ГБ'},
  {value: 32 * 1024 * 1024 * 1024, label: '32 ГБ'},
  {value: 16 * 1024 * 1024 * 1024, label: '16 ГБ'},
  {value: 4 * 1024 * 1024 * 1024, label: '4 ГБ'},
];

export const KEEP_MEDIA_OPTIONS: Array<{value: KeepMediaPeriod; label: string}> = [
  {value: 'forever', label: 'Всегда'},
  {value: '30d', label: '30 дней'},
  {value: '7d', label: '7 дней'},
];

export function loadMediaCacheSettings(): MediaCacheSettings {
  try {
    const raw = localStorage.getItem(CACHE_SETTINGS_KEY);
    if (!raw) return {...DEFAULT_MEDIA_CACHE_SETTINGS};
    const parsed = JSON.parse(raw) as Partial<MediaCacheSettings> | null;
    const maxBytes =
      typeof parsed?.maxBytes === 'number' && Number.isFinite(parsed.maxBytes) && parsed.maxBytes >= 0
        ? parsed.maxBytes
        : DEFAULT_MEDIA_CACHE_SETTINGS.maxBytes;
    const keepMedia: KeepMediaPeriod =
      parsed?.keepMedia === '7d' || parsed?.keepMedia === '30d' || parsed?.keepMedia === 'forever'
        ? parsed.keepMedia
        : DEFAULT_MEDIA_CACHE_SETTINGS.keepMedia;
    return {maxBytes, keepMedia};
  } catch {
    return {...DEFAULT_MEDIA_CACHE_SETTINGS};
  }
}

export function saveMediaCacheSettings(settings: MediaCacheSettings): void {
  try {
    localStorage.setItem(CACHE_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

function computeHotUrlCacheLimit(): number {
  if (typeof navigator === 'undefined') return 1600;
  const mem = (navigator as Navigator & {deviceMemory?: number}).deviceMemory;
  if (typeof mem === 'number' && Number.isFinite(mem)) {
    if (mem >= 8) return 2400;
    if (mem >= 4) return 1800;
    if (mem >= 2) return 1200;
  }
  return 1600;
}

const MAX_HOT_URL_CACHE = computeHotUrlCacheLimit();

export type MediaCategory =
  | 'photos'
  | 'videos'
  | 'voice'
  | 'stickers'
  | 'files'
  | 'other';

export type StorageDisplayCategory =
  | 'photos'
  | 'videos'
  | 'voice'
  | 'stickers'
  | 'files';

export interface CachedMediaRecord {
  key: string;
  category: MediaCategory;
  mimeType: string;
  size: number;
  buffer: ArrayBuffer;
  updatedAt: number;
}

export interface FullStorageStats {
  totalBytes: number;
  photosBytes: number;
  videosBytes: number;
  voiceBytes: number;
  stickersBytes: number;
  filesBytes: number;
  systemAndDbBytes: number; // legacy field kept for compatibility (equals 0 when only clearable caches are counted)
}

export interface StorageStats {
  totalBytes: number;
  photosBytes: number;
  videosBytes: number;
  voiceBytes: number;
  stickersBytes: number;
  filesBytes: number;
  otherBytes: number;
  systemAndDbBytes: number;
  counts: Record<MediaCategory, number>;
}

const TEMP_LOCAL_CACHE_PREFIXES = [
  'luna_media_cache_',
  'luna_thumb_cache_',
  'tg_media_cache_',
  'luna_sticker_cache_',
  'luna_gift_cache_',
  'luna_avatar_cache_',
];

function classifyStorageCategory(
  category: MediaCategory | undefined,
  key = '',
  mimeType = ''
): StorageDisplayCategory {
  const k = key.toLowerCase();
  const m = mimeType.toLowerCase();

  if (
    category === 'stickers' ||
    k.includes('sticker') ||
    k.includes('gift') ||
    k.endsWith('.tgs') ||
    m.includes('tgsticker') ||
    m.includes('webp') && (k.includes('pack') || k.includes('emoji'))
  ) {
    return 'stickers';
  }
  if (
    category === 'videos' ||
    k.startsWith('video_') ||
    k.startsWith('round_') ||
    k.includes('round_video') ||
    k.includes('video_note') ||
    m.startsWith('video/')
  ) {
    return 'videos';
  }
  if (
    category === 'voice' ||
    k.startsWith('voice_') ||
    k.startsWith('audio_') ||
    k.includes('/audio') ||
    m.startsWith('audio/')
  ) {
    return 'voice';
  }
  if (
    category === 'photos' ||
    k.startsWith('photo_') ||
    k.includes('/photo') ||
    (m.startsWith('image/') && !k.includes('avatar') && !k.includes('profile'))
  ) {
    return 'photos';
  }
  if (
    category === 'files' ||
    k.startsWith('document_') ||
    k.startsWith('file_') ||
    k.includes('avatar') ||
    k.includes('profile')
  ) {
    return 'files';
  }
  if (category === 'other') {
    return 'stickers';
  }
  return 'files';
}

const PROTECTED_STICKER_PREFIXES = [
  'tgs_sticker_',
  'sticker_',
  'sticker_thumb_',
  'custom_emoji_',
  'luna_sticker_sets_cache_',
  'luna_emoji_packs_cache_',
];

/**
 * Returns true for stickers, animated stickers (.tgs/.webm), sticker thumbnails,
 * custom emojis, and sticker pack metadata that are permanently kept in storage
 * and cannot be deleted from "Данные и память".
 */
export function isProtectedStickerCacheKey(key?: string, category?: MediaCategory): boolean {
  if (category === 'stickers') return true;
  if (!key) return false;
  return PROTECTED_STICKER_PREFIXES.some((prefix) => key.startsWith(prefix));
}

const PROTECTED_PLAYLIST_PREFIXES = [
  'luna_user_playlist_',
  'luna_music_catalog_',
  'playlist_cover_',
];

/**
 * Returns true for user playlists, playlist play modes, music catalog metadata,
 * and playlist cover entries that are permanently preserved in storage.
 */
export function isProtectedPlaylistCacheKey(key?: string): boolean {
  if (!key) return false;
  return PROTECTED_PLAYLIST_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function isTempLocalCacheKey(key: string): boolean {
  if (
    !key ||
    PROTECTED_AUTH_KEYS.has(key) ||
    key.startsWith('tg_session_') ||
    isProtectedStickerCacheKey(key) ||
    isProtectedPlaylistCacheKey(key)
  ) {
    return false;
  }
  return TEMP_LOCAL_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

const PROTECTED_AUTH_KEYS = new Set([
  'luna_accounts_v1',
  'luna_active_account_id',
  'tg_accounts_list',
  'tg_active_slot_id',
  'luna_sticker_sets_cache_v1',
  'luna_emoji_packs_cache_v1',
  'luna_user_playlist_v1',
  'luna_user_playlist_mode_v1',
]);

let dbPromise: Promise<IDBDatabase> | null = null;
const activeBlobUrls = new Map<string, string>();
const hotUrlCache = new Map<string, string>();
const inFlightDownloads = new Map<string, Promise<string>>();

function rememberHotUrl(cacheKey: string, url: string): string {
  if (hotUrlCache.has(cacheKey)) {
    hotUrlCache.delete(cacheKey);
  } else if (hotUrlCache.size >= MAX_HOT_URL_CACHE) {
    const oldestKey = hotUrlCache.keys().next().value;
    if (oldestKey) hotUrlCache.delete(oldestKey);
  }
  hotUrlCache.set(cacheKey, url);
  return url;
}

function openMediaDB(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB недоступна в этой среде'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, {keyPath: 'key'});
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });

  return dbPromise;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б';
  if (bytes < 1024) return `${Math.round(bytes)} Б`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} КБ`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} МБ`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} ГБ`;
}

function arrayBufferToDataUrl(buffer: ArrayBuffer, mimeType: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([buffer], {type: mimeType || 'application/octet-stream'});
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Не удалось преобразовать файл в data URL'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

function toSafeArrayBuffer(raw: unknown): ArrayBuffer | null {
  if (!raw) return null;
  if (raw instanceof ArrayBuffer) {
    return raw.slice(0);
  }
  if (raw instanceof Uint8Array) {
    const copy = new Uint8Array(raw.byteLength);
    copy.set(raw);
    return copy.buffer;
  }
  if (ArrayBuffer.isView(raw)) {
    const view = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    const copy = new Uint8Array(view.byteLength);
    copy.set(view);
    return copy.buffer;
  }
  if (typeof raw === 'string') {
    const buf = Buffer.from(raw);
    const copy = new Uint8Array(buf.byteLength);
    copy.set(buf);
    return copy.buffer;
  }
  return null;
}

async function bufferToPlayableUrl(
  cacheKey: string,
  buffer: ArrayBuffer,
  mimeType: string
): Promise<string> {
  const safeMime = mimeType || 'application/octet-stream';
  const existingHot = hotUrlCache.get(cacheKey);
  if (existingHot) return existingHot;
  // On native Android WebView keep data: URL for small files (< 4 MB) so URLs survive transitions.
  // On web use zero-copy blob: URLs to avoid slow Base64 encoding and cut memory overhead by 33%.
  if (Capacitor.isNativePlatform() && buffer.byteLength < DATA_URL_THRESHOLD_BYTES) {
    const dataUrl = await arrayBufferToDataUrl(buffer, safeMime);
    return rememberHotUrl(cacheKey, dataUrl);
  }
  const existingBlobUrl = activeBlobUrls.get(cacheKey);
  if (existingBlobUrl) return rememberHotUrl(cacheKey, existingBlobUrl);
  const blobUrl = URL.createObjectURL(new Blob([buffer], {type: safeMime}));
  activeBlobUrls.set(cacheKey, blobUrl);
  return rememberHotUrl(cacheKey, blobUrl);
}

export async function saveMediaToCache(
  key: string,
  buffer: ArrayBuffer,
  mimeType: string,
  category: MediaCategory
): Promise<void> {
  if (!key || !buffer || buffer.byteLength === 0) return;
  try {
    const db = await openMediaDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: CachedMediaRecord = {
        key,
        category,
        mimeType: mimeType || 'application/octet-stream',
        size: buffer.byteLength,
        buffer,
        updatedAt: Date.now(),
      };
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('[Storage] Ошибка сохранения медиа в IndexedDB:', err);
  }
}

export async function getMediaRecordFromCache(
  key: string
): Promise<CachedMediaRecord | null> {
  if (!key) return null;
  try {
    const db = await openMediaDB();
    const record = await new Promise<CachedMediaRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result as CachedMediaRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!record || !record.buffer || record.buffer.byteLength === 0) return null;
    return record;
  } catch {
    return null;
  }
}

export async function getMediaFromCache(key: string): Promise<string | null> {
  if (!key) return null;
  const hot = hotUrlCache.get(key);
  if (hot) return hot;
  const record = await getMediaRecordFromCache(key);
  if (!record) return null;
  try {
    return await bufferToPlayableUrl(key, record.buffer, record.mimeType);
  } catch {
    return null;
  }
}

export async function saveAndResolveMediaCacheUrl(
  key: string,
  buffer: ArrayBuffer,
  mimeType: string,
  category: MediaCategory
): Promise<string> {
  const safeMime = mimeType || 'application/octet-stream';
  void saveMediaToCache(key, buffer, safeMime, category);
  return bufferToPlayableUrl(key, buffer, safeMime);
}

export async function preloadCachedMediaByPrefix(
  prefix: string,
  limit = 600
): Promise<Array<{key: string; url: string}>> {
  if (!prefix) return [];
  const results: Array<{key: string; url: string}> = [];
  try {
    const db = await openMediaDB();
    const records = await new Promise<CachedMediaRecord[]>((resolve, reject) => {
      const matched: CachedMediaRecord[] = [];
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor || matched.length >= limit) {
          resolve(matched);
          return;
        }
        const rec = cursor.value as CachedMediaRecord | undefined;
        if (
          rec &&
          typeof rec.key === 'string' &&
          rec.key.startsWith(prefix) &&
          rec.buffer &&
          rec.buffer.byteLength > 0
        ) {
          matched.push(rec);
        }
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });

    for (const rec of records) {
      try {
        const url = await bufferToPlayableUrl(rec.key, rec.buffer, rec.mimeType);
        results.push({key: rec.key, url});
      } catch {
        // skip corrupted cache entry
      }
    }
  } catch {
    // ignore IndexedDB preload errors
  }
  return results;
}

export async function getCachedMediaBlob(key: string): Promise<Blob | null> {
  const record = await getMediaRecordFromCache(key);
  if (!record) return null;
  return new Blob([record.buffer], {
    type: record.mimeType || 'application/octet-stream',
  });
}

export async function deleteMediaFromCache(key: string): Promise<void> {
  if (!key || isProtectedStickerCacheKey(key)) return;
  hotUrlCache.delete(key);
  const existingBlobUrl = activeBlobUrls.get(key);
  if (existingBlobUrl) {
    try {
      if (existingBlobUrl.startsWith('blob:')) URL.revokeObjectURL(existingBlobUrl);
    } catch {
      // ignore
    }
    activeBlobUrls.delete(key);
  }
  try {
    const db = await openMediaDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

function isRetryableDownloadError(err: unknown): boolean {
  if (!err) return false;
  const msg = String(
    (err as {errorMessage?: string; message?: string})?.errorMessage ||
      (err as {message?: string})?.message ||
      err
  ).toUpperCase();
  return (
    msg.includes('FILE_MIGRATE') ||
    msg.includes('TIMEOUT') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('DISCONNECT') ||
    msg.includes('CONNECTION') ||
    msg.includes('SOCKET') ||
    msg.includes('NETWORK') ||
    msg.includes('ABORT') ||
    msg.includes('EMPTY') ||
    msg.includes('FILE_REFERENCE') ||
    msg.includes('FLOOD')
  );
}

function isFileReferenceError(err: unknown): boolean {
  if (!err) return false;
  const msg = String(
    (err as {errorMessage?: string; message?: string})?.errorMessage ||
      (err as {message?: string})?.message ||
      err
  ).toUpperCase();
  return msg.includes('FILE_REFERENCE');
}

async function downloadRawWithRetry(
  client: TelegramClient,
  target: Api.Message | Api.TypeMessageMedia,
  options: {
    thumb?: number;
    priority?: WsDownloadPriority;
    timeoutMs?: number;
    onProgress?: (percent: number) => void;
    refreshTarget?: () => Promise<Api.Message | Api.TypeMessageMedia | null>;
  }
): Promise<ArrayBuffer> {
  let lastError: unknown = null;
  let currentTarget = target;
  let refreshedOnce = false;
  const priority = options.priority ?? 'normal';
  const timeoutMs = options.timeoutMs ?? 25_000;

  for (let attempt = 0; attempt <= MAX_DOWNLOAD_RETRIES; attempt++) {
    try {
      if (!client.connected) {
        await Promise.race([
          client.connect().catch(() => {}),
          new Promise<void>((resolve) => window.setTimeout(resolve, 10_000)),
        ]);
      }
      const downloadOptions = {
        workers: 1, // Avoids multi-socket drops across DC1..DC5 on Android WebView
        ...(typeof options.thumb === 'number' ? {thumb: options.thumb} : {}),
        progressCallback: options.onProgress
          ? (received: unknown, total: unknown) => {
              const r = Number(received);
              const t = Number(total);
              if (t > 0 && Number.isFinite(r) && Number.isFinite(t)) {
                const pct = Math.min(100, Math.max(0, Math.round((r / t) * 100)));
                options.onProgress?.(pct);
              }
            }
          : undefined,
      } as Parameters<TelegramClient['downloadMedia']>[1];

      const raw = await enqueueWsDownload(
        () => client.downloadMedia(currentTarget as never, downloadOptions),
        priority,
        timeoutMs
      );

      const arrayBuffer = toSafeArrayBuffer(raw);
      if (!arrayBuffer || arrayBuffer.byteLength === 0) {
        throw new Error('EMPTY: Не удалось скачать медиафайл с сервера Telegram');
      }
      return arrayBuffer;
    } catch (err) {
      lastError = err;
      if (attempt < MAX_DOWNLOAD_RETRIES && isRetryableDownloadError(err)) {
        if (!refreshedOnce && isFileReferenceError(err) && options.refreshTarget) {
          refreshedOnce = true;
          try {
            const fresh = await options.refreshTarget();
            if (fresh) {
              currentTarget = fresh;
            }
          } catch {
            // continue with normal backoff retry
          }
        }
        await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
        continue;
      }
      break;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Не удалось скачать медиафайл с сервера Telegram');
}

export async function downloadAndCacheTelegramMedia(
  client: TelegramClient,
  message: Api.Message | Api.TypeMessageMedia,
  cacheKey: string,
  mimeType: string,
  category: MediaCategory,
  onProgress?: (percent: number) => void,
  thumbIndex?: number,
  priority: WsDownloadPriority = 'normal',
  refreshTarget?: () => Promise<Api.Message | Api.TypeMessageMedia | null>
): Promise<string> {
  const safeMime = mimeType || 'application/octet-stream';

  // 0. Check instant in-memory URL cache (no IndexedDB round-trip)
  const hotUrl = hotUrlCache.get(cacheKey);
  if (hotUrl) {
    onProgress?.(100);
    return hotUrl;
  }

  // 1. Always check persistent IndexedDB cache first (works offline & across restarts)
  const cachedUrl = await getMediaFromCache(cacheKey);
  if (cachedUrl) {
    onProgress?.(100);
    return cachedUrl;
  }

  // 2. Deduplicate concurrent downloads for the same media key
  const existingFlight = inFlightDownloads.get(cacheKey);
  if (existingFlight) {
    return existingFlight;
  }

  const extractKnownMediaSize = (target: Api.Message | Api.TypeMessageMedia): number => {
    const media = target instanceof Api.Message ? target.media : target;
    if (media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document) {
      const sz = Number(media.document.size ?? 0);
      return Number.isFinite(sz) && sz > 0 ? sz : 0;
    }
    return 0;
  };

  const knownSize = extractKnownMediaSize(message);
  const effectivePriority: WsDownloadPriority =
    priority === 'high' ||
    category === 'stickers' ||
    typeof thumbIndex === 'number' ||
    (knownSize > 0 && knownSize <= SMALL_ASSET_PRIORITY_BYTES)
      ? 'high'
      : priority;

  const flight = (async () => {
    try {
      const arrayBuffer = await downloadRawWithRetry(client, message, {
        thumb: thumbIndex,
        priority: effectivePriority,
        timeoutMs: category === 'videos' ? 90_000 : category === 'files' ? 60_000 : 25_000,
        onProgress,
        refreshTarget,
      });

      // Persist to IndexedDB in background so photos render immediately after download finishes
      void saveMediaToCache(cacheKey, arrayBuffer, safeMime, category);
      onProgress?.(100);
      return await bufferToPlayableUrl(cacheKey, arrayBuffer, safeMime);
    } finally {
      inFlightDownloads.delete(cacheKey);
    }
  })();

  inFlightDownloads.set(cacheKey, flight);
  return flight;
}

export async function downloadAndCacheTelegramMediaBlob(
  client: TelegramClient,
  message: Api.Message | Api.TypeMessageMedia,
  cacheKey: string,
  mimeType: string,
  category: MediaCategory,
  onProgress?: (percent: number) => void
): Promise<Blob> {
  const safeMime = mimeType || 'application/octet-stream';

  const cachedBlob = await getCachedMediaBlob(cacheKey);
  if (cachedBlob && cachedBlob.size > 0) {
    onProgress?.(100);
    return cachedBlob;
  }

  const arrayBuffer = await downloadRawWithRetry(client, message, {
    priority: 'high',
    onProgress,
  });
  await saveMediaToCache(cacheKey, arrayBuffer, safeMime, category);
  onProgress?.(100);
  return new Blob([arrayBuffer], {type: safeMime});
}

// ==================== ANDROID-SAFE VOICE & VIDEO SENDING ====================

export function normalizeVideoMimeType(rawMime?: string): string {
  const lower = (rawMime || '').toLowerCase();
  if (lower.includes('webm')) return 'video/webm';
  // Force video/mp4 for MP4/MOV/generic Android content streams so WebView plays reliably
  return 'video/mp4';
}

/**
 * Sends a genuine Telegram Voice Note (ГС) with voice: true, forceDocument: false,
 * and normalized voice.ogg filename so GramJS sets audio/ogg instead of octet-stream.
 */
export async function sendVoiceMessageAndroid(
  client: TelegramClient,
  peer: Api.TypeInputPeer,
  audioBlob: Blob,
  durationSeconds: number,
  waveformBytes?: Uint8Array,
  replyTo?: number
) {
  const arrayBuffer = await audioBlob.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  // Use CustomFile with voice.ogg so GramJS resolves mimeType to audio/ogg on Android WebView
  const file = new CustomFile('voice.ogg', buffer.length, '', buffer);

  return await client.sendFile(peer as never, {
    file,
    replyTo,
    forceDocument: false,
    voiceNote: true,
    workers: 1,
    attributes: [
      new Api.DocumentAttributeAudio({
        voice: true,
        duration: Math.max(1, Math.round(durationSeconds)),
        waveform: waveformBytes ? Buffer.from(waveformBytes) : undefined,
      }),
    ],
  });
}

export interface PreparedUploadFile {
  customFile: CustomFile;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}

/**
 * Converts a Blob or File into a Buffer-backed GramJS CustomFile with a guaranteed
 * safe file extension so GramJS always detects the correct media type and MIME.
 */
export async function prepareCustomUploadFile(
  input: File | Blob,
  fallbackBaseName: string,
  defaultExt: string
): Promise<PreparedUploadFile> {
  const arrayBuffer = await input.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (buffer.length === 0) {
    throw new Error('Файл пуст и не может быть отправлен');
  }

  const rawType = (input.type || '').toLowerCase();
  const rawName = input instanceof File && input.name ? input.name.trim() : '';
  const cleanExt = defaultExt.replace(/^\./, '').toLowerCase();

  let ext = cleanExt;
  let mimeType = rawType;

  if (cleanExt === 'jpg' || cleanExt === 'jpeg' || cleanExt === 'png') {
    const match = rawName.match(/\.(jpg|jpeg|png)$/i);
    ext = match ? match[1].toLowerCase() : 'jpg';
    mimeType = ext === 'png' ? 'image/png' : 'image/jpeg';
  } else if (cleanExt === 'mp4' || cleanExt === 'webm') {
    const isWebm = rawType.includes('webm') || /\.webm$/i.test(rawName);
    ext = isWebm ? 'webm' : 'mp4';
    mimeType = isWebm ? 'video/webm' : 'video/mp4';
  } else {
    const match = rawName.match(/\.([a-z0-9]{1,8})$/i);
    ext = match ? match[1].toLowerCase() : cleanExt;
    if (!mimeType) {
      mimeType = 'application/octet-stream';
    }
  }

  const strippedBase = rawName
    ? rawName.replace(/\.[a-z0-9]{1,8}$/i, '').replace(/[^\w.-]+/g, '_')
    : '';
  const baseName =
    strippedBase && strippedBase.length > 0 ? strippedBase : fallbackBaseName;
  const fileName = `${baseName}.${ext}`;

  const customFile = new CustomFile(fileName, buffer.length, '', buffer);
  return {customFile, fileName, mimeType, buffer};
}

export class UploadCancelledError extends Error {
  constructor(message = 'UPLOAD_CANCELLED') {
    super(message);
    this.name = 'UploadCancelledError';
  }
}

export function isUploadCancelledError(err: unknown): boolean {
  if (err instanceof UploadCancelledError) return true;
  if (err instanceof Error) {
    if (err.name === 'UploadCancelledError') return true;
    if (err.message === 'UPLOAD_CANCELLED' || err.message === 'USER_CANCELED') {
      return true;
    }
  }
  return false;
}

export function createCancellableProgress(
  onProgress?: (percent: number) => void,
  signal?: AbortSignal
): {
  callback: ((progress: number) => void) & {isCanceled?: boolean};
  cleanup: () => void;
} {
  const callback: ((progress: number) => void) & {isCanceled?: boolean} = (
    progress: number
  ) => {
    if (signal?.aborted) {
      callback.isCanceled = true;
      throw new UploadCancelledError();
    }
    if (onProgress) {
      onProgress(Math.min(100, Math.max(0, Math.round(progress * 100))));
    }
  };
  const onAbort = () => {
    callback.isCanceled = true;
  };
  if (signal) {
    if (signal.aborted) {
      callback.isCanceled = true;
    } else {
      signal.addEventListener('abort', onAbort, {once: true});
    }
  }
  const cleanup = () => {
    if (signal) {
      signal.removeEventListener('abort', onAbort);
    }
  };
  return {callback, cleanup};
}

/**
 * Sends a genuine streamable Telegram video or round video note with exact mimeType,
 * real dimensions/duration, optional JPEG thumb (uploaded separately to avoid GramJS's
 * CustomFile thumb bug), and guaranteed filename extension.
 */
export async function sendVideoMessageAndroid(
  client: TelegramClient,
  peer: Api.TypeInputPeer,
  videoFile: File | Blob,
  caption: string,
  duration: number,
  width: number,
  height: number,
  thumbFile?: File | Blob,
  replyTo?: number,
  onProgress?: (percent: number) => void,
  roundMessage = false,
  abortSignal?: AbortSignal
) {
  const progressCtrl = createCancellableProgress(onProgress, abortSignal);
  try {
    if (abortSignal?.aborted) throw new UploadCancelledError();

    const fallbackName = roundMessage ? 'video_note' : 'video';
    const rawMime = (videoFile.type || '').toLowerCase();
    const rawName = videoFile instanceof File ? videoFile.name : '';
    const defaultExt =
      rawMime.includes('webm') || /\.webm$/i.test(rawName) ? 'webm' : 'mp4';

    const prepared = await prepareCustomUploadFile(
      videoFile,
      fallbackName,
      defaultExt
    );
    if (abortSignal?.aborted) throw new UploadCancelledError();

    const uploadedFile = await client.uploadFile({
      file: prepared.customFile,
      workers: 1,
      onProgress: progressCtrl.callback,
    });
    if (abortSignal?.aborted) throw new UploadCancelledError();

    let uploadedThumb: Api.InputFile | Api.InputFileBig | undefined;
    if (thumbFile && thumbFile.size > 0) {
      try {
        const preparedThumb = await prepareCustomUploadFile(
          thumbFile,
          'thumb',
          'jpg'
        );
        if (abortSignal?.aborted) throw new UploadCancelledError();
        uploadedThumb = await client.uploadFile({
          file: preparedThumb.customFile,
          workers: 1,
          onProgress: progressCtrl.callback,
        });
      } catch (thumbErr) {
        if (isUploadCancelledError(thumbErr) || abortSignal?.aborted) {
          throw new UploadCancelledError();
        }
        console.warn('[MTProto] Thumbnail upload skipped:', thumbErr);
      }
    }
    if (abortSignal?.aborted) throw new UploadCancelledError();

    const finalDuration = Math.max(1, Math.round(duration || 1));
    const finalW = roundMessage ? 360 : width > 0 ? Math.round(width) : 1280;
    const finalH = roundMessage ? 360 : height > 0 ? Math.round(height) : 720;

    const attributes: Api.TypeDocumentAttribute[] = [
      new Api.DocumentAttributeVideo({
        roundMessage: Boolean(roundMessage),
        duration: finalDuration,
        w: finalW,
        h: finalH,
        supportsStreaming: true,
      }),
    ];
    if (!roundMessage) {
      attributes.push(
        new Api.DocumentAttributeFilename({fileName: prepared.fileName})
      );
    }

    // Pass InputMediaUploadedDocument directly so GramJS preserves exact mimeType,
    // attributes (no injected DocumentAttributeAudio), and uploaded InputFile thumb.
    const media = new Api.InputMediaUploadedDocument({
      file: uploadedFile,
      thumb: uploadedThumb,
      mimeType: prepared.mimeType,
      attributes,
      forceFile: false,
    });

    return await client.sendFile(peer as never, {
      file: media,
      caption: roundMessage ? undefined : caption.trim() || undefined,
      replyTo,
      forceDocument: false,
      supportsStreaming: true,
      workers: 1,
    });
  } catch (err) {
    if (isUploadCancelledError(err) || abortSignal?.aborted) {
      throw new UploadCancelledError();
    }
    console.error(
      `[MTProto] Ошибка отправки ${roundMessage ? 'кружочка' : 'видео'}:`,
      err
    );
    throw err;
  } finally {
    progressCtrl.cleanup();
  }
}

// ==================== STORAGE STATS & CLEANUP (TELEGRAM-FOSS STYLE) ====================

async function measureCacheStorageBreakdown(): Promise<{
  bytes: Record<StorageDisplayCategory, number>;
  counts: Record<StorageDisplayCategory, number>;
}> {
  const bytes: Record<StorageDisplayCategory, number> = {
    photos: 0,
    videos: 0,
    voice: 0,
    stickers: 0,
    files: 0,
  };
  const counts: Record<StorageDisplayCategory, number> = {
    photos: 0,
    videos: 0,
    voice: 0,
    stickers: 0,
    files: 0,
  };
  if (typeof caches === 'undefined' || typeof caches.keys !== 'function') {
    return {bytes, counts};
  }
  try {
    const names = await caches.keys();
    for (const name of names) {
      try {
        const cache = await caches.open(name);
        const requests = await cache.keys();
        for (const req of requests) {
          try {
            const res = await cache.match(req);
            if (!res) continue;
            let sz = 0;
            const lenHeader = res.headers.get('content-length');
            if (lenHeader) {
              const parsed = Number(lenHeader);
              if (Number.isFinite(parsed) && parsed > 0) {
                sz = parsed;
              }
            }
            if (sz <= 0) {
              const blob = await res.clone().blob();
              sz = blob.size;
            }
            if (sz <= 0) continue;
            const contentType = res.headers.get('content-type') || '';
            const cat = classifyStorageCategory(undefined, `${name}/${req.url}`, contentType);
            bytes[cat] += sz;
            counts[cat] += 1;
          } catch {
            // ignore individual cached entry error
          }
        }
      } catch {
        // ignore inaccessible cache bucket
      }
    }
  } catch {
    // ignore CacheStorage errors
  }
  return {bytes, counts};
}

function measureTempLocalStorageBreakdown(): {
  bytes: Record<StorageDisplayCategory, number>;
  counts: Record<StorageDisplayCategory, number>;
} {
  const bytes: Record<StorageDisplayCategory, number> = {
    photos: 0,
    videos: 0,
    voice: 0,
    stickers: 0,
    files: 0,
  };
  const counts: Record<StorageDisplayCategory, number> = {
    photos: 0,
    videos: 0,
    voice: 0,
    stickers: 0,
    files: 0,
  };
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || '';
      if (!isTempLocalCacheKey(k)) continue;
      const v = localStorage.getItem(k) || '';
      const sz = (k.length + v.length) * 2;
      const cat = classifyStorageCategory(undefined, k);
      bytes[cat] += sz;
      counts[cat] += 1;
    }
  } catch {
    // ignore storage access errors
  }
  return {bytes, counts};
}

export async function clearCacheStorageBuckets(
  categories?: MediaCategory[]
): Promise<void> {
  if (typeof caches === 'undefined' || typeof caches.keys !== 'function') {
    return;
  }
  const clearAll = !categories || categories.length === 0;
  const targetSet = new Set<StorageDisplayCategory>(
    (categories || [])
      .map((c) => classifyStorageCategory(c))
      .filter((c) => c !== 'stickers')
  );
  try {
    const names = await caches.keys();
    await Promise.all(
      names.map(async (name) => {
        try {
          const cache = await caches.open(name);
          const requests = await cache.keys();
          for (const req of requests) {
            const res = await cache.match(req);
            const contentType = res?.headers.get('content-type') || '';
            const fullKey = `${name}/${req.url}`;
            const cat = classifyStorageCategory(undefined, fullKey, contentType);
            // Never delete protected stickers, animated stickers, or playlist cache
            if (
              cat === 'stickers' ||
              isProtectedStickerCacheKey(fullKey, cat) ||
              isProtectedPlaylistCacheKey(fullKey)
            ) {
              continue;
            }
            if (clearAll || targetSet.has(cat)) {
              await cache.delete(req).catch(() => false);
            }
          }
          const remaining = await cache.keys();
          if (remaining.length === 0) {
            await caches.delete(name).catch(() => false);
          }
        } catch {
          // ignore inaccessible bucket
        }
      })
    );
  } catch (e) {
    console.warn('[Storage] Ошибка очистки CacheStorage:', e);
  }
}

export async function getRealAndroidStorageStats(): Promise<FullStorageStats> {
  const stats = await getStorageStats();
  return {
    totalBytes: stats.totalBytes,
    photosBytes: stats.photosBytes,
    videosBytes: stats.videosBytes,
    voiceBytes: stats.voiceBytes,
    stickersBytes: stats.stickersBytes,
    filesBytes: stats.filesBytes,
    systemAndDbBytes: stats.systemAndDbBytes,
  };
}

export async function getStorageStats(
  runtimeExtras?: Partial<Record<StorageDisplayCategory, number>>
): Promise<StorageStats> {
  const bytes: Record<StorageDisplayCategory, number> = {
    photos: 0,
    videos: 0,
    voice: 0,
    stickers: 0,
    files: 0,
  };
  const counts: Record<MediaCategory, number> = {
    photos: 0,
    videos: 0,
    voice: 0,
    stickers: 0,
    files: 0,
    other: 0,
  };

  // 1. IndexedDB media cache (real stored blobs)
  try {
    const db = await openMediaDB();
    const records = await new Promise<CachedMediaRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as CachedMediaRecord[]) || []);
      req.onerror = () => reject(req.error);
    });

    for (const r of records) {
      const sz = r.size || (r.buffer ? r.buffer.byteLength : 0);
      const cat = classifyStorageCategory(r.category, r.key, r.mimeType);
      bytes[cat] += sz;
      counts[cat] += 1;
    }
  } catch (e) {
    console.warn('[Storage] Ошибка чтения статистики кэша:', e);
  }

  // 2. CacheStorage buckets
  const cacheBreakdown = await measureCacheStorageBreakdown();
  (['photos', 'videos', 'voice', 'stickers', 'files'] as StorageDisplayCategory[]).forEach(
    (cat) => {
      bytes[cat] += cacheBreakdown.bytes[cat];
      counts[cat] += cacheBreakdown.counts[cat];
    }
  );

  // 3. Temporary non-auth localStorage media cache entries
  const localBreakdown = measureTempLocalStorageBreakdown();
  (['photos', 'videos', 'voice', 'stickers', 'files'] as StorageDisplayCategory[]).forEach(
    (cat) => {
      bytes[cat] += localBreakdown.bytes[cat];
      counts[cat] += localBreakdown.counts[cat];
    }
  );

  // 4. Optional non-IndexedDB in-memory Map cache bytes (data URLs etc.)
  if (runtimeExtras) {
    (['photos', 'videos', 'voice', 'stickers', 'files'] as StorageDisplayCategory[]).forEach(
      (cat) => {
        const extra = Number(runtimeExtras[cat] || 0);
        if (extra > 0) {
          bytes[cat] += extra;
        }
      }
    );
  }

  const totalBytes =
    bytes.photos + bytes.videos + bytes.voice + bytes.stickers + bytes.files;

  return {
    totalBytes,
    photosBytes: bytes.photos,
    videosBytes: bytes.videos,
    voiceBytes: bytes.voice,
    stickersBytes: bytes.stickers,
    filesBytes: bytes.files,
    otherBytes: 0,
    systemAndDbBytes: 0,
    counts,
  };
}

export function revokeCachedBlobUrls(categories?: MediaCategory[]): void {
  const clearAll = !categories || categories.length === 0;
  const targetSet = new Set<StorageDisplayCategory>(
    (categories || [])
      .map((c) => classifyStorageCategory(c))
      .filter((c) => c !== 'stickers')
  );

  for (const [key, url] of activeBlobUrls.entries()) {
    const cat = classifyStorageCategory(undefined, key);
    if (
      cat === 'stickers' ||
      isProtectedStickerCacheKey(key, cat) ||
      isProtectedPlaylistCacheKey(key)
    ) {
      continue;
    }
    if (clearAll || targetSet.has(cat)) {
      try {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
      activeBlobUrls.delete(key);
    }
  }
  for (const key of Array.from(hotUrlCache.keys())) {
    const cat = classifyStorageCategory(undefined, key);
    if (
      cat === 'stickers' ||
      isProtectedStickerCacheKey(key, cat) ||
      isProtectedPlaylistCacheKey(key)
    ) {
      continue;
    }
    if (clearAll || targetSet.has(cat)) {
      hotUrlCache.delete(key);
    }
  }
}

export async function clearStorageCache(categories?: MediaCategory[]): Promise<void> {
  const clearAll = !categories || categories.length === 0;
  const targetSet = new Set<StorageDisplayCategory>(
    (categories || [])
      .map((c) => classifyStorageCategory(c))
      .filter((c) => c !== 'stickers')
  );

  try {
    const db = await openMediaDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          const val = cursor.value as CachedMediaRecord;
          const classified = classifyStorageCategory(val.category, val.key, val.mimeType);
          // Permanently preserve all saved stickers, animated stickers, custom emojis, and playlist cache
          const isProtected =
            classified === 'stickers' ||
            isProtectedStickerCacheKey(val.key, val.category) ||
            isProtectedPlaylistCacheKey(val.key);
          if (!isProtected && (clearAll || targetSet.has(classified))) {
            cursor.delete();
          }
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    console.warn('[Storage] Ошибка очистки IndexedDB кэша:', e);
  }

  await clearCacheStorageBuckets(categories);
  clearTemporaryWebStorageCaches(categories);
  revokeCachedBlobUrls(categories);
}

/**
 * Clears temporary media cache entries stored in localStorage / sessionStorage
 * (never touches auth credentials, saved stickers, sticker pack metadata, or user preferences).
 */
export function clearTemporaryWebStorageCaches(categories?: MediaCategory[]): void {
  const clearAll = !categories || categories.length === 0;
  const targetSet = new Set<StorageDisplayCategory>(
    (categories || [])
      .map((c) => classifyStorageCategory(c))
      .filter((c) => c !== 'stickers')
  );

  try {
    const sessionKeys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && (k.includes('media') || k.includes('cache') || k.includes('thumb'))) {
        const cat = classifyStorageCategory(undefined, k);
        if (
          cat === 'stickers' ||
          isProtectedStickerCacheKey(k, cat) ||
          isProtectedPlaylistCacheKey(k)
        ) {
          continue;
        }
        if (clearAll || targetSet.has(cat)) {
          sessionKeys.push(k);
        }
      }
    }
    for (const k of sessionKeys) sessionStorage.removeItem(k);
  } catch {
    // ignore
  }
  try {
    const localKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && isTempLocalCacheKey(k)) {
        const cat = classifyStorageCategory(undefined, k);
        if (
          cat === 'stickers' ||
          isProtectedStickerCacheKey(k, cat) ||
          isProtectedPlaylistCacheKey(k)
        ) {
          continue;
        }
        if (clearAll || targetSet.has(cat)) {
          localKeys.push(k);
        }
      }
    }
    for (const k of localKeys) localStorage.removeItem(k);
  } catch {
    // ignore
  }
}
