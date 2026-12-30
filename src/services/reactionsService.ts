import { Buffer } from 'buffer';
import bigInt from 'big-integer';
import { Api, TelegramClient } from 'teleproto';
import { inflate, ungzip } from 'pako';
import { enqueueWsDownload } from './wsDownloadQueue';

export interface PaidReactorEntry {
  id?: string;
  name: string;
  username?: string;
  count: number;
  top?: boolean;
  my?: boolean;
  anonymous?: boolean;
}

export interface PaidReactionLeaderboard {
  reactors: PaidReactorEntry[];
  totalStars: number;
  myAnonymous: boolean;
  myCount: number;
}

export interface ParsedReaction {
  emoticon: string;
  count: number;
  chosen: boolean;
  reactorUserIds?: string[];
  customEmojiDocId?: string;
  isPaid?: boolean;
  topReactors?: PaidReactorEntry[];
}

export interface ParsedReactionWithPeers extends ParsedReaction {
  reactorUserIds: string[];
}

export interface AvailableReactionMeta {
  reaction: string;
  title: string;
  staticIcon: Api.Document | null;
  selectAnimation: Api.Document | null;
  centerIcon: Api.Document | null;
  aroundAnimation: Api.Document | null;
  activateAnimation: Api.Document | null;
  appearAnimation: Api.Document | null;
}

export type ReactionAnimationKind =
  | 'select'
  | 'static'
  | 'activate'
  | 'center'
  | 'around'
  | 'appear';

// Базовый список бесплатных стандартных реакций Telegram (для порядка и ожидания загрузки с сервера)
export const DEFAULT_TG_REACTIONS = [
  '👍', '❤️', '🔥', '🥰', '👏', '😁', '🤔', '🤯', '😱', '🤬',
  '😢', '🎉', '🤩', '🤮', '💩', '🙏', '👌', '🕊', '🤡', '🥱',
  '🥴', '😍', '🐳', '❤️‍🔥', '🌚', '🌭', '💯', '🤣', '⚡', '🍌',
  '🏆', '💔', '🤨', '😐', '🍓', '🍾', '💋', '🖕', '😈', '😴',
  '😭', '🤓', '👻', '👨‍💻', '👀', '🎃', '🙈', '😇', '😨', '🤝',
  '✍️', '🤗', '🫡', '🎅', '🎄', '☃️', '💅', '🤪', '🗿', '🆒',
  '💘', '🙉', '🦄', '😘', '💊', '🙊', '😎', '👾', '🤷‍♂️', '🤷',
  '🤷‍♀️', '😡',
];

export function normalizeReactionEmoji(raw: string): string {
  return raw.replace(/\uFE0F/g, '');
}

export function isSameReactionEmoji(a: string, b: string): boolean {
  if (a === b) return true;
  return normalizeReactionEmoji(a) === normalizeReactionEmoji(b);
}

function extractDoc(raw: unknown): Api.Document | null {
  if (!raw || typeof raw !== 'object') return null;
  if (
    raw instanceof Api.Document ||
    (raw as { className?: string }).className === 'Document'
  ) {
    return raw as Api.Document;
  }
  return null;
}

function isGzipBuffer(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

function isTgsDocument(doc: Api.Document): boolean {
  return doc.mimeType === 'application/x-tgsticker';
}

// ============================================================
// Кэши официальных анимированных реакций Telegram (Lottie / .tgs)
// ============================================================
let activeReactionsClient: TelegramClient | null = null;
let availableReactionsList: AvailableReactionMeta[] = [];
const availableReactionsMap = new Map<string, AvailableReactionMeta>();
const availableReactionsNormalizedMap = new Map<string, AvailableReactionMeta>();
let loadReactionsPromise: Promise<AvailableReactionMeta[]> | null = null;
let hasLoadedFromServer = false;

// Кэш распакованного Lottie JSON по ключу reaction.reaction и по docId
const reactionLottieByKey = new Map<string, object>();
const reactionLottieByDocId = new Map<string, object>();
const inFlightLottieByDocId = new Map<string, Promise<object | null>>();

// Кэш растровых staticIcon (webp/png) если документ не .tgs
const reactionStaticUrlByKey = new Map<string, string>();
const reactionStaticUrlByDocId = new Map<string, string>();
const inFlightStaticByDocId = new Map<string, Promise<string | null>>();

// Подписчики на обновление списка реакций с серверов Telegram
const catalogListeners = new Set<(list: AvailableReactionMeta[]) => void>();

function notifyCatalogListeners(): void {
  for (const listener of catalogListeners) {
    try {
      listener(availableReactionsList);
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeAvailableReactions(
  listener: (list: AvailableReactionMeta[]) => void
): () => void {
  catalogListeners.add(listener);
  return () => {
    catalogListeners.delete(listener);
  };
}

export function getAvailableReactionsList(): AvailableReactionMeta[] {
  return availableReactionsList;
}

export function getAvailableReactionMeta(
  emoticon: string
): AvailableReactionMeta | undefined {
  return (
    availableReactionsMap.get(emoticon) ??
    availableReactionsNormalizedMap.get(normalizeReactionEmoji(emoticon))
  );
}

export function hasAvailableReactionsLoaded(): boolean {
  return hasLoadedFromServer && availableReactionsList.length > 0;
}

export function getCachedReactionLottie(
  emoticon: string,
  kind: ReactionAnimationKind = 'select'
): object | null {
  const candidates = [emoticon];
  const normalized = normalizeReactionEmoji(emoticon);
  if (normalized !== emoticon) candidates.push(normalized);
  const canonical = availableReactionsNormalizedMap.get(normalized)?.reaction;
  if (canonical && !candidates.includes(canonical)) candidates.push(canonical);

  for (const key of candidates) {
    const exact = reactionLottieByKey.get(`${key}:${kind}`);
    if (exact) return exact;
  }
  if (kind !== 'select') {
    for (const key of candidates) {
      const sel = reactionLottieByKey.get(`${key}:select`);
      if (sel) return sel;
    }
  }
  for (const key of candidates) {
    const st = reactionLottieByKey.get(`${key}:static`);
    if (st) return st;
  }
  return null;
}

export function getCachedReactionStaticUrl(emoticon: string): string | null {
  const exact = reactionStaticUrlByKey.get(emoticon);
  if (exact) return exact;
  const normalized = normalizeReactionEmoji(emoticon);
  const canonical = availableReactionsNormalizedMap.get(normalized)?.reaction;
  if (canonical) {
    const byCanonical = reactionStaticUrlByKey.get(canonical);
    if (byCanonical) return byCanonical;
  }
  return reactionStaticUrlByKey.get(normalized) ?? null;
}

export function clearReactionsCache(): void {
  activeReactionsClient = null;
  availableReactionsList = [];
  availableReactionsMap.clear();
  availableReactionsNormalizedMap.clear();
  loadReactionsPromise = null;
  hasLoadedFromServer = false;
  reactionLottieByKey.clear();
  reactionLottieByDocId.clear();
  inFlightLottieByDocId.clear();
  for (const url of reactionStaticUrlByDocId.values()) {
    try {
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
  reactionStaticUrlByKey.clear();
  reactionStaticUrlByDocId.clear();
  inFlightStaticByDocId.clear();
  chatAllowedReactionsCache.clear();
  inFlightChatAllowedReactions.clear();
  for (const listeners of chatAllowedReactionsListeners.values()) {
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        // ignore
      }
    }
  }
  notifyCatalogListeners();
}

export function cloneLottieData(data: object): object {
  try {
    if (typeof structuredClone === 'function') {
      return structuredClone(data);
    }
  } catch {
    // fallback below
  }
  return JSON.parse(JSON.stringify(data)) as object;
}

/**
 * Загружает официальный каталог бесплатных стандартных реакций Telegram
 * через Api.messages.GetAvailableReactions({ hash: 0 }).
 * Строго отфильтровывает Premium и неактивные реакции.
 */
export async function loadAvailableReactions(
  client: TelegramClient | null
): Promise<AvailableReactionMeta[]> {
  if (!client) return availableReactionsList;
  if (activeReactionsClient !== client) {
    activeReactionsClient = client;
  }
  if (hasLoadedFromServer && availableReactionsList.length > 0) {
    return availableReactionsList;
  }
  if (loadReactionsPromise) return loadReactionsPromise;

  loadReactionsPromise = (async () => {
    try {
      if (!client.connected) {
        return availableReactionsList;
      }
      const available = await client.invoke(
        new Api.messages.GetAvailableReactions({ hash: 0 })
      );
      const rawList = Array.isArray(
        (available as { reactions?: unknown[] } | undefined)?.reactions
      )
        ? (available as { reactions: unknown[] }).reactions
        : [];

      const parsed: AvailableReactionMeta[] = [];
      for (const raw of rawList) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as {
          className?: string;
          reaction?: string;
          title?: string;
          inactive?: boolean;
          premium?: boolean;
          staticIcon?: unknown;
          selectAnimation?: unknown;
          centerIcon?: unknown;
          aroundAnimation?: unknown;
          activateAnimation?: unknown;
          appearAnimation?: unknown;
        };
        if (!(raw instanceof Api.AvailableReaction) && r.className !== 'AvailableReaction') {
          continue;
        }
        // Строгий фильтр: только бесплатные активные стандартные реакции (БЕЗ Premium)
        if (r.premium || r.inactive) continue;
        const emoticon = typeof r.reaction === 'string' ? r.reaction : '';
        if (!emoticon) continue;

        parsed.push({
          reaction: emoticon,
          title: typeof r.title === 'string' ? r.title : emoticon,
          staticIcon: extractDoc(r.staticIcon),
          selectAnimation: extractDoc(r.selectAnimation),
          centerIcon: extractDoc(r.centerIcon),
          aroundAnimation: extractDoc(r.aroundAnimation),
          activateAnimation: extractDoc(r.activateAnimation),
          appearAnimation: extractDoc(r.appearAnimation),
        });
      }

      if (parsed.length > 0) {
        // Сортируем по порядку официального списка DEFAULT_TG_REACTIONS, остальные — в конец
        const order = new Map<string, number>();
        DEFAULT_TG_REACTIONS.forEach((em, idx) => {
          order.set(em, idx);
          order.set(normalizeReactionEmoji(em), idx);
        });
        parsed.sort((a, b) => {
          const ia =
            order.get(a.reaction) ??
            order.get(normalizeReactionEmoji(a.reaction)) ??
            9999;
          const ib =
            order.get(b.reaction) ??
            order.get(normalizeReactionEmoji(b.reaction)) ??
            9999;
          return ia - ib;
        });

        availableReactionsList = parsed;
        availableReactionsMap.clear();
        availableReactionsNormalizedMap.clear();
        for (const meta of parsed) {
          availableReactionsMap.set(meta.reaction, meta);
          availableReactionsNormalizedMap.set(
            normalizeReactionEmoji(meta.reaction),
            meta
          );
        }
        hasLoadedFromServer = true;
        notifyCatalogListeners();

        // Тихо предзагружаем первые популярные реакции (вниз по приоритету очереди)
        for (const meta of parsed.slice(0, 8)) {
          void getReactionAnimationData(meta.reaction, 'select', 'low');
        }
      }

      return availableReactionsList;
    } catch (err) {
      console.warn('[Reactions] Не удалось загрузить AvailableReactions:', err);
      return availableReactionsList;
    } finally {
      loadReactionsPromise = null;
    }
  })();

  return loadReactionsPromise;
}

function pickDocumentForKind(
  meta: AvailableReactionMeta,
  kind: ReactionAnimationKind
): { doc: Api.Document | null; resolvedKind: ReactionAnimationKind } {
  const order: ReactionAnimationKind[] =
    kind === 'center'
      ? ['center', 'around', 'activate', 'select', 'static']
      : kind === 'around'
        ? ['around', 'center', 'activate', 'select', 'static']
        : kind === 'activate'
          ? ['activate', 'select', 'static']
          : kind === 'appear'
            ? ['appear', 'select', 'static']
            : kind === 'static'
              ? ['static', 'select']
              : ['select', 'activate', 'static'];

  for (const k of order) {
    const doc =
      k === 'select'
        ? meta.selectAnimation
        : k === 'static'
          ? meta.staticIcon
          : k === 'activate'
            ? meta.activateAnimation
            : k === 'center'
              ? meta.centerIcon
              : k === 'around'
                ? meta.aroundAnimation
                : meta.appearAnimation;
    if (doc) return { doc, resolvedKind: k };
  }
  return { doc: null, resolvedKind: kind };
}

function pickRawDocumentForKind(
  meta: AvailableReactionMeta,
  kind: ReactionAnimationKind
): Api.Document | null {
  switch (kind) {
    case 'select':
      return meta.selectAnimation;
    case 'static':
      return meta.staticIcon;
    case 'activate':
      return meta.activateAnimation;
    case 'center':
      return meta.centerIcon;
    case 'around':
      return meta.aroundAnimation;
    case 'appear':
      return meta.appearAnimation;
  }
}

async function downloadAndParseTgs(
  doc: Api.Document,
  priority: 'high' | 'low'
): Promise<object | null> {
  const client = activeReactionsClient;
  if (!client) return null;
  const docId = doc.id.toString();

  const cached = reactionLottieByDocId.get(docId);
  if (cached) return cached;

  const existing = inFlightLottieByDocId.get(docId);
  if (existing) return existing;

  const promise = enqueueWsDownload(async (): Promise<object | null> => {
    try {
      if (!client.connected) return null;
      const raw = await client.downloadMedia(doc as never, {});
      if (!raw) return null;
      const uint8 =
        raw instanceof Uint8Array
          ? raw
          : new Uint8Array(Buffer.from(raw as string));
      if (uint8.byteLength === 0) return null;

      let jsonText: string;
      const decoder = new TextDecoder('utf-8');
      if (isGzipBuffer(uint8) || isTgsDocument(doc)) {
        try {
          jsonText = decoder.decode(ungzip(uint8));
        } catch {
          jsonText = decoder.decode(inflate(uint8));
        }
      } else {
        jsonText = decoder.decode(uint8);
      }

      const parsed = JSON.parse(jsonText) as object;
      reactionLottieByDocId.set(docId, parsed);
      return parsed;
    } catch {
      return null;
    }
  }, priority, 15_000)
    .catch(() => null)
    .finally(() => {
      if (inFlightLottieByDocId.get(docId) === promise) {
        inFlightLottieByDocId.delete(docId);
      }
    });

  inFlightLottieByDocId.set(docId, promise);
  return promise;
}

async function downloadRasterIcon(
  doc: Api.Document,
  emoticon: string,
  priority: 'high' | 'low'
): Promise<string | null> {
  const client = activeReactionsClient;
  if (!client) return null;
  const docId = doc.id.toString();

  const cached = reactionStaticUrlByDocId.get(docId);
  if (cached) {
    reactionStaticUrlByKey.set(emoticon, cached);
    return cached;
  }

  const existing = inFlightStaticByDocId.get(docId);
  if (existing) return existing;

  const promise = enqueueWsDownload(async (): Promise<string | null> => {
    try {
      if (!client.connected) return null;
      const raw = await client.downloadMedia(doc as never, {});
      if (!raw) return null;
      const uint8 =
        raw instanceof Uint8Array
          ? raw
          : new Uint8Array(Buffer.from(raw as string));
      if (uint8.byteLength === 0) return null;

      const mime = doc.mimeType || 'image/webp';
      const blob = new Blob([uint8 as BlobPart], { type: mime });
      const url = URL.createObjectURL(blob);
      reactionStaticUrlByDocId.set(docId, url);
      reactionStaticUrlByKey.set(emoticon, url);
      return url;
    } catch {
      return null;
    }
  }, priority, 15_000)
    .catch(() => null)
    .finally(() => {
      if (inFlightStaticByDocId.get(docId) === promise) {
        inFlightStaticByDocId.delete(docId);
      }
    });

  inFlightStaticByDocId.set(docId, promise);
  return promise;
}

/**
 * Скачивает и распаковывает официальный .tgs (Lottie) стикер реакции через pako.ungzip
 * и кэширует результат в Map по ключу reaction.reaction.
 */
export async function getReactionAnimationData(
  emoticon: string,
  kind: ReactionAnimationKind = 'select',
  priority: 'high' | 'low' = 'high',
  strictKind = false
): Promise<object | null> {
  const exactKey = `${emoticon}:${kind}`;
  const exactCached = reactionLottieByKey.get(exactKey);
  if (exactCached) return exactCached;

  const meta = getAvailableReactionMeta(emoticon);
  if (!meta) return null;

  const { doc, resolvedKind } = strictKind
    ? { doc: pickRawDocumentForKind(meta, kind), resolvedKind: kind }
    : pickDocumentForKind(meta, kind);

  if (!doc) return null;

  // Если staticIcon является обычным webp/png (не .tgs), пробуем selectAnimation для Lottie
  if (!isTgsDocument(doc)) {
    if (!strictKind && resolvedKind === 'static' && meta.selectAnimation) {
      const selData = await downloadAndParseTgs(meta.selectAnimation, priority);
      if (selData) {
        reactionLottieByKey.set(`${emoticon}:select`, selData);
        reactionLottieByKey.set(exactKey, selData);
        return selData;
      }
    }
    return null;
  }

  const data = await downloadAndParseTgs(doc, priority);
  if (data) {
    reactionLottieByKey.set(`${emoticon}:${resolvedKind}`, data);
    reactionLottieByKey.set(exactKey, data);
  }
  return data;
}

export async function getReactionStaticUrl(
  emoticon: string,
  priority: 'high' | 'low' = 'high'
): Promise<string | null> {
  const cached = getCachedReactionStaticUrl(emoticon);
  if (cached) return cached;

  const meta = getAvailableReactionMeta(emoticon);
  if (!meta?.staticIcon) return null;
  if (isTgsDocument(meta.staticIcon)) return null;

  return downloadRasterIcon(meta.staticIcon, emoticon, priority);
}

// ============================================================
// Парсинг и отправка реакций (сохраняем 100% совместимость)
// ============================================================

function extractReactorPeerId(peer: unknown): string | null {
  if (!peer || typeof peer !== 'object') return null;
  const p = peer as {
    userId?: { toString?: () => string };
    channelId?: { toString?: () => string };
    chatId?: { toString?: () => string };
  };
  if (p.userId?.toString) return p.userId.toString();
  if (p.channelId?.toString) return `-100${p.channelId.toString()}`;
  if (p.chatId?.toString) return `-${p.chatId.toString()}`;
  return null;
}

export const CUSTOM_REACTION_PREFIX = 'custom:';
export const PAID_REACTION_KEY = 'paid:stars';

export function getCustomReactionDocId(emoticon: string): string | undefined {
  if (!emoticon || !emoticon.startsWith(CUSTOM_REACTION_PREFIX)) return undefined;
  const id = emoticon.slice(CUSTOM_REACTION_PREFIX.length).trim();
  return id || undefined;
}

export interface ChatAllowedReactions {
  mode: 'none' | 'all' | 'some';
  allowCustom: boolean;
  /** Standard emojis and `custom:<docId>` keys allowed in this chat (in Telegram order). */
  reactions: string[];
  customDocIds: string[];
  paidEnabled: boolean;
  reactionsLimit?: number;
  fetchedAt: number;
}

const CHAT_ALLOWED_REACTIONS_TTL_MS = 60_000;
const chatAllowedReactionsCache = new Map<string, ChatAllowedReactions>();
const inFlightChatAllowedReactions = new Map<string, Promise<ChatAllowedReactions | null>>();
const chatAllowedReactionsListeners = new Map<string, Set<() => void>>();

function notifyChatAllowedReactions(chatId: string): void {
  const listeners = chatAllowedReactionsListeners.get(chatId);
  if (!listeners) return;
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  }
}

export function getCachedChatAllowedReactions(chatId: string): ChatAllowedReactions | null {
  if (!chatId) return null;
  return chatAllowedReactionsCache.get(chatId) ?? null;
}

export function setCachedChatAllowedReactions(
  chatId: string,
  config: ChatAllowedReactions
): void {
  if (!chatId) return;
  chatAllowedReactionsCache.set(chatId, config);
  notifyChatAllowedReactions(chatId);
}

export function invalidateChatAllowedReactions(chatId: string): void {
  if (!chatId) return;
  chatAllowedReactionsCache.delete(chatId);
  notifyChatAllowedReactions(chatId);
}

export function subscribeChatAllowedReactions(
  chatId: string,
  listener: () => void
): () => void {
  if (!chatId) return () => {};
  let set = chatAllowedReactionsListeners.get(chatId);
  if (!set) {
    set = new Set();
    chatAllowedReactionsListeners.set(chatId, set);
  }
  set.add(listener);
  return () => {
    const current = chatAllowedReactionsListeners.get(chatId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      chatAllowedReactionsListeners.delete(chatId);
    }
  };
}

export function parseChatAvailableReactions(
  avail: Api.TypeChatReactions | undefined | null,
  paidReactionsAvailable = false,
  reactionsLimit?: number
): ChatAllowedReactions {
  if (avail instanceof Api.ChatReactionsNone) {
    return {
      mode: 'none',
      allowCustom: false,
      reactions: [],
      customDocIds: [],
      paidEnabled: Boolean(paidReactionsAvailable),
      reactionsLimit,
      fetchedAt: Date.now(),
    };
  }
  if (avail instanceof Api.ChatReactionsSome) {
    const reactions: string[] = [];
    const customDocIds: string[] = [];
    for (const rx of avail.reactions ?? []) {
      const meta = extractReactionMeta(rx);
      if (!meta || meta.isPaid) continue;
      if (!reactions.includes(meta.emoticon)) {
        reactions.push(meta.emoticon);
      }
      if (meta.customEmojiDocId && !customDocIds.includes(meta.customEmojiDocId)) {
        customDocIds.push(meta.customEmojiDocId);
      }
    }
    return {
      mode: 'some',
      allowCustom: customDocIds.length > 0,
      reactions,
      customDocIds,
      paidEnabled: Boolean(paidReactionsAvailable),
      reactionsLimit,
      fetchedAt: Date.now(),
    };
  }
  if (avail instanceof Api.ChatReactionsAll) {
    return {
      mode: 'all',
      allowCustom: Boolean(avail.allowCustom),
      reactions: [],
      customDocIds: [],
      paidEnabled: Boolean(paidReactionsAvailable),
      reactionsLimit,
      fetchedAt: Date.now(),
    };
  }
  return {
    mode: 'all',
    allowCustom: false,
    reactions: [],
    customDocIds: [],
    paidEnabled: Boolean(paidReactionsAvailable),
    reactionsLimit,
    fetchedAt: Date.now(),
  };
}

export async function fetchChatAllowedReactions(
  client: TelegramClient,
  peer: Api.TypeInputPeer,
  chatId: string,
  force = false
): Promise<ChatAllowedReactions | null> {
  if (!chatId) return null;
  if (!(peer instanceof Api.InputPeerChannel) && !(peer instanceof Api.InputPeerChat)) {
    return null;
  }
  const cached = chatAllowedReactionsCache.get(chatId);
  if (!force && cached && Date.now() - cached.fetchedAt < CHAT_ALLOWED_REACTIONS_TTL_MS) {
    return cached;
  }
  const existingPromise = inFlightChatAllowedReactions.get(chatId);
  if (!force && existingPromise) {
    return existingPromise;
  }

  const req = (async (): Promise<ChatAllowedReactions | null> => {
    try {
      if (peer instanceof Api.InputPeerChannel) {
        const full = await client.invoke(new Api.channels.GetFullChannel({ channel: peer }));
        const fc = full.fullChat as Api.ChannelFull | undefined;
        const parsed = parseChatAvailableReactions(
          fc?.availableReactions,
          Boolean(fc?.paidReactionsAvailable),
          typeof fc?.reactionsLimit === 'number' ? fc.reactionsLimit : undefined
        );
        setCachedChatAllowedReactions(chatId, parsed);
        return parsed;
      }
      const full = await client.invoke(new Api.messages.GetFullChat({ chatId: peer.chatId }));
      const fc = full.fullChat as Api.ChatFull | undefined;
      const parsed = parseChatAvailableReactions(
        fc?.availableReactions,
        false,
        typeof fc?.reactionsLimit === 'number' ? fc.reactionsLimit : undefined
      );
      setCachedChatAllowedReactions(chatId, parsed);
      return parsed;
    } catch {
      return cached ?? null;
    } finally {
      inFlightChatAllowedReactions.delete(chatId);
    }
  })();

  inFlightChatAllowedReactions.set(chatId, req);
  return req;
}

export function translateReactionError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const upper = raw.toUpperCase();
  if (upper.includes('PREMIUM_ACCOUNT_REQUIRED')) {
    return 'Эта реакция доступна только с подпиской Telegram Premium';
  }
  if (upper.includes('BOOSTS_REQUIRED')) {
    return 'Для пользовательских (Premium) реакций каналу или группе нужен минимум 1 уровень бустов';
  }
  if (
    upper.includes('CHAT_REACTION_CUSTOM_FORBIDDEN') ||
    upper.includes('CUSTOM_REACTIONS_TOO_MANY')
  ) {
    return 'Недостаточно бустов для такого количества пользовательских реакций';
  }
  if (upper.includes('REACTIONS_TOO_MANY')) {
    return 'Выбрано слишком много реакций для текущего уровня бустов чата';
  }
  if (upper.includes('REACTIONS_UNIQ_MAX')) {
    return 'Достигнут лимит разных реакций на этом сообщении';
  }
  if (upper.includes('REACTION_INVALID')) {
    return 'Эта реакция недоступна в данном чате';
  }
  if (
    upper.includes('CHAT_WRITE_FORBIDDEN') ||
    upper.includes('CHAT_ADMIN_REQUIRED') ||
    upper.includes('USER_BANNED_IN_CHANNEL')
  ) {
    return 'Недостаточно прав для этой реакции в чате';
  }
  if (upper.includes('REACTION_EMPTY')) {
    return 'Не выбрана реакция';
  }
  if (upper.includes('CHAT_NOT_MODIFIED')) {
    return 'Настройки реакций не изменились';
  }
  return raw || 'Не удалось выполнить действие с реакцией';
}

function extractReactionMeta(raw: unknown): {
  emoticon: string;
  customEmojiDocId?: string;
  isPaid?: boolean;
} | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as {
    className?: string;
    emoticon?: unknown;
    documentId?: { toString?: () => string } | string | number;
  };
  if (raw instanceof Api.ReactionEmoji || obj.className === 'ReactionEmoji') {
    if (typeof obj.emoticon === 'string' && obj.emoticon.length > 0) {
      return { emoticon: obj.emoticon };
    }
    return null;
  }
  if (
    raw instanceof Api.ReactionCustomEmoji ||
    obj.className === 'ReactionCustomEmoji'
  ) {
    const docId =
      typeof obj.documentId === 'string' || typeof obj.documentId === 'number'
        ? String(obj.documentId)
        : obj.documentId?.toString?.() ?? '';
    if (!docId) return null;
    return {
      emoticon: `${CUSTOM_REACTION_PREFIX}${docId}`,
      customEmojiDocId: docId,
    };
  }
  if (raw instanceof Api.ReactionPaid || obj.className === 'ReactionPaid') {
    return { emoticon: PAID_REACTION_KEY, isPaid: true };
  }
  return null;
}

// Обновлённый парсер реакций с поддержкой обычных, кастомных (Premium) и звёздных (Paid) реакций в каналах и группах
export function parseReactionsWithAvatars(
  reactions?: Api.TypeMessageReactions | null,
  myUserId?: string
): ParsedReactionWithPeers[] {
  if (!reactions || typeof reactions !== 'object') {
    return [];
  }
  const rx = reactions as {
    className?: string;
    results?: unknown[];
    recentReactions?: unknown[];
    topReactors?: unknown[];
  };
  if (
    !(reactions instanceof Api.MessageReactions) &&
    rx.className !== 'MessageReactions'
  ) {
    return [];
  }

  const results = Array.isArray(rx.results) ? rx.results : [];
  const recent = Array.isArray(rx.recentReactions) ? rx.recentReactions : [];
  const rawTopReactors = Array.isArray(rx.topReactors) ? rx.topReactors : [];

  const parsedTopReactors: PaidReactorEntry[] = [];
  let hasMyPaidReactor = false;
  for (const rawTR of rawTopReactors) {
    if (!rawTR || typeof rawTR !== 'object') continue;
    const tr = rawTR as {
      className?: string;
      top?: boolean;
      my?: boolean;
      anonymous?: boolean;
      peerId?: unknown;
      count?: number;
    };
    if (!(rawTR instanceof Api.MessageReactor) && tr.className !== 'MessageReactor') {
      continue;
    }
    const rCount = typeof tr.count === 'number' ? tr.count : 0;
    if (rCount <= 0) continue;
    const peerKey = extractReactionPeerKey(tr.peerId) ?? undefined;
    const isMy = Boolean(tr.my || (myUserId && peerKey === myUserId));
    if (isMy) hasMyPaidReactor = true;
    const isAnon = Boolean(tr.anonymous || (!peerKey && !isMy));
    parsedTopReactors.push({
      id: isAnon ? undefined : peerKey,
      name: isAnon ? 'Анонимно' : isMy ? 'Вы' : 'Пользователь',
      count: rCount,
      top: Boolean(tr.top),
      my: isMy,
      anonymous: isAnon,
    });
  }

  const parsed: ParsedReactionWithPeers[] = [];

  for (const rawItem of results) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const item = rawItem as {
      className?: string;
      reaction?: unknown;
      count?: number;
      chosenOrder?: number | null;
    };
    if (
      !(rawItem instanceof Api.ReactionCount) &&
      item.className !== 'ReactionCount'
    ) {
      continue;
    }
    const meta = extractReactionMeta(item.reaction);
    if (!meta) continue;

    let chosen = item.chosenOrder !== undefined && item.chosenOrder !== null;
    if (meta.isPaid && hasMyPaidReactor) {
      chosen = true;
    }
    const count = typeof item.count === 'number' ? item.count : 0;
    if (count <= 0) continue;

    const peerIds: string[] = [];
    for (const rawR of recent) {
      if (!rawR || typeof rawR !== 'object') continue;
      const r = rawR as {
        className?: string;
        reaction?: unknown;
        peerId?: unknown;
        my?: boolean;
      };
      if (
        !(rawR instanceof Api.MessagePeerReaction) &&
        r.className !== 'MessagePeerReaction'
      ) {
        continue;
      }
      const rMeta = extractReactionMeta(r.reaction);
      if (!rMeta || !isSameReactionEmoji(rMeta.emoticon, meta.emoticon)) {
        continue;
      }
      const uid = extractReactorPeerId(r.peerId);
      if (r.my || (myUserId && uid === myUserId)) {
        chosen = true;
      }
      if (uid && !peerIds.includes(uid)) {
        peerIds.push(uid);
      }
    }

    if (chosen && myUserId && !peerIds.includes(myUserId)) {
      peerIds.unshift(myUserId);
    }

    parsed.push({
      emoticon: meta.emoticon,
      count,
      chosen,
      reactorUserIds: peerIds.slice(0, 3),
      ...(meta.customEmojiDocId ? { customEmojiDocId: meta.customEmojiDocId } : {}),
      ...(meta.isPaid ? { isPaid: true } : {}),
      ...(meta.isPaid && parsedTopReactors.length > 0
        ? { topReactors: parsedTopReactors }
        : {}),
    });
  }

  return parsed;
}

// Совместимый алиас для всех существующих вызовов
export function parseMessageReactions(
  reactions?: Api.TypeMessageReactions | null,
  myUserId?: string
): ParsedReactionWithPeers[] {
  return parseReactionsWithAvatars(reactions, myUserId);
}

export async function sendOrRemoveReactionDetailed(
  client: TelegramClient,
  peer: Api.TypeInputPeer,
  msgId: number,
  emoticon: string,
  currentlyChosen: boolean
): Promise<{ ok: boolean; error?: string }> {
  if (emoticon === PAID_REACTION_KEY) {
    return { ok: false, error: 'Используйте отправку звёзд' };
  }
  try {
    let reactionInput: Api.TypeReaction;
    if (emoticon.startsWith(CUSTOM_REACTION_PREFIX)) {
      const docId = getCustomReactionDocId(emoticon);
      if (!docId) return { ok: false, error: 'Некорректная реакция' };
      reactionInput = new Api.ReactionCustomEmoji({ documentId: bigInt(docId) });
    } else {
      const canonicalEmoticon = getAvailableReactionMeta(emoticon)?.reaction ?? emoticon;
      reactionInput = new Api.ReactionEmoji({ emoticon: canonicalEmoticon });
    }
    await client.invoke(
      new Api.messages.SendReaction(
        currentlyChosen
          ? {
              peer,
              msgId,
              reaction: [],
            }
          : {
              peer,
              msgId,
              big: true,
              addToRecent: true,
              reaction: [reactionInput],
            }
      )
    );
    return { ok: true };
  } catch (err) {
    console.warn(
      '[Reactions] Не удалось отправить реакцию (возможно, отключены в чате):',
      err
    );
    return { ok: false, error: translateReactionError(err) };
  }
}

// Отправка или снятие реакции на сервере Telegram (messages.sendReaction)
export async function sendOrRemoveReaction(
  client: TelegramClient,
  peer: Api.TypeInputPeer,
  msgId: number,
  emoticon: string,
  currentlyChosen: boolean
): Promise<boolean> {
  const res = await sendOrRemoveReactionDetailed(client, peer, msgId, emoticon, currentlyChosen);
  return res.ok;
}

// Оптимистичное локальное обновление списка реакций при клике/тапе
export function applyOptimisticReaction(
  currentList: ParsedReaction[],
  emoticon: string,
  myUserId?: string
): { nextList: ParsedReaction[]; wasChosen: boolean } {
  const existing = currentList.find((r) => isSameReactionEmoji(r.emoticon, emoticon));
  const wasChosen = Boolean(existing?.chosen);

  const nextList = currentList
    .map((r) => {
      if (r.chosen) {
        const nextPeers = myUserId
          ? (r.reactorUserIds ?? []).filter((id) => id !== myUserId)
          : r.reactorUserIds;
        return {
          ...r,
          count: Math.max(0, r.count - 1),
          chosen: false,
          reactorUserIds: nextPeers,
        };
      }
      return r;
    })
    .filter((r) => r.count > 0);

  if (!wasChosen) {
    const idx = nextList.findIndex((r) => isSameReactionEmoji(r.emoticon, emoticon));
    if (idx >= 0) {
      const currentPeers = nextList[idx].reactorUserIds ?? [];
      const nextPeers =
        myUserId && !currentPeers.includes(myUserId)
          ? [myUserId, ...currentPeers].slice(0, 3)
          : currentPeers.slice(0, 3);
      nextList[idx] = {
        ...nextList[idx],
        count: nextList[idx].count + 1,
        chosen: true,
        reactorUserIds: nextPeers,
      };
    } else {
      const customEmojiDocId = emoticon.startsWith(CUSTOM_REACTION_PREFIX)
        ? emoticon.slice(CUSTOM_REACTION_PREFIX.length)
        : undefined;
      nextList.push({
        emoticon,
        count: 1,
        chosen: true,
        reactorUserIds: myUserId ? [myUserId] : [],
        ...(customEmojiDocId ? { customEmojiDocId } : {}),
        ...(emoticon === PAID_REACTION_KEY ? { isPaid: true } : {}),
      });
    }
  }

  return { nextList, wasChosen };
}

export function applyOptimisticPaidReaction(
  currentList: ParsedReaction[],
  addCount: number,
  myUserId?: string
): ParsedReaction[] {
  const safeAdd = Math.max(1, Math.round(addCount));
  const idx = currentList.findIndex((r) => r.isPaid || r.emoticon === PAID_REACTION_KEY);
  if (idx >= 0) {
    const next = currentList.slice();
    const prev = next[idx];
    const currentPeers = prev.reactorUserIds ?? [];
    const nextPeers =
      myUserId && !currentPeers.includes(myUserId)
        ? [myUserId, ...currentPeers].slice(0, 3)
        : currentPeers;
    next[idx] = {
      ...prev,
      count: prev.count + safeAdd,
      chosen: true,
      isPaid: true,
      reactorUserIds: nextPeers,
    };
    return next;
  }
  return [
    ...currentList,
    {
      emoticon: PAID_REACTION_KEY,
      count: safeAdd,
      chosen: true,
      isPaid: true,
      reactorUserIds: myUserId ? [myUserId] : [],
    },
  ];
}

function generateRandomId64(): bigInt.BigInteger {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(2);
    crypto.getRandomValues(arr);
    const high = bigInt(arr[0] & 0x7fffffff).shiftLeft(32);
    return high.or(bigInt(arr[1]));
  }
  return bigInt(Math.floor(Math.random() * 1e12) + 1);
}

function humanizePaidReactionError(err: unknown): string {
  const raw =
    (err && typeof err === 'object' && 'errorMessage' in err
      ? String((err as {errorMessage?: unknown}).errorMessage)
      : '') ||
    (err instanceof Error ? err.message : String(err || ''));
  const upper = raw.toUpperCase();
  if (upper.includes('BALANCE_TOO_LOW')) {
    return 'Недостаточно звёзд Telegram';
  }
  if (upper.includes('REACTIONS_TOO_MANY')) {
    return 'Превышен лимит звёздных реакций';
  }
  if (upper.includes('MESSAGE_ID_INVALID')) {
    return 'Пост больше недоступен';
  }
  if (upper.includes('CHAT_WRITE_FORBIDDEN') || upper.includes('CHANNEL_PRIVATE')) {
    return 'Звёздные реакции недоступны в этом канале';
  }
  if (upper.includes('AMOUNT_INVALID') || upper.includes('STARS_FORM_AMOUNT')) {
    return 'Некорректное количество звёзд';
  }
  if (upper.includes('FLOOD_WAIT')) {
    return 'Слишком часто — попробуйте через пару секунд';
  }
  return 'Не удалось отправить звёзды';
}

export async function sendPaidReaction(
  client: TelegramClient,
  peer: Api.TypeInputPeer,
  msgId: number,
  count: number,
  anonymous?: boolean
): Promise<{ok: boolean; error?: string}> {
  const safeCount = Math.max(1, Math.min(2500, Math.round(count)));
  try {
    const args: ConstructorParameters<typeof Api.messages.SendPaidReaction>[0] = {
      peer,
      msgId,
      count: safeCount,
      randomId: generateRandomId64(),
    };
    if (typeof anonymous === 'boolean') {
      args.private = anonymous
        ? new Api.PaidReactionPrivacyAnonymous()
        : new Api.PaidReactionPrivacyDefault();
    }
    await client.invoke(new Api.messages.SendPaidReaction(args));
    return {ok: true};
  } catch (err) {
    console.warn('[PaidReactions] Ошибка отправки звёзд:', err);
    return {ok: false, error: humanizePaidReactionError(err)};
  }
}

export async function togglePaidReactionPrivacy(
  client: TelegramClient,
  peer: Api.TypeInputPeer,
  msgId: number,
  anonymous: boolean
): Promise<{ok: boolean; error?: string}> {
  try {
    await client.invoke(
      new Api.messages.TogglePaidReactionPrivacy({
        peer,
        msgId,
        private: anonymous
          ? new Api.PaidReactionPrivacyAnonymous()
          : new Api.PaidReactionPrivacyDefault(),
      })
    );
    return {ok: true};
  } catch (err) {
    console.warn('[PaidReactions] Ошибка смены приватности:', err);
    return {ok: false, error: humanizePaidReactionError(err)};
  }
}

export async function fetchPaidReactionTopSenders(
  client: TelegramClient,
  peer: Api.TypeInputPeer,
  msgId: number,
  myUserId?: string
): Promise<PaidReactionLeaderboard> {
  try {
    const isChannel =
      peer instanceof Api.InputPeerChannel ||
      (peer as {className?: string}).className === 'InputPeerChannel';

    const res = isChannel
      ? await client.invoke(
          new Api.channels.GetMessages({
            channel: new Api.InputChannel({
              channelId: (peer as Api.InputPeerChannel).channelId,
              accessHash: (peer as Api.InputPeerChannel).accessHash,
            }),
            id: [new Api.InputMessageID({id: msgId})],
          })
        )
      : await client.invoke(
          new Api.messages.GetMessages({
            id: [new Api.InputMessageID({id: msgId})],
          })
        );

    const payload = res as {
      messages?: Array<{
        className?: string;
        reactions?: Api.TypeMessageReactions | null;
      }>;
      users?: unknown[];
      chats?: unknown[];
    };

    const entityMap = new Map<string, {name: string; username?: string}>();
    for (const u of payload.users ?? []) {
      const rawId = (u as {id?: {toString(): string} | string | number}).id;
      if (rawId !== undefined) {
        entityMap.set(String(rawId), buildReactionPeerName(u));
      }
    }
    for (const c of payload.chats ?? []) {
      const raw = c as {
        className?: string;
        id?: {toString(): string} | string | number;
      };
      if (raw.id === undefined) continue;
      const key =
        raw.className === 'Channel' || raw.className === 'ChannelForbidden'
          ? `-100${String(raw.id)}`
          : `-${String(raw.id)}`;
      entityMap.set(key, buildReactionPeerName(c));
    }

    const msg = payload.messages?.[0];
    const rx = msg?.reactions as
      | {
          results?: unknown[];
          topReactors?: unknown[];
        }
      | undefined;

    let totalStars = 0;
    for (const rawItem of rx?.results ?? []) {
      const item = rawItem as {reaction?: unknown; count?: number};
      const meta = extractReactionMeta(item?.reaction);
      if (meta?.isPaid && typeof item.count === 'number') {
        totalStars = item.count;
        break;
      }
    }

    const reactors: PaidReactorEntry[] = [];
    let myAnonymous = false;
    let myCount = 0;

    for (const rawTR of rx?.topReactors ?? []) {
      if (!rawTR || typeof rawTR !== 'object') continue;
      const tr = rawTR as {
        className?: string;
        top?: boolean;
        my?: boolean;
        anonymous?: boolean;
        peerId?: unknown;
        count?: number;
      };
      if (!(rawTR instanceof Api.MessageReactor) && tr.className !== 'MessageReactor') {
        continue;
      }
      const rCount = typeof tr.count === 'number' ? tr.count : 0;
      if (rCount <= 0) continue;
      const peerKey = extractReactionPeerKey(tr.peerId) ?? undefined;
      const isMy = Boolean(tr.my || (myUserId && peerKey === myUserId));
      const isAnon = Boolean(tr.anonymous || (!peerKey && !isMy));
      if (isMy) {
        myCount = rCount;
        myAnonymous = Boolean(tr.anonymous);
      }
      const resolved = peerKey ? entityMap.get(peerKey) : undefined;
      reactors.push({
        id: isAnon ? undefined : peerKey,
        name: isAnon
          ? isMy
            ? 'Вы (анонимно)'
            : 'Анонимно'
          : resolved?.name || (isMy ? 'Вы' : 'Пользователь'),
        username: isAnon ? undefined : resolved?.username,
        count: rCount,
        top: Boolean(tr.top),
        my: isMy,
        anonymous: isAnon,
      });
    }

    reactors.sort((a, b) => b.count - a.count);
    return {
      reactors,
      totalStars,
      myAnonymous,
      myCount,
    };
  } catch (err) {
    console.warn('[PaidReactions] Не удалось загрузить лидеров:', err);
    return {
      reactors: [],
      totalStars: 0,
      myAnonymous: false,
      myCount: 0,
    };
  }
}

export interface ReactionUserEntry {
  id: string;
  name: string;
  username?: string;
}

function buildReactionPeerName(entity: unknown): { name: string; username?: string } {
  if (!entity || typeof entity !== 'object') {
    return { name: 'Пользователь' };
  }
  const obj = entity as {
    firstName?: string;
    lastName?: string;
    title?: string;
    username?: string;
  };
  if (typeof obj.title === 'string' && obj.title.trim()) {
    return { name: obj.title.trim(), username: obj.username };
  }
  const full = [obj.firstName, obj.lastName].filter(Boolean).join(' ').trim();
  return {
    name: full || obj.username || 'Пользователь',
    username: obj.username,
  };
}

function extractReactionPeerKey(peerId: unknown): string | null {
  if (!peerId || typeof peerId !== 'object') return null;
  const p = peerId as {
    userId?: { toString(): string } | string | number;
    chatId?: { toString(): string } | string | number;
    channelId?: { toString(): string } | string | number;
  };
  if (p.userId !== undefined) return String(p.userId);
  if (p.channelId !== undefined) return `-100${String(p.channelId)}`;
  if (p.chatId !== undefined) return `-${String(p.chatId)}`;
  return null;
}

// Загружает список пользователей, поставивших конкретную реакцию (если доступно в Telegram)
export async function fetchReactionUsers(
  client: TelegramClient,
  peer: Api.TypeEntityLike,
  msgId: number,
  emoticon: string,
  limit = 50
): Promise<ReactionUserEntry[]> {
  try {
    let reactionInput: Api.TypeReaction;
    if (emoticon === PAID_REACTION_KEY) {
      reactionInput = new Api.ReactionPaid();
    } else if (emoticon.startsWith(CUSTOM_REACTION_PREFIX)) {
      const docId = emoticon.slice(CUSTOM_REACTION_PREFIX.length);
      if (!docId) return [];
      reactionInput = new Api.ReactionCustomEmoji({ documentId: bigInt(docId) });
    } else {
      const canonicalEmoticon = getAvailableReactionMeta(emoticon)?.reaction ?? emoticon;
      reactionInput = new Api.ReactionEmoji({ emoticon: canonicalEmoticon });
    }

    const res = await client.invoke(
      new Api.messages.GetMessageReactionsList({
        peer,
        id: msgId,
        reaction: reactionInput,
        limit,
      })
    );

    const entityMap = new Map<string, { name: string; username?: string }>();
    for (const u of res.users ?? []) {
      const rawId = (u as { id?: { toString(): string } | string | number }).id;
      if (rawId !== undefined) {
        entityMap.set(String(rawId), buildReactionPeerName(u));
      }
    }
    for (const c of res.chats ?? []) {
      const raw = c as {
        className?: string;
        id?: { toString(): string } | string | number;
      };
      if (raw.id === undefined) continue;
      const key =
        raw.className === 'Channel' || raw.className === 'ChannelForbidden'
          ? `-100${String(raw.id)}`
          : `-${String(raw.id)}`;
      entityMap.set(key, buildReactionPeerName(c));
    }

    const seen = new Set<string>();
    const entries: ReactionUserEntry[] = [];
    for (const item of res.reactions ?? []) {
      const peerKey = extractReactionPeerKey(
        (item as { peerId?: unknown }).peerId
      );
      if (!peerKey || seen.has(peerKey)) continue;
      seen.add(peerKey);
      const info = entityMap.get(peerKey) ?? { name: 'Пользователь' };
      entries.push({
        id: peerKey,
        name: info.name,
        username: info.username,
      });
    }
    return entries;
  } catch (err) {
    console.warn('[Reactions] Не удалось получить список реакций:', err);
    return [];
  }
}

