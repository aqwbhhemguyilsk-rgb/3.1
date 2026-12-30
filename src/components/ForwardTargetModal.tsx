import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {Bookmark, Check, Forward, Loader2, Music, Pencil, Search, Send, X} from 'lucide-react';
import {Avatar} from './Avatar';
import {pushBackHandler, triggerHaptic} from '../utils/native';
import {useLongPress} from '../utils/useLongPress';

export interface ForwardChatTarget {
  id: string;
  title: string;
  username?: string;
  subtitle?: string;
  isSaved?: boolean;
}

interface ForwardTargetModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  headerIcon?: 'forward' | 'music';
  headerThumbUrl?: string;
  targets: ForwardChatTarget[];
  zIndexClass?: string;
  onClose: () => void;
  onSubmit: (
    targetIds: string[],
    options?: {dropAuthor?: boolean; dropMediaCaptions?: boolean}
  ) => Promise<void>;
}

const ForwardTargetRow: React.FC<{
  target: ForwardChatTarget;
  multiSelect: boolean;
  selected: boolean;
  busy: boolean;
  disabled: boolean;
  onTap: (id: string) => void;
  onEnterMultiSelect: (id: string) => void;
}> = React.memo(
  ({target, multiSelect, selected, busy, disabled, onTap, onEnterMultiSelect}) => {
    const lastLongPressAtRef = useRef(0);
    const {handlers, consumeLongPress} = useLongPress(
      () => {
        if (disabled) return;
        lastLongPressAtRef.current = Date.now();
        window.getSelection?.()?.removeAllRanges?.();
        triggerHaptic('medium');
        onEnterMultiSelect(target.id);
      },
      {delayMs: 380, moveThresholdPx: 14, haptic: false}
    );

    const handleClick = () => {
      if (disabled) return;
      if (consumeLongPress()) return;
      onTap(target.id);
    };

    const handleContextMenu = (e: React.MouseEvent) => {
      e.preventDefault();
      if (disabled) return;
      window.getSelection?.()?.removeAllRanges?.();
      if (Date.now() - lastLongPressAtRef.current < 900) return;
      lastLongPressAtRef.current = Date.now();
      triggerHaptic('medium');
      onEnterMultiSelect(target.id);
    };

    const isSavedRow = Boolean(target.isSaved);

    return (
      <button
        type="button"
        disabled={disabled}
        draggable={false}
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        {...handlers}
        aria-pressed={multiSelect ? selected : undefined}
        className={`touch-no-callout flex w-full select-none items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors disabled:opacity-60 cursor-pointer touch-pan-y ${
          selected
            ? 'bg-sky-500/15 ring-1 ring-inset ring-sky-400/35'
            : 'hover:bg-white/[0.08] active:bg-white/[0.12]'
        }`}
      >
        {isSavedRow ? (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-500/20 text-sky-400">
            <Bookmark className="h-4 w-4" />
          </div>
        ) : (
          <Avatar
            id={target.id}
            title={target.title}
            isSaved={target.isSaved}
            size="sm"
          />
        )}

        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-medium text-[#F3F4F6]">
            {target.title}
          </div>
          {(target.subtitle || target.username) && (
            <div className="truncate text-[11px] text-white/50">
              {target.subtitle || `@${target.username}`}
            </div>
          )}
        </div>

        {busy ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-400" />
        ) : multiSelect ? (
          <span
            aria-hidden="true"
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-all duration-150 ${
              selected
                ? 'border-sky-400 bg-sky-500 text-white shadow-[0_0_12px_rgba(14,165,233,0.45)] scale-100'
                : 'border-zinc-500/80 bg-zinc-700/45 text-transparent scale-95'
            }`}
          >
            <Check className="h-3.5 w-3.5" strokeWidth={3} />
          </span>
        ) : null}
      </button>
    );
  }
);

ForwardTargetRow.displayName = 'ForwardTargetRow';

export const ForwardTargetModal: React.FC<ForwardTargetModalProps> = ({
  open,
  title,
  subtitle,
  headerIcon = 'forward',
  headerThumbUrl,
  targets,
  zIndexClass = 'z-[10002]',
  onClose,
  onSubmit,
}) => {
  const [search, setSearch] = useState('');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [busySingleId, setBusySingleId] = useState<string | null>(null);
  const [dropAuthor, setDropAuthor] = useState(false);
  const [dropMediaCaptions, setDropMediaCaptions] = useState(false);
  const wasOpenRef = useRef(false);

  // Reset state whenever the modal opens/closes
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setSearch('');
      setSelectionMode(false);
      setSelectedIds([]);
      setSubmitting(false);
      setBusySingleId(null);
      setDropAuthor(false);
      setDropMediaCaptions(false);
    }
    wasOpenRef.current = open;
  }, [open]);

  const multiSelect = selectionMode || selectedIds.length > 0;
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  // Escape & Android back handling: first clear multi-select, then close
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        if (submitting) return;
        if (multiSelect) {
          setSelectionMode(false);
          setSelectedIds([]);
        } else {
          onClose();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);
    const removeBack = pushBackHandler(() => {
      if (submitting) return true;
      if (multiSelect) {
        setSelectionMode(false);
        setSelectedIds([]);
        return true;
      }
      onClose();
      return true;
    });
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      removeBack();
    };
  }, [open, submitting, multiSelect, onClose]);

  const filteredTargets = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return targets;
    return targets.filter((t) => {
      if (t.title.toLowerCase().includes(q)) return true;
      if (t.username && t.username.toLowerCase().includes(q)) return true;
      if (t.isSaved && ('избранное'.includes(q) || 'saved'.includes(q))) return true;
      return false;
    });
  }, [targets, search]);

  const handleEnterMultiSelect = useCallback((id: string) => {
    setSelectionMode(true);
    setSelectedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const handleToggleSelectionMode = useCallback(() => {
    if (submitting) return;
    triggerHaptic('selection');
    if (selectionMode || selectedIds.length > 0) {
      setSelectionMode(false);
      setSelectedIds([]);
    } else {
      setSelectionMode(true);
    }
  }, [submitting, selectionMode, selectedIds.length]);

  const handleTapRow = useCallback(
    (id: string) => {
      if (submitting) return;
      if (multiSelect) {
        triggerHaptic('selection');
        setSelectedIds((prev) =>
          prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
        );
        return;
      }
      // Single-tap when not in multi-select mode -> send immediately to this chat
      setSubmitting(true);
      setBusySingleId(id);
      void onSubmit([id], {dropAuthor, dropMediaCaptions}).finally(() => {
        setBusySingleId(null);
        setSubmitting(false);
      });
    },
    [multiSelect, submitting, onSubmit, dropAuthor, dropMediaCaptions]
  );

  const handleSendSelected = useCallback(() => {
    if (submitting || selectedIds.length === 0) return;
    triggerHaptic('medium');
    setSubmitting(true);
    void onSubmit([...selectedIds], {dropAuthor, dropMediaCaptions}).finally(() => {
      setSubmitting(false);
    });
  }, [selectedIds, submitting, onSubmit, dropAuthor, dropMediaCaptions]);

  if (!open) return null;

  const headerTitle = multiSelect
    ? selectedIds.length === 0
      ? 'Выберите чаты'
      : selectedIds.length === 1
        ? 'Чат выбран'
        : `Выбрано чатов: ${selectedIds.length}`
    : title;

  const headerSubtitle = multiSelect ? subtitle || title : subtitle;

  return ReactDOM.createPortal(
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-backdrop-in`}
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={headerTitle}
        className="glass-card flex max-h-[82dvh] w-full max-w-sm flex-col overflow-hidden rounded-3xl animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {headerThumbUrl ? (
              <img
                src={headerThumbUrl}
                alt=""
                className="h-8 w-8 shrink-0 rounded-lg border border-white/15 object-cover"
              />
            ) : headerIcon === 'music' ? (
              <Music className="h-4 w-4 shrink-0 text-sky-400" />
            ) : (
              <Forward className="h-4 w-4 shrink-0 text-sky-400" />
            )}
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-white">
                {headerTitle}
              </div>
              {headerSubtitle && (
                <div className="truncate text-[11px] text-white/55">
                  {headerSubtitle}
                </div>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {selectedIds.length > 0 && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  triggerHaptic('selection');
                  setSelectedIds([]);
                  setSelectionMode(false);
                }}
                className="rounded-full px-2 py-1 text-[11.5px] font-medium text-sky-400 transition hover:bg-sky-500/15 disabled:opacity-50 cursor-pointer"
              >
                Сбросить
              </button>
            )}
            {targets.length > 1 && (
              <button
                type="button"
                disabled={submitting}
                onClick={handleToggleSelectionMode}
                aria-pressed={multiSelect}
                aria-label={
                  multiSelect ? 'Выйти из выбора нескольких чатов' : 'Выбрать несколько чатов'
                }
                title={multiSelect ? 'Готово' : 'Выбрать несколько'}
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition disabled:opacity-50 cursor-pointer ${
                  multiSelect
                    ? 'bg-sky-500/20 text-sky-400 ring-1 ring-inset ring-sky-400/40'
                    : 'text-white/65 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Pencil className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white disabled:opacity-50 cursor-pointer"
              aria-label="Закрыть"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Search + Multi-select hint */}
        <div className="shrink-0 space-y-1.5 border-b border-white/[0.08] px-3 pt-3 pb-2.5">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-white/40" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск чата..."
              className="h-9 w-full rounded-xl border border-white/10 bg-white/5 pl-9 pr-3 text-xs text-white placeholder:text-white/40 focus:border-sky-400/50 focus:outline-none"
            />
          </div>
          {!multiSelect && targets.length > 1 && (
            <p className="px-1 text-[10.5px] text-white/40">
              Нажмите карандашик или зажмите чат для выбора нескольких
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-1 pt-1">
            <label className="flex items-center gap-1.5 text-[11.5px] text-white/75 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={dropAuthor}
                onChange={(e) => setDropAuthor(e.target.checked)}
                className="h-3.5 w-3.5 accent-sky-400 rounded"
              />
              <span>Скрыть отправителя</span>
            </label>
            <label className="flex items-center gap-1.5 text-[11.5px] text-white/75 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={dropMediaCaptions}
                onChange={(e) => setDropMediaCaptions(e.target.checked)}
                className="h-3.5 w-3.5 accent-sky-400 rounded"
              />
              <span>Скрыть подпись</span>
            </label>
          </div>
        </div>

        {/* Target Chat List */}
        <div className="touch-no-callout min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 tg-scroll space-y-0.5">
          {filteredTargets.length === 0 ? (
            <div className="py-8 text-center text-xs text-white/45">
              Чаты не найдены
            </div>
          ) : (
            filteredTargets.map((target) => (
              <ForwardTargetRow
                key={`fwd-${target.id}`}
                target={target}
                multiSelect={multiSelect}
                selected={selectedSet.has(target.id)}
                busy={busySingleId === target.id}
                disabled={submitting}
                onTap={handleTapRow}
                onEnterMultiSelect={handleEnterMultiSelect}
              />
            ))
          )}
        </div>

        {/* Multi-select Send Footer */}
        {multiSelect && (
          <div className="shrink-0 border-t border-white/10 px-3.5 py-3">
            <button
              type="button"
              disabled={submitting}
              onClick={handleSendSelected}
              className="tap-bounce flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-sky-500 px-4 text-[14px] font-semibold text-white shadow-[0_6px_22px_rgba(14,165,233,0.4)] transition hover:bg-sky-400 active:scale-[0.98] disabled:opacity-60 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Отправка…</span>
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  <span>
                    Отправить ({selectedIds.length})
                  </span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
