import React, {useEffect, useRef, useState} from 'react';
import {Check, Cloud, ImagePlus, Loader2, Palette, RotateCcw} from 'lucide-react';
import {telegramService} from '../services/telegramClient';
import {
  downloadWallpaperImageUrl,
  fetchCloudThemes,
  fetchCloudWallpapers,
  loadChatCloudWallpaper,
  loadGlobalCloudWallpaper,
  resetChatWallpaperWithTelegram,
  saveCloudAccentHex,
  saveGlobalCloudWallpaper,
  syncChatWallpaperWithTelegram,
  uploadAndSyncCustomChatWallpaper,
  type CloudThemeItem,
  type CloudWallpaperItem,
} from '../services/cloudAppearanceService';
import {hapticSelection} from '../utils/native';

interface CloudAppearanceSectionProps {
  activeChatId?: string | null;
  allowForBoth?: boolean;
  compact?: boolean;
  onWallpaperSynced?: () => void;
  onNotify?: (msg: string) => void;
}

export const CloudAppearanceSection: React.FC<CloudAppearanceSectionProps> = ({
  activeChatId,
  allowForBoth = false,
  compact = false,
  onWallpaperSynced,
  onNotify,
}) => {
  const [wallpapers, setWallpapers] = useState<CloudWallpaperItem[]>([]);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [themes, setThemes] = useState<CloudThemeItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [uploadingCustom, setUploadingCustom] = useState(false);
  const [forBoth, setForBoth] = useState(false);
  const [selectedWpId, setSelectedWpId] = useState<string | null>(() => {
    const chatWp = activeChatId ? loadChatCloudWallpaper(activeChatId) : null;
    return chatWp?.id ?? loadGlobalCloudWallpaper()?.id ?? null;
  });
  const [selectedThemeId, setSelectedThemeId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const customFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const chatWp = activeChatId ? loadChatCloudWallpaper(activeChatId) : null;
    setSelectedWpId(chatWp?.id ?? loadGlobalCloudWallpaper()?.id ?? null);
  }, [activeChatId]);

  const loadCloudData = async () => {
    const client = telegramService.getRawClient();
    if (!client) return;
    setLoading(true);
    setError(null);
    try {
      const [wps, thms] = await Promise.all([
        fetchCloudWallpapers(client),
        compact ? Promise.resolve([]) : fetchCloudThemes(client),
      ]);
      setWallpapers(wps);
      setThemes(thms);

      // Load real Telegram wallpaper previews asynchronously in small batches
      const docWps = wps.filter((w) => w.hasDocument && w.rawWallpaper && !w.imageUrl).slice(0, 12);
      for (const wp of docWps) {
        if (!wp.rawWallpaper) continue;
        void downloadWallpaperImageUrl(client, wp.rawWallpaper, true).then((url) => {
          if (!url) return;
          setThumbUrls((prev) => ({...prev, [wp.id]: url}));
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить облачные темы и обои');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCloudData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleApplyWallpaper = async (wp: CloudWallpaperItem) => {
    hapticSelection();
    setSelectedWpId(wp.id);

    const client = telegramService.getRawClient();
    if (client && activeChatId) {
      setSyncingId(wp.id);
      try {
        await syncChatWallpaperWithTelegram(client, activeChatId, wp, allowForBoth && forBoth);
        onWallpaperSynced?.();
        onNotify?.(
          allowForBoth && forBoth
            ? 'Обои синхронизированы в Telegram для обоих'
            : 'Обои синхронизированы с чатом в Telegram'
        );
      } catch (err) {
        // Fall back to local cache so UI still updates cleanly
        saveGlobalCloudWallpaper({
          id: wp.id,
          slug: wp.slug,
          title: wp.title,
          cssBackground: wp.cssBackground,
          colors: wp.colors,
          rotation: wp.rotation,
          blur: wp.blur,
        });
        onNotify?.(
          err instanceof Error
            ? `Применено локально (${err.message})`
            : 'Обои применены локально'
        );
      } finally {
        setSyncingId(null);
      }
    } else {
      let fullImageUrl = wp.imageUrl ?? thumbUrls[wp.id];
      if (client && wp.hasDocument && wp.rawWallpaper) {
        setSyncingId(wp.id);
        try {
          fullImageUrl = (await downloadWallpaperImageUrl(client, wp.rawWallpaper, false)) ?? fullImageUrl;
        } finally {
          setSyncingId(null);
        }
      }
      saveGlobalCloudWallpaper({
        id: wp.id,
        slug: wp.slug,
        title: wp.title,
        cssBackground: wp.cssBackground,
        colors: wp.colors,
        rotation: wp.rotation,
        blur: wp.blur,
        imageUrl: fullImageUrl,
      });
      onNotify?.('Облачные обои Telegram применены ко всем чатам');
    }
  };

  const handleResetWallpaper = async () => {
    hapticSelection();
    setSelectedWpId(null);
    const client = telegramService.getRawClient();
    if (client && activeChatId) {
      try {
        await resetChatWallpaperWithTelegram(client, activeChatId);
      } catch {
        // ignore if no custom wallpaper set
      }
    } else {
      saveGlobalCloudWallpaper(null);
      saveCloudAccentHex(null);
    }
    onNotify?.('Обои сброшены к стандартным');
  };

  const handleUploadCustomPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const client = telegramService.getRawClient();
    if (!client) {
      onNotify?.('Нет подключения к Telegram');
      return;
    }
    setUploadingCustom(true);
    setError(null);
    try {
      const uploaded = await uploadAndSyncCustomChatWallpaper(client, file, {
        peerId: activeChatId,
        forBoth: Boolean(activeChatId && allowForBoth && forBoth),
        blur: false,
        dim: 20,
      });
      setSelectedWpId(uploaded.id);
      if (uploaded.imageUrl) {
        setThumbUrls((prev) => ({...prev, [uploaded.id]: uploaded.imageUrl!}));
      }
      setWallpapers((prev) => [uploaded, ...prev.filter((w) => w.id !== uploaded.id)]);
      onWallpaperSynced?.();
      onNotify?.(
        activeChatId
          ? allowForBoth && forBoth
            ? 'Фото загружено и синхронизировано в Telegram для обоих'
            : 'Фото загружено и синхронизировано с чатом в Telegram'
          : 'Фото сохранено в ваших обоях Telegram'
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Не удалось загрузить фото обоев в Telegram';
      setError(msg);
      onNotify?.(msg);
    } finally {
      setUploadingCustom(false);
    }
  };

  return (
    <section className="space-y-3 pt-1">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <Cloud className="h-3.5 w-3.5 text-[#7DD3FC]" />
          <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
            {activeChatId ? 'Облачные обои Telegram (синхронизация)' : 'Облачные обои Telegram'}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          {selectedWpId && (
            <button
              type="button"
              onClick={() => void handleResetWallpaper()}
              className="flex items-center gap-1 rounded-full bg-white/[0.06] px-2 py-0.5 text-[10.5px] text-white/70 hover:bg-white/[0.12] cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Сбросить</span>
            </button>
          )}
          {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#7DD3FC]" />}
        </div>
      </div>

      {activeChatId && allowForBoth && (
        <label className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-[11.5px] text-white/80 cursor-pointer">
          <span>Установить обои также для собеседника</span>
          <input
            type="checkbox"
            checked={forBoth}
            onChange={(e) => setForBoth(e.target.checked)}
            className="h-4 w-4 accent-[#38BDF8]"
          />
        </label>
      )}

      {error && (
        <div className="glass-subcard rounded-2xl p-3 text-center text-[11.5px] text-rose-200">
          {error}
        </div>
      )}

      {wallpapers.length > 0 ? (
        <div className="grid grid-cols-4 gap-2">
          {(compact ? wallpapers.slice(0, 12) : wallpapers).map((wp) => {
            const active = selectedWpId === wp.id;
            const busy = syncingId === wp.id;
            const previewUrl = thumbUrls[wp.id] ?? wp.imageUrl;
            return (
              <button
                key={wp.id}
                type="button"
                onClick={() => void handleApplyWallpaper(wp)}
                title={wp.title}
                className={`relative aspect-[3/4] overflow-hidden rounded-2xl border transition active:scale-95 cursor-pointer ${
                  active
                    ? 'border-[#38BDF8] ring-2 ring-[#38BDF8]/40'
                    : 'border-white/15 hover:border-white/35'
                }`}
                style={{background: wp.cssBackground}}
              >
                {previewUrl && (
                  <img
                    src={previewUrl}
                    alt=""
                    className={`absolute inset-0 h-full w-full object-cover ${
                      wp.isPattern ? 'opacity-45 mix-blend-soft-light' : ''
                    }`}
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
                {busy ? (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/35">
                    <Loader2 className="h-4 w-4 animate-spin text-white" />
                  </span>
                ) : active ? (
                  <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#38BDF8] text-white shadow">
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                ) : null}
                <span className="absolute bottom-1 left-1.5 right-1.5 truncate text-[9.5px] font-medium text-white/90">
                  {wp.isDark ? '🌙 ' : ''}
                  {wp.title}
                </span>
              </button>
            );
          })}
        </div>
      ) : !loading ? (
        <div className="glass-subcard rounded-2xl p-3 text-center text-[12px] text-white/50">
          Войдите в Telegram, чтобы загрузить облачные обои
        </div>
      ) : null}

      {/* Custom photo wallpaper upload synced directly with Telegram */}
      <div className="pt-1">
        <button
          type="button"
          disabled={uploadingCustom}
          onClick={() => {
            hapticSelection();
            customFileInputRef.current?.click();
          }}
          className="tap-bounce flex w-full items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/[0.06] px-4 py-2.5 text-[13px] font-medium text-white transition-colors hover:bg-white/[0.12] disabled:opacity-55 cursor-pointer"
        >
          {uploadingCustom ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin text-[#7DD3FC]" />
              <span>Загрузка в Telegram…</span>
            </>
          ) : (
            <>
              <ImagePlus className="h-4 w-4 text-[#7DD3FC]" />
              <span>Выбрать своё фото</span>
            </>
          )}
        </button>
        <input
          ref={customFileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void handleUploadCustomPhoto(e)}
        />
      </div>

      {!compact && themes.length > 0 && (
        <div className="space-y-2 pt-2">
          <div className="flex items-center gap-2 px-1">
            <Palette className="h-3.5 w-3.5 text-[#9CA3AF]" />
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              Облачные темы Telegram
            </h3>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {themes.slice(0, 8).map((theme) => {
              const active = selectedThemeId === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setSelectedThemeId(theme.id);
                    saveCloudAccentHex(theme.accentHex || '#38BDF8');
                    saveGlobalCloudWallpaper({
                      id: `theme-${theme.id}`,
                      slug: theme.slug,
                      title: theme.title,
                      cssBackground: `linear-gradient(155deg, ${theme.bgHex || '#090d16'} 0%, #050507 100%)`,
                      colors: [theme.bgHex || '#090d16', '#050507'],
                      rotation: 155,
                    });
                    onNotify?.(`Тема «${theme.title}» применена`);
                  }}
                  className={`flex items-center gap-2.5 rounded-2xl border px-3 py-2 text-left transition cursor-pointer ${
                    active
                      ? 'border-[#38BDF8]/60 bg-[#38BDF8]/15'
                      : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.08]'
                  }`}
                >
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/20 text-sm"
                    style={{backgroundColor: theme.accentHex}}
                  >
                    {theme.emoticon || ''}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-medium text-white">
                      {theme.title}
                    </div>
                    <div className="text-[10.5px] text-white/45">
                      {theme.isDark ? 'Тёмная' : 'Светлая'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
