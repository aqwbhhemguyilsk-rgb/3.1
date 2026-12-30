import {Api} from 'teleproto';
import type {ChatMessage} from '../types/telegram';
import type {ProfileTrackItem} from './profileMusicService';

export const MEDIA_PLAY_EVENT = 'luna-inline-video-play';

let activeMediaOwner: string | null = null;

export function getActiveMediaOwner(): string | null {
  return activeMediaOwner;
}

export function announceMediaPlay(ownerKey: string): void {
  activeMediaOwner = ownerKey;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MEDIA_PLAY_EVENT, {detail: ownerKey}));
  }
}

export function clearActiveMediaOwner(ownerKey: string): void {
  if (activeMediaOwner === ownerKey) {
    activeMediaOwner = null;
  }
}

export type RepeatMode = 'order' | 'loop_all' | 'repeat_one';

export interface AudioTrack {
  key: string; // `${chatId}:${msgId}` or `profile:${ownerId}:${docId}`
  title: string;
  performer: string;
  url: string;
  duration: number;
  isVoice: boolean;
  waveform?: number[];
  coverUrl?: string | null;
  ownsUrl?: boolean;
}

export interface MusicPlaylistItem {
  key: string;
  message?: ChatMessage;
  profileTrack?: ProfileTrackItem;
  title: string;
  performer: string;
  duration: number;
  coverUrl?: string | null;
  sourceType?: 'chat' | 'profile' | 'playlist';
  ownerUserId?: string;
  isSelfProfile?: boolean;
  resolveUrl?: (onProgress?: (percent: number) => void) => Promise<string | null>;
  resolveCover?: (audioUrl?: string | null) => Promise<string | null>;
}

export interface PlaylistMeta {
  title?: string;
  sourceType?: 'chat' | 'profile' | 'playlist';
  chatId?: string;
  ownerUserId?: string;
  isSelfProfile?: boolean;
}

export interface AudioPlayerSnapshot {
  track: AudioTrack | null;
  activeItem: MusicPlaylistItem | null;
  playing: boolean;
  loading: boolean;
  loadingKey: string | null;
  loadingProgress: number | null;
  currentTime: number;
  duration: number;
  playbackRate: number;
  repeatMode: RepeatMode;
  shuffle: boolean;
  error: string | null;
  canPrev: boolean;
  canNext: boolean;
  playlist: MusicPlaylistItem[];
  playlistIndex: number;
  playlistLength: number;
  playlistTitle: string;
  playlistSourceType: 'chat' | 'profile' | 'playlist' | null;
  playlistChatId: string | null;
  playlistOwnerId: string | null;
  playlistIsSelf: boolean;
  sleepTimerEndsAt: number | null;
}

type Listener = (snapshot: AudioPlayerSnapshot) => void;
type MusicUrlLoader = (
  msg: ChatMessage,
  onProgress?: (percent: number) => void
) => Promise<string | null>;
type DocumentUrlLoader = (
  doc: Api.Document,
  mimeType?: string,
  onProgress?: (percent: number) => void
) => Promise<string | null>;
type CoverUrlLoader = (
  item: MusicPlaylistItem,
  audioUrl?: string | null
) => Promise<string | null>;

const PLAYBACK_RATES = [1, 1.5, 2];
const REPEAT_MODES: RepeatMode[] = ['order', 'loop_all', 'repeat_one'];
const REPEAT_STORAGE_KEY = 'luna_audio_repeat_mode';
const MUSIC_FADE_OUT_MS = 350;
const MUSIC_FADE_IN_MS = 280;

function loadRepeatMode(): RepeatMode {
  try {
    const saved = localStorage.getItem(REPEAT_STORAGE_KEY);
    if (saved === 'order' || saved === 'loop_all' || saved === 'repeat_one') {
      return saved;
    }
  } catch {
    // ignore
  }
  return 'order';
}

/**
 * Strictly identifies music/audio files (DocumentAttributeAudio with voice !== true).
 * Voice messages (voice === true) are explicitly excluded.
 */
export function isMusicMessage(msg: ChatMessage): boolean {
  const raw = msg.rawMessage as {media?: {document?: {attributes?: unknown[]}}} | undefined;
  const doc = raw?.media?.document;
  if (doc && Array.isArray(doc.attributes)) {
    const audioAttr = doc.attributes.find(
      (attr: unknown) =>
        attr instanceof Api.DocumentAttributeAudio ||
        (attr as {className?: string} | null)?.className === 'DocumentAttributeAudio'
    ) as {voice?: boolean} | undefined;
    if (audioAttr) {
      return !audioAttr.voice;
    }
  }
  return msg.media?.type === 'audio';
}

export function buildMusicPlaylistItem(msg: ChatMessage): MusicPlaylistItem {
  return {
    key: `${msg.chatId}:${msg.id}`,
    message: msg,
    title:
      msg.media?.title ||
      msg.media?.fileName?.replace(/\.[^/.]+$/, '') ||
      'Аудиозапись',
    performer: msg.media?.performer || '',
    duration: msg.media?.duration || 0,
    sourceType: 'chat',
  };
}

class GlobalAudioPlayer {
  private audio: HTMLAudioElement;
  private track: AudioTrack | null = null;
  private musicPlaybackRate = 1;
  private voicePlaybackRate = 1;
  private repeatMode: RepeatMode = loadRepeatMode();
  private shuffle = false;
  private shuffleHistory: string[] = [];
  private shufflePlayed = new Set<string>();
  private loading = false;
  private buffering = false;
  private loadingKey: string | null = null;
  private loadingProgress: number | null = null;
  private error: string | null = null;
  private playlist: MusicPlaylistItem[] = [];
  private playlistMeta: PlaylistMeta = {};
  private urlLoader: MusicUrlLoader | null = null;
  private docLoader: DocumentUrlLoader | null = null;
  private coverLoader: CoverUrlLoader | null = null;
  private activeOwnedUrl: string | null = null;
  private loadRequestId = 0;
  private pendingSeekSeconds: number | null = null;
  private pendingSeekFraction: number | null = null;
  private listeners = new Set<Listener>();
  private errorListeners = new Set<(message: string) => void>();
  private audioCtx: AudioContext | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private gainNode: GainNode | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;
  private analyserInitFailed = false;
  private sfxCtx: AudioContext | null = null;
  private sfxInitFailed = false;
  private lastTonearmSfxAt = 0;
  private fadingOut = false;
  private currentFadeGain = 1;
  private fadeToken = 0;
  private fadeRafId: number | null = null;
  private fadeTimerId: ReturnType<typeof setTimeout> | null = null;
  private sleepTimerEndsAt: number | null = null;
  private sleepTimerId: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'metadata';
    this.audio.crossOrigin = 'anonymous';
    this.enablePitchPreservation();

    if (typeof window !== 'undefined') {
      window.addEventListener(MEDIA_PLAY_EVENT, (e: Event) => {
        const detail = (e as CustomEvent<string>).detail;
        if (typeof detail !== 'string' || detail === 'audio-player') return;
        activeMediaOwner = detail;
        if (!this.audio.paused) {
          this.pause();
        }
      });
    }

    this.audio.addEventListener('play', () => {
      announceMediaPlay('audio-player');
      this.error = null;
      this.applyPlaybackRate();
      if (this.audio.readyState < 3) {
        this.buffering = true;
      }
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
      this.notify();
    });
    this.audio.addEventListener('playing', () => {
      this.error = null;
      this.applyPlaybackRate();
      this.buffering = false;
      if (!this.loading) {
        this.loadingKey = null;
      }
      this.notify();
    });
    this.audio.addEventListener('waiting', () => {
      if (this.track && !this.audio.paused && !this.audio.ended) {
        this.buffering = true;
        this.loadingKey = this.loadingKey ?? this.track.key;
        this.notify();
      }
    });
    this.audio.addEventListener('stalled', () => {
      if (this.track && !this.audio.paused && !this.audio.ended && this.audio.readyState < 3) {
        this.buffering = true;
        this.loadingKey = this.loadingKey ?? this.track.key;
        this.notify();
      }
    });
    this.audio.addEventListener('canplay', () => {
      this.buffering = false;
      this.applyPlaybackRate();
      if (!this.loading) {
        this.loadingKey = null;
      }
      this.notify();
    });
    this.audio.addEventListener('canplaythrough', () => {
      this.buffering = false;
      if (!this.loading) {
        this.loadingKey = null;
      }
      this.notify();
    });
    this.audio.addEventListener('pause', () => {
      clearActiveMediaOwner('audio-player');
      this.buffering = false;
      if (!this.loading) {
        this.loadingKey = null;
      }
      this.notify();
    });
    this.audio.addEventListener('timeupdate', () => this.notify());
    this.audio.addEventListener('loadedmetadata', () => {
      this.applyPlaybackRate();
      this.applyPendingSeek();
      this.notify();
    });
    this.audio.addEventListener('durationchange', () => {
      this.applyPendingSeek();
      this.notify();
    });
    this.audio.addEventListener('error', () => {
      this.buffering = false;
      if (this.track && this.audio.getAttribute('src')) {
        this.emitError('Не удалось воспроизвести аудио в этом браузере');
      }
    });
    this.audio.addEventListener('ended', () => {
      clearActiveMediaOwner('audio-player');
      this.cancelFade(true);
      this.buffering = false;
      if (!this.loading) {
        this.loadingKey = null;
      }
      if (this.track && !this.track.isVoice) {
        if (this.repeatMode === 'repeat_one') {
          try {
            this.audio.currentTime = 0;
          } catch {
            // ignore
          }
          this.applyPlaybackRate();
          this.audio.play().catch((err: unknown) => {
            if (err instanceof DOMException && err.name === 'AbortError') return;
            this.emitError('Не удалось повторить трек');
          });
          this.notify();
          return;
        }
        if (this.shuffle && this.playlist.length > 1) {
          this.nextTrack().catch(() => {});
          return;
        }
        const idx = this.getCurrentPlaylistIndex();
        if (idx >= 0 && idx < this.playlist.length - 1) {
          this.nextTrack().catch(() => {});
          return;
        }
        if (this.repeatMode === 'loop_all' && this.playlist.length > 0) {
          this.playMusicItem(this.playlist[0]).catch(() => {});
          return;
        }
      }
      if (this.audio.readyState > 0) {
        try {
          this.audio.currentTime = 0;
        } catch {
          // ignore
        }
      }
      this.notify();
    });
  }

  private emitError(msg: string): void {
    this.error = msg;
    this.loading = false;
    this.buffering = false;
    this.loadingKey = null;
    this.notify();
    for (const cb of this.errorListeners) {
      try {
        cb(msg);
      } catch {
        // ignore
      }
    }
  }

  public onError(listener: (message: string) => void): () => void {
    this.errorListeners.add(listener);
    return () => {
      this.errorListeners.delete(listener);
    };
  }

  public setPendingSeekFraction(fraction: number): void {
    this.pendingSeekFraction = Math.max(0, Math.min(1, fraction));
    this.pendingSeekSeconds = null;
  }

  private applyPendingSeek(): void {
    if (this.audio.readyState === 0) return;
    const dur =
      Number.isFinite(this.audio.duration) && this.audio.duration > 0
        ? this.audio.duration
        : this.track?.duration || 0;
    if (this.pendingSeekFraction !== null && dur > 0) {
      const target = Math.max(0, Math.min(dur, this.pendingSeekFraction * dur));
      this.pendingSeekFraction = null;
      try {
        this.audio.currentTime = target;
      } catch {
        // ignore
      }
    } else if (this.pendingSeekSeconds !== null) {
      const target = dur > 0 ? Math.max(0, Math.min(dur, this.pendingSeekSeconds)) : Math.max(0, this.pendingSeekSeconds);
      this.pendingSeekSeconds = null;
      try {
        this.audio.currentTime = target;
      } catch {
        // ignore
      }
    }
  }

  private revokeOwnedUrl(): void {
    if (this.activeOwnedUrl) {
      try {
        if (this.activeOwnedUrl.startsWith('blob:')) {
          URL.revokeObjectURL(this.activeOwnedUrl);
        }
      } catch {
        // ignore
      }
      this.activeOwnedUrl = null;
    }
  }

  private getCurrentPlaylistIndex(): number {
    if (!this.track || this.track.isVoice) return -1;
    return this.playlist.findIndex((item) => item.key === this.track?.key);
  }

  public setTrackLoader(loader: MusicUrlLoader): void {
    this.urlLoader = loader;
  }

  public setDocumentLoader(loader: DocumentUrlLoader): void {
    this.docLoader = loader;
  }

  public setCoverLoader(loader: CoverUrlLoader): void {
    this.coverLoader = loader;
  }

  public setMusicPlaylist(items: MusicPlaylistItem[], meta?: PlaylistMeta): void {
    // Do not overwrite an active playing music playlist (profile or another chat) when user simply opens a chat
    if (
      this.track &&
      !this.track.isVoice &&
      this.playlist.length > 0 &&
      !items.some((i) => i.key === this.track?.key)
    ) {
      return;
    }
    // Preserve full paginated chat playlist instead of shrinking it back down to the visible chat window
    if (
      meta?.sourceType === 'chat' &&
      this.playlistMeta.sourceType === 'chat' &&
      meta.chatId &&
      this.playlistMeta.chatId === meta.chatId &&
      this.playlist.length > items.length
    ) {
      const byKey = new Map<string, MusicPlaylistItem>();
      for (const existing of this.playlist) byKey.set(existing.key, existing);
      let added = false;
      for (const incoming of items) {
        if (!byKey.has(incoming.key)) {
          byKey.set(incoming.key, incoming);
          added = true;
        }
      }
      if (!added) return;
      this.playlist = Array.from(byKey.values()).sort(
        (a, b) =>
          (a.message?.date ?? 0) - (b.message?.date ?? 0) ||
          (a.message?.id ?? 0) - (b.message?.id ?? 0)
      );
      this.playlistMeta = {...this.playlistMeta, ...meta};
      this.notify();
      return;
    }
    this.playlist = items;
    if (meta) {
      this.playlistMeta = meta;
    }
    this.notify();
  }

  public replacePlaylistForChat(
    chatId: string,
    items: MusicPlaylistItem[],
    meta: PlaylistMeta
  ): void {
    if (
      this.playlistMeta.sourceType !== 'chat' ||
      this.playlistMeta.chatId !== chatId ||
      items.length === 0
    ) {
      return;
    }
    this.playlist = items;
    this.playlistMeta = {
      ...meta,
      sourceType: 'chat',
      chatId,
    };
    this.notify();
  }

  public async playFromPlaylist(
    items: MusicPlaylistItem[],
    startIndex: number,
    meta?: PlaylistMeta
  ): Promise<void> {
    if (items.length === 0) return;
    const safeIdx = Math.max(0, Math.min(startIndex, items.length - 1));
    this.playlist = items;
    this.playlistMeta = meta ?? {};
    this.shuffleHistory = [];
    this.shufflePlayed.clear();
    const target = items[safeIdx];
    this.shufflePlayed.add(target.key);
    await this.playMusicItem(target);
  }

  public async playPlaylistItemAt(index: number): Promise<void> {
    if (index < 0 || index >= this.playlist.length) return;
    await this.playMusicItem(this.playlist[index]);
  }

  public getPreciseCurrentTime(): number {
    const t = this.audio.currentTime;
    return Number.isFinite(t) && t >= 0 ? t : 0;
  }

  public getSnapshot(): AudioPlayerSnapshot {
    const playlistIndex = this.getCurrentPlaylistIndex();
    const isMusic = Boolean(this.track && !this.track.isVoice);
    const activeItem = playlistIndex >= 0 ? this.playlist[playlistIndex] : null;
    const canWrap = (this.repeatMode === 'loop_all' || this.shuffle) && this.playlist.length > 1;
    const isLoading = this.loading || this.buffering;
    const loadingKey = isLoading ? (this.loadingKey ?? this.track?.key ?? null) : null;
    return {
      track: this.track,
      activeItem,
      playing: !this.audio.paused && !this.audio.ended && !this.fadingOut,
      loading: isLoading,
      loadingKey,
      loadingProgress: isLoading ? this.loadingProgress : null,
      currentTime: Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0,
      duration:
        Number.isFinite(this.audio.duration) && this.audio.duration > 0
          ? this.audio.duration
          : this.track?.duration || 0,
      playbackRate: this.getActivePlaybackRate(),
      repeatMode: this.repeatMode,
      shuffle: this.shuffle,
      error: this.error,
      canPrev:
        isMusic &&
        (playlistIndex > 0 ||
          canWrap ||
          this.shuffleHistory.length > 0 ||
          (Number.isFinite(this.audio.currentTime) && this.audio.currentTime > 3)),
      canNext:
        isMusic &&
        ((playlistIndex >= 0 && playlistIndex < this.playlist.length - 1) || canWrap),
      playlist: this.playlist,
      playlistIndex,
      playlistLength: this.playlist.length,
      playlistTitle: this.playlistMeta.title || '',
      playlistSourceType: this.playlistMeta.sourceType ?? null,
      playlistChatId: this.playlistMeta.chatId ?? null,
      playlistOwnerId: this.playlistMeta.ownerUserId ?? null,
      playlistIsSelf: Boolean(this.playlistMeta.isSelfProfile),
      sleepTimerEndsAt: this.sleepTimerEndsAt,
    };
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private applyOutputGain(value: number): void {
    const clamped = Math.max(0, Math.min(1, value));
    this.currentFadeGain = clamped;
    if (this.gainNode && this.audioCtx) {
      try {
        this.gainNode.gain.setValueAtTime(clamped, this.audioCtx.currentTime);
      } catch {
        this.gainNode.gain.value = clamped;
      }
      try {
        if (this.audio.volume !== 1) this.audio.volume = 1;
      } catch {
        // iOS Safari volume is read-only
      }
      return;
    }
    try {
      this.audio.volume = clamped;
    } catch {
      // ignore read-only volume errors on mobile Safari
    }
  }

  private cancelFade(restoreFullVolume = true): void {
    this.fadeToken += 1;
    if (this.fadeRafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.fadeRafId);
      this.fadeRafId = null;
    }
    if (this.fadeTimerId !== null) {
      clearTimeout(this.fadeTimerId);
      this.fadeTimerId = null;
    }
    this.fadingOut = false;
    if (restoreFullVolume) {
      this.applyOutputGain(1);
    }
  }

  private fadeOutput(
    from: number,
    to: number,
    durationMs: number,
    curvePower: number,
    onComplete?: () => void
  ): number {
    this.cancelFade(false);
    const token = this.fadeToken;
    const startTs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.applyOutputGain(from);

    const finish = () => {
      if (token !== this.fadeToken) return;
      if (this.fadeRafId !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(this.fadeRafId);
        this.fadeRafId = null;
      }
      if (this.fadeTimerId !== null) {
        clearTimeout(this.fadeTimerId);
        this.fadeTimerId = null;
      }
      this.applyOutputGain(to);
      onComplete?.();
    };

    const step = () => {
      if (token !== this.fadeToken) return;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const t = Math.max(0, Math.min(1, (now - startTs) / durationMs));
      const shaped =
        to < from
          ? Math.pow(1 - t, curvePower)
          : 1 - Math.pow(1 - t, curvePower);
      const value = to < from ? to + (from - to) * shaped : from + (to - from) * shaped;
      this.applyOutputGain(value);
      if (t >= 1) {
        finish();
        return;
      }
      if (typeof window !== 'undefined') {
        this.fadeRafId = window.requestAnimationFrame(step);
      }
    };

    if (typeof window !== 'undefined') {
      this.fadeRafId = window.requestAnimationFrame(step);
    }
    // Guarantee completion even if rAF is throttled in a background tab
    this.fadeTimerId = setTimeout(finish, durationMs + 40);
    return token;
  }

  private playTonearmLiftSound(): void {
    if (this.sfxInitFailed || typeof window === 'undefined') return;
    const nowMs = Date.now();
    if (nowMs - this.lastTonearmSfxAt < 180) return;
    this.lastTonearmSfxAt = nowMs;

    try {
      let ctx = this.sfxCtx;
      if (!ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as {webkitAudioContext?: typeof AudioContext})
            .webkitAudioContext;
        if (!AudioCtx) {
          this.sfxInitFailed = true;
          return;
        }
        ctx = new AudioCtx();
        this.sfxCtx = ctx;
      }
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }

      const t0 = ctx.currentTime;

      // Soft master limiter/gain routed directly to destination (independent of music fade-out)
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.88, t0);
      master.connect(ctx.destination);

      // Build reusable short noise buffer for authentic stylus & mechanical friction
      const bufferLen = Math.floor(ctx.sampleRate * 0.52);
      const noiseBuf = ctx.createBuffer(1, bufferLen, ctx.sampleRate);
      const ch = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufferLen; i++) {
        ch[i] = Math.random() * 2 - 1;
      }

      // 1. Crisp vinyl stylus lift click (needle leaving the groove)
      const clickSrc = ctx.createBufferSource();
      clickSrc.buffer = noiseBuf;
      const clickFilter = ctx.createBiquadFilter();
      clickFilter.type = 'bandpass';
      clickFilter.frequency.setValueAtTime(2400, t0);
      clickFilter.frequency.exponentialRampToValueAtTime(1100, t0 + 0.04);
      clickFilter.Q.setValueAtTime(1.5, t0);
      const clickGain = ctx.createGain();
      clickGain.gain.setValueAtTime(0.001, t0);
      clickGain.gain.linearRampToValueAtTime(0.46, t0 + 0.004);
      clickGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.055);
      clickSrc.connect(clickFilter);
      clickFilter.connect(clickGain);
      clickGain.connect(master);
      clickSrc.start(t0, 0, 0.07);

      // 2. Warm damped turntable chassis thump
      const thumpOsc = ctx.createOscillator();
      thumpOsc.type = 'sine';
      thumpOsc.frequency.setValueAtTime(165, t0);
      thumpOsc.frequency.exponentialRampToValueAtTime(52, t0 + 0.085);
      const thumpGain = ctx.createGain();
      thumpGain.gain.setValueAtTime(0.001, t0);
      thumpGain.gain.linearRampToValueAtTime(0.42, t0 + 0.006);
      thumpGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11);
      thumpOsc.connect(thumpGain);
      thumpGain.connect(master);
      thumpOsc.start(t0);
      thumpOsc.stop(t0 + 0.13);

      // 3. Soft mechanical tonearm swing/glide as it retracts off the vinyl
      const glideSrc = ctx.createBufferSource();
      glideSrc.buffer = noiseBuf;
      const glideFilter = ctx.createBiquadFilter();
      glideFilter.type = 'bandpass';
      glideFilter.frequency.setValueAtTime(780, t0 + 0.04);
      glideFilter.frequency.exponentialRampToValueAtTime(360, t0 + 0.42);
      glideFilter.Q.setValueAtTime(1.3, t0 + 0.04);
      const glideGain = ctx.createGain();
      glideGain.gain.setValueAtTime(0.001, t0 + 0.035);
      glideGain.gain.linearRampToValueAtTime(0.24, t0 + 0.09);
      glideGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.44);
      glideSrc.connect(glideFilter);
      glideFilter.connect(glideGain);
      glideGain.connect(master);
      glideSrc.start(t0 + 0.035, 0.05, 0.45);

      // 4. Subtle rest click as the tonearm settles onto the cradle (~460ms, matching 540ms CSS swing)
      const restTime = t0 + 0.46;
      const restOsc = ctx.createOscillator();
      restOsc.type = 'triangle';
      restOsc.frequency.setValueAtTime(540, restTime);
      restOsc.frequency.exponentialRampToValueAtTime(190, restTime + 0.032);
      const restGain = ctx.createGain();
      restGain.gain.setValueAtTime(0.001, restTime);
      restGain.gain.linearRampToValueAtTime(0.26, restTime + 0.004);
      restGain.gain.exponentialRampToValueAtTime(0.001, restTime + 0.045);
      restOsc.connect(restGain);
      restGain.connect(master);
      restOsc.start(restTime);
      restOsc.stop(restTime + 0.055);
    } catch {
      this.sfxInitFailed = true;
    }
  }

  private startMusicPauseFade(): void {
    if (!this.track || this.audio.paused || this.fadingOut) return;
    if (this.track.isVoice) {
      this.cancelFade(true);
      this.buffering = false;
      this.audio.pause();
      this.notify();
      return;
    }
    this.playTonearmLiftSound();
    this.buffering = false;
    this.fadingOut = true;
    const startGain = Math.max(0.02, this.currentFadeGain);
    this.notify();
    const token = this.fadeOutput(startGain, 0, MUSIC_FADE_OUT_MS, 1.85, () => {
      if (token !== this.fadeToken) return;
      this.fadingOut = false;
      this.audio.pause();
      this.applyOutputGain(1);
      this.notify();
    });
  }

  private enablePitchPreservation(): void {
    const media = this.audio as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
      mozPreservesPitch?: boolean;
    };
    try {
      if ('preservesPitch' in media) media.preservesPitch = true;
      if ('webkitPreservesPitch' in media) media.webkitPreservesPitch = true;
      if ('mozPreservesPitch' in media) media.mozPreservesPitch = true;
    } catch {
      // ignore unsupported pitch flags
    }
  }

  private getActivePlaybackRate(): number {
    return this.track?.isVoice ? this.voicePlaybackRate : this.musicPlaybackRate;
  }

  private applyPlaybackRate(explicitRate?: number): void {
    const raw = explicitRate ?? this.getActivePlaybackRate();
    const safeRate = PLAYBACK_RATES.includes(raw) ? raw : 1;
    this.enablePitchPreservation();
    try {
      this.audio.defaultPlaybackRate = safeRate;
      if (this.audio.playbackRate !== safeRate) {
        this.audio.playbackRate = safeRate;
      }
    } catch {
      // ignore
    }
  }

  private resumeWithFade(trackKey: string): Promise<void> {
    const isMusic = Boolean(this.track && !this.track.isVoice);
    if (this.fadingOut) {
      const startGain = this.currentFadeGain;
      this.fadingOut = false;
      this.applyPlaybackRate();
      this.fadeOutput(startGain, 1, MUSIC_FADE_IN_MS, 1.5);
      this.notify();
      return Promise.resolve();
    }
    this.cancelFade(false);
    this.applyPlaybackRate();
    if (isMusic) {
      this.applyOutputGain(0.01);
    } else {
      this.applyOutputGain(1);
    }
    if (this.audio.readyState < 3) {
      this.buffering = true;
      this.loadingKey = trackKey;
      this.notify();
    }
    return this.audio
      .play()
      .then(() => {
        if (isMusic && !this.audio.paused && !this.fadingOut) {
          this.fadeOutput(this.currentFadeGain, 1, MUSIC_FADE_IN_MS, 1.5);
        } else if (!this.fadingOut) {
          this.applyOutputGain(1);
        }
      })
      .catch((err: unknown) => {
        this.cancelFade(true);
        this.buffering = false;
        if (!this.loading) this.loadingKey = null;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        this.emitError('Не удалось воспроизвести аудио');
      });
  }

  public async playTrack(track: AudioTrack): Promise<void> {
    if (this.track?.key === track.key && !this.error && this.audio.getAttribute('src')) {
      if (this.audio.paused || this.fadingOut) {
        await this.resumeWithFade(track.key);
      } else {
        this.startMusicPauseFade();
      }
      this.notify();
      return;
    }

    this.cancelFade(true);
    if (this.activeOwnedUrl && this.activeOwnedUrl !== track.url) {
      this.revokeOwnedUrl();
    }
    this.activeOwnedUrl = track.ownsUrl ? track.url : null;

    const prevWasVoice = this.track?.isVoice;
    this.track = track;
    if (prevWasVoice !== undefined && prevWasVoice !== track.isVoice) {
      if (track.isVoice) {
        this.voicePlaybackRate = 1;
      } else {
        this.musicPlaybackRate = 1;
      }
    }
    this.error = null;
    this.loading = false;
    this.buffering = true;
    this.loadingKey = track.key;
    this.audio.src = track.url;
    this.applyPlaybackRate();
    this.applyOutputGain(1);
    if (this.audio.readyState > 0) {
      try {
        this.audio.currentTime = 0;
      } catch {
        // ignore
      }
    }
    this.notify();
    await this.audio.play().catch((err: unknown) => {
      this.buffering = false;
      if (!this.loading) this.loadingKey = null;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      this.emitError('Не удалось воспроизвести аудио');
    });
    if (this.track?.key === track.key && this.audio.readyState >= 3) {
      this.buffering = false;
      if (!this.loading) this.loadingKey = null;
    }
    this.notify();
  }

  public async playMusicItem(
    item: MusicPlaylistItem,
    overrideMeta?: PlaylistMeta
  ): Promise<void> {
    if (overrideMeta) {
      this.playlistMeta = overrideMeta;
    }

    if (
      this.track?.key === item.key &&
      !this.error &&
      this.audio.getAttribute('src')
    ) {
      this.togglePlayPause();
      return;
    }

    const reqId = ++this.loadRequestId;
    this.loading = true;
    this.buffering = false;
    this.loadingKey = item.key;
    this.loadingProgress = 0;
    this.error = null;
    this.notify();
    const handleProgress = (pct: number) => {
      if (reqId !== this.loadRequestId) return;
      const clamped = Math.max(0, Math.min(100, Math.round(pct)));
      if (this.loadingProgress !== clamped) {
        this.loadingProgress = clamped;
        this.notify();
      }
    };
    try {
      let url: string | null = null;
      if (item.message && item.message.rawMessage && this.urlLoader) {
        url = await this.urlLoader(item.message, handleProgress);
      } else if (item.profileTrack?.document && this.docLoader) {
        url = await this.docLoader(
          item.profileTrack.document,
          item.profileTrack.mimeType,
          handleProgress
        );
      }
      if (!url && item.resolveUrl) {
        url = await item.resolveUrl(handleProgress);
      }
      if (!url && item.profileTrack?.message?.rawMessage && this.urlLoader) {
        url = await this.urlLoader(item.profileTrack.message, handleProgress);
      }

      if (reqId !== this.loadRequestId) {
        return;
      }
      if (!url) {
        this.loadingProgress = null;
        this.emitError('Не удалось загрузить трек');
        return;
      }
      this.loadingProgress = 100;
      await this.playTrack({
        key: item.key,
        title: item.title,
        performer: item.performer,
        url,
        duration: item.duration,
        isVoice: false,
        coverUrl: item.coverUrl ?? null,
        ownsUrl: false,
      });

      // Asynchronously load real Telegram album cover (document.thumbs or embedded ID3) without blocking playback
      if ((this.coverLoader || item.resolveCover) && !item.coverUrl) {
        const currentKey = item.key;
        const loaderPromise = item.resolveCover
          ? item.resolveCover(url)
          : this.coverLoader!(item, url);
        loaderPromise
          .then((coverUrl) => {
            if (!coverUrl) return;
            item.coverUrl = coverUrl;
            const idx = this.playlist.findIndex((p) => p.key === currentKey);
            if (idx !== -1) {
              this.playlist = this.playlist.map((p, i) =>
                i === idx ? {...p, coverUrl} : p
              );
            }
            if (this.track?.key === currentKey) {
              this.track = {...this.track, coverUrl};
            }
            this.notify();
          })
          .catch(() => {});
      }
    } catch {
      if (reqId === this.loadRequestId) {
        this.error = 'Не удалось загрузить трек';
        this.buffering = false;
        this.loadingKey = null;
        this.loadingProgress = null;
      }
    } finally {
      if (reqId === this.loadRequestId) {
        this.loading = false;
        this.loadingProgress = null;
        if (!this.buffering) {
          this.loadingKey = null;
        }
        this.notify();
      }
    }
  }

  public async prevTrack(): Promise<void> {
    if (this.audio.currentTime > 3 && this.track && !this.track.isVoice) {
      this.seek(0);
      return;
    }
    if (this.shuffle && this.shuffleHistory.length > 0) {
      const prevKey = this.shuffleHistory.pop();
      const prevItem = this.playlist.find((p) => p.key === prevKey);
      if (prevItem) {
        await this.playMusicItem(prevItem);
        return;
      }
    }
    const idx = this.getCurrentPlaylistIndex();
    if (idx > 0) {
      await this.playMusicItem(this.playlist[idx - 1]);
      return;
    }
    if ((this.repeatMode === 'loop_all' || this.shuffle) && this.playlist.length > 0) {
      await this.playMusicItem(this.playlist[this.playlist.length - 1]);
    }
  }

  public async nextTrack(): Promise<void> {
    if (this.shuffle && this.playlist.length > 1) {
      const currentKey = this.track?.key;
      if (currentKey) {
        this.shuffleHistory.push(currentKey);
        if (this.shuffleHistory.length > 100) {
          this.shuffleHistory.shift();
        }
        this.shufflePlayed.add(currentKey);
      }
      let candidates = this.playlist.filter(
        (item) => item.key !== currentKey && !this.shufflePlayed.has(item.key)
      );
      if (candidates.length === 0) {
        this.shufflePlayed.clear();
        if (currentKey) this.shufflePlayed.add(currentKey);
        candidates = this.playlist.filter((item) => item.key !== currentKey);
      }
      if (candidates.length > 0) {
        const picked = candidates[Math.floor(Math.random() * candidates.length)];
        this.shufflePlayed.add(picked.key);
        await this.playMusicItem(picked);
        return;
      }
    }
    const idx = this.getCurrentPlaylistIndex();
    if (idx >= 0 && idx < this.playlist.length - 1) {
      await this.playMusicItem(this.playlist[idx + 1]);
      return;
    }
    if (this.repeatMode === 'loop_all' && this.playlist.length > 0) {
      await this.playMusicItem(this.playlist[0]);
    }
  }

  public togglePlayPause(): void {
    if (!this.track) return;
    if (this.audio.paused || this.fadingOut) {
      this.cancelFade(true);
      this.applyPlaybackRate();
      if (this.audio.paused) {
        if (this.audio.readyState < 3) {
          this.buffering = true;
          this.loadingKey = this.track.key;
        }
        this.notify();
        void this.audio.play().catch((err: unknown) => {
          this.buffering = false;
          if (!this.loading) this.loadingKey = null;
          if (err instanceof DOMException && err.name === 'AbortError') return;
          this.emitError('Не удалось воспроизвести аудио');
        });
        return;
      }
      this.notify();
      return;
    }
    this.pauseImmediate();
  }

  public togglePlayPauseImmediate(): void {
    if (!this.track) return;
    if (this.audio.paused || this.fadingOut) {
      this.cancelFade(true);
      this.applyPlaybackRate();
      if (this.audio.paused) {
        if (this.audio.readyState < 3) {
          this.buffering = true;
          this.loadingKey = this.track.key;
        }
        this.notify();
        void this.audio.play().catch((err: unknown) => {
          this.buffering = false;
          if (!this.loading) this.loadingKey = null;
          if (err instanceof DOMException && err.name === 'AbortError') return;
          this.emitError('Не удалось воспроизвести аудио');
        });
        return;
      }
      this.notify();
      return;
    }
    this.cancelFade(false);
    this.buffering = false;
    if (!this.loading) {
      this.loadingKey = null;
    }
    this.audio.pause();
    this.applyOutputGain(1);
    this.notify();
  }

  public playImmediate(): void {
    if (!this.track) return;
    if (this.audio.paused || this.fadingOut) {
      this.cancelFade(true);
      this.applyPlaybackRate();
      if (this.audio.paused) {
        if (this.audio.readyState < 3) {
          this.buffering = true;
          this.loadingKey = this.track.key;
        }
        this.notify();
        void this.audio.play().catch((err: unknown) => {
          this.buffering = false;
          if (!this.loading) this.loadingKey = null;
          if (err instanceof DOMException && err.name === 'AbortError') return;
          this.emitError('Не удалось воспроизвести аудио');
        });
        return;
      }
      this.notify();
    }
  }

  public pauseImmediate(): void {
    if (!this.track) return;
    if (!this.audio.paused || this.fadingOut) {
      this.cancelFade(false);
      this.buffering = false;
      if (!this.loading) {
        this.loadingKey = null;
      }
      this.audio.pause();
      this.applyOutputGain(1);
      this.notify();
    }
  }

  public isPlaying(): boolean {
    return Boolean(this.track && !this.audio.paused && !this.audio.ended && !this.fadingOut);
  }

  public pause(): void {
    this.pauseImmediate();
  }

  public seek(seconds: number): void {
    if (!this.track) return;
    const max = this.getSnapshot().duration;
    const clamped = Math.max(0, Math.min(seconds, max || seconds));
    if (!Number.isFinite(clamped)) return;
    if (this.audio.readyState === 0) {
      this.pendingSeekSeconds = clamped;
      this.pendingSeekFraction = null;
    } else {
      try {
        this.audio.currentTime = clamped;
      } catch {
        this.pendingSeekSeconds = clamped;
      }
    }
    this.notify();
  }

  public seekToFraction(fraction: number): void {
    if (!this.track) return;
    const clampedFrac = Math.max(0, Math.min(1, fraction));
    const duration = this.getSnapshot().duration;
    if (duration <= 0 || this.audio.readyState === 0) {
      this.pendingSeekFraction = clampedFrac;
      return;
    }
    this.seek(clampedFrac * duration);
  }

  public cyclePlaybackRate(): void {
    if (!this.track) return;
    const current = this.getActivePlaybackRate();
    const idx = PLAYBACK_RATES.indexOf(current);
    const next = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    if (this.track.isVoice) {
      this.voicePlaybackRate = next;
    } else {
      this.musicPlaybackRate = next;
    }
    this.applyPlaybackRate(next);
    this.notify();
  }

  public setRepeatMode(mode: RepeatMode): void {
    this.repeatMode = mode;
    try {
      localStorage.setItem(REPEAT_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
    this.notify();
  }

  public setShuffle(enabled: boolean): void {
    this.shuffle = enabled;
    if (enabled && this.track) {
      this.shufflePlayed.clear();
      this.shufflePlayed.add(this.track.key);
      this.shuffleHistory = [];
    }
    this.notify();
  }

  public toggleShuffle(): boolean {
    const next = !this.shuffle;
    this.setShuffle(next);
    return next;
  }

  public syncPlaylistTracks(items: MusicPlaylistItem[], meta?: PlaylistMeta): void {
    if (this.playlistMeta.sourceType !== 'playlist') return;
    this.playlist = items;
    if (meta) {
      this.playlistMeta = {...this.playlistMeta, ...meta};
    }
    this.notify();
  }

  public cycleRepeatMode(): RepeatMode {
    const idx = REPEAT_MODES.indexOf(this.repeatMode);
    const next = REPEAT_MODES[(idx + 1) % REPEAT_MODES.length];
    this.setRepeatMode(next);
    return next;
  }

  public setSleepTimer(minutes: number | null): void {
    if (this.sleepTimerId !== null) {
      clearTimeout(this.sleepTimerId);
      this.sleepTimerId = null;
    }
    if (!minutes || minutes <= 0) {
      this.sleepTimerEndsAt = null;
      this.notify();
      return;
    }
    const durationMs = Math.round(minutes * 60_000);
    this.sleepTimerEndsAt = Date.now() + durationMs;
    this.sleepTimerId = setTimeout(() => {
      this.sleepTimerId = null;
      this.sleepTimerEndsAt = null;
      if (this.track && !this.track.isVoice && !this.audio.paused && !this.fadingOut) {
        this.startMusicPauseFade();
      } else {
        this.notify();
      }
    }, durationMs);
    this.notify();
  }

  public stop(): void {
    if (this.sleepTimerId !== null) {
      clearTimeout(this.sleepTimerId);
      this.sleepTimerId = null;
    }
    this.sleepTimerEndsAt = null;
    this.cancelFade(true);
    this.loadRequestId += 1;
    this.pendingSeekSeconds = null;
    this.pendingSeekFraction = null;
    this.audio.pause();
    this.audio.removeAttribute('src');
    try {
      this.audio.load();
    } catch {
      // ignore
    }
    this.revokeOwnedUrl();
    this.track = null;
    this.musicPlaybackRate = 1;
    this.voicePlaybackRate = 1;
    this.applyPlaybackRate(1);
    this.playlist = [];
    this.playlistMeta = {};
    this.loading = false;
    this.buffering = false;
    this.loadingKey = null;
    this.error = null;
    this.notify();
  }

  /**
   * Lazily hooks a Web Audio API AnalyserNode onto the active <audio> element
   * so visualizers (e.g. album art beat pulse) can react to real audio energy.
   * Safe fallback: returns null if Web Audio is unavailable or blocked.
   */
  private lastResumeAttemptMs = 0;

  public getAudioAnalyser(): {
    analyser: AnalyserNode;
    data: Uint8Array<ArrayBuffer>;
  } | null {
    if (this.analyserInitFailed || typeof window === 'undefined') {
      return null;
    }
    if (this.analyser && this.freqData && this.audioCtx && this.mediaSource) {
      if (this.audioCtx.state === 'suspended' && !this.audio.paused) {
        const now = performance.now();
        if (now - this.lastResumeAttemptMs > 800) {
          this.lastResumeAttemptMs = now;
          void this.audioCtx.resume().catch(() => {});
        }
      }
      return {analyser: this.analyser, data: this.freqData};
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext?: typeof AudioContext})
          .webkitAudioContext;
      if (!AudioCtx) {
        this.analyserInitFailed = true;
        return null;
      }
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(this.audio);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.22;
      analyser.minDecibels = -84;
      analyser.maxDecibels = -10;
      const gainNode = ctx.createGain();
      gainNode.gain.value = this.currentFadeGain;
      source.connect(analyser);
      analyser.connect(gainNode);
      gainNode.connect(ctx.destination);
      try {
        this.audio.volume = 1;
      } catch {
        // ignore
      }
      const data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      this.audioCtx = ctx;
      this.mediaSource = source;
      this.analyser = analyser;
      this.gainNode = gainNode;
      this.freqData = data;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      return {analyser, data};
    } catch {
      this.analyserInitFailed = true;
      return null;
    }
  }
}

export const audioPlayer = new GlobalAudioPlayer();

export function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = (total % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}
