import bigInt from 'big-integer';
import {Api, TelegramClient} from 'teleproto';

export interface MessageEffectItem {
  id: string;
  emoticon: string;
  label: string;
  premiumRequired?: boolean;
}

export const DEFAULT_MESSAGE_EFFECTS: MessageEffectItem[] = [
  {id: '5104841245755180586', emoticon: '🔥', label: 'Огонь', premiumRequired: false},
  {id: '5107584321108051014', emoticon: '👍', label: 'Класс', premiumRequired: false},
  {id: '5159385139981059251', emoticon: '❤️', label: 'Сердце', premiumRequired: false},
  {id: '5046509860389126442', emoticon: '🎉', label: 'Праздник', premiumRequired: false},
  {id: '5104858069142078462', emoticon: '👎', label: 'Дизлайк', premiumRequired: false},
  {id: '5046589136895476101', emoticon: '💩', label: 'Шутка', premiumRequired: false},
];

let cachedEffects: MessageEffectItem[] | null = null;
let inFlightEffectsPromise: Promise<MessageEffectItem[]> | null = null;
const effectEmoticonMap = new Map<string, string>(
  DEFAULT_MESSAGE_EFFECTS.map((eff) => [eff.id, eff.emoticon])
);
const effectListeners = new Set<() => void>();

function notifyEffectListeners(): void {
  for (const listener of effectListeners) {
    try {
      listener();
    } catch {
      // ignore subscriber errors
    }
  }
}

export function subscribeMessageEffects(listener: () => void): () => void {
  effectListeners.add(listener);
  return () => {
    effectListeners.delete(listener);
  };
}

export function getCachedMessageEffects(): MessageEffectItem[] {
  return cachedEffects && cachedEffects.length > 0
    ? cachedEffects
    : DEFAULT_MESSAGE_EFFECTS;
}

export function resolveMessageEffectEmoticon(effectId?: string | null): string | null {
  if (!effectId) return null;
  return effectEmoticonMap.get(effectId) ?? null;
}

function randomBigInt64() {
  const hi = Math.floor(Math.random() * 0x7fffffff);
  const lo = Math.floor(Math.random() * 0xffffffff);
  return bigInt(hi).shiftLeft(32).or(bigInt(lo));
}

export async function fetchAvailableMessageEffects(
  client: TelegramClient | null
): Promise<MessageEffectItem[]> {
  if (cachedEffects && cachedEffects.length > 0) return cachedEffects;
  if (!client) return DEFAULT_MESSAGE_EFFECTS;
  if (inFlightEffectsPromise) return inFlightEffectsPromise;

  inFlightEffectsPromise = (async () => {
    try {
      const res = await client.invoke(new Api.messages.GetAvailableEffects({hash: 0}));
      if (res instanceof Api.messages.AvailableEffects && res.effects.length > 0) {
        const mapped = res.effects
          .filter((eff) => eff && eff.id && eff.emoticon)
          .map((eff) => {
            const id = eff.id.toString();
            const item: MessageEffectItem = {
              id,
              emoticon: eff.emoticon,
              label: eff.emoticon,
              premiumRequired: Boolean(eff.premiumRequired),
            };
            effectEmoticonMap.set(id, eff.emoticon);
            return item;
          });
        if (mapped.length > 0) {
          // Put free effects first so non-Premium users immediately see usable effects
          mapped.sort((a, b) => Number(Boolean(a.premiumRequired)) - Number(Boolean(b.premiumRequired)));
          cachedEffects = mapped.slice(0, 24);
          notifyEffectListeners();
          return cachedEffects;
        }
      }
    } catch {
      // fallback to standard built-in IDs
    } finally {
      inFlightEffectsPromise = null;
    }
    return DEFAULT_MESSAGE_EFFECTS;
  })();

  return inFlightEffectsPromise;
}

export function ensureMessageEffectsLoaded(
  client: TelegramClient | null
): Promise<MessageEffectItem[]> {
  return fetchAvailableMessageEffects(client);
}

export async function exportTelegramMessageLink(
  client: TelegramClient,
  peerId: string,
  msgId: number,
  username?: string | null
): Promise<string | null> {
  if (!msgId || msgId <= 0) return null;

  const cleanPeer = peerId.trim();
  const peerArg: unknown = /^-?\d+$/.test(cleanPeer) ? bigInt(cleanPeer) : cleanPeer;
  let inputPeer: Api.TypeInputPeer | null = null;
  try {
    inputPeer = await client.getInputEntity(
      peerArg as Parameters<TelegramClient['getInputEntity']>[0]
    );
  } catch {
    inputPeer = null;
  }

  if (inputPeer instanceof Api.InputPeerChannel) {
    try {
      const res = await client.invoke(
        new Api.channels.ExportMessageLink({
          channel: inputPeer,
          id: msgId,
          thread: false,
        })
      );
      if (res.link) return res.link;
    } catch {
      // Fallback to direct public/private channel URL below
    }
    const cleanUser = username?.replace(/^@+/, '').trim();
    if (cleanUser) {
      return `https://t.me/${cleanUser}/${msgId}`;
    }
    const rawChannelId = inputPeer.channelId.toString().replace(/^-?100/, '').replace(/^-/, '');
    if (/^\d+$/.test(rawChannelId)) {
      return `https://t.me/c/${rawChannelId}/${msgId}`;
    }
  }

  if (inputPeer instanceof Api.InputPeerUser) {
    const uid = inputPeer.userId.toString().replace(/[^\d]/g, '');
    if (uid) {
      return `tg://openmessage?user_id=${uid}&message_id=${msgId}`;
    }
  }

  if (inputPeer instanceof Api.InputPeerChat) {
    const cid = inputPeer.chatId.toString().replace(/[^\d]/g, '');
    if (cid) {
      return `tg://openmessage?chat_id=${cid}&message_id=${msgId}`;
    }
  }

  // Fallback directly from peerId string if entity lookup failed
  if (cleanPeer.startsWith('-100')) {
    const chId = cleanPeer.slice(4).replace(/[^\d]/g, '');
    if (chId) return `https://t.me/c/${chId}/${msgId}`;
  }
  if (cleanPeer.startsWith('-')) {
    const chatId = cleanPeer.slice(1).replace(/[^\d]/g, '');
    if (chatId) return `tg://openmessage?chat_id=${chatId}&message_id=${msgId}`;
  }
  const userId = cleanPeer.replace(/[^\d]/g, '');
  if (userId) {
    return `tg://openmessage?user_id=${userId}&message_id=${msgId}`;
  }
  return null;
}

export async function sendContactMessage(
  client: TelegramClient,
  peerId: string,
  contact: {firstName: string; lastName?: string; phoneNumber: string},
  options?: {silent?: boolean; replyToMsgId?: number; topMsgId?: number}
): Promise<void> {
  const cleanFirstName = contact.firstName.trim();
  const cleanLastName = (contact.lastName ?? '').trim();
  const rawPhone = contact.phoneNumber.trim();
  const hasPlus = rawPhone.startsWith('+');
  const phoneDigits = rawPhone.replace(/\D/g, '');
  if (!cleanFirstName) throw new Error('Укажите имя контакта');
  if (!phoneDigits) throw new Error('Укажите корректный номер телефона');
  const cleanPhone = hasPlus ? `+${phoneDigits}` : phoneDigits;

  const peerArg: unknown = /^-?\d+$/.test(peerId) ? bigInt(peerId) : peerId;
  const inputPeer = await client.getInputEntity(
    peerArg as Parameters<TelegramClient['getInputEntity']>[0]
  );
  const replyTo =
    options?.replyToMsgId || options?.topMsgId
      ? new Api.InputReplyToMessage({
          replyToMsgId: options.replyToMsgId || options.topMsgId!,
          topMsgId: options.topMsgId,
        })
      : undefined;

  await client.invoke(
    new Api.messages.SendMedia({
      peer: inputPeer,
      media: new Api.InputMediaContact({
        firstName: cleanFirstName,
        lastName: cleanLastName,
        phoneNumber: cleanPhone,
        vcard: '',
      }),
      message: '',
      randomId: randomBigInt64(),
      silent: Boolean(options?.silent),
      ...(replyTo ? {replyTo} : {}),
    })
  );
}

export async function sendLiveLocationMessage(
  client: TelegramClient,
  peerId: string,
  coords: {lat: number; lng: number; periodSec: number},
  options?: {silent?: boolean; replyToMsgId?: number; topMsgId?: number}
): Promise<void> {
  const inputPeer = await client.getInputEntity(
    peerId as Parameters<TelegramClient['getInputEntity']>[0]
  );
  const replyTo =
    options?.replyToMsgId || options?.topMsgId
      ? new Api.InputReplyToMessage({
          replyToMsgId: options.replyToMsgId || options.topMsgId!,
          topMsgId: options.topMsgId,
        })
      : undefined;

  await client.invoke(
    new Api.messages.SendMedia({
      peer: inputPeer,
      media: new Api.InputMediaGeoLive({
        geoPoint: new Api.InputGeoPoint({
          lat: coords.lat,
          long: coords.lng,
        }),
        period: Math.max(60, Math.min(28800, coords.periodSec)),
      }),
      message: '',
      randomId: randomBigInt64(),
      silent: Boolean(options?.silent),
      ...(replyTo ? {replyTo} : {}),
    })
  );
}

export async function toggleTodoItemCompleted(
  client: TelegramClient,
  peerId: string,
  msgId: number,
  itemId: number,
  completed: boolean
): Promise<void> {
  const inputPeer = await client.getInputEntity(
    peerId as Parameters<TelegramClient['getInputEntity']>[0]
  );
  await client.invoke(
    new Api.messages.ToggleTodoCompleted({
      peer: inputPeer,
      msgId,
      completed: completed ? [itemId] : [],
      incompleted: completed ? [] : [itemId],
    })
  );
}

export async function findMessageIdByDate(
  client: TelegramClient,
  peerId: string,
  targetUnixSec: number
): Promise<number | null> {
  const inputPeer = await client.getInputEntity(
    peerId as Parameters<TelegramClient['getInputEntity']>[0]
  );
  const res = await client.invoke(
    new Api.messages.GetHistory({
      peer: inputPeer,
      offsetId: 0,
      offsetDate: targetUnixSec,
      addOffset: -1,
      limit: 3,
      maxId: 0,
      minId: 0,
      hash: bigInt(0),
    })
  );
  const messages = (res as {messages?: Api.TypeMessage[]})?.messages ?? [];
  const valid = messages.filter((m) => m instanceof Api.Message && m.id > 0) as Api.Message[];
  return valid[0]?.id ?? null;
}

export async function sendUploadedPhotoWithOptions(
  client: TelegramClient,
  peerId: string,
  file: File,
  options: {
    caption?: string;
    spoiler?: boolean;
    ttlSeconds?: number;
    silent?: boolean;
    replyToMsgId?: number;
    topMsgId?: number;
    paidStars?: number;
  }
): Promise<void> {
  const inputPeer = await client.getInputEntity(
    peerId as Parameters<TelegramClient['getInputEntity']>[0]
  );
  const uploaded = await client.uploadFile({
    file: file as unknown as File,
    workers: 1,
  });

  const mediaObj = new Api.InputMediaUploadedPhoto({
    file: uploaded,
    spoiler: Boolean(options.spoiler),
    ttlSeconds: options.ttlSeconds && options.ttlSeconds > 0 ? options.ttlSeconds : undefined,
  });

  const finalMedia: Api.TypeInputMedia =
    options.paidStars && options.paidStars > 0
      ? new Api.InputMediaPaidMedia({
          starsAmount: bigInt(options.paidStars),
          extendedMedia: [mediaObj],
        })
      : mediaObj;

  const replyTo =
    options.replyToMsgId || options.topMsgId
      ? new Api.InputReplyToMessage({
          replyToMsgId: options.replyToMsgId || options.topMsgId!,
          topMsgId: options.topMsgId,
        })
      : undefined;

  await client.invoke(
    new Api.messages.SendMedia({
      peer: inputPeer,
      media: finalMedia,
      message: (options.caption ?? '').trim(),
      randomId: randomBigInt64(),
      silent: Boolean(options.silent),
      ...(replyTo ? {replyTo} : {}),
    })
  );
}
