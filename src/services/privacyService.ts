import {Api, TelegramClient} from 'teleproto';
import {telegramService} from './telegramClient';

export type PrivacySettingKey =
  | 'lastSeen'
  | 'phoneNumber'
  | 'profilePhoto'
  | 'calls'
  | 'invites'
  | 'forwards';

export type PrivacyMode = 'everybody' | 'contacts' | 'nobody';

export interface PrivacyUserRef {
  id: string;
  name: string;
  username?: string;
}

export interface PrivacySettingValue {
  mode: PrivacyMode;
  hasExceptions: boolean;
  exceptionCount: number;
  allowUsers: PrivacyUserRef[];
  disallowUsers: PrivacyUserRef[];
}

export type PrivacySettingsMap = Record<PrivacySettingKey, PrivacySettingValue>;

export const PRIVACY_SETTING_META: Array<{
  key: PrivacySettingKey;
  title: string;
  subtitle: string;
  createKey: () => Api.TypeInputPrivacyKey;
}> = [
  {
    key: 'lastSeen',
    title: 'Последняя активность',
    subtitle: 'Кто видит, когда вы были в сети',
    createKey: () => new Api.InputPrivacyKeyStatusTimestamp(),
  },
  {
    key: 'phoneNumber',
    title: 'Номер телефона',
    subtitle: 'Кто видит ваш номер телефона',
    createKey: () => new Api.InputPrivacyKeyPhoneNumber(),
  },
  {
    key: 'profilePhoto',
    title: 'Фотографии профиля',
    subtitle: 'Кто видит ваши аватары',
    createKey: () => new Api.InputPrivacyKeyProfilePhoto(),
  },
  {
    key: 'calls',
    title: 'Звонки',
    subtitle: 'Кто может вам звонить',
    createKey: () => new Api.InputPrivacyKeyPhoneCall(),
  },
  {
    key: 'invites',
    title: 'Приглашения в группы',
    subtitle: 'Кто может добавлять вас в чаты и каналы',
    createKey: () => new Api.InputPrivacyKeyChatInvite(),
  },
  {
    key: 'forwards',
    title: 'Пересылка сообщений',
    subtitle: 'Кто может ссылаться на ваш профиль при пересылке',
    createKey: () => new Api.InputPrivacyKeyForwards(),
  },
];

export const PRIVACY_MODE_LABELS: Record<PrivacyMode, string> = {
  everybody: 'Все',
  contacts: 'Мои контакты',
  nobody: 'Никто',
};

function formatApiUser(u: unknown): PrivacyUserRef | null {
  if (!u || typeof u !== 'object' || !('id' in u) || u.id === undefined) {
    return null;
  }
  const user = u as {
    id: {toString(): string};
    firstName?: string;
    lastName?: string;
    username?: string;
    deleted?: boolean;
  };
  const id = user.id.toString();
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
  const name =
    fullName || (user.username ? `@${user.username}` : user.deleted ? 'Удалённый аккаунт' : `ID ${id}`);
  return {
    id,
    name,
    username: user.username || undefined,
  };
}

function buildUserMap(users: unknown[] | undefined): Map<string, PrivacyUserRef> {
  const map = new Map<string, PrivacyUserRef>();
  if (!Array.isArray(users)) return map;
  for (const u of users) {
    const ref = formatApiUser(u);
    if (ref) {
      map.set(ref.id, ref);
      telegramService.registerEntity(ref.id, u);
    }
  }
  return map;
}

function parsePrivacyRules(
  rules: Api.TypePrivacyRule[],
  userMap?: Map<string, PrivacyUserRef>
): PrivacySettingValue {
  let mode: PrivacyMode = 'everybody';
  let hasBaseRule = false;
  let chatExceptionCount = 0;
  const allowIds = new Set<string>();
  const disallowIds = new Set<string>();

  for (const rule of rules) {
    if (!hasBaseRule) {
      if (rule instanceof Api.PrivacyValueAllowAll) {
        mode = 'everybody';
        hasBaseRule = true;
        continue;
      }
      if (rule instanceof Api.PrivacyValueAllowContacts) {
        mode = 'contacts';
        hasBaseRule = true;
        continue;
      }
      if (rule instanceof Api.PrivacyValueDisallowAll) {
        mode = 'nobody';
        hasBaseRule = true;
        continue;
      }
    }
    if (rule instanceof Api.PrivacyValueAllowUsers) {
      for (const uid of rule.users) {
        allowIds.add(uid.toString());
      }
    } else if (rule instanceof Api.PrivacyValueDisallowUsers) {
      for (const uid of rule.users) {
        disallowIds.add(uid.toString());
      }
    } else if (
      rule instanceof Api.PrivacyValueAllowChatParticipants ||
      rule instanceof Api.PrivacyValueDisallowChatParticipants
    ) {
      chatExceptionCount += rule.chats.length;
    }
  }

  const allowUsers = Array.from(allowIds).map(
    (id) => userMap?.get(id) ?? {id, name: `Пользователь ${id}`}
  );
  const disallowUsers = Array.from(disallowIds).map(
    (id) => userMap?.get(id) ?? {id, name: `Пользователь ${id}`}
  );
  const exceptionCount = allowUsers.length + disallowUsers.length + chatExceptionCount;

  return {
    mode,
    hasExceptions: exceptionCount > 0,
    exceptionCount,
    allowUsers,
    disallowUsers,
  };
}

function emptyPrivacyValue(mode: PrivacyMode): PrivacySettingValue {
  return {
    mode,
    hasExceptions: false,
    exceptionCount: 0,
    allowUsers: [],
    disallowUsers: [],
  };
}

async function resolveInputUsers(
  client: TelegramClient,
  userIds: string[]
): Promise<Api.TypeInputUser[]> {
  const result: Api.TypeInputUser[] = [];
  for (const id of userIds) {
    try {
      const entity = await client.getInputEntity(id);
      if (entity instanceof Api.InputPeerUser) {
        result.push(new Api.InputUser({userId: entity.userId, accessHash: entity.accessHash}));
      } else if (entity instanceof Api.InputPeerSelf) {
        result.push(new Api.InputUserSelf());
      }
    } catch {
      // Try resolving via cached raw entity
      try {
        const raw = telegramService.resolvePeer(id);
        const entity = await client.getInputEntity(
          raw as Parameters<TelegramClient['getInputEntity']>[0]
        );
        if (entity instanceof Api.InputPeerUser) {
          result.push(new Api.InputUser({userId: entity.userId, accessHash: entity.accessHash}));
        }
      } catch {
        // skip unresolvable user
      }
    }
  }
  return result;
}

export async function fetchAllPrivacySettings(): Promise<PrivacySettingsMap> {
  const client = telegramService.getRawClient();
  if (!client) {
    throw new Error('Клиент не подключён');
  }
  await telegramService.ensureConnected();

  const defaults: PrivacySettingsMap = {
    lastSeen: emptyPrivacyValue('everybody'),
    phoneNumber: emptyPrivacyValue('contacts'),
    profilePhoto: emptyPrivacyValue('everybody'),
    calls: emptyPrivacyValue('everybody'),
    invites: emptyPrivacyValue('everybody'),
    forwards: emptyPrivacyValue('everybody'),
  };

  const results = await Promise.allSettled(
    PRIVACY_SETTING_META.map(async (item) => {
      const res = await client.invoke(
        new Api.account.GetPrivacy({key: item.createKey()})
      );
      const userMap = buildUserMap(res.users);
      return {
        key: item.key,
        value: parsePrivacyRules(res.rules ?? [], userMap),
      };
    })
  );

  for (const r of results) {
    if (r.status === 'fulfilled') {
      defaults[r.value.key] = r.value.value;
    }
  }

  return defaults;
}

export async function fetchPrivacyContacts(): Promise<PrivacyUserRef[]> {
  const client = telegramService.getRawClient();
  if (!client) {
    return [];
  }
  await telegramService.ensureConnected();

  const map = new Map<string, PrivacyUserRef>();

  try {
    const res = await client.invoke(new Api.contacts.GetContacts({hash: 0 as unknown as Api.long}));
    if (res instanceof Api.contacts.Contacts && Array.isArray(res.users)) {
      for (const u of res.users) {
        if (u instanceof Api.User && !u.bot && !u.deleted && !u.self) {
          const ref = formatApiUser(u);
          if (ref) {
            map.set(ref.id, ref);
            telegramService.registerEntity(ref.id, u);
          }
        }
      }
    }
  } catch {
    // fallback to dialogs below
  }

  try {
    const dialogs = await telegramService.getDialogs(80);
    for (const d of dialogs) {
      if (d.isUser && !d.isBot && !d.isSaved && !d.isGroup && !d.isChannel) {
        if (!map.has(d.id)) {
          map.set(d.id, {
            id: d.id,
            name: d.title,
            username: d.username || undefined,
          });
        }
      }
    }
  } catch {
    // ignore
  }

  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

export async function updatePrivacySetting(
  settingKey: PrivacySettingKey,
  mode: PrivacyMode,
  options?: {
    allowUserIds?: string[];
    disallowUserIds?: string[];
  }
): Promise<PrivacySettingValue> {
  const client = telegramService.getRawClient();
  if (!client) {
    throw new Error('Клиент не подключён');
  }
  await telegramService.ensureConnected();

  const meta = PRIVACY_SETTING_META.find((m) => m.key === settingKey);
  if (!meta) {
    throw new Error('Неизвестная настройка приватности');
  }

  const rules: Api.TypeInputPrivacyRule[] = [];

  if (options?.allowUserIds && options.allowUserIds.length > 0 && mode !== 'everybody') {
    const allowUsers = await resolveInputUsers(client, options.allowUserIds);
    if (allowUsers.length > 0) {
      rules.push(new Api.InputPrivacyValueAllowUsers({users: allowUsers}));
    }
  }

  if (options?.disallowUserIds && options.disallowUserIds.length > 0 && mode !== 'nobody') {
    const disallowUsers = await resolveInputUsers(client, options.disallowUserIds);
    if (disallowUsers.length > 0) {
      rules.push(new Api.InputPrivacyValueDisallowUsers({users: disallowUsers}));
    }
  }

  const baseRule: Api.TypeInputPrivacyRule =
    mode === 'everybody'
      ? new Api.InputPrivacyValueAllowAll()
      : mode === 'contacts'
        ? new Api.InputPrivacyValueAllowContacts()
        : new Api.InputPrivacyValueDisallowAll();
  rules.push(baseRule);

  const res = await client.invoke(
    new Api.account.SetPrivacy({
      key: meta.createKey(),
      rules,
    })
  );
  const userMap = buildUserMap(res.users);
  return parsePrivacyRules(res.rules ?? [], userMap);
}
