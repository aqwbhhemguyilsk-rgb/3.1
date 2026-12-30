import {Api, type TelegramClient} from 'teleproto';
import bigInt from 'big-integer';

const MAX_SUGGESTIONS = 20;
const SUGGEST_CACHE_TTL_MS = 10 * 60 * 1000;
const SUGGEST_CACHE_MAX_SIZE = 60;
const KEYWORD_INDEX_TTL_MS = 30 * 60 * 1000;

interface CacheEntry {
  stickers: Api.Document[];
  expiresAt: number;
}

const suggestionCache = new Map<string, CacheEntry>();
const emojiKeywordMaps = new Map<string, {map: Map<string, string[]>; expiresAt: number}>();
const emojiKeywordLoads = new Map<string, Promise<Map<string, string[]>>>();

const FALLBACK_KEYWORDS: Record<string, string[]> = {
  // Animals
  собака: ['🐶', '🐕'],
  собачка: ['🐶', '🐕'],
  собаки: ['🐶', '🐕'],
  пес: ['🐕', '🐶'],
  пёс: ['🐕', '🐶'],
  щенок: ['🐶'],
  щенки: ['🐶'],
  dog: ['🐶', '🐕'],
  puppy: ['🐶'],
  кот: ['🐱', '🐈'],
  котик: ['🐱', '🐈'],
  кошка: ['🐱', '🐈'],
  коты: ['🐱', '🐈'],
  котенок: ['🐱'],
  котёнок: ['🐱'],
  cat: ['🐱', '🐈'],
  kitty: ['🐱'],
  медведь: ['🐻'],
  мишка: ['🐻'],
  bear: ['🐻'],
  лиса: ['🦊'],
  fox: ['🦊'],
  волк: ['🐺'],
  wolf: ['🐺'],
  заяц: ['🐰'],
  кролик: ['🐰'],
  bunny: ['🐰'],
  rabbit: ['🐰'],
  панда: ['🐼'],
  panda: ['🐼'],
  обезьяна: ['🐵'],
  monkey: ['🐵'],
  лягушка: ['🐸'],
  frog: ['🐸'],
  хомяк: ['🐹'],
  мышь: ['🐭'],
  птица: ['🐦'],
  рыба: ['🐟'],
  свинья: ['🐷'],
  корова: ['🐮'],
  лошадь: ['🐴'],
  черепаха: ['🐢'],
  змея: ['🐍'],
  единорог: ['🦄'],
  бабочка: ['🦋'],
  пчела: ['🐝'],
  акула: ['🦈'],
  дельфин: ['🐬'],
  пингвин: ['🐧'],
  сова: ['🦉'],
  лев: ['🦁'],
  тигр: ['🐯'],
  // Emotions & reactions
  привет: ['👋'],
  хай: ['👋'],
  ку: ['👋'],
  hi: ['👋'],
  hello: ['👋'],
  hey: ['👋'],
  пока: ['👋'],
  bye: ['👋'],
  люблю: ['❤️', '😍'],
  любовь: ['❤️', '💕'],
  сердце: ['❤️'],
  love: ['❤️', '😍'],
  heart: ['❤️'],
  поцелуй: ['😘'],
  kiss: ['😘'],
  смех: ['😂'],
  смешно: ['😂'],
  ржу: ['😂'],
  хаха: ['😂'],
  ахах: ['😂'],
  lol: ['😂'],
  lmao: ['😂'],
  огонь: ['🔥'],
  огнище: ['🔥'],
  топ: ['🔥'],
  fire: ['🔥'],
  грусть: ['😢'],
  грустно: ['😢'],
  плачу: ['😭'],
  слезы: ['😭'],
  слёзы: ['😭'],
  sad: ['😢'],
  cry: ['😭'],
  шок: ['😱'],
  офигеть: ['😱'],
  omg: ['😱'],
  злой: ['😡'],
  злость: ['😡'],
  гнев: ['😡'],
  бесит: ['😡'],
  angry: ['😡'],
  ура: ['🎉'],
  праздник: ['🎉'],
  поздравляю: ['🎉'],
  лайк: ['👍'],
  класс: ['👍'],
  ок: ['👌'],
  окей: ['👌'],
  ok: ['👌'],
  good: ['👍'],
  круто: ['😎'],
  cool: ['😎'],
  спасибо: ['🙏'],
  спс: ['🙏'],
  пожалуйста: ['🙏'],
  thanks: ['🙏'],
  сон: ['😴'],
  спать: ['😴'],
  спокойной: ['😴'],
  sleep: ['😴'],
  думаю: ['🤔'],
  хм: ['🤔'],
  think: ['🤔'],
  клоун: ['🤡'],
  clown: ['🤡'],
  череп: ['💀'],
  skull: ['💀'],
  глаза: ['👀'],
  смотрю: ['👀'],
  eyes: ['👀'],
  пожалста: ['🙏'],
  // Things & nature
  кофе: ['☕'],
  coffee: ['☕'],
  чай: ['🍵'],
  пицца: ['🍕'],
  pizza: ['🍕'],
  торт: ['🎂'],
  деньги: ['💰', '💸'],
  money: ['💰', '💸'],
  музыка: ['🎵'],
  music: ['🎵'],
  подарок: ['🎁'],
  gift: ['🎁'],
  машина: ['🚗'],
  car: ['🚗'],
  солнце: ['☀️'],
  sun: ['☀️'],
  луна: ['🌙'],
  moon: ['🌙'],
  звезда: ['⭐'],
  star: ['⭐'],
  цветок: ['🌸'],
  цветы: ['💐'],
  роза: ['🌹'],
  снег: ['❄️'],
  зима: ['❄️'],
  дождь: ['🌧️'],
  телефон: ['📱'],
  работа: ['💻'],
  игра: ['🎮'],
  футбол: ['⚽'],
  утро: ['☀️'],
  ночь: ['🌙'],
};

const EMOJI_ONLY_RE =
  /^(?:\p{Extended_Pictographic}|\uFE0F|\u200D|\p{Emoji_Modifier}){1,6}$/u;

export function normalizeStickerQuery(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 24) return null;
  if (trimmed.startsWith('/') || trimmed.startsWith('@')) return null;
  if (/https?:\/\//i.test(trimmed)) return null;

  // Pure emoji input (1..2 emojis typed directly)
  if (EMOJI_ONLY_RE.test(trimmed)) {
    return trimmed;
  }

  // Allow up to 2 words of letters/digits/spaces (like "собака", "доброе утро", "cat")
  const normalized = trimmed.toLowerCase().replace(/\s+/g, ' ');
  const words = normalized.split(' ');
  if (words.length > 2) return null;
  if (normalized.length < 2) return null;
  if (!/^[a-zа-яёіїєґ0-9 ]+$/i.test(normalized)) return null;

  return normalized;
}

export function isEmojiQuery(query: string): boolean {
  return EMOJI_ONLY_RE.test(query);
}

function isRegularStickerDocument(doc: unknown): doc is Api.Document {
  if (!(doc instanceof Api.Document)) return false;
  if (!Array.isArray(doc.attributes)) return false;

  // Strictly reject custom emojis — user asked for stickers only
  const isCustomEmoji = doc.attributes.some(
    (attr) => attr instanceof Api.DocumentAttributeCustomEmoji
  );
  if (isCustomEmoji) return false;

  const hasStickerAttr = doc.attributes.some(
    (attr) => attr instanceof Api.DocumentAttributeSticker
  );
  if (hasStickerAttr) return true;

  const mime = (doc.mimeType || '').toLowerCase();
  return (
    mime === 'application/x-tgsticker' ||
    mime === 'image/webp' ||
    mime === 'video/webm'
  );
}

function setCache(key: string, stickers: Api.Document[]): void {
  if (suggestionCache.size >= SUGGEST_CACHE_MAX_SIZE) {
    const oldestKey = suggestionCache.keys().next().value;
    if (oldestKey !== undefined) {
      suggestionCache.delete(oldestKey);
    }
  }
  suggestionCache.set(key, {
    stickers,
    expiresAt: Date.now() + SUGGEST_CACHE_TTL_MS,
  });
}

async function loadTelegramEmojiKeywords(
  client: TelegramClient,
  langCode: string
): Promise<Map<string, string[]>> {
  const cached = emojiKeywordMaps.get(langCode);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.map;
  }

  const inFlight = emojiKeywordLoads.get(langCode);
  if (inFlight) return inFlight;

  const task = (async () => {
    const map = new Map<string, string[]>();
    try {
      const res = await client.invoke(
        new Api.messages.GetEmojiKeywords({langCode})
      );
      if (res instanceof Api.EmojiKeywordsDifference && Array.isArray(res.keywords)) {
        for (const entry of res.keywords) {
          if (entry instanceof Api.EmojiKeyword) {
            const kw = entry.keyword.trim().toLowerCase();
            if (!kw || !Array.isArray(entry.emoticons) || entry.emoticons.length === 0) {
              continue;
            }
            const existing = map.get(kw);
            if (existing) {
              for (const em of entry.emoticons) {
                if (!existing.includes(em)) existing.push(em);
              }
            } else {
              map.set(kw, entry.emoticons.slice(0, 3));
            }
          }
        }
      }
    } catch {
      // Ignore network/rate-limit errors; fallback map and SearchStickers still work
    }
    emojiKeywordMaps.set(langCode, {
      map,
      expiresAt: Date.now() + KEYWORD_INDEX_TTL_MS,
    });
    emojiKeywordLoads.delete(langCode);
    return map;
  })();

  emojiKeywordLoads.set(langCode, task);
  return task;
}

async function resolveEmoticonsForKeyword(
  client: TelegramClient,
  query: string
): Promise<string[]> {
  if (isEmojiQuery(query)) return [query];

  const found: string[] = [];
  const add = (list?: string[]) => {
    if (!list) return;
    for (const em of list) {
      if (em && !found.includes(em)) {
        found.push(em);
        if (found.length >= 2) return;
      }
    }
  };

  add(FALLBACK_KEYWORDS[query]);
  if (found.length === 0 && query.includes('ё')) {
    add(FALLBACK_KEYWORDS[query.replace(/ё/g, 'е')]);
  }

  // Also consult Telegram's live keyword dictionary for RU/EN
  const langCodes = /[а-яёіїєґ]/i.test(query) ? ['ru'] : ['en'];
  const kwMaps = await Promise.all(
    langCodes.map((lang) => loadTelegramEmojiKeywords(client, lang))
  );
  for (const map of kwMaps) {
    add(map.get(query));
    if (found.length >= 2) break;
  }

  return found;
}

export async function fetchSuggestedStickersForQuery(
  client: TelegramClient,
  normalizedQuery: string
): Promise<Api.Document[]> {
  const cached = suggestionCache.get(normalizedQuery);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.stickers;
  }

  const emojiMode = isEmojiQuery(normalizedQuery);
  const emoticons = await resolveEmoticonsForKeyword(client, normalizedQuery);
  const primaryEmoticon = emoticons[0] || (emojiMode ? normalizedQuery : '');

  const tasks: Promise<Api.Document[]>[] = [];

  // 1. Telegram native SearchStickers (works directly for words like "собака", "cat", etc.)
  if (!emojiMode) {
    tasks.push(
      client
        .invoke(
          new Api.messages.SearchStickers({
            emojis: false,
            q: normalizedQuery,
            emoticon: primaryEmoticon,
            langCode: ['ru', 'en', 'uk'],
            offset: 0,
            limit: MAX_SUGGESTIONS,
            hash: bigInt(0),
          })
        )
        .then((res) => {
          if (res instanceof Api.messages.FoundStickers && Array.isArray(res.stickers)) {
            return res.stickers.filter(isRegularStickerDocument);
          }
          return [];
        })
        .catch(() => [])
    );
  }

  // 2. Installed & Telegram stickers matching resolved emoji(s)
  for (const em of emoticons.slice(0, 2)) {
    tasks.push(
      client
        .invoke(
          new Api.messages.GetStickers({
            emoticon: em,
            hash: bigInt(0),
          })
        )
        .then((res) => {
          if (res instanceof Api.messages.Stickers && Array.isArray(res.stickers)) {
            return res.stickers.filter(isRegularStickerDocument);
          }
          return [];
        })
        .catch(() => [])
    );
  }

  const batches = await Promise.all(tasks);
  const seen = new Set<string>();
  const merged: Api.Document[] = [];

  for (const batch of batches) {
    for (const doc of batch) {
      const id = doc.id.toString();
      if (seen.has(id)) continue;
      seen.add(id);
      merged.push(doc);
      if (merged.length >= MAX_SUGGESTIONS) break;
    }
    if (merged.length >= MAX_SUGGESTIONS) break;
  }

  setCache(normalizedQuery, merged);
  return merged;
}

export function getCachedSuggestedStickers(normalizedQuery: string): Api.Document[] | null {
  const cached = suggestionCache.get(normalizedQuery);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.stickers;
  }
  return null;
}
