export interface VideoCropTransform {
  /** Zoom multiplier >= 1 (1 = cover fit to 1:1 square) */
  zoom: number;
  /** Normalized pan offset X in range [-1, 1] relative to available overflow */
  offsetX: number;
  /** Normalized pan offset Y in range [-1, 1] relative to available overflow */
  offsetY: number;
}

export interface VideoMetadata {
  duration: number;
  width: number;
  height: number;
}

export interface EncodedVideoAvatarResult {
  videoBlob: Blob;
  coverBlob: Blob;
  /** Relative offset inside the encoded clip (0 .. clipDuration), used as videoStartTs */
  videoStartTs: number;
  duration: number;
  width: number;
  height: number;
  mimeType: string;
  fileName: string;
}

export const MAX_VIDEO_AVATAR_DURATION_SEC = 10;
export const DEFAULT_VIDEO_AVATAR_SIZE = 640;
export const MAX_VIDEO_AVATAR_SIZE = 800;

export function isVideoAvatarFile(file: File): boolean {
  if (file.type && file.type.startsWith('video/')) return true;
  const lower = file.name.toLowerCase();
  return /\.(mp4|mov|m4v|webm|mkv|avi|3gp)$/i.test(lower);
}

/**
 * Picks the best supported MIME type for silent square avatar encoding.
 * Prefers MP4 (H.264 / avc1) as required by Telegram animated profile photos,
 * falling back to WebM only when MP4 MediaRecorder is unavailable.
 */
export function pickBestVideoAvatarMimeType(): {mimeType: string; ext: string} {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return {mimeType: 'video/mp4', ext: 'mp4'};
  }
  const candidates: Array<{mimeType: string; ext: string}> = [
    {mimeType: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4'},
    {mimeType: 'video/mp4;codecs=avc1.4D401E', ext: 'mp4'},
    {mimeType: 'video/mp4;codecs=avc1', ext: 'mp4'},
    {mimeType: 'video/mp4;codecs=h264', ext: 'mp4'},
    {mimeType: 'video/mp4', ext: 'mp4'},
    {mimeType: 'video/webm;codecs=h264', ext: 'webm'},
    {mimeType: 'video/webm;codecs=vp9', ext: 'webm'},
    {mimeType: 'video/webm;codecs=vp8', ext: 'webm'},
    {mimeType: 'video/webm', ext: 'webm'},
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) {
        return c;
      }
    } catch {
      // ignore unsupported query error
    }
  }
  return {mimeType: '', ext: 'mp4'};
}

/**
 * Computes source rectangle on the video frame for a 1:1 square crop with zoom & pan.
 */
export function computeSquareCropRect(
  srcW: number,
  srcH: number,
  crop: VideoCropTransform
): {sx: number; sy: number; sw: number; sh: number} {
  const safeW = Math.max(1, srcW);
  const safeH = Math.max(1, srcH);
  const minSide = Math.min(safeW, safeH);
  const zoom = Math.max(1, Math.min(3.5, Number.isFinite(crop.zoom) ? crop.zoom : 1));
  const cropSide = minSide / zoom;

  const maxPanX = Math.max(0, safeW - cropSide);
  const maxPanY = Math.max(0, safeH - cropSide);

  const clampedX = Math.max(-1, Math.min(1, Number.isFinite(crop.offsetX) ? crop.offsetX : 0));
  const clampedY = Math.max(-1, Math.min(1, Number.isFinite(crop.offsetY) ? crop.offsetY : 0));

  const sx = (maxPanX / 2) * (1 - clampedX);
  const sy = (maxPanY / 2) * (1 - clampedY);

  return {
    sx: Math.max(0, Math.min(safeW - cropSide, sx)),
    sy: Math.max(0, Math.min(safeH - cropSide, sy)),
    sw: cropSide,
    sh: cropSide,
  };
}

function loadVideoElement(src: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    video.preload = 'auto';

    let settled = false;
    const cleanup = () => {
      video.onloadedmetadata = null;
      video.onerror = null;
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Не удалось загрузить видео (таймаут)'));
    }, 15_000);

    video.onloadedmetadata = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      resolve(video);
    };

    video.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      reject(new Error('Не удалось прочитать видеофайл'));
    };

    video.src = src;
    video.load();
  });
}

function seekVideoTo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  const safeTarget = Math.max(
    0,
    Math.min(Number.isFinite(video.duration) && video.duration > 0 ? video.duration - 0.01 : 0, timeSec)
  );
  if (Math.abs(video.currentTime - safeTarget) < 0.02 && video.readyState >= 2) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.removeEventListener('seeked', finish);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, 1800);
    video.addEventListener('seeked', finish, {once: true});
    try {
      video.currentTime = safeTarget;
    } catch {
      finish();
    }
  });
}

export async function readVideoMetadata(file: File | Blob): Promise<VideoMetadata> {
  const url = URL.createObjectURL(file);
  try {
    const video = await loadVideoElement(url);
    const rawDuration = Number(video.duration);
    const duration =
      Number.isFinite(rawDuration) && rawDuration > 0 && rawDuration !== Infinity
        ? rawDuration
        : MAX_VIDEO_AVATAR_DURATION_SEC;
    return {
      duration,
      width: video.videoWidth || 640,
      height: video.videoHeight || 640,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Generates evenly spaced JPEG thumbnail data URLs for the trimmer timeline.
 */
export async function generateVideoTimelineFrames(
  file: File | Blob,
  frameCount = 10,
  thumbSize = 72
): Promise<string[]> {
  const url = URL.createObjectURL(file);
  const frames: string[] = [];
  try {
    const video = await loadVideoElement(url);
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const canvas = document.createElement('canvas');
    canvas.width = thumbSize;
    canvas.height = thumbSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];

    const count = Math.max(4, Math.min(16, frameCount));
    for (let i = 0; i < count; i++) {
      const ratio = count === 1 ? 0 : i / (count - 1);
      const t = Math.min(Math.max(0, duration - 0.05), duration * ratio);
      await seekVideoTo(video, t);
      const srcW = video.videoWidth || thumbSize;
      const srcH = video.videoHeight || thumbSize;
      const minSide = Math.min(srcW, srcH);
      const sx = (srcW - minSide) / 2;
      const sy = (srcH - minSide) / 2;
      ctx.drawImage(video, sx, sy, minSide, minSide, 0, 0, thumbSize, thumbSize);
      frames.push(canvas.toDataURL('image/jpeg', 0.65));
    }
    return frames;
  } catch {
    return frames;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Captures a crisp 1:1 JPEG cover frame at a specific timestamp with crop transform.
 */
export async function captureVideoCoverFrame(
  file: File | Blob,
  timeSec: number,
  crop: VideoCropTransform,
  size = DEFAULT_VIDEO_AVATAR_SIZE
): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const video = await loadVideoElement(url);
    await seekVideoTo(video, timeSec);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Не удалось создать холст для обложки');
    }
    const {sx, sy, sw, sh} = computeSquareCropRect(
      video.videoWidth || size,
      video.videoHeight || size,
      crop
    );
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, size, size);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob && blob.size > 0) resolve(blob);
          else reject(new Error('Не удалось сформировать обложку аватара'));
        },
        'image/jpeg',
        0.92
      );
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface EncodeVideoAvatarOptions {
  file: File | Blob;
  startSec: number;
  endSec: number;
  coverTimeSec: number;
  crop: VideoCropTransform;
  targetSize?: number;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

/**
 * Re-encodes the selected video range into a silent (audio track completely stripped),
 * strictly 1:1 square clip (640x640 or up to 800x800, <= 10s) and extracts the static cover JPEG.
 */
export async function encodeVideoAvatar(
  options: EncodeVideoAvatarOptions
): Promise<EncodedVideoAvatarResult> {
  const {
    file,
    crop,
    onProgress,
    signal,
  } = options;

  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Кодирование видео не поддерживается в этом браузере');
  }

  const targetSize = Math.max(
    320,
    Math.min(MAX_VIDEO_AVATAR_SIZE, Math.round(options.targetSize ?? DEFAULT_VIDEO_AVATAR_SIZE))
  );

  onProgress?.(4);

  const url = URL.createObjectURL(file);
  let video: HTMLVideoElement | null = null;
  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let rafId = 0;

  try {
    video = await loadVideoElement(url);
    if (signal?.aborted) throw new Error('Отменено');

    const totalDuration =
      Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : Math.max(1, options.endSec);

    const safeStart = Math.max(0, Math.min(totalDuration - 0.1, options.startSec));
    const safeEnd = Math.max(
      safeStart + 0.3,
      Math.min(totalDuration, safeStart + MAX_VIDEO_AVATAR_DURATION_SEC, options.endSec)
    );
    const clipDuration = Math.max(0.3, safeEnd - safeStart);

    // Clamp cover frame inside selected segment and compute relative video_start_ts
    const absCoverTime = Math.max(safeStart, Math.min(safeEnd - 0.02, options.coverTimeSec));
    const relativeStartTs = Number(
      Math.max(0, Math.min(clipDuration - 0.01, absCoverTime - safeStart)).toFixed(2)
    );

    const srcW = video.videoWidth || targetSize;
    const srcH = video.videoHeight || targetSize;
    const {sx, sy, sw, sh} = computeSquareCropRect(srcW, srcH, crop);

    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d', {alpha: false});
    if (!ctx) {
      throw new Error('Не удалось инициализировать рендеринг видео');
    }

    // 1. Capture static cover frame at exact videoStartTs
    await seekVideoTo(video, absCoverTime);
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, targetSize, targetSize);
    const coverBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob && blob.size > 0) resolve(blob);
          else reject(new Error('Не удалось сохранить кадр обложки'));
        },
        'image/jpeg',
        0.92
      );
    });

    if (signal?.aborted) throw new Error('Отменено');
    onProgress?.(12);

    // 2. Prepare silent video-only capture stream (no audio track added!)
    await seekVideoTo(video, safeStart);
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, targetSize, targetSize);

    const canvasStream = canvas.captureStream(30);
    // Explicitly guarantee zero audio tracks
    stream = new MediaStream(canvasStream.getVideoTracks());

    const {mimeType, ext} = pickBestVideoAvatarMimeType();
    const recorderOpts: MediaRecorderOptions = {
      videoBitsPerSecond: targetSize >= 720 ? 1_800_000 : 1_300_000,
    };
    if (mimeType) {
      recorderOpts.mimeType = mimeType;
    }

    try {
      recorder = new MediaRecorder(stream, recorderOpts);
    } catch {
      recorder = new MediaRecorder(stream);
    }

    const chunks: Blob[] = [];
    const activeMime = (recorder.mimeType || mimeType || 'video/mp4').split(';')[0] || 'video/mp4';

    const recordedBlob = await new Promise<Blob>((resolve, reject) => {
      let stopped = false;

      const finishStop = () => {
        if (stopped) return;
        stopped = true;
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        try {
          video?.pause();
        } catch {
          // ignore
        }
        try {
          if (recorder && recorder.state !== 'inactive') {
            recorder.stop();
          }
        } catch {
          // ignore
        }
      };

      const onAbort = () => {
        finishStop();
        reject(new Error('Отменено'));
      };
      signal?.addEventListener('abort', onAbort, {once: true});

      recorder!.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };

      recorder!.onerror = () => {
        signal?.removeEventListener('abort', onAbort);
        reject(new Error('Ошибка кодирования видео'));
      };

      recorder!.onstop = () => {
        signal?.removeEventListener('abort', onAbort);
        if (chunks.length === 0) {
          reject(new Error('Получен пустой видеофайл'));
          return;
        }
        const blob = new Blob(chunks, {type: activeMime});
        resolve(blob);
      };

      // Force muted playback with zero audio output
      video!.muted = true;
      video!.volume = 0;
      video!.playbackRate = 1;
      recorder!.start(120);

      const wallStartMs = performance.now();
      const maxWallMs = clipDuration * 1000 + 2500;

      const drawLoop = () => {
        if (stopped || !video) return;
        if (signal?.aborted) {
          finishStop();
          return;
        }
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, targetSize, targetSize);

        const elapsedSec = Math.max(0, video.currentTime - safeStart);
        const pct = 12 + Math.min(84, (elapsedSec / clipDuration) * 84);
        onProgress?.(Math.round(pct));

        const wallElapsed = performance.now() - wallStartMs;
        if (
          video.ended ||
          video.currentTime >= safeEnd - 0.02 ||
          wallElapsed >= maxWallMs
        ) {
          finishStop();
          return;
        }
        rafId = window.requestAnimationFrame(drawLoop);
      };

      void video!
        .play()
        .then(() => {
          rafId = window.requestAnimationFrame(drawLoop);
        })
        .catch(() => {
          // Fallback: step manually frame by frame if autoplay is blocked
          const stepMs = 1000 / 24;
          let cur = safeStart;
          const stepNext = async () => {
            if (stopped || !video) return;
            if (cur >= safeEnd || signal?.aborted) {
              finishStop();
              return;
            }
            await seekVideoTo(video, cur);
            ctx.drawImage(video, sx, sy, sw, sh, 0, 0, targetSize, targetSize);
            const pct = 12 + Math.min(84, ((cur - safeStart) / clipDuration) * 84);
            onProgress?.(Math.round(pct));
            cur += stepMs / 1000;
            window.setTimeout(() => void stepNext(), stepMs);
          };
          void stepNext();
        });
    });

    onProgress?.(100);

    return {
      videoBlob: recordedBlob,
      coverBlob,
      videoStartTs: relativeStartTs,
      duration: Number(clipDuration.toFixed(2)),
      width: targetSize,
      height: targetSize,
      mimeType: activeMime,
      fileName: `avatar_video.${ext}`,
    };
  } finally {
    if (rafId) window.cancelAnimationFrame(rafId);
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
    }
    if (video) {
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // ignore
      }
    }
    URL.revokeObjectURL(url);
  }
}
