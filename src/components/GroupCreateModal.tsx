import React, {useEffect, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronsUpDown,
  Globe,
  Hash,
  Loader2,
  Lock,
  Search,
  Users,
  X,
} from 'lucide-react';
import {telegramService} from '../services/telegramClient';
import {
  checkNewGroupUsername,
  createBasicGroup,
  createSupergroup,
  inviteUsersToGroup,
  setChatHistoryTTL,
  updateChannelUsername,
  updateChatPhoto,
} from '../services/groupAdminService';
import {hapticImpactLight, hapticSelection, pushBackHandler} from '../utils/native';
import {Avatar} from './Avatar';
import {AvatarCropModal} from './AvatarCropModal';

interface ContactOption {
  id: string;
  name: string;
  username?: string;
}

interface GroupCreateModalProps {
  open: boolean;
  contacts: ContactOption[];
  onClose: () => void;
  onCreated: (chatId: string, title: string, isForum: boolean) => void;
  onNotify?: (msg: string) => void;
}

const TTL_PRESETS = [
  {sec: 0, label: 'Нет'},
  {sec: 86400, label: '1 день'},
  {sec: 604800, label: '1 нед.'},
  {sec: 2592000, label: '1 месяц'},
];

function formatTtlLabel(sec: number): string {
  if (!sec || sec <= 0) return 'Нет';
  if (sec === 86400) return '1 день';
  if (sec === 604800) return '1 нед.';
  if (sec === 2592000) return '1 месяц';
  if (sec % 86400 === 0) return `${sec / 86400} дн.`;
  if (sec % 3600 === 0) return `${sec / 3600} ч.`;
  return `${Math.max(1, Math.round(sec / 60))} мин.`;
}

export const GroupCreateModal: React.FC<GroupCreateModalProps> = ({
  open,
  contacts,
  onClose,
  onCreated,
  onNotify,
}) => {
  const [kind, setKind] = useState<'supergroup' | 'group'>('supergroup');
  const [isPublic, setIsPublic] = useState(false);
  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<{
    state: 'idle' | 'checking' | 'ok' | 'error';
    message?: string;
  }>({state: 'idle'});
  const [title, setTitle] = useState('');
  const [about, setAbout] = useState('');
  const [forum, setForum] = useState(false);
  const [ttlPeriod, setTtlPeriod] = useState<number>(0);
  const [ttlMenuOpen, setTtlMenuOpen] = useState(false);
  const [customTtlOpen, setCustomTtlOpen] = useState(false);
  const [customDays, setCustomDays] = useState('2');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [cropSourceFile, setCropSourceFile] = useState<File | null>(null);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const ttlMenuRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const creatingRef = useRef(creating);
  const ttlMenuOpenRef = useRef(ttlMenuOpen);
  const customTtlOpenRef = useRef(customTtlOpen);
  const cropOpenRef = useRef(Boolean(cropSourceFile));

  onCloseRef.current = onClose;
  creatingRef.current = creating;
  ttlMenuOpenRef.current = ttlMenuOpen;
  customTtlOpenRef.current = customTtlOpen;
  cropOpenRef.current = Boolean(cropSourceFile);

  useEffect(() => {
    if (!open) {
      setKind('supergroup');
      setIsPublic(false);
      setUsername('');
      setUsernameStatus({state: 'idle'});
      setTitle('');
      setAbout('');
      setForum(false);
      setTtlPeriod(0);
      setTtlMenuOpen(false);
      setCustomTtlOpen(false);
      setCustomDays('2');
      setSearch('');
      setSelectedIds([]);
      setError(null);
      setCreating(false);
      setCropSourceFile(null);
      setPhotoFile(null);
      setPhotoPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }

    const handleBack = () => {
      if (cropOpenRef.current) {
        setCropSourceFile(null);
        return true;
      }
      if (customTtlOpenRef.current) {
        setCustomTtlOpen(false);
        return true;
      }
      if (ttlMenuOpenRef.current) {
        setTtlMenuOpen(false);
        return true;
      }
      if (!creatingRef.current) {
        onCloseRef.current();
      }
      return true;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        handleBack();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    const removeBack = pushBackHandler(handleBack);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      removeBack();
    };
  }, [open]);

  useEffect(() => {
    if (!ttlMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (ttlMenuRef.current && !ttlMenuRef.current.contains(e.target as Node)) {
        setTtlMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [ttlMenuOpen]);

  // Debounced live username check when creating a public group
  useEffect(() => {
    if (!open || !isPublic) {
      setUsernameStatus({state: 'idle'});
      return;
    }
    const clean = username.trim().replace(/^@/, '');
    if (!clean) {
      setUsernameStatus({state: 'idle'});
      return;
    }
    if (!/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(clean)) {
      setUsernameStatus({
        state: 'error',
        message: 'От 5 до 32 символов: латиница, цифры и _ (с буквы)',
      });
      return;
    }
    const client = telegramService.getRawClient();
    if (!client) {
      setUsernameStatus({state: 'idle'});
      return;
    }
    let cancelled = false;
    setUsernameStatus({state: 'checking', message: 'Проверка…'});
    const timer = window.setTimeout(async () => {
      const res = await checkNewGroupUsername(client, clean);
      if (cancelled) return;
      setUsernameStatus(
        res.available
          ? {state: 'ok', message: `t.me/${clean} свободна`}
          : {state: 'error', message: res.error || 'Эта ссылка уже занята'}
      );
    }, 420);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, isPublic, username]);

  if (!open || typeof document === 'undefined') return null;

  const q = search.trim().toLowerCase();
  const filteredContacts = q
    ? contacts.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (c.username && c.username.toLowerCase().includes(q))
      )
    : contacts;

  const toggleContact = (id: string) => {
    hapticSelection();
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Выберите изображение для аватарки группы');
      return;
    }
    hapticSelection();
    setError(null);
    setCropSourceFile(file);
  };

  const handleApplyCustomTtl = () => {
    const parsed = Number(customDays);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 365) {
      setError('Укажите срок от 1 до 365 дней');
      return;
    }
    hapticSelection();
    setTtlPeriod(Math.round(parsed) * 86400);
    setCustomTtlOpen(false);
    setTtlMenuOpen(false);
    setError(null);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (creating) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Введите название группы');
      return;
    }

    const cleanUsername = isPublic ? username.trim().replace(/^@/, '') : '';
    if (isPublic) {
      if (!cleanUsername) {
        setError('Укажите ссылку (юзернейм) для публичной группы или выберите «Частная»');
        return;
      }
      if (!/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(cleanUsername)) {
        setError('Юзернейм: от 5 до 32 символов (латиница, цифры, _), начинается с буквы');
        return;
      }
      if (usernameStatus.state === 'error') {
        setError(usernameStatus.message || 'Выбранная ссылка недоступна');
        return;
      }
    }

    const client = telegramService.getRawClient();
    if (!client) {
      setError('Нет подключения к Telegram');
      return;
    }

    // Public groups require supergroup in Telegram MTProto
    const effectiveKind: 'supergroup' | 'group' = isPublic ? 'supergroup' : kind;

    setCreating(true);
    setError(null);
    hapticImpactLight();
    try {
      await telegramService.ensureConnected();

      const res =
        effectiveKind === 'group'
          ? await createBasicGroup(client, cleanTitle, selectedIds)
          : await createSupergroup(client, {
              title: cleanTitle,
              about: about.trim(),
              forum,
              ttlPeriod: ttlPeriod > 0 ? ttlPeriod : undefined,
            });

      if (res.entity) {
        telegramService.registerEntity(res.id, res.entity);
      }

      const notices: string[] = [];

      // Assign public username right after creating supergroup
      if (isPublic && cleanUsername && effectiveKind === 'supergroup') {
        try {
          await updateChannelUsername(client, res.id, cleanUsername);
        } catch (uErr) {
          const uMsg = uErr instanceof Error ? uErr.message : String(uErr ?? '');
          if (uMsg.includes('USERNAME_OCCUPIED')) {
            notices.push(`ссылка @${cleanUsername} уже занята`);
          } else if (uMsg.includes('CHANNELS_ADMIN_PUBLIC_TOO_MUCH')) {
            notices.push('достигнут лимит публичных групп/каналов');
          } else {
            notices.push(`не удалось задать @${cleanUsername}`);
          }
        }
      }

      // Invite selected users into newly created supergroup
      let missingCount = res.missingInviteesCount ?? 0;
      if (effectiveKind === 'supergroup' && selectedIds.length > 0) {
        try {
          const invRes = await inviteUsersToGroup(client, res.id, selectedIds);
          missingCount += invRes.missingCount;
        } catch {
          notices.push('часть участников не добавлена');
        }
      }

      // Apply cropped JPEG photo and immediately update cached avatar across the app
      if (photoFile) {
        try {
          const blob = await updateChatPhoto(client, res.id, photoFile);
          telegramService.setCachedChatAvatar(res.id, blob);
        } catch (pErr) {
          const pMsg = pErr instanceof Error ? pErr.message : '';
          notices.push(pMsg ? `фото не применилось: ${pMsg}` : 'фото не применилось');
        }
      }

      // Apply auto-delete TTL timer if selected (for basic groups)
      if (ttlPeriod > 0 && effectiveKind === 'group') {
        try {
          await setChatHistoryTTL(client, res.id, ttlPeriod);
        } catch {
          // Non-fatal
        }
      }

      if (missingCount > 0) {
        notices.push(`${missingCount} чел. не добавлены из-за настроек приватности`);
      }

      const label = res.isForum
        ? `Форум «${res.title}» создан`
        : `Группа «${res.title}» создана`;
      onNotify?.(notices.length > 0 ? `${label} (${notices.join('; ')})` : label);
      onCreated(res.id, res.title, res.isForum);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('CHANNELS_TOO_MUCH')) {
        setError('Достигнут лимит созданных супергрупп и каналов на аккаунте.');
      } else if (msg.includes('CHAT_TITLE_EMPTY')) {
        setError('Введите название группы');
      } else if (msg.includes('FLOOD_WAIT')) {
        setError('Слишком много попыток подряд. Подождите немного и повторите.');
      } else {
        setError(msg || 'Не удалось создать группу');
      }
    } finally {
      setCreating(false);
    }
  };

  const canCreate =
    Boolean(title.trim()) &&
    !creating &&
    (!isPublic || (Boolean(username.trim()) && usernameStatus.state !== 'error'));

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[10015] flex flex-col bg-[#141416] text-white animate-backdrop-in sm:items-center sm:justify-center sm:bg-black/70 sm:p-4 sm:backdrop-blur-md"
      onClick={(e) => {
        e.stopPropagation();
        if (!creating && e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full flex-col overflow-hidden bg-[#161618] sm:h-auto sm:max-h-[88dvh] sm:max-w-[440px] sm:rounded-[30px] sm:border sm:border-white/[0.12] sm:shadow-[0_28px_80px_rgba(0,0,0,0.75)]"
      >
        {/* Top Bar matching Telegram iOS screenshot */}
        <header className="flex shrink-0 items-center justify-between px-4 pb-3 pt-4 safe-pt">
          <button
            type="button"
            disabled={creating}
            onClick={onClose}
            aria-label="Назад"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.16] bg-white/[0.09] text-white backdrop-blur-xl shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.22)] transition hover:bg-white/[0.15] active:scale-95 disabled:opacity-50 cursor-pointer"
          >
            <ChevronLeft className="h-5 w-5 -ml-0.5" strokeWidth={2.2} />
          </button>

          <h2 className="text-[17.5px] font-semibold tracking-[-0.015em] text-white">
            Группа
          </h2>

          <button
            type="submit"
            disabled={!canCreate}
            className={`flex h-10 items-center justify-center gap-1.5 rounded-full border px-4 text-[14.5px] font-semibold transition active:scale-95 cursor-pointer ${
              canCreate
                ? 'border-[#54aef7]/50 bg-[#2B9AF3] text-white shadow-[0_6px_18px_rgba(43,154,243,0.35),inset_0_1px_0.5px_rgba(255,255,255,0.32)] hover:bg-[#1f8de6]'
                : 'border-white/[0.14] bg-white/[0.09] text-white/45 cursor-not-allowed'
            }`}
          >
            {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <span>Создать</span>}
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-6 pt-2 tg-scroll safe-pb">
          {/* Avatar + Group Name card */}
          <div className="flex items-center gap-3.5 rounded-[24px] border border-white/[0.07] bg-[#222225] px-4 py-3.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={creating}
              onClick={() => fileInputRef.current?.click()}
              aria-label="Выбрать фото группы"
              className="relative flex h-[54px] w-[54px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/[0.12] text-white/85 transition hover:bg-white/[0.18] active:scale-95 cursor-pointer"
            >
              {photoPreview ? (
                <img
                  src={photoPreview}
                  alt="Фото группы"
                  className="h-full w-full object-cover"
                />
              ) : (
                <Camera className="h-6 w-6" strokeWidth={1.9} />
              )}
            </button>

            <input
              type="text"
              value={title}
              maxLength={128}
              autoFocus
              disabled={creating}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Название группы"
              className="min-w-0 flex-1 bg-transparent text-[19px] font-normal text-white caret-[#2B9AF3] placeholder:text-white/38 outline-none"
            />
            {title && (
              <button
                type="button"
                onClick={() => setTitle('')}
                aria-label="Очистить"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/15 text-white/70 hover:bg-white/25 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Group Type & Username (just like channel creation!) */}
          <div className="space-y-2">
            <div className="px-2 text-[11.5px] font-medium uppercase tracking-wide text-white/45">
              Тип группы
            </div>
            <div className="overflow-hidden rounded-[22px] border border-white/[0.07] bg-[#222225] divide-y divide-white/[0.06]">
              <button
                type="button"
                disabled={creating}
                onClick={() => {
                  hapticSelection();
                  setIsPublic(false);
                }}
                className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-white/[0.04] cursor-pointer"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                  {!isPublic && <Check className="h-4.5 w-4.5 text-[#54aef7]" strokeWidth={2.5} />}
                </span>
                <Lock className="h-4 w-4 shrink-0 text-white/55" />
                <span className="flex-1 text-[16px] text-white">Частная</span>
              </button>

              <button
                type="button"
                disabled={creating}
                onClick={() => {
                  hapticSelection();
                  setIsPublic(true);
                  setKind('supergroup');
                }}
                className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-white/[0.04] cursor-pointer"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                  {isPublic && <Check className="h-4.5 w-4.5 text-[#54aef7]" strokeWidth={2.5} />}
                </span>
                <Globe className="h-4 w-4 shrink-0 text-[#54aef7]" />
                <span className="flex-1 text-[16px] text-white">Публичная</span>
              </button>
            </div>

            {isPublic && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center rounded-[20px] border border-white/[0.08] bg-[#222225] px-4 py-3">
                  <span className="shrink-0 select-none text-[15.5px] text-white/45">
                    t.me/
                  </span>
                  <input
                    type="text"
                    value={username}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={32}
                    disabled={creating}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^a-zA-Z0-9_]/g, '');
                      setUsername(val);
                      if (error) setError(null);
                    }}
                    placeholder="ссылка_группы"
                    className="min-w-0 flex-1 bg-transparent text-[15.5px] text-white caret-[#2B9AF3] placeholder:text-white/32 outline-none"
                  />
                  {usernameStatus.state === 'checking' && (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-white/55" />
                  )}
                  {usernameStatus.state === 'ok' && (
                    <Check className="h-4 w-4 shrink-0 text-[#30D158]" strokeWidth={2.6} />
                  )}
                </div>
                {usernameStatus.message && (
                  <p
                    className={`px-2 text-[12px] ${
                      usernameStatus.state === 'ok'
                        ? 'text-[#30D158]'
                        : usernameStatus.state === 'error'
                          ? 'text-rose-400'
                          : 'text-white/48'
                    }`}
                  >
                    {usernameStatus.message}
                  </p>
                )}
              </div>
            )}

            <p className="px-2 text-[12px] leading-relaxed text-white/45">
              {isPublic
                ? 'Публичную группу может найти любой пользователь через поиск Telegram по ссылке t.me/…'
                : 'В частные группы можно попасть только по приглашению или пригласительной ссылке.'}
            </p>
          </div>

          {/* Auto-delete messages dropdown card */}
          <div ref={ttlMenuRef} className="relative space-y-2">
            <button
              type="button"
              disabled={creating}
              onClick={() => {
                hapticSelection();
                setTtlMenuOpen((v) => !v);
              }}
              className="flex w-full items-center justify-between rounded-[22px] border border-white/[0.07] bg-[#222225] px-4 py-3.5 text-left transition hover:bg-[#28282c] active:scale-[0.99] cursor-pointer"
            >
              <span className="text-[16px] font-normal text-white">
                Автоудаление сообщений
              </span>
              <div className="flex items-center gap-1.5 text-white/55">
                {ttlPeriod > 0 && (
                  <span className="text-[14.5px] font-medium text-[#7DD3FC]">
                    {formatTtlLabel(ttlPeriod)}
                  </span>
                )}
                <ChevronsUpDown className="h-4.5 w-4.5" />
              </div>
            </button>

            {ttlMenuOpen && (
              <div
                role="menu"
                className="absolute right-1 top-[56px] z-40 w-[238px] overflow-hidden rounded-[22px] border border-white/[0.18] bg-[#242428]/95 py-1.5 backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.22),0_20px_54px_rgba(0,0,0,0.72)] animate-modal-in"
                onClick={(e) => e.stopPropagation()}
              >
                {TTL_PRESETS.map((opt) => {
                  const selected = ttlPeriod === opt.sec;
                  return (
                    <button
                      key={opt.sec}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        hapticSelection();
                        setTtlPeriod(opt.sec);
                        setTtlMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[16px] text-white transition hover:bg-white/[0.10] active:bg-white/[0.14] cursor-pointer"
                    >
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                        {selected && <Check className="h-4.5 w-4.5 text-white" strokeWidth={2.5} />}
                      </span>
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
                <div className="my-1 h-px bg-white/[0.10]" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    hapticSelection();
                    setTtlMenuOpen(false);
                    setCustomTtlOpen(true);
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[16px] text-white transition hover:bg-white/[0.10] active:bg-white/[0.14] cursor-pointer"
                >
                  <span className="h-5 w-5 shrink-0" />
                  <span>Выбрать другой срок...</span>
                </button>
              </div>
            )}
          </div>

          {/* Group Kind (locked to supergroup when Public) + Description + Topics */}
          <div className="space-y-3">
            {!isPublic && (
              <div className="grid grid-cols-2 gap-1.5 rounded-[18px] border border-white/[0.07] bg-[#222225] p-1">
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setKind('supergroup');
                  }}
                  className={`rounded-[14px] py-2 text-[13px] font-semibold transition cursor-pointer ${
                    kind === 'supergroup'
                      ? 'bg-white/[0.14] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
                      : 'text-white/55 hover:text-white/85'
                  }`}
                >
                  Супергруппа
                </button>
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setKind('group');
                  }}
                  className={`rounded-[14px] py-2 text-[13px] font-semibold transition cursor-pointer ${
                    kind === 'group'
                      ? 'bg-white/[0.14] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
                      : 'text-white/55 hover:text-white/85'
                  }`}
                >
                  Обычная группа
                </button>
              </div>
            )}

            {(kind === 'supergroup' || isPublic) && (
              <>
                <div className="rounded-[22px] border border-white/[0.07] bg-[#222225] px-4 py-3">
                  <textarea
                    value={about}
                    maxLength={255}
                    rows={2}
                    disabled={creating}
                    onChange={(e) => setAbout(e.target.value)}
                    placeholder="Описание (необязательно)"
                    className="w-full resize-none bg-transparent text-[15px] text-white placeholder:text-white/38 outline-none"
                  />
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={forum}
                  onClick={() => {
                    hapticSelection();
                    setForum((p) => !p);
                  }}
                  className="flex w-full items-center justify-between rounded-[22px] border border-white/[0.07] bg-[#222225] px-4 py-3 text-left transition hover:bg-[#28282c] cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[#0A84FF] text-white">
                      <Hash className="h-4.5 w-4.5" />
                    </span>
                    <div>
                      <div className="text-[15px] font-medium text-white">Темы (Форум)</div>
                      <div className="text-[11.5px] text-white/48">
                        Разделить группу на отдельные темы
                      </div>
                    </div>
                  </div>
                  <span
                    className={`relative inline-flex h-[30px] w-[50px] shrink-0 items-center rounded-full p-[3px] transition-colors ${
                      forum ? 'bg-[#30D158]' : 'bg-white/[0.16]'
                    }`}
                  >
                    <span
                      className={`h-[24px] w-[24px] rounded-full bg-white shadow transition-transform ${
                        forum ? 'translate-x-[20px]' : 'translate-x-0'
                      }`}
                    />
                  </span>
                </button>
              </>
            )}
          </div>

          {/* Invite Contacts Section */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between px-2">
              <span className="flex items-center gap-1.5 text-[12px] font-medium uppercase tracking-wide text-white/48">
                <Users className="h-3.5 w-3.5" />
                <span>Участники ({selectedIds.length})</span>
              </span>
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-[12px] font-medium text-[#54aef7] cursor-pointer"
                >
                  Сбросить
                </button>
              )}
            </div>

            <div className="overflow-hidden rounded-[22px] border border-white/[0.07] bg-[#222225]">
              <div className="relative flex items-center border-b border-white/[0.07] px-3.5">
                <Search className="pointer-events-none h-4 w-4 shrink-0 text-white/40" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Поиск контактов…"
                  className="h-10 min-w-0 flex-1 bg-transparent pl-2.5 text-[14px] text-white placeholder:text-white/38 outline-none"
                />
              </div>
              <div className="divide-y divide-white/[0.05] touch-pan-y">
                {filteredContacts.length === 0 ? (
                  <p className="py-5 text-center text-[13px] text-white/45">
                    Контакты не найдены
                  </p>
                ) : (
                  filteredContacts.map((c) => {
                    const checked = selectedIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleContact(c.id)}
                        className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition hover:bg-white/[0.05] active:bg-white/[0.08] cursor-pointer"
                      >
                        <Avatar id={c.id} title={c.name} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[14.5px] font-medium text-white">
                            {c.name}
                          </div>
                          {c.username && (
                            <div className="truncate text-[12px] text-white/45">
                              @{c.username}
                            </div>
                          )}
                        </div>
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition ${
                            checked
                              ? 'border-[#2B9AF3] bg-[#2B9AF3] text-white'
                              : 'border-white/25 text-transparent'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" strokeWidth={3} />
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-[18px] border border-rose-400/30 bg-rose-500/15 px-3.5 py-2.5 text-[13px] text-rose-100">
              {error}
            </div>
          )}
        </div>
      </form>

      {/* Custom Auto-delete Timer Modal */}
      {customTtlOpen && (
        <div
          className="fixed inset-0 z-[10025] flex items-center justify-center bg-black/68 p-5 backdrop-blur-md animate-backdrop-in"
          onClick={(e) => {
            e.stopPropagation();
            setCustomTtlOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[300px] space-y-4 rounded-[26px] border border-white/[0.16] bg-[#222225]/96 p-5 shadow-2xl backdrop-blur-2xl animate-modal-in"
          >
            <h3 className="text-center text-[16px] font-semibold text-white">
              Другой срок автоудаления
            </h3>
            <div className="flex items-center justify-center gap-2 rounded-[16px] border border-white/[0.12] bg-black/30 px-4 py-2.5">
              <input
                type="number"
                min={1}
                max={365}
                value={customDays}
                onChange={(e) => setCustomDays(e.target.value)}
                className="w-20 bg-transparent text-center text-[20px] font-semibold text-white outline-none"
              />
              <span className="text-[14px] text-white/60">дн.</span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCustomTtlOpen(false)}
                className="flex h-10 flex-1 items-center justify-center rounded-[14px] bg-white/[0.08] text-[13.5px] font-medium text-white/80 cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleApplyCustomTtl}
                className="flex h-10 flex-1 items-center justify-center rounded-[14px] bg-[#2B9AF3] text-[13.5px] font-semibold text-white cursor-pointer"
              >
                Готово
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Circular Avatar Crop & Zoom Editor */}
      <AvatarCropModal
        open={Boolean(cropSourceFile)}
        file={cropSourceFile}
        title="Фото группы"
        onCancel={() => setCropSourceFile(null)}
        onConfirm={(croppedFile, previewUrl) => {
          setCropSourceFile(null);
          setPhotoFile(croppedFile);
          setPhotoPreview((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return previewUrl;
          });
        }}
      />
    </div>,
    document.body
  );
};
