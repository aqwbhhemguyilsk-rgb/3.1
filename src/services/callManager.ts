import bigInt, {type BigInteger} from 'big-integer';
import {Api} from 'teleproto';
import type {
  CallState,
  ConferenceCallMessage,
  ConferenceParticipantInfo,
  VideoSource,
} from '../types/telegram';
import {telegramService} from './telegramClient';
import {recordLunaCallId, removeLunaCallId} from './storage';
import {audioPlayer} from './audioPlayer';
import {
  bigIntTo256Bytes,
  bytesEqual,
  bytesToBigInt,
  computeCallSharedAuthKey,
  computeKeyFingerprint,
  generateDhPair,
  sha256,
  toUint8Array,
  validateDhConfigParams,
  type DhPair,
} from './callCrypto';
import {computeCallVerificationEmojis} from '../data/callVerificationEmojis';
import {
  TG_CALLS_MAX_LAYER,
  TG_CALLS_MIN_LAYER,
  mapTelegramConnectionsToNative,
  nativeTgCalls,
} from './nativeTgCalls';
import {WebCallEngine, prepareRemoteAudioElement} from './webCallEngine';
import {unlockVoiceModAudioContext} from './voiceModService';
import {
  createConferenceCall,
  decryptConferenceMessagePayload,
  encryptConferenceMessagePayload,
  extractGroupCallPeerId,
  inviteConferenceCallParticipant,
  sendGroupCallEncryptedTextMessage,
} from './groupCallService';
import {groupCallEvents} from './groupCallEvents';
import {ensureMediaPermissions} from '../utils/permissions';
import type {PluginListenerHandle} from '@capacitor/core';

const RING_TIMEOUT_MS = 45_000;
const CONNECT_TIMEOUT_MS = 30_000;

export const NOT_LUNA_USER_MESSAGE =
  'Этот пользователь не использует клиент Luna. Звонки доступны только между пользователями Luna';

// 10.0.0 uses direct ExternalSignalingConnection (raw+ack) without dcSCTP framing,
// bridged in pure TypeScript to browser WebRTC (src/services/p2p/tgCallsSignaling.ts).
// 11.0.0+ requires SignalingSctpConnection which browsers cannot speak directly.
const WEB_CALLS_LIBRARY_VERSIONS: readonly string[] = ['10.0.0'];

const TG_CALLS_COMPAT_MAX_LAYER = 92;

function resolveCallProtocol(maxLayer = TG_CALLS_MAX_LAYER): Api.PhoneCallProtocol {
  return new Api.PhoneCallProtocol({
    udpP2p: true,
    udpReflector: true,
    minLayer: TG_CALLS_MIN_LAYER,
    maxLayer,
    libraryVersions: [...WEB_CALLS_LIBRARY_VERSIONS],
  });
}

function getRpcErrorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'errorMessage' in err) {
    return String((err as {errorMessage?: unknown}).errorMessage ?? '');
  }
  return err instanceof Error ? err.message : String(err ?? '');
}

async function invokeWithProtocolLayerFallback<T>(
  run: (protocol: Api.PhoneCallProtocol) => Promise<T>
): Promise<T> {
  try {
    return await run(resolveCallProtocol(TG_CALLS_MAX_LAYER));
  } catch (err) {
    const code = getRpcErrorMessage(err);
    if (/CALL_PROTOCOL_LAYER_INVALID/i.test(code)) {
      return await run(resolveCallProtocol(TG_CALLS_COMPAT_MAX_LAYER));
    }
    throw err;
  }
}

function selectNegotiatedWebCallVersion(
  protocol?: Api.TypePhoneCallProtocol | null
): string {
  if (protocol && 'libraryVersions' in protocol && Array.isArray(protocol.libraryVersions)) {
    for (const supported of WEB_CALLS_LIBRARY_VERSIONS) {
      if (protocol.libraryVersions.includes(supported)) {
        return supported;
      }
    }
  }
  return WEB_CALLS_LIBRARY_VERSIONS[0];
}

const IDLE_STATE: CallState = {
  status: 'idle',
  peerId: '',
  peerName: '',
  isIncoming: false,
  muted: false,
  speakerOn: true,
  isCameraOn: false,
  videoSource: 'none',
  remoteVideoSource: 'none',
  facingMode: 'user',
  remoteVideoEnabled: false,
  remoteMuted: false,
  cameraBusy: false,
  startedAt: null,
  error: null,
  notLunaUser: false,
  verificationEmojis: null,
  signalBars: undefined,
  engineMode: undefined,
  localStream: null,
  remoteStream: null,
  isConference: false,
  conferenceCallId: null,
  conferenceInviteLink: null,
  conferenceParticipants: [],
  conferenceMessages: [],
  conferenceBusy: false,
};

type CallListener = (state: CallState) => void;

function humanizeRpcCallError(
  err: unknown,
  context: 'outgoing' | 'incoming' = 'outgoing'
): string {
  const msg =
    err && typeof err === 'object' && 'errorMessage' in err
      ? String((err as {errorMessage?: unknown}).errorMessage ?? '')
      : err instanceof Error
        ? err.message
        : String(err ?? '');
  if (/USER_PRIVACY_RESTRICTED/i.test(msg)) {
    return 'Пользователь запретил звонки в настройках приватности.';
  }
  if (/CALL_PEER_INVALID|USER_IS_BLOCKED|PEER_ID_INVALID/i.test(msg)) {
    return context === 'incoming'
      ? 'Не удалось принять звонок от этого пользователя.'
      : 'Невозможно позвонить этому пользователю.';
  }
  if (/CALL_ALREADY_DECLINED|PHONE_CALL_ALREADY_DECLINED/i.test(msg)) {
    return 'Звонок уже отклонён.';
  }
  if (/CALL_ALREADY_ACCEPTED|PHONE_CALL_ALREADY_ACCEPTED/i.test(msg)) {
    return 'Звонок уже принят на другом устройстве.';
  }
  const protocolMatch = msg.match(/CALL_PROTOCOL_(FLAGS|LAYER|COMPAT_LAYER)_INVALID/i);
  if (protocolMatch) {
    const code = protocolMatch[0].toUpperCase();
    if (code === 'CALL_PROTOCOL_COMPAT_LAYER_INVALID') {
      return 'Несовместимый слой протокола звонка (CALL_PROTOCOL_COMPAT_LAYER_INVALID). Облегчённый мост поддерживает tgcalls 10.0.0 (P2P WebRTC).';
    }
    return `Ошибка протокола звонка (${code}).`;
  }
  if (/CALL_G_B_INVALID|CALL_G_A_HASH_INVALID|DH g_a hash mismatch|DH key fingerprint mismatch/i.test(msg)) {
    return 'Ошибка шифрования звонка. Попробуйте перезвонить.';
  }
  if (/PARTICIPANT_VERSION_OUTDATED/i.test(msg)) {
    return 'У собеседника устаревшая версия клиента.';
  }
  if (/FLOOD_WAIT/i.test(msg)) {
    return 'Слишком много попыток звонка. Подождите немного.';
  }
  if (/NETWORK|TIMEOUT|CONNECTION|NOT_INITED|DISCONNECTED/i.test(msg)) {
    return 'Проблема с подключением к Telegram.';
  }
  const clean = msg.trim();
  if (clean && !/^[A-Z0-9_]+$/.test(clean)) {
    return clean;
  }
  const fallback =
    context === 'incoming' ? 'Не удалось принять звонок' : 'Не удалось начать звонок';
  return clean ? `${fallback} (${clean}).` : `${fallback}.`;
}

function randomInt32(): number {
  const arr = new Int32Array(1);
  crypto.getRandomValues(arr);
  return Math.abs(arr[0]) || Math.floor(Math.random() * 0x7fffffff) || 1;
}

/**
 * Generates a warm Telegram-style dual-tone ringback WAV (440 Hz + 480 Hz, 1.05s on / 2.15s off)
 * in memory once so outgoing calls have authentic, steady "гудки" with zero external assets.
 */
function buildRingbackWavUrl(): string | null {
  if (typeof window === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return null;
  }
  try {
    const sampleRate = 16000;
    const totalSec = 3.2;
    const toneSec = 1.05;
    const numSamples = Math.floor(sampleRate * totalSec);
    const toneSamples = Math.floor(sampleRate * toneSec);
    const fadeInSamples = Math.floor(sampleRate * 0.025);
    const fadeOutSamples = Math.floor(sampleRate * 0.045);

    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);
    const writeStr = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true); // PCM format
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples * 2, true);

    for (let i = 0; i < toneSamples; i++) {
      const t = i / sampleRate;
      let env = 1;
      if (i < fadeInSamples) {
        env = 0.5 * (1 - Math.cos((Math.PI * i) / fadeInSamples));
      } else if (i > toneSamples - fadeOutSamples) {
        const rem = Math.max(0, toneSamples - i);
        env = 0.5 * (1 - Math.cos((Math.PI * rem) / fadeOutSamples));
      }
      // Classic warm dual-tone ringback with subtle soft harmonic
      const sig =
        0.52 * Math.sin(2 * Math.PI * 440 * t) +
        0.42 * Math.sin(2 * Math.PI * 480 * t) +
        0.06 * Math.sin(2 * Math.PI * 880 * t);
      const sample = Math.max(-1, Math.min(1, sig * env * 0.36));
      view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
    }

    const blob = new Blob([buffer], {type: 'audio/wav'});
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

class CallManager {
  private state: CallState = {...IDLE_STATE};
  private listeners = new Set<CallListener>();

  private myUserId: string | null = null;
  private callOwnerUserId: string | null = null;
  private activeCallId: string | null = null;
  private inputPhoneCall: Api.InputPhoneCall | null = null;
  private primaryConnectionId: BigInteger = bigInt.zero;
  private dhState: DhPair | null = null;
  private incomingGAHash: Uint8Array | null = null;

  private callGeneration = 0;
  private callActivated = false;
  private acceptingCall = false;
  private confirmingCall = false;
  private currentCallMarkedLuna = false;
  private isPolite = false;
  private callEndedListeners = new Set<
    (info: {
      peerId: string;
      callId: string | null;
      isLuna: boolean;
      ownerUserId: string | null;
    }) => void
  >();
  private isVideoCall = false;

  private rawSignalingQueue: Uint8Array[] = [];

  private ringTimer: number | null = null;
  private connectTimer: number | null = null;
  private endResetTimer: number | null = null;
  private errorClearTimer: number | null = null;

  private audioContext: AudioContext | null = null;
  private toneInterval: number | null = null;
  private toneToken = 0;
  private activeToneNodes: Array<{osc: OscillatorNode; gain: GainNode}> = [];
  private ringbackAudioEl: HTMLAudioElement | null = null;
  private ringbackWavUrl: string | null = null;
  private webEngine: WebCallEngine | null = null;
  private webCallActive = false;
  private webCallReady = false;
  private androidAudioSessionActive = false;
  private outgoingSignalingChain: Promise<void> = Promise.resolve();
  private nativeListenersBound = false;
  private nativeListenerHandles: PluginListenerHandle[] = [];
  private activeAuthKey: Uint8Array | null = null;
  private conferenceInputCall: Api.InputGroupCall | null = null;
  private conferenceInviteInFlight = new Set<string>();

  constructor() {
    void this.ensureAndroidAudioListeners();
    this.bindGroupCallEvents();
  }

  private bindGroupCallEvents(): void {
    groupCallEvents.onGroupCallParticipants((update) => {
      const activeConfId = this.state.conferenceCallId;
      if (!activeConfId || !this.state.isConference) return;
      const updateCallId =
        update.call instanceof Api.InputGroupCall ? update.call.id.toString() : '';
      if (!updateCallId || updateCallId !== activeConfId) return;

      const myId = this.myUserId || telegramService.getMyId() || '';
      const existing = [...(this.state.conferenceParticipants ?? [])];
      const byId = new Map<string, ConferenceParticipantInfo>();
      for (const p of existing) {
        byId.set(p.isSelf ? '__self__' : p.peerId, p);
      }

      for (const raw of update.participants ?? []) {
        if (!(raw instanceof Api.GroupCallParticipant)) continue;
        const pid = extractGroupCallPeerId(raw.peer);
        if (!pid) continue;
        const isSelf = Boolean(raw.self) || Boolean(myId && pid === myId);
        const key = isSelf ? '__self__' : pid;
        if (raw.left) {
          if (!isSelf) byId.delete(key);
          continue;
        }
        const prev = byId.get(key);
        const muted = Boolean(raw.muted);
        byId.set(key, {
          peerId: pid,
          name: prev?.name || `Участник ${pid}`,
          isSelf,
          invited: false,
          muted,
          status: isSelf ? 'self' : muted ? 'listening' : 'speaking',
        });
        if (!prev?.name) {
          void telegramService.getCachedUserDisplayName(pid).then((resolved) => {
            if (!resolved || !this.state.isConference || this.state.conferenceCallId !== activeConfId) {
              return;
            }
            const nextList = (this.state.conferenceParticipants ?? []).map((item) =>
              item.peerId === pid ? {...item, name: resolved} : item
            );
            this.emit({conferenceParticipants: nextList});
          });
        }
      }
      this.emit({conferenceParticipants: Array.from(byId.values())});
    });

    groupCallEvents.onGroupCallEncryptedMessage((update) => {
      const activeConfId = this.state.conferenceCallId;
      if (!activeConfId || !this.state.isConference || !this.activeAuthKey) return;
      const updateCallId =
        update.call instanceof Api.InputGroupCall ? update.call.id.toString() : '';
      if (!updateCallId || updateCallId !== activeConfId) return;

      const fromId = extractGroupCallPeerId(update.fromId);
      const myId = this.myUserId || telegramService.getMyId() || '';
      if (!fromId || (myId && fromId === myId)) return;

      const rawBytes = toUint8Array(update.encryptedMessage);
      void decryptConferenceMessagePayload(this.activeAuthKey, rawBytes).then(async (parsed) => {
        if (!parsed || this.state.conferenceCallId !== activeConfId) return;
        const text = typeof parsed.text === 'string' ? parsed.text.trim() : '';
        if (!text) return;
        const id =
          typeof parsed.id === 'string' && parsed.id
            ? parsed.id
            : `${fromId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        if ((this.state.conferenceMessages ?? []).some((m) => m.id === id)) return;
        const nameFromMsg =
          typeof parsed.fromName === 'string' && parsed.fromName.trim()
            ? parsed.fromName.trim()
            : '';
        const existingName =
          this.state.conferenceParticipants?.find((p) => p.peerId === fromId)?.name ||
          (fromId === this.state.peerId ? this.state.peerName : '');
        const fromName =
          nameFromMsg ||
          existingName ||
          (await telegramService.getCachedUserDisplayName(fromId)) ||
          `Участник ${fromId}`;
        const msg: ConferenceCallMessage = {
          id,
          fromPeerId: fromId,
          fromName,
          text,
          date:
            typeof parsed.date === 'number' && Number.isFinite(parsed.date)
              ? parsed.date
              : Math.floor(Date.now() / 1000),
          isSelf: false,
        };
        this.appendConferenceMessage(msg);
      });
    });
  }

  private appendConferenceMessage(msg: ConferenceCallMessage): void {
    const prev = this.state.conferenceMessages ?? [];
    if (prev.some((m) => m.id === msg.id)) return;
    const next = [...prev, msg].slice(-80);
    this.emit({conferenceMessages: next});
  }

  private getSelfDisplayName(): string {
    const me = telegramService.getCachedMe();
    if (!me) return 'Вы';
    const full = [me.firstName, me.lastName].filter(Boolean).join(' ').trim();
    return full || me.username || 'Вы';
  }

  private buildInitialConferenceParticipants(): ConferenceParticipantInfo[] {
    const myId = this.myUserId || telegramService.getMyId() || 'me';
    const selfName = this.getSelfDisplayName();
    const list: ConferenceParticipantInfo[] = [
      {
        peerId: myId,
        name: selfName,
        status: 'self',
        muted: this.state.muted,
        isSelf: true,
        invited: false,
      },
    ];
    if (this.state.peerId) {
      list.push({
        peerId: this.state.peerId,
        name: this.state.peerName || 'Собеседник',
        status: this.state.remoteMuted ? 'listening' : 'listening',
        muted: this.state.remoteMuted,
        isSelf: false,
        invited: false,
      });
    }
    return list;
  }

  private async ensureAndroidAudioListeners(): Promise<void> {
    if (this.nativeListenersBound || !nativeTgCalls.isAvailable()) return;
    this.nativeListenersBound = true;
    try {
      const hState = await nativeTgCalls.onStateChanged((ev) => {
        if (!this.activeCallId || ev.callId !== this.activeCallId) {
          return;
        }
        // Handle foreground notification Hangup button in WebRTC mode
        if (
          this.webCallActive &&
          ev.state === 'ended' &&
          ev.detail === 'notification_hangup'
        ) {
          this.discardCallWithReason(
            new Api.PhoneCallDiscardReasonHangup(),
            null,
            false,
            true
          );
        }
      });
      this.nativeListenerHandles.push(hState);
    } catch {
      this.nativeListenersBound = false;
    }
  }

  public getState(): CallState {
    return this.state;
  }

  public subscribe(listener: CallListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public onCallEnded(
    listener: (info: {
      peerId: string;
      callId: string | null;
      isLuna: boolean;
      ownerUserId: string | null;
    }) => void
  ): () => void {
    this.callEndedListeners.add(listener);
    return () => {
      this.callEndedListeners.delete(listener);
    };
  }

  private notifyCallEnded(
    peerId: string,
    callId: string | null,
    isLuna: boolean,
    ownerUserId: string | null
  ): void {
    if (!peerId) return;
    for (const listener of this.callEndedListeners) {
      try {
        listener({peerId, callId, isLuna, ownerUserId});
      } catch {
        // ignore listener errors
      }
    }
  }

  private emit(patch: Partial<CallState>): void {
    this.state = {...this.state, ...patch};
    for (const listener of this.listeners) {
      try {
        listener(this.state);
      } catch {
        // ignore listener errors
      }
    }
  }

  private showTransientError(msg: string, durationMs = 4000): void {
    if (this.errorClearTimer !== null) {
      window.clearTimeout(this.errorClearTimer);
      this.errorClearTimer = null;
    }
    this.emit({error: msg});
    const gen = this.callGeneration;
    this.errorClearTimer = window.setTimeout(() => {
      this.errorClearTimer = null;
      if (gen === this.callGeneration && this.state.error === msg) {
        this.emit({error: null});
      }
    }, durationMs);
  }

  public setMyUserId(userId: string | null): void {
    this.myUserId = userId ? userId.toString() : null;
  }

  public isCallActive(): boolean {
    return (
      this.state.status !== 'idle' &&
      this.state.status !== 'ended' &&
      this.state.status !== 'failed'
    );
  }

  public getCallOwnerUserId(): string | null {
    return this.callOwnerUserId;
  }

  public isCallOwnedBy(userId: string | null | undefined): boolean {
    if (!this.isCallActive()) return false;
    if (!userId) return true;
    return !this.callOwnerUserId || this.callOwnerUserId === userId.toString();
  }

  // ==================== AUDIO & RINGTONE ====================

  public unlockAudioContext(): void {
    if (typeof window === 'undefined') return;
    prepareRemoteAudioElement();
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
      if (!Ctx) return;
      if (!this.audioContext || this.audioContext.state === 'closed') {
        this.audioContext = new Ctx();
      }
      const ctx = this.audioContext;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      // Play a 1-sample silent buffer synchronously inside the user gesture to permanently unlock Web Audio
      try {
        const silent = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = silent;
        src.connect(ctx.destination);
        src.start(0);
      } catch {
        // ignore
      }
    } catch {
      // ignore
    }
  }

  private getOrCreateRingbackAudio(): HTMLAudioElement | null {
    if (typeof document === 'undefined') return null;
    if (!this.ringbackAudioEl) {
      if (!this.ringbackWavUrl) {
        this.ringbackWavUrl = buildRingbackWavUrl();
      }
      if (!this.ringbackWavUrl) return null;
      const el = document.createElement('audio');
      el.src = this.ringbackWavUrl;
      el.loop = true;
      el.preload = 'auto';
      el.setAttribute('playsinline', 'true');
      el.volume = 0.85;
      el.muted = false;
      el.style.display = 'none';
      document.body.appendChild(el);
      this.ringbackAudioEl = el;
    }
    return this.ringbackAudioEl;
  }

  private playNote(
    freq: number,
    startOffsetSec: number,
    durationSec: number,
    gainPeak: number,
    target?: AudioNode
  ): void {
    const ctx = this.audioContext;
    if (!ctx || ctx.state === 'closed') return;
    try {
      const now = ctx.currentTime + startOffsetSec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.025);
      gain.gain.setValueAtTime(gainPeak, Math.max(now + 0.03, now + durationSec - 0.045));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
      osc.connect(gain);
      gain.connect(target ?? ctx.destination);
      const nodeEntry = {osc, gain};
      this.activeToneNodes.push(nodeEntry);
      osc.onended = () => {
        const idx = this.activeToneNodes.indexOf(nodeEntry);
        if (idx >= 0) this.activeToneNodes.splice(idx, 1);
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // ignore
        }
      };
      osc.start(now);
      osc.stop(now + durationSec + 0.03);
    } catch {
      // ignore audio errors
    }
  }

  private startWebAudioToneLoop(kind: 'incoming' | 'ringback', token: number): void {
    const playBurst = () => {
      if (token !== this.toneToken) return;
      const ctx = this.audioContext;
      if (!ctx || ctx.state === 'closed') return;
      const emit = () => {
        if (token !== this.toneToken || !this.audioContext || this.audioContext.state !== 'running') {
          return;
        }
        if (kind === 'incoming') {
          this.playNote(523.25, 0.0, 0.28, 0.14);
          this.playNote(659.25, 0.22, 0.28, 0.14);
          this.playNote(783.99, 0.44, 0.48, 0.12);
        } else {
          // Warm dual-tone ringback matching real Telegram outgoing call "гудки"
          this.playNote(440, 0.0, 1.05, 0.14);
          this.playNote(480, 0.0, 1.05, 0.11);
        }
      };
      if (ctx.state === 'suspended') {
        void ctx.resume().then(emit).catch(() => {});
        return;
      }
      emit();
    };

    playBurst();
    this.toneInterval = window.setInterval(playBurst, kind === 'incoming' ? 2400 : 3200);
  }

  private startRingtone(kind: 'incoming' | 'ringback'): void {
    this.stopRingtone();
    const token = ++this.toneToken;
    this.unlockAudioContext();

    if (kind === 'ringback') {
      const el = this.getOrCreateRingbackAudio();
      if (el) {
        try {
          el.muted = false;
          el.volume = 0.85;
          el.currentTime = 0;
          const playPromise = el.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            void playPromise.catch(() => {
              if (token !== this.toneToken) return;
              this.startWebAudioToneLoop('ringback', token);
            });
          }
          return;
        } catch {
          // fall through to Web Audio fallback
        }
      }
    }

    this.startWebAudioToneLoop(kind, token);
  }

  private stopRingtone(): void {
    this.toneToken += 1;
    if (this.toneInterval !== null) {
      window.clearInterval(this.toneInterval);
      this.toneInterval = null;
    }
    if (this.ringbackAudioEl) {
      try {
        this.ringbackAudioEl.pause();
        this.ringbackAudioEl.currentTime = 0;
      } catch {
        // ignore
      }
    }
    const nodes = this.activeToneNodes.splice(0);
    for (const {osc, gain} of nodes) {
      try {
        osc.onended = null;
        const ctx = this.audioContext;
        if (ctx && ctx.state === 'running') {
          gain.gain.cancelScheduledValues(ctx.currentTime);
          gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.02);
          osc.stop(ctx.currentTime + 0.025);
        } else {
          osc.stop();
        }
      } catch {
        // ignore
      }
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        // ignore
      }
    }
  }

  // ==================== TIMERS ====================

  private clearTimers(): void {
    if (this.ringTimer !== null) {
      window.clearTimeout(this.ringTimer);
      this.ringTimer = null;
    }
    if (this.connectTimer !== null) {
      window.clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
    if (this.endResetTimer !== null) {
      window.clearTimeout(this.endResetTimer);
      this.endResetTimer = null;
    }
    if (this.errorClearTimer !== null) {
      window.clearTimeout(this.errorClearTimer);
      this.errorClearTimer = null;
    }
  }

  // ==================== MTPROTO UPDATE HANDLERS ====================

  public async handleUpdatePhoneCall(
    update: Api.UpdatePhoneCall,
    accountUserId?: string | null
  ): Promise<void> {
    const phoneCall = update.phoneCall;
    if (!phoneCall) return;
    const normalizedAccountId = accountUserId ? accountUserId.toString() : null;

    if (phoneCall instanceof Api.PhoneCallRequested) {
      const callId = phoneCall.id.toString();
      const isBusy =
        this.state.status !== 'idle' &&
        this.state.status !== 'failed' &&
        this.state.status !== 'ended' &&
        this.activeCallId !== callId;

      const inputPeer = new Api.InputPhoneCall({
        id: phoneCall.id,
        accessHash: phoneCall.accessHash,
      });

      if (isBusy) {
        void telegramService.discardPhoneCall(
          inputPeer,
          0,
          new Api.PhoneCallDiscardReasonBusy(),
          bigInt.zero,
          Boolean(phoneCall.video),
          normalizedAccountId
        );
        return;
      }

      if (this.activeCallId === callId) {
        return;
      }

      this.cleanupMediaAndPc();
      this.clearTimers();
      this.callGeneration += 1;
      const gen = this.callGeneration;
      this.callOwnerUserId = normalizedAccountId ?? this.myUserId;
      telegramService.pinCurrentClientForCall(this.callOwnerUserId);
      this.activeCallId = callId;
      this.inputPhoneCall = inputPeer;
      this.primaryConnectionId = bigInt.zero;
      this.incomingGAHash = toUint8Array(phoneCall.gAHash).slice();
      this.dhState = null;
      this.callActivated = false;
      this.acceptingCall = false;
      this.confirmingCall = false;
      this.currentCallMarkedLuna = false;
      this.isPolite = true;
      this.isVideoCall = Boolean(phoneCall.video);
      this.rawSignalingQueue = [];

      const adminId = phoneCall.adminId.toString();
      this.emit({
        ...IDLE_STATE,
        status: 'incoming',
        peerId: adminId,
        peerName: 'Пользователь',
        isIncoming: true,
      });

      this.startRingtone('incoming');
      void telegramService.receivedPhoneCall(inputPeer, this.callOwnerUserId);

      const resolvedName = await telegramService.getCachedUserDisplayName(
        adminId,
        this.callOwnerUserId
      );
      if (gen === this.callGeneration && this.activeCallId === callId && resolvedName) {
        this.emit({peerName: resolvedName});
      }

      this.ringTimer = window.setTimeout(() => {
        if (
          gen === this.callGeneration &&
          this.state.status === 'incoming' &&
          this.activeCallId === callId
        ) {
          this.discardCallWithReason(
            new Api.PhoneCallDiscardReasonMissed(),
            'Пропущенный звонок'
          );
        }
      }, RING_TIMEOUT_MS);
      return;
    }

    if (
      normalizedAccountId &&
      this.callOwnerUserId &&
      normalizedAccountId !== this.callOwnerUserId
    ) {
      return;
    }

    if (phoneCall instanceof Api.PhoneCallWaiting) {
      const callId = phoneCall.id.toString();
      if (this.activeCallId !== callId) return;
      this.inputPhoneCall = new Api.InputPhoneCall({
        id: phoneCall.id,
        accessHash: phoneCall.accessHash,
      });
      if (this.state.status === 'requesting') {
        this.emit({status: 'ringing', error: null, notLunaUser: false});
        this.startRingtone('ringback');
      }
      return;
    }

    if (phoneCall instanceof Api.PhoneCallAccepted) {
      const callId = phoneCall.id.toString();
      // CRITICAL: Callee (isPolite === true) MUST NEVER process PhoneCallAccepted or invoke confirmCall!
      // Telegram may echo UpdatePhoneCall(PhoneCallAccepted) back to the callee's own session.
      if (
        this.isPolite ||
        this.confirmingCall ||
        this.callActivated ||
        this.activeCallId !== callId ||
        !this.dhState ||
        !this.inputPhoneCall
      ) {
        return;
      }
      const gen = this.callGeneration;
      this.confirmingCall = true;
      try {
        const authKey = computeCallSharedAuthKey(
          toUint8Array(phoneCall.gB),
          this.dhState.aBigInt,
          this.dhState.p
        );
        const keyFingerprint = await computeKeyFingerprint(authKey);
        if (gen !== this.callGeneration || this.activeCallId !== callId) return;

        this.stopRingtone();
        this.emit({status: 'connecting', error: null, notLunaUser: false});

        const confirmed = await invokeWithProtocolLayerFallback((protocol) =>
          telegramService.confirmPhoneCall(
            this.inputPhoneCall!,
            this.dhState!.gABytes,
            keyFingerprint,
            protocol,
            this.callOwnerUserId
          )
        );
        if (gen !== this.callGeneration || this.activeCallId !== callId) return;

        if (confirmed.phoneCall instanceof Api.PhoneCall) {
          await this.activateConfirmedCall(gen, confirmed.phoneCall, authKey);
        } else if (confirmed.phoneCall instanceof Api.PhoneCallDiscarded) {
          this.finishCall('Звонок завершён', 'ended', true);
        }
      } catch (err) {
        if (gen !== this.callGeneration) return;
        this.discardCallWithReason(
          new Api.PhoneCallDiscardReasonHangup(),
          humanizeRpcCallError(err)
        );
      } finally {
        if (gen === this.callGeneration) {
          this.confirmingCall = false;
        }
      }
      return;
    }

    if (phoneCall instanceof Api.PhoneCall) {
      const callId = phoneCall.id.toString();
      if (this.activeCallId !== callId || this.callActivated) return;
      const gen = this.callGeneration;
      await this.handleConfirmedPhoneCall(gen, phoneCall);
      return;
    }

    if (phoneCall instanceof Api.PhoneCallDiscarded) {
      const callId = phoneCall.id.toString();
      if (!this.activeCallId || this.activeCallId !== callId) return;
      const reason = phoneCall.reason;
      let msg: string | null = null;
      if (reason instanceof Api.PhoneCallDiscardReasonBusy) {
        msg = 'Собеседник занят';
      } else if (reason instanceof Api.PhoneCallDiscardReasonMissed) {
        msg = this.state.isIncoming ? 'Пропущенный звонок' : 'Нет ответа';
      } else if (reason instanceof Api.PhoneCallDiscardReasonDisconnect) {
        msg = 'Соединение прервано';
      } else if (this.state.status === 'incoming' || this.state.status === 'ringing') {
        msg = 'Звонок отклонён';
      }
      this.finishCall(msg, 'ended', true);
    }
  }

  public handleUpdatePhoneCallSignalingData(
    update: Api.UpdatePhoneCallSignalingData,
    accountUserId?: string | null
  ): void {
    const normalizedAccountId = accountUserId ? accountUserId.toString() : null;
    if (
      normalizedAccountId &&
      this.callOwnerUserId &&
      normalizedAccountId !== this.callOwnerUserId
    ) {
      return;
    }
    const callId = update.phoneCallId?.toString();
    if (!callId || !this.activeCallId || callId !== this.activeCallId) {
      return;
    }
    const rawData = toUint8Array(update.data);
    if (rawData.length === 0) return;

    if (this.webCallActive && this.webCallReady && this.webEngine) {
      void this.webEngine.receiveSignalingData(callId, rawData);
      return;
    }

    this.rawSignalingQueue.push(rawData);
  }

  // ==================== CALL ACTIONS ====================

  public async startOutgoingCall(
    peerId: string,
    peerName: string,
    withVideo = false
  ): Promise<void> {
    if (!peerId) return;
    if (
      this.state.status !== 'idle' &&
      this.state.status !== 'failed' &&
      this.state.status !== 'ended'
    ) {
      return;
    }

    audioPlayer.pause();
    this.unlockAudioContext();
    unlockVoiceModAudioContext();
    this.cleanupMediaAndPc();
    this.clearTimers();

    this.callGeneration += 1;
    const gen = this.callGeneration;
    this.callOwnerUserId = this.myUserId;
    telegramService.pinCurrentClientForCall(this.callOwnerUserId);
    this.activeCallId = null;
    this.inputPhoneCall = null;
    this.primaryConnectionId = bigInt.zero;
    this.dhState = null;
    this.incomingGAHash = null;
    this.callActivated = false;
    this.acceptingCall = false;
    this.confirmingCall = false;
    this.currentCallMarkedLuna = false;
    this.isPolite = false;
    this.isVideoCall = withVideo;
    this.rawSignalingQueue = [];

    this.emit({
      ...IDLE_STATE,
      status: 'requesting',
      peerId,
      peerName: peerName || 'Пользователь',
      isIncoming: false,
      notLunaUser: false,
      error: null,
    });

    try {
      if (!WebCallEngine.isSupported()) {
        this.emit({engineMode: 'unavailable'});
        this.finishCall(
          'Ваше устройство или браузер не поддерживает WebRTC или WebCrypto для звонков.',
          'failed',
          false
        );
        return;
      }

      if (nativeTgCalls.isAvailable()) {
        const perm = await ensureMediaPermissions({video: withVideo, audio: true});
        if (gen !== this.callGeneration) return;
        if (perm === 'denied' || perm === 'permanently_denied') {
          this.finishCall(
            'Нет доступа к микрофону. Разрешите доступ в настройках приложения.',
            'failed',
            false
          );
          return;
        }
      }

      const dhConfig = await telegramService.getDhConfig(this.callOwnerUserId);
      if (gen !== this.callGeneration) return;
      if (!dhConfig) {
        throw new Error('Не удалось получить DH-параметры Telegram.');
      }
      const dhValidation = validateDhConfigParams(dhConfig.p, dhConfig.g);
      if (!dhValidation.ok) {
        throw new Error(`Небезопасные DH-параметры Telegram (${dhValidation.reason}).`);
      }
      const dh = await generateDhPair(dhConfig.p, dhConfig.g, dhConfig.random);
      if (gen !== this.callGeneration) return;
      this.dhState = dh;

      const res = await invokeWithProtocolLayerFallback((protocol) =>
        telegramService.requestPhoneCall(
          peerId,
          randomInt32(),
          dh.gAHash,
          protocol,
          withVideo
        )
      );
      if (gen !== this.callGeneration) {
        const pcObj = res.phoneCall;
        if (
          pcObj instanceof Api.PhoneCallWaiting ||
          pcObj instanceof Api.PhoneCallRequested ||
          pcObj instanceof Api.PhoneCallAccepted ||
          pcObj instanceof Api.PhoneCall
        ) {
          void telegramService.discardPhoneCall(
            new Api.InputPhoneCall({id: pcObj.id, accessHash: pcObj.accessHash}),
            0,
            new Api.PhoneCallDiscardReasonHangup(),
            bigInt.zero,
            withVideo,
            this.callOwnerUserId
          );
        }
        return;
      }

      const pcObj = res.phoneCall;
      if (pcObj instanceof Api.PhoneCallWaiting) {
        this.activeCallId = pcObj.id.toString();
        this.currentCallMarkedLuna = true;
        recordLunaCallId(this.activeCallId, this.callOwnerUserId ?? this.myUserId ?? undefined);
        this.inputPhoneCall = new Api.InputPhoneCall({
          id: pcObj.id,
          accessHash: pcObj.accessHash,
        });
        this.emit({status: 'ringing', error: null, notLunaUser: false});
        this.startRingtone('ringback');
        this.ringTimer = window.setTimeout(() => {
          if (
            gen === this.callGeneration &&
            (this.state.status === 'ringing' || this.state.status === 'requesting')
          ) {
            this.discardCallWithReason(
              new Api.PhoneCallDiscardReasonMissed(),
              'Нет ответа'
            );
          }
        }, RING_TIMEOUT_MS);
      } else if (pcObj instanceof Api.PhoneCallDiscarded) {
        this.finishCall('Звонок отклонён', 'ended', true);
      }
    } catch (err) {
      if (gen !== this.callGeneration) return;
      this.finishCall(humanizeRpcCallError(err), 'failed', false);
    }
  }

  private async handleConfirmedPhoneCall(
    gen: number,
    phoneCall: Api.PhoneCall
  ): Promise<void> {
    const callId = phoneCall.id.toString();
    if (this.activeCallId !== callId || this.callActivated) return;
    try {
      if (!this.dhState) return;
      const gAOrBBytes = toUint8Array(phoneCall.gAOrB).slice();
      // Callee verifies g_a hash received earlier in PhoneCallRequested
      if (this.isPolite && this.incomingGAHash) {
        let hashOk = bytesEqual(await sha256(gAOrBBytes), this.incomingGAHash);
        if (!hashOk && gAOrBBytes.length !== 256) {
          const padded = new Uint8Array(bigIntTo256Bytes(bytesToBigInt(gAOrBBytes)));
          hashOk = bytesEqual(await sha256(padded), this.incomingGAHash);
        }
        if (!hashOk) {
          throw new Error('DH g_a hash mismatch');
        }
      }
      const authKey = computeCallSharedAuthKey(
        gAOrBBytes,
        this.dhState.aBigInt,
        this.dhState.p
      );
      const expectedFp = await computeKeyFingerprint(authKey);
      if (
        phoneCall.keyFingerprint &&
        expectedFp.toString() !== phoneCall.keyFingerprint.toString()
      ) {
        throw new Error('DH key fingerprint mismatch');
      }
      if (gen !== this.callGeneration || this.activeCallId !== callId) return;

      await this.activateConfirmedCall(gen, phoneCall, authKey);
    } catch (err) {
      if (gen !== this.callGeneration) return;
      console.warn('[LunaCall] Error confirming call:', err);
      this.discardCallWithReason(
        new Api.PhoneCallDiscardReasonHangup(),
        humanizeRpcCallError(err, this.isPolite ? 'incoming' : 'outgoing')
      );
    }
  }

  public async acceptIncomingCall(): Promise<void> {
    if (
      this.acceptingCall ||
      this.state.status !== 'incoming' ||
      !this.activeCallId ||
      !this.inputPhoneCall
    ) {
      return;
    }

    this.acceptingCall = true;
    audioPlayer.pause();
    this.unlockAudioContext();
    unlockVoiceModAudioContext();
    this.stopRingtone();
    if (this.ringTimer !== null) {
      window.clearTimeout(this.ringTimer);
      this.ringTimer = null;
    }

    const gen = this.callGeneration;
    const callId = this.activeCallId;
    const inputPeer = this.inputPhoneCall;
    this.emit({status: 'connecting', error: null});

    if (!WebCallEngine.isSupported()) {
      this.acceptingCall = false;
      this.emit({engineMode: 'unavailable'});
      this.discardCallWithReason(
        new Api.PhoneCallDiscardReasonHangup(),
        'Ваше устройство или браузер не поддерживает WebRTC или WebCrypto для звонков.'
      );
      return;
    }

    try {
      if (nativeTgCalls.isAvailable()) {
        const perm = await ensureMediaPermissions({video: this.isVideoCall, audio: true});
        if (gen !== this.callGeneration || this.activeCallId !== callId) return;
        if (perm === 'denied' || perm === 'permanently_denied') {
          this.discardCallWithReason(
            new Api.PhoneCallDiscardReasonHangup(),
            'Нет доступа к микрофону. Разрешите доступ в настройках приложения.'
          );
          return;
        }
      }

      const dhConfig = await telegramService.getDhConfig(this.callOwnerUserId);
      if (gen !== this.callGeneration || this.activeCallId !== callId) return;
      if (!dhConfig) {
        throw new Error('Не удалось получить DH-параметры Telegram.');
      }
      const dhValidation = validateDhConfigParams(dhConfig.p, dhConfig.g);
      if (!dhValidation.ok) {
        throw new Error(`Небезопасные DH-параметры Telegram (${dhValidation.reason}).`);
      }
      const dh = await generateDhPair(dhConfig.p, dhConfig.g, dhConfig.random);
      if (gen !== this.callGeneration || this.activeCallId !== callId) return;
      this.dhState = dh;

      let acceptedRes: Api.phone.PhoneCall | null = null;
      let currentDh = dh;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          acceptedRes = await invokeWithProtocolLayerFallback((protocol) =>
            telegramService.acceptPhoneCall(
              inputPeer,
              Buffer.from(currentDh.gABytes),
              protocol,
              this.callOwnerUserId
            )
          );
          break;
        } catch (acceptErr) {
          const errMsg =
            acceptErr && typeof acceptErr === 'object' && 'errorMessage' in acceptErr
              ? String((acceptErr as {errorMessage?: unknown}).errorMessage ?? '')
              : acceptErr instanceof Error
                ? acceptErr.message
                : String(acceptErr ?? '');
          if (/CALL_ALREADY_ACCEPTED/i.test(errMsg)) {
            // Wait for Telegram's PhoneCall confirmation update
            console.warn('[LunaCall] Call already accepted, waiting for confirmation');
            break;
          }
          if (attempt === 0 && /CALL_G_B_INVALID/i.test(errMsg)) {
            const retryDh = await generateDhPair(dhConfig.p, dhConfig.g, new Uint8Array(0));
            if (gen !== this.callGeneration || this.activeCallId !== callId) return;
            currentDh = retryDh;
            this.dhState = retryDh;
            continue;
          }
          throw acceptErr;
        }
      }
      if (gen !== this.callGeneration || this.activeCallId !== callId) return;

      if (this.connectTimer === null) {
        this.connectTimer = window.setTimeout(() => {
          if (gen === this.callGeneration && this.state.status === 'connecting') {
            this.discardCallWithReason(
              new Api.PhoneCallDiscardReasonDisconnect(),
              'Не удалось установить соединение.'
            );
          }
        }, CONNECT_TIMEOUT_MS);
      }

      const returnedCall = acceptedRes?.phoneCall;
      if (returnedCall instanceof Api.PhoneCallAccepted) {
        this.inputPhoneCall = new Api.InputPhoneCall({
          id: returnedCall.id,
          accessHash: returnedCall.accessHash,
        });
      } else if (returnedCall instanceof Api.PhoneCall) {
        await this.handleConfirmedPhoneCall(gen, returnedCall);
      } else if (returnedCall instanceof Api.PhoneCallDiscarded) {
        const reason = returnedCall.reason;
        let msg = 'Звонок отклонён';
        if (reason instanceof Api.PhoneCallDiscardReasonBusy) {
          msg = 'Собеседник занят';
        } else if (reason instanceof Api.PhoneCallDiscardReasonMissed) {
          msg = 'Пропущенный звонок';
        } else if (reason instanceof Api.PhoneCallDiscardReasonDisconnect) {
          msg = 'Соединение прервано';
        }
        this.finishCall(msg, 'ended', true);
      }
    } catch (err) {
      if (gen !== this.callGeneration) return;
      console.warn('[LunaCall] acceptIncomingCall failed:', err);
      this.discardCallWithReason(
        new Api.PhoneCallDiscardReasonHangup(),
        humanizeRpcCallError(err, 'incoming')
      );
    } finally {
      if (gen === this.callGeneration) {
        this.acceptingCall = false;
      }
    }
  }

  private async activateConfirmedCall(
    gen: number,
    phoneCall: Api.PhoneCall,
    authKey: Uint8Array
  ): Promise<void> {
    if (this.callActivated) return;
    this.callActivated = true;

    const callId = phoneCall.id.toString();
    this.inputPhoneCall = new Api.InputPhoneCall({
      id: phoneCall.id,
      accessHash: phoneCall.accessHash,
    });
    const firstConn = phoneCall.connections?.[0];
    this.primaryConnectionId =
      firstConn && 'id' in firstConn && firstConn.id ? firstConn.id : bigInt.zero;

    if (this.ringTimer !== null) {
      window.clearTimeout(this.ringTimer);
      this.ringTimer = null;
    }

    // Вычисляем 4 официальных эмодзи верификации Telegram: SHA-256(authKey || g_a)
    // g_a всегда берётся у инициатора звонка (у звонящего — свой gA, у принимающего — phoneCall.gAOrB).
    let verificationEmojis: [string, string, string, string] | null = null;
    try {
      const rawGA = this.isPolite
        ? toUint8Array(phoneCall.gAOrB)
        : this.dhState
          ? toUint8Array(this.dhState.gABytes)
          : new Uint8Array(0);
      const gA256 =
        rawGA.byteLength === 256
          ? rawGA
          : rawGA.byteLength > 0 && rawGA.byteLength < 256
            ? new Uint8Array(bigIntTo256Bytes(bytesToBigInt(rawGA)))
            : null;
      if (gA256 && authKey.byteLength === 256) {
        verificationEmojis = await computeCallVerificationEmojis(authKey, gA256);
      }
    } catch (emojiErr) {
      console.warn('[LunaCall] Emoji fingerprint calculation failed:', emojiErr);
    }
    if (gen !== this.callGeneration || this.activeCallId !== callId) return;

    if (!WebCallEngine.isSupported()) {
      this.emit({
        engineMode: 'unavailable',
        verificationEmojis,
        notLunaUser: false,
      });
      this.discardCallWithReason(
        new Api.PhoneCallDiscardReasonHangup(),
        'Ваше устройство или браузер не поддерживает WebRTC или WebCrypto для звонков.'
      );
      return;
    }

    const peerVersions =
      phoneCall.protocol &&
      'libraryVersions' in phoneCall.protocol &&
      Array.isArray(phoneCall.protocol.libraryVersions)
        ? phoneCall.protocol.libraryVersions
        : [];
    const webVersion = selectNegotiatedWebCallVersion(phoneCall.protocol);
    if (peerVersions.length > 0 && !peerVersions.includes(webVersion)) {
      const peerList = peerVersions.slice(0, 6).join(', ');
      this.emit({
        engineMode: 'unavailable',
        verificationEmojis,
        notLunaUser: false,
      });
      this.discardCallWithReason(
        new Api.PhoneCallDiscardReasonHangup(),
        `Клиент собеседника не поддерживает tgcalls ${webVersion} (поддерживаемые: ${peerList}).`,
        false
      );
      return;
    }

    this.activeAuthKey = new Uint8Array(authKey);
    await this.ensureAndroidAudioListeners();
    const connections = mapTelegramConnectionsToNative(phoneCall.connections);
    const engine = new WebCallEngine();
    this.webEngine = engine;
    this.webCallActive = true;
    this.webCallReady = false;
    this.outgoingSignalingChain = Promise.resolve();

    if (nativeTgCalls.isAvailable()) {
      this.androidAudioSessionActive = true;
      await Promise.race([
        nativeTgCalls.prepareAudioSession({
          callId,
          route: this.isVideoCall ? 'speaker' : 'earpiece',
          isVideo: this.isVideoCall,
          peerName: this.state.peerName || 'Звонок',
        }),
        new Promise<void>((resolve) => {
          window.setTimeout(resolve, 1500);
        }),
      ]);
      if (gen !== this.callGeneration || this.activeCallId !== callId) {
        return;
      }
    }

    this.emit({
      status: 'connecting',
      engineMode: 'web',
      verificationEmojis,
      notLunaUser: false,
      error: null,
      speakerOn: this.isVideoCall || !nativeTgCalls.isAvailable(),
    });

    try {
      await engine.start({
        callId,
        isOutgoing: !this.isPolite,
        authKey,
        version: webVersion,
        connections,
        isVideo: this.isVideoCall,
        callbacks: {
          onSignalingData: (data) => {
            this.outgoingSignalingChain = this.outgoingSignalingChain
              .then(async () => {
                if (!this.webCallActive || this.activeCallId !== callId || !this.inputPhoneCall) {
                  return;
                }
                await telegramService.sendPhoneCallSignalingData(
                  this.inputPhoneCall,
                  data,
                  this.callOwnerUserId
                );
              })
              .catch(() => {});
          },
          onStateChanged: (state, detail) => {
            if (!this.webCallActive || this.activeCallId !== callId) return;
            if (state === 'established') {
              if (this.connectTimer !== null) {
                window.clearTimeout(this.connectTimer);
                this.connectTimer = null;
              }
              if (this.androidAudioSessionActive) {
                void nativeTgCalls.updateAudioSessionState({state: 'established'});
              }
              if (this.state.status !== 'connected') {
                this.stopRingtone();
                this.emit({
                  status: 'connected',
                  startedAt: this.state.startedAt ?? Date.now(),
                  error: null,
                  notLunaUser: false,
                });
              } else if (this.state.error) {
                this.emit({error: null});
              }
            } else if (state === 'reconnecting') {
              if (this.androidAudioSessionActive) {
                void nativeTgCalls.updateAudioSessionState({state: 'reconnecting'});
              }
              this.emit({signalBars: 1});
              this.showTransientError(detail || 'Плохое соединение', 6000);
            } else if (state === 'failed') {
              const isNotLuna = detail === NOT_LUNA_USER_MESSAGE;
              if (isNotLuna) {
                this.finishCall(detail, 'failed', false, true);
              } else {
                this.finishCall(
                  detail || 'Не удалось установить соединение.',
                  'failed',
                  false,
                  false
                );
              }
            }
          },
          onSignalBars: (bars) => {
            if (!this.webCallActive || this.activeCallId !== callId) return;
            this.emit({signalBars: bars});
          },
          onStreamsChanged: (localStream, remoteStream) => {
            if (!this.webCallActive || this.activeCallId !== callId) return;
            this.emit({localStream, remoteStream});
          },
          onRemoteMediaState: (videoEnabled, videoSource, muted) => {
            if (!this.webCallActive || this.activeCallId !== callId) return;
            const patch: Partial<CallState> = {
              remoteVideoEnabled: videoEnabled,
              remoteVideoSource: videoSource,
            };
            if (typeof muted === 'boolean') {
              patch.remoteMuted = muted;
            }
            this.emit(patch);
          },
          onLocalMediaState: (videoSource, facingMode) => {
            if (!this.webCallActive || this.activeCallId !== callId) return;
            if (this.androidAudioSessionActive) {
              void nativeTgCalls.updateAudioSessionState({
                state: this.state.status === 'connected' ? 'established' : 'connecting',
                isVideo: videoSource !== 'none',
              });
            }
            this.emit({
              isCameraOn: videoSource === 'front' || videoSource === 'back',
              videoSource,
              facingMode,
            });
          },
          onCustomMessage: (msg) => {
            if (!this.webCallActive || this.activeCallId !== callId) return;
            const kind = typeof msg['@type'] === 'string' ? msg['@type'] : '';
            if (kind === 'LunaConferenceInvite') {
              const confId = typeof msg.conferenceCallId === 'string' ? msg.conferenceCallId : '';
              const accessHash = typeof msg.accessHash === 'string' ? msg.accessHash : '';
              const inviteLink = typeof msg.inviteLink === 'string' ? msg.inviteLink : null;
              if (confId && accessHash && !this.conferenceInputCall) {
                try {
                  this.conferenceInputCall = new Api.InputGroupCall({
                    id: bigInt(confId),
                    accessHash: bigInt(accessHash),
                  });
                } catch {
                  // ignore malformed conference ID
                }
              }
              const incomingParts = Array.isArray(msg.participants)
                ? (msg.participants as Array<Record<string, unknown>>)
                : [];
              const myId = this.myUserId || telegramService.getMyId() || 'me';
              const merged = this.state.isConference
                ? [...(this.state.conferenceParticipants ?? [])]
                : this.buildInitialConferenceParticipants();
              for (const raw of incomingParts) {
                const pid = typeof raw.peerId === 'string' ? raw.peerId : '';
                if (!pid || pid === myId) continue;
                const pname = typeof raw.name === 'string' && raw.name ? raw.name : `Участник ${pid}`;
                const invited = Boolean(raw.invited);
                if (!merged.some((m) => m.peerId === pid)) {
                  merged.push({
                    peerId: pid,
                    name: pname,
                    status: invited ? 'invited' : 'listening',
                    muted: Boolean(raw.muted ?? true),
                    isSelf: false,
                    invited,
                  });
                }
              }
              this.emit({
                isConference: true,
                conferenceCallId: confId || this.state.conferenceCallId || callId,
                conferenceInviteLink: inviteLink ?? this.state.conferenceInviteLink,
                conferenceParticipants: merged,
              });
            } else if (kind === 'LunaGroupCallMessage') {
              const text = typeof msg.text === 'string' ? msg.text.trim() : '';
              if (!text) return;
              const fromPeerId =
                typeof msg.fromPeerId === 'string' && msg.fromPeerId
                  ? msg.fromPeerId
                  : this.state.peerId;
              const fromName =
                typeof msg.fromName === 'string' && msg.fromName.trim()
                  ? msg.fromName.trim()
                  : this.state.peerName || 'Собеседник';
              const id =
                typeof msg.id === 'string' && msg.id
                  ? msg.id
                  : `${fromPeerId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
              const date =
                typeof msg.date === 'number' && Number.isFinite(msg.date)
                  ? msg.date
                  : Math.floor(Date.now() / 1000);
              this.appendConferenceMessage({
                id,
                fromPeerId,
                fromName,
                text,
                date,
                isSelf: false,
              });
            }
          },
          onError: (msg) => {
            if (!this.webCallActive || this.activeCallId !== callId) return;
            this.showTransientError(msg, 10_000);
          },
        },
      });
      // On Android WebView, re-bind the live audio route and ensure OS mic is unmuted
      // right after getUserMedia activates Chromium's AudioRecord/AudioTrack.
      if (this.androidAudioSessionActive) {
        void nativeTgCalls.setMuted(false);
        void nativeTgCalls.setAudioRoute(this.state.speakerOn ? 'speaker' : 'earpiece');
      }
    } catch (err) {
      if (gen !== this.callGeneration || this.activeCallId !== callId) {
        engine.stop();
        return;
      }
      this.webCallActive = false;
      this.webCallReady = false;
      this.webEngine = null;
      this.discardCallWithReason(
        new Api.PhoneCallDiscardReasonHangup(),
        err instanceof Error ? err.message : 'Не удалось запустить звонок.'
      );
      return;
    }

    if (gen !== this.callGeneration || this.activeCallId !== callId) {
      engine.stop();
      return;
    }

    this.webCallReady = true;
    const queuedRaw = this.rawSignalingQueue.splice(0);
    for (const raw of queuedRaw) {
      void engine.receiveSignalingData(callId, raw);
    }

    if (this.connectTimer === null) {
      this.connectTimer = window.setTimeout(() => {
        if (gen === this.callGeneration && this.state.status === 'connecting') {
          this.discardCallWithReason(
            new Api.PhoneCallDiscardReasonDisconnect(),
            'Не удалось установить соединение.'
          );
        }
      }, CONNECT_TIMEOUT_MS);
    }
  }

  public discardCall(): void {
    if (this.state.status === 'idle') return;
    if (this.state.status === 'ended' || this.state.status === 'failed') {
      this.dismissCall();
      return;
    }
    const reason =
      this.state.status === 'incoming'
        ? new Api.PhoneCallDiscardReasonHangup()
        : new Api.PhoneCallDiscardReasonHangup();
    this.discardCallWithReason(reason, null, false, true);
  }

  private discardCallWithReason(
    reason: Api.TypePhoneCallDiscardReason,
    error: string | null,
    notLunaUser = false,
    userInitiated = false
  ): void {
    const inputPeer = this.inputPhoneCall;
    const connectionId = this.primaryConnectionId;
    const duration = this.state.startedAt
      ? Math.max(0, Math.floor((Date.now() - this.state.startedAt) / 1000))
      : 0;
    const video = this.isVideoCall;

    if (inputPeer) {
      void telegramService.discardPhoneCall(
        inputPeer,
        duration,
        reason,
        connectionId,
        video,
        this.callOwnerUserId
      );
    }

    this.finishCall(
      error,
      notLunaUser ? 'failed' : error && !userInitiated ? 'failed' : 'ended',
      !notLunaUser && (userInitiated || !error),
      notLunaUser
    );
  }

  public dismissCall(): void {
    this.clearTimers();
    this.stopRingtone();
    this.cleanupMediaAndPc();
    telegramService.releasePinnedCallClient();
    this.callOwnerUserId = null;
    this.activeCallId = null;
    this.inputPhoneCall = null;
    this.dhState = null;
    this.incomingGAHash = null;
    this.callActivated = false;
    this.acceptingCall = false;
    this.confirmingCall = false;
    this.rawSignalingQueue = [];
    this.callGeneration += 1;
    this.emit({...IDLE_STATE});
  }

  private finishCall(
    error: string | null,
    terminalStatus: 'failed' | 'ended',
    autoClose: boolean,
    notLunaUser = false
  ): void {
    const endedPeerId = this.state.peerId;
    const endedCallId = this.activeCallId;
    const endedOwnerUserId = this.callOwnerUserId ?? this.myUserId;
    let wasLuna = this.currentCallMarkedLuna;
    if (notLunaUser) {
      wasLuna = false;
      if (endedCallId) {
        removeLunaCallId(endedCallId, endedOwnerUserId ?? undefined);
      }
    } else if (wasLuna && endedCallId) {
      recordLunaCallId(endedCallId, endedOwnerUserId ?? undefined);
    }

    this.clearTimers();
    this.stopRingtone();
    this.cleanupMediaAndPc();
    telegramService.releasePinnedCallClient();
    this.callOwnerUserId = null;
    this.activeCallId = null;
    this.inputPhoneCall = null;
    this.dhState = null;
    this.incomingGAHash = null;
    this.callActivated = false;
    this.acceptingCall = false;
    this.confirmingCall = false;
    this.currentCallMarkedLuna = false;
    this.rawSignalingQueue = [];
    this.callGeneration += 1;

    this.emit({
      status: terminalStatus,
      error,
      notLunaUser,
      isCameraOn: false,
      videoSource: 'none',
      remoteVideoEnabled: false,
      remoteVideoSource: 'none',
      remoteMuted: false,
      signalBars: undefined,
      localStream: null,
      remoteStream: null,
      cameraBusy: false,
      startedAt: null,
      muted: false,
      isConference: false,
      conferenceCallId: null,
      conferenceInviteLink: null,
      conferenceParticipants: [],
      conferenceMessages: [],
      conferenceBusy: false,
    });

    this.notifyCallEnded(endedPeerId, endedCallId, wasLuna, endedOwnerUserId);

    if (autoClose) {
      this.endResetTimer = window.setTimeout(() => {
        if (this.state.status === 'ended' || this.state.status === 'failed') {
          this.emit({...IDLE_STATE});
        }
      }, error ? 2200 : 600);
    }
  }

  // ==================== IN-CALL CONTROLS ====================

  private cleanupMediaAndPc(): void {
    if (this.webEngine) {
      this.webEngine.stop();
      this.webEngine = null;
    }
    if (this.androidAudioSessionActive) {
      this.androidAudioSessionActive = false;
      void nativeTgCalls.releaseAudioSession();
    }
    this.webCallActive = false;
    this.webCallReady = false;
    this.activeAuthKey = null;
    this.conferenceInputCall = null;
    this.conferenceInviteInFlight.clear();
    this.outgoingSignalingChain = Promise.resolve();
  }

  public async upgradeToConferenceAndInvite(
    targetUserId: string,
    targetUserName: string
  ): Promise<{ok: boolean; error?: string}> {
    if (this.state.status !== 'connected' && this.state.status !== 'connecting') {
      return {ok: false, error: 'Сначала дождитесь соединения'};
    }
    const cleanTargetId = targetUserId.trim();
    if (!cleanTargetId) {
      return {ok: false, error: 'Выберите участника'};
    }
    if (this.conferenceInviteInFlight.has(cleanTargetId)) {
      return {ok: false, error: 'Приглашение уже отправляется'};
    }

    const client = telegramService.getRawClient();
    if (!client) {
      return {ok: false, error: 'Нет подключения к Telegram'};
    }

    this.conferenceInviteInFlight.add(cleanTargetId);
    this.emit({conferenceBusy: true});

    try {
      let inputCall = this.conferenceInputCall;
      let confCallId = this.state.conferenceCallId || null;
      let inviteLink = this.state.conferenceInviteLink || null;
      let isNewConference = false;

      if (!inputCall) {
        const created = await createConferenceCall(client, {
          muted: this.state.muted,
          videoStopped: !this.state.isCameraOn,
        });
        inputCall = created.inputCall;
        confCallId = created.id;
        inviteLink = created.inviteLink ?? null;
        this.conferenceInputCall = inputCall;
        isNewConference = true;
      }

      // Invite the new participant via real Telegram MTProto
      await inviteConferenceCallParticipant(
        client,
        inputCall,
        cleanTargetId,
        this.state.isCameraOn
      );

      // When upgrading from 1-on-1, also invite the current peer to the conference
      if (isNewConference && this.state.peerId && this.state.peerId !== cleanTargetId) {
        try {
          await inviteConferenceCallParticipant(
            client,
            inputCall,
            this.state.peerId,
            this.state.isCameraOn
          );
        } catch {
          // Current peer may already be on Luna P2P audio channel
        }
      }

      const nextParticipants = this.state.isConference
        ? [...(this.state.conferenceParticipants ?? [])]
        : this.buildInitialConferenceParticipants();

      if (!nextParticipants.some((p) => p.peerId === cleanTargetId)) {
        nextParticipants.push({
          peerId: cleanTargetId,
          name: targetUserName || `ID ${cleanTargetId}`,
          status: 'invited',
          muted: true,
          isSelf: false,
          invited: true,
        });
      }

      this.emit({
        isConference: true,
        conferenceCallId: confCallId || this.activeCallId || null,
        conferenceInviteLink: inviteLink,
        conferenceParticipants: nextParticipants,
        conferenceBusy: false,
      });

      // Sync conference state to connected Luna peer over encrypted signaling/DataChannel
      if (this.webEngine) {
        this.webEngine.sendCustomJson({
          '@type': 'LunaConferenceInvite',
          conferenceCallId: confCallId || '',
          accessHash: inputCall.accessHash.toString(),
          inviteLink: inviteLink || '',
          participants: nextParticipants.map((p) => ({
            peerId: p.peerId,
            name: p.name,
            muted: p.muted,
            invited: p.invited,
          })),
        });
      }

      return {ok: true};
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось добавить участника';
      this.emit({conferenceBusy: false});
      this.showTransientError(msg, 6000);
      return {ok: false, error: msg};
    } finally {
      this.conferenceInviteInFlight.delete(cleanTargetId);
    }
  }

  public async sendConferenceMessage(text: string): Promise<{ok: boolean; error?: string}> {
    const trimmed = text.trim();
    if (!trimmed) return {ok: false, error: 'Введите сообщение'};
    if (!this.state.isConference) {
      return {ok: false, error: 'Сообщения доступны только в групповом звонке'};
    }

    const myId = this.myUserId || telegramService.getMyId() || 'me';
    const myName = this.getSelfDisplayName();
    const id = `${myId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const date = Math.floor(Date.now() / 1000);
    const payload = {
      '@type': 'LunaGroupCallMessage',
      id,
      fromPeerId: myId,
      fromName: myName,
      text: trimmed,
      date,
    };

    let sentViaDataChannel = false;
    let sentViaMtproto = false;
    let mtprotoError = '';

    // 1. Deliver instantly over live encrypted WebRTC DataChannel / signaling to connected Luna peer
    if (this.webEngine) {
      sentViaDataChannel = this.webEngine.sendCustomJson(payload);
    }

    // 2. Deliver via real Telegram MTProto encrypted group call message API
    const client = telegramService.getRawClient();
    if (client && this.conferenceInputCall && this.activeAuthKey) {
      try {
        const encrypted = await encryptConferenceMessagePayload(this.activeAuthKey, payload);
        await sendGroupCallEncryptedTextMessage(client, this.conferenceInputCall, encrypted);
        sentViaMtproto = true;
      } catch (err) {
        mtprotoError =
          err instanceof Error ? err.message : 'Не удалось отправить сообщение через Telegram';
      }
    }

    if (!sentViaDataChannel && !sentViaMtproto) {
      return {
        ok: false,
        error: mtprotoError || 'Нет активного канала для отправки сообщения в звонок',
      };
    }

    this.appendConferenceMessage({
      id,
      fromPeerId: myId,
      fromName: myName,
      text: trimmed,
      date,
      isSelf: true,
    });
    return {ok: true};
  }

  public toggleMute(): void {
    const nextMuted = !this.state.muted;
    if (this.webCallActive && this.webEngine) {
      this.webEngine.setMuted(nextMuted);
      if (this.androidAudioSessionActive) {
        void nativeTgCalls.setMuted(nextMuted);
      }
    }
    this.emit({muted: nextMuted});
  }

  public async toggleSpeaker(audioEl: HTMLAudioElement | null): Promise<void> {
    const nextSpeaker = !this.state.speakerOn;
    if (this.androidAudioSessionActive) {
      await nativeTgCalls.setAudioRoute(nextSpeaker ? 'speaker' : 'earpiece');
    } else if (audioEl) {
      audioEl.muted = false;
      audioEl.volume = nextSpeaker ? 1.0 : 0.45;
      void audioEl.play().catch(() => {});
    }
    this.emit({speakerOn: nextSpeaker});
  }

  public async toggleCamera(): Promise<void> {
    const isCameraOn =
      this.state.videoSource === 'front' || this.state.videoSource === 'back';
    const nextEnabled = !isCameraOn;
    if (this.webCallActive && this.webEngine) {
      const nextSource: VideoSource = nextEnabled
        ? this.state.facingMode === 'environment'
          ? 'back'
          : 'front'
        : 'none';
      this.emit({cameraBusy: true});
      const res = await this.webEngine.setVideoSource(nextSource);
      this.emit({
        cameraBusy: false,
        isCameraOn: res.activeSource === 'front' || res.activeSource === 'back',
        videoSource: res.activeSource,
        facingMode: res.facingMode,
      });
    }
  }

  public async switchCamera(): Promise<void> {
    if (this.webCallActive && this.webEngine) {
      const nextSource: VideoSource =
        this.state.facingMode === 'user' ? 'back' : 'front';
      this.emit({cameraBusy: true});
      const res = await this.webEngine.setVideoSource(nextSource);
      this.emit({
        cameraBusy: false,
        isCameraOn: res.activeSource === 'front' || res.activeSource === 'back',
        videoSource: res.activeSource,
        facingMode: res.facingMode,
      });
    }
  }

  public async setVideoSource(source: VideoSource): Promise<void> {
    if (this.state.status !== 'connected' && this.state.status !== 'connecting') return;
    if (this.webCallActive && this.webEngine) {
      this.emit({cameraBusy: true});
      const res = await this.webEngine.setVideoSource(source);
      if (this.androidAudioSessionActive) {
        void nativeTgCalls.updateAudioSessionState({
          state: this.state.status === 'connected' ? 'established' : 'connecting',
          isVideo: res.activeSource !== 'none',
        });
      }
      this.emit({
        cameraBusy: false,
        isCameraOn: res.activeSource === 'front' || res.activeSource === 'back',
        videoSource: res.activeSource,
        facingMode: res.facingMode,
      });
    }
  }
}

export const callManager = new CallManager();
