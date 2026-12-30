import React, {useId} from 'react';
import {ChevronUp} from 'lucide-react';
import type {StoryPeerGroup} from '../services/storiesService';
import {hapticSelection} from '../utils/native';
import {Avatar} from './Avatar';

interface StoriesSearchStackProps {
  peers: StoryPeerGroup[];
  expanded: boolean;
  onClick: () => void;
}

/**
 * Compact horizontal stack of up to 3 story avatars displayed inside the right edge
 * of the search bar, styled with frosted translucent iOS liquid glass borders.
 */
export const StoriesSearchStack: React.FC<StoriesSearchStackProps> = ({
  peers,
  expanded,
  onClick,
}) => {
  if (peers.length === 0) return null;
  const visible = peers.slice(0, 3);

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        hapticSelection();
        onClick();
      }}
      title={expanded ? 'Свернуть истории' : `Истории (${peers.length})`}
      aria-label={expanded ? 'Свернуть истории' : `Открыть истории (${peers.length})`}
      className="luna-stories-el tap-bounce absolute right-1.5 flex h-[30px] shrink-0 items-center rounded-full border border-white/30 bg-white/[0.1] px-1 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.48),0_2px_10px_rgba(0,0,0,0.28)] transition-opacity hover:bg-white/[0.14] cursor-pointer"
    >
      <span className="flex items-center">
        {visible.map((peer, idx) => {
          const isUnread = peer.hasUnread;
          return (
            <span
              key={peer.peerId}
              style={{
                marginLeft: idx === 0 ? 0 : -7,
                zIndex: 3 - idx,
              }}
              className={`relative flex h-[23px] w-[23px] shrink-0 items-center justify-center rounded-full p-[1.5px] shadow-[0_1px_4px_rgba(0,0,0,0.35)] ${
                isUnread
                  ? 'bg-gradient-to-tr from-[#38BDF8] via-white/90 to-[#34D399]'
                  : 'bg-white/45'
              }`}
            >
              <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#0a101a]/90 p-[1px]">
                <span className="block h-full w-full overflow-hidden rounded-full">
                  <Avatar
                    id={peer.peerId}
                    title={peer.displayName}
                    size="xs"
                    priority="normal"
                    fill
                  />
                </span>
              </span>
            </span>
          );
        })}
      </span>
    </button>
  );
};

interface StoryRingSvgProps {
  stories: StoryPeerGroup['stories'];
  maxReadId: number;
  size: number;
}

export const StorySegmentedRing: React.FC<StoryRingSvgProps> = ({
  stories,
  maxReadId,
  size,
}) => {
  const gradId = useId();
  const count = Math.max(1, stories.length);
  const strokeWidth = 2.2;
  const inset = 1.6;
  const r = size / 2 - inset;
  const c = size / 2;
  const circumference = 2 * Math.PI * r;
  const gapPx = count === 1 ? 0 : Math.min(5.5, circumference / (count * 3.8));
  const segLen = Math.max(2, (circumference - gapPx * count) / count);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className="pointer-events-none absolute inset-0 -rotate-90 overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="rgba(56,189,248,0.95)" />
          <stop offset="50%" stopColor="rgba(255,255,255,0.95)" />
          <stop offset="100%" stopColor="rgba(52,211,153,0.95)" />
        </linearGradient>
      </defs>
      {stories.map((story, idx) => {
        const isUnread = story.id > maxReadId;
        const offset = idx * (segLen + gapPx);
        return (
          <circle
            key={story.id}
            cx={c}
            cy={c}
            r={r}
            fill="none"
            stroke={isUnread ? `url(#${gradId})` : 'rgba(255,255,255,0.36)'}
            strokeWidth={isUnread ? strokeWidth : 1.5}
            strokeLinecap="round"
            strokeDasharray={`${segLen} ${circumference - segLen}`}
            strokeDashoffset={-offset}
          />
        );
      })}
    </svg>
  );
};

interface StoriesExpandedStripProps {
  peers: StoryPeerGroup[];
  onOpenStory: (peerIndex: number, storyIndex: number) => void;
  onCollapse: () => void;
}

/**
 * Compact floating iOS liquid-glass horizontal stories strip rendered below the search bar.
 */
export const StoriesExpandedStrip: React.FC<StoriesExpandedStripProps> = ({
  peers,
  onOpenStory,
  onCollapse,
}) => {
  if (peers.length === 0) return null;

  return (
    <div className="luna-stories-el animate-modal-in mx-3 mb-2 rounded-[22px] border border-white/30 bg-white/[0.09] px-2 py-2 backdrop-blur-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.52),inset_0_-1px_1px_rgba(255,255,255,0.12),0_10px_28px_rgba(0,0,0,0.35)]">
      <div className="flex items-center gap-1.5">
        <div className="flex min-w-0 flex-1 items-start gap-2.5 overflow-x-auto px-1 py-0.5 tg-no-scrollbar">
          {peers.map((peer, peerIdx) => {
            const firstUnreadIdx = peer.stories.findIndex((s) => s.id > peer.maxReadId);
            const initialStoryIdx = firstUnreadIdx >= 0 ? firstUnreadIdx : 0;

            return (
              <button
                key={peer.peerId}
                type="button"
                onClick={() => {
                  hapticSelection();
                  onOpenStory(peerIdx, initialStoryIdx);
                }}
                className="tap-bounce flex w-[54px] shrink-0 flex-col items-center gap-1 text-center cursor-pointer"
              >
                <div className="relative flex h-[48px] w-[48px] items-center justify-center">
                  <StorySegmentedRing
                    stories={peer.stories}
                    maxReadId={peer.maxReadId}
                    size={48}
                  />
                  <span className="block h-[40px] w-[40px] overflow-hidden rounded-full ring-1 ring-white/40 bg-white/10">
                    <Avatar
                      id={peer.peerId}
                      title={peer.displayName}
                      size="md"
                      priority="normal"
                      fill
                    />
                  </span>
                </div>
                <span
                  className={`w-full truncate text-[10.5px] leading-tight ${
                    peer.hasUnread ? 'font-medium text-white' : 'text-white/70'
                  }`}
                >
                  {peer.shortName}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            hapticSelection();
            onCollapse();
          }}
          title="Свернуть истории"
          aria-label="Свернуть истории"
          className="tap-bounce flex h-7 w-7 shrink-0 items-center justify-center self-center rounded-full border border-white/25 bg-white/[0.1] text-white/85 backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] hover:bg-white/[0.16] cursor-pointer"
        >
          <ChevronUp className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
