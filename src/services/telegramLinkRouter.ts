import {Api, TelegramClient} from 'teleproto';
import bigInt from 'big-integer';
import type {MiniAppLaunchParams} from '../types/telegram';

export type TelegramLinkEntity = Api.TypeUser | Api.TypeChat;

export interface LinkRouterCallbacks {
  openChatWithEntity: (
    entity: TelegramLinkEntity,
    scrollToMsgId?: number,
    botStartPayload?: string
  ) => void;
  openStickerPackByShortName: (shortName: string) => Promise<void>;
  openInvitePreviewModal: (
    inviteHash: string,
    inviteInfo: Api.ChatInvite | Api.ChatInvitePeek
  ) => void;
  openMiniApp?: (params: MiniAppLaunchParams) => void;
  openStoryByPeerId?: (
    peerId: string,
    storyId: number,
    fallbackName?: string
  ) => Promise<void> | void;
  showToast: (text: string) => void;
}

type GlobalTelegramLinkHandler = (rawUrl: string) => Promise<boolean> | boolean;

let globalTelegramLinkHandler: GlobalTelegramLinkHandler | null = null;

export function registerGlobalTelegramLinkHandler(
  handler: GlobalTelegramLinkHandler | null
): () => void {
  globalTelegramLinkHandler = handler;
  return () => {
    if (globalTelegramLinkHandler === handler) {
      globalTelegramLinkHandler = null;
    }
  };
}

export function tryOpenTelegramLinkGlobally(rawUrl: string): boolean {
  if (!isTelegramInternalUrl(rawUrl) || !globalTelegramLinkHandler) {
    return false;
  }
  void globalTelegramLinkHandler(rawUrl);
  return true;
}

// Проверка, является ли ссылка внутренней ссылкой Telegram
export function isTelegramInternalUrl(rawUrl: string): boolean {
  const clean = rawUrl.trim().toLowerCase();
  if (!clean) return false;
  return (
    clean.startsWith('tg://') ||
    /^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)\//i.test(clean)
  );
}

function normalizeTelegramUrl(rawUrl: string): URL | null {
  let normalized = rawUrl.trim();
  if (!normalized) return null;

  if (/^tg:\/\//i.test(normalized)) {
    const withoutScheme = normalized.replace(/^tg:\/\//i, '');
    const tgUrl = new URL(`https://t.me/${withoutScheme}`);
    const host = tgUrl.hostname.toLowerCase();
    // Handle tg://resolve?domain=...&post=...&start=...&startapp=...
    if (host === 't.me') {
      const action = tgUrl.pathname.replace(/^\/+/, '').split('/')[0]?.toLowerCase();
      if (action === 'resolve') {
        const domain = tgUrl.searchParams.get('domain')?.replace(/^@+/, '').trim();
        const story = tgUrl.searchParams.get('story')?.trim();
        const post = tgUrl.searchParams.get('post')?.trim();
        if (domain) {
          const forwardParams = new URLSearchParams();
          for (const key of ['start', 'startapp', 'tgWebAppStartParam', 'mode']) {
            const val = tgUrl.searchParams.get(key);
            if (val !== null && val.trim() !== '') {
              forwardParams.set(key, val.trim());
            }
          }
          const qs = forwardParams.toString();
          const pathSuffix =
            story && /^\d+$/.test(story)
              ? `/s/${encodeURIComponent(story)}`
              : post
                ? `/${encodeURIComponent(post)}`
                : '';
          normalized = `https://t.me/${encodeURIComponent(domain)}${pathSuffix}${qs ? `?${qs}` : ''}`;
        } else {
          return null;
        }
      } else if (action === 'join') {
        const invite = tgUrl.searchParams.get('invite');
        if (!invite) return null;
        normalized = `https://t.me/+${encodeURIComponent(invite)}`;
      } else if (action === 'addstickers') {
        const set = tgUrl.searchParams.get('set');
        if (!set) return null;
        normalized = `https://t.me/addstickers/${encodeURIComponent(set)}`;
      } else if (action === 'addemoji') {
        const set = tgUrl.searchParams.get('set');
        if (!set) return null;
        normalized = `https://t.me/addemoji/${encodeURIComponent(set)}`;
      } else if (action === 'privatepost') {
        const channel = tgUrl.searchParams.get('channel');
        const post = tgUrl.searchParams.get('post');
        if (channel && post) {
          normalized = `https://t.me/c/${encodeURIComponent(channel)}/${encodeURIComponent(post)}`;
        } else {
          return null;
        }
      } else {
        return tgUrl;
      }
    }
  } else if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  try {
    return new URL(normalized);
  } catch {
    return null;
  }
}

// Главный обработчик нажатия на ссылку Telegram внутри клиента Luna
export async function openTelegramLinkInApp(
  rawUrl: string,
  client: TelegramClient | null,
  callbacks: LinkRouterCallbacks
): Promise<boolean> {
  const urlStr = rawUrl.trim();
  if (!isTelegramInternalUrl(urlStr)) return false;

  if (!client) {
    callbacks.showToast('Нет подключения к Telegram');
    return true;
  }

  try {
    const parsed = normalizeTelegramUrl(urlStr);
    if (!parsed) {
      callbacks.showToast('Некорректная ссылка Telegram');
      return true;
    }

    const segments = parsed.pathname
      .split('/')
      .filter(Boolean)
      .map((s) => {
        try {
          return decodeURIComponent(s);
        } catch {
          return s;
        }
      });

    if (segments.length === 0) return true;

    const first = segments[0];
    const firstLower = first.toLowerCase();

    // 0. Прямые ссылки на сообщения: tg://openmessage?user_id=...&message_id=... или chat_id=...
    if (firstLower === 'openmessage') {
      const uid = parsed.searchParams.get('user_id')?.replace(/[^\d]/g, '');
      const cid = parsed.searchParams.get('chat_id')?.replace(/[^\d]/g, '');
      const msgParam = Number(parsed.searchParams.get('message_id') || '');
      const scrollToMsgId = Number.isFinite(msgParam) && msgParam > 0 ? msgParam : undefined;
      if (uid) {
        const entity = await client.getEntity(new Api.PeerUser({userId: bigInt(uid)}));
        callbacks.openChatWithEntity(entity as TelegramLinkEntity, scrollToMsgId);
        return true;
      }
      if (cid) {
        try {
          const entity = await client.getEntity(new Api.PeerChat({chatId: bigInt(cid)}));
          callbacks.openChatWithEntity(entity as TelegramLinkEntity, scrollToMsgId);
        } catch {
          const entity = await client.getEntity(new Api.PeerChannel({channelId: bigInt(cid)}));
          callbacks.openChatWithEntity(entity as TelegramLinkEntity, scrollToMsgId);
        }
        return true;
      }
      callbacks.showToast('Некорректная ссылка на сообщение');
      return true;
    }

    // 1. Стикерпаки и кастомные эмодзи: t.me/addstickers/<shortName> или t.me/addemoji/<shortName>
    if ((firstLower === 'addstickers' || firstLower === 'addemoji') && segments[1]) {
      await callbacks.openStickerPackByShortName(segments[1]);
      return true;
    }

    // 2. Приватные приглашения: t.me/+<hash> или t.me/joinchat/<hash>
    if (first.startsWith('+') || firstLower === 'joinchat') {
      const hash = first.startsWith('+') ? first.slice(1) : segments[1];
      if (!hash) {
        callbacks.showToast('Некорректная пригласительная ссылка');
        return true;
      }

      const inviteRes = await client.invoke(new Api.messages.CheckChatInvite({hash}));
      if (inviteRes instanceof Api.ChatInviteAlready) {
        callbacks.openChatWithEntity(inviteRes.chat);
      } else if (
        inviteRes instanceof Api.ChatInvite ||
        inviteRes instanceof Api.ChatInvitePeek
      ) {
        callbacks.openInvitePreviewModal(hash, inviteRes);
      } else {
        callbacks.showToast('Не удалось получить информацию о приглашении');
      }
      return true;
    }

    // 3. Приватный пост или история по ID канала: t.me/c/<channelId>/<msgId> или t.me/c/<channelId>/s/<storyId>
    if (firstLower === 'c' && segments[1]) {
      const cleanChannelId = segments[1].replace(/[^\d]/g, '');
      if (!cleanChannelId) {
        callbacks.showToast('Некорректная ссылка на канал');
        return true;
      }
      const channelId = bigInt(cleanChannelId);
      const isPrivateStoryLink =
        segments[2]?.toLowerCase() === 's' &&
        Boolean(segments[3] && /^\d+$/.test(segments[3]));
      const entity = await client.getEntity(new Api.PeerChannel({channelId}));
      if (isPrivateStoryLink && callbacks.openStoryByPeerId) {
        const storyId = Number(segments[3]);
        const title =
          entity instanceof Api.Channel ? entity.title : undefined;
        await callbacks.openStoryByPeerId(`-100${cleanChannelId}`, storyId, title);
        return true;
      }
      const parsedMsgId = segments[2] ? Number(segments[2]) : NaN;
      const scrollToMsgId =
        Number.isFinite(parsedMsgId) && parsedMsgId > 0 ? parsedMsgId : undefined;
      callbacks.openChatWithEntity(entity as TelegramLinkEntity, scrollToMsgId);
      return true;
    }

    // 4. Публичный @username, пост t.me/<username>/<msgId> или Mini App t.me/<botname>/<appname>
    const username = first.replace(/^@+/, '').trim();
    if (!username || !/^[a-zA-Z0-9_]{3,32}$/.test(username)) {
      callbacks.showToast('Не удалось распознать ссылку Telegram');
      return true;
    }

    const secondSegment = segments[1]?.trim();
    const thirdSegment = segments[2]?.trim();
    const isStoryLink =
      secondSegment?.toLowerCase() === 's' &&
      Boolean(thirdSegment && /^\d+$/.test(thirdSegment));
    const storyLinkId = isStoryLink ? Number(thirdSegment) : NaN;
    const isNumericPostId = Boolean(secondSegment && /^\d+$/.test(secondSegment));
    const parsedPostId = isNumericPostId ? Number(secondSegment) : NaN;
    const postId =
      Number.isFinite(parsedPostId) && parsedPostId > 0 ? parsedPostId : undefined;
    const startPayload = parsed.searchParams.get('start')?.trim() || undefined;
    const startAppParam =
      parsed.searchParams.get('startapp')?.trim() ||
      parsed.searchParams.get('tgWebAppStartParam')?.trim() ||
      undefined;
    const isFullscreenMode = parsed.searchParams.get('mode') === 'fullscreen';

    const resolved = await client.invoke(new Api.contacts.ResolveUsername({username}));
    const resolvedUser = resolved.users?.[0];
    const resolvedChat = resolved.chats?.[0];
    const targetEntity: TelegramLinkEntity | undefined =
      resolvedUser || resolvedChat;

    // 4a. Прямая ссылка на историю: t.me/<username>/s/<storyId>
    if (isStoryLink && Number.isFinite(storyLinkId) && storyLinkId > 0 && targetEntity) {
      if (callbacks.openStoryByPeerId) {
        let canonicalPeerId = '';
        let fallbackName: string | undefined;
        if (resolvedUser instanceof Api.User) {
          canonicalPeerId = resolvedUser.id.toString();
          fallbackName =
            [resolvedUser.firstName, resolvedUser.lastName].filter(Boolean).join(' ').trim() ||
            resolvedUser.username ||
            undefined;
        } else if (resolvedChat instanceof Api.Channel) {
          canonicalPeerId = `-100${resolvedChat.id.toString()}`;
          fallbackName = resolvedChat.title || resolvedChat.username || undefined;
        } else if (resolvedChat instanceof Api.Chat) {
          canonicalPeerId = `-${resolvedChat.id.toString()}`;
          fallbackName = resolvedChat.title || undefined;
        }
        if (canonicalPeerId) {
          await callbacks.openStoryByPeerId(canonicalPeerId, storyLinkId, fallbackName);
          return true;
        }
      }
      callbacks.openChatWithEntity(targetEntity);
      return true;
    }

    if (
      targetEntity instanceof Api.User &&
      targetEntity.bot &&
      callbacks.openMiniApp &&
      ((secondSegment && !isNumericPostId && /^[a-zA-Z0-9_-]{3,32}$/.test(secondSegment)) ||
        Boolean(startAppParam))
    ) {
      const botId = targetEntity.id.toString();
      const botTitle =
        [targetEntity.firstName, targetEntity.lastName].filter(Boolean).join(' ').trim() ||
        targetEntity.username ||
        'Mini App';
      callbacks.openMiniApp({
        botId,
        peerId: botId,
        botTitle,
        botUsername: targetEntity.username || undefined,
        isVerified: Boolean(targetEntity.verified),
        shortName: !isNumericPostId && secondSegment ? secondSegment : undefined,
        startParam: startAppParam,
        mode: !isNumericPostId && secondSegment ? 'app' : 'webview',
        fullscreen: isFullscreenMode,
      });
      return true;
    }

    if (targetEntity) {
      const botStart =
        targetEntity instanceof Api.User && targetEntity.bot && startPayload
          ? startPayload
          : undefined;
      callbacks.openChatWithEntity(targetEntity as TelegramLinkEntity, postId, botStart);
    } else {
      callbacks.showToast(`Пользователь или канал @${username} не найден`);
    }
    return true;
  } catch (err: unknown) {
    const e = err as {errorMessage?: string; message?: string};
    const msg = String(e?.errorMessage || e?.message || '');
    if (msg.includes('INVITE_HASH_EXPIRED') || msg.includes('INVITE_HASH_INVALID')) {
      callbacks.showToast('Срок действия пригласительной ссылки истёк');
    } else if (msg.includes('USERNAME_NOT_OCCUPIED') || msg.includes('USERNAME_INVALID')) {
      callbacks.showToast('Ссылка недействительна или аккаунт не найден');
    } else if (msg.includes('CHANNEL_PRIVATE') || msg.includes('CHANNEL_INVALID')) {
      callbacks.showToast('Нет доступа к этому приватному каналу или группе');
    } else {
      console.warn('[LinkRouter] Ошибка открытия ссылки:', err);
      callbacks.showToast('Не удалось открыть ссылку Telegram');
    }
    return true;
  }
}
