import bigInt from 'big-integer';
import {Api, TelegramClient} from 'teleproto';
import {CustomFile} from 'teleproto/client/uploads';
import {hasChatAdminRights} from '../utils/chatPermissions';
import {
  CUSTOM_REACTION_PREFIX,
  parseChatAvailableReactions,
  setCachedChatAllowedReactions,
  translateReactionError,
} from './reactionsService';

export interface CreateGroupResult {
  id: string;
  title: string;
  isChannel: boolean;
  isForum: boolean;
  entity: unknown;
  missingInviteesCount?: number;
}

export interface ForumTopicItem {
  id: number;
  title: string;
  iconColor: number;
  iconEmojiId?: string;
  topMessage: number;
  unreadCount: number;
  closed: boolean;
  pinned: boolean;
  hidden?: boolean;
  date: number;
}

export interface AdminRightsInput {
  changeInfo?: boolean;
  postMessages?: boolean;
  editMessages?: boolean;
  deleteMessages?: boolean;
  banUsers?: boolean;
  inviteUsers?: boolean;
  pinMessages?: boolean;
  addAdmins?: boolean;
  manageCall?: boolean;
  manageTopics?: boolean;
  anonymous?: boolean;
  postStories?: boolean;
  editStories?: boolean;
  deleteStories?: boolean;
}

export interface DefaultPermissionsState {
  sendMessages: boolean;
  sendPhotos: boolean;
  sendVideos: boolean;
  sendRoundvideos: boolean;
  sendAudios: boolean;
  sendVoices: boolean;
  sendDocs: boolean;
  sendStickers: boolean;
  sendGifs: boolean;
  embedLinks: boolean;
  sendPolls: boolean;
  inviteUsers: boolean;
  pinMessages: boolean;
  changeInfo: boolean;
  manageTopics: boolean;
}

export type ChatReactionsMode = 'all' | 'none' | 'some';

export interface GroupParticipantItem {
  userId: string;
  name: string;
  username?: string;
  role: 'creator' | 'admin' | 'member' | 'restricted' | 'banned';
  rank?: string;
  joinedDate?: number;
  isBot?: boolean;
  isSelf?: boolean;
  rawUser?: unknown;
  canBan?: boolean;
  canEditAdmin?: boolean;
  adminRights?: AdminRightsInput;
  bannedUntilDate?: number;
  kickedBy?: string;
  promotedBy?: string;
}

export interface ExportedInviteItem {
  link: string;
  title?: string;
  permanent: boolean;
  revoked: boolean;
  requestNeeded: boolean;
  usage: number;
  usageLimit?: number;
  requested?: number;
  expireDate?: number;
  date: number;
}

export interface JoinRequestItem {
  userId: string;
  name: string;
  username?: string;
  date: number;
  about?: string;
}

export interface AdminLogEventItem {
  id: string;
  date: number;
  userId: string;
  userName: string;
  summary: string;
  category: 'messages' | 'members' | 'admins' | 'settings' | 'invites' | 'other';
}

export interface BoostsStatusInfo {
  level: number;
  boosts: number;
  currentLevelBoosts: number;
  nextLevelBoosts?: number;
  myBoostSlots: number[];
  premiumAudiencePercent?: number;
}

export interface StatsMetricValue {
  current: number;
  previous?: number;
}

export interface ParsedTelegramGraphSeries {
  key: string;
  label: string;
  color: string;
  type: 'line' | 'bar' | 'step' | 'area';
  values: number[];
  yScaled?: boolean;
}

export interface ParsedTelegramGraph {
  id: string;
  title: string;
  x: number[];
  series: ParsedTelegramGraphSeries[];
  isStacked?: boolean;
  isPercentage?: boolean;
  isStep?: boolean;
  yScaled?: boolean;
  xIsHours?: boolean;
  zoomToken?: string;
  asyncToken?: string;
  error?: string;
}

export interface RecentPostInteractionItem {
  msgId: number;
  views: number;
  forwards: number;
  reactions: number;
}

export interface StarsRevenueStatsInfo {
  currentBalance: number;
  availableBalance: number;
  overallRevenue: number;
  usdRate: number;
  withdrawalEnabled: boolean;
  revenueGraph?: ParsedTelegramGraph | null;
  topHoursGraph?: ParsedTelegramGraph | null;
}

export interface ChannelStatsInfo {
  followersCurrent?: number;
  followersPrevious?: number;
  viewsPerPostCurrent?: number;
  viewsPerPostPrevious?: number;
  sharesPerPostCurrent?: number;
  reactionsPerPostCurrent?: number;
  messagesCurrent?: number;
  postersCurrent?: number;
  rawSummary: string;
  periodMinDate?: number;
  periodMaxDate?: number;
  enabledNotificationsPct?: number;
  followersMetric?: StatsMetricValue;
  viewsPerPostMetric?: StatsMetricValue;
  sharesPerPostMetric?: StatsMetricValue;
  reactionsPerPostMetric?: StatsMetricValue;
  viewsPerStoryMetric?: StatsMetricValue;
  sharesPerStoryMetric?: StatsMetricValue;
  reactionsPerStoryMetric?: StatsMetricValue;
  messagesMetric?: StatsMetricValue;
  viewersMetric?: StatsMetricValue;
  postersMetric?: StatsMetricValue;
  growthGraph?: ParsedTelegramGraph | null;
  followersGraph?: ParsedTelegramGraph | null;
  muteGraph?: ParsedTelegramGraph | null;
  topHoursGraph?: ParsedTelegramGraph | null;
  interactionsGraph?: ParsedTelegramGraph | null;
  ivInteractionsGraph?: ParsedTelegramGraph | null;
  viewsBySourceGraph?: ParsedTelegramGraph | null;
  newFollowersBySourceGraph?: ParsedTelegramGraph | null;
  languagesGraph?: ParsedTelegramGraph | null;
  reactionsByEmotionGraph?: ParsedTelegramGraph | null;
  storyInteractionsGraph?: ParsedTelegramGraph | null;
  storyReactionsByEmotionGraph?: ParsedTelegramGraph | null;
  messagesGraph?: ParsedTelegramGraph | null;
  actionsGraph?: ParsedTelegramGraph | null;
  weekdaysGraph?: ParsedTelegramGraph | null;
  recentPostsInteractions?: RecentPostInteractionItem[];
  statsDc?: number;
}

export interface RecommendedChannelItem {
  id: string;
  title: string;
  username?: string;
  participantsCount?: number;
  entity: unknown;
}

export interface DiscussionGroupCandidate {
  id: string;
  title: string;
  username?: string;
  participantsCount?: number;
  isLinked?: boolean;
}

export interface GroupAdminOverview {
  title: string;
  about: string;
  username?: string;
  isChannel: boolean;
  isMegagroup: boolean;
  isBasicChat: boolean;
  isForum: boolean;
  noForwards: boolean;
  slowmodeSeconds: number;
  preHistoryHidden: boolean;
  participantsCount: number;
  adminsCount: number;
  bannedCount: number;
  kickedCount: number;
  requestsPending: number;
  canManage: boolean;
  isCreator: boolean;
  canSetUsername: boolean;
  canViewParticipants: boolean;
  canViewStats: boolean;
  canDeleteChannel: boolean;
  hasActiveCall: boolean;
  signaturesEnabled: boolean;
  signatureProfilesEnabled: boolean;
  joinToSend: boolean;
  joinRequest: boolean;
  antispam: boolean;
  participantsHidden: boolean;
  linkedChatId?: string;
  linkedChatTitle?: string;
  linkedChatUsername?: string;
  verified?: boolean;
  isLeft?: boolean;
  reactionsMode: ChatReactionsMode;
  allowCustomReactions: boolean;
  selectedReactionEmojis: string[];
  selectedCustomReactionIds?: string[];
  paidReactionsAvailable: boolean;
  reactionsLimit?: number;
  ttlPeriod?: number;
  defaultPermissions: DefaultPermissionsState;
  myAdminRights?: AdminRightsInput;
}

const DEFAULT_ALLOW_ALL: DefaultPermissionsState = {
  sendMessages: true,
  sendPhotos: true,
  sendVideos: true,
  sendRoundvideos: true,
  sendAudios: true,
  sendVoices: true,
  sendDocs: true,
  sendStickers: true,
  sendGifs: true,
  embedLinks: true,
  sendPolls: true,
  inviteUsers: true,
  pinMessages: true,
  changeInfo: true,
  manageTopics: true,
};

function parseBannedToAllowed(br?: Api.TypeChatBannedRights): DefaultPermissionsState {
  if (!br || !(br instanceof Api.ChatBannedRights)) {
    return {...DEFAULT_ALLOW_ALL};
  }
  const sendBlocked = Boolean(br.sendMessages);
  const mediaBlocked = Boolean(br.sendMedia);
  return {
    sendMessages: !sendBlocked,
    sendPhotos: !sendBlocked && !mediaBlocked && !br.sendPhotos,
    sendVideos: !sendBlocked && !mediaBlocked && !br.sendVideos,
    sendRoundvideos: !sendBlocked && !mediaBlocked && !br.sendRoundvideos,
    sendAudios: !sendBlocked && !mediaBlocked && !br.sendAudios,
    sendVoices: !sendBlocked && !mediaBlocked && !br.sendVoices,
    sendDocs: !sendBlocked && !mediaBlocked && !br.sendDocs,
    sendStickers: !sendBlocked && !br.sendStickers,
    sendGifs: !sendBlocked && !br.sendGifs,
    embedLinks: !sendBlocked && !br.embedLinks,
    sendPolls: !sendBlocked && !br.sendPolls,
    inviteUsers: !br.inviteUsers,
    pinMessages: !br.pinMessages,
    changeInfo: !br.changeInfo,
    manageTopics: !br.manageTopics,
  };
}

function parseAdminRightsObj(ar?: Api.TypeChatAdminRights): AdminRightsInput | undefined {
  if (!ar || !(ar instanceof Api.ChatAdminRights)) return undefined;
  return {
    changeInfo: Boolean(ar.changeInfo),
    postMessages: Boolean(ar.postMessages),
    editMessages: Boolean(ar.editMessages),
    deleteMessages: Boolean(ar.deleteMessages),
    banUsers: Boolean(ar.banUsers),
    inviteUsers: Boolean(ar.inviteUsers),
    pinMessages: Boolean(ar.pinMessages),
    addAdmins: Boolean(ar.addAdmins),
    manageCall: Boolean(ar.manageCall),
    manageTopics: Boolean(ar.manageTopics),
    anonymous: Boolean(ar.anonymous),
    postStories: Boolean(ar.postStories),
    editStories: Boolean(ar.editStories),
    deleteStories: Boolean(ar.deleteStories),
  };
}

function getDisplayName(user: Api.User | undefined): string {
  if (!user) return 'Пользователь';
  const full = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
  return full || user.username || `ID ${user.id?.toString()}`;
}

async function resolveInputPeer(client: TelegramClient, peerId: string) {
  return client.getInputEntity(peerId as Parameters<TelegramClient['getInputEntity']>[0]);
}

function randomBigInt64() {
  const hi = Math.floor(Math.random() * 0x7fffffff);
  const lo = Math.floor(Math.random() * 0xffffffff);
  return bigInt(hi).shiftLeft(32).or(bigInt(lo));
}

function collectChatsFromUpdates(raw: unknown): Array<Api.Channel | Api.Chat> {
  const out: Array<Api.Channel | Api.Chat> = [];
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as {
    chats?: Api.TypeChat[];
    updates?: unknown;
  };
  if (Array.isArray(obj.chats)) {
    for (const c of obj.chats) {
      if (c instanceof Api.Channel || c instanceof Api.Chat) {
        out.push(c);
      }
    }
  }
  if (obj.updates && !Array.isArray(obj.updates)) {
    out.push(...collectChatsFromUpdates(obj.updates));
  }
  return out;
}

function findCreatedChatIdFromUpdates(raw: unknown): {id: string; isChannel: boolean} | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as {updates?: unknown; peerId?: Api.TypePeer; chatId?: {toString(): string}};
  if (obj.chatId) {
    return {id: `-${obj.chatId.toString()}`, isChannel: false};
  }
  if (obj.peerId instanceof Api.PeerChannel) {
    return {id: `-100${obj.peerId.channelId.toString()}`, isChannel: true};
  }
  if (obj.peerId instanceof Api.PeerChat) {
    return {id: `-${obj.peerId.chatId.toString()}`, isChannel: false};
  }
  if (Array.isArray(obj.updates)) {
    for (const u of obj.updates) {
      if (u instanceof Api.UpdateChannel) {
        return {id: `-100${u.channelId.toString()}`, isChannel: true};
      }
      if (u instanceof Api.UpdateChat) {
        return {id: `-${u.chatId.toString()}`, isChannel: false};
      }
      if (u instanceof Api.UpdateChatParticipants && u.participants?.chatId) {
        return {id: `-${u.participants.chatId.toString()}`, isChannel: false};
      }
      if (u instanceof Api.UpdateNewChannelMessage && u.message?.peerId instanceof Api.PeerChannel) {
        return {id: `-100${u.message.peerId.channelId.toString()}`, isChannel: true};
      }
      if (u instanceof Api.UpdateNewMessage && u.message?.peerId instanceof Api.PeerChat) {
        return {id: `-${u.message.peerId.chatId.toString()}`, isChannel: false};
      }
    }
  } else if (obj.updates) {
    return findCreatedChatIdFromUpdates(obj.updates);
  }
  return null;
}

async function extractCreatedEntity(
  client: TelegramClient,
  res: unknown,
  fallbackTitle: string
): Promise<{id: string; entity: unknown; title: string}> {
  // Handle both direct Updates / UpdatesCombined and messages.InvitedUsers ({updates, missingInvitees})
  const chats = collectChatsFromUpdates(res);
  const first = chats.find((c) => c instanceof Api.Channel || c instanceof Api.Chat);
  if (first) {
    const rawId = first.id?.toString() || '';
    const isChan = first instanceof Api.Channel;
    return {
      id: isChan ? `-100${rawId}` : `-${rawId}`,
      entity: first,
      title: first.title || fallbackTitle || 'Новая группа',
    };
  }

  // Fallback: extract peer/chat ID from update entries and fetch full entity
  const found = findCreatedChatIdFromUpdates(res);
  if (found) {
    try {
      const fetched = await client.getEntity(found.id);
      const ent = Array.isArray(fetched) ? fetched[0] : fetched;
      if (ent instanceof Api.Channel || ent instanceof Api.Chat) {
        const rawId = ent.id?.toString() || '';
        const isChan = ent instanceof Api.Channel;
        return {
          id: isChan ? `-100${rawId}` : `-${rawId}`,
          entity: ent,
          title: ent.title || fallbackTitle || 'Новая группа',
        };
      }
      return {
        id: found.id,
        entity: ent ?? null,
        title: fallbackTitle || 'Новая группа',
      };
    } catch {
      return {
        id: found.id,
        entity: null,
        title: fallbackTitle || 'Новая группа',
      };
    }
  }

  // Last resort: check latest dialogs for the just-created group matching exact title
  try {
    const dialogs = await client.getDialogs({limit: 10});
    const normTitle = fallbackTitle.trim();
    const match = dialogs.find(
      (d) =>
        (d.entity instanceof Api.Channel || d.entity instanceof Api.Chat) &&
        d.entity.title?.trim() === normTitle
    );
    if (match?.entity && (match.entity instanceof Api.Channel || match.entity instanceof Api.Chat)) {
      const isChan = match.entity instanceof Api.Channel;
      const rawId = match.entity.id?.toString() || '';
      return {
        id: isChan ? `-100${rawId}` : `-${rawId}`,
        entity: match.entity,
        title: match.entity.title || normTitle || 'Новая группа',
      };
    }
  } catch {
    // ignore fallback error
  }

  throw new Error('Не удалось получить созданную группу от Telegram. Обновите список чатов.');
}

export async function createBasicGroup(
  client: TelegramClient,
  title: string,
  userIds: string[]
): Promise<CreateGroupResult> {
  const inputUsers: Api.TypeInputUser[] = [];
  for (const uid of userIds) {
    try {
      const inp = await client.getInputEntity(uid as Parameters<TelegramClient['getInputEntity']>[0]);
      if (inp instanceof Api.InputPeerUser) {
        inputUsers.push(new Api.InputUser({userId: inp.userId, accessHash: inp.accessHash}));
      }
    } catch {
      // skip invalid user
    }
  }
  const cleanTitle = title.trim();
  const res = await client.invoke(
    new Api.messages.CreateChat({
      users: inputUsers,
      title: cleanTitle,
    })
  );
  const created = await extractCreatedEntity(client, res, cleanTitle);
  const missingInviteesCount =
    res instanceof Api.messages.InvitedUsers && Array.isArray(res.missingInvitees)
      ? res.missingInvitees.length
      : 0;
  return {
    ...created,
    isChannel: false,
    isForum: false,
    missingInviteesCount,
  };
}

export async function createSupergroup(
  client: TelegramClient,
  params: {title: string; about?: string; forum?: boolean; ttlPeriod?: number}
): Promise<CreateGroupResult> {
  const cleanTitle = params.title.trim();
  const res = await client.invoke(
    new Api.channels.CreateChannel({
      megagroup: true,
      broadcast: false,
      forum: Boolean(params.forum),
      title: cleanTitle,
      about: (params.about ?? '').trim(),
      ...(typeof params.ttlPeriod === 'number' && params.ttlPeriod > 0
        ? {ttlPeriod: params.ttlPeriod}
        : {}),
    })
  );
  const created = await extractCreatedEntity(client, res, cleanTitle);
  return {
    ...created,
    isChannel: true,
    isForum: Boolean(params.forum),
  };
}

export async function inviteUsersToGroup(
  client: TelegramClient,
  peerId: string,
  userIds: string[]
): Promise<{missingCount: number}> {
  if (userIds.length === 0) return {missingCount: 0};
  const inputPeer = await resolveInputPeer(client, peerId);
  const inputUsers: Api.TypeInputUser[] = [];
  for (const uid of userIds) {
    try {
      const inp = await resolveInputPeer(client, uid);
      if (inp instanceof Api.InputPeerUser) {
        inputUsers.push(new Api.InputUser({userId: inp.userId, accessHash: inp.accessHash}));
      }
    } catch {
      // skip unresolvable user
    }
  }
  if (inputUsers.length === 0) return {missingCount: userIds.length};

  if (inputPeer instanceof Api.InputPeerChannel) {
    const res = await client.invoke(
      new Api.channels.InviteToChannel({
        channel: inputPeer,
        users: inputUsers,
      })
    );
    const missingCount =
      res instanceof Api.messages.InvitedUsers && Array.isArray(res.missingInvitees)
        ? res.missingInvitees.length
        : 0;
    return {missingCount};
  }

  if (inputPeer instanceof Api.InputPeerChat) {
    let missingCount = 0;
    for (const user of inputUsers) {
      try {
        await client.invoke(
          new Api.messages.AddChatUser({
            chatId: inputPeer.chatId,
            userId: user,
            fwdLimit: 50,
          })
        );
      } catch {
        missingCount += 1;
      }
    }
    return {missingCount};
  }

  return {missingCount: userIds.length};
}

export async function setChatHistoryTTL(
  client: TelegramClient,
  peerId: string,
  periodSeconds: number
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  const safePeriod = Math.max(0, Math.round(periodSeconds));
  await client.invoke(
    new Api.messages.SetHistoryTTL({
      peer: inputPeer,
      period: safePeriod,
    })
  );
}

export async function fetchGroupAdminOverview(
  client: TelegramClient,
  peerId: string
): Promise<GroupAdminOverview> {
  const inputPeer = await resolveInputPeer(client, peerId);

  if (inputPeer instanceof Api.InputPeerChannel) {
    const full = await client.invoke(new Api.channels.GetFullChannel({channel: inputPeer}));
    const chat = full.chats.find(
      (c) => c instanceof Api.Channel && c.id.toString() === inputPeer.channelId.toString()
    ) as Api.Channel | undefined;
    const fc = full.fullChat as Api.ChannelFull;
    const hasAdmin = Boolean(chat?.creator || hasChatAdminRights(chat?.adminRights));
    const linkedIdRaw = fc?.linkedChatId?.toString();
    const linkedChat = linkedIdRaw
      ? (full.chats.find(
          (c) =>
            (c instanceof Api.Channel || c instanceof Api.Chat) &&
            c.id.toString() === linkedIdRaw
        ) as Api.Channel | Api.Chat | undefined)
      : undefined;

    let reactionsMode: ChatReactionsMode = 'all';
    let allowCustomReactions = false;
    const selectedReactionEmojis: string[] = [];
    const selectedCustomReactionIds: string[] = [];
    const avail = fc?.availableReactions;
    if (avail instanceof Api.ChatReactionsNone) {
      reactionsMode = 'none';
      allowCustomReactions = false;
    } else if (avail instanceof Api.ChatReactionsSome) {
      reactionsMode = 'some';
      allowCustomReactions = false;
      for (const rx of avail.reactions ?? []) {
        if (rx instanceof Api.ReactionEmoji && rx.emoticon) {
          selectedReactionEmojis.push(rx.emoticon);
        } else if (rx instanceof Api.ReactionCustomEmoji && rx.documentId) {
          selectedCustomReactionIds.push(rx.documentId.toString());
        }
      }
    } else if (avail instanceof Api.ChatReactionsAll) {
      reactionsMode = 'all';
      allowCustomReactions = Boolean(avail.allowCustom);
    }
    setCachedChatAllowedReactions(
      peerId,
      parseChatAvailableReactions(
        avail,
        Boolean(fc?.paidReactionsAvailable),
        typeof fc?.reactionsLimit === 'number' ? fc.reactionsLimit : undefined
      )
    );

    return {
      title: chat?.title || '',
      about: fc?.about || '',
      username: chat?.username || undefined,
      isChannel: Boolean(chat?.broadcast),
      isMegagroup: Boolean(chat?.megagroup),
      isBasicChat: false,
      isForum: Boolean(chat?.forum),
      noForwards: Boolean(chat?.noforwards),
      slowmodeSeconds: Number(fc?.slowmodeSeconds ?? 0) || 0,
      preHistoryHidden: Boolean(fc?.hiddenPrehistory),
      participantsCount: Number(fc?.participantsCount ?? chat?.participantsCount ?? 0) || 0,
      adminsCount: Number(fc?.adminsCount ?? 0) || 0,
      bannedCount: Number(fc?.bannedCount ?? 0) || 0,
      kickedCount: Number(fc?.kickedCount ?? 0) || 0,
      requestsPending: Number(fc?.requestsPending ?? 0) || 0,
      canManage: hasAdmin,
      isCreator: Boolean(chat?.creator),
      canSetUsername: Boolean(fc?.canSetUsername ?? chat?.creator),
      canViewParticipants: Boolean(fc?.canViewParticipants),
      canViewStats: Boolean(fc?.canViewStats),
      canDeleteChannel: Boolean(fc?.canDeleteChannel ?? chat?.creator),
      hasActiveCall: Boolean(fc?.call),
      signaturesEnabled: Boolean(chat?.signatures),
      signatureProfilesEnabled: Boolean(chat?.signatureProfiles),
      joinToSend: Boolean(chat?.joinToSend),
      joinRequest: Boolean(chat?.joinRequest),
      antispam: Boolean(fc?.antispam),
      participantsHidden: Boolean(fc?.participantsHidden),
      linkedChatId: linkedIdRaw ? `-100${linkedIdRaw}` : undefined,
      linkedChatTitle: linkedChat?.title || undefined,
      linkedChatUsername:
        linkedChat instanceof Api.Channel ? linkedChat.username || undefined : undefined,
      verified: Boolean(chat?.verified),
      isLeft: Boolean(chat?.left),
      reactionsMode,
      allowCustomReactions,
      selectedReactionEmojis,
      selectedCustomReactionIds,
      paidReactionsAvailable: Boolean(fc?.paidReactionsAvailable),
      reactionsLimit: typeof fc?.reactionsLimit === 'number' ? fc.reactionsLimit : undefined,
      ttlPeriod: typeof fc?.ttlPeriod === 'number' ? fc.ttlPeriod : 0,
      defaultPermissions: parseBannedToAllowed(chat?.defaultBannedRights),
      myAdminRights: parseAdminRightsObj(chat?.adminRights),
    };
  }

  if (inputPeer instanceof Api.InputPeerChat) {
    const full = await client.invoke(new Api.messages.GetFullChat({chatId: inputPeer.chatId}));
    const chat = full.chats.find(
      (c) => c instanceof Api.Chat && c.id.toString() === inputPeer.chatId.toString()
    ) as Api.Chat | undefined;
    const fc = full.fullChat as Api.ChatFull;
    const participantsList =
      fc?.participants instanceof Api.ChatParticipants ? fc.participants.participants : [];
    const adminsCount = participantsList.filter(
      (p) => p instanceof Api.ChatParticipantAdmin || p instanceof Api.ChatParticipantCreator
    ).length;

    let reactionsMode: ChatReactionsMode = 'all';
    let allowCustomReactions = false;
    const selectedReactionEmojis: string[] = [];
    const selectedCustomReactionIds: string[] = [];
    const avail = fc?.availableReactions;
    if (avail instanceof Api.ChatReactionsNone) {
      reactionsMode = 'none';
      allowCustomReactions = false;
    } else if (avail instanceof Api.ChatReactionsSome) {
      reactionsMode = 'some';
      allowCustomReactions = false;
      for (const rx of avail.reactions ?? []) {
        if (rx instanceof Api.ReactionEmoji && rx.emoticon) {
          selectedReactionEmojis.push(rx.emoticon);
        } else if (rx instanceof Api.ReactionCustomEmoji && rx.documentId) {
          selectedCustomReactionIds.push(rx.documentId.toString());
        }
      }
    } else if (avail instanceof Api.ChatReactionsAll) {
      reactionsMode = 'all';
      allowCustomReactions = Boolean(avail.allowCustom);
    }
    setCachedChatAllowedReactions(
      peerId,
      parseChatAvailableReactions(
        avail,
        false,
        typeof fc?.reactionsLimit === 'number' ? fc.reactionsLimit : undefined
      )
    );

    return {
      title: chat?.title || '',
      about: fc?.about || '',
      isChannel: false,
      isMegagroup: false,
      isBasicChat: true,
      isForum: false,
      noForwards: Boolean(chat?.noforwards),
      slowmodeSeconds: 0,
      preHistoryHidden: false,
      participantsCount: Number(chat?.participantsCount ?? 0) || 0,
      adminsCount,
      bannedCount: 0,
      kickedCount: 0,
      requestsPending: Number(fc?.requestsPending ?? 0) || 0,
      canManage: Boolean(chat?.creator || hasChatAdminRights(chat?.adminRights)),
      isCreator: Boolean(chat?.creator),
      canSetUsername: false,
      canViewParticipants: true,
      canViewStats: false,
      canDeleteChannel: Boolean(chat?.creator),
      hasActiveCall: Boolean(fc?.call),
      signaturesEnabled: false,
      signatureProfilesEnabled: false,
      joinToSend: false,
      joinRequest: false,
      antispam: false,
      participantsHidden: false,
      reactionsMode,
      allowCustomReactions,
      selectedReactionEmojis,
      selectedCustomReactionIds,
      paidReactionsAvailable: false,
      reactionsLimit: typeof fc?.reactionsLimit === 'number' ? fc.reactionsLimit : undefined,
      ttlPeriod: typeof fc?.ttlPeriod === 'number' ? fc.ttlPeriod : 0,
      defaultPermissions: parseBannedToAllowed(chat?.defaultBannedRights),
      myAdminRights: parseAdminRightsObj(chat?.adminRights),
    };
  }

  throw new Error('Неподдерживаемый тип чата');
}

export async function updateChatTitle(
  client: TelegramClient,
  peerId: string,
  title: string
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  if (inputPeer instanceof Api.InputPeerChannel) {
    await client.invoke(new Api.channels.EditTitle({channel: inputPeer, title: title.trim()}));
  } else if (inputPeer instanceof Api.InputPeerChat) {
    await client.invoke(
      new Api.messages.EditChatTitle({chatId: inputPeer.chatId, title: title.trim()})
    );
  }
}

export async function updateChatAbout(
  client: TelegramClient,
  peerId: string,
  about: string
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  await client.invoke(new Api.messages.EditChatAbout({peer: inputPeer, about: about.trim()}));
}

async function normalizeChatPhotoToJpeg(file: File, size = 640): Promise<{blob: Blob; buffer: Buffer}> {
  // Fast path if already a small JPEG from AvatarCropModal
  if (file.type === 'image/jpeg' && file.size > 0 && file.size <= 1_200_000) {
    const ab = await file.arrayBuffer();
    return {blob: file, buffer: Buffer.from(ab)};
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не удалось прочитать изображение'));
      el.src = objectUrl;
    });
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) {
      throw new Error('Некорректный размер изображения');
    }
    const side = Math.min(natW, natH);
    const sx = (natW - side) / 2;
    const sy = (natH - side) / 2;
    const out = Math.min(size, Math.max(320, side));
    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas недоступен');
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, out, out);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, out, out);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Не удалось подготовить JPEG'))),
        'image/jpeg',
        0.92
      );
    });
    const ab = await blob.arrayBuffer();
    return {blob, buffer: Buffer.from(ab)};
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function updateChatPhoto(
  client: TelegramClient,
  peerId: string,
  file: File
): Promise<Blob> {
  const inputPeer = await resolveInputPeer(client, peerId);
  const {blob, buffer} = await normalizeChatPhotoToJpeg(file, 640);
  const uploaded = await client.uploadFile({
    file: new CustomFile('chat_photo.jpg', buffer.length, '', buffer),
    workers: 1,
  });
  const inputPhoto = new Api.InputChatUploadedPhoto({file: uploaded});
  if (inputPeer instanceof Api.InputPeerChannel) {
    await client.invoke(new Api.channels.EditPhoto({channel: inputPeer, photo: inputPhoto}));
  } else if (inputPeer instanceof Api.InputPeerChat) {
    await client.invoke(
      new Api.messages.EditChatPhoto({chatId: inputPeer.chatId, photo: inputPhoto})
    );
  } else {
    throw new Error('Нельзя изменить фото для этого типа чата');
  }
  return blob;
}

export async function checkNewGroupUsername(
  client: TelegramClient,
  username: string
): Promise<{available: boolean; error?: string}> {
  const clean = username.trim().replace(/^@/, '');
  if (!clean) return {available: true};
  if (!/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(clean)) {
    return {
      available: false,
      error: 'От 5 до 32 символов: латиница, цифры и _ (начинается с буквы)',
    };
  }
  try {
    const ok = await client.invoke(
      new Api.channels.CheckUsername({
        channel: new Api.InputChannelEmpty(),
        username: clean,
      })
    );
    return ok ? {available: true} : {available: false, error: 'Эта ссылка уже занята'};
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err ?? '');
    if (msg.includes('USERNAME_OCCUPIED') || msg.includes('USERNAME_PURCHASE_AVAILABLE')) {
      return {available: false, error: 'Эта ссылка уже занята'};
    }
    if (msg.includes('USERNAME_INVALID')) {
      return {available: false, error: 'Недопустимый формат ссылки'};
    }
    if (msg.includes('CHANNELS_ADMIN_PUBLIC_TOO_MUCH')) {
      return {available: false, error: 'Достигнут лимит публичных каналов/групп'};
    }
    // Fallback via ResolveUsername
    try {
      await client.invoke(new Api.contacts.ResolveUsername({username: clean}));
      return {available: false, error: 'Эта ссылка уже занята'};
    } catch (resolveErr) {
      const rMsg = resolveErr instanceof Error ? resolveErr.message : String(resolveErr ?? '');
      if (rMsg.includes('USERNAME_NOT_OCCUPIED')) return {available: true};
      return {available: false, error: 'Не удалось проверить ссылку'};
    }
  }
}

export async function checkChannelUsername(
  client: TelegramClient,
  peerId: string,
  username: string
): Promise<{available: boolean; error?: string}> {
  const clean = username.trim().replace(/^@/, '');
  if (!clean) return {available: true};
  if (!/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(clean)) {
    return {
      available: false,
      error: 'От 5 до 32 символов: латиница, цифры и _ (начинается с буквы)',
    };
  }
  const inputPeer = await resolveInputPeer(client, peerId);
  if (!(inputPeer instanceof Api.InputPeerChannel)) {
    return {available: false, error: 'Юзернейм доступен только в супергруппах и каналах'};
  }
  try {
    const ok = await client.invoke(
      new Api.channels.CheckUsername({channel: inputPeer, username: clean})
    );
    return ok
      ? {available: true}
      : {available: false, error: 'Эта ссылка уже занята'};
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('USERNAME_OCCUPIED')) return {available: false, error: 'Эта ссылка уже занята'};
    if (msg.includes('USERNAME_INVALID')) return {available: false, error: 'Недопустимый формат ссылки'};
    if (msg.includes('CHANNELS_ADMIN_PUBLIC_TOO_MUCH')) {
      return {available: false, error: 'Достигнут лимит публичных каналов/групп'};
    }
    return {available: false, error: 'Не удалось проверить ссылку'};
  }
}

export async function updateChannelUsername(
  client: TelegramClient,
  peerId: string,
  username: string
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  if (!(inputPeer instanceof Api.InputPeerChannel)) {
    throw new Error('Юзернейм доступен только в супергруппах и каналах');
  }
  const clean = username.trim().replace(/^@/, '');
  await client.invoke(new Api.channels.UpdateUsername({channel: inputPeer, username: clean}));
}

export async function updateChatNoForwards(
  client: TelegramClient,
  peerId: string,
  enabled: boolean
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  await client.invoke(new Api.messages.ToggleNoForwards({peer: inputPeer, enabled}));
}

export async function updateChannelSlowMode(
  client: TelegramClient,
  peerId: string,
  seconds: number
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  if (!(inputPeer instanceof Api.InputPeerChannel)) {
    throw new Error('Медленный режим доступен только в супергруппах');
  }
  await client.invoke(new Api.channels.ToggleSlowMode({channel: inputPeer, seconds}));
}

export async function updateChannelPreHistoryHidden(
  client: TelegramClient,
  peerId: string,
  enabled: boolean
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  if (!(inputPeer instanceof Api.InputPeerChannel)) {
    throw new Error('Настройка доступна только в супергруппах');
  }
  await client.invoke(new Api.channels.TogglePreHistoryHidden({channel: inputPeer, enabled}));
}

export async function updateChannelForum(
  client: TelegramClient,
  peerId: string,
  enabled: boolean
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  if (!(inputPeer instanceof Api.InputPeerChannel)) {
    throw new Error('Форум доступен только в супергруппах');
  }
  await client.invoke(
    new Api.channels.ToggleForum({
      channel: inputPeer,
      enabled,
      tabs: false,
    })
  );
}

export async function updateChannelSignatures(
  client: TelegramClient,
  peerId: string,
  signaturesEnabled: boolean,
  profilesEnabled = false
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  if (!(inputPeer instanceof Api.InputPeerChannel)) {
    throw new Error('Подписи доступны только в каналах');
  }
  await client.invoke(
    new Api.channels.ToggleSignatures({
      channel: inputPeer,
      signaturesEnabled,
      profilesEnabled: signaturesEnabled ? profilesEnabled : false,
    })
  );
}

export async function updateChannelJoinToSend(
  client: TelegramClient,
  peerId: string,
  enabled: boolean
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  if (!(inputPeer instanceof Api.InputPeerChannel)) {
    throw new Error('Настройка доступна только в супергруппах');
  }
  await client.invoke(new Api.channels.ToggleJoinToSend({channel: inputPeer, enabled}));
}

export async function updateChannelJoinRequest(
  client: TelegramClient,
  peerId: string,
  enabled: boolean
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  if (!(inputPeer instanceof Api.InputPeerChannel)) {
    throw new Error('Заявки доступны только в супергруппах');
  }
  await client.invoke(new Api.channels.ToggleJoinRequest({channel: inputPeer, enabled}));
}

export async function updateChannelAntiSpam(
  client: TelegramClient,
  peerId: string,
  enabled: boolean
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  if (!(inputPeer instanceof Api.InputPeerChannel)) {
    throw new Error('Антиспам доступен только в супергруппах');
  }
  await client.invoke(new Api.channels.ToggleAntiSpam({channel: inputPeer, enabled}));
}

export async function updateChannelParticipantsHidden(
  client: TelegramClient,
  peerId: string,
  enabled: boolean
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  if (!(inputPeer instanceof Api.InputPeerChannel)) {
    throw new Error('Скрытие участников доступно только в супергруппах');
  }
  await client.invoke(new Api.channels.ToggleParticipantsHidden({channel: inputPeer, enabled}));
}

export async function updateChatDefaultBannedRights(
  client: TelegramClient,
  peerId: string,
  perms: DefaultPermissionsState
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  const allMediaBlocked =
    !perms.sendPhotos &&
    !perms.sendVideos &&
    !perms.sendRoundvideos &&
    !perms.sendAudios &&
    !perms.sendVoices &&
    !perms.sendDocs;

  const bannedRights = new Api.ChatBannedRights({
    untilDate: 0,
    sendMessages: !perms.sendMessages,
    sendMedia: allMediaBlocked,
    sendPhotos: !perms.sendPhotos,
    sendVideos: !perms.sendVideos,
    sendRoundvideos: !perms.sendRoundvideos,
    sendAudios: !perms.sendAudios,
    sendVoices: !perms.sendVoices,
    sendDocs: !perms.sendDocs,
    sendStickers: !perms.sendStickers,
    sendGifs: !perms.sendGifs,
    embedLinks: !perms.embedLinks,
    sendPolls: !perms.sendPolls,
    inviteUsers: !perms.inviteUsers,
    pinMessages: !perms.pinMessages,
    changeInfo: !perms.changeInfo,
    manageTopics: !perms.manageTopics,
  });
  await client.invoke(
    new Api.messages.EditChatDefaultBannedRights({
      peer: inputPeer,
      bannedRights,
    })
  );
}

export async function updateChatReactions(
  client: TelegramClient,
  peerId: string,
  options: {
    mode: ChatReactionsMode;
    allowCustom?: boolean;
    selectedEmojis?: string[];
    selectedCustomIds?: string[];
    reactionsLimit?: number;
    paidEnabled?: boolean;
  }
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  const cleanedEmojis = Array.from(
    new Set((options.selectedEmojis ?? []).map((e) => e.trim()).filter(Boolean))
  );
  const cleanedCustomIds = Array.from(
    new Set((options.selectedCustomIds ?? []).map((id) => id.trim()).filter(Boolean))
  );
  const availableReactions =
    options.mode === 'none'
      ? new Api.ChatReactionsNone()
      : options.mode === 'some'
        ? new Api.ChatReactionsSome({
            reactions: [
              ...cleanedEmojis.map((emoticon) => new Api.ReactionEmoji({emoticon})),
              ...cleanedCustomIds.map(
                (docId) => new Api.ReactionCustomEmoji({documentId: bigInt(docId)})
              ),
            ],
          })
        : new Api.ChatReactionsAll({allowCustom: Boolean(options.allowCustom)});

  const clampedLimit =
    typeof options.reactionsLimit === 'number' && Number.isFinite(options.reactionsLimit)
      ? Math.max(1, Math.min(11, Math.round(options.reactionsLimit)))
      : undefined;

  try {
    await client.invoke(
      new Api.messages.SetChatAvailableReactions({
        peer: inputPeer,
        availableReactions,
        ...(typeof clampedLimit === 'number' ? {reactionsLimit: clampedLimit} : {}),
        ...(typeof options.paidEnabled === 'boolean'
          ? {paidEnabled: options.paidEnabled}
          : {}),
      })
    );
  } catch (err) {
    throw new Error(translateReactionError(err));
  }

  setCachedChatAllowedReactions(peerId, {
    mode: options.mode,
    allowCustom:
      options.mode === 'all'
        ? Boolean(options.allowCustom)
        : options.mode === 'some' && cleanedCustomIds.length > 0,
    reactions:
      options.mode === 'some'
        ? [
            ...cleanedEmojis,
            ...cleanedCustomIds.map((docId) => `${CUSTOM_REACTION_PREFIX}${docId}`),
          ]
        : [],
    customDocIds: options.mode === 'some' ? cleanedCustomIds : [],
    paidEnabled: Boolean(options.paidEnabled),
    reactionsLimit: clampedLimit,
    fetchedAt: Date.now(),
  });
}

export async function fetchDiscussionGroups(
  client: TelegramClient
): Promise<DiscussionGroupCandidate[]> {
  const res = await client.invoke(new Api.channels.GetGroupsForDiscussion());
  const out: DiscussionGroupCandidate[] = [];
  for (const ch of res.chats ?? []) {
    if (ch instanceof Api.Channel) {
      out.push({
        id: `-100${ch.id.toString()}`,
        title: ch.title,
        username: ch.username,
        participantsCount: ch.participantsCount,
      });
    } else if (ch instanceof Api.Chat) {
      out.push({
        id: `-${ch.id.toString()}`,
        title: ch.title,
        participantsCount: ch.participantsCount,
      });
    }
  }
  return out;
}

export async function setChannelDiscussionGroup(
  client: TelegramClient,
  channelPeerId: string,
  groupPeerId: string | null
): Promise<void> {
  const broadcast = await resolveInputPeer(client, channelPeerId);
  const group = groupPeerId
    ? await resolveInputPeer(client, groupPeerId)
    : new Api.InputChannelEmpty();
  await client.invoke(new Api.channels.SetDiscussionGroup({broadcast, group}));
}

export async function deleteChatOrChannel(
  client: TelegramClient,
  peerId: string
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  if (inputPeer instanceof Api.InputPeerChannel) {
    await client.invoke(new Api.channels.DeleteChannel({channel: inputPeer}));
  } else if (inputPeer instanceof Api.InputPeerChat) {
    await client.invoke(new Api.messages.DeleteChat({chatId: inputPeer.chatId}));
  }
}

export async function fetchForumTopics(
  client: TelegramClient,
  peerId: string,
  limit = 60
): Promise<ForumTopicItem[]> {
  const inputPeer = await resolveInputPeer(client, peerId);
  const res = await client.invoke(
    new Api.messages.GetForumTopics({
      peer: inputPeer,
      offsetDate: 0,
      offsetId: 0,
      offsetTopic: 0,
      limit,
    })
  );
  const items: ForumTopicItem[] = [];
  for (const raw of res.topics ?? []) {
    if (raw instanceof Api.ForumTopic) {
      items.push({
        id: raw.id,
        title: raw.title,
        iconColor: raw.iconColor ?? 0x6fb9f0,
        iconEmojiId: raw.iconEmojiId?.toString(),
        topMessage: raw.topMessage,
        unreadCount: raw.unreadCount ?? 0,
        closed: Boolean(raw.closed),
        pinned: Boolean(raw.pinned),
        hidden: Boolean(raw.hidden),
        date: raw.date ?? 0,
      });
    }
  }
  return items;
}

export async function createForumTopic(
  client: TelegramClient,
  peerId: string,
  title: string,
  iconColor = 0x6fb9f0
): Promise<number | null> {
  const inputPeer = await resolveInputPeer(client, peerId);
  const res = await client.invoke(
    new Api.messages.CreateForumTopic({
      peer: inputPeer,
      title: title.trim(),
      iconColor,
      randomId: randomBigInt64(),
    })
  );
  if (res instanceof Api.Updates || res instanceof Api.UpdatesCombined) {
    for (const u of res.updates) {
      if (u instanceof Api.UpdateMessageID && typeof u.id === 'number') {
        return u.id;
      }
      if (
        (u instanceof Api.UpdateNewChannelMessage || u instanceof Api.UpdateNewMessage) &&
        u.message?.id
      ) {
        return u.message.id;
      }
    }
  }
  return null;
}

export type ParticipantFilterKind = 'recent' | 'admins' | 'banned' | 'kicked';

export async function fetchGroupParticipants(
  client: TelegramClient,
  peerId: string,
  limit = 100,
  filterKind: ParticipantFilterKind = 'recent',
  searchQuery = ''
): Promise<GroupParticipantItem[]> {
  const inputPeer = await resolveInputPeer(client, peerId);
  const items: GroupParticipantItem[] = [];

  if (inputPeer instanceof Api.InputPeerChannel) {
    const q = searchQuery.trim();
    const filter =
      filterKind === 'admins'
        ? new Api.ChannelParticipantsAdmins()
        : filterKind === 'banned'
          ? new Api.ChannelParticipantsBanned({q})
          : filterKind === 'kicked'
            ? new Api.ChannelParticipantsKicked({q})
            : q
              ? new Api.ChannelParticipantsSearch({q})
              : new Api.ChannelParticipantsRecent();

    const res = await client.invoke(
      new Api.channels.GetParticipants({
        channel: inputPeer,
        filter,
        offset: 0,
        limit,
        hash: bigInt(0),
      })
    );
    if (!(res instanceof Api.channels.ChannelParticipants)) return [];
    const usersById = new Map<string, Api.User>();
    for (const u of res.users) {
      if (u instanceof Api.User) {
        usersById.set(u.id.toString(), u);
      }
    }
    for (const p of res.participants) {
      let uid = '';
      let role: GroupParticipantItem['role'] = 'member';
      let rank: string | undefined;
      let joinedDate: number | undefined;
      let adminRights: AdminRightsInput | undefined;
      let canEditAdmin: boolean | undefined;
      let bannedUntilDate: number | undefined;
      let kickedBy: string | undefined;
      let promotedBy: string | undefined;

      if (p instanceof Api.ChannelParticipantCreator) {
        uid = p.userId.toString();
        role = 'creator';
        rank = p.rank;
        adminRights = parseAdminRightsObj(p.adminRights);
      } else if (p instanceof Api.ChannelParticipantAdmin) {
        uid = p.userId.toString();
        role = 'admin';
        rank = p.rank;
        joinedDate = p.date;
        canEditAdmin = Boolean(p.canEdit);
        adminRights = parseAdminRightsObj(p.adminRights);
        promotedBy = p.promotedBy?.toString();
      } else if (p instanceof Api.ChannelParticipantBanned) {
        const peer = p.peer;
        uid = peer instanceof Api.PeerUser ? peer.userId.toString() : '';
        role = p.bannedRights?.viewMessages ? 'banned' : 'restricted';
        joinedDate = p.date;
        bannedUntilDate = p.bannedRights?.untilDate;
        kickedBy = p.kickedBy?.toString();
      } else if (p instanceof Api.ChannelParticipant || p instanceof Api.ChannelParticipantSelf) {
        uid = p.userId.toString();
        role = 'member';
        joinedDate = p.date;
      }
      if (!uid) continue;
      const user = usersById.get(uid);
      items.push({
        userId: uid,
        name: getDisplayName(user),
        username: user?.username,
        role,
        rank,
        joinedDate,
        isBot: Boolean(user?.bot),
        isSelf: Boolean(user?.self),
        rawUser: user,
        canEditAdmin,
        adminRights,
        bannedUntilDate,
        kickedBy: kickedBy ? getDisplayName(usersById.get(kickedBy)) : undefined,
        promotedBy: promotedBy ? getDisplayName(usersById.get(promotedBy)) : undefined,
      });
    }
    return items;
  }

  if (inputPeer instanceof Api.InputPeerChat) {
    const full = await client.invoke(new Api.messages.GetFullChat({chatId: inputPeer.chatId}));
    const usersById = new Map<string, Api.User>();
    for (const u of full.users) {
      if (u instanceof Api.User) {
        usersById.set(u.id.toString(), u);
      }
    }
    const participants = (full.fullChat as Api.ChatFull)?.participants;
    if (participants instanceof Api.ChatParticipants) {
      for (const p of participants.participants) {
        const uid = p.userId.toString();
        const user = usersById.get(uid);
        const role: GroupParticipantItem['role'] =
          p instanceof Api.ChatParticipantCreator
            ? 'creator'
            : p instanceof Api.ChatParticipantAdmin
              ? 'admin'
              : 'member';
        if (filterKind === 'admins' && role !== 'creator' && role !== 'admin') continue;
        if (filterKind === 'banned' || filterKind === 'kicked') continue;
        const name = getDisplayName(user);
        if (searchQuery.trim()) {
          const needle = searchQuery.trim().toLowerCase();
          if (
            !name.toLowerCase().includes(needle) &&
            !(user?.username ?? '').toLowerCase().includes(needle)
          ) {
            continue;
          }
        }
        items.push({
          userId: uid,
          name,
          username: user?.username,
          role,
          joinedDate: 'date' in p ? p.date : undefined,
          isBot: Boolean(user?.bot),
          isSelf: Boolean(user?.self),
          rawUser: user,
        });
      }
    }
    return items;
  }

  return [];
}

export async function updateParticipantRestriction(
  client: TelegramClient,
  peerId: string,
  userId: string,
  mode: 'ban' | 'mute' | 'unban',
  untilDate = 0
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  if (!(inputPeer instanceof Api.InputPeerChannel)) {
    throw new Error('Ограничения участников доступны только в супергруппах и каналах');
  }
  const participant = await resolveInputPeer(client, userId);
  const bannedRights =
    mode === 'ban'
      ? new Api.ChatBannedRights({
          untilDate,
          viewMessages: true,
          sendMessages: true,
          sendMedia: true,
          sendStickers: true,
          sendGifs: true,
          sendGames: true,
          sendInline: true,
          embedLinks: true,
          sendPolls: true,
          changeInfo: true,
          inviteUsers: true,
          pinMessages: true,
        })
      : mode === 'mute'
        ? new Api.ChatBannedRights({
            untilDate,
            sendMessages: true,
            sendMedia: true,
            sendStickers: true,
            sendGifs: true,
            sendGames: true,
            sendInline: true,
            embedLinks: true,
            sendPolls: true,
          })
        : new Api.ChatBannedRights({untilDate: 0});

  await client.invoke(
    new Api.channels.EditBanned({
      channel: inputPeer,
      participant,
      bannedRights,
    })
  );
}

export async function updateParticipantAdmin(
  client: TelegramClient,
  peerId: string,
  userId: string,
  rights: AdminRightsInput,
  rank = ''
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  if (!(inputPeer instanceof Api.InputPeerChannel)) {
    throw new Error('Расширенные права администратора доступны только в супергруппах и каналах');
  }
  const userPeer = await resolveInputPeer(client, userId);
  if (!(userPeer instanceof Api.InputPeerUser)) {
    throw new Error('Не удалось определить пользователя');
  }
  await client.invoke(
    new Api.channels.EditAdmin({
      channel: inputPeer,
      userId: new Api.InputUser({userId: userPeer.userId, accessHash: userPeer.accessHash}),
      adminRights: new Api.ChatAdminRights({
        changeInfo: Boolean(rights.changeInfo),
        postMessages: Boolean(rights.postMessages),
        editMessages: Boolean(rights.editMessages),
        deleteMessages: Boolean(rights.deleteMessages),
        banUsers: Boolean(rights.banUsers),
        inviteUsers: Boolean(rights.inviteUsers),
        pinMessages: Boolean(rights.pinMessages),
        addAdmins: Boolean(rights.addAdmins),
        manageCall: Boolean(rights.manageCall),
        manageTopics: Boolean(rights.manageTopics),
        anonymous: Boolean(rights.anonymous),
        postStories: Boolean(rights.postStories),
        editStories: Boolean(rights.editStories),
        deleteStories: Boolean(rights.deleteStories),
      }),
      rank: rank.trim().slice(0, 16),
    })
  );
}

export async function demoteParticipantAdmin(
  client: TelegramClient,
  peerId: string,
  userId: string
): Promise<void> {
  await updateParticipantAdmin(client, peerId, userId, {}, '');
}

export async function fetchExportedInvites(
  client: TelegramClient,
  peerId: string,
  revoked = false
): Promise<ExportedInviteItem[]> {
  const inputPeer = await resolveInputPeer(client, peerId);
  const res = await client.invoke(
    new Api.messages.GetExportedChatInvites({
      peer: inputPeer,
      adminId: new Api.InputUserSelf(),
      revoked,
      limit: 50,
    })
  );
  const out: ExportedInviteItem[] = [];
  for (const raw of res.invites ?? []) {
    if (raw instanceof Api.ChatInviteExported) {
      out.push({
        link: raw.link,
        title: raw.title,
        permanent: Boolean(raw.permanent),
        revoked: Boolean(raw.revoked),
        requestNeeded: Boolean(raw.requestNeeded),
        usage: Number(raw.usage ?? 0) || 0,
        usageLimit: raw.usageLimit,
        requested: raw.requested,
        expireDate: raw.expireDate,
        date: raw.date ?? 0,
      });
    }
  }
  return out;
}

export async function createExportedInvite(
  client: TelegramClient,
  peerId: string,
  options: {title?: string; usageLimit?: number; expireDate?: number; requestNeeded?: boolean}
): Promise<ExportedInviteItem> {
  const inputPeer = await resolveInputPeer(client, peerId);
  const res = await client.invoke(
    new Api.messages.ExportChatInvite({
      peer: inputPeer,
      title: options.title?.trim() || undefined,
      usageLimit: options.usageLimit && options.usageLimit > 0 ? options.usageLimit : undefined,
      expireDate: options.expireDate && options.expireDate > 0 ? options.expireDate : undefined,
      requestNeeded: Boolean(options.requestNeeded),
    })
  );
  if (!(res instanceof Api.ChatInviteExported)) {
    throw new Error('Не удалось создать пригласительную ссылку');
  }
  return {
    link: res.link,
    title: res.title,
    permanent: Boolean(res.permanent),
    revoked: Boolean(res.revoked),
    requestNeeded: Boolean(res.requestNeeded),
    usage: Number(res.usage ?? 0) || 0,
    usageLimit: res.usageLimit,
    requested: res.requested,
    expireDate: res.expireDate,
    date: res.date ?? 0,
  };
}

export async function revokeExportedInvite(
  client: TelegramClient,
  peerId: string,
  link: string
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  await client.invoke(
    new Api.messages.EditExportedChatInvite({
      peer: inputPeer,
      link,
      revoked: true,
    })
  );
}

export async function fetchJoinRequests(
  client: TelegramClient,
  peerId: string
): Promise<JoinRequestItem[]> {
  const inputPeer = await resolveInputPeer(client, peerId);
  const res = await client.invoke(
    new Api.messages.GetChatInviteImporters({
      peer: inputPeer,
      requested: true,
      q: '',
      offsetDate: 0,
      offsetUser: new Api.InputUserEmpty(),
      limit: 50,
    })
  );
  const usersById = new Map<string, Api.User>();
  for (const u of res.users ?? []) {
    if (u instanceof Api.User) {
      usersById.set(u.id.toString(), u);
    }
  }
  const list: JoinRequestItem[] = [];
  for (const imp of res.importers ?? []) {
    const uid = imp.userId.toString();
    const user = usersById.get(uid);
    list.push({
      userId: uid,
      name: getDisplayName(user),
      username: user?.username,
      date: imp.date ?? 0,
      about: imp.about,
    });
  }
  return list;
}

export async function handleJoinRequest(
  client: TelegramClient,
  peerId: string,
  userId: string,
  approved: boolean
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  const userPeer = await resolveInputPeer(client, userId);
  if (!(userPeer instanceof Api.InputPeerUser)) {
    throw new Error('Не удалось определить пользователя');
  }
  await client.invoke(
    new Api.messages.HideChatJoinRequest({
      peer: inputPeer,
      userId: new Api.InputUser({userId: userPeer.userId, accessHash: userPeer.accessHash}),
      approved,
    })
  );
}

export async function fetchAdminLog(
  client: TelegramClient,
  peerId: string,
  limit = 50
): Promise<AdminLogEventItem[]> {
  const inputPeer = await resolveInputPeer(client, peerId);
  if (!(inputPeer instanceof Api.InputPeerChannel)) {
    return [];
  }
  const res = await client.invoke(
    new Api.channels.GetAdminLog({
      channel: inputPeer,
      q: '',
      maxId: bigInt(0),
      minId: bigInt(0),
      limit,
    })
  );
  const usersById = new Map<string, Api.User>();
  for (const u of res.users ?? []) {
    if (u instanceof Api.User) {
      usersById.set(u.id.toString(), u);
    }
  }
  return (res.events ?? []).map((ev) => {
    const uid = ev.userId.toString();
    const action = ev.action;
    let summary = (action?.className ?? 'Действие').replace(/^ChannelAdminLogEventAction/, '');
    let category: AdminLogEventItem['category'] = 'other';

    if (action instanceof Api.ChannelAdminLogEventActionChangeTitle) {
      summary = `Изменено название: «${action.prevValue}» → «${action.newValue}»`;
      category = 'settings';
    } else if (action instanceof Api.ChannelAdminLogEventActionChangeAbout) {
      summary = `Изменено описание`;
      category = 'settings';
    } else if (action instanceof Api.ChannelAdminLogEventActionChangeUsername) {
      summary = action.newValue
        ? `Публичная ссылка изменена на @${action.newValue}`
        : `Публичная ссылка удалена`;
      category = 'settings';
    } else if (action instanceof Api.ChannelAdminLogEventActionChangePhoto) {
      summary = `Обновлено фото чата`;
      category = 'settings';
    } else if (action instanceof Api.ChannelAdminLogEventActionDeleteMessage) {
      summary = `Удалено сообщение`;
      category = 'messages';
    } else if (action instanceof Api.ChannelAdminLogEventActionEditMessage) {
      summary = `Отредактировано сообщение`;
      category = 'messages';
    } else if (action instanceof Api.ChannelAdminLogEventActionUpdatePinned) {
      summary = `Обновлено закреплённое сообщение`;
      category = 'messages';
    } else if (action instanceof Api.ChannelAdminLogEventActionParticipantJoin) {
      summary = `Участник присоединился`;
      category = 'members';
    } else if (action instanceof Api.ChannelAdminLogEventActionParticipantJoinByRequest) {
      summary = `Одобрена заявка на вступление`;
      category = 'members';
    } else if (action instanceof Api.ChannelAdminLogEventActionParticipantLeave) {
      summary = `Участник покинул чат`;
      category = 'members';
    } else if (action instanceof Api.ChannelAdminLogEventActionParticipantInvite) {
      summary = `Приглашён участник`;
      category = 'members';
    } else if (action instanceof Api.ChannelAdminLogEventActionParticipantToggleAdmin) {
      summary = `Изменены права администратора`;
      category = 'admins';
    } else if (action instanceof Api.ChannelAdminLogEventActionParticipantToggleBan) {
      summary = `Изменены ограничения участника`;
      category = 'members';
    } else if (action instanceof Api.ChannelAdminLogEventActionDefaultBannedRights) {
      summary = `Обновлены разрешения участников`;
      category = 'settings';
    } else if (action instanceof Api.ChannelAdminLogEventActionToggleNoForwards) {
      summary = action.newValue ? 'Защита контента включена' : 'Защита контента выключена';
      category = 'settings';
    } else if (action instanceof Api.ChannelAdminLogEventActionToggleSlowMode) {
      summary = action.newValue > 0 ? `Медленный режим: ${action.newValue} сек.` : 'Медленный режим выключен';
      category = 'settings';
    } else if (action instanceof Api.ChannelAdminLogEventActionToggleSignatures) {
      summary = action.newValue ? 'Подписи сообщений включены' : 'Подписи сообщений выключены';
      category = 'settings';
    } else if (action instanceof Api.ChannelAdminLogEventActionTogglePreHistoryHidden) {
      summary = action.newValue ? 'История скрыта для новичков' : 'История открыта для новичков';
      category = 'settings';
    } else if (action instanceof Api.ChannelAdminLogEventActionToggleForum) {
      summary = action.newValue ? 'Режим форума (тем) включён' : 'Режим форума выключен';
      category = 'settings';
    } else if (action instanceof Api.ChannelAdminLogEventActionToggleAntiSpam) {
      summary = action.newValue ? 'Антиспам включён' : 'Антиспам выключен';
      category = 'settings';
    } else if (action instanceof Api.ChannelAdminLogEventActionExportedInviteEdit) {
      summary = `Изменена пригласительная ссылка`;
      category = 'invites';
    } else if (action instanceof Api.ChannelAdminLogEventActionExportedInviteRevoke) {
      summary = `Отозвана пригласительная ссылка`;
      category = 'invites';
    } else if (action instanceof Api.ChannelAdminLogEventActionExportedInviteDelete) {
      summary = `Удалена пригласительная ссылка`;
      category = 'invites';
    } else if (action instanceof Api.ChannelAdminLogEventActionChangeAvailableReactions) {
      summary = `Изменены настройки реакций`;
      category = 'settings';
    } else if (action instanceof Api.ChannelAdminLogEventActionChangeLinkedChat) {
      summary = `Изменена группа обсуждения`;
      category = 'settings';
    }

    return {
      id: ev.id.toString(),
      date: ev.date,
      userId: uid,
      userName: getDisplayName(usersById.get(uid)),
      summary,
      category,
    };
  });
}

export async function fetchBoostsStatus(
  client: TelegramClient,
  peerId: string
): Promise<BoostsStatusInfo | null> {
  const inputPeer = await resolveInputPeer(client, peerId);
  const res = await client.invoke(new Api.premium.GetBoostsStatus({peer: inputPeer}));
  const premiumPct =
    res.premiumAudience && res.premiumAudience.total > 0
      ? Math.round((res.premiumAudience.part / res.premiumAudience.total) * 100)
      : undefined;
  return {
    level: res.level ?? 0,
    boosts: res.boosts ?? 0,
    currentLevelBoosts: res.currentLevelBoosts ?? 0,
    nextLevelBoosts: res.nextLevelBoosts,
    myBoostSlots: res.myBoostSlots ?? [],
    premiumAudiencePercent: premiumPct,
  };
}

export async function applyBoostToPeer(
  client: TelegramClient,
  peerId: string
): Promise<void> {
  const inputPeer = await resolveInputPeer(client, peerId);
  await client.invoke(new Api.premium.ApplyBoost({peer: inputPeer}));
}

const TG_COLOR_FALLBACKS = [
  '#0A84FF',
  '#F5C518',
  '#34C759',
  '#FF453A',
  '#5AC8FA',
  '#FF9F0A',
  '#BF5AF2',
  '#64D2FF',
  '#FF375F',
  '#30D158',
];

function normalizeTelegramGraphColor(raw: unknown, index: number): string {
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    const hashIdx = trimmed.indexOf('#');
    if (hashIdx >= 0) {
      const hex = trimmed.slice(hashIdx);
      if (/^#[0-9a-fA-F]{3,8}$/.test(hex)) return hex;
    }
    if (trimmed.startsWith('rgb')) return trimmed;
  }
  return TG_COLOR_FALLBACKS[index % TG_COLOR_FALLBACKS.length];
}

function normalizeGraphLabel(rawLabel: unknown, key: string): string {
  const s = typeof rawLabel === 'string' ? rawLabel.trim() : '';
  if (!s) return key;
  return s;
}

export function parseTelegramStatsGraph(
  id: string,
  title: string,
  raw: Api.TypeStatsGraph | undefined,
  options?: {forceStep?: boolean; xIsHours?: boolean}
): ParsedTelegramGraph | null {
  if (!raw) return null;
  if (raw instanceof Api.StatsGraphError) {
    return {
      id,
      title,
      x: [],
      series: [],
      error: raw.error || 'График недоступен',
    };
  }
  if (raw instanceof Api.StatsGraphAsync) {
    return {
      id,
      title,
      x: [],
      series: [],
      xIsHours: options?.xIsHours,
      isStep: options?.forceStep,
      asyncToken: raw.token,
    };
  }
  if (!(raw instanceof Api.StatsGraph)) return null;
  const jsonStr = raw.json?.data;
  if (!jsonStr) return null;
  try {
    const data = JSON.parse(jsonStr) as {
      columns?: Array<Array<string | number>>;
      types?: Record<string, string>;
      names?: Record<string, string>;
      colors?: Record<string, string>;
      stacked?: boolean;
      percentage?: boolean;
      y_scaled?: boolean;
      subchart?: {show?: boolean};
    };
    const columns = Array.isArray(data.columns) ? data.columns : [];
    const xCol = columns.find((c) => c[0] === 'x');
    if (!xCol || xCol.length < 2) return null;
    const x = xCol.slice(1).map((v) => Number(v) || 0);
    const types = data.types || {};
    const names = data.names || {};
    const colors = data.colors || {};
    const series: ParsedTelegramGraphSeries[] = [];
    let sIdx = 0;
    for (const col of columns) {
      const key = String(col[0] ?? '');
      if (!key || key === 'x') continue;
      const rawType = String(types[key] ?? 'line').toLowerCase();
      const type: ParsedTelegramGraphSeries['type'] =
        options?.forceStep || rawType === 'step'
          ? 'step'
          : rawType === 'bar'
            ? 'bar'
            : rawType === 'area'
              ? 'area'
              : 'line';
      const values = col.slice(1).map((v) => {
        const n = Number(v);
        return Number.isFinite(n) ? n : 0;
      });
      series.push({
        key,
        label: normalizeGraphLabel(names[key], key),
        color: normalizeTelegramGraphColor(colors[key], sIdx),
        type,
        values,
        yScaled: Boolean(data.y_scaled && sIdx === 1),
      });
      sIdx += 1;
    }
    if (series.length === 0) return null;
    return {
      id,
      title,
      x,
      series,
      isStacked: Boolean(data.stacked),
      isPercentage: Boolean(data.percentage),
      isStep: Boolean(options?.forceStep || series.some((s) => s.type === 'step')),
      yScaled: Boolean(data.y_scaled),
      xIsHours: options?.xIsHours,
      zoomToken: raw.zoomToken || undefined,
    };
  } catch {
    return null;
  }
}

async function invokeOnStatsDc<T>(
  client: TelegramClient,
  request: Api.AnyRequest,
  preferredDc?: number
): Promise<{result: T; dcUsed?: number}> {
  if (typeof preferredDc === 'number' && preferredDc > 0) {
    try {
      const sender = await client.getSender(preferredDc);
      const res = await client.invokeWithSender(request, sender);
      return {result: res as T, dcUsed: preferredDc};
    } catch {
      // Fallback to default DC invocation below
    }
  }
  try {
    const res = await client.invoke(request);
    return {result: res as T, dcUsed: preferredDc};
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err ?? '');
    const m = msg.match(/STATS_MIGRATE_(\d+)/);
    if (m && m[1]) {
      const dcId = Number(m[1]);
      if (Number.isFinite(dcId) && dcId > 0) {
        const sender = await client.getSender(dcId);
        const res = await client.invokeWithSender(request, sender);
        return {result: res as T, dcUsed: dcId};
      }
    }
    throw err;
  }
}

export async function fetchAsyncStatsGraph(
  client: TelegramClient,
  id: string,
  title: string,
  token: string,
  statsDc?: number,
  options?: {forceStep?: boolean; xIsHours?: boolean}
): Promise<ParsedTelegramGraph | null> {
  if (!token) return null;
  try {
    const {result} = await invokeOnStatsDc<Api.TypeStatsGraph>(
      client,
      new Api.stats.LoadAsyncGraph({token}),
      statsDc
    );
    return parseTelegramStatsGraph(id, title, result, options);
  } catch {
    return null;
  }
}

function toMetricValue(
  obj: Api.TypeStatsAbsValueAndPrev | undefined
): StatsMetricValue | undefined {
  if (!obj || !(obj instanceof Api.StatsAbsValueAndPrev)) return undefined;
  return {
    current: typeof obj.current === 'number' ? obj.current : 0,
    previous: typeof obj.previous === 'number' ? obj.previous : undefined,
  };
}

function parseRecentPostInteractions(
  list: Api.TypePostInteractionCounters[] | undefined
): RecentPostInteractionItem[] {
  if (!Array.isArray(list) || list.length === 0) return [];
  const out: RecentPostInteractionItem[] = [];
  for (const item of list) {
    if (item instanceof Api.PostInteractionCountersMessage) {
      out.push({
        msgId: item.msgId,
        views: item.views ?? 0,
        forwards: item.forwards ?? 0,
        reactions: item.reactions ?? 0,
      });
    }
  }
  return out;
}

export async function fetchChatStats(
  client: TelegramClient,
  peerId: string,
  isBroadcast: boolean
): Promise<ChannelStatsInfo | null> {
  const inputPeer = await resolveInputPeer(client, peerId);
  if (!(inputPeer instanceof Api.InputPeerChannel)) return null;

  let statsDc: number | undefined;
  try {
    const full = await client.invoke(new Api.channels.GetFullChannel({channel: inputPeer}));
    const fc = full.fullChat as Api.ChannelFull | undefined;
    if (fc && typeof fc.statsDc === 'number' && fc.statsDc > 0) {
      statsDc = fc.statsDc;
    }
  } catch {
    // proceed without hint
  }

  if (isBroadcast) {
    const {result: res, dcUsed} = await invokeOnStatsDc<Api.stats.BroadcastStats>(
      client,
      new Api.stats.GetBroadcastStats({channel: inputPeer, dark: true}),
      statsDc
    );
    const pctRaw = res.enabledNotifications;
    const enabledNotificationsPct =
      pctRaw instanceof Api.StatsPercentValue && pctRaw.total > 0
        ? Math.round((pctRaw.part / pctRaw.total) * 10000) / 100
        : undefined;
    return {
      followersCurrent: res.followers?.current,
      followersPrevious: res.followers?.previous,
      viewsPerPostCurrent: res.viewsPerPost?.current,
      viewsPerPostPrevious: res.viewsPerPost?.previous,
      sharesPerPostCurrent: res.sharesPerPost?.current,
      reactionsPerPostCurrent: res.reactionsPerPost?.current,
      periodMinDate: res.period?.minDate,
      periodMaxDate: res.period?.maxDate,
      enabledNotificationsPct,
      followersMetric: toMetricValue(res.followers),
      viewsPerPostMetric: toMetricValue(res.viewsPerPost),
      sharesPerPostMetric: toMetricValue(res.sharesPerPost),
      reactionsPerPostMetric: toMetricValue(res.reactionsPerPost),
      viewsPerStoryMetric: toMetricValue(res.viewsPerStory),
      sharesPerStoryMetric: toMetricValue(res.sharesPerStory),
      reactionsPerStoryMetric: toMetricValue(res.reactionsPerStory),
      growthGraph: parseTelegramStatsGraph('growth', 'Рост', res.growthGraph),
      followersGraph: parseTelegramStatsGraph('followers', 'Подписчики', res.followersGraph),
      muteGraph: parseTelegramStatsGraph('mute', 'Уведомления', res.muteGraph),
      topHoursGraph: parseTelegramStatsGraph('topHours', 'Просмотры по часам', res.topHoursGraph, {
        xIsHours: true,
      }),
      interactionsGraph: parseTelegramStatsGraph('interactions', 'Активность', res.interactionsGraph, {
        forceStep: true,
      }),
      ivInteractionsGraph: parseTelegramStatsGraph(
        'ivInteractions',
        'Instant View',
        res.ivInteractionsGraph
      ),
      viewsBySourceGraph: parseTelegramStatsGraph(
        'viewsBySource',
        'Источники просмотров',
        res.viewsBySourceGraph
      ),
      newFollowersBySourceGraph: parseTelegramStatsGraph(
        'newFollowersBySource',
        'Источники подписок',
        res.newFollowersBySourceGraph
      ),
      languagesGraph: parseTelegramStatsGraph('languages', 'Языки', res.languagesGraph),
      reactionsByEmotionGraph: parseTelegramStatsGraph(
        'reactionsByEmotion',
        'Типы реакций',
        res.reactionsByEmotionGraph
      ),
      storyInteractionsGraph: parseTelegramStatsGraph(
        'storyInteractions',
        'Активность историй',
        res.storyInteractionsGraph,
        {forceStep: true}
      ),
      storyReactionsByEmotionGraph: parseTelegramStatsGraph(
        'storyReactionsByEmotion',
        'Реакции на истории',
        res.storyReactionsByEmotionGraph
      ),
      recentPostsInteractions: parseRecentPostInteractions(res.recentPostsInteractions),
      statsDc: dcUsed ?? statsDc,
      rawSummary: 'Статистика канала загружена',
    };
  }

  const {result: res, dcUsed} = await invokeOnStatsDc<Api.stats.MegagroupStats>(
    client,
    new Api.stats.GetMegagroupStats({channel: inputPeer, dark: true}),
    statsDc
  );
  return {
    followersCurrent: res.members?.current,
    followersPrevious: res.members?.previous,
    messagesCurrent: res.messages?.current,
    postersCurrent: res.posters?.current,
    periodMinDate: res.period?.minDate,
    periodMaxDate: res.period?.maxDate,
    followersMetric: toMetricValue(res.members),
    messagesMetric: toMetricValue(res.messages),
    viewersMetric: toMetricValue(res.viewers),
    postersMetric: toMetricValue(res.posters),
    growthGraph: parseTelegramStatsGraph('growth', 'Рост', res.growthGraph),
    followersGraph: parseTelegramStatsGraph('members', 'Участники', res.membersGraph),
    newFollowersBySourceGraph: parseTelegramStatsGraph(
      'newMembersBySource',
      'Источники участников',
      res.newMembersBySourceGraph
    ),
    languagesGraph: parseTelegramStatsGraph('languages', 'Языки', res.languagesGraph),
    messagesGraph: parseTelegramStatsGraph('messages', 'Сообщения', res.messagesGraph),
    actionsGraph: parseTelegramStatsGraph('actions', 'Действия', res.actionsGraph),
    topHoursGraph: parseTelegramStatsGraph('topHours', 'Активность по часам', res.topHoursGraph, {
      xIsHours: true,
    }),
    weekdaysGraph: parseTelegramStatsGraph('weekdays', 'По дням недели', res.weekdaysGraph),
    statsDc: dcUsed ?? statsDc,
    rawSummary: 'Статистика супергруппы загружена',
  };
}

export async function fetchStarsRevenueStats(
  client: TelegramClient,
  peerId: string
): Promise<StarsRevenueStatsInfo | null> {
  try {
    const inputPeer = await resolveInputPeer(client, peerId);
    const {result: res} = await invokeOnStatsDc<Api.payments.StarsRevenueStats>(
      client,
      new Api.payments.GetStarsRevenueStats({
        peer: inputPeer,
        dark: true,
      })
    );
    if (!(res instanceof Api.payments.StarsRevenueStats)) return null;
    const status = res.status;
    return {
      currentBalance: parseStarsAmountValue(status?.currentBalance),
      availableBalance: parseStarsAmountValue(status?.availableBalance),
      overallRevenue: parseStarsAmountValue(status?.overallRevenue),
      usdRate: typeof res.usdRate === 'number' && Number.isFinite(res.usdRate) ? res.usdRate : 0,
      withdrawalEnabled: Boolean(status?.withdrawalEnabled),
      revenueGraph: parseTelegramStatsGraph('starsRevenue', 'Доход в звёздах', res.revenueGraph),
      topHoursGraph: res.topHoursGraph
        ? parseTelegramStatsGraph('starsTopHours', 'Доход по часам', res.topHoursGraph, {
            xIsHours: true,
          })
        : null,
    };
  } catch {
    return null;
  }
}

export async function fetchChannelRecommendations(
  client: TelegramClient,
  peerId: string
): Promise<RecommendedChannelItem[]> {
  const inputPeer = await resolveInputPeer(client, peerId);
  if (!(inputPeer instanceof Api.InputPeerChannel)) return [];
  const res = await client.invoke(
    new Api.channels.GetChannelRecommendations({channel: inputPeer})
  );
  const out: RecommendedChannelItem[] = [];
  for (const chat of res.chats ?? []) {
    if (chat instanceof Api.Channel) {
      out.push({
        id: `-100${chat.id.toString()}`,
        title: chat.title,
        username: chat.username,
        participantsCount: chat.participantsCount,
        entity: chat,
      });
    }
  }
  return out;
}

export interface ChannelStarTransactionItem {
  id: string;
  stars: number;
  date: number;
  senderName: string;
  senderId?: string;
  isAnonymous: boolean;
  isReaction: boolean;
  isGift: boolean;
  refund?: boolean;
  msgId?: number;
  title?: string;
  description?: string;
}

export interface ChannelStarsBalanceInfo {
  balance: number;
  transactions: ChannelStarTransactionItem[];
  reactionsTotal: number;
  reactionsCount: number;
  entities: Array<{id: string; entity: unknown}>;
}

function parseStarsAmountValue(val: unknown): number {
  if (typeof val === 'number') return val;
  if (!val || typeof val !== 'object') return 0;
  const rec = val as {amount?: {toString: () => string}; nanos?: number};
  const whole = rec.amount ? Number(rec.amount.toString()) : 0;
  const nanos = typeof rec.nanos === 'number' ? rec.nanos / 1e9 : 0;
  if (!Number.isFinite(whole)) return 0;
  const total = whole + (Number.isFinite(nanos) ? nanos : 0);
  return Math.round(total * 100) / 100;
}

export async function fetchChannelStarsBalance(
  client: TelegramClient,
  peerId: string
): Promise<ChannelStarsBalanceInfo> {
  const inputPeer = await resolveInputPeer(client, peerId);
  let balance = 0;
  const entities: Array<{id: string; entity: unknown}> = [];
  const seenEntityIds = new Set<string>();
  let users: Api.TypeUser[] = [];
  let chats: Api.TypeChat[] = [];
  let history: Api.StarsTransaction[] = [];

  try {
    const statusRes = await client.invoke(
      new Api.payments.GetStarsStatus({peer: inputPeer})
    );
    if (statusRes instanceof Api.payments.StarsStatus) {
      balance = parseStarsAmountValue(statusRes.balance);
    }
  } catch {
    // try transactions call directly below
  }

  const txRes = await client.invoke(
    new Api.payments.GetStarsTransactions({
      peer: inputPeer,
      offset: '',
      limit: 60,
    })
  );

  if (txRes instanceof Api.payments.StarsStatus) {
    if (!balance && txRes.balance) {
      balance = parseStarsAmountValue(txRes.balance);
    }
    users = txRes.users ?? [];
    chats = txRes.chats ?? [];
    history = (txRes.history ?? []).filter(
      (tx): tx is Api.StarsTransaction => tx instanceof Api.StarsTransaction
    );
  }

  for (const u of users) {
    if (u instanceof Api.User && u.id !== undefined) {
      const id = u.id.toString();
      if (!seenEntityIds.has(id)) {
        seenEntityIds.add(id);
        entities.push({id, entity: u});
      }
    }
  }
  for (const c of chats) {
    if ((c instanceof Api.Channel || c instanceof Api.Chat) && c.id !== undefined) {
      const id = c instanceof Api.Channel ? `-100${c.id.toString()}` : `-${c.id.toString()}`;
      if (!seenEntityIds.has(id)) {
        seenEntityIds.add(id);
        entities.push({id, entity: c});
      }
    }
  }

  const transactions: ChannelStarTransactionItem[] = history.map((tx) => {
    const stars = parseStarsAmountValue(tx.amount);
    const txPeer = tx.peer;
    let senderName = 'Telegram';
    let senderId: string | undefined;
    let isAnonymous = false;

    if (txPeer instanceof Api.StarsTransactionPeer) {
      const inner = txPeer.peer;
      if (inner instanceof Api.PeerUser) {
        const uid = inner.userId.toString();
        const u = users.find(
          (item): item is Api.User => item instanceof Api.User && item.id.toString() === uid
        );
        senderId = uid;
        senderName = u
          ? [u.firstName, u.lastName].filter(Boolean).join(' ').trim() ||
            (u.username ? `@${u.username}` : `ID ${uid}`)
          : `ID ${uid}`;
      } else if (inner instanceof Api.PeerChannel) {
        const cid = inner.channelId.toString();
        const c = chats.find(
          (item): item is Api.Channel => item instanceof Api.Channel && item.id.toString() === cid
        );
        senderId = `-100${cid}`;
        senderName = c?.title || `Канал ${cid}`;
      } else if (inner instanceof Api.PeerChat) {
        const gid = inner.chatId.toString();
        const g = chats.find(
          (item): item is Api.Chat => item instanceof Api.Chat && item.id.toString() === gid
        );
        senderId = `-${gid}`;
        senderName = g?.title || `Группа ${gid}`;
      }
    } else if (txPeer instanceof Api.StarsTransactionPeerUnsupported) {
      isAnonymous = true;
      senderName = 'Анонимно';
    } else if (txPeer instanceof Api.StarsTransactionPeerAppStore) {
      senderName = 'App Store';
    } else if (txPeer instanceof Api.StarsTransactionPeerPlayMarket) {
      senderName = 'Google Play';
    } else if (txPeer instanceof Api.StarsTransactionPeerPremiumBot) {
      senderName = 'Premium Bot';
    } else if (txPeer instanceof Api.StarsTransactionPeerFragment) {
      senderName = 'Fragment';
    } else if (txPeer instanceof Api.StarsTransactionPeerAds) {
      senderName = 'Telegram Ads';
    } else if (txPeer instanceof Api.StarsTransactionPeerAPI) {
      senderName = 'Telegram API';
    } else {
      isAnonymous = Boolean(tx.reaction);
      senderName = tx.reaction ? 'Анонимно' : 'Telegram';
    }

    return {
      id: tx.id,
      stars,
      date: tx.date,
      senderName,
      senderId,
      isAnonymous,
      isReaction: Boolean(tx.reaction),
      isGift: Boolean(tx.gift || tx.stargift),
      refund: Boolean(tx.refund),
      msgId: typeof tx.msgId === 'number' && tx.msgId > 0 ? tx.msgId : undefined,
      title: tx.title || undefined,
      description: tx.description || undefined,
    };
  });

  const reactionTxs = transactions.filter((t) => t.isReaction && t.stars > 0);
  const reactionsTotal = reactionTxs.reduce((sum, t) => sum + t.stars, 0);

  return {
    balance,
    transactions,
    reactionsTotal,
    reactionsCount: reactionTxs.length,
    entities,
  };
}

