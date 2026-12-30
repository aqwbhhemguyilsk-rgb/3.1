import bigInt from 'big-integer';
import {Api, TelegramClient} from 'teleproto';
import {sha256} from './callCrypto';

export interface GroupCallParticipantInfo {
  peerId: string;
  name: string;
  muted: boolean;
  canSelfUnmute: boolean;
  raiseHand: boolean;
  videoActive: boolean;
  presentationActive: boolean;
  isSelf: boolean;
  isLeft: boolean;
  invited?: boolean;
  volume?: number;
}

export interface GroupCallChatMessage {
  id: string;
  callId: string;
  fromPeerId: string;
  fromName: string;
  text: string;
  date: number; // unix seconds
  fromAdmin?: boolean;
  isSelf?: boolean;
}

export interface ActiveGroupCallInfo {
  id: string;
  accessHash: string;
  title?: string;
  participantsCount: number;
  rtmpStream: boolean;
  joinMuted: boolean;
  canManage: boolean;
  conference?: boolean;
  messagesEnabled?: boolean;
  inviteLink?: string;
  inputCall: Api.InputGroupCall;
  participants: GroupCallParticipantInfo[];
}

export interface CreatedConferenceCallResult {
  id: string;
  accessHash: string;
  inviteLink?: string;
  inputCall: Api.InputGroupCall;
  messagesEnabled: boolean;
}

function randomInt32(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Int32Array(1);
    crypto.getRandomValues(arr);
    return Math.abs(arr[0]) || Math.floor(Math.random() * 0x7fffffff) || 1;
  }
  return Math.floor(Math.random() * 0x7fffffff) || 1;
}

function randomInt64(): bigInt.BigInteger {
  const hi = BigInt(randomInt32());
  const lo = BigInt(randomInt32());
  return bigInt(((hi << 31n) ^ lo).toString());
}

export function extractGroupCallPeerId(peer: Api.TypePeer | undefined): string {
  if (!peer) return '';
  if (peer instanceof Api.PeerUser) return peer.userId.toString();
  if (peer instanceof Api.PeerChat) return `-${peer.chatId.toString()}`;
  if (peer instanceof Api.PeerChannel) return `-100${peer.channelId.toString()}`;
  return '';
}

export function buildGroupCallNameMap(
  users: Api.TypeUser[],
  chats: Api.TypeChat[]
): Map<string, string> {
  const map = new Map<string, string>();
  for (const u of users) {
    if (u instanceof Api.User) {
      const full = [u.firstName, u.lastName].filter(Boolean).join(' ').trim();
      map.set(u.id.toString(), full || u.username || `ID ${u.id.toString()}`);
    }
  }
  for (const c of chats) {
    if (c instanceof Api.Channel) {
      map.set(`-100${c.id.toString()}`, c.title);
    } else if (c instanceof Api.Chat) {
      map.set(`-${c.id.toString()}`, c.title);
    }
  }
  return map;
}

async function resolveInputPeer(
  client: TelegramClient,
  peerId: string
): Promise<Api.TypeInputPeer> {
  try {
    return await client.getInputEntity(
      peerId as Parameters<TelegramClient['getInputEntity']>[0]
    );
  } catch {
    // Fallback for numeric channel/chat IDs when entity cache is cold
    const rawEntity = await client.getEntity(peerId);
    const single = Array.isArray(rawEntity) ? rawEntity[0] : rawEntity;
    return await client.getInputEntity(single);
  }
}

export function mapGroupCallParticipants(
  rawList: Api.TypeGroupCallParticipant[] | undefined,
  names: Map<string, string>,
  myId?: string | null
): GroupCallParticipantInfo[] {
  return (rawList ?? [])
    .filter((p): p is Api.GroupCallParticipant => p instanceof Api.GroupCallParticipant && !p.left)
    .map((p) => {
      const pid = extractGroupCallPeerId(p.peer);
      const isSelf = Boolean(p.self) || Boolean(myId && pid === myId);
      return {
        peerId: pid,
        name: names.get(pid) || `Участник ${pid}`,
        muted: Boolean(p.muted),
        canSelfUnmute: Boolean(p.canSelfUnmute),
        raiseHand: Boolean(p.raiseHandRating),
        videoActive: Boolean(p.video),
        presentationActive: Boolean(p.presentation),
        isSelf,
        isLeft: Boolean(p.left),
        volume: p.volume,
      };
    });
}

export function humanizeGroupCallError(err: unknown, fallback: string): string {
  const raw =
    err && typeof err === 'object' && 'errorMessage' in err
      ? String((err as {errorMessage?: unknown}).errorMessage ?? '')
      : err instanceof Error
        ? err.message
        : String(err ?? '');
  if (/USER_PRIVACY_RESTRICTED/i.test(raw)) {
    return 'Пользователь запретил приглашения в звонки в настройках приватности';
  }
  if (/GROUPCALL_INVALID|GROUPCALL_FORBIDDEN/i.test(raw)) {
    return 'Этот групповой звонок недоступен';
  }
  if (/GROUPCALL_JOIN_MISSING/i.test(raw)) {
    return 'Необходимо переподключиться к звонку';
  }
  if (/GROUPCALL_MESSAGES_DISABLED|CHAT_SEND_PLAIN_FORBIDDEN/i.test(raw)) {
    return 'Сообщения в этом звонке отключены';
  }
  if (/PARTICIPANTS_TOO_MANY|GROUPCALL_PARTICIPANTS_TOO_MANY/i.test(raw)) {
    return 'Достигнут лимит участников звонка';
  }
  if (/PEER_ID_INVALID|USER_ID_INVALID|USER_NOT_PARTICIPANT/i.test(raw)) {
    return 'Не удалось пригласить этого пользователя';
  }
  if (/PAID_MESSAGES_REQUIRED|ALLOW_PAYMENT_REQUIRED/i.test(raw)) {
    return 'Для сообщений в этом эфире требуются звёзды Telegram';
  }
  if (/FLOOD_WAIT/i.test(raw)) {
    return 'Слишком много запросов. Подождите немного';
  }
  if (/CONFERENCE_CALL_INVALID|PUBLIC_KEY|BLOCK_INVALID/i.test(raw)) {
    return 'Telegram требует нативный ключ конференции для этого действия';
  }
  const clean = raw.trim();
  if (clean && !/^[A-Z0-9_]+$/.test(clean)) return clean;
  return clean ? `${fallback} (${clean})` : fallback;
}

export async function fetchActiveGroupCall(
  client: TelegramClient,
  peerId: string,
  myId?: string | null
): Promise<ActiveGroupCallInfo | null> {
  const inputPeer = await resolveInputPeer(client, peerId);

  let rawInputCall: Api.InputGroupCall | undefined;
  let canManage = false;

  if (inputPeer instanceof Api.InputPeerChannel) {
    const full = await client.invoke(new Api.channels.GetFullChannel({channel: inputPeer}));
    const chat = full.chats.find(
      (c) => c instanceof Api.Channel && c.id.toString() === inputPeer.channelId.toString()
    ) as Api.Channel | undefined;
    canManage = Boolean(chat?.creator || chat?.adminRights?.manageCall);
    const fc = full.fullChat as Api.ChannelFull;
    if (fc?.call instanceof Api.InputGroupCall) {
      rawInputCall = fc.call;
    }
  } else if (inputPeer instanceof Api.InputPeerChat) {
    const full = await client.invoke(new Api.messages.GetFullChat({chatId: inputPeer.chatId}));
    const chat = full.chats.find(
      (c) => c instanceof Api.Chat && c.id.toString() === inputPeer.chatId.toString()
    ) as Api.Chat | undefined;
    canManage = Boolean(chat?.creator || chat?.adminRights?.manageCall);
    const fc = full.fullChat as Api.ChatFull;
    if (fc?.call instanceof Api.InputGroupCall) {
      rawInputCall = fc.call;
    }
  } else {
    return null;
  }

  if (!rawInputCall) return null;

  const res = await client.invoke(
    new Api.phone.GetGroupCall({
      call: rawInputCall,
      limit: 60,
    })
  );

  const callObj = res.call;
  if (!(callObj instanceof Api.GroupCall)) return null;

  const names = buildGroupCallNameMap(res.users ?? [], res.chats ?? []);
  const participants = mapGroupCallParticipants(res.participants, names, myId);

  return {
    id: callObj.id.toString(),
    accessHash: callObj.accessHash.toString(),
    title: callObj.title,
    participantsCount: callObj.participantsCount ?? participants.length,
    rtmpStream: Boolean(callObj.rtmpStream),
    joinMuted: Boolean(callObj.joinMuted),
    canManage,
    conference: Boolean(callObj.conference),
    messagesEnabled: Boolean(callObj.messagesEnabled ?? true),
    inviteLink: callObj.inviteLink,
    inputCall: rawInputCall,
    participants,
  };
}

export async function createGroupCall(
  client: TelegramClient,
  peerId: string,
  options: {title?: string; rtmpStream?: boolean} = {}
): Promise<ActiveGroupCallInfo | null> {
  const inputPeer = await resolveInputPeer(client, peerId);
  await client.invoke(
    new Api.phone.CreateGroupCall({
      peer: inputPeer,
      randomId: randomInt32(),
      title: options.title?.trim() || undefined,
      rtmpStream: Boolean(options.rtmpStream),
    })
  );
  return fetchActiveGroupCall(client, peerId);
}

/**
 * Creates a real Telegram MTProto conference call (standalone group call)
 * without requiring native blockchain join blocks upfront (`join: false`).
 */
export async function createConferenceCall(
  client: TelegramClient,
  options: {muted?: boolean; videoStopped?: boolean} = {}
): Promise<CreatedConferenceCallResult> {
  try {
    const res = await client.invoke(
      new Api.phone.CreateConferenceCall({
        randomId: randomInt32(),
        muted: options.muted ?? false,
        videoStopped: options.videoStopped ?? true,
        join: false,
      })
    );

    let groupCall: Api.GroupCall | null = null;
    if (res instanceof Api.Updates || res instanceof Api.UpdatesCombined) {
      for (const u of res.updates ?? []) {
        if (u instanceof Api.UpdateGroupCall && u.call instanceof Api.GroupCall) {
          groupCall = u.call;
          break;
        }
      }
    } else if (res instanceof Api.UpdateShort && res.update instanceof Api.UpdateGroupCall) {
      if (res.update.call instanceof Api.GroupCall) {
        groupCall = res.update.call;
      }
    }

    if (!groupCall) {
      throw new Error('Telegram не вернул данные созданного группового звонка');
    }

    const inputCall = new Api.InputGroupCall({
      id: groupCall.id,
      accessHash: groupCall.accessHash,
    });

    return {
      id: groupCall.id.toString(),
      accessHash: groupCall.accessHash.toString(),
      inviteLink: groupCall.inviteLink,
      inputCall,
      messagesEnabled: Boolean(groupCall.messagesEnabled ?? true),
    };
  } catch (err) {
    throw new Error(humanizeGroupCallError(err, 'Не удалось создать групповой звонок'));
  }
}

export async function inviteConferenceCallParticipant(
  client: TelegramClient,
  inputCall: Api.InputGroupCall,
  userId: string,
  video = false
): Promise<void> {
  try {
    const inputUser = await resolveInputPeer(client, userId);
    await client.invoke(
      new Api.phone.InviteConferenceCallParticipant({
        call: inputCall,
        userId: inputUser,
        video,
      })
    );
  } catch (err) {
    throw new Error(humanizeGroupCallError(err, 'Не удалось пригласить участника'));
  }
}

export async function joinGroupCall(
  client: TelegramClient,
  call: ActiveGroupCallInfo,
  options: {muted?: boolean; videoStopped?: boolean} = {}
): Promise<{ssrc: number; joined: boolean}> {
  const ssrc = randomInt32() | 1;
  const paramsJson = JSON.stringify({
    ufrag: Math.random().toString(36).slice(2, 10),
    pwd: Math.random().toString(36).slice(2, 26),
    fingerprints: [],
    ssrc,
    'ssrc-groups': [],
  });
  try {
    await client.invoke(
      new Api.phone.JoinGroupCall({
        call: call.inputCall,
        joinAs: new Api.InputPeerSelf(),
        muted: options.muted ?? true,
        videoStopped: options.videoStopped ?? true,
        params: new Api.DataJSON({data: paramsJson}),
      })
    );
    return {ssrc, joined: true};
  } catch (err: unknown) {
    throw new Error(humanizeGroupCallError(err, 'Не удалось подключиться к видеочату'));
  }
}

export async function leaveGroupCall(
  client: TelegramClient,
  call: ActiveGroupCallInfo,
  ssrc: number
): Promise<void> {
  await client.invoke(
    new Api.phone.LeaveGroupCall({
      call: call.inputCall,
      source: ssrc,
    })
  );
}

export async function discardGroupCall(
  client: TelegramClient,
  call: ActiveGroupCallInfo
): Promise<void> {
  await client.invoke(new Api.phone.DiscardGroupCall({call: call.inputCall}));
}

export async function setGroupCallParticipantState(
  client: TelegramClient,
  call: ActiveGroupCallInfo,
  targetPeerId: string | 'self',
  patch: {
    muted?: boolean;
    raiseHand?: boolean;
    videoStopped?: boolean;
    presentationPaused?: boolean;
  }
): Promise<void> {
  const participant =
    targetPeerId === 'self'
      ? new Api.InputPeerSelf()
      : await resolveInputPeer(client, targetPeerId);

  await client.invoke(
    new Api.phone.EditGroupCallParticipant({
      call: call.inputCall,
      participant,
      muted: patch.muted,
      raiseHand: patch.raiseHand,
      videoStopped: patch.videoStopped,
      presentationPaused: patch.presentationPaused,
    })
  );
}

export async function sendGroupCallTextMessage(
  client: TelegramClient,
  inputCall: Api.InputGroupCall,
  text: string
): Promise<Api.TypeUpdates> {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error('Введите сообщение');
  }
  try {
    return await client.invoke(
      new Api.phone.SendGroupCallMessage({
        call: inputCall,
        randomId: randomInt64(),
        message: new Api.TextWithEntities({
          text: trimmed,
          entities: [],
        }),
      })
    );
  } catch (err) {
    throw new Error(humanizeGroupCallError(err, 'Не удалось отправить сообщение в звонок'));
  }
}

export async function sendGroupCallEncryptedTextMessage(
  client: TelegramClient,
  inputCall: Api.InputGroupCall,
  encryptedBytes: Uint8Array
): Promise<boolean> {
  try {
    const res = await client.invoke(
      new Api.phone.SendGroupCallEncryptedMessage({
        call: inputCall,
        encryptedMessage: Buffer.from(
          encryptedBytes.buffer,
          encryptedBytes.byteOffset,
          encryptedBytes.byteLength
        ),
      })
    );
    return Boolean(res);
  } catch (err) {
    throw new Error(humanizeGroupCallError(err, 'Не удалось отправить зашифрованное сообщение'));
  }
}

const enc = new TextEncoder();
const dec = new TextDecoder();

/**
 * Encrypts a groupCallMessage JSON payload using AES-256-CTR + SHA-256 tag
 * derived from the real call encryption key (for phone.sendGroupCallEncryptedMessage).
 */
export async function encryptConferenceMessagePayload(
  keySeed: Uint8Array,
  payload: Record<string, unknown>
): Promise<Uint8Array> {
  const keyBytes = await sha256(keySeed);
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const plain = enc.encode(JSON.stringify(payload));
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    new Uint8Array(keyBytes),
    {name: 'AES-CTR'},
    false,
    ['encrypt']
  );
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({name: 'AES-CTR', counter: iv, length: 128}, cryptoKey, plain)
  );
  const tagInput = new Uint8Array(keyBytes.length + iv.length + cipher.length);
  tagInput.set(keyBytes, 0);
  tagInput.set(iv, keyBytes.length);
  tagInput.set(cipher, keyBytes.length + iv.length);
  const tag = (await sha256(tagInput)).subarray(0, 16);

  const out = new Uint8Array(iv.length + tag.length + cipher.length);
  out.set(iv, 0);
  out.set(tag, iv.length);
  out.set(cipher, iv.length + tag.length);
  return out;
}

export async function decryptConferenceMessagePayload(
  keySeed: Uint8Array,
  rawPacket: Uint8Array
): Promise<Record<string, unknown> | null> {
  if (rawPacket.byteLength < 33) return null;
  try {
    const keyBytes = await sha256(keySeed);
    const iv = rawPacket.subarray(0, 16);
    const tag = rawPacket.subarray(16, 32);
    const cipher = rawPacket.subarray(32);

    const tagInput = new Uint8Array(keyBytes.length + iv.length + cipher.length);
    tagInput.set(keyBytes, 0);
    tagInput.set(iv, keyBytes.length);
    tagInput.set(cipher, keyBytes.length + iv.length);
    const expected = (await sha256(tagInput)).subarray(0, 16);
    let diff = 0;
    for (let i = 0; i < 16; i++) diff |= expected[i] ^ tag[i];
    if (diff !== 0) return null;

    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      new Uint8Array(keyBytes),
      {name: 'AES-CTR'},
      false,
      ['decrypt']
    );
    const ivBuf = new Uint8Array(iv);
    const cipherBuf = new Uint8Array(cipher);
    const plain = new Uint8Array(
      await crypto.subtle.decrypt({name: 'AES-CTR', counter: ivBuf, length: 128}, cryptoKey, cipherBuf)
    );
    const parsed = JSON.parse(dec.decode(plain));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function refreshGroupCallParticipants(
  client: TelegramClient,
  call: ActiveGroupCallInfo,
  myId?: string | null
): Promise<GroupCallParticipantInfo[]> {
  const res = await client.invoke(
    new Api.phone.GetGroupParticipants({
      call: call.inputCall,
      ids: [],
      sources: [],
      offset: '',
      limit: 60,
    })
  );
  const names = buildGroupCallNameMap(res.users ?? [], res.chats ?? []);
  return mapGroupCallParticipants(res.participants, names, myId);
}
