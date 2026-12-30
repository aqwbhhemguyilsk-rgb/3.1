import React, {useEffect, useState} from 'react';
import {
  Bold,
  Code,
  EyeOff,
  Italic,
  Link2,
  Quote,
  Strikethrough,
  Trash2,
  X,
} from 'lucide-react';
import type {MessageFormatEntityRef, MessageFormatType} from '../types/telegram';
import {FORMAT_TYPE_LABELS, sanitizeLinkUrl} from '../utils/textFormatting';
import {hapticImpactLight, hapticSelection} from '../utils/native';

interface FormattingToolbarProps {
  open: boolean;
  draft: string;
  entities: MessageFormatEntityRef[];
  onApplyStyle: (type: MessageFormatType, url?: string) => void;
  onRemoveEntity: (index: number) => void;
  onClearAll: () => void;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

const STYLE_BUTTONS: Array<{
  type: Exclude<MessageFormatType, 'textUrl' | 'underline'>;
  label: string;
  icon: React.ReactNode;
}> = [
  {type: 'bold', label: 'Жирный', icon: <Bold className="h-4 w-4" />},
  {type: 'italic', label: 'Курсив', icon: <Italic className="h-4 w-4" />},
  {type: 'strikethrough', label: 'Зачёркнутый', icon: <Strikethrough className="h-4 w-4" />},
  {type: 'code', label: 'Моноширинный', icon: <Code className="h-4 w-4" />},
  {type: 'blockquote', label: 'Цитата', icon: <Quote className="h-4 w-4" />},
  {type: 'spoiler', label: 'Спойлер', icon: <EyeOff className="h-4 w-4" />},
];

export const FormattingToolbar: React.FC<FormattingToolbarProps> = ({
  open,
  draft,
  entities,
  onApplyStyle,
  onRemoveEntity,
  onClearAll,
  onClose,
  onNotify,
}) => {
  const [linkInputOpen, setLinkInputOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');

  useEffect(() => {
    if (!open) {
      setLinkInputOpen(false);
      setLinkUrl('');
    }
  }, [open]);

  if (!open) return null;

  const handleApplyLink = () => {
    const clean = sanitizeLinkUrl(linkUrl);
    if (!clean) {
      onNotify?.('Введите корректную ссылку (например https://example.com)');
      return;
    }
    hapticSelection();
    onApplyStyle('textUrl', clean);
    setLinkUrl('');
    setLinkInputOpen(false);
  };

  return (
    <div data-no-flow="" className="glass-popover animate-modal-in mx-auto mb-1.5 w-full max-w-3xl rounded-2xl border border-white/[0.12] bg-[#0b1322]/90 px-2 py-1.5 shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
      <div className="flex items-center justify-between gap-1 overflow-x-auto tg-no-scrollbar">
        <div className="flex items-center gap-0.5">
          {STYLE_BUTTONS.map((btn) => (
            <button
              key={btn.type}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                hapticSelection();
                onApplyStyle(btn.type);
              }}
              title={btn.label}
              aria-label={btn.label}
              className="tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[#E5E7EB] transition hover:bg-white/[0.12] hover:text-[#7DD3FC] cursor-pointer"
            >
              {btn.icon}
            </button>
          ))}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              hapticSelection();
              setLinkInputOpen((v) => !v);
            }}
            title="Добавить ссылку"
            aria-label="Добавить ссылку"
            className={`tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition cursor-pointer ${
              linkInputOpen
                ? 'bg-sky-500/25 text-[#7DD3FC]'
                : 'text-[#E5E7EB] hover:bg-white/[0.12] hover:text-[#7DD3FC]'
            }`}
          >
            <Link2 className="h-4 w-4" />
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {entities.length > 0 && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                hapticImpactLight();
                onClearAll();
              }}
              title="Очистить стили"
              aria-label="Очистить все стили"
              className="tap-bounce flex h-7 items-center gap-1 rounded-xl border border-rose-500/25 bg-rose-500/10 px-2 text-[11px] font-medium text-rose-300 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              <span className="hidden sm:inline">Сброс</span>
            </button>
          )}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClose}
            aria-label="Скрыть панель стилей"
            className="tap-bounce flex h-7 w-7 items-center justify-center rounded-xl text-[#9CA3AF] hover:bg-white/[0.1] hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {linkInputOpen && (
        <div className="mt-1.5 flex items-center gap-1.5 border-t border-white/[0.08] pt-1.5">
          <input
            type="url"
            autoFocus
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleApplyLink();
              } else if (e.key === 'Escape') {
                setLinkInputOpen(false);
              }
            }}
            placeholder="https://example.com"
            className="h-8 min-w-0 flex-1 rounded-xl border border-white/[0.14] bg-white/[0.06] px-2.5 text-[12.5px] text-[#F3F4F6] placeholder-[#9CA3AF] outline-none focus:border-sky-400/55"
          />
          <button
            type="button"
            onClick={handleApplyLink}
            className="glass-btn-accent tap-bounce h-8 shrink-0 rounded-xl px-3 text-[12px] font-semibold text-white cursor-pointer"
          >
            OK
          </button>
        </div>
      )}

      {entities.length > 0 ? (
        <div className="mt-1.5 flex items-center gap-1 overflow-x-auto border-t border-white/[0.08] pt-1.5 tg-no-scrollbar">
          {entities.map((ent, idx) => {
            const snippet = draft.slice(ent.offset, ent.offset + ent.length).trim();
            return (
              <span
                key={`${ent.type}-${ent.offset}-${ent.length}-${idx}`}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sky-400/25 bg-sky-500/12 py-0.5 pl-2 pr-1 text-[10.5px] text-[#E0F2FE]"
              >
                <span className="font-semibold text-[#7DD3FC]">
                  {FORMAT_TYPE_LABELS[ent.type]}
                </span>
                {snippet && (
                  <span className="max-w-[90px] truncate text-white/75">
                    «{snippet}»
                  </span>
                )}
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onRemoveEntity(idx)}
                  aria-label="Убрать стиль"
                  className="flex h-3.5 w-3.5 items-center justify-center rounded-full text-white/60 hover:bg-white/15 hover:text-white cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            );
          })}
        </div>
      ) : (
        <p className="mt-1 px-1 text-[10.5px] text-[#9CA3AF]">
          Выделите текст (или примените ко всему сообщению) и выберите стиль
        </p>
      )}
    </div>
  );
};
