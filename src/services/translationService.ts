import {telegramService} from './telegramClient';

export interface TranslateLanguageOption {
  code: string;
  label: string;
  fromLabel: string;
  toLabel: string;
}

export const TRANSLATE_LANGUAGES: TranslateLanguageOption[] = [
  {code: 'ru', label: 'Русский', fromLabel: 'русского', toLabel: 'русский'},
  {code: 'en', label: 'English', fromLabel: 'английского', toLabel: 'английский'},
  {code: 'uk', label: 'Українська', fromLabel: 'украинского', toLabel: 'украинский'},
  {code: 'de', label: 'Deutsch', fromLabel: 'немецкого', toLabel: 'немецкий'},
  {code: 'fr', label: 'Français', fromLabel: 'французского', toLabel: 'французский'},
  {code: 'es', label: 'Español', fromLabel: 'испанского', toLabel: 'испанский'},
  {code: 'tr', label: 'Türkçe', fromLabel: 'турецкого', toLabel: 'турецкий'},
  {code: 'zh', label: '中文', fromLabel: 'китайского', toLabel: 'китайский'},
  {code: 'ja', label: '日本語', fromLabel: 'японского', toLabel: 'японский'},
  {code: 'ko', label: '한국어', fromLabel: 'корейского', toLabel: 'корейский'},
  {code: 'kk', label: 'Қазақша', fromLabel: 'казахского', toLabel: 'казахский'},
  {code: 'uz', label: "O'zbekcha", fromLabel: 'узбекского', toLabel: 'узбекский'},
];

export interface TranslationEntry {
  text: string;
  targetLang: string;
  sourceHash: string;
  loading?: boolean;
  error?: string;
  visible: boolean;
  updatedAt: number;
}

export interface ChatTranslatePrefs {
  enabled: boolean;
  targetLang: string;
  hiddenBanner: boolean;
}

const CACHE_KEY = 'luna_translations_v1';
const PREFS_KEY = 'luna_translate_chats_v1';
const MAX_CACHED = 500;

const cache = new Map<string, TranslationEntry>();
const chatPrefs = new Map<string, ChatTranslatePrefs>();
const entryListeners = new Set<(key: string, entry: TranslationEntry | undefined) => void>();
const chatPrefListeners = new Set<(chatId: string, prefs: ChatTranslatePrefs) => void>();
let hydrated = false;

function hashText(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) {
    h = ((h << 5) + h) ^ text.charCodeAt(i);
  }
  return (h >>> 0).toString(36);
}

function makeKey(chatId: string, msgId: number): string {
  return `${chatId}:${msgId}`;
}

function getDefaultTargetLang(): string {
  if (typeof navigator !== 'undefined' && navigator.language) {
    const code = navigator.language.slice(0, 2).toLowerCase();
    if (TRANSLATE_LANGUAGES.some((l) => l.code === code)) return code;
  }
  return 'ru';
}

function hydrate(): void {
  if (hydrated || typeof localStorage === 'undefined') return;
  hydrated = true;
  try {
    const rawCache = localStorage.getItem(CACHE_KEY);
    if (rawCache) {
      const parsed = JSON.parse(rawCache) as Record<string, TranslationEntry>;
      for (const [k, v] of Object.entries(parsed || {})) {
        if (v && typeof v.text === 'string' && v.text.length > 0 && !v.error) {
          cache.set(k, {...v, loading: false, visible: false});
        }
      }
    }
  } catch {
    // ignore corrupt cache
  }
  try {
    const rawPrefs = localStorage.getItem(PREFS_KEY);
    if (rawPrefs) {
      const parsed = JSON.parse(rawPrefs) as Record<string, ChatTranslatePrefs>;
      for (const [chatId, p] of Object.entries(parsed || {})) {
        if (p && typeof p.targetLang === 'string') {
          chatPrefs.set(chatId, {
            enabled: Boolean(p.enabled),
            targetLang: p.targetLang,
            hiddenBanner: Boolean(p.hiddenBanner),
          });
        }
      }
    }
  } catch {
    // ignore corrupt prefs
  }
}

function persistCache(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const items: Array<[string, TranslationEntry]> = [];
    for (const [k, v] of cache) {
      if (v.text && !v.error && !v.loading) items.push([k, v]);
    }
    items.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
    const out: Record<string, TranslationEntry> = {};
    for (const [k, v] of items.slice(0, MAX_CACHED)) {
      out[k] = {
        text: v.text,
        targetLang: v.targetLang,
        sourceHash: v.sourceHash,
        visible: false,
        updatedAt: v.updatedAt,
      };
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(out));
  } catch {
    // ignore quota errors
  }
}

function persistPrefs(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const out: Record<string, ChatTranslatePrefs> = {};
    for (const [chatId, p] of chatPrefs) out[chatId] = p;
    localStorage.setItem(PREFS_KEY, JSON.stringify(out));
  } catch {
    // ignore quota errors
  }
}

function emitEntry(key: string): void {
  const val = cache.get(key);
  for (const fn of entryListeners) {
    try {
      fn(key, val);
    } catch {
      // ignore listener errors
    }
  }
}

function emitChatPrefs(chatId: string): void {
  const p = getChatTranslatePrefs(chatId);
  for (const fn of chatPrefListeners) {
    try {
      fn(chatId, p);
    } catch {
      // ignore listener errors
    }
  }
}

export function getChatTranslatePrefs(chatId: string): ChatTranslatePrefs {
  hydrate();
  return (
    chatPrefs.get(chatId) ?? {
      enabled: false,
      targetLang: getDefaultTargetLang(),
      hiddenBanner: false,
    }
  );
}

export function updateChatTranslatePrefs(
  chatId: string,
  patch: Partial<ChatTranslatePrefs>
): ChatTranslatePrefs {
  hydrate();
  const next: ChatTranslatePrefs = {
    ...getChatTranslatePrefs(chatId),
    ...patch,
  };
  chatPrefs.set(chatId, next);
  persistPrefs();
  emitChatPrefs(chatId);
  return next;
}

export function subscribeChatTranslatePrefs(
  chatId: string,
  listener: (prefs: ChatTranslatePrefs) => void
): () => void {
  hydrate();
  const wrapped = (id: string, p: ChatTranslatePrefs) => {
    if (id === chatId) listener(p);
  };
  chatPrefListeners.add(wrapped);
  return () => {
    chatPrefListeners.delete(wrapped);
  };
}

export function getMessageTranslation(
  chatId: string,
  msgId: number
): TranslationEntry | undefined {
  hydrate();
  return cache.get(makeKey(chatId, msgId));
}

export function subscribeMessageTranslation(
  chatId: string,
  msgId: number,
  listener: (entry: TranslationEntry | undefined) => void
): () => void {
  hydrate();
  const targetKey = makeKey(chatId, msgId);
  const wrapped = (k: string, e: TranslationEntry | undefined) => {
    if (k === targetKey) listener(e);
  };
  entryListeners.add(wrapped);
  return () => {
    entryListeners.delete(wrapped);
  };
}

export function toggleMessageTranslationVisibility(
  chatId: string,
  msgId: number
): void {
  const key = makeKey(chatId, msgId);
  const cur = cache.get(key);
  if (!cur) return;
  cache.set(key, {...cur, visible: !cur.visible});
  emitEntry(key);
}

export function hideAllTranslationsInChat(chatId: string): void {
  const prefix = `${chatId}:`;
  for (const [k, v] of cache) {
    if (k.startsWith(prefix) && v.visible) {
      cache.set(k, {...v, visible: false});
      emitEntry(k);
    }
  }
}

export function getLanguageOption(code: string): TranslateLanguageOption {
  return (
    TRANSLATE_LANGUAGES.find((l) => l.code === code) ?? TRANSLATE_LANGUAGES[0]
  );
}

/**
 * Lightweight client-side script heuristic to decide whether to show Telegram's
 * pinned "Перевести чат" banner automatically (zero API calls).
 */
export function detectForeignLanguage(
  texts: string[],
  targetLang: string
): {isForeign: boolean; label: string} {
  const joined = texts
    .slice(-18)
    .join(' ')
    .replace(/https?:\/\/\S+|@\w+|#\w+/g, ' ');
  const letters = joined.match(/\p{L}/gu) ?? [];
  if (letters.length < 18) return {isForeign: false, label: ''};

  let cyrillic = 0;
  let latin = 0;
  let cjk = 0;
  let arabic = 0;
  let hangul = 0;
  let kana = 0;

  for (const ch of letters) {
    if (/[а-яёіїєґ]/i.test(ch)) cyrillic += 1;
    else if (/[a-z]/i.test(ch)) latin += 1;
    else if (/[\u3040-\u30ff]/.test(ch)) kana += 1;
    else if (/[\uac00-\ud7af]/.test(ch)) hangul += 1;
    else if (/[\u4e00-\u9fff]/.test(ch)) cjk += 1;
    else if (/[\u0600-\u06ff]/.test(ch)) arabic += 1;
  }

  const total = letters.length;
  const targetIsCyrillic = ['ru', 'uk', 'kk'].includes(targetLang);
  const targetIsLatin = ['en', 'de', 'fr', 'es', 'tr', 'uz'].includes(targetLang);

  if (targetIsCyrillic) {
    if (latin / total >= 0.45 && latin > cyrillic) {
      return {isForeign: true, label: 'английского / латиницы'};
    }
    if (kana / total >= 0.25) return {isForeign: true, label: 'японского'};
    if (hangul / total >= 0.25) return {isForeign: true, label: 'корейского'};
    if (cjk / total >= 0.25) return {isForeign: true, label: 'китайского'};
    if (arabic / total >= 0.25) return {isForeign: true, label: 'арабского'};
  } else if (targetIsLatin) {
    if (cyrillic / total >= 0.4 && cyrillic > latin) {
      return {isForeign: true, label: 'русского / кириллицы'};
    }
    if (kana / total >= 0.25) return {isForeign: true, label: 'японского'};
    if (hangul / total >= 0.25) return {isForeign: true, label: 'корейского'};
    if (cjk / total >= 0.25) return {isForeign: true, label: 'китайского'};
    if (arabic / total >= 0.25) return {isForeign: true, label: 'арабского'};
  } else if (targetLang === 'zh' && (cyrillic / total >= 0.4 || latin / total >= 0.5)) {
    return {isForeign: true, label: cyrillic > latin ? 'русского' : 'английского'};
  } else if (targetLang === 'ja' && (cyrillic / total >= 0.4 || latin / total >= 0.5)) {
    return {isForeign: true, label: cyrillic > latin ? 'русского' : 'английского'};
  } else if (targetLang === 'ko' && (cyrillic / total >= 0.4 || latin / total >= 0.5)) {
    return {isForeign: true, label: cyrillic > latin ? 'русского' : 'английского'};
  }

  return {isForeign: false, label: ''};
}

export async function translateSingleMessage(
  chatId: string,
  msgId: number,
  sourceText: string,
  targetLang?: string
): Promise<TranslationEntry> {
  hydrate();
  const lang = targetLang || getChatTranslatePrefs(chatId).targetLang;
  const key = makeKey(chatId, msgId);
  const srcHash = hashText(sourceText);
  const existing = cache.get(key);

  if (
    existing &&
    !existing.error &&
    existing.text &&
    existing.targetLang === lang &&
    existing.sourceHash === srcHash
  ) {
    const shown: TranslationEntry = {...existing, visible: true, loading: false};
    cache.set(key, shown);
    emitEntry(key);
    return shown;
  }

  const loadingEntry: TranslationEntry = {
    text: '',
    targetLang: lang,
    sourceHash: srcHash,
    loading: true,
    visible: true,
    updatedAt: Date.now(),
  };
  cache.set(key, loadingEntry);
  emitEntry(key);

  try {
    const results = await telegramService.translateMessages(chatId, [msgId], lang, [
      sourceText,
    ]);
    const translated = results[0]?.trim() || '';
    if (!translated) {
      throw new Error('Не удалось перевести сообщение.');
    }
    const done: TranslationEntry = {
      text: translated,
      targetLang: lang,
      sourceHash: srcHash,
      loading: false,
      visible: true,
      updatedAt: Date.now(),
    };
    cache.set(key, done);
    persistCache();
    emitEntry(key);
    return done;
  } catch (err) {
    const failed: TranslationEntry = {
      text: '',
      targetLang: lang,
      sourceHash: srcHash,
      loading: false,
      visible: true,
      error: formatTranslateError(err),
      updatedAt: Date.now(),
    };
    cache.set(key, failed);
    emitEntry(key);
    return failed;
  }
}

export async function translateChatBatch(
  chatId: string,
  messages: Array<{id: number; text: string}>,
  targetLang: string
): Promise<{ok: boolean; error?: string; translatedCount: number}> {
  hydrate();
  const toTranslate: Array<{id: number; text: string; key: string; srcHash: string}> = [];

  for (const m of messages) {
    const clean = m.text?.trim();
    if (!clean || m.id <= 0) continue;
    const key = makeKey(chatId, m.id);
    const srcHash = hashText(clean);
    const cur = cache.get(key);
    if (cur && cur.text && !cur.error && cur.targetLang === targetLang && cur.sourceHash === srcHash) {
      if (!cur.visible) {
        cache.set(key, {...cur, visible: true});
        emitEntry(key);
      }
      continue;
    }
    if (cur?.loading) continue;
    toTranslate.push({id: m.id, text: clean, key, srcHash});
  }

  if (toTranslate.length === 0) {
    return {ok: true, translatedCount: 0};
  }

  // Mark batch as loading
  const CHUNK = 18;
  let totalDone = 0;
  for (let i = 0; i < toTranslate.length; i += CHUNK) {
    const slice = toTranslate.slice(i, i + CHUNK);
    for (const item of slice) {
      cache.set(item.key, {
        text: '',
        targetLang,
        sourceHash: item.srcHash,
        loading: true,
        visible: true,
        updatedAt: Date.now(),
      });
      emitEntry(item.key);
    }

    try {
      const results = await telegramService.translateMessages(
        chatId,
        slice.map((x) => x.id),
        targetLang,
        slice.map((x) => x.text)
      );
      slice.forEach((item, idx) => {
        const txt = results[idx]?.trim() || '';
        if (txt) {
          cache.set(item.key, {
            text: txt,
            targetLang,
            sourceHash: item.srcHash,
            loading: false,
            visible: true,
            updatedAt: Date.now(),
          });
          totalDone += 1;
        } else {
          cache.delete(item.key);
        }
        emitEntry(item.key);
      });
      persistCache();
    } catch (err) {
      const msg = formatTranslateError(err);
      for (const item of slice) {
        cache.delete(item.key);
        emitEntry(item.key);
      }
      return {ok: false, error: msg, translatedCount: totalDone};
    }
  }

  return {ok: true, translatedCount: totalDone};
}

export async function hideChatTranslationBanner(chatId: string): Promise<void> {
  updateChatTranslatePrefs(chatId, {enabled: false, hiddenBanner: true});
  hideAllTranslationsInChat(chatId);
  try {
    await telegramService.togglePeerTranslations(chatId, true);
  } catch {
    // non-fatal MTProto preference sync
  }
}

function formatTranslateError(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : String(err || '');
  if (/PREMIUM_ACCOUNT_REQUIRED/i.test(raw)) {
    return 'Автоперевод всего чата требует Telegram Premium.';
  }
  if (/TRANSLATIONS_DISABLED/i.test(raw)) {
    return 'Перевод временно недоступен для этого чата.';
  }
  if (/TO_LANG_INVALID/i.test(raw)) {
    return 'Выбран неподдерживаемый язык перевода.';
  }
  if (/FLOOD_WAIT_(\d+)/i.test(raw)) {
    const m = /FLOOD_WAIT_(\d+)/i.exec(raw);
    return `Слишком много запросов. Подождите ${m?.[1] || 'несколько'} сек.`;
  }
  return raw || 'Не удалось выполнить перевод.';
}
