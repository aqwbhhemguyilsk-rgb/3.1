import { Api } from 'teleproto';
import type { ChatDialog, ChatMessage } from '../types/telegram';

export interface ChatPermissionsState {
  canWrite: boolean; // true = можно писать и показывать панель ввода; false = скрыть ввод, стикеры и скрепку
  isBroadcastChannel: boolean; // true = это канал (broadcast), а не группа
  isLeftChannel: boolean; // true = пользователь ещё не подписан на канал
  canDeleteMessages?: boolean; // true = есть право удалять любые сообщения в чате/канале (или это личный чат)
  canManage?: boolean; // true = пользователь владелец или имеет хотя бы одно право администратора
  restrictionReason?: string;
}

export function hasChatAdminRights(
  rights: Api.TypeChatAdminRights | null | undefined
): boolean {
  if (!rights || !(rights instanceof Api.ChatAdminRights)) return false;
  return Boolean(
    rights.changeInfo ||
      rights.postMessages ||
      rights.editMessages ||
      rights.deleteMessages ||
      rights.banUsers ||
      rights.inviteUsers ||
      rights.pinMessages ||
      rights.addAdmins ||
      rights.manageCall ||
      rights.manageTopics ||
      rights.anonymous ||
      rights.postStories ||
      rights.editStories ||
      rights.deleteStories
  );
}

export function isServiceMessage(msg: ChatMessage | null | undefined): boolean {
  if (!msg) return false;
  return Boolean(msg.serviceAction) || msg.rawMessage instanceof Api.MessageService;
}

export function isChannelOrGroupCreateMessage(msg: ChatMessage | null | undefined): boolean {
  if (!msg) return false;
  const actionClass = msg.serviceAction?.actionClass;
  if (
    actionClass === 'MessageActionChannelCreate' ||
    actionClass === 'MessageActionChatCreate'
  ) {
    return true;
  }
  if (msg.rawMessage instanceof Api.MessageService) {
    return (
      msg.rawMessage.action instanceof Api.MessageActionChannelCreate ||
      msg.rawMessage.action instanceof Api.MessageActionChatCreate
    );
  }
  return false;
}

export function canForwardMessage(msg: ChatMessage | null | undefined): boolean {
  if (!msg) return false;
  if (msg.id <= 0) return false;
  if (msg.isDeleted) return false;
  if (isServiceMessage(msg)) return false;
  return true;
}

export function checkChatWritePermissions(entity: unknown): ChatPermissionsState {
  if (!entity) {
    return {
      canWrite: true,
      isBroadcastChannel: false,
      isLeftChannel: false,
      canDeleteMessages: true,
    };
  }

  // 1. Личный чат с пользователем или «Избранное» -> писать всегда можно (если не удалённый аккаунт)
  if (entity instanceof Api.User) {
    if (entity.deleted) {
      return {
        canWrite: false,
        isBroadcastChannel: false,
        isLeftChannel: false,
        canDeleteMessages: true,
        restrictionReason: 'Аккаунт удалён',
      };
    }
    return {
      canWrite: true,
      isBroadcastChannel: false,
      isLeftChannel: false,
      canDeleteMessages: true,
      canManage: false,
    };
  }

  // 2. Канал или Супергруппа (Api.Channel)
  if (entity instanceof Api.Channel) {
    const isBroadcast = Boolean(entity.broadcast); // true = канал, false = супергруппа
    const isLeft = Boolean(entity.left);
    const isCreator = Boolean(entity.creator);
    const isAdmin = hasChatAdminRights(entity.adminRights);
    const canManage = isCreator || isAdmin;
    const canDelete = isCreator || Boolean(entity.adminRights?.deleteMessages);

    // Если это КАНАЛ (broadcast === true):
    // Писать могут ТОЛЬКО создатель (creator) или админ с правом postMessages!
    // Удалять могут ТОЛЬКО создатель (creator) или админ с правом deleteMessages!
    if (isBroadcast) {
      const canPost = Boolean(entity.adminRights?.postMessages);

      if (!isCreator && !canPost) {
        return {
          canWrite: false,
          isBroadcastChannel: true,
          isLeftChannel: isLeft,
          canDeleteMessages: canDelete,
          canManage,
        };
      }
      return {
        canWrite: true,
        isBroadcastChannel: true,
        isLeftChannel: isLeft,
        canDeleteMessages: canDelete,
        canManage,
      };
    }

    // Если это СУПЕРГРУППА (broadcast === false):
    // Админы и создатель могут писать всегда
    if (canManage) {
      return {
        canWrite: true,
        isBroadcastChannel: false,
        isLeftChannel: isLeft,
        canDeleteMessages: canDelete,
        canManage: true,
      };
    }

    // Проверяем персональный бан (bannedRights) или общие ограничения группы (defaultBannedRights)
    const userBannedSend = Boolean(entity.bannedRights?.sendMessages);
    const defaultBannedSend = Boolean(entity.defaultBannedRights?.sendMessages);

    if (userBannedSend || defaultBannedSend) {
      return {
        canWrite: false,
        isBroadcastChannel: false,
        isLeftChannel: isLeft,
        canDeleteMessages: false,
        canManage: false,
        restrictionReason: 'Администраторы запретили отправку сообщений в этой группе',
      };
    }

    return {
      canWrite: true,
      isBroadcastChannel: false,
      isLeftChannel: isLeft,
      canDeleteMessages: false,
      canManage: false,
    };
  }

  // 3. Обычная базовая группа (Api.Chat)
  if (entity instanceof Api.Chat) {
    const isKicked = Boolean((entity as { kicked?: boolean }).kicked);
    const isCreator = Boolean(entity.creator);
    const canManage = isCreator || hasChatAdminRights(entity.adminRights);
    const canDelete = isCreator || Boolean(entity.adminRights?.deleteMessages);
    if (entity.deactivated || isKicked || entity.left) {
      return {
        canWrite: false,
        isBroadcastChannel: false,
        isLeftChannel: true,
        canDeleteMessages: false,
        canManage: false,
        restrictionReason: 'Вы не состоите в этом чате',
      };
    }
    if (!canManage && entity.defaultBannedRights?.sendMessages) {
      return {
        canWrite: false,
        isBroadcastChannel: false,
        isLeftChannel: false,
        canDeleteMessages: false,
        canManage: false,
        restrictionReason: 'Отправка сообщений запрещена',
      };
    }
    return {
      canWrite: true,
      isBroadcastChannel: false,
      isLeftChannel: false,
      canDeleteMessages: canDelete,
      canManage,
    };
  }

  return {
    canWrite: true,
    isBroadcastChannel: false,
    isLeftChannel: false,
    canDeleteMessages: true,
    canManage: false,
  };
}

export const canSendMessagesInChat = checkChatWritePermissions;

export interface ForwardContentRequirements {
  text?: boolean;
  photo?: boolean;
  video?: boolean;
  roundVideo?: boolean;
  audio?: boolean;
  voice?: boolean;
  document?: boolean;
  sticker?: boolean;
  poll?: boolean;
  media?: boolean;
}

type BannedRightsLike = {
  untilDate?: number;
  sendMessages?: boolean;
  sendMedia?: boolean;
  sendPhotos?: boolean;
  sendVideos?: boolean;
  sendRoundvideos?: boolean;
  sendAudios?: boolean;
  sendVoices?: boolean;
  sendDocs?: boolean;
  sendStickers?: boolean;
  sendPolls?: boolean;
  sendPlain?: boolean;
};

function isRightsActive(rights: BannedRightsLike | null | undefined, nowSec: number): boolean {
  if (!rights) return false;
  const until = typeof rights.untilDate === 'number' ? rights.untilDate : 0;
  if (until > 0 && until !== 2147483647 && until <= nowSec) {
    return false;
  }
  return true;
}

function isForwardBlockedByRights(
  rights: BannedRightsLike | null | undefined,
  req: ForwardContentRequirements | undefined,
  nowSec: number
): boolean {
  if (!isRightsActive(rights, nowSec) || !rights) return false;
  if (rights.sendMessages) return true;
  if (!req) {
    return Boolean(rights.sendPlain && rights.sendMedia);
  }
  if (req.text && rights.sendPlain) return true;
  if (req.media && rights.sendMedia) return true;
  if (req.photo && (rights.sendPhotos || rights.sendMedia)) return true;
  if (req.video && (rights.sendVideos || rights.sendMedia)) return true;
  if (req.roundVideo && (rights.sendRoundvideos || rights.sendMedia)) return true;
  if (req.audio && (rights.sendAudios || rights.sendMedia)) return true;
  if (req.voice && (rights.sendVoices || rights.sendMedia)) return true;
  if (req.document && (rights.sendDocs || rights.sendMedia)) return true;
  if (req.sticker && (rights.sendStickers || rights.sendMedia)) return true;
  if (req.poll && rights.sendPolls) return true;
  return false;
}

export function getForwardRequirementsForMessages(
  messages: Array<ChatMessage | null | undefined>
): ForwardContentRequirements {
  const req: ForwardContentRequirements = {};
  for (const msg of messages) {
    if (!msg) continue;
    if (msg.richMedia?.kind === 'poll') {
      req.poll = true;
      continue;
    }
    const media = msg.media;
    if (!media) {
      if (msg.text?.trim()) {
        req.text = true;
      }
      continue;
    }
    switch (media.type) {
      case 'photo':
        req.photo = true;
        break;
      case 'video':
        if (media.isRound) {
          req.roundVideo = true;
        } else {
          req.video = true;
        }
        break;
      case 'audio':
        req.audio = true;
        break;
      case 'voice':
        req.voice = true;
        break;
      case 'sticker':
        req.sticker = true;
        break;
      case 'document':
        req.document = true;
        break;
      default:
        req.media = true;
        break;
    }
  }
  return req;
}

export function canForwardToDialog(
  dialog: ChatDialog,
  requirements?: ForwardContentRequirements
): boolean {
  if (dialog.isSaved) return true;
  if (dialog.isLeft) return false;

  const entity = dialog.entity;
  if (!entity) {
    return true;
  }

  const nowSec = Math.floor(Date.now() / 1000);

  if (entity instanceof Api.User) {
    return !entity.deleted;
  }

  if (entity instanceof Api.Channel) {
    if (entity.left) return false;
    if (entity.broadcast) {
      return Boolean(entity.creator || entity.adminRights?.postMessages);
    }
    if (entity.creator || entity.adminRights) {
      return true;
    }
    const banned = entity.bannedRights as BannedRightsLike | undefined;
    const defBanned = entity.defaultBannedRights as BannedRightsLike | undefined;
    if (isForwardBlockedByRights(banned, requirements, nowSec)) return false;
    if (isForwardBlockedByRights(defBanned, requirements, nowSec)) return false;
    return true;
  }

  if (entity instanceof Api.Chat) {
    const isKicked = Boolean((entity as {kicked?: boolean}).kicked);
    if (entity.deactivated || isKicked || entity.left) return false;
    if (entity.creator || entity.adminRights) return true;
    const defBanned = entity.defaultBannedRights as BannedRightsLike | undefined;
    if (isForwardBlockedByRights(defBanned, requirements, nowSec)) return false;
    return true;
  }

  return true;
}
