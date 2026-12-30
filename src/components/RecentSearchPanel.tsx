import React, {useCallback, useEffect, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {Trash2} from 'lucide-react';
import type {ChatDialog} from '../types/telegram';
import {telegramService} from '../services/telegramClient';
import type {RecentSearchObject, TopPeerEntry} from '../services/searchRecentService';
import {triggerHaptic} from '../utils/native';
import {Avatar} from './Avatar';
import {
  getTelegramAvatarGradientClass,
  getTelegramAvatarInitials,
} from '../utils/avatarFallback';

interface RecentSearchPanelProps {
  topPeers: TopPeerEntry[];
  topPeersLoading: boolean;
  recentSearches: RecentSearchObject[];
  onSelectDialog: (dialog: ChatDialog) => void;
  onRemoveRecent: (dialogId: string) => void;
  onRemoveTopPeer: (entry: TopPeerEntry) => void;
  onClearAllRecent: () => void;
}

type ContextTarget =
  | {kind: 'recent'; dialog: ChatDialog; x: number; y: number}
  | {kind: 'top'; entry: TopPeerEntry; x: number; y: number};

function getShortName(title: string): string {
  const trimmed = title.trim();
  if (!trimmed) return '';
  const firstWord = trimmed.split(/\s+/)[0] || trimmed;
  return firstWord;
}

function formatRecentSubtitle(dialog: ChatDialog): string {
  if (dialog.isSaved) return 'Избранное';
  if (dialog.isChannel) {
    if (typeof dialog.participantsCount === 'number' && dialog.participantsCount > 0) {
      return `${dialog.participantsCount.toLocaleString('ru-RU')} подписч.`;
    }
    return dialog.username ? `@${dialog.username}` : 'Канал';
  }
  if (dialog.isGroup) {
    if (typeof dialog.participantsCount === 'number' && dialog.participantsCount > 0) {
      return `${dialog.participantsCount.toLocaleString('ru-RU')} участн.`;
    }
    return dialog.username ? `@${dialog.username}` : 'Группа';
  }
  if (dialog.isBot) {
    return dialog.username ? `@${dialog.username}` : 'Бот';
  }
  if (dialog.isOnline || dialog.online) return 'в сети';
  if (dialog.statusText) return dialog.statusText;
  if (dialog.username) return `@${dialog.username}`;
  return 'был(а) недавно';
}

function useLongPressContext(
  onTrigger: (x: number, y: number) => void
) {
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<{x: number; y: number} | null>(null);
  const suppressClickRef = useRef(false);

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startRef.current = null;
  }, []);

  useEffect(() => clear, [clear]);

  const onContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      clear();
      triggerHaptic('light');
      onTrigger(e.clientX, e.clientY);
    },
    [onTrigger, clear]
  );

  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      startRef.current = {x: t.clientX, y: t.clientY};
      suppressClickRef.current = false;
      clear();
      const tx = t.clientX;
      const ty = t.clientY;
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        suppressClickRef.current = true;
        triggerHaptic('medium');
        onTrigger(tx, ty);
      }, 450);
    },
    [onTrigger, clear]
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (!startRef.current || timerRef.current === null) return;
      const t = e.touches[0];
      if (!t) return;
      const dx = t.clientX - startRef.current.x;
      const dy = t.clientY - startRef.current.y;
      if (dx * dx + dy * dy > 100) clear();
    },
    [clear]
  );

  const consumeSuppressedClick = useCallback(() => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return true;
    }
    return false;
  }, []);

  return {
    onContextMenu,
    onTouchStart,
    onTouchMove,
    onTouchEnd: clear,
    onTouchCancel: clear,
    consumeSuppressedClick,
  };
}

/**
 * 52x52 circular avatar chip matching Telegram-FOSS SearchAdapter.CategoryAdapterRecycler
 */
const TopPeerChip: React.FC<{
  entry: TopPeerEntry;
  onSelect: (dialog: ChatDialog) => void;
  onOpenMenu: (entry: TopPeerEntry, x: number, y: number) => void;
}> = ({entry, onSelect, onOpenMenu}) => {
  const {dialog} = entry;
  const [photoUrl, setPhotoUrl] = useState<string | null>(() =>
    telegramService.getCachedProfilePhotoUrl(dialog.id)
  );
  const [imgError, setImgError] = useState(false);

  const ctx = useLongPressContext(
    useCallback((x: number, y: number) => onOpenMenu(entry, x, y), [entry, onOpenMenu])
  );

  useEffect(() => {
    setImgError(false);
    const cached = telegramService.getCachedProfilePhotoUrl(dialog.id);
    setPhotoUrl(cached);
    if (cached) return;
    let cancelled = false;
    void telegramService.getProfilePhotoUrl(dialog.id).then((url) => {
      if (!cancelled && url) setPhotoUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [dialog.id]);

  const tone = getTelegramAvatarGradientClass(dialog.id, dialog.title);
  const isUserOnline =
    dialog.isUser && !dialog.isBot && Boolean(dialog.isOnline ?? dialog.online);
  const showDot = dialog.isUser && !dialog.isBot && !dialog.isSaved;

  return (
    <button
      type="button"
      onClick={() => {
        if (ctx.consumeSuppressedClick()) return;
        triggerHaptic('light');
        onSelect(dialog);
      }}
      onContextMenu={ctx.onContextMenu}
      onTouchStart={ctx.onTouchStart}
      onTouchMove={ctx.onTouchMove}
      onTouchEnd={ctx.onTouchEnd}
      onTouchCancel={ctx.onTouchCancel}
      className="flex w-[68px] shrink-0 flex-col items-center gap-1.5 rounded-2xl py-1.5 px-1 transition-transform active:scale-95 hover:bg-white/[0.05] cursor-pointer select-none"
    >
      <div className="relative h-[52px] w-[52px] shrink-0">
        {photoUrl && !imgError ? (
          <img
            src={photoUrl}
            alt={dialog.title}
            draggable={false}
            onError={() => setImgError(true)}
            className="h-[52px] w-[52px] rounded-full border border-white/[0.12] object-cover"
          />
        ) : (
          <div
            className={`luna-avatar-shape flex h-[52px] w-[52px] select-none items-center justify-center rounded-full border border-white/[0.12] ${tone} text-[16px] font-semibold tracking-tight text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.16)]`}
          >
            {getTelegramAvatarInitials(dialog.title)}
          </div>
        )}
        {showDot && (
          <span
            aria-label={isUserOnline ? 'В сети' : 'Не в сети'}
            className={`online-glass-dot ${isUserOnline ? 'is-online' : 'is-offline'}`}
          />
        )}
      </div>
      <span className="w-full truncate text-center text-[11px] font-medium leading-tight text-[#E5E7EB]">
        {getShortName(dialog.title)}
      </span>
    </button>
  );
};

const RecentSearchRow: React.FC<{
  item: RecentSearchObject;
  showDivider: boolean;
  onSelect: (dialog: ChatDialog) => void;
  onOpenMenu: (dialog: ChatDialog, x: number, y: number) => void;
}> = ({item, showDivider, onSelect, onOpenMenu}) => {
  const {dialog} = item;
  const ctx = useLongPressContext(
    useCallback((x: number, y: number) => onOpenMenu(dialog, x, y), [dialog, onOpenMenu])
  );
  const isOnline =
    dialog.isUser && !dialog.isBot && !dialog.isSaved && Boolean(dialog.isOnline ?? dialog.online);

  return (
    <button
      type="button"
      onClick={() => {
        if (ctx.consumeSuppressedClick()) return;
        triggerHaptic('light');
        onSelect(dialog);
      }}
      onContextMenu={ctx.onContextMenu}
      onTouchStart={ctx.onTouchStart}
      onTouchMove={ctx.onTouchMove}
      onTouchEnd={ctx.onTouchEnd}
      onTouchCancel={ctx.onTouchCancel}
      className="flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-white/[0.06] active:bg-white/[0.1] cursor-pointer select-none"
    >
      <Avatar
        id={dialog.id}
        title={dialog.title}
        isSaved={dialog.isSaved}
        showStatus={dialog.isUser && !dialog.isBot && !dialog.isSaved}
        online={isOnline}
      />
      <div
        className={`min-w-0 flex-1 py-0.5 ${
          showDivider ? 'border-b border-white/[0.06] pb-2.5' : ''
        }`}
      >
        <div className="truncate text-[14px] font-medium text-[#F3F4F6]">
          {dialog.title}
        </div>
        <div
          className={`mt-0.5 truncate text-[12px] ${
            isOnline ? 'text-[#34D399]' : 'text-[#8B8F9C]'
          }`}
        >
          {formatRecentSubtitle(dialog)}
        </div>
      </div>
    </button>
  );
};

export const RecentSearchPanel: React.FC<RecentSearchPanelProps> = ({
  topPeers,
  topPeersLoading,
  recentSearches,
  onSelectDialog,
  onRemoveRecent,
  onRemoveTopPeer,
  onClearAllRecent,
}) => {
  const [contextTarget, setContextTarget] = useState<ContextTarget | null>(null);
  const [clearing, setClearing] = useState(false);

  const clampMenu = (x: number, y: number) => {
    const menuW = 220;
    const menuH = 52;
    return {
      x: Math.max(12, Math.min(x - 24, window.innerWidth - menuW - 12)),
      y: Math.max(12, Math.min(y, window.innerHeight - menuH - 12)),
    };
  };

  const handleOpenTopMenu = useCallback((entry: TopPeerEntry, x: number, y: number) => {
    const pos = clampMenu(x, y);
    setContextTarget({kind: 'top', entry, x: pos.x, y: pos.y});
  }, []);

  const handleOpenRecentMenu = useCallback((dialog: ChatDialog, x: number, y: number) => {
    const pos = clampMenu(x, y);
    setContextTarget({kind: 'recent', dialog, x: pos.x, y: pos.y});
  }, []);

  useEffect(() => {
    if (!contextTarget) return;
    const close = () => setContextTarget(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener('scroll', close, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('scroll', close, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [contextTarget]);

  const handleClearAll = () => {
    triggerHaptic('light');
    setClearing(true);
    window.setTimeout(() => {
      onClearAllRecent();
      setClearing(false);
    }, 180);
  };

  const hasTopPeers = topPeers.length > 0;
  const hasRecent = recentSearches.length > 0;

  return (
    <div className="flex-1 overflow-y-auto tg-scroll pt-1 pb-[106px]">
      {/* Horizontal TopPeers / Hints carousel (SearchAdapter.CategoryAdapterRecycler) */}
      {(hasTopPeers || topPeersLoading) && (
        <div className="border-b border-white/[0.08] px-2 pb-2.5 pt-1">
          {topPeersLoading && !hasTopPeers ? (
            <div className="flex items-center gap-3 overflow-x-auto px-1 py-1.5 tg-no-scrollbar">
              {Array.from({length: 5}).map((_, i) => (
                <div key={i} className="flex w-[64px] shrink-0 flex-col items-center gap-2">
                  <div className="h-[52px] w-[52px] animate-pulse rounded-full bg-white/[0.08]" />
                  <div className="h-2.5 w-10 animate-pulse rounded-full bg-white/[0.08]" />
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-start gap-1 overflow-x-auto px-0.5 tg-no-scrollbar">
              {topPeers.map((entry) => (
                <TopPeerChip
                  key={`${entry.categoryKind}:${entry.dialog.id}`}
                  entry={entry}
                  onSelect={onSelectDialog}
                  onOpenMenu={handleOpenTopMenu}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Recent Searches Header + "Очистить всё" */}
      {hasRecent ? (
        <div
          className={`transition-all duration-200 ${
            clearing ? 'opacity-0 -translate-y-1 pointer-events-none' : 'opacity-100 translate-y-0'
          }`}
        >
          <div className="flex items-center justify-between px-3.5 py-2">
            <span className="text-[12px] font-semibold tracking-wide text-[#9CA3AF]">
              Недавние
            </span>
            <button
              type="button"
              onClick={handleClearAll}
              className="rounded-lg px-2 py-1 text-[12px] font-medium text-[#7DD3FC] transition-colors hover:bg-white/[0.07] active:bg-white/[0.12] cursor-pointer"
            >
              Очистить всё
            </button>
          </div>

          <div>
            {recentSearches.map((item, idx) => (
              <RecentSearchRow
                key={item.dialog.id}
                item={item}
                showDivider={idx < recentSearches.length - 1}
                onSelect={onSelectDialog}
                onOpenMenu={handleOpenRecentMenu}
              />
            ))}
          </div>
        </div>
      ) : (
        !topPeersLoading && (
          <div className="px-4 py-10 text-center">
            <p className="text-[12.5px] font-medium text-[#9CA3AF]">Недавние</p>
            <p className="mt-1 text-[11.5px] text-[#6B7280]">
              {hasTopPeers
                ? 'Чаты, открытые через поиск, появятся здесь'
                : 'Введите имя, @username или название канала для поиска'}
            </p>
          </div>
        )
      )}

      {/* Long-press / right-click context menu ("Удалить из недавних") */}
      {contextTarget &&
        ReactDOM.createPortal(
          <div
            className="fixed inset-0 z-[10000]"
            onClick={() => setContextTarget(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextTarget(null);
            }}
          >
            <div
              className="fixed min-w-[216px] overflow-hidden rounded-2xl border border-white/20 bg-[rgba(15,20,30,0.9)] p-1.5 shadow-[0_12px_36px_rgba(0,0,0,0.55)] backdrop-blur-xl animate-modal-in"
              style={{left: contextTarget.x, top: contextTarget.y}}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('medium');
                  if (contextTarget.kind === 'recent') {
                    onRemoveRecent(contextTarget.dialog.id);
                  } else {
                    onRemoveTopPeer(contextTarget.entry);
                  }
                  setContextTarget(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-rose-300 hover:bg-white/[0.1] active:bg-white/[0.16] transition-colors cursor-pointer"
              >
                <Trash2 className="h-4 w-4 shrink-0" />
                <span>Удалить из недавних</span>
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
