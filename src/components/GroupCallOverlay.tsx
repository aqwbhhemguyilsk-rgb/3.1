import React, {useCallback, useEffect, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  Camera,
  ChevronDown,
  Hand,
  Loader2,
  MessageCircle,
  Mic,
  MicOff,
  MonitorUp,
  MoreHorizontal,
  Radio,
  RefreshCw,
  Send,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react';
import {telegramService} from '../services/telegramClient';
import {groupCallEvents} from '../services/groupCallEvents';
import {
  createGroupCall,
  discardGroupCall,
  extractGroupCallPeerId,
  fetchActiveGroupCall,
  joinGroupCall,
  leaveGroupCall,
  refreshGroupCallParticipants,
  sendGroupCallTextMessage,
  setGroupCallParticipantState,
  type ActiveGroupCallInfo,
  type GroupCallChatMessage,
  type GroupCallParticipantInfo,
} from '../services/groupCallService';
import {
  VOICE_MOD_PRESETS,
  createVoiceModProcessor,
  getEffectivePresetParams,
  loadVoiceModSettings,
  saveVoiceModSettings,
  subscribeVoiceMod,
  unlockVoiceModAudioContext,
  type VoiceModPresetId,
  type VoiceModProcessor,
  type VoiceModSettings,
} from '../services/voiceModService';
import {
  hapticImpactLight,
  hapticSelection,
  pushBackHandler,
} from '../utils/native';
import {classifyMediaError, ensureMediaPermissions} from '../utils/permissions';
import {
  getVideoTrackDeviceId,
  openVideoTrackForFacing,
  stopTracksAndWait,
} from '../utils/camera';
import {Avatar} from './Avatar';

interface GroupCallOverlayProps {
  open: boolean;
  chatId: string;
  chatTitle: string;
  isChannel?: boolean;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

const GLASS_CARD_CLS =
  'rounded-[22px] border border-white/[0.11] bg-white/[0.06] backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]';

function formatParticipantCountRu(count: number): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return `${count} участников`;
  if (mod10 === 1) return `${count} участник`;
  if (mod10 >= 2 && mod10 <= 4) return `${count} участника`;
  return `${count} участников`;
}

function getErrorText(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) return err.message.trim();
  return fallback;
}

function isJoinMissingError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return msg.includes('GROUPCALL_JOIN_MISSING');
}

export const GroupCallOverlay: React.FC<GroupCallOverlayProps> = ({
  open,
  chatId,
  chatTitle,
  isChannel = false,
  onClose,
  onNotify,
}) => {
  const [call, setCall] = useState<ActiveGroupCallInfo | null>(null);
  const [initialLoading, setInitialLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [joined, setJoined] = useState(false);
  const [serverJoined, setServerJoined] = useState(false);
  const [ssrc, setSsrc] = useState<number>(0);
  const [muted, setMuted] = useState(true);
  const [micBusy, setMicBusy] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraBusy, setCameraBusy] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [screenOn, setScreenOn] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [streamTitle, setStreamTitle] = useState('');
  const [rtmpMode, setRtmpMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [moderatingPeerId, setModeratingPeerId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [voiceModOpen, setVoiceModOpen] = useState(false);
  const [voiceMod, setVoiceMod] = useState<VoiceModSettings>(() => loadVoiceModSettings());
  const [chatOpen, setChatOpen] = useState(false);
  const [messages, setMessages] = useState<GroupCallChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [lastSeenMsgCount, setLastSeenMsgCount] = useState(0);

  // Stable refs so parent re-renders with inline onClose/onNotify never reset/flicker the overlay
  const onCloseRef = useRef(onClose);
  const onNotifyRef = useRef(onNotify);
  const callRef = useRef<ActiveGroupCallInfo | null>(null);
  const mutedRef = useRef(muted);
  const joinedRef = useRef(joined);
  const serverJoinedRef = useRef(serverJoined);
  const cameraOnRef = useRef(cameraOn);
  const screenOnRef = useRef(screenOn);
  const handRaisedRef = useRef(handRaised);
  const ssrcRef = useRef(ssrc);
  const voiceModRef = useRef(voiceMod);
  const loadReqIdRef = useRef(0);
  const lastMicToggleAtRef = useRef(0);
  const cameraBusyRef = useRef(false);

  onCloseRef.current = onClose;
  onNotifyRef.current = onNotify;
  callRef.current = call;
  mutedRef.current = muted;
  joinedRef.current = joined;
  serverJoinedRef.current = serverJoined;
  cameraOnRef.current = cameraOn;
  screenOnRef.current = screenOn;
  handRaisedRef.current = handRaised;
  ssrcRef.current = ssrc;
  voiceModRef.current = voiceMod;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const rawMicStreamRef = useRef<MediaStream | null>(null);
  const voiceModProcRef = useRef<VoiceModProcessor | null>(null);
  const micAnalyserTimerRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);

  const callId = call?.id ?? null;

  useEffect(() => {
    return subscribeVoiceMod((next) => {
      setVoiceMod(next);
      if (voiceModProcRef.current) {
        voiceModProcRef.current.update(next);
      }
    });
  }, []);

  const hasLiveLocalMic = useCallback((): boolean => {
    const stream = rawMicStreamRef.current;
    if (!stream) return false;
    return stream.getAudioTracks().some((t) => t.readyState === 'live' && t.enabled);
  }, []);

  const stopCamera = useCallback(() => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((tr) => tr.stop());
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOn(false);
  }, []);

  const stopScreenShare = useCallback(() => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((tr) => {
        tr.onended = null;
        tr.stop();
      });
      screenStreamRef.current = null;
    }
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = null;
    }
    setScreenOn(false);
  }, []);

  const stopMic = useCallback(() => {
    if (micAnalyserTimerRef.current !== null) {
      window.clearInterval(micAnalyserTimerRef.current);
      micAnalyserTimerRef.current = null;
    }
    if (voiceModProcRef.current) {
      voiceModProcRef.current.dispose();
      voiceModProcRef.current = null;
    }
    if (rawMicStreamRef.current) {
      rawMicStreamRef.current.getTracks().forEach((tr) => tr.stop());
      rawMicStreamRef.current = null;
    }
    setMicLevel(0);
  }, []);

  const stopAllLocalMedia = useCallback(() => {
    stopCamera();
    stopScreenShare();
    stopMic();
  }, [stopCamera, stopScreenShare, stopMic]);

  const attachPreviewStream = useCallback(
    (el: HTMLVideoElement | null, stream: MediaStream | null) => {
      if (!el) return;
      // Imperatively enforce muted + inline playback properties for iOS Safari
      el.muted = true;
      el.defaultMuted = true;
      el.playsInline = true;
      el.setAttribute('muted', '');
      el.setAttribute('playsinline', '');
      el.setAttribute('webkit-playsinline', '');
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      if (stream) {
        void el.play().catch(() => {});
      }
    },
    []
  );

  // Reliably attach camera stream whenever <video> mounts
  useEffect(() => {
    if (cameraOn && videoRef.current && cameraStreamRef.current) {
      attachPreviewStream(videoRef.current, cameraStreamRef.current);
    }
  }, [cameraOn, facingMode, attachPreviewStream]);

  // Reliably attach screen share stream whenever <video> mounts
  useEffect(() => {
    if (screenOn && screenVideoRef.current && screenStreamRef.current) {
      attachPreviewStream(screenVideoRef.current, screenStreamRef.current);
    }
  }, [screenOn, attachPreviewStream]);

  const mergeSelfParticipant = useCallback(
    (
      parts: GroupCallParticipantInfo[],
      myId: string | null,
      fallbackPrev?: GroupCallParticipantInfo[]
    ): GroupCallParticipantInfo[] => {
      const seen = new Set<string>();
      let foundSelf = false;
      const cleaned: GroupCallParticipantInfo[] = [];

      for (const p of parts) {
        const isMe = p.isSelf || Boolean(myId && p.peerId === myId);
        const key = isMe ? '__self__' : p.peerId;
        if (!key || seen.has(key)) continue;
        seen.add(key);
        if (isMe) {
          foundSelf = true;
          cleaned.push(
            joinedRef.current
              ? {
                  ...p,
                  isSelf: true,
                  muted: mutedRef.current,
                  raiseHand: handRaisedRef.current,
                  videoActive: cameraOnRef.current || p.videoActive,
                  presentationActive: screenOnRef.current || p.presentationActive,
                }
              : {...p, isSelf: true}
          );
        } else {
          cleaned.push(p);
        }
      }

      if (!foundSelf && joinedRef.current) {
        const prevSelf = fallbackPrev?.find(
          (p) => p.isSelf || Boolean(myId && p.peerId === myId)
        );
        cleaned.unshift({
          peerId: prevSelf?.peerId || myId || '__self__',
          name: prevSelf?.name || 'Вы',
          muted: mutedRef.current,
          canSelfUnmute: prevSelf?.canSelfUnmute ?? true,
          raiseHand: handRaisedRef.current,
          videoActive: cameraOnRef.current,
          presentationActive: screenOnRef.current,
          isSelf: true,
          isLeft: false,
        });
      }

      return cleaned;
    },
    []
  );

  const applySelfOptimisticPatch = useCallback(
    (patch: Partial<Pick<GroupCallParticipantInfo, 'muted' | 'raiseHand' | 'videoActive' | 'presentationActive'>>) => {
      const myId = telegramService.getMyId();
      setCall((prev) => {
        if (!prev) return prev;
        let found = false;
        const nextParticipants = prev.participants.map((p) => {
          const isMe = p.isSelf || Boolean(myId && p.peerId === myId);
          if (!isMe) return p;
          found = true;
          return {...p, ...patch, isSelf: true};
        });
        if (!found) {
          nextParticipants.unshift({
            peerId: myId || '__self__',
            name: 'Вы',
            muted: patch.muted ?? mutedRef.current,
            canSelfUnmute: true,
            raiseHand: patch.raiseHand ?? handRaisedRef.current,
            videoActive: patch.videoActive ?? cameraOnRef.current,
            presentationActive: patch.presentationActive ?? screenOnRef.current,
            isSelf: true,
            isLeft: false,
          });
        }
        return {
          ...prev,
          participants: nextParticipants,
          participantsCount: Math.max(prev.participantsCount, nextParticipants.length),
        };
      });
    },
    []
  );

  const loadCall = useCallback(
    async (mode: 'initial' | 'manual' | 'silent' = 'manual') => {
      const client = telegramService.getRawClient();
      if (!client) {
        if (mode === 'initial') {
          setError('Нет подключения к Telegram');
          setInitialLoading(false);
        }
        return;
      }
      const reqId = ++loadReqIdRef.current;
      if (mode === 'initial' && !callRef.current) {
        setInitialLoading(true);
      } else if (mode === 'manual') {
        setRefreshing(true);
      }
      if (mode !== 'silent') {
        setError(null);
      }
      try {
        const myId = telegramService.getMyId();
        const active = await fetchActiveGroupCall(client, chatId, myId);
        if (reqId !== loadReqIdRef.current) return;

        // Don't abruptly wipe an active call screen on a transient silent hiccup
        if (!active && mode === 'silent' && callRef.current) {
          return;
        }

        if (active) {
          const prevParts = callRef.current?.id === active.id ? callRef.current.participants : undefined;
          const mergedParts = mergeSelfParticipant(active.participants, myId, prevParts);
          setCall({
            ...active,
            participants: mergedParts,
            participantsCount: Math.max(active.participantsCount, mergedParts.length),
          });
          const self = active.participants.find(
            (p) => p.isSelf || Boolean(myId && p.peerId === myId)
          );
          if (self) {
            setJoined(true);
            setHandRaised(self.raiseHand);
            const justToggled = Date.now() - lastMicToggleAtRef.current < 4000;
            if (!justToggled && !hasLiveLocalMic()) {
              setMuted(self.muted);
            }
          }
        } else {
          setCall(null);
          if (mode !== 'silent') {
            setJoined(false);
            setServerJoined(false);
          }
        }
      } catch (err) {
        if (reqId !== loadReqIdRef.current) return;
        if (mode !== 'silent') {
          setError(getErrorText(err, 'Не удалось проверить статус эфира'));
        }
      } finally {
        if (reqId === loadReqIdRef.current) {
          setInitialLoading(false);
          setRefreshing(false);
        }
      }
    },
    [chatId, hasLiveLocalMic, mergeSelfParticipant]
  );

  // Main open/close lifecycle — depends strictly on [open, chatId], NEVER on inline callbacks
  useEffect(() => {
    if (!open) {
      loadReqIdRef.current += 1;
      stopAllLocalMedia();
      setMenuOpen(false);
      setVoiceModOpen(false);
      setChatOpen(false);
      setMessages([]);
      setChatDraft('');
      setChatError(null);
      setLastSeenMsgCount(0);
      setCall(null);
      setInitialLoading(false);
      setRefreshing(false);
      setJoined(false);
      setServerJoined(false);
      setSsrc(0);
      setMuted(true);
      setMicBusy(false);
      setHandRaised(false);
      setError(null);
      setInfoNotice(null);
      setModeratingPeerId(null);
      return;
    }
    void loadCall('initial');
  }, [open, chatId, loadCall, stopAllLocalMedia]);

  // Listen to real Telegram MTProto in-call messages (Api.UpdateGroupCallMessage)
  useEffect(() => {
    if (!open || !callId) return;
    return groupCallEvents.onGroupCallMessage((update) => {
      const current = callRef.current;
      if (!current) return;
      const callObj = update.call;
      const updateCallId =
        callObj && 'id' in callObj && callObj.id != null ? callObj.id.toString() : '';
      if (updateCallId && updateCallId !== current.id) return;
      const msg = update.message;
      const text = msg?.message?.text?.trim() ?? '';
      if (!text) return;
      const fromPeerId = extractGroupCallPeerId(msg.fromId);
      const myId = telegramService.getMyId();
      const isSelf = Boolean(myId && fromPeerId === myId);
      const msgId = `${msg.id}-${fromPeerId}-${msg.date}`;
      const knownName =
        current.participants.find((p) => p.peerId === fromPeerId)?.name ||
        (isSelf ? 'Вы' : `Участник ${fromPeerId}`);

      setMessages((prev) => {
        if (prev.some((m) => m.id === msgId)) return prev;
        return [
          ...prev.slice(-79),
          {
            id: msgId,
            callId: current.id,
            fromPeerId: fromPeerId || 'unknown',
            fromName: knownName,
            text,
            date: msg.date || Math.floor(Date.now() / 1000),
            fromAdmin: Boolean(msg.fromAdmin),
            isSelf,
          },
        ];
      });

      if (fromPeerId && !isSelf) {
        void telegramService.getCachedUserDisplayName(fromPeerId).then((resolved) => {
          if (!resolved) return;
          setMessages((prev) =>
            prev.map((m) => (m.id === msgId && m.fromName.startsWith('Участник ') ? {...m, fromName: resolved} : m))
          );
        });
      }
    });
  }, [open, callId]);

  useEffect(() => {
    if (chatOpen) {
      setLastSeenMsgCount(messages.length);
      messagesEndRef.current?.scrollIntoView({behavior: 'smooth'});
    }
  }, [chatOpen, messages.length]);

  // LIFO Back + Escape handling with stopPropagation (AGENTS.md invariant)
  useEffect(() => {
    if (!open) return;
    const closeTopLayer = () => {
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
      onCloseRef.current();
      return true;
    };
    const unregister = pushBackHandler(closeTopLayer);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        closeTopLayer();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      unregister();
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, menuOpen, voiceModOpen, chatOpen]);

  // Poll participants every 4s using stable [open, callId] dependency
  useEffect(() => {
    if (!open || !callId) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      const current = callRef.current;
      const client = telegramService.getRawClient();
      if (!current || !client || cancelled) return;
      try {
        const myId = telegramService.getMyId();
        const parts = await refreshGroupCallParticipants(client, current, myId);
        if (cancelled) return;
        const self = parts.find((p) => p.isSelf || Boolean(myId && p.peerId === myId));
        setCall((prev) => {
          if (!prev || prev.id !== current.id) return prev;
          const merged = mergeSelfParticipant(parts, myId, prev.participants);
          return {
            ...prev,
            participants: merged,
            participantsCount: Math.max(merged.length, prev.participantsCount > 0 && merged.length === 0 ? prev.participantsCount : merged.length),
          };
        });
        if (self) {
          const justToggled = Date.now() - lastMicToggleAtRef.current < 4000;
          if (!justToggled) {
            setHandRaised(self.raiseHand);
            if (!hasLiveLocalMic() && self.muted !== mutedRef.current) {
              setMuted(self.muted);
            }
          }
        }
      } catch {
        // Keep current room state intact on transient polling errors
      }
    }, 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open, callId, hasLiveLocalMic, mergeSelfParticipant]);

  const joinCallInternal = useCallback(
    async (
      targetCall: ActiveGroupCallInfo,
      opts?: {muted?: boolean; videoStopped?: boolean; silentSuccess?: boolean}
    ): Promise<boolean> => {
      const client = telegramService.getRawClient();
      if (!client) return false;
      try {
        const res = await joinGroupCall(client, targetCall, {
          muted: opts?.muted ?? true,
          videoStopped: opts?.videoStopped ?? true,
        });
        setSsrc(res.ssrc);
        setJoined(true);
        setServerJoined(true);
        setInfoNotice(null);
        setError(null);
        if (!opts?.silentSuccess) {
          onNotifyRef.current?.(isChannel ? 'Вы подключились к трансляции' : 'Вы подключились к видеочату');
        }
        return true;
      } catch (err) {
        const msg = getErrorText(err, '');
        if (msg.includes('недоступен')) {
          setError(msg);
          return false;
        }
        // Browser WebView lacks raw native WebRTC DTLS fingerprints expected by MTProto JoinGroupCall.
        // Keep the user in the room cleanly and surface an honest notice.
        setJoined(true);
        setServerJoined(false);
        setInfoNotice(
          'Прямой WebRTC-аудиопоток ограничен в WebView. Локальный микрофон, камера, управление участниками и завершение эфира работают.'
        );
        return true;
      }
    },
    [isChannel]
  );

  const startLocalMic = useCallback(async (): Promise<boolean> => {
    if (rawMicStreamRef.current) {
      const tracks = rawMicStreamRef.current.getAudioTracks();
      const hasLive = tracks.some((t) => t.readyState === 'live');
      if (hasLive) {
        tracks.forEach((t) => {
          t.enabled = true;
        });
        return true;
      }
      // Existing stream ended — recreate it cleanly
      stopMic();
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Микрофон не поддерживается на этом устройстве');
      return false;
    }
    try {
      const perm = await ensureMediaPermissions({video: false, audio: true});
      if (perm === 'denied' || perm === 'permanently_denied') {
        setError('Доступ к микрофону запрещён. Разрешите его в настройках приложения.');
        return false;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      rawMicStreamRef.current = stream;

      const sharedCtx = unlockVoiceModAudioContext();
      const proc = createVoiceModProcessor(stream, 'videochat', voiceModRef.current, {
        sharedContext: sharedCtx,
      });
      voiceModProcRef.current = proc;

      if (micAnalyserTimerRef.current !== null) {
        window.clearInterval(micAnalyserTimerRef.current);
      }
      if (proc.analyser && typeof proc.analyser.getByteTimeDomainData === 'function') {
        const data = new Uint8Array(proc.analyser.frequencyBinCount || 64);
        micAnalyserTimerRef.current = window.setInterval(() => {
          if (!voiceModProcRef.current) return;
          voiceModProcRef.current.analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) {
            const norm = (data[i] - 128) / 128;
            sum += norm * norm;
          }
          setMicLevel(Math.min(1, Math.sqrt(sum / data.length) * 4.2));
        }, 70);
      }

      setError(null);
      return true;
    } catch {
      setError('Не удалось включить микрофон — проверьте разрешение в системе');
      return false;
    }
  }, [stopMic]);

  if (!open || typeof document === 'undefined') return null;

  const myId = telegramService.getMyId();
  const selfParticipant =
    call?.participants.find((p) => p.isSelf || Boolean(myId && p.peerId === myId)) ?? null;
  const hasMicAccess = Boolean(
    call &&
      (call.canManage ||
        selfParticipant?.canSelfUnmute ||
        (selfParticipant && !selfParticipant.muted) ||
        (joined && !call.joinMuted && !selfParticipant))
  );

  const handleStartCall = async () => {
    const client = telegramService.getRawClient();
    if (!client || busy) return;
    setBusy(true);
    setError(null);
    setInfoNotice(null);
    hapticImpactLight();
    try {
      let created = await createGroupCall(client, chatId, {
        title: streamTitle || undefined,
        rtmpStream: isChannel && rtmpMode,
      });
      if (!created) {
        await new Promise((r) => window.setTimeout(r, 450));
        created = await fetchActiveGroupCall(client, chatId, myId);
      }
      if (!created) {
        setError('Эфир создан, но не удалось получить его данные. Нажмите «Обновить».');
        return;
      }
      setCall(created);
      onNotifyRef.current?.(isChannel ? 'Трансляция запущена' : 'Видеочат запущен');
      await joinCallInternal(created, {muted: true, videoStopped: true, silentSuccess: true});
      void loadCall('silent');
    } catch (err) {
      setError(getErrorText(err, 'Не удалось запустить эфир (проверьте права администратора)'));
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async () => {
    const current = callRef.current;
    if (!current || busy) return;
    setBusy(true);
    setError(null);
    hapticImpactLight();
    try {
      const ok = await joinCallInternal(current, {muted: true, videoStopped: true});
      if (ok) {
        setMuted(true);
        void loadCall('silent');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    stopAllLocalMedia();
    const current = callRef.current;
    if (current && joinedRef.current && serverJoinedRef.current && ssrcRef.current) {
      const client = telegramService.getRawClient();
      if (client) {
        await leaveGroupCall(client, current, ssrcRef.current).catch(() => undefined);
      }
    }
    setJoined(false);
    setServerJoined(false);
    setMuted(true);
    setHandRaised(false);
    setVoiceModOpen(false);
    onCloseRef.current();
  };

  const handleDiscard = async () => {
    const current = callRef.current;
    if (!current || busy) return;
    const client = telegramService.getRawClient();
    if (!client) return;
    setBusy(true);
    try {
      stopAllLocalMedia();
      await discardGroupCall(client, current);
      setCall(null);
      setJoined(false);
      setServerJoined(false);
      onNotifyRef.current?.('Эфир завершён для всех');
      onCloseRef.current();
    } catch (err) {
      setError(getErrorText(err, 'Не удалось завершить эфир'));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleMic = async () => {
    if (micBusy) return;
    hapticSelection();
    const current = callRef.current;

    if (mutedRef.current) {
      if (!hasMicAccess && !current?.canManage) {
        onNotifyRef.current?.('Администратор ограничил микрофон — поднимите руку');
        return;
      }
      setMicBusy(true);
      try {
        const ok = await startLocalMic();
        if (!ok) return;

        lastMicToggleAtRef.current = Date.now();
        setMuted(false);
        setHandRaised(false);
        applySelfOptimisticPatch({muted: false, raiseHand: false});

        const client = telegramService.getRawClient();
        if (current && serverJoinedRef.current && client) {
          try {
            await setGroupCallParticipantState(client, current, 'self', {
              muted: false,
              raiseHand: false,
            });
            setError(null);
          } catch (err) {
            if (!isJoinMissingError(err)) {
              onNotifyRef.current?.(getErrorText(err, 'Не удалось обновить статус микрофона'));
            }
          }
        }
      } finally {
        setMicBusy(false);
      }
    } else {
      setMicBusy(true);
      try {
        if (rawMicStreamRef.current) {
          rawMicStreamRef.current.getAudioTracks().forEach((t) => {
            t.enabled = false;
          });
        }
        lastMicToggleAtRef.current = Date.now();
        setMuted(true);
        setMicLevel(0);
        applySelfOptimisticPatch({muted: true});

        const client = telegramService.getRawClient();
        if (current && serverJoinedRef.current && client) {
          try {
            await setGroupCallParticipantState(client, current, 'self', {muted: true});
          } catch (err) {
            if (!isJoinMissingError(err)) {
              onNotifyRef.current?.(getErrorText(err, 'Не удалось обновить статус микрофона'));
            }
          }
        }
      } finally {
        setMicBusy(false);
      }
    }
  };

  const handleToggleHand = async () => {
    const nextHand = !handRaised;
    hapticSelection();
    setHandRaised(nextHand);
    applySelfOptimisticPatch({raiseHand: nextHand});
    const current = callRef.current;
    const client = telegramService.getRawClient();
    if (current && joinedRef.current && client) {
      try {
        await setGroupCallParticipantState(client, current, 'self', {raiseHand: nextHand});
      } catch (err) {
        onNotifyRef.current?.(getErrorText(err, 'Не удалось отправить запрос на выступление'));
      }
    }
  };

  const handleAdminToggleParticipantMute = async (target: GroupCallParticipantInfo) => {
    const current = callRef.current;
    const client = telegramService.getRawClient();
    if (!current || !client || !current.canManage || moderatingPeerId) return;
    hapticSelection();
    setModeratingPeerId(target.peerId);
    const nextMuted = !target.muted;
    try {
      await setGroupCallParticipantState(client, current, target.peerId, {
        muted: nextMuted,
        raiseHand: nextMuted ? undefined : false,
      });
      setCall((prev) =>
        prev
          ? {
              ...prev,
              participants: prev.participants.map((p) =>
                p.peerId === target.peerId
                  ? {
                      ...p,
                      muted: nextMuted,
                      canSelfUnmute: !nextMuted ? true : p.canSelfUnmute,
                      raiseHand: nextMuted ? p.raiseHand : false,
                    }
                  : p
              ),
            }
          : prev
      );
      onNotifyRef.current?.(
        nextMuted ? `Микрофон выключен: ${target.name}` : `Слово выдано: ${target.name}`
      );
    } catch (err) {
      setError(getErrorText(err, 'Не удалось изменить права участника'));
    } finally {
      setModeratingPeerId(null);
    }
  };

  const openCameraStream = async (facing: 'user' | 'environment', isFlip = false) => {
    if (cameraBusyRef.current) return false;
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setError(
        'Браузер блокирует доступ к камере без HTTPS. Откройте приложение по адресу https:// или на localhost.'
      );
      return false;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Камера не поддерживается на этом устройстве или в этом браузере.');
      return false;
    }
    cameraBusyRef.current = true;
    setCameraBusy(true);
    try {
      const perm = await ensureMediaPermissions({video: true, audio: false});
      if (perm === 'denied' || perm === 'permanently_denied') {
        setError('Доступ к камере запрещён. Разрешите его в настройках.');
        return false;
      }

      // Release existing camera hardware first on mobile (required by iOS Safari & Android Camera2)
      let prevDeviceId: string | undefined;
      const prevStream = cameraStreamRef.current;
      if (prevStream) {
        const prevTracks = prevStream.getTracks();
        const prevVideo = prevStream.getVideoTracks()[0];
        if (isFlip) {
          prevDeviceId = getVideoTrackDeviceId(prevVideo);
        }
        cameraStreamRef.current = null;
        if (videoRef.current) {
          videoRef.current.srcObject = null;
        }
        await stopTracksAndWait(prevTracks, isFlip ? 180 : 120);
      }

      const opened = await openVideoTrackForFacing({
        facingMode: facing,
        width: 720,
        height: 1280,
        excludeDeviceId: isFlip ? prevDeviceId : undefined,
      });

      cameraStreamRef.current = opened.stream;
      if (videoRef.current) {
        attachPreviewStream(videoRef.current, opened.stream);
      }
      setFacingMode(opened.resolvedFacing);
      setCameraOn(true);
      setError(null);
      applySelfOptimisticPatch({videoActive: true});
      const current = callRef.current;
      const client = telegramService.getRawClient();
      if (current && serverJoinedRef.current && client) {
        await setGroupCallParticipantState(client, current, 'self', {videoStopped: false}).catch(
          () => undefined
        );
      }
      return true;
    } catch (err) {
      setCameraOn(false);
      applySelfOptimisticPatch({videoActive: false});
      setError(classifyMediaError(err, 'camera').message);
      return false;
    } finally {
      cameraBusyRef.current = false;
      setCameraBusy(false);
    }
  };

  const handleToggleCamera = async () => {
    hapticSelection();
    if (cameraBusyRef.current) return;
    if (cameraOn) {
      stopCamera();
      applySelfOptimisticPatch({videoActive: false});
      const current = callRef.current;
      const client = telegramService.getRawClient();
      if (current && serverJoinedRef.current && client) {
        await setGroupCallParticipantState(client, current, 'self', {videoStopped: true}).catch(
          () => undefined
        );
      }
      return;
    }
    await openCameraStream(facingMode, false);
  };

  const handleFlipCamera = async () => {
    hapticSelection();
    if (cameraBusyRef.current) return;
    const nextFacing: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    await openCameraStream(nextFacing, true);
  };

  const handleToggleScreenShare = async () => {
    hapticSelection();
    if (screenOn) {
      stopScreenShare();
      applySelfOptimisticPatch({presentationActive: false});
      const current = callRef.current;
      const client = telegramService.getRawClient();
      if (current && serverJoinedRef.current && client) {
        await setGroupCallParticipantState(client, current, 'self', {
          presentationPaused: true,
        }).catch(() => undefined);
      }
      return;
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getDisplayMedia !== 'function'
    ) {
      onNotifyRef.current?.('Демонстрация экрана не поддерживается этим браузером или WebView');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          stopScreenShare();
          applySelfOptimisticPatch({presentationActive: false});
          const cur = callRef.current;
          const cl = telegramService.getRawClient();
          if (cur && serverJoinedRef.current && cl) {
            void setGroupCallParticipantState(cl, cur, 'self', {
              presentationPaused: true,
            }).catch(() => undefined);
          }
        };
      }
      screenStreamRef.current = stream;
      setScreenOn(true);
      setError(null);
      applySelfOptimisticPatch({presentationActive: true});
      const current = callRef.current;
      const client = telegramService.getRawClient();
      if (current && serverJoinedRef.current && client) {
        await setGroupCallParticipantState(client, current, 'self', {
          presentationPaused: false,
        }).catch(() => undefined);
      }
    } catch {
      onNotifyRef.current?.('Демонстрация экрана отменена');
    }
  };

  const handleSelectVoiceModPreset = (id: VoiceModPresetId) => {
    hapticSelection();
    const params = getEffectivePresetParams(id, voiceMod.sourceVoice);
    const next = saveVoiceModSettings({
      preset: id,
      pitchSemitones: params.pitchSemitones,
      formantShift: params.formantShift,
      echoAmount: params.echoAmount,
      mix: params.mix,
      enabled: id !== 'normal',
      applyToVideoChats: true,
    });
    setVoiceMod(next);
    if (voiceModProcRef.current) {
      voiceModProcRef.current.update(next);
    }
  };

  const handleSendGroupMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = chatDraft.trim();
    const current = callRef.current;
    const client = telegramService.getRawClient();
    if (!trimmed || !current || !client || chatSending) return;
    hapticSelection();
    setChatSending(true);
    setChatError(null);
    try {
      await sendGroupCallTextMessage(client, current.inputCall, trimmed);
      setChatDraft('');
    } catch (err) {
      setChatError(getErrorText(err, 'Не удалось отправить сообщение в звонок'));
    } finally {
      setChatSending(false);
    }
  };

  const handleToggleChat = () => {
    hapticSelection();
    setChatError(null);
    setChatOpen((prev) => {
      const next = !prev;
      if (next) {
        setLastSeenMsgCount(messages.length);
        window.setTimeout(() => chatInputRef.current?.focus(), 80);
      }
      return next;
    });
  };

  const unreadMsgCount = chatOpen ? 0 : Math.max(0, messages.length - lastSeenMsgCount);
  const voiceModActive = voiceMod.enabled && voiceMod.applyToVideoChats && voiceMod.preset !== 'normal';

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[10025] flex flex-col overflow-hidden bg-black text-white animate-backdrop-in safe-pt safe-pl safe-pr"
      onClick={(e) => {
        e.stopPropagation();
        if (menuOpen) setMenuOpen(false);
      }}
    >
      {/* Top Bar — Telegram iOS Group Call style */}
      <header className="relative z-20 flex shrink-0 items-center justify-between px-4 pt-3 pb-2">
        <div className="relative">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              hapticSelection();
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

              {call && joined && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void handleToggleScreenShare();
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-[14px] text-white transition hover:bg-white/[0.08] cursor-pointer"
                >
                  <MonitorUp className="h-4 w-4 text-white/65" />
                  <span>{screenOn ? 'Остановить экран' : 'Поделиться экраном'}</span>
                </button>
              )}

              {call && joined && !hasMicAccess && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void handleToggleHand();
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-[14px] text-amber-300 transition hover:bg-white/[0.08] cursor-pointer"
                >
                  <Hand className="h-4 w-4" />
                  <span>{handRaised ? 'Опустить руку' : 'Поднять руку'}</span>
                </button>
              )}

              <button
                type="button"
                disabled={refreshing}
                onClick={() => {
                  setMenuOpen(false);
                  void loadCall('manual');
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-[14px] text-white transition hover:bg-white/[0.08] disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`h-4 w-4 text-white/65 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Обновить</span>
              </button>

              {call?.canManage && (
                <>
                  <div className="my-1 border-t border-white/[0.08]" />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setMenuOpen(false);
                      void handleDiscard();
                    }}
                    className="flex w-full items-center px-3.5 py-2.5 text-left text-[14px] font-medium text-rose-400 transition hover:bg-white/[0.08] disabled:opacity-50 cursor-pointer"
                  >
                    Завершить для всех
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <div className="mx-3 min-w-0 flex-1 text-center">
          <h1 className="truncate text-[17px] font-semibold tracking-[-0.01em] text-white">
            {call?.title || (isChannel ? 'Трансляция канала' : 'Групповой звонок')}
          </h1>
          <p className="mt-0.5 truncate text-[12.5px] text-white/55">
            {call
              ? formatParticipantCountRu(call.participantsCount || call.participants.length)
              : chatTitle}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onCloseRef.current()}
          title="Свернуть"
          aria-label="Свернуть"
          className="flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.10] bg-[#1c1c1e] text-white transition hover:bg-[#2c2c2e] active:scale-95 cursor-pointer"
        >
          <ChevronDown className="h-5 w-5" />
        </button>
      </header>

      {/* Main Stage */}
      <main className="relative z-10 min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-3 tg-scroll">
        <div className="mx-auto max-w-2xl space-y-3.5 pb-4">
          {error && (
            <div className="rounded-[18px] border border-rose-400/30 bg-rose-500/14 px-3.5 py-2.5 text-[12.5px] leading-snug text-rose-100 backdrop-blur-xl">
              {error}
            </div>
          )}

          {infoNotice && (
            <div className="rounded-[18px] border border-amber-400/28 bg-amber-500/12 px-3.5 py-2.5 text-[12px] leading-snug text-amber-100/95 backdrop-blur-xl">
              {infoNotice}
            </div>
          )}

          {initialLoading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-28 text-white/60">
              <Loader2 className="h-8 w-8 animate-spin text-[#3B9EFF]" />
              <span className="text-[13px]">Подключение к комнате…</span>
            </div>
          ) : !call ? (
            <div className={`mx-auto mt-10 max-w-sm space-y-4 p-6 text-center ${GLASS_CARD_CLS}`}>
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-sky-400/25 bg-sky-500/15 text-sky-300 shadow-[0_0_28px_rgba(43,154,243,0.18)]">
                <Radio className="h-8 w-8" />
              </div>
              <div>
                <h4 className="text-[17.5px] font-semibold text-white">
                  {isChannel ? 'Трансляция не запущена' : 'Активного видеочата нет'}
                </h4>
                <p className="mt-1.5 text-[13px] leading-relaxed text-white/55">
                  Администратор может начать голосовой или видеоэфир прямо сейчас.
                </p>
              </div>
              <input
                type="text"
                value={streamTitle}
                onChange={(e) => setStreamTitle(e.target.value)}
                placeholder="Название эфира (необязательно)"
                className="w-full rounded-[16px] border border-white/[0.14] bg-black/35 px-4 py-2.5 text-[13.5px] text-white placeholder:text-white/35 outline-none transition focus:border-sky-400/60"
              />
              {isChannel && (
                <label className="flex items-center justify-center gap-2 text-[12.5px] text-white/75 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rtmpMode}
                    onChange={(e) => setRtmpMode(e.target.checked)}
                    className="accent-sky-400"
                  />
                  <span>Запустить с RTMP-потоком (OBS / Stream)</span>
                </label>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStartCall()}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-[18px] bg-[#2B9AF3] text-[14.5px] font-semibold text-white shadow-[0_8px_24px_rgba(43,154,243,0.35),inset_0_1px_0.5px_rgba(255,255,255,0.35)] transition hover:bg-[#1e88e5] active:scale-[0.98] disabled:opacity-50 cursor-pointer"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radio className="h-4 w-4" />}
                <span>{isChannel ? 'Начать трансляцию' : 'Начать видеочат'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3.5">
              {/* Screen share preview */}
              {screenOn && (
                <div className="relative overflow-hidden rounded-[20px] border border-white/[0.10] bg-[#111]">
                  <video
                    ref={screenVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className="max-h-[40dvh] w-full bg-black object-contain"
                  />
                  <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-black/65 px-2.5 py-1 text-[11.5px] font-medium text-white backdrop-blur-md">
                    <MonitorUp className="h-3.5 w-3.5 text-sky-300" />
                    <span>Ваш экран</span>
                  </div>
                </div>
              )}

              {/* Local camera preview */}
              {cameraOn && (
                <div className="relative overflow-hidden rounded-[20px] border border-white/[0.10] bg-[#111]">
                  <video
                    ref={videoRef}
                    autoPlay
                    muted
                    playsInline
                    className={`max-h-[38dvh] w-full object-cover ${
                      facingMode === 'user' ? 'scale-x-[-1]' : ''
                    }`}
                  />
                  <div className="absolute bottom-3 left-3 flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[11.5px] font-medium text-white backdrop-blur-md">
                    <Camera className="h-3.5 w-3.5" />
                    <span>Ваша камера</span>
                  </div>
                  <button
                    type="button"
                    disabled={cameraBusy}
                    onClick={() => void handleFlipCamera()}
                    className="absolute bottom-3 right-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-md transition hover:bg-black/80 disabled:opacity-50 cursor-pointer"
                    title="Переключить камеру"
                  >
                    {cameraBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <SwitchCamera className="h-4 w-4" />
                    )}
                  </button>
                </div>
              )}

              {/* Live Voice Mod Quick Bar */}
              {voiceModOpen && (
                <div className="rounded-[20px] border border-white/[0.10] bg-[#1c1c1e] p-3.5">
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

              {/* Clean iOS Telegram Participants Card */}
              <div className="overflow-hidden rounded-[20px] border border-white/[0.06] bg-[#1c1c1e] divide-y divide-white/[0.07]">
                {call.participants.length === 0 ? (
                  <div className="py-8 text-center text-[14px] text-white/45">
                    Пока никого нет — подключитесь первым
                  </div>
                ) : (
                  call.participants.map((p) => {
                    const isMe = p.isSelf || Boolean(myId && p.peerId === myId);
                    const isMuted = isMe && joined ? muted : p.muted;
                    const isSpeaking =
                      isMe && joined ? !muted && micLevel > 0.06 : !isMuted;
                    const statusLabel = isMe
                      ? 'это Вы'
                      : p.presentationActive
                        ? 'делится экраном'
                        : p.videoActive
                          ? 'видео'
                          : isMuted
                            ? p.raiseHand
                              ? 'поднял(а) руку'
                              : 'слушает'
                            : 'говорит';
                    const isModBusy = moderatingPeerId === p.peerId;

                    return (
                      <div
                        key={isMe ? '__self__' : p.peerId}
                        className="flex items-center gap-3.5 px-4 py-3"
                      >
                        <div
                          className={`relative shrink-0 rounded-full ${
                            isSpeaking ? 'ring-2 ring-[#34C759]' : ''
                          }`}
                        >
                          <Avatar
                            id={p.peerId === '__self__' ? myId || chatId : p.peerId}
                            title={p.name}
                            size="sm"
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[16px] font-semibold leading-tight text-white">
                            {p.name}
                          </div>
                          <div
                            className={`mt-0.5 flex items-center gap-1 text-[13px] ${
                              isMe
                                ? 'text-[#3B9EFF]'
                                : !isMuted
                                  ? 'text-[#34C759]'
                                  : p.raiseHand
                                    ? 'text-amber-300'
                                    : 'text-white/45'
                            }`}
                          >
                            {p.raiseHand && <Hand className="h-3 w-3 shrink-0" />}
                            {p.presentationActive && <MonitorUp className="h-3 w-3 shrink-0" />}
                            {p.videoActive && <Video className="h-3 w-3 shrink-0" />}
                            <span className="truncate">{statusLabel}</span>
                          </div>
                        </div>

                        {call.canManage && !isMe && (
                          <button
                            type="button"
                            disabled={isModBusy}
                            onClick={() => void handleAdminToggleParticipantMute(p)}
                            className="shrink-0 rounded-full bg-white/[0.08] px-3 py-1.5 text-[12px] font-medium text-white/90 transition hover:bg-white/[0.15] disabled:opacity-50 cursor-pointer"
                          >
                            {isModBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : p.muted ? (
                              'Дать слово'
                            ) : (
                              'Выкл. мик.'
                            )}
                          </button>
                        )}

                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center ${
                            isMuted ? 'text-white/38' : 'text-[#34C759]'
                          }`}
                        >
                          {isMuted ? (
                            <MicOff className="h-[19px] w-[19px]" />
                          ) : (
                            <Mic className="h-[19px] w-[19px]" />
                          )}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Live In-Call Messages (only in group calls) */}
              {(messages.length > 0 || chatOpen) && (
                <section className="flex flex-col gap-2">
                  {messages.length > 0 && (
                    <div className="max-h-[32dvh] space-y-2 overflow-y-auto rounded-[20px] border border-white/[0.08] bg-[#141416]/92 p-3 backdrop-blur-xl tg-scroll">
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
                                {new Date(m.date * 1000).toLocaleTimeString('ru-RU', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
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
                      onSubmit={(e) => void handleSendGroupMessage(e)}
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
                          ref={chatInputRef}
                          type="text"
                          value={chatDraft}
                          onChange={(e) => setChatDraft(e.target.value)}
                          placeholder="Сообщение участникам…"
                          className="min-w-0 flex-1 bg-transparent text-[14.5px] text-white placeholder:text-white/40 outline-none"
                        />
                        <button
                          type="submit"
                          disabled={chatSending || !chatDraft.trim()}
                          aria-label="Отправить сообщение"
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#3B9EFF] text-white transition hover:bg-[#2a8ef0] active:scale-95 disabled:opacity-40 cursor-pointer"
                        >
                          {chatSending ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Send className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </form>
                  )}
                </section>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Bottom Controls — exact Telegram iOS 5-button layout */}
      {call && (
        <footer
          className="relative z-20 shrink-0 px-3 pt-3"
          style={{paddingBottom: 'max(18px, env(safe-area-inset-bottom))'}}
        >
          {!joined ? (
            <div className="mx-auto max-w-md">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleJoin()}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#22c58b] px-5 text-[15px] font-semibold text-white shadow-[0_8px_24px_rgba(34,197,139,0.38)] transition hover:bg-[#1db37e] active:scale-[0.98] disabled:opacity-50 cursor-pointer"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic className="h-4 w-4" />}
                <span>Подключиться</span>
              </button>
            </div>
          ) : (
            <div className="mx-auto flex max-w-md items-end justify-between gap-1.5">
              {/* 1. динамик */}
              <button
                type="button"
                onClick={() => {
                  hapticSelection();
                  setSpeakerOn((v) => !v);
                }}
                className="flex flex-1 flex-col items-center gap-2 cursor-pointer"
              >
                <span
                  className={`flex h-[56px] w-[56px] items-center justify-center rounded-full transition active:scale-95 ${
                    speakerOn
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
                disabled={cameraBusy}
                onClick={() => void handleToggleCamera()}
                className="flex flex-1 flex-col items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <span
                  className={`flex h-[56px] w-[56px] items-center justify-center rounded-full transition active:scale-95 ${
                    cameraOn
                      ? 'bg-white text-black'
                      : 'bg-[#242426] text-white'
                  }`}
                >
                  {cameraBusy ? (
                    <Loader2 className="h-6 w-6 animate-spin" />
                  ) : cameraOn ? (
                    <Video className="h-6 w-6" />
                  ) : (
                    <VideoOff className="h-6 w-6" />
                  )}
                </span>
                <span className="text-[11.5px] font-medium text-white/90 leading-none">
                  видео
                </span>
              </button>

              {/* 3. выкл. звук (larger glowing emerald circle when active) */}
              <button
                type="button"
                disabled={micBusy}
                onClick={() => void handleToggleMic()}
                className="flex flex-[1.2] flex-col items-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                <span className="relative flex h-[68px] w-[68px] items-center justify-center">
                  {!muted && (
                    <>
                      <span
                        aria-hidden="true"
                        style={{
                          transform: `scale(${1 + Math.min(0.28, micLevel * 0.42)})`,
                        }}
                        className="absolute inset-[-7px] rounded-full bg-[#22c58b]/20 transition-transform duration-75"
                      />
                      <span
                        aria-hidden="true"
                        className="absolute inset-[-3px] rounded-full bg-[#22c58b]/32"
                      />
                    </>
                  )}
                  <span
                    className={`relative flex h-[68px] w-[68px] items-center justify-center rounded-full transition active:scale-95 ${
                      muted
                        ? 'bg-[#2c2c2e] text-white ring-1 ring-white/20'
                        : 'bg-[#22c58b] text-white shadow-[0_0_28px_rgba(34,197,139,0.52)]'
                    }`}
                  >
                    {micBusy ? (
                      <Loader2 className="h-6 w-6 animate-spin" />
                    ) : muted ? (
                      <MicOff className="h-7 w-7" />
                    ) : (
                      <Mic className="h-7 w-7" />
                    )}
                  </span>
                </span>
                <span className="whitespace-nowrap text-[11.5px] font-medium text-white/95 leading-none">
                  {muted ? 'вкл. звук' : 'выкл. звук'}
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
                  {unreadMsgCount > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#3B9EFF] px-1 text-[10.5px] font-bold text-white ring-2 ring-black">
                      {unreadMsgCount > 9 ? '9+' : unreadMsgCount}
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
                onClick={() => void handleLeave()}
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
          )}
        </footer>
      )}
    </div>,
    document.body
  );
};
