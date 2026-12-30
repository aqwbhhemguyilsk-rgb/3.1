import {useEffect, useState} from 'react';
import {Api, type TelegramClient} from 'teleproto';
import {getAvailableReactionMeta} from '../services/reactionsService';

export const DEFAULT_DOUBLE_TAP_REACTION_KEY = 'luna_default_double_tap_reaction';
export const DEFAULT_DOUBLE_TAP_REACTION_FALLBACK = '❤️';

const listeners = new Set<(emoticon: string) => void>();

export function getDefaultDoubleTapReaction(): string {
  try {
    const raw = localStorage.getItem(DEFAULT_DOUBLE_TAP_REACTION_KEY);
    if (raw && raw.trim()) {
      return raw.trim();
    }
  } catch {
    // ignore storage read error
  }
  return DEFAULT_DOUBLE_TAP_REACTION_FALLBACK;
}

export function setDefaultDoubleTapReaction(emoticon: string): void {
  const clean = emoticon.trim() || DEFAULT_DOUBLE_TAP_REACTION_FALLBACK;
  try {
    localStorage.setItem(DEFAULT_DOUBLE_TAP_REACTION_KEY, clean);
  } catch {
    // ignore storage write error
  }
  for (const listener of listeners) {
    try {
      listener(clean);
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeDefaultDoubleTapReaction(
  listener: (emoticon: string) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useDefaultDoubleTapReaction(): string {
  const [reaction, setReaction] = useState<string>(() => getDefaultDoubleTapReaction());

  useEffect(() => {
    const onChange = (next: string) => setReaction(next);
    const unsubscribe = subscribeDefaultDoubleTapReaction(onChange);
    const onStorage = (e: StorageEvent) => {
      if (e.key === DEFAULT_DOUBLE_TAP_REACTION_KEY) {
        setReaction(getDefaultDoubleTapReaction());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsubscribe();
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return reaction;
}

export async function syncDefaultReactionWithTelegram(
  client: TelegramClient | null,
  selectedEmoticon: string
): Promise<boolean> {
  if (!client || !client.connected) return false;
  try {
    const canonicalEmoticon =
      getAvailableReactionMeta(selectedEmoticon)?.reaction ?? selectedEmoticon;
    await client.invoke(
      new Api.messages.SetDefaultReaction({
        reaction: new Api.ReactionEmoji({emoticon: canonicalEmoticon}),
      })
    );
    return true;
  } catch (err) {
    console.warn('[Reactions] Не удалось синхронизировать быструю реакцию:', err);
    return false;
  }
}
