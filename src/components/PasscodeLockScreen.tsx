import React, {useCallback, useEffect, useState} from 'react';
import {Delete, Lock} from 'lucide-react';
import {
  getPasscodeCooldownRemainingSec,
  loadPasscodeConfig,
  recordFailedPasscodeAttempt,
  verifyPasscodePin,
  type PinLength,
} from '../services/passcodeService';
import {hapticImpactLight, hapticSelection, triggerHaptic} from '../utils/native';
import {CLIENT_LOGO_SRC} from './BetaModal';

interface PasscodeLockScreenProps {
  open: boolean;
  onUnlock: () => void;
}

const KEYPAD_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['', '0', 'del'],
];

export const PasscodeLockScreen: React.FC<PasscodeLockScreenProps> = ({
  open,
  onUnlock,
}) => {
  const [digits, setDigits] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [checking, setChecking] = useState(false);
  const [pinLength, setPinLength] = useState<PinLength>(4);
  const [cooldownLeft, setCooldownLeft] = useState(0);

  useEffect(() => {
    if (!open) {
      setDigits('');
      setError(null);
      return;
    }
    const cfg = loadPasscodeConfig();
    setPinLength(cfg.pinLength === 6 ? 6 : 4);
    const remaining = getPasscodeCooldownRemainingSec();
    setCooldownLeft(remaining);
    setDigits('');
    setError(remaining > 0 ? `Слишком много попыток. Подождите ${remaining} с` : null);
  }, [open]);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const timer = window.setInterval(() => {
      const rem = getPasscodeCooldownRemainingSec();
      setCooldownLeft(rem);
      if (rem === 0) {
        setError(null);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownLeft]);

  const handleDigit = useCallback(
    (d: string) => {
      if (checking || cooldownLeft > 0 || digits.length >= pinLength) return;
      hapticSelection();
      setError(null);
      const next = digits + d;
      setDigits(next);

      if (next.length === pinLength) {
        setChecking(true);
        void verifyPasscodePin(next)
          .then((ok) => {
            if (ok) {
              triggerHaptic('light');
              setDigits('');
              setError(null);
              setCooldownLeft(0);
              onUnlock();
            } else {
              triggerHaptic('medium');
              setShakeKey((k) => k + 1);
              setDigits('');
              const res = recordFailedPasscodeAttempt();
              if (res.cooldownSec > 0) {
                setCooldownLeft(res.cooldownSec);
                setError(`Слишком много попыток. Подождите ${res.cooldownSec} с`);
              } else {
                setError(`Неверный код-пароль (попытка ${res.failedAttempts})`);
              }
            }
          })
          .finally(() => setChecking(false));
      }
    },
    [checking, cooldownLeft, digits, pinLength, onUnlock]
  );

  const handleBackspace = useCallback(() => {
    if (checking || cooldownLeft > 0 || digits.length === 0) return;
    hapticImpactLight();
    setDigits((prev) => prev.slice(0, -1));
    setError(null);
  }, [checking, cooldownLeft, digits.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, handleDigit, handleBackspace]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Блокировка приложения"
      className="fixed inset-0 z-[99999] flex flex-col items-center justify-center bg-[#060911]/95 px-6 text-[#F3F4F6] backdrop-blur-2xl"
    >
      <div className="flex w-full max-w-[290px] flex-col items-center">
        <div className="relative mb-5 h-16 w-16 overflow-hidden rounded-3xl bg-[#0e0e0f] ring-1 ring-amber-200/25 shadow-[0_12px_36px_rgba(0,0,0,0.55)]">
          <img
            src={CLIENT_LOGO_SRC}
            alt="Luna"
            className="h-full w-full object-cover"
          />
          <span className="absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/75 text-[#7DD3FC] ring-1 ring-white/20">
            <Lock className="h-2.5 w-2.5" />
          </span>
        </div>

        <h1 className="text-[18px] font-semibold tracking-tight text-[#F3F4F6]">
          Введите код-пароль
        </h1>
        <p className="mt-1 min-h-[18px] text-center text-[12px] text-[#9CA3AF]">
          {cooldownLeft > 0 ? (
            <span className="font-mono-num text-amber-300">
              Повторите через {cooldownLeft} с
            </span>
          ) : error ? (
            <span className="text-rose-400">{error}</span>
          ) : (
            'Приложение Luna заблокировано'
          )}
        </p>

        {/* PIN dots */}
        <div
          key={shakeKey}
          className={`mt-6 flex items-center ${pinLength === 6 ? 'gap-3' : 'gap-4'} ${
            shakeKey > 0 && error ? 'animate-auth-shake' : ''
          }`}
        >
          {Array.from({length: pinLength}).map((_, idx) => {
            const filled = idx < digits.length;
            return (
              <span
                key={idx}
                className={`h-3.5 w-3.5 rounded-full border transition-all duration-150 ${
                  filled
                    ? 'scale-110 border-[#38BDF8] bg-[#38BDF8] shadow-[0_0_12px_rgba(56,189,248,0.6)]'
                    : 'border-white/30 bg-white/[0.06]'
                }`}
              />
            );
          })}
        </div>

        {/* Numeric keypad */}
        <div className="mt-8 grid w-full grid-cols-3 gap-3.5">
          {KEYPAD_ROWS.flat().map((key, idx) => {
            if (key === '') {
              return <div key={`empty-${idx}`} />;
            }
            if (key === 'del') {
              return (
                <button
                  key="del"
                  type="button"
                  disabled={checking || cooldownLeft > 0 || digits.length === 0}
                  onClick={handleBackspace}
                  aria-label="Удалить цифру"
                  className="tap-bounce flex h-16 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.04] text-[#CBD5E1] transition hover:bg-white/[0.1] disabled:opacity-30 cursor-pointer"
                >
                  <Delete className="h-5 w-5" />
                </button>
              );
            }
            return (
              <button
                key={key}
                type="button"
                disabled={checking || cooldownLeft > 0}
                onClick={() => handleDigit(key)}
                className="tap-bounce flex h-16 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.08] font-mono-num text-[24px] font-medium text-[#F3F4F6] shadow-[0_4px_16px_rgba(0,0,0,0.3),inset_0_1px_0_rgba(255,255,255,0.2)] transition hover:bg-white/[0.15] active:bg-sky-400/25 disabled:opacity-40 cursor-pointer select-none"
              >
                {key}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
