import {Buffer} from 'buffer';
import bigInt, {type BigInteger} from 'big-integer';
import {Api, TelegramClient} from 'teleproto';
import type {BinaryReader} from 'teleproto/extensions/BinaryReader';
import type {ChatMessage} from '../types/telegram';
import type {MusicPlaylistItem} from './audioPlayer';

export interface SyncedProfileTrack {
  id: string;
  title: string;
  performer: string;
  duration: number;
  document: Api.Document;
  inputDocument: Api.InputDocument;
}

export interface ProfileTrackItem {
  id: string;
  msgId?: number;
  sourceChatId?: string;
  title: string;
  performer: string;
  duration: number;
  mimeType?: string;
  fileName?: string;
  size?: number;
  document?: Api.Document;
  inputDoc?: Api.InputDocument;
  inputDocument?: Api.InputDocument;
  message?: ChatMessage;
}

// MTProto Layer 213 constructors (synchronized with official Telegram clients)
const CTOR_USERS_GET_SAVED_MUSIC = 0x788d7fe3; // users.getSavedMusic#788d7fe3 id:InputUser offset:int limit:int hash:long = users.SavedMusic;
const CTOR_USERS_SAVED_MUSIC = 0x34a2f297; // users.savedMusic#34a2f297 count:int documents:Vector<Document> = users.SavedMusic;
const CTOR_USERS_SAVED_MUSIC_NOT_MODIFIED = 0xe3878aa4; // users.savedMusicNotModified#e3878aa4 count:int = users.SavedMusic;
const CTOR_ACCOUNT_SAVE_MUSIC = 0xb26732a9; // account.saveMusic#b26732a9 flags:# unsave:flags.0?true id:InputDocument after_id:flags.1?InputDocument = Bool;
const CTOR_VECTOR = 0x1cb5c415;

const SUBCLASS_USERS_SAVED_MUSIC = 0xf813ae37;
const SUBCLASS_BOOL = 0xf5b399ac;

function writeUInt32LE(value: number): Buffer {
  const buf = Buffer.alloc(4);
  buf.writeUInt32LE(value >>> 0, 0);
  return buf;
}

function writeInt32LE(value: number): Buffer {
  const buf = Buffer.alloc(4);
  buf.writeInt32LE(value | 0, 0);
  return buf;
}

function writeInt64LE(value: number | bigint | BigInteger): Buffer {
  const bi = bigInt(value.toString());
  const buf = Buffer.alloc(8);
  let unsigned = bi.isNegative() ? bi.add(bigInt(1).shiftLeft(64)) : bi;
  const mask = bigInt(0xff);
  for (let i = 0; i < 8; i++) {
    buf[i] = unsigned.and(mask).toJSNumber();
    unsigned = unsigned.shiftRight(8);
  }
  return buf;
}

function readErrorMessage(err: unknown): string {
  const e = err as {errorMessage?: string; message?: string};
  const raw = String(e?.errorMessage || e?.message || 'Ошибка Telegram API');
  if (raw.includes('FILE_REFERENCE_EXPIRED') || raw.includes('FILE_REFERENCE_INVALID')) {
    return 'Ссылка на файл устарела — обновите чат и попробуйте снова';
  }
  if (raw.includes('MUSIC_NOT_FOUND') || raw.includes('DOCUMENT_INVALID')) {
    return 'Аудиофайл не найден на сервере Telegram';
  }
  if (raw.includes('MUSIC_LIMIT_EXCEEDED') || raw.includes('SAVED_MUSIC_LIMIT')) {
    return 'Достигнут лимит треков в профиле Telegram';
  }
  if (raw.includes('AUDIO_INVALID') || raw.includes('MEDIA_INVALID')) {
    return 'Этот файл не поддерживается как музыка профиля';
  }
  return raw;
}

class UsersGetSavedMusicRequest {
  public readonly CONSTRUCTOR_ID = CTOR_USERS_GET_SAVED_MUSIC;
  public readonly SUBCLASS_OF_ID = SUBCLASS_USERS_SAVED_MUSIC;
  public readonly className = 'users.GetSavedMusic';
  public readonly classType = 'request';

  public id: Api.TypeInputUser;
  public offset: number;
  public limit: number;
  public hash: BigInteger;

  constructor(args: {
    id: Api.TypeInputUser;
    offset?: number;
    limit?: number;
    hash?: number | bigint | BigInteger;
  }) {
    this.id = args.id;
    this.offset = args.offset ?? 0;
    this.limit = args.limit ?? 50;
    this.hash = bigInt((args.hash ?? 0).toString());
  }

  public async resolve(): Promise<void> {
    // id is already a resolved Api.TypeInputUser
  }

  public getBytes(): Buffer {
    return Buffer.concat([
      writeUInt32LE(this.CONSTRUCTOR_ID),
      Buffer.from(this.id.getBytes()),
      writeInt32LE(this.offset),
      writeInt32LE(this.limit),
      writeInt64LE(this.hash),
    ]);
  }

  public readResult(reader: BinaryReader): {
    count: number;
    documents: Api.Document[];
    notModified?: boolean;
  } {
    const ctor = reader.readInt(false);
    if (ctor === CTOR_USERS_SAVED_MUSIC_NOT_MODIFIED) {
      const count = reader.readInt();
      return {count, documents: [], notModified: true};
    }
    if (ctor !== CTOR_USERS_SAVED_MUSIC) {
      throw new Error(`Unexpected SavedMusic constructor: 0x${ctor.toString(16)}`);
    }
    const count = reader.readInt();
    const vectorCtor = reader.readInt(false);
    if (vectorCtor !== CTOR_VECTOR) {
      throw new Error(`Unexpected Vector constructor: 0x${vectorCtor.toString(16)}`);
    }
    const len = reader.readInt();
    const documents: Api.Document[] = [];
    for (let i = 0; i < len; i++) {
      const obj = reader.tgReadObject();
      if (obj instanceof Api.Document) {
        documents.push(obj);
      }
    }
    return {count, documents};
  }
}

class AccountSaveMusicRequest {
  public readonly CONSTRUCTOR_ID = CTOR_ACCOUNT_SAVE_MUSIC;
  public readonly SUBCLASS_OF_ID = SUBCLASS_BOOL;
  public readonly className = 'account.SaveMusic';
  public readonly classType = 'request';

  public id: Api.InputDocument;
  public unsave: boolean;
  public afterId?: Api.InputDocument;

  constructor(args: {
    id: Api.InputDocument;
    unsave?: boolean;
    afterId?: Api.InputDocument;
  }) {
    this.id = args.id;
    this.unsave = Boolean(args.unsave);
    this.afterId = args.afterId;
  }

  public async resolve(): Promise<void> {
    // id and afterId are already resolved Api.InputDocument instances
  }

  public getBytes(): Buffer {
    let flags = 0;
    if (this.unsave) flags |= 1;
    if (this.afterId) flags |= 2;

    const chunks: Buffer[] = [
      writeUInt32LE(this.CONSTRUCTOR_ID),
      writeInt32LE(flags),
      Buffer.from(this.id.getBytes()),
    ];
    if (this.afterId) {
      chunks.push(Buffer.from(this.afterId.getBytes()));
    }
    return Buffer.concat(chunks);
  }

  public readResult(reader: BinaryReader): boolean {
    return reader.tgReadBool();
  }
}

// Pure in-memory session cache (NO localStorage — 100% Telegram server truth)
const savedIdsByUser = new Map<string, Set<string>>();
const tracksByUser = new Map<string, ProfileTrackItem[]>();
const listeners = new Map<string, Set<() => void>>();

function notifyListeners(userId: string): void {
  const set = listeners.get(userId);
  if (!set) return;
  for (const fn of set) {
    fn();
  }
}

function setMemoryTracks(userId: string, tracks: ProfileTrackItem[]): void {
  if (!userId) return;
  tracksByUser.set(userId, tracks);
  savedIdsByUser.set(userId, new Set(tracks.map((t) => t.id)));
  notifyListeners(userId);
}

export function subscribeProfileMusic(userId: string, listener: () => void): () => void {
  if (!userId) return () => {};
  let set = listeners.get(userId);
  if (!set) {
    set = new Set();
    listeners.set(userId, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) {
      listeners.delete(userId);
    }
  };
}

const visibleProfileMusicOwners = new Map<string, number>();
const visibleOwnersListeners = new Set<() => void>();

function notifyVisibleOwners(): void {
  for (const fn of visibleOwnersListeners) {
    fn();
  }
}

export function registerVisibleProfileMusic(userId: string): () => void {
  if (!userId) return () => {};
  visibleProfileMusicOwners.set(userId, (visibleProfileMusicOwners.get(userId) ?? 0) + 1);
  notifyVisibleOwners();
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    const prev = visibleProfileMusicOwners.get(userId) ?? 0;
    if (prev <= 1) {
      visibleProfileMusicOwners.delete(userId);
    } else {
      visibleProfileMusicOwners.set(userId, prev - 1);
    }
    notifyVisibleOwners();
  };
}

export function isProfileMusicOwnerVisible(userId: string | null | undefined): boolean {
  if (!userId) return false;
  return (visibleProfileMusicOwners.get(userId) ?? 0) > 0;
}

export function subscribeVisibleProfileMusic(listener: () => void): () => void {
  visibleOwnersListeners.add(listener);
  return () => {
    visibleOwnersListeners.delete(listener);
  };
}

export function isTrackInProfile(userId: string, trackId: string): boolean {
  if (!userId || !trackId) return false;
  return savedIdsByUser.get(userId)?.has(trackId) ?? false;
}

export function hasCachedProfileTracks(userId: string): boolean {
  if (!userId) return false;
  return tracksByUser.has(userId);
}

export function getCachedProfileTracks(userId: string): ProfileTrackItem[] {
  if (!userId) return [];
  return tracksByUser.get(userId) ?? [];
}

export function mapDocToProfileTrack(
  doc: Api.Document,
  fallback?: Partial<ProfileTrackItem>
): ProfileTrackItem {
  const audioAttr = doc.attributes.find(
    (a): a is Api.DocumentAttributeAudio => a instanceof Api.DocumentAttributeAudio
  );
  const fileNameAttr = doc.attributes.find(
    (a): a is Api.DocumentAttributeFilename => a instanceof Api.DocumentAttributeFilename
  );
  const fileName = fileNameAttr?.fileName || fallback?.fileName;
  const fallbackTitle = fileName ? fileName.replace(/\.[^/.]+$/, '') : 'Без названия';
  const rawSize =
    typeof doc.size === 'object' && doc.size !== null && 'toJSNumber' in doc.size
      ? (doc.size as {toJSNumber: () => number}).toJSNumber()
      : Number(doc.size ?? fallback?.size ?? 0);

  const inputDoc = new Api.InputDocument({
    id: doc.id,
    accessHash: doc.accessHash,
    fileReference: doc.fileReference,
  });

  return {
    id: doc.id.toString(),
    msgId: fallback?.msgId,
    sourceChatId: fallback?.sourceChatId,
    title: audioAttr?.title || fallback?.title || fallbackTitle,
    performer: audioAttr?.performer || fallback?.performer || 'Неизвестный исполнитель',
    duration: audioAttr?.duration || fallback?.duration || 0,
    mimeType: doc.mimeType || fallback?.mimeType || 'audio/mpeg',
    fileName,
    size: Number.isFinite(rawSize) && rawSize > 0 ? rawSize : undefined,
    document: doc,
    inputDoc,
    inputDocument: inputDoc,
    message: fallback?.message,
  };
}

function extractDocumentFromRawMessage(msg: ChatMessage): Api.Document | undefined {
  const raw = msg.rawMessage as Api.Message | undefined;
  if (
    raw?.media instanceof Api.MessageMediaDocument &&
    raw.media.document instanceof Api.Document
  ) {
    return raw.media.document;
  }
  return undefined;
}

export function buildProfileTrackFromMessage(msg: ChatMessage): ProfileTrackItem {
  const doc = extractDocumentFromRawMessage(msg);
  if (doc) {
    return mapDocToProfileTrack(doc, {
      msgId: msg.id,
      sourceChatId: msg.chatId,
      title:
        msg.media?.title ||
        msg.media?.fileName?.replace(/\.[^/.]+$/, '') ||
        'Без названия',
      performer: msg.media?.performer || 'Неизвестный исполнитель',
      duration: msg.media?.duration || 0,
      mimeType: msg.media?.mimeType || 'audio/mpeg',
      fileName: msg.media?.fileName,
      size: msg.media?.size,
      message: msg,
    });
  }
  const fallbackId = msg.media?.docId || `msg_${msg.chatId}_${msg.id}`;
  return {
    id: fallbackId,
    msgId: msg.id,
    sourceChatId: msg.chatId,
    title:
      msg.media?.title ||
      msg.media?.fileName?.replace(/\.[^/.]+$/, '') ||
      'Аудиозапись',
    performer: msg.media?.performer || 'Неизвестный исполнитель',
    duration: msg.media?.duration || 0,
    mimeType: msg.media?.mimeType || 'audio/mpeg',
    fileName: msg.media?.fileName,
    size: msg.media?.size,
    message: msg,
  };
}

function getInputDoc(track: ProfileTrackItem): Api.InputDocument | null {
  if (track.inputDocument) return track.inputDocument;
  if (track.inputDoc) return track.inputDoc;
  if (track.document) {
    return new Api.InputDocument({
      id: track.document.id,
      accessHash: track.document.accessHash,
      fileReference: track.document.fileReference,
    });
  }
  return null;
}

async function resolveInputUser(
  client: TelegramClient,
  userId: string,
  isSelf: boolean
): Promise<Api.TypeInputUser | null> {
  if (isSelf || userId === 'me') {
    return new Api.InputUserSelf();
  }
  try {
    const entity = await client.getInputEntity(userId as never);
    if (entity instanceof Api.InputPeerUser) {
      return new Api.InputUser({
        userId: entity.userId,
        accessHash: entity.accessHash,
      });
    }
    if (entity instanceof Api.InputPeerSelf) {
      return new Api.InputUserSelf();
    }
    if (entity instanceof Api.InputUser || entity instanceof Api.InputUserSelf) {
      return entity;
    }
  } catch (e) {
    console.debug('[ProfileMusic] resolveInputUser failed:', e);
  }
  return null;
}

// 1. Получение реальной музыки из профиля Telegram (100% синхронизация с официальным клиентом)
export async function fetchSyncedProfileMusic(
  client: TelegramClient,
  targetUser: Api.TypeInputUser,
  isSelf: boolean
): Promise<SyncedProfileTrack[]> {
  const tracks: SyncedProfileTrack[] = [];

  // Способ А: Официальный метод users.getSavedMusic (MTProto Layer 213)
  try {
    const apiAny = Api as unknown as {
      users?: {
        GetSavedMusic?: new (args: {
          id: Api.TypeInputUser;
          offset: number;
          limit: number;
          hash: BigInteger | bigint;
        }) => Api.AnyRequest;
      };
    };
    const BuiltInGetSavedMusic = apiAny.users?.GetSavedMusic;
    const request = BuiltInGetSavedMusic
      ? new BuiltInGetSavedMusic({
          id: isSelf ? new Api.InputUserSelf() : targetUser,
          offset: 0,
          limit: 50,
          hash: BigInt(0),
        })
      : (new UsersGetSavedMusicRequest({
          id: isSelf ? new Api.InputUserSelf() : targetUser,
          offset: 0,
          limit: 50,
          hash: 0,
        }) as unknown as Api.AnyRequest);

    const res = (await client.invoke(request)) as
      | {documents?: unknown[]}
      | undefined;

    if (res && Array.isArray(res.documents)) {
      for (const d of res.documents) {
        if (d instanceof Api.Document) {
          const item = mapDocToProfileTrack(d);
          if (item.document && item.inputDocument) {
            tracks.push({
              id: item.id,
              title: item.title,
              performer: item.performer,
              duration: item.duration,
              document: item.document,
              inputDocument: item.inputDocument,
            });
          }
        }
      }
      return tracks;
    }
  } catch (e) {
    console.debug('[ProfileMusic] users.getSavedMusic error:', e);
  }

  // Способ Б: Из полного профиля users.getFullUser (поле fullUser.savedMusic)
  try {
    const full = await client.invoke(
      new Api.users.GetFullUser({
        id: isSelf ? new Api.InputUserSelf() : targetUser,
      })
    );
    const savedMusicDoc = (full.fullUser as unknown as {savedMusic?: unknown})?.savedMusic;
    if (savedMusicDoc instanceof Api.Document) {
      const item = mapDocToProfileTrack(savedMusicDoc);
      if (item.document && item.inputDocument) {
        tracks.push({
          id: item.id,
          title: item.title,
          performer: item.performer,
          duration: item.duration,
          document: item.document,
          inputDocument: item.inputDocument,
        });
      }
    }
  } catch (e) {
    console.debug('[ProfileMusic] GetFullUser savedMusic error:', e);
  }

  return tracks;
}

// 2. Добавить / Удалить / Переместить трек на сервере Telegram (account.saveMusic)
export async function syncSaveProfileMusic(
  client: TelegramClient,
  inputDoc: Api.InputDocument,
  options: {unsave?: boolean; afterId?: Api.InputDocument} = {}
): Promise<boolean> {
  const apiAny = Api as unknown as {
    account?: {
      SaveMusic?: new (args: {
        id: Api.InputDocument;
        unsave?: boolean;
        afterId?: Api.InputDocument;
      }) => Api.AnyRequest;
    };
  };
  const BuiltInSaveMusic = apiAny.account?.SaveMusic;
  const request = BuiltInSaveMusic
    ? new BuiltInSaveMusic({
        id: inputDoc,
        unsave: Boolean(options.unsave),
        afterId: options.afterId,
      })
    : (new AccountSaveMusicRequest({
        id: inputDoc,
        unsave: Boolean(options.unsave),
        afterId: options.afterId,
      }) as unknown as Api.AnyRequest);

  try {
    await client.invoke(request);
    return true;
  } catch (err: unknown) {
    throw new Error(readErrorMessage(err));
  }
}

export async function fetchUserProfileMusic(
  client: TelegramClient | null,
  userId: string,
  isSelf: boolean
): Promise<ProfileTrackItem[]> {
  if (!client || !userId) return [];

  const targetUser = await resolveInputUser(client, userId, isSelf);
  if (!targetUser) return [];

  const synced = await fetchSyncedProfileMusic(client, targetUser, isSelf);
  const mapped: ProfileTrackItem[] = synced.map((s) =>
    mapDocToProfileTrack(s.document, {
      title: s.title,
      performer: s.performer,
      duration: s.duration,
    })
  );

  setMemoryTracks(userId, mapped);
  return mapped;
}

export async function refreshMyProfileMusicIds(
  client: TelegramClient | null,
  myUserId: string
): Promise<void> {
  if (!client || !myUserId) return;
  try {
    await fetchUserProfileMusic(client, myUserId, true);
  } catch {
    // ignore background refresh error
  }
}

export async function addTrackToProfile(
  client: TelegramClient | null,
  myUserId: string,
  track: ProfileTrackItem
): Promise<ProfileTrackItem[]> {
  if (!client) {
    throw new Error('Нет подключения к Telegram');
  }
  const inputDoc = getInputDoc(track);
  if (!inputDoc) {
    throw new Error('Этот трек недоступен для синхронизации с профилем Telegram');
  }

  await syncSaveProfileMusic(client, inputDoc, {unsave: false});

  const current = tracksByUser.get(myUserId) ?? [];
  const next: ProfileTrackItem[] = [
    {...track, inputDoc, inputDocument: inputDoc},
    ...current.filter((t) => t.id !== track.id),
  ];
  setMemoryTracks(myUserId, next);
  return next;
}

export async function removeTrackFromProfile(
  client: TelegramClient | null,
  myUserId: string,
  track: ProfileTrackItem,
  currentTracks?: ProfileTrackItem[]
): Promise<ProfileTrackItem[]> {
  if (!client) {
    throw new Error('Нет подключения к Telegram');
  }
  const inputDoc = getInputDoc(track);
  if (!inputDoc) {
    throw new Error('Не удалось найти документ трека на сервере Telegram');
  }

  await syncSaveProfileMusic(client, inputDoc, {unsave: true});

  const base = currentTracks ?? tracksByUser.get(myUserId) ?? [];
  const next = base.filter((t) => t.id !== track.id);
  setMemoryTracks(myUserId, next);
  return next;
}

export async function moveTrackInProfile(
  client: TelegramClient | null,
  myUserId: string,
  currentTracks: ProfileTrackItem[],
  fromIndex: number,
  toIndex: number
): Promise<ProfileTrackItem[]> {
  if (!client) {
    throw new Error('Нет подключения к Telegram');
  }
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= currentTracks.length ||
    toIndex >= currentTracks.length ||
    fromIndex === toIndex
  ) {
    return currentTracks;
  }

  const next = currentTracks.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);

  const movedDoc = getInputDoc(moved);
  if (!movedDoc) {
    throw new Error('Не удалось переместить трек на сервере Telegram');
  }
  const prevTrack = toIndex > 0 ? next[toIndex - 1] : undefined;
  const afterDoc = prevTrack ? getInputDoc(prevTrack) : undefined;

  await syncSaveProfileMusic(client, movedDoc, {
    unsave: false,
    afterId: afterDoc ?? undefined,
  });

  setMemoryTracks(myUserId, next);
  return next;
}

// Поиск реальных аудиофайлов в «Избранном» и чатах Telegram для добавления в профиль
export async function fetchAudioTracksFromTelegramChats(
  client: TelegramClient,
  limit = 40
): Promise<ProfileTrackItem[]> {
  const seen = new Set<string>();
  const results: ProfileTrackItem[] = [];

  const collectFromMessages = (messages: unknown[], sourceChatId?: string) => {
    for (const m of messages) {
      if (!(m instanceof Api.Message)) continue;
      if (
        !(m.media instanceof Api.MessageMediaDocument) ||
        !(m.media.document instanceof Api.Document)
      ) {
        continue;
      }
      const doc = m.media.document;
      const isVoice = doc.attributes.some(
        (a) => a instanceof Api.DocumentAttributeAudio && a.voice
      );
      if (isVoice) continue;
      const hasAudioAttr = doc.attributes.some(
        (a) => a instanceof Api.DocumentAttributeAudio
      );
      const isAudioMime = (doc.mimeType || '').startsWith('audio/');
      if (!hasAudioAttr && !isAudioMime) continue;

      const id = doc.id.toString();
      if (seen.has(id)) continue;
      seen.add(id);

      results.push(
        mapDocToProfileTrack(doc, {
          msgId: m.id,
          sourceChatId,
        })
      );
    }
  };

  // 1. Сначала аудио из «Избранного»
  try {
    const savedRes = await client.invoke(
      new Api.messages.Search({
        peer: new Api.InputPeerSelf(),
        q: '',
        filter: new Api.InputMessagesFilterMusic(),
        minDate: 0,
        maxDate: 0,
        offsetId: 0,
        addOffset: 0,
        limit,
        maxId: 0,
        minId: 0,
        hash: bigInt(0) as unknown as BigInteger,
      })
    );
    if ('messages' in savedRes && Array.isArray(savedRes.messages)) {
      collectFromMessages(savedRes.messages, 'me');
    }
  } catch (e) {
    console.debug('[ProfileMusic] Search Saved Messages music error:', e);
  }

  // 2. Дополняем аудиофайлами из остальных чатов и музыкальных каналов
  if (results.length < limit) {
    try {
      const globalRes = await client.invoke(
        new Api.messages.SearchGlobal({
          q: '',
          filter: new Api.InputMessagesFilterMusic(),
          minDate: 0,
          maxDate: 0,
          offsetRate: 0,
          offsetPeer: new Api.InputPeerEmpty(),
          offsetId: 0,
          limit: limit - results.length,
        })
      );
      if ('messages' in globalRes && Array.isArray(globalRes.messages)) {
        collectFromMessages(globalRes.messages);
      }
    } catch (e) {
      console.debug('[ProfileMusic] SearchGlobal music error:', e);
    }
  }

  return results;
}

export function profileTrackToPlaylistItem(
  track: ProfileTrackItem,
  ownerUserId: string,
  isSelf: boolean,
  ownerName?: string
): MusicPlaylistItem {
  return {
    key: `profile:${ownerUserId}:${track.id}`,
    message: track.message,
    profileTrack: track,
    title: track.title || 'Без названия',
    performer: track.performer || ownerName || '',
    duration: track.duration || 0,
    sourceType: 'profile',
    ownerUserId,
    isSelfProfile: isSelf,
  };
}
