import React from 'react';
import {ArrowLeft, ChevronRight} from 'lucide-react';
import {hapticImpactLight, hapticSelection} from '../../utils/native';
import {ToggleSwitch} from '../ToggleSwitch';

export const TG_BADGE_COLORS = {
  red: 'bg-[#F0544F]',
  green: 'bg-[#3DBB54]',
  slate: 'bg-[#7E90A3]',
  blue: 'bg-[#2B9AF3]',
  pink: 'bg-[#F43F7E]',
  purple: 'bg-[#9466E8]',
  orange: 'bg-[#F7951E]',
  gold: 'bg-[#F5A623]',
  premium: 'bg-gradient-to-br from-[#7B61FF] via-[#9B63FA] to-[#C06AF8]',
  cyan: 'bg-[#1FA7D8]',
  indigo: 'bg-[#5E6AD2]',
  teal: 'bg-[#20A89E]',
} as const;

export type TgBadgeColor = keyof typeof TG_BADGE_COLORS;

export const TgBadge: React.FC<{
  color: TgBadgeColor;
  children: React.ReactNode;
  className?: string;
}> = ({color, children, className = ''}) => (
  <span
    className={`tg-settings-badge ${TG_BADGE_COLORS[color]} ${className}`}
    aria-hidden="true"
  >
    {children}
  </span>
);

export const TgSettingsGroup: React.FC<{
  title?: string;
  footer?: string;
  children: React.ReactNode;
  className?: string;
}> = ({title, footer, children, className = ''}) => (
  <section className={className}>
    {title ? <h2 className="tg-settings-section-label">{title}</h2> : null}
    <div className="tg-settings-group">{children}</div>
    {footer ? (
      <p className="mt-1.5 px-3.5 text-[11.5px] leading-relaxed text-[#8B8F9C]">
        {footer}
      </p>
    ) : null}
  </section>
);

interface TgSettingsRowProps {
  badge?: React.ReactNode;
  title: string;
  subtitle?: string;
  value?: React.ReactNode;
  showChevron?: boolean;
  disabled?: boolean;
  danger?: boolean;
  haptic?: boolean;
  onClick?: () => void;
  rightSlot?: React.ReactNode;
  className?: string;
}

export const TgSettingsRow: React.FC<TgSettingsRowProps> = ({
  badge,
  title,
  subtitle,
  value,
  showChevron = false,
  disabled = false,
  danger = false,
  haptic = true,
  onClick,
  rightSlot,
  className = '',
}) => (
  <button
    type="button"
    disabled={disabled}
    onClick={() => {
      if (haptic) hapticSelection();
      onClick?.();
    }}
    className={`tg-settings-row disabled:opacity-55 disabled:cursor-not-allowed ${className}`}
  >
    <div className="flex min-w-0 flex-1 items-center gap-3">
      {badge ? <div className="shrink-0">{badge}</div> : null}
      <div className="min-w-0 flex-1">
        <div
          className={`truncate text-[14.5px] leading-snug ${
            danger ? 'font-medium text-[#FF6B6B]' : 'font-normal text-[#F3F4F6]'
          }`}
        >
          {title}
        </div>
        {subtitle ? (
          <div className="mt-0.5 truncate text-[11.5px] leading-snug text-[#8E95A2]">
            {subtitle}
          </div>
        ) : null}
      </div>
    </div>

    <div className="flex shrink-0 items-center gap-1.5">
      {rightSlot}
      {value !== undefined && value !== null && value !== '' ? (
        <span className="tg-settings-value font-mono-num">{value}</span>
      ) : null}
      {showChevron ? (
        <ChevronRight className="h-4 w-4 shrink-0 text-[#6B7280]/80" />
      ) : null}
    </div>
  </button>
);

interface TgSettingsToggleRowProps {
  badge?: React.ReactNode;
  title: string;
  subtitle?: string;
  checked: boolean;
  onToggle: () => void;
  disabled?: boolean;
}

export const TgSettingsToggleRow: React.FC<TgSettingsToggleRowProps> = ({
  badge,
  title,
  subtitle,
  checked,
  onToggle,
  disabled = false,
}) => (
  <button
    type="button"
    disabled={disabled}
    onClick={() => {
      hapticSelection();
      onToggle();
    }}
    className="tg-settings-row disabled:opacity-55"
  >
    <div className="flex min-w-0 flex-1 items-center gap-3">
      {badge ? <div className="shrink-0">{badge}</div> : null}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14.5px] font-normal leading-snug text-[#F3F4F6]">
          {title}
        </div>
        {subtitle ? (
          <div className="mt-0.5 truncate text-[11.5px] leading-snug text-[#8E95A2]">
            {subtitle}
          </div>
        ) : null}
      </div>
    </div>
    <ToggleSwitch checked={checked} label={title} />
  </button>
);

export const TgSubViewShell: React.FC<{
  title: string;
  backLabel?: string;
  onBack: () => void;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}> = ({title, backLabel = 'Назад', onBack, rightSlot, children}) => (
  <aside className="glass-panel flex h-full w-full flex-col border-r safe-pt safe-pl animate-modal-in">
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-2.5">
      <button
        type="button"
        onClick={() => {
          hapticImpactLight();
          onBack();
        }}
        className="dark-glass-btn tap-bounce flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#7DD3FC] cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4 shrink-0" />
        <span>{backLabel}</span>
      </button>

      <h1 className="truncate text-[15px] font-semibold text-[#F3F4F6]">
        {title}
      </h1>

      <div className="flex min-w-[66px] justify-end">{rightSlot}</div>
    </div>

    <div className="flex-1 overflow-y-auto px-3.5 pt-3.5 pb-[106px] space-y-4 tg-scroll">
      {children}
    </div>
  </aside>
);
