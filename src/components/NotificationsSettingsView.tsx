import React, {useEffect, useState} from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  Eye,
  Megaphone,
  MessageCircle,
  Users,
  Vibrate,
  Volume2,
} from 'lucide-react';
import {
  MUTE_FOREVER_VALUE,
  formatMuteRemaining,
  getGlobalMuteUntil,
  hapticSelection,
  isGlobalMuted,
  isNativePlatform,
  requestWebNotificationPermission,
  setGlobalMuteUntil,
} from '../utils/native';
import {
  loadClientCustomization,
  saveClientCustomization,
} from '../utils/clientCustomization';
import {
  loadNotificationPrefs,
  playTestNotificationSound,
  saveNotificationPrefs,
  type NotificationPrefs,
} from '../utils/settingsPrefs';
import {
  TgBadge,
  TgSettingsGroup,
  TgSettingsRow,
  TgSettingsToggleRow,
  TgSubViewShell,
} from './settings/SettingsPrimitives';

interface NotificationsSettingsViewProps {
  onBack: () => void;
  onNotify?: (msg: string) => void;
}

const MUTE_PRESETS: Array<{label: string; durationMs: number | 'forever' | 'off'}> = [
  {label: 'Включить', durationMs: 'off'},
  {label: '1 час', durationMs: 3600 * 1000},
  {label: '8 часов', durationMs: 8 * 3600 * 1000},
  {label: '2 дня', durationMs: 48 * 3600 * 1000},
  {label: 'Навсегда', durationMs: 'forever'},
];

export const NotificationsSettingsView: React.FC<NotificationsSettingsViewProps> = ({
  onBack,
  onNotify,
}) => {
  const [muteUntil, setMuteUntil] = useState<number>(() => getGlobalMuteUntil());
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => loadNotificationPrefs());
  const [hapticsEnabled, setHapticsEnabled] = useState<boolean>(
    () => loadClientCustomization().hapticsEnabled
  );
  const [browserPerm, setBrowserPerm] = useState<NotificationPermission | 'unsupported'>(() => {
    if (isNativePlatform()) return 'granted';
    if (typeof Notification === 'undefined') return 'unsupported';
    return Notification.permission;
  });

  useEffect(() => {
    const id = window.setInterval(() => {
      setMuteUntil(getGlobalMuteUntil());
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

  const muted = isGlobalMuted();
  const remaining = muted ? formatMuteRemaining(muteUntil) : '';

  const updatePrefs = (patch: Partial<NotificationPrefs>) => {
    setPrefs((curr) => {
      const next = {...curr, ...patch};
      saveNotificationPrefs(next);
      return next;
    });
  };

  const handleToggleMaster = () => {
    if (muted) {
      setGlobalMuteUntil(0);
      setMuteUntil(0);
      onNotify?.('Уведомления включены');
      if (!isNativePlatform() && typeof Notification !== 'undefined' && Notification.permission === 'default') {
        void requestWebNotificationPermission().then(() => {
          setBrowserPerm(Notification.permission);
        });
      }
    } else {
      setGlobalMuteUntil(MUTE_FOREVER_VALUE);
      setMuteUntil(MUTE_FOREVER_VALUE);
      onNotify?.('Все уведомления отключены');
    }
  };

  const handleSelectMutePreset = (preset: (typeof MUTE_PRESETS)[number]) => {
    hapticSelection();
    if (preset.durationMs === 'off') {
      setGlobalMuteUntil(0);
      setMuteUntil(0);
      onNotify?.('Уведомления включены');
      return;
    }
    const next =
      preset.durationMs === 'forever'
        ? MUTE_FOREVER_VALUE
        : Date.now() + preset.durationMs;
    setGlobalMuteUntil(next);
    setMuteUntil(next);
    onNotify?.(`Уведомления отключены: ${preset.label}`);
  };

  const handleRequestPermission = async () => {
    if (isNativePlatform() || typeof Notification === 'undefined') return;
    await requestWebNotificationPermission();
    setBrowserPerm(Notification.permission);
    if (Notification.permission === 'granted') {
      onNotify?.('Системные уведомления разрешены');
    } else if (Notification.permission === 'denied') {
      onNotify?.('Уведомления заблокированы в настройках браузера');
    }
  };

  const handleToggleHaptics = () => {
    const next = !hapticsEnabled;
    setHapticsEnabled(next);
    saveClientCustomization({hapticsEnabled: next});
  };

  return (
    <TgSubViewShell title="Уведомления и звуки" onBack={onBack}>
      <div className="flex flex-col items-center px-3 py-2 text-center">
        <span
          className={`mb-2.5 flex h-14 w-14 items-center justify-center rounded-[18px] text-white shadow-lg ${
            muted ? 'bg-[#525B69]' : 'bg-[#F0544F]'
          }`}
        >
          {muted ? <BellOff className="h-7 w-7" /> : <Bell className="h-7 w-7" />}
        </span>
        <p className="text-[12.5px] leading-relaxed text-[#9CA3AF]">
          {muted
            ? `Уведомления временно заглушены${remaining ? ` (${remaining})` : ''}`
            : 'Настройте показ уведомлений, звук и виброотклик'}
        </p>
      </div>

      <TgSettingsGroup title="Общие уведомления">
        <TgSettingsToggleRow
          badge={
            <TgBadge color={muted ? 'slate' : 'red'}>
              {muted ? <BellOff className="h-[17px] w-[17px]" /> : <Bell className="h-[17px] w-[17px]" />}
            </TgBadge>
          }
          title="Уведомления приложения"
          subtitle={muted ? 'Все уведомления выключены' : 'Показывать входящие сообщения'}
          checked={!muted}
          onToggle={handleToggleMaster}
        />

        {!isNativePlatform() && browserPerm !== 'unsupported' && browserPerm !== 'granted' && (
          <TgSettingsRow
            badge={
              <TgBadge color="orange">
                <BellRing className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title="Разрешение браузера"
            subtitle={
              browserPerm === 'denied'
                ? 'Заблокировано в настройках сайта'
                : 'Нажмите, чтобы разрешить всплывающие уведомления'
            }
            value={browserPerm === 'denied' ? 'Запрещено' : 'Запросить'}
            showChevron
            onClick={() => void handleRequestPermission()}
          />
        )}

        <div className="relative px-3.5 py-3 tg-settings-divider-item">
          <div className="mb-2 text-[12px] font-medium text-[#9CA3AF]">
            Отключить звук на время
          </div>
          <div className="flex flex-wrap gap-1.5">
            {MUTE_PRESETS.map((preset) => {
              const isActive =
                (preset.durationMs === 'off' && !muted) ||
                (preset.durationMs === 'forever' && muted && muteUntil >= MUTE_FOREVER_VALUE - 1000);
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => handleSelectMutePreset(preset)}
                  className={`tap-bounce rounded-xl border px-2.5 py-1.5 text-[12px] font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'border-sky-400/50 bg-sky-500/20 text-[#7DD3FC]'
                      : 'border-white/[0.1] bg-white/[0.04] text-[#D1D5DB] hover:bg-white/[0.08]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      </TgSettingsGroup>

      <TgSettingsGroup
        title="Типы чатов"
        footer="Настройки применяются к новым входящим уведомлениям на этом устройстве."
      >
        <TgSettingsToggleRow
          badge={
            <TgBadge color="blue">
              <MessageCircle className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Личные чаты"
          checked={prefs.privateChats}
          onToggle={() => updatePrefs({privateChats: !prefs.privateChats})}
        />
        <TgSettingsToggleRow
          badge={
            <TgBadge color="green">
              <Users className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Группы"
          checked={prefs.groups}
          onToggle={() => updatePrefs({groups: !prefs.groups})}
        />
        <TgSettingsToggleRow
          badge={
            <TgBadge color="purple">
              <Megaphone className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Каналы"
          checked={prefs.channels}
          onToggle={() => updatePrefs({channels: !prefs.channels})}
        />
      </TgSettingsGroup>

      <TgSettingsGroup title="Отображение и звук">
        <TgSettingsToggleRow
          badge={
            <TgBadge color="slate">
              <Eye className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Предпросмотр сообщений"
          subtitle="Показывать текст сообщения в уведомлении"
          checked={prefs.showPreview}
          onToggle={() => updatePrefs({showPreview: !prefs.showPreview})}
        />
        <TgSettingsToggleRow
          badge={
            <TgBadge color="green">
              <Volume2 className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Звук уведомлений"
          checked={prefs.soundEnabled}
          onToggle={() => updatePrefs({soundEnabled: !prefs.soundEnabled})}
        />
        <TgSettingsRow
          badge={
            <TgBadge color="cyan">
              <BellRing className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Проверить звук"
          subtitle="Воспроизвести сигнал уведомления"
          showChevron
          onClick={() => {
            playTestNotificationSound();
            onNotify?.('Сигнал уведомления');
          }}
        />
        <TgSettingsToggleRow
          badge={
            <TgBadge color="orange">
              <Vibrate className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Виброотклик"
          subtitle="Тактильная отдача при нажатиях и уведомлениях"
          checked={hapticsEnabled}
          onToggle={handleToggleHaptics}
        />
      </TgSettingsGroup>
    </TgSubViewShell>
  );
};
