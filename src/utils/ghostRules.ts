import type {GhostChatOverride, GhostSettings} from '../types/telegram';

export interface EffectiveGhostFlags {
  hideOnline: boolean;
  hideRead: boolean;
  hideTyping: boolean;
  hideStoriesRead: boolean;
  hideMediaListen: boolean;
}

/**
 * Resolves effective Ghost Mode flags for a specific chat, applying
 * per-chat overrides on top of global settings.
 */
export function resolveGhostForChat(
  ghost: GhostSettings,
  chatId?: string | null
): EffectiveGhostFlags {
  const override: GhostChatOverride | undefined =
    chatId && ghost.perChat ? ghost.perChat[chatId] : undefined;

  const hideOnline = override?.hideOnline ?? ghost.hideOnline;
  const hideRead = override?.hideRead ?? ghost.hideRead;
  const hideTyping = override?.hideTyping ?? ghost.hideTyping;
  const hideStoriesRead =
    override?.hideStoriesRead ?? Boolean(ghost.hideStoriesRead);
  const hideMediaListen =
    override?.hideMediaListen ?? Boolean(ghost.hideMediaListen);

  return {
    hideOnline,
    hideRead,
    hideTyping,
    hideStoriesRead,
    hideMediaListen,
  };
}

export function hasAnyGhostEnabled(ghost: GhostSettings): boolean {
  if (
    ghost.hideOnline ||
    ghost.hideRead ||
    ghost.hideTyping ||
    ghost.hideStoriesRead ||
    ghost.hideMediaListen
  ) {
    return true;
  }
  if (!ghost.perChat) return false;
  return Object.values(ghost.perChat).some(
    (o) =>
      o.hideOnline === true ||
      o.hideRead === true ||
      o.hideTyping === true ||
      o.hideStoriesRead === true ||
      o.hideMediaListen === true
  );
}

export function hasChatGhostOverride(
  ghost: GhostSettings,
  chatId: string
): boolean {
  const o = ghost.perChat?.[chatId];
  if (!o) return false;
  return (
    o.hideOnline !== undefined ||
    o.hideRead !== undefined ||
    o.hideTyping !== undefined ||
    o.hideStoriesRead !== undefined ||
    o.hideMediaListen !== undefined
  );
}

export function countChatGhostOverrides(ghost: GhostSettings): number {
  if (!ghost.perChat) return 0;
  return Object.keys(ghost.perChat).filter((id) =>
    hasChatGhostOverride(ghost, id)
  ).length;
}

export function patchChatGhostOverride(
  ghost: GhostSettings,
  chatId: string,
  patch: Partial<GhostChatOverride>
): GhostSettings {
  const prev = ghost.perChat?.[chatId] ?? {};
  const merged: GhostChatOverride = {...prev, ...patch};

  // Drop keys explicitly reset to undefined
  const clean: GhostChatOverride = {};
  if (merged.hideOnline !== undefined) clean.hideOnline = merged.hideOnline;
  if (merged.hideRead !== undefined) clean.hideRead = merged.hideRead;
  if (merged.hideTyping !== undefined) clean.hideTyping = merged.hideTyping;
  if (merged.hideStoriesRead !== undefined) {
    clean.hideStoriesRead = merged.hideStoriesRead;
  }
  if (merged.hideMediaListen !== undefined) {
    clean.hideMediaListen = merged.hideMediaListen;
  }

  const nextPerChat: Record<string, GhostChatOverride> = {
    ...(ghost.perChat ?? {}),
  };

  if (Object.keys(clean).length === 0) {
    delete nextPerChat[chatId];
  } else {
    nextPerChat[chatId] = clean;
  }

  return {
    ...ghost,
    perChat: Object.keys(nextPerChat).length > 0 ? nextPerChat : undefined,
  };
}

export function removeChatGhostOverride(
  ghost: GhostSettings,
  chatId: string
): GhostSettings {
  if (!ghost.perChat || !(chatId in ghost.perChat)) return ghost;
  const nextPerChat = {...ghost.perChat};
  delete nextPerChat[chatId];
  return {
    ...ghost,
    perChat: Object.keys(nextPerChat).length > 0 ? nextPerChat : undefined,
  };
}
