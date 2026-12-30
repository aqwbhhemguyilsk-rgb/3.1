import React, {useCallback, useEffect, useState} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Trash2,
} from 'lucide-react';
import {telegramService} from '../services/telegramClient';
import {triggerHaptic} from '../utils/native';

export interface TwoFactorStatus {
  hasPassword: boolean;
  hasRecovery: boolean;
  hint: string;
  emailUnconfirmedPattern: string;
  pendingResetDate: number;
  loginEmailPattern: string;
}

interface TwoFactorSettingsViewProps {
  onBack: () => void;
  onStatusChange?: (status: TwoFactorStatus) => void;
  onNotify?: (msg: string) => void;
}

type FlowMode =
  | 'overview'
  | 'enable'
  | 'change-password'
  | 'manage-email'
  | 'confirm-email'
  | 'disable';

interface PasswordInputProps {
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  autoComplete?: string;
}

const PasswordInput: React.FC<PasswordInputProps> = ({
  label,
  value,
  onChange,
  placeholder,
  autoFocus,
  autoComplete = 'off',
}) => {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label className="mb-1.5 block px-1 text-[12px] font-medium text-white/65">
        {label}
      </label>
      <div className="relative">
        <input
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoFocus={autoFocus}
          autoComplete={autoComplete}
          className="h-11 w-full rounded-2xl border border-white/[0.12] bg-white/[0.06] pl-3.5 pr-11 text-[14px] text-[#F5F5F7] placeholder:text-white/30 outline-none transition-colors focus:border-[#46A8F8]/70 focus:bg-white/[0.08]"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
          className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-xl text-white/50 hover:bg-white/[0.08] hover:text-white/80 cursor-pointer"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
};

export const TwoFactorSettingsView: React.FC<TwoFactorSettingsViewProps> = ({
  onBack,
  onStatusChange,
  onNotify,
}) => {
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<FlowMode>('overview');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Ephemeral form state (cleared on submit/cancel/unmount)
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [hint, setHint] = useState('');
  const [email, setEmail] = useState('');
  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null);
  const [emailVerifiedStep, setEmailVerifiedStep] = useState(false);
  const [emailCode, setEmailCode] = useState('');
  const [expectedCodeLen, setExpectedCodeLen] = useState(6);

  const clearForm = useCallback(() => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setHint('');
    setEmail('');
    setEmailCode('');
    setVerifiedEmail(null);
    setEmailVerifiedStep(false);
    setError(null);
  }, []);

  const loadStatus = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setLoadError(null);
      try {
        const next = await telegramService.getTwoFactorStatus();
        setStatus(next);
        onStatusChange?.(next);
        return next;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Не удалось загрузить настройки двухэтапной аутентификации.';
        setLoadError(msg);
        return null;
      } finally {
        setLoading(false);
      }
    },
    [onStatusChange]
  );

  useEffect(() => {
    void loadStatus();
    return () => {
      clearForm();
    };
  }, [loadStatus, clearForm]);

  const goOverview = () => {
    clearForm();
    setMode('overview');
  };

  const handleEnableSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!newPassword) {
      setError('Введите новый пароль.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Пароли не совпадают.');
      return;
    }
    const cleanEmail = email.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Проверьте формат электронной почты.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await telegramService.enableTwoFactorPassword({
        newPassword,
        hint,
        email: cleanEmail || undefined,
      });
      triggerHaptic('light');
      const fresh = await loadStatus(true);
      if (res.needsEmailConfirmation || fresh?.emailUnconfirmedPattern) {
        setExpectedCodeLen(res.codeLength ?? 6);
        setNewPassword('');
        setConfirmPassword('');
        setHint('');
        setEmailCode('');
        setMode('confirm-email');
        onNotify?.('Код подтверждения отправлен на почту');
      } else {
        clearForm();
        setMode('overview');
        onNotify?.('Облачный пароль установлен');
      }
    } catch (err) {
      triggerHaptic('medium');
      setError(err instanceof Error ? err.message : 'Не удалось включить 2FA.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!currentPassword) {
      setError('Введите текущий облачный пароль.');
      return;
    }
    if (!newPassword) {
      setError('Введите новый пароль.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Новые пароли не совпадают.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await telegramService.changeTwoFactorPassword({
        currentPassword,
        newPassword,
        hint,
      });
      triggerHaptic('light');
      await loadStatus(true);
      clearForm();
      setMode('overview');
      onNotify?.('Облачный пароль изменён');
    } catch (err) {
      triggerHaptic('medium');
      setError(err instanceof Error ? err.message : 'Не удалось изменить пароль.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckPasswordForEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!currentPassword) {
      setError('Введите текущий облачный пароль.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const existing = await telegramService.getTwoFactorRecoveryEmail(currentPassword);
      setVerifiedEmail(existing);
      setEmail(existing);
      setEmailVerifiedStep(true);
      triggerHaptic('light');
    } catch (err) {
      triggerHaptic('medium');
      setError(err instanceof Error ? err.message : 'Неверный пароль.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Введите адрес электронной почты.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Некорректный формат электронной почты.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await telegramService.updateTwoFactorEmail({
        currentPassword,
        email: cleanEmail,
      });
      triggerHaptic('light');
      const fresh = await loadStatus(true);
      if (res.needsEmailConfirmation || fresh?.emailUnconfirmedPattern) {
        setExpectedCodeLen(res.codeLength ?? 6);
        setCurrentPassword('');
        setEmailCode('');
        setMode('confirm-email');
        onNotify?.('Код подтверждения отправлен на почту');
      } else {
        clearForm();
        setMode('overview');
        onNotify?.('Почта для восстановления обновлена');
      }
    } catch (err) {
      triggerHaptic('medium');
      setError(err instanceof Error ? err.message : 'Не удалось обновить почту.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveEmail = async () => {
    if (busy || !currentPassword) return;
    setBusy(true);
    setError(null);
    try {
      await telegramService.updateTwoFactorEmail({
        currentPassword,
        email: '',
      });
      triggerHaptic('light');
      await loadStatus(true);
      clearForm();
      setMode('overview');
      onNotify?.('Почта для восстановления удалена');
    } catch (err) {
      triggerHaptic('medium');
      setError(err instanceof Error ? err.message : 'Не удалось удалить почту.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const code = emailCode.replace(/\s+/g, '');
    if (!code) {
      setError('Введите код из письма.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await telegramService.confirmTwoFactorEmail(code);
      triggerHaptic('light');
      await loadStatus(true);
      clearForm();
      setMode('overview');
      onNotify?.('Электронная почта подтверждена');
    } catch (err) {
      triggerHaptic('medium');
      setError(err instanceof Error ? err.message : 'Неверный код подтверждения.');
    } finally {
      setBusy(false);
    }
  };

  const handleResendEmailCode = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await telegramService.resendTwoFactorEmail();
      triggerHaptic('light');
      onNotify?.('Код отправлен повторно');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить код повторно.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelPendingEmail = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await telegramService.cancelTwoFactorEmail();
      triggerHaptic('light');
      await loadStatus(true);
      clearForm();
      setMode('overview');
      onNotify?.('Привязка почты отменена');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отменить привязку почты.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisableSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!currentPassword) {
      setError('Введите текущий облачный пароль.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await telegramService.disableTwoFactorPassword(currentPassword);
      triggerHaptic('light');
      await loadStatus(true);
      clearForm();
      setMode('overview');
      onNotify?.('Облачный пароль отключён');
    } catch (err) {
      triggerHaptic('medium');
      setError(err instanceof Error ? err.message : 'Не удалось отключить 2FA.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeclineReset = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await telegramService.declineTwoFactorReset();
      triggerHaptic('light');
      await loadStatus(true);
      onNotify?.('Сброс пароля отменён');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отменить сброс пароля.');
    } finally {
      setBusy(false);
    }
  };

  const headerTitle =
    mode === 'enable'
      ? 'Установить пароль'
      : mode === 'change-password'
        ? 'Изменить пароль'
        : mode === 'manage-email'
          ? 'Почта восстановления'
          : mode === 'confirm-email'
            ? 'Подтверждение почты'
            : mode === 'disable'
              ? 'Отключить 2FA'
              : 'Облачный пароль (2FA)';

  return (
    <div className="tg-settings-shell flex h-full min-h-0 w-full flex-col overflow-hidden">
      <header className="tg-settings-header flex shrink-0 items-center gap-2 px-3 pb-2 pt-[max(12px,env(safe-area-inset-top))]">
        <button
          type="button"
          onClick={() => {
            if (mode === 'overview') onBack();
            else goOverview();
          }}
          aria-label="Назад"
          className="dark-glass-btn tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/85 cursor-pointer"
        >
          <ArrowLeft className="h-4.5 w-4.5" />
        </button>
        <h1 className="min-w-0 flex-1 truncate text-[16px] font-semibold text-[#F5F5F7]">
          {headerTitle}
        </h1>
        {mode === 'overview' && (
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadStatus()}
            aria-label="Обновить статус"
            className="dark-glass-btn tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/75 cursor-pointer disabled:opacity-40"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        )}
      </header>

      <div className="flex-1 overflow-y-auto tg-scroll px-3.5 pb-[108px] pt-2">
        {loading && !status ? (
          <div className="flex flex-col items-center justify-center py-20 text-white/60">
            <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#46A8F8]" />
            <span className="text-[13.5px]">Загрузка настроек Telegram…</span>
          </div>
        ) : loadError && !status ? (
          <div className="rounded-3xl border border-rose-400/25 bg-rose-500/10 p-5 text-center">
            <AlertTriangle className="mx-auto mb-2.5 h-8 w-8 text-rose-300" />
            <p className="text-[13.5px] text-white/85">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadStatus()}
              className="dark-glass-btn mt-4 inline-flex h-10 items-center justify-center px-5 text-[13.5px] font-medium cursor-pointer"
            >
              Повторить
            </button>
          </div>
        ) : mode === 'overview' && status ? (
          <div className="space-y-4">
            {/* Hero status card */}
            <div className="rounded-[24px] border border-white/[0.1] bg-[rgba(20,24,33,0.72)] p-5 text-center">
              <div
                className={`mx-auto mb-3.5 flex h-16 w-16 items-center justify-center rounded-full ${
                  status.hasPassword
                    ? 'bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-400/30'
                    : 'bg-[#46A8F8]/15 text-[#46A8F8] ring-1 ring-[#46A8F8]/30'
                }`}
              >
                {status.hasPassword ? (
                  <ShieldCheck className="h-8 w-8" />
                ) : (
                  <KeyRound className="h-8 w-8" />
                )}
              </div>
              <h2 className="text-[17px] font-semibold text-[#F5F5F7]">
                {status.hasPassword
                  ? 'Облачный пароль включён'
                  : 'Двухэтапная аутентификация выключена'}
              </h2>
              <p className="mt-1.5 text-[13px] leading-relaxed text-white/55">
                {status.hasPassword
                  ? 'При входе с нового устройства потребуется код из Telegram и ваш облачный пароль.'
                  : 'Добавьте дополнительный пароль, который будет запрашиваться при входе в аккаунт с нового устройства.'}
              </p>

              {status.hasPassword && (
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[12px]">
                  {status.hint && (
                    <span className="rounded-xl border border-white/[0.1] bg-white/[0.05] px-2.5 py-1 text-white/75">
                      Подсказка: <span className="text-white">{status.hint}</span>
                    </span>
                  )}
                  <span
                    className={`rounded-xl border px-2.5 py-1 ${
                      status.hasRecovery
                        ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300'
                        : status.emailUnconfirmedPattern
                          ? 'border-amber-400/30 bg-amber-500/10 text-amber-300'
                          : 'border-white/[0.1] bg-white/[0.05] text-white/55'
                    }`}
                  >
                    {status.hasRecovery
                      ? 'Почта привязана'
                      : status.emailUnconfirmedPattern
                        ? `Ждёт код: ${status.emailUnconfirmedPattern}`
                        : 'Без почты'}
                  </span>
                </div>
              )}
            </div>

            {/* Pending 7-day reset warning */}
            {status.pendingResetDate > 0 && (
              <div className="rounded-2xl border border-rose-400/30 bg-rose-500/10 p-4">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-semibold text-rose-200">
                      Запланирован сброс пароля
                    </div>
                    <p className="mt-1 text-[12.5px] text-white/70">
                      Дата сброса:{' '}
                      {new Date(status.pendingResetDate * 1000).toLocaleString('ru-RU')}
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeclineReset()}
                      className="mt-3 flex h-9 items-center justify-center rounded-xl bg-rose-500/25 px-3.5 text-[12.5px] font-medium text-rose-100 hover:bg-rose-500/35 cursor-pointer disabled:opacity-50"
                    >
                      Отменить сброс пароля
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Pending email confirmation banner */}
            {status.emailUnconfirmedPattern && (
              <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4">
                <div className="flex items-start gap-2.5">
                  <Mail className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-semibold text-amber-200">
                      Подтвердите почту
                    </div>
                    <p className="mt-0.5 text-[12.5px] text-white/70">
                      Код отправлен на {status.emailUnconfirmedPattern}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          clearForm();
                          setMode('confirm-email');
                        }}
                        className="flex h-9 items-center justify-center rounded-xl bg-amber-400/25 px-3.5 text-[12.5px] font-medium text-amber-100 hover:bg-amber-400/35 cursor-pointer"
                      >
                        Ввести код
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCancelPendingEmail()}
                        className="flex h-9 items-center justify-center rounded-xl bg-white/[0.08] px-3.5 text-[12.5px] font-medium text-white/80 hover:bg-white/[0.12] cursor-pointer disabled:opacity-50"
                      >
                        Отменить
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Actions */}
            {!status.hasPassword ? (
              <button
                type="button"
                onClick={() => {
                  clearForm();
                  setMode('enable');
                }}
                className="glass-btn-accent tap-bounce flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[14.5px] font-semibold text-white cursor-pointer"
              >
                <ShieldCheck className="h-4.5 w-4.5" />
                <span>Установить облачный пароль</span>
              </button>
            ) : (
              <div className="overflow-hidden rounded-[20px] border border-white/[0.09] bg-[rgba(18,22,30,0.72)]">
                <button
                  type="button"
                  onClick={() => {
                    clearForm();
                    setHint(status.hint);
                    setMode('change-password');
                  }}
                  className="flex min-h-[54px] w-full items-center gap-3 border-b border-white/[0.06] px-3.5 py-2 text-left transition-colors hover:bg-white/[0.05] cursor-pointer"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#46A8F8]/20 text-[#46A8F8]">
                    <KeyRound className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[14.5px] font-medium text-[#F5F5F7]">
                      Изменить пароль
                    </div>
                    <div className="text-[12px] text-white/45">
                      Новый облачный пароль и подсказка
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    clearForm();
                    setMode('manage-email');
                  }}
                  className="flex min-h-[54px] w-full items-center gap-3 border-b border-white/[0.06] px-3.5 py-2 text-left transition-colors hover:bg-white/[0.05] cursor-pointer"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
                    <Mail className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[14.5px] font-medium text-[#F5F5F7]">
                      {status.hasRecovery
                        ? 'Изменить почту восстановления'
                        : 'Добавить почту восстановления'}
                    </div>
                    <div className="text-[12px] text-white/45">
                      {status.hasRecovery
                        ? 'Почта подтверждена — можно сменить или удалить'
                        : 'Поможет сбросить пароль, если вы его забудете'}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    clearForm();
                    setMode('disable');
                  }}
                  className="flex min-h-[54px] w-full items-center gap-3 px-3.5 py-2 text-left transition-colors hover:bg-rose-500/10 cursor-pointer"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/20 text-rose-400">
                    <ShieldOff className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[14.5px] font-medium text-rose-300">
                      Отключить облачный пароль
                    </div>
                    <div className="text-[12px] text-white/45">
                      Убрать двухэтапную аутентификацию
                    </div>
                  </div>
                </button>
              </div>
            )}

            {error && (
              <p className="rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] text-rose-200">
                {error}
              </p>
            )}
          </div>
        ) : mode === 'enable' ? (
          <form onSubmit={(e) => void handleEnableSubmit(e)} className="space-y-4">
            <div className="space-y-3 rounded-[22px] border border-white/[0.09] bg-[rgba(18,22,30,0.72)] p-4">
              <PasswordInput
                label="Новый облачный пароль"
                value={newPassword}
                onChange={setNewPassword}
                placeholder="Придумайте надёжный пароль"
                autoFocus
                autoComplete="new-password"
              />
              <PasswordInput
                label="Повторите пароль"
                value={confirmPassword}
                onChange={setConfirmPassword}
                placeholder="Введите пароль ещё раз"
                autoComplete="new-password"
              />
              <div>
                <label className="mb-1.5 block px-1 text-[12px] font-medium text-white/65">
                  Подсказка (необязательно)
                </label>
                <input
                  type="text"
                  value={hint}
                  onChange={(e) => setHint(e.target.value)}
                  placeholder="Напомнит пароль, но не раскроет его"
                  className="h-11 w-full rounded-2xl border border-white/[0.12] bg-white/[0.06] px-3.5 text-[14px] text-[#F5F5F7] placeholder:text-white/30 outline-none transition-colors focus:border-[#46A8F8]/70 focus:bg-white/[0.08]"
                />
              </div>
              <div>
                <label className="mb-1.5 block px-1 text-[12px] font-medium text-white/65">
                  Почта для восстановления (необязательно)
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="example@mail.com"
                  autoComplete="email"
                  className="h-11 w-full rounded-2xl border border-white/[0.12] bg-white/[0.06] px-3.5 text-[14px] text-[#F5F5F7] placeholder:text-white/30 outline-none transition-colors focus:border-[#46A8F8]/70 focus:bg-white/[0.08]"
                />
              </div>
            </div>

            {error && (
              <p className="rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] text-rose-200">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="glass-btn-accent tap-bounce flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[14.5px] font-semibold text-white disabled:opacity-60 cursor-pointer"
            >
              {busy ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : null}
              <span>Сохранить пароль</span>
            </button>
          </form>
        ) : mode === 'change-password' ? (
          <form onSubmit={(e) => void handleChangePasswordSubmit(e)} className="space-y-4">
            <div className="space-y-3 rounded-[22px] border border-white/[0.09] bg-[rgba(18,22,30,0.72)] p-4">
              <PasswordInput
                label="Текущий облачный пароль"
                value={currentPassword}
                onChange={setCurrentPassword}
                placeholder="Введите действующий пароль"
                autoFocus
                autoComplete="current-password"
              />
              <div className="h-px bg-white/[0.07]" />
              <PasswordInput
                label="Новый пароль"
                value={newPassword}
                onChange={setNewPassword}
                placeholder="Придумайте новый пароль"
                autoComplete="new-password"
              />
              <PasswordInput
                label="Повторите новый пароль"
                value={confirmPassword}
                onChange={setConfirmPassword}
                placeholder="Введите новый пароль ещё раз"
                autoComplete="new-password"
              />
              <div>
                <label className="mb-1.5 block px-1 text-[12px] font-medium text-white/65">
                  Подсказка (необязательно)
                </label>
                <input
                  type="text"
                  value={hint}
                  onChange={(e) => setHint(e.target.value)}
                  placeholder="Подсказка для нового пароля"
                  className="h-11 w-full rounded-2xl border border-white/[0.12] bg-white/[0.06] px-3.5 text-[14px] text-[#F5F5F7] placeholder:text-white/30 outline-none transition-colors focus:border-[#46A8F8]/70 focus:bg-white/[0.08]"
                />
              </div>
            </div>

            {error && (
              <p className="rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] text-rose-200">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="glass-btn-accent tap-bounce flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[14.5px] font-semibold text-white disabled:opacity-60 cursor-pointer"
            >
              {busy ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : null}
              <span>Обновить пароль</span>
            </button>
          </form>
        ) : mode === 'manage-email' ? (
          !emailVerifiedStep ? (
            <form onSubmit={(e) => void handleCheckPasswordForEmail(e)} className="space-y-4">
              <div className="space-y-3 rounded-[22px] border border-white/[0.09] bg-[rgba(18,22,30,0.72)] p-4">
                <p className="text-[13px] leading-relaxed text-white/65">
                  Для просмотра, добавления или изменения почты восстановления введите текущий облачный пароль.
                </p>
                <PasswordInput
                  label="Текущий облачный пароль"
                  value={currentPassword}
                  onChange={setCurrentPassword}
                  placeholder="Введите пароль"
                  autoFocus
                  autoComplete="current-password"
                />
              </div>

              {error && (
                <p className="rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] text-rose-200">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="glass-btn-accent tap-bounce flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[14.5px] font-semibold text-white disabled:opacity-60 cursor-pointer"
              >
                {busy ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : null}
                <span>Продолжить</span>
              </button>
            </form>
          ) : (
            <form onSubmit={(e) => void handleSaveEmailSubmit(e)} className="space-y-4">
              <div className="space-y-3 rounded-[22px] border border-white/[0.09] bg-[rgba(18,22,30,0.72)] p-4">
                {verifiedEmail ? (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-400/20 bg-emerald-500/10 px-3 py-2 text-[12.5px] text-emerald-200">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span className="truncate">Текущая почта: {verifiedEmail}</span>
                  </div>
                ) : (
                  <p className="text-[13px] text-white/65">
                    Почта восстановления пока не указана.
                  </p>
                )}

                <div>
                  <label className="mb-1.5 block px-1 text-[12px] font-medium text-white/65">
                    {verifiedEmail ? 'Новый адрес почты' : 'Адрес почты'}
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="example@mail.com"
                    autoFocus
                    autoComplete="email"
                    className="h-11 w-full rounded-2xl border border-white/[0.12] bg-white/[0.06] px-3.5 text-[14px] text-[#F5F5F7] placeholder:text-white/30 outline-none transition-colors focus:border-[#46A8F8]/70 focus:bg-white/[0.08]"
                  />
                </div>
              </div>

              {error && (
                <p className="rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] text-rose-200">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="glass-btn-accent tap-bounce flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[14.5px] font-semibold text-white disabled:opacity-60 cursor-pointer"
              >
                {busy ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : null}
                <span>Сохранить почту</span>
              </button>

              {verifiedEmail && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRemoveEmail()}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-rose-400/25 bg-rose-500/10 text-[13.5px] font-medium text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Удалить почту восстановления</span>
                </button>
              )}
            </form>
          )
        ) : mode === 'confirm-email' ? (
          <form onSubmit={(e) => void handleConfirmEmailSubmit(e)} className="space-y-4">
            <div className="space-y-3 rounded-[22px] border border-white/[0.09] bg-[rgba(18,22,30,0.72)] p-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300">
                  <Mail className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold text-[#F5F5F7]">
                    Введите код из письма
                  </div>
                  <div className="truncate text-[12px] text-white/55">
                    {status?.emailUnconfirmedPattern || email || 'Отправлен на указанную почту'}
                  </div>
                </div>
              </div>

              <input
                type="text"
                inputMode="numeric"
                maxLength={Math.max(expectedCodeLen, 8)}
                value={emailCode}
                onChange={(e) => setEmailCode(e.target.value.replace(/\D+/g, ''))}
                placeholder={`Код (${expectedCodeLen} цифр)`}
                autoFocus
                className="h-12 w-full rounded-2xl border border-white/[0.14] bg-white/[0.06] px-4 text-center font-mono-num text-[20px] tracking-[0.28em] text-[#F5F5F7] placeholder:text-[14px] placeholder:tracking-normal placeholder:text-white/30 outline-none focus:border-[#46A8F8]/70"
              />
            </div>

            {error && (
              <p className="rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] text-rose-200">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="glass-btn-accent tap-bounce flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[14.5px] font-semibold text-white disabled:opacity-60 cursor-pointer"
            >
              {busy ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : null}
              <span>Подтвердить</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleResendEmailCode()}
                className="dark-glass-btn flex h-10 items-center justify-center text-[13px] font-medium cursor-pointer disabled:opacity-50"
              >
                Отправить снова
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCancelPendingEmail()}
                className="flex h-10 items-center justify-center rounded-2xl border border-rose-400/20 bg-rose-500/10 text-[13px] font-medium text-rose-300 hover:bg-rose-500/15 cursor-pointer disabled:opacity-50"
              >
                Отменить почту
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={(e) => void handleDisableSubmit(e)} className="space-y-4">
            <div className="space-y-3 rounded-[22px] border border-rose-400/25 bg-rose-500/[0.08] p-4">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" />
                <p className="text-[13px] leading-relaxed text-white/75">
                  После отключения вход с нового устройства будет требовать только код подтверждения из Telegram.
                </p>
              </div>
              <PasswordInput
                label="Введите текущий облачный пароль"
                value={currentPassword}
                onChange={setCurrentPassword}
                placeholder="Текущий пароль"
                autoFocus
                autoComplete="current-password"
              />
            </div>

            {error && (
              <p className="rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] text-rose-200">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-rose-600/90 text-[14.5px] font-semibold text-white transition-colors hover:bg-rose-600 disabled:opacity-60 cursor-pointer"
            >
              {busy ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : null}
              <span>Отключить 2FA</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
