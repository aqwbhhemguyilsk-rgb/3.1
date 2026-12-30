import {Api, TelegramClient} from 'teleproto';
import bigInt from 'big-integer';

export type ChatSearchFilterType =
  | 'all'
  | 'photos'
  | 'videos'
  | 'files'
  | 'links'
  | 'voice';

export interface SearchChatMessagesResult {
  messages: Api.Message[];
  count: number;
  users?: Api.TypeUser[];
  chats?: Api.TypeChat[];
}

/**
 * Loads messages from official Telegram Saved Messages (Api.InputPeerSelf).
 */
export async function loadSavedMessages(
  client: TelegramClient,
  limit = 40,
  offsetId = 0
): Promise<Api.Message[]> {
  const result = await client.invoke(
    new Api.messages.GetHistory({
      peer: new Api.InputPeerSelf(),
      offsetId,
      offsetDate: 0,
      addOffset: 0,
      limit,
      maxId: 0,
      minId: 0,
      hash: bigInt.zero,
    })
  );

  if (
    result instanceof Api.messages.Messages ||
    result instanceof Api.messages.MessagesSlice ||
    result instanceof Api.messages.ChannelMessages
  ) {
    return result.messages.filter((m): m is Api.Message => m instanceof Api.Message);
  }
  return [];
}

/**
 * Forwards one or more messages directly to Saved Messages (Api.InputPeerSelf).
 */
export async function forwardToSavedMessages(
  client: TelegramClient,
  fromPeer: Api.TypeInputPeer,
  messageIds: number[]
): Promise<Api.Message[]> {
  if (!messageIds.length) return [];
  const randomIds = messageIds.map(() =>
    bigInt(Math.floor(Math.random() * 1_000_000_000_000))
      .multiply(bigInt(1_000_000))
      .add(bigInt(Math.floor(Math.random() * 1_000_000)))
  );

  const updates = await client.invoke(
    new Api.messages.ForwardMessages({
      fromPeer,
      id: messageIds,
      randomId: randomIds,
      toPeer: new Api.InputPeerSelf(),
      silent: true,
    })
  );

  const extracted: Api.Message[] = [];
  if (
    updates instanceof Api.Updates ||
    updates instanceof Api.UpdatesCombined
  ) {
    for (const u of updates.updates) {
      if (
        (u instanceof Api.UpdateNewMessage ||
          u instanceof Api.UpdateNewChannelMessage) &&
        u.message instanceof Api.Message
      ) {
        extracted.push(u.message);
      }
    }
  }
  return extracted;
}

/**
 * Builds the MTProto message filter object for Api.messages.Search.
 */
function buildSearchFilter(filterType: ChatSearchFilterType): Api.TypeMessagesFilter {
  switch (filterType) {
    case 'photos':
      return new Api.InputMessagesFilterPhotos();
    case 'videos':
      return new Api.InputMessagesFilterVideo();
    case 'files':
      return new Api.InputMessagesFilterDocument();
    case 'links':
      return new Api.InputMessagesFilterUrl();
    case 'voice':
      return new Api.InputMessagesFilterVoice();
    case 'all':
    default:
      return new Api.InputMessagesFilterEmpty();
  }
}

/**
 * Searches messages inside any chat (including Saved Messages via InputPeerSelf)
 * using official Api.messages.Search with text query and/or media filter.
 */
export async function searchMessagesInChat(
  client: TelegramClient,
  peer: Api.TypeInputPeer,
  query: string,
  filterType: ChatSearchFilterType = 'all',
  limit = 50,
  offsetId = 0
): Promise<SearchChatMessagesResult> {
  const cleanQuery = query.trim();
  if (!cleanQuery && filterType === 'all') {
    return {messages: [], count: 0};
  }

  const res = await client.invoke(
    new Api.messages.Search({
      peer,
      q: cleanQuery,
      filter: buildSearchFilter(filterType),
      minDate: 0,
      maxDate: 0,
      offsetId,
      addOffset: 0,
      limit,
      maxId: 0,
      minId: 0,
      hash: bigInt.zero,
    })
  );

  if (
    res instanceof Api.messages.Messages ||
    res instanceof Api.messages.MessagesSlice ||
    res instanceof Api.messages.ChannelMessages
  ) {
    const messages = res.messages.filter(
      (m): m is Api.Message => m instanceof Api.Message
    );
    const count = 'count' in res && typeof res.count === 'number' ? res.count : messages.length;
    const users = 'users' in res && Array.isArray(res.users) ? res.users : undefined;
    const chats = 'chats' in res && Array.isArray(res.chats) ? res.chats : undefined;
    return {messages, count, users, chats};
  }

  return {messages: [], count: 0};
}
