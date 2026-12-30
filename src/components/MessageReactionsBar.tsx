import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Star, X } from 'lucide-react';
import {
  DEFAULT_TG_REACTIONS,
  getAvailableReactionsList,
  getCachedChatAllowedReactions,
  getCustomReactionDocId,
  isSameReactionEmoji,
  loadAvailableReactions,
  subscribeAvailableReactions,
  subscribeChatAllowedReactions,
  type ChatAllowedReactions,
  type ParsedReaction,
  type ReactionUserEntry,
} from '../services/reactionsService';
import { telegramService } from '../services/telegramClient';
import { formatCompactCount } from '../utils/timeFormat';
import { hapticSelection } from '../utils/native';
import { AnimatedCustomEmoji } from './AnimatedCustomEmoji';
import { Avatar } from './Avatar';
import { ReactionSticker } from './ReactionSticker';

const REACTOR_TONES = [
  'bg-sky-700/80 text-white',
  'bg-indigo-700/80 text-white',
  'bg-slate-600/85 text-white',
  'bg-cyan-700/80 text-white',
  'bg-violet-700/80 text-white',
];

function toneForId(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return REACTOR_TONES[Math.abs(hash) % REACTOR_TONES.length];
}

interface ReactorMiniAvatarProps {
  userId: string;
  overlap: boolean;
  isOutgoingChosen: boolean;
}

const ReactorMiniAvatar: React.FC<ReactorMiniAvatarProps> = React.memo(({
  userId,
  overlap,
  isOutgoingChosen,
}) => {
  const [url, setUrl] = useState<string | null>(() =>
    telegramService.getCachedProfilePhotoUrl(userId)
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    const cached = telegramService.getCachedProfilePhotoUrl(userId);
    setUrl(cached);
    if (cached) return;
    let cancelled = false;
    void telegramService.getProfilePhotoUrl(userId).then((fetched) => {
      if (!cancelled && fetched) {
        setUrl(fetched);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const ringClass = isOutgoingChosen
    ? 'ring-1 ring-white/95'
    : 'ring-1 ring-[#0b1220]/90';

  if (url && !failed) {
    return (
      <img
        src={url}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`h-4 w-4 shrink-0 rounded-full object-cover ${ringClass} ${
          overlap ? '-ml-1.5' : ''
        }`}
      />
    );
  }

  return (
    <span
      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[8px] font-semibold uppercase ${toneForId(
        userId
      )} ${ringClass} ${overlap ? '-ml-1.5' : ''}`}
    >
      •
    </span>
  );
});

ReactorMiniAvatar.displayName = 'ReactorMiniAvatar';

function useFreeTelegramReactions(): string[] {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const client = telegramService.getRawClient();
    if (client && getAvailableReactionsList().length === 0) {
      void loadAvailableReactions(client);
    }
    return subscribeAvailableReactions(() => {
      setTick((t) => t + 1);
    });
  }, []);

  return useMemo(() => {
    const serverList = getAvailableReactionsList();
    if (serverList.length > 0) {
      return serverList.map((r) => r.reaction);
    }
    return DEFAULT_TG_REACTIONS;
  }, [tick]);
}

function useChatAllowedReactions(
  chatId?: string,
  chatKind?: 'private' | 'group' | 'channel' | 'saved' | 'bot'
): ChatAllowedReactions | null {
  const isGroupOrChannel = Boolean(
    chatId &&
      (chatKind === 'group' ||
        chatKind === 'channel' ||
        chatId.startsWith('-'))
  );
  const [config, setConfig] = useState<ChatAllowedReactions | null>(() =>
    isGroupOrChannel && chatId ? getCachedChatAllowedReactions(chatId) : null
  );

  useEffect(() => {
    if (!isGroupOrChannel || !chatId) {
      setConfig(null);
      return;
    }
    setConfig(getCachedChatAllowedReactions(chatId));
    const unsub = subscribeChatAllowedReactions(chatId, () => {
      setConfig(getCachedChatAllowedReactions(chatId));
    });
    void telegramService.fetchChatAllowedReactions(chatId).then((fetched) => {
      if (fetched) setConfig(fetched);
    });
    return unsub;
  }, [chatId, isGroupOrChannel]);

  return config;
}

interface ReactionPickerBarProps {
  selectedEmoticons: string[];
  onSelect: (emoticon: string, sourceRect?: DOMRect) => void;
  compact?: boolean;
  chatId?: string;
  chatKind?: 'private' | 'group' | 'channel' | 'saved' | 'bot';
}

// Горизонтальная панель выбора реакций:
// для каналов и групп подтягивает реально разрешённые сервером реакции,
// включая пользовательские (Premium) эмодзи-реакции.
export const ReactionPickerBar: React.FC<ReactionPickerBarProps> = React.memo(({
  selectedEmoticons,
  onSelect,
  compact = false,
  chatId,
  chatKind,
}) => {
  const standardReactions = useFreeTelegramReactions();
  const chatConfig = useChatAllowedReactions(chatId, chatKind);

  const reactionsList = useMemo(() => {
    if (chatConfig) {
      if (chatConfig.mode === 'none') {
        return [];
      }
      if (chatConfig.mode === 'some' && chatConfig.reactions.length > 0) {
        return chatConfig.reactions;
      }
    }
    return standardReactions;
  }, [chatConfig, standardReactions]);

  if (chatConfig?.mode === 'none' || reactionsList.length === 0) {
    return null;
  }

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className={`grid ${
        reactionsList.length > 7 ? 'grid-rows-2' : 'grid-rows-1'
      } grid-flow-col auto-cols-max items-center gap-0.5 rounded-2xl bg-[#111722] border border-white/10 overflow-x-auto tg-no-scrollbar select-none ${
        compact ? 'px-1.5 py-1.5 max-w-full' : 'px-2 py-1.5 max-w-[85vw]'
      }`}
    >
      {reactionsList.map((emoji, idx) => {
        const isSelected = selectedEmoticons.some((sel) => isSameReactionEmoji(sel, emoji));
        const customDocId = getCustomReactionDocId(emoji);
        return (
          <button
            key={emoji}
            type="button"
            title={customDocId ? 'Премиум-реакция' : emoji}
            aria-label={customDocId ? 'Премиум-реакция' : `Реакция ${emoji}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              onSelect(emoji, rect);
            }}
            className={`${compact ? 'w-8 h-8' : 'w-9 h-9'} rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
              isSelected
                ? 'bg-sky-500/30 ring-1 ring-sky-400/90'
                : 'hover:bg-white/10'
            }`}
          >
            {customDocId ? (
              <AnimatedCustomEmoji
                documentId={customDocId}
                fallback="✨"
                size={compact ? 22 : 25}
                priority="high"
                lazy={false}
              />
            ) : (
              <ReactionSticker
                emoticon={emoji}
                size={compact ? 23 : 26}
                kind="select"
                playMode="idle"
                priority={idx < 7 ? 'high' : 'low'}
                lazy={idx >= 7}
              />
            )}
          </button>
        );
      })}
    </div>
  );
});

ReactionPickerBar.displayName = 'ReactionPickerBar';

interface MessageReactionPillsProps {
  reactions: ParsedReaction[];
  isOutgoing: boolean;
  onToggleReaction: (emoticon: string, sourceRect?: DOMRect) => void;
  onLongPressReaction?: (
    emoticon: string,
    reaction: ParsedReaction,
    anchorRect: DOMRect
  ) => void;
  variant?: 'default' | 'round-video' | 'floating';
  chatKind?: 'private' | 'group' | 'channel' | 'saved' | 'bot';
  pulseEmoticon?: string | null;
  pulseKey?: number;
  containerRef?: React.RefObject<HTMLDivElement | null>;
  className?: string;
}

// Плашки (пилюли) с официальными стикерами Telegram и мини-аватарками пользователей
export const MessageReactionPills: React.FC<MessageReactionPillsProps> = ({
  reactions,
  isOutgoing,
  onToggleReaction,
  onLongPressReaction,
  variant = 'default',
  chatKind,
  pulseEmoticon = null,
  pulseKey = 0,
  containerRef,
  className,
}) => {
  const pressTimerRef = useRef<number | null>(null);
  const pressStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressFiredRef = useRef(false);

  const clearPressTimer = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    pressStartRef.current = null;
  };

  useEffect(() => {
    return () => {
      if (pressTimerRef.current !== null) {
        window.clearTimeout(pressTimerRef.current);
      }
    };
  }, []);

  if (!reactions || reactions.length === 0) return null;

  const isRoundVideo = variant === 'round-video';
  const isFloating = isRoundVideo || variant === 'floating';

  return (
    <div
      ref={containerRef}
      className={`flex flex-wrap items-center gap-1 select-none ${
        isFloating
          ? isOutgoing
            ? 'justify-end'
            : 'justify-start'
          : ''
      } ${className ?? (isRoundVideo ? '' : 'mt-1.5')}`}
    >
      {reactions.map((r) => {
        const isPaid = Boolean(r.isPaid || r.emoticon === 'paid:stars');
        const customDocId =
          r.customEmojiDocId || getCustomReactionDocId(r.emoticon);
        const avatars = (r.reactorUserIds ?? []).filter(Boolean).slice(0, 3);
        const isChannelView = chatKind === 'channel';
        const showAvatars =
          !isPaid && !isChannelView && r.count <= 3 && avatars.length > 0;
        const showCountWithAvatars = showAvatars && avatars.length < r.count;
        const isOutgoingChosen = Boolean(r.chosen && isOutgoing);
        const isPulsing = pulseEmoticon === r.emoticon && pulseKey > 0;
        // Список поставивших доступен если реакций > 1, а для звёздной реакции — всегда (можно выбрать количество и посмотреть лидеров)
        const canInspectList = Boolean(onLongPressReaction && (isPaid || r.count > 1));

        const baseSurface = isPaid
          ? r.chosen
            ? 'border border-amber-300/75 bg-amber-500/85 text-white shadow-[0_0_12px_rgba(251,191,36,0.42)]'
            : isFloating
              ? 'border border-amber-400/45 bg-amber-950/75 text-amber-200 shadow-[0_6px_16px_rgba(0,0,0,0.48)] hover:bg-amber-900/80'
              : 'border border-amber-400/35 bg-amber-500/18 text-amber-200 hover:bg-amber-500/28'
          : isFloating
            ? r.chosen
              ? 'border border-sky-300/65 bg-sky-500/85 text-white shadow-[0_6px_18px_rgba(14,165,233,0.45)]'
              : 'border border-white/20 bg-black/70 text-white shadow-[0_6px_16px_rgba(0,0,0,0.48)] hover:bg-black/80'
            : r.chosen
              ? isOutgoing
                ? 'border border-white/60 bg-white/95 text-sky-600 shadow-[0_0_10px_rgba(255,255,255,0.28)]'
                : 'border border-sky-300/55 bg-sky-500/90 text-white shadow-[0_0_10px_rgba(56,189,248,0.4)]'
              : isOutgoing
                ? 'border border-white/15 bg-white/20 text-white hover:bg-white/30'
                : 'border border-white/[0.10] bg-white/[0.10] text-neutral-100 hover:bg-white/[0.16]';

        return (
          <button
            key={r.emoticon}
            type="button"
            data-reaction-pill={r.emoticon}
            title={
              isPaid
                ? 'Нажмите — +1 звезда · Удерживайте — выбрать количество и лидеров'
                : undefined
            }
            onPointerDown={(e) => {
              e.stopPropagation();
              longPressFiredRef.current = false;
              clearPressTimer();
              if (!canInspectList) return;
              const target = e.currentTarget;
              const rect = target.getBoundingClientRect();
              pressStartRef.current = { x: e.clientX, y: e.clientY };
              pressTimerRef.current = window.setTimeout(() => {
                pressTimerRef.current = null;
                longPressFiredRef.current = true;
                hapticSelection();
                onLongPressReaction?.(r.emoticon, r, rect);
              }, 420);
            }}
            onPointerMove={(e) => {
              if (!pressStartRef.current) return;
              const dx = e.clientX - pressStartRef.current.x;
              const dy = e.clientY - pressStartRef.current.y;
              if (Math.hypot(dx, dy) > 10) {
                clearPressTimer();
              }
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              clearPressTimer();
            }}
            onPointerCancel={() => {
              clearPressTimer();
            }}
            onContextMenu={(e) => {
              if (!canInspectList) return;
              e.preventDefault();
              e.stopPropagation();
              clearPressTimer();
              longPressFiredRef.current = true;
              hapticSelection();
              onLongPressReaction?.(r.emoticon, r, e.currentTarget.getBoundingClientRect());
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (longPressFiredRef.current) {
                longPressFiredRef.current = false;
                return;
              }
              onToggleReaction(r.emoticon, e.currentTarget.getBoundingClientRect());
            }}
            className={`inline-flex min-h-[26px] items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium transition-transform active:scale-95 cursor-pointer ${baseSurface} ${
              isPulsing ? 'animate-reaction-pop' : ''
            }`}
          >
            {isPaid ? (
              <Star
                className={`h-3.5 w-3.5 shrink-0 ${
                  r.chosen
                    ? 'fill-white text-white'
                    : 'fill-amber-400 text-amber-400'
                }`}
              />
            ) : customDocId ? (
              <AnimatedCustomEmoji
                documentId={customDocId}
                fallback="✨"
                size={20}
                priority="high"
                lazy={false}
              />
            ) : (
              <ReactionSticker
                emoticon={r.emoticon}
                size={20}
                kind="select"
                playMode="once"
                playKey={isPulsing ? pulseKey : 0}
                priority="low"
                lazy
              />
            )}
            {showAvatars ? (
              <span className="inline-flex items-center gap-1">
                <span className="inline-flex items-center">
                  {avatars.map((uid, idx) => (
                    <ReactorMiniAvatar
                      key={`${r.emoticon}-${uid}`}
                      userId={uid}
                      overlap={idx > 0}
                      isOutgoingChosen={isOutgoingChosen}
                    />
                  ))}
                </span>
                {showCountWithAvatars && (
                  <span className="leading-none font-mono-num tabular-nums">
                    {formatCompactCount(r.count)}
                  </span>
                )}
              </span>
            ) : (
              <span className="leading-none font-mono-num tabular-nums">
                {formatCompactCount(r.count)}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};

interface ReactionViewersModalProps {
  reaction: ParsedReaction;
  users: ReactionUserEntry[];
  loading: boolean;
  onSelectUser: (user: ReactionUserEntry) => void;
  onClose: () => void;
}

export const ReactionViewersModal: React.FC<ReactionViewersModalProps> = ({
  reaction,
  users,
  loading,
  onSelectUser,
  onClose,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const isPaid = Boolean(reaction.isPaid || reaction.emoticon === 'paid:stars');
  const customDocId =
    reaction.customEmojiDocId ||
    (reaction.emoticon.startsWith('custom:')
      ? reaction.emoticon.slice('custom:'.length)
      : undefined);

  return createPortal(
    <div
      className="fixed inset-0 z-[140] flex items-center justify-center bg-black/65 px-4 py-6 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Кто поставил реакцию"
        onClick={(e) => e.stopPropagation()}
        className="glass-popover animate-modal-in flex w-full max-w-[300px] max-h-[65vh] flex-col overflow-hidden rounded-3xl border border-white/[0.14] shadow-[0_24px_64px_rgba(0,0,0,0.62)]"
      >
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-3">
          <div className="flex items-center gap-2">
            {isPaid ? (
              <Star className="h-5 w-5 fill-amber-400 text-amber-400" />
            ) : customDocId ? (
              <AnimatedCustomEmoji
                documentId={customDocId}
                fallback="✨"
                size={22}
                priority="high"
                lazy={false}
              />
            ) : (
              <ReactionSticker
                emoticon={reaction.emoticon}
                size={22}
                kind="select"
                playMode="idle"
                priority="high"
              />
            )}
            <span className="font-mono-num text-[14px] font-semibold text-[#F3F4F6]">
              {formatCompactCount(reaction.count)}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="tap-bounce flex h-7 w-7 items-center justify-center rounded-full text-[#9CA3AF] hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-[84px] flex-1 overflow-y-auto px-2 py-2">
          {loading ? (
            <div className="flex h-20 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-[#9CA3AF]" />
            </div>
          ) : users.length === 0 ? (
            <div className="flex h-20 items-center justify-center px-4 text-center text-[13px] text-[#9CA3AF]">
              Список недоступен
            </div>
          ) : (
            <div className="space-y-0.5">
              {users.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    onClose();
                    onSelectUser(u);
                  }}
                  className="tap-bounce flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors active:bg-white/[0.12] md:hover:bg-white/[0.08] cursor-pointer"
                >
                  <Avatar id={u.id} title={u.name} size="sm" />
                  <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-[#F3F4F6]">
                    {u.name}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

