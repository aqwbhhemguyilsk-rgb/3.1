import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  Package,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { ChatMessage } from '../types/telegram';
import { telegramService } from '../services/telegramClient';
import { formatBytes } from '../services/appUpdater';
import {
  getCachedApkEntry,
  installExternalApkFromBlob,
  isNativeExternalApkInstallerAvailable,
  launchNativeExternalApk,
  mapExternalApkErrorMessage,
  openInstallPermissionSettings,
  sanitizeApkFileName,
  setCachedApkEntry,
} from '../services/apkInstallService';
import { pushBackHandler, triggerHaptic } from '../utils/native';

interface ApkInstallModalProps {
  message: ChatMessage;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

type ModalStage =
  | 'confirm'
  | 'downloading'
  | 'installing'
  | 'permission'
  | 'downloaded'
  | 'error';

export const ApkInstallModal: React.FC<ApkInstallModalProps> = ({
  message,
  onClose,
  onNotify,
}) => {
  const fileName = sanitizeApkFileName(message.media?.fileName || 'app.apk');
  const fileSize = message.media?.size || 0;
  const cacheKey = `${message.chatId}:${message.id}`;
  const isNative = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

  const [stage, setStage] = useState<ModalStage>('confirm');
  const [statusText, setStatusText] = useState<string>('');
  const [errorText, setErrorText] = useState<string>('');

  const mountedRef = useRef(true);
  const attemptRef = useRef(0);
  const nativeUriRef = useRef<string | null>(getCachedApkEntry(cacheKey)?.nativeUri ?? null);
  const usedCachedUriRef = useRef(false);
  const retriedAfterMissingCacheRef = useRef(false);

  const hasCachedFile = Boolean(
    getCachedApkEntry(cacheKey)?.blob || getCachedApkEntry(cacheKey)?.nativeUri
  );

  useEffect(() => {
    mountedRef.current = true;
    const popBack = pushBackHandler(() => {
      onClose();
      return true;
    });
    return () => {
      mountedRef.current = false;
      attemptRef.current += 1;
      popBack();
    };
  }, [onClose]);

  const startDownloadAndInstall = useCallback(async () => {
    const attemptId = ++attemptRef.current;
    setErrorText('');
    setStage('downloading');
    setStatusText('Скачивание APK…');
    triggerHaptic('light');

    const cached = getCachedApkEntry(cacheKey);
    const uniqueTag = `${message.chatId}_${message.id}`;

    // Fast path: if already saved in Android cache and native installer is available
    if (
      !retriedAfterMissingCacheRef.current &&
      cached?.nativeUri &&
      isNativeExternalApkInstallerAvailable()
    ) {
      usedCachedUriRef.current = true;
      nativeUriRef.current = cached.nativeUri;
      const res = launchNativeExternalApk(cached.nativeUri);
      if (attemptRef.current !== attemptId || !mountedRef.current) return;
      if (res === 'permission-needed') {
        setStage('permission');
        return;
      }
      if (res === 'started') {
        setStage('installing');
        return;
      }
    }

    usedCachedUriRef.current = false;

    let blob = cached?.blob;
    if (!blob) {
      const downloaded = await telegramService.downloadMediaBlob(message);
      if (attemptRef.current !== attemptId || !mountedRef.current) return;
      if (!downloaded || !downloaded.blob || downloaded.blob.size === 0) {
        setStage('error');
        setErrorText('Не удалось скачать APK-файл. Проверьте соединение и повторите.');
        return;
      }
      blob = downloaded.blob;
      setCachedApkEntry(cacheKey, {
        blob,
        fileName,
        nativeUri: nativeUriRef.current ?? undefined,
      });
    }

    setStatusText(isNative ? 'Подготовка установщика…' : 'Сохранение файла…');
    const outcome = await installExternalApkFromBlob(blob, fileName, uniqueTag);
    if (attemptRef.current !== attemptId || !mountedRef.current) return;

    if (outcome.status === 'started') {
      nativeUriRef.current = outcome.nativeUri;
      setCachedApkEntry(cacheKey, {
        blob,
        fileName,
        nativeUri: outcome.nativeUri,
      });
      setStage('installing');
      onNotify?.('Открыт установщик Android');
      return;
    }

    if (outcome.status === 'permission-needed') {
      nativeUriRef.current = outcome.nativeUri;
      setCachedApkEntry(cacheKey, {
        blob,
        fileName,
        nativeUri: outcome.nativeUri,
      });
      setStage('permission');
      return;
    }

    if (outcome.status === 'shared') {
      nativeUriRef.current = outcome.nativeUri;
      setCachedApkEntry(cacheKey, {
        blob,
        fileName,
        nativeUri: outcome.nativeUri,
      });
      onNotify?.('Файл открыт для установки');
      onClose();
      return;
    }

    if (outcome.status === 'web-downloaded') {
      setStage('downloaded');
      onNotify?.(`Скачано: ${fileName}`);
      return;
    }

    setStage('error');
    setErrorText(outcome.message);
  }, [cacheKey, fileName, isNative, message, onClose, onNotify]);

  // Listen to native Android installer events
  useEffect(() => {
    const onPermissionNeeded = () => {
      if (!mountedRef.current) return;
      setStage('permission');
    };

    const onInstallResult = (ev: Event) => {
      if (!mountedRef.current) return;
      const detail = (ev as CustomEvent<{ started?: boolean; error?: string }>).detail;
      if (detail?.started) {
        setStage('installing');
        onNotify?.('Открыт установщик Android');
        return;
      }
      // If cached APK disappeared from OS cache, transparently re-download once
      if (
        detail?.error === 'file_not_found' &&
        usedCachedUriRef.current &&
        !retriedAfterMissingCacheRef.current
      ) {
        retriedAfterMissingCacheRef.current = true;
        nativeUriRef.current = null;
        const prev = getCachedApkEntry(cacheKey);
        setCachedApkEntry(cacheKey, {
          blob: prev?.blob,
          fileName,
          nativeUri: undefined,
        });
        void startDownloadAndInstall();
        return;
      }
      setStage('error');
      setErrorText(mapExternalApkErrorMessage(detail?.error));
    };

    window.addEventListener('luna-install-permission-needed', onPermissionNeeded);
    window.addEventListener('luna-apk-install-result', onInstallResult);
    return () => {
      window.removeEventListener('luna-install-permission-needed', onPermissionNeeded);
      window.removeEventListener('luna-apk-install-result', onInstallResult);
    };
  }, [cacheKey, fileName, onNotify, startDownloadAndInstall]);

  // Auto-resume installation when user returns after granting unknown-sources permission
  useEffect(() => {
    if (stage !== 'permission') return;
    const retryIfAllowed = () => {
      if (!mountedRef.current || !nativeUriRef.current) return;
      if (window.LunaUpdater?.canInstallPackages?.()) {
        const res = launchNativeExternalApk(nativeUriRef.current);
        if (res === 'started') {
          setStage('installing');
        }
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') retryIfAllowed();
    };
    window.addEventListener('luna-permissions-resume', retryIfAllowed);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('luna-permissions-resume', retryIfAllowed);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [stage]);

  const handleCancel = () => {
    attemptRef.current += 1;
    onClose();
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      handleCancel();
    }
  };

  const modal = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/65 px-5 backdrop-blur-sm animate-fade-in"
      onClick={handleBackdropClick}
      role="dialog"
      aria-modal="true"
      aria-label="Установка APK"
    >
      <div
        className="w-full max-w-[340px] rounded-3xl border border-white/12 bg-[#14161b]/95 p-5 text-[#F3F4F6] shadow-2xl shadow-black/60 backdrop-blur-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-emerald-400/25 bg-emerald-500/20 text-emerald-300">
              {stage === 'downloading' ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : stage === 'installing' || stage === 'downloaded' ? (
                <CheckCircle2 className="h-6 w-6" />
              ) : stage === 'permission' ? (
                <ShieldAlert className="h-6 w-6 text-amber-300" />
              ) : stage === 'error' ? (
                <AlertCircle className="h-6 w-6 text-rose-300" />
              ) : (
                <Package className="h-6 w-6" />
              )}
            </div>
            <div className="min-w-0">
              <div className="truncate text-[15px] font-semibold leading-snug text-white">
                {fileName}
              </div>
              <div className="mt-0.5 font-mono-num text-[12px] text-[#9CA3AF]">
                APK{fileSize > 0 ? ` · ${formatBytes(fileSize)}` : ''}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCancel}
            aria-label="Закрыть"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] transition hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-5 text-[13px] leading-relaxed text-[#D1D5DB]">
          {stage === 'confirm' && (
            isNative
              ? hasCachedFile
                ? 'Установить это приложение на устройство?'
                : 'Скачать и установить это приложение на устройство?'
              : 'Скачать этот APK-файл, чтобы установить его на Android-устройство?'
          )}
          {stage === 'downloading' && (
            <div className="space-y-1.5">
              <div className="font-medium text-white">{statusText}</div>
              <div className="text-[12px] text-[#9CA3AF]">
                Подождите, это может занять несколько секунд…
              </div>
            </div>
          )}
          {stage === 'permission' && (
            'Чтобы устанавливать APK-файлы из Lunagram, разрешите «Установка неизвестных приложений» в настройках Android.'
          )}
          {stage === 'installing' && (
            'Системный установщик Android запущен. Подтвердите установку на экране устройства.'
          )}
          {stage === 'downloaded' && (
            'Файл APK скачан. Откройте его на Android-устройстве, чтобы завершить установку.'
          )}
          {stage === 'error' && (
            <span className="text-rose-200">{errorText}</span>
          )}
        </div>

        <div className="flex items-center justify-end gap-2">
          {stage === 'confirm' && (
            <>
              <button
                type="button"
                onClick={handleCancel}
                className="rounded-xl px-4 py-2.5 text-[13px] font-medium text-[#D1D5DB] transition hover:bg-white/10 cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => void startDownloadAndInstall()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-[13px] font-semibold text-[#062115] transition hover:bg-emerald-400 active:scale-[0.98] cursor-pointer"
              >
                <Download className="h-4 w-4" />
                <span>Установить</span>
              </button>
            </>
          )}

          {stage === 'downloading' && (
            <button
              type="button"
              onClick={handleCancel}
              className="rounded-xl bg-white/10 px-4 py-2.5 text-[13px] font-medium text-white transition hover:bg-white/15 cursor-pointer"
            >
              Отмена
            </button>
          )}

          {stage === 'permission' && (
            <>
              <button
                type="button"
                onClick={handleCancel}
                className="rounded-xl px-4 py-2.5 text-[13px] font-medium text-[#D1D5DB] transition hover:bg-white/10 cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => openInstallPermissionSettings()}
                className="rounded-xl bg-amber-400 px-4 py-2.5 text-[13px] font-semibold text-[#1f1600] transition hover:bg-amber-300 active:scale-[0.98] cursor-pointer"
              >
                Открыть настройки
              </button>
            </>
          )}

          {(stage === 'installing' || stage === 'downloaded') && (
            <button
              type="button"
              onClick={handleCancel}
              className="rounded-xl bg-white/12 px-4 py-2.5 text-[13px] font-medium text-white transition hover:bg-white/20 cursor-pointer"
            >
              Готово
            </button>
          )}

          {stage === 'error' && (
            <>
              <button
                type="button"
                onClick={handleCancel}
                className="rounded-xl px-4 py-2.5 text-[13px] font-medium text-[#D1D5DB] transition hover:bg-white/10 cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => void startDownloadAndInstall()}
                className="rounded-xl bg-emerald-500 px-4 py-2.5 text-[13px] font-semibold text-[#062115] transition hover:bg-emerald-400 active:scale-[0.98] cursor-pointer"
              >
                Повторить
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
};
