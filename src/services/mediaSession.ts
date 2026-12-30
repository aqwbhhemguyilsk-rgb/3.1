import type {AudioPlayerSnapshot} from './audioPlayer';

export type MediaSessionAction =
  | 'play'
  | 'pause'
  | 'toggle'
  | 'prev'
  | 'next'
  | 'seek'
  | 'stop';

export interface MediaSessionCallbacks {
  onPlay: () => void;
  onPause: () => void;
  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onStop: () => void;
  onNoisyPause?: () => void;
}

interface LunaMediaNativeBridge {
  isAvailable?: () => boolean;
  updateState?: (
    title: string,
    artist: string,
    album: string,
    playing: boolean,
    positionMs: number,
    durationMs: number,
    playbackRate: number,
    canPrev: boolean,
    canNext: boolean,
    artworkDataUrl: string,
    artworkKey: string
  ) => void;
  clear?: () => void;
}

function getNativeBridge(): LunaMediaNativeBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as {LunaMedia?: LunaMediaNativeBridge}).LunaMedia;
  if (!bridge || typeof bridge.updateState !== 'function') return null;
  if (typeof bridge.isAvailable === 'function') {
    try {
      if (!bridge.isAvailable()) return null;
    } catch {
      return null;
    }
  }
  return bridge;
}

function guessArtworkMime(url: string): string | undefined {
  const lower = url.toLowerCase();
  if (lower.startsWith('data:image/')) {
    const end = lower.indexOf(';');
    if (end > 5) return lower.slice(5, end);
  }
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return undefined;
}

const MAX_NATIVE_ARTWORK_PX = 384;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode artwork'));
    img.src = src;
  });
}

async function encodeNativeArtworkDataUrl(coverUrl: string): Promise<string> {
  if (!coverUrl) return '';
  if (coverUrl.startsWith('data:image/') && coverUrl.length < 180_000) {
    return coverUrl;
  }
  if (/^https?:\/\//i.test(coverUrl)) {
    return coverUrl;
  }
  try {
    const img = await loadImage(coverUrl);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return '';
    const scale = Math.min(1, MAX_NATIVE_ARTWORK_PX / Math.max(w, h));
    const tw = Math.max(1, Math.round(w * scale));
    const th = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(img, 0, 0, tw, th);
    return canvas.toDataURL('image/jpeg', 0.8);
  } catch {
    return '';
  }
}

export class SystemMediaSessionController {
  private callbacks: MediaSessionCallbacks;
  private nativeBridge: LunaMediaNativeBridge | null = null;
  private handlersBound = false;
  private nativeEventHandler: ((ev: Event) => void) | null = null;

  private lastTrackKey = '';
  private lastTitle = '';
  private lastArtist = '';
  private lastAlbum = '';
  private lastCoverUrl = '';
  private lastPlaying: boolean | null = null;
  private lastCanPrev: boolean | null = null;
  private lastCanNext: boolean | null = null;
  private lastDuration = -1;
  private lastRate = -1;
  private lastPositionSyncAt = 0;
  private lastNativeSyncAt = 0;
  private lastSentNativeArtworkKey = '';

  private artworkRequestId = 0;
  private cachedArtworkKey = '';
  private cachedArtworkDataUrl = '';

  private lastSnapshot: AudioPlayerSnapshot | null = null;

  constructor(callbacks: MediaSessionCallbacks) {
    this.callbacks = callbacks;
  }

  public init(): void {
    this.nativeBridge = getNativeBridge();
    this.bindWebHandlers();
    this.bindNativeEvents();
  }

  public destroy(): void {
    this.clear();
    this.unbindWebHandlers();
    this.unbindNativeEvents();
  }

  private getMediaSession(): MediaSession | null {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return null;
    }
    return navigator.mediaSession ?? null;
  }

  private setActionHandlerSafe(
    ms: MediaSession,
    action: MediaSessionActionName,
    handler: MediaSessionActionHandler | null
  ): void {
    try {
      ms.setActionHandler(action, handler);
    } catch {
      // Unsupported action in this browser/WebView
    }
  }

  private bindWebHandlers(): void {
    if (this.handlersBound) return;
    const ms = this.getMediaSession();
    if (!ms) return;
    this.handlersBound = true;

    this.setActionHandlerSafe(ms, 'play', () => this.callbacks.onPlay());
    this.setActionHandlerSafe(ms, 'pause', () => this.callbacks.onPause());
    this.setActionHandlerSafe(ms, 'previoustrack', () => this.callbacks.onPrev());
    this.setActionHandlerSafe(ms, 'nexttrack', () => this.callbacks.onNext());
    this.setActionHandlerSafe(ms, 'seekto', (details) => {
      if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
        this.callbacks.onSeek(Math.max(0, details.seekTime));
      }
    });
    this.setActionHandlerSafe(ms, 'seekbackward', (details) => {
      const offset =
        typeof details.seekOffset === 'number' && details.seekOffset > 0
          ? details.seekOffset
          : 10;
      const current = this.lastSnapshot?.currentTime ?? 0;
      this.callbacks.onSeek(Math.max(0, current - offset));
    });
    this.setActionHandlerSafe(ms, 'seekforward', (details) => {
      const offset =
        typeof details.seekOffset === 'number' && details.seekOffset > 0
          ? details.seekOffset
          : 10;
      const current = this.lastSnapshot?.currentTime ?? 0;
      const duration = this.lastSnapshot?.duration ?? 0;
      const target = duration > 0 ? Math.min(duration, current + offset) : current + offset;
      this.callbacks.onSeek(target);
    });
    this.setActionHandlerSafe(ms, 'stop', () => this.callbacks.onStop());
  }

  private unbindWebHandlers(): void {
    if (!this.handlersBound) return;
    this.handlersBound = false;
    const ms = this.getMediaSession();
    if (!ms) return;
    const actions: MediaSessionActionName[] = [
      'play',
      'pause',
      'previoustrack',
      'nexttrack',
      'seekto',
      'seekbackward',
      'seekforward',
      'stop',
    ];
    for (const action of actions) {
      this.setActionHandlerSafe(ms, action, null);
    }
  }

  private bindNativeEvents(): void {
    if (this.nativeEventHandler || typeof window === 'undefined') return;
    this.nativeEventHandler = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{action?: string; positionMs?: number}>
      ).detail;
      const action = typeof detail?.action === 'string' ? detail.action : '';
      switch (action) {
        case 'play':
          this.callbacks.onPlay();
          break;
        case 'pause':
          this.callbacks.onPause();
          break;
        case 'toggle':
          this.callbacks.onToggle();
          break;
        case 'prev':
          this.callbacks.onPrev();
          break;
        case 'next':
          this.callbacks.onNext();
          break;
        case 'seek': {
          const posMs = Number(detail?.positionMs);
          if (Number.isFinite(posMs) && posMs >= 0) {
            this.callbacks.onSeek(posMs / 1000);
          }
          break;
        }
        case 'stop':
          this.callbacks.onStop();
          break;
        case 'audio_noisy':
          if (this.callbacks.onNoisyPause) {
            this.callbacks.onNoisyPause();
          } else {
            this.callbacks.onPause();
          }
          break;
        default:
          break;
      }
    };
    window.addEventListener('luna-media-action', this.nativeEventHandler);
  }

  private unbindNativeEvents(): void {
    if (!this.nativeEventHandler || typeof window === 'undefined') return;
    window.removeEventListener('luna-media-action', this.nativeEventHandler);
    this.nativeEventHandler = null;
  }

  public sync(snap: AudioPlayerSnapshot): void {
    this.lastSnapshot = snap;
    const track = snap.track;

    if (!track || track.isVoice) {
      this.clear();
      return;
    }

    if (!this.handlersBound) {
      this.bindWebHandlers();
    }
    if (!this.nativeBridge) {
      this.nativeBridge = getNativeBridge();
    }

    const title = track.title?.trim() || 'Аудиозапись';
    const artist = track.performer?.trim() || '';
    const album = snap.playlistTitle?.trim() || '';
    const coverUrl = track.coverUrl?.trim() || '';
    const duration = Number.isFinite(snap.duration) && snap.duration > 0 ? snap.duration : 0;
    const currentTime =
      Number.isFinite(snap.currentTime) && snap.currentTime >= 0 ? snap.currentTime : 0;
    const playbackRate =
      Number.isFinite(snap.playbackRate) && snap.playbackRate > 0 ? snap.playbackRate : 1;
    const playing = Boolean(snap.playing);
    const canPrev = Boolean(snap.canPrev || snap.playlistLength > 1 || currentTime > 0);
    const canNext = Boolean(snap.canNext);

    const metadataChanged =
      this.lastTrackKey !== track.key ||
      this.lastTitle !== title ||
      this.lastArtist !== artist ||
      this.lastAlbum !== album ||
      this.lastCoverUrl !== coverUrl;

    const stateChanged =
      metadataChanged ||
      this.lastPlaying !== playing ||
      this.lastCanPrev !== canPrev ||
      this.lastCanNext !== canNext ||
      Math.abs(this.lastDuration - duration) >= 0.5 ||
      this.lastRate !== playbackRate;

    const now = Date.now();
    this.syncWebMediaSession(
      title,
      artist,
      album,
      coverUrl,
      playing,
      currentTime,
      duration,
      playbackRate,
      canNext,
      metadataChanged,
      stateChanged,
      now
    );
    this.syncNativeMediaService(
      track.key,
      title,
      artist,
      album,
      coverUrl,
      playing,
      currentTime,
      duration,
      playbackRate,
      canPrev,
      canNext,
      metadataChanged,
      stateChanged,
      now
    );

    this.lastTrackKey = track.key;
    this.lastTitle = title;
    this.lastArtist = artist;
    this.lastAlbum = album;
    this.lastCoverUrl = coverUrl;
    this.lastPlaying = playing;
    this.lastCanPrev = canPrev;
    this.lastCanNext = canNext;
    this.lastDuration = duration;
    this.lastRate = playbackRate;
  }

  private syncWebMediaSession(
    title: string,
    artist: string,
    album: string,
    coverUrl: string,
    playing: boolean,
    currentTime: number,
    duration: number,
    playbackRate: number,
    canNext: boolean,
    metadataChanged: boolean,
    stateChanged: boolean,
    now: number
  ): void {
    const ms = this.getMediaSession();
    if (!ms) return;

    if (metadataChanged && typeof MediaMetadata !== 'undefined') {
      const artwork: MediaImage[] = [];
      if (coverUrl) {
        const mime = guessArtworkMime(coverUrl);
        artwork.push(mime ? {src: coverUrl, type: mime} : {src: coverUrl});
      }
      try {
        ms.metadata = new MediaMetadata({
          title,
          artist,
          album,
          artwork,
        });
      } catch {
        // ignore unsupported metadata errors
      }
    }

    if (stateChanged) {
      try {
        ms.playbackState = playing ? 'playing' : 'paused';
      } catch {
        // ignore
      }
      this.setActionHandlerSafe(ms, 'nexttrack', canNext ? () => this.callbacks.onNext() : null);
    }

    if (duration > 0 && typeof ms.setPositionState === 'function') {
      if (stateChanged || now - this.lastPositionSyncAt >= 900) {
        this.lastPositionSyncAt = now;
        try {
          ms.setPositionState({
            duration,
            playbackRate,
            position: Math.max(0, Math.min(duration, currentTime)),
          });
        } catch {
          // Position state can throw if browser rejects transient values
        }
      }
    }
  }

  private syncNativeMediaService(
    trackKey: string,
    title: string,
    artist: string,
    album: string,
    coverUrl: string,
    playing: boolean,
    currentTime: number,
    duration: number,
    playbackRate: number,
    canPrev: boolean,
    canNext: boolean,
    metadataChanged: boolean,
    stateChanged: boolean,
    now: number
  ): void {
    const bridge = this.nativeBridge;
    if (!bridge || typeof bridge.updateState !== 'function') return;

    const shouldPush = stateChanged || now - this.lastNativeSyncAt >= 1500;
    const desiredArtworkKey = coverUrl ? `${trackKey}|${coverUrl}` : '';

    if (metadataChanged && desiredArtworkKey !== this.cachedArtworkKey) {
      this.cachedArtworkKey = desiredArtworkKey;
      this.cachedArtworkDataUrl = '';
      if (coverUrl) {
        const reqId = ++this.artworkRequestId;
        void encodeNativeArtworkDataUrl(coverUrl).then((encoded) => {
          if (reqId !== this.artworkRequestId) return;
          if (!encoded) return;
          this.cachedArtworkDataUrl = encoded;
          const snap = this.lastSnapshot;
          if (snap?.track && !snap.track.isVoice && snap.track.key === trackKey) {
            this.pushNativeState(
              snap.track.title?.trim() || 'Аудиозапись',
              snap.track.performer?.trim() || '',
              snap.playlistTitle?.trim() || '',
              Boolean(snap.playing),
              Number.isFinite(snap.currentTime) ? snap.currentTime : 0,
              Number.isFinite(snap.duration) && snap.duration > 0 ? snap.duration : 0,
              Number.isFinite(snap.playbackRate) && snap.playbackRate > 0 ? snap.playbackRate : 1,
              Boolean(snap.canPrev || snap.playlistLength > 1 || snap.currentTime > 0),
              Boolean(snap.canNext),
              desiredArtworkKey,
              encoded
            );
          }
        });
      }
    }

    if (!shouldPush) return;

    this.lastNativeSyncAt = now;
    const artworkDataToSend =
      this.cachedArtworkKey === desiredArtworkKey &&
      this.lastSentNativeArtworkKey !== desiredArtworkKey
        ? this.cachedArtworkDataUrl
        : '';

    this.pushNativeState(
      title,
      artist,
      album,
      playing,
      currentTime,
      duration,
      playbackRate,
      canPrev,
      canNext,
      desiredArtworkKey,
      artworkDataToSend
    );
  }

  private pushNativeState(
    title: string,
    artist: string,
    album: string,
    playing: boolean,
    currentTime: number,
    duration: number,
    playbackRate: number,
    canPrev: boolean,
    canNext: boolean,
    artworkKey: string,
    artworkDataUrl: string
  ): void {
    const bridge = this.nativeBridge;
    if (!bridge || typeof bridge.updateState !== 'function') return;
    try {
      bridge.updateState(
        title,
        artist,
        album,
        playing,
        Math.max(0, Math.round(currentTime * 1000)),
        Math.max(0, Math.round(duration * 1000)),
        playbackRate,
        canPrev,
        canNext,
        artworkDataUrl,
        artworkKey
      );
      if (artworkDataUrl) {
        this.lastSentNativeArtworkKey = artworkKey;
      } else if (!artworkKey) {
        this.lastSentNativeArtworkKey = '';
      }
    } catch {
      // ignore native bridge errors
    }
  }

  public clear(): void {
    const hadState = Boolean(this.lastTrackKey);
    if (!hadState) return;

    this.artworkRequestId += 1;
    this.lastTrackKey = '';
    this.lastTitle = '';
    this.lastArtist = '';
    this.lastAlbum = '';
    this.lastCoverUrl = '';
    this.lastPlaying = null;
    this.lastCanPrev = null;
    this.lastCanNext = null;
    this.lastDuration = -1;
    this.lastRate = -1;
    this.lastPositionSyncAt = 0;
    this.lastNativeSyncAt = 0;
    this.lastSentNativeArtworkKey = '';
    this.cachedArtworkKey = '';
    this.cachedArtworkDataUrl = '';

    const ms = this.getMediaSession();
    if (ms) {
      try {
        ms.metadata = null;
        ms.playbackState = 'none';
      } catch {
        // ignore
      }
    }
    try {
      this.nativeBridge?.clear?.();
    } catch {
      // ignore
    }
  }
}

type MediaSessionActionName =
  | 'play'
  | 'pause'
  | 'previoustrack'
  | 'nexttrack'
  | 'seekto'
  | 'seekbackward'
  | 'seekforward'
  | 'stop';
