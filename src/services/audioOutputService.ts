export type AudioOutputConnectionType = 'bluetooth' | 'wired' | 'external' | 'none';

export interface AudioOutputState {
  /** True when a Bluetooth headset, earbuds, or speaker output is connected */
  bluetoothConnected: boolean;
  /** True when any external output (Bluetooth, wired headset/headphones, USB audio) is connected */
  externalConnected: boolean;
  /** Real device name reported by OS/browser, if available */
  deviceLabel: string;
  /** Connection category */
  connectionType: AudioOutputConnectionType;
}

export interface AudioOutputDisconnectEvent {
  reason: 'bluetooth' | 'wired' | 'external';
  label: string;
}

interface NativeAudioBridge {
  getAudioOutputState?: () => string;
}

type StateListener = (state: AudioOutputState) => void;
type DisconnectListener = (event: AudioOutputDisconnectEvent) => void;

const EMPTY_STATE: AudioOutputState = {
  bluetoothConnected: false,
  externalConnected: false,
  deviceLabel: '',
  connectionType: 'none',
};

const BLUETOOTH_LABEL_RE =
  /bluetooth|airpods|earbuds|galaxy buds|buds|pods|wh-\d|wf-\d|bose|jbl|marshall|beats|sennheiser|soundcore|anker|jabra|sony\s+wh|sony\s+wf|freebuds|redmi buds|mi earbuds|hands[- ]?free|a2dp|wireless|беспровод|bt[\s_-]?audio|\bbt\b/i;

const WIRED_LABEL_RE =
  /wired|headphone|headset|earphone|earpiece|jack|3\.5|aux|usb audio|usb headset|usb-c|type-c|гарнитур|наушник|провод/i;

const BUILTIN_LABEL_RE =
  /^(default|communications)$|speaker|built[- ]?in|internal|phone|динамик|встроенн/i;

function classifyDeviceLabel(rawLabel: string): AudioOutputConnectionType {
  const label = rawLabel.trim();
  if (!label) return 'none';
  if (BLUETOOTH_LABEL_RE.test(label)) return 'bluetooth';
  if (WIRED_LABEL_RE.test(label)) return 'wired';
  if (BUILTIN_LABEL_RE.test(label)) return 'none';
  return 'external';
}

function isDefaultOrBuiltInId(deviceId: string): boolean {
  const lower = deviceId.trim().toLowerCase();
  return !lower || lower === 'default' || lower === 'communications';
}

function statesEqual(a: AudioOutputState, b: AudioOutputState): boolean {
  return (
    a.bluetoothConnected === b.bluetoothConnected &&
    a.externalConnected === b.externalConnected &&
    a.deviceLabel === b.deviceLabel &&
    a.connectionType === b.connectionType
  );
}

function parseNativeStateJson(raw: unknown): AudioOutputState | null {
  try {
    const obj = typeof raw === 'string' ? (JSON.parse(raw) as Record<string, unknown>) : (raw as Record<string, unknown>);
    if (!obj || typeof obj !== 'object') return null;
    const bt = Boolean(obj.bluetoothConnected);
    const ext = Boolean(obj.externalConnected) || bt;
    const label = typeof obj.deviceLabel === 'string' ? obj.deviceLabel.trim() : '';
    const connRaw = typeof obj.connectionType === 'string' ? obj.connectionType : 'none';
    const connectionType: AudioOutputConnectionType =
      connRaw === 'bluetooth' || connRaw === 'wired' || connRaw === 'external' || connRaw === 'none'
        ? connRaw
        : bt
          ? 'bluetooth'
          : ext
            ? 'external'
            : 'none';
    return {
      bluetoothConnected: bt,
      externalConnected: ext,
      deviceLabel: label,
      connectionType,
    };
  } catch {
    return null;
  }
}

class AudioOutputService {
  private state: AudioOutputState = EMPTY_STATE;
  private nativeState: AudioOutputState | null = null;
  private webState: AudioOutputState | null = null;
  private stateListeners = new Set<StateListener>();
  private disconnectListeners = new Set<DisconnectListener>();
  private started = false;
  private refCount = 0;

  private knownExternalIds = new Map<string, {label: string; type: AudioOutputConnectionType}>();
  private knownOutputCount = 0;
  private hasInitialWebScan = false;
  private hasInitialNativeScan = false;
  private lastDisconnectAt = 0;

  private deviceChangeHandler: (() => void) | null = null;
  private nativeEventHandler: ((ev: Event) => void) | null = null;

  public getState(): AudioOutputState {
    return this.state;
  }

  public subscribe(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    this.acquire();
    listener(this.state);
    return () => {
      this.stateListeners.delete(listener);
      this.release();
    };
  }

  public onDisconnect(listener: DisconnectListener): () => void {
    this.disconnectListeners.add(listener);
    this.acquire();
    return () => {
      this.disconnectListeners.delete(listener);
      this.release();
    };
  }

  public refresh(): void {
    this.readNativeState(false);
    void this.scanWebDevices(false);
  }

  private acquire(): void {
    this.refCount += 1;
    if (!this.started) {
      this.start();
    }
  }

  private release(): void {
    this.refCount = Math.max(0, this.refCount - 1);
    if (this.refCount === 0 && this.started) {
      this.stop();
    }
  }

  private start(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;

    this.nativeEventHandler = (ev: Event) => {
      const detail = (ev as CustomEvent<unknown>).detail;
      const parsed = parseNativeStateJson(detail);
      if (parsed) {
        this.applyNativeState(parsed, true);
      } else {
        this.readNativeState(true);
      }
    };
    window.addEventListener('luna-audio-output', this.nativeEventHandler);

    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (mediaDevices?.addEventListener) {
      this.deviceChangeHandler = () => {
        void this.scanWebDevices(true);
        this.readNativeState(true);
      };
      try {
        mediaDevices.addEventListener('devicechange', this.deviceChangeHandler);
      } catch {
        this.deviceChangeHandler = null;
      }
    }

    this.readNativeState(false);
    void this.scanWebDevices(false);
  }

  private stop(): void {
    if (!this.started || typeof window === 'undefined') return;
    this.started = false;

    if (this.nativeEventHandler) {
      window.removeEventListener('luna-audio-output', this.nativeEventHandler);
      this.nativeEventHandler = null;
    }

    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (this.deviceChangeHandler && mediaDevices?.removeEventListener) {
      try {
        mediaDevices.removeEventListener('devicechange', this.deviceChangeHandler);
      } catch {
        // ignore
      }
      this.deviceChangeHandler = null;
    }
  }

  private emitDisconnect(reason: 'bluetooth' | 'wired' | 'external', label: string): void {
    const now = Date.now();
    // Deduplicate rapid paired native + web disconnect events
    if (now - this.lastDisconnectAt < 900) return;
    this.lastDisconnectAt = now;
    const event: AudioOutputDisconnectEvent = {reason, label};
    this.disconnectListeners.forEach((cb) => {
      try {
        cb(event);
      } catch {
        // ignore listener error
      }
    });
  }

  private publishMergedState(): void {
    let next: AudioOutputState = EMPTY_STATE;
    if (this.nativeState && this.nativeState.externalConnected) {
      next = this.nativeState;
    } else if (this.webState && this.webState.externalConnected) {
      next = this.webState;
    } else if (this.nativeState) {
      next = this.nativeState;
    } else if (this.webState) {
      next = this.webState;
    }

    if (!statesEqual(this.state, next)) {
      this.state = next;
      this.stateListeners.forEach((cb) => {
        try {
          cb(this.state);
        } catch {
          // ignore listener error
        }
      });
    }
  }

  private applyNativeState(next: AudioOutputState, allowDisconnectEvent: boolean): void {
    const prev = this.nativeState;
    this.nativeState = next;
    this.publishMergedState();

    if (allowDisconnectEvent && this.hasInitialNativeScan && prev?.externalConnected && !next.externalConnected) {
      this.emitDisconnect(
        prev.bluetoothConnected ? 'bluetooth' : prev.connectionType === 'wired' ? 'wired' : 'external',
        prev.deviceLabel
      );
    }
    this.hasInitialNativeScan = true;
  }

  private readNativeState(allowDisconnectEvent: boolean): void {
    if (typeof window === 'undefined') return;
    const bridge = (window as unknown as {LunaMedia?: NativeAudioBridge}).LunaMedia;
    if (!bridge || typeof bridge.getAudioOutputState !== 'function') return;
    try {
      const raw = bridge.getAudioOutputState();
      const parsed = parseNativeStateJson(raw);
      if (parsed) {
        this.applyNativeState(parsed, allowDisconnectEvent);
      }
    } catch {
      // ignore native bridge error
    }
  }

  private async scanWebDevices(allowDisconnectEvent: boolean): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return;
    }
    let devices: MediaDeviceInfo[];
    try {
      devices = await navigator.mediaDevices.enumerateDevices();
    } catch {
      return;
    }

    const outputs = devices.filter((d) => d.kind === 'audiooutput');
    const nextExternalIds = new Map<string, {label: string; type: AudioOutputConnectionType}>();
    let bluetoothDevice: MediaDeviceInfo | null = null;
    let wiredDevice: MediaDeviceInfo | null = null;
    let otherExternalDevice: MediaDeviceInfo | null = null;

    for (const dev of outputs) {
      const label = (dev.label || '').trim();
      const classified = classifyDeviceLabel(label);

      if (classified === 'bluetooth') {
        if (!bluetoothDevice) bluetoothDevice = dev;
        if (!isDefaultOrBuiltInId(dev.deviceId)) {
          nextExternalIds.set(dev.deviceId, {label, type: 'bluetooth'});
        }
      } else if (classified === 'wired') {
        if (!wiredDevice) wiredDevice = dev;
        if (!isDefaultOrBuiltInId(dev.deviceId)) {
          nextExternalIds.set(dev.deviceId, {label, type: 'wired'});
        }
      } else if (classified === 'external') {
        if (!otherExternalDevice) otherExternalDevice = dev;
        if (!isDefaultOrBuiltInId(dev.deviceId)) {
          nextExternalIds.set(dev.deviceId, {label, type: 'external'});
        }
      } else if (!label && !isDefaultOrBuiltInId(dev.deviceId) && outputs.length > 1) {
        // Without permission, browsers omit labels — track non-default deviceIds for disconnect pause
        nextExternalIds.set(dev.deviceId, {label: '', type: 'external'});
      }
    }

    const prevExternalIds = this.knownExternalIds;
    const prevCount = this.knownOutputCount;
    this.knownExternalIds = nextExternalIds;
    this.knownOutputCount = outputs.length;

    const nextWebState: AudioOutputState = bluetoothDevice
      ? {
          bluetoothConnected: true,
          externalConnected: true,
          deviceLabel: (bluetoothDevice.label || '').trim(),
          connectionType: 'bluetooth',
        }
      : wiredDevice
        ? {
            bluetoothConnected: false,
            externalConnected: true,
            deviceLabel: (wiredDevice.label || '').trim(),
            connectionType: 'wired',
          }
        : otherExternalDevice
          ? {
              bluetoothConnected: false,
              externalConnected: true,
              deviceLabel: (otherExternalDevice.label || '').trim(),
              connectionType: 'external',
            }
          : EMPTY_STATE;

    this.webState = nextWebState;
    this.publishMergedState();

    if (allowDisconnectEvent && this.hasInitialWebScan) {
      let removed: {label: string; type: AudioOutputConnectionType} | null = null;
      prevExternalIds.forEach((meta, id) => {
        if (!nextExternalIds.has(id) && !removed) {
          removed = meta;
        }
      });

      if (removed) {
        const meta = removed as {label: string; type: AudioOutputConnectionType};
        this.emitDisconnect(
          meta.type === 'bluetooth' ? 'bluetooth' : meta.type === 'wired' ? 'wired' : 'external',
          meta.label
        );
      } else if (prevCount > outputs.length && prevCount >= 2) {
        this.emitDisconnect('external', '');
      }
    }

    this.hasInitialWebScan = true;
  }
}

export const audioOutputService = new AudioOutputService();
