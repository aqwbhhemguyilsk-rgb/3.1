import React, {useCallback, useEffect, useState} from 'react';
import {ChevronUp, Copy, Loader2, RefreshCw, ThumbsDown, ThumbsUp} from 'lucide-react';
import {
  getTranscription,
  rateVoiceTranscription,
  requestVoiceTranscription,
  subscribeTranscription,
  toggleTranscriptionCollapsed,
  type TranscriptionEntry,
} from '../services/transcriptionService';
import {triggerHaptic} from '../utils/native';

export const useVoiceTranscription = (chatId: string, msgId: number) => {
  const [entry, setEntry] = useState<TranscriptionEntry | undefined>(() =>
    msgId > 0 ? getTranscription(chatId, msgId) : undefined
  );

  useEffect(() => {
    if (msgId <= 0) {
      setEntry(undefined);
      return;
    }
    setEntry(getTranscription(chatId, msgId));
    return subscribeTranscription(chatId, msgId, (next) => {
      setEntry(next);
    });
  }, [chatId, msgId]);

  const handleToggle = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (msgId <= 0) return;
      triggerHaptic('selection');
      if (entry && entry.text && !entry.pending && !entry.error) {
        toggleTranscriptionCollapsed(chatId, msgId);
      } else {
        void requestVoiceTranscription(chatId, msgId);
      }
    },
    [chatId, msgId, entry]
  );

  const handleRetry = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (msgId <= 0) return;
      triggerHaptic('selection');
      void requestVoiceTranscription(chatId, msgId);
    },
    [chatId, msgId]
  );

  const handleRate = useCallback(
    (good: boolean, e: React.MouseEvent) => {
      e.stopPropagation();
      triggerHaptic('light');
      void rateVoiceTranscription(chatId, msgId, good);
    },
    [chatId, msgId]
  );

  return {entry, handleToggle, handleRetry, handleRate};
};

/**
 * Telegram-authentic "→A" transcription button placed inside voice messages
 * and floating next to circular video notes.
 */
export const TranscribeArrowButton: React.FC<{
  entry?: TranscriptionEntry;
  onClick: (e: React.MouseEvent) => void;
  variant?: 'voice' | 'round';
  disabled?: boolean;
}> = ({entry, onClick, variant = 'voice', disabled = false}) => {
  const isBusy = Boolean(entry?.loading || entry?.pending);
  const isExpanded = Boolean(entry && entry.text && !entry.collapsed && !entry.error && !entry.pending);

  if (variant === 'round') {
    return (
      <button
        type="button"
        disabled={disabled || isBusy}
        onClick={onClick}
        title={isExpanded ? 'Свернуть расшифровку' : 'Расшифровать видеосообщение'}
        aria-label={isExpanded ? 'Свернуть расшифровку' : 'Расшифровать видеосообщение'}
        className={`tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-full border backdrop-blur-[12px] shadow-[0_6px_16px_rgba(0,0,0,0.42)] transition-all duration-150 disabled:opacity-70 cursor-pointer ${
          isExpanded
            ? 'border-[#38BDF8]/45 bg-[#38BDF8]/20 text-[#7DD3FC]'
            : 'border-white/[0.18] bg-[rgba(15,20,30,0.68)] text-white/90 hover:bg-[rgba(15,20,30,0.85)]'
        }`}
      >
        {isBusy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#7DD3FC]" />
        ) : isExpanded ? (
          <ChevronUp className="h-4 w-4" />
        ) : (
          <span className="text-[11px] font-bold tracking-tight leading-none">→A</span>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled || isBusy}
      onClick={onClick}
      title={isExpanded ? 'Свернуть расшифровку' : 'Расшифровать голосовое'}
      aria-label={isExpanded ? 'Свернуть расшифровку' : 'Расшифровать голосовое'}
      className={`tap-bounce flex h-7 min-w-[30px] shrink-0 items-center justify-center rounded-lg border px-1.5 transition-all duration-150 disabled:opacity-70 cursor-pointer ${
        isExpanded
          ? 'border-[#38BDF8]/40 bg-[#38BDF8]/18 text-[#7DD3FC]'
          : 'border-white/[0.14] bg-white/[0.08] text-white/85 hover:bg-white/[0.16]'
      }`}
    >
      {isBusy ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#7DD3FC]" />
      ) : isExpanded ? (
        <ChevronUp className="h-3.5 w-3.5" />
      ) : (
        <span className="text-[10.5px] font-bold tracking-tight leading-none">→A</span>
      )}
    </button>
  );
};

/**
 * Collapsible transcript panel rendered beneath a voice message or round video note,
 * matching official Telegram styling with copy & accuracy rating controls.
 */
export const VoiceTranscriptCard: React.FC<{
  entry?: TranscriptionEntry;
  variant?: 'voice' | 'round';
  onRetry: (e: React.MouseEvent) => void;
  onRate: (good: boolean, e: React.MouseEvent) => void;
  onNotify?: (msg: string) => void;
}> = ({entry, variant = 'voice', onRetry, onRate, onNotify}) => {
  if (!entry || entry.collapsed) return null;

  const isLoading = Boolean(entry.loading || entry.pending);
  const showCard = isLoading || Boolean(entry.text) || Boolean(entry.error);
  if (!showCard) return null;

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!entry.text) return;
    triggerHaptic('selection');
    void navigator.clipboard?.writeText(entry.text).then(() => {
      onNotify?.('Текст расшифровки скопирован');
    });
  };

  const containerCls =
    variant === 'round'
      ? 'mt-1.5 max-w-[260px] rounded-2xl border border-white/[0.14] bg-[rgba(15,20,30,0.72)] px-3 py-2 text-[12.5px] leading-snug text-[#F1F5F9] backdrop-blur-xl shadow-[0_10px_24px_rgba(0,0,0,0.38)]'
      : 'mt-2 rounded-xl border border-white/[0.1] bg-black/22 px-2.5 py-2 text-[12.5px] leading-snug text-[#F1F5F9]';

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`${containerCls} animate-modal-in`}
    >
      {entry.error ? (
        <div className="flex items-start justify-between gap-2">
          <span className="text-[12px] text-amber-200/90">{entry.error}</span>
          <button
            type="button"
            onClick={onRetry}
            aria-label="Повторить расшифровку"
            className="shrink-0 rounded-md p-1 text-white/70 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <>
          <div className="whitespace-pre-wrap break-words">
            {entry.text || 'Расшифровываем аудио…'}
            {isLoading && (
              <span className="ml-1.5 inline-flex items-center align-middle">
                <Loader2 className="h-3 w-3 animate-spin text-[#7DD3FC]" />
              </span>
            )}
          </div>
          {!isLoading && entry.text && (
            <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-white/[0.08] pt-1 text-[10.5px] text-white/50">
              <span>Расшифровано</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleCopy}
                  title="Копировать текст"
                  aria-label="Копировать текст расшифровки"
                  className="rounded p-1 text-white/55 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <Copy className="h-3 w-3" />
                </button>
                {entry.transcriptionId && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => onRate(true, e)}
                      title="Хорошая расшифровка"
                      aria-label="Хорошая расшифровка"
                      className={`rounded p-1 transition-colors hover:bg-white/10 cursor-pointer ${
                        entry.rated === 'good' ? 'text-emerald-400' : 'text-white/50 hover:text-white'
                      }`}
                    >
                      <ThumbsUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => onRate(false, e)}
                      title="Неточная расшифровка"
                      aria-label="Неточная расшифровка"
                      className={`rounded p-1 transition-colors hover:bg-white/10 cursor-pointer ${
                        entry.rated === 'bad' ? 'text-rose-400' : 'text-white/50 hover:text-white'
                      }`}
                    >
                      <ThumbsDown className="h-3 w-3" />
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
