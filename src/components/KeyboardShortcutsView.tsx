import React from 'react';
import {Keyboard} from 'lucide-react';
import {TgBadge, TgSettingsGroup, TgSubViewShell} from './settings/SettingsPrimitives';

interface KeyboardShortcutsViewProps {
  onBack: () => void;
}

interface ShortcutRow {
  label: string;
  keys: string[];
}

const CHAT_SHORTCUTS: ShortcutRow[] = [
  {label: 'Отправить сообщение', keys: ['Enter']},
  {label: 'Перенос строки', keys: ['Shift', 'Enter']},
  {label: 'Отправить (если Enter переносит)', keys: ['Ctrl', 'Enter']},
  {label: 'Закрыть модальное окно / чат', keys: ['Esc']},
];

const FORMATTING_SHORTCUTS: ShortcutRow[] = [
  {label: 'Жирный текст', keys: ['Ctrl', 'B']},
  {label: 'Курсив', keys: ['Ctrl', 'I']},
  {label: 'Подчёркнутый', keys: ['Ctrl', 'U']},
  {label: 'Зачёркнутый', keys: ['Ctrl', 'Shift', 'X']},
  {label: 'Моноширинный код', keys: ['Ctrl', 'Shift', 'M']},
  {label: 'Добавить ссылку', keys: ['Ctrl', 'K']},
];

const NAV_SHORTCUTS: ShortcutRow[] = [
  {label: 'Назад / отмена', keys: ['Esc']},
  {label: 'Поиск по странице', keys: ['Ctrl', 'F']},
  {label: 'Копировать выделенное', keys: ['Ctrl', 'C']},
  {label: 'Вставить текст или фото', keys: ['Ctrl', 'V']},
];

const ShortcutItem: React.FC<{row: ShortcutRow}> = ({row}) => (
  <div className="relative flex min-h-[46px] items-center justify-between gap-3 px-3.5 py-2.5 tg-settings-divider-item">
    <span className="truncate text-[13.5px] text-[#F3F4F6]">{row.label}</span>
    <span className="flex shrink-0 items-center gap-1">
      {row.keys.map((k, idx) => (
        <React.Fragment key={`${k}-${idx}`}>
          {idx > 0 && <span className="text-[11px] text-[#6B7280]">+</span>}
          <kbd className="rounded-md border border-white/[0.16] bg-white/[0.08] px-2 py-0.5 font-mono-num text-[11px] font-medium text-[#E5E7EB] shadow-[inset_0_-1px_0_rgba(0,0,0,0.35)]">
            {k}
          </kbd>
        </React.Fragment>
      ))}
    </span>
  </div>
);

export const KeyboardShortcutsView: React.FC<KeyboardShortcutsViewProps> = ({onBack}) => (
  <TgSubViewShell title="Горячие клавиши" onBack={onBack}>
    <div className="flex flex-col items-center px-3 py-2 text-center">
      <TgBadge color="orange" className="!h-14 !w-14 !rounded-[18px] mb-2.5">
        <Keyboard className="h-7 w-7" />
      </TgBadge>
      <p className="text-[12.5px] leading-relaxed text-[#9CA3AF]">
        Быстрое управление чатами и форматированием с клавиатуры. Поведение Enter можно изменить в разделе «Основные настройки».
      </p>
    </div>

    <TgSettingsGroup title="Сообщения">
      {CHAT_SHORTCUTS.map((row) => (
        <ShortcutItem key={row.label} row={row} />
      ))}
    </TgSettingsGroup>

    <TgSettingsGroup title="Форматирование текста">
      {FORMATTING_SHORTCUTS.map((row) => (
        <ShortcutItem key={row.label} row={row} />
      ))}
    </TgSettingsGroup>

    <TgSettingsGroup
      title="Навигация"
      footer="На macOS вместо клавиши Ctrl используйте Cmd (⌘)."
    >
      {NAV_SHORTCUTS.map((row) => (
        <ShortcutItem key={row.label} row={row} />
      ))}
    </TgSettingsGroup>
  </TgSubViewShell>
);
