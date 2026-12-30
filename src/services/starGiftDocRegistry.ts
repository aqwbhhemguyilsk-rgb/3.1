import type {Api} from 'teleproto';
import type {StarGiftItem} from '../types/telegram';

const starGiftStickerDocMap = new Map<string, Api.Document>();

export function registerStarGiftStickerDoc(
  key: string,
  doc: Api.Document | undefined
): void {
  if (!key || !doc) return;
  starGiftStickerDocMap.set(key, doc);
}

export function getStarGiftStickerDoc(key?: string): Api.Document | undefined {
  if (!key) return undefined;
  return starGiftStickerDocMap.get(key);
}

export function hasStickerDocsForGifts(items: StarGiftItem[]): boolean {
  if (!Array.isArray(items) || items.length === 0) return true;
  return items.every((g) => !g.stickerDocKey || starGiftStickerDocMap.has(g.stickerDocKey));
}

export interface CachedStarGiftsEntry {
  items: StarGiftItem[];
  totalCount: number;
  nextOffset: string;
  updatedAt: number;
}

const STORAGE_KEY = 'luna_star_gifts_cache_v1';
const MAX_MEM_PEERS = 60;
const MAX_PERSISTED_PEERS = 25;
export const STAR_GIFTS_CACHE_TTL_MS = 10 * 60 * 1000;

const starGiftsListCache = new Map<string, CachedStarGiftsEntry>();
let storageHydrated = false;

function normalizePeerKey(peerKey: string): string {
  return String(peerKey || '').trim() || 'me';
}

function sanitizeGiftForStorage(item: StarGiftItem): StarGiftItem {
  if (item.imageUrl && item.imageUrl.startsWith('blob:')) {
    return {...item, imageUrl: undefined};
  }
  return item;
}

function hydrateFromStorage(): void {
  if (storageHydrated || typeof window === 'undefined') return;
  storageHydrated = true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CachedStarGiftsEntry>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, entry] of Object.entries(parsed)) {
      if (entry && Array.isArray(entry.items)) {
        starGiftsListCache.set(k, {
          items: entry.items,
          totalCount: Number(entry.totalCount) || entry.items.length,
          nextOffset: typeof entry.nextOffset === 'string' ? entry.nextOffset : '',
          updatedAt: Number(entry.updatedAt) || 0,
        });
      }
    }
  } catch {
    // ignore storage errors / quota
  }
}

function persistToStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Array.from(starGiftsListCache.entries()).slice(-MAX_PERSISTED_PEERS);
    const obj: Record<string, CachedStarGiftsEntry> = {};
    for (const [k, entry] of entries) {
      obj[k] = {
        items: entry.items.map(sanitizeGiftForStorage),
        totalCount: entry.totalCount,
        nextOffset: entry.nextOffset,
        updatedAt: entry.updatedAt,
      };
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // ignore storage errors / quota
  }
}

export function getCachedStarGifts(peerKey: string): CachedStarGiftsEntry | null {
  hydrateFromStorage();
  const key = normalizePeerKey(peerKey);
  const entry = starGiftsListCache.get(key);
  if (!entry) return null;
  // Refresh LRU recency
  starGiftsListCache.delete(key);
  starGiftsListCache.set(key, entry);
  return entry;
}

export function setCachedStarGifts(
  peerKey: string,
  entry: {items: StarGiftItem[]; totalCount: number; nextOffset: string}
): void {
  hydrateFromStorage();
  const key = normalizePeerKey(peerKey);
  const nextEntry: CachedStarGiftsEntry = {
    items: entry.items,
    totalCount: Math.max(entry.totalCount ?? 0, entry.items.length),
    nextOffset: entry.nextOffset ?? '',
    updatedAt: Date.now(),
  };
  if (starGiftsListCache.has(key)) {
    starGiftsListCache.delete(key);
  }
  starGiftsListCache.set(key, nextEntry);
  while (starGiftsListCache.size > MAX_MEM_PEERS) {
    const oldest = starGiftsListCache.keys().next().value;
    if (oldest === undefined) break;
    starGiftsListCache.delete(oldest);
  }
  persistToStorage();
}

export function isStarGiftsCacheFresh(
  entry: CachedStarGiftsEntry | null,
  maxAgeMs = STAR_GIFTS_CACHE_TTL_MS
): boolean {
  if (!entry) return false;
  return Date.now() - entry.updatedAt < maxAgeMs;
}
