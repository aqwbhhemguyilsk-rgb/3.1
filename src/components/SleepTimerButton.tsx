import React, {useEffect, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {AlarmClock, X} from 'lucide-react';
import {audioPlayer, formatAudioTime} from '../services/audioPlayer';
import {triggerHaptic} from '../utils/native';

const SLEEP_TIMER_OPTIONS = [10, 20, 30, 60] as const;

interface SleepTimerButtonProps {
  variant?: 'mini' | 'modal' | 'playlist';
  onNotify?: (msg: string) => void;
}

export const SleepTimerButton: React.FC<SleepTimerButtonProps> = ({
  variant = 'mini',
  onNotify,
}) => {
  const [endsAt, setEndsAt] = useState<number | null>(
    () => audioPlayer.getSnapshot().sleepTimerEndsAt
  );
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{top: number; left: number; width: number} | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return audioPlayer.subscribe((s) => {
      setEndsAt((prev) => (prev === s.sleepTimerEndsAt ? prev : s.sleepTimerEndsAt));
    });
  }, []);

  useEffect(() => {
    if (!endsAt) {
      setRemainingSec(0);
      return;
    }
    const update = () => {
      const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setRemainingSec(left);
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [endsAt]);

  useEffect(() => {
    if (!open) return;

    const placePopover = () => {
      const btn = btnRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const width = 164;
      const estHeight = endsAt ? 236 : 196;
      const margin = 12;
      const spaceBelow = window.innerHeight - rect.bottom - margin;
      const top =
        spaceBelow >= estHeight || rect.top < estHeight
          ? Math.min(window.innerHeight - estHeight - margin, rect.bottom + 8)
          : Math.max(margin, rect.top - estHeight - 8);
      const left = Math.max(
        margin,
        Math.min(window.innerWidth - width - margin, rect.right - width)
      );
      setPos({top, left, width});
    };

    placePopover();

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (btnRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', placePopover);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', placePopover);
    };
  }, [open, endsAt]);

  const active = Boolean(endsAt && remainingSec > 0);
  const label = active
    ? `Таймер сна: ${formatAudioTime(remainingSec)}`
    : 'Таймер сна';

  const handleSelect = (minutes: number) => {
    triggerHaptic('selection');
    audioPlayer.setSleepTimer(minutes);
    setOpen(false);
    onNotify?.(`Таймер сна: ${minutes} мин`);
  };

  const handleDisable = () => {
    triggerHaptic('light');
    audioPlayer.setSleepTimer(null);
    setOpen(false);
    onNotify?.('Таймер сна отключён');
  };

  const baseClass =
    variant === 'playlist'
      ? `luna-playlist-circle-btn tap-bounce flex h-9 shrink-0 items-center justify-center gap-1 rounded-full border transition-colors cursor-pointer ${
          active
            ? 'border-[#38BDF8]/55 bg-[#38BDF8]/20 px-2.5 text-[#7DD3FC]'
            : 'w-9 border-white/[0.26] bg-white/[0.14] text-white/90 hover:bg-white/[0.24] hover:text-white'
        }`
      : variant === 'modal'
        ? `dark-glass-btn tap-bounce flex h-9 shrink-0 items-center justify-center gap-1 rounded-full cursor-pointer ${
            active
              ? 'border-[#38BDF8]/55 bg-[#38BDF8]/18 px-2.5 text-[#7DD3FC]'
              : 'w-9 text-white/85'
          }`
        : `dark-glass-btn flex h-8 shrink-0 items-center justify-center gap-1 rounded-full cursor-pointer ${
            active
              ? 'border-[#38BDF8]/55 bg-[#38BDF8]/18 px-2 text-[#7DD3FC]'
              : 'dark-glass-btn-round'
          }`;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          triggerHaptic('light');
          setOpen((v) => !v);
        }}
        title={label}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="menu"
        className={baseClass}
      >
        <AlarmClock className={variant === 'mini' ? 'h-3.5 w-3.5 shrink-0' : 'h-4 w-4 shrink-0'} />
        {active && (
          <span className="font-mono-num text-[10.5px] font-semibold leading-none">
            {formatAudioTime(remainingSec)}
          </span>
        )}
      </button>

      {open &&
        pos &&
        ReactDOM.createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label="Таймер сна"
            onClick={(e) => e.stopPropagation()}
            style={{top: pos.top, left: pos.left, width: pos.width}}
            className="glass-popover fixed z-[10050] overflow-hidden rounded-2xl border border-white/[0.18] p-1.5 shadow-[0_18px_46px_rgba(0,0,0,0.52)] backdrop-blur-2xl"
          >
            <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] font-medium text-white/60">
              <span>Таймер сна</span>
              {active && (
                <span className="font-mono-num text-[#7DD3FC]">
                  {formatAudioTime(remainingSec)}
                </span>
              )}
            </div>
            <div className="space-y-0.5">
              {SLEEP_TIMER_OPTIONS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  role="menuitem"
                  onClick={() => handleSelect(mins)}
                  className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[13px] font-medium text-white/90 transition-colors hover:bg-white/[0.1] cursor-pointer"
                >
                  <span>{mins} мин</span>
                </button>
              ))}
            </div>
            {active && (
              <>
                <div className="my-1 h-px bg-white/[0.12]" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleDisable}
                  className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[13px] font-medium text-rose-300 transition-colors hover:bg-rose-500/15 cursor-pointer"
                >
                  <span>Отключить</span>
                  <X className="h-3.5 w-3.5 shrink-0" />
                </button>
              </>
            )}
          </div>,
          document.body
        )}
    </>
  );
};
