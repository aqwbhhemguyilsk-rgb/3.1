import React, {useEffect, useMemo, useState} from 'react';
import ReactDOM from 'react-dom';
import {Cake, Gift, Loader2, Send, Star, User as UserIcon, X} from 'lucide-react';
import type {AvailableStarGift} from '../types/telegram';
import {
  fetchAvailableStarGifts,
  fetchStarsBalance,
  sendStarGiftToFriend,
  telegramService,
} from '../services/telegramClient';
import {
  pluralAgeRu,
  type ContactBirthdayItem,
} from '../services/birthdayService';
import {hapticSelection, pushBackHandler, triggerHaptic} from '../utils/native';
import {Avatar} from './Avatar';
import {StarGiftMedia} from './StarGiftMedia';

interface BirthdayGiftModalProps {
  open: boolean;
  contacts: ContactBirthdayItem[];
  initialUserId?: string;
  onClose: () => void;
  onOpenProfile?: (userId: string, title?: string) => void;
  onNotify?: (msg: string) => void;
}

export const BirthdayGiftModal: React.FC<BirthdayGiftModalProps> = ({
  open,
  contacts,
  initialUserId,
  onClose,
  onOpenProfile,
  onNotify,
}) => {
  const [selectedUserId, setSelectedUserId] = useState<string>(
    initialUserId || contacts[0]?.userId || ''
  );
  const [gifts, setGifts] = useState<AvailableStarGift[]>([]);
  const [balance, setBalance] = useState<number>(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedGiftId, setSelectedGiftId] = useState<string | null>(null);
  const [message, setMessage] = useState('С днём рождения! 🎉');
  const [hideName, setHideName] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelectedUserId(initialUserId || contacts[0]?.userId || '');
    setSelectedGiftId(null);
    setMessage('С днём рождения! 🎉');
    setHideName(false);
    setLoadError(null);
  }, [open, initialUserId, contacts]);

  useEffect(() => {
    if (!open) return;
    const unregister = pushBackHandler(() => {
      onClose();
      return true;
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      unregister();
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const client = telegramService.getRawClient();
    if (!client) {
      setLoadError('Нет подключения к Telegram');
      return;
    }

    setLoading(true);
    setLoadError(null);
    Promise.all([fetchAvailableStarGifts(client), fetchStarsBalance(client)])
      .then(([catalog, starsBal]) => {
        if (cancelled) return;
        const sorted = [...catalog].sort((a, b) => {
          const aBday = a.birthday ? 1 : 0;
          const bBday = b.birthday ? 1 : 0;
          if (aBday !== bBday) return bBday - aBday;
          return a.stars - b.stars;
        });
        setGifts(sorted);
        setBalance(typeof starsBal === 'number' ? starsBal : 0);
        if (sorted.length === 0) {
          setLoadError('Каталог подарков сейчас пуст');
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : 'Не удалось загрузить подарки'
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  const activeContact = useMemo(
    () =>
      contacts.find((c) => c.userId === selectedUserId) ?? contacts[0] ?? null,
    [contacts, selectedUserId]
  );

  const selectedGift = useMemo(
    () => gifts.find((g) => g.id === selectedGiftId) ?? null,
    [gifts, selectedGiftId]
  );

  if (!open || !activeContact || typeof document === 'undefined') return null;

  const canAfford = selectedGift ? balance >= selectedGift.stars : false;

  const handleSend = async () => {
    if (!selectedGift || sending) return;
    if (!canAfford) {
      onNotify?.('Недостаточно звёзд на балансе');
      return;
    }
    const client = telegramService.getRawClient();
    if (!client) {
      onNotify?.('Нет подключения к Telegram');
      return;
    }
    setSending(true);
    try {
      await sendStarGiftToFriend(
        client,
        activeContact.userId,
        selectedGift.id,
        message.trim(),
        hideName,
        false
      );
      triggerHaptic('medium');
      setBalance((prev) => Math.max(0, prev - selectedGift.stars));
      setSelectedGiftId(null);
      onNotify?.(
        `Подарок отправлен ${activeContact.fullName} за ${selectedGift.stars} ⭐`
      );
      onClose();
    } catch (err: unknown) {
      triggerHaptic('medium');
      onNotify?.(
        err instanceof Error ? err.message : 'Не удалось отправить подарок'
      );
    } finally {
      setSending(false);
    }
  };

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[10020] flex items-end justify-center bg-black/60 p-3 backdrop-blur-xl sm:items-center sm:p-5 animate-backdrop-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="День рождения контакта"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[86dvh] w-full max-w-[440px] flex-col overflow-hidden rounded-[28px] border border-white/[0.16] bg-[rgba(12,15,22,0.88)] shadow-[0_24px_64px_rgba(0,0,0,0.75),inset_0_1px_1px_rgba(255,255,255,0.22)] backdrop-blur-2xl animate-modal-in"
      >
        {/* Header */}
        <div className="relative flex items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-pink-400/35 bg-pink-500/20 text-pink-200">
              <Cake className="h-[18px] w-[18px]" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold text-white">
                День рождения
              </h2>
              <div className="flex items-center gap-1.5 text-[11.5px] text-amber-300/90">
                <Star className="h-3 w-3 fill-amber-300 text-amber-300" />
                <span className="font-mono-num">
                  Баланс: {balance.toLocaleString('ru-RU')}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="dark-glass-btn tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 space-y-4 tg-scroll">
          {/* Contact switcher when several contacts celebrate today */}
          {contacts.length > 1 && (
            <div className="flex gap-1.5 overflow-x-auto pb-1 tg-scroll">
              {contacts.map((c) => {
                const active = c.userId === activeContact.userId;
                return (
                  <button
                    key={c.userId}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setSelectedUserId(c.userId);
                    }}
                    className={`tap-bounce flex shrink-0 items-center gap-2 rounded-full border px-2.5 py-1 text-[12px] font-medium transition cursor-pointer ${
                      active
                        ? 'border-pink-400/50 bg-pink-500/20 text-white'
                        : 'border-white/[0.1] bg-white/[0.04] text-white/65 hover:text-white'
                    }`}
                  >
                    <Avatar id={c.userId} title={c.fullName} size="xs" />
                    <span className="max-w-[120px] truncate">{c.firstName}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Birthday contact card */}
          <div className="flex items-center justify-between gap-3 rounded-[22px] border border-white/[0.11] bg-white/[0.06] p-3.5 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar id={activeContact.userId} title={activeContact.fullName} size="md" />
              <div className="min-w-0">
                <div className="truncate text-[15px] font-semibold text-white">
                  {activeContact.fullName}
                </div>
                <div className="mt-0.5 text-[12px] text-pink-200/85">
                  Сегодня отмечает день рождения
                  {activeContact.age ? ` · ${pluralAgeRu(activeContact.age)}` : ''}
                </div>
              </div>
            </div>
            {onOpenProfile && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenProfile(activeContact.userId, activeContact.fullName);
                }}
                aria-label="Открыть профиль"
                title="Открыть профиль"
                className="dark-glass-btn tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#7DD3FC] cursor-pointer"
              >
                <UserIcon className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Gift catalog */}
          <div>
            <div className="mb-2 flex items-center justify-between px-0.5">
              <span className="text-[12px] font-medium text-white/65">
                Выберите подарок
              </span>
              {selectedGift && (
                <span className="text-[11.5px] font-medium text-amber-300">
                  Выбрано: {selectedGift.stars} ⭐
                </span>
              )}
            </div>

            {loading ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-[22px] border border-white/[0.08] bg-white/[0.03] py-10 text-white/55">
                <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
                <span className="text-[12.5px]">Загрузка подарков…</span>
              </div>
            ) : loadError ? (
              <div className="rounded-[22px] border border-white/[0.1] bg-white/[0.04] px-4 py-6 text-center text-[13px] text-white/65">
                {loadError}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {gifts.map((gift) => {
                  const selected = gift.id === selectedGiftId;
                  return (
                    <button
                      key={gift.id}
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setSelectedGiftId(selected ? null : gift.id);
                      }}
                      className={`tap-bounce relative flex flex-col items-center gap-1.5 rounded-[18px] border p-2.5 transition cursor-pointer ${
                        selected
                          ? 'border-sky-400/70 bg-sky-500/20 shadow-[0_0_0_1px_rgba(56,189,248,0.4)]'
                          : 'border-white/[0.09] bg-white/[0.04] hover:bg-white/[0.08]'
                      }`}
                    >
                      {gift.birthday && (
                        <span className="absolute right-1.5 top-1.5 rounded-full bg-pink-500/30 px-1.5 py-0.5 text-[9px] font-semibold text-pink-100">
                          ДР
                        </span>
                      )}
                      <div className="flex h-12 w-12 items-center justify-center">
                        <StarGiftMedia
                          docKey={gift.docKey}
                          fallbackEmoji={gift.fallbackEmoji || '🎁'}
                          className="h-12 w-12"
                        />
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-black/35 px-2 py-0.5 text-[11px] font-semibold text-amber-200 font-mono-num">
                        <Star className="h-3 w-3 fill-amber-300 text-amber-300" />
                        {gift.stars}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Gift message & anonymous option */}
          {selectedGift && (
            <div className="space-y-2.5 rounded-[22px] border border-white/[0.11] bg-white/[0.05] p-3.5">
              <textarea
                rows={2}
                maxLength={255}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Подпись к подарку…"
                className="w-full resize-none rounded-xl border border-white/[0.12] bg-black/35 px-3 py-2 text-[13px] text-white placeholder:text-white/40 outline-none focus:border-sky-400/55"
              />
              <label className="flex items-center gap-2 text-[12.5px] text-white/75 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hideName}
                  onChange={(e) => setHideName(e.target.checked)}
                  className="accent-sky-400"
                />
                <span>Скрыть моё имя (анонимный подарок)</span>
              </label>
            </div>
          )}
        </div>

        {/* Footer action */}
        <div className="border-t border-white/[0.08] px-4 py-3 safe-pb">
          <button
            type="button"
            disabled={!selectedGift || sending || !canAfford}
            onClick={() => void handleSend()}
            className="luna-liquid-cta flex h-11 w-full items-center justify-center gap-2 rounded-2xl text-[14px] font-semibold text-white disabled:opacity-45 cursor-pointer"
          >
            {sending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : selectedGift ? (
              <Send className="h-4 w-4" />
            ) : (
              <Gift className="h-4 w-4" />
            )}
            <span>
              {!selectedGift
                ? 'Выберите подарок'
                : !canAfford
                  ? `Недостаточно звёзд (нужно ${selectedGift.stars} ⭐)`
                  : `Подарить за ${selectedGift.stars} ⭐`}
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
