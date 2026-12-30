import React, {useEffect, useState} from 'react';
import ReactDOM from 'react-dom';
import {Api, TelegramClient} from 'teleproto';
import {Check, Loader2, Lock, Plus, Trash2, X} from 'lucide-react';
import {
  fetchStickerPackByInput,
  installStickerPack,
  uninstallStickerPack,
  type LoadedStickerPack,
} from '../services/stickerPackService';
import {
  formatEmojiCount,
  registerCustomEmojiDocument,
  requestCustomEmojiMeta,
} from '../services/customEmojiService';
import {AnimatedCustomEmoji} from './AnimatedCustomEmoji';
import {hapticImpactLight, hapticSelection, pushBackHandler} from '../utils/native';
import {useSheetDragToDismiss} from '../utils/useSheetDragToDismiss';

export interface SelectedCustomEmojiItem {
  documentId: string;
  alt: string;
  isFree: boolean;
}

interface EmojiPackModalProps {
  isOpen: boolean;
  client: TelegramClient | null;
  documentId?: string | null;
  stickerset?: Api.TypeInputStickerSet | null;
  canWrite: boolean;
  isPremium: boolean;
  isSavedChat: boolean;
  onClose: () => void;
  onSelectEmoji?: (item: SelectedCustomEmojiItem) => void;
  onRequirePremium?: () => void;
  onPackChanged?: (pack: LoadedStickerPack) => void;
  onNotify?: (msg: string) => void;
}

export const EmojiPackModal: React.FC<EmojiPackModalProps> = ({
  isOpen,
  client,
  documentId,
  stickerset,
  canWrite,
  isPremium,
  isSavedChat,
  onClose,
  onSelectEmoji,
  onRequirePremium,
  onPackChanged,
  onNotify,
}) => {
  const {sheetRef, backdropRef, dragHandleProps} = useSheetDragToDismiss({
    onClose,
    resetKey: isOpen,
  });
  const [pack, setPack] = useState<LoadedStickerPack | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const removeBack = pushBackHandler(() => {
      onClose();
      return true;
    });

    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
      removeBack();
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !client || (!stickerset && !documentId)) {
      setPack(null);
      setError(null);
      setLoading(false);
      setJustInstalled(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setPack(null);
    setJustInstalled(false);

    const load = async () => {
      try {
        let targetSet = stickerset ?? null;
        if (!targetSet && documentId) {
          const meta = await requestCustomEmojiMeta(client, documentId);
          targetSet = meta?.stickerset ?? null;
        }
        if (cancelled) return;
        if (!targetSet) {
          setError('Не удалось определить набор эмодзи');
          return;
        }
        const loaded = await fetchStickerPackByInput(client, targetSet);
        if (cancelled) return;
        if (!loaded) {
          setError('Набор эмодзи недоступен');
          return;
        }
        for (const doc of loaded.stickers) {
          registerCustomEmojiDocument(doc);
        }
        setPack(loaded);
      } catch {
        if (!cancelled) {
          setError('Не удалось загрузить набор эмодзи');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [isOpen, client, stickerset, documentId]);

  if (!isOpen || (!stickerset && !documentId)) return null;

  const handleEmojiTap = (doc: Api.Document) => {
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

    if (!canWrite) {
      hapticImpactLight();
      onNotify?.('В этом чате нельзя отправлять сообщения');
      return;
    }

    const locked = !isPremium && !isSavedChat && !isFree;
    if (locked) {
      hapticImpactLight();
      onRequirePremium?.();
      return;
    }

    hapticSelection();
    onSelectEmoji?.({documentId: id, alt, isFree});
    onClose();
  };

  const handleToggleInstall = async () => {
    if (!client || !pack || actionBusy) return;
    hapticSelection();
    setActionBusy(true);
    try {
      if (pack.installed) {
        await uninstallStickerPack(client, pack.inputStickerSet);
        const updated: LoadedStickerPack = {...pack, installed: false};
        setPack(updated);
        setJustInstalled(false);
        onPackChanged?.(updated);
        onNotify?.('Набор эмодзи удалён');
      } else {
        await installStickerPack(client, pack.inputStickerSet);
        const updated: LoadedStickerPack = {...pack, installed: true};
        setPack(updated);
        setJustInstalled(true);
        onPackChanged?.(updated);
        onNotify?.('Набор эмодзи добавлен');
      }
    } catch {
      onNotify?.(
        pack.installed ? 'Не удалось удалить набор эмодзи' : 'Не удалось добавить набор эмодзи'
      );
    } finally {
      setActionBusy(false);
    }
  };

  return ReactDOM.createPortal(
    <div
      ref={backdropRef}
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-black/70 backdrop-blur-sm animate-backdrop-in sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={pack ? pack.title : 'Набор эмодзи'}
        onClick={(e) => e.stopPropagation()}
        className="glass-card animate-modal-in flex max-h-[82vh] w-full flex-col overflow-hidden rounded-t-3xl border border-white/[0.12] bg-[#0b1322]/95 shadow-[0_24px_80px_rgba(0,0,0,0.65)] sm:max-h-[76vh] sm:max-w-md sm:rounded-3xl"
      >
        <div
          {...dragHandleProps}
          role="button"
          tabIndex={-1}
          aria-label="Потяните вниз, чтобы закрыть"
          className="group flex shrink-0 justify-center pt-2.5 pb-1.5 touch-none select-none cursor-grab active:cursor-grabbing sm:hidden"
        >
          <span className="h-[4px] w-10 rounded-full bg-white/30 transition-all duration-150 group-active:scale-x-110 group-active:bg-white/60" />
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[16px] font-semibold text-[#F3F4F6]">
              {pack ? pack.title : 'Премиум-эмодзи'}
            </h3>
            <p className="mt-0.5 truncate text-[12px] text-[#9CA3AF]">
              {pack ? formatEmojiCount(pack.count) : loading ? 'Загрузка набора…' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть набор эмодзи"
            className="dark-glass-btn tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#D1D5DB] active:bg-white/[0.14] md:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-3 tg-scroll">
          {loading ? (
            <div className="flex min-h-[220px] flex-col items-center justify-center gap-2.5 text-[#9CA3AF]">
              <Loader2 className="h-6 w-6 animate-spin text-[#38BDF8]" />
              <span className="text-xs">Загрузка эмодзи…</span>
            </div>
          ) : error || !pack ? (
            <div className="flex min-h-[180px] items-center justify-center px-4 text-center text-sm text-[#9CA3AF]">
              {error || 'Набор эмодзи недоступен'}
            </div>
          ) : pack.stickers.length === 0 ? (
            <div className="flex min-h-[180px] items-center justify-center text-sm text-[#9CA3AF]">
              В этом наборе нет эмодзи
            </div>
          ) : (
            <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-7">
              {pack.stickers.map((doc) => {
                const docId = doc.id.toString();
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
                    key={docId}
                    type="button"
                    onClick={() => handleEmojiTap(doc)}
                    title={locked ? 'Требуется Telegram Premium' : `Вставить ${alt}`}
                    aria-label={locked ? 'Платный эмодзи' : `Эмодзи ${alt}`}
                    className="tap-bounce relative flex aspect-square items-center justify-center rounded-xl p-1 transition-colors active:bg-white/[0.14] md:hover:bg-white/[0.08] cursor-pointer"
                  >
                    <AnimatedCustomEmoji
                      documentId={docId}
                      fallback={alt}
                      size={32}
                      animate={false}
                      priority="high"
                      lazy
                    />
                    {locked && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0.5 right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-black/75 text-sky-300 ring-1 ring-white/20"
                      >
                        <Lock className="h-2 w-2" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {pack && !loading && (
          <div className="shrink-0 border-t border-white/[0.08] px-4 py-3 safe-pb">
            {pack.installed ? (
              <div className="flex flex-col gap-2">
                {justInstalled && (
                  <div className="flex items-center justify-center gap-1.5 text-[12px] font-medium text-emerald-300">
                    <Check className="h-3.5 w-3.5" />
                    <span>Добавлено</span>
                  </div>
                )}
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleToggleInstall()}
                  className="dark-glass-btn tap-bounce flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border-red-500/35 bg-red-500/12 px-4 text-[14px] font-semibold text-red-300 active:bg-red-500/20 disabled:opacity-60 cursor-pointer"
                >
                  {actionBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin text-red-300" />
                  ) : (
                    <>
                      <Trash2 className="h-[17px] w-[17px] shrink-0 text-red-400" />
                      <span>Удалить эмодзи ({pack.count})</span>
                    </>
                  )}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleToggleInstall()}
                className="glass-btn-accent tap-bounce flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-[14px] font-semibold text-white disabled:opacity-60 cursor-pointer"
              >
                {actionBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <Plus className="h-[18px] w-[18px] shrink-0" />
                    <span>Добавить эмодзи ({pack.count})</span>
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
