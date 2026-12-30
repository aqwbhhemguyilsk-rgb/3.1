import { Api, TelegramClient } from 'teleproto';
import bigInt from 'big-integer';

export interface ResolvedPhoneResult {
  registered: boolean;
  phone: string;
  user?: Api.User;
  userId?: string;
  fullName?: string;
  username?: string;
}

// Совпадения: международные (+380..., +7..., +1...) и локальные номера (с пробелами/дефисами/скобками)
// Используется вместе с URL и @username, чтобы не ломать разбор ссылок.
export const PHONE_MATCH_SOURCE =
  '(?:(?<![a-zA-Z0-9_/:.@])\\+\\d[\\d\\s\\-()]{5,18}\\d(?![a-zA-Z0-9_])|(?<![a-zA-Z0-9_/:.@+])(?:\\(\\d{2,5}\\)[\\s\\-]?|\\d{1,4}[\\s\\-])[\\d\\s\\-()]{4,16}\\d(?![a-zA-Z0-9_])|(?<![a-zA-Z0-9_/:.@+])(?:0\\d{9}|8\\d{10})(?![a-zA-Z0-9_]))';

export function normalizePhoneNumber(rawPhone: string): string {
  const digits = rawPhone.replace(/[^\d]/g, '');
  if (!digits) return '';
  return `+${digits}`;
}

export function isValidPhoneCandidate(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.includes('/') || trimmed.includes(':') || trimmed.includes('@')) {
    return false;
  }
  // Исключаем даты вида 2026-12-20 или 20-12-2026
  if (/^\d{4}[-.]\d{2}[-.]\d{2}$/.test(trimmed) || /^\d{2}[-.]\d{2}[-.]\d{4}$/.test(trimmed)) {
    return false;
  }

  const digits = trimmed.replace(/[^\d]/g, '');
  if (digits.length < 7 || digits.length > 15) return false;

  if (trimmed.startsWith('+')) {
    return true;
  }

  // Без '+' принимаем номера с разделителями (скобки, пробелы, дефисы)
  if (/[\s\-()]/.test(trimmed)) {
    // Отсеиваем слишком короткие числовые пары вроде "12 345 67" без формата
    const groups = trimmed.split(/[\s\-()]+/).filter(Boolean);
    if (groups.length >= 2) return true;
  }

  // Или распространённые локальные форматы 0XXXXXXXXX (10 цифр) / 8XXXXXXXXXX (11 цифр)
  if (/^0\d{9}$/.test(digits) || /^8\d{10}$/.test(digits)) {
    return true;
  }

  return false;
}

function buildResolvedUserResult(normalized: string, foundUser: Api.User): ResolvedPhoneResult {
  const fullName =
    [foundUser.firstName, foundUser.lastName].filter(Boolean).join(' ').trim() ||
    foundUser.username ||
    normalized;

  return {
    registered: true,
    phone: normalized,
    user: foundUser,
    userId: foundUser.id.toString(),
    fullName,
    username: foundUser.username || undefined,
  };
}

export async function checkPhoneInTelegram(
  client: TelegramClient,
  rawPhone: string
): Promise<ResolvedPhoneResult> {
  const normalized = normalizePhoneNumber(rawPhone);
  if (!normalized || normalized.length < 8) {
    return { registered: false, phone: normalized || rawPhone.trim() };
  }

  // 1. Официальный метод contacts.resolvePhone (Layer 158+)
  try {
    const res = await client.invoke(
      new Api.contacts.ResolvePhone({
        phone: normalized,
      })
    );

    const foundUser = res.users?.find(
      (u): u is Api.User => u instanceof Api.User && !Boolean(u.deleted)
    );
    if (foundUser) {
      return buildResolvedUserResult(normalized, foundUser);
    }
  } catch (err: unknown) {
    const e = err as { errorMessage?: string; message?: string };
    const errMsg = String(e?.errorMessage || e?.message || '');
    // Если PHONE_NOT_OCCUPIED — номер точно не зарегистрирован в Telegram
    if (errMsg.includes('PHONE_NOT_OCCUPIED')) {
      return { registered: false, phone: normalized };
    }
    console.debug('[PhoneResolve] ResolvePhone error:', errMsg);
  }

  // 2. Безопасный fallback через contacts.importContacts (если номер скрыт приватностью)
  try {
    const clientId = bigInt(Date.now());
    const importRes = await client.invoke(
      new Api.contacts.ImportContacts({
        contacts: [
          new Api.InputPhoneContact({
            clientId,
            phone: normalized,
            firstName: normalized,
            lastName: '',
          }),
        ],
      })
    );

    const foundUser = importRes.users?.find(
      (u): u is Api.User => u instanceof Api.User && !Boolean(u.deleted)
    );

    if (foundUser) {
      // Если пользователь НЕ был в контактах ранее, сразу удаляем временную запись,
      // чтобы не засорять список контактов.
      if (!foundUser.contact && foundUser.accessHash) {
        try {
          await client.invoke(
            new Api.contacts.DeleteContacts({
              id: [
                new Api.InputUser({
                  userId: foundUser.id,
                  accessHash: foundUser.accessHash,
                }),
              ],
            })
          );
        } catch {
          // Игнорируем ошибку очистки временного контакта
        }
      }
      return buildResolvedUserResult(normalized, foundUser);
    }
  } catch (err: unknown) {
    const e = err as { errorMessage?: string; message?: string };
    console.debug('[PhoneResolve] ImportContacts fallback error:', e?.errorMessage || e?.message);
  }

  return { registered: false, phone: normalized };
}
