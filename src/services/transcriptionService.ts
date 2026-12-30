import {telegramService} from './telegramClient';

export interface TranscriptionEntry {
  transcriptionId: string;
  text: string;
  pending: boolean;
  error?: string;
  loading?: boolean;
  collapsed?: boolean;
  rated?: 'good' | 'bad';
  updatedAt: number;
}

const STORAGE_KEY = 'luna_transcriptions_v1';
const MAX_STORED = 200;

const entries = new Map<string, TranscriptionEntry>();
const idToKey = new Map<string, string>();
const listeners = new Set<(key: string, entry: TranscriptionEntry | undefined) => void>();
let hydrated = false;
let updateSubscribed = false;

function makeKey(chatId: string, msgId: number): string {
  return `${chatId}:${msgId}`;
}

function hydrate(): void {
  if (hydrated || typeof localStorage === 'undefined') return;
  hydrated = true;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, TranscriptionEntry>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, val] of Object.entries(parsed)) {
      if (val && typeof val.text === 'string' && val.text.length > 0 && !val.pending) {
        entries.set(k, {
          ...val,
          loading: false,
          pending: false,
          error: undefined,
          collapsed: false,
        });
      }
    }
  } catch {
    // ignore corrupt cache
  }
}

function persist(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const completed: Array<[string, TranscriptionEntry]> = [];
    for (const [k, v] of entries) {
      if (!v.pending && !v.error && v.text) {
        completed.push([k, v]);
      }
    }
    completed.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
    const out: Record<string, TranscriptionEntry> = {};
    for (const [k, v] of completed.slice(0, MAX_STORED)) {
      out[k] = {
        transcriptionId: v.transcriptionId,
        text: v.text,
        pending: false,
        rated: v.rated,
        updatedAt: v.updatedAt,
      };
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(out));
  } catch {
    // ignore quota errors
  }
}

function emit(key: string): void {
  const entry = entries.get(key);
  for (const fn of listeners) {
    try {
      fn(key, entry);
    } catch {
      // ignore subscriber errors
    }
  }
}

function ensureUpdateBridge(): void {
  if (updateSubscribed) return;
  updateSubscribed = true;
  if (typeof window === 'undefined') return;
  window.addEventListener('luna-transcribed-audio', (evt) => {
    const detail = (evt as CustomEvent<{
      chatId?: string;
      msgId?: number;
      transcriptionId: string;
      text: string;
      pending: boolean;
    }>).detail;
    if (!detail) return;
    const keyById = detail.transcriptionId
      ? idToKey.get(detail.transcriptionId)
      : undefined;
    const directKey =
      detail.chatId && detail.msgId
        ? makeKey(detail.chatId, detail.msgId)
        : undefined;
    const selfFallbackKey =
      detail.msgId && entries.has(makeKey('me', detail.msgId))
        ? makeKey('me', detail.msgId)
        : undefined;
    const key = keyById || (directKey && entries.has(directKey) ? directKey : undefined) || selfFallbackKey || directKey;
    if (!key) return;
    const prev = entries.get(key);
    const next: TranscriptionEntry = {
      transcriptionId: detail.transcriptionId || prev?.transcriptionId || '',
      text: detail.text ?? prev?.text ?? '',
      pending: Boolean(detail.pending),
      loading: false,
      collapsed: prev?.collapsed ?? false,
      rated: prev?.rated,
      error: undefined,
      updatedAt: Date.now(),
    };
    entries.set(key, next);
    if (next.transcriptionId) idToKey.set(next.transcriptionId, key);
    if (!next.pending) persist();
    emit(key);
  });
}

export function getTranscription(
  chatId: string,
  msgId: number
): TranscriptionEntry | undefined {
  hydrate();
  ensureUpdateBridge();
  return entries.get(makeKey(chatId, msgId));
}

export function subscribeTranscription(
  chatId: string,
  msgId: number,
  listener: (entry: TranscriptionEntry | undefined) => void
): () => void {
  hydrate();
  ensureUpdateBridge();
  const targetKey = makeKey(chatId, msgId);
  const wrapped = (key: string, entry: TranscriptionEntry | undefined) => {
    if (key === targetKey) listener(entry);
  };
  listeners.add(wrapped);
  return () => {
    listeners.delete(wrapped);
  };
}

export function toggleTranscriptionCollapsed(chatId: string, msgId: number): void {
  const key = makeKey(chatId, msgId);
  const cur = entries.get(key);
  if (!cur) return;
  entries.set(key, {...cur, collapsed: !cur.collapsed});
  emit(key);
}

export async function requestVoiceTranscription(
  chatId: string,
  msgId: number
): Promise<TranscriptionEntry> {
  hydrate();
  ensureUpdateBridge();
  const key = makeKey(chatId, msgId);
  const existing = entries.get(key);
  if (existing && existing.text && !existing.pending && !existing.error) {
    if (existing.collapsed) {
      const expanded = {...existing, collapsed: false};
      entries.set(key, expanded);
      emit(key);
      return expanded;
    }
    return existing;
  }

  const loadingEntry: TranscriptionEntry = {
    transcriptionId: existing?.transcriptionId || '',
    text: existing?.text || '',
    pending: false,
    loading: true,
    collapsed: false,
    updatedAt: Date.now(),
  };
  entries.set(key, loadingEntry);
  emit(key);

  try {
    const res = await telegramService.transcribeMessageAudio(chatId, msgId);
    const next: TranscriptionEntry = {
      transcriptionId: res.transcriptionId,
      text: res.text,
      pending: res.pending,
      loading: false,
      collapsed: false,
      error: !res.pending && !res.text ? 'Не удалось распознать речь' : undefined,
      updatedAt: Date.now(),
    };
    entries.set(key, next);
    if (res.transcriptionId) idToKey.set(res.transcriptionId, key);
    if (!res.pending && res.text) persist();
    emit(key);

    // Progressive sync poll directly against Telegram native TranscribeAudio
    // in case UpdateTranscribedAudio is delayed or dropped by network/DC
    if (res.pending) {
      let attempt = 0;
      const maxAttempts = 8;
      const pollNext = () => {
        attempt += 1;
        if (attempt > maxAttempts) {
          const cur = entries.get(key);
          if (cur && cur.pending) {
            entries.set(key, {
              ...cur,
              pending: false,
              loading: false,
              error: cur.text ? undefined : 'Telegram не успел расшифровать голосовое — попробуйте ещё раз.',
              updatedAt: Date.now(),
            });
            emit(key);
          }
          return;
        }
        const delayMs = attempt <= 3 ? 2500 : 3500;
        window.setTimeout(() => {
          const cur = entries.get(key);
          if (!cur || !cur.pending) return;
          void telegramService
            .transcribeMessageAudio(chatId, msgId)
            .then((polled) => {
              const latest = entries.get(key);
              if (!latest || !latest.pending) return;
              if (polled.pending) {
                const stillPending: TranscriptionEntry = {
                  ...latest,
                  transcriptionId: polled.transcriptionId || latest.transcriptionId,
                  text: polled.text || latest.text,
                  pending: true,
                  loading: false,
                  updatedAt: Date.now(),
                };
                entries.set(key, stillPending);
                if (stillPending.transcriptionId) {
                  idToKey.set(stillPending.transcriptionId, key);
                }
                emit(key);
                pollNext();
                return;
              }
              const updated: TranscriptionEntry = {
                transcriptionId: polled.transcriptionId || latest.transcriptionId,
                text: polled.text || latest.text,
                pending: false,
                loading: false,
                collapsed: latest.collapsed,
                error: !polled.text ? 'Не удалось распознать речь в голосовом.' : undefined,
                updatedAt: Date.now(),
              };
              entries.set(key, updated);
              if (updated.transcriptionId) idToKey.set(updated.transcriptionId, key);
              if (updated.text) persist();
              emit(key);
            })
            .catch((err) => {
              const latest = entries.get(key);
              if (!latest || !latest.pending) return;
              if (attempt >= maxAttempts) {
                entries.set(key, {
                  ...latest,
                  pending: false,
                  loading: false,
                  error: formatTranscriptionError(err),
                  updatedAt: Date.now(),
                });
                emit(key);
              } else {
                pollNext();
              }
            });
        }, delayMs);
      };
      pollNext();
    }

    return next;
  } catch (err) {
    const message = formatTranscriptionError(err);
    const failed: TranscriptionEntry = {
      transcriptionId: '',
      text: '',
      pending: false,
      loading: false,
      collapsed: false,
      error: message,
      updatedAt: Date.now(),
    };
    entries.set(key, failed);
    emit(key);
    return failed;
  }
}

export async function rateVoiceTranscription(
  chatId: string,
  msgId: number,
  good: boolean
): Promise<void> {
  const key = makeKey(chatId, msgId);
  const cur = entries.get(key);
  if (!cur || !cur.transcriptionId) return;
  entries.set(key, {...cur, rated: good ? 'good' : 'bad'});
  persist();
  emit(key);
  try {
    await telegramService.rateTranscribedAudio(chatId, msgId, cur.transcriptionId, good);
  } catch {
    // non-fatal feedback action
  }
}

function formatTranscriptionError(err: unknown): string {
  const errObj = err as {errorMessage?: string; message?: string} | null;
  const raw =
    (typeof errObj?.errorMessage === 'string' && errObj.errorMessage) ||
    (err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : String(err || ''));
  if (/PREMIUM_ACCOUNT_REQUIRED|TRANSCRIPTION_TRIAL|TRANSCRIPTION_LIMIT|TRIAL_QUOTA|TRIAL_EXPIRED/i.test(raw)) {
    return 'Бесплатный лимит расшифровок Telegram исчерпан. Безлимит доступен с Telegram Premium.';
  }
  if (/TRANSCRIPTION_FAILED/i.test(raw)) {
    return 'Telegram не смог распознать речь в этом голосовом.';
  }
  if (/VOICE_MESSAGES_FORBIDDEN/i.test(raw)) {
    return 'Голосовые сообщения ограничены в этом чате.';
  }
  if (/FLOOD_WAIT_(\d+)/i.test(raw)) {
    const match = /FLOOD_WAIT_(\d+)/i.exec(raw);
    return `Слишком много запросов. Повторите через ${match?.[1] || 'несколько'} сек.`;
  }
  if (/MSG_ID_INVALID|MESSAGE_ID_INVALID/i.test(raw)) {
    return 'Сообщение недоступно для расшифровки.';
  }
  if (/PEER_ID_INVALID|CHANNEL_PRIVATE|CHAT_ADMIN_REQUIRED/i.test(raw)) {
    return 'Нет доступа к расшифровке этого сообщения в Telegram.';
  }
  if (/RPCError|timeout|TIMEOUT|network|disconnect/i.test(raw)) {
    return 'Не удалось синхронизироваться с Telegram — попробуйте ещё раз.';
  }
  return 'Не удалось расшифровать голосовое сообщение.';
}
