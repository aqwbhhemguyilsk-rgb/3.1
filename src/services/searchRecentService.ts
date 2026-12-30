import {Api, TelegramClient} from 'teleproto';
import bigInt from 'big-integer';
import type {ChatDialog} from '../types/telegram';
import {telegramService} from './telegramClient';

export interface RecentSearchObject {
  dialog: ChatDialog;
  time: number; // Date.now()
}

export type TopPeerCategoryKind = 'correspondent' | 'botInline' | 'channel';

export interface TopPeerEntry {
  dialog: ChatDialog;
  categoryKind: TopPeerCategoryKind;
  rating: number;
}

const STORAGE_PREFIX = 'luna_recent_search_v1_';
const MAX_RECENT_ITEMS = 25;

function getStorageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId || 'default'}`;
}

/**
 * Analog of Telegram-FOSS SearchAdapter.loadRecentSearch():
 * Loads recently opened search dialogs scoped to the active userId.
 */
export function loadRecentSearch(userId: string): RecentSearchObject[] {
  if (typeof window === 'undefined' || !userId) return [];
  try {
    const raw = window.localStorage.getItem(getStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: RecentSearchObject[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof item.time === 'number' &&
        item.dialog &&
        typeof item.dialog.id === 'string' &&
        typeof item.dialog.title === 'string' &&
        !seen.has(item.dialog.id)
      ) {
        seen.add(item.dialog.id);
        valid.push({dialog: item.dialog as ChatDialog, time: item.time});
      }
    }
    return valid
      .sort((a, b) => b.time - a.time)
      .slice(0, MAX_RECENT_ITEMS);
  } catch {
    return [];
  }
}

function persistRecentSearch(userId: string, items: RecentSearchObject[]): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.localStorage.setItem(
      getStorageKey(userId),
      JSON.stringify(items.slice(0, MAX_RECENT_ITEMS))
    );
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Analog of Telegram-FOSS SearchAdapter.putRecentSearch(long did, TLObject object):
 * Moves an existing dialog to index 0 or prepends a new one with updated timestamp.
 */
export function putRecentSearch(
  userId: string,
  dialog: ChatDialog
): RecentSearchObject[] {
  if (!userId || !dialog?.id) return [];
  const existing = loadRecentSearch(userId).filter((e) => e.dialog.id !== dialog.id);
  const next: RecentSearchObject[] = [
    {dialog, time: Date.now()},
    ...existing,
  ].slice(0, MAX_RECENT_ITEMS);
  persistRecentSearch(userId, next);
  return next;
}

/**
 * Analog of Telegram-FOSS SearchAdapter.deleteRecentSearch(long did).
 */
export function deleteRecentSearch(
  userId: string,
  dialogId: string
): RecentSearchObject[] {
  if (!userId || !dialogId) return [];
  const next = loadRecentSearch(userId).filter((e) => e.dialog.id !== dialogId);
  persistRecentSearch(userId, next);
  return next;
}

/**
 * Analog of Telegram-FOSS SearchAdapter.clearRecentSearch().
 */
export function clearRecentSearch(userId: string): RecentSearchObject[] {
  if (typeof window === 'undefined' || !userId) return [];
  try {
    window.localStorage.removeItem(getStorageKey(userId));
  } catch {
    // ignore
  }
  return [];
}

function resolvePeerIdString(peer: Api.TypePeer): string | null {
  if (peer instanceof Api.PeerUser) {
    return peer.userId.toString();
  }
  if (peer instanceof Api.PeerChat) {
    return `-${peer.chatId.toString()}`;
  }
  if (peer instanceof Api.PeerChannel) {
    return `-100${peer.channelId.toString()}`;
  }
  return null;
}

function resolveCategoryKind(category: Api.TypeTopPeerCategory): TopPeerCategoryKind {
  if (category instanceof Api.TopPeerCategoryBotsInline) {
    return 'botInline';
  }
  if (category instanceof Api.TopPeerCategoryChannels) {
    return 'channel';
  }
  return 'correspondent';
}

/**
 * Analog of Telegram-FOSS MediaDataController.loadHints():
 * Fetches top correspondents, inline bots, and channels directly from Telegram MTProto.
 */
export async function fetchTopPeers(
  client: TelegramClient,
  limit = 20
): Promise<TopPeerEntry[]> {
  const res = await client.invoke(
    new Api.contacts.GetTopPeers({
      correspondents: true,
      botsInline: true,
      channels: true,
      limit,
      hash: bigInt.zero,
    })
  );

  if (!(res instanceof Api.contacts.TopPeers)) {
    return [];
  }

  const usersById = new Map<string, Api.TypeUser>();
  for (const u of res.users || []) {
    if (u instanceof Api.User) {
      usersById.set(u.id.toString(), u);
    }
  }

  const chatsById = new Map<string, Api.TypeChat>();
  for (const c of res.chats || []) {
    if (c instanceof Api.Chat) {
      chatsById.set(`-${c.id.toString()}`, c);
    } else if (c instanceof Api.Channel) {
      chatsById.set(`-100${c.id.toString()}`, c);
    }
  }

  const byId = new Map<string, TopPeerEntry>();
  const myId = telegramService.getMyId();

  for (const catPeers of res.categories || []) {
    const categoryKind = resolveCategoryKind(catPeers.category);
    for (const tp of catPeers.peers || []) {
      const idStr = resolvePeerIdString(tp.peer);
      if (!idStr || (myId && idStr === myId)) continue;
      if (byId.has(idStr)) continue;

      const entity = usersById.get(idStr) ?? chatsById.get(idStr);
      if (!entity) continue;

      const dialog = telegramService.registerResolvedEntity(entity);
      if (!dialog) continue;

      byId.set(idStr, {
        dialog,
        categoryKind,
        rating: typeof tp.rating === 'number' ? tp.rating : 0,
      });
    }
  }

  const priority: Record<TopPeerCategoryKind, number> = {
    correspondent: 0,
    botInline: 1,
    channel: 2,
  };

  return Array.from(byId.values())
    .sort((a, b) => {
      const catDiff = priority[a.categoryKind] - priority[b.categoryKind];
      if (catDiff !== 0) return catDiff;
      return b.rating - a.rating;
    })
    .slice(0, limit);
}

/**
 * Analog of Telegram-FOSS MediaDataController.removePeer():
 * Resets a peer's TopPeer rating on Telegram servers via Api.contacts.ResetTopPeerRating.
 */
export async function resetTopPeerRatingOnServer(
  client: TelegramClient,
  entry: TopPeerEntry
): Promise<boolean> {
  try {
    const category =
      entry.categoryKind === 'botInline'
        ? new Api.TopPeerCategoryBotsInline()
        : entry.categoryKind === 'channel'
          ? new Api.TopPeerCategoryChannels()
          : new Api.TopPeerCategoryCorrespondents();

    const rawId = entry.dialog.id.trim();
    const peerArg = /^-?\d+$/.test(rawId) ? bigInt(rawId) : rawId;
    const peer = await client.getInputEntity(peerArg as never);

    await client.invoke(
      new Api.contacts.ResetTopPeerRating({
        category,
        peer,
      })
    );
    return true;
  } catch (err) {
    console.warn('[TopPeers] ResetTopPeerRating failed:', err);
    return false;
  }
}
