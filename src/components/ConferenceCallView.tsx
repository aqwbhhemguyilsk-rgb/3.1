import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  ChevronDown,
  Copy,
  Lock,
  MessageCircle,
  Mic,
  MicOff,
  MoreHorizontal,
  Send,
  UserCheck,
  UserPlus,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react';
import type {CallState, ConferenceParticipantInfo} from '../types/telegram';
import {
  VOICE_MOD_PRESETS,
  getEffectivePresetParams,
  loadVoiceModSettings,
  saveVoiceModSettings,
  subscribeVoiceMod,
  type VoiceModPresetId,
  type VoiceModSettings,
} from '../services/voiceModService';
import {pushBackHandler, triggerHaptic} from '../utils/native';
import {Avatar} from './Avatar';

interface ConferenceCallViewProps {
  call: CallState;
  onMinimize: () => void;
  onLeave: () => void;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onToggleCamera: () => void;
  onOpenAddParticipant: () => void;
  onSendMessage: (text: string) => Promise<{ok: boolean; error?: string}>;
}

function pluralRu(count: number, one: string, few: string, many: string): string {
  const abs = Math.abs(count);
  const mod100 = abs % 100;
  const mod10 = abs % 10;
  if (mod100 >= 11 && mod100 <= 14) return `${count} ${many}`;
  if (mod10 === 1) return `${count} ${one}`;
  if (mod10 >= 2 && mod10 <= 4) return `${count} ${few}`;
  return `${count} ${many}`;
}

function buildConferenceSubtitle(participants: ConferenceParticipantInfo[]): string {
  const joinedCount = participants.filter((p) => !p.invited).length;
  const invitedCount = participants.filter((p) => p.invited).length;
  const parts: string[] = [];
  if (joinedCount > 0) {
    parts.push(pluralRu(joinedCount, 'участник', 'участника', 'участников'));
  }
  if (invitedCount > 0) {
    parts.push(pluralRu(invitedCount, 'приглашение', 'приглашения', 'приглашений'));
  }
  return parts.length > 0 ? parts.join(', ') : 'Подключение…';
}

function formatMessageTime(unixSec: number): string {
  try {
    const d = new Date(unixSec * 1000);
    return d.toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'});
  } catch {
    return '';
  }
}

export const ConferenceCallView: React.FC<ConferenceCallViewProps> = ({
  call,
  onMinimize,
  onLeave,
  onToggleMute,
  onToggleSpeaker,
  onToggleCamera,
  onOpenAddParticipant,
  onSendMessage,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [voiceModOpen, setVoiceModOpen] = useState(false);
  const [voiceMod, setVoiceMod] = useState<VoiceModSettings>(() => loadVoiceModSettings());
  const [chatOpen, setChatOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [lastSeenCount, setLastSeenCount] = useState(0);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const participants = call.conferenceParticipants ?? [];
  const messages = call.conferenceMessages ?? [];
  const unreadCount = chatOpen ? 0 : Math.max(0, messages.length - lastSeenCount);

  useEffect(() => {
    return subscribeVoiceMod(setVoiceMod);
  }, []);

  useEffect(() => {
    if (chatOpen) {
      setLastSeenCount(messages.length);
      messagesEndRef.current?.scrollIntoView({behavior: 'smooth'});
    }
  }, [chatOpen, messages.length]);

  // Close transient menus/composer first on Android Back / Escape (LIFO)
  useEffect(() => {
    if (!menuOpen && !voiceModOpen && !chatOpen) return;
    const unregister = pushBackHandler(() => {
      if (voiceModOpen) {
        setVoiceModOpen(false);
        return true;
      }
      if (menuOpen) {
        setMenuOpen(false);
        return true;
      }
      if (chatOpen) {
        setChatOpen(false);
        return true;
      }
      return false;
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        if (voiceModOpen) {
          setVoiceModOpen(false);
        } else if (menuOpen) {
          setMenuOpen(false);
        } else if (chatOpen) {
          setChatOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      unregister();
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [menuOpen, voiceModOpen, chatOpen]);

  const localVideoTrack = useMemo(() => {
    const tracks = call.localStream?.getVideoTracks() ?? [];
    return tracks.find((t) => t.readyState === 'live') ?? null;
  }, [call.localStream]);

  useEffect(() => {
    const el = localVideoRef.current;
    if (!el) return;
    if (call.isCameraOn && localVideoTrack) {
      el.srcObject = new MediaStream([localVideoTrack]);
      el.muted = true;
      el.playsInline = true;
      el.play().catch(() => {});
    } else if (el.srcObject) {
      el.srcObject = null;
    }
  }, [call.isCameraOn, localVideoTrack]);

  const subtitle = useMemo(() => buildConferenceSubtitle(participants), [participants]);
  const emojis = call.verificationEmojis && call.verificationEmojis.length === 4 ? call.verificationEmojis : null;
  const voiceModActive = voiceMod.enabled && voiceMod.applyToCalls && voiceMod.preset !== 'normal';

  const handleToggleChat = () => {
    triggerHaptic('light');
    setChatError(null);
    setChatOpen((prev) => {
      const next = !prev;
      if (next) {
        setLastSeenCount(messages.length);
        window.setTimeout(() => inputRef.current?.focus(), 80);
      }
      return next;
    });
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || sending) return;
    triggerHaptic('light');
    setSending(true);
    setChatError(null);
    try {
      const res = await onSendMessage(trimmed);
      if (res.ok) {
        setDraft('');
        setLastSeenCount(messages.length + 1);
      } else {
        setChatError(res.error || 'Не удалось отправить сообщение');
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Не удалось отправить сообщение');
    } finally {
      setSending(false);
    }
  };

  const handleCopyInviteLink = async () => {
    if (!call.conferenceInviteLink) return;
    try {
      await navigator.clipboard.writeText(call.conferenceInviteLink);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore clipboard errors in restricted WebViews
    }
    setMenuOpen(false);
  };

  const handleSelectVoiceModPreset = (id: VoiceModPresetId) => {
    triggerHaptic('light');
    const params = getEffectivePresetParams(id, voiceMod.sourceVoice);
    const next = saveVoiceModSettings({
      preset: id,
      pitchSemitones: params.pitchSemitones,
      formantShift: params.formantShift,
      echoAmount: params.echoAmount,
      mix: params.mix,
      enabled: id !== 'normal',
      applyToCalls: true,
    });
    setVoiceMod(next);
  };

  return (
    <div
      className="fixed inset-0 z-[9999] flex h-screen w-screen flex-col justify-between overflow-hidden bg-black text-white safe-pt safe-pb safe-pl safe-pr"
      onClick={() => {
        if (menuOpen) setMenuOpen(false);
      }}
    >
      {/* Top Bar — exact Telegram iOS Group Call layout */}
      <header className="relative z-20 flex shrink-0 items-center justify-between px-4 pt-3 pb-2">
        <div className="relative">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              triggerHaptic('light');
              setMenuOpen((v) => !v);
            }}
            aria-label="Меню звонка"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.10] bg-[#1c1c1e] text-white transition hover:bg-[#2c2c2e] active:scale-95 cursor-pointer"
          >
            <MoreHorizontal className="h-5 w-5" />
          </button>

          {menuOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute left-0 top-12 z-40 w-60 overflow-hidden rounded-[18px] border border-white/[0.14] bg-[#1c1c1e]/96 py-1.5 shadow-[0_18px_48px_rgba(0,0,0,0.75)] backdrop-blur-2xl"
            >
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setVoiceModOpen(true);
                }}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[14px] text-white transition hover:bg-white/[0.08] cursor-pointer"
              >
                <span>Войс мод</span>
                <span className={`text-[12px] ${voiceModActive ? 'text-[#22c58b]' : 'text-white/45'}`}>
                  {voiceModActive
                    ? VOICE_MOD_PRESETS.find((p) => p.id === voiceMod.preset)?.label || 'Вкл.'
                    : 'Выкл.'}
                </span>
              </button>

              {call.conferenceInviteLink && (
                <button
                  type="button"
                  onClick={() => void handleCopyInviteLink()}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-[14px] text-white transition hover:bg-white/[0.08] cursor-pointer"
                >
                  <Copy className="h-4 w-4 text-white/65" />
                  <span>{copiedLink ? 'Ссылка скопирована' : 'Ссылка-приглашение'}</span>
                </button>
              )}

              <div className="my-1 border-t border-white/[0.08]" />

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onLeave();
                }}
                className="flex w-full items-center px-3.5 py-2.5 text-left text-[14px] font-medium text-rose-400 transition hover:bg-white/[0.08] cursor-pointer"
              >
                Выйти из звонка
              </button>
            </div>
          )}
        </div>

        <div className="mx-3 min-w-0 flex-1 text-center">
          <h1 className="truncate text-[17px] font-semibold tracking-[-0.01em] text-white">
            Групповой звонок
          </h1>
          <p className="mt-0.5 truncate text-[12.5px] text-white/55">{subtitle}</p>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            triggerHaptic('light');
            onMinimize();
          }}
          aria-label="Свернуть звонок"
          className="flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.10] bg-[#1c1c1e] text-white transition hover:bg-[#2c2c2e] active:scale-95 cursor-pointer"
        >
          <ChevronDown className="h-5 w-5" />
        </button>
      </header>

      {/* Main content area */}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-1 pb-2 tg-scroll">
        {/* E2EE Verification Pill — exact screenshot look */}
        <div className="mx-auto mb-4 flex max-w-full items-center justify-center gap-2 rounded-full border border-white/[0.08] bg-[#1c1c1e] px-3.5 py-1.5 text-[12.5px] font-medium text-white/92 shadow-sm">
          {emojis ? (
            <>
              <span className="flex items-center gap-1 text-[16px] leading-none" aria-hidden="true">
                <span>{emojis[0]}</span>
                <span>{emojis[1]}</span>
              </span>
              <span className="truncate">Защита оконечным шифрованием</span>
              <span className="flex items-center gap-1 text-[16px] leading-none" aria-hidden="true">
                <span>{emojis[2]}</span>
                <span>{emojis[3]}</span>
              </span>
            </>
          ) : (
            <>
              <Lock className="h-3.5 w-3.5 shrink-0 text-[#34C759]" />
              <span className="truncate">Защита оконечным шифрованием</span>
            </>
          )}
        </div>

        {/* Transient error banner */}
        {call.error && (
          <div className="mb-3 rounded-[16px] border border-rose-400/28 bg-rose-500/14 px-3.5 py-2 text-center text-[12.5px] text-rose-100">
            {call.error}
          </div>
        )}

        {/* Voice Mod quick selector drawer */}
        {voiceModOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="mb-3.5 rounded-[20px] border border-white/[0.10] bg-[#1c1c1e] p-3.5"
          >
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-[13px] font-semibold text-white/90">Войс мод</span>
              <button
                type="button"
                onClick={() => setVoiceModOpen(false)}
                className="text-[12.5px] font-medium text-[#3B9EFF] cursor-pointer"
              >
                Готово
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {VOICE_MOD_PRESETS.map((preset) => {
                const active =
                  (preset.id === 'normal' && !voiceModActive) ||
                  (voiceModActive && voiceMod.preset === preset.id);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectVoiceModPreset(preset.id)}
                    className={`truncate rounded-[11px] px-2 py-2 text-[12px] font-medium transition cursor-pointer ${
                      active
                        ? 'bg-[#22c58b] text-white'
                        : 'bg-white/[0.07] text-white/80 hover:bg-white/[0.12]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Local camera preview when active */}
        {call.isCameraOn && localVideoTrack && (
          <div className="mb-3.5 overflow-hidden rounded-[20px] border border-white/[0.10] bg-[#111]">
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className={`max-h-[28dvh] w-full object-cover ${
                call.facingMode === 'user' ? 'scale-x-[-1]' : ''
              }`}
            />
          </div>
        )}

        {/* Dark Rounded Participants Card — exact screenshot look */}
        <section className="overflow-hidden rounded-[20px] border border-white/[0.06] bg-[#1c1c1e] divide-y divide-white/[0.07]">
          {participants.map((p) => {
            const isSpeaking = !p.invited && !p.muted && (p.isSelf ? !call.muted : p.status === 'speaking');
            const statusText = p.isSelf
              ? 'это Вы'
              : p.invited
                ? 'приглашен(а)'
                : isSpeaking
                  ? 'говорит'
                  : 'слушает';
            const statusClass = p.isSelf
              ? 'text-[#3B9EFF]'
              : isSpeaking
                ? 'text-[#34C759]'
                : 'text-white/45';

            return (
              <div
                key={p.peerId}
                className="flex items-center gap-3.5 px-4 py-3"
              >
                <div
                  className={`relative shrink-0 rounded-full ${
                    isSpeaking ? 'ring-2 ring-[#34C759]' : ''
                  }`}
                >
                  <Avatar id={p.peerId} title={p.name} size="sm" />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="truncate text-[16px] font-semibold leading-tight text-white">
                    {p.name}
                  </div>
                  <div className={`mt-0.5 truncate text-[13px] ${statusClass}`}>
                    {statusText}
                  </div>
                </div>

                <span className="flex h-8 w-8 shrink-0 items-center justify-center text-white/42">
                  {p.invited ? (
                    <UserCheck className="h-[19px] w-[19px]" />
                  ) : p.muted || (p.isSelf && call.muted) ? (
                    <MicOff className="h-[19px] w-[19px] text-white/38" />
                  ) : (
                    <Mic className={`h-[19px] w-[19px] ${isSpeaking ? 'text-[#34C759]' : 'text-white/45'}`} />
                  )}
                </span>
              </div>
            );
          })}

          {/* Bottom row inside card: Blue UserPlus + "Добавить участника" */}
          <button
            type="button"
            disabled={call.conferenceBusy}
            onClick={() => {
              triggerHaptic('light');
              onOpenAddParticipant();
            }}
            className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition hover:bg-white/[0.05] active:bg-white/[0.09] disabled:opacity-55 cursor-pointer"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center text-[#3B9EFF]">
              <UserPlus className="h-[22px] w-[22px]" />
            </span>
            <span className="text-[16px] font-medium text-[#3B9EFF]">
              {call.conferenceBusy ? 'Приглашение…' : 'Добавить участника'}
            </span>
          </button>
        </section>

        {/* Live In-Call Messages (only in group calls) */}
        {(messages.length > 0 || chatOpen) && (
          <section className="mt-4 flex flex-col gap-2">
            {messages.length > 0 && (
              <div className="max-h-[34dvh] space-y-2 overflow-y-auto rounded-[20px] border border-white/[0.08] bg-[#141416]/92 p-3 backdrop-blur-xl tg-scroll">
                {messages.slice(-40).map((m) => (
                  <div key={m.id} className="flex items-start gap-2.5">
                    <div className="mt-0.5 shrink-0">
                      <Avatar id={m.fromPeerId} title={m.fromName} size="xs" />
                    </div>
                    <div className="min-w-0 flex-1 rounded-[14px] bg-white/[0.07] px-3 py-1.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className={`truncate text-[12.5px] font-semibold ${m.isSelf ? 'text-[#3B9EFF]' : 'text-white'}`}>
                          {m.isSelf ? 'Вы' : m.fromName}
                        </span>
                        <span className="shrink-0 text-[10.5px] text-white/38">
                          {formatMessageTime(m.date)}
                        </span>
                      </div>
                      <p className="mt-0.5 break-words text-[13.5px] leading-snug text-white/92">
                        {m.text}
                      </p>
                    </div>
                  </div>
                ))}
                <div ref={messagesEndRef} />
              </div>
            )}

            {chatOpen && (
              <form
                onSubmit={(e) => void handleSend(e)}
                onClick={(e) => e.stopPropagation()}
                className="space-y-1.5"
              >
                {chatError && (
                  <div className="rounded-[12px] border border-rose-400/28 bg-rose-500/14 px-3 py-1.5 text-[12px] text-rose-100">
                    {chatError}
                  </div>
                )}
                <div className="flex items-center gap-2 rounded-full border border-white/[0.14] bg-[#1c1c1e] pl-4 pr-1.5 py-1.5 focus-within:border-[#3B9EFF]/60">
                  <input
                    ref={inputRef}
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Сообщение участникам…"
                    className="min-w-0 flex-1 bg-transparent text-[14.5px] text-white placeholder:text-white/40 outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sending || !draft.trim()}
                    aria-label="Отправить сообщение"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#3B9EFF] text-white transition hover:bg-[#2a8ef0] active:scale-95 disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </div>
              </form>
            )}
          </section>
        )}
      </main>

      {/* Bottom 5 Circular Controls — exact Telegram iOS Group Call screenshot */}
      <footer
        className="relative z-20 shrink-0 px-3 pt-3"
        style={{paddingBottom: 'max(18px, env(safe-area-inset-bottom))'}}
      >
        <div className="mx-auto flex max-w-md items-end justify-between gap-1.5">
          {/* 1. динамик */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onToggleSpeaker();
            }}
            className="flex flex-1 flex-col items-center gap-2 cursor-pointer"
          >
            <span
              className={`flex h-[56px] w-[56px] items-center justify-center rounded-full transition active:scale-95 ${
                call.speakerOn
                  ? 'bg-[#2dd36f] text-white shadow-[0_6px_22px_rgba(45,211,111,0.38)]'
                  : 'bg-[#242426] text-white'
              }`}
            >
              <Volume2 className="h-6 w-6" />
            </span>
            <span className="text-[11.5px] font-medium text-white/90 leading-none">
              динамик
            </span>
          </button>

          {/* 2. видео */}
          <button
            type="button"
            disabled={call.cameraBusy}
            onClick={() => {
              triggerHaptic('medium');
              onToggleCamera();
            }}
            className="flex flex-1 flex-col items-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <span
              className={`flex h-[56px] w-[56px] items-center justify-center rounded-full transition active:scale-95 ${
                call.isCameraOn
                  ? 'bg-white text-black'
                  : 'bg-[#242426] text-white'
              }`}
            >
              {call.isCameraOn ? (
                <Video className="h-6 w-6" />
              ) : (
                <VideoOff className="h-6 w-6" />
              )}
            </span>
            <span className="text-[11.5px] font-medium text-white/90 leading-none">
              видео
            </span>
          </button>

          {/* 3. выкл. звук (larger glowing teal/emerald circle when active) */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onToggleMute();
            }}
            className="flex flex-[1.2] flex-col items-center gap-2 cursor-pointer"
          >
            <span className="relative flex h-[68px] w-[68px] items-center justify-center">
              {!call.muted && (
                <>
                  <span
                    aria-hidden="true"
                    className="absolute inset-[-7px] rounded-full bg-[#22c58b]/18 animate-pulse"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute inset-[-3px] rounded-full bg-[#22c58b]/32"
                  />
                </>
              )}
              <span
                className={`relative flex h-[68px] w-[68px] items-center justify-center rounded-full transition active:scale-95 ${
                  call.muted
                    ? 'bg-[#2c2c2e] text-white ring-1 ring-white/20'
                    : 'bg-[#22c58b] text-white shadow-[0_0_28px_rgba(34,197,139,0.52)]'
                }`}
              >
                {call.muted ? (
                  <MicOff className="h-7 w-7" />
                ) : (
                  <Mic className="h-7 w-7" />
                )}
              </span>
            </span>
            <span className="whitespace-nowrap text-[11.5px] font-medium text-white/95 leading-none">
              {call.muted ? 'вкл. звук' : 'выкл. звук'}
            </span>
          </button>

          {/* 4. сообщение (ONLY in group calls) */}
          <button
            type="button"
            onClick={handleToggleChat}
            className="flex flex-1 flex-col items-center gap-2 cursor-pointer"
          >
            <span
              className={`relative flex h-[56px] w-[56px] items-center justify-center rounded-full transition active:scale-95 ${
                chatOpen
                  ? 'bg-[#3B9EFF] text-white'
                  : 'bg-[#242426] text-white'
              }`}
            >
              <MessageCircle className="h-6 w-6" />
              {unreadCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#3B9EFF] px-1 text-[10.5px] font-bold text-white ring-2 ring-black">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </span>
            <span className="text-[11.5px] font-medium text-white/90 leading-none">
              сообщение
            </span>
          </button>

          {/* 5. выйти */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic('medium');
              onLeave();
            }}
            className="flex flex-1 flex-col items-center gap-2 cursor-pointer"
          >
            <span className="flex h-[56px] w-[56px] items-center justify-center rounded-full border border-red-500/20 bg-[#3a1618] text-white transition hover:bg-[#4a1c1f] active:scale-95">
              <X className="h-6 w-6" />
            </span>
            <span className="text-[11.5px] font-medium text-white/90 leading-none">
              выйти
            </span>
          </button>
        </div>
      </footer>
    </div>
  );
};
