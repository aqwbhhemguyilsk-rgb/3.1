import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import {
  APP_VERSION,
  APP_VERSION_CODE,
  GITHUB_REPO,
  UPDATE_APK_NAME,
} from '../config';

declare global {
  interface Window {
    LunaUpdater?: {
      isAvailable: () => boolean;
      getAppVersionName: () => string;
      getAppVersionCode: () => number;
      canInstallPackages: () => boolean;
      openInstallPermissionSettings: () => void;
      installApk: (filePath: string) => void;
      installExternalApk?: (filePath: string) => void;
      downloadAndInstallApk?: (url: string, expectedSize: number) => void;
      cancelDownload?: () => void;
      consumePendingUpdateTrigger?: () => string;
    };
  }
}

export interface PendingUpdateTrigger {
  type: 'deeplink' | 'external-apk';
  state?: 'preparing' | 'ready' | 'error';
  versionName?: string;
  versionCode?: number;
  error?: string;
}

export function consumePendingUpdateTrigger(): PendingUpdateTrigger | null {
  try {
    const raw = window.LunaUpdater?.consumePendingUpdateTrigger?.();
    if (!raw || typeof raw !== 'string') return null;
    const parsed = JSON.parse(raw) as PendingUpdateTrigger;
    if (parsed && (parsed.type === 'deeplink' || parsed.type === 'external-apk')) {
      return parsed;
    }
  } catch {
    // ignore malformed bridge payload
  }
  return null;
}

const LAST_VERSION_CODE_KEY = 'luna_last_installed_version_code';
const LAST_VERSION_NAME_KEY = 'luna_last_installed_version_name';

export function detectPostUpdateUpgrade(): {
  upgraded: boolean;
  versionName: string;
  previousVersionName?: string;
} {
  const {versionName, versionCode} = getInstalledAppVersion();
  try {
    const prevCodeRaw = localStorage.getItem(LAST_VERSION_CODE_KEY);
    const prevName = localStorage.getItem(LAST_VERSION_NAME_KEY) || undefined;
    const prevCode = prevCodeRaw ? Number(prevCodeRaw) : 0;
    localStorage.setItem(LAST_VERSION_CODE_KEY, String(versionCode));
    localStorage.setItem(LAST_VERSION_NAME_KEY, versionName);
    if (prevCode > 0 && versionCode > prevCode) {
      return {upgraded: true, versionName, previousVersionName: prevName};
    }
  } catch {
    // ignore storage errors
  }
  return {upgraded: false, versionName};
}

export interface UpdateReleaseInfo {
  version: string;
  tagName: string;
  notes: string;
  downloadUrl: string;
  assetName: string;
  sizeBytes: number;
  publishedAt: string;
  htmlUrl: string;
}

export interface UpdateCheckResult {
  status: 'update-available' | 'up-to-date' | 'no-apk' | 'error';
  currentVersion: string;
  currentVersionCode: number;
  release?: UpdateReleaseInfo;
  error?: string;
}

export interface UpdateDownloadProgress {
  percent: number;
  loadedBytes: number;
  totalBytes: number;
  speedBytesPerSec: number;
}

export function isNativeUpdaterAvailable(): boolean {
  return (
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === 'android' &&
    Boolean(window.LunaUpdater?.isAvailable?.())
  );
}

export function isNativeApkDownloaderAvailable(): boolean {
  return (
    isNativeUpdaterAvailable() &&
    typeof window.LunaUpdater?.downloadAndInstallApk === 'function'
  );
}

export function mapUpdaterErrorMessage(rawCode?: string): string {
  const code = String(rawCode || '').trim();
  if (!code) return 'Не удалось установить обновление. Попробуйте ещё раз.';
  if (code === 'empty_path' || code === 'file_not_found') {
    return 'Файл обновления не найден. Скачайте его заново.';
  }
  if (code === 'invalid_apk' || code === 'corrupt_apk') {
    return 'Скачанный APK-файл повреждён или недействителен. Попробуйте скачать ещё раз.';
  }
  if (code === 'package_mismatch') {
    return 'Скачанный APK относится к другому приложению.';
  }
  if (code === 'signature_mismatch') {
    return 'Установленная версия Luna (например, v1.1) подписана другим ключом сборки. Один раз удалите старую версию и установите новую — дальше обновления будут ставиться поверх без удаления.';
  }
  if (code === 'downgrade') {
    return 'Установленная версия новее или имеет больший код сборки, чем скачанный APK.';
  }
  if (code === 'too_small') {
    return 'Файл обновления скачался не полностью. Повторите загрузку.';
  }
  if (code === 'too_large') {
    return 'Выбранный APK-файл слишком большой (больше 500 МБ).';
  }
  if (code === 'invalid_url') {
    return 'Некорректная ссылка на файл обновления.';
  }
  if (code === 'no_installer' || code === 'ActivityNotFoundException') {
    return 'На устройстве не найден системный установщик APK.';
  }
  if (code === 'IllegalArgumentException' || code === 'fileprovider_error') {
    return 'Не удалось передать файл в установщик Android. Попробуйте скачать через браузер.';
  }
  if (code === 'too_many_redirects') {
    return 'Слишком много перенаправлений при скачивании APK.';
  }
  if (code === 'network_error') {
    return 'Ошибка сети при скачивании обновления.';
  }
  if (code === 'cancelled') {
    return 'Загрузка отменена.';
  }
  if (code.startsWith('http_')) {
    return `Сервер вернул ошибку (${code.slice(5)}) при скачивании APK.`;
  }
  return `Ошибка обновления (${code}). Попробуйте ещё раз.`;
}

export function hasValidApkZipHeader(bytes: Uint8Array): boolean {
  // Standard ZIP/APK local file header signature: PK\x03\x04
  return (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

export function getInstalledAppVersion(): { versionName: string; versionCode: number } {
  try {
    if (window.LunaUpdater?.isAvailable?.()) {
      const versionName = window.LunaUpdater.getAppVersionName() || APP_VERSION;
      const versionCode = Number(window.LunaUpdater.getAppVersionCode()) || APP_VERSION_CODE;
      return { versionName, versionCode };
    }
  } catch {
    // fallback below
  }
  return { versionName: APP_VERSION, versionCode: APP_VERSION_CODE };
}

export function normalizeVersion(raw: string): string {
  return raw
    .trim()
    .replace(/^v/i, '')
    .split(/[-+]/)[0]
    .trim();
}

/**
 * Возвращает > 0 если remote > current, 0 если равны, < 0 если remote < current.
 */
export function compareVersions(remote: string, current: string): number {
  const rParts = normalizeVersion(remote)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const cParts = normalizeVersion(current)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const maxLen = Math.max(rParts.length, cParts.length, 3);
  for (let i = 0; i < maxLen; i++) {
    const rv = rParts[i] ?? 0;
    const cv = cParts[i] ?? 0;
    if (rv !== cv) return rv > cv ? 1 : -1;
  }
  return 0;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б';
  const units = ['Б', 'КБ', 'МБ', 'ГБ'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return idx === 0 ? `${Math.round(val)} ${units[idx]}` : `${val.toFixed(1)} ${units[idx]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '—';
  return `${formatBytes(bytesPerSec)}/с`;
}

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  const { versionName: currentVersion, versionCode: currentVersionCode } =
    getInstalledAppVersion();

  const repo = GITHUB_REPO.trim();
  if (!repo || repo === 'OWNER/REPO' || !repo.includes('/')) {
    return {
      status: 'error',
      currentVersion,
      currentVersionCode,
      error: 'В src/config.ts не задан GITHUB_REPO (OWNER/REPO)',
    };
  }

  try {
    type GhRelease = {
      tag_name?: string;
      name?: string;
      body?: string;
      draft?: boolean;
      prerelease?: boolean;
      published_at?: string;
      html_url?: string;
      assets?: Array<{
        name?: string;
        browser_download_url?: string;
        size?: number;
      }>;
    };

    const pickApkAsset = (rel: GhRelease) => {
      const assets = Array.isArray(rel.assets) ? rel.assets : [];
      return (
        assets.find(
          (a) => (a.name || '').toLowerCase() === UPDATE_APK_NAME.toLowerCase()
        ) ?? assets.find((a) => (a.name || '').toLowerCase().endsWith('.apk'))
      );
    };

    let data: GhRelease | null = null;
    const latestUrl = `https://api.github.com/repos/${repo}/releases/latest`;
    const resp = await fetch(latestUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
    });

    if (resp.ok) {
      data = (await resp.json()) as GhRelease;
    } else if (resp.status === 404) {
      // Fallback: if no non-prerelease "latest" exists, inspect recent releases (including pre-releases)
      const listResp = await fetch(
        `https://api.github.com/repos/${repo}/releases?per_page=10`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/vnd.github+json',
          },
          cache: 'no-store',
        }
      );
      if (listResp.status === 404) {
        return {
          status: 'up-to-date',
          currentVersion,
          currentVersionCode,
        };
      }
      if (!listResp.ok) {
        return {
          status: 'error',
          currentVersion,
          currentVersionCode,
          error: `Ошибка проверки обновлений (${listResp.status})`,
        };
      }
      const list = (await listResp.json()) as GhRelease[];
      const candidates = Array.isArray(list)
        ? list.filter((r) => !r.draft)
        : [];
      data =
        candidates.find((r) => Boolean(pickApkAsset(r)?.browser_download_url)) ??
        candidates[0] ??
        null;
      if (!data) {
        return {
          status: 'up-to-date',
          currentVersion,
          currentVersionCode,
        };
      }
    } else {
      return {
        status: 'error',
        currentVersion,
        currentVersionCode,
        error: `Ошибка проверки обновлений (${resp.status})`,
      };
    }

    const tagName = String(data.tag_name || data.name || '').trim();
    const remoteVersion = normalizeVersion(tagName);
    if (!remoteVersion) {
      return {
        status: 'up-to-date',
        currentVersion,
        currentVersionCode,
      };
    }

    const targetAsset = pickApkAsset(data);

    if (!targetAsset || !targetAsset.browser_download_url) {
      return {
        status: 'no-apk',
        currentVersion,
        currentVersionCode,
        error: `В релизе ${tagName} не найден файл ${UPDATE_APK_NAME}`,
      };
    }

    const downloadUrl = String(targetAsset.browser_download_url).trim();
    if (!/^https:\/\//i.test(downloadUrl)) {
      return {
        status: 'error',
        currentVersion,
        currentVersionCode,
        error: 'Некорректная ссылка на APK в релизе GitHub',
      };
    }

    const release: UpdateReleaseInfo = {
      version: remoteVersion,
      tagName: tagName || `v${remoteVersion}`,
      notes: String(data.body || '').trim(),
      downloadUrl,
      assetName: targetAsset.name || UPDATE_APK_NAME,
      sizeBytes: typeof targetAsset.size === 'number' ? targetAsset.size : 0,
      publishedAt: String(data.published_at || ''),
      htmlUrl: String(data.html_url || `https://github.com/${repo}/releases/latest`),
    };

    if (compareVersions(remoteVersion, currentVersion) > 0) {
      return {
        status: 'update-available',
        currentVersion,
        currentVersionCode,
        release,
      };
    }

    return {
      status: 'up-to-date',
      currentVersion,
      currentVersionCode,
      release,
    };
  } catch (err) {
    return {
      status: 'error',
      currentVersion,
      currentVersionCode,
      error:
        err instanceof Error && err.message
          ? 'Нет соединения с GitHub'
          : 'Не удалось проверить обновления',
    };
  }
}

export function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export async function downloadUpdateApk(
  release: UpdateReleaseInfo,
  onProgress: (progress: UpdateDownloadProgress) => void
): Promise<{ nativePath: string | null; blob: Blob }> {
  const resp = await fetch(release.downloadUrl, {
    method: 'GET',
    headers: {
      Accept: 'application/octet-stream, application/vnd.android.package-archive, */*',
    },
    redirect: 'follow',
    cache: 'no-store',
  });

  if (!resp.ok) {
    throw new Error(`Не удалось скачать обновление (${resp.status})`);
  }

  const contentType = (resp.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    throw new Error('Вместо APK-файла сервер вернул веб-страницу. Проверьте релиз на GitHub.');
  }

  const contentLength =
    Number(resp.headers.get('content-length') || 0) || release.sizeBytes || 0;
  const startedAt = Date.now();

  let fullBytes: Uint8Array;
  if (resp.body && typeof resp.body.getReader === 'function') {
    const reader = resp.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    let lastEmit = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        loaded += value.byteLength;
        const now = Date.now();
        if (now - lastEmit >= 80 || (contentLength > 0 && loaded >= contentLength)) {
          lastEmit = now;
          const elapsedSec = Math.max(0.1, (now - startedAt) / 1000);
          const percent =
            contentLength > 0
              ? Math.min(100, Math.round((loaded / contentLength) * 100))
              : 0;
          onProgress({
            percent,
            loadedBytes: loaded,
            totalBytes: contentLength || loaded,
            speedBytesPerSec: loaded / elapsedSec,
          });
        }
      }
    }

    fullBytes = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      fullBytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    const arr = await resp.arrayBuffer();
    fullBytes = new Uint8Array(arr);
    const elapsedSec = Math.max(0.1, (Date.now() - startedAt) / 1000);
    onProgress({
      percent: 100,
      loadedBytes: fullBytes.byteLength,
      totalBytes: fullBytes.byteLength,
      speedBytesPerSec: fullBytes.byteLength / elapsedSec,
    });
  }

  if (fullBytes.byteLength < 100 * 1024 || !hasValidApkZipHeader(fullBytes)) {
    throw new Error('Скачанный APK-файл повреждён или недействителен. Попробуйте скачать через браузер.');
  }

  const elapsedSec = Math.max(0.1, (Date.now() - startedAt) / 1000);
  onProgress({
    percent: 100,
    loadedBytes: fullBytes.byteLength,
    totalBytes: contentLength || fullBytes.byteLength,
    speedBytesPerSec: fullBytes.byteLength / elapsedSec,
  });

  const blob = new Blob([fullBytes as BlobPart], {
    type: 'application/vnd.android.package-archive',
  });

  // Сохранение в кэш Android (Directory.Cache) для FileProvider / Intent.ACTION_VIEW
  if (Capacitor.isNativePlatform()) {
    const fileName = UPDATE_APK_NAME;
    try {
      await Filesystem.deleteFile({
        path: fileName,
        directory: Directory.Cache,
      });
    } catch {
      // ignore if doesn't exist
    }

    // Записываем по частям, чтобы не переполнять память WebView на больших APK
    const chunkBytes = 1024 * 1024; // 1 МБ
    if (fullBytes.byteLength <= chunkBytes) {
      await Filesystem.writeFile({
        path: fileName,
        directory: Directory.Cache,
        data: uint8ToBase64(fullBytes),
        recursive: true,
      });
    } else {
      const firstSlice = fullBytes.subarray(0, chunkBytes);
      await Filesystem.writeFile({
        path: fileName,
        directory: Directory.Cache,
        data: uint8ToBase64(firstSlice),
        recursive: true,
      });
      for (let off = chunkBytes; off < fullBytes.byteLength; off += chunkBytes) {
        const slice = fullBytes.subarray(
          off,
          Math.min(off + chunkBytes, fullBytes.byteLength)
        );
        await Filesystem.appendFile({
          path: fileName,
          directory: Directory.Cache,
          data: uint8ToBase64(slice),
        });
      }
    }

    const { uri } = await Filesystem.getUri({
      path: fileName,
      directory: Directory.Cache,
    });
    return { nativePath: uri, blob };
  }

  return { nativePath: null, blob };
}

export function triggerWebApkDownload(blob: Blob, fileName = UPDATE_APK_NAME): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }, 15_000);
}

export function launchNativeApkInstaller(nativePath: string): 'started' | 'permission-needed' | 'unavailable' {
  const bridge = window.LunaUpdater;
  if (!bridge?.isAvailable?.()) {
    return 'unavailable';
  }
  if (!bridge.canInstallPackages()) {
    return 'permission-needed';
  }
  bridge.installApk(nativePath);
  return 'started';
}
