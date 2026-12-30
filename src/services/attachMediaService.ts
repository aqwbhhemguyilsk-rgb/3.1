export interface NativeGalleryItem {
  id: string;
  numericId?: number;
  uri: string;
  kind: 'photo' | 'video';
  name: string;
  mimeType: string;
  size: number;
  dateModified: number;
  width: number;
  height: number;
  album: string;
  duration: number;
  thumbBase64?: string;
}

export interface NativeAudioItem {
  id: string;
  uri: string;
  name: string;
  title: string;
  artist: string;
  album: string;
  mimeType: string;
  size: number;
  duration: number;
  dateModified: number;
}

export interface NativeStorageRoot {
  id: string;
  label: string;
  path: string;
}

export interface NativeDirEntry {
  name: string;
  path: string;
  uri: string;
  isDir: boolean;
  size: number;
  dateModified: number;
  mimeType: string;
}

export interface AttachPermResult {
  granted: boolean;
  hasMedia: boolean;
  hasAudio: boolean;
  partial: boolean;
  permanentlyDenied: boolean;
}

export interface GalleryPageResult {
  items: NativeGalleryItem[];
  albums: string[];
  total: number;
  hasMore: boolean;
  partialAccess: boolean;
  error?: string;
}

export interface AudioPageResult {
  items: NativeAudioItem[];
  total: number;
  hasMore: boolean;
  error?: string;
}

export interface DirListingResult {
  path: string;
  parentPath: string | null;
  isDownloads?: boolean;
  entries: NativeDirEntry[];
  error?: string;
}

interface NativeLunaAttachBridge {
  isAvailable?: () => boolean;
  hasMediaPermission?: () => boolean;
  hasPartialMediaAccess?: () => boolean;
  hasAudioPermission?: () => boolean;
  requestAttachPermissions?: (needAudio: boolean) => void;
  getStorageRoots?: () => string;
  loadGalleryMedia?: (
    requestId: string,
    offset: number,
    limit: number,
    albumFilter: string
  ) => void;
  loadAudioFiles?: (
    requestId: string,
    offset: number,
    limit: number,
    query: string
  ) => void;
  listDirectory?: (requestId: string, target: string) => void;
  openLocalFile?: (uriOrPath: string) => string;
  readLocalFileChunk?: (sessionId: string, maxBytes: number) => string;
  closeLocalFile?: (sessionId: string) => void;
}

declare global {
  interface Window {
    LunaAttach?: NativeLunaAttachBridge;
  }
}

let reqCounter = 1;
const makeReqId = (prefix: string) => `${prefix}_${Date.now()}_${reqCounter++}`;

// Lightweight in-memory caches so reopening the sheet feels instantaneous
let cachedGallery: {
  items: NativeGalleryItem[];
  albums: string[];
  total: number;
  hasMore: boolean;
  partialAccess: boolean;
} | null = null;
let cachedAudio: {
  items: NativeAudioItem[];
  total: number;
  hasMore: boolean;
} | null = null;

export function getCachedNativeGallery() {
  return cachedGallery;
}

export function getCachedNativeAudio() {
  return cachedAudio;
}

export function isNativeAttachAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.LunaAttach?.isAvailable?.())
  );
}

export function hasNativeMediaPermission(): boolean {
  try {
    return Boolean(window.LunaAttach?.hasMediaPermission?.());
  } catch {
    return false;
  }
}

export function hasNativePartialMediaAccess(): boolean {
  try {
    return Boolean(window.LunaAttach?.hasPartialMediaAccess?.());
  } catch {
    return false;
  }
}

export function hasNativeAudioPermission(): boolean {
  try {
    return Boolean(window.LunaAttach?.hasAudioPermission?.());
  } catch {
    return false;
  }
}

export async function requestNativeAttachPermissions(
  needAudio: boolean
): Promise<AttachPermResult> {
  const bridge = window.LunaAttach;
  if (!bridge?.requestAttachPermissions) {
    return {
      granted: false,
      hasMedia: false,
      hasAudio: false,
      partial: false,
      permanentlyDenied: false,
    };
  }

  return await new Promise<AttachPermResult>((resolve) => {
    let settled = false;
    const finish = (res: AttachPermResult) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('luna-attach-perm-result', onResult);
      window.clearTimeout(timer);
      resolve(res);
    };

    const onResult = (ev: Event) => {
      const detail = (ev as CustomEvent<Partial<AttachPermResult>>).detail ?? {};
      finish({
        granted: Boolean(detail.granted),
        hasMedia: Boolean(detail.hasMedia),
        hasAudio: Boolean(detail.hasAudio),
        partial: Boolean(detail.partial),
        permanentlyDenied: Boolean(detail.permanentlyDenied),
      });
    };

    const timer = window.setTimeout(
      () =>
        finish({
          granted: false,
          hasMedia: false,
          hasAudio: false,
          partial: false,
          permanentlyDenied: false,
        }),
      45_000
    );

    window.addEventListener('luna-attach-perm-result', onResult);
    try {
      bridge.requestAttachPermissions?.(needAudio);
    } catch {
      finish({
        granted: false,
        hasMedia: false,
        hasAudio: false,
        partial: false,
        permanentlyDenied: false,
      });
    }
  });
}

export function getNativeStorageRoots(): NativeStorageRoot[] {
  const bridge = window.LunaAttach;
  if (!bridge?.getStorageRoots) return [];
  try {
    const raw = bridge.getStorageRoots();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as NativeStorageRoot[]) : [];
  } catch {
    return [];
  }
}

export async function loadNativeGallery(
  offset = 0,
  limit = 48,
  albumFilter = ''
): Promise<GalleryPageResult> {
  const bridge = window.LunaAttach;
  if (!bridge?.loadGalleryMedia) {
    return {
      items: [],
      albums: [],
      total: 0,
      hasMore: false,
      partialAccess: false,
      error: 'unavailable',
    };
  }

  const requestId = makeReqId('gal');
  return await new Promise<GalleryPageResult>((resolve) => {
    let settled = false;
    const finish = (res: GalleryPageResult) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('luna-attach-gallery-result', onResult);
      window.clearTimeout(timer);
      if (!res.error && !albumFilter) {
        if (offset === 0) {
          cachedGallery = {
            items: res.items,
            albums: res.albums,
            total: res.total,
            hasMore: res.hasMore,
            partialAccess: res.partialAccess,
          };
        } else if (cachedGallery) {
          const seen = new Set(cachedGallery.items.map((x) => x.id));
          const merged = [
            ...cachedGallery.items,
            ...res.items.filter((x) => !seen.has(x.id)),
          ];
          cachedGallery = {
            items: merged,
            albums: res.albums.length ? res.albums : cachedGallery.albums,
            total: res.total,
            hasMore: res.hasMore,
            partialAccess: res.partialAccess,
          };
        }
      }
      resolve(res);
    };

    const onResult = (ev: Event) => {
      const detail = (ev as CustomEvent<GalleryPageResult & {requestId?: string}>).detail;
      if (!detail || detail.requestId !== requestId) return;
      finish({
        items: Array.isArray(detail.items) ? detail.items : [],
        albums: Array.isArray(detail.albums) ? detail.albums : [],
        total: typeof detail.total === 'number' ? detail.total : 0,
        hasMore: Boolean(detail.hasMore),
        partialAccess: Boolean(detail.partialAccess),
        error: detail.error,
      });
    };

    const timer = window.setTimeout(
      () =>
        finish({
          items: [],
          albums: [],
          total: 0,
          hasMore: false,
          partialAccess: false,
          error: 'timeout',
        }),
      20_000
    );

    window.addEventListener('luna-attach-gallery-result', onResult);
    try {
      bridge.loadGalleryMedia?.(requestId, offset, limit, albumFilter);
    } catch {
      finish({
        items: [],
        albums: [],
        total: 0,
        hasMore: false,
        partialAccess: false,
        error: 'bridge_error',
      });
    }
  });
}

export async function loadNativeAudio(
  offset = 0,
  limit = 60,
  query = ''
): Promise<AudioPageResult> {
  const bridge = window.LunaAttach;
  if (!bridge?.loadAudioFiles) {
    return {items: [], total: 0, hasMore: false, error: 'unavailable'};
  }

  const requestId = makeReqId('aud');
  return await new Promise<AudioPageResult>((resolve) => {
    let settled = false;
    const finish = (res: AudioPageResult) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('luna-attach-audio-result', onResult);
      window.clearTimeout(timer);
      if (!res.error && !query.trim()) {
        if (offset === 0) {
          cachedAudio = {
            items: res.items,
            total: res.total,
            hasMore: res.hasMore,
          };
        } else if (cachedAudio) {
          const seen = new Set(cachedAudio.items.map((x) => x.id));
          cachedAudio = {
            items: [
              ...cachedAudio.items,
              ...res.items.filter((x) => !seen.has(x.id)),
            ],
            total: res.total,
            hasMore: res.hasMore,
          };
        }
      }
      resolve(res);
    };

    const onResult = (ev: Event) => {
      const detail = (ev as CustomEvent<AudioPageResult & {requestId?: string}>).detail;
      if (!detail || detail.requestId !== requestId) return;
      finish({
        items: Array.isArray(detail.items) ? detail.items : [],
        total: typeof detail.total === 'number' ? detail.total : 0,
        hasMore: Boolean(detail.hasMore),
        error: detail.error,
      });
    };

    const timer = window.setTimeout(
      () =>
        finish({
          items: [],
          total: 0,
          hasMore: false,
          error: 'timeout',
        }),
      20_000
    );

    window.addEventListener('luna-attach-audio-result', onResult);
    try {
      bridge.loadAudioFiles?.(requestId, offset, limit, query);
    } catch {
      finish({
        items: [],
        total: 0,
        hasMore: false,
        error: 'bridge_error',
      });
    }
  });
}

export async function listNativeDirectory(
  target: string
): Promise<DirListingResult> {
  const bridge = window.LunaAttach;
  if (!bridge?.listDirectory) {
    return {path: '', parentPath: null, entries: [], error: 'unavailable'};
  }

  const requestId = makeReqId('dir');
  return await new Promise<DirListingResult>((resolve) => {
    let settled = false;
    const finish = (res: DirListingResult) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('luna-attach-dir-result', onResult);
      window.clearTimeout(timer);
      resolve(res);
    };

    const onResult = (ev: Event) => {
      const detail = (ev as CustomEvent<DirListingResult & {requestId?: string}>).detail;
      if (!detail || detail.requestId !== requestId) return;
      finish({
        path: detail.path || '',
        parentPath: detail.parentPath ?? null,
        isDownloads: Boolean(detail.isDownloads),
        entries: Array.isArray(detail.entries) ? detail.entries : [],
        error: detail.error,
      });
    };

    const timer = window.setTimeout(
      () =>
        finish({
          path: '',
          parentPath: null,
          entries: [],
          error: 'timeout',
        }),
      15_000
    );

    window.addEventListener('luna-attach-dir-result', onResult);
    try {
      bridge.listDirectory?.(requestId, target);
    } catch {
      finish({
        path: '',
        parentPath: null,
        entries: [],
        error: 'bridge_error',
      });
    }
  });
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function readNativeItemAsFile(
  uriOrPath: string,
  fallbackName = 'file',
  fallbackMimeType = 'application/octet-stream'
): Promise<File> {
  const bridge = window.LunaAttach;
  if (!bridge?.openLocalFile || !bridge?.readLocalFileChunk || !bridge?.closeLocalFile) {
    throw new Error('Нативный доступ к файлам недоступен');
  }

  const openRaw = bridge.openLocalFile(uriOrPath);
  const info = JSON.parse(openRaw) as {
    sessionId?: string;
    name?: string;
    mimeType?: string;
    size?: number;
    error?: string;
  };
  if (info.error || !info.sessionId) {
    throw new Error(`Не удалось открыть файл (${info.error || 'unknown'})`);
  }

  const sessionId = info.sessionId;
  const chunks: BlobPart[] = [];
  try {
    // 256 KB per chunk keeps WebView bridge responsive and avoids OOM
    const CHUNK_SIZE = 256 * 1024;
    while (true) {
      const b64 = bridge.readLocalFileChunk(sessionId, CHUNK_SIZE);
      if (!b64) break;
      chunks.push(base64ToUint8Array(b64) as BlobPart);
      // Yield to UI event loop on large files
      if (chunks.length % 4 === 0) {
        await new Promise((r) => window.setTimeout(r, 0));
      }
    }
  } finally {
    try {
      bridge.closeLocalFile(sessionId);
    } catch {
      // ignore
    }
  }

  const fileName = info.name || fallbackName;
  const mimeType = info.mimeType || fallbackMimeType;
  return new File(chunks, fileName, {type: mimeType, lastModified: Date.now()});
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10_240 ? 1 : 0)} КБ`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} МБ`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} ГБ`;
}

export function formatMediaDuration(sec: number): string {
  if (!sec || sec <= 0) return '';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}
