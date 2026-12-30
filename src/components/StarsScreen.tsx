import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {formatDateTimeWithPref, useShowTimeSeconds} from '../utils/timeFormat';
import {
  ArrowLeft,
  ChevronRight,
  Copy,
  Gift,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  AvailableStarGift,
  StarsSubscriptionItem,
  StarsTransactionItem,
} from '../types/telegram';
import {
  fetchAvailableStarGifts,
  fetchStarsBalanceAndHistory,
  fetchStarsSubscriptions,
  fetchTelegramContacts,
  sendStarGiftToFriend,
  telegramService,
  type TelegramContactItem,
} from '../services/telegramClient';
import {pushBackHandler, triggerHaptic} from '../utils/native';
import {Avatar} from './Avatar';
import {StarGiftMedia} from './StarGiftMedia';
import {TgEmoji, TgStarIcon} from './TgEmoji';

type StarsTab = 'gifts' | 'history';
type StarsView = 'overview' | 'gifts';
type HistoryType = 'all' | 'in' | 'out';

interface StarsScreenProps {
  initialBalance?: number;
  initialTab?: StarsTab;
  onBack: () => void;
  onNotify?: (msg: string) => void;
}

interface SelfProfileBrief {
  id: string;
  fullName: string;
  username?: string;
}

function formatTxDate(unixSec: number, showSeconds?: boolean): string {
  if (!unixSec) return '';
  try {
    return formatDateTimeWithPref(
      unixSec,
      {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      },
      showSeconds,
      'ru-RU'
    );
  } catch {
    return '';
  }
}

function formatSubDate(unixSec: number): string {
  if (!unixSec) return '';
  try {
    const d = new Date(unixSec * 1000);
    const datePart = d.toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'short',
    });
    const timePart = d.toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
    });
    return `${datePart} в ${timePart}`;
  } catch {
    return '';
  }
}

function formatStarValue(value: number): string {
  const abs = Math.abs(value);
  return abs.toLocaleString('ru-RU', {
    maximumFractionDigits: 2,
  });
}

const GoldStarIcon: React.FC<{className?: string}> = ({className = 'h-4 w-4'}) => (
  <TgStarIcon className={className} variant="gold" />
);

export const StarsScreen: React.FC<StarsScreenProps> = ({
  initialBalance,
  initialTab = 'history',
  onBack,
  onNotify,
}) => {
  const showSeconds = useShowTimeSeconds();
  const [view, setView] = useState<StarsView>(
    initialTab === 'gifts' ? 'gifts' : 'overview'
  );
  const [balance, setBalance] = useState<number>(initialBalance ?? 0);
  const [balanceLoaded, setBalanceLoaded] = useState<boolean>(
    typeof initialBalance === 'number'
  );
  const [refreshing, setRefreshing] = useState(false);

  // Overview state
  const [subscriptions, setSubscriptions] = useState<StarsSubscriptionItem[]>([]);
  const [subsLoading, setSubsLoading] = useState(false);
  const [transactions, setTransactions] = useState<StarsTransactionItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyType, setHistoryType] = useState<HistoryType>('all');
  const [selectedTx, setSelectedTx] = useState<StarsTransactionItem | null>(null);

  // Gifts state
  const [selfProfile, setSelfProfile] = useState<SelfProfileBrief | null>(null);
  const [contacts, setContacts] = useState<TelegramContactItem[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [contactSearch, setContactSearch] = useState('');
  const [selectedSelf, setSelectedSelf] = useState(false);
  const [selectedFriend, setSelectedFriend] = useState<TelegramContactItem | null>(null);
  const [availableGifts, setAvailableGifts] = useState<AvailableStarGift[]>([]);
  const [giftsLoading, setGiftsLoading] = useState(false);
  const [selectedGift, setSelectedGift] = useState<AvailableStarGift | null>(null);
  const [giftMessage, setGiftMessage] = useState('');
  const [hideName, setHideName] = useState(false);
  const [sendingGift, setSendingGift] = useState(false);

  const loadBalanceHistoryAndSubs = useCallback(async (showSpinner = true) => {
    const client = telegramService.getRawClient();
    if (!client) return;
    if (showSpinner) {
      setHistoryLoading(true);
      setSubsLoading(true);
    }
    try {
      const [data, subs] = await Promise.all([
        fetchStarsBalanceAndHistory(client),
        fetchStarsSubscriptions(client),
      ]);
      setBalance(data.balance);
      setBalanceLoaded(true);
      setTransactions(data.transactions);
      setSubscriptions(subs);
    } finally {
      if (showSpinner) {
        setHistoryLoading(false);
        setSubsLoading(false);
      }
    }
  }, []);

  const loadGiftsAndContacts = useCallback(async () => {
    const client = telegramService.getRawClient();
    if (!client) return;
    setGiftsLoading(true);
    setContactsLoading(true);
    try {
      const [giftList, contactList, me] = await Promise.all([
        fetchAvailableStarGifts(client),
        fetchTelegramContacts(client),
        client.getMe().catch(() => null),
      ]);
      setAvailableGifts(giftList);
      setContacts(contactList);
      if (me) {
        const meRec = me as {
          id?: {toString: () => string};
          firstName?: string;
          lastName?: string;
          username?: string;
        };
        const id = meRec.id ? meRec.id.toString() : 'self';
        const fullName =
          [meRec.firstName, meRec.lastName].filter(Boolean).join(' ').trim() ||
          (meRec.username ? `@${meRec.username}` : 'Вы');
        setSelfProfile({
          id,
          fullName,
          username: meRec.username,
        });
      }
    } finally {
      setGiftsLoading(false);
      setContactsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBalanceHistoryAndSubs(true);
    void loadGiftsAndContacts();
  }, [loadBalanceHistoryAndSubs, loadGiftsAndContacts]);

  useEffect(() => {
    if (!selectedTx) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedTx(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selectedTx]);

  const backRef = useRef({
    selectedTx,
    selectedGift,
    selectedFriend,
    selectedSelf,
    view,
    initialTab,
    onBack,
  });
  backRef.current = {
    selectedTx,
    selectedGift,
    selectedFriend,
    selectedSelf,
    view,
    initialTab,
    onBack,
  };

  useEffect(() => {
    return pushBackHandler(() => {
      const r = backRef.current;
      if (r.selectedTx) {
        setSelectedTx(null);
        return true;
      }
      if (r.selectedGift) {
        setSelectedGift(null);
        return true;
      }
      if (r.selectedFriend || r.selectedSelf) {
        setSelectedFriend(null);
        setSelectedSelf(false);
        return true;
      }
      if (r.view === 'gifts' && r.initialTab !== 'gifts') {
        setView('overview');
        return true;
      }
      r.onBack();
      return true;
    });
  }, []);

  const handleCopyTxId = useCallback(async (id: string) => {
    triggerHaptic('selection');
    try {
      await navigator.clipboard.writeText(id);
      onNotify?.('ID транзакции скопирован');
    } catch {
      onNotify?.('Не удалось скопировать ID');
    }
  }, [onNotify]);

  const handleRefresh = async () => {
    if (refreshing) return;
    triggerHaptic('light');
    setRefreshing(true);
    try {
      await loadBalanceHistoryAndSubs(false);
      if (view === 'gifts') await loadGiftsAndContacts();
    } finally {
      setRefreshing(false);
    }
  };

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        (c.username ? `@${c.username}`.toLowerCase().includes(q) : false)
    );
  }, [contacts, contactSearch]);

  const hasRecipient = selectedSelf || Boolean(selectedFriend);

  const handleSelectSelf = () => {
    triggerHaptic('selection');
    setSelectedFriend(null);
    setSelectedSelf(true);
  };

  const handleClearRecipient = () => {
    triggerHaptic('light');
    setSelectedSelf(false);
    setSelectedFriend(null);
  };

  const handleSendGift = async () => {
    if (!hasRecipient || !selectedGift || sendingGift) return;
    if (balance < selectedGift.stars) {
      onNotify?.('Недостаточно звёзд на балансе');
      return;
    }
    const client = telegramService.getRawClient();
    if (!client) {
      onNotify?.('Нет подключения к Telegram');
      return;
    }
    setSendingGift(true);
    try {
      await sendStarGiftToFriend(
        client,
        selectedSelf ? 'self' : selectedFriend!.id,
        selectedGift.id,
        giftMessage,
        hideName,
        selectedSelf
      );
      triggerHaptic('medium');
      onNotify?.(
        selectedSelf
          ? `Подарок отправлен себе за ${selectedGift.stars} ⭐`
          : `Подарок отправлен ${selectedFriend!.fullName} за ${selectedGift.stars} ⭐`
      );
      setGiftMessage('');
      setSelectedGift(null);
      await loadBalanceHistoryAndSubs(false);
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Не удалось отправить подарок'
      );
    } finally {
      setSendingGift(false);
    }
  };

  const visibleTransactions = useMemo(() => {
    if (historyType === 'in') return transactions.filter((t) => t.isIncoming);
    if (historyType === 'out') return transactions.filter((t) => !t.isIncoming);
    return transactions;
  }, [transactions, historyType]);

  return (
    <aside className="flex h-full w-full flex-col bg-[#1B1E24] text-[#ECEFF4] border-r border-white/[0.07] safe-pt safe-pl animate-modal-in">
      {/* Header matching Telegram Stars layout in gray-white-dark palette */}
      <div className="flex shrink-0 items-center justify-between gap-2 bg-[#232730] px-3.5 py-2.5 border-b border-white/[0.08]">
        <div className="flex min-w-0 items-center gap-2.5">
          {view === 'gifts' ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setView('overview');
              }}
              aria-label="Назад к звёздам"
              className="tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#C8D0DC] transition-colors hover:bg-white/[0.08] cursor-pointer"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onBack();
              }}
              aria-label="Закрыть меню звёзд"
              className="tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#C8D0DC] transition-colors hover:bg-white/[0.08] cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          )}
          <h1 className="truncate text-[17px] font-semibold tracking-[-0.01em] text-[#F1F3F6]">
            {view === 'gifts' ? 'Подарить звёзды' : 'Telegram Stars'}
          </h1>
        </div>

        {/* Right Balance readout (tap to refresh, strictly NO top-up / buy buttons) */}
        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          title="Обновить баланс"
          className="tap-bounce flex shrink-0 flex-col items-end rounded-xl px-2 py-1 text-right transition-colors hover:bg-white/[0.06] disabled:opacity-70 cursor-pointer"
        >
          <span className="flex items-center gap-1 text-[11px] leading-none font-medium text-[#9AA3B2]">
            {refreshing && <RefreshCw className="h-2.5 w-2.5 animate-spin text-[#5EB5F7]" />}
            <span>Баланс</span>
          </span>
          <span className="mt-0.5 flex items-center gap-1 font-mono-num text-[15px] font-semibold leading-tight text-[#F1F3F6]">
            <GoldStarIcon className="h-4 w-4" />
            <span>{balanceLoaded ? formatStarValue(balance) : '…'}</span>
          </span>
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-3 pt-3 pb-[106px] tg-scroll">
        {/* VIEW 1: OVERVIEW (Subscriptions + Filter Pills + Transactions) */}
        {view === 'overview' && (
          <div className="space-y-3">
            {/* Gift Stars to Friends row card */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setView('gifts');
              }}
              className="tap-bounce flex w-full items-center gap-3.5 rounded-2xl border border-white/[0.08] bg-[#262A33] px-4 py-3.5 text-left shadow-[0_2px_10px_rgba(0,0,0,0.16)] transition-colors hover:bg-[#2C313C] cursor-pointer"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#5EB5F7]/15 text-[#78C2F8]">
                <Gift className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-medium text-[#ECEFF4]">
                  Подарить звёзды друзьям
                </div>
                <div className="text-[12px] text-[#8F98A8]">
                  Другу или самому себе
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#7A8393]" />
            </button>

            {/* My Subscriptions card */}
            <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#262A33] shadow-[0_2px_10px_rgba(0,0,0,0.16)]">
              <div className="px-4 pt-3.5 pb-1.5 text-[14px] font-semibold text-[#64B5F6]">
                Мои подписки
              </div>

              {subsLoading && subscriptions.length === 0 ? (
                <div className="flex items-center gap-2 px-4 py-3.5 text-[13px] text-[#9AA3B2]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#64B5F6]" />
                  <span>Загрузка подписок…</span>
                </div>
              ) : subscriptions.length === 0 ? (
                <div className="px-4 pb-3.5 pt-1 text-[13px] text-[#8F98A8]">
                  Активных подписок за звёзды нет
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {subscriptions.map((sub) => {
                    const isExpired = sub.untilDate > 0 && sub.untilDate * 1000 < Date.now();
                    return (
                      <div
                        key={sub.id}
                        className="flex items-center gap-3 px-4 py-3"
                      >
                        {sub.peerId ? (
                          <Avatar id={sub.peerId} title={sub.title} size="md" />
                        ) : (
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#3A4354] text-[14px] font-semibold text-[#ECEFF4]">
                            {sub.title.slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[14.5px] font-semibold text-[#ECEFF4]">
                            {sub.title}
                          </div>
                          {sub.canceled ? (
                            <div className="text-[12.5px] font-medium text-[#EF7A7A]">
                              отменена
                            </div>
                          ) : sub.missingBalance ? (
                            <div className="text-[12.5px] font-medium text-[#F0B462]">
                              недостаточно звёзд
                            </div>
                          ) : (
                            <div className="text-[12.5px] font-medium text-[#5DD38C]">
                              активна
                            </div>
                          )}
                          {sub.untilDate > 0 && (
                            <div className="text-[12px] text-[#8F98A8]">
                              {isExpired || sub.canceled ? 'истекла ' : 'продлится '}
                              {formatSubDate(sub.untilDate)}
                            </div>
                          )}
                        </div>
                        {sub.amount > 0 && (
                          <div className="flex shrink-0 items-center gap-1 font-mono-num text-[13px] font-medium text-[#CBD2DD]">
                            <span>{sub.amount}</span>
                            <GoldStarIcon className="h-3.5 w-3.5" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Segmented filter pills bar (All Transactions | Incoming | Outgoing) */}
            <div className="flex items-center gap-1 rounded-2xl border border-white/[0.08] bg-[#262A33] p-1 shadow-[0_2px_10px_rgba(0,0,0,0.14)]">
              {(
                [
                  {id: 'all', label: 'Все операции'},
                  {id: 'in', label: 'Входящие'},
                  {id: 'out', label: 'Исходящие'},
                ] as const
              ).map((item) => {
                const active = historyType === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setHistoryType(item.id);
                    }}
                    className={`tap-bounce flex-1 rounded-xl px-2 py-2 text-[12.5px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#5EB5F7]/20 text-[#86CCFF]'
                        : 'text-[#9AA3B2] hover:bg-white/[0.05] hover:text-[#D5DBE5]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {/* Grouped transactions card */}
            <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#262A33] shadow-[0_2px_10px_rgba(0,0,0,0.16)]">
              {historyLoading && transactions.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-[#9AA3B2]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#64B5F6]" />
                  <span>Загрузка операций…</span>
                </div>
              ) : visibleTransactions.length === 0 ? (
                <div className="px-4 py-12 text-center text-[13px] text-[#8F98A8]">
                  Операций пока нет
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {visibleTransactions.map((tx) => {
                    const showGiftBadge = Boolean(
                      tx.isGift && (tx.giftDocKey || tx.giftImageUrl || tx.giftEmoji)
                    );
                    return (
                      <button
                        key={tx.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setSelectedTx(tx);
                        }}
                        className="tap-bounce flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[0.05] active:bg-white/[0.08] cursor-pointer"
                      >
                        {/* Circular icon / authentic Star Gift sticker / avatar */}
                        {showGiftBadge ? (
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-[#6D5CE7]/45 via-[#8B6CE8]/30 to-[#3B4252] leading-none">
                            {tx.giftDocKey || tx.giftImageUrl ? (
                              <StarGiftMedia
                                docKey={tx.giftDocKey}
                                imageUrl={tx.giftImageUrl}
                                isVideoSticker={tx.giftIsVideo}
                                isTgsSticker={tx.giftIsTgsSticker}
                                alt={tx.description}
                                className="h-9 w-9 object-contain"
                              />
                            ) : (
                              <TgEmoji emoji={tx.giftEmoji || '🎁'} size={24} />
                            )}
                          </div>
                        ) : tx.peerId ? (
                          <Avatar id={tx.peerId} title={tx.peerName} size="md" />
                        ) : (
                          <div
                            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[16px] font-semibold ${
                              tx.isIncoming
                                ? 'bg-[#35463E] text-[#7CE0A3]'
                                : 'bg-[#343A46] text-[#B8C2D1]'
                            }`}
                          >
                            {tx.isGift ? (
                              <TgEmoji emoji="🎁" size={22} />
                            ) : tx.isReaction ? (
                              <GoldStarIcon className="h-5 w-5" />
                            ) : (
                              tx.peerName.slice(0, 2).toUpperCase()
                            )}
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[14.5px] font-semibold text-[#ECEFF4]">
                            {tx.peerName}
                          </div>
                          <div className="truncate text-[12.5px] text-[#9AA3B2]">
                            {tx.description}
                          </div>
                          <div className="mt-0.5 text-[11.5px] text-[#7A8393]">
                            {formatTxDate(tx.date, showSeconds)}
                          </div>
                        </div>

                        <div
                          className={`flex shrink-0 items-center gap-1 font-mono-num text-[14px] font-semibold ${
                            tx.isIncoming ? 'text-[#5DD38C]' : 'text-[#EF7A7A]'
                          }`}
                        >
                          <span>
                            {tx.isIncoming ? '+' : '-'}
                            {formatStarValue(tx.stars)}
                          </span>
                          <GoldStarIcon className="h-3.5 w-3.5" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* VIEW 2: GIFT STARS (with «Подарить самому себе») */}
        {view === 'gifts' && (
          <div className="space-y-3">
            {/* Step 1: Recipient (Self + Friends) */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#262A33] p-3.5 shadow-[0_2px_10px_rgba(0,0,0,0.16)]">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-[13.5px] font-semibold text-[#ECEFF4]">
                  1. Кому подарить
                </span>
                {hasRecipient && (
                  <button
                    type="button"
                    onClick={handleClearRecipient}
                    className="text-[12px] font-medium text-[#64B5F6] cursor-pointer"
                  >
                    Сменить
                  </button>
                )}
              </div>

              {hasRecipient ? (
                <div className="flex items-center gap-3 rounded-xl border border-[#5EB5F7]/30 bg-[#5EB5F7]/10 px-3 py-2.5">
                  {selectedSelf ? (
                    selfProfile ? (
                      <Avatar
                        id={selfProfile.id}
                        title={selfProfile.fullName}
                        size="sm"
                      />
                    ) : (
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#5EB5F7]/25 text-[#86CCFF]">
                        <Sparkles className="h-4 w-4" />
                      </span>
                    )
                  ) : (
                    <Avatar
                      id={selectedFriend!.id}
                      title={selectedFriend!.fullName}
                      online={selectedFriend!.isOnline}
                      size="sm"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-medium text-[#F1F3F6]">
                      {selectedSelf
                        ? 'Самому себе'
                        : selectedFriend!.fullName}
                    </div>
                    <div className="truncate text-[12px] text-[#9AA3B2]">
                      {selectedSelf
                        ? selfProfile?.username
                          ? `@${selfProfile.username}`
                          : selfProfile?.fullName || 'Ваш профиль Telegram'
                        : selectedFriend!.username
                          ? `@${selectedFriend!.username}`
                          : selectedFriend!.statusText}
                    </div>
                  </div>
                  <UserCheck className="h-4 w-4 shrink-0 text-[#64B5F6]" />
                </div>
              ) : (
                <div className="space-y-2">
                  {/* Prominent Gift to Myself button */}
                  <button
                    type="button"
                    onClick={handleSelectSelf}
                    className="tap-bounce flex min-h-[52px] w-full items-center gap-3 rounded-xl border border-[#5EB5F7]/25 bg-[#5EB5F7]/10 px-3 py-2 text-left transition-colors hover:bg-[#5EB5F7]/16 cursor-pointer"
                  >
                    {selfProfile ? (
                      <Avatar
                        id={selfProfile.id}
                        title={selfProfile.fullName}
                        size="sm"
                      />
                    ) : (
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#5EB5F7]/20 text-[#86CCFF]">
                        <Sparkles className="h-4 w-4" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-semibold text-[#86CCFF]">
                        Подарить самому себе
                      </div>
                      <div className="truncate text-[11.5px] text-[#9AA3B2]">
                        {selfProfile?.username
                          ? `@${selfProfile.username}`
                          : selfProfile?.fullName || 'Подарок в ваш профиль'}
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#64B5F6]/80" />
                  </button>

                  {/* Search friends */}
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A8393]" />
                    <input
                      type="text"
                      value={contactSearch}
                      onChange={(e) => setContactSearch(e.target.value)}
                      placeholder="Поиск контакта…"
                      className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#1F232B] pl-9 pr-3 text-[13.5px] text-[#ECEFF4] placeholder-[#7A8393] outline-none focus:border-[#5EB5F7]/45"
                    />
                  </div>

                  {contactsLoading ? (
                    <div className="flex items-center justify-center gap-2 py-5 text-[12.5px] text-[#9AA3B2]">
                      <Loader2 className="h-4 w-4 animate-spin text-[#64B5F6]" />
                      <span>Загрузка контактов…</span>
                    </div>
                  ) : filteredContacts.length === 0 ? (
                    <p className="py-3 text-center text-[12.5px] text-[#8F98A8]">
                      Контакты не найдены
                    </p>
                  ) : (
                    <div className="max-h-44 space-y-0.5 overflow-y-auto pr-0.5 tg-scroll">
                      {filteredContacts.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            triggerHaptic('selection');
                            setSelectedSelf(false);
                            setSelectedFriend(c);
                          }}
                          className="tap-bounce flex min-h-[48px] w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-white/[0.05] cursor-pointer"
                        >
                          <Avatar
                            id={c.id}
                            title={c.fullName}
                            online={c.isOnline}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[13.5px] font-medium text-[#ECEFF4]">
                              {c.fullName}
                            </div>
                            <div className="truncate text-[11.5px] text-[#8F98A8]">
                              {c.username ? `@${c.username}` : c.statusText}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Step 2: Gift catalog */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#262A33] p-3.5 shadow-[0_2px_10px_rgba(0,0,0,0.16)]">
              <div className="mb-2.5 text-[13.5px] font-semibold text-[#ECEFF4]">
                2. Выберите подарок
              </div>

              {giftsLoading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-[12.5px] text-[#9AA3B2]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#64B5F6]" />
                  <span>Загрузка подарков…</span>
                </div>
              ) : availableGifts.length === 0 ? (
                <p className="py-6 text-center text-[12.5px] text-[#8F98A8]">
                  Каталог подарков пуст
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {availableGifts.map((gift) => {
                    const active = selectedGift?.id === gift.id;
                    return (
                      <button
                        key={gift.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setSelectedGift(gift);
                        }}
                        className={`tap-bounce relative flex flex-col items-center justify-between rounded-2xl border p-2 text-center transition-all cursor-pointer ${
                          active
                            ? 'border-[#F5B82E]/70 bg-[#F5B82E]/14'
                            : 'border-white/[0.07] bg-[#2E333E] hover:bg-[#353B47]'
                        }`}
                      >
                        {gift.limited && (
                          <span className="absolute right-1 top-1 rounded-full bg-[#5EB5F7]/80 px-1.5 py-0.5 text-[8.5px] font-semibold text-[#111827]">
                            Лимит
                          </span>
                        )}
                        <div className="flex h-14 w-14 items-center justify-center leading-none">
                          {gift.docKey || gift.imageUrl ? (
                            <StarGiftMedia
                              docKey={gift.docKey}
                              imageUrl={gift.imageUrl}
                              isVideoSticker={gift.isVideoSticker}
                              isTgsSticker={gift.isTgsSticker}
                              animateTgs={active}
                              alt={gift.fallbackEmoji}
                              fallbackEmoji={gift.fallbackEmoji}
                              className="h-14 w-14 object-contain"
                            />
                          ) : (
                            <TgEmoji emoji={gift.fallbackEmoji || '🎁'} size={42} />
                          )}
                        </div>
                        <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#1B1E24]/70 px-2 py-0.5 font-mono-num text-[11px] font-semibold text-[#F6D365]">
                          <span>{gift.stars}</span>
                          <GoldStarIcon className="h-3 w-3" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Step 3: Greeting & send */}
            <section className="space-y-2.5 rounded-2xl border border-white/[0.08] bg-[#262A33] p-3.5 shadow-[0_2px_10px_rgba(0,0,0,0.16)]">
              <textarea
                rows={2}
                maxLength={255}
                value={giftMessage}
                onChange={(e) => setGiftMessage(e.target.value)}
                placeholder="Поздравление (необязательно)…"
                className="w-full resize-none rounded-xl border border-white/[0.08] bg-[#1F232B] p-3 text-[13.5px] text-[#ECEFF4] placeholder-[#7A8393] outline-none focus:border-[#5EB5F7]/45"
              />

              <label className="flex min-h-[44px] items-center gap-2.5 rounded-xl border border-white/[0.07] bg-[#2C313C] px-3 text-[13px] text-[#DCE1EA] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hideName}
                  onChange={(e) => {
                    triggerHaptic('light');
                    setHideName(e.target.checked);
                  }}
                  className="h-4 w-4 shrink-0 accent-[#5EB5F7] rounded"
                />
                <span>Скрыть моё имя</span>
              </label>

              <button
                type="button"
                disabled={
                  !hasRecipient ||
                  !selectedGift ||
                  sendingGift ||
                  balance < (selectedGift?.stars ?? 0)
                }
                onClick={() => void handleSendGift()}
                className="tap-bounce flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#4FA8F0] px-4 text-[14.5px] font-semibold text-[#11161F] transition-colors hover:bg-[#64B5F6] disabled:bg-[#3A404D] disabled:text-[#8F98A8] cursor-pointer"
              >
                {sendingGift ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : selectedGift ? (
                  balance < selectedGift.stars ? (
                    <span className="flex items-center gap-1.5">
                      <span>Недостаточно звёзд ({selectedGift.stars}</span>
                      <GoldStarIcon className="h-4 w-4" />
                      <span>)</span>
                    </span>
                  ) : (
                    <span className="flex items-center gap-1.5">
                      <span>
                        {selectedSelf
                          ? `Подарить себе за ${selectedGift.stars}`
                          : `Отправить подарок за ${selectedGift.stars}`}
                      </span>
                      <GoldStarIcon className="h-4 w-4" />
                    </span>
                  )
                ) : (
                  <span>Выберите подарок</span>
                )}
              </button>
            </section>
          </div>
        )}
      </div>

      {/* Telegram-style Stars Transaction Details Modal */}
      {selectedTx && (
        <div
          className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px] p-0 sm:p-4 animate-fade-in"
          onClick={() => setSelectedTx(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-[400px] rounded-t-[26px] sm:rounded-[26px] border border-white/[0.1] bg-[#232730] px-5 pt-6 pb-5 text-[#ECEFF4] shadow-[0_20px_50px_rgba(0,0,0,0.5)] animate-modal-in"
          >
            {/* Top visual emblem + title + star amount */}
            <div className="flex flex-col items-center text-center mb-5">
              {selectedTx.isGift && (selectedTx.giftDocKey || selectedTx.giftImageUrl || selectedTx.giftEmoji) ? (
                <div className="mb-3 flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-[#6D5CE7]/45 via-[#8B6CE8]/30 to-[#3B4252] shadow-lg">
                  {selectedTx.giftDocKey || selectedTx.giftImageUrl ? (
                    <StarGiftMedia
                      docKey={selectedTx.giftDocKey}
                      imageUrl={selectedTx.giftImageUrl}
                      isVideoSticker={selectedTx.giftIsVideo}
                      isTgsSticker={selectedTx.giftIsTgsSticker}
                      alt={selectedTx.description}
                      className="h-14 w-14 object-contain"
                    />
                  ) : (
                    <TgEmoji emoji={selectedTx.giftEmoji || '🎁'} size={36} />
                  )}
                </div>
              ) : (
                <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-[#F5B82E]/15 ring-1 ring-[#F5B82E]/30 shadow-lg">
                  <GoldStarIcon className="h-9 w-9" />
                </div>
              )}

              <div className="text-[17px] font-semibold text-[#F1F3F6]">
                {selectedTx.description}
              </div>

              <div
                className={`mt-1.5 flex items-center gap-1.5 font-mono-num text-[22px] font-bold ${
                  selectedTx.isIncoming ? 'text-[#5DD38C]' : 'text-[#EF7A7A]'
                }`}
              >
                <span>
                  {selectedTx.isIncoming ? '+' : '-'}
                  {formatStarValue(selectedTx.stars)}
                </span>
                <GoldStarIcon className="h-5 w-5" />
              </div>

              {(selectedTx.pending || selectedTx.refunded || selectedTx.failed) && (
                <span
                  className={`mt-2 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    selectedTx.failed
                      ? 'bg-rose-500/20 text-rose-300'
                      : selectedTx.refunded
                        ? 'bg-sky-500/20 text-sky-300'
                        : 'bg-amber-500/20 text-amber-200'
                  }`}
                >
                  {selectedTx.failed
                    ? 'Ошибка'
                    : selectedTx.refunded
                      ? 'Возврат'
                      : 'В обработке'}
                </span>
              )}
            </div>

            {/* Bordered 2-column key-value details table matching Telegram */}
            <div className="overflow-hidden rounded-[14px] border border-white/[0.12] bg-[#1D2028] text-[13.5px]">
              {/* To / From row */}
              <div className="flex border-b border-white/[0.09]">
                <div className="w-[116px] shrink-0 border-r border-white/[0.09] px-3 py-2.5 text-[#9AA3B2]">
                  {selectedTx.isIncoming ? 'От' : 'Кому'}
                </div>
                <div className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2">
                  {selectedTx.peerId ? (
                    <Avatar id={selectedTx.peerId} title={selectedTx.peerName} size="xs" />
                  ) : (
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#38BDF8]/20 text-[10px] font-bold text-[#64B5F6]">
                      {selectedTx.peerName.slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  <span className="truncate font-medium text-[#2AABEE]">
                    {selectedTx.peerName}
                  </span>
                </div>
              </div>

              {/* Paid messages count row if applicable */}
              {typeof selectedTx.paidMessages === 'number' && selectedTx.paidMessages > 0 && (
                <div className="flex border-b border-white/[0.09]">
                  <div className="w-[116px] shrink-0 border-r border-white/[0.09] px-3 py-2.5 text-[#9AA3B2]">
                    Сообщений
                  </div>
                  <div className="flex min-w-0 flex-1 items-center px-3 py-2.5 font-mono-num text-[#ECEFF4]">
                    {selectedTx.paidMessages}
                  </div>
                </div>
              )}

              {/* Transaction ID row (click to copy) */}
              <div className="flex border-b border-white/[0.09]">
                <div className="flex w-[116px] shrink-0 items-center border-r border-white/[0.09] px-3 py-2.5 text-[#9AA3B2]">
                  ID транзакции
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyTxId(selectedTx.id)}
                  title="Нажмите, чтобы скопировать"
                  className="group flex min-w-0 flex-1 items-start justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-white/[0.04] cursor-pointer"
                >
                  <span className="break-all font-mono-num text-[12.5px] leading-[1.35] text-[#ECEFF4]">
                    {selectedTx.id}
                  </span>
                  <Copy className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#7A8393] transition-colors group-hover:text-[#64B5F6]" />
                </button>
              </div>

              {/* Date row */}
              <div className="flex">
                <div className="w-[116px] shrink-0 border-r border-white/[0.09] px-3 py-2.5 text-[#9AA3B2]">
                  Дата
                </div>
                <div className="flex min-w-0 flex-1 items-center px-3 py-2.5 text-[#ECEFF4]">
                  {formatSubDate(selectedTx.date) || formatTxDate(selectedTx.date, showSeconds)}
                </div>
              </div>
            </div>

            {/* Full-width Telegram blue OK button */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setSelectedTx(null);
              }}
              className="tap-bounce mt-5 flex h-12 w-full items-center justify-center rounded-2xl bg-[#2AABEE] text-[15px] font-semibold text-white shadow-[0_4px_14px_rgba(42,171,238,0.3)] transition-colors hover:bg-[#3DB7F5] active:scale-[0.99] cursor-pointer"
            >
              OK
            </button>
          </div>
        </div>
      )}
    </aside>
  );
};
