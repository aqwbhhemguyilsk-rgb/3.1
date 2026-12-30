import React, {useEffect} from 'react';
import ReactDOM from 'react-dom';
import {Sparkles, X} from 'lucide-react';
import {pushBackHandler} from '../utils/native';

interface PremiumEmojiInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Safe informational dialog shown when a non-Premium user taps a paid custom emoji
 * outside Saved Messages. Zero Google Play Billing dependency.
 */
export const PremiumEmojiInfoModal: React.FC<PremiumEmojiInfoModalProps> = ({
  isOpen,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const removeBack = pushBackHandler(() => {
      onClose();
      return true;
    });
    return () => {
      document.removeEventListener('keydown', onKey);
      removeBack();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-backdrop-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Требуется Telegram Premium"
        onClick={(e) => e.stopPropagation()}
        className="glass-card animate-modal-in relative w-full max-w-sm overflow-hidden rounded-3xl border border-white/[0.14] bg-[#0b1322]/95 p-5 shadow-[0_24px_80px_rgba(0,0,0,0.7)]"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть"
          className="dark-glass-btn tap-bounce absolute right-3.5 top-3.5 flex h-8 w-8 items-center justify-center rounded-full text-[#D1D5DB] hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-sky-300/30 bg-gradient-to-br from-[#38BDF8]/30 via-[#818CF8]/25 to-[#F472B6]/25 shadow-[0_8px_28px_rgba(56,189,248,0.25)]">
          <Sparkles className="h-7 w-7 text-[#7DD3FC]" />
        </div>

        <h3 className="text-center text-[17px] font-semibold text-[#F3F4F6]">
          Нужен Telegram Premium
        </h3>
        <p className="mt-2 text-center text-[13.5px] leading-relaxed text-[#CBD5E1]">
          Отправлять платные анимированные эмодзи в обычные чаты можно с подпиской Telegram Premium.
        </p>
        <p className="mt-2 text-center text-[12.5px] leading-relaxed text-[#9CA3AF]">
          Без подписки вы всё равно можете отправлять бесплатные кастомные эмодзи в любые чаты, а любые эмодзи — в «Избранное».
        </p>

        <button
          type="button"
          onClick={onClose}
          className="glass-btn-accent tap-bounce mt-5 flex min-h-[44px] w-full items-center justify-center rounded-2xl px-4 text-[14px] font-semibold text-white cursor-pointer"
        >
          Понятно
        </button>
      </div>
    </div>,
    document.body
  );
};
