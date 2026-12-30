import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ArrowLeft,
  Ban,
  Bot,
  Loader2,
  Plus,
  Search,
  UserX,
  X,
} from 'lucide-react';
import type {BlockedPeerItem} from '../types/telegram';
import {telegramService} from '../services/telegramClient';
import {hapticImpactLight, hapticSelection} from '../utils/native';
import {Avatar} from './Avatar';

interface BlockedUsersViewProps {
  onBack: () => void;
  onNotify?: (msg: string) => void;
  blockedIds?: Set<string>;
  onBlockStatusChanged?: (peerId: string, blocked: boolean) => void;
  onTotalCountChange?: (count: number) => void;
}

export const BlockedUsersView: React.FC<BlockedUsersViewProps> = ({
  onBack,
  onNotify,
  blockedIds,
  onBlockStatusChanged,
  onTotalCountChange,
}) => {
  const [items, setItems] = useState<BlockedPeerItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerItems, setPickerItems] = useState<BlockedPeerItem[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [blockingId, setBlockingId] = useState<string | null>(null);
  const searchReqRef = useRef(0);
  const mountedRef = useRef(true);
  const prevBlockedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadBlocked = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    setError(null);
    try {
      const res = await telegramService.getBlockedUsers(0, 100);
      if (!mountedRef.current) return;
      setItems(res.items);
      setTotalCount(res.totalCount);
      onTotalCountChange?.(res.totalCount);
    } catch (err) {
      if (!mountedRef.current) return;
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось загрузить чёрный список';
      setError(msg);
    } finally {
      if (mountedRef.current && showSpinner) {
        setLoading(false);
      }
    }
  }, [onTotalCountChange]);

  useEffect(() => {
    void loadBlocked(true);
  }, [loadBlocked]);

  // Re-sync cleanly if blocked state changes from another device via UpdatePeerBlocked
  useEffect(() => {
    if (!blockedIds) return;
    const key = Array.from(blockedIds).sort().join(',');
    if (prevBlockedKeyRef.current === null) {
      prevBlockedKeyRef.current = key;
      return;
    }
    if (prevBlockedKeyRef.current !== key) {
      prevBlockedKeyRef.current = key;
      setItems((prev) => {
        const filtered = prev.filter((item) => blockedIds.has(item.id));
        if (filtered.length !== prev.length) {
          setTotalCount((c) => Math.max(filtered.length, c - (prev.length - filtered.length)));
        }
        return filtered;
      });
      void loadBlocked(false);
    }
  }, [blockedIds, loadBlocked]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPickerOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pickerOpen]);

  useEffect(() => {
    if (!pickerOpen) return;
    const reqId = ++searchReqRef.current;
    const timer = window.setTimeout(() => {
      setPickerLoading(true);
      telegramService
        .searchUsersForBlock(pickerQuery)
        .then((res) => {
          if (!mountedRef.current || searchReqRef.current !== reqId) return;
          setPickerItems(res);
        })
        .catch(() => {
          if (!mountedRef.current || searchReqRef.current !== reqId) return;
          setPickerItems([]);
        })
        .finally(() => {
          if (mountedRef.current && searchReqRef.current === reqId) {
            setPickerLoading(false);
          }
        });
    }, pickerQuery.trim() ? 280 : 0);

    return () => window.clearTimeout(timer);
  }, [pickerOpen, pickerQuery]);

  const handleUnblock = async (item: BlockedPeerItem) => {
    if (busyId) return;
    hapticSelection();
    setBusyId(item.id);
    try {
      await telegramService.unblockPeer(item.id);
      if (!mountedRef.current) return;
      setItems((prev) => prev.filter((p) => p.id !== item.id));
      setTotalCount((c) => Math.max(0, c - 1));
      onBlockStatusChanged?.(item.id, false);
      onNotify?.(`${item.name} разблокирован`);
    } catch {
      onNotify?.('Не удалось разблокировать пользователя');
    } finally {
      if (mountedRef.current) setBusyId(null);
    }
  };

  const handleBlockFromPicker = async (item: BlockedPeerItem) => {
    if (blockingId) return;
    hapticImpactLight();
    setBlockingId(item.id);
    try {
      await telegramService.blockPeer(item.id);
      if (!mountedRef.current) return;
      setItems((prev) => {
        if (prev.some((p) => p.id === item.id)) return prev;
        return [{...item, date: Math.floor(Date.now() / 1000)}, ...prev];
      });
      setTotalCount((c) => c + 1);
      onBlockStatusChanged?.(item.id, true);
      onNotify?.(`${item.name} заблокирован`);
      setPickerOpen(false);
      setPickerQuery('');
    } catch {
      onNotify?.('Не удалось заблокировать пользователя');
    } finally {
      if (mountedRef.current) setBlockingId(null);
    }
  };

  const currentBlockedSet = new Set<string>([
    ...items.map((i) => i.id),
    ...(blockedIds ? Array.from(blockedIds) : []),
  ]);

  return (
    <aside className="glass-panel flex h-full w-full flex-col border-r safe-pt safe-pl animate-modal-in">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.1] px-3.5 py-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Назад в настройки"
          className="dark-glass-btn tap-bounce flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#7DD3FC] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          <span>Назад</span>
        </button>

        <div className="flex min-w-0 items-center gap-1.5">
          <h1 className="truncate text-[15px] font-semibold text-[#F3F4F6]">
            Чёрный список
          </h1>
          {totalCount > 0 && (
            <span className="shrink-0 rounded-full border border-white/[0.14] bg-white/[0.08] px-2 py-0.5 font-mono-num text-[11px] text-[#E5E7EB]">
              {totalCount}
            </span>
          )}
        </div>

        <div className="w-[74px]" />
      </div>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[106px] space-y-4 tg-scroll">
        <button
          type="button"
          onClick={() => {
            hapticSelection();
            setPickerQuery('');
            setPickerOpen(true);
          }}
          className="glass-subcard tap-bounce flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-white/[0.14] px-4 py-2.5 text-[13.5px] font-medium text-[#7DD3FC] transition-colors hover:bg-white/[0.07] cursor-pointer"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>Заблокировать пользователя</span>
        </button>

        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
          </div>
        ) : error ? (
          <div className="glass-subcard rounded-2xl p-4 text-center space-y-2.5">
            <p className="text-[13px] text-[#FCA5A5]">{error}</p>
            <button
              type="button"
              onClick={() => void loadBlocked(true)}
              className="dark-glass-btn tap-bounce inline-flex h-9 items-center justify-center rounded-xl px-4 text-xs font-medium text-[#7DD3FC] cursor-pointer"
            >
              Повторить
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="glass-subcard flex flex-col items-center justify-center rounded-2xl px-6 py-10 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/[0.12] bg-white/[0.06] text-[#9CA3AF]">
              <Ban className="h-5 w-5" />
            </span>
            <p className="mt-3 text-[14px] font-medium text-[#F3F4F6]">
              Список пуст
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-[#9CA3AF]">
              Заблокированные пользователи и боты не смогут писать вам сообщения и звонить.
            </p>
          </div>
        ) : (
          <div className="glass-subcard divide-y divide-white/[0.07] rounded-2xl p-1">
            {items.map((item) => {
              const isBusy = busyId === item.id;
              return (
                <div
                  key={item.id}
                  className="flex min-h-[60px] items-center justify-between gap-2.5 rounded-xl px-2.5 py-2"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar id={item.id} title={item.name} size="md" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate text-[14px] font-medium text-[#F3F4F6]">
                          {item.name}
                        </span>
                        {item.isBot && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-[#38BDF8]/30 bg-[#38BDF8]/12 px-1.5 py-0.5 text-[10px] font-medium text-[#7DD3FC]">
                            <Bot className="h-2.5 w-2.5" />
                            Бот
                          </span>
                        )}
                      </div>
                      <div className="truncate text-[11.5px] text-[#9CA3AF]">
                        {item.username ? `@${item.username}` : `ID ${item.id}`}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleUnblock(item)}
                    className="dark-glass-btn tap-bounce shrink-0 inline-flex h-8 items-center justify-center rounded-xl px-3 text-[12px] font-medium text-[#7DD3FC] disabled:opacity-60 cursor-pointer"
                  >
                    {isBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      'Разблокировать'
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <p className="px-2 text-[11.5px] leading-relaxed text-[#8B8F9C]">
          Список синхронизируется с серверами Telegram в реальном времени.
        </p>
      </div>

      {/* Block user picker modal */}
      {pickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-backdrop-in"
          onClick={() => setPickerOpen(false)}
        >
          <div
            className="glass-card flex max-h-[84vh] w-full max-w-md flex-col overflow-hidden rounded-3xl animate-modal-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-white/[0.1] px-4 py-3">
              <div className="flex items-center gap-2 min-w-0">
                <UserX className="h-4 w-4 shrink-0 text-[#F87171]" />
                <h3 className="truncate text-[14.5px] font-semibold text-[#F3F4F6]">
                  Заблокировать
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                aria-label="Закрыть"
                className="dark-glass-btn tap-bounce flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="shrink-0 border-b border-white/[0.08] px-4 py-3">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[#9CA3AF]" />
                <input
                  type="text"
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="Поиск по чатам, контактам и @username"
                  autoFocus
                  className="h-10 w-full rounded-xl border border-white/[0.12] bg-white/[0.06] pl-9 pr-3 text-[13.5px] text-[#F3F4F6] placeholder-[#8B8F9C] outline-none focus:border-[#38BDF8]/50"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 tg-scroll">
              {pickerLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
                </div>
              ) : pickerItems.length === 0 ? (
                <p className="py-8 text-center text-[13px] text-[#9CA3AF]">
                  {pickerQuery.trim() ? 'Пользователи не найдены' : 'Нет контактов'}
                </p>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {pickerItems.map((candidate) => {
                    const alreadyBlocked = currentBlockedSet.has(candidate.id);
                    const isBlocking = blockingId === candidate.id;
                    return (
                      <button
                        key={candidate.id}
                        type="button"
                        disabled={alreadyBlocked || Boolean(blockingId)}
                        onClick={() => void handleBlockFromPicker(candidate)}
                        className="tap-bounce flex min-h-[56px] w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.06] disabled:opacity-55 cursor-pointer"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar id={candidate.id} title={candidate.name} size="md" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="truncate text-[13.5px] font-medium text-[#F3F4F6]">
                                {candidate.name}
                              </span>
                              {candidate.isBot && (
                                <span className="shrink-0 rounded-md border border-[#38BDF8]/30 bg-[#38BDF8]/12 px-1.5 py-0.5 text-[10px] font-medium text-[#7DD3FC]">
                                  Бот
                                </span>
                              )}
                            </div>
                            <div className="truncate text-[11.5px] text-[#9CA3AF]">
                              {candidate.username ? `@${candidate.username}` : `ID ${candidate.id}`}
                            </div>
                          </div>
                        </div>

                        {isBlocking ? (
                          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#F87171]" />
                        ) : alreadyBlocked ? (
                          <span className="shrink-0 text-[11px] font-medium text-[#9CA3AF]">
                            Заблокирован
                          </span>
                        ) : (
                          <span className="shrink-0 rounded-lg border border-red-500/30 bg-red-500/12 px-2.5 py-1 text-[11.5px] font-medium text-[#FCA5A5]">
                            Блок
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
