import {useEffect, useState} from 'react';

export interface ChatAppearanceConfig {
  bgPreset: string;
  customBgDataUrl?: string;
  bgBlur: number; // 0..24 px
  bgDim: number; // 0..85 %
  outBubblePreset: string;
  inBubblePreset: string;
}

export const DEFAULT_CHAT_APPEARANCE: ChatAppearanceConfig = {
  bgPreset: 'default',
  customBgDataUrl: undefined,
  bgBlur: 8,
  bgDim: 38,
  outBubblePreset: 'default',
  inBubblePreset: 'default',
};

export interface ChatBgPreset {
  id: string;
  label: string;
  previewClass: string;
  layerClass: string;
}

export const CHAT_BG_PRESETS: readonly ChatBgPreset[] = [
  {
    id: 'default',
    label: 'Стандарт',
    previewClass: 'bg-gradient-to-b from-[#0e1116] to-[#080a0d]',
    layerClass: '',
  },
  {
    id: 'obsidian',
    label: 'Обсидиан',
    previewClass: 'bg-gradient-to-br from-[#020203] via-[#09090d] to-[#111116]',
    layerClass: 'bg-gradient-to-br from-[#020203] via-[#09090d] to-[#111116]',
  },
  {
    id: 'ocean',
    label: 'Океан',
    previewClass: 'bg-gradient-to-br from-[#020b18] via-[#072038] to-[#0a324d]',
    layerClass: 'bg-gradient-to-br from-[#020b18] via-[#072038] to-[#0a324d]',
  },
  {
    id: 'emerald',
    label: 'Изумруд',
    previewClass: 'bg-gradient-to-br from-[#02120e] via-[#062a22] to-[#0a3c2f]',
    layerClass: 'bg-gradient-to-br from-[#02120e] via-[#062a22] to-[#0a3c2f]',
  },
  {
    id: 'aurora',
    label: 'Сияние',
    previewClass: 'bg-gradient-to-br from-[#071120] via-[#0d2738] to-[#142c28]',
    layerClass: 'bg-gradient-to-br from-[#071120] via-[#0d2738] to-[#142c28]',
  },
  {
    id: 'violet',
    label: 'Аметист',
    previewClass: 'bg-gradient-to-br from-[#0f0618] via-[#211033] to-[#121633]',
    layerClass: 'bg-gradient-to-br from-[#0f0618] via-[#211033] to-[#121633]',
  },
  {
    id: 'crimson',
    label: 'Бордо',
    previewClass: 'bg-gradient-to-br from-[#160508] via-[#2b0c15] to-[#120612]',
    layerClass: 'bg-gradient-to-br from-[#160508] via-[#2b0c15] to-[#120612]',
  },
  {
    id: 'amber',
    label: 'Янтарь',
    previewClass: 'bg-gradient-to-br from-[#140c04] via-[#2b1a09] to-[#17120c]',
    layerClass: 'bg-gradient-to-br from-[#140c04] via-[#2b1a09] to-[#17120c]',
  },
  {
    id: 'rose',
    label: 'Закат',
    previewClass: 'bg-gradient-to-br from-[#180713] via-[#341126] to-[#1f1331]',
    layerClass: 'bg-gradient-to-br from-[#180713] via-[#341126] to-[#1f1331]',
  },
  {
    id: 'slate',
    label: 'Графит',
    previewClass: 'bg-gradient-to-br from-[#0e1116] via-[#1c232d] to-[#0f141c]',
    layerClass: 'bg-gradient-to-br from-[#0e1116] via-[#1c232d] to-[#0f141c]',
  },
];

export interface BubbleColorPreset {
  id: string;
  label: string;
  swatchClass: string;
  bubbleClass: string;
}

export const OUT_BUBBLE_PRESETS: readonly BubbleColorPreset[] = [
  {
    id: 'default',
    label: 'Стандарт',
    swatchClass: 'bg-zinc-600/80 border-white/25',
    bubbleClass: '',
  },
  {
    id: 'sky',
    label: 'Океан',
    swatchClass: 'bg-sky-500/55 border-sky-300/60',
    bubbleClass:
      '!border-sky-300/35 !bg-gradient-to-br !from-sky-500/42 !to-blue-600/35 !text-sky-50 backdrop-blur-xl shadow-[0_6px_20px_rgba(14,165,233,0.18),inset_0_1px_0_rgba(255,255,255,0.28)]',
  },
  {
    id: 'emerald',
    label: 'Изумруд',
    swatchClass: 'bg-emerald-500/55 border-emerald-300/60',
    bubbleClass:
      '!border-emerald-300/35 !bg-gradient-to-br !from-emerald-500/42 !to-teal-600/35 !text-emerald-50 backdrop-blur-xl shadow-[0_6px_20px_rgba(16,185,129,0.18),inset_0_1px_0_rgba(255,255,255,0.28)]',
  },
  {
    id: 'violet',
    label: 'Аметист',
    swatchClass: 'bg-violet-500/55 border-violet-300/60',
    bubbleClass:
      '!border-violet-300/35 !bg-gradient-to-br !from-violet-500/42 !to-purple-600/35 !text-violet-50 backdrop-blur-xl shadow-[0_6px_20px_rgba(139,92,246,0.2),inset_0_1px_0_rgba(255,255,255,0.28)]',
  },
  {
    id: 'rose',
    label: 'Рубин',
    swatchClass: 'bg-rose-500/55 border-rose-300/60',
    bubbleClass:
      '!border-rose-300/35 !bg-gradient-to-br !from-rose-500/42 !to-pink-600/35 !text-rose-50 backdrop-blur-xl shadow-[0_6px_20px_rgba(244,63,94,0.2),inset_0_1px_0_rgba(255,255,255,0.28)]',
  },
  {
    id: 'amber',
    label: 'Янтарь',
    swatchClass: 'bg-amber-500/55 border-amber-300/60',
    bubbleClass:
      '!border-amber-300/35 !bg-gradient-to-br !from-amber-500/38 !to-orange-600/32 !text-amber-50 backdrop-blur-xl shadow-[0_6px_20px_rgba(245,158,11,0.18),inset_0_1px_0_rgba(255,255,255,0.28)]',
  },
  {
    id: 'chocolate',
    label: 'Шоколад',
    swatchClass: 'bg-amber-950/90 border-amber-300/35',
    bubbleClass:
      '!border-amber-200/28 !bg-gradient-to-br !from-amber-950/88 !to-stone-900/82 !text-amber-50 backdrop-blur-xl shadow-[0_6px_20px_rgba(69,26,3,0.32),inset_0_1px_0_rgba(255,255,255,0.2)]',
  },
  {
    id: 'graphite',
    label: 'Графит',
    swatchClass: 'bg-zinc-500/45 border-white/40',
    bubbleClass:
      '!border-white/25 !bg-gradient-to-br !from-zinc-600/55 !to-zinc-800/55 !text-white backdrop-blur-xl shadow-[0_6px_20px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.28)]',
  },
  {
    id: 'glass',
    label: 'Лёд',
    swatchClass: 'bg-white/25 border-white/60',
    bubbleClass:
      '!border-white/40 !bg-gradient-to-br !from-white/26 !to-white/12 !text-white backdrop-blur-2xl shadow-[0_8px_24px_rgba(0,0,0,0.25),inset_0_1px_1px_rgba(255,255,255,0.45)]',
  },
];

export const IN_BUBBLE_PRESETS: readonly BubbleColorPreset[] = [
  {
    id: 'default',
    label: 'Стандарт',
    swatchClass: 'bg-zinc-900/90 border-white/20',
    bubbleClass: '',
  },
  {
    id: 'midnight',
    label: 'Полночь',
    swatchClass: 'bg-slate-900/90 border-sky-300/25',
    bubbleClass:
      '!border-sky-200/18 !bg-gradient-to-br !from-slate-900/80 !to-slate-950/75 !text-slate-100 backdrop-blur-xl shadow-[0_4px_16px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.12)]',
  },
  {
    id: 'deep-teal',
    label: 'Тёмный нефрит',
    swatchClass: 'bg-teal-950/90 border-emerald-300/25',
    bubbleClass:
      '!border-emerald-200/18 !bg-gradient-to-br !from-teal-950/80 !to-emerald-950/75 !text-emerald-50 backdrop-blur-xl shadow-[0_4px_16px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.12)]',
  },
  {
    id: 'deep-violet',
    label: 'Слива',
    swatchClass: 'bg-purple-950/90 border-violet-300/25',
    bubbleClass:
      '!border-violet-200/18 !bg-gradient-to-br !from-purple-950/80 !to-indigo-950/75 !text-violet-50 backdrop-blur-xl shadow-[0_4px_16px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.12)]',
  },
  {
    id: 'deep-rose',
    label: 'Вишня',
    swatchClass: 'bg-rose-950/90 border-rose-300/25',
    bubbleClass:
      '!border-rose-200/18 !bg-gradient-to-br !from-rose-950/80 !to-zinc-950/75 !text-rose-50 backdrop-blur-xl shadow-[0_4px_16px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.12)]',
  },
  {
    id: 'deep-amber',
    label: 'Шоколад',
    swatchClass: 'bg-amber-950/90 border-amber-300/25',
    bubbleClass:
      '!border-amber-200/18 !bg-gradient-to-br !from-amber-950/78 !to-stone-950/75 !text-amber-50 backdrop-blur-xl shadow-[0_4px_16px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.12)]',
  },
  {
    id: 'glass-dark',
    label: 'Дымка',
    swatchClass: 'bg-white/15 border-white/35',
    bubbleClass:
      '!border-white/22 !bg-white/[0.11] !text-white backdrop-blur-2xl shadow-[0_6px_20px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.22)]',
  },
];

const STORAGE_PREFIX = 'luna_chat_appearance_v1';
const EVENT_NAME = 'luna:chat-appearance-changed';

function storageKey(chatId: string, userId?: string): string {
  const scope = userId ? String(userId).trim() : 'default';
  return `${STORAGE_PREFIX}:${scope}:${chatId}`;
}

export function getChatAppearance(chatId: string, userId?: string): ChatAppearanceConfig {
  if (!chatId || typeof window === 'undefined') return DEFAULT_CHAT_APPEARANCE;
  try {
    const raw = window.localStorage.getItem(storageKey(chatId, userId));
    if (!raw) return DEFAULT_CHAT_APPEARANCE;
    const parsed = JSON.parse(raw) as Partial<ChatAppearanceConfig>;
    return {
      bgPreset: typeof parsed.bgPreset === 'string' ? parsed.bgPreset : 'default',
      customBgDataUrl:
        typeof parsed.customBgDataUrl === 'string' && parsed.customBgDataUrl.startsWith('data:image/')
          ? parsed.customBgDataUrl
          : undefined,
      bgBlur:
        typeof parsed.bgBlur === 'number' && Number.isFinite(parsed.bgBlur)
          ? Math.max(0, Math.min(24, Math.round(parsed.bgBlur)))
          : DEFAULT_CHAT_APPEARANCE.bgBlur,
      bgDim:
        typeof parsed.bgDim === 'number' && Number.isFinite(parsed.bgDim)
          ? Math.max(0, Math.min(85, Math.round(parsed.bgDim)))
          : DEFAULT_CHAT_APPEARANCE.bgDim,
      outBubblePreset:
        typeof parsed.outBubblePreset === 'string' ? parsed.outBubblePreset : 'default',
      inBubblePreset:
        typeof parsed.inBubblePreset === 'string' ? parsed.inBubblePreset : 'default',
    };
  } catch {
    return DEFAULT_CHAT_APPEARANCE;
  }
}

export function setChatAppearance(
  chatId: string,
  config: ChatAppearanceConfig,
  userId?: string
): boolean {
  if (!chatId || typeof window === 'undefined') return false;
  try {
    const isDefault =
      config.bgPreset === 'default' &&
      !config.customBgDataUrl &&
      config.outBubblePreset === 'default' &&
      config.inBubblePreset === 'default';
    if (isDefault) {
      window.localStorage.removeItem(storageKey(chatId, userId));
    } else {
      window.localStorage.setItem(storageKey(chatId, userId), JSON.stringify(config));
    }
    window.dispatchEvent(new CustomEvent(EVENT_NAME, {detail: {chatId, userId}}));
    return true;
  } catch {
    return false;
  }
}

export function resetChatAppearance(chatId: string, userId?: string): void {
  if (!chatId || typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(storageKey(chatId, userId));
    window.dispatchEvent(new CustomEvent(EVENT_NAME, {detail: {chatId, userId}}));
  } catch {
    // ignore storage errors
  }
}

export function clearChatCustomWallpaper(chatId: string, userId?: string): void {
  if (!chatId || typeof window === 'undefined') return;
  const current = getChatAppearance(chatId, userId);
  if (!current.customBgDataUrl && current.bgPreset === 'default') return;
  setChatAppearance(
    chatId,
    {
      ...current,
      bgPreset: 'default',
      customBgDataUrl: undefined,
    },
    userId
  );
}

export function getBgPresetById(id: string): ChatBgPreset {
  return CHAT_BG_PRESETS.find((p) => p.id === id) ?? CHAT_BG_PRESETS[0];
}

export function getOutBubblePresetById(id: string): BubbleColorPreset {
  return OUT_BUBBLE_PRESETS.find((p) => p.id === id) ?? OUT_BUBBLE_PRESETS[0];
}

export function getInBubblePresetById(id: string): BubbleColorPreset {
  return IN_BUBBLE_PRESETS.find((p) => p.id === id) ?? IN_BUBBLE_PRESETS[0];
}

export function hasCustomChatAppearance(cfg: ChatAppearanceConfig): boolean {
  return Boolean(
    cfg.bgPreset !== 'default' ||
      cfg.customBgDataUrl ||
      cfg.outBubblePreset !== 'default' ||
      cfg.inBubblePreset !== 'default'
  );
}

/**
 * Compresses an uploaded image file to a compact JPEG data URL suitable for localStorage.
 */
export function compressWallpaperFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать файл изображения'));
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        reject(new Error('Пустой файл изображения'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('Формат изображения не поддерживается'));
      img.onload = () => {
        const maxSide = 1080;
        let {width, height} = img;
        if (width > maxSide || height > maxSide) {
          const ratio = Math.min(maxSide / width, maxSide / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Не удалось обработать изображение'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        try {
          resolve(canvas.toDataURL('image/jpeg', 0.72));
        } catch {
          reject(new Error('Изображение слишком большое'));
        }
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export function useChatAppearance(chatId: string, userId?: string): ChatAppearanceConfig {
  const [cfg, setCfg] = useState<ChatAppearanceConfig>(() =>
    getChatAppearance(chatId, userId)
  );

  useEffect(() => {
    setCfg(getChatAppearance(chatId, userId));
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{chatId?: string}>).detail;
      if (!detail || detail.chatId === chatId) {
        setCfg(getChatAppearance(chatId, userId));
      }
    };
    window.addEventListener(EVENT_NAME, handler);
    return () => window.removeEventListener(EVENT_NAME, handler);
  }, [chatId, userId]);

  return cfg;
}
