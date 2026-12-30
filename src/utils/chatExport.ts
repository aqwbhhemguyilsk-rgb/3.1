import type {ChatDialog, ChatMessage, UserProfile} from '../types/telegram';
import {saveBlobUniversal, type SaveFileResult} from './native';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateTime(unixSeconds: number): string {
  const safe = Number.isFinite(unixSeconds) && unixSeconds > 0 ? unixSeconds * 1000 : Date.now();
  const d = new Date(safe);
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function formatFileDate(now = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function sanitizeChatFileName(title: string): string {
  const cleaned = title
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || 'chat';
}

function formatUserLabel(
  name: string | undefined,
  username: string | undefined,
  fallback: string
): string {
  const cleanName = (name || '').trim();
  const cleanUser = (username || '').trim().replace(/^@+/, '');
  if (cleanName && cleanUser) return `${cleanName} (@${cleanUser})`;
  if (cleanUser) return `@${cleanUser}`;
  if (cleanName) return cleanName;
  return fallback;
}

function formatMediaLabel(msg: ChatMessage): string {
  const media = msg.media;
  if (!media) return '';
  switch (media.type) {
    case 'photo':
      return '[Фото]';
    case 'video':
      return media.isRound ? '[Видеосообщение]' : '[Видео]';
    case 'voice':
      return '[Голосовое сообщение]';
    case 'audio': {
      const label = [media.performer, media.title].filter(Boolean).join(' — ') || media.fileName;
      return label ? `[Аудио: ${label}]` : '[Аудио]';
    }
    case 'sticker':
      return '[Стикер]';
    case 'document':
      return media.fileName ? `[Файл: ${media.fileName}]` : '[Файл]';
    default:
      return media.fileName ? `[Вложение: ${media.fileName}]` : '[Вложение]';
  }
}

function formatRichContentLabel(msg: ChatMessage): string {
  const rich = msg.richMedia;
  if (!rich) return '';
  switch (rich.kind) {
    case 'geo':
      return `[Геолокация: ${rich.lat.toFixed(5)}, ${rich.lng.toFixed(5)}]`;
    case 'venue':
      return `[Место: ${rich.title}${rich.address ? ` — ${rich.address}` : ''}]`;
    case 'poll':
      return `[Опрос: ${rich.question}]`;
    case 'contact':
      return `[Контакт: ${rich.firstName}${rich.lastName ? ` ${rich.lastName}` : ''} (${rich.phoneNumber})]`;
    case 'dice':
      return `[Бросок ${rich.emoticon}: ${rich.value}]`;
    case 'story':
      return '[История]';
    case 'webpage':
      return rich.url ? `[Ссылка: ${rich.url}]` : '';
    case 'invoice':
      return rich.title ? `[Счёт: ${rich.title}]` : '[Счёт]';
    case 'game':
      return rich.title ? `[Игра: ${rich.title}]` : '[Игра]';
    case 'paidMedia':
      return `[Платный контент: ${rich.starsAmount} ★]`;
    case 'giveaway':
      return rich.isResults ? '[Результаты розыгрыша]' : '[Розыгрыш]';
    case 'todo':
      return rich.title ? `[Список: ${rich.title}]` : '[Список]';
    case 'newFormat':
      if (msg.text && msg.text.trim()) return '';
      return rich.label ? `[${rich.label}]` : '';
    default:
      return '';
  }
}

export function buildChatExportText(
  dialog: ChatDialog,
  messages: ChatMessage[],
  currentUser?: UserProfile | null
): string {
  const sorted = [...messages].sort((a, b) => a.date - b.date || a.id - b.id);
  const myFullName = currentUser
    ? [currentUser.firstName, currentUser.lastName].filter(Boolean).join(' ').trim()
    : '';
  const myLabel = formatUserLabel(myFullName, currentUser?.username, 'Вы');
  const peerLabel = formatUserLabel(dialog.title, dialog.username, 'Собеседник');

  const lines: string[] = [
    `Чат: ${peerLabel}`,
    `Всего сообщений: ${sorted.length}`,
    `Дата выгрузки: ${formatDateTime(Math.floor(Date.now() / 1000))}`,
    '========================================',
    '',
  ];

  for (const msg of sorted) {
    const timestamp = formatDateTime(msg.date);
    const sender = msg.out
      ? myLabel
      : formatUserLabel(msg.senderName || dialog.title, dialog.username, peerLabel);

    const parts: string[] = [];
    if (msg.isDeleted) {
      parts.push('[Удалено]');
    }
    if (msg.serviceAction?.text) {
      parts.push(`[Системное] ${msg.serviceAction.text}`);
    }
    const mediaLabel = formatMediaLabel(msg);
    if (mediaLabel) {
      parts.push(mediaLabel);
    }
    const richLabel = formatRichContentLabel(msg);
    if (richLabel) {
      parts.push(richLabel);
    }
    const text = (msg.text || '').trim();
    if (text && !parts.includes(text)) {
      parts.push(text);
    }

    const body = parts.length > 0 ? parts.join(' ') : '[Пустое сообщение]';
    lines.push(`[${timestamp}] ${sender}: ${body}`);
  }

  return `${lines.join('\n')}\n`;
}

export async function downloadChatExportFile(
  dialog: ChatDialog,
  messages: ChatMessage[],
  currentUser?: UserProfile | null
): Promise<SaveFileResult> {
  const content = buildChatExportText(dialog, messages, currentUser);
  const blob = new Blob([content], {type: 'text/plain;charset=utf-8'});
  const safeName = sanitizeChatFileName(dialog.username || dialog.title);
  const fileName = `chat_${safeName}_${formatFileDate()}.txt`;
  return saveBlobUniversal(blob, fileName);
}

export interface ChatExportItem {
  id: number;
  date: number;
  out: boolean;
  senderLabel?: string;
  text: string;
  mediaLabel?: string;
  isService?: boolean;
}

export interface ChatExportOptions {
  isPartial?: boolean;
  totalCount?: number | null;
}

export function buildChatExportTextFromItems(
  dialog: ChatDialog,
  items: ChatExportItem[],
  currentUser?: UserProfile | null,
  options?: ChatExportOptions
): string {
  const sorted = [...items].sort((a, b) => a.date - b.date || a.id - b.id);
  const myFullName = currentUser
    ? [currentUser.firstName, currentUser.lastName].filter(Boolean).join(' ').trim()
    : '';
  const myLabel = formatUserLabel(myFullName, currentUser?.username, 'Вы');
  const peerLabel = formatUserLabel(dialog.title, dialog.username, 'Собеседник');

  const lines: string[] = [
    `Чат: ${peerLabel}`,
    `Сохранено сообщений: ${sorted.length}${
      options?.totalCount && options.totalCount > sorted.length
        ? ` (из ~${options.totalCount})`
        : ''
    }`,
  ];
  if (options?.isPartial) {
    lines.push('Статус: неполная выгрузка (остановлено пользователем)');
  }
  lines.push(
    `Дата выгрузки: ${formatDateTime(Math.floor(Date.now() / 1000))}`,
    '========================================',
    ''
  );

  for (const item of sorted) {
    const timestamp = formatDateTime(item.date);
    const sender = item.out
      ? myLabel
      : item.senderLabel || peerLabel;

    const parts: string[] = [];
    if (item.isService) {
      parts.push('[Системное]');
    }
    if (item.mediaLabel) {
      parts.push(item.mediaLabel);
    }
    const text = (item.text || '').trim();
    if (text && !parts.includes(text)) {
      parts.push(text);
    }

    const body = parts.length > 0 ? parts.join(' ') : '[Пустое сообщение]';
    lines.push(`[${timestamp}] ${sender}: ${body}`);
  }

  return `${lines.join('\n')}\n`;
}

export async function downloadChatExportItemsFile(
  dialog: ChatDialog,
  items: ChatExportItem[],
  currentUser?: UserProfile | null,
  options?: ChatExportOptions
): Promise<SaveFileResult> {
  const content = buildChatExportTextFromItems(dialog, items, currentUser, options);
  const blob = new Blob([content], {type: 'text/plain;charset=utf-8'});
  const safeName = sanitizeChatFileName(dialog.username || dialog.title);
  const suffix = options?.isPartial ? '_partial' : '';
  const fileName = `chat_${safeName}${suffix}_${formatFileDate()}.txt`;
  return saveBlobUniversal(blob, fileName);
}
