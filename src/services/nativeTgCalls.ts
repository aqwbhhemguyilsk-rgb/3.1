import {Capacitor, registerPlugin, type PluginListenerHandle} from '@capacitor/core';
import {Api} from 'teleproto';

/**
 * Границы слоёв протокола звонков Telegram MTProto (phoneCallProtocol).
 */
export const TG_CALLS_MIN_LAYER = 65;
export const TG_CALLS_MAX_LAYER = 93;

/**
 * Приоритетный список версий официальной библиотеки tgcalls,
 * передаваемых в phone.requestCall / phone.acceptCall для совместимости
 * с официальными и сторонними клиентами Telegram.
 */
export const TG_CALLS_LIBRARY_VERSIONS: readonly string[] = [
  '14.0.0',
  '13.0.0',
  '12.0.0',
  '11.0.0',
  '10.0.0',
  '9.0.0',
  '8.0.0',
  '7.0.0',
  '6.0.0',
  '5.0.0',
  '4.0.0',
  '2.7.7',
  '2.4.4',
];

export type NativeTgCallsState =
  | 'idle'
  | 'waiting'
  | 'connecting'
  | 'established'
  | 'reconnecting'
  | 'failed'
  | 'ended';

export type NativeTgCallsAudioRoute =
  | 'earpiece'
  | 'speaker'
  | 'bluetooth'
  | 'headset';

export type NativeTgCallsCameraFacing = 'user' | 'environment';

export interface NativeTgCallsLegacyConnection {
  type: 'default';
  id: string;
  ip: string;
  ipv6: string;
  port: number;
  peerTagBase64: string;
}

export interface NativeTgCallsWebrtcConnection {
  type: 'webrtc';
  id: string;
  ip: string;
  ipv6: string;
  port: number;
  turn: boolean;
  stun: boolean;
  username: string;
  password: string;
}

export type NativeTgCallsConnection =
  | NativeTgCallsLegacyConnection
  | NativeTgCallsWebrtcConnection;

export interface NativeTgCallsStartParams {
  callId: string;
  isOutgoing: boolean;
  authKeyBase64: string;
  layer: number;
  version: string;
  connections: NativeTgCallsConnection[];
  isVideo: boolean;
  enableP2p: boolean;
  maxBitrateKbps?: number;
  dataSaving?: 'never' | 'roaming' | 'always';
  customParametersJson?: string;
  peerName?: string;
}

export interface NativeTgCallsSupportInfo {
  supported: boolean;
  libraryVersion: string;
  reason?: string;
}

export interface NativeTgCallsStartResult {
  started: boolean;
  error?: string;
}

export interface NativeTgCallsSignalingEvent {
  callId: string;
  dataBase64: string;
}

export interface NativeTgCallsStateEvent {
  callId: string;
  state: NativeTgCallsState;
  detail?: string;
}

export interface NativeTgCallsSignalBarsEvent {
  callId: string;
  bars: number; // 1..4
}

export interface NativeTgCallsRemoteMediaEvent {
  callId: string;
  audioState: 'active' | 'muted';
  videoState: 'inactive' | 'paused' | 'active';
}

export interface NativeTgCallsErrorEvent {
  callId: string;
  code: string;
  message: string;
}

/**
 * Контракт нативного Capacitor-плагина `LunaTgCalls` (реализуется в Android APK
 * поверх нативной C++ библиотеки tgcalls + libwebrtc).
 */
export interface LunaTgCallsPlugin {
  isSupported(): Promise<NativeTgCallsSupportInfo>;
  startCall(params: NativeTgCallsStartParams): Promise<NativeTgCallsStartResult>;
  receiveSignalingData(params: {callId: string; dataBase64: string}): Promise<void>;
  setMuted(params: {muted: boolean}): Promise<void>;
  setAudioRoute(params: {route: NativeTgCallsAudioRoute}): Promise<void>;
  setVideoEnabled(params: {enabled: boolean}): Promise<void>;
  switchCamera(): Promise<{facing: NativeTgCallsCameraFacing}>;
  setScreenShare(params: {enabled: boolean}): Promise<void>;
  stopCall(params: {callId: string; reason?: string}): Promise<void>;
  prepareAudioSession(params: {
    callId: string;
    route?: NativeTgCallsAudioRoute;
    isVideo?: boolean;
    peerName?: string;
  }): Promise<{active: boolean}>;
  updateAudioSessionState(params: {
    state: 'connecting' | 'established' | 'reconnecting';
    isVideo?: boolean;
    peerName?: string;
  }): Promise<void>;
  releaseAudioSession(): Promise<void>;
  addListener(
    eventName: 'signalingData',
    listener: (event: NativeTgCallsSignalingEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'stateChanged',
    listener: (event: NativeTgCallsStateEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'signalBars',
    listener: (event: NativeTgCallsSignalBarsEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'remoteMediaState',
    listener: (event: NativeTgCallsRemoteMediaEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'error',
    listener: (event: NativeTgCallsErrorEvent) => void
  ): Promise<PluginListenerHandle>;
}

const rawPlugin = registerPlugin<LunaTgCallsPlugin>('LunaTgCalls');

const NOOP_HANDLE: PluginListenerHandle = {
  remove: async () => {},
};

/**
 * Проверяет, запущено ли приложение внутри Android APK с зарегистрированным
 * нативным плагином LunaTgCalls. В веб-версии всегда возвращает false.
 */
export function isNativeAndroidTgCallsRuntime(): boolean {
  try {
    return (
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === 'android' &&
      Capacitor.isPluginAvailable('LunaTgCalls')
    );
  } catch {
    return false;
  }
}

/**
 * Безопасное кодирование байтов в Base64 без внешних Node-зависимостей.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) return '';
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Безопасное декодирование Base64 в Uint8Array.
 */
export function base64ToBytes(base64: string): Uint8Array {
  const cleaned = base64.trim();
  if (!cleaned) return new Uint8Array(0);
  const binary = atob(cleaned);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Преобразует MTProto-объекты подключений (PhoneConnection и PhoneConnectionWebrtc)
 * в сериализуемый формат для передачи через Capacitor-мост в нативный tgcalls.
 */
export function mapTelegramConnectionsToNative(
  connections?: Api.TypePhoneConnection[] | null
): NativeTgCallsConnection[] {
  if (!Array.isArray(connections) || connections.length === 0) {
    return [];
  }

  const out: NativeTgCallsConnection[] = [];
  for (const conn of connections) {
    if (conn instanceof Api.PhoneConnectionWebrtc) {
      out.push({
        type: 'webrtc',
        id: String(conn.id),
        ip: conn.ip || '',
        ipv6: conn.ipv6 || '',
        port: Number(conn.port) || 0,
        turn: Boolean(conn.turn),
        stun: Boolean(conn.stun),
        username: conn.username || '',
        password: conn.password || '',
      });
    } else if (conn instanceof Api.PhoneConnection) {
      const peerTag =
        conn.peerTag instanceof Uint8Array
          ? new Uint8Array(
              conn.peerTag.buffer,
              conn.peerTag.byteOffset,
              conn.peerTag.byteLength
            )
          : new Uint8Array(0);
      out.push({
        type: 'default',
        id: String(conn.id),
        ip: conn.ip || '',
        ipv6: conn.ipv6 || '',
        port: Number(conn.port) || 0,
        peerTagBase64: bytesToBase64(peerTag),
      });
    }
  }
  return out;
}

/**
 * Единая точка доступа к нативным звонкам `LunaTgCalls`.
 * - В Android APK (при наличии плагина): вызывает реальный нативный движок tgcalls.
 * - В веб-версии (и если плагин ещё не подключён): безопасно работает как no-op,
 *   не запрашивает микрофон и не влияет на остальную работу приложения.
 */
let cachedNativeSupport: NativeTgCallsSupportInfo | null = null;

export const nativeTgCalls = {
  isAvailable(): boolean {
    return isNativeAndroidTgCallsRuntime();
  },

  isNativeEngineLoadedSync(): boolean {
    return Boolean(cachedNativeSupport?.supported);
  },

  async isSupported(): Promise<NativeTgCallsSupportInfo> {
    if (!isNativeAndroidTgCallsRuntime()) {
      cachedNativeSupport = {
        supported: false,
        libraryVersion: '',
        reason: Capacitor.isNativePlatform() ? 'plugin_missing' : 'web_disabled',
      };
      return cachedNativeSupport;
    }
    if (cachedNativeSupport) {
      return cachedNativeSupport;
    }
    try {
      cachedNativeSupport = await rawPlugin.isSupported();
      return cachedNativeSupport;
    } catch {
      cachedNativeSupport = {
        supported: false,
        libraryVersion: '',
        reason: 'native_error',
      };
      return cachedNativeSupport;
    }
  },

  async startCall(params: NativeTgCallsStartParams): Promise<NativeTgCallsStartResult> {
    if (!isNativeAndroidTgCallsRuntime()) {
      return {started: false, error: 'web_disabled'};
    }
    return rawPlugin.startCall(params);
  },

  async receiveSignalingData(callId: string, data: Uint8Array): Promise<void> {
    if (!isNativeAndroidTgCallsRuntime()) return;
    await rawPlugin.receiveSignalingData({
      callId,
      dataBase64: bytesToBase64(data),
    });
  },

  async setMuted(muted: boolean): Promise<void> {
    if (!isNativeAndroidTgCallsRuntime()) return;
    await rawPlugin.setMuted({muted});
  },

  async setAudioRoute(route: NativeTgCallsAudioRoute): Promise<void> {
    if (!isNativeAndroidTgCallsRuntime()) return;
    await rawPlugin.setAudioRoute({route});
  },

  async setVideoEnabled(enabled: boolean): Promise<void> {
    if (!isNativeAndroidTgCallsRuntime()) return;
    await rawPlugin.setVideoEnabled({enabled});
  },

  async switchCamera(): Promise<{facing: NativeTgCallsCameraFacing}> {
    if (!isNativeAndroidTgCallsRuntime()) return {facing: 'user'};
    return rawPlugin.switchCamera();
  },

  async setScreenShare(enabled: boolean): Promise<void> {
    if (!isNativeAndroidTgCallsRuntime()) return;
    await rawPlugin.setScreenShare({enabled});
  },

  async stopCall(callId: string, reason?: string): Promise<void> {
    if (!isNativeAndroidTgCallsRuntime()) return;
    await rawPlugin.stopCall({callId, reason});
  },

  async prepareAudioSession(params: {
    callId: string;
    route?: NativeTgCallsAudioRoute;
    isVideo?: boolean;
    peerName?: string;
  }): Promise<void> {
    if (!isNativeAndroidTgCallsRuntime()) return;
    try {
      await rawPlugin.prepareAudioSession(params);
    } catch {
      // Ignore if running against older APK without prepareAudioSession method
    }
  },

  async updateAudioSessionState(params: {
    state: 'connecting' | 'established' | 'reconnecting';
    isVideo?: boolean;
    peerName?: string;
  }): Promise<void> {
    if (!isNativeAndroidTgCallsRuntime()) return;
    try {
      await rawPlugin.updateAudioSessionState(params);
    } catch {
      // Ignore if running against older APK without updateAudioSessionState method
    }
  },

  async releaseAudioSession(): Promise<void> {
    if (!isNativeAndroidTgCallsRuntime()) return;
    try {
      await rawPlugin.releaseAudioSession();
    } catch {
      // Ignore if running against older APK without releaseAudioSession method
    }
  },

  async onSignalingData(
    listener: (event: NativeTgCallsSignalingEvent) => void
  ): Promise<PluginListenerHandle> {
    if (!isNativeAndroidTgCallsRuntime()) return NOOP_HANDLE;
    return rawPlugin.addListener('signalingData', listener);
  },

  async onStateChanged(
    listener: (event: NativeTgCallsStateEvent) => void
  ): Promise<PluginListenerHandle> {
    if (!isNativeAndroidTgCallsRuntime()) return NOOP_HANDLE;
    return rawPlugin.addListener('stateChanged', listener);
  },

  async onSignalBars(
    listener: (event: NativeTgCallsSignalBarsEvent) => void
  ): Promise<PluginListenerHandle> {
    if (!isNativeAndroidTgCallsRuntime()) return NOOP_HANDLE;
    return rawPlugin.addListener('signalBars', listener);
  },

  async onRemoteMediaState(
    listener: (event: NativeTgCallsRemoteMediaEvent) => void
  ): Promise<PluginListenerHandle> {
    if (!isNativeAndroidTgCallsRuntime()) return NOOP_HANDLE;
    return rawPlugin.addListener('remoteMediaState', listener);
  },

  async onError(
    listener: (event: NativeTgCallsErrorEvent) => void
  ): Promise<PluginListenerHandle> {
    if (!isNativeAndroidTgCallsRuntime()) return NOOP_HANDLE;
    return rawPlugin.addListener('error', listener);
  },
};
