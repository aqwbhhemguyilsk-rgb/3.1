import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Api, type TelegramClient} from 'teleproto';
import bigInt from 'big-integer';
import {Clock, Loader2, Smile, Sticker, X} from 'lucide-react';
import {enqueueWsDownload} from '../../services/wsDownloadQueue';
import {hapticSelection} from '../../utils/native';
import {useSheetDragToDismiss} from '../../utils/useSheetDragToDismiss';

interface EditorStickerSheetProps {
  open: boolean;
  client: TelegramClient | null;
  onSelectSticker: (payload: {
    imageUrl: string;
    aspectRatio: number;
    emoji?: string;
    kind: 'sticker' | 'emoji';
  }) => void;
  onClose: () => void;
}

interface StickerSetEntry {
  id: string;
  title: string;
  rawSet: Api.StickerSet;
  thumbUrl?: string;
}

const STANDARD_EMOJIS = [
  '😀', '😂', '🥰', '😎', '🤩', '🥳', '😭', '😡',
  '🤯', '🥺', '🤔', '😴', '🤗', '🤭', '😱', '🫠',
  '🔥', '✨', '❤️', '💔', '💯', '⭐', '💫', '🎉',
  '👍', '👎', '👏', '🙌', '🙏', '✌️', '🤝', '💪',
  '👑', '💎', '🎯', '🚀', '⚡', '🌈', '☀️', '🌙',
  '📸', '🎵', '🎧', '💬', '📍', '✅', '❌', '⚠️',
  '🐱', '🐶', '🦊', '🐼', '🦋', '🌹', '🍀', '🍕',
];

const previewCache = new Map<string, string>();

/**
 * Extracts a crisp static PNG data URL from a WebM sticker video blob so it
 * can be composited cleanly onto a JPEG photo export without black frames.
 */
async function rasterizeVideoStickerFrame(blob: Blob): Promise<{url: string; aspectRatio: number} | null> {
  const tmpUrl = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve) => {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      const timer = window.setTimeout(() => resolve(null), 3500);
      video.onloadeddata = () => {
        window.clearTimeout(timer);
        try {
          const w = video.videoWidth || 256;
          const h = video.videoHeight || 256;
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = c.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(video, 0, 0, w, h);
          const dataUrl = c.toDataURL('image/png');
          c.width = 0;
          c.height = 0;
          resolve({url: dataUrl, aspectRatio: w / Math.max(1, h)});
        } catch {
          resolve(null);
        }
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        resolve(null);
      };
      video.src = tmpUrl;
    });
  } finally {
    URL.revokeObjectURL(tmpUrl);
  }
}

export const EditorStickerSheet: React.FC<EditorStickerSheetProps> = ({
  open,
  client,
  onSelectSticker,
  onClose,
}) => {
  const {sheetRef, backdropRef, dragHandleProps} = useSheetDragToDismiss({
    onClose,
    resetKey: open,
  });
  const [tab, setTab] = useState<'stickers' | 'emoji'>(
    client ? 'stickers' : 'emoji'
  );
  const [sets, setSets] = useState<StickerSetEntry[]>([]);
  const [activeSetId, setActiveSetId] = useState<string>('recent');
  const [recentDocs, setRecentDocs] = useState<Api.Document[]>([]);
  const [currentDocs, setCurrentDocs] = useState<Api.Document[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [loadingSets, setLoadingSets] = useState(false);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [selectingId, setSelectingId] = useState<string | null>(null);

  const previewsRef = useRef<Record<string, string>>({});
  previewsRef.current = previews;

  useEffect(() => {
    if (!open) return;
    if (!client) {
      setTab('emoji');
      return;
    }
    let cancelled = false;
    setLoadingSets(true);
    void (async () => {
      try {
        const [allRes, recentRes] = await Promise.all([
          client.invoke(new Api.messages.GetAllStickers({hash: bigInt(0)})).catch(() => null),
          client.invoke(new Api.messages.GetRecentStickers({hash: bigInt(0)})).catch(() => null),
        ]);
        if (cancelled) return;

        if (recentRes instanceof Api.messages.RecentStickers) {
          const docs = recentRes.stickers.filter(
            (s): s is Api.Document => s instanceof Api.Document
          );
          setRecentDocs(docs);
          setCurrentDocs(docs);
        }

        if (allRes instanceof Api.messages.AllStickers) {
          setSets(
            allRes.sets.map((s) => ({
              id: s.id.toString(),
              title: s.title,
              rawSet: s,
            }))
          );
        }
      } finally {
        if (!cancelled) setLoadingSets(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, client]);

  const fetchDocPreviewUrl = useCallback(
    async (doc: Api.Document, preferRasterForVideo = false): Promise<{url: string; aspectRatio: number} | null> => {
      const id = doc.id.toString();
      const cacheKey = preferRasterForVideo ? `${id}_raster` : id;
      const existing = previewCache.get(cacheKey);
      if (existing) {
        return {url: existing, aspectRatio: 1};
      }
      if (!client) return null;
      try {
        const isTgs = doc.mimeType === 'application/x-tgsticker';
        const isWebm = doc.mimeType === 'video/webm';
        const media = new Api.MessageMediaDocument({document: doc});
        const buf = await enqueueWsDownload(
          () =>
            client.downloadMedia(media, {
              thumb: isTgs ? 0 : isWebm && !preferRasterForVideo ? 0 : undefined,
              workers: 1,
            } as Parameters<TelegramClient['downloadMedia']>[1]),
          'high',
          15_000
        );
        if (!buf || !(buf instanceof Uint8Array || Buffer.isBuffer(buf))) {
          return null;
        }
        const bytes = new Uint8Array(buf);
        if (isWebm) {
          const videoBlob = new Blob([bytes as BlobPart], {type: 'video/webm'});
          const raster = await rasterizeVideoStickerFrame(videoBlob);
          if (raster) {
            previewCache.set(`${id}_raster`, raster.url);
            previewCache.set(id, raster.url);
            return raster;
          }
          return null;
        }
        const mime = isTgs ? 'image/webp' : doc.mimeType || 'image/webp';
        const blob = new Blob([bytes as BlobPart], {type: mime});
        const url = URL.createObjectURL(blob);
        previewCache.set(id, url);
        if (preferRasterForVideo) previewCache.set(cacheKey, url);
        return {url, aspectRatio: 1};
      } catch {
        return null;
      }
    },
    [client]
  );

  // Load previews for active list
  useEffect(() => {
    if (!open || !client || tab !== 'stickers' || currentDocs.length === 0) return;

    let cancelled = false;
    const hydrate = async () => {
      const slice = currentDocs.slice(0, 60);
      for (const doc of slice) {
        if (cancelled) break;
        const id = doc.id.toString();
        if (previewsRef.current[id]) continue;
        const cached = previewCache.get(id);
        if (cached) {
          setPreviews((prev) => (prev[id] ? prev : {...prev, [id]: cached}));
          continue;
        }
        const res = await fetchDocPreviewUrl(doc, false);
        if (res && !cancelled) {
          setPreviews((prev) => ({...prev, [id]: res.url}));
        }
      }
    };
    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [open, client, tab, currentDocs, fetchDocPreviewUrl]);

  const handleOpenSet = async (entry: StickerSetEntry) => {
    if (!client) return;
    hapticSelection();
    setActiveSetId(entry.id);
    setLoadingDocs(true);
    try {
      const res = await client.invoke(
        new Api.messages.GetStickerSet({
          stickerset: new Api.InputStickerSetID({
            id: entry.rawSet.id,
            accessHash: entry.rawSet.accessHash,
          }),
          hash: 0,
        })
      );
      if (res instanceof Api.messages.StickerSet) {
        const docs = res.documents.filter(
          (d): d is Api.Document => d instanceof Api.Document
        );
        setCurrentDocs(docs);
      }
    } catch {
      // ignore transient errors
    } finally {
      setLoadingDocs(false);
    }
  };

  const handlePickDocument = async (doc: Api.Document, kind: 'sticker' | 'emoji') => {
    const id = doc.id.toString();
    setSelectingId(id);
    hapticSelection();
    try {
      const res = await fetchDocPreviewUrl(doc, true);
      if (res?.url) {
        // Compute accurate aspect ratio from actual image if possible
        let ratio = res.aspectRatio || 1;
        await new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            if (img.naturalWidth > 0 && img.naturalHeight > 0) {
              ratio = img.naturalWidth / img.naturalHeight;
            }
            resolve();
          };
          img.onerror = () => resolve();
          img.src = res.url;
        });
        let alt = '✨';
        if (Array.isArray(doc.attributes)) {
          for (const attr of doc.attributes) {
            if (attr instanceof Api.DocumentAttributeSticker && attr.alt) {
              alt = attr.alt;
              break;
            }
            if (attr instanceof Api.DocumentAttributeCustomEmoji && attr.alt) {
              alt = attr.alt;
              break;
            }
          }
        }
        onSelectSticker({imageUrl: res.url, aspectRatio: ratio, emoji: alt, kind});
        onClose();
      }
    } finally {
      setSelectingId(null);
    }
  };

  if (!open) return null;

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-[130] flex flex-col justify-end bg-black/55 backdrop-blur-sm animate-backdrop-in"
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label="Стикеры и эмодзи"
        onClick={(e) => e.stopPropagation()}
        className="flex h-[56dvh] max-h-[460px] w-full flex-col overflow-hidden rounded-t-[28px] border-t border-white/[0.18] bg-[#0b101b]/95 text-[#F5F5F7] shadow-[0_-18px_50px_rgba(0,0,0,0.6)] backdrop-blur-2xl safe-pb sm:mx-auto sm:max-w-lg"
      >
        {/* Drag handle */}
        <div
          {...dragHandleProps}
          role="button"
          tabIndex={-1}
          aria-label="Потяните вниз, чтобы закрыть"
          className="group flex shrink-0 justify-center pt-2.5 pb-2 touch-none select-none cursor-grab active:cursor-grabbing"
        >
          <div className="h-[4px] w-10 rounded-full bg-white/35 transition-all duration-150 group-active:scale-x-110 group-active:bg-white/65" />
        </div>

        {/* Header Tabs */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.1] px-3 pb-2.5 pt-1">
          <div className="flex items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.06] p-0.5">
            {client && (
              <button
                type="button"
                onClick={() => {
                  hapticSelection();
                  setTab('stickers');
                }}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  tab === 'stickers'
                    ? 'bg-white text-[#090d16]'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                <Sticker className="h-3.5 w-3.5" />
                <span>Стикеры</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setTab('emoji');
              }}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'emoji'
                  ? 'bg-white text-[#090d16]'
                  : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              <Smile className="h-3.5 w-3.5" />
              <span>Эмодзи</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть панель стикеров"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.08] text-white/80 hover:bg-white/[0.16] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Stickers tab */}
        {tab === 'stickers' && (
          <>
            <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-white/[0.08] px-3 py-2 tg-scroll">
              <button
                type="button"
                onClick={() => {
                  hapticSelection();
                  setActiveSetId('recent');
                  setCurrentDocs(recentDocs);
                }}
                className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-xl px-2.5 text-[11.5px] font-medium cursor-pointer ${
                  activeSetId === 'recent'
                    ? 'bg-[#38BDF8]/25 text-[#7DD3FC] border border-[#38BDF8]/40'
                    : 'bg-white/[0.06] text-[#9CA3AF] border border-transparent'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                <span>Недавние</span>
              </button>
              {sets.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => void handleOpenSet(s)}
                  className={`h-8 max-w-[140px] shrink-0 truncate rounded-xl px-2.5 text-[11.5px] font-medium cursor-pointer ${
                    activeSetId === s.id
                      ? 'bg-[#38BDF8]/25 text-[#7DD3FC] border border-[#38BDF8]/40'
                      : 'bg-white/[0.06] text-[#D1D5DB] border border-transparent'
                  }`}
                >
                  {s.title}
                </button>
              ))}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-3 tg-scroll">
              {loadingSets || loadingDocs ? (
                <div className="flex h-full items-center justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-[#38BDF8]" />
                </div>
              ) : currentDocs.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-[#9CA3AF]">
                  Стикеры не найдены
                </div>
              ) : (
                <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-5">
                  {currentDocs.map((doc) => {
                    const id = doc.id.toString();
                    const src = previews[id];
                    const busy = selectingId === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        disabled={busy}
                        onClick={() => void handlePickDocument(doc, 'sticker')}
                        className="tap-bounce relative flex aspect-square items-center justify-center rounded-2xl bg-white/[0.04] p-1.5 hover:bg-white/[0.1] cursor-pointer"
                      >
                        {src ? (
                          <img
                            src={src}
                            alt=""
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <Loader2 className="h-4 w-4 animate-spin text-white/30" />
                        )}
                        {busy && (
                          <span className="absolute inset-0 flex items-center justify-center rounded-2xl bg-black/50">
                            <Loader2 className="h-5 w-5 animate-spin text-white" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {/* Standard Emoji tab */}
        {tab === 'emoji' && (
          <div className="min-h-0 flex-1 overflow-y-auto p-3 tg-scroll">
            <div className="grid grid-cols-7 gap-2 sm:grid-cols-8">
              {STANDARD_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    onSelectSticker({
                      imageUrl: '',
                      aspectRatio: 1,
                      emoji: em,
                      kind: 'emoji',
                    });
                    onClose();
                  }}
                  className="tap-bounce flex aspect-square items-center justify-center rounded-xl text-[26px] leading-none hover:bg-white/[0.1] cursor-pointer"
                >
                  {em}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
