import React, {useEffect, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  ChevronDown,
  Maximize2,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  Phone,
  PhoneOff,
  Square,
  SwitchCamera,
  UserPlus,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import type {CallState, VideoSource} from '../types/telegram';
import {callManager} from '../services/callManager';
import {telegramService} from '../services/telegramClient';
import {unlockVoiceModAudioContext} from '../services/voiceModService';
import {pushBackHandler, triggerHaptic} from '../utils/native';
import {Avatar} from './Avatar';
import {CallParticipantPickerModal} from './CallParticipantPickerModal';
import {ConferenceCallView} from './ConferenceCallView';

interface CallOverlayProps {
  call: CallState;
  onAccept: () => void;
  onDiscard: () => void;
  onToggleMute: () => void;
  onToggleCamera?: () => void;
  onSwitchCamera?: () => void;
  onSetVideoSource?: (source: VideoSource) => void;
  onToggleSpeaker?: (audioEl: HTMLAudioElement | null) => void;
  onDismiss?: () => void;
}

type PipCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

function formatDuration(startedAt: number | null, nowMs: number): string {
  if (!startedAt) return '00:00';
  const sec = Math.max(0, Math.floor((nowMs - startedAt) / 1000));
  const m = Math.floor(sec / 60)
    .toString()
    .padStart(2, '0');
  const s = (sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

const CallDurationText: React.FC<{startedAt: number | null}> = React.memo(({startedAt}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!startedAt) return;
    setNowMs(Date.now());
    let intervalId: number | null = null;
    const elapsed = Math.max(0, Date.now() - startedAt);
    const delayToNextSec = Math.max(50, 1000 - (elapsed % 1000));
    const timeoutId = window.setTimeout(() => {
      setNowMs(Date.now());
      intervalId = window.setInterval(() => setNowMs(Date.now()), 1000);
    }, delayToNextSec);
    return () => {
      window.clearTimeout(timeoutId);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [startedAt]);

  return <>{formatDuration(startedAt, nowMs)}</>;
});

async function buildBlurredBackdropDataUrl(src: string): Promise<string> {
  return new Promise<string>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        // Tiny 20x20 bitmap stretched smoothly with object-cover creates a velvety ambient blur at 0% GPU shader cost
        const size = 20;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve('');
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, size, size);
        // Darken softly right inside the baked backdrop
        ctx.fillStyle = 'rgba(5, 9, 17, 0.35)';
        ctx.fillRect(0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.65));
      } catch {
        resolve('');
      } finally {
        img.onload = null;
        img.onerror = null;
        img.src = '';
      }
    };
    img.onerror = () => {
      img.onload = null;
      img.onerror = null;
      resolve('');
    };
    img.src = src;
  });
}

function getTouchDistance(t1: React.Touch, t2: React.Touch): number {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

const PIP_WIDTH = 110;
const PIP_HEIGHT = 155;
const PIP_MARGIN_X = 14;
const MINIMIZED_WIDTH = 144;
const MINIMIZED_HEIGHT = 176;
const MINIMIZED_MARGIN = 8;

export const CallOverlay: React.FC<CallOverlayProps> = ({
  call,
  onAccept,
  onDiscard,
  onToggleMute,
  onToggleCamera,
  onSwitchCamera,
  onSetVideoSource,
  onToggleSpeaker,
  onDismiss,
}) => {
  const mainVideoRef = useRef<HTMLVideoElement>(null);
  const pipVideoRef = useRef<HTMLVideoElement>(null);
  const [bgAvatarUrl, setBgAvatarUrl] = useState<string | null>(null);
  const [isMinimized, setIsMinimized] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  // Состояние видео-UI: автоскрытие панелей, перестановка окон, позиция PiP камеры
  const [controlsHidden, setControlsHidden] = useState(false);
  const [swappedView, setSwappedView] = useState(false);
  const [pipCorner, setPipCorner] = useState<PipCorner>('bottom-right');
  const [pipDragPos, setPipDragPos] = useState<{x: number; y: number} | null>(null);
  const pipDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origLeft: number;
    origTop: number;
    moved: boolean;
  } | null>(null);
  const [minimizedPos, setMinimizedPos] = useState<{x: number; y: number} | null>(null);
  const [isDraggingMinimized, setIsDraggingMinimized] = useState(false);
  const minimizedDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origLeft: number;
    origTop: number;
    moved: boolean;
  } | null>(null);

  // Состояние pinch-to-zoom для удалённой трансляции экрана
  const [zoomScale, setZoomScale] = useState(1);
  const [panOffset, setPanOffset] = useState({x: 0, y: 0});
  const pinchStartRef = useRef<{
    distance: number;
    scale: number;
    x: number;
    y: number;
    midX: number;
    midY: number;
  } | null>(null);
  const panStartRef = useRef<{
    touchX: number;
    touchY: number;
    x: number;
    y: number;
  } | null>(null);
  const lastTapRef = useRef(0);
  const [mainVideoHasFrame, setMainVideoHasFrame] = useState(false);

  const isTerminal = call.status === 'ended' || call.status === 'failed';
  const isSharingScreen = call.videoSource === 'screen' && !isTerminal;
  const localLiveVideoTracks = (call.localStream?.getVideoTracks() ?? []).filter(
    (t) => t.readyState === 'live'
  );
  const remoteLiveVideoTracks = (call.remoteStream?.getVideoTracks() ?? []).filter(
    (t) => t.readyState === 'live'
  );
  const remoteUnmutedVideoTracks = remoteLiveVideoTracks.filter((t) => !t.muted);
  const effectiveRemoteVideoTracks =
    remoteUnmutedVideoTracks.length > 0
      ? remoteUnmutedVideoTracks
      : remoteLiveVideoTracks;
  const isLocalCameraOn =
    (call.videoSource === 'front' || call.videoSource === 'back') &&
    !isTerminal;
  const hasLocalVideo =
    (isLocalCameraOn || isSharingScreen) && localLiveVideoTracks.length > 0;
  const hasRemoteVideo =
    call.remoteVideoEnabled &&
    effectiveRemoteVideoTracks.length > 0 &&
    !isTerminal;

  const canSwapViews = hasRemoteVideo && hasLocalVideo;
  const isSwapped = canSwapViews && swappedView;
  const showMainAsLocal = isSwapped || (!hasRemoteVideo && hasLocalVideo);
  const hasMainVideo = hasRemoteVideo || hasLocalVideo;
  const showPipVideo = canSwapViews;
  const localMirrored = !isSharingScreen && call.facingMode === 'user';
  const isPoorConnection =
    !isTerminal &&
    call.status === 'connected' &&
    typeof call.signalBars === 'number' &&
    call.signalBars <= 2;

  // Сбрасываем PiP, зум и скрытие кнопок при новом звонке или завершении
  useEffect(() => {
    if (
      call.status === 'idle' ||
      call.status === 'incoming' ||
      call.status === 'requesting'
    ) {
      setIsMinimized(false);
      setMinimizedPos(null);
      setIsDraggingMinimized(false);
      minimizedDragRef.current = null;
      setControlsHidden(false);
      setSwappedView(false);
      setZoomScale(1);
      setPanOffset({x: 0, y: 0});
      setPickerOpen(false);
    }
  }, [call.status, call.peerId]);

  // Держим свёрнутую вкладку звонка в пределах экрана при повороте / изменении размера окна
  const hasMinimizedPos = minimizedPos !== null;
  useEffect(() => {
    if (!hasMinimizedPos) return;
    const clampToViewport = () => {
      setMinimizedPos((prev) => {
        if (!prev) return prev;
        const maxX = Math.max(MINIMIZED_MARGIN, window.innerWidth - MINIMIZED_WIDTH - MINIMIZED_MARGIN);
        const maxY = Math.max(MINIMIZED_MARGIN, window.innerHeight - MINIMIZED_HEIGHT - MINIMIZED_MARGIN);
        const nextX = Math.max(MINIMIZED_MARGIN, Math.min(maxX, prev.x));
        const nextY = Math.max(MINIMIZED_MARGIN, Math.min(maxY, prev.y));
        if (nextX === prev.x && nextY === prev.y) return prev;
        return {x: nextX, y: nextY};
      });
    };
    window.addEventListener('resize', clampToViewport);
    return () => window.removeEventListener('resize', clampToViewport);
  }, [hasMinimizedPos]);

  // Сбрасываем зум, когда собеседник завершил демонстрацию
  useEffect(() => {
    if (!hasRemoteVideo) {
      setZoomScale(1);
      setPanOffset({x: 0, y: 0});
      setSwappedView(false);
    }
  }, [hasRemoteVideo]);

  // Если видео выключено у обоих — возвращаем видимость кнопок
  useEffect(() => {
    if (!hasMainVideo) {
      setControlsHidden(false);
    }
  }, [hasMainVideo]);

  useEffect(() => {
    if (!hasLocalVideo) {
      setSwappedView(false);
    }
  }, [hasLocalVideo]);

  // Загружаем аватар собеседника и один раз запекаем мягкий фон без GPU blur-3xl
  useEffect(() => {
    let cancelled = false;
    if (call.status === 'idle' || !call.peerId) {
      setBgAvatarUrl(null);
      return;
    }
    void telegramService
      .getAvatarDataUrl(call.peerId)
      .then(async (url) => {
        if (cancelled || !url) {
          if (!cancelled) setBgAvatarUrl(null);
          return;
        }
        const baked = await buildBlurredBackdropDataUrl(url);
        if (!cancelled) {
          setBgAvatarUrl(baked || null);
        }
      })
      .catch(() => {
        if (!cancelled) setBgAvatarUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [call.status, call.peerId]);

  // Аппаратная кнопка «Назад» на Android сворачивает звонок в плавающее мини-окно (PiP)
  useEffect(() => {
    if (call.status === 'idle' || isMinimized) return;
    return pushBackHandler(() => {
      setIsMinimized(true);
      return true;
    });
  }, [call.status, isMinimized]);

  // Воспроизведение удалённого аудиопотока управляется единым <audio id="luna-voip-remote-audio"> внутри callManager

  const mainVideoTrackId = showMainAsLocal
    ? localLiveVideoTracks[0]?.id ?? null
    : effectiveRemoteVideoTracks[0]?.id ?? null;
  const pipVideoTrackId = isSwapped
    ? effectiveRemoteVideoTracks[0]?.id ?? null
    : localLiveVideoTracks[0]?.id ?? null;

  // Привязка основного видео (собеседник на весь экран, или локальная камера/экран при свопе/ожидании)
  useEffect(() => {
    const videoEl = mainVideoRef.current;
    if (!videoEl) {
      setMainVideoHasFrame(false);
      return;
    }
    const targetTracks = showMainAsLocal
      ? localLiveVideoTracks
      : effectiveRemoteVideoTracks;
    const activeTrack = hasMainVideo && targetTracks.length > 0 ? targetTracks[0] : null;

    if (!activeTrack) {
      setMainVideoHasFrame(false);
      if (videoEl.srcObject) {
        try {
          videoEl.pause();
        } catch {
          // ignore
        }
        videoEl.srcObject = null;
      }
      return;
    }

    const markFrameReady = () => {
      if (videoEl.videoWidth > 0 && videoEl.readyState >= 2) {
        setMainVideoHasFrame(true);
      }
    };

    const existing = videoEl.srcObject as MediaStream | null;
    const existingId = existing?.getVideoTracks?.()[0]?.id ?? null;
    if (existingId !== activeTrack.id) {
      setMainVideoHasFrame(false);
      videoEl.srcObject = new MediaStream([activeTrack]);
    } else {
      markFrameReady();
    }
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.play().catch(() => {});

    const kickPlayback = () => {
      markFrameReady();
      if (videoEl.paused || videoEl.readyState < 2) {
        videoEl.play().catch(() => {});
      }
    };

    const handleUnmute = () => {
      if (videoEl.videoWidth === 0) {
        videoEl.srcObject = new MediaStream([activeTrack]);
      }
      videoEl.play().catch(() => {});
    };

    activeTrack.addEventListener('unmute', handleUnmute);
    videoEl.addEventListener('loadedmetadata', kickPlayback);
    videoEl.addEventListener('loadeddata', markFrameReady);
    videoEl.addEventListener('canplay', kickPlayback);
    videoEl.addEventListener('playing', markFrameReady);
    videoEl.addEventListener('resize', markFrameReady);

    // Watchdog: if Chromium/Android WebView keeps a live unmuted track stuck at 0x0 (gray screen),
    // rebind srcObject once to restart the hardware video decoder cleanly.
    const retryTimer = window.setTimeout(() => {
      if (
        activeTrack.readyState === 'live' &&
        !activeTrack.muted &&
        videoEl.videoWidth === 0
      ) {
        videoEl.srcObject = new MediaStream([activeTrack]);
        videoEl.play().catch(() => {});
      }
    }, 1200);

    return () => {
      window.clearTimeout(retryTimer);
      activeTrack.removeEventListener('unmute', handleUnmute);
      videoEl.removeEventListener('loadedmetadata', kickPlayback);
      videoEl.removeEventListener('loadeddata', markFrameReady);
      videoEl.removeEventListener('canplay', kickPlayback);
      videoEl.removeEventListener('playing', markFrameReady);
      videoEl.removeEventListener('resize', markFrameReady);
    };
  }, [
    mainVideoTrackId,
    call.remoteStream,
    call.localStream,
    hasMainVideo,
    showMainAsLocal,
    isMinimized,
    call.videoSource,
    call.remoteVideoEnabled,
  ]);

  // Освобождаем видеобуфер при размонтировании <video>, чтобы последний кадр не залипал
  useEffect(() => {
    if (!hasMainVideo && mainVideoRef.current) {
      try {
        mainVideoRef.current.pause();
      } catch {
        // ignore
      }
      mainVideoRef.current.srcObject = null;
    }
  }, [hasMainVideo]);

  // Привязка плавающего мини-окна PiP (своя камера/экран, либо собеседник при свопе)
  useEffect(() => {
    const videoEl = pipVideoRef.current;
    if (!videoEl) return;
    const targetTracks = isSwapped
      ? effectiveRemoteVideoTracks
      : localLiveVideoTracks;
    if (showPipVideo && targetTracks.length > 0) {
      const existing = videoEl.srcObject as MediaStream | null;
      const existingId = existing?.getVideoTracks?.()[0]?.id ?? null;
      if (existingId !== targetTracks[0].id) {
        videoEl.srcObject = new MediaStream([targetTracks[0]]);
      }
      videoEl.muted = true;
      videoEl.playsInline = true;
      videoEl.play().catch(() => {});
    } else if (videoEl.srcObject) {
      try {
        videoEl.pause();
      } catch {
        // ignore
      }
      videoEl.srcObject = null;
    }
  }, [
    pipVideoTrackId,
    call.remoteStream,
    call.localStream,
    showPipVideo,
    isSwapped,
    isMinimized,
    call.videoSource,
    call.remoteVideoEnabled,
  ]);

  if (call.status === 'idle') return null;
  if (typeof document === 'undefined') return null;

  const statusLabel = (() => {
    switch (call.status) {
      case 'requesting':
        return 'Вызов…';
      case 'ringing':
        return call.isIncoming ? 'Входящий звонок' : 'Звонок…';
      case 'incoming':
        return 'Входящий звонок';
      case 'connecting':
        return 'Соединение…';
      case 'connected':
        return '';
      case 'failed':
        return call.notLunaUser ? 'Звонок недоступен' : 'Не удалось соединиться';
      case 'ended':
        return 'Звонок завершён';
      default:
        return '';
    }
  })();

  const renderStatusContent = () =>
    call.status === 'connected' ? (
      <CallDurationText startedAt={call.startedAt} />
    ) : (
      statusLabel
    );

  const isStatusPulsing =
    call.status === 'connecting' ||
    call.status === 'ringing' ||
    call.status === 'requesting' ||
    call.status === 'incoming';

  const statusTextColor =
    call.status === 'connected'
      ? 'font-mono-num text-white/95'
      : call.status === 'failed' || call.error
        ? 'text-red-300'
        : 'text-white/80';

  const setVideoSourceSafe = (source: VideoSource) => {
    if (onSetVideoSource) {
      onSetVideoSource(source);
    } else {
      void callManager.setVideoSource(source);
    }
  };

  const handleAcceptClick = () => {
    triggerHaptic('medium');
    callManager.unlockAudioContext();
    const audioEl = document.getElementById(
      'luna-voip-remote-audio'
    ) as HTMLAudioElement | null;
    if (audioEl && audioEl.srcObject) {
      audioEl.muted = false;
      audioEl.volume = 1.0;
      audioEl.play().catch(console.warn);
    }
    onAccept();
  };

  const handleDiscardClick = () => {
    triggerHaptic('medium');
    onDiscard();
  };

  const handleMuteClick = () => {
    triggerHaptic('light');
    unlockVoiceModAudioContext();
    onToggleMute();
  };

  const handleToggleSpeakerClick = () => {
    triggerHaptic('light');
    const audioEl = document.getElementById(
      'luna-voip-remote-audio'
    ) as HTMLAudioElement | null;
    if (audioEl && audioEl.srcObject) {
      audioEl.muted = false;
      void audioEl.play().catch(() => {});
    }
    if (onToggleSpeaker) {
      onToggleSpeaker(audioEl);
    } else {
      void callManager.toggleSpeaker(audioEl);
    }
  };

  const handleToggleCameraClick = () => {
    triggerHaptic('medium');
    if (onToggleCamera) {
      onToggleCamera();
    } else if (isLocalCameraOn) {
      setVideoSourceSafe('none');
    } else {
      setVideoSourceSafe(call.facingMode === 'environment' ? 'back' : 'front');
    }
  };

  const handleSwitchCameraClick = () => {
    triggerHaptic('light');
    if (onSwitchCamera) {
      onSwitchCamera();
    } else {
      void callManager.switchCamera();
    }
  };

  const handleToggleScreenShare = () => {
    triggerHaptic('medium');
    if (isSharingScreen) {
      setVideoSourceSafe('none');
    } else {
      setVideoSourceSafe('screen');
    }
  };

  const handleStopScreenShare = () => {
    triggerHaptic('medium');
    setVideoSourceSafe('none');
  };

  const handleRemoteBackgroundClick = () => {
    if (!hasMainVideo) return;
    if (zoomScale > 1.05) return;
    setControlsHidden((prev) => !prev);
  };

  const handleRemoteTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!hasRemoteVideo || showMainAsLocal) return;
    if (e.touches.length === 2) {
      panStartRef.current = null;
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      pinchStartRef.current = {
        distance: Math.max(dist, 1),
        scale: zoomScale,
        x: panOffset.x,
        y: panOffset.y,
        midX: (e.touches[0].clientX + e.touches[1].clientX) / 2,
        midY: (e.touches[0].clientY + e.touches[1].clientY) / 2,
      };
    } else if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        if (zoomScale > 1.05) {
          setZoomScale(1);
          setPanOffset({x: 0, y: 0});
        } else {
          setZoomScale(2);
        }
        lastTapRef.current = 0;
        return;
      }
      lastTapRef.current = now;
      if (zoomScale > 1.02) {
        panStartRef.current = {
          touchX: e.touches[0].clientX,
          touchY: e.touches[0].clientY,
          x: panOffset.x,
          y: panOffset.y,
        };
      }
    }
  };

  const handleRemoteTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!hasRemoteVideo || showMainAsLocal) return;
    if (e.touches.length === 2 && pinchStartRef.current) {
      const start = pinchStartRef.current;
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      const nextScale = Math.min(4, Math.max(1, start.scale * (dist / start.distance)));
      setZoomScale(nextScale);
      if (nextScale <= 1.02) {
        setPanOffset({x: 0, y: 0});
      } else {
        const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        const limit = (nextScale - 1) * 180;
        setPanOffset({
          x: Math.max(-limit, Math.min(limit, start.x + (midX - start.midX))),
          y: Math.max(-limit, Math.min(limit, start.y + (midY - start.midY))),
        });
      }
    } else if (e.touches.length === 1 && panStartRef.current && zoomScale > 1.02) {
      const start = panStartRef.current;
      const limit = (zoomScale - 1) * 180;
      setPanOffset({
        x: Math.max(-limit, Math.min(limit, start.x + (e.touches[0].clientX - start.touchX))),
        y: Math.max(-limit, Math.min(limit, start.y + (e.touches[0].clientY - start.touchY))),
      });
    }
  };

  const handleRemoteTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) pinchStartRef.current = null;
    if (e.touches.length < 1) panStartRef.current = null;
  };

  // Drag-and-drop плавающего мини-окна своей камеры в любой из 4 углов
  const handlePipPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    pipDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origLeft: rect.left,
      origTop: rect.top,
      moved: false,
    };
  };

  const handlePipPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = pipDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.hypot(dx, dy) > 8) {
      drag.moved = true;
    }
    if (drag.moved) {
      const maxX = Math.max(PIP_MARGIN_X, window.innerWidth - PIP_WIDTH - PIP_MARGIN_X);
      const maxY = Math.max(12, window.innerHeight - PIP_HEIGHT - 12);
      setPipDragPos({
        x: Math.max(PIP_MARGIN_X, Math.min(maxX, drag.origLeft + dx)),
        y: Math.max(12, Math.min(maxY, drag.origTop + dy)),
      });
    }
  };

  const handlePipPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = pipDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    pipDragRef.current = null;

    if (!drag.moved) {
      // Короткий тап по мини-окну меняет местами локальное и удалённое видео
      if (canSwapViews) {
        triggerHaptic('light');
        setSwappedView((prev) => !prev);
      }
      setPipDragPos(null);
      return;
    }

    const centerX = (pipDragPos?.x ?? drag.origLeft) + PIP_WIDTH / 2;
    const centerY = (pipDragPos?.y ?? drag.origTop) + PIP_HEIGHT / 2;
    const isRight = centerX >= window.innerWidth / 2;
    const isBottom = centerY >= window.innerHeight / 2;
    const nextCorner: PipCorner = isBottom
      ? isRight
        ? 'bottom-right'
        : 'bottom-left'
      : isRight
        ? 'top-right'
        : 'top-left';
    setPipCorner(nextCorner);
    setPipDragPos(null);
  };

  // Перетаскивание свёрнутой плавающей вкладки звонка по экрану
  const handleMinimizedPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture is unavailable
    }
    minimizedDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origLeft: rect.left,
      origTop: rect.top,
      moved: false,
    };
  };

  const handleMinimizedPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = minimizedDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 8) {
      drag.moved = true;
      setIsDraggingMinimized(true);
      triggerHaptic('light');
    }
    if (drag.moved) {
      const maxX = Math.max(MINIMIZED_MARGIN, window.innerWidth - MINIMIZED_WIDTH - MINIMIZED_MARGIN);
      const maxY = Math.max(MINIMIZED_MARGIN, window.innerHeight - MINIMIZED_HEIGHT - MINIMIZED_MARGIN);
      setMinimizedPos({
        x: Math.max(MINIMIZED_MARGIN, Math.min(maxX, drag.origLeft + dx)),
        y: Math.max(MINIMIZED_MARGIN, Math.min(maxY, drag.origTop + dy)),
      });
    }
  };

  const handleMinimizedPointerUp = (
    e: React.PointerEvent<HTMLDivElement>,
    cancelled = false
  ) => {
    const drag = minimizedDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    minimizedDragRef.current = null;
    setIsDraggingMinimized(false);

    if (!cancelled && !drag.moved) {
      triggerHaptic('light');
      setIsMinimized(false);
    }
  };

  const pipCornerStyle: React.CSSProperties = pipDragPos
    ? {
        width: `${PIP_WIDTH}px`,
        height: `${PIP_HEIGHT}px`,
        left: `${pipDragPos.x}px`,
        top: `${pipDragPos.y}px`,
        borderRadius: '16px',
        boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
        border: '1px solid rgba(255,255,255,0.2)',
      }
    : {
        width: `${PIP_WIDTH}px`,
        height: `${PIP_HEIGHT}px`,
        borderRadius: '16px',
        boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
        border: '1px solid rgba(255,255,255,0.2)',
        transition: 'top 220ms cubic-bezier(0.16, 1, 0.3, 1), bottom 220ms cubic-bezier(0.16, 1, 0.3, 1), left 220ms cubic-bezier(0.16, 1, 0.3, 1), right 220ms cubic-bezier(0.16, 1, 0.3, 1)',
        ...(pipCorner === 'top-left'
          ? {top: controlsHidden ? '20px' : '84px', left: `${PIP_MARGIN_X}px`}
          : pipCorner === 'top-right'
            ? {top: controlsHidden ? '20px' : '84px', right: `${PIP_MARGIN_X}px`}
            : pipCorner === 'bottom-left'
              ? {bottom: controlsHidden ? '24px' : '152px', left: `${PIP_MARGIN_X}px`}
              : {bottom: controlsHidden ? '24px' : '152px', right: `${PIP_MARGIN_X}px`}),
      };

  const mainIsScreen = showMainAsLocal
    ? isSharingScreen
    : call.remoteVideoSource === 'screen';
  const pipIsScreen = isSwapped
    ? call.remoteVideoSource === 'screen'
    : isSharingScreen;

  const mainVideoObjectFit = mainIsScreen ? 'object-contain' : 'object-cover';
  const pipVideoObjectFit = pipIsScreen ? 'object-contain' : 'object-cover';

  const mainVideoTransform = showMainAsLocal
    ? localMirrored
      ? 'scaleX(-1)'
      : 'none'
    : `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoomScale})`;

  const pipVideoMirrored = !isSwapped && localMirrored;

  const controlsHiddenClass =
    hasMainVideo && controlsHidden
      ? 'pointer-events-none opacity-0'
      : 'opacity-100';

  const excludeParticipantIds: string[] = [];
  if (call.peerId) excludeParticipantIds.push(call.peerId);
  const myIdForPicker = telegramService.getMyId();
  if (myIdForPicker) excludeParticipantIds.push(myIdForPicker);
  for (const p of call.conferenceParticipants ?? []) {
    if (p.peerId && !excludeParticipantIds.includes(p.peerId)) {
      excludeParticipantIds.push(p.peerId);
    }
  }

  const canAddParticipant =
    !isTerminal && (call.status === 'connected' || call.status === 'connecting');

  const overlayContent = (
    <>
      {call.isConference && !isMinimized && !isTerminal ? (
        <ConferenceCallView
          call={call}
          onMinimize={() => setIsMinimized(true)}
          onLeave={handleDiscardClick}
          onToggleMute={handleMuteClick}
          onToggleSpeaker={handleToggleSpeakerClick}
          onToggleCamera={handleToggleCameraClick}
          onOpenAddParticipant={() => setPickerOpen(true)}
          onSendMessage={(text) => callManager.sendConferenceMessage(text)}
        />
      ) : isMinimized ? (
        /* ==================== ПЛАВАЮЩЕЕ МИНИ-ОКНО (PiP) ==================== */
        <div
          role="button"
          tabIndex={0}
          aria-label="Развернуть окно звонка"
          onPointerDown={handleMinimizedPointerDown}
          onPointerMove={handleMinimizedPointerMove}
          onPointerUp={(e) => handleMinimizedPointerUp(e, false)}
          onPointerCancel={(e) => handleMinimizedPointerUp(e, true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setIsMinimized(false);
            }
          }}
          style={
            minimizedPos
              ? {left: `${minimizedPos.x}px`, top: `${minimizedPos.y}px`}
              : undefined
          }
          className={`fixed z-[9999] flex h-44 w-36 flex-col justify-between overflow-hidden rounded-2xl border bg-[#070b14]/95 touch-none select-none ${
            minimizedPos ? '' : 'top-14 right-3 safe-pt safe-pr'
          } ${
            isDraggingMinimized
              ? 'cursor-grabbing border-white/35 shadow-[0_24px_56px_rgba(0,0,0,0.85)]'
              : 'cursor-grab border-white/20 shadow-[0_18px_48px_rgba(0,0,0,0.75)] transition-transform active:scale-95'
          }`}
        >
          {hasMainVideo ? (
            <>
              {!mainVideoHasFrame && (
                <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(circle_at_50%_30%,#122b4a_0%,#060d18_85%)] pb-8">
                  <Avatar
                    id={call.peerId || 'call'}
                    title={call.peerName || 'Звонок'}
                    size="lg"
                    cacheOnly
                  />
                </div>
              )}
              <video
                ref={mainVideoRef}
                autoPlay
                playsInline
                controls={false}
                disablePictureInPicture
                disableRemotePlayback
                muted
                onLoadedMetadata={(e) => {
                  e.currentTarget.play().catch(() => {});
                }}
                onLoadedData={(e) => {
                  if (e.currentTarget.videoWidth > 0) setMainVideoHasFrame(true);
                }}
                onPlaying={(e) => {
                  if (e.currentTarget.videoWidth > 0) setMainVideoHasFrame(true);
                }}
                style={{
                  transform: showMainAsLocal && localMirrored ? 'scaleX(-1)' : 'none',
                }}
                className={`absolute inset-0 h-full w-full bg-black transition-opacity duration-200 ${mainVideoObjectFit} ${
                  mainVideoHasFrame ? 'opacity-100' : 'opacity-0'
                }`}
              />
            </>
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(circle_at_50%_30%,#122b4a_0%,#060d18_85%)] pb-8">
              <div className="relative">
                {isStatusPulsing && (
                  <span
                    aria-hidden="true"
                    className="absolute -inset-1.5 rounded-full border border-white/30"
                  />
                )}
                <Avatar
                  id={call.peerId || 'call'}
                  title={call.peerName || 'Звонок'}
                  size="lg"
                  cacheOnly
                />
              </div>
            </div>
          )}

          {/* Верхние иконки PiP */}
          <div className="relative z-10 flex items-center justify-between p-2">
            <div className="flex items-center gap-1">
              {isSharingScreen ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/90 px-2 py-0.5 text-[10px] font-medium text-white">
                  <MonitorUp className="h-3 w-3" />
                  Экран
                </span>
              ) : call.remoteMuted && !isTerminal ? (
                <span
                  title="Собеседник выключил микрофон"
                  aria-label="Собеседник выключил микрофон"
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-red-600/90 text-white"
                >
                  <MicOff className="h-3 w-3" />
                </span>
              ) : call.muted && !isTerminal ? (
                <span
                  title="Ваш микрофон выключен"
                  aria-label="Ваш микрофон выключен"
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-black/75 text-white"
                >
                  <MicOff className="h-3 w-3" />
                </span>
              ) : (
                <span />
              )}
            </div>

            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-white/90">
              <Maximize2 className="h-3.5 w-3.5" />
            </span>
          </div>

          {/* Нижняя подпись PiP */}
          <div className="relative z-10 bg-gradient-to-t from-black/85 via-black/55 to-transparent px-2.5 pt-5 pb-2 text-center">
            <div className="truncate text-xs font-medium text-white">
              {call.isConference ? 'Групповой звонок' : call.peerName || 'Звонок'}
            </div>
            <div className={`mt-0.5 truncate text-[11px] ${isPoorConnection ? 'text-amber-300' : statusTextColor}`}>
              {call.isConference
                ? `${(call.conferenceParticipants ?? []).filter((p) => !p.invited).length} уч.`
                : isPoorConnection
                  ? 'Плохое соединение'
                  : renderStatusContent()}
            </div>
          </div>
        </div>
      ) : (
        /* ==================== ПОЛНОЭКРАННОЕ ОКНО ЗВОНКА ==================== */
        <div className="fixed inset-0 z-[9999] flex h-screen w-screen flex-col justify-between overflow-hidden bg-[#060a14] safe-pt safe-pb safe-pl safe-pr">
          {/* Фоновый слой: видео собеседника / своя камера / размытый аватар */}
          {hasMainVideo ? (
            <div
              className="absolute inset-0 z-0 flex items-center justify-center overflow-hidden bg-[#070d18] touch-none"
              onClick={handleRemoteBackgroundClick}
              onTouchStart={handleRemoteTouchStart}
              onTouchMove={handleRemoteTouchMove}
              onTouchEnd={handleRemoteTouchEnd}
              onTouchCancel={handleRemoteTouchEnd}
            >
              {!mainVideoHasFrame && (
                <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#070d18]">
                  {bgAvatarUrl ? (
                    <img
                      src={bgAvatarUrl}
                      alt=""
                      aria-hidden="true"
                      className="h-full w-full scale-110 object-cover opacity-75"
                    />
                  ) : (
                    <div className="h-full w-full bg-[radial-gradient(circle_at_50%_28%,#1c3f63_0%,#0b1a2e_52%,#050911_100%)]" />
                  )}
                </div>
              )}
              <video
                ref={mainVideoRef}
                autoPlay
                playsInline
                controls={false}
                disablePictureInPicture
                disableRemotePlayback
                muted
                onLoadedMetadata={(e) => {
                  e.currentTarget.play().catch(() => {});
                }}
                onLoadedData={(e) => {
                  if (e.currentTarget.videoWidth > 0) setMainVideoHasFrame(true);
                }}
                onPlaying={(e) => {
                  if (e.currentTarget.videoWidth > 0) setMainVideoHasFrame(true);
                }}
                style={{transform: mainVideoTransform}}
                className={`h-full w-full transition-opacity duration-200 ${mainVideoObjectFit} ${
                  mainVideoHasFrame ? 'opacity-100' : 'opacity-0'
                }`}
              />
              <div
                className={`pointer-events-none absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/75 transition-opacity duration-200 ${controlsHiddenClass}`}
              />
            </div>
          ) : (
            <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-[#070d18]">
              {bgAvatarUrl ? (
                <img
                  src={bgAvatarUrl}
                  alt=""
                  aria-hidden="true"
                  className="h-full w-full scale-110 object-cover opacity-75"
                />
              ) : (
                <div className="h-full w-full bg-[radial-gradient(circle_at_50%_28%,#1c3f63_0%,#0b1a2e_52%,#050911_100%)]" />
              )}
              <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/35 to-black/75" />
            </div>
          )}

          {/* Плавающее мини-окно (PiP) своей камеры внутри звонка */}
          {showPipVideo && (
            <div
              onPointerDown={handlePipPointerDown}
              onPointerMove={handlePipPointerMove}
              onPointerUp={handlePipPointerUp}
              onPointerCancel={handlePipPointerUp}
              style={pipCornerStyle}
              className="fixed z-30 overflow-hidden bg-black touch-none select-none cursor-grab active:cursor-grabbing"
              aria-label="Перетащите или нажмите, чтобы поменять видео местами"
            >
              <video
                ref={pipVideoRef}
                autoPlay
                playsInline
                controls={false}
                disablePictureInPicture
                disableRemotePlayback
                muted
                onLoadedMetadata={(e) => {
                  e.currentTarget.play().catch(() => {});
                }}
                style={{transform: pipVideoMirrored ? 'scaleX(-1)' : 'none'}}
                className={`h-full w-full ${pipVideoObjectFit}`}
              />
            </div>
          )}

          {/* Верхняя панель: сворачивание в PiP + подпись поверх видео */}
          <div
            className={`relative z-20 flex items-center justify-between px-4 pt-4 transition-opacity duration-200 ${controlsHiddenClass}`}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                triggerHaptic('light');
                setIsMinimized(true);
              }}
              title="Свернуть звонок"
              aria-label="Свернуть звонок"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/15 bg-black/50 text-white transition-transform hover:bg-black/65 active:scale-95 cursor-pointer"
            >
              <ChevronDown className="h-6 w-6" />
            </button>

            {hasMainVideo ? (
              <div className="mx-3 min-w-0 flex-1 text-center">
                <div className="truncate font-display text-base font-semibold text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.75)]">
                  {call.peerName || 'Неизвестный'}
                </div>
                <div className={`mt-0.5 text-xs ${statusTextColor}`}>
                  {renderStatusContent()}
                  {showMainAsLocal && isSharingScreen && ' · Ваш экран'}
                  {!showMainAsLocal && call.remoteVideoSource === 'screen' && ' · Экран собеседника'}
                  {zoomScale > 1.05 && ` · ${zoomScale.toFixed(1)}×`}
                </div>
                {isPoorConnection && (
                  <div className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-black/65 px-2.5 py-0.5 text-[11px] font-medium text-amber-200">
                    <WifiOff className="h-3 w-3 shrink-0 text-amber-300" />
                    <span>Плохое соединение</span>
                  </div>
                )}
                {call.remoteMuted && !isTerminal && (
                  <div className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-red-400/30 bg-black/65 px-2.5 py-0.5 text-[11px] font-medium text-red-200">
                    <MicOff className="h-3 w-3 shrink-0 text-red-300" />
                    <span>Собеседник выключил микрофон</span>
                  </div>
                )}
              </div>
            ) : call.verificationEmojis && call.verificationEmojis.length === 4 && !isTerminal ? (
              <div
                title="Ключ шифрования — сравните эти 4 эмодзи с собеседником"
                className="mx-2 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/45 px-3 py-1.5 text-lg leading-none tracking-wide"
              >
                {call.verificationEmojis.map((emoji, idx) => (
                  <span key={`${idx}-${emoji}`} role="img" aria-label={`emoji-${idx + 1}`}>
                    {emoji}
                  </span>
                ))}
              </div>
            ) : (
              <div className="flex-1" />
            )}

            <div className="flex h-11 w-11 shrink-0 items-center justify-center">
              {typeof call.signalBars === 'number' && !isTerminal && (
                <div
                  title={`Качество связи: ${call.signalBars}/4`}
                  className="flex h-5 items-end gap-[2px]"
                  aria-label={`Сигнал ${call.signalBars} из 4`}
                >
                  {[1, 2, 3, 4].map((bar) => (
                    <span
                      key={bar}
                      className={`w-[3px] rounded-full transition-colors ${
                        bar <= (call.signalBars ?? 0)
                          ? (call.signalBars ?? 0) <= 1
                            ? 'bg-red-400'
                            : (call.signalBars ?? 0) === 2
                              ? 'bg-amber-400'
                              : 'bg-emerald-400'
                          : 'bg-white/25'
                      }`}
                      style={{height: `${bar * 4 + 3}px`}}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Центральный блок (аватар + имя + статус/таймер) */}
          {!hasMainVideo && (
            <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 text-center">
              <div className="relative mb-8 flex items-center justify-center">
                {isStatusPulsing && (
                  <span
                    aria-hidden="true"
                    className="absolute h-36 w-36 rounded-full border border-white/25 bg-white/[0.04]"
                  />
                )}
                <div className="relative scale-[1.55] rounded-full shadow-[0_16px_48px_rgba(0,0,0,0.6)] ring-2 ring-white/20">
                  <Avatar
                    id={call.peerId || 'call'}
                    title={call.peerName || 'Звонок'}
                    size="xl"
                    cacheOnly
                  />
                </div>
              </div>

              <h2 className="mt-2 max-w-xs truncate font-display text-3xl font-semibold tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.6)]">
                {call.peerName || 'Неизвестный'}
              </h2>

              <p
                className={`mt-2.5 text-base font-medium tracking-wide drop-shadow-[0_1px_8px_rgba(0,0,0,0.6)] ${statusTextColor}`}
              >
                {renderStatusContent()}
              </p>

              {isTerminal && !call.notLunaUser && call.error && call.error !== statusLabel && (
                <p className="mt-2 max-w-xs text-center text-xs leading-relaxed text-white/75">
                  {call.error}
                </p>
              )}

              {isPoorConnection && (
                <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-950/60 px-3.5 py-1.5 text-xs font-medium text-amber-200">
                  <WifiOff className="h-3.5 w-3.5 text-amber-300" />
                  <span>Плохое соединение</span>
                </div>
              )}

              {/* Плашка активной трансляции экрана */}
              {isSharingScreen && (
                <div className="mt-5 inline-flex items-center gap-2.5 rounded-full border border-emerald-400/35 bg-emerald-950/70 px-4 py-2 text-xs font-medium text-emerald-100">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  <span>Вы транслируете экран</span>
                  <button
                    type="button"
                    onClick={handleStopScreenShare}
                    className="ml-1 inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-white/25 active:scale-95 cursor-pointer"
                  >
                    <Square className="h-2.5 w-2.5 fill-current" />
                    Остановить
                  </button>
                </div>
              )}

              {call.remoteMuted && !isTerminal && (
                <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-red-400/30 bg-red-950/65 px-3.5 py-1.5 text-xs font-medium text-red-100">
                  <MicOff className="h-3.5 w-3.5 text-red-300" />
                  <span>Собеседник выключил микрофон</span>
                </div>
              )}

              {call.muted && !isTerminal && (
                <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/50 px-3.5 py-1.5 text-xs font-medium text-white/90">
                  <MicOff className="h-3.5 w-3.5 text-white/80" />
                  <span>Ваш микрофон выключен</span>
                </div>
              )}
            </div>
          )}

          {/* Плашка активной трансляции экрана поверх чужого видео */}
          {hasMainVideo && isSharingScreen && (
            <div
              className={`relative z-20 mx-auto mb-3 inline-flex items-center gap-2.5 rounded-full border border-emerald-400/35 bg-emerald-950/80 px-4 py-2 text-xs font-medium text-emerald-100 transition-opacity duration-200 ${controlsHiddenClass}`}
            >
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <span>Вы транслируете экран</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleStopScreenShare();
                }}
                className="ml-1 inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-white/25 active:scale-95 cursor-pointer"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
                Остановить
              </button>
            </div>
          )}

          {/* Нижняя зона: сообщение об ошибке / плашка Luna и кнопки управления */}
          <div
            className={`relative z-20 px-4 pb-10 pt-4 transition-opacity duration-200 ${controlsHiddenClass}`}
            onClick={(e) => e.stopPropagation()}
          >
            {call.notLunaUser ? (
              <div className="mx-auto flex max-w-sm flex-col items-center gap-4 rounded-3xl border border-white/15 bg-black/70 px-5 py-5 text-center shadow-2xl">
                <p className="text-sm leading-relaxed text-white/90">
                  {call.error ||
                    'Этот пользователь не использует клиент Luna. Звонки доступны только между пользователями Luna'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    if (onDismiss) {
                      onDismiss();
                    } else {
                      callManager.dismissCall();
                    }
                  }}
                  className="inline-flex h-11 min-w-[148px] items-center justify-center rounded-full border border-white/20 bg-white/15 px-6 text-sm font-medium text-white transition-colors hover:bg-white/25 active:scale-95 cursor-pointer"
                >
                  Закрыть
                </button>
              </div>
            ) : (
              <>
                {!isTerminal && call.error && call.error !== statusLabel && call.error !== 'Плохое соединение' && (
                  <div className="mx-auto mb-4 max-w-sm rounded-full border border-white/15 bg-black/65 px-4 py-2 text-center text-xs font-medium text-white/90 shadow-lg">
                    {call.error}
                  </div>
                )}

                {isTerminal && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        if (onDismiss) {
                          onDismiss();
                        } else {
                          callManager.dismissCall();
                        }
                      }}
                      className="inline-flex h-11 min-w-[148px] items-center justify-center rounded-full border border-white/20 bg-white/15 px-6 text-sm font-medium text-white transition-colors hover:bg-white/25 active:scale-95 cursor-pointer"
                    >
                      Закрыть
                    </button>
                  </div>
                )}
              </>
            )}

            {canAddParticipant && !call.isConference && (
              <div className="mb-4 flex justify-center">
                <button
                  type="button"
                  disabled={call.conferenceBusy}
                  onClick={() => {
                    triggerHaptic('light');
                    setPickerOpen(true);
                  }}
                  className="inline-flex h-10 items-center gap-2 rounded-full border border-white/[0.22] bg-white/[0.10] px-4 text-[13.5px] font-medium text-white backdrop-blur-2xl backdrop-saturate-[190%] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.36),0_8px_24px_rgba(0,0,0,0.35)] transition hover:bg-white/[0.16] active:scale-95 disabled:opacity-55 cursor-pointer"
                >
                  <UserPlus className="h-4 w-4 text-[#54aef7]" />
                  <span>{call.conferenceBusy ? 'Приглашение…' : 'Добавить участника'}</span>
                </button>
              </div>
            )}

            {!isTerminal && (
              <div className="mx-auto flex max-w-md items-start justify-around gap-2">
                {call.status === 'incoming' ? (
                  <>
                    <button
                      type="button"
                      onClick={handleAcceptClick}
                      aria-label="Ответить"
                      className="flex flex-col items-center gap-2.5 cursor-pointer"
                    >
                      <span className="flex h-16 w-16 items-center justify-center rounded-full border border-emerald-300/45 bg-emerald-600/85 text-emerald-50 shadow-[0_12px_32px_rgba(16,185,129,0.35),inset_0_1px_1px_rgba(255,255,255,0.35)] transition-transform hover:bg-emerald-500/90 active:scale-95">
                        <Phone className="h-7 w-7" />
                      </span>
                      <span className="text-xs font-medium text-white/90">
                        Ответить
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDiscardClick}
                      aria-label="Сбросить"
                      className="flex flex-col items-center gap-2.5 cursor-pointer"
                    >
                      <span className="flex h-16 w-16 items-center justify-center rounded-full border border-red-300/45 bg-red-600/85 text-red-50 shadow-[0_12px_32px_rgba(239,68,68,0.35),inset_0_1px_1px_rgba(255,255,255,0.35)] transition-transform hover:bg-red-500/90 active:scale-95">
                        <PhoneOff className="h-7 w-7" />
                      </span>
                      <span className="text-xs font-medium text-white/90">
                        Сбросить
                      </span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleMuteClick}
                      title={
                        call.muted ? 'Включить микрофон' : 'Выключить микрофон'
                      }
                      aria-label={
                        call.muted ? 'Включить микрофон' : 'Выключить микрофон'
                      }
                      className="flex min-w-[58px] flex-col items-center gap-2 cursor-pointer"
                    >
                      <span
                        className={`flex h-14 w-14 items-center justify-center rounded-full border transition-transform active:scale-95 ${
                          call.muted
                            ? 'border-white/40 bg-white text-[#070b14] shadow-[0_10px_28px_rgba(255,255,255,0.2)]'
                            : 'border-white/20 bg-white/15 text-white hover:bg-white/25'
                        }`}
                      >
                        {call.muted ? (
                          <MicOff className="h-6 w-6" />
                        ) : (
                          <Mic className="h-6 w-6" />
                        )}
                      </span>
                      <span className="text-[11px] font-medium text-white/90">
                        Микрофон
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleSpeakerClick}
                      title={
                        call.speakerOn ? 'Переключить на разговорный' : 'Включить громкую связь'
                      }
                      aria-label={
                        call.speakerOn ? 'Переключить на разговорный' : 'Включить громкую связь'
                      }
                      className="flex min-w-[58px] flex-col items-center gap-2 cursor-pointer"
                    >
                      <span
                        className={`flex h-14 w-14 items-center justify-center rounded-full border transition-transform active:scale-95 ${
                          call.speakerOn
                            ? 'border-white/40 bg-white text-[#070b14] shadow-[0_10px_28px_rgba(255,255,255,0.2)]'
                            : 'border-white/20 bg-white/15 text-white hover:bg-white/25'
                        }`}
                      >
                        {call.speakerOn ? (
                          <Volume2 className="h-6 w-6" />
                        ) : (
                          <VolumeX className="h-6 w-6" />
                        )}
                      </span>
                      <span className="text-[11px] font-medium text-white/90">
                        Динамик
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={
                        call.cameraBusy ||
                        (call.status !== 'connected' && call.status !== 'connecting')
                      }
                      onClick={handleToggleCameraClick}
                      title={
                        isLocalCameraOn
                          ? 'Выключить камеру'
                          : 'Включить камеру'
                      }
                      aria-label={
                        isLocalCameraOn
                          ? 'Выключить камеру'
                          : 'Включить камеру'
                      }
                      className="flex min-w-[58px] flex-col items-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      <span
                        className={`flex h-14 w-14 items-center justify-center rounded-full border transition-transform active:scale-95 ${
                          isLocalCameraOn
                            ? 'border-white/40 bg-white text-[#070b14] shadow-[0_10px_28px_rgba(255,255,255,0.2)]'
                            : 'border-white/20 bg-white/15 text-white hover:bg-white/25'
                        }`}
                      >
                        {isLocalCameraOn ? (
                          <Video className="h-6 w-6" />
                        ) : (
                          <VideoOff className="h-6 w-6" />
                        )}
                      </span>
                      <span className="text-[11px] font-medium text-white/90">
                        Камера
                      </span>
                    </button>

                    {isLocalCameraOn && (
                      <button
                        type="button"
                        disabled={call.cameraBusy}
                        onClick={handleSwitchCameraClick}
                        title="Перевернуть камеру"
                        aria-label="Перевернуть камеру"
                        className="flex min-w-[58px] flex-col items-center gap-2 disabled:opacity-50 cursor-pointer"
                      >
                        <span className="flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-white/15 text-white transition-transform hover:bg-white/25 active:scale-95">
                          <SwitchCamera className="h-6 w-6" />
                        </span>
                        <span className="text-[11px] font-medium text-white/90">
                          Поворот
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={
                        call.cameraBusy ||
                        (call.status !== 'connected' && call.status !== 'connecting')
                      }
                      onClick={handleToggleScreenShare}
                      title={
                        isSharingScreen
                          ? 'Остановить трансляцию экрана'
                          : 'Поделиться экраном'
                      }
                      aria-label={
                        isSharingScreen
                          ? 'Остановить трансляцию экрана'
                          : 'Поделиться экраном'
                      }
                      className="flex min-w-[58px] flex-col items-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      <span
                        className={`flex h-14 w-14 items-center justify-center rounded-full border transition-transform active:scale-95 ${
                          isSharingScreen
                            ? 'border-emerald-300/60 bg-emerald-600 text-white shadow-[0_10px_28px_rgba(16,185,129,0.45)]'
                            : 'border-white/20 bg-white/15 text-white hover:bg-white/25'
                        }`}
                      >
                        {isSharingScreen ? (
                          <MonitorOff className="h-6 w-6" />
                        ) : (
                          <MonitorUp className="h-6 w-6" />
                        )}
                      </span>
                      <span className="text-[11px] font-medium text-white/90">
                        Экран
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDiscardClick}
                      title="Завершить вызов"
                      aria-label="Завершить вызов"
                      className="flex min-w-[58px] flex-col items-center gap-2 cursor-pointer"
                    >
                      <span className="flex h-14 w-14 items-center justify-center rounded-full border border-red-300/45 bg-red-600/85 text-red-50 shadow-[0_12px_32px_rgba(239,68,68,0.35),inset_0_1px_1px_rgba(255,255,255,0.35)] transition-transform hover:bg-red-500/90 active:scale-95">
                        <PhoneOff className="h-6 w-6" />
                      </span>
                      <span className="text-[11px] font-medium text-white/90">
                        Завершить
                      </span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <CallParticipantPickerModal
        open={pickerOpen && !isTerminal}
        excludeIds={excludeParticipantIds}
        title="Добавить участника"
        onClose={() => setPickerOpen(false)}
        onSelect={(user) => callManager.upgradeToConferenceAndInvite(user.id, user.name)}
      />
    </>
  );

  return ReactDOM.createPortal(overlayContent, document.body);
};

export const CallOverlayHost: React.FC = () => {
  const [callState, setCallState] = useState<CallState>(() => callManager.getState());

  useEffect(() => {
    return callManager.subscribe(setCallState);
  }, []);

  if (callState.status === 'idle') return null;

  return (
    <CallOverlay
      call={callState}
      onAccept={() => callManager.acceptIncomingCall()}
      onDiscard={() => callManager.discardCall()}
      onToggleMute={() => callManager.toggleMute()}
      onToggleCamera={() => {
        void callManager.toggleCamera();
      }}
      onSwitchCamera={() => {
        void callManager.switchCamera();
      }}
      onSetVideoSource={(source) => {
        void callManager.setVideoSource(source);
      }}
      onToggleSpeaker={(audioEl) => {
        void callManager.toggleSpeaker(audioEl);
      }}
      onDismiss={() => callManager.dismissCall()}
    />
  );
};
