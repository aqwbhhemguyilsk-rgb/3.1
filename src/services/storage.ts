
import type {
  AccountDialogFilter,
  AccountSlotMeta,
  ChatDialog,
  ChatMessage,
  DeletedTrashColor,
  EditHistoryEntry,
  FullProfileInfo,
  GhostSettings,
  LunaClientSettings,
  SavedAccount,
  SavedCredentials,
} from '../types/telegram';
import {isLunaCallSignalText} from '../utils/lunaCallSignal';
import {clearTtlVault, getTtlMediaFromMemory, saveTtlMedia} from './ttlVault';

export const MAX_ACCOUNTS = 5;

const KEYS = {
  accountsList: 'tg_accounts_list',
  activeSlotId: 'tg_active_slot_id',
  sessionPrefix: 'tg_session_',
  credentials: 'telegraphff_credentials_v1', // legacy single-account key
  accounts: 'telegraphff_accounts_v1', // legacy multi-account blob
  accountsV2: 'tg_saved_accounts_v2', // legacy multi-account blob
  activeAccountId: 'telegraphff_active_account_v1', // legacy active userId
  ghost: 'telegraphff_ghost_v1',
  lunaSettings: 'luna_client_settings_v1',
  deleted: 'telegraphff_deleted_msgs_v1',
  deletedIds: 'luna_deleted_msg_ids',
  globalDeletedIds: 'luna_global_deleted_msg_ids_v1',
  cachedMessages: 'luna_cached_msgs_v1',
  edits: 'telegraphff_edit_history_v1',
  lunaCallIds: 'luna_call_ids_v1',
  cachedDialogs: 'luna_cached_dialogs_v1',
  uiState: 'luna_ui_state_v1',
  scrollPositions: 'luna_scroll_positions_v1',
  cachedProfiles: 'luna_cached_profiles_v1',
};

export function sessionStorageKeyForSlot(slotId: string): string {
  return `${KEYS.sessionPrefix}${slotId}`;
}

export function generateAccountSlotId(): string {
  return `acc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export const DEFAULT_GHOST: GhostSettings = {
  hideOnline: false,
  hideRead: false,
  hideTyping: false,
  hideStoriesRead: false,
  hideMediaListen: false,
};

export const DEFAULT_LUNA_SETTINGS: LunaClientSettings = {
  deletedTrashColor: 'white',
  hideArchiveInFolders: true,
  showTimeSeconds: false,
};

const VALID_TRASH_COLORS: ReadonlySet<DeletedTrashColor> = new Set([
  'white',
  'red',
  'amber',
  'emerald',
  'sky',
  'violet',
  'pink',
]);

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function safeRemove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

function deletedKey(accountId?: string): string {
  return accountId ? `${KEYS.deleted}_${accountId}` : KEYS.deleted;
}

function deletedIdsKey(accountId?: string): string {
  return accountId ? `${KEYS.deletedIds}_${accountId}` : KEYS.deletedIds;
}

function globalDeletedIdsKey(accountId?: string): string {
  return accountId
    ? `${KEYS.globalDeletedIds}_${accountId}`
    : KEYS.globalDeletedIds;
}

function cachedMessagesKey(accountId?: string): string {
  return accountId ? `${KEYS.cachedMessages}_${accountId}` : KEYS.cachedMessages;
}

function editsKey(accountId?: string): string {
  return accountId ? `${KEYS.edits}_${accountId}` : KEYS.edits;
}

function lunaCallIdsKey(accountId?: string): string {
  return accountId ? `${KEYS.lunaCallIds}_${accountId}` : KEYS.lunaCallIds;
}

export function loadAccountSession(slotId: string): string {
  if (!slotId) return '';
  try {
    return (localStorage.getItem(sessionStorageKeyForSlot(slotId)) || '').trim();
  } catch {
    return '';
  }
}

export function saveAccountSession(slotId: string, session: string): void {
  if (!slotId || !session) return;
  try {
    localStorage.setItem(sessionStorageKeyForSlot(slotId), session);
  } catch {
    // ignore storage quota errors
  }
}

export function removeAccountSession(slotId: string): void {
  if (!slotId) return;
  safeRemove(sessionStorageKeyForSlot(slotId));
}

function saveAccountsListMeta(list: AccountSlotMeta[]): void {
  const trimmed = list.slice(0, MAX_ACCOUNTS);
  try {
    localStorage.setItem(KEYS.accountsList, JSON.stringify(trimmed));
  } catch {
    // Strip base64 avatars only; isolated tg_session_${slotId} keys are never touched.
    const withoutAvatars = trimmed.map(({avatar: _drop, ...rest}) => rest);
    safeWrite(KEYS.accountsList, withoutAvatars);
  }
}

function readRawAccountsListMeta(): AccountSlotMeta[] {
  const list = safeRead<AccountSlotMeta[]>(KEYS.accountsList, []);
  if (!Array.isArray(list)) return [];
  return list.filter((m) => m && m.slotId && m.userId && m.apiId && m.apiHash);
}

let legacyMigrated = false;

/**
 * One-time automatic migration from legacy single-blob accounts keys into strictly
 * isolated tg_accounts_list + tg_active_slot_id + tg_session_${slotId} keys.
 */
function migrateLegacyAccountsIfNeeded(): void {
  if (legacyMigrated) return;
  legacyMigrated = true;

  const existing = readRawAccountsListMeta();
  if (existing.length > 0) return;

  const legacyPrimary = safeRead<SavedAccount[]>(KEYS.accounts, []);
  const legacyV2 = safeRead<SavedAccount[]>(KEYS.accountsV2, []);
  const legacyList =
    Array.isArray(legacyPrimary) && legacyPrimary.length > 0
      ? legacyPrimary
      : Array.isArray(legacyV2) && legacyV2.length > 0
        ? legacyV2
        : [];

  if (legacyList.length === 0) return;

  let prevActiveUserId: string | null = null;
  try {
    prevActiveUserId = localStorage.getItem(KEYS.activeAccountId);
  } catch {
    prevActiveUserId = null;
  }

  const migratedMeta: AccountSlotMeta[] = [];
  let chosenActiveSlot: string | null = null;

  legacyList.slice(0, MAX_ACCOUNTS).forEach((acc, idx) => {
    if (!acc || !acc.id || !acc.apiId || !acc.apiHash || !acc.session) return;
    const slotId = acc.slotId?.trim() || `acc_${acc.id}_${idx}`;
    saveAccountSession(slotId, acc.session);
    migratedMeta.push({
      slotId,
      userId: String(acc.userId || acc.id),
      apiId: acc.apiId,
      apiHash: acc.apiHash,
      firstName: acc.firstName || 'Пользователь',
      lastName: acc.lastName || '',
      username: acc.username || '',
      phone: acc.phone || acc.phoneNumber || '',
      avatar: acc.avatar,
    });
    if (prevActiveUserId && String(acc.id) === prevActiveUserId) {
      chosenActiveSlot = slotId;
    }
  });

  if (migratedMeta.length > 0) {
    saveAccountsListMeta(migratedMeta);
    setActiveSlotId(chosenActiveSlot ?? migratedMeta[0].slotId);
    // Keep legacy active/accounts cleanup minimal so we never accidentally lose data
    safeRemove(KEYS.credentials);
  }
}

export function loadAccounts(): SavedAccount[] {
  migrateLegacyAccountsIfNeeded();
  const metaList = readRawAccountsListMeta();
  if (metaList.length === 0) return [];

  return metaList
    .map((meta): SavedAccount | null => {
      const session = loadAccountSession(meta.slotId);
      if (!session) return null;
      return {
        id: meta.userId,
        slotId: meta.slotId,
        userId: meta.userId,
        apiId: meta.apiId,
        apiHash: meta.apiHash,
        session,
        firstName: meta.firstName || 'Пользователь',
        lastName: meta.lastName || '',
        username: meta.username || '',
        phone: meta.phone || '',
        phoneNumber: meta.phone || '',
        avatar: meta.avatar,
      };
    })
    .filter((a): a is SavedAccount => a !== null)
    .slice(0, MAX_ACCOUNTS);
}

export const getSavedAccounts = loadAccounts;

export function loadActiveSlotId(): string | null {
  migrateLegacyAccountsIfNeeded();
  try {
    const id = localStorage.getItem(KEYS.activeSlotId);
    return id && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

export function setActiveSlotId(slotId: string | null): void {
  try {
    if (!slotId) {
      localStorage.removeItem(KEYS.activeSlotId);
      localStorage.removeItem(KEYS.activeAccountId);
    } else {
      localStorage.setItem(KEYS.activeSlotId, slotId);
      const match = readRawAccountsListMeta().find((m) => m.slotId === slotId);
      if (match) {
        localStorage.setItem(KEYS.activeAccountId, match.userId);
      }
    }
  } catch {
    // ignore
  }
}

export function loadActiveAccountId(): string | null {
  const activeSlot = loadActiveSlotId();
  if (activeSlot) {
    const match = readRawAccountsListMeta().find((m) => m.slotId === activeSlot);
    if (match) return match.userId;
  }
  try {
    const id = localStorage.getItem(KEYS.activeAccountId);
    return id && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

export function setActiveAccountId(idOrSlotId: string | null): void {
  if (!idOrSlotId) {
    setActiveSlotId(null);
    return;
  }
  const metaList = readRawAccountsListMeta();
  const match = metaList.find(
    (m) => m.slotId === idOrSlotId || m.userId === idOrSlotId
  );
  if (match) {
    setActiveSlotId(match.slotId);
  }
}

export function getActiveAccount(): SavedAccount | null {
  const accounts = loadAccounts();
  if (accounts.length === 0) return null;
  const activeSlot = loadActiveSlotId();
  if (activeSlot) {
    const bySlot = accounts.find((a) => a.slotId === activeSlot);
    if (bySlot) return bySlot;
  }
  const legacyActiveId = loadActiveAccountId();
  if (legacyActiveId) {
    const byUser = accounts.find((a) => a.id === legacyActiveId);
    if (byUser) return byUser;
  }
  return accounts[0];
}

export function upsertAccount(account: SavedAccount): SavedAccount[] {
  migrateLegacyAccountsIfNeeded();
  const metaList = readRawAccountsListMeta();
  const userId = String(account.userId || account.id);
  const existingIdx = metaList.findIndex(
    (m) =>
      (account.slotId && m.slotId === account.slotId) ||
      m.userId === userId
  );

  let targetSlotId: string;
  let nextMetaList: AccountSlotMeta[];

  if (existingIdx !== -1) {
    const prev = metaList[existingIdx];
    targetSlotId = prev.slotId;
    nextMetaList = [...metaList];
    nextMetaList[existingIdx] = {
      slotId: targetSlotId,
      userId,
      apiId: account.apiId || prev.apiId,
      apiHash: account.apiHash || prev.apiHash,
      firstName: account.firstName ?? prev.firstName,
      lastName: account.lastName ?? prev.lastName ?? '',
      username: account.username ?? prev.username ?? '',
      phone: account.phone ?? account.phoneNumber ?? prev.phone ?? '',
      avatar: account.avatar !== undefined ? account.avatar : prev.avatar,
    };
  } else {
    if (metaList.length >= MAX_ACCOUNTS) {
      throw new Error('MAX_ACCOUNTS_REACHED');
    }
    targetSlotId = account.slotId?.trim() || generateAccountSlotId();
    nextMetaList = [
      ...metaList,
      {
        slotId: targetSlotId,
        userId,
        apiId: account.apiId,
        apiHash: account.apiHash,
        firstName: account.firstName || 'Пользователь',
        lastName: account.lastName || '',
        username: account.username || '',
        phone: account.phone || account.phoneNumber || '',
        avatar: account.avatar,
      },
    ];
  }

  // Strictly save this account's session into its own isolated key tg_session_${slotId}
  if (account.session) {
    saveAccountSession(targetSlotId, account.session);
  }
  saveAccountsListMeta(nextMetaList);
  setActiveSlotId(targetSlotId);
  safeRemove(KEYS.credentials);
  return loadAccounts();
}

export function saveAccount(account: SavedAccount): boolean {
  try {
    upsertAccount(account);
    return true;
  } catch {
    return false;
  }
}

export function patchAccountAvatar(accountIdOrSlot: string, avatar: string): SavedAccount[] {
  const metaList = readRawAccountsListMeta();
  const idx = metaList.findIndex(
    (m) => m.slotId === accountIdOrSlot || m.userId === accountIdOrSlot
  );
  if (idx === -1) return loadAccounts();
  const next = [...metaList];
  next[idx] = {...next[idx], avatar};
  saveAccountsListMeta(next);
  return loadAccounts();
}

export function patchAccountProfile(
  accountIdOrSlot: string,
  patch: {firstName: string; lastName?: string; username?: string}
): SavedAccount[] {
  const metaList = readRawAccountsListMeta();
  const idx = metaList.findIndex(
    (m) => m.slotId === accountIdOrSlot || m.userId === accountIdOrSlot
  );
  if (idx === -1) return loadAccounts();
  const next = [...metaList];
  next[idx] = {
    ...next[idx],
    firstName: patch.firstName,
    lastName: patch.lastName ?? '',
    ...(patch.username !== undefined ? {username: patch.username || undefined} : {}),
  };
  saveAccountsListMeta(next);
  return loadAccounts();
}

export function removeAccount(accountIdOrSlot: string): {
  accounts: SavedAccount[];
  nextActive: SavedAccount | null;
} {
  const metaList = readRawAccountsListMeta();
  const target = metaList.find(
    (m) => m.slotId === accountIdOrSlot || m.userId === accountIdOrSlot
  );
  if (target) {
    removeAccountSession(target.slotId);
    clearAntiDeleteCache(target.userId);
  } else {
    removeAccountSession(accountIdOrSlot);
    clearAntiDeleteCache(accountIdOrSlot);
  }

  const remainingMeta = metaList.filter(
    (m) => m.slotId !== accountIdOrSlot && m.userId !== accountIdOrSlot
  );

  if (remainingMeta.length === 0) {
    safeRemove(KEYS.accountsList);
    safeRemove(KEYS.activeSlotId);
    safeRemove(KEYS.accounts);
    safeRemove(KEYS.accountsV2);
    safeRemove(KEYS.activeAccountId);
    safeRemove(KEYS.credentials);
    return {accounts: [], nextActive: null};
  }

  saveAccountsListMeta(remainingMeta);
  const currentActiveSlot = loadActiveSlotId();
  const nextMeta =
    remainingMeta.find((m) => m.slotId === currentActiveSlot) ?? remainingMeta[0];
  setActiveSlotId(nextMeta.slotId);

  const hydrated = loadAccounts();
  const nextActive =
    hydrated.find((a) => a.slotId === nextMeta.slotId) ?? hydrated[0] ?? null;
  return {accounts: hydrated, nextActive};
}

export const removeSavedAccount = removeAccount;

export function reorderAccounts(orderedIds: string[]): SavedAccount[] {
  const metaList = readRawAccountsListMeta();
  if (metaList.length <= 1 || orderedIds.length === 0) {
    return loadAccounts();
  }
  const byKey = new Map<string, AccountSlotMeta>();
  for (const meta of metaList) {
    byKey.set(meta.userId, meta);
    byKey.set(meta.slotId, meta);
  }
  const usedSlots = new Set<string>();
  const nextMeta: AccountSlotMeta[] = [];
  for (const id of orderedIds) {
    const found = byKey.get(id);
    if (found && !usedSlots.has(found.slotId)) {
      usedSlots.add(found.slotId);
      nextMeta.push(found);
    }
  }
  for (const meta of metaList) {
    if (!usedSlots.has(meta.slotId)) {
      usedSlots.add(meta.slotId);
      nextMeta.push(meta);
    }
  }
  saveAccountsListMeta(nextMeta);
  return loadAccounts();
}

export function loadCredentials(): SavedCredentials | null {
  const active = getActiveAccount();
  if (active) {
    return {
      apiId: active.apiId,
      apiHash: active.apiHash,
      session: active.session,
      phoneNumber: active.phoneNumber,
    };
  }
  const legacy = safeRead<SavedCredentials | null>(KEYS.credentials, null);
  if (!legacy || !legacy.apiId || !legacy.apiHash || !legacy.session) return null;
  return legacy;
}

export function saveCredentials(creds: SavedCredentials): void {
  safeWrite(KEYS.credentials, creds);
}

export function clearCredentials(): void {
  safeRemove(KEYS.credentials);
}

export function clearAllStorage(): void {
  try {
    localStorage.clear();
  } catch {
    // ignore
  }
  cachedMsgsMemory.clear();
  deletedIdsMemory.clear();
  globalDeletedIdsMemory.clear();
  deletedMsgsMemory.clear();
  lunaCallIdsMemory.clear();
  mediaDataCache.clear();
  for (const timer of persistCacheTimers.values()) {
    window.clearTimeout(timer);
  }
  persistCacheTimers.clear();
}

export function loadGhostSettings(): GhostSettings {
  const stored = safeRead<Partial<GhostSettings>>(KEYS.ghost, {});
  const rawPerChat =
    stored.perChat && typeof stored.perChat === 'object' ? stored.perChat : undefined;
  return {
    hideOnline: Boolean(stored.hideOnline ?? DEFAULT_GHOST.hideOnline),
    hideRead: Boolean(stored.hideRead ?? DEFAULT_GHOST.hideRead),
    hideTyping: Boolean(stored.hideTyping ?? DEFAULT_GHOST.hideTyping),
    hideStoriesRead: Boolean(
      stored.hideStoriesRead ?? DEFAULT_GHOST.hideStoriesRead
    ),
    hideMediaListen: Boolean(
      stored.hideMediaListen ?? DEFAULT_GHOST.hideMediaListen
    ),
    perChat: rawPerChat,
  };
}

export function saveGhostSettings(settings: GhostSettings): void {
  safeWrite(KEYS.ghost, settings);
}

export function loadLunaSettings(): LunaClientSettings {
  const stored = safeRead<Partial<LunaClientSettings>>(KEYS.lunaSettings, {});
  const color =
    stored.deletedTrashColor && VALID_TRASH_COLORS.has(stored.deletedTrashColor)
      ? stored.deletedTrashColor
      : DEFAULT_LUNA_SETTINGS.deletedTrashColor;
  return {
    deletedTrashColor: color,
    hideArchiveInFolders: Boolean(
      stored.hideArchiveInFolders ?? DEFAULT_LUNA_SETTINGS.hideArchiveInFolders
    ),
    showTimeSeconds: Boolean(
      stored.showTimeSeconds ?? DEFAULT_LUNA_SETTINGS.showTimeSeconds
    ),
  };
}

export function saveLunaSettings(settings: LunaClientSettings): void {
  safeWrite(KEYS.lunaSettings, settings);
}

type DeletedMap = Record<string, Record<string, Omit<ChatMessage, 'rawMessage'>>>;

// In-memory cache mapping "chatId:msgId" -> DataURL so deleted photos/stickers stay visible
export const mediaDataCache = new Map<string, string>();

export function cacheMessageMediaDataUrl(
  chatId: string,
  msgId: number,
  dataUrl: string
): void {
  if (!chatId || !msgId || !dataUrl) return;
  const key = `${chatId}:${msgId}`;
  mediaDataCache.set(key, dataUrl);
  // Keep generous RAM cache for instant message media rendering
  if (mediaDataCache.size > 800) {
    const oldest = mediaDataCache.keys().next().value;
    if (oldest) mediaDataCache.delete(oldest);
  }
}

export function getCachedMessageMediaDataUrl(
  chatId: string,
  msgId: number
): string | undefined {
  return mediaDataCache.get(`${chatId}:${msgId}`);
}

/**
 * Converts a photo or sticker Blob into a compact DataURL suitable for memory/localStorage caching.
 */
export async function blobToCompactDataUrl(
  blob: Blob,
  maxBytes = 240_000
): Promise<string | null> {
  try {
    if (!blob || blob.size === 0) return null;
    if (blob.size <= maxBytes) {
      return await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () =>
          resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    }

    // For larger images, downscale onto a canvas so Anti-Delete preview survives reloads.
    if (!blob.type.startsWith('image/')) return null;
    const objUrl = URL.createObjectURL(blob);
    try {
      return await new Promise<string | null>((resolve) => {
        const img = new Image();
        img.onload = () => {
          try {
            const maxDim = 720;
            const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
            const w = Math.max(1, Math.round(img.width * scale));
            const h = Math.max(1, Math.round(img.height * scale));
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve(null);
              return;
            }
            ctx.drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL('image/jpeg', 0.72));
          } catch {
            resolve(null);
          }
        };
        img.onerror = () => resolve(null);
        img.src = objUrl;
      });
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  } catch {
    return null;
  }
}

type CachedMessageMap = Record<string, Record<string, Omit<ChatMessage, 'rawMessage'>>>;

const MAX_CACHED_PER_CHAT = 300;
const MAX_CACHED_TOTAL = 3500;
const cachedMsgsMemory = new Map<string, CachedMessageMap>();
const deletedIdsMemory = new Map<string, Set<string>>();
const globalDeletedIdsMemory = new Map<string, Set<number>>();
const deletedMsgsMemory = new Map<string, DeletedMap>();
const persistCacheTimers = new Map<string, number>();

function memoryBucket(accountId?: string): string {
  return accountId || '__default__';
}

function schedulePersistCachedMessagesMap(map: CachedMessageMap, accountId?: string): void {
  const bucket = memoryBucket(accountId);
  const existingTimer = persistCacheTimers.get(bucket);
  if (existingTimer !== undefined) {
    window.clearTimeout(existingTimer);
  }
  const timerId = window.setTimeout(() => {
    persistCacheTimers.delete(bucket);
    pruneCachedMessagesMap(map);
    persistCachedMessagesMap(map, accountId);
  }, 450);
  persistCacheTimers.set(bucket, timerId);
}

function stripForCache(msg: ChatMessage): Omit<ChatMessage, 'rawMessage'> {
  const {rawMessage: _ignore, ...rest} = msg;
  const localPreviewUrl = rest.localPreviewUrl?.startsWith('data:')
    ? rest.localPreviewUrl
    : undefined;
  return {
    ...rest,
    localPreviewUrl,
  };
}

function loadCachedMessagesMap(accountId?: string): CachedMessageMap {
  const bucket = memoryBucket(accountId);
  const existing = cachedMsgsMemory.get(bucket);
  if (existing) return existing;
  const loaded = safeRead<CachedMessageMap>(cachedMessagesKey(accountId), {});
  const normalized: CachedMessageMap =
    loaded && typeof loaded === 'object' && !Array.isArray(loaded) ? loaded : {};
  cachedMsgsMemory.set(bucket, normalized);
  return normalized;
}

function persistCachedMessagesMap(map: CachedMessageMap, accountId?: string): void {
  const key = cachedMessagesKey(accountId);
  try {
    localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // If localStorage quota is full, strip base64 previews from cached (non-deleted) entries and retry.
    const slim: CachedMessageMap = {};
    for (const [cid, entries] of Object.entries(map)) {
      slim[cid] = {};
      for (const [mid, item] of Object.entries(entries)) {
        slim[cid][mid] = item.isDeleted
          ? item
          : {...item, cachedMediaUrl: undefined, localPreviewUrl: undefined};
      }
    }
    try {
      localStorage.setItem(key, JSON.stringify(slim));
    } catch {
      // Keep the freshest half of chats if still over quota
      const chatEntries = Object.entries(slim).sort((a, b) => {
        const maxA = Math.max(0, ...Object.values(a[1]).map((m) => m.date || 0));
        const maxB = Math.max(0, ...Object.values(b[1]).map((m) => m.date || 0));
        return maxB - maxA;
      });
      const trimmed: CachedMessageMap = {};
      let kept = 0;
      for (const [cid, entries] of chatEntries) {
        if (kept >= 1200) break;
        const vals = Object.values(entries)
          .sort((a, b) => b.date - a.date || b.id - a.id)
          .slice(0, 60);
        trimmed[cid] = {};
        for (const v of vals) {
          trimmed[cid][String(v.id)] = v;
          kept++;
        }
      }
      safeWrite(key, trimmed);
    }
  }
}

function pruneCachedMessagesMap(map: CachedMessageMap): void {
  for (const cid of Object.keys(map)) {
    const entries = map[cid];
    if (!entries || typeof entries !== 'object') {
      delete map[cid];
      continue;
    }
    const keys = Object.keys(entries);
    if (keys.length > MAX_CACHED_PER_CHAT) {
      const sorted = keys.sort((a, b) => {
        const ma = entries[a];
        const mb = entries[b];
        return (ma?.date ?? 0) - (mb?.date ?? 0) || Number(a) - Number(b);
      });
      let excess = sorted.length - MAX_CACHED_PER_CHAT;
      for (const k of sorted) {
        if (excess <= 0) break;
        // Prefer keeping deleted messages in cache
        if (!entries[k]?.isDeleted) {
          delete entries[k];
          excess--;
        }
      }
    }
  }

  let total = 0;
  for (const cid of Object.keys(map)) {
    total += Object.keys(map[cid]).length;
  }
  if (total <= MAX_CACHED_TOTAL) return;

  const allRefs: Array<{cid: string; mid: string; date: number; isDeleted: boolean}> = [];
  for (const [cid, entries] of Object.entries(map)) {
    for (const [mid, item] of Object.entries(entries)) {
      allRefs.push({
        cid,
        mid,
        date: item?.date ?? 0,
        isDeleted: Boolean(item?.isDeleted),
      });
    }
  }
  allRefs.sort((a, b) => {
    if (a.isDeleted !== b.isDeleted) return a.isDeleted ? 1 : -1;
    return a.date - b.date || Number(a.mid) - Number(b.mid);
  });

  for (const ref of allRefs) {
    if (total <= MAX_CACHED_TOTAL - 80) break;
    if (map[ref.cid]?.[ref.mid]) {
      delete map[ref.cid][ref.mid];
      total--;
      if (Object.keys(map[ref.cid]).length === 0) {
        delete map[ref.cid];
      }
    }
  }
}

export function saveCachedMessage(msg: ChatMessage, accountId?: string): void {
  if (!msg || !msg.chatId || typeof msg.id !== 'number' || msg.id <= 0) return;
  if (isLunaCallSignalText(msg.text)) return;
  const map = loadCachedMessagesMap(accountId);
  if (!map[msg.chatId]) map[msg.chatId] = {};
  const idStr = String(msg.id);
  const existing = map[msg.chatId][idStr];
  const snapshot = stripForCache(msg);
  const alreadyDeleted =
    Boolean(existing?.isDeleted) ||
    Boolean(snapshot.isDeleted) ||
    hasDeletedMessageId(msg.chatId, msg.id, accountId);

  map[msg.chatId][idStr] = {
    ...(existing ?? {}),
    ...snapshot,
    cachedMediaUrl: snapshot.cachedMediaUrl || existing?.cachedMediaUrl,
    deletedAt: snapshot.deletedAt ?? existing?.deletedAt,
    isDeleted: alreadyDeleted ? true : undefined,
  };
  schedulePersistCachedMessagesMap(map, accountId);
}

export function saveCachedMessagesBatch(
  chatId: string,
  msgs: ChatMessage[],
  accountId?: string
): void {
  if (!chatId || msgs.length === 0) return;
  const map = loadCachedMessagesMap(accountId);
  if (!map[chatId]) map[chatId] = {};
  // Hoist deleted lookup structures ONCE per batch instead of re-parsing localStorage per message
  const deletedIds = loadDeletedIdsSet(accountId);
  const deletedChatMap = loadDeletedMessages(accountId)[chatId];
  const globalDeleted = chatId.startsWith('-100')
    ? null
    : loadGlobalDeletedIdsSet(accountId);
  let changed = false;

  for (const msg of msgs) {
    if (!msg || typeof msg.id !== 'number' || msg.id <= 0) continue;
    if (isLunaCallSignalText(msg.text)) continue;
    const idStr = String(msg.id);
    const existing = map[chatId][idStr];
    const snapshot = stripForCache(msg);
    const alreadyDeleted =
      Boolean(existing?.isDeleted) ||
      Boolean(snapshot.isDeleted) ||
      deletedIds.has(`${chatId}:${msg.id}`) ||
      Boolean(deletedChatMap && deletedChatMap[idStr]) ||
      Boolean(globalDeleted && globalDeleted.has(msg.id));

    map[chatId][idStr] = {
      ...(existing ?? {}),
      ...snapshot,
      chatId,
      cachedMediaUrl: snapshot.cachedMediaUrl || existing?.cachedMediaUrl,
      deletedAt: snapshot.deletedAt ?? existing?.deletedAt,
      isDeleted: alreadyDeleted ? true : undefined,
    };
    changed = true;
  }

  if (changed) {
    schedulePersistCachedMessagesMap(map, accountId);
  }
}

export function updateCachedMessageText(
  chatId: string,
  msgId: number,
  newText: string,
  accountId?: string
): void {
  if (!chatId || msgId <= 0) return;
  const map = loadCachedMessagesMap(accountId);
  const existing = map[chatId]?.[String(msgId)];
  if (!existing) return;
  existing.text = newText;
  persistCachedMessagesMap(map, accountId);
}

export function getCachedMessage(
  chatId: string,
  msgId: number,
  accountId?: string
): ChatMessage | undefined {
  const map = loadCachedMessagesMap(accountId);
  const item = map[chatId]?.[String(msgId)];
  if (!item || isLunaCallSignalText(item.text)) return undefined;
  return {
    ...item,
    cachedMediaUrl: item.cachedMediaUrl || getCachedMessageMediaDataUrl(chatId, msgId),
  };
}

export function getCachedMessagesForChat(
  chatId: string,
  accountId?: string
): ChatMessage[] {
  const map = loadCachedMessagesMap(accountId);
  const entries = map[chatId];
  if (!entries) return [];
  return Object.values(entries)
    .filter((m) => !isLunaCallSignalText(m.text))
    .map((m) => ({
      ...m,
      cachedMediaUrl: m.cachedMediaUrl || getCachedMessageMediaDataUrl(m.chatId, m.id),
    }));
}

export function getAllCachedMessages(
  accountId?: string
): Record<string, ChatMessage[]> {
  const map = loadCachedMessagesMap(accountId);
  const out: Record<string, ChatMessage[]> = {};
  for (const [cid, entries] of Object.entries(map)) {
    out[cid] = Object.values(entries)
      .filter((m) => !isLunaCallSignalText(m.text))
      .map((m) => ({
        ...m,
        cachedMediaUrl: m.cachedMediaUrl || getCachedMessageMediaDataUrl(m.chatId, m.id),
    }));
  }
  return out;
}

function loadDeletedIdsSet(accountId?: string): Set<string> {
  const bucket = memoryBucket(accountId);
  const cached = deletedIdsMemory.get(bucket);
  if (cached) return cached;
  const scoped = safeRead<string[]>(deletedIdsKey(accountId), []);
  const set = new Set(Array.isArray(scoped) ? scoped : []);
  if (accountId) {
    const legacy = safeRead<string[]>(KEYS.deletedIds, []);
    if (Array.isArray(legacy)) {
      for (const item of legacy) set.add(item);
    }
  }
  deletedIdsMemory.set(bucket, set);
  return set;
}

function saveDeletedIdsSet(set: Set<string>, accountId?: string): void {
  const list = Array.from(set).slice(-3000);
  deletedIdsMemory.set(memoryBucket(accountId), new Set(list));
  safeWrite(deletedIdsKey(accountId), list);
}

function loadGlobalDeletedIdsSet(accountId?: string): Set<number> {
  const bucket = memoryBucket(accountId);
  const cached = globalDeletedIdsMemory.get(bucket);
  if (cached) return cached;
  const raw = safeRead<number[]>(globalDeletedIdsKey(accountId), []);
  const set = new Set<number>();
  if (Array.isArray(raw)) {
    for (const v of raw) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) set.add(n);
    }
  }
  globalDeletedIdsMemory.set(bucket, set);
  return set;
}

function saveGlobalDeletedIdsSet(set: Set<number>, accountId?: string): void {
  const list = Array.from(set).slice(-3000);
  globalDeletedIdsMemory.set(memoryBucket(accountId), new Set(list));
  safeWrite(globalDeletedIdsKey(accountId), list);
}

export function markMessageIdDeleted(
  chatId: string,
  msgId: number,
  accountId?: string
): void {
  if (!chatId || !Number.isFinite(msgId) || msgId <= 0) return;
  const idSet = loadDeletedIdsSet(accountId);
  idSet.add(`${chatId}:${msgId}`);
  saveDeletedIdsSet(idSet, accountId);

  const cachedMap = loadCachedMessagesMap(accountId);
  const cached = cachedMap[chatId]?.[String(msgId)];
  if (cached && !cached.isDeleted) {
    cached.isDeleted = true;
    cached.deletedAt = cached.deletedAt ?? Math.floor(Date.now() / 1000);
    persistCachedMessagesMap(cachedMap, accountId);
  }
}

export function removeCachedMessagesForChat(
  chatId: string,
  msgIds: number[],
  accountId?: string
): void {
  if (!chatId || msgIds.length === 0) return;
  const cleanIds = msgIds.filter((id) => Number.isFinite(id) && id > 0);
  if (cleanIds.length === 0) return;

  const cachedMap = loadCachedMessagesMap(accountId);
  const chatEntries = cachedMap[chatId];
  let cachedChanged = false;
  if (chatEntries) {
    for (const id of cleanIds) {
      const k = String(id);
      if (k in chatEntries) {
        delete chatEntries[k];
        cachedChanged = true;
      }
    }
    if (Object.keys(chatEntries).length === 0) {
      delete cachedMap[chatId];
    }
    if (cachedChanged) {
      persistCachedMessagesMap(cachedMap, accountId);
    }
  }

  const deletedMap = loadDeletedMessages(accountId);
  const deletedEntries = deletedMap[chatId];
  let deletedChanged = false;
  if (deletedEntries) {
    for (const id of cleanIds) {
      const k = String(id);
      if (k in deletedEntries) {
        delete deletedEntries[k];
        deletedChanged = true;
      }
    }
    if (Object.keys(deletedEntries).length === 0) {
      delete deletedMap[chatId];
    }
    if (deletedChanged) {
      safeWrite(deletedKey(accountId), deletedMap);
    }
  }

  const idSet = loadDeletedIdsSet(accountId);
  let idsChanged = false;
  for (const id of cleanIds) {
    if (idSet.delete(`${chatId}:${id}`)) {
      idsChanged = true;
    }
  }
  if (idsChanged) {
    saveDeletedIdsSet(idSet, accountId);
  }

  const globalSet = loadGlobalDeletedIdsSet(accountId);
  let globalChanged = false;
  for (const id of cleanIds) {
    if (globalSet.delete(id)) {
      globalChanged = true;
    }
  }
  if (globalChanged) {
    saveGlobalDeletedIdsSet(globalSet, accountId);
  }
}

export function recordGlobalDeletedIds(msgIds: number[], accountId?: string): void {
  if (msgIds.length === 0) return;
  const set = loadGlobalDeletedIdsSet(accountId);
  let changed = false;
  for (const raw of msgIds) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0 && !set.has(n)) {
      set.add(n);
      changed = true;
    }
  }
  if (changed) {
    saveGlobalDeletedIdsSet(set, accountId);
  }
}

export function hasDeletedMessageId(
  chatId: string,
  msgId: number,
  accountId?: string
): boolean {
  if (!chatId || !Number.isFinite(msgId) || msgId <= 0) return false;
  if (loadDeletedIdsSet(accountId).has(`${chatId}:${msgId}`)) return true;
  const deletedMap = loadDeletedMessages(accountId);
  if (deletedMap[chatId]?.[String(msgId)]) return true;
  // In MTProto, UpdateDeleteMessages IDs are globally unique across DMs and basic groups (NOT channels/supergroups).
  if (!chatId.startsWith('-100') && loadGlobalDeletedIdsSet(accountId).has(msgId)) {
    return true;
  }
  return false;
}

export function loadDeletedMessages(accountId?: string): DeletedMap {
  const bucket = memoryBucket(accountId);
  const cached = deletedMsgsMemory.get(bucket);
  if (cached) return cached;
  const loaded = safeRead<DeletedMap>(deletedKey(accountId), {});
  const normalized: DeletedMap =
    loaded && typeof loaded === 'object' && !Array.isArray(loaded) ? loaded : {};
  deletedMsgsMemory.set(bucket, normalized);
  return normalized;
}

export function isAppearanceServiceMessage(
  msg: Partial<ChatMessage> | null | undefined
): boolean {
  if (!msg) return false;
  const cls = msg.serviceAction?.actionClass;
  if (
    cls === 'MessageActionSetChatTheme' ||
    cls === 'MessageActionSetChatWallPaper'
  ) {
    return true;
  }
  if (msg.serviceAction?.icon === 'theme' || Boolean(msg.serviceAction?.wallpaperInfo)) {
    return true;
  }
  const txt = (msg.serviceAction?.text || msg.text || '').toLowerCase();
  if (
    txt.includes('изменил(а) тему чата') ||
    txt.includes('изменил тему чата') ||
    txt.includes('изменила тему чата') ||
    txt.includes('изменили тему чата') ||
    txt.includes('сменил(а) тему') ||
    txt.includes('установил(а) тему') ||
    txt.includes('установил(а) новые обои') ||
    txt.includes('установил новые обои') ||
    txt.includes('установила новые обои') ||
    txt.includes('установили новые обои') ||
    txt.includes('установил(а) обои') ||
    txt.includes('изменил(а) обои') ||
    txt.includes('удалил(а) обои') ||
    txt.includes('сбросил(а) обои') ||
    txt.includes('убрал(а) обои')
  ) {
    return true;
  }
  return false;
}

export function saveDeletedMessage(msg: ChatMessage, accountId?: string): void {
  if (!msg || isLunaCallSignalText(msg.text) || isAppearanceServiceMessage(msg)) return;
  const all = loadDeletedMessages(accountId);
  if (!all[msg.chatId]) all[msg.chatId] = {};
  const {rawMessage: _ignore, ...snapshot} = msg;
  const existing = all[msg.chatId][String(msg.id)];
  const cachedMedia =
    msg.cachedMediaUrl ||
    existing?.cachedMediaUrl ||
    getCachedMessageMediaDataUrl(msg.chatId, msg.id) ||
    (msg.localPreviewUrl?.startsWith('data:') ? msg.localPreviewUrl : undefined);

  const entry: Omit<ChatMessage, 'rawMessage'> = {
    ...(existing ?? {}),
    ...snapshot,
    cachedMediaUrl: cachedMedia,
    isDeleted: true,
    deletedAt: existing?.deletedAt ?? msg.deletedAt ?? Math.floor(Date.now() / 1000),
  };
  all[msg.chatId][String(msg.id)] = entry;

  const idSet = loadDeletedIdsSet(accountId);
  idSet.add(`${msg.chatId}:${msg.id}`);
  saveDeletedIdsSet(idSet, accountId);

  // Also keep the persistent message cache entry marked deleted (never remove it!)
  const cachedMap = loadCachedMessagesMap(accountId);
  if (!cachedMap[msg.chatId]) cachedMap[msg.chatId] = {};
  cachedMap[msg.chatId][String(msg.id)] = {
    ...(cachedMap[msg.chatId][String(msg.id)] ?? {}),
    ...stripForCache(entry),
    isDeleted: true,
    deletedAt: entry.deletedAt,
  };
  pruneCachedMessagesMap(cachedMap);
  persistCachedMessagesMap(cachedMap, accountId);

  const chatKeys = Object.keys(all);
  let total = chatKeys.reduce((acc, k) => acc + Object.keys(all[k]).length, 0);
  if (total > 1500) {
    for (const ck of chatKeys) {
      if (total <= 1200) break;
      const ids = Object.keys(all[ck]).sort((a, b) => Number(a) - Number(b));
      while (ids.length > 0 && total > 1200) {
        const dropId = ids.shift()!;
        delete all[ck][dropId];
        total--;
      }
      if (Object.keys(all[ck]).length === 0) delete all[ck];
    }
  }

  // Mirror media DataURL into IndexedDB vault so TTL/deleted photos stay viewable beyond localStorage quota.
  if (entry.cachedMediaUrl) {
    void saveTtlMedia(msg.chatId, msg.id, entry.cachedMediaUrl, {
      mimeType: entry.cachedMediaMimeType || entry.media?.mimeType,
      ttlSeconds: entry.ttlSeconds,
    });
  }

  // If cachedDataUrl overflows localStorage quota, retry without base64 media so the text/marker is always saved.
  try {
    localStorage.setItem(deletedKey(accountId), JSON.stringify(all));
  } catch {
    if (entry.cachedMediaUrl) {
      all[msg.chatId][String(msg.id)] = {
        ...entry,
        cachedMediaUrl: undefined,
      };
      safeWrite(deletedKey(accountId), all);
    }
  }
}

export function getDeletedMessagesForChat(
  chatId: string,
  accountId?: string
): ChatMessage[] {
  const all = loadDeletedMessages(accountId);
  const map = all[chatId];
  if (!map) return [];
  return Object.values(map)
    .filter((m) => !isLunaCallSignalText(m.text) && !isAppearanceServiceMessage(m))
    .map((m) => ({
      ...m,
      cachedMediaUrl:
        m.cachedMediaUrl ||
        getTtlMediaFromMemory(m.chatId, m.id) ||
        getCachedMessageMediaDataUrl(m.chatId, m.id),
      isDeleted: true,
    }));
}

export function mergeDeletedMessagesForChat(
  chatId: string,
  messages: ChatMessage[],
  accountId?: string,
  options?: {minVisibleId?: number; maxVisibleId?: number; skipDeletedSnapshots?: boolean}
): ChatMessage[] {
  const deletedIds = loadDeletedIdsSet(accountId);
  const globalDeleted = chatId.startsWith('-100')
    ? null
    : loadGlobalDeletedIdsSet(accountId);
  const deletedSnapshots = options?.skipDeletedSnapshots
    ? []
    : getDeletedMessagesForChat(chatId, accountId);

  const byId = new Map<number, ChatMessage>();
  for (const m of messages) {
    if (isLunaCallSignalText(m.text)) continue;
    const isAppearance = isAppearanceServiceMessage(m);
    const isDel =
      !isAppearance &&
      (Boolean(m.isDeleted) ||
        deletedIds.has(`${chatId}:${m.id}`) ||
        Boolean(globalDeleted && globalDeleted.has(m.id)));
    const existing = byId.get(m.id);
    if (existing) {
      const mergedDeleted = !isAppearance && (Boolean(existing.isDeleted) || isDel);
      byId.set(m.id, {
        ...existing,
        ...m,
        cachedMediaUrl: m.cachedMediaUrl || existing.cachedMediaUrl,
        deletedAt: mergedDeleted ? (existing.deletedAt ?? m.deletedAt) : undefined,
        isDeleted: mergedDeleted ? true : undefined,
      });
    } else {
      byId.set(
        m.id,
        isDel
          ? {
              ...m,
              cachedMediaUrl: m.cachedMediaUrl || getCachedMessageMediaDataUrl(chatId, m.id),
              isDeleted: true,
            }
          : isAppearance && m.isDeleted
            ? {...m, isDeleted: undefined, deletedAt: undefined}
            : m
      );
    }
  }

  const minVisibleId =
    options?.minVisibleId && options.minVisibleId > 0 ? options.minVisibleId : 0;
  const maxVisibleId =
    options?.maxVisibleId && options.maxVisibleId > 0 ? options.maxVisibleId : 0;

  for (const dm of deletedSnapshots) {
    const existing = byId.get(dm.id);
    if (!existing) {
      // Do not inject much older or newer deleted messages outside the currently loaded history window
      // (they will appear in their true chronological spot as soon as the user scrolls to them)
      if (minVisibleId > 0 && dm.id < minVisibleId) {
        continue;
      }
      if (maxVisibleId > 0 && dm.id > maxVisibleId) {
        continue;
      }
      byId.set(dm.id, {...dm, isDeleted: true});
    } else {
      byId.set(dm.id, {
        ...existing,
        text: existing.text || dm.text,
        cachedMediaUrl: existing.cachedMediaUrl || dm.cachedMediaUrl,
        deletedAt: existing.deletedAt ?? dm.deletedAt,
        isDeleted: true,
      });
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    if (a.date !== b.date) return a.date - b.date;
    if (a.id < 0 && b.id < 0) return b.id - a.id;
    if (a.id < 0 && b.id > 0) return 1;
    if (a.id > 0 && b.id < 0) return -1;
    return a.id - b.id;
  });
}

export function countDeletedMessages(accountId?: string): number {
  const map = loadDeletedMessages(accountId);
  return Object.values(map).reduce((acc, m) => acc + Object.keys(m).length, 0);
}

export function estimateInMemoryMediaDataBytes(): number {
  let total = 0;
  for (const val of mediaDataCache.values()) {
    if (!val) continue;
    if (val.startsWith('data:')) {
      const commaIdx = val.indexOf(',');
      if (commaIdx !== -1) {
        const meta = val.slice(0, commaIdx);
        const payload = val.slice(commaIdx + 1);
        total += meta.includes(';base64')
          ? Math.floor((payload.length * 3) / 4)
          : payload.length * 2;
      } else {
        total += val.length;
      }
    }
  }
  return total;
}

export function clearInMemoryMediaDataCache(): void {
  mediaDataCache.clear();
}

export function clearAntiDeleteCache(accountId?: string): void {
  const bucket = memoryBucket(accountId);
  const pendingTimer = persistCacheTimers.get(bucket);
  if (pendingTimer !== undefined) {
    window.clearTimeout(pendingTimer);
    persistCacheTimers.delete(bucket);
  }
  safeRemove(deletedKey(accountId));
  safeRemove(deletedIdsKey(accountId));
  safeRemove(globalDeletedIdsKey(accountId));
  safeRemove(cachedMessagesKey(accountId));
  safeRemove(editsKey(accountId));
  cachedMsgsMemory.delete(bucket);
  deletedIdsMemory.delete(bucket);
  globalDeletedIdsMemory.delete(bucket);
  deletedMsgsMemory.delete(bucket);
  mediaDataCache.clear();
  void clearTtlVault();
  if (!accountId) {
    safeRemove(KEYS.deleted);
    safeRemove(KEYS.deletedIds);
    safeRemove(KEYS.globalDeletedIds);
    safeRemove(KEYS.cachedMessages);
    safeRemove(KEYS.edits);
    cachedMsgsMemory.clear();
    deletedIdsMemory.clear();
    globalDeletedIdsMemory.clear();
    deletedMsgsMemory.clear();
    for (const timer of persistCacheTimers.values()) {
      window.clearTimeout(timer);
    }
    persistCacheTimers.clear();
  }
}

export const deletedMessagesStore = {
  getDeletedIds: (accountId?: string): Set<string> => loadDeletedIdsSet(accountId),
  hasDeletedId: (chatId: string, msgId: number, accountId?: string): boolean =>
    hasDeletedMessageId(chatId, msgId, accountId),
  save: saveDeletedMessage,
  getForChat: getDeletedMessagesForChat,
  mergeForChat: mergeDeletedMessagesForChat,
  count: countDeletedMessages,
  clear: clearAntiDeleteCache,
};

type EditHistoryMap = Record<string, EditHistoryEntry[]>;

export function loadAllEditHistories(accountId?: string): EditHistoryMap {
  return safeRead<EditHistoryMap>(editsKey(accountId), {});
}

export function getEditHistory(
  chatId: string,
  msgId: number,
  accountId?: string
): EditHistoryEntry[] {
  const map = loadAllEditHistories(accountId);
  return map[`${chatId}:${msgId}`] ?? [];
}

export function appendEditHistory(
  chatId: string,
  msgId: number,
  previousText: string,
  accountId?: string
): EditHistoryEntry[] {
  const key = `${chatId}:${msgId}`;
  const map = loadAllEditHistories(accountId);
  const existing = map[key] ?? [];
  if (existing.length > 0 && existing[existing.length - 1].text === previousText) {
    return existing;
  }
  if (!previousText.trim() && existing.length === 0) {
    return existing;
  }
  const updated = [
    ...existing.slice(-7),
    {text: previousText, editedAt: Math.floor(Date.now() / 1000)},
  ];
  map[key] = updated;
  safeWrite(editsKey(accountId), map);
  return updated;
}

const MAX_LUNA_CALL_IDS = 300;
const lunaCallIdsMemory = new Map<string, Set<string>>();

function loadLunaCallIdsSet(accountId?: string): Set<string> {
  const bucket = memoryBucket(accountId);
  const existing = lunaCallIdsMemory.get(bucket);
  if (existing) return existing;
  const arr = safeRead<string[]>(lunaCallIdsKey(accountId), []);
  const set = new Set<string>(Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x) : []);
  lunaCallIdsMemory.set(bucket, set);
  return set;
}

function persistLunaCallIdsSet(set: Set<string>, accountId?: string): void {
  const trimmed = Array.from(set).slice(-MAX_LUNA_CALL_IDS);
  lunaCallIdsMemory.set(memoryBucket(accountId), new Set(trimmed));
  safeWrite(lunaCallIdsKey(accountId), trimmed);
}

export function recordLunaCallId(callId: string, accountId?: string): void {
  const id = String(callId || '').trim();
  if (!id) return;
  const set = loadLunaCallIdsSet(accountId);
  if (set.has(id)) return;
  set.add(id);
  persistLunaCallIdsSet(set, accountId);
}

export function removeLunaCallId(callId: string, accountId?: string): void {
  const id = String(callId || '').trim();
  if (!id) return;
  const set = loadLunaCallIdsSet(accountId);
  if (!set.has(id)) return;
  set.delete(id);
  persistLunaCallIdsSet(set, accountId);
}

export function hasLunaCallId(callId: string, accountId?: string): boolean {
  const id = String(callId || '').trim();
  if (!id) return false;
  return loadLunaCallIdsSet(accountId).has(id);
}

// ==================== COLD-START DIALOGS, UI STATE, SCROLL & FULL PROFILES ====================

export interface CachedDialogsSnapshot {
  main: ChatDialog[];
  archived: ChatDialog[];
  folders: AccountDialogFilter[];
  updatedAt: number;
}

function cachedDialogsKey(accountId?: string): string {
  return accountId ? `${KEYS.cachedDialogs}_${accountId}` : KEYS.cachedDialogs;
}

function uiStateKey(accountId?: string): string {
  return accountId ? `${KEYS.uiState}_${accountId}` : KEYS.uiState;
}

function scrollPositionsKey(accountId?: string): string {
  return accountId ? `${KEYS.scrollPositions}_${accountId}` : KEYS.scrollPositions;
}

function cachedProfilesKey(accountId?: string): string {
  return accountId ? `${KEYS.cachedProfiles}_${accountId}` : KEYS.cachedProfiles;
}

function slimDialogForCache(d: ChatDialog): ChatDialog {
  return d;
}

export function saveCachedDialogs(
  main: ChatDialog[],
  archived: ChatDialog[],
  folders: AccountDialogFilter[],
  accountId?: string
): void {
  if (!Array.isArray(main)) return;
  const payload: CachedDialogsSnapshot = {
    main: main.slice(0, 400).map(slimDialogForCache),
    archived: (archived || []).slice(0, 200).map(slimDialogForCache),
    folders: Array.isArray(folders) ? folders : [],
    updatedAt: Math.floor(Date.now() / 1000),
  };
  try {
    localStorage.setItem(cachedDialogsKey(accountId), JSON.stringify(payload));
  } catch {
    // Retry with fewer entries if localStorage quota is tight
    const slimPayload: CachedDialogsSnapshot = {
      main: main.slice(0, 120).map(slimDialogForCache),
      archived: (archived || []).slice(0, 40).map(slimDialogForCache),
      folders: Array.isArray(folders) ? folders : [],
      updatedAt: payload.updatedAt,
    };
    safeWrite(cachedDialogsKey(accountId), slimPayload);
  }
}

export function loadCachedDialogs(accountId?: string): CachedDialogsSnapshot | null {
  const data = safeRead<CachedDialogsSnapshot | null>(cachedDialogsKey(accountId), null);
  if (!data || !Array.isArray(data.main) || data.main.length === 0) return null;
  return {
    main: data.main,
    archived: Array.isArray(data.archived) ? data.archived : [],
    folders: Array.isArray(data.folders) ? data.folders : [],
    updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : 0,
  };
}

export interface PersistedUiState {
  activeFolderId: number | 'all';
  lastSelectedChatId: string | null;
}

export function saveUiState(state: Partial<PersistedUiState>, accountId?: string): void {
  const prev = loadUiState(accountId);
  safeWrite(uiStateKey(accountId), {
    activeFolderId:
      state.activeFolderId !== undefined ? state.activeFolderId : prev.activeFolderId,
    lastSelectedChatId:
      state.lastSelectedChatId !== undefined
        ? state.lastSelectedChatId
        : prev.lastSelectedChatId,
  });
}

export function loadUiState(accountId?: string): PersistedUiState {
  const stored = safeRead<Partial<PersistedUiState>>(uiStateKey(accountId), {});
  const rawFolder = stored.activeFolderId;
  const activeFolderId: number | 'all' =
    typeof rawFolder === 'number' && Number.isFinite(rawFolder) ? rawFolder : 'all';
  const lastSelectedChatId =
    typeof stored.lastSelectedChatId === 'string' && stored.lastSelectedChatId.trim()
      ? stored.lastSelectedChatId
      : null;
  return {activeFolderId, lastSelectedChatId};
}

export interface SavedScrollPosition {
  scrollTop: number;
  isNearBottom: boolean;
  updatedAt: number;
  latestMsgId?: number;
  anchorMsgId?: number;
  anchorOffset?: number;
}

const scrollPositionsMemory = new Map<string, Record<string, SavedScrollPosition>>();
const scrollPersistTimers = new Map<string, number>();

function loadScrollMap(accountId?: string): Record<string, SavedScrollPosition> {
  const bucket = memoryBucket(accountId);
  const existing = scrollPositionsMemory.get(bucket);
  if (existing) return existing;
  const loaded = safeRead<Record<string, SavedScrollPosition>>(scrollPositionsKey(accountId), {});
  const normalized = loaded && typeof loaded === 'object' && !Array.isArray(loaded) ? loaded : {};
  scrollPositionsMemory.set(bucket, normalized);
  return normalized;
}

export function flushChatScrollPositions(accountId?: string): void {
  const bucket = memoryBucket(accountId);
  const existingTimer = scrollPersistTimers.get(bucket);
  if (existingTimer !== undefined) {
    window.clearTimeout(existingTimer);
    scrollPersistTimers.delete(bucket);
    safeWrite(scrollPositionsKey(accountId), loadScrollMap(accountId));
  }
}

export function saveChatScrollPosition(
  chatId: string,
  scrollTop: number,
  isNearBottom: boolean,
  accountId?: string,
  meta?: {latestMsgId?: number; anchorMsgId?: number; anchorOffset?: number},
  immediate = false
): void {
  if (!chatId || !Number.isFinite(scrollTop)) return;
  const bucket = memoryBucket(accountId);
  const map = loadScrollMap(accountId);
  if (isNearBottom) {
    if (!map[chatId]) return;
    delete map[chatId];
  } else {
    map[chatId] = {
      scrollTop: Math.max(0, Math.round(scrollTop)),
      isNearBottom: false,
      updatedAt: Math.floor(Date.now() / 1000),
      ...(meta?.latestMsgId && meta.latestMsgId > 0 ? {latestMsgId: meta.latestMsgId} : {}),
      ...(meta?.anchorMsgId && meta.anchorMsgId > 0
        ? {
            anchorMsgId: meta.anchorMsgId,
            anchorOffset:
              typeof meta.anchorOffset === 'number' && Number.isFinite(meta.anchorOffset)
                ? Math.round(meta.anchorOffset)
                : 0,
          }
        : {}),
    };
  }

  // Bound stored scroll positions to 200 most recent chats
  const entries = Object.entries(map);
  if (entries.length > 200) {
    entries.sort((a, b) => (b[1]?.updatedAt ?? 0) - (a[1]?.updatedAt ?? 0));
    const trimmed: Record<string, SavedScrollPosition> = {};
    for (const [k, v] of entries.slice(0, 200)) trimmed[k] = v;
    scrollPositionsMemory.set(bucket, trimmed);
  }

  const existingTimer = scrollPersistTimers.get(bucket);
  if (existingTimer !== undefined) {
    window.clearTimeout(existingTimer);
    scrollPersistTimers.delete(bucket);
  }
  if (immediate) {
    safeWrite(scrollPositionsKey(accountId), loadScrollMap(accountId));
  } else {
    scrollPersistTimers.set(
      bucket,
      window.setTimeout(() => {
        scrollPersistTimers.delete(bucket);
        safeWrite(scrollPositionsKey(accountId), loadScrollMap(accountId));
      }, 300)
    );
  }
}

export function loadChatScrollPosition(
  chatId: string,
  accountId?: string
): SavedScrollPosition | null {
  if (!chatId) return null;
  const map = loadScrollMap(accountId);
  return map[chatId] ?? null;
}

const fullProfileMemory = new Map<string, Record<string, {info: FullProfileInfo; updatedAt: number}>>();
const profilePersistTimers = new Map<string, number>();

function loadFullProfilesMap(
  accountId?: string
): Record<string, {info: FullProfileInfo; updatedAt: number}> {
  const bucket = memoryBucket(accountId);
  const existing = fullProfileMemory.get(bucket);
  if (existing) return existing;
  const loaded = safeRead<Record<string, {info: FullProfileInfo; updatedAt: number}>>(
    cachedProfilesKey(accountId),
    {}
  );
  const normalized = loaded && typeof loaded === 'object' && !Array.isArray(loaded) ? loaded : {};
  fullProfileMemory.set(bucket, normalized);
  return normalized;
}

export function saveCachedFullProfile(
  entityId: string,
  info: FullProfileInfo,
  accountId?: string,
  immediate = false
): void {
  if (!entityId || !info) return;
  const bucket = memoryBucket(accountId);
  const map = loadFullProfilesMap(accountId);
  map[entityId] = {
    info,
    updatedAt: Math.floor(Date.now() / 1000),
  };

  const keys = Object.keys(map);
  if (keys.length > 250) {
    keys.sort((a, b) => (map[a]?.updatedAt ?? 0) - (map[b]?.updatedAt ?? 0));
    for (const k of keys.slice(0, keys.length - 250)) {
      delete map[k];
    }
  }

  const timer = profilePersistTimers.get(bucket);
  if (timer !== undefined) {
    window.clearTimeout(timer);
    profilePersistTimers.delete(bucket);
  }
  if (immediate) {
    safeWrite(cachedProfilesKey(accountId), map);
    return;
  }
  profilePersistTimers.set(
    bucket,
    window.setTimeout(() => {
      profilePersistTimers.delete(bucket);
      safeWrite(cachedProfilesKey(accountId), map);
    }, 500)
  );
}

export function loadCachedFullProfile(
  entityId: string,
  accountId?: string
): FullProfileInfo | null {
  if (!entityId) return null;
  const map = loadFullProfilesMap(accountId);
  return map[entityId]?.info ?? null;
}
