import {useSyncExternalStore} from 'react';

const LUNA_SETTINGS_KEY = 'luna_client_settings_v1';

function readInitialShowSeconds(): boolean {
  try {
    const raw = localStorage.getItem(LUNA_SETTINGS_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as {showTimeSeconds?: unknown};
    return Boolean(parsed?.showTimeSeconds);
  } catch {
    return false;
  }
}

let showTimeSeconds = readInitialShowSeconds();
const listeners = new Set<() => void>();

export function getShowTimeSeconds(): boolean {
  return showTimeSeconds;
}

export function setShowTimeSeconds(next: boolean): void {
  const normalized = Boolean(next);
  if (showTimeSeconds === normalized) return;
  showTimeSeconds = normalized;
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeShowTimeSeconds(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useShowTimeSeconds(): boolean {
  return useSyncExternalStore(
    subscribeShowTimeSeconds,
    getShowTimeSeconds,
    () => false
  );
}

export function formatTimeWithPref(
  dateOrUnixSec: Date | number,
  withSeconds: boolean = showTimeSeconds,
  locale: string = 'ru-RU'
): string {
  const date =
    dateOrUnixSec instanceof Date
      ? dateOrUnixSec
      : new Date(dateOrUnixSec * 1000);
  const options: Intl.DateTimeFormatOptions = withSeconds
    ? {hour: '2-digit', minute: '2-digit', second: '2-digit'}
    : {hour: '2-digit', minute: '2-digit'};
  return date.toLocaleTimeString(locale, options);
}

export function formatDateTimeWithPref(
  unixSec: number,
  baseOptions: Intl.DateTimeFormatOptions,
  withSeconds: boolean = showTimeSeconds,
  locale: string = 'ru-RU'
): string {
  const options: Intl.DateTimeFormatOptions = withSeconds
    ? {...baseOptions, second: '2-digit'}
    : baseOptions;
  return new Date(unixSec * 1000).toLocaleString(locale, options);
}

/**
 * Formats view counts and reaction counts in compact Telegram style (e.g. 950, 1.2K, 12K, 1.4M).
 */
export function formatCompactCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '0';
  if (count < 1000) return String(Math.floor(count));
  if (count < 10_000) {
    const val = (count / 1000).toFixed(1).replace(/\.0$/, '');
    return `${val}K`;
  }
  if (count < 1_000_000) {
    return `${Math.floor(count / 1000)}K`;
  }
  if (count < 10_000_000) {
    const val = (count / 1_000_000).toFixed(1).replace(/\.0$/, '');
    return `${val}M`;
  }
  return `${Math.floor(count / 1_000_000)}M`;
}

