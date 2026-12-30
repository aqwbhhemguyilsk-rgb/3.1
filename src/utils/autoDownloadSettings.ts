export interface AutoDownloadSettings {
  photos: boolean;
  videos: boolean;
  files: boolean;
  stickers: boolean;
}

export interface NetworkAutoDownloadProfile {
  enabled: boolean;
  photos: boolean;
  videos: boolean;
  files: boolean;
  stickers: boolean;
  mediaLimitMb: number;
  filesLimitMb: number;
}

export interface SaveToGallerySettings {
  privateChats: boolean;
  groups: boolean;
  channels: boolean;
}

export interface ExtendedDataStorageSettings {
  mobile: NetworkAutoDownloadProfile;
  wifi: NetworkAutoDownloadProfile;
  saveToGallery: SaveToGallerySettings;
}

export const AUTO_DOWNLOAD_STORAGE_KEY = 'luna_auto_download_settings_v1';
export const DATA_STORAGE_EXTENDED_KEY = 'luna_data_storage_extended_v1';

export const DEFAULT_AUTO_DOWNLOAD_SETTINGS: AutoDownloadSettings = {
  photos: true,
  videos: true,
  files: false,
  stickers: true,
};

export const DEFAULT_EXTENDED_DATA_SETTINGS: ExtendedDataStorageSettings = {
  mobile: {
    enabled: true,
    photos: true,
    videos: true,
    files: false,
    stickers: true,
    mediaLimitMb: 10,
    filesLimitMb: 1,
  },
  wifi: {
    enabled: true,
    photos: true,
    videos: true,
    files: true,
    stickers: true,
    mediaLimitMb: 15,
    filesLimitMb: 5,
  },
  saveToGallery: {
    privateChats: false,
    groups: false,
    channels: false,
  },
};

export function loadAutoDownloadSettings(): AutoDownloadSettings {
  try {
    const raw = localStorage.getItem(AUTO_DOWNLOAD_STORAGE_KEY);
    if (!raw) return {...DEFAULT_AUTO_DOWNLOAD_SETTINGS};
    const parsed = JSON.parse(raw) as Partial<AutoDownloadSettings> | null;
    if (!parsed || typeof parsed !== 'object') {
      return {...DEFAULT_AUTO_DOWNLOAD_SETTINGS};
    }
    return {
      photos:
        typeof parsed.photos === 'boolean'
          ? parsed.photos
          : DEFAULT_AUTO_DOWNLOAD_SETTINGS.photos,
      videos:
        typeof parsed.videos === 'boolean'
          ? parsed.videos
          : DEFAULT_AUTO_DOWNLOAD_SETTINGS.videos,
      files:
        typeof parsed.files === 'boolean'
          ? parsed.files
          : DEFAULT_AUTO_DOWNLOAD_SETTINGS.files,
      stickers:
        typeof parsed.stickers === 'boolean'
          ? parsed.stickers
          : DEFAULT_AUTO_DOWNLOAD_SETTINGS.stickers,
    };
  } catch {
    return {...DEFAULT_AUTO_DOWNLOAD_SETTINGS};
  }
}

export function saveAutoDownloadSettings(next: AutoDownloadSettings): void {
  try {
    localStorage.setItem(AUTO_DOWNLOAD_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

function normalizeNetworkProfile(
  raw: Partial<NetworkAutoDownloadProfile> | undefined,
  fallback: NetworkAutoDownloadProfile
): NetworkAutoDownloadProfile {
  if (!raw || typeof raw !== 'object') return {...fallback};
  const clampMb = (val: unknown, fb: number, max: number) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fb;
    return Math.max(1, Math.min(max, Math.round(n * 10) / 10));
  };
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : fallback.enabled,
    photos: typeof raw.photos === 'boolean' ? raw.photos : fallback.photos,
    videos: typeof raw.videos === 'boolean' ? raw.videos : fallback.videos,
    files: typeof raw.files === 'boolean' ? raw.files : fallback.files,
    stickers: typeof raw.stickers === 'boolean' ? raw.stickers : fallback.stickers,
    mediaLimitMb: clampMb(raw.mediaLimitMb, fallback.mediaLimitMb, 100),
    filesLimitMb: clampMb(raw.filesLimitMb, fallback.filesLimitMb, 200),
  };
}

export function loadExtendedDataStorageSettings(): ExtendedDataStorageSettings {
  const legacy = loadAutoDownloadSettings();
  const baseDefaults: ExtendedDataStorageSettings = {
    mobile: {...DEFAULT_EXTENDED_DATA_SETTINGS.mobile, ...legacy},
    wifi: {...DEFAULT_EXTENDED_DATA_SETTINGS.wifi, ...legacy},
    saveToGallery: {...DEFAULT_EXTENDED_DATA_SETTINGS.saveToGallery},
  };
  try {
    const raw = localStorage.getItem(DATA_STORAGE_EXTENDED_KEY);
    if (!raw) return baseDefaults;
    const parsed = JSON.parse(raw) as Partial<ExtendedDataStorageSettings> | null;
    if (!parsed || typeof parsed !== 'object') return baseDefaults;
    const gal = parsed.saveToGallery;
    return {
      mobile: normalizeNetworkProfile(parsed.mobile, DEFAULT_EXTENDED_DATA_SETTINGS.mobile),
      wifi: normalizeNetworkProfile(parsed.wifi, DEFAULT_EXTENDED_DATA_SETTINGS.wifi),
      saveToGallery: {
        privateChats:
          typeof gal?.privateChats === 'boolean'
            ? gal.privateChats
            : DEFAULT_EXTENDED_DATA_SETTINGS.saveToGallery.privateChats,
        groups:
          typeof gal?.groups === 'boolean'
            ? gal.groups
            : DEFAULT_EXTENDED_DATA_SETTINGS.saveToGallery.groups,
        channels:
          typeof gal?.channels === 'boolean'
            ? gal.channels
            : DEFAULT_EXTENDED_DATA_SETTINGS.saveToGallery.channels,
      },
    };
  } catch {
    return baseDefaults;
  }
}

export function saveExtendedDataStorageSettings(next: ExtendedDataStorageSettings): void {
  try {
    localStorage.setItem(DATA_STORAGE_EXTENDED_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  // Keep legacy auto-download flags synced (enabled if active on either Wi-Fi or mobile)
  saveAutoDownloadSettings({
    photos: (next.wifi.enabled && next.wifi.photos) || (next.mobile.enabled && next.mobile.photos),
    videos: (next.wifi.enabled && next.wifi.videos) || (next.mobile.enabled && next.mobile.videos),
    files: (next.wifi.enabled && next.wifi.files) || (next.mobile.enabled && next.mobile.files),
    stickers:
      (next.wifi.enabled && next.wifi.stickers) || (next.mobile.enabled && next.mobile.stickers),
  });
}

export function resetExtendedDataStorageSettings(): ExtendedDataStorageSettings {
  const next: ExtendedDataStorageSettings = {
    mobile: {...DEFAULT_EXTENDED_DATA_SETTINGS.mobile},
    wifi: {...DEFAULT_EXTENDED_DATA_SETTINGS.wifi},
    saveToGallery: {...DEFAULT_EXTENDED_DATA_SETTINGS.saveToGallery},
  };
  saveExtendedDataStorageSettings(next);
  return next;
}

export function formatNetworkSummary(profile: NetworkAutoDownloadProfile): string {
  if (!profile.enabled) return 'Выключено';
  const parts: string[] = [];
  if (profile.photos || profile.videos) {
    parts.push(`Медиа (${profile.mediaLimitMb} MB)`);
  }
  if (profile.files) {
    parts.push(`файлы (${profile.filesLimitMb} MB)`);
  }
  if (profile.stickers && parts.length === 0) {
    parts.push('стикеры');
  }
  return parts.length > 0 ? parts.join(', ') : 'Выключено';
}
