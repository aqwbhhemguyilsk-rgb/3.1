import React, {useCallback, useEffect, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  Camera,
  Loader2,
  Pause,
  Play,
  RefreshCcw,
  RotateCw,
  Send,
  Settings,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {triggerHaptic} from '../utils/native';
import {audioPlayer} from '../services/audioPlayer';
import {
  classifyMediaError,
  ensureMediaPermissions,
  getBrowserPermissionHint,
  openAppPermissionSettings,
} from '../utils/permissions';
import {
  getVideoTrackDeviceId,
  openVideoTrackForFacing,
  stopTracksAndWait,
  type CameraFacing,
} from '../utils/camera';
import {
  createVoiceModProcessor,
  isVoiceModActiveFor,
  type VoiceModProcessor,
} from '../services/voiceModService';

interface RoundVideoRecorderProps {
  open: boolean;
  holdReleaseNonce?: number;
  onClose: () => void;
  onSend: (file: File, duration: number, thumbFile?: File) => void;
  onNotify?: (msg: string) => void;
}

const MAX_DURATION_SEC = 60;
const CANVAS_SIZE = 384;
const FRAME_SIZE = 276;
const RING_STROKE = 2.5;
const RING_RADIUS = FRAME_SIZE / 2 - RING_STROKE / 2 - 0.5;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1',
    'video/mp4;codecs=h264',
    'video/mp4',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm',
  ];
  for (const type of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(type)) return type;
    } catch {
      // continue
    }
  }
  return '';
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

async function waitForVideoReady(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
    return;
  }
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('loadedmetadata', finish);
      video.removeEventListener('canplay', finish);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, 1200);
    video.addEventListener('loadedmetadata', finish);
    video.addEventListener('canplay', finish);
  });
}

async function openInitialMediaStream(
  facingMode: CameraFacing
): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: {ideal: facingMode},
        width: {ideal: 480},
        height: {ideal: 480},
        aspectRatio: {ideal: 1},
      },
      audio: true,
    });
  } catch (err: unknown) {
    const name = err instanceof Error ? err.name : '';
    if (
      name === 'OverconstrainedError' ||
      name === 'NotFoundError' ||
      name === 'NotReadableError' ||
      name === 'TypeError'
    ) {
      try {
        return await navigator.mediaDevices.getUserMedia({
          video: {facingMode},
          audio: true,
        });
      } catch {
        // Fallback for desktop webcams / WebViews without facingMode support
        return await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
      }
    }
    throw err;
  }
}

export const RoundVideoRecorder: React.FC<RoundVideoRecorderProps> = ({
  open,
  holdReleaseNonce = 0,
  onClose,
  onSend,
  onNotify,
}) => {
  const [facingMode, setFacingMode] = useState<CameraFacing>('user');
  const [switchingCamera, setSwitchingCamera] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [starting, setStarting] = useState(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [settingsHint, setSettingsHint] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recording, setRecording] = useState(false);
  const [preview, setPreview] = useState<{
    file: File;
    url: string;
    duration: number;
    thumb?: File;
  } | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(true);
  const [previewProgress, setPreviewProgress] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoStreamRef = useRef<MediaStream | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const voiceModProcRef = useRef<VoiceModProcessor | null>(null);
  const canvasStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const thumbFileRef = useRef<File | undefined>(undefined);
  const isCancelledRef = useRef<boolean>(false);
  const sentRef = useRef<boolean>(false);
  const sessionActiveRef = useRef<boolean>(false);
  const facingModeRef = useRef<CameraFacing>('user');
  const switchingCameraRef = useRef<boolean>(false);
  const pauseCanvasDrawRef = useRef<boolean>(false);
  const openedAtRef = useRef<number>(0);
  const lastReleaseNonceRef = useRef<number>(holdReleaseNonce);
  const onSendRef = useRef(onSend);
  const onCloseRef = useRef(onClose);
  const onNotifyRef = useRef(onNotify);

  useEffect(() => {
    onSendRef.current = onSend;
  }, [onSend]);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    onNotifyRef.current = onNotify;
  }, [onNotify]);

  const stopStreamTracks = useCallback(() => {
    const stopOne = (ref: React.MutableRefObject<MediaStream | null>) => {
      if (!ref.current) return;
      ref.current.getTracks().forEach((track) => {
        try {
          track.onended = null;
          track.stop();
        } catch {
          // ignore
        }
      });
      ref.current = null;
    };
    if (voiceModProcRef.current) {
      try {
        voiceModProcRef.current.dispose();
      } catch {
        // ignore
      }
      voiceModProcRef.current = null;
    }
    stopOne(canvasStreamRef);
    stopOne(videoStreamRef);
    stopOne(audioStreamRef);
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const stopResources = useCallback(
    (cancelRecording = false) => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      const recorder = recorderRef.current;
      recorderRef.current = null;
      if (recorder) {
        if (cancelRecording) {
          recorder.ondataavailable = null;
          recorder.onstop = null;
          chunksRef.current = [];
        }
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            // ignore
          }
        }
      } else if (cancelRecording) {
        chunksRef.current = [];
      }
      stopStreamTracks();
      setRecording(false);
    },
    [stopStreamTracks]
  );

  const revokePreviewUrl = useCallback(() => {
    if (previewUrlRef.current) {
      try {
        URL.revokeObjectURL(previewUrlRef.current);
      } catch {
        // ignore
      }
      previewUrlRef.current = null;
    }
  }, []);

  const handleCancel = useCallback(() => {
    isCancelledRef.current = true;
    sentRef.current = false;
    chunksRef.current = [];
    triggerHaptic('light');
    stopResources(true);
    revokePreviewUrl();
    setPreview(null);
    setPreviewPlaying(true);
    setPreviewProgress(0);
    onCloseRef.current();
  }, [stopResources, revokePreviewUrl]);

  const handleStopForPreview = useCallback(() => {
    if (sentRef.current || isCancelledRef.current) return;
    isCancelledRef.current = false;
    sentRef.current = true;
    triggerHaptic('medium');
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch (err) {
        console.error('[RoundVideoRecorder] Failed to stop MediaRecorder:', err);
        stopResources(true);
        onNotifyRef.current?.('Ошибка остановки записи кружочка');
        onCloseRef.current();
      }
    } else {
      stopResources(true);
      onNotifyRef.current?.('Запись ещё не началась');
      onCloseRef.current();
    }
  }, [stopResources]);

  const handleConfirmSendPreview = useCallback(() => {
    if (!preview) return;
    triggerHaptic('medium');
    const {file, duration, thumb} = preview;
    revokePreviewUrl();
    setPreview(null);
    setPreviewPlaying(true);
    setPreviewProgress(0);
    onSendRef.current(file, duration, thumb);
    onCloseRef.current();
  }, [preview, revokePreviewUrl]);

  const handleTogglePreviewPlay = useCallback(() => {
    const vid = previewVideoRef.current;
    if (!vid) return;
    triggerHaptic('light');
    if (vid.paused) {
      void vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  }, []);

  // If the user held the round-video button and released after recording started, stop to preview
  useEffect(() => {
    if (!open || holdReleaseNonce === lastReleaseNonceRef.current) return;
    lastReleaseNonceRef.current = holdReleaseNonce;
    const elapsedMs = startTimeRef.current > 0 ? Date.now() - startTimeRef.current : 0;
    if (
      recording &&
      elapsedMs >= 400 &&
      recorderRef.current &&
      recorderRef.current.state !== 'inactive'
    ) {
      handleStopForPreview();
    }
  }, [open, holdReleaseNonce, recording, handleStopForPreview]);

  const handleSwitchCamera = useCallback(async () => {
    if (
      !sessionActiveRef.current ||
      isCancelledRef.current ||
      sentRef.current ||
      switchingCameraRef.current ||
      !videoRef.current
    ) {
      return;
    }
    triggerHaptic('light');

    const prevFacing = facingModeRef.current;
    const targetFacing: CameraFacing = prevFacing === 'user' ? 'environment' : 'user';
    const oldVideoStream = videoStreamRef.current;
    const oldVideoTracks = oldVideoStream ? [...oldVideoStream.getVideoTracks()] : [];
    const prevDeviceId = getVideoTrackDeviceId(oldVideoTracks[0]);

    switchingCameraRef.current = true;
    pauseCanvasDrawRef.current = true;
    setSwitchingCamera(true);

    try {
      // Release old camera hardware BEFORE opening the other camera (required on Android Camera2/WebView)
      videoStreamRef.current = null;
      await stopTracksAndWait(oldVideoTracks, 140);

      if (!sessionActiveRef.current || isCancelledRef.current || sentRef.current) {
        return;
      }

      let opened;
      try {
        opened = await openVideoTrackForFacing({
          facingMode: targetFacing,
          width: 480,
          height: 480,
          aspectRatio: 1,
          excludeDeviceId: prevDeviceId,
        });
      } catch (switchErr) {
        console.warn('[RoundVideoRecorder] Failed to switch camera, restoring previous:', switchErr);
        onNotifyRef.current?.('Не удалось переключить камеру');
        // Attempt to restore previous camera so the recording isn't stuck frozen
        opened = await openVideoTrackForFacing({
          facingMode: prevFacing,
          width: 480,
          height: 480,
          aspectRatio: 1,
        });
      }

      if (!sessionActiveRef.current || isCancelledRef.current || sentRef.current) {
        opened.stream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // ignore
          }
        });
        return;
      }

      const video = videoRef.current;
      if (!video) {
        opened.stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const newVideoStream = new MediaStream([opened.track]);
      videoStreamRef.current = newVideoStream;
      video.srcObject = newVideoStream;
      video.muted = true;
      await video.play().catch(() => {});
      await waitForVideoReady(video);

      if (!sessionActiveRef.current || isCancelledRef.current || sentRef.current) {
        if (videoStreamRef.current === newVideoStream) {
          videoStreamRef.current = null;
        }
        opened.track.stop();
        return;
      }

      facingModeRef.current = opened.resolvedFacing;
      setFacingMode(opened.resolvedFacing);
    } catch (err) {
      console.warn('[RoundVideoRecorder] Camera restore failed:', err);
      onNotifyRef.current?.('Не удалось переключить камеру');
    } finally {
      pauseCanvasDrawRef.current = false;
      switchingCameraRef.current = false;
      setSwitchingCamera(false);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      sessionActiveRef.current = false;
      switchingCameraRef.current = false;
      pauseCanvasDrawRef.current = false;
      setSwitchingCamera(false);
      stopResources(!sentRef.current);
      revokePreviewUrl();
      setPreview(null);
      setPreviewPlaying(true);
      setPreviewProgress(0);
      setElapsedSec(0);
      setCameraError(null);
      setStarting(true);
      sentRef.current = false;
      startTimeRef.current = 0;
      thumbFileRef.current = undefined;
      return;
    }

    let cancelled = false;
    sessionActiveRef.current = true;
    switchingCameraRef.current = false;
    pauseCanvasDrawRef.current = false;
    openedAtRef.current = Date.now();
    isCancelledRef.current = false;
    sentRef.current = false;
    chunksRef.current = [];
    thumbFileRef.current = undefined;
    startTimeRef.current = 0;
    revokePreviewUrl();
    setPreview(null);
    setPreviewPlaying(true);
    setPreviewProgress(0);
    const initialFacing = facingModeRef.current;
    setSwitchingCamera(false);
    setElapsedSec(0);
    setCameraError(null);
    setPermissionDenied(false);
    setSettingsHint(null);
    setStarting(true);

    const startCameraAndRecord = async () => {
      if (typeof window !== 'undefined' && !window.isSecureContext) {
        if (!cancelled) {
          setCameraError(classifyMediaError(null, 'both').message);
          setPermissionDenied(true);
          setStarting(false);
        }
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        if (!cancelled) {
          setCameraError('Камера недоступна в этом браузере или устройстве');
          setPermissionDenied(false);
          setStarting(false);
        }
        return;
      }

      try {
        // Trigger native Android runtime permission dialog (no-op on regular web so getUserMedia opens browser prompt)
        audioPlayer.pause();
        const permOutcome = await ensureMediaPermissions({video: true, audio: true});
        if (cancelled) return;
        if (permOutcome === 'denied' || permOutcome === 'permanently_denied') {
          setPermissionDenied(true);
          setCameraError(
            permOutcome === 'permanently_denied'
              ? 'Доступ к камере и микрофону заблокирован в настройках приложения.'
              : 'Нет доступа к камере и микрофону. Разрешите доступ, чтобы записать кружочек.'
          );
          setStarting(false);
          return;
        }

        // Always stop any previous stream tracks before acquiring the initial camera
        stopStreamTracks();

        const initialStream = await openInitialMediaStream(initialFacing);

        if (cancelled) {
          for (const t of initialStream.getTracks()) t.stop();
          return;
        }

        const initialVideoTracks = initialStream.getVideoTracks();
        const initialAudioTracks = initialStream.getAudioTracks();
        const initialVideoStream = new MediaStream(initialVideoTracks);
        const initialAudioStream = new MediaStream(initialAudioTracks);
        videoStreamRef.current = initialVideoStream;
        audioStreamRef.current = initialAudioStream;

        const actualFacing = initialVideoTracks[0]?.getSettings?.().facingMode;
        if (actualFacing === 'user' || actualFacing === 'environment') {
          facingModeRef.current = actualFacing;
          setFacingMode(actualFacing);
        }

        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas) {
          stopStreamTracks();
          return;
        }

        video.srcObject = initialVideoStream;
        video.muted = true;
        await video.play().catch(() => {});
        await waitForVideoReady(video);

        if (cancelled) {
          stopStreamTracks();
          return;
        }

        canvas.width = CANVAS_SIZE;
        canvas.height = CANVAS_SIZE;
        const ctx = canvas.getContext('2d');

        const drawFrame = () => {
          if (cancelled || !ctx || !video) return;
          if (!pauseCanvasDrawRef.current) {
            const vw = video.videoWidth;
            const vh = video.videoHeight;
            if (video.readyState >= 2 && vw > 0 && vh > 0) {
              const side = Math.min(vw, vh);
              const sx = (vw - side) / 2;
              const sy = (vh - side) / 2;

              ctx.save();
              if (facingModeRef.current === 'user') {
                ctx.translate(CANVAS_SIZE, 0);
                ctx.scale(-1, 1);
              }
              ctx.drawImage(video, sx, sy, side, side, 0, 0, CANVAS_SIZE, CANVAS_SIZE);
              ctx.restore();
            }
          }

          rafRef.current = requestAnimationFrame(drawFrame);
        };
        drawFrame();

        // Capture a clean 1:1 JPEG thumbnail for Telegram
        window.setTimeout(() => {
          if (cancelled || !canvasRef.current) return;
          try {
            canvasRef.current.toBlob(
              (blob) => {
                if (blob && blob.size > 0 && !thumbFileRef.current) {
                  thumbFileRef.current = new File([blob], 'thumb.jpg', {
                    type: 'image/jpeg',
                  });
                }
              },
              'image/jpeg',
              0.82
            );
          } catch {
            // ignore
          }
        }, 220);

        if (typeof canvas.captureStream !== 'function') {
          throw new Error('Запись кружочков не поддерживается на этом устройстве');
        }
        const canvasStream = canvas.captureStream(30);
        canvasStreamRef.current = canvasStream;

        // Apply Signalsmith Stretch Voice Mod to round video message audio when enabled
        let recordAudioStream = initialAudioStream;
        if (isVoiceModActiveFor('round') && initialAudioTracks.length > 0) {
          try {
            const proc = createVoiceModProcessor(initialAudioStream, 'round');
            voiceModProcRef.current = proc;
            await Promise.race([
              proc.ready,
              new Promise<void>((resolve) => window.setTimeout(resolve, 650)),
            ]);
            if (cancelled) {
              proc.dispose();
              voiceModProcRef.current = null;
              stopStreamTracks();
              return;
            }
            if (proc.stream.getAudioTracks().length > 0) {
              recordAudioStream = proc.stream;
            }
          } catch {
            recordAudioStream = initialAudioStream;
          }
        }

        const combinedTracks = [
          ...canvasStream.getVideoTracks(),
          ...recordAudioStream.getAudioTracks(),
        ];
        const combinedStream = new MediaStream(combinedTracks);

        const mimeType = pickSupportedMimeType();
        let recorder: MediaRecorder;
        if (mimeType) {
          try {
            recorder = new MediaRecorder(combinedStream, {
              mimeType,
              videoBitsPerSecond: 900_000,
              audioBitsPerSecond: 64_000,
            });
          } catch {
            try {
              recorder = new MediaRecorder(combinedStream, {mimeType});
            } catch {
              recorder = new MediaRecorder(combinedStream);
            }
          }
        } else {
          recorder = new MediaRecorder(combinedStream);
        }

        chunksRef.current = [];
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = () => {
          const duration = Math.max(
            1,
            Math.round((Date.now() - startTimeRef.current) / 1000)
          );
          const rawMime = (recorder.mimeType || mimeType || 'video/mp4').toLowerCase();
          const isWebm = rawMime.includes('webm');
          const cleanMime = isWebm ? 'video/webm' : 'video/mp4';
          const ext = isWebm ? 'webm' : 'mp4';
          const recordedChunks = chunksRef.current;
          chunksRef.current = [];
          const thumb = thumbFileRef.current;
          const wasCancelled = isCancelledRef.current || cancelled;

          recorderRef.current = null;
          sessionActiveRef.current = false;
          switchingCameraRef.current = false;
          pauseCanvasDrawRef.current = false;
          stopStreamTracks();
          if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
          }
          if (timerRef.current !== null) {
            window.clearInterval(timerRef.current);
            timerRef.current = null;
          }
          setRecording(false);

          if (wasCancelled) {
            return;
          }

          const blob = new Blob(recordedChunks, {type: cleanMime});
          if (blob.size > 0) {
            const file = new File([blob], `video_note_${Date.now()}.${ext}`, {
              type: cleanMime,
            });
            revokePreviewUrl();
            const url = URL.createObjectURL(blob);
            previewUrlRef.current = url;
            setElapsedSec(duration);
            setPreviewPlaying(true);
            setPreviewProgress(0);
            setPreview({file, url, duration, thumb});
          } else {
            onNotifyRef.current?.('Запись получилась слишком короткой');
            onCloseRef.current();
          }
        };

        recorderRef.current = recorder;
        startTimeRef.current = Date.now();
        recorder.start(250);
        setRecording(true);
        setStarting(false);

        timerRef.current = window.setInterval(() => {
          const sec = (Date.now() - startTimeRef.current) / 1000;
          if (sec >= MAX_DURATION_SEC) {
            setElapsedSec(MAX_DURATION_SEC);
            handleStopForPreview();
          } else {
            setElapsedSec(sec);
          }
        }, 100);
      } catch (err: unknown) {
        if (cancelled) return;
        const classified = classifyMediaError(err, 'both');
        setPermissionDenied(
          classified.kind === 'denied' ||
            classified.kind === 'permanently_denied' ||
            classified.kind === 'insecure'
        );
        setCameraError(classified.message);
        setStarting(false);
      }
    };

    void startCameraAndRecord();

    return () => {
      cancelled = true;
      sessionActiveRef.current = false;
      if (!sentRef.current) {
        isCancelledRef.current = true;
        stopResources(true);
      }
    };
  }, [open, retryKey, stopResources, stopStreamTracks, handleStopForPreview, revokePreviewUrl]);

  // Auto-retry launching camera immediately when user returns from Android App Settings or browser tab
  useEffect(() => {
    if (!open || !cameraError) return;
    const retry = () => {
      if (document.visibilityState === 'visible') {
        setRetryKey((k) => k + 1);
      }
    };
    window.addEventListener('luna-permissions-resume', retry);
    document.addEventListener('visibilitychange', retry);
    return () => {
      window.removeEventListener('luna-permissions-resume', retry);
      document.removeEventListener('visibilitychange', retry);
    };
  }, [open, cameraError]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, handleCancel]);

  if (!open) return null;

  const isPreview = Boolean(preview);
  const progress = isPreview
    ? Math.max(0, Math.min(1, previewProgress))
    : Math.min(1, elapsedSec / MAX_DURATION_SEC);
  const dashOffset = RING_CIRCUMFERENCE * (1 - progress);

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[9998] flex flex-col items-center justify-center bg-black/72 p-5 backdrop-blur-lg animate-backdrop-in safe-pt safe-pb"
      onClick={() => {
        if (Date.now() - openedAtRef.current < 350) return;
        handleCancel();
      }}
    >
      <div
        className="flex flex-col items-center justify-center gap-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top timer badge in Dark Glassmorphism */}
        <div
          className="inline-flex items-center gap-2 rounded-full border border-[rgba(255,255,255,0.15)] bg-[rgba(15,20,30,0.55)] px-4 py-1.5 backdrop-blur-[12px] shadow-[0_8px_24px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.12)]"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              isPreview
                ? 'bg-[#7DD3FC]/90'
                : recording
                  ? 'bg-rose-400/90 animate-pulse'
                  : 'bg-white/35'
            }`}
          />
          {isPreview ? (
            <>
              <span className="text-[12.5px] font-medium text-white/85">Предпросмотр</span>
              <span className="font-mono-num text-[13px] font-medium text-white/95">
                {formatTimer(preview!.duration)}
              </span>
            </>
          ) : (
            <>
              <span className="font-mono-num text-[14px] font-medium text-white/95">
                {formatTimer(elapsedSec)}
              </span>
              <span className="font-mono-num text-[12px] text-white/50">
                / 1:00
              </span>
            </>
          )}
        </div>

        {/* Circular 1:1 camera preview framed in floating Dark Glassmorphism bezel + muted icy progress arc */}
        <div
          className="relative flex items-center justify-center rounded-full border border-[rgba(255,255,255,0.15)] bg-[rgba(15,20,30,0.55)] p-[8px] backdrop-blur-[12px] shadow-[0_18px_44px_rgba(0,0,0,0.62),0_4px_14px_rgba(0,0,0,0.38),inset_0_1px_0_rgba(255,255,255,0.16)]"
          style={{width: FRAME_SIZE, height: FRAME_SIZE}}
        >
          {/* Thin translucent muted-icy progress arc overlaid directly on the dark glass frame */}
          <svg
            width={FRAME_SIZE}
            height={FRAME_SIZE}
            viewBox={`0 0 ${FRAME_SIZE} ${FRAME_SIZE}`}
            className="pointer-events-none absolute inset-0 -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx={FRAME_SIZE / 2}
              cy={FRAME_SIZE / 2}
              r={RING_RADIUS}
              fill="none"
              stroke="rgba(255, 255, 255, 0.12)"
              strokeWidth={RING_STROKE}
            />
            <circle
              cx={FRAME_SIZE / 2}
              cy={FRAME_SIZE / 2}
              r={RING_RADIUS}
              fill="none"
              stroke={isPreview ? 'rgba(125, 211, 252, 0.85)' : 'rgba(218, 228, 240, 0.72)'}
              strokeWidth={RING_STROKE}
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              className="transition-[stroke-dashoffset] duration-100 ease-linear"
            />
          </svg>

          <div className="relative h-full w-full aspect-square overflow-hidden rounded-full bg-black/90 border border-white/[0.08]">
            {isPreview && preview ? (
              <>
                <video
                  ref={previewVideoRef}
                  src={preview.url}
                  playsInline
                  autoPlay
                  loop
                  onPlay={() => setPreviewPlaying(true)}
                  onPause={() => setPreviewPlaying(false)}
                  onTimeUpdate={(e) => {
                    const el = e.currentTarget;
                    const dur =
                      Number.isFinite(el.duration) && el.duration > 0
                        ? el.duration
                        : preview.duration;
                    if (dur > 0) {
                      setPreviewProgress(Math.min(1, el.currentTime / dur));
                    }
                  }}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={handleTogglePreviewPlay}
                  aria-label={previewPlaying ? 'Пауза' : 'Воспроизвести'}
                  className={`absolute inset-0 flex items-center justify-center transition-colors cursor-pointer ${
                    previewPlaying ? 'bg-transparent hover:bg-black/15' : 'bg-black/30'
                  }`}
                >
                  {!previewPlaying && (
                    <span className="flex h-14 w-14 items-center justify-center rounded-full border border-white/25 bg-[rgba(15,20,30,0.65)] text-white shadow-lg backdrop-blur-md">
                      <Play className="h-6 w-6 fill-current translate-x-[1.5px]" />
                    </span>
                  )}
                </button>
              </>
            ) : (
              <>
                {/* Live hidden decoder element kept mounted for canvas.drawImage across camera switches */}
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="pointer-events-none absolute left-0 top-0 h-px w-px opacity-0"
                  aria-hidden="true"
                />
                {/* Composited 1:1 preview matching the exact recorded stream (freezes cleanly on last frame during camera switch) */}
                <canvas
                  ref={canvasRef}
                  className="h-full w-full object-cover"
                />

                {starting && !cameraError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[rgba(10,14,22,0.72)] text-white/80 backdrop-blur-sm">
                    <Loader2 className="h-6 w-6 animate-spin text-white/75" />
                    <span className="text-xs text-white/70">Запуск камеры…</span>
                  </div>
                )}

                {cameraError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[rgba(10,14,22,0.9)] px-5 text-center backdrop-blur-sm">
                    <Camera className="h-6 w-6 text-white/65 shrink-0" />
                    <p className="text-[11.5px] leading-snug text-white/85">{cameraError}</p>
                    {settingsHint && (
                      <p className="text-[10px] leading-snug text-white/60">{settingsHint}</p>
                    )}
                    <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setSettingsHint(null);
                          setRetryKey((k) => k + 1);
                        }}
                        className="inline-flex items-center gap-1 rounded-full border border-[rgba(255,255,255,0.2)] bg-[rgba(255,255,255,0.12)] px-3 py-1.5 text-[11px] font-medium text-white/95 backdrop-blur-md transition-colors hover:bg-[rgba(255,255,255,0.18)] active:scale-95 cursor-pointer"
                      >
                        <RotateCw className="h-3 w-3" />
                        <span>Повторить</span>
                      </button>
                      {permissionDenied && (
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            const openedNative = openAppPermissionSettings();
                            if (!openedNative) {
                              setSettingsHint(getBrowserPermissionHint('both'));
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-[rgba(255,255,255,0.15)] bg-[rgba(15,20,30,0.72)] px-3 py-1.5 text-[11px] font-medium text-white/85 backdrop-blur-md transition-colors hover:bg-[rgba(255,255,255,0.12)] active:scale-95 cursor-pointer"
                        >
                          <Settings className="h-3 w-3" />
                          <span>Открыть настройки</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Bottom controls in matching Dark Glassmorphism */}
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={handleCancel}
            aria-label={isPreview ? 'Удалить кружочек' : 'Отменить запись'}
            title={isPreview ? 'Удалить' : 'Отменить'}
            className="flex h-13 w-13 items-center justify-center rounded-full border border-[rgba(255,255,255,0.15)] bg-[rgba(15,20,30,0.55)] text-white/75 backdrop-blur-[12px] shadow-[0_8px_22px_rgba(0,0,0,0.45)] transition-all hover:bg-[rgba(244,63,94,0.2)] hover:text-rose-200 active:scale-90 cursor-pointer"
          >
            {cameraError && !isPreview ? <X className="h-5 w-5" /> : <Trash2 className="h-5 w-5" />}
          </button>

          {isPreview ? (
            <>
              <button
                type="button"
                onClick={handleTogglePreviewPlay}
                aria-label={previewPlaying ? 'Пауза' : 'Воспроизвести'}
                title={previewPlaying ? 'Пауза' : 'Воспроизвести'}
                className="flex h-13 w-13 items-center justify-center rounded-full border border-[rgba(255,255,255,0.15)] bg-[rgba(15,20,30,0.55)] text-white/85 backdrop-blur-[12px] shadow-[0_8px_22px_rgba(0,0,0,0.45)] transition-all hover:bg-[rgba(255,255,255,0.12)] active:scale-90 cursor-pointer"
              >
                {previewPlaying ? (
                  <Pause className="h-5 w-5 fill-current" />
                ) : (
                  <Play className="h-5 w-5 fill-current translate-x-[1px]" />
                )}
              </button>

              <button
                type="button"
                onClick={handleConfirmSendPreview}
                aria-label="Отправить кружочек"
                title="Отправить"
                className="flex h-16 w-16 items-center justify-center rounded-full border border-[rgba(125,211,252,0.45)] bg-[rgba(56,189,248,0.26)] text-white shadow-[0_12px_30px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.3)] backdrop-blur-[12px] transition-all hover:bg-[rgba(56,189,248,0.38)] active:scale-90 cursor-pointer"
              >
                <Send className="h-6 w-6 translate-x-[-1px]" />
              </button>
            </>
          ) : (
            !cameraError && (
              <>
                <button
                  type="button"
                  onClick={handleStopForPreview}
                  disabled={!recording}
                  aria-label="Остановить и просмотреть кружочек"
                  title="Остановить и просмотреть"
                  className="flex h-16 w-16 items-center justify-center rounded-full border border-[rgba(255,255,255,0.24)] bg-[rgba(226,232,240,0.18)] text-white shadow-[0_12px_30px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-[12px] transition-all hover:bg-[rgba(226,232,240,0.26)] active:scale-90 disabled:opacity-40 cursor-pointer"
                >
                  <Square className="h-5 w-5 fill-rose-400 text-rose-400 rounded-[2px]" />
                </button>

                <button
                  type="button"
                  disabled={switchingCamera || !recording}
                  onClick={() => {
                    void handleSwitchCamera();
                  }}
                  aria-label="Сменить камеру"
                  title={facingMode === 'user' ? 'Задняя камера' : 'Фронтальная камера'}
                  className="flex h-13 w-13 items-center justify-center rounded-full border border-[rgba(255,255,255,0.15)] bg-[rgba(15,20,30,0.55)] text-white/85 backdrop-blur-[12px] shadow-[0_8px_22px_rgba(0,0,0,0.45)] transition-all hover:bg-[rgba(255,255,255,0.12)] active:scale-90 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCcw className={`h-5 w-5 ${switchingCamera ? 'animate-spin' : ''}`} />
                </button>
              </>
            )
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
