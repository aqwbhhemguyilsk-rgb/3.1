import React, {useEffect, useRef, useState} from 'react';
import {Check, ChevronDown, Languages, Loader2, X} from 'lucide-react';
import {
  getLanguageOption,
  TRANSLATE_LANGUAGES,
} from '../services/translationService';
import {triggerHaptic} from '../utils/native';

interface ChatTranslateBarProps {
  visible: boolean;
  enabled: boolean;
  translating: boolean;
  targetLang: string;
  detectedFromLabel?: string;
  onToggleTranslate: () => void;
  onChangeTargetLang: (langCode: string) => void;
  onHideBanner: () => void;
}

/**
 * Official Telegram-style pinned chat translation bar rendered below PinnedMessageBanner.
 */
export const ChatTranslateBar: React.FC<ChatTranslateBarProps> = ({
  visible,
  enabled,
  translating,
  targetLang,
  detectedFromLabel,
  onToggleTranslate,
  onChangeTargetLang,
  onHideBanner,
}) => {
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!langMenuOpen) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [langMenuOpen]);

  if (!visible) return null;

  const langOpt = getLanguageOption(targetLang);

  return (
    <div className="relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.1] bg-[rgba(12,17,26,0.82)] px-3 py-1.5 backdrop-blur-xl sm:px-4">
      <button
        type="button"
        onClick={() => {
          triggerHaptic('selection');
          onToggleTranslate();
        }}
        className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
      >
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#38BDF8]/16 text-[#7DD3FC]">
          {translating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Languages className="h-3.5 w-3.5" />
          )}
        </span>
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[#E5E7EB]">
          {enabled ? (
            <span className="text-[#7DD3FC]">
              Показать оригинал
              {detectedFromLabel ? (
                <span className="ml-1 font-normal text-white/50">
                  · с {detectedFromLabel}
                </span>
              ) : null}
            </span>
          ) : (
            <span>
              Перевести чат на <span className="text-[#7DD3FC]">{langOpt.toLabel}</span>
            </span>
          )}
        </span>
      </button>

      <div className="flex shrink-0 items-center gap-1">
        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setLangMenuOpen((v) => !v);
            }}
            aria-label="Выбрать язык перевода"
            className="tap-bounce inline-flex h-7 items-center gap-1 rounded-lg border border-white/[0.12] bg-white/[0.06] px-2 text-[11px] font-semibold uppercase text-white/80 transition-colors hover:bg-white/[0.12] cursor-pointer"
          >
            <span>{langOpt.code}</span>
            <ChevronDown className="h-3 w-3 opacity-75" />
          </button>

          {langMenuOpen && (
            <div className="glass-popover absolute right-0 top-9 z-40 max-h-60 w-44 overflow-y-auto rounded-2xl p-1.5 shadow-[0_18px_40px_rgba(0,0,0,0.55)] tg-scroll animate-modal-in">
              {TRANSLATE_LANGUAGES.map((lang) => {
                const active = lang.code === targetLang;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setLangMenuOpen(false);
                      onChangeTargetLang(lang.code);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#38BDF8]/18 font-semibold text-[#7DD3FC]'
                        : 'text-[#F3F4F6] hover:bg-white/[0.08]'
                    }`}
                  >
                    <span className="truncate">{lang.label}</span>
                    {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onHideBanner();
          }}
          title="Скрыть панель перевода"
          aria-label="Скрыть панель перевода"
          className="tap-bounce flex h-7 w-7 items-center justify-center rounded-lg text-white/55 transition-colors hover:bg-white/[0.1] hover:text-white cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
