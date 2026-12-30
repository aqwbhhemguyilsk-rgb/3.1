import React, {useEffect, useState, useCallback, useRef, useMemo} from 'react';
import {createPortal} from 'react-dom';
import {TelegramClient, Api} from 'teleproto';
import bigInt from 'big-integer';
import {
  Bookmark,
  Check,
  Clock,
  Delete,
  Film,
  Frown,
  Gift,
  Hand,
  Heart,
  Loader2,
  Lock,
  Meh,
  PartyPopper,
  Plus,
  PlusSquare,
  Search,
  Send,
  Settings,
  Smile,
  Sparkles,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import {
  loadRecentEmojis,
  pushRecentEmoji,
  searchStandardEmojis,
} from '../data/standardEmojis';
import {TgEmoji} from './TgEmoji';
import {
  downloadStickerDocPreview,
  fetchFavedStickers,
  getCachedFavedStickers,
  getCachedStickerPreview,
  installStickerPack,
  MAX_FAVED_STICKERS_DISPLAY,
  subscribeFavedStickersChanged,
  subscribeStickerSetsChanged,
  toggleFaveSticker,
  uninstallStickerPack,
} from '../services/stickerPackService';
import {fetchSuggestedStickersForQuery} from '../services/stickerSuggestService';
import {
  fetchFeaturedEmojiPacks,
  fetchInstalledEmojiPacks,
  getCachedEmojiPackDocs,
  getCachedFeaturedEmojiPacks,
  getCachedInstalledEmojiPacks,
  registerCustomEmojiDocument,
  setCachedEmojiPackDocs,
  type EmojiPackSummary,
} from '../services/customEmojiService';
import {AnimatedCustomEmoji} from './AnimatedCustomEmoji';
import {AnimatedStickerView} from './AnimatedStickerView';
import {
  clearStickerAnimationRamCache,
  extractStickerThumbDataUrl,
  isAnimatedStickerDocument,
} from '../services/stickerAnimationService';
import type {SelectedCustomEmojiItem} from './EmojiPackModal';
import {StandardEmojiPicker} from './StandardEmojiPicker';
import {hapticImpactLight, hapticSelection, pushBackHandler} from '../utils/native';
import {useLongPress} from '../utils/useLongPress';
import {
  downloadGifPreviewUrl,
  fetchSavedGifs,
  getCachedGifUrl,
  getCachedSavedGifs,
  saveGifToCollection,
  searchGifsViaInlineBot,
  subscribeSavedGifsChanged,
} from '../services/gifService';
import {
  getCachedInlineThumbUrl,
  loadInlineResultThumbUrl,
} from '../services/inlineBotService';
import type {InlineBotEntity, InlineBotResultItem} from '../types/telegram';

interface StickerPickerProps {
  client: TelegramClient;
  chatId?: string;
  isPremium?: boolean;
  isSavedChat?: boolean;
  onSelectSticker: (sticker: Api.Document) => void;
  onSendInlineResult?: (
    chatId: string,
    queryId: string,
    item: InlineBotResultItem,
    bot: InlineBotEntity
  ) => void;
  onSelectCustomEmoji?: (emoji: SelectedCustomEmojiItem) => void;
  onSelectStandardEmoji?: (emoji: string) => void;
  onBackspace?: () => void;
  onOpenEmojiPack?: (stickerset: Api.TypeInputStickerSet) => void;
  onRequirePremium?: () => void;
  onNotify?: (msg: string) => void;
  onClose: () => void;
}

interface StickerSetInfo {
  id: string;
  accessHash: string;
  title: string;
  rawSet: Api.StickerSet;
  thumbUrl?: string;
}

interface PersistedStickerSetMeta {
  id: string;
  accessHash: string;
  title: string;
  shortName: string;
  count: number;
}

const STICKER_SETS_STORAGE_KEY = 'luna_sticker_sets_cache_v1';
const INITIAL_LAZY_PREFETCH_PACKS = 2;
const INITIAL_VISIBLE_TILES = 60;
const VISIBLE_TILES_STEP = 48;

const stickerUrlCache = new Map<string, string>();
let cachedStickerSets: StickerSetInfo[] = [];
let cachedAllStickersHash: bigInt.BigInteger = bigInt(0);
let cachedRecentStickers: Api.Document[] = [];
let cachedRecentStickersHash: bigInt.BigInteger = bigInt(0);
let cachedFeaturedStickers: Api.Document[] = [];
const cachedPackDocs = new Map<string, Api.Document[]>();
const inFlightPackFetches = new Map<string, Promise<Api.Document[]>>();

interface MoodFilterOption {
  id: string;
  label: string;
  query: string;
  emojis: string[];
  Icon: React.ComponentType<{className?: string}>;
}

const STICKER_MOOD_FILTERS: MoodFilterOption[] = [
  {id: 'love', label: 'Любовь', query: 'любовь', emojis: ['❤️', '❤', '♥', '😍', '🥰', '😘', '💖', '💕', '💗', '💓', '💞', '💘', '💋'], Icon: Heart},
  {id: 'like', label: 'Нравится', query: 'класс', emojis: ['👍', '👌', '👏', '🔥', '💯', '✅', '⭐', '✨', '💪', '😎'], Icon: ThumbsUp},
  {id: 'dislike', label: 'Не нравится', query: 'плохо', emojis: ['👎', '😒', '🙄', '😤', '😡', '🤬', '🤮', '🤢', '💩', '❌'], Icon: ThumbsDown},
  {id: 'party', label: 'Праздник', query: 'праздник', emojis: ['🎉', '🎊', '🥳', '🎈', '🎁', '🎂', '🍾', '🎆', '🎇', '🥂'], Icon: PartyPopper},
  {id: 'wave', label: 'Привет', query: 'привет', emojis: ['👋', '🤝', '🙏', '✌️', '✌', '🤞', '🫶', '🤗', '🙌'], Icon: Hand},
  {id: 'happy', label: 'Смех', query: 'смех', emojis: ['😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '😊', '😜', '🤪'], Icon: Smile},
  {id: 'sad', label: 'Грусть', query: 'грусть', emojis: ['😢', '😭', '😔', '😞', '😟', '🥺', '💔', '🙁', '☹️', '😩', '😫'], Icon: Frown},
];

const EMOJI_MOOD_FILTERS: MoodFilterOption[] = [
  {id: 'love', label: 'Любовь', query: 'любовь', emojis: ['❤️', '❤', '♥', '😍', '🥰', '😘', '💖', '💕'], Icon: Heart},
  {id: 'like', label: 'Нравится', query: 'класс', emojis: ['👍', '👌', '👏', '🔥', '💯', '😎'], Icon: ThumbsUp},
  {id: 'dislike', label: 'Не нравится', query: 'плохо', emojis: ['👎', '😒', '🙄', '😡', '🤬'], Icon: ThumbsDown},
  {id: 'party', label: 'Праздник', query: 'праздник', emojis: ['🎉', '🎊', '🥳', '🎈', '🎁', '🎂'], Icon: PartyPopper},
  {id: 'happy', label: 'Смех', query: 'смех', emojis: ['😀', '😃', '😄', '😂', '🤣', '😊'], Icon: Smile},
  {id: 'sad', label: 'Грусть', query: 'грусть', emojis: ['😢', '😭', '😔', '😞', '🥺', '💔'], Icon: Frown},
  {id: 'meh', label: 'Нейтрально', query: 'нейтрально', emojis: ['😐', '😑', '😶', '🤔', '🤨', '😬'], Icon: Meh},
];

function getStickerAlt(doc: Api.Document): string {
  if (!Array.isArray(doc.attributes)) return '';
  for (const attr of doc.attributes) {
    if (attr instanceof Api.DocumentAttributeSticker) return attr.alt || '';
    if (attr instanceof Api.DocumentAttributeCustomEmoji) return attr.alt || '';
  }
  return '';
}

function hydrateStickerSetsFromStorage(): void {
  if (typeof localStorage === 'undefined' || cachedStickerSets.length > 0) return;
  try {
    const raw = localStorage.getItem(STICKER_SETS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as PersistedStickerSetMeta[];
    if (!Array.isArray(parsed)) return;
    const restored: StickerSetInfo[] = [];
    for (const item of parsed) {
      if (!item?.id || !item?.accessHash) continue;
      try {
        const rawSet = new Api.StickerSet({
          id: bigInt(item.id),
          accessHash: bigInt(item.accessHash),
          title: item.title || '',
          shortName: item.shortName || '',
          count: Number(item.count) || 0,
          hash: 0,
        });
        restored.push({
          id: item.id,
          accessHash: item.accessHash,
          title: item.title || '',
          rawSet,
        });
      } catch {
        // skip malformed entry
      }
    }
    if (restored.length > 0) {
      cachedStickerSets = restored;
    }
  } catch {
    // ignore storage errors
  }
}

function persistStickerSetsToStorage(list: StickerSetInfo[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const payload: PersistedStickerSetMeta[] = list.slice(0, 80).map((s) => ({
      id: s.id,
      accessHash: s.accessHash,
      title: s.title,
      shortName: s.rawSet.shortName || '',
      count: s.rawSet.count || 0,
    }));
    localStorage.setItem(STICKER_SETS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore quota errors
  }
}

if (typeof window !== 'undefined') {
  hydrateStickerSetsFromStorage();
}

export function clearStickerPickerCache(): void {
  stickerUrlCache.clear();
  cachedStickerSets = [];
  cachedAllStickersHash = bigInt(0);
  cachedRecentStickers = [];
  cachedRecentStickersHash = bigInt(0);
  cachedFeaturedStickers = [];
  cachedPackDocs.clear();
  inFlightPackFetches.clear();
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(STICKER_SETS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  clearStickerAnimationRamCache();
}

/**
 * Fetches sticker pack documents once with in-flight deduplication and caches them in RAM.
 */
async function fetchStickerPackDocsCached(
  client: TelegramClient,
  setInfo: StickerSetInfo,
  forceRefresh = false
): Promise<Api.Document[]> {
  if (!forceRefresh) {
    const cached = cachedPackDocs.get(setInfo.id);
    if (cached) return cached;
  }

  const inflight = inFlightPackFetches.get(setInfo.id);
  if (inflight) return inflight;

  const task = (async (): Promise<Api.Document[]> => {
    try {
      const res = await client.invoke(
        new Api.messages.GetStickerSet({
          stickerset: new Api.InputStickerSetID({
            id: setInfo.rawSet.id,
            accessHash: setInfo.rawSet.accessHash,
          }),
          hash: 0,
        })
      );
      if (res instanceof Api.messages.StickerSet) {
        const docs = res.documents.filter(
          (d): d is Api.Document => d instanceof Api.Document
        );
        cachedPackDocs.set(setInfo.id, docs);
        return docs;
      }
      return cachedPackDocs.get(setInfo.id) ?? [];
    } catch {
      return cachedPackDocs.get(setInfo.id) ?? [];
    } finally {
      inFlightPackFetches.delete(setInfo.id);
    }
  })();

  inFlightPackFetches.set(setInfo.id, task);
  return task;
}

interface StickerGridTileProps {
  doc: Api.Document;
  client: TelegramClient;
  isFaved: boolean;
  busy: boolean;
  onSelect: (doc: Api.Document) => void;
  onUnfave: (doc: Api.Document) => void;
}

/**
 * Equivalent to `StickerEmojiCell`:
 * 1. Renders an instant 0ms vector contour (`PhotoPathSize`) / stripped JPEG (`PhotoStrippedSize`) placeholder.
 * 2. Defers network work until the tile enters (or nears) the viewport via `IntersectionObserver`.
 * 3. Loads a lightweight ~90px thumbnail (2–4 KB) with `PRIORITY_HIGH` instead of the full 512px `.webp`.
 */
const StickerGridTile: React.FC<StickerGridTileProps> = React.memo(
  ({doc, client, isFaved, busy, onSelect, onUnfave}) => {
    const id = doc.id.toString();
    const isAnimated = isAnimatedStickerDocument(doc);
    const isVideo = doc.mimeType === 'video/webm';
    const tileRef = useRef<HTMLDivElement | null>(null);

    const [inView, setInView] = useState(false);
    const [previewUrl, setPreviewUrl] = useState<string | null>(() => {
      return stickerUrlCache.get(id) ?? getCachedStickerPreview(id)?.url ?? null;
    });

    const embeddedThumb = useMemo(() => extractStickerThumbDataUrl(doc), [doc]);

    useEffect(() => {
      const hit = stickerUrlCache.get(id) ?? getCachedStickerPreview(id)?.url ?? null;
      setPreviewUrl(hit);
    }, [id]);

    useEffect(() => {
      if (isAnimated || previewUrl) {
        setInView(true);
        return;
      }
      const el = tileRef.current;
      if (!el || typeof IntersectionObserver === 'undefined') {
        setInView(true);
        return;
      }
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setInView(true);
            obs.disconnect();
          }
        },
        {rootMargin: '140px'}
      );
      obs.observe(el);
      return () => obs.disconnect();
    }, [isAnimated, previewUrl, id]);

    useEffect(() => {
      if (isAnimated || previewUrl || !inView) return;
      let cancelled = false;
      void downloadStickerDocPreview(client, doc, 'normal', false).then((entry) => {
        if (!entry || cancelled) return;
        if (!stickerUrlCache.has(id)) {
          stickerUrlCache.set(id, entry.url);
        }
        setPreviewUrl(entry.url);
      });
      return () => {
        cancelled = true;
      };
    }, [isAnimated, previewUrl, inView, client, doc, id]);

    const displaySrc = previewUrl || embeddedThumb;

    return (
      <div
        ref={tileRef}
        style={{contain: 'layout paint style'}}
        className="relative aspect-square"
      >
        <button
          type="button"
          onClick={() => onSelect(doc)}
          className="tap-bounce flex h-full w-full items-center justify-center rounded-xl p-0.5 transition hover:bg-white/[0.06] cursor-pointer"
        >
          {isAnimated ? (
            <AnimatedStickerView
              document={doc}
              fallbackUrl={previewUrl ?? embeddedThumb}
              size={64}
              client={client}
              priority="normal"
              quality="preview"
              alt="sticker"
              className="h-full w-full pointer-events-none"
            />
          ) : displaySrc ? (
            previewUrl && isVideo ? (
              <video
                src={previewUrl}
                autoPlay
                loop
                muted
                playsInline
                className="h-full w-full object-contain pointer-events-none"
              />
            ) : (
              <img
                src={displaySrc}
                alt="sticker"
                decoding="async"
                draggable={false}
                className={`h-full w-full object-contain pointer-events-none transition-opacity duration-150 ${
                  previewUrl ? 'opacity-100' : 'opacity-70'
                }`}
              />
            )
          ) : (
            <div className="h-10 w-10 rounded-lg bg-white/[0.05]" />
          )}
        </button>

        {isFaved && (
          <button
            type="button"
            disabled={busy}
            onClick={(e) => {
              e.stopPropagation();
              onUnfave(doc);
            }}
            title="Убрать из избранного"
            aria-label="Убрать из избранного"
            className="tap-bounce absolute right-0 top-0 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-amber-400 ring-1 ring-white/20 backdrop-blur-sm transition hover:bg-black/90 active:scale-90 disabled:opacity-60 cursor-pointer"
          >
            {busy ? (
              <Loader2 className="h-2.5 w-2.5 animate-spin text-amber-300" />
            ) : (
              <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
            )}
          </button>
        )}
      </div>
    );
  }
);

StickerGridTile.displayName = 'StickerGridTile';

const GifSavedTile: React.FC<{
  client: TelegramClient;
  doc: Api.Document;
  onSelect: (doc: Api.Document) => void;
  onRemove: (doc: Api.Document) => void;
  removing: boolean;
}> = React.memo(({client, doc, onSelect, onRemove, removing}) => {
  const docId = doc.id.toString();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(false);
  const [url, setUrl] = useState<string | null>(() => getCachedGifUrl(docId));
  const [failed, setFailed] = useState(false);
  const [thumbFallback] = useState<string | null>(() => extractStickerThumbDataUrl(doc));
  const isImageGif = doc.mimeType === 'image/gif';

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
        }
      },
      {rootMargin: '80px'}
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!inView || url || failed) return;
    let cancelled = false;
    void downloadGifPreviewUrl(client, doc).then((loaded) => {
      if (cancelled) return;
      if (loaded) setUrl(loaded);
      else setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [inView, url, failed, client, doc]);

  return (
    <div
      ref={rootRef}
      className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.04]"
    >
      <button
        type="button"
        onClick={() => {
          hapticSelection();
          onSelect(doc);
        }}
        className="flex h-full w-full items-center justify-center cursor-pointer"
      >
        {url && !failed ? (
          isImageGif ? (
            <img
              src={url}
              alt="GIF"
              loading="lazy"
              decoding="async"
              onError={() => setFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <video
              src={url}
              autoPlay
              loop
              muted
              playsInline
              preload="metadata"
              onError={() => setFailed(true)}
              className="h-full w-full object-cover"
            />
          )
        ) : thumbFallback ? (
          <img
            src={thumbFallback}
            alt="GIF"
            className="h-full w-full object-cover opacity-80"
          />
        ) : (
          <span className="text-[11px] font-bold tracking-wider text-white/35">GIF</span>
        )}
      </button>
      <button
        type="button"
        disabled={removing}
        onClick={(e) => {
          e.stopPropagation();
          hapticImpactLight();
          onRemove(doc);
        }}
        title="Удалить из GIF"
        aria-label="Удалить из GIF"
        className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-white/80 backdrop-blur-sm transition hover:bg-rose-500/80 hover:text-white disabled:opacity-50 cursor-pointer"
      >
        {removing ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <Trash2 className="h-3 w-3" />
        )}
      </button>
    </div>
  );
});

GifSavedTile.displayName = 'GifSavedTile';

const GifInlineResultTile: React.FC<{
  item: InlineBotResultItem;
  onSelect: (item: InlineBotResultItem) => void;
}> = React.memo(({item, onSelect}) => {
  const [url, setUrl] = useState<string | null>(() => getCachedInlineThumbUrl(item) ?? null);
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
      if (!cancelled) setUrl(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [item]);

  return (
    <button
      type="button"
      onClick={() => {
        hapticSelection();
        onSelect(item);
      }}
      className="tap-bounce relative aspect-[4/3] overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.05] cursor-pointer"
    >
      {url && !failed ? (
        <img
          src={url}
          alt={item.title || 'GIF'}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-[11px] font-bold tracking-wider text-white/40">
          GIF
        </div>
      )}
      <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/60 px-1 py-0.5 text-[9px] font-bold leading-none text-white/90">
        GIF
      </span>
    </button>
  );
});

GifInlineResultTile.displayName = 'GifInlineResultTile';

const StickerPackIconTab: React.FC<{
  setInfo: StickerSetInfo;
  isActive: boolean;
  onSelect: (setInfo: StickerSetInfo) => void;
  onLongPressPack: (setInfo: StickerSetInfo) => void;
}> = React.memo(({setInfo, isActive, onSelect, onLongPressPack}) => {
  const longPress = useLongPress(() => onLongPressPack(setInfo), {
    delayMs: 380,
    moveThresholdPx: 14,
  });

  return (
    <button
      type="button"
      {...longPress.handlers}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        hapticImpactLight();
        onLongPressPack(setInfo);
      }}
      onClick={(e) => {
        if (longPress.consumeLongPress()) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        onSelect(setInfo);
      }}
      title={setInfo.title}
      className={`tap-bounce touch-no-callout flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors select-none cursor-pointer ${
        isActive ? 'bg-white/[0.14]' : 'hover:bg-white/[0.08]'
      }`}
    >
      {setInfo.thumbUrl ? (
        <img
          src={setInfo.thumbUrl}
          alt={setInfo.title}
          decoding="async"
          draggable={false}
          className="pointer-events-none h-[26px] w-[26px] object-contain"
        />
      ) : (
        <span className="pointer-events-none text-[11px] font-semibold text-white/75">
          {setInfo.title.slice(0, 1)}
        </span>
      )}
    </button>
  );
});

StickerPackIconTab.displayName = 'StickerPackIconTab';

const StickerPackManageRow: React.FC<{
  setInfo: StickerSetInfo;
  actionsOpen: boolean;
  onSelect: (setInfo: StickerSetInfo) => void;
  onLongPressPack: (setInfo: StickerSetInfo) => void;
  onRequestDelete: (setInfo: StickerSetInfo) => void;
}> = React.memo(({setInfo, actionsOpen, onSelect, onLongPressPack, onRequestDelete}) => {
  const longPress = useLongPress(() => onLongPressPack(setInfo), {
    delayMs: 380,
    moveThresholdPx: 16,
  });

  return (
    <div
      className={`touch-no-callout flex w-full items-center gap-2 rounded-2xl px-3 py-2 transition-colors select-none ${
        actionsOpen
          ? 'border border-red-400/35 bg-white/[0.09]'
          : 'border border-transparent bg-white/[0.04] hover:bg-white/[0.08]'
      }`}
    >
      <button
        type="button"
        {...longPress.handlers}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          hapticImpactLight();
          onLongPressPack(setInfo);
        }}
        onClick={(e) => {
          if (longPress.consumeLongPress()) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          if (actionsOpen) {
            onRequestDelete(setInfo);
            return;
          }
          onSelect(setInfo);
        }}
        className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.06]">
          {setInfo.thumbUrl ? (
            <img
              src={setInfo.thumbUrl}
              alt={setInfo.title}
              draggable={false}
              className="pointer-events-none h-7 w-7 object-contain"
            />
          ) : (
            <Plus className="h-4 w-4 text-white/45" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-medium text-white">
            {setInfo.title}
          </div>
          <div className="text-[11.5px] text-white/45">
            {setInfo.rawSet.count || 0} стикеров
          </div>
        </div>
      </button>

      {actionsOpen && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            hapticSelection();
            onRequestDelete(setInfo);
          }}
          className="tap-bounce flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-red-400/40 bg-red-500/20 px-3 text-[12px] font-semibold text-red-200 hover:bg-red-500/30 cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Удалить</span>
        </button>
      )}
    </div>
  );
});

StickerPackManageRow.displayName = 'StickerPackManageRow';

export const StickerPicker: React.FC<StickerPickerProps> = ({
  client,
  chatId,
  isPremium = false,
  isSavedChat = false,
  onSelectSticker,
  onSendInlineResult,
  onSelectCustomEmoji,
  onSelectStandardEmoji,
  onBackspace,
  onOpenEmojiPack,
  onRequirePremium,
  onNotify,
  onClose,
}) => {
  const [mode, setMode] = useState<'emoji' | 'stickers' | 'gif'>('stickers');
  const [savedGifs, setSavedGifs] = useState<Api.Document[]>(() => getCachedSavedGifs());
  const [loadingGifs, setLoadingGifs] = useState(false);
  const [gifRemoveBusyId, setGifRemoveBusyId] = useState<string | null>(null);
  const [gifQuery, setGifQuery] = useState('');
  const [gifSearchResults, setGifSearchResults] = useState<InlineBotResultItem[]>([]);
  const [gifSearchBot, setGifSearchBot] = useState<InlineBotEntity | null>(null);
  const [gifSearchQueryId, setGifSearchQueryId] = useState<string>('');
  const [searchingGifs, setSearchingGifs] = useState(false);
  const [emojiSubMode, setEmojiSubMode] = useState<'premium' | 'standard'>(
    onSelectCustomEmoji ? 'premium' : 'standard'
  );
  const hasEmojiTab = Boolean(onSelectCustomEmoji || onSelectStandardEmoji);
  const [stickerSearch, setStickerSearch] = useState('');
  const [stickerMood, setStickerMood] = useState<string | null>(null);
  const [remoteStickerResults, setRemoteStickerResults] = useState<Api.Document[]>([]);
  const [searchingStickers, setSearchingStickers] = useState(false);
  const [packDocsVersion, setPackDocsVersion] = useState(0);
  const [packActionTarget, setPackActionTarget] = useState<StickerSetInfo | null>(null);
  const [packDeleteConfirm, setPackDeleteConfirm] = useState<StickerSetInfo | null>(null);
  const [deletingPackId, setDeletingPackId] = useState<string | null>(null);
  const [emojiSearch, setEmojiSearch] = useState('');
  const [emojiMood, setEmojiMood] = useState<string | null>(null);
  const [featuredStickers, setFeaturedStickers] = useState<Api.Document[]>(
    () => cachedFeaturedStickers
  );
  const [hidePopularStickers, setHidePopularStickers] = useState(false);
  const [hidePopularEmojis, setHidePopularEmojis] = useState(false);
  const [hideRecentEmojis, setHideRecentEmojis] = useState(false);
  const [recentStandardEmojis, setRecentStandardEmojis] = useState<string[]>(() =>
    loadRecentEmojis()
  );

  // Stickers state — initialize instantaneously from RAM / localStorage cache (0ms open)
  const [sets, setSets] = useState<StickerSetInfo[]>(() => cachedStickerSets);
  const [activeTab, setActiveTab] = useState<string>('recent');
  const [favedStickers, setFavedStickers] = useState<Api.Document[]>(() =>
    getCachedFavedStickers()
  );
  const [faveBusyId, setFaveBusyId] = useState<string | null>(null);
  const [recentStickers, setRecentStickers] = useState<Api.Document[]>(
    () => cachedRecentStickers
  );
  const [currentStickers, setCurrentStickers] = useState<Api.Document[]>(
    () => cachedRecentStickers
  );
  const [loadingSets, setLoadingSets] = useState<boolean>(
    () => cachedStickerSets.length === 0
  );
  const [loadingStickers, setLoadingStickers] = useState<boolean>(false);

  // Custom emoji state — initialize instantaneously from cache (0ms open)
  const [emojiPacks, setEmojiPacks] = useState<EmojiPackSummary[]>(() =>
    getCachedInstalledEmojiPacks()
  );
  const [featuredEmojiPacks, setFeaturedEmojiPacks] = useState<EmojiPackSummary[]>(
    () => getCachedFeaturedEmojiPacks()
  );
  const [activeEmojiTab, setActiveEmojiTab] = useState<string>(() => {
    const installed = getCachedInstalledEmojiPacks();
    return installed.length > 0 ? installed[0].id : '__browse__';
  });
  const [currentEmojis, setCurrentEmojis] = useState<Api.Document[]>(() => {
    const installed = getCachedInstalledEmojiPacks();
    if (installed.length === 0) return [];
    return getCachedEmojiPackDocs(installed[0].id) ?? [];
  });
  const [loadingEmojiPacks, setLoadingEmojiPacks] = useState<boolean>(
    () =>
      getCachedInstalledEmojiPacks().length === 0 &&
      getCachedFeaturedEmojiPacks().length === 0
  );
  const [loadingEmojis, setLoadingEmojis] = useState<boolean>(false);
  const [installingPackId, setInstallingPackId] = useState<string | null>(null);
  const [visibleStickerCount, setVisibleStickerCount] = useState<number>(INITIAL_VISIBLE_TILES);
  const [visibleEmojiCount, setVisibleEmojiCount] = useState<number>(INITIAL_VISIBLE_TILES);

  const emojiPackReqRef = useRef(0);
  const stickerTabReqRef = useRef(0);
  const prefetchedInitialRef = useRef(false);
  const stickerScrollRef = useRef<HTMLDivElement | null>(null);
  const stickerSentinelRef = useRef<HTMLDivElement | null>(null);
  const emojiScrollRef = useRef<HTMLDivElement | null>(null);
  const emojiSentinelRef = useRef<HTMLDivElement | null>(null);
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;

  // Reset progressive render window when switching sticker or emoji packs
  useEffect(() => {
    setVisibleStickerCount(INITIAL_VISIBLE_TILES);
    if (stickerScrollRef.current) {
      stickerScrollRef.current.scrollTop = 0;
    }
  }, [activeTab]);

  useEffect(() => {
    setVisibleEmojiCount(INITIAL_VISIBLE_TILES);
    if (emojiScrollRef.current) {
      emojiScrollRef.current.scrollTop = 0;
    }
  }, [activeEmojiTab]);

  useEffect(() => {
    if (mode !== 'emoji' || emojiSubMode !== 'premium' || activeEmojiTab === '__browse__' || loadingEmojis) {
      return;
    }
    const total = currentEmojis.length;
    if (visibleEmojiCount >= total) return;
    const sentinel = emojiSentinelRef.current;
    const root = emojiScrollRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') {
      setVisibleEmojiCount(total);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleEmojiCount((prev) => Math.min(total, prev + VISIBLE_TILES_STEP));
        }
      },
      {root, rootMargin: '260px'}
    );
    obs.observe(sentinel);
    return () => obs.disconnect();
  }, [mode, emojiSubMode, activeEmojiTab, loadingEmojis, currentEmojis.length, visibleEmojiCount]);

  // Subscribe to favorite stickers updates from modals/actions
  useEffect(() => {
    setFavedStickers(getCachedFavedStickers());
    return subscribeFavedStickersChanged((docs) => {
      setFavedStickers(docs);
    });
  }, []);

  // Load lightweight thumb icon for a single sticker set tab without flooding the socket
  const loadPackTabThumb = useCallback(
    async (setInfo: StickerSetInfo, docs?: Api.Document[]) => {
      if (setInfo.thumbUrl) return;
      const list = docs ?? (await fetchStickerPackDocsCached(client, setInfo));
      const firstDoc = list[0];
      if (!firstDoc) return;
      const firstId = firstDoc.id.toString();
      const cachedUrl = stickerUrlCache.get(firstId) ?? getCachedStickerPreview(firstId)?.url;
      if (cachedUrl) {
        setSets((prev) => {
          const next = prev.map((s) =>
            s.id === setInfo.id && !s.thumbUrl ? {...s, thumbUrl: cachedUrl} : s
          );
          cachedStickerSets = next;
          return next;
        });
        return;
      }
      const embedded = extractStickerThumbDataUrl(firstDoc);
      if (embedded) {
        setSets((prev) => {
          const next = prev.map((s) =>
            s.id === setInfo.id && !s.thumbUrl ? {...s, thumbUrl: embedded} : s
          );
          cachedStickerSets = next;
          return next;
        });
      }
      const entry = await downloadStickerDocPreview(client, firstDoc, 'normal', false);
      if (entry) {
        stickerUrlCache.set(firstId, entry.url);
        setSets((prev) => {
          const next = prev.map((s) =>
            s.id === setInfo.id ? {...s, thumbUrl: entry.url} : s
          );
          cachedStickerSets = next;
          return next;
        });
      }
    },
    [client]
  );

  // Show cached sets/recent/faved immediately, then silently sync in background with hash
  useEffect(() => {
    let cancelled = false;

    const syncInitial = async (forceRefresh = false) => {
      if (cachedStickerSets.length === 0) {
        setLoadingSets(true);
      }

      // Trigger all 3 lightweight metadata calls in parallel
      const allStickersPromise = client.invoke(
        new Api.messages.GetAllStickers({
          hash: !forceRefresh && cachedStickerSets.length > 0 ? cachedAllStickersHash : bigInt(0),
        })
      );
      const recentPromise = client.invoke(
        new Api.messages.GetRecentStickers({
          hash: !forceRefresh && cachedRecentStickers.length > 0 ? cachedRecentStickersHash : bigInt(0),
        })
      );
      const favedPromise = fetchFavedStickers(client, forceRefresh).catch(() =>
        getCachedFavedStickers()
      );

      // Update each section independently as soon as it arrives instead of blocking on all 3
      recentPromise
        .then((recentRes) => {
          if (cancelled) return;
          if (recentRes instanceof Api.messages.RecentStickers) {
            cachedRecentStickersHash = recentRes.hash ?? bigInt(0);
            const docs = recentRes.stickers.filter(
              (s): s is Api.Document => s instanceof Api.Document
            );
            cachedRecentStickers = docs;
            setRecentStickers(docs);
            if (activeTabRef.current === 'recent') {
              setCurrentStickers(docs);
            }
          }
        })
        .catch(() => {
          // keep cached recent stickers
        });

      favedPromise.then((favedDocs) => {
        if (!cancelled) {
          setFavedStickers(favedDocs);
        }
      });

      try {
        const allStickersRes = await allStickersPromise;
        if (cancelled) return;

        if (allStickersRes instanceof Api.messages.AllStickers) {
          cachedAllStickersHash = allStickersRes.hash ?? bigInt(0);
          const thumbById = new Map<string, string>();
          for (const prev of cachedStickerSets) {
            if (prev.thumbUrl) thumbById.set(prev.id, prev.thumbUrl);
          }
          const mappedSets: StickerSetInfo[] = allStickersRes.sets.map((s) => {
            const id = s.id.toString();
            return {
              id,
              accessHash: s.accessHash.toString(),
              title: s.title,
              rawSet: s,
              thumbUrl: thumbById.get(id),
            };
          });
          cachedStickerSets = mappedSets;
          setSets(mappedSets);
          persistStickerSetsToStorage(mappedSets);

          // Lazy prefetch ONLY the first 2 visible packs — never storm 50+ GetStickerSet calls
          if (!prefetchedInitialRef.current) {
            prefetchedInitialRef.current = true;
            const initialSlice = mappedSets.slice(0, INITIAL_LAZY_PREFETCH_PACKS);
            for (const pack of initialSlice) {
              void fetchStickerPackDocsCached(client, pack).then((docs) => {
                if (!cancelled && docs.length > 0) {
                  void loadPackTabThumb(pack, docs);
                }
              });
            }
          }
        } else if (cachedStickerSets.length > 0 && !prefetchedInitialRef.current) {
          // NotModified — still make sure first 2 packs have cached thumbs/docs
          prefetchedInitialRef.current = true;
          for (const pack of cachedStickerSets.slice(0, INITIAL_LAZY_PREFETCH_PACKS)) {
            if (!pack.thumbUrl) {
              void loadPackTabThumb(pack);
            }
          }
        }
      } catch {
        // Keep cached sticker sets on transient network errors
      } finally {
        if (!cancelled) setLoadingSets(false);
      }
    };

    void syncInitial(false);
    const unsubscribe = subscribeStickerSetsChanged(() => {
      if (!cancelled) {
        prefetchedInitialRef.current = false;
        void syncInitial(true);
      }
    });
    if (cachedFeaturedStickers.length === 0) {
      void client
        .invoke(new Api.messages.GetFeaturedStickers({hash: bigInt(0)}))
        .then((res) => {
          if (cancelled) return;
          if (res instanceof Api.messages.FeaturedStickers) {
            const covers: Api.Document[] = [];
            for (const s of res.sets) {
              if (s instanceof Api.StickerSetCovered && s.cover instanceof Api.Document) {
                covers.push(s.cover);
              } else if (s instanceof Api.StickerSetMultiCovered && Array.isArray(s.covers)) {
                for (const c of s.covers) {
                  if (c instanceof Api.Document) covers.push(c);
                }
              } else if (s instanceof Api.StickerSetFullCovered && Array.isArray(s.documents)) {
                for (const c of s.documents.slice(0, 2)) {
                  if (c instanceof Api.Document) covers.push(c);
                }
              }
              if (covers.length >= 20) break;
            }
            if (covers.length > 0) {
              cachedFeaturedStickers = covers;
              setFeaturedStickers(covers);
            }
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [client, loadPackTabThumb]);

  const loadEmojiDocsForPack = useCallback(
    async (pack: EmojiPackSummary) => {
      const reqId = ++emojiPackReqRef.current;
      setActiveEmojiTab(pack.id);

      // Show cached emoji docs immediately with zero spinner
      const cachedDocs = getCachedEmojiPackDocs(pack.id);
      if (cachedDocs) {
        setCurrentEmojis(cachedDocs);
        setLoadingEmojis(false);
        return;
      }

      setLoadingEmojis(true);
      try {
        const res = await client.invoke(
          new Api.messages.GetStickerSet({
            stickerset: pack.inputStickerSet,
            hash: 0,
          })
        );
        if (reqId !== emojiPackReqRef.current) return;
        if (res instanceof Api.messages.StickerSet) {
          const docs = res.documents.filter(
            (d): d is Api.Document => d instanceof Api.Document
          );
          for (const d of docs) registerCustomEmojiDocument(d);
          setCachedEmojiPackDocs(pack.id, docs);
          setCurrentEmojis(docs);
        } else {
          setCurrentEmojis([]);
        }
      } catch {
        if (reqId === emojiPackReqRef.current) {
          setCurrentEmojis([]);
        }
      } finally {
        if (reqId === emojiPackReqRef.current) {
          setLoadingEmojis(false);
        }
      }
    },
    [client]
  );

  // Load installed & featured custom emoji packs (cached instantly, silently refreshed in background)
  useEffect(() => {
    if (!onSelectCustomEmoji) return;
    let cancelled = false;

    const loadEmojiCatalog = async (keepSelection = false, forceRefresh = false) => {
      const hasCached =
        getCachedInstalledEmojiPacks().length > 0 ||
        getCachedFeaturedEmojiPacks().length > 0;
      if (!hasCached) {
        setLoadingEmojiPacks(true);
      }
      try {
        const [installed, featured] = await Promise.all([
          fetchInstalledEmojiPacks(client, forceRefresh),
          fetchFeaturedEmojiPacks(client, forceRefresh),
        ]);
        if (cancelled) return;
        setEmojiPacks(installed);
        setFeaturedEmojiPacks(featured);
        if (!keepSelection) {
          if (installed.length > 0) {
            void loadEmojiDocsForPack(installed[0]);
          } else {
            setActiveEmojiTab('__browse__');
          }
        }
      } finally {
        if (!cancelled) setLoadingEmojiPacks(false);
      }
    };

    void loadEmojiCatalog(false, false);
    const unsubscribe = subscribeStickerSetsChanged(() => {
      if (!cancelled) {
        void loadEmojiCatalog(true, true);
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [client, onSelectCustomEmoji, loadEmojiDocsForPack]);

  const handleSelectSet = useCallback(
    async (setInfo: StickerSetInfo) => {
      const reqId = ++stickerTabReqRef.current;
      setActiveTab(setInfo.id);

      // Instant hit from RAM cache with zero spinner
      const cachedDocs = cachedPackDocs.get(setInfo.id);
      if (cachedDocs) {
        setCurrentStickers(cachedDocs);
        setLoadingStickers(false);
        if (!setInfo.thumbUrl && cachedDocs[0]) {
          void loadPackTabThumb(setInfo, cachedDocs);
        }
        return;
      }

      setLoadingStickers(true);
      try {
        const docs = await fetchStickerPackDocsCached(client, setInfo);
        if (reqId !== stickerTabReqRef.current) return;
        setCurrentStickers(docs);
        if (docs[0] && !setInfo.thumbUrl) {
          void loadPackTabThumb(setInfo, docs);
        }
      } finally {
        if (reqId === stickerTabReqRef.current) {
          setLoadingStickers(false);
        }
      }
    },
    [client, loadPackTabThumb]
  );

  const handleSelectRecent = useCallback(() => {
    stickerTabReqRef.current += 1;
    setActiveTab('recent');
    setLoadingStickers(false);
    setCurrentStickers(recentStickers);
  }, [recentStickers]);

  const handleSelectFaved = useCallback(() => {
    stickerTabReqRef.current += 1;
    setActiveTab('faved');
    setStickerSearch('');
    setStickerMood(null);
    setPackActionTarget(null);
    setLoadingStickers(false);
  }, []);

  const handleOpenPackActions = useCallback((setInfo: StickerSetInfo) => {
    setPackActionTarget(setInfo);
  }, []);

  const handleConfirmDeletePack = useCallback(async () => {
    const target = packDeleteConfirm;
    if (!target || deletingPackId) return;
    setDeletingPackId(target.id);
    try {
      await uninstallStickerPack(
        client,
        new Api.InputStickerSetID({
          id: target.rawSet.id,
          accessHash: target.rawSet.accessHash,
        })
      );
      cachedPackDocs.delete(target.id);
      setSets((prev) => {
        const next = prev.filter((s) => s.id !== target.id);
        cachedStickerSets = next;
        persistStickerSetsToStorage(next);
        return next;
      });
      if (activeTabRef.current === target.id) {
        setActiveTab('recent');
        setCurrentStickers(recentStickers);
      }
      setPackDeleteConfirm(null);
      setPackActionTarget(null);
      setPackDocsVersion((v) => v + 1);
      onNotify?.(`Стикерпак «${target.title}» удалён`);
    } catch {
      onNotify?.('Не удалось удалить стикерпак');
    } finally {
      setDeletingPackId(null);
    }
  }, [packDeleteConfirm, deletingPackId, client, recentStickers, onNotify]);

  useEffect(() => {
    if (!packActionTarget && !packDeleteConfirm) return;
    return pushBackHandler(() => {
      if (packDeleteConfirm) {
        if (!deletingPackId) setPackDeleteConfirm(null);
        return true;
      }
      if (packActionTarget) {
        setPackActionTarget(null);
        return true;
      }
      return false;
    });
  }, [packActionTarget, packDeleteConfirm, deletingPackId]);

  const handleUnfaveSticker = useCallback(
    async (doc: Api.Document) => {
      const docId = doc.id.toString();
      if (faveBusyId === docId) return;
      hapticSelection();
      setFaveBusyId(docId);
      try {
        await toggleFaveSticker(client, doc, true);
        onNotify?.('Стикер убран из избранного');
      } catch {
        onNotify?.('Не удалось убрать стикер из избранного');
      } finally {
        setFaveBusyId((cur) => (cur === docId ? null : cur));
      }
    },
    [client, faveBusyId, onNotify]
  );

  const handleTapEmoji = (doc: Api.Document) => {
    const id = doc.id.toString();
    let alt = '✨';
    let isFree = false;
    if (Array.isArray(doc.attributes)) {
      for (const attr of doc.attributes) {
        if (attr instanceof Api.DocumentAttributeCustomEmoji) {
          if (attr.alt) alt = attr.alt;
          isFree = Boolean(attr.free);
          break;
        }
      }
    }
    const locked = !isPremium && !isSavedChat && !isFree;
    if (locked) {
      hapticImpactLight();
      onRequirePremium?.();
      return;
    }
    hapticSelection();
    onSelectCustomEmoji?.({documentId: id, alt, isFree});
  };

  const handleInstallFeatured = async (pack: EmojiPackSummary) => {
    if (installingPackId) return;
    hapticSelection();
    setInstallingPackId(pack.id);
    try {
      await installStickerPack(client, pack.inputStickerSet);
      setFeaturedEmojiPacks((prev) =>
        prev.map((p) => (p.id === pack.id ? {...p, installed: true} : p))
      );
      onNotify?.(`Набор «${pack.title}» добавлен`);
    } catch {
      onNotify?.('Не удалось добавить набор эмодзи');
    } finally {
      setInstallingPackId(null);
    }
  };

  const installedIds = useMemo(() => new Set(emojiPacks.map((p) => p.id)), [emojiPacks]);
  const visibleFaved = useMemo(
    () => favedStickers.slice(0, MAX_FAVED_STICKERS_DISPLAY),
    [favedStickers]
  );
  const favedIdSet = useMemo(
    () => new Set(favedStickers.map((d) => d.id.toString())),
    [favedStickers]
  );
  const visibleFavedIdSet = useMemo(
    () => new Set(visibleFaved.map((d) => d.id.toString())),
    [visibleFaved]
  );
  const dedupedRecentStickers = useMemo(
    () =>
      activeTab === 'recent'
        ? recentStickers.filter((d) => !visibleFavedIdSet.has(d.id.toString()))
        : currentStickers,
    [activeTab, recentStickers, visibleFavedIdSet, currentStickers]
  );

  useEffect(() => {
    if (mode !== 'stickers' || activeTab === 'faved' || loadingStickers) return;
    const total =
      activeTab === 'recent'
        ? dedupedRecentStickers.length
        : currentStickers.length;
    if (visibleStickerCount >= total) return;
    const sentinel = stickerSentinelRef.current;
    const root = stickerScrollRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') {
      setVisibleStickerCount(total);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleStickerCount((prev) => Math.min(total, prev + VISIBLE_TILES_STEP));
        }
      },
      {root, rootMargin: '260px'}
    );
    obs.observe(sentinel);
    return () => obs.disconnect();
  }, [mode, activeTab, loadingStickers, dedupedRecentStickers.length, currentStickers.length, visibleStickerCount]);

  const renderTile = (doc: Api.Document) => {
    const id = doc.id.toString();
    return (
      <StickerGridTile
        key={id}
        doc={doc}
        client={client}
        isFaved={favedIdSet.has(id)}
        busy={faveBusyId === id}
        onSelect={onSelectSticker}
        onUnfave={(target) => void handleUnfaveSticker(target)}
      />
    );
  };

  useEffect(() => {
    return subscribeSavedGifsChanged((docs) => {
      setSavedGifs(docs);
    });
  }, []);

  useEffect(() => {
    if (mode !== 'gif') return;
    let cancelled = false;
    setLoadingGifs(getCachedSavedGifs().length === 0);
    void fetchSavedGifs(client)
      .then((docs) => {
        if (!cancelled) setSavedGifs(docs);
      })
      .finally(() => {
        if (!cancelled) setLoadingGifs(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, client]);

  useEffect(() => {
    if (mode !== 'gif') return;
    const trimmed = gifQuery.trim();
    if (!trimmed) {
      setGifSearchResults([]);
      setGifSearchQueryId('');
      setSearchingGifs(false);
      return;
    }
    let cancelled = false;
    setSearchingGifs(true);
    const timer = window.setTimeout(() => {
      void searchGifsViaInlineBot(trimmed, chatId)
        .then(({bot, response, results}) => {
          if (cancelled) return;
          setGifSearchBot(bot);
          setGifSearchQueryId(response?.queryId ?? '');
          setGifSearchResults(results);
        })
        .catch(() => {
          if (cancelled) return;
          setGifSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingGifs(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mode, gifQuery, chatId]);

  const handleRemoveSavedGif = useCallback(
    async (doc: Api.Document) => {
      const id = doc.id.toString();
      if (gifRemoveBusyId === id) return;
      setGifRemoveBusyId(id);
      try {
        await saveGifToCollection(client, doc, true);
        onNotify?.('GIF удалена из сохранённых');
      } catch {
        onNotify?.('Не удалось удалить GIF');
      } finally {
        setGifRemoveBusyId(null);
      }
    },
    [client, gifRemoveBusyId, onNotify]
  );

  const handleSelectInlineGif = useCallback(
    (item: InlineBotResultItem) => {
      if (!onSendInlineResult || !chatId || !gifSearchBot || !gifSearchQueryId) {
        onNotify?.('Не удалось отправить GIF');
        return;
      }
      onSendInlineResult(chatId, gifSearchQueryId, item, gifSearchBot);
      onClose();
    },
    [onSendInlineResult, chatId, gifSearchBot, gifSearchQueryId, onNotify, onClose]
  );

  const activeStickerMoodObj = useMemo(
    () => STICKER_MOOD_FILTERS.find((m) => m.id === stickerMood) ?? null,
    [stickerMood]
  );
  const activeEmojiMoodObj = useMemo(
    () => EMOJI_MOOD_FILTERS.find((m) => m.id === emojiMood) ?? null,
    [emojiMood]
  );

  const activeStickerQueryText = useMemo(() => {
    const q = stickerSearch.trim().toLowerCase();
    if (q) return q;
    return activeStickerMoodObj ? activeStickerMoodObj.query.toLowerCase() : '';
  }, [stickerSearch, activeStickerMoodObj]);

  // When searching stickers or filtering by mood, load missing installed packs + query real Telegram MTProto search
  useEffect(() => {
    if (mode !== 'stickers' || activeTab === 'faved' || activeTab === '__manage__') {
      setRemoteStickerResults([]);
      setSearchingStickers(false);
      return;
    }
    if (!activeStickerQueryText) {
      setRemoteStickerResults([]);
      setSearchingStickers(false);
      return;
    }

    let cancelled = false;
    const isMoodOnly = !stickerSearch.trim() && Boolean(activeStickerMoodObj);
    const delayMs = isMoodOnly ? 0 : 280;
    setSearchingStickers(true);

    const timer = window.setTimeout(() => {
      // 1. Load uncached installed sticker packs in small batches so ALL installed packs are searchable
      const uncachedPacks = sets.filter((s) => !cachedPackDocs.has(s.id));
      const packsMatchingTitle = uncachedPacks.filter((s) =>
        s.title.toLowerCase().includes(activeStickerQueryText)
      );
      const otherPacks = uncachedPacks.filter(
        (s) => !s.title.toLowerCase().includes(activeStickerQueryText)
      );
      const orderedPacks = [...packsMatchingTitle, ...otherPacks].slice(0, 24);

      const loadInstalledPromise = (async () => {
        const BATCH_SIZE = 4;
        for (let i = 0; i < orderedPacks.length; i += BATCH_SIZE) {
          if (cancelled) return;
          const batch = orderedPacks.slice(i, i + BATCH_SIZE);
          await Promise.all(
            batch.map((pack) =>
              fetchStickerPackDocsCached(client, pack).catch(() => [])
            )
          );
          if (!cancelled) {
            setPackDocsVersion((v) => v + 1);
          }
        }
      })();

      // 2. Real Telegram MTProto sticker search (SearchStickers + GetStickers + GetEmojiKeywords)
      const remotePromise = fetchSuggestedStickersForQuery(client, activeStickerQueryText)
        .then((docs) => {
          if (!cancelled) {
            setRemoteStickerResults(docs);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setRemoteStickerResults([]);
          }
        });

      void Promise.all([loadInstalledPromise, remotePromise]).finally(() => {
        if (!cancelled) {
          setSearchingStickers(false);
        }
      });
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    mode,
    activeTab,
    activeStickerQueryText,
    stickerSearch,
    activeStickerMoodObj,
    sets,
    client,
  ]);

  const filteredStickersByQuery = useMemo(() => {
    const q = stickerSearch.trim().toLowerCase();
    if (!q && !activeStickerMoodObj) return null;
    const poolMap = new Map<string, Api.Document>();
    const titleMatchedSetIds = new Set<string>();
    if (q) {
      for (const s of sets) {
        if (s.title.toLowerCase().includes(q) || (s.rawSet.shortName || '').toLowerCase().includes(q)) {
          titleMatchedSetIds.add(s.id);
        }
      }
    }

    const out: Api.Document[] = [];
    const seen = new Set<string>();
    const pushDoc = (doc: Api.Document) => {
      const id = doc.id.toString();
      if (seen.has(id)) return;
      seen.add(id);
      out.push(doc);
    };

    // Priority 1: Stickers from installed packs whose title matches the query
    if (titleMatchedSetIds.size > 0) {
      for (const setId of titleMatchedSetIds) {
        const docs = cachedPackDocs.get(setId);
        if (docs) {
          for (const d of docs) pushDoc(d);
        }
      }
    }

    // Gather all locally known sticker docs (installed packs, faved, current, recent, featured)
    for (const setInfo of sets) {
      const docs = cachedPackDocs.get(setInfo.id);
      if (docs) {
        for (const d of docs) poolMap.set(d.id.toString(), d);
      }
    }
    for (const docs of cachedPackDocs.values()) {
      for (const d of docs) poolMap.set(d.id.toString(), d);
    }
    for (const d of favedStickers) poolMap.set(d.id.toString(), d);
    for (const d of currentStickers) poolMap.set(d.id.toString(), d);
    for (const d of featuredStickers) poolMap.set(d.id.toString(), d);
    for (const d of recentStickers) poolMap.set(d.id.toString(), d);

    const matchingEmojis = activeStickerMoodObj
      ? new Set(activeStickerMoodObj.emojis)
      : q
        ? new Set(searchStandardEmojis(q).map((it) => it.char))
        : null;

    // Priority 2: Local matches across ALL loaded installed packs + recent + faved
    for (const doc of poolMap.values()) {
      const alt = getStickerAlt(doc);
      if (activeStickerMoodObj && alt && matchingEmojis?.has(alt)) {
        pushDoc(doc);
        continue;
      }
      if (q && alt && (alt.includes(q) || matchingEmojis?.has(alt))) {
        pushDoc(doc);
      }
    }

    // Priority 3: Real Telegram MTProto search results (all Telegram sticker catalogs)
    for (const doc of remoteStickerResults) {
      pushDoc(doc);
    }

    return out;
  }, [
    stickerSearch,
    activeStickerMoodObj,
    sets,
    packDocsVersion,
    favedStickers,
    recentStickers,
    currentStickers,
    featuredStickers,
    remoteStickerResults,
  ]);

  const popularCustomEmojis = useMemo(() => {
    const pool: Api.Document[] = [];
    const seen = new Set<string>();
    for (const pack of emojiPacks) {
      const docs = getCachedEmojiPackDocs(pack.id);
      if (docs && docs[0]) {
        const id = docs[0].id.toString();
        if (!seen.has(id)) {
          seen.add(id);
          pool.push(docs[0]);
        }
      }
      if (pool.length >= 16) break;
    }
    if (pool.length < 10) {
      for (const doc of currentEmojis) {
        const id = doc.id.toString();
        if (!seen.has(id)) {
          seen.add(id);
          pool.push(doc);
        }
        if (pool.length >= 16) break;
      }
    }
    return pool;
  }, [emojiPacks, currentEmojis]);

  const filteredCustomEmojis = useMemo(() => {
    const q = emojiSearch.trim().toLowerCase();
    if (!q && !activeEmojiMoodObj) return null;
    const poolMap = new Map<string, Api.Document>();
    for (const d of currentEmojis) poolMap.set(d.id.toString(), d);
    for (const pack of emojiPacks) {
      const docs = getCachedEmojiPackDocs(pack.id);
      if (docs) {
        for (const d of docs) poolMap.set(d.id.toString(), d);
      }
    }
    const matchingChars = activeEmojiMoodObj
      ? new Set(activeEmojiMoodObj.emojis)
      : new Set(searchStandardEmojis(q).map((it) => it.char));
    const out: Api.Document[] = [];
    for (const doc of poolMap.values()) {
      const alt = getStickerAlt(doc);
      if (!alt) continue;
      if (activeEmojiMoodObj && matchingChars.has(alt)) {
        out.push(doc);
      } else if (q && (alt.includes(q) || matchingChars.has(alt))) {
        out.push(doc);
      }
    }
    return out;
  }, [emojiSearch, activeEmojiMoodObj, currentEmojis, emojiPacks]);

  const handlePickStandardEmojiInline = useCallback(
    (char: string) => {
      hapticSelection();
      setRecentStandardEmojis(pushRecentEmoji(char));
      onSelectStandardEmoji?.(char);
    },
    [onSelectStandardEmoji]
  );

  const handleOpenRegularEmojis = useCallback(() => {
    hapticSelection();
    if (!onSelectStandardEmoji) {
      setMode('emoji');
      return;
    }
    if (mode === 'emoji' && emojiSubMode === 'standard' && onSelectCustomEmoji) {
      setEmojiSubMode('premium');
    } else {
      setMode('emoji');
      setEmojiSubMode('standard');
    }
  }, [mode, emojiSubMode, onSelectStandardEmoji, onSelectCustomEmoji]);

  const activeSetTitle = useMemo(() => {
    const found = sets.find((s) => s.id === activeTab);
    return found?.title || '';
  }, [sets, activeTab]);

  const emojiStandardQuery = activeEmojiMoodObj
    ? activeEmojiMoodObj.query
    : emojiSearch;

  const isStandardEmojiActive = mode === 'emoji' && emojiSubMode === 'standard';

  return (
    <div
      data-no-flow=""
      className="animate-modal-in relative mx-auto mb-2 flex h-[396px] sm:h-[420px] w-full max-w-3xl flex-col overflow-hidden rounded-[28px] border border-white/[0.16] bg-[#10161c]/74 shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.24),0_24px_64px_rgba(0,0,0,0.68)] backdrop-blur-2xl backdrop-saturate-[180%]"
    >
      {/* ==================== EMOJI MODE ==================== */}
      {mode === 'emoji' && hasEmojiTab ? (
        <>
          {/* Top pack icon strip */}
          <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto px-3 pt-2.5 pb-1.5 tg-no-scrollbar">
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                if (emojiPacks.length > 0 && onSelectCustomEmoji) {
                  setEmojiSubMode('premium');
                  void loadEmojiDocsForPack(emojiPacks[0]);
                } else {
                  setEmojiSubMode('standard');
                }
              }}
              title="Недавние"
              aria-label="Недавние"
              className={`tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                emojiSubMode === 'standard'
                  ? 'bg-white/[0.14] text-white'
                  : 'text-white/55 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <Clock className="h-[20px] w-[20px]" strokeWidth={1.9} />
            </button>

            {onSelectCustomEmoji && (
              <button
                type="button"
                onClick={() => {
                  hapticSelection();
                  setEmojiSubMode('premium');
                  setActiveEmojiTab('__browse__');
                }}
                title="Популярные наборы эмодзи"
                aria-label="Популярные наборы эмодзи"
                className={`tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                  emojiSubMode === 'premium' && activeEmojiTab === '__browse__'
                    ? 'bg-white/[0.14]'
                    : 'hover:bg-white/[0.08]'
                }`}
              >
                <span className="flex h-[24px] w-[24px] items-center justify-center rounded-[7px] bg-[#2B9AF3] text-white">
                  <Send className="h-3.5 w-3.5 -ml-0.5 fill-current" />
                </span>
              </button>
            )}

            {loadingEmojiPacks && emojiPacks.length === 0 ? (
              <Loader2 className="ml-2 h-4 w-4 animate-spin text-white/45" />
            ) : (
              emojiPacks.map((pack) => {
                const isActive = emojiSubMode === 'premium' && activeEmojiTab === pack.id;
                return (
                  <button
                    key={pack.id}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setEmojiSubMode('premium');
                      void loadEmojiDocsForPack(pack);
                    }}
                    title={pack.title}
                    className={`tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                      isActive ? 'bg-white/[0.14]' : 'hover:bg-white/[0.08]'
                    }`}
                  >
                    {pack.thumbDocId ? (
                      <AnimatedCustomEmoji
                        documentId={pack.thumbDocId}
                        fallback="✨"
                        size={24}
                        animate={false}
                        priority="high"
                        lazy
                      />
                    ) : (
                      <span className="text-[11px] font-semibold text-white/75">
                        {pack.title.slice(0, 1)}
                      </span>
                    )}
                  </button>
                );
              })
            )}

            {onSelectCustomEmoji && (
              <button
                type="button"
                onClick={() => {
                  hapticSelection();
                  setEmojiSubMode('premium');
                  setActiveEmojiTab('__browse__');
                }}
                title="Все наборы эмодзи"
                aria-label="Все наборы эмодзи"
                className="tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[#38BDF8] hover:bg-white/[0.08] cursor-pointer"
              >
                <Gift className="h-[20px] w-[20px]" strokeWidth={1.9} />
              </button>
            )}
          </div>

          {/* Search + Mood filter pill */}
          <div className="shrink-0 px-3 pb-2">
            <div className="flex h-[38px] items-center gap-2 rounded-full border border-white/[0.18] bg-white/[0.08] px-3.5 shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.24),inset_0_-1px_0.5px_rgba(255,255,255,0.05)] backdrop-blur-xl backdrop-saturate-[160%] transition-all focus-within:border-white/[0.28] focus-within:bg-white/[0.12]">
              <Search className="h-[17px] w-[17px] shrink-0 text-white/45" />
              <input
                type="text"
                value={emojiSearch}
                onChange={(e) => {
                  setEmojiSearch(e.target.value);
                  if (e.target.value.trim()) setEmojiMood(null);
                }}
                placeholder="Поиск"
                className="min-w-0 flex-1 bg-transparent text-[14.5px] text-white placeholder-white/45 outline-none"
              />
              {emojiSearch || emojiMood ? (
                <button
                  type="button"
                  onClick={() => {
                    setEmojiSearch('');
                    setEmojiMood(null);
                  }}
                  aria-label="Очистить"
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/[0.12] text-white/75 hover:bg-white/[0.2] hover:text-white cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              ) : (
                <div className="flex shrink-0 items-center gap-2">
                  {EMOJI_MOOD_FILTERS.map((mood) => {
                    const Icon = mood.Icon;
                    const active = emojiMood === mood.id;
                    return (
                      <button
                        key={mood.id}
                        type="button"
                        title={mood.label}
                        onClick={() => {
                          hapticSelection();
                          setEmojiMood((prev) => (prev === mood.id ? null : mood.id));
                        }}
                        className={`tap-bounce flex h-6 w-6 items-center justify-center rounded-full transition-colors cursor-pointer ${
                          active
                            ? 'bg-white/[0.2] text-white'
                            : 'text-white/50 hover:text-white/85'
                        }`}
                      >
                        <Icon className="h-[17px] w-[17px]" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Emoji Body */}
          {emojiSubMode === 'standard' && onSelectStandardEmoji ? (
            <div className="min-h-0 flex-1 overflow-hidden">
              <StandardEmojiPicker
                variant="ios-dark"
                hideChrome
                externalQuery={emojiStandardQuery}
                onSelectEmoji={handlePickStandardEmojiInline}
              />
            </div>
          ) : (
            <div ref={emojiScrollRef} className="flex-1 overflow-y-auto px-2.5 pb-[72px] tg-scroll">
              {activeEmojiTab === '__browse__' ? (
                featuredEmojiPacks.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-xs text-white/45">
                    {loadingEmojiPacks ? (
                      <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
                    ) : (
                      'Популярные наборы эмодзи недоступны'
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5 pt-1">
                    <div className="py-1 text-center text-[11.5px] font-medium uppercase tracking-[0.06em] text-white/45">
                      Популярные наборы
                    </div>
                    {featuredEmojiPacks.map((pack) => {
                      const isInstalled = pack.installed || installedIds.has(pack.id);
                      const busy = installingPackId === pack.id;
                      return (
                        <div
                          key={pack.id}
                          className="flex items-center justify-between gap-2.5 rounded-2xl bg-white/[0.05] px-3 py-2 transition-colors hover:bg-white/[0.08]"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenEmojiPack?.(pack.inputStickerSet)}
                            className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                          >
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.07]">
                              {pack.thumbDocId ? (
                                <AnimatedCustomEmoji
                                  documentId={pack.thumbDocId}
                                  fallback="✨"
                                  size={26}
                                  animate={false}
                                  priority="high"
                                  lazy
                                />
                              ) : (
                                <Smile className="h-4 w-4 text-[#7DD3FC]" />
                              )}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[13.5px] font-medium text-white">
                                {pack.title}
                              </div>
                              <div className="text-[11.5px] text-white/45">
                                {pack.count} эмодзи
                              </div>
                            </div>
                          </button>
                          <button
                            type="button"
                            disabled={isInstalled || busy}
                            onClick={() => void handleInstallFeatured(pack)}
                            className={`tap-bounce flex h-7 shrink-0 items-center justify-center gap-1 rounded-full px-3 text-[12px] font-semibold cursor-pointer ${
                              isInstalled
                                ? 'bg-white/[0.08] text-emerald-300 cursor-default'
                                : 'bg-[#2B9AF3] text-white disabled:opacity-60'
                            }`}
                          >
                            {busy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : isInstalled ? (
                              <>
                                <Check className="h-3 w-3" />
                                <span>Есть</span>
                              </>
                            ) : (
                              <span>Добавить</span>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : filteredCustomEmojis !== null ? (
                filteredCustomEmojis.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-xs text-white/45">
                    Ничего не найдено
                  </div>
                ) : (
                  <div className="space-y-1.5 pt-1">
                    <div className="py-1 text-center text-[11.5px] font-medium uppercase tracking-[0.06em] text-white/45">
                      {activeEmojiMoodObj ? activeEmojiMoodObj.label : 'Результаты'}
                    </div>
                    <div className="grid grid-cols-8 gap-1">
                      {filteredCustomEmojis.slice(0, 80).map((doc) => {
                        const id = doc.id.toString();
                        const alt = getStickerAlt(doc) || '✨';
                        const isFree =
                          Array.isArray(doc.attributes) &&
                          doc.attributes.some(
                            (a) => a instanceof Api.DocumentAttributeCustomEmoji && a.free
                          );
                        const locked = !isPremium && !isSavedChat && !isFree;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => handleTapEmoji(doc)}
                            title={locked ? 'Требуется Telegram Premium' : alt}
                            className="tap-bounce relative flex aspect-square items-center justify-center rounded-xl transition hover:bg-white/[0.1] active:scale-90 cursor-pointer"
                          >
                            <AnimatedCustomEmoji
                              documentId={id}
                              fallback={alt}
                              size={30}
                              animate={false}
                              priority="high"
                              lazy
                            />
                            {locked && (
                              <span
                                aria-hidden="true"
                                className="absolute bottom-0.5 right-0.5 flex h-3 w-3 items-center justify-center rounded-full bg-black/75 text-sky-300"
                              >
                                <Lock className="h-2 w-2" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )
              ) : (
                <div className="space-y-3 pt-0.5">
                  {/* Popular Emoji horizontal row */}
                  {!hidePopularEmojis && popularCustomEmojis.length > 0 && (
                    <div>
                      <div className="relative flex items-center justify-center py-1">
                        <span className="text-[11.5px] font-medium uppercase tracking-[0.06em] text-white/45">
                          Популярные эмодзи
                        </span>
                        <button
                          type="button"
                          onClick={() => setHidePopularEmojis(true)}
                          aria-label="Скрыть популярные"
                          className="absolute right-1 flex h-5 w-5 items-center justify-center rounded-full text-white/40 hover:bg-white/[0.08] hover:text-white/80 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-1 flex items-center gap-1 overflow-x-auto pb-1 tg-no-scrollbar">
                        {popularCustomEmojis.map((doc) => {
                          const id = doc.id.toString();
                          const alt = getStickerAlt(doc) || '✨';
                          return (
                            <button
                              key={`pop-em-${id}`}
                              type="button"
                              onClick={() => handleTapEmoji(doc)}
                              className="tap-bounce flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition hover:bg-white/[0.09] active:scale-90 cursor-pointer"
                            >
                              <AnimatedCustomEmoji
                                documentId={id}
                                fallback={alt}
                                size={32}
                                animate={false}
                                priority="high"
                                lazy
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Recent standard emojis row/grid */}
                  {!hideRecentEmojis && recentStandardEmojis.length > 0 && onSelectStandardEmoji && (
                    <div>
                      <div className="relative flex items-center justify-center py-1">
                        <span className="text-[11.5px] font-medium uppercase tracking-[0.06em] text-white/45">
                          Недавние
                        </span>
                        <button
                          type="button"
                          onClick={() => setHideRecentEmojis(true)}
                          aria-label="Скрыть недавние"
                          className="absolute right-1 flex h-5 w-5 items-center justify-center rounded-full text-white/40 hover:bg-white/[0.08] hover:text-white/80 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-8 gap-1">
                        {recentStandardEmojis.slice(0, 24).map((char) => (
                          <button
                            key={`rec-std-${char}`}
                            type="button"
                            onClick={() => handlePickStandardEmojiInline(char)}
                            className="tap-bounce flex aspect-square items-center justify-center rounded-xl transition hover:bg-white/[0.1] active:scale-90 cursor-pointer"
                          >
                            <TgEmoji emoji={char} size={29} />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Active custom emoji pack */}
                  {loadingEmojis ? (
                    <div className="flex items-center justify-center py-10">
                      <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
                    </div>
                  ) : currentEmojis.length > 0 ? (
                    <div>
                      <div className="py-1 text-center text-[11.5px] font-medium uppercase tracking-[0.06em] text-white/45">
                        {emojiPacks.find((p) => p.id === activeEmojiTab)?.title || 'Эмодзи'}
                      </div>
                      <div className="grid grid-cols-8 gap-1">
                        {currentEmojis.slice(0, visibleEmojiCount).map((doc) => {
                          const id = doc.id.toString();
                          let alt = '✨';
                          let isFree = false;
                          if (Array.isArray(doc.attributes)) {
                            for (const attr of doc.attributes) {
                              if (attr instanceof Api.DocumentAttributeCustomEmoji) {
                                if (attr.alt) alt = attr.alt;
                                isFree = Boolean(attr.free);
                                break;
                              }
                            }
                          }
                          const locked = !isPremium && !isSavedChat && !isFree;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => handleTapEmoji(doc)}
                              title={locked ? 'Требуется Telegram Premium' : alt}
                              className="tap-bounce relative flex aspect-square items-center justify-center rounded-xl transition hover:bg-white/[0.1] active:scale-90 cursor-pointer"
                            >
                              <AnimatedCustomEmoji
                                documentId={id}
                                fallback={alt}
                                size={30}
                                animate={false}
                                priority="high"
                                lazy
                              />
                              {locked && (
                                <span
                                  aria-hidden="true"
                                  className="absolute bottom-0.5 right-0.5 flex h-3 w-3 items-center justify-center rounded-full bg-black/75 text-sky-300"
                                >
                                  <Lock className="h-2 w-2" />
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                      {visibleEmojiCount < currentEmojis.length && (
                        <div
                          ref={emojiSentinelRef}
                          className="flex h-10 w-full items-center justify-center"
                          aria-hidden="true"
                        >
                          <Loader2 className="h-4 w-4 animate-spin text-[#38BDF8]/70" />
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          )}
        </>
      ) : mode === 'gif' ? (
        /* ==================== GIF MODE ==================== */
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 px-3 pt-3 pb-2">
            <div className="flex h-[38px] items-center gap-2 rounded-full border border-white/[0.18] bg-white/[0.08] px-3.5 shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.24),inset_0_-1px_0.5px_rgba(255,255,255,0.05)] backdrop-blur-xl backdrop-saturate-[160%] transition-all focus-within:border-white/[0.28] focus-within:bg-white/[0.12]">
              <Search className="h-[17px] w-[17px] shrink-0 text-white/45" />
              <input
                type="text"
                value={gifQuery}
                onChange={(e) => setGifQuery(e.target.value)}
                placeholder="Поиск GIF через @gif…"
                className="min-w-0 flex-1 bg-transparent text-[14.5px] text-white placeholder-white/45 outline-none"
              />
              {gifQuery && (
                <button
                  type="button"
                  onClick={() => setGifQuery('')}
                  aria-label="Очистить поиск GIF"
                  className="flex h-5 w-5 items-center justify-center rounded-full bg-white/[0.12] text-white/75 hover:bg-white/[0.2] hover:text-white cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto px-2.5 pb-[72px] tg-scroll">
            {gifQuery.trim() ? (
              searchingGifs ? (
                <div className="flex h-full items-center justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
                </div>
              ) : gifSearchResults.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-1.5 text-xs text-white/45">
                  <Film className="h-6 w-6 text-white/25" />
                  <span>По запросу «{gifQuery.trim()}» ничего не найдено</span>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                  {gifSearchResults.map((item) => (
                    <GifInlineResultTile
                      key={item.id}
                      item={item}
                      onSelect={handleSelectInlineGif}
                    />
                  ))}
                </div>
              )
            ) : loadingGifs && savedGifs.length === 0 ? (
              <div className="flex h-full items-center justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
              </div>
            ) : savedGifs.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-1.5 px-4 text-center text-xs text-white/45">
                <Film className="h-6 w-6 text-white/25" />
                <span>Нет сохранённых GIF</span>
                <span className="text-[11px] text-white/35">
                  Найдите через @gif выше или сохраните из меню сообщения
                </span>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                {savedGifs.map((doc) => {
                  const id = doc.id.toString();
                  return (
                    <GifSavedTile
                      key={id}
                      client={client}
                      doc={doc}
                      onSelect={onSelectSticker}
                      onRemove={(d) => {
                        void handleRemoveSavedGif(d);
                      }}
                      removing={gifRemoveBusyId === id}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* ==================== STICKERS MODE ==================== */
        <>
          {/* Top pack icon strip */}
          <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto px-3 pt-2.5 pb-1.5 tg-no-scrollbar">
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setStickerSearch('');
                setStickerMood(null);
                setPackActionTarget(null);
                setActiveTab((prev) => (prev === '__manage__' ? 'recent' : '__manage__'));
              }}
              title="Наборы стикеров"
              aria-label="Наборы стикеров"
              className={`tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                activeTab === '__manage__'
                  ? 'bg-white/[0.14] text-white'
                  : 'text-white/55 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <PlusSquare className="h-[20px] w-[20px]" strokeWidth={1.85} />
            </button>

            <button
              type="button"
              onClick={handleSelectFaved}
              title="Избранные стикеры"
              aria-label="Избранные стикеры"
              className={`tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                activeTab === 'faved'
                  ? 'bg-white/[0.14] text-white'
                  : 'text-white/55 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <Bookmark className="h-[20px] w-[20px]" strokeWidth={1.85} />
            </button>

            <button
              type="button"
              onClick={handleSelectRecent}
              title="Недавние стикеры"
              aria-label="Недавние стикеры"
              className={`tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                activeTab === 'recent'
                  ? 'bg-white/[0.14] text-white'
                  : 'text-white/55 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <Clock className="h-[20px] w-[20px]" strokeWidth={1.85} />
            </button>

            {loadingSets && sets.length === 0 ? (
              <Loader2 className="ml-2 h-4 w-4 animate-spin text-white/45" />
            ) : (
              sets.map((set) => (
                <StickerPackIconTab
                  key={set.id}
                  setInfo={set}
                  isActive={activeTab === set.id}
                  onSelect={(target) => {
                    hapticSelection();
                    setStickerMood(null);
                    setStickerSearch('');
                    setPackActionTarget(null);
                    void handleSelectSet(target);
                  }}
                  onLongPressPack={handleOpenPackActions}
                />
              ))
            )}
          </div>

          {/* Search + Mood filter pill (hidden on Favorites and Manage/+ tabs) */}
          {activeTab !== 'faved' && activeTab !== '__manage__' && (
            <div className="shrink-0 px-3 pb-2">
              <div className="flex h-[38px] items-center gap-2 rounded-full border border-white/[0.18] bg-white/[0.08] px-3.5 shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.24),inset_0_-1px_0.5px_rgba(255,255,255,0.05)] backdrop-blur-xl backdrop-saturate-[160%] transition-all focus-within:border-white/[0.28] focus-within:bg-white/[0.12]">
                {searchingStickers ? (
                  <Loader2 className="h-[16px] w-[16px] shrink-0 animate-spin text-[#38BDF8]" />
                ) : (
                  <Search className="h-[17px] w-[17px] shrink-0 text-white/45" />
                )}
                <input
                  type="text"
                  value={stickerSearch}
                  onChange={(e) => {
                    setStickerSearch(e.target.value);
                    if (e.target.value.trim()) setStickerMood(null);
                  }}
                  placeholder="Поиск"
                  className="min-w-0 flex-1 bg-transparent text-[14.5px] text-white placeholder-white/45 outline-none"
                />
                {stickerSearch || stickerMood ? (
                  <button
                    type="button"
                    onClick={() => {
                      setStickerSearch('');
                      setStickerMood(null);
                    }}
                    aria-label="Очистить"
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/[0.12] text-white/75 hover:bg-white/[0.2] hover:text-white cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                ) : (
                  <div className="flex shrink-0 items-center gap-2">
                    {STICKER_MOOD_FILTERS.map((mood) => {
                      const Icon = mood.Icon;
                      const active = stickerMood === mood.id;
                      return (
                        <button
                          key={mood.id}
                          type="button"
                          title={mood.label}
                          onClick={() => {
                            hapticSelection();
                            setStickerMood((prev) => (prev === mood.id ? null : mood.id));
                          }}
                          className={`tap-bounce flex h-6 w-6 items-center justify-center rounded-full transition-colors cursor-pointer ${
                            active
                              ? 'bg-white/[0.2] text-white'
                              : 'text-white/50 hover:text-white/85'
                          }`}
                        >
                          <Icon className="h-[17px] w-[17px]" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Stickers Scroll Body */}
          <div ref={stickerScrollRef} className="flex-1 overflow-y-auto px-2.5 pb-[72px] tg-scroll">
            {activeTab === '__manage__' ? (
              <div className="space-y-1.5 pt-1">
                <div className="py-1 text-center text-[11.5px] font-medium uppercase tracking-[0.06em] text-white/45">
                  Установленные наборы ({sets.length})
                </div>
                {sets.length === 0 ? (
                  <p className="py-8 text-center text-xs text-white/45">
                    У вас пока нет наборов стикеров
                  </p>
                ) : (
                  sets.map((set) => (
                    <StickerPackManageRow
                      key={`mng-${set.id}`}
                      setInfo={set}
                      actionsOpen={packActionTarget?.id === set.id}
                      onSelect={(target) => {
                        hapticSelection();
                        setPackActionTarget(null);
                        void handleSelectSet(target);
                      }}
                      onLongPressPack={(target) => setPackActionTarget(target)}
                      onRequestDelete={(target) => {
                        setPackActionTarget(null);
                        setPackDeleteConfirm(target);
                      }}
                    />
                  ))
                )}
              </div>
            ) : filteredStickersByQuery !== null ? (
              filteredStickersByQuery.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-white/45">
                  {searchingStickers ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
                      <span>Поиск стикеров…</span>
                    </>
                  ) : (
                    <span>Стикеры не найдены</span>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5 pt-0.5">
                  <div className="flex items-center justify-center gap-2 py-1 text-[11.5px] font-medium uppercase tracking-[0.06em] text-white/45">
                    <span>
                      {activeStickerMoodObj ? activeStickerMoodObj.label : 'Результаты поиска'}
                    </span>
                    {searchingStickers && (
                      <Loader2 className="h-3 w-3 animate-spin text-[#38BDF8]" />
                    )}
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {filteredStickersByQuery.slice(0, 80).map((doc) => renderTile(doc))}
                  </div>
                </div>
              )
            ) : activeTab === 'faved' ? (
              visibleFaved.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center text-xs text-white/45">
                  <Bookmark className="h-6 w-6 text-white/25" />
                  <span>Избранных стикеров пока нет</span>
                  <span className="text-[11px] text-white/35">
                    Зажмите стикер в наборе и выберите «В избранное»
                  </span>
                </div>
              ) : (
                <div className="space-y-1.5 pt-0.5">
                  <div className="py-1 text-center text-[11.5px] font-medium uppercase tracking-[0.06em] text-white/45">
                    Избранные стикеры
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {visibleFaved.map((doc) => renderTile(doc))}
                  </div>
                </div>
              )
            ) : loadingStickers ? (
              <div className="flex h-full items-center justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
              </div>
            ) : activeTab === 'recent' ? (
              visibleFaved.length === 0 &&
              dedupedRecentStickers.length === 0 &&
              featuredStickers.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-white/45">
                  {loadingSets ? (
                    <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
                  ) : (
                    'Нет стикеров в этом разделе'
                  )}
                </div>
              ) : (
                <div className="space-y-3 pt-0.5">
                  {/* Popular Premium Stickers Horizontal Row */}
                  {!hidePopularStickers && featuredStickers.length > 0 && (
                    <div>
                      <div className="relative flex items-center justify-center py-1">
                        <span className="text-[11.5px] font-medium uppercase tracking-[0.06em] text-white/45">
                          Популярные premium-стикеры
                        </span>
                        <button
                          type="button"
                          onClick={() => setHidePopularStickers(true)}
                          aria-label="Скрыть популярные"
                          className="absolute right-1 flex h-5 w-5 items-center justify-center rounded-full text-white/40 hover:bg-white/[0.08] hover:text-white/80 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 overflow-x-auto pb-1 tg-no-scrollbar">
                        {featuredStickers.slice(0, 14).map((doc) => (
                          <div key={`feat-${doc.id.toString()}`} className="h-[46px] w-[46px] shrink-0">
                            {renderTile(doc)}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Favorite Stickers */}
                  {visibleFaved.length > 0 && (
                    <div className="space-y-1">
                      <div className="py-1 text-center text-[11.5px] font-medium uppercase tracking-[0.06em] text-white/45">
                        Избранные стикеры
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {visibleFaved.map((doc) => renderTile(doc))}
                      </div>
                    </div>
                  )}

                  {/* Recent Stickers */}
                  {dedupedRecentStickers.length > 0 && (
                    <div className="space-y-1">
                      <div className="py-1 text-center text-[11.5px] font-medium uppercase tracking-[0.06em] text-white/45">
                        Недавние
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {dedupedRecentStickers.slice(0, visibleStickerCount).map((doc) => renderTile(doc))}
                      </div>
                      {visibleStickerCount < dedupedRecentStickers.length && (
                        <div
                          ref={stickerSentinelRef}
                          className="flex h-10 w-full items-center justify-center"
                          aria-hidden="true"
                        >
                          <Loader2 className="h-4 w-4 animate-spin text-[#38BDF8]/70" />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            ) : currentStickers.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-white/45">
                Нет стикеров в этом разделе
              </div>
            ) : (
              <div className="space-y-1.5 pt-0.5">
                {activeSetTitle && (
                  <div className="py-1 text-center text-[11.5px] font-medium uppercase tracking-[0.06em] text-white/45">
                    {activeSetTitle}
                  </div>
                )}
                <div className="grid grid-cols-5 gap-1.5">
                  {currentStickers.slice(0, visibleStickerCount).map((doc) => renderTile(doc))}
                </div>
                {visibleStickerCount < currentStickers.length && (
                  <div
                    ref={stickerSentinelRef}
                    className="flex h-10 w-full items-center justify-center"
                    aria-hidden="true"
                  >
                    <Loader2 className="h-4 w-4 animate-spin text-[#38BDF8]/70" />
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* ==================== FLOATING LIQUID-GLASS BOTTOM DOCK ==================== */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-[#0d1319]/60 via-[#0d1319]/18 to-transparent px-3 pb-3 pt-7">
        <div className="pointer-events-auto flex items-center justify-between gap-2">
          {/* Left Circular Button: visible ONLY on Emoji tab (toggles Regular / Premium Emojis) */}
          {mode === 'emoji' ? (
            <button
              type="button"
              onClick={handleOpenRegularEmojis}
              title={
                isStandardEmojiActive && onSelectCustomEmoji
                  ? 'Премиум эмодзи'
                  : 'Обычные эмодзи'
              }
              aria-label={
                isStandardEmojiActive && onSelectCustomEmoji
                  ? 'Премиум эмодзи'
                  : 'Обычные эмодзи'
              }
              className={`tap-bounce flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full border backdrop-blur-2xl backdrop-saturate-[190%] transition-all cursor-pointer ${
                isStandardEmojiActive
                  ? 'border-white/[0.34] bg-white/[0.22] text-[#7DD3FC] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.48),inset_0_-1px_0.5px_rgba(255,255,255,0.12),0_10px_28px_rgba(0,0,0,0.42)]'
                  : 'border-white/[0.24] bg-white/[0.10] text-white/90 shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.40),inset_0_-1px_0.5px_rgba(255,255,255,0.10),0_10px_28px_rgba(0,0,0,0.42)] hover:bg-white/[0.16]'
              }`}
            >
              {isStandardEmojiActive && onSelectCustomEmoji ? (
                <Sparkles className="h-[20px] w-[20px]" strokeWidth={1.9} />
              ) : (
                <Smile className="h-[22px] w-[22px]" strokeWidth={1.9} />
              )}
            </button>
          ) : (
            <div className="h-[44px] w-[44px] shrink-0" aria-hidden="true" />
          )}

          {/* Center Segmented Glass Capsule: GIF | Стикеры | Эмодзи */}
          <div className="flex h-[44px] items-center rounded-full border border-white/[0.24] bg-white/[0.10] p-1 backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.40),inset_0_-1px_0.5px_rgba(255,255,255,0.10),0_10px_28px_rgba(0,0,0,0.42)]">
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setMode('gif');
              }}
              className={`tap-bounce flex h-[36px] items-center justify-center rounded-full px-3.5 text-[14px] font-medium transition-all cursor-pointer ${
                mode === 'gif'
                  ? 'border border-white/[0.24] bg-white/[0.22] text-white shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.46),0_2px_10px_rgba(0,0,0,0.24)]'
                  : 'border border-transparent text-white/80 hover:text-white'
              }`}
            >
              GIF
            </button>
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setMode('stickers');
              }}
              className={`tap-bounce flex h-[36px] items-center justify-center rounded-full px-3.5 text-[14px] font-medium transition-all cursor-pointer ${
                mode === 'stickers'
                  ? 'border border-white/[0.24] bg-white/[0.22] text-white shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.46),0_2px_10px_rgba(0,0,0,0.24)]'
                  : 'border border-transparent text-white/80 hover:text-white'
              }`}
            >
              Стикеры
            </button>
            {hasEmojiTab && (
              <button
                type="button"
                onClick={() => {
                  hapticSelection();
                  setMode('emoji');
                  if (onSelectCustomEmoji) {
                    setEmojiSubMode('premium');
                  }
                }}
                className={`tap-bounce flex h-[36px] items-center justify-center rounded-full px-3.5 text-[14px] font-medium transition-all cursor-pointer ${
                  mode === 'emoji'
                    ? 'border border-white/[0.24] bg-white/[0.22] text-white shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.46),0_2px_10px_rgba(0,0,0,0.24)]'
                    : 'border border-transparent text-white/80 hover:text-white'
                }`}
              >
                Эмодзи
              </button>
            )}
          </div>

          {/* Right Circular Action Button: Gear (Stickers) / Backspace (Emoji) / Close (GIF) */}
          {mode === 'stickers' ? (
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setStickerSearch('');
                setStickerMood(null);
                setPackActionTarget(null);
                setActiveTab((prev) => (prev === '__manage__' ? 'recent' : '__manage__'));
              }}
              title="Настройки стикеров"
              aria-label="Настройки стикеров"
              className={`tap-bounce flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full border backdrop-blur-2xl backdrop-saturate-[190%] transition-all cursor-pointer ${
                activeTab === '__manage__'
                  ? 'border-white/[0.34] bg-white/[0.22] text-white shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.48),inset_0_-1px_0.5px_rgba(255,255,255,0.12),0_10px_28px_rgba(0,0,0,0.42)]'
                  : 'border-white/[0.24] bg-white/[0.10] text-white/90 shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.40),inset_0_-1px_0.5px_rgba(255,255,255,0.10),0_10px_28px_rgba(0,0,0,0.42)] hover:bg-white/[0.16]'
              }`}
            >
              <Settings className="h-[22px] w-[22px]" strokeWidth={1.85} />
            </button>
          ) : mode === 'emoji' ? (
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                if (onBackspace) {
                  onBackspace();
                } else {
                  onClose();
                }
              }}
              title={onBackspace ? 'Удалить символ' : 'Закрыть'}
              aria-label={onBackspace ? 'Удалить символ' : 'Закрыть'}
              className="tap-bounce flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full border border-white/[0.24] bg-white/[0.10] text-white/90 backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.40),inset_0_-1px_0.5px_rgba(255,255,255,0.10),0_10px_28px_rgba(0,0,0,0.42)] transition-all hover:bg-white/[0.16] cursor-pointer"
            >
              <Delete className="h-[21px] w-[21px]" strokeWidth={1.85} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                onClose();
              }}
              title="Закрыть"
              aria-label="Закрыть"
              className="tap-bounce flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full border border-white/[0.24] bg-white/[0.10] text-white/90 backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.40),inset_0_-1px_0.5px_rgba(255,255,255,0.10),0_10px_28px_rgba(0,0,0,0.42)] transition-all hover:bg-white/[0.16] cursor-pointer"
            >
              <X className="h-[21px] w-[21px]" strokeWidth={2} />
            </button>
          )}
        </div>
      </div>

      {/* Long-press action popover on top strip sticker pack icon */}
      {packActionTarget && activeTab !== '__manage__' && (
        <div
          className="absolute inset-0 z-30 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs animate-backdrop-in"
          onClick={(e) => {
            e.stopPropagation();
            setPackActionTarget(null);
          }}
        >
          <div
            data-no-flow=""
            className="w-full max-w-[260px] rounded-[24px] border border-white/[0.22] bg-[#161c24]/92 p-3 shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.34),0_20px_48px_rgba(0,0,0,0.65)] backdrop-blur-2xl animate-modal-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2.5 flex items-center gap-2.5 px-1">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.08]">
                {packActionTarget.thumbUrl ? (
                  <img
                    src={packActionTarget.thumbUrl}
                    alt={packActionTarget.title}
                    className="h-8 w-8 object-contain"
                  />
                ) : (
                  <Plus className="h-4 w-4 text-white/45" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14px] font-semibold text-white">
                  {packActionTarget.title}
                </div>
                <div className="text-[11.5px] text-white/50">
                  {packActionTarget.rawSet.count || 0} стикеров
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  hapticSelection();
                  const target = packActionTarget;
                  setPackActionTarget(null);
                  setPackDeleteConfirm(target);
                }}
                className="tap-bounce flex w-full items-center justify-center gap-2 rounded-2xl border border-red-400/35 bg-red-500/20 px-3 py-2.5 text-[14px] font-semibold text-red-200 hover:bg-red-500/30 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                <span>Удалить</span>
              </button>
              <button
                type="button"
                onClick={() => setPackActionTarget(null)}
                className="tap-bounce flex w-full items-center justify-center rounded-2xl bg-white/[0.08] px-3 py-2.5 text-[14px] font-medium text-white/85 hover:bg-white/[0.14] cursor-pointer"
              >
                Отмена
              </button>
            </div>
          </div>
        </div>
      )}

      {/* iOS-style confirmation modal for deleting a sticker pack */}
      {packDeleteConfirm &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[140] flex items-center justify-center bg-black/55 p-5 backdrop-blur-sm animate-backdrop-in"
            onClick={(e) => {
              e.stopPropagation();
              if (!deletingPackId) setPackDeleteConfirm(null);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Удалить стикерпак"
              data-no-flow=""
              className="luna-ios-modal animate-modal-in"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="luna-ios-modal-title">
                Удалить «{packDeleteConfirm.title}»?
              </h3>
              <p className="luna-ios-modal-body">
                Вы точно хотите удалить этот стикерпак из своих наборов?
              </p>
              <div className="luna-ios-modal-actions">
                <button
                  type="button"
                  disabled={Boolean(deletingPackId)}
                  onClick={() => setPackDeleteConfirm(null)}
                  className="luna-ios-modal-btn"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  disabled={Boolean(deletingPackId)}
                  onClick={() => void handleConfirmDeletePack()}
                  className="luna-ios-modal-btn luna-ios-modal-btn-danger"
                >
                  {deletingPackId ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <span>Удалить</span>
                  )}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
