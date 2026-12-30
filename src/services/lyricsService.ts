import {Capacitor, CapacitorHttp} from '@capacitor/core';

export type LyricsSource =
  | 'embedded'
  | 'lrclib-synced'
  | 'lrclib-plain'
  | 'genius'
  | 'lyrics-ovh';

export interface LyricWord {
  text: string;
  startSec: number;
  endSec: number;
}

export interface LyricLine {
  text: string;
  startSec: number;
  endSec: number;
  words: LyricWord[];
}

export interface LyricsSourceLink {
  url: string;
  title?: string;
}

export interface TrackLyricsData {
  trackId: string;
  title: string;
  artist: string;
  duration: number;
  source: LyricsSource;
  timingMode: 'word' | 'line' | 'estimated';
  lines: LyricLine[];
  plainLyrics: string;
  sources: LyricsSourceLink[];
  updatedAt: number;
}

export type LyricsProgressStage = 'cache' | 'embedded' | 'searching';

export interface LyricsLookupResult {
  status: 'found' | 'not_found' | 'error';
  data?: TrackLyricsData;
  message?: string;
}

const DB_NAME = 'luna_lyrics_cache_v4';
const STORE_NAME = 'lyrics';
const DB_VERSION = 1;

export type SpeedProfile = 'none' | 'slowed' | 'super_slowed' | 'sped_up';

const memoryCache = new Map<string, TrackLyricsData>();
const lyricsListeners = new Set<(trackId: string, data: TrackLyricsData | null) => void>();
const inFlightLookups = new Map<string, Promise<LyricsLookupResult>>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

export function subscribeLyricsUpdates(
  listener: (trackId: string, data: TrackLyricsData | null) => void
): () => void {
  lyricsListeners.add(listener);
  return () => {
    lyricsListeners.delete(listener);
  };
}

function emitLyricsUpdate(trackId: string, data: TrackLyricsData | null): void {
  for (const listener of lyricsListeners) {
    try {
      listener(trackId, data);
    } catch {
      // ignore subscriber errors
    }
  }
}

function openLyricsDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, {keyPath: 'trackId'});
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

export async function getCachedLyrics(trackId: string): Promise<TrackLyricsData | null> {
  if (!trackId) return null;
  const mem = memoryCache.get(trackId);
  if (mem) return mem;

  const db = await openLyricsDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(trackId);
      req.onsuccess = () => {
        const val = req.result as TrackLyricsData | undefined;
        if (val && Array.isArray(val.lines) && val.lines.length > 0) {
          memoryCache.set(trackId, val);
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveCachedLyrics(data: TrackLyricsData): Promise<void> {
  if (!data?.trackId || data.lines.length === 0) return;
  memoryCache.set(data.trackId, data);
  emitLyricsUpdate(data.trackId, data);

  const db = await openLyricsDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(data);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteCachedLyrics(trackId: string): Promise<void> {
  if (!trackId) return;
  memoryCache.delete(trackId);
  emitLyricsUpdate(trackId, null);
  const db = await openLyricsDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(trackId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function isSafeExternalUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isAllowedGeniusPageUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'genius.com' || parsed.hostname === 'www.genius.com') &&
      parsed.pathname.length > 1
    );
  } catch {
    return false;
  }
}

const DASH_SPLIT_RE = /\s+[-–—−―]\s+/;

const VERSION_NOISE_WORDS = [
  'джерк', 'джёрк', 'ремикс', 'мэшап', 'мешап', 'мишап', 'мэш ап', 'меш ап',
  'фонк', 'спидап', 'спид ап', 'супер слоу', 'супер слоуед', 'ультра слоу',
  'мега слоу', 'слоуед', 'слоу', 'реверб', 'ускоренный', 'ускоренная',
  'ускорен', 'замедленный', 'замедленная', 'замедлен', 'кавер', 'акустика',
  'акустическая', 'лайв', 'эдит', 'флип', 'бутлег', 'реворк', 'микс',
  'басс', 'басбуст', 'днб', 'хардстайл', 'хаус', 'техно', 'дрилл', 'трэп',
  'лоуфай', 'джерси', 'детройт', 'гиперпоп', 'плаг', 'найткор', 'версия',
  'тикток', 'тик ток', 'шортс', 'сниппет', 'фулл', 'демо', 'оригинал',
  'биты', 'бит', 'минус', 'минусовка', 'караоке', 'инструментал', 'запись',
  'при уч', 'прод',
  'jerk', 'hoodtrap', 'remix', 'rmx', 'vip', 'flip', 'edit', 'bootleg',
  'rework', 'mashup', 'mash up', 'mash-up', 'mishap', 'meshap', 'blend',
  'mix', 'club mix', 'radio edit', 'extended', 'phonk', 'dnb',
  'drum and bass', 'hardstyle', 'house', 'techno', 'drill', 'trap', 'lofi',
  'lo-fi', 'jersey', 'jersey club', 'detroit', 'hyperpop', 'pluggnb', 'plug',
  'speedcore', 'nightcore', 'bass boosted', 'bassboosted', '8d', '8d audio',
  'super slowed', 'ultra slowed', 'mega slowed', 'extra slowed', 'slowed',
  'reverb', 'sped up', 'speed up', 'pitch up', 'pitch down', 'cover', 'live',
  'acoustic', 'unplugged', 'remaster', 'remastered', 'official',
  'music video', 'video', 'audio', 'lyrics', 'lyric', 'visualizer', 'mv',
  'hd', 'hq', '4k', 'explicit', 'clean', 'original', 'version', 'tiktok',
  'tik tok', 'shorts', 'snippet', 'full', 'demo', 'instrumental', 'karaoke',
  'prod by', 'prod', 'beat by',
];

const MASHUP_MARKER_RE = /(?:^|[^\p{L}\p{N}])(mashup|mash\s*-?\s*up|mishap|meshap|мэшап|мешап|мишап|мэш\s+ап|меш\s+ап|blend)(?=$|[^\p{L}\p{N}])/iu;
const INSTRUMENTAL_MARKER_RE = /(?:^|[^\p{L}\p{N}])(instrumental|karaoke|инструментал|караоке|минус|минусовка)(?=$|[^\p{L}\p{N}])/iu;
const SUPER_SLOWED_RE = /(?:^|[^\p{L}\p{N}])((?:super|ultra|mega|extra)\s+slow(?:ed)?|(?:супер|ультра|мега|экстра)\s+слоу(?:ед)?)(?=$|[^\p{L}\p{N}])/iu;
const SLOWED_RE = /(?:^|[^\p{L}\p{N}])(slowed|slow|слоу(?:ед)?|замедленн(?:ый|ая|ое)?|замедлен)(?=$|[^\p{L}\p{N}])/iu;
const SPED_UP_RE = /(?:^|[^\p{L}\p{N}])(sped\s*up|speed\s*up|nightcore|спид\s*ап|спидап|найткор|ускоренн(?:ый|ая|ое)?|ускорен)(?=$|[^\p{L}\p{N}])/iu;

function detectSpeedProfile(raw: string): SpeedProfile {
  const s = raw || '';
  if (SUPER_SLOWED_RE.test(s)) return 'super_slowed';
  if (SLOWED_RE.test(s)) return 'slowed';
  if (SPED_UP_RE.test(s)) return 'sped_up';
  return 'none';
}

const VERSION_NOISE_PATTERN = VERSION_NOISE_WORDS
  .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'))
  .join('|');
const VERSION_SUFFIX_DETECT_RE = new RegExp(
  `(?:^|[^\\p{L}\\p{N}])(${VERSION_NOISE_PATTERN})(?=$|[^\\p{L}\\p{N}])`,
  'iu'
);
const BRACKET_NOISE_RE = new RegExp(
  `[\\(\\[\\{](?:[^\\)\\]\\}]*[^\\p{L}\\p{N}])?(?:${VERSION_NOISE_PATTERN}|feat\\.?|ft\\.?|featuring|with)(?:[^\\p{L}\\p{N}][^\\)\\]\\}]*)?[\\)\\]\\}]`,
  'giu'
);
const TRAILING_NOISE_CLUSTER_RE = new RegExp(
  `(?:[\\s,|/+\\-–—_]+(?:${VERSION_NOISE_PATTERN}|by\\s+@?[\\w.]+|\\d+\\s*bpm|v\\d+|20\\d\\d))+\\s*$`,
  'giu'
);

function cleanRawField(s: string): string {
  return (s || '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\bt\.me\/\S+/gi, ' ')
    .replace(/@[a-zA-Z0-9_]{3,}/g, ' ')
    .replace(/\.(mp3|m4a|flac|ogg|opus|wav|webm|aac)$/i, '')
    .replace(/^\d{1,3}[\s._-]+(?=\S)/, '')
    .replace(/[|•·].*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanTrackTitleAndArtist(
  rawTitle: string,
  rawArtist: string
): {title: string; artist: string; altTitle?: string; altArtist?: string} {
  const cleanedTitle = cleanRawField(rawTitle);
  let cleanedArtist = cleanRawField(rawArtist);
  if (
    cleanedArtist.toLowerCase() === 'неизвестный исполнитель' ||
    cleanedArtist.toLowerCase() === 'unknown artist'
  ) {
    cleanedArtist = '';
  }

  if (DASH_SPLIT_RE.test(cleanedTitle)) {
    const parts = cleanedTitle.split(DASH_SPLIT_RE);
    const embeddedArtist = parts[0]?.trim() || '';
    const embeddedTitle = parts.slice(1).join(' - ').trim();
    if (
      embeddedArtist &&
      embeddedTitle &&
      !VERSION_SUFFIX_DETECT_RE.test(embeddedArtist) &&
      !isPlaceholderTrackTitle(embeddedTitle)
    ) {
      if (!cleanedArtist) {
        return {artist: embeddedArtist, title: embeddedTitle};
      }
      return {
        artist: embeddedArtist,
        title: embeddedTitle,
        altArtist: cleanedArtist,
        altTitle: cleanedTitle,
      };
    }
  }

  return {title: cleanedTitle, artist: cleanedArtist};
}

function stripFeatured(raw: string): string {
  return (raw || '')
    .replace(/[\(\[\{]\s*(feat|ft|with|featuring|при\s+уч)\.?\s+[^)\]}]+[\)\]\}]/gi, ' ')
    .replace(/\s+(feat|ft|featuring|при\s+уч)\.?\s+.+$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripVersionNoise(rawTitle: string): {
  baseTitle: string;
  speedProfile: SpeedProfile;
  hadVersionSuffix: boolean;
  isMashup: boolean;
  wantsInstrumental: boolean;
} {
  const original = cleanRawField(rawTitle);
  const speedProfile = detectSpeedProfile(original);
  const isMashup = MASHUP_MARKER_RE.test(original);
  const wantsInstrumental = INSTRUMENTAL_MARKER_RE.test(original);
  const hadMarker = VERSION_SUFFIX_DETECT_RE.test(original);

  let cleaned = stripFeatured(original)
    .replace(BRACKET_NOISE_RE, ' ')
    .replace(/\s*[\(\[\{]\s*\d{4}\s*[\)\]\}]\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  let prev = '';
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned.replace(TRAILING_NOISE_CLUSTER_RE, '').replace(/\s*[-–—,/|]+\s*$/, '').trim();
  }

  if (!cleaned) cleaned = stripFeatured(original);
  cleaned = cleaned
    .replace(/[\(\[\{]\s*[\)\]\}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const hadVersionSuffix =
    hadMarker ||
    isMashup ||
    speedProfile !== 'none' ||
    normalizeMatchText(cleaned) !== normalizeMatchText(original);

  return {baseTitle: cleaned, speedProfile, hadVersionSuffix, isMashup, wantsInstrumental};
}

function getArtistList(artist: string): string[] {
  const stripped = stripFeatured(artist);
  if (!stripped) return [];
  const rawParts = stripped
    .split(/\s*(?:,|&|\/|\+|;|\sx\s|\s×\s|\sи\s)\s*/i)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of rawParts) {
    const key = part.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(part);
    }
    if (result.length >= 3) break;
  }
  return result.length > 0 ? result : [stripped];
}

function getPrimaryArtist(artist: string): string {
  return getArtistList(artist)[0] || stripFeatured(artist);
}

const MATCH_STOP_WORDS = new Set([
  'feat', 'ft', 'featuring', 'with', 'prod', 'by', 'and', 'the',
  'official', 'audio', 'video', 'lyric', 'lyrics', 'original', 'version',
  'edit', 'mix', 'radio', 'clean', 'explicit', 'remaster', 'remastered',
  'hd', 'hq', 'mv', 'из', 'сериала', 'кино', 'фильма', 'ost',
]);

const PLACEHOLDER_TITLES = new Set([
  'аудиозапись', 'без названия', 'трек', 'музыка', 'песня', 'запись',
  'audio', 'track', 'music', 'song', 'untitled', 'unknown', 'voice',
  'recording', 'record', 'rec', 'file', 'sound', 'clip', 'demo',
]);

const CYRILLIC_RE = /[а-яё]/i;
const TRANSLIT_MAP: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh',
  з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
  п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu',
  я: 'ya',
};

function translitToLatin(raw: string): string {
  let out = '';
  for (const ch of (raw || '').toLowerCase()) {
    out += TRANSLIT_MAP[ch] ?? ch;
  }
  return out
    .replace(/ph/g, 'f')
    .replace(/kh/g, 'h')
    .replace(/shh/g, 'shch')
    .replace(/j/g, 'i')
    .replace(/y/g, 'i')
    .replace(/w/g, 'v')
    .replace(/(.)\1+/g, '$1')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function translitQueryLatin(raw: string): string {
  let out = '';
  for (const ch of (raw || '').toLowerCase()) {
    out += TRANSLIT_MAP[ch] ?? ch;
  }
  return out.replace(/\s+/g, ' ').trim();
}

function normalizeMatchText(raw: string): string {
  return stripFeatured(cleanRawField(raw || ''))
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[\(\[\{][^\)\]\}]*[\)\]\}]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripEmbeddedArtistPrefix(candTitle: string, candArtist: string): string {
  const cleaned = cleanRawField(candTitle);
  if (!DASH_SPLIT_RE.test(cleaned)) return cleaned;
  const parts = cleaned.split(DASH_SPLIT_RE);
  if (parts.length < 2) return cleaned;
  const leftNorm = normalizeMatchText(parts[0]);
  const artistNorm = normalizeMatchText(candArtist);
  if (
    leftNorm &&
    artistNorm &&
    (leftNorm === artistNorm || artistNorm.includes(leftNorm) || leftNorm.includes(artistNorm))
  ) {
    return parts.slice(1).join(' - ').trim();
  }
  return cleaned;
}

function getMatchTokens(raw: string): string[] {
  return normalizeMatchText(raw)
    .split(' ')
    .filter((t) => t.length >= 2 && !MATCH_STOP_WORDS.has(t));
}

function isPlaceholderTrackTitle(raw: string): boolean {
  const norm = normalizeMatchText(raw);
  if (!norm || norm.length < 2) return true;
  if (/^\d+$/.test(norm)) return true;
  if (PLACEHOLDER_TITLES.has(norm)) return true;
  if (/^(track|audio|song|voice|rec|трек|аудиозапись)\s*\d+$/i.test(norm)) return true;
  return false;
}

function collapseRepeatedLetters(raw: string): string {
  return raw.replace(/(.)\1+/g, '$1');
}

function damerauLevenshtein(a: string, b: string, maxDist = 2): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (a === b) return 0;

  const dp: number[][] = Array.from({length: lenA + 1}, () =>
    new Array<number>(lenB + 1).fill(0)
  );
  for (let i = 0; i <= lenA; i++) dp[i][0] = i;
  for (let j = 0; j <= lenB; j++) dp[0][j] = j;

  for (let i = 1; i <= lenA; i++) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return dp[lenA][lenB];
}

function getFuzzyTokenSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ca = collapseRepeatedLetters(a);
  const cb = collapseRepeatedLetters(b);
  if (ca.length >= 3 && ca === cb) return 0.92;

  const maxLen = Math.max(a.length, b.length);
  if (maxLen < 3) return 0;
  const allowed = maxLen >= 7 ? 2 : 1;
  const dist = damerauLevenshtein(a, b, allowed);
  if (dist <= allowed) {
    return 1 - dist / maxLen;
  }

  const cMax = Math.max(ca.length, cb.length);
  if (cMax >= 4) {
    const cAllowed = cMax >= 7 ? 2 : 1;
    const cDist = damerauLevenshtein(ca, cb, cAllowed);
    if (cDist <= cAllowed) {
      return Math.max(0, 0.94 - cDist / cMax);
    }
  }
  return 0;
}

function scoreArtistMatch(queryArtist: string, candArtist: string): number {
  const qa = normalizeMatchText(queryArtist);
  const ca = normalizeMatchText(candArtist);
  if (!qa) return 0.5;
  if (!ca) return -1;

  if (qa === ca || ca.includes(qa) || qa.includes(ca)) return 1;

  const qaLat = translitToLatin(qa);
  const caLat = translitToLatin(ca);
  if (qaLat && caLat && (qaLat === caLat || caLat.includes(qaLat) || qaLat.includes(caLat))) {
    return 0.95;
  }

  const wholeSim = Math.max(
    getFuzzyTokenSimilarity(qa, ca),
    qaLat && caLat ? getFuzzyTokenSimilarity(qaLat, caLat) * 0.96 : 0
  );
  if (wholeSim >= 0.72) {
    return Math.min(0.92, wholeSim);
  }

  const qAT = getMatchTokens(queryArtist);
  const cAT = getMatchTokens(candArtist);
  if (qAT.length > 0 && cAT.length > 0) {
    let hitScore = 0;
    for (const qt of qAT) {
      let best = 0;
      for (const ct of cAT) {
        const sim = getFuzzyTokenSimilarity(qt, ct);
        if (sim > best) best = sim;
      }
      if (best >= 0.72) hitScore += best;
    }
    if (hitScore > 0 && hitScore / Math.min(qAT.length, cAT.length) >= 0.5) {
      return Math.min(0.92, hitScore / Math.max(qAT.length, cAT.length));
    }

    const qLatT = qaLat.split(' ').filter((t) => t.length >= 2 && !MATCH_STOP_WORDS.has(t));
    const cLatT = caLat.split(' ').filter((t) => t.length >= 2 && !MATCH_STOP_WORDS.has(t));
    if (qLatT.length > 0 && cLatT.length > 0) {
      let latHitScore = 0;
      for (const qt of qLatT) {
        let best = 0;
        for (const ct of cLatT) {
          const sim = getFuzzyTokenSimilarity(qt, ct);
          if (sim > best) best = sim;
        }
        if (best >= 0.72) latHitScore += best;
      }
      if (latHitScore > 0 && latHitScore / Math.min(qLatT.length, cLatT.length) >= 0.5) {
        return Math.min(
          0.9,
          (latHitScore / Math.max(qLatT.length, cLatT.length)) * 0.92
        );
      }
    }
  }

  return -1;
}

interface ScoreOptions {
  relaxVersionAndDuration?: boolean;
  allowTitleOnlyForMashup?: boolean;
  allowWrongArtist?: boolean;
  wantsInstrumental?: boolean;
  preferredSpeedProfile?: SpeedProfile;
}

function scoreSinglePair(
  queryTitle: string,
  queryArtist: string,
  queryDuration: number,
  rawCandTitle: string,
  rawCandArtist: string,
  candDuration: number,
  options: ScoreOptions
): number {
  const {
    relaxVersionAndDuration = false,
    allowTitleOnlyForMashup = false,
    allowWrongArtist = false,
    wantsInstrumental = false,
    preferredSpeedProfile = 'none',
  } = options;

  const candTitle = stripEmbeddedArtistPrefix(rawCandTitle, rawCandArtist);
  const qt = normalizeMatchText(queryTitle);
  const ct = normalizeMatchText(candTitle);
  if (!qt || !ct || isPlaceholderTrackTitle(queryTitle)) return -1;

  if (!wantsInstrumental && INSTRUMENTAL_MARKER_RE.test(rawCandTitle)) {
    return -1;
  }

  let titleScore = 0;
  if (qt === ct) {
    titleScore = 1;
  } else {
    const qTokens = getMatchTokens(queryTitle);
    const cTokens = getMatchTokens(candTitle);
    if (qTokens.length === 0 || cTokens.length === 0) return -1;
    const cSet = new Set(cTokens);
    const qSet = new Set(qTokens);
    const qHits = qTokens.filter((t) => cSet.has(t)).length;
    const cHits = cTokens.filter((t) => qSet.has(t)).length;
    if (qHits / qTokens.length < 0.75 || cHits / cTokens.length < 0.5) return -1;
    titleScore = (qHits / qTokens.length + cHits / cTokens.length) / 2;
  }

  let artistScore = scoreArtistMatch(queryArtist, rawCandArtist);
  if (artistScore < 0) {
    const qTokenList = getMatchTokens(queryTitle);
    const isShortSingleWordTitle = qTokenList.length <= 1 && qt.length < 5;
    const hasCloseDuration =
      queryDuration > 15 &&
      candDuration > 15 &&
      Math.abs(candDuration - queryDuration) <= Math.max(18, queryDuration * 0.16);

    if (
      allowWrongArtist &&
      (titleScore >= 0.99 || (titleScore >= 0.92 && qTokenList.length >= 3)) &&
      (!isShortSingleWordTitle || hasCloseDuration)
    ) {
      artistScore = 0.2;
    } else if (
      allowTitleOnlyForMashup &&
      titleScore >= 0.99 &&
      qTokenList.length >= 2
    ) {
      artistScore = 0.25;
    } else {
      return -1;
    }
  } else if (!normalizeMatchText(queryArtist) && titleScore < 0.99) {
    return -1;
  }

  let versionBonus = 0;
  const candSpeedProfile = detectSpeedProfile(rawCandTitle);
  const candHasExtraVersion = VERSION_SUFFIX_DETECT_RE.test(rawCandTitle);
  if (preferredSpeedProfile !== 'none') {
    if (candSpeedProfile === preferredSpeedProfile) {
      versionBonus = 3.2;
    } else if (preferredSpeedProfile === 'super_slowed' && candSpeedProfile === 'slowed') {
      versionBonus = 1.4;
    } else if (candSpeedProfile !== 'none') {
      versionBonus = -2.2;
    } else if (!candHasExtraVersion) {
      versionBonus = 0.6;
    }
  } else if (!candHasExtraVersion) {
    versionBonus = 0.9;
  } else if (!relaxVersionAndDuration) {
    if (candSpeedProfile !== 'none') {
      versionBonus = -1.6;
    } else {
      const qLow = queryTitle.toLowerCase();
      const cLow = rawCandTitle.toLowerCase();
      const strictMarkers = ['acoustic', 'cover', 'remix', 'акустика', 'кавер', 'ремикс'];
      for (const m of strictMarkers) {
        if (cLow.includes(m) !== qLow.includes(m)) {
          versionBonus = -0.8;
          break;
        }
      }
    }
  }

  let durationScore = 0.5;
  if (queryDuration > 15 && candDuration > 15) {
    const diff = Math.abs(candDuration - queryDuration);
    if (!relaxVersionAndDuration) {
      const maxAllowed = Math.max(20, queryDuration * 0.16);
      if (diff > maxAllowed) return -1;
      durationScore = 1 - diff / maxAllowed;
    } else {
      durationScore = Math.max(0, 1 - diff / Math.max(45, queryDuration * 0.45));
    }
  }

  return titleScore * 5 + artistScore * 4 + durationScore * 2.2 + versionBonus;
}

function scoreTrackCandidate(
  queryTitle: string,
  queryArtist: string,
  queryDuration: number,
  candTitle: string,
  candArtist: string,
  candDuration: number,
  options: ScoreOptions = {}
): number {
  const normal = scoreSinglePair(
    queryTitle,
    queryArtist,
    queryDuration,
    candTitle,
    candArtist,
    candDuration,
    options
  );
  const swapped = candArtist
    ? scoreSinglePair(
        queryTitle,
        queryArtist,
        queryDuration,
        candArtist,
        candTitle,
        candDuration,
        options
      ) - 0.15
    : -1;
  return Math.max(normal, swapped);
}

export function distributeWordsInLine(
  text: string,
  startSec: number,
  endSec: number
): LyricWord[] {
  const tokens = text
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return [];
  const s = Math.max(0, startSec);
  const e = Math.max(s + 0.3, endSec);
  const span = e - s;
  const weightOf = (w: string) =>
    Math.max(1, w.replace(/[^a-zA-Zа-яА-ЯёЁ0-9]/g, '').length);
  const totalWeight = tokens.reduce((sum, w) => sum + weightOf(w), 0);

  let cursor = s;
  return tokens.map((word, idx) => {
    const dur =
      idx === tokens.length - 1
        ? Math.max(0.05, e - cursor)
        : (weightOf(word) / totalWeight) * span;
    const out: LyricWord = {
      text: word,
      startSec: Number(cursor.toFixed(3)),
      endSec: Number((cursor + dur).toFixed(3)),
    };
    cursor += dur;
    return out;
  });
}

export function parseLrcLyrics(
  lrc: string,
  fallbackDuration = 0
): {
  lines: LyricLine[];
  timingMode: 'word' | 'line';
} {
  const rawLines = lrc.replace(/\r/g, '').split('\n');
  const tagRe = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const wordTagRe = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>\s*([^<]+)/g;

  const parsedEntries: Array<{
    startSec: number;
    text: string;
    explicitWords?: Array<{startSec: number; text: string}>;
  }> = [];

  let hasWordTags = false;

  const toSeconds = (min: string, sec: string, frac?: string): number => {
    const m = Number(min) || 0;
    const s = Number(sec) || 0;
    if (!frac) return m * 60 + s;
    const f = frac.length === 1 ? Number(frac) * 100 : frac.length === 2 ? Number(frac) * 10 : Number(frac);
    return m * 60 + s + f / 1000;
  };

  for (const line of rawLines) {
    const matches = [...line.matchAll(tagRe)];
    if (matches.length === 0) continue;
    const content = line.replace(tagRe, '').trim();
    if (!content) continue;

    const wMatches = [...content.matchAll(wordTagRe)];
    const explicitWords =
      wMatches.length > 0
        ? wMatches
            .map((wm) => ({
              startSec: toSeconds(wm[1], wm[2], wm[3]),
              text: wm[4].trim(),
            }))
            .filter((w) => w.text.length > 0)
        : undefined;

    if (explicitWords && explicitWords.length > 0) {
      hasWordTags = true;
    }

    const cleanText = explicitWords
      ? explicitWords.map((w) => w.text).join(' ')
      : content.replace(/\s+/g, ' ').trim();

    for (const m of matches) {
      parsedEntries.push({startSec: toSeconds(m[1], m[2], m[3]), text: cleanText, explicitWords});
    }
  }

  parsedEntries.sort((a, b) => a.startSec - b.startSec);

  const lines: LyricLine[] = parsedEntries.map((entry, idx) => {
    const nextStart = parsedEntries[idx + 1]?.startSec;
    let endSec: number;
    if (typeof nextStart === 'number' && nextStart > entry.startSec) {
      endSec = Math.min(nextStart, entry.startSec + Math.max(2.6, Math.min(6.5, entry.text.length * 0.095)));
    } else if (fallbackDuration > entry.startSec) {
      endSec = Math.min(fallbackDuration, entry.startSec + 4.5);
    } else {
      endSec = entry.startSec + Math.max(2.2, Math.min(5.0, entry.text.length * 0.09));
    }

    const words =
      entry.explicitWords && entry.explicitWords.length > 0
        ? entry.explicitWords.map((w, wIdx) => {
            const nextW = entry.explicitWords?.[wIdx + 1]?.startSec;
            const wEnd =
              typeof nextW === 'number' && nextW > w.startSec
                ? nextW
                : Math.max(w.startSec + 0.12, endSec);
            return {
              text: w.text,
              startSec: Number(w.startSec.toFixed(3)),
              endSec: Number(wEnd.toFixed(3)),
            };
          })
        : distributeWordsInLine(entry.text, entry.startSec, endSec);

    return {
      text: entry.text,
      startSec: Number(entry.startSec.toFixed(3)),
      endSec: Number(endSec.toFixed(3)),
      words,
    };
  });

  return {lines, timingMode: hasWordTags ? 'word' : 'line'};
}

export function buildEstimatedLines(plainLyrics: string, duration: number): LyricLine[] {
  const rawLines = plainLyrics
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^\[[^\]]{1,48}\]$/.test(l));

  if (rawLines.length === 0) return [];
  const totalSec = duration > 10 ? duration : Math.max(30, rawLines.length * 3.2);
  const startOffset = Math.min(6, totalSec * 0.04);
  const usable = Math.max(10, totalSec * 0.92 - startOffset);

  const weights = rawLines.map((l) => Math.max(6, l.length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  let cursor = startOffset;
  return rawLines.map((text, idx) => {
    const span = (weights[idx] / totalWeight) * usable;
    const startSec = cursor;
    const endSec = cursor + Math.max(1.2, span * 0.96);
    cursor += span;
    return {
      text,
      startSec: Number(startSec.toFixed(3)),
      endSec: Number(endSec.toFixed(3)),
      words: distributeWordsInLine(text, startSec, endSec),
    };
  });
}

function decodeId3Text(bytes: Uint8Array, encoding: number): string {
  try {
    if (encoding === 0) return new TextDecoder('iso-8859-1').decode(bytes);
    if (encoding === 1) return new TextDecoder('utf-16').decode(bytes);
    if (encoding === 2) return new TextDecoder('utf-16be').decode(bytes);
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8', {fatal: false}).decode(bytes);
  }
}

async function extractEmbeddedLyricsFromBlob(blob: Blob): Promise<string | null> {
  try {
    const maxScan = Math.min(blob.size, 512 * 1024);
    const buf = new Uint8Array(await blob.slice(0, maxScan).arrayBuffer());
    if (buf.length < 10 || buf[0] !== 0x49 || buf[1] !== 0x44 || buf[2] !== 0x33) {
      return null;
    }

    const version = buf[3];
    const tagSize =
      ((buf[6] & 0x7f) << 21) |
      ((buf[7] & 0x7f) << 14) |
      ((buf[8] & 0x7f) << 7) |
      (buf[9] & 0x7f);
    const endOffset = Math.min(buf.length, 10 + tagSize);

    let pos = 10;
    while (pos + 10 <= endOffset) {
      const frameId = String.fromCharCode(
        buf[pos],
        buf[pos + 1],
        buf[pos + 2],
        buf[pos + 3]
      );
      if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

      const frameSize =
        version === 4
          ? ((buf[pos + 4] & 0x7f) << 21) |
            ((buf[pos + 5] & 0x7f) << 14) |
            ((buf[pos + 6] & 0x7f) << 7) |
            (buf[pos + 7] & 0x7f)
          : (buf[pos + 4] << 24) |
            (buf[pos + 5] << 16) |
            (buf[pos + 6] << 8) |
            buf[pos + 7];

      if (frameSize <= 0 || pos + 10 + frameSize > endOffset) break;

      if (frameId === 'USLT' && frameSize > 4) {
        const body = buf.subarray(pos + 10, pos + 10 + frameSize);
        const encoding = body[0];
        let textStart = 4;
        if (encoding === 1 || encoding === 2) {
          while (textStart + 1 < body.length) {
            if (body[textStart] === 0 && body[textStart + 1] === 0) {
              textStart += 2;
              break;
            }
            textStart += 2;
          }
        } else {
          while (textStart < body.length && body[textStart] !== 0) {
            textStart += 1;
          }
          textStart += 1;
        }
        const raw = decodeId3Text(body.subarray(textStart), encoding).replace(/\0/g, '').trim();
        if (raw.length >= 20) return raw;
      }

      pos += 10 + frameSize;
    }
  } catch {
    // ignore malformed ID3 tags
  }
  return null;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#039;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    });
}

function stripExcludedDivsBalanced(html: string): string {
  let out = html;
  const markerRe = /<div\b[^>]*data-exclude-from-selection\s*=\s*["']true["'][^>]*>/i;
  let guard = 0;
  while (guard < 40) {
    guard += 1;
    const m = markerRe.exec(out);
    if (!m || m.index === undefined) break;
    const startIdx = m.index;
    const openEnd = startIdx + m[0].length;
    let depth = 1;
    let scan = openEnd;
    let closeEnd = -1;
    while (scan < out.length && depth > 0) {
      const nextOpen = out.indexOf('<div', scan);
      const nextClose = out.indexOf('</div>', scan);
      if (nextClose === -1) break;
      if (nextOpen !== -1 && nextOpen < nextClose) {
        depth += 1;
        scan = nextOpen + 4;
      } else {
        depth -= 1;
        scan = nextClose + 6;
        if (depth === 0) closeEnd = scan;
      }
    }
    if (closeEnd === -1) {
      out = out.slice(0, startIdx) + out.slice(openEnd);
    } else {
      out = out.slice(0, startIdx) + out.slice(closeEnd);
    }
  }
  return out;
}

function extractGeniusLyricsFromHtml(html: string): string | null {
  const chunks: string[] = [];
  const startMarkerRe = /data-lyrics-container\s*=\s*["']true["']/gi;
  let cursor = 0;

  while (cursor < html.length) {
    startMarkerRe.lastIndex = cursor;
    const match = startMarkerRe.exec(html);
    if (!match || match.index === undefined) break;
    const openEnd = html.indexOf('>', match.index);
    if (openEnd === -1) break;

    let depth = 1;
    let scan = openEnd + 1;
    while (scan < html.length && depth > 0) {
      const nextOpen = html.indexOf('<div', scan);
      const nextClose = html.indexOf('</div>', scan);
      if (nextClose === -1) break;
      if (nextOpen !== -1 && nextOpen < nextClose) {
        depth += 1;
        scan = nextOpen + 4;
      } else {
        depth -= 1;
        if (depth === 0) chunks.push(html.slice(openEnd + 1, nextClose));
        scan = nextClose + 6;
      }
    }
    cursor = scan;
  }

  if (chunks.length === 0) return null;

  const cleaned = chunks
    .map((fragment) => {
      const withoutHeader = stripExcludedDivsBalanced(fragment);
      const withBreaks = withoutHeader
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|li)>/gi, '\n');
      return decodeHtmlEntities(withBreaks.replace(/<[^>]+>/g, ''));
    })
    .join('\n')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => {
      if (!line) return false;
      if (/^\[[^\]]{1,48}\]$/.test(line)) return false;
      if (/^\d+\s*Contributors?/i.test(line)) return false;
      if (/^See .+ Live$/i.test(line)) return false;
      if (/^You might also like$/i.test(line)) return false;
      if (/^Embed$/i.test(line)) return false;
      return true;
    })
    .join('\n')
    .trim();

  return cleaned.length >= 20 ? cleaned : null;
}

interface DirectLrclibRecord {
  trackName?: string;
  artistName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

interface DirectLrclibHit {
  source: 'lrclib-synced' | 'lrclib-plain';
  syncedLyrics?: string;
  plainLyrics?: string;
  matchedDuration?: number;
  matchedSpeedProfile?: SpeedProfile;
  sources: LyricsSourceLink[];
}

async function queryDirectLrclib(params: URLSearchParams): Promise<DirectLrclibRecord[]> {
  const url = `https://lrclib.net/api/search?${params.toString()}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await fetch(url, {
        signal: AbortSignal.timeout(6500),
      });
      if (resp.ok) {
        const list = (await resp.json()) as DirectLrclibRecord[];
        return Array.isArray(list) ? list : [];
      }
      if (resp.status !== 429 && resp.status < 500) {
        return [];
      }
    } catch {
      // retry once below on transient timeout / network blip
    }
    if (attempt === 0) {
      await new Promise((r) => setTimeout(r, 220));
    }
  }
  return [];
}

function pickBestDirectLrclib(
  list: DirectLrclibRecord[],
  matchTitle: string,
  matchArtist: string,
  duration: number,
  options: ScoreOptions
): {synced: DirectLrclibHit | null; plain: DirectLrclibHit | null} {
  let bestSynced: {score: number; hit: DirectLrclibHit} | null = null;
  let bestPlain: {score: number; hit: DirectLrclibHit} | null = null;

  for (const item of list) {
    const score = scoreTrackCandidate(
      matchTitle,
      matchArtist,
      duration,
      item.trackName || '',
      item.artistName || '',
      Number(item.duration) || 0,
      options
    );
    if (score < 0) continue;

    const label =
      item.artistName && item.trackName
        ? `LRCLIB · ${item.artistName} — ${item.trackName}`
        : 'LRCLIB';
    const candDuration = Number(item.duration) || 0;
    const candSpeedProfile = detectSpeedProfile(item.trackName || '');

    if (item.syncedLyrics?.trim() && (!bestSynced || score > bestSynced.score)) {
      bestSynced = {
        score,
        hit: {
          source: 'lrclib-synced',
          syncedLyrics: item.syncedLyrics.trim(),
          plainLyrics: item.plainLyrics?.trim() || undefined,
          matchedDuration: candDuration > 0 ? candDuration : undefined,
          matchedSpeedProfile: candSpeedProfile,
          sources: [{url: 'https://lrclib.net', title: label}],
        },
      };
    } else if (item.plainLyrics?.trim() && (!bestPlain || score > bestPlain.score)) {
      bestPlain = {
        score,
        hit: {
          source: 'lrclib-plain',
          plainLyrics: item.plainLyrics.trim(),
          matchedDuration: candDuration > 0 ? candDuration : undefined,
          matchedSpeedProfile: candSpeedProfile,
          sources: [{url: 'https://lrclib.net', title: label}],
        },
      };
    }
  }

  return {synced: bestSynced?.hit || null, plain: bestPlain?.hit || null};
}

async function fetchDirectLrclib(
  title: string,
  artist: string,
  duration: number
): Promise<DirectLrclibHit | null> {
  const {baseTitle, speedProfile, hadVersionSuffix, isMashup, wantsInstrumental} =
    stripVersionNoise(title);
  const matchTitle = baseTitle || title;
  if (isPlaceholderTrackTitle(matchTitle)) return null;

  const primaryArtist = getPrimaryArtist(artist);
  const matchArtist = stripFeatured(artist) || artist;

  // 0. Exact speed-variant lookup first (super slowed / slowed / sped up)
  if (speedProfile !== 'none') {
    const speedTag =
      speedProfile === 'super_slowed'
        ? 'super slowed'
        : speedProfile === 'slowed'
          ? 'slowed'
          : 'sped up';
    const speedQueries: URLSearchParams[] = [];
    const exactCleanTitle = stripFeatured(cleanRawField(title));
    if (matchArtist) {
      if (exactCleanTitle) {
        speedQueries.push(new URLSearchParams({q: `${matchArtist} ${exactCleanTitle}`}));
      }
      speedQueries.push(new URLSearchParams({q: `${matchArtist} ${matchTitle} ${speedTag}`}));
      if (speedProfile === 'super_slowed') {
        speedQueries.push(new URLSearchParams({q: `${matchArtist} ${matchTitle} slowed`}));
      }
      if (CYRILLIC_RE.test(matchArtist)) {
        const latArtist = translitQueryLatin(primaryArtist || matchArtist);
        if (latArtist) {
          speedQueries.push(new URLSearchParams({q: `${latArtist} ${matchTitle} ${speedTag}`}));
        }
      }
    } else if (exactCleanTitle) {
      speedQueries.push(new URLSearchParams({q: exactCleanTitle}));
    }

    for (const params of speedQueries) {
      const list = await queryDirectLrclib(params);
      if (list.length === 0) continue;
      const picked = pickBestDirectLrclib(list, matchTitle, matchArtist, duration, {
        relaxVersionAndDuration: true,
        allowTitleOnlyForMashup: false,
        wantsInstrumental,
        preferredSpeedProfile: speedProfile,
      });
      if (picked.synced && picked.synced.matchedSpeedProfile === speedProfile) {
        return picked.synced;
      }
      if (
        picked.synced &&
        speedProfile === 'super_slowed' &&
        picked.synced.matchedSpeedProfile === 'slowed' &&
        duration > 15 &&
        picked.synced.matchedDuration &&
        Math.abs(picked.synced.matchedDuration - duration) <= Math.max(20, duration * 0.15)
      ) {
        return picked.synced;
      }
    }
  }

  // 1. Exact lookup when no remix/jerk/mashup/speed noise was present
  if (!hadVersionSuffix && matchArtist && matchTitle) {
    try {
      const params = new URLSearchParams({track_name: matchTitle, artist_name: matchArtist});
      if (duration > 0) params.set('duration', String(Math.round(duration)));
      const resp = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
        signal: AbortSignal.timeout(6000),
      });
      if (resp.ok) {
        const rec = (await resp.json()) as DirectLrclibRecord;
        const picked = pickBestDirectLrclib([rec], matchTitle, matchArtist, duration, {
          relaxVersionAndDuration: false,
          wantsInstrumental,
          preferredSpeedProfile: speedProfile,
        });
        if (picked.synced) return picked.synced;
        if (picked.plain) return picked.plain;
      }
    } catch {
      // fall through to search endpoint
    }
  }

  const scoreOpts: ScoreOptions = {
    relaxVersionAndDuration: hadVersionSuffix,
    allowTitleOnlyForMashup: false,
    wantsInstrumental,
    preferredSpeedProfile: speedProfile,
  };

  // 2. Multi-stage search: cleaned base title + artist -> structured -> primary artist -> translit
  const attempts: URLSearchParams[] = [];
  const seen = new Set<string>();
  const addAttempt = (params: URLSearchParams) => {
    const key = params.toString();
    if (!seen.has(key)) {
      seen.add(key);
      attempts.push(params);
    }
  };

  if (matchArtist) {
    addAttempt(new URLSearchParams({q: `${matchArtist} ${matchTitle}`}));
    addAttempt(new URLSearchParams({track_name: matchTitle, artist_name: matchArtist}));
    for (const partArtist of getArtistList(artist)) {
      if (partArtist.toLowerCase() !== matchArtist.toLowerCase()) {
        addAttempt(new URLSearchParams({q: `${partArtist} ${matchTitle}`}));
        addAttempt(new URLSearchParams({track_name: matchTitle, artist_name: partArtist}));
      }
    }
    if (CYRILLIC_RE.test(matchArtist)) {
      const latArtist = translitQueryLatin(primaryArtist || matchArtist);
      if (latArtist) {
        addAttempt(new URLSearchParams({q: `${latArtist} ${matchTitle}`}));
      }
    }
  } else {
    addAttempt(new URLSearchParams({q: matchTitle}));
    addAttempt(new URLSearchParams({track_name: matchTitle}));
  }

  let fallbackPlain: DirectLrclibHit | null = null;
  for (const params of attempts) {
    const list = await queryDirectLrclib(params);
    if (list.length === 0) continue;
    const picked = pickBestDirectLrclib(list, matchTitle, matchArtist, duration, scoreOpts);
    if (picked.synced) return picked.synced;
    if (picked.plain && !fallbackPlain) fallbackPlain = picked.plain;
  }

  if (fallbackPlain) return fallbackPlain;

  // 3. Last-resort track_name lookup (and speed tag) — handles typos in artist OR completely wrong author
  if (matchArtist && matchTitle) {
    const byTitleQueries: URLSearchParams[] = [];
    if (speedProfile !== 'none') {
      const speedTag =
        speedProfile === 'super_slowed'
          ? 'super slowed'
          : speedProfile === 'slowed'
            ? 'slowed'
            : 'sped up';
      byTitleQueries.push(new URLSearchParams({q: `${matchTitle} ${speedTag}`}));
    }
    byTitleQueries.push(new URLSearchParams({track_name: matchTitle}));
    byTitleQueries.push(new URLSearchParams({q: matchTitle}));

    const pooled: DirectLrclibRecord[] = [];
    for (const params of byTitleQueries) {
      const list = await queryDirectLrclib(params);
      if (list.length > 0) pooled.push(...list);
      if (pooled.length > 0) {
        const artistPicked = pickBestDirectLrclib(pooled, matchTitle, matchArtist, duration, {
          relaxVersionAndDuration: true,
          allowTitleOnlyForMashup: false,
          allowWrongArtist: false,
          wantsInstrumental,
          preferredSpeedProfile: speedProfile,
        });
        if (artistPicked.synced) return artistPicked.synced;
        if (artistPicked.plain && !fallbackPlain) fallbackPlain = artistPicked.plain;
      }
    }

    if (fallbackPlain) return fallbackPlain;

    if (pooled.length > 0) {
      const wrongArtistPicked = pickBestDirectLrclib(pooled, matchTitle, matchArtist, duration, {
        relaxVersionAndDuration: true,
        allowTitleOnlyForMashup: isMashup,
        allowWrongArtist: true,
        wantsInstrumental,
        preferredSpeedProfile: speedProfile,
      });
      if (wrongArtistPicked.synced) return wrongArtistPicked.synced;
      if (wrongArtistPicked.plain) return wrongArtistPicked.plain;
    }
  }

  return null;
}

interface GeniusSongResult {
  url?: string;
  title?: string;
  artist_names?: string;
  primary_artist?: {name?: string};
  featured_artists?: Array<{name?: string}>;
}

function getGeniusArtistCredits(result?: GeniusSongResult): string {
  if (!result) return '';
  if (result.artist_names?.trim()) return result.artist_names.trim();
  const names = [
    result.primary_artist?.name,
    ...(result.featured_artists ?? []).map((a) => a.name),
  ].filter((n): n is string => Boolean(n && n.trim()));
  return names.join(' ');
}

/**
 * Direct Genius search using native CapacitorHttp inside Android/iOS APK.
 * Uses the user's own mobile internet / Wi-Fi with zero backend server required.
 */
async function fetchDirectGeniusNative(
  title: string,
  artist: string,
  duration = 0
): Promise<{
  source: 'genius';
  plainLyrics: string;
  sources: LyricsSourceLink[];
} | null> {
  if (!Capacitor.isNativePlatform()) return null;
  const {baseTitle, hadVersionSuffix, isMashup, wantsInstrumental} = stripVersionNoise(title);
  const matchTitle = baseTitle || title;
  if (isPlaceholderTrackTitle(matchTitle)) return null;

  const artistList = getArtistList(artist);
  const matchArtist = stripFeatured(artist) || artist;

  const queries: string[] = [];
  const seenQ = new Set<string>();
  const addQuery = (q: string) => {
    const trimmed = q.trim();
    const key = trimmed.toLowerCase();
    if (trimmed && !seenQ.has(key)) {
      seenQ.add(key);
      queries.push(trimmed);
    }
  };
  for (const partArtist of artistList) {
    addQuery(`${partArtist} ${matchTitle}`);
  }
  if (matchArtist) {
    addQuery(`${matchArtist} ${matchTitle}`);
  }
  addQuery(matchTitle);
  if (queries.length === 0) return null;

  try {
    let best: GeniusSongResult | undefined;
    for (let qIdx = 0; qIdx < queries.length; qIdx++) {
      const q = queries[qIdx];
      const endpoints = [
        `https://genius.com/api/search/multi?per_page=8&q=${encodeURIComponent(q)}`,
        `https://genius.com/api/search/song?per_page=8&q=${encodeURIComponent(q)}`,
      ];

      const rawHits: GeniusSongResult[] = [];
      for (let eIdx = 0; eIdx < endpoints.length; eIdx++) {
        if (eIdx > 0 && rawHits.length > 0) break;
        try {
          const searchResp = await CapacitorHttp.get({
            url: endpoints[eIdx],
            headers: {
              Accept: 'application/json',
              'User-Agent':
                'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
            },
            connectTimeout: 7000,
            readTimeout: 7000,
          });
          if (searchResp.status < 200 || searchResp.status >= 300) continue;

          const payload = (typeof searchResp.data === 'string'
            ? JSON.parse(searchResp.data)
            : searchResp.data) as {
            response?: {
              sections?: Array<{
                type?: string;
                hits?: Array<{type?: string; result?: GeniusSongResult}>;
              }>;
              hits?: Array<{type?: string; result?: GeniusSongResult}>;
            };
          };

          const sectionHits = (payload?.response?.sections ?? [])
            .filter((s) => s.type === 'song' || s.type === 'top_hit')
            .flatMap((s) => s.hits ?? []);
          const flatHits = payload?.response?.hits ?? [];
          for (const h of [...sectionHits, ...flatHits]) {
            if (
              (!h.type || h.type === 'song') &&
              h.result?.url &&
              isAllowedGeniusPageUrl(h.result.url)
            ) {
              rawHits.push(h.result);
            }
          }
        } catch {
          // ignore non-JSON challenge / transient error and continue to next endpoint/query
        }
      }

      if (rawHits.length === 0) continue;

      const strictScored = rawHits
        .map((result) => ({
          result,
          score: scoreTrackCandidate(
            matchTitle,
            matchArtist,
            duration,
            result.title || '',
            getGeniusArtistCredits(result),
            0,
            {
              relaxVersionAndDuration: hadVersionSuffix,
              allowTitleOnlyForMashup: isMashup,
              allowWrongArtist: false,
              wantsInstrumental,
            }
          ),
        }))
        .filter((entry) => entry.score >= 0)
        .sort((a, b) => b.score - a.score);

      if (strictScored[0]?.result) {
        best = strictScored[0].result;
        break;
      }

      if (qIdx === queries.length - 1) {
        const relaxedScored = rawHits
          .map((result) => ({
            result,
            score: scoreTrackCandidate(
              matchTitle,
              matchArtist,
              duration,
              result.title || '',
              getGeniusArtistCredits(result),
              0,
              {
                relaxVersionAndDuration: true,
                allowTitleOnlyForMashup: true,
                allowWrongArtist: true,
                wantsInstrumental,
              }
            ),
          }))
          .filter((entry) => entry.score >= 0)
          .sort((a, b) => b.score - a.score);

        if (relaxedScored[0]?.result) {
          best = relaxedScored[0].result;
          break;
        }
      }
    }

    if (!best?.url || !isAllowedGeniusPageUrl(best.url)) return null;

    const pageResp = await CapacitorHttp.get({
      url: best.url,
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
      },
      connectTimeout: 8000,
      readTimeout: 8000,
    });
    if (pageResp.status < 200 || pageResp.status >= 300) return null;
    if (pageResp.url && !isAllowedGeniusPageUrl(pageResp.url)) return null;

    const html = typeof pageResp.data === 'string' ? pageResp.data : '';
    const extracted = extractGeniusLyricsFromHtml(html);
    if (!extracted) return null;

    const displayArtist = getGeniusArtistCredits(best) || matchArtist;
    return {
      source: 'genius',
      plainLyrics: extracted,
      sources: [{url: best.url, title: `Genius · ${displayArtist} — ${best.title || matchTitle}`}],
    };
  } catch {
    return null;
  }
}

async function fetchDirectLyricsOvh(
  title: string,
  artist: string
): Promise<{
  source: 'lyrics-ovh';
  plainLyrics: string;
  sources: LyricsSourceLink[];
} | null> {
  const {baseTitle} = stripVersionNoise(title);
  const cleanTitle = baseTitle || stripFeatured(title);
  const artistCandidates = getArtistList(artist);
  if (isPlaceholderTrackTitle(cleanTitle) || artistCandidates.length === 0) return null;

  for (const cleanArtist of artistCandidates) {
    try {
      const url = `https://api.lyrics.ovh/v1/${encodeURIComponent(cleanArtist)}/${encodeURIComponent(cleanTitle)}`;
      const resp = await fetch(url, {
        headers: {Accept: 'application/json'},
        signal: AbortSignal.timeout(6000),
      });
      if (!resp.ok) continue;
      const json = (await resp.json()) as {lyrics?: string};
      const rawLyrics = (json.lyrics ?? '')
        .replace(/\r/g, '')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !/^Paroles de la chanson /i.test(l) && !/^\[[^\]]{1,48}\]$/.test(l))
        .join('\n')
        .trim();
      if (rawLyrics.length < 20) continue;

      return {
        source: 'lyrics-ovh',
        plainLyrics: rawLyrics,
        sources: [{url: 'https://lyrics.ovh', title: 'Lyrics.ovh'}],
      };
    } catch {
      continue;
    }
  }
  return null;
}

async function resolveAudioBlob(audioUrl?: string | null): Promise<Blob | null> {
  if (!audioUrl || (!audioUrl.startsWith('blob:') && !audioUrl.startsWith('data:'))) {
    return null;
  }
  try {
    const resp = await fetch(audioUrl);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return blob.size > 0 ? blob : null;
  } catch {
    return null;
  }
}

function rescaleLyricLines(
  lines: LyricLine[],
  trackDuration: number,
  matchedDuration: number | undefined,
  querySpeedProfile: SpeedProfile
): LyricLine[] {
  if (!matchedDuration || matchedDuration <= 15 || trackDuration <= 15) {
    return lines;
  }
  const ratio = trackDuration / matchedDuration;
  if (!Number.isFinite(ratio) || ratio < 0.45 || ratio > 2.25) {
    return lines;
  }
  // Automatically rescale LRC timing when a slowed/super slowed/sped up track uses
  // timestamps from a differently paced version (difference > 4%).
  if (querySpeedProfile === 'none' || Math.abs(ratio - 1) <= 0.04) {
    return lines;
  }
  return lines.map((line) => ({
    text: line.text,
    startSec: Number((line.startSec * ratio).toFixed(3)),
    endSec: Number((line.endSec * ratio).toFixed(3)),
    words: line.words.map((w) => ({
      text: w.text,
      startSec: Number((w.startSec * ratio).toFixed(3)),
      endSec: Number((w.endSec * ratio).toFixed(3)),
    })),
  }));
}

export async function resolveTrackLyrics(options: {
  trackId: string;
  title: string;
  artist: string;
  duration: number;
  audioUrl?: string | null;
  forceRefresh?: boolean;
  onStage?: (stage: LyricsProgressStage) => void;
}): Promise<LyricsLookupResult> {
  const {trackId, duration, audioUrl, forceRefresh = false, onStage} = options;
  const {title, artist, altTitle, altArtist} = cleanTrackTitleAndArtist(
    options.title,
    options.artist
  );
  const querySpeedProfile = detectSpeedProfile(`${options.artist} ${options.title}`);

  if (!forceRefresh) {
    onStage?.('cache');
    const cached = await getCachedLyrics(trackId);
    if (cached) {
      return {status: 'found', data: cached};
    }
    const existingFlight = inFlightLookups.get(trackId);
    if (existingFlight) {
      return existingFlight;
    }
  }

  const runLookup = async (): Promise<LyricsLookupResult> => {
    let plainCandidate: {
      source: LyricsSource;
      plainLyrics: string;
      sources: LyricsSourceLink[];
    } | null = null;

    // 1. Embedded ID3v2 lyrics in local audio file
    const audioBlob = await resolveAudioBlob(audioUrl);
    if (audioBlob) {
      onStage?.('embedded');
      const embedded = await extractEmbeddedLyricsFromBlob(audioBlob);
      if (embedded) {
        if (/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/.test(embedded)) {
          const parsed = parseLrcLyrics(embedded, duration);
          if (parsed.lines.length > 0) {
            const data: TrackLyricsData = {
              trackId,
              title,
              artist,
              duration,
              source: 'embedded',
              timingMode: parsed.timingMode,
              lines: parsed.lines,
              plainLyrics: parsed.lines.map((l) => l.text).join('\n'),
              sources: [],
              updatedAt: Date.now(),
            };
            await saveCachedLyrics(data);
            return {status: 'found', data};
          }
        } else {
          plainCandidate = {source: 'embedded', plainLyrics: embedded, sources: []};
        }
      }
    }

    if (isPlaceholderTrackTitle(stripVersionNoise(title).baseTitle || title)) {
      if (plainCandidate) {
        const estimated = buildEstimatedLines(plainCandidate.plainLyrics, duration);
        if (estimated.length > 0) {
          const data: TrackLyricsData = {
            trackId,
            title,
            artist,
            duration,
            source: plainCandidate.source,
            timingMode: 'estimated',
            lines: estimated,
            plainLyrics: plainCandidate.plainLyrics,
            sources: [],
            updatedAt: Date.now(),
          };
          await saveCachedLyrics(data);
          return {status: 'found', data};
        }
      }
      return {
        status: 'not_found',
        message: 'У трека не указано название песни, поэтому найти текст на сайтах невозможно.',
      };
    }

    onStage?.('searching');

    // 2. When running on the web with backend, check /api/lyrics/search (exact speed version -> base song)
    if (!Capacitor.isNativePlatform()) {
      try {
        const params = new URLSearchParams({title: options.title, artist: options.artist});
        if (duration > 0) params.set('duration', String(Math.round(duration)));
        const resp = await fetch(`/api/lyrics/search?${params.toString()}`, {
          signal: AbortSignal.timeout(15_000),
        });
        if (resp.ok) {
          const json = (await resp.json()) as {
            status?: 'found' | 'not_found';
            source?: LyricsSource;
            syncedLyrics?: string;
            plainLyrics?: string;
            matchedDuration?: number;
            sources?: LyricsSourceLink[];
          };
          if (json.status === 'found' && json.syncedLyrics?.trim()) {
            const parsed = parseLrcLyrics(json.syncedLyrics, json.matchedDuration || duration);
            if (parsed.lines.length > 0) {
              const adjustedLines = rescaleLyricLines(
                parsed.lines,
                duration,
                json.matchedDuration,
                querySpeedProfile
              );
              const data: TrackLyricsData = {
                trackId,
                title,
                artist,
                duration,
                source: json.source || 'lrclib-synced',
                timingMode: parsed.timingMode,
                lines: adjustedLines,
                plainLyrics:
                  json.plainLyrics?.trim() || adjustedLines.map((l) => l.text).join('\n'),
                sources: (json.sources ?? []).filter((s) => isSafeExternalUrl(s.url)),
                updatedAt: Date.now(),
              };
              await saveCachedLyrics(data);
              return {status: 'found', data};
            }
          }
          if (!plainCandidate && json.status === 'found' && json.plainLyrics?.trim()) {
            plainCandidate = {
              source: json.source || 'genius',
              plainLyrics: json.plainLyrics.trim(),
              sources: (json.sources ?? []).filter((s) => isSafeExternalUrl(s.url)),
            };
          }
        }
      } catch {
        // fall through to direct browser requests
      }
    }

    // 3. Direct on-device site search (runs 24/7 via user's own Wi-Fi / mobile internet!)
    if (!plainCandidate) {
      const pairs: Array<{t: string; a: string}> = [{t: title, a: artist}];
      if (altTitle && (altTitle !== title || (altArtist || '') !== artist)) {
        pairs.push({t: altTitle, a: altArtist || ''});
      }

      for (const pair of pairs) {
        const lrcHit = await fetchDirectLrclib(pair.t, pair.a, duration);
        if (lrcHit?.syncedLyrics) {
          const parsed = parseLrcLyrics(lrcHit.syncedLyrics, lrcHit.matchedDuration || duration);
          if (parsed.lines.length > 0) {
            const adjustedLines = rescaleLyricLines(
              parsed.lines,
              duration,
              lrcHit.matchedDuration,
              querySpeedProfile
            );
            const data: TrackLyricsData = {
              trackId,
              title,
              artist,
              duration,
              source: 'lrclib-synced',
              timingMode: parsed.timingMode,
              lines: adjustedLines,
              plainLyrics: lrcHit.plainLyrics || adjustedLines.map((l) => l.text).join('\n'),
              sources: lrcHit.sources,
              updatedAt: Date.now(),
            };
            await saveCachedLyrics(data);
            return {status: 'found', data};
          }
        }

        // Direct Genius via native CapacitorHttp in Android/iOS APK
        const geniusHit = await fetchDirectGeniusNative(pair.t, pair.a, duration);
        if (geniusHit) {
          plainCandidate = geniusHit;
          break;
        }
        if (lrcHit?.plainLyrics && !plainCandidate) {
          plainCandidate = {
            source: 'lrclib-plain',
            plainLyrics: lrcHit.plainLyrics,
            sources: lrcHit.sources,
          };
        }
        if (!plainCandidate) {
          const ovhHit = await fetchDirectLyricsOvh(pair.t, pair.a);
          if (ovhHit) {
            plainCandidate = ovhHit;
          }
        }
      }
    }

    if (plainCandidate) {
      const estimated = buildEstimatedLines(plainCandidate.plainLyrics, duration);
      if (estimated.length > 0) {
        const data: TrackLyricsData = {
          trackId,
          title,
          artist,
          duration,
          source: plainCandidate.source,
          timingMode: 'estimated',
          lines: estimated,
          plainLyrics: plainCandidate.plainLyrics,
          sources: plainCandidate.sources,
          updatedAt: Date.now(),
        };
        await saveCachedLyrics(data);
        return {status: 'found', data};
      }
    }

    return {
      status: 'not_found',
      message: 'Точный текст для этой песни не найден на LRCLIB, Genius и Lyrics.ovh.',
    };
  };

  if (forceRefresh) {
    return runLookup();
  }
  const flight = runLookup().finally(() => {
    inFlightLookups.delete(trackId);
  });
  inFlightLookups.set(trackId, flight);
  return flight;
}

export function getLyricsSourceLabel(
  source: LyricsSource,
  timingMode: TrackLyricsData['timingMode']
): string {
  const base =
    source === 'embedded'
      ? 'Метаданные'
      : source === 'lrclib-synced' || source === 'lrclib-plain'
        ? 'LRCLIB'
        : source === 'genius'
          ? 'Genius'
          : 'Lyrics.ovh';
  if (timingMode === 'estimated') return `${base} · автотайминг`;
  return base;
}
