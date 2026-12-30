import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  hasValidApkZipHeader,
  triggerWebApkDownload,
  uint8ToBase64,
} from './appUpdater';

const APK_MIME = 'application/vnd.android.package-archive';
const MIN_APK_BYTES = 10 * 1024;
const CACHE_CHUNK_BYTES = 1024 * 1024; // 1 МБ
const MAX_MEMORY_CACHE_BYTES = 80 * 1024 * 1024; // 80 МБ

interface CachedApkEntry {
  blob?: Blob;
  fileName: string;
  nativeUri?: string;
}

const apkSessionCache = new Map<string, CachedApkEntry>();

export function isApkDocument(
  media?: { fileName?: string; mimeType?: string } | null
): boolean {
  if (!media) return false;
  const name = (media.fileName || '').trim().toLowerCase();
  const mime = (media.mimeType || '').trim().toLowerCase();
  return name.endsWith('.apk') || mime === APK_MIME;
}

export function sanitizeApkFileName(rawName?: string | null): string {
  const base = (rawName || 'app.apk')
    .replace(/[/\\:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  if (!base) return 'app.apk';
  return base.toLowerCase().endsWith('.apk') ? base : `${base}.apk`;
}

export function getCachedApkEntry(cacheKey: string): CachedApkEntry | undefined {
  return apkSessionCache.get(cacheKey);
}

export function setCachedApkEntry(cacheKey: string, entry: CachedApkEntry): void {
  const next: CachedApkEntry = {
    fileName: entry.fileName,
    nativeUri: entry.nativeUri,
    blob:
      entry.blob && entry.blob.size <= MAX_MEMORY_CACHE_BYTES
        ? entry.blob
        : undefined,
  };
  if (apkSessionCache.has(cacheKey)) {
    apkSessionCache.delete(cacheKey);
  }
  apkSessionCache.set(cacheKey, next);
  while (apkSessionCache.size > 3) {
    const oldestKey = apkSessionCache.keys().next().value;
    if (oldestKey === undefined) break;
    apkSessionCache.delete(oldestKey);
  }
}

export async function validateApkBlob(blob: Blob): Promise<string | null> {
  if (!blob || blob.size === 0) {
    return 'Файл пуст или не загрузился. Попробуйте ещё раз.';
  }
  if (blob.size < MIN_APK_BYTES) {
    return 'APK-файл слишком маленький или повреждён.';
  }
  try {
    const headBuf = await blob.slice(0, 4).arrayBuffer();
    const head = new Uint8Array(headBuf);
    if (!hasValidApkZipHeader(head)) {
      return 'Файл не является корректным APK-архивом.';
    }
  } catch {
    return 'Не удалось проверить APK-файл.';
  }
  return null;
}

export function mapExternalApkErrorMessage(rawCode?: string): string {
  const code = String(rawCode || '').trim();
  if (!code) return 'Не удалось запустить установку APK.';
  if (code === 'empty_path' || code === 'file_not_found') {
    return 'APK-файл не найден в кэше. Скачайте его заново.';
  }
  if (code === 'invalid_apk' || code === 'corrupt_apk') {
    return 'APK-файл повреждён или недействителен.';
  }
  if (code === 'too_small') {
    return 'APK-файл скачался не полностью. Повторите загрузку.';
  }
  if (code === 'no_installer' || code === 'ActivityNotFoundException') {
    return 'На устройстве не найден системный установщик APK.';
  }
  if (code === 'IllegalArgumentException' || code === 'fileprovider_error') {
    return 'Не удалось передать APK в системный установщик.';
  }
  return `Ошибка установки APK (${code}).`;
}

export async function saveApkBlobToCache(
  blob: Blob,
  fileName: string,
  uniqueTag?: string
): Promise<string> {
  const safeBase = sanitizeApkFileName(fileName);
  const stem = safeBase.replace(/\.apk$/i, '');
  const suffix = uniqueTag ? `_${uniqueTag.replace(/[^a-zA-Z0-9_-]/g, '')}` : '';
  const targetName = `apk_${stem}${suffix}.apk`;

  try {
    await Filesystem.deleteFile({
      path: targetName,
      directory: Directory.Cache,
    });
  } catch {
    // ignore if file does not exist
  }

  const totalBytes = blob.size;
  if (totalBytes <= CACHE_CHUNK_BYTES) {
    const chunk = new Uint8Array(await blob.arrayBuffer());
    await Filesystem.writeFile({
      path: targetName,
      directory: Directory.Cache,
      data: uint8ToBase64(chunk),
      recursive: true,
    });
  } else {
    for (let offset = 0; offset < totalBytes; offset += CACHE_CHUNK_BYTES) {
      const end = Math.min(offset + CACHE_CHUNK_BYTES, totalBytes);
      const slice = new Uint8Array(await blob.slice(offset, end).arrayBuffer());
      const data = uint8ToBase64(slice);
      if (offset === 0) {
        await Filesystem.writeFile({
          path: targetName,
          directory: Directory.Cache,
          data,
          recursive: true,
        });
      } else {
        await Filesystem.appendFile({
          path: targetName,
          directory: Directory.Cache,
          data,
        });
      }
    }
  }

  const { uri } = await Filesystem.getUri({
    path: targetName,
    directory: Directory.Cache,
  });
  return uri;
}

export function isNativeExternalApkInstallerAvailable(): boolean {
  return (
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === 'android' &&
    typeof window.LunaUpdater?.installExternalApk === 'function'
  );
}

export function canInstallUnknownPackages(): boolean {
  try {
    return Boolean(window.LunaUpdater?.canInstallPackages?.());
  } catch {
    return true;
  }
}

export function openInstallPermissionSettings(): void {
  try {
    window.LunaUpdater?.openInstallPermissionSettings?.();
  } catch {
    // ignore
  }
}

export function launchNativeExternalApk(nativeUri: string): 'started' | 'permission-needed' | 'unavailable' {
  const bridge = window.LunaUpdater;
  if (!bridge?.isAvailable?.() || typeof bridge.installExternalApk !== 'function') {
    return 'unavailable';
  }
  if (!bridge.canInstallPackages()) {
    return 'permission-needed';
  }
  bridge.installExternalApk(nativeUri);
  return 'started';
}

export type ExternalApkInstallOutcome =
  | { status: 'started'; nativeUri: string }
  | { status: 'permission-needed'; nativeUri: string }
  | { status: 'shared'; nativeUri: string }
  | { status: 'web-downloaded' }
  | { status: 'error'; message: string };

export async function installExternalApkFromBlob(
  blob: Blob,
  fileName: string,
  uniqueTag?: string
): Promise<ExternalApkInstallOutcome> {
  const safeName = sanitizeApkFileName(fileName);
  const validationError = await validateApkBlob(blob);
  if (validationError) {
    return { status: 'error', message: validationError };
  }

  if (!Capacitor.isNativePlatform()) {
    try {
      const typedBlob =
        blob.type === APK_MIME ? blob : new Blob([blob], { type: APK_MIME });
      triggerWebApkDownload(typedBlob, safeName);
      return { status: 'web-downloaded' };
    } catch {
      return { status: 'error', message: 'Не удалось скачать APK-файл.' };
    }
  }

  let nativeUri: string;
  try {
    nativeUri = await saveApkBlobToCache(blob, safeName, uniqueTag);
  } catch {
    return { status: 'error', message: 'Не удалось сохранить APK в кэш устройства.' };
  }

  if (isNativeExternalApkInstallerAvailable()) {
    const res = launchNativeExternalApk(nativeUri);
    if (res === 'permission-needed') {
      return { status: 'permission-needed', nativeUri };
    }
    if (res === 'started') {
      return { status: 'started', nativeUri };
    }
  }

  // Fallback for older Android APKs without LunaUpdater.installExternalApk
  try {
    await Share.share({
      title: safeName,
      url: nativeUri,
      dialogTitle: 'Открыть или установить APK',
    });
    return { status: 'shared', nativeUri };
  } catch {
    return {
      status: 'error',
      message:
        'Для прямой установки обновите клиент Lunagram или откройте APK через системное меню.',
    };
  }
}
