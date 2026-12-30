import type {CustomEmojiEntityRef} from '../types/telegram';

export interface MessageDraft {
  chatId: string;
  text: string;
  replyToMsgId?: number;
  replyPreviewText?: string;
  replySenderName?: string;
  customEmojiEntities?: CustomEmojiEntityRef[];
  date: number; // unix seconds
  synced?: boolean;
}

const STORAGE_KEY_PREFIX = 'luna_drafts_v1';
const memoryByAccount = new Map<string, Record<string, MessageDraft>>();
const listeners = new Set<() => void>();
let globalRevision = 0;

function storageKey(accountId?: string): string {
  return accountId ? `${STORAGE_KEY_PREFIX}_${accountId}` : STORAGE_KEY_PREFIX;
}

function bucketKey(accountId?: string): string {
  return accountId || '__default__';
}

function emitDraftsChanged(): void {
  globalRevision += 1;
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  }
}

export function getDraftsRevision(): number {
  return globalRevision;
}

export function onDraftChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function loadDraftMap(accountId?: string): Record<string, MessageDraft> {
  const bucket = bucketKey(accountId);
  const cached = memoryByAccount.get(bucket);
  if (cached) return cached;
  let parsed: Record<string, MessageDraft> = {};
  try {
    const raw = localStorage.getItem(storageKey(accountId));
    if (raw) {
      const obj = JSON.parse(raw) as unknown;
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        parsed = obj as Record<string, MessageDraft>;
      }
    }
  } catch {
    parsed = {};
  }
  memoryByAccount.set(bucket, parsed);
  return parsed;
}

function persistDraftMap(map: Record<string, MessageDraft>, accountId?: string): void {
  try {
    localStorage.setItem(storageKey(accountId), JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function isDraftEmpty(draft: Pick<MessageDraft, 'text' | 'replyToMsgId'> | null | undefined): boolean {
  if (!draft) return true;
  return draft.text.trim().length === 0 && !(typeof draft.replyToMsgId === 'number' && draft.replyToMsgId > 0);
}

export function getDraft(chatId: string, accountId?: string): MessageDraft | null {
  if (!chatId) return null;
  const map = loadDraftMap(accountId);
  const d = map[chatId];
  if (!d || isDraftEmpty(d)) return null;
  return d;
}

export function getAllDrafts(accountId?: string): Record<string, MessageDraft> {
  const map = loadDraftMap(accountId);
  const out: Record<string, MessageDraft> = {};
  for (const [cid, d] of Object.entries(map)) {
    if (d && !isDraftEmpty(d)) {
      out[cid] = d;
    }
  }
  return out;
}

export function saveLocalDraft(
  draft: {
    chatId: string;
    text: string;
    replyToMsgId?: number;
    replyPreviewText?: string;
    replySenderName?: string;
    customEmojiEntities?: CustomEmojiEntityRef[];
    date?: number;
    synced?: boolean;
  },
  accountId?: string
): MessageDraft | null {
  if (!draft.chatId) return null;
  const map = {...loadDraftMap(accountId)};
  const normalized: MessageDraft = {
    chatId: draft.chatId,
    text: draft.text ?? '',
    replyToMsgId:
      typeof draft.replyToMsgId === 'number' && draft.replyToMsgId > 0
        ? draft.replyToMsgId
        : undefined,
    replyPreviewText: draft.replyPreviewText,
    replySenderName: draft.replySenderName,
    customEmojiEntities:
      draft.customEmojiEntities && draft.customEmojiEntities.length > 0
        ? draft.customEmojiEntities
        : undefined,
    date:
      typeof draft.date === 'number' && draft.date > 0
        ? draft.date
        : Math.floor(Date.now() / 1000),
    synced: draft.synced,
  };

  if (isDraftEmpty(normalized)) {
    if (map[draft.chatId]) {
      delete map[draft.chatId];
      memoryByAccount.set(bucketKey(accountId), map);
      persistDraftMap(map, accountId);
      emitDraftsChanged();
    }
    return null;
  }

  const prev = map[draft.chatId];
  const unchanged =
    prev &&
    prev.text === normalized.text &&
    prev.replyToMsgId === normalized.replyToMsgId &&
    prev.replyPreviewText === normalized.replyPreviewText &&
    prev.replySenderName === normalized.replySenderName &&
    Boolean(prev.synced) === Boolean(normalized.synced) &&
    JSON.stringify(prev.customEmojiEntities ?? []) ===
      JSON.stringify(normalized.customEmojiEntities ?? []);

  if (unchanged) return prev;

  map[draft.chatId] = normalized;
  memoryByAccount.set(bucketKey(accountId), map);
  persistDraftMap(map, accountId);
  emitDraftsChanged();
  return normalized;
}

export function clearLocalDraft(chatId: string, accountId?: string): boolean {
  if (!chatId) return false;
  const map = {...loadDraftMap(accountId)};
  if (!map[chatId]) return false;
  delete map[chatId];
  memoryByAccount.set(bucketKey(accountId), map);
  persistDraftMap(map, accountId);
  emitDraftsChanged();
  return true;
}

export function mergeServerDrafts(
  serverDrafts: MessageDraft[],
  accountId?: string
): number {
  if (!Array.isArray(serverDrafts) || serverDrafts.length === 0) return 0;
  const map = {...loadDraftMap(accountId)};
  let changed = 0;

  for (const srv of serverDrafts) {
    if (!srv || !srv.chatId) continue;
    const local = map[srv.chatId];
    if (isDraftEmpty(srv)) {
      // Server explicitly cleared this draft — only drop local if local is older or already synced
      if (local && (local.synced || (srv.date > 0 && srv.date >= local.date))) {
        delete map[srv.chatId];
        changed++;
      }
      continue;
    }

    if (!local || srv.date >= local.date) {
      map[srv.chatId] = {
        ...srv,
        // Preserve richer local reply preview if server draft replies to the same message
        replyPreviewText:
          srv.replyPreviewText ||
          (local?.replyToMsgId === srv.replyToMsgId ? local?.replyPreviewText : undefined),
        replySenderName:
          srv.replySenderName ||
          (local?.replyToMsgId === srv.replyToMsgId ? local?.replySenderName : undefined),
        synced: true,
      };
      changed++;
    }
  }

  if (changed > 0) {
    memoryByAccount.set(bucketKey(accountId), map);
    persistDraftMap(map, accountId);
    emitDraftsChanged();
  }
  return changed;
}

export function applyRemoteDraftUpdate(
  chatId: string,
  draft: MessageDraft | null,
  accountId?: string
): void {
  if (!chatId) return;
  const map = {...loadDraftMap(accountId)};
  if (!draft || isDraftEmpty(draft)) {
    if (map[chatId]) {
      delete map[chatId];
      memoryByAccount.set(bucketKey(accountId), map);
      persistDraftMap(map, accountId);
      emitDraftsChanged();
    }
    return;
  }

  const prev = map[chatId];
  map[chatId] = {
    ...draft,
    chatId,
    replyPreviewText:
      draft.replyPreviewText ||
      (prev?.replyToMsgId === draft.replyToMsgId ? prev?.replyPreviewText : undefined),
    replySenderName:
      draft.replySenderName ||
      (prev?.replyToMsgId === draft.replyToMsgId ? prev?.replySenderName : undefined),
    synced: true,
  };
  memoryByAccount.set(bucketKey(accountId), map);
  persistDraftMap(map, accountId);
  emitDraftsChanged();
}

export function markDraftSynced(chatId: string, accountId?: string): void {
  if (!chatId) return;
  const map = loadDraftMap(accountId);
  const existing = map[chatId];
  if (!existing || existing.synced) return;
  const next = {...map, [chatId]: {...existing, synced: true}};
  memoryByAccount.set(bucketKey(accountId), next);
  persistDraftMap(next, accountId);
}

export function clearAccountDraftsMemory(accountId?: string): void {
  if (accountId) {
    memoryByAccount.delete(bucketKey(accountId));
  } else {
    memoryByAccount.clear();
  }
  emitDraftsChanged();
}
