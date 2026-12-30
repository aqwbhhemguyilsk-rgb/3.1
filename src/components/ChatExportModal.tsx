import React, {useEffect, useState} from 'react';
import {createPortal} from 'react-dom';
import {AlertCircle, CheckCircle2, Clock, Download, Loader2, X} from 'lucide-react';

export type ChatExportModalStatus =
  | 'loading'
  | 'done'
  | 'saved'
  | 'stopped'
  | 'error';

export interface ChatExportModalProps {
  open: boolean;
  chatTitle: string;
  status: ChatExportModalStatus;
  loadedCount: number;
  totalCount: number | null;
  oldestDate: number | null;
  newestDate: number | null;
  floodWaitSec: number | null;
  startedAt: number | null;
  isPartial: boolean;
  saving: boolean;
  error?: string | null;
  onDownloadNow: () => void;
  onClose: () => void;
}

function formatNumber(n: number): string {
  return Math.max(0, Math.floor(n)).toLocaleString('ru-RU');
}

function formatShortDate(unixSeconds: number | null): string {
  if (!unixSeconds || !Number.isFinite(unixSeconds) || unixSeconds <= 0) return '—';
  const d = new Date(unixSeconds * 1000);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}.${month}.${year}`;
}

function formatElapsed(elapsedSec: number): string {
  const safe = Math.max(0, Math.floor(elapsedSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const ChatExportModal: React.FC<ChatExportModalProps> = ({
  open,
  chatTitle,
  status,
  loadedCount,
  totalCount,
  oldestDate,
  newestDate,
  floodWaitSec,
  startedAt,
  isPartial,
  saving,
  error,
  onDownloadNow,
  onClose,
}) => {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!open || !startedAt) {
      setElapsedSec(0);
      return;
    }
    const update = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    };
    update();
    if (status !== 'loading') return;
    const id = window.setInterval(update, 500);
    return () => window.clearInterval(id);
  }, [open, startedAt, status]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const hasKnownTotal = typeof totalCount === 'number' && totalCount > 0;
  const percent = hasKnownTotal
    ? Math.min(status === 'done' || status === 'saved' ? 100 : 99, Math.round((loadedCount / totalCount) * 100))
    : status === 'done' || status === 'saved'
      ? 100
      : null;

  const speed =
    startedAt && loadedCount > 0
      ? Math.round(loadedCount / Math.max(0.5, (Date.now() - startedAt) / 1000))
      : 0;

  const canDownload = loadedCount > 0 && !saving;

  const statusLabel = (() => {
    if (saving) return 'Формируем файл…';
    if (status === 'saved') {
      return isPartial
        ? `Сохранена часть чата (${formatNumber(loadedCount)} сообщ.)`
        : `Файл сохранён (${formatNumber(loadedCount)} сообщ.)`;
    }
    if (status === 'done') return 'История полностью загружена';
    if (status === 'stopped') return 'Загрузка остановлена — можно сохранить';
    if (status === 'error') return error || 'Произошла ошибка при загрузке';
    if (floodWaitSec && floodWaitSec > 0) {
      return `Пауза из-за лимита Telegram (${floodWaitSec} сек)…`;
    }
    return 'Загружаем сообщения в ускоренном режиме…';
  })();

  const downloadButtonLabel = (() => {
    if (saving) return 'Сохранение…';
    if (status === 'loading') {
      return loadedCount > 0
        ? `Скачать (${formatNumber(loadedCount)} сообщ.)`
        : 'Подготовка…';
    }
    if (status === 'saved') {
      return `Скачать ещё раз (${formatNumber(loadedCount)})`;
    }
    return isPartial
      ? `Скачать неполный чат (${formatNumber(loadedCount)})`
      : `Скачать чат (${formatNumber(loadedCount)})`;
  })();

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Скачивание чата"
      className="fixed inset-0 z-[160] flex items-center justify-center bg-[#040914]/82 p-4 backdrop-blur-xl animate-fade-in"
    >
      <div data-no-flow="" className="glass-popover relative w-full max-w-md rounded-[28px] border border-white/[0.14] bg-[#0a1426]/95 p-6 text-[#F3F4F6] shadow-[0_28px_84px_rgba(0,0,0,0.68)] animate-modal-in">
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть"
          className="dark-glass-btn absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3.5 pr-10">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#38BDF8]/30 bg-[#38BDF8]/15 text-[#7DD3FC]">
            {status === 'saved' || status === 'done' ? (
              <CheckCircle2 className="h-6 w-6 text-emerald-300" />
            ) : status === 'error' ? (
              <AlertCircle className="h-6 w-6 text-amber-300" />
            ) : status === 'loading' ? (
              <Loader2 className="h-6 w-6 animate-spin text-[#7DD3FC]" />
            ) : (
              <Download className="h-6 w-6 text-[#7DD3FC]" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-[17px] font-semibold leading-tight text-white">
              Скачивание чата
            </h2>
            <p className="mt-0.5 truncate text-[13px] text-[#9CA3AF]">{chatTitle}</p>
          </div>
        </div>

        <div className="mt-6 rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4">
          <div className="flex items-baseline justify-between gap-2">
            <div className="font-mono-num text-[34px] font-semibold leading-none tracking-tight text-white">
              {formatNumber(loadedCount)}
            </div>
            {percent !== null ? (
              <span className="font-mono-num text-[15px] font-semibold text-[#7DD3FC]">
                {percent}%
              </span>
            ) : status === 'loading' ? (
              <span className="text-[12px] font-medium text-[#9CA3AF]">идёт сбор…</span>
            ) : null}
          </div>

          <p className="mt-1.5 text-[13px] text-[#9CA3AF]">
            {hasKnownTotal
              ? `готово из ~${formatNumber(totalCount)} сообщений`
              : 'сообщений уже готово'}
          </p>

          <div className="relative mt-4 h-2.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
            {percent !== null ? (
              <div
                className={`h-full rounded-full transition-[width] duration-300 ease-out ${
                  status === 'saved' || status === 'done'
                    ? 'bg-gradient-to-r from-emerald-400 to-sky-400'
                    : 'bg-gradient-to-r from-[#0EA5E9] to-[#7DD3FC]'
                }`}
                style={{width: `${Math.max(loadedCount > 0 ? 2 : 0, percent)}%`}}
              />
            ) : (
              <div className="h-full w-2/5 animate-pulse rounded-full bg-gradient-to-r from-[#0EA5E9] via-[#7DD3FC] to-[#0EA5E9]" />
            )}
          </div>

          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#9CA3AF]">
            <span className="inline-flex items-center gap-1.5 font-mono-num">
              <Clock className="h-3.5 w-3.5 text-[#7DD3FC]" />
              {formatElapsed(elapsedSec)}
            </span>
            {speed > 0 && status === 'loading' && (
              <span className="font-mono-num">~{formatNumber(speed)} сообщ/с</span>
            )}
            {(oldestDate || newestDate) && (
              <span className="font-mono-num">
                {formatShortDate(oldestDate)} — {formatShortDate(newestDate)}
              </span>
            )}
          </div>
        </div>

        <p
          className={`mt-4 text-center text-[12.5px] leading-snug ${
            status === 'error'
              ? 'text-amber-300'
              : floodWaitSec && floodWaitSec > 0
                ? 'text-amber-200'
                : status === 'saved' || status === 'done'
                  ? 'text-emerald-300'
                  : 'text-[#CBD5E1]'
          }`}
        >
          {statusLabel}
        </p>

        {status === 'loading' && loadedCount > 0 && (
          <p className="mt-1 text-center text-[11.5px] text-[#9CA3AF]">
            Можно нажать «Скачать» прямо сейчас, чтобы сохранить уже загруженную часть чата.
          </p>
        )}

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            disabled={!canDownload}
            onClick={onDownloadNow}
            className="glass-btn-accent tap-bounce flex h-12 w-full items-center justify-center gap-2 rounded-2xl px-4 text-[14px] font-semibold text-white disabled:opacity-45 cursor-pointer"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            <span>{downloadButtonLabel}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="dark-glass-btn tap-bounce flex h-11 w-full items-center justify-center rounded-2xl px-4 text-[13.5px] font-medium text-[#E5E7EB] cursor-pointer"
          >
            {status === 'loading' ? 'Отмена' : 'Закрыть'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
