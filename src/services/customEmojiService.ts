import {Buffer} from 'buffer';
import {Api, TelegramClient} from 'teleproto';
import bigInt from 'big-integer';
import {inflate, ungzip} from 'pako';
import type {CustomEmojiEntityRef} from '../types/telegram';
import {enqueueWsDownload, type WsDownloadPriority} from './wsDownloadQueue';
import {getClosestStickerThumb} from './stickerAnimationService';
import {getMediaRecordFromCache, saveMediaToCache} from './androidMediaCache';
import {renderLottieFrameToDataUrl} from '../utils/lottieSvg';

export interface CustomEmojiMeta {
  id: string;
  doc?: Api.Document;
  alt: string;
  isFree: boolean;
  isTgs: boolean;
  isVideo: boolean;
  stickerset: Api.TypeInputStickerSet | null;
}

export interface EmojiPackSummary {
  id: string;
  accessHash: bigInt.BigInteger;
  title: string;
  shortName: string;
  count: number;
  installed: boolean;
  rawSet: Api.StickerSet;
  inputStickerSet: Api.TypeInputStickerSet;
  thumbDocId?: string;
}

interface PersistedEmojiEntry {
  id: string;
  snapshotUrl: string;
  alt: string;
  isFree: boolean;
  isTgs: boolean;
  isVideo: boolean;
  stickersetId?: string;
  stickersetAccessHash?: string;
  savedAt: number;
}

const IDB_NAME = 'luna_custom_emoji_cache_v2';
const IDB_STORE = 'emojis';
const IDB_MAX_ENTRIES = 600;

export type CustomEmojiAnimation =
  | {type: 'tgs'; data: object}
  | {type: 'webm'; url: string};

const MAX_LOTTIE_CACHE = 120;
const MAX_WEBM_CACHE = 80;

const docMetaCache = new Map<string, CustomEmojiMeta>();
const snapshotCache = new Map<string, string>();
const lottieDataCache = new Map<string, object>();
const webmUrlCache = new Map<string, string>();
const inFlightSnapshots = new Map<string, Promise<string | null>>();
const inFlightMedia = new Map<string, Promise<string | null>>();
const inFlightAnim = new Map<string, Promise<CustomEmojiAnimation | null>>();
const docWaiters = new Map<string, Set<(meta: CustomEmojiMeta | null) => void>>();
const pendingBatchIds = new Set<string>();
const highPriorityBatchIds = new Set<string>();
const failedDocRetryAt = new Map<string, number>();
const FAILED_DOC_RETRY_COOLDOWN_MS = 30_000;

function touchLruMap<V>(
  map: Map<string, V>,
  key: string,
  value: V,
  maxEntries: number,
  onEvict?: (val: V) => void
): void {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    const evicted = map.get(oldestKey);
    map.delete(oldestKey);
    if (evicted !== undefined) {
      try {
        onEvict?.(evicted);
      } catch {
        // ignore eviction cleanup error
      }
    }
  }
}

function decompressTgsToJson(bytes: Uint8Array): object {
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  let jsonStr = '';
  if (isGzip) {
    try {
      jsonStr = new TextDecoder('utf-8').decode(ungzip(bytes));
    } catch {
      jsonStr = new TextDecoder('utf-8').decode(inflate(bytes));
    }
  } else {
    jsonStr = new TextDecoder('utf-8').decode(bytes);
  }
  return JSON.parse(jsonStr) as object;
}
let batchTimer: number | null = null;
let activeClientRef: TelegramClient | null = null;

// In-memory + localStorage caches for instant 0ms emoji pack picker opening
const EMOJI_PACKS_STORAGE_KEY = 'luna_emoji_packs_cache_v1';
let cachedInstalledEmojiPacks: EmojiPackSummary[] = [];
let cachedInstalledEmojiHash: bigInt.BigInteger = bigInt(0);
let cachedFeaturedEmojiPacks: EmojiPackSummary[] = [];
let cachedFeaturedEmojiHash: bigInt.BigInteger = bigInt(0);
const cachedEmojiPackDocs = new Map<string, Api.Document[]>();

interface PersistedEmojiPackMeta {
  id: string;
  accessHash: string;
  title: string;
  shortName: string;
  count: number;
  installed: boolean;
  thumbDocId?: string;
}

function hydrateEmojiPackMetaFromStorage(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(EMOJI_PACKS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as {
      installed?: PersistedEmojiPackMeta[];
      featured?: PersistedEmojiPackMeta[];
    };
    const toSummary = (p: PersistedEmojiPackMeta): EmojiPackSummary | null => {
      if (!p?.id || !p?.accessHash) return null;
      try {
        const idBig = bigInt(p.id);
        const hashBig = bigInt(p.accessHash);
        const rawSet = new Api.StickerSet({
          id: idBig,
          accessHash: hashBig,
          title: p.title || '',
          shortName: p.shortName || '',
          count: Number(p.count) || 0,
          hash: 0,
          thumbDocumentId: p.thumbDocId ? bigInt(p.thumbDocId) : undefined,
        });
        return {
          id: p.id,
          accessHash: hashBig,
          title: p.title || '',
          shortName: p.shortName || '',
          count: Number(p.count) || 0,
          installed: Boolean(p.installed),
          rawSet,
          inputStickerSet: new Api.InputStickerSetID({
            id: idBig,
            accessHash: hashBig,
          }),
          thumbDocId: p.thumbDocId,
        };
      } catch {
        return null;
      }
    };
    if (Array.isArray(parsed?.installed) && cachedInstalledEmojiPacks.length === 0) {
      cachedInstalledEmojiPacks = parsed.installed
        .map(toSummary)
        .filter((x): x is EmojiPackSummary => Boolean(x));
    }
    if (Array.isArray(parsed?.featured) && cachedFeaturedEmojiPacks.length === 0) {
      cachedFeaturedEmojiPacks = parsed.featured
        .map(toSummary)
        .filter((x): x is EmojiPackSummary => Boolean(x));
    }
  } catch {
    // ignore storage parse failures
  }
}

function persistEmojiPackMetaToStorage(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const serialize = (list: EmojiPackSummary[]): PersistedEmojiPackMeta[] =>
      list.slice(0, 60).map((p) => ({
        id: p.id,
        accessHash: p.accessHash.toString(),
        title: p.title,
        shortName: p.shortName,
        count: p.count,
        installed: p.installed,
        thumbDocId: p.thumbDocId,
      }));
    localStorage.setItem(
      EMOJI_PACKS_STORAGE_KEY,
      JSON.stringify({
        installed: serialize(cachedInstalledEmojiPacks),
        featured: serialize(cachedFeaturedEmojiPacks),
      })
    );
  } catch {
    // ignore quota errors
  }
}

if (typeof window !== 'undefined') {
  hydrateEmojiPackMetaFromStorage();
}

export function getCachedInstalledEmojiPacks(): EmojiPackSummary[] {
  return cachedInstalledEmojiPacks.slice();
}

export function getCachedFeaturedEmojiPacks(): EmojiPackSummary[] {
  return cachedFeaturedEmojiPacks.slice();
}

export function getCachedEmojiPackDocs(packId: string): Api.Document[] | null {
  return cachedEmojiPackDocs.get(packId) ?? null;
}

export function setCachedEmojiPackDocs(packId: string, docs: Api.Document[]): void {
  if (!packId) return;
  cachedEmojiPackDocs.set(packId, docs);
}

let hydrated = false;
let hydratePromise: Promise<void> | null = null;
const hydrateListeners = new Set<() => void>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openEmojiDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, {keyPath: 'id'});
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function hydrateFromIdb(): Promise<void> {
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    const db = await openEmojiDb();
    if (!db) {
      hydrated = true;
      return;
    }
    try {
      const entries = await new Promise<PersistedEmojiEntry[]>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result as PersistedEmojiEntry[]) || []);
        req.onerror = () => resolve([]);
      });
      for (const e of entries) {
        if (!e || !e.id || !e.snapshotUrl) continue;
        if (!snapshotCache.has(e.id)) {
          snapshotCache.set(e.id, e.snapshotUrl);
        }
        if (!docMetaCache.has(e.id)) {
          let stickerset: Api.TypeInputStickerSet | null = null;
          if (e.stickersetId && e.stickersetAccessHash) {
            try {
              stickerset = new Api.InputStickerSetID({
                id: bigInt(e.stickersetId),
                accessHash: bigInt(e.stickersetAccessHash),
              });
            } catch {
              stickerset = null;
            }
          }
          docMetaCache.set(e.id, {
            id: e.id,
            alt: e.alt || '✨',
            isFree: Boolean(e.isFree),
            isTgs: Boolean(e.isTgs),
            isVideo: Boolean(e.isVideo),
            stickerset,
          });
        }
      }
      // Trim oldest entries in the background if cache exceeds cap
      if (entries.length > IDB_MAX_ENTRIES) {
        const sorted = entries.slice().sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0));
        const toDelete = sorted.slice(0, entries.length - IDB_MAX_ENTRIES);
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        for (const item of toDelete) {
          store.delete(item.id);
        }
      }
    } catch {
      // ignore IDB read failures
    } finally {
      hydrated = true;
      for (const cb of hydrateListeners) {
        try {
          cb();
        } catch {
          // ignore
        }
      }
      hydrateListeners.clear();
    }
  })();
  return hydratePromise;
}

// Start hydrating immediately on module load so emojis appear instantly on re-entry
if (typeof window !== 'undefined') {
  void hydrateFromIdb();
}

export function subscribeCustomEmojiCacheHydrated(cb: () => void): () => void {
  if (hydrated) return () => {};
  hydrateListeners.add(cb);
  void hydrateFromIdb();
  return () => {
    hydrateListeners.delete(cb);
  };
}

const pendingIdbWrites = new Map<string, PersistedEmojiEntry>();
let idbFlushTimer: number | null = null;

function scheduleIdbFlush(): void {
  if (idbFlushTimer !== null) return;
  idbFlushTimer = window.setTimeout(() => {
    idbFlushTimer = null;
    if (pendingIdbWrites.size === 0) return;
    const batch = Array.from(pendingIdbWrites.values());
    pendingIdbWrites.clear();
    void openEmojiDb().then((db) => {
      if (!db) return;
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        for (const entry of batch) {
          store.put(entry);
        }
      } catch {
        // ignore quota errors
      }
    });
  }, 150);
}

function persistEmojiEntry(meta: CustomEmojiMeta, snapshotUrl: string): void {
  if (!snapshotUrl || !snapshotUrl.startsWith('data:image/')) return;
  let stickersetId: string | undefined;
  let stickersetAccessHash: string | undefined;
  if (meta.stickerset instanceof Api.InputStickerSetID) {
    stickersetId = meta.stickerset.id.toString();
    stickersetAccessHash = meta.stickerset.accessHash.toString();
  }
  pendingIdbWrites.set(meta.id, {
    id: meta.id,
    snapshotUrl,
    alt: meta.alt || '✨',
    isFree: meta.isFree,
    isTgs: meta.isTgs,
    isVideo: meta.isVideo,
    stickersetId,
    stickersetAccessHash,
    savedAt: Date.now(),
  });
  scheduleIdbFlush();
}

const MAX_CONCURRENT_SNAPSHOTS = 4;
let activeSnapshotCount = 0;
let snapshotScheduled = false;
const snapshotQueue: Array<() => void> = [];

function scheduleSnapshotPump(delayMs = 0): void {
  if (snapshotScheduled || snapshotQueue.length === 0) return;
  if (delayMs <= 0) {
    pumpSnapshots();
    return;
  }
  snapshotScheduled = true;
  const run = () => {
    snapshotScheduled = false;
    pumpSnapshots();
  };
  if (typeof window !== 'undefined') {
    window.setTimeout(run, delayMs);
    return;
  }
  setTimeout(run, delayMs);
}

function pumpSnapshots(): void {
  while (activeSnapshotCount < MAX_CONCURRENT_SNAPSHOTS && snapshotQueue.length > 0) {
    const run = snapshotQueue.shift();
    if (run) {
      activeSnapshotCount += 1;
      run();
    }
  }
}

function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

function captureLottieFrame(
  docId: string,
  data: object,
  highPriority = false
): Promise<string | null> {
  const cached = snapshotCache.get(docId);
  if (cached) return Promise.resolve(cached);

  const pending = inFlightSnapshots.get(docId);
  if (pending) return pending;

  const px = highPriority ? 96 : 56;

  const promise = new Promise<string | null>((resolve) => {
    const task = () => {
      try {
        const url = renderLottieFrameToDataUrl(data, {
          frame: 0,
          width: px,
          height: px,
        });
        if (url && url.startsWith('data:image/')) {
          snapshotCache.set(docId, url);
          resolve(url);
          return;
        }
        resolve(null);
      } catch {
        resolve(null);
      } finally {
        inFlightSnapshots.delete(docId);
        activeSnapshotCount = Math.max(0, activeSnapshotCount - 1);
        scheduleSnapshotPump(0);
      }
    };
    if (highPriority) {
      snapshotQueue.unshift(task);
    } else {
      snapshotQueue.push(task);
    }
    scheduleSnapshotPump(0);
  });

  inFlightSnapshots.set(docId, promise);
  return promise;
}

function captureVideoFirstFrame(
  bytes: Uint8Array,
  mime: string,
  highPriority = false
): Promise<string | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  const maxPx = highPriority ? 96 : 56;
  return new Promise((resolve) => {
    const blob = new Blob([bytes.slice().buffer as ArrayBuffer], {type: mime});
    const url = URL.createObjectURL(blob);
    const video = document.createElement('video');
    let done = false;

    const finish = (result: string | null) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      video.pause();
      video.removeAttribute('src');
      try {
        video.load();
      } catch {
        // ignore
      }
      URL.revokeObjectURL(url);
      resolve(result);
    };

    const timer = window.setTimeout(() => finish(null), 1500);

    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.onloadeddata = () => {
      try {
        const w = Math.min(maxPx, Math.max(24, video.videoWidth || maxPx));
        const h = Math.min(maxPx, Math.max(24, video.videoHeight || maxPx));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(video, 0, 0, w, h);
        let dataUrl = canvas.toDataURL('image/webp', 0.86);
        if (!dataUrl || !dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/png');
        }
        finish(dataUrl && dataUrl.startsWith('data:image/') ? dataUrl : null);
      } catch {
        finish(null);
      }
    };
    video.onerror = () => finish(null);
    video.src = url;
  });
}

function toBytes(raw: unknown): Uint8Array | null {
  if (!raw) return null;
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(raw)) {
    return new Uint8Array(raw);
  }
  return null;
}

function detectImageMime(bytes: Uint8Array, fallbackMime: string): string {
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
    return 'image/webp';
  }
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    return 'image/jpeg';
  }
  return fallbackMime;
}

function parseCustomEmojiDoc(doc: Api.Document): CustomEmojiMeta {
  const id = doc.id.toString();
  let alt = '✨';
  let isFree = false;
  let stickerset: Api.TypeInputStickerSet | null = null;

  if (Array.isArray(doc.attributes)) {
    for (const attr of doc.attributes) {
      if (attr instanceof Api.DocumentAttributeCustomEmoji) {
        if (attr.alt) alt = attr.alt;
        isFree = Boolean(attr.free);
        if (attr.stickerset && !(attr.stickerset instanceof Api.InputStickerSetEmpty)) {
          stickerset = attr.stickerset;
        }
      } else if (attr instanceof Api.DocumentAttributeSticker && !stickerset) {
        if (attr.alt) alt = attr.alt;
        if (attr.stickerset && !(attr.stickerset instanceof Api.InputStickerSetEmpty)) {
          stickerset = attr.stickerset;
        }
      }
    }
  }

  return {
    id,
    doc,
    alt,
    isFree,
    isTgs: doc.mimeType === 'application/x-tgsticker',
    isVideo: doc.mimeType === 'video/webm',
    stickerset,
  };
}

export function registerCustomEmojiDocument(doc: Api.Document): CustomEmojiMeta {
  const meta = parseCustomEmojiDoc(doc);
  docMetaCache.set(meta.id, meta);
  failedDocRetryAt.delete(meta.id);
  const waiters = docWaiters.get(meta.id);
  if (waiters) {
    docWaiters.delete(meta.id);
    for (const cb of waiters) {
      try {
        cb(meta);
      } catch {
        // ignore listener error
      }
    }
  }
  return meta;
}

export function getCachedCustomEmojiMeta(docId: string): CustomEmojiMeta | null {
  return docMetaCache.get(docId) ?? null;
}

export function getCachedCustomEmojiSnapshot(docId: string): string | null {
  return snapshotCache.get(docId) ?? null;
}

export function evictCustomEmojiSnapshot(docId: string): void {
  snapshotCache.delete(docId);
  const meta = docMetaCache.get(docId);
  if (meta && !meta.doc) {
    docMetaCache.delete(docId);
  }
}

export function setCustomEmojiClient(client: TelegramClient | null): void {
  activeClientRef = client;
}

function flushDocBatch(): void {
  batchTimer = null;
  const client = activeClientRef;
  if (!client || pendingBatchIds.size === 0) {
    pendingBatchIds.clear();
    highPriorityBatchIds.clear();
    return;
  }

  // Send visible / high-priority custom emoji IDs first so they never wait behind offscreen ones
  const highIds: string[] = [];
  const restIds: string[] = [];
  for (const id of pendingBatchIds) {
    if (highPriorityBatchIds.has(id)) {
      highIds.push(id);
    } else {
      restIds.push(id);
    }
  }
  const allIds = highIds.concat(restIds);
  pendingBatchIds.clear();
  highPriorityBatchIds.clear();

  const CHUNK = 100;
  for (let i = 0; i < allIds.length; i += CHUNK) {
    const slice = allIds.slice(i, i + CHUNK);
    void (async () => {
      try {
        const bigIds = slice.map((id) => bigInt(id));
        if (!client.connected) {
          throw new Error('CLIENT_DISCONNECTED');
        }
        let timeoutId: number | null = null;
        const res = await Promise.race([
          client.invoke(
            new Api.messages.GetCustomEmojiDocuments({documentId: bigIds})
          ),
          new Promise<never>((_, reject) => {
            timeoutId = window.setTimeout(
              () => reject(new Error('CUSTOM_EMOJI_DOCS_TIMEOUT')),
              12_000
            );
          }),
        ]).finally(() => {
          if (timeoutId !== null) window.clearTimeout(timeoutId);
        });
        const seen = new Set<string>();
        if (Array.isArray(res)) {
          for (const item of res) {
            if (item instanceof Api.Document) {
              const meta = registerCustomEmojiDocument(item);
              failedDocRetryAt.delete(meta.id);
              seen.add(meta.id);
            }
          }
        }
        for (const id of slice) {
          if (!seen.has(id)) {
            failedDocRetryAt.set(id, Date.now() + FAILED_DOC_RETRY_COOLDOWN_MS);
            const waiters = docWaiters.get(id);
            if (waiters) {
              docWaiters.delete(id);
              for (const cb of waiters) {
                try {
                  cb(null);
                } catch {
                  // ignore
                }
              }
            }
          }
        }
      } catch {
        for (const id of slice) {
          failedDocRetryAt.set(id, Date.now() + 1_500);
          const waiters = docWaiters.get(id);
          if (waiters) {
            docWaiters.delete(id);
            for (const cb of waiters) {
              try {
                cb(null);
              } catch {
                // ignore
              }
            }
          }
        }
      }
    })();
  }
}

export function requestCustomEmojiMeta(
  client: TelegramClient | null,
  docId: string,
  highPriority = true,
  requireDoc = false
): Promise<CustomEmojiMeta | null> {
  if (!docId || !/^\d+$/.test(docId)) return Promise.resolve(null);
  const cached = docMetaCache.get(docId);
  if (cached?.doc) return Promise.resolve(cached);
  // If we only need a static preview and already have it from IDB, skip network fetch
  if (!requireDoc && cached && snapshotCache.has(docId)) return Promise.resolve(cached);
  const retryAt = failedDocRetryAt.get(docId);
  if (retryAt && Date.now() < retryAt) return Promise.resolve(null);

  if (client) activeClientRef = client;
  if (!activeClientRef) return Promise.resolve(null);

  return new Promise((resolve) => {
    let set = docWaiters.get(docId);
    if (!set) {
      set = new Set();
      docWaiters.set(docId, set);
    }
    set.add(resolve);
    pendingBatchIds.add(docId);
    if (highPriority) {
      highPriorityBatchIds.add(docId);
    }
    if (batchTimer === null) {
      batchTimer = window.setTimeout(flushDocBatch, 4);
    }
  });
}

/**
 * Loads a crisp STATIC preview image (data URL) for any custom emoji (.tgs, .webm, .webp, .png).
 * No live animation is ever kept in memory; results are persisted in IndexedDB for instant re-entry.
 */
export async function loadCustomEmojiSnapshot(
  client: TelegramClient,
  meta: CustomEmojiMeta,
  priority: WsDownloadPriority = 'high'
): Promise<string | null> {
  const existing = snapshotCache.get(meta.id);
  if (existing) return existing;

  if (!meta.doc) return null;

  const inflight = inFlightMedia.get(meta.id);
  if (inflight) return inflight;

  const doc = meta.doc;
  const isHigh = priority === 'high';
  const rawCacheKey = `custom_emoji_${meta.id}`;

  const decodeBytesToSnapshot = async (bytes: Uint8Array): Promise<string | null> => {
    if (!bytes || bytes.byteLength === 0) return null;

    if (meta.isTgs) {
      const parsed = decompressTgsToJson(bytes);
      touchLruMap(lottieDataCache, meta.id, parsed, MAX_LOTTIE_CACHE);
      const snapshotUrl = await captureLottieFrame(meta.id, parsed, isHigh);
      if (snapshotUrl) {
        persistEmojiEntry(meta, snapshotUrl);
        return snapshotUrl;
      }
      return null;
    }

    if (meta.isVideo) {
      const mime = doc.mimeType || 'video/webm';
      const frameUrl = await captureVideoFirstFrame(bytes, mime, isHigh);
      if (frameUrl) {
        snapshotCache.set(meta.id, frameUrl);
        persistEmojiEntry(meta, frameUrl);
        return frameUrl;
      }
      return null;
    }

    const mime = detectImageMime(bytes, doc.mimeType || 'image/webp');
    const dataUrl = bytesToDataUrl(bytes, mime);
    snapshotCache.set(meta.id, dataUrl);
    persistEmojiEntry(meta, dataUrl);
    return dataUrl;
  };

  const task = (async (): Promise<string | null> => {
    try {
      // 0. Check persistent raw-bytes cache before hitting the network
      try {
        const cachedRecord = await getMediaRecordFromCache(rawCacheKey);
        if (cachedRecord?.buffer && cachedRecord.buffer.byteLength > 0) {
          const decoded = await decodeBytesToSnapshot(new Uint8Array(cachedRecord.buffer));
          if (decoded) return decoded;
        }
      } catch {
        // ignore IDB read errors
      }

      if (!client.connected) return null;

      // 1. Instant 0ms path: embedded PhotoCachedSize bytes (zero network round-trip!)
      const closestThumb = getClosestStickerThumb(doc, 90);
      if (
        closestThumb?.thumb instanceof Api.PhotoCachedSize &&
        closestThumb.thumb.bytes &&
        closestThumb.thumb.bytes.length > 0
      ) {
        const inlineBytes = toBytes(closestThumb.thumb.bytes);
        if (inlineBytes && inlineBytes.byteLength > 32) {
          const mime = detectImageMime(inlineBytes, 'image/webp');
          const dataUrl = bytesToDataUrl(inlineBytes, mime);
          snapshotCache.set(meta.id, dataUrl);
          persistEmojiEntry(meta, dataUrl);
          return dataUrl;
        }
      }

      // 2. For high-priority .tgs emojis (big jumbo emojis), skip the slow extra remote thumb round-trip
      // because the .tgs vector file itself is usually tiny (2–8 KB) and renders crisper.
      const shouldTryRemoteThumb = Boolean(closestThumb) && !(isHigh && meta.isTgs);
      if (shouldTryRemoteThumb && closestThumb) {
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
            const mime = detectImageMime(thumbBytes, 'image/webp');
            const dataUrl = bytesToDataUrl(thumbBytes, mime);
            snapshotCache.set(meta.id, dataUrl);
            persistEmojiEntry(meta, dataUrl);
            return dataUrl;
          }
        } catch {
          // fall through immediately to full document download
        }
      }

      // 3. Full document download via VIP/fast lane
      const media = new Api.MessageMediaDocument({document: doc});
      const raw = await enqueueWsDownload(
        () =>
          client.downloadMedia(media, {
            workers: 1,
          } as Parameters<TelegramClient['downloadMedia']>[1]),
        priority,
        isHigh ? 8_000 : 12_000
      );
      const bytes = toBytes(raw);
      if (!bytes || bytes.byteLength === 0) return null;

      // Save raw bytes to disk cache for instant re-entry
      void saveMediaToCache(
        rawCacheKey,
        bytes.slice().buffer as ArrayBuffer,
        doc.mimeType || 'application/octet-stream',
        'stickers'
      );

      return await decodeBytesToSnapshot(bytes);
    } catch {
      return null;
    } finally {
      inFlightMedia.delete(meta.id);
    }
  })();

  inFlightMedia.set(meta.id, task);
  return task;
}

export function getCachedCustomEmojiAnimation(docId: string): CustomEmojiAnimation | null {
  const lottie = lottieDataCache.get(docId);
  if (lottie) {
    touchLruMap(lottieDataCache, docId, lottie, MAX_LOTTIE_CACHE);
    return {type: 'tgs', data: lottie};
  }
  const webmUrl = webmUrlCache.get(docId);
  if (webmUrl) {
    touchLruMap(webmUrlCache, docId, webmUrl, MAX_WEBM_CACHE, (u) => {
      try {
        URL.revokeObjectURL(u);
      } catch {
        // ignore
      }
    });
    return {type: 'webm', url: webmUrl};
  }
  return null;
}

/**
 * Loads playable animation data for animated custom/Premium emojis (.tgs Lottie JSON
 * or .webm video Blob URL). Returns null for static emojis.
 */
export async function loadCustomEmojiAnimation(
  client: TelegramClient,
  meta: CustomEmojiMeta,
  priority: WsDownloadPriority = 'normal'
): Promise<CustomEmojiAnimation | null> {
  if (!meta.isTgs && !meta.isVideo) return null;

  const cached = getCachedCustomEmojiAnimation(meta.id);
  if (cached) return cached;

  const existing = inFlightAnim.get(meta.id);
  if (existing) return existing;

  const rawCacheKey = `custom_emoji_${meta.id}`;
  const isHigh = priority === 'high';

  const decodeBytesToAnim = (bytes: Uint8Array): CustomEmojiAnimation | null => {
    if (!bytes || bytes.byteLength === 0) return null;
    if (meta.isTgs) {
      try {
        const parsed = decompressTgsToJson(bytes);
        touchLruMap(lottieDataCache, meta.id, parsed, MAX_LOTTIE_CACHE);
        return {type: 'tgs', data: parsed};
      } catch {
        return null;
      }
    }
    if (meta.isVideo) {
      try {
        const mime = meta.doc?.mimeType || 'video/webm';
        const blob = new Blob([bytes.slice().buffer as ArrayBuffer], {type: mime});
        const url = URL.createObjectURL(blob);
        touchLruMap(webmUrlCache, meta.id, url, MAX_WEBM_CACHE, (oldUrl) => {
          try {
            URL.revokeObjectURL(oldUrl);
          } catch {
            // ignore
          }
        });
        return {type: 'webm', url};
      } catch {
        return null;
      }
    }
    return null;
  };

  const task = (async (): Promise<CustomEmojiAnimation | null> => {
    try {
      // 0. Try persistent raw bytes cache first
      try {
        const cachedRecord = await getMediaRecordFromCache(rawCacheKey);
        if (cachedRecord?.buffer && cachedRecord.buffer.byteLength > 0) {
          const decoded = decodeBytesToAnim(new Uint8Array(cachedRecord.buffer));
          if (decoded) return decoded;
        }
      } catch {
        // ignore IDB read failures
      }

      if (!meta.doc || !client.connected) return null;

      // 1. Download raw .tgs / .webm document via download queue
      const media = new Api.MessageMediaDocument({document: meta.doc});
      const raw = await enqueueWsDownload(
        () =>
          client.downloadMedia(media, {
            workers: 1,
          } as Parameters<TelegramClient['downloadMedia']>[1]),
        priority,
        isHigh ? 8_000 : 14_000
      );
      const bytes = toBytes(raw);
      if (!bytes || bytes.byteLength === 0) return null;

      void saveMediaToCache(
        rawCacheKey,
        bytes.slice().buffer as ArrayBuffer,
        meta.doc.mimeType || 'application/octet-stream',
        'stickers'
      );

      return decodeBytesToAnim(bytes);
    } catch {
      return null;
    } finally {
      inFlightAnim.delete(meta.id);
    }
  })();

  inFlightAnim.set(meta.id, task);
  return task;
}

export async function fetchInstalledEmojiPacks(
  client: TelegramClient,
  forceRefresh = false
): Promise<EmojiPackSummary[]> {
  try {
    const hash =
      !forceRefresh && cachedInstalledEmojiPacks.length > 0
        ? cachedInstalledEmojiHash
        : bigInt(0);
    const res = await client.invoke(
      new Api.messages.GetEmojiStickers({hash})
    );
    if (res instanceof Api.messages.AllStickers) {
      cachedInstalledEmojiHash = res.hash ?? bigInt(0);
      cachedInstalledEmojiPacks = res.sets.map((s) => ({
        id: s.id.toString(),
        accessHash: s.accessHash,
        title: s.title,
        shortName: s.shortName,
        count: s.count,
        installed: true,
        rawSet: s,
        inputStickerSet: new Api.InputStickerSetID({
          id: s.id,
          accessHash: s.accessHash,
        }),
        thumbDocId: s.thumbDocumentId ? s.thumbDocumentId.toString() : undefined,
      }));
      persistEmojiPackMetaToStorage();
    }
  } catch {
    // ignore transient errors and keep cached packs
  }
  return cachedInstalledEmojiPacks.slice();
}

export async function fetchFeaturedEmojiPacks(
  client: TelegramClient,
  forceRefresh = false
): Promise<EmojiPackSummary[]> {
  try {
    const hash =
      !forceRefresh && cachedFeaturedEmojiPacks.length > 0
        ? cachedFeaturedEmojiHash
        : bigInt(0);
    const res = await client.invoke(
      new Api.messages.GetFeaturedEmojiStickers({hash})
    );
    if (res instanceof Api.messages.FeaturedStickers) {
      cachedFeaturedEmojiHash = res.hash ?? bigInt(0);
      const packs: EmojiPackSummary[] = [];
      for (const covered of res.sets) {
        const s = covered.set;
        if (!s) continue;
        if ('covers' in covered && Array.isArray(covered.covers)) {
          for (const d of covered.covers) {
            if (d instanceof Api.Document) registerCustomEmojiDocument(d);
          }
        } else if ('cover' in covered && covered.cover instanceof Api.Document) {
          registerCustomEmojiDocument(covered.cover);
        }
        packs.push({
          id: s.id.toString(),
          accessHash: s.accessHash,
          title: s.title,
          shortName: s.shortName,
          count: s.count,
          installed: Boolean(s.installedDate),
          rawSet: s,
          inputStickerSet: new Api.InputStickerSetID({
            id: s.id,
            accessHash: s.accessHash,
          }),
          thumbDocId: s.thumbDocumentId ? s.thumbDocumentId.toString() : undefined,
        });
      }
      cachedFeaturedEmojiPacks = packs;
      persistEmojiPackMetaToStorage();
    }
  } catch {
    // ignore transient errors and keep cached packs
  }
  return cachedFeaturedEmojiPacks.slice();
}

export function extractCustomEmojiEntities(
  rawEntities: unknown
): CustomEmojiEntityRef[] {
  if (!Array.isArray(rawEntities) || rawEntities.length === 0) return [];
  const out: CustomEmojiEntityRef[] = [];
  for (const ent of rawEntities) {
    if (!ent || typeof ent !== 'object') continue;
    const isCustom =
      ent instanceof Api.MessageEntityCustomEmoji ||
      (ent as {className?: string}).className === 'MessageEntityCustomEmoji';
    if (!isCustom) continue;
    const rec = ent as {
      offset?: number;
      length?: number;
      documentId?: {toString: () => string} | string | number;
    };
    const offset = typeof rec.offset === 'number' ? rec.offset : -1;
    const length = typeof rec.length === 'number' ? rec.length : 0;
    const documentId =
      rec.documentId !== undefined && rec.documentId !== null
        ? String(rec.documentId)
        : '';
    if (offset >= 0 && length > 0 && /^\d+$/.test(documentId)) {
      out.push({offset, length, documentId});
    }
  }
  return out.sort((a, b) => a.offset - b.offset);
}

const SINGLE_EMOJI_STRIP_REGEX = /[\p{Extended_Pictographic}\uFE0F\u200D\u{1F3FB}-\u{1F3FF}\s]/gu;

/**
 * Checks if a message contains strictly 1–3 custom/standard emojis and no regular text,
 * matching official Telegram's frameless jumbo emoji display.
 */
export function countJumboEmojis(
  text: string,
  customEntities?: CustomEmojiEntityRef[]
): number {
  if (!text) return 0;
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 32) return 0;

  if (customEntities && customEntities.length > 0) {
    let covered = 0;
    const ranges = customEntities
      .filter((e) => e.offset >= 0 && e.length > 0 && e.offset + e.length <= text.length)
      .sort((a, b) => a.offset - b.offset);
    let cursor = 0;
    for (const r of ranges) {
      if (r.offset < cursor) continue;
      const gap = text.slice(cursor, r.offset);
      if (gap.replace(/\s+/g, '').length > 0) return 0;
      covered += 1;
      cursor = r.offset + r.length;
    }
    const tail = text.slice(cursor);
    if (tail.replace(/\s+/g, '').length > 0) return 0;
    return covered >= 1 && covered <= 3 ? covered : 0;
  }

  // Standard Unicode emojis only (skip numbers/letters)
  if (trimmed.replace(SINGLE_EMOJI_STRIP_REGEX, '').length > 0) return 0;
  const segments =
    typeof Intl !== 'undefined' && 'Segmenter' in Intl
      ? Array.from(new Intl.Segmenter('en', {granularity: 'grapheme'}).segment(trimmed))
          .map((s) => s.segment.trim())
          .filter(Boolean)
      : trimmed.split(/\s+/).filter(Boolean);
  return segments.length >= 1 && segments.length <= 3 ? segments.length : 0;
}

export function formatEmojiCount(count: number): string {
  return `${count} эмодзи`;
}

export function clearCustomEmojiCache(): void {
  snapshotCache.clear();
  lottieDataCache.clear();
  for (const url of webmUrlCache.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
  webmUrlCache.clear();
  inFlightSnapshots.clear();
  inFlightAnim.clear();
  snapshotQueue.length = 0;
  docMetaCache.clear();
  failedDocRetryAt.clear();
  inFlightMedia.clear();
  docWaiters.clear();
  pendingBatchIds.clear();
  highPriorityBatchIds.clear();
  pendingIdbWrites.clear();
  cachedInstalledEmojiPacks = [];
  cachedInstalledEmojiHash = bigInt(0);
  cachedFeaturedEmojiPacks = [];
  cachedFeaturedEmojiHash = bigInt(0);
  cachedEmojiPackDocs.clear();
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(EMOJI_PACKS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  if (batchTimer !== null) {
    window.clearTimeout(batchTimer);
    batchTimer = null;
  }
  if (idbFlushTimer !== null) {
    window.clearTimeout(idbFlushTimer);
    idbFlushTimer = null;
  }
  void openEmojiDb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).clear();
    } catch {
      // ignore
    }
  });
}
