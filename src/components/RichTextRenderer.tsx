import React from 'react';
import {Api} from 'teleproto';
import {openExternalLink} from '../utils/native';
import {useLongPress} from '../utils/useLongPress';
import {
  PHONE_MATCH_SOURCE,
  isValidPhoneCandidate,
  normalizePhoneNumber,
} from '../services/phoneResolveService';
import {
  isTelegramInternalUrl,
  tryOpenTelegramLinkGlobally,
} from '../services/telegramLinkRouter';
import type {CustomEmojiEntityRef} from '../types/telegram';
import {AnimatedCustomEmoji} from './AnimatedCustomEmoji';
import {checkOnlyEmojis, renderTextWithTgEmoji} from './TgEmoji';

export interface RichTextOptions {
  rawMessage?: unknown;
  entities?: unknown[];
  customEmojiEntities?: CustomEmojiEntityRef[];
  emojiSize?: number;
  animateCustomEmoji?: boolean;
  onOpenCustomEmoji?: (documentId: string) => void;
  onOpenUsername?: (username: string) => void;
  onOpenPhone?: (phone: string) => void;
  onHashtagClick?: (hashtag: string) => void;
  onBotCommandClick?: (command: string) => void;
  onLinkLongPress?: (url: string, label?: string) => void;
  disableInteractive?: boolean;
}

export interface RichTextRendererProps extends RichTextOptions {
  text: string;
  className?: string;
  singleLine?: boolean;
}

type RichSpanKind =
  | 'url'
  | 'textUrl'
  | 'mention'
  | 'mentionName'
  | 'phone'
  | 'hashtag'
  | 'botCommand'
  | 'customEmoji'
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strikethrough'
  | 'code'
  | 'pre'
  | 'blockquote'
  | 'spoiler';

interface ParsedEntitySpan {
  kind: RichSpanKind;
  offset: number;
  length: number;
  url?: string;
  userId?: string;
  documentId?: string;
}

interface SpoilerRevealContextValue {
  revealedIds: Record<number, boolean>;
  reveal: (id: number) => void;
}

const SpoilerRevealContext = React.createContext<SpoilerRevealContextValue | null>(null);

const SpoilerSpan: React.FC<{
  spoilerId: number;
  children: React.ReactNode;
  disableInteractive?: boolean;
}> = ({spoilerId, children, disableInteractive}) => {
  const ctx = React.useContext(SpoilerRevealContext);
  const [localRevealed, setLocalRevealed] = React.useState(false);
  const revealed = ctx ? Boolean(ctx.revealedIds[spoilerId]) : localRevealed;

  const handleReveal = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    if (ctx) {
      ctx.reveal(spoilerId);
    } else {
      setLocalRevealed(true);
    }
  };

  if (disableInteractive) {
    return (
      <span className="rounded bg-white/[0.16] px-0.5 blur-[4px] select-none">
        {children}
      </span>
    );
  }

  return (
    <span
      role={revealed ? undefined : 'button'}
      tabIndex={revealed ? undefined : 0}
      data-no-double-tap="true"
      title={revealed ? 'Спойлер раскрыт' : 'Нажмите, чтобы показать скрытый текст'}
      onClick={revealed ? undefined : handleReveal}
      onKeyDown={
        revealed
          ? undefined
          : (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleReveal(e);
              }
            }
      }
      className={`rounded px-0.5 transition-all duration-200 ${
        revealed
          ? 'bg-white/[0.08] text-inherit blur-0'
          : 'bg-white/[0.18] text-white/50 blur-[5px] select-none cursor-pointer hover:bg-white/[0.24]'
      }`}
    >
      {revealed ? (
        children
      ) : (
        <span className="pointer-events-none">{children}</span>
      )}
    </span>
  );
};

const SpoilerGroupProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const [revealedIds, setRevealedIds] = React.useState<Record<number, boolean>>({});
  const reveal = React.useCallback((id: number) => {
    setRevealedIds((prev) => (prev[id] ? prev : {...prev, [id]: true}));
  }, []);
  const value = React.useMemo(() => ({revealedIds, reveal}), [revealedIds, reveal]);
  return (
    <SpoilerRevealContext.Provider value={value}>
      {children}
    </SpoilerRevealContext.Provider>
  );
};

// Порядок важен (как AndroidUtilities.addLinks / Linkify):
// сначала URL/tg://, затем @username, #хэштег, /команда, затем номер телефона
const AUTO_LINK_REGEX = new RegExp(
  `((?:https?:\\/\\/|tg:\\/\\/|www\\.|t\\.me\\/|telegram\\.me\\/|telegram\\.dog\\/)[^\\s<>"']+|@[a-zA-Z0-9_]{3,32}|#[a-zA-Zа-яА-ЯёЁ0-9_]{2,64}|(?:^|\\s)(\\/[a-zA-Z][a-zA-Z0-9_]{0,31}(?:@[a-zA-Z0-9_]{3,32})?)|${PHONE_MATCH_SOURCE})`,
  'g'
);

const LINK_STYLE =
  'text-sky-400 underline decoration-sky-400/70 underline-offset-2 font-medium hover:text-sky-300 active:opacity-75 cursor-pointer';

function getEntitiesList(rawMessage?: unknown, explicitEntities?: unknown[]): unknown[] {
  if (Array.isArray(explicitEntities) && explicitEntities.length > 0) {
    return explicitEntities;
  }
  const msgEntities = (rawMessage as {entities?: unknown[]} | undefined)?.entities;
  if (Array.isArray(msgEntities) && msgEntities.length > 0) {
    return msgEntities;
  }
  return [];
}

function extractEntitySpans(
  rawMessage?: unknown,
  explicitEntities?: unknown[],
  customEmojiEntities?: CustomEmojiEntityRef[]
): ParsedEntitySpan[] {
  const entities = getEntitiesList(rawMessage, explicitEntities);
  const spans: ParsedEntitySpan[] = [];
  const seenCustomEmoji = new Set<string>();

  for (const ent of entities) {
    if (!ent || typeof ent !== 'object') continue;
    const rec = ent as {
      className?: string;
      offset?: number;
      length?: number;
      url?: string;
      userId?: {toString: () => string} | string | number;
      documentId?: {toString: () => string} | string | number;
    };
    const offset = typeof rec.offset === 'number' ? rec.offset : -1;
    const length = typeof rec.length === 'number' ? rec.length : 0;
    if (offset < 0 || length <= 0) continue;

    if (
      (ent instanceof Api.MessageEntityCustomEmoji ||
        rec.className === 'MessageEntityCustomEmoji') &&
      rec.documentId !== undefined
    ) {
      const documentId = String(rec.documentId);
      if (/^\d+$/.test(documentId)) {
        seenCustomEmoji.add(`${offset}:${length}:${documentId}`);
        spans.push({kind: 'customEmoji', offset, length, documentId});
      }
    } else if (
      (ent instanceof Api.MessageEntityTextUrl || rec.className === 'MessageEntityTextUrl') &&
      typeof rec.url === 'string' &&
      rec.url.trim()
    ) {
      spans.push({kind: 'textUrl', offset, length, url: rec.url.trim()});
    } else if (ent instanceof Api.MessageEntityUrl || rec.className === 'MessageEntityUrl') {
      spans.push({kind: 'url', offset, length});
    } else if (ent instanceof Api.MessageEntityMention || rec.className === 'MessageEntityMention') {
      spans.push({kind: 'mention', offset, length});
    } else if (
      (ent instanceof Api.MessageEntityMentionName || rec.className === 'MessageEntityMentionName') &&
      rec.userId !== undefined
    ) {
      spans.push({kind: 'mentionName', offset, length, userId: String(rec.userId)});
    } else if (ent instanceof Api.MessageEntityPhone || rec.className === 'MessageEntityPhone') {
      spans.push({kind: 'phone', offset, length});
    } else if (ent instanceof Api.MessageEntityHashtag || rec.className === 'MessageEntityHashtag') {
      spans.push({kind: 'hashtag', offset, length});
    } else if (ent instanceof Api.MessageEntityBotCommand || rec.className === 'MessageEntityBotCommand') {
      spans.push({kind: 'botCommand', offset, length});
    } else if (ent instanceof Api.MessageEntityBold || rec.className === 'MessageEntityBold') {
      spans.push({kind: 'bold', offset, length});
    } else if (ent instanceof Api.MessageEntityItalic || rec.className === 'MessageEntityItalic') {
      spans.push({kind: 'italic', offset, length});
    } else if (ent instanceof Api.MessageEntityUnderline || rec.className === 'MessageEntityUnderline') {
      spans.push({kind: 'underline', offset, length});
    } else if (ent instanceof Api.MessageEntityStrike || rec.className === 'MessageEntityStrike') {
      spans.push({kind: 'strikethrough', offset, length});
    } else if (ent instanceof Api.MessageEntityCode || rec.className === 'MessageEntityCode') {
      spans.push({kind: 'code', offset, length});
    } else if (ent instanceof Api.MessageEntityPre || rec.className === 'MessageEntityPre') {
      spans.push({kind: 'pre', offset, length});
    } else if (ent instanceof Api.MessageEntityBlockquote || rec.className === 'MessageEntityBlockquote') {
      spans.push({kind: 'blockquote', offset, length});
    } else if (ent instanceof Api.MessageEntitySpoiler || rec.className === 'MessageEntitySpoiler') {
      spans.push({kind: 'spoiler', offset, length});
    }
  }

  if (Array.isArray(customEmojiEntities) && customEmojiEntities.length > 0) {
    for (const ce of customEmojiEntities) {
      if (!ce || ce.offset < 0 || ce.length <= 0 || !ce.documentId) continue;
      const key = `${ce.offset}:${ce.length}:${ce.documentId}`;
      if (!seenCustomEmoji.has(key)) {
        seenCustomEmoji.add(key);
        spans.push({
          kind: 'customEmoji',
          offset: ce.offset,
          length: ce.length,
          documentId: ce.documentId,
        });
      }
    }
  }

  return spans.sort((a, b) => a.offset - b.offset || b.length - a.length);
}

const InteractiveLink: React.FC<{
  href: string;
  displayText: string;
  isExternal: boolean;
  onOpen: () => void;
  onLongPress: (url: string, label?: string) => void;
}> = ({href, displayText, isExternal, onOpen, onLongPress}) => {
  const lastLongPressAtRef = React.useRef(0);
  const longPress = useLongPress(
    () => {
      lastLongPressAtRef.current = Date.now();
      window.getSelection?.()?.removeAllRanges?.();
      onLongPress(href, displayText);
    },
    {delayMs: 340, moveThresholdPx: 14, haptic: true}
  );

  return (
    <a
      href={href}
      target={isExternal ? '_blank' : undefined}
      rel={isExternal ? 'noopener noreferrer' : undefined}
      title={href}
      data-link-long-press="true"
      data-no-double-tap="true"
      {...longPress.handlers}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (Date.now() - lastLongPressAtRef.current < 900) return;
        lastLongPressAtRef.current = Date.now();
        window.getSelection?.()?.removeAllRanges?.();
        onLongPress(href, displayText);
      }}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (longPress.consumeLongPress() || Date.now() - lastLongPressAtRef.current < 800) {
          return;
        }
        onOpen();
      }}
      className={`${LINK_STYLE} break-all touch-no-callout select-none`}
    >
      {displayText}
    </a>
  );
};

function renderUrlToken(
  key: string,
  displayText: string,
  rawHref: string,
  trailing: string,
  onOpenUsername?: (username: string) => void,
  disableInteractive?: boolean,
  onLinkLongPress?: (url: string, label?: string) => void
): React.ReactNode {
  if (disableInteractive || /^(?:javascript|data|vbscript):/i.test(rawHref.trim())) {
    return (
      <React.Fragment key={key}>
        <span className="text-sky-400 font-medium">{displayText}</span>
        {trailing}
      </React.Fragment>
    );
  }
  const href = /^(?:https?:\/\/|tg:\/\/)/i.test(rawHref) ? rawHref : `https://${rawHref}`;

  if (isTelegramInternalUrl(href)) {
    const tmeMatch = rawHref.match(
      /^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)\/([a-zA-Z0-9_]{3,32})\/?$/i
    );
    const openTelegramLink = () => {
      if (!tryOpenTelegramLinkGlobally(href) && tmeMatch && onOpenUsername) {
        onOpenUsername(tmeMatch[1]);
      }
    };
    return (
      <React.Fragment key={key}>
        {onLinkLongPress ? (
          <InteractiveLink
            href={href}
            displayText={displayText}
            isExternal={false}
            onOpen={openTelegramLink}
            onLongPress={onLinkLongPress}
          />
        ) : (
          <a
            href={href}
            title={href}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              openTelegramLink();
            }}
            className={`${LINK_STYLE} break-all`}
          >
            {displayText}
          </a>
        )}
        {trailing}
      </React.Fragment>
    );
  }

  return (
    <React.Fragment key={key}>
      {onLinkLongPress ? (
        <InteractiveLink
          href={href}
          displayText={displayText}
          isExternal
          onOpen={() => openExternalLink(href)}
          onLongPress={onLinkLongPress}
        />
      ) : (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          title={href}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            openExternalLink(href);
          }}
          className={`${LINK_STYLE} break-all`}
        >
          {displayText}
        </a>
      )}
      {trailing}
    </React.Fragment>
  );
}

function renderMentionToken(
  key: string,
  label: string,
  username: string,
  onOpenUsername?: (username: string) => void,
  disableInteractive?: boolean
): React.ReactNode {
  if (disableInteractive) {
    return (
      <span key={key} className="text-sky-400 font-medium">
        {label}
      </span>
    );
  }
  return (
    <button
      key={key}
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (onOpenUsername) {
          onOpenUsername(username);
        } else {
          tryOpenTelegramLinkGlobally(`https://t.me/${username}`);
        }
      }}
      className={`${LINK_STYLE} inline p-0 m-0 bg-transparent border-none`}
    >
      {label}
    </button>
  );
}

function renderPhoneToken(
  key: string,
  label: string,
  onOpenPhone?: (phone: string) => void,
  disableInteractive?: boolean
): React.ReactNode {
  if (disableInteractive) {
    return (
      <span key={key} className="text-sky-400 font-medium whitespace-nowrap">
        {label}
      </span>
    );
  }
  const normalized = normalizePhoneNumber(label) || label.replace(/[^\d+]/g, '');
  const telHref = `tel:${normalized}`;
  return (
    <a
      key={key}
      href={telHref}
      title={normalized}
      onClick={(e) => {
        e.stopPropagation();
        if (onOpenPhone) {
          e.preventDefault();
          onOpenPhone(normalized || label.trim());
        }
      }}
      className={`${LINK_STYLE} whitespace-nowrap`}
    >
      {label}
    </a>
  );
}

function renderHashtagToken(
  key: string,
  label: string,
  onHashtagClick?: (hashtag: string) => void,
  disableInteractive?: boolean
): React.ReactNode {
  if (disableInteractive || !onHashtagClick) {
    return (
      <span key={key} className="text-sky-400 font-medium">
        {label}
      </span>
    );
  }
  return (
    <button
      key={key}
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onHashtagClick(label);
      }}
      className={`${LINK_STYLE} inline p-0 m-0 bg-transparent border-none`}
    >
      {label}
    </button>
  );
}

function renderBotCommandToken(
  key: string,
  label: string,
  onBotCommandClick?: (command: string) => void,
  disableInteractive?: boolean
): React.ReactNode {
  if (disableInteractive || !onBotCommandClick) {
    return (
      <span key={key} className="text-sky-400 font-medium">
        {label}
      </span>
    );
  }
  return (
    <button
      key={key}
      type="button"
      data-no-double-tap="true"
      onClick={(e) => {
        e.stopPropagation();
        onBotCommandClick(label);
      }}
      className={`${LINK_STYLE} inline p-0 m-0 bg-transparent border-none`}
    >
      {label}
    </button>
  );
}

/**
 * Analog of Telegram-FOSS AndroidUtilities.addLinks() (Regex pass for plain text).
 */
function renderAutoLinkedText(
  text: string,
  options: RichTextOptions,
  keyPrefix: string
): React.ReactNode[] {
  if (!text) return [];
  const {
    onOpenUsername,
    onOpenPhone,
    onHashtagClick,
    onBotCommandClick,
    onLinkLongPress,
    disableInteractive,
  } = options;
  const nodes: React.ReactNode[] = [];

  const regex = new RegExp(AUTO_LINK_REGEX.source, 'g');
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let tokenIdx = 0;

  while ((match = regex.exec(text)) !== null) {
    const fullMatch = match[0];
    if (!fullMatch) {
      regex.lastIndex += 1;
      continue;
    }

    const matchStart = match.index;
    if (matchStart > lastIndex) {
      nodes.push(
        <React.Fragment key={`${keyPrefix}txt-${tokenIdx++}`}>
          {renderTextWithTgEmoji(
            text.slice(lastIndex, matchStart),
            `${keyPrefix}em${tokenIdx}-`,
            options.emojiSize ? `${Math.round(options.emojiSize)}px` : '1.22em'
          )}
        </React.Fragment>
      );
    }

    const k = `${keyPrefix}tok-${tokenIdx++}`;

    // Bot command matched with optional leading whitespace in group 2
    if (match[2]) {
      const leadingWs = fullMatch.slice(0, fullMatch.length - match[2].length);
      if (leadingWs) {
        nodes.push(
          <React.Fragment key={`${k}-ws`}>{leadingWs}</React.Fragment>
        );
      }
      nodes.push(renderBotCommandToken(k, match[2], onBotCommandClick, disableInteractive));
    } else if (/^@[a-zA-Z0-9_]{3,32}$/.test(fullMatch)) {
      nodes.push(
        renderMentionToken(k, fullMatch, fullMatch.slice(1), onOpenUsername, disableInteractive)
      );
    } else if (/^#[a-zA-Zа-яА-ЯёЁ0-9_]{2,64}$/.test(fullMatch)) {
      nodes.push(renderHashtagToken(k, fullMatch, onHashtagClick, disableInteractive));
    } else if (
      /^(?:https?:\/\/|tg:\/\/|www\.|t\.me\/|telegram\.me\/|telegram\.dog\/)/i.test(fullMatch)
    ) {
      const trailingMatch = fullMatch.match(/[.,!?;:)\]]+$/);
      const trailing = trailingMatch ? trailingMatch[0] : '';
      const cleanPart = trailing ? fullMatch.slice(0, -trailing.length) : fullMatch;
      nodes.push(
        renderUrlToken(
          k,
          cleanPart,
          cleanPart,
          trailing,
          onOpenUsername,
          disableInteractive,
          onLinkLongPress
        )
      );
    } else if (isValidPhoneCandidate(fullMatch)) {
      nodes.push(renderPhoneToken(k, fullMatch, onOpenPhone, disableInteractive));
    } else {
      nodes.push(<React.Fragment key={k}>{fullMatch}</React.Fragment>);
    }

    lastIndex = matchStart + fullMatch.length;
  }

  if (lastIndex < text.length) {
    nodes.push(
      <React.Fragment key={`${keyPrefix}tail`}>
        {renderTextWithTgEmoji(
          text.slice(lastIndex),
          `${keyPrefix}emt-`,
          options.emojiSize ? `${Math.round(options.emojiSize)}px` : '1.22em'
        )}
      </React.Fragment>
    );
  }

  return nodes;
}

const INLINE_STYLE_KINDS = new Set<RichSpanKind>([
  'bold',
  'italic',
  'underline',
  'strikethrough',
  'code',
]);

const CONTAINER_ORDER: Array<'blockquote' | 'pre' | 'spoiler'> = [
  'blockquote',
  'pre',
  'spoiler',
];

function wrapWithInlineStyles(
  node: React.ReactNode,
  activeStyles: ParsedEntitySpan[],
  key: string
): React.ReactNode {
  let out = node;
  let hasBold = false;
  let hasItalic = false;
  let hasUnderline = false;
  let hasStrike = false;
  let hasCode = false;

  for (const s of activeStyles) {
    switch (s.kind) {
      case 'bold':
        hasBold = true;
        break;
      case 'italic':
        hasItalic = true;
        break;
      case 'underline':
        hasUnderline = true;
        break;
      case 'strikethrough':
        hasStrike = true;
        break;
      case 'code':
        hasCode = true;
        break;
    }
  }

  if (hasCode) {
    out = (
      <code
        key={`${key}-code`}
        className="rounded bg-white/[0.12] px-1 py-0.5 font-mono text-[0.92em] text-[#E0F2FE]"
      >
        {out}
      </code>
    );
  }
  if (hasBold) {
    out = <strong key={`${key}-b`} className="font-bold">{out}</strong>;
  }
  if (hasItalic) {
    out = <em key={`${key}-i`} className="italic">{out}</em>;
  }
  if (hasUnderline) {
    out = <span key={`${key}-u`} className="underline underline-offset-2">{out}</span>;
  }
  if (hasStrike) {
    out = <span key={`${key}-s`} className="line-through opacity-85">{out}</span>;
  }
  return out;
}

const ALL_STYLE_KINDS = new Set<RichSpanKind>([
  'bold',
  'italic',
  'underline',
  'strikethrough',
  'code',
  'pre',
  'blockquote',
  'spoiler',
]);

interface ContainerInterval {
  start: number;
  end: number;
  spoilerId?: number;
}

function mergeContainerIntervals(
  spans: ParsedEntitySpan[],
  kind: 'blockquote' | 'pre' | 'spoiler',
  rangeStart: number,
  rangeEnd: number,
  spoilerIdBySpan: Map<ParsedEntitySpan, number>
): ContainerInterval[] {
  const clipped: ContainerInterval[] = [];
  for (const s of spans) {
    if (s.kind !== kind) continue;
    const st = Math.max(rangeStart, s.offset);
    const en = Math.min(rangeEnd, s.offset + s.length);
    if (en > st) {
      clipped.push({
        start: st,
        end: en,
        spoilerId: kind === 'spoiler' ? spoilerIdBySpan.get(s) : undefined,
      });
    }
  }
  if (clipped.length <= 1) return clipped;
  clipped.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: ContainerInterval[] = [clipped[0]];
  for (let i = 1; i < clipped.length; i += 1) {
    const curr = clipped[i];
    const last = merged[merged.length - 1];
    // Merge only truly overlapping intervals; adjacent separate spoilers stay independent
    if (curr.start < last.end) {
      last.end = Math.max(last.end, curr.end);
    } else {
      merged.push(curr);
    }
  }
  return merged;
}

/**
 * Unified rich-text formatter modeled on Telegram-FOSS MessageObject.addEntities +
 * AndroidUtilities.addLinks and Telegram Web K wrapRichText.ts.
 * Properly nests blockquote, pre, and spoiler containers so overlapping inline
 * styles (bold, italic, links, custom emoji) never fragment a spoiler or quote box.
 */
export function wrapRichText(text: string, options: RichTextOptions = {}): React.ReactNode {
  if (!text) return null;

  const spans = extractEntitySpans(
    options.rawMessage,
    options.entities,
    options.customEmojiEntities
  );
  if (spans.length === 0) {
    return renderAutoLinkedText(text, options, 'p-');
  }

  const inlineStyleSpans = spans.filter((s) => INLINE_STYLE_KINDS.has(s.kind));
  const atomicSpans = spans.filter((s) => !ALL_STYLE_KINDS.has(s.kind));
  const containerSpans = spans.filter(
    (s) => s.kind === 'blockquote' || s.kind === 'pre' || s.kind === 'spoiler'
  );

  // Assign a stable ID to each spoiler span so even cross-overlapping splits share revealed state
  const spoilerIdBySpan = new Map<ParsedEntitySpan, number>();
  let nextSpoilerId = 0;
  for (const s of containerSpans) {
    if (s.kind === 'spoiler') {
      spoilerIdBySpan.set(s, nextSpoilerId++);
    }
  }
  const hasSpoilers = nextSpoilerId > 0;

  const renderFlatSegment = (
    rangeStart: number,
    rangeEnd: number,
    inPre: boolean,
    keyPrefix: string
  ): React.ReactNode[] => {
    const cuts = new Set<number>([rangeStart, rangeEnd]);
    for (const s of inlineStyleSpans) {
      const st = Math.max(rangeStart, s.offset);
      const en = Math.min(rangeEnd, s.offset + s.length);
      if (en > st) {
        cuts.add(st);
        cuts.add(en);
      }
    }
    for (const s of atomicSpans) {
      const st = Math.max(rangeStart, s.offset);
      const en = Math.min(rangeEnd, s.offset + s.length);
      if (en > st) {
        cuts.add(st);
        cuts.add(en);
      }
    }
    const points = Array.from(cuts).sort((a, b) => a - b);
    const nodes: React.ReactNode[] = [];

    for (let i = 0; i < points.length - 1; i += 1) {
      const start = points[i];
      const end = points[i + 1];
      if (end <= start) continue;

      const label = text.slice(start, end);
      const key = `${keyPrefix}seg-${i}`;
      const activeStyles = inlineStyleSpans.filter(
        (s) => s.offset <= start && s.offset + s.length >= end
      );
      const atomic = atomicSpans.find(
        (s) => s.offset <= start && s.offset + s.length >= end
      );

      let leaf: React.ReactNode;
      if (atomic) {
        switch (atomic.kind) {
          case 'textUrl':
            leaf = renderUrlToken(
              key,
              label,
              atomic.url || label,
              '',
              options.onOpenUsername,
              options.disableInteractive,
              options.onLinkLongPress
            );
            break;
          case 'url': {
            const trailingMatch = label.match(/[.,!?;:)\]]+$/);
            const trailing = trailingMatch ? trailingMatch[0] : '';
            const cleanLabel = trailing ? label.slice(0, -trailing.length) : label;
            leaf = renderUrlToken(
              key,
              cleanLabel,
              cleanLabel,
              trailing,
              options.onOpenUsername,
              options.disableInteractive,
              options.onLinkLongPress
            );
            break;
          }
          case 'mention':
            leaf = renderMentionToken(
              key,
              label,
              label.replace(/^@/, ''),
              options.onOpenUsername,
              options.disableInteractive
            );
            break;
          case 'mentionName':
            leaf = options.disableInteractive ? (
              <span key={key} className="text-sky-400 font-medium">
                {label}
              </span>
            ) : (
              <a
                key={key}
                href={`tg://user?id=${atomic.userId}`}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (atomic.userId) {
                    tryOpenTelegramLinkGlobally(`tg://user?id=${atomic.userId}`);
                  }
                }}
                className={LINK_STYLE}
              >
                {label}
              </a>
            );
            break;
          case 'phone':
            leaf = renderPhoneToken(key, label, options.onOpenPhone, options.disableInteractive);
            break;
          case 'hashtag':
            leaf = renderHashtagToken(key, label, options.onHashtagClick, options.disableInteractive);
            break;
          case 'botCommand':
            leaf = renderBotCommandToken(
              key,
              label,
              options.onBotCommandClick,
              options.disableInteractive
            );
            break;
          case 'customEmoji':
            leaf = atomic.documentId ? (
              <AnimatedCustomEmoji
                key={`${key}-${atomic.documentId}`}
                documentId={atomic.documentId}
                fallback={label}
                size={options.emojiSize ?? 21}
                animate={options.animateCustomEmoji ?? true}
                priority="normal"
                onClick={options.disableInteractive ? undefined : options.onOpenCustomEmoji}
              />
            ) : (
              <React.Fragment key={key}>{label}</React.Fragment>
            );
            break;
          default:
            leaf = <React.Fragment key={key}>{label}</React.Fragment>;
        }
      } else if (inPre || activeStyles.some((s) => s.kind === 'code')) {
        // Do not auto-link URLs/mentions inside code blocks
        leaf = <React.Fragment key={key}>{label}</React.Fragment>;
      } else {
        leaf = (
          <React.Fragment key={key}>
            {renderAutoLinkedText(label, options, `${key}-`)}
          </React.Fragment>
        );
      }

      nodes.push(
        activeStyles.length > 0 ? (
          <React.Fragment key={`${key}-w`}>
            {wrapWithInlineStyles(leaf, activeStyles, key)}
          </React.Fragment>
        ) : (
          <React.Fragment key={`${key}-p`}>{leaf}</React.Fragment>
        )
      );
    }

    return nodes;
  };

  const renderRange = (
    rangeStart: number,
    rangeEnd: number,
    levelIdx: number,
    inPre: boolean,
    keyPrefix: string
  ): React.ReactNode => {
    if (rangeEnd <= rangeStart) return null;
    if (levelIdx >= CONTAINER_ORDER.length) {
      return renderFlatSegment(rangeStart, rangeEnd, inPre, keyPrefix);
    }

    const kind = CONTAINER_ORDER[levelIdx];
    const intervals = mergeContainerIntervals(
      containerSpans,
      kind,
      rangeStart,
      rangeEnd,
      spoilerIdBySpan
    );
    if (intervals.length === 0) {
      return renderRange(rangeStart, rangeEnd, levelIdx + 1, inPre, keyPrefix);
    }

    const out: React.ReactNode[] = [];
    let cursor = rangeStart;
    for (let i = 0; i < intervals.length; i += 1) {
      const iv = intervals[i];
      if (iv.start > cursor) {
        out.push(
          <React.Fragment key={`${keyPrefix}${kind}-gap-${i}`}>
            {renderRange(cursor, iv.start, levelIdx + 1, inPre, `${keyPrefix}${kind}-g${i}-`)}
          </React.Fragment>
        );
      }
      const inner = renderRange(
        iv.start,
        iv.end,
        levelIdx + 1,
        inPre || kind === 'pre',
        `${keyPrefix}${kind}-in${i}-`
      );
      if (kind === 'blockquote') {
        out.push(
          <blockquote
            key={`${keyPrefix}bq-${i}`}
            className="my-1 block border-l-2 border-sky-400/75 bg-sky-500/10 py-1 pl-2.5 pr-2 rounded-r-lg text-[#E2E8F0]"
          >
            {inner}
          </blockquote>
        );
      } else if (kind === 'pre') {
        out.push(
          <pre
            key={`${keyPrefix}pre-${i}`}
            className="my-1 block overflow-x-auto rounded-lg bg-black/35 p-2 font-mono text-[0.88em] text-[#E0F2FE]"
          >
            {inner}
          </pre>
        );
      } else {
        out.push(
          <SpoilerSpan
            key={`${keyPrefix}sp-${i}`}
            spoilerId={iv.spoilerId ?? i}
            disableInteractive={options.disableInteractive}
          >
            {inner}
          </SpoilerSpan>
        );
      }
      cursor = iv.end;
    }

    if (cursor < rangeEnd) {
      out.push(
        <React.Fragment key={`${keyPrefix}${kind}-tail`}>
          {renderRange(cursor, rangeEnd, levelIdx + 1, inPre, `${keyPrefix}${kind}-t-`)}
        </React.Fragment>
      );
    }
    return out;
  };

  const rendered = renderRange(0, text.length, 0, false, '');
  if (hasSpoilers) {
    return <SpoilerGroupProvider>{rendered}</SpoilerGroupProvider>;
  }
  return rendered;
}

export const RichTextRenderer: React.FC<RichTextRendererProps> = ({
  text,
  className = '',
  singleLine = false,
  rawMessage,
  entities,
  customEmojiEntities,
  emojiSize,
  animateCustomEmoji,
  onOpenCustomEmoji,
  onOpenUsername,
  onOpenPhone,
  onHashtagClick,
  onBotCommandClick,
  onLinkLongPress,
  disableInteractive,
}) => {
  const hasBlockContainer = React.useMemo(() => {
    if (!text || singleLine) return false;
    const list = getEntitiesList(rawMessage, entities);
    return list.some((ent) => {
      if (!ent || typeof ent !== 'object') return false;
      const cn = (ent as {className?: string}).className;
      return (
        ent instanceof Api.MessageEntityBlockquote ||
        ent instanceof Api.MessageEntityPre ||
        cn === 'MessageEntityBlockquote' ||
        cn === 'MessageEntityPre'
      );
    });
  }, [text, rawMessage, entities, singleLine]);

  if (!text) return null;

  const wrapClass = singleLine
    ? 'whitespace-nowrap'
    : 'whitespace-pre-wrap break-words';

  // Jumbo Telegram-style rendering when message is solely 1..3 standard emojis
  if (!singleLine && !disableInteractive && text.length <= 36) {
    const spans = extractEntitySpans(rawMessage, entities, customEmojiEntities);
    if (spans.length === 0) {
      const {isOnly, count} = checkOnlyEmojis(text);
      if (isOnly) {
        const jumboSize = count === 1 ? '48px' : count === 2 ? '36px' : '30px';
        return (
          <span className={`inline-flex flex-wrap items-center gap-1 leading-none py-0.5 ${className}`.trim()}>
            {renderTextWithTgEmoji(text.trim(), 'jumbo-', jumboSize)}
          </span>
        );
      }
    }
  }

  const content = wrapRichText(text, {
    rawMessage,
    entities,
    customEmojiEntities,
    emojiSize,
    animateCustomEmoji,
    onOpenCustomEmoji,
    onOpenUsername,
    onOpenPhone,
    onHashtagClick,
    onBotCommandClick,
    onLinkLongPress,
    disableInteractive,
  });

  if (hasBlockContainer) {
    return <div className={`${wrapClass} ${className}`.trim()}>{content}</div>;
  }
  return <span className={`${wrapClass} ${className}`.trim()}>{content}</span>;
};
