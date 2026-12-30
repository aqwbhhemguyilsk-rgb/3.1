import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  MessageSquareText,
  Pencil,
  PhoneCall,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {TelegramClient} from 'teleproto';
import type {AuthStep} from '../types/telegram';
import type {AuthCodeDeliveryType} from '../services/telegramClient';
import {getBundledTelegramConfig} from '../config';
import {QrLoginPanel} from './QrLoginPanel';
import {openExternalLink} from '../utils/native';
import {
  COUNTRIES_LIST,
  type CountryItem,
  detectDefaultCountry,
  filterCountries,
  formatPhoneByMask,
  getMaxLocalDigits,
  getPhonePlaceholder,
  parseInternationalPhone,
} from '../utils/countries';
import {BetaModal, BrandName, CLIENT_LOGO_SRC} from './BetaModal';
import {SnowOverlay} from './SnowOverlay';
import {useSnowEnabled} from '../utils/snowSettings';
import {useSheetDragToDismiss} from '../utils/useSheetDragToDismiss';

interface AuthScreenProps {
  step: AuthStep;
  configReady: boolean;
  addingAccount?: boolean;
  isCodeViaApp?: boolean;
  deliveryType?: AuthCodeDeliveryType;
  nextDeliveryType?: AuthCodeDeliveryType | null;
  resendTimeoutSec?: number;
  resendNonce?: number;
  emailPattern?: string;
  fragmentUrl?: string;
  resending?: boolean;
  codeLength?: number;
  passwordHint?: string;
  loading: boolean;
  error: string | null;
  onSendCode: (phone: string) => void;
  onResendCode?: () => void;
  onSubmitCode: (code: string) => void;
  onSubmitPassword: (password: string) => void;
  onResetStep: () => void;
  onRetryConnect?: () => void;
  onCancelAddAccount?: () => void;
  weakDeviceMode?: boolean;
  onToggleWeakDevice?: (enabled: boolean) => void;
  onQrLoginSuccess?: (session: string) => void;
  onQrPasswordRequired?: (client: TelegramClient, session: string, hint?: string) => void;
}

const POPULAR_COUNTRY_CODES = ['RU', 'UA', 'KZ', 'BY', 'PL'];
const DEFAULT_OTP_LENGTH = 5;
const MIN_OTP_LENGTH = 4;
const MAX_OTP_LENGTH = 8;

const clampOtpLength = (value?: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.max(MIN_OTP_LENGTH, Math.min(MAX_OTP_LENGTH, Math.round(value)))
    : DEFAULT_OTP_LENGTH;

const STEP_ORDER: Record<AuthStep, number> = {
  connecting: -1,
  credentials: 0,
  code: 1,
  password: 2,
};

const TelegramPlaneIcon: React.FC<{className?: string}> = ({className}) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className={className}
    fill="none"
  >
    <path
      d="M21.4 3.6L2.9 10.7c-.8.3-.8 1.5.1 1.7l4.6 1.5 1.8 5.6c.2.7 1.1.9 1.6.3l2.6-2.8 4.8 3.5c.6.4 1.5.1 1.6-.6l3-15.1c.2-.9-.7-1.6-1.6-1.2Zm-3.8 4.2-8.2 7.4-.3 3.2-1.2-3.8 9.7-6.8Z"
      fill="currentColor"
    />
  </svg>
);

export const AuthScreen: React.FC<AuthScreenProps> = ({
  step,
  configReady,
  addingAccount = false,
  isCodeViaApp,
  deliveryType,
  nextDeliveryType,
  resendTimeoutSec = 60,
  resendNonce = 0,
  emailPattern,
  fragmentUrl,
  resending = false,
  codeLength,
  passwordHint,
  loading,
  error,
  onSendCode,
  onResendCode,
  onSubmitCode,
  onSubmitPassword,
  onResetStep,
  onRetryConnect,
  onCancelAddAccount,
  onQrLoginSuccess,
  onQrPasswordRequired,
}) => {
  const [qrMode, setQrMode] = useState(false);
  const [snowEnabled] = useSnowEnabled();
  const [selectedCountry, setSelectedCountry] = useState<CountryItem>(() =>
    detectDefaultCountry()
  );
  const [localDigits, setLocalDigits] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const {
    sheetRef: countrySheetRef,
    backdropRef: countryBackdropRef,
    dragHandleProps: countryDragHandleProps,
  } = useSheetDragToDismiss({
    onClose: () => setDropdownOpen(false),
    resetKey: dropdownOpen,
  });
  const [countryQuery, setCountryQuery] = useState('');
  const initialOtpLength = clampOtpLength(codeLength);
  const [codeDigits, setCodeDigits] = useState<string[]>(
    () => Array(initialOtpLength).fill('')
  );
  const [otpLength, setOtpLength] = useState(initialOtpLength);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [betaOpen, setBetaOpen] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const [isGoingBack, setIsGoingBack] = useState(false);
  const [resendRemaining, setResendRemaining] = useState(0);

  const prevStepRef = useRef<AuthStep>(step);
  const lastAutoSubmittedCodeRef = useRef<string>('');
  const pickerRef = useRef<HTMLDivElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const desktopSearchRef = useRef<HTMLInputElement>(null);
  const mobileSearchRef = useRef<HTMLInputElement>(null);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const authRootRef = useRef<HTMLDivElement>(null);

  const displayError = localError || error;
  const currentStepIdx = STEP_ORDER[step];

  // Subtle background parallax driven by pointer / device tilt via CSS variables (no React re-renders)
  useEffect(() => {
    const root = authRootRef.current;
    if (!root) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    let rafId = 0;
    let targetX = 0;
    let targetY = 0;

    const applyParallax = () => {
      rafId = 0;
      root.style.setProperty('--auth-px', targetX.toFixed(3));
      root.style.setProperty('--auth-py', targetY.toFixed(3));
    };

    const schedule = (nx: number, ny: number) => {
      targetX = Math.max(-1, Math.min(1, nx));
      targetY = Math.max(-1, Math.min(1, ny));
      if (!rafId) {
        rafId = window.requestAnimationFrame(applyParallax);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      schedule((e.clientX / w) * 2 - 1, (e.clientY / h) * 2 - 1);
    };

    const handlePointerLeave = () => schedule(0, 0);

    const handleOrientation = (e: DeviceOrientationEvent) => {
      if (e.gamma === null || e.beta === null) return;
      schedule(e.gamma / 28, (e.beta - 42) / 30);
    };

    window.addEventListener('pointermove', handlePointerMove, {passive: true});
    document.addEventListener('pointerleave', handlePointerLeave, {passive: true});
    window.addEventListener('deviceorientation', handleOrientation, {passive: true});

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('deviceorientation', handleOrientation);
    };
  }, []);

  // Track forward vs backward step transition
  useEffect(() => {
    const prevIdx = STEP_ORDER[prevStepRef.current];
    const nextIdx = STEP_ORDER[step];
    if (prevIdx !== -1 && nextIdx !== -1) {
      setIsGoingBack(nextIdx < prevIdx);
    } else {
      setIsGoingBack(false);
    }
    prevStepRef.current = step;
  }, [step]);

  // Reset fields on step transitions (and apply Telegram-reported OTP code length)
  useEffect(() => {
    const targetLen = clampOtpLength(codeLength);
    if (step === 'credentials') {
      setCodeDigits(Array(targetLen).fill(''));
      setOtpLength(targetLen);
      lastAutoSubmittedCodeRef.current = '';
      setPassword('');
      setShowPassword(false);
      setLocalError(null);
    } else if (step === 'code') {
      setCodeDigits(Array(targetLen).fill(''));
      setOtpLength(targetLen);
      lastAutoSubmittedCodeRef.current = '';
      setPassword('');
      setShowPassword(false);
      setLocalError(null);
      setDropdownOpen(false);
      const t = window.setTimeout(() => {
        otpRefs.current[0]?.focus();
      }, 60);
      return () => window.clearTimeout(t);
    } else if (step === 'password') {
      setDropdownOpen(false);
      setLocalError(null);
      const t = window.setTimeout(() => {
        passwordInputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(t);
    } else {
      setDropdownOpen(false);
    }
  }, [step, codeLength]);

  // Start/reset resend countdown whenever Telegram delivers a code (or resend completes)
  useEffect(() => {
    if (step !== 'code') {
      setResendRemaining(0);
      return;
    }
    const startSec = Math.max(0, Math.round(resendTimeoutSec));
    setResendRemaining(startSec);
    if (startSec <= 0) return;
    const timer = window.setInterval(() => {
      setResendRemaining((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [step, resendTimeoutSec, resendNonce]);

  // Trigger subtle shake when an error appears
  useEffect(() => {
    if (displayError) {
      setShakeKey((k) => k + 1);
    }
  }, [displayError]);

  // Manage country dropdown/sheet focus & Escape/outside close
  useEffect(() => {
    if (!dropdownOpen) return;

    const timer = window.setTimeout(() => {
      if (window.innerWidth >= 640) {
        desktopSearchRef.current?.focus();
      } else {
        mobileSearchRef.current?.focus();
      }
    }, 40);

    const handleOutsideClick = (event: MouseEvent | TouchEvent) => {
      if (window.innerWidth < 640) return; // mobile sheet has its own backdrop
      if (
        pickerRef.current &&
        !pickerRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDropdownOpen(false);
        phoneInputRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [dropdownOpen]);

  const popularCountries = useMemo(() => {
    const byCode = new Map(COUNTRIES_LIST.map((c) => [c.code, c]));
    return POPULAR_COUNTRY_CODES.map((code) => byCode.get(code)).filter(
      (c): c is CountryItem => Boolean(c)
    );
  }, []);

  const isSearchingCountries = countryQuery.trim().length > 0;

  const filteredCountries = useMemo(
    () => filterCountries(countryQuery),
    [countryQuery]
  );

  const otherCountries = useMemo(() => {
    if (isSearchingCountries) return filteredCountries;
    const popularSet = new Set(POPULAR_COUNTRY_CODES);
    return filteredCountries.filter((c) => !popularSet.has(c.code));
  }, [filteredCountries, isSearchingCountries]);

  const formattedPhoneValue = useMemo(
    () => formatPhoneByMask(localDigits, selectedCountry.mask),
    [localDigits, selectedCountry.mask]
  );

  const phonePlaceholder = useMemo(
    () => getPhonePlaceholder(selectedCountry),
    [selectedCountry]
  );

  const formattedSummaryPhone = `${selectedCountry.dialCode} ${formattedPhoneValue}`.trim();
  const joinedCode = codeDigits.join('');

  const handleSelectCountry = (country: CountryItem) => {
    setSelectedCountry(country);
    setDropdownOpen(false);
    setCountryQuery('');
    setLocalError(null);
    window.setTimeout(() => {
      phoneInputRef.current?.focus();
    }, 20);
  };

  const applySmartPhoneInput = (raw: string, allowBareDialCode: boolean) => {
    setLocalError(null);
    const parsed = parseInternationalPhone(raw, selectedCountry, {
      allowBareDialCode,
    });
    if (parsed.matched) {
      setSelectedCountry(parsed.country);
      const maxLen = getMaxLocalDigits(parsed.country);
      setLocalDigits(parsed.localDigits.slice(0, maxLen));
    } else {
      const maxLen = getMaxLocalDigits(selectedCountry);
      setLocalDigits(raw.replace(/\D/g, '').slice(0, maxLen));
    }
  };

  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (raw.trim().startsWith('+')) {
      applySmartPhoneInput(raw, false);
      return;
    }
    const digitsOnly = raw.replace(/\D/g, '');
    const maxLen = getMaxLocalDigits(selectedCountry);
    setLocalError(null);
    setLocalDigits(digitsOnly.slice(0, maxLen));
  };

  const handlePhonePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pastedText = e.clipboardData.getData('text');
    if (!pastedText) return;

    const trimmed = pastedText.trim();
    const digitsCount = trimmed.replace(/\D/g, '').length;
    if (trimmed.startsWith('+') || digitsCount >= 10) {
      e.preventDefault();
      applySmartPhoneInput(trimmed, true);
    }
  };

  const handleClearPhone = () => {
    setLocalDigits('');
    setLocalError(null);
    phoneInputRef.current?.focus();
  };

  const handlePhoneSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    let normalizedLocal = localDigits;
    // Common Russian/Kazakh input mistake: typing 8999... when +7 is already selected
    if (
      selectedCountry.dialCode === '+7' &&
      normalizedLocal.length === 11 &&
      normalizedLocal.startsWith('8')
    ) {
      normalizedLocal = normalizedLocal.slice(1);
      setLocalDigits(normalizedLocal);
    }
    const fullDigits = `${selectedCountry.dialCode.slice(1)}${normalizedLocal}`;
    if (normalizedLocal.length < 5 || fullDigits.length < 7) {
      setLocalError(
        `Введите корректный номер телефона для ${selectedCountry.name} (${selectedCountry.dialCode} ${phonePlaceholder}).`
      );
      setShakeKey((k) => k + 1);
      phoneInputRef.current?.focus();
      return;
    }
    const cleanE164 = `${selectedCountry.dialCode}${normalizedLocal}`;
    onSendCode(cleanE164);
  };

  // Auto-submit once all expected digits are filled (and avoid duplicate auto-submit on error)
  const maybeAutoSubmitCode = (digits: string[], length: number) => {
    const full = digits.slice(0, length).join('');
    if (
      full.length === length &&
      /^\d+$/.test(full) &&
      !loading &&
      full !== lastAutoSubmittedCodeRef.current
    ) {
      lastAutoSubmittedCodeRef.current = full;
      setLocalError(null);
      onSubmitCode(full);
    }
  };

  const handleOtpChange = (index: number, raw: string) => {
    setLocalError(null);
    const digitsOnly = raw.replace(/\D/g, '');

    if (!digitsOnly) {
      setCodeDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      lastAutoSubmittedCodeRef.current = '';
      return;
    }

    // Handle multi-digit typing / mobile OTP autofill / paste inside input
    if (digitsOnly.length > 1) {
      const targetLen =
        digitsOnly.length > otpLength
          ? Math.min(MAX_OTP_LENGTH, digitsOnly.length)
          : otpLength;
      if (targetLen !== otpLength) setOtpLength(targetLen);
      const next = Array(targetLen).fill('');
      const slice = digitsOnly.slice(0, targetLen);
      for (let i = 0; i < slice.length; i++) {
        next[i] = slice[i];
      }
      setCodeDigits(next);
      const focusIdx = Math.min(slice.length, targetLen - 1);
      window.setTimeout(() => otpRefs.current[focusIdx]?.focus(), 0);
      maybeAutoSubmitCode(next, targetLen);
      return;
    }

    const ch = digitsOnly[0];
    setCodeDigits((prev) => {
      const next = [...prev];
      while (next.length < otpLength) next.push('');
      next[index] = ch;
      if (index < otpLength - 1) {
        window.setTimeout(() => otpRefs.current[index + 1]?.focus(), 0);
      } else {
        window.setTimeout(() => maybeAutoSubmitCode(next, otpLength), 0);
      }
      return next;
    });
  };

  const handleOtpKeyDown = (
    index: number,
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (e.key === 'Backspace') {
      if (codeDigits[index]) {
        e.preventDefault();
        setCodeDigits((prev) => {
          const next = [...prev];
          next[index] = '';
          return next;
        });
        lastAutoSubmittedCodeRef.current = '';
      } else if (index > 0) {
        e.preventDefault();
        setCodeDigits((prev) => {
          const next = [...prev];
          next[index - 1] = '';
          return next;
        });
        lastAutoSubmittedCodeRef.current = '';
        otpRefs.current[index - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < otpLength - 1) {
      e.preventDefault();
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleSelectOtpLength = (nextLen: number) => {
    const safeLen = clampOtpLength(nextLen);
    if (safeLen === otpLength) return;
    setLocalError(null);
    lastAutoSubmittedCodeRef.current = '';
    setOtpLength(safeLen);
    setCodeDigits((prev) => {
      const next = prev.slice(0, safeLen);
      while (next.length < safeLen) next.push('');
      const firstEmpty = next.findIndex((d) => !d);
      const focusIdx = firstEmpty === -1 ? safeLen - 1 : firstEmpty;
      window.setTimeout(() => otpRefs.current[focusIdx]?.focus(), 0);
      return next;
    });
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    const digitsOnly = (pasted || '').replace(/\D/g, '');
    if (!digitsOnly) return;
    e.preventDefault();
    setLocalError(null);
    const targetLen =
      digitsOnly.length > otpLength
        ? Math.min(MAX_OTP_LENGTH, digitsOnly.length)
        : otpLength;
    if (targetLen !== otpLength) setOtpLength(targetLen);
    const next = Array(targetLen).fill('');
    const slice = digitsOnly.slice(0, targetLen);
    for (let i = 0; i < slice.length; i++) {
      next[i] = slice[i];
    }
    setCodeDigits(next);
    const focusIdx = Math.min(slice.length, targetLen - 1);
    window.setTimeout(() => otpRefs.current[focusIdx]?.focus(), 0);
    maybeAutoSubmitCode(next, targetLen);
  };

  const handleCodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const clean = joinedCode.trim();
    if (!clean) {
      setLocalError('Введите код подтверждения из Telegram или SMS.');
      setShakeKey((k) => k + 1);
      otpRefs.current[0]?.focus();
      return;
    }
    lastAutoSubmittedCodeRef.current = clean;
    onSubmitCode(clean);
  };

  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!password) {
      setLocalError('Введите облачный пароль (2FA).');
      setShakeKey((k) => k + 1);
      passwordInputRef.current?.focus();
      return;
    }
    onSubmitPassword(password);
  };

  const renderCountryRow = (country: CountryItem) => {
    const isSelected = country.code === selectedCountry.code;
    return (
      <button
        key={country.code}
        type="button"
        role="option"
        aria-selected={isSelected}
        onClick={() => handleSelectCountry(country)}
        className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[13px] transition-colors cursor-pointer ${
          isSelected
            ? 'bg-[rgba(56,189,248,0.14)] text-[#BAE6FD]'
            : 'text-[#E5E7EB] hover:bg-white/[0.06] active:bg-white/[0.1]'
        }`}
      >
        <span className="text-lg leading-none" aria-hidden="true">
          {country.flag}
        </span>
        <span className="min-w-0 flex-1 truncate font-medium">
          {country.name}
        </span>
        {isSelected && (
          <Check className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
        )}
        <span
          className={`shrink-0 font-mono-num text-xs ${
            isSelected ? 'text-[#7DD3FC]' : 'text-[#9CA3AF]'
          }`}
        >
          {country.dialCode}
        </span>
      </button>
    );
  };

  const renderCountryListBody = (searchRef: React.RefObject<HTMLInputElement | null>) => (
    <>
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-[rgba(255,255,255,0.1)] bg-[rgba(10,14,22,0.96)] px-3 py-2.5 backdrop-blur-xl">
        <Search className="h-4 w-4 shrink-0 text-[#7DD3FC]/70" />
        <input
          ref={searchRef}
          type="text"
          value={countryQuery}
          onChange={(e) => setCountryQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (filteredCountries.length > 0) {
                handleSelectCountry(filteredCountries[0]);
              }
            }
          }}
          placeholder="Поиск страны или кода (+7, UA, Pol…)"
          className="w-full bg-transparent text-[13px] text-[#F3F4F6] placeholder-[#9CA3AF]/60 outline-none"
        />
        {countryQuery && (
          <button
            type="button"
            onClick={() => {
              setCountryQuery('');
              searchRef.current?.focus();
            }}
            aria-label="Очистить поиск"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] hover:bg-white/[0.08] hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="tg-scroll max-h-[52vh] overflow-y-auto py-1 sm:max-h-60">
        {filteredCountries.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-[#9CA3AF]">
            Страна не найдена
          </div>
        ) : (
          <>
            {!isSearchingCountries && (
              <>
                <div className="px-3.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#7DD3FC]/65">
                  Популярные
                </div>
                {popularCountries.map(renderCountryRow)}
                <div className="mx-3.5 my-1.5 h-px bg-white/[0.08]" />
                <div className="px-3.5 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#9CA3AF]/65">
                  Все страны
                </div>
              </>
            )}
            {otherCountries.map(renderCountryRow)}
          </>
        )}
      </div>
    </>
  );

  const stepAnimClass = isGoingBack
    ? 'animate-auth-step-in-back'
    : 'animate-auth-step-in';

  const primaryBtnClass =
    'luna-liquid-cta flex h-12 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-semibold text-[#041220] disabled:opacity-55 disabled:pointer-events-none cursor-pointer';

  return (
    <div
      ref={authRootRef}
      className="relative flex min-h-full w-full flex-col items-center justify-center overflow-hidden bg-[linear-gradient(160deg,#040812_0%,#071426_48%,#0c233d_100%)] px-4 py-8 safe-pt safe-pb"
    >
      {/* Ambient moonlight orbs with gentle parallax */}
      <div
        aria-hidden="true"
        className="luna-auth-parallax-layer pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="liquid-ambient-orb liquid-orb-1" />
        <div className="liquid-ambient-orb liquid-orb-2" />
        <div className="liquid-ambient-orb liquid-orb-3" />
        <div
          className="luna-auth-parallax-glow absolute left-1/2 top-1/2 h-[460px] w-[460px] rounded-full opacity-45"
          style={{
            background:
              'radial-gradient(circle, rgba(125,211,252,0.24) 0%, rgba(56,189,248,0.09) 42%, transparent 72%)',
          }}
        />
      </div>

      {/* Gentle smooth falling snow behind the glass card */}
      {snowEnabled && <SnowOverlay count={64} />}

      {/* Main translucent frosted-glass auth card */}
      <div className="luna-auth-glass-card relative z-10 w-full max-w-[404px] overflow-visible rounded-[32px] p-6 sm:p-7 animate-menu-in">
        {/* Delicate specular glass sheen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[32px] bg-[linear-gradient(135deg,rgba(255,255,255,0.16)_0%,rgba(255,255,255,0.03)_30%,transparent_58%,rgba(125,211,252,0.05)_100%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-8 top-0 h-px bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.55),transparent)]"
        />
        {/* Step progress indicator */}
        {step !== 'connecting' && (
          <div
            aria-label={`Шаг ${currentStepIdx + 1} из 3`}
            className="relative z-10 mb-5 flex items-center justify-center gap-1.5"
          >
            {[0, 1, 2].map((idx) => {
              const isActive = idx === currentStepIdx;
              const isDone = idx < currentStepIdx;
              return (
                <span
                  key={idx}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    isActive
                      ? 'w-8 bg-[linear-gradient(90deg,#BAE6FD,#38BDF8)] shadow-[0_0_12px_rgba(125,211,252,0.65)]'
                      : isDone
                        ? 'w-3.5 bg-[#BAE6FD]/60'
                        : 'w-2 bg-white/[0.18]'
                  }`}
                />
              );
            })}
          </div>
        )}

        {/* Centered dynamic header emblem */}
        <div className="relative z-10 mb-6 flex flex-col items-center text-center">
          <div className="relative mb-3.5">
            {step === 'connecting' ? (
              <div className="luna-auth-logo-reveal relative flex h-16 w-16 items-center justify-center">
                <span
                  aria-hidden="true"
                  className="absolute inset-0 animate-spin rounded-full border-2 border-[#7DD3FC]/15 border-t-[#7DD3FC]"
                />
                <div className="h-12 w-12 overflow-hidden rounded-full bg-[#0e0e0f] ring-1 ring-[#7DD3FC]/30 shadow-[0_0_24px_rgba(56,189,248,0.28)]">
                  <img
                    src={CLIENT_LOGO_SRC}
                    alt="Luna"
                    className="h-full w-full object-cover"
                  />
                </div>
              </div>
            ) : step === 'credentials' ? (
              <button
                type="button"
                onClick={() => setBetaOpen(true)}
                title="О версии Luna"
                aria-label="О бета-версии Luna"
                className="luna-auth-logo-reveal group relative h-14 w-14 overflow-hidden rounded-full bg-[#0e0e0f] ring-1 ring-[#7DD3FC]/35 shadow-[0_0_28px_rgba(56,189,248,0.28),inset_0_1px_1px_rgba(255,255,255,0.2)] transition-transform duration-200 hover:scale-105 active:scale-95 cursor-pointer"
              >
                <img
                  src={CLIENT_LOGO_SRC}
                  alt="Luna"
                  className="h-full w-full object-cover"
                />
              </button>
            ) : step === 'code' ? (
              <div
                key="emblem-code"
                className="flex h-14 w-14 items-center justify-center rounded-full border border-[rgba(56,189,248,0.35)] bg-[linear-gradient(145deg,rgba(56,189,248,0.18),rgba(14,165,233,0.06))] text-[#7DD3FC] shadow-[0_0_28px_rgba(56,189,248,0.24),inset_0_1px_1px_rgba(255,255,255,0.22)] animate-auth-step-in"
              >
                {isCodeViaApp ? (
                  <TelegramPlaneIcon className="h-7 w-7 -translate-x-[1px]" />
                ) : (
                  <MessageSquareText className="h-6 w-6" />
                )}
              </div>
            ) : (
              <div
                key="emblem-password"
                className="flex h-14 w-14 items-center justify-center rounded-full border border-[rgba(186,230,253,0.32)] bg-[linear-gradient(145deg,rgba(125,211,252,0.16),rgba(56,189,248,0.05))] text-[#BAE6FD] shadow-[0_0_28px_rgba(125,211,252,0.22),inset_0_1px_1px_rgba(255,255,255,0.22)] animate-auth-step-in"
              >
                <ShieldCheck className="h-7 w-7" />
              </div>
            )}
          </div>

          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#7DD3FC] whitespace-nowrap overflow-visible">
            {step === 'credentials' || step === 'connecting' ? (
              <BrandName />
            ) : step === 'code' ? (
              <span className="text-[#F3F4F6]">Введите код</span>
            ) : (
              <span className="text-[#F3F4F6]">Облачный пароль</span>
            )}
          </h1>

          {step === 'connecting' && (
            <p className="mt-2 text-[13px] leading-relaxed text-[#9CA3AF]">
              Вход в сохранённый аккаунт…
            </p>
          )}

          {step === 'credentials' && (
            <p className="mt-2 max-w-[290px] text-[13px] leading-relaxed text-[#9CA3AF]">
              {addingAccount
                ? 'Добавление аккаунта (до 5). Выберите страну и введите номер.'
                : 'Введите номер телефона, чтобы войти в Telegram.'}
            </p>
          )}

          {step === 'code' && (
            <div className="mt-2 flex flex-col items-center gap-2">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.18] bg-white/[0.08] px-3 py-1 text-[12px] text-[#F1F5F9] backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]">
                <span className="font-mono-num tracking-tight">
                  {formattedSummaryPhone}
                </span>
                <button
                  type="button"
                  onClick={onResetStep}
                  title="Изменить номер"
                  aria-label="Изменить номер"
                  className="ml-0.5 flex h-5 w-5 items-center justify-center rounded-full text-[#7DD3FC] transition-colors hover:bg-white/[0.1] hover:text-white cursor-pointer"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              </div>
              <p className="inline-flex items-center justify-center gap-1.5 text-center text-[12px] leading-relaxed text-[#9CA3AF]">
                {deliveryType === 'email' ? (
                  <>
                    <Mail className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
                    <span>
                      Код отправлен на почту{emailPattern ? ` ${emailPattern}` : ''}
                    </span>
                  </>
                ) : deliveryType === 'call' ||
                  deliveryType === 'flashCall' ||
                  deliveryType === 'missedCall' ? (
                  <>
                    <PhoneCall className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
                    <span>
                      {deliveryType === 'call'
                        ? 'Telegram позвонит на номер и продиктует код'
                        : 'Ожидается проверочный звонок от Telegram'}
                    </span>
                  </>
                ) : deliveryType === 'fragment' ? (
                  <>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
                    <span>Код доступен через Fragment</span>
                  </>
                ) : deliveryType === 'sms' ? (
                  <>
                    <MessageSquareText className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
                    <span>Код отправлен по SMS на ваш номер</span>
                  </>
                ) : isCodeViaApp || deliveryType === 'app' ? (
                  <>
                    <TelegramPlaneIcon className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
                    <span>Код отправлен в чат «Telegram» на другом устройстве</span>
                  </>
                ) : (
                  <>
                    <MessageSquareText className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
                    <span>Код отправлен по SMS или в Telegram</span>
                  </>
                )}
              </p>
            </div>
          )}

          {step === 'password' && (
            <p className="mt-2 max-w-[290px] text-[13px] leading-relaxed text-[#9CA3AF]">
              Аккаунт защищён двухфакторной аутентификацией (2FA).
            </p>
          )}
        </div>

        {/* Step content */}
        {step === 'connecting' ? (
          <div className="relative z-10 flex flex-col items-center gap-3 py-2">
            {displayError ? (
              <>
                <div className="w-full rounded-2xl border border-red-400/30 bg-red-500/10 px-3.5 py-2.5 text-center text-xs leading-relaxed text-red-100 backdrop-blur-md">
                  {displayError}
                </div>
                {onRetryConnect && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={onRetryConnect}
                    className={primaryBtnClass}
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Подключение…</span>
                      </>
                    ) : (
                      <span>Повторить подключение</span>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onResetStep}
                  className="mt-1 text-xs text-[#9CA3AF] hover:text-white transition-colors cursor-pointer"
                >
                  Войти в другой аккаунт
                </button>
              </>
            ) : (
              <>
                <p className="text-xs text-[#9CA3AF]">Подключение…</p>
                <button
                  type="button"
                  onClick={onResetStep}
                  className="mt-2 text-xs text-[#7DD3FC] hover:text-white transition-colors cursor-pointer"
                >
                  Войти в другой аккаунт
                </button>
              </>
            )}
          </div>
        ) : step === 'credentials' ? (
          qrMode && getBundledTelegramConfig() ? (
            <div key="step-qr" className={`relative z-10 ${stepAnimClass}`}>
              <QrLoginPanel
                apiId={getBundledTelegramConfig()!.apiId}
                apiHash={getBundledTelegramConfig()!.apiHash}
                onSuccessSession={(session) => {
                  setQrMode(false);
                  onQrLoginSuccess?.(session);
                }}
                onPasswordRequired={(client, session, hint) => {
                  setQrMode(false);
                  onQrPasswordRequired?.(client, session, hint);
                }}
                onBackToPhone={() => setQrMode(false)}
              />
            </div>
          ) : (
          <form
            key="step-credentials"
            onSubmit={handlePhoneSubmit}
            className={`relative z-10 space-y-4 ${stepAnimClass}`}
          >
            <div ref={pickerRef} className="relative">
              <label
                htmlFor="luna-phone-input"
                className="mb-1.5 block text-xs font-medium text-[#E2E8F0]"
              >
                Номер телефона
              </label>

              <div
                key={`phone-box-${shakeKey}`}
                className={`flex h-[52px] w-full items-stretch overflow-hidden rounded-2xl border bg-white/[0.065] backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] transition-all duration-150 focus-within:border-[rgba(186,230,253,0.62)] focus-within:bg-white/[0.1] focus-within:shadow-[0_0_0_3px_rgba(125,211,252,0.18),inset_0_1px_0_rgba(255,255,255,0.22)] ${
                  displayError
                    ? 'border-red-400/50 animate-auth-shake'
                    : 'border-white/[0.16]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setDropdownOpen((prev) => !prev);
                    setCountryQuery('');
                  }}
                  aria-haspopup="listbox"
                  aria-expanded={dropdownOpen}
                  aria-label={`Выбрать страну: ${selectedCountry.name} ${selectedCountry.dialCode}`}
                  className="flex shrink-0 items-center gap-1.5 border-r border-[rgba(255,255,255,0.11)] px-3 text-[15px] font-medium text-[#F3F4F6] transition-colors hover:bg-white/[0.06] active:bg-white/[0.1] cursor-pointer"
                >
                  <span className="text-lg leading-none" aria-hidden="true">
                    {selectedCountry.flag}
                  </span>
                  <span className="font-mono-num tracking-tight">
                    {selectedCountry.dialCode}
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-[#9CA3AF] transition-transform duration-150 ${
                      dropdownOpen ? 'rotate-180 text-[#7DD3FC]' : ''
                    }`}
                  />
                </button>

                <input
                  ref={phoneInputRef}
                  id="luna-phone-input"
                  type="tel"
                  inputMode="tel"
                  autoFocus
                  autoComplete="tel-national"
                  value={formattedPhoneValue}
                  onChange={handlePhoneChange}
                  onPaste={handlePhonePaste}
                  placeholder={phonePlaceholder}
                  className="min-w-0 flex-1 bg-transparent pl-3.5 pr-1 text-[15px] font-mono-num tracking-wide text-[#F3F4F6] placeholder-[#9CA3AF]/45 outline-none"
                />

                {localDigits.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearPhone}
                    aria-label="Очистить номер"
                    className="mr-2 flex h-7 w-7 shrink-0 self-center items-center justify-center rounded-full text-[#9CA3AF] transition-colors hover:bg-white/[0.09] hover:text-white cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Desktop dropdown popover */}
              {dropdownOpen && (
                <div
                  role="listbox"
                  aria-label="Список стран"
                  className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 hidden overflow-hidden rounded-2xl border border-white/[0.18] bg-[rgba(10,18,32,0.78)] shadow-[0_24px_54px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.2)] backdrop-blur-[28px] sm:block animate-menu-in"
                >
                  {renderCountryListBody(desktopSearchRef)}
                </div>
              )}
            </div>

            {displayError && (
              <div className="rounded-2xl border border-red-400/30 bg-red-500/12 px-3.5 py-2 text-xs leading-relaxed text-red-200 backdrop-blur-md">
                {displayError}
              </div>
            )}



            <button
              type="submit"
              disabled={loading}
              className={primaryBtnClass}
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-[#04101C]" />
                  <span>Отправка кода…</span>
                </>
              ) : (
                <span>Получить код</span>
              )}
            </button>

            {configReady && (
              <button
                type="button"
                disabled={loading}
                onClick={() => setQrMode(true)}
                className="luna-liquid-ghost-btn flex h-11 w-full items-center justify-center gap-2 rounded-2xl text-[13px] font-medium text-[#BAE6FD] cursor-pointer"
              >
                <QrCode className="h-4 w-4 text-[#7DD3FC]" />
                <span>Войти по QR-коду</span>
              </button>
            )}

            {addingAccount && onCancelAddAccount && (
              <button
                type="button"
                disabled={loading}
                onClick={onCancelAddAccount}
                className="flex h-9 w-full items-center justify-center gap-1.5 text-xs text-[#9CA3AF] hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Вернуться к аккаунту</span>
              </button>
            )}
          </form>
          )
        ) : step === 'code' ? (
          <form
            key="step-code"
            onSubmit={handleCodeSubmit}
            className={`relative z-10 space-y-4 ${stepAnimClass}`}
          >
            <div>
              <label className="mb-2 block text-center text-xs font-medium text-[#E2E8F0]">
                Код подтверждения
              </label>

              {/* Manual 5 / 6 digit selector */}
              <div className="mb-3 flex justify-center">
                <div
                  role="group"
                  aria-label="Длина кода подтверждения"
                  className="inline-flex items-center rounded-xl border border-white/[0.14] bg-white/[0.06] p-0.5 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]"
                >
                  {[5, 6].map((len) => {
                    const active = otpLength === len;
                    return (
                      <button
                        key={len}
                        type="button"
                        disabled={loading}
                        aria-pressed={active}
                        onClick={() => handleSelectOtpLength(len)}
                        className={`rounded-[10px] px-3 py-1 text-[11.5px] font-medium transition-all cursor-pointer disabled:opacity-50 ${
                          active
                            ? 'border border-[rgba(186,230,253,0.45)] bg-[rgba(125,211,252,0.2)] text-[#F8FAFC] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
                            : 'border border-transparent text-[#94A3B8] hover:text-[#E2E8F0]'
                        }`}
                      >
                        {len} цифр
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Individual OTP glass digit cells */}
              <div
                key={`otp-row-${shakeKey}`}
                className={`flex items-center justify-center ${
                  otpLength > 6 ? 'gap-1.5' : 'gap-2'
                } ${displayError ? 'animate-auth-shake' : ''}`}
              >
                {Array.from({length: otpLength}).map((_, idx) => {
                  const digit = codeDigits[idx] ?? '';
                  const cellWidthClass =
                    otpLength > 6
                      ? 'w-[34px] sm:w-[38px]'
                      : otpLength === 6
                        ? 'w-[42px] sm:w-[44px]'
                        : 'w-[48px]';
                  return (
                    <input
                      key={idx}
                      ref={(el) => {
                        otpRefs.current[idx] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                      aria-label={`Цифра ${idx + 1}`}
                      value={digit}
                      onChange={(e) => handleOtpChange(idx, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                      onPaste={handleOtpPaste}
                      onFocus={(e) => e.currentTarget.select()}
                      className={`h-[56px] ${cellWidthClass} rounded-2xl border text-center font-mono-num text-[22px] font-semibold text-[#F8FAFC] backdrop-blur-xl outline-none transition-all duration-150 ${
                        displayError
                          ? 'border-red-400/55 bg-red-500/[0.1] focus:border-red-300 focus:shadow-[0_0_0_3px_rgba(248,113,113,0.2)]'
                          : digit
                            ? 'border-[rgba(186,230,253,0.52)] bg-[rgba(125,211,252,0.16)] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] focus:border-[#BAE6FD] focus:shadow-[0_0_0_3px_rgba(125,211,252,0.22)]'
                            : 'border-white/[0.17] bg-white/[0.065] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] focus:border-[rgba(186,230,253,0.65)] focus:bg-white/[0.11] focus:shadow-[0_0_0_3px_rgba(125,211,252,0.18)]'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            {displayError && (
              <div className="rounded-2xl border border-red-400/30 bg-red-500/12 px-3.5 py-2 text-center text-xs leading-relaxed text-red-200 backdrop-blur-md">
                {displayError}
              </div>
            )}



            <button
              type="submit"
              disabled={loading || joinedCode.length === 0}
              className={primaryBtnClass}
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-[#04101C]" />
                  <span>Проверка…</span>
                </>
              ) : (
                <span>Войти</span>
              )}
            </button>

            {fragmentUrl && (
              <button
                type="button"
                onClick={() => openExternalLink(fragmentUrl)}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-2xl border border-[#7DD3FC]/35 bg-[#38BDF8]/12 text-[13px] font-medium text-[#BAE6FD] transition-colors hover:bg-[#38BDF8]/20 cursor-pointer"
              >
                <ExternalLink className="h-4 w-4" />
                <span>Открыть Fragment</span>
              </button>
            )}

            {onResendCode && (
              <div className="space-y-1.5 text-center">
                {resendRemaining > 0 ? (
                  <p className="text-[12px] text-[#94A3B8]">
                    {nextDeliveryType === 'sms'
                      ? `Запросить код по SMS через ${resendRemaining} сек.`
                      : nextDeliveryType === 'call'
                        ? `Запросить звонок с кодом через ${resendRemaining} сек.`
                        : `Повторная отправка через ${resendRemaining} сек.`}
                  </p>
                ) : (
                  <button
                    type="button"
                    disabled={loading || resending}
                    onClick={onResendCode}
                    className="inline-flex items-center justify-center gap-1.5 text-[12.5px] font-medium text-[#7DD3FC] transition-colors hover:text-[#BAE6FD] disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`} />
                    <span>
                      {resending
                        ? 'Отправка…'
                        : nextDeliveryType === 'sms'
                          ? 'Не пришёл код? Получить по SMS'
                          : nextDeliveryType === 'call'
                            ? 'Не пришёл код? Запросить звонок'
                            : 'Не пришёл код? Отправить снова'}
                    </span>
                  </button>
                )}
                {(isCodeViaApp || deliveryType === 'app') && (
                  <p className="text-[11px] leading-snug text-[#64748B]">
                    Откройте чат «Telegram» на телефоне, планшете или ПК, где уже выполнен вход.
                  </p>
                )}
              </div>
            )}

            {addingAccount && onCancelAddAccount && (
              <button
                type="button"
                disabled={loading}
                onClick={onCancelAddAccount}
                className="flex h-8 w-full items-center justify-center text-xs text-[#7DD3FC]/90 hover:text-[#7DD3FC] transition-colors disabled:opacity-50 cursor-pointer"
              >
                Отмена (вернуться к аккаунту)
              </button>
            )}
          </form>
        ) : (
          <form
            key="step-password"
            onSubmit={handlePasswordSubmit}
            className={`relative z-10 space-y-4 ${stepAnimClass}`}
          >
            <div>
              <label
                htmlFor="luna-2fa-input"
                className="mb-1.5 block text-xs font-medium text-[#E2E8F0]"
              >
                Пароль двухфакторной защиты
              </label>

              <div
                key={`pw-box-${shakeKey}`}
                className={`relative flex h-[52px] w-full items-center overflow-hidden rounded-2xl border bg-white/[0.065] backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] transition-all duration-150 focus-within:border-[rgba(186,230,253,0.62)] focus-within:bg-white/[0.1] focus-within:shadow-[0_0_0_3px_rgba(125,211,252,0.18),inset_0_1px_0_rgba(255,255,255,0.22)] ${
                  displayError
                    ? 'border-red-400/50 animate-auth-shake'
                    : 'border-white/[0.16]'
                }`}
              >
                <Lock className="ml-3.5 h-4 w-4 shrink-0 text-[#7DD3FC]/75" />
                <input
                  ref={passwordInputRef}
                  id="luna-2fa-input"
                  type={showPassword ? 'text' : 'password'}
                  autoFocus
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setLocalError(null);
                    setPassword(e.target.value);
                  }}
                  placeholder="Введите пароль"
                  className="min-w-0 flex-1 bg-transparent px-3 text-[15px] text-[#F3F4F6] placeholder-[#9CA3AF]/45 outline-none"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                  title={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                  className="mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[#9CA3AF] transition-colors hover:bg-white/[0.08] hover:text-[#F3F4F6] active:bg-white/[0.12] cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="h-[18px] w-[18px]" />
                  ) : (
                    <Eye className="h-[18px] w-[18px]" />
                  )}
                </button>
              </div>

              {passwordHint && (
                <p className="mt-2 px-1 text-[12px] leading-snug text-[#94A3B8]">
                  Подсказка:{' '}
                  <span className="font-medium text-[#BAE6FD]">
                    {passwordHint}
                  </span>
                </p>
              )}
            </div>

            {displayError && (
              <div className="rounded-2xl border border-red-400/30 bg-red-500/12 px-3.5 py-2 text-xs leading-relaxed text-red-200 backdrop-blur-md">
                {displayError}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className={primaryBtnClass}
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-[#04101C]" />
                  <span>Вход…</span>
                </>
              ) : (
                <span>Подтвердить</span>
              )}
            </button>

            <button
              type="button"
              onClick={onResetStep}
              className="flex h-9 w-full items-center justify-center gap-1.5 text-xs text-[#9CA3AF] hover:text-white transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Начать заново</span>
            </button>

            {addingAccount && onCancelAddAccount && (
              <button
                type="button"
                disabled={loading}
                onClick={onCancelAddAccount}
                className="flex h-8 w-full items-center justify-center text-xs text-[#7DD3FC]/90 hover:text-[#7DD3FC] transition-colors disabled:opacity-50 cursor-pointer"
              >
                Отмена (вернуться к аккаунту)
              </button>
            )}
          </form>
        )}
      </div>

      {/* Subtle footnote outside the card */}
      {step === 'credentials' && !addingAccount && (
        <p className="relative z-10 mt-5 flex items-center gap-1.5 text-center text-[11px] text-[#94A3B8]/70">
          <Lock className="h-3 w-3 shrink-0 text-[#7DD3FC]/65" />
          <span>Сессия хранится только на этом устройстве</span>
        </p>
      )}

      {/* Mobile bottom-sheet country picker */}
      {dropdownOpen && (
        <div
          ref={countryBackdropRef}
          className="fixed inset-0 z-50 flex flex-col justify-end bg-black/60 backdrop-blur-sm sm:hidden animate-backdrop-in"
          onClick={() => setDropdownOpen(false)}
        >
          <div
            ref={countrySheetRef}
            role="dialog"
            aria-modal="true"
            aria-label="Выбор страны"
            onClick={(e) => e.stopPropagation()}
            className="w-full overflow-hidden rounded-t-[28px] border-t border-white/[0.2] bg-[rgba(10,18,32,0.82)] pb-[calc(env(safe-area-inset-bottom,0px)+8px)] shadow-[0_-24px_60px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-blur-[28px] animate-auth-sheet-in"
          >
            <div className="flex flex-col items-center pb-1">
              <div
                {...countryDragHandleProps}
                role="button"
                tabIndex={-1}
                aria-label="Потяните вниз, чтобы закрыть"
                className="group flex w-full justify-center pt-2.5 pb-2 touch-none select-none cursor-grab active:cursor-grabbing"
              >
                <span className="h-[4px] w-10 rounded-full bg-white/30 transition-all duration-150 group-active:scale-x-110 group-active:bg-white/60" />
              </div>
              <div className="mt-0.5 flex w-full items-center justify-between px-4 pb-1">
                <span className="text-sm font-semibold text-[#F3F4F6]">
                  Выберите страну
                </span>
                <button
                  type="button"
                  onClick={() => setDropdownOpen(false)}
                  aria-label="Закрыть"
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.06] text-[#9CA3AF] hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            {renderCountryListBody(mobileSearchRef)}
          </div>
        </div>
      )}

      <BetaModal open={betaOpen} onClose={() => setBetaOpen(false)} />
    </div>
  );
};
