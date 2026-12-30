import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  Check,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  VolumeX,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  DEFAULT_VIDEO_AVATAR_SIZE,
  MAX_VIDEO_AVATAR_DURATION_SEC,
  MAX_VIDEO_AVATAR_SIZE,
  encodeVideoAvatar,
  generateVideoTimelineFrames,
  pickBestVideoAvatarMimeType,
  readVideoMetadata,
  type EncodedVideoAvatarResult,
  type VideoCropTransform,
} from '../services/videoAvatarEncoder';
import {triggerHaptic} from '../utils/native';

interface VideoAvatarEditorModalProps {
  /** Initial video file selected from gallery; if null and mode='camera', starts live recorder */
  initialFile: File | null;
  initialMode: 'edit' | 'camera';
  onClose: () => void;
  onSave: (encoded: EncodedVideoAvatarResult, onUploadProgress: (pct: number) => void) => Promise<void>;
  onNotify?: (msg: string) => void;
}

function formatSec(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${mins}:${rem.toFixed(1).padStart(4, '0')}`;
}

export const VideoAvatarEditorModal: React.FC<VideoAvatarEditorModalProps> = ({
  initialFile,
  initialMode,
  onClose,
  onSave,
  onNotify,
}) => {
  const [mode, setMode] = useState<'camera' | 'edit'>(
    initialFile ? 'edit' : initialMode
  );
  const [sourceBlob, setSourceBlob] = useState<File | Blob | null>(initialFile);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);

  // Camera state
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const cameraVideoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraRecorderRef = useRef<MediaRecorder | null>(null);
  const cameraChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  // Video edit state
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const [duration, setDuration] = useState(0);
  const [videoDims, setVideoDims] = useState<{w: number; h: number}>({w: 640, h: 640});
  const [frames, setFrames] = useState<string[]>([]);
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(MAX_VIDEO_AVATAR_DURATION_SEC);
  const [coverTimeSec, setCoverTimeSec] = useState(0);
  const [crop, setCrop] = useState<VideoCropTransform>({zoom: 1, offsetX: 0, offsetY: 0});
  const [targetSize, setTargetSize] = useState<number>(DEFAULT_VIDEO_AVATAR_SIZE);
  const [isPlaying, setIsPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [draggingHandle, setDraggingHandle] = useState<'start' | 'end' | 'cover' | null>(null);
  const panStateRef = useRef<{x: number; y: number; ox: number; oy: number} | null>(null);

  // Processing state
  const [busyPhase, setBusyPhase] = useState<'idle' | 'encoding' | 'uploading'>('idle');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const isBusy = busyPhase !== 'idle';

  // Stop camera helper
  const stopCameraStream = useCallback(() => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    try {
      if (cameraRecorderRef.current && cameraRecorderRef.current.state !== 'inactive') {
        cameraRecorderRef.current.stop();
      }
    } catch {
      // ignore
    }
    cameraRecorderRef.current = null;
    if (cameraStreamRef.current) {
      for (const track of cameraStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      cameraStreamRef.current = null;
    }
    setCameraReady(false);
    setRecording(false);
  }, []);

  // Lock scroll & Escape handler
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        stopCameraStream();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
      abortRef.current?.abort();
      stopCameraStream();
    };
  }, [isBusy, onClose, stopCameraStream]);

  // Camera initialization
  useEffect(() => {
    if (mode !== 'camera') {
      stopCameraStream();
      return;
    }
    let cancelled = false;
    setCameraError(null);
    setCameraReady(false);
    setRecordElapsed(0);

    const startCam = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Камера недоступна в этом браузере или WebView.');
        return;
      }
      try {
        // Always audio: false so recorded avatar videos are completely silent
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode,
            width: {ideal: 720},
            height: {ideal: 720},
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        cameraStreamRef.current = stream;
        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = stream;
          await cameraVideoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      } catch {
        if (!cancelled) {
          setCameraError('Не удалось получить доступ к камере. Проверьте разрешения.');
        }
      }
    };

    void startCam();
    return () => {
      cancelled = true;
      stopCameraStream();
    };
  }, [mode, facingMode, stopCameraStream]);

  // Load selected/recorded video metadata & timeline frames
  useEffect(() => {
    if (mode !== 'edit' || !sourceBlob) return;
    const objUrl = URL.createObjectURL(sourceBlob);
    setSourceUrl(objUrl);
    setError(null);
    setFrames([]);
    setCrop({zoom: 1, offsetX: 0, offsetY: 0});

    let cancelled = false;
    void readVideoMetadata(sourceBlob)
      .then((meta) => {
        if (cancelled) return;
        const safeDur = Math.max(0.5, meta.duration);
        setDuration(safeDur);
        setVideoDims({w: meta.width, h: meta.height});
        setStartSec(0);
        setEndSec(Math.min(safeDur, MAX_VIDEO_AVATAR_DURATION_SEC));
        setCoverTimeSec(0);
        setCurrentTime(0);
        setIsPlaying(true);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Ошибка загрузки видео');
        }
      });

    void generateVideoTimelineFrames(sourceBlob, 10, 68).then((list) => {
      if (!cancelled) setFrames(list);
    });

    return () => {
      cancelled = true;
      URL.revokeObjectURL(objUrl);
    };
  }, [mode, sourceBlob]);

  // Keep looping video inside selected [startSec, endSec] range when playing
  useEffect(() => {
    if (mode !== 'edit' || !sourceUrl || !previewVideoRef.current) return;
    const v = previewVideoRef.current;
    if (isPlaying) {
      void v.play().catch(() => {});
    } else {
      v.pause();
    }
  }, [mode, sourceUrl, isPlaying]);

  const handlePreviewTimeUpdate = () => {
    const v = previewVideoRef.current;
    if (!v || draggingHandle === 'cover') return;
    const t = v.currentTime;
    setCurrentTime(t);
    if (isPlaying && t >= endSec - 0.04) {
      v.currentTime = startSec;
      setCurrentTime(startSec);
    }
  };

  // Recording controls
  const startRecording = () => {
    const stream = cameraStreamRef.current;
    if (!stream || recording) return;
    triggerHaptic('medium');
    cameraChunksRef.current = [];
    setRecordElapsed(0);
    setCameraError(null);

    const {mimeType} = pickBestVideoAvatarMimeType();
    const opts: MediaRecorderOptions = {videoBitsPerSecond: 1_500_000};
    if (mimeType) opts.mimeType = mimeType;

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, opts);
    } catch {
      recorder = new MediaRecorder(stream);
    }
    cameraRecorderRef.current = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        cameraChunksRef.current.push(ev.data);
      }
    };

    recorder.onstop = () => {
      if (recordTimerRef.current !== null) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      setRecording(false);
      const blobMime = (recorder.mimeType || mimeType || 'video/mp4').split(';')[0] || 'video/mp4';
      if (cameraChunksRef.current.length > 0) {
        const blob = new Blob(cameraChunksRef.current, {type: blobMime});
        stopCameraStream();
        setSourceBlob(blob);
        setMode('edit');
      }
    };

    recorder.start(150);
    setRecording(true);
    const startedAt = performance.now();
    recordTimerRef.current = window.setInterval(() => {
      const elapsed = (performance.now() - startedAt) / 1000;
      setRecordElapsed(Math.min(MAX_VIDEO_AVATAR_DURATION_SEC, elapsed));
      if (elapsed >= MAX_VIDEO_AVATAR_DURATION_SEC) {
        try {
          if (recorder.state !== 'inactive') recorder.stop();
        } catch {
          // ignore
        }
      }
    }, 60);
  };

  const stopRecording = () => {
    triggerHaptic('light');
    try {
      if (cameraRecorderRef.current && cameraRecorderRef.current.state !== 'inactive') {
        cameraRecorderRef.current.stop();
      }
    } catch {
      // ignore
    }
  };

  // Timeline scrubbing logic
  const updateTimelineFromClientX = useCallback(
    (clientX: number, handle: 'start' | 'end' | 'cover') => {
      const el = timelineRef.current;
      if (!el || duration <= 0) return;
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const sec = ratio * duration;

      if (handle === 'start') {
        const nextStart = Math.max(0, Math.min(endSec - 0.5, sec));
        const clampedStart =
          endSec - nextStart > MAX_VIDEO_AVATAR_DURATION_SEC
            ? Math.max(0, endSec - MAX_VIDEO_AVATAR_DURATION_SEC)
            : nextStart;
        setStartSec(clampedStart);
        if (coverTimeSec < clampedStart) setCoverTimeSec(clampedStart);
        if (previewVideoRef.current) {
          previewVideoRef.current.currentTime = clampedStart;
          setCurrentTime(clampedStart);
        }
      } else if (handle === 'end') {
        const nextEnd = Math.max(startSec + 0.5, Math.min(duration, sec));
        const clampedEnd =
          nextEnd - startSec > MAX_VIDEO_AVATAR_DURATION_SEC
            ? Math.min(duration, startSec + MAX_VIDEO_AVATAR_DURATION_SEC)
            : nextEnd;
        setEndSec(clampedEnd);
        if (coverTimeSec > clampedEnd) setCoverTimeSec(clampedEnd);
        if (previewVideoRef.current) {
          previewVideoRef.current.currentTime = Math.max(startSec, clampedEnd - 0.05);
          setCurrentTime(Math.max(startSec, clampedEnd - 0.05));
        }
      } else {
        const nextCover = Math.max(startSec, Math.min(endSec, sec));
        setCoverTimeSec(nextCover);
        setIsPlaying(false);
        if (previewVideoRef.current) {
          previewVideoRef.current.pause();
          previewVideoRef.current.currentTime = nextCover;
          setCurrentTime(nextCover);
        }
      }
    },
    [duration, startSec, endSec, coverTimeSec]
  );

  useEffect(() => {
    if (!draggingHandle) return;
    const onMove = (e: PointerEvent) => {
      updateTimelineFromClientX(e.clientX, draggingHandle);
    };
    const onUp = () => {
      setDraggingHandle(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [draggingHandle, updateTimelineFromClientX]);

  // Preview pan gesture
  const handlePreviewPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isBusy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    panStateRef.current = {
      x: e.clientX,
      y: e.clientY,
      ox: crop.offsetX,
      oy: crop.offsetY,
    };
  };

  const handlePreviewPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pan = panStateRef.current;
    if (!pan) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = (e.clientX - pan.x) / Math.max(1, rect.width / 2);
    const dy = (e.clientY - pan.y) / Math.max(1, rect.height / 2);
    setCrop((prev) => ({
      ...prev,
      offsetX: Math.max(-1, Math.min(1, pan.ox + dx)),
      offsetY: Math.max(-1, Math.min(1, pan.oy + dy)),
    }));
  };

  const handlePreviewPointerUp = () => {
    panStateRef.current = null;
  };

  // Visual transform for 1:1 preview video matching computeSquareCropRect
  const videoTransformStyle = useMemo<React.CSSProperties>(() => {
    const aspect = videoDims.w / Math.max(1, videoDims.h);
    const baseW = aspect >= 1 ? `${aspect * 100}%` : '100%';
    const baseH = aspect >= 1 ? '100%' : `${(1 / aspect) * 100}%`;
    const maxShiftX = aspect >= 1 ? ((aspect - 1) / aspect) * 50 : 0;
    const maxShiftY = aspect < 1 ? ((1 / aspect - 1) / (1 / aspect)) * 50 : 0;
    const zoomShift = ((crop.zoom - 1) / crop.zoom) * 50;
    const tx = crop.offsetX * (maxShiftX + zoomShift);
    const ty = crop.offsetY * (maxShiftY + zoomShift);
    return {
      width: baseW,
      height: baseH,
      maxWidth: 'none',
      maxHeight: 'none',
      transform: `translate(-50%, -50%) scale(${crop.zoom}) translate(${tx}%, ${ty}%)`,
      left: '50%',
      top: '50%',
      position: 'absolute',
    };
  }, [videoDims.w, videoDims.h, crop.zoom, crop.offsetX, crop.offsetY]);

  const clipDuration = Math.max(0, endSec - startSec);
  const startPct = duration > 0 ? (startSec / duration) * 100 : 0;
  const endPct = duration > 0 ? (endSec / duration) * 100 : 100;
  const coverPct = duration > 0 ? (coverTimeSec / duration) * 100 : 0;
  const playheadPct = duration > 0 ? (currentTime / duration) * 100 : 0;

  const handleConfirmSave = async () => {
    if (!sourceBlob || isBusy) return;
    triggerHaptic('medium');
    setError(null);
    setBusyPhase('encoding');
    setProgress(2);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const encoded = await encodeVideoAvatar({
        file: sourceBlob,
        startSec,
        endSec,
        coverTimeSec,
        crop,
        targetSize,
        signal: controller.signal,
        onProgress: (pct) => {
          setProgress(pct);
        },
      });
      if (controller.signal.aborted) return;
      setBusyPhase('uploading');
      setProgress(0);
      await onSave(encoded, (pct) => setProgress(pct));
      onNotify?.('Видеоаватарка обновлена');
      onClose();
    } catch (err) {
      if (controller.signal.aborted) return;
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось сохранить видеоаватарку';
      setError(msg);
      setBusyPhase('idle');
      setProgress(0);
    } finally {
      abortRef.current = null;
    }
  };

  const handleCancel = () => {
    if (busyPhase === 'encoding') {
      abortRef.current?.abort();
      setBusyPhase('idle');
      setProgress(0);
      return;
    }
    if (isBusy) return;
    stopCameraStream();
    onClose();
  };

  const content = (
    <div
      className="fixed inset-0 z-[9995] flex items-center justify-center bg-black/82 p-3 backdrop-blur-md animate-backdrop-in"
      onClick={handleCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'camera' ? 'Запись видеоаватара' : 'Редактор видеоаватара'}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[95dvh] w-full max-w-[420px] flex-col overflow-hidden rounded-[28px] border border-white/[0.16] bg-[rgba(9,13,22,0.92)] shadow-[0_28px_70px_rgba(0,0,0,0.78),inset_0_1px_1px_rgba(255,255,255,0.2)] backdrop-blur-[28px] animate-modal-in"
      >
        {/* Top bar */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <div className="min-w-0">
            <h3 className="text-[14.5px] font-semibold text-[#F3F4F6]">
              {mode === 'camera' ? 'Запись видео для профиля' : 'Настройка видеоаватара'}
            </h3>
            <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#94A3B8]">
              <VolumeX className="h-3 w-3 text-[#7DD3FC]" />
              <span>Звук автоматически отключается · до {MAX_VIDEO_AVATAR_DURATION_SEC} сек</span>
            </p>
          </div>
          <button
            type="button"
            disabled={busyPhase === 'uploading'}
            onClick={handleCancel}
            aria-label="Закрыть"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-[#CBD5E1] transition-colors hover:bg-white/[0.14] hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 tg-scroll">
          {mode === 'camera' ? (
            <div className="flex flex-col items-center">
              {/* 1:1 square camera viewport with circular mask */}
              <div className="relative aspect-square w-full max-w-[310px] overflow-hidden rounded-3xl border border-white/[0.14] bg-black">
                <video
                  ref={cameraVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`h-full w-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
                />

                {/* Circular preview mask overlay */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    boxShadow: 'inset 0 0 0 999px rgba(0, 0, 0, 0.44)',
                    borderRadius: '9999px',
                    border: '2px solid rgba(255, 255, 255, 0.7)',
                  }}
                />

                {/* Live recording timer */}
                {recording && (
                  <div className="absolute left-1/2 top-3 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-full bg-black/65 px-2.5 py-1 font-mono-num text-[11.5px] font-semibold text-white backdrop-blur-md">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
                    <span>{recordElapsed.toFixed(1)} / {MAX_VIDEO_AVATAR_DURATION_SEC}с</span>
                  </div>
                )}

                {!cameraReady && !cameraError && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/60">
                    <Loader2 className="h-7 w-7 animate-spin text-[#7DD3FC]" />
                  </div>
                )}
              </div>

              {cameraError && (
                <div className="mt-3 w-full rounded-2xl border border-red-400/30 bg-red-500/12 px-3.5 py-2.5 text-center text-xs text-red-200">
                  {cameraError}
                </div>
              )}

              <div className="mt-5 flex w-full items-center justify-center gap-6">
                <button
                  type="button"
                  disabled={recording}
                  onClick={() => setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
                  title="Сменить камеру"
                  aria-label="Сменить камеру"
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.06] text-[#E5E7EB] transition-colors hover:bg-white/[0.14] disabled:opacity-40 cursor-pointer"
                >
                  <RefreshCw className="h-4.5 w-4.5" />
                </button>

                <button
                  type="button"
                  disabled={!cameraReady}
                  onClick={recording ? stopRecording : startRecording}
                  aria-label={recording ? 'Остановить запись' : 'Начать запись'}
                  className="relative flex h-[70px] w-[70px] items-center justify-center rounded-full border-[3px] border-white/85 p-1 transition-transform active:scale-95 disabled:opacity-40 cursor-pointer"
                >
                  {/* Circular progress ring while recording */}
                  {recording && (
                    <svg
                      viewBox="0 0 76 76"
                      className="pointer-events-none absolute -inset-[5px] h-[74px] w-[74px] -rotate-90"
                    >
                      <circle
                        cx="38"
                        cy="38"
                        r="35"
                        fill="none"
                        stroke="#38BDF8"
                        strokeWidth="3.5"
                        strokeDasharray={2 * Math.PI * 35}
                        strokeDashoffset={
                          2 * Math.PI * 35 * (1 - recordElapsed / MAX_VIDEO_AVATAR_DURATION_SEC)
                        }
                      />
                    </svg>
                  )}
                  {recording ? (
                    <Square className="h-6 w-6 fill-rose-500 text-rose-500 rounded-[4px]" />
                  ) : (
                    <span className="h-full w-full rounded-full bg-rose-500" />
                  )}
                </button>

                <div className="h-11 w-11" aria-hidden="true" />
              </div>
              <p className="mt-3 text-center text-[11.5px] text-[#94A3B8]">
                {recording
                  ? 'Нажмите, чтобы остановить запись'
                  : 'Нажмите красную кнопку для записи до 10 секунд'}
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center">
              {/* Strict 1:1 Square Crop Preview with Circular Mask */}
              <div
                onPointerDown={handlePreviewPointerDown}
                onPointerMove={handlePreviewPointerMove}
                onPointerUp={handlePreviewPointerUp}
                onPointerCancel={handlePreviewPointerUp}
                className="relative aspect-square w-full max-w-[290px] touch-none select-none overflow-hidden rounded-3xl border border-white/[0.16] bg-black cursor-grab active:cursor-grabbing"
              >
                {sourceUrl && (
                  <video
                    ref={previewVideoRef}
                    src={sourceUrl}
                    muted
                    playsInline
                    loop={false}
                    preload="auto"
                    onTimeUpdate={handlePreviewTimeUpdate}
                    style={videoTransformStyle}
                    draggable={false}
                  />
                )}

                {/* Semi-transparent square-to-circle mask */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full border-2 border-white/75"
                  style={{
                    boxShadow: '0 0 0 999px rgba(4, 7, 14, 0.56)',
                  }}
                />

                {/* Play/Pause toggle chip */}
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    triggerHaptic('selection');
                    if (!isPlaying && previewVideoRef.current) {
                      if (
                        previewVideoRef.current.currentTime < startSec ||
                        previewVideoRef.current.currentTime >= endSec - 0.05
                      ) {
                        previewVideoRef.current.currentTime = startSec;
                      }
                    }
                    setIsPlaying((p) => !p);
                  }}
                  aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
                  className="absolute bottom-2.5 right-2.5 flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-black/60 text-white backdrop-blur-md transition hover:bg-black/80 cursor-pointer"
                >
                  {isPlaying ? (
                    <Pause className="h-4 w-4" />
                  ) : (
                    <Play className="h-4 w-4 translate-x-[1px]" />
                  )}
                </button>

                {/* Cover preview indicator */}
                {draggingHandle === 'cover' && (
                  <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-sky-300/40 bg-black/70 px-2.5 py-0.5 text-[11px] font-medium text-[#BAE6FD] backdrop-blur-md">
                    Кадр обложки: {formatSec(coverTimeSec)}
                  </div>
                )}
              </div>

              {/* Zoom & Resolution controls */}
              <div className="mt-3.5 flex w-full items-center gap-2.5 rounded-2xl border border-white/[0.1] bg-white/[0.04] px-3 py-2">
                <ZoomIn className="h-4 w-4 shrink-0 text-[#7DD3FC]" />
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.02}
                  value={crop.zoom}
                  disabled={isBusy}
                  onChange={(e) =>
                    setCrop((prev) => ({...prev, zoom: Number(e.target.value)}))
                  }
                  aria-label="Масштаб кадрирования"
                  className="flex-1 accent-[#38BDF8] cursor-pointer"
                />
                <span className="w-10 text-right font-mono-num text-[11px] text-[#CBD5E1]">
                  {crop.zoom.toFixed(1)}×
                </span>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setCrop({zoom: 1, offsetX: 0, offsetY: 0})}
                  title="Сбросить кадрирование"
                  aria-label="Сбросить кадрирование"
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/[0.06] text-[#CBD5E1] hover:bg-white/[0.14] hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Timeline Trimmer + Cover Frame Selector */}
              <div className="mt-3.5 w-full space-y-2">
                <div className="flex items-center justify-between px-0.5 text-[11px]">
                  <span className="font-medium text-[#E5E7EB]">
                    Фрагмент:{' '}
                    <span className="font-mono-num text-[#7DD3FC]">
                      {formatSec(startSec)} – {formatSec(endSec)}
                    </span>{' '}
                    <span className="text-[#94A3B8]">({clipDuration.toFixed(1)}с)</span>
                  </span>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      setTargetSize((s) =>
                        s === DEFAULT_VIDEO_AVATAR_SIZE
                          ? MAX_VIDEO_AVATAR_SIZE
                          : DEFAULT_VIDEO_AVATAR_SIZE
                      )
                    }
                    className="rounded-full border border-white/[0.14] bg-white/[0.06] px-2 py-0.5 font-mono-num text-[10.5px] text-[#CBD5E1] hover:bg-white/[0.12] cursor-pointer"
                  >
                    {targetSize}×{targetSize} MP4
                  </button>
                </div>

                {/* Filmstrip + Trim handles + Cover marker */}
                <div className="relative pt-4 pb-1 select-none touch-none">
                  <div
                    ref={timelineRef}
                    onPointerDown={(e) => {
                      if (isBusy || duration <= 0) return;
                      updateTimelineFromClientX(e.clientX, 'cover');
                      setDraggingHandle('cover');
                    }}
                    className="relative flex h-[52px] w-full overflow-hidden rounded-xl border border-white/[0.14] bg-[#0b1019] cursor-pointer"
                  >
                    {frames.length > 0 ? (
                      frames.map((src, i) => (
                        <img
                          key={i}
                          src={src}
                          alt=""
                          draggable={false}
                          className="h-full flex-1 object-cover pointer-events-none"
                        />
                      ))
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-white/[0.03] text-[11px] text-[#64748B]">
                        Подготовка кадров…
                      </div>
                    )}

                    {/* Dimmed outside regions */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-0 bg-black/68"
                      style={{width: `${startPct}%`}}
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 right-0 bg-black/68"
                      style={{width: `${Math.max(0, 100 - endPct)}%`}}
                    />

                    {/* Active selection border */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 border-y-2 border-[#38BDF8]"
                      style={{
                        left: `${startPct}%`,
                        width: `${Math.max(0, endPct - startPct)}%`,
                      }}
                    />

                    {/* Live playhead */}
                    {isPlaying && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 w-[2px] bg-white/85 shadow-[0_0_6px_rgba(255,255,255,0.7)]"
                        style={{left: `${playheadPct}%`}}
                      />
                    )}

                    {/* Left trim handle */}
                    <div
                      role="slider"
                      aria-label="Начало фрагмента"
                      aria-valuenow={Math.round(startSec * 10) / 10}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        if (isBusy) return;
                        triggerHaptic('selection');
                        setDraggingHandle('start');
                      }}
                      className="absolute inset-y-0 z-20 flex w-4 -translate-x-1/2 items-center justify-center rounded-l-md bg-[#38BDF8] shadow-[0_0_12px_rgba(56,189,248,0.5)] cursor-ew-resize"
                      style={{left: `${startPct}%`}}
                    >
                      <span className="h-5 w-[2px] rounded-full bg-[#04101C]/80" />
                    </div>

                    {/* Right trim handle */}
                    <div
                      role="slider"
                      aria-label="Конец фрагмента"
                      aria-valuenow={Math.round(endSec * 10) / 10}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        if (isBusy) return;
                        triggerHaptic('selection');
                        setDraggingHandle('end');
                      }}
                      className="absolute inset-y-0 z-20 flex w-4 -translate-x-1/2 items-center justify-center rounded-r-md bg-[#38BDF8] shadow-[0_0_12px_rgba(56,189,248,0.5)] cursor-ew-resize"
                      style={{left: `${endPct}%`}}
                    >
                      <span className="h-5 w-[2px] rounded-full bg-[#04101C]/80" />
                    </div>
                  </div>

                  {/* Cover Frame (videoStartTs) Pin Handle */}
                  <button
                    type="button"
                    aria-label="Выбрать кадр обложки"
                    title="Обложка для списка чатов"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      if (isBusy) return;
                      triggerHaptic('selection');
                      setDraggingHandle('cover');
                    }}
                    className="absolute top-0 z-30 flex -translate-x-1/2 flex-col items-center cursor-ew-resize"
                    style={{left: `${coverPct}%`}}
                  >
                    <span className="flex h-4 w-4 items-center justify-center rounded-full border-2 border-[#090d16] bg-white shadow-[0_2px_8px_rgba(255,255,255,0.55)]" />
                    <span className="h-[52px] w-[2px] bg-white/90" />
                  </button>
                </div>

                <div className="flex items-center justify-between px-0.5 text-[11px] text-[#94A3B8]">
                  <span className="inline-flex items-center gap-1">
                    <Sparkles className="h-3 w-3 text-white/80" />
                    Обложка для чатов: <span className="font-mono-num text-[#E5E7EB]">{formatSec(coverTimeSec)}</span>
                  </span>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setSourceBlob(null);
                      setMode('camera');
                    }}
                    className="text-[#7DD3FC] hover:text-white transition-colors cursor-pointer"
                  >
                    Снять на камеру
                  </button>
                </div>
              </div>

              {/* Error banner */}
              {error && (
                <div className="mt-3 w-full rounded-2xl border border-red-400/30 bg-red-500/12 px-3.5 py-2 text-xs text-red-200">
                  {error}
                </div>
              )}

              {/* Encoding / Uploading Progress */}
              {isBusy && (
                <div className="mt-3.5 w-full space-y-1.5 rounded-2xl border border-sky-400/25 bg-sky-500/10 p-3">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#BAE6FD]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      {busyPhase === 'encoding'
                        ? 'Сжатие видео (без звука)…'
                        : 'Загрузка в Telegram…'}
                    </span>
                    <span className="font-mono-num text-[#7DD3FC]">{progress}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-[linear-gradient(90deg,#38BDF8,#7DD3FC)] transition-all duration-150"
                      style={{width: `${Math.max(4, progress)}%`}}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom action buttons (edit mode) */}
        {mode === 'edit' && (
          <div className="flex shrink-0 items-center gap-2 border-t border-white/[0.08] px-4 py-3">
            <button
              type="button"
              disabled={busyPhase === 'uploading'}
              onClick={handleCancel}
              className="flex h-11 flex-1 items-center justify-center rounded-2xl border border-white/[0.14] bg-white/[0.06] text-[13px] font-medium text-[#E5E7EB] transition hover:bg-white/[0.12] disabled:opacity-40 cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={isBusy || !sourceBlob || duration <= 0}
              onClick={() => void handleConfirmSave()}
              className="flex h-11 flex-[1.4] items-center justify-center gap-1.5 rounded-2xl border border-sky-200/45 bg-[linear-gradient(135deg,#38BDF8_0%,#0EA5E9_55%,#0284C7_100%)] text-[13px] font-semibold text-[#04101C] shadow-[0_8px_24px_rgba(14,165,233,0.3)] transition hover:brightness-110 active:scale-[0.98] disabled:opacity-50 cursor-pointer"
            >
              <Check className="h-4 w-4" strokeWidth={2.5} />
              <span>Установить видео</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? ReactDOM.createPortal(content, document.body)
    : content;
};
