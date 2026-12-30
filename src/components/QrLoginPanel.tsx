import React, {useEffect, useRef, useState} from 'react';
import {AlertCircle, Loader2, QrCode, RefreshCw, ShieldCheck, Smartphone} from 'lucide-react';
import type {TelegramClient} from 'teleproto';
import {startQrLogin, type QrLoginController, type QrLoginStatus} from '../services/qrAuthService';

interface QrLoginPanelProps {
  apiId: number;
  apiHash: string;
  onSuccessSession: (session: string) => void;
  onPasswordRequired: (client: TelegramClient, session: string, hint?: string) => void;
  onBackToPhone: () => void;
}

export const QrLoginPanel: React.FC<QrLoginPanelProps> = ({
  apiId,
  apiHash,
  onSuccessSession,
  onPasswordRequired,
  onBackToPhone,
}) => {
  const [status, setStatus] = useState<QrLoginStatus>({state: 'loading'});
  const [secondsLeft, setSecondsLeft] = useState<number>(30);
  const [totalSec, setTotalSec] = useState<number>(30);
  const controllerRef = useRef<QrLoginController | null>(null);
  const onSuccessRef = useRef(onSuccessSession);
  const onPasswordRef = useRef(onPasswordRequired);
  onSuccessRef.current = onSuccessSession;
  onPasswordRef.current = onPasswordRequired;

  useEffect(() => {
    const ctrl = startQrLogin(apiId, apiHash, (next) => {
      setStatus(next);
      if (next.state === 'ready') {
        setTotalSec(Math.max(5, next.totalSec || 30));
      } else if (next.state === 'success') {
        onSuccessRef.current(next.session);
      } else if (next.state === 'password_required') {
        onPasswordRef.current(next.client, next.session, next.hint);
      }
    });
    controllerRef.current = ctrl;
    return () => {
      ctrl.stop();
      controllerRef.current = null;
    };
  }, [apiId, apiHash]);

  useEffect(() => {
    if (status.state !== 'ready') return;
    const tick = () => {
      const rem = Math.max(0, Math.round((status.expiresAt - Date.now()) / 1000));
      setSecondsLeft(rem);
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [status]);

  const progressRatio =
    status.state === 'ready'
      ? Math.max(0, Math.min(1, secondsLeft / Math.max(1, totalSec)))
      : 1;

  return (
    <div className="space-y-4">
      <div className="relative flex flex-col items-center overflow-hidden rounded-[26px] border border-white/[0.16] bg-[linear-gradient(160deg,rgba(255,255,255,0.08)_0%,rgba(12,20,36,0.42)_100%)] p-5 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_18px_40px_rgba(0,0,0,0.34)] backdrop-blur-2xl">
        <div className="mb-3.5 flex items-center gap-2 text-[#BAE6FD]">
          <QrCode className="h-4 w-4 text-[#7DD3FC]" />
          <span className="text-[13px] font-semibold tracking-wide">Вход по QR-коду</span>
        </div>

        {/* Crisp glass frame with subtle scanner corners */}
        <div className="relative p-2">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 h-5 w-5 rounded-tl-xl border-l-2 border-t-2 border-[#7DD3FC]/75"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-0 h-5 w-5 rounded-tr-xl border-r-2 border-t-2 border-[#7DD3FC]/75"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 h-5 w-5 rounded-bl-xl border-b-2 border-l-2 border-[#7DD3FC]/75"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 right-0 h-5 w-5 rounded-br-xl border-b-2 border-r-2 border-[#7DD3FC]/75"
          />

          <div className="relative flex h-[212px] w-[212px] items-center justify-center overflow-hidden rounded-2xl bg-white p-2.5 shadow-[0_14px_38px_rgba(0,0,0,0.52)]">
            {status.state === 'loading' && (
              <div className="flex flex-col items-center gap-2.5 text-neutral-700">
                <Loader2 className="h-7 w-7 animate-spin text-sky-500" />
                <span className="text-[11.5px] font-medium">
                  {status.hint || 'Генерация кода…'}
                </span>
              </div>
            )}

            {status.state === 'confirming' && (
              <div className="flex flex-col items-center gap-2.5 text-neutral-800">
                <ShieldCheck className="h-9 w-9 text-sky-500" />
                <span className="text-[12px] font-semibold">Подтверждение входа…</span>
                <span className="text-[10.5px] text-neutral-500">Завершаем авторизацию</span>
              </div>
            )}

            {status.state === 'ready' && (
              <>
                <img
                  src={status.svgDataUrl}
                  alt="QR-код для входа в Telegram"
                  className="h-full w-full rounded-lg object-contain transition-opacity duration-200"
                />
                <div
                  aria-hidden="true"
                  className="luna-qr-scanline pointer-events-none absolute inset-x-3 h-[2px] rounded-full bg-[linear-gradient(90deg,transparent_0%,rgba(14,165,233,0.72)_50%,transparent_100%)]"
                />
              </>
            )}

            {status.state === 'error' && (
              <div className="flex flex-col items-center gap-2 px-3 text-neutral-800">
                <AlertCircle className="h-7 w-7 text-rose-500" />
                <span className="text-[11.5px] leading-snug">{status.message}</span>
                {status.retryable !== false && (
                  <button
                    type="button"
                    onClick={() => controllerRef.current?.refresh()}
                    className="mt-1 rounded-xl bg-sky-500 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-sky-600 active:scale-95 cursor-pointer"
                  >
                    Повторить
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Thin expiry progress bar */}
        {status.state === 'ready' && (
          <div className="mt-2.5 w-[212px] space-y-1.5">
            <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.1]">
              <div
                className="h-full rounded-full bg-[linear-gradient(90deg,#38BDF8,#BAE6FD)] transition-transform duration-500 ease-linear origin-left"
                style={{transform: `scaleX(${progressRatio})`}}
              />
            </div>
            <p className="font-mono-num text-[11px] text-white/55">
              Обновится через {secondsLeft} сек.
            </p>
          </div>
        )}

        <ol className="mt-4 w-full space-y-1.5 border-t border-white/[0.08] pt-3.5 text-left text-[12px] leading-snug text-white/75">
          <li>1. Откройте Telegram на телефоне</li>
          <li>2. Настройки → Устройства → Подключить устройство</li>
          <li>3. Наведите камеру на этот код</li>
        </ol>
      </div>

      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onBackToPhone}
          className="luna-liquid-ghost-btn flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl px-3 text-[13px] font-medium text-[#E5E7EB] cursor-pointer"
        >
          <Smartphone className="h-4 w-4 text-[#7DD3FC]" />
          <span className="whitespace-nowrap">По телефону</span>
        </button>

        <button
          type="button"
          onClick={() => controllerRef.current?.refresh()}
          className="luna-liquid-cta flex h-11 items-center justify-center gap-1.5 rounded-2xl px-4 text-[13px] font-semibold text-[#041220] cursor-pointer"
        >
          <RefreshCw className={`h-4 w-4 ${status.state === 'loading' ? 'animate-spin' : ''}`} />
          <span className="whitespace-nowrap">Обновить</span>
        </button>
      </div>
    </div>
  );
};
