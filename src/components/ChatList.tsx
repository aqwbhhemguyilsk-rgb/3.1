
import React, {startTransition, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {formatTimeWithPref, useShowTimeSeconds} from '../utils/timeFormat';
import {useLanguage} from '../utils/i18n';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Camera,
  Check,
  CheckCheck,
  ChevronRight,
  Loader2,
  MoreVertical,
  Pencil,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  type AccountDialogFilter,
  type AppTheme,
  type ChatDialog,
  type GhostSettings,
  type SavedAccount,
  type UserProfile,
} from '../types/telegram';
import {getChatRemovalMeta, telegramService} from '../services/telegramClient';
import {type ContactBirthdayItem} from '../services/birthdayService';
import {getLocalPinnedIds, sortDialogsWithPins} from '../services/pinnedChatsService';
import {matchesDialogFilter} from '../utils/dialogFilters';
import {AnimatedCustomEmoji} from './AnimatedCustomEmoji';
import {Avatar} from './Avatar';
import {BrandName, CLIENT_LOGO_SRC} from './BetaModal';
import {RichTextRenderer} from './RichTextRenderer';
import {renderTextWithTgEmoji} from './TgEmoji';
import {
  MUTE_FOREVER_VALUE,
  formatMuteRemaining,
  getGlobalMuteUntil,
  hapticImpactLight,
  hapticSelection,
  requestWebNotificationPermission,
  setGlobalMuteUntil,
  triggerHaptic,
} from '../utils/native';
import {PurpleGhostIcon} from './PurpleGhostIcon';
import {useLongPress} from '../utils/useLongPress';
import {useNetworkStatus} from '../hooks/useNetworkStatus';
import {PingModal} from './PingModal';
import {RecentSearchPanel} from './RecentSearchPanel';
import {
  clearRecentSearch,
  deleteRecentSearch,
  fetchTopPeers,
  loadRecentSearch,
  putRecentSearch,
  resetTopPeerRatingOnServer,
  type RecentSearchObject,
  type TopPeerEntry,
} from '../services/searchRecentService';
import type {StoryPeerGroup} from '../services/storiesService';
import {StoriesExpandedStrip, StoriesSearchStack} from './StoriesBar';
import {getAllDrafts, onDraftChange, type MessageDraft} from '../services/draftsService';

interface ChatListProps {
  dialogs: ChatDialog[];
  archivedDialogs: ChatDialog[];
  archiveView: boolean;
  archiveBusyId: string | null;
  folders: AccountDialogFilter[];
  loading: boolean;
  selectedChatId: string | null;
  search: string;
  activeFolderId: number | 'all';
  user: UserProfile | null;
  accounts?: SavedAccount[];
  maxAccounts?: number;
  switchingAccountId?: string | null;
  ghost: GhostSettings;
  deletedCount: number;
  globalResults?: ChatDialog[];
  globalLoading?: boolean;
  globalError?: string | null;
  onSelectChat: (dialog: ChatDialog) => void;
  onSearchChange: (val: string) => void;
  onFolderChange: (folderId: number | 'all') => void;
  onOpenArchive: () => void;
  onCloseArchive: () => void;
  onToggleArchive: (dialog: ChatDialog, archive: boolean) => void;
  onBulkArchive?: (dialogs: ChatDialog[], archive: boolean) => Promise<void> | void;
  onTogglePin?: (dialog: ChatDialog, pinned: boolean) => Promise<void> | void;
  onMuteChat?: (dialog: ChatDialog, muteSeconds: number | null) => Promise<void> | void;
  onMarkChatRead?: (dialog: ChatDialog) => Promise<void> | void;
  onMarkFolderRead?: (folderId: number | 'all', folderTitle: string) => Promise<void> | void;
  onDeleteChat?: (chatId: string, forEveryone: boolean) => Promise<boolean>;
  onBulkDeleteChats?: (chatIds: string[]) => Promise<boolean>;
  onOpenBetaModal: () => void;
  onGhostChange?: (next: GhostSettings) => void;
  onClearAntiDelete?: () => void;
  onOpenMyProfile?: () => void;
  onSwitchAccount?: (accountId: string) => void;
  onAddAccount?: () => void;
  onRemoveAccount?: (accountId: string) => void;
  onLogout?: () => void;
  onRefresh: () => void;
  onOpenContacts?: () => void;
  onPublishStory?: () => void;
  theme?: AppTheme;
  hideArchiveInFolders?: boolean;
  storyPeers?: StoryPeerGroup[];
  storiesExpanded?: boolean;
  onToggleStoriesExpanded?: () => void;
  onCollapseStories?: () => void;
  onOpenStory?: (peerIndex: number, storyIndex: number) => void;
  birthdayContacts?: ContactBirthdayItem[];
  onOpenBirthdayGift?: (userId: string) => void;
  onDismissBirthdays?: () => void;
}

function formatDialogTime(unixSec: number, showSeconds?: boolean): string {
  if (!unixSec) return '';
  const date = new Date(unixSec * 1000);
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  if (isToday) {
    return formatTimeWithPref(date, showSeconds, 'ru-RU');
  }
  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 7) {
    return date.toLocaleDateString('ru-RU', {weekday: 'short'});
  }
  return date.toLocaleDateString('ru-RU', {day: '2-digit', month: '2-digit'});
}

interface DialogRowProps {
  dialog: ChatDialog;
  isSelected: boolean;
  isMenuOpen: boolean;
  isBusy: boolean;
  draft?: MessageDraft | null;
  selectMode?: boolean;
  selectOrder?: number | null;
  onSelect: (dialog: ChatDialog) => void;
  onOpenMenu: (dialogId: string | null) => void;
}

const DialogRow: React.FC<DialogRowProps> = React.memo(({
  dialog,
  isSelected,
  isMenuOpen,
  isBusy,
  draft = null,
  selectMode = false,
  selectOrder = null,
  onSelect,
  onOpenMenu,
}) => {
  const showSeconds = useShowTimeSeconds();
  const isCheckSelected = selectMode && selectOrder !== null;
  const longPress = useLongPress(
    () => {
      if (selectMode) return;
      onOpenMenu(dialog.id);
    },
    {delayMs: 450}
  );

  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault();
        if (selectMode) return;
        onOpenMenu(dialog.id);
      }}
      className={`luna-chat-row group relative flex min-h-[64px] w-full items-center gap-1 rounded-2xl border pr-1.5 transition-colors ${
        isCheckSelected
          ? 'luna-chat-row-selected border-[rgba(56,189,248,0.45)] bg-[#0b233a] shadow-[inset_0_1px_1px_rgba(186,230,253,0.2)]'
          : isSelected && !selectMode
            ? 'luna-chat-row-selected border-[rgba(56,189,248,0.22)] bg-[#081b2d] shadow-[inset_0_1px_1px_rgba(186,230,253,0.14)]'
            : dialog.isPinned
              ? 'border-white/[0.05] bg-white/[0.025] active:bg-[#0c182a] md:hover:border-white/[0.1] md:hover:bg-[#0b1626]'
              : 'border-transparent bg-[#060d19] active:bg-[#0c182a] md:hover:border-white/[0.1] md:hover:bg-[#0b1626]'
      }`}
    >
      <button
        type="button"
        {...longPress.handlers}
        onClick={() => {
          if (!selectMode && longPress.consumeLongPress()) return;
          onSelect(dialog);
        }}
        className="touch-no-callout flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-3 pr-1 text-left cursor-pointer"
      >
        <Avatar
          id={dialog.id}
          title={dialog.title}
          isSaved={dialog.isSaved}
          allowVideo={!dialog.isSaved}
          showStatus={
            !dialog.isSaved &&
            !dialog.isGroup &&
            !dialog.isChannel &&
            !dialog.isBot
          }
          online={
            !dialog.isSaved &&
            !dialog.isGroup &&
            !dialog.isChannel &&
            !dialog.isBot &&
            Boolean(dialog.isOnline ?? dialog.online)
          }
        />

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[14px] font-medium text-[#F3F4F6]">
                {dialog.title}
              </span>
              {dialog.emojiStatusDocId && (
                <AnimatedCustomEmoji
                  documentId={dialog.emojiStatusDocId}
                  fallback=""
                  size={15}
                  animate
                  lazy
                  priority="normal"
                  className="shrink-0"
                />
              )}
              {dialog.isMuted && (
                <VolumeX
                  aria-label="Без звука"
                  className="h-3.5 w-3.5 shrink-0 text-[#9CA3AF]"
                  strokeWidth={1.85}
                />
              )}
            </div>
            <span className="luna-meta-text shrink-0 font-mono-num tabular-nums text-[11px] font-medium tracking-[0.01em] text-[#9CA3AF]">
              {formatDialogTime(dialog.lastMessageDate, showSeconds)}
            </span>
          </div>

          <div className="mt-0.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {draft && (draft.text.trim().length > 0 || (draft.replyToMsgId ?? 0) > 0) ? (
                <span className="truncate text-[13px] leading-[1.35] text-[#CBD5E1]">
                  <span className="font-medium text-rose-400">Черновик: </span>
                  <span className="text-[#E2E8F0]">
                    {draft.text.trim().length > 0
                      ? draft.text.replace(/\s+/g, ' ').trim()
                      : 'ответ'}
                  </span>
                </span>
              ) : (
                <>
                  {dialog.lastMessageDeleted ? (
                    <span aria-label="Удалено" className="luna-deleted-trash-chip">
                      <Trash2 strokeWidth={1.85} />
                    </span>
                  ) : (
                    dialog.lastMessageOut && (
                      <span className="shrink-0 inline-flex items-center">
                        {dialog.lastMessageRead ? (
                          <CheckCheck className="luna-read-check-glow h-3.5 w-3.5 text-[#38bdf8]" strokeWidth={1.95} />
                        ) : (
                          <Check className="h-3.5 w-3.5 text-white/75" strokeWidth={1.95} />
                        )}
                      </span>
                    )
                  )}
                  <span
                    className={`truncate text-[13px] leading-[1.35] ${
                      dialog.lastMessageDeleted ? 'text-white/75 line-through decoration-white/35' : 'text-[#9BA3B4]'
                    }`}
                  >
                    {dialog.lastMessageDeleted ? (
                      dialog.lastMessageText ? (
                        <RichTextRenderer
                          text={dialog.lastMessageText}
                          customEmojiEntities={dialog.lastMessageEntities}
                          emojiSize={15}
                          animateCustomEmoji
                          disableInteractive
                          singleLine
                        />
                      ) : (
                        'Сообщение удалено'
                      )
                    ) : dialog.lastMessageEntities && dialog.lastMessageEntities.length > 0 ? (
                      <RichTextRenderer
                        text={dialog.lastMessageText}
                        customEmojiEntities={dialog.lastMessageEntities}
                        emojiSize={15}
                        animateCustomEmoji
                        disableInteractive
                        singleLine
                      />
                    ) : (
                      renderTextWithTgEmoji(dialog.lastMessageText, `dl-${dialog.id}-`, 14)
                    )}
                  </span>
                </>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {selectMode ? (
                dialog.isSaved ? null : selectOrder !== null ? (
                  <span
                    aria-label={`Выбрано: ${selectOrder}`}
                    className="flex h-[24px] min-w-[24px] shrink-0 items-center justify-center rounded-full border border-sky-200/70 bg-gradient-to-b from-[#38BDF8] to-[#0284C7] px-1.5 font-mono-num text-[12px] font-bold text-white shadow-[0_2px_10px_rgba(56,189,248,0.5),inset_0_1px_1px_rgba(255,255,255,0.65)]"
                  >
                    {selectOrder}
                  </span>
                ) : (
                  <span
                    aria-hidden="true"
                    className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/[0.05]"
                  />
                )
              ) : (
                <>
                  {dialog.isPinned && (
                    <Pin
                      aria-label="Закреплено"
                      strokeWidth={1.9}
                      className="h-3.5 w-3.5 shrink-0 rotate-45 text-[#7DD3FC]"
                    />
                  )}
                  {(dialog.unreadMentionsCount ?? 0) > 0 && (
                    <span
                      aria-label="Непрочитанный ответ или упоминание"
                      title="Непрочитанный ответ или упоминание"
                      className="luna-mention-badge flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full border border-white/45 bg-gradient-to-b from-[#38BDF8]/95 to-[#0EA5E9]/85 text-[11.5px] font-bold leading-none text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.6),0_2px_10px_rgba(56,189,248,0.42)]"
                    >
                      @
                    </span>
                  )}
                  {dialog.unreadCount > 0 && (
                    <span
                      className={`luna-unread-badge flex h-[20px] min-w-[20px] shrink-0 items-center justify-center rounded-full border border-white/45 bg-gradient-to-b from-[#38BDF8]/90 to-[#0EA5E9]/80 px-1.5 font-mono-num tabular-nums text-[11px] font-semibold leading-none tracking-[0.01em] text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.6),0_2px_10px_rgba(56,189,248,0.42)] ${
                        dialog.isMuted ? 'luna-unread-badge-muted' : ''
                      }`}
                    >
                      {dialog.unreadCount > 999 ? '999+' : dialog.unreadCount}
                    </span>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </button>

      {!selectMode && (
        <div className="relative shrink-0">
          <button
            type="button"
            disabled={isBusy}
            onClick={(e) => {
              e.stopPropagation();
              onOpenMenu(isMenuOpen ? null : dialog.id);
            }}
            title="Действия с чатом"
            aria-label="Действия с чатом"
            className="desktop-only-action-dots tap-bounce hidden md:flex h-8 w-8 items-center justify-center rounded-xl text-[#9CA3AF] md:hover:bg-white/[0.08] md:hover:text-[#F3F4F6] transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isBusy ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#38BDF8]" />
            ) : (
              <MoreVertical className="h-4 w-4" />
            )}
          </button>
        </div>
      )}
    </div>
  );
});
DialogRow.displayName = 'DialogRow';

const SWIPE_ARCHIVE_THRESHOLD = -86;
const SWIPE_ARCHIVE_SOFT = 128;
const SWIPE_RIGHT_OPEN_THRESHOLD = 46;
const SWIPE_RIGHT_DEEP_THRESHOLD = 178;
const SWIPE_LOCK_PX = 16;

const applyRubberBand = (distance: number, limit: number): number => {
  const abs = Math.abs(distance);
  if (abs <= limit) return distance;
  const excess = abs - limit;
  const damped = limit + Math.tanh(excess / 110) * 44;
  return distance < 0 ? -damped : damped;
};

interface SwipeableChatItemProps extends DialogRowProps {
  isArchiveView: boolean;
  targetArchive: boolean;
  isSwipeOpen?: boolean;
  onSwipeOpenChange?: (dialogId: string | null) => void;
  onToggleArchive: (dialog: ChatDialog, archive: boolean) => void;
  onTogglePin?: (dialog: ChatDialog, pinned: boolean) => Promise<void> | void;
  onMuteChat?: (dialog: ChatDialog, muteSeconds: number | null) => Promise<void> | void;
  onMarkChatRead?: (dialog: ChatDialog) => Promise<void> | void;
}

const SwipeableChatItem: React.FC<SwipeableChatItemProps> = React.memo(({
  isArchiveView,
  dialog,
  isSelected,
  isMenuOpen,
  isBusy,
  draft = null,
  selectMode = false,
  selectOrder = null,
  targetArchive,
  isSwipeOpen = false,
  onSwipeOpenChange,
  onSelect,
  onOpenMenu,
  onToggleArchive,
  onTogglePin,
  onMuteChat,
  onMarkChatRead,
}) => {
  const canPin = Boolean(onTogglePin);
  const canMute = Boolean(onMuteChat);
  const canRead = Boolean(onMarkChatRead) && dialog.unreadCount > 0;
  const rightActionCount = (canPin ? 1 : 0) + (canMute ? 1 : 0) + (canRead ? 1 : 0);
  const rightTrayWidth = rightActionCount > 0 ? rightActionCount * 46 + (rightActionCount - 1) * 6 + 14 : 0;

  const [offsetX, setOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);

  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const baseOffsetRef = useRef(0);
  const isSwipingHorizontalRef = useRef<boolean | null>(null);
  const hapticZoneRef = useRef<'none' | 'left' | 'right-open' | 'right-deep'>('none');
  const archiveTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const offsetXRef = useRef(0);
  offsetXRef.current = offsetX;

  useEffect(() => {
    if (isDragging || isRemoving) return;
    if (isSwipeOpen && rightTrayWidth > 0) {
      setOffsetX(rightTrayWidth);
    } else if (!isSwipeOpen && offsetXRef.current > 0) {
      setOffsetX(0);
    }
  }, [isSwipeOpen, rightTrayWidth, isDragging, isRemoving]);

  useEffect(() => {
    return () => {
      if (archiveTimerRef.current !== null) {
        window.clearTimeout(archiveTimerRef.current);
      }
    };
  }, []);

  const closeTray = useCallback(() => {
    setOffsetX(0);
    onSwipeOpenChange?.(null);
  }, [onSwipeOpenChange]);

  const handleGuardedSelect = useCallback(
    (d: ChatDialog) => {
      if (isSwipeOpen || offsetXRef.current > 8) {
        closeTray();
        return;
      }
      if (Math.abs(offsetXRef.current) > 5 || suppressClickRef.current) return;
      onSelect(d);
    },
    [onSelect, isSwipeOpen, closeTray]
  );

  if (dialog.isSaved || selectMode) {
    return (
      <DialogRow
        dialog={dialog}
        isSelected={isSelected}
        isMenuOpen={isMenuOpen}
        isBusy={isBusy}
        draft={draft}
        selectMode={selectMode}
        selectOrder={selectOrder}
        onSelect={onSelect}
        onOpenMenu={onOpenMenu}
      />
    );
  }

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isRemoving || isBusy || isMenuOpen || selectMode) return;
    const touch = e.touches[0];
    if (!touch) return;
    startXRef.current = touch.clientX;
    startYRef.current = touch.clientY;
    baseOffsetRef.current = isSwipeOpen ? rightTrayWidth : 0;
    isSwipingHorizontalRef.current = null;
    hapticZoneRef.current = 'none';
    suppressClickRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isRemoving || startXRef.current === null || startYRef.current === null) return;
    const touch = e.touches[0];
    if (!touch) return;
    const dx = touch.clientX - startXRef.current;
    const dy = touch.clientY - startYRef.current;

    if (isSwipingHorizontalRef.current === null) {
      if (Math.abs(dx) < SWIPE_LOCK_PX && Math.abs(dy) < SWIPE_LOCK_PX) {
        return;
      }
      const allowRight = rightActionCount > 0 || baseOffsetRef.current > 0;
      const horizontalIntent =
        Math.abs(dx) >= SWIPE_LOCK_PX && Math.abs(dx) > Math.abs(dy) * 1.8;
      if (horizontalIntent && (dx < 0 || allowRight)) {
        isSwipingHorizontalRef.current = true;
        setIsDragging(true);
      } else {
        isSwipingHorizontalRef.current = false;
        return;
      }
    }

    if (!isSwipingHorizontalRef.current) return;

    const raw = baseOffsetRef.current + dx;
    let nextOffset = raw;
    if (raw < 0) {
      nextOffset = applyRubberBand(raw, SWIPE_ARCHIVE_SOFT);
    } else if (rightActionCount > 0) {
      nextOffset = applyRubberBand(raw, Math.max(rightTrayWidth, 96));
    } else {
      nextOffset = 0;
    }

    setOffsetX(nextOffset);

    if (nextOffset <= SWIPE_ARCHIVE_THRESHOLD) {
      if (hapticZoneRef.current !== 'left') {
        hapticZoneRef.current = 'left';
        hapticImpactLight();
      }
    } else if (rightActionCount > 0 && nextOffset >= Math.max(rightTrayWidth + 46, SWIPE_RIGHT_DEEP_THRESHOLD)) {
      if (hapticZoneRef.current !== 'right-deep') {
        hapticZoneRef.current = 'right-deep';
        hapticImpactLight();
      }
    } else if (rightActionCount > 0 && nextOffset >= SWIPE_RIGHT_OPEN_THRESHOLD && baseOffsetRef.current === 0) {
      if (hapticZoneRef.current !== 'right-open') {
        hapticZoneRef.current = 'right-open';
        hapticSelection();
      }
    } else if (nextOffset > SWIPE_ARCHIVE_THRESHOLD && nextOffset < SWIPE_RIGHT_OPEN_THRESHOLD) {
      hapticZoneRef.current = 'none';
    }
  };

  const handleTouchEnd = () => {
    if (isRemoving) return;
    const wasSwiping = isSwipingHorizontalRef.current === true;
    const currentOffset = offsetXRef.current;
    const wasOpen = baseOffsetRef.current > 0;
    startXRef.current = null;
    startYRef.current = null;
    isSwipingHorizontalRef.current = null;
    setIsDragging(false);

    if (wasSwiping && Math.abs(currentOffset - baseOffsetRef.current) > 5) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 260);
    }

    // Left swipe: archive / unarchive
    if (wasSwiping && currentOffset <= SWIPE_ARCHIVE_THRESHOLD) {
      onSwipeOpenChange?.(null);
      setIsRemoving(true);
      setOffsetX(-window.innerWidth);
      archiveTimerRef.current = window.setTimeout(() => {
        archiveTimerRef.current = null;
        onToggleArchive(dialog, targetArchive);
      }, 220);
      return;
    }

    // Deep right swipe: immediately run primary quick action (Read if unread, else Pin)
    const deepThreshold = Math.max(rightTrayWidth + 46, SWIPE_RIGHT_DEEP_THRESHOLD);
    if (wasSwiping && rightActionCount > 0 && currentOffset >= deepThreshold) {
      closeTray();
      if (canRead && onMarkChatRead) {
        void onMarkChatRead(dialog);
      } else if (canPin && onTogglePin) {
        void onTogglePin(dialog, !dialog.isPinned);
      } else if (canMute && onMuteChat) {
        void onMuteChat(dialog, dialog.isMuted ? null : MUTE_FOREVER_VALUE);
      }
      return;
    }

    // Right swipe snap open / close
    if (rightActionCount > 0) {
      const openCutoff = wasOpen ? rightTrayWidth * 0.45 : SWIPE_RIGHT_OPEN_THRESHOLD;
      if (wasSwiping && currentOffset >= openCutoff) {
        setOffsetX(rightTrayWidth);
        onSwipeOpenChange?.(dialog.id);
        return;
      }
    }

    closeTray();
    hapticZoneRef.current = 'none';
  };

  const leftProgress = offsetX < 0 ? Math.min(1, Math.abs(offsetX) / Math.abs(SWIPE_ARCHIVE_THRESHOLD)) : 0;
  const rightProgress = offsetX > 0 && rightTrayWidth > 0 ? Math.min(1, offsetX / rightTrayWidth) : 0;
  const reachedLeftThreshold = offsetX <= SWIPE_ARCHIVE_THRESHOLD;
  const reachedDeepRight = rightActionCount > 0 && offsetX >= Math.max(rightTrayWidth + 46, SWIPE_RIGHT_DEEP_THRESHOLD);
  const showLeftBacking = offsetX < -2 || isRemoving;
  const showRightActions = rightActionCount > 0 && (offsetX > 2 || isSwipeOpen);

  return (
    <div
      className="relative overflow-hidden rounded-2xl [content-visibility:auto] [contain-intrinsic-size:auto_68px]"
      style={{
        opacity: isRemoving ? 0 : 1,
        transition: isRemoving ? 'opacity 180ms ease' : undefined,
      }}
    >
      {/* Left swipe backing: Archive / Unarchive */}
      {showLeftBacking && (
        <div
          aria-hidden="true"
          style={{opacity: Math.max(0.35, leftProgress)}}
          className={`luna-swipe-backing pointer-events-none absolute inset-0 flex items-center justify-end gap-2.5 rounded-2xl border pr-4 transition-colors duration-150 ${
            reachedLeftThreshold
              ? 'luna-swipe-backing-ready border-[rgba(56,189,248,0.44)] bg-[rgba(14,116,144,0.46)] text-white'
              : 'border-[rgba(56,189,248,0.24)] bg-[rgba(14,116,144,0.24)] text-[#7DD3FC]'
          }`}
        >
          <span
            style={{
              transform: `translate3d(${(1 - leftProgress) * 14}px, 0, 0)`,
              opacity: Math.max(0, (leftProgress - 0.15) * 1.18),
              transition: isDragging ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease',
            }}
            className="text-xs font-semibold whitespace-nowrap"
          >
            {isArchiveView ? 'Вернуть' : 'В архив'}
          </span>
          <span
            style={{
              transform: `scale(${reachedLeftThreshold ? 1.18 : 0.72 + leftProgress * 0.28})`,
              transition: isDragging ? 'none' : 'transform 200ms cubic-bezier(0.22, 1.32, 0.36, 1)',
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[rgba(10,14,22,0.52)] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]"
          >
            {isArchiveView ? (
              <ArchiveRestore className="h-4 w-4 text-[#7DD3FC]" strokeWidth={1.95} />
            ) : (
              <Archive className="h-4 w-4 text-[#7DD3FC]" strokeWidth={1.95} />
            )}
          </span>
        </div>
      )}

      {/* Right swipe backing: rounded quick-action pills (Pin, Mute, Read) */}
      {showRightActions && (
        <div
          className={`luna-swipe-actions-tray absolute inset-y-0 left-0 flex items-center gap-1.5 pl-2 pr-2 ${
            isSwipeOpen ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          {canRead && (
            <button
              type="button"
              tabIndex={isSwipeOpen ? 0 : -1}
              aria-label="Отметить прочитанным"
              onClick={(e) => {
                e.stopPropagation();
                hapticImpactLight();
                closeTray();
                void onMarkChatRead?.(dialog);
              }}
              style={{
                transform: `scale(${reachedDeepRight ? 1.14 : 0.7 + rightProgress * 0.3}) translate3d(${(1 - rightProgress) * -8}px, 0, 0)`,
                opacity: Math.max(0.2, rightProgress),
                transition: isDragging ? 'none' : undefined,
              }}
              className={`luna-swipe-action-pill luna-swipe-pill-read flex h-11 w-11 flex-col items-center justify-center gap-0.5 rounded-2xl border border-sky-300/35 bg-sky-500/24 text-[#BAE6FD] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] cursor-pointer ${
                reachedDeepRight ? 'ring-2 ring-sky-300/60' : ''
              }`}
            >
              <CheckCheck className="h-4 w-4" strokeWidth={1.95} />
            </button>
          )}

          {canPin && (
            <button
              type="button"
              tabIndex={isSwipeOpen ? 0 : -1}
              aria-label={dialog.isPinned ? 'Открепить' : 'Закрепить'}
              onClick={(e) => {
                e.stopPropagation();
                hapticImpactLight();
                closeTray();
                void onTogglePin?.(dialog, !dialog.isPinned);
              }}
              style={{
                transform: `scale(${reachedDeepRight && !canRead ? 1.14 : 0.7 + rightProgress * 0.3}) translate3d(${(1 - rightProgress) * -10}px, 0, 0)`,
                opacity: Math.max(0.18, rightProgress),
                transition: isDragging ? 'none' : undefined,
              }}
              className={`luna-swipe-action-pill luna-swipe-pill-pin flex h-11 w-11 flex-col items-center justify-center gap-0.5 rounded-2xl border border-indigo-300/35 bg-indigo-500/24 text-indigo-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] cursor-pointer ${
                reachedDeepRight && !canRead ? 'ring-2 ring-indigo-300/60' : ''
              }`}
            >
              {dialog.isPinned ? (
                <PinOff className="h-4 w-4" strokeWidth={1.9} />
              ) : (
                <Pin className="h-4 w-4 rotate-45" strokeWidth={1.9} />
              )}
            </button>
          )}

          {canMute && (
            <button
              type="button"
              tabIndex={isSwipeOpen ? 0 : -1}
              aria-label={dialog.isMuted ? 'Включить звук' : 'Без звука'}
              onClick={(e) => {
                e.stopPropagation();
                hapticImpactLight();
                closeTray();
                void onMuteChat?.(dialog, dialog.isMuted ? null : MUTE_FOREVER_VALUE);
              }}
              style={{
                transform: `scale(${0.7 + rightProgress * 0.3}) translate3d(${(1 - rightProgress) * -12}px, 0, 0)`,
                opacity: Math.max(0.15, rightProgress),
                transition: isDragging ? 'none' : undefined,
              }}
              className="luna-swipe-action-pill luna-swipe-pill-mute flex h-11 w-11 flex-col items-center justify-center gap-0.5 rounded-2xl border border-amber-300/35 bg-amber-500/22 text-amber-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] cursor-pointer"
            >
              {dialog.isMuted ? (
                <Volume2 className="h-4 w-4" strokeWidth={1.9} />
              ) : (
                <VolumeX className="h-4 w-4" strokeWidth={1.9} />
              )}
            </button>
          )}
        </div>
      )}

      {/* Opaque foreground swipe card */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onClickCapture={(e) => {
          if (Math.abs(offsetXRef.current) > 5 && !isSwipeOpen) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          if (suppressClickRef.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        style={{
          transform: isRemoving
            ? 'translate3d(-100%, 0, 0)'
            : offsetX !== 0
              ? `translate3d(${offsetX}px, 0, 0)`
              : undefined,
          transition: isDragging
            ? 'none'
            : isRemoving
              ? 'transform 210ms cubic-bezier(0.4, 0, 1, 1)'
              : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
          touchAction: 'pan-y',
        }}
        className="luna-swipe-card relative z-10 rounded-2xl bg-[#060d19]"
      >
        <DialogRow
          dialog={dialog}
          isSelected={isSelected}
          isMenuOpen={isMenuOpen}
          isBusy={isBusy}
          draft={draft}
          selectMode={selectMode}
          selectOrder={selectOrder}
          onSelect={handleGuardedSelect}
          onOpenMenu={onOpenMenu}
        />
      </div>
    </div>
  );
});
SwipeableChatItem.displayName = 'SwipeableChatItem';

export const ChatList: React.FC<ChatListProps> = ({
  dialogs,
  archivedDialogs,
  archiveView,
  archiveBusyId,
  folders,
  loading,
  selectedChatId,
  search,
  activeFolderId,
  user,
  ghost,
  globalResults = [],
  globalLoading = false,
  globalError = null,
  onSelectChat,
  onSearchChange,
  onFolderChange,
  onOpenArchive,
  onCloseArchive,
  onToggleArchive,
  onBulkArchive,
  onTogglePin,
  onMuteChat,
  onMarkChatRead,
  onMarkFolderRead,
  onDeleteChat,
  onBulkDeleteChats,
  onOpenBetaModal,
  onGhostChange,
  onRefresh,
  onOpenContacts,
  onPublishStory,
  hideArchiveInFolders = true,
  storyPeers = [],
  storiesExpanded = false,
  onToggleStoriesExpanded,
  onCollapseStories,
  onOpenStory,
  birthdayContacts = [],
  onOpenBirthdayGift,
  onDismissBirthdays,
}) => {
  const {t} = useLanguage();
  const [draftsByChat, setDraftsByChat] = useState<Record<string, MessageDraft>>(() =>
    getAllDrafts(user?.id)
  );
  useEffect(() => {
    setDraftsByChat(getAllDrafts(user?.id));
    return onDraftChange(() => {
      setDraftsByChat(getAllDrafts(user?.id));
    });
  }, [user?.id]);

  const [menuDialogId, setMenuDialogId] = useState<string | null>(null);
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const [muteSubmenuOpen, setMuteSubmenuOpen] = useState(false);

  useEffect(() => {
    setOpenSwipeId(null);
  }, [activeFolderId, archiveView, selectedChatId]);
  const [deleteTarget, setDeleteTarget] = useState<ChatDialog | null>(null);
  const [deleteForBoth, setDeleteForBoth] = useState(false);
  const [deletingChat, setDeletingChat] = useState(false);

  // Numbered multi-select mode toggled by the pencil icon near ping
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Long-press context menu on folder tabs (Mark all as read)
  const [folderMenu, setFolderMenu] = useState<{
    id: number | 'all';
    title: string;
    emoticon?: string;
    unreadCount: number;
    left: number;
    top: number;
  } | null>(null);
  const [markingFolderRead, setMarkingFolderRead] = useState(false);
  const folderPressTimerRef = useRef<number | null>(null);
  const folderPressOriginRef = useRef<{x: number; y: number} | null>(null);
  const folderSuppressClickUntilRef = useRef(0);

  const clearFolderLongPress = useCallback(() => {
    if (folderPressTimerRef.current !== null) {
      window.clearTimeout(folderPressTimerRef.current);
      folderPressTimerRef.current = null;
    }
    folderPressOriginRef.current = null;
  }, []);

  const openFolderContextMenu = useCallback(
    (
      el: HTMLElement,
      info: {id: number | 'all'; title: string; emoticon?: string; unreadCount: number}
    ) => {
      if (!onMarkFolderRead) return;
      const rect = el.getBoundingClientRect();
      const menuWidth = 228;
      const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
      const left = Math.max(12, Math.min(rect.left, vw - menuWidth - 12));
      const top = Math.max(12, rect.bottom + 8);
      triggerHaptic('medium');
      folderSuppressClickUntilRef.current = Date.now() + 550;
      setFolderMenu({...info, left, top});
    },
    [onMarkFolderRead]
  );

  useEffect(() => {
    if (!folderMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFolderMenu(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [folderMenu]);

  useEffect(() => () => clearFolderLongPress(), [clearFolderLongPress]);

  const selectedOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    selectedIds.forEach((id, idx) => map.set(id, idx + 1));
    return map;
  }, [selectedIds]);

  const exitSelectMode = useCallback(() => {
    setSelectMode(false);
    setSelectedIds([]);
    setBulkDeleteConfirmOpen(false);
  }, []);

  const toggleSelectDialog = useCallback((dialog: ChatDialog) => {
    if (dialog.isSaved) return;
    hapticSelection();
    setSelectedIds((prev) =>
      prev.includes(dialog.id)
        ? prev.filter((id) => id !== dialog.id)
        : [...prev, dialog.id]
    );
  }, []);

  const [muteUntil, setMuteUntil] = useState<number>(() => getGlobalMuteUntil());
  const [muteMenuOpen, setMuteMenuOpen] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const muteMenuWrapRef = useRef<HTMLDivElement | null>(null);

  const myUserId = user?.id || telegramService.getMyId() || '';
  const [searchFocused, setSearchFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState<RecentSearchObject[]>([]);
  const [topPeers, setTopPeers] = useState<TopPeerEntry[]>([]);
  const [topPeersLoading, setTopPeersLoading] = useState(false);
  const topPeersLoadedForRef = useRef<string>('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!myUserId) {
      setRecentSearches([]);
      setTopPeers([]);
      topPeersLoadedForRef.current = '';
      return;
    }
    setRecentSearches(loadRecentSearch(myUserId));
    if (topPeersLoadedForRef.current !== myUserId) {
      setTopPeers([]);
      topPeersLoadedForRef.current = '';
    }
  }, [myUserId]);

  useEffect(() => {
    if (archiveView || !searchFocused || !myUserId) return;
    setRecentSearches(loadRecentSearch(myUserId));
    if (topPeersLoadedForRef.current === myUserId) return;
    const client = telegramService.getRawClient();
    if (!client) return;
    topPeersLoadedForRef.current = myUserId;
    let cancelled = false;
    setTopPeersLoading(true);
    void fetchTopPeers(client, 20)
      .then((entries) => {
        if (!cancelled) setTopPeers(entries);
      })
      .catch(() => {
        if (!cancelled) topPeersLoadedForRef.current = '';
      })
      .finally(() => {
        if (!cancelled) setTopPeersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [archiveView, searchFocused, myUserId]);

  const handleExitSearch = useCallback(() => {
    startTransition(() => {
      setSearchFocused(false);
      if (search) onSearchChange('');
    });
    requestAnimationFrame(() => {
      searchInputRef.current?.blur();
    });
  }, [search, onSearchChange]);

  const handleSelectFromSearch = useCallback(
    (dialog: ChatDialog) => {
      if (myUserId) {
        setRecentSearches(putRecentSearch(myUserId, dialog));
      }
      setSearchFocused(false);
      onSelectChat(dialog);
    },
    [myUserId, onSelectChat]
  );

  const handleRemoveRecent = useCallback(
    (dialogId: string) => {
      if (!myUserId) return;
      setRecentSearches(deleteRecentSearch(myUserId, dialogId));
    },
    [myUserId]
  );

  const handleClearAllRecent = useCallback(() => {
    if (!myUserId) return;
    setRecentSearches(clearRecentSearch(myUserId));
  }, [myUserId]);

  const handleRemoveTopPeer = useCallback((entry: TopPeerEntry) => {
    setTopPeers((prev) =>
      prev.filter(
        (item) =>
          !(item.dialog.id === entry.dialog.id && item.categoryKind === entry.categoryKind)
      )
    );
    const client = telegramService.getRawClient();
    if (client) {
      void resetTopPeerRatingOnServer(client, entry);
    }
  }, []);

  const isGloballyMuted = muteUntil > nowMs;
  const isMutedForever = isGloballyMuted && muteUntil >= MUTE_FOREVER_VALUE - 1000;
  const isGhostActive = Boolean(
    ghost.hideOnline || ghost.hideRead || ghost.hideTyping
  );

  const handleToggleGhost = useCallback(() => {
    triggerHaptic('light');
    onGhostChange?.(
      isGhostActive
        ? {hideOnline: false, hideRead: false, hideTyping: false}
        : {hideOnline: true, hideRead: true, hideTyping: true}
    );
  }, [isGhostActive, onGhostChange]);

  useEffect(() => {
    if (!muteMenuOpen) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (
        muteMenuWrapRef.current &&
        !muteMenuWrapRef.current.contains(e.target as Node)
      ) {
        setMuteMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMuteMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, {passive: true});
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [muteMenuOpen]);

  useEffect(() => {
    if (muteUntil <= 0 || isMutedForever) return;
    const tick = () => {
      const current = Date.now();
      setNowMs(current);
      if (current >= muteUntil) {
        setGlobalMuteUntil(0);
        setMuteUntil(0);
      }
    };
    const id = window.setInterval(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [muteUntil, isMutedForever]);

  const handleSelectMuteDuration = (untilMs: number) => {
    triggerHaptic('light');
    setGlobalMuteUntil(untilMs);
    setMuteUntil(untilMs);
    setNowMs(Date.now());
    setMuteMenuOpen(false);
    if (untilMs === 0) {
      void requestWebNotificationPermission();
    }
  };

  useEffect(() => {
    setDeleteForBoth(false);
    if (!deleteTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deletingChat) setDeleteTarget(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [deleteTarget, deletingChat]);

  useEffect(() => {
    setMuteSubmenuOpen(false);
    if (!menuDialogId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuDialogId(null);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [menuDialogId]);

  useEffect(() => {
    setMenuDialogId(null);
    exitSelectMode();
  }, [archiveView, exitSelectMode]);

  useEffect(() => {
    if (!selectMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !bulkBusy) {
        if (bulkDeleteConfirmOpen) {
          setBulkDeleteConfirmOpen(false);
        } else {
          exitSelectMode();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selectMode, bulkBusy, bulkDeleteConfirmOpen, exitSelectMode]);

  const {archivedChats, mainChats, allChats} = useMemo(() => {
    const byId = new Map<string, ChatDialog>();
    for (const d of dialogs) byId.set(d.id, d);
    for (const d of archivedDialogs) {
      if (!byId.has(d.id)) byId.set(d.id, d);
    }
    const archived: ChatDialog[] = [];
    const main: ChatDialog[] = [];
    const all: ChatDialog[] = [];
    for (const d of byId.values()) {
      if (d.isLeft) continue;
      all.push(d);
      const fId = d.folderId ?? (d.isArchived ? 1 : 0);
      if (fId === 1) {
        archived.push(d);
      } else {
        main.push(d);
      }
    }
    return {archivedChats: archived, mainChats: main, allChats: all};
  }, [dialogs, archivedDialogs]);

  const archivedPreviewText = useMemo(
    () =>
      archivedChats
        .slice(0, 3)
        .map((d) => d.title)
        .join(', '),
    [archivedChats]
  );

  // Automatically leave Archive view once the last archived chat is restored
  useEffect(() => {
    if (archiveView && !loading && archivedChats.length === 0) {
      onCloseArchive();
    }
  }, [archiveView, loading, archivedChats.length, onCloseArchive]);

  // Silky GPU swipe-back gesture for Archive view (direct DOM transform, zero re-renders per frame)
  const ARCHIVE_BACK_THRESHOLD = 72;
  const asideRef = useRef<HTMLElement | null>(null);
  const archiveSwipeStartXRef = useRef<number | null>(null);
  const archiveSwipeStartYRef = useRef<number | null>(null);
  const archiveSwipeCurrentXRef = useRef(0);
  const archiveSwipeLockedRef = useRef<boolean | null>(null);
  const archiveSwipeHapticRef = useRef(false);
  const archiveExitTimerRef = useRef<number | null>(null);
  const archiveExitingRef = useRef(false);

  const resetArchiveTransform = useCallback((animated = false) => {
    const el = asideRef.current;
    if (!el) return;
    if (animated) {
      el.style.transition =
        'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease-out';
      el.style.transform = 'translate3d(0, 0, 0)';
      el.style.opacity = '1';
      window.setTimeout(() => {
        if (asideRef.current && !archiveExitingRef.current && archiveSwipeStartXRef.current === null) {
          asideRef.current.style.transition = '';
          asideRef.current.style.transform = '';
          asideRef.current.style.opacity = '';
          asideRef.current.style.willChange = '';
        }
      }, 240);
    } else {
      el.style.transition = '';
      el.style.transform = '';
      el.style.opacity = '';
      el.style.willChange = '';
    }
  }, []);

  const triggerCloseArchiveSmoothly = useCallback(() => {
    if (archiveExitingRef.current) return;
    archiveExitingRef.current = true;
    const el = asideRef.current;
    if (!el) {
      archiveExitingRef.current = false;
      onCloseArchive();
      return;
    }
    el.style.willChange = 'transform, opacity';
    el.style.transition =
      'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 210ms ease-out';
    // Force commit if user tapped back button from translate(0)
    void el.offsetWidth;
    el.style.transform = 'translate3d(100%, 0, 0)';
    el.style.opacity = '0';
    if (archiveExitTimerRef.current !== null) {
      window.clearTimeout(archiveExitTimerRef.current);
    }
    archiveExitTimerRef.current = window.setTimeout(() => {
      archiveExitTimerRef.current = null;
      archiveExitingRef.current = false;
      onCloseArchive();
    }, 230);
  }, [onCloseArchive]);

  useEffect(() => {
    return () => {
      if (archiveExitTimerRef.current !== null) {
        window.clearTimeout(archiveExitTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!archiveView) {
      archiveSwipeStartXRef.current = null;
      archiveSwipeStartYRef.current = null;
      archiveSwipeCurrentXRef.current = 0;
      archiveSwipeLockedRef.current = null;
      archiveSwipeHapticRef.current = false;
      archiveExitingRef.current = false;
      resetArchiveTransform(false);
    }
  }, [archiveView, resetArchiveTransform]);

  const handleArchiveTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (!archiveView || archiveExitingRef.current || selectMode || e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('input, textarea')) return;
    const touch = e.touches[0];
    if (!touch || touch.clientX > 36) return;
    archiveSwipeStartXRef.current = touch.clientX;
    archiveSwipeStartYRef.current = touch.clientY;
    archiveSwipeCurrentXRef.current = 0;
    archiveSwipeLockedRef.current = null;
    archiveSwipeHapticRef.current = false;
  };

  const handleArchiveTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    if (
      !archiveView ||
      archiveExitingRef.current ||
      archiveSwipeStartXRef.current === null ||
      archiveSwipeStartYRef.current === null ||
      e.touches.length !== 1
    ) {
      return;
    }
    const touch = e.touches[0];
    if (!touch) return;
    const dx = touch.clientX - archiveSwipeStartXRef.current;
    const dy = touch.clientY - archiveSwipeStartYRef.current;

    if (archiveSwipeLockedRef.current === null) {
      if (Math.abs(dx) < 16 && Math.abs(dy) < 16) return;
      if (dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.75) {
        archiveSwipeLockedRef.current = true;
        if (asideRef.current) {
          asideRef.current.style.willChange = 'transform, opacity';
          asideRef.current.style.transition = 'none';
        }
      } else {
        archiveSwipeLockedRef.current = false;
        archiveSwipeStartXRef.current = null;
        archiveSwipeStartYRef.current = null;
        return;
      }
    }

    if (!archiveSwipeLockedRef.current) return;

    const width = Math.max(1, window.innerWidth);
    const clamped = Math.max(0, Math.min(width, dx));
    archiveSwipeCurrentXRef.current = clamped;
    const el = asideRef.current;
    if (el) {
      const opacity = Math.max(0.28, 1 - (clamped / width) * 0.72);
      el.style.transform = `translate3d(${clamped.toFixed(1)}px, 0, 0)`;
      el.style.opacity = opacity.toFixed(3);
    }

    if (clamped >= ARCHIVE_BACK_THRESHOLD && !archiveSwipeHapticRef.current) {
      archiveSwipeHapticRef.current = true;
      hapticImpactLight();
    } else if (clamped < ARCHIVE_BACK_THRESHOLD && archiveSwipeHapticRef.current) {
      archiveSwipeHapticRef.current = false;
    }
  };

  const handleArchiveTouchEnd = () => {
    const wasSwiping = archiveSwipeLockedRef.current === true;
    const finalX = archiveSwipeCurrentXRef.current;
    archiveSwipeStartXRef.current = null;
    archiveSwipeStartYRef.current = null;
    archiveSwipeCurrentXRef.current = 0;
    archiveSwipeLockedRef.current = null;
    archiveSwipeHapticRef.current = false;

    if (!wasSwiping) return;
    if (finalX >= ARCHIVE_BACK_THRESHOLD && archiveView) {
      triggerCloseArchiveSmoothly();
    } else {
      resetArchiveTransform(true);
    }
  };

  const activeFilter = useMemo(
    () =>
      archiveView || activeFolderId === 'all'
        ? null
        : folders.find((f) => f.id === activeFolderId) ?? null,
    [archiveView, folders, activeFolderId]
  );

  const sourceDialogs = archiveView
    ? archivedChats
    : activeFilter
      ? allChats
      : mainChats;

  const isDialogUnread = (d: ChatDialog): boolean =>
    d.unreadCount > 0 || Boolean(d.unreadMark) || (d.unreadMentionsCount ?? 0) > 0;

  const allFolderUnreadChats = useMemo(() => {
    let count = 0;
    for (const d of mainChats) {
      if (isDialogUnread(d)) count += 1;
    }
    return count;
  }, [mainChats]);

  const folderUnreadChatsById = useMemo(() => {
    const map = new Map<number, number>();
    for (const tab of folders) {
      let count = 0;
      for (const d of allChats) {
        if (matchesDialogFilter(d, tab) && isDialogUnread(d)) {
          count += 1;
        }
      }
      map.set(tab.id, count);
    }
    return map;
  }, [folders, allChats]);

  const trimmedQuery = search.trim();
  const showGlobalSection = !archiveView && trimmedQuery.length >= 3;
  const showRecentSearch = !archiveView && searchFocused && trimmedQuery.length === 0;

  const filteredDialogs = useMemo(() => {
    const q = trimmedQuery.toLowerCase();
    const baseDialogs = archiveView
      ? archivedChats
      : q
        ? allChats
        : sourceDialogs;
    const list = baseDialogs.filter((d) => {
      if (!q && activeFilter && !matchesDialogFilter(d, activeFilter)) return false;
      if (!q) return true;
      const matchesSavedAlias =
        d.isSaved && ('избранное'.includes(q) || 'saved messages'.includes(q));
      return (
        matchesSavedAlias ||
        d.title.toLowerCase().includes(q) ||
        d.lastMessageText.toLowerCase().includes(q) ||
        (d.username ? `@${d.username}`.toLowerCase().includes(q) : false)
      );
    });

    if (!q && activeFilter) {
      const folderPinnedOrder = new Map<string, number>();
      activeFilter.pinnedPeerKeys.forEach((key, idx) => folderPinnedOrder.set(key, idx));
      const localPins = getLocalPinnedIds(user?.id || '');
      const localPinnedOrder = new Map<string, number>();
      localPins.forEach((id, idx) => localPinnedOrder.set(id, idx));

      const enriched = list.map((d) => {
        const isFolderPinned = folderPinnedOrder.has(d.peerKey);
        const isLocalPinned = localPinnedOrder.has(d.id.toString());
        const mergedPinned = Boolean(d.isPinned) || isFolderPinned || isLocalPinned;
        return mergedPinned === Boolean(d.isPinned) ? d : {...d, isPinned: mergedPinned};
      });

      return enriched.sort((a, b) => {
        const aPinned = Boolean(a.isPinned);
        const bPinned = Boolean(b.isPinned);
        if (aPinned !== bPinned) return aPinned ? -1 : 1;

        if (aPinned && bPinned) {
          const aFolderPin = folderPinnedOrder.get(a.peerKey);
          const bFolderPin = folderPinnedOrder.get(b.peerKey);
          if (aFolderPin !== undefined && bFolderPin !== undefined) {
            return aFolderPin - bFolderPin;
          }
          if (aFolderPin !== undefined) return -1;
          if (bFolderPin !== undefined) return 1;

          const aLocalPin = localPinnedOrder.get(a.id.toString());
          const bLocalPin = localPinnedOrder.get(b.id.toString());
          if (aLocalPin !== undefined && bLocalPin !== undefined) {
            return aLocalPin - bLocalPin;
          }
          if (aLocalPin !== undefined) return -1;
          if (bLocalPin !== undefined) return 1;
        }

        return b.lastMessageDate - a.lastMessageDate;
      });
    }

    return sortDialogsWithPins(list, user?.id || '');
  }, [archiveView, archivedChats, allChats, sourceDialogs, activeFilter, trimmedQuery, user?.id]);

  const actionDialog = useMemo(
    () =>
      menuDialogId
        ? filteredDialogs.find((d) => d.id === menuDialogId) ??
          [...mainChats, ...archivedChats].find((d) => d.id === menuDialogId) ??
          null
        : null,
    [filteredDialogs, mainChats, archivedChats, menuDialogId]
  );

  const dedupedGlobalResults = useMemo(() => {
    if (!showGlobalSection) return [];
    const existingIds = new Set(sourceDialogs.map((d) => d.id));
    return globalResults.filter((d) => !existingIds.has(d.id));
  }, [showGlobalSection, sourceDialogs, globalResults]);

  const [wsOnline, setWsOnline] = useState<boolean>(() => telegramService.isConnected());
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [pinging, setPinging] = useState(false);
  const [pingModalOpen, setPingModalOpen] = useState(false);
  const pingReqIdRef = useRef(0);
  const pingHistoryRef = useRef<number[]>([]);
  const pingFailuresRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const checkWsPing = React.useCallback(async (reconnectIfDown = false, accurate = false) => {
    const reqId = ++pingReqIdRef.current;
    if (mountedRef.current) setPinging(true);
    try {
      let connected = telegramService.isConnected();
      if (!connected && (reconnectIfDown || pingFailuresRef.current >= 1)) {
        connected = await telegramService.ensureConnected();
      }
      if (!mountedRef.current || reqId !== pingReqIdRef.current) return;
      if (!connected) {
        pingFailuresRef.current += 1;
        pingHistoryRef.current = [];
        setWsOnline(false);
        setPingMs(null);
        return;
      }
      const ms = await telegramService.measurePing(accurate ? 3 : 1);
      if (!mountedRef.current || reqId !== pingReqIdRef.current) return;
      if (ms !== null) {
        pingFailuresRef.current = 0;
        setWsOnline(true);
        if (accurate) {
          pingHistoryRef.current = [ms];
          setPingMs(ms);
        } else {
          // Keep last 3 background samples and display median to filter single-packet spikes
          const next = [...pingHistoryRef.current.slice(-2), ms];
          pingHistoryRef.current = next;
          const sorted = [...next].sort((a, b) => a - b);
          setPingMs(sorted[Math.floor((sorted.length - 1) / 2)]);
        }
      } else {
        pingFailuresRef.current += 1;
        const stillConnected = telegramService.isConnected();
        if (!stillConnected || pingFailuresRef.current >= 2) {
          // Auto-reconnect on repeated ping timeouts so stale sockets recover cleanly
          const reconnected = await telegramService.ensureConnected();
          if (!mountedRef.current || reqId !== pingReqIdRef.current) return;
          setWsOnline(reconnected);
          if (!reconnected) {
            pingHistoryRef.current = [];
            setPingMs(null);
          }
        } else {
          setWsOnline(stillConnected);
        }
      }
    } catch {
      if (!mountedRef.current || reqId !== pingReqIdRef.current) return;
      pingFailuresRef.current += 1;
      const stillConnected = telegramService.isConnected();
      setWsOnline(stillConnected);
      if (!stillConnected) {
        pingHistoryRef.current = [];
        setPingMs(null);
      }
    } finally {
      if (mountedRef.current && reqId === pingReqIdRef.current) {
        setPinging(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = () => {
      if (!active || document.visibilityState === 'hidden') return;
      void checkWsPing(true);
    };
    run();
    const intervalId = window.setInterval(run, 20000);
    const onOnline = () => {
      if (active) {
        pingFailuresRef.current = 0;
        void checkWsPing(true, true);
      }
    };
    const onOffline = () => {
      if (active) {
        pingReqIdRef.current += 1;
        pingFailuresRef.current = 0;
        pingHistoryRef.current = [];
        setWsOnline(false);
        setPingMs(null);
        setPinging(false);
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', run);
    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', run);
    };
  }, [checkWsPing]);

  const pingLevel: 'good' | 'medium' | 'bad' =
    !wsOnline || (pingMs !== null && pingMs >= 1000)
      ? 'bad'
      : pingMs !== null && pingMs < 350
        ? 'good'
        : 'medium';
  const wsTitle = wsOnline
    ? pingMs !== null
      ? `WebSocket Telegram подключён · пинг ${pingMs} мс (нажмите для проверки)`
      : 'WebSocket Telegram подключён (нажмите для замера пинга)'
    : 'Нет ответа WebSocket · переподключение (нажмите для повтора)';

  const netStatus = useNetworkStatus(() => telegramService.getRawClient());

  const handleConfirmBulkArchive = async () => {
    if (selectedIds.length === 0 || bulkBusy) return;
    const selectedSet = new Set(selectedIds);
    const targets = [...mainChats, ...archivedChats].filter((d) => selectedSet.has(d.id) && !d.isSaved);
    if (targets.length === 0) return;
    setBulkBusy(true);
    triggerHaptic('light');
    try {
      if (onBulkArchive) {
        await onBulkArchive(targets, !archiveView);
      } else {
        for (const d of targets) {
          onToggleArchive(d, !archiveView);
        }
      }
      exitSelectMode();
    } finally {
      setBulkBusy(false);
    }
  };

  const handleConfirmBulkDelete = async () => {
    if (selectedIds.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      if (onBulkDeleteChats) {
        await onBulkDeleteChats(selectedIds);
      } else if (onDeleteChat) {
        for (const id of selectedIds) {
          await onDeleteChat(id, false);
        }
      }
      exitSelectMode();
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <aside
      ref={asideRef}
      onTouchStart={handleArchiveTouchStart}
      onTouchMove={handleArchiveTouchMove}
      onTouchEnd={handleArchiveTouchEnd}
      onTouchCancel={handleArchiveTouchEnd}
      className="glass-panel relative flex h-full w-full flex-col border-r safe-pt safe-pl"
    >
      {/* Top glass header or multi-select action header */}
      {selectMode ? (
        <div className="flex items-center justify-between gap-2 px-3 sm:px-4 pt-3.5 pb-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => {
                triggerHaptic('light');
                exitSelectMode();
              }}
              aria-label="Отменить выбор"
              className="dark-glass-btn tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#F3F4F6] disabled:opacity-50 cursor-pointer"
            >
              <X className="h-[18px] w-[18px]" />
            </button>
            <span className="font-mono-num text-[17px] font-semibold text-[#F3F4F6]">
              {selectedIds.length}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={selectedIds.length === 0 || bulkBusy}
              onClick={() => void handleConfirmBulkArchive()}
              aria-label={archiveView ? 'Вернуть из архива' : 'В архив'}
              title={archiveView ? 'Вернуть из архива' : 'В архив'}
              className="dark-glass-btn tap-bounce flex h-9 w-9 items-center justify-center rounded-full text-[#7DD3FC] disabled:opacity-35 cursor-pointer"
            >
              {archiveView ? (
                <ArchiveRestore className="h-[18px] w-[18px]" />
              ) : (
                <Archive className="h-[18px] w-[18px]" />
              )}
            </button>
            {(onBulkDeleteChats || onDeleteChat) && (
              <button
                type="button"
                disabled={selectedIds.length === 0 || bulkBusy}
                onClick={() => {
                  hapticImpactLight();
                  setBulkDeleteConfirmOpen(true);
                }}
                aria-label="Удалить выбранные чаты"
                title="Удалить выбранные чаты"
                className="dark-glass-btn tap-bounce flex h-9 w-9 items-center justify-center rounded-full border-red-500/30 text-red-400 disabled:opacity-35 cursor-pointer"
              >
                <Trash2 className="h-[18px] w-[18px]" />
              </button>
            )}
          </div>
        </div>
      ) : (
      <div className="flex items-center justify-between gap-2 px-3 sm:px-4 pt-3.5 pb-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5 overflow-visible">
          <button
            type="button"
            onClick={onOpenBetaModal}
            title="О бета-версии Luna"
            aria-label="О бета-версии Luna"
            className="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[#0e0e0f] shadow-[0_0_14px_rgba(251,191,36,0.28)] ring-1 ring-amber-200/20 transition-transform duration-200 md:hover:scale-110 cursor-pointer"
          >
            <img
              src={CLIENT_LOGO_SRC}
              alt="Luna"
              className="h-full w-full object-cover"
            />
          </button>

          <h1 className="font-display shrink-0 text-xl font-semibold tracking-tight text-[#7DD3FC] whitespace-nowrap overflow-visible">
            {netStatus === 'offline' ? (
              <span className="flex items-center gap-2 text-sm font-medium text-neutral-300">
                <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-[#38BDF8] border-t-transparent" />
                <span>Нет соединения...</span>
              </span>
            ) : netStatus === 'connecting' ? (
              <span className="flex items-center gap-2 text-sm font-medium text-neutral-300">
                <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-[#38BDF8] border-t-transparent" />
                <span>Подключение...</span>
              </span>
            ) : (
              <BrandName />
            )}
          </h1>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setPingModalOpen(true);
              void checkWsPing(true, true);
            }}
            title={wsTitle}
            aria-label={wsTitle}
            className="dark-glass-btn tap-bounce flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
          >
            <span
              className={`h-2.5 w-2.5 shrink-0 rounded-full transition-colors duration-200 ${
                pingLevel === 'good'
                  ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]'
                  : pingLevel === 'medium'
                    ? 'bg-yellow-400 shadow-[0_0_8px_rgba(250,204,21,0.85)]'
                    : 'bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.85)] animate-pulse'
              } ${pinging ? 'opacity-70' : ''}`}
            />
          </button>

          <button
            type="button"
            onClick={handleToggleGhost}
            title={
              isGhostActive
                ? 'Режим призрака включён — нажмите, чтобы выключить'
                : 'Режим призрака выключен — нажмите, чтобы включить'
            }
            aria-label={
              isGhostActive ? 'Выключить режим призрака' : 'Включить режим призрака'
            }
            aria-pressed={isGhostActive}
            className={`dark-glass-btn tap-bounce flex h-8 w-8 items-center justify-center rounded-full transition-all cursor-pointer ${
              isGhostActive
                ? 'border border-purple-400/50 bg-purple-500/18 shadow-[0_0_12px_rgba(168,85,247,0.45)]'
                : 'text-[#9CA3AF]'
            }`}
          >
            <PurpleGhostIcon className="h-[18px] w-[18px]" active={isGhostActive} />
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setSelectMode(true);
              setSelectedIds([]);
            }}
            aria-label="Выбрать чаты"
            title="Выбрать чаты"
            className="dark-glass-btn tap-bounce flex h-8 w-8 items-center justify-center rounded-full text-[#E5E7EB] cursor-pointer"
          >
            <Pencil className="h-[14px] w-[14px]" />
          </button>

          {/* Header actions menu (theme + notifications mute) */}
          <div ref={muteMenuWrapRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setNowMs(Date.now());
                setMuteMenuOpen((open) => !open);
              }}
              title="Меню"
              aria-label="Меню"
              aria-expanded={muteMenuOpen}
              aria-haspopup="menu"
              className={`tap-bounce dark-glass-btn relative flex h-8 w-8 items-center justify-center rounded-full transition-colors cursor-pointer ${
                isGloballyMuted
                  ? 'text-amber-300 border-amber-400/35'
                  : 'text-[#E5E7EB]'
              }`}
            >
              <MoreVertical className="h-[15px] w-[15px] shrink-0" />
              {isGloballyMuted && (
                <span
                  aria-hidden="true"
                  className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-300 shadow-[0_0_6px_rgba(252,211,77,0.85)]"
                />
              )}
            </button>

            {muteMenuOpen && (
              <div
                role="menu"
                aria-label="Меню списка чатов"
                className="glass-popover animate-modal-in absolute right-0 top-[calc(100%+8px)] z-50 w-56 rounded-2xl p-1.5"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() =>
                    handleSelectMuteDuration(
                      isGloballyMuted ? 0 : MUTE_FOREVER_VALUE
                    )
                  }
                  className="flex min-h-[42px] md:min-h-[38px] w-full items-center justify-between gap-2.5 rounded-xl px-3 text-left text-[13px] font-medium text-[#F3F4F6] active:bg-white/[0.12] md:hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5">
                    {isGloballyMuted ? (
                      <VolumeX className="h-4 w-4 shrink-0 text-amber-300" />
                    ) : (
                      <Volume2 className="h-4 w-4 shrink-0 text-[#38BDF8]" />
                    )}
                    <span>Звук</span>
                  </span>
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isGloballyMuted
                        ? 'bg-neutral-500/70'
                        : 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]'
                    }`}
                  />
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleToggleGhost();
                    setMuteMenuOpen(false);
                  }}
                  className={`flex min-h-[42px] md:min-h-[38px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-[13px] font-medium transition-colors cursor-pointer active:bg-white/[0.12] md:hover:bg-white/[0.08] ${
                    isGhostActive ? 'text-purple-200' : 'text-[#D1D5DB]'
                  }`}
                >
                  <PurpleGhostIcon
                    className="h-[18px] w-[18px] shrink-0"
                    active={isGhostActive}
                  />
                  <span>Режим призрака</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      )}

      {/* Search */}
      <div className="px-3.5 pb-2.5">
        <div className="flex items-center gap-2">
          {!archiveView && searchFocused && (
            <button
              type="button"
              onClick={handleExitSearch}
              aria-label="Выйти из поиска"
              className="glass-btn tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#D1D5DB] hover:text-white cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <div className="relative flex flex-1 items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[#6B7280]" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onFocus={() => {
                setSearchFocused(true);
                if (storiesExpanded) {
                  onCollapseStories?.();
                }
              }}
              onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  handleExitSearch();
                }
              }}
              placeholder={archiveView ? t('chats.searchArchive') : t('chats.search')}
              className={`glass-input h-9 w-full pl-9 text-[13px] text-[#F3F4F6] placeholder-[#9CA3AF]/70 outline-none ${
                !archiveView && !search && !searchFocused && storyPeers.length > 0
                  ? 'pr-[90px]'
                  : 'pr-8'
              }`}
            />
            {!archiveView && !search && !searchFocused && storyPeers.length > 0 && (
              <StoriesSearchStack
                peers={storyPeers}
                expanded={storiesExpanded}
                onClick={() => onToggleStoriesExpanded?.()}
              />
            )}
            {search && (
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  searchInputRef.current?.focus();
                }}
                aria-label={t('chats.clearSearch')}
                className="absolute right-0 flex min-h-[42px] min-w-[42px] md:min-h-0 md:min-w-0 md:h-7 md:w-7 items-center justify-center rounded-full text-[#9CA3AF] active:text-[#F3F4F6] md:hover:text-[#F3F4F6] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {!archiveView && !search && !searchFocused && storiesExpanded && storyPeers.length > 0 && (
        <StoriesExpandedStrip
          peers={storyPeers}
          onOpenStory={(peerIdx, storyIdx) => onOpenStory?.(peerIdx, storyIdx)}
          onCollapse={() => onCollapseStories?.()}
        />
      )}

      {showRecentSearch && (
        <RecentSearchPanel
          topPeers={topPeers}
          topPeersLoading={topPeersLoading}
          recentSearches={recentSearches}
          onSelectDialog={handleSelectFromSearch}
          onRemoveRecent={handleRemoveRecent}
          onRemoveTopPeer={handleRemoveTopPeer}
          onClearAllRecent={handleClearAllRecent}
        />
      )}

      <div className={showRecentSearch ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}>
      {/* Folder tabs (shown in main list when not searching) */}
      {!archiveView && !trimmedQuery && (
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-white/[0.12] px-3 pb-2.5 tg-no-scrollbar">
          {(() => {
            const folderBadgeClass =
              'inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full border border-[#A1A1AA]/55 bg-gradient-to-b from-white/75 to-white/45 px-1 font-mono-num text-[10.5px] font-bold leading-none text-[#0B0D12] backdrop-blur-md shadow-[inset_0_1px_1px_rgba(255,255,255,0.85),0_2px_8px_rgba(0,0,0,0.35)]';

            return (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (Date.now() < folderSuppressClickUntilRef.current) return;
                    onFolderChange('all');
                  }}
                  onPointerDown={(e) => {
                    if (!onMarkFolderRead) return;
                    if (e.pointerType === 'mouse' && e.button !== 0) return;
                    clearFolderLongPress();
                    const el = e.currentTarget;
                    folderPressOriginRef.current = {x: e.clientX, y: e.clientY};
                    folderPressTimerRef.current = window.setTimeout(() => {
                      folderPressTimerRef.current = null;
                      openFolderContextMenu(el, {
                        id: 'all',
                        title: t('chats.folderAll'),
                        unreadCount: allFolderUnreadChats,
                      });
                    }, 420);
                  }}
                  onPointerMove={(e) => {
                    const origin = folderPressOriginRef.current;
                    if (!origin) return;
                    if (Math.abs(e.clientX - origin.x) > 10 || Math.abs(e.clientY - origin.y) > 10) {
                      clearFolderLongPress();
                    }
                  }}
                  onPointerUp={clearFolderLongPress}
                  onPointerCancel={clearFolderLongPress}
                  onContextMenu={(e) => {
                    if (!onMarkFolderRead) return;
                    e.preventDefault();
                    clearFolderLongPress();
                    openFolderContextMenu(e.currentTarget, {
                      id: 'all',
                      title: t('chats.folderAll'),
                      unreadCount: allFolderUnreadChats,
                    });
                  }}
                  className={`inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap px-3.5 md:px-3 text-xs font-medium cursor-pointer select-none ${
                    activeFolderId === 'all'
                      ? 'glass-btn-accent text-white'
                      : 'glass-btn text-[#D1D5DB]'
                  }`}
                >
                  <span>{t('chats.folderAll')}</span>
                  {allFolderUnreadChats > 0 && (
                    <span className={folderBadgeClass}>
                      {allFolderUnreadChats > 999 ? '999+' : allFolderUnreadChats}
                    </span>
                  )}
                </button>

                {folders.map((tab) => {
                  const active = activeFolderId === tab.id;
                  const unreadChats = folderUnreadChatsById.get(tab.id) ?? 0;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        if (Date.now() < folderSuppressClickUntilRef.current) return;
                        onFolderChange(tab.id);
                      }}
                      onPointerDown={(e) => {
                        if (!onMarkFolderRead) return;
                        if (e.pointerType === 'mouse' && e.button !== 0) return;
                        clearFolderLongPress();
                        const el = e.currentTarget;
                        folderPressOriginRef.current = {x: e.clientX, y: e.clientY};
                        folderPressTimerRef.current = window.setTimeout(() => {
                          folderPressTimerRef.current = null;
                          openFolderContextMenu(el, {
                            id: tab.id,
                            title: tab.title,
                            emoticon: tab.emoticon,
                            unreadCount: unreadChats,
                          });
                        }, 420);
                      }}
                      onPointerMove={(e) => {
                        const origin = folderPressOriginRef.current;
                        if (!origin) return;
                        if (Math.abs(e.clientX - origin.x) > 10 || Math.abs(e.clientY - origin.y) > 10) {
                          clearFolderLongPress();
                        }
                      }}
                      onPointerUp={clearFolderLongPress}
                      onPointerCancel={clearFolderLongPress}
                      onContextMenu={(e) => {
                        if (!onMarkFolderRead) return;
                        e.preventDefault();
                        clearFolderLongPress();
                        openFolderContextMenu(e.currentTarget, {
                          id: tab.id,
                          title: tab.title,
                          emoticon: tab.emoticon,
                          unreadCount: unreadChats,
                        });
                      }}
                      className={`inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap px-3.5 md:px-3 text-xs font-medium cursor-pointer select-none ${
                        active
                          ? 'glass-btn-accent text-white'
                          : 'glass-btn text-[#D1D5DB]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1">
                        {tab.emoticon && (
                          <span className="text-[12.5px] leading-none">{tab.emoticon}</span>
                        )}
                        <span>{tab.title}</span>
                      </span>
                      {unreadChats > 0 && (
                        <span className={folderBadgeClass}>
                          {unreadChats > 999 ? '999+' : unreadChats}
                        </span>
                      )}
                    </button>
                  );
                })}
              </>
            );
          })()}
        </div>
      )}

      {/* Dialog list */}
      <div
        onScroll={(e) => {
          if (storiesExpanded && e.currentTarget.scrollTop > 36) {
            onCollapseStories?.();
          }
        }}
        className="flex-1 overflow-y-auto overflow-x-hidden overscroll-x-none overscroll-y-contain touch-pan-y tg-scroll pt-1 pb-[106px]"
      >
        {/* Birthday banner (neutral Liquid Glass like iOS Telegram) */}
        {!archiveView && !search.trim() && birthdayContacts.length > 0 && (
          <div className="px-1.5 pb-1.5">
            <div className="relative flex items-center gap-3 rounded-[22px] border border-white/[0.11] bg-[rgba(34,36,40,0.78)] px-3.5 py-2.5 backdrop-blur-2xl backdrop-saturate-[180%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.16),0_10px_28px_rgba(0,0,0,0.36)]">
              <button
                type="button"
                onClick={() => onOpenBirthdayGift?.(birthdayContacts[0].userId)}
                className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
              >
                <div className="shrink-0">
                  <Avatar
                    id={birthdayContacts[0].userId}
                    title={birthdayContacts[0].fullName}
                    size="sm"
                  />
                </div>
                <div className="min-w-0 flex-1 leading-snug">
                  <div className="truncate text-[14.5px]">
                    {birthdayContacts.length === 1 ? (
                      <>
                        <span className="font-semibold text-white">
                          {birthdayContacts[0].firstName} празднует
                        </span>{' '}
                        <span className="font-normal text-white/55">
                          день рождения!
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="font-semibold text-white">
                          Дни рождения ({birthdayContacts.length})
                        </span>{' '}
                        <span className="font-normal text-white/55">
                          {birthdayContacts.map((c) => c.firstName).join(', ')}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[13px] font-normal text-white/45">
                    Отправить подарок
                  </div>
                </div>
              </button>
              {onDismissBirthdays && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDismissBirthdays();
                  }}
                  aria-label="Скрыть напоминание о дне рождения"
                  className="tap-bounce flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/45 transition-colors hover:bg-white/[0.08] hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={2.2} />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Archive bar (only when non-empty, and hidden inside folders if configured) or Archive view header */}
        {(archiveView ||
          (!search.trim() &&
            archivedChats.length > 0 &&
            (!hideArchiveInFolders || activeFolderId === 'all'))) && (
          <div className="px-1.5 pb-1">
            {archiveView ? (
              <div className="glass-panel flex h-12 w-full items-center gap-2 rounded-2xl border px-2">
                <button
                  type="button"
                  onClick={triggerCloseArchiveSmoothly}
                  aria-label={t('common.back')}
                  className="tap-bounce dark-glass-btn flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#7DD3FC] cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4 shrink-0" />
                  <span>{t('common.back')}</span>
                </button>
                <span className="truncate text-[14px] font-semibold text-[#F3F4F6]">
                  {t('chats.archive')}
                </span>
                <span className="ml-auto flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.08] px-1.5 font-mono-num text-[11px] text-[#E5E7EB]">
                  {archivedChats.length}
                </span>
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenArchive}
                className="glass-btn tap-bounce flex min-h-[54px] w-full items-center gap-3 px-3 py-2 text-left cursor-pointer"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgba(14,116,144,0.25)] border border-[rgba(56,189,248,0.25)] text-[#7DD3FC]">
                  <Archive className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13px] font-medium text-[#F3F4F6]">
                      {t('chats.archivedChats')}
                    </span>
                    <span className="flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.08] px-1.5 font-mono-num text-[11px] text-[#E5E7EB]">
                      {archivedChats.length}
                    </span>
                  </div>
                  {archivedPreviewText && (
                    <div className="mt-0.5 truncate text-[12px] text-[#8B8F9C]">
                      {archivedPreviewText}
                    </div>
                  )}
                </div>
              </button>
            )}
          </div>
        )}

        {loading && sourceDialogs.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2.5 py-16 text-[#9CA3AF]">
            <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
            <span className="text-xs">{t('chats.loading')}</span>
          </div>
        ) : filteredDialogs.length === 0 && !showGlobalSection ? (
          <div className="flex flex-col items-center justify-center gap-3 py-16 px-4 text-center">
            <p className="text-xs text-[#9CA3AF]">
              {search
                ? t('chats.nothingFound')
                : archiveView
                  ? t('chats.archiveEmpty')
                  : t('chats.folderEmpty')}
            </p>
            <button
              type="button"
              onClick={onRefresh}
              className="glass-btn inline-flex items-center gap-1.5 px-3.5 py-2 text-xs text-[#E5E7EB] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{t('common.refresh')}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-0.5 overflow-x-hidden px-1.5 py-1">
            {filteredDialogs.map((dialog) => (
              <SwipeableChatItem
                key={dialog.id}
                isArchiveView={archiveView}
                dialog={dialog}
                isSelected={dialog.id === selectedChatId}
                isMenuOpen={menuDialogId === dialog.id}
                isBusy={archiveBusyId === dialog.id}
                draft={draftsByChat[dialog.id] ?? null}
                selectMode={selectMode}
                selectOrder={selectedOrderMap.get(dialog.id) ?? null}
                targetArchive={!archiveView}
                isSwipeOpen={openSwipeId === dialog.id}
                onSwipeOpenChange={setOpenSwipeId}
                onSelect={
                  selectMode
                    ? toggleSelectDialog
                    : trimmedQuery.length > 0
                      ? handleSelectFromSearch
                      : onSelectChat
                }
                onOpenMenu={setMenuDialogId}
                onToggleArchive={onToggleArchive}
                onTogglePin={onTogglePin}
                onMuteChat={onMuteChat}
                onMarkChatRead={onMarkChatRead}
              />
            ))}

            {showGlobalSection && (
              <div className="pt-2">
                <div className="flex items-center justify-between px-3 py-1.5 text-[11px] font-medium text-[#9CA3AF]">
                  <span>Глобальный поиск</span>
                  {globalLoading && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#38BDF8]" />
                  )}
                </div>

                {globalError ? (
                  <p className="px-3 py-2 text-xs text-red-300/90">{globalError}</p>
                ) : !globalLoading && dedupedGlobalResults.length === 0 ? (
                  <p className="px-3 py-2 text-xs text-[#6B7280]">
                    {filteredDialogs.length === 0
                      ? 'Ничего не найдено в Telegram'
                      : 'Других результатов не найдено'}
                  </p>
                ) : (
                  dedupedGlobalResults.map((dialog) => {
                    const isSelected = dialog.id === selectedChatId;
                    return (
                      <div
                        key={`global-${dialog.id}`}
                        className={`relative flex min-h-[60px] w-full items-center gap-1 rounded-2xl border pr-1.5 transition-all ${
                          isSelected
                            ? 'border-[rgba(56,189,248,0.25)] bg-[rgba(14,116,144,0.22)] shadow-[inset_0_1px_1px_rgba(186,230,253,0.18)]'
                            : 'border-transparent hover:border-white/[0.12] hover:bg-white/[0.06]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectFromSearch(dialog)}
                          className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-3 pr-2 text-left cursor-pointer"
                        >
                          <Avatar
                            id={dialog.id}
                            title={dialog.title}
                            isSaved={dialog.isSaved}
                            showStatus={
                              !dialog.isSaved &&
                              !dialog.isGroup &&
                              !dialog.isChannel &&
                              !dialog.isBot
                            }
                            online={
                              !dialog.isSaved &&
                              !dialog.isGroup &&
                              !dialog.isChannel &&
                              !dialog.isBot &&
                              Boolean(dialog.isOnline ?? dialog.online)
                            }
                          />

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[14px] font-medium text-[#F3F4F6]">
                                {dialog.title}
                              </span>
                              <span className="shrink-0 text-[10px] font-medium text-[#7DD3FC]/85">
                                {dialog.isSaved
                                  ? 'Избранное'
                                  : dialog.isChannel
                                    ? 'Канал'
                                    : dialog.isGroup
                                      ? 'Группа'
                                      : dialog.isBot
                                        ? 'Бот'
                                        : dialog.isContact
                                          ? 'Контакт'
                                          : 'Пользователь'}
                              </span>
                            </div>

                            <div className="mt-0.5 truncate text-[12px] text-[#8B8F9C]">
                              {renderTextWithTgEmoji(dialog.lastMessageText, `sr-${dialog.id}-`, 13)}
                            </div>
                          </div>
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        )}
      </div>
      </div>

      {actionDialog && (
        <div
          className="fixed inset-0 z-[88] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm animate-backdrop-in"
          onClick={() => {
            setMenuDialogId(null);
            setMuteSubmenuOpen(false);
          }}
        >
          <div
            role="menu"
            aria-label={`Действия с чатом ${actionDialog.title}`}
            className="glass-card animate-modal-in w-full max-w-xs rounded-3xl p-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            {!muteSubmenuOpen ? (
              <>
                <div className="flex items-center gap-3 px-2.5 pb-2.5 pt-1.5">
                  <Avatar
                    id={actionDialog.id}
                    title={actionDialog.title}
                    isSaved={actionDialog.isSaved}
                    showStatus={
                      !actionDialog.isSaved &&
                      !actionDialog.isGroup &&
                      !actionDialog.isChannel &&
                      !actionDialog.isBot
                    }
                    online={
                      !actionDialog.isSaved &&
                      !actionDialog.isGroup &&
                      !actionDialog.isChannel &&
                      !actionDialog.isBot &&
                      Boolean(actionDialog.isOnline ?? actionDialog.online)
                    }
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-semibold text-[#F3F4F6]">
                      {actionDialog.title}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-[#9CA3AF]">
                      {actionDialog.isSaved
                        ? 'Облачное хранилище'
                        : actionDialog.isMuted
                          ? actionDialog.muteUntil &&
                            actionDialog.muteUntil > Math.floor(Date.now() / 1000) &&
                            actionDialog.muteUntil < 2147483000
                            ? `Звук выключен · ${formatMuteRemaining(actionDialog.muteUntil * 1000)}`
                            : 'Звук выключен'
                          : 'Уведомления включены'}
                    </div>
                  </div>
                </div>

                <div className="mb-1.5 h-px bg-white/[0.08]" />

                {onMarkChatRead && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const target = actionDialog;
                      setMenuDialogId(null);
                      setMuteSubmenuOpen(false);
                      hapticSelection();
                      void onMarkChatRead(target);
                    }}
                    className="mb-0.5 flex min-h-[46px] w-full items-center gap-3 rounded-2xl border border-sky-400/20 bg-sky-500/12 px-3 text-left text-[14px] font-medium text-[#7DD3FC] active:bg-sky-500/25 transition-colors cursor-pointer"
                  >
                    <CheckCheck className="h-[18px] w-[18px] shrink-0 text-[#38BDF8]" />
                    <span className="flex-1 truncate">Прочитать</span>
                    {actionDialog.unreadCount > 0 && (
                      <span className="flex h-[20px] min-w-[20px] shrink-0 items-center justify-center rounded-full bg-[#38BDF8]/25 px-1.5 font-mono-num text-[11px] font-semibold text-white">
                        {actionDialog.unreadCount > 999 ? '999+' : actionDialog.unreadCount}
                      </span>
                    )}
                  </button>
                )}

                {onTogglePin && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const target = actionDialog;
                      setMenuDialogId(null);
                      setMuteSubmenuOpen(false);
                      hapticSelection();
                      void onTogglePin(target, !target.isPinned);
                    }}
                    className="flex min-h-[46px] w-full items-center gap-3 rounded-2xl px-3 text-left text-[14px] font-medium text-[#F3F4F6] active:bg-white/[0.12] transition-colors cursor-pointer"
                  >
                    {actionDialog.isPinned ? (
                      <>
                        <PinOff className="h-[18px] w-[18px] shrink-0 text-[#7DD3FC]" />
                        <span className="flex-1 truncate">Открепить</span>
                      </>
                    ) : (
                      <>
                        <Pin className="h-[18px] w-[18px] shrink-0 text-[#7DD3FC]" />
                        <span className="flex-1 truncate">Закрепить</span>
                      </>
                    )}
                  </button>
                )}

                {!actionDialog.isSaved && (
                  <>
                    {actionDialog.isMuted ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          const target = actionDialog;
                          setMenuDialogId(null);
                          setMuteSubmenuOpen(false);
                          triggerHaptic('light');
                          void onMuteChat?.(target, null);
                        }}
                        className="flex min-h-[46px] w-full items-center gap-3 rounded-2xl px-3 text-left text-[14px] font-medium text-[#7DD3FC] active:bg-white/[0.12] transition-colors cursor-pointer"
                      >
                        <Volume2 className="h-[18px] w-[18px] shrink-0 text-[#38BDF8]" />
                        <span className="flex-1 truncate">Включить уведомления</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          triggerHaptic('light');
                          setMuteSubmenuOpen(true);
                        }}
                        className="flex min-h-[46px] w-full items-center gap-3 rounded-2xl px-3 text-left text-[14px] font-medium text-[#F3F4F6] active:bg-white/[0.12] transition-colors cursor-pointer"
                      >
                        <VolumeX className="h-[18px] w-[18px] shrink-0 text-[#9CA3AF]" />
                        <span className="flex-1 truncate">Выключить уведомления</span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-[#6B7280]" />
                      </button>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const target = actionDialog;
                        setMenuDialogId(null);
                        setMuteSubmenuOpen(false);
                        hapticSelection();
                        onToggleArchive(target, !archiveView);
                      }}
                      className="flex min-h-[46px] w-full items-center gap-3 rounded-2xl px-3 text-left text-[14px] font-medium text-[#F3F4F6] active:bg-white/[0.12] transition-colors cursor-pointer"
                    >
                      {!archiveView ? (
                        <>
                          <Archive className="h-[18px] w-[18px] shrink-0 text-[#7DD3FC]" />
                          <span className="flex-1 truncate">В архив</span>
                        </>
                      ) : (
                        <>
                          <ArchiveRestore className="h-[18px] w-[18px] shrink-0 text-[#7DD3FC]" />
                          <span className="flex-1 truncate">Вернуть из архива</span>
                        </>
                      )}
                    </button>

                    {onDeleteChat && (
                      <>
                        <div className="my-1.5 h-px bg-white/[0.08]" />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            const target = actionDialog;
                            setMenuDialogId(null);
                            setMuteSubmenuOpen(false);
                            hapticImpactLight();
                            setDeleteTarget(target);
                          }}
                          className="flex min-h-[46px] w-full items-center gap-3 rounded-2xl px-3 text-left text-[14px] font-medium text-red-300 active:bg-red-500/15 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-[18px] w-[18px] shrink-0 text-red-400" />
                          <span className="flex-1 truncate">
                            {getChatRemovalMeta(actionDialog).actionLabel}
                          </span>
                        </button>
                      </>
                    )}
                  </>
                )}
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 px-1 pb-1.5 pt-0.5">
                  <button
                    type="button"
                    aria-label="Назад"
                    onClick={() => {
                      triggerHaptic('light');
                      setMuteSubmenuOpen(false);
                    }}
                    className="tap-bounce flex min-h-[42px] min-w-[42px] items-center justify-center rounded-2xl text-[#9CA3AF] active:bg-white/[0.1] active:text-[#F3F4F6] transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="h-[18px] w-[18px]" />
                  </button>
                  <span className="truncate text-[14px] font-semibold text-[#F3F4F6]">
                    Выключить уведомления
                  </span>
                </div>

                <div className="mb-1.5 h-px bg-white/[0.08]" />

                {(
                  [
                    {label: 'На 1 час', seconds: 3600, accent: false},
                    {label: 'На 8 часов', seconds: 28800, accent: false},
                    {label: 'На 2 дня', seconds: 172800, accent: false},
                    {label: 'Навсегда', seconds: -1, accent: true},
                  ] as const
                ).map((option) => (
                  <button
                    key={option.seconds}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const target = actionDialog;
                      setMenuDialogId(null);
                      setMuteSubmenuOpen(false);
                      triggerHaptic('light');
                      void onMuteChat?.(target, option.seconds);
                    }}
                    className={`flex min-h-[46px] w-full items-center gap-3 rounded-2xl px-3 text-left text-[14px] font-medium transition-colors cursor-pointer ${
                      option.accent
                        ? 'text-amber-200 active:bg-amber-500/15'
                        : 'text-[#F3F4F6] active:bg-white/[0.12]'
                    }`}
                  >
                    <VolumeX
                      className={`h-[18px] w-[18px] shrink-0 ${
                        option.accent ? 'text-amber-300' : 'text-[#9CA3AF]'
                      }`}
                    />
                    <span className="flex-1 truncate">{option.label}</span>
                  </button>
                ))}
              </>
            )}
          </div>
        </div>
      )}

      {deleteTarget && onDeleteChat && (() => {
        const meta = getChatRemovalMeta(deleteTarget);
        return (
          <div
            className="luna-ios-scrim fixed inset-0 z-[85] flex items-center justify-center p-4 animate-backdrop-in"
            onClick={() => {
              if (!deletingChat) setDeleteTarget(null);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="list-delete-chat-title"
              data-no-flow=""
              className="luna-ios-modal animate-modal-in"
              onClick={(e) => e.stopPropagation()}
            >
              <h3
                id="list-delete-chat-title"
                className="luna-ios-modal-title"
              >
                {meta.confirmTitle}
              </h3>
              <p className="luna-ios-modal-body">
                {meta.confirmText}
              </p>

              {meta.allowRevokeCheckbox && (
                <label className="luna-ios-modal-option">
                  <input
                    type="checkbox"
                    checked={deleteForBoth}
                    disabled={deletingChat}
                    onChange={(e) => {
                      triggerHaptic('light');
                      setDeleteForBoth(e.target.checked);
                    }}
                    className="h-4 w-4 shrink-0 accent-[#0a84ff] rounded"
                  />
                  <span>Также удалить для собеседника</span>
                </label>
              )}

              <div className="luna-ios-modal-actions">
                <button
                  type="button"
                  disabled={deletingChat}
                  onClick={() => setDeleteTarget(null)}
                  className="luna-ios-modal-btn"
                >
                  Отмена
                </button>

                <button
                  type="button"
                  disabled={deletingChat}
                  onClick={async () => {
                    setDeletingChat(true);
                    try {
                      const forBoth = meta.kind === 'bot' ? true : meta.allowRevokeCheckbox ? deleteForBoth : false;
                      const ok = await onDeleteChat(deleteTarget.id, forBoth);
                      if (ok) setDeleteTarget(null);
                    } finally {
                      setDeletingChat(false);
                    }
                  }}
                  className="luna-ios-modal-btn luna-ios-modal-btn-danger"
                >
                  {deletingChat ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <span>
                      {meta.kind === 'channel'
                        ? 'Покинуть'
                        : meta.kind === 'group'
                          ? 'Выйти'
                          : 'Удалить'}
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {bulkDeleteConfirmOpen && (
        <div
          className="luna-ios-scrim fixed inset-0 z-[90] flex items-center justify-center p-4 animate-backdrop-in"
          onClick={() => {
            if (!bulkBusy) setBulkDeleteConfirmOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Удалить выбранные чаты"
            data-no-flow=""
            className="luna-ios-modal animate-modal-in"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="luna-ios-modal-title">
              Удалить выбранные чаты ({selectedIds.length})?
            </h3>
            <p className="luna-ios-modal-body">
              История переписки для выбранных чатов будет удалена у вас.
            </p>
            <div className="luna-ios-modal-actions">
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setBulkDeleteConfirmOpen(false)}
                className="luna-ios-modal-btn"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleConfirmBulkDelete()}
                className="luna-ios-modal-btn luna-ios-modal-btn-danger"
              >
                {bulkBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <span>Удалить ({selectedIds.length})</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {!archiveView && !selectMode && onPublishStory && (
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onPublishStory();
          }}
          title="Опубликовать историю"
          aria-label="Опубликовать историю"
          className="luna-fab-camera tap-bounce cursor-pointer"
        >
          <Camera className="h-[20px] w-[20px]" />
        </button>
      )}
      {!archiveView && !selectMode && onOpenContacts && (
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onOpenContacts();
          }}
          title="Новое сообщение"
          aria-label="Новое сообщение"
          className="luna-fab-compose tap-bounce cursor-pointer"
        >
          <Pencil className="h-[22px] w-[22px]" />
        </button>
      )}
      <PingModal
        open={pingModalOpen}
        pingMs={pingMs}
        wsOnline={wsOnline}
        pinging={pinging}
        pingLevel={pingLevel}
        onRefresh={() => void checkWsPing(true, true)}
        onClose={() => setPingModalOpen(false)}
      />

      {folderMenu && (
        <div
          className="fixed inset-0 z-[120] bg-black/25 animate-backdrop-in"
          onClick={() => {
            if (!markingFolderRead) setFolderMenu(null);
          }}
        >
          <div
            role="menu"
            style={{left: folderMenu.left, top: folderMenu.top}}
            onClick={(e) => e.stopPropagation()}
            className="fixed w-[228px] overflow-hidden rounded-2xl border border-white/[0.16] bg-[rgba(14,16,22,0.88)] p-1.5 backdrop-blur-xl shadow-[0_18px_42px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.16)] animate-modal-in"
          >
            <div className="flex items-center gap-1.5 border-b border-white/[0.08] px-2.5 pb-1.5 pt-1 text-[11.5px] font-semibold text-white/60">
              {folderMenu.emoticon && (
                <span className="text-[13px] leading-none">{folderMenu.emoticon}</span>
              )}
              <span className="truncate">{folderMenu.title}</span>
              {folderMenu.unreadCount > 0 && (
                <span className="ml-auto font-mono-num text-[10.5px] text-white/45">
                  {folderMenu.unreadCount}
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={markingFolderRead || folderMenu.unreadCount === 0}
              onClick={async () => {
                if (!onMarkFolderRead || folderMenu.unreadCount === 0) return;
                setMarkingFolderRead(true);
                try {
                  await onMarkFolderRead(folderMenu.id, folderMenu.title);
                  setFolderMenu(null);
                } finally {
                  setMarkingFolderRead(false);
                }
              }}
              className="mt-1 flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left text-[13.5px] font-medium text-[#F5F5F7] transition-colors hover:bg-white/[0.08] active:bg-white/[0.12] disabled:opacity-45 disabled:cursor-default cursor-pointer"
            >
              {markingFolderRead ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#7DD3FC]" />
              ) : (
                <CheckCheck className="h-4 w-4 shrink-0 text-[#7DD3FC]" />
              )}
              <span className="flex-1 truncate">
                {folderMenu.unreadCount === 0 ? 'Всё прочитано' : 'Прочитать всё'}
              </span>
            </button>
          </div>
        </div>
      )}
    </aside>
  );
};
