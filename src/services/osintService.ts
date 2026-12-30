import {Api} from 'teleproto';
import {telegramService} from './telegramClient';
import {getAllCachedMessages, loadCachedDialogs} from './storage';

const PROFILE_HISTORY_KEY = 'luna_osint_profile_history_v1';
const MAX_TRACKED_PROFILES = 250;
const MAX_HISTORY_PER_PROFILE = 30;

export interface ProfileHistoryEntry {
  at: number;
  name: string;
  username?: string;
  bio?: string;
}

type ProfileHistoryStore = Record<string, ProfileHistoryEntry[]>;

export interface CommonChatItem {
  id: string;
  title: string;
  username?: string;
  isChannel: boolean;
  membersCount?: number;
}

export interface CollectibleUsernameItem {
  username: string;
  active: boolean;
  editable: boolean;
}

export interface ProfileOsintFlags {
  premium: boolean;
  verified: boolean;
  bot: boolean;
  scam: boolean;
  fake: boolean;
  deleted: boolean;
  contact: boolean;
  support: boolean;
  restricted: boolean;
  closeFriend: boolean;
  storiesHidden: boolean;
  dcId?: number;
}

export interface ProfileEntityDetails {
  phone?: string;
  langCode?: string;
  statusLabel?: string;
  wasOnlineAt?: number;
  hasEmojiStatus: boolean;
  storiesMaxId?: number;
  botInfoVersion?: number;
  botInlinePlaceholder?: string;
  botChatHistory?: boolean;
  botNochats?: boolean;
  collectibleUsernames: CollectibleUsernameItem[];
}

export interface LocalFootprintChatItem {
  chatId: string;
  title: string;
  count: number;
  lastDate: number;
}

export interface ObservedNameItem {
  name: string;
  source: 'message' | 'reply' | 'forward';
  count: number;
  firstSeen: number;
  lastSeen: number;
}

export interface LocalUserFootprint {
  totalMessagesSeen: number;
  totalForwardsSeen: number;
  firstSeenDate?: number;
  lastSeenDate?: number;
  observedNames: ObservedNameItem[];
  activeChats: LocalFootprintChatItem[];
  scannedChatsCount: number;
}

export interface ParsedUrlInspection {
  raw: string;
  valid: boolean;
  protocol: string;
  host: string;
  pathname: string;
  queryParams: Array<[string, string]>;
  hash: string;
  isTelegramLink: boolean;
  telegramType?: string;
  telegramTarget?: string;
  warnings: string[];
}

export const TELEGRAM_ARCHIVE_BOTS: Array<{
  username: string;
  label: string;
  desc: string;
}> = [
  {
    username: 'SangMataInfo_bot',
    label: '@SangMataInfo_bot',
    desc: 'История имён и @username',
  },
  {
    username: 'creationdatebot',
    label: '@creationdatebot',
    desc: 'Оценка даты регистрации',
  },
];

const KNOWN_SHORTENERS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'is.gd',
  'buff.ly',
  'cutt.ly',
  'clck.ru',
  'vk.cc',
  'rb.gy',
  'shorturl.at',
  'rebrand.ly',
  'tiny.cc',
]);

/**
 * Estimates approximate Telegram account creation period based on numeric user ID ranges.
 * Clearly presented to users as an estimate (exact registration dates are not exposed by MTProto).
 */
export function estimateRegistrationDateById(userId: string): {
  label: string;
  note: string;
} {
  const numeric = Number(String(userId).replace(/[^0-9]/g, ''));
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return {label: 'Неизвестно', note: 'Не удалось определить диапазон ID'};
  }

  const anchors: Array<{id: number; label: string}> = [
    {id: 100_000_000, label: '2013–2015'},
    {id: 276_840_999, label: 'ок. ноя 2016'},
    {id: 410_000_000, label: 'ок. 2017'},
    {id: 650_000_000, label: 'ок. 2018'},
    {id: 950_000_000, label: 'ок. 2019'},
    {id: 1_350_000_000, label: 'ок. 2020'},
    {id: 1_950_000_000, label: 'ок. 2021'},
    {id: 5_200_000_000, label: 'ок. 2022'},
    {id: 6_200_000_000, label: 'ок. 2023'},
    {id: 7_200_000_000, label: 'ок. 2024'},
    {id: 8_100_000_000, label: 'ок. 2025'},
    {id: 9_000_000_000, label: '2025–2026'},
  ];

  for (const a of anchors) {
    if (numeric <= a.id) {
      return {
        label: a.label,
        note: 'Оценка по диапазону Telegram ID',
      };
    }
  }
  return {
    label: '2026+',
    note: 'Новый диапазон Telegram ID',
  };
}

function loadHistoryStore(): ProfileHistoryStore {
  try {
    const raw = localStorage.getItem(PROFILE_HISTORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as ProfileHistoryStore) : {};
  } catch {
    return {};
  }
}

function saveHistoryStore(store: ProfileHistoryStore): void {
  try {
    const keys = Object.keys(store);
    if (keys.length > MAX_TRACKED_PROFILES) {
      keys
        .sort((a, b) => {
          const la = store[a]?.[0]?.at ?? 0;
          const lb = store[b]?.[0]?.at ?? 0;
          return lb - la;
        })
        .slice(MAX_TRACKED_PROFILES)
        .forEach((k) => {
          delete store[k];
        });
    }
    localStorage.setItem(PROFILE_HISTORY_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}

export function recordProfileSnapshot(snapshot: {
  id: string;
  name: string;
  username?: string;
  bio?: string;
}): ProfileHistoryEntry[] {
  if (!snapshot.id || !snapshot.name) return [];
  const store = loadHistoryStore();
  const existing = Array.isArray(store[snapshot.id]) ? store[snapshot.id] : [];
  const latest = existing[0];
  const normUser = snapshot.username?.replace(/^@/, '').trim() || undefined;
  const normBio = snapshot.bio?.trim() || undefined;

  if (
    latest &&
    latest.name === snapshot.name.trim() &&
    (latest.username || undefined) === normUser &&
    (latest.bio || undefined) === normBio
  ) {
    return existing;
  }

  const nextEntry: ProfileHistoryEntry = {
    at: Date.now(),
    name: snapshot.name.trim(),
    username: normUser,
    bio: normBio,
  };
  const updated = [nextEntry, ...existing].slice(0, MAX_HISTORY_PER_PROFILE);
  store[snapshot.id] = updated;
  saveHistoryStore(store);
  return updated;
}

export function getProfileHistory(id: string): ProfileHistoryEntry[] {
  const store = loadHistoryStore();
  return Array.isArray(store[id]) ? store[id] : [];
}

export function inspectUserFlags(id: string): ProfileOsintFlags {
  const entity = telegramService.resolvePeer(id) as
    | {
        premium?: boolean;
        verified?: boolean;
        bot?: boolean;
        scam?: boolean;
        fake?: boolean;
        deleted?: boolean;
        contact?: boolean;
        support?: boolean;
        restricted?: boolean;
        closeFriend?: boolean;
        storiesHidden?: boolean;
        photo?: {dcId?: number};
      }
    | undefined;

  return {
    premium: Boolean(entity?.premium),
    verified: Boolean(entity?.verified),
    bot: Boolean(entity?.bot),
    scam: Boolean(entity?.scam),
    fake: Boolean(entity?.fake),
    deleted: Boolean(entity?.deleted),
    contact: Boolean(entity?.contact),
    support: Boolean(entity?.support),
    restricted: Boolean(entity?.restricted),
    closeFriend: Boolean(entity?.closeFriend),
    storiesHidden: Boolean(entity?.storiesHidden),
    dcId: typeof entity?.photo?.dcId === 'number' ? entity.photo.dcId : undefined,
  };
}

export function inspectEntityDetails(id: string): ProfileEntityDetails {
  const entity = telegramService.resolvePeer(id) as
    | {
        phone?: string;
        langCode?: string;
        status?: unknown;
        emojiStatus?: unknown;
        storiesMaxId?: number;
        botInfoVersion?: number;
        botInlinePlaceholder?: string;
        botChatHistory?: boolean;
        botNochats?: boolean;
        usernames?: Array<{
          username?: string;
          active?: boolean;
          editable?: boolean;
        }>;
      }
    | undefined;

  let statusLabel: string | undefined;
  let wasOnlineAt: number | undefined;
  const st = entity?.status;
  if (st instanceof Api.UserStatusOnline) {
    statusLabel = 'В сети';
  } else if (st instanceof Api.UserStatusOffline) {
    if (typeof st.wasOnline === 'number' && st.wasOnline > 0) {
      wasOnlineAt = st.wasOnline * 1000;
    }
    statusLabel = 'Был(а) в сети';
  } else if (st instanceof Api.UserStatusRecently) {
    statusLabel = 'Был(а) недавно';
  } else if (st instanceof Api.UserStatusLastWeek) {
    statusLabel = 'Был(а) на прошлой неделе';
  } else if (st instanceof Api.UserStatusLastMonth) {
    statusLabel = 'Был(а) в прошлом месяце';
  }

  const collectibleUsernames: CollectibleUsernameItem[] = [];
  if (Array.isArray(entity?.usernames)) {
    for (const u of entity.usernames) {
      const clean = u?.username?.replace(/^@/, '').trim();
      if (clean) {
        collectibleUsernames.push({
          username: clean,
          active: u.active !== false,
          editable: Boolean(u.editable),
        });
      }
    }
  }

  const hasEmojiStatus = Boolean(
    entity?.emojiStatus && !(entity.emojiStatus instanceof Api.EmojiStatusEmpty)
  );

  return {
    phone: entity?.phone ? `+${String(entity.phone).replace(/^\+/, '')}` : undefined,
    langCode: entity?.langCode || undefined,
    statusLabel,
    wasOnlineAt,
    hasEmojiStatus,
    storiesMaxId:
      typeof entity?.storiesMaxId === 'number' && entity.storiesMaxId > 0
        ? entity.storiesMaxId
        : undefined,
    botInfoVersion:
      typeof entity?.botInfoVersion === 'number' ? entity.botInfoVersion : undefined,
    botInlinePlaceholder: entity?.botInlinePlaceholder || undefined,
    botChatHistory: typeof entity?.botChatHistory === 'boolean' ? entity.botChatHistory : undefined,
    botNochats: typeof entity?.botNochats === 'boolean' ? entity.botNochats : undefined,
    collectibleUsernames,
  };
}

/**
 * Scans all locally cached chats and messages to reconstruct real observed activity:
 * every chat where this user wrote/forwarded messages, first/last seen timestamps,
 * and every distinct historical senderName / replyToSenderName / forwardedFrom seen locally.
 */
export function scanLocalUserFootprint(userId: string): LocalUserFootprint {
  const empty: LocalUserFootprint = {
    totalMessagesSeen: 0,
    totalForwardsSeen: 0,
    observedNames: [],
    activeChats: [],
    scannedChatsCount: 0,
  };
  if (!userId || userId === 'me') return empty;

  const accountId = telegramService.getMyId() ?? undefined;
  const cachedByChat = getAllCachedMessages(accountId);
  const chatIds = Object.keys(cachedByChat);
  if (chatIds.length === 0) return empty;

  const dialogsSnap = loadCachedDialogs(accountId);
  const dialogTitles = new Map<string, string>();
  if (dialogsSnap) {
    for (const d of [...dialogsSnap.main, ...dialogsSnap.archived]) {
      dialogTitles.set(d.id, d.title);
    }
  }

  let totalMessagesSeen = 0;
  let totalForwardsSeen = 0;
  let firstSeenDate: number | undefined;
  let lastSeenDate: number | undefined;

  const nameMap = new Map<string, ObservedNameItem>();
  const chatMap = new Map<string, LocalFootprintChatItem>();

  const recordName = (
    rawName: string | undefined,
    source: ObservedNameItem['source'],
    tsMs: number
  ) => {
    const clean = rawName?.trim();
    if (!clean || clean === 'Избранное' || clean === 'Вы') return;
    const key = clean.toLowerCase();
    const existing = nameMap.get(key);
    if (existing) {
      existing.count += 1;
      if (tsMs > 0 && tsMs < existing.firstSeen) existing.firstSeen = tsMs;
      if (tsMs > existing.lastSeen) existing.lastSeen = tsMs;
    } else {
      nameMap.set(key, {
        name: clean,
        source,
        count: 1,
        firstSeen: tsMs > 0 ? tsMs : Date.now(),
        lastSeen: tsMs > 0 ? tsMs : Date.now(),
      });
    }
  };

  const bumpDate = (tsMs: number) => {
    if (!tsMs || tsMs <= 0) return;
    if (firstSeenDate === undefined || tsMs < firstSeenDate) firstSeenDate = tsMs;
    if (lastSeenDate === undefined || tsMs > lastSeenDate) lastSeenDate = tsMs;
  };

  for (const cid of chatIds) {
    const list = cachedByChat[cid] || [];
    const byId = new Map<number, (typeof list)[number]>();
    for (const m of list) {
      if (m.id > 0) byId.set(m.id, m);
    }

    for (const m of list) {
      const tsMs = m.date ? (m.date > 1e12 ? m.date : m.date * 1000) : 0;
      const isDirectAuthor =
        m.senderId === userId || (!m.out && m.chatId === userId && !m.senderId);
      const isForwardAuthor = m.forwardedFromId === userId;

      if (isDirectAuthor) {
        totalMessagesSeen += 1;
        bumpDate(tsMs);
        recordName(m.senderName, 'message', tsMs);

        const prevChat = chatMap.get(cid);
        if (prevChat) {
          prevChat.count += 1;
          if (tsMs > prevChat.lastDate) prevChat.lastDate = tsMs;
        } else {
          chatMap.set(cid, {
            chatId: cid,
            title: dialogTitles.get(cid) || (cid === userId ? 'Личный чат' : `Чат ${cid}`),
            count: 1,
            lastDate: tsMs,
          });
        }
      }

      if (isForwardAuthor) {
        totalForwardsSeen += 1;
        const fwdMs = m.forwardedFromDate
          ? m.forwardedFromDate > 1e12
            ? m.forwardedFromDate
            : m.forwardedFromDate * 1000
          : tsMs;
        bumpDate(fwdMs);
        recordName(m.forwardedFrom, 'forward', fwdMs);
      }

      if (m.replyToMsgId && m.replyToSenderName) {
        const replied = byId.get(m.replyToMsgId);
        if (replied && replied.senderId === userId) {
          recordName(m.replyToSenderName, 'reply', tsMs);
        }
      }
    }
  }

  return {
    totalMessagesSeen,
    totalForwardsSeen,
    firstSeenDate,
    lastSeenDate,
    observedNames: Array.from(nameMap.values()).sort((a, b) => b.lastSeen - a.lastSeen),
    activeChats: Array.from(chatMap.values()).sort((a, b) => b.count - a.count),
    scannedChatsCount: chatIds.length,
  };
}

export async function fetchCommonChatsForUser(userId: string): Promise<CommonChatItem[]> {
  const client = telegramService.getRawClient();
  if (!client || !userId || userId === 'me') return [];
  try {
    await telegramService.ensureConnected();
    const raw = telegramService.resolvePeer(userId);
    const input = await client.getInputEntity(
      (raw || userId) as Parameters<typeof client.getInputEntity>[0]
    );
    if (!(input instanceof Api.InputPeerUser)) return [];

    const res = await client.invoke(
      new Api.messages.GetCommonChats({
        userId: new Api.InputUser({
          userId: input.userId,
          accessHash: input.accessHash,
        }),
        maxId: 0 as unknown as Api.long,
        limit: 100,
      })
    );

    const chats = Array.isArray(res.chats) ? res.chats : [];
    const list: CommonChatItem[] = [];
    for (const c of chats) {
      if (c instanceof Api.Channel) {
        const key = `-100${c.id.toString()}`;
        telegramService.registerEntity(key, c);
        list.push({
          id: key,
          title: c.title || 'Канал',
          username: c.username || undefined,
          isChannel: Boolean(c.broadcast),
          membersCount: typeof c.participantsCount === 'number' ? c.participantsCount : undefined,
        });
      } else if (c instanceof Api.Chat) {
        const key = `-${c.id.toString()}`;
        telegramService.registerEntity(key, c);
        list.push({
          id: key,
          title: c.title || 'Группа',
          isChannel: false,
          membersCount: typeof c.participantsCount === 'number' ? c.participantsCount : undefined,
        });
      }
    }
    return list;
  } catch {
    return [];
  }
}

export function buildOsintSearchLinks(username?: string, fallbackName?: string): Array<{
  label: string;
  url: string;
}> {
  const cleanUser = username?.replace(/^@/, '').trim();
  const query = cleanUser ? `"${cleanUser}"` : fallbackName ? `"${fallbackName.trim()}"` : '';
  if (!query) return [];
  const enc = encodeURIComponent(query);
  const links: Array<{label: string; url: string}> = [
    {label: 'Google', url: `https://www.google.com/search?q=${enc}`},
    {label: 'Яндекс', url: `https://yandex.ru/search/?text=${enc}`},
    {label: 'DuckDuckGo', url: `https://duckduckgo.com/?q=${enc}`},
    {label: 'GitHub', url: `https://github.com/search?q=${enc}&type=users`},
    {label: 'Reddit', url: `https://www.reddit.com/search/?q=${enc}`},
  ];
  if (cleanUser) {
    links.push({
      label: 'Wayback',
      url: `https://web.archive.org/web/*/https://t.me/${encodeURIComponent(cleanUser)}`,
    });
    links.push({
      label: 'Fragment',
      url: `https://fragment.com/username/${encodeURIComponent(cleanUser)}`,
    });
  }
  return links;
}

export function inspectUrlInfo(rawUrl: string): ParsedUrlInspection {
  const trimmed = (rawUrl || '').trim();
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const warnings: string[] = [];

  try {
    const parsed = new URL(normalized);
    const host = parsed.hostname.toLowerCase();
    const isHttp = parsed.protocol === 'http:';
    const queryParams = Array.from(parsed.searchParams.entries());

    if (isHttp) warnings.push('Незашифрованное соединение (HTTP)');
    if (host.includes('xn--')) warnings.push('Обнаружен punycode (возможная подмена символов домена)');
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) warnings.push('Ссылка ведёт напрямую на IP-адрес');
    if (KNOWN_SHORTENERS.has(host)) warnings.push('Сокращатель ссылок — возможен скрытый редирект');
    if (parsed.username || parsed.password) warnings.push('Содержит встроенные учётные данные в URL');

    const redirectKeys = ['url', 'redirect', 'redirect_url', 'next', 'goto', 'to', 'r', 'dest'];
    for (const [k, v] of queryParams) {
      if (redirectKeys.includes(k.toLowerCase()) && /^https?:\/\//i.test(v)) {
        warnings.push(`Параметр «${k}» содержит вложенный URL (редирект)`);
      }
    }

    let isTelegramLink = false;
    let telegramType: string | undefined;
    let telegramTarget: string | undefined;

    if (host === 't.me' || host === 'telegram.me' || host === 'telegram.dog') {
      isTelegramLink = true;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts[0]?.startsWith('+') || parts[0] === 'joinchat') {
        telegramType = 'Приглашение в чат/канал';
        telegramTarget = parts[0] === 'joinchat' ? parts[1] : parts[0];
      } else if (parts[0] === 'addstickers' || parts[0] === 'addemoji') {
        telegramType = parts[0] === 'addemoji' ? 'Набор эмодзи' : 'Набор стикеров';
        telegramTarget = parts[1];
      } else if (parts[0] === 'nft' || parts[0] === 'gift') {
        telegramType = 'Подарок / NFT';
        telegramTarget = parts[1];
      } else if (parts[0] === 's' && parts[1]) {
        telegramType = 'Веб-превью канала';
        telegramTarget = `@${parts[1]}`;
      } else if (parts[0] === 'c' && parts[1]) {
        telegramType = 'Пост в приватном канале';
        telegramTarget = `ID ${parts[1]}${parts[2] ? ` / #${parts[2]}` : ''}`;
      } else if (parts[0] && parts[1] && /^\d+$/.test(parts[1])) {
        telegramType = 'Публичное сообщение / пост';
        telegramTarget = `@${parts[0]} / #${parts[1]}`;
      } else if (parts[0]) {
        const startParam = parsed.searchParams.get('start') || parsed.searchParams.get('startapp');
        telegramType = startParam ? 'Запуск бота / Mini App' : 'Профиль, бот или канал';
        telegramTarget = `@${parts[0]}`;
      }
    }

    return {
      raw: trimmed,
      valid: true,
      protocol: parsed.protocol.replace(':', '').toUpperCase(),
      host,
      pathname: parsed.pathname || '/',
      queryParams,
      hash: parsed.hash,
      isTelegramLink,
      telegramType,
      telegramTarget,
      warnings,
    };
  } catch {
    return {
      raw: trimmed,
      valid: false,
      protocol: '—',
      host: trimmed,
      pathname: '/',
      queryParams: [],
      hash: '',
      isTelegramLink: false,
      warnings: ['Не удалось разобрать URL'],
    };
  }
}
