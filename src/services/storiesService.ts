import {Buffer} from 'buffer';
import {Api, type TelegramClient} from 'teleproto';
import {Raw} from 'teleproto/events';
import {CustomFile} from 'teleproto/client/uploads';
import bigInt from 'big-integer';
import {telegramService} from './telegramClient';
import {enqueueWsDownload, type WsDownloadPriority} from './wsDownloadQueue';

export type StoryMediaKind = 'photo' | 'video' | 'unsupported';

export interface StoryItemData {
  id: number;
  date: number; // unix seconds
  expireDate: number;
  caption?: string;
  mediaKind: StoryMediaKind;
  durationSec?: number;
  rawMedia?: Api.TypeMessageMedia;
  sentReaction?: string;
  isSkipped?: boolean;
  pinned?: boolean;
  viewsCount?: number;
}

export interface StoryPeerGroup {
  peerId: string;
  displayName: string;
  shortName: string;
  username?: string;
  isUser: boolean;
  isChannel: boolean;
  isVerified?: boolean;
  canReply: boolean;
  maxReadId: number;
  hasUnread: boolean;
  unreadCount: number;
  stories: StoryItemData[];
  rawPeer: Api.TypePeer;
  rawEntity: Api.TypeUser | Api.TypeChat;
}

export interface CachedStoryMedia {
  url: string;
  mimeType: string;
  isVideo: boolean;
  docId?: string;
  hasAltVideo?: boolean;
}

const storyMediaCache = new Map<string, CachedStoryMedia>();
const storyThumbCache = new Map<string, string>();
const inFlightStoryMedia = new Map<string, Promise<CachedStoryMedia | null>>();
const inFlightStoryThumbs = new Map<string, Promise<string | null>>();
const hydratedStoryCache = new Map<string, StoryItemData>();
const unavailableStoryReplySet = new Set<string>();
const inFlightStoryGroupById = new Map<
  string,
  Promise<{group: StoryPeerGroup; storyIndex: number; isActive: boolean} | null>
>();
let lastStoryGroups: StoryPeerGroup[] = [];

export function getCachedStoryGroup(peerId: string): StoryPeerGroup | null {
  if (!peerId) return null;
  const cleanId = peerId === 'me' ? telegramService.getMyId() || 'me' : peerId;
  return lastStoryGroups.find((g) => g.peerId === cleanId) ?? null;
}

export function getCachedStoryMedia(
  peerId: string,
  storyId: number
): CachedStoryMedia | null {
  return storyMediaCache.get(`${peerId}:${storyId}`) ?? null;
}

export function getCachedStoryThumb(peerId: string, storyId: number): string | null {
  return (
    storyThumbCache.get(`${peerId}:${storyId}`) ??
    storyMediaCache.get(`${peerId}:${storyId}`)?.url ??
    null
  );
}

export function clearStoryMediaCache(): void {
  for (const entry of storyMediaCache.values()) {
    try {
      if (entry.url.startsWith('blob:')) URL.revokeObjectURL(entry.url);
    } catch {
      // ignore
    }
  }
  for (const url of storyThumbCache.values()) {
    try {
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
  storyMediaCache.clear();
  storyThumbCache.clear();
  inFlightStoryMedia.clear();
  inFlightStoryThumbs.clear();
  hydratedStoryCache.clear();
  unavailableStoryReplySet.clear();
  inFlightStoryGroupById.clear();
  lastStoryGroups = [];
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: number | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error(`${label} timeout`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== null) window.clearTimeout(timer);
  });
}

function peerToId(peer: Api.TypePeer | undefined): string | null {
  if (!peer) return null;
  if (peer instanceof Api.PeerUser) return peer.userId.toString();
  if (peer instanceof Api.PeerChannel) return `-100${peer.channelId.toString()}`;
  if (peer instanceof Api.PeerChat) return `-${peer.chatId.toString()}`;
  return null;
}

function detectMediaInfo(media?: Api.TypeMessageMedia): {
  kind: StoryMediaKind;
  durationSec?: number;
} {
  if (!media) return {kind: 'unsupported'};
  if (media instanceof Api.MessageMediaPhoto) {
    return {kind: 'photo'};
  }
  if (media instanceof Api.MessageMediaDocument) {
    const doc = media.document;
    if (doc instanceof Api.Document) {
      const mime = (doc.mimeType || '').toLowerCase();
      const videoAttr = doc.attributes?.find(
        (a): a is Api.DocumentAttributeVideo => a instanceof Api.DocumentAttributeVideo
      );
      if (mime.startsWith('video/') || videoAttr || media.video) {
        return {
          kind: 'video',
          durationSec:
            videoAttr && typeof videoAttr.duration === 'number' && videoAttr.duration > 0
              ? videoAttr.duration
              : 15,
        };
      }
      if (mime.startsWith('image/')) {
        return {kind: 'photo'};
      }
    }
  }
  return {kind: 'unsupported'};
}

function extractSentReaction(raw?: Api.TypeReaction): string | undefined {
  if (raw instanceof Api.ReactionEmoji && raw.emoticon) {
    return raw.emoticon;
  }
  return undefined;
}

function mapStoryItem(raw: Api.TypeStoryItem): StoryItemData | null {
  if (raw instanceof Api.StoryItem) {
    const {kind, durationSec} = detectMediaInfo(raw.media);
    const viewsRaw = (raw as {views?: {viewsCount?: number}}).views;
    return {
      id: Number(raw.id),
      date: Number(raw.date || 0),
      expireDate: Number(raw.expireDate || 0),
      caption: raw.caption?.trim() || undefined,
      mediaKind: kind,
      durationSec,
      rawMedia: raw.media,
      sentReaction: extractSentReaction(raw.sentReaction),
      isSkipped: false,
      pinned: Boolean((raw as {pinned?: boolean}).pinned),
      viewsCount:
        typeof viewsRaw?.viewsCount === 'number' ? viewsRaw.viewsCount : undefined,
    };
  }
  if (raw instanceof Api.StoryItemSkipped) {
    return {
      id: Number(raw.id),
      date: Number(raw.date || 0),
      expireDate: Number(raw.expireDate || 0),
      mediaKind: 'photo',
      isSkipped: true,
    };
  }
  return null;
}

function randomInt64(): bigInt.BigInteger {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 8; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[0] &= 0x7f;
  let hex = '';
  for (let i = 0; i < 8; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return bigInt(hex, 16);
}

export async function fetchAllStories(
  client: TelegramClient | null
): Promise<StoryPeerGroup[]> {
  if (!client) return lastStoryGroups;
  try {
    if (!client.connected) {
      await telegramService.ensureConnected().catch(() => {});
      if (!client.connected) return lastStoryGroups;
    }

    const storiesRes = await withTimeout(
      client.invoke(
        new Api.stories.GetAllStories({
          next: false,
          hidden: false,
        })
      ),
      20_000,
      'GetAllStories'
    );

    if (storiesRes instanceof Api.stories.AllStoriesNotModified) {
      return lastStoryGroups;
    }

    if (!(storiesRes instanceof Api.stories.AllStories)) {
      return lastStoryGroups;
    }

    const userMap = new Map<string, Api.User>();
    const entityEntries: Array<{id: string; entity: unknown}> = [];
    for (const u of storiesRes.users || []) {
      if (u instanceof Api.User) {
        const id = u.id.toString();
        userMap.set(id, u);
        entityEntries.push({id, entity: u});
      }
    }

    const chatMap = new Map<string, Api.Channel | Api.Chat>();
    for (const c of storiesRes.chats || []) {
      if (c instanceof Api.Channel) {
        const id = `-100${c.id.toString()}`;
        chatMap.set(id, c);
        entityEntries.push({id, entity: c});
      } else if (c instanceof Api.Chat) {
        const id = `-${c.id.toString()}`;
        chatMap.set(id, c);
        entityEntries.push({id, entity: c});
      }
    }

    // Register story peer entities so <Avatar> can download channel & user photos
    if (entityEntries.length > 0) {
      telegramService.registerEntities(entityEntries);
    }

    const groups: StoryPeerGroup[] = [];
    for (const ps of storiesRes.peerStories || []) {
      if (!(ps instanceof Api.PeerStories)) continue;
      const peerId = peerToId(ps.peer);
      if (!peerId) continue;

      const userEntity = userMap.get(peerId);
      const chatEntity = chatMap.get(peerId);
      const rawEntity = userEntity ?? chatEntity;
      if (!rawEntity) continue;

      const stories = (ps.stories || [])
        .map(mapStoryItem)
        .filter((s): s is StoryItemData => s !== null)
        .map((s) => hydratedStoryCache.get(`${peerId}:${s.id}`) ?? s)
        .sort((a, b) => a.id - b.id);

      if (stories.length === 0) continue;

      const maxReadId = Number(ps.maxReadId || 0);
      const unreadCount = stories.filter((s) => s.id > maxReadId).length;
      const hasUnread = unreadCount > 0;

      const isUser = Boolean(userEntity);
      const isChannel = chatEntity instanceof Api.Channel;
      const displayName = userEntity
        ? [userEntity.firstName, userEntity.lastName].filter(Boolean).join(' ').trim() ||
          userEntity.username ||
          'Пользователь'
        : chatEntity?.title?.trim() || 'Канал';
      const shortName = userEntity
        ? userEntity.firstName?.trim() || displayName
        : displayName;
      const username =
        userEntity?.username ||
        (chatEntity instanceof Api.Channel ? chatEntity.username : undefined) ||
        undefined;
      const isVerified = Boolean(
        userEntity?.verified || (chatEntity instanceof Api.Channel && chatEntity.verified)
      );

      groups.push({
        peerId,
        displayName,
        shortName,
        username,
        isUser,
        isChannel,
        isVerified,
        canReply: isUser && !userEntity?.bot,
        maxReadId,
        hasUnread,
        unreadCount,
        stories,
        rawPeer: ps.peer,
        rawEntity,
      });
    }

    // Unread first, then most recently posted story
    groups.sort((a, b) => {
      if (a.hasUnread !== b.hasUnread) return a.hasUnread ? -1 : 1;
      const lastA = a.stories[a.stories.length - 1]?.date ?? 0;
      const lastB = b.stories[b.stories.length - 1]?.date ?? 0;
      return lastB - lastA;
    });

    lastStoryGroups = groups;
    return groups;
  } catch (err) {
    console.warn('[Stories] Не удалось загрузить истории:', err);
    return lastStoryGroups;
  }
}

async function resolveStoryInputPeer(
  client: TelegramClient,
  group: StoryPeerGroup
): Promise<Api.TypeInputPeer> {
  const myId = telegramService.getMyId();
  if (myId && group.peerId === myId) {
    return new Api.InputPeerSelf();
  }
  try {
    return await client.getInputEntity(group.rawEntity);
  } catch {
    return await client.getInputEntity(group.rawPeer);
  }
}

export async function hydrateStoryItem(
  client: TelegramClient,
  group: StoryPeerGroup,
  story: StoryItemData,
  forceRefresh = false
): Promise<StoryItemData> {
  if (!forceRefresh && !story.isSkipped && story.rawMedia) return story;
  const key = `${group.peerId}:${story.id}`;
  if (!forceRefresh) {
    const cached = hydratedStoryCache.get(key);
    if (cached && cached.rawMedia) return cached;
  }

  try {
    const peer = await resolveStoryInputPeer(client, group);
    const res = await withTimeout(
      client.invoke(
        new Api.stories.GetStoriesByID({
          peer,
          id: [story.id],
        })
      ),
      15_000,
      'GetStoriesByID'
    );
    const found = res.stories?.find(
      (s): s is Api.StoryItem => s instanceof Api.StoryItem && Number(s.id) === story.id
    );
    if (found) {
      const mapped = mapStoryItem(found);
      if (mapped) {
        hydratedStoryCache.set(key, mapped);
        return mapped;
      }
    }
  } catch (err) {
    console.warn('[Stories] Не удалось догрузить историю:', err);
  }
  return story;
}

function isFileReferenceError(err: unknown): boolean {
  const msg =
    err && typeof err === 'object' && 'errorMessage' in err
      ? String((err as {errorMessage?: unknown}).errorMessage ?? '')
      : err instanceof Error
        ? err.message
        : String(err ?? '');
  return /FILE_REFERENCE/i.test(msg);
}

function detectBytesMime(bytes: Uint8Array): string | null {
  if (bytes.byteLength < 4) return null;
  // JPEG
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  // GIF
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'image/gif';
  }
  // WebP: RIFF....WEBP
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  // MP4 / MOV: ....ftyp
  if (
    bytes.byteLength >= 8 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return 'video/mp4';
  }
  // WebM / Matroska EBML
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return 'video/webm';
  }
  return null;
}

function scoreVideoDocument(doc: Api.Document, probeEl: HTMLVideoElement | null): number {
  const mime = (doc.mimeType || '').toLowerCase();
  const videoAttr = doc.attributes?.find(
    (a): a is Api.DocumentAttributeVideo => a instanceof Api.DocumentAttributeVideo
  );
  const codec = (videoAttr?.videoCodec || '').toLowerCase().trim();
  const isMp4 = mime === 'video/mp4' || mime === '' || mime === 'application/octet-stream';
  const isWebm = mime === 'video/webm';
  const isQuicktime = mime === 'video/quicktime';

  const canPlay = (typeStr: string): string => {
    if (!probeEl || typeof probeEl.canPlayType !== 'function') return '';
    try {
      return probeEl.canPlayType(typeStr);
    } catch {
      return '';
    }
  };

  let score = 0;

  // Prefer H.264/AVC strongly because Android WebView/Chrome/Safari always decode it reliably
  if (codec === 'h264' || codec.startsWith('avc')) {
    score += 100;
  } else if (codec === 'vp9' || codec === 'vp09' || codec === 'vp8') {
    const res = canPlay(`video/webm; codecs="${codec === 'vp8' ? 'vp8' : 'vp9'}"`);
    score += res === 'probably' ? 60 : res === 'maybe' ? 35 : -20;
  } else if (codec === 'h265' || codec === 'hevc' || codec.startsWith('hvc') || codec.startsWith('hev')) {
    const res = canPlay('video/mp4; codecs="hvc1.1.6.L93.B0"');
    score += res === 'probably' ? 40 : res === 'maybe' ? 10 : -50;
  } else if (codec === 'av1' || codec.startsWith('av01')) {
    const res = canPlay('video/mp4; codecs="av01.0.05M.08"');
    score += res === 'probably' ? 45 : res === 'maybe' ? 15 : -40;
  } else {
    // Unknown codec: assume MP4 might be H.264
    score += isMp4 ? 50 : 20;
  }

  if (isMp4) score += 25;
  else if (isWebm) score += 5;
  else if (isQuicktime) score -= 10;

  // Slightly favor reasonable story resolution (720p..1080p) to avoid huge un-decodable streams
  const maxDim = Math.max(Number(videoAttr?.w || 0), Number(videoAttr?.h || 0));
  if (maxDim > 0 && maxDim <= 1280) score += 10;
  else if (maxDim > 1920) score -= 10;

  return score;
}

function getVideoDocumentCandidates(media: Api.MessageMediaDocument): Api.Document[] {
  const seen = new Set<string>();
  const allDocs: Api.Document[] = [];
  const pushDoc = (d: Api.TypeDocument | undefined) => {
    if (!(d instanceof Api.Document)) return;
    const id = d.id.toString();
    if (seen.has(id)) return;
    seen.add(id);
    allDocs.push(d);
  };
  pushDoc(media.document);
  if (Array.isArray(media.altDocuments)) {
    for (const alt of media.altDocuments) {
      pushDoc(alt);
    }
  }
  const probeEl = typeof document !== 'undefined' ? document.createElement('video') : null;
  allDocs.sort((a, b) => scoreVideoDocument(b, probeEl) - scoreVideoDocument(a, probeEl));
  return allDocs;
}

export interface DownloadStoryMediaOptions {
  excludeDocIds?: string[];
  bypassCache?: boolean;
}

function toByteArray(raw: unknown): Uint8Array | null {
  if (!raw) return null;
  if (raw instanceof Uint8Array) return raw.byteLength > 0 ? raw : null;
  if (raw instanceof ArrayBuffer) return raw.byteLength > 0 ? new Uint8Array(raw) : null;
  if (ArrayBuffer.isView(raw)) {
    const view = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    return view.byteLength > 0 ? view : null;
  }
  return null;
}

function getPhotoSizeCandidates(
  photo: Api.Photo
): Array<Api.PhotoSize | Api.PhotoSizeProgressive> {
  const sizes = photo.sizes || [];
  const scored: Array<{item: Api.PhotoSize | Api.PhotoSizeProgressive; score: number; byteSize: number}> = [];
  for (const s of sizes) {
    if (s instanceof Api.PhotoSize) {
      const byteSize = Number(s.size || 0);
      if (byteSize <= 0) continue;
      scored.push({
        item: s,
        score: Number(s.w || 0) * Number(s.h || 0),
        byteSize,
      });
    } else if (s instanceof Api.PhotoSizeProgressive) {
      const maxSize = s.sizes && s.sizes.length > 0 ? Math.max(...s.sizes) : 0;
      if (maxSize <= 0) continue;
      scored.push({
        item: s,
        score: Number(s.w || 0) * Number(s.h || 0),
        byteSize: maxSize,
      });
    }
  }
  scored.sort((a, b) => b.score - a.score || b.byteSize - a.byteSize);
  return scored.map((entry) => entry.item);
}

function getPhotoCandidateByteSize(size: Api.PhotoSize | Api.PhotoSizeProgressive): number {
  if (size instanceof Api.PhotoSizeProgressive) {
    return size.sizes && size.sizes.length > 0 ? Math.max(...size.sizes) : 0;
  }
  return Number(size.size || 0);
}

export async function downloadStoryMediaUrl(
  client: TelegramClient,
  group: StoryPeerGroup,
  story: StoryItemData,
  priority: WsDownloadPriority = 'high',
  options?: DownloadStoryMediaOptions
): Promise<CachedStoryMedia | null> {
  const key = `${group.peerId}:${story.id}`;
  const excludeSet = new Set(options?.excludeDocIds ?? []);
  const bypassCache = Boolean(options?.bypassCache) || excludeSet.size > 0;

  if (!bypassCache) {
    const cached = storyMediaCache.get(key);
    if (cached) return cached;

    const existing = inFlightStoryMedia.get(key);
    if (existing) return existing;
  }

  const finalizeBytes = (
    bytes: Uint8Array,
    isVideo: boolean,
    selectedDoc: Api.Document | null,
    hasAltVideo: boolean
  ): CachedStoryMedia | null => {
    const sniffedMime = detectBytesMime(bytes);
    let mimeType = isVideo ? 'video/mp4' : 'image/jpeg';

    if (selectedDoc?.mimeType) {
      const lower = selectedDoc.mimeType.toLowerCase();
      if (lower.startsWith('video/') || lower.startsWith('image/')) {
        mimeType = selectedDoc.mimeType;
      }
    }

    if (sniffedMime) {
      if (
        sniffedMime === 'video/mp4' &&
        (mimeType.toLowerCase() === 'video/quicktime' || !mimeType.toLowerCase().startsWith('video/'))
      ) {
        mimeType = 'video/mp4';
      } else if (sniffedMime === 'video/webm') {
        mimeType = 'video/webm';
      } else if (sniffedMime.startsWith('image/')) {
        mimeType = sniffedMime;
      }
    } else if (!isVideo && bytes.byteLength < 64) {
      return null;
    }

    const resolvedIsVideo = mimeType.toLowerCase().startsWith('video/');
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], {type: mimeType});
    const url = URL.createObjectURL(blob);
    const entry: CachedStoryMedia = {
      url,
      mimeType,
      isVideo: resolvedIsVideo,
      docId: selectedDoc ? selectedDoc.id.toString() : undefined,
      hasAltVideo,
    };
    storyMediaCache.set(key, entry);
    return entry;
  };

  const promise = enqueueWsDownload(async (): Promise<CachedStoryMedia | null> => {
    if (!client.connected) {
      await telegramService.ensureConnected().catch(() => {});
      if (!client.connected) return null;
    }

    let fullStory = await hydrateStoryItem(client, group, story, false);
    if (!fullStory.rawMedia) {
      fullStory = await hydrateStoryItem(client, group, story, true);
    }
    if (!fullStory.rawMedia) return null;

    const maxRefreshRounds = 2;

    for (let round = 1; round <= maxRefreshRounds; round++) {
      if (!client.connected) {
        await telegramService.ensureConnected().catch(() => {});
      }
      const rawMedia = fullStory.rawMedia;
      if (!rawMedia) {
        if (round < maxRefreshRounds) {
          fullStory = await hydrateStoryItem(client, group, story, true);
          continue;
        }
        return null;
      }

      // PHOTO STORY: try every size candidate largest->smallest via direct InputPhotoFileLocation
      if (rawMedia instanceof Api.MessageMediaPhoto && rawMedia.photo instanceof Api.Photo) {
        const photo = rawMedia.photo;
        const sizeCandidates = getPhotoSizeCandidates(photo);
        let sawFileRefErr = false;

        for (const candidate of sizeCandidates) {
          const thumbType = candidate.type || '';
          const declaredSize = getPhotoCandidateByteSize(candidate);
          const location = new Api.InputPhotoFileLocation({
            id: photo.id,
            accessHash: photo.accessHash,
            fileReference: photo.fileReference,
            thumbSize: thumbType,
          });

          // First with declared fileSize, then without (guards against progressive size mismatches)
          const attempts: Array<boolean> = declaredSize > 0 ? [true, false] : [false];
          for (const useFileSize of attempts) {
            try {
              const raw = await withTimeout(
                client.downloadFile(location, {
                  dcId: photo.dcId,
                  ...(useFileSize ? {fileSize: bigInt(declaredSize)} : {}),
                }),
                30_000,
                'storyPhoto'
              );
              const bytes = toByteArray(raw);
              if (!bytes) continue;
              const entry = finalizeBytes(bytes, false, null, false);
              if (entry) return entry;
            } catch (err) {
              if (isFileReferenceError(err)) {
                sawFileRefErr = true;
                break;
              }
            }
          }
          if (sawFileRefErr) break;
        }

        // Fallback to downloadMedia(rawMedia, {}) in case InputPhotoFileLocation didn't return data
        if (!sawFileRefErr) {
          try {
            const raw = await withTimeout(
              client.downloadMedia(rawMedia as never, {}),
              30_000,
              'storyPhotoFallback'
            );
            const bytes = toByteArray(raw);
            if (bytes) {
              const entry = finalizeBytes(bytes, false, null, false);
              if (entry) return entry;
            }
          } catch (err) {
            if (isFileReferenceError(err)) sawFileRefErr = true;
          }
        }

        if (round < maxRefreshRounds) {
          fullStory = await hydrateStoryItem(client, group, story, true);
          await new Promise((r) => window.setTimeout(r, 350));
          continue;
        }

        // Last resort: use cached thumbnail URL if Telegram already served it
        const existingThumb = storyThumbCache.get(key);
        if (existingThumb) {
          return {url: existingThumb, mimeType: 'image/jpeg', isVideo: false};
        }
        return null;
      }

      // VIDEO / DOCUMENT STORY: iterate through ALL playable candidates (primary + altDocuments)
      if (rawMedia instanceof Api.MessageMediaDocument) {
        const candidates = getVideoDocumentCandidates(rawMedia);
        const remaining = candidates.filter((d) => !excludeSet.has(d.id.toString()));
        if (remaining.length === 0) return null;

        let sawFileRefErr = false;
        for (let i = 0; i < remaining.length; i++) {
          const doc = remaining[i];
          const hasAltVideo = remaining.length - i > 1;
          const isVideo = fullStory.mediaKind === 'video';
          const timeoutMs = isVideo ? 90_000 : 30_000;
          const location = new Api.InputDocumentFileLocation({
            id: doc.id,
            accessHash: doc.accessHash,
            fileReference: doc.fileReference,
            thumbSize: '',
          });

          try {
            const raw = await withTimeout(
              client.downloadFile(location, {
                dcId: doc.dcId,
                ...(doc.size && Number(doc.size) > 0 ? {fileSize: doc.size} : {}),
              }),
              timeoutMs,
              isVideo ? 'storyVideo' : 'storyDoc'
            );
            const bytes = toByteArray(raw);
            if (bytes) {
              const sniffed = detectBytesMime(bytes);
              if (isVideo && sniffed && sniffed.startsWith('image/') && i + 1 < remaining.length) {
                continue;
              }
              const entry = finalizeBytes(bytes, isVideo, doc, hasAltVideo);
              if (entry) return entry;
            }
          } catch (err) {
            if (isFileReferenceError(err)) {
              sawFileRefErr = true;
              break;
            }
          }

          // Fallback via client.downloadMedia(doc) before moving to next altDocument
          try {
            const raw = await withTimeout(
              client.downloadMedia(doc as never, {}),
              timeoutMs,
              'storyVideoFallback'
            );
            const bytes = toByteArray(raw);
            if (bytes) {
              const sniffed = detectBytesMime(bytes);
              if (isVideo && sniffed && sniffed.startsWith('image/') && i + 1 < remaining.length) {
                continue;
              }
              const entry = finalizeBytes(bytes, isVideo, doc, hasAltVideo);
              if (entry) return entry;
            }
          } catch (err) {
            if (isFileReferenceError(err)) {
              sawFileRefErr = true;
              break;
            }
          }
        }

        if (round < maxRefreshRounds) {
          fullStory = await hydrateStoryItem(client, group, story, true);
          await new Promise((r) => window.setTimeout(r, 450));
          continue;
        }
        void sawFileRefErr;
        return null;
      }

      // Generic fallback for any other media type
      try {
        const raw = await withTimeout(
          client.downloadMedia(rawMedia as never, {}),
          30_000,
          'storyMediaGeneric'
        );
        const bytes = toByteArray(raw);
        if (bytes) {
          const entry = finalizeBytes(bytes, fullStory.mediaKind === 'video', null, false);
          if (entry) return entry;
        }
      } catch (err) {
        if (round < maxRefreshRounds && (isFileReferenceError(err) || round === 1)) {
          fullStory = await hydrateStoryItem(client, group, story, true);
          continue;
        }
        console.warn('[Stories] Ошибка загрузки медиа истории:', err);
      }

      if (round < maxRefreshRounds) {
        fullStory = await hydrateStoryItem(client, group, story, true);
      }
    }
    return null;
  }, priority, 120_000)
    .catch(() => null)
    .finally(() => {
      if (!bypassCache && inFlightStoryMedia.get(key) === promise) {
        inFlightStoryMedia.delete(key);
      }
    });

  if (!bypassCache) {
    inFlightStoryMedia.set(key, promise);
  }
  return promise;
}

export function prefetchStoryMedia(
  client: TelegramClient,
  group: StoryPeerGroup,
  story: StoryItemData
): void {
  const key = `${group.peerId}:${story.id}`;
  if (storyMediaCache.has(key) || inFlightStoryMedia.has(key)) return;
  void downloadStoryMediaUrl(client, group, story, 'normal').catch(() => {});
}

export async function markStoryRead(
  client: TelegramClient,
  group: StoryPeerGroup,
  maxId: number
): Promise<void> {
  try {
    const peer = await resolveStoryInputPeer(client, group);
    await client.invoke(
      new Api.stories.ReadStories({
        peer,
        maxId,
      })
    );
  } catch (err) {
    console.warn('[Stories] ReadStories error:', err);
  }
}

export interface ExportedStoryLinkResult {
  link: string | null;
  error?: string;
}

export async function exportStoryShareLinkDetailed(
  client: TelegramClient,
  group: StoryPeerGroup,
  storyId: number
): Promise<ExportedStoryLinkResult> {
  const cleanUsername = (value?: string | null): string | null => {
    if (!value) return null;
    const trimmed = value.replace(/^@+/, '').trim();
    return /^[a-zA-Z0-9_]{3,32}$/.test(trimmed) ? trimmed : null;
  };

  let lastErrCode = '';
  try {
    let peer: Api.TypeInputPeer;
    try {
      peer = await resolveStoryInputPeer(client, group);
    } catch {
      const resolved = await resolvePeerByIdForStories(client, group.peerId);
      if (!resolved) {
        return {link: null, error: 'Не удалось определить автора истории'};
      }
      peer = resolved.inputPeer;
    }

    const exported = await client.invoke(
      new Api.stories.ExportStoryLink({
        peer,
        id: storyId,
      })
    );
    if (exported?.link) {
      return {link: exported.link};
    }
  } catch (err: unknown) {
    const e = err as {errorMessage?: string; message?: string};
    lastErrCode = String(e?.errorMessage || e?.message || '');
    console.warn('[Stories] ExportStoryLink fallback:', err);
  }

  // Fallback to canonical Telegram story URL when a public username is available
  let fallbackUsername = cleanUsername(group.username);
  if (!fallbackUsername) {
    const entity = group.rawEntity;
    if (entity instanceof Api.User || entity instanceof Api.Channel) {
      fallbackUsername = cleanUsername(entity.username);
    }
  }
  if (!fallbackUsername) {
    try {
      const resolved = await resolvePeerByIdForStories(client, group.peerId);
      if (
        resolved?.rawEntity instanceof Api.User ||
        resolved?.rawEntity instanceof Api.Channel
      ) {
        fallbackUsername = cleanUsername(resolved.rawEntity.username);
      }
    } catch {
      // Ignore entity lookup failures
    }
  }

  if (fallbackUsername) {
    return {link: `https://t.me/${fallbackUsername}/s/${storyId}`};
  }

  if (/USER_PUBLIC_MISSING/i.test(lastErrCode)) {
    return {
      link: null,
      error: 'У автора нет публичного @username для ссылки на историю',
    };
  }
  if (/STORY_ID_EMPTY|STORY_ID_INVALID/i.test(lastErrCode)) {
    return {link: null, error: 'История удалена или недоступна'};
  }
  return {link: null, error: 'Ссылка на эту историю недоступна'};
}

export async function exportStoryShareLink(
  client: TelegramClient,
  group: StoryPeerGroup,
  storyId: number
): Promise<string | null> {
  const res = await exportStoryShareLinkDetailed(client, group, storyId);
  return res.link;
}

export type ForwardStoryResult =
  | {mode: 'media'}
  | {mode: 'link'; link: string};

export async function forwardStoryToChat(
  client: TelegramClient,
  group: StoryPeerGroup,
  storyId: number,
  targetChatId: string
): Promise<ForwardStoryResult> {
  let sourceInputPeer: Api.TypeInputPeer;
  try {
    sourceInputPeer = await resolveStoryInputPeer(client, group);
  } catch {
    const resolvedSource = await resolvePeerByIdForStories(client, group.peerId);
    if (!resolvedSource) {
      throw new Error('Не удалось определить автора истории');
    }
    sourceInputPeer = resolvedSource.inputPeer;
  }

  const resolvedTarget = await resolvePeerByIdForStories(client, targetChatId);
  if (!resolvedTarget) {
    throw new Error('Не удалось определить чат-получатель');
  }

  try {
    await client.invoke(
      new Api.messages.SendMedia({
        peer: resolvedTarget.inputPeer,
        media: new Api.InputMediaStory({
          peer: sourceInputPeer,
          id: storyId,
        }),
        message: '',
        randomId: randomInt64(),
      })
    );
    return {mode: 'media'};
  } catch (err: unknown) {
    const e = err as {errorMessage?: string; message?: string};
    const code = String(e?.errorMessage || e?.message || '');

    if (/CHAT_FORWARDS_RESTRICTED|STORIES_NO_FORWARDS|NOFORWARDS/i.test(code)) {
      throw new Error('Автор запретил пересылку этой истории');
    }
    if (/STORY_ID_INVALID|STORY_ID_EMPTY/i.test(code)) {
      throw new Error('История удалена или недоступна');
    }

    // Fallback: send the real exported Telegram story link
    const exported = await exportStoryShareLinkDetailed(client, group, storyId);
    if (exported.link) {
      return {mode: 'link', link: exported.link};
    }

    throw new Error(exported.error || 'Не удалось переслать историю');
  }
}

export async function sendStoryReaction(
  client: TelegramClient,
  group: StoryPeerGroup,
  storyId: number,
  emoticon: string
): Promise<boolean> {
  try {
    const peer = await resolveStoryInputPeer(client, group);
    await client.invoke(
      new Api.stories.SendReaction({
        peer,
        storyId,
        reaction: emoticon
          ? new Api.ReactionEmoji({emoticon})
          : new Api.ReactionEmpty(),
      })
    );
    return true;
  } catch (err) {
    console.warn('[Stories] SendReaction error:', err);
    return false;
  }
}

export async function sendStoryReply(
  client: TelegramClient,
  group: StoryPeerGroup,
  storyId: number,
  messageText: string
): Promise<boolean> {
  const text = messageText.trim();
  if (!text) return false;
  try {
    const peer = await resolveStoryInputPeer(client, group);
    await client.invoke(
      new Api.messages.SendMessage({
        peer,
        message: text,
        replyTo: new Api.InputReplyToStory({
          peer,
          storyId,
        }),
        randomId: randomInt64(),
      })
    );
    return true;
  } catch (err) {
    console.warn('[Stories] Reply SendMessage error:', err);
    return false;
  }
}

export function copyTextUniversal(text: string): Promise<boolean> {
  if (!text) return Promise.resolve(false);
  const fallbackExecCopy = (): boolean => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackExecCopy());
  }
  return Promise.resolve(fallbackExecCopy());
}

export function formatStoryRelativeTime(unixSec: number): string {
  if (!unixSec) return '';
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSec);
  if (diff < 60) return 'только что';
  const min = Math.floor(diff / 60);
  if (min < 60) return `${min} мин назад`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs} ч назад`;
  return new Date(unixSec * 1000).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
  });
}

export interface ProfileStoriesPageResult {
  group: StoryPeerGroup | null;
  items: StoryItemData[];
  totalCount: number;
  hasMore: boolean;
  nextOffsetId: number;
}

async function resolvePeerByIdForStories(
  client: TelegramClient,
  peerId: string
): Promise<{
  inputPeer: Api.TypeInputPeer;
  rawPeer: Api.TypePeer;
  rawEntity: Api.TypeUser | Api.TypeChat | null;
  canonicalId: string;
} | null> {
  const myId = telegramService.getMyId();
  const isSelf = peerId === 'me' || (myId && peerId === myId);
  try {
    if (isSelf) {
      const inputPeer = new Api.InputPeerSelf();
      const meEntity = await client.getMe().catch(() => null);
      const canonicalId =
        meEntity instanceof Api.User ? meEntity.id.toString() : myId || peerId;
      return {
        inputPeer,
        rawPeer: new Api.PeerUser({userId: bigInt(canonicalId)}),
        rawEntity: meEntity instanceof Api.User ? meEntity : null,
        canonicalId,
      };
    }

    let rawPeer: Api.TypePeer;
    if (peerId.startsWith('-100')) {
      rawPeer = new Api.PeerChannel({channelId: bigInt(peerId.slice(4))});
    } else if (peerId.startsWith('-')) {
      rawPeer = new Api.PeerChat({chatId: bigInt(peerId.slice(1))});
    } else {
      rawPeer = new Api.PeerUser({userId: bigInt(peerId)});
    }

    const inputPeer = await client.getInputEntity(rawPeer);
    let rawEntity: Api.TypeUser | Api.TypeChat | null = null;
    try {
      const ent = await client.getEntity(inputPeer);
      if (ent instanceof Api.User || ent instanceof Api.Channel || ent instanceof Api.Chat) {
        rawEntity = ent;
      }
    } catch {
      // non-fatal
    }
    return {inputPeer, rawPeer, rawEntity, canonicalId: peerId};
  } catch (err) {
    console.warn('[Stories] Не удалось разрешить peer для историй:', err);
    return null;
  }
}

function buildStoryGroupFromEntities(params: {
  canonicalId: string;
  rawPeer: Api.TypePeer;
  rawEntity: Api.TypeUser | Api.TypeChat | null;
  fallbackName?: string;
  stories: StoryItemData[];
  maxReadId: number;
}): StoryPeerGroup {
  const userEntity = params.rawEntity instanceof Api.User ? params.rawEntity : undefined;
  const chatEntity =
    params.rawEntity instanceof Api.Channel || params.rawEntity instanceof Api.Chat
      ? params.rawEntity
      : undefined;
  const isUser = Boolean(userEntity || params.rawPeer instanceof Api.PeerUser);
  const isChannel =
    chatEntity instanceof Api.Channel || params.rawPeer instanceof Api.PeerChannel;
  const displayName = userEntity
    ? [userEntity.firstName, userEntity.lastName].filter(Boolean).join(' ').trim() ||
      userEntity.username ||
      params.fallbackName ||
      'Пользователь'
    : chatEntity?.title?.trim() || params.fallbackName || 'Канал';
  const shortName = userEntity ? userEntity.firstName?.trim() || displayName : displayName;
  const username =
    userEntity?.username ||
    (chatEntity instanceof Api.Channel ? chatEntity.username : undefined) ||
    undefined;
  const isVerified = Boolean(
    userEntity?.verified || (chatEntity instanceof Api.Channel && chatEntity.verified)
  );
  const unreadCount = params.stories.filter((s) => s.id > params.maxReadId).length;
  const fallbackEntity = (userEntity ?? chatEntity ?? params.rawPeer) as unknown as
    | Api.TypeUser
    | Api.TypeChat;

  return {
    peerId: params.canonicalId,
    displayName,
    shortName,
    username,
    isUser,
    isChannel,
    isVerified,
    canReply: isUser && !userEntity?.bot,
    maxReadId: params.maxReadId,
    hasUnread: unreadCount > 0,
    unreadCount,
    stories: params.stories,
    rawPeer: params.rawPeer,
    rawEntity: fallbackEntity,
  };
}

export async function fetchPeerActiveStories(
  client: TelegramClient | null,
  peerId: string,
  fallbackName?: string
): Promise<StoryPeerGroup | null> {
  if (!client || !peerId) return getCachedStoryGroup(peerId);
  try {
    if (!client.connected) {
      await telegramService.ensureConnected().catch(() => {});
      if (!client.connected) return getCachedStoryGroup(peerId);
    }
    const resolved = await resolvePeerByIdForStories(client, peerId);
    if (!resolved) return getCachedStoryGroup(peerId);

    const res = await withTimeout(
      client.invoke(new Api.stories.GetPeerStories({peer: resolved.inputPeer})),
      15_000,
      'GetPeerStories'
    );

    const entityEntries: Array<{id: string; entity: unknown}> = [];
    for (const u of res.users || []) {
      if (u instanceof Api.User) {
        entityEntries.push({id: u.id.toString(), entity: u});
      }
    }
    for (const c of res.chats || []) {
      if (c instanceof Api.Channel) {
        entityEntries.push({id: `-100${c.id.toString()}`, entity: c});
      } else if (c instanceof Api.Chat) {
        entityEntries.push({id: `-${c.id.toString()}`, entity: c});
      }
    }
    if (entityEntries.length > 0) {
      telegramService.registerEntities(entityEntries);
    }

    const ps = res.stories;
    const rawStories = ps instanceof Api.PeerStories ? ps.stories || [] : [];
    const stories = rawStories
      .map(mapStoryItem)
      .filter((s): s is StoryItemData => s !== null)
      .map((s) => hydratedStoryCache.get(`${resolved.canonicalId}:${s.id}`) ?? s)
      .sort((a, b) => a.id - b.id);

    if (stories.length === 0) {
      lastStoryGroups = lastStoryGroups.filter((g) => g.peerId !== resolved.canonicalId);
      return null;
    }

    const matchedUser = (res.users || []).find(
      (u): u is Api.User =>
        u instanceof Api.User && u.id.toString() === resolved.canonicalId
    );
    const matchedChat = (res.chats || []).find((c): c is Api.Channel | Api.Chat => {
      if (c instanceof Api.Channel) return `-100${c.id.toString()}` === resolved.canonicalId;
      if (c instanceof Api.Chat) return `-${c.id.toString()}` === resolved.canonicalId;
      return false;
    });

    const maxReadId = ps instanceof Api.PeerStories ? Number(ps.maxReadId || 0) : 0;
    const group = buildStoryGroupFromEntities({
      canonicalId: resolved.canonicalId,
      rawPeer: ps instanceof Api.PeerStories ? ps.peer : resolved.rawPeer,
      rawEntity: matchedUser ?? matchedChat ?? resolved.rawEntity,
      fallbackName,
      stories,
      maxReadId,
    });

    const existingIdx = lastStoryGroups.findIndex((g) => g.peerId === group.peerId);
    if (existingIdx >= 0) {
      lastStoryGroups = lastStoryGroups.map((g, i) => (i === existingIdx ? group : g));
    } else {
      lastStoryGroups = [group, ...lastStoryGroups];
    }
    return group;
  } catch {
    return getCachedStoryGroup(peerId);
  }
}

async function fetchStoriesCollection(
  client: TelegramClient | null,
  peerId: string,
  mode: 'pinned' | 'archive',
  opts?: {offsetId?: number; limit?: number; fallbackName?: string}
): Promise<ProfileStoriesPageResult> {
  const empty: ProfileStoriesPageResult = {
    group: null,
    items: [],
    totalCount: 0,
    hasMore: false,
    nextOffsetId: 0,
  };
  if (!client || !peerId) return empty;
  try {
    if (!client.connected) {
      await telegramService.ensureConnected().catch(() => {});
      if (!client.connected) return empty;
    }
    const resolved = await resolvePeerByIdForStories(client, peerId);
    if (!resolved) return empty;

    const offsetId = opts?.offsetId ?? 0;
    const limit = opts?.limit ?? 30;
    const res = await withTimeout(
      client.invoke(
        mode === 'archive'
          ? new Api.stories.GetStoriesArchive({
              peer: resolved.inputPeer,
              offsetId,
              limit,
            })
          : new Api.stories.GetPinnedStories({
              peer: resolved.inputPeer,
              offsetId,
              limit,
            })
      ),
      18_000,
      mode === 'archive' ? 'GetStoriesArchive' : 'GetPinnedStories'
    );

    const items = (res.stories || [])
      .map(mapStoryItem)
      .filter((s): s is StoryItemData => s !== null);

    // Cache full items so viewer opens them instantaneously
    for (const item of items) {
      if (!item.isSkipped && item.rawMedia) {
        hydratedStoryCache.set(`${resolved.canonicalId}:${item.id}`, item);
      }
    }

    const totalCount =
      typeof res.count === 'number' ? Math.max(res.count, items.length) : items.length;
    const lastId = items.length > 0 ? items[items.length - 1].id : 0;
    const hasMore = items.length >= limit && lastId > 0;
    const maxReadId =
      items.length > 0 ? Math.max(...items.map((s) => s.id)) : 0;

    const matchedUser = (res.users || []).find(
      (u): u is Api.User =>
        u instanceof Api.User && u.id.toString() === resolved.canonicalId
    );
    const matchedChat = (res.chats || []).find((c): c is Api.Channel | Api.Chat => {
      if (c instanceof Api.Channel) return `-100${c.id.toString()}` === resolved.canonicalId;
      if (c instanceof Api.Chat) return `-${c.id.toString()}` === resolved.canonicalId;
      return false;
    });

    const group =
      items.length > 0
        ? buildStoryGroupFromEntities({
            canonicalId: resolved.canonicalId,
            rawPeer: resolved.rawPeer,
            rawEntity: matchedUser ?? matchedChat ?? resolved.rawEntity,
            fallbackName: opts?.fallbackName,
            stories: items,
            maxReadId,
          })
        : null;

    return {
      group,
      items,
      totalCount,
      hasMore,
      nextOffsetId: lastId,
    };
  } catch (err) {
    console.warn(`[Stories] Ошибка загрузки (${mode}):`, err);
    return empty;
  }
}

export function fetchPinnedProfileStories(
  client: TelegramClient | null,
  peerId: string,
  opts?: {offsetId?: number; limit?: number; fallbackName?: string}
): Promise<ProfileStoriesPageResult> {
  return fetchStoriesCollection(client, peerId, 'pinned', opts);
}

export function fetchArchivedStories(
  client: TelegramClient | null,
  peerId: string,
  opts?: {offsetId?: number; limit?: number; fallbackName?: string}
): Promise<ProfileStoriesPageResult> {
  return fetchStoriesCollection(client, peerId, 'archive', opts);
}

export async function downloadStoryThumbUrl(
  client: TelegramClient,
  group: StoryPeerGroup,
  story: StoryItemData
): Promise<string | null> {
  const key = `${group.peerId}:${story.id}`;
  const cachedThumb = storyThumbCache.get(key);
  if (cachedThumb) return cachedThumb;
  const cachedFull = storyMediaCache.get(key);
  if (cachedFull && !cachedFull.isVideo) return cachedFull.url;

  const existing = inFlightStoryThumbs.get(key);
  if (existing) return existing;

  const promise = enqueueWsDownload(async (): Promise<string | null> => {
    try {
      if (!client.connected) {
        await telegramService.ensureConnected().catch(() => {});
        if (!client.connected) return null;
      }
      const fullStory = await hydrateStoryItem(client, group, story);
      const rawMedia = fullStory.rawMedia;
      if (!rawMedia) return null;

      let downloadTarget: unknown = rawMedia;
      let thumbSpec: Api.TypePhotoSize | undefined;
      if (rawMedia instanceof Api.MessageMediaPhoto && rawMedia.photo instanceof Api.Photo) {
        const sizes = rawMedia.photo.sizes || [];
        const preferred =
          sizes.find((s): s is Api.PhotoSize => s instanceof Api.PhotoSize && s.type === 'm' && Number(s.size || 0) > 0) ??
          sizes.find((s): s is Api.PhotoSize => s instanceof Api.PhotoSize && s.type === 'x' && Number(s.size || 0) > 0) ??
          sizes.find((s): s is Api.PhotoSize => s instanceof Api.PhotoSize && s.type === 's' && Number(s.size || 0) > 0) ??
          sizes.find((s): s is Api.PhotoSize => s instanceof Api.PhotoSize && Number(s.size || 0) > 0);
        if (preferred) thumbSpec = preferred;
      } else if (rawMedia instanceof Api.MessageMediaDocument) {
        // Prefer videoCover photo when available for crisp video story posters
        if (rawMedia.videoCover instanceof Api.Photo) {
          const sizes = rawMedia.videoCover.sizes || [];
          const preferred =
            sizes.find((s): s is Api.PhotoSize => s instanceof Api.PhotoSize && s.type === 'x' && Number(s.size || 0) > 0) ??
            sizes.find((s): s is Api.PhotoSize => s instanceof Api.PhotoSize && s.type === 'm' && Number(s.size || 0) > 0) ??
            sizes.find((s): s is Api.PhotoSize => s instanceof Api.PhotoSize && Number(s.size || 0) > 0) ??
            sizes.find((s): s is Api.PhotoSizeProgressive => s instanceof Api.PhotoSizeProgressive);
          if (preferred) {
            downloadTarget = rawMedia.videoCover;
            thumbSpec = preferred;
          }
        }
        if (downloadTarget === rawMedia && rawMedia.document instanceof Api.Document) {
          const thumbs = rawMedia.document.thumbs || [];
          if (thumbs.length === 0) return null;
          const preferred =
            thumbs.find((t): t is Api.PhotoSize => t instanceof Api.PhotoSize && t.type === 'm' && Number(t.size || 0) > 0) ??
            thumbs.find((t): t is Api.PhotoSize => t instanceof Api.PhotoSize && t.type === 'x' && Number(t.size || 0) > 0) ??
            thumbs.find((t): t is Api.PhotoSize => t instanceof Api.PhotoSize && t.type === 's' && Number(t.size || 0) > 0) ??
            thumbs.find((t): t is Api.PhotoSize => t instanceof Api.PhotoSize && Number(t.size || 0) > 0) ??
            thumbs.find((t): t is Api.PhotoStrippedSize => t instanceof Api.PhotoStrippedSize);
          if (!preferred) return null;
          thumbSpec = preferred;
        }
      }

      const raw = await withTimeout(
        client.downloadMedia(
          downloadTarget as never,
          thumbSpec !== undefined ? {thumb: thumbSpec} : {}
        ),
        18_000,
        'storyThumb'
      );
      if (!raw) return null;
      const bytes =
        raw instanceof Uint8Array
          ? raw
          : typeof raw === 'string'
            ? new TextEncoder().encode(raw)
            : null;
      if (!bytes || bytes.byteLength === 0) return null;

      const blob = new Blob([bytes as BlobPart], {type: 'image/jpeg'});
      const url = URL.createObjectURL(blob);
      storyThumbCache.set(key, url);
      return url;
    } catch {
      return null;
    }
  }, 'normal', 45_000)
    .catch(() => null)
    .finally(() => {
      if (inFlightStoryThumbs.get(key) === promise) {
        inFlightStoryThumbs.delete(key);
      }
    });

  inFlightStoryThumbs.set(key, promise);
  return promise;
}

export function subscribePeerStoryUpdates(
  client: TelegramClient | null,
  peerId: string,
  onChange: () => void
): () => void {
  if (!client || !peerId) return () => {};
  const myId = telegramService.getMyId();
  const targetId = peerId === 'me' && myId ? myId : peerId;

  const handler = (update: unknown) => {
    try {
      if (!(update instanceof Api.UpdateStory)) return;
      const updPeerId = peerToId(update.peer);
      if (updPeerId === targetId) {
        onChange();
      }
    } catch {
      // ignore malformed story update
    }
  };

  try {
    const evt = new Raw({types: [Api.UpdateStory]});
    client.addEventHandler(
      handler as Parameters<TelegramClient['addEventHandler']>[0],
      evt as Parameters<TelegramClient['addEventHandler']>[1]
    );
    return () => {
      try {
        client.removeEventHandler(
          handler as Parameters<TelegramClient['removeEventHandler']>[0],
          evt as Parameters<TelegramClient['removeEventHandler']>[1]
        );
      } catch {
        // ignore
      }
    };
  } catch {
    return () => {};
  }
}

export function isStoryReplyUnavailable(peerId: string, storyId: number): boolean {
  const myId = telegramService.getMyId();
  const cleanId = peerId === 'me' && myId ? myId : peerId;
  return unavailableStoryReplySet.has(`${cleanId}:${storyId}`);
}

export function getCachedStoryReplyThumb(peerId: string, storyId: number): string | null {
  const myId = telegramService.getMyId();
  const cleanId = peerId === 'me' && myId ? myId : peerId;
  return getCachedStoryThumb(cleanId, storyId);
}

export async function fetchStoryById(
  client: TelegramClient | null,
  peerId: string,
  storyId: number,
  fallbackName?: string
): Promise<{group: StoryPeerGroup; storyIndex: number; isActive: boolean} | null> {
  if (!peerId || !storyId) return null;
  const myId = telegramService.getMyId();
  const cleanId = peerId === 'me' && myId ? myId : peerId;
  const key = `${cleanId}:${storyId}`;

  // Fast path: story is currently active in lastStoryGroups
  const activeGroup = lastStoryGroups.find((g) => g.peerId === cleanId);
  if (activeGroup) {
    const idx = activeGroup.stories.findIndex((s) => s.id === storyId);
    if (idx >= 0) {
      unavailableStoryReplySet.delete(key);
      return {group: activeGroup, storyIndex: idx, isActive: true};
    }
  }

  if (!client) return null;

  const existing = inFlightStoryGroupById.get(key);
  if (existing) return existing;

  const promise = (async (): Promise<{
    group: StoryPeerGroup;
    storyIndex: number;
    isActive: boolean;
  } | null> => {
    try {
      if (!client.connected) {
        await telegramService.ensureConnected().catch(() => {});
        if (!client.connected) return null;
      }
      const resolved = await resolvePeerByIdForStories(client, cleanId);
      if (!resolved) return null;

      const res = await withTimeout(
        client.invoke(
          new Api.stories.GetStoriesByID({
            peer: resolved.inputPeer,
            id: [storyId],
          })
        ),
        15_000,
        'GetStoriesByIDReply'
      );

      const entityEntries: Array<{id: string; entity: unknown}> = [];
      let entityFromRes: Api.TypeUser | Api.TypeChat | null = resolved.rawEntity;
      for (const u of res.users || []) {
        if (u instanceof Api.User) {
          const id = u.id.toString();
          entityEntries.push({id, entity: u});
          if (id === resolved.canonicalId) entityFromRes = u;
        }
      }
      for (const c of res.chats || []) {
        if (c instanceof Api.Channel) {
          const id = `-100${c.id.toString()}`;
          entityEntries.push({id, entity: c});
          if (id === resolved.canonicalId) entityFromRes = c;
        } else if (c instanceof Api.Chat) {
          const id = `-${c.id.toString()}`;
          entityEntries.push({id, entity: c});
          if (id === resolved.canonicalId) entityFromRes = c;
        }
      }
      if (entityEntries.length > 0) {
        telegramService.registerEntities(entityEntries);
      }

      const found = res.stories?.find(
        (s): s is Api.StoryItem => s instanceof Api.StoryItem && Number(s.id) === storyId
      );
      if (!found) {
        unavailableStoryReplySet.add(key);
        return null;
      }

      const mapped = mapStoryItem(found);
      if (!mapped) {
        unavailableStoryReplySet.add(key);
        return null;
      }

      unavailableStoryReplySet.delete(key);
      hydratedStoryCache.set(key, mapped);
      const group = buildStoryGroupFromEntities({
        canonicalId: resolved.canonicalId,
        rawPeer: resolved.rawPeer,
        rawEntity: entityFromRes,
        fallbackName,
        stories: [mapped],
        maxReadId: mapped.id,
      });
      return {group, storyIndex: 0, isActive: false};
    } catch (err) {
      console.warn('[Stories] Не удалось загрузить историю для ответа:', err);
      return null;
    }
  })().finally(() => {
    inFlightStoryGroupById.delete(key);
  });

  inFlightStoryGroupById.set(key, promise);
  return promise;
}

export async function fetchStoryReplyThumb(
  client: TelegramClient | null,
  peerId: string,
  storyId: number,
  fallbackName?: string
): Promise<{url: string | null; unavailable: boolean}> {
  const myId = telegramService.getMyId();
  const cleanId = peerId === 'me' && myId ? myId : peerId;
  const cached = getCachedStoryThumb(cleanId, storyId);
  if (cached) return {url: cached, unavailable: false};

  if (unavailableStoryReplySet.has(`${cleanId}:${storyId}`)) {
    return {url: null, unavailable: true};
  }
  if (!client) return {url: null, unavailable: false};

  const fetched = await fetchStoryById(client, cleanId, storyId, fallbackName);
  if (!fetched) {
    return {
      url: null,
      unavailable: unavailableStoryReplySet.has(`${cleanId}:${storyId}`),
    };
  }
  const story = fetched.group.stories[fetched.storyIndex];
  if (!story) return {url: null, unavailable: true};

  const url = await downloadStoryThumbUrl(client, fetched.group, story);
  return {url, unavailable: false};
}

function generateStoryRandomId(): bigInt.BigInteger {
  const arr = new Uint32Array(2);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(arr);
  } else {
    arr[0] = Math.floor(Math.random() * 0xffffffff);
    arr[1] = Math.floor(Math.random() * 0xffffffff);
  }
  const high = arr[0] & 0x7fffffff;
  return bigInt(high).shiftLeft(32).or(bigInt(arr[1]));
}

function extractVideoMetaAndThumb(file: File): Promise<{
  duration: number;
  width: number;
  height: number;
  thumbBuffer: Buffer | null;
}> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || typeof URL === 'undefined') {
      resolve({duration: 5, width: 720, height: 1280, thumbBuffer: null});
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    let settled = false;

    const finish = (result: {
      duration: number;
      width: number;
      height: number;
      thumbBuffer: Buffer | null;
    }) => {
      if (settled) return;
      settled = true;
      try {
        video.removeAttribute('src');
        video.load();
      } catch {
        // ignore
      }
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
      resolve(result);
    };

    const timer = window.setTimeout(() => {
      finish({duration: 5, width: 720, height: 1280, thumbBuffer: null});
    }, 6_000);

    const captureFrame = () => {
      const duration =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.min(60, Math.max(1, Math.round(video.duration)))
          : 5;
      const width = video.videoWidth > 0 ? Math.round(video.videoWidth) : 720;
      const height = video.videoHeight > 0 ? Math.round(video.videoHeight) : 1280;
      try {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 320 / Math.max(width, height));
        canvas.width = Math.max(64, Math.round(width * scale));
        canvas.height = Math.max(64, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          window.clearTimeout(timer);
          finish({duration, width, height, thumbBuffer: null});
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            window.clearTimeout(timer);
            if (!blob) {
              finish({duration, width, height, thumbBuffer: null});
              return;
            }
            void blob.arrayBuffer().then(
              (ab) => finish({duration, width, height, thumbBuffer: Buffer.from(ab)}),
              () => finish({duration, width, height, thumbBuffer: null})
            );
          },
          'image/jpeg',
          0.78
        );
      } catch {
        window.clearTimeout(timer);
        finish({duration, width, height, thumbBuffer: null});
      }
    };

    video.onloadeddata = () => {
      try {
        if (video.duration > 0.4) {
          video.currentTime = Math.min(0.25, video.duration / 4);
          video.onseeked = captureFrame;
          return;
        }
      } catch {
        // capture immediately
      }
      captureFrame();
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      finish({duration: 5, width: 720, height: 1280, thumbBuffer: null});
    };
    video.src = objectUrl;
  });
}

function mapStoryUploadError(err: unknown): string {
  const raw =
    (err as {errorMessage?: string; message?: string})?.errorMessage ||
    (err as {message?: string})?.message ||
    String(err || '');
  const upper = raw.toUpperCase();
  if (upper.includes('PREMIUM_ACCOUNT_REQUIRED')) {
    return 'Публикация историй пока доступна только с Telegram Premium';
  }
  if (upper.includes('STORIES_TOO_MUCH')) {
    return 'Достигнут лимит активных историй';
  }
  if (upper.includes('STORY_SEND_FLOOD')) {
    return 'Лимит публикации историй временно исчерпан';
  }
  if (upper.includes('VIDEO_DURATION_INVALID')) {
    return 'Видео слишком длинное (максимум 60 секунд)';
  }
  if (upper.includes('MEDIA_CAPTION_TOO_LONG')) {
    return 'Описание истории слишком длинное';
  }
  if (upper.includes('PHOTO_INVALID_DIMENSIONS') || upper.includes('IMAGE_PROCESS_FAILED')) {
    return 'Неподдерживаемый размер или формат фото';
  }
  if (upper.includes('MEDIA_FILE_INVALID') || upper.includes('MEDIA_TYPE_INVALID')) {
    return 'Неподдерживаемый формат файла';
  }
  return 'Не удалось опубликовать историю';
}

export type StoryPrivacyMode = 'everyone' | 'contacts' | 'closeFriends' | 'nobody';

export interface StoryMediaAreaInput {
  type: 'url' | 'geo';
  url?: string;
  lat?: number;
  lng?: number;
  address?: string;
}

export interface PublishStoryOptions {
  file: File;
  caption?: string;
  pinned?: boolean;
  noforwards?: boolean;
  periodSeconds?: number;
  privacy?: StoryPrivacyMode;
  mediaAreas?: StoryMediaAreaInput[];
  onProgress?: (percent: number) => void;
}

export async function publishProfileStory(
  client: TelegramClient,
  options: PublishStoryOptions
): Promise<void> {
  const {
    file,
    caption = '',
    pinned = true,
    noforwards = false,
    periodSeconds = 86400,
    privacy = 'everyone',
    mediaAreas = [],
    onProgress,
  } = options;
  const isVideo = file.type.startsWith('video/');
  const isImage = file.type.startsWith('image/');
  if (!isVideo && !isImage) {
    throw new Error('Выберите фото или видео');
  }

  onProgress?.(4);
  const rawBuf = Buffer.from(await file.arrayBuffer());
  if (rawBuf.length === 0) {
    throw new Error('Файл пустой');
  }

  const safeName =
    file.name && file.name.trim().length > 0
      ? file.name.replace(/[^\w.\-]/g, '_')
      : isVideo
        ? 'story.mp4'
        : 'story.jpg';

  const customFile = new CustomFile(safeName, rawBuf.length, '', rawBuf);
  const uploadedFile = await client.uploadFile({
    file: customFile,
    workers: 1,
    onProgress: (ratio: number) => {
      const clamped = Math.max(0, Math.min(1, Number(ratio) || 0));
      onProgress?.(Math.round(8 + clamped * 80));
    },
  });

  let media: Api.TypeInputMedia;
  if (isVideo) {
    const meta = await extractVideoMetaAndThumb(file);
    let uploadedThumb: Api.InputFile | Api.InputFileBig | undefined;
    if (meta.thumbBuffer && meta.thumbBuffer.length > 0) {
      try {
        uploadedThumb = await client.uploadFile({
          file: new CustomFile('story_thumb.jpg', meta.thumbBuffer.length, '', meta.thumbBuffer),
          workers: 1,
        });
      } catch {
        // thumb is optional
      }
    }
    media = new Api.InputMediaUploadedDocument({
      file: uploadedFile,
      thumb: uploadedThumb,
      mimeType: file.type || 'video/mp4',
      attributes: [
        new Api.DocumentAttributeVideo({
          roundMessage: false,
          duration: meta.duration,
          w: meta.width,
          h: meta.height,
          supportsStreaming: true,
        }),
        new Api.DocumentAttributeFilename({fileName: safeName}),
      ],
      forceFile: false,
    });
  } else {
    media = new Api.InputMediaUploadedPhoto({
      file: uploadedFile,
    });
  }

  const privacyRules: Api.TypeInputPrivacyRule[] =
    privacy === 'contacts'
      ? [new Api.InputPrivacyValueAllowContacts()]
      : privacy === 'closeFriends'
        ? [new Api.InputPrivacyValueAllowCloseFriends()]
        : privacy === 'nobody'
          ? [new Api.InputPrivacyValueDisallowAll()]
          : [new Api.InputPrivacyValueAllowAll()];

  const builtAreas: Api.TypeMediaArea[] = [];
  for (let i = 0; i < mediaAreas.length; i++) {
    const area = mediaAreas[i];
    const coords = new Api.MediaAreaCoordinates({
      x: 50,
      y: 72 - i * 14,
      w: 58,
      h: 9,
      rotation: 0,
    });
    if (area.type === 'url' && area.url && /^https?:\/\//i.test(area.url.trim())) {
      builtAreas.push(
        new Api.MediaAreaUrl({
          coordinates: coords,
          url: area.url.trim(),
        })
      );
    } else if (
      area.type === 'geo' &&
      typeof area.lat === 'number' &&
      typeof area.lng === 'number'
    ) {
      builtAreas.push(
        new Api.MediaAreaGeoPoint({
          coordinates: coords,
          geo: new Api.GeoPoint({
            lat: area.lat,
            long: area.lng,
            accessHash: bigInt(0),
          }),
        })
      );
    }
  }

  onProgress?.(94);
  try {
    await client.invoke(
      new Api.stories.SendStory({
        peer: new Api.InputPeerSelf(),
        media,
        caption: caption.trim() || undefined,
        pinned,
        noforwards: Boolean(noforwards),
        period: periodSeconds,
        randomId: generateStoryRandomId(),
        privacyRules,
        ...(builtAreas.length > 0 ? {mediaAreas: builtAreas} : {}),
      })
    );
    onProgress?.(100);
  } catch (err) {
    throw new Error(mapStoryUploadError(err));
  }
}

export async function activateStoriesStealthMode(
  client: TelegramClient,
  options: {past?: boolean; future?: boolean} = {past: true, future: true}
): Promise<void> {
  await client.invoke(
    new Api.stories.ActivateStealthMode({
      past: options.past !== false,
      future: options.future !== false,
    })
  );
}

export interface StoryViewerEntry {
  userId: string;
  name: string;
  username?: string;
  date: number;
  reaction?: string;
  isForward?: boolean;
  isRepost?: boolean;
  blocked?: boolean;
}

export async function fetchStoryViewsList(
  client: TelegramClient,
  storyId: number,
  options: {
    justContacts?: boolean;
    reactionsFirst?: boolean;
    forwardsFirst?: boolean;
    q?: string;
    limit?: number;
  } = {}
): Promise<{count: number; reactionsCount: number; viewers: StoryViewerEntry[]}> {
  const res = await client.invoke(
    new Api.stories.GetStoryViewsList({
      peer: new Api.InputPeerSelf(),
      id: storyId,
      justContacts: Boolean(options.justContacts),
      reactionsFirst: Boolean(options.reactionsFirst),
      forwardsFirst: Boolean(options.forwardsFirst),
      q: options.q?.trim() || undefined,
      offset: '',
      limit: options.limit ?? 50,
    })
  );

  const usersById = new Map<string, Api.User>();
  for (const u of res.users ?? []) {
    if (u instanceof Api.User) {
      usersById.set(u.id.toString(), u);
    }
  }

  const viewers: StoryViewerEntry[] = [];
  for (const v of res.views ?? []) {
    let uid = '';
    let date = 0;
    let reaction: string | undefined;
    let isForward = false;
    let isRepost = false;
    let blocked = false;
    if (v instanceof Api.StoryView) {
      uid = v.userId.toString();
      date = v.date;
      blocked = Boolean(v.blocked);
      if (v.reaction instanceof Api.ReactionEmoji) {
        reaction = v.reaction.emoticon;
      }
    } else if (v instanceof Api.StoryViewPublicForward) {
      isForward = true;
      date = (v.message as Api.Message)?.date ?? 0;
      uid = `fwd-${date}-${viewers.length}`;
    } else if (v instanceof Api.StoryViewPublicRepost) {
      isRepost = true;
      uid = peerToId(v.peerId) ?? '';
    }
    if (!uid) continue;
    const user = usersById.get(uid);
    const fullName = user
      ? [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
        user.username ||
        `ID ${uid}`
      : isForward
        ? 'Пересылка в канал/чат'
        : isRepost
          ? 'Репост истории'
          : `ID ${uid}`;
    viewers.push({
      userId: uid,
      name: fullName,
      username: user?.username,
      date,
      reaction,
      isForward,
      isRepost,
      blocked,
    });
  }

  return {
    count: res.count ?? viewers.length,
    reactionsCount: res.reactionsCount ?? 0,
    viewers,
  };
}

export async function updateCloseFriendsList(
  client: TelegramClient,
  userIds: string[]
): Promise<void> {
  const ids = userIds
    .map((id) => id.trim())
    .filter((id) => /^\d+$/.test(id))
    .map((id) => bigInt(id));
  await client.invoke(new Api.contacts.EditCloseFriends({id: ids}));
}


