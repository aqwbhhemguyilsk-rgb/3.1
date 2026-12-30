
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Globe,
  Link2,
  Loader2,
  Lock,
  Megaphone,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {Api} from 'teleproto';
import {
  checkChannelUsernameAvailable,
  createNewContact,
  createTelegramChannel,
  fetchTelegramContacts,
  formatTelegramUserStatus,
  telegramService,
  type TelegramContactItem,
} from '../services/telegramClient';
import type {ChatDialog} from '../types/telegram';
import {triggerHaptic} from '../utils/native';
import {Avatar} from './Avatar';
import {AvatarCropModal} from './AvatarCropModal';
import {GroupCreateModal} from './GroupCreateModal';

interface ContactsScreenProps {
  onBack: () => void;
  onOpenChat: (dialog: ChatDialog) => void;
  onChannelCreated: (dialog: ChatDialog, inviteLink?: string) => void;
  onNotify?: (text: string) => void;
}

type ChannelWizardStep = null | 1 | 2;
type UsernameCheckState = 'idle' | 'invalid' | 'checking' | 'available' | 'taken';

function buildDialogFromUser(user: Api.User, fallbackName?: string): ChatDialog {
  const id = user.id.toString();
  const firstName = user.firstName || '';
  const lastName = user.lastName || '';
  const title =
    [firstName, lastName].filter(Boolean).join(' ').trim() ||
    fallbackName?.trim() ||
    user.username ||
    'Без имени';
  const statusInfo = formatTelegramUserStatus(user.status);

  return {
    id,
    peerKey: `user:${id}`,
    title,
    username: user.username || undefined,
    isUser: true,
    isContact: true,
    isBot: Boolean(user.bot),
    isGroup: false,
    isChannel: false,
    isSaved: Boolean(user.self),
    isArchived: false,
    folderId: 0,
    isMuted: false,
    unreadMark: false,
    unreadCount: 0,
    lastMessageText: statusInfo.statusText,
    lastMessageDate: Math.floor(Date.now() / 1000),
    lastMessageOut: false,
    lastMessageRead: true,
    online: statusInfo.isOnline,
    entity: user,
  };
}

function buildDialogFromCreatedChannel(
  channelId: string,
  title: string,
  rawChannel: Api.Channel,
  isPublic: boolean,
  username?: string
): ChatDialog {
  const dialogId = `-100${channelId}`;
  return {
    id: dialogId,
    peerKey: `channel:${channelId}`,
    title: title.trim() || rawChannel.title || 'Новый канал',
    username: isPublic && username ? username.replace(/^@/, '').trim() : rawChannel.username || undefined,
    isUser: false,
    isContact: false,
    isBot: false,
    isGroup: false,
    isChannel: true,
    isSaved: false,
    isArchived: false,
    folderId: 0,
    isMuted: false,
    unreadMark: false,
    unreadCount: 0,
    lastMessageText: 'Канал создан',
    lastMessageDate: Math.floor(Date.now() / 1000),
    lastMessageOut: true,
    lastMessageRead: true,
    participantsCount: 1,
    isLeft: false,
    entity: rawChannel,
  };
}

export const ContactsScreen: React.FC<ContactsScreenProps> = ({
  onBack,
  onOpenChat,
  onChannelCreated,
  onNotify,
}) => {
  const [contacts, setContacts] = useState<TelegramContactItem[]>([]);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Create contact modal state
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [contactFirstName, setContactFirstName] = useState('');
  const [contactLastName, setContactLastName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);

  // Two-step create channel wizard state
  const [channelStep, setChannelStep] = useState<ChannelWizardStep>(null);
  const [channelTitle, setChannelTitle] = useState('');
  const [channelAbout, setChannelAbout] = useState('');
  const [channelPhotoFile, setChannelPhotoFile] = useState<File | null>(null);
  const [channelPhotoPreview, setChannelPhotoPreview] = useState<string | null>(null);
  const [channelCropFile, setChannelCropFile] = useState<File | null>(null);
  const [channelIsPublic, setChannelIsPublic] = useState(true);
  const [channelUsername, setChannelUsername] = useState('');
  const [usernameState, setUsernameState] = useState<UsernameCheckState>('idle');
  const [channelCreating, setChannelCreating] = useState(false);
  const [channelError, setChannelError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const usernameReqRef = useRef(0);

  const loadContacts = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      await telegramService.ensureConnected();
      const client = telegramService.getRawClient();
      if (!client) {
        setLoadError('Нет подключения к Telegram');
        setContacts([]);
        return;
      }
      const list = await fetchTelegramContacts(client);
      for (const item of list) {
        telegramService.registerEntity(item.id, item.rawUser);
      }
      setContacts(list);
    } catch {
      setLoadError('Не удалось загрузить контакты');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadContacts();
  }, [loadContacts]);

  useEffect(() => {
    return () => {
      if (channelPhotoPreview) {
        URL.revokeObjectURL(channelPhotoPreview);
      }
    };
  }, [channelPhotoPreview]);

  useEffect(() => {
    if (!contactModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !contactSubmitting) {
        setContactModalOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [contactModalOpen, contactSubmitting]);

  // Debounced availability check for public channel username
  useEffect(() => {
    if (channelStep !== 2 || !channelIsPublic) {
      usernameReqRef.current += 1;
      setUsernameState('idle');
      return;
    }

    const clean = channelUsername.replace(/^@/, '').trim();
    if (!clean) {
      usernameReqRef.current += 1;
      setUsernameState('idle');
      return;
    }
    if (clean.length < 5 || !/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(clean)) {
      usernameReqRef.current += 1;
      setUsernameState('invalid');
      return;
    }

    const reqId = ++usernameReqRef.current;
    setUsernameState('checking');

    const timer = window.setTimeout(async () => {
      const client = telegramService.getRawClient();
      if (!client) {
        if (usernameReqRef.current === reqId) setUsernameState('idle');
        return;
      }
      const available = await checkChannelUsernameAvailable(
        client,
        new Api.InputChannelEmpty(),
        clean
      );
      if (usernameReqRef.current === reqId) {
        setUsernameState(available ? 'available' : 'taken');
      }
    }, 450);

    return () => {
      window.clearTimeout(timer);
    };
  }, [channelStep, channelIsPublic, channelUsername]);

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contacts;
    const cleanQ = q.replace(/^@/, '');
    return contacts.filter((c) => {
      return (
        c.fullName.toLowerCase().includes(q) ||
        (c.username ? `@${c.username}`.toLowerCase().includes(q) : false) ||
        (c.username ? c.username.toLowerCase().includes(cleanQ) : false) ||
        (c.phone ? c.phone.toLowerCase().includes(q) : false)
      );
    });
  }, [contacts, search]);

  const handleOpenContactModal = () => {
    triggerHaptic('light');
    setContactFirstName('');
    setContactLastName('');
    setContactPhone('');
    setContactError(null);
    setContactModalOpen(true);
  };

  const handleCreateContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (contactSubmitting) return;

    const firstName = contactFirstName.trim();
    const lastName = contactLastName.trim();
    const phone = contactPhone.trim();

    if (!firstName) {
      setContactError('Введите имя контакта');
      return;
    }
    if (!phone || phone.replace(/\D/g, '').length < 6) {
      setContactError('Введите корректный номер телефона');
      return;
    }

    setContactSubmitting(true);
    setContactError(null);
    triggerHaptic('light');

    try {
      await telegramService.ensureConnected();
      const client = telegramService.getRawClient();
      if (!client) {
        setContactError('Нет подключения к Telegram');
        return;
      }
      const res = await createNewContact(client, phone, firstName, lastName);
      if (!res.success || !res.user) {
        setContactError(res.error || 'Не удалось добавить контакт');
        return;
      }

      const userId = res.user.id.toString();
      telegramService.registerEntity(userId, res.user);
      const fullName = [firstName, lastName].filter(Boolean).join(' ');
      const dialog = buildDialogFromUser(res.user, fullName);
      onNotify?.(`Контакт «${dialog.title}» добавлен`);
      setContactModalOpen(false);
      void loadContacts();
      onOpenChat(dialog);
    } catch {
      setContactError('Не удалось добавить контакт');
    } finally {
      setContactSubmitting(false);
    }
  };

  const resetChannelWizard = () => {
    setChannelStep(null);
    setChannelTitle('');
    setChannelAbout('');
    setChannelPhotoFile(null);
    setChannelPhotoPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setChannelIsPublic(true);
    setChannelUsername('');
    setUsernameState('idle');
    setChannelError(null);
  };

  const handleOpenChannelWizard = () => {
    triggerHaptic('light');
    resetChannelWizard();
    setChannelStep(1);
  };

  const handleChannelPhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setChannelError('Выберите файл изображения');
      return;
    }
    triggerHaptic('light');
    setChannelError(null);
    setChannelCropFile(file);
  };

  const handleChannelNext = () => {
    if (!channelTitle.trim()) {
      setChannelError('Введите название канала');
      return;
    }
    triggerHaptic('light');
    setChannelError(null);
    setChannelStep(2);
  };

  const handleCreateChannelSubmit = async () => {
    if (channelCreating) return;
    const title = channelTitle.trim();
    if (!title) {
      setChannelError('Введите название канала');
      setChannelStep(1);
      return;
    }

    const cleanUsername = channelUsername.replace(/^@/, '').trim();
    if (channelIsPublic) {
      if (!cleanUsername || cleanUsername.length < 5 || !/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(cleanUsername)) {
        setChannelError('Юзернейм должен начинаться с буквы и содержать минимум 5 символов (a-z, 0-9, _)');
        return;
      }
      if (usernameState === 'taken') {
        setChannelError('Это имя уже занято, выберите другое');
        return;
      }
    }

    setChannelCreating(true);
    setChannelError(null);
    triggerHaptic('medium');

    try {
      await telegramService.ensureConnected();
      const client = telegramService.getRawClient();
      if (!client) {
        setChannelError('Нет подключения к Telegram');
        return;
      }

      const result = await createTelegramChannel(client, {
        title,
        about: channelAbout.trim(),
        isPublic: channelIsPublic,
        username: channelIsPublic ? cleanUsername : undefined,
        photoFile: channelPhotoFile,
      });

      const dialogId = `-100${result.channelId}`;
      telegramService.registerEntity(dialogId, result.rawChannel);
      const dialog = buildDialogFromCreatedChannel(
        result.channelId,
        title,
        result.rawChannel,
        channelIsPublic,
        channelIsPublic ? cleanUsername : undefined
      );

      resetChannelWizard();
      onChannelCreated(dialog, result.inviteLink);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('USERNAME_OCCUPIED')) {
        setUsernameState('taken');
        setChannelError('Это имя уже занято, выберите другое');
      } else if (msg.includes('USERNAME_INVALID')) {
        setUsernameState('invalid');
        setChannelError('Недопустимое имя канала');
      } else if (msg.includes('CHANNELS_ADMIN_PUBLIC_TOO_MUCH')) {
        setChannelError('Достигнут лимит публичных каналов на аккаунте. Выберите частный канал.');
      } else {
        setChannelError(msg || 'Не удалось создать канал');
      }
    } finally {
      setChannelCreating(false);
    }
  };

  // ==================== CHANNEL CREATION WIZARD (2 STEPS) ====================
  if (channelStep !== null) {
    const canFinishPublic =
      !channelIsPublic ||
      (channelUsername.replace(/^@/, '').trim().length >= 5 &&
        usernameState !== 'taken' &&
        usernameState !== 'invalid' &&
        usernameState !== 'checking');

    return (
      <aside className="glass-panel animate-chat-enter flex h-full w-full flex-col border-r safe-pt safe-pl safe-pb">
        {/* Wizard header */}
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.1] px-3 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setChannelError(null);
                if (channelStep === 2) {
                  setChannelStep(1);
                } else {
                  resetChannelWizard();
                }
              }}
              aria-label="Назад"
              className="tap-bounce dark-glass-btn flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center rounded-full text-[#E5E7EB] cursor-pointer"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h2 className="truncate text-[16px] font-semibold text-[#F3F4F6]">
                {channelStep === 1 ? 'Новый канал' : 'Тип канала'}
              </h2>
              <p className="text-[11px] text-[#9CA3AF]">Шаг {channelStep} из 2</p>
            </div>
          </div>

          {channelStep === 2 && (
            <button
              type="button"
              disabled={channelCreating || !canFinishPublic}
              onClick={handleCreateChannelSubmit}
              aria-label="Создать канал"
              title="Создать канал"
              className="tap-bounce glass-btn-accent flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center rounded-full text-white disabled:opacity-45 cursor-pointer"
            >
              {channelCreating ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Check className="h-5 w-5" />
              )}
            </button>
          )}
        </div>

        {/* Wizard content */}
        <div className="flex-1 overflow-y-auto tg-scroll px-4 py-5">
          {channelStep === 1 ? (
            <div className="space-y-5">
              {/* Avatar picker + Title */}
              <div className="glass-card flex items-center gap-4 rounded-3xl p-4">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleChannelPhotoChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Выбрать аватарку канала"
                  className="tap-bounce relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/20 bg-white/[0.08] text-[#7DD3FC] cursor-pointer"
                >
                  {channelPhotoPreview ? (
                    <img
                      src={channelPhotoPreview}
                      alt="Превью канала"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Camera className="h-6 w-6" />
                  )}
                </button>

                <div className="min-w-0 flex-1">
                  <label className="mb-1 block text-[11px] font-medium text-[#9CA3AF]">
                    Название канала
                  </label>
                  <input
                    type="text"
                    value={channelTitle}
                    onChange={(e) => {
                      setChannelTitle(e.target.value);
                      if (channelError) setChannelError(null);
                    }}
                    maxLength={128}
                    placeholder="Например, Новости Луна"
                    className="glass-input h-10 w-full px-3 text-[14px] text-[#F3F4F6] placeholder-[#9CA3AF]/60 outline-none"
                  />
                </div>
              </div>

              {/* Description */}
              <div className="glass-card rounded-3xl p-4">
                <label className="mb-1.5 block text-[12px] font-medium text-[#9CA3AF]">
                  Описание (необязательно)
                </label>
                <textarea
                  rows={3}
                  value={channelAbout}
                  onChange={(e) => setChannelAbout(e.target.value)}
                  maxLength={255}
                  placeholder="Расскажите, о чём ваш канал"
                  className="glass-input w-full resize-none rounded-2xl px-3 py-2.5 text-[13px] leading-relaxed text-[#F3F4F6] placeholder-[#9CA3AF]/60 outline-none"
                />
                <p className="mt-1.5 text-[11px] text-[#6B7280]">
                  Вы можете добавить описание позже в настройках канала.
                </p>
              </div>

              {channelError && (
                <div className="rounded-2xl border border-red-500/35 bg-red-500/12 px-3.5 py-2.5 text-xs text-red-200">
                  {channelError}
                </div>
              )}

              <button
                type="button"
                onClick={handleChannelNext}
                className="tap-bounce glass-btn-accent flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[14px] font-semibold text-white cursor-pointer"
              >
                <span>Далее</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Public option */}
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setChannelIsPublic(true);
                  setChannelError(null);
                }}
                className={`glass-card tap-bounce flex w-full items-start gap-3 rounded-3xl p-4 text-left transition-colors cursor-pointer ${
                  channelIsPublic ? 'border-[#38BDF8]/55 ring-1 ring-[#38BDF8]/30' : ''
                }`}
              >
                <span
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border ${
                    channelIsPublic
                      ? 'border-[#38BDF8]/50 bg-[#38BDF8]/20 text-[#7DD3FC]'
                      : 'border-white/12 bg-white/[0.06] text-[#9CA3AF]'
                  }`}
                >
                  <Globe className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-semibold text-[#F3F4F6]">
                      Публичный канал
                    </span>
                    <span
                      className={`h-4 w-4 shrink-0 rounded-full border-2 ${
                        channelIsPublic
                          ? 'border-[#38BDF8] bg-[#38BDF8]'
                          : 'border-white/30 bg-transparent'
                      }`}
                    />
                  </div>
                  <p className="mt-1 text-[12px] leading-relaxed text-[#9CA3AF]">
                    Публичные каналы можно найти через поиск, подписаться на них может любой пользователь.
                  </p>
                </div>
              </button>

              {/* Public username field */}
              {channelIsPublic && (
                <div className="glass-card rounded-3xl p-4">
                  <label className="mb-1.5 block text-[12px] font-medium text-[#9CA3AF]">
                    Постоянная ссылка
                  </label>
                  <div className="glass-input flex h-11 items-center gap-1 rounded-2xl px-3">
                    <span className="shrink-0 font-mono-num text-[13px] text-[#7DD3FC]">
                      t.me/
                    </span>
                    <input
                      type="text"
                      value={channelUsername}
                      onChange={(e) => {
                        setChannelUsername(e.target.value.replace(/\s+/g, ''));
                        if (channelError) setChannelError(null);
                      }}
                      maxLength={32}
                      autoCapitalize="none"
                      autoCorrect="off"
                      placeholder="username"
                      className="min-w-0 flex-1 bg-transparent text-[13px] text-[#F3F4F6] placeholder-[#9CA3AF]/55 outline-none"
                    />
                    {usernameState === 'checking' && (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#7DD3FC]" />
                    )}
                  </div>

                  {usernameState === 'available' && (
                    <p className="mt-2 text-xs font-medium text-emerald-400">
                      Имя доступно
                    </p>
                  )}
                  {usernameState === 'taken' && (
                    <p className="mt-2 text-xs font-medium text-red-400">
                      Это имя уже занято
                    </p>
                  )}
                  {usernameState === 'invalid' && (
                    <p className="mt-2 text-xs text-red-300/90">
                      Минимум 5 символов: латинские буквы, цифры и _, начинать с буквы.
                    </p>
                  )}
                </div>
              )}

              {/* Private option */}
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setChannelIsPublic(false);
                  setChannelError(null);
                }}
                className={`glass-card tap-bounce flex w-full items-start gap-3 rounded-3xl p-4 text-left transition-colors cursor-pointer ${
                  !channelIsPublic ? 'border-[#38BDF8]/55 ring-1 ring-[#38BDF8]/30' : ''
                }`}
              >
                <span
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border ${
                    !channelIsPublic
                      ? 'border-[#38BDF8]/50 bg-[#38BDF8]/20 text-[#7DD3FC]'
                      : 'border-white/12 bg-white/[0.06] text-[#9CA3AF]'
                  }`}
                >
                  <Lock className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-semibold text-[#F3F4F6]">
                      Частный канал
                    </span>
                    <span
                      className={`h-4 w-4 shrink-0 rounded-full border-2 ${
                        !channelIsPublic
                          ? 'border-[#38BDF8] bg-[#38BDF8]'
                          : 'border-white/30 bg-transparent'
                      }`}
                    />
                  </div>
                  <p className="mt-1 text-[12px] leading-relaxed text-[#9CA3AF]">
                    В частные каналы можно вступить только по пригласительной ссылке.
                  </p>
                </div>
              </button>

              {/* Private invite link preview */}
              {!channelIsPublic && (
                <div className="glass-card rounded-3xl p-4">
                  <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-[#9CA3AF]">
                    <Link2 className="h-3.5 w-3.5 text-[#7DD3FC]" />
                    <span>Пригласительная ссылка</span>
                  </div>
                  <div className="glass-input flex h-11 items-center rounded-2xl px-3 font-mono-num text-[13px] text-[#E5E7EB]/85">
                    t.me/+••••••••••••••••
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-[#6B7280]">
                    Уникальная ссылка будет сгенерирована автоматически сразу после создания канала.
                  </p>
                </div>
              )}

              {channelError && (
                <div className="rounded-2xl border border-red-500/35 bg-red-500/12 px-3.5 py-2.5 text-xs text-red-200">
                  {channelError}
                </div>
              )}

              <button
                type="button"
                disabled={channelCreating || !canFinishPublic}
                onClick={handleCreateChannelSubmit}
                className="tap-bounce glass-btn-accent flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[14px] font-semibold text-white disabled:opacity-45 cursor-pointer"
              >
                {channelCreating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Создание канала…</span>
                  </>
                ) : (
                  <>
                    <Check className="h-4 w-4" />
                    <span>Создать канал</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </aside>
    );
  }

  // ==================== MAIN CONTACTS SCREEN ====================
  return (
    <aside className="glass-panel animate-chat-enter relative flex h-full w-full flex-col border-r safe-pt safe-pl safe-pb">
      {/* Header */}
      <div className="flex items-center gap-2 px-3 pt-3.5 pb-2.5">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onBack();
          }}
          aria-label="Назад"
          className="tap-bounce dark-glass-btn flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center rounded-full text-[#E5E7EB] cursor-pointer"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <h1 className="truncate text-[18px] font-semibold tracking-tight text-[#F3F4F6]">
          Новое сообщение
        </h1>
      </div>

      {/* Search bar */}
      <div className="px-3.5 pb-2.5 border-b border-white/[0.1]">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[#6B7280]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск по имени или @username"
            className="glass-input h-10 w-full pl-9 pr-9 text-[13px] text-[#F3F4F6] placeholder-[#9CA3AF]/70 outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Очистить поиск"
              className="absolute right-0 flex min-h-[42px] min-w-[42px] md:min-h-0 md:min-w-0 md:h-8 md:w-8 items-center justify-center rounded-full text-[#9CA3AF] active:text-[#F3F4F6] md:hover:text-[#F3F4F6] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Actions + Contacts List */}
      <div className="flex-1 overflow-y-auto tg-scroll px-2 py-2">
        {/* Strictly two actions only: Create Contact & Create Channel (no Create Group) */}
        <div className="space-y-1 pb-3">
          <button
            type="button"
            onClick={handleOpenContactModal}
            className="glass-btn tap-bounce flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left cursor-pointer"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] text-[#7DD3FC]">
              <UserPlus className="h-5 w-5" />
            </span>
            <span className="text-[14px] font-medium text-[#F3F4F6]">
              Создать контакт
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setGroupModalOpen(true);
            }}
            className="glass-btn tap-bounce flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left cursor-pointer"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] text-[#7DD3FC]">
              <Users className="h-5 w-5" />
            </span>
            <span className="text-[14px] font-medium text-[#F3F4F6]">
              Создать группу / форум
            </span>
          </button>

          <button
            type="button"
            onClick={handleOpenChannelWizard}
            className="glass-btn tap-bounce flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left cursor-pointer"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] text-[#7DD3FC]">
              <Megaphone className="h-5 w-5" />
            </span>
            <span className="text-[14px] font-medium text-[#F3F4F6]">
              Создать канал
            </span>
          </button>
        </div>

        {/* Section title */}
        <div className="px-3 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wide text-[#8B8F9C]">
          Контакты
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center gap-2.5 py-12 text-[#9CA3AF]">
            <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
            <span className="text-xs">Загрузка контактов…</span>
          </div>
        ) : loadError ? (
          <div className="px-4 py-10 text-center">
            <p className="text-xs text-red-300/90">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadContacts()}
              className="glass-btn tap-bounce mt-3 inline-flex h-10 items-center px-4 text-xs font-medium text-[#E5E7EB] cursor-pointer"
            >
              Повторить
            </button>
          </div>
        ) : filteredContacts.length === 0 ? (
          <p className="px-4 py-10 text-center text-xs text-[#9CA3AF]">
            {search ? 'Контакты не найдены' : 'Список контактов пока пуст'}
          </p>
        ) : (
          <div className="space-y-0.5 pb-[106px]">
            {filteredContacts.map((contact) => (
              <button
                key={contact.id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  telegramService.registerEntity(contact.id, contact.rawUser);
                  onOpenChat(buildDialogFromUser(contact.rawUser, contact.fullName));
                }}
                className="luna-chat-row tap-bounce flex min-h-[60px] w-full items-center gap-3 rounded-2xl border border-transparent px-3 py-2 text-left transition-colors active:bg-white/[0.1] md:hover:border-white/[0.1] md:hover:bg-white/[0.06] cursor-pointer"
              >
                <div className="relative shrink-0">
                  <Avatar id={contact.id} title={contact.fullName} size="md" />
                  {contact.isOnline && (
                    <span aria-label="В сети" className="online-glass-dot" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-medium text-[#F3F4F6]">
                    {contact.fullName}
                  </div>
                  <div
                    className={`mt-0.5 truncate text-[12px] ${
                      contact.isOnline ? 'text-emerald-400' : 'text-[#8B8F9C]'
                    }`}
                  >
                    {contact.statusText}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Create Contact Glass Modal */}
      {contactModalOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-backdrop-in"
          onClick={() => {
            if (!contactSubmitting) setContactModalOpen(false);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-contact-title"
            onSubmit={handleCreateContactSubmit}
            onClick={(e) => e.stopPropagation()}
            className="glass-card animate-modal-in w-full max-w-sm rounded-3xl p-5"
          >
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] text-[#7DD3FC]">
                  <UserPlus className="h-4 w-4" />
                </span>
                <h3
                  id="create-contact-title"
                  className="text-[16px] font-semibold text-[#F3F4F6]"
                >
                  Создать контакт
                </h3>
              </div>

              <button
                type="button"
                disabled={contactSubmitting}
                onClick={() => setContactModalOpen(false)}
                aria-label="Закрыть"
                className="tap-bounce dark-glass-btn flex min-h-[42px] min-w-[42px] md:min-h-0 md:min-w-0 md:h-9 md:w-9 items-center justify-center rounded-full text-[#9CA3AF] disabled:opacity-50 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[#9CA3AF]">
                  Имя *
                </label>
                <input
                  type="text"
                  required
                  value={contactFirstName}
                  onChange={(e) => {
                    setContactFirstName(e.target.value);
                    if (contactError) setContactError(null);
                  }}
                  placeholder="Введите имя"
                  className="glass-input h-11 w-full rounded-2xl px-3.5 text-[14px] text-[#F3F4F6] placeholder-[#9CA3AF]/60 outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-medium text-[#9CA3AF]">
                  Фамилия (необязательно)
                </label>
                <input
                  type="text"
                  value={contactLastName}
                  onChange={(e) => setContactLastName(e.target.value)}
                  placeholder="Введите фамилию"
                  className="glass-input h-11 w-full rounded-2xl px-3.5 text-[14px] text-[#F3F4F6] placeholder-[#9CA3AF]/60 outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-medium text-[#9CA3AF]">
                  Номер телефона *
                </label>
                <input
                  type="tel"
                  required
                  value={contactPhone}
                  onChange={(e) => {
                    setContactPhone(e.target.value);
                    if (contactError) setContactError(null);
                  }}
                  placeholder="+380..."
                  className="glass-input h-11 w-full rounded-2xl px-3.5 font-mono-num text-[14px] text-[#F3F4F6] placeholder-[#9CA3AF]/60 outline-none"
                />
              </div>

              {contactError && (
                <div className="rounded-2xl border border-red-500/35 bg-red-500/12 px-3 py-2 text-xs text-red-200">
                  {contactError}
                </div>
              )}
            </div>

            <div className="mt-5 flex items-center gap-2.5">
              <button
                type="button"
                disabled={contactSubmitting}
                onClick={() => setContactModalOpen(false)}
                className="dark-glass-btn tap-bounce flex h-11 flex-1 items-center justify-center rounded-2xl text-sm font-medium text-[#D1D5DB] disabled:opacity-50 cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={contactSubmitting}
                className="glass-btn-accent tap-bounce flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl text-sm font-semibold text-white disabled:opacity-55 cursor-pointer"
              >
                {contactSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Поиск…</span>
                  </>
                ) : (
                  <span>Создать</span>
                )}
              </button>
            </div>
          </form>
        </div>
      )}
      <GroupCreateModal
        open={groupModalOpen}
        contacts={contacts.map((c) => ({
          id: c.id,
          name: c.fullName || c.username || `ID ${c.id}`,
          username: c.username,
        }))}
        onClose={() => setGroupModalOpen(false)}
        onNotify={onNotify}
        onCreated={(chatId, title, isForum) => {
          onChannelCreated({
            id: chatId,
            peerKey: chatId.startsWith('-100') ? `channel:${chatId.slice(4)}` : `chat:${chatId.replace('-', '')}`,
            title,
            isUser: false,
            isContact: false,
            isBot: false,
            isGroup: true,
            isChannel: false,
            isSaved: false,
            isArchived: false,
            unreadMark: false,
            unreadCount: 0,
            lastMessageText: isForum ? 'Форум создан' : 'Группа создана',
            lastMessageDate: Math.floor(Date.now() / 1000),
            lastMessageOut: true,
          });
        }}
      />
      <AvatarCropModal
        open={Boolean(channelCropFile)}
        file={channelCropFile}
        title="Фото канала"
        onCancel={() => setChannelCropFile(null)}
        onConfirm={(croppedFile, previewUrl) => {
          setChannelCropFile(null);
          setChannelPhotoFile(croppedFile);
          setChannelPhotoPreview((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return previewUrl;
          });
        }}
      />
    </aside>
  );
};
