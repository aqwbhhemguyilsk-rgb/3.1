import React from 'react';
import {ArrowLeft} from 'lucide-react';
import {hapticImpactLight} from '../utils/native';
import {CloudAppearanceSection} from './CloudAppearanceSection';

interface CloudAppearanceViewProps {
  onBack: () => void;
  onNotify?: (msg: string) => void;
}

export const CloudAppearanceView: React.FC<CloudAppearanceViewProps> = ({
  onBack,
  onNotify,
}) => {
  return (
    <aside className="glass-panel flex h-full w-full flex-col border-r safe-pt safe-pl animate-modal-in">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.1] px-3.5 py-3">
        <button
          type="button"
          onClick={() => {
            hapticImpactLight();
            onBack();
          }}
          aria-label="Назад в настройки"
          className="dark-glass-btn tap-bounce flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#7DD3FC] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          <span>Назад</span>
        </button>

        <h1 className="truncate text-[15px] font-semibold text-[#F3F4F6]">
          Оформление
        </h1>

        <div className="w-[74px]" />
      </div>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[106px] space-y-4 tg-scroll">
        <CloudAppearanceSection onNotify={onNotify} />
      </div>
    </aside>
  );
};
