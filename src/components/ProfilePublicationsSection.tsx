import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Archive, Film, Loader2, Play, Plus} from 'lucide-react';
import {telegramService} from '../services/telegramClient';
import {
  downloadStoryThumbUrl,
  fetchArchivedStories,
  fetchPinnedProfileStories,
  formatStoryRelativeTime,
  getCachedStoryThumb,
  subscribePeerStoryUpdates,
  type ProfileStoriesPageResult,
  type StoryItemData,
  type StoryPeerGroup,
} from '../services/storiesService';
import {triggerHaptic} from '../utils/native';
import {StoryComposerModal} from './StoryComposerModal';

interface ProfilePublicationsSectionProps {
  peerId: string;
  peerName: string;
  isSelf: boolean;
  isPremium?: boolean;
  controlledTab?: 'pinned' | 'archive';
  onOpenStoryGroup?: (
    group: StoryPeerGroup,
    storyIndex: number,
    isActive?: boolean
  ) => void;
  onStoryPublished?: () => void;
  onNotify?: (msg: string) => void;
  className?: string;
}

const StoryTile: React.FC<{
  group: StoryPeerGroup;
  story: StoryItemData;
  onClick: () => void;
  compact?: boolean;
}> = React.memo(({group, story, onClick, compact = false}) => {
  const [thumbUrl, setThumbUrl] = useState<string | null>(() =>
    getCachedStoryThumb(group.peerId, story.id)
  );
  const [loading, setLoading] = useState<boolean>(
    () => !getCachedStoryThumb(group.peerId, story.id)
  );

  useEffect(() => {
    const existing = getCachedStoryThumb(group.peerId, story.id);
    if (existing) {
      setThumbUrl(existing);
      setLoading(false);
      return;
    }
    const client = telegramService.getRawClient();
    if (!client) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void downloadStoryThumbUrl(client, group, story).then((url) => {
      if (cancelled) return;
      if (url) setThumbUrl(url);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [group, story]);

  const dateLabel = formatStoryRelativeTime(story.date);

  return (
    <button
      type="button"
      onClick={() => {
        triggerHaptic('light');
        onClick();
      }}
      aria-label={story.caption || (story.mediaKind === 'video' ? 'Открыть видеопубликацию' : 'Открыть публикацию')}
      className={`group relative ${compact ? 'aspect-[3/4]' : 'aspect-[9/14]'} w-full overflow-hidden rounded-xl border border-white/[0.12] bg-white/[0.06] text-left transition-transform active:scale-[0.96] cursor-pointer`}
    >
      {thumbUrl ? (
        <img
          src={thumbUrl}
          alt={story.caption || 'Публикация'}
          loading="lazy"
          draggable={false}
          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-white/[0.06] to-white/[0.02]">
          {loading ? (
            <span className="h-5 w-5 animate-pulse rounded-full bg-white/15" />
          ) : (
            <Film className="h-5 w-5 text-white/35" />
          )}
        </div>
      )}

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/75 via-black/30 to-transparent"
      />

      {story.mediaKind === 'video' && (
        <span className="pointer-events-none absolute right-1.5 top-1.5 inline-flex items-center gap-0.5 rounded-full bg-black/60 px-1.5 py-[2px] text-[10px] font-medium text-white">
          <Play className="h-2.5 w-2.5 fill-white" />
          {story.durationSec ? `${Math.round(story.durationSec)}с` : ''}
        </span>
      )}

      {dateLabel && (
        <span className="pointer-events-none absolute bottom-1.5 left-1.5 right-1.5 truncate text-[10px] font-medium text-white/90">
          {dateLabel}
        </span>
      )}
    </button>
  );
});

const EMPTY_PAGE: ProfileStoriesPageResult = {
  group: null,
  items: [],
  totalCount: 0,
  hasMore: false,
  nextOffsetId: 0,
};

export const ProfilePublicationsSection: React.FC<ProfilePublicationsSectionProps> = ({
  peerId,
  peerName,
  isSelf,
  isPremium = false,
  controlledTab,
  onOpenStoryGroup,
  onStoryPublished,
  onNotify,
  className = '',
}) => {
  const [pinned, setPinned] = useState<ProfileStoriesPageResult>(EMPTY_PAGE);
  const [pinnedLoaded, setPinnedLoaded] = useState(false);
  const [pinnedLoading, setPinnedLoading] = useState(false);

  const [archive, setArchive] = useState<ProfileStoriesPageResult>(EMPTY_PAGE);
  const [archiveLoaded, setArchiveLoaded] = useState(false);
  const [archiveLoading, setArchiveLoading] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<'pinned' | 'archive'>('pinned');
  const [composerOpen, setComposerOpen] = useState(false);
  const activePeerRef = useRef(peerId);
  activePeerRef.current = peerId;

  const loadPinned = useCallback(
    async (append = false) => {
      const client = telegramService.getRawClient();
      const targetId = peerId;
      if (!client || !targetId) {
        setPinnedLoaded(true);
        return;
      }
      setPinnedLoading(true);
      try {
        const res = await fetchPinnedProfileStories(client, targetId, {
          offsetId: append ? pinned.nextOffsetId : 0,
          limit: 30,
          fallbackName: peerName,
        });
        if (activePeerRef.current !== targetId) return;
        setPinned((prev) => {
          if (!append) return res;
          const seen = new Set(prev.items.map((i) => i.id));
          const mergedItems = [
            ...prev.items,
            ...res.items.filter((i) => !seen.has(i.id)),
          ];
          const baseGroup = res.group ?? prev.group;
          return {
            items: mergedItems,
            totalCount: Math.max(res.totalCount, mergedItems.length),
            hasMore: res.hasMore,
            nextOffsetId: res.nextOffsetId,
            group: baseGroup ? {...baseGroup, stories: mergedItems} : null,
          };
        });
      } finally {
        if (activePeerRef.current === targetId) {
          setPinnedLoading(false);
          setPinnedLoaded(true);
        }
      }
    },
    [peerId, peerName, pinned.nextOffsetId]
  );

  const loadArchive = useCallback(
    async (append = false) => {
      if (!isSelf) return;
      const client = telegramService.getRawClient();
      const targetId = peerId;
      if (!client || !targetId) {
        setArchiveLoaded(true);
        return;
      }
      setArchiveLoading(true);
      try {
        const res = await fetchArchivedStories(client, targetId, {
          offsetId: append ? archive.nextOffsetId : 0,
          limit: 30,
          fallbackName: peerName,
        });
        if (activePeerRef.current !== targetId) return;
        setArchive((prev) => {
          if (!append) return res;
          const seen = new Set(prev.items.map((i) => i.id));
          const mergedItems = [
            ...prev.items,
            ...res.items.filter((i) => !seen.has(i.id)),
          ];
          const baseGroup = res.group ?? prev.group;
          return {
            items: mergedItems,
            totalCount: Math.max(res.totalCount, mergedItems.length),
            hasMore: res.hasMore,
            nextOffsetId: res.nextOffsetId,
            group: baseGroup ? {...baseGroup, stories: mergedItems} : null,
          };
        });
      } finally {
        if (activePeerRef.current === targetId) {
          setArchiveLoading(false);
          setArchiveLoaded(true);
        }
      }
    },
    [isSelf, peerId, peerName, archive.nextOffsetId]
  );

  // Reset and fetch on peer change
  useEffect(() => {
    setPinned(EMPTY_PAGE);
    setPinnedLoaded(false);
    setArchive(EMPTY_PAGE);
    setArchiveLoaded(false);
    setModalOpen(false);
    setModalTab('pinned');
    setComposerOpen(false);
  }, [peerId]);

  useEffect(() => {
    if (!peerId || pinnedLoaded || pinnedLoading) return;
    void loadPinned(false);
  }, [peerId, pinnedLoaded, pinnedLoading, loadPinned]);

  useEffect(() => {
    if (!isSelf || !peerId || archiveLoaded || archiveLoading) return;
    void loadArchive(false);
  }, [isSelf, peerId, archiveLoaded, archiveLoading, loadArchive]);

  // Live sync with Telegram UpdateStory
  useEffect(() => {
    const client = telegramService.getRawClient();
    if (!client || !peerId) return;
    return subscribePeerStoryUpdates(client, peerId, () => {
      void loadPinned(false);
      if (isSelf) void loadArchive(false);
    });
  }, [peerId, isSelf, loadPinned, loadArchive]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setModalOpen(false);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [modalOpen]);

  const pinnedCount = Math.max(pinned.totalCount, pinned.items.length);
  const archiveCount = Math.max(archive.totalCount, archive.items.length);

  // For other users' profiles in uncontrolled mode: hide section entirely if no saved publications exist
  if (!controlledTab && !isSelf && pinnedCount === 0) {
    return null;
  }

  const effectiveTab: 'pinned' | 'archive' = controlledTab
    ? isSelf && controlledTab === 'archive'
      ? 'archive'
      : 'pinned'
    : isSelf && modalTab === 'archive'
      ? 'archive'
      : 'pinned';

  const activePage = effectiveTab === 'archive' ? archive : pinned;
  const activeLoading = effectiveTab === 'archive' ? archiveLoading : pinnedLoading;

  const openStoryFromPage = (page: ProfileStoriesPageResult, idx: number) => {
    if (!page.group || !onOpenStoryGroup) return;
    onOpenStoryGroup(page.group, idx, false);
  };

  const handleOpenAddStory = () => {
    triggerHaptic('light');
    if (!isPremium) {
      onNotify?.('Публикация историй доступна с Telegram Premium');
      return;
    }
    setComposerOpen(true);
  };

  const renderAddStoryButton = () => {
    if (!isSelf || effectiveTab !== 'pinned') return null;
    return (
      <button
        type="button"
        onClick={handleOpenAddStory}
        className="luna-profile-glass tap-bounce mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-2xl text-[13px] font-medium text-[#7DD3FC] transition hover:bg-white/[0.12] cursor-pointer"
      >
        <Plus className="h-4 w-4 shrink-0" />
        <span>Добавить историю</span>
      </button>
    );
  };

  const renderInlineGrid = () => {
    if (activeLoading && activePage.items.length === 0) {
      return (
        <div className="luna-profile-glass glass-subcard flex items-center justify-center gap-2 rounded-2xl py-10 text-xs text-[#9CA3AF]">
          <Loader2 className="h-4 w-4 animate-spin text-[#7DD3FC]" />
          <span>Загрузка публикаций…</span>
        </div>
      );
    }

    if (activePage.items.length === 0 || !activePage.group) {
      return (
        <div>
          <div className="luna-profile-glass glass-subcard flex flex-col items-center justify-center rounded-2xl px-4 py-8 text-center">
            <div className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-2xl border border-white/[0.1] bg-white/[0.05] text-[#9CA3AF]">
              <Archive className="h-5 w-5" />
            </div>
            <p className="text-[13px] font-medium text-[#E5E7EB]">
              {effectiveTab === 'archive'
                ? 'В архиве пока нет публикаций'
                : 'В профиле нет публикаций'}
            </p>
            <p className="mt-1 text-[11px] text-[#9CA3AF]">
              {effectiveTab === 'archive'
                ? 'Завершённые истории из Telegram появятся здесь'
                : 'Закреплённые в профиле истории появятся здесь'}
            </p>
          </div>
          {renderAddStoryButton()}
        </div>
      );
    }

    return (
      <>
        <div className="grid grid-cols-3 gap-2">
          {activePage.items.map((story, idx) => (
            <StoryTile
              key={story.id}
              group={activePage.group!}
              story={story}
              compact
              onClick={() => openStoryFromPage(activePage, idx)}
            />
          ))}
        </div>

        {activePage.hasMore && (
          <button
            type="button"
            disabled={activeLoading}
            onClick={() => {
              if (effectiveTab === 'archive') {
                void loadArchive(true);
              } else {
                void loadPinned(true);
              }
            }}
            className="luna-profile-glass tap-bounce mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-2xl text-[13px] font-medium text-[#F3F4F6] disabled:opacity-60 cursor-pointer"
          >
            {activeLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#7DD3FC]" />
            ) : (
              'Загрузить ещё'
            )}
          </button>
        )}

        {renderAddStoryButton()}
      </>
    );
  };

  const composerNode = isSelf ? (
    <StoryComposerModal
      isOpen={composerOpen}
      onClose={() => setComposerOpen(false)}
      onNotify={onNotify}
      onPublished={() => {
        void loadPinned(false);
        void loadArchive(false);
        onStoryPublished?.();
      }}
    />
  ) : null;

  if (controlledTab) {
    return (
      <div className={className}>
        {renderInlineGrid()}
        {composerNode}
      </div>
    );
  }

  return (
    <div className={className}>
      {/* Compact Telegram-style segmented pill bar */}
      <div className="mb-3 flex justify-center">
        <div className="luna-profile-tabs inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full p-1 tg-no-scrollbar">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setModalTab('pinned');
            }}
            className={`luna-profile-tab inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[12.5px] font-medium cursor-pointer ${
              effectiveTab === 'pinned' ? 'is-active' : ''
            }`}
          >
            <span>Публикации</span>
            {pinnedCount > 0 && (
              <span className="font-mono-num text-[11px] opacity-75">{pinnedCount}</span>
            )}
          </button>

          {isSelf && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setModalTab('archive');
              }}
              className={`luna-profile-tab inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[12.5px] font-medium cursor-pointer ${
                effectiveTab === 'archive' ? 'is-active' : ''
              }`}
            >
              <span>Архив публикаций</span>
              {archiveCount > 0 && (
                <span className="font-mono-num text-[11px] opacity-75">{archiveCount}</span>
              )}
            </button>
          )}
        </div>
      </div>

      {renderInlineGrid()}
      {composerNode}
    </div>
  );
};
