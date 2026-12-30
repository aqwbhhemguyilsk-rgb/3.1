import bigInt from 'big-integer';
import {Api} from 'teleproto';
import {telegramService} from './telegramClient';

export interface ScheduledMessageItem {
  id: number;
  chatId: string;
  text: string;
  date: number; // Unix seconds when Telegram will send/remind
  mediaLabel: string | null;
  raw: Api.Message;
}

function describeScheduledMedia(msg: Api.Message): string | null {
  const media = msg.media;
  if (!media || media instanceof Api.MessageMediaEmpty) return null;
  if (media instanceof Api.MessageMediaPhoto) return 'Фото';
  if (media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document) {
    const doc = media.document;
    const attrs = Array.isArray(doc.attributes) ? doc.attributes : [];
    if (attrs.some((a) => a instanceof Api.DocumentAttributeSticker)) return 'Стикер';
    if (attrs.some((a) => a instanceof Api.DocumentAttributeAnimated)) return 'GIF';
    const audioAttr = attrs.find(
      (a): a is Api.DocumentAttributeAudio => a instanceof Api.DocumentAttributeAudio
    );
    if (audioAttr) return audioAttr.voice ? 'Голосовое сообщение' : 'Аудио';
    const videoAttr = attrs.find(
      (a): a is Api.DocumentAttributeVideo => a instanceof Api.DocumentAttributeVideo
    );
    if (videoAttr) return videoAttr.roundMessage ? 'Видеосообщение' : 'Видео';
    return 'Файл';
  }
  if (media instanceof Api.MessageMediaGeo || media instanceof Api.MessageMediaVenue) {
    return 'Геопозиция';
  }
  if (media instanceof Api.MessageMediaContact) return 'Контакт';
  if (media instanceof Api.MessageMediaPoll) return 'Опрос';
  if (media instanceof Api.MessageMediaDice) return media.emoticon || 'Кубик';
  return 'Вложение';
}

export function formatScheduleDateLabel(unixSeconds: number): string {
  if (!unixSeconds || !Number.isFinite(unixSeconds)) return '';
  const target = new Date(unixSeconds * 1000);
  const now = new Date();
  const timeStr = target.toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate()
  ).getTime();
  const diffDays = Math.round((startOfTarget - startOfToday) / 86_400_000);

  if (diffDays === 0) return `Сегодня в ${timeStr}`;
  if (diffDays === 1) return `Завтра в ${timeStr}`;
  if (diffDays === -1) return `Вчера в ${timeStr}`;

  const dateStr = target.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
    ...(target.getFullYear() !== now.getFullYear() ? {year: 'numeric'} : {}),
  });
  return `${dateStr} в ${timeStr}`;
}

export async function fetchScheduledMessages(
  chatId: string
): Promise<ScheduledMessageItem[]> {
  const client = telegramService.getRawClient();
  if (!client || !chatId) return [];
  await telegramService.ensureConnected();

  const peer = telegramService.resolvePeer(chatId);
  const inputPeer = await client.getInputEntity(
    peer as Parameters<typeof client.getInputEntity>[0]
  );
  const res = await client.invoke(
    new Api.messages.GetScheduledHistory({
      peer: inputPeer,
      hash: bigInt(0),
    })
  );

  if (!(res instanceof Api.messages.Messages) && !(res instanceof Api.messages.MessagesSlice) && !(res instanceof Api.messages.ChannelMessages)) {
    return [];
  }

  const items: ScheduledMessageItem[] = [];
  for (const raw of res.messages) {
    if (!(raw instanceof Api.Message)) continue;
    items.push({
      id: raw.id,
      chatId,
      text: raw.message || '',
      date: raw.date || 0,
      mediaLabel: describeScheduledMedia(raw),
      raw,
    });
  }
  items.sort((a, b) => a.date - b.date || a.id - b.id);
  return items;
}

export async function deleteScheduledMessages(
  chatId: string,
  ids: number[]
): Promise<boolean> {
  const client = telegramService.getRawClient();
  if (!client || !chatId || ids.length === 0) return false;
  await telegramService.ensureConnected();

  const peer = telegramService.resolvePeer(chatId);
  const inputPeer = await client.getInputEntity(
    peer as Parameters<typeof client.getInputEntity>[0]
  );
  await client.invoke(
    new Api.messages.DeleteScheduledMessages({
      peer: inputPeer,
      id: ids,
    })
  );
  return true;
}

export async function sendScheduledMessagesNow(
  chatId: string,
  ids: number[]
): Promise<boolean> {
  const client = telegramService.getRawClient();
  if (!client || !chatId || ids.length === 0) return false;
  await telegramService.ensureConnected();

  const peer = telegramService.resolvePeer(chatId);
  const inputPeer = await client.getInputEntity(
    peer as Parameters<typeof client.getInputEntity>[0]
  );
  await client.invoke(
    new Api.messages.SendScheduledMessages({
      peer: inputPeer,
      id: ids,
    })
  );
  return true;
}
