import type {AccountDialogFilter, ChatDialog} from '../types/telegram';

export const MAX_FOLDER_TITLE_LENGTH = 12;

export const FOLDER_EMOJI_PRESETS = [
  '',
  '💬',
  '👤',
  '👥',
  '📢',
  '🤖',
  '⭐',
  '💼',
  '🎮',
  '📚',
  '🔥',
  '📁',
] as const;

export type FolderPresetId =
  | 'bots'
  | 'contacts'
  | 'people'
  | 'groups'
  | 'channels';

export const FOLDER_PRESETS: ReadonlyArray<{
  id: FolderPresetId;
  label: string;
  defaultTitle: string;
  emoticon: string;
  flags: Pick<
    AccountDialogFilter,
    'contacts' | 'nonContacts' | 'groups' | 'broadcasts' | 'bots'
  >;
}> = [
  {
    id: 'bots',
    label: 'Только боты',
    defaultTitle: 'Боты',
    emoticon: '🤖',
    flags: {contacts: false, nonContacts: false, groups: false, broadcasts: false, bots: true},
  },
  {
    id: 'contacts',
    label: 'Только контакты',
    defaultTitle: 'Контакты',
    emoticon: '👤',
    flags: {contacts: true, nonContacts: false, groups: false, broadcasts: false, bots: false},
  },
  {
    id: 'people',
    label: 'С людьми',
    defaultTitle: 'Личные',
    emoticon: '💬',
    flags: {contacts: true, nonContacts: true, groups: false, broadcasts: false, bots: false},
  },
  {
    id: 'groups',
    label: 'Только группы',
    defaultTitle: 'Группы',
    emoticon: '👥',
    flags: {contacts: false, nonContacts: false, groups: true, broadcasts: false, bots: false},
  },
  {
    id: 'channels',
    label: 'Только каналы',
    defaultTitle: 'Каналы',
    emoticon: '📢',
    flags: {contacts: false, nonContacts: false, groups: false, broadcasts: true, bots: false},
  },
];

export function matchesDialogFilter(
  d: ChatDialog,
  filter: AccountDialogFilter
): boolean {
  const pinnedSet = new Set(filter.pinnedPeerKeys);
  const includeSet = new Set(filter.includePeerKeys);
  const excludeSet = new Set(filter.excludePeerKeys);

  // Explicit excludes always take precedence in standard DialogFilter
  if (!filter.isChatlist && excludeSet.has(d.peerKey)) {
    return false;
  }

  // Explicitly pinned or included peers always belong to the folder
  if (pinnedSet.has(d.peerKey) || includeSet.has(d.peerKey)) {
    return true;
  }

  // Shared chatlist folders contain only pinnedPeers / includePeers
  if (filter.isChatlist) {
    return false;
  }

  // Flag-based exclusions
  if (filter.excludeArchived && d.isArchived) return false;
  if (filter.excludeRead && d.unreadCount === 0 && !d.unreadMark) return false;
  if (filter.excludeMuted && d.isMuted) return false;

  // Flag-based inclusions
  if (d.isBot) return filter.bots;
  if (d.isUser) {
    return d.isContact ? filter.contacts : filter.nonContacts;
  }
  if (d.isGroup) return filter.groups;
  if (d.isChannel) return filter.broadcasts;

  return false;
}

export function getNextDialogFilterId(existing: AccountDialogFilter[]): number {
  const used = new Set(existing.map((f) => f.id));
  for (let id = 2; id <= 255; id += 1) {
    if (!used.has(id)) return id;
  }
  return 2;
}

export function hasAnyFilterInclusion(filter: AccountDialogFilter): boolean {
  return Boolean(
    filter.contacts ||
      filter.nonContacts ||
      filter.groups ||
      filter.broadcasts ||
      filter.bots ||
      filter.includePeerKeys.length > 0 ||
      filter.pinnedPeerKeys.length > 0
  );
}

export function createEmptyDialogFilter(id: number): AccountDialogFilter {
  return {
    id,
    title: '',
    emoticon: '',
    isChatlist: false,
    pinnedPeerKeys: [],
    includePeerKeys: [],
    excludePeerKeys: [],
    contacts: false,
    nonContacts: false,
    groups: false,
    broadcasts: false,
    bots: false,
    excludeMuted: false,
    excludeRead: false,
    excludeArchived: false,
  };
}

export function sanitizeFolderTitle(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_FOLDER_TITLE_LENGTH);
}

export function describeDialogFilter(filter: AccountDialogFilter): string {
  if (filter.isChatlist) {
    const total = new Set([...filter.pinnedPeerKeys, ...filter.includePeerKeys]).size;
    return total > 0 ? `Общая папка · ${total} чатов` : 'Общая папка (по ссылке)';
  }
  const parts: string[] = [];
  if (filter.contacts && filter.nonContacts) {
    parts.push('Люди');
  } else if (filter.contacts) {
    parts.push('Контакты');
  } else if (filter.nonContacts) {
    parts.push('Не контакты');
  }
  if (filter.groups) parts.push('Группы');
  if (filter.broadcasts) parts.push('Каналы');
  if (filter.bots) parts.push('Боты');
  const explicitCount = new Set([
    ...filter.pinnedPeerKeys,
    ...filter.includePeerKeys,
  ]).size;
  if (explicitCount > 0) {
    parts.push(`+${explicitCount}`);
  }
  if (parts.length === 0) return 'Пустая папка';
  return parts.join(', ');
}

export function getDialogTypeLabel(d: ChatDialog): string {
  if (d.isSaved) return 'Избранное';
  if (d.isBot) return 'Бот';
  if (d.isGroup) return 'Группа';
  if (d.isChannel) return 'Канал';
  if (d.isContact) return 'Контакт';
  return 'Личный';
}

export function countMatchingDialogs(
  dialogs: ChatDialog[],
  filter: AccountDialogFilter
): number {
  let count = 0;
  for (const d of dialogs) {
    if (matchesDialogFilter(d, filter)) count += 1;
  }
  return count;
}

export function isPresetActive(
  filter: AccountDialogFilter,
  presetId: FolderPresetId
): boolean {
  const preset = FOLDER_PRESETS.find((p) => p.id === presetId);
  if (!preset) return false;
  return (
    filter.contacts === preset.flags.contacts &&
    filter.nonContacts === preset.flags.nonContacts &&
    filter.groups === preset.flags.groups &&
    filter.broadcasts === preset.flags.broadcasts &&
    filter.bots === preset.flags.bots
  );
}
