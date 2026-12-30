/**
 * ByteBuf (Buffer-style subarray view semantics over Uint8Array), CRC32C (Castagnoli),
 * and browser-native gzip compress/decompress helpers for Telegram tgcalls P2P signaling.
 */

export class ByteBuf extends Uint8Array {
  static alloc(size: number): ByteBuf {
    return new ByteBuf(size);
  }

  static wrap(source: ArrayLike<number> | ArrayBufferLike): ByteBuf {
    return new ByteBuf(source as ArrayLike<number>);
  }

  static concat(list: Uint8Array[]): ByteBuf {
    let total = 0;
    for (const item of list) {
      total += item.length;
    }
    const result = new ByteBuf(total);
    let offset = 0;
    for (const item of list) {
      result.set(item, offset);
      offset += item.length;
    }
    return result;
  }

  private view(): DataView {
    return new DataView(this.buffer, this.byteOffset, this.byteLength);
  }

  readUInt16BE(offset: number): number {
    return this.view().getUint16(offset, false);
  }

  readUInt32BE(offset: number): number {
    return this.view().getUint32(offset, false);
  }

  readUInt32LE(offset: number): number {
    return this.view().getUint32(offset, true);
  }

  writeUInt16BE(value: number, offset: number): number {
    this.view().setUint16(offset, value, false);
    return offset + 2;
  }

  writeUInt32BE(value: number, offset: number): number {
    this.view().setUint32(offset, value, false);
    return offset + 4;
  }

  writeUInt32LE(value: number, offset: number): number {
    this.view().setUint32(offset, value, true);
    return offset + 4;
  }

  override slice(start?: number, end?: number): ByteBuf {
    const sub = this.subarray(start, end);
    return new ByteBuf(sub.buffer, sub.byteOffset, sub.byteLength);
  }

  copy(
    target: Uint8Array,
    targetStart = 0,
    sourceStart = 0,
    sourceEnd = this.length
  ): number {
    const sub = this.subarray(sourceStart, sourceEnd);
    target.set(sub, targetStart);
    return sub.length;
  }

  equals(other: Uint8Array): boolean {
    if (this.length !== other.length) {
      return false;
    }
    let diff = 0;
    for (let i = 0; i < this.length; ++i) {
      diff |= this[i] ^ other[i];
    }
    return diff === 0;
  }
}

function makeTable(polynomial: number): Uint32Array {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? polynomial ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
}

let crc32cTable: Uint32Array | undefined;

export function crc32c(data: Uint8Array): number {
  const table = (crc32cTable ??= makeTable(0x82f63b78));
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = (crc >>> 8) ^ table[(crc & 0xff) ^ data[i]];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export const P2P_SIGNALING_MAX_INFLATED_BYTES = 2 * 1024 * 1024;

export function isGzip(data: Uint8Array): boolean {
  return data.length >= 2 && data[0] === 0x1f && data[1] === 0x8b;
}

function concatUint8(chunks: Uint8Array[], totalLength: number): Uint8Array {
  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Compresses bytes using browser-native CompressionStream('gzip').
 * Falls back to raw bytes if CompressionStream is unavailable.
 */
export async function gzipCompress(data: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') {
    return data;
  }
  const stream = new CompressionStream('gzip');
  const writer = stream.writable.getWriter();
  const copy = new Uint8Array(data);
  void writer.write(copy).then(() => writer.close());

  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  return concatUint8(chunks, total);
}

/**
 * Decompresses gzip bytes using browser-native DecompressionStream('gzip'),
 * enforcing a max output size cap to avoid zip bombs.
 */
export async function gzipDecompress(
  data: Uint8Array,
  maxBytes = P2P_SIGNALING_MAX_INFLATED_BYTES
): Promise<Uint8Array> {
  if (!isGzip(data)) {
    return data;
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream (gzip) недоступен в этом браузере/WebView');
  }
  const stream = new DecompressionStream('gzip');
  const writer = stream.writable.getWriter();
  const copy = new Uint8Array(data);
  void writer.write(copy).then(() => writer.close());

  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      void reader.cancel();
      throw new Error('Распакованный signaling-пакет превысил допустимый размер');
    }
    chunks.push(value);
  }
  return concatUint8(chunks, total);
}
