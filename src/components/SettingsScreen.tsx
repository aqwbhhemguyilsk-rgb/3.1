import React, {useEffect, useState} from 'react';
import {
  ArrowLeft,
  AudioWaveform,
  Ban,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Database,
  EyeOff,
  Folder,
  Gift,
  Globe,
  Heart,
  Info,
  KeyRound,
  Keyboard,
  Lock,
  LogOut,
  MonitorSmartphone,
  RefreshCw,
  Settings,
  ShieldCheck,
  Star,
  Store,
  Trash2,
  Users,
  Volume2,
} from 'lucide-react';
import type {
  AccountDialogFilter,
  ActiveSession,
  AppTheme,
  ChatDialog,
  GhostSettings,
  LunaClientSettings,
  SavedAccount,
  UserProfile,
} from '../types/telegram';
import {
  formatBytes,
  getStorageStats,
  type StorageStats,
} from '../services/androidMediaCache';
import {fetchStarsBalance, telegramService} from '../services/telegramClient';
import {hapticSelection, isGlobalMuted, pushBackHandler} from '../utils/native';
import {
  LANGUAGE_OPTIONS,
  getLanguageOption,
  translate,
  useLanguage,
  type AppLanguage,
} from '../utils/i18n';
import {AccountSwitcher} from './AccountSwitcher';
import {Avatar} from './Avatar';
import {BrandName, CLIENT_LOGO_SRC} from './BetaModal';
import {AppearanceView} from './AppearanceView';
import {BlockedUsersView} from './BlockedUsersView';
import {DataStorageView} from './DataStorageView';
import {DevicesView} from './DevicesView';
import {FoldersSettingsView} from './FoldersSettingsView';
import {GeneralSettingsView} from './GeneralSettingsView';
import {KeyboardShortcutsView} from './KeyboardShortcutsView';
import {LunaClientSettingsView} from './LunaClientSettingsView';
import {NotificationsSettingsView} from './NotificationsSettingsView';
import {PasscodeSettingsView} from './PasscodeSettingsView';
import {PrivacySecurityView} from './PrivacySecurityView';
import {PurpleGhostIcon} from './PurpleGhostIcon';
import {SpeakersCameraView} from './SpeakersCameraView';
import {StickersEmojiSettingsView} from './StickersEmojiSettingsView';
import {TelegramBusinessView, TelegramPremiumView} from './TelegramExtrasView';
import {TwoFactorSettingsView} from './TwoFactorSettingsView';
import {VoiceModSettingsView} from './VoiceModSettingsView';
import {
  getVoiceModPreset,
  loadVoiceModSettings,
  saveVoiceModSettings,
  subscribeVoiceMod,
} from '../services/voiceModService';
import {isPasscodeEnabled} from '../services/passcodeService';
import {TgStarIcon} from './TgEmoji';
import {
  TgBadge,
  TgSettingsGroup,
  TgSettingsRow,
  TgSettingsToggleRow,
  TgSubViewShell,
} from './settings/SettingsPrimitives';

interface SettingsScreenProps {
  theme: AppTheme;
  lunaSettings: LunaClientSettings;
  ghost: GhostSettings;
  deletedCount: number;
  userProfile?: UserProfile;
  accounts?: SavedAccount[];
  activeAccountId?: string | null;
  maxAccounts?: number;
  switchingAccountId?: string | null;
  onBack: () => void;
  onSetTheme: (next: AppTheme) => void;
  onLunaSettingsChange: (next: LunaClientSettings) => void;
  onGhostChange: (next: GhostSettings) => void;
  onClearAntiDelete: () => void;
  onSwitchAccount?: (accountId: string) => void;
  onAddAccount?: () => void;
  onRemoveAccount?: (accountId: string) => void;
  onLogout: () => void;
  onOpenSavedMessages?: () => void;
  onOpenBetaModal?: () => void;
  onOpenProfile?: () => void;
  onOpenStars?: (balance?: number, initialTab?: 'gifts' | 'history') => void;
  onNotify?: (msg: string) => void;
  blockedIds?: Set<string>;
  blockedCount?: number;
  onBlockStatusChanged?: (peerId: string, blocked: boolean) => void;
  onBlockedTotalCountChange?: (count: number) => void;
  appVersion?: string;
  checkingUpdate?: boolean;
  updateAvailableVersion?: string | null;
  onCheckForUpdate?: () => void;
  folders?: AccountDialogFilter[];
  dialogsForFolders?: ChatDialog[];
  onFoldersChange?: (next: AccountDialogFilter[]) => void;
  onRefreshFolders?: () => Promise<AccountDialogFilter[] | null>;
  onLockApp?: () => void;
}

type SettingsSubView =
  | 'main'
  | 'notifications'
  | 'storage'
  | 'privacyHub'
  | 'privacy'
  | 'blocked'
  | 'passcode'
  | 'twoFactor'
  | 'general'
  | 'appearance'
  | 'folders'
  | 'stickers'
  | 'speakers'
  | 'devices'
  | 'language'
  | 'shortcuts'
  | 'premium'
  | 'business'
  | 'voicemod'
  | 'luna';

function formatStarsBalanceCompact(value: number | null): string {
  if (value === null) return '';
  if (Number.isInteger(value)) return value.toLocaleString('en-US');
  return value.toFixed(1).replace(/\.0$/, '');
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  theme,
  lunaSettings,
  ghost,
  deletedCount,
  userProfile,
  accounts = [],
  activeAccountId = null,
  maxAccounts = 5,
  switchingAccountId = null,
  onBack,
  onSetTheme,
  onLunaSettingsChange,
  onGhostChange,
  onClearAntiDelete,
  onSwitchAccount,
  onAddAccount,
  onRemoveAccount,
  onLogout,
  onOpenBetaModal,
  onOpenProfile,
  onOpenStars,
  onNotify,
  blockedIds,
  blockedCount = 0,
  onBlockStatusChanged,
  onBlockedTotalCountChange,
  appVersion = '1.0.0',
  checkingUpdate = false,
  updateAvailableVersion = null,
  onCheckForUpdate,
  folders = [],
  dialogsForFolders = [],
  onFoldersChange,
  onRefreshFolders,
  onLockApp,
}) => {
  const {lang, setLanguage, t} = useLanguage();
  const activeLanguage = getLanguageOption(lang);
  const [subView, setSubView] = useState<SettingsSubView>('main');
  const [accountsExpanded, setAccountsExpanded] = useState(false);
  const [passcodeActive, setPasscodeActive] = useState<boolean>(() => isPasscodeEnabled());
  const [twoFactorEnabled, setTwoFactorEnabled] = useState<boolean | null>(null);
  const [sessionsCache, setSessionsCache] = useState<ActiveSession[] | null>(null);
  const [storageStats, setStorageStats] = useState<StorageStats | null>(null);
  const [starsBalance, setStarsBalance] = useState<number | null>(null);
  const [voiceModState, setVoiceModState] = useState(() => loadVoiceModSettings());

  useEffect(() => subscribeVoiceMod(setVoiceModState), []);

  useEffect(() => {
    let cancelled = false;
    telegramService.getActiveSessions().then((list) => {
      if (!cancelled && list.length > 0) {
        setSessionsCache(list);
      }
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeAccountId]);

  useEffect(() => {
    let cancelled = false;
    telegramService
      .getTwoFactorStatus()
      .then((status) => {
        if (!cancelled) setTwoFactorEnabled(status.hasPassword);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeAccountId]);

  useEffect(() => {
    let cancelled = false;
    const client = telegramService.getRawClient();
    if (!client) return;
    fetchStarsBalance(client).then((bal) => {
      if (!cancelled) setStarsBalance(bal);
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeAccountId]);

  useEffect(() => {
    if (subView !== 'main') return;
    let cancelled = false;
    const runtimeExtras = telegramService.estimateRuntimeMediaCacheBytes();
    void getStorageStats(runtimeExtras).then((stats) => {
      if (!cancelled) setStorageStats(stats);
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [subView, activeAccountId]);

  useEffect(() => {
    if (subView === 'main') return;
    return pushBackHandler(() => {
      if (subView === 'privacy' || subView === 'blocked' || subView === 'passcode') {
        setSubView('privacyHub');
      } else {
        setSubView('main');
      }
      return true;
    });
  }, [subView]);

  const toggleGhost = (key: keyof GhostSettings) => {
    onGhostChange({...ghost, [key]: !ghost[key]});
  };

  if (subView === 'notifications') {
    return (
      <NotificationsSettingsView
        onBack={() => setSubView('main')}
        onNotify={onNotify}
      />
    );
  }

  if (subView === 'storage') {
    return (
      <DataStorageView
        onBack={() => setSubView('main')}
        onStatsChange={setStorageStats}
        onNotify={onNotify}
      />
    );
  }

  if (subView === 'privacy') {
    return (
      <PrivacySecurityView
        onBack={() => setSubView('privacyHub')}
        onNotify={onNotify}
      />
    );
  }

  if (subView === 'blocked') {
    return (
      <BlockedUsersView
        blockedIds={blockedIds}
        onBlockStatusChanged={onBlockStatusChanged}
        onTotalCountChange={onBlockedTotalCountChange}
        onBack={() => setSubView('privacyHub')}
        onNotify={onNotify}
      />
    );
  }

  if (subView === 'passcode') {
    return (
      <PasscodeSettingsView
        onBack={() => setSubView('privacyHub')}
        onLockNow={() => onLockApp?.()}
        onConfigChange={(cfg) => setPasscodeActive(cfg.enabled)}
        onNotify={onNotify}
      />
    );
  }

  if (subView === 'twoFactor') {
    return (
      <TwoFactorSettingsView
        onBack={() => setSubView('privacyHub')}
        onStatusChange={(status) => setTwoFactorEnabled(status.hasPassword)}
        onNotify={onNotify}
      />
    );
  }

  if (subView === 'privacyHub') {
    return (
      <TgSubViewShell
        title={t('settings.privacyHub.title')}
        onBack={() => setSubView('main')}
      >
        <TgSettingsGroup title="Безопасность аккаунта">
          <TgSettingsRow
            badge={
              <TgBadge color="slate">
                <ShieldCheck className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title="Приватность Telegram"
            subtitle="Активность, телефон, фото, звонки и пересылка"
            showChevron
            onClick={() => setSubView('privacy')}
          />
          <TgSettingsRow
            badge={
              <TgBadge color="green">
                <Lock className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title="Код-пароль"
            subtitle="Локальная блокировка и автоблокировка"
            value={passcodeActive ? 'Вкл' : 'Выкл'}
            showChevron
            onClick={() => setSubView('passcode')}
          />
          <TgSettingsRow
            badge={
              <TgBadge color="blue">
                <KeyRound className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title="Облачный пароль (2FA)"
            subtitle="Двухэтапная аутентификация и почта восстановления"
            value={twoFactorEnabled === null ? undefined : twoFactorEnabled ? 'Вкл' : 'Выкл'}
            showChevron
            onClick={() => setSubView('twoFactor')}
          />
          <TgSettingsRow
            badge={
              <TgBadge color="red">
                <Ban className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title="Чёрный список"
            subtitle="Заблокированные пользователи и боты"
            value={blockedCount > 0 ? blockedCount : undefined}
            showChevron
            onClick={() => setSubView('blocked')}
          />
          <TgSettingsRow
            badge={
              <TgBadge color="blue">
                <MonitorSmartphone className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title={t('settings.devices.title')}
            subtitle={t('settings.devices.subtitle')}
            value={sessionsCache && sessionsCache.length > 0 ? sessionsCache.length : undefined}
            showChevron
            onClick={() => setSubView('devices')}
          />
        </TgSettingsGroup>

        <TgSettingsGroup
          title={t('settings.section.privacy')}
          footer="Режим невидимки работает локально в Luna и не требует подписки Telegram Premium."
        >
          <TgSettingsToggleRow
            badge={
              <span className="tg-settings-badge bg-[#272038]">
                <PurpleGhostIcon className="h-[17px] w-[17px]" active={ghost.hideOnline} />
              </span>
            }
            title={t('settings.ghost.hideOnline.title')}
            subtitle={t('settings.ghost.hideOnline.subtitle')}
            checked={ghost.hideOnline}
            onToggle={() => toggleGhost('hideOnline')}
          />
          <TgSettingsToggleRow
            badge={
              <TgBadge color="indigo">
                <EyeOff className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title={t('settings.ghost.hideRead.title')}
            subtitle={t('settings.ghost.hideRead.subtitle')}
            checked={ghost.hideRead}
            onToggle={() => toggleGhost('hideRead')}
          />
          <TgSettingsToggleRow
            badge={
              <TgBadge color="purple">
                <Keyboard className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title={t('settings.ghost.hideTyping.title')}
            subtitle={t('settings.ghost.hideTyping.subtitle')}
            checked={ghost.hideTyping}
            onToggle={() => toggleGhost('hideTyping')}
          />
          <TgSettingsRow
            badge={
              <TgBadge color="orange">
                <Trash2 className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title={t('settings.ghost.clearAntiDelete')}
            value={deletedCount}
            showChevron
            onClick={onClearAntiDelete}
          />
        </TgSettingsGroup>
      </TgSubViewShell>
    );
  }

  if (subView === 'general') {
    return (
      <GeneralSettingsView
        theme={theme}
        lunaSettings={lunaSettings}
        deletedCount={deletedCount}
        appVersion={appVersion}
        checkingUpdate={checkingUpdate}
        updateAvailableVersion={updateAvailableVersion}
        onSetTheme={onSetTheme}
        onLunaSettingsChange={onLunaSettingsChange}
        onClearAntiDelete={onClearAntiDelete}
        onOpenLunaSettings={() => setSubView('luna')}
        onOpenAppearance={() => setSubView('appearance')}
        onCheckForUpdate={onCheckForUpdate}
        onOpenBetaModal={onOpenBetaModal}
        onBack={() => setSubView('main')}
      />
    );
  }

  if (subView === 'appearance') {
    return (
      <AppearanceView
        onBack={() => setSubView('main')}
        onNotify={onNotify}
      />
    );
  }

  if (subView === 'folders') {
    return (
      <FoldersSettingsView
        folders={folders}
        dialogs={dialogsForFolders}
        onFoldersChange={(next) => onFoldersChange?.(next)}
        onRefreshFolders={onRefreshFolders}
        onBack={() => setSubView('main')}
        onNotify={onNotify}
      />
    );
  }

  if (subView === 'stickers') {
    return (
      <StickersEmojiSettingsView
        onBack={() => setSubView('main')}
        onOpenAppearance={() => setSubView('appearance')}
        onNotify={onNotify}
      />
    );
  }

  if (subView === 'speakers') {
    return (
      <SpeakersCameraView
        onBack={() => setSubView('main')}
        onNotify={onNotify}
      />
    );
  }

  if (subView === 'devices') {
    return (
      <DevicesView
        initialSessions={sessionsCache}
        onSessionsChange={setSessionsCache}
        onBack={() => setSubView('main')}
        onNotify={onNotify}
      />
    );
  }

  if (subView === 'shortcuts') {
    return <KeyboardShortcutsView onBack={() => setSubView('main')} />;
  }

  if (subView === 'premium') {
    return (
      <TelegramPremiumView
        isPremium={Boolean(userProfile?.isPremium)}
        onBack={() => setSubView('main')}
      />
    );
  }

  if (subView === 'business') {
    return (
      <TelegramBusinessView
        isPremium={Boolean(userProfile?.isPremium)}
        onBack={() => setSubView('main')}
      />
    );
  }

  if (subView === 'voicemod') {
    return (
      <VoiceModSettingsView
        onBack={() => setSubView('main')}
        onNotify={onNotify}
      />
    );
  }

  if (subView === 'luna') {
    return (
      <LunaClientSettingsView
        theme={theme}
        settings={lunaSettings}
        ghost={ghost}
        deletedCount={deletedCount}
        dialogs={dialogsForFolders}
        isPremium={Boolean(userProfile?.isPremium)}
        onSetTheme={onSetTheme}
        onSettingsChange={onLunaSettingsChange}
        onGhostChange={onGhostChange}
        onClearAntiDelete={onClearAntiDelete}
        onNotify={onNotify}
        onBack={() => setSubView('main')}
      />
    );
  }

  const handleSelectLanguage = (next: AppLanguage) => {
    hapticSelection();
    setLanguage(next);
    onNotify?.(translate(next, 'settings.language.changed'));
  };

  if (subView === 'language') {
    return (
      <TgSubViewShell title={t('settings.language.header')} onBack={() => setSubView('main')}>
        <TgSettingsGroup
          title={t('settings.language.section')}
          footer={t('settings.language.hint')}
        >
          {LANGUAGE_OPTIONS.map((option) => {
            const isSelected = lang === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleSelectLanguage(option.id)}
                className="tg-settings-row"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-[12px] font-bold tracking-wide ${
                      isSelected
                        ? 'bg-[#9466E8] text-white'
                        : 'bg-white/[0.08] text-[#CBD5E1]'
                    }`}
                  >
                    {option.codeBadge}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[14.5px] font-medium text-[#F3F4F6]">
                      {option.nativeName}
                    </div>
                    <div className="truncate text-[11.5px] text-[#8E95A2]">
                      {option.localeNames[lang]}
                    </div>
                  </div>
                </div>
                {isSelected && <Check className="h-4 w-4 shrink-0 text-[#38BDF8] stroke-[2.6]" />}
              </button>
            );
          })}
        </TgSettingsGroup>
      </TgSubViewShell>
    );
  }

  const activeAccount = accounts.find((a) => a.id === activeAccountId);
  const displayName =
    [
      userProfile?.firstName || activeAccount?.firstName,
      userProfile?.lastName || activeAccount?.lastName,
    ]
      .filter(Boolean)
      .join(' ')
      .trim() ||
    userProfile?.username ||
    activeAccount?.username ||
    'Telegram';
  const displayUsername = userProfile?.username || activeAccount?.username || '';
  const displayPhone = userProfile?.phone || activeAccount?.phone || activeAccount?.phoneNumber || '';
  const muted = isGlobalMuted();

  return (
    <aside className="glass-panel flex h-full w-full flex-col border-r safe-pt safe-pl animate-modal-in">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-2.5">
        <button
          type="button"
          onClick={onBack}
          aria-label={t('common.backToChats')}
          className="dark-glass-btn tap-bounce flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#7DD3FC] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          <span>{t('common.back')}</span>
        </button>

        <h1 className="truncate text-[15px] font-semibold text-[#F3F4F6]">
          {t('settings.title')}
        </h1>

        <div className="w-[66px]" />
      </div>

      {/* Scrollable Telegram-style grouped settings */}
      <div className="flex-1 overflow-y-auto px-3.5 pt-3.5 pb-[106px] space-y-3.5 tg-scroll">
        {/* Profile Header + Expandable Multi-Account Switcher */}
        <section className="space-y-2">
          <div className="tg-settings-group">
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                if (onOpenProfile) {
                  onOpenProfile();
                } else {
                  setAccountsExpanded((v) => !v);
                }
              }}
              className="tg-settings-row !py-3"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar
                  id={userProfile?.id || activeAccountId || 'me'}
                  title={displayName}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[15.5px] font-semibold text-[#F5F5F7]">
                      {displayName}
                    </span>
                    {userProfile?.isPremium && (
                      <Star className="h-3.5 w-3.5 shrink-0 fill-[#9B63FA] text-[#9B63FA]" />
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[12px] text-[#8E95A2]">
                    {displayPhone || (displayUsername ? `@${displayUsername}` : '')}
                    {displayPhone && displayUsername ? ` · @${displayUsername}` : ''}
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#6B7280]" />
            </button>

            {(accounts.length > 0 || onAddAccount || onSwitchAccount) && (
              <button
                type="button"
                onClick={() => {
                  hapticSelection();
                  setAccountsExpanded((v) => !v);
                }}
                className="tg-settings-row !min-h-[42px] !py-2"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <TgBadge color="slate" className="!h-[28px] !w-[28px] !rounded-[8px]">
                    <Users className="h-4 w-4" />
                  </TgBadge>
                  <span className="truncate text-[13.5px] text-[#E5E7EB]">
                    {t('settings.accounts.manage')}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="tg-settings-value font-mono-num">
                    {accounts.length}/{maxAccounts}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 text-[#6B7280] transition-transform duration-150 ${
                      accountsExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </div>
              </button>
            )}
          </div>

          {accountsExpanded && (accounts.length > 0 || onAddAccount || onSwitchAccount) && (
            <AccountSwitcher
              accounts={accounts}
              activeAccountId={activeAccountId}
              maxAccounts={maxAccounts}
              switchingAccountId={switchingAccountId}
              onSwitchAccount={onSwitchAccount}
              onAddAccount={onAddAccount}
              onRemoveAccount={onRemoveAccount}
            />
          )}
        </section>

        {/* Block 1: Main Telegram Settings (exact order & badge colors matching screenshot 1) */}
        <TgSettingsGroup>
          <TgSettingsRow
            badge={
              <TgBadge color="red">
                <Bell className="h-[17px] w-[17px] fill-white" />
              </TgBadge>
            }
            title={t('settings.notifications.title')}
            value={muted ? 'Выкл' : undefined}
            onClick={() => setSubView('notifications')}
          />

          <TgSettingsRow
            badge={
              <TgBadge color="green">
                <Database className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title={t('settings.storage.title')}
            value={
              storageStats && storageStats.totalBytes > 0
                ? formatBytes(storageStats.totalBytes)
                : undefined
            }
            onClick={() => setSubView('storage')}
          />

          <TgSettingsRow
            badge={
              <TgBadge color="slate">
                <KeyRound className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title={t('settings.privacyHub.title')}
            value={passcodeActive ? '🔒' : undefined}
            onClick={() => setSubView('privacyHub')}
          />

          <TgSettingsRow
            badge={
              <TgBadge color="slate">
                <Settings className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title={t('settings.general.title')}
            onClick={() => setSubView('general')}
          />

          <TgSettingsRow
            badge={
              <TgBadge color="blue">
                <Folder className="h-[17px] w-[17px] fill-white" />
              </TgBadge>
            }
            title={t('settings.folders.title')}
            value={folders.length > 0 ? folders.length : undefined}
            onClick={() => setSubView('folders')}
          />

          <TgSettingsRow
            badge={
              <TgBadge color="pink">
                <Heart className="h-[17px] w-[17px] fill-white" />
              </TgBadge>
            }
            title={t('settings.stickers.title')}
            onClick={() => setSubView('stickers')}
          />

          <TgSettingsRow
            badge={
              <TgBadge color="green">
                <Volume2 className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title={t('settings.speakers.title')}
            onClick={() => setSubView('speakers')}
          />

          <TgSettingsRow
            badge={
              <TgBadge color="blue">
                <MonitorSmartphone className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title={t('settings.devices.title')}
            value={sessionsCache && sessionsCache.length > 0 ? sessionsCache.length : undefined}
            onClick={() => setSubView('devices')}
          />

          <TgSettingsRow
            badge={
              <TgBadge color="purple">
                <Globe className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title={t('settings.language.title')}
            value={activeLanguage.nativeName}
            onClick={() => setSubView('language')}
          />

          <TgSettingsRow
            badge={
              <TgBadge color="orange">
                <Keyboard className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title={t('settings.shortcuts.title')}
            onClick={() => setSubView('shortcuts')}
          />
        </TgSettingsGroup>

        {/* Block 2: Telegram Premium, Business, Stars & Gift (exact order & badge colors matching screenshot 2) */}
        <TgSettingsGroup>
          <TgSettingsRow
            badge={
              <TgBadge color="premium">
                <Star className="h-[17px] w-[17px] fill-white" />
              </TgBadge>
            }
            title={t('settings.premium.title')}
            value={userProfile?.isPremium ? 'Вкл' : undefined}
            onClick={() => setSubView('premium')}
          />

          <TgSettingsRow
            badge={
              <TgBadge color="green">
                <Store className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title={t('settings.business.title')}
            onClick={() => setSubView('business')}
          />

          <TgSettingsRow
            badge={
              <TgBadge color="gold">
                <TgStarIcon variant="white" className="h-[18px] w-[18px]" />
              </TgBadge>
            }
            title={t('settings.stars.title')}
            value={
              starsBalance !== null ? (
                <span className="inline-flex items-center gap-1">
                  <TgStarIcon variant="gold" className="h-3.5 w-3.5" />
                  <span>{formatStarsBalanceCompact(starsBalance)}</span>
                </span>
              ) : undefined
            }
            onClick={() => onOpenStars?.(starsBalance ?? undefined, 'history')}
          />

          <TgSettingsRow
            badge={
              <TgBadge color="orange">
                <Gift className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title={t('settings.gift.title')}
            onClick={() => onOpenStars?.(starsBalance ?? undefined, 'gifts')}
          />
        </TgSettingsGroup>

        {/* Block 2.5: Dedicated Voice Mod Section */}
        <TgSettingsGroup
          title="Войс мод"
          footer="Работает в голосовых, звонках и видеочатах. Кружочки не изменяются."
        >
          <TgSettingsToggleRow
            badge={
              <TgBadge color="purple">
                <AudioWaveform className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title="Войс мод (изменение голоса)"
            subtitle={
              voiceModState.enabled
                ? `Пресет: ${getVoiceModPreset(voiceModState.preset).label}`
                : 'Выключен'
            }
            checked={voiceModState.enabled}
            onToggle={() => {
              const next = saveVoiceModSettings({enabled: !voiceModState.enabled});
              setVoiceModState(next);
            }}
          />
          <TgSettingsRow
            badge={
              <TgBadge color="indigo">
                <Volume2 className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title="Настроить эффекты голоса"
            subtitle="Пресеты, тон, эхо и тест микрофона"
            value={voiceModState.enabled ? getVoiceModPreset(voiceModState.preset).label : undefined}
            showChevron
            onClick={() => setSubView('voicemod')}
          />
        </TgSettingsGroup>

        {/* Block 3: Luna Client Exclusive Features */}
        <TgSettingsGroup title="Luna Client">
          <TgSettingsRow
            badge={
              <span className="inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center overflow-hidden rounded-[9px] bg-[#0e0e0f] ring-1 ring-amber-200/20">
                <img
                  src={CLIENT_LOGO_SRC}
                  alt="Luna"
                  className="h-full w-full object-cover"
                />
              </span>
            }
            title="Luna Client Settings"
            subtitle={t('settings.client.subtitle')}
            showChevron
            onClick={() => setSubView('luna')}
          />
          <TgSettingsToggleRow
            badge={
              <span className="tg-settings-badge bg-[#272038]">
                <PurpleGhostIcon
                  className="h-[17px] w-[17px]"
                  active={ghost.hideOnline || ghost.hideRead || ghost.hideTyping}
                />
              </span>
            }
            title="Режим невидимки"
            subtitle="Скрыть статус «В сети»"
            checked={ghost.hideOnline}
            onToggle={() => toggleGhost('hideOnline')}
          />
          {onCheckForUpdate && (
            <TgSettingsRow
              badge={
                <TgBadge color="gold">
                  <RefreshCw className={`h-[16px] w-[16px] ${checkingUpdate ? 'animate-spin' : ''}`} />
                </TgBadge>
              }
              title="Проверить обновления"
              value={updateAvailableVersion ? `v${updateAvailableVersion}` : `v${appVersion}`}
              disabled={checkingUpdate}
              onClick={onCheckForUpdate}
            />
          )}
          <TgSettingsRow
            badge={
              <TgBadge color="slate">
                <Info className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title={`${t('settings.version.client')} «Luna»`}
            value={`v${appVersion}`}
            onClick={onOpenBetaModal}
          />
        </TgSettingsGroup>

        {/* Block 4: Logout */}
        <TgSettingsGroup>
          <TgSettingsRow
            badge={
              <TgBadge color="red">
                <LogOut className="h-[16px] w-[16px]" />
              </TgBadge>
            }
            title={t('settings.logout')}
            danger
            onClick={onLogout}
          />
        </TgSettingsGroup>

        <div className="px-2 pb-1 text-center text-[11px] text-[#6B7280]">
          <BrandName /> · MTProto · v{appVersion}
        </div>
      </div>
    </aside>
  );
};
