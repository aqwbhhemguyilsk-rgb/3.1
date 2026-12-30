import React, {useEffect, useMemo, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {Loader2, Search, UserPlus, X} from 'lucide-react';
import {telegramService} from '../services/telegramClient';
import {pushBackHandler, triggerHaptic} from '../utils/native';
import {Avatar} from './Avatar';

export interface PickedCallUser {
  id: string;
  name: string;
  username?: string;
}

interface CallParticipantPickerModalProps {
  open: boolean;
  excludeIds: string[];
  title?: string;
  onClose: () => void;
  onSelect: (user: PickedCallUser) => Promise<{ok: boolean; error?: string}>;
}

export const CallParticipantPickerModal: React.FC<CallParticipantPickerModalProps> = ({
  open,
  excludeIds,
  title = 'Добавить участника',
  onClose,
  onSelect,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PickedCallUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [invitingId, setInvitingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onCloseRef = useRef(onClose);
  const inputRef = useRef<HTMLInputElement>(null);

  onCloseRef.current = onClose;

  const excludeKey = useMemo(() => excludeIds.join(','), [excludeIds]);
  const excludeSet = useMemo(() => {
    const set = new Set<string>(excludeIds.filter(Boolean));
    const myId = telegramService.getMyId();
    if (myId) set.add(myId);
    return set;
  }, [excludeKey, excludeIds]);

  // LIFO Back + Escape handling with stopPropagation (AGENTS.md invariant)
  useEffect(() => {
    if (!open) return;
    const unregister = pushBackHandler(() => {
      onCloseRef.current();
      return true;
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      unregister();
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  // Reset state when opening
  useEffect(() => {
    if (!open) {
      setQuery('');
      setError(null);
      setInvitingId(null);
      return;
    }
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 120);
    return () => window.clearTimeout(focusTimer);
  }, [open]);

  // Real Telegram users search via teleproto (contacts + global search)
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    const timer = window.setTimeout(() => {
      void telegramService
        .searchUsersForBlock(query)
        .then((items) => {
          if (cancelled) return;
          const filtered = items
            .filter((u) => !u.isBot && u.id && !excludeSet.has(u.id))
            .map((u) => ({
              id: u.id,
              name: u.name,
              username: u.username,
            }));
          setResults(filtered);
        })
        .catch(() => {
          if (!cancelled) {
            setResults([]);
            setError('Не удалось загрузить список пользователей Telegram');
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, query.trim() ? 220 : 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, excludeSet]);

  if (!open || typeof document === 'undefined') return null;

  const handlePick = async (user: PickedCallUser) => {
    if (invitingId) return;
    triggerHaptic('medium');
    setInvitingId(user.id);
    setError(null);
    try {
      const res = await onSelect(user);
      if (res.ok) {
        onCloseRef.current();
      } else {
        setError(res.error || 'Не удалось пригласить участника');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось пригласить участника');
    } finally {
      setInvitingId(null);
    }
  };

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[10050] flex items-end sm:items-center justify-center bg-black/68 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => {
        e.stopPropagation();
        onCloseRef.current();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[26px] sm:rounded-[24px] border border-white/[0.14] bg-[#16181c]/95 shadow-[0_24px_64px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.16)] backdrop-blur-2xl safe-pb"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 pt-4 pb-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#3B9EFF]/18 text-[#3B9EFF]">
              <UserPlus className="h-4 w-4" />
            </span>
            <h3 className="text-[16.5px] font-semibold text-white">{title}</h3>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCloseRef.current();
            }}
            aria-label="Закрыть"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.08] text-white/80 transition hover:bg-white/[0.16] hover:text-white active:scale-95 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search input */}
        <div className="px-4 pb-3">
          <div className="flex items-center gap-2 rounded-[14px] border border-white/[0.10] bg-white/[0.06] px-3 py-2 focus-within:border-[#3B9EFF]/55">
            <Search className="h-4 w-4 shrink-0 text-white/45" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Имя, @username или телефон"
              className="w-full bg-transparent text-[14px] text-white placeholder:text-white/38 outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-white/45 hover:text-white/80 cursor-pointer"
                aria-label="Очистить поиск"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <p className="mt-2 px-1 text-[11.5px] text-white/45">
            Пользователь будет приглашён прямо в этот звонок — телефонные контакты не изменяются.
          </p>
        </div>

        {error && (
          <div className="mx-4 mb-2.5 rounded-[14px] border border-rose-400/30 bg-rose-500/14 px-3 py-2 text-[12.5px] text-rose-100">
            {error}
          </div>
        )}

        {/* User list */}
        <div className="min-h-[160px] flex-1 overflow-y-auto px-2 pb-4 tg-scroll">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-2.5 py-14 text-white/55">
              <Loader2 className="h-6 w-6 animate-spin text-[#3B9EFF]" />
              <span className="text-[13px]">Поиск пользователей…</span>
            </div>
          ) : results.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-center px-6">
              <p className="text-[14px] font-medium text-white/75">
                {query.trim() ? 'Никого не найдено' : 'Нет доступных контактов'}
              </p>
              <p className="mt-1 text-[12px] text-white/45">
                {query.trim()
                  ? 'Попробуйте другое имя или @username'
                  : 'Введите @username собеседника в поле поиска'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] overflow-hidden rounded-[18px] bg-white/[0.04]">
              {results.map((user) => {
                const isBusy = invitingId === user.id;
                return (
                  <button
                    key={user.id}
                    type="button"
                    disabled={Boolean(invitingId)}
                    onClick={() => void handlePick(user)}
                    className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition hover:bg-white/[0.07] active:bg-white/[0.11] disabled:opacity-60 cursor-pointer"
                  >
                    <Avatar id={user.id} title={user.name} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[15px] font-medium text-white">
                        {user.name}
                      </div>
                      {user.username ? (
                        <div className="truncate text-[12.5px] text-white/45">
                          @{user.username}
                        </div>
                      ) : (
                        <div className="truncate text-[12px] text-white/35">
                          Telegram ID {user.id}
                        </div>
                      )}
                    </div>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#3B9EFF]/14 text-[#3B9EFF]">
                      {isBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <UserPlus className="h-4 w-4" />
                      )}
                    </span>
                  </button>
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
