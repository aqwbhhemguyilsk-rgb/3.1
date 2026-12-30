import QRCode from 'qrcode';
import {Api, TelegramClient} from 'teleproto';
import {Raw} from 'teleproto/events';
import {LogLevel} from 'teleproto/extensions/Logger';
import {StringSession} from 'teleproto/sessions';

export type QrLoginStatus =
  | {state: 'loading'; hint?: string}
  | {state: 'confirming'}
  | {state: 'ready'; svgDataUrl: string; loginUrl: string; expiresAt: number; totalSec: number}
  | {state: 'password_required'; client: TelegramClient; session: string; hint?: string}
  | {state: 'success'; session: string}
  | {state: 'error'; message: string; retryable?: boolean};

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function extractErrorCode(err: unknown): string {
  if (err && typeof err === 'object') {
    const withCode = err as {errorMessage?: unknown; message?: unknown};
    if (typeof withCode.errorMessage === 'string' && withCode.errorMessage.trim()) {
      return withCode.errorMessage.trim();
    }
    if (typeof withCode.message === 'string' && withCode.message.trim()) {
      return withCode.message.trim();
    }
  }
  return String(err ?? '');
}

function formatQrErrorMessage(raw: string): string {
  if (/API_ID_INVALID|API_ID_PUBLISHED_FLOOD/i.test(raw)) {
    return 'Неверный API ID или API Hash';
  }
  if (/FLOOD_WAIT_(\d+)/i.test(raw)) {
    const sec = Number(raw.match(/FLOOD_WAIT_(\d+)/i)?.[1] ?? 0);
    return sec > 0
      ? `Слишком много попыток. Повторите через ${sec} сек.`
      : 'Слишком много попыток. Подождите немного';
  }
  if (/NETWORK|TIMEOUT|CONNECTION|SOCKET|DISCONNECTED|Not connected/i.test(raw)) {
    return 'Не удалось подключиться к серверам Telegram. Проверьте интернет и попробуйте снова';
  }
  if (/AUTH_TOKEN_ALREADY_ACCEPTED/i.test(raw)) {
    return 'Этот QR-код уже использован. Нажмите «Обновить»';
  }
  if (/AUTH_TOKEN_EXPIRED|AUTH_TOKEN_INVALID/i.test(raw)) {
    return 'Срок действия QR-кода истёк. Создаём новый…';
  }
  if (/AUTH_RESTART/i.test(raw)) {
    return 'Сессия входа перезапускается. Попробуйте снова';
  }
  return raw || 'Не удалось создать QR-код входа';
}

export interface QrLoginController {
  stop: () => void;
  refresh: () => void;
}

/**
 * Starts real Telegram MTProto QR login (`auth.ExportLoginToken`).
 * Listens for `UpdateLoginToken` for instant scan detection, handles
 * DC migration (`auth.LoginTokenMigrateTo`), recovers transparently from
 * token expiration/network blips, and handles 2FA (`SESSION_PASSWORD_NEEDED`).
 */
export function startQrLogin(
  rawApiId: number,
  rawApiHash: string,
  onStatus: (status: QrLoginStatus) => void
): QrLoginController {
  const apiId = Number(rawApiId);
  const apiHash = String(rawApiHash ?? '').trim();

  let stopped = false;
  let client: TelegramClient | null = null;
  let timerId: number | null = null;
  let expiresAtMs = 0;
  let lastTotalSec = 30;
  let busy = false;
  let pendingRefresh = false;
  let handoffDone = false;
  let transientErrors = 0;
  let updateHandler: ((update: unknown) => void) | null = null;
  let rawFilter: Raw | null = null;

  const clearTimer = () => {
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
  };

  const detachUpdateListener = (target: TelegramClient | null) => {
    if (target && updateHandler && rawFilter) {
      try {
        target.removeEventHandler(updateHandler as never, rawFilter);
      } catch {
        // ignore
      }
    }
    updateHandler = null;
    rawFilter = null;
  };

  const cleanupClient = () => {
    const old = client;
    detachUpdateListener(old);
    if (old && !handoffDone) {
      client = null;
      void old.disconnect().catch(() => undefined);
    }
  };

  const scheduleNext = (delayMs: number) => {
    if (stopped) return;
    clearTimer();
    timerId = window.setTimeout(() => {
      void tick(false);
    }, delayMs);
  };

  const attachUpdateListener = (target: TelegramClient) => {
    if (updateHandler) return;
    const handler = (update: unknown) => {
      if (stopped) return;
      if (update instanceof Api.UpdateLoginToken) {
        onStatus({state: 'confirming'});
        clearTimer();
        if (busy) {
          pendingRefresh = true;
        } else {
          void tick(false);
        }
      }
    };
    const filter = new Raw({types: [Api.UpdateLoginToken]});
    updateHandler = handler;
    rawFilter = filter;
    try {
      target.addEventHandler(handler as never, filter);
    } catch {
      // Fallback polling still handles login completion
    }
  };

  const ensureClient = async (): Promise<TelegramClient> => {
    if (!Number.isFinite(apiId) || apiId <= 0 || apiHash.length < 16) {
      throw new Error('API_ID_INVALID');
    }
    if (client && client.connected) {
      attachUpdateListener(client);
      return client;
    }
    if (client) {
      detachUpdateListener(client);
      const stale = client;
      client = null;
      await stale.disconnect().catch(() => undefined);
    }

    const session = new StringSession('');
    const nextClient = new TelegramClient(session, apiId, apiHash, {
      connectionRetries: 6,
      reconnectRetries: 6,
      requestRetries: 3,
      retryDelay: 400,
      timeout: 12,
      autoReconnect: true,
      deviceModel: 'Luna',
      systemVersion: 'Web',
      appVersion: '2.1.0',
      langCode: 'ru',
      systemLangCode: 'ru-RU',
    });
    nextClient.setLogLevel(LogLevel.NONE);
    nextClient.onError = async (err: Error) => {
      const msg = extractErrorCode(err);
      if (/TIMEOUT|NOT_CONNECTED|Not connected|CONNECTION_CLOSED|DISCONNECTED/i.test(msg)) {
        return;
      }
      console.warn('[QR Auth]', msg);
    };

    await nextClient.connect();
    if (stopped) {
      await nextClient.disconnect().catch(() => undefined);
      throw new Error('STOPPED');
    }
    client = nextClient;
    attachUpdateListener(nextClient);
    return nextClient;
  };

  const finishWithSuccess = async (activeClient: TelegramClient) => {
    detachUpdateListener(activeClient);
    const savedSession = String(activeClient.session.save() || '');
    clearTimer();
    stopped = true;
    // Disconnect temporary QR client before handing the saved session to the main client
    client = null;
    await activeClient.disconnect().catch(() => undefined);
    onStatus({state: 'success', session: savedSession});
  };

  const handlePasswordRequired = async (activeClient: TelegramClient) => {
    handoffDone = true;
    detachUpdateListener(activeClient);
    clearTimer();
    stopped = true;
    let hint: string | undefined;
    try {
      const pw = await activeClient.invoke(new Api.account.GetPassword());
      if (pw instanceof Api.account.Password && pw.hint) {
        hint = pw.hint;
      }
    } catch {
      // optional hint
    }
    onStatus({
      state: 'password_required',
      client: activeClient,
      session: String(activeClient.session.save() || ''),
      hint,
    });
  };

  const handleMigration = async (
    activeClient: TelegramClient,
    initialResult: Api.auth.LoginTokenMigrateTo
  ): Promise<boolean> => {
    onStatus({state: 'confirming'});
    let current: Api.auth.TypeLoginToken = initialResult;
    for (let hop = 0; hop < 3; hop += 1) {
      if (!(current instanceof Api.auth.LoginTokenMigrateTo)) break;
      await activeClient._switchDC(current.dcId);
      if (stopped) return true;
      current = await activeClient.invoke(
        new Api.auth.ImportLoginToken({token: current.token})
      );
      if (stopped) return true;
      if (current instanceof Api.auth.LoginTokenSuccess) {
        await finishWithSuccess(activeClient);
        return true;
      }
    }
    return false;
  };

  const tick = async (forceRefresh = false) => {
    if (stopped) return;
    if (busy) {
      if (forceRefresh) pendingRefresh = true;
      return;
    }
    busy = true;
    try {
      const activeClient = await ensureClient();
      const result = await activeClient.invoke(
        new Api.auth.ExportLoginToken({
          apiId,
          apiHash,
          exceptIds: [],
        })
      );
      if (stopped) return;
      transientErrors = 0;

      if (result instanceof Api.auth.LoginTokenSuccess) {
        await finishWithSuccess(activeClient);
        return;
      }

      if (result instanceof Api.auth.LoginTokenMigrateTo) {
        const done = await handleMigration(activeClient, result);
        if (!done && !stopped) {
          scheduleNext(1200);
        }
        return;
      }

      if (result instanceof Api.auth.LoginToken) {
        const nextExpiresMs = result.expires * 1000;
        const shouldRender =
          forceRefresh || expiresAtMs === 0 || nextExpiresMs !== expiresAtMs;
        expiresAtMs = nextExpiresMs;

        if (shouldRender) {
          const totalSec = Math.max(
            5,
            Math.min(60, Math.round((nextExpiresMs - Date.now()) / 1000) || 30)
          );
          lastTotalSec = totalSec;
          const tokenBytes = new Uint8Array(result.token);
          const tokenB64 = toBase64Url(tokenBytes);
          const loginUrl = `tg://login?token=${tokenB64}`;
          const svgDataUrl = await QRCode.toDataURL(loginUrl, {
            errorCorrectionLevel: 'M',
            margin: 2,
            width: 300,
            color: {
              dark: '#05080F',
              light: '#FFFFFF',
            },
          });
          if (stopped) return;
          onStatus({
            state: 'ready',
            svgDataUrl,
            loginUrl,
            expiresAt: expiresAtMs,
            totalSec: lastTotalSec,
          });
        }

        const remaining = expiresAtMs - Date.now();
        scheduleNext(remaining <= 2000 ? 900 : 2800);
        return;
      }

      scheduleNext(2200);
    } catch (err: unknown) {
      if (stopped) return;
      const raw = extractErrorCode(err);
      if (raw === 'STOPPED') return;

      if (raw.includes('SESSION_PASSWORD_NEEDED') && client) {
        await handlePasswordRequired(client);
        return;
      }

      // Recover automatically on expired/invalid QR tokens
      if (/AUTH_TOKEN_EXPIRED|AUTH_TOKEN_INVALID|AUTH_RESTART/i.test(raw)) {
        expiresAtMs = 0;
        scheduleNext(700);
        return;
      }

      // Respect Telegram FLOOD_WAIT smoothly
      const floodMatch = raw.match(/FLOOD_WAIT_(\d+)/i);
      if (floodMatch) {
        const waitSec = Math.max(2, Number(floodMatch[1]) || 5);
        onStatus({
          state: 'error',
          message: formatQrErrorMessage(raw),
          retryable: true,
        });
        scheduleNext(Math.min(waitSec, 60) * 1000 + 300);
        return;
      }

      // Retry transient network/timeout blips up to 2 times before showing an error card
      if (
        /TIMEOUT|NETWORK|CONNECTION|SOCKET|DISCONNECTED|Not connected/i.test(raw) &&
        transientErrors < 2
      ) {
        transientErrors += 1;
        onStatus({
          state: 'loading',
          hint: 'Повторное подключение…',
        });
        scheduleNext(1200 * transientErrors);
        return;
      }

      onStatus({
        state: 'error',
        message: formatQrErrorMessage(raw),
        retryable: !/API_ID_INVALID/i.test(raw),
      });
    } finally {
      busy = false;
      if (pendingRefresh && !stopped) {
        pendingRefresh = false;
        void tick(true);
      }
    }
  };

  onStatus({state: 'loading'});
  void tick(true);

  return {
    stop: () => {
      stopped = true;
      pendingRefresh = false;
      clearTimer();
      cleanupClient();
    },
    refresh: () => {
      if (stopped) return;
      clearTimer();
      expiresAtMs = 0;
      transientErrors = 0;
      onStatus({state: 'loading'});
      if (busy) {
        pendingRefresh = true;
      } else {
        void tick(true);
      }
    },
  };
}

/**
 * Generates a QR code data URL for any invite link or URL (locally, no external API).
 */
export async function generateLinkQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 260,
    color: {
      dark: '#050507',
      light: '#FFFFFF',
    },
  });
}
