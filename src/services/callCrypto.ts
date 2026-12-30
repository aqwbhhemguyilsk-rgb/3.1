import bigInt, {type BigInteger} from 'big-integer';

/**
 * Generates cryptographically strong random bytes in the browser / Android WebView.
 */
export function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  crypto.getRandomValues(out);
  return out;
}

/**
 * Safely normalizes Buffer / Uint8Array / ArrayBuffer / byte arrays to a clean Uint8Array view.
 */
export function toUint8Array(
  input: Uint8Array | Buffer | ArrayBuffer | ArrayLike<number>
): Uint8Array {
  if (input instanceof ArrayBuffer) {
    return new Uint8Array(input);
  }
  if (input instanceof Uint8Array) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  return Uint8Array.from(input);
}

// 1. Перевод Uint8Array / Buffer в BigInt (Big-Endian)
export function bytesToBigInt(bytes: Uint8Array): bigint {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return BigInt('0x' + (hex || '0'));
}

// 2. Перевод BigInt строго в Buffer / Uint8Array длиной ровно 256 байт (дополнение нулями слева)
export function bigIntTo256Bytes(num: bigint): Buffer {
  if (num < 0n) {
    throw new Error('DH value must be non-negative');
  }
  const hex = num.toString(16).padStart(512, '0'); // 512 hex-символов = ровно 256 байт
  if (hex.length > 512) {
    throw new Error(`DH value exceeds 256 bytes (hex length=${hex.length})`);
  }
  const out = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return Buffer.from(out);
}

// 3. Быстрое бинарное возведение в степень по модулю: (base ^ exp) % mod
export function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  if (mod <= 0n) {
    throw new Error('DH modulus must be positive');
  }
  let result = 1n;
  base = ((base % mod) + mod) % mod;
  while (exp > 0n) {
    if (exp % 2n === 1n) {
      result = (result * base) % mod;
    }
    exp = exp >> 1n;
    base = (base * base) % mod;
  }
  return result;
}

// 4. Вычисление keyFingerprint (последние 8 байт SHA-1(authKey) как signed int64 BigInt)
export async function computeKeyFingerprint(
  authKey256: Uint8Array
): Promise<BigInteger> {
  if (authKey256.byteLength !== 256) {
    throw new Error(
      `Invalid authKey length for keyFingerprint: expected 256 bytes, got ${authKey256.byteLength}`
    );
  }
  const keyCopy = new Uint8Array(authKey256);
  const sha1Buffer = await crypto.subtle.digest('SHA-1', keyCopy);
  const sha1Bytes = new Uint8Array(sha1Buffer);
  // Берём последние 8 байт (индексы 12..19) в little-endian
  const view = new DataView(sha1Bytes.buffer, 12, 8);
  const signedInt64 = view.getBigInt64(0, true); // true = little-endian
  // Конвертируем в big-integer, который ожидает GramJS для полей типа long
  return bigInt(signedInt64.toString());
}

export function toBuffer(bytes: Uint8Array): Buffer {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

export async function sha256(data: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(data);
  const digest = await crypto.subtle.digest('SHA-256', copy);
  return new Uint8Array(digest);
}

export async function sha1(data: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(data);
  const digest = await crypto.subtle.digest('SHA-1', copy);
  return new Uint8Array(digest);
}

export interface DhPair {
  aBytes: Uint8Array;
  aBigInt: bigint;
  gABytes: Buffer;
  gAHash: Buffer;
  p: bigint;
  g: bigint;
}

/**
 * Generates Diffie-Hellman private exponent `a` (mixed with server random),
 * public value `g^a mod p` (strictly 256 bytes), and `SHA-256(g^a)` (32 bytes)
 * for Telegram `phone.RequestCall` / `phone.AcceptCall` / `phone.ConfirmCall`.
 */
export async function generateDhPair(
  pBytes: Uint8Array,
  gInt: number,
  serverRandom: Uint8Array
): Promise<DhPair> {
  const cleanP = toUint8Array(pBytes);
  const cleanServerRandom = toUint8Array(serverRandom);

  const p = bytesToBigInt(cleanP);
  const g = BigInt(gInt);

  let aBytes = new Uint8Array(256);
  let aBigInt = 0n;
  let gABigInt = 0n;
  let gABytes: Buffer | null = null;

  for (let attempt = 0; attempt < 8; attempt++) {
    const localRand = randomBytes(256);
    aBytes = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      const srv =
        attempt === 0 && cleanServerRandom.length > 0
          ? cleanServerRandom[i % cleanServerRandom.length]
          : 0;
      aBytes[i] = localRand[i] ^ srv;
    }

    aBigInt = bytesToBigInt(aBytes);
    if (aBigInt <= 1n || aBigInt >= p - 1n) continue;
    gABigInt = modPow(g, aBigInt, p);
    if (
      gABigInt <= 1n ||
      gABigInt >= p - 1n ||
      gABigInt < TELEGRAM_DH_MIN_PUBLIC ||
      gABigInt > p - TELEGRAM_DH_MIN_PUBLIC
    ) {
      continue;
    }
    gABytes = bigIntTo256Bytes(gABigInt);
    break;
  }

  if (!gABytes) {
    throw new Error('Generated invalid g_a value for DH key exchange');
  }

  const gAHash = Buffer.from(
    await crypto.subtle.digest('SHA-256', new Uint8Array(gABytes))
  );

  return {aBytes, aBigInt, gABytes, gAHash, p, g};
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

// ==================== TELEGRAM MTPROTO DH SAFETY & VERIFICATION ====================

/** 2^2047 — нижняя граница для безопасного 2048-битного простого числа p в Telegram */
export const TELEGRAM_DH_MIN_P = 1n << 2047n;
/** 2^2048 — верхняя граница для безопасного 2048-битного простого числа p в Telegram */
export const TELEGRAM_DH_MAX_P = 1n << 2048n;
/** 2^(2048 - 64) — минимальное допустимое значение g_a / g_b */
export const TELEGRAM_DH_MIN_PUBLIC = 1n << (2048n - 64n);
/** Официальный размер таблицы эмодзи Telegram для верификации звонков */
export const TELEGRAM_EMOJI_FINGERPRINT_COUNT = 333;

const ALLOWED_TELEGRAM_G = new Set([2, 3, 4, 5, 6, 7]);

/**
 * Проверяет простоту большого числа тестом Миллера–Рабина.
 * Используется для проверки p и (p - 1) / 2 согласно спецификации Telegram MTProto.
 */
export function isProbablePrime(n: bigint, rounds = 16): boolean {
  if (n < 2n) return false;
  const smallPrimes = [
    2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n, 43n, 47n,
  ];
  for (const sp of smallPrimes) {
    if (n === sp) return true;
    if (n % sp === 0n) return false;
  }

  let d = n - 1n;
  let s = 0;
  while ((d & 1n) === 0n) {
    d >>= 1n;
    s++;
  }

  const fixedBases = [
    2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n, 43n, 47n, 53n,
  ];
  const totalRounds = Math.max(1, Math.min(rounds, fixedBases.length));

  for (let i = 0; i < totalRounds; i++) {
    const a = fixedBases[i];
    if (a >= n - 1n) continue;
    let x = modPow(a, d, n);
    if (x === 1n || x === n - 1n) continue;

    let passed = false;
    for (let r = 1; r < s; r++) {
      x = (x * x) % n;
      if (x === n - 1n) {
        passed = true;
        break;
      }
      if (x === 1n) return false;
    }
    if (!passed) return false;
  }

  return true;
}

export interface DhValidationResult {
  ok: boolean;
  reason?: string;
}

/**
 * Кэш уже проверенных пар (pHex:g), чтобы не повторять тяжёлый тест простоты
 * при каждом звонке с одной и той же конфигурацией MTProto DH.
 */
const verifiedDhConfigCache = new Map<string, DhValidationResult>();

/**
 * Полная проверка параметров p и g из messages.getDhConfig по правилам Telegram:
 * https://core.telegram.org/api/end-to-end
 */
export function validateDhConfigParams(
  pBytes: Uint8Array,
  gInt: number,
  options?: {checkPrimality?: boolean}
): DhValidationResult {
  const cleanP = toUint8Array(pBytes);
  if (cleanP.byteLength !== 256) {
    return {ok: false, reason: 'invalid_p_length'};
  }
  if (!Number.isInteger(gInt) || !ALLOWED_TELEGRAM_G.has(gInt)) {
    return {ok: false, reason: 'invalid_g'};
  }

  const p = bytesToBigInt(cleanP);
  if (p <= TELEGRAM_DH_MIN_P || p >= TELEGRAM_DH_MAX_P) {
    return {ok: false, reason: 'p_out_of_range'};
  }
  if ((p & 1n) === 0n) {
    return {ok: false, reason: 'p_not_odd'};
  }

  // Проверка квадратичного вычета для g по спецификации Telegram
  switch (gInt) {
    case 2:
      if (p % 8n !== 7n) return {ok: false, reason: 'g2_residue_mismatch'};
      break;
    case 3:
      if (p % 3n !== 2n) return {ok: false, reason: 'g3_residue_mismatch'};
      break;
    case 4:
      break;
    case 5: {
      const m = p % 5n;
      if (m !== 1n && m !== 4n) {
        return {ok: false, reason: 'g5_residue_mismatch'};
      }
      break;
    }
    case 6: {
      const m = p % 24n;
      if (m !== 19n && m !== 23n) {
        return {ok: false, reason: 'g6_residue_mismatch'};
      }
      break;
    }
    case 7: {
      const m = p % 7n;
      if (m !== 3n && m !== 5n && m !== 6n) {
        return {ok: false, reason: 'g7_residue_mismatch'};
      }
      break;
    }
    default:
      return {ok: false, reason: 'invalid_g'};
  }

  const checkPrimality = options?.checkPrimality ?? true;
  if (!checkPrimality) {
    return {ok: true};
  }

  const cacheKey = `${p.toString(16)}:${gInt}`;
  const cached = verifiedDhConfigCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  let result: DhValidationResult;
  if (!isProbablePrime(p, 4)) {
    result = {ok: false, reason: 'p_not_prime'};
  } else if (!isProbablePrime((p - 1n) >> 1n, 4)) {
    result = {ok: false, reason: 'q_not_prime'};
  } else {
    result = {ok: true};
  }

  if (verifiedDhConfigCache.size > 16) {
    verifiedDhConfigCache.clear();
  }
  verifiedDhConfigCache.set(cacheKey, result);
  return result;
}

/**
 * Проверка публичного DH-значения g_a или g_b по требованиям безопасности Telegram:
 *   1 < gValue < p - 1
 *   2^(2048-64) <= gValue <= p - 2^(2048-64)
 */
export function validateDhPublicValue(
  gValueBytes: Uint8Array,
  p: bigint
): DhValidationResult {
  const clean = toUint8Array(gValueBytes);
  if (clean.byteLength === 0 || clean.byteLength > 256) {
    return {ok: false, reason: 'invalid_public_length'};
  }
  if (p <= TELEGRAM_DH_MIN_P || p >= TELEGRAM_DH_MAX_P) {
    return {ok: false, reason: 'invalid_modulus'};
  }
  const value = bytesToBigInt(clean);
  if (value <= 1n || value >= p - 1n) {
    return {ok: false, reason: 'public_trivial'};
  }
  const upperBound = p - TELEGRAM_DH_MIN_PUBLIC;
  if (value < TELEGRAM_DH_MIN_PUBLIC || value > upperBound) {
    return {ok: false, reason: 'public_out_of_safe_range'};
  }
  return {ok: true};
}

/**
 * Вычисляет общий 256-байтный ключ звонка authKey = peerPublic^privateExponent mod p
 * с обязательной проверкой безопасности peerPublic.
 */
export function computeCallSharedAuthKey(
  peerPublicBytes: Uint8Array,
  privateExponent: bigint,
  p: bigint
): Uint8Array {
  const check = validateDhPublicValue(peerPublicBytes, p);
  if (!check.ok) {
    throw new Error(`Unsafe peer DH public value: ${check.reason}`);
  }
  if (privateExponent <= 1n || privateExponent >= p - 1n) {
    throw new Error('Invalid DH private exponent');
  }
  const peerPublic = bytesToBigInt(toUint8Array(peerPublicBytes));
  const shared = modPow(peerPublic, privateExponent, p);
  if (shared <= 1n || shared >= p - 1n) {
    throw new Error('Computed degenerate DH shared key');
  }
  return new Uint8Array(bigIntTo256Bytes(shared));
}

/**
 * Вычисляет 4 индекса эмодзи верификации звонка по официальной формуле Telegram:
 *   hash = SHA-256(authKey[256] || g_a[256])
 *   4 последовательных 64-битных big-endian числа, маска 0x7fffffffffffffff, % tableSize
 */
export async function computeCallEmojiFingerprintIndices(
  authKey256: Uint8Array,
  gA256: Uint8Array,
  tableSize = TELEGRAM_EMOJI_FINGERPRINT_COUNT
): Promise<[number, number, number, number]> {
  const key = toUint8Array(authKey256);
  const gA = toUint8Array(gA256);
  if (key.byteLength !== 256) {
    throw new Error(`Expected 256-byte authKey, got ${key.byteLength}`);
  }
  if (gA.byteLength !== 256) {
    throw new Error(`Expected 256-byte g_a, got ${gA.byteLength}`);
  }
  if (!Number.isInteger(tableSize) || tableSize <= 0) {
    throw new Error(`Invalid emoji table size: ${tableSize}`);
  }

  const combined = new Uint8Array(512);
  combined.set(key, 0);
  combined.set(gA, 256);

  const digest = await sha256(combined);
  const view = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  const mod = BigInt(tableSize);
  const mask = 0x7fffffffffffffffn;

  const indices: number[] = [];
  for (let i = 0; i < 4; i++) {
    const chunk = view.getBigUint64(i * 8, false) & mask;
    indices.push(Number(chunk % mod));
  }

  return [indices[0], indices[1], indices[2], indices[3]];
}
