export type VoiceModPresetId =
  | 'normal'
  | 'man'
  | 'woman'
  | 'teen_girl'
  | 'teen_boy'
  | 'deep'
  | 'chipmunk'
  | 'robot'
  | 'monster'
  | 'radio'
  | 'echo'
  | 'alien';

export type VoiceModCategory = 'human' | 'effect';
export type VoiceModSourceVoice = 'male' | 'female';
export type VoiceModTarget = 'voice' | 'round' | 'call' | 'videochat' | 'test';

export interface FormantBand {
  freq: number;
  gain: number;
  q: number;
}

export interface VoiceModPresetMeta {
  id: VoiceModPresetId;
  category: VoiceModCategory;
  label: string;
  shortDesc: string;
  defaultPitch: number;
  defaultFormant: number; // -100 (deep male tract) to +100 (light youthful tract)
  defaultMix: number;
  defaultEcho: number;
  /** Calibrated pitch + independent vocal-tract formant targets per speaker base voice */
  forMaleSource?: {pitch: number; formant: number};
  forFemaleSource?: {pitch: number; formant: number};
  ringHz: number;
  ringDepth: number;
  drive: number;
  bandpass: {low: number; high: number} | null;
  lowShelfDb: number;
  highShelfDb: number;
  /** Gentle post-shifter vocal polish bands */
  formantBands: FormantBand[];
  /** Subtle envelope-tracked vocal-tract air (0..0.35) for natural female/youthful voices */
  breathiness?: number;
  /** Gentle spectral tilt (-1 lighter female, +1 warmer male chest) */
  warmth?: number;
  /** Optional gentle de-esser notch for brighter female/teen voices */
  deEsser?: {freq: number; gain: number; q: number};
  tremoloHz: number;
  tremoloDepth: number;
  makeupGain: number;
  color: string;
}

export const VOICE_MOD_PRESETS: VoiceModPresetMeta[] = [
  {
    id: 'normal',
    category: 'effect',
    label: 'Обычный',
    shortDesc: 'Без эффектов',
    defaultPitch: 0,
    defaultFormant: 0,
    defaultMix: 100,
    defaultEcho: 0,
    ringHz: 0,
    ringDepth: 0,
    drive: 0,
    bandpass: null,
    lowShelfDb: 0,
    highShelfDb: 0,
    formantBands: [],
    tremoloHz: 0,
    tremoloDepth: 0,
    makeupGain: 1.0,
    color: '#64748B',
  },
  // ==================== РЕАЛИСТИЧНЫЕ ЧЕЛОВЕЧЕСКИЕ ГОЛОСА ====================
  {
    id: 'man',
    category: 'human',
    label: 'Мужчина',
    shortDesc: 'Взрослый мужской',
    defaultPitch: -2.4,
    defaultFormant: -28,
    defaultMix: 100,
    defaultEcho: 0,
    forMaleSource: {pitch: -2.4, formant: -28},
    forFemaleSource: {pitch: -9.6, formant: -66},
    ringHz: 0,
    ringDepth: 0,
    drive: 0,
    bandpass: {low: 68, high: 11000},
    lowShelfDb: 2.2,
    highShelfDb: -0.9,
    formantBands: [
      {freq: 135, gain: 2.0, q: 0.95},
      {freq: 520, gain: 0.8, q: 1.0},
      {freq: 3100, gain: -1.1, q: 1.25},
    ],
    breathiness: 0.0,
    warmth: 0.35,
    deEsser: {freq: 6400, gain: -1.2, q: 1.9},
    tremoloHz: 0,
    tremoloDepth: 0,
    makeupGain: 1.06,
    color: '#2563EB',
  },
  {
    id: 'woman',
    category: 'human',
    label: 'Женщина',
    shortDesc: 'Живой женский',
    defaultPitch: 9.2,
    defaultFormant: 60,
    defaultMix: 100,
    defaultEcho: 0,
    forMaleSource: {pitch: 9.2, formant: 60},
    forFemaleSource: {pitch: 0.4, formant: 6},
    ringHz: 0,
    ringDepth: 0,
    drive: 0,
    bandpass: {low: 145, high: 13000},
    lowShelfDb: -1.8,
    highShelfDb: 1.4,
    formantBands: [
      {freq: 200, gain: -2.2, q: 0.9},
      {freq: 1150, gain: 0.7, q: 1.1},
      {freq: 3350, gain: 1.6, q: 1.15},
    ],
    breathiness: 0.06,
    warmth: -0.22,
    deEsser: {freq: 6900, gain: -2.2, q: 2.1},
    tremoloHz: 0,
    tremoloDepth: 0,
    makeupGain: 1.12,
    color: '#EC4899',
  },
  {
    id: 'teen_girl',
    category: 'human',
    label: 'Девушка 16 лет',
    shortDesc: 'Живой молодой голос',
    defaultPitch: 10.6,
    defaultFormant: 74,
    defaultMix: 100,
    defaultEcho: 0,
    forMaleSource: {pitch: 10.6, formant: 74},
    forFemaleSource: {pitch: 2.2, formant: 22},
    ringHz: 0,
    ringDepth: 0,
    drive: 0,
    bandpass: {low: 170, high: 13800},
    lowShelfDb: -2.4,
    highShelfDb: 2.0,
    formantBands: [
      {freq: 220, gain: -2.6, q: 0.9},
      {freq: 1300, gain: 0.8, q: 1.15},
      {freq: 3800, gain: 1.8, q: 1.2},
    ],
    breathiness: 0.08,
    warmth: -0.3,
    deEsser: {freq: 7400, gain: -2.4, q: 2.2},
    tremoloHz: 0,
    tremoloDepth: 0,
    makeupGain: 1.15,
    color: '#F472B6',
  },
  {
    id: 'teen_boy',
    category: 'human',
    label: 'Пацан 14 лет',
    shortDesc: 'Реальный подростковый',
    defaultPitch: 4.5,
    defaultFormant: 30,
    defaultMix: 100,
    defaultEcho: 0,
    forMaleSource: {pitch: 4.5, formant: 30},
    forFemaleSource: {pitch: -3.8, formant: -24},
    ringHz: 0,
    ringDepth: 0,
    drive: 0,
    bandpass: {low: 112, high: 11800},
    lowShelfDb: -1.0,
    highShelfDb: 0.6,
    formantBands: [
      {freq: 160, gain: -1.5, q: 1.0},
      {freq: 2450, gain: 1.1, q: 1.2},
    ],
    breathiness: 0.015,
    warmth: 0.08,
    deEsser: {freq: 6900, gain: -1.5, q: 2.0},
    tremoloHz: 0,
    tremoloDepth: 0,
    makeupGain: 1.08,
    color: '#0EA5E9',
  },
  // ==================== ЭФФЕКТЫ ====================
  {
    id: 'deep',
    category: 'effect',
    label: 'Глубокий',
    shortDesc: 'Басистый диктор',
    defaultPitch: -4.5,
    defaultFormant: -40,
    defaultMix: 100,
    defaultEcho: 6,
    ringHz: 0,
    ringDepth: 0,
    drive: 0.05,
    bandpass: {low: 65, high: 9500},
    lowShelfDb: 5,
    highShelfDb: -2.0,
    formantBands: [{freq: 120, gain: 2.4, q: 1.0}],
    tremoloHz: 0,
    tremoloDepth: 0,
    makeupGain: 1.05,
    color: '#3B82F6',
  },
  {
    id: 'chipmunk',
    category: 'effect',
    label: 'Бурундук',
    shortDesc: 'Высокий и звонкий',
    defaultPitch: 11.5,
    defaultFormant: 96,
    defaultMix: 100,
    defaultEcho: 0,
    ringHz: 0,
    ringDepth: 0,
    drive: 0,
    bandpass: {low: 185, high: 14500},
    lowShelfDb: -4,
    highShelfDb: 3.5,
    formantBands: [{freq: 3100, gain: 2.8, q: 1.2}],
    tremoloHz: 0,
    tremoloDepth: 0,
    makeupGain: 1.14,
    color: '#F59E0B',
  },
  {
    id: 'robot',
    category: 'effect',
    label: 'Робот',
    shortDesc: 'Металлический киборг',
    defaultPitch: -1,
    defaultFormant: 0,
    defaultMix: 100,
    defaultEcho: 12,
    ringHz: 58,
    ringDepth: 0.85,
    drive: 0.25,
    bandpass: {low: 260, high: 3400},
    lowShelfDb: -2,
    highShelfDb: 4,
    formantBands: [],
    tremoloHz: 0,
    tremoloDepth: 0,
    makeupGain: 1.0,
    color: '#06B6D4',
  },
  {
    id: 'monster',
    category: 'effect',
    label: 'Монстр',
    shortDesc: 'Низкий демон',
    defaultPitch: -7.5,
    defaultFormant: -80,
    defaultMix: 100,
    defaultEcho: 24,
    ringHz: 24,
    ringDepth: 0.35,
    drive: 0.42,
    bandpass: {low: 70, high: 2800},
    lowShelfDb: 8,
    highShelfDb: -4,
    formantBands: [],
    tremoloHz: 0,
    tremoloDepth: 0,
    makeupGain: 0.96,
    color: '#EF4444',
  },
  {
    id: 'radio',
    category: 'effect',
    label: 'Рация',
    shortDesc: 'Полицейский эфир',
    defaultPitch: 0,
    defaultFormant: 0,
    defaultMix: 100,
    defaultEcho: 5,
    ringHz: 0,
    ringDepth: 0,
    drive: 0.52,
    bandpass: {low: 520, high: 2500},
    lowShelfDb: -8,
    highShelfDb: -5,
    formantBands: [{freq: 1400, gain: 3.0, q: 1.4}],
    tremoloHz: 0,
    tremoloDepth: 0,
    makeupGain: 0.92,
    color: '#10B981',
  },
  {
    id: 'echo',
    category: 'effect',
    label: 'Эхо',
    shortDesc: 'Зал / пещера',
    defaultPitch: -0.5,
    defaultFormant: 0,
    defaultMix: 100,
    defaultEcho: 65,
    ringHz: 0,
    ringDepth: 0,
    drive: 0,
    bandpass: null,
    lowShelfDb: 2,
    highShelfDb: -1,
    formantBands: [],
    tremoloHz: 0,
    tremoloDepth: 0,
    makeupGain: 1.0,
    color: '#8B5CF6',
  },
  {
    id: 'alien',
    category: 'effect',
    label: 'Пришелец',
    shortDesc: 'Космо-модуляция',
    defaultPitch: 3.5,
    defaultFormant: 30,
    defaultMix: 100,
    defaultEcho: 35,
    ringHz: 34,
    ringDepth: 0.45,
    drive: 0.12,
    bandpass: {low: 220, high: 4200},
    lowShelfDb: -2,
    highShelfDb: 4,
    formantBands: [],
    tremoloHz: 7.5,
    tremoloDepth: 0.45,
    makeupGain: 1.02,
    color: '#A855F7',
  },
];

export interface VoiceModSettings {
  enabled: boolean;
  preset: VoiceModPresetId;
  sourceVoice: VoiceModSourceVoice;
  pitchSemitones: number; // -12 to +12
  formantShift: number; // -100 to +100
  mix: number; // 0 to 100
  echoAmount: number; // 0 to 100
  applyToVoiceMessages: boolean;
  applyToRoundVideos: boolean;
  applyToCalls: boolean;
  applyToVideoChats: boolean;
}

const STORAGE_KEY = 'luna_voice_mod_v3';
const PREV_STORAGE_KEY = 'luna_voice_mod_v2';
const LEGACY_STORAGE_KEY = 'luna_voice_mod_v1';

export const DEFAULT_VOICE_MOD_SETTINGS: VoiceModSettings = {
  enabled: false,
  preset: 'man',
  sourceVoice: 'male',
  pitchSemitones: -2.4,
  formantShift: -28,
  mix: 100,
  echoAmount: 0,
  applyToVoiceMessages: true,
  applyToRoundVideos: true,
  applyToCalls: true,
  applyToVideoChats: true,
};

type Listener = (next: VoiceModSettings) => void;
const listeners = new Set<Listener>();

export function getVoiceModPreset(id: VoiceModPresetId): VoiceModPresetMeta {
  return VOICE_MOD_PRESETS.find((p) => p.id === id) ?? VOICE_MOD_PRESETS[0];
}

export function getEffectivePresetParams(
  id: VoiceModPresetId,
  sourceVoice: VoiceModSourceVoice
): {pitchSemitones: number; formantShift: number; echoAmount: number; mix: number} {
  const meta = getVoiceModPreset(id);
  const override = sourceVoice === 'female' ? meta.forFemaleSource : meta.forMaleSource;
  return {
    pitchSemitones: override ? override.pitch : meta.defaultPitch,
    formantShift: override ? override.formant : meta.defaultFormant,
    echoAmount: meta.defaultEcho,
    mix: meta.defaultMix,
  };
}

/** Converts UI formantShift (-100..+100) into a physical vocal-tract scaling factor (0.73..1.37). */
export function formantShiftToRatio(formantShift: number): number {
  const norm = clamp(formantShift / 100, -1, 1);
  return Math.pow(2, norm * 0.45);
}

/** Converts UI formantShift (-100..+100) into semitones (-5.4..+5.4) for Signalsmith Stretch. */
export function formantShiftToSemitones(formantShift: number): number {
  return clamp(formantShift / 100, -1, 1) * 5.4;
}

function isValidPresetId(id: unknown): id is VoiceModPresetId {
  return typeof id === 'string' && VOICE_MOD_PRESETS.some((p) => p.id === id);
}

export function loadVoiceModSettings(): VoiceModSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      // One-time migration from v2/v1: preserve toggles/preset, apply recalibrated TD-PSOLA pitch & formant
      const legacyRaw =
        localStorage.getItem(PREV_STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw) as Partial<VoiceModSettings>;
        const preset = isValidPresetId(legacy.preset)
          ? legacy.preset
          : DEFAULT_VOICE_MOD_SETTINGS.preset;
        const sourceVoice: VoiceModSourceVoice =
          legacy.sourceVoice === 'female' ? 'female' : 'male';
        const defaults = getEffectivePresetParams(preset, sourceVoice);
        const migrated: VoiceModSettings = {
          enabled: Boolean(legacy.enabled),
          preset,
          sourceVoice,
          pitchSemitones: defaults.pitchSemitones,
          formantShift: defaults.formantShift,
          mix: 100,
          echoAmount: defaults.echoAmount,
          applyToVoiceMessages:
            typeof legacy.applyToVoiceMessages === 'boolean'
              ? legacy.applyToVoiceMessages
              : true,
          applyToRoundVideos:
            typeof legacy.applyToRoundVideos === 'boolean'
              ? legacy.applyToRoundVideos
              : true,
          applyToCalls:
            typeof legacy.applyToCalls === 'boolean' ? legacy.applyToCalls : true,
          applyToVideoChats:
            typeof legacy.applyToVideoChats === 'boolean' ? legacy.applyToVideoChats : true,
        };
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
        } catch {
          // ignore
        }
        return migrated;
      }
      return {...DEFAULT_VOICE_MOD_SETTINGS};
    }

    const parsed = JSON.parse(raw) as Partial<VoiceModSettings>;
    const validPreset = isValidPresetId(parsed.preset)
      ? parsed.preset
      : DEFAULT_VOICE_MOD_SETTINGS.preset;
    const sourceVoice: VoiceModSourceVoice =
      parsed.sourceVoice === 'female' ? 'female' : 'male';
    const defaults = getEffectivePresetParams(validPreset, sourceVoice);
    return {
      enabled: Boolean(parsed.enabled),
      preset: validPreset,
      sourceVoice,
      pitchSemitones: clamp(
        typeof parsed.pitchSemitones === 'number' && Number.isFinite(parsed.pitchSemitones)
          ? parsed.pitchSemitones
          : defaults.pitchSemitones,
        -12,
        12
      ),
      formantShift: clamp(
        typeof parsed.formantShift === 'number' && Number.isFinite(parsed.formantShift)
          ? parsed.formantShift
          : defaults.formantShift,
        -100,
        100
      ),
      mix: clamp(
        typeof parsed.mix === 'number' && Number.isFinite(parsed.mix)
          ? parsed.mix
          : DEFAULT_VOICE_MOD_SETTINGS.mix,
        0,
        100
      ),
      echoAmount: clamp(
        typeof parsed.echoAmount === 'number' && Number.isFinite(parsed.echoAmount)
          ? parsed.echoAmount
          : defaults.echoAmount,
        0,
        100
      ),
      applyToVoiceMessages:
        typeof parsed.applyToVoiceMessages === 'boolean'
          ? parsed.applyToVoiceMessages
          : true,
      applyToRoundVideos:
        typeof parsed.applyToRoundVideos === 'boolean'
          ? parsed.applyToRoundVideos
          : true,
      applyToCalls:
        typeof parsed.applyToCalls === 'boolean' ? parsed.applyToCalls : true,
      applyToVideoChats:
        typeof parsed.applyToVideoChats === 'boolean' ? parsed.applyToVideoChats : true,
    };
  } catch {
    return {...DEFAULT_VOICE_MOD_SETTINGS};
  }
}

export function saveVoiceModSettings(patch: Partial<VoiceModSettings>): VoiceModSettings {
  const prev = loadVoiceModSettings();
  const nextPreset = isValidPresetId(patch.preset) ? patch.preset : prev.preset;
  const nextSourceVoice: VoiceModSourceVoice =
    patch.sourceVoice === 'female' || patch.sourceVoice === 'male'
      ? patch.sourceVoice
      : prev.sourceVoice;
  const next: VoiceModSettings = {
    ...prev,
    ...patch,
    preset: nextPreset,
    sourceVoice: nextSourceVoice,
    pitchSemitones: clamp(
      typeof patch.pitchSemitones === 'number' && Number.isFinite(patch.pitchSemitones)
        ? patch.pitchSemitones
        : prev.pitchSemitones,
      -12,
      12
    ),
    formantShift: clamp(
      typeof patch.formantShift === 'number' && Number.isFinite(patch.formantShift)
        ? patch.formantShift
        : prev.formantShift,
      -100,
      100
    ),
    mix: clamp(
      typeof patch.mix === 'number' && Number.isFinite(patch.mix) ? patch.mix : prev.mix,
      0,
      100
    ),
    echoAmount: clamp(
      typeof patch.echoAmount === 'number' && Number.isFinite(patch.echoAmount)
        ? patch.echoAmount
        : prev.echoAmount,
      0,
      100
    ),
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  listeners.forEach((cb) => {
    try {
      cb(next);
    } catch {
      // ignore listener errors
    }
  });
  return next;
}

export function subscribeVoiceMod(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isVoiceModActiveFor(target: VoiceModTarget, settings?: VoiceModSettings): boolean {
  const s = settings ?? loadVoiceModSettings();
  if (target === 'test') {
    return (
      s.preset !== 'normal' ||
      Math.abs(s.pitchSemitones) > 0.1 ||
      Math.abs(s.formantShift) > 2 ||
      s.echoAmount > 0
    );
  }
  if (!s.enabled) return false;
  if (
    s.preset === 'normal' &&
    Math.abs(s.pitchSemitones) < 0.1 &&
    Math.abs(s.formantShift) <= 2 &&
    s.echoAmount <= 0
  ) {
    return false;
  }
  if (target === 'voice') return s.applyToVoiceMessages;
  if (target === 'round') return s.applyToRoundVideos;
  if (target === 'call') return s.applyToCalls;
  if (target === 'videochat') return s.applyToVideoChats;
  return false;
}

export function getVoiceModActiveLabel(target: VoiceModTarget): string | null {
  const s = loadVoiceModSettings();
  if (!isVoiceModActiveFor(target, s)) return null;
  return getVoiceModPreset(s.preset).label;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

const distortionCurveCache = new Map<string, Float32Array<ArrayBuffer>>();

function createDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const key = amount.toFixed(2);
  const cached = distortionCurveCache.get(key);
  if (cached) return cached;

  const n = 512;
  const buffer = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buffer);
  const k = Math.max(0, amount) * 60;
  if (k <= 0.01) {
    for (let i = 0; i < n; i++) {
      curve[i] = (i * 2) / (n - 1) - 1;
    }
  } else {
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / (n - 1) - 1;
      curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
    }
  }
  if (distortionCurveCache.size > 16) {
    distortionCurveCache.clear();
  }
  distortionCurveCache.set(key, curve);
  return curve;
}

/**
 * Generates dual phase-shifted sawtooth + smooth Hann window buffers for the
 * fallback DelayNode pitch shifter when AudioWorklet is unavailable.
 */
function createPitchShiftBuffers(
  ctx: AudioContext,
  shiftRatio: number,
  windowSec = 0.036
): {
  delayBufA: AudioBuffer;
  delayBufB: AudioBuffer;
  fadeBufA: AudioBuffer;
  fadeBufB: AudioBuffer;
} {
  const sr = ctx.sampleRate;
  const minDelay = 0.002;
  const rate = Math.abs(1 - shiftRatio);
  const safeRate = Math.max(0.015, rate);
  const length = Math.max(512, Math.min(sr, Math.round((sr * windowSec) / safeRate)));
  const delayBufA = ctx.createBuffer(1, length, sr);
  const delayBufB = ctx.createBuffer(1, length, sr);
  const fadeBufA = ctx.createBuffer(1, length, sr);
  const fadeBufB = ctx.createBuffer(1, length, sr);

  const dA = delayBufA.getChannelData(0);
  const dB = delayBufB.getChannelData(0);
  const fA = fadeBufA.getChannelData(0);
  const fB = fadeBufB.getChannelData(0);

  const shiftUp = shiftRatio > 1;
  const half = length >> 1;
  for (let i = 0; i < length; i++) {
    const pA = i / (length - 1);
    const pB = ((i + half) % length) / (length - 1);

    dA[i] = minDelay + (shiftUp ? 1 - pA : pA) * windowSec;
    dB[i] = minDelay + (shiftUp ? 1 - pB : pB) * windowSec;

    const wA = i <= 1 || i >= length - 2 ? 0 : 0.5 - 0.5 * Math.cos(2 * Math.PI * pA);
    const idxB = (i + half) % length;
    const wB = idxB <= 1 || idxB >= length - 2 ? 0 : 0.5 - 0.5 * Math.cos(2 * Math.PI * pB);
    fA[i] = wA;
    fB[i] = wB;
  }

  return {delayBufA, delayBufB, fadeBufA, fadeBufB};
}

/**
 * Real-time Studio Time-Domain Pitch-Synchronous Overlap-Add (TD-PSOLA)
 * engine with INDEPENDENT pitch and vocal-tract formant shifting.
 *
 * Why this eliminates the robotic/metallic/underwater sound of phase vocoders:
 * - Phase vocoders smear glottal closure impulses in 20+ ms FFT frames, destroying
 *   vertical harmonic phase coherence and producing a hollow "robot/tin-can" timbre.
 * - This engine tracks the speaker's real fundamental pitch (F0) with decimated YIN
 *   + parabolic sub-sample interpolation, locks pitch marks strictly onto real
 *   polarity-aligned glottal closure epochs, extracts individual pitch grains,
 *   resamples each grain independently by formantRatio using a precomputed
 *   multi-cutoff polyphase Blackman-windowed-sinc FIR bank (zero aliasing!),
 *   and overlap-adds them at the target period T0 / pitchRatio with exact
 *   weighted normalization (outBuf / outWinBuf) for zero AM flutter.
 * - Unvoiced consonants ("с", "ш", "ч", "ф", "т", "п", "к") and silence bypass
 *   periodic repetition so speech stays crystal clear and genuinely human.
 * - Subtle envelope-tracked breathiness and spectral warmth shaping recreate
 *   authentic adult female, 16-year-old girl, 14-year-old boy, and adult male
 *   glottal acoustics.
 */
const PSOLA_VOCODER_WORKLET_CODE = `
class LunaNaturalPsolaProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'pitchRatio',
        defaultValue: 1.0,
        minValue: 0.45,
        maxValue: 2.35,
        automationRate: 'k-rate',
      },
      {
        name: 'formantRatio',
        defaultValue: 1.0,
        minValue: 0.65,
        maxValue: 1.55,
        automationRate: 'k-rate',
      },
      {
        name: 'breathiness',
        defaultValue: 0.0,
        minValue: 0.0,
        maxValue: 0.35,
        automationRate: 'k-rate',
      },
      {
        name: 'warmth',
        defaultValue: 0.0,
        minValue: -1.0,
        maxValue: 1.0,
        automationRate: 'k-rate',
      },
    ];
  }

  constructor() {
    super();
    const sr = sampleRate || 48000;
    this.sr = sr;

    // 1. Precomputed Multi-Cutoff Polyphase Blackman-Windowed-Sinc FIR Bank
    //    8 cutoff bands x 512 fractional phases x 16 taps (256 KB, zero-GC)
    //    Provides alias-free studio-grade vocal-tract grain resampling for every formantRatio.
    this.SINC_BANDS = 8;
    this.SINC_PHASES = 512;
    this.SINC_TAPS = 16;
    this.SINC_HALF = 8;
    this.sincCutoffs = new Float32Array([0.92, 0.85, 0.78, 0.72, 0.66, 0.60, 0.55, 0.50]);
    this.sincBank = new Float32Array(this.SINC_BANDS * this.SINC_PHASES * this.SINC_TAPS);
    this._buildSincBank();

    // 2. Precomputed Hann window lookup (4096 entries)
    this.WIN_SIZE = 4096;
    this.WIN_LAST = this.WIN_SIZE - 1;
    this.hannTable = new Float32Array(this.WIN_SIZE);
    for (let i = 0; i < this.WIN_SIZE; i++) {
      this.hannTable[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.WIN_LAST);
    }

    // 3. Full-rate circular input buffers (raw audio + gently low-passed epoch track)
    this.RING_SIZE = 16384; // ~341 ms @ 48 kHz
    this.RING_MASK = this.RING_SIZE - 1;
    this.inBuf = new Float32Array(this.RING_SIZE);
    this.lpBuf = new Float32Array(this.RING_SIZE);
    this.inWrite = 0;

    // 4. Output circular overlap-add accumulator + exact window normalization buffer
    this.OUT_SIZE = 8192; // ~170 ms @ 48 kHz
    this.OUT_MASK = this.OUT_SIZE - 1;
    this.outBuf = new Float32Array(this.OUT_SIZE);
    this.outWinBuf = new Float32Array(this.OUT_SIZE);
    this.outCount = 0;

    // Fixed low-latency lookbehind/lookahead cushion (~38 ms @ 48 kHz)
    this.baseDelay = Math.max(512, Math.min(2400, Math.round(sr * 0.038)));
    this.outLead = Math.max(512, Math.min(2200, Math.round(sr * 0.034)));
    this.unvoicedHop = Math.max(128, Math.round(sr * 0.008));
    this.nextGrainOut = this.outLead;

    // 5. Decimated (~12 kHz) analysis track for fast, rock-solid YIN F0 tracking
    this.decim = Math.max(1, Math.round(sr / 12000));
    this.effSr = sr / this.decim;
    this.DECIM_SIZE = 2048;
    this.DECIM_MASK = this.DECIM_SIZE - 1;
    this.decimBuf = new Float32Array(this.DECIM_SIZE);
    this.decimWrite = 0;
    this.decimAccum = 0;
    this.decimCount = 0;

    // YIN lag range: 55 Hz .. 400 Hz
    this.minLag = Math.max(8, Math.floor(this.effSr / 400));
    this.maxLag = Math.min(360, Math.ceil(this.effSr / 55));
    this.yinWin = Math.max(120, Math.min(320, Math.round(this.effSr * 0.021)));
    this.yinHop = Math.max(160, Math.round(sr * 0.01)); // every 10 ms
    this.yinCount = 0;
    this.yinDiff = new Float32Array(this.maxLag + 2);
    this.yinCmnd = new Float32Array(this.maxLag + 2);

    // 2nd-order Butterworth LP (~950 Hz) solely for clean glottal epoch peak detection
    const fc = 950;
    const w0 = (2 * Math.PI * fc) / sr;
    const cosw = Math.cos(w0);
    const alpha = Math.sin(w0) / Math.SQRT2;
    const a0 = 1 + alpha;
    this.b0 = ((1 - cosw) * 0.5) / a0;
    this.b1 = (1 - cosw) / a0;
    this.b2 = this.b0;
    this.a1 = (-2 * cosw) / a0;
    this.a2 = (1 - alpha) / a0;
    this.lpX1 = 0; this.lpX2 = 0; this.lpY1 = 0; this.lpY2 = 0;

    // Gentle high-frequency breathiness bandpass (~2.4..6.8 kHz)
    const bFc = 3800;
    const bw0 = (2 * Math.PI * bFc) / sr;
    const bAlpha = Math.sin(bw0) / (2 * 0.9);
    const ba0 = 1 + bAlpha;
    this.brB0 = bAlpha / ba0;
    this.brB2 = -bAlpha / ba0;
    this.brA1 = (-2 * Math.cos(bw0)) / ba0;
    this.brA2 = (1 - bAlpha) / ba0;
    this.brX1 = 0; this.brX2 = 0; this.brY1 = 0; this.brY2 = 0;

    // Gentle one-pole tilt filter for glottal warmth/brightness
    this.tiltState = 0;
    this.tiltCoeff = Math.exp((-2 * Math.PI * 650) / sr);
    this.hpStateX = 0;
    this.hpStateY = 0;

    // Pitch / voicing state with median-of-3 smoothing & hysteresis
    this.minT0 = sr / 420;
    this.maxT0 = sr / 56;
    this.smoothT0 = sr / 135;
    this.t0Hist = new Float32Array([this.smoothT0, this.smoothT0, this.smoothT0]);
    this.t0Idx = 0;
    this.t0JumpStreak = 0;
    this.isVoiced = false;
    this.voicingConf = 0;
    this.polarity = 1;
    this.polarityBias = 0;
    this.envRms = 0;
    this.inAbsEnv = 0;
    this.outEnvRms = 0;
    this.rmsGain = 1.0;

    // Smoothed parameters
    this.smoothPitch = 1.0;
    this.smoothFormant = 1.0;
    this.smoothBreath = 0.0;
    this.smoothWarmth = 0.0;

    // Deterministic fast PRNG for subtle humanization & breathiness texture
    this.rngState = 0x12345678;

    // High-frequency energy tracker for fricative ("с", "ш", "ч", "ф") detection
    this.prevRaw = 0;
    this.lowSq = 0;
    this.highSq = 0;
    this.hfRatio = 0;
  }

  _buildSincBank() {
    const B = this.SINC_BANDS;
    const P = this.SINC_PHASES;
    const T = this.SINC_TAPS;
    const half = this.SINC_HALF;
    const bank = this.sincBank;

    for (let b = 0; b < B; b++) {
      const fc = this.sincCutoffs[b];
      const bOff = b * P * T;
      for (let p = 0; p < P; p++) {
        const frac = p / P;
        const pOff = bOff + p * T;
        let sum = 0;
        for (let k = 0; k < T; k++) {
          const x = k - half + 1 - frac;
          const t = (k - frac + 0.5) / T;
          let win = 0;
          if (t > 0 && t < 1) {
            win = 0.42 - 0.5 * Math.cos(2 * Math.PI * t) + 0.08 * Math.cos(4 * Math.PI * t);
          }
          let s;
          if (Math.abs(x) < 1e-6) {
            s = fc;
          } else {
            s = Math.sin(Math.PI * fc * x) / (Math.PI * x);
          }
          const v = s * win;
          bank[pOff + k] = v;
          sum += v;
        }
        const invSum = sum > 1e-6 ? 1 / sum : 1;
        for (let k = 0; k < T; k++) {
          bank[pOff + k] *= invSum;
        }
      }
    }
  }

  _selectSincBand(formantRatio) {
    // Choose sharpest cutoff below Nyquist / max(1, formantRatio) for zero aliasing
    const needed = 0.90 / Math.max(1.0, formantRatio);
    for (let b = 0; b < this.SINC_BANDS; b++) {
      if (this.sincCutoffs[b] <= needed) return b;
    }
    return this.SINC_BANDS - 1;
  }

  _readSinc(pos, bandIdx) {
    const iPos = Math.floor(pos);
    const frac = pos - iPos;
    const pIdx = Math.min(this.SINC_PHASES - 1, Math.max(0, (frac * this.SINC_PHASES) | 0));
    const offset = (bandIdx * this.SINC_PHASES + pIdx) * this.SINC_TAPS;
    const bank = this.sincBank;
    const buf = this.inBuf;
    const mask = this.RING_MASK;
    const start = iPos - this.SINC_HALF + 1;
    let sum = 0;
    for (let k = 0; k < this.SINC_TAPS; k++) {
      sum += buf[(start + k) & mask] * bank[offset + k];
    }
    return sum;
  }

  _rand() {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 4294967296;
  }

  _median3(a, b, c) {
    if (a > b) {
      if (b > c) return b;
      return a > c ? c : a;
    }
    if (a > c) return a;
    return b > c ? c : b;
  }

  _runYinPitchDetector() {
    const minLag = this.minLag;
    const maxLag = this.maxLag;
    const W = this.yinWin;
    const buf = this.decimBuf;
    const mask = this.DECIM_MASK;
    const end = this.decimWrite - 1;
    const start = end - W - maxLag;

    // Frame RMS check
    let energy = 0;
    for (let i = 0; i < W; i++) {
      const v = buf[(end - W + i) & mask];
      energy += v * v;
    }
    const rms = Math.sqrt(energy / W);
    this.envRms += (rms - this.envRms) * 0.35;

    if (rms < 0.0038) {
      this.voicingConf *= 0.6;
      this.isVoiced = false;
      return;
    }

    // 1. Difference function d(tau)
    const diff = this.yinDiff;
    const cmnd = this.yinCmnd;
    diff[0] = 0;
    for (let tau = 1; tau <= maxLag + 1; tau++) {
      let sum = 0;
      const baseA = end - W;
      const baseB = baseA - tau;
      for (let i = 0; i < W; i++) {
        const d = buf[(baseA + i) & mask] - buf[(baseB + i) & mask];
        sum += d * d;
      }
      diff[tau] = sum;
    }

    // 2. Cumulative Mean Normalized Difference d'(tau)
    let running = 0;
    cmnd[0] = 1;
    for (let tau = 1; tau <= maxLag + 1; tau++) {
      running += diff[tau];
      cmnd[tau] = running > 1e-9 ? (diff[tau] * tau) / running : 1;
    }

    // 3. Absolute threshold search (first dip below 0.16 prevents octave-down errors)
    const threshold = 0.16;
    let bestTau = -1;
    for (let tau = minLag; tau <= maxLag; tau++) {
      if (cmnd[tau] < threshold) {
        while (tau + 1 <= maxLag && cmnd[tau + 1] < cmnd[tau]) {
          tau++;
        }
        bestTau = tau;
        break;
      }
    }

    // Fallback to global minimum if slightly breathier vowel
    if (bestTau === -1) {
      let minVal = 10;
      for (let tau = minLag; tau <= maxLag; tau++) {
        if (cmnd[tau] < minVal) {
          minVal = cmnd[tau];
          bestTau = tau;
        }
      }
    }

    const bestVal = bestTau >= 1 ? cmnd[bestTau] : 1;
    let conf = Math.max(0, Math.min(1, 1 - bestVal));

    // Reject strong unvoiced fricatives ("с", "ш", "ч", "ф")
    if (this.hfRatio > 0.62) {
      conf *= Math.max(0, 1 - (this.hfRatio - 0.62) * 3.5);
    }

    this.voicingConf += (conf - this.voicingConf) * 0.45;

    // Hysteresis prevents choppy voiced/unvoiced toggling
    if (!this.isVoiced && this.voicingConf > 0.60) {
      this.isVoiced = true;
    } else if (this.isVoiced && this.voicingConf < 0.40) {
      this.isVoiced = false;
    }

    if (bestTau >= minLag && bestTau <= maxLag && conf > 0.45) {
      // 4. Parabolic sub-sample interpolation
      let betterTau = bestTau;
      if (bestTau > 1 && bestTau < maxLag) {
        const s0 = cmnd[bestTau - 1];
        const s1 = cmnd[bestTau];
        const s2 = cmnd[bestTau + 1];
        const denom = 2 * (2 * s1 - s2 - s0);
        if (Math.abs(denom) > 1e-6) {
          betterTau = bestTau + (s2 - s0) / denom;
        }
      }

      const rawT0 = Math.max(this.minT0, Math.min(this.maxT0, betterTau * this.decim));
      const ratio = rawT0 / this.smoothT0;

      // Guard against occasional single-frame octave jumps
      if (ratio > 0.68 && ratio < 1.46) {
        this.t0JumpStreak = 0;
        this.t0Hist[this.t0Idx] = rawT0;
        this.t0Idx = (this.t0Idx + 1) % 3;
        const med = this._median3(this.t0Hist[0], this.t0Hist[1], this.t0Hist[2]);
        this.smoothT0 += (med - this.smoothT0) * 0.55;
      } else if (conf > 0.80) {
        this.t0JumpStreak++;
        if (this.t0JumpStreak >= 2 || !this.isVoiced) {
          this.t0JumpStreak = 0;
          this.t0Hist[0] = rawT0;
          this.t0Hist[1] = rawT0;
          this.t0Hist[2] = rawT0;
          this.smoothT0 = rawT0;
        }
      }

      // Lock polarity consistently toward stronger glottal peak direction
      const span = Math.min(Math.round(this.smoothT0 * 2.2), this.baseDelay);
      let maxPos = 0;
      let maxNeg = 0;
      const lp = this.lpBuf;
      const rMask = this.RING_MASK;
      for (let i = 0; i < span; i++) {
        const v = lp[(this.inWrite - 1 - i) & rMask];
        if (v > maxPos) maxPos = v;
        if (-v > maxNeg) maxNeg = -v;
      }
      const bias = maxPos - maxNeg;
      this.polarityBias += (bias - this.polarityBias) * 0.15;
      if (this.polarityBias > 0.015) this.polarity = 1;
      else if (this.polarityBias < -0.015) this.polarity = -1;
    }
  }

  _findEpochPeak(expectedCenter, T0) {
    const searchHalf = Math.min(this.baseDelay - 64, Math.max(16, Math.round(T0 * 0.54)));
    const lp = this.lpBuf;
    const mask = this.RING_MASK;
    const pol = this.polarity;
    const cInt = Math.round(expectedCenter);

    let bestIdx = cInt;
    let bestScore = -1e9;
    const invHalf = 1 / Math.max(1, searchHalf);

    for (let d = -searchHalf; d <= searchHalf; d++) {
      const idx = cInt + d;
      // Soft proximity weighting prevents jittering between adjacent pitch marks
      const prox = 1 - 0.22 * Math.abs(d) * invHalf;
      const score = pol * lp[idx & mask] * prox;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    }

    // Sub-sample parabolic refinement for <0.05-sample phase precision
    const y0 = pol * lp[(bestIdx - 1) & mask];
    const y1 = pol * lp[bestIdx & mask];
    const y2 = pol * lp[(bestIdx + 1) & mask];
    const denom = 2 * (y0 - 2 * y1 + y2);
    let frac = 0;
    if (Math.abs(denom) > 1e-6) {
      frac = Math.max(-0.5, Math.min(0.5, (y0 - y2) / denom));
    }
    return bestIdx + frac;
  }

  _placeGrain(pitchRatio, formantRatio) {
    const sr = this.sr;
    const outBuf = this.outBuf;
    const outWinBuf = this.outWinBuf;
    const outMask = this.OUT_MASK;
    const hann = this.hannTable;
    const winLast = this.WIN_LAST;
    const expectedCenter = this.inWrite - this.baseDelay;
    const grainOutCenter = Math.round(this.nextGrainOut);

    if (this.isVoiced && this.voicingConf > 0.36) {
      const T0 = this.smoothT0;
      const Tsyn = Math.max(sr / 460, Math.min(sr / 48, T0 / pitchRatio));
      const mark = this._findEpochPeak(expectedCenter, T0);

      // Adaptive window ensures >=2x overlap even for deep female -> male shifts
      const srcHalf = Math.min(
        this.baseDelay - 16,
        Math.min(1.85 * T0, Math.max(T0 * 1.05, Tsyn * formantRatio * 1.02))
      );
      const maxOutHalf = this.outLead - 24;
      const outHalf = Math.min(maxOutHalf, srcHalf / formantRatio);
      const outHalfInt = Math.max(8, Math.floor(outHalf));
      const invSrcHalf2 = 0.5 / Math.max(1, srcHalf);

      const useSinc = Math.abs(formantRatio - 1.0) > 0.015;
      const bandIdx = useSinc ? this._selectSincBand(formantRatio) : 0;
      const inBuf = this.inBuf;
      const rMask = this.RING_MASK;

      for (let u = -outHalfInt; u <= outHalfInt; u++) {
        const srcOff = u * formantRatio;
        const norm = srcOff * invSrcHalf2 + 0.5;
        if (norm <= 0 || norm >= 1) continue;
        const w = hann[(norm * winLast) | 0];
        if (w <= 0.0001) continue;
        const srcPos = mark + srcOff;
        const val = useSinc
          ? this._readSinc(srcPos, bandIdx)
          : inBuf[Math.round(srcPos) & rMask];
        const ow = (grainOutCenter + u) & outMask;
        outBuf[ow] += val * w;
        outWinBuf[ow] += w;
      }

      // Micro-humanize (+-0.18%) keeps sustained notes organically alive
      const jitter = 1 + (this._rand() - 0.5) * 0.0036;
      this.nextGrainOut += Tsyn * jitter;
    } else {
      // Unvoiced consonants / breaths / silence: clean non-periodic Hann overlap-add
      const half = Math.min(this.outLead - 24, this.unvoicedHop);
      const invHalf2 = 0.5 / Math.max(1, half);
      const inBuf = this.inBuf;
      const rMask = this.RING_MASK;

      for (let u = -half; u <= half; u++) {
        const norm = u * invHalf2 + 0.5;
        const w = norm > 0 && norm < 1 ? hann[(norm * winLast) | 0] : 0;
        if (w <= 0.0001) continue;
        const val = inBuf[(expectedCenter + u) & rMask];
        const ow = (grainOutCenter + u) & outMask;
        outBuf[ow] += val * w;
        outWinBuf[ow] += w;
      }
      this.nextGrainOut += this.unvoicedHop;
    }
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const outCh = output[0];
    const len = outCh.length;
    const inCh = input && input.length > 0 ? input[0] : null;

    const targetPitch = parameters.pitchRatio[0];
    const targetFormant = parameters.formantRatio[0];
    const targetBreath = parameters.breathiness[0];
    const targetWarmth = parameters.warmth[0];

    const rMask = this.RING_MASK;
    const outMask = this.OUT_MASK;
    const decimMask = this.DECIM_MASK;
    const inBuf = this.inBuf;
    const lpBuf = this.lpBuf;
    const outBuf = this.outBuf;
    const outWinBuf = this.outWinBuf;

    for (let i = 0; i < len; i++) {
      const x = inCh ? inCh[i] : 0;

      // Smooth parameter changes to avoid clicks
      this.smoothPitch += (targetPitch - this.smoothPitch) * 0.006;
      this.smoothFormant += (targetFormant - this.smoothFormant) * 0.006;
      this.smoothBreath += (targetBreath - this.smoothBreath) * 0.004;
      this.smoothWarmth += (targetWarmth - this.smoothWarmth) * 0.004;

      // Store raw full-bandwidth sample
      inBuf[this.inWrite & rMask] = x;

      // High-frequency vs low-frequency energy tracker for consonant preservation
      const diffX = x - this.prevRaw;
      this.prevRaw = x;
      this.highSq += (diffX * diffX - this.highSq) * 0.01;
      this.lowSq += (x * x - this.lowSq) * 0.01;
      if (this.lowSq > 1e-7) {
        this.hfRatio = this.highSq / (this.lowSq * 2.2 + this.highSq);
      }

      // 2nd-order Butterworth LP (~950 Hz) for clean pitch/epoch tracking
      const lpY = this.b0 * x + this.b1 * this.lpX1 + this.b2 * this.lpX2
        - this.a1 * this.lpY1 - this.a2 * this.lpY2;
      this.lpX2 = this.lpX1; this.lpX1 = x;
      this.lpY2 = this.lpY1; this.lpY1 = lpY;
      lpBuf[this.inWrite & rMask] = lpY;

      // Decimate to ~12 kHz for fast YIN pitch detection
      this.decimAccum += lpY;
      this.decimCount++;
      if (this.decimCount >= this.decim) {
        this.decimBuf[this.decimWrite & decimMask] = this.decimAccum / this.decim;
        this.decimWrite++;
        this.decimAccum = 0;
        this.decimCount = 0;
      }

      this.inWrite++;

      // Periodically update pitch & voicing (~every 10 ms)
      this.yinCount++;
      if (this.yinCount >= this.yinHop) {
        this.yinCount = 0;
        this._runYinPitchDetector();
      }

      // Emit grains cleanly ahead of output cursor
      const isBypass =
        Math.abs(this.smoothPitch - 1.0) < 0.006 &&
        Math.abs(this.smoothFormant - 1.0) < 0.006 &&
        this.smoothBreath < 0.002;

      if (isBypass) {
        // Exact clean low-latency bypass
        while (this.nextGrainOut <= this.outCount + this.outLead) {
          this.nextGrainOut += this.unvoicedHop;
        }
        const rawDelayed = inBuf[(this.inWrite - this.baseDelay) & rMask];
        const oIdx = this.outCount & outMask;
        outBuf[oIdx] = 0;
        outWinBuf[oIdx] = 0;
        this.outCount++;
        outCh[i] = Number.isFinite(rawDelayed) ? Math.max(-1.4, Math.min(1.4, rawDelayed)) : 0;
        continue;
      }

      let safety = 0;
      while (this.nextGrainOut <= this.outCount + this.outLead && safety < 8) {
        this._placeGrain(this.smoothPitch, this.smoothFormant);
        safety++;
      }

      // Read normalized overlap-add sample (zero AM flutter!)
      const oIdx = this.outCount & outMask;
      const sumY = outBuf[oIdx];
      const sumW = outWinBuf[oIdx];
      outBuf[oIdx] = 0;
      outWinBuf[oIdx] = 0;
      this.outCount++;

      let y = sumW > 0.08 ? sumY / Math.max(sumW, 0.35) : sumY;

      // Subtle envelope-tracked vocal-tract breathiness (2.4..6.8 kHz air) for female/teen voices
      if (this.smoothBreath > 0.002 && this.isVoiced && this.envRms > 0.006) {
        const noise = this._rand() * 2 - 1;
        const br = this.brB0 * noise + this.brB2 * this.brX2
          - this.brA1 * this.brY1 - this.brA2 * this.brY2;
        this.brX2 = this.brX1; this.brX1 = noise;
        this.brY2 = this.brY1; this.brY1 = br;
        y += br * this.smoothBreath * Math.min(0.45, this.envRms * 1.4);
      }

      // Subtle glottal spectral tilt (warm chest >0 for male, airy lightness <0 for female)
      // Applied mainly on voiced speech so unvoiced consonants ("с", "ш") stay natural and never harsh
      if (Math.abs(this.smoothWarmth) > 0.02) {
        this.tiltState = this.tiltCoeff * this.tiltState + (1 - this.tiltCoeff) * y;
        const hpPart = y - this.hpStateX + 0.96 * this.hpStateY;
        this.hpStateX = y;
        this.hpStateY = hpPart;
        const vScale = this.isVoiced ? 1.0 : 0.15;
        if (this.smoothWarmth > 0) {
          y = y + this.tiltState * (this.smoothWarmth * 0.24 * vScale);
        } else {
          y = y + hpPart * (-this.smoothWarmth * 0.14 * vScale);
        }
      }

      // Full-bandwidth mean-abs loudness matching keeps /a/, /i/, /o/ and /s/ naturally balanced
      this.inAbsEnv += (Math.abs(x) - this.inAbsEnv) * 0.002;
      this.outEnvRms += (Math.abs(y) - this.outEnvRms) * 0.002;
      if (this.inAbsEnv > 0.008 && this.outEnvRms > 0.004) {
        const desired = Math.max(0.75, Math.min(1.55, this.inAbsEnv / this.outEnvRms));
        this.rmsGain += (desired - this.rmsGain) * 0.0015;
      } else {
        this.rmsGain += (1.0 - this.rmsGain) * 0.001;
      }
      y *= this.rmsGain;

      // Soft transparent safety limiter against rare transient peaks
      if (y > 1.0) y = 1.0 + Math.tanh(y - 1.0) * 0.35;
      else if (y < -1.0) y = -1.0 - Math.tanh(-y - 1.0) * 0.35;

      outCh[i] = Number.isFinite(y) ? y : 0;
    }

    for (let c = 1; c < output.length; c++) {
      output[c].set(outCh);
    }

    return true;
  }
}

registerProcessor('luna-natural-psola', LunaNaturalPsolaProcessor);
`;

const WORKLET_PROCESSOR_NAME = 'luna-natural-psola';
const loadedWorkletContexts = new WeakSet<AudioContext>();

export interface VoiceModProcessor {
  stream: MediaStream;
  analyser: AnalyserNode;
  audioContext: AudioContext | null;
  ready: Promise<void>;
  isRunning: () => boolean;
  ensureRunning: () => Promise<boolean>;
  update: (next: VoiceModSettings) => void;
  dispose: () => void;
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext ||
    null
  );
}

let sharedVoiceModCtx: AudioContext | null = null;

/**
 * Creates/resumes a persistent gesture-unlocked AudioContext so live calls and
 * Voice Mod work reliably on Android WebView and iOS Safari without outputting
 * silence from a suspended AudioContext.
 */
export function unlockVoiceModAudioContext(): AudioContext | null {
  const AudioCtx = getAudioContextCtor();
  if (!AudioCtx) return null;
  try {
    if (!sharedVoiceModCtx || sharedVoiceModCtx.state === 'closed') {
      try {
        sharedVoiceModCtx = new AudioCtx({latencyHint: 'interactive'});
      } catch {
        sharedVoiceModCtx = new AudioCtx();
      }
    }
    const ctx = sharedVoiceModCtx;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    // Kick audio hardware synchronously inside the user gesture
    try {
      const silent = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore unlock errors
    }
    return ctx;
  } catch {
    return null;
  }
}

export function getSharedVoiceModAudioContext(): AudioContext | null {
  if (sharedVoiceModCtx && sharedVoiceModCtx.state !== 'closed') {
    return sharedVoiceModCtx;
  }
  return null;
}

/**
 * Wraps a microphone MediaStream with a live Web Audio API Voice Mod graph.
 * Uses a real-time STFT phase vocoder / TD-PSOLA worklet with independent pitch
 * & vocal-tract formant shifting and safe fallback to a dual-grain DelayNode
 * shifter if needed.
 */
export function createVoiceModProcessor(
  sourceStream: MediaStream,
  target: VoiceModTarget,
  overrideSettings?: VoiceModSettings,
  options?: {sharedContext?: AudioContext | null}
): VoiceModProcessor {
  const AudioCtx = getAudioContextCtor();
  const initialSettings = overrideSettings ?? loadVoiceModSettings();

  if (!AudioCtx) {
    return {
      stream: sourceStream,
      analyser: {} as AnalyserNode,
      audioContext: null,
      ready: Promise.resolve(),
      isRunning: () => false,
      ensureRunning: async () => false,
      update: () => {},
      dispose: () => {},
    };
  }

  const externalCtx =
    options?.sharedContext && options.sharedContext.state !== 'closed'
      ? options.sharedContext
      : null;
  const ownsContext = !externalCtx;
  let ctx: AudioContext;
  if (externalCtx) {
    ctx = externalCtx;
  } else {
    try {
      ctx = new AudioCtx({latencyHint: 'interactive'});
    } catch {
      ctx = new AudioCtx();
    }
  }
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  // Use an audio-only MediaStream so camera/screen track changes in video calls
  // never disrupt the Web Audio microphone source node on Android/iOS WebView.
  const audioTracks = sourceStream.getAudioTracks();
  const audioOnlyStream = audioTracks.length > 0 ? new MediaStream([audioTracks[0]]) : sourceStream;
  const source = ctx.createMediaStreamSource(audioOnlyStream);
  const destination = ctx.createMediaStreamDestination();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 128;

  // Master dry/wet mix
  const dryGain = ctx.createGain();
  const wetGain = ctx.createGain();
  const outputComp = ctx.createDynamicsCompressor();
  outputComp.threshold.value = -16;
  outputComp.knee.value = 18;
  outputComp.ratio.value = 4.5;
  outputComp.attack.value = 0.004;
  outputComp.release.value = 0.14;

  const makeupGain = ctx.createGain();
  makeupGain.gain.value = 1.08;

  // Dry path
  source.connect(dryGain);
  dryGain.connect(outputComp);

  // Wet path -> formant vocoder -> gentle polish EQ -> de-esser -> waveshaper -> ring/trem -> echo -> wetGain
  const wetInput = ctx.createGain();
  source.connect(wetInput);

  const pitchOut = ctx.createGain();
  let pitchNodes: AudioNode[] = [];
  let pitchSources: AudioBufferSourceNode[] = [];
  let currentPitchKey = '';
  let vocoderNode: AudioWorkletNode | null = null;
  let vocoderGain: GainNode | null = null;
  let stretchNode: import('signalsmith-stretch').SignalsmithStretchNode | null = null;
  let stretchGain: GainNode | null = null;
  const preferSignalsmith = target === 'voice' || target === 'round' || target === 'test';
  const fallbackGain = ctx.createGain();
  fallbackGain.gain.value = 1;
  fallbackGain.connect(pitchOut);

  let latestSettings: VoiceModSettings = initialSettings;
  let disposed = false;

  const teardownFallbackPitch = () => {
    for (const src of pitchSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    for (const n of pitchNodes) {
      try {
        wetInput.disconnect(n);
      } catch {
        // ignore
      }
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
    pitchSources = [];
    pitchNodes = [];
    currentPitchKey = '';
  };

  const rebuildFallbackPitch = (semitones: number) => {
    if (vocoderNode || stretchNode) return;
    const key = Math.abs(semitones) < 0.12 ? 'bypass' : semitones.toFixed(1);
    if (key === currentPitchKey) return;
    teardownFallbackPitch();
    currentPitchKey = key;

    try {
      wetInput.disconnect(fallbackGain);
    } catch {
      // ignore
    }

    if (key === 'bypass') {
      wetInput.connect(fallbackGain);
      return;
    }

    const ratio = Math.pow(2, semitones / 12);
    const {delayBufA, delayBufB, fadeBufA, fadeBufB} = createPitchShiftBuffers(ctx, ratio, 0.036);

    const delayA = ctx.createDelay(0.5);
    const delayB = ctx.createDelay(0.5);
    delayA.delayTime.value = 0.002;
    delayB.delayTime.value = 0.002;

    const fadeA = ctx.createGain();
    const fadeB = ctx.createGain();
    fadeA.gain.value = 0;
    fadeB.gain.value = 0;

    const modDelayA = ctx.createBufferSource();
    modDelayA.buffer = delayBufA;
    modDelayA.loop = true;
    modDelayA.connect(delayA.delayTime);

    const modDelayB = ctx.createBufferSource();
    modDelayB.buffer = delayBufB;
    modDelayB.loop = true;
    modDelayB.connect(delayB.delayTime);

    const modFadeA = ctx.createBufferSource();
    modFadeA.buffer = fadeBufA;
    modFadeA.loop = true;
    modFadeA.connect(fadeA.gain);

    const modFadeB = ctx.createBufferSource();
    modFadeB.buffer = fadeBufB;
    modFadeB.loop = true;
    modFadeB.connect(fadeB.gain);

    wetInput.connect(delayA);
    wetInput.connect(delayB);
    delayA.connect(fadeA);
    delayB.connect(fadeB);
    fadeA.connect(fallbackGain);
    fadeB.connect(fallbackGain);

    const now = ctx.currentTime;
    modDelayA.start(now);
    modDelayB.start(now);
    modFadeA.start(now);
    modFadeB.start(now);

    pitchSources = [modDelayA, modDelayB, modFadeA, modFadeB];
    pitchNodes = [delayA, delayB, fadeA, fadeB];
  };

  const scheduleStretch = (
    node: import('signalsmith-stretch').SignalsmithStretchNode,
    semitones: number,
    formantShift: number,
    sourceVoice: VoiceModSourceVoice,
    now: number
  ) => {
    const cleanSemi = Math.abs(semitones) < 0.08 ? 0 : clamp(semitones, -12, 12);
    const formantSemi = formantShiftToSemitones(formantShift);
    void node
      .schedule({
        active: true,
        output: now,
        semitones: cleanSemi,
        formantSemitones: formantSemi,
        formantCompensation: false,
        formantBaseHz: sourceVoice === 'female' ? 215 : 120,
        tonalityHz: 8000,
      })
      .catch(() => {});
  };

  const setPitchAndFormant = (
    semitones: number,
    formantShift: number,
    breathiness: number,
    warmth: number,
    now: number
  ) => {
    if (stretchNode) {
      scheduleStretch(stretchNode, semitones, formantShift, latestSettings.sourceVoice, now);
      return;
    }
    const pitchRatio =
      Math.abs(semitones) < 0.08 ? 1.0 : Math.pow(2, clamp(semitones, -12, 12) / 12);
    const formantRatio = formantShiftToRatio(formantShift);
    if (vocoderNode) {
      const pParam = vocoderNode.parameters.get('pitchRatio');
      if (pParam) {
        pParam.setTargetAtTime(clamp(pitchRatio, 0.45, 2.35), now, 0.02);
      }
      const fParam = vocoderNode.parameters.get('formantRatio');
      if (fParam) {
        fParam.setTargetAtTime(clamp(formantRatio, 0.65, 1.55), now, 0.02);
      }
      const bParam = vocoderNode.parameters.get('breathiness');
      if (bParam) {
        bParam.setTargetAtTime(clamp(breathiness, 0, 0.35), now, 0.03);
      }
      const wParam = vocoderNode.parameters.get('warmth');
      if (wParam) {
        wParam.setTargetAtTime(clamp(warmth, -1, 1), now, 0.03);
      }
      return;
    }
    rebuildFallbackPitch(semitones);
  };

  // Gentle post-vocoder EQ & de-esser
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 60;
  highpass.Q.value = 0.707;

  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 18000;
  lowpass.Q.value = 0.707;

  const lowShelf = ctx.createBiquadFilter();
  lowShelf.type = 'lowshelf';
  lowShelf.frequency.value = 210;
  lowShelf.gain.value = 0;

  const highShelf = ctx.createBiquadFilter();
  highShelf.type = 'highshelf';
  highShelf.frequency.value = 3400;
  highShelf.gain.value = 0;

  // Preset-specific gentle vocal polish bands (up to 4)
  const formantFilters: BiquadFilterNode[] = Array.from({length: 4}, () => {
    const f = ctx.createBiquadFilter();
    f.type = 'peaking';
    f.frequency.value = 1000;
    f.Q.value = 1.2;
    f.gain.value = 0;
    return f;
  });

  // Gentle de-esser notch for female / teen presets
  const deEsser = ctx.createBiquadFilter();
  deEsser.type = 'peaking';
  deEsser.frequency.value = 7200;
  deEsser.Q.value = 2.0;
  deEsser.gain.value = 0;

  // Waveshaper distortion (cached curve, bypassed at 0)
  const shaper = ctx.createWaveShaper();
  shaper.oversample = '2x';
  let currentDrive = -1;
  const setDrive = (drive: number) => {
    const d = Math.max(0, drive);
    if (Math.abs(d - currentDrive) < 0.005) return;
    currentDrive = d;
    shaper.curve = createDistortionCurve(d);
  };
  setDrive(0);

  // Ring modulator (robot / monster / alien only)
  const ringCarrier = ctx.createOscillator();
  ringCarrier.type = 'sine';
  ringCarrier.frequency.value = 55;
  const ringDepthGain = ctx.createGain();
  ringDepthGain.gain.value = 0;
  const ringNode = ctx.createGain();
  ringNode.gain.value = 1;
  ringCarrier.connect(ringDepthGain);
  ringDepthGain.connect(ringNode.gain);
  ringCarrier.start();

  // Tremolo (alien vibrato only)
  const tremOsc = ctx.createOscillator();
  tremOsc.type = 'sine';
  tremOsc.frequency.value = 6;
  const tremDepthGain = ctx.createGain();
  tremDepthGain.gain.value = 0;
  const tremNode = ctx.createGain();
  tremNode.gain.value = 1;
  tremOsc.connect(tremDepthGain);
  tremDepthGain.connect(tremNode.gain);
  tremOsc.start();

  // Echo feedback loop
  const echoDelay = ctx.createDelay(1.0);
  echoDelay.delayTime.value = 0.24;
  const echoFilter = ctx.createBiquadFilter();
  echoFilter.type = 'lowpass';
  echoFilter.frequency.value = 2400;
  const echoFeedback = ctx.createGain();
  echoFeedback.gain.value = 0;
  const echoSend = ctx.createGain();
  echoSend.gain.value = 0;

  // Connect wet chain
  pitchOut.connect(highpass);
  highpass.connect(lowpass);
  lowpass.connect(lowShelf);
  lowShelf.connect(highShelf);
  let tail: AudioNode = highShelf;
  for (const ff of formantFilters) {
    tail.connect(ff);
    tail = ff;
  }
  tail.connect(deEsser);
  deEsser.connect(shaper);
  shaper.connect(ringNode);
  ringNode.connect(tremNode);
  tremNode.connect(wetGain);

  // Echo branch
  tremNode.connect(echoSend);
  echoSend.connect(echoDelay);
  echoDelay.connect(echoFilter);
  echoFilter.connect(echoFeedback);
  echoFeedback.connect(echoDelay);
  echoFilter.connect(wetGain);

  wetGain.connect(outputComp);
  outputComp.connect(makeupGain);
  makeupGain.connect(analyser);
  analyser.connect(destination);

  const resetAllEffects = (now: number) => {
    highpass.frequency.setTargetAtTime(45, now, 0.025);
    lowpass.frequency.setTargetAtTime(19000, now, 0.025);
    lowShelf.gain.setTargetAtTime(0, now, 0.025);
    highShelf.gain.setTargetAtTime(0, now, 0.025);
    for (const ff of formantFilters) {
      ff.gain.setTargetAtTime(0, now, 0.025);
    }
    deEsser.gain.setTargetAtTime(0, now, 0.025);
    setDrive(0);
    ringNode.gain.setTargetAtTime(1, now, 0.02);
    ringDepthGain.gain.setTargetAtTime(0, now, 0.02);
    tremNode.gain.setTargetAtTime(1, now, 0.02);
    tremDepthGain.gain.setTargetAtTime(0, now, 0.02);
    echoSend.gain.setTargetAtTime(0, now, 0.02);
    echoFeedback.gain.setTargetAtTime(0, now, 0.02);
    makeupGain.gain.setTargetAtTime(1.0, now, 0.025);
  };

  const applySettings = (next: VoiceModSettings) => {
    latestSettings = next;
    const now = ctx.currentTime;
    const active = isVoiceModActiveFor(target, next);
    if (!active) {
      dryGain.gain.setTargetAtTime(1, now, 0.02);
      wetGain.gain.setTargetAtTime(0, now, 0.02);
      setPitchAndFormant(0, 0, 0, 0, now);
      resetAllEffects(now);
      return;
    }

    const preset = getVoiceModPreset(next.preset);
    const wet = clamp(next.mix / 100, 0, 1);
    const dry = 1 - wet;

    dryGain.gain.setTargetAtTime(dry, now, 0.02);
    wetGain.gain.setTargetAtTime(wet, now, 0.02);

    setPitchAndFormant(
      next.pitchSemitones,
      next.formantShift,
      preset.breathiness ?? 0,
      preset.warmth ?? 0,
      now
    );

    // Base EQ / Bandpass
    highpass.frequency.setTargetAtTime(preset.bandpass?.low ?? 55, now, 0.03);
    lowpass.frequency.setTargetAtTime(preset.bandpass?.high ?? 18000, now, 0.03);
    lowShelf.gain.setTargetAtTime(preset.lowShelfDb, now, 0.03);
    highShelf.gain.setTargetAtTime(preset.highShelfDb, now, 0.03);

    // Preset gentle vocal polish bands
    for (let i = 0; i < formantFilters.length; i++) {
      const band = preset.formantBands[i];
      const ff = formantFilters[i];
      if (band) {
        ff.frequency.setTargetAtTime(band.freq, now, 0.03);
        ff.Q.setTargetAtTime(band.q, now, 0.03);
        ff.gain.setTargetAtTime(band.gain, now, 0.03);
      } else {
        ff.gain.setTargetAtTime(0, now, 0.03);
      }
    }

    // Gentle de-esser for natural female / teen voices
    if (preset.deEsser) {
      deEsser.frequency.setTargetAtTime(preset.deEsser.freq, now, 0.03);
      deEsser.Q.setTargetAtTime(preset.deEsser.q, now, 0.03);
      deEsser.gain.setTargetAtTime(preset.deEsser.gain, now, 0.03);
    } else {
      deEsser.gain.setTargetAtTime(0, now, 0.03);
    }

    setDrive(preset.drive);

    if (preset.ringHz > 0 && preset.ringDepth > 0) {
      ringCarrier.frequency.setTargetAtTime(preset.ringHz, now, 0.02);
      ringNode.gain.setTargetAtTime(1 - preset.ringDepth * 0.5, now, 0.02);
      ringDepthGain.gain.setTargetAtTime(preset.ringDepth * 0.5, now, 0.02);
    } else {
      ringNode.gain.setTargetAtTime(1, now, 0.02);
      ringDepthGain.gain.setTargetAtTime(0, now, 0.02);
    }

    if (preset.tremoloHz > 0 && preset.tremoloDepth > 0) {
      tremOsc.frequency.setTargetAtTime(preset.tremoloHz, now, 0.02);
      tremNode.gain.setTargetAtTime(1 - preset.tremoloDepth * 0.5, now, 0.02);
      tremDepthGain.gain.setTargetAtTime(preset.tremoloDepth * 0.5, now, 0.02);
    } else {
      tremNode.gain.setTargetAtTime(1, now, 0.02);
      tremDepthGain.gain.setTargetAtTime(0, now, 0.02);
    }

    const echoNorm = clamp(next.echoAmount / 100, 0, 1);
    echoDelay.delayTime.setTargetAtTime(
      next.preset === 'monster' ? 0.14 : next.preset === 'alien' ? 0.19 : 0.25,
      now,
      0.04
    );
    echoSend.gain.setTargetAtTime(echoNorm * 0.55, now, 0.03);
    echoFeedback.gain.setTargetAtTime(echoNorm * 0.52, now, 0.03);

    makeupGain.gain.setTargetAtTime(preset.makeupGain || 1.0, now, 0.03);
  };

  applySettings(initialSettings);

  // Initialize Signalsmith Stretch (WASM) for voice messages, round videos & test;
  // automatically falls back to TD-PSOLA AudioWorklet (also used directly in live calls).
  const ready: Promise<void> =
    typeof AudioWorkletNode !== 'undefined' &&
    ctx.audioWorklet &&
    typeof ctx.audioWorklet.addModule === 'function'
      ? (async () => {
          if (preferSignalsmith) {
            try {
              const mod = await import('signalsmith-stretch');
              const createStretch = mod.default;
              if (disposed || typeof createStretch !== 'function') return;

              const node = await createStretch(ctx, {
                numberOfInputs: 1,
                numberOfOutputs: 1,
                outputChannelCount: [1],
              });
              if (disposed) {
                try {
                  await node.stop();
                } catch {
                  // ignore
                }
                return;
              }

              await node.configure({
                preset: 'default',
                splitComputation: true,
              });
              if (disposed) return;

              const gain = ctx.createGain();
              gain.gain.value = 0;

              wetInput.connect(node);
              node.connect(gain);
              gain.connect(pitchOut);

              stretchNode = node;
              stretchGain = gain;

              const now = ctx.currentTime;
              const active = isVoiceModActiveFor(target, latestSettings);
              scheduleStretch(
                node,
                active ? latestSettings.pitchSemitones : 0,
                active ? latestSettings.formantShift : 0,
                latestSettings.sourceVoice,
                now
              );

              // Smooth crossfade to Signalsmith Stretch WASM output
              gain.gain.setValueAtTime(0, now);
              gain.gain.setTargetAtTime(1, now, 0.015);
              fallbackGain.gain.setTargetAtTime(0, now, 0.015);

              window.setTimeout(() => {
                if (disposed) return;
                teardownFallbackPitch();
                try {
                  wetInput.disconnect(fallbackGain);
                } catch {
                  // ignore
                }
              }, 140);
              return;
            } catch {
              // Fall through cleanly to TD-PSOLA worklet
            }
          }

          let workletBlobUrl: string | null = null;
          try {
            if (!loadedWorkletContexts.has(ctx)) {
              const blob = new Blob([PSOLA_VOCODER_WORKLET_CODE], {
                type: 'application/javascript',
              });
              workletBlobUrl = URL.createObjectURL(blob);
              await ctx.audioWorklet.addModule(workletBlobUrl);
              loadedWorkletContexts.add(ctx);
              URL.revokeObjectURL(workletBlobUrl);
              workletBlobUrl = null;
            }
            if (disposed) return;

            const node = new AudioWorkletNode(ctx, WORKLET_PROCESSOR_NAME, {
              numberOfInputs: 1,
              numberOfOutputs: 1,
              outputChannelCount: [1],
            });
            const gain = ctx.createGain();
            gain.gain.value = 0;

            wetInput.connect(node);
            node.connect(gain);
            gain.connect(pitchOut);

            vocoderNode = node;
            vocoderGain = gain;

            const now = ctx.currentTime;
            const active = isVoiceModActiveFor(target, latestSettings);
            const preset = getVoiceModPreset(latestSettings.preset);
            const pitchRatio =
              !active || Math.abs(latestSettings.pitchSemitones) < 0.08
                ? 1.0
                : Math.pow(2, clamp(latestSettings.pitchSemitones, -12, 12) / 12);
            const formantRatio = active ? formantShiftToRatio(latestSettings.formantShift) : 1.0;

            const pParam = node.parameters.get('pitchRatio');
            if (pParam) pParam.setValueAtTime(clamp(pitchRatio, 0.45, 2.35), now);
            const fParam = node.parameters.get('formantRatio');
            if (fParam) fParam.setValueAtTime(clamp(formantRatio, 0.65, 1.55), now);
            const bParam = node.parameters.get('breathiness');
            if (bParam) bParam.setValueAtTime(active ? clamp(preset.breathiness ?? 0, 0, 0.35) : 0, now);
            const wParam = node.parameters.get('warmth');
            if (wParam) wParam.setValueAtTime(active ? clamp(preset.warmth ?? 0, -1, 1) : 0, now);

            // Switch immediately to the natural TD-PSOLA processor (fast smooth crossfade)
            gain.gain.setValueAtTime(0, now);
            gain.gain.setTargetAtTime(1, now, 0.015);
            fallbackGain.gain.setTargetAtTime(0, now, 0.015);

            const scheduleFallbackCleanup = () => {
              window.setTimeout(() => {
                if (disposed) return;
                if (ctx.state !== 'running') {
                  scheduleFallbackCleanup();
                  return;
                }
                teardownFallbackPitch();
                try {
                  wetInput.disconnect(fallbackGain);
                } catch {
                  // ignore
                }
              }, 160);
            };
            scheduleFallbackCleanup();
          } catch {
            if (workletBlobUrl) {
              URL.revokeObjectURL(workletBlobUrl);
            }
          }
        })()
      : Promise.resolve();

  const ensureRunning = async (): Promise<boolean> => {
    if (disposed) return false;
    if (ctx.state === 'running') return true;
    if (ctx.state === 'suspended') {
      try {
        await Promise.race([
          ctx.resume(),
          new Promise<void>((resolve) => window.setTimeout(resolve, 450)),
        ]);
      } catch {
        // ignore resume errors
      }
    }
    return (ctx.state as AudioContextState) === 'running';
  };

  return {
    stream: destination.stream,
    analyser,
    audioContext: ctx,
    ready,
    isRunning: () => !disposed && ctx.state === 'running',
    ensureRunning,
    update: (next: VoiceModSettings) => {
      if (disposed) return;
      applySettings(next);
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      teardownFallbackPitch();
      try {
        void stretchNode?.stop().catch(() => {});
      } catch {
        // ignore
      }
      try {
        ringCarrier.stop();
        tremOsc.stop();
      } catch {
        // ignore
      }
      const allNodes: (AudioNode | null)[] = [
        source,
        dryGain,
        wetInput,
        stretchNode,
        stretchGain,
        vocoderNode,
        vocoderGain,
        fallbackGain,
        pitchOut,
        highpass,
        lowpass,
        lowShelf,
        highShelf,
        ...formantFilters,
        deEsser,
        shaper,
        ringCarrier,
        ringDepthGain,
        ringNode,
        tremOsc,
        tremDepthGain,
        tremNode,
        echoDelay,
        echoFilter,
        echoFeedback,
        echoSend,
        wetGain,
        outputComp,
        makeupGain,
        analyser,
        destination,
      ];
      for (const n of allNodes) {
        if (!n) continue;
        try {
          n.disconnect();
        } catch {
          // ignore
        }
      }
      if (ownsContext) {
        ctx.close().catch(() => {});
      }
    },
  };
}
