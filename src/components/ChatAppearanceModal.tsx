import React, {useEffect, useState} from 'react';
import ReactDOM from 'react-dom';
import {Check, Palette, RotateCcw, Trash2, X} from 'lucide-react';
import {
  CHAT_BG_PRESETS,
  DEFAULT_CHAT_APPEARANCE,
  IN_BUBBLE_PRESETS,
  OUT_BUBBLE_PRESETS,
  getBgPresetById,
  getChatAppearance,
  getInBubblePresetById,
  getOutBubblePresetById,
  resetChatAppearance,
  setChatAppearance,
  type ChatAppearanceConfig,
} from '../services/chatAppearanceService';
import {CloudAppearanceSection} from './CloudAppearanceSection';
import {LiquidSlider} from './ToggleSwitch';
import {hapticSelection, triggerHaptic} from '../utils/native';

interface ChatAppearanceModalProps {
  open: boolean;
  chatId: string;
  chatTitle: string;
  userId?: string;
  onClose: () => void;
  onNotify?: (text: string) => void;
}

export const ChatAppearanceModal: React.FC<ChatAppearanceModalProps> = ({
  open,
  chatId,
  chatTitle,
  userId,
  onClose,
  onNotify,
}) => {
  const [draft, setDraft] = useState<ChatAppearanceConfig>(DEFAULT_CHAT_APPEARANCE);

  useEffect(() => {
    if (!open) return;
    setDraft(getChatAppearance(chatId, userId));
  }, [open, chatId, userId]);

  if (!open) return null;

  const bgPreset = getBgPresetById(draft.bgPreset);
  const outPreset = getOutBubblePresetById(draft.outBubblePreset);
  const inPreset = getInBubblePresetById(draft.inBubblePreset);

  const handleSave = () => {
    triggerHaptic('light');
    const ok = setChatAppearance(chatId, draft, userId);
    if (ok) {
      onNotify?.('Оформление чата сохранено');
      onClose();
    } else {
      onNotify?.('Не удалось сохранить (попробуйте фото меньшего размера)');
    }
  };

  const handleReset = () => {
    triggerHaptic('light');
    resetChatAppearance(chatId, userId);
    setDraft({...DEFAULT_CHAT_APPEARANCE});
    onNotify?.('Оформление сброшено');
  };

  const content = (
    <div
      className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xl animate-backdrop-in p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Оформление чата"
        onClick={(e) => e.stopPropagation()}
        className="glass-card animate-modal-in flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl text-[#F5F5F7] safe-pb"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.1] px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.08]">
              <Palette className="h-4 w-4 text-[#7DD3FC]" />
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-[15px] font-semibold leading-tight text-white">
                Оформление чата
              </h3>
              <p className="truncate text-[11.5px] text-white/55">{chatTitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-white/80 hover:bg-white/[0.14] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto tg-scroll p-4 space-y-5">
          {/* Live Preview */}
          <div className="relative h-36 overflow-hidden rounded-2xl border border-white/[0.14] bg-[#07090e]">
            {draft.customBgDataUrl ? (
              <>
                <img
                  src={draft.customBgDataUrl}
                  alt=""
                  className="absolute inset-0 h-full w-full scale-105 object-cover"
                  style={{filter: `blur(${draft.bgBlur}px)`}}
                />
                <div
                  className="absolute inset-0 bg-black"
                  style={{opacity: draft.bgDim / 100}}
                />
              </>
            ) : (
              <div className={`absolute inset-0 ${bgPreset.layerClass || 'bg-gradient-to-b from-[#060608] via-[#0e1015] to-[#040406]'}`} />
            )}

            <div className="relative z-10 flex h-full flex-col justify-center gap-2 px-3.5 py-2.5">
              <div
                className={`max-w-[78%] self-start rounded-2xl rounded-bl-sm px-3 py-1.5 text-[12.5px] leading-snug ${
                  inPreset.bubbleClass || 'glass-bubble-in text-[#E5E7EB]'
                }`}
              >
                Привет! Как тебе новое оформление?
              </div>
              <div
                className={`max-w-[78%] self-end rounded-2xl rounded-br-sm px-3 py-1.5 text-[12.5px] leading-snug ${
                  outPreset.bubbleClass || 'glass-bubble-out text-[#F3F4F6]'
                }`}
              >
                Выглядит супер ✨
              </div>
            </div>
          </div>

          {/* Background section */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[12px] font-semibold uppercase tracking-wide text-white/60">
                Фон чата
              </span>
              {draft.customBgDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setDraft((prev) => ({
                      ...prev,
                      bgPreset: 'default',
                      customBgDataUrl: undefined,
                    }));
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-red-400/30 bg-red-500/15 px-2.5 py-1 text-[11px] font-medium text-red-200 hover:bg-red-500/25 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Убрать фото</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-5 gap-2">
              {CHAT_BG_PRESETS.map((preset) => {
                const active = !draft.customBgDataUrl && draft.bgPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setDraft((prev) => ({
                        ...prev,
                        bgPreset: preset.id,
                        customBgDataUrl: undefined,
                      }));
                    }}
                    className="flex flex-col items-center gap-1 cursor-pointer"
                  >
                    <span
                      className={`relative flex h-11 w-full items-center justify-center overflow-hidden rounded-xl border transition-all ${
                        preset.previewClass
                      } ${
                        active
                          ? 'border-white ring-2 ring-white/40 scale-[1.03]'
                          : 'border-white/15 hover:border-white/35'
                      }`}
                    >
                      {active && (
                        <Check className="h-4 w-4 text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]" />
                      )}
                    </span>
                    <span className="truncate w-full text-center text-[10px] text-white/65">
                      {preset.label}
                    </span>
                  </button>
                );
              })}
            </div>

            {draft.customBgDataUrl && (
              <div className="mt-3 space-y-2.5 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                <div>
                  <div className="mb-1 flex items-center justify-between text-[11.5px] text-white/75">
                    <span>Размытие фона</span>
                    <span className="font-mono-num text-white/90">{draft.bgBlur} px</span>
                  </div>
                  <LiquidSlider
                    min={0}
                    max={24}
                    step={1}
                    value={draft.bgBlur}
                    ariaLabel="Размытие фона"
                    accentColor="#38BDF8"
                    onChange={(val) => setDraft((prev) => ({...prev, bgBlur: val}))}
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between text-[11.5px] text-white/75">
                    <span>Затемнение</span>
                    <span className="font-mono-num text-white/90">{draft.bgDim}%</span>
                  </div>
                  <LiquidSlider
                    min={0}
                    max={85}
                    step={1}
                    value={draft.bgDim}
                    ariaLabel="Затемнение фона"
                    accentColor="#38BDF8"
                    onChange={(val) => setDraft((prev) => ({...prev, bgDim: val}))}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Outgoing bubble colors */}
          <div>
            <div className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-white/60">
              Мои сообщения
            </div>
            <div className="grid grid-cols-3 gap-2">
              {OUT_BUBBLE_PRESETS.map((preset) => {
                const active = draft.outBubblePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setDraft((prev) => ({...prev, outBubblePreset: preset.id}));
                    }}
                    className={`flex items-center gap-1.5 rounded-xl border px-2 py-2 text-[11.5px] font-medium transition-all cursor-pointer ${
                      active
                        ? 'border-white/55 bg-white/[0.14] text-white'
                        : 'border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/[0.09]'
                    }`}
                  >
                    <span
                      className={`h-4 w-4 shrink-0 rounded-full border ${preset.swatchClass}`}
                    />
                    <span className="truncate">{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Incoming bubble colors */}
          <div>
            <div className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-white/60">
              Сообщения собеседника
            </div>
            <div className="grid grid-cols-4 gap-2">
              {IN_BUBBLE_PRESETS.map((preset) => {
                const active = draft.inBubblePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setDraft((prev) => ({...prev, inBubblePreset: preset.id}));
                    }}
                    className={`flex items-center gap-1.5 rounded-xl border px-2 py-2 text-[11.5px] font-medium transition-all cursor-pointer ${
                      active
                        ? 'border-white/55 bg-white/[0.14] text-white'
                        : 'border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/[0.09]'
                    }`}
                  >
                    <span
                      className={`h-4 w-4 shrink-0 rounded-full border ${preset.swatchClass}`}
                    />
                    <span className="truncate">{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Cloud wallpapers synced directly with Telegram for this chat */}
          <div className="border-t border-white/[0.08] pt-3">
            <CloudAppearanceSection
              activeChatId={chatId}
              allowForBoth={!chatId.startsWith('-')}
              compact
              onWallpaperSynced={() => {
                setDraft((prev) => {
                  const next = {
                    ...prev,
                    bgPreset: 'default',
                    customBgDataUrl: undefined,
                  };
                  setChatAppearance(chatId, next, userId);
                  return next;
                });
              }}
              onNotify={onNotify}
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-white/[0.1] px-4 py-3">
          <button
            type="button"
            onClick={handleReset}
            className="glass-btn inline-flex h-10 items-center gap-1.5 rounded-2xl px-3.5 text-[12.5px] font-medium text-white/80 hover:text-white cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Сбросить</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-2xl border border-sky-300/45 bg-sky-500/40 px-4 text-[13px] font-semibold text-white backdrop-blur-xl shadow-[0_8px_22px_rgba(14,165,233,0.28),inset_0_1px_1px_rgba(255,255,255,0.4)] hover:bg-sky-500/50 active:scale-[0.98] transition-all cursor-pointer"
          >
            <Check className="h-4 w-4" />
            <span>Применить</span>
          </button>
        </div>
      </div>
    </div>
  );

  return ReactDOM.createPortal(content, document.body);
};
