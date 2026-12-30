export type DiffPartKind = 'same' | 'added' | 'removed';

export interface DiffPart {
  kind: DiffPartKind;
  value: string;
}

const MAX_DIFF_TOKENS = 240;

function tokenize(text: string): string[] {
  if (!text) return [];
  // Keep whitespace tokens so reconstructed strings match original formatting
  return text.split(/(\s+)/).filter((t) => t.length > 0);
}

/**
 * Computes a lightweight word-level diff between previous and next message text.
 * Falls back cleanly to removed+added for very large messages to stay fast on mobile.
 */
export function computeWordDiff(prevText: string, nextText: string): DiffPart[] {
  if (prevText === nextText) {
    return prevText ? [{kind: 'same', value: prevText}] : [];
  }
  if (!prevText) {
    return nextText ? [{kind: 'added', value: nextText}] : [];
  }
  if (!nextText) {
    return [{kind: 'removed', value: prevText}];
  }

  const a = tokenize(prevText);
  const b = tokenize(nextText);

  if (a.length > MAX_DIFF_TOKENS || b.length > MAX_DIFF_TOKENS) {
    return [
      {kind: 'removed', value: prevText},
      {kind: 'same', value: ' '},
      {kind: 'added', value: nextText},
    ];
  }

  const n = a.length;
  const m = b.length;
  const dp: Uint16Array[] = Array.from(
    {length: n + 1},
    () => new Uint16Array(m + 1)
  );

  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        const down = dp[i + 1][j];
        const right = dp[i][j + 1];
        dp[i][j] = down >= right ? down : right;
      }
    }
  }

  const raw: DiffPart[] = [];
  let i = 0;
  let j = 0;

  while (i < n && j < m) {
    if (a[i] === b[j]) {
      raw.push({kind: 'same', value: a[i]});
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({kind: 'removed', value: a[i]});
      i += 1;
    } else {
      raw.push({kind: 'added', value: b[j]});
      j += 1;
    }
  }

  while (i < n) {
    raw.push({kind: 'removed', value: a[i]});
    i += 1;
  }
  while (j < m) {
    raw.push({kind: 'added', value: b[j]});
    j += 1;
  }

  // Merge adjacent tokens of the same kind for cleaner DOM output
  const merged: DiffPart[] = [];
  for (const part of raw) {
    const last = merged[merged.length - 1];
    if (last && last.kind === part.kind) {
      last.value += part.value;
    } else {
      merged.push({...part});
    }
  }

  return merged;
}
