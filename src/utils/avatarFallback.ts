/**
 * Официальные вертикальные градиенты заглушек аватаров Telegram (abs(peer_id) % 7):
 * Red, Orange, Violet, Green, Cyan, Blue, Pink.
 */
export const TELEGRAM_AVATAR_GRADIENT_CLASSES = [
  'bg-gradient-to-b from-[#FF845E] to-[#D45246]', // 0: Red
  'bg-gradient-to-b from-[#FEBB5B] to-[#F68136]', // 1: Orange
  'bg-gradient-to-b from-[#B694F9] to-[#6C61DF]', // 2: Violet
  'bg-gradient-to-b from-[#9AD164] to-[#46BA43]', // 3: Green
  'bg-gradient-to-b from-[#5BCBE3] to-[#359AD4]', // 4: Cyan
  'bg-gradient-to-b from-[#5CAFFA] to-[#408ACF]', // 5: Blue
  'bg-gradient-to-b from-[#FF8AAC] to-[#D95574]', // 6: Pink
] as const;

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

/**
 * Вычисляет индекс цвета Telegram (0..6) по ID пира (abs(peerId) % 7).
 * Для каналов/супергрупп формата -100<id> отбрасывает префикс -100, как в клиентах Telegram.
 */
export function getTelegramAvatarColorIndex(id?: string | number | null, fallbackSeed = ''): number {
  const raw = id === undefined || id === null ? '' : String(id).trim();
  if (raw) {
    const normalized = raw.startsWith('-100') && raw.length > 4
      ? raw.slice(4)
      : raw.startsWith('-')
        ? raw.slice(1)
        : raw;

    if (/^\d+$/.test(normalized)) {
      try {
        return Number(BigInt(normalized) % 7n);
      } catch {
        const parsed = Number.parseInt(normalized, 10);
        if (Number.isFinite(parsed)) {
          return Math.abs(parsed) % 7;
        }
      }
    }
    return hashString(raw) % TELEGRAM_AVATAR_GRADIENT_CLASSES.length;
  }

  return hashString(fallbackSeed) % TELEGRAM_AVATAR_GRADIENT_CLASSES.length;
}

export function getTelegramAvatarGradientClass(
  id?: string | number | null,
  fallbackSeed = ''
): string {
  return TELEGRAM_AVATAR_GRADIENT_CLASSES[getTelegramAvatarColorIndex(id, fallbackSeed)];
}

function getGraphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, {granularity: 'grapheme'});
    return Array.from(segmenter.segment(text), (part) => part.segment);
  }
  return Array.from(text);
}

function extractLeadingChars(word: string, count: number): string {
  const cleaned = word.replace(/^[^\p{L}\p{N}]+/gu, '');
  const source = cleaned || word;
  return getGraphemes(source).slice(0, count).join('').toUpperCase();
}

/**
 * Инициалы как в Telegram (до 2 символов):
 * - 2+ слов: первая буква первого слова + первая буква последнего слова
 * - 1 слово: до 2 первых букв слова (с поддержкой Unicode/эмодзи)
 */
export function getTelegramAvatarInitials(title: string, fallback = 'T'): string {
  const trimmed = (title || '').trim();
  if (!trimmed) return fallback;

  const rawWords = trimmed.split(/\s+/).filter(Boolean);
  if (rawWords.length === 0) return fallback;

  const letterWords = rawWords.filter((word) => /[\p{L}\p{N}]/u.test(word));
  const words = letterWords.length > 0 ? letterWords : rawWords;

  if (words.length === 1) {
    return extractLeadingChars(words[0], 2) || fallback;
  }

  const first = extractLeadingChars(words[0], 1);
  const last = extractLeadingChars(words[words.length - 1], 1);
  return (first + last) || fallback;
}
