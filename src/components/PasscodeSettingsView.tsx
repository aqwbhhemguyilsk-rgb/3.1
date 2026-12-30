import React, {useState} from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  KeyRound,
  Lock,
  LockOpen,
  Shield,
} from 'lucide-react';
import {
  AUTO_LOCK_OPTIONS,
  disablePasscode,
  loadPasscodeConfig,
  setPasscodePin,
  updatePasscodeAutoLock,
  verifyPasscodePin,
  type AutoLockSeconds,
  type PasscodeConfig,
  type PinLength,
} from '../services/passcodeService';
import {hapticImpactLight, hapticSelection, triggerHaptic} from '../utils/native';

interface PasscodeSettingsViewProps {
  onBack: () => void;
  onLockNow: () => void;
  onConfigChange?: (cfg: PasscodeConfig) => void;
  onNotify?: (msg: string) => void;
}

type PinFlowStep =
  | null
  | 'verify-disable'
  | 'verify-change'
  | 'new-pin'
  | 'confirm-pin';

export const PasscodeSettingsView: React.FC<PasscodeSettingsViewProps> = ({
  onBack,
  onLockNow,
  onConfigChange,
  onNotify,
}) => {
  const [config, setConfig] = useState<PasscodeConfig>(() => loadPasscodeConfig());
  const [flowStep, setFlowStep] = useState<PinFlowStep>(null);
  const [firstPin, setFirstPin] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [targetPinLength, setTargetPinLength] = useState<PinLength>(() =>
    config.pinLength === 6 ? 6 : 4
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = React.useRef(false);

  const activeStepLength: PinLength =
    flowStep === 'verify-disable' || flowStep === 'verify-change'
      ? config.pinLength === 6
        ? 6
        : 4
      : targetPinLength;

  const resetFlow = () => {
    setFlowStep(null);
    setFirstPin('');
    setPinInput('');
    setError(null);
  };

  const applyConfig = (next: PasscodeConfig) => {
    setConfig(next);
    onConfigChange?.(next);
  };

  const handlePinSubmit = async (value: string) => {
    if (busyRef.current) return;
    if (value.length !== activeStepLength || !/^\d+$/.test(value)) {
      setError(`Введите ровно ${activeStepLength} цифр`);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      if (flowStep === 'new-pin') {
        setFirstPin(value);
        setPinInput('');
        setFlowStep('confirm-pin');
        return;
      }

      if (flowStep === 'confirm-pin') {
        if (value !== firstPin) {
          triggerHaptic('medium');
          setError('Коды не совпадают, попробуйте снова');
          setFirstPin('');
          setPinInput('');
          setFlowStep('new-pin');
          return;
        }
        const next = await setPasscodePin(value);
        applyConfig(next);
        triggerHaptic('light');
        resetFlow();
        onNotify?.('Код-пароль сохранён');
        return;
      }

      if (flowStep === 'verify-change') {
        const ok = await verifyPasscodePin(value);
        if (!ok) {
          triggerHaptic('medium');
          setError('Неверный текущий код-пароль');
          setPinInput('');
          return;
        }
        setPinInput('');
        setFlowStep('new-pin');
        return;
      }

      if (flowStep === 'verify-disable') {
        const ok = await verifyPasscodePin(value);
        if (!ok) {
          triggerHaptic('medium');
          setError('Неверный текущий код-пароль');
          setPinInput('');
          return;
        }
        const next = disablePasscode();
        applyConfig(next);
        resetFlow();
        onNotify?.('Код-пароль отключён');
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleSelectAutoLock = (sec: AutoLockSeconds) => {
    hapticSelection();
    const next = updatePasscodeAutoLock(sec);
    applyConfig(next);
    onNotify?.('Таймер автоблокировки обновлён');
  };

  const flowTitle =
    flowStep === 'verify-disable'
      ? 'Введите текущий код-пароль'
      : flowStep === 'verify-change'
        ? 'Текущий код-пароль'
        : flowStep === 'confirm-pin'
          ? 'Повторите новый код-пароль'
          : `Придумайте ${targetPinLength}-значный код`;

  return (
    <aside className="glass-panel flex h-full w-full flex-col border-r safe-pt safe-pl animate-modal-in">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.1] px-3.5 py-3">
        <button
          type="button"
          onClick={() => {
            hapticImpactLight();
            if (flowStep) {
              resetFlow();
            } else {
              onBack();
            }
          }}
          aria-label="Назад"
          className="dark-glass-btn tap-bounce flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#7DD3FC] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          <span>Назад</span>
        </button>

        <h1 className="truncate text-[15px] font-semibold text-[#F3F4F6]">
          Код-пароль
        </h1>

        <div className="w-[74px]" />
      </div>

      <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[106px] space-y-5 tg-scroll">
        {flowStep ? (
          <div className="glass-subcard rounded-2xl p-4 space-y-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/15 text-[#7DD3FC]">
                <KeyRound className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-[14.5px] font-semibold text-[#F3F4F6]">
                  {flowTitle}
                </h2>
                <p className="text-[11.5px] text-[#9CA3AF]">
                  Хранится локально (PBKDF2-SHA256, 100 000 итераций)
                </p>
              </div>
            </div>

            {flowStep === 'new-pin' && (
              <div className="flex justify-center">
                <div
                  role="group"
                  aria-label="Длина код-пароля"
                  className="inline-flex rounded-xl border border-white/[0.12] bg-white/[0.05] p-0.5"
                >
                  {([4, 6] as PinLength[]).map((len) => {
                    const active = targetPinLength === len;
                    return (
                      <button
                        key={len}
                        type="button"
                        onClick={() => {
                          hapticSelection();
                          setTargetPinLength(len);
                          setPinInput('');
                          setError(null);
                        }}
                        className={`rounded-[10px] px-3 py-1 text-[11.5px] font-medium transition cursor-pointer ${
                          active
                            ? 'bg-sky-400/25 text-white'
                            : 'text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        {len} цифры
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <input
              type="password"
              inputMode="numeric"
              autoFocus
              maxLength={activeStepLength}
              value={pinInput}
              onChange={(e) => {
                const cleaned = e.target.value.replace(/\D/g, '').slice(0, activeStepLength);
                setPinInput(cleaned);
                setError(null);
                if (cleaned.length === activeStepLength) {
                  void handlePinSubmit(cleaned);
                }
              }}
              placeholder={'•'.repeat(activeStepLength)}
              className="w-full rounded-2xl border border-white/[0.15] bg-white/[0.06] px-4 py-3 text-center font-mono-num text-[24px] tracking-[0.45em] text-[#F3F4F6] outline-none focus:border-sky-400/60"
            />

            {error && <p className="text-center text-[12px] text-rose-400">{error}</p>}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={resetFlow}
                className="dark-glass-btn tap-bounce h-10 flex-1 rounded-xl text-[13px] font-medium text-[#CBD5E1] cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={busy || pinInput.length !== activeStepLength}
                onClick={() => void handlePinSubmit(pinInput)}
                className="glass-btn-accent tap-bounce h-10 flex-1 rounded-xl text-[13px] font-semibold text-white disabled:opacity-45 cursor-pointer"
              >
                Продолжить
              </button>
            </div>
          </div>
        ) : (
          <>
            <section>
              <div className="mb-2 flex items-center gap-2 px-1">
                <Shield className="h-3.5 w-3.5 text-[#7DD3FC]" />
                <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                  Блокировка входа
                </h2>
              </div>

              <div className="glass-subcard divide-y divide-white/[0.07] rounded-2xl p-1">
                {config.enabled ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        onLockNow();
                      }}
                      className="tap-bounce flex min-h-[54px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-white/[0.06] cursor-pointer"
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-400/25 bg-sky-500/15 text-[#7DD3FC]">
                          <Lock className="h-4 w-4" />
                        </span>
                        <div>
                          <div className="text-[14px] font-medium text-[#F3F4F6]">
                            Заблокировать сейчас
                          </div>
                          <div className="text-[11px] text-[#9CA3AF]">
                            Мгновенно закрыть экран кодом
                          </div>
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setPinInput('');
                        setError(null);
                        setFlowStep('verify-change');
                      }}
                      className="tap-bounce flex min-h-[54px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-white/[0.06] cursor-pointer"
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.14] bg-white/[0.07] text-[#E5E7EB]">
                          <KeyRound className="h-4 w-4" />
                        </span>
                        <div>
                          <div className="text-[14px] font-medium text-[#F3F4F6]">
                            Изменить код-пароль
                          </div>
                          <div className="text-[11px] text-[#9CA3AF]">
                            Задать новый 4-значный PIN
                          </div>
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setPinInput('');
                        setError(null);
                        setFlowStep('verify-disable');
                      }}
                      className="tap-bounce flex min-h-[54px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-rose-500/10 cursor-pointer"
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-500/25 bg-rose-500/10 text-rose-300">
                          <LockOpen className="h-4 w-4" />
                        </span>
                        <div>
                          <div className="text-[14px] font-medium text-rose-300">
                            Отключить код-пароль
                          </div>
                          <div className="text-[11px] text-[#9CA3AF]">
                            Убрать запрос PIN при входе
                          </div>
                        </div>
                      </div>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setPinInput('');
                      setError(null);
                      setFlowStep('new-pin');
                    }}
                    className="tap-bounce flex min-h-[60px] w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-white/[0.06] cursor-pointer"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-400/25 bg-sky-500/15 text-[#7DD3FC]">
                      <Lock className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="text-[14px] font-medium text-[#F3F4F6]">
                        Включить код-пароль
                      </div>
                      <div className="text-[11px] text-[#9CA3AF]">
                        Защитить доступ к приложению 4-значным PIN-кодом
                      </div>
                    </div>
                  </button>
                )}
              </div>
            </section>

            {config.enabled && (
              <section>
                <div className="mb-2 flex items-center gap-2 px-1">
                  <Clock className="h-3.5 w-3.5 text-[#9CA3AF]" />
                  <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                    Автоблокировка
                  </h2>
                </div>

                <div className="glass-subcard divide-y divide-white/[0.07] rounded-2xl p-1">
                  {AUTO_LOCK_OPTIONS.map((opt) => {
                    const active = config.autoLockSec === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => handleSelectAutoLock(opt.value)}
                        className={`tap-bounce flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors cursor-pointer ${
                          active ? 'bg-white/[0.09]' : 'hover:bg-white/[0.05]'
                        }`}
                      >
                        <span className="text-[13.5px] font-medium text-[#F3F4F6]">
                          {opt.label}
                        </span>
                        <span
                          className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                            active
                              ? 'border-[#38BDF8] bg-[#38BDF8] text-[#050507]'
                              : 'border-white/25 text-transparent'
                          }`}
                        >
                          <Check className="h-3 w-3 stroke-[3]" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            <p className="px-2 text-[11.5px] leading-relaxed text-[#8B8F9C]">
              Код-пароль действует только на этом устройстве и не передаётся на сервер. Если вы его забудете, понадобится переустановить приложение или очистить данные сайта.
            </p>
          </>
        )}
      </div>
    </aside>
  );
};
