import type {MessageFormatEntityRef, MessageFormatType} from '../types/telegram';

export const FORMAT_TYPE_LABELS: Record<MessageFormatType, string> = {
  bold: 'Жирный',
  italic: 'Курсив',
  underline: 'Подчёркнутый',
  strikethrough: 'Зачёркнутый',
  code: 'Моноширинный',
  blockquote: 'Цитата',
  spoiler: 'Спойлер',
  textUrl: 'Ссылка',
};

/**
 * Adjusts formatting entity offsets and lengths when draft text changes
 * using common-prefix / common-suffix diffing.
 */
export function shiftFormatEntities(
  prevText: string,
  nextText: string,
  entities: MessageFormatEntityRef[]
): MessageFormatEntityRef[] {
  if (entities.length === 0 || prevText === nextText) return entities;
  if (!nextText) return [];

  let prefix = 0;
  const minLen = Math.min(prevText.length, nextText.length);
  while (prefix < minLen && prevText.charCodeAt(prefix) === nextText.charCodeAt(prefix)) {
    prefix += 1;
  }

  let prevSuffix = prevText.length;
  let nextSuffix = nextText.length;
  while (
    prevSuffix > prefix &&
    nextSuffix > prefix &&
    prevText.charCodeAt(prevSuffix - 1) === nextText.charCodeAt(nextSuffix - 1)
  ) {
    prevSuffix -= 1;
    nextSuffix -= 1;
  }

  const delta = nextText.length - prevText.length;
  const next: MessageFormatEntityRef[] = [];

  for (const ent of entities) {
    const start = ent.offset;
    const end = ent.offset + ent.length;
    if (end <= prefix) {
      next.push(ent);
    } else if (start >= prevSuffix) {
      const shiftedStart = start + delta;
      if (shiftedStart >= 0 && shiftedStart + ent.length <= nextText.length) {
        next.push({...ent, offset: shiftedStart});
      }
    } else {
      // Edit overlapped with this entity: adjust start/end cleanly
      const newStart = start <= prefix ? start : nextSuffix;
      const newEnd = end >= prevSuffix ? end + delta : Math.min(end, nextSuffix);
      const clampedStart = Math.max(0, Math.min(nextText.length, newStart));
      const clampedEnd = Math.max(clampedStart, Math.min(nextText.length, newEnd));
      const newLen = clampedEnd - clampedStart;
      if (newLen > 0) {
        next.push({...ent, offset: clampedStart, length: newLen});
      }
    }
  }

  return next;
}

/**
 * Normalizes entities after leading whitespace trim before sending to Telegram.
 */
export function normalizeFormatEntitiesForSend(
  rawDraft: string,
  entities: MessageFormatEntityRef[]
): MessageFormatEntityRef[] {
  if (entities.length === 0) return [];
  const trimmed = rawDraft.trim();
  if (!trimmed) return [];
  const leadingTrim = rawDraft.length - rawDraft.trimStart().length;
  const result: MessageFormatEntityRef[] = [];

  for (const ent of entities) {
    const rawStart = ent.offset - leadingTrim;
    const rawEnd = rawStart + ent.length;
    const clampedStart = Math.max(0, rawStart);
    const clampedEnd = Math.min(trimmed.length, rawEnd);
    const len = clampedEnd - clampedStart;
    if (len <= 0) continue;
    if (ent.type === 'textUrl' && (!ent.url || !/^(?:https?:\/\/|tg:\/\/)/i.test(ent.url))) {
      continue;
    }
    result.push({
      type: ent.type,
      offset: clampedStart,
      length: len,
      ...(ent.type === 'textUrl' && ent.url ? {url: ent.url} : {}),
    });
  }

  return result.sort((a, b) => a.offset - b.offset || b.length - a.length);
}

export function sanitizeLinkUrl(raw: string): string | null {
  const clean = raw.trim();
  if (!clean) return null;
  if (/^(?:javascript|data|vbscript):/i.test(clean)) return null;
  if (/^(?:https?:\/\/|tg:\/\/)/i.test(clean)) return clean;
  if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:[/?#].*)?$/.test(clean)) {
    return `https://${clean}`;
  }
  return null;
}

export function toggleFormatEntityOnRange(
  entities: MessageFormatEntityRef[],
  type: MessageFormatType,
  start: number,
  end: number,
  url?: string
): MessageFormatEntityRef[] {
  const length = end - start;
  if (length <= 0) return entities;

  const exactIdx = entities.findIndex(
    (e) => e.type === type && e.offset === start && e.length === length
  );
  if (exactIdx !== -1 && type !== 'textUrl') {
    return entities.filter((_, idx) => idx !== exactIdx);
  }
  if (type === 'textUrl') {
    const filtered = entities.filter(
      (e) => !(e.type === 'textUrl' && e.offset === start && e.length === length)
    );
    return [...filtered, {type, offset: start, length, url}];
  }
  return [...entities, {type, offset: start, length}];
}
