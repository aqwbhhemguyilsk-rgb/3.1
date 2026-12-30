import React, { useEffect, useMemo, useState } from 'react';
import { Api } from 'teleproto';
import { List, Loader2, Pin, X } from 'lucide-react';
import {
  fetchPinnedMessageThumbUrl,
  getPinnedMessageMeta,
  getPinnedMessageThumbSync,
} from '../services/pinnedMessagesService';
import { telegramService } from '../services/telegramClient';
import { hapticImpactLight, hapticSelection } from '../utils/native';
import { RichTextRenderer } from './RichTextRenderer';

interface PinnedThumbProps {
  chatId: string;
  message: Api.Message;
}

const PinnedThumb: React.FC<PinnedThumbProps> = ({ chatId, message }) => {
  const meta = useMemo(() => getPinnedMessageMeta(message), [message]);
  const [thumbUrl, setThumbUrl] = useState<string | null>(() =>
    meta.hasThumb ? getPinnedMessageThumbSync(chatId, message) : null
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!meta.hasThumb) {
      setThumbUrl(null);
      return;
    }
    const syncHit = getPinnedMessageThumbSync(chatId, message);
    setThumbUrl(syncHit);

    const client = telegramService.getRawClient();
    if (!client) return;

    let cancelled = false;
    void fetchPinnedMessageThumbUrl(client, message, chatId).then((url) => {
      if (!cancelled && url) {
        setThumbUrl(url);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [chatId, message, meta.hasThumb]);

  if (!meta.hasThumb) return null;

  const isRound = meta.kind === 'round';
  const shapeClass = isRound ? 'rounded-full' : 'rounded-lg';

  if (thumbUrl && !failed) {
    return (
      <img
        src={thumbUrl}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`h-9 w-9 shrink-0 object-cover border border-white/15 bg-black/40 ${shapeClass}`}
      />
    );
  }

  return (
    <div
      className={`h-9 w-9 shrink-0 flex items-center justify-center border border-white/10 bg-white/[0.06] ${shapeClass}`}
    >
      <Pin className="h-3.5 w-3.5 text-white/55" />
    </div>
  );
};

interface PinnedMessageBannerProps {
  chatId: string;
  pinnedMessages: Api.Message[];
  canUnpin?: boolean;
  onJumpToMessage: (msgId: number) => void;
  onUnpinMessage: (msgId: number) => Promise<void>;
  onOpenUsername?: (username: string) => void;
  onOpenPhone?: (phone: string) => void;
  onHashtagClick?: (hashtag: string) => void;
}

export const PinnedMessageBanner: React.FC<PinnedMessageBannerProps> = ({
  chatId,
  pinnedMessages,
  canUnpin = true,
  onJumpToMessage,
  onUnpinMessage,
  onOpenUsername,
  onOpenPhone,
  onHashtagClick,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [confirmUnpinMsgId, setConfirmUnpinMsgId] = useState<number | null>(null);
  const [listModalOpen, setListModalOpen] = useState(false);
  const [unpinningId, setUnpinningId] = useState<number | null>(null);

  useEffect(() => {
    setActiveIndex(0);
    setConfirmUnpinMsgId(null);
    setListModalOpen(false);
  }, [chatId]);

  useEffect(() => {
    if (activeIndex >= pinnedMessages.length) {
      setActiveIndex(0);
    }
  }, [pinnedMessages.length, activeIndex]);

  if (!pinnedMessages || pinnedMessages.length === 0) {
    return null;
  }

  const safeIndex = activeIndex % pinnedMessages.length;
  const activeMsg = pinnedMessages[safeIndex];
  const activeMeta = getPinnedMessageMeta(activeMsg);
  const totalCount = pinnedMessages.length;

  // Vertical bars: up to 4 visible segments like Telegram
  const visibleSegments = Math.min(4, totalCount);
  const activeSegmentIdx =
    totalCount <= 4
      ? safeIndex
      : Math.min(visibleSegments - 1, Math.floor((safeIndex / totalCount) * visibleSegments));

  const titleLabel =
    totalCount > 1
      ? `Закреплённое сообщение #${safeIndex + 1}`
      : 'Закреплённое сообщение';

  const handleBannerClick = () => {
    hapticSelection();
    onJumpToMessage(activeMsg.id);
    if (totalCount > 1) {
      setActiveIndex((prev) => (prev + 1) % totalCount);
    }
  };

  const handleConfirmUnpin = async () => {
    if (confirmUnpinMsgId === null || unpinningId !== null) return;
    const targetId = confirmUnpinMsgId;
    setUnpinningId(targetId);
    try {
      await onUnpinMessage(targetId);
      setConfirmUnpinMsgId(null);
    } finally {
      setUnpinningId(null);
    }
  };

  return (
    <>
      <div className="pointer-events-none relative z-20 shrink-0 px-2.5 pt-1.5 sm:px-3">
        <div className="luna-chat-pinned-pill pointer-events-auto flex min-h-[48px] max-h-[58px] items-center gap-2 overflow-hidden rounded-full pl-3.5 pr-2 py-1.5">
          <div
            role="button"
            tabIndex={0}
            onClick={handleBannerClick}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleBannerClick();
              }
            }}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer active:opacity-80 transition-opacity"
          >
            {/* Pin icon matching the reference pill */}
            <Pin
              className="luna-pinned-icon h-[18px] w-[18px] shrink-0 rotate-45"
              strokeWidth={1.85}
            />

            {/* Vertical indicator strips (max 4 segments) */}
            <div className="flex h-8 w-[2.5px] shrink-0 flex-col justify-center gap-[2px]">
              {Array.from({ length: visibleSegments }).map((_, idx) => (
                <span
                  key={idx}
                  className={`w-full flex-1 rounded-full transition-colors duration-200 ${
                    idx === activeSegmentIdx
                      ? 'luna-pinned-bar-active'
                      : 'luna-pinned-bar-inactive'
                  }`}
                />
              ))}
            </div>

            {/* Square thumbnail for photo / video / round / sticker */}
            <PinnedThumb chatId={chatId} message={activeMsg} />

            {/* Title + preview text */}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="luna-pinned-title truncate text-[12.5px] font-semibold leading-tight">
                  {titleLabel}
                </span>
                {totalCount > 1 && (
                  <span className="luna-pinned-count shrink-0 font-mono-num text-[10px] leading-tight">
                    {safeIndex + 1}/{totalCount}
                  </span>
                )}
              </div>
              <div className="luna-pinned-preview mt-[1px] block w-full overflow-hidden truncate whitespace-nowrap text-[12.5px] leading-snug">
                <RichTextRenderer
                  text={activeMeta.previewText}
                  rawMessage={activeMsg}
                  singleLine
                  onOpenUsername={onOpenUsername}
                  onOpenPhone={onOpenPhone}
                  onHashtagClick={onHashtagClick}
                />
              </div>
            </div>
          </div>

          {/* Right controls: pinned list (if >1) + unpin (×) */}
          <div className="flex shrink-0 items-center gap-0.5">
            {totalCount > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  hapticSelection();
                  setListModalOpen(true);
                }}
                aria-label="Список закреплённых сообщений"
                title="Все закреплённые сообщения"
                className="luna-header-icon-btn flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition-colors cursor-pointer"
              >
                <List className="h-4 w-4" strokeWidth={1.9} />
              </button>
            )}
            {canUnpin && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  hapticImpactLight();
                  setConfirmUnpinMsgId(activeMsg.id);
                }}
                aria-label="Открепить сообщение"
                title="Открепить сообщение"
                className="luna-header-icon-btn flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition-colors cursor-pointer"
              >
                <X className="h-[18px] w-[18px]" strokeWidth={1.85} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Confirmation modal for unpinning */}
      {confirmUnpinMsgId !== null && (
        <div
          className="luna-ios-scrim fixed inset-0 z-[95] flex items-center justify-center p-4 animate-backdrop-in"
          onClick={() => {
            if (unpinningId === null) setConfirmUnpinMsgId(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Открепить сообщение?"
            data-no-flow=""
            className="luna-ios-modal animate-modal-in"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="luna-ios-modal-title">
              Открепить сообщение?
            </h3>
            <p className="luna-ios-modal-body">
              Оно исчезнет из закреплённой панели наверху чата.
            </p>
            <div className="luna-ios-modal-actions">
              <button
                type="button"
                disabled={unpinningId !== null}
                onClick={() => setConfirmUnpinMsgId(null)}
                className="luna-ios-modal-btn"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={unpinningId !== null}
                onClick={() => void handleConfirmUnpin()}
                className="luna-ios-modal-btn luna-ios-modal-btn-primary"
              >
                {unpinningId !== null ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  'Открепить'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal listing all pinned messages */}
      {listModalOpen && (
        <div
          className="fixed inset-0 z-[94] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-backdrop-in"
          onClick={() => setListModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Закреплённые сообщения"
            className="glass-card flex max-h-[75dvh] w-full max-w-sm flex-col overflow-hidden rounded-3xl animate-modal-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <div className="flex items-center gap-2">
                <Pin className="h-4 w-4 rotate-45 text-white/60" />
                <span className="text-sm font-semibold text-white">
                  Закреплённые ({totalCount})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setListModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white cursor-pointer"
                aria-label="Закрыть"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-2 space-y-1 tg-scroll">
              {pinnedMessages.map((pm, idx) => {
                const meta = getPinnedMessageMeta(pm);
                const isActive = idx === safeIndex;
                return (
                  <div
                    key={pm.id}
                    className={`flex items-center gap-2.5 rounded-2xl border px-2.5 py-2 transition-colors ${
                      isActive
                        ? 'border-white/20 bg-white/[0.10]'
                        : 'border-transparent hover:bg-white/[0.06]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setActiveIndex(idx);
                        setListModalOpen(false);
                        onJumpToMessage(pm.id);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                    >
                      <PinnedThumb chatId={chatId} message={pm} />
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-semibold text-white/60">
                          Закреп #{idx + 1}
                        </div>
                        <div className="truncate whitespace-nowrap text-xs text-white/90">
                          {meta.previewText.replace(/\s+/g, ' ').trim()}
                        </div>
                      </div>
                    </button>
                    {canUnpin && (
                      <button
                        type="button"
                        onClick={() => {
                          hapticImpactLight();
                          setListModalOpen(false);
                          setConfirmUnpinMsgId(pm.id);
                        }}
                        aria-label="Открепить"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/50 hover:bg-white/10 hover:text-white cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
