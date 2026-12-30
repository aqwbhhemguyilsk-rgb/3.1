import React, {useState} from 'react';
import {
  ArrowLeft,
  ArrowUpFromLine,
  AudioWaveform,
  Check,
  CheckCheck,
  ChevronRight,
  Circle,
  Clock,
  Coffee,
  CornerDownLeft,
  EyeOff,
  FolderClosed,
  Headphones,
  History,
  Keyboard,
  LayoutList,
  MessageSquare,
  Palette,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Star,
  Store,
  Trash2,
  Type,
  Vibrate,
  X,
  Zap,
} from 'lucide-react';
import {
  isOptimizedTheme as checkOptimizedTheme,
  type AppTheme,
  type ChatDialog,
  type DeletedTrashColor,
  type GhostSettings,
  type LunaClientSettings,
} from '../types/telegram';
import {
  countChatGhostOverrides,
  patchChatGhostOverride,
  removeChatGhostOverride,
} from '../utils/ghostRules';
import {hapticSelection} from '../utils/native';
import {setShowTimeSeconds} from '../utils/timeFormat';
import {
  DEFAULT_CHAT_FONT_SIZE,
  FONT_PRESETS,
  HANDWRITTEN_FONT_SCALE,
  MAX_CHAT_FONT_SIZE,
  MIN_CHAT_FONT_SIZE,
  getFontPresetMeta,
  loadClientFont,
  loadClientFontSize,
  saveClientFont,
  saveClientFontSize,
  type ClientFontFamily,
} from '../utils/fontSettings';
import {
  DEFAULT_COMPOSER_BOTTOM_OFFSET,
  MAX_COMPOSER_BOTTOM_OFFSET,
  MIN_COMPOSER_BOTTOM_OFFSET,
  loadComposerBottomOffset,
  saveComposerBottomOffset,
} from '../utils/composerSettings';
import {
  ACCENT_COLORS,
  DEFAULT_CUSTOMIZATION,
  getAccentMeta,
  loadClientCustomization,
  resetClientCustomization,
  saveClientCustomization,
  type AccentColorId,
  type AvatarShape,
  type ClientCustomization,
  type DensityPreset,
  type LineSpacingPreset,
} from '../utils/clientCustomization';
import {useLanguage, type TranslationKey} from '../utils/i18n';
import {BrandName, CLIENT_LOGO_SRC} from './BetaModal';
import {PurpleGhostIcon} from './PurpleGhostIcon';
import {LiquidSlider, ToggleSwitch} from './ToggleSwitch';
import {VoiceModSettingsView} from './VoiceModSettingsView';
import {TelegramBusinessView, TelegramPremiumView} from './TelegramExtrasView';
import {
  getVoiceModPreset,
  loadVoiceModSettings,
  saveVoiceModSettings,
} from '../services/voiceModService';
import {
  TgBadge,
  TgSettingsGroup,
  TgSettingsRow,
  TgSettingsToggleRow,
} from './settings/SettingsPrimitives';

interface LunaClientSettingsViewProps {
  theme: AppTheme;
  settings: LunaClientSettings;
  ghost?: GhostSettings;
  deletedCount?: number;
  dialogs?: ChatDialog[];
  isPremium?: boolean;
  onSetTheme: (next: AppTheme) => void;
  onSettingsChange: (next: LunaClientSettings) => void;
  onGhostChange?: (next: GhostSettings) => void;
  onClearAntiDelete?: () => void;
  onNotify?: (msg: string) => void;
  onBack: () => void;
}

interface TrashColorPreset {
  id: DeletedTrashColor;
  label: string;
  swatchClass: string;
  activeRingClass: string;
}

const TRASH_COLOR_PRESETS: TrashColorPreset[] = [
  {
    id: 'white',
    label: 'Белый',
    swatchClass: 'bg-white',
    activeRingClass: 'ring-2 ring-white ring-offset-2 ring-offset-[#0c0c10]',
  },
  {
    id: 'red',
    label: 'Красный',
    swatchClass: 'bg-[#ff5252]',
    activeRingClass: 'ring-2 ring-[#ff5252] ring-offset-2 ring-offset-[#0c0c10]',
  },
  {
    id: 'amber',
    label: 'Янтарный',
    swatchClass: 'bg-[#fbbf24]',
    activeRingClass: 'ring-2 ring-[#fbbf24] ring-offset-2 ring-offset-[#0c0c10]',
  },
  {
    id: 'emerald',
    label: 'Зелёный',
    swatchClass: 'bg-[#34d399]',
    activeRingClass: 'ring-2 ring-[#34d399] ring-offset-2 ring-offset-[#0c0c10]',
  },
  {
    id: 'sky',
    label: 'Голубой',
    swatchClass: 'bg-[#38bdf8]',
    activeRingClass: 'ring-2 ring-[#38bdf8] ring-offset-2 ring-offset-[#0c0c10]',
  },
  {
    id: 'violet',
    label: 'Фиолетовый',
    swatchClass: 'bg-[#a78bfa]',
    activeRingClass: 'ring-2 ring-[#a78bfa] ring-offset-2 ring-offset-[#0c0c10]',
  },
  {
    id: 'pink',
    label: 'Розовый',
    swatchClass: 'bg-[#f472b6]',
    activeRingClass: 'ring-2 ring-[#f472b6] ring-offset-2 ring-offset-[#0c0c10]',
  },
];

export const LunaClientSettingsView: React.FC<LunaClientSettingsViewProps> = ({
  theme,
  settings,
  ghost,
  deletedCount = 0,
  dialogs = [],
  isPremium = false,
  onSetTheme,
  onSettingsChange,
  onGhostChange,
  onClearAntiDelete,
  onNotify,
  onBack,
}) => {
  const {t} = useLanguage();
  const [section, setSection] = useState<'hub' | 'settings' | 'features' | 'voicemod' | 'premium' | 'business'>('hub');
  const [voiceModState, setVoiceModState] = useState(() => loadVoiceModSettings());
  const [ghostPickerOpen, setGhostPickerOpen] = useState(false);
  const [ghostPickerQuery, setGhostPickerQuery] = useState('');
  const isOptimizedTheme = checkOptimizedTheme(theme);
  const activeColorPreset =
    TRASH_COLOR_PRESETS.find((c) => c.id === settings.deletedTrashColor) ??
    TRASH_COLOR_PRESETS[0];
  const trashColorLabel = (id: DeletedTrashColor) =>
    t(`client.trash.color.${id}` as TranslationKey);

  const handleSelectTrashColor = (color: DeletedTrashColor) => {
    onSettingsChange({...settings, deletedTrashColor: color});
  };

  const handleToggleHideArchive = () => {
    onSettingsChange({
      ...settings,
      hideArchiveInFolders: !settings.hideArchiveInFolders,
    });
  };

  const handleToggleShowSeconds = () => {
    const next = !settings.showTimeSeconds;
    setShowTimeSeconds(next);
    onSettingsChange({
      ...settings,
      showTimeSeconds: next,
    });
  };

  const [fontViewOpen, setFontViewOpen] = useState(false);
  const [selectedFont, setSelectedFont] = useState<ClientFontFamily>(() => loadClientFont());
  const [fontSize, setFontSize] = useState<number>(() => loadClientFontSize());
  const [composerOffset, setComposerOffset] = useState<number>(() => loadComposerBottomOffset());
  const [custom, setCustom] = useState<ClientCustomization>(() => loadClientCustomization());
  const [confirmReset, setConfirmReset] = useState(false);
  const [previewNonce, setPreviewNonce] = useState(0);
  const activeAccent = getAccentMeta(custom.accentColor);
  const isCustomModified =
    JSON.stringify(custom) !== JSON.stringify(DEFAULT_CUSTOMIZATION);

  const updateCustom = (patch: Partial<ClientCustomization>) => {
    const next = saveClientCustomization(patch);
    setCustom(next);
    setConfirmReset(false);
  };

  const handleResetCustom = () => {
    if (!confirmReset) {
      hapticSelection();
      setConfirmReset(true);
      return;
    }
    const next = resetClientCustomization();
    setCustom(next);
    setConfirmReset(false);
    hapticSelection();
  };
  const activeFontMeta = getFontPresetMeta(selectedFont);
  const previewBubbleSize =
    selectedFont === 'handwritten'
      ? `${Math.round(fontSize * HANDWRITTEN_FONT_SCALE)}px`
      : `${fontSize}px`;
  const fontPresetTitle = (id: ClientFontFamily) =>
    t(`client.font.preset.${id}.title` as TranslationKey);
  const fontPresetSubtitle = (id: ClientFontFamily) =>
    t(`client.font.preset.${id}.subtitle` as TranslationKey);
  const fontPresetSample = (id: ClientFontFamily) =>
    t(`client.font.preset.${id}.sample` as TranslationKey);

  const handleSelectFont = (font: ClientFontFamily) => {
    hapticSelection();
    setSelectedFont(font);
    saveClientFont(font);
    setPreviewNonce((n) => n + 1);
  };

  const handleChangeFontSize = (nextSize: number) => {
    const saved = saveClientFontSize(nextSize);
    setFontSize(saved);
  };

  const handleChangeComposerOffset = (nextOffset: number) => {
    const saved = saveComposerBottomOffset(nextOffset);
    setComposerOffset(saved);
  };

  if (fontViewOpen) {
    return (
      <aside className="glass-panel flex h-full w-full flex-col border-r safe-pt safe-pl animate-modal-in">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.1] px-3.5 py-3">
          <button
            type="button"
            onClick={() => setFontViewOpen(false)}
            aria-label={t('common.backToClientSettings')}
            className="dark-glass-btn tap-bounce flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#7DD3FC] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span>{t('common.back')}</span>
          </button>

          <h1 className="truncate font-display text-[14px] font-semibold text-[#F3F4F6]">
            {t('client.font.title')}
          </h1>

          <div className="w-[74px]" />
        </div>

        <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[106px] space-y-5 tg-scroll">
          {/* Interactive Live Chat Preview Card (ThemePreviewMessagesCell analog) */}
          <section>
            <div className="mb-2 flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <Type className="h-3.5 w-3.5 text-[#9CA3AF]" />
                <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                  {t('client.font.previewHeader')}
                </h2>
              </div>
              <span className="text-[11px] font-medium text-[#E5E7EB]">
                {fontPresetTitle(selectedFont)}
              </span>
            </div>

            <div
              className={`relative overflow-hidden rounded-3xl border p-3.5 ${
                isOptimizedTheme
                  ? 'border-white/[0.12] bg-[#0d0d0f]'
                  : 'border-white/[0.14] bg-[linear-gradient(155deg,#050507_0%,#111217_55%,#090a0d_100%)] shadow-[0_14px_34px_rgba(0,0,0,0.42)]'
              }`}
            >
              {/* Subtle ambient glow only in glass themes */}
              {!isOptimizedTheme && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/[0.06] blur-2xl"
                />
              )}

              <div
                key={`${selectedFont}-${previewNonce}`}
                data-font-sample="true"
                className="relative z-10 space-y-3 font-preview-swap"
                style={{
                  fontFamily: activeFontMeta.cssFamily,
                  lineHeight: activeFontMeta.previewLineHeight,
                }}
              >
                {/* Mini chat header */}
                <div className="flex items-center gap-2.5 border-b border-white/[0.08] pb-2.5">
                  <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full bg-[#0e0e0f] border border-amber-200/20">
                    <img
                      src={CLIENT_LOGO_SRC}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div
                      className="truncate font-semibold text-[#F3F4F6]"
                      style={{fontSize: selectedFont === 'handwritten' ? '18px' : '13.5px'}}
                    >
                      {t('client.font.previewName')}
                    </div>
                    <div
                      className="leading-tight text-[#34D399]"
                      style={{fontSize: selectedFont === 'handwritten' ? '14px' : '11px'}}
                    >
                      {t('client.font.previewOnline')}
                    </div>
                  </div>
                </div>

                {/* Incoming message bubble */}
                <div className="flex flex-col items-start">
                  <div
                    className={`max-w-[86%] rounded-2xl rounded-bl-md border px-3.5 py-2 ${
                      isOptimizedTheme
                        ? 'border-white/[0.1] bg-[#161619] text-[#F3F4F6]'
                        : 'border-white/[0.12] bg-[rgba(255,255,255,0.08)] text-[#F3F4F6]'
                    }`}
                    style={{fontSize: previewBubbleSize}}
                  >
                    <div
                      className="mb-0.5 font-semibold text-[#7DD3FC]"
                      style={{fontSize: selectedFont === 'handwritten' ? '15px' : '11px'}}
                    >
                      {t('client.font.previewName')}
                    </div>
                    <div>{t('client.font.previewIn')}</div>
                    <div className="mt-1 flex items-center justify-end text-[10px] text-white/55">
                      <span>{settings.showTimeSeconds ? '20:30:14' : '20:30'}</span>
                    </div>
                  </div>
                </div>

                {/* Outgoing message bubble */}
                <div className="flex flex-col items-end">
                  <div
                    className={`max-w-[86%] rounded-2xl rounded-br-md border px-3.5 py-2 ${
                      isOptimizedTheme
                        ? 'border-white/[0.16] bg-[#242429] text-white'
                        : 'border-white/[0.2] bg-[rgba(255,255,255,0.16)] text-white'
                    }`}
                    style={{fontSize: previewBubbleSize}}
                  >
                    <div>{t('client.font.previewOut')}</div>
                    <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-white/70">
                      <span>{settings.showTimeSeconds ? '20:31:02' : '20:31'}</span>
                      <CheckCheck className="h-3.5 w-3.5 text-[#38bdf8]" />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Font Size Slider Card with live preview value */}
          <section>
            <div className="mb-2 flex items-center justify-between px-1">
              <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                {t('client.font.sizeHeader')}
              </h2>
              <div className="flex items-center gap-2">
                {fontSize !== DEFAULT_CHAT_FONT_SIZE && (
                  <button
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      handleChangeFontSize(DEFAULT_CHAT_FONT_SIZE);
                    }}
                    className="text-[11px] font-medium text-[#7DD3FC] hover:text-sky-300 cursor-pointer"
                  >
                    {t('common.reset')}
                  </button>
                )}
                <span className="font-mono-num rounded-full border border-white/[0.14] bg-white/[0.08] px-2 py-0.5 text-[11px] font-medium text-[#F3F4F6]">
                  {fontSize} px
                </span>
              </div>
            </div>

            <div className="glass-subcard rounded-2xl px-3.5 py-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  aria-label={t('client.font.sizeDecrease')}
                  disabled={fontSize <= MIN_CHAT_FONT_SIZE}
                  onClick={() => {
                    hapticSelection();
                    handleChangeFontSize(fontSize - 1);
                  }}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.06] text-[12px] font-semibold text-[#E5E7EB] hover:bg-white/[0.12] disabled:opacity-35 cursor-pointer"
                >
                  A
                </button>

                <LiquidSlider
                  min={MIN_CHAT_FONT_SIZE}
                  max={MAX_CHAT_FONT_SIZE}
                  step={1}
                  value={fontSize}
                  ariaLabel={t('client.font.sizeHeader')}
                  accentColor="#38BDF8"
                  onChange={handleChangeFontSize}
                />

                <button
                  type="button"
                  aria-label={t('client.font.sizeIncrease')}
                  disabled={fontSize >= MAX_CHAT_FONT_SIZE}
                  onClick={() => {
                    hapticSelection();
                    handleChangeFontSize(fontSize + 1);
                  }}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.06] text-[17px] font-semibold text-[#E5E7EB] hover:bg-white/[0.12] disabled:opacity-35 cursor-pointer"
                >
                  A
                </button>
              </div>
            </div>
          </section>

          {/* 3 Font Preset Cards */}
          <section className="space-y-2.5">
            <div className="px-1 text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              {t('client.font.choose')}
            </div>

            {FONT_PRESETS.map((preset) => {
              const isSelected = selectedFont === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleSelectFont(preset.id)}
                  className={`tap-bounce flex w-full items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? isOptimizedTheme
                        ? 'border-white/40 bg-[#1a1a1f]'
                        : 'border-white/45 bg-white/[0.11] shadow-[0_0_18px_rgba(255,255,255,0.1)]'
                      : isOptimizedTheme
                        ? 'border-white/[0.08] bg-[#0f0f12] hover:bg-[#17171b]'
                        : 'border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.07]'
                  }`}
                >
                  <div
                    data-font-sample="true"
                    className="min-w-0 flex-1"
                    style={{
                      fontFamily: preset.cssFamily,
                      lineHeight: preset.previewLineHeight,
                    }}
                  >
                    <div
                      className="truncate font-semibold text-[#F5F5F7]"
                      style={{
                        fontSize:
                          preset.id === 'handwritten'
                            ? '25px'
                            : preset.id === 'pixel'
                              ? '15.5px'
                              : '15px',
                      }}
                    >
                      {fontPresetTitle(preset.id)}
                    </div>
                    <div
                      className="mt-1 truncate text-[#CBD5E1]"
                      style={{
                        fontSize:
                          preset.id === 'handwritten'
                            ? '22px'
                            : preset.id === 'pixel'
                              ? '13.5px'
                              : '13px',
                      }}
                    >
                      {fontPresetSample(preset.id)}
                    </div>
                    <div
                      className="mt-1 text-[#8B8F9C]"
                      style={{
                        fontSize: preset.id === 'handwritten' ? '15.5px' : '11px',
                      }}
                    >
                      {fontPresetSubtitle(preset.id)}
                    </div>
                  </div>

                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-all ${
                      isSelected
                        ? 'border-white bg-white text-[#0b0d12]'
                        : 'border-white/25 bg-transparent text-transparent'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5 stroke-[2.6]" />
                  </span>
                </button>
              );
            })}
          </section>
        </div>
      </aside>
    );
  }

  if (section === 'voicemod') {
    return (
      <VoiceModSettingsView
        onBack={() => {
          setVoiceModState(loadVoiceModSettings());
          setSection('features');
        }}
        onNotify={onNotify}
      />
    );
  }

  if (section === 'premium') {
    return (
      <TelegramPremiumView
        isPremium={isPremium}
        onBack={() => setSection('features')}
      />
    );
  }

  if (section === 'business') {
    return (
      <TelegramBusinessView
        isPremium={isPremium}
        onBack={() => setSection('features')}
      />
    );
  }

  if (section === 'hub') {
    const ghostActive = Boolean(ghost && (ghost.hideOnline || ghost.hideRead || ghost.hideTyping));
    return (
      <aside className="glass-panel flex h-full w-full flex-col border-r safe-pt safe-pl animate-modal-in">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.1] px-3.5 py-3">
          <button
            type="button"
            onClick={onBack}
            aria-label={t('common.backToSettings')}
            className="dark-glass-btn tap-bounce flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#7DD3FC] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span>{t('common.back')}</span>
          </button>

          <h1 className="truncate font-display text-[14px] font-semibold text-[#F3F4F6]">
            <BrandName /> Client
          </h1>

          <div className="w-[74px]" />
        </div>

        <div className="flex-1 overflow-y-auto px-4 pt-5 pb-[106px] space-y-5 tg-scroll">
          {/* Signature Hero Card */}
          <div className="luna-brand-card flex items-center gap-3.5 rounded-3xl p-4">
            <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-2xl bg-[#0e0e0f] ring-1 ring-amber-200/20 shadow-[0_8px_22px_rgba(0,0,0,0.45)]">
              <img
                src={CLIENT_LOGO_SRC}
                alt="Luna"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-[17px] font-semibold leading-tight text-[#F5F5F7]">
                <BrandName /> Client
              </h2>
              <p className="mt-1 text-[11.5px] leading-snug text-[#9CA3AF]">
                Выберите раздел: оформление клиента или расширенные фичи.
              </p>
            </div>
          </div>

          {/* Two prominent entry buttons: Настройки & Фичи */}
          <div className="grid grid-cols-1 gap-3">
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setSection('settings');
              }}
              className="glass-subcard tap-bounce group flex items-center justify-between gap-3.5 rounded-3xl border border-white/[0.12] p-4 text-left transition-all hover:bg-white/[0.08] cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-sky-500/18 text-[#38BDF8] ring-1 ring-sky-400/25">
                  <SlidersHorizontal className="h-6 w-6" />
                </span>
                <div className="min-w-0">
                  <div className="text-[16px] font-semibold text-[#F5F5F7]">
                    Настройки
                  </div>
                  <div className="mt-0.5 text-[12px] leading-snug text-[#9CA3AF]">
                    Шрифт, размер текста, темы, акценты и интерфейс
                  </div>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-[#6B7280] transition-transform group-hover:translate-x-0.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setSection('features');
              }}
              className="glass-subcard tap-bounce group flex items-center justify-between gap-3.5 rounded-3xl border border-white/[0.12] p-4 text-left transition-all hover:bg-white/[0.08] cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-violet-500/20 text-[#A78BFA] ring-1 ring-violet-400/25">
                  <Sparkles className="h-6 w-6" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[16px] font-semibold text-[#F5F5F7]">
                      Фичи
                    </span>
                    {(ghostActive || voiceModState.enabled) && (
                      <span className="rounded-full bg-violet-500/25 px-2 py-0.5 text-[10px] font-semibold text-violet-200">
                        Активно
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[12px] leading-snug text-[#9CA3AF]">
                    Режим призрака, войс мод, анти-удаление и ТГ
                  </div>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-[#6B7280] transition-transform group-hover:translate-x-0.5" />
            </button>
          </div>
        </div>
      </aside>
    );
  }

  if (section === 'features') {
    const toggleGhostKey = (key: keyof GhostSettings) => {
      if (!ghost || !onGhostChange) return;
      onGhostChange({...ghost, [key]: !ghost[key]});
    };

    return (
      <aside className="glass-panel flex h-full w-full flex-col border-r safe-pt safe-pl animate-modal-in">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.1] px-3.5 py-3">
          <button
            type="button"
            onClick={() => setSection('hub')}
            className="dark-glass-btn tap-bounce flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#7DD3FC] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span>Назад</span>
          </button>

          <h1 className="truncate font-display text-[14.5px] font-semibold text-[#F3F4F6]">
            Фичи
          </h1>

          <div className="w-[74px]" />
        </div>

        <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[106px] space-y-5 tg-scroll">
          {/* Ghost Mode */}
          {ghost && onGhostChange && (
            <TgSettingsGroup
              title="Режим призрака"
              footer="Скрывайте онлайн, прочтение и набор текста — работает локально в Luna."
            >
              <TgSettingsToggleRow
                badge={
                  <span className="tg-settings-badge bg-[#272038]">
                    <PurpleGhostIcon className="h-[17px] w-[17px]" active={ghost.hideOnline} />
                  </span>
                }
                title="Скрыть онлайн"
                subtitle="Не показывать статус «В сети»"
                checked={ghost.hideOnline}
                onToggle={() => toggleGhostKey('hideOnline')}
              />
              <TgSettingsToggleRow
                badge={
                  <TgBadge color="indigo">
                    <EyeOff className="h-[17px] w-[17px]" />
                  </TgBadge>
                }
                title="Скрыть прочтение"
                subtitle="Не отправлять две галочки"
                checked={ghost.hideRead}
                onToggle={() => toggleGhostKey('hideRead')}
              />
              <TgSettingsToggleRow
                badge={
                  <TgBadge color="purple">
                    <Keyboard className="h-[17px] w-[17px]" />
                  </TgBadge>
                }
                title="Скрыть «печатает...»"
                subtitle="Не отображать статус набора"
                checked={ghost.hideTyping}
                onToggle={() => toggleGhostKey('hideTyping')}
              />
              <TgSettingsToggleRow
                badge={
                  <TgBadge color="blue">
                    <History className="h-[17px] w-[17px]" />
                  </TgBadge>
                }
                title="Скрыть просмотр историй"
                subtitle="Не отправлять отметку о просмотре сторис"
                checked={Boolean(ghost.hideStoriesRead)}
                onToggle={() => toggleGhostKey('hideStoriesRead')}
              />
              <TgSettingsToggleRow
                badge={
                  <TgBadge color="pink">
                    <Headphones className="h-[17px] w-[17px]" />
                  </TgBadge>
                }
                title="Анти-«прослушка»"
                subtitle="Не отмечать голосовые и кружки прослушанными"
                checked={Boolean(ghost.hideMediaListen)}
                onToggle={() => toggleGhostKey('hideMediaListen')}
              />
              {onClearAntiDelete && (
                <TgSettingsRow
                  badge={
                    <TgBadge color="orange">
                      <Trash2 className="h-[17px] w-[17px]" />
                    </TgBadge>
                  }
                  title="Анти-удаление (очистить кэш)"
                  value={deletedCount}
                  showChevron
                  onClick={onClearAntiDelete}
                />
              )}
            </TgSettingsGroup>
          )}

          {/* Per-chat Ghost Mode overrides */}
          {ghost && onGhostChange && (() => {
            const overrideCount = countChatGhostOverrides(ghost);
            const overrideEntries = Object.entries(ghost.perChat ?? {});
            const dialogById = new Map<string, ChatDialog>();
            for (const d of dialogs) {
              dialogById.set(d.id, d);
            }
            const normalizedQuery = ghostPickerQuery.trim().toLowerCase();
            const candidateDialogs = dialogs
              .filter((d) => !d.isSaved && !(d.id in (ghost.perChat ?? {})))
              .filter((d) => {
                if (!normalizedQuery) return true;
                return (
                  d.title.toLowerCase().includes(normalizedQuery) ||
                  (d.username?.toLowerCase().includes(normalizedQuery) ?? false)
                );
              })
              .slice(0, 20);

            const togglePerChatFlag = (
              chatId: string,
              flag: 'hideRead' | 'hideTyping' | 'hideStoriesRead' | 'hideMediaListen'
            ) => {
              hapticSelection();
              const currentOverride = ghost.perChat?.[chatId] ?? {};
              const currentVal = currentOverride[flag];
              const globalVal =
                flag === 'hideRead'
                  ? ghost.hideRead
                  : flag === 'hideTyping'
                    ? ghost.hideTyping
                    : flag === 'hideStoriesRead'
                      ? Boolean(ghost.hideStoriesRead)
                      : Boolean(ghost.hideMediaListen);
              const effective = currentVal ?? globalVal;
              onGhostChange(
                patchChatGhostOverride(ghost, chatId, {[flag]: !effective})
              );
            };

            return (
              <TgSettingsGroup
                title={`Режим призрака по чатам${overrideCount > 0 ? ` (${overrideCount})` : ''}`}
                footer="Задайте отдельные правила чтения, набора, историй и прослушки для конкретных чатов."
              >
                {overrideEntries.map(([chatId, ov]) => {
                  const dlg = dialogById.get(chatId);
                  const chatTitle = dlg?.title ?? `Чат ${chatId}`;
                  const chips: Array<{
                    key: 'hideRead' | 'hideTyping' | 'hideStoriesRead' | 'hideMediaListen';
                    label: string;
                    active: boolean;
                  }> = [
                    {
                      key: 'hideRead',
                      label: 'Чтение',
                      active: ov.hideRead ?? ghost.hideRead,
                    },
                    {
                      key: 'hideTyping',
                      label: 'Набор',
                      active: ov.hideTyping ?? ghost.hideTyping,
                    },
                    {
                      key: 'hideStoriesRead',
                      label: 'Истории',
                      active: ov.hideStoriesRead ?? Boolean(ghost.hideStoriesRead),
                    },
                    {
                      key: 'hideMediaListen',
                      label: 'Аудио',
                      active: ov.hideMediaListen ?? Boolean(ghost.hideMediaListen),
                    },
                  ];

                  return (
                    <div
                      key={chatId}
                      className="border-b border-white/[0.06] px-3.5 py-3 last:border-b-0"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13.5px] font-medium text-[#F3F4F6]">
                          {chatTitle}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            hapticSelection();
                            onGhostChange(removeChatGhostOverride(ghost, chatId));
                          }}
                          aria-label={`Удалить правило для ${chatTitle}`}
                          className="tap-bounce flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-white/55 hover:bg-rose-500/20 hover:text-rose-200 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {chips.map((chip) => (
                          <button
                            key={chip.key}
                            type="button"
                            onClick={() => togglePerChatFlag(chatId, chip.key)}
                            className={`tap-bounce rounded-xl border px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
                              chip.active
                                ? 'border-purple-400/45 bg-purple-500/25 text-purple-100'
                                : 'border-white/[0.1] bg-white/[0.04] text-white/55 hover:text-white/80'
                            }`}
                          >
                            {chip.label}: {chip.active ? 'скрыто' : 'видно'}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}

                {dialogs.length > 0 && (
                  <div className="px-3.5 py-2.5">
                    {!ghostPickerOpen ? (
                      <button
                        type="button"
                        onClick={() => {
                          hapticSelection();
                          setGhostPickerOpen(true);
                          setGhostPickerQuery('');
                        }}
                        className="dark-glass-btn tap-bounce flex h-9 w-full items-center justify-center gap-1.5 rounded-xl text-[12.5px] font-medium text-[#7DD3FC] cursor-pointer"
                      >
                        <Plus className="h-4 w-4" />
                        <span>Добавить исключение для чата</span>
                      </button>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={ghostPickerQuery}
                            onChange={(e) => setGhostPickerQuery(e.target.value)}
                            placeholder="Поиск чата…"
                            className="h-9 flex-1 rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 text-[12.5px] text-white placeholder:text-white/40 outline-none focus:border-sky-400/50"
                          />
                          <button
                            type="button"
                            onClick={() => setGhostPickerOpen(false)}
                            className="dark-glass-btn tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white/65 cursor-pointer"
                            aria-label="Закрыть поиск чатов"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                        <div className="max-h-44 space-y-1 overflow-y-auto tg-scroll">
                          {candidateDialogs.length === 0 ? (
                            <p className="py-2 text-center text-[11.5px] text-white/45">
                              Чаты не найдены
                            </p>
                          ) : (
                            candidateDialogs.map((dlg) => (
                              <button
                                key={dlg.id}
                                type="button"
                                onClick={() => {
                                  hapticSelection();
                                  onGhostChange(
                                    patchChatGhostOverride(ghost, dlg.id, {
                                      hideRead: true,
                                      hideTyping: true,
                                      hideStoriesRead: true,
                                      hideMediaListen: true,
                                    })
                                  );
                                  setGhostPickerOpen(false);
                                  setGhostPickerQuery('');
                                }}
                                className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] text-white/90 hover:bg-white/[0.08] cursor-pointer"
                              >
                                <span className="truncate">{dlg.title}</span>
                                <span className="shrink-0 text-[11px] text-[#7DD3FC]">
                                  + Скрыть
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </TgSettingsGroup>
            );
          })()}

          {/* Voice Mod */}
          <TgSettingsGroup
            title="Войс мод"
            footer="Эффекты голоса для голосовых сообщений, звонков и видеочатов."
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
                  <Sparkles className="h-[17px] w-[17px]" />
                </TgBadge>
              }
              title="Настроить эффекты голоса"
              subtitle="Пресеты, тон, эхо и тест микрофона"
              value={voiceModState.enabled ? getVoiceModPreset(voiceModState.preset).label : undefined}
              showChevron
              onClick={() => setSection('voicemod')}
            />
          </TgSettingsGroup>

          {/* Telegram Extras */}
          <TgSettingsGroup title="ТГ">
            <TgSettingsRow
              badge={
                <TgBadge color="premium">
                  <Star className="h-[17px] w-[17px] fill-white" />
                </TgBadge>
              }
              title="Telegram Premium"
              value={isPremium ? 'Вкл' : undefined}
              showChevron
              onClick={() => setSection('premium')}
            />
            <TgSettingsRow
              badge={
                <TgBadge color="green">
                  <Store className="h-[17px] w-[17px]" />
                </TgBadge>
              }
              title="Telegram Business"
              showChevron
              onClick={() => setSection('business')}
            />
          </TgSettingsGroup>
        </div>
      </aside>
    );
  }

  return (
    <aside className="glass-panel flex h-full w-full flex-col border-r safe-pt safe-pl animate-modal-in">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.1] px-3.5 py-3">
        <button
          type="button"
          onClick={() => setSection('hub')}
          aria-label="Назад"
          className="dark-glass-btn tap-bounce flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#7DD3FC] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          <span>{t('common.back')}</span>
        </button>

        <h1 className="truncate font-display text-[14px] font-semibold text-[#F3F4F6]">
          Настройки
        </h1>

        <div className="w-[74px]" />
      </div>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[106px] space-y-5 tg-scroll">
        {/* Signature Hero Card */}
        <section>
          <div className="luna-brand-card flex items-center gap-3.5 rounded-3xl p-4">
            <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-2xl bg-[#0e0e0f] ring-1 ring-amber-200/20 shadow-[0_8px_22px_rgba(0,0,0,0.45)]">
              <img
                src={CLIENT_LOGO_SRC}
                alt="Luna"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-[17px] font-semibold leading-tight text-[#F5F5F7]">
                  <BrandName /> Client Settings
                </h2>
              </div>
              <p className="mt-1 text-[11.5px] leading-snug text-[#9CA3AF]">
                {t('client.hero.subtitle')}
              </p>
            </div>
          </div>
        </section>

        {/* Theme Section (exclusively inside Luna Client Settings) */}
        <section>
          <div className="mb-2 flex items-center gap-2 px-1">
            <Palette className="h-3.5 w-3.5 text-[#9CA3AF]" />
            <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              {t('client.section.theme')}
            </h2>
          </div>

          <div className="glass-subcard rounded-2xl p-3">
            <div className="grid grid-cols-2 gap-2.5">
              {/* Black Optimized option (primary) */}
              <button
                type="button"
                aria-pressed={theme === 'black-optimized'}
                onClick={() => {
                  hapticSelection();
                  onSetTheme('black-optimized');
                }}
                className={`tap-bounce flex flex-col gap-2 rounded-2xl border p-2.5 text-left transition-all cursor-pointer ${
                  theme === 'black-optimized'
                    ? 'border-white/45 bg-[#1b1b20] ring-1 ring-white/25'
                    : 'border-white/[0.1] bg-white/[0.03] opacity-75 hover:opacity-100'
                }`}
              >
                <div className="flex h-[62px] w-full flex-col justify-between overflow-hidden rounded-xl border border-white/[0.12] bg-[#000000] p-2">
                  <div className="flex items-center justify-between gap-1">
                    <div className="h-2.5 w-11 rounded-md bg-[#1c1c20]" />
                    <span className="rounded-md bg-[#1c1c20] px-1 py-0.5 text-[8.5px] font-semibold leading-none text-zinc-300">
                      {t('client.theme.previewLite')}
                    </span>
                  </div>
                  <div className="ml-auto h-3 w-14 rounded-md border border-white/15 bg-[#26262b]" />
                </div>
                <div className="flex items-center gap-1.5 px-0.5">
                  <Zap className="h-3.5 w-3.5 shrink-0 text-[#E5E5EA]" />
                  <span className="truncate text-[11.5px] font-medium text-[#F3F4F6]">
                    {t('client.theme.blackOptimized')}
                  </span>
                </div>
              </button>

              {/* Chocolate option */}
              <button
                type="button"
                aria-pressed={theme === 'chocolate'}
                onClick={() => {
                  hapticSelection();
                  onSetTheme('chocolate');
                }}
                className={`tap-bounce flex flex-col gap-2 rounded-2xl border p-2.5 text-left transition-all cursor-pointer ${
                  theme === 'chocolate'
                    ? 'border-amber-300/65 bg-[#291307] shadow-[0_0_20px_rgba(120,53,15,0.42)] ring-1 ring-amber-200/35'
                    : 'border-amber-200/15 bg-[#1a0d06]/85 opacity-90 hover:opacity-100'
                }`}
              >
                <div className="relative flex h-[62px] w-full flex-col justify-between overflow-hidden rounded-xl border border-amber-200/20 bg-[linear-gradient(155deg,#120804_0%,#2b1307_55%,#180b05_100%)] p-2">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-2 -top-2 h-14 w-14 rounded-full bg-amber-600/28 blur-md"
                  />
                  <div className="relative flex items-center justify-between gap-2">
                    <div className="h-3 w-14 rounded-full border border-amber-200/18 bg-gradient-to-br from-amber-950/90 to-stone-950/85" />
                    <span className="rounded-md bg-amber-200/[0.14] px-1.5 py-0.5 text-[8.5px] font-semibold leading-none text-amber-100/90">
                      {t('client.theme.previewBlur')}
                    </span>
                  </div>
                  <div className="relative ml-auto h-3.5 w-16 rounded-full border border-amber-200/30 bg-gradient-to-br from-amber-950/95 to-stone-900/90 shadow-[0_4px_12px_rgba(69,26,3,0.4)]" />
                </div>
                <div className="flex items-center gap-1.5 px-0.5">
                  <Coffee className="h-3.5 w-3.5 shrink-0 text-amber-200" />
                  <span className="truncate text-[11.5px] font-medium text-[#FEF3C7]">
                    {t('client.theme.chocolate')}
                  </span>
                </div>
              </button>
            </div>
          </div>
        </section>

        {/* Font Settings Entry */}
        <section>
          <div className="mb-2 flex items-center gap-2 px-1">
            <Type className="h-3.5 w-3.5 text-[#9CA3AF]" />
            <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              {t('client.section.font')}
            </h2>
          </div>

          <div className="glass-subcard rounded-2xl p-1">
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setFontViewOpen(true);
              }}
              className="tap-bounce flex min-h-[58px] w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors active:bg-white/[0.08] md:hover:bg-white/[0.05] cursor-pointer"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <Type className="mt-0.5 h-4 w-4 shrink-0 text-[#7DD3FC]" />
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-[#F3F4F6]">
                    {t('client.font.rowTitle')}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-[#8B8F9C]">
                    {t('client.font.active')}: {fontPresetTitle(selectedFont)} · {fontSize} px
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#9CA3AF]" />
            </button>
          </div>
        </section>

        {/* Deleted Message Trash Icon Color Section */}
        <section>
          <div className="mb-2 flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <Trash2 className="h-3.5 w-3.5 text-[#9CA3AF]" />
              <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                {t('client.section.trash')}
              </h2>
            </div>
            <span className="text-[11px] font-medium text-[#E5E7EB]">
              {trashColorLabel(activeColorPreset.id)}
            </span>
          </div>

          <div className="glass-subcard space-y-3.5 rounded-2xl p-3.5">
            {/* Live preview: message bubble + chat list row */}
            <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-black/35 p-3">
              <div className="flex flex-col items-end">
                <div className="glass-bubble-out max-w-[85%] rounded-2xl rounded-br-md px-3 py-2 text-[12.5px] leading-snug text-[#F3F4F6]">
                  {t('client.trash.sampleMsg')}
                </div>
                <div className="deleted-trash-badge pointer-events-none">
                  <Trash2 />
                  <span>{t('client.trash.deletedBadge')}</span>
                </div>
              </div>

              <div className="h-px bg-white/[0.07]" />

              <div className="flex items-center gap-2 rounded-xl bg-white/[0.04] px-2.5 py-2">
                <span className="luna-deleted-trash-chip" aria-hidden="true">
                  <Trash2 />
                </span>
                <span className="truncate text-[12.5px] text-white/75 line-through decoration-white/35">
                  {t('client.trash.sampleMsg')}
                </span>
              </div>
            </div>

            {/* Color Swatches */}
            <div>
              <div className="mb-2.5 text-[11.5px] text-[#9CA3AF]">
                {t('client.trash.choose')}
              </div>
              <div className="grid grid-cols-7 gap-2">
                {TRASH_COLOR_PRESETS.map((preset) => {
                  const selected = settings.deletedTrashColor === preset.id;
                  const presetLabel = trashColorLabel(preset.id);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectTrashColor(preset.id)}
                      title={presetLabel}
                      aria-label={presetLabel}
                      aria-pressed={selected}
                      className={`tap-bounce flex aspect-square w-full items-center justify-center rounded-full border border-white/15 bg-white/[0.04] transition-transform cursor-pointer ${
                        selected ? 'scale-105 bg-white/[0.1]' : 'hover:scale-105'
                      }`}
                    >
                      <span
                        className={`h-6 w-6 rounded-full transition-all ${preset.swatchClass} ${
                          selected ? preset.activeRingClass : 'opacity-85'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Folders & Archive Behavior Section */}
        <section>
          <div className="mb-2 flex items-center gap-2 px-1">
            <FolderClosed className="h-3.5 w-3.5 text-[#9CA3AF]" />
            <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              {t('client.section.folders')}
            </h2>
          </div>

          <div className="glass-subcard rounded-2xl p-1">
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                handleToggleHideArchive();
              }}
              className="tap-bounce flex min-h-[58px] w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors active:bg-white/[0.08] md:hover:bg-white/[0.05] cursor-pointer"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <FolderClosed className="mt-0.5 h-4 w-4 shrink-0 text-[#9CA3AF]" />
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-[#F3F4F6]">
                    {t('client.folders.hideArchive.title')}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-[#8B8F9C]">
                    {t('client.folders.hideArchive.subtitle')}
                  </div>
                </div>
              </div>
              <ToggleSwitch
                checked={settings.hideArchiveInFolders}
                label={t('client.folders.hideArchive.title')}
              />
            </button>
          </div>
        </section>
        {/* Time Display Section */}
        <section>
          <div className="mb-2 flex items-center gap-2 px-1">
            <Clock className="h-3.5 w-3.5 text-[#9CA3AF]" />
            <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              {t('client.section.time')}
            </h2>
          </div>

          <div className="glass-subcard space-y-2 rounded-2xl p-2">
            <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-black/30 px-3 py-2.5">
              <span className="text-[12px] text-[#9CA3AF]">{t('client.time.example')}</span>
              <span className="font-mono-num rounded-lg border border-white/[0.12] bg-white/[0.06] px-2.5 py-1 text-[13px] font-medium text-[#F3F4F6]">
                {settings.showTimeSeconds ? '20:30:02' : '20:30'}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                hapticSelection();
                handleToggleShowSeconds();
              }}
              className="tap-bounce flex min-h-[58px] w-full items-center justify-between gap-3 rounded-xl px-2 py-2 text-left transition-colors active:bg-white/[0.08] md:hover:bg-white/[0.05] cursor-pointer"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#9CA3AF]" />
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-[#F3F4F6]">
                    {t('client.time.seconds.title')}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-[#8B8F9C]">
                    {t('client.time.seconds.subtitle')}
                  </div>
                </div>
              </div>
              <ToggleSwitch
                checked={settings.showTimeSeconds}
                label={t('client.time.seconds.title')}
              />
            </button>
          </div>
        </section>

        {/* Chat Input Bar Bottom Offset Section */}
        <section>
          <div className="mb-2 flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <ArrowUpFromLine className="h-3.5 w-3.5 text-[#9CA3AF]" />
              <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                {t('client.section.composer')}
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {composerOffset !== DEFAULT_COMPOSER_BOTTOM_OFFSET && (
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    handleChangeComposerOffset(DEFAULT_COMPOSER_BOTTOM_OFFSET);
                  }}
                  className="text-[11px] font-medium text-[#7DD3FC] hover:text-sky-300 cursor-pointer"
                >
                  {t('common.reset')}
                </button>
              )}
              <span className="font-mono-num rounded-full border border-white/[0.14] bg-white/[0.08] px-2 py-0.5 text-[11px] font-medium text-[#F3F4F6]">
                {composerOffset} px
              </span>
            </div>
          </div>

          <div className="glass-subcard space-y-2.5 rounded-2xl px-3.5 py-3">
            <div>
              <div className="text-[13px] font-medium text-[#F3F4F6]">
                {t('client.composer.bottomOffset.title')}
              </div>
              <div className="mt-0.5 text-[11px] leading-snug text-[#8B8F9C]">
                {t('client.composer.bottomOffset.subtitle')}
              </div>
            </div>

            <div className="flex items-center gap-3 pt-0.5">
              <button
                type="button"
                aria-label="Уменьшить нижний отступ"
                disabled={composerOffset <= MIN_COMPOSER_BOTTOM_OFFSET}
                onClick={() => {
                  hapticSelection();
                  handleChangeComposerOffset(composerOffset - 1);
                }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.06] text-[14px] font-semibold text-[#E5E7EB] hover:bg-white/[0.12] disabled:opacity-35 cursor-pointer"
              >
                −
              </button>

              <LiquidSlider
                min={MIN_COMPOSER_BOTTOM_OFFSET}
                max={MAX_COMPOSER_BOTTOM_OFFSET}
                step={1}
                value={composerOffset}
                ariaLabel={t('client.composer.bottomOffset.title')}
                accentColor="#38BDF8"
                onChange={handleChangeComposerOffset}
              />

              <button
                type="button"
                aria-label="Увеличить нижний отступ"
                disabled={composerOffset >= MAX_COMPOSER_BOTTOM_OFFSET}
                onClick={() => {
                  hapticSelection();
                  handleChangeComposerOffset(composerOffset + 1);
                }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.06] text-[14px] font-semibold text-[#E5E7EB] hover:bg-white/[0.12] disabled:opacity-35 cursor-pointer"
              >
                +
              </button>
            </div>

            <div className="flex items-center justify-between px-1 text-[10.5px] font-mono-num text-[#6B7280]">
              <span>{MIN_COMPOSER_BOTTOM_OFFSET} px</span>
              <span>{DEFAULT_COMPOSER_BOTTOM_OFFSET} px</span>
              <span>{MAX_COMPOSER_BOTTOM_OFFSET} px</span>
            </div>
          </div>
        </section>

        {/* Live Customization Preview */}
        <section>
          <div className="mb-2 flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#9CA3AF]" />
              <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                Пример чата
              </h2>
            </div>
            <span className="text-[11px] font-medium text-[#E5E7EB]">
              {activeAccent.label}
            </span>
          </div>

          <div className="relative overflow-hidden rounded-3xl border border-white/[0.12] bg-[linear-gradient(155deg,#07090d_0%,#111520_55%,#090b10_100%)] p-3.5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-black"
              style={{opacity: custom.chatBgDim / 100}}
            />
            <div className="relative z-10 space-y-2.5">
              {/* Mini chat header */}
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="relative shrink-0">
                    <div
                      className="luna-avatar-shape h-8 w-8 overflow-hidden border border-white/20 bg-[#131722]"
                    >
                      <img
                        src={CLIENT_LOGO_SRC}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    </div>
                    {custom.showOnlineDots && (
                      <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#0e1118] bg-[#34d399]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-[12.5px] font-semibold text-[#F3F4F6]">
                      Предпросмотр чата
                    </div>
                    <div className="text-[10.5px] text-[#34d399]">в сети</div>
                  </div>
                </div>
                <span
                  className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 font-mono-num text-[10.5px] font-bold text-[#0b0e14]"
                  style={{backgroundColor: activeAccent.hex}}
                >
                  3
                </span>
              </div>

              {/* Sample incoming bubble */}
              <div className="flex items-end gap-2">
                <div
                  className="luna-msg-bubble luna-msg-bubble-in glass-bubble-in text-[12.5px] text-[#F3F4F6]"
                  style={{maxWidth: `${Math.min(custom.bubbleMaxWidth, 86)}%`}}
                >
                  Смотри, как выглядят пузыри и аватарки!
                  <span className="ml-2 text-[10px] text-white/50">
                    {settings.showTimeSeconds ? '14:22:08' : '14:22'}
                  </span>
                </div>
              </div>

              {/* Sample outgoing bubble */}
              <div className="flex justify-end">
                <div
                  className="luna-msg-bubble luna-msg-bubble-out glass-bubble-out text-[12.5px] text-white"
                  style={{maxWidth: `${Math.min(custom.bubbleMaxWidth, 86)}%`}}
                >
                  Всё применяется мгновенно ✨
                  <span className="ml-2 inline-flex items-center gap-0.5 align-bottom text-[10px] text-white/65">
                    {settings.showTimeSeconds ? '14:22:19' : '14:22'}
                    <CheckCheck
                      className="h-3.5 w-3.5"
                      style={{color: activeAccent.hex}}
                    />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Accent Color Section */}
        <section>
          <div className="mb-2 flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-[#9CA3AF]" />
              <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                Цвет выделения
              </h2>
            </div>
            <span className="text-[11px] font-medium text-[#E5E7EB]">
              {activeAccent.label}
            </span>
          </div>

          <div className="glass-subcard rounded-2xl p-3.5">
            <div className="mb-2.5 text-[11.5px] text-[#9CA3AF]">
              Цвет счётчиков, переключателей и активных кнопок
            </div>
            <div className="grid grid-cols-7 gap-2">
              {ACCENT_COLORS.map((preset) => {
                const selected = custom.accentColor === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-label={preset.label}
                    aria-pressed={selected}
                    title={preset.label}
                    onClick={() => {
                      hapticSelection();
                      updateCustom({accentColor: preset.id as AccentColorId});
                    }}
                    className={`tap-bounce flex aspect-square w-full items-center justify-center rounded-full border border-white/15 bg-white/[0.04] transition-transform cursor-pointer ${
                      selected ? 'scale-105 bg-white/[0.12]' : 'hover:scale-105'
                    }`}
                  >
                    <span
                      className={`h-6 w-6 rounded-full ${preset.swatchClass} ${
                        selected
                          ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0c0c10]'
                          : 'opacity-85'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Message Bubbles Customization */}
        <section>
          <div className="mb-2 flex items-center gap-2 px-1">
            <MessageSquare className="h-3.5 w-3.5 text-[#9CA3AF]" />
            <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              Вид сообщений
            </h2>
          </div>

          <div className="glass-subcard space-y-3.5 rounded-2xl p-3.5">
            {/* Corner Radius */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-medium text-[#F3F4F6]">
                  Закругление углов
                </span>
                <span className="font-mono-num rounded-full border border-white/[0.12] bg-white/[0.07] px-2 py-0.5 text-[11px] text-[#E5E7EB]">
                  {custom.bubbleRadius} px
                </span>
              </div>
              <LiquidSlider
                min={4}
                max={26}
                step={1}
                value={custom.bubbleRadius}
                ariaLabel="Скругление углов пузырей"
                accentColor="#38BDF8"
                onChange={(val) => updateCustom({bubbleRadius: val})}
              />
            </div>

            {/* Max Width */}
            <div className="space-y-1.5 border-t border-white/[0.07] pt-3">
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-medium text-[#F3F4F6]">
                  Ширина сообщений
                </span>
                <span className="font-mono-num rounded-full border border-white/[0.12] bg-white/[0.07] px-2 py-0.5 text-[11px] text-[#E5E7EB]">
                  {custom.bubbleMaxWidth}%
                </span>
              </div>
              <LiquidSlider
                min={68}
                max={94}
                step={1}
                value={custom.bubbleMaxWidth}
                ariaLabel="Максимальная ширина пузырей"
                accentColor="#38BDF8"
                onChange={(val) => updateCustom({bubbleMaxWidth: val})}
              />
            </div>

            {/* Padding Density */}
            <div className="space-y-2 border-t border-white/[0.07] pt-3">
              <div className="text-[12.5px] font-medium text-[#F3F4F6]">
                Отступы внутри сообщения
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    {id: 'compact', label: 'Плотно'},
                    {id: 'normal', label: 'Обычно'},
                    {id: 'spacious', label: 'Просторно'},
                  ] as Array<{id: DensityPreset; label: string}>
                ).map((opt) => {
                  const active = custom.messageDensity === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        updateCustom({messageDensity: opt.id});
                      }}
                      className={`tap-bounce h-8 rounded-xl border text-[11.5px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-white/35 bg-white/[0.14] text-white'
                          : 'border-white/[0.08] bg-white/[0.04] text-[#9CA3AF] hover:bg-white/[0.08]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Line Spacing */}
            <div className="space-y-2 border-t border-white/[0.07] pt-3">
              <div className="text-[12.5px] font-medium text-[#F3F4F6]">
                Расстояние между строками
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    {id: 'tight', label: 'Уже'},
                    {id: 'normal', label: 'Стандарт'},
                    {id: 'relaxed', label: 'Шире'},
                  ] as Array<{id: LineSpacingPreset; label: string}>
                ).map((opt) => {
                  const active = custom.lineSpacing === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        updateCustom({lineSpacing: opt.id});
                      }}
                      className={`tap-bounce h-8 rounded-xl border text-[11.5px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-white/35 bg-white/[0.14] text-white'
                          : 'border-white/[0.08] bg-white/[0.04] text-[#9CA3AF] hover:bg-white/[0.08]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tail corner toggle */}
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                updateCustom({bubbleTail: !custom.bubbleTail});
              }}
              className="tap-bounce flex min-h-[48px] w-full items-center justify-between gap-3 border-t border-white/[0.07] pt-3 text-left cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium text-[#F3F4F6]">
                  Хвостик у сообщений
                </div>
                <div className="mt-0.5 text-[11px] text-[#8B8F9C]">
                  Выключите, чтобы углы были ровными с двух сторон
                </div>
              </div>
              <ToggleSwitch
                checked={custom.bubbleTail}
                label="Хвостик у сообщений"
              />
            </button>
          </div>
        </section>

        {/* Avatars Section */}
        <section>
          <div className="mb-2 flex items-center gap-2 px-1">
            <Circle className="h-3.5 w-3.5 text-[#9CA3AF]" />
            <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              Форма аватарок
            </h2>
          </div>

          <div className="glass-subcard space-y-3 rounded-2xl p-3.5">
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  {id: 'circle', label: 'Круг', radius: '9999px'},
                  {id: 'squircle', label: 'Скруглённый', radius: '28%'},
                  {id: 'square', label: 'Квадрат', radius: '9px'},
                ] as Array<{id: AvatarShape; label: string; radius: string}>
              ).map((shape) => {
                const active = custom.avatarShape === shape.id;
                return (
                  <button
                    key={shape.id}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      updateCustom({avatarShape: shape.id});
                    }}
                    className={`tap-bounce flex flex-col items-center gap-2 rounded-2xl border p-2.5 transition-colors cursor-pointer ${
                      active
                        ? 'border-white/35 bg-white/[0.12] text-white'
                        : 'border-white/[0.08] bg-white/[0.03] text-[#9CA3AF] hover:bg-white/[0.07]'
                    }`}
                  >
                    <span
                      className="block h-9 w-9 overflow-hidden border border-white/25 bg-[#151a26]"
                      style={{borderRadius: shape.radius}}
                    >
                      <img
                        src={CLIENT_LOGO_SRC}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    </span>
                    <span className="text-[11.5px] font-medium">{shape.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                hapticSelection();
                updateCustom({showOnlineDots: !custom.showOnlineDots});
              }}
              className="tap-bounce flex min-h-[48px] w-full items-center justify-between gap-3 border-t border-white/[0.07] pt-3 text-left cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium text-[#F3F4F6]">
                  Зелёная точка «в сети»
                </div>
                <div className="mt-0.5 text-[11px] text-[#8B8F9C]">
                  Показывать на аватарке, если человек онлайн
                </div>
              </div>
              <ToggleSwitch
                checked={custom.showOnlineDots}
                label="Зелёная точка «в сети»"
              />
            </button>
          </div>
        </section>

        {/* Chat List Section */}
        <section>
          <div className="mb-2 flex items-center gap-2 px-1">
            <LayoutList className="h-3.5 w-3.5 text-[#9CA3AF]" />
            <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              Вид списка чатов
            </h2>
          </div>

          <div className="glass-subcard space-y-3 rounded-2xl p-3.5">
            <div className="space-y-2">
              <div className="text-[12.5px] font-medium text-[#F3F4F6]">
                Размер строк
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    {id: 'compact', label: 'Компактно'},
                    {id: 'normal', label: 'Обычно'},
                    {id: 'spacious', label: 'Крупно'},
                  ] as Array<{id: DensityPreset; label: string}>
                ).map((opt) => {
                  const active = custom.chatListDensity === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        updateCustom({chatListDensity: opt.id});
                      }}
                      className={`tap-bounce h-8 rounded-xl border text-[11.5px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-white/35 bg-white/[0.14] text-white'
                          : 'border-white/[0.08] bg-white/[0.04] text-[#9CA3AF] hover:bg-white/[0.08]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                hapticSelection();
                updateCustom({showChatDividers: !custom.showChatDividers});
              }}
              className="tap-bounce flex min-h-[48px] w-full items-center justify-between gap-3 border-t border-white/[0.07] pt-3 text-left cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium text-[#F3F4F6]">
                  Линии между чатами
                </div>
                <div className="mt-0.5 text-[11px] text-[#8B8F9C]">
                  Тонкое разделение строк в списке
                </div>
              </div>
              <ToggleSwitch
                checked={custom.showChatDividers}
                label="Линии между чатами"
              />
            </button>

            <button
              type="button"
              onClick={() => {
                hapticSelection();
                updateCustom({showStories: !custom.showStories});
              }}
              className="tap-bounce flex min-h-[48px] w-full items-center justify-between gap-3 border-t border-white/[0.07] pt-3 text-left cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium text-[#F3F4F6]">
                  Истории сверху
                </div>
                <div className="mt-0.5 text-[11px] text-[#8B8F9C]">
                  Показывать кружки историй рядом с поиском
                </div>
              </div>
              <ToggleSwitch
                checked={custom.showStories}
                label="Истории сверху"
              />
            </button>
          </div>
        </section>

        {/* Glass & Effects Section */}
        <section>
          <div className="mb-2 flex items-center gap-2 px-1">
            <Sparkles className="h-3.5 w-3.5 text-[#9CA3AF]" />
            <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              Размытие и плавность
            </h2>
          </div>

          <div className="glass-subcard space-y-3.5 rounded-2xl p-3.5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-medium text-[#F3F4F6]">
                  Сила размытия
                </span>
                <span className="font-mono-num rounded-full border border-white/[0.12] bg-white/[0.07] px-2 py-0.5 text-[11px] text-[#E5E7EB]">
                  {custom.glassBlurScale}%
                </span>
              </div>
              <LiquidSlider
                min={0}
                max={150}
                step={5}
                value={custom.glassBlurScale}
                ariaLabel="Сила размытия панелей"
                accentColor="#38BDF8"
                onChange={(val) => updateCustom({glassBlurScale: val})}
              />
              <div className="text-[10.5px] text-[#8B8F9C]">
                Работает в стеклянных темах (0% — полностью без размытия)
              </div>
            </div>

            <div className="space-y-1.5 border-t border-white/[0.07] pt-3">
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-medium text-[#F3F4F6]">
                  Затемнение обоев
                </span>
                <span className="font-mono-num rounded-full border border-white/[0.12] bg-white/[0.07] px-2 py-0.5 text-[11px] text-[#E5E7EB]">
                  {custom.chatBgDim}%
                </span>
              </div>
              <LiquidSlider
                min={0}
                max={75}
                step={5}
                value={custom.chatBgDim}
                ariaLabel="Затемнение фона чата"
                accentColor="#38BDF8"
                onChange={(val) => updateCustom({chatBgDim: val})}
              />
            </div>

            <button
              type="button"
              onClick={() => {
                hapticSelection();
                updateCustom({reduceAnimations: !custom.reduceAnimations});
              }}
              className="tap-bounce flex min-h-[48px] w-full items-center justify-between gap-3 border-t border-white/[0.07] pt-3 text-left cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium text-[#F3F4F6]">
                  Меньше анимаций
                </div>
                <div className="mt-0.5 text-[11px] text-[#8B8F9C]">
                  Работает быстрее и экономит заряд
                </div>
              </div>
              <ToggleSwitch
                checked={custom.reduceAnimations}
                label="Меньше анимаций"
              />
            </button>
          </div>
        </section>

        {/* Input & Behavior Section */}
        <section>
          <div className="mb-2 flex items-center gap-2 px-1">
            <CornerDownLeft className="h-3.5 w-3.5 text-[#9CA3AF]" />
            <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              Клавиатура и вибрация
            </h2>
          </div>

          <div className="glass-subcard space-y-2 rounded-2xl p-2">
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                updateCustom({sendOnEnter: !custom.sendOnEnter});
              }}
              className="tap-bounce flex min-h-[54px] w-full items-center justify-between gap-3 rounded-xl px-2 py-2 text-left transition-colors active:bg-white/[0.08] md:hover:bg-white/[0.05] cursor-pointer"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <CornerDownLeft className="mt-0.5 h-4 w-4 shrink-0 text-[#9CA3AF]" />
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-[#F3F4F6]">
                    Отправлять по Enter
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-[#8B8F9C]">
                    Если выключено: Enter — новая строка, Ctrl+Enter — отправка
                  </div>
                </div>
              </div>
              <ToggleSwitch
                checked={custom.sendOnEnter}
                label="Отправлять по Enter"
              />
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !custom.hapticsEnabled;
                updateCustom({hapticsEnabled: next});
                if (next) hapticSelection();
              }}
              className="tap-bounce flex min-h-[54px] w-full items-center justify-between gap-3 rounded-xl border-t border-white/[0.06] px-2 py-2 text-left transition-colors active:bg-white/[0.08] md:hover:bg-white/[0.05] cursor-pointer"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <Vibrate className="mt-0.5 h-4 w-4 shrink-0 text-[#9CA3AF]" />
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-[#F3F4F6]">
                    Вибрация при нажатии
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-[#8B8F9C]">
                    Лёгкий отклик при нажатии кнопок
                  </div>
                </div>
              </div>
              <ToggleSwitch
                checked={custom.hapticsEnabled}
                label="Вибрация при нажатии"
              />
            </button>
          </div>
        </section>

        {/* Reset Customization */}
        {isCustomModified && (
          <section className="pt-1">
            <button
              type="button"
              onClick={handleResetCustom}
              className={`tap-bounce flex h-11 w-full items-center justify-center gap-2 rounded-2xl border text-[13px] font-medium transition-colors cursor-pointer ${
                confirmReset
                  ? 'border-red-400/50 bg-red-500/20 text-red-200'
                  : 'border-white/[0.12] bg-white/[0.05] text-[#D1D5DB] hover:bg-white/[0.09]'
              }`}
            >
              <RotateCcw className="h-4 w-4" />
              <span>
                {confirmReset
                  ? 'Нажмите ещё раз для сброса'
                  : 'Вернуть стандартный вид'}
              </span>
            </button>
          </section>
        )}
      </div>
    </aside>
  );
};
