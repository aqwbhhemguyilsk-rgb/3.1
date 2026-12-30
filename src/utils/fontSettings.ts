export type ClientFontFamily = 'default' | 'pixel' | 'handwritten';

export interface FontPresetMeta {
  id: ClientFontFamily;
  title: string;
  subtitle: string;
  sampleText: string;
  cssFamily: string;
  previewFontSize?: string;
  previewLineHeight?: string;
}

export const CLIENT_FONT_STORAGE_KEY = 'client_font_family';

export const HANDWRITTEN_FONT_SCALE = 1.42;

export const FONT_PRESETS: FontPresetMeta[] = [
  {
    id: 'default',
    title: 'Стандартный',
    subtitle: 'Исходный системный шрифт клиента',
    sampleText: 'Привет! Как дела? Luna 20:30',
    cssFamily: '"Inter", "Plus Jakarta Sans", -apple-system, "Roboto", system-ui, sans-serif',
    previewLineHeight: '1.35',
  },
  {
    id: 'pixel',
    title: 'Пиксельный (Minecraft)',
    subtitle: 'Чёткий пиксельный шрифт с кириллицей',
    sampleText: 'Привет! Как дела? Level Up 100%',
    cssFamily: '"Pixelify Sans Fix", "Pixelify Sans", "JetBrains Mono", monospace',
    previewFontSize: '14px',
    previewLineHeight: '1.4',
  },
  {
    id: 'handwritten',
    title: 'Рукописный',
    subtitle: 'Крупный рукописный шрифт для комфортного чтения',
    sampleText: 'Привет! Как дела? Увидимся вечером',
    cssFamily: '"Caveat", cursive',
    previewFontSize: '1.42em',
    previewLineHeight: '1.22',
  },
];

export function loadClientFont(): ClientFontFamily {
  if (typeof window === 'undefined') return 'default';
  try {
    const raw = window.localStorage.getItem(CLIENT_FONT_STORAGE_KEY);
    if (raw === 'pixel' || raw === 'handwritten' || raw === 'default') {
      return raw;
    }
  } catch {
    // ignore storage access errors
  }
  return 'default';
}

export function applyClientFont(font: ClientFontFamily): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-font', font);
}

export function saveClientFont(font: ClientFontFamily): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CLIENT_FONT_STORAGE_KEY, font);
    } catch {
      // ignore storage errors
    }
  }
  applyClientFont(font);
}

export function getFontPresetMeta(font: ClientFontFamily): FontPresetMeta {
  return FONT_PRESETS.find((p) => p.id === font) ?? FONT_PRESETS[0];
}

export const CLIENT_FONT_SIZE_STORAGE_KEY = 'client_font_size';
export const DEFAULT_CHAT_FONT_SIZE = 14;
export const MIN_CHAT_FONT_SIZE = 12;
export const MAX_CHAT_FONT_SIZE = 22;

export function clampChatFontSize(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CHAT_FONT_SIZE;
  return Math.max(MIN_CHAT_FONT_SIZE, Math.min(MAX_CHAT_FONT_SIZE, Math.round(value)));
}

export function loadClientFontSize(): number {
  if (typeof window === 'undefined') return DEFAULT_CHAT_FONT_SIZE;
  try {
    const raw = window.localStorage.getItem(CLIENT_FONT_SIZE_STORAGE_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) {
        return clampChatFontSize(parsed);
      }
    }
  } catch {
    // ignore storage access errors
  }
  return DEFAULT_CHAT_FONT_SIZE;
}

export function applyClientFontSize(size: number): void {
  if (typeof document === 'undefined') return;
  const clamped = clampChatFontSize(size);
  document.documentElement.style.setProperty('--luna-msg-font-size', `${clamped}px`);
}

export function saveClientFontSize(size: number): number {
  const clamped = clampChatFontSize(size);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CLIENT_FONT_SIZE_STORAGE_KEY, String(clamped));
    } catch {
      // ignore storage errors
    }
  }
  applyClientFontSize(clamped);
  return clamped;
}
