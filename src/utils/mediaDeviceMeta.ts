export interface ExtractedDeviceMeta {
  device: string | null;
  make: string | null;
  model: string | null;
  software: string | null;
  lens: string | null;
  capturedAt: string | null;
  note: string | null;
}

function readAscii(view: DataView, start: number, len: number): string {
  let out = '';
  const end = Math.min(view.byteLength, start + len);
  for (let i = start; i < end; i++) {
    const b = view.getUint8(i);
    if (b === 0) break;
    if (b >= 32 && b <= 126) out += String.fromCharCode(b);
  }
  return out.trim();
}

function parseExifTiff(buffer: ArrayBuffer, tiffStart: number, maxLen: number): Partial<ExtractedDeviceMeta> {
  const result: Partial<ExtractedDeviceMeta> = {};
  if (tiffStart + 8 > buffer.byteLength) return result;
  const view = new DataView(buffer, tiffStart, Math.min(maxLen, buffer.byteLength - tiffStart));
  const bom = view.getUint16(0, false);
  const le = bom === 0x4949;
  if (!le && bom !== 0x4d4d) return result;
  if (view.getUint16(2, le) !== 42) return result;
  const ifd0Offset = view.getUint32(4, le);

  const readIfd = (offset: number, isSubExif = false) => {
    if (offset + 2 > view.byteLength) return;
    const count = view.getUint16(offset, le);
    for (let i = 0; i < count; i++) {
      const entryOff = offset + 2 + i * 12;
      if (entryOff + 12 > view.byteLength) break;
      const tag = view.getUint16(entryOff, le);
      const type = view.getUint16(entryOff + 2, le);
      const num = view.getUint32(entryOff + 4, le);
      const valOff = entryOff + 8;

      if (tag === 0x8769 && !isSubExif) {
        const subOff = view.getUint32(valOff, le);
        readIfd(subOff, true);
        continue;
      }

      if (type !== 2 || num === 0) continue; // ASCII string
      const strPos = num <= 4 ? valOff : view.getUint32(valOff, le);
      if (strPos + Math.min(num, 128) > view.byteLength) continue;
      const value = readAscii(view, strPos, Math.min(num, 128));
      if (!value) continue;

      if (tag === 0x010f) result.make = value;
      else if (tag === 0x0110) result.model = value;
      else if (tag === 0x0131) result.software = value;
      else if (tag === 0x9003) result.capturedAt = value;
      else if (tag === 0xa434) result.lens = value;
    }
  };

  readIfd(ifd0Offset, false);
  return result;
}

function parseJpegExif(bytes: Uint8Array): Partial<ExtractedDeviceMeta> {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return {};
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 4 < bytes.length) {
    const marker = view.getUint16(offset, false);
    if ((marker & 0xff00) !== 0xff00) break;
    if (marker === 0xffda || marker === 0xffd9) break;
    const segLen = view.getUint16(offset + 2, false);
    if (segLen < 2 || offset + 2 + segLen > bytes.length) break;

    if (marker === 0xffe1 && segLen >= 14) {
      const sig = readAscii(view, offset + 4, 6);
      if (sig === 'Exif') {
        const exifBuf = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(exifBuf).set(bytes);
        return parseExifTiff(exifBuf, offset + 10, segLen - 8);
      }
    }
    offset += 2 + segLen;
  }
  return {};
}

function findAsciiTag(text: string, patterns: RegExp[]): string | null {
  for (const re of patterns) {
    const m = text.match(re);
    const hit = m?.[1]?.replace(/[\x00-\x1f]+/g, ' ').trim();
    if (hit && hit.length >= 2 && hit.length <= 64) {
      return hit;
    }
  }
  return null;
}

function parseContainerStrings(bytes: Uint8Array): Partial<ExtractedDeviceMeta> {
  const limit = Math.min(bytes.length, 262144);
  let str = '';
  for (let i = 0; i < limit; i++) {
    const b = bytes[i];
    str += b >= 32 && b <= 126 ? String.fromCharCode(b) : ' ';
  }

  const make = findAsciiTag(str, [
    /com\.apple\.quicktime\.make\s*[:=]?\s*([A-Za-z][A-Za-z0-9 _-]{1,32})/,
    /\b(Apple|Samsung|Xiaomi|Google|Huawei|OnePlus|OPPO|vivo|Realme|Sony|Motorola|Nothing|Honor)\b/,
  ]);
  const model = findAsciiTag(str, [
    /com\.apple\.quicktime\.model\s*[:=]?\s*([A-Za-z0-9][A-Za-z0-9 _.,()+-]{1,40})/,
    /\b(iPhone\s*\d{0,2}\s*(?:Pro\s*Max|Pro|Plus|Mini|e|Air)?)\b/i,
    /\b(SM-[A-Z]\d{3,4}[A-Z0-9]?)\b/,
    /\b(Pixel\s*\d{1,2}\s*(?:Pro\s*XL|Pro|a)?)\b/i,
    /\b(iPad\s*(?:Pro|Air|Mini)?\s*[A-Za-z0-9]*)\b/i,
  ]);
  const software = findAsciiTag(str, [
    /com\.apple\.quicktime\.software\s*[:=]?\s*([0-9A-Za-z._ -]{2,32})/,
    /\b(Lavf\d+\.\d+\.\d+)\b/,
    /\b(libopus\s*[0-9.]*)\b/i,
    /\b(Android\s*\d{1,2}(?:\.\d)?)\b/i,
    /\b(iOS\s*\d{1,2}(?:\.\d)?)\b/i,
  ]);

  return { make, model, software };
}

export function extractDeviceMetadataFromBytes(
  bytes: Uint8Array,
  mediaType?: string
): ExtractedDeviceMeta {
  const isJpeg = bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8;
  const exif = isJpeg ? parseJpegExif(bytes) : {};
  const fallback = !exif.make && !exif.model ? parseContainerStrings(bytes) : {};

  const make = exif.make || fallback.make || null;
  const model = exif.model || fallback.model || null;
  const software = exif.software || fallback.software || null;
  const lens = exif.lens || null;
  const capturedAt = exif.capturedAt || null;

  let device: string | null = null;
  if (make && model) {
    device = model.toLowerCase().startsWith(make.toLowerCase()) ? model : `${make} ${model}`;
  } else if (model) {
    device = model;
  } else if (make) {
    device = make;
  }

  let note: string | null = null;
  if (!device) {
    if (mediaType === 'photo') {
      note = 'Не указано (Telegram удаляет EXIF при отправке фото не файлом)';
    } else if (mediaType === 'voice') {
      note = 'Устройство не сохраняется в голосовых сообщениях Telegram';
    } else {
      note = 'Устройство не указано в контейнере файла (удалено Telegram)';
    }
  }

  return { device, make, model, software, lens, capturedAt, note };
}
