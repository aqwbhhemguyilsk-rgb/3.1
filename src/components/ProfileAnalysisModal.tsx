import React, {useEffect, useMemo, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  AlertTriangle,
  AtSign,
  BadgeCheck,
  Bot,
  Calendar,
  Copy,
  ExternalLink,
  Globe,
  History,
  Loader2,
  MessageSquare,
  Phone,
  ScanSearch,
  Server,
  Star,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {FullProfileInfo} from '../types/telegram';
import {
  buildOsintSearchLinks,
  estimateRegistrationDateById,
  fetchCommonChatsForUser,
  inspectEntityDetails,
  inspectUserFlags,
  recordProfileSnapshot,
  scanLocalUserFootprint,
  TELEGRAM_ARCHIVE_BOTS,
  type CommonChatItem,
  type ProfileHistoryEntry,
} from '../services/osintService';
import {Avatar} from './Avatar';
import {hapticImpactLight, openExternalLink, pushBackHandler} from '../utils/native';

interface ProfileAnalysisModalProps {
  open: boolean;
  profile: FullProfileInfo;
  onClose: () => void;
  onOpenChat?: (id: string, title?: string) => void;
  onOpenUsername?: (username: string) => void;
  onNotify?: (msg: string) => void;
}

export const ProfileAnalysisModal: React.FC<ProfileAnalysisModalProps> = ({
  open,
  profile,
  onClose,
  onOpenChat,
  onOpenUsername,
  onNotify,
}) => {
  const [commonChats, setCommonChats] = useState<CommonChatItem[]>([]);
  const [commonLoading, setCommonLoading] = useState(false);
  const [history, setHistory] = useState<ProfileHistoryEntry[]>([]);

  const estReg = useMemo(() => estimateRegistrationDateById(profile.id), [profile.id]);
  const flags = useMemo(() => inspectUserFlags(profile.id), [profile.id]);
  const details = useMemo(() => inspectEntityDetails(profile.id), [profile.id]);
  const footprint = useMemo(
    () => (open ? scanLocalUserFootprint(profile.id) : null),
    [open, profile.id]
  );
  const searchLinks = useMemo(
    () => buildOsintSearchLinks(profile.username, profile.name),
    [profile.username, profile.name]
  );

  useEffect(() => {
    if (!open) return;
    const updated = recordProfileSnapshot({
      id: profile.id,
      name: profile.name,
      username: profile.username,
      bio: profile.bio,
    });
    setHistory(updated);

    if (profile.isUser && !profile.isSelf && !profile.isBot) {
      let cancelled = false;
      setCommonLoading(true);
      void fetchCommonChatsForUser(profile.id)
        .then((list) => {
          if (!cancelled) setCommonChats(list);
        })
        .finally(() => {
          if (!cancelled) setCommonLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }
    setCommonChats([]);
    setCommonLoading(false);
  }, [
    open,
    profile.id,
    profile.name,
    profile.username,
    profile.bio,
    profile.isUser,
    profile.isSelf,
    profile.isBot,
  ]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const removeBack = pushBackHandler(() => {
      onClose();
      return true;
    });
    return () => {
      document.removeEventListener('keydown', onKey);
      removeBack();
    };
  }, [open, onClose]);

  if (!open) return null;

  const copyText = async (val: string, label: string) => {
    hapticImpactLight();
    try {
      await navigator.clipboard.writeText(val);
      onNotify?.(`${label} скопирован`);
    } catch {
      onNotify?.('Не удалось скопировать');
    }
  };

  const formatDateTime = (ms: number) =>
    new Intl.DateTimeFormat('ru-RU', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));

  const formatShortDate = (ms: number) =>
    new Intl.DateTimeFormat('ru-RU', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(ms));

  const badgeList: Array<{label: string; icon: React.ReactNode; tone: string}> = [];
  if (flags.premium || profile.isPremium) {
    badgeList.push({
      label: 'Premium',
      icon: <Star className="h-3 w-3" />,
      tone: 'bg-violet-500/20 text-violet-200 border-violet-400/30',
    });
  }
  if (flags.verified) {
    badgeList.push({
      label: 'Верифицирован',
      icon: <BadgeCheck className="h-3 w-3" />,
      tone: 'bg-sky-500/20 text-sky-200 border-sky-400/30',
    });
  }
  if (flags.bot || profile.isBot) {
    badgeList.push({
      label: 'Бот',
      icon: <Bot className="h-3 w-3" />,
      tone: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/30',
    });
  }
  if (flags.contact || profile.isContact) {
    badgeList.push({
      label: 'В контактах',
      icon: <UserCheck className="h-3 w-3" />,
      tone: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30',
    });
  }
  if (flags.closeFriend) {
    badgeList.push({
      label: 'Близкий друг',
      icon: <UserCheck className="h-3 w-3" />,
      tone: 'bg-teal-500/20 text-teal-200 border-teal-400/30',
    });
  }
  if (flags.support) {
    badgeList.push({
      label: 'Поддержка TG',
      icon: <BadgeCheck className="h-3 w-3" />,
      tone: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/30',
    });
  }
  if (flags.restricted) {
    badgeList.push({
      label: 'Ограничен',
      icon: <AlertTriangle className="h-3 w-3" />,
      tone: 'bg-amber-500/20 text-amber-200 border-amber-400/35',
    });
  }
  if (flags.deleted) {
    badgeList.push({
      label: 'Удалённый аккаунт',
      icon: <AlertTriangle className="h-3 w-3" />,
      tone: 'bg-zinc-500/25 text-zinc-200 border-zinc-400/30',
    });
  }
  if (flags.scam || flags.fake) {
    badgeList.push({
      label: flags.scam ? 'Метка SCAM' : 'Метка FAKE',
      icon: <AlertTriangle className="h-3 w-3" />,
      tone: 'bg-rose-500/20 text-rose-200 border-rose-400/35',
    });
  }

  const pastObservedNames = footprint?.observedNames ?? [];
  const sourceLabel = (src: 'message' | 'reply' | 'forward') =>
    src === 'message' ? 'из сообщений' : src === 'forward' ? 'из пересылок' : 'из ответов';

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-card flex max-h-[88dvh] w-full sm:max-w-[460px] flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-white/[0.14] shadow-2xl animate-modal-in"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 text-[#38BDF8]">
              <ScanSearch className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold text-[#F3F4F6]">
                Анализ профиля
              </h2>
              <p className="truncate text-[11.5px] text-[#9CA3AF]">
                {profile.name}
                {profile.username ? ` · @${profile.username}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть анализ"
            className="dark-glass-btn tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#CBD5E1] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 tg-scroll">
          {/* ID, Registration Estimate, DC & Raw Metadata */}
          <div className="glass-subcard rounded-2xl divide-y divide-white/[0.07]">
            <button
              type="button"
              onClick={() => void copyText(profile.id, 'ID')}
              className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-white/[0.04] transition cursor-pointer rounded-t-2xl"
            >
              <span className="text-[12.5px] text-[#9CA3AF]">Telegram ID</span>
              <span className="inline-flex items-center gap-1.5 font-mono-num text-[13px] font-semibold text-[#F3F4F6]">
                <span>{profile.id}</span>
                <Copy className="h-3.5 w-3.5 text-[#7DD3FC]" />
              </span>
            </button>

            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <span className="inline-flex items-center gap-1.5 text-[12.5px] text-[#9CA3AF]">
                <Calendar className="h-3.5 w-3.5 text-[#7DD3FC]" />
                <span>Регистрация</span>
              </span>
              <div className="text-right">
                <div className="text-[13px] font-semibold text-[#F3F4F6]">
                  {estReg.label}
                </div>
                <div className="text-[10.5px] text-[#9CA3AF]">{estReg.note}</div>
              </div>
            </div>

            {typeof flags.dcId === 'number' && (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="inline-flex items-center gap-1.5 text-[12.5px] text-[#9CA3AF]">
                  <Server className="h-3.5 w-3.5 text-[#7DD3FC]" />
                  <span>Дата-центр (DC)</span>
                </span>
                <span className="font-mono-num text-[13px] font-semibold text-[#F3F4F6]">
                  DC {flags.dcId}
                </span>
              </div>
            )}

            {(details.phone || profile.phone) && (
              <button
                type="button"
                onClick={() => void copyText(details.phone || profile.phone || '', 'Телефон')}
                className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-white/[0.04] transition cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 text-[12.5px] text-[#9CA3AF]">
                  <Phone className="h-3.5 w-3.5 text-[#7DD3FC]" />
                  <span>Телефон</span>
                </span>
                <span className="font-mono-num text-[13px] font-semibold text-[#F3F4F6]">
                  {details.phone || profile.phone}
                </span>
              </button>
            )}

            {details.langCode && (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="inline-flex items-center gap-1.5 text-[12.5px] text-[#9CA3AF]">
                  <Globe className="h-3.5 w-3.5 text-[#7DD3FC]" />
                  <span>Язык интерфейса</span>
                </span>
                <span className="font-mono-num text-[13px] font-semibold uppercase text-[#F3F4F6]">
                  {details.langCode}
                </span>
              </div>
            )}

            {details.statusLabel && (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="text-[12.5px] text-[#9CA3AF]">Статус сети</span>
                <span className="text-right text-[12.5px] font-medium text-[#F3F4F6]">
                  {details.wasOnlineAt ? formatDateTime(details.wasOnlineAt) : details.statusLabel}
                </span>
              </div>
            )}

            {details.botInfoVersion !== undefined && (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="text-[12.5px] text-[#9CA3AF]">Версия бота</span>
                <span className="font-mono-num text-[12.5px] font-medium text-[#F3F4F6]">
                  v{details.botInfoVersion}
                  {details.botInlinePlaceholder ? ` · inline` : ''}
                </span>
              </div>
            )}
          </div>

          {/* Collectible Fragment Usernames */}
          {details.collectibleUsernames.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                <AtSign className="h-3.5 w-3.5" />
                <span>
                  Коллекционные / доп. @username ({details.collectibleUsernames.length})
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {details.collectibleUsernames.map((u) => (
                  <button
                    key={u.username}
                    type="button"
                    onClick={() => void copyText(`@${u.username}`, 'Username')}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium cursor-pointer transition hover:bg-white/[0.08] ${
                      u.active
                        ? 'border-sky-400/30 bg-sky-500/15 text-sky-200'
                        : 'border-white/[0.12] bg-white/[0.05] text-[#9CA3AF] line-through'
                    }`}
                  >
                    <span>@{u.username}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Account Flags */}
          <section className="space-y-2">
            <div className="px-1 text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              Статусы и метки
            </div>
            {badgeList.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {badgeList.map((b) => (
                  <span
                    key={b.label}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-medium ${b.tone}`}
                  >
                    {b.icon}
                    <span>{b.label}</span>
                  </span>
                ))}
              </div>
            ) : (
              <div className="glass-subcard rounded-2xl px-3.5 py-2.5 text-[12.5px] text-[#9CA3AF]">
                Особых меток нет (обычный аккаунт)
              </div>
            )}
          </section>

          {/* Local Message-Cache Footprint */}
          {footprint && (
            <section className="space-y-2">
              <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                <MessageSquare className="h-3.5 w-3.5" />
                <span>След в локальном кэше ({footprint.scannedChatsCount} чатов)</span>
              </div>
              <div className="glass-subcard rounded-2xl divide-y divide-white/[0.07] text-[12.5px]">
                <div className="flex items-center justify-between px-3.5 py-2.5">
                  <span className="text-[#9CA3AF]">Сообщений / пересылок</span>
                  <span className="font-mono-num font-semibold text-[#F3F4F6]">
                    {footprint.totalMessagesSeen} / {footprint.totalForwardsSeen}
                  </span>
                </div>
                {footprint.firstSeenDate && (
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <span className="text-[#9CA3AF]">Первая активность</span>
                    <span className="font-medium text-[#F3F4F6]">
                      {formatShortDate(footprint.firstSeenDate)}
                    </span>
                  </div>
                )}
                {footprint.lastSeenDate && (
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <span className="text-[#9CA3AF]">Последняя активность</span>
                    <span className="font-medium text-[#F3F4F6]">
                      {formatShortDate(footprint.lastSeenDate)}
                    </span>
                  </div>
                )}
                {footprint.activeChats.length > 0 && (
                  <div className="p-1.5 space-y-0.5 max-h-40 overflow-y-auto tg-scroll">
                    {footprint.activeChats.slice(0, 10).map((c) => (
                      <button
                        key={c.chatId}
                        type="button"
                        onClick={() => {
                          if (onOpenChat) {
                            onClose();
                            onOpenChat(c.chatId, c.title);
                          }
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left transition hover:bg-white/[0.06] cursor-pointer"
                      >
                        <span className="truncate text-[#F3F4F6]">{c.title}</span>
                        <span className="shrink-0 font-mono-num text-[11px] text-[#7DD3FC]">
                          {c.count} сообщ.
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Observed Historical Names from Local Messages & Profile Snapshots */}
          <section className="space-y-2">
            <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              <History className="h-3.5 w-3.5" />
              <span>История имён и @username (локально)</span>
            </div>

            {pastObservedNames.length > 0 && (
              <div className="glass-subcard divide-y divide-white/[0.06] rounded-2xl p-1">
                {pastObservedNames.map((n) => (
                  <div
                    key={`${n.name}-${n.source}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-[12.5px]"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-[#F3F4F6]">{n.name}</div>
                      <div className="text-[10.5px] text-[#9CA3AF]">
                        {sourceLabel(n.source)} · {n.count}×
                      </div>
                    </div>
                    <span className="shrink-0 text-[10.5px] text-[#9CA3AF]">
                      {formatShortDate(n.lastSeen)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="glass-subcard divide-y divide-white/[0.06] rounded-2xl p-1">
              {history.map((h, i) => (
                <div key={`${h.at}-${i}`} className="px-3 py-2 text-[12.5px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-[#F3F4F6]">{h.name}</span>
                    <span className="shrink-0 text-[10.5px] text-[#9CA3AF]">
                      {formatDateTime(h.at)}
                    </span>
                  </div>
                  {h.username && (
                    <div className="mt-0.5 text-[11.5px] text-[#7DD3FC]">@{h.username}</div>
                  )}
                  {h.bio && (
                    <div className="mt-0.5 line-clamp-2 text-[11px] text-[#9CA3AF]">{h.bio}</div>
                  )}
                </div>
              ))}
            </div>
            <p className="px-1 text-[10.5px] leading-snug text-[#9CA3AF]/90">
              API Telegram не отдаёт глобальную историю прошлых имён и ников — выше собраны все
              наблюдавшиеся имена из кэша ваших чатов и снимков профиля.
            </p>
          </section>

          {/* Common Groups & Channels */}
          {profile.isUser && !profile.isSelf && !profile.isBot && (
            <section className="space-y-2">
              <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                <Users className="h-3.5 w-3.5" />
                <span>Общие группы ({commonChats.length})</span>
              </div>
              {commonLoading ? (
                <div className="glass-subcard flex items-center justify-center gap-2 rounded-2xl py-4 text-[12.5px] text-[#9CA3AF]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#38BDF8]" />
                  <span>Поиск общих чатов…</span>
                </div>
              ) : commonChats.length === 0 ? (
                <div className="glass-subcard rounded-2xl px-3.5 py-3 text-[12.5px] text-[#9CA3AF]">
                  Общие группы не найдены
                </div>
              ) : (
                <div className="glass-subcard divide-y divide-white/[0.06] rounded-2xl p-1 max-h-48 overflow-y-auto tg-scroll">
                  {commonChats.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        if (onOpenChat) {
                          onClose();
                          onOpenChat(c.id, c.title);
                        }
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-white/[0.06] cursor-pointer"
                    >
                      <Avatar id={c.id} title={c.title} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium text-[#F3F4F6]">
                          {c.title}
                        </div>
                        <div className="truncate text-[11px] text-[#9CA3AF]">
                          {c.username ? `@${c.username}` : c.isChannel ? 'Канал' : 'Группа'}
                          {typeof c.membersCount === 'number' ? ` · ${c.membersCount} уч.` : ''}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Open-Source Web Search */}
          {searchLinks.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Поиск в открытых источниках</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {searchLinks.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      hapticImpactLight();
                      openExternalLink(item.url);
                    }}
                    className="dark-glass-btn tap-bounce inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium text-[#7DD3FC] cursor-pointer"
                  >
                    <span>{item.label}</span>
                    <ExternalLink className="h-3 w-3 opacity-80" />
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* External Telegram Archive Bots */}
          {profile.isUser && !profile.isSelf && onOpenUsername && (
            <section className="space-y-2">
              <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                <Bot className="h-3.5 w-3.5" />
                <span>Внешние боты для проверки истории</span>
              </div>
              <div className="glass-subcard divide-y divide-white/[0.06] rounded-2xl p-1">
                {TELEGRAM_ARCHIVE_BOTS.map((bot) => (
                  <button
                    key={bot.username}
                    type="button"
                    onClick={() => {
                      hapticImpactLight();
                      void copyText(profile.id, 'ID');
                      onClose();
                      onOpenUsername(bot.username);
                    }}
                    className="flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left transition hover:bg-white/[0.06] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium text-[#7DD3FC]">
                        {bot.label}
                      </div>
                      <div className="truncate text-[11px] text-[#9CA3AF]">
                        {bot.desc} (ID скопируется)
                      </div>
                    </div>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#9CA3AF]" />
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
