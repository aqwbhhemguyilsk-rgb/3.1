import React, {useState} from 'react';
import {
  Clock,
  CornerDownLeft,
  FolderClosed,
  Info,
  Palette,
  RefreshCw,
  Smile,
  Sparkles,
  Trash2,
  Type,
  Vibrate,
  Zap,
} from 'lucide-react';
import type {AppTheme, LunaClientSettings} from '../types/telegram';
import {setShowTimeSeconds} from '../utils/timeFormat';
import {
  loadClientCustomization,
  saveClientCustomization,
} from '../utils/clientCustomization';
import {
  getFontPresetMeta,
  loadClientFont,
  loadClientFontSize,
} from '../utils/fontSettings';
import {useDefaultDoubleTapReaction} from '../utils/defaultReactionSettings';
import {
  TgBadge,
  TgSettingsGroup,
  TgSettingsRow,
  TgSettingsToggleRow,
  TgSubViewShell,
} from './settings/SettingsPrimitives';

interface GeneralSettingsViewProps {
  theme: AppTheme;
  lunaSettings: LunaClientSettings;
  deletedCount: number;
  appVersion: string;
  checkingUpdate?: boolean;
  updateAvailableVersion?: string | null;
  onSetTheme: (next: AppTheme) => void;
  onLunaSettingsChange: (next: LunaClientSettings) => void;
  onClearAntiDelete: () => void;
  onOpenLunaSettings: () => void;
  onOpenAppearance: () => void;
  onCheckForUpdate?: () => void;
  onOpenBetaModal?: () => void;
  onBack: () => void;
}

const THEME_LABELS: Record<AppTheme, string> = {
  'black-optimized': 'Чёрная (быстрая)',
  chocolate: 'Шоколадная',
};

export const GeneralSettingsView: React.FC<GeneralSettingsViewProps> = ({
  theme,
  lunaSettings,
  deletedCount,
  appVersion,
  checkingUpdate = false,
  updateAvailableVersion = null,
  onSetTheme,
  onLunaSettingsChange,
  onClearAntiDelete,
  onOpenLunaSettings,
  onOpenAppearance,
  onCheckForUpdate,
  onOpenBetaModal,
  onBack,
}) => {
  const [custom, setCustom] = useState(() => loadClientCustomization());
  const quickReaction = useDefaultDoubleTapReaction();
  const activeFont = getFontPresetMeta(loadClientFont());
  const fontSize = loadClientFontSize();

  const updateCustom = (patch: Partial<typeof custom>) => {
    const next = saveClientCustomization(patch);
    setCustom(next);
  };

  const handleToggleSeconds = () => {
    const next = !lunaSettings.showTimeSeconds;
    setShowTimeSeconds(next);
    onLunaSettingsChange({...lunaSettings, showTimeSeconds: next});
  };

  const handleToggleHideArchive = () => {
    onLunaSettingsChange({
      ...lunaSettings,
      hideArchiveInFolders: !lunaSettings.hideArchiveInFolders,
    });
  };

  const handleToggleFastMode = () => {
    if (theme === 'black-optimized') {
      onSetTheme('chocolate');
    } else {
      onSetTheme('black-optimized');
    }
  };

  return (
    <TgSubViewShell title="Основные настройки" onBack={onBack}>
      <TgSettingsGroup title="Оформление и интерфейс">
        <TgSettingsRow
          badge={
            <TgBadge color="purple">
              <Palette className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Темы и оформление Luna"
          subtitle="Цветовая тема, пузыри сообщений, аватарки, отступ"
          value={THEME_LABELS[theme] ?? theme}
          showChevron
          onClick={onOpenLunaSettings}
        />
        <TgSettingsRow
          badge={
            <TgBadge color="blue">
              <Type className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Шрифт и размер текста"
          subtitle={
            activeFont.id === 'pixel'
              ? 'Пиксельный (Minecraft)'
              : activeFont.id === 'handwritten'
                ? 'Рукописный'
                : 'Обычный шрифт'
          }
          value={`${fontSize} px`}
          showChevron
          onClick={onOpenLunaSettings}
        />
        <TgSettingsRow
          badge={
            <TgBadge color="pink">
              <Smile className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Быстрая реакция"
          subtitle="Ставится двойным нажатием на сообщение"
          value={quickReaction}
          showChevron
          onClick={onOpenAppearance}
        />
      </TgSettingsGroup>

      <TgSettingsGroup
        title="Поведение и производительность"
        footer="Быстрый режим полностью отключает размытие (backdrop-blur) для максимально плавных 60/120 FPS."
      >
        <TgSettingsToggleRow
          badge={
            <TgBadge color="green">
              <Zap className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Быстрый режим (без размытия)"
          subtitle="Повышает плавность прокрутки и экономит батарею"
          checked={theme === 'black-optimized'}
          onToggle={handleToggleFastMode}
        />
        <TgSettingsToggleRow
          badge={
            <TgBadge color="indigo">
              <Sparkles className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Уменьшить анимации"
          subtitle="Отключает лишние переходы и эффекты"
          checked={custom.reduceAnimations}
          onToggle={() => updateCustom({reduceAnimations: !custom.reduceAnimations})}
        />
        <TgSettingsToggleRow
          badge={
            <TgBadge color="orange">
              <CornerDownLeft className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Отправлять по Enter"
          subtitle={
            custom.sendOnEnter
              ? 'Shift + Enter — перенос строки'
              : 'Ctrl/Cmd + Enter — отправка'
          }
          checked={custom.sendOnEnter}
          onToggle={() => updateCustom({sendOnEnter: !custom.sendOnEnter})}
        />
        <TgSettingsToggleRow
          badge={
            <TgBadge color="slate">
              <Clock className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Показывать секунды"
          subtitle="Например, 14:22:08 вместо 14:22"
          checked={lunaSettings.showTimeSeconds}
          onToggle={handleToggleSeconds}
        />
        <TgSettingsToggleRow
          badge={
            <TgBadge color="cyan">
              <FolderClosed className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Скрывать архив в папках"
          subtitle="Архив виден только на вкладке «Все»"
          checked={lunaSettings.hideArchiveInFolders}
          onToggle={handleToggleHideArchive}
        />
        <TgSettingsToggleRow
          badge={
            <TgBadge color="orange">
              <Vibrate className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Тактильный отклик"
          checked={custom.hapticsEnabled}
          onToggle={() => updateCustom({hapticsEnabled: !custom.hapticsEnabled})}
        />
      </TgSettingsGroup>

      <TgSettingsGroup title="Система и обновления">
        <TgSettingsRow
          badge={
            <TgBadge color="red">
              <Trash2 className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Очистить кэш Anti-Delete"
          subtitle="Удалённые сообщения, сохранённые локально"
          value={deletedCount}
          showChevron
          onClick={onClearAntiDelete}
        />
        {onCheckForUpdate && (
          <TgSettingsRow
            badge={
              <TgBadge color="gold">
                <RefreshCw className={`h-[17px] w-[17px] ${checkingUpdate ? 'animate-spin' : ''}`} />
              </TgBadge>
            }
            title="Проверить обновления"
            subtitle={
              checkingUpdate
                ? 'Проверяем GitHub Releases…'
                : updateAvailableVersion
                  ? `Доступна версия v${updateAvailableVersion}`
                  : `Установлена версия v${appVersion}`
            }
            value={updateAvailableVersion ? `v${updateAvailableVersion}` : undefined}
            showChevron
            disabled={checkingUpdate}
            onClick={onCheckForUpdate}
          />
        )}
        {onOpenBetaModal && (
          <TgSettingsRow
            badge={
              <TgBadge color="slate">
                <Info className="h-[17px] w-[17px]" />
              </TgBadge>
            }
            title="О клиенте Luna"
            value={`v${appVersion}`}
            showChevron
            onClick={onOpenBetaModal}
          />
        )}
      </TgSettingsGroup>
    </TgSubViewShell>
  );
};
