import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import {
  AlertCircle,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import {
  downloadUpdateApk,
  formatBytes,
  formatSpeed,
  isNativeApkDownloaderAvailable,
  launchNativeApkInstaller,
  mapUpdaterErrorMessage,
  triggerWebApkDownload,
  type UpdateDownloadProgress,
  type UpdateReleaseInfo,
} from '../services/appUpdater';
import { openExternalLink, pushBackHandler, triggerHaptic } from '../utils/native';
import { CLIENT_LOGO_SRC } from './BetaModal';

export interface ExternalUpdateState {
  state: 'checking' | 'preparing' | 'ready' | 'error';
  versionName?: string;
  error?: string;
}

interface AppUpdateModalProps {
  release: UpdateReleaseInfo | null;
  currentVersion: string;
  autoStartDownload?: boolean;
  externalState?: ExternalUpdateState | null;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

type ModalStage = 'prompt' | 'downloading' | 'installing' | 'permission' | 'error';

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({
  release,
  currentVersion,
  autoStartDownload = false,
  externalState = null,
  onClose,
  onNotify,
}) => {
  const [stage, setStage] = useState<ModalStage>('prompt');
  const [progress, setProgress] = useState<UpdateDownloadProgress>({
    percent: 0,
    loadedBytes: 0,
    totalBytes: 0,
    speedBytesPerSec: 0,
  });
  const [errorText, setErrorText] = useState<string>('');
  const savedApkPathRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Reset stage when a new release opens
  useEffect(() => {
    if (!release) return;
    setStage(autoStartDownload ? 'downloading' : 'prompt');
    setProgress({
      percent: 0,
      loadedBytes: 0,
      totalBytes: release.sizeBytes || 0,
      speedBytesPerSec: 0,
    });
    setErrorText('');
    savedApkPathRef.current = null;
    if (autoStartDownload) {
      if (isNativeApkDownloaderAvailable()) {
        window.LunaUpdater?.downloadAndInstallApk?.(
          release.downloadUrl,
          release.sizeBytes || 0
        );
      }
    }
  }, [release?.tagName, autoStartDownload]);

  // Listen to native permission/install events during external APK handoff too
  useEffect(() => {
    if (!externalState) return;
    const onPermNeeded = () => {
      if (mountedRef.current) {
        savedApkPathRef.current = 'Luna-Gram.apk';
        setStage('permission');
      }
    };
    const onInstallResult = (ev: Event) => {
      const detail = (ev as CustomEvent<{ started?: boolean; error?: string }>).detail;
      if (!mountedRef.current) return;
      if (detail?.started) {
        setStage('installing');
        onNotify?.('Запущен установщик Lunagram');
      } else {
        setStage('error');
        setErrorText(mapUpdaterErrorMessage(detail?.error));
      }
    };
    const onResume = () => {
      if (stage === 'permission' && window.LunaUpdater?.canInstallPackages?.()) {
        const res = launchNativeApkInstaller('Luna-Gram.apk');
        if (res === 'started') setStage('installing');
      }
    };
    if (externalState.state === 'ready') {
      savedApkPathRef.current = 'Luna-Gram.apk';
    } else if (externalState.state === 'error') {
      setStage('error');
      setErrorText(mapUpdaterErrorMessage(externalState.error));
    }
    window.addEventListener('luna-install-permission-needed', onPermNeeded);
    window.addEventListener('luna-apk-install-result', onInstallResult);
    window.addEventListener('luna-permissions-resume', onResume);
    return () => {
      window.removeEventListener('luna-install-permission-needed', onPermNeeded);
      window.removeEventListener('luna-apk-install-result', onInstallResult);
      window.removeEventListener('luna-permissions-resume', onResume);
    };
  }, [externalState, stage, onNotify]);

  // Handle native Android downloader & installer events + return from «Unknown apps» settings
  useEffect(() => {
    if (!release) return;

    const onDownloadProgress = (ev: Event) => {
      const detail = (ev as CustomEvent<Partial<UpdateDownloadProgress>>).detail;
      if (!mountedRef.current || !detail) return;
      setProgress({
        percent: Number(detail.percent) || 0,
        loadedBytes: Number(detail.loadedBytes) || 0,
        totalBytes: Number(detail.totalBytes) || release.sizeBytes || 0,
        speedBytesPerSec: Number(detail.speedBytesPerSec) || 0,
      });
    };

    const onDownloadDone = () => {
      if (!mountedRef.current) return;
      savedApkPathRef.current = 'Luna-Gram.apk';
    };

    const onDownloadError = (ev: Event) => {
      const detail = (ev as CustomEvent<{ error?: string }>).detail;
      if (!mountedRef.current) return;
      if (detail?.error === 'cancelled') {
        setStage('prompt');
        return;
      }
      setStage('error');
      setErrorText(mapUpdaterErrorMessage(detail?.error));
    };

    const onPermNeeded = () => {
      if (mountedRef.current) {
        savedApkPathRef.current = savedApkPathRef.current || 'Luna-Gram.apk';
        setStage('permission');
      }
    };

    const onInstallResult = (ev: Event) => {
      const detail = (ev as CustomEvent<{ started?: boolean; error?: string }>).detail;
      if (!mountedRef.current) return;
      if (detail?.started) {
        setStage('installing');
        onNotify?.('Запущен установщик Luna-Gram');
      } else {
        setStage('error');
        setErrorText(mapUpdaterErrorMessage(detail?.error));
      }
    };

    const onResume = () => {
      if (
        stage === 'permission' &&
        window.LunaUpdater?.canInstallPackages?.()
      ) {
        const res = launchNativeApkInstaller(savedApkPathRef.current || 'Luna-Gram.apk');
        if (res === 'started') setStage('installing');
      }
    };

    window.addEventListener('luna-apk-download-progress', onDownloadProgress);
    window.addEventListener('luna-apk-download-done', onDownloadDone);
    window.addEventListener('luna-apk-download-error', onDownloadError);
    window.addEventListener('luna-install-permission-needed', onPermNeeded);
    window.addEventListener('luna-apk-install-result', onInstallResult);
    window.addEventListener('luna-permissions-resume', onResume);
    return () => {
      window.removeEventListener('luna-apk-download-progress', onDownloadProgress);
      window.removeEventListener('luna-apk-download-done', onDownloadDone);
      window.removeEventListener('luna-apk-download-error', onDownloadError);
      window.removeEventListener('luna-install-permission-needed', onPermNeeded);
      window.removeEventListener('luna-apk-install-result', onInstallResult);
      window.removeEventListener('luna-permissions-resume', onResume);
    };
  }, [release, stage, onNotify]);

  // Escape & Android back button close prompt/error modal (not active download)
  useEffect(() => {
    if (!release) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (stage === 'prompt' || stage === 'error')) {
        e.stopImmediatePropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey, true);
    const removeBack = pushBackHandler(() => {
      if (stage === 'prompt' || stage === 'error') {
        onClose();
        return true;
      }
      return true;
    });
    return () => {
      document.removeEventListener('keydown', onKey, true);
      removeBack();
    };
  }, [release, stage, onClose]);

  if (!release && !externalState) return null;

  const isExternalActive = Boolean(externalState) && !release;

  // External APK / deep-link fullscreen «Ожидайте обновление» screen
  if (isExternalActive && externalState) {
    const extError = externalState.state === 'error' || stage === 'error';
    const extPermission = !extError && stage === 'permission';
    const extNode = (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Ожидайте обновление"
        className="fixed inset-0 z-[99999] flex flex-col items-center justify-center bg-[#101319]/96 px-6 text-center backdrop-blur-2xl animate-backdrop-in safe-pt safe-pb"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute h-72 w-72 rounded-full opacity-25 blur-3xl"
          style={{
            background:
              'radial-gradient(circle, rgba(251,191,36,0.45) 0%, rgba(94,181,247,0.22) 55%, rgba(0,0,0,0) 75%)',
          }}
        />

        <div className="relative mb-6 flex items-center justify-center">
          {!extError && (
            <span
              aria-hidden="true"
              className="absolute h-28 w-28 animate-ping rounded-full bg-amber-300/15"
            />
          )}
          <div className="relative h-24 w-24 overflow-hidden rounded-full bg-[#0e0e0f] shadow-[0_0_32px_rgba(251,191,36,0.32)] ring-2 ring-amber-200/30">
            <img
              src={CLIENT_LOGO_SRC}
              alt="Lunagram"
              className="h-full w-full object-cover"
            />
          </div>
        </div>

        <h2 className="font-display text-2xl font-semibold tracking-tight text-[#F1F3F6]">
          {extError
            ? 'Не удалось обновить'
            : extPermission
              ? 'Разрешите установку'
              : 'Ожидайте обновление'}
        </h2>

        {externalState.versionName && !extError && (
          <div className="mt-2.5 inline-flex items-center gap-2 rounded-full border border-amber-300/30 bg-amber-300/10 px-3.5 py-1 font-mono-num text-[12px] font-semibold text-amber-200">
            <span className="text-white/75">v{currentVersion}</span>
            <span className="text-amber-300">→</span>
            <span>v{externalState.versionName}</span>
          </div>
        )}

        <p className="mt-3 max-w-xs text-[13.5px] leading-relaxed text-[#9AA3B2]">
          {extError
            ? errorText || mapUpdaterErrorMessage(externalState.error)
            : extPermission
              ? 'Разрешите установку обновлений для Lunagram в настройках Android, чтобы обновить приложение поверх текущей версии.'
              : externalState.state === 'checking'
                ? 'Проверяем наличие новой версии Lunagram...'
                : externalState.state === 'ready'
                  ? 'Пакет проверен. Нажмите «Обновить» в системном окне Android — ваши чаты и аккаунты сохранятся.'
                  : 'Подготавливаем APK-файл к установке поверх текущей версии. Не закрывайте Lunagram.'}
        </p>

        {!extError && !extPermission && (
          <div className="mt-6 h-1.5 w-48 overflow-hidden rounded-full bg-white/[0.1]">
            <div className="h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-amber-300 via-yellow-200 to-sky-300" />
          </div>
        )}

        {extPermission && (
          <div className="mt-7 flex w-full max-w-xs flex-col gap-2.5">
            <button
              type="button"
              onClick={() => window.LunaUpdater?.openInstallPermissionSettings?.()}
              className="tap-bounce inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-amber-300/95 text-sm font-semibold text-[#0b0f17] cursor-pointer"
            >
              <ShieldAlert className="h-4 w-4" />
              <span>Открыть настройки</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const res = launchNativeApkInstaller('Luna-Gram.apk');
                if (res === 'started') setStage('installing');
              }}
              className="dark-glass-btn tap-bounce inline-flex h-10 w-full items-center justify-center gap-2 rounded-2xl text-[13px] font-medium text-[#E5E7EB] cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Повторить установку</span>
            </button>
          </div>
        )}

        {(extError || externalState.state === 'ready') && (
          <div className="mt-7 flex w-full max-w-xs flex-col gap-2">
            {externalState.state === 'ready' && !extError && (
              <button
                type="button"
                onClick={() => launchNativeApkInstaller('Luna-Gram.apk')}
                className="dark-glass-btn tap-bounce inline-flex h-10 w-full items-center justify-center gap-2 rounded-2xl text-[13px] font-medium text-[#E5E7EB] cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Открыть установщик снова</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="py-1.5 text-xs text-[#9AA3B2] hover:text-white transition-colors cursor-pointer"
            >
              {extError ? 'Закрыть' : 'Свернуть'}
            </button>
          </div>
        )}
      </div>
    );

    return typeof document !== 'undefined'
      ? ReactDOM.createPortal(extNode, document.body)
      : extNode;
  }

  if (!release) return null;

  const startDownloadAndInstall = async () => {
    triggerHaptic('medium');
    setStage('downloading');
    setErrorText('');
    setProgress({
      percent: 0,
      loadedBytes: 0,
      totalBytes: release.sizeBytes || 0,
      speedBytesPerSec: 0,
    });

    // Prefer native Android downloader inside APK (no CORS, no WebView OOM, validates APK signature)
    if (isNativeApkDownloaderAvailable()) {
      window.LunaUpdater?.downloadAndInstallApk?.(
        release.downloadUrl,
        release.sizeBytes || 0
      );
      return;
    }

    try {
      const { nativePath, blob } = await downloadUpdateApk(release, (p) => {
        if (mountedRef.current) setProgress(p);
      });

      if (!mountedRef.current) return;

      if (nativePath) {
        savedApkPathRef.current = nativePath;
        const result = launchNativeApkInstaller(nativePath);
        if (result === 'permission-needed') {
          setStage('permission');
        } else if (result === 'started') {
          setStage('installing');
        } else {
          // Fallback to browser download if native bridge isn't available
          triggerWebApkDownload(blob, release.assetName);
          onNotify?.('Файл Luna-Gram.apk скачан — откройте его для установки');
          onClose();
        }
      } else {
        triggerWebApkDownload(blob, release.assetName);
        onNotify?.('Файл Luna-Gram.apk скачан — откройте его на телефоне для обновления');
        onClose();
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setStage('error');
      setErrorText(
        err instanceof Error && err.message
          ? err.message
          : 'Ошибка при загрузке обновления'
      );
    }
  };

  // Fullscreen «Ждите обновления...» screen during download / install / permission
  if (stage === 'downloading' || stage === 'installing' || stage === 'permission') {
    const content = (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Ждите обновления"
        className="fixed inset-0 z-[99999] flex flex-col items-center justify-center bg-[#06090f]/95 px-6 text-center backdrop-blur-2xl animate-backdrop-in safe-pt safe-pb"
      >
        {/* Ambient golden glow matching Luna logo */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute h-72 w-72 rounded-full opacity-25 blur-3xl"
          style={{
            background:
              'radial-gradient(circle, rgba(251,191,36,0.55) 0%, rgba(56,189,248,0.18) 55%, rgba(0,0,0,0) 75%)',
          }}
        />

        {/* Animated Luna logo */}
        <div className="relative mb-6 flex items-center justify-center">
          <span
            aria-hidden="true"
            className="absolute h-28 w-28 animate-ping rounded-full bg-amber-300/15"
          />
          <div className="relative h-24 w-24 overflow-hidden rounded-full bg-[#0e0e0f] shadow-[0_0_32px_rgba(251,191,36,0.38)] ring-2 ring-amber-200/30 animate-pulse">
            <img
              src={CLIENT_LOGO_SRC}
              alt="Luna"
              className="h-full w-full object-cover"
            />
          </div>
        </div>

        <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
          {stage === 'permission'
            ? 'Разрешите установку'
            : 'Ожидайте обновление'}
        </h2>

        <div className="mt-2.5 inline-flex items-center gap-2 rounded-full border border-amber-300/30 bg-amber-300/10 px-3.5 py-1 font-mono-num text-[12px] font-semibold text-amber-200">
          <span className="text-white/75">v{currentVersion}</span>
          <span className="text-amber-300">→</span>
          <span>v{release.version}</span>
        </div>

        <p className="mt-2.5 max-w-xs text-[13px] leading-relaxed text-[#9CA3AF]">
          {stage === 'installing'
            ? 'Пакет готов. Нажмите «Обновить» в системном окне Android — все ваши аккаунты и чаты сохранятся.'
            : stage === 'permission'
              ? 'Чтобы обновить Lunagram поверх текущей версии, разрешите установку из этого источника в настройках Android.'
              : `Скачиваем обновление с v${currentVersion} до v${release.version}. Не закрывайте приложение.`}
        </p>

        {stage === 'downloading' && (
          <div className="mt-6 w-full max-w-xs space-y-2.5">
            <div className="flex items-center justify-between text-xs font-medium text-[#E5E7EB]">
              <span className="font-mono-num text-[15px] font-semibold text-amber-200">
                {progress.percent}%
              </span>
              <span className="font-mono-num text-[#9CA3AF]">
                {formatSpeed(progress.speedBytesPerSec)}
              </span>
            </div>

            <div className="h-3 w-full overflow-hidden rounded-full border border-white/10 bg-white/[0.08]">
              <div
                style={{ width: `${Math.max(2, progress.percent)}%` }}
                className="h-full rounded-full bg-gradient-to-r from-amber-300 via-yellow-200 to-sky-300 transition-[width] duration-150 ease-out shadow-[0_0_12px_rgba(251,191,36,0.5)]"
              />
            </div>

            <div className="flex items-center justify-between font-mono-num text-[11.5px] text-[#9CA3AF]">
              <span>
                {formatBytes(progress.loadedBytes)}
                {progress.totalBytes > 0 ? ` / ${formatBytes(progress.totalBytes)}` : ''}
              </span>
              <span>
                {progress.percent >= 100 ? 'Проверка пакета…' : 'Загрузка…'}
              </span>
            </div>

            {isNativeApkDownloaderAvailable() && (
              <button
                type="button"
                onClick={() => window.LunaUpdater?.cancelDownload?.()}
                className="mt-2 inline-flex items-center justify-center rounded-xl px-4 py-1.5 text-xs text-[#9CA3AF] hover:text-white transition-colors cursor-pointer"
              >
                Отмена
              </button>
            )}
          </div>
        )}

        {stage === 'permission' && (
          <div className="mt-7 flex w-full max-w-xs flex-col gap-2.5">
            <button
              type="button"
              onClick={() => window.LunaUpdater?.openInstallPermissionSettings?.()}
              className="tap-bounce inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-amber-300/95 text-sm font-semibold text-[#0b0f17] shadow-[0_8px_24px_rgba(251,191,36,0.28)] cursor-pointer"
            >
              <ShieldAlert className="h-4 w-4" />
              <span>Открыть настройки</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (savedApkPathRef.current) {
                  const res = launchNativeApkInstaller(savedApkPathRef.current);
                  if (res === 'started') setStage('installing');
                }
              }}
              className="dark-glass-btn tap-bounce inline-flex h-10 w-full items-center justify-center gap-2 rounded-2xl text-[13px] font-medium text-[#E5E7EB] cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Повторить установку</span>
            </button>
          </div>
        )}

        {stage === 'installing' && (
          <div className="mt-7 flex w-full max-w-xs flex-col gap-2.5">
            <button
              type="button"
              onClick={() => {
                if (savedApkPathRef.current) {
                  launchNativeApkInstaller(savedApkPathRef.current);
                }
              }}
              className="dark-glass-btn tap-bounce inline-flex h-10 w-full items-center justify-center gap-2 rounded-2xl text-[13px] font-medium text-[#E5E7EB] cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Открыть установщик снова</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-xs text-[#9CA3AF] hover:text-white transition-colors py-1 cursor-pointer"
            >
              Свернуть
            </button>
          </div>
        )}
      </div>
    );

    return typeof document !== 'undefined'
      ? ReactDOM.createPortal(content, document.body)
      : content;
  }

  // Standard «Доступно обновление Luna» / Error prompt modal
  const promptContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Доступно обновление Luna"
      className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md animate-backdrop-in"
      onClick={stage === 'error' || stage === 'prompt' ? onClose : undefined}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-card w-full max-w-sm overflow-hidden rounded-3xl border border-white/15 p-5 shadow-2xl animate-modal-in"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-12 w-12 shrink-0 overflow-hidden rounded-2xl bg-[#0e0e0f] shadow-[0_0_20px_rgba(251,191,36,0.28)] ring-1 ring-amber-200/25">
              <img
                src={CLIENT_LOGO_SRC}
                alt="Luna"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-[16px] font-semibold text-white">
                {stage === 'error' ? 'Ошибка обновления' : 'Доступно обновление Luna'}
              </h3>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-[#9CA3AF]">
                <span className="font-mono-num">v{currentVersion}</span>
                <span>→</span>
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/35 bg-amber-300/15 px-2 py-0.5 font-mono-num text-[11px] font-semibold text-amber-200">
                  <Sparkles className="h-3 w-3" />
                  v{release.version}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {stage === 'error' ? (
          <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-[12.5px] leading-relaxed text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorText || 'Не удалось скачать обновление.'}</span>
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            {release.notes && (
              <div className="max-h-48 overflow-y-auto rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-[12.5px] leading-relaxed text-[#E5E7EB] whitespace-pre-line tg-scroll">
                {release.notes}
              </div>
            )}
            <div className="flex items-center justify-between px-0.5 text-[11.5px] text-[#9CA3AF]">
              <span>
                Файл: <span className="text-[#E5E7EB]">{release.assetName}</span>
              </span>
              {release.sizeBytes > 0 && (
                <span className="font-mono-num">{formatBytes(release.sizeBytes)}</span>
              )}
            </div>
            <p className="text-[11px] leading-relaxed text-[#9CA3AF]">
              Обновление установится поверх текущей версии — аккаунты и переписки останутся на месте.
            </p>
          </div>
        )}

        <div className="mt-5 flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="dark-glass-btn tap-bounce flex h-10 flex-1 items-center justify-center rounded-2xl text-[13px] font-medium text-[#E5E7EB] cursor-pointer"
          >
            Позже
          </button>
          <button
            type="button"
            onClick={() => void startDownloadAndInstall()}
            className="tap-bounce inline-flex h-10 flex-[1.4] items-center justify-center gap-2 rounded-2xl bg-amber-300/95 px-4 text-[13px] font-semibold text-[#0b0f17] shadow-[0_6px_20px_rgba(251,191,36,0.28)] transition hover:bg-amber-200 cursor-pointer"
          >
            {stage === 'error' ? (
              <>
                <RefreshCw className="h-4 w-4" />
                <span>Повторить</span>
              </>
            ) : (
              <>
                <Download className="h-4 w-4" />
                <span>Обновить</span>
              </>
            )}
          </button>
        </div>

        {stage === 'error' && release.downloadUrl && (
          <button
            type="button"
            onClick={() => openExternalLink(release.downloadUrl)}
            className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] py-2 text-[12px] font-medium text-[#E5E7EB] hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Скачать через браузер</span>
          </button>
        )}

        {release.htmlUrl && (
          <button
            type="button"
            onClick={() => openExternalLink(release.htmlUrl)}
            className="mt-3 flex w-full items-center justify-center gap-1.5 text-[11px] text-[#9CA3AF] hover:text-white transition-colors cursor-pointer"
          >
            <span>Открыть релиз на GitHub</span>
            <ExternalLink className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? ReactDOM.createPortal(promptContent, document.body)
    : promptContent;
};
