import { describe, expect, test } from 'vitest';
import { isSealed, newDataKey, newRecoveryCode, normalizeRecoveryCode, open, seal, unwrapDataKey, wrapDataKey, WrongSecretError } from './crypto';

// Fewer PBKDF2 rounds keep the tests quick; the app uses PBKDF2_ITERATIONS.
const FAST = 1_000;

describe('record encryption', () => {
  test('a sealed record opens with the same key and shows nothing readable', async () => {
    const key = await newDataKey();
    const record = { name: 'TEST Rahman', studentId: '999000401', notes: 'CT on Sunday' };
    const sealed = await seal(key, record);
    expect(isSealed(sealed)).toBe(true);
    expect(JSON.stringify(sealed)).not.toMatch(/Rahman|999000401|Sunday/);
    expect(await open(key, sealed)).toEqual(record);
    // A fresh IV each time: the same record never looks the same twice.
    expect((await seal(key, record)).ct).not.toBe(sealed.ct);
  });

  test("another student's key can't open it", async () => {
    const sealed = await seal(await newDataKey(), { a: 1 });
    await expect(open(await newDataKey(), sealed)).rejects.toThrow();
  });
});

describe('the data key, locked with the password and the recovery code', () => {
  test('both secrets unlock the same key; a wrong one is refused plainly', async () => {
    const key = await newDataKey();
    const code = newRecoveryCode();
    const byPassword = await wrapDataKey(key, 'test only password river', FAST);
    const byCode = await wrapDataKey(key, code, FAST);
    const sealed = await seal(key, { hello: 'world' });
    expect(await open(await unwrapDataKey(byPassword, 'test only password river'), sealed)).toEqual({ hello: 'world' });
    expect(await open(await unwrapDataKey(byCode, code), sealed)).toEqual({ hello: 'world' });
    await expect(unwrapDataKey(byPassword, 'wrong password')).rejects.toBeInstanceOf(WrongSecretError);
    // The wrapped form holds no copy of the key or the secret.
    expect(JSON.stringify(byPassword)).not.toContain('test only password river');
  });

  test('an unlocked copy kept on the device cannot be exported', async () => {
    const key = await newDataKey();
    const w = await wrapDataKey(key, 'test only password river', FAST);
    const deviceCopy = await unwrapDataKey(w, 'test only password river');
    await expect(crypto.subtle.exportKey('raw', deviceCopy)).rejects.toThrow();
  });
});

describe('recovery codes', () => {
  test('25 characters in groups of five, easy to type back', () => {
    const c = newRecoveryCode();
    expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){4}$/);
    expect(new Set(Array.from({ length: 50 }, newRecoveryCode)).size).toBe(50);
    expect(normalizeRecoveryCode(` ${c.toLowerCase().replace(/-/g, ' ')} `)).toBe(c);
    expect(normalizeRecoveryCode('o1il-')).toBe('0111');
  });
});
