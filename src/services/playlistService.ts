import bigInt, {type BigInteger} from 'big-integer';
import {Api, type TelegramClient} from 'teleproto';
import type {MusicPlaylistItem} from './audioPlayer';
import {getMediaFromCache} from './androidMediaCache';
import {mapDocToProfileTrack, type ProfileTrackItem} from './profileMusicService';
import {telegramService} from './telegramClient';

export type PlaylistPlayMode = 'repeat_one' | 'loop' | 'shuffle';

export interface SavedPlaylistTrack {
  id: string; // Telegram document ID
  title: string;
  performer: string;
  duration: number;
  mimeType?: string;
  fileName?: string;
  size?: number;
  msgId?: number;
  sourceChatId?: string;
  sourceChatTitle?: string;
  addedAt: number;
}

export interface TelegramMusicCandidate extends ProfileTrackItem {
  sourceChatTitle?: string;
}

const PLAYLIST_STORAGE_PREFIX = 'luna_user_playlist_v1';
const PLAYLIST_MODE_PREFIX = 'luna_user_playlist_mode_v1';
const MUSIC_CATALOG_DB_NAME = 'luna_music_catalog_db_v1';
const MUSIC_CATALOG_DB_VERSION = 2;
const MUSIC_CATALOG_STORE_NAME = 'catalogs';
const PROTECTED_PLAYLISTS_STORE_NAME = 'playlists';
const PROTECTED_COVERS_STORE_NAME = 'playlist_covers';
const MUSIC_CATALOG_LS_PREFIX = 'luna_music_catalog_v1';
const MUSIC_CATALOG_LS_MAX_TRACKS = 1000;
export const MAX_USER_PLAYLIST_TRACKS = 70;

export interface CachedMusicCatalogEntry {
  tracks: TelegramMusicCandidate[];
  updatedAt: number;
  complete: boolean;
}

interface StoredMusicCatalogPayload {
  tracks: SavedPlaylistTrack[];
  updatedAt: number;
  complete: boolean;
}

interface StoredProtectedPlaylistPayload {
  tracks: SavedPlaylistTrack[];
  mode?: PlaylistPlayMode;
  updatedAt: number;
}

interface StoredProtectedCoverRecord {
  blob: Blob;
  mimeType: string;
  size: number;
  updatedAt: number;
}

// In-memory live caches for instant zero-lag playlist opening & playback
const runtimeDocCache = new Map<string, Api.Document>();
const runtimeTrackCache = new Map<string, ProfileTrackItem>();
const runtimeCatalogCache = new Map<string, CachedMusicCatalogEntry>();
const runtimePlaylistCache = new Map<string, SavedPlaylistTrack[]>();
const runtimePlaylistModeCache = new Map<string, PlaylistPlayMode>();
const runtimePlaylistCoverUrlCache = new Map<string, string>();
const inFlightCoverHydrations = new Map<string, Promise<string | null>>();
const inFlightCoverSaves = new Set<string>();
const playlistPreloadPromises = new Map<string, Promise<void>>();
let cachedDbPromise: Promise<IDBDatabase | null> | null = null;

function getPlaylistKey(accountKey: string): string {
  return `${PLAYLIST_STORAGE_PREFIX}:${accountKey || 'default'}`;
}

function getModeKey(accountKey: string): string {
  return `${PLAYLIST_MODE_PREFIX}:${accountKey || 'default'}`;
}

function sanitizeSavedTracks(parsed: unknown): SavedPlaylistTrack[] {
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((item): item is SavedPlaylistTrack => {
      if (!item || typeof item !== 'object') return false;
      const t = item as Partial<SavedPlaylistTrack>;
      return typeof t.id === 'string' && t.id.length > 0 && typeof t.title === 'string';
    })
    .map((t) => ({
      id: t.id,
      title: t.title || 'Без названия',
      performer: t.performer || 'Неизвестный исполнитель',
      duration: Number.isFinite(t.duration) && t.duration > 0 ? t.duration : 0,
      mimeType: t.mimeType,
      fileName: t.fileName,
      size: t.size,
      msgId: typeof t.msgId === 'number' ? t.msgId : undefined,
      sourceChatId: typeof t.sourceChatId === 'string' ? t.sourceChatId : undefined,
      sourceChatTitle: typeof t.sourceChatTitle === 'string' ? t.sourceChatTitle : undefined,
      addedAt: typeof t.addedAt === 'number' ? t.addedAt : Date.now(),
    }))
    .slice(0, MAX_USER_PLAYLIST_TRACKS);
}

function persistProtectedPlaylistToDb(
  accountKey: string,
  tracks: SavedPlaylistTrack[],
  mode?: PlaylistPlayMode
): void {
  const key = accountKey || 'default';
  void openCatalogDb().then((db) => {
    if (!db || !db.objectStoreNames.contains(PROTECTED_PLAYLISTS_STORE_NAME)) return;
    try {
      const tx = db.transaction(PROTECTED_PLAYLISTS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(PROTECTED_PLAYLISTS_STORE_NAME);
      const payload: StoredProtectedPlaylistPayload = {
        tracks,
        mode: mode ?? runtimePlaylistModeCache.get(key) ?? 'loop',
        updatedAt: Date.now(),
      };
      store.put(payload, key);
    } catch {
      // ignore IndexedDB write errors
    }
  });
}

export function loadUserPlaylist(accountKey: string): SavedPlaylistTrack[] {
  const key = accountKey || 'default';
  const mem = runtimePlaylistCache.get(key);
  if (mem) return mem;
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(getPlaylistKey(key));
    if (!raw) {
      const empty: SavedPlaylistTrack[] = [];
      runtimePlaylistCache.set(key, empty);
      return empty;
    }
    const sanitized = sanitizeSavedTracks(JSON.parse(raw) as unknown);
    runtimePlaylistCache.set(key, sanitized);
    return sanitized;
  } catch {
    return [];
  }
}

export function saveUserPlaylist(accountKey: string, tracks: SavedPlaylistTrack[]): void {
  const key = accountKey || 'default';
  const snapshot = tracks.slice(0, MAX_USER_PLAYLIST_TRACKS);
  runtimePlaylistCache.set(key, snapshot);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(getPlaylistKey(key), JSON.stringify(snapshot));
    } catch {
      // ignore storage quota errors
    }
  }
  persistProtectedPlaylistToDb(key, snapshot);
}

export function loadPlaylistPlayMode(accountKey: string): PlaylistPlayMode {
  const key = accountKey || 'default';
  const mem = runtimePlaylistModeCache.get(key);
  if (mem) return mem;
  if (typeof localStorage === 'undefined') return 'loop';
  try {
    const raw = localStorage.getItem(getModeKey(key));
    if (raw === 'repeat_one' || raw === 'loop' || raw === 'shuffle') {
      runtimePlaylistModeCache.set(key, raw);
      return raw;
    }
  } catch {
    // ignore
  }
  runtimePlaylistModeCache.set(key, 'loop');
  return 'loop';
}

export function savePlaylistPlayMode(accountKey: string, mode: PlaylistPlayMode): void {
  const key = accountKey || 'default';
  runtimePlaylistModeCache.set(key, mode);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(getModeKey(key), mode);
    } catch {
      // ignore
    }
  }
  const existingTracks = loadUserPlaylist(key);
  persistProtectedPlaylistToDb(key, existingTracks, mode);
}

export function cacheRuntimeMusicTrack(track: ProfileTrackItem): void {
  if (!track.id) return;
  runtimeTrackCache.set(track.id, track);
  if (track.document) {
    runtimeDocCache.set(track.id, track.document);
  }
}

export function getRuntimeMusicDocument(trackId: string): Api.Document | undefined {
  return runtimeDocCache.get(trackId);
}

export function candidateToSavedTrack(candidate: TelegramMusicCandidate): SavedPlaylistTrack {
  cacheRuntimeMusicTrack(candidate);
  return {
    id: candidate.id,
    title: candidate.title || 'Без названия',
    performer: candidate.performer || 'Неизвестный исполнитель',
    duration: candidate.duration || 0,
    mimeType: candidate.mimeType || 'audio/mpeg',
    fileName: candidate.fileName,
    size: candidate.size,
    msgId: candidate.msgId,
    sourceChatId: candidate.sourceChatId,
    sourceChatTitle: candidate.sourceChatTitle,
    addedAt: Date.now(),
  };
}

function getCatalogStorageKey(accountKey: string): string {
  return `${MUSIC_CATALOG_LS_PREFIX}:${accountKey || 'default'}`;
}

function openCatalogDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(MUSIC_CATALOG_DB_NAME, MUSIC_CATALOG_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(MUSIC_CATALOG_STORE_NAME)) {
          db.createObjectStore(MUSIC_CATALOG_STORE_NAME);
        }
        if (!db.objectStoreNames.contains(PROTECTED_PLAYLISTS_STORE_NAME)) {
          db.createObjectStore(PROTECTED_PLAYLISTS_STORE_NAME);
        }
        if (!db.objectStoreNames.contains(PROTECTED_COVERS_STORE_NAME)) {
          db.createObjectStore(PROTECTED_COVERS_STORE_NAME);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => {
          cachedDbPromise = null;
        };
        db.onversionchange = () => {
          try {
            db.close();
          } catch {
            // ignore
          }
          cachedDbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        cachedDbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        cachedDbPromise = null;
        resolve(null);
      };
    } catch {
      cachedDbPromise = null;
      resolve(null);
    }
  });
  return cachedDbPromise;
}

function readCatalogFromLocalStorage(accountKey: string): StoredMusicCatalogPayload | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(getCatalogStorageKey(accountKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const p = parsed as Partial<StoredMusicCatalogPayload>;
    if (!Array.isArray(p.tracks)) return null;
    return {
      tracks: p.tracks,
      updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : Date.now(),
      complete: Boolean(p.complete),
    };
  } catch {
    return null;
  }
}

function writeCatalogToLocalStorage(accountKey: string, payload: StoredMusicCatalogPayload): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const slim: StoredMusicCatalogPayload = {
      ...payload,
      tracks: payload.tracks.slice(0, MUSIC_CATALOG_LS_MAX_TRACKS),
    };
    localStorage.setItem(getCatalogStorageKey(accountKey), JSON.stringify(slim));
  } catch {
    // ignore storage quota errors
  }
}

function candidateToMetadataRecord(candidate: TelegramMusicCandidate): SavedPlaylistTrack {
  return {
    id: candidate.id,
    title: candidate.title || 'Без названия',
    performer: candidate.performer || 'Неизвестный исполнитель',
    duration: Number.isFinite(candidate.duration) && candidate.duration > 0 ? candidate.duration : 0,
    mimeType: candidate.mimeType || 'audio/mpeg',
    fileName: candidate.fileName,
    size: candidate.size,
    msgId: typeof candidate.msgId === 'number' ? candidate.msgId : undefined,
    sourceChatId: typeof candidate.sourceChatId === 'string' ? candidate.sourceChatId : undefined,
    sourceChatTitle:
      typeof candidate.sourceChatTitle === 'string' ? candidate.sourceChatTitle : undefined,
    addedAt: Date.now(),
  };
}

function metadataRecordToCandidate(record: SavedPlaylistTrack): TelegramMusicCandidate {
  const liveTrack = runtimeTrackCache.get(record.id);
  const liveDoc = runtimeDocCache.get(record.id) ?? liveTrack?.document;
  return {
    id: record.id,
    title: record.title || 'Без названия',
    performer: record.performer || 'Неизвестный исполнитель',
    duration: Number.isFinite(record.duration) && record.duration > 0 ? record.duration : 0,
    mimeType: record.mimeType || 'audio/mpeg',
    fileName: record.fileName,
    size: record.size,
    msgId: typeof record.msgId === 'number' ? record.msgId : undefined,
    sourceChatId: typeof record.sourceChatId === 'string' ? record.sourceChatId : undefined,
    sourceChatTitle:
      typeof record.sourceChatTitle === 'string' ? record.sourceChatTitle : undefined,
    ...(liveDoc ? {document: liveDoc} : {}),
  };
}

export function getRuntimeMusicCatalog(accountKey: string): CachedMusicCatalogEntry | null {
  return runtimeCatalogCache.get(accountKey || 'default') ?? null;
}

export async function loadCachedMusicCatalog(
  accountKey: string
): Promise<CachedMusicCatalogEntry | null> {
  const key = accountKey || 'default';
  const mem = runtimeCatalogCache.get(key);
  if (mem && mem.tracks.length > 0) {
    return mem;
  }

  let stored: StoredMusicCatalogPayload | null = null;
  const db = await openCatalogDb();
  if (db) {
    stored = await new Promise<StoredMusicCatalogPayload | null>((resolve) => {
      try {
        const tx = db.transaction(MUSIC_CATALOG_STORE_NAME, 'readonly');
        const store = tx.objectStore(MUSIC_CATALOG_STORE_NAME);
        const req = store.get(key);
        req.onsuccess = () => {
          const val = req.result as Partial<StoredMusicCatalogPayload> | undefined;
          if (val && Array.isArray(val.tracks)) {
            resolve({
              tracks: val.tracks,
              updatedAt: typeof val.updatedAt === 'number' ? val.updatedAt : Date.now(),
              complete: Boolean(val.complete),
            });
          } else {
            resolve(null);
          }
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  if (!stored) {
    stored = readCatalogFromLocalStorage(key);
  }
  if (!stored || stored.tracks.length === 0) {
    return null;
  }

  const hydrated = stored.tracks
    .filter((t): t is SavedPlaylistTrack => Boolean(t && typeof t.id === 'string' && t.id.length > 0))
    .map(metadataRecordToCandidate);

  if (hydrated.length === 0) return null;
  const entry: CachedMusicCatalogEntry = {
    tracks: hydrated,
    updatedAt: stored.updatedAt,
    complete: stored.complete,
  };
  runtimeCatalogCache.set(key, entry);
  return entry;
}

export async function saveCachedMusicCatalog(
  accountKey: string,
  tracks: TelegramMusicCandidate[],
  complete: boolean
): Promise<void> {
  const key = accountKey || 'default';
  const updatedAt = Date.now();
  const entry: CachedMusicCatalogEntry = {
    tracks: tracks.slice(),
    updatedAt,
    complete,
  };
  runtimeCatalogCache.set(key, entry);

  const payload: StoredMusicCatalogPayload = {
    tracks: tracks.map(candidateToMetadataRecord),
    updatedAt,
    complete,
  };

  const db = await openCatalogDb();
  if (db) {
    const ok = await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(MUSIC_CATALOG_STORE_NAME, 'readwrite');
        const store = tx.objectStore(MUSIC_CATALOG_STORE_NAME);
        store.put(payload, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
    if (ok) return;
  }

  writeCatalogToLocalStorage(key, payload);
}

/**
 * Instant O(1) synchronous lookup of a protected playlist cover URL already in memory.
 * These URLs live in a protected cache and are never revoked by "Очистить кэш".
 */
export function getProtectedPlaylistCoverUrlSync(trackId: string): string | null {
  if (!trackId) return null;
  return runtimePlaylistCoverUrlCache.get(trackId) ?? null;
}

/**
 * Loads a protected playlist cover URL from memory or persistent IndexedDB.
 */
export async function loadProtectedPlaylistCoverUrl(
  trackId: string
): Promise<string | null> {
  if (!trackId) return null;
  const mem = runtimePlaylistCoverUrlCache.get(trackId);
  if (mem) return mem;

  const existing = inFlightCoverHydrations.get(trackId);
  if (existing) return existing;

  const task = (async (): Promise<string | null> => {
    const db = await openCatalogDb();
    if (!db || !db.objectStoreNames.contains(PROTECTED_COVERS_STORE_NAME)) {
      return null;
    }
    const record = await new Promise<StoredProtectedCoverRecord | null>((resolve) => {
      try {
        const tx = db.transaction(PROTECTED_COVERS_STORE_NAME, 'readonly');
        const req = tx.objectStore(PROTECTED_COVERS_STORE_NAME).get(trackId);
        req.onsuccess = () => {
          const val = req.result as Partial<StoredProtectedCoverRecord> | undefined;
          if (val && val.blob instanceof Blob && val.blob.size > 0) {
            resolve({
              blob: val.blob,
              mimeType: val.mimeType || val.blob.type || 'image/jpeg',
              size: val.size || val.blob.size,
              updatedAt: typeof val.updatedAt === 'number' ? val.updatedAt : Date.now(),
            });
          } else {
            resolve(null);
          }
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (!record) return null;
    try {
      const url = URL.createObjectURL(record.blob);
      runtimePlaylistCoverUrlCache.set(trackId, url);
      return url;
    } catch {
      return null;
    }
  })().finally(() => {
    inFlightCoverHydrations.delete(trackId);
  });

  inFlightCoverHydrations.set(trackId, task);
  return task;
}

/**
 * Persists a playlist track cover into the protected IndexedDB store and keeps an
 * independent in-memory object URL so cache clearing can never delete it.
 */
export async function saveProtectedPlaylistCover(
  trackId: string,
  blobOrUrl: Blob | string,
  options?: {overwrite?: boolean}
): Promise<string | null> {
  if (!trackId) return null;
  const overwrite = Boolean(options?.overwrite);
  const already = runtimePlaylistCoverUrlCache.get(trackId);
  if (already && typeof blobOrUrl === 'string' && inFlightCoverSaves.has(trackId) && !overwrite) {
    return already;
  }
  if (inFlightCoverSaves.has(trackId) && !overwrite) {
    return already ?? null;
  }
  inFlightCoverSaves.add(trackId);

  try {
    let blob: Blob | null = null;
    if (blobOrUrl instanceof Blob) {
      blob = blobOrUrl;
    } else if (blobOrUrl) {
      try {
        const res = await fetch(blobOrUrl);
        if (res.ok) {
          blob = await res.blob();
        }
      } catch {
        return already ?? null;
      }
    }
    if (!blob || blob.size < 32) return already ?? null;

    let cachedUrl = runtimePlaylistCoverUrlCache.get(trackId);
    if (!cachedUrl || overwrite) {
      try {
        const nextUrl = URL.createObjectURL(blob);
        runtimePlaylistCoverUrlCache.set(trackId, nextUrl);
        cachedUrl = nextUrl;
      } catch {
        return cachedUrl ?? null;
      }
    }

    const db = await openCatalogDb();
    if (db && db.objectStoreNames.contains(PROTECTED_COVERS_STORE_NAME)) {
      const record: StoredProtectedCoverRecord = {
        blob,
        mimeType: blob.type || 'image/jpeg',
        size: blob.size,
        updatedAt: Date.now(),
      };
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(PROTECTED_COVERS_STORE_NAME, 'readwrite');
          tx.objectStore(PROTECTED_COVERS_STORE_NAME).put(record, trackId);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        } catch {
          resolve();
        }
      });
    }
    return cachedUrl;
  } finally {
    inFlightCoverSaves.delete(trackId);
  }
}

/**
 * Preloads the user's saved playlist, mode, music catalog metadata, and all
 * protected cover blobs into memory so opening the playlist is instantaneous.
 */
export function preloadPlaylistIntoMemory(accountKey: string): Promise<void> {
  const key = accountKey || 'default';
  const existing = playlistPreloadPromises.get(key);
  if (existing) return existing;

  const task = (async () => {
    // 1. Prime tracks and play mode synchronously from memory / localStorage
    let tracks = loadUserPlaylist(key);
    let mode = loadPlaylistPlayMode(key);

    // 2. Restore from protected IndexedDB backup if localStorage was wiped externally
    const db = await openCatalogDb();
    if (db && db.objectStoreNames.contains(PROTECTED_PLAYLISTS_STORE_NAME)) {
      const backup = await new Promise<StoredProtectedPlaylistPayload | null>((resolve) => {
        try {
          const tx = db.transaction(PROTECTED_PLAYLISTS_STORE_NAME, 'readonly');
          const req = tx.objectStore(PROTECTED_PLAYLISTS_STORE_NAME).get(key);
          req.onsuccess = () => {
            const val = req.result as Partial<StoredProtectedPlaylistPayload> | undefined;
            if (val && Array.isArray(val.tracks)) {
              resolve({
                tracks: sanitizeSavedTracks(val.tracks),
                mode:
                  val.mode === 'repeat_one' || val.mode === 'loop' || val.mode === 'shuffle'
                    ? val.mode
                    : undefined,
                updatedAt: typeof val.updatedAt === 'number' ? val.updatedAt : Date.now(),
              });
            } else {
              resolve(null);
            }
          };
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });

      if (backup) {
        if (tracks.length === 0 && backup.tracks.length > 0) {
          tracks = backup.tracks;
          runtimePlaylistCache.set(key, tracks);
          try {
            localStorage.setItem(getPlaylistKey(key), JSON.stringify(tracks));
          } catch {
            // ignore
          }
          notifyPlaylistListeners(key);
        } else if (tracks.length > 0 && backup.tracks.length === 0) {
          persistProtectedPlaylistToDb(key, tracks, mode);
        }
        if (backup.mode && !localStorage.getItem(getModeKey(key))) {
          mode = backup.mode;
          runtimePlaylistModeCache.set(key, mode);
          try {
            localStorage.setItem(getModeKey(key), mode);
          } catch {
            // ignore
          }
        }
      } else if (tracks.length > 0) {
        persistProtectedPlaylistToDb(key, tracks, mode);
      }
    }

    // 3. Hydrate all saved track covers from protected IndexedDB into memory in small batches
    if (tracks.length > 0) {
      const BATCH_SIZE = 8;
      for (let i = 0; i < tracks.length; i += BATCH_SIZE) {
        const batch = tracks.slice(i, i + BATCH_SIZE);
        await Promise.all(
          batch.map((t) => loadProtectedPlaylistCoverUrl(t.id).catch(() => null))
        );
      }
    }

    // 4. Warm music catalog metadata into memory so "Добавить музыку" also opens fast
    if (!runtimeCatalogCache.has(key)) {
      await loadCachedMusicCatalog(key).catch(() => null);
    }
  })().finally(() => {
    playlistPreloadPromises.delete(key);
  });

  playlistPreloadPromises.set(key, task);
  return task;
}

/**
 * Measures real bytes & item count of the protected playlist cache
 * (playlists + protected cover blobs + music catalog metadata).
 */
export async function getPlaylistCacheStats(): Promise<{
  bytes: number;
  count: number;
  trackCount: number;
  coverCount: number;
}> {
  let bytes = 0;
  let count = 0;
  let lsTrackCount = 0;

  try {
    if (typeof localStorage !== 'undefined') {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (
          k &&
          (k.startsWith(PLAYLIST_STORAGE_PREFIX) ||
            k.startsWith(PLAYLIST_MODE_PREFIX) ||
            k.startsWith(MUSIC_CATALOG_LS_PREFIX))
        ) {
          const val = localStorage.getItem(k) || '';
          bytes += (k.length + val.length) * 2;
          if (k.startsWith(PLAYLIST_STORAGE_PREFIX)) {
            try {
              const parsed = JSON.parse(val) as unknown;
              if (Array.isArray(parsed)) {
                lsTrackCount += Math.min(parsed.length, MAX_USER_PLAYLIST_TRACKS);
              }
            } catch {
              // ignore
            }
          }
        }
      }
    }
  } catch {
    // ignore
  }

  const db = await openCatalogDb();
  if (!db) {
    return {bytes, count: lsTrackCount, trackCount: lsTrackCount, coverCount: 0};
  }

  const sumStore = (
    storeName: string,
    measure: (val: unknown) => {sz: number; items: number}
  ): Promise<{sz: number; items: number}> =>
    new Promise((resolve) => {
      if (!db.objectStoreNames.contains(storeName)) {
        resolve({sz: 0, items: 0});
        return;
      }
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => {
          const rows = Array.isArray(req.result) ? req.result : [];
          let sz = 0;
          let items = 0;
          for (const row of rows) {
            const m = measure(row);
            sz += m.sz;
            items += m.items;
          }
          resolve({sz, items});
        };
        req.onerror = () => resolve({sz: 0, items: 0});
      } catch {
        resolve({sz: 0, items: 0});
      }
    });

  const [covers, playlists, catalogs] = await Promise.all([
    sumStore(PROTECTED_COVERS_STORE_NAME, (val) => {
      const r = val as Partial<StoredProtectedCoverRecord> | undefined;
      const sz = r?.size || r?.blob?.size || 0;
      return {sz, items: sz > 0 ? 1 : 0};
    }),
    sumStore(PROTECTED_PLAYLISTS_STORE_NAME, (val) => {
      const r = val as Partial<StoredProtectedPlaylistPayload> | undefined;
      const tracks = Array.isArray(r?.tracks) ? r.tracks : [];
      try {
        return {
          sz: JSON.stringify(r).length * 2,
          items: Math.min(tracks.length, MAX_USER_PLAYLIST_TRACKS),
        };
      } catch {
        return {sz: 0, items: Math.min(tracks.length, MAX_USER_PLAYLIST_TRACKS)};
      }
    }),
    sumStore(MUSIC_CATALOG_STORE_NAME, (val) => {
      const r = val as Partial<StoredMusicCatalogPayload> | undefined;
      const tracks = Array.isArray(r?.tracks) ? r.tracks : [];
      try {
        return {sz: JSON.stringify(r).length * 2, items: tracks.length > 0 ? 1 : 0};
      } catch {
        return {sz: 0, items: 0};
      }
    }),
  ]);

  const trackCount = Math.max(playlists.items, lsTrackCount);
  const coverCount = covers.items;
  bytes += covers.sz + playlists.sz + catalogs.sz;
  count += covers.items + trackCount + catalogs.items;
  return {bytes, count, trackCount, coverCount};
}

const playlistListeners = new Map<string, Set<() => void>>();

function notifyPlaylistListeners(accountKey: string): void {
  const key = accountKey || 'default';
  const set = playlistListeners.get(key);
  if (!set) return;
  for (const listener of set) {
    listener();
  }
}

export function subscribeUserPlaylist(
  accountKey: string,
  listener: () => void
): () => void {
  const key = accountKey || 'default';
  let set = playlistListeners.get(key);
  if (!set) {
    set = new Set();
    playlistListeners.set(key, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
  };
}

export function getMusicItemPlaylistId(item?: MusicPlaylistItem | null): string {
  if (!item) return '';
  if (item.profileTrack?.id) return item.profileTrack.id;
  if (item.message?.media?.docId) return item.message.media.docId;
  const rawDoc = (
    item.message?.rawMessage as {media?: {document?: {id?: {toString?: () => string}}}} | undefined
  )?.media?.document;
  if (rawDoc?.id?.toString) return rawDoc.id.toString();
  if (item.key.startsWith('luna-playlist:')) {
    const parts = item.key.split(':');
    if (parts.length >= 3) return parts.slice(2).join(':');
  }
  if (item.message) return `msg_${item.message.chatId}_${item.message.id}`;
  return '';
}

export function isTrackInUserPlaylist(
  accountKey: string,
  trackId: string
): boolean {
  if (!trackId) return false;
  return loadUserPlaylist(accountKey || 'default').some((t) => t.id === trackId);
}

export function addMusicItemToUserPlaylist(
  accountKey: string,
  item: MusicPlaylistItem
): {added: boolean; trackId: string; limitReached?: boolean} {
  const key = accountKey || 'default';
  const trackId = getMusicItemPlaylistId(item);
  if (!trackId) return {added: false, trackId: ''};

  const existing = loadUserPlaylist(key);
  if (existing.some((t) => t.id === trackId)) {
    return {added: false, trackId};
  }
  if (existing.length >= MAX_USER_PLAYLIST_TRACKS) {
    return {added: false, trackId: '', limitReached: true};
  }

  const rawDoc = (
    item.profileTrack?.document ??
    (item.message?.rawMessage as {media?: {document?: Api.Document}} | undefined)?.media
      ?.document
  );
  if (rawDoc instanceof Api.Document) {
    runtimeDocCache.set(trackId, rawDoc);
  }
  if (item.profileTrack) {
    cacheRuntimeMusicTrack(item.profileTrack);
  }

  const saved: SavedPlaylistTrack = {
    id: trackId,
    title:
      item.title ||
      item.profileTrack?.title ||
      item.message?.media?.title ||
      'Без названия',
    performer:
      item.performer ||
      item.profileTrack?.performer ||
      item.message?.media?.performer ||
      'Неизвестный исполнитель',
    duration:
      item.duration ||
      item.profileTrack?.duration ||
      item.message?.media?.duration ||
      0,
    mimeType:
      item.profileTrack?.mimeType ||
      item.message?.media?.mimeType ||
      'audio/mpeg',
    fileName: item.profileTrack?.fileName || item.message?.media?.fileName,
    size: item.profileTrack?.size || item.message?.media?.size,
    msgId: item.profileTrack?.msgId ?? item.message?.id,
    sourceChatId: item.profileTrack?.sourceChatId ?? item.message?.chatId,
    addedAt: Date.now(),
  };

  saveUserPlaylist(key, [...existing, saved]);
  notifyPlaylistListeners(key);
  return {added: true, trackId};
}

export function addCandidatesToPlaylist(
  accountKey: string,
  existing: SavedPlaylistTrack[],
  candidates: TelegramMusicCandidate[]
): SavedPlaylistTrack[] {
  const remainingSlots = Math.max(0, MAX_USER_PLAYLIST_TRACKS - existing.length);
  if (remainingSlots <= 0) {
    return existing.slice(0, MAX_USER_PLAYLIST_TRACKS);
  }
  const existingIds = new Set(existing.map((t) => t.id));
  const additions: SavedPlaylistTrack[] = [];
  for (const c of candidates) {
    if (additions.length >= remainingSlots) break;
    if (!c.id || existingIds.has(c.id)) continue;
    existingIds.add(c.id);
    additions.push(candidateToSavedTrack(c));
  }
  const next = [...existing, ...additions].slice(0, MAX_USER_PLAYLIST_TRACKS);
  saveUserPlaylist(accountKey, next);
  notifyPlaylistListeners(accountKey);
  return next;
}

export function removeTrackFromUserPlaylist(
  accountKey: string,
  existing: SavedPlaylistTrack[],
  trackId: string
): SavedPlaylistTrack[] {
  const next = existing.filter((t) => t.id !== trackId);
  saveUserPlaylist(accountKey, next);
  notifyPlaylistListeners(accountKey);
  return next;
}

export function reorderUserPlaylist(
  accountKey: string,
  existing: SavedPlaylistTrack[],
  fromIndex: number,
  toIndex: number
): SavedPlaylistTrack[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= existing.length ||
    toIndex >= existing.length
  ) {
    return existing;
  }
  const next = existing.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  saveUserPlaylist(accountKey, next);
  notifyPlaylistListeners(accountKey);
  return next;
}

function resolvePeerIdString(peerId: unknown): string | undefined {
  if (!peerId || typeof peerId !== 'object') return undefined;
  const p = peerId as {
    className?: string;
    userId?: {toString: () => string};
    chatId?: {toString: () => string};
    channelId?: {toString: () => string};
  };
  if (peerId instanceof Api.PeerUser || p.className === 'PeerUser') {
    return p.userId?.toString();
  }
  if (peerId instanceof Api.PeerChat || p.className === 'PeerChat') {
    const id = p.chatId?.toString();
    return id ? `-${id}` : undefined;
  }
  if (peerId instanceof Api.PeerChannel || p.className === 'PeerChannel') {
    const id = p.channelId?.toString();
    if (!id) return undefined;
    return id.startsWith('-100') ? id : `-100${id}`;
  }
  return undefined;
}

function buildChatTitleMap(response: unknown): Map<string, string> {
  const map = new Map<string, string>();
  if (!response || typeof response !== 'object') return map;
  const r = response as {users?: unknown[]; chats?: unknown[]};

  if (Array.isArray(r.users)) {
    for (const u of r.users) {
      if (!u || typeof u !== 'object') continue;
      const usr = u as {
        id?: {toString: () => string};
        firstName?: string;
        lastName?: string;
        username?: string;
      };
      const id = usr.id?.toString();
      if (!id) continue;
      const fullName = [usr.firstName, usr.lastName].filter(Boolean).join(' ').trim();
      const title = fullName || (usr.username ? `@${usr.username}` : '');
      if (title) map.set(id, title);
    }
  }

  if (Array.isArray(r.chats)) {
    for (const c of r.chats) {
      if (!c || typeof c !== 'object') continue;
      const ch = c as {
        className?: string;
        id?: {toString: () => string};
        title?: string;
      };
      const id = ch.id?.toString();
      const title = ch.title?.trim();
      if (!id || !title) continue;
      if (c instanceof Api.Channel || ch.className === 'Channel') {
        map.set(id.startsWith('-100') ? id : `-100${id}`, title);
      } else {
        map.set(`-${id}`, title);
      }
    }
  }

  return map;
}

/**
 * Collects peer IDs of Api.Channel entities that are actual group chats (megagroup/gigagroup)
 * and NOT broadcast channels. Any PeerChannel absent from this set is treated as a channel
 * and excluded when loading music into playlists.
 */
function buildAllowedGroupChannelIds(response: unknown): Set<string> {
  const allowed = new Set<string>();
  if (!response || typeof response !== 'object') return allowed;
  const r = response as {chats?: unknown[]};
  if (!Array.isArray(r.chats)) return allowed;

  for (const c of r.chats) {
    if (!c || typeof c !== 'object') continue;
    const ch = c as {
      className?: string;
      id?: {toString: () => string};
      broadcast?: boolean;
      megagroup?: boolean;
      gigagroup?: boolean;
    };
    const id = ch.id?.toString();
    if (!id) continue;
    if (c instanceof Api.Channel || ch.className === 'Channel') {
      const isGroup = Boolean(ch.megagroup || ch.gigagroup);
      const isBroadcast = Boolean(ch.broadcast);
      if (isGroup && !isBroadcast) {
        allowed.add(id.startsWith('-100') ? id : `-100${id}`);
      }
    }
  }
  return allowed;
}

function isAllowedMusicPeer(
  peerId: unknown,
  allowedGroupChannelIds: Set<string>
): boolean {
  if (!peerId || typeof peerId !== 'object') return false;
  const p = peerId as {className?: string};
  if (peerId instanceof Api.PeerUser || p.className === 'PeerUser') {
    return true;
  }
  if (peerId instanceof Api.PeerChat || p.className === 'PeerChat') {
    return true;
  }
  if (peerId instanceof Api.PeerChannel || p.className === 'PeerChannel') {
    const resolved = resolvePeerIdString(peerId);
    return Boolean(resolved && allowedGroupChannelIds.has(resolved));
  }
  return false;
}

/**
 * Resolves a real Api.Document for a saved playlist track.
 * Uses the in-memory cache first; if unavailable (e.g. after page reload)
 * fetches the original message from Telegram by sourceChatId + msgId.
 */
async function fetchPlaylistDocumentFromTelegram(
  track: SavedPlaylistTrack
): Promise<Api.Document | null> {
  const client = telegramService.getRawClient();
  if (!client) return null;

  try {
    if (!client.connected) {
      await telegramService.ensureConnected().catch(() => {});
    }
  } catch {
    // proceed and let request handle connection state
  }

  const extractDoc = (msgs: unknown): Api.Document | null => {
    const rawMsg = Array.isArray(msgs) ? msgs[0] : undefined;
    if (
      rawMsg instanceof Api.Message &&
      rawMsg.media instanceof Api.MessageMediaDocument &&
      rawMsg.media.document instanceof Api.Document
    ) {
      return rawMsg.media.document;
    }
    return null;
  };

  if (track.sourceChatId && track.msgId) {
    const peerCandidates: unknown[] = [];
    const resolved = telegramService.resolvePeer(track.sourceChatId);
    peerCandidates.push(resolved);
    if (track.sourceChatId !== 'me' && /^-?\d+$/.test(track.sourceChatId)) {
      try {
        const asBig = bigInt(track.sourceChatId);
        if (asBig !== resolved) peerCandidates.push(asBig);
      } catch {
        // ignore
      }
      if (track.sourceChatId !== resolved) {
        peerCandidates.push(track.sourceChatId);
      }
    }

    for (const peerTarget of peerCandidates) {
      try {
        const msgs = await client.getMessages(peerTarget as never, {
          ids: [track.msgId],
        });
        const doc = extractDoc(msgs);
        if (doc) {
          runtimeDocCache.set(track.id, doc);
          return doc;
        }
      } catch (err) {
        console.debug('[Playlist] getMessages peer candidate failed:', err);
      }
    }

    // Try resolving entity directly if cached peer wasn't available
    if (track.sourceChatId !== 'me') {
      try {
        const arg: unknown = /^-?\d+$/.test(track.sourceChatId)
          ? bigInt(track.sourceChatId)
          : track.sourceChatId;
        const entity = await client.getEntity(arg as Parameters<typeof client.getEntity>[0]);
        const resolvedEntity = Array.isArray(entity) ? entity[0] : entity;
        if (resolvedEntity) {
          const msgs = await client.getMessages(resolvedEntity as never, {
            ids: [track.msgId],
          });
          const doc = extractDoc(msgs);
          if (doc) {
            runtimeDocCache.set(track.id, doc);
            return doc;
          }
        }
      } catch (err) {
        console.debug('[Playlist] getEntity fallback failed:', err);
      }
    }
  }

  // Fallback: look up by document ID in Saved Messages music
  if (track.title) {
    try {
      const res = await client.invoke(
        new Api.messages.Search({
          peer: new Api.InputPeerSelf(),
          q: track.title.slice(0, 60),
          filter: new Api.InputMessagesFilterMusic(),
          minDate: 0,
          maxDate: 0,
          offsetId: 0,
          addOffset: 0,
          limit: 25,
          maxId: 0,
          minId: 0,
          hash: bigInt.zero,
        })
      );
      const msgs = (res as {messages?: unknown[]})?.messages;
      if (Array.isArray(msgs)) {
        for (const m of msgs) {
          if (
            m instanceof Api.Message &&
            m.media instanceof Api.MessageMediaDocument &&
            m.media.document instanceof Api.Document &&
            m.media.document.id.toString() === track.id
          ) {
            runtimeDocCache.set(track.id, m.media.document);
            return m.media.document;
          }
        }
      }
    } catch (err) {
      console.debug('[Playlist] Saved Messages fallback search failed:', err);
    }
  }

  return null;
}

export async function resolveSavedPlaylistDocument(
  track: SavedPlaylistTrack
): Promise<Api.Document | null> {
  const cached = runtimeDocCache.get(track.id);
  if (cached) return cached;
  return fetchPlaylistDocumentFromTelegram(track);
}

/**
 * Forces a fresh fetch of the message from Telegram (bypassing runtimeDocCache)
 * to recover from FILE_REFERENCE_EXPIRED errors when downloading covers or audio.
 */
export async function refreshSavedPlaylistDocument(
  track: SavedPlaylistTrack
): Promise<Api.Document | null> {
  runtimeDocCache.delete(track.id);
  return fetchPlaylistDocumentFromTelegram(track);
}

/**
 * Converts a saved playlist track into an AudioPlayer MusicPlaylistItem
 * with a lazy resolver so playback works seamlessly both immediately and after reload.
 */
export function savedTrackToPlaylistItem(
  track: SavedPlaylistTrack,
  accountKey: string
): MusicPlaylistItem {
  const runtimeProfileTrack = runtimeTrackCache.get(track.id);
  const liveDoc = runtimeDocCache.get(track.id) ?? runtimeProfileTrack?.document;
  const profileTrack: ProfileTrackItem | undefined = liveDoc
    ? mapDocToProfileTrack(liveDoc, {
        msgId: track.msgId,
        sourceChatId: track.sourceChatId,
        title: track.title,
        performer: track.performer,
        duration: track.duration,
        mimeType: track.mimeType,
        fileName: track.fileName,
        size: track.size,
      })
    : undefined;

  return {
    key: `luna-playlist:${accountKey}:${track.id}`,
    profileTrack,
    title: track.title || 'Без названия',
    performer: track.performer || 'Неизвестный исполнитель',
    duration: track.duration || 0,
    sourceType: 'playlist',
    resolveUrl: async (onProgress?: (percent: number) => void) => {
      const mime = track.mimeType || 'audio/mpeg';
      const cachedAudio = await getMediaFromCache(`audio_doc_${track.id}`).catch(() => null);
      if (cachedAudio) {
        onProgress?.(100);
        return cachedAudio;
      }
      const doc = await resolveSavedPlaylistDocument(track);
      if (doc) {
        const url = await telegramService.createDocumentMediaUrl(doc, mime, onProgress);
        if (url) return url;
      }
      // Retry once with a fresh Telegram document reference (recovers from FILE_REFERENCE_EXPIRED)
      const freshDoc = await refreshSavedPlaylistDocument(track);
      if (!freshDoc) return null;
      return telegramService.createDocumentMediaUrl(freshDoc, mime, onProgress);
    },
    resolveCover: async (audioUrl?: string | null) => {
      const doc = await resolveSavedPlaylistDocument(track);
      if (!doc) {
        return audioUrl
          ? telegramService.getAudioCoverUrl(null, {audioUrl, priority: 'high'})
          : null;
      }
      return telegramService.getAudioCoverUrl(doc, {
        priority: 'high',
        audioUrl: audioUrl ?? null,
      });
    },
  };
}

/**
 * Converts a picker candidate (fresh or hydrated from persistent metadata cache)
 * into an AudioPlayer MusicPlaylistItem whose audio downloads lazily only when played.
 */
export function pickerCandidateToPlaylistItem(
  candidate: TelegramMusicCandidate
): MusicPlaylistItem {
  const liveDoc = candidate.document ?? runtimeDocCache.get(candidate.id);
  const trackMeta: SavedPlaylistTrack = {
    id: candidate.id,
    title: candidate.title || 'Без названия',
    performer: candidate.performer || 'Неизвестный исполнитель',
    duration: candidate.duration || 0,
    mimeType: candidate.mimeType || 'audio/mpeg',
    fileName: candidate.fileName,
    size: candidate.size,
    msgId: candidate.msgId,
    sourceChatId: candidate.sourceChatId,
    sourceChatTitle: candidate.sourceChatTitle,
    addedAt: Date.now(),
  };
  return {
    key: `picker-preview:${candidate.id}`,
    profileTrack: liveDoc ? {...candidate, document: liveDoc} : undefined,
    title: trackMeta.title,
    performer: trackMeta.performer,
    duration: trackMeta.duration,
    sourceType: 'chat',
    resolveUrl: async (onProgress?: (percent: number) => void) => {
      const mime = trackMeta.mimeType || 'audio/mpeg';
      const cachedAudio = await getMediaFromCache(`audio_doc_${trackMeta.id}`).catch(() => null);
      if (cachedAudio) {
        onProgress?.(100);
        return cachedAudio;
      }
      const doc = liveDoc ?? (await resolveSavedPlaylistDocument(trackMeta));
      if (doc) {
        const url = await telegramService.createDocumentMediaUrl(doc, mime, onProgress);
        if (url) return url;
      }
      const freshDoc = await refreshSavedPlaylistDocument(trackMeta);
      if (!freshDoc) return null;
      return telegramService.createDocumentMediaUrl(freshDoc, mime, onProgress);
    },
    resolveCover: async (audioUrl?: string | null) => {
      const doc = liveDoc ?? (await resolveSavedPlaylistDocument(trackMeta));
      if (!doc) {
        return audioUrl
          ? telegramService.getAudioCoverUrl(null, {audioUrl, priority: 'high'})
          : null;
      }
      return telegramService.getAudioCoverUrl(doc, {
        priority: 'high',
        audioUrl: audioUrl ?? null,
      });
    },
  };
}

export interface FetchAllTelegramMusicOptions {
  onProgress?: (tracks: TelegramMusicCandidate[]) => void;
  shouldContinue?: () => boolean;
}

function getFloodWaitSeconds(err: unknown): number | null {
  if (!err) return null;
  const obj = err as {seconds?: unknown; message?: unknown; errorMessage?: unknown};
  if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds) && obj.seconds > 0) {
    return obj.seconds;
  }
  const text = String(obj.errorMessage || obj.message || err);
  const match = /FLOOD_WAIT_(\d+)/i.exec(text);
  return match ? Number(match[1]) : null;
}

/**
 * Strictly loads ALL music tracks (never voice messages and never broadcast channels!)
 * from Telegram: Saved Messages first (fully paginated), then global search filtered
 * strictly to private user chats, bots, basic group chats, and supergroups (megagroups).
 * Pass maxTracks = 0 for unlimited.
 */
export async function fetchAllTelegramMusic(
  client: TelegramClient,
  maxTracks = 0,
  options?: FetchAllTelegramMusicOptions
): Promise<TelegramMusicCandidate[]> {
  const seen = new Set<string>();
  const results: TelegramMusicCandidate[] = [];
  const PAGE_SIZE = 100;
  const canContinue = () => (options?.shouldContinue ? options.shouldContinue() : true);
  const reachedCap = () => maxTracks > 0 && results.length >= maxTracks;

  const collectFromMessages = (
    messages: unknown[],
    titleMap: Map<string, string>,
    forcedChatId?: string,
    forcedChatTitle?: string,
    allowedGroupChannelIds?: Set<string>
  ): boolean => {
    let added = false;
    for (const m of messages) {
      if (reachedCap()) break;
      if (!(m instanceof Api.Message)) continue;
      if (!forcedChatId && allowedGroupChannelIds) {
        if (!isAllowedMusicPeer(m.peerId, allowedGroupChannelIds)) {
          continue;
        }
      }
      if (
        !(m.media instanceof Api.MessageMediaDocument) ||
        !(m.media.document instanceof Api.Document)
      ) {
        continue;
      }
      const doc = m.media.document;

      // Strictly exclude voice messages and video notes
      const isVoice = doc.attributes.some(
        (a) =>
          (a instanceof Api.DocumentAttributeAudio && Boolean(a.voice)) ||
          ((a as {className?: string; voice?: boolean}).className === 'DocumentAttributeAudio' &&
            Boolean((a as {voice?: boolean}).voice))
      );
      if (isVoice) continue;

      const hasAudioAttr = doc.attributes.some(
        (a) =>
          a instanceof Api.DocumentAttributeAudio ||
          (a as {className?: string}).className === 'DocumentAttributeAudio'
      );
      const mime = (doc.mimeType || '').toLowerCase();
      const isVoiceMime = mime === 'audio/ogg' && !hasAudioAttr;
      if (isVoiceMime) continue;
      const isAudioMime = mime.startsWith('audio/');
      if (!hasAudioAttr && !isAudioMime) continue;

      const id = doc.id.toString();
      if (seen.has(id)) continue;
      seen.add(id);

      const sourceChatId = forcedChatId ?? resolvePeerIdString(m.peerId);
      const sourceChatTitle =
        forcedChatTitle ?? (sourceChatId ? titleMap.get(sourceChatId) : undefined);

      const base = mapDocToProfileTrack(doc, {
        msgId: m.id,
        sourceChatId,
      });
      const candidate: TelegramMusicCandidate = {
        ...base,
        sourceChatTitle,
      };
      cacheRuntimeMusicTrack(candidate);
      results.push(candidate);
      added = true;
    }
    return added;
  };

  // 1. Saved Messages music (fully paginated, no 100-track cap)
  try {
    let savedOffsetId = 0;
    let savedServerCount: number | null = null;
    const savedSeenRawIds = new Set<number>();

    while (canContinue() && !reachedCap()) {
      const pageLimit =
        maxTracks > 0 ? Math.min(PAGE_SIZE, maxTracks - results.length) : PAGE_SIZE;

      let savedRes: unknown = null;
      let attempt = 0;
      while (attempt < 3) {
        try {
          savedRes = await client.invoke(
            new Api.messages.Search({
              peer: new Api.InputPeerSelf(),
              q: '',
              filter: new Api.InputMessagesFilterMusic(),
              minDate: 0,
              maxDate: 0,
              offsetId: savedOffsetId,
              addOffset: 0,
              limit: pageLimit,
              maxId: 0,
              minId: 0,
              hash: bigInt(0) as unknown as BigInteger,
            })
          );
          break;
        } catch (err) {
          attempt += 1;
          const floodSec = getFloodWaitSeconds(err);
          if (floodSec !== null && attempt < 3) {
            await new Promise<void>((r) =>
              window.setTimeout(r, Math.min(floodSec + 1, 15) * 1000)
            );
            continue;
          }
          if (attempt < 2) {
            await new Promise<void>((r) => window.setTimeout(r, 400));
            continue;
          }
          throw err;
        }
      }

      if (
        !savedRes ||
        !('messages' in (savedRes as Record<string, unknown>)) ||
        !Array.isArray((savedRes as {messages?: unknown[]}).messages)
      ) {
        break;
      }

      const rawMsgs = (savedRes as {messages: unknown[]}).messages;
      if (rawMsgs.length === 0) break;

      const isFullResponse = savedRes instanceof Api.messages.Messages;
      if (
        'count' in (savedRes as Record<string, unknown>) &&
        typeof (savedRes as {count?: unknown}).count === 'number'
      ) {
        savedServerCount = (savedRes as {count: number}).count;
      }

      let batchMinId = savedOffsetId;
      for (const m of rawMsgs) {
        if (!m || typeof (m as {id?: unknown}).id !== 'number') continue;
        const id = (m as {id: number}).id;
        savedSeenRawIds.add(id);
        if (batchMinId === 0 || id < batchMinId) {
          batchMinId = id;
        }
      }

      const added = collectFromMessages(rawMsgs, new Map(), 'me', 'Избранное');
      if (added && options?.onProgress && canContinue()) {
        options.onProgress(results.slice());
      }

      if (isFullResponse) break;
      if (batchMinId <= 0 || (savedOffsetId !== 0 && batchMinId >= savedOffsetId)) break;
      if (
        rawMsgs.length < pageLimit &&
        savedServerCount !== null &&
        savedSeenRawIds.size >= savedServerCount
      ) {
        break;
      }
      savedOffsetId = batchMinId;
      await new Promise<void>((r) => window.setTimeout(r, 40));
    }
  } catch (e) {
    console.debug('[Playlist] Saved Messages music search error:', e);
  }

  // 2. Fully paginated global music search across ALL Telegram chats/channels
  let offsetRate = 0;
  let offsetId = 0;
  let offsetPeer: Api.TypeInputPeer = new Api.InputPeerEmpty();
  let lastGlobalCursorKey = '';

  while (canContinue() && !reachedCap()) {
    const pageLimit =
      maxTracks > 0 ? Math.min(PAGE_SIZE, maxTracks - results.length + 10) : PAGE_SIZE;

    let globalRes: unknown = null;
    try {
      let attempt = 0;
      while (attempt < 3) {
        try {
          globalRes = await client.invoke(
            new Api.messages.SearchGlobal({
              q: '',
              filter: new Api.InputMessagesFilterMusic(),
              minDate: 0,
              maxDate: 0,
              offsetRate,
              offsetPeer,
              offsetId,
              limit: pageLimit,
            })
          );
          break;
        } catch (err) {
          attempt += 1;
          const floodSec = getFloodWaitSeconds(err);
          if (floodSec !== null && attempt < 3) {
            await new Promise<void>((r) =>
              window.setTimeout(r, Math.min(floodSec + 1, 15) * 1000)
            );
            continue;
          }
          if (attempt < 2) {
            await new Promise<void>((r) => window.setTimeout(r, 400));
            continue;
          }
          throw err;
        }
      }
    } catch (e) {
      console.debug('[Playlist] SearchGlobal music error:', e);
      break;
    }

    if (
      !globalRes ||
      !('messages' in (globalRes as Record<string, unknown>)) ||
      !Array.isArray((globalRes as {messages?: unknown[]}).messages)
    ) {
      break;
    }

    const rawMsgs = (globalRes as {messages: unknown[]}).messages;
    if (rawMsgs.length === 0) break;

    const titleMap = buildChatTitleMap(globalRes as Api.messages.TypeMessages);
    const allowedGroupChannelIds = buildAllowedGroupChannelIds(globalRes);
    const added = collectFromMessages(
      rawMsgs,
      titleMap,
      undefined,
      undefined,
      allowedGroupChannelIds
    );
    if (added && options?.onProgress && canContinue()) {
      options.onProgress(results.slice());
    }

    if (globalRes instanceof Api.messages.Messages) break;

    const lastMsg = rawMsgs[rawMsgs.length - 1];
    if (!(lastMsg instanceof Api.Message)) break;

    const nextOffsetId = lastMsg.id;
    const nextOffsetRate =
      'nextRate' in (globalRes as Record<string, unknown>) &&
      typeof (globalRes as {nextRate?: unknown}).nextRate === 'number'
        ? (globalRes as {nextRate: number}).nextRate
        : lastMsg.date ?? 0;

    const lastPeerId = resolvePeerIdString(lastMsg.peerId);
    const nextCursorKey = `${lastPeerId ?? ''}:${nextOffsetRate}:${nextOffsetId}`;
    if (nextCursorKey === lastGlobalCursorKey) break;
    lastGlobalCursorKey = nextCursorKey;

    if (lastPeerId) {
      try {
        offsetPeer = await client.getInputEntity(lastPeerId as never);
      } catch {
        break;
      }
    } else {
      break;
    }
    offsetId = nextOffsetId;
    offsetRate = nextOffsetRate;

    if (rawMsgs.length < pageLimit) {
      const serverCount =
        'count' in (globalRes as Record<string, unknown>) &&
        typeof (globalRes as {count?: unknown}).count === 'number'
          ? (globalRes as {count: number}).count
          : null;
      if (serverCount === null || results.length >= serverCount) break;
    }

    await new Promise<void>((r) => window.setTimeout(r, 40));
  }

  return results;
}
