import {useEffect, useState} from 'react';

const SNOW_STORAGE_KEY = 'luna_snow_enabled';
const listeners = new Set<(enabled: boolean) => void>();

export function loadSnowEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(SNOW_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function applySnowEnabled(enabled: boolean): void {
  if (typeof document === 'undefined') return;
  if (enabled) {
    document.documentElement.removeAttribute('data-snow');
  } else {
    document.documentElement.setAttribute('data-snow', 'off');
  }
}

export function saveSnowEnabled(enabled: boolean): boolean {
  try {
    window.localStorage.setItem(SNOW_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage quota / privacy mode failures
  }
  applySnowEnabled(enabled);
  for (const listener of listeners) {
    listener(enabled);
  }
  return enabled;
}

export function toggleSnowEnabled(): boolean {
  return saveSnowEnabled(!loadSnowEnabled());
}

export function useSnowEnabled(): [boolean, (next: boolean) => void, () => boolean] {
  const [enabled, setEnabled] = useState<boolean>(() => loadSnowEnabled());

  useEffect(() => {
    const handleLocal = (next: boolean) => setEnabled(next);
    listeners.add(handleLocal);

    const handleStorage = (e: StorageEvent) => {
      if (e.key === SNOW_STORAGE_KEY) {
        const next = loadSnowEnabled();
        applySnowEnabled(next);
        setEnabled(next);
      }
    };
    window.addEventListener('storage', handleStorage);

    return () => {
      listeners.delete(handleLocal);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  return [enabled, saveSnowEnabled, toggleSnowEnabled];
}
