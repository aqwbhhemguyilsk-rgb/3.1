import React, {useEffect, useState} from 'react';
import {History, Loader2, Play} from 'lucide-react';
import {telegramService} from '../services/telegramClient';
import {
  fetchStoryReplyThumb,
  getCachedStoryReplyThumb,
  isStoryReplyUnavailable,
} from '../services/storiesService';
import type {StoryReplyInfo} from '../types/telegram';
import {hapticSelection} from '../utils/native';

interface StoryReplyCardProps {
  storyReply: StoryReplyInfo;
  peerTitle?: string;
  onOpenStory?: (peerId: string, storyId: number, fallbackName?: string) => void | Promise<void>;
  className?: string;
}

export const StoryReplyCard: React.FC<StoryReplyCardProps> = ({
  storyReply,
  peerTitle,
  onOpenStory,
  className = '',
}) => {
  const {peerId, storyId, senderName} = storyReply;
  const myId = telegramService.getMyId();
  const isOwnStory = peerId === 'me' || Boolean(myId && peerId === myId);
  const displayName = isOwnStory
    ? 'Ваша история'
    : senderName || peerTitle || 'История';

  const [thumbUrl, setThumbUrl] = useState<string | null>(() =>
    getCachedStoryReplyThumb(peerId, storyId)
  );
  const [unavailable, setUnavailable] = useState<boolean>(() =>
    isStoryReplyUnavailable(peerId, storyId)
  );
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    const cached = getCachedStoryReplyThumb(peerId, storyId);
    if (cached) {
      setThumbUrl(cached);
      setUnavailable(false);
      return;
    }
    if (isStoryReplyUnavailable(peerId, storyId)) {
      setThumbUrl(null);
      setUnavailable(true);
      return;
    }

    let cancelled = false;
    const client = telegramService.getRawClient();
    if (!client) return;

    void fetchStoryReplyThumb(client, peerId, storyId, senderName || peerTitle).then((res) => {
      if (cancelled) return;
      if (res.url) setThumbUrl(res.url);
      if (res.unavailable) setUnavailable(true);
    });

    return () => {
      cancelled = true;
    };
  }, [peerId, peerTitle, senderName, storyId]);

  const handleClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!onOpenStory || opening) return;
    hapticSelection();
    setOpening(true);
    try {
      await onOpenStory(peerId, storyId, senderName || peerTitle);
    } finally {
      setOpening(false);
    }
  };

  return (
    <button
      type="button"
      onClick={(e) => void handleClick(e)}
      className={`mb-1 flex w-full max-w-full items-center gap-2 rounded-r-[10px] rounded-l-[3px] border-l-[3px] border-sky-400 bg-sky-500/12 px-2 py-1.5 text-left transition-colors hover:bg-sky-500/20 active:bg-sky-500/25 cursor-pointer ${className}`}
    >
      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[6px] bg-black/35 ring-1 ring-white/15">
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="h-full w-full object-cover"
          />
        ) : unavailable ? (
          <History className="h-4 w-4 text-white/45" />
        ) : (
          <Play className="h-3.5 w-3.5 text-white/70" />
        )}
        {opening && (
          <span className="absolute inset-0 flex items-center justify-center bg-black/50">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="truncate text-[12px] font-semibold leading-tight text-sky-300">
          {displayName}
        </div>
        <div className="mt-0.5 truncate text-[11px] leading-tight text-[#CBD5E1]">
          {unavailable ? 'История недоступна' : 'История'}
        </div>
      </div>
    </button>
  );
};
