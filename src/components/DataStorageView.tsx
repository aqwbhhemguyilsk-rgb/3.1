import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Film,
  Image as ImageIcon,
  ListMusic,
  Loader2,
  Lock,
  Megaphone,
  PieChart,
  Radio,
  RefreshCw,
  RotateCcw,
  Sparkles,
  User,
  Users,
  Wifi,
} from 'lucide-react';
import {
  CACHE_LIMIT_OPTIONS,
  KEEP_MEDIA_OPTIONS,
  clearStorageCache,
  formatBytes,
  getStorageStats,
  loadMediaCacheSettings,
  saveMediaCacheSettings,
  type KeepMediaPeriod,
  type MediaCacheSettings,
  type MediaCategory,
  type StorageDisplayCategory,
  type StorageStats,
} from '../services/androidMediaCache';
import {getPlaylistCacheStats} from '../services/playlistService';
import {telegramService} from '../services/telegramClient';
import {ToggleSwitch} from './ToggleSwitch';
import {
  formatNetworkSummary,
  loadExtendedDataStorageSettings,
  resetExtendedDataStorageSettings,
  saveExtendedDataStorageSettings,
  type ExtendedDataStorageSettings,
  type NetworkAutoDownloadProfile,
  type SaveToGallerySettings,
} from '../utils/autoDownloadSettings';
import {hapticImpactLight, hapticSelection, pushBackHandler} from '../utils/native';

interface DataStorageViewProps {
  onBack: () => void;
  onStatsChange?: (stats: StorageStats) => void;
  onNotify?: (msg: string) => void;
}

type SubView = 'main' | 'storage' | 'network' | 'mobile' | 'wifi';

const EMPTY_STATS: StorageStats = {
  totalBytes: 0,
  photosBytes: 0,
  videosBytes: 0,
  voiceBytes: 0,
  stickersBytes: 0,
  filesBytes: 0,
  otherBytes: 0,
  systemAndDbBytes: 0,
  counts: {
    photos: 0,
    videos: 0,
    voice: 0,
    stickers: 0,
    files: 0,
    other: 0,
  },
};

interface DonutSegment {
  id: string;
  label: string;
  bytes: number;
  pct: number;
  color: string;
}

interface SessionTrafficStats {
  totalBytes: number;
  imagesBytes: number;
  mediaBytes: number;
  appBytes: number;
  otherBytes: number;
  requestsCount: number;
}

function measureSessionTraffic(): SessionTrafficStats {
  const result: SessionTrafficStats = {
    totalBytes: 0,
    imagesBytes: 0,
    mediaBytes: 0,
    appBytes: 0,
    otherBytes: 0,
    requestsCount: 0,
  };
  if (typeof window === 'undefined' || !window.performance?.getEntriesByType) {
    return result;
  }
  try {
    const entries = window.performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    for (const entry of entries) {
      const size = Math.max(0, entry.transferSize || entry.encodedBodySize || 0);
      if (size <= 0) continue;
      result.totalBytes += size;
      result.requestsCount += 1;
      const type = entry.initiatorType || '';
      if (type === 'img' || type === 'css') {
        result.imagesBytes += size;
      } else if (type === 'audio' || type === 'video') {
        result.mediaBytes += size;
      } else if (type === 'script' || type === 'link') {
        result.appBytes += size;
      } else {
        result.otherBytes += size;
      }
    }
  } catch {
    // ignore unsupported Performance API errors
  }
  return result;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number): {x: number; y: number} {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeDonutArc(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number
): string {
  const clampedEnd = endAngle - startAngle >= 359.99 ? startAngle + 359.95 : endAngle;
  const p1 = polarToCartesian(cx, cy, outerR, startAngle);
  const p2 = polarToCartesian(cx, cy, outerR, clampedEnd);
  const p3 = polarToCartesian(cx, cy, innerR, clampedEnd);
  const p4 = polarToCartesian(cx, cy, innerR, startAngle);
  const largeArc = clampedEnd - startAngle > 180 ? 1 : 0;

  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function formatPctLabel(pct: number): string {
  if (pct <= 0) return '0%';
  if (pct >= 10) return `${pct.toFixed(1)}%`;
  return `${pct.toFixed(1)}%`;
}

const StorageDonutChart: React.FC<{
  segments: DonutSegment[];
  totalFormatted: string;
  loading: boolean;
}> = ({segments, totalFormatted, loading}) => {
  const cx = 112;
  const cy = 112;
  const outerR = 98;
  const innerR = 48;
  const labelR = (outerR + innerR) / 2;

  const nonZero = segments.filter((s) => s.bytes > 0);
  const sum = nonZero.reduce((acc, s) => acc + s.bytes, 0);

  let cursor = 0;
  const arcs = nonZero.map((seg) => {
    const sweep = sum > 0 ? (seg.bytes / sum) * 360 : 0;
    const start = cursor;
    const end = cursor + sweep;
    cursor = end;
    const mid = start + sweep / 2;
    const labelPos = polarToCartesian(cx, cy, labelR, mid);
    return {
      ...seg,
      start,
      end,
      sweep,
      labelPos,
      path: describeDonutArc(cx, cy, outerR, innerR, start, end),
    };
  });

  return (
    <div className="relative flex items-center justify-center py-2">
      <svg
        viewBox="0 0 224 224"
        className="h-[208px] w-[208px] select-none"
        aria-label={`Использовано ${totalFormatted}`}
      >
        {sum > 0 ? (
          arcs.map((arc) => (
            <g key={arc.id}>
              <path
                d={arc.path}
                fill={arc.color}
                stroke="#1C1C1E"
                strokeWidth={arcs.length > 1 ? 2.2 : 0}
                strokeLinejoin="round"
              />
              {arc.sweep >= 25 && (
                <text
                  x={arc.labelPos.x}
                  y={arc.labelPos.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#FFFFFF"
                  fontSize={arc.sweep >= 55 ? '13' : '11'}
                  fontWeight="700"
                >
                  {formatPctLabel(arc.pct)}
                </text>
              )}
            </g>
          ))
        ) : (
          <path
            d={describeDonutArc(cx, cy, outerR, innerR, 0, 359.95)}
            fill="#2C2C2E"
          />
        )}
        <circle cx={cx} cy={cy} r={innerR - 0.5} fill="#1C1C1E" />
      </svg>
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <span className="font-mono-num text-[21px] font-bold tracking-[-0.02em] text-white">
          {loading ? '…' : totalFormatted}
        </span>
      </div>
    </div>
  );
};

interface IconBadgeProps {
  colorClass: string;
  children: React.ReactNode;
}

const SettingsIconBadge: React.FC<IconBadgeProps> = ({colorClass, children}) => (
  <span
    className={`flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-[9px] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] ${colorClass}`}
  >
    {children}
  </span>
);

export const DataStorageView: React.FC<DataStorageViewProps> = ({
  onBack,
  onStatsChange,
  onNotify,
}) => {
  const [subView, setSubView] = useState<SubView>('main');
  const [stats, setStats] = useState<StorageStats>(EMPTY_STATS);
  const [playlistCache, setPlaylistCache] = useState<{
    bytes: number;
    count: number;
    trackCount: number;
    coverCount: number;
  }>({
    bytes: 0,
    count: 0,
    trackCount: 0,
    coverCount: 0,
  });
  const [storageEstimate, setStorageEstimate] = useState<{
    quota: number;
    usage: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [justCleared, setJustCleared] = useState(false);
  const [otherExpanded, setOtherExpanded] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [sessionTraffic, setSessionTraffic] = useState<SessionTrafficStats>(() =>
    measureSessionTraffic()
  );

  const [selected, setSelected] = useState<Record<Exclude<StorageDisplayCategory, 'stickers'>, boolean>>({
    photos: true,
    files: true,
    videos: true,
    voice: true,
  });
  const [extSettings, setExtSettings] = useState<ExtendedDataStorageSettings>(() =>
    loadExtendedDataStorageSettings()
  );
  const [cacheSettings, setCacheSettings] = useState<MediaCacheSettings>(() =>
    loadMediaCacheSettings()
  );

  const clearBannerTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (clearBannerTimerRef.current !== null) {
        window.clearTimeout(clearBannerTimerRef.current);
      }
    };
  }, []);

  // Register internal sub-views & reset dialog with Android Back / Escape LIFO stack
  useEffect(() => {
    if (subView === 'main' && !resetModalOpen) return;
    return pushBackHandler(() => {
      if (resetModalOpen) {
        setResetModalOpen(false);
        return true;
      }
      if (subView !== 'main') {
        setSubView('main');
        return true;
      }
      return false;
    });
  }, [subView, resetModalOpen]);

  const refreshStats = useCallback(async () => {
    setLoading(true);
    try {
      const runtimeExtras = telegramService.estimateRuntimeMediaCacheBytes();
      const [next, plStats, est] = await Promise.all([
        getStorageStats(runtimeExtras),
        getPlaylistCacheStats().catch(() => ({
          bytes: 0,
          count: 0,
          trackCount: 0,
          coverCount: 0,
        })),
        typeof navigator !== 'undefined' && navigator.storage?.estimate
          ? navigator.storage.estimate().catch(() => null)
          : Promise.resolve(null),
      ]);
      setStats(next);
      setPlaylistCache(plStats);
      if (est && typeof est.quota === 'number' && est.quota > 0) {
        setStorageEstimate({
          quota: est.quota,
          usage: typeof est.usage === 'number' ? est.usage : 0,
        });
      }
      setSessionTraffic(measureSessionTraffic());
      onStatsChange?.(next);
    } catch {
      setStats(EMPTY_STATS);
    } finally {
      setLoading(false);
    }
  }, [onStatsChange]);

  useEffect(() => {
    void refreshStats();
  }, [refreshStats]);

  const otherGroupBytes = stats.stickersBytes + playlistCache.bytes + stats.otherBytes;
  const displayTotalBytes =
    stats.photosBytes +
    stats.filesBytes +
    stats.videosBytes +
    stats.voiceBytes +
    otherGroupBytes;

  const pctOfTotal = (bytes: number) =>
    displayTotalBytes > 0 && bytes > 0 ? (bytes / displayTotalBytes) * 100 : 0;

  const storageRows = useMemo(
    () => [
      {
        id: 'photos' as const,
        label: 'Фото',
        bytes: stats.photosBytes,
        color: '#FF9F0A',
        pct: pctOfTotal(stats.photosBytes),
      },
      {
        id: 'files' as const,
        label: 'Файлы',
        bytes: stats.filesBytes,
        color: '#34C759',
        pct: pctOfTotal(stats.filesBytes),
      },
      {
        id: 'videos' as const,
        label: 'Видео',
        bytes: stats.videosBytes,
        color: '#1D8FF8',
        pct: pctOfTotal(stats.videosBytes),
      },
      {
        id: 'voice' as const,
        label: 'Музыка',
        bytes: stats.voiceBytes,
        color: '#FF2D55',
        pct: pctOfTotal(stats.voiceBytes),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stats.photosBytes, stats.filesBytes, stats.videosBytes, stats.voiceBytes, displayTotalBytes]
  );

  const donutSegments = useMemo<DonutSegment[]>(
    () => [
      ...storageRows.map((r) => ({
        id: r.id,
        label: r.label,
        bytes: r.bytes,
        pct: r.pct,
        color: r.color,
      })),
      {
        id: 'other',
        label: 'Прочее',
        bytes: otherGroupBytes,
        pct: pctOfTotal(otherGroupBytes),
        color: '#F59E0B',
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [storageRows, otherGroupBytes, displayTotalBytes]
  );

  const selectedIds = useMemo(() => {
    const ids: Array<Exclude<StorageDisplayCategory, 'stickers'>> = [];
    if (selected.photos) ids.push('photos');
    if (selected.files) ids.push('files');
    if (selected.videos) ids.push('videos');
    if (selected.voice) ids.push('voice');
    return ids;
  }, [selected]);

  const selectedBytes = useMemo(
    () =>
      storageRows.reduce((sum, r) => (selected[r.id] ? sum + r.bytes : sum), 0),
    [selected, storageRows]
  );

  const allSelected = selectedIds.length === 4;
  const canClear = !clearing && selectedIds.length > 0 && selectedBytes > 0;

  const deviceSharePct = useMemo(() => {
    if (!storageEstimate || storageEstimate.quota <= 0) return null;
    const bytes = Math.max(displayTotalBytes, storageEstimate.usage);
    if (bytes <= 0) return 0;
    return Math.min(100, Math.max(0.1, (bytes / storageEstimate.quota) * 100));
  }, [displayTotalBytes, storageEstimate]);

  const handleToggleGallery = (key: keyof SaveToGallerySettings) => {
    hapticSelection();
    setExtSettings((prev) => {
      const next: ExtendedDataStorageSettings = {
        ...prev,
        saveToGallery: {
          ...prev.saveToGallery,
          [key]: !prev.saveToGallery[key],
        },
      };
      saveExtendedDataStorageSettings(next);
      return next;
    });
  };

  const handleUpdateNetwork = (
    kind: 'mobile' | 'wifi',
    patch: Partial<NetworkAutoDownloadProfile>
  ) => {
    hapticSelection();
    setExtSettings((prev) => {
      const next: ExtendedDataStorageSettings = {
        ...prev,
        [kind]: {
          ...prev[kind],
          ...patch,
        },
      };
      saveExtendedDataStorageSettings(next);
      return next;
    });
  };

  const handleConfirmReset = () => {
    hapticImpactLight();
    const fresh = resetExtendedDataStorageSettings();
    setExtSettings(fresh);
    setResetModalOpen(false);
    onNotify?.('Настройки автозагрузки сброшены');
  };

  const handleSetCacheLimit = (maxBytes: number) => {
    hapticSelection();
    setCacheSettings((prev) => {
      const next = {...prev, maxBytes};
      saveMediaCacheSettings(next);
      return next;
    });
  };

  const handleSetKeepMedia = (keepMedia: KeepMediaPeriod) => {
    hapticSelection();
    setCacheSettings((prev) => {
      const next = {...prev, keepMedia};
      saveMediaCacheSettings(next);
      return next;
    });
  };

  const handleClearSelected = async () => {
    if (!canClear) return;
    hapticImpactLight();
    setClearing(true);
    setJustCleared(false);
    try {
      const targets: MediaCategory[] = [...selectedIds];
      await clearStorageCache(targets);
      telegramService.clearRuntimeMediaCaches(targets, {allowStickerDelete: false});
      await new Promise((resolve) => window.setTimeout(resolve, 280));
      await refreshStats();
      setJustCleared(true);
      if (clearBannerTimerRef.current !== null) {
        window.clearTimeout(clearBannerTimerRef.current);
      }
      clearBannerTimerRef.current = window.setTimeout(() => {
        setJustCleared(false);
        clearBannerTimerRef.current = null;
      }, 3000);
      onNotify?.('Кэш успешно очищен');
    } catch {
      onNotify?.('Не удалось очистить кэш');
    } finally {
      setClearing(false);
    }
  };

  const renderFloatingHeader = (
    title?: string,
    onHeaderBack?: () => void,
    rightAction?: React.ReactNode
  ) => (
    <div className="relative flex shrink-0 items-center justify-between px-4 pt-2 pb-2">
      <button
        type="button"
        onClick={() => {
          hapticSelection();
          if (onHeaderBack) {
            onHeaderBack();
          } else {
            onBack();
          }
        }}
        aria-label="Назад"
        className="tap-bounce flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/[0.16] bg-white/[0.10] text-white backdrop-blur-2xl shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.28),0_8px_20px_rgba(0,0,0,0.3)] hover:bg-white/[0.16] cursor-pointer"
      >
        <ChevronLeft className="h-[22px] w-[22px] -ml-0.5" strokeWidth={2.2} />
      </button>

      {title && (
        <h1 className="pointer-events-none absolute inset-x-0 text-center text-[17px] font-semibold tracking-[-0.01em] text-white">
          {title}
        </h1>
      )}

      <div className="flex h-10 w-10 shrink-0 items-center justify-end">
        {rightAction}
      </div>
    </div>
  );

  // ==================== SUB-VIEW: NETWORK USAGE ====================
  if (subView === 'network') {
    return (
      <aside className="flex h-full w-full flex-col bg-[#1C1C1E] text-white safe-pt safe-pl safe-pr animate-chat-enter">
        {renderFloatingHeader(
          'Использование трафика',
          () => setSubView('main'),
          <button
            type="button"
            onClick={() => {
              hapticSelection();
              setSessionTraffic(measureSessionTraffic());
            }}
            aria-label="Обновить"
            className="tap-bounce flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.16] bg-white/[0.10] text-white backdrop-blur-2xl shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.28),0_8px_20px_rgba(0,0,0,0.3)] hover:bg-white/[0.16] cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        )}

        <div className="flex-1 overflow-y-auto px-4 pt-3 pb-[106px] space-y-6 tg-scroll">
          <section>
            <h2 className="mb-2 px-4 text-[12.5px] uppercase tracking-[0.02em] text-[#8E8E93]">
              Текущая сессия
            </h2>
            <div className="divide-y divide-white/[0.07] overflow-hidden rounded-[24px] border border-white/[0.06] bg-[#262629]">
              <div className="flex items-center justify-between px-4 py-3.5">
                <span className="text-[16px] font-medium text-white">Всего передано</span>
                <span className="font-mono-num text-[15.5px] font-semibold text-white">
                  {formatBytes(sessionTraffic.totalBytes)}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-[15px] text-white/90">Медиа и аудио</span>
                <span className="font-mono-num text-[14.5px] text-[#8E8E93]">
                  {formatBytes(sessionTraffic.mediaBytes)}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-[15px] text-white/90">Изображения и стили</span>
                <span className="font-mono-num text-[14.5px] text-[#8E8E93]">
                  {formatBytes(sessionTraffic.imagesBytes)}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-[15px] text-white/90">Приложение</span>
                <span className="font-mono-num text-[14.5px] text-[#8E8E93]">
                  {formatBytes(sessionTraffic.appBytes)}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-[15px] text-white/90">Кэш на устройстве</span>
                <span className="font-mono-num text-[14.5px] text-[#8E8E93]">
                  {formatBytes(displayTotalBytes)}
                </span>
              </div>
            </div>
            <p className="mt-2 px-4 text-[13px] leading-[1.38] text-[#8E8E93]">
              Показаны реальные объёмы передачи данных текущей сессии ({sessionTraffic.requestsCount}{' '}
              запр.) и текущий размер локального кэша.
            </p>
          </section>
        </div>
      </aside>
    );
  }

  // ==================== SUB-VIEW: MOBILE / WI-FI AUTO-DOWNLOAD ====================
  if (subView === 'mobile' || subView === 'wifi') {
    const kind = subView;
    const profile = extSettings[kind];
    const title = kind === 'mobile' ? 'Через мобильную сеть' : 'Через Wi-Fi';
    const toggleRows: Array<{
      key: 'photos' | 'videos' | 'files' | 'stickers';
      label: string;
      colorClass: string;
      icon: React.ReactNode;
    }> = [
      {
        key: 'photos',
        label: 'Фото',
        colorClass: 'bg-[#FF9F0A]',
        icon: <ImageIcon className="h-[17px] w-[17px]" strokeWidth={2.1} />,
      },
      {
        key: 'videos',
        label: 'Видео',
        colorClass: 'bg-[#1D8FF8]',
        icon: <Film className="h-[17px] w-[17px]" strokeWidth={2.1} />,
      },
      {
        key: 'files',
        label: 'Файлы',
        colorClass: 'bg-[#34C759]',
        icon: <FileText className="h-[17px] w-[17px]" strokeWidth={2.1} />,
      },
      {
        key: 'stickers',
        label: 'Анимации и стикеры',
        colorClass: 'bg-[#BF5AF2]',
        icon: <Sparkles className="h-[17px] w-[17px]" strokeWidth={2.1} />,
      },
    ];

    return (
      <aside className="flex h-full w-full flex-col bg-[#1C1C1E] text-white safe-pt safe-pl safe-pr animate-chat-enter">
        {renderFloatingHeader(title, () => setSubView('main'))}

        <div className="flex-1 overflow-y-auto px-4 pt-3 pb-[106px] space-y-6 tg-scroll">
          <div className="overflow-hidden rounded-[24px] border border-white/[0.06] bg-[#262629]">
            <button
              type="button"
              onClick={() => handleUpdateNetwork(kind, {enabled: !profile.enabled})}
              className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer"
            >
              <span className="text-[16.5px] font-normal text-white">
                Автозагрузка медиа
              </span>
              <ToggleSwitch checked={profile.enabled} label="Автозагрузка медиа" />
            </button>
          </div>

          <section className={profile.enabled ? '' : 'opacity-45 pointer-events-none'}>
            <h2 className="mb-2 px-4 text-[12.5px] uppercase tracking-[0.02em] text-[#8E8E93]">
              Типы медиа
            </h2>
            <div className="divide-y divide-white/[0.07] overflow-hidden rounded-[24px] border border-white/[0.06] bg-[#262629]">
              {toggleRows.map((row) => (
                <button
                  key={row.key}
                  type="button"
                  onClick={() =>
                    handleUpdateNetwork(kind, {[row.key]: !profile[row.key]})
                  }
                  className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.04] cursor-pointer"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <SettingsIconBadge colorClass={row.colorClass}>
                      {row.icon}
                    </SettingsIconBadge>
                    <span className="truncate text-[16.5px] text-white">{row.label}</span>
                  </div>
                  <ToggleSwitch checked={profile[row.key]} label={row.label} />
                </button>
              ))}
            </div>
          </section>

          <section className={profile.enabled ? '' : 'opacity-45 pointer-events-none'}>
            <h2 className="mb-2 px-4 text-[12.5px] uppercase tracking-[0.02em] text-[#8E8E93]">
              Ограничения размера
            </h2>
            <div className="space-y-4 rounded-[24px] border border-white/[0.06] bg-[#262629] px-4 py-4">
              <div>
                <div className="mb-2 flex items-center justify-between text-[15px]">
                  <span className="text-white">Медиа</span>
                  <span className="font-mono-num text-[#8E8E93]">
                    {profile.mediaLimitMb} МБ
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={50}
                  step={1}
                  value={profile.mediaLimitMb}
                  onChange={(e) =>
                    handleUpdateNetwork(kind, {mediaLimitMb: Number(e.target.value)})
                  }
                  aria-label="Максимальный размер медиа"
                  className="ios-music-slider block w-full"
                  style={
                    {'--slider-progress': `${((profile.mediaLimitMb - 1) / 49) * 100}%`} as React.CSSProperties
                  }
                />
              </div>

              <div className="h-px bg-white/[0.07]" />

              <div>
                <div className="mb-2 flex items-center justify-between text-[15px]">
                  <span className="text-white">Файлы</span>
                  <span className="font-mono-num text-[#8E8E93]">
                    {profile.filesLimitMb} МБ
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={100}
                  step={1}
                  value={profile.filesLimitMb}
                  onChange={(e) =>
                    handleUpdateNetwork(kind, {filesLimitMb: Number(e.target.value)})
                  }
                  aria-label="Максимальный размер файлов"
                  className="ios-music-slider block w-full"
                  style={
                    {'--slider-progress': `${((profile.filesLimitMb - 1) / 99) * 100}%`} as React.CSSProperties
                  }
                />
              </div>
            </div>
          </section>
        </div>
      </aside>
    );
  }

  // ==================== SUB-VIEW: STORAGE USAGE (Screenshot 2) ====================
  if (subView === 'storage') {
    const totalFormatted = formatBytes(displayTotalBytes);
    const clearBtnLabel = allSelected
      ? `Очистить весь кэш ${formatBytes(selectedBytes)}`
      : `Очистить выбранное ${formatBytes(selectedBytes)}`;

    return (
      <aside className="flex h-full w-full flex-col bg-[#1C1C1E] text-white safe-pt safe-pl safe-pr animate-chat-enter">
        {renderFloatingHeader(
          undefined,
          () => setSubView('main'),
          <button
            type="button"
            disabled={loading || clearing}
            onClick={() => {
              hapticSelection();
              void refreshStats();
            }}
            aria-label="Обновить статистику"
            className="tap-bounce flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.16] bg-white/[0.10] text-white backdrop-blur-2xl shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.28),0_8px_20px_rgba(0,0,0,0.3)] hover:bg-white/[0.16] disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        )}

        <div className="flex-1 overflow-y-auto px-4 pt-1 pb-[106px] tg-scroll">
          {/* Donut Chart */}
          <StorageDonutChart
            segments={donutSegments}
            totalFormatted={totalFormatted}
            loading={loading}
          />

          {/* Centered Title + Device Free Space Bar */}
          <div className="mt-2 flex flex-col items-center text-center">
            <h1 className="text-[22px] font-bold tracking-[-0.02em] text-white">
              Использование памяти
            </h1>
            <p className="mt-1.5 max-w-[300px] text-[13.5px] leading-[1.35] text-[#8E8E93]">
              {deviceSharePct !== null
                ? `Luna занимает ${deviceSharePct.toFixed(1)}% свободного места на устройстве.`
                : 'Локальный кэш медиа и файлов на этом устройстве.'}
            </p>
            <div className="mt-3 h-[4px] w-[230px] overflow-hidden rounded-full bg-white/[0.12]">
              <div
                className="h-full rounded-full bg-white/85 transition-all duration-500"
                style={{
                  width: `${
                    deviceSharePct !== null
                      ? Math.max(2, Math.min(100, deviceSharePct))
                      : displayTotalBytes > 0
                        ? 8
                        : 0
                  }%`,
                }}
              />
            </div>
          </div>

          {justCleared && (
            <div className="mt-4 flex items-center justify-center gap-2 rounded-2xl border border-emerald-400/25 bg-emerald-500/12 px-3 py-2 text-[13px] font-medium text-emerald-300 animate-modal-in">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Кэш успешно очищен</span>
            </div>
          )}

          {/* Main Category Card + Silver Clear Pill CTA */}
          <section className="mt-5">
            <div className="overflow-hidden rounded-[24px] border border-white/[0.06] bg-[#262629]">
              <div className="divide-y divide-white/[0.07]">
                {storageRows.map((row) => {
                  const checked = selected[row.id];
                  return (
                    <button
                      key={row.id}
                      type="button"
                      disabled={clearing}
                      onClick={() => {
                        hapticSelection();
                        setSelected((prev) => ({...prev, [row.id]: !prev[row.id]}));
                      }}
                      className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.04] disabled:opacity-60 cursor-pointer"
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        <span
                          className={`flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full transition-transform ${
                            checked ? 'scale-100 text-white' : 'border border-white/25 bg-transparent scale-95'
                          }`}
                          style={checked ? {backgroundColor: row.color} : undefined}
                        >
                          <Check
                            className={`h-3.5 w-3.5 transition-opacity ${
                              checked ? 'opacity-100' : 'opacity-0'
                            }`}
                            strokeWidth={3}
                          />
                        </span>
                        <span className="truncate text-[16.5px] font-normal text-white">
                          {row.label}
                        </span>
                        <span className="shrink-0 font-mono-num text-[14.5px] text-[#8E8E93]">
                          {formatPctLabel(row.pct)}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono-num text-[15px] text-[#8E8E93]">
                        {loading ? '…' : formatBytes(row.bytes)}
                      </span>
                    </button>
                  );
                })}

                {/* Expandable Protected "Прочее" Row */}
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setOtherExpanded((v) => !v);
                    }}
                    className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.04] cursor-pointer"
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <span className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full bg-[#F59E0B] text-white">
                        <Lock className="h-3 w-3" strokeWidth={2.5} />
                      </span>
                      <span className="truncate text-[16.5px] font-normal text-white">
                        Прочее
                      </span>
                      <span className="shrink-0 font-mono-num text-[14.5px] text-[#8E8E93]">
                        {formatPctLabel(pctOfTotal(otherGroupBytes))}
                      </span>
                    </div>
                    <span className="flex shrink-0 items-center gap-1.5 font-mono-num text-[15px] text-[#8E8E93]">
                      <span>{loading ? '…' : formatBytes(otherGroupBytes)}</span>
                      <ChevronDown
                        className={`h-4 w-4 transition-transform ${
                          otherExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </span>
                  </button>

                  {otherExpanded && (
                    <div className="space-y-2 border-t border-white/[0.06] bg-black/15 px-4 py-3 text-[13.5px]">
                      <div className="flex items-center justify-between gap-2 text-[#C7C7CC]">
                        <span className="flex items-center gap-2 truncate">
                          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
                          <span className="truncate">Стикеры и анимации (защищено)</span>
                        </span>
                        <span className="shrink-0 font-mono-num text-[#8E8E93]">
                          {formatBytes(stats.stickersBytes)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[#C7C7CC]">
                        <span className="flex items-center gap-2 truncate">
                          <ListMusic className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
                          <span className="truncate">
                            Плейлист и обложки ({playlistCache.trackCount}/70)
                          </span>
                        </span>
                        <span className="shrink-0 font-mono-num text-[#8E8E93]">
                          {formatBytes(playlistCache.bytes)}
                        </span>
                      </div>
                      {stats.otherBytes > 0 && (
                        <div className="flex items-center justify-between gap-2 text-[#C7C7CC]">
                          <span className="truncate">Прочий кэш</span>
                          <span className="shrink-0 font-mono-num text-[#8E8E93]">
                            {formatBytes(stats.otherBytes)}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Silver Pill CTA Button inside card */}
              <div className="px-3.5 pb-3.5 pt-2">
                <button
                  type="button"
                  disabled={!canClear}
                  onClick={() => void handleClearSelected()}
                  className={`tap-bounce flex h-[50px] w-full items-center justify-center gap-2 rounded-full px-4 text-[16.5px] font-semibold transition-colors ${
                    canClear
                      ? 'bg-[#929498] text-white shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.3),0_10px_24px_rgba(0,0,0,0.28)] hover:bg-[#9FA1A5] cursor-pointer'
                      : 'bg-white/[0.08] text-[#6E6E73] cursor-not-allowed'
                  }`}
                >
                  {clearing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Очистка…</span>
                    </>
                  ) : (
                    <span className="truncate">{clearBtnLabel}</span>
                  )}
                </button>
              </div>
            </div>

            <p className="mt-2 px-4 text-[13px] leading-[1.38] text-[#8E8E93]">
              Все медиа останутся в облаке Telegram, при необходимости Вы сможете загрузить их снова.
            </p>
          </section>

          {/* Auto-remove cached media section */}
          <section className="mt-6">
            <h2 className="mb-2 px-4 text-[12.5px] uppercase tracking-[0.02em] text-[#8E8E93]">
              Автоудаление закэшированных медиа
            </h2>

            <div className="space-y-4 rounded-[24px] border border-white/[0.06] bg-[#262629] px-4 py-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-[15px]">
                  <span className="text-white">Хранить медиа</span>
                  <span className="text-[14px] text-[#8E8E93]">
                    {KEEP_MEDIA_OPTIONS.find((o) => o.value === cacheSettings.keepMedia)?.label ??
                      'Всегда'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {KEEP_MEDIA_OPTIONS.map((opt) => {
                    const active = cacheSettings.keepMedia === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => handleSetKeepMedia(opt.value)}
                        className={`rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-white text-[#1C1C1E]'
                            : 'bg-white/[0.08] text-[#C7C7CC] hover:bg-white/[0.14]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="h-px bg-white/[0.07]" />

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-[15px]">
                  <span className="text-white">Максимальный размер кэша</span>
                  <span className="text-[14px] text-[#8E8E93]">
                    {CACHE_LIMIT_OPTIONS.find((o) => o.value === cacheSettings.maxBytes)?.label ??
                      'Без ограничений'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {CACHE_LIMIT_OPTIONS.map((opt) => {
                    const active = cacheSettings.maxBytes === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => handleSetCacheLimit(opt.value)}
                        className={`rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-white text-[#1C1C1E]'
                            : 'bg-white/[0.08] text-[#C7C7CC] hover:bg-white/[0.14]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>
        </div>
      </aside>
    );
  }

  // ==================== MAIN VIEW: ДАННЫЕ И ПАМЯТЬ (Screenshot 1) ====================
  return (
    <aside className="flex h-full w-full flex-col bg-[#1C1C1E] text-white safe-pt safe-pl safe-pr animate-chat-enter">
      {renderFloatingHeader('Данные и память')}

      <div className="flex-1 overflow-y-auto px-4 pt-2 pb-[106px] space-y-6 tg-scroll">
        {/* Card 1: Storage & Network usage */}
        <div className="divide-y divide-white/[0.07] overflow-hidden rounded-[24px] border border-white/[0.06] bg-[#262629]">
          <button
            type="button"
            onClick={() => {
              hapticSelection();
              setSubView('storage');
            }}
            className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.04] cursor-pointer"
          >
            <div className="flex min-w-0 items-center gap-3.5">
              <SettingsIconBadge colorClass="bg-[#FF9F0A]">
                <PieChart className="h-[18px] w-[18px] fill-current" strokeWidth={1.8} />
              </SettingsIconBadge>
              <span className="truncate text-[16.5px] font-normal text-white">
                Использование памяти
              </span>
            </div>
            <ChevronRight className="h-[18px] w-[18px] shrink-0 text-[#636366]" strokeWidth={2.2} />
          </button>

          <button
            type="button"
            onClick={() => {
              hapticSelection();
              setSessionTraffic(measureSessionTraffic());
              setSubView('network');
            }}
            className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.04] cursor-pointer"
          >
            <div className="flex min-w-0 items-center gap-3.5">
              <SettingsIconBadge colorClass="bg-[#BF5AF2]">
                <BarChart3 className="h-[18px] w-[18px]" strokeWidth={2.3} />
              </SettingsIconBadge>
              <span className="truncate text-[16.5px] font-normal text-white">
                Использование трафика
              </span>
            </div>
            <ChevronRight className="h-[18px] w-[18px] shrink-0 text-[#636366]" strokeWidth={2.2} />
          </button>
        </div>

        {/* Section: АВТОЗАГРУЗКА МЕДИА */}
        <section>
          <h2 className="mb-2 px-4 text-[12.5px] font-normal uppercase tracking-[0.02em] text-[#8E8E93]">
            Автозагрузка медиа
          </h2>

          <div className="divide-y divide-white/[0.07] overflow-hidden rounded-[24px] border border-white/[0.06] bg-[#262629]">
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setSubView('mobile');
              }}
              className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.04] cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <SettingsIconBadge colorClass="bg-[#34C759]">
                  <Radio className="h-[18px] w-[18px]" strokeWidth={2.2} />
                </SettingsIconBadge>
                <div className="min-w-0">
                  <div className="truncate text-[16.5px] font-normal leading-tight text-white">
                    Через мобильную сеть
                  </div>
                  <div className="mt-0.5 truncate text-[13.5px] leading-snug text-[#8E8E93]">
                    {formatNetworkSummary(extSettings.mobile)}
                  </div>
                </div>
              </div>
              <ChevronRight className="h-[18px] w-[18px] shrink-0 text-[#636366]" strokeWidth={2.2} />
            </button>

            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setSubView('wifi');
              }}
              className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.04] cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <SettingsIconBadge colorClass="bg-[#1D8FF8]">
                  <Wifi className="h-[18px] w-[18px]" strokeWidth={2.3} />
                </SettingsIconBadge>
                <div className="min-w-0">
                  <div className="truncate text-[16.5px] font-normal leading-tight text-white">
                    Через Wi-Fi
                  </div>
                  <div className="mt-0.5 truncate text-[13.5px] leading-snug text-[#8E8E93]">
                    {formatNetworkSummary(extSettings.wifi)}
                  </div>
                </div>
              </div>
              <ChevronRight className="h-[18px] w-[18px] shrink-0 text-[#636366]" strokeWidth={2.2} />
            </button>

            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setResetModalOpen(true);
              }}
              className="flex min-h-[54px] w-full items-center gap-3.5 px-4 py-2.5 text-left text-[16.5px] font-normal text-[#98989D] transition-colors hover:bg-white/[0.04] hover:text-white cursor-pointer"
            >
              <span className="flex h-[32px] w-[32px] shrink-0 items-center justify-center">
                <RotateCcw className="h-[20px] w-[20px]" strokeWidth={1.9} />
              </span>
              <span className="truncate">Сбросить настройки</span>
            </button>
          </div>
        </section>

        {/* Section: СОХРАНЕНИЕ В ГАЛЕРЕЮ */}
        <section>
          <h2 className="mb-2 px-4 text-[12.5px] font-normal uppercase tracking-[0.02em] text-[#8E8E93]">
            Сохранение в галерею
          </h2>

          <div className="divide-y divide-white/[0.07] overflow-hidden rounded-[24px] border border-white/[0.06] bg-[#262629]">
            <button
              type="button"
              onClick={() => handleToggleGallery('privateChats')}
              className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.04] cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <SettingsIconBadge colorClass="bg-[#1D8FF8]">
                  <User className="h-[18px] w-[18px] fill-current" strokeWidth={1.6} />
                </SettingsIconBadge>
                <span className="truncate text-[16.5px] font-normal text-white">
                  Личные чаты
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5 text-[15.5px] text-[#8E8E93]">
                <span>{extSettings.saveToGallery.privateChats ? 'Да' : 'Нет'}</span>
                <ChevronRight className="h-[18px] w-[18px] text-[#636366]" strokeWidth={2.2} />
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleToggleGallery('groups')}
              className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.04] cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <SettingsIconBadge colorClass="bg-[#34C759]">
                  <Users className="h-[18px] w-[18px] fill-current" strokeWidth={1.6} />
                </SettingsIconBadge>
                <span className="truncate text-[16.5px] font-normal text-white">
                  Группы
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5 text-[15.5px] text-[#8E8E93]">
                <span>{extSettings.saveToGallery.groups ? 'Да' : 'Нет'}</span>
                <ChevronRight className="h-[18px] w-[18px] text-[#636366]" strokeWidth={2.2} />
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleToggleGallery('channels')}
              className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.04] cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <SettingsIconBadge colorClass="bg-[#FF9F0A]">
                  <Megaphone className="h-[18px] w-[18px] fill-current" strokeWidth={1.6} />
                </SettingsIconBadge>
                <span className="truncate text-[16.5px] font-normal text-white">
                  Каналы
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5 text-[15.5px] text-[#8E8E93]">
                <span>{extSettings.saveToGallery.channels ? 'Да' : 'Нет'}</span>
                <ChevronRight className="h-[18px] w-[18px] text-[#636366]" strokeWidth={2.2} />
              </div>
            </button>
          </div>

          <p className="mt-2 px-4 text-[13px] leading-[1.38] text-[#8E8E93]">
            Автоматическое сохранение всех новых фотографий и видео из этих чатов в приложение «Фото».
          </p>
        </section>
      </div>

      {/* Confirm Reset Auto-Download Settings Modal */}
      {resetModalOpen && (
        <div
          className="luna-ios-scrim fixed inset-0 z-[95] flex items-center justify-center p-4 animate-backdrop-in"
          onClick={() => setResetModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-data-settings-title"
            data-no-flow=""
            className="luna-ios-modal animate-modal-in"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="reset-data-settings-title" className="luna-ios-modal-title">
              Сбросить настройки?
            </h3>
            <p className="luna-ios-modal-body">
              Настройки автозагрузки медиа и сохранения в галерею вернутся к значениям по умолчанию.
            </p>
            <div className="luna-ios-modal-actions">
              <button
                type="button"
                onClick={() => setResetModalOpen(false)}
                className="luna-ios-modal-btn"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleConfirmReset}
                className="luna-ios-modal-btn luna-ios-modal-btn-danger"
              >
                Сбросить
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
