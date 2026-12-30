import {Capacitor} from '@capacitor/core';
import {LocalNotifications} from '@capacitor/local-notifications';

export type PermissionOutcome =
  | 'granted'
  | 'denied'
  | 'permanently_denied'
  | 'unavailable';

interface NativeLunaPermissionsBridge {
  isAvailable?: () => boolean;
  requestStartupPermissions?: () => void;
  requestMediaPermissions?: (needVideo: boolean, needAudio: boolean) => void;
  requestLocationPermissions?: () => void;
  openAppSettings?: () => void;
}

interface MediaPermEventDetail {
  granted?: boolean;
  permanentlyDenied?: boolean;
  denied?: string[];
}

declare global {
  interface Window {
    LunaPermissions?: NativeLunaPermissionsBridge;
  }
}

const STARTUP_PERMS_KEY = 'tg_sys_perms_asked_v2';

export function isNativePermissionsBridgeAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.LunaPermissions?.requestMediaPermissions)
  );
}

/**
 * Automatically requests contacts, notifications, and media/files permissions
 * once right after the user signs in (or restores an existing session).
 * Camera & microphone are requested directly when starting a round video or voice note
 * (just like official Telegram), avoiding an unnecessary camera flash on launch.
 */
export async function requestSystemPermissionsAfterLogin(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if (localStorage.getItem(STARTUP_PERMS_KEY) === '1') return;
    localStorage.setItem(STARTUP_PERMS_KEY, '1');
  } catch {
    // ignore storage errors
  }

  // 1. Native Android APK bridge: single ActivityResultContracts.RequestMultiplePermissions() dialog
  if (window.LunaPermissions?.requestStartupPermissions) {
    try {
      window.LunaPermissions.requestStartupPermissions();
    } catch {
      // fall through to Capacitor JS plugins
    }
    return;
  }

  // 2. Capacitor native fallback (if bridge is unavailable)
  if (Capacitor.isNativePlatform()) {
    try {
      await LocalNotifications.requestPermissions();
    } catch {
      // ignore
    }
    try {
      const cap = (window as unknown as {
        Capacitor?: {
          Plugins?: {
            Contacts?: {requestPermissions?: () => Promise<unknown>};
            Filesystem?: {requestPermissions?: () => Promise<unknown>};
          };
        };
      }).Capacitor;
      if (cap?.Plugins?.Contacts?.requestPermissions) {
        await cap.Plugins.Contacts.requestPermissions();
      }
      if (cap?.Plugins?.Filesystem?.requestPermissions) {
        await cap.Plugins.Filesystem.requestPermissions();
      }
    } catch {
      // ignore
    }
    return;
  }

  // 3. Regular web browser: ask Notification permission safely if still default
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
    try {
      await Notification.requestPermission();
    } catch {
      // Some browsers require a gesture; ignore silently
    }
  }
}

/**
 * On Android APK with our native LunaPermissions bridge, triggers Android's real
 * runtime permission dialog (ActivityResultContracts.RequestMultiplePermissions)
 * before calling navigator.mediaDevices.getUserMedia().
 * In browsers (or without the bridge), returns 'granted' immediately so the caller
 * invokes getUserMedia() synchronously within the user gesture context.
 */
export async function ensureMediaPermissions(opts: {
  video: boolean;
  audio: boolean;
}): Promise<PermissionOutcome> {
  if (typeof window === 'undefined') return 'unavailable';
  const bridge = window.LunaPermissions;
  if (!bridge?.requestMediaPermissions) {
    return 'granted';
  }

  return await new Promise<PermissionOutcome>((resolve) => {
    let settled = false;
    const finish = (outcome: PermissionOutcome) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('luna-media-perm-result', onResult);
      window.clearTimeout(timer);
      resolve(outcome);
    };

    const onResult = (ev: Event) => {
      const detail = (ev as CustomEvent<MediaPermEventDetail>).detail;
      if (detail?.granted) {
        finish('granted');
      } else if (detail?.permanentlyDenied) {
        finish('permanently_denied');
      } else {
        finish('denied');
      }
    };

    // Safety timeout in case the OS dialog is dismissed abnormally
    const timer = window.setTimeout(() => finish('denied'), 60_000);
    window.addEventListener('luna-media-perm-result', onResult);

    try {
      bridge.requestMediaPermissions?.(Boolean(opts.video), Boolean(opts.audio));
    } catch {
      finish('denied');
    }
  });
}

export interface ClassifiedMediaError {
  kind: 'denied' | 'permanently_denied' | 'insecure' | 'not_found' | 'busy' | 'unavailable';
  message: string;
}

export function classifyMediaError(
  err: unknown,
  scope: 'camera' | 'microphone' | 'both'
): ClassifiedMediaError {
  const targetLabel =
    scope === 'both'
      ? 'камере и микрофону'
      : scope === 'camera'
        ? 'камере'
        : 'микрофону';

  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return {
      kind: 'insecure',
      message: `Браузер блокирует доступ к ${targetLabel} без HTTPS. Откройте приложение по защищённому адресу https:// или на localhost.`,
    };
  }

  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as {name?: unknown}).name)
      : '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return {
      kind: 'denied',
      message: `Нет доступа к ${targetLabel}. Разрешите доступ в окне браузера или в настройках приложения.`,
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      kind: 'not_found',
      message:
        scope === 'microphone'
          ? 'Микрофон не найден на этом устройстве.'
          : 'Камера или микрофон не найдены на этом устройстве.',
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      kind: 'busy',
      message:
        scope === 'microphone'
          ? 'Микрофон сейчас занят другим приложением.'
          : 'Камера или микрофон сейчас заняты другим приложением.',
    };
  }
  return {
    kind: 'unavailable',
    message: `Не удалось получить доступ к ${targetLabel}. Проверьте разрешения и повторите попытку.`,
  };
}

/**
 * Opens Android Application Details Settings for this exact package when running inside APK.
 * Returns true if native settings screen was opened, false in a regular browser.
 */
export function openAppPermissionSettings(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.LunaPermissions?.openAppSettings) {
    try {
      window.LunaPermissions.openAppSettings();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function getBrowserPermissionHint(
  scope: 'camera' | 'microphone' | 'both'
): string {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Нужен HTTPS-адрес: браузер не показывает запрос разрешений по обычному http://.';
  }
  const what =
    scope === 'both'
      ? 'камеру и микрофон'
      : scope === 'camera'
        ? 'камеру'
        : 'микрофон';
  return `Нажмите на значок замка в адресной строке браузера → Разрешения → включите ${what}.`;
}

/**
 * Requests Android runtime location permissions (ACCESS_FINE_LOCATION / ACCESS_COARSE_LOCATION)
 * via LunaPermissions bridge when available. On web returns 'granted' so the browser triggers
 * its native geolocation prompt directly.
 */
export async function ensureLocationPermission(): Promise<PermissionOutcome> {
  if (typeof window === 'undefined') return 'unavailable';
  const bridge = window.LunaPermissions;
  if (!bridge?.requestLocationPermissions) {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return 'unavailable';
    }
    return 'granted';
  }

  return await new Promise<PermissionOutcome>((resolve) => {
    let settled = false;
    const finish = (outcome: PermissionOutcome) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('luna-location-perm-result', onResult);
      window.clearTimeout(timer);
      resolve(outcome);
    };

    const onResult = (ev: Event) => {
      const detail = (ev as CustomEvent<MediaPermEventDetail>).detail;
      if (detail?.granted) {
        finish('granted');
      } else if (detail?.permanentlyDenied) {
        finish('permanently_denied');
      } else {
        finish('denied');
      }
    };

    const timer = window.setTimeout(() => finish('denied'), 60_000);
    window.addEventListener('luna-location-perm-result', onResult);

    try {
      bridge.requestLocationPermissions?.();
    } catch {
      finish('denied');
    }
  });
}

export function classifyGeolocationError(err: GeolocationPositionError | null): {
  denied: boolean;
  message: string;
} {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return {
      denied: true,
      message: 'Браузер блокирует геолокацию без HTTPS. Откройте приложение по https:// или на localhost.',
    };
  }
  if (!err) {
    return {denied: false, message: 'Не удалось определить текущую геопозицию.'};
  }
  if (err.code === 1) {
    return {
      denied: true,
      message: 'Нет доступа к геолокации. Разрешите доступ к местоположению в настройках.',
    };
  }
  if (err.code === 3) {
    return {
      denied: false,
      message: 'Время ожидания GPS истекло. Убедитесь, что геолокация включена, и попробуйте ещё раз.',
    };
  }
  return {
    denied: false,
    message: 'Не удалось определить геопозицию. Проверьте, что службы геолокации (GPS) включены.',
  };
}
