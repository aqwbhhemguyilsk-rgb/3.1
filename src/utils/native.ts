
import {Capacitor} from '@capacitor/core';
import {App as CapApp} from '@capacitor/app';
import {Browser} from '@capacitor/browser';
import {
  isTelegramInternalUrl,
  tryOpenTelegramLinkGlobally,
} from '../services/telegramLinkRouter';
import {Directory, Filesystem} from '@capacitor/filesystem';
import {Haptics, ImpactStyle} from '@capacitor/haptics';
import {Keyboard, KeyboardResize} from '@capacitor/keyboard';
import {LocalNotifications} from '@capacitor/local-notifications';
import {Share} from '@capacitor/share';
import {StatusBar, Style} from '@capacitor/status-bar';
import type {AppTheme} from '../types/telegram';

export interface SaveFileResult {
  ok: boolean;
  message: string;
}

export type HapticType = 'light' | 'medium' | 'heavy' | 'selection';

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function syncStatusBarTheme(theme: AppTheme): void {
  const statusBg =
    theme === 'black-optimized'
      ? '#000000'
      : theme === 'chocolate'
        ? '#120804'
        : '#020203';
  const navBg =
    theme === 'black-optimized'
      ? '#000000'
      : theme === 'chocolate'
        ? '#160a05'
        : '#050507';

  if (typeof window !== 'undefined') {
    const lunaTheme = (
      window as unknown as {
        LunaTheme?: {
          setSystemBars?: (statusColor: string, navColor: string, isLightBars: boolean) => void;
        };
      }
    ).LunaTheme;
    try {
      lunaTheme?.setSystemBars?.(statusBg, navBg, false);
    } catch {
      // ignore bridge errors
    }
  }

  if (!Capacitor.isNativePlatform()) return;
  StatusBar.setStyle({style: Style.Dark}).catch(() => {});
  if (isNativeAndroid()) {
    StatusBar.setBackgroundColor({color: statusBg}).catch(() => {});
    StatusBar.setOverlaysWebView({overlay: false}).catch(() => {});
  }
}

let nativeInitialized = false;

/**
 * Initializes native platform classes and Capacitor plugins (StatusBar, Keyboard).
 * Safe no-op in regular desktop/mobile browsers.
 */
export function initNativePlatform(): void {
  if (nativeInitialized || typeof document === 'undefined') return;
  nativeInitialized = true;

  const root = document.documentElement;
  if (Capacitor.isNativePlatform()) {
    root.classList.add('is-native-apk');
    root.classList.add('is-android-apk');
  }

  if (!Capacitor.isNativePlatform()) return;

  StatusBar.setStyle({style: Style.Dark}).catch(() => {});
  if (isNativeAndroid()) {
    StatusBar.setBackgroundColor({color: '#050507'}).catch(() => {});
    StatusBar.setOverlaysWebView({overlay: false}).catch(() => {});
  }

  Keyboard.setResizeMode({mode: KeyboardResize.Native}).catch(() => {});
  Keyboard.setScroll({isDisabled: false}).catch(() => {});
  void initLocalNotifications();
}

// ==================== GLOBAL MUTE & NOTIFICATIONS ====================

export const GLOBAL_MUTE_STORAGE_KEY = 'luna_global_mute_until';
export const NOTIFICATION_CHANNEL_ID = 'luna_messages';
export const MUTE_FOREVER_VALUE = Number.MAX_SAFE_INTEGER;

export function getGlobalMuteUntil(): number {
  if (typeof localStorage === 'undefined') return 0;
  try {
    const raw = Number(localStorage.getItem(GLOBAL_MUTE_STORAGE_KEY) || 0);
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch {
    return 0;
  }
}

export function isGlobalMuted(now = Date.now()): boolean {
  return now < getGlobalMuteUntil();
}

export function setGlobalMuteUntil(untilMs: number): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (untilMs > 0) {
      localStorage.setItem(GLOBAL_MUTE_STORAGE_KEY, String(untilMs));
    } else {
      localStorage.removeItem(GLOBAL_MUTE_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota/privacy errors
  }
}

export function formatMuteRemaining(untilMs: number, now = Date.now()): string {
  if (untilMs >= MUTE_FOREVER_VALUE - 1000) return '∞';
  const remainingMs = Math.max(0, untilMs - now);
  if (remainingMs <= 0) return '';
  const totalMinutes = Math.ceil(remainingMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours}ч ${minutes}м`;
  if (hours > 0) return `${hours}ч`;
  return `${Math.max(1, minutes)}м`;
}

let notificationsInitialized = false;
let webNotificationClickHandler: ((chatId: string) => void) | null = null;

/**
 * Requests notification permission and creates the Android high-importance
 * notification channel when running inside a native Capacitor APK.
 */
export async function initLocalNotifications(): Promise<void> {
  if (notificationsInitialized || !Capacitor.isNativePlatform()) return;
  notificationsInitialized = true;

  try {
    await LocalNotifications.requestPermissions();
  } catch {
    // ignore permission request errors
  }

  if (isNativeAndroid()) {
    try {
      await LocalNotifications.createChannel({
        id: NOTIFICATION_CHANNEL_ID,
        name: 'Сообщения Луна',
        description: 'Уведомления о новых входящих сообщениях',
        importance: 4,
        // Omit `sound` so Android 8+ uses the system default notification sound
        // (Capacitor treats `sound: 'default'` as a res/raw/default resource lookup).
        vibration: true,
      });
    } catch {
      // ignore channel creation errors
    }
  }
}

/**
 * Requests browser Notification permission when triggered by a user gesture.
 */
export async function requestWebNotificationPermission(): Promise<void> {
  if (Capacitor.isNativePlatform() || typeof Notification === 'undefined') return;
  if (Notification.permission === 'default') {
    try {
      await Notification.requestPermission();
    } catch {
      // ignore
    }
  }
}

/**
 * Subscribes to notification taps (Android shade via Capacitor and web desktop).
 * Returns an unsubscribe cleanup function.
 */
export function onNotificationTap(listener: (chatId: string) => void): () => void {
  if (!Capacitor.isNativePlatform()) {
    webNotificationClickHandler = listener;
    return () => {
      if (webNotificationClickHandler === listener) {
        webNotificationClickHandler = null;
      }
    };
  }

  let disposed = false;
  let listenerHandle: {remove: () => Promise<void>} | null = null;

  LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
    const extra = action.notification?.extra as {chatId?: unknown} | undefined;
    const rawChatId = extra?.chatId;
    const chatId =
      typeof rawChatId === 'string'
        ? rawChatId
        : typeof rawChatId === 'number'
          ? String(rawChatId)
          : '';
    if (chatId) {
      listener(chatId);
    }
  })
    .then((handle) => {
      if (disposed) {
        handle.remove().catch(() => {});
      } else {
        listenerHandle = handle;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    listenerHandle?.remove().catch(() => {});
    listenerHandle = null;
  };
}

function buildNotificationId(chatId: string, msgId: number): number {
  const input = `${chatId}:${msgId}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positive = Math.abs(hash | 0);
  return positive === 0 ? 1 : positive;
}

export interface IncomingNotificationPayload {
  chatId: string;
  msgId: number;
  title: string;
  body: string;
}

/**
 * Sends a real system notification on Android APK (@capacitor/local-notifications)
 * or a browser Notification on desktop web. Respects global mute state.
 */
export async function sendIncomingMessageNotification(
  payload: IncomingNotificationPayload
): Promise<void> {
  if (isGlobalMuted()) return;

  const {chatId, msgId, title, body} = payload;
  const safeTitle = title.trim() || 'Луна';
  const safeBody = body.trim() || 'Новое сообщение';

  if (Capacitor.isNativePlatform()) {
    try {
      const perms = await LocalNotifications.checkPermissions();
      if (perms.display !== 'granted') return;
      await LocalNotifications.schedule({
        notifications: [
          {
            id: buildNotificationId(chatId, msgId),
            title: safeTitle,
            body: safeBody,
            channelId: NOTIFICATION_CHANNEL_ID,
            autoCancel: true,
            extra: {chatId: chatId.toString()},
          },
        ],
      });
    } catch {
      // ignore scheduling errors
    }
    return;
  }

  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      const notification = new Notification(safeTitle, {
        body: safeBody,
        tag: `luna-${chatId}`,
      });
      notification.onclick = () => {
        try {
          window.focus();
          notification.close();
        } catch {
          // ignore
        }
        webNotificationClickHandler?.(chatId.toString());
      };
    } catch {
      // ignore Notification API errors
    }
  }
}

// ==================== HAPTIC FEEDBACK ====================

function vibrateFallback(ms: number): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(ms);
    } catch {
      // ignore unsupported vibration errors
    }
  }
}

/**
 * Unified haptic feedback helper using @capacitor/haptics in native APK
 * with safe fallback to navigator.vibrate in browsers.
 */
export function triggerHaptic(type: HapticType = 'light'): void {
  try {
    const raw = window.localStorage.getItem('luna_client_customization_v1');
    if (raw) {
      const parsed = JSON.parse(raw) as {hapticsEnabled?: boolean};
      if (parsed.hapticsEnabled === false) return;
    }
  } catch {
    // ignore storage errors
  }
  const fallbackMs =
    type === 'heavy' ? 26 : type === 'medium' ? 18 : type === 'selection' ? 10 : 12;

  if (!Capacitor.isNativePlatform()) {
    vibrateFallback(fallbackMs);
    return;
  }

  try {
    if (type === 'selection') {
      Haptics.selectionChanged().catch(() => vibrateFallback(15));
      return;
    }
    const style =
      type === 'heavy'
        ? ImpactStyle.Heavy
        : type === 'medium'
          ? ImpactStyle.Medium
          : ImpactStyle.Light;
    Haptics.impact({style}).catch(() => vibrateFallback(fallbackMs));
  } catch {
    vibrateFallback(fallbackMs);
  }
}

export function hapticImpactLight(): void {
  triggerHaptic('light');
}

export function hapticImpactMedium(): void {
  triggerHaptic('medium');
}

export function hapticSelection(): void {
  triggerHaptic('selection');
}

// ==================== EXTERNAL LINKS ====================

export function openExternalLink(url: string): void {
  const trimmed = url.trim();
  if (!trimmed) return;
  if (isTelegramInternalUrl(trimmed) && tryOpenTelegramLinkGlobally(trimmed)) {
    return;
  }
  if (!/^(https?:\/\/|tg:\/\/)/i.test(trimmed)) return;

  if (Capacitor.isNativePlatform() && /^https?:\/\//i.test(trimmed)) {
    Browser.open({url: trimmed}).catch(() => {
      const a = document.createElement('a');
      a.href = trimmed;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    });
    return;
  }

  const a = document.createElement('a');
  a.href = trimmed;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  const value = String(text ?? '');
  if (!value) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fallback below for Android WebView / sandboxed iframes
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, value.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

// ==================== FILE SAVING ====================

function sanitizeFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() || `file_${Date.now()}`;
  const cleaned = base.replace(/[<>:"|?*\x00-\x1f]/g, '_').trim();
  return cleaned || `file_${Date.now()}`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Saves a Blob universally:
 * - Browser: classic <a download> via Object URL
 * - Android/iOS APK (Capacitor): writes to Documents/Telegraphff via @capacitor/filesystem,
 *   falling back to Cache + @capacitor/share sheet if scoped storage blocks direct write.
 */
export async function saveBlobUniversal(
  blob: Blob,
  fileName: string
): Promise<SaveFileResult> {
  const safeName = sanitizeFileName(fileName);

  if (!Capacitor.isNativePlatform()) {
    try {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = safeName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      return {ok: true, message: 'Скачивание началось'};
    } catch {
      return {ok: false, message: 'Не удалось скачать файл'};
    }
  }

  let base64: string;
  try {
    base64 = await blobToBase64(blob);
  } catch {
    return {ok: false, message: 'Не удалось подготовить файл'};
  }

  try {
    await Filesystem.writeFile({
      path: `Telegraphff/${safeName}`,
      data: base64,
      directory: Directory.Documents,
      recursive: true,
    });
    return {ok: true, message: `Сохранено: ${safeName}`};
  } catch {
    // Fallback to Cache + native Share sheet (works on all Android API levels without storage permission)
    try {
      const cached = await Filesystem.writeFile({
        path: safeName,
        data: base64,
        directory: Directory.Cache,
        recursive: true,
      });
      await Share.share({
        title: safeName,
        url: cached.uri,
        dialogTitle: 'Сохранить или отправить файл',
      });
      return {ok: true, message: 'Сохранено'};
    } catch {
      return {ok: false, message: 'Не удалось сохранить файл'};
    }
  }
}

// ==================== ANDROID BACK BUTTON STACK ====================

type BackHandler = () => boolean;

const backStack: BackHandler[] = [];
let backListenerBound = false;

function ensureBackListener(): void {
  if (backListenerBound || !Capacitor.isNativePlatform()) return;
  backListenerBound = true;
  CapApp.addListener('backButton', () => {
    for (let i = backStack.length - 1; i >= 0; i--) {
      try {
        if (backStack[i]()) {
          return;
        }
      } catch {
        // ignore faulty handler and continue down stack
      }
    }
    CapApp.minimizeApp().catch(() => {});
  });
}

/**
 * Registers a LIFO hardware back-button handler on native Android.
 * Return `true` from handler to consume the back press, or `false` to pass it down.
 */
export function pushBackHandler(handler: BackHandler): () => void {
  ensureBackListener();
  backStack.push(handler);
  return () => {
    const idx = backStack.lastIndexOf(handler);
    if (idx !== -1) {
      backStack.splice(idx, 1);
    }
  };
}

// ==================== DEEP LINKS (INTENT.ACTION_VIEW) ====================

let lastHandledLaunchUrl: string | null = null;

/**
 * Subscribes to incoming deep links (t.me / tg://) from Android Intent.ACTION_VIEW
 * via Capacitor @capacitor/app (`appUrlOpen` + initial `getLaunchUrl`) as well as
 * `luna-deep-link` window events. Safe in regular browsers.
 */
export function onDeepLinkOpen(listener: (url: string) => void): () => void {
  const onWindowEvent = (event: Event) => {
    const detail = (event as CustomEvent<{url?: unknown}>).detail;
    const raw = typeof detail?.url === 'string' ? detail.url.trim() : '';
    if (raw) {
      listener(raw);
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('luna-deep-link', onWindowEvent);
  }

  if (!Capacitor.isNativePlatform()) {
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('luna-deep-link', onWindowEvent);
      }
    };
  }

  let disposed = false;
  let listenerHandle: {remove: () => Promise<void>} | null = null;

  CapApp.addListener('appUrlOpen', (event) => {
    const url = typeof event?.url === 'string' ? event.url.trim() : '';
    if (url && !disposed) {
      listener(url);
    }
  })
    .then((handle) => {
      if (disposed) {
        handle.remove().catch(() => {});
      } else {
        listenerHandle = handle;
      }
    })
    .catch(() => {});

  CapApp.getLaunchUrl()
    .then((res) => {
      const url = typeof res?.url === 'string' ? res.url.trim() : '';
      if (url && !disposed && url !== lastHandledLaunchUrl) {
        lastHandledLaunchUrl = url;
        listener(url);
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('luna-deep-link', onWindowEvent);
    }
    listenerHandle?.remove().catch(() => {});
    listenerHandle = null;
  };
}
