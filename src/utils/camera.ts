export type CameraFacing = 'user' | 'environment';

export interface OpenVideoTrackOptions {
  facingMode: CameraFacing;
  width?: number;
  height?: number;
  aspectRatio?: number;
  excludeDeviceId?: string;
}

export interface OpenedVideoTrack {
  stream: MediaStream;
  track: MediaStreamTrack;
  resolvedFacing: CameraFacing;
}

const BACK_LABEL_RE = /back|rear|environment|world|задн|тылов|основн/i;
const FRONT_LABEL_RE = /front|user|selfie|facetime|перед|фронт|селфи/i;
const SECONDARY_LENS_RE = /ultra|wide|macro|tele|depth|bokeh|ir\b|tof|широко|макро|глубин/i;

function stopStreamQuietly(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.onended = null;
      track.stop();
    } catch {
      // ignore
    }
  }
}

function getReportedFacing(
  track: MediaStreamTrack,
  fallback: CameraFacing
): CameraFacing {
  try {
    const fm = track.getSettings?.().facingMode;
    if (fm === 'user' || fm === 'environment') {
      return fm;
    }
  } catch {
    // ignore
  }
  return fallback;
}

function getTrackDeviceId(track: MediaStreamTrack): string | undefined {
  try {
    const id = track.getSettings?.().deviceId;
    return typeof id === 'string' && id.length > 0 ? id : undefined;
  } catch {
    return undefined;
  }
}

export function getVideoTrackDeviceId(
  track: MediaStreamTrack | null | undefined
): string | undefined {
  if (!track) return undefined;
  return getTrackDeviceId(track);
}

export async function stopTracksAndWait(
  tracks: MediaStreamTrack[],
  delayMs = 140
): Promise<void> {
  for (const t of tracks) {
    try {
      t.onended = null;
      t.stop();
    } catch {
      // ignore
    }
  }
  if (tracks.length > 0 && delayMs > 0) {
    await new Promise<void>((resolve) => window.setTimeout(resolve, delayMs));
  }
}

function sortCameraCandidates(
  devices: MediaDeviceInfo[],
  target: CameraFacing,
  excludeDeviceId?: string
): MediaDeviceInfo[] {
  const pool = excludeDeviceId
    ? devices.filter((d) => d.deviceId && d.deviceId !== excludeDeviceId)
    : devices.filter((d) => Boolean(d.deviceId));

  if (pool.length === 0) return [];

  const targetRe = target === 'environment' ? BACK_LABEL_RE : FRONT_LABEL_RE;
  const oppositeRe = target === 'environment' ? FRONT_LABEL_RE : BACK_LABEL_RE;

  const score = (dev: MediaDeviceInfo): number => {
    const label = dev.label || '';
    let s = 0;
    if (targetRe.test(label)) s += 10;
    if (oppositeRe.test(label)) s -= 10;
    if (SECONDARY_LENS_RE.test(label)) s -= 3;
    return s;
  };

  return [...pool].sort((a, b) => score(b) - score(a));
}

/**
 * Reliably opens a video-only MediaStream for the requested camera facing mode
 * on Android WebView (Capacitor), iOS Safari, and desktop browsers.
 *
 * Callers switching between front/back cameras on mobile MUST stop the old
 * camera track first (via `stopTracksAndWait`) so Camera2 releases hardware.
 */
export async function openVideoTrackForFacing(
  opts: OpenVideoTrackOptions
): Promise<OpenedVideoTrack> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    throw new Error('Камера недоступна в этом окружении.');
  }

  const {facingMode, width, height, aspectRatio, excludeDeviceId} = opts;
  const sizeConstraints: MediaTrackConstraints = {};
  if (width) sizeConstraints.width = {ideal: width};
  if (height) sizeConstraints.height = {ideal: height};
  if (aspectRatio) sizeConstraints.aspectRatio = {ideal: aspectRatio};
  const hasSize = Object.keys(sizeConstraints).length > 0;

  // Enumerate cameras once (non-fatal if unsupported)
  let videoInputs: MediaDeviceInfo[] = [];
  if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      videoInputs = all.filter((d) => d.kind === 'videoinput');
    } catch {
      videoInputs = [];
    }
  }
  const hasMultipleCameras = videoInputs.length > 1;
  const shouldRejectSameDevice = Boolean(excludeDeviceId && hasMultipleCameras);

  const attempt = async (
    videoConstraints: MediaTrackConstraints | boolean,
    allowSameDevice: boolean
  ): Promise<OpenedVideoTrack | null> => {
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraints,
        audio: false,
      });
      const track = stream.getVideoTracks()[0];
      if (!track) {
        stopStreamQuietly(stream);
        return null;
      }
      const actualId = getTrackDeviceId(track);
      if (
        !allowSameDevice &&
        shouldRejectSameDevice &&
        actualId &&
        actualId === excludeDeviceId
      ) {
        stopStreamQuietly(stream);
        return null;
      }
      return {
        stream,
        track,
        resolvedFacing: getReportedFacing(track, facingMode),
      };
    } catch (err: unknown) {
      stopStreamQuietly(stream);
      const name =
        err && typeof err === 'object' && 'name' in err
          ? String((err as {name?: unknown}).name)
          : '';
      // If user explicitly revoked camera permission, bubble up immediately
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        throw err;
      }
      return null;
    }
  };

  // 1. Exact facingMode with preferred dimensions
  if (hasSize) {
    const exactSized = await attempt(
      {facingMode: {exact: facingMode}, ...sizeConstraints},
      false
    );
    if (exactSized) return exactSized;
  }

  // 2. Exact facingMode without extra constraints
  const exactPlain = await attempt({facingMode: {exact: facingMode}}, false);
  if (exactPlain) return exactPlain;

  // 3. Explicit deviceId selection (fixes Android WebViews & laptops ignoring facingMode)
  if (hasMultipleCameras) {
    const candidates = sortCameraCandidates(
      videoInputs,
      facingMode,
      excludeDeviceId
    );
    for (const dev of candidates) {
      if (hasSize) {
        const byIdSized = await attempt(
          {deviceId: {exact: dev.deviceId}, ...sizeConstraints},
          false
        );
        if (byIdSized) return byIdSized;
      }
      const byIdPlain = await attempt({deviceId: {exact: dev.deviceId}}, false);
      if (byIdPlain) return byIdPlain;
    }
  }

  // 4. Ideal facingMode with preferred dimensions
  if (hasSize) {
    const idealSized = await attempt(
      {facingMode: {ideal: facingMode}, ...sizeConstraints},
      true
    );
    if (idealSized) return idealSized;
  }

  // 5. Ideal facingMode without extra constraints
  const idealPlain = await attempt({facingMode: {ideal: facingMode}}, true);
  if (idealPlain) return idealPlain;

  // 6. Final unconstrained fallback (single-webcam desktop or restrictive WebView)
  const fallbackStream = await navigator.mediaDevices.getUserMedia({
    video: true,
    audio: false,
  });
  const fallbackTrack = fallbackStream.getVideoTracks()[0];
  if (!fallbackTrack) {
    stopStreamQuietly(fallbackStream);
    throw new Error('Не удалось получить видеопоток.');
  }
  return {
    stream: fallbackStream,
    track: fallbackTrack,
    resolvedFacing: getReportedFacing(fallbackTrack, facingMode),
  };
}
