import 'dotenv/config';
import express, {type Request, type Response} from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';

interface SourceCitation {
  url: string;
  title?: string;
}

type SpeedProfile = 'none' | 'slowed' | 'super_slowed' | 'sped_up';

interface LyricsSearchResponse {
  status: 'found' | 'not_found';
  source?: 'lrclib-synced' | 'lrclib-plain' | 'genius' | 'lyrics-ovh';
  syncedLyrics?: string;
  plainLyrics?: string;
  trackName?: string;
  artistName?: string;
  matchedDuration?: number;
  matchedSpeedProfile?: SpeedProfile;
  sources?: SourceCitation[];
}

interface LrclibRecord {
  trackName?: string;
  artistName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

const MAX_CACHE_ENTRIES = 300;
const CACHE_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const searchCache = new Map<string, {value: LyricsSearchResponse; expiresAt: number}>();

function getCachedSearch(key: string): LyricsSearchResponse | null {
  const entry = searchCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    searchCache.delete(key);
    return null;
  }
  searchCache.delete(key);
  searchCache.set(key, entry);
  return entry.value;
}

function setCachedSearch(key: string, value: LyricsSearchResponse): void {
  if (searchCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = searchCache.keys().next().value;
    if (oldestKey !== undefined) searchCache.delete(oldestKey);
  }
  searchCache.set(key, {
    value,
    expiresAt: Date.now() + (value.status === 'found' ? CACHE_TTL_MS : 1000 * 10),
  });
}

const DASH_SPLIT_RE = /\s+[-–—−―]\s+/;

const VERSION_NOISE_WORDS = [
  // Russian remix / style / speed / platform tags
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
  // English remix / style / speed / platform tags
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

function cleanQueryText(raw: string): string {
  return (raw || '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\bt\.me\/\S+/gi, ' ')
    .replace(/@[a-zA-Z0-9_]{3,}/g, ' ')
    .replace(/\.(mp3|m4a|flac|ogg|opus|wav|webm|aac)$/i, '')
    .replace(/^\d{1,3}[\s._-]+(?=\S)/, '')
    .replace(/[|•·].*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripFeatured(raw: string): string {
  return (raw || '')
    .replace(/[\(\[\{]\s*(feat|ft|with|featuring|при\s+уч)\.?\s+[^)\]}]+[\)\]\}]/gi, ' ')
    .replace(/\s+(feat|ft|featuring|при\s+уч)\.?\s+.+$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitArtistTitle(
  rawTitle: string,
  rawArtist: string
): {title: string; artist: string; altTitle?: string; altArtist?: string} {
  const cleanedTitle = cleanQueryText(rawTitle);
  let cleanedArtist = cleanQueryText(rawArtist);
  const lowerArtist = cleanedArtist.toLowerCase();
  if (lowerArtist === 'неизвестный исполнитель' || lowerArtist === 'unknown artist') {
    cleanedArtist = '';
  }

  // Always split "Artist - Title" inside the title field — Telegram files often store an
  // uploader/channel/other author in performer while the real artist is inside the title!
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

function stripVersionNoise(rawTitle: string): {
  baseTitle: string;
  speedProfile: SpeedProfile;
  hadVersionSuffix: boolean;
  isMashup: boolean;
  wantsInstrumental: boolean;
} {
  const original = cleanQueryText(rawTitle);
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

  if (!cleaned) {
    cleaned = stripFeatured(original);
  }

  cleaned = cleaned
    .replace(/[\(\[\{]\s*[\)\]\}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const hadVersionSuffix =
    hadMarker ||
    isMashup ||
    speedProfile !== 'none' ||
    normalizeForMatch(cleaned) !== normalizeForMatch(original);

  return {
    baseTitle: cleaned,
    speedProfile,
    hadVersionSuffix,
    isMashup,
    wantsInstrumental,
  };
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

function normalizeForMatch(raw: string): string {
  return stripFeatured(cleanQueryText(raw || ''))
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[\(\[\{][^\)\]\}]*[\)\]\}]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripEmbeddedArtistPrefix(candTitle: string, candArtist: string): string {
  const cleaned = cleanQueryText(candTitle);
  if (!DASH_SPLIT_RE.test(cleaned)) return cleaned;
  const parts = cleaned.split(DASH_SPLIT_RE);
  if (parts.length < 2) return cleaned;
  const leftNorm = normalizeForMatch(parts[0]);
  const artistNorm = normalizeForMatch(candArtist);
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
  return normalizeForMatch(raw)
    .split(' ')
    .filter((t) => t.length >= 2 && !MATCH_STOP_WORDS.has(t));
}

function isPlaceholderTrackTitle(raw: string): boolean {
  const norm = normalizeForMatch(raw);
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

  // Also test edit distance on collapsed duplicates (e.g. "Кишлааак" vs "Кишлак")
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
  const qa = normalizeForMatch(queryArtist);
  const ca = normalizeForMatch(candArtist);
  if (!qa) return 0.5;
  if (!ca) return -1;

  if (qa === ca || ca.includes(qa) || qa.includes(ca)) return 1;

  // Cyrillic <-> Latin transliteration fallback (e.g. "Моргенштерн" <-> "MORGENSHTERN")
  const qaLat = translitToLatin(qa);
  const caLat = translitToLatin(ca);
  if (qaLat && caLat && (qaLat === caLat || caLat.includes(qaLat) || qaLat.includes(caLat))) {
    return 0.95;
  }

  // Whole-string fuzzy match (handles 1–2 extra/missing/wrong/transposed letters, e.g. "Кишлаак" <-> "Кишлак")
  const wholeSim = Math.max(
    getFuzzyTokenSimilarity(qa, ca),
    qaLat && caLat ? getFuzzyTokenSimilarity(qaLat, caLat) * 0.96 : 0
  );
  if (wholeSim >= 0.72) {
    return Math.min(0.92, wholeSim);
  }

  // Token overlap with fuzzy matching (handles reversed names, multi-artist, and typos like "Корол и Шут")
  const qTokens = getMatchTokens(queryArtist);
  const cTokens = getMatchTokens(candArtist);
  if (qTokens.length > 0 && cTokens.length > 0) {
    let hitScore = 0;
    for (const qt of qTokens) {
      let best = 0;
      for (const ct of cTokens) {
        const sim = getFuzzyTokenSimilarity(qt, ct);
        if (sim > best) best = sim;
      }
      if (best >= 0.72) hitScore += best;
    }
    if (hitScore > 0 && hitScore / Math.min(qTokens.length, cTokens.length) >= 0.5) {
      return Math.min(0.92, hitScore / Math.max(qTokens.length, cTokens.length));
    }

    const qLatTokens = qaLat.split(' ').filter((t) => t.length >= 2 && !MATCH_STOP_WORDS.has(t));
    const cLatTokens = caLat.split(' ').filter((t) => t.length >= 2 && !MATCH_STOP_WORDS.has(t));
    if (qLatTokens.length > 0 && cLatTokens.length > 0) {
      let latHitScore = 0;
      for (const qt of qLatTokens) {
        let best = 0;
        for (const ct of cLatTokens) {
          const sim = getFuzzyTokenSimilarity(qt, ct);
          if (sim > best) best = sim;
        }
        if (best >= 0.72) latHitScore += best;
      }
      if (latHitScore > 0 && latHitScore / Math.min(qLatTokens.length, cLatTokens.length) >= 0.5) {
        return Math.min(
          0.9,
          (latHitScore / Math.max(qLatTokens.length, cLatTokens.length)) * 0.92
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
  const qTitleNorm = normalizeForMatch(queryTitle);
  const cTitleNorm = normalizeForMatch(candTitle);
  if (!qTitleNorm || !cTitleNorm) return -1;

  const candIsInstrumental = INSTRUMENTAL_MARKER_RE.test(rawCandTitle);
  if (!wantsInstrumental && candIsInstrumental) {
    return -1;
  }

  let titleScore = 0;
  if (qTitleNorm === cTitleNorm) {
    titleScore = 1;
  } else {
    const qTokens = getMatchTokens(queryTitle);
    const cTokens = getMatchTokens(candTitle);
    if (qTokens.length === 0 || cTokens.length === 0) return -1;
    const cSet = new Set(cTokens);
    const qSet = new Set(qTokens);
    const qHits = qTokens.filter((t) => cSet.has(t)).length;
    const cHits = cTokens.filter((t) => qSet.has(t)).length;
    const qRatio = qHits / qTokens.length;
    const cRatio = cHits / cTokens.length;
    if (qRatio < 0.75 || cRatio < 0.5) return -1;
    titleScore = (qRatio + cRatio) / 2;
  }

  let artistScore = scoreArtistMatch(queryArtist, rawCandArtist);
  if (artistScore < 0) {
    const qTokenList = getMatchTokens(queryTitle);
    const isShortSingleWordTitle = qTokenList.length <= 1 && qTitleNorm.length < 5;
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
  } else if (!normalizeForMatch(queryArtist) && titleScore < 0.99) {
    return -1;
  }

  // Strongly prefer exact speed-profile match (e.g. super slowed -> super slowed, sped up -> sped up)
  let versionBonus = 0;
  const candSpeedProfile = detectSpeedProfile(rawCandTitle);
  const candHasExtraVersion = VERSION_SUFFIX_DETECT_RE.test(rawCandTitle);
  if (preferredSpeedProfile !== 'none') {
    if (candSpeedProfile === preferredSpeedProfile) {
      versionBonus = 3.2;
    } else if (
      preferredSpeedProfile === 'super_slowed' &&
      candSpeedProfile === 'slowed'
    ) {
      versionBonus = 1.4;
    } else if (candSpeedProfile !== 'none') {
      // Wrong direction (e.g. sped up when user wants slowed)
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
      // For remixes/slowed/sped up/mashups, never reject by duration — strongly reward closer duration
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
  candDuration = 0,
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
  // Also check swapped artist/title (common in LRCLIB Russian entries like artist="молчи", title="кис-кис")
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
        if (depth === 0) {
          chunks.push(html.slice(openEnd + 1, nextClose));
        }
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
      const noTags = withBreaks.replace(/<[^>]+>/g, '');
      return decodeHtmlEntities(noTags);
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

async function queryLrclibSearch(
  params: URLSearchParams,
  headers: Record<string, string>
): Promise<LrclibRecord[]> {
  const url = `https://lrclib.net/api/search?${params.toString()}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(6500),
      });
      if (resp.ok) {
        const list = (await resp.json()) as LrclibRecord[];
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

function pickBestLrclibCandidate(
  records: LrclibRecord[],
  matchTitle: string,
  matchArtist: string,
  duration: number,
  options: ScoreOptions
): {synced: LyricsSearchResponse | null; plain: LyricsSearchResponse | null} {
  let bestSynced: LyricsSearchResponse | null = null;
  let bestSyncedScore = -1;
  let bestPlain: LyricsSearchResponse | null = null;
  let bestPlainScore = -1;

  for (const rec of records) {
    const score = scoreTrackCandidate(
      matchTitle,
      matchArtist,
      duration,
      rec.trackName || '',
      rec.artistName || '',
      Number(rec.duration) || 0,
      options
    );
    if (score < 0) continue;

    const label =
      rec.artistName && rec.trackName
        ? `LRCLIB · ${rec.artistName} — ${rec.trackName}`
        : 'LRCLIB';

    const candDuration = Number(rec.duration) || 0;
    const candSpeedProfile = detectSpeedProfile(rec.trackName || '');

    if (rec.syncedLyrics?.trim() && score > bestSyncedScore) {
      bestSyncedScore = score;
      bestSynced = {
        status: 'found',
        source: 'lrclib-synced',
        syncedLyrics: rec.syncedLyrics.trim(),
        plainLyrics: rec.plainLyrics?.trim() || undefined,
        trackName: rec.trackName || matchTitle,
        artistName: rec.artistName || matchArtist,
        matchedDuration: candDuration > 0 ? candDuration : undefined,
        matchedSpeedProfile: candSpeedProfile,
        sources: [{url: 'https://lrclib.net', title: label}],
      };
    } else if (rec.plainLyrics?.trim() && score > bestPlainScore) {
      bestPlainScore = score;
      bestPlain = {
        status: 'found',
        source: 'lrclib-plain',
        plainLyrics: rec.plainLyrics.trim(),
        trackName: rec.trackName || matchTitle,
        artistName: rec.artistName || matchArtist,
        matchedDuration: candDuration > 0 ? candDuration : undefined,
        matchedSpeedProfile: candSpeedProfile,
        sources: [{url: 'https://lrclib.net', title: label}],
      };
    }
  }

  return {synced: bestSynced, plain: bestPlain};
}

async function fetchFromLrclib(
  title: string,
  artist: string,
  duration: number
): Promise<LyricsSearchResponse | null> {
  const {baseTitle, speedProfile, hadVersionSuffix, isMashup, wantsInstrumental} =
    stripVersionNoise(title);
  const matchTitle = baseTitle || title;
  if (isPlaceholderTrackTitle(matchTitle)) return null;

  const primaryArtist = getPrimaryArtist(artist);
  const baseArtist = stripFeatured(artist);
  const matchArtist = baseArtist || artist;
  const headers = {
    'User-Agent': 'LunaGram/2.1.0 (Telegram Web Client)',
    Accept: 'application/json',
  };

  // 0. If the user explicitly plays sped up / slowed / super slowed, look for that exact version FIRST!
  if (speedProfile !== 'none') {
    const speedTag =
      speedProfile === 'super_slowed'
        ? 'super slowed'
        : speedProfile === 'slowed'
          ? 'slowed'
          : 'sped up';
    const speedQueries: URLSearchParams[] = [];
    const exactCleanTitle = stripFeatured(cleanQueryText(title));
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
      const list = await queryLrclibSearch(params, headers);
      if (list.length === 0) continue;
      const picked = pickBestLrclibCandidate(list, matchTitle, matchArtist, duration, {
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

  // 1. Direct exact lookup when there are no remix/jerk/mashup/speed tags
  if (!hadVersionSuffix && matchArtist && matchTitle) {
    try {
      const params = new URLSearchParams({
        track_name: matchTitle,
        artist_name: matchArtist,
      });
      if (duration > 0) params.set('duration', String(Math.round(duration)));
      const resp = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
        headers,
        signal: AbortSignal.timeout(6000),
      });
      if (resp.ok) {
        const rec = (await resp.json()) as LrclibRecord;
        const picked = pickBestLrclibCandidate([rec], matchTitle, matchArtist, duration, {
          relaxVersionAndDuration: false,
          wantsInstrumental,
          preferredSpeedProfile: speedProfile,
        });
        if (picked.synced) return picked.synced;
        if (picked.plain) return picked.plain;
      }
    } catch {
      // fall through to search queries
    }
  }

  const scoreOpts: ScoreOptions = {
    relaxVersionAndDuration: hadVersionSuffix,
    allowTitleOnlyForMashup: false,
    wantsInstrumental,
    preferredSpeedProfile: speedProfile,
  };

  // 2. Build ordered search attempts: cleaned base title + artist -> primary artist -> structured -> translit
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

  let fallbackPlain: LyricsSearchResponse | null = null;
  for (const params of attempts) {
    const list = await queryLrclibSearch(params, headers);
    if (list.length === 0) continue;
    const picked = pickBestLrclibCandidate(list, matchTitle, matchArtist, duration, scoreOpts);
    if (picked.synced) return picked.synced;
    if (picked.plain && !fallbackPlain) fallbackPlain = picked.plain;
  }

  if (fallbackPlain) return fallbackPlain;

  // 3. Last-resort lookup by track_name (and speed tag) — handles typos in artist OR completely wrong author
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

    const pooled: LrclibRecord[] = [];
    for (const params of byTitleQueries) {
      const list = await queryLrclibSearch(params, headers);
      if (list.length > 0) pooled.push(...list);
      if (pooled.length > 0) {
        // Always try exact/translit/fuzzy artist match FIRST
        const artistPicked = pickBestLrclibCandidate(pooled, matchTitle, matchArtist, duration, {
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
      const wrongArtistPicked = pickBestLrclibCandidate(pooled, matchTitle, matchArtist, duration, {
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

let lastGeniusBlockLogAt = 0;

async function fetchFromGenius(
  title: string,
  artist: string,
  duration = 0
): Promise<LyricsSearchResponse | null> {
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

  const uaHeaders = {
    'User-Agent':
      'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
    Accept: 'application/json',
  };

  try {
    let firstHit: GeniusSongResult | undefined;
    let blockedByChallenge = false;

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
          const resp = await fetch(endpoints[eIdx], {
            headers: uaHeaders,
            signal: AbortSignal.timeout(6500),
          });
          if (resp.status === 403 || resp.status === 429) {
            blockedByChallenge = true;
            break;
          }
          if (!resp.ok) continue;
          const payload = (await resp.json()) as {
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
          // ignore invalid JSON / transient timeout and try fallback endpoint
        }
      }

      if (blockedByChallenge) {
        const now = Date.now();
        if (now - lastGeniusBlockLogAt > 60_000) {
          lastGeniusBlockLogAt = now;
          console.warn('[Luna Lyrics] Genius API blocked server request (403/429).');
        }
        return null;
      }

      if (rawHits.length === 0) continue;

      // First prefer exact/translit/fuzzy artist match across full artist credits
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
        firstHit = strictScored[0].result;
        break;
      }

      // On the title-only retry (wrong artist in playlist), allow exact title match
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
          firstHit = relaxedScored[0].result;
          break;
        }
      }
    }

    if (!firstHit?.url || !isAllowedGeniusPageUrl(firstHit.url)) {
      return null;
    }

    const pageResp = await fetch(firstHit.url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(7500),
    });
    if (!pageResp.ok || !isAllowedGeniusPageUrl(pageResp.url)) return null;

    const html = await pageResp.text();
    const extracted = extractGeniusLyricsFromHtml(html);
    if (!extracted) return null;

    const displayArtist = getGeniusArtistCredits(firstHit) || matchArtist;
    return {
      status: 'found',
      source: 'genius',
      plainLyrics: extracted,
      trackName: firstHit.title || matchTitle,
      artistName: displayArtist,
      sources: [{url: firstHit.url, title: `Genius · ${displayArtist} — ${firstHit.title || matchTitle}`}],
    };
  } catch {
    return null;
  }
}

async function fetchFromLyricsOvh(
  title: string,
  artist: string
): Promise<LyricsSearchResponse | null> {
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
        status: 'found',
        source: 'lyrics-ovh',
        plainLyrics: rawLyrics,
        trackName: cleanTitle,
        artistName: cleanArtist,
        sources: [{url: 'https://lyrics.ovh', title: 'Lyrics.ovh'}],
      };
    } catch {
      continue;
    }
  }
  return null;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ok: true});
  });

  app.get('/api/tg-config', (_req: Request, res: Response) => {
    const clean = (v?: string) =>
      String(v ?? '')
        .trim()
        .replace(/^['"]|['"]$/g, '')
        .trim();

    const rawId = clean(
      process.env.VITE_TG_API_ID ||
        process.env.TG_API_ID ||
        process.env.TELEGRAM_API_ID
    );
    const rawHash = clean(
      process.env.VITE_TG_API_HASH ||
        process.env.TG_API_HASH ||
        process.env.TELEGRAM_API_HASH
    );

    const apiId = Number(rawId);
    res.setHeader('Cache-Control', 'no-store');

    if (!rawId || !Number.isFinite(apiId) || apiId <= 0 || rawHash.length < 16) {
      res.json({configured: false, apiId: null, apiHash: null});
      return;
    }

    res.json({configured: true, apiId, apiHash: rawHash});
  });

  app.get('/api/lyrics/search', async (req: Request, res: Response) => {
    const rawTitle = typeof req.query.title === 'string' ? req.query.title.slice(0, 200) : '';
    const rawArtist = typeof req.query.artist === 'string' ? req.query.artist.slice(0, 200) : '';
    const duration = Number(req.query.duration) || 0;

    const {title, artist, altTitle, altArtist} = splitArtistTitle(rawTitle, rawArtist);

    if (!title && !artist) {
      res.status(400).json({error: 'Не указано название трека'});
      return;
    }

    const cacheKey = `${normalizeForMatch(artist)}||${normalizeForMatch(title)}||${normalizeForMatch(altArtist || '')}||${Math.round(duration / 5)}`;
    const cached = getCachedSearch(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const pairs: Array<{t: string; a: string}> = [{t: title, a: artist}];
    if (altTitle && (altTitle !== title || (altArtist || '') !== artist)) {
      pairs.push({t: altTitle, a: altArtist || ''});
    }

    let firstPlainHit: LyricsSearchResponse | null = null;
    for (const pair of pairs) {
      // 1. LRCLIB (exact speed variant first, then cleaned base song)
      const lrclibHit = await fetchFromLrclib(pair.t, pair.a, duration);
      if (lrclibHit && lrclibHit.source === 'lrclib-synced') {
        setCachedSearch(cacheKey, lrclibHit);
        res.json(lrclibHit);
        return;
      }

      // 2. Genius
      const geniusHit = await fetchFromGenius(pair.t, pair.a, duration);
      if (geniusHit) {
        setCachedSearch(cacheKey, geniusHit);
        res.json(geniusHit);
        return;
      }

      if (lrclibHit && !firstPlainHit) {
        firstPlainHit = lrclibHit;
      }

      // 3. Lyrics.ovh
      const ovhHit = await fetchFromLyricsOvh(pair.t, pair.a);
      if (ovhHit && !firstPlainHit) {
        firstPlainHit = ovhHit;
      }
    }

    if (firstPlainHit) {
      setCachedSearch(cacheKey, firstPlainHit);
      res.json(firstPlainHit);
      return;
    }

    const miss: LyricsSearchResponse = {status: 'not_found'};
    setCachedSearch(cacheKey, miss);
    res.json(miss);
  });

  if (!IS_PROD) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, HOST, () => {
    console.log(`[Luna Server] Listening on http://${HOST}:${PORT}`);
  });
}

void startServer();
