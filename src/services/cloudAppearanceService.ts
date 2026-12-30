import {Buffer} from 'buffer';
import bigInt from 'big-integer';
import {inflate, ungzip} from 'pako';
import {Api, TelegramClient} from 'teleproto';
import {CustomFile} from 'teleproto/client/uploads';

export interface CloudWallpaperItem {
  id: string;
  slug: string;
  title: string;
  isDark: boolean;
  isPattern: boolean;
  isDefault: boolean;
  hasDocument: boolean;
  colors: string[];
  rotation: number;
  intensity: number;
  blur: boolean;
  cssBackground: string;
  imageUrl?: string;
  rawWallpaper?: Api.TypeWallPaper;
}

export interface AppliedCloudWallpaper {
  id?: string;
  slug?: string;
  title?: string;
  cssBackground: string;
  imageUrl?: string;
  blur?: boolean;
  dim?: number;
  colors?: string[];
  rotation?: number;
  isPattern?: boolean;
  intensity?: number;
  isDark?: boolean;
  accentHex?: string;
  themeEmoticon?: string;
  isSvgPattern?: boolean;
  fromTelegram?: boolean;
  supersededWallpaperIds?: string[];
  clearedByUser?: boolean;
}

export interface CloudThemeItem {
  id: string;
  slug: string;
  title: string;
  emoticon?: string;
  accentHex?: string;
  bgHex?: string;
  isDark: boolean;
}

const STORAGE_GLOBAL_WP_KEY = 'luna_cloud_wallpaper_global_v1';
const STORAGE_CHAT_WPS_KEY = 'luna_cloud_wallpaper_chats_v1';
const STORAGE_CLOUD_ACCENT_KEY = 'luna_cloud_accent_hex_v1';

// In-memory cache of downloaded Telegram wallpaper image ObjectURLs
const wallpaperImageUrlCache = new Map<string, string>();
const wallpaperSvgPatternIds = new Set<string>();
const wallpaperImageInFlight = new Map<string, Promise<string | null>>();

let cachedChatThemes: {items: CloudChatThemeOption[]; fetchedAt: number} | null = null;
const CHAT_THEMES_TTL_MS = 1000 * 60 * 5;

export function normalizeThemeEmoji(raw?: string | null): string {
  return String(raw ?? '')
    .replace(/[\uFE0F\uFE0E\u200D]/g, '')
    .trim();
}

function addSupersededId(
  existing: string[] | undefined,
  ...ids: Array<string | undefined | null>
): string[] | undefined {
  const set = new Set<string>(existing ?? []);
  for (const id of ids) {
    const clean = String(id ?? '').trim();
    if (clean && !clean.startsWith('theme:') && clean !== 'cleared') {
      set.add(clean);
    }
  }
  const arr = Array.from(set).slice(-12);
  return arr.length > 0 ? arr : undefined;
}

async function clearPeerCustomWallpaperOnTelegram(
  client: TelegramClient,
  inputPeer: Api.TypeInputPeer,
  logContext: string
): Promise<void> {
  // 1. Standard MTProto way to remove a custom wallpaper you set for yourself:
  //    call messages.SetChatWallPaper with ONLY peer (no wallpaper, no settings, no revert).
  try {
    await client.invoke(
      new Api.messages.SetChatWallPaper({
        peer: inputPeer,
      })
    );
  } catch (err) {
    console.warn(`[Luna Wallpaper] SetChatWallPaper(clear) failed (${logContext}):`, err);
  }

  // 2. Also send revert: true to clear wallpaper_overridden (when other user used for_both).
  try {
    await client.invoke(
      new Api.messages.SetChatWallPaper({
        peer: inputPeer,
        revert: true,
      })
    );
  } catch (err) {
    console.warn(`[Luna Wallpaper] SetChatWallPaper(revert) failed (${logContext}):`, err);
  }
}

function intToHex(val?: number): string | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  const clamped = val & 0xffffff;
  return `#${clamped.toString(16).padStart(6, '0')}`;
}

function buildGradientCss(colors: string[], rotation = 135): string {
  if (colors.length === 0) {
    return 'linear-gradient(155deg, #090d16 0%, #050507 100%)';
  }
  if (colors.length === 1) {
    return colors[0];
  }
  if (colors.length === 2) {
    return `linear-gradient(${rotation || 135}deg, ${colors[0]} 0%, ${colors[1]} 100%)`;
  }
  if (colors.length === 3) {
    return `radial-gradient(circle at 20% 18%, ${colors[0]} 0%, transparent 60%), radial-gradient(circle at 82% 24%, ${colors[1]} 0%, transparent 60%), linear-gradient(${rotation || 145}deg, ${colors[1]} 0%, ${colors[2]} 100%)`;
  }
  return `radial-gradient(circle at 18% 15%, ${colors[0]} 0%, transparent 56%), radial-gradient(circle at 85% 20%, ${colors[1]} 0%, transparent 58%), radial-gradient(circle at 22% 85%, ${colors[2]} 0%, transparent 60%), linear-gradient(${rotation || 135}deg, ${colors[2]} 0%, ${colors[3]} 100%)`;
}

export function applySavedCloudAccent(): void {
  try {
    const saved = localStorage.getItem(STORAGE_CLOUD_ACCENT_KEY);
    if (saved && /^#[0-9a-fA-F]{6}$/.test(saved)) {
      document.documentElement.style.setProperty('--luna-cloud-accent', saved);
    }
  } catch {
    // ignore
  }
}

export function saveCloudAccentHex(hex: string | null): void {
  try {
    if (!hex) {
      localStorage.removeItem(STORAGE_CLOUD_ACCENT_KEY);
      document.documentElement.style.removeProperty('--luna-cloud-accent');
    } else if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
      localStorage.setItem(STORAGE_CLOUD_ACCENT_KEY, hex);
      document.documentElement.style.setProperty('--luna-cloud-accent', hex);
    }
  } catch {
    // ignore
  }
}

export function saveGlobalCloudWallpaper(
  item: Pick<CloudWallpaperItem, 'id' | 'slug' | 'title' | 'cssBackground' | 'colors' | 'rotation'> & {
    imageUrl?: string;
    blur?: boolean;
    isPattern?: boolean;
    isDark?: boolean;
    accentHex?: string;
    intensity?: number;
  } | null
): void {
  try {
    if (!item) {
      localStorage.removeItem(STORAGE_GLOBAL_WP_KEY);
    } else {
      // Do not store ephemeral blob: URLs across reloads in localStorage
      const safeToPersist = {
        id: item.id,
        slug: item.slug,
        title: item.title,
        cssBackground: item.cssBackground,
        colors: item.colors,
        rotation: item.rotation,
        blur: item.blur,
        isPattern: item.isPattern,
        isDark: item.isDark,
        accentHex: item.accentHex,
        intensity: item.intensity,
      };
      localStorage.setItem(STORAGE_GLOBAL_WP_KEY, JSON.stringify(safeToPersist));
    }
    window.dispatchEvent(new CustomEvent('luna:cloud-wallpaper-changed'));
  } catch {
    // ignore storage errors
  }
}

export function loadGlobalCloudWallpaper(): AppliedCloudWallpaper | null {
  try {
    const raw = localStorage.getItem(STORAGE_GLOBAL_WP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.cssBackground === 'string') {
      const cachedImg = parsed.id ? wallpaperImageUrlCache.get(String(parsed.id)) : undefined;
      return {
        ...parsed,
        imageUrl: cachedImg,
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveChatCloudWallpaper(
  chatId: string,
  wallpaper: AppliedCloudWallpaper | string | null
): void {
  try {
    const raw = localStorage.getItem(STORAGE_CHAT_WPS_KEY);
    const map: Record<string, AppliedCloudWallpaper | string> = raw ? JSON.parse(raw) : {};
    if (!wallpaper) {
      delete map[chatId];
    } else if (typeof wallpaper === 'string') {
      map[chatId] = {cssBackground: wallpaper};
    } else {
      map[chatId] = {
        id: wallpaper.id,
        slug: wallpaper.slug,
        title: wallpaper.title,
        cssBackground: wallpaper.cssBackground,
        blur: wallpaper.blur,
        dim: wallpaper.dim,
        colors: wallpaper.colors,
        rotation: wallpaper.rotation,
        isPattern: wallpaper.isPattern,
        intensity: wallpaper.intensity,
        isDark: wallpaper.isDark,
        accentHex: wallpaper.accentHex,
        themeEmoticon: wallpaper.themeEmoticon,
        isSvgPattern: wallpaper.isSvgPattern,
        fromTelegram: wallpaper.fromTelegram,
        supersededWallpaperIds: wallpaper.supersededWallpaperIds,
        clearedByUser: wallpaper.clearedByUser,
      };
    }
    localStorage.setItem(STORAGE_CHAT_WPS_KEY, JSON.stringify(map));
    window.dispatchEvent(new CustomEvent('luna:cloud-wallpaper-changed', {detail: {chatId}}));
  } catch {
    // ignore
  }
}

export function loadChatCloudWallpaper(chatId: string): AppliedCloudWallpaper | null {
  try {
    const raw = localStorage.getItem(STORAGE_CHAT_WPS_KEY);
    if (!raw) return null;
    const map: Record<string, AppliedCloudWallpaper | string> = JSON.parse(raw);
    const entry = map[chatId];
    if (!entry) return null;
    if (typeof entry === 'string') {
      return {cssBackground: entry};
    }
    const cachedImg = entry.id ? wallpaperImageUrlCache.get(String(entry.id)) : undefined;
    const isSvgPattern =
      Boolean(entry.isSvgPattern) ||
      Boolean(entry.id && wallpaperSvgPatternIds.has(String(entry.id)));
    return {
      ...entry,
      isSvgPattern,
      imageUrl: cachedImg ?? entry.imageUrl,
    };
  } catch {
    return null;
  }
}

export function getEffectiveChatCloudWallpaper(chatId: string): AppliedCloudWallpaper | null {
  const entry = loadChatCloudWallpaper(chatId);
  if (!entry) return null;
  if (entry.clearedByUser) return null;
  return entry;
}

export function getCachedWallpaperImageUrl(wallpaperId: string): string | undefined {
  return wallpaperImageUrlCache.get(wallpaperId);
}

export async function downloadWallpaperImageUrl(
  client: TelegramClient,
  rawWallpaper: Api.TypeWallPaper,
  thumbOnly = false
): Promise<string | null> {
  if (!(rawWallpaper instanceof Api.WallPaper)) return null;
  const doc = rawWallpaper.document;
  if (!(doc instanceof Api.Document)) return null;

  const cacheKey = `${rawWallpaper.id.toString()}${thumbOnly ? ':t' : ''}`;
  const existing = wallpaperImageUrlCache.get(cacheKey);
  if (existing) return existing;

  const fullExisting = wallpaperImageUrlCache.get(rawWallpaper.id.toString());
  if (fullExisting) return fullExisting;

  const inFlight = wallpaperImageInFlight.get(cacheKey);
  if (inFlight) return inFlight;

  const mime = (doc.mimeType || '').toLowerCase();
  const isTgPattern = mime === 'application/x-tgwallpattern';
  const isSvg = mime === 'image/svg+xml';
  if (!mime.startsWith('image/') && !isTgPattern) return null;

  const task = (async (): Promise<string | null> => {
    try {
      let bytes: Buffer | Uint8Array | string | undefined;
      if (thumbOnly && !isTgPattern && Array.isArray(doc.thumbs) && doc.thumbs.length > 0) {
        const bestThumb = doc.thumbs[doc.thumbs.length - 1];
        bytes = (await client.downloadMedia(rawWallpaper.document as never, {
          thumb: bestThumb as never,
        })) as Buffer | Uint8Array | string | undefined;
      } else {
        bytes = (await client.downloadMedia(rawWallpaper.document as never, {})) as
          | Buffer
          | Uint8Array
          | string
          | undefined;
      }
      if (!bytes || typeof bytes === 'string' || bytes.length === 0) return null;
      const u8 = new Uint8Array(bytes.byteLength);
      u8.set(bytes);

      if (isTgPattern || isSvg) {
        let svgBytes: Uint8Array = u8;
        if (u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b) {
          try {
            svgBytes = ungzip(u8);
          } catch {
            svgBytes = inflate(u8);
          }
        } else if (isTgPattern) {
          try {
            svgBytes = inflate(u8);
          } catch {
            // keep raw bytes in case server sent uncompressed SVG
          }
        }
        const svgText = new TextDecoder('utf-8').decode(svgBytes);
        if (!svgText.includes('<svg')) return null;
        const blob = new Blob([svgText], {type: 'image/svg+xml'});
        const url = URL.createObjectURL(blob);
        const wpId = rawWallpaper.id.toString();
        wallpaperImageUrlCache.set(wpId, url);
        wallpaperSvgPatternIds.add(wpId);
        return url;
      }

      const blob = new Blob([u8.buffer], {type: mime || 'image/jpeg'});
      const url = URL.createObjectURL(blob);
      wallpaperImageUrlCache.set(cacheKey, url);
      return url;
    } catch {
      return null;
    } finally {
      wallpaperImageInFlight.delete(cacheKey);
    }
  })();

  wallpaperImageInFlight.set(cacheKey, task);
  return task;
}

function parseApiWallpaper(raw: Api.TypeWallPaper): CloudWallpaperItem | null {
  if (!(raw instanceof Api.WallPaper) && !(raw instanceof Api.WallPaperNoFile)) {
    return null;
  }
  const settings = raw.settings;
  const colors = [
    intToHex(settings?.backgroundColor),
    intToHex(settings?.secondBackgroundColor),
    intToHex(settings?.thirdBackgroundColor),
    intToHex(settings?.fourthBackgroundColor),
  ].filter((c): c is string => Boolean(c));

  const rotation = settings?.rotation ?? 135;
  const intensity = settings?.intensity ?? 50;
  const mimeLower =
    raw instanceof Api.WallPaper && raw.document instanceof Api.Document
      ? (raw.document.mimeType || '').toLowerCase()
      : '';
  const hasDocument =
    raw instanceof Api.WallPaper &&
    raw.document instanceof Api.Document &&
    (mimeLower.startsWith('image/') || mimeLower === 'application/x-tgwallpattern');
  const isPattern = raw instanceof Api.WallPaper ? Boolean(raw.pattern) : false;
  const slug =
    raw instanceof Api.WallPaper ? raw.slug : `wp-${raw.id.toString()}`;
  const cssBackground =
    colors.length > 0
      ? buildGradientCss(colors, rotation)
      : 'linear-gradient(155deg, #0b1322 0%, #050507 100%)';

  const id = raw.id.toString();
  return {
    id,
    slug,
    title: slug.length > 18 ? `${slug.slice(0, 16)}…` : slug,
    isDark: Boolean(raw.dark),
    isPattern,
    isDefault: Boolean(raw.default),
    hasDocument,
    colors,
    rotation,
    intensity,
    blur: Boolean(settings?.blur),
    cssBackground,
    imageUrl: wallpaperImageUrlCache.get(id) ?? wallpaperImageUrlCache.get(`${id}:t`),
    rawWallpaper: raw,
  };
}

export async function fetchCloudWallpapers(
  client: TelegramClient
): Promise<CloudWallpaperItem[]> {
  const res = await client.invoke(new Api.account.GetWallPapers({hash: bigInt(0)}));
  if (!(res instanceof Api.account.WallPapers)) return [];
  const items: CloudWallpaperItem[] = [];

  for (const raw of res.wallpapers) {
    const parsed = parseApiWallpaper(raw);
    if (!parsed) continue;
    if (parsed.colors.length > 0 || parsed.hasDocument) {
      items.push(parsed);
    }
  }

  return items.slice(0, 36);
}

function extractEmoticonFromFullUser(
  fullUser: Api.UserFull | undefined
): string | null {
  if (!fullUser) return null;
  const themeObj = fullUser.theme;
  if (themeObj instanceof Api.ChatTheme && themeObj.emoticon?.trim()) {
    return themeObj.emoticon.trim();
  }
  const legacy = (fullUser as {themeEmoticon?: string}).themeEmoticon;
  if (typeof legacy === 'string' && legacy.trim()) {
    return legacy.trim();
  }
  return null;
}

async function buildAppliedFromThemeEmoticon(
  client: TelegramClient,
  emoticon: string,
  preferDark = true,
  supersededWallpaperIds?: string[]
): Promise<AppliedCloudWallpaper | null> {
  const trimmed = emoticon.trim();
  const targetNorm = normalizeThemeEmoji(trimmed);
  if (!targetNorm) return null;
  const themes = await fetchTelegramChatThemes(client);
  const matched = themes.find(
    (t) => normalizeThemeEmoji(t.emoticon) === targetNorm
  );
  if (!matched) return null;
  const variant = preferDark ? matched.night : matched.day;
  let imageUrl: string | undefined;
  let isSvgPattern = false;
  let wpId = `theme:${trimmed}:${variant.isDark ? 'night' : 'day'}`;

  if (variant.rawWallpaper instanceof Api.WallPaper) {
    wpId = variant.rawWallpaper.id.toString();
    const cached = wallpaperImageUrlCache.get(wpId);
    if (cached) {
      imageUrl = cached;
      isSvgPattern = wallpaperSvgPatternIds.has(wpId);
    } else {
      imageUrl = (await downloadWallpaperImageUrl(client, variant.rawWallpaper, false)) ?? undefined;
      isSvgPattern = wallpaperSvgPatternIds.has(wpId);
    }
  }

  return {
    id: wpId,
    title: matched.title || trimmed,
    cssBackground: variant.bgCss,
    imageUrl,
    dim: variant.isDark ? 10 : 22,
    colors: variant.colors,
    rotation: variant.rotation,
    isPattern: true,
    isSvgPattern,
    isDark: variant.isDark,
    accentHex: variant.accentHex,
    themeEmoticon: matched.emoticon,
    intensity: variant.intensity,
    fromTelegram: true,
    supersededWallpaperIds,
  };
}

/**
 * Fetches the REAL wallpaper OR chat theme currently synced in Telegram for a specific chat/user/channel.
 * Keeps theme selection from reverting to stale photo wallpapers returned by fullUser.wallpaper.
 */
export async function fetchAndSyncPeerCloudWallpaper(
  client: TelegramClient,
  peerId: string
): Promise<AppliedCloudWallpaper | null> {
  if (!peerId || peerId === 'me') return getEffectiveChatCloudWallpaper(peerId);
  const localWp = loadChatCloudWallpaper(peerId);
  try {
    let apiWp: Api.TypeWallPaper | undefined;
    let themeEmoticon: string | null = null;

    if (peerId.startsWith('-100')) {
      const inputEntity = await client.getInputEntity(
        peerId as Parameters<TelegramClient['getInputEntity']>[0]
      );
      if (inputEntity instanceof Api.InputPeerChannel) {
        const res = await client.invoke(
          new Api.channels.GetFullChannel({
            channel: new Api.InputChannel({
              channelId: inputEntity.channelId,
              accessHash: inputEntity.accessHash,
            }),
          })
        );
        if (res.fullChat instanceof Api.ChannelFull && res.fullChat.wallpaper) {
          apiWp = res.fullChat.wallpaper;
        }
      }
    } else if (!peerId.startsWith('-')) {
      const inputEntity = await client.getInputEntity(
        peerId as Parameters<TelegramClient['getInputEntity']>[0]
      );
      if (inputEntity instanceof Api.InputPeerUser) {
        const res = await client.invoke(
          new Api.users.GetFullUser({
            id: new Api.InputUser({
              userId: inputEntity.userId,
              accessHash: inputEntity.accessHash,
            }),
          })
        );
        if (res.fullUser?.wallpaper) {
          apiWp = res.fullUser.wallpaper;
        }
        themeEmoticon = extractEmoticonFromFullUser(res.fullUser);
      }
    }

    const serverWpId =
      apiWp instanceof Api.WallPaper || apiWp instanceof Api.WallPaperNoFile
        ? apiWp.id.toString()
        : undefined;
    const isSupersededPhoto = Boolean(
      serverWpId && localWp?.supersededWallpaperIds?.includes(serverWpId)
    );
    const localThemeNorm = normalizeThemeEmoji(localWp?.themeEmoticon);
    const serverThemeNorm = normalizeThemeEmoji(themeEmoticon);

    // 1. User explicitly chose a theme locally and either:
    //    - Telegram confirms the same theme (ignoring emoji variation selectors like U+FE0F), OR
    //    - Telegram still returns the old photo wallpaper that was superseded by this theme.
    if (
      localWp?.themeEmoticon &&
      ((serverThemeNorm && serverThemeNorm === localThemeNorm) || isSupersededPhoto)
    ) {
      if (!localWp.imageUrl && serverThemeNorm) {
        const hydrated = await buildAppliedFromThemeEmoticon(
          client,
          themeEmoticon || localWp.themeEmoticon,
          localWp.isDark ?? true,
          addSupersededId(localWp.supersededWallpaperIds, serverWpId)
        );
        if (hydrated) {
          saveChatCloudWallpaper(peerId, hydrated);
          return hydrated;
        }
      }
      if (serverWpId && !isSupersededPhoto) {
        const updated: AppliedCloudWallpaper = {
          ...localWp,
          supersededWallpaperIds: addSupersededId(localWp.supersededWallpaperIds, serverWpId),
        };
        saveChatCloudWallpaper(peerId, updated);
        return updated;
      }
      return localWp;
    }

    // 2. User explicitly reset/cleared wallpaper locally, and Telegram still returns the old photo.
    if (localWp?.clearedByUser && (!serverWpId || isSupersededPhoto) && !serverThemeNorm) {
      return null;
    }

    // 3. Telegram has a chat theme (either no photo wallpaper OR photo wallpaper was superseded).
    if (themeEmoticon && (!apiWp || isSupersededPhoto)) {
      const appliedTheme = await buildAppliedFromThemeEmoticon(
        client,
        themeEmoticon,
        localWp?.isDark ?? true,
        localWp?.supersededWallpaperIds
      );
      if (appliedTheme) {
        saveChatCloudWallpaper(peerId, appliedTheme);
        return appliedTheme;
      }
    }

    // 4. If neither wallpaper nor theme exists on Telegram, clear stale synced state.
    if (!apiWp && !themeEmoticon) {
      if (localWp?.clearedByUser) {
        saveChatCloudWallpaper(peerId, null);
        return null;
      }
      if (localWp?.fromTelegram) {
        saveChatCloudWallpaper(peerId, null);
        return null;
      }
      return localWp;
    }

    // 5. If Telegram returned the exact old photo that the user explicitly cleared, keep it cleared.
    if (localWp?.clearedByUser && isSupersededPhoto) {
      return null;
    }

    // 6. If Telegram still returned a photo wallpaper while a theme is active on Telegram
    //    and no local theme preference contradicts it, prefer the active theme when the user
    //    doesn't have a matching local photo wallpaper.
    if (apiWp && themeEmoticon && (!localWp || localWp.themeEmoticon)) {
      const appliedTheme = await buildAppliedFromThemeEmoticon(
        client,
        themeEmoticon,
        localWp?.isDark ?? true,
        addSupersededId(localWp?.supersededWallpaperIds, serverWpId)
      );
      if (appliedTheme) {
        saveChatCloudWallpaper(peerId, appliedTheme);
        return appliedTheme;
      }
    }

    if (!apiWp) {
      return localWp?.clearedByUser ? null : localWp;
    }

    const parsed = parseApiWallpaper(apiWp);
    if (!parsed) return localWp?.clearedByUser ? null : localWp;

    let imageUrl = wallpaperImageUrlCache.get(parsed.id);
    if (!imageUrl && parsed.hasDocument) {
      imageUrl = (await downloadWallpaperImageUrl(client, apiWp, false)) ?? undefined;
    }
    const isSvgPattern = wallpaperSvgPatternIds.has(parsed.id);

    const applied: AppliedCloudWallpaper = {
      id: parsed.id,
      slug: parsed.slug,
      title: parsed.title,
      cssBackground: parsed.cssBackground,
      imageUrl,
      blur: parsed.blur,
      dim: parsed.isPattern ? 0 : parsed.isDark ? 20 : 35,
      colors: parsed.colors,
      rotation: parsed.rotation,
      isPattern: parsed.isPattern,
      isSvgPattern,
      isDark: parsed.isDark,
      intensity: parsed.intensity,
      fromTelegram: true,
    };
    saveChatCloudWallpaper(peerId, applied);
    return applied;
  } catch {
    return localWp?.clearedByUser ? null : localWp;
  }
}

export async function syncChatWallpaperWithTelegram(
  client: TelegramClient,
  peerId: string,
  wallpaper: CloudWallpaperItem,
  forBoth = false
): Promise<AppliedCloudWallpaper> {
  const inputPeer = await client.getInputEntity(
    peerId as Parameters<TelegramClient['getInputEntity']>[0]
  );

  const settings = new Api.WallPaperSettings({
    backgroundColor: wallpaper.colors[0]
      ? parseInt(wallpaper.colors[0].slice(1), 16)
      : undefined,
    secondBackgroundColor: wallpaper.colors[1]
      ? parseInt(wallpaper.colors[1].slice(1), 16)
      : undefined,
    thirdBackgroundColor: wallpaper.colors[2]
      ? parseInt(wallpaper.colors[2].slice(1), 16)
      : undefined,
    fourthBackgroundColor: wallpaper.colors[3]
      ? parseInt(wallpaper.colors[3].slice(1), 16)
      : undefined,
    rotation: wallpaper.rotation,
    intensity: wallpaper.intensity,
    blur: wallpaper.blur,
  });

  const inputWp =
    wallpaper.rawWallpaper instanceof Api.WallPaper
      ? new Api.InputWallPaperSlug({slug: wallpaper.rawWallpaper.slug})
      : new Api.InputWallPaperNoFile({id: bigInt(wallpaper.id)});

  await client.invoke(
    new Api.messages.SetChatWallPaper({
      peer: inputPeer,
      wallpaper: inputWp,
      settings,
      forBoth,
    })
  );

  let imageUrl = wallpaper.imageUrl ?? wallpaperImageUrlCache.get(wallpaper.id);
  if (!imageUrl && wallpaper.rawWallpaper && wallpaper.hasDocument) {
    imageUrl = (await downloadWallpaperImageUrl(client, wallpaper.rawWallpaper, false)) ?? undefined;
  }

  const applied: AppliedCloudWallpaper = {
    id: wallpaper.id,
    slug: wallpaper.slug,
    title: wallpaper.title,
    cssBackground: wallpaper.cssBackground,
    imageUrl,
    blur: wallpaper.blur,
    dim: wallpaper.isPattern ? 0 : wallpaper.isDark ? 20 : 35,
    colors: wallpaper.colors,
    rotation: wallpaper.rotation,
    isPattern: wallpaper.isPattern,
    intensity: wallpaper.intensity,
    fromTelegram: true,
  };
  saveChatCloudWallpaper(peerId, applied);
  return applied;
}

export async function resetChatWallpaperWithTelegram(
  client: TelegramClient,
  peerId: string
): Promise<void> {
  const prev = loadChatCloudWallpaper(peerId);
  let serverWpId: string | undefined;

  const inputPeer = await client.getInputEntity(
    peerId as Parameters<TelegramClient['getInputEntity']>[0]
  );

  // Capture any active server wallpaper ID before clearing so it can never reappear
  // if Telegram refuses to remove a peer-forced for_both wallpaper.
  if (!peerId.startsWith('-')) {
    try {
      if (inputPeer instanceof Api.InputPeerUser) {
        const res = await client.invoke(
          new Api.users.GetFullUser({
            id: new Api.InputUser({
              userId: inputPeer.userId,
              accessHash: inputPeer.accessHash,
            }),
          })
        );
        const wp = res.fullUser?.wallpaper;
        if (wp instanceof Api.WallPaper || wp instanceof Api.WallPaperNoFile) {
          serverWpId = wp.id.toString();
        }
      }
    } catch {
      // ignore
    }
  }

  await clearPeerCustomWallpaperOnTelegram(client, inputPeer, 'resetChatWallpaper');

  const superseded = addSupersededId(
    prev?.supersededWallpaperIds,
    prev?.id,
    serverWpId
  );

  if (superseded && superseded.length > 0) {
    saveChatCloudWallpaper(peerId, {
      id: 'cleared',
      cssBackground: '',
      clearedByUser: true,
      supersededWallpaperIds: superseded,
      fromTelegram: true,
    });
  } else {
    saveChatCloudWallpaper(peerId, null);
  }
}

function prepareWallpaperJpegBytes(file: File): Promise<{bytes: Uint8Array; blob: Blob}> {
  return new Promise((resolve, reject) => {
    if (!file.type || !file.type.startsWith('image/')) {
      reject(new Error('Выберите файл изображения'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать файл изображения'));
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        reject(new Error('Пустой файл изображения'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('Формат изображения не поддерживается'));
      img.onload = () => {
        const maxSide = 1920;
        let {width, height} = img;
        if (width > maxSide || height > maxSide) {
          const ratio = Math.min(maxSide / width, maxSide / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Не удалось обработать изображение'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob || blob.size === 0) {
              reject(new Error('Не удалось подготовить фото'));
              return;
            }
            blob
              .arrayBuffer()
              .then((ab) => {
                resolve({bytes: new Uint8Array(ab), blob});
              })
              .catch(() => reject(new Error('Не удалось прочитать изображение')));
          },
          'image/jpeg',
          0.86
        );
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Uploads a custom photo wallpaper to Telegram servers (account.uploadWallPaper)
 * and applies it natively to the chat (messages.setChatWallPaper) or saves it globally.
 */
export async function uploadAndSyncCustomChatWallpaper(
  client: TelegramClient,
  file: File,
  options: {
    peerId?: string | null;
    forBoth?: boolean;
    blur?: boolean;
    dim?: number;
  } = {}
): Promise<CloudWallpaperItem> {
  const {peerId, forBoth = false, blur = false, dim = 20} = options;
  const {bytes, blob} = await prepareWallpaperJpegBytes(file);
  const buffer = Buffer.from(bytes);

  const customFile = new CustomFile('wallpaper.jpg', buffer.length, '', buffer);
  const uploadedFile = await client.uploadFile({
    file: customFile,
    workers: 1,
  });

  const settings = new Api.WallPaperSettings({
    blur,
    motion: false,
  });

  const rawWp = await client.invoke(
    new Api.account.UploadWallPaper({
      forChat: Boolean(peerId),
      file: uploadedFile,
      mimeType: 'image/jpeg',
      settings,
    })
  );

  if (!(rawWp instanceof Api.WallPaper)) {
    throw new Error('Telegram не вернул объект обоев');
  }

  const inputWp = new Api.InputWallPaper({
    id: rawWp.id,
    accessHash: rawWp.accessHash,
  });

  if (peerId) {
    const inputPeer = await client.getInputEntity(
      peerId as Parameters<TelegramClient['getInputEntity']>[0]
    );
    await client.invoke(
      new Api.messages.SetChatWallPaper({
        peer: inputPeer,
        wallpaper: inputWp,
        settings,
        forBoth,
      })
    );
    // Clear any previously applied chat theme so Telegram stays in sync with the new photo
    if (!peerId.startsWith('-')) {
      try {
        await client.invoke(
          new Api.messages.SetChatTheme({
            peer: inputPeer,
            theme: new Api.InputChatThemeEmpty(),
          })
        );
      } catch {
        // ignore if theme cannot be cleared for this peer
      }
    }
  } else {
    await client.invoke(
      new Api.account.SaveWallPaper({
        wallpaper: inputWp,
        unsave: false,
        settings,
      })
    );
  }

  const id = rawWp.id.toString();
  const objectUrl = URL.createObjectURL(blob);
  wallpaperImageUrlCache.set(id, objectUrl);

  const applied: AppliedCloudWallpaper = {
    id,
    slug: rawWp.slug,
    title: 'Своё фото',
    cssBackground: '#050507',
    imageUrl: objectUrl,
    blur,
    dim,
    colors: [],
    rotation: 0,
    isPattern: false,
    intensity: 100,
    fromTelegram: true,
  };

  if (peerId) {
    saveChatCloudWallpaper(peerId, applied);
  } else {
    saveGlobalCloudWallpaper({
      id,
      slug: rawWp.slug,
      title: 'Своё фото',
      cssBackground: '#050507',
      colors: [],
      rotation: 0,
      blur,
      imageUrl: objectUrl,
    });
  }

  return {
    id,
    slug: rawWp.slug,
    title: 'Своё фото',
    isDark: Boolean(rawWp.dark),
    isPattern: false,
    isDefault: false,
    hasDocument: true,
    colors: [],
    rotation: 0,
    intensity: 100,
    blur,
    cssBackground: '#050507',
    imageUrl: objectUrl,
    rawWallpaper: rawWp,
  };
}

export interface ChatThemeVariant {
  isDark: boolean;
  bgCss: string;
  colors: string[];
  rotation: number;
  accentHex: string;
  outBubbleCss: string;
  inBubbleBg: string;
  intensity: number;
  rawWallpaper?: Api.TypeWallPaper;
}

export interface CloudChatThemeOption {
  id: string;
  slug: string;
  title: string;
  emoticon: string;
  day: ChatThemeVariant;
  night: ChatThemeVariant;
}

function extractThemeVariant(
  setting: Api.TypeThemeSettings | undefined,
  fallbackDark: boolean
): ChatThemeVariant {
  const s = setting instanceof Api.ThemeSettings ? setting : undefined;
  const isDark = s
    ? Boolean(
        s.baseTheme?.className?.includes('Night') ||
          s.baseTheme?.className?.includes('Tinted') ||
          fallbackDark
      )
    : fallbackDark;

  const wp = s?.wallpaper;
  const wpSettings =
    wp instanceof Api.WallPaper || wp instanceof Api.WallPaperNoFile ? wp.settings : undefined;
  const colors = [
    intToHex(wpSettings?.backgroundColor),
    intToHex(wpSettings?.secondBackgroundColor),
    intToHex(wpSettings?.thirdBackgroundColor),
    intToHex(wpSettings?.fourthBackgroundColor),
  ].filter((c): c is string => Boolean(c));

  const rotation = wpSettings?.rotation ?? 135;
  const intensity = wpSettings?.intensity ?? (isDark ? 25 : 40);
  const accentHex = intToHex(s?.accentColor) ?? (isDark ? '#54aef7' : '#2B9AF3');

  const msgColors = (s?.messageColors ?? [])
    .map((c) => intToHex(c))
    .filter((c): c is string => Boolean(c));
  const outboxHex = intToHex(s?.outboxAccentColor);

  const outBubbleCss =
    msgColors.length >= 2
      ? `linear-gradient(135deg, ${msgColors[0]} 0%, ${msgColors[msgColors.length - 1]} 100%)`
      : msgColors.length === 1
        ? msgColors[0]
        : outboxHex
          ? outboxHex
          : accentHex;

  const bgCss =
    colors.length > 0
      ? isDark
        ? `linear-gradient(180deg, rgba(6,8,12,0.68) 0%, rgba(4,5,8,0.76) 100%), ${buildGradientCss(colors, rotation)}`
        : buildGradientCss(colors, rotation)
      : isDark
        ? `radial-gradient(circle at 22% 18%, ${accentHex}38 0%, transparent 58%), linear-gradient(155deg, #0d131d 0%, #06080c 100%)`
        : 'linear-gradient(155deg, #7ec8e3 0%, #b4d8ff 100%)';

  return {
    isDark,
    bgCss,
    colors,
    rotation,
    accentHex,
    outBubbleCss,
    inBubbleBg: isDark ? '#23252a' : '#ffffff',
    intensity,
    rawWallpaper: wp,
  };
}

function parseChatThemes(rawThemes: Api.TypeTheme[]): CloudChatThemeOption[] {
  const result: CloudChatThemeOption[] = [];
  for (const t of rawThemes) {
    if (!(t instanceof Api.Theme)) continue;
    const emoticon = (t.emoticon || '').trim();
    if (!emoticon) continue;

    const settings = Array.isArray(t.settings) ? t.settings : [];
    const daySetting = settings.find((s) => {
      const name = s.baseTheme?.className ?? '';
      return name.includes('Day') || name.includes('Classic');
    });
    const nightSetting = settings.find((s) => {
      const name = s.baseTheme?.className ?? '';
      return name.includes('Night') || name.includes('Tinted');
    });

    const day = extractThemeVariant(daySetting ?? settings[0], false);
    const night = extractThemeVariant(nightSetting ?? settings[1] ?? settings[0], true);

    result.push({
      id: t.id.toString(),
      slug: t.slug,
      title: t.title || t.slug || emoticon,
      emoticon,
      day,
      night,
    });
  }
  return result;
}

export async function fetchTelegramChatThemes(
  client: TelegramClient,
  force = false
): Promise<CloudChatThemeOption[]> {
  if (
    !force &&
    cachedChatThemes &&
    cachedChatThemes.items.length > 0 &&
    Date.now() - cachedChatThemes.fetchedAt < CHAT_THEMES_TTL_MS
  ) {
    return cachedChatThemes.items;
  }

  try {
    const res = await client.invoke(
      new Api.account.GetChatThemes({
        hash: bigInt(0),
      })
    );
    if (res instanceof Api.account.Themes) {
      const parsed = parseChatThemes(res.themes);
      if (parsed.length > 0) {
        cachedChatThemes = {items: parsed, fetchedAt: Date.now()};
        return parsed;
      }
    }
  } catch {
    // Fallback to GetThemes if GetChatThemes fails on older sessions
  }

  const fallbackRes = await client.invoke(
    new Api.account.GetThemes({
      format: 'ios',
      hash: bigInt(0),
    })
  );
  if (!(fallbackRes instanceof Api.account.Themes)) return [];
  const parsed = parseChatThemes(fallbackRes.themes);
  if (parsed.length > 0) {
    cachedChatThemes = {items: parsed, fetchedAt: Date.now()};
  }
  return parsed;
}

export interface PeerAppearanceState {
  themeEmoticon: string | null;
  hasServerPhotoWallpaper: boolean;
}

export async function fetchPeerAppearanceState(
  client: TelegramClient,
  peerId: string
): Promise<PeerAppearanceState> {
  if (!peerId || peerId === 'me' || peerId.startsWith('-')) {
    return {themeEmoticon: null, hasServerPhotoWallpaper: false};
  }
  try {
    const inputEntity = await client.getInputEntity(
      peerId as Parameters<TelegramClient['getInputEntity']>[0]
    );
    if (inputEntity instanceof Api.InputPeerUser) {
      const res = await client.invoke(
        new Api.users.GetFullUser({
          id: new Api.InputUser({
            userId: inputEntity.userId,
            accessHash: inputEntity.accessHash,
          }),
        })
      );
      const themeEmoticon = extractEmoticonFromFullUser(res.fullUser);
      const wp = res.fullUser?.wallpaper;
      const hasServerPhotoWallpaper = Boolean(
        wp instanceof Api.WallPaper &&
          !wp.pattern &&
          wp.document instanceof Api.Document
      );
      return {themeEmoticon, hasServerPhotoWallpaper};
    }
  } catch {
    // ignore
  }
  return {themeEmoticon: null, hasServerPhotoWallpaper: false};
}

export async function fetchPeerChatThemeEmoticon(
  client: TelegramClient,
  peerId: string
): Promise<string | null> {
  const state = await fetchPeerAppearanceState(client, peerId);
  return state.themeEmoticon;
}

export async function setChatThemeWithTelegram(
  client: TelegramClient,
  peerId: string,
  emoticon: string,
  variant?: ChatThemeVariant,
  title?: string,
  options?: {preservePhotoWallpaper?: boolean}
): Promise<void> {
  const prev = loadChatCloudWallpaper(peerId);
  const inputPeer = await client.getInputEntity(
    peerId as Parameters<TelegramClient['getInputEntity']>[0]
  );

  const trimmed = emoticon.trim();
  const inputTheme: Api.TypeInputChatTheme = trimmed
    ? new Api.InputChatTheme({emoticon: trimmed})
    : new Api.InputChatThemeEmpty();

  if (!trimmed) {
    await client.invoke(
      new Api.messages.SetChatTheme({
        peer: inputPeer,
        theme: inputTheme,
      })
    );
    if (
      options?.preservePhotoWallpaper &&
      prev &&
      !prev.themeEmoticon &&
      !prev.clearedByUser
    ) {
      return;
    }
    if (prev?.supersededWallpaperIds?.length) {
      saveChatCloudWallpaper(peerId, {
        id: 'cleared',
        cssBackground: '',
        clearedByUser: true,
        supersededWallpaperIds: prev.supersededWallpaperIds,
        fromTelegram: true,
      });
    } else {
      saveChatCloudWallpaper(peerId, null);
    }
    return;
  }

  // Capture old photo wallpaper IDs BEFORE applying the theme so a stale
  // fullUser.wallpaper can never overwrite the chosen theme when re-entering the chat.
  let serverPhotoId: string | undefined;
  if (!peerId.startsWith('-') && inputPeer instanceof Api.InputPeerUser) {
    try {
      const fullRes = await client.invoke(
        new Api.users.GetFullUser({
          id: new Api.InputUser({
            userId: inputPeer.userId,
            accessHash: inputPeer.accessHash,
          }),
        })
      );
      const wp = fullRes.fullUser?.wallpaper;
      if (wp instanceof Api.WallPaper || wp instanceof Api.WallPaperNoFile) {
        serverPhotoId = wp.id.toString();
      }
    } catch {
      // ignore
    }
  }

  const supersededWallpaperIds = addSupersededId(
    prev?.supersededWallpaperIds,
    prev?.themeEmoticon ? undefined : prev?.id,
    serverPhotoId
  );

  // Save the theme IMMEDIATELY locally so exiting the chat quickly never drops the choice!
  const initialWpId =
    variant?.rawWallpaper instanceof Api.WallPaper
      ? variant.rawWallpaper.id.toString()
      : `theme:${trimmed}:${variant?.isDark ? 'night' : 'day'}`;

  if (variant) {
    saveChatCloudWallpaper(peerId, {
      id: initialWpId,
      title: title || trimmed,
      cssBackground: variant.bgCss,
      imageUrl: wallpaperImageUrlCache.get(initialWpId),
      dim: variant.isDark ? 10 : 22,
      colors: variant.colors,
      rotation: variant.rotation,
      isPattern: true,
      isSvgPattern: wallpaperSvgPatternIds.has(initialWpId),
      isDark: variant.isDark,
      accentHex: variant.accentHex,
      themeEmoticon: trimmed,
      intensity: variant.intensity,
      fromTelegram: true,
      supersededWallpaperIds,
    });
  }

  try {
    await client.invoke(
      new Api.messages.SetChatTheme({
        peer: inputPeer,
        theme: inputTheme,
      })
    );
  } catch (err) {
    // Roll back local optimistic theme only if Telegram rejected SetChatTheme itself
    saveChatCloudWallpaper(peerId, prev ?? null);
    throw err;
  }

  // Clear any custom photo wallpaper on Telegram (both plain clear and revert for for_both).
  await clearPeerCustomWallpaperOnTelegram(client, inputPeer, 'setChatTheme');

  // Optionally hydrate the official Telegram SVG pattern in the background.
  if (variant?.rawWallpaper instanceof Api.WallPaper) {
    const wpId = variant.rawWallpaper.id.toString();
    if (!wallpaperImageUrlCache.has(wpId)) {
      void downloadWallpaperImageUrl(client, variant.rawWallpaper, false).then((url) => {
        if (!url) return;
        const current = loadChatCloudWallpaper(peerId);
        if (
          current &&
          normalizeThemeEmoji(current.themeEmoticon) === normalizeThemeEmoji(trimmed)
        ) {
          saveChatCloudWallpaper(peerId, {
            ...current,
            imageUrl: url,
            isSvgPattern: wallpaperSvgPatternIds.has(wpId),
          });
        }
      });
    }
  }
}

export async function fetchCloudThemes(
  client: TelegramClient
): Promise<CloudThemeItem[]> {
  const res = await client.invoke(
    new Api.account.GetThemes({
      format: 'ios',
      hash: bigInt(0),
    })
  );
  if (!(res instanceof Api.account.Themes)) return [];
  return res.themes.map((t) => {
    const firstSetting = t.settings?.[0];
    const accentHex = intToHex(firstSetting?.accentColor) ?? '#38BDF8';
    const bgHex =
      intToHex(
        firstSetting?.wallpaper && 'settings' in firstSetting.wallpaper
          ? firstSetting.wallpaper.settings?.backgroundColor
          : undefined
      ) ?? '#090d16';
    return {
      id: t.id.toString(),
      slug: t.slug,
      title: t.title || t.slug,
      emoticon: t.emoticon,
      accentHex,
      bgHex,
      isDark: Boolean(
        t.settings?.some(
          (s) =>
            s.baseTheme?.className?.includes('Night') ||
            s.baseTheme?.className?.includes('Tinted')
        )
      ),
    };
  });
}
