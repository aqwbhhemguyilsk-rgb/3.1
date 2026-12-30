import React, {useCallback, useEffect, useState} from 'react';
import {createPortal} from 'react-dom';
import {Bell, CalendarClock, Loader2, RefreshCw, Send, Trash2, X} from 'lucide-react';
import {
  deleteScheduledMessages,
  fetchScheduledMessages,
  formatScheduleDateLabel,
  sendScheduledMessagesNow,
  type ScheduledMessageItem,
} from '../services/scheduledMessagesService';
import {hapticImpactLight, hapticSelection, pushBackHandler} from '../utils/native';

interface ScheduledMessagesModalProps {
  open: boolean;
  chatId: string;
  chatTitle: string;
  isSavedChat?: boolean;
  onClose: () => void;
  onCountChange?: (count: number) => void;
  onNotify?: (msg: string) => void;
}

export const ScheduledMessagesModal: React.FC<ScheduledMessagesModalProps> = ({
  open,
  chatId,
  chatTitle,
  isSavedChat = false,
  onClose,
  onCountChange,
  onNotify,
}) => {
  const [items, setItems] = useState<ScheduledMessageItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const onCountChangeRef = React.useRef(onCountChange);
  onCountChangeRef.current = onCountChange;
  const onNotifyRef = React.useRef(onNotify);
  onNotifyRef.current = onNotify;

  const loadList = useCallback(async () => {
    if (!chatId) return;
    setLoading(true);
    try {
      const list = await fetchScheduledMessages(chatId);
      setItems(list);
      onCountChangeRef.current?.(list.length);
    } catch {
      onNotifyRef.current?.('Не удалось загрузить отложенные сообщения');
    } finally {
      setLoading(false);
    }
  }, [chatId]);

  useEffect(() => {
    if (!open) return;
    void loadList();
  }, [open, loadList]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    const removeBack = pushBackHandler(() => {
      onClose();
      return true;
    });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      removeBack();
    };
  }, [open, onClose]);

  const handleSendNow = async (item: ScheduledMessageItem) => {
    if (busyId !== null) return;
    hapticSelection();
    setBusyId(item.id);
    try {
      await sendScheduledMessagesNow(chatId, [item.id]);
      setItems((prev) => {
        const next = prev.filter((x) => x.id !== item.id);
        onCountChangeRef.current?.(next.length);
        return next;
      });
      onNotifyRef.current?.('Сообщение отправлено сейчас');
    } catch {
      onNotifyRef.current?.('Не удалось отправить сообщение');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: ScheduledMessageItem) => {
    if (busyId !== null) return;
    hapticImpactLight();
    setBusyId(item.id);
    try {
      await deleteScheduledMessages(chatId, [item.id]);
      setItems((prev) => {
        const next = prev.filter((x) => x.id !== item.id);
        onCountChangeRef.current?.(next.length);
        return next;
      });
      onNotifyRef.current?.(isSavedChat ? 'Напоминание удалено' : 'Отложенное сообщение удалено');
    } catch {
      onNotifyRef.current?.('Не удалось удалить');
    } finally {
      setBusyId(null);
    }
  };

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[10010] flex items-end justify-center bg-black/70 backdrop-blur-sm animate-backdrop-in sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isSavedChat ? 'Напоминания' : 'Отложенные сообщения'}
        onClick={(e) => e.stopPropagation()}
        className="glass-card flex max-h-[82vh] w-full flex-col overflow-hidden rounded-t-3xl border border-white/[0.12] bg-[#0b1322]/95 shadow-[0_24px_80px_rgba(0,0,0,0.65)] animate-modal-in sm:max-h-[76vh] sm:max-w-md sm:rounded-3xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-sky-400/30 bg-sky-500/15 text-[#7DD3FC]">
              {isSavedChat ? (
                <Bell className="h-[18px] w-[18px]" />
              ) : (
                <CalendarClock className="h-[18px] w-[18px]" />
              )}
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-[15.5px] font-semibold text-[#F3F4F6]">
                {isSavedChat ? 'Напоминания' : 'Отложенные сообщения'}
              </h3>
              <p className="truncate text-[11.5px] text-[#9CA3AF]">
                {chatTitle}
                {items.length > 0 ? ` · ${items.length}` : ''}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadList()}
              aria-label="Обновить список"
              className="dark-glass-btn tap-bounce flex h-9 w-9 items-center justify-center rounded-full text-[#D1D5DB] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="dark-glass-btn tap-bounce flex h-9 w-9 items-center justify-center rounded-full text-[#D1D5DB] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 tg-scroll">
          {loading && items.length === 0 ? (
            <div className="flex min-h-[200px] items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-[#38BDF8]" />
            </div>
          ) : items.length === 0 ? (
            <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 px-4 text-center">
              {isSavedChat ? (
                <Bell className="h-8 w-8 text-white/25" />
              ) : (
                <CalendarClock className="h-8 w-8 text-white/25" />
              )}
              <div className="text-[14px] font-medium text-[#E5E7EB]">
                {isSavedChat
                  ? 'Активных напоминаний нет'
                  : 'Отложенных сообщений нет'}
              </div>
              <div className="max-w-[260px] text-[12px] text-[#9CA3AF]">
                Зажмите кнопку отправки в чате, чтобы{' '}
                {isSavedChat ? 'задать напоминание' : 'запланировать сообщение'}
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {items.map((item) => {
                const isBusy = busyId === item.id;
                return (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-white/[0.1] bg-white/[0.04] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/25 bg-sky-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#7DD3FC] font-mono-num">
                        <CalendarClock className="h-3 w-3" />
                        {formatScheduleDateLabel(item.date)}
                      </span>
                      {item.mediaLabel && (
                        <span className="text-[11px] text-[#9CA3AF]">
                          {item.mediaLabel}
                        </span>
                      )}
                    </div>

                    <p className="whitespace-pre-wrap break-words text-[13.5px] leading-snug text-[#F3F4F6]">
                      {item.text || item.mediaLabel || 'Сообщение'}
                    </p>

                    <div className="flex items-center justify-end gap-2 pt-0.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSendNow(item)}
                        className="dark-glass-btn tap-bounce inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-[12px] font-medium text-[#7DD3FC] disabled:opacity-50 cursor-pointer"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        <span>Отправить сейчас</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(item)}
                        className="dark-glass-btn tap-bounce inline-flex h-8 items-center gap-1.5 rounded-xl border-rose-500/25 bg-rose-500/10 px-3 text-[12px] font-medium text-rose-300 disabled:opacity-50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Удалить</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
