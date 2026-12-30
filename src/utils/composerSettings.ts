export const COMPOSER_BOTTOM_OFFSET_STORAGE_KEY = 'luna_composer_bottom_offset';
export const DEFAULT_COMPOSER_BOTTOM_OFFSET = 14;
export const MIN_COMPOSER_BOTTOM_OFFSET = 0;
export const MAX_COMPOSER_BOTTOM_OFFSET = 32;

export function clampComposerBottomOffset(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_COMPOSER_BOTTOM_OFFSET;
  return Math.max(
    MIN_COMPOSER_BOTTOM_OFFSET,
    Math.min(MAX_COMPOSER_BOTTOM_OFFSET, Math.round(value))
  );
}

export function loadComposerBottomOffset(): number {
  if (typeof window === 'undefined') return DEFAULT_COMPOSER_BOTTOM_OFFSET;
  try {
    const raw = window.localStorage.getItem(COMPOSER_BOTTOM_OFFSET_STORAGE_KEY);
    if (raw !== null && raw !== '') {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) {
        return clampComposerBottomOffset(parsed);
      }
    }
  } catch {
    // ignore storage access errors
  }
  return DEFAULT_COMPOSER_BOTTOM_OFFSET;
}

export function applyComposerBottomOffset(offset: number): void {
  if (typeof document === 'undefined') return;
  const clamped = clampComposerBottomOffset(offset);
  document.documentElement.style.setProperty('--luna-composer-bottom-offset', `${clamped}px`);
}

export function saveComposerBottomOffset(offset: number): number {
  const clamped = clampComposerBottomOffset(offset);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(COMPOSER_BOTTOM_OFFSET_STORAGE_KEY, String(clamped));
    } catch {
      // ignore storage access errors
    }
  }
  applyComposerBottomOffset(clamped);
  return clamped;
}
