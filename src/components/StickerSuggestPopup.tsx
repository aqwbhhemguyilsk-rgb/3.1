import React, {useEffect, useMemo, useRef, useState} from 'react';
import type {Api, TelegramClient} from 'teleproto';
import {X} from 'lucide-react';
import {
  downloadStickerDocPreview,
  getCachedStickerPreview,
  type StickerPreviewEntry,
} from '../services/stickerPackService';
import {
  extractStickerThumbDataUrl,
  isAnimatedStickerDocument,
} from '../services/stickerAnimationService';
import {AnimatedStickerView} from './AnimatedStickerView';

interface SuggestedStickerItemProps {
  client: TelegramClient | null;
  doc: Api.Document;
  onSelect: (doc: Api.Document) => void;
}

const SuggestedStickerItem: React.FC<SuggestedStickerItemProps> = React.memo(
  ({client, doc, onSelect}) => {
    const docId = doc.id.toString();
    const isAnimated = isAnimatedStickerDocument(doc);
    const embeddedThumb = useMemo(() => extractStickerThumbDataUrl(doc), [doc]);
    const [preview, setPreview] = useState<StickerPreviewEntry | null>(() =>
      getCachedStickerPreview(docId)
    );
    const buttonRef = useRef<HTMLButtonElement | null>(null);

    useEffect(() => {
      setPreview(getCachedStickerPreview(docId));
    }, [docId]);

    useEffect(() => {
      if (isAnimated || preview || !client) return;
      let cancelled = false;

      const load = () => {
        void downloadStickerDocPreview(client, doc, 'high').then((entry) => {
          if (!cancelled && entry) {
            setPreview(entry);
          }
        });
      };

      const el = buttonRef.current;
      if (!el || typeof IntersectionObserver === 'undefined') {
        load();
        return () => {
          cancelled = true;
        };
      }

      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            load();
            observer.disconnect();
          }
        },
        {rootMargin: '80px'}
      );
      observer.observe(el);

      return () => {
        cancelled = true;
        observer.disconnect();
      };
    }, [client, doc, isAnimated, preview]);

    const fallbackSrc = preview?.url ?? embeddedThumb ?? null;

    return (
      <button
        ref={buttonRef}
        type="button"
        onMouseDown={(e) => {
          // Keep focus/avoid accidental blur flicker before click fires
          e.preventDefault();
        }}
        onClick={() => onSelect(doc)}
        aria-label="Отправить стикер"
        className="tap-bounce flex h-[64px] w-[64px] shrink-0 items-center justify-center rounded-xl p-1 transition-colors hover:bg-white/[0.1] active:bg-white/[0.16] cursor-pointer"
      >
        {isAnimated ? (
          <AnimatedStickerView
            document={doc}
            fallbackUrl={fallbackSrc}
            size={56}
            client={client}
            priority="high"
            quality="preview"
            alt="Стикер"
            className="h-full w-full pointer-events-none select-none"
          />
        ) : preview ? (
          preview.isVideo ? (
            <video
              src={preview.url}
              autoPlay
              loop
              muted
              playsInline
              className="h-full w-full object-contain pointer-events-none select-none"
            />
          ) : (
            <img
              src={preview.url}
              alt="Стикер"
              loading="lazy"
              decoding="async"
              draggable={false}
              className="h-full w-full object-contain pointer-events-none select-none"
            />
          )
        ) : embeddedThumb ? (
          <img
            src={embeddedThumb}
            alt="Стикер"
            decoding="async"
            draggable={false}
            className="h-full w-full object-contain opacity-85 pointer-events-none select-none"
          />
        ) : (
          <div className="h-11 w-11 animate-pulse rounded-xl bg-white/[0.08]" />
        )}
      </button>
    );
  }
);
SuggestedStickerItem.displayName = 'SuggestedStickerItem';

interface StickerSuggestPopupProps {
  client: TelegramClient | null;
  stickers: Api.Document[];
  optimized?: boolean;
  onSelectSticker: (doc: Api.Document) => void;
  onClose: () => void;
}

export const StickerSuggestPopup: React.FC<StickerSuggestPopupProps> = ({
  client,
  stickers,
  optimized = false,
  onSelectSticker,
  onClose,
}) => {
  if (stickers.length === 0) return null;

  return (
    <div
      className={`animate-modal-in mx-auto mb-2 flex max-w-3xl items-center gap-1 rounded-2xl border px-1.5 py-1 shadow-[0_10px_28px_rgba(0,0,0,0.45)] ${
        optimized
          ? 'border-white/[0.12] bg-[#141418]'
          : 'border-white/[0.14] bg-[#0f141e]/90 backdrop-blur-md'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {stickers.map((doc) => (
          <SuggestedStickerItem
            key={doc.id.toString()}
            client={client}
            doc={doc}
            onSelect={onSelectSticker}
          />
        ))}
      </div>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClose}
        aria-label="Скрыть подсказки стикеров"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] hover:bg-white/[0.1] hover:text-white cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
