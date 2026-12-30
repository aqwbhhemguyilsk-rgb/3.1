import {Api, TelegramClient} from 'teleproto';
import bigInt from 'big-integer';
import {telegramService} from './telegramClient';
import {formatTimeWithPref} from '../utils/timeFormat';

export interface ReadParticipantInfo {
  userId: string;
  name: string;
  readDate: Date;
}

export async function fetchPrivateReadDate(
  client: TelegramClient,
  peer: Api.TypeEntityLike,
  msgId: number
): Promise<Date | null> {
  try {
    const res = await client.invoke(
      new Api.messages.GetOutboxReadDate({
        peer,
        msgId,
      })
    );
    if (res && typeof (res as {date?: unknown}).date === 'number') {
      return new Date((res as {date: number}).date * 1000);
    }
    return null;
  } catch (err) {
    // Telegram returns an error if message is older than 7 days,
    // user hid read time in privacy settings, or message is unread
    console.debug('[ReadReceipts] GetOutboxReadDate недоступно:', err);
    return null;
  }
}

export async function fetchGroupReadParticipants(
  client: TelegramClient,
  peer: Api.TypeEntityLike,
  msgId: number
): Promise<ReadParticipantInfo[]> {
  try {
    const participants = await client.invoke(
      new Api.messages.GetMessageReadParticipants({
        peer,
        msgId,
      })
    );

    if (!Array.isArray(participants) || participants.length === 0) {
      return [];
    }

    const result: ReadParticipantInfo[] = [];
    for (const item of participants) {
      const record = item as {userId?: unknown; date?: unknown};
      const rawUserId = record.userId ?? item;
      const rawDate = record.date;
      if (rawUserId === undefined || rawUserId === null) continue;
      const userIdStr = String(rawUserId);

      let name = `Пользователь ${userIdStr}`;
      try {
        const entity = await client.getEntity(
          rawUserId as Parameters<TelegramClient['getEntity']>[0]
        );
        if (entity instanceof Api.User) {
          const fullName = [entity.firstName, entity.lastName]
            .filter(Boolean)
            .join(' ')
            .trim();
          name = fullName || entity.username || name;
        }
      } catch {
        // Fallback to numeric label if entity is not in cache
      }

      result.push({
        userId: userIdStr,
        name,
        readDate:
          typeof rawDate === 'number' ? new Date(rawDate * 1000) : new Date(),
      });
    }

    return result.sort((a, b) => b.readDate.getTime() - a.readDate.getTime());
  } catch (err) {
    // Fails in large groups (>100 members) or for messages older than 7 days
    console.debug('[ReadReceipts] GetMessageReadParticipants недоступно:', err);
    return [];
  }
}

export async function resolveInputPeerForChat(
  chatId: string
): Promise<Api.TypeInputPeer | null> {
  const client = telegramService.getRawClient();
  if (!client || !chatId) return null;

  try {
    const resolved = telegramService.resolvePeer(chatId);
    const arg =
      resolved ??
      (/^-?\d+$/.test(chatId) ? bigInt(chatId) : chatId);
    return await client.getInputEntity(
      arg as Parameters<TelegramClient['getInputEntity']>[0]
    );
  } catch (err) {
    console.debug('[ReadReceipts] Не удалось определить InputPeer:', err);
    return null;
  }
}

export function formatReadReceiptTime(
  date: Date,
  showSeconds?: boolean
): string {
  const now = new Date();
  const timeStr = formatTimeWithPref(date, showSeconds, 'ru-RU');

  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();
  if (isToday) {
    return `сегодня в ${timeStr}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear();
  if (isYesterday) {
    return `вчера в ${timeStr}`;
  }

  const dayMonth = date.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
  });
  return `${dayMonth} в ${timeStr}`;
}
