import {useEffect, useRef, useState} from 'react';
import type {TelegramClient} from 'teleproto';
import {telegramService} from '../services/telegramClient';

export type NetworkBannerState = 'connected' | 'offline' | 'connecting';

/**
 * Tracks both browser navigator.onLine status and live GramJS socket connectivity.
 * Accepts either a TelegramClient instance or a getter function (so reconnects/account switches stay in sync).
 */
export function useNetworkStatus(
  clientOrGetter: TelegramClient | null | (() => TelegramClient | null)
): NetworkBannerState {
  const sourceRef = useRef(clientOrGetter);
  sourceRef.current = clientOrGetter;

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isTgConnected, setIsTgConnected] = useState<boolean>(() => {
    const src = sourceRef.current;
    const resolved = typeof src === 'function' ? src() : src;
    return Boolean(resolved?.connected);
  });

  useEffect(() => {
    const sync = () => {
      setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
      const client = sourceRef.current;
      const resolved = typeof client === 'function' ? client() : client;
      setIsTgConnected(Boolean(resolved?.connected));
    };

    const handleOnline = () => {
      setIsOnline(true);
      sync();
    };
    const handleOffline = () => setIsOnline(false);

    const handleVisibility = () => {
      if (!document.hidden) {
        sync();
      }
    };

    sync();
    const unsubscribe = telegramService.subscribeConnectionStatus((connected) => {
      const client = sourceRef.current;
      const resolved = typeof client === 'function' ? client() : client;
      setIsTgConnected(resolved ? Boolean(resolved.connected) : connected);
    });
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);

    const interval = window.setInterval(
      () => {
        if (!document.hidden) {
          sync();
        }
      },
      isTgConnected ? 3000 : 500
    );

    return () => {
      unsubscribe();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(interval);
    };
  }, [isTgConnected]);

  if (!isOnline) return 'offline';
  if (!isTgConnected) return 'connecting';
  return 'connected';
}
