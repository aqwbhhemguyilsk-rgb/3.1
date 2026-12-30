export interface TelegramAppConfig {
  apiId: number;
  apiHash: string;
}

let runtimeConfig: TelegramAppConfig | null = null;
let runtimeFetchPromise: Promise<TelegramAppConfig | null> | null = null;
const configListeners = new Set<(cfg: TelegramAppConfig | null) => void>();

function normalizeEnvValue(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();
}

function parseConfig(rawId: unknown, rawHash: unknown): TelegramAppConfig | null {
  const idStr = normalizeEnvValue(rawId);
  const hashStr = normalizeEnvValue(rawHash);
  const apiId = Number(idStr);

  if (!idStr || !Number.isFinite(apiId) || apiId <= 0 || hashStr.length < 16) {
    return null;
  }

  return {apiId, apiHash: hashStr};
}

/**
 * Reads Telegram MTProto app credentials from build-time Vite env
 * (VITE_TG_API_ID / VITE_TG_API_HASH) or runtime server config (/api/tg-config).
 */
export function getBundledTelegramConfig(): TelegramAppConfig | null {
  const buildCfg = parseConfig(
    import.meta.env.VITE_TG_API_ID,
    import.meta.env.VITE_TG_API_HASH
  );
  if (buildCfg) return buildCfg;
  return runtimeConfig;
}

export function subscribeTelegramConfig(
  listener: (cfg: TelegramAppConfig | null) => void
): () => void {
  configListeners.add(listener);
  return () => {
    configListeners.delete(listener);
  };
}

/**
 * Fetches Telegram app credentials from the Node server (/api/tg-config)
 * when build-time VITE_* variables are not yet embedded in the client bundle.
 */
export async function loadTelegramConfigFromServer(
  force = false
): Promise<TelegramAppConfig | null> {
  const existing = parseConfig(
    import.meta.env.VITE_TG_API_ID,
    import.meta.env.VITE_TG_API_HASH
  );
  if (existing) return existing;
  if (runtimeConfig && !force) return runtimeConfig;
  if (runtimeFetchPromise && !force) return runtimeFetchPromise;

  runtimeFetchPromise = (async () => {
    try {
      const resp = await fetch('/api/tg-config', {
        cache: 'no-store',
        headers: {Accept: 'application/json'},
      });
      if (!resp.ok) return runtimeConfig;
      const data = (await resp.json()) as {
        configured?: boolean;
        apiId?: number | string | null;
        apiHash?: string | null;
      };
      const parsed = data?.configured ? parseConfig(data.apiId, data.apiHash) : null;
      runtimeConfig = parsed;
      configListeners.forEach((cb) => cb(parsed));
      return parsed;
    } catch {
      return runtimeConfig;
    } finally {
      runtimeFetchPromise = null;
    }
  })();

  return runtimeFetchPromise;
}

/**
 * Репозиторий GitHub для проверки и скачивания обновлений Luna-Gram.apk.
 * Укажите имя в формате "OWNER/REPO".
 */
export const GITHUB_REPO = 'llewn/3.9';

export const UPDATE_APK_NAME = 'Luna-Gram.apk';

/**
 * Текущая версия приложения, подставляется при сборке через VITE_APP_VERSION
 * и VITE_APP_VERSION_CODE (из GitHub Actions / package.json).
 */
export const APP_VERSION =
  String(import.meta.env.VITE_APP_VERSION ?? '2.1.0').trim() || '2.1.0';

export const APP_VERSION_CODE =
  Number(import.meta.env.VITE_APP_VERSION_CODE ?? '102') || 102;
