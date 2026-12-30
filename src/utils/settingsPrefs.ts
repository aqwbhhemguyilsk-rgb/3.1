export interface NotificationPrefs {
  privateChats: boolean;
  groups: boolean;
  channels: boolean;
  showPreview: boolean;
  soundEnabled: boolean;
  badgeEnabled: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  privateChats: true,
  groups: true,
  channels: false,
  showPreview: true,
  soundEnabled: true,
  badgeEnabled: true,
};

export interface StickerEmojiPrefs {
  largeEmoji: boolean;
  autoplayAnimated: boolean;
  suggestByEmoji: boolean;
  loopStickers: boolean;
}

export const DEFAULT_STICKER_EMOJI_PREFS: StickerEmojiPrefs = {
  largeEmoji: true,
  autoplayAnimated: true,
  suggestByEmoji: true,
  loopStickers: true,
};

export interface MediaDevicesPrefs {
  audioInputId: string;
  audioOutputId: string;
  videoInputId: string;
}

export const DEFAULT_MEDIA_DEVICES_PREFS: MediaDevicesPrefs = {
  audioInputId: '',
  audioOutputId: '',
  videoInputId: '',
};

const NOTIFICATION_KEY = 'luna_notification_prefs_v1';
const STICKER_KEY = 'luna_sticker_emoji_prefs_v1';
const DEVICES_KEY = 'luna_media_devices_prefs_v1';

function readJson<T>(key: string, fallback: T): T {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<T>;
    if (!parsed || typeof parsed !== 'object') return fallback;
    return {...fallback, ...parsed};
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}

export function loadNotificationPrefs(): NotificationPrefs {
  return readJson(NOTIFICATION_KEY, DEFAULT_NOTIFICATION_PREFS);
}

export function saveNotificationPrefs(next: NotificationPrefs): void {
  writeJson(NOTIFICATION_KEY, next);
}

export function loadStickerEmojiPrefs(): StickerEmojiPrefs {
  return readJson(STICKER_KEY, DEFAULT_STICKER_EMOJI_PREFS);
}

const stickerPrefsListeners = new Set<(prefs: StickerEmojiPrefs) => void>();

export function subscribeStickerEmojiPrefs(
  listener: (prefs: StickerEmojiPrefs) => void
): () => void {
  stickerPrefsListeners.add(listener);
  return () => {
    stickerPrefsListeners.delete(listener);
  };
}

export function saveStickerEmojiPrefs(next: StickerEmojiPrefs): void {
  writeJson(STICKER_KEY, next);
  for (const listener of stickerPrefsListeners) {
    try {
      listener(next);
    } catch {
      // ignore listener errors
    }
  }
}

export function loadMediaDevicesPrefs(): MediaDevicesPrefs {
  return readJson(DEVICES_KEY, DEFAULT_MEDIA_DEVICES_PREFS);
}

export function saveMediaDevicesPrefs(next: MediaDevicesPrefs): void {
  writeJson(DEVICES_KEY, next);
}

/**
 * Plays a gentle synthesized Telegram-like notification chime via Web Audio API.
 * Optionally routes to a chosen speaker device via HTMLAudioElement.setSinkId when supported.
 */
export function playTestNotificationSound(): void {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(659.25, now); // E5
    osc1.frequency.exponentialRampToValueAtTime(880, now + 0.09); // A5
    osc2.frequency.setValueAtTime(1318.5, now); // E6

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.38);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.4);
    osc2.stop(now + 0.4);

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 520);
  } catch {
    // ignore autoplay restriction errors
  }
}
