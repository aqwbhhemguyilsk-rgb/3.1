import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Loader2, MessageCircle, SlidersHorizontal } from 'lucide-react';
import App from '../App.tsx';
import { CLIENT_LOGO_SRC, BrandName } from './BetaModal';

const AndroidLiquidGlassCatalog = lazy(
  () => import('./androidLiquidGlass/AndroidLiquidGlassCatalog')
);

type WebMode = 'portal' | 'client' | 'studio';

function readModeFromHash(): WebMode {
  if (typeof window === 'undefined') return 'portal';
  const h = window.location.hash.replace(/^#/, '').toLowerCase();
  if (h === 'client') return 'client';
  if (h === 'studio') return 'studio';
  return 'portal';
}

export const WebEntryPortal: React.FC = () => {
  const [mode, setMode] = useState<WebMode>(() => readModeFromHash());

  useEffect(() => {
    const onHashChange = () => setMode(readModeFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((next: WebMode) => {
    const targetHash = next === 'portal' ? '' : `#${next}`;
    if (window.location.hash !== targetHash) {
      window.history.pushState(null, '', `${window.location.pathname}${window.location.search}${targetHash}`);
    }
    setMode(next);
  }, []);

  if (mode === 'client') {
    return <App />;
  }

  if (mode === 'studio') {
    return (
      <Suspense
        fallback={
          <div className="fixed inset-0 flex items-center justify-center bg-[#181a22] text-white/80">
            <div className="flex flex-col items-center gap-3">
              <Loader2 className="h-7 w-7 animate-spin text-sky-400" />
              <span className="text-sm font-medium">Загрузка студии…</span>
            </div>
          </div>
        }
      >
        <AndroidLiquidGlassCatalog
          onBackToPortal={() => navigate('portal')}
          onOpenClient={() => navigate('client')}
        />
      </Suspense>
    );
  }

  return (
    <main
      data-no-flow=""
      data-no-flow-modal=""
      className="relative flex min-h-dvh w-full items-center justify-center overflow-hidden bg-[#07090f] px-4 py-10 text-[#F5F5F7]"
    >
      {/* Subtle atmospheric orbs matching Luna dark glass palette */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 -left-24 h-[420px] w-[420px] rounded-full opacity-55 blur-3xl"
        style={{
          background:
            'radial-gradient(circle, rgba(56, 189, 248, 0.24) 0%, rgba(14, 116, 144, 0.08) 52%, transparent 74%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -bottom-32 h-[420px] w-[420px] rounded-full opacity-50 blur-3xl"
        style={{
          background:
            'radial-gradient(circle, rgba(244, 114, 182, 0.22) 0%, rgba(139, 92, 246, 0.08) 54%, transparent 74%)',
        }}
      />

      <div className="relative z-10 flex w-full max-w-[460px] flex-col items-center">
        <div className="mb-4 h-16 w-16 overflow-hidden rounded-full bg-[#0e0e0f] shadow-[0_0_28px_rgba(56,189,248,0.22)] ring-1 ring-white/15">
          <img
            src={CLIENT_LOGO_SRC}
            alt="Luna"
            className="h-full w-full object-cover"
          />
        </div>

        <h1 className="font-display text-2xl font-semibold tracking-tight text-white">
          <BrandName />
        </h1>
        <p className="mt-1.5 text-center text-sm text-white/55">
          Выберите режим веб-версии
        </p>

        <div className="mt-8 grid w-full grid-cols-1 gap-3.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => navigate('client')}
            className="group relative flex flex-col items-center justify-center gap-3 rounded-[30px] border border-white/14 bg-white/[0.06] px-6 py-8 text-center shadow-[0_18px_48px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.16)] backdrop-blur-2xl transition-all duration-200 hover:border-sky-400/40 hover:bg-white/[0.1] active:scale-[0.97] cursor-pointer"
          >
            <span className="flex h-13 w-13 items-center justify-center rounded-2xl border border-sky-400/25 bg-sky-500/15 text-sky-300 transition-transform duration-200 group-hover:scale-105">
              <MessageCircle className="h-6 w-6" strokeWidth={1.9} />
            </span>
            <div>
              <span className="block text-[17px] font-semibold tracking-tight text-white">
                Клиент
              </span>
              <span className="mt-0.5 block text-[12.5px] text-white/55">
                Открыть мессенджер
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate('studio')}
            className="group relative flex flex-col items-center justify-center gap-3 rounded-[30px] border border-white/14 bg-white/[0.06] px-6 py-8 text-center shadow-[0_18px_48px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.16)] backdrop-blur-2xl transition-all duration-200 hover:border-pink-400/40 hover:bg-white/[0.1] active:scale-[0.97] cursor-pointer"
          >
            <span className="flex h-13 w-13 items-center justify-center rounded-2xl border border-pink-400/25 bg-pink-500/15 text-pink-300 transition-transform duration-200 group-hover:scale-105">
              <SlidersHorizontal className="h-6 w-6" strokeWidth={1.9} />
            </span>
            <div>
              <span className="block text-[17px] font-semibold tracking-tight text-white">
                Студия
              </span>
              <span className="mt-0.5 block text-[12.5px] text-white/55">
                AndroidLiquidGlass (WebGL2)
              </span>
            </div>
          </button>
        </div>
      </div>
    </main>
  );
};
