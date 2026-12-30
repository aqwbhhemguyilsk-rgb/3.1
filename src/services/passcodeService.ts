const STORAGE_KEY = 'luna_passcode_lock_v1';
const LOCKOUT_STORAGE_KEY = 'luna_passcode_lockout_v1';
const PBKDF2_ITERATIONS = 100_000;
const MAX_ATTEMPTS_BEFORE_LOCK = 5;

export type AutoLockSeconds = 0 | 60 | 300 | 900 | 3600 | -1;
export type PinLength = 4 | 6;

export interface PasscodeConfig {
  enabled: boolean;
  salt: string;
  hash: string;
  autoLockSec: AutoLockSeconds;
  pinLength?: PinLength;
  version?: 1 | 2; // 1 = legacy SHA-256, 2 = PBKDF2-HMAC-SHA256
  iterations?: number;
}

export interface PasscodeLockoutState {
  failedAttempts: number;
  lockUntilMs: number;
}

export const AUTO_LOCK_OPTIONS: Array<{value: AutoLockSeconds; label: string}> = [
  {value: 0, label: 'Сразу при сворачивании'},
  {value: 60, label: 'Через 1 минуту'},
  {value: 300, label: 'Через 5 минут'},
  {value: 900, label: 'Через 15 минут'},
  {value: 3600, label: 'Через 1 час'},
  {value: -1, label: 'Не блокировать автоматически'},
];

const DEFAULT_CONFIG: PasscodeConfig = {
  enabled: false,
  salt: '',
  hash: '',
  autoLockSec: 0,
  pinLength: 4,
  version: 2,
  iterations: PBKDF2_ITERATIONS,
};

// In-memory AES-GCM key derived from the verified PIN (never persisted to storage)
let activeVaultKey: CryptoKey | null = null;

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.replace(/[^0-9a-f]/gi, '');
  const len = Math.floor(clean.length / 2);
  const buf = new ArrayBuffer(len);
  const out = new Uint8Array(buf);
  for (let i = 0; i < len; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function generateSalt(byteLength = 16): string {
  const buf = new Uint8Array(byteLength);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < buf.length; i += 1) {
      buf[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(buf);
}

// Constant-time string comparison to avoid timing leaks
function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function legacyHashPinSha256(pin: string, salt: string): Promise<string> {
  const input = `luna-pin-v1:${salt}:${pin}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return bytesToHex(new Uint8Array(digest));
  }
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

async function hashPinPbkdf2(
  pin: string,
  saltHex: string,
  iterations = PBKDF2_ITERATIONS
): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return legacyHashPinSha256(pin, saltHex);
  }
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(`luna-pin-v2:${pin}`),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBytes(saltHex),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

async function deriveVaultKeyFromPin(pin: string, saltHex: string): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  try {
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(`luna-vault-v1:${pin}`),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: hexToBytes(saltHex),
        iterations: PBKDF2_ITERATIONS,
        hash: 'SHA-256',
      },
      keyMaterial,
      {name: 'AES-GCM', length: 256},
      false,
      ['encrypt', 'decrypt']
    );
  } catch {
    return null;
  }
}

export async function encryptWithActiveVaultKey(plaintext: string): Promise<string | null> {
  if (!activeVaultKey || typeof crypto === 'undefined' || !crypto.subtle) return null;
  try {
    const iv = new Uint8Array(new ArrayBuffer(12));
    crypto.getRandomValues(iv);
    const encoded = new TextEncoder().encode(plaintext);
    const cipherBuf = await crypto.subtle.encrypt(
      {name: 'AES-GCM', iv},
      activeVaultKey,
      encoded
    );
    return `enc1:${bytesToHex(iv)}:${bytesToHex(new Uint8Array(cipherBuf))}`;
  } catch {
    return null;
  }
}

export async function decryptWithActiveVaultKey(payload: string): Promise<string | null> {
  if (!activeVaultKey || !payload.startsWith('enc1:') || typeof crypto === 'undefined' || !crypto.subtle) {
    return null;
  }
  try {
    const [, ivHex, dataHex] = payload.split(':');
    if (!ivHex || !dataHex) return null;
    const plainBuf = await crypto.subtle.decrypt(
      {name: 'AES-GCM', iv: hexToBytes(ivHex)},
      activeVaultKey,
      hexToBytes(dataHex)
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return null;
  }
}

export function clearActiveVaultKey(): void {
  activeVaultKey = null;
}

export function loadPasscodeLockoutState(): PasscodeLockoutState {
  if (typeof localStorage === 'undefined') {
    return {failedAttempts: 0, lockUntilMs: 0};
  }
  try {
    const raw = localStorage.getItem(LOCKOUT_STORAGE_KEY);
    if (!raw) return {failedAttempts: 0, lockUntilMs: 0};
    const parsed = JSON.parse(raw) as Partial<PasscodeLockoutState>;
    const failedAttempts =
      typeof parsed.failedAttempts === 'number' && Number.isFinite(parsed.failedAttempts)
        ? Math.max(0, Math.floor(parsed.failedAttempts))
        : 0;
    const lockUntilMs =
      typeof parsed.lockUntilMs === 'number' && Number.isFinite(parsed.lockUntilMs)
        ? Math.max(0, Math.floor(parsed.lockUntilMs))
        : 0;
    return {failedAttempts, lockUntilMs};
  } catch {
    return {failedAttempts: 0, lockUntilMs: 0};
  }
}

function savePasscodeLockoutState(state: PasscodeLockoutState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LOCKOUT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export function resetPasscodeLockout(): void {
  savePasscodeLockoutState({failedAttempts: 0, lockUntilMs: 0});
}

export function getPasscodeCooldownRemainingSec(): number {
  const {lockUntilMs} = loadPasscodeLockoutState();
  if (lockUntilMs <= Date.now()) return 0;
  return Math.ceil((lockUntilMs - Date.now()) / 1000);
}

/**
 * Records a failed PIN attempt and applies persistent exponential-backoff cooldown.
 * Survives page reloads so brute-forcing is meaningfully throttled.
 */
export function recordFailedPasscodeAttempt(): {
  failedAttempts: number;
  cooldownSec: number;
} {
  const prev = loadPasscodeLockoutState();
  const failedAttempts = prev.failedAttempts + 1;
  let cooldownSec = 0;

  if (failedAttempts >= MAX_ATTEMPTS_BEFORE_LOCK) {
    const tier = Math.min(3, failedAttempts - MAX_ATTEMPTS_BEFORE_LOCK);
    cooldownSec = [30, 60, 120, 300][tier] ?? 300;
  }

  savePasscodeLockoutState({
    failedAttempts,
    lockUntilMs: cooldownSec > 0 ? Date.now() + cooldownSec * 1000 : 0,
  });

  return {failedAttempts, cooldownSec};
}

export function loadPasscodeConfig(): PasscodeConfig {
  if (typeof localStorage === 'undefined') return {...DEFAULT_CONFIG};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {...DEFAULT_CONFIG};
    const parsed = JSON.parse(raw) as Partial<PasscodeConfig>;
    const allowed: AutoLockSeconds[] = [0, 60, 300, 900, 3600, -1];
    const autoLockSec = allowed.includes(parsed.autoLockSec as AutoLockSeconds)
      ? (parsed.autoLockSec as AutoLockSeconds)
      : 0;
    const pinLength: PinLength = parsed.pinLength === 6 ? 6 : 4;
    const version: 1 | 2 = parsed.version === 2 ? 2 : 1;
    const iterations =
      typeof parsed.iterations === 'number' && parsed.iterations >= 10_000
        ? Math.floor(parsed.iterations)
        : PBKDF2_ITERATIONS;
    return {
      enabled: Boolean(parsed.enabled && parsed.salt && parsed.hash),
      salt: typeof parsed.salt === 'string' ? parsed.salt : '',
      hash: typeof parsed.hash === 'string' ? parsed.hash : '',
      autoLockSec,
      pinLength,
      version,
      iterations,
    };
  } catch {
    return {...DEFAULT_CONFIG};
  }
}

function savePasscodeConfig(cfg: PasscodeConfig): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

export function isPasscodeEnabled(): boolean {
  return loadPasscodeConfig().enabled;
}

export async function setPasscodePin(
  pin: string,
  autoLockSec?: AutoLockSeconds
): Promise<PasscodeConfig> {
  if (!/^\d{4}$/.test(pin) && !/^\d{6}$/.test(pin)) {
    throw new Error('Код-пароль должен состоять из 4 или 6 цифр');
  }
  const current = loadPasscodeConfig();
  const salt = generateSalt(16);
  const hash = await hashPinPbkdf2(pin, salt, PBKDF2_ITERATIONS);
  activeVaultKey = await deriveVaultKeyFromPin(pin, salt);
  resetPasscodeLockout();
  const next: PasscodeConfig = {
    enabled: true,
    salt,
    hash,
    autoLockSec: autoLockSec ?? current.autoLockSec,
    pinLength: pin.length === 6 ? 6 : 4,
    version: 2,
    iterations: PBKDF2_ITERATIONS,
  };
  savePasscodeConfig(next);
  return next;
}

export async function verifyPasscodePin(pin: string): Promise<boolean> {
  const cfg = loadPasscodeConfig();
  if (!cfg.enabled || !cfg.salt || !cfg.hash) return true;
  const expectedLen = cfg.pinLength === 6 ? 6 : 4;
  if (pin.length !== expectedLen || !/^\d+$/.test(pin)) return false;

  if (cfg.version === 2) {
    const computed = await hashPinPbkdf2(
      pin,
      cfg.salt,
      cfg.iterations || PBKDF2_ITERATIONS
    );
    const ok = timingSafeEqualHex(computed, cfg.hash);
    if (ok) {
      resetPasscodeLockout();
      activeVaultKey = await deriveVaultKeyFromPin(pin, cfg.salt);
    }
    return ok;
  }

  // Legacy SHA-256 verification with transparent upgrade to PBKDF2 on match
  const legacyComputed = await legacyHashPinSha256(pin, cfg.salt);
  const ok = timingSafeEqualHex(legacyComputed, cfg.hash);
  if (ok) {
    resetPasscodeLockout();
    const newSalt = generateSalt(16);
    const upgradedHash = await hashPinPbkdf2(pin, newSalt, PBKDF2_ITERATIONS);
    savePasscodeConfig({
      ...cfg,
      salt: newSalt,
      hash: upgradedHash,
      version: 2,
      iterations: PBKDF2_ITERATIONS,
    });
    activeVaultKey = await deriveVaultKeyFromPin(pin, newSalt);
  }
  return ok;
}

export function updatePasscodeAutoLock(autoLockSec: AutoLockSeconds): PasscodeConfig {
  const current = loadPasscodeConfig();
  const next: PasscodeConfig = {...current, autoLockSec};
  savePasscodeConfig(next);
  return next;
}

export function disablePasscode(): PasscodeConfig {
  clearActiveVaultKey();
  resetPasscodeLockout();
  const next: PasscodeConfig = {...DEFAULT_CONFIG};
  savePasscodeConfig(next);
  return next;
}
