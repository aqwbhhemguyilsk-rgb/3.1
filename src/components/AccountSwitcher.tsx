import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronRight, GripVertical, Loader2, Plus, Trash2 } from 'lucide-react';
import type { SavedAccount } from '../types/telegram';
import { loadCachedDialogs, reorderAccounts } from '../services/storage';
import { triggerHaptic } from '../utils/native';
import {
  getTelegramAvatarGradientClass,
  getTelegramAvatarInitials,
} from '../utils/avatarFallback';

interface AccountSwitcherProps {
  accounts: SavedAccount[];
  activeAccountId: string | null;
  maxAccounts?: number;
  switchingAccountId?: string | null;
  unreadCounts?: Record<string, number>;
  onSwitchAccount?: (accountId: string) => void;
  onAddAccount?: () => void;
  onRemoveAccount?: (accountId: string) => void;
  onReorderAccounts?: (orderedIds: string[]) => void;
  onAfterAction?: () => void;
  className?: string;
}

interface DragState {
  accountId: string;
  startIndex: number;
  targetIndex: number;
  startClientY: number;
  offsetY: number;
  rowHeight: number;
  itemCount: number;
}

const LONG_PRESS_MS = 260;
const MOVE_CANCEL_PX = 10;

function findScrollableAncestor(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement ?? null;
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      node.scrollHeight > node.clientHeight
    ) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

function formatUnreadBadge(count: number): string {
  if (count > 999) return '999+';
  return String(count);
}

export const AccountSwitcher: React.FC<AccountSwitcherProps> = ({
  accounts,
  activeAccountId,
  maxAccounts = 5,
  switchingAccountId = null,
  unreadCounts,
  onSwitchAccount,
  onAddAccount,
  onRemoveAccount,
  onReorderAccounts,
  onAfterAction,
  className = '',
}) => {
  const [editing, setEditing] = useState(false);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [localOrder, setLocalOrder] = useState<SavedAccount[] | null>(null);

  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const pressTimerRef = useRef<number | null>(null);
  const pendingPointerRef = useRef<{
    pointerId: number;
    accountId: string;
    startIndex: number;
    startX: number;
    startY: number;
    targetEl: HTMLDivElement;
    source: 'pointer' | 'touch';
  } | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const touchDragActiveRef = useRef(false);
  const scrollLockRef = useRef<{
    el: HTMLElement;
    prevOverflowY: string;
    prevTouchAction: string;
    prevOverscroll: string;
  } | null>(null);
  const suppressClickUntilRef = useRef(0);
  const displayedAccountsRef = useRef<SavedAccount[]>(accounts);

  dragStateRef.current = dragState;

  // Keep local optimistic order synced when props update (outside active drag)
  useEffect(() => {
    if (!dragState) {
      setLocalOrder(null);
    }
  }, [accounts, dragState]);

  const displayedAccounts = localOrder ?? accounts;
  displayedAccountsRef.current = displayedAccounts;
  const isBusy = Boolean(switchingAccountId);
  const canAdd = Boolean(onAddAccount) && displayedAccounts.length < maxAccounts;
  const hasRemovable = Boolean(
    onRemoveAccount && displayedAccounts.some((acc) => acc.id !== activeAccountId)
  );
  const canReorder = displayedAccounts.length >= 2 && !isBusy;

  // Pull real unread chat counts from cache for each saved account when not passed explicitly
  const resolvedUnreads = useMemo(() => {
    const out: Record<string, number> = {};
    for (const acc of displayedAccounts) {
      if (unreadCounts && typeof unreadCounts[acc.id] === 'number') {
        out[acc.id] = Math.max(0, unreadCounts[acc.id]);
        continue;
      }
      try {
        const cached = loadCachedDialogs(acc.id);
        if (cached?.main?.length) {
          let count = 0;
          for (const d of cached.main) {
            if (!d.isLeft && ((d.unreadCount ?? 0) > 0 || (d.unreadMentionsCount ?? 0) > 0)) {
              count += 1;
            }
          }
          out[acc.id] = count;
        }
      } catch {
        // ignore storage read errors
      }
    }
    return out;
  }, [displayedAccounts, unreadCounts]);

  const unlockParentScroll = () => {
    const locked = scrollLockRef.current;
    if (!locked) return;
    locked.el.style.overflowY = locked.prevOverflowY;
    locked.el.style.touchAction = locked.prevTouchAction;
    locked.el.style.overscrollBehavior = locked.prevOverscroll;
    scrollLockRef.current = null;
  };

  const lockParentScroll = () => {
    if (scrollLockRef.current) return;
    const scroller = findScrollableAncestor(listContainerRef.current);
    if (!scroller) return;
    scrollLockRef.current = {
      el: scroller,
      prevOverflowY: scroller.style.overflowY,
      prevTouchAction: scroller.style.touchAction,
      prevOverscroll: scroller.style.overscrollBehavior,
    };
    scroller.style.overflowY = 'hidden';
    scroller.style.touchAction = 'none';
    scroller.style.overscrollBehavior = 'contain';
  };

  const clearPendingPress = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    pendingPointerRef.current = null;
  };

  const commitReorder = (startIdx: number, targetIdx: number) => {
    if (startIdx === targetIdx) return;
    const currentList = displayedAccountsRef.current;
    const next = [...currentList];
    const [moved] = next.splice(startIdx, 1);
    if (!moved) return;
    next.splice(targetIdx, 0, moved);
    const orderedIds = next.map((a) => a.slotId ?? a.id);

    setLocalOrder(next);
    reorderAccounts(orderedIds);
    onReorderAccounts?.(orderedIds);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('luna-accounts-reordered', { detail: orderedIds }));
    }
  };

  const updateDragByClientY = (clientY: number) => {
    const active = dragStateRef.current;
    if (!active) return;
    const rawOffset = clientY - active.startClientY;
    const minOffset = -active.startIndex * active.rowHeight;
    const maxOffset = (active.itemCount - 1 - active.startIndex) * active.rowHeight;
    const clampedOffset = Math.max(minOffset, Math.min(maxOffset, rawOffset));
    const deltaSlots = Math.round(clampedOffset / active.rowHeight);
    const nextTarget = Math.max(
      0,
      Math.min(active.itemCount - 1, active.startIndex + deltaSlots)
    );

    if (nextTarget !== active.targetIndex) {
      triggerHaptic('selection');
    }

    const updated: DragState = {
      ...active,
      offsetY: clampedOffset,
      targetIndex: nextTarget,
    };
    dragStateRef.current = updated;
    setDragState(updated);
  };

  const beginDrag = (
    accId: string,
    idx: number,
    startClientY: number,
    targetEl: HTMLDivElement,
    source: 'pointer' | 'touch'
  ) => {
    const rect = targetEl.getBoundingClientRect();
    const rowHeight = Math.max(48, rect.height || 52);
    touchDragActiveRef.current = source === 'touch';
    lockParentScroll();
    triggerHaptic('medium');
    suppressClickUntilRef.current = Date.now() + 800;

    const nextDrag: DragState = {
      accountId: accId,
      startIndex: idx,
      targetIndex: idx,
      startClientY,
      offsetY: 0,
      rowHeight,
      itemCount: displayedAccountsRef.current.length,
    };
    dragStateRef.current = nextDrag;
    setDragState(nextDrag);
  };

  const finishDrag = (el?: HTMLDivElement | null, pointerId?: number) => {
    clearPendingPress();
    touchDragActiveRef.current = false;
    unlockParentScroll();
    if (el && pointerId !== undefined) {
      try {
        if (el.hasPointerCapture(pointerId)) {
          el.releasePointerCapture(pointerId);
        }
      } catch {
        // ignore release errors
      }
    }
    const active = dragStateRef.current;
    if (!active) return;
    suppressClickUntilRef.current = Date.now() + 350;
    dragStateRef.current = null;
    setDragState(null);
    commitReorder(active.startIndex, active.targetIndex);
  };

  // Global non-passive touch & pointer listeners so parent scroll views NEVER hijack an active drag
  useEffect(() => {
    const onWinTouchMove = (e: TouchEvent) => {
      if (dragStateRef.current) {
        if (e.cancelable) e.preventDefault();
        const touch = e.touches[0];
        if (touch) updateDragByClientY(touch.clientY);
        return;
      }
      const pending = pendingPointerRef.current;
      if (pending && pending.source === 'touch') {
        const touch = e.touches[0];
        if (!touch) return;
        const dx = Math.abs(touch.clientX - pending.startX);
        const dy = Math.abs(touch.clientY - pending.startY);
        if (dx > MOVE_CANCEL_PX || dy > MOVE_CANCEL_PX) {
          clearPendingPress();
        }
      }
    };

    const onWinTouchEnd = () => {
      if (dragStateRef.current || pendingPointerRef.current?.source === 'touch') {
        finishDrag();
      }
    };

    const onWinPointerMove = (e: PointerEvent) => {
      if (dragStateRef.current && !touchDragActiveRef.current) {
        if (e.cancelable) e.preventDefault();
        updateDragByClientY(e.clientY);
        return;
      }
      const pending = pendingPointerRef.current;
      if (pending && pending.source === 'pointer' && pending.pointerId === e.pointerId) {
        const dx = Math.abs(e.clientX - pending.startX);
        const dy = Math.abs(e.clientY - pending.startY);
        if (dx > MOVE_CANCEL_PX || dy > MOVE_CANCEL_PX) {
          clearPendingPress();
        }
      }
    };

    const onWinPointerUp = (e: PointerEvent) => {
      if (touchDragActiveRef.current) return;
      if (dragStateRef.current || pendingPointerRef.current?.source === 'pointer') {
        finishDrag(pendingPointerRef.current?.targetEl, e.pointerId);
      }
    };

    const onWinPointerCancel = () => {
      // Android WebView can emit pointercancel while touch drag is still active
      if (touchDragActiveRef.current) return;
      if (dragStateRef.current) {
        finishDrag();
      } else {
        clearPendingPress();
      }
    };

    window.addEventListener('touchmove', onWinTouchMove, { passive: false });
    window.addEventListener('touchend', onWinTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onWinTouchEnd, { passive: true });
    window.addEventListener('pointermove', onWinPointerMove, { passive: false });
    window.addEventListener('pointerup', onWinPointerUp, { passive: true });
    window.addEventListener('pointercancel', onWinPointerCancel, { passive: true });

    return () => {
      window.removeEventListener('touchmove', onWinTouchMove);
      window.removeEventListener('touchend', onWinTouchEnd);
      window.removeEventListener('touchcancel', onWinTouchEnd);
      window.removeEventListener('pointermove', onWinPointerMove);
      window.removeEventListener('pointerup', onWinPointerUp);
      window.removeEventListener('pointercancel', onWinPointerCancel);
      if (pressTimerRef.current !== null) {
        window.clearTimeout(pressTimerRef.current);
      }
      unlockParentScroll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startLongPress = (
    accId: string,
    idx: number,
    startX: number,
    startY: number,
    targetEl: HTMLDivElement,
    source: 'pointer' | 'touch',
    pointerId: number
  ) => {
    if (!canReorder) return;
    clearPendingPress();
    pendingPointerRef.current = {
      pointerId,
      accountId: accId,
      startIndex: idx,
      startX,
      startY,
      targetEl,
      source,
    };

    pressTimerRef.current = window.setTimeout(() => {
      pressTimerRef.current = null;
      const pending = pendingPointerRef.current;
      if (!pending || pending.accountId !== accId) return;
      if (source === 'pointer') {
        try {
          targetEl.setPointerCapture(pointerId);
        } catch {
          // ignore capture errors on synthetic events
        }
      }
      beginDrag(accId, idx, pending.startY, targetEl, source);
    }, LONG_PRESS_MS);
  };

  const handleRowTouchStart = (
    e: React.TouchEvent<HTMLDivElement>,
    accId: string,
    idx: number
  ) => {
    if (!canReorder || e.touches.length !== 1) return;
    const touch = e.touches[0];
    startLongPress(accId, idx, touch.clientX, touch.clientY, e.currentTarget, 'touch', 0);
  };

  const handleRowPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    accId: string,
    idx: number
  ) => {
    // Touch is handled cleanly by handleRowTouchStart + non-passive window touchmove
    if (e.pointerType === 'touch') return;
    if (!canReorder || e.button !== 0) return;
    startLongPress(accId, idx, e.clientX, e.clientY, e.currentTarget, 'pointer', e.pointerId);
  };

  const handleImmediateGripTouchStart = (
    e: React.TouchEvent<HTMLButtonElement>,
    accId: string,
    idx: number
  ) => {
    if (!canReorder || e.touches.length !== 1) return;
    e.stopPropagation();
    const rowEl = rowRefs.current.get(accId);
    if (!rowEl) return;
    clearPendingPress();
    beginDrag(accId, idx, e.touches[0].clientY, rowEl, 'touch');
  };

  const handleImmediateGripPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    accId: string,
    idx: number
  ) => {
    if (e.pointerType === 'touch') return;
    if (!canReorder || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const rowEl = rowRefs.current.get(accId);
    if (!rowEl) return;
    clearPendingPress();
    beginDrag(accId, idx, e.clientY, rowEl, 'pointer');
  };

  const showEditToggle = (hasRemovable || displayedAccounts.length >= 2) && !isBusy && !dragState;
  const effectiveEditing = editing && (hasRemovable || displayedAccounts.length >= 2);
  const isReordering = Boolean(dragState);

  return (
    <div className={`animate-modal-in ${className}`}>
      {/* Telegram-style accent blue section header */}
      <div className="mb-1.5 flex items-center justify-between px-2.5">
        <span className="text-[13px] font-semibold tracking-tight text-[#46A8F8]">
          {isReordering ? 'Перетащите аккаунт' : 'Аккаунты'}
        </span>
        <div className="flex items-center gap-2.5">
          {showEditToggle && (
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className="text-[12px] font-medium text-[#46A8F8] transition-opacity hover:opacity-80 cursor-pointer"
            >
              {effectiveEditing ? 'Готово' : 'Изм.'}
            </button>
          )}
          <span className="luna-meta-text font-mono-num text-[11px] font-medium text-white/65">
            {displayedAccounts.length}/{maxAccounts}
          </span>
        </div>
      </div>

      {/* Clean grouped Telegram-style account rows */}
      <div
        ref={listContainerRef}
        className={`rounded-[18px] border border-white/[0.09] bg-[rgba(18,22,30,0.72)] ${
          isReordering ? 'overflow-visible touch-none' : 'overflow-hidden'
        }`}
      >
        {displayedAccounts.map((acc, idx) => {
          const isActive = acc.id === activeAccountId;
          const isSwitchingRow = switchingAccountId === acc.id;
          const isLastRow = idx === displayedAccounts.length - 1 && !canAdd;
          const unread = resolvedUnreads[acc.id] ?? 0;

          const isDraggedRow = dragState?.accountId === acc.id;
          const isJigglingRow = Boolean(dragState && !isDraggedRow);

          let neighborShiftPx = 0;
          if (dragState && !isDraggedRow) {
            if (dragState.startIndex < dragState.targetIndex) {
              if (idx > dragState.startIndex && idx <= dragState.targetIndex) {
                neighborShiftPx = -dragState.rowHeight;
              }
            } else if (dragState.startIndex > dragState.targetIndex) {
              if (idx >= dragState.targetIndex && idx < dragState.startIndex) {
                neighborShiftPx = dragState.rowHeight;
              }
            }
          }

          const fullName =
            [acc.firstName, acc.lastName].filter(Boolean).join(' ').trim() ||
            acc.username ||
            acc.phone ||
            acc.phoneNumber ||
            'Аккаунт';
          const subtitle = acc.username
            ? `@${acc.username}`
            : acc.phone || acc.phoneNumber || `ID ${acc.id}`;
          const initialsSource =
            [acc.firstName, acc.lastName].filter(Boolean).join(' ').trim() ||
            acc.username ||
            '';
          const initials = getTelegramAvatarInitials(initialsSource);
          const avatarBgClass = getTelegramAvatarGradientClass(acc.id, fullName);

          const rowStyle: React.CSSProperties = isDraggedRow
            ? {
                transform: `translate3d(0, ${dragState!.offsetY}px, 0) scale(1.03)`,
                transition: 'box-shadow 140ms ease, background-color 140ms ease',
                touchAction: 'none',
              }
            : isJigglingRow
              ? ({
                  '--luna-acc-shift': `${neighborShiftPx}px`,
                  animationDelay: `${(idx % 3) * -90}ms`,
                  transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                } as React.CSSProperties)
              : {
                  transform: 'translate3d(0, 0, 0)',
                  transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                };

          return (
            <div
              key={acc.slotId ?? acc.id}
              ref={(node) => {
                if (node) rowRefs.current.set(acc.id, node);
                else rowRefs.current.delete(acc.id);
              }}
              style={rowStyle}
              onTouchStart={(e) => handleRowTouchStart(e, acc.id, idx)}
              onPointerDown={(e) => handleRowPointerDown(e, acc.id, idx)}
              onContextMenu={(e) => {
                if (canReorder) e.preventDefault();
              }}
              className={`relative flex items-center select-none ${
                isDraggedRow ? 'luna-account-dragging' : ''
              } ${isJigglingRow ? 'luna-account-jiggling' : ''} ${
                isActive && !isDraggedRow ? 'bg-white/[0.045]' : ''
              } ${
                !isLastRow && !isReordering
                  ? 'after:pointer-events-none after:absolute after:bottom-0 after:left-[60px] after:right-0 after:h-px after:bg-white/[0.065]'
                  : ''
              }`}
            >
              <button
                type="button"
                disabled={isActive || isBusy || effectiveEditing}
                onClick={(e) => {
                  if (Date.now() < suppressClickUntilRef.current || isReordering) {
                    e.preventDefault();
                    e.stopPropagation();
                    return;
                  }
                  onAfterAction?.();
                  onSwitchAccount?.(acc.id);
                }}
                title={subtitle}
                className={`flex min-h-[48px] min-w-0 flex-1 items-center gap-3 px-3 py-1.5 text-left transition-colors duration-150 ${
                  isDraggedRow
                    ? 'cursor-grabbing'
                    : isActive || effectiveEditing || isReordering
                      ? 'cursor-default'
                      : 'hover:bg-white/[0.055] active:bg-white/[0.09] cursor-pointer disabled:opacity-60'
                }`}
              >
                {acc.avatar ? (
                  <img
                    src={acc.avatar}
                    alt={fullName}
                    draggable={false}
                    className="pointer-events-none h-9 w-9 shrink-0 rounded-full border border-white/[0.1] object-cover"
                  />
                ) : (
                  <div
                    className={`pointer-events-none flex h-9 w-9 shrink-0 select-none items-center justify-center rounded-full border border-white/[0.12] ${avatarBgClass} text-[13px] font-semibold tracking-tight text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.16)]`}
                  >
                    {initials}
                  </div>
                )}

                <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium leading-tight text-[#F5F5F7]">
                  {fullName}
                </span>

                <div className="flex shrink-0 items-center gap-1.5">
                  {isReordering ? (
                    <GripVertical className="h-4 w-4 text-white/45" />
                  ) : (
                    <>
                      {unread > 0 && !effectiveEditing && (
                        <span className="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-[#2B98F0] px-1.5 font-mono-num text-[11px] font-semibold leading-none text-white">
                          {formatUnreadBadge(unread)}
                        </span>
                      )}

                      {isSwitchingRow ? (
                        <Loader2 className="h-4 w-4 animate-spin text-[#46A8F8]" />
                      ) : isActive ? (
                        <Check
                          className="h-4 w-4 text-[#46A8F8]"
                          strokeWidth={2.5}
                          aria-label="Активный аккаунт"
                        />
                      ) : !effectiveEditing ? (
                        <ChevronRight className="h-4 w-4 text-[#6B7280]" />
                      ) : null}
                    </>
                  )}
                </div>
              </button>

              {effectiveEditing && displayedAccounts.length >= 2 && (
                <button
                  type="button"
                  onTouchStart={(e) => handleImmediateGripTouchStart(e, acc.id, idx)}
                  onPointerDown={(e) => handleImmediateGripPointerDown(e, acc.id, idx)}
                  aria-label={`Перетащить аккаунт ${fullName}`}
                  title="Перетащить"
                  style={{ touchAction: 'none' }}
                  className="mr-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/55 hover:bg-white/[0.08] hover:text-white active:cursor-grabbing cursor-grab touch-none"
                >
                  <GripVertical className="h-4 w-4" />
                </button>
              )}

              {effectiveEditing && !isActive && onRemoveAccount && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onRemoveAccount(acc.id)}
                  title="Выйти из этого аккаунта"
                  aria-label={`Удалить аккаунт ${fullName}`}
                  className="mr-2.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-500/15 text-rose-400 transition-colors hover:bg-rose-500/25 disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}

        {canAdd && (
          <button
            type="button"
            disabled={isBusy || isReordering}
            onClick={() => {
              setEditing(false);
              onAfterAction?.();
              onAddAccount?.();
            }}
            className={`flex min-h-[48px] w-full items-center gap-3 px-3 py-1.5 text-left transition-all duration-150 ${
              isReordering
                ? 'opacity-40 pointer-events-none'
                : 'hover:bg-white/[0.055] active:bg-white/[0.09] disabled:opacity-50 cursor-pointer'
            }`}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#2B98F0]/15 text-[#46A8F8]">
              <Plus className="h-[18px] w-[18px]" strokeWidth={2.2} />
            </span>
            <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium text-[#46A8F8]">
              Добавить аккаунт
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#46A8F8]/70" />
          </button>
        )}
      </div>

      {!canAdd && displayedAccounts.length >= maxAccounts && (
        <div className="mt-1.5 px-2.5 text-[11px] text-white/45">
          Достигнут лимит: максимум {maxAccounts} аккаунтов
        </div>
      )}
    </div>
  );
};
