import bigInt from 'big-integer';
import {Api, TelegramClient} from 'teleproto';

export interface AdminedChannelOption {
  id: string;
  title: string;
  username?: string;
  participantsCount?: number;
}

export interface ProfileColorOption {
  id: number;
  label: string;
  hex: string;
}

export const TELEGRAM_PROFILE_COLORS: ProfileColorOption[] = [
  {id: 0, label: 'Красный', hex: '#E17076'},
  {id: 1, label: 'Оранжевый', hex: '#FAA774'},
  {id: 2, label: 'Фиолетовый', hex: '#A695E7'},
  {id: 3, label: 'Зелёный', hex: '#7BC862'},
  {id: 4, label: 'Бирюзовый', hex: '#6EC9CB'},
  {id: 5, label: 'Синий', hex: '#65AADD'},
  {id: 6, label: 'Розовый', hex: '#EE7AAE'},
];

export const QUICK_EMOJI_STATUS_PRESETS: Array<{docId: string; emoji: string; label: string}> = [
  {docId: '5350365180619822971', emoji: '⚡', label: 'На связи'},
  {docId: '5361541512922415666', emoji: '🌙', label: 'Ночь / Сон'},
  {docId: '5282843764451195532', emoji: '🎧', label: 'Слушаю музыку'},
  {docId: '5330005116262614908', emoji: '💻', label: 'Работаю'},
  {docId: '5440660757194744323', emoji: '🔥', label: 'Занят'},
];

export async function fetchMyAdminedChannels(
  client: TelegramClient
): Promise<AdminedChannelOption[]> {
  const byId = new Map<string, AdminedChannelOption>();

  try {
    const res = await client.invoke(new Api.channels.GetAdminedPublicChannels({}));
    for (const chat of res.chats ?? []) {
      if (chat instanceof Api.Channel && chat.broadcast) {
        const id = `-100${chat.id.toString()}`;
        byId.set(id, {
          id,
          title: chat.title,
          username: chat.username || undefined,
          participantsCount: chat.participantsCount,
        });
      }
    }
  } catch {
    // ignore public channel lookup error and fall back to dialogs
  }

  try {
    const dialogs = await client.getDialogs({limit: 120});
    for (const d of dialogs) {
      const entity = d.entity;
      if (
        entity instanceof Api.Channel &&
        entity.broadcast &&
        (entity.creator || entity.adminRights)
      ) {
        const id = `-100${entity.id.toString()}`;
        if (!byId.has(id)) {
          byId.set(id, {
            id,
            title: entity.title,
            username: entity.username || undefined,
            participantsCount: entity.participantsCount,
          });
        }
      }
    }
  } catch {
    // ignore dialogs fallback error
  }

  return Array.from(byId.values());
}

export async function updateMyPersonalChannel(
  client: TelegramClient,
  channelId: string | null
): Promise<void> {
  if (!channelId) {
    await client.invoke(
      new Api.account.UpdatePersonalChannel({
        channel: new Api.InputChannelEmpty(),
      })
    );
    return;
  }
  let inputPeer: Api.TypeInputPeer | null = null;
  if (/^-?\d+$/.test(channelId)) {
    try {
      inputPeer = await client.getInputEntity(bigInt(channelId));
    } catch {
      inputPeer = null;
    }
  }
  if (!inputPeer) {
    inputPeer = await client.getInputEntity(
      channelId as Parameters<TelegramClient['getInputEntity']>[0]
    );
  }
  if (!(inputPeer instanceof Api.InputPeerChannel)) {
    throw new Error('Выберите канал из списка');
  }
  await client.invoke(
    new Api.account.UpdatePersonalChannel({
      channel: new Api.InputChannel({
        channelId: inputPeer.channelId,
        accessHash: inputPeer.accessHash,
      }),
    })
  );
}

export async function updateMyEmojiStatus(
  client: TelegramClient,
  documentId: string | null
): Promise<void> {
  if (!documentId) {
    await client.invoke(
      new Api.account.UpdateEmojiStatus({
        emojiStatus: new Api.EmojiStatusEmpty(),
      })
    );
    return;
  }
  await client.invoke(
    new Api.account.UpdateEmojiStatus({
      emojiStatus: new Api.EmojiStatus({
        documentId: bigInt(documentId),
      }),
    })
  );
}

export async function updateMyProfileColor(
  client: TelegramClient,
  colorId: number,
  forProfile = false
): Promise<void> {
  await client.invoke(
    new Api.account.UpdateColor({
      forProfile,
      color: new Api.PeerColor({color: colorId}),
    })
  );
}
