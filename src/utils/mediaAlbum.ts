import type {ChatMessage} from '../types/telegram';
import {telegramService} from '../services/telegramClient';
import {Capacitor} from '@capacitor/core';

export function getMessageGroupedId(msg: ChatMessage): string | null {
  const raw = msg.rawMessage as {groupedId?: unknown} | undefined;
  if (!raw || raw.groupedId === undefined || raw.groupedId === null) return null;
  const s = String(raw.groupedId).trim();
  if (!s || s === '0') return null;
  return s;
}

export function getAlbumPhotosForMessage(
  target: ChatMessage,
  allMessages: ChatMessage[]
): ChatMessage[] {
  const gid = getMessageGroupedId(target);
  if (!gid) {
    return target.media?.type === 'photo' ? [target] : [];
  }
  const matches = allMessages.filter(
    (m) =>
      m.chatId === target.chatId &&
      m.media?.type === 'photo' &&
      Boolean(m.rawMessage) &&
      getMessageGroupedId(m) === gid
  );
  if (matches.length === 0) {
    return target.media?.type === 'photo' ? [target] : [];
  }
  return matches.sort((a, b) => a.id - b.id);
}

export function buildAlbumPhotosMap(messages: ChatMessage[]): Map<string, ChatMessage[]> {
  const map = new Map<string, ChatMessage[]>();
  for (const m of messages) {
    if (m.media?.type !== 'photo' || !m.rawMessage) continue;
    const gid = getMessageGroupedId(m);
    if (!gid) continue;
    const key = `${m.chatId}:${gid}`;
    const list = map.get(key);
    if (list) {
      list.push(m);
    } else {
      map.set(key, [m]);
    }
  }
  for (const list of map.values()) {
    if (list.length > 1) {
      list.sort((a, b) => a.id - b.id);
    }
  }
  return map;
}

export function pluralFilesRu(count: number): string {
  const mod100 = Math.abs(count) % 100;
  const mod10 = mod100 % 10;
  if (mod100 >= 11 && mod100 <= 14) return `${count} файлов`;
  if (mod10 === 1) return `${count} файл`;
  if (mod10 >= 2 && mod10 <= 4) return `${count} файла`;
  return `${count} файлов`;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export async function downloadMultiplePhotos(
  items: ChatMessage[],
  onProgress?: (done: number, total: number) => void
): Promise<{ok: number; failed: number; summary: string}> {
  const valid = items.filter((m) => m.media?.type === 'photo' && Boolean(m.rawMessage));
  const total = valid.length;
  if (total === 0) {
    return {ok: 0, failed: 0, summary: 'Нет доступных фотографий для скачивания'};
  }
  if (total === 1) {
    onProgress?.(0, 1);
    const res = await telegramService.downloadOriginalPhoto(valid[0]);
    onProgress?.(1, 1);
    return {ok: res.ok ? 1 : 0, failed: res.ok ? 0 : 1, summary: res.message};
  }

  const delayBetween = Capacitor.isNativePlatform() ? 80 : 220;
  let ok = 0;
  let failed = 0;

  for (let i = 0; i < total; i++) {
    onProgress?.(i, total);
    try {
      const res = await telegramService.downloadOriginalPhoto(valid[i]);
      if (res.ok) ok += 1;
      else failed += 1;
    } catch {
      failed += 1;
    }
    onProgress?.(i + 1, total);
    if (i < total - 1) {
      await waitMs(delayBetween);
    }
  }

  const summary =
    failed === 0
      ? `Сохранено ${ok} фото`
      : ok === 0
        ? 'Не удалось скачать фотографии'
        : `Сохранено ${ok} из ${total} фото`;
  return {ok, failed, summary};
}

export async function downloadMultipleMedia(
  items: ChatMessage[],
  onProgress?: (done: number, total: number) => void
): Promise<{ok: number; failed: number; summary: string}> {
  const valid = items.filter((m) => Boolean(m.hasDownloadableMedia && m.rawMessage));
  const total = valid.length;
  if (total === 0) {
    return {ok: 0, failed: 0, summary: 'Нет файлов для скачивания'};
  }
  if (total === 1) {
    onProgress?.(0, 1);
    const res = await telegramService.triggerDownload(valid[0]);
    onProgress?.(1, 1);
    return {ok: res.ok ? 1 : 0, failed: res.ok ? 0 : 1, summary: res.message};
  }

  const delayBetween = Capacitor.isNativePlatform() ? 80 : 220;
  let ok = 0;
  let failed = 0;

  for (let i = 0; i < total; i++) {
    onProgress?.(i, total);
    try {
      const res = await telegramService.triggerDownload(valid[i]);
      if (res.ok) ok += 1;
      else failed += 1;
    } catch {
      failed += 1;
    }
    onProgress?.(i + 1, total);
    if (i < total - 1) {
      await waitMs(delayBetween);
    }
  }

  const summary =
    failed === 0
      ? `Сохранено ${pluralFilesRu(ok)}`
      : ok === 0
        ? 'Не удалось скачать файлы'
        : `Сохранено ${ok} из ${total}`;
  return {ok, failed, summary};
}
