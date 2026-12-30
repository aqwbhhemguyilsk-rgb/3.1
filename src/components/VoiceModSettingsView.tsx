import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AudioWaveform,
  Bot,
  Flame,
  Heart,
  Mic,
  Play,
  Radio,
  RotateCcw,
  Smile,
  Sparkles,
  Square,
  User,
  UserRound,
  Video,
  Volume2,
  Waves,
  Zap,
} from 'lucide-react';
import {LiquidSlider} from './ToggleSwitch';
import {
  VOICE_MOD_PRESETS,
  createVoiceModProcessor,
  getEffectivePresetParams,
  getVoiceModPreset,
  loadVoiceModSettings,
  saveVoiceModSettings,
  type VoiceModPresetId,
  type VoiceModProcessor,
  type VoiceModSettings,
  type VoiceModSourceVoice,
} from '../services/voiceModService';
import {hapticImpactLight, hapticSelection} from '../utils/native';
import {ensureMediaPermissions} from '../utils/permissions';
import {
  TgBadge,
  TgSettingsGroup,
  TgSettingsToggleRow,
  TgSubViewShell,
} from './settings/SettingsPrimitives';

interface VoiceModSettingsViewProps {
  onBack: () => void;
  onNotify?: (msg: string) => void;
}

const PRESET_ICONS: Record<VoiceModPresetId, React.ReactNode> = {
  normal: <Mic className="h-4 w-4" />,
  man: <User className="h-4 w-4" />,
  woman: <UserRound className="h-4 w-4" />,
  teen_girl: <Heart className="h-4 w-4" />,
  teen_boy: <Smile className="h-4 w-4" />,
  deep: <Volume2 className="h-4 w-4" />,
  chipmunk: <Zap className="h-4 w-4" />,
  robot: <Bot className="h-4 w-4" />,
  monster: <Flame className="h-4 w-4" />,
  radio: <Radio className="h-4 w-4" />,
  echo: <Waves className="h-4 w-4" />,
  alien: <Sparkles className="h-4 w-4" />,
};

const HUMAN_PRESETS = VOICE_MOD_PRESETS.filter((p) => p.category === 'human');
const EFFECT_PRESETS = VOICE_MOD_PRESETS.filter((p) => p.category === 'effect');

function pickSupportedRecorderMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((mime) => {
    try {
      return MediaRecorder.isTypeSupported(mime);
    } catch {
      return false;
    }
  });
}

export const VoiceModSettingsView: React.FC<VoiceModSettingsViewProps> = ({
  onBack,
  onNotify,
}) => {
  const [settings, setSettings] = useState<VoiceModSettings>(() => loadVoiceModSettings());
  const [testing, setTesting] = useState(false);
  const [testLevel, setTestLevel] = useState(0);
  const [testBlobUrl, setTestBlobUrl] = useState<string | null>(null);
  const [playingTest, setPlayingTest] = useState(false);

  const processorRef = useRef<VoiceModProcessor | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const levelTimerRef = useRef<number | null>(null);
  const autoStopTimerRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const testBlobUrlRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    testBlobUrlRef.current = testBlobUrl;
  }, [testBlobUrl]);

  const stopTestPlayback = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlayingTest(false);
  }, []);

  const stopTestRecording = useCallback(() => {
    if (autoStopTimerRef.current !== null) {
      window.clearTimeout(autoStopTimerRef.current);
      autoStopTimerRef.current = null;
    }
    if (levelTimerRef.current !== null) {
      window.clearInterval(levelTimerRef.current);
      levelTimerRef.current = null;
    }
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }
    if (processorRef.current) {
      processorRef.current.dispose();
      processorRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (mountedRef.current) {
      setTesting(false);
      setTestLevel(0);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopTestRecording();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (testBlobUrlRef.current) {
        URL.revokeObjectURL(testBlobUrlRef.current);
        testBlobUrlRef.current = null;
      }
    };
  }, [stopTestRecording]);

  const update = (patch: Partial<VoiceModSettings>) => {
    const next = saveVoiceModSettings(patch);
    setSettings(next);
    if (processorRef.current) {
      processorRef.current.update(next);
    }
  };

  const handleSelectPreset = (id: VoiceModPresetId) => {
    hapticSelection();
    const params = getEffectivePresetParams(id, settings.sourceVoice);
    update({
      preset: id,
      pitchSemitones: params.pitchSemitones,
      formantShift: params.formantShift,
      echoAmount: params.echoAmount,
      mix: params.mix,
      enabled: id !== 'normal',
    });
  };

  const handleSelectSourceVoice = (sourceVoice: VoiceModSourceVoice) => {
    if (settings.sourceVoice === sourceVoice) return;
    hapticSelection();
    const activeMeta = getVoiceModPreset(settings.preset);
    if (activeMeta.category === 'human') {
      const params = getEffectivePresetParams(settings.preset, sourceVoice);
      update({
        sourceVoice,
        pitchSemitones: params.pitchSemitones,
        formantShift: params.formantShift,
        echoAmount: params.echoAmount,
        mix: params.mix,
      });
    } else {
      update({sourceVoice});
    }
  };

  const handleToggleTestRecord = async () => {
    if (testing) {
      stopTestRecording();
      return;
    }
    stopTestPlayback();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onNotify?.('Микрофон не поддерживается на этом устройстве');
      return;
    }
    try {
      const perm = await ensureMediaPermissions({video: false, audio: true});
      if (!mountedRef.current) return;
      if (perm === 'denied' || perm === 'permanently_denied') {
        onNotify?.('Разрешите доступ к микрофону в настройках');
        return;
      }
      const raw = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (!mountedRef.current) {
        raw.getTracks().forEach((t) => t.stop());
        return;
      }
      micStreamRef.current = raw;
      const proc = createVoiceModProcessor(raw, 'test', {...settings, enabled: true});
      processorRef.current = proc;

      // Wait briefly so Signalsmith Stretch WASM is active from the very first syllable
      await Promise.race([
        proc.ready,
        new Promise<void>((resolve) => {
          window.setTimeout(resolve, 650);
        }),
      ]);
      if (!mountedRef.current || processorRef.current !== proc) {
        return;
      }

      chunksRef.current = [];
      const mimeType = pickSupportedRecorderMime();
      let rec: MediaRecorder;
      try {
        rec = mimeType ? new MediaRecorder(proc.stream, {mimeType}) : new MediaRecorder(proc.stream);
      } catch {
        rec = new MediaRecorder(proc.stream);
      }
      recorderRef.current = rec;
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        if (!mountedRef.current) {
          chunksRef.current = [];
          return;
        }
        const blob = new Blob(chunksRef.current, {type: rec.mimeType || mimeType || 'audio/webm'});
        chunksRef.current = [];
        if (blob.size > 0) {
          setTestBlobUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return URL.createObjectURL(blob);
          });
        }
      };

      if (proc.analyser && typeof proc.analyser.getByteTimeDomainData === 'function') {
        const data = new Uint8Array(proc.analyser.frequencyBinCount || 64);
        levelTimerRef.current = window.setInterval(() => {
          if (!processorRef.current || !processorRef.current.analyser.getByteTimeDomainData) return;
          processorRef.current.analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) {
            const n = (data[i] - 128) / 128;
            sum += n * n;
          }
          setTestLevel(Math.min(1, Math.sqrt(sum / data.length) * 4));
        }, 70);
      }

      rec.start(150);
      setTesting(true);
      hapticImpactLight();
      autoStopTimerRef.current = window.setTimeout(() => {
        stopTestRecording();
      }, 6000);
    } catch {
      stopTestRecording();
      onNotify?.('Не удалось открыть микрофон');
    }
  };

  const handlePlayTest = () => {
    if (!testBlobUrl) return;
    if (playingTest && audioRef.current) {
      stopTestPlayback();
      return;
    }
    const audio = new Audio(testBlobUrl);
    audioRef.current = audio;
    audio.onended = () => setPlayingTest(false);
    audio.onerror = () => setPlayingTest(false);
    setPlayingTest(true);
    void audio.play().catch(() => setPlayingTest(false));
  };

  const activePreset = getVoiceModPreset(settings.preset);
  const effectiveDefaults = getEffectivePresetParams(settings.preset, settings.sourceVoice);

  const renderPresetButton = (preset: (typeof VOICE_MOD_PRESETS)[number]) => {
    const selected = settings.preset === preset.id;
    return (
      <button
        key={preset.id}
        type="button"
        aria-pressed={selected}
        onClick={() => handleSelectPreset(preset.id)}
        className={`tap-bounce flex items-center gap-2.5 rounded-2xl border p-2.5 text-left transition-all cursor-pointer ${
          selected
            ? 'border-white/40 bg-white/[0.12] text-white'
            : 'border-white/[0.08] bg-white/[0.03] text-white/80 hover:bg-white/[0.06]'
        }`}
      >
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white"
          style={{backgroundColor: preset.color}}
        >
          {PRESET_ICONS[preset.id]}
        </span>
        <div className="min-w-0">
          <div className="truncate text-[13px] font-semibold leading-tight">
            {preset.label}
          </div>
          <div className="truncate text-[10.5px] text-white/50">
            {preset.shortDesc}
          </div>
        </div>
      </button>
    );
  };

  return (
    <TgSubViewShell
      title="Войс мод"
      onBack={() => {
        stopTestRecording();
        stopTestPlayback();
        onBack();
      }}
    >
      <TgSettingsGroup
        footer="Для голосовых, видеосообщений (кружочков) и теста используется Signalsmith Stretch (WASM) — чистое изменение высоты и формант даже с фоновым шумом. В live-звонках работает низколатентный движок TD-PSOLA."
      >
        <TgSettingsToggleRow
          badge={
            <TgBadge color="purple">
              <AudioWaveform className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Включить Войс мод"
          subtitle={
            settings.enabled ? `Активен пресет: ${activePreset.label}` : 'Сейчас голос обычный'
          }
          checked={settings.enabled}
          onToggle={() => update({enabled: !settings.enabled})}
        />
      </TgSettingsGroup>

      {/* Realistic human voices */}
      <section>
        <div className="mb-1.5 flex items-center justify-between px-3.5">
          <h2 className="text-[11.5px] font-semibold uppercase tracking-wide text-[#8E95A2]">
            Реалистичные голоса
          </h2>
          <div
            className="flex items-center rounded-lg border border-white/10 bg-white/[0.04] p-0.5 text-[10.5px]"
            role="group"
            aria-label="Ваш исходный голос"
          >
            <button
              type="button"
              onClick={() => handleSelectSourceVoice('male')}
              className={`rounded-md px-2 py-0.5 font-medium transition cursor-pointer ${
                settings.sourceVoice === 'male'
                  ? 'bg-white/15 text-white'
                  : 'text-white/50 hover:text-white/80'
              }`}
            >
              Мой: М
            </button>
            <button
              type="button"
              onClick={() => handleSelectSourceVoice('female')}
              className={`rounded-md px-2 py-0.5 font-medium transition cursor-pointer ${
                settings.sourceVoice === 'female'
                  ? 'bg-white/15 text-white'
                  : 'text-white/50 hover:text-white/80'
              }`}
            >
              Мой: Ж
            </button>
          </div>
        </div>
        <div className="tg-settings-group p-3">
          <div className="grid grid-cols-2 gap-2">
            {HUMAN_PRESETS.map(renderPresetButton)}
          </div>
          <p className="mt-2.5 px-1 text-[11px] leading-snug text-[#8E95A2]">
            Укажите свой исходный голос («Мой: М» или «Мой: Ж»), чтобы пресеты мужчины, женщины, девушки 16 лет и пацана 14 лет звучали максимально естественно.
          </p>
        </div>
      </section>

      {/* Effects grid */}
      <section>
        <h2 className="tg-settings-section-label">Эффекты</h2>
        <div className="tg-settings-group p-3">
          <div className="grid grid-cols-2 gap-2">
            {EFFECT_PRESETS.map(renderPresetButton)}
          </div>
        </div>
      </section>

      {/* Fine sliders */}
      <section>
        <div className="mb-1 flex items-center justify-between px-3.5">
          <h2 className="text-[11.5px] font-semibold uppercase tracking-wide text-[#8E95A2]">
            Тонкая настройка
          </h2>
          <button
            type="button"
            onClick={() => {
              hapticSelection();
              update({
                pitchSemitones: effectiveDefaults.pitchSemitones,
                formantShift: effectiveDefaults.formantShift,
                echoAmount: effectiveDefaults.echoAmount,
                mix: effectiveDefaults.mix,
              });
            }}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7DD3FC] hover:text-sky-300 cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Сброс</span>
          </button>
        </div>

        <div className="tg-settings-group space-y-4 p-3.5">
          <div>
            <div className="mb-1.5 flex items-center justify-between text-[12.5px]">
              <span className="text-[#E5E7EB]">Высота голоса (Pitch)</span>
              <span className="font-mono-num text-[#9CA3AF]">
                {settings.pitchSemitones > 0 ? `+${settings.pitchSemitones}` : settings.pitchSemitones} пт
              </span>
            </div>
            <LiquidSlider
              min={-12}
              max={12}
              step={0.2}
              value={settings.pitchSemitones}
              ariaLabel="Высота голоса (Pitch)"
              accentColor="#9466E8"
              onChange={(val) => update({pitchSemitones: val})}
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-[12.5px]">
              <span className="text-[#E5E7EB]">Форманты (тембр)</span>
              <span className="font-mono-num text-[#9CA3AF]">
                {settings.formantShift > 0 ? `+${settings.formantShift}` : settings.formantShift}%
              </span>
            </div>
            <LiquidSlider
              min={-100}
              max={100}
              step={2}
              value={settings.formantShift}
              ariaLabel="Форманты (тембр)"
              accentColor="#9466E8"
              onChange={(val) => update({formantShift: val})}
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-[12.5px]">
              <span className="text-[#E5E7EB]">Сила эффекта</span>
              <span className="font-mono-num text-[#9CA3AF]">{settings.mix}%</span>
            </div>
            <LiquidSlider
              min={0}
              max={100}
              step={5}
              value={settings.mix}
              ariaLabel="Сила эффекта"
              accentColor="#9466E8"
              onChange={(val) => update({mix: val})}
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-[12.5px]">
              <span className="text-[#E5E7EB]">Эхо</span>
              <span className="font-mono-num text-[#9CA3AF]">{settings.echoAmount}%</span>
            </div>
            <LiquidSlider
              min={0}
              max={100}
              step={2}
              value={settings.echoAmount}
              ariaLabel="Эхо"
              accentColor="#9466E8"
              onChange={(val) => update({echoAmount: val})}
            />
          </div>
        </div>
      </section>

      {/* Live voice test card */}
      <section>
        <h2 className="tg-settings-section-label">Проверка голоса</h2>
        <div className="tg-settings-group space-y-3 p-3.5">
          <p className="text-[12px] leading-snug text-[#8E95A2]">
            Запишите короткую фразу (до 6 сек), чтобы сразу услышать, как звучит выбранный голос.
          </p>

          {testing && (
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-[#9466E8] transition-all duration-75"
                style={{width: `${Math.max(4, Math.round(testLevel * 100))}%`}}
              />
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleToggleTestRecord()}
              className={`tap-bounce flex h-10 flex-1 items-center justify-center gap-2 rounded-xl text-[13px] font-semibold transition cursor-pointer ${
                testing
                  ? 'bg-rose-500 text-white'
                  : 'bg-[#9466E8] text-white hover:bg-[#8252db]'
              }`}
            >
              {testing ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>Стоп</span>
                </>
              ) : (
                <>
                  <Mic className="h-4 w-4" />
                  <span>Записать тест</span>
                </>
              )}
            </button>

            {testBlobUrl && !testing && (
              <button
                type="button"
                onClick={handlePlayTest}
                className="tap-bounce flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.08] px-4 text-[13px] font-medium text-white hover:bg-white/[0.14] cursor-pointer"
              >
                {playingTest ? (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span>Стоп</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>Слушать</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Where Voice Mod applies */}
      <TgSettingsGroup
        title="Где применять"
        footer="В голосовых и кружочках работает Signalsmith Stretch (WASM), в звонках и видеочатах — быстрый TD-PSOLA."
      >
        <TgSettingsToggleRow
          badge={
            <TgBadge color="blue">
              <Mic className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Голосовые сообщения"
          subtitle="При записи голосовых в чатах"
          checked={settings.applyToVoiceMessages}
          onToggle={() => update({applyToVoiceMessages: !settings.applyToVoiceMessages})}
        />
        <TgSettingsToggleRow
          badge={
            <TgBadge color="purple">
              <Video className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Видеосообщения (кружочки)"
          subtitle="Меняет голос при записи кружочков"
          checked={settings.applyToRoundVideos}
          onToggle={() => update({applyToRoundVideos: !settings.applyToRoundVideos})}
        />
        <TgSettingsToggleRow
          badge={
            <TgBadge color="green">
              <Volume2 className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Звонки 1 на 1"
          subtitle="Меняет голос в реальном времени во время звонка"
          checked={settings.applyToCalls}
          onToggle={() => update({applyToCalls: !settings.applyToCalls})}
        />
        <TgSettingsToggleRow
          badge={
            <TgBadge color="orange">
              <Radio className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Видеочаты в группах и каналах"
          subtitle="Работает в голосовых чатах и трансляциях"
          checked={settings.applyToVideoChats}
          onToggle={() => update({applyToVideoChats: !settings.applyToVideoChats})}
        />
      </TgSettingsGroup>
    </TgSubViewShell>
  );
};
