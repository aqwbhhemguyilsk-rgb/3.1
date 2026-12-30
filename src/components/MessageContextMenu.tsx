import React, { useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Bookmark,
  Check,
  CheckCheck,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileSearch,
  Film,
  Forward,
  Languages,
  Link2,
  Loader2,
  Music,
  Pencil,
  Pin,
  PinOff,
  Reply,
  Trash2,
} from 'lucide-react';
import { formatReadReceiptTime, type ReadParticipantInfo } from '../services/readReceipts';
import { hapticImpactLight, hapticSelection } from '../utils/native';
import { Avatar } from './Avatar';
import { ReactionPickerBar } from './MessageReactionsBar';

export interface MessageContextMenuProps {
  open: boolean;
  openedAtRef: React.RefObject<number>;
  popoverRef: React.RefObject<HTMLDivElement | null>;
  style: React.CSSProperties;
  canShowReactions: boolean;
  chatId?: string;
  selectedEmoticons: string[];
  onSelectReaction: (emoticon: string, sourceRect?: DOMRect) => void;
  canShowReadReceipt: boolean;
  isRead: boolean;
  chatKind?: 'private' | 'group' | 'channel' | 'saved' | 'bot';
  readReceiptLoading: boolean;
  privateReadDate?: Date | null;
  groupReaders: ReadParticipantInfo[] | null;
  readersExpanded: boolean;
  showSeconds: boolean;
  onToggleReadersExpanded: () => void;
  canReply: boolean;
  canCopy: boolean;
  canCopyLink?: boolean;
  canForward: boolean;
  canSaveToFavorites: boolean;
  canDownloadMedia: boolean;
  downloading: boolean;
  canTogglePin: boolean;
  isPinned: boolean;
  canAddMusicToProfile: boolean;
  musicInProfile: boolean;
  canToggleGif?: boolean;
  isGifInSaved?: boolean;
  canTranslate?: boolean;
  isTranslated?: boolean;
  translating?: boolean;
  canEdit: boolean;
  canSelect?: boolean;
  canInspect?: boolean;
  canDelete: boolean;
  onClose: (force?: boolean) => void;
  onReply: () => void;
  onCopy: () => void;
  onCopyLink?: () => void;
  onForward: () => void;
  onSaveToFavorites: () => void;
  onDownload: () => void;
  albumCount?: number;
  onDownloadAll?: () => void;
  onTogglePin: () => void;
  onToggleProfileMusic: () => void;
  onToggleGif?: () => void;
  onTranslate?: () => void;
  onEdit: () => void;
  onSelect?: () => void;
  onInspect?: () => void;
  onDelete: () => void;
}

const CLOSE_GUARD_MS = 420;

/**
 * Isolated, memoized portal for the message context menu (reactions pill + actions).
 * Uses iOS-style black translucent glass surface and GPU-only transform/opacity enter animation.
 */
export const MessageContextMenu: React.FC<MessageContextMenuProps> = React.memo(({
  open,
  openedAtRef,
  popoverRef,
  style,
  canShowReactions,
  chatId,
  selectedEmoticons,
  onSelectReaction,
  canShowReadReceipt,
  isRead,
  chatKind,
  readReceiptLoading,
  privateReadDate,
  groupReaders,
  readersExpanded,
  showSeconds,
  onToggleReadersExpanded,
  canReply,
  canCopy,
  canCopyLink = false,
  canForward,
  canSaveToFavorites,
  canDownloadMedia,
  downloading,
  canTogglePin,
  isPinned,
  canAddMusicToProfile,
  musicInProfile,
  canToggleGif = false,
  isGifInSaved = false,
  canTranslate = false,
  isTranslated = false,
  translating = false,
  canEdit,
  canSelect = false,
  canInspect = false,
  canDelete,
  onClose,
  onReply,
  onCopy,
  onCopyLink,
  onForward,
  onSaveToFavorites,
  onDownload,
  albumCount,
  onDownloadAll,
  onTogglePin,
  onToggleProfileMusic,
  onToggleGif,
  onTranslate,
  onEdit,
  onSelect,
  onInspect,
  onDelete,
}) => {
  const backdropDownRef = useRef(false);

  useEffect(() => {
    backdropDownRef.current = false;
  }, [open]);

  const canDismissNow = useCallback((): boolean => {
    return Date.now() - (openedAtRef.current ?? 0) >= CLOSE_GUARD_MS;
  }, [openedAtRef]);

  const handleBackdropPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      if (!canDismissNow()) {
        e.preventDefault();
        backdropDownRef.current = false;
        return;
      }
      backdropDownRef.current = true;
    },
    [canDismissNow]
  );

  const handleBackdropPointerCancel = useCallback(() => {
    backdropDownRef.current = false;
  }, []);

  const handleBackdropClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.stopPropagation();
      const startedOnBackdrop = backdropDownRef.current;
      backdropDownRef.current = false;
      if (!startedOnBackdrop || !canDismissNow()) {
        e.preventDefault();
        return;
      }
      onClose(true);
    },
    [canDismissNow, onClose]
  );

  const handleBackdropContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      // Never let a delayed Android contextmenu from the opening long-press dismiss the menu
      e.preventDefault();
      e.stopPropagation();
    },
    []
  );

  if (!open || typeof document === 'undefined') return null;

  const renderReadReceiptSection = () => {
    if (!canShowReadReceipt) return null;

    if (!isRead) {
      return (
        <div className="mb-1 flex items-center gap-2 border-b border-white/[0.08] px-2.5 pt-1.5 pb-2 text-[11.5px] text-white/75">
          <Check className="h-3.5 w-3.5 shrink-0 text-white/70" />
          <span className="truncate">Не прочитано</span>
        </div>
      );
    }

    if (readReceiptLoading) {
      return (
        <div className="mb-1 flex items-center gap-2 border-b border-white/[0.08] px-2.5 pt-1.5 pb-2 text-[11.5px] text-[#9CA3AF]">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#7DD3FC]" />
          <span className="truncate">Загрузка…</span>
        </div>
      );
    }

    if (chatKind === 'private') {
      const label = privateReadDate
        ? `Прочитано ${formatReadReceiptTime(privateReadDate, showSeconds)}`
        : 'Прочитано';
      return (
        <div className="mb-1 flex items-center gap-2 border-b border-white/[0.08] px-2.5 pt-1.5 pb-2 text-[11.5px] text-[#E5E7EB]">
          <CheckCheck className="luna-read-check-glow h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
          <span className="truncate leading-tight">{label}</span>
        </div>
      );
    }

    const readers = groupReaders ?? [];
    if (readers.length === 0) {
      return (
        <div className="mb-1 flex items-center gap-2 border-b border-white/[0.08] px-2.5 pt-1.5 pb-2 text-[11.5px] text-[#E5E7EB]">
          <CheckCheck className="luna-read-check-glow h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
          <span className="truncate">Прочитано</span>
        </div>
      );
    }

    return (
      <div className="mb-1 border-b border-white/[0.08] pb-1">
        <button
          type="button"
          onClick={() => {
            hapticSelection();
            onToggleReadersExpanded();
          }}
          className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-[11.5px] font-medium text-[#E5E7EB] transition-colors md:hover:bg-white/[0.08] active:bg-white/[0.12] cursor-pointer"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <CheckCheck className="luna-read-check-glow h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
            <span className="truncate">Прочитано: {readers.length}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1">
            <span className="flex -space-x-1.5">
              {readers.slice(0, 3).map((p) => (
                <span
                  key={p.userId}
                  className="inline-flex h-5 w-5 overflow-hidden rounded-full ring-1 ring-[#0a0a0e]"
                >
                  <Avatar id={p.userId} title={p.name} size="xs" />
                </span>
              ))}
            </span>
            {readersExpanded ? (
              <ChevronUp className="h-3.5 w-3.5 text-[#9CA3AF]" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-[#9CA3AF]" />
            )}
          </span>
        </button>

        {readersExpanded && (
          <div className="mt-1 max-h-44 space-y-0.5 overflow-y-auto px-1 pb-1 tg-scroll">
            {readers.map((p) => (
              <div
                key={p.userId}
                className="flex items-center gap-2 rounded-xl px-1.5 py-1.5"
              >
                <div className="shrink-0">
                  <Avatar id={p.userId} title={p.name} size="xs" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11.5px] font-medium text-[#F3F4F6]">
                    {p.name}
                  </div>
                  <div className="truncate font-mono-num text-[10px] text-[#9CA3AF]">
                    {formatReadReceiptTime(p.readDate, showSeconds)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return createPortal(
    <>
      <div
        aria-hidden="true"
        onPointerDown={handleBackdropPointerDown}
        onPointerCancel={handleBackdropPointerCancel}
        onClick={handleBackdropClick}
        onContextMenu={handleBackdropContextMenu}
        className="luna-context-backdrop fixed inset-0 z-[79]"
      />
      <div
        ref={popoverRef}
        role="menu"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        style={style}
        className="luna-context-menu animate-ctx-menu-in rounded-2xl p-1.5 tg-scroll"
      >
        {canShowReactions && (
          <div className="mb-1.5">
            <ReactionPickerBar
              compact
              chatId={chatId}
              chatKind={chatKind}
              selectedEmoticons={selectedEmoticons}
              onSelect={onSelectReaction}
            />
          </div>
        )}
        {renderReadReceiptSection()}
        {canReply && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose(true);
              hapticSelection();
              onReply();
            }}
            className="flex h-10 md:h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] md:hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors cursor-pointer"
          >
            <Reply className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
            <span className="truncate">Ответить</span>
          </button>
        )}
        {canCopy && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose(true);
              onCopy();
            }}
            className="flex h-10 md:h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] md:hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
            <span className="truncate">Копировать</span>
          </button>
        )}
        {canCopyLink && onCopyLink && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose(true);
              hapticSelection();
              onCopyLink();
            }}
            className="flex h-10 md:h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] md:hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors cursor-pointer"
          >
            <Link2 className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
            <span className="truncate">Копировать ссылку</span>
          </button>
        )}
        {canTranslate && onTranslate && (
          <button
            type="button"
            role="menuitem"
            disabled={translating}
            onClick={() => {
              onClose(true);
              hapticSelection();
              onTranslate();
            }}
            className="flex h-10 md:h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] md:hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors disabled:opacity-60 cursor-pointer"
          >
            {translating ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#7DD3FC]" />
            ) : (
              <Languages className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
            )}
            <span className="truncate">
              {isTranslated ? 'Показать оригинал' : 'Перевести'}
            </span>
          </button>
        )}
        {canForward && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose(true);
              hapticSelection();
              onForward();
            }}
            className="flex h-10 md:h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] md:hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors cursor-pointer"
          >
            <Forward className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
            <span className="truncate">Переслать</span>
          </button>
        )}
        {canSaveToFavorites && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose(true);
              hapticSelection();
              onSaveToFavorites();
            }}
            className="flex h-10 md:h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] md:hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors cursor-pointer"
          >
            <Bookmark className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
            <span className="truncate">В Избранное</span>
          </button>
        )}
        {canDownloadMedia && (
          <>
            <button
              type="button"
              role="menuitem"
              disabled={downloading}
              onClick={() => {
                onClose(true);
                hapticSelection();
                onDownload();
              }}
              className="flex h-10 md:h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] md:hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors disabled:opacity-50 cursor-pointer"
            >
              {downloading ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#7DD3FC]" />
              ) : (
                <Download className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
              )}
              <span className="truncate">
                {albumCount && albumCount > 1 && onDownloadAll ? 'Скачать это фото' : 'Скачать'}
              </span>
            </button>
            {albumCount && albumCount > 1 && onDownloadAll && (
              <button
                type="button"
                role="menuitem"
                disabled={downloading}
                onClick={() => {
                  onClose(true);
                  hapticSelection();
                  onDownloadAll();
                }}
                className="flex h-10 md:h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] md:hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
                <span className="truncate">Скачать все ({albumCount})</span>
              </button>
            )}
          </>
        )}
        {canInspect && onInspect && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose(true);
              hapticSelection();
              onInspect();
            }}
            className="flex h-10 md:h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] md:hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors cursor-pointer"
          >
            <FileSearch className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
            <span className="truncate">Метаданные</span>
          </button>
        )}
        {canTogglePin && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose(true);
              hapticSelection();
              onTogglePin();
            }}
            className="flex h-10 md:h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] md:hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors cursor-pointer"
          >
            {isPinned ? (
              <PinOff className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
            ) : (
              <Pin className="h-3.5 w-3.5 shrink-0 rotate-45 text-[#7DD3FC]" />
            )}
            <span className="truncate">{isPinned ? 'Открепить' : 'Закрепить'}</span>
          </button>
        )}
        {canAddMusicToProfile && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose(true);
              hapticSelection();
              onToggleProfileMusic();
            }}
            className="flex h-10 md:h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] md:hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors cursor-pointer"
          >
            <Music className={`h-3.5 w-3.5 shrink-0 ${musicInProfile ? 'text-rose-400' : 'text-[#7DD3FC]'}`} />
            <span className="truncate">
              {musicInProfile ? 'Убрать из профиля' : 'Добавить в профиль'}
            </span>
          </button>
        )}
        {canToggleGif && onToggleGif && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose(true);
              hapticSelection();
              onToggleGif();
            }}
            className="flex h-10 md:h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] md:hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors cursor-pointer"
          >
            <Film className={`h-3.5 w-3.5 shrink-0 ${isGifInSaved ? 'text-rose-400' : 'text-[#7DD3FC]'}`} />
            <span className="truncate">
              {isGifInSaved ? 'Удалить из GIF' : 'Сохранить в GIF'}
            </span>
          </button>
        )}
        {canEdit && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose(true);
              hapticSelection();
              onEdit();
            }}
            className="flex h-10 md:h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] md:hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors cursor-pointer"
          >
            <Pencil className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
            <span className="truncate">Изменить</span>
          </button>
        )}
        {canSelect && onSelect && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose(true);
              hapticSelection();
              onSelect();
            }}
            className="flex h-10 md:h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-[#F3F4F6] md:hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors cursor-pointer"
          >
            <CheckSquare className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
            <span className="truncate">Выбрать</span>
          </button>
        )}
        {canDelete && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose(true);
              hapticImpactLight();
              onDelete();
            }}
            className="danger-ghost-anim flex h-10 md:h-9 w-full items-center gap-2.5 rounded-xl border border-transparent px-2.5 text-left text-xs font-medium cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Удалить у всех</span>
          </button>
        )}
      </div>
    </>,
    document.body
  );
});

MessageContextMenu.displayName = 'MessageContextMenu';
