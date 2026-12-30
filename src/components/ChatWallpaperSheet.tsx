import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Loader2, Moon, RotateCcw, Sun, X} from 'lucide-react';
import {telegramService} from '../services/telegramClient';
import {
  clearChatCustomWallpaper,
  getChatAppearance,
} from '../services/chatAppearanceService';
import {
  fetchPeerAppearanceState,
  fetchTelegramChatThemes,
  getEffectiveChatCloudWallpaper,
  loadChatCloudWallpaper,
  loadGlobalCloudWallpaper,
  normalizeThemeEmoji,
  resetChatWallpaperWithTelegram,
  saveGlobalCloudWallpaper,
  setChatThemeWithTelegram,
  uploadAndSyncCustomChatWallpaper,
  type CloudChatThemeOption,
} from '../services/cloudAppearanceService';
import {buildThemedPatternDataUrl} from '../utils/telegramPattern';
import {pushBackHandler} from '../utils/native';

interface ChatWallpaperSheetProps {
  open: boolean;
  chatId: string;
  chatTitle: string;
  userId?: string;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

export const ChatWallpaperSheet: React.FC<ChatWallpaperSheetProps> = ({
  open,
  chatId,
  chatTitle: _chatTitle,
  userId,
  onClose,
  onNotify,
}) => {
  const [mode, setMode] = useState<'day' | 'night'>('night');
  const [themes, setThemes] = useState<CloudChatThemeOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedEmoticon, setSelectedEmoticon] = useState<string>('');
  const [hasPhotoWallpaper, setHasPhotoWallpaper] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Register Android back button / Escape LIFO handler
  useEffect(() => {
    if (!open) return;
    const unregister = pushBackHandler(() => {
      onCloseRef.current();
      return true;
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      unregister();
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  // Fetch real Telegram chat themes and current peer theme/wallpaper state on open
  useEffect(() => {
    if (!open) return;
    const localAppearance = getChatAppearance(chatId, userId);
    const rawChatWp = loadChatCloudWallpaper(chatId);
    const localChatWp = getEffectiveChatCloudWallpaper(chatId);
    const globalWp = loadGlobalCloudWallpaper();
    const localHasPhoto = Boolean(
      localAppearance.customBgDataUrl ||
        (localChatWp && !localChatWp.themeEmoticon && !localChatWp.isPattern) ||
        (!rawChatWp && globalWp && !globalWp.themeEmoticon)
    );
    setHasPhotoWallpaper(localHasPhoto);
    if (localChatWp?.themeEmoticon) {
      setSelectedEmoticon(localChatWp.themeEmoticon);
      if (typeof localChatWp.isDark === 'boolean') {
        setMode(localChatWp.isDark ? 'night' : 'day');
      }
    } else {
      setSelectedEmoticon('');
    }

    const client = telegramService.getRawClient();
    if (!client) {
      setThemes([]);
      setError('Нет подключения к Telegram');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      fetchTelegramChatThemes(client),
      fetchPeerAppearanceState(client, chatId),
    ])
      .then(([loadedThemes, peerState]) => {
        if (cancelled) return;
        setThemes(loadedThemes);
        setSelectedEmoticon(
          peerState.themeEmoticon ?? localChatWp?.themeEmoticon ?? ''
        );
        const serverPhotoStillActive =
          peerState.hasServerPhotoWallpaper && !rawChatWp?.clearedByUser && !localChatWp?.themeEmoticon;
        setHasPhotoWallpaper(localHasPhoto || serverPhotoStillActive);
        if (loadedThemes.length === 0) {
          setError('Telegram не вернул облачные темы');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof Error && err.message.trim()
            ? err.message
            : 'Не удалось загрузить темы из Telegram'
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, chatId, userId]);

  const handleSelectTheme = useCallback(
    async (theme: CloudChatThemeOption | null) => {
      if (busyKey) return;
      const client = telegramService.getRawClient();
      if (!client) {
        onNotify?.('Нет подключения к Telegram');
        return;
      }

      const key = theme ? theme.id : '__none__';
      setBusyKey(key);
      setError(null);

      try {
        if (!theme) {
          await setChatThemeWithTelegram(client, chatId, '', undefined, undefined, {
            preservePhotoWallpaper: true,
          });
          setSelectedEmoticon('');
          onNotify?.('Тема чата сброшена');
        } else {
          const variant = mode === 'day' ? theme.day : theme.night;
          clearChatCustomWallpaper(chatId, userId);
          await setChatThemeWithTelegram(
            client,
            chatId,
            theme.emoticon,
            variant,
            theme.title
          );
          setSelectedEmoticon(theme.emoticon);
          setHasPhotoWallpaper(false);
          onNotify?.(`Тема «${theme.title}» применена`);
        }
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message
            : 'Не удалось применить тему';
        setError(msg);
        onNotify?.(msg);
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, chatId, mode, onNotify, userId]
  );

  const handleToggleMode = useCallback(() => {
    setMode((prev) => (prev === 'day' ? 'night' : 'day'));
  }, []);

  const handlePickPhoto = useCallback(() => {
    if (busyKey) return;
    fileInputRef.current?.click();
  }, [busyKey]);

  const handleFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;

      const client = telegramService.getRawClient();
      if (!client) {
        onNotify?.('Нет подключения к Telegram');
        return;
      }

      setBusyKey('__upload__');
      setError(null);
      try {
        clearChatCustomWallpaper(chatId, userId);
        await uploadAndSyncCustomChatWallpaper(client, file, {
          peerId: chatId,
          forBoth: false,
          blur: false,
          dim: 20,
        });
        setSelectedEmoticon('');
        setHasPhotoWallpaper(true);
        onNotify?.('Обои чата установлены и синхронизированы');
        onCloseRef.current();
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message
            : 'Не удалось загрузить обои';
        setError(msg);
        onNotify?.(msg);
      } finally {
        setBusyKey(null);
      }
    },
    [chatId, onNotify, userId]
  );

  const handleResetWallpaper = useCallback(async () => {
    if (busyKey) return;
    const client = telegramService.getRawClient();

    setBusyKey('__delete__');
    setError(null);

    let clearedAny = false;
    let lastError: unknown = null;

    // 1. Always clear local custom photo wallpaper/preset for this chat
    const localAppearance = getChatAppearance(chatId, userId);
    if (localAppearance.customBgDataUrl || localAppearance.bgPreset !== 'default') {
      clearChatCustomWallpaper(chatId, userId);
      clearedAny = true;
    }

    // 2. If no per-chat wallpaper/theme exists and a global wallpaper is showing, clear it too
    const hadLocalChatWp = Boolean(getEffectiveChatCloudWallpaper(chatId));
    const hadGlobalWp = Boolean(loadGlobalCloudWallpaper());
    if (!hadLocalChatWp && hadGlobalWp) {
      saveGlobalCloudWallpaper(null);
      clearedAny = true;
    }

    // 3. Revert server-side photo wallpaper and theme on Telegram
    if (client) {
      try {
        await resetChatWallpaperWithTelegram(client, chatId);
        clearedAny = true;
      } catch (err) {
        lastError = err;
      }

      try {
        await setChatThemeWithTelegram(client, chatId, '');
        clearedAny = true;
      } catch (err) {
        lastError = err;
      }
    } else if (!clearedAny) {
      setBusyKey(null);
      onNotify?.('Нет подключения к Telegram');
      return;
    }

    setBusyKey(null);

    if (clearedAny) {
      setSelectedEmoticon('');
      setHasPhotoWallpaper(false);
      onNotify?.('Обои и тема сброшены');
      onCloseRef.current();
    } else {
      const msg =
        lastError instanceof Error && lastError.message.trim()
          ? lastError.message
          : 'Не удалось сбросить обои';
      setError(msg);
      onNotify?.(msg);
    }
  }, [busyKey, chatId, onNotify, userId]);

  if (!open) return null;

  const isDay = mode === 'day';
  const activeBorderCls = isDay
    ? 'ring-2 ring-[#2B9AF3]'
    : 'ring-2 ring-white/75';

  return (
    <div
      className="fixed inset-0 z-[135] flex items-end justify-center bg-black/55 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="w-full max-w-[440px] rounded-t-[28px] border border-white/[0.12] bg-[#1c1c1f]/95 px-4 pt-3.5 shadow-[0_-12px_48px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-2xl sm:rounded-[28px]"
        style={{paddingBottom: 'max(18px, env(safe-area-inset-bottom))'}}
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFileChange}
        />

        {/* Header */}
        <div className="mb-3.5 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.18] bg-white/[0.08] text-white/90 shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.3)] backdrop-blur-xl transition active:scale-95 hover:bg-white/[0.14] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>

          <h2 className="text-[17px] font-semibold tracking-tight text-white">
            Обои и тема
          </h2>

          <button
            type="button"
            onClick={handleToggleMode}
            aria-label={isDay ? 'Переключить на ночной вид' : 'Переключить на дневной вид'}
            title={isDay ? 'Ночной вид тем' : 'Дневной вид тем'}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.18] bg-white/[0.08] text-white/90 shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.3)] backdrop-blur-xl transition active:scale-95 hover:bg-white/[0.14] cursor-pointer"
          >
            {isDay ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>
        </div>

        {/* Horizontal theme cards */}
        <div className="tg-no-scrollbar -mx-1 flex gap-2.5 overflow-x-auto px-1 pb-2 pt-1">
          {/* Card 0: No Theme */}
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => void handleSelectTheme(null)}
            className={`relative flex h-[116px] w-[80px] shrink-0 flex-col items-center justify-center gap-2 rounded-[18px] bg-black transition active:scale-[0.97] disabled:opacity-70 cursor-pointer ${
              selectedEmoticon === ''
                ? activeBorderCls
                : 'border border-white/[0.14]'
            }`}
          >
            <span
              className={`text-center text-[13.5px] font-semibold leading-tight ${
                isDay && selectedEmoticon === ''
                  ? 'text-[#3b9bf3]'
                  : 'text-[#b5b5bb]'
              }`}
            >
              Без
              <br />
              темы
            </span>
            <X className="h-6 w-6 stroke-[3.2] text-[#ef4444]" />
            {busyKey === '__none__' && (
              <div className="absolute inset-0 flex items-center justify-center rounded-[18px] bg-black/55">
                <Loader2 className="h-5 w-5 animate-spin text-white" />
              </div>
            )}
          </button>

          {loading ? (
            <>
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-[116px] w-[80px] shrink-0 animate-pulse rounded-[18px] border border-white/[0.08] bg-white/[0.06]"
                />
              ))}
            </>
          ) : (
            themes.map((theme) => {
              const variant = isDay ? theme.day : theme.night;
              const isSelected =
                Boolean(selectedEmoticon) &&
                normalizeThemeEmoji(selectedEmoticon) === normalizeThemeEmoji(theme.emoticon);
              const isCardBusy = busyKey === theme.id;
              const patternUrl = buildThemedPatternDataUrl({
                emoticon: theme.emoticon,
                title: theme.title,
                strokeColor: isDay ? '#0f172a' : variant.accentHex,
                strokeWidth: 2.1,
              });

              return (
                <button
                  key={theme.id}
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleSelectTheme(theme)}
                  title={theme.title}
                  className={`relative flex h-[116px] w-[80px] shrink-0 flex-col justify-between overflow-hidden rounded-[18px] p-2 transition active:scale-[0.97] disabled:opacity-70 cursor-pointer ${
                    isSelected
                      ? activeBorderCls
                      : 'border border-white/[0.10]'
                  }`}
                  style={{
                    background: variant.bgCss,
                  }}
                >
                  {/* Themed Telegram-style doodle wallpaper pattern */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{
                      backgroundImage: `url("${patternUrl}")`,
                      backgroundSize: '96px 96px',
                      backgroundRepeat: 'repeat',
                      opacity: isDay ? 0.22 : 0.38,
                    }}
                  />

                  {/* Top mini outgoing bubble */}
                  <div className="relative z-10 flex w-full flex-col gap-1.5 pt-0.5">
                    <div
                      className="h-[24px] w-[46px] self-end rounded-full shadow-sm"
                      style={{
                        background: isDay
                          ? 'linear-gradient(135deg, rgba(255,255,255,0.92) 0%, rgba(255,255,255,0.72) 100%)'
                          : variant.outBubbleCss,
                        boxShadow: isDay
                          ? 'inset 0 0 0 1px rgba(0,0,0,0.06), 0 2px 6px rgba(0,0,0,0.08)'
                          : '0 2px 8px rgba(0,0,0,0.35)',
                      }}
                    />
                    {/* Middle mini incoming bubble */}
                    <div
                      className="h-[24px] w-[46px] self-start rounded-full shadow-sm"
                      style={{
                        background: variant.inBubbleBg,
                        boxShadow: isDay
                          ? '0 2px 6px rgba(0,0,0,0.10)'
                          : 'inset 0 0 0 1px rgba(255,255,255,0.06)',
                      }}
                    />
                  </div>

                  {/* Theme emoticon */}
                  <span className="relative z-10 self-center pb-0.5 text-[22px] leading-none drop-shadow">
                    {theme.emoticon}
                  </span>

                  {isCardBusy && (
                    <div className="absolute inset-0 z-20 flex items-center justify-center rounded-[18px] bg-black/55">
                      <Loader2 className="h-5 w-5 animate-spin text-white" />
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>

        {error && (
          <div className="mt-2 rounded-2xl border border-rose-400/25 bg-rose-500/12 px-3 py-2 text-center text-[12px] text-rose-200">
            {error}
          </div>
        )}

        {/* Action pills */}
        <div className="mt-3.5 space-y-2.5">
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={handlePickPhoto}
            className={`flex h-[52px] w-full items-center justify-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.09] text-[16px] font-semibold transition active:scale-[0.99] hover:bg-white/[0.13] disabled:opacity-60 cursor-pointer ${
              isDay ? 'text-[#3b9bf3]' : 'text-[#d4d4d8]'
            }`}
          >
            {busyKey === '__upload__' ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Загрузка…</span>
              </>
            ) : (
              <span>{hasPhotoWallpaper ? 'Выбрать другое фото' : 'Выбрать фото на обои'}</span>
            )}
          </button>

          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => void handleResetWallpaper()}
            className="flex h-[52px] w-full items-center justify-center gap-2 rounded-full border border-[#ff453a]/15 bg-[#3a2022] text-[16px] font-semibold text-[#ff5a52] transition active:scale-[0.99] hover:bg-[#482629] disabled:opacity-60 cursor-pointer"
          >
            {busyKey === '__delete__' ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Сброс…</span>
              </>
            ) : (
              <>
                <RotateCcw className="h-4 w-4" />
                <span>Сбросить обои</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
