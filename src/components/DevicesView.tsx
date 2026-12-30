import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  Ban,
  Calendar,
  Check,
  ChevronLeft,
  Clock,
  Copy,
  Globe,
  Hand,
  Laptop,
  Loader2,
  MapPin,
  Minus,
  MonitorSmartphone,
  QrCode,
  RefreshCw,
  Smartphone,
  Tablet,
  Wifi,
  X,
} from 'lucide-react';
import {Api} from 'teleproto';
import type {ActiveSession} from '../types/telegram';
import {telegramService} from '../services/telegramClient';
import {hapticImpactLight, hapticSelection, pushBackHandler} from '../utils/native';
import {
  formatDateTimeWithPref,
  formatTimeWithPref,
  useShowTimeSeconds,
} from '../utils/timeFormat';

interface DevicesViewProps {
  initialSessions?: ActiveSession[] | null;
  onSessionsChange?: (sessions: ActiveSession[]) => void;
  onBack: () => void;
  onNotify?: (msg: string) => void;
}

type PlatformKind = 'ios' | 'android' | 'tablet' | 'desktop' | 'web';

function detectPlatformKind(session: ActiveSession): PlatformKind {
  const haystack = `${session.platform} ${session.deviceModel} ${session.appName}`.toLowerCase();
  if (haystack.includes('ipad') || haystack.includes('tablet') || haystack.includes('tab ')) {
    return 'tablet';
  }
  if (haystack.includes('iphone') || haystack.includes('ios')) {
    return 'ios';
  }
  if (
    haystack.includes('android') ||
    haystack.includes('luna') ||
    haystack.includes('pixel') ||
    haystack.includes('samsung') ||
    haystack.includes('xiaomi') ||
    haystack.includes('redmi') ||
    haystack.includes('poco') ||
    haystack.includes('oneplus') ||
    haystack.includes('huawei')
  ) {
    return 'android';
  }
  if (
    haystack.includes('web') ||
    haystack.includes('chrome') ||
    haystack.includes('firefox') ||
    haystack.includes('safari') ||
    haystack.includes('edge') ||
    haystack.includes('opera') ||
    haystack.includes('browser')
  ) {
    return 'web';
  }
  return 'desktop';
}

function getPlatformIcon(kind: PlatformKind, className = 'h-[20px] w-[20px]'): React.ReactNode {
  switch (kind) {
    case 'ios':
    case 'android':
      return <Smartphone className={className} strokeWidth={2} />;
    case 'tablet':
      return <Tablet className={className} strokeWidth={2} />;
    case 'web':
      return <Globe className={className} strokeWidth={2} />;
    case 'desktop':
    default:
      return <Laptop className={className} strokeWidth={2} />;
  }
}

function getPlatformBadgeClass(kind: PlatformKind): string {
  switch (kind) {
    case 'ios':
      return 'bg-[#1D8FF8] text-white';
    case 'android':
      return 'bg-[#34C759] text-white';
    case 'tablet':
      return 'bg-[#8E5AF7] text-white';
    case 'web':
      return 'bg-[#FF9F0A] text-white';
    case 'desktop':
    default:
      return 'bg-[#32ADE6] text-white';
  }
}

function formatLocationShort(session: ActiveSession): string {
  const parts = [session.region, session.country].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'Местоположение неизвестно';
}

function formatLocation(session: ActiveSession): string {
  const parts = [session.country, session.region].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'Местоположение неизвестно';
}

function formatShortDate(unixSeconds: number): string {
  if (!unixSeconds) return '';
  const d = new Date(unixSeconds * 1000);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(-2);
  return `${dd}.${mm}.${yy}`;
}

function formatLastActive(unixSeconds: number, showSeconds?: boolean): string {
  if (!unixSeconds) return 'недавно';
  const date = new Date(unixSeconds * 1000);
  const now = new Date();
  const timeStr = formatTimeWithPref(date, showSeconds, 'ru-RU');

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86400000);

  if (diffDays <= 0) {
    return `сегодня в ${timeStr}`;
  }
  if (diffDays === 1) {
    return 'вчера';
  }
  return formatShortDate(unixSeconds);
}

function formatFullDateTime(unixSeconds: number, showSeconds?: boolean): string {
  if (!unixSeconds) return 'Неизвестно';
  try {
    return formatDateTimeWithPref(
      unixSeconds,
      {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      },
      showSeconds,
      'ru-RU'
    );
  } catch {
    return 'Неизвестно';
  }
}

function sessionKey(session: ActiveSession, idx?: number): string {
  try {
    if (session.hash !== null && session.hash !== undefined) {
      return String(session.hash);
    }
  } catch {
    // ignore conversion error
  }
  return `${session.deviceModel}-${session.dateCreated}-${idx ?? 0}`;
}

function parseLoginTokenUrl(input: string): Uint8Array | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  let tokenB64 = '';
  try {
    if (trimmed.startsWith('tg://')) {
      const parsed = new URL(trimmed);
      tokenB64 = parsed.searchParams.get('token') ?? '';
    } else if (/token=/.test(trimmed)) {
      const match = trimmed.match(/token=([A-Za-z0-9\-_+=]+)/);
      tokenB64 = match?.[1] ?? '';
    } else {
      tokenB64 = trimmed;
    }
  } catch {
    const match = trimmed.match(/token=([A-Za-z0-9\-_+=]+)/);
    tokenB64 = match?.[1] ?? '';
  }
  if (!tokenB64) return null;
  try {
    const normalized = tokenB64.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (normalized.length % 4)) % 4;
    const binary = atob(normalized + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.length > 0 ? bytes : null;
  } catch {
    return null;
  }
}

const DevicesLaptopIllustration: React.FC = () => (
  <svg
    viewBox="0 0 180 124"
    fill="none"
    aria-hidden="true"
    className="h-[110px] w-[160px] select-none drop-shadow-[0_14px_24px_rgba(0,0,0,0.45)]"
  >
    {/* Outer lid bezel */}
    <rect x="29" y="8" width="122" height="78" rx="7" fill="#D5D7DC" />
    <rect x="32" y="11" width="116" height="72" rx="4.5" fill="#1E1F24" />
    {/* Screen background */}
    <rect x="36" y="15" width="108" height="64" rx="2" fill="#DCE9C9" />
    <linearGradient id="tgLaptopChatBg" x1="36" y1="15" x2="144" y2="79" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stopColor="#9ED49E" />
      <stop offset="50%" stopColor="#CBE4B6" />
      <stop offset="100%" stopColor="#7DC098" />
    </linearGradient>
    <rect x="36" y="15" width="108" height="64" rx="2" fill="url(#tgLaptopChatBg)" />
    {/* Left sidebar (chats list) */}
    <rect x="36" y="15" width="38" height="64" fill="#FFFFFF" />
    <rect x="74" y="15" width="1" height="64" fill="#E3E6EC" />
    {/* Sidebar chat rows */}
    {[
      {y: 20, color: '#8474F4'},
      {y: 31, color: '#55A6F8', selected: true},
      {y: 42, color: '#39C18A'},
      {y: 53, color: '#F59B42'},
      {y: 64, color: '#E85E7E'},
    ].map((row) => (
      <g key={row.y}>
        {row.selected && <rect x="36" y={row.y - 2} width="38" height="11" fill="#4BA3F2" />}
        <circle cx="43" cy={row.y + 3.5} r="3.6" fill={row.color} />
        <rect
          x="49"
          y={row.y + 1.2}
          width={row.selected ? 18 : 16}
          height="2.2"
          rx="1.1"
          fill={row.selected ? '#FFFFFF' : '#9AA4B2'}
        />
        <rect
          x="49"
          y={row.y + 4.8}
          width={row.selected ? 12 : 19}
          height="1.8"
          rx="0.9"
          fill={row.selected ? 'rgba(255,255,255,0.75)' : '#CFD5DF'}
        />
      </g>
    ))}
    {/* Chat top header bar */}
    <rect x="75" y="15" width="69" height="9" fill="#FFFFFF" fillOpacity="0.92" />
    <rect x="79" y="18.2" width="22" height="2.4" rx="1.2" fill="#6B7280" />
    {/* Message bubbles */}
    <rect x="80" y="28" width="38" height="9" rx="3" fill="#FFFFFF" />
    <rect x="83" y="31" width="26" height="1.8" rx="0.9" fill="#B5BDC9" />
    <rect x="83" y="34" width="16" height="1.6" rx="0.8" fill="#D5DBE5" />

    <rect x="103" y="40" width="36" height="10" rx="3" fill="#EFFDDE" />
    <rect x="106" y="43" width="28" height="1.8" rx="0.9" fill="#89B58C" />
    <rect x="106" y="46.2" width="20" height="1.6" rx="0.8" fill="#B2D0B4" />

    <rect x="80" y="53" width="44" height="8" rx="3" fill="#FFFFFF" />
    <rect x="83" y="56.2" width="32" height="1.8" rx="0.9" fill="#B5BDC9" />

    <rect x="107" y="63.5" width="32" height="7" rx="3" fill="#EFFDDE" />
    <rect x="110" y="66.2" width="22" height="1.8" rx="0.9" fill="#89B58C" />
    {/* Chat input bar */}
    <rect x="75" y="72.5" width="69" height="6.5" fill="#FFFFFF" fillOpacity="0.95" />
    <rect x="80" y="74.8" width="34" height="2" rx="1" fill="#D1D5DB" />
    <path d="M138 74L141.5 75.7L138 77.4V76.1L139.8 75.7L138 75.3V74Z" fill="#3B82F6" />

    {/* Camera dot */}
    <circle cx="90" cy="13" r="1.1" fill="#4B5563" />

    {/* Base / Keyboard deck (perspective trapezoid) */}
    <path d="M29 86H151L168 113H12L29 86Z" fill="url(#tgLaptopDeck)" />
    <linearGradient id="tgLaptopDeck" x1="90" y1="86" x2="90" y2="113" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stopColor="#E6E8ED" />
      <stop offset="100%" stopColor="#C9CDD6" />
    </linearGradient>
    {/* Front lip */}
    <path d="M12 113H168V116C168 117.7 166.7 119 165 119H15C13.3 119 12 117.7 12 116V113Z" fill="#9CA1AC" />
    <rect x="76" y="113" width="28" height="2.2" rx="1.1" fill="#7D828C" />
    {/* Keyboard well */}
    <path d="M35 89H145L152 103.5H28L35 89Z" fill="#2A2D34" opacity="0.16" />
    {/* Key rows */}
    {[
      {y: 89.5, h: 2.3, x0: 36, x1: 144, cols: 13},
      {y: 92.8, h: 2.5, x0: 34, x1: 146, cols: 13},
      {y: 96.3, h: 2.6, x0: 32, x1: 148, cols: 12},
      {y: 99.9, h: 2.8, x0: 30, x1: 150, cols: 10},
    ].map((kr, rowIdx) => {
      const span = kr.x1 - kr.x0;
      const gap = 1.6;
      const kw = (span - gap * (kr.cols - 1)) / kr.cols;
      return (
        <g key={rowIdx}>
          {Array.from({length: kr.cols}).map((_, i) => (
            <rect
              key={i}
              x={kr.x0 + i * (kw + gap)}
              y={kr.y}
              width={kw}
              height={kr.h}
              rx="0.6"
              fill="#2B2E36"
            />
          ))}
        </g>
      );
    })}
    {/* Trackpad */}
    <path d="M68 105H112L115 111.5H65L68 105Z" fill="#B5B9C3" />
  </svg>
);

export const DevicesView: React.FC<DevicesViewProps> = ({
  initialSessions = null,
  onSessionsChange,
  onBack,
  onNotify,
}) => {
  const showSeconds = useShowTimeSeconds();
  const [sessions, setSessions] = useState<ActiveSession[]>(initialSessions ?? []);
  const [loading, setLoading] = useState<boolean>(!initialSessions);
  const [refreshing, setRefreshing] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [selectedSession, setSelectedSession] = useState<ActiveSession | null>(null);
  const [terminatingKey, setTerminatingKey] = useState<string | null>(null);
  const [confirmAllOpen, setConfirmAllOpen] = useState(false);
  const [terminatingAll, setTerminatingAll] = useState(false);
  const [copiedIp, setCopiedIp] = useState(false);

  // QR link device modal
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [loginLinkInput, setLoginLinkInput] = useState('');
  const [linkingBusy, setLinkingBusy] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const loadSessions = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const list = await telegramService.getActiveSessions();
        setSessions(list);
        onSessionsChange?.(list);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onSessionsChange]
  );

  useEffect(() => {
    void loadSessions(Boolean(initialSessions && initialSessions.length > 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Register modals with global Android Back / Escape LIFO stack
  useEffect(() => {
    if (!selectedSession && !confirmAllOpen && !linkModalOpen) return;
    return pushBackHandler(() => {
      if (linkModalOpen) {
        if (!linkingBusy) setLinkModalOpen(false);
        return true;
      }
      if (confirmAllOpen) {
        if (!terminatingAll) setConfirmAllOpen(false);
        return true;
      }
      if (selectedSession) {
        if (!terminatingKey) setSelectedSession(null);
        return true;
      }
      return false;
    });
  }, [selectedSession, confirmAllOpen, linkModalOpen, linkingBusy, terminatingAll, terminatingKey]);

  const {currentSession, incompleteSessions, activeOtherSessions, allOtherCount} = useMemo(() => {
    const curr = sessions.find((s) => s.current) ?? null;
    const nonCurrent = sessions
      .filter((s) => !s.current)
      .sort((a, b) => (b.dateActive || b.dateCreated || 0) - (a.dateActive || a.dateCreated || 0));
    const incomplete = nonCurrent.filter((s) => s.passwordPending);
    const activeOthers = nonCurrent.filter((s) => !s.passwordPending);
    return {
      currentSession: curr,
      incompleteSessions: incomplete,
      activeOtherSessions: activeOthers,
      allOtherCount: nonCurrent.length,
    };
  }, [sessions]);

  const canEdit = allOtherCount > 0;

  useEffect(() => {
    if (!canEdit && editMode) {
      setEditMode(false);
    }
  }, [canEdit, editMode]);

  const handleTerminateOne = async (session: ActiveSession) => {
    const key = sessionKey(session);
    setTerminatingKey(key);
    try {
      await telegramService.terminateSessionStrict(session.hash);
      setSessions((prev) => {
        const next = prev.filter((item) => sessionKey(item) !== key);
        onSessionsChange?.(next);
        return next;
      });
      setSelectedSession(null);
      onNotify?.('Сеанс завершён');
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось завершить сеанс';
      if (msg.includes('уже завершён')) {
        setSessions((prev) => {
          const next = prev.filter((item) => sessionKey(item) !== key);
          onSessionsChange?.(next);
          return next;
        });
        setSelectedSession(null);
      }
      onNotify?.(msg);
    } finally {
      setTerminatingKey(null);
    }
  };

  const handleTerminateAllOthers = async () => {
    setTerminatingAll(true);
    try {
      await telegramService.terminateAllOtherSessionsStrict();
      setSessions((prev) => {
        const next = prev.filter((item) => item.current);
        onSessionsChange?.(next);
        return next;
      });
      setConfirmAllOpen(false);
      setEditMode(false);
      setSelectedSession((curr) => (curr && !curr.current ? null : curr));
      onNotify?.('Все остальные сеансы завершены');
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось завершить другие сеансы';
      onNotify?.(msg);
    } finally {
      setTerminatingAll(false);
    }
  };

  const handleAcceptLoginLink = async () => {
    const tokenBytes = parseLoginTokenUrl(loginLinkInput);
    if (!tokenBytes) {
      setLinkError('Вставьте корректную ссылку входа tg://login?token=…');
      return;
    }
    const client = telegramService.getRawClient();
    if (!client) {
      setLinkError('Нет подключения к Telegram');
      return;
    }
    setLinkingBusy(true);
    setLinkError(null);
    try {
      await client.invoke(
        new Api.auth.AcceptLoginToken({
          token: Buffer.from(tokenBytes),
        })
      );
      setLinkModalOpen(false);
      setLoginLinkInput('');
      onNotify?.('Устройство подключено');
      void loadSessions(true);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Не удалось подключить устройство';
      if (rawMsg.includes('AUTH_TOKEN_EXPIRED')) {
        setLinkError('Срок действия QR-кода истёк. Обновите его на другом устройстве.');
      } else if (rawMsg.includes('AUTH_TOKEN_INVALID')) {
        setLinkError('Недействительный токен QR-кода.');
      } else if (rawMsg.includes('AUTH_TOKEN_ALREADY_ACCEPTED')) {
        setLinkError('Этот QR-код уже был использован.');
      } else {
        setLinkError(rawMsg);
      }
    } finally {
      setLinkingBusy(false);
    }
  };

  const handleCopyIp = (ip: string) => {
    if (!ip) return;
    navigator.clipboard?.writeText(ip).catch(() => {});
    setCopiedIp(true);
    onNotify?.('IP-адрес скопирован');
    window.setTimeout(() => setCopiedIp(false), 1600);
  };

  const renderSessionRow = (session: ActiveSession, idx: number, showPendingDate = false) => {
    const kind = detectPlatformKind(session);
    const key = sessionKey(session, idx);
    const isBusy = terminatingKey === key;
    const loc = formatLocationShort(session);
    const timestamp = showPendingDate
      ? formatShortDate(session.dateCreated || session.dateActive)
      : formatLastActive(session.dateActive, showSeconds);

    return (
      <div
        key={key}
        className="flex items-center transition-colors hover:bg-white/[0.04]"
      >
        {editMode && !session.current && (
          <button
            type="button"
            disabled={isBusy}
            onClick={(e) => {
              e.stopPropagation();
              hapticImpactLight();
              void handleTerminateOne(session);
            }}
            aria-label={`Завершить ${session.deviceModel}`}
            className="ml-3.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#FF453A] text-white disabled:opacity-50 cursor-pointer"
          >
            {isBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Minus className="h-3.5 w-3.5" strokeWidth={2.8} />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            hapticSelection();
            setSelectedSession(session);
          }}
          className="flex min-w-0 flex-1 items-start gap-3.5 px-4 py-3 text-left cursor-pointer"
        >
          <span
            className={`mt-0.5 flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] ${getPlatformBadgeClass(
              kind
            )}`}
          >
            {getPlatformIcon(kind, 'h-[19px] w-[19px]')}
          </span>

          <div className="min-w-0 flex-1">
            <div className="truncate text-[16.5px] font-semibold leading-tight text-white">
              {session.deviceModel}
            </div>
            <div className="mt-0.5 truncate text-[14.5px] leading-snug text-white/90">
              {[session.appName, session.appVersion].filter(Boolean).join(' ')}
            </div>
            <div className="mt-0.5 truncate text-[13.5px] leading-snug text-[#8E8E93]">
              {loc}
              {timestamp ? ` • ${timestamp}` : ''}
            </div>
          </div>
        </button>
      </div>
    );
  };

  return (
    <aside className="flex h-full w-full flex-col bg-[#1C1C1E] text-white safe-pt safe-pl safe-pr animate-chat-enter">
      {/* Header — Telegram iOS Liquid Glass circular Back + centered title + pill Edit */}
      <div className="relative flex shrink-0 items-center justify-between px-4 pt-2 pb-2">
        <button
          type="button"
          onClick={() => {
            hapticSelection();
            onBack();
          }}
          aria-label="Назад в настройки"
          className="tap-bounce flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/[0.16] bg-white/[0.10] text-white backdrop-blur-2xl shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.28),0_8px_20px_rgba(0,0,0,0.3)] hover:bg-white/[0.16] cursor-pointer"
        >
          <ChevronLeft className="h-[22px] w-[22px] -ml-0.5" strokeWidth={2.2} />
        </button>

        <h1 className="pointer-events-none absolute inset-x-0 text-center text-[17px] font-semibold tracking-[-0.01em] text-white">
          Устройства
        </h1>

        {canEdit ? (
          <button
            type="button"
            onClick={() => {
              hapticSelection();
              setEditMode((v) => !v);
            }}
            className="tap-bounce flex h-10 shrink-0 items-center justify-center rounded-full border border-white/[0.16] bg-white/[0.10] px-4 text-[15px] font-medium text-white backdrop-blur-2xl shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.28),0_8px_20px_rgba(0,0,0,0.3)] hover:bg-white/[0.16] cursor-pointer"
          >
            {editMode ? 'Готово' : 'Изм.'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void loadSessions(true)}
            disabled={refreshing || loading}
            aria-label="Обновить список устройств"
            title="Обновить список устройств"
            className="tap-bounce flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/[0.16] bg-white/[0.10] text-white/90 backdrop-blur-2xl shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.28),0_8px_20px_rgba(0,0,0,0.3)] hover:bg-white/[0.16] disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        )}
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-4 pt-3 pb-[106px] tg-scroll">
        {/* Hero Illustration + Caption + Pill CTA */}
        <div className="flex flex-col items-center text-center">
          <div className="my-2">
            <DevicesLaptopIllustration />
          </div>

          <p className="mt-2 max-w-[270px] text-[14.5px] leading-[1.38] text-[#8E8E93]">
            Вы можете зайти в приложения{' '}
            <span className="text-[#E5E5EA]">Telegram для компьютера</span> или{' '}
            <span className="text-[#E5E5EA]">браузера</span> с помощью QR-кода.
          </p>

          <button
            type="button"
            onClick={() => {
              hapticSelection();
              setLinkError(null);
              setLoginLinkInput('');
              setLinkModalOpen(true);
            }}
            className="tap-bounce mt-5 flex h-[50px] w-full items-center justify-center gap-2 rounded-full bg-[#929498] px-5 text-[16.5px] font-semibold text-white shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.32),0_10px_24px_rgba(0,0,0,0.28)] transition-colors hover:bg-[#9FA1A5] active:scale-[0.985] cursor-pointer"
          >
            <QrCode className="h-[20px] w-[20px]" strokeWidth={2} />
            <span>Подключить устройство</span>
          </button>
        </div>

        {loading ? (
          <div className="mt-7 flex items-center justify-center gap-2.5 rounded-[22px] border border-white/[0.08] bg-[#262629] py-10 text-[13.5px] text-[#8E8E93]">
            <Loader2 className="h-4 w-4 animate-spin text-white/70" />
            <span>Загрузка устройств…</span>
          </div>
        ) : sessions.length === 0 ? (
          <div className="mt-7 flex flex-col items-center justify-center gap-3 rounded-[22px] border border-white/[0.08] bg-[#262629] px-4 py-9 text-center">
            <p className="text-[14px] text-[#8E8E93]">
              Не удалось загрузить список активных устройств
            </p>
            <button
              type="button"
              onClick={() => void loadSessions(true)}
              className="tap-bounce inline-flex h-9 items-center gap-1.5 rounded-full border border-white/[0.16] bg-white/[0.1] px-4 text-[13px] font-medium text-white cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Повторить</span>
            </button>
          </div>
        ) : (
          <div className="mt-7 space-y-6">
            {/* Block 1: ЭТО УСТРОЙСТВО */}
            {currentSession && (
              <section>
                <h2 className="mb-2 px-4 text-[12.5px] font-normal uppercase tracking-[0.02em] text-[#8E8E93]">
                  Это устройство
                </h2>

                <div className="overflow-hidden rounded-[24px] border border-white/[0.06] bg-[#262629]">
                  <button
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setSelectedSession(currentSession);
                    }}
                    className="flex w-full items-start gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-white/[0.04] cursor-pointer"
                  >
                    <span
                      className={`mt-0.5 flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] ${getPlatformBadgeClass(
                        detectPlatformKind(currentSession)
                      )}`}
                    >
                      {getPlatformIcon(detectPlatformKind(currentSession), 'h-[19px] w-[19px]')}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[16.5px] font-semibold leading-tight text-white">
                        {currentSession.deviceModel}
                      </div>
                      <div className="mt-0.5 truncate text-[14.5px] leading-snug text-white/90">
                        {[currentSession.appName, currentSession.appVersion]
                          .filter(Boolean)
                          .join(' ')}
                      </div>
                      <div className="mt-0.5 truncate text-[13.5px] leading-snug text-[#8E8E93]">
                        {formatLocationShort(currentSession)} • в сети
                      </div>
                    </div>
                  </button>

                  {allOtherCount > 0 && (
                    <div className="border-t border-white/[0.07]">
                      <button
                        type="button"
                        onClick={() => {
                          hapticSelection();
                          setConfirmAllOpen(true);
                        }}
                        className="flex min-h-[50px] w-full items-center gap-3.5 px-4 py-2.5 text-left text-[16.5px] font-normal text-[#FF5B52] transition-colors hover:bg-[#FF5B52]/10 active:bg-[#FF5B52]/15 cursor-pointer"
                      >
                        <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center">
                          <Hand className="h-[22px] w-[22px]" strokeWidth={1.9} />
                        </span>
                        <span className="truncate">Завершить другие сеансы</span>
                      </button>
                    </div>
                  )}
                </div>

                <p className="mt-2 px-4 text-[13px] leading-[1.35] text-[#8E8E93]">
                  Выйти на всех устройствах, кроме текущего.
                </p>
              </section>
            )}

            {/* Block 2: НЕЗАВЕРШЁННЫЕ ПОПЫТКИ ВХОДА */}
            {incompleteSessions.length > 0 && (
              <section>
                <h2 className="mb-2 px-4 text-[12.5px] font-normal uppercase tracking-[0.02em] text-[#8E8E93]">
                  Незавершённые попытки входа
                </h2>

                <div className="divide-y divide-white/[0.07] overflow-hidden rounded-[24px] border border-white/[0.06] bg-[#262629]">
                  {incompleteSessions.map((session, idx) =>
                    renderSessionRow(session, idx, true)
                  )}
                </div>
              </section>
            )}

            {/* Block 3: АКТИВНЫЕ СЕАНСЫ */}
            {activeOtherSessions.length > 0 && (
              <section>
                <h2 className="mb-2 px-4 text-[12.5px] font-normal uppercase tracking-[0.02em] text-[#8E8E93]">
                  Активные сеансы
                </h2>

                <div className="divide-y divide-white/[0.07] overflow-hidden rounded-[24px] border border-white/[0.06] bg-[#262629]">
                  {activeOtherSessions.map((session, idx) =>
                    renderSessionRow(session, idx, false)
                  )}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {/* Connect Device via QR Token Link Modal */}
      {linkModalOpen && (
        <div
          className="luna-ios-scrim fixed inset-0 z-[95] flex items-center justify-center p-4 animate-backdrop-in"
          onClick={() => {
            if (!linkingBusy) setLinkModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Подключить устройство"
            data-no-flow=""
            className="luna-ios-modal w-full max-w-[330px] animate-modal-in"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="luna-ios-modal-title">Подключить устройство</h3>
            <p className="luna-ios-modal-body">
              Отсканируйте QR-код на компьютере или в браузере и вставьте ссылку{' '}
              <span className="text-white/90">tg://login?token=…</span>
            </p>
            <div className="mt-3 px-1">
              <input
                type="text"
                value={loginLinkInput}
                onChange={(e) => {
                  setLoginLinkInput(e.target.value);
                  if (linkError) setLinkError(null);
                }}
                placeholder="tg://login?token=..."
                autoFocus
                className="w-full rounded-xl border border-white/[0.16] bg-white/[0.08] px-3 py-2.5 text-[14px] text-white placeholder-white/40 outline-none focus:border-white/[0.32]"
              />
              {linkError && (
                <p className="mt-2 text-center text-[12px] text-[#FF5B52]">{linkError}</p>
              )}
            </div>
            <div className="luna-ios-modal-actions mt-4">
              <button
                type="button"
                disabled={linkingBusy}
                onClick={() => setLinkModalOpen(false)}
                className="luna-ios-modal-btn"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={linkingBusy || !loginLinkInput.trim()}
                onClick={() => void handleAcceptLoginLink()}
                className="luna-ios-modal-btn luna-ios-modal-btn-primary"
              >
                {linkingBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <span>Подключить</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Terminate All Other Sessions — iOS Liquid Glass Alert */}
      {confirmAllOpen && (
        <div
          className="luna-ios-scrim fixed inset-0 z-[95] flex items-center justify-center p-4 animate-backdrop-in"
          onClick={() => {
            if (!terminatingAll) setConfirmAllOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-terminate-all-title"
            data-no-flow=""
            className="luna-ios-modal animate-modal-in"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="confirm-terminate-all-title" className="luna-ios-modal-title">
              Завершить другие сеансы?
            </h3>
            <p className="luna-ios-modal-body">
              Вы точно хотите выйти на всех остальных устройствах ({allOtherCount})?
            </p>
            <div className="luna-ios-modal-actions">
              <button
                type="button"
                disabled={terminatingAll}
                onClick={() => setConfirmAllOpen(false)}
                className="luna-ios-modal-btn"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={terminatingAll}
                onClick={() => void handleTerminateAllOthers()}
                className="luna-ios-modal-btn luna-ios-modal-btn-danger"
              >
                {terminatingAll ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <span>Завершить</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Session Details Modal */}
      {selectedSession && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm animate-backdrop-in"
          onClick={() => {
            if (!terminatingKey) setSelectedSession(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={selectedSession.deviceModel}
            className="w-full max-w-sm rounded-[28px] border border-white/[0.14] bg-[#222224]/95 p-5 shadow-[0_24px_60px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.18)] backdrop-blur-2xl animate-modal-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="h-9 w-9" />
              <div
                className={`flex h-16 w-16 items-center justify-center rounded-[18px] shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] ${getPlatformBadgeClass(
                  detectPlatformKind(selectedSession)
                )}`}
              >
                {getPlatformIcon(detectPlatformKind(selectedSession), 'h-8 w-8')}
              </div>
              <button
                type="button"
                disabled={Boolean(terminatingKey)}
                onClick={() => setSelectedSession(null)}
                aria-label="Закрыть"
                className="tap-bounce flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.08] text-white/85 disabled:opacity-50 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 text-center">
              <h4 className="break-words text-[18px] font-semibold text-white">
                {selectedSession.deviceModel}
              </h4>
              <p
                className={`mt-0.5 text-[12.5px] font-medium ${
                  selectedSession.current
                    ? 'text-[#34C759]'
                    : selectedSession.passwordPending
                      ? 'text-[#FF9F0A]'
                      : 'text-[#8E8E93]'
                }`}
              >
                {selectedSession.current
                  ? 'Текущий сеанс • в сети'
                  : selectedSession.passwordPending
                    ? 'Незавершённая попытка входа'
                    : `Был(а) в сети: ${formatLastActive(selectedSession.dateActive, showSeconds)}`}
              </p>
            </div>

            <div className="mt-4 overflow-hidden rounded-[20px] border border-white/[0.07] bg-white/[0.05] divide-y divide-white/[0.07] text-[13px]">
              <DetailRow
                icon={<MonitorSmartphone className="h-4 w-4" />}
                label="Приложение"
                value={
                  [selectedSession.appName, selectedSession.appVersion]
                    .filter(Boolean)
                    .join(' ') || 'Telegram'
                }
              />
              <DetailRow
                icon={getPlatformIcon(detectPlatformKind(selectedSession), 'h-4 w-4')}
                label="Система"
                value={
                  [selectedSession.platform, selectedSession.systemVersion]
                    .filter(Boolean)
                    .join(' ') || 'Не указана'
                }
              />

              <button
                type="button"
                onClick={() => handleCopyIp(selectedSession.ip)}
                className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-white/[0.05] cursor-pointer"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Wifi className="h-4 w-4 shrink-0 text-[#8E8E93]" />
                  <span className="min-w-0">
                    <span className="block text-[11px] text-[#8E8E93]">IP-адрес</span>
                    <span className="block truncate font-mono-num text-[13.5px] font-medium text-white">
                      {selectedSession.ip || 'Неизвестен'}
                    </span>
                  </span>
                </span>
                {selectedSession.ip &&
                  (copiedIp ? (
                    <Check className="h-3.5 w-3.5 shrink-0 text-[#34C759]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 shrink-0 text-[#8E8E93]" />
                  ))}
              </button>

              <DetailRow
                icon={<MapPin className="h-4 w-4" />}
                label="Местоположение"
                value={formatLocation(selectedSession)}
              />
              <DetailRow
                icon={<Calendar className="h-4 w-4" />}
                label="Первый вход"
                value={formatFullDateTime(selectedSession.dateCreated, showSeconds)}
              />
              <DetailRow
                icon={<Clock className="h-4 w-4" />}
                label="Последняя активность"
                value={
                  selectedSession.current
                    ? 'Сейчас в сети'
                    : formatFullDateTime(selectedSession.dateActive, showSeconds)
                }
              />
            </div>

            {selectedSession.current ? (
              <button
                type="button"
                onClick={() => setSelectedSession(null)}
                className="tap-bounce mt-4 flex h-12 w-full items-center justify-center rounded-full border border-white/[0.16] bg-white/[0.10] text-[15px] font-semibold text-white cursor-pointer"
              >
                Закрыть
              </button>
            ) : (
              <button
                type="button"
                disabled={terminatingKey === sessionKey(selectedSession)}
                onClick={() => void handleTerminateOne(selectedSession)}
                className="tap-bounce mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#FF453A] text-[15px] font-semibold text-white disabled:opacity-60 cursor-pointer"
              >
                {terminatingKey === sessionKey(selectedSession) ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <Ban className="h-4 w-4" />
                    <span>Завершить сеанс</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};

interface DetailRowProps {
  icon: React.ReactNode;
  label: string;
  value: string;
}

const DetailRow: React.FC<DetailRowProps> = ({icon, label, value}) => (
  <div className="flex items-center gap-2.5 px-3.5 py-2.5">
    <span className="shrink-0 text-[#8E8E93]">{icon}</span>
    <div className="min-w-0">
      <div className="text-[11px] text-[#8E8E93]">{label}</div>
      <div className="truncate text-[13.5px] font-medium text-white">{value}</div>
    </div>
  </div>
);
