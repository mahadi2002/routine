import { describe, expect, test } from 'vitest';
import { pushRequest, vapidAuthorization, vapidKey } from '../functions/push-send/vapid';

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');

/** The push-send function's signing: the token push services check (RFC 8292). */
describe('VAPID', () => {
  test('a token for the push service’s origin, signed with the private key, verifiable with the public one', async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const pub = b64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
    const d = (await crypto.subtle.exportKey('jwk', pair.privateKey)).d!;
    const now = Date.parse('2026-11-03T06:00:00Z');
    const header = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/TEST', await vapidKey(pub, d), pub, 'mailto:test@example.com', now);
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header)!;
    expect(m[4]).toBe(pub);
    expect(JSON.parse(Buffer.from(m[2]!, 'base64url').toString())).toEqual({ aud: 'https://fcm.googleapis.com', exp: now / 1000 + 12 * 3600, sub: 'mailto:test@example.com' });
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, Buffer.from(m[3]!, 'base64url'), new TextEncoder().encode(`${m[1]}.${m[2]}`));
    expect(ok).toBe(true);
  });
  test('a bad public key is refused; the request carries the encrypted body as aes128gcm', async () => {
    await expect(vapidKey('AAAA', 'AAAA')).rejects.toThrow(/uncompressed P-256/);
    const r = pushRequest('https://fcm.googleapis.com/fcm/send/TEST', new Uint8Array([1, 2, 3]), 1800, 'normal', 'vapid t=x, k=y');
    expect([r.method, r.headers.get('Content-Encoding'), r.headers.get('TTL'), r.headers.get('Urgency')]).toEqual(['POST', 'aes128gcm', '1800', 'normal']);
  });
});
