
import React, {useEffect} from 'react';

export const CLIENT_LOGO_SRC = './assets/luna-logo.png';

export const BrandName: React.FC = () => (
  <span className="relative inline-flex items-baseline overflow-visible">
    <span className="text-[#7DD3FC]">Lun</span>
    <span className="relative inline-block overflow-visible">
      <span
        aria-hidden="true"
        className="brand-f-halo pointer-events-none absolute left-1/2 top-1/2 z-0 h-8 w-8 rounded-full"
        style={{
          background:
            'radial-gradient(circle, rgba(244, 114, 182, 0.72) 0%, rgba(236, 72, 153, 0.28) 42%, rgba(236, 72, 153, 0) 74%)',
        }}
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="brand-f-star pointer-events-none absolute -right-[7px] -top-[6px] z-[5] h-[13px] w-[13px]"
        style={{filter: 'drop-shadow(0 0 6px rgba(252, 231, 243, 0.95))'}}
      >
        <path
          d="M8 0L9.5 6.5L16 8L9.5 9.5L8 16L6.5 9.5L0 8L6.5 6.5L8 0Z"
          fill="#fce7f3"
        />
      </svg>
      <span className="brand-f-glow relative z-10 inline-block text-[1.22em] leading-none font-bold text-[#f472b6]">
        a
      </span>
    </span>
  </span>
);

interface BetaModalProps {
  open: boolean;
  onClose: () => void;
}

export const BetaModal: React.FC<BetaModalProps> = ({open, onClose}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm animate-backdrop-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="beta-modal-title"
        className="glass-card w-full max-w-sm rounded-3xl p-6 text-center animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3.5 h-12 w-12 overflow-hidden rounded-full bg-black shadow-[0_0_16px_rgba(255,255,255,0.14)] ring-1 ring-white/15">
          <img
            src={CLIENT_LOGO_SRC}
            alt="Luna"
            className="h-full w-full object-cover"
          />
        </div>

        <h2
          id="beta-modal-title"
          className="font-display text-base font-semibold text-[#7DD3FC]"
        >
          <BrandName /> Beta
        </h2>

        <p className="mt-2.5 text-[13px] leading-relaxed text-[#E5E7EB]">
          Это не обычный клиент Telegram, а оптимизированный подклиент.
        </p>

        <p className="mt-2 text-[12.5px] leading-relaxed text-[#CBD5E1]">
          Некоторые функции могут не работать или работать ограниченно, поскольку клиент облегчён и находится в бета-версии.
        </p>

        <button
          type="button"
          onClick={onClose}
          className="dark-glass-btn tap-bounce mt-5 flex h-10 w-full items-center justify-center text-sm font-medium cursor-pointer"
        >
          Понятно
        </button>
      </div>
    </div>
  );
};
