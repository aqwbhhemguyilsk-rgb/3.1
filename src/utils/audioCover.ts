import {saveBlobUniversal, type SaveFileResult} from './native';

function detectImageMime(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function extensionFromMime(mime: string): string {
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  return 'jpg';
}

function readSynchsafeInt(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function findNullTerminator(
  bytes: Uint8Array,
  start: number,
  end: number,
  twoByte: boolean
): number {
  if (!twoByte) {
    for (let i = start; i < end; i++) {
      if (bytes[i] === 0) return i;
    }
    return -1;
  }
  for (let i = start; i + 1 < end; i += 2) {
    if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
  }
  return -1;
}

function parseId3v2Cover(bytes: Uint8Array): Blob | null {
  if (bytes.length < 10) return null;
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return null; // "ID3"
  const version = bytes[3];
  if (version < 2 || version > 4) return null;

  const flags = bytes[5];
  const tagSize = readSynchsafeInt(bytes, 6);
  const tagEnd = Math.min(bytes.length, 10 + tagSize);

  let pos = 10;
  // Skip extended header if present
  if ((flags & 0x40) !== 0 && pos + 4 <= tagEnd) {
    const extSize =
      version === 4 ? readSynchsafeInt(bytes, pos) : readUint32BE(bytes, pos);
    pos += extSize + (version === 3 ? 4 : 0);
  }

  let fallbackBlob: Blob | null = null;

  while (pos < tagEnd) {
    if (version === 2) {
      if (pos + 6 > tagEnd) break;
      const frameId = String.fromCharCode(
        bytes[pos],
        bytes[pos + 1],
        bytes[pos + 2]
      );
      if (bytes[pos] === 0) break;
      const frameSize =
        (bytes[pos + 3] << 16) | (bytes[pos + 4] << 8) | bytes[pos + 5];
      pos += 6;
      if (frameSize <= 0 || pos + frameSize > tagEnd) break;

      if (frameId === 'PIC') {
        const encoding = bytes[pos];
        const twoByte = encoding === 1 || encoding === 2;
        const picType = bytes[pos + 4];
        const descStart = pos + 5;
        const descEnd = findNullTerminator(
          bytes,
          descStart,
          pos + frameSize,
          twoByte
        );
        if (descEnd >= 0) {
          const imgStart = descEnd + (twoByte ? 2 : 1);
          if (imgStart < pos + frameSize) {
            const slice = bytes.slice(imgStart, pos + frameSize);
            const mime = detectImageMime(slice);
            if (mime) {
              const blob = new Blob([slice], {type: mime});
              if (picType === 3) return blob; // Front cover
              if (!fallbackBlob) fallbackBlob = blob;
            }
          }
        }
      }
      pos += frameSize;
    } else {
      if (pos + 10 > tagEnd) break;
      const frameId = String.fromCharCode(
        bytes[pos],
        bytes[pos + 1],
        bytes[pos + 2],
        bytes[pos + 3]
      );
      if (bytes[pos] === 0) break;
      const frameSize =
        version === 4
          ? readSynchsafeInt(bytes, pos + 4)
          : readUint32BE(bytes, pos + 4);
      pos += 10;
      if (frameSize <= 0 || pos + frameSize > tagEnd) break;

      if (frameId === 'APIC') {
        const frameEnd = pos + frameSize;
        const encoding = bytes[pos];
        const mimeEnd = findNullTerminator(bytes, pos + 1, frameEnd, false);
        if (mimeEnd > pos) {
          let mimeRaw = '';
          for (let i = pos + 1; i < mimeEnd; i++) {
            mimeRaw += String.fromCharCode(bytes[i]);
          }
          const picTypeOffset = mimeEnd + 1;
          if (picTypeOffset < frameEnd) {
            const picType = bytes[picTypeOffset];
            const twoByte = encoding === 1 || encoding === 2;
            const descStart = picTypeOffset + 1;
            const descEnd = findNullTerminator(
              bytes,
              descStart,
              frameEnd,
              twoByte
            );
            const imgStart =
              descEnd >= 0 ? descEnd + (twoByte ? 2 : 1) : descStart;
            if (imgStart < frameEnd) {
              const slice = bytes.slice(imgStart, frameEnd);
              const detected = detectImageMime(slice);
              const mime =
                detected ||
                (mimeRaw.startsWith('image/') ? mimeRaw.toLowerCase() : null);
              if (mime && detected) {
                const blob = new Blob([slice], {type: mime});
                if (picType === 3) return blob; // Front cover
                if (!fallbackBlob) fallbackBlob = blob;
              }
            }
          }
        }
      }
      pos += frameSize;
    }
  }

  return fallbackBlob;
}

function parseFlacCover(bytes: Uint8Array): Blob | null {
  if (bytes.length < 8) return null;
  if (
    bytes[0] !== 0x66 ||
    bytes[1] !== 0x4c ||
    bytes[2] !== 0x61 ||
    bytes[3] !== 0x43
  ) {
    return null; // "fLaC"
  }

  let pos = 4;
  let fallbackBlob: Blob | null = null;

  while (pos + 4 <= bytes.length) {
    const header = bytes[pos];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen =
      (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3];
    pos += 4;
    if (blockLen < 0 || pos + blockLen > bytes.length) break;

    if (blockType === 6 && blockLen >= 32) {
      let p = pos;
      const picType = readUint32BE(bytes, p);
      p += 4;
      const mimeLen = readUint32BE(bytes, p);
      p += 4;
      if (p + mimeLen + 4 > pos + blockLen) break;
      p += mimeLen;
      const descLen = readUint32BE(bytes, p);
      p += 4;
      if (p + descLen + 20 > pos + blockLen) break;
      p += descLen + 16; // width, height, depth, colors
      const dataLen = readUint32BE(bytes, p);
      p += 4;
      if (dataLen > 0 && p + dataLen <= pos + blockLen) {
        const slice = bytes.slice(p, p + dataLen);
        const mime = detectImageMime(slice);
        if (mime) {
          const blob = new Blob([slice], {type: mime});
          if (picType === 3) return blob;
          if (!fallbackBlob) fallbackBlob = blob;
        }
      }
    }

    pos += blockLen;
    if (isLast) break;
  }

  return fallbackBlob;
}

/**
 * Extracts embedded album artwork from audio file bytes (ID3v2 APIC/PIC or FLAC PICTURE),
 * acting as the web/hybrid counterpart to Android MediaMetadataRetriever.getEmbeddedPicture().
 */
export function extractEmbeddedAlbumCover(bytes: Uint8Array): Blob | null {
  if (!bytes || bytes.byteLength < 16) return null;
  try {
    return parseId3v2Cover(bytes) || parseFlacCover(bytes);
  } catch {
    return null;
  }
}

export function detectCoverMime(bytes: Uint8Array): string {
  return detectImageMime(bytes) || 'image/jpeg';
}

export async function saveAlbumCoverToGallery(
  coverUrl: string,
  title?: string
): Promise<SaveFileResult> {
  try {
    const res = await fetch(coverUrl);
    if (!res.ok) {
      return {ok: false, message: 'Не удалось подготовить обложку'};
    }
    const blob = await res.blob();
    const ext = extensionFromMime(blob.type || 'image/jpeg');
    const cleanTitle = (title || 'cover')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .trim()
      .slice(0, 48);
    const fileName = `${cleanTitle || 'cover'}_cover.${ext}`;
    const result = await saveBlobUniversal(blob, fileName);
    if (result.ok) {
      return {ok: true, message: 'Обложка сохранена в галерею'};
    }
    return result;
  } catch {
    return {ok: false, message: 'Не удалось сохранить обложку'};
  }
}
