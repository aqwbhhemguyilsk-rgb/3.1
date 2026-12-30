import {Buffer} from 'buffer';
import {inflate, ungzip} from 'pako';
import lottie, {type AnimationItem} from 'lottie-web';
import {Api} from 'teleproto';
import {telegramService} from './telegramClient';
import {enqueueWsDownload} from './wsDownloadQueue';
import {serializeLottieSvgToDataUrl} from '../utils/lottieSvg';

export const DICE_EMOTICONS = ['🎲', '🎯', '🏀', '⚽', '🎳', '🎰'] as const;
export type DiceEmoticon = (typeof DICE_EMOTICONS)[number];

const DICE_SET_NORMALIZED = new Set<string>(DICE_EMOTICONS);

/**
 * Checks whether a message text consists strictly of a single Telegram dice/game
 * emoji (no extra spaces, letters, or other emojis). Allows optional variation
 * selector U+FE0F attached to the emoji itself.
 */
export function normalizeDiceEmoji(raw: string): DiceEmoticon | null {
  if (!raw) return null;
  const cleaned = raw.replace(/\uFE0F/g, '');
  if (DICE_SET_NORMALIZED.has(cleaned)) {
    return cleaned as DiceEmoticon;
  }
  return null;
}

export function isDiceEmoji(raw: string): boolean {
  return normalizeDiceEmoji(raw) !== null;
}

/**
 * Decodes Telegram slot machine (`🎰`) value (1..64) into its three reel symbols.
 * Telegram packs 2 bits per reel in (value - 1):
 *   0 -> BAR, 1 -> 🍇, 2 -> 🍋, 3 -> 7️⃣
 */
const SLOT_REEL_SYMBOLS = ['BAR', '🍇', '🍋', '7'] as const;
export type SlotReelSymbol = (typeof SLOT_REEL_SYMBOLS)[number];

export function decodeSlotMachineReels(
  value: number
): [SlotReelSymbol, SlotReelSymbol, SlotReelSymbol] | null {
  if (!Number.isInteger(value) || value < 1 || value > 64) return null;
  const bits = value - 1;
  return [
    SLOT_REEL_SYMBOLS[bits & 3],
    SLOT_REEL_SYMBOLS[(bits >> 2) & 3],
    SLOT_REEL_SYMBOLS[(bits >> 4) & 3],
  ];
}

export function getDiceOutcomeLabel(emoticon: string, value: number): string {
  const norm = normalizeDiceEmoji(emoticon) ?? '🎲';
  if (value <= 0) {
    return 'Бросаем…';
  }
  switch (norm) {
    case '🎲':
      return `Выпало: ${value}`;
    case '🎯':
      if (value === 6) return 'В яблочко!';
      if (value === 1) return 'Мимо мишени';
      return `Попадание: ${value} из 6`;
    case '🏀':
      if (value >= 4) return 'Точный бросок!';
      return 'Промах';
    case '⚽':
      if (value >= 3) return 'Гол!';
      return 'Мимо ворот';
    case '🎳':
      if (value === 6) return 'Страйк!';
      if (value === 1) return 'Мимо кеглей';
      return `Сбито кеглей: ${value}`;
    case '🎰': {
      const reels = decodeSlotMachineReels(value);
      if (value === 64) return 'Джекпот! 7-7-7';
      if (reels && reels[0] === reels[1] && reels[1] === reels[2]) {
        return `Комбо! ${reels.join(' · ')}`;
      }
      return reels ? reels.join(' · ') : `Выпало: ${value}`;
    }
  }
}

export function getDiceHintLabel(emoticon: string, value: number): string {
  const norm = normalizeDiceEmoji(emoticon) ?? '🎲';
  const outcome = getDiceOutcomeLabel(norm, value);
  if (value <= 0) return outcome;
  return `${outcome} · Отправьте ${norm}, чтобы бросить`;
}

// ==================== Playback State Tracking ====================
// Tracks which dice messages should animate from frame 0 vs jump straight to final frame.
const pendingDiceKeys = new Set<string>();
const playedDiceKeys = new Set<string>();

function makeKey(chatId: string, msgId: number): string {
  return `${chatId}:${msgId}`;
}

/**
 * Mark a newly sent or pending (`value === 0`) dice message so that when its
 * non-zero `value` arrives from Telegram it plays the roll animation once.
 */
export function markDicePending(chatId: string, msgId: number): void {
  if (!chatId || !Number.isFinite(msgId)) return;
  const key = makeKey(chatId, msgId);
  pendingDiceKeys.add(key);
  playedDiceKeys.delete(key);
}

/**
 * Determines whether a dice message with a resolved `value > 0` should play
 * its roll animation once from frame 0 (true) or immediately display the static
 * final resting frame (false, for historical messages when opening/scrolling a chat).
 */
export function shouldPlayDiceAnimation(
  chatId: string,
  msgId: number,
  value: number,
  _dateSec: number
): boolean {
  if (value <= 0) return true;
  if (!chatId || !Number.isFinite(msgId) || msgId <= 0) return false;
  const key = makeKey(chatId, msgId);

  if (playedDiceKeys.has(key)) {
    return false;
  }
  if (pendingDiceKeys.has(key)) {
    pendingDiceKeys.delete(key);
    playedDiceKeys.add(key);
    return true;
  }
  // Never auto-play historical dice on chat open — wait for user tap to replay.
  playedDiceKeys.add(key);
  return false;
}

// ==================== Final Frame Raster LRU Cache ====================
// Stores rendered PNG/WebP data URLs of the final resting frame keyed by
// e.g. "dice_🎲_6", "dice_🎳_6", "dice_🏀_5" in memory + localStorage.
const FRAME_CACHE_PREFIX = 'luna_dice_frame_v1:';
const FRAME_CACHE_INDEX_KEY = 'luna_dice_frame_v1:__index__';
const MAX_MEMORY_FRAMES = 48;
const MAX_PERSISTED_FRAMES = 28;

const frameMemoryLru = new Map<string, string>();
let persistedIndexLoaded = false;
let persistedIndex: string[] = [];

export function makeDiceFrameCacheKey(emoticon: string, value: number): string {
  const norm = normalizeDiceEmoji(emoticon) ?? '🎲';
  return `dice_${norm}_${value}`;
}

function touchMemoryLru<K, V>(map: Map<K, V>, key: K, value: V, maxSize: number): void {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > maxSize) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function ensurePersistedIndexLoaded(): void {
  if (persistedIndexLoaded) return;
  persistedIndexLoaded = true;
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(FRAME_CACHE_INDEX_KEY);
    if (!raw) {
      persistedIndex = [];
      return;
    }
    const parsed = JSON.parse(raw);
    persistedIndex = Array.isArray(parsed)
      ? parsed.filter((k): k is string => typeof k === 'string')
      : [];
  } catch {
    persistedIndex = [];
  }
}

function savePersistedIndex(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(FRAME_CACHE_INDEX_KEY, JSON.stringify(persistedIndex));
  } catch {
    // ignore storage errors
  }
}

/**
 * Synchronous 0ms lookup for a cached raster final frame of a dice outcome.
 * Checks in-memory LRU first, then falls back to persistent localStorage cache.
 */
export function getCachedDiceFrame(emoticon: string, value: number): string | null {
  if (value <= 0) return null;
  const norm = normalizeDiceEmoji(emoticon) ?? '🎲';
  if (norm === '🎰') return null;

  const key = makeDiceFrameCacheKey(norm, value);
  const mem = frameMemoryLru.get(key);
  if (mem) {
    // Promote as most-recently-used
    touchMemoryLru(frameMemoryLru, key, mem, MAX_MEMORY_FRAMES);
    return mem;
  }

  if (typeof localStorage === 'undefined') return null;
  try {
    const stored = localStorage.getItem(FRAME_CACHE_PREFIX + key);
    if (stored && stored.startsWith('data:image/')) {
      touchMemoryLru(frameMemoryLru, key, stored, MAX_MEMORY_FRAMES);
      return stored;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

/**
 * Stores a rasterized final frame in both in-memory LRU and persistent storage.
 */
export function setCachedDiceFrame(
  emoticon: string,
  value: number,
  dataUrl: string
): void {
  if (value <= 0 || !dataUrl || !dataUrl.startsWith('data:image/')) return;
  const norm = normalizeDiceEmoji(emoticon) ?? '🎲';
  if (norm === '🎰') return;

  const key = makeDiceFrameCacheKey(norm, value);
  touchMemoryLru(frameMemoryLru, key, dataUrl, MAX_MEMORY_FRAMES);

  if (typeof localStorage === 'undefined') return;
  ensurePersistedIndexLoaded();
  try {
    localStorage.setItem(FRAME_CACHE_PREFIX + key, dataUrl);
    persistedIndex = persistedIndex.filter((k) => k !== key);
    persistedIndex.push(key);
    while (persistedIndex.length > MAX_PERSISTED_FRAMES) {
      const oldestKey = persistedIndex.shift();
      if (oldestKey) {
        try {
          localStorage.removeItem(FRAME_CACHE_PREFIX + oldestKey);
        } catch {
          // ignore
        }
      }
    }
    savePersistedIndex();
  } catch {
    // Evict oldest persisted frames once if quota exceeded
    try {
      const dropCount = Math.min(4, persistedIndex.length);
      for (let i = 0; i < dropCount; i++) {
        const oldestKey = persistedIndex.shift();
        if (oldestKey) {
          localStorage.removeItem(FRAME_CACHE_PREFIX + oldestKey);
        }
      }
      localStorage.setItem(FRAME_CACHE_PREFIX + key, dataUrl);
      persistedIndex.push(key);
      savePersistedIndex();
    } catch {
      // keep in memory only
    }
  }
}

// ==================== Concurrency Pools & Idle Scheduling ====================
// Caps simultaneous TGS decode/parse/offscreen rasterization tasks to avoid CPU spikes.
const MAX_CONCURRENT_DICE_DECODES = 2;
const MAX_CONCURRENT_LIVE_LOTTIE = 3;

interface QueuedDiceTask {
  priority: 'high' | 'low';
  run: () => void;
}

let activeDecodeCount = 0;
const decodeQueue: QueuedDiceTask[] = [];
let activeLiveLottieCount = 0;

function drainDecodeQueue(): void {
  while (activeDecodeCount < MAX_CONCURRENT_DICE_DECODES && decodeQueue.length > 0) {
    // Prefer high priority (pending roll / user tap) tasks
    const highIdx = decodeQueue.findIndex((t) => t.priority === 'high');
    const next = highIdx >= 0 ? decodeQueue.splice(highIdx, 1)[0] : decodeQueue.shift();
    if (!next) break;
    activeDecodeCount += 1;
    next.run();
  }
}

function enqueueDiceDecode<T>(
  fn: () => Promise<T>,
  priority: 'high' | 'low' = 'low'
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const task: QueuedDiceTask = {
      priority,
      run: () => {
        scheduleYield(() => {
          void fn()
            .then(resolve, reject)
            .finally(() => {
              activeDecodeCount = Math.max(0, activeDecodeCount - 1);
              drainDecodeQueue();
            });
        }, priority === 'low');
      },
    };
    if (priority === 'high') {
      decodeQueue.unshift(task);
    } else {
      decodeQueue.push(task);
    }
    drainDecodeQueue();
  });
}

function scheduleYield(cb: () => void, preferIdle: boolean): void {
  if (typeof window === 'undefined') {
    cb();
    return;
  }
  const win = window as unknown as {
    requestIdleCallback?: (fn: () => void, opts?: {timeout: number}) => number;
  };
  if (preferIdle && typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(cb, {timeout: 180});
    return;
  }
  window.setTimeout(cb, 0);
}

/**
 * Schedules background work without blocking the initial chat-open frame paint.
 */
export function scheduleDiceBackgroundTask(
  cb: () => void,
  priority: 'high' | 'low' = 'low'
): () => void {
  if (typeof window === 'undefined') {
    cb();
    return () => {};
  }
  let cancelled = false;
  let rafId: number | null = null;
  let timerId: number | null = null;
  let idleId: number | null = null;
  const win = window as unknown as {
    requestIdleCallback?: (fn: () => void, opts?: {timeout: number}) => number;
    cancelIdleCallback?: (id: number) => void;
  };

  if (priority === 'high') {
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      if (!cancelled) cb();
    });
  } else {
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      if (cancelled) return;
      if (typeof win.requestIdleCallback === 'function') {
        idleId = win.requestIdleCallback(
          () => {
            idleId = null;
            if (!cancelled) cb();
          },
          {timeout: 240}
        );
      } else {
        timerId = window.setTimeout(() => {
          timerId = null;
          if (!cancelled) cb();
        }, 16);
      }
    });
  }

  return () => {
    cancelled = true;
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    if (timerId !== null) window.clearTimeout(timerId);
    if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
      win.cancelIdleCallback(idleId);
    }
  };
}

export function tryAcquireLiveDiceSlot(): boolean {
  if (activeLiveLottieCount >= MAX_CONCURRENT_LIVE_LOTTIE) {
    return false;
  }
  activeLiveLottieCount += 1;
  return true;
}

export function releaseLiveDiceSlot(): void {
  activeLiveLottieCount = Math.max(0, activeLiveLottieCount - 1);
}

// ==================== MTProto Dice Sticker Fetching & Decompression ====================
const MAX_PARSED_LOTTIE_CACHE = 24;
const diceDocumentsByEmoticon = new Map<string, Api.Document[]>();
const inFlightStickerSetByEmoticon = new Map<string, Promise<Api.Document[]>>();
const parsedLottieByDocId = new Map<string, object>();
const inFlightLottieByDocId = new Map<string, Promise<object | null>>();
const inFlightFrameRenderByKey = new Map<string, Promise<string | null>>();

function isGzipBytes(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

export function cloneDiceLottieData(data: object): object {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(data);
    } catch {
      // fallback below
    }
  }
  return JSON.parse(JSON.stringify(data)) as object;
}

/**
 * Decompresses `.tgs` bytes off the main thread using native streaming
 * `DecompressionStream('gzip')` when available, with an async-yielded `pako`
 * fallback so the UI thread stays responsive.
 */
async function decompressTgsToText(
  uint8: Uint8Array,
  mimeType?: string
): Promise<string> {
  const needsGunzip = isGzipBytes(uint8) || (mimeType || '').includes('tgsticker');
  const decoder = new TextDecoder('utf-8');
  if (!needsGunzip) {
    return decoder.decode(uint8);
  }

  // Preferred path: native browser/WebView streaming gunzip (runs off main thread)
  if (typeof DecompressionStream !== 'undefined') {
    try {
      const ds = new DecompressionStream('gzip');
      const copy = new Uint8Array(uint8.byteLength);
      copy.set(uint8);
      const stream = new Blob([copy]).stream().pipeThrough(ds);
      const buf = await new Response(stream).arrayBuffer();
      return decoder.decode(buf);
    } catch {
      // fall through to pako
    }
  }

  // Fallback path: yield to paint/event loop before synchronous pako inflate
  await new Promise<void>((resolve) => scheduleYield(resolve, false));
  try {
    return decoder.decode(ungzip(uint8));
  } catch {
    return decoder.decode(inflate(uint8));
  }
}

/**
 * Loads the official Telegram animated dice sticker set for an emoticon via
 * MTProto `messages.getStickerSet(InputStickerSetDice)`.
 */
export async function loadDiceStickerSet(emoticon: string): Promise<Api.Document[]> {
  const norm = normalizeDiceEmoji(emoticon) ?? '🎲';
  const cached = diceDocumentsByEmoticon.get(norm);
  if (cached && cached.length > 0) {
    return cached;
  }
  const existing = inFlightStickerSetByEmoticon.get(norm);
  if (existing) return existing;

  const client = telegramService.getRawClient();
  if (!client) return [];

  const promise = (async (): Promise<Api.Document[]> => {
    try {
      if (!client.connected) {
        await telegramService.ensureConnected().catch(() => {});
      }
      const res = await client.invoke(
        new Api.messages.GetStickerSet({
          stickerset: new Api.InputStickerSetDice({emoticon: norm}),
          hash: 0,
        })
      );
      if (
        res instanceof Api.messages.StickerSet &&
        Array.isArray(res.documents)
      ) {
        const docs = res.documents.filter(
          (d): d is Api.Document => d instanceof Api.Document
        );
        if (docs.length > 0) {
          diceDocumentsByEmoticon.set(norm, docs);
        }
        return docs;
      }
      return [];
    } catch (err) {
      console.debug('[Dice] loadDiceStickerSet failed:', norm, err);
      return [];
    } finally {
      inFlightStickerSetByEmoticon.delete(norm);
    }
  })();

  inFlightStickerSetByEmoticon.set(norm, promise);
  return promise;
}

async function downloadAndDecompressTgs(
  doc: Api.Document,
  priority: 'high' | 'low'
): Promise<object | null> {
  const docId = doc.id.toString();
  const cached = parsedLottieByDocId.get(docId);
  if (cached) {
    touchMemoryLru(parsedLottieByDocId, docId, cached, MAX_PARSED_LOTTIE_CACHE);
    return cached;
  }

  const existing = inFlightLottieByDocId.get(docId);
  if (existing) return existing;

  const client = telegramService.getRawClient();
  if (!client) return null;

  const promise = enqueueDiceDecode(async (): Promise<object | null> => {
    const raw = await enqueueWsDownload(
      async (): Promise<Uint8Array | null> => {
        if (!client.connected) {
          await telegramService.ensureConnected().catch(() => {});
        }
        const media = await client.downloadMedia(doc as never, {});
        if (!media) return null;
        const uint8 =
          media instanceof Uint8Array
            ? media
            : new Uint8Array(Buffer.from(media as string));
        return uint8.byteLength > 0 ? uint8 : null;
      },
      priority,
      18_000
    ).catch(() => null);

    if (!raw) return null;

    try {
      const jsonText = await decompressTgsToText(raw, doc.mimeType);
      // Yield once more before JSON.parse so large TGS files don't coalesce with download callbacks
      await new Promise<void>((resolve) => scheduleYield(resolve, priority === 'low'));
      const parsed = JSON.parse(jsonText) as object;
      touchMemoryLru(parsedLottieByDocId, docId, parsed, MAX_PARSED_LOTTIE_CACHE);
      return parsed;
    } catch (err) {
      console.debug('[Dice] decompress/parse TGS failed:', err);
      return null;
    }
  }, priority).finally(() => {
    if (inFlightLottieByDocId.get(docId) === promise) {
      inFlightLottieByDocId.delete(docId);
    }
  });

  inFlightLottieByDocId.set(docId, promise);
  return promise;
}

/**
 * Fetches and parses the official Telegram `.tgs` Lottie JSON for a given
 * dice emoji and value (`0` = idle loop, `1..6` / `1..5` = rolled result).
 * Note: Slot machine (`🎰`) uses multi-part layered reels, handled separately
 * with our crisp interactive fallback reel widget when value > 0.
 */
export async function getDiceAnimationData(
  emoticon: string,
  value: number,
  priority: 'high' | 'low' = 'low'
): Promise<object | null> {
  const norm = normalizeDiceEmoji(emoticon) ?? '🎲';
  const docs = await loadDiceStickerSet(norm);
  if (docs.length === 0) return null;

  // Slot machine uses a composite multi-layer stickerset (frame + 3 reels)
  if (norm === '🎰') {
    if (value <= 0 && docs[0]) {
      return downloadAndDecompressTgs(docs[0], priority);
    }
    return null;
  }

  // Standard dice/darts/basketball/football/bowling:
  // docs[0] = spinning idle animation, docs[value] = final animation for that outcome
  let targetDoc: Api.Document | undefined;
  if (value <= 0) {
    targetDoc = docs[0];
  } else if (value < docs.length) {
    targetDoc = docs[value];
  } else {
    targetDoc = docs[docs.length - 1];
  }

  if (!targetDoc) return null;
  return downloadAndDecompressTgs(targetDoc, priority);
}

/**
 * Captures a raster data URL from a live canvas element if non-empty.
 */
export function snapshotCanvasToDataUrl(canvas: HTMLCanvasElement | null): string | null {
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) return null;
  try {
    const webp = canvas.toDataURL('image/webp', 0.9);
    if (webp && webp.startsWith('data:image/webp')) {
      return webp;
    }
  } catch {
    // fallback to png
  }
  try {
    const png = canvas.toDataURL('image/png');
    return png && png.startsWith('data:image/png') ? png : null;
  } catch {
    return null;
  }
}

/**
 * Renders ONLY the final resting frame of a dice `.tgs` animation offscreen on a
 * temporary `<canvas>`, snapshots it into the LRU bitmap cache (keyed by e.g.
 * `"dice_🎲_6"`), and immediately destroys the Lottie instance so scrolling/re-entering
 * a chat displays a static `<img>` at 0ms with zero live vector engine overhead.
 */
export async function renderDiceFinalFrameToCache(
  emoticon: string,
  value: number,
  renderSize = 180
): Promise<string | null> {
  if (value <= 0 || typeof document === 'undefined') return null;
  const norm = normalizeDiceEmoji(emoticon) ?? '🎲';
  if (norm === '🎰') return null;

  const existingCached = getCachedDiceFrame(norm, value);
  if (existingCached) return existingCached;

  const cacheKey = makeDiceFrameCacheKey(norm, value);
  const inFlight = inFlightFrameRenderByKey.get(cacheKey);
  if (inFlight) return inFlight;

  const task = (async (): Promise<string | null> => {
    const data = await getDiceAnimationData(norm, value, 'low');
    if (!data) return null;

    return enqueueDiceDecode(async (): Promise<string | null> => {
      // Re-check cache in case a live roll finished while queued
      const recheck = getCachedDiceFrame(norm, value);
      if (recheck) return recheck;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const px = Math.max(128, Math.min(320, Math.round(renderSize * dpr)));
      const offscreen = document.createElement('div');
      offscreen.style.position = 'fixed';
      offscreen.style.left = '-9999px';
      offscreen.style.top = '-9999px';
      offscreen.style.width = `${px}px`;
      offscreen.style.height = `${px}px`;
      offscreen.style.pointerEvents = 'none';
      offscreen.style.opacity = '0';
      document.body.appendChild(offscreen);

      let anim: AnimationItem | null = null;
      try {
        anim = lottie.loadAnimation({
          container: offscreen,
          renderer: 'svg',
          loop: false,
          autoplay: false,
          animationData: cloneDiceLottieData(data),
          rendererSettings: {
            preserveAspectRatio: 'xMidYMid meet',
            progressiveLoad: false,
          },
        });

        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          if (anim && anim.totalFrames > 0) {
            finish();
            return;
          }
          anim?.addEventListener('DOMLoaded', finish);
          window.setTimeout(finish, 400);
        });

        if (anim) {
          const lastFrame = Math.max(0, Math.floor(anim.totalFrames) - 1);
          anim.goToAndStop(lastFrame, true);
        }

        const svg = offscreen.querySelector('svg');
        const dataUrl = serializeLottieSvgToDataUrl(svg, px, px);
        if (dataUrl) {
          setCachedDiceFrame(norm, value, dataUrl);
        }
        return dataUrl;
      } catch (err) {
        console.debug('[Dice] renderDiceFinalFrameToCache failed:', norm, value, err);
        return null;
      } finally {
        try {
          anim?.destroy();
        } catch {
          // ignore
        }
        offscreen.remove();
      }
    }, 'low');
  })().finally(() => {
    if (inFlightFrameRenderByKey.get(cacheKey) === task) {
      inFlightFrameRenderByKey.delete(cacheKey);
    }
  });

  inFlightFrameRenderByKey.set(cacheKey, task);
  return task;
}
