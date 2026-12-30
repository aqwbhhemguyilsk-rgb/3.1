import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  BarChart3,
  Clock,
  Database,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Mic,
  Music,
  Pause,
  Play,
  RefreshCw,
  Smile,
  Sparkles,
  Users,
  Video,
  X,
} from 'lucide-react';
import type {ChatDialog, ChatMessage, UserProfile} from '../types/telegram';
import {getCachedMessagesForChat} from '../services/storage';
import {telegramService} from '../services/telegramClient';
import {
  loadChatStatsCache,
  saveChatStatsCache,
  toSlimStatsMessage,
  type SlimStatsMessage,
} from '../services/chatStatsCache';
import {Avatar} from './Avatar';
import {TgEmoji} from './TgEmoji';
import {hapticImpactLight, pushBackHandler} from '../utils/native';

interface ChatStatsModalProps {
  open: boolean;
  dialog: ChatDialog;
  messages: ChatMessage[];
  currentUser?: UserProfile | null;
  totalServerCount?: number | null;
  onClose: () => void;
}

const STOP_WORDS = new Set([
  // Russian
  'и', 'в', 'во', 'не', 'что', 'он', 'на', 'я', 'с', 'со', 'как', 'а', 'то', 'все',
  'она', 'так', 'его', 'но', 'да', 'ты', 'к', 'у', 'же', 'вы', 'за', 'бы', 'по',
  'только', 'ее', 'её', 'мне', 'было', 'вот', 'от', 'меня', 'еще', 'ещё', 'нет',
  'о', 'из', 'ему', 'теперь', 'когда', 'даже', 'ну', 'вдруг', 'ли', 'если', 'уже',
  'или', 'ни', 'быть', 'был', 'него', 'до', 'вас', 'нибудь', 'опять', 'уж', 'вам',
  'ведь', 'там', 'потом', 'себя', 'ничего', 'ей', 'может', 'они', 'тут', 'где',
  'есть', 'надо', 'ней', 'для', 'мы', 'тебя', 'их', 'чем', 'была', 'сам', 'чтоб',
  'без', 'будто', 'чего', 'раз', 'тоже', 'себе', 'под', 'будет', 'ж', 'тогда',
  'кто', 'этот', 'того', 'потому', 'этого', 'какой', 'совсем', 'ним', 'здесь',
  'этом', 'один', 'почти', 'мой', 'тем', 'чтобы', 'нее', 'неё', 'сейчас', 'были',
  'куда', 'зачем', 'всех', 'никогда', 'можно', 'при', 'наконец', 'два', 'об',
  'другой', 'хоть', 'после', 'над', 'больше', 'тот', 'через', 'эти', 'нас', 'про',
  'всего', 'них', 'какая', 'много', 'разве', 'три', 'эту', 'моя', 'впрочем',
  'хорошо', 'свою', 'этой', 'перед', 'иногда', 'лучше', 'чуть', 'том', 'нельзя',
  'такой', 'им', 'более', 'всегда', 'конечно', 'всю', 'между', 'это', 'просто',
  'очень', 'щас', 'ок', 'ага', 'угу', 'типа',
  // English
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her',
  'was', 'one', 'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'man',
  'new', 'now', 'old', 'see', 'two', 'way', 'who', 'did', 'its', 'let', 'put',
  'say', 'she', 'too', 'use', 'that', 'with', 'have', 'this', 'will', 'your',
  'from', 'they', 'know', 'want', 'been', 'good', 'much', 'some', 'time', 'very',
  'when', 'come', 'here', 'just', 'like', 'long', 'make', 'many', 'over', 'such',
  'take', 'than', 'them', 'well', 'were', 'what', 'about', 'would', 'there', 'their',
]);

const EMOJI_REGEX =
  /(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)/gu;

function normalizeEmojiKey(raw: string): string {
  if (raw.replace(/\uFE0F/g, '') === '❤') return '❤️';
  return raw;
}

function extractWordTokens(text: string): string[] {
  if (!text) return [];
  const cleaned = text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/t\.me\/\S+/g, ' ')
    .replace(/[@#][\p{L}\p{N}_]+/gu, ' ')
    .replace(/[^\p{L}\p{N}\s-]+/gu, ' ');
  return cleaned
    .split(/\s+/)
    .map((w) => w.replace(/^-+|-+$/g, ''))
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !STOP_WORDS.has(w));
}

function getSenderDisplay(
  msg: SlimStatsMessage,
  dialog: ChatDialog,
  currentUser?: UserProfile | null
): {id: string; name: string} {
  if (msg.out) {
    const myName =
      [currentUser?.firstName, currentUser?.lastName].filter(Boolean).join(' ').trim() ||
      currentUser?.username ||
      'Вы';
    return {
      id: currentUser?.id || 'me',
      name: dialog.isSaved ? 'Вы' : myName,
    };
  }
  if (dialog.isChannel) {
    return {id: dialog.id, name: dialog.title};
  }
  const id = msg.senderId || dialog.id;
  const name = msg.senderName || (dialog.isUser ? dialog.title : `Участник ${id}`);
  return {id, name};
}

function mergeSlimLists(...lists: SlimStatsMessage[][]): SlimStatsMessage[] {
  const byId = new Map<number, SlimStatsMessage>();
  for (const list of lists) {
    for (const m of list) {
      if (m && m.id > 0) byId.set(m.id, m);
    }
  }
  return Array.from(byId.values());
}

function getOldestMessageId(list: SlimStatsMessage[]): number {
  let minId = Infinity;
  for (const m of list) {
    if (m.id > 0 && m.id < minId) minId = m.id;
  }
  return minId;
}

const FLUSH_INTERVAL_COUNT = 500;
const BATCH_PAUSE_MS = 120;

export const ChatStatsModal: React.FC<ChatStatsModalProps> = ({
  open,
  dialog,
  messages,
  currentUser,
  totalServerCount = null,
  onClose,
}) => {
  const accountId = telegramService.getMyId() || 'default';
  const [slimMessages, setSlimMessages] = useState<SlimStatsMessage[]>([]);
  const [cacheHydrated, setCacheHydrated] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [reachedStart, setReachedStart] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const workingMapRef = useRef<Map<number, SlimStatsMessage>>(new Map());
  const reachedStartRef = useRef(false);
  const autoStartedForRef = useRef<string>('');
  const messagesRef = useRef<ChatMessage[]>(messages);
  messagesRef.current = messages;

  const stopActiveScan = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setIsScanning(false);
  }, []);

  const persistCurrentSnapshot = useCallback(
    async (done: boolean) => {
      const list = Array.from(workingMapRef.current.values());
      if (list.length === 0 && !done) return;
      const saved = await saveChatStatsCache(accountId, dialog.id, list, done);
      setSavedAt(saved.updatedAt);
    },
    [accountId, dialog.id]
  );

  const runFullHistoryScan = useCallback(
    async (forceCheckFromStart = false) => {
      stopActiveScan();
      const controller = new AbortController();
      abortRef.current = controller;
      setIsScanning(true);
      setIsPaused(false);
      setLoadError(null);

      try {
        // Seed map from any existing cached/loaded messages
        const localMap = workingMapRef.current;

        // If user forced a refresh after reaching start, pull newest messages first
        if (forceCheckFromStart) {
          const newest = await telegramService.getOlderMessages(dialog.id, 0, 100);
          if (controller.signal.aborted) return;
          for (const raw of newest.messages) {
            const slim = toSlimStatsMessage(raw);
            if (slim) localMap.set(slim.id, slim);
          }
          setSlimMessages(Array.from(localMap.values()));
          await persistCurrentSnapshot(reachedStartRef.current);
          if (reachedStartRef.current) {
            setIsScanning(false);
            return;
          }
        }

        let cursor = getOldestMessageId(Array.from(localMap.values()));
        if (!Number.isFinite(cursor)) {
          // Chat has no cached messages yet — fetch initial newest batch first
          const initial = await telegramService.getOlderMessages(dialog.id, 0, 100);
          if (controller.signal.aborted) return;
          for (const raw of initial.messages) {
            const slim = toSlimStatsMessage(raw);
            if (slim) localMap.set(slim.id, slim);
          }
          setSlimMessages(Array.from(localMap.values()));
          if (!initial.hasMore || initial.messages.length === 0) {
            reachedStartRef.current = true;
            setReachedStart(true);
            await persistCurrentSnapshot(true);
            setIsScanning(false);
            return;
          }
          cursor = initial.rawMinId ?? getOldestMessageId(Array.from(localMap.values()));
        }

        let sinceLastFlush = 0;
        let hasMore = true;

        while (hasMore && !controller.signal.aborted) {
          const res = await telegramService.getOlderMessages(dialog.id, cursor, 100);
          if (controller.signal.aborted) break;

          if (res.messages.length === 0) {
            hasMore = false;
            break;
          }

          let added = 0;
          for (const raw of res.messages) {
            const slim = toSlimStatsMessage(raw);
            if (slim && !localMap.has(slim.id)) {
              localMap.set(slim.id, slim);
              added += 1;
            }
          }

          const minId =
            res.rawMinId ??
            Math.min(...res.messages.map((m) => m.id).filter((id) => id > 0));
          if (!Number.isFinite(minId) || minId >= cursor) {
            hasMore = false;
            break;
          }

          cursor = minId;
          hasMore = res.hasMore;
          sinceLastFlush += added || res.messages.length;

          // Update live UI counters after each batch
          setSlimMessages(Array.from(localMap.values()));

          if (sinceLastFlush >= FLUSH_INTERVAL_COUNT) {
            sinceLastFlush = 0;
            await persistCurrentSnapshot(false);
          }

          if (hasMore && !controller.signal.aborted) {
            await new Promise((r) => window.setTimeout(r, BATCH_PAUSE_MS));
          }
        }

        if (!controller.signal.aborted) {
          if (!hasMore) {
            reachedStartRef.current = true;
            setReachedStart(true);
            await persistCurrentSnapshot(true);
          } else {
            await persistCurrentSnapshot(false);
          }
        } else {
          // Persist progress on pause or close so next open resumes from cursor
          await persistCurrentSnapshot(reachedStartRef.current);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setLoadError(
            err instanceof Error ? err.message : 'Не удалось догрузить историю'
          );
          await persistCurrentSnapshot(false);
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setIsScanning(false);
        }
      }
    },
    [dialog.id, persistCurrentSnapshot, stopActiveScan]
  );

  // Hydrate cache immediately on open and auto-continue downloading full history
  useEffect(() => {
    if (!open) {
      stopActiveScan();
      autoStartedForRef.current = '';
      return;
    }

    let cancelled = false;
    setCacheHydrated(false);
    setLoadError(null);
    setIsPaused(false);

    const localSeed = mergeSlimLists(
      getCachedMessagesForChat(dialog.id)
        .map(toSlimStatsMessage)
        .filter((x): x is SlimStatsMessage => x !== null),
      messagesRef.current
        .map(toSlimStatsMessage)
        .filter((x): x is SlimStatsMessage => x !== null)
    );

    void loadChatStatsCache(accountId, dialog.id).then((cached) => {
      if (cancelled) return;
      const merged = mergeSlimLists(cached?.messages ?? [], localSeed);
      const map = new Map<number, SlimStatsMessage>();
      for (const m of merged) map.set(m.id, m);
      workingMapRef.current = map;

      const done = Boolean(cached?.reachedStart);
      reachedStartRef.current = done;
      setReachedStart(done);
      setSavedAt(cached?.updatedAt ?? null);
      setSlimMessages(merged);
      setCacheHydrated(true);

      // Persist freshly merged recent messages if already complete
      if (done && merged.length > (cached?.messages.length ?? 0)) {
        void saveChatStatsCache(accountId, dialog.id, merged, true).then((rec) => {
          if (!cancelled) setSavedAt(rec.updatedAt);
        });
      }
    });

    return () => {
      cancelled = true;
      stopActiveScan();
    };
  }, [open, dialog.id, accountId, stopActiveScan]);

  // Automatically continue scanning entire history until complete once hydrated
  useEffect(() => {
    if (!open || !cacheHydrated || isPaused) return;
    if (reachedStart) return;
    const scanKey = `${accountId}::${dialog.id}`;
    if (autoStartedForRef.current === scanKey) return;
    autoStartedForRef.current = scanKey;
    void runFullHistoryScan(false);
  }, [open, cacheHydrated, isPaused, reachedStart, accountId, dialog.id, runFullHistoryScan]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const removeBack = pushBackHandler(() => {
      onClose();
      return true;
    });
    return () => {
      document.removeEventListener('keydown', onKey);
      removeBack();
    };
  }, [open, onClose]);

  const handleTogglePause = useCallback(() => {
    hapticImpactLight();
    if (isScanning) {
      setIsPaused(true);
      stopActiveScan();
      void persistCurrentSnapshot(reachedStartRef.current);
    } else {
      setIsPaused(false);
      void runFullHistoryScan(false);
    }
  }, [isScanning, stopActiveScan, persistCurrentSnapshot, runFullHistoryScan]);

  const stats = useMemo(() => {
    let textOnly = 0;
    let photos = 0;
    let videos = 0;
    let rounds = 0;
    let voices = 0;
    let audio = 0;
    let files = 0;
    let stickers = 0;
    let totalChars = 0;
    let totalVoiceDuration = 0;
    let minDate = Infinity;
    let maxDate = 0;

    const senderCounts = new Map<string, {id: string; name: string; count: number; chars: number}>();
    const wordCounts = new Map<string, number>();
    const emojiCounts = new Map<string, number>();
    const hourBuckets = new Array<number>(24).fill(0);

    for (const msg of slimMessages) {
      if (msg.date > 0) {
        if (msg.date < minDate) minDate = msg.date;
        if (msg.date > maxDate) maxDate = msg.date;
        const hour = new Date(msg.date * 1000).getHours();
        if (hour >= 0 && hour < 24) hourBuckets[hour] += 1;
      }

      const sender = getSenderDisplay(msg, dialog, currentUser);
      const prevSender = senderCounts.get(sender.id);
      if (prevSender) {
        prevSender.count += 1;
        prevSender.chars += msg.text?.length || 0;
      } else {
        senderCounts.set(sender.id, {
          id: sender.id,
          name: sender.name,
          count: 1,
          chars: msg.text?.length || 0,
        });
      }

      if (msg.mediaType) {
        switch (msg.mediaType) {
          case 'photo':
            photos += 1;
            break;
          case 'video':
            if (msg.isRound) rounds += 1;
            else videos += 1;
            break;
          case 'voice':
            voices += 1;
            if (msg.duration) totalVoiceDuration += msg.duration;
            break;
          case 'audio':
            audio += 1;
            break;
          case 'sticker':
            stickers += 1;
            break;
          case 'document':
            files += 1;
            break;
          default:
            textOnly += 1;
            break;
        }
      } else {
        textOnly += 1;
      }

      if (msg.text) {
        totalChars += msg.text.length;
        for (const w of extractWordTokens(msg.text)) {
          wordCounts.set(w, (wordCounts.get(w) ?? 0) + 1);
        }
        const emojis = msg.text.match(EMOJI_REGEX);
        if (emojis) {
          for (const rawEm of emojis) {
            if (rawEm === '\uFE0F') continue;
            const em = normalizeEmojiKey(rawEm);
            emojiCounts.set(em, (emojiCounts.get(em) ?? 0) + 1);
          }
        }
      }

      if (msg.reactions) {
        for (const r of msg.reactions) {
          if (r.e) {
            const em = normalizeEmojiKey(r.e);
            emojiCounts.set(em, (emojiCounts.get(em) ?? 0) + Math.max(1, r.c));
          }
        }
      }
    }

    const topSenders = Array.from(senderCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
    const topWords = Array.from(wordCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14);
    const topEmojis = Array.from(emojiCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12);

    const maxHourVal = Math.max(1, ...hourBuckets);
    let peakHour = 0;
    for (let h = 1; h < 24; h += 1) {
      if (hourBuckets[h] > hourBuckets[peakHour]) peakHour = h;
    }

    const avgChars = slimMessages.length > 0 ? Math.round(totalChars / slimMessages.length) : 0;

    return {
      total: slimMessages.length,
      textOnly,
      photos,
      videos,
      rounds,
      voices,
      audio,
      files,
      stickers,
      totalVoiceDuration,
      avgChars,
      topSenders,
      topWords,
      topEmojis,
      hourBuckets,
      maxHourVal,
      peakHour,
      minDate: Number.isFinite(minDate) ? minDate : null,
      maxDate: maxDate > 0 ? maxDate : null,
    };
  }, [slimMessages, dialog, currentUser]);

  if (!open) return null;

  const formatPeriod = () => {
    if (!stats.minDate || !stats.maxDate) return 'Нет данных';
    const fmt = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'short', year: '2-digit'});
    const a = fmt.format(new Date(stats.minDate * 1000));
    const b = fmt.format(new Date(stats.maxDate * 1000));
    return a === b ? a : `${a} — ${b}`;
  };

  const formatDuration = (sec: number) => {
    if (sec < 60) return `${Math.round(sec)} сек`;
    const mins = Math.floor(sec / 60);
    if (mins < 60) return `${mins} мин`;
    const hrs = Math.floor(mins / 60);
    return `${hrs} ч ${mins % 60} м`;
  };

  const progressPct =
    totalServerCount && totalServerCount > 0
      ? Math.min(100, Math.round((stats.total / totalServerCount) * 100))
      : null;

  const mediaCards = [
    {label: 'Текст', value: stats.textOnly, icon: <MessageSquare className="h-4 w-4 text-[#38BDF8]" />},
    {label: 'Фото', value: stats.photos, icon: <ImageIcon className="h-4 w-4 text-[#34D399]" />},
    {label: 'Видео', value: stats.videos, icon: <Video className="h-4 w-4 text-[#A78BFA]" />},
    {label: 'Кружочки', value: stats.rounds, icon: <Film className="h-4 w-4 text-[#F472B6]" />},
    {label: 'Голосовые', value: stats.voices, icon: <Mic className="h-4 w-4 text-[#FB923C]" />},
    {label: 'Аудио', value: stats.audio, icon: <Music className="h-4 w-4 text-[#FACC15]" />},
    {label: 'Файлы', value: stats.files, icon: <FileText className="h-4 w-4 text-[#94A3B8]" />},
    {label: 'Стикеры', value: stats.stickers, icon: <Sparkles className="h-4 w-4 text-[#E879F9]" />},
  ];

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-card flex max-h-[88dvh] w-full sm:max-w-[520px] flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-white/[0.14] shadow-2xl animate-modal-in"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-[#38BDF8]">
              <BarChart3 className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold text-[#F3F4F6]">
                Статистика чата
              </h2>
              <p className="truncate text-[11.5px] text-[#9CA3AF]">
                {dialog.title} · {formatPeriod()}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть статистику"
            className="dark-glass-btn tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#CBD5E1] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 tg-scroll">
          {/* Summary hero */}
          <div className="glass-subcard rounded-2xl p-3.5">
            <div className="flex items-end justify-between gap-3">
              <div>
                <div className="text-[11px] font-medium uppercase tracking-wide text-[#9CA3AF]">
                  Проанализировано сообщений
                </div>
                <div className="font-mono-num mt-0.5 text-[28px] font-bold leading-none text-[#F3F4F6]">
                  {stats.total.toLocaleString('ru-RU')}
                </div>
                {totalServerCount && totalServerCount > stats.total && !reachedStart && (
                  <div className="mt-1 text-[11px] text-[#9CA3AF]">
                    из ~{totalServerCount.toLocaleString('ru-RU')} ({progressPct}%)
                  </div>
                )}
                {reachedStart && savedAt && (
                  <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#34D399]">
                    <Database className="h-3 w-3" />
                    <span>Вся история в кэше</span>
                  </div>
                )}
              </div>

              <div className="text-right space-y-0.5 text-[11.5px] text-[#CBD5E1]">
                <div>
                  Ср. длина: <span className="font-mono-num font-semibold">{stats.avgChars}</span> симв.
                </div>
                {stats.totalVoiceDuration > 0 && (
                  <div>
                    Голосовых: <span className="font-mono-num font-semibold">{formatDuration(stats.totalVoiceDuration)}</span>
                  </div>
                )}
                <div>
                  Пик: <span className="font-mono-num font-semibold text-[#38BDF8]">{String(stats.peakHour).padStart(2, '0')}:00</span>
                </div>
              </div>
            </div>

            {!reachedStart && progressPct !== null && (
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#38BDF8] to-[#34D399] transition-all duration-300"
                  style={{width: `${Math.max(4, progressPct)}%`}}
                />
              </div>
            )}

            <div className="mt-3 flex items-center gap-2">
              {!reachedStart ? (
                <button
                  type="button"
                  onClick={handleTogglePause}
                  className="dark-glass-btn tap-bounce flex h-8 flex-1 items-center justify-center gap-1.5 rounded-xl text-[12px] font-medium text-[#7DD3FC] cursor-pointer"
                >
                  {isScanning ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Загружаем всю историю и сохраняем в кэш…</span>
                      <Pause className="h-3 w-3 opacity-80" />
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      <span>Продолжить загрузку в кэш</span>
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={() => {
                    hapticImpactLight();
                    void runFullHistoryScan(true);
                  }}
                  className="dark-glass-btn tap-bounce flex h-8 flex-1 items-center justify-center gap-1.5 rounded-xl text-[12px] font-medium text-[#7DD3FC] disabled:opacity-50 cursor-pointer"
                >
                  {isScanning ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Обновляем новые сообщения…</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Обновить новые сообщения</span>
                    </>
                  )}
                </button>
              )}
            </div>
            {loadError && (
              <p className="mt-2 text-[11px] text-[#FCA5A5]">{loadError}</p>
            )}
          </div>

          {/* Media Breakdown */}
          <section className="space-y-2">
            <div className="flex items-center gap-1.5 px-1 text-[11.5px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              <BarChart3 className="h-3.5 w-3.5" />
              <span>Типы сообщений</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {mediaCards.map((item) => (
                <div
                  key={item.label}
                  className="glass-subcard flex items-center gap-2.5 rounded-2xl px-3 py-2.5"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.06]">
                    {item.icon}
                  </span>
                  <div className="min-w-0">
                    <div className="font-mono-num text-[15px] font-bold leading-tight text-[#F3F4F6]">
                      {item.value.toLocaleString('ru-RU')}
                    </div>
                    <div className="truncate text-[10.5px] text-[#9CA3AF]">{item.label}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Top Senders */}
          {stats.topSenders.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-center gap-1.5 px-1 text-[11.5px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                <Users className="h-3.5 w-3.5" />
                <span>Кто больше пишет</span>
              </div>
              <div className="glass-subcard rounded-2xl p-3 space-y-2.5">
                {stats.topSenders.map((sender, idx) => {
                  const pct = stats.total > 0 ? Math.round((sender.count / stats.total) * 100) : 0;
                  return (
                    <div key={`${sender.id}-${idx}`} className="flex items-center gap-2.5">
                      <Avatar id={sender.id} title={sender.name} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 text-[12.5px]">
                          <span className="truncate font-medium text-[#F3F4F6]">
                            {idx + 1}. {sender.name}
                          </span>
                          <span className="font-mono-num shrink-0 text-[11.5px] text-[#CBD5E1]">
                            {sender.count.toLocaleString('ru-RU')} ({pct}%)
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#38BDF8] to-[#818CF8] transition-all duration-300"
                            style={{width: `${Math.max(4, pct)}%`}}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Hourly Activity Histogram */}
          <section className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                <Clock className="h-3.5 w-3.5" />
                <span>Активность по часам</span>
              </div>
              <span className="text-[11px] text-[#7DD3FC]">
                Макс в {String(stats.peakHour).padStart(2, '0')}:00
              </span>
            </div>
            <div className="glass-subcard rounded-2xl px-3 pt-4 pb-2.5">
              <div className="flex h-24 items-end gap-[3px]">
                {stats.hourBuckets.map((count, hour) => {
                  const pct = count > 0 ? Math.max(8, Math.round((count / stats.maxHourVal) * 100)) : 3;
                  const isPeak = count > 0 && hour === stats.peakHour;
                  return (
                    <div
                      key={hour}
                      title={`${String(hour).padStart(2, '0')}:00 — ${count} сообщ.`}
                      className="flex flex-1 flex-col items-center justify-end h-full"
                    >
                      <div
                        className={`w-full rounded-t-[4px] transition-all duration-300 ${
                          isPeak
                            ? 'bg-[#38BDF8]'
                            : count > 0
                              ? 'bg-[#38BDF8]/45'
                              : 'bg-white/[0.07]'
                        }`}
                        style={{height: `${pct}%`}}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="mt-1.5 flex justify-between text-[9.5px] font-mono-num text-[#9CA3AF]">
                <span>00</span>
                <span>06</span>
                <span>12</span>
                <span>18</span>
                <span>23</span>
              </div>
            </div>
          </section>

          {/* Top Words */}
          {stats.topWords.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-center gap-1.5 px-1 text-[11.5px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Частые слова</span>
              </div>
              <div className="glass-subcard flex flex-wrap gap-1.5 rounded-2xl p-3">
                {stats.topWords.map(([word, count]) => (
                  <span
                    key={word}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.06] px-2.5 py-1 text-[12px] text-[#E5E7EB]"
                  >
                    <span>{word}</span>
                    <span className="font-mono-num text-[10.5px] font-semibold text-[#7DD3FC]">
                      {count}
                    </span>
                  </span>
                ))}
              </div>
            </section>
          )}

          {/* Top Emojis & Reactions */}
          {stats.topEmojis.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-center gap-1.5 px-1 text-[11.5px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                <Smile className="h-3.5 w-3.5" />
                <span>Эмоции и реакции</span>
              </div>
              <div className="glass-subcard flex flex-wrap gap-2 rounded-2xl p-3">
                {stats.topEmojis.map(([emoji, count]) => (
                  <div
                    key={emoji}
                    className="inline-flex items-center gap-1.5 rounded-2xl border border-white/[0.1] bg-white/[0.06] px-2.5 py-1.5"
                  >
                    <TgEmoji emoji={emoji} size={20} />
                    <span className="font-mono-num text-[11.5px] font-semibold text-[#CBD5E1]">
                      {count}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
