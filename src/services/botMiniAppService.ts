import {Api, type TelegramClient} from 'teleproto';
import {Capacitor} from '@capacitor/core';
import bigInt from 'big-integer';
import type {
  BotCommandItem,
  BotMenuButtonInfo,
  BotMenuData,
  MiniAppLaunchParams,
} from '../types/telegram';

export interface LunaWebAppThemeParams {
  bg_color: string;
  text_color: string;
  hint_color: string;
  link_color: string;
  button_color: string;
  button_text_color: string;
  secondary_bg_color: string;
}

export const LUNA_WEBAPP_THEME_PARAMS: LunaWebAppThemeParams = {
  bg_color: '#0f141e',
  text_color: '#ffffff',
  hint_color: '#8e98a8',
  link_color: '#3b82f6',
  button_color: '#3b82f6',
  button_text_color: '#ffffff',
  secondary_bg_color: '#18202f',
};

export function getWebAppPlatform(): 'android' | 'web' {
  try {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      return 'android';
    }
    if (typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent)) {
      return 'android';
    }
  } catch {
    // ignore
  }
  return 'web';
}

// ==================== GLOBAL MINI APP LAUNCH BUS ====================

type GlobalMiniAppHandler = (params: MiniAppLaunchParams) => void;

let globalMiniAppHandler: GlobalMiniAppHandler | null = null;

export function registerGlobalMiniAppHandler(
  handler: GlobalMiniAppHandler | null
): () => void {
  globalMiniAppHandler = handler;
  return () => {
    if (globalMiniAppHandler === handler) {
      globalMiniAppHandler = null;
    }
  };
}

export function openMiniAppGlobally(params: MiniAppLaunchParams): boolean {
  if (!globalMiniAppHandler) return false;
  globalMiniAppHandler(params);
  return true;
}

// ==================== BOT MENU & COMMANDS CACHE ====================

const BOT_MENU_TTL_MS = 5 * 60 * 1000;
const botMenuCache = new Map<string, {data: BotMenuData; fetchedAt: number}>();

export function clearBotMenuCache(botId?: string): void {
  if (botId) botMenuCache.delete(botId);
  else botMenuCache.clear();
}

function parseBotMenuButton(raw: unknown): BotMenuButtonInfo {
  if (!raw) return {type: 'default'};
  if (raw instanceof Api.BotMenuButton) {
    const text = String(raw.text || '').trim();
    const url = String(raw.url || '').trim();
    if (text && url) {
      return {type: 'webview', text, url};
    }
  }
  if (raw instanceof Api.BotMenuButtonCommands) {
    return {type: 'commands'};
  }
  if (raw instanceof Api.BotMenuButtonDefault) {
    return {type: 'default'};
  }

  const rec = raw as {className?: string; text?: string; url?: string};
  if (
    (rec.className === 'BotMenuButton' || rec.className === 'BotMenuButtonWebView') &&
    rec.text &&
    rec.url
  ) {
    return {type: 'webview', text: String(rec.text).trim(), url: String(rec.url).trim()};
  }
  if (rec.className === 'BotMenuButtonCommands') {
    return {type: 'commands'};
  }
  return {type: 'default'};
}

async function resolveInputEntitySafe(
  client: TelegramClient,
  id: string
): Promise<Api.TypeInputPeer> {
  const trimmed = id.trim();
  if (/^-?\d+$/.test(trimmed)) {
    try {
      return await client.getInputEntity(bigInt(trimmed));
    } catch {
      const entity = await client.getEntity(bigInt(trimmed));
      return await client.getInputEntity(entity);
    }
  }
  return await client.getInputEntity(trimmed);
}

export async function fetchBotMenuData(
  client: TelegramClient,
  botId: string,
  forceRefresh = false
): Promise<BotMenuData | null> {
  if (!botId) return null;
  const cached = botMenuCache.get(botId);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < BOT_MENU_TTL_MS) {
    return cached.data;
  }

  try {
    const inputEntity = await resolveInputEntitySafe(client, botId);
    const fullUserRes = await client.invoke(
      new Api.users.GetFullUser({
        id: inputEntity,
      })
    );

    const botUser = fullUserRes.users.find(
      (u): u is Api.User =>
        u instanceof Api.User && (u.id.toString() === botId || Boolean(u.bot))
    );
    const botInfo = fullUserRes.fullUser?.botInfo;

    const commands: BotCommandItem[] = Array.isArray(botInfo?.commands)
      ? botInfo.commands
          .map((c) => ({
            command: String(c.command || '').replace(/^\/+/, '').trim(),
            description: String(c.description || '').trim(),
          }))
          .filter((c) => Boolean(c.command))
      : [];

    const menuButton = parseBotMenuButton(botInfo?.menuButton);
    const botTitle = botUser
      ? [botUser.firstName, botUser.lastName].filter(Boolean).join(' ').trim() ||
        botUser.username ||
        'Бот'
      : 'Бот';

    const data: BotMenuData = {
      botId,
      botTitle,
      botUsername: botUser?.username || undefined,
      isVerified: Boolean(botUser?.verified),
      commands,
      menuButton,
    };
    botMenuCache.set(botId, {data, fetchedAt: Date.now()});
    return data;
  } catch (err) {
    console.warn('[BotMiniApp] Failed to fetch bot menu data:', err);
    return cached?.data ?? null;
  }
}

// ==================== MTPROTO WEBVIEW LAUNCH ====================

export interface RequestWebViewResult {
  url: string;
  queryId?: string;
}

function extractStartParamFromUrl(urlStr?: string): string | undefined {
  if (!urlStr) return undefined;
  try {
    const parsed = new URL(urlStr);
    const val =
      parsed.searchParams.get('startapp') ||
      parsed.searchParams.get('tgWebAppStartParam') ||
      '';
    return val.trim() || undefined;
  } catch {
    return undefined;
  }
}

function randomQueryId64(): bigInt.BigInteger {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 8; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[0] &= 0x7f; // keep positive signed int64
  let hex = '';
  for (let i = 0; i < 8; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return bigInt(hex, 16);
}

export async function requestBotWebViewUrl(
  client: TelegramClient,
  params: MiniAppLaunchParams
): Promise<RequestWebViewResult> {
  const botInput = await resolveInputEntitySafe(client, params.botId);
  const peerInput = params.peerId
    ? await resolveInputEntitySafe(client, params.peerId)
    : botInput;
  const platform = getWebAppPlatform();
  const themeParams = new Api.DataJSON({
    data: JSON.stringify(LUNA_WEBAPP_THEME_PARAMS),
  });
  const startParam =
    params.startParam?.trim() || extractStartParamFromUrl(params.url) || undefined;

  // 1. Named Mini App (t.me/botname/appname) -> GetBotApp + RequestAppWebView
  if (params.mode === 'app' && params.shortName) {
    try {
      const botUserInput =
        botInput instanceof Api.InputPeerUser
          ? new Api.InputUser({
              userId: botInput.userId,
              accessHash: botInput.accessHash,
            })
          : botInput instanceof Api.InputPeerSelf
            ? new Api.InputUserSelf()
            : botInput;

      const appRes = await client.invoke(
        new Api.messages.GetBotApp({
          app: new Api.InputBotAppShortName({
            botId: botUserInput as Api.TypeInputUser,
            shortName: params.shortName,
          }),
          hash: bigInt.zero,
        })
      );

      if (appRes.app instanceof Api.BotApp) {
        const res = await client.invoke(
          new Api.messages.RequestAppWebView({
            peer: peerInput,
            app: new Api.InputBotAppID({
              id: appRes.app.id,
              accessHash: appRes.app.accessHash,
            }),
            startParam,
            themeParams,
            platform,
            writeAllowed: true,
            fullscreen: params.fullscreen ? true : undefined,
          })
        );
        if (res?.url) {
          return {url: res.url};
        }
      }
    } catch (err) {
      console.warn('[BotMiniApp] RequestAppWebView fallback to RequestWebView:', err);
    }
  }

  // 2. KeyboardButtonSimpleWebView -> RequestSimpleWebView
  if (params.mode === 'simple') {
    const res = await client.invoke(
      new Api.messages.RequestSimpleWebView({
        bot: botInput,
        url: params.url || undefined,
        startParam,
        themeParams,
        platform,
        fullscreen: params.fullscreen ? true : undefined,
      })
    );
    if (!res?.url) {
      throw new Error('Telegram не вернул ссылку для запуска Mini App');
    }
    return {url: res.url};
  }

  // 3. Standard WebView (BotMenuButton / KeyboardButtonWebView) -> RequestWebView
  const webViewResult = await client.invoke(
    new Api.messages.RequestWebView({
      peer: peerInput,
      bot: botInput,
      platform,
      url: params.url || undefined,
      startParam,
      themeParams,
      fromBotMenu: params.fromBotMenu ? true : undefined,
      fullscreen: params.fullscreen ? true : undefined,
    })
  );

  if (!webViewResult?.url) {
    throw new Error('Telegram не вернул подписанную ссылку Mini App');
  }

  const queryId =
    webViewResult instanceof Api.WebViewResultUrl && webViewResult.queryId
      ? webViewResult.queryId.toString()
      : undefined;

  return {url: webViewResult.url, queryId};
}

export async function sendWebViewDataToBot(
  client: TelegramClient,
  botId: string,
  buttonText: string,
  data: string
): Promise<void> {
  const botInput = await resolveInputEntitySafe(client, botId);
  await client.invoke(
    new Api.messages.SendWebViewData({
      bot: botInput,
      randomId: randomQueryId64(),
      buttonText: buttonText || 'Web App',
      data,
    })
  );
}
