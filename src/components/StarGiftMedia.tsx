import React, {useEffect, useRef, useState} from 'react';
import {Api} from 'teleproto';
import lottie, {type AnimationItem} from 'lottie-web';
import {inflate} from 'pako';
import {telegramService} from '../services/telegramClient';
import {getStarGiftStickerDoc} from '../services/starGiftDocRegistry';
import {enqueueWsDownload} from '../services/wsDownloadQueue';
import {renderLottieFrameToDataUrl} from '../utils/lottieSvg';

import {getMediaRecordFromCache, saveMediaToCache} from '../services/androidMediaCache';

// Bounded LRU caches keyed by Telegram sticker document ID / gift key
const MAX_GIFT_LOTTIE_CACHE = 48;
const MAX_GIFT_RASTER_CACHE = 220;

class BoundedLruMap<V> {
  private map = new Map<string, V>();

  constructor(
    private readonly maxEntries: number,
    private readonly onEvict?: (key: string, value: V) => void
  ) {}

  has(key: string): boolean {
    return this.map.has(key);
  }

  get(key: string): V | undefined {
    const val = this.map.get(key);
    if (val === undefined) return undefined;
    // Refresh recency
    this.map.delete(key);
    this.map.set(key, val);
    return val;
  }

  delete(key: string): void {
    this.map.delete(key);
  }

  set(key: string, value: V): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    }
    this.map.set(key, value);
    while (this.map.size > this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      const oldestVal = this.map.get(oldestKey);
      this.map.delete(oldestKey);
      if (oldestVal !== undefined) {
        this.onEvict?.(oldestKey, oldestVal);
      }
    }
  }
}

const giftLottieJsonCache = new BoundedLruMap<object>(MAX_GIFT_LOTTIE_CACHE);
const giftRasterBlobCache = new BoundedLruMap<{url: string; isVideo: boolean}>(
  MAX_GIFT_RASTER_CACHE,
  (_key, entry) => {
    if (entry.url.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(entry.url);
      } catch {
        // ignore
      }
    }
  }
);
const inFlightGiftStaticCache = new Map<string, Promise<string | null>>();
const inFlightGiftRasterCache = new Map<
  string,
  Promise<{url: string; isVideo: boolean} | null>
>();
const inFlightGiftTgsCache = new Map<string, Promise<object | null>>();

function toBytes(raw: unknown): Uint8Array | null {
  if (!raw) return null;
  if (raw instanceof Uint8Array) return raw;
  if (typeof ArrayBuffer !== 'undefined' && raw instanceof ArrayBuffer) {
    return new Uint8Array(raw);
  }
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(raw)) {
    return new Uint8Array(raw);
  }
  return null;
}

function toArrayBufferCopy(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function dataUrlToArrayBuffer(dataUrl: string): {buffer: ArrayBuffer; mime: string} | null {
  if (!dataUrl.startsWith('data:')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const meta = dataUrl.slice(5, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  const mime = meta.split(';')[0] || 'image/png';
  try {
    if (meta.includes(';base64')) {
      const bin = atob(payload);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {
        out[i] = bin.charCodeAt(i);
      }
      return {buffer: out.buffer, mime};
    }
    const decoded = decodeURIComponent(payload);
    const encoded = new TextEncoder().encode(decoded);
    return {buffer: toArrayBufferCopy(encoded), mime};
  } catch {
    return null;
  }
}

function looksLikeValidSvg(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 16) return false;
  const headLen = Math.min(bytes.byteLength, 256);
  let head = '';
  for (let i = 0; i < headLen; i += 1) {
    head += String.fromCharCode(bytes[i]);
  }
  const trimmed = head.trimStart().toLowerCase();
  return (
    trimmed.startsWith('<svg') ||
    (trimmed.startsWith('<?xml') && trimmed.includes('<svg'))
  );
}

/**
 * Strictly detects real image/video/SVG payloads via magic bytes.
 * Rejects gzipped .tgs, PhotoPathSize, PhotoStrippedSize, and corrupt blobs
 * so broken bytes can never poison IndexedDB or render blank squares.
 */
function detectMime(bytes: Uint8Array, declaredMime = ''): {mime: string; isVideo: boolean} | null {
  if (bytes.byteLength < 4) return null;
  // Gzipped Lottie (.tgs) cannot be rendered inside <img>
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return null;
  // JPEG
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return {mime: 'image/jpeg', isVideo: false};
  }
  // PNG
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return {mime: 'image/png', isVideo: false};
  }
  // WebP (RIFF....WEBP)
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return {mime: 'image/webp', isVideo: false};
  }
  // WebM (EBML header)
  if (
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return {mime: 'video/webm', isVideo: true};
  }
  // MP4 (ftyp box at offset 4)
  if (
    bytes.byteLength >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return {mime: 'video/mp4', isVideo: true};
  }
  // Standalone SVG snapshot generated from .tgs
  if (
    (declaredMime.toLowerCase().includes('svg') || bytes[0] === 0x3c) &&
    looksLikeValidSvg(bytes)
  ) {
    return {mime: 'image/svg+xml', isVideo: false};
  }
  return null;
}

async function readDiskGiftEntry(
  diskKey: string
): Promise<{url: string; isVideo: boolean} | null> {
  try {
    const rec = await getMediaRecordFromCache(diskKey);
    if (!rec || !rec.buffer || rec.buffer.byteLength === 0) return null;
    const bytes = new Uint8Array(rec.buffer);
    const verified = detectMime(bytes, rec.mimeType || '');
    // Automatically ignore previously poisoned/corrupt cache entries
    if (!verified) return null;
    const url = URL.createObjectURL(new Blob([rec.buffer], {type: verified.mime}));
    return {url, isVideo: verified.isVideo};
  } catch {
    return null;
  }
}

function getCandidateThumbIndices(doc: Api.Document): number[] {
  const thumbs = Array.isArray(doc.thumbs) ? doc.thumbs : [];
  const valid: number[] = [];
  for (let i = 0; i < thumbs.length; i += 1) {
    const t = thumbs[i] as {className?: string; type?: string} | undefined;
    if (!t) continue;
    // Skip PhotoPathSize / PhotoStrippedSize / VideoSize — only real raster sizes work safely
    if (
      t.className === 'PhotoSize' ||
      t.className === 'PhotoSizeProgressive' ||
      t.className === 'PhotoCachedSize'
    ) {
      valid.push(i);
    }
  }
  return valid;
}

function parseTgsBytes(bytes: Uint8Array): object | null {
  try {
    const inflatedBytes =
      bytes[0] === 0x1f && bytes[1] === 0x8b ? inflate(bytes) : bytes;
    const jsonStr =
      typeof inflatedBytes === 'string'
        ? inflatedBytes
        : new TextDecoder().decode(inflatedBytes);
    const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function hasVisibleSvgContent(dataUrl: string): boolean {
  if (!dataUrl.startsWith('data:image/svg+xml')) return false;
  const lower = dataUrl.toLowerCase();
  return (
    lower.includes('%3cpath') ||
    lower.includes('%3ccircle') ||
    lower.includes('%3crect') ||
    lower.includes('%3cellipse') ||
    lower.includes('%3cpolygon') ||
    lower.includes('%3cimage') ||
    lower.includes('%3cuse') ||
    lower.includes('<path') ||
    lower.includes('<circle')
  );
}

async function loadTgsAnimationData(
  doc: Api.Document,
  cacheKey: string
): Promise<object | null> {
  const ramHit = giftLottieJsonCache.get(cacheKey);
  if (ramHit) return ramHit;

  const inflight = inFlightGiftTgsCache.get(cacheKey);
  if (inflight) return inflight;

  const diskKey = `gift_tgs_${cacheKey}`;

  const task = (async (): Promise<object | null> => {
    // 1. Check persistent IndexedDB cache first
    try {
      const rec = await getMediaRecordFromCache(diskKey);
      if (rec?.buffer && rec.buffer.byteLength > 0) {
        const parsed = parseTgsBytes(new Uint8Array(rec.buffer));
        if (parsed) {
          giftLottieJsonCache.set(cacheKey, parsed);
          return parsed;
        }
      }
    } catch {
      // fall through to network download
    }

    // 2. Download from Telegram with 'high' priority (small interactive asset)
    const client = telegramService.getRawClient();
    if (!client) return null;
    try {
      const raw = await enqueueWsDownload(
        () =>
          client.downloadMedia(
            new Api.MessageMediaDocument({document: doc}),
            {}
          ),
        'high',
        18_000
      );
      const bytes = toBytes(raw);
      if (!bytes || bytes.byteLength === 0) return null;
      const parsed = parseTgsBytes(bytes);
      if (!parsed) return null;
      giftLottieJsonCache.set(cacheKey, parsed);
      void saveMediaToCache(
        diskKey,
        toArrayBufferCopy(bytes),
        'application/x-tgsticker',
        'stickers'
      );
      return parsed;
    } catch {
      return null;
    }
  })().finally(() => {
    inFlightGiftTgsCache.delete(cacheKey);
  });

  inFlightGiftTgsCache.set(cacheKey, task);
  return task;
}

let tgsSnapshotQueue: Promise<unknown> = Promise.resolve();

/**
 * Renders a single static frame of a Telegram .tgs gift into an offscreen SVG
 * snapshot and persists it in IndexedDB so repeat visits need zero CPU/network.
 */
async function renderTgsStaticSnapshot(
  doc: Api.Document,
  cacheKey: string
): Promise<string | null> {
  const staticKey = `${cacheKey}:static_svg`;
  const diskKey = `gift_snap_${cacheKey}`;
  const existingEntry = giftRasterBlobCache.get(staticKey);
  if (existingEntry) return existingEntry.url;

  const inflight = inFlightGiftStaticCache.get(staticKey);
  if (inflight) return inflight;

  const promise = (async (): Promise<string | null> => {
    // 1. Instant IndexedDB snapshot hit (validated before use)
    const diskEntry = await readDiskGiftEntry(diskKey);
    if (diskEntry) {
      giftRasterBlobCache.set(staticKey, diskEntry);
      return diskEntry.url;
    }

    const data = await loadTgsAnimationData(doc, cacheKey);
    if (!data || typeof document === 'undefined') return null;

    const runRender = () =>
      new Promise<string | null>((resolve) => {
        window.setTimeout(() => {
          const cachedAgain = giftRasterBlobCache.get(staticKey);
          if (cachedAgain) {
            resolve(cachedAgain.url);
            return;
          }
          const dataUrl = renderLottieFrameToDataUrl(data, {
            frame: 0,
            width: 256,
            height: 256,
          });
          if (dataUrl && hasVisibleSvgContent(dataUrl)) {
            const converted = dataUrlToArrayBuffer(dataUrl);
            if (converted && looksLikeValidSvg(new Uint8Array(converted.buffer))) {
              const blobUrl = URL.createObjectURL(
                new Blob([converted.buffer], {type: converted.mime})
              );
              giftRasterBlobCache.set(staticKey, {url: blobUrl, isVideo: false});
              void saveMediaToCache(diskKey, converted.buffer, converted.mime, 'stickers');
              resolve(blobUrl);
              return;
            }
            giftRasterBlobCache.set(staticKey, {url: dataUrl, isVideo: false});
            resolve(dataUrl);
            return;
          }
          resolve(null);
        }, 0);
      });

    try {
      const queued = tgsSnapshotQueue.then(runRender, runRender);
      tgsSnapshotQueue = queued.catch(() => null);
      return await queued;
    } finally {
      inFlightGiftStaticCache.delete(staticKey);
    }
  })();

  inFlightGiftStaticCache.set(staticKey, promise);
  return promise;
}

async function loadRasterGiftMedia(
  doc: Api.Document,
  cacheKey: string,
  preferFull: boolean
): Promise<{url: string; isVideo: boolean} | null> {
  const fullKey = preferFull ? `${cacheKey}:full` : `${cacheKey}:thumb`;
  const ramHit = giftRasterBlobCache.get(fullKey);
  if (ramHit) return ramHit;
  if (!preferFull) {
    const fullRam = giftRasterBlobCache.get(`${cacheKey}:full`);
    if (fullRam) return fullRam;
    const snapRam = giftRasterBlobCache.get(`${cacheKey}:static_svg`);
    if (snapRam) return snapRam;
  }
  const existingInFlight = inFlightGiftRasterCache.get(fullKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const diskFullKey = `gift_full_${cacheKey}`;
  const diskThumbKey = `gift_thumb_${cacheKey}`;
  const diskSnapKey = `gift_snap_${cacheKey}`;

  const task = (async (): Promise<{url: string; isVideo: boolean} | null> => {
    const docMime = doc.mimeType || 'image/webp';
    const isTgs = docMime === 'application/x-tgsticker';

    // 1. Check persistent IndexedDB cache (strictly validated against corrupt bytes)
    const keysToCheck = preferFull
      ? [{mem: `${cacheKey}:full`, disk: diskFullKey}]
      : [
          {mem: `${cacheKey}:thumb`, disk: diskThumbKey},
          {mem: `${cacheKey}:static_svg`, disk: diskSnapKey},
          {mem: `${cacheKey}:full`, disk: diskFullKey},
        ];
    for (const candidate of keysToCheck) {
      const diskEntry = await readDiskGiftEntry(candidate.disk);
      if (diskEntry) {
        giftRasterBlobCache.set(candidate.mem, diskEntry);
        return diskEntry;
      }
    }

    const client = telegramService.getRawClient();
    if (!client) return null;

    const media = new Api.MessageMediaDocument({document: doc});
    const thumbIndices = getCandidateThumbIndices(doc);

    // Try only real raster thumbnails (never blindly request {thumb: 1} if missing!)
    if ((!preferFull || isTgs) && thumbIndices.length > 0) {
      for (const thumbIdx of thumbIndices) {
        try {
          const rawThumb = await enqueueWsDownload(
            () => client.downloadMedia(media, {thumb: thumbIdx}),
            'high',
            15_000
          );
          const bytes = toBytes(rawThumb);
          if (bytes) {
            const mimeInfo = detectMime(bytes, '');
            if (mimeInfo && !mimeInfo.isVideo) {
              const copyBuf = toArrayBufferCopy(bytes);
              const entry = {
                url: URL.createObjectURL(new Blob([copyBuf], {type: mimeInfo.mime})),
                isVideo: false,
              };
              giftRasterBlobCache.set(`${cacheKey}:thumb`, entry);
              void saveMediaToCache(diskThumbKey, copyBuf, mimeInfo.mime, 'stickers');
              return entry;
            }
          }
        } catch {
          // try next valid thumb index
        }
      }
    }

    // For animated .tgs gifts, download the real .tgs and render a crisp static frame
    if (isTgs) {
      const snapUrl = await renderTgsStaticSnapshot(doc, cacheKey);
      if (snapUrl) {
        return {url: snapUrl, isVideo: false};
      }
      return null;
    }

    // For static WebP/PNG or WebM video gifts, download full document
    try {
      const rawFull = await enqueueWsDownload(
        () => client.downloadMedia(media, {}),
        'high',
        18_000
      );
      const bytes = toBytes(rawFull);
      if (bytes) {
        const mimeInfo = detectMime(bytes, docMime);
        if (mimeInfo) {
          const copyBuf = toArrayBufferCopy(bytes);
          const entry = {
            url: URL.createObjectURL(new Blob([copyBuf], {type: mimeInfo.mime})),
            isVideo: mimeInfo.isVideo,
          };
          giftRasterBlobCache.set(fullKey, entry);
          void saveMediaToCache(
            preferFull ? diskFullKey : diskThumbKey,
            copyBuf,
            mimeInfo.mime,
            'stickers'
          );
          return entry;
        }
      }
    } catch {
      // ignore
    }

    return null;
  })().finally(() => {
    inFlightGiftRasterCache.delete(fullKey);
  });

  inFlightGiftRasterCache.set(fullKey, task);
  return task;
}

interface StarGiftMediaProps {
  docKey?: string;
  imageUrl?: string;
  isVideoSticker?: boolean;
  isTgsSticker?: boolean;
  alt?: string;
  fallbackEmoji?: string;
  className?: string;
  animateTgs?: boolean;
}

/**
 * Renders an authentic Telegram Star Gift sticker:
 * - Static .webp / .png / frozen .tgs frame / frozen .webm frame by default
 * - Optional animated .tgs (Lottie via pako.inflate + lottie-web SVG renderer) when animateTgs=true
 * - Strictly validates cached & downloaded bytes and falls back cleanly to fallbackEmoji on failure.
 */
export const StarGiftMedia: React.FC<StarGiftMediaProps> = ({
  docKey,
  imageUrl,
  isVideoSticker = false,
  isTgsSticker = false,
  alt = '',
  fallbackEmoji,
  className = 'h-full w-full object-contain',
  animateTgs = false,
}) => {
  const doc = getStarGiftStickerDoc(docKey);
  const effectiveIsTgs =
    isTgsSticker || doc?.mimeType === 'application/x-tgsticker';
  const cacheKey = doc?.id?.toString() || docKey || '';

  const getCachedStatic = () => {
    if (imageUrl) return imageUrl;
    if (!cacheKey) return null;
    return (
      giftRasterBlobCache.get(`${cacheKey}:full`)?.url ??
      giftRasterBlobCache.get(`${cacheKey}:static_svg`)?.url ??
      giftRasterBlobCache.get(`${cacheKey}:thumb`)?.url ??
      null
    );
  };

  const lottieContainerRef = useRef<HTMLDivElement>(null);
  const animRef = useRef<AnimationItem | null>(null);
  const retriedOnErrorRef = useRef(false);
  const [lottieReady, setLottieReady] = useState(false);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(getCachedStatic);
  const [resolvedIsVideo, setResolvedIsVideo] = useState(isVideoSticker);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    retriedOnErrorRef.current = false;
    setLoadFailed(false);
    setResolvedUrl(getCachedStatic());
    setResolvedIsVideo(isVideoSticker);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageUrl, isVideoSticker, cacheKey]);

  // Animated .tgs rendering via lottie-web + pako (when explicitly enabled)
  useEffect(() => {
    if (!effectiveIsTgs || !animateTgs || !doc || !cacheKey) {
      setLottieReady(false);
      return;
    }

    let cancelled = false;
    setLottieReady(false);

    void loadTgsAnimationData(doc, cacheKey).then((data) => {
      if (cancelled || !data || !lottieContainerRef.current) return;
      try {
        animRef.current?.destroy();
        animRef.current = lottie.loadAnimation({
          container: lottieContainerRef.current,
          renderer: 'svg',
          loop: true,
          autoplay: true,
          animationData:
            typeof structuredClone === 'function'
              ? structuredClone(data)
              : JSON.parse(JSON.stringify(data)),
          rendererSettings: {
            preserveAspectRatio: 'xMidYMid meet',
          },
        });
        setLottieReady(true);
      } catch {
        setLottieReady(false);
      }
    });

    return () => {
      cancelled = true;
      animRef.current?.destroy();
      animRef.current = null;
    };
  }, [effectiveIsTgs, animateTgs, doc, cacheKey]);

  // Static raster/snapshot fetch from validated IndexedDB cache or Telegram
  // Runs even when animateTgs=true so selected gifts stay visible while Lottie loads or if it fails.
  useEffect(() => {
    if (resolvedUrl || lottieReady || !cacheKey) return;
    let cancelled = false;
    if (!doc) {
      const checkCandidates = async () => {
        const candidates = [
          {mem: `${cacheKey}:full`, disk: `gift_full_${cacheKey}`},
          {mem: `${cacheKey}:static_svg`, disk: `gift_snap_${cacheKey}`},
          {mem: `${cacheKey}:thumb`, disk: `gift_thumb_${cacheKey}`},
        ];
        for (const c of candidates) {
          const hit = await readDiskGiftEntry(c.disk);
          if (hit) {
            giftRasterBlobCache.set(c.mem, hit);
            if (!cancelled) {
              setResolvedUrl(hit.url);
              setResolvedIsVideo(hit.isVideo);
              setLoadFailed(false);
            }
            return;
          }
        }
        if (!cancelled) setLoadFailed(true);
      };
      void checkCandidates();
      return () => {
        cancelled = true;
      };
    }

    void loadRasterGiftMedia(doc, cacheKey, !effectiveIsTgs).then((res) => {
      if (cancelled) return;
      if (res) {
        setResolvedUrl(res.url);
        setResolvedIsVideo(res.isVideo);
        setLoadFailed(false);
      } else {
        setLoadFailed(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [resolvedUrl, lottieReady, doc, cacheKey, effectiveIsTgs]);

  const handleMediaError = () => {
    if (cacheKey) {
      giftRasterBlobCache.delete(`${cacheKey}:thumb`);
      giftRasterBlobCache.delete(`${cacheKey}:static_svg`);
      giftRasterBlobCache.delete(`${cacheKey}:full`);
    }
    setResolvedUrl(null);
    if (!retriedOnErrorRef.current && doc && effectiveIsTgs && cacheKey) {
      retriedOnErrorRef.current = true;
      void renderTgsStaticSnapshot(doc, cacheKey).then((snapUrl) => {
        if (snapUrl) {
          setResolvedUrl(snapUrl);
          setResolvedIsVideo(false);
          setLoadFailed(false);
        } else {
          setLoadFailed(true);
        }
      });
      return;
    }
    setLoadFailed(true);
  };

  const renderFallback = () => {
    const emoji = (fallbackEmoji || '').trim() || (alt && alt.length <= 4 ? alt : '');
    const pxMatch = /\b(?:h|w)-\[(\d+)px\]/.exec(className);
    const pxSize = pxMatch ? Number(pxMatch[1]) : null;
    const isTinyBadge =
      /\bh-(?:3|4|5|6)\b/.test(className) || (pxSize !== null && pxSize <= 28);
    const sizeCls =
      pxSize !== null && pxSize <= 20
        ? 'text-[12px]'
        : isTinyBadge
          ? 'text-[14px]'
          : 'text-[32px]';
    if (loadFailed) {
      return (
        <span
          aria-hidden="true"
          className={`flex items-center justify-center overflow-hidden ${sizeCls} leading-none select-none ${className}`}
        >
          {emoji || '🎁'}
        </span>
      );
    }
    return <span className={`block rounded-xl bg-white/[0.07] animate-pulse ${className}`} />;
  };

  if (effectiveIsTgs && animateTgs && doc) {
    return (
      <div className={`relative flex items-center justify-center ${className}`}>
        <div
          ref={lottieContainerRef}
          className={`h-full w-full ${lottieReady ? 'opacity-100' : 'opacity-0'} transition-opacity duration-200`}
        />
        {!lottieReady && resolvedUrl && !resolvedIsVideo && (
          <img
            src={resolvedUrl}
            alt={alt}
            draggable={false}
            onError={handleMediaError}
            className="absolute inset-0 h-full w-full object-contain"
          />
        )}
        {!lottieReady && !resolvedUrl && (
          <div className="absolute inset-0 flex items-center justify-center">
            {renderFallback()}
          </div>
        )}
      </div>
    );
  }

  if (resolvedUrl) {
    if (resolvedIsVideo) {
      return (
        <video
          src={resolvedUrl}
          autoPlay={animateTgs}
          loop={animateTgs}
          muted
          playsInline
          preload="metadata"
          onError={handleMediaError}
          onLoadedData={
            animateTgs
              ? undefined
              : (e) => {
                  try {
                    e.currentTarget.pause();
                    e.currentTarget.currentTime = 0;
                  } catch {
                    // ignore
                  }
                }
          }
          className={className}
        />
      );
    }
    return (
      <img
        src={resolvedUrl}
        alt={alt}
        draggable={false}
        onError={handleMediaError}
        className={className}
      />
    );
  }

  return renderFallback();
};
