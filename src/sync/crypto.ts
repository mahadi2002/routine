/**
 * End-to-end encryption of a student's synced records (update 2). Each account has one random data key
 * (AES-GCM, 256 bits). The server only ever holds it wrapped: once with a key derived from the account password, and
 * once with a key derived from a recovery code the student saves at setup. Records leave the device encrypted, so the
 * server (and anyone who reads its database) sees only ciphertext. Uses WebCrypto only: no DOM or React.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();
/**
 * OWASP's 2023 figure for PBKDF2-HMAC-SHA256. Test builds may set fewer (VITE_KDF_ITERATIONS) so the end-to-end tests
 * run quickly; each wrapped key records its own count, so keys made either way keep opening.
 */
export const PBKDF2_ITERATIONS = Number(import.meta.env?.VITE_KDF_ITERATIONS) || 600_000;

export interface WrappedKey {
  kdf: 'pbkdf2-sha256';
  iterations: number;
  salt: string;
  iv: string;
  key: string;
}

/** An encrypted record body, as stored in records.data. */
export interface Sealed {
  e: 1;
  iv: string;
  ct: string;
}

const b64 = (bytes: ArrayBuffer | Uint8Array) => {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** A new data key. Extractable, so it can be wrapped; keep only non-extractable copies on the device. */
export function newDataKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

async function wrappingKey(secret: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
}

/** The data key as base64, for the copy kept for recovery by email. Needs an extractable key. */
export async function exportDataKey(dataKey: CryptoKey): Promise<string> {
  return b64(await crypto.subtle.exportKey('raw', dataKey));
}

/** A data key from its base64 form. Extractable, so a new password can lock it. */
export function importDataKey(raw: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', unb64(raw), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

/** Locks the data key with a secret (the password, or the recovery code). */
export async function wrapDataKey(dataKey: CryptoKey, secret: string, iterations = PBKDF2_ITERATIONS): Promise<WrappedKey> {
  const salt = random(16);
  const iv = random(12);
  const kek = await wrappingKey(secret, salt, iterations);
  const key = await crypto.subtle.wrapKey('raw', dataKey, kek, { name: 'AES-GCM', iv });
  return { kdf: 'pbkdf2-sha256', iterations, salt: b64(salt), iv: b64(iv), key: b64(key) };
}

/** Unlocks the data key; throws WrongSecretError for a wrong password or code. */
export async function unwrapDataKey(w: WrappedKey, secret: string, extractable = false): Promise<CryptoKey> {
  const kek = await wrappingKey(secret, unb64(w.salt), w.iterations);
  try {
    return await crypto.subtle.unwrapKey('raw', unb64(w.key), kek, { name: 'AES-GCM', iv: unb64(w.iv) }, { name: 'AES-GCM', length: 256 }, extractable, ['encrypt', 'decrypt']);
  } catch {
    throw new WrongSecretError();
  }
}

export class WrongSecretError extends Error {
  constructor() {
    super('That password or recovery code doesn’t unlock your data.');
  }
}

export async function seal(dataKey: CryptoKey, value: unknown): Promise<Sealed> {
  const iv = random(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, dataKey, enc.encode(JSON.stringify(value)));
  return { e: 1, iv: b64(iv), ct: b64(ct) };
}

export async function open<T = unknown>(dataKey: CryptoKey, s: Sealed): Promise<T> {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(s.iv) }, dataKey, unb64(s.ct));
  return JSON.parse(dec.decode(plain)) as T;
}

export const isSealed = (v: unknown): v is Sealed => !!v && typeof v === 'object' && (v as Sealed).e === 1 && typeof (v as Sealed).ct === 'string';

/** Crockford base32 without I, L, O, U: easy to read aloud and type. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A recovery code: 25 random characters (125 bits) in groups of five, e.g. "8F3KQ-…". */
export function newRecoveryCode(): string {
  const chars = [...random(25)].map((b) => ALPHABET[b % 32]).join('');
  return chars.match(/.{5}/g)!.join('-');
}

/** A typed recovery code in its canonical form: case, spaces and dashes don't matter; O→0, I/L→1. */
export function normalizeRecoveryCode(typed: string): string {
  const c = typed.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return (c.match(/.{1,5}/g) ?? []).join('-');
}
