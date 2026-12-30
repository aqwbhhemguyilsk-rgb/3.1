import React, {useCallback, useEffect, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {Check, Copy, FileSearch, Forward, Link2} from 'lucide-react';
import {MetadataInspectorModal} from './MetadataInspectorModal';
import {hapticSelection, pushBackHandler, triggerHaptic} from '../utils/native';

export interface LinkActionTarget {
  url: string;
  label?: string;
}

interface LinkActionModalProps {
  link: LinkActionTarget | null;
  onClose: () => void;
  onForward: (url: string) => void;
  onNotify: (msg: string) => void;
}

const CLOSE_GUARD_MS = 280;

async function copyTextSafe(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const LinkActionModal: React.FC<LinkActionModalProps> = ({
  link,
  onClose,
  onForward,
  onNotify,
}) => {
  const [copied, setCopied] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const openedAtRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setCopied(false);
    setInspectorOpen(false);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    if (link) {
      openedAtRef.current = Date.now();
    }
  }, [link?.url]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!link) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    const removeBack = pushBackHandler(() => {
      onClose();
      return true;
    });
    return () => {
      document.removeEventListener('keydown', onKey);
      removeBack();
    };
  }, [link, onClose]);

  const handleBackdropClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.stopPropagation();
      if (Date.now() - openedAtRef.current < CLOSE_GUARD_MS) {
        e.preventDefault();
        return;
      }
      onClose();
    },
    [onClose]
  );

  if (!link) return null;

  const trimmedLabel = link.label?.trim();
  const displayUrl = link.url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  const showLabel = Boolean(
    trimmedLabel &&
      trimmedLabel !== link.url &&
      trimmedLabel !== link.url.replace(/^https?:\/\//i, '') &&
      trimmedLabel !== displayUrl
  );

  const handleCopy = async () => {
    triggerHaptic('light');
    const ok = await copyTextSafe(link.url);
    if (ok) {
      setCopied(true);
      onNotify('Ссылка скопирована');
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        onClose();
      }, 380);
    } else {
      onNotify('Не удалось скопировать ссылку');
    }
  };

  const handleForward = () => {
    hapticSelection();
    onForward(link.url);
  };

  return ReactDOM.createPortal(
    <div
      className="luna-context-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4 animate-backdrop-in"
      onClick={handleBackdropClick}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div
        role="menu"
        aria-label="Действия со ссылкой"
        className="luna-context-menu animate-ctx-menu-in w-[236px] max-w-[calc(100vw-32px)] overflow-hidden rounded-2xl p-1.5"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div className="mb-1 flex items-center gap-2 border-b border-white/[0.08] px-2.5 pt-1.5 pb-2">
          <Link2 className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
          <div className="min-w-0 flex-1">
            {showLabel && (
              <p className="truncate text-[12px] font-medium leading-tight text-[#F3F4F6]">
                {trimmedLabel}
              </p>
            )}
            <p
              className={`${
                showLabel ? 'mt-0.5 text-[11px] text-[#9CA3AF]' : 'text-[11.5px] text-[#F3F4F6]'
              } select-text truncate leading-snug`}
              title={link.url}
            >
              {displayUrl || link.url}
            </p>
          </div>
        </div>

        <div className="space-y-0.5">
          <button
            type="button"
            role="menuitem"
            onClick={() => void handleCopy()}
            className="flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] font-medium text-[#F3F4F6] transition-colors md:hover:bg-white/[0.08] active:bg-white/[0.12] cursor-pointer"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
            )}
            <span className="truncate">{copied ? 'Скопировано' : 'Копировать'}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={handleForward}
            className="flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] font-medium text-[#F3F4F6] transition-colors md:hover:bg-white/[0.08] active:bg-white/[0.12] cursor-pointer"
          >
            <Forward className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
            <span className="truncate">Переслать</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              hapticSelection();
              setInspectorOpen(true);
            }}
            className="flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] font-medium text-[#F3F4F6] transition-colors md:hover:bg-white/[0.08] active:bg-white/[0.12] cursor-pointer"
          >
            <FileSearch className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
            <span className="truncate">Разобрать ссылку</span>
          </button>
        </div>
      </div>

      <MetadataInspectorModal
        open={inspectorOpen}
        url={link.url}
        onClose={() => setInspectorOpen(false)}
        onNotify={onNotify}
      />
    </div>,
    document.body
  );
};
