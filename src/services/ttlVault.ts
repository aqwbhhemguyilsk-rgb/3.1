const DB_NAME = 'luna_ttl_vault_v1';
const DB_VERSION = 1;
const STORE_NAME = 'media_entries';
const MAX_VAULT_ENTRIES = 250;

export interface TtlVaultEntry {
  key: string; // `${chatId}:${msgId}`
  chatId: string;
  msgId: number;
  dataUrl: string;
  mimeType?: string;
  ttlSeconds?: number;
  savedAt: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
const memoryCache = new Map<string, string>();

function makeKey(chatId: string, msgId: number): string {
  return `${chatId}:${msgId}`;
}

function openVaultDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, {keyPath: 'key'});
          store.createIndex('savedAt', 'savedAt', {unique: false});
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

async function pruneOldEntries(db: IDBDatabase): Promise<void> {
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const countReq = store.count();
      countReq.onsuccess = () => {
        const total = countReq.result;
        if (total <= MAX_VAULT_ENTRIES) {
          resolve();
          return;
        }
        let toDelete = total - MAX_VAULT_ENTRIES;
        const idx = store.index('savedAt');
        const cursorReq = idx.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (cursor && toDelete > 0) {
            const val = cursor.value as TtlVaultEntry | undefined;
            if (val?.key) memoryCache.delete(val.key);
            cursor.delete();
            toDelete -= 1;
            cursor.continue();
          } else {
            resolve();
          }
        };
        cursorReq.onerror = () => resolve();
      };
      countReq.onerror = () => resolve();
    });
  } catch {
    // non-fatal cleanup error
  }
}

/**
 * Persists a self-destructing (TTL) or deleted message's media DataURL
 * in IndexedDB so it stays viewable even after Telegram deletes it or
 * localStorage reaches its 5 MB quota.
 */
export async function saveTtlMedia(
  chatId: string,
  msgId: number,
  dataUrl: string,
  options?: {mimeType?: string; ttlSeconds?: number}
): Promise<void> {
  if (!chatId || !msgId || !dataUrl) return;
  const key = makeKey(chatId, msgId);
  memoryCache.set(key, dataUrl);

  const db = await openVaultDb();
  if (!db) return;

  const entry: TtlVaultEntry = {
    key,
    chatId,
    msgId,
    dataUrl,
    mimeType: options?.mimeType,
    ttlSeconds: options?.ttlSeconds,
    savedAt: Date.now(),
  };

  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    void pruneOldEntries(db);
  } catch {
    // ignore quota errors
  }
}

export function getTtlMediaFromMemory(
  chatId: string,
  msgId: number
): string | undefined {
  return memoryCache.get(makeKey(chatId, msgId));
}

export async function getTtlMedia(
  chatId: string,
  msgId: number
): Promise<string | undefined> {
  const key = makeKey(chatId, msgId);
  const cached = memoryCache.get(key);
  if (cached) return cached;

  const db = await openVaultDb();
  if (!db) return undefined;

  try {
    const entry = await new Promise<TtlVaultEntry | undefined>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result as TtlVaultEntry | undefined);
      req.onerror = () => resolve(undefined);
    });
    if (entry?.dataUrl) {
      memoryCache.set(key, entry.dataUrl);
      return entry.dataUrl;
    }
  } catch {
    // ignore read failure
  }
  return undefined;
}

export async function clearTtlVault(): Promise<void> {
  memoryCache.clear();
  const db = await openVaultDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}
