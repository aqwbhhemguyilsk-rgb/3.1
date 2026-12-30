import React, {useEffect, useMemo, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  X,
} from 'lucide-react';
import {openExternalLink, pushBackHandler} from '../utils/native';

export interface LocationViewerData {
  lat: number;
  lng: number;
  title?: string;
  address?: string;
  isLive?: boolean;
}

interface LocationViewerModalProps {
  location: LocationViewerData | null;
  onClose: () => void;
  onNotify?: (text: string) => void;
}

export function buildOsmEmbedUrl(lat: number, lng: number, delta = 0.008): string {
  const minLng = lng - delta;
  const maxLng = lng + delta;
  const minLat = lat - delta * 0.72;
  const maxLat = lat + delta * 0.72;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${minLng.toFixed(6)}%2C${minLat.toFixed(6)}%2C${maxLng.toFixed(6)}%2C${maxLat.toFixed(6)}&layer=mapnik&marker=${lat.toFixed(6)}%2C${lng.toFixed(6)}`;
}

export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatDistanceLabel(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '';
  if (km < 1) {
    const meters = Math.max(1, Math.round(km * 1000));
    return `${meters} м от вас`;
  }
  if (km < 10) {
    return `${km.toFixed(1).replace('.', ',')} км от вас`;
  }
  return `${Math.round(km).toLocaleString('ru-RU')} км от вас`;
}

export const LocationViewerModal: React.FC<LocationViewerModalProps> = ({
  location,
  onClose,
  onNotify,
}) => {
  const [distanceKm, setDistanceKm] = useState<number | null>(null);
  const [distanceStatus, setDistanceStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!location) return;
    const removeBack = pushBackHandler(() => {
      onClose();
      return true;
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      removeBack();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [location, onClose]);

  useEffect(() => {
    if (!location) return;
    setDistanceKm(null);
    setCopied(false);

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setDistanceStatus('unavailable');
      return;
    }

    let cancelled = false;
    setDistanceStatus('loading');
    const fetchDist = () => {
      if (cancelled) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (cancelled) return;
          const km = calculateDistanceKm(
            pos.coords.latitude,
            pos.coords.longitude,
            location.lat,
            location.lng
          );
          setDistanceKm(km);
          setDistanceStatus('ready');
        },
        () => {
          if (cancelled) return;
          setDistanceStatus('unavailable');
        },
        {enableHighAccuracy: false, timeout: 10000, maximumAge: 60000}
      );
    };

    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      navigator.permissions
        .query({name: 'geolocation' as PermissionName})
        .then((res) => {
          if (cancelled) return;
          if (res.state === 'denied') {
            setDistanceStatus('unavailable');
          } else {
            fetchDist();
          }
        })
        .catch(() => {
          fetchDist();
        });
    } else {
      fetchDist();
    }

    return () => {
      cancelled = true;
    };
  }, [location]);

  const embedUrl = useMemo(() => {
    if (!location) return '';
    return buildOsmEmbedUrl(location.lat, location.lng);
  }, [location]);

  if (!location || typeof document === 'undefined') return null;

  const coordsText = `${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}`;
  const googleMapsUrl = `https://maps.google.com/?q=${location.lat},${location.lng}`;
  const heading = location.title
    ? location.title
    : location.isLive
      ? 'Трансляция геопозиции'
      : 'Геопозиция';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(coordsText);
      setCopied(true);
      onNotify?.('Координаты скопированы');
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      onNotify?.(coordsText);
    }
  };

  return ReactDOM.createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={heading}
      onClick={onClose}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/72 p-4 backdrop-blur-sm animate-backdrop-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-card relative flex w-full max-w-[420px] flex-col overflow-hidden rounded-[26px] border border-white/[0.14] bg-[rgba(12,12,16,0.92)] shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.12)] animate-modal-in"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.08] text-white">
              {location.isLive ? (
                <Navigation className="h-4.5 w-4.5" />
              ) : (
                <MapPin className="h-4.5 w-4.5" />
              )}
            </span>
            <div className="min-w-0">
              <div className="truncate text-[14.5px] font-semibold leading-tight text-white">
                {heading}
              </div>
              <div className="mt-0.5 truncate font-mono-num text-[11px] text-white/55">
                {location.address || coordsText}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/14 bg-white/[0.06] text-white/80 transition-colors hover:bg-white/[0.14] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Embedded Map Preview */}
        <div className="relative h-[270px] w-full overflow-hidden bg-[#0a0d14]">
          <iframe
            title="Карта геопозиции"
            src={embedUrl}
            className="h-full w-full border-0"
            loading="lazy"
            referrerPolicy="no-referrer"
          />
          {distanceStatus === 'ready' && distanceKm !== null && (
            <div className="pointer-events-none absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-[rgba(10,10,14,0.86)] px-3 py-1 text-[12px] font-medium text-white shadow-lg">
              <Navigation className="h-3.5 w-3.5 text-sky-300" />
              <span className="font-mono-num">{formatDistanceLabel(distanceKm)}</span>
            </div>
          )}
          {distanceStatus === 'loading' && (
            <div className="pointer-events-none absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full border border-white/16 bg-[rgba(10,10,14,0.84)] px-3 py-1 text-[11.5px] text-white/75 shadow-lg">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>Расчёт расстояния…</span>
            </div>
          )}
        </div>

        {/* Info & Actions */}
        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-white/[0.09] bg-white/[0.04] px-3 py-2">
            <div className="min-w-0">
              <div className="text-[11px] text-white/50">
                {distanceStatus === 'ready' && distanceKm !== null
                  ? 'Расстояние'
                  : 'Координаты'}
              </div>
              <div className="truncate font-mono-num text-[13px] font-medium text-white">
                {distanceStatus === 'ready' && distanceKm !== null
                  ? formatDistanceLabel(distanceKm)
                  : coordsText}
              </div>
              {distanceStatus === 'ready' && distanceKm !== null && (
                <div className="truncate font-mono-num text-[11px] text-white/50">
                  {coordsText}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleCopy}
              title="Скопировать координаты"
              aria-label="Скопировать координаты"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/[0.07] text-white/85 transition-colors hover:bg-white/[0.14] cursor-pointer"
            >
              {copied ? (
                <Check className="h-4 w-4 text-emerald-300" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => openExternalLink(googleMapsUrl)}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-white/25 bg-white/[0.92] px-4 text-[13.5px] font-semibold text-[#0a0d14] shadow-[0_6px_20px_rgba(255,255,255,0.18)] transition-transform hover:brightness-95 active:scale-[0.98] cursor-pointer"
          >
            <ExternalLink className="h-4 w-4" />
            <span>Посмотреть на картах</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
