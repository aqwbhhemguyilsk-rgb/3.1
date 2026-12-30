export type AccentColorId =
  | 'default'
  | 'white'
  | 'violet'
  | 'pink'
  | 'emerald'
  | 'amber'
  | 'red';

export type AvatarShape = 'circle' | 'squircle' | 'square';
export type DensityPreset = 'compact' | 'normal' | 'spacious';
export type LineSpacingPreset = 'tight' | 'normal' | 'relaxed';

export interface ClientCustomization {
  accentColor: AccentColorId;
  bubbleRadius: number; // 4..26 px
  bubbleMaxWidth: number; // 68..94 %
  bubbleTail: boolean;
  messageDensity: DensityPreset;
  lineSpacing: LineSpacingPreset;
  avatarShape: AvatarShape;
  showOnlineDots: boolean;
  chatListDensity: DensityPreset;
  showChatDividers: boolean;
  showStories: boolean;
  glassBlurScale: number; // 0..150 %
  chatBgDim: number; // 0..75 %
  reduceAnimations: boolean;
  sendOnEnter: boolean;
  hapticsEnabled: boolean;
}

export interface AccentColorMeta {
  id: AccentColorId;
  label: string;
  hex: string;
  strongHex: string;
  rgb: string;
  swatchClass: string;
}

export const ACCENT_COLORS: AccentColorMeta[] = [
  {
    id: 'default',
    label: 'Голубой',
    hex: '#38bdf8',
    strongHex: '#0284c7',
    rgb: '56, 189, 248',
    swatchClass: 'bg-[#38bdf8]',
  },
  {
    id: 'white',
    label: 'Серебро',
    hex: '#e5e7eb',
    strongHex: '#9ca3af',
    rgb: '229, 231, 235',
    swatchClass: 'bg-[#e5e7eb]',
  },
  {
    id: 'violet',
    label: 'Фиолетовый',
    hex: '#a78bfa',
    strongHex: '#7c3aed',
    rgb: '167, 139, 250',
    swatchClass: 'bg-[#a78bfa]',
  },
  {
    id: 'pink',
    label: 'Розовый',
    hex: '#f472b6',
    strongHex: '#db2777',
    rgb: '244, 114, 182',
    swatchClass: 'bg-[#f472b6]',
  },
  {
    id: 'emerald',
    label: 'Зелёный',
    hex: '#34d399',
    strongHex: '#059669',
    rgb: '52, 211, 153',
    swatchClass: 'bg-[#34d399]',
  },
  {
    id: 'amber',
    label: 'Янтарный',
    hex: '#fbbf24',
    strongHex: '#d97706',
    rgb: '251, 191, 36',
    swatchClass: 'bg-[#fbbf24]',
  },
  {
    id: 'red',
    label: 'Коралловый',
    hex: '#fb7185',
    strongHex: '#e11d48',
    rgb: '251, 113, 133',
    swatchClass: 'bg-[#fb7185]',
  },
];

export const DEFAULT_CUSTOMIZATION: ClientCustomization = {
  accentColor: 'default',
  bubbleRadius: 16,
  bubbleMaxWidth: 85,
  bubbleTail: true,
  messageDensity: 'normal',
  lineSpacing: 'normal',
  avatarShape: 'circle',
  showOnlineDots: true,
  chatListDensity: 'normal',
  showChatDividers: false,
  showStories: true,
  glassBlurScale: 100,
  chatBgDim: 0,
  reduceAnimations: false,
  sendOnEnter: true,
  hapticsEnabled: true,
};

const STORAGE_KEY = 'luna_client_customization_v1';
const listeners = new Set<(c: ClientCustomization) => void>();
let currentCache: ClientCustomization | null = null;

function clamp(n: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function sanitize(raw: Partial<ClientCustomization> | null | undefined): ClientCustomization {
  const src = raw && typeof raw === 'object' ? raw : {};
  const validAccents = new Set<AccentColorId>(ACCENT_COLORS.map((a) => a.id));
  const validShapes = new Set<AvatarShape>(['circle', 'squircle', 'square']);
  const validDensities = new Set<DensityPreset>(['compact', 'normal', 'spacious']);
  const validLines = new Set<LineSpacingPreset>(['tight', 'normal', 'relaxed']);

  return {
    accentColor: validAccents.has(src.accentColor as AccentColorId)
      ? (src.accentColor as AccentColorId)
      : DEFAULT_CUSTOMIZATION.accentColor,
    bubbleRadius: clamp(
      Number(src.bubbleRadius),
      4,
      26,
      DEFAULT_CUSTOMIZATION.bubbleRadius
    ),
    bubbleMaxWidth: clamp(
      Number(src.bubbleMaxWidth),
      68,
      94,
      DEFAULT_CUSTOMIZATION.bubbleMaxWidth
    ),
    bubbleTail:
      typeof src.bubbleTail === 'boolean'
        ? src.bubbleTail
        : DEFAULT_CUSTOMIZATION.bubbleTail,
    messageDensity: validDensities.has(src.messageDensity as DensityPreset)
      ? (src.messageDensity as DensityPreset)
      : DEFAULT_CUSTOMIZATION.messageDensity,
    lineSpacing: validLines.has(src.lineSpacing as LineSpacingPreset)
      ? (src.lineSpacing as LineSpacingPreset)
      : DEFAULT_CUSTOMIZATION.lineSpacing,
    avatarShape: validShapes.has(src.avatarShape as AvatarShape)
      ? (src.avatarShape as AvatarShape)
      : DEFAULT_CUSTOMIZATION.avatarShape,
    showOnlineDots:
      typeof src.showOnlineDots === 'boolean'
        ? src.showOnlineDots
        : DEFAULT_CUSTOMIZATION.showOnlineDots,
    chatListDensity: validDensities.has(src.chatListDensity as DensityPreset)
      ? (src.chatListDensity as DensityPreset)
      : DEFAULT_CUSTOMIZATION.chatListDensity,
    showChatDividers:
      typeof src.showChatDividers === 'boolean'
        ? src.showChatDividers
        : DEFAULT_CUSTOMIZATION.showChatDividers,
    showStories:
      typeof src.showStories === 'boolean'
        ? src.showStories
        : DEFAULT_CUSTOMIZATION.showStories,
    glassBlurScale: clamp(
      Number(src.glassBlurScale),
      0,
      150,
      DEFAULT_CUSTOMIZATION.glassBlurScale
    ),
    chatBgDim: clamp(Number(src.chatBgDim), 0, 75, DEFAULT_CUSTOMIZATION.chatBgDim),
    reduceAnimations:
      typeof src.reduceAnimations === 'boolean'
        ? src.reduceAnimations
        : DEFAULT_CUSTOMIZATION.reduceAnimations,
    sendOnEnter:
      typeof src.sendOnEnter === 'boolean'
        ? src.sendOnEnter
        : DEFAULT_CUSTOMIZATION.sendOnEnter,
    hapticsEnabled:
      typeof src.hapticsEnabled === 'boolean'
        ? src.hapticsEnabled
        : DEFAULT_CUSTOMIZATION.hapticsEnabled,
  };
}

export function getAccentMeta(id: AccentColorId): AccentColorMeta {
  return ACCENT_COLORS.find((a) => a.id === id) ?? ACCENT_COLORS[0];
}

export function loadClientCustomization(): ClientCustomization {
  if (currentCache) return currentCache;
  if (typeof window === 'undefined') return DEFAULT_CUSTOMIZATION;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      currentCache = sanitize(JSON.parse(raw) as Partial<ClientCustomization>);
      return currentCache;
    }
  } catch {
    // ignore corrupt storage
  }
  currentCache = {...DEFAULT_CUSTOMIZATION};
  return currentCache;
}

export function applyClientCustomization(cfg: ClientCustomization): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const accent = getAccentMeta(cfg.accentColor);

  root.dataset.accent = cfg.accentColor;
  root.dataset.msgDensity = cfg.messageDensity;
  root.dataset.chatDensity = cfg.chatListDensity;
  root.dataset.avatarShape = cfg.avatarShape;
  root.dataset.bubbleTail = cfg.bubbleTail ? 'on' : 'off';
  root.dataset.onlineDots = cfg.showOnlineDots ? 'on' : 'off';
  root.dataset.chatDividers = cfg.showChatDividers ? 'on' : 'off';
  root.dataset.hideStories = cfg.showStories ? 'off' : 'on';
  root.dataset.reduceMotion = cfg.reduceAnimations ? 'on' : 'off';

  root.style.setProperty('--luna-accent', accent.hex);
  root.style.setProperty('--luna-accent-strong', accent.strongHex);
  root.style.setProperty('--luna-accent-rgb', accent.rgb);
  root.style.setProperty('--luna-bubble-radius', `${cfg.bubbleRadius}px`);
  root.style.setProperty('--luna-bubble-max-w', `${cfg.bubbleMaxWidth}%`);

  const lineHeight =
    cfg.lineSpacing === 'tight' ? '1.3' : cfg.lineSpacing === 'relaxed' ? '1.72' : '1.5';
  root.style.setProperty('--luna-msg-line-height', lineHeight);

  const avatarRadius =
    cfg.avatarShape === 'circle'
      ? '9999px'
      : cfg.avatarShape === 'squircle'
        ? '28%'
        : '9px';
  root.style.setProperty('--luna-avatar-radius', avatarRadius);

  const blurPx = Math.round((20 * cfg.glassBlurScale) / 100);
  root.style.setProperty('--luna-glass-blur', `${blurPx}px`);
  root.style.setProperty('--luna-chat-extra-dim', String(cfg.chatBgDim / 100));
}

export function saveClientCustomization(
  patch: Partial<ClientCustomization>
): ClientCustomization {
  const next = sanitize({...loadClientCustomization(), ...patch});
  currentCache = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }
  applyClientCustomization(next);
  for (const fn of listeners) {
    try {
      fn(next);
    } catch {
      // ignore listener errors
    }
  }
  return next;
}

export function resetClientCustomization(): ClientCustomization {
  return saveClientCustomization(DEFAULT_CUSTOMIZATION);
}

export function subscribeClientCustomization(
  listener: (cfg: ClientCustomization) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isHapticsEnabled(): boolean {
  return loadClientCustomization().hapticsEnabled;
}

export function isSendOnEnterEnabled(): boolean {
  return loadClientCustomization().sendOnEnter;
}
