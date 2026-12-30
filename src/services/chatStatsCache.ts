import type {ChatMessage} from '../types/telegram';

export interface SlimStatsReaction {
  e: string;
  c: number;
}

export interface SlimStatsMessage {
  id: number;
  out: boolean;
  senderId?: string;
  senderName?: string;
  date: number;
  text?: string;
  mediaType?: 'photo' | 'video' | 'voice' | 'audio' | 'sticker' | 'document' | 'other';
  isRound?: boolean;
  duration?: number;
  reactions?: SlimStatsReaction[];
}

export interface ChatStatsCacheRecord {
  key: string;
  accountId: string;
  chatId: string;
  messages: SlimStatsMessage[];
  reachedStart: boolean;
  oldestId: number;
  newestId: number;
  updatedAt: number;
}

const DB_NAME = 'luna_chat_stats_db';
const DB_VERSION = 1;
const STORE_NAME = 'stats_history';

let dbPromise: Promise<IDBDatabase | null> | null = null;
const memoryCache = new Map<string, ChatStatsCacheRecord>();

function makeKey(accountId: string, chatId: string): string {
  return `${accountId || 'default'}::${chatId}`;
}

function openStatsDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, {keyPath: 'key'});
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

export function toSlimStatsMessage(msg: ChatMessage): SlimStatsMessage | null {
  if (!msg || msg.id <= 0 || msg.serviceAction) return null;
  let mediaType: SlimStatsMessage['mediaType'];
  if (msg.media) {
    switch (msg.media.type) {
      case 'photo':
      case 'video':
      case 'voice':
      case 'audio':
      case 'sticker':
      case 'document':
        mediaType = msg.media.type;
        break;
      default:
        mediaType = 'other';
        break;
    }
  }
  const reactions: SlimStatsReaction[] | undefined =
    msg.parsedReactions && msg.parsedReactions.length > 0
      ? msg.parsedReactions
          .filter((r) => r.emoticon)
          .map((r) => ({e: r.emoticon, c: Math.max(1, r.count)}))
      : undefined;

  return {
    id: msg.id,
    out: Boolean(msg.out),
    senderId: msg.senderId || undefined,
    senderName: msg.senderName || undefined,
    date: typeof msg.date === 'number' ? msg.date : 0,
    text: msg.text ? msg.text : undefined,
    mediaType,
    isRound: msg.media?.isRound ? true : undefined,
    duration: typeof msg.media?.duration === 'number' ? msg.media.duration : undefined,
    reactions,
  };
}

export async function loadChatStatsCache(
  accountId: string,
  chatId: string
): Promise<ChatStatsCacheRecord | null> {
  const key = makeKey(accountId, chatId);
  const mem = memoryCache.get(key);
  if (mem) return mem;

  const db = await openStatsDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => {
        const res = req.result as ChatStatsCacheRecord | undefined;
        if (res && Array.isArray(res.messages)) {
          memoryCache.set(key, res);
          resolve(res);
          return;
        }
        resolve(null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveChatStatsCache(
  accountId: string,
  chatId: string,
  messages: SlimStatsMessage[],
  reachedStart: boolean
): Promise<ChatStatsCacheRecord> {
  const key = makeKey(accountId, chatId);
  let oldestId = Infinity;
  let newestId = 0;
  for (const m of messages) {
    if (m.id > 0) {
      if (m.id < oldestId) oldestId = m.id;
      if (m.id > newestId) newestId = m.id;
    }
  }
  const record: ChatStatsCacheRecord = {
    key,
    accountId: accountId || 'default',
    chatId,
    messages,
    reachedStart,
    oldestId: Number.isFinite(oldestId) ? oldestId : 0,
    newestId,
    updatedAt: Date.now(),
  };
  memoryCache.set(key, record);

  const db = await openStatsDb();
  if (!db) return record;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => resolve(record);
    } catch {
      resolve(record);
    }
  });
}
