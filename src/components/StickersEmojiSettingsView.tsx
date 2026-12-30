import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Api, type TelegramClient} from 'teleproto';
import bigInt from 'big-integer';
import {
  Heart,
  Loader2,
  Play,
  RefreshCw,
  Smile,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import {telegramService} from '../services/telegramClient';
import {
  downloadStickerDocPreview,
  fetchFavedStickers,
  formatStickerCount,
  getCachedStickerPreview,
  subscribeFavedStickersChanged,
  subscribeStickerSetsChanged,
  toggleFaveSticker,
  uninstallStickerPack,
  type StickerPreviewEntry,
} from '../services/stickerPackService';
import {
  extractStickerThumbDataUrl,
  isAnimatedStickerDocument,
} from '../services/stickerAnimationService';
import {useDefaultDoubleTapReaction} from '../utils/defaultReactionSettings';
import {
  loadStickerEmojiPrefs,
  saveStickerEmojiPrefs,
  type StickerEmojiPrefs,
} from '../utils/settingsPrefs';
import {hapticSelection, pushBackHandler} from '../utils/native';
import {AnimatedStickerView} from './AnimatedStickerView';
import {
  TgBadge,
  TgSettingsGroup,
  TgSettingsRow,
  TgSettingsToggleRow,
  TgSubViewShell,
} from './settings/SettingsPrimitives';

interface InstalledPackItem {
  id: string;
  accessHash: bigInt.BigInteger;
  title: string;
  shortName: string;
  count: number;
}

type StickersSubView = 'main' | 'favorites' | 'emojiPacks';

function formatEmojiCount(count: number): string {
  return `${count} эмодзи`;
}

interface FavoriteStickerTileProps {
  client: TelegramClient | null;
  doc: Api.Document;
  busy: boolean;
  onUnfave: (doc: Api.Document) => void;
}

const FavoriteStickerTile: React.FC<FavoriteStickerTileProps> = React.memo(
  ({client, doc, busy, onUnfave}) => {
    const docId = doc.id.toString();
    const isAnimated = isAnimatedStickerDocument(doc);
    const embeddedThumb = useMemo(() => extractStickerThumbDataUrl(doc), [doc]);
    const [preview, setPreview] = useState<StickerPreviewEntry | null>(() =>
      getCachedStickerPreview(docId)
    );
    const tileRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
      setPreview(getCachedStickerPreview(docId));
    }, [docId]);

    useEffect(() => {
      if (isAnimated || preview || !client) return;
      let cancelled = false;

      const load = () => {
        void downloadStickerDocPreview(client, doc, 'normal').then((entry) => {
          if (!cancelled && entry) {
            setPreview(entry);
          }
        });
      };

      const el = tileRef.current;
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
        {rootMargin: '120px'}
      );
      observer.observe(el);

      return () => {
        cancelled = true;
        observer.disconnect();
      };
    }, [client, doc, isAnimated, preview]);

    const fallbackSrc = preview?.url ?? embeddedThumb ?? null;

    return (
      <div
        ref={tileRef}
        className="group relative flex aspect-square items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.03] p-2"
      >
        {isAnimated ? (
          <AnimatedStickerView
            document={doc}
            fallbackUrl={fallbackSrc}
            size={68}
            client={client}
            priority="normal"
            quality="preview"
            alt="Избранный стикер"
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
              alt="Избранный стикер"
              loading="lazy"
              decoding="async"
              draggable={false}
              className="h-full w-full object-contain pointer-events-none select-none"
            />
          )
        ) : embeddedThumb ? (
          <img
            src={embeddedThumb}
            alt="Избранный стикер"
            decoding="async"
            draggable={false}
            className="h-full w-full object-contain opacity-80 pointer-events-none select-none"
          />
        ) : (
          <div className="h-12 w-12 animate-pulse rounded-xl bg-white/[0.06]" />
        )}

        <button
          type="button"
          disabled={busy}
          onClick={() => onUnfave(doc)}
          aria-label="Убрать из избранного"
          title="Убрать из избранного"
          className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border border-white/15 bg-black/70 text-[#E5E7EB] transition-colors hover:bg-red-500/80 hover:text-white disabled:opacity-50 cursor-pointer"
        >
          {busy ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Trash2 className="h-3 w-3" />
          )}
        </button>
      </div>
    );
  }
);
FavoriteStickerTile.displayName = 'FavoriteStickerTile';

interface StickersEmojiSettingsViewProps {
  onBack: () => void;
  onOpenAppearance: () => void;
  onNotify?: (msg: string) => void;
}

export const StickersEmojiSettingsView: React.FC<StickersEmojiSettingsViewProps> = ({
  onBack,
  onOpenAppearance,
  onNotify,
}) => {
  const quickReaction = useDefaultDoubleTapReaction();
  const [subView, setSubView] = useState<StickersSubView>('main');
  const [prefs, setPrefs] = useState<StickerEmojiPrefs>(() => loadStickerEmojiPrefs());
  const [packs, setPacks] = useState<InstalledPackItem[]>([]);
  const [favedDocs, setFavedDocs] = useState<Api.Document[]>([]);
  const [emojiPacks, setEmojiPacks] = useState<InstalledPackItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [unfavingId, setUnfavingId] = useState<string | null>(null);

  const client = telegramService.getRawClient();

  const loadData = useCallback(async (forceRefresh = false) => {
    const rawClient = telegramService.getRawClient();
    if (!rawClient) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [allStickersRes, loadedFaved, emojiRes] = await Promise.all([
        rawClient.invoke(new Api.messages.GetAllStickers({hash: bigInt(0)})).catch(() => null),
        fetchFavedStickers(rawClient, forceRefresh).catch(() => []),
        rawClient.invoke(new Api.messages.GetEmojiStickers({hash: bigInt(0)})).catch(() => null),
      ]);

      if (allStickersRes instanceof Api.messages.AllStickers) {
        setPacks(
          allStickersRes.sets.map((s) => ({
            id: s.id.toString(),
            accessHash: s.accessHash,
            title: s.title,
            shortName: s.shortName,
            count: s.count,
          }))
        );
      }

      setFavedDocs(loadedFaved);

      if (emojiRes instanceof Api.messages.AllStickers) {
        setEmojiPacks(
          emojiRes.sets.map((s) => ({
            id: s.id.toString(),
            accessHash: s.accessHash,
            title: s.title,
            shortName: s.shortName,
            count: s.count,
          }))
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
    const unsubFaved = subscribeFavedStickersChanged((docs) => {
      setFavedDocs(docs);
    });
    const unsubSets = subscribeStickerSetsChanged(() => {
      void loadData(false);
    });
    return () => {
      unsubFaved();
      unsubSets();
    };
  }, [loadData]);

  useEffect(() => {
    if (subView === 'main') return;
    return pushBackHandler(() => {
      setConfirmDeleteId(null);
      setSubView('main');
      return true;
    });
  }, [subView]);

  const updatePrefs = (patch: Partial<StickerEmojiPrefs>) => {
    setPrefs((curr) => {
      const next = {...curr, ...patch};
      saveStickerEmojiPrefs(next);
      return next;
    });
  };

  const handleUninstallPack = async (pack: InstalledPackItem, isEmojiPack: boolean) => {
    const rawClient = telegramService.getRawClient();
    if (!rawClient || removingId) return;
    setRemovingId(pack.id);
    try {
      await uninstallStickerPack(
        rawClient,
        new Api.InputStickerSetID({
          id: bigInt(pack.id),
          accessHash: pack.accessHash,
        })
      );
      if (isEmojiPack) {
        setEmojiPacks((curr) => curr.filter((p) => p.id !== pack.id));
        onNotify?.(`Набор эмодзи «${pack.title}» удалён`);
      } else {
        setPacks((curr) => curr.filter((p) => p.id !== pack.id));
        onNotify?.(`Набор «${pack.title}» удалён`);
      }
      setConfirmDeleteId(null);
    } catch (err) {
      onNotify?.(
        err instanceof Error && err.message
          ? err.message
          : isEmojiPack
            ? 'Не удалось удалить набор эмодзи'
            : 'Не удалось удалить стикерпак'
      );
    } finally {
      setRemovingId(null);
    }
  };

  const handleUnfaveSticker = useCallback(
    async (doc: Api.Document) => {
      const rawClient = telegramService.getRawClient();
      const docId = doc.id.toString();
      if (!rawClient || unfavingId) return;
      hapticSelection();
      setUnfavingId(docId);
      try {
        await toggleFaveSticker(rawClient, doc, true);
        setFavedDocs((curr) => curr.filter((d) => d.id.toString() !== docId));
        onNotify?.('Стикер убран из избранного');
      } catch (err) {
        onNotify?.(
          err instanceof Error && err.message
            ? err.message
            : 'Не удалось убрать стикер из избранного'
        );
      } finally {
        setUnfavingId(null);
      }
    },
    [onNotify, unfavingId]
  );

  const renderRefreshButton = (label: string) => (
    <button
      type="button"
      onClick={() => void loadData(true)}
      disabled={loading}
      aria-label={label}
      className="dark-glass-btn tap-bounce flex h-9 w-9 items-center justify-center rounded-xl text-[#D1D5DB] disabled:opacity-50 cursor-pointer"
    >
      <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
    </button>
  );

  if (subView === 'favorites') {
    return (
      <TgSubViewShell
        title="Избранные стикеры"
        onBack={() => {
          setConfirmDeleteId(null);
          setSubView('main');
        }}
        rightSlot={renderRefreshButton('Обновить избранные стикеры')}
      >
        <TgSettingsGroup
          title={`Избранное${favedDocs.length > 0 ? ` (${favedDocs.length})` : ''}`}
          footer="Нажмите на корзину в углу стикера, чтобы убрать его из избранного."
        >
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-[12.5px] text-[#9CA3AF]">
              <Loader2 className="h-4 w-4 animate-spin text-[#7DD3FC]" />
              <span>Загрузка избранных стикеров…</span>
            </div>
          ) : favedDocs.length === 0 ? (
            <div className="px-4 py-10 text-center text-[13px] text-[#9CA3AF]">
              У вас пока нет избранных стикеров
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 p-3 sm:grid-cols-4">
              {favedDocs.map((doc) => {
                const docId = doc.id.toString();
                return (
                  <FavoriteStickerTile
                    key={docId}
                    client={client}
                    doc={doc}
                    busy={unfavingId === docId}
                    onUnfave={(target) => void handleUnfaveSticker(target)}
                  />
                );
              })}
            </div>
          )}
        </TgSettingsGroup>
      </TgSubViewShell>
    );
  }

  if (subView === 'emojiPacks') {
    return (
      <TgSubViewShell
        title="Наборы эмодзи"
        onBack={() => {
          setConfirmDeleteId(null);
          setSubView('main');
        }}
        rightSlot={renderRefreshButton('Обновить наборы эмодзи')}
      >
        <TgSettingsGroup
          title={`Установленные наборы эмодзи${emojiPacks.length > 0 ? ` (${emojiPacks.length})` : ''}`}
          footer="Список синхронизирован напрямую с вашим аккаунтом Telegram."
        >
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-[12.5px] text-[#9CA3AF]">
              <Loader2 className="h-4 w-4 animate-spin text-[#7DD3FC]" />
              <span>Загрузка наборов эмодзи…</span>
            </div>
          ) : emojiPacks.length === 0 ? (
            <div className="px-4 py-10 text-center text-[13px] text-[#9CA3AF]">
              У вас пока нет установленных наборов эмодзи
            </div>
          ) : (
            emojiPacks.map((pack) => {
              const confirming = confirmDeleteId === pack.id;
              const removing = removingId === pack.id;
              return (
                <div
                  key={pack.id}
                  className="relative px-3.5 py-2.5 tg-settings-divider-item"
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <TgBadge color="premium">
                        <Sparkles className="h-[17px] w-[17px]" />
                      </TgBadge>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14px] font-medium text-[#F3F4F6]">
                          {pack.title}
                        </div>
                        <div className="truncate text-[11.5px] text-[#8E95A2]">
                          {formatEmojiCount(pack.count)} · t.me/addemoji/{pack.shortName}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setConfirmDeleteId(confirming ? null : pack.id);
                      }}
                      aria-label={`Удалить ${pack.title}`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-red-500/15 hover:text-red-300 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {confirming && (
                    <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-3 py-2">
                      <span className="truncate text-[12px] text-red-100">
                        Удалить набор «{pack.title}»?
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11.5px] font-medium text-[#E5E7EB] cursor-pointer"
                        >
                          Отмена
                        </button>
                        <button
                          type="button"
                          disabled={removing}
                          onClick={() => void handleUninstallPack(pack, true)}
                          className="flex min-w-[66px] items-center justify-center rounded-lg bg-red-500 px-2.5 py-1 text-[11.5px] font-semibold text-white disabled:opacity-60 cursor-pointer"
                        >
                          {removing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Удалить'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </TgSettingsGroup>
      </TgSubViewShell>
    );
  }

  return (
    <TgSubViewShell
      title="Стикеры и эмодзи"
      onBack={onBack}
      rightSlot={renderRefreshButton('Обновить наборы')}
    >
      <TgSettingsGroup title="Реакции и отображение">
        <TgSettingsRow
          badge={
            <TgBadge color="pink">
              <Heart className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Быстрая реакция"
          subtitle="Двойное нажатие на сообщение"
          value={quickReaction}
          showChevron
          onClick={onOpenAppearance}
        />
        <TgSettingsToggleRow
          badge={
            <TgBadge color="orange">
              <Smile className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Крупные эмодзи"
          subtitle="Увеличивать одиночные эмодзи в чатах"
          checked={prefs.largeEmoji}
          onToggle={() => updatePrefs({largeEmoji: !prefs.largeEmoji})}
        />
        <TgSettingsToggleRow
          badge={
            <TgBadge color="blue">
              <Play className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Автозапуск анимаций"
          subtitle="Проигрывать анимированные стикеры и эмодзи"
          checked={prefs.autoplayAnimated}
          onToggle={() => updatePrefs({autoplayAnimated: !prefs.autoplayAnimated})}
        />
        <TgSettingsToggleRow
          badge={
            <TgBadge color="purple">
              <Sparkles className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Подсказки стикеров по эмодзи"
          checked={prefs.suggestByEmoji}
          onToggle={() => updatePrefs({suggestByEmoji: !prefs.suggestByEmoji})}
        />
        <TgSettingsToggleRow
          badge={
            <TgBadge color="green">
              <RefreshCw className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Зацикливать стикеры"
          checked={prefs.loopStickers}
          onToggle={() => updatePrefs({loopStickers: !prefs.loopStickers})}
        />
      </TgSettingsGroup>

      <TgSettingsGroup title="Сводка">
        <TgSettingsRow
          badge={
            <TgBadge color="gold">
              <Star className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Избранные стикеры"
          value={loading ? '…' : favedDocs.length}
          showChevron
          onClick={() => {
            hapticSelection();
            setConfirmDeleteId(null);
            setSubView('favorites');
          }}
        />
        <TgSettingsRow
          badge={
            <TgBadge color="premium">
              <Sparkles className="h-[17px] w-[17px]" />
            </TgBadge>
          }
          title="Наборы эмодзи"
          value={loading ? '…' : emojiPacks.length}
          showChevron
          onClick={() => {
            hapticSelection();
            setConfirmDeleteId(null);
            setSubView('emojiPacks');
          }}
        />
      </TgSettingsGroup>

      <TgSettingsGroup
        title={`Установленные стикерпаки${packs.length > 0 ? ` (${packs.length})` : ''}`}
        footer="Список синхронизирован напрямую с вашим аккаунтом Telegram."
      >
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-[12.5px] text-[#9CA3AF]">
            <Loader2 className="h-4 w-4 animate-spin text-[#7DD3FC]" />
            <span>Загрузка наборов…</span>
          </div>
        ) : packs.length === 0 ? (
          <div className="px-4 py-8 text-center text-[13px] text-[#9CA3AF]">
            У вас пока нет установленных стикерпаков
          </div>
        ) : (
          packs.map((pack) => {
            const confirming = confirmDeleteId === pack.id;
            const removing = removingId === pack.id;
            return (
              <div
                key={pack.id}
                className="relative px-3.5 py-2.5 tg-settings-divider-item"
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <TgBadge color="pink">
                      <Smile className="h-[17px] w-[17px]" />
                    </TgBadge>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-medium text-[#F3F4F6]">
                        {pack.title}
                      </div>
                      <div className="truncate text-[11.5px] text-[#8E95A2]">
                        {formatStickerCount(pack.count)} · t.me/addstickers/{pack.shortName}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setConfirmDeleteId(confirming ? null : pack.id);
                    }}
                    aria-label={`Удалить ${pack.title}`}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-red-500/15 hover:text-red-300 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                {confirming && (
                  <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-3 py-2">
                    <span className="truncate text-[12px] text-red-100">
                      Удалить набор «{pack.title}»?
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11.5px] font-medium text-[#E5E7EB] cursor-pointer"
                      >
                        Отмена
                      </button>
                      <button
                        type="button"
                        disabled={removing}
                        onClick={() => void handleUninstallPack(pack, false)}
                        className="flex min-w-[66px] items-center justify-center rounded-lg bg-red-500 px-2.5 py-1 text-[11.5px] font-semibold text-white disabled:opacity-60 cursor-pointer"
                      >
                        {removing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Удалить'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </TgSettingsGroup>
    </TgSubViewShell>
  );
};
