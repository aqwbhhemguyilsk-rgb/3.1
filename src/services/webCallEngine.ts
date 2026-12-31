import {gzip, ungzip} from 'pako';
import {sha256} from './callCrypto';
import type {NativeTgCallsConnection} from './nativeTgCalls';
import type {VideoSource} from '../types/telegram';
import {
  createVoiceModProcessor,
  getSharedVoiceModAudioContext,
  isVoiceModActiveFor,
  subscribeVoiceMod,
  unlockVoiceModAudioContext,
  type VoiceModProcessor,
} from './voiceModService';
import {
  buildRemoteSdpFromTgCalls,
  buildTgCallsCandidateMessage,
  buildTgCallsCandidatesBatch,
  extractOfferMids,
  isTgCallsSignalingType,
  parseIncomingCandidatesMessage,
  parseIncomingInitialSetup,
  parseIncomingNegotiateChannels,
  parseLocalSdpForTgCalls,
  type TgCallsInitialSetupMessage,
  type TgCallsNegotiateChannelsMessage,
  type TgCallsOfferMidDescriptor,
} from './p2p/tgCallsSignaling';

const K_SINGLE_MESSAGE_BIT = 0x80000000;
const K_REQUIRES_ACK_BIT = 0x40000000;
const K_COUNTER_MASK = ~(K_SINGLE_MESSAGE_BIT | K_REQUIRES_ACK_BIT) >>> 0;
const K_ACK_ID = 0xff;
const K_EMPTY_ID = 0xfe;
const K_CUSTOM_ID = 0x7f;
const K_KEEP_INCOMING_COUNTERS = 64;
const K_MAX_INCOMING_PACKET = 128 * 1024;

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder();

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function writeUint32BE(value: number): Uint8Array {
  const out = new Uint8Array(4);
  out[0] = (value >>> 24) & 0xff;
  out[1] = (value >>> 16) & 0xff;
  out[2] = (value >>> 8) & 0xff;
  out[3] = value & 0xff;
  return out;
}

function isGzip(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

async function prepareAesKeyIv(
  authKey256: Uint8Array,
  msgKey16: Uint8Array,
  x: number
): Promise<{key: Uint8Array; iv: Uint8Array}> {
  const sha256a = await sha256(
    concatBytes(msgKey16, authKey256.subarray(x, x + 36))
  );
  const sha256b = await sha256(
    concatBytes(authKey256.subarray(40 + x, 40 + x + 36), msgKey16)
  );
  const key = new Uint8Array(32);
  key.set(sha256a.subarray(0, 8), 0);
  key.set(sha256b.subarray(8, 24), 8);
  key.set(sha256a.subarray(24, 32), 24);

  const iv = new Uint8Array(16);
  iv.set(sha256b.subarray(0, 4), 0);
  iv.set(sha256a.subarray(8, 16), 4);
  iv.set(sha256b.subarray(24, 28), 12);
  return {key, iv};
}

async function aesCtrProcess(
  input: Uint8Array,
  keyBytes: Uint8Array,
  ivBytes: Uint8Array
): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    new Uint8Array(keyBytes),
    {name: 'AES-CTR'},
    false,
    ['encrypt']
  );
  const processed = await crypto.subtle.encrypt(
    {name: 'AES-CTR', counter: new Uint8Array(ivBytes), length: 128},
    cryptoKey,
    new Uint8Array(input)
  );
  return new Uint8Array(processed);
}

/**
 * Официальное шифрование сигналинга Telegram (EncryptedConnection::Type::Signaling),
 * совместимое с tgcalls v10.0.0 (V1 raw+ack) и v11.0.0 (V2 gzip).
 */
export class TelegramSignalingCipher {
  private readonly authKey: Uint8Array;
  private readonly isOutgoing: boolean;
  private readonly useV2Gzip: boolean;
  private outgoingCounter = 0;
  private seenCounters: number[] = [];
  private receivedMsgCounters = new Set<number>();
  private unackedOutgoing = new Map<
    number,
    {framed: Uint8Array; lastSent: number; attempts: number}
  >();
  private pendingAckSeqs: number[] = [];

  constructor(authKey256: Uint8Array, isOutgoing: boolean, version: string) {
    if (authKey256.byteLength !== 256) {
      throw new Error(`Expected 256-byte authKey, got ${authKey256.byteLength}`);
    }
    this.authKey = new Uint8Array(authKey256);
    this.isOutgoing = isOutgoing;
    // Telegram InstanceV2ReferenceImpl: 10.0.0 -> V1 (ExternalSignalingConnection, raw+ack), 11.0.0 -> V2 (SCTP + gzip)
    this.useV2Gzip = version !== '10.0.0';
  }

  public isCompressedMode(): boolean {
    return this.useV2Gzip;
  }

  public hasPendingAcks(): boolean {
    return !this.useV2Gzip && this.pendingAckSeqs.length > 0;
  }

  public hasPendingWork(): boolean {
    return (
      !this.useV2Gzip &&
      (this.pendingAckSeqs.length > 0 || this.unackedOutgoing.size > 0)
    );
  }

  public async encryptJson(payload: Record<string, unknown>): Promise<Uint8Array> {
    const jsonBytes = utf8Encoder.encode(JSON.stringify(payload));
    const seq = (++this.outgoingCounter) >>> 0;

    if (this.useV2Gzip) {
      const compressed = gzip(jsonBytes);
      return this.encryptPlaintext(concatBytes(writeUint32BE(seq), compressed));
    }

    // EncryptedConnection::prepareForSendingRawMessage(..., messageRequiresAck = true):
    // singleMessagePacket MUST be false when messageRequiresAck is true.
    const counter = seq & K_COUNTER_MASK;
    const framedSeq = (seq | K_REQUIRES_ACK_BIT) >>> 0;
    const framedMsg = concatBytes(
      writeUint32BE(framedSeq),
      new Uint8Array([K_CUSTOM_ID]),
      writeUint32BE(jsonBytes.byteLength),
      jsonBytes
    );
    const now = Date.now();
    this.unackedOutgoing.set(counter, {framed: framedMsg, lastSent: now, attempts: 1});
    if (this.unackedOutgoing.size > 64) {
      const firstKey = this.unackedOutgoing.keys().next().value;
      if (firstKey !== undefined) {
        this.unackedOutgoing.delete(firstKey);
      }
    }

    const parts: Uint8Array[] = [framedMsg];
    this.appendPendingAckRecords(parts);
    return this.encryptPlaintext(concatBytes(...parts));
  }

  /**
   * Builds a V1 service packet matching EncryptedConnection::prepareForSendingService():
   *   [newSeq][0xfe kEmptyId] [ackedSeq1][0xff kAckId] ... [unacked resends]
   * Never puts kAckId first and never sets kSingleMessagePacketSeqBit on an ACK packet.
   */
  public async encryptAck(incomingSeq: number): Promise<Uint8Array> {
    if (!this.pendingAckSeqs.includes(incomingSeq >>> 0)) {
      this.pendingAckSeqs.push(incomingSeq >>> 0);
    }
    const packet = await this.encryptServicePacket(false);
    if (!packet) {
      const seq = (++this.outgoingCounter) >>> 0;
      return this.encryptPlaintext(
        concatBytes(
          writeUint32BE(seq),
          new Uint8Array([K_EMPTY_ID]),
          writeUint32BE(incomingSeq >>> 0),
          new Uint8Array([K_ACK_ID])
        )
      );
    }
    return packet;
  }

  public async encryptServicePacket(includeResends = true): Promise<Uint8Array | null> {
    if (this.useV2Gzip) return null;
    const now = Date.now();
    const resends: Uint8Array[] = [];
    if (includeResends) {
      for (const [counter, entry] of this.unackedOutgoing.entries()) {
        if (entry.attempts >= 6) {
          this.unackedOutgoing.delete(counter);
          continue;
        }
        if (now - entry.lastSent >= 1800) {
          resends.push(entry.framed);
          entry.lastSent = now;
          entry.attempts += 1;
        }
      }
    }
    if (this.pendingAckSeqs.length === 0 && resends.length === 0) {
      return null;
    }

    const seq = (++this.outgoingCounter) >>> 0;
    const parts: Uint8Array[] = [writeUint32BE(seq), new Uint8Array([K_EMPTY_ID])];
    this.appendPendingAckRecords(parts);
    let totalLen = parts.reduce((acc, p) => acc + p.byteLength, 0);
    for (const r of resends) {
      if (16 + totalLen + r.byteLength > 16 * 1024) break;
      parts.push(r);
      totalLen += r.byteLength;
    }
    return this.encryptPlaintext(concatBytes(...parts));
  }

  private appendPendingAckRecords(parts: Uint8Array[]): void {
    if (this.pendingAckSeqs.length === 0) return;
    const acks = this.pendingAckSeqs.splice(0);
    for (const ackSeq of acks) {
      parts.push(writeUint32BE(ackSeq >>> 0), new Uint8Array([K_ACK_ID]));
    }
  }

  private async encryptPlaintext(plaintext: Uint8Array): Promise<Uint8Array> {
    const x = (this.isOutgoing ? 0 : 8) + 128;
    const msgKeyLarge = await sha256(
      concatBytes(this.authKey.subarray(88 + x, 88 + x + 32), plaintext)
    );
    const msgKey = msgKeyLarge.subarray(8, 24);
    const {key, iv} = await prepareAesKeyIv(this.authKey, msgKey, x);
    const encrypted = await aesCtrProcess(plaintext, key, iv);
    return concatBytes(msgKey, encrypted);
  }

  private registerIncomingCounter(counter: number): boolean {
    if (this.seenCounters.includes(counter)) {
      return false;
    }
    const largest =
      this.seenCounters.length > 0
        ? this.seenCounters[this.seenCounters.length - 1]
        : 0;
    if (counter + K_KEEP_INCOMING_COUNTERS <= largest) {
      return false;
    }
    this.seenCounters.push(counter);
    this.seenCounters.sort((a, b) => a - b);
    if (this.seenCounters.length > K_KEEP_INCOMING_COUNTERS * 2) {
      this.seenCounters.splice(0, this.seenCounters.length - K_KEEP_INCOMING_COUNTERS);
    }
    return true;
  }

  public async decryptPacket(packet: Uint8Array): Promise<{
    messages: Array<Record<string, unknown>>;
    ackSeq?: number;
  }> {
    if (packet.byteLength < 21 || packet.byteLength > K_MAX_INCOMING_PACKET) {
      return {messages: []};
    }

    const x = (this.isOutgoing ? 8 : 0) + 128;
    const msgKey = packet.subarray(0, 16);
    const encryptedData = packet.subarray(16);
    const {key, iv} = await prepareAesKeyIv(this.authKey, msgKey, x);
    const plaintext = await aesCtrProcess(encryptedData, key, iv);

    const msgKeyLarge = await sha256(
      concatBytes(this.authKey.subarray(88 + x, 88 + x + 32), plaintext)
    );
    let diff = 0;
    for (let i = 0; i < 16; i++) {
      diff |= msgKeyLarge[8 + i] ^ msgKey[i];
    }
    if (diff !== 0) {
      throw new Error('signaling_decrypt_auth_failed');
    }

    const incomingSeq = readUint32BE(plaintext, 0);
    const outerCounter = (incomingSeq & K_COUNTER_MASK) >>> 0;
    if (!this.registerIncomingCounter(outerCounter)) {
      return {messages: []};
    }

    const body = plaintext.subarray(4);
    const messages: Array<Record<string, unknown>> = [];

    if (this.useV2Gzip) {
      try {
        const jsonBytes = isGzip(body) ? ungzip(body) : body;
        const parsed = JSON.parse(utf8Decoder.decode(jsonBytes));
        if (parsed && typeof parsed === 'object') {
          messages.push(parsed as Record<string, unknown>);
        }
      } catch {
        // Ignore malformed compressed signaling packet
      }
      return {messages};
    }

    // V1 framed packet matching EncryptedConnection::processRawPacket():
    // First record uses packetSeq; every subsequent record is preceded by a 4-byte currentSeq.
    let offset = 0;
    let currentSeq = incomingSeq;
    let additionalMessage = false;
    let lastAckSeq: number | undefined;

    while (offset < plaintext.byteLength - 4) {
      const tag = body[offset++];
      const singleMessagePacket = (currentSeq & K_SINGLE_MESSAGE_BIT) !== 0;
      const currentCounter = (currentSeq & K_COUNTER_MASK) >>> 0;

      if (singleMessagePacket && additionalMessage) {
        break;
      }

      if (tag === K_EMPTY_ID) {
        if (additionalMessage) break;
      } else if (tag === K_ACK_ID) {
        if (!additionalMessage) break;
        // currentSeq before kAckId IS the acknowledged outgoing sequence number (no extra bytes follow).
        this.unackedOutgoing.delete(currentCounter);
      } else if (tag === K_CUSTOM_ID) {
        if (offset + 4 > body.byteLength) break;
        const len = readUint32BE(body, offset);
        offset += 4;
        if (offset + len > body.byteLength) break;
        const slice = body.subarray(offset, offset + len);
        offset += len;

        const requiresAck = (currentSeq & K_REQUIRES_ACK_BIT) !== 0;
        let skip = false;
        if (requiresAck) {
          if (!this.pendingAckSeqs.includes(currentSeq >>> 0)) {
            this.pendingAckSeqs.push(currentSeq >>> 0);
          }
          lastAckSeq = currentSeq >>> 0;
          if (this.receivedMsgCounters.has(currentCounter)) {
            skip = true;
          } else {
            this.receivedMsgCounters.add(currentCounter);
            if (this.receivedMsgCounters.size > 256) {
              const first = this.receivedMsgCounters.values().next().value;
              if (first !== undefined) this.receivedMsgCounters.delete(first);
            }
          }
        }

        if (!skip) {
          try {
            const decoded = isGzip(slice) ? ungzip(slice) : slice;
            const parsed = JSON.parse(utf8Decoder.decode(decoded));
            if (parsed && typeof parsed === 'object') {
              messages.push(parsed as Record<string, unknown>);
            }
          } catch {
            // Ignore malformed JSON signaling chunk
          }
        }
      } else {
        break;
      }

      if (offset >= body.byteLength || singleMessagePacket || body.byteLength - offset < 5) {
        break;
      }
      currentSeq = readUint32BE(body, offset);
      offset += 4;
      additionalMessage = true;
    }

    return {messages, ackSeq: lastAckSeq};
  }
}

export interface WebCallCallbacks {
  onSignalingData: (data: Uint8Array) => void;
  onStateChanged: (state: 'connecting' | 'established' | 'reconnecting' | 'failed', detail?: string) => void;
  onStreamsChanged: (localStream: MediaStream | null, remoteStream: MediaStream | null) => void;
  onRemoteMediaState: (videoEnabled: boolean, videoSource: VideoSource, muted?: boolean) => void;
  onLocalMediaState?: (videoSource: VideoSource, facingMode: 'user' | 'environment') => void;
  onSignalBars?: (bars: number) => void;
  onCustomMessage?: (msg: Record<string, unknown>) => void;
  onError: (message: string) => void;
}

export interface WebCallStartOptions {
  callId: string;
  isOutgoing: boolean;
  authKey: Uint8Array;
  version: string;
  connections: NativeTgCallsConnection[];
  isVideo: boolean;
  callbacks: WebCallCallbacks;
}

function formatIceHost(ip: string, ipv6: string): string {
  const v4 = ip.trim();
  if (v4) return v4;
  const v6 = ipv6.trim();
  if (!v6) return '';
  return v6.startsWith('[') ? v6 : `[${v6}]`;
}

function buildIceServers(connections: NativeTgCallsConnection[]): RTCIceServer[] {
  const servers: RTCIceServer[] = [];
  const seenUrls = new Set<string>();
  const addStun = (url: string) => {
    if (seenUrls.has(url)) return;
    seenUrls.add(url);
    servers.push({urls: url});
  };

  for (const conn of connections) {
    if (conn.type !== 'webrtc' || !conn.port) continue;
    const host = formatIceHost(conn.ip, conn.ipv6);
    if (!host) continue;
    // Standard STUN works even when the server also advertises a reflector relay username.
    if (conn.stun) {
      addStun(`stun:${host}:${conn.port}`);
    }
    // Telegram's custom "reflector" relays expect a 16-byte peer tag prefix and
    // cannot answer standard RFC 5766 TURN requests from browser RTCPeerConnection.
    const isReflector = conn.turn && conn.username === 'reflector';
    if (conn.turn && !isReflector && conn.username && conn.password) {
      const urls = [
        `turn:${host}:${conn.port}?transport=udp`,
        `turn:${host}:${conn.port}?transport=tcp`,
      ];
      servers.push({
        urls,
        username: conn.username,
        credential: conn.password,
      });
    }
  }

  // Always include reliable public STUN fallbacks when connecting behind mobile NAT.
  addStun('stun:stun.l.google.com:19302');
  addStun('stun:stun1.l.google.com:19302');
  addStun('stun:stun.cloudflare.com:3478');
  return servers;
}

function humanizeGetUserMediaError(err: unknown, isScreen = false): string {
  const name = err && typeof err === 'object' && 'name' in err ? String((err as {name?: unknown}).name) : '';
  if (isScreen) {
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'AbortError') {
      return 'Демонстрация экрана отменена или запрещена.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'Не найден источник для демонстрации экрана.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'Не удалось захватить экран (возможно, занят другим приложением).';
    }
    return 'Не удалось запустить демонстрацию экрана.';
  }
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Доступ к микрофону/камере запрещён. Разрешите доступ в настройках браузера.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Не найден микрофон или камера.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Микрофон или камера заняты другим приложением.';
  }
  return 'Не удалось получить доступ к микрофону.';
}

const REMOTE_AUDIO_ID = 'luna-voip-remote-audio';

export function getOrCreateRemoteAudioElement(): HTMLAudioElement | null {
  if (typeof document === 'undefined') return null;
  let el = document.getElementById(REMOTE_AUDIO_ID) as HTMLAudioElement | null;
  if (!el) {
    el = document.createElement('audio');
    el.id = REMOTE_AUDIO_ID;
    el.autoplay = true;
    el.setAttribute('playsinline', 'true');
    el.style.display = 'none';
    document.body.appendChild(el);
  }
  return el;
}

/**
 * Creates and warms up the remote call audio element inside a user gesture
 * so mobile Chrome and Android WebView do not block WebRTC audio autoplay.
 */
export function prepareRemoteAudioElement(): HTMLAudioElement | null {
  const el = getOrCreateRemoteAudioElement();
  if (!el) return null;
  el.muted = false;
  el.volume = 1.0;
  return el;
}

interface LunaScreenShareBridge {
  isAvailable?: () => boolean;
  isRunning?: () => boolean;
  getWidth?: () => number;
  getHeight?: () => number;
  getLatestFrame?: (lastSeq: number) => string | null;
  startScreenShare?: () => void;
  stopScreenShare?: () => void;
}

function getAndroidScreenShareBridge(): LunaScreenShareBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as {LunaScreenShare?: LunaScreenShareBridge})
    .LunaScreenShare;
  if (!bridge) return null;
  try {
    if (typeof bridge.isAvailable === 'function' && !bridge.isAvailable()) {
      return null;
    }
    if (
      typeof bridge.startScreenShare !== 'function' ||
      typeof bridge.getLatestFrame !== 'function'
    ) {
      return null;
    }
    return bridge;
  } catch {
    return null;
  }
}

const REMOTE_VIDEO_MUTE_HIDE_MS = 1500;
const REMOTE_VIDEO_EXPLICIT_OFF_GUARD_MS = 1200;
const REMOTE_VIDEO_START_GRACE_MS = 4000;
const TGCALLS_OUTGOING_FALLBACK_MS = 2200;

function randomPositiveUint32(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return (arr[0] & 0x7fffffff) || 1;
  }
  return Math.floor(Math.random() * 0x7fffffff) || 1;
}

function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile|wv\)/i.test(navigator.userAgent || '');
}

function getCameraConstraints(
  facingMode: 'user' | 'environment'
): MediaTrackConstraints {
  if (isMobileDevice()) {
    return {
      facingMode,
      width: {ideal: 640, max: 960},
      height: {ideal: 480, max: 720},
      frameRate: {ideal: 20, max: 24},
    };
  }
  return {
    facingMode,
    width: {ideal: 1280},
    height: {ideal: 720},
    frameRate: {ideal: 24, max: 30},
  };
}

function applyVideoSenderLimits(
  sender: RTCRtpSender | null,
  isScreen: boolean
): void {
  if (!sender || typeof sender.getParameters !== 'function' || typeof sender.setParameters !== 'function') {
    return;
  }
  try {
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}];
    }
    const mobile = isMobileDevice();
    const maxBitrate = isScreen
      ? mobile
        ? 850_000
        : 1_500_000
      : mobile
        ? 550_000
        : 1_100_000;
    const maxFramerate = isScreen ? (mobile ? 12 : 20) : mobile ? 24 : 30;
    params.encodings[0].maxBitrate = maxBitrate;
    params.encodings[0].maxFramerate = maxFramerate;
    if ('degradationPreference' in params) {
      (params as RTCRtpSendParameters & {degradationPreference?: string}).degradationPreference =
        isScreen ? 'maintain-resolution' : 'balanced';
    }
    void sender.setParameters(params).catch(() => {});
  } catch {
    // ignore unsupported parameters on older WebViews
  }
}

export class WebCallEngine {
  private pc: RTCPeerConnection | null = null;
  private mediaChannel: RTCDataChannel | null = null;
  private cipher: TelegramSignalingCipher | null = null;
  private callbacks: WebCallCallbacks | null = null;
  private localStream: MediaStream | null = null;
  private rawMicStream: MediaStream | null = null;
  private audioSender: RTCRtpSender | null = null;
  private voiceModProc: VoiceModProcessor | null = null;
  private voiceModUnsub: (() => void) | null = null;
  private voiceModUsingModTrack = false;
  private voiceModCtxStateHandler: (() => void) | null = null;
  private voiceModFailCount = 0;
  private prevOutboundAudioBytes = 0;
  private outboundAudioStallTicks = 0;
  private remoteStream: MediaStream | null = null;
  private videoTrack: MediaStreamTrack | null = null;
  private videoSender: RTCRtpSender | null = null;
  private videoSource: VideoSource = 'none';
  private remoteVideoEnabled = false;
  private remoteVideoSource: VideoSource = 'none';
  private remoteDeclaredVideoSource: VideoSource = 'none';
  private remoteMediaActivatedAt = 0;
  private remoteVideoHasPlayedFrames = false;
  private remoteMuted = false;
  private localMediaSeq = 0;
  private lastRemoteMediaSeq = 0;
  private localSigSeq = 0;
  private lastRemoteSigSeq = 0;
  private remoteVideoExplicitlyOffAt = 0;
  private remoteVideoMuteTimer: number | null = null;
  private boundRemoteVideoTrackIds = new Set<string>();
  private nativeScreenPollTimer: number | null = null;
  private nativeScreenStopHandler: ((ev: Event) => void) | null = null;
  private nativeScreenActive = false;
  private nativeScreenResultCleanup: (() => void) | null = null;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private activeCallId: string | null = null;
  private isOutgoing = false;
  private facingMode: 'user' | 'environment' = 'user';
  private muted = false;
  private makingOffer = false;
  private pendingRenegotiation = false;
  private pendingPeerRenegotiationAsk = false;
  private disposed = false;
  private incomingChain: Promise<void> = Promise.resolve();
  private outgoingChain: Promise<void> = Promise.resolve();
  private resendTimer: number | null = null;
  private statsTimer: number | null = null;
  private lastSignalBars: number | null = null;
  private prevPacketsReceived = 0;
  private prevPacketsLost = 0;
  private disconnectGraceTimer: number | null = null;
  private iceRestartWaitTimer: number | null = null;
  private iceRestartAttempted = false;
  private peerSignalingMode: 'unknown' | 'luna-sdp' | 'tgcalls' = 'unknown';
  private isVideoCallInit = false;
  private tgCallsFallbackTimer: number | null = null;
  private tgCallsProbeSent = false;
  private tgCallsLocalInitialSetupSent = false;
  private tgCallsSessionId = '1';
  private tgCallsSessionVersion = 1;
  private tgCallsLocalExchangeId = 1;
  private tgCallsRemoteSetup: TgCallsInitialSetupMessage | null = null;
  private tgCallsRemoteChannels: TgCallsNegotiateChannelsMessage | null = null;
  private tgCallsRemoteMids: Array<{mid: string; kind: 'audio' | 'video'; mline: number}> = [];
  private tgCallsLocalOfferMids: TgCallsOfferMidDescriptor[] = [];
  private tgCallsLastAppliedSignature = '';
  private localIceBuffer: RTCIceCandidateInit[] = [];
  private lastLocalSdpForTgCalls = '';

  public static isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof RTCPeerConnection !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof crypto !== 'undefined' &&
      Boolean(crypto.subtle)
    );
  }

  public async start(opts: WebCallStartOptions): Promise<void> {
    this.stop();
    this.disposed = false;
    this.activeCallId = opts.callId;
    this.isOutgoing = opts.isOutgoing;
    this.callbacks = opts.callbacks;
    this.facingMode = 'user';
    this.muted = false;
    this.videoSource = opts.isVideo ? 'front' : 'none';
    this.remoteVideoEnabled = false;
    this.remoteVideoSource = 'none';
    this.remoteDeclaredVideoSource = 'none';
    this.remoteMediaActivatedAt = 0;
    this.remoteVideoHasPlayedFrames = false;
    this.remoteMuted = false;
    this.localMediaSeq = 0;
    this.lastRemoteMediaSeq = 0;
    this.localSigSeq = 0;
    this.lastRemoteSigSeq = 0;
    this.remoteVideoExplicitlyOffAt = 0;
    this.boundRemoteVideoTrackIds.clear();
    this.makingOffer = false;
    this.pendingRenegotiation = false;
    this.pendingPeerRenegotiationAsk = false;
    this.pendingCandidates = [];
    this.incomingChain = Promise.resolve();
    this.outgoingChain = Promise.resolve();
    this.iceRestartAttempted = false;
    this.peerSignalingMode = 'unknown';
    this.isVideoCallInit = opts.isVideo;
    this.tgCallsFallbackTimer = null;
    this.tgCallsProbeSent = false;
    this.tgCallsLocalInitialSetupSent = false;
    this.tgCallsSessionId = String(Math.floor(Date.now() / 1000));
    this.tgCallsSessionVersion = 1;
    this.tgCallsLocalExchangeId = randomPositiveUint32();
    this.tgCallsRemoteSetup = null;
    this.tgCallsRemoteChannels = null;
    this.tgCallsRemoteMids = [];
    this.tgCallsLocalOfferMids = [];
    this.tgCallsLastAppliedSignature = '';
    this.localIceBuffer = [];
    this.lastLocalSdpForTgCalls = '';
    this.cipher = new TelegramSignalingCipher(opts.authKey, opts.isOutgoing, opts.version);

    const iceServers = buildIceServers(opts.connections);
    const pc = new RTCPeerConnection({
      iceServers,
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
      iceCandidatePoolSize: 2,
    });
    this.pc = pc;

    // Fast P2P control channel for zero-latency camera/screen/mute state updates
    if (this.isOutgoing) {
      try {
        const dc = pc.createDataChannel('luna-media', {ordered: true});
        this.bindMediaDataChannel(dc);
      } catch {
        // Fallback to MTProto signaling only
      }
    }
    pc.ondatachannel = (ev) => {
      if (this.disposed) return;
      if (ev.channel && ev.channel.label === 'luna-media') {
        this.bindMediaDataChannel(ev.channel);
      }
    };

    const remoteStream = new MediaStream();
    this.remoteStream = remoteStream;

    pc.ontrack = (ev) => {
      if (this.disposed) return;
      const track = ev.track;
      if (track.kind === 'video') {
        for (const existing of remoteStream.getVideoTracks()) {
          if (existing.id !== track.id && existing.readyState === 'ended') {
            remoteStream.removeTrack(existing);
          }
        }
      }
      if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
        remoteStream.addTrack(track);
      }
      if (track.kind === 'audio') {
        const attachAndPlayAudio = () => {
          if (this.disposed) return;
          const audioEl = getOrCreateRemoteAudioElement();
          if (audioEl) {
            const audioTracks = remoteStream.getAudioTracks().filter((t) => t.readyState === 'live');
            audioEl.srcObject = new MediaStream(audioTracks.length > 0 ? audioTracks : [track]);
            audioEl.muted = false;
            audioEl.volume = 1;
            void audioEl.play().catch(() => {});
          }
        };
        attachAndPlayAudio();
        track.addEventListener('unmute', attachAndPlayAudio);
      } else if (track.kind === 'video') {
        this.bindRemoteVideoTrack(track, remoteStream);
      }
      this.emitStreamsSnapshot();
    };

    pc.onicecandidate = (ev) => {
      if (this.disposed || !ev.candidate || !this.cipher) return;
      const candInit: RTCIceCandidateInit = {
        candidate: ev.candidate.candidate,
        sdpMid: ev.candidate.sdpMid ?? '0',
        sdpMLineIndex: ev.candidate.sdpMLineIndex ?? 0,
      };
      if (ev.candidate.candidate && this.localIceBuffer.length < 64) {
        this.localIceBuffer.push(candInit);
      }
      if (this.peerSignalingMode === 'tgcalls') {
        const tgMsg = buildTgCallsCandidateMessage(ev.candidate);
        if (tgMsg) {
          void this.emitEncrypted(tgMsg as unknown as Record<string, unknown>);
        }
        return;
      }
      const payload = {
        '@type': 'candidate',
        sdp: ev.candidate.candidate,
        mid: ev.candidate.sdpMid ?? '0',
        mline: ev.candidate.sdpMLineIndex ?? 0,
      };
      void this.emitEncrypted(payload);
      if (this.peerSignalingMode === 'unknown' && this.tgCallsProbeSent) {
        const tgMsg = buildTgCallsCandidateMessage(ev.candidate);
        if (tgMsg) {
          void this.emitEncrypted(tgMsg as unknown as Record<string, unknown>);
        }
      }
    };

    const clearDisconnectTimer = () => {
      if (this.disconnectGraceTimer !== null) {
        window.clearTimeout(this.disconnectGraceTimer);
        this.disconnectGraceTimer = null;
      }
    };

    const clearIceRestartWaitTimer = () => {
      if (this.iceRestartWaitTimer !== null) {
        window.clearTimeout(this.iceRestartWaitTimer);
        this.iceRestartWaitTimer = null;
      }
    };

    const tryIceRestart = (): boolean => {
      if (this.disposed || !this.pc || this.iceRestartAttempted) {
        return false;
      }
      if (this.isOutgoing) {
        if (this.pc.signalingState !== 'stable') {
          return false;
        }
        this.iceRestartAttempted = true;
        void this.triggerIceRestartOffer();
        return true;
      }
      // Callee cannot send an ICE restart offer safely during glare; ask caller to restart ICE.
      this.iceRestartAttempted = true;
      void this.emitSdpSignal({'@type': 'renegotiate', iceRestart: true});
      clearIceRestartWaitTimer();
      this.iceRestartWaitTimer = window.setTimeout(() => {
        this.iceRestartWaitTimer = null;
        if (this.disposed || !this.pc) return;
        const curIce = this.pc.iceConnectionState;
        const curConn = this.pc.connectionState;
        if (curIce === 'connected' || curIce === 'completed' || curConn === 'connected') {
          return;
        }
        this.callbacks?.onStateChanged(
          'failed',
          this.peerSignalingMode === 'tgcalls'
            ? 'Не удалось установить P2P-соединение с официальным Telegram (возможно, сеть требует проприетарный relay/reflector Telegram).'
            : 'WebRTC соединение не удалось (возможно, P2P заблокирован NAT/фаерволом).'
        );
      }, 8000);
      return true;
    };

    const notifyConnectionState = () => {
      if (this.disposed || !this.pc) return;
      const iceSt = this.pc.iceConnectionState;
      const connSt = this.pc.connectionState;
      if (iceSt === 'connected' || iceSt === 'completed' || connSt === 'connected') {
        clearDisconnectTimer();
        clearIceRestartWaitTimer();
        this.iceRestartAttempted = false;
        this.startStatsMonitor();
        this.callbacks?.onStateChanged('established');
        this.emitMediaState();
      } else if (iceSt === 'disconnected' || connSt === 'disconnected') {
        this.emitSignalBars(1);
        this.callbacks?.onStateChanged('reconnecting', 'Плохое соединение');
        if (this.disconnectGraceTimer === null) {
          this.disconnectGraceTimer = window.setTimeout(() => {
            this.disconnectGraceTimer = null;
            if (this.disposed || !this.pc) return;
            const curIce = this.pc.iceConnectionState;
            const curConn = this.pc.connectionState;
            if (
              curIce === 'connected' ||
              curIce === 'completed' ||
              curConn === 'connected'
            ) {
              return;
            }
            if (!tryIceRestart()) {
              this.callbacks?.onStateChanged(
                'failed',
                this.peerSignalingMode === 'tgcalls'
                  ? 'Соединение с официальным Telegram потеряно (возможно, сеть требует проприетарный relay/reflector Telegram).'
                  : 'WebRTC соединение потеряно (возможно, P2P заблокирован NAT/фаерволом).'
              );
            }
          }, 10_000);
        }
      } else if (iceSt === 'failed' || connSt === 'failed') {
        clearDisconnectTimer();
        if (tryIceRestart()) {
          this.callbacks?.onStateChanged('reconnecting', 'Повторное подключение…');
          return;
        }
        this.callbacks?.onStateChanged(
          'failed',
          this.peerSignalingMode === 'tgcalls'
            ? 'Не удалось установить P2P-соединение с официальным Telegram (возможно, сеть требует проприетарный relay/reflector Telegram).'
            : 'WebRTC соединение не удалось (возможно, P2P заблокирован NAT/фаерволом).'
        );
      }
    };

    pc.oniceconnectionstatechange = notifyConnectionState;
    pc.onconnectionstatechange = notifyConnectionState;

    // Запрашиваем микрофон (и при необходимости камеру)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: opts.isVideo ? getCameraConstraints('user') : false,
      });
      if (this.disposed) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.rawMicStream = stream;
      this.localStream = stream;

      const rawAudioTrack = stream.getAudioTracks()[0] ?? null;
      // Always negotiate the call with the real mic track matching the camera's
      // MediaStream (MSID) so WebRTC audio/video sync and remote video decoders
      // never stall when voice mod is active. Swap only the outgoing audio track
      // via replaceTrack once the AudioContext processor is genuinely running.
      if (rawAudioTrack) {
        rawAudioTrack.enabled = !this.muted;
        this.audioSender = pc.addTrack(rawAudioTrack, stream);
        this.ensureAudioTransceiverSendRecv();
      }
      for (const track of stream.getVideoTracks()) {
        const sender = pc.addTrack(track, stream);
        this.videoTrack = track;
        this.videoSender = sender;
        applyVideoSenderLimits(sender, false);
      }

      const restoreRawAudioTrack = () => {
        if (this.disposed || !this.rawMicStream || !this.audioSender) return;
        const origTrack = this.rawMicStream.getAudioTracks()[0];
        if (origTrack && origTrack.readyState === 'live') {
          origTrack.enabled = !this.muted;
          this.voiceModUsingModTrack = false;
          void this.audioSender.replaceTrack(origTrack).catch(() => {});
        }
      };

      const detachVoiceModStateListener = () => {
        if (this.voiceModProc?.audioContext && this.voiceModCtxStateHandler) {
          try {
            this.voiceModProc.audioContext.removeEventListener(
              'statechange',
              this.voiceModCtxStateHandler
            );
          } catch {
            // ignore
          }
        }
        this.voiceModCtxStateHandler = null;
      };

      const enableVoiceModTrack = (nextSettings?: Parameters<typeof createVoiceModProcessor>[2]) => {
        if (this.disposed || !this.rawMicStream || !this.audioSender) return;
        const origTrack = this.rawMicStream.getAudioTracks()[0];
        if (!origTrack || origTrack.readyState !== 'live') return;
        try {
          detachVoiceModStateListener();
          if (this.voiceModProc) {
            this.voiceModProc.dispose();
            this.voiceModProc = null;
          }
          const sharedCtx =
            getSharedVoiceModAudioContext() ?? unlockVoiceModAudioContext();
          const audioOnlyStream = new MediaStream([origTrack]);
          const proc = createVoiceModProcessor(audioOnlyStream, 'call', nextSettings, {
            sharedContext: sharedCtx,
          });
          this.voiceModProc = proc;
          this.voiceModUsingModTrack = false;

          const applyModTrackIfRunning = () => {
            if (this.disposed || this.voiceModProc !== proc || !this.audioSender) return;
            const modTrack = proc.stream.getAudioTracks()[0];
            if (proc.isRunning() && modTrack && modTrack.readyState === 'live') {
              modTrack.enabled = !this.muted;
              this.voiceModUsingModTrack = true;
              this.outboundAudioStallTicks = 0;
              void this.audioSender.replaceTrack(modTrack).catch(() => {
                this.voiceModUsingModTrack = false;
                restoreRawAudioTrack();
              });
            } else {
              // Never replace the working mic with a suspended/silent AudioContext track!
              restoreRawAudioTrack();
            }
          };

          if (proc.audioContext) {
            const onStateChange = () => {
              if (this.disposed || this.voiceModProc !== proc) return;
              if (proc.isRunning()) {
                applyModTrackIfRunning();
              } else {
                restoreRawAudioTrack();
              }
            };
            this.voiceModCtxStateHandler = onStateChange;
            proc.audioContext.addEventListener('statechange', onStateChange);
          }

          void (async () => {
            const running = await proc.ensureRunning();
            if (this.disposed || this.voiceModProc !== proc) return;
            if (!running) {
              this.voiceModFailCount += 1;
              restoreRawAudioTrack();
              return;
            }
            await Promise.race([
              proc.ready,
              new Promise<void>((resolve) => {
                window.setTimeout(resolve, 450);
              }),
            ]);
            if (this.disposed || this.voiceModProc !== proc) return;
            applyModTrackIfRunning();
          })();
        } catch {
          restoreRawAudioTrack();
        }
      };

      if (rawAudioTrack && isVoiceModActiveFor('call')) {
        enableVoiceModTrack();
      }

      // Live Voice Mod switching during an active call
      if (this.voiceModUnsub) {
        this.voiceModUnsub();
      }
      this.voiceModUnsub = subscribeVoiceMod((next) => {
        if (this.disposed || !this.rawMicStream || !this.audioSender) return;
        const shouldUseMod = isVoiceModActiveFor('call', next);
        if (shouldUseMod) {
          if (this.voiceModProc && this.voiceModProc.isRunning()) {
            this.voiceModProc.update(next);
            if (!this.voiceModUsingModTrack) {
              const modTrack = this.voiceModProc.stream.getAudioTracks()[0];
              if (modTrack && modTrack.readyState === 'live') {
                modTrack.enabled = !this.muted;
                this.voiceModUsingModTrack = true;
                void this.audioSender.replaceTrack(modTrack).catch(() => {
                  this.voiceModUsingModTrack = false;
                  restoreRawAudioTrack();
                });
              }
            }
          } else {
            enableVoiceModTrack(next);
          }
        } else {
          detachVoiceModStateListener();
          if (this.voiceModProc) {
            this.voiceModProc.dispose();
            this.voiceModProc = null;
          }
          this.voiceModUsingModTrack = false;
          this.voiceModFailCount = 0;
          restoreRawAudioTrack();
        }
      });

      this.emitStreamsSnapshot();
    } catch (err) {
      const msg = humanizeGetUserMediaError(err);
      this.callbacks?.onError(msg);
      throw new Error(msg);
    }

    // Периодическая повторная отправка неподтверждённых V1-пакетов (как в EncryptedConnection.cpp)
    if (!this.cipher.isCompressedMode()) {
      this.resendTimer = window.setInterval(() => {
        if (this.disposed || !this.cipher || !this.cipher.hasPendingWork()) return;
        this.queueOutgoing(async () => {
          if (this.disposed || !this.cipher || !this.cipher.hasPendingWork()) return;
          const pkt = await this.cipher.encryptServicePacket(true);
          if (pkt && !this.disposed) {
            this.callbacks?.onSignalingData(pkt);
          }
        });
      }, 1800);
    }

    // Инициатор (outgoing) сразу создаёт и отправляет SDP offer для клиентов Luna.
    // Если собеседник — официальный клиент Telegram (не ответил SDP answer за 2.2 сек),
    // дополнительно отправляем tgcalls InitialSetup + NegotiateChannels + Candidates.
    if (this.isOutgoing) {
      this.makingOffer = true;
      try {
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: true,
        });
        if (this.disposed) return;
        await pc.setLocalDescription(offer);
        if (offer.sdp) {
          this.lastLocalSdpForTgCalls = offer.sdp;
          this.tgCallsLocalOfferMids = extractOfferMids(offer.sdp);
          await this.emitSdpSignal({
            '@type': 'offer',
            sdp: offer.sdp,
          });
          this.scheduleOutgoingTgCallsProbe();
        }
      } finally {
        this.makingOffer = false;
      }
    }
  }

  private clearTgCallsFallbackTimer(): void {
    if (this.tgCallsFallbackTimer !== null) {
      window.clearTimeout(this.tgCallsFallbackTimer);
      this.tgCallsFallbackTimer = null;
    }
  }

  private scheduleOutgoingTgCallsProbe(): void {
    this.clearTgCallsFallbackTimer();
    this.tgCallsFallbackTimer = window.setTimeout(() => {
      this.tgCallsFallbackTimer = null;
      if (
        this.disposed ||
        this.peerSignalingMode !== 'unknown' ||
        this.tgCallsProbeSent ||
        !this.lastLocalSdpForTgCalls
      ) {
        return;
      }
      void this.emitTgCallsProbeFromLocalOffer();
    }, TGCALLS_OUTGOING_FALLBACK_MS);
  }

  private async emitTgCallsProbeFromLocalOffer(): Promise<void> {
    if (this.disposed || !this.cipher || !this.lastLocalSdpForTgCalls) return;
    if (this.tgCallsProbeSent && this.peerSignalingMode === 'unknown') return;
    this.tgCallsProbeSent = true;
    try {
      const parsed = parseLocalSdpForTgCalls(this.lastLocalSdpForTgCalls, {
        exchangeId: this.tgCallsLocalExchangeId,
        includeVideo: this.isVideoCallInit || Boolean(this.videoTrack),
        setupOverride: 'actpass',
      });
      if (
        !parsed.initialSetup.ufrag ||
        !parsed.initialSetup.pwd ||
        parsed.initialSetup.fingerprints.length === 0 ||
        parsed.negotiateChannels.contents.length === 0
      ) {
        return;
      }
      if (!this.tgCallsLocalInitialSetupSent) {
        this.tgCallsLocalInitialSetupSent = true;
        await this.emitEncrypted(
          parsed.initialSetup as unknown as Record<string, unknown>
        );
      }
      await this.emitEncrypted(
        parsed.negotiateChannels as unknown as Record<string, unknown>
      );
      const batch = buildTgCallsCandidatesBatch(this.localIceBuffer);
      if (batch) {
        await this.emitEncrypted(batch as unknown as Record<string, unknown>);
      }
    } catch (err) {
      console.warn('[WebCallEngine] tgcalls probe failed:', err);
    }
  }

  private emitSignalBars(bars: number): void {
    const clamped = Math.max(1, Math.min(4, Math.round(bars)));
    if (this.lastSignalBars === clamped) return;
    this.lastSignalBars = clamped;
    this.callbacks?.onSignalBars?.(clamped);
  }

  private startStatsMonitor(): void {
    if (this.statsTimer !== null || this.disposed) return;
    const poll = async () => {
      const pc = this.pc;
      if (this.disposed || !pc) return;
      if (pc.iceConnectionState === 'disconnected' || pc.connectionState === 'disconnected') {
        this.emitSignalBars(1);
        return;
      }
      if (typeof pc.getStats !== 'function') return;
      try {
        const stats = await pc.getStats();
        if (this.disposed) return;
        let rttMs: number | null = null;
        let totalRecv = 0;
        let totalLost = 0;
        let outboundAudioBytes = 0;
        stats.forEach((report) => {
          if (report.type === 'candidate-pair') {
            const pair = report as {
              state?: string;
              nominated?: boolean;
              currentRoundTripTime?: number;
            };
            if (
              (pair.state === 'succeeded' || pair.nominated) &&
              typeof pair.currentRoundTripTime === 'number' &&
              Number.isFinite(pair.currentRoundTripTime)
            ) {
              const candidateRtt = pair.currentRoundTripTime * 1000;
              if (rttMs === null || pair.nominated) {
                rttMs = candidateRtt;
              }
            }
          } else if (report.type === 'inbound-rtp') {
            const rtp = report as {
              kind?: string;
              packetsReceived?: number;
              packetsLost?: number;
            };
            if (rtp.kind === 'audio' || rtp.kind === 'video') {
              if (typeof rtp.packetsReceived === 'number' && rtp.packetsReceived > 0) {
                totalRecv += rtp.packetsReceived;
              }
              if (typeof rtp.packetsLost === 'number' && rtp.packetsLost > 0) {
                totalLost += rtp.packetsLost;
              }
            }
          } else if (report.type === 'outbound-rtp') {
            const rtp = report as {
              kind?: string;
              bytesSent?: number;
            };
            if (rtp.kind === 'audio' && typeof rtp.bytesSent === 'number') {
              outboundAudioBytes = Math.max(outboundAudioBytes, rtp.bytesSent);
            }
          }
        });

        // Guard against silent suspended Voice Mod tracks on mobile WebViews
        if (!this.muted && this.voiceModUsingModTrack && this.voiceModProc) {
          const deltaBytes = outboundAudioBytes - this.prevOutboundAudioBytes;
          if (!this.voiceModProc.isRunning() || deltaBytes <= 0) {
            this.outboundAudioStallTicks += 1;
            if (!this.voiceModProc.isRunning() || this.outboundAudioStallTicks >= 2) {
              const origTrack = this.rawMicStream?.getAudioTracks()[0];
              if (origTrack && origTrack.readyState === 'live' && this.audioSender) {
                origTrack.enabled = !this.muted;
                this.voiceModUsingModTrack = false;
                this.outboundAudioStallTicks = 0;
                void this.audioSender.replaceTrack(origTrack).catch(() => {});
              }
            }
          } else {
            this.outboundAudioStallTicks = 0;
          }
        } else {
          this.outboundAudioStallTicks = 0;
        }
        this.prevOutboundAudioBytes = outboundAudioBytes;

        const dRecv = Math.max(0, totalRecv - this.prevPacketsReceived);
        const dLost = Math.max(0, totalLost - this.prevPacketsLost);
        this.prevPacketsReceived = totalRecv;
        this.prevPacketsLost = totalLost;

        const dTotal = dRecv + dLost;
        const lossPct = dTotal >= 10 ? (dLost / dTotal) * 100 : 0;
        const effectiveRtt = rttMs ?? 0;

        let bars = 4;
        if (effectiveRtt >= 600 || lossPct >= 10) {
          bars = 1;
        } else if (effectiveRtt >= 300 || lossPct >= 4) {
          bars = 2;
        } else if (effectiveRtt >= 150 || lossPct >= 1) {
          bars = 3;
        }
        this.emitSignalBars(bars);
      } catch {
        // ignore getStats errors on unsupported WebViews
      }
    };
    void poll();
    this.statsTimer = window.setInterval(() => {
      void poll();
    }, 4000);
  }

  private clearRemoteVideoMuteTimer(): void {
    if (this.remoteVideoMuteTimer !== null) {
      window.clearTimeout(this.remoteVideoMuteTimer);
      this.remoteVideoMuteTimer = null;
    }
  }

  private bindRemoteVideoTrack(track: MediaStreamTrack, remoteStream: MediaStream): void {
    if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
      remoteStream.addTrack(track);
    }

    const preferredSource = (): VideoSource => {
      if (this.remoteDeclaredVideoSource === 'screen' || this.remoteVideoSource === 'screen') {
        return 'screen';
      }
      if (this.remoteDeclaredVideoSource !== 'none') return this.remoteDeclaredVideoSource;
      if (this.remoteVideoSource !== 'none') return this.remoteVideoSource;
      return 'front';
    };

    if (!track.muted) {
      this.remoteVideoHasPlayedFrames = true;
    }

    if (this.remoteDeclaredVideoSource === 'screen' || this.remoteVideoSource === 'screen') {
      this.clearRemoteVideoMuteTimer();
      this.remoteVideoEnabled = true;
      this.remoteVideoSource = 'screen';
      this.callbacks?.onRemoteMediaState(true, 'screen', this.remoteMuted);
    } else if (this.remoteVideoEnabled || this.remoteDeclaredVideoSource !== 'none') {
      this.clearRemoteVideoMuteTimer();
      const nextSource = preferredSource();
      this.remoteVideoEnabled = true;
      this.remoteVideoSource = nextSource;
      this.callbacks?.onRemoteMediaState(true, nextSource, this.remoteMuted);
    } else if (
      !track.muted &&
      Date.now() - this.remoteVideoExplicitlyOffAt > REMOTE_VIDEO_EXPLICIT_OFF_GUARD_MS
    ) {
      this.clearRemoteVideoMuteTimer();
      this.remoteVideoEnabled = true;
      this.remoteVideoSource = 'front';
      this.callbacks?.onRemoteMediaState(true, 'front', this.remoteMuted);
    }

    if (this.boundRemoteVideoTrackIds.has(track.id)) {
      return;
    }
    this.boundRemoteVideoTrackIds.add(track.id);

    track.onended = () => {
      if (this.disposed) return;
      this.boundRemoteVideoTrackIds.delete(track.id);
      remoteStream.removeTrack(track);
      const hasLiveVideo = remoteStream
        .getVideoTracks()
        .some((t) => t.readyState === 'live');
      const hasLiveUnmutedVideo = remoteStream
        .getVideoTracks()
        .some((t) => t.readyState === 'live' && !t.muted);
      if (!hasLiveUnmutedVideo) {
        this.clearRemoteVideoMuteTimer();
        this.remoteVideoHasPlayedFrames = false;
        this.remoteVideoEnabled = false;
        this.remoteVideoSource = 'none';
        if (!hasLiveVideo) {
          this.remoteDeclaredVideoSource = 'none';
        }
        this.callbacks?.onRemoteMediaState(false, 'none', this.remoteMuted);
      }
      this.emitStreamsSnapshot();
    };

    track.onunmute = () => {
      if (this.disposed) return;
      this.clearRemoteVideoMuteTimer();
      this.remoteVideoHasPlayedFrames = true;
      if (Date.now() - this.remoteVideoExplicitlyOffAt > REMOTE_VIDEO_EXPLICIT_OFF_GUARD_MS) {
        const nextSource = preferredSource();
        if (!this.remoteVideoEnabled || this.remoteVideoSource !== nextSource) {
          this.remoteVideoEnabled = true;
          this.remoteVideoSource = nextSource;
          this.callbacks?.onRemoteMediaState(true, nextSource, this.remoteMuted);
        }
      }
      this.emitStreamsSnapshot();
    };

    track.onmute = () => {
      if (this.disposed) return;
      this.scheduleRemoteVideoMuteHide();
      this.emitStreamsSnapshot();
    };
  }

  private syncRemoteVideoTracksFromReceivers(): void {
    const pc = this.pc;
    const remoteStream = this.remoteStream;
    if (!pc || !remoteStream || this.disposed) return;
    let changed = false;
    for (const rx of pc.getReceivers()) {
      const track = rx.track;
      if (!track || track.kind !== 'video' || track.readyState !== 'live') continue;
      const had = remoteStream.getVideoTracks().some((t) => t.id === track.id);
      this.bindRemoteVideoTrack(track, remoteStream);
      if (!had) changed = true;
    }
    if (changed) {
      this.emitStreamsSnapshot();
    }
  }

  private scheduleRemoteVideoMuteHide(): void {
    if (this.remoteVideoMuteTimer !== null) return;
    const sinceActivation = Date.now() - this.remoteMediaActivatedAt;
    const delayMs =
      !this.remoteVideoHasPlayedFrames &&
      this.remoteDeclaredVideoSource !== 'none' &&
      sinceActivation < REMOTE_VIDEO_START_GRACE_MS
        ? Math.max(REMOTE_VIDEO_MUTE_HIDE_MS, REMOTE_VIDEO_START_GRACE_MS - sinceActivation)
        : REMOTE_VIDEO_MUTE_HIDE_MS;

    this.remoteVideoMuteTimer = window.setTimeout(() => {
      this.remoteVideoMuteTimer = null;
      if (this.disposed || !this.remoteStream) return;
      const hasLiveUnmuted = this.remoteStream
        .getVideoTracks()
        .some((t) => t.readyState === 'live' && !t.muted);
      if (!hasLiveUnmuted && this.remoteVideoEnabled) {
        // Keep remoteDeclaredVideoSource intact so onUnmute restores 'screen' instead of 'front'
        this.remoteVideoHasPlayedFrames = false;
        this.remoteVideoEnabled = false;
        this.remoteVideoSource = 'none';
        this.callbacks?.onRemoteMediaState(false, 'none', this.remoteMuted);
        this.emitStreamsSnapshot();
      }
    }, delayMs);
  }

  private bindMediaDataChannel(channel: RTCDataChannel): void {
    if (this.mediaChannel && this.mediaChannel !== channel) {
      try {
        this.mediaChannel.close();
      } catch {
        // ignore
      }
    }
    this.mediaChannel = channel;
    channel.onopen = () => {
      if (this.disposed) return;
      this.clearTgCallsFallbackTimer();
      this.peerSignalingMode = 'luna-sdp';
      this.emitMediaState();
    };
    channel.onmessage = (ev) => {
      if (this.disposed || typeof ev.data !== 'string') return;
      try {
        const parsed = JSON.parse(ev.data) as Record<string, unknown>;
        if (!parsed || typeof parsed !== 'object') return;
        const type = parsed['@type'];
        if (type === 'MediaState') {
          this.applyRemoteMediaState(parsed);
        } else if (type === 'offer' || type === 'answer' || type === 'renegotiate') {
          this.incomingChain = this.incomingChain
            .then(async () => {
              if (this.disposed || !this.pc) return;
              await this.handleSignalingMessage(parsed);
            })
            .catch(() => {});
        }
      } catch {
        // ignore malformed data channel packet
      }
    };
    channel.onclose = () => {
      if (this.mediaChannel === channel) {
        this.mediaChannel = null;
      }
    };
  }

  private applyRemoteMediaState(msg: Record<string, unknown>): void {
    if (typeof msg.seq === 'number' && Number.isFinite(msg.seq)) {
      if (msg.seq <= this.lastRemoteMediaSeq) {
        return;
      }
      this.lastRemoteMediaSeq = msg.seq;
    }

    const videoState = typeof msg.videoState === 'string' ? msg.videoState : 'inactive';
    const screenState =
      typeof msg.screencastState === 'string' ? msg.screencastState : 'inactive';
    if (typeof msg.muted === 'boolean') {
      this.remoteMuted = msg.muted;
    }

    if (screenState === 'active') {
      this.clearRemoteVideoMuteTimer();
      this.remoteVideoExplicitlyOffAt = 0;
      const wasActive = this.remoteVideoEnabled && this.remoteVideoSource === 'screen';
      if (!wasActive) {
        this.remoteMediaActivatedAt = Date.now();
        this.remoteVideoHasPlayedFrames = Boolean(
          this.remoteStream?.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted)
        );
      }
      this.remoteDeclaredVideoSource = 'screen';
      this.remoteVideoEnabled = true;
      this.remoteVideoSource = 'screen';
      this.syncRemoteVideoTracksFromReceivers();
    } else if (videoState === 'active') {
      this.clearRemoteVideoMuteTimer();
      this.remoteVideoExplicitlyOffAt = 0;
      const wasActive = this.remoteVideoEnabled && this.remoteVideoSource === 'front';
      if (!wasActive) {
        this.remoteMediaActivatedAt = Date.now();
        this.remoteVideoHasPlayedFrames = Boolean(
          this.remoteStream?.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted)
        );
      }
      this.remoteDeclaredVideoSource = 'front';
      this.remoteVideoEnabled = true;
      this.remoteVideoSource = 'front';
      this.syncRemoteVideoTracksFromReceivers();
    } else {
      this.clearRemoteVideoMuteTimer();
      this.remoteVideoExplicitlyOffAt = Date.now();
      this.remoteMediaActivatedAt = 0;
      this.remoteVideoHasPlayedFrames = false;
      this.remoteDeclaredVideoSource = 'none';
      this.remoteVideoEnabled = false;
      this.remoteVideoSource = 'none';
    }

    this.callbacks?.onRemoteMediaState(
      this.remoteVideoEnabled,
      this.remoteVideoSource,
      this.remoteMuted
    );
    this.emitStreamsSnapshot();
  }

  private emitStreamsSnapshot(): void {
    const localSnap = this.localStream
      ? new MediaStream(this.localStream.getTracks())
      : null;
    const remoteSnap = this.remoteStream
      ? new MediaStream(this.remoteStream.getTracks())
      : null;
    this.callbacks?.onStreamsChanged(localSnap, remoteSnap);
  }

  private emitMediaState(): void {
    if (this.disposed) return;
    const isScreen = this.videoSource === 'screen' && Boolean(this.videoTrack);
    const isCam =
      (this.videoSource === 'front' || this.videoSource === 'back') &&
      Boolean(this.videoTrack);
    const payload: Record<string, unknown> = {
      '@type': 'MediaState',
      seq: ++this.localMediaSeq,
      muted: this.muted,
      lowBattery: false,
      videoState: isCam ? 'active' : 'inactive',
      videoRotation: 0,
      screencastState: isScreen ? 'active' : 'inactive',
    };

    // Send instantly over peer-to-peer DataChannel if open
    if (this.mediaChannel && this.mediaChannel.readyState === 'open') {
      try {
        this.mediaChannel.send(JSON.stringify(payload));
      } catch {
        // ignore and rely on MTProto signaling below
      }
    }

    // Always mirror via MTProto encrypted signaling for compatibility/fallback
    if (this.cipher) {
      void this.emitEncrypted(payload);
    }
  }

  private emitSdpSignal(payload: Record<string, unknown>): Promise<void> {
    const withSeq: Record<string, unknown> = {
      ...payload,
      sigSeq: ++this.localSigSeq,
    };

    // Dual-path delivery: send instantly over open P2P DataChannel AND mirror via MTProto signaling
    if (this.mediaChannel && this.mediaChannel.readyState === 'open') {
      try {
        this.mediaChannel.send(JSON.stringify(withSeq));
      } catch {
        // fallback to MTProto signaling below
      }
    }

    if (this.cipher) {
      return this.emitEncrypted(withSeq);
    }
    return Promise.resolve();
  }

  public sendCustomJson(payload: Record<string, unknown>): boolean {
    if (this.disposed) return false;
    let sent = false;
    if (this.mediaChannel && this.mediaChannel.readyState === 'open') {
      try {
        this.mediaChannel.send(JSON.stringify(payload));
        sent = true;
      } catch {
        // fallback to signaling below
      }
    }
    if (this.cipher) {
      void this.emitEncrypted(payload);
      sent = true;
    }
    return sent;
  }

  private ensureAudioTransceiverSendRecv(): void {
    const pc = this.pc;
    if (!pc) return;
    for (const tx of pc.getTransceivers()) {
      if ((tx as {stopped?: boolean}).stopped) continue;
      const isAudioTx =
        tx.receiver?.track?.kind === 'audio' ||
        tx.sender?.track?.kind === 'audio' ||
        (this.audioSender !== null && tx.sender === this.audioSender);
      if (!isAudioTx) continue;
      try {
        if (this.audioSender && tx.direction !== 'sendrecv') {
          tx.direction = 'sendrecv';
        }
      } catch {
        // ignore unsupported direction changes
      }
    }
  }

  private ensureVideoTransceiverDirectionsForOffer(): void {
    this.ensureAudioTransceiverSendRecv();
    const pc = this.pc;
    if (!pc) return;
    for (const tx of pc.getTransceivers()) {
      if ((tx as {stopped?: boolean}).stopped) continue;
      const isVideoTx =
        tx.receiver?.track?.kind === 'video' || tx.sender?.track?.kind === 'video';
      if (!isVideoTx) continue;
      try {
        if (this.videoTrack) {
          if (tx.direction !== 'sendrecv') {
            tx.direction = 'sendrecv';
          }
        } else if (tx.direction === 'inactive') {
          tx.direction = 'recvonly';
        }
      } catch {
        // ignore
      }
    }
  }

  private ensureVideoTransceiverDirectionsForAnswer(): void {
    this.ensureAudioTransceiverSendRecv();
    const pc = this.pc;
    if (!pc) return;
    for (const tx of pc.getTransceivers()) {
      if ((tx as {stopped?: boolean}).stopped) continue;
      const isVideoTx =
        tx.receiver?.track?.kind === 'video' || tx.sender?.track?.kind === 'video';
      if (!isVideoTx) continue;
      if (this.videoTrack) {
        if (tx.direction !== 'sendrecv') {
          try {
            tx.direction = 'sendrecv';
          } catch {
            // ignore
          }
        }
      } else if (tx.direction === 'inactive') {
        try {
          tx.direction = 'recvonly';
        } catch {
          // ignore
        }
      }
    }
  }

  private async renegotiate(): Promise<void> {
    const pc = this.pc;
    if (!pc || this.disposed) return;
    if (this.makingOffer || pc.signalingState !== 'stable') {
      this.pendingRenegotiation = true;
      return;
    }
    this.pendingRenegotiation = false;
    this.makingOffer = true;
    try {
      this.ensureVideoTransceiverDirectionsForOffer();
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      if (this.disposed || !this.pc) return;
      if (pc.signalingState !== 'stable') {
        this.pendingRenegotiation = true;
        return;
      }
      await pc.setLocalDescription(offer);
      if (offer.sdp) {
        this.lastLocalSdpForTgCalls = offer.sdp;
        this.tgCallsLocalOfferMids = extractOfferMids(offer.sdp);
        if (this.peerSignalingMode === 'tgcalls') {
          await this.emitTgCallsFromLocalSdp(offer.sdp, {
            exchangeId: ++this.tgCallsLocalExchangeId,
            includeVideo:
              this.isVideoCallInit ||
              Boolean(this.videoTrack) ||
              (this.tgCallsRemoteChannels?.contents.some((c) => c['@type'] === 'video') ?? false),
            setupOverride: 'actpass',
          });
        } else {
          await this.emitSdpSignal({'@type': 'offer', sdp: offer.sdp});
        }
      }
    } catch (err) {
      console.warn('[WebCallEngine] renegotiation failed:', err);
    } finally {
      this.makingOffer = false;
      if (!this.disposed && pc.signalingState === 'stable') {
        if (this.pendingPeerRenegotiationAsk) {
          this.pendingPeerRenegotiationAsk = false;
          void this.emitSdpSignal({'@type': 'renegotiate'});
        } else if (this.pendingRenegotiation) {
          void this.renegotiate();
        }
      }
    }
  }

  private async triggerIceRestartOffer(): Promise<void> {
    const pc = this.pc;
    if (!pc || this.disposed || !this.isOutgoing) return;
    if (this.makingOffer || pc.signalingState !== 'stable') return;
    this.makingOffer = true;
    try {
      const offer = await pc.createOffer({
        iceRestart: true,
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      if (this.disposed || !this.pc) return;
      await pc.setLocalDescription(offer);
      if (offer.sdp) {
        this.lastLocalSdpForTgCalls = offer.sdp;
        this.tgCallsLocalOfferMids = extractOfferMids(offer.sdp);
        if (this.peerSignalingMode === 'tgcalls') {
          this.tgCallsLocalInitialSetupSent = false;
          await this.emitTgCallsFromLocalSdp(offer.sdp, {
            exchangeId: ++this.tgCallsLocalExchangeId,
            includeVideo:
              this.isVideoCallInit ||
              Boolean(this.videoTrack) ||
              (this.tgCallsRemoteChannels?.contents.some((c) => c['@type'] === 'video') ?? false),
            setupOverride: 'actpass',
          });
        } else {
          await this.emitSdpSignal({'@type': 'offer', sdp: offer.sdp});
        }
      }
    } catch {
      // ignore ICE restart errors
    } finally {
      this.makingOffer = false;
    }
  }

  private queueOutgoing(task: () => Promise<void>): Promise<void> {
    this.outgoingChain = this.outgoingChain
      .then(async () => {
        if (this.disposed) return;
        await task();
      })
      .catch((err) => {
        console.warn('[WebCallEngine] outgoing signaling failed:', err);
      });
    return this.outgoingChain;
  }

  private emitEncrypted(payload: Record<string, unknown>): Promise<void> {
    return this.queueOutgoing(async () => {
      if (this.disposed || !this.cipher) return;
      const encrypted = await this.cipher.encryptJson(payload);
      if (!this.disposed) {
        this.callbacks?.onSignalingData(encrypted);
      }
    });
  }

  public receiveSignalingData(callId: string, rawPacket: Uint8Array): Promise<void> {
    this.incomingChain = this.incomingChain
      .then(async () => {
        if (this.disposed || this.activeCallId !== callId || !this.cipher || !this.pc) {
          return;
        }
        try {
          const {messages} = await this.cipher.decryptPacket(rawPacket);
          if (this.cipher.hasPendingAcks() && !this.disposed) {
            void this.queueOutgoing(async () => {
              if (this.disposed || !this.cipher) return;
              const ackPacket = await this.cipher.encryptServicePacket(false);
              if (ackPacket && !this.disposed) {
                this.callbacks?.onSignalingData(ackPacket);
              }
            });
          }
          for (const msg of messages) {
            await this.handleSignalingMessage(msg);
          }
        } catch (err) {
          console.warn('[WebCallEngine] decrypt/handle signaling error:', err);
        }
      })
      .catch(() => {});
    return this.incomingChain;
  }

  private async handleSignalingMessage(msg: Record<string, unknown>): Promise<void> {
    const pc = this.pc;
    if (!pc || this.disposed) return;
    const type = typeof msg['@type'] === 'string' ? msg['@type'] : '';

    if (type === 'offer' && typeof msg.sdp === 'string') {
      this.clearTgCallsFallbackTimer();
      this.peerSignalingMode = 'luna-sdp';
      if (typeof msg.sigSeq === 'number' && Number.isFinite(msg.sigSeq)) {
        if (msg.sigSeq <= this.lastRemoteSigSeq) {
          return;
        }
        this.lastRemoteSigSeq = msg.sigSeq;
      }
      const polite = !this.isOutgoing;
      const offerCollision = this.makingOffer || pc.signalingState !== 'stable';
      if (offerCollision && !polite) {
        // Never silently lose a peer's screen-share/camera renegotiation offer:
        // ask the peer to re-send once our local negotiation settles.
        this.pendingPeerRenegotiationAsk = true;
        return;
      }
      if (offerCollision && polite) {
        await pc.setLocalDescription({type: 'rollback'}).catch(() => {});
      }
      await pc.setRemoteDescription({type: 'offer', sdp: msg.sdp});
      await this.flushPendingCandidates();
      this.ensureVideoTransceiverDirectionsForAnswer();
      const answer = await pc.createAnswer();
      if (this.disposed) return;
      await pc.setLocalDescription(answer);
      this.syncRemoteVideoTracksFromReceivers();
      if (answer.sdp) {
        await this.emitSdpSignal({
          '@type': 'answer',
          sdp: answer.sdp,
        });
      }
      // Keep local mute/video/screen state synced after every renegotiation
      this.emitMediaState();
      if (this.pendingPeerRenegotiationAsk && pc.signalingState === 'stable') {
        this.pendingPeerRenegotiationAsk = false;
        void this.emitSdpSignal({'@type': 'renegotiate'});
      } else if (this.pendingRenegotiation && pc.signalingState === 'stable') {
        void this.renegotiate();
      }
      return;
    }

    if (type === 'answer' && typeof msg.sdp === 'string') {
      this.clearTgCallsFallbackTimer();
      this.peerSignalingMode = 'luna-sdp';
      if (typeof msg.sigSeq === 'number' && Number.isFinite(msg.sigSeq)) {
        if (msg.sigSeq <= this.lastRemoteSigSeq) {
          return;
        }
        this.lastRemoteSigSeq = msg.sigSeq;
      }
      if (pc.signalingState === 'have-local-offer') {
        await pc.setRemoteDescription({type: 'answer', sdp: msg.sdp});
        await this.flushPendingCandidates();
        this.syncRemoteVideoTracksFromReceivers();
        this.emitMediaState();
        const afterState: RTCSignalingState = this.pc?.signalingState ?? 'closed';
        if (this.pendingPeerRenegotiationAsk && afterState === 'stable') {
          this.pendingPeerRenegotiationAsk = false;
          void this.emitSdpSignal({'@type': 'renegotiate'});
        } else if (this.pendingRenegotiation) {
          void this.renegotiate();
        }
      }
      return;
    }

    if (type === 'renegotiate') {
      if (this.peerSignalingMode === 'unknown') {
        this.clearTgCallsFallbackTimer();
        this.peerSignalingMode = 'luna-sdp';
      }
      if (typeof msg.sigSeq === 'number' && Number.isFinite(msg.sigSeq)) {
        if (msg.sigSeq <= this.lastRemoteSigSeq) {
          return;
        }
        this.lastRemoteSigSeq = msg.sigSeq;
      }
      if (msg.iceRestart === true && this.isOutgoing) {
        void this.triggerIceRestartOffer();
        return;
      }
      if (this.videoTrack || this.pendingRenegotiation) {
        void this.renegotiate();
      }
      return;
    }

    if (type === 'candidate' && typeof msg.sdp === 'string') {
      const init: RTCIceCandidateInit = {
        candidate: msg.sdp,
        sdpMid: typeof msg.mid === 'string' ? msg.mid : '0',
        sdpMLineIndex: typeof msg.mline === 'number' ? msg.mline : 0,
      };
      if (pc.remoteDescription) {
        await pc.addIceCandidate(init).catch(() => {});
      } else {
        this.pendingCandidates.push(init);
      }
      return;
    }

    if (isTgCallsSignalingType(type)) {
      this.clearTgCallsFallbackTimer();
      const switchedToTgCalls = this.peerSignalingMode !== 'tgcalls';
      this.peerSignalingMode = 'tgcalls';
      if (switchedToTgCalls && this.isOutgoing && !this.tgCallsProbeSent && this.lastLocalSdpForTgCalls) {
        // Peer initiated tgcalls before our 2.2s probe fired: send our setup/channels/candidates too
        void this.emitTgCallsProbeFromLocalOffer();
      }

      if (type === 'InitialSetup') {
        const parsed = parseIncomingInitialSetup(msg);
        if (parsed) {
          this.tgCallsRemoteSetup = parsed;
          await this.tryApplyRemoteTgCallsState();
        }
        return;
      }

      if (type === 'NegotiateChannels') {
        const parsed = parseIncomingNegotiateChannels(msg);
        if (parsed) {
          this.tgCallsRemoteChannels = parsed;
          await this.tryApplyRemoteTgCallsState();
        }
        return;
      }

      if (type === 'Candidates') {
        const incoming = parseIncomingCandidatesMessage(msg);
        for (const raw of incoming) {
          const normalized = this.resolveTgCallsCandidateMid(raw);
          if (pc.remoteDescription) {
            await pc.addIceCandidate(normalized).catch(() => {});
          } else {
            this.pendingCandidates.push(normalized);
          }
        }
        return;
      }
    }

    if (type === 'MediaState') {
      this.applyRemoteMediaState(msg);
      return;
    }

    if (type === 'LunaGroupCallMessage' || type === 'LunaConferenceInvite') {
      this.callbacks?.onCustomMessage?.(msg);
    }
  }

  private resolveTgCallsCandidateMid(cand: RTCIceCandidateInit): RTCIceCandidateInit {
    if (this.tgCallsRemoteMids.length === 0) {
      return cand;
    }
    const rawMid = typeof cand.sdpMid === 'string' ? cand.sdpMid : '';
    const direct = this.tgCallsRemoteMids.find((m) => m.mid === rawMid);
    if (direct) {
      return {
        candidate: cand.candidate,
        sdpMid: direct.mid,
        sdpMLineIndex: direct.mline,
      };
    }
    const byKind =
      rawMid === 'audio' || rawMid === 'video'
        ? this.tgCallsRemoteMids.find((m) => m.kind === rawMid)
        : undefined;
    if (byKind) {
      return {
        candidate: cand.candidate,
        sdpMid: byKind.mid,
        sdpMLineIndex: byKind.mline,
      };
    }
    const mline = typeof cand.sdpMLineIndex === 'number' ? cand.sdpMLineIndex : 0;
    const byMline = this.tgCallsRemoteMids.find((m) => m.mline === mline);
    if (byMline) {
      return {
        candidate: cand.candidate,
        sdpMid: byMline.mid,
        sdpMLineIndex: byMline.mline,
      };
    }
    return cand;
  }

  private async emitTgCallsFromLocalSdp(
    sdp: string,
    opts: {
      exchangeId: number;
      includeVideo: boolean;
      setupOverride?: 'actpass' | 'active' | 'passive';
      flushBufferedCandidates?: boolean;
    }
  ): Promise<void> {
    if (this.disposed || !this.cipher) return;
    const parsed = parseLocalSdpForTgCalls(sdp, {
      exchangeId: opts.exchangeId,
      includeVideo: opts.includeVideo,
      setupOverride: opts.setupOverride,
    });
    if (
      !parsed.initialSetup.ufrag ||
      !parsed.initialSetup.pwd ||
      parsed.initialSetup.fingerprints.length === 0 ||
      parsed.negotiateChannels.contents.length === 0
    ) {
      return;
    }
    if (!this.tgCallsLocalInitialSetupSent) {
      this.tgCallsLocalInitialSetupSent = true;
      await this.emitEncrypted(
        parsed.initialSetup as unknown as Record<string, unknown>
      );
    }
    await this.emitEncrypted(
      parsed.negotiateChannels as unknown as Record<string, unknown>
    );
    if (opts.flushBufferedCandidates) {
      const batch = buildTgCallsCandidatesBatch(this.localIceBuffer);
      if (batch) {
        await this.emitEncrypted(batch as unknown as Record<string, unknown>);
      }
    }
  }

  private async tryApplyRemoteTgCallsState(): Promise<void> {
    const pc = this.pc;
    const setup = this.tgCallsRemoteSetup;
    const channels = this.tgCallsRemoteChannels;
    if (!pc || this.disposed || !setup || !channels) return;

    const signature = [
      setup.ufrag,
      setup.pwd,
      channels.exchangeId,
      channels.contents.map((c) => `${c['@type']}:${c.ssrc}:${c.mid ?? ''}`).join(','),
    ].join('|');
    if (signature === this.tgCallsLastAppliedSignature) {
      return;
    }

    const peerSetup = setup.fingerprints[0]?.setup ?? 'actpass';
    const hasLocalOffer = pc.signalingState === 'have-local-offer';
    const looksLikeAnswer =
      hasLocalOffer &&
      (peerSetup === 'active' ||
        peerSetup === 'passive' ||
        (channels.exchangeId !== 0 && channels.exchangeId === this.tgCallsLocalExchangeId));

    if (looksLikeAnswer) {
      const built = buildRemoteSdpFromTgCalls(setup, channels, {
        isOffer: false,
        sessionId: this.tgCallsSessionId,
        sessionVersion: this.tgCallsSessionVersion++,
        localOfferMids: this.tgCallsLocalOfferMids,
      });
      this.tgCallsRemoteMids = built.mids;
      await pc.setRemoteDescription({type: 'answer', sdp: built.sdp});
      this.tgCallsLastAppliedSignature = signature;
      await this.flushPendingCandidates();
      this.syncRemoteVideoTracksFromReceivers();
      this.emitMediaState();
      return;
    }

    if (hasLocalOffer) {
      // Glare resolution: polite peer rolls back local offer and answers remote offer.
      const polite =
        !this.isOutgoing ||
        (channels.exchangeId !== 0 && this.tgCallsLocalExchangeId > channels.exchangeId);
      if (!polite) {
        return;
      }
      await pc.setLocalDescription({type: 'rollback'}).catch(() => {});
    }

    const builtOffer = buildRemoteSdpFromTgCalls(setup, channels, {
      isOffer: true,
      sessionId: this.tgCallsSessionId,
      sessionVersion: this.tgCallsSessionVersion++,
    });
    this.tgCallsRemoteMids = builtOffer.mids;
    await pc.setRemoteDescription({type: 'offer', sdp: builtOffer.sdp});
    this.tgCallsLastAppliedSignature = signature;
    await this.flushPendingCandidates();
    this.ensureVideoTransceiverDirectionsForAnswer();
    const answer = await pc.createAnswer();
    if (this.disposed) return;
    await pc.setLocalDescription(answer);
    this.syncRemoteVideoTracksFromReceivers();
    if (answer.sdp) {
      this.lastLocalSdpForTgCalls = answer.sdp;
      const remoteHasVideo = channels.contents.some((c) => c['@type'] === 'video');
      await this.emitTgCallsFromLocalSdp(answer.sdp, {
        exchangeId: channels.exchangeId || this.tgCallsLocalExchangeId,
        includeVideo: remoteHasVideo || Boolean(this.videoTrack),
        flushBufferedCandidates: true,
      });
    }
    this.emitMediaState();
  }

  private async flushPendingCandidates(): Promise<void> {
    if (!this.pc || !this.pc.remoteDescription) return;
    const queued = this.pendingCandidates.splice(0);
    for (const c of queued) {
      const normalized =
        this.peerSignalingMode === 'tgcalls' ? this.resolveTgCallsCandidateMid(c) : c;
      await this.pc.addIceCandidate(normalized).catch(() => {});
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.rawMicStream) {
      for (const track of this.rawMicStream.getAudioTracks()) {
        track.enabled = !muted;
      }
    }
    if (this.voiceModProc) {
      for (const track of this.voiceModProc.stream.getAudioTracks()) {
        track.enabled = !muted;
      }
    }
    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = !muted;
      }
    }
    this.emitMediaState();
  }

  private stopNativeScreenShare(stopService = true): void {
    if (this.nativeScreenResultCleanup) {
      const cleanup = this.nativeScreenResultCleanup;
      this.nativeScreenResultCleanup = null;
      cleanup();
    }
    if (this.nativeScreenPollTimer !== null) {
      window.clearInterval(this.nativeScreenPollTimer);
      this.nativeScreenPollTimer = null;
    }
    if (this.nativeScreenStopHandler && typeof window !== 'undefined') {
      window.removeEventListener('luna-screen-share-stopped', this.nativeScreenStopHandler);
      this.nativeScreenStopHandler = null;
    }
    const wasActive = this.nativeScreenActive;
    this.nativeScreenActive = false;
    if (stopService && wasActive) {
      const bridge = getAndroidScreenShareBridge();
      try {
        bridge?.stopScreenShare?.();
      } catch {
        // ignore
      }
    }
  }

  private async captureAndroidScreenShareStream(
    bridge: LunaScreenShareBridge
  ): Promise<MediaStream> {
    this.stopNativeScreenShare(true);

    const grantedInfo = await new Promise<{width: number; height: number}>(
      (resolve, reject) => {
        let settled = false;
        const finish = (cb: () => void) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timeoutId);
          window.removeEventListener('luna-screen-share-result', onResult);
          this.nativeScreenResultCleanup = null;
          cb();
        };
        const onResult = (ev: Event) => {
          const detail = (
            ev as CustomEvent<{granted?: boolean; width?: number; height?: number; reason?: string}>
          ).detail;
          if (detail?.granted) {
            finish(() =>
              resolve({
                width: Number(detail.width) || Number(bridge.getWidth?.()) || 720,
                height: Number(detail.height) || Number(bridge.getHeight?.()) || 1280,
              })
            );
          } else {
            const err = new Error(detail?.reason || 'cancelled');
            err.name =
              detail?.reason === 'cancelled' || detail?.reason === 'foreground_denied'
                ? 'NotAllowedError'
                : 'NotReadableError';
            finish(() => reject(err));
          }
        };
        const timeoutId = window.setTimeout(() => {
          const err = new Error('timeout');
          err.name = 'AbortError';
          finish(() => reject(err));
        }, 60_000);

        this.nativeScreenResultCleanup = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timeoutId);
          window.removeEventListener('luna-screen-share-result', onResult);
          const err = new Error('cancelled');
          err.name = 'AbortError';
          reject(err);
        };

        window.addEventListener('luna-screen-share-result', onResult);
        try {
          bridge.startScreenShare?.();
        } catch (err) {
          finish(() => reject(err));
        }
      }
    );

    if (this.disposed) {
      try {
        bridge.stopScreenShare?.();
      } catch {
        // ignore
      }
      const err = new Error('disposed');
      err.name = 'AbortError';
      throw err;
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, grantedInfo.width);
    canvas.height = Math.max(2, grantedInfo.height);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#060a14';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    const canvasAny = canvas as HTMLCanvasElement & {
      captureStream?: (frameRate?: number) => MediaStream;
    };
    if (typeof canvasAny.captureStream !== 'function') {
      try {
        bridge.stopScreenShare?.();
      } catch {
        // ignore
      }
      throw new Error('captureStream not supported');
    }

    const stream = canvasAny.captureStream(10);
    const videoTrack = stream.getVideoTracks()[0] as (MediaStreamTrack & {
      requestFrame?: () => void;
    }) | undefined;
    this.nativeScreenActive = true;

    let lastSeq = 0;
    let lastDrawAt = Date.now();
    let decoding = false;
    const triggerCanvasFrame = () => {
      try {
        videoTrack?.requestFrame?.();
      } catch {
        // ignore if unsupported
      }
    };
    triggerCanvasFrame();

    this.nativeScreenPollTimer = window.setInterval(() => {
      if (this.disposed || !this.nativeScreenActive || decoding) return;
      let payload: string | null = null;
      try {
        payload = bridge.getLatestFrame?.(lastSeq) ?? null;
      } catch {
        return;
      }
      if (!payload) {
        // Keep Android WebView encoder alive with periodic frame trigger on static screens
        if (Date.now() - lastDrawAt >= 2500) {
          lastDrawAt = Date.now();
          triggerCanvasFrame();
        }
        return;
      }

      const p1 = payload.indexOf('|');
      const p2 = p1 >= 0 ? payload.indexOf('|', p1 + 1) : -1;
      const p3 = p2 >= 0 ? payload.indexOf('|', p2 + 1) : -1;
      if (p1 <= 0 || p2 <= p1 || p3 <= p2) return;

      const seq = Number(payload.slice(0, p1));
      const frameW = Number(payload.slice(p1 + 1, p2));
      const frameH = Number(payload.slice(p2 + 1, p3));
      const b64 = payload.slice(p3 + 1);
      if (!Number.isFinite(seq) || seq === lastSeq || !b64) return;

      lastSeq = seq;
      decoding = true;
      const img = new Image();
      img.onload = () => {
        decoding = false;
        if (!this.disposed && this.nativeScreenActive && ctx) {
          const targetW = frameW > 1 ? frameW : img.naturalWidth || canvas.width;
          const targetH = frameH > 1 ? frameH : img.naturalHeight || canvas.height;
          if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          lastDrawAt = Date.now();
          triggerCanvasFrame();
        }
        img.onload = null;
        img.onerror = null;
        img.src = '';
      };
      img.onerror = () => {
        decoding = false;
        img.onload = null;
        img.onerror = null;
        img.src = '';
      };
      img.src = `data:image/jpeg;base64,${b64}`;
    }, 100);

    this.nativeScreenStopHandler = () => {
      if (this.disposed) return;
      this.stopNativeScreenShare(false);
      if (this.videoTrack === videoTrack && this.videoSource === 'screen') {
        this.videoSource = 'none';
        this.emitMediaState();
        void this.replaceVideoTrack(null).then(() => {
          this.emitMediaState();
          this.callbacks?.onLocalMediaState?.('none', this.facingMode);
        });
      }
    };
    window.addEventListener('luna-screen-share-stopped', this.nativeScreenStopHandler);

    return stream;
  }

  public async setVideoSource(source: VideoSource): Promise<{
    ok: boolean;
    activeSource: VideoSource;
    facingMode: 'user' | 'environment';
  }> {
    if (this.disposed || !this.pc) {
      return {ok: false, activeSource: this.videoSource, facingMode: this.facingMode};
    }

    if (source === 'none') {
      this.videoSource = 'none';
      this.stopNativeScreenShare(true);
      // Notify peer IMMEDIATELY before track teardown so their UI hides video with zero freeze
      this.emitMediaState();
      await this.replaceVideoTrack(null);
      this.emitMediaState();
      this.callbacks?.onLocalMediaState?.('none', this.facingMode);
      return {ok: true, activeSource: 'none', facingMode: this.facingMode};
    }

    const isScreen = source === 'screen';
    try {
      let nextStream: MediaStream;
      if (isScreen) {
        const androidBridge = getAndroidScreenShareBridge();
        if (androidBridge) {
          nextStream = await this.captureAndroidScreenShareStream(androidBridge);
        } else {
          if (!navigator.mediaDevices?.getDisplayMedia) {
            this.callbacks?.onError('Демонстрация экрана не поддерживается этим браузером.');
            return {ok: false, activeSource: this.videoSource, facingMode: this.facingMode};
          }
          try {
            const mobile = isMobileDevice();
            nextStream = await navigator.mediaDevices.getDisplayMedia({
              video: {
                frameRate: {ideal: 15, max: mobile ? 15 : 24},
                width: {ideal: mobile ? 960 : 1280, max: mobile ? 1280 : 1920},
                height: {ideal: mobile ? 540 : 720, max: mobile ? 720 : 1080},
              },
              audio: false,
            });
          } catch (constraintErr) {
            const name =
              constraintErr && typeof constraintErr === 'object' && 'name' in constraintErr
                ? String((constraintErr as {name?: unknown}).name)
                : '';
            if (name === 'OverconstrainedError' || name === 'TypeError') {
              nextStream = await navigator.mediaDevices.getDisplayMedia({video: true, audio: false});
            } else {
              throw constraintErr;
            }
          }
        }
      } else {
        const wantEnv = source === 'back';
        const nextFacing: 'user' | 'environment' = wantEnv ? 'environment' : 'user';
        try {
          nextStream = await navigator.mediaDevices.getUserMedia({
            video: getCameraConstraints(nextFacing),
            audio: false,
          });
        } catch (camErr) {
          const errName =
            camErr && typeof camErr === 'object' && 'name' in camErr
              ? String((camErr as {name?: unknown}).name)
              : '';
          if (
            errName === 'NotAllowedError' ||
            errName === 'PermissionDeniedError'
          ) {
            throw camErr;
          }
          try {
            nextStream = await navigator.mediaDevices.getUserMedia({
              video: {facingMode: {ideal: nextFacing}},
              audio: false,
            });
          } catch {
            nextStream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          }
        }
        this.stopNativeScreenShare(true);
        this.facingMode = nextFacing;
      }

      if (this.disposed) {
        nextStream.getTracks().forEach((t) => t.stop());
        if (isScreen) this.stopNativeScreenShare(true);
        return {ok: false, activeSource: 'none', facingMode: this.facingMode};
      }

      const newTrack = nextStream.getVideoTracks()[0] ?? null;
      if (!newTrack) {
        if (isScreen) this.stopNativeScreenShare(true);
        return {ok: false, activeSource: this.videoSource, facingMode: this.facingMode};
      }

      if (isScreen) {
        try {
          if ('contentHint' in newTrack) {
            newTrack.contentHint = 'detail';
          }
        } catch {
          // ignore
        }
        newTrack.onended = () => {
          if (!this.disposed && this.videoTrack === newTrack) {
            this.videoSource = 'none';
            this.stopNativeScreenShare(true);
            this.emitMediaState();
            void this.replaceVideoTrack(null).then(() => {
              this.emitMediaState();
              this.callbacks?.onLocalMediaState?.('none', this.facingMode);
            });
          }
        };
      }

      this.videoSource = source;
      await this.replaceVideoTrack(newTrack);
      this.emitMediaState();
      this.callbacks?.onLocalMediaState?.(source, this.facingMode);
      return {ok: true, activeSource: source, facingMode: this.facingMode};
    } catch (err) {
      this.callbacks?.onError(humanizeGetUserMediaError(err, isScreen));
      return {ok: false, activeSource: this.videoSource, facingMode: this.facingMode};
    }
  }

  private async replaceVideoTrack(newTrack: MediaStreamTrack | null): Promise<void> {
    if (this.videoTrack && this.videoTrack !== newTrack) {
      try {
        this.videoTrack.onended = null;
        this.videoTrack.stop();
      } catch {
        // ignore
      }
      if (this.localStream) {
        this.localStream.removeTrack(this.videoTrack);
      }
    }
    this.videoTrack = newTrack;

    if (newTrack && this.localStream) {
      if (!this.localStream.getVideoTracks().some((t) => t.id === newTrack.id)) {
        this.localStream.addTrack(newTrack);
      }
    }

    if (this.pc) {
      // Reuse existing video sender/transceiver to avoid duplicate video m-lines
      let sender = this.videoSender;
      if (sender) {
        const senderTx = this.pc.getTransceivers().find((t) => t.sender === sender);
        if (!senderTx || (senderTx as {stopped?: boolean}).stopped) {
          sender = null;
          this.videoSender = null;
        }
      }
      if (!sender) {
        const existingTx = this.pc
          .getTransceivers()
          .find(
            (tx) =>
              !(tx as {stopped?: boolean}).stopped &&
              (tx.receiver?.track?.kind === 'video' || tx.sender?.track?.kind === 'video')
          );
        if (existingTx) {
          sender = existingTx.sender;
          this.videoSender = sender;
        }
      }

      if (sender) {
        const tx = this.pc.getTransceivers().find((t) => t.sender === sender);
        await sender.replaceTrack(newTrack);
        if (newTrack) {
          applyVideoSenderLimits(sender, this.videoSource === 'screen');
          const directionNotSending =
            !tx ||
            (tx.direction !== 'sendrecv' && tx.direction !== 'sendonly') ||
            (tx.currentDirection !== null &&
              tx.currentDirection !== 'sendrecv' &&
              tx.currentDirection !== 'sendonly');
          if (directionNotSending) {
            if (tx && tx.direction !== 'sendrecv' && tx.direction !== 'sendonly') {
              try {
                tx.direction = 'sendrecv';
              } catch {
                // ignore
              }
            }
            await this.renegotiate();
          }
        }
      } else if (newTrack && this.localStream) {
        this.videoSender = this.pc.addTrack(newTrack, this.localStream);
        applyVideoSenderLimits(this.videoSender, this.videoSource === 'screen');
        await this.renegotiate();
      }
    }

    this.emitStreamsSnapshot();
  }

  public stop(): void {
    this.disposed = true;
    this.activeCallId = null;
    this.pendingCandidates = [];
    this.incomingChain = Promise.resolve();
    this.outgoingChain = Promise.resolve();
    this.clearRemoteVideoMuteTimer();
    this.stopNativeScreenShare(true);
    if (this.disconnectGraceTimer !== null) {
      window.clearTimeout(this.disconnectGraceTimer);
      this.disconnectGraceTimer = null;
    }
    if (this.iceRestartWaitTimer !== null) {
      window.clearTimeout(this.iceRestartWaitTimer);
      this.iceRestartWaitTimer = null;
    }
    if (this.resendTimer !== null) {
      window.clearInterval(this.resendTimer);
      this.resendTimer = null;
    }
    if (this.statsTimer !== null) {
      window.clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    this.lastSignalBars = null;
    this.prevPacketsReceived = 0;
    this.prevPacketsLost = 0;
    this.iceRestartAttempted = false;
    this.clearTgCallsFallbackTimer();
    this.peerSignalingMode = 'unknown';
    this.isVideoCallInit = false;
    this.tgCallsProbeSent = false;
    this.tgCallsLocalInitialSetupSent = false;
    this.tgCallsRemoteSetup = null;
    this.tgCallsRemoteChannels = null;
    this.tgCallsRemoteMids = [];
    this.tgCallsLocalOfferMids = [];
    this.tgCallsLastAppliedSignature = '';
    this.localIceBuffer = [];
    this.lastLocalSdpForTgCalls = '';
    this.cipher = null;
    this.videoSender = null;
    this.videoSource = 'none';
    this.remoteVideoEnabled = false;
    this.remoteVideoSource = 'none';
    this.remoteDeclaredVideoSource = 'none';
    this.remoteMediaActivatedAt = 0;
    this.remoteVideoHasPlayedFrames = false;
    this.remoteMuted = false;
    this.localMediaSeq = 0;
    this.lastRemoteMediaSeq = 0;
    this.localSigSeq = 0;
    this.lastRemoteSigSeq = 0;
    this.remoteVideoExplicitlyOffAt = 0;
    this.boundRemoteVideoTrackIds.clear();
    this.makingOffer = false;
    this.pendingRenegotiation = false;
    this.pendingPeerRenegotiationAsk = false;

    if (this.mediaChannel) {
      try {
        this.mediaChannel.close();
      } catch {
        // ignore
      }
      this.mediaChannel = null;
    }
    if (this.videoTrack) {
      this.videoTrack.onended = null;
      this.videoTrack.stop();
      this.videoTrack = null;
    }
    if (this.voiceModUnsub) {
      this.voiceModUnsub();
      this.voiceModUnsub = null;
    }
    if (this.voiceModProc?.audioContext && this.voiceModCtxStateHandler) {
      try {
        this.voiceModProc.audioContext.removeEventListener(
          'statechange',
          this.voiceModCtxStateHandler
        );
      } catch {
        // ignore
      }
    }
    this.voiceModCtxStateHandler = null;
    if (this.voiceModProc) {
      this.voiceModProc.dispose();
      this.voiceModProc = null;
    }
    this.voiceModUsingModTrack = false;
    this.voiceModFailCount = 0;
    this.prevOutboundAudioBytes = 0;
    this.outboundAudioStallTicks = 0;
    this.audioSender = null;
    if (this.rawMicStream && this.rawMicStream !== this.localStream) {
      this.rawMicStream.getTracks().forEach((t) => t.stop());
    }
    this.rawMicStream = null;
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
    this.remoteStream = null;

    if (typeof document !== 'undefined') {
      const audioEl = document.getElementById(REMOTE_AUDIO_ID) as HTMLAudioElement | null;
      if (audioEl) {
        audioEl.srcObject = null;
      }
    }
  }
}
