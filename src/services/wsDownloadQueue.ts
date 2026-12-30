export type WsDownloadPriority = 'high' | 'normal' | 'low';

interface QueueEntry {
  priority: WsDownloadPriority;
  start: () => void;
}

/**
 * Global WebSocket download concurrency limiter shared by avatars, stickers,
 * star-gift thumbnails, and message media caching so background bursts NEVER
 * clog GramJS's single MTProto WebSocket or stall messages and Api.Ping.
 *
 * Conservative limits keep real-time messaging and ping responsive even on mobile:
 * - Background ('low') tasks: max 1 concurrent slot
 * - Normal ('normal') tasks: max 2 concurrent slots
 * - High-priority ('high') tasks: max 3 concurrent slots total
 */
const MAX_BACKGROUND_CONCURRENT = 1;
const MAX_NORMAL_CONCURRENT = 2;
const MAX_TOTAL_CONCURRENT = 3;
const MAX_HIGH_CONCURRENT = 4;
const MAX_HIGH_FOCUS_CONCURRENT = 6;

/** Assets up to 150 KB (custom emojis, sticker thumbs, covers) get priority over heavy media. */
export const SMALL_ASSET_PRIORITY_BYTES = 150 * 1024;

const DEFAULT_TIMEOUT_BY_PRIORITY: Record<WsDownloadPriority, number> = {
  high: 15_000,
  normal: 12_000,
  low: 10_000,
};

let activeCount = 0;
let queueGeneration = 0;
let pingInFlightCount = 0;
let stickerPackFocusCount = 0;

const highQueue: QueueEntry[] = [];
const normalQueue: QueueEntry[] = [];
const lowQueue: QueueEntry[] = [];

function takeNextEligible(): QueueEntry | null {
  const highLimit =
    stickerPackFocusCount > 0 ? MAX_HIGH_FOCUS_CONCURRENT : MAX_HIGH_CONCURRENT;
  // Interactive high-priority assets (tiny emojis, thumbs, covers, active pack) stay fast
  if (highQueue.length > 0 && activeCount < highLimit) {
    return highQueue.shift() ?? null;
  }
  // While Api.Ping is measuring RTT, pause starting new normal/background downloads
  if (pingInFlightCount > 0) return null;
  // While a sticker pack is actively loading its visible batch, pause background downloads
  if (stickerPackFocusCount > 0) return null;
  if (activeCount >= MAX_TOTAL_CONCURRENT) return null;
  if (activeCount < MAX_NORMAL_CONCURRENT && normalQueue.length > 0) {
    return normalQueue.shift() ?? null;
  }
  if (activeCount < MAX_BACKGROUND_CONCURRENT && lowQueue.length > 0) {
    return lowQueue.shift() ?? null;
  }
  return null;
}

function pump(): void {
  let next = takeNextEligible();
  while (next) {
    activeCount += 1;
    next.start();
    next = takeNextEligible();
  }
}

export function setPingInFlight(active: boolean): void {
  if (active) {
    pingInFlightCount += 1;
  } else {
    pingInFlightCount = Math.max(0, pingInFlightCount - 1);
    if (pingInFlightCount === 0) {
      pump();
    }
  }
}

export function setStickerPackFocusMode(active: boolean): void {
  if (active) {
    stickerPackFocusCount += 1;
    pump();
  } else {
    stickerPackFocusCount = Math.max(0, stickerPackFocusCount - 1);
    if (stickerPackFocusCount === 0) {
      pump();
    }
  }
}

export function resetWsDownloadQueue(): void {
  queueGeneration += 1;
  activeCount = 0;
  pingInFlightCount = 0;
  stickerPackFocusCount = 0;
  highQueue.length = 0;
  normalQueue.length = 0;
  lowQueue.length = 0;
}

export function enqueueWsDownload<T>(
  task: () => Promise<T>,
  priority: WsDownloadPriority = 'low',
  timeoutMs?: number
): Promise<T> {
  const effectiveTimeout =
    typeof timeoutMs === 'number' && timeoutMs > 0
      ? timeoutMs
      : DEFAULT_TIMEOUT_BY_PRIORITY[priority];

  return new Promise<T>((resolve, reject) => {
    const entryGeneration = queueGeneration;
    const entry: QueueEntry = {
      priority,
      start: () => {
        if (entryGeneration !== queueGeneration) {
          reject(new Error('WS_DOWNLOAD_QUEUE_RESET'));
          return;
        }
        let settled = false;
        let timerId: number | null = null;

        const finish = (fn: () => void) => {
          if (settled) return;
          settled = true;
          if (timerId !== null) {
            window.clearTimeout(timerId);
            timerId = null;
          }
          if (entryGeneration === queueGeneration) {
            activeCount = Math.max(0, activeCount - 1);
            pump();
          }
          fn();
        };

        timerId = window.setTimeout(() => {
          finish(() => reject(new Error('WS_DOWNLOAD_TIMEOUT')));
        }, effectiveTimeout);

        Promise.resolve()
          .then(task)
          .then(
            (value) => finish(() => resolve(value)),
            (err) => finish(() => reject(err))
          );
      },
    };

    if (priority === 'high') {
      highQueue.push(entry);
    } else if (priority === 'normal') {
      normalQueue.push(entry);
    } else {
      lowQueue.push(entry);
    }

    pump();
  });
}
