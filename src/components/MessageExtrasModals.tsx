import React, {useEffect, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  Calendar,
  Check,
  Eye,
  Heart,
  Loader2,
  Phone,
  Search,
  Sparkles,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  fetchTelegramContacts,
  telegramService,
  type TelegramContactItem,
} from '../services/telegramClient';
import {
  fetchStoryViewsList,
  updateCloseFriendsList,
  type StoryViewerEntry,
} from '../services/storiesService';
import {hapticSelection, pushBackHandler} from '../utils/native';
import {Avatar} from './Avatar';

/* ==================== 1. JUMP TO DATE ==================== */
export const JumpToDateModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onPickDate: (unixSec: number) => void;
}> = ({open, onClose, onPickDate}) => {
  const [dateVal, setDateVal] = useState(() => new Date().toISOString().slice(0, 10));

  useEffect(() => {
    if (!open) return;
    return pushBackHandler(() => {
      onClose();
      return true;
    });
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[10018] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-backdrop-in"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-card animate-modal-in w-full max-w-xs space-y-3 rounded-3xl p-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-white">
            <Calendar className="h-4 w-4 text-[#7DD3FC]" />
            <h3 className="text-[14.5px] font-semibold">Перейти к дате</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-full text-white/60 hover:bg-white/10 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <input
          type="date"
          value={dateVal}
          max={new Date().toISOString().slice(0, 10)}
          onChange={(e) => setDateVal(e.target.value)}
          className="w-full rounded-2xl border border-white/15 bg-black/35 px-3.5 py-2.5 text-[14px] text-white outline-none focus:border-sky-400/60"
        />

        <button
          type="button"
          onClick={() => {
            const d = new Date(`${dateVal}T23:59:59`);
            if (!Number.isNaN(d.getTime())) {
              onPickDate(Math.floor(d.getTime() / 1000));
            }
            onClose();
          }}
          className="glass-btn-accent h-10 w-full rounded-2xl text-[13px] font-semibold text-white cursor-pointer"
        >
          Показать сообщения
        </button>
      </div>
    </div>,
    document.body
  );
};

/* ==================== 2. CONTACT ATTACH MODAL ==================== */
export const ContactAttachModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onSubmit: (contact: {
    firstName: string;
    lastName: string;
    phoneNumber: string;
    userId?: string;
  }) => Promise<void>;
}> = ({open, onClose, onSubmit}) => {
  const [tab, setTab] = useState<'contacts' | 'manual'>('contacts');
  const [contacts, setContacts] = useState<TelegramContactItem[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [search, setSearch] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    return pushBackHandler(() => {
      if (!busy) onClose();
      return true;
    });
  }, [open, busy, onClose]);

  useEffect(() => {
    if (!open) return;
    const client = telegramService.getRawClient();
    if (!client) {
      setTab('manual');
      return;
    }
    let cancelled = false;
    setLoadingContacts(true);
    void fetchTelegramContacts(client)
      .then((list) => {
        if (cancelled) return;
        setContacts(list);
        if (list.length === 0) {
          setTab('manual');
        }
      })
      .catch(() => {
        if (!cancelled) setContacts([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingContacts(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const q = search.trim().toLowerCase();
  const filteredContacts = q
    ? contacts.filter((c) => {
        const hay = `${c.fullName} ${c.username ?? ''} ${c.phone ?? ''}`.toLowerCase();
        return hay.includes(q);
      })
    : contacts;

  const resetAndClose = () => {
    setFirstName('');
    setLastName('');
    setPhone('');
    setSearch('');
    setError(null);
    setSendingId(null);
    setTab('contacts');
    onClose();
  };

  const handlePickContact = async (c: TelegramContactItem) => {
    if (busy) return;
    setError(null);
    if (!c.phone) {
      setFirstName(c.firstName || c.fullName);
      setLastName(c.lastName || '');
      setPhone('');
      setTab('manual');
      setError('У этого контакта скрыт номер телефона — введите его вручную');
      return;
    }
    setBusy(true);
    setSendingId(c.id);
    try {
      await onSubmit({
        firstName: c.firstName || c.fullName,
        lastName: c.lastName || '',
        phoneNumber: c.phone,
        userId: c.id,
      });
      resetAndClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить контакт');
    } finally {
      setBusy(false);
      setSendingId(null);
    }
  };

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[10020] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-backdrop-in"
      onClick={() => !busy && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-card animate-modal-in flex max-h-[82dvh] w-full max-w-sm flex-col overflow-hidden rounded-3xl"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2 text-white">
            <UserPlus className="h-4 w-4 text-[#7DD3FC]" />
            <h3 className="text-[14.5px] font-semibold">Отправить контакт</h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-full text-white/60 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-1.5 border-b border-white/10 px-4 py-2">
          <button
            type="button"
            onClick={() => {
              setError(null);
              setTab('contacts');
            }}
            className={`flex-1 rounded-xl py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer ${
              tab === 'contacts'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/35'
                : 'text-white/60 hover:bg-white/[0.06] hover:text-white/90 border border-transparent'
            }`}
          >
            Контакты
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setTab('manual');
            }}
            className={`flex-1 rounded-xl py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer ${
              tab === 'manual'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/35'
                : 'text-white/60 hover:bg-white/[0.06] hover:text-white/90 border border-transparent'
            }`}
          >
            Вручную
          </button>
        </div>

        {error && (
          <div className="mx-4 mt-3 rounded-xl border border-red-400/30 bg-red-500/15 px-3 py-2 text-[12px] text-red-200">
            {error}
          </div>
        )}

        {tab === 'contacts' ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="px-4 pt-3 pb-2">
              <div className="flex items-center gap-2 rounded-2xl border border-white/12 bg-black/30 px-3 py-2">
                <Search className="h-3.5 w-3.5 shrink-0 text-white/45" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Поиск контактов…"
                  className="w-full bg-transparent text-[13px] text-white outline-none placeholder:text-white/40"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-2 pb-3 tg-scroll">
              {loadingContacts ? (
                <div className="flex items-center justify-center py-10 text-white/60">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </div>
              ) : filteredContacts.length === 0 ? (
                <div className="px-4 py-8 text-center text-[12.5px] text-white/50">
                  {contacts.length === 0
                    ? 'Список контактов пуст'
                    : 'Ничего не найдено'}
                </div>
              ) : (
                filteredContacts.map((c) => {
                  const isSending = sendingId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={busy}
                      onClick={() => void handlePickContact(c)}
                      className="flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.08] active:bg-white/[0.12] disabled:opacity-50 cursor-pointer"
                    >
                      <Avatar id={c.id} title={c.fullName} size="md" priority="normal" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13.5px] font-medium text-white">
                          {c.fullName}
                        </div>
                        <div className="flex items-center gap-1.5 truncate text-[12px] text-white/55">
                          {c.phone ? (
                            <>
                              <Phone className="h-3 w-3 shrink-0" />
                              <span className="font-mono-num">{c.phone}</span>
                            </>
                          ) : (
                            <span>{c.username ? `@${c.username} · номер скрыт` : 'Номер скрыт'}</span>
                          )}
                        </div>
                      </div>
                      {isSending && (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#7DD3FC]" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!firstName.trim() || !phone.trim() || busy) return;
              setError(null);
              setBusy(true);
              try {
                await onSubmit({
                  firstName: firstName.trim(),
                  lastName: lastName.trim(),
                  phoneNumber: phone.trim(),
                });
                resetAndClose();
              } catch (err) {
                setError(
                  err instanceof Error ? err.message : 'Не удалось отправить контакт'
                );
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-3 p-4"
          >
            <input
              type="text"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="Имя *"
              className="w-full rounded-2xl border border-white/15 bg-black/30 px-3.5 py-2.5 text-[13px] text-white outline-none focus:border-sky-400/60"
            />
            <input
              type="text"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="Фамилия"
              className="w-full rounded-2xl border border-white/15 bg-black/30 px-3.5 py-2.5 text-[13px] text-white outline-none focus:border-sky-400/60"
            />
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Телефон (например, +79991234567) *"
              className="w-full rounded-2xl border border-white/15 bg-black/30 px-3.5 py-2.5 text-[13px] text-white outline-none focus:border-sky-400/60"
            />

            <button
              type="submit"
              disabled={busy || !firstName.trim() || !phone.trim()}
              className="glass-btn-accent flex h-10 w-full items-center justify-center rounded-2xl text-[13px] font-semibold text-white disabled:opacity-50 cursor-pointer"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Отправить контакт'}
            </button>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
};

/* ==================== 4. STORY VIEWS LIST MODAL ==================== */
export const StoryViewsModal: React.FC<{
  open: boolean;
  storyId: number;
  onClose: () => void;
}> = ({open, storyId, onClose}) => {
  const [viewers, setViewers] = useState<StoryViewerEntry[]>([]);
  const [count, setCount] = useState(0);
  const [reactionsCount, setReactionsCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const [justContacts, setJustContacts] = useState(false);
  const [reactionsFirst, setReactionsFirst] = useState(true);
  const [forwardsFirst, setForwardsFirst] = useState(false);

  useEffect(() => {
    if (!open || !storyId) return;
    const client = telegramService.getRawClient();
    if (!client) return;
    let cancelled = false;
    setLoading(true);
    void fetchStoryViewsList(client, storyId, {
      justContacts,
      reactionsFirst,
      forwardsFirst,
      q,
    })
      .then((res) => {
        if (cancelled) return;
        setViewers(res.viewers);
        setCount(res.count);
        setReactionsCount(res.reactionsCount);
      })
      .catch(() => {
        if (!cancelled) setViewers([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, storyId, justContacts, reactionsFirst, forwardsFirst, q]);

  if (!open || typeof document === 'undefined') return null;

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[10050] flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-card flex max-h-[82dvh] w-full max-w-sm flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2 text-white">
            <Eye className="h-4 w-4 text-[#7DD3FC]" />
            <span className="text-[14.5px] font-semibold">
              Просмотры: {count}
            </span>
            {reactionsCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2 py-0.5 text-[10.5px] text-rose-200">
                <Heart className="h-3 w-3" /> {reactionsCount}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-full text-white/60 hover:bg-white/10 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2 border-b border-white/10 p-3">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-white/40" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Поиск среди зрителей…"
              className="h-8 w-full rounded-xl border border-white/10 bg-black/30 pl-8 pr-3 text-xs text-white outline-none"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setJustContacts((p) => !p)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                justContacts ? 'bg-[#38BDF8] text-white' : 'bg-white/10 text-white/70'
              }`}
            >
              Только контакты
            </button>
            <button
              type="button"
              onClick={() => setReactionsFirst((p) => !p)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                reactionsFirst ? 'bg-[#38BDF8] text-white' : 'bg-white/10 text-white/70'
              }`}
            >
              Сначала реакции
            </button>
            <button
              type="button"
              onClick={() => setForwardsFirst((p) => !p)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                forwardsFirst ? 'bg-[#38BDF8] text-white' : 'bg-white/10 text-white/70'
              }`}
            >
              Сначала репосты
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3 tg-scroll">
          {loading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-[#7DD3FC]" />
            </div>
          ) : viewers.length === 0 ? (
            <p className="py-8 text-center text-xs text-white/45">
              Просмотры не найдены
            </p>
          ) : (
            viewers.map((v, i) => (
              <div
                key={`${v.userId}-${i}`}
                className="flex items-center gap-2.5 rounded-2xl bg-white/[0.03] px-2.5 py-2"
              >
                <Avatar id={v.userId} title={v.name} size="xs" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-white">{v.name}</div>
                  {v.date > 0 && (
                    <div className="font-mono-num text-[10.5px] text-white/45">
                      {new Date(v.date * 1000).toLocaleString('ru-RU', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  )}
                </div>
                {v.reaction && <span className="text-base">{v.reaction}</span>}
              </div>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

/* ==================== 5. CLOSE FRIENDS MODAL ==================== */
export const CloseFriendsModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}> = ({open, onClose, onNotify}) => {
  const [contacts, setContacts] = useState<Array<{id: string; name: string; username?: string}>>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    const client = telegramService.getRawClient();
    if (!client) {
      setLoading(false);
      return;
    }
    void fetchTelegramContacts(client)
      .then((list) => {
        setContacts(
          list.map((c) => ({
            id: c.id,
            name: c.fullName || c.username || `ID ${c.id}`,
            username: c.username,
          }))
        );
      })
      .catch(() => setContacts([]))
      .finally(() => setLoading(false));
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-card flex max-h-[82dvh] w-full max-w-sm flex-col overflow-hidden rounded-3xl"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2 text-white">
            <Users className="h-4 w-4 text-emerald-400" />
            <span className="text-[14.5px] font-semibold">Близкие друзья</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-full text-white/60 hover:bg-white/10 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3 tg-scroll">
          {loading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-[#7DD3FC]" />
            </div>
          ) : contacts.length === 0 ? (
            <p className="py-6 text-center text-xs text-white/45">Список контактов пуст</p>
          ) : (
            contacts.map((c) => {
              const checked = selected.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setSelected((prev) =>
                      prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                    );
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-2xl px-2.5 py-2 text-left cursor-pointer ${
                    checked ? 'bg-emerald-500/15' : 'hover:bg-white/[0.06]'
                  }`}
                >
                  <Avatar id={c.id} title={c.name} size="xs" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] text-white">{c.name}</div>
                  </div>
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                      checked
                        ? 'border-emerald-400 bg-emerald-500 text-white'
                        : 'border-white/25 text-transparent'
                    }`}
                  >
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="border-t border-white/10 p-3.5">
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              const client = telegramService.getRawClient();
              if (!client) return;
              setSaving(true);
              try {
                await updateCloseFriendsList(client, selected);
                onNotify?.(`Список близких друзей обновлён (${selected.length})`);
                onClose();
              } catch (err) {
                onNotify?.(err instanceof Error ? err.message : 'Не удалось сохранить список');
              } finally {
                setSaving(false);
              }
            }}
            className="glass-btn-accent h-10 w-full rounded-2xl text-[13px] font-semibold text-white cursor-pointer"
          >
            {saving ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : `Сохранить (${selected.length})`}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

/* ==================== 6. MESSAGE EFFECT QUICK PICKER ==================== */
export const MessageEffectBar: React.FC<{
  effects: Array<{id: string; emoticon: string; label?: string; premiumRequired?: boolean}>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}> = ({effects, selectedId, onSelect}) => (
  <div className="flex items-center gap-1 overflow-x-auto rounded-2xl border border-white/14 bg-[#0d121a]/95 px-2.5 py-1.5 shadow-[0_12px_30px_rgba(0,0,0,0.45)] backdrop-blur-xl tg-scroll">
    <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#C4B5FD] mr-0.5" />
    <button
      type="button"
      onClick={() => {
        hapticSelection();
        onSelect(null);
      }}
      className={`shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors cursor-pointer ${
        !selectedId
          ? 'bg-white/18 text-white border border-white/20'
          : 'text-white/60 hover:bg-white/[0.08] hover:text-white border border-transparent'
      }`}
    >
      Без эффекта
    </button>
    {effects.map((eff) => {
      const isSelected = selectedId === eff.id;
      return (
        <button
          key={eff.id}
          type="button"
          title={
            eff.premiumRequired
              ? `Эффект ${eff.emoticon} (нужен Telegram Premium)`
              : `Эффект ${eff.emoticon}`
          }
          aria-label={`Эффект ${eff.emoticon}`}
          onClick={() => {
            hapticSelection();
            onSelect(isSelected ? null : eff.id);
          }}
          className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[18px] leading-none transition-all cursor-pointer ${
            isSelected
              ? 'scale-110 bg-[rgba(167,139,250,0.28)] ring-2 ring-[#A78BFA]/85 shadow-[0_0_12px_rgba(167,139,250,0.4)]'
              : eff.premiumRequired
                ? 'opacity-70 hover:opacity-100 hover:bg-white/10'
                : 'hover:scale-105 hover:bg-white/12'
          }`}
        >
          <span>{eff.emoticon}</span>
          {eff.premiumRequired && (
            <span
              aria-hidden="true"
              className="absolute bottom-0 right-0 h-2 w-2 rounded-full border border-[#0d121a] bg-amber-400"
            />
          )}
        </button>
      );
    })}
  </div>
);
