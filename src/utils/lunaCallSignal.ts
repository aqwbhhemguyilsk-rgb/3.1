export const LUNA_CALL_SIGNAL_PREFIX = '__LUNA_CALL_V1__:';
export const LUNA_CALL_SIGNAL_PREFIX_PLAIN = 'LUNA_CALL_V1:';

const LUNA_CALL_PREFIXES = [
  LUNA_CALL_SIGNAL_PREFIX,
  LUNA_CALL_SIGNAL_PREFIX_PLAIN,
] as const;

export function isLunaCallSignalText(text: string | null | undefined): boolean {
  if (!text) return false;
  const trimmed = text.trimStart();
  for (const prefix of LUNA_CALL_PREFIXES) {
    if (trimmed.startsWith(prefix)) return true;
  }
  return false;
}

export function stripLunaCallSignalPrefix(
  text: string | null | undefined
): string | null {
  if (!text) return null;
  const trimmed = text.trimStart();
  for (const prefix of LUNA_CALL_PREFIXES) {
    if (trimmed.startsWith(prefix)) {
      return trimmed.slice(prefix.length);
    }
  }
  return null;
}
