import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Camera,
  CameraOff,
  Check,
  Mic,
  MicOff,
  RefreshCw,
  Volume2,
} from 'lucide-react';
import {
  loadMediaDevicesPrefs,
  playTestNotificationSound,
  saveMediaDevicesPrefs,
  type MediaDevicesPrefs,
} from '../utils/settingsPrefs';
import {hapticSelection} from '../utils/native';
import {
  TgBadge,
  TgSettingsGroup,
  TgSettingsRow,
  TgSubViewShell,
} from './settings/SettingsPrimitives';

interface SpeakersCameraViewProps {
  onBack: () => void;
  onNotify?: (msg: string) => void;
}

export const SpeakersCameraView: React.FC<SpeakersCameraViewProps> = ({
  onBack,
  onNotify,
}) => {
  const [prefs, setPrefs] = useState<MediaDevicesPrefs>(() => loadMediaDevicesPrefs());
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);
  const [hasPermissionLabels, setHasPermissionLabels] = useState(false);

  const [testingMic, setTestingMic] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const [testingCam, setTestingCam] = useState(false);
  const camStreamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const stopMicTest = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setMicLevel(0);
    setTestingMic(false);
  }, []);

  const stopCamTest = useCallback(() => {
    if (camStreamRef.current) {
      camStreamRef.current.getTracks().forEach((t) => t.stop());
      camStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTestingCam(false);
  }, []);

  const enumerate = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return;
    }
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setAudioOutputs(list.filter((d) => d.kind === 'audiooutput'));
      setAudioInputs(list.filter((d) => d.kind === 'audioinput'));
      setVideoInputs(list.filter((d) => d.kind === 'videoinput'));
      setHasPermissionLabels(list.some((d) => Boolean(d.label)));
    } catch {
      // ignore enumeration errors
    }
  }, []);

  useEffect(() => {
    void enumerate();
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    const onChange = () => {
      void enumerate();
    };
    md?.addEventListener?.('devicechange', onChange);
    return () => {
      md?.removeEventListener?.('devicechange', onChange);
      stopMicTest();
      stopCamTest();
    };
  }, [enumerate, stopMicTest, stopCamTest]);

  const selectDevice = (patch: Partial<MediaDevicesPrefs>, label: string) => {
    hapticSelection();
    setPrefs((curr) => {
      const next = {...curr, ...patch};
      saveMediaDevicesPrefs(next);
      return next;
    });
    onNotify?.(`Выбрано: ${label}`);
  };

  const handleToggleMicTest = async () => {
    if (testingMic) {
      stopMicTest();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      onNotify?.('Микрофон не поддерживается в этом браузере');
      return;
    }
    try {
      const constraints: MediaStreamConstraints = {
        audio: prefs.audioInputId ? {deviceId: {exact: prefs.audioInputId}} : true,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      micStreamRef.current = stream;
      void enumerate();

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / data.length;
          setMicLevel(Math.min(100, Math.round((avg / 110) * 100)));
          rafRef.current = requestAnimationFrame(tick);
        };
        tick();
      }
      setTestingMic(true);
    } catch {
      onNotify?.('Нет доступа к микрофону');
      stopMicTest();
    }
  };

  const handleToggleCamTest = async () => {
    if (testingCam) {
      stopCamTest();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      onNotify?.('Камера не поддерживается в этом браузере');
      return;
    }
    try {
      const constraints: MediaStreamConstraints = {
        video: prefs.videoInputId ? {deviceId: {exact: prefs.videoInputId}} : true,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      camStreamRef.current = stream;
      setTestingCam(true);
      void enumerate();
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      onNotify?.('Нет доступа к камере');
      stopCamTest();
    }
  };

  return (
    <TgSubViewShell
      title="Динамики и камера"
      onBack={onBack}
      rightSlot={
        <button
          type="button"
          onClick={() => void enumerate()}
          aria-label="Обновить устройства"
          className="dark-glass-btn tap-bounce flex h-9 w-9 items-center justify-center rounded-xl text-[#D1D5DB] cursor-pointer"
        >
          <RefreshCw className="h-4 w-4" />
        </button>
      }
    >
      <TgSettingsGroup title="Динамики (вывод звука)">
        <TgSettingsRow
          badge={
            <TgBadge color="green">
              <Volume2 className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="По умолчанию"
          rightSlot={
            !prefs.audioOutputId ? <Check className="h-4 w-4 text-[#38BDF8]" /> : null
          }
          onClick={() => selectDevice({audioOutputId: ''}, 'Динамики по умолчанию')}
        />
        {audioOutputs.map((dev, idx) => {
          const active = prefs.audioOutputId === dev.deviceId;
          const label = dev.label || `Динамики ${idx + 1}`;
          return (
            <TgSettingsRow
              key={dev.deviceId || `out-${idx}`}
              badge={
                <TgBadge color="green">
                  <Volume2 className="h-[17px] w-[17px]" />
                </TgBadge>
              }
              title={label}
              rightSlot={active ? <Check className="h-4 w-4 text-[#38BDF8]" /> : null}
              onClick={() => selectDevice({audioOutputId: dev.deviceId}, label)}
            />
          );
        })}
        <TgSettingsRow
          badge={
            <TgBadge color="cyan">
              <Volume2 className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Проверить звук"
          subtitle="Воспроизвести тестовый сигнал"
          showChevron
          onClick={() => {
            playTestNotificationSound();
            onNotify?.('Тестовый сигнал воспроизведён');
          }}
        />
      </TgSettingsGroup>

      <TgSettingsGroup
        title="Микрофон"
        footer={
          !hasPermissionLabels
            ? 'Нажмите «Проверить микрофон», чтобы отобразить точные названия всех устройств.'
            : undefined
        }
      >
        <TgSettingsRow
          badge={
            <TgBadge color="blue">
              <Mic className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="По умолчанию"
          rightSlot={
            !prefs.audioInputId ? <Check className="h-4 w-4 text-[#38BDF8]" /> : null
          }
          onClick={() => selectDevice({audioInputId: ''}, 'Микрофон по умолчанию')}
        />
        {audioInputs.map((dev, idx) => {
          const active = prefs.audioInputId === dev.deviceId;
          const label = dev.label || `Микрофон ${idx + 1}`;
          return (
            <TgSettingsRow
              key={dev.deviceId || `in-${idx}`}
              badge={
                <TgBadge color="blue">
                  <Mic className="h-[17px] w-[17px]" />
                </TgBadge>
              }
              title={label}
              rightSlot={active ? <Check className="h-4 w-4 text-[#38BDF8]" /> : null}
              onClick={() => selectDevice({audioInputId: dev.deviceId}, label)}
            />
          );
        })}
        <div className="relative px-3.5 py-3 space-y-2.5 tg-settings-divider-item">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-[#E5E7EB]">
              Проверка микрофона
            </span>
            <button
              type="button"
              onClick={() => void handleToggleMicTest()}
              className={`tap-bounce inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-semibold cursor-pointer ${
                testingMic
                  ? 'border-red-400/40 bg-red-500/15 text-red-200'
                  : 'border-sky-400/40 bg-sky-500/15 text-[#7DD3FC]'
              }`}
            >
              {testingMic ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              <span>{testingMic ? 'Остановить' : 'Проверить'}</span>
            </button>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <div
              className="h-full rounded-full bg-[#3DBB54] transition-[width] duration-75"
              style={{width: `${testingMic ? Math.max(4, micLevel) : 0}%`}}
            />
          </div>
        </div>
      </TgSettingsGroup>

      <TgSettingsGroup title="Камера">
        <TgSettingsRow
          badge={
            <TgBadge color="purple">
              <Camera className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="По умолчанию"
          rightSlot={
            !prefs.videoInputId ? <Check className="h-4 w-4 text-[#38BDF8]" /> : null
          }
          onClick={() => selectDevice({videoInputId: ''}, 'Камера по умолчанию')}
        />
        {videoInputs.map((dev, idx) => {
          const active = prefs.videoInputId === dev.deviceId;
          const label = dev.label || `Камера ${idx + 1}`;
          return (
            <TgSettingsRow
              key={dev.deviceId || `cam-${idx}`}
              badge={
                <TgBadge color="purple">
                  <Camera className="h-[17px] w-[17px]" />
                </TgBadge>
              }
              title={label}
              rightSlot={active ? <Check className="h-4 w-4 text-[#38BDF8]" /> : null}
              onClick={() => selectDevice({videoInputId: dev.deviceId}, label)}
            />
          );
        })}
        <div className="relative px-3.5 py-3 space-y-2.5 tg-settings-divider-item">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-[#E5E7EB]">
              Предпросмотр камеры
            </span>
            <button
              type="button"
              onClick={() => void handleToggleCamTest()}
              className={`tap-bounce inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-semibold cursor-pointer ${
                testingCam
                  ? 'border-red-400/40 bg-red-500/15 text-red-200'
                  : 'border-purple-400/40 bg-purple-500/15 text-purple-200'
              }`}
            >
              {testingCam ? (
                <CameraOff className="h-3.5 w-3.5" />
              ) : (
                <Camera className="h-3.5 w-3.5" />
              )}
              <span>{testingCam ? 'Выключить' : 'Включить'}</span>
            </button>
          </div>
          {testingCam && (
            <div className="overflow-hidden rounded-2xl border border-white/[0.1] bg-black">
              <video
                ref={videoRef}
                muted
                playsInline
                autoPlay
                className="aspect-video w-full object-cover"
              />
            </div>
          )}
        </div>
      </TgSettingsGroup>
    </TgSubViewShell>
  );
};
