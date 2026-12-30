import {Api, TelegramClient} from 'teleproto';
import {telegramService} from './telegramClient';

export interface ContactBirthdayItem {
  userId: string;
  fullName: string;
  firstName: string;
  username?: string;
  day: number;
  month: number;
  year?: number;
  age: number | null;
}

function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDismissStorageKey(accountId?: string | null): string {
  return `luna_birthdays_dismissed_${accountId || 'default'}_${getTodayKey()}`;
}

export function isBirthdaysBannerDismissed(accountId?: string | null): boolean {
  try {
    return window.localStorage.getItem(getDismissStorageKey(accountId)) === '1';
  } catch {
    return false;
  }
}

export function dismissBirthdaysBannerToday(accountId?: string | null): void {
  try {
    window.localStorage.setItem(getDismissStorageKey(accountId), '1');
  } catch {
    // Ignore storage errors
  }
}

export async function fetchTodayContactBirthdays(
  client: TelegramClient | null
): Promise<ContactBirthdayItem[]> {
  if (!client || !client.connected) return [];
  try {
    const res = await client.invoke(new Api.contacts.GetBirthdays());
    if (!(res instanceof Api.contacts.ContactBirthdays)) return [];

    const now = new Date();
    const todayDay = now.getDate();
    const todayMonth = now.getMonth() + 1;
    const todayYear = now.getFullYear();

    const usersById = new Map<string, Api.User>();
    const entitiesToRegister: Array<{id: string; entity: unknown}> = [];

    for (const u of res.users ?? []) {
      if (u instanceof Api.User) {
        const uid = u.id.toString();
        usersById.set(uid, u);
        entitiesToRegister.push({id: uid, entity: u});
      }
    }
    if (entitiesToRegister.length > 0) {
      telegramService.registerEntities(entitiesToRegister);
    }

    const myId = telegramService.getMyId();
    const result: ContactBirthdayItem[] = [];

    for (const entry of res.contacts ?? []) {
      if (!(entry instanceof Api.ContactBirthday)) continue;
      if (!(entry.birthday instanceof Api.Birthday)) continue;

      const day = Number(entry.birthday.day);
      const month = Number(entry.birthday.month);
      if (day !== todayDay || month !== todayMonth) continue;

      const uid = entry.contactId.toString();
      if (myId && uid === myId) continue;

      const user = usersById.get(uid);
      if (!user || user.deleted) continue;

      const firstName = (user.firstName || '').trim();
      const lastName = (user.lastName || '').trim();
      const fullName =
        [firstName, lastName].filter(Boolean).join(' ').trim() ||
        user.username ||
        `Пользователь ${uid}`;

      const rawYear =
        typeof entry.birthday.year === 'number' && entry.birthday.year >= 1900
          ? entry.birthday.year
          : undefined;
      const age = rawYear ? Math.max(0, todayYear - rawYear) : null;

      result.push({
        userId: uid,
        fullName,
        firstName: firstName || fullName,
        username: user.username || undefined,
        day,
        month,
        year: rawYear,
        age,
      });
    }

    return result;
  } catch (err) {
    console.warn('[Birthdays] Не удалось загрузить дни рождения контактов:', err);
    return [];
  }
}

export function pluralAgeRu(age: number): string {
  const mod10 = age % 10;
  const mod100 = age % 100;
  if (mod10 === 1 && mod100 !== 11) return `${age} год`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${age} года`;
  }
  return `${age} лет`;
}
