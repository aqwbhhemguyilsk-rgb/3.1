import React, {useEffect, useMemo, useState} from 'react';
import {createPortal} from 'react-dom';
import {Bell, CalendarClock, Clock, Send, X} from 'lucide-react';
import {hapticImpactLight, hapticSelection} from '../utils/native';
import {formatScheduleDateLabel} from '../services/scheduledMessagesService';

interface ScheduleMessageModalProps {
  open: boolean;
  isSavedChat?: boolean;
  previewText?: string;
  onConfirm: (scheduleDateUnix: number) => void;
  onClose: () => void;
}

function toDatetimeLocalValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

export const ScheduleMessageModal: React.FC<ScheduleMessageModalProps> = ({
  open,
  isSavedChat = false,
  previewText,
  onConfirm,
  onClose,
}) => {
  const [dateTimeValue, setDateTimeValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const defaultDate = new Date(Date.now() + 60 * 60 * 1000);
    defaultDate.setSeconds(0, 0);
    setDateTimeValue(toDatetimeLocalValue(defaultDate));
    setError(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const presets = useMemo(() => {
    if (!open) return [];
    const now = Date.now();
    const list: Array<{label: string; unix: number}> = [
      {
        label: 'Через 15 мин',
        unix: Math.floor((now + 15 * 60_000) / 1000),
      },
      {
        label: 'Через 1 час',
        unix: Math.floor((now + 60 * 60_000) / 1000),
      },
    ];

    const evening = new Date();
    evening.setHours(20, 0, 0, 0);
    if (evening.getTime() > now + 5 * 60_000) {
      list.push({
        label: 'Сегодня в 20:00',
        unix: Math.floor(evening.getTime() / 1000),
      });
    }

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(9, 0, 0, 0);
    list.push({
      label: 'Завтра в 09:00',
      unix: Math.floor(tomorrow.getTime() / 1000),
    });
    return list;
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const minValue = toDatetimeLocalValue(new Date(Date.now() + 2 * 60_000));

  const handleConfirmCustom = () => {
    const parsed = new Date(dateTimeValue);
    if (!Number.isFinite(parsed.getTime())) {
      setError('Укажите корректную дату и время');
      return;
    }
    const unix = Math.floor(parsed.getTime() / 1000);
    if (unix < Math.floor(Date.now() / 1000) + 30) {
      setError('Выберите время хотя бы на минуту позже текущего');
      return;
    }
    hapticSelection();
    onConfirm(unix);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[10020] flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm animate-backdrop-in sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isSavedChat ? 'Задать напоминание' : 'Запланировать сообщение'}
        onClick={(e) => e.stopPropagation()}
        className="glass-card w-full rounded-t-3xl border border-white/[0.12] bg-[#0b1322]/95 p-4 shadow-[0_24px_80px_rgba(0,0,0,0.65)] animate-modal-in sm:max-w-sm sm:rounded-3xl"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-sky-400/30 bg-sky-500/15 text-[#7DD3FC]">
              {isSavedChat ? (
                <Bell className="h-[18px] w-[18px]" />
              ) : (
                <CalendarClock className="h-[18px] w-[18px]" />
              )}
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-[15px] font-semibold text-[#F3F4F6]">
                {isSavedChat ? 'Задать напоминание' : 'Отложить сообщение'}
              </h3>
              <p className="truncate text-[11.5px] text-[#9CA3AF]">
                {isSavedChat
                  ? 'Telegram пришлёт уведомление в указанное время'
                  : 'Отправится автоматически в выбранное время'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              hapticImpactLight();
              onClose();
            }}
            aria-label="Закрыть"
            className="dark-glass-btn tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#D1D5DB] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {previewText && (
          <div className="mt-3 rounded-2xl border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-[12.5px] text-[#D1D5DB] line-clamp-2">
            {previewText}
          </div>
        )}

        <div className="mt-3.5 grid grid-cols-2 gap-2">
          {presets.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                hapticSelection();
                onConfirm(preset.unix);
              }}
              className="dark-glass-btn tap-bounce flex flex-col items-start rounded-2xl px-3 py-2 text-left transition hover:border-sky-400/35 hover:bg-sky-500/10 cursor-pointer"
            >
              <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[#F3F4F6]">
                <Clock className="h-3.5 w-3.5 text-[#7DD3FC]" />
                {preset.label}
              </span>
              <span className="mt-0.5 text-[10.5px] text-[#9CA3AF] font-mono-num">
                {formatScheduleDateLabel(preset.unix)}
              </span>
            </button>
          ))}
        </div>

        <div className="mt-4 space-y-2">
          <label
            htmlFor="luna-schedule-datetime"
            className="block text-[11.5px] font-medium uppercase tracking-wide text-[#9CA3AF]"
          >
            Своя дата и время
          </label>
          <input
            id="luna-schedule-datetime"
            type="datetime-local"
            min={minValue}
            value={dateTimeValue}
            onChange={(e) => {
              setDateTimeValue(e.target.value);
              setError(null);
            }}
            className="w-full rounded-2xl border border-white/[0.14] bg-white/[0.06] px-3.5 py-2.5 text-[13.5px] text-[#F3F4F6] outline-none focus:border-sky-400/50 focus:ring-2 focus:ring-sky-400/20 [color-scheme:dark]"
          />
          {error && <p className="text-[11.5px] text-rose-400">{error}</p>}
        </div>

        <button
          type="button"
          onClick={handleConfirmCustom}
          className="glass-btn-accent tap-bounce mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-2xl text-[13.5px] font-semibold text-white cursor-pointer"
        >
          <Send className="h-4 w-4" />
          <span>{isSavedChat ? 'Поставить напоминание' : 'Запланировать'}</span>
        </button>
      </div>
    </div>,
    document.body
  );
};
