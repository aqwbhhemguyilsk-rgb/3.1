import { Api, TelegramClient } from 'teleproto';

export const MAX_PINNED_CHATS = 10;

function getLocalPinsKey(myUserId: string): string {
  return `luna_local_pinned_chats_${myUserId}`;
}

export function getLocalPinnedIds(myUserId: string): string[] {
  if (!myUserId) return [];
  try {
    const raw = localStorage.getItem(getLocalPinsKey(myUserId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalPinnedIds(myUserId: string, ids: string[]): void {
  if (!myUserId) return;
  try {
    localStorage.setItem(getLocalPinsKey(myUserId), JSON.stringify(ids));
  } catch {
    // ignore storage quota errors
  }
}

// Проверка, закреплён ли чат (на сервере ИЛИ локально)
export function isChatPinned(
  chatId: string,
  serverPinned: boolean,
  myUserId: string
): boolean {
  if (serverPinned) return true;
  return getLocalPinnedIds(myUserId).includes(chatId.toString());
}

// Закрепить или открепить чат (до 10 штук даже без Telegram Premium)
export async function togglePinChatSmart(
  client: TelegramClient,
  peer: Api.TypeInputPeer,
  chatId: string,
  myUserId: string,
  currentlyPinned: boolean,
  totalCurrentlyPinnedCount: number
): Promise<{ pinned: boolean; error?: string }> {
  const idStr = chatId.toString();
  const localPins = getLocalPinnedIds(myUserId);

  // 1. ОТКРЕПЛЕНИЕ ЧАТА
  if (currentlyPinned) {
    const wasLocal = localPins.includes(idStr);
    // Убираем из локального списка, если он был там
    if (wasLocal) {
      saveLocalPinnedIds(
        myUserId,
        localPins.filter((id) => id !== idStr)
      );
    }
    // Пытаемся также снять закреп на сервере Telegram (если он был там)
    try {
      await client.invoke(
        new Api.messages.ToggleDialogPin({
          peer,
          pinned: false,
        })
      );
    } catch (err) {
      if (!wasLocal) {
        console.warn('[PinnedChats] Ошибка открепления:', err);
        return { pinned: true, error: 'Не удалось открепить чат' };
      }
      // ignore if chat was only pinned locally
    }
    return { pinned: false };
  }

  // 2. ЗАКРЕПЛЕНИЕ ЧАТА (проверяем общий лимит 10 штук)
  if (totalCurrentlyPinnedCount >= MAX_PINNED_CHATS) {
    return { pinned: false, error: `Можно закрепить максимум ${MAX_PINNED_CHATS} чатов` };
  }

  try {
    // Пробуем закрепить на сервере Telegram (сработает для первых 5 чатов или до 10 с Premium)
    await client.invoke(
      new Api.messages.ToggleDialogPin({
        peer,
        pinned: true,
      })
    );
    if (localPins.includes(idStr)) {
      saveLocalPinnedIds(
        myUserId,
        localPins.filter((id) => id !== idStr)
      );
    }
    return { pinned: true };
  } catch (err: unknown) {
    const errRec = err as { errorMessage?: unknown; message?: unknown } | null;
    const errMsg = String(errRec?.errorMessage || errRec?.message || '');
    // Если сервер отклонил из-за отсутствия Premium (5/5 занято) — закрепляем локально до 10 чатов!
    if (errMsg.includes('PINNED_DIALOGS_TOO_MUCH')) {
      if (!localPins.includes(idStr)) {
        saveLocalPinnedIds(myUserId, [idStr, ...localPins]);
      }
      return { pinned: true };
    }
    console.warn('[PinnedChats] Ошибка закрепления:', err);
    return { pinned: false, error: 'Не удалось закрепить чат' };
  }
}

// Сортировка списка чатов: сначала все закреплённые (серверные + локальные, до 10 шт.), затем по дате
export function sortDialogsWithPins<
  T extends { id: string; pinned?: boolean; isPinned?: boolean; date?: number; lastMessageDate?: number }
>(dialogs: T[], myUserId: string): T[] {
  const localPins = getLocalPinnedIds(myUserId);
  const localSet = new Set(localPins);

  const enriched = dialogs.map((d) => {
    const basePinned =
      d.isPinned !== undefined ? Boolean(d.isPinned) : Boolean(d.pinned);
    const mergedPin = basePinned || localSet.has(d.id.toString());
    if ('pinned' in d) {
      return {
        ...d,
        pinned: mergedPin,
        isPinned: mergedPin,
      };
    }
    return {
      ...d,
      isPinned: mergedPin,
    };
  });

  const pinnedList = enriched.filter((d) => d.isPinned);
  const regularList = enriched
    .filter((d) => !d.isPinned)
    .sort((a, b) => (b.date ?? b.lastMessageDate ?? 0) - (a.date ?? a.lastMessageDate ?? 0));

  return [...pinnedList, ...regularList];
}
