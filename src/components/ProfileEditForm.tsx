import React, {useEffect, useRef, useState} from 'react';
import {AtSign, Check, Loader2, Megaphone, Palette, Pencil, Sparkles, Trash2, X} from 'lucide-react';
import type {UserBirthday} from '../types/telegram';
import {telegramService} from '../services/telegramClient';
import {
  fetchMyAdminedChannels,
  QUICK_EMOJI_STATUS_PRESETS,
  TELEGRAM_PROFILE_COLORS,
  updateMyEmojiStatus,
  updateMyPersonalChannel,
  updateMyProfileColor,
  type AdminedChannelOption,
} from '../services/profileExtrasService';
import {triggerHaptic} from '../utils/native';
import {AnimatedBirthdayCake, MONTHS_NOMINATIVE_RU} from './BirthdayRow';

interface EditProfileGlassButtonProps {
  onClick: () => void;
  title?: string;
  className?: string;
}

export const EditProfileGlassButton: React.FC<EditProfileGlassButtonProps> = ({
  onClick,
  title = 'Редактировать профиль',
  className = '',
}) => (
  <button
    type="button"
    onClick={() => {
      triggerHaptic('light');
      onClick();
    }}
    aria-label={title}
    title={title}
    className={`w-10 h-10 rounded-2xl flex items-center justify-center transition-all active:scale-90 bg-white/80 backdrop-blur-xl border border-white/60 shadow-[0_8px_24px_rgba(0,0,0,0.28),inset_0_1px_1px_rgba(255,255,255,0.9)] text-neutral-900 hover:bg-white/90 cursor-pointer shrink-0 ${className}`}
  >
    <Pencil className="h-[18px] w-[18px]" strokeWidth={2.2} />
  </button>
);

interface ProfileEditFormProps {
  initialFirstName: string;
  initialLastName?: string;
  initialUsername?: string;
  initialAbout?: string;
  initialBirthday?: UserBirthday;
  initialPersonalChannelId?: string;
  initialPersonalChannel?: AdminedChannelOption;
  initialProfileColorId?: number;
  initialEmojiStatusDocId?: string;
  isPremium?: boolean;
  onCancel: () => void;
  onSaved: (updated: {
    firstName: string;
    lastName: string;
    about: string;
    username?: string;
    birthday?: UserBirthday;
  }) => void;
  onExtrasUpdated?: (extras: {
    personalChannel?: AdminedChannelOption | null;
    profileColorId?: number | null;
    emojiStatusDocId?: string | null;
  }) => void;
  onNotify?: (msg: string) => void;
}

const NAME_LIMIT = 64;
const CURRENT_YEAR = new Date().getFullYear();
const YEARS = Array.from({length: CURRENT_YEAR - 1929}, (_, i) => CURRENT_YEAR - i);
const DAYS = Array.from({length: 31}, (_, i) => i + 1);

function maxDayInMonth(month: number, year?: number): number {
  const y = year && year >= 1900 ? year : 2024; // leap-year safe when year hidden (allow Feb 29)
  return new Date(y, month, 0).getDate();
}

export const ProfileEditForm: React.FC<ProfileEditFormProps> = ({
  initialFirstName,
  initialLastName = '',
  initialUsername = '',
  initialAbout = '',
  initialBirthday,
  initialPersonalChannelId = '',
  initialPersonalChannel,
  initialProfileColorId,
  initialEmojiStatusDocId,
  isPremium = false,
  onCancel,
  onSaved,
  onExtrasUpdated,
  onNotify,
}) => {
  const aboutLimit = isPremium ? 140 : 70;
  const cleanInitialUsername = initialUsername.replace(/^@+/, '').trim();
  const [firstName, setFirstName] = useState(initialFirstName.slice(0, NAME_LIMIT));
  const [lastName, setLastName] = useState(initialLastName.slice(0, NAME_LIMIT));
  const [username, setUsername] = useState(cleanInitialUsername.slice(0, 32));
  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'checking' | 'available' | 'error'
  >('idle');
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const usernameCheckSeqRef = useRef(0);
  const [about, setAbout] = useState(initialAbout.slice(0, aboutLimit));

  const [hasBirthday, setHasBirthday] = useState(Boolean(initialBirthday));
  const [bDay, setBDay] = useState<number>(initialBirthday?.day ?? 15);
  const [bMonth, setBMonth] = useState<number>(initialBirthday?.month ?? 5);
  const [bYear, setBYear] = useState<number>(initialBirthday?.year ?? 2000);
  const [hideYear, setHideYear] = useState<boolean>(
    Boolean(initialBirthday && !initialBirthday.year)
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adminedChannels, setAdminedChannels] = useState<AdminedChannelOption[]>([]);
  const [personalChannelId, setPersonalChannelId] = useState<string>(initialPersonalChannelId);
  const [personalChannelTouched, setPersonalChannelTouched] = useState(false);
  const [emojiStatusDocId, setEmojiStatusDocId] = useState<string | null>(initialEmojiStatusDocId ?? null);
  const [selectedColorId, setSelectedColorId] = useState<number | null>(
    typeof initialProfileColorId === 'number' ? initialProfileColorId : null
  );
  const [extrasBusy, setExtrasBusy] = useState(false);

  useEffect(() => {
    if (!personalChannelTouched) {
      setPersonalChannelId(initialPersonalChannelId);
    }
  }, [initialPersonalChannelId, personalChannelTouched]);

  useEffect(() => {
    const client = telegramService.getRawClient();
    if (!client) return;
    void fetchMyAdminedChannels(client)
      .then(setAdminedChannels)
      .catch(() => {});
  }, []);

  const personalChannelOptions = (() => {
    if (
      initialPersonalChannel &&
      initialPersonalChannel.id &&
      !adminedChannels.some((c) => c.id === initialPersonalChannel.id)
    ) {
      return [initialPersonalChannel, ...adminedChannels];
    }
    return adminedChannels;
  })();

  const cleanUsername = username.replace(/^@+/, '').trim();
  const usernameChanged =
    cleanUsername.toLowerCase() !== cleanInitialUsername.toLowerCase();

  useEffect(() => {
    const seq = ++usernameCheckSeqRef.current;
    if (!cleanUsername || !usernameChanged) {
      setUsernameStatus('idle');
      setUsernameError(null);
      return;
    }

    if (!/^[a-zA-Z]/.test(cleanUsername)) {
      setUsernameStatus('error');
      setUsernameError('Имя должно начинаться с латинской буквы');
      return;
    }
    if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(cleanUsername)) {
      setUsernameStatus('error');
      setUsernameError('Допустимы только латиница, цифры и «_»');
      return;
    }
    if (cleanUsername.length < 5) {
      setUsernameStatus('error');
      setUsernameError('Минимум 5 символов');
      return;
    }
    if (cleanUsername.endsWith('_')) {
      setUsernameStatus('error');
      setUsernameError('Не может заканчиваться на «_»');
      return;
    }

    setUsernameStatus('checking');
    setUsernameError(null);
    const timer = window.setTimeout(() => {
      void telegramService.checkMyUsername(cleanUsername).then((res) => {
        if (usernameCheckSeqRef.current !== seq) return;
        if (res.available) {
          setUsernameStatus('available');
          setUsernameError(null);
        } else {
          setUsernameStatus('error');
          setUsernameError(res.error || 'Имя занято');
        }
      });
    }, 350);

    return () => {
      window.clearTimeout(timer);
    };
  }, [cleanUsername, usernameChanged]);

  const birthdayChanged = (() => {
    const prev = initialBirthday;
    if (!hasBirthday && !prev) return false;
    if (!hasBirthday && prev) return true;
    if (hasBirthday && !prev) return true;
    const nextYear = hideYear ? undefined : bYear;
    return prev!.day !== bDay || prev!.month !== bMonth || prev!.year !== nextYear;
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const cleanFirstName = firstName.trim();
    if (!cleanFirstName) {
      setError('Имя не может быть пустым');
      triggerHaptic('medium');
      return;
    }

    if (usernameChanged && usernameStatus === 'error') {
      setError(usernameError || 'Проверьте имя пользователя');
      triggerHaptic('medium');
      return;
    }

    setError(null);
    setSaving(true);
    triggerHaptic('light');

    try {
      const updated = await telegramService.updateMyProfile({
        firstName: cleanFirstName,
        lastName: lastName.trim(),
        about: about.trim(),
      });

      let savedUsername = cleanInitialUsername;
      if (usernameChanged) {
        savedUsername = await telegramService.updateMyUsername(cleanUsername);
      }

      let nextBirthday: UserBirthday | undefined = initialBirthday;
      if (birthdayChanged) {
        if (!hasBirthday) {
          await telegramService.updateMyBirthday(null);
          nextBirthday = undefined;
        } else {
          const safeYear = hideYear ? undefined : bYear;
          const safeDay = Math.min(bDay, maxDayInMonth(bMonth, safeYear));
          const payload: UserBirthday = {
            day: safeDay,
            month: bMonth,
            year: safeYear,
          };
          await telegramService.updateMyBirthday(payload);
          nextBirthday = payload;
        }
      }

      triggerHaptic('medium');
      onSaved({
        ...updated,
        username: savedUsername,
        birthday: nextBirthday,
      });
      onNotify?.('Профиль обновлён');
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось обновить профиль';
      setError(msg);
      onNotify?.(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-4 space-y-3 rounded-3xl border border-white/25 bg-white/[0.10] p-4 backdrop-blur-2xl shadow-[0_12px_32px_rgba(0,0,0,0.38),inset_0_1px_1px_rgba(255,255,255,0.28)]"
    >
      <div className="flex items-center justify-between">
        <h5 className="text-[13.5px] font-semibold text-[#F3F4F6]">
          Редактирование профиля
        </h5>
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          aria-label="Отменить редактирование"
          className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.08] text-[#D1D5DB] transition-all hover:bg-white/[0.14] active:scale-90 disabled:opacity-50 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Имя */}
      <div>
        <div className="mb-1 flex items-center justify-between px-1">
          <label
            htmlFor="luna-edit-first-name"
            className="text-[11px] font-medium text-[#D1D5DB]"
          >
            Имя <span className="text-sky-400">*</span>
          </label>
          <span className="font-mono-num text-[10.5px] text-white/45">
            {firstName.length}/{NAME_LIMIT}
          </span>
        </div>
        <input
          id="luna-edit-first-name"
          type="text"
          value={firstName}
          maxLength={NAME_LIMIT}
          disabled={saving}
          autoFocus
          onChange={(e) => {
            setFirstName(e.target.value);
            if (error) setError(null);
          }}
          placeholder="Введите имя"
          className="w-full rounded-2xl border border-white/20 bg-black/25 px-3.5 py-2.5 text-[13.5px] text-[#F3F4F6] placeholder:text-white/35 outline-none transition-all focus:border-sky-400/70 focus:bg-black/35 focus:ring-2 focus:ring-sky-400/20 disabled:opacity-60"
        />
      </div>

      {/* Фамилия */}
      <div>
        <div className="mb-1 flex items-center justify-between px-1">
          <label
            htmlFor="luna-edit-last-name"
            className="text-[11px] font-medium text-[#D1D5DB]"
          >
            Фамилия
          </label>
          <span className="font-mono-num text-[10.5px] text-white/45">
            {lastName.length}/{NAME_LIMIT}
          </span>
        </div>
        <input
          id="luna-edit-last-name"
          type="text"
          value={lastName}
          maxLength={NAME_LIMIT}
          disabled={saving}
          onChange={(e) => setLastName(e.target.value)}
          placeholder="Необязательно"
          className="w-full rounded-2xl border border-white/20 bg-black/25 px-3.5 py-2.5 text-[13.5px] text-[#F3F4F6] placeholder:text-white/35 outline-none transition-all focus:border-sky-400/70 focus:bg-black/35 focus:ring-2 focus:ring-sky-400/20 disabled:opacity-60"
        />
      </div>

      {/* Имя пользователя (@username) */}
      <div>
        <div className="mb-1 flex items-center justify-between px-1">
          <label
            htmlFor="luna-edit-username"
            className="text-[11px] font-medium text-[#D1D5DB]"
          >
            Имя пользователя
          </label>
          <span className="font-mono-num text-[10.5px] text-white/45">
            {cleanUsername.length}/32
          </span>
        </div>
        <div className="relative flex items-center">
          <AtSign className="pointer-events-none absolute left-3 h-4 w-4 text-sky-400/80" />
          <input
            id="luna-edit-username"
            type="text"
            value={username}
            maxLength={32}
            disabled={saving}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => {
              const sanitized = e.target.value
                .replace(/^@+/, '')
                .replace(/\s+/g, '');
              setUsername(sanitized);
              if (error) setError(null);
            }}
            placeholder="username (необязательно)"
            className={`w-full rounded-2xl border bg-black/25 pl-9 pr-9 py-2.5 text-[13.5px] text-[#F3F4F6] placeholder:text-white/35 outline-none transition-all focus:bg-black/35 focus:ring-2 disabled:opacity-60 ${
              usernameStatus === 'error'
                ? 'border-red-400/60 focus:border-red-400/80 focus:ring-red-400/20'
                : usernameStatus === 'available'
                  ? 'border-emerald-400/60 focus:border-emerald-400/80 focus:ring-emerald-400/20'
                  : 'border-white/20 focus:border-sky-400/70 focus:ring-sky-400/20'
            }`}
          />
          {usernameStatus === 'checking' && (
            <Loader2 className="pointer-events-none absolute right-3 h-4 w-4 animate-spin text-sky-400" />
          )}
          {usernameStatus === 'available' && (
            <Check className="pointer-events-none absolute right-3 h-4 w-4 text-emerald-400" />
          )}
          {usernameStatus === 'error' && (
            <X className="pointer-events-none absolute right-3 h-4 w-4 text-red-400" />
          )}
        </div>
        {usernameStatus === 'available' && cleanUsername && (
          <p className="mt-1 px-1 text-[11px] text-emerald-300">
            @{cleanUsername} свободен
          </p>
        )}
        {usernameStatus === 'error' && usernameError && (
          <p className="mt-1 px-1 text-[11px] text-red-300">{usernameError}</p>
        )}
        {usernameStatus === 'idle' && cleanUsername && !usernameChanged && (
          <p className="mt-1 px-1 text-[11px] text-white/45">
            Ссылка: t.me/{cleanUsername}
          </p>
        )}
        {usernameStatus === 'idle' && !cleanUsername && (
          <p className="mt-1 px-1 text-[11px] text-white/40">
            Оставьте пустым, чтобы убрать @username
          </p>
        )}
      </div>

      {/* О себе */}
      <div>
        <div className="mb-1 flex items-center justify-between px-1">
          <label
            htmlFor="luna-edit-about"
            className="text-[11px] font-medium text-[#D1D5DB]"
          >
            О себе
          </label>
          <span className="font-mono-num text-[10.5px] text-white/45">
            {about.length}/{aboutLimit}
          </span>
        </div>
        <textarea
          id="luna-edit-about"
          value={about}
          maxLength={aboutLimit}
          rows={3}
          disabled={saving}
          onChange={(e) => setAbout(e.target.value)}
          placeholder="Расскажите немного о себе"
          className="w-full resize-none rounded-2xl border border-white/20 bg-black/25 px-3.5 py-2.5 text-[13.5px] leading-relaxed text-[#F3F4F6] placeholder:text-white/35 outline-none transition-all focus:border-sky-400/70 focus:bg-black/35 focus:ring-2 focus:ring-sky-400/20 disabled:opacity-60"
        />
      </div>

      {/* День рождения (синхронизируется через account.updateBirthday) */}
      <div className="rounded-2xl border border-white/15 bg-black/20 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AnimatedBirthdayCake className="h-5 w-5" />
            <span className="text-[12px] font-medium text-[#F3F4F6]">
              День рождения
            </span>
          </div>
          {hasBirthday ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                triggerHaptic('light');
                setHasBirthday(false);
              }}
              className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 text-[10.5px] font-medium text-rose-200 hover:bg-rose-500/25 disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              <span>Убрать</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                triggerHaptic('light');
                setHasBirthday(true);
              }}
              className="rounded-full bg-white/[0.12] px-2.5 py-1 text-[11px] font-medium text-white/90 hover:bg-white/[0.18] disabled:opacity-50 cursor-pointer"
            >
              Указать дату
            </button>
          )}
        </div>

        {hasBirthday && (
          <>
            <div className="grid grid-cols-[64px_1fr_80px] gap-1.5">
              <select
                value={Math.min(bDay, maxDayInMonth(bMonth, hideYear ? undefined : bYear))}
                disabled={saving}
                onChange={(e) => setBDay(Number(e.target.value))}
                aria-label="День рождения"
                className="rounded-xl border border-white/15 bg-[#121620] px-2 py-2 text-[12.5px] text-[#F3F4F6] outline-none focus:border-white/35"
              >
                {DAYS.filter((d) => d <= maxDayInMonth(bMonth, hideYear ? undefined : bYear)).map(
                  (d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  )
                )}
              </select>

              <select
                value={bMonth}
                disabled={saving}
                onChange={(e) => {
                  const nextMonth = Number(e.target.value);
                  setBMonth(nextMonth);
                  setBDay((d) => Math.min(d, maxDayInMonth(nextMonth, hideYear ? undefined : bYear)));
                }}
                aria-label="Месяц рождения"
                className="rounded-xl border border-white/15 bg-[#121620] px-2 py-2 text-[12.5px] text-[#F3F4F6] outline-none focus:border-white/35"
              >
                {MONTHS_NOMINATIVE_RU.map((mName, idx) => (
                  <option key={mName} value={idx + 1}>
                    {mName}
                  </option>
                ))}
              </select>

              <select
                value={bYear}
                disabled={saving || hideYear}
                onChange={(e) => setBYear(Number(e.target.value))}
                aria-label="Год рождения"
                className="rounded-xl border border-white/15 bg-[#121620] px-2 py-2 text-[12.5px] text-[#F3F4F6] outline-none focus:border-white/35 disabled:opacity-40"
              >
                {YEARS.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-center gap-2 pt-0.5 text-[11.5px] text-[#CBD5E1] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hideYear}
                disabled={saving}
                onChange={(e) => setHideYear(e.target.checked)}
                className="h-3.5 w-3.5 accent-sky-400 rounded"
              />
              <span>Не показывать год</span>
            </label>
          </>
        )}
      </div>

      {/* Дополнительные поля профиля Telegram */}
      <div className="rounded-2xl border border-white/15 bg-black/20 p-3 space-y-3">
        <div className="text-[12px] font-medium text-[#F3F4F6]">
          Дополнительные поля профиля
        </div>

        {/* Личный канал */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] text-white/65">
            <Megaphone className="h-3.5 w-3.5 text-[#7DD3FC]" />
            <span>Личный канал</span>
          </div>
          <div className="flex gap-1.5">
            <select
              value={personalChannelId}
              disabled={extrasBusy || saving}
              onChange={(e) => {
                setPersonalChannelTouched(true);
                setPersonalChannelId(e.target.value);
              }}
              className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#121620] px-2.5 py-2 text-[12px] text-[#F3F4F6] outline-none"
            >
              <option value="">Без личного канала</option>
              {personalChannelOptions.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.title} {ch.username ? `(@${ch.username})` : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={extrasBusy}
              onClick={async () => {
                const client = telegramService.getRawClient();
                if (!client) return;
                setExtrasBusy(true);
                try {
                  await updateMyPersonalChannel(client, personalChannelId || null);
                  const chosen =
                    personalChannelOptions.find((c) => c.id === personalChannelId) ?? null;
                  onExtrasUpdated?.({personalChannel: chosen});
                  setPersonalChannelTouched(false);
                  onNotify?.(
                    personalChannelId
                      ? 'Личный канал привязан к профилю'
                      : 'Личный канал убран из профиля'
                  );
                } catch (err) {
                  onNotify?.(
                    err instanceof Error ? err.message : 'Не удалось обновить личный канал'
                  );
                } finally {
                  setExtrasBusy(false);
                }
              }}
              className="rounded-xl bg-[#38BDF8]/20 px-2.5 text-[11.5px] font-medium text-[#7DD3FC] hover:bg-[#38BDF8]/30 cursor-pointer"
            >
              OK
            </button>
          </div>
          {personalChannelOptions.length === 0 && (
            <div className="px-1 text-[10.5px] text-white/45">
              Создайте или станьте администратором канала, чтобы прикрепить его к профилю
            </div>
          )}
        </div>

        {/* Цвет профиля / акцента */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] text-white/65">
            <Palette className="h-3.5 w-3.5 text-[#7DD3FC]" />
            <span>Цвет профиля и сообщений (Premium)</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TELEGRAM_PROFILE_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                title={c.label}
                disabled={extrasBusy}
                onClick={async () => {
                  const client = telegramService.getRawClient();
                  if (!client) return;
                  setSelectedColorId(c.id);
                  setExtrasBusy(true);
                  try {
                    await updateMyProfileColor(client, c.id, true);
                    onExtrasUpdated?.({profileColorId: c.id});
                    onNotify?.(`Цвет профиля обновлён: ${c.label}`);
                  } catch (err) {
                    onNotify?.(
                      err instanceof Error
                        ? err.message
                        : 'Смена цвета профиля требует Telegram Premium'
                    );
                  } finally {
                    setExtrasBusy(false);
                  }
                }}
                className={`h-6 w-6 rounded-full border transition cursor-pointer ${
                  selectedColorId === c.id
                    ? 'border-white scale-110 ring-2 ring-white/40'
                    : 'border-white/25 hover:scale-105'
                }`}
                style={{backgroundColor: c.hex}}
              />
            ))}
          </div>
        </div>

        {/* Эмодзи-статус */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] text-white/65">
            <Sparkles className="h-3.5 w-3.5 text-[#7DD3FC]" />
            <span>Эмодзи-статус (Premium)</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={extrasBusy}
              onClick={async () => {
                const client = telegramService.getRawClient();
                if (!client) return;
                setEmojiStatusDocId(null);
                setExtrasBusy(true);
                try {
                  await updateMyEmojiStatus(client, null);
                  onNotify?.('Эмодзи-статус сброшен');
                } catch (err) {
                  onNotify?.(err instanceof Error ? err.message : 'Ошибка сброса статуса');
                } finally {
                  setExtrasBusy(false);
                }
              }}
              className={`rounded-full px-2.5 py-1 text-[11px] cursor-pointer ${
                emojiStatusDocId === null
                  ? 'bg-white/20 text-white'
                  : 'bg-white/[0.06] text-white/65'
              }`}
            >
              Нет
            </button>
            {QUICK_EMOJI_STATUS_PRESETS.map((st) => (
              <button
                key={st.docId}
                type="button"
                disabled={extrasBusy}
                onClick={async () => {
                  const client = telegramService.getRawClient();
                  if (!client) return;
                  setEmojiStatusDocId(st.docId);
                  setExtrasBusy(true);
                  try {
                    await updateMyEmojiStatus(client, st.docId);
                    onExtrasUpdated?.({emojiStatusDocId: st.docId});
                    onNotify?.(`Статус установлен: ${st.emoji} ${st.label}`);
                  } catch (err) {
                    onNotify?.(
                      err instanceof Error
                        ? err.message
                        : 'Эмодзи-статус требует Telegram Premium'
                    );
                  } finally {
                    setExtrasBusy(false);
                  }
                }}
                className={`rounded-full px-2 py-1 text-[11px] cursor-pointer ${
                  emojiStatusDocId === st.docId
                    ? 'bg-[#38BDF8]/30 text-white ring-1 ring-[#38BDF8]'
                    : 'bg-white/[0.06] text-white/80 hover:bg-white/[0.12]'
                }`}
              >
                {st.emoji} {st.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <p className="rounded-xl border border-red-400/30 bg-red-500/15 px-3 py-2 text-[12px] text-red-200">
          {error}
        </p>
      )}

      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="flex h-10 flex-1 items-center justify-center rounded-2xl border border-white/20 bg-white/[0.08] px-3 text-[13px] font-medium text-[#E5E7EB] backdrop-blur-xl transition-all hover:bg-white/[0.14] active:scale-[0.98] disabled:opacity-50 cursor-pointer"
        >
          Отмена
        </button>
        <button
          type="submit"
          disabled={
            saving ||
            !firstName.trim() ||
            (usernameChanged && (usernameStatus === 'error' || usernameStatus === 'checking'))
          }
          className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-2xl border border-white/65 bg-white/85 px-3 text-[13px] font-semibold text-neutral-900 backdrop-blur-xl shadow-[0_6px_18px_rgba(0,0,0,0.28),inset_0_1px_1px_rgba(255,255,255,0.95)] transition-all hover:bg-white active:scale-[0.98] disabled:opacity-50 cursor-pointer"
        >
          {saving ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Сохранение…</span>
            </>
          ) : (
            <>
              <Check className="h-4 w-4" strokeWidth={2.4} />
              <span>Сохранить</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
};
