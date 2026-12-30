import React, {useEffect, useRef, useState} from 'react';
import {Loader2, X} from 'lucide-react';
import type {
  InlineBotEntity,
  InlineBotResultItem,
  InlineBotSwitchPm,
} from '../types/telegram';
import {
  getCachedInlineThumbUrl,
  loadInlineResultThumbUrl,
} from '../services/inlineBotService';

interface InlineBotResultsPopupProps {
  bot: InlineBotEntity | null;
  usernameHint: string;
  results: InlineBotResultItem[];
  switchPm?: InlineBotSwitchPm;
  gallery: boolean;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  sendingId: string | null;
  onSelectResult: (item: InlineBotResultItem) => void;
  onClickSwitchPm: (switchPm: InlineBotSwitchPm) => void;
  onLoadMore: () => void;
  onClose: () => void;
}

const LETTER_GRADIENTS = [
  'from-sky-500 to-blue-600',
  'from-violet-500 to-purple-600',
  'from-emerald-500 to-teal-600',
  'from-amber-500 to-orange-600',
  'from-rose-500 to-pink-600',
  'from-cyan-500 to-sky-600',
  'from-indigo-500 to-violet-600',
];

function getLetterGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return LETTER_GRADIENTS[Math.abs(hash) % LETTER_GRADIENTS.length];
}

function getInitialLetter(title?: string, fallback?: string): string {
  const src = (title || fallback || '?').trim();
  const match = src.match(/[\p{L}\p{N}]/u);
  return (match ? match[0] : src[0] || '?').toUpperCase();
}

const InlineResultThumb: React.FC<{
  item: InlineBotResultItem;
  gallery?: boolean;
}> = React.memo(({item, gallery = false}) => {
  const [url, setUrl] = useState<string | null>(() => {
    const cached = getCachedInlineThumbUrl(item);
    return cached ?? null;
  });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    const cached = getCachedInlineThumbUrl(item);
    if (cached !== undefined) {
      setUrl(cached);
      return;
    }
    let cancelled = false;
    void loadInlineResultThumbUrl(item).then((loaded) => {
      if (!cancelled) {
        setUrl(loaded);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [item]);

  const showImg = Boolean(url && !failed);
  const label = item.title || item.description || item.type || '?';
  const gradient = getLetterGradient(item.id + label);

  if (gallery) {
    return (
      <div
        className={`relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl border border-white/[0.1] bg-gradient-to-br ${
          showImg ? 'bg-black/40' : gradient
        }`}
      >
        {showImg ? (
          <img
            src={url!}
            alt={item.title || ''}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="text-lg font-bold text-white/95 drop-shadow-sm">
            {getInitialLetter(item.title, item.type)}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      className={`relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[8px] border border-white/[0.1] bg-gradient-to-br ${
        showImg ? 'bg-black/35' : gradient
      }`}
    >
      {showImg ? (
        <img
          src={url!}
          alt={item.title || ''}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span className="text-[19px] font-bold leading-none text-white drop-shadow-sm">
          {getInitialLetter(item.title, item.description || item.type)}
        </span>
      )}
    </div>
  );
});

InlineResultThumb.displayName = 'InlineResultThumb';

export const InlineBotResultsPopup: React.FC<InlineBotResultsPopupProps> = ({
  bot,
  usernameHint,
  results,
  switchPm,
  gallery,
  loading,
  loadingMore,
  hasMore,
  sendingId,
  onSelectResult,
  onClickSwitchPm,
  onLoadMore,
  onClose,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el || !hasMore || loadingMore || loading) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 120) {
      onLoadMore();
    }
  };

  return (
    <div
      role="listbox"
      aria-label={`Результаты бота @${bot?.username || usernameHint}`}
      style={{backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)'}}
      className="animate-modal-in mx-auto mb-2 flex max-h-[46vh] max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/[0.14] bg-[#0f141e]/90 shadow-[0_16px_42px_rgba(0,0,0,0.58)]"
    >
      {/* Compact inline bot header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[12px] font-semibold text-[#7DD3FC]">
            @{bot?.username || usernameHint}
          </span>
          {bot?.placeholder && (
            <span className="truncate text-[11px] text-[#9CA3AF]">
              · {bot.placeholder}
            </span>
          )}
          {loading && (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#38BDF8]" />
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Скрыть результаты бота"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] hover:bg-white/[0.1] hover:text-white cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Top switch_pm button (exact Telegram inline bot action) */}
      {switchPm && (
        <button
          type="button"
          onClick={() => onClickSwitchPm(switchPm)}
          className="flex w-full shrink-0 items-center justify-center border-b border-white/[0.08] bg-sky-500/[0.08] px-3 py-2.5 text-center text-[13px] font-semibold text-[#38BDF8] transition-colors hover:bg-sky-500/[0.16] active:bg-sky-500/[0.22] cursor-pointer"
        >
          <span className="truncate">{switchPm.text}</span>
        </button>
      )}

      {/* Results body */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto overscroll-contain p-1.5 tg-scroll"
      >
        {loading && results.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-6 text-[12.5px] text-[#9CA3AF]">
            <Loader2 className="h-4 w-4 animate-spin text-[#38BDF8]" />
            <span>Поиск результатов…</span>
          </div>
        ) : results.length === 0 && !switchPm ? (
          <div className="py-5 text-center text-[12.5px] text-[#9CA3AF]">
            Ничего не найдено
          </div>
        ) : gallery ? (
          <div className="grid grid-cols-3 gap-1.5 p-0.5 sm:grid-cols-4">
            {results.map((item) => {
              const isSending = sendingId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  disabled={Boolean(sendingId)}
                  onClick={() => onSelectResult(item)}
                  aria-label={item.title || item.description || 'Отправить результат'}
                  className="tap-bounce touch-manipulation relative overflow-hidden rounded-xl transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  <InlineResultThumb item={item} gallery />
                  {isSending && (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/55">
                      <Loader2 className="h-5 w-5 animate-spin text-white" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {results.map((item) => {
              const isSending = sendingId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  disabled={Boolean(sendingId)}
                  onClick={() => onSelectResult(item)}
                  className="touch-manipulation flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.08] active:bg-white/[0.13] disabled:opacity-60 cursor-pointer"
                >
                  <InlineResultThumb item={item} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-semibold leading-snug text-[#F3F4F6]">
                      {item.title || item.url || 'Результат'}
                    </div>
                    {item.description && (
                      <div className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-[#9CA3AF]">
                        {item.description}
                      </div>
                    )}
                  </div>
                  {isSending && (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#38BDF8]" />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {loadingMore && (
          <div className="flex items-center justify-center py-2.5">
            <Loader2 className="h-4 w-4 animate-spin text-[#38BDF8]" />
          </div>
        )}
      </div>
    </div>
  );
};
