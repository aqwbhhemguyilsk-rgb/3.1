import React, {useEffect, useState} from 'react';

const APPLE_EMOJI_CDN =
  'https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64';

// Matches flags, keycaps, ZWJ emoji sequences, skin-tone modifiers, and pictographs
const EMOJI_SEQUENCE_SOURCE =
  '(?:\\p{Regional_Indicator}{2}|[#*0-9]\\uFE0F?\\u20E3|\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?(?:\\u200D\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?)*)';

const EMOJI_SPLIT_REGEX = new RegExp(EMOJI_SEQUENCE_SOURCE, 'gu');
const QUICK_EMOJI_TEST = new RegExp(EMOJI_SEQUENCE_SOURCE, 'u');

const STAR_CHARS = new Set(['⭐', '⭐️']);

/**
 * Crisp glossy red heart SVG data URL (matches classic Telegram red heart).
 * Includes a solid red base fill before the gradient overlay so it can never render white or blank.
 */
export const RED_HEART_DATA_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
    `<defs>` +
    `<linearGradient id="h" x1="16" y1="8" x2="48" y2="56" gradientUnits="userSpaceOnUse">` +
    `<stop offset="0%" stop-color="#FF4B60"/>` +
    `<stop offset="50%" stop-color="#EE1D36"/>` +
    `<stop offset="100%" stop-color="#BA0B26"/>` +
    `</linearGradient>` +
    `</defs>` +
    `<path d="M32 55.5C30.6 54.6 5.5 39.2 5.5 23.2C5.5 14.4 12.3 8 20.4 8C25.3 8 29.6 10.7 32 15.1C34.4 10.7 38.7 8 43.6 8C51.7 8 58.5 14.4 58.5 23.2C58.5 39.2 33.4 54.6 32 55.5Z" fill="#EE1D36"/>` +
    `<path d="M32 55.5C30.6 54.6 5.5 39.2 5.5 23.2C5.5 14.4 12.3 8 20.4 8C25.3 8 29.6 10.7 32 15.1C34.4 10.7 38.7 8 43.6 8C51.7 8 58.5 14.4 58.5 23.2C58.5 39.2 33.4 54.6 32 55.5Z" fill="url(#h)"/>` +
    `<ellipse cx="18.6" cy="18.2" rx="4.6" ry="2.4" transform="rotate(-32 18.6 18.2)" fill="#FFFFFF" opacity="0.28"/>` +
    `</svg>`
)}`;

export function isPlainRedHeartEmoji(emoji: string): boolean {
  if (!emoji) return false;
  return emoji.replace(/\uFE0F/g, '') === '❤';
}

/**
 * Converts a Unicode emoji sequence to emoji-datasource-apple hex codepoint key.
 * Example: "😂" -> "1f602", "❤️" -> "2764-fe0f", "👍🏻" -> "1f44d-1f3fb".
 */
function emojiToCodepoints(emoji: string, stripFe0f = false): string {
  const parts: string[] = [];
  for (const ch of emoji) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    if (stripFe0f && cp === 0xfe0f) continue;
    parts.push(cp.toString(16).toLowerCase());
  }
  return parts.join('-');
}

export function getAppleEmojiUrl(emoji: string, stripFe0f = false): string {
  if (isPlainRedHeartEmoji(emoji)) return RED_HEART_DATA_URL;
  const normalized = stripFe0f
    ? emoji
    : emoji.includes('\u2764') && !emoji.includes('\uFE0F') && !emoji.includes('\u200D')
      ? `${emoji}\uFE0F`
      : emoji;
  const hex = emojiToCodepoints(normalized, stripFe0f);
  if (!hex) return '';
  // Local bundled asset check for birthday cake already shipped in public/assets/emoji
  if (hex === '1f382') {
    return '/assets/emoji/1f382.png';
  }
  return `${APPLE_EMOJI_CDN}/${hex}.png`;
}

/**
 * Authentic rounded 5-pointed Telegram Star icon (matching official Telegram Stars UI).
 */
export const TgStarIcon: React.FC<{
  className?: string;
  variant?: 'gold' | 'white';
}> = ({className = 'h-4 w-4', variant = 'gold'}) => {
  const gradId = React.useId();
  const shineId = React.useId();

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`${className} shrink-0 inline-block`}
    >
      <defs>
        {variant === 'gold' ? (
          <>
            <linearGradient id={gradId} x1="4" y1="2" x2="20" y2="22" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFE169" />
              <stop offset="52%" stopColor="#FFB81C" />
              <stop offset="100%" stopColor="#F58D0A" />
            </linearGradient>
            <linearGradient id={shineId} x1="6" y1="3" x2="14" y2="15" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFF7CC" stopOpacity="0.88" />
              <stop offset="100%" stopColor="#FFF7CC" stopOpacity="0" />
            </linearGradient>
          </>
        ) : (
          <>
            <linearGradient id={gradId} x1="4" y1="2" x2="20" y2="22" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#FFE8B6" />
            </linearGradient>
            <linearGradient id={shineId} x1="6" y1="3" x2="14" y2="14" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.6" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
          </>
        )}
      </defs>
      {/* Rounded Telegram-style 5-point star */}
      <path
        d="M10.67 2.86c.54-1.1 2.12-1.1 2.66 0l2.14 4.33c.21.43.62.73 1.1.8l4.78.7c1.21.18 1.69 1.67.82 2.52l-3.46 3.37c-.35.34-.5.82-.42 1.3l.82 4.76c.21 1.21-1.06 2.13-2.14 1.56l-4.28-2.25a1.48 1.48 0 0 0-1.38 0l-4.28 2.25c-1.08.57-2.35-.35-2.14-1.56l.82-4.76c.08-.48-.08-.96-.42-1.3L1.83 11.21c-.87-.85-.39-2.34.82-2.52l4.78-.7c.48-.07.89-.37 1.1-.8l2.14-4.33Z"
        fill={`url(#${gradId})`}
      />
      {/* Soft top-left highlight facet */}
      <path
        d="M11.12 4.18a.98.98 0 0 1 1.76 0l1.64 3.32a.5.5 0 0 1-.45.72H9.93a.5.5 0 0 1-.45-.72l1.64-3.32Z"
        fill={`url(#${shineId})`}
      />
      {/* Subtle diagonal sparkle swoosh */}
      <path
        d="M7.65 11.8c1.45-.58 3.25-.44 4.8.42-.92.48-1.92.82-2.95.98-.92.14-1.6-.46-1.85-1.4Z"
        fill="#FFFFFF"
        fillOpacity={variant === 'gold' ? '0.42' : '0.28'}
      />
    </svg>
  );
};

// Track failed emoji URLs so we don't retry broken URLs repeatedly
const failedEmojiSet = new Set<string>();

interface TgEmojiProps {
  emoji: string;
  size?: number | string;
  className?: string;
}

/**
 * Renders any standard Unicode emoji as authentic Telegram/Apple Color Emoji artwork
 * (matching Telegram Desktop / iOS / Android), with automatic FE0F retry and native glyph fallback.
 */
export const TgEmoji: React.FC<TgEmojiProps> = ({
  emoji,
  size = '1.22em',
  className = '',
}) => {
  // Always render Telegram Star emoji using crisp vector icon
  if (STAR_CHARS.has(emoji)) {
    const dim = typeof size === 'number' ? `${size}px` : size;
    return (
      <span
        className={`inline-flex items-center justify-center align-[-0.18em] ${className}`}
        style={{width: dim, height: dim}}
        title={emoji}
      >
        <TgStarIcon className="h-full w-full" variant="gold" />
      </span>
    );
  }

  // Always render plain red heart (❤ / ❤️) as crisp glossy red SVG (never white monochrome glyph)
  if (isPlainRedHeartEmoji(emoji)) {
    const dim = typeof size === 'number' ? `${size}px` : size;
    return (
      <img
        src={RED_HEART_DATA_URL}
        alt="❤️"
        draggable={false}
        decoding="async"
        style={{width: dim, height: dim}}
        className={`inline-block shrink-0 object-contain align-[-0.2em] select-none ${className}`}
      />
    );
  }

  const [mode, setMode] = useState<'primary' | 'alt' | 'native'>(() => {
    const u1 = getAppleEmojiUrl(emoji, false);
    if (!u1) return 'native';
    if (!failedEmojiSet.has(u1)) return 'primary';
    const u2 = getAppleEmojiUrl(emoji, true);
    if (u2 && u2 !== u1 && !failedEmojiSet.has(u2)) return 'alt';
    return 'native';
  });

  useEffect(() => {
    const u1 = getAppleEmojiUrl(emoji, false);
    if (!u1) {
      setMode('native');
      return;
    }
    if (!failedEmojiSet.has(u1)) {
      setMode('primary');
      return;
    }
    const u2 = getAppleEmojiUrl(emoji, true);
    if (u2 && u2 !== u1 && !failedEmojiSet.has(u2)) {
      setMode('alt');
      return;
    }
    setMode('native');
  }, [emoji]);

  if (mode === 'native') {
    return (
      <span
        className={`inline-block align-baseline ${className}`}
        style={{
          fontFamily: '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif',
        }}
      >
        {emoji}
      </span>
    );
  }

  const src = getAppleEmojiUrl(emoji, mode === 'alt');
  const dim = typeof size === 'number' ? `${size}px` : size;

  return (
    <img
      src={src}
      alt={emoji}
      draggable={false}
      loading="lazy"
      decoding="async"
      onError={() => {
        failedEmojiSet.add(src);
        if (mode === 'primary') {
          const altUrl = getAppleEmojiUrl(emoji, true);
          if (altUrl && altUrl !== src && !failedEmojiSet.has(altUrl)) {
            setMode('alt');
            return;
          }
        }
        setMode('native');
      }}
      style={{
        width: dim,
        height: dim,
      }}
      className={`inline-block shrink-0 object-contain align-[-0.22em] select-none ${className}`}
    />
  );
};

/**
 * Splits plain text and replaces every standard Unicode emoji with authentic
 * Telegram/Apple emoji artwork (`<TgEmoji />`). Zero allocations if no emoji present.
 */
export function renderTextWithTgEmoji(
  text: string,
  keyPrefix: string,
  size?: number | string
): React.ReactNode {
  if (!text || !QUICK_EMOJI_TEST.test(text)) {
    return text;
  }

  const out: React.ReactNode[] = [];
  const regex = new RegExp(EMOJI_SPLIT_REGEX.source, 'gu');
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(text)) !== null) {
    const token = match[0];
    if (!token) {
      regex.lastIndex += 1;
      continue;
    }
    const start = match.index;
    if (start > lastIndex) {
      out.push(
        <React.Fragment key={`${keyPrefix}et-${idx++}`}>
          {text.slice(lastIndex, start)}
        </React.Fragment>
      );
    }
    out.push(
      <TgEmoji
        key={`${keyPrefix}em-${idx++}`}
        emoji={token}
        size={size ?? '1.22em'}
      />
    );
    lastIndex = start + token.length;
  }

  if (lastIndex < text.length) {
    out.push(
      <React.Fragment key={`${keyPrefix}etail`}>
        {text.slice(lastIndex)}
      </React.Fragment>
    );
  }

  return out;
}

/**
 * Detects whether a message consists solely of 1..3 standard emojis (for jumbo sizing).
 */
export function checkOnlyEmojis(text: string): {isOnly: boolean; count: number} {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 36) return {isOnly: false, count: 0};
  const regex = new RegExp(EMOJI_SPLIT_REGEX.source, 'gu');
  const matches = trimmed.match(regex);
  if (!matches || matches.length === 0 || matches.length > 3) {
    return {isOnly: false, count: 0};
  }
  const stripped = trimmed.replace(regex, '').replace(/\s+/g, '');
  if (stripped.length > 0) return {isOnly: false, count: 0};
  return {isOnly: true, count: matches.length};
}
