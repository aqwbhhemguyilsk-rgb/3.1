
import React, {useEffect, useRef, useState} from 'react';
import {EyeOff, Headphones, History, Keyboard, LogOut, Settings, Trash2, User} from 'lucide-react';
import type {GhostSettings, SavedAccount} from '../types/telegram';
import {hasAnyGhostEnabled} from '../utils/ghostRules';
import {triggerHaptic} from '../utils/native';
import {AccountSwitcher} from './AccountSwitcher';
import {PurpleGhostIcon} from './PurpleGhostIcon';

interface GhostMenuProps {
  ghost: GhostSettings;
  deletedCount: number;
  userName?: string;
  accounts?: SavedAccount[];
  activeAccountId?: string | null;
  maxAccounts?: number;
  switchingAccountId?: string | null;
  onSwitchAccount?: (accountId: string) => void;
  onAddAccount?: () => void;
  onRemoveAccount?: (accountId: string) => void;
  onChange: (next: GhostSettings) => void;
  onClearAntiDelete: () => void;
  onOpenMyProfile?: () => void;
  onLogout: () => void;
}

export const GhostMenu: React.FC<GhostMenuProps> = ({
  ghost,
  deletedCount,
  userName,
  accounts = [],
  activeAccountId = null,
  maxAccounts = 5,
  switchingAccountId = null,
  onSwitchAccount,
  onAddAccount,
  onRemoveAccount,
  onChange,
  onClearAntiDelete,
  onOpenMyProfile,
  onLogout,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const ghostActive = hasAnyGhostEnabled(ghost);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const toggle = (key: keyof GhostSettings) => {
    triggerHaptic('selection');
    onChange({...ghost, [key]: !ghost[key]});
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => {
          triggerHaptic('light');
          setOpen((v) => !v);
        }}
        title="Настройки и профиль"
        aria-label="Настройки и профиль"
        className={`glass-btn tap-bounce relative flex min-h-[42px] min-w-[42px] h-10 w-10 items-center justify-center cursor-pointer ${
          ghostActive
            ? 'border-purple-400/45 bg-purple-500/20 text-purple-200'
            : 'text-[#D1D5DB] md:hover:text-[#F3F4F6]'
        }`}
      >
        {ghostActive ? (
          <PurpleGhostIcon className="h-[20px] w-[20px]" active />
        ) : (
          <Settings className="h-[18px] w-[18px]" />
        )}
      </button>

      {open && (
        <>
          <div
            aria-hidden="true"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-40 bg-black/25 animate-backdrop-in"
          />
          <div
            role="menu"
            data-flow-menu="true"
            className="absolute right-0 top-12 z-50 max-h-[82dvh] w-[296px] overflow-y-auto rounded-[22px] border border-[rgba(255,255,255,0.16)] bg-[rgba(8,10,14,0.78)] p-2.5 backdrop-blur-[16px] shadow-[0_18px_45px_rgba(0,0,0,0.65),inset_0_1px_1px_rgba(255,255,255,0.2)] animate-modal-in tg-scroll"
          >
          {accounts.length > 0 && (onSwitchAccount || onAddAccount) ? (
            <div className="mb-2">
              <AccountSwitcher
                accounts={accounts}
                activeAccountId={activeAccountId}
                maxAccounts={maxAccounts}
                switchingAccountId={switchingAccountId}
                onSwitchAccount={onSwitchAccount}
                onAddAccount={onAddAccount}
                onRemoveAccount={onRemoveAccount}
                onAfterAction={() => setOpen(false)}
              />
            </div>
          ) : (
            <div className="px-2.5 pt-1.5 pb-2 border-b border-white/[0.1]">
              <div className="text-xs font-semibold text-[#F3F4F6]">Меню</div>
              {userName && (
                <div className="mt-0.5 truncate text-[11px] text-[#9CA3AF]">{userName}</div>
              )}
            </div>
          )}

          {onOpenMyProfile && (
            <div className="py-1 border-b border-white/[0.07]">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setOpen(false);
                  onOpenMyProfile();
                }}
                className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs text-[#F3F4F6] active:bg-white/[0.1] md:hover:bg-white/[0.05] transition-colors cursor-pointer"
              >
                <User className="h-4 w-4 text-[#7DD3FC]" />
                <span>Мой профиль</span>
              </button>
            </div>
          )}

          <div className="py-1.5 space-y-0.5">
            <ToggleRow
              icon={<PurpleGhostIcon className="h-[18px] w-[18px]" active={ghost.hideOnline} />}
              title="Не показывать «В сети»"
              subtitle="Всегда офлайн, скрывает набор текста"
              enabled={ghost.hideOnline}
              onClick={() => toggle('hideOnline')}
            />
            <ToggleRow
              icon={<EyeOff className="h-4 w-4" />}
              title="Не читать сообщения"
              subtitle="Чтение только по кнопке «Прочитать»"
              enabled={ghost.hideRead}
              onClick={() => toggle('hideRead')}
            />
            <ToggleRow
              icon={<Keyboard className="h-4 w-4" />}
              title='Скрыть "печатает..."'
              subtitle="Не отправлять статус набора"
              enabled={ghost.hideTyping}
              onClick={() => toggle('hideTyping')}
            />
            <ToggleRow
              icon={<History className="h-4 w-4" />}
              title="Не палить просмотр историй"
              subtitle="Не отправлять отметку ReadStories"
              enabled={Boolean(ghost.hideStoriesRead)}
              onClick={() => toggle('hideStoriesRead')}
            />
            <ToggleRow
              icon={<Headphones className="h-4 w-4" />}
              title="Анти-«прослушка»"
              subtitle="Не отмечать голосовые и кружки"
              enabled={Boolean(ghost.hideMediaListen)}
              onClick={() => toggle('hideMediaListen')}
            />
          </div>

          <div className="my-1 h-px bg-white/[0.07]" />

          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onClearAntiDelete();
                setOpen(false);
              }}
              className="flex min-h-[42px] w-full items-center justify-between rounded-lg px-2.5 text-left text-xs text-[#D1D5DB] active:bg-white/[0.1] md:hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Trash2 className="h-4 w-4 text-[#9CA3AF]" />
                <span>Очистить Anti-Delete кэш</span>
              </span>
              <span className="font-mono-num text-[11px] text-[#6B7280]">{deletedCount}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('medium');
                setOpen(false);
                onLogout();
              }}
              className="tap-bounce flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs text-red-300 active:bg-red-500/20 md:hover:bg-red-500/10 transition-colors cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              <span>Выйти из аккаунта</span>
            </button>
          </div>
          </div>
        </>
      )}
    </div>
  );
};

interface ToggleRowProps {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  enabled: boolean;
  onClick: () => void;
}

const ToggleRow: React.FC<ToggleRowProps> = ({icon, title, subtitle, enabled, onClick}) => (
  <button
    type="button"
    onClick={onClick}
    className="tap-bounce flex min-h-[46px] w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors active:bg-white/[0.1] md:hover:bg-white/[0.05] cursor-pointer"
  >
    <div className="flex items-start gap-2.5 min-w-0">
      <span className={`mt-0.5 shrink-0 ${enabled ? 'text-[#7DD3FC]' : 'text-[#6B7280]'}`}>
        {icon}
      </span>
      <div className="min-w-0">
        <div className="truncate text-xs font-medium text-[#F3F4F6]">{title}</div>
        <div className="truncate text-[11px] text-[#6B7280]">{subtitle}</div>
      </div>
    </div>
    <span
      className={`relative h-[18px] w-8 shrink-0 rounded-full transition-colors ${
        enabled ? 'bg-[rgba(14,116,144,0.75)] ring-1 ring-[rgba(56,189,248,0.45)]' : 'bg-white/[0.12]'
      }`}
    >
      <span
        className={`absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white transition-transform ${
          enabled ? 'translate-x-[16px]' : 'translate-x-[2px]'
        }`}
      />
    </span>
  </button>
);
