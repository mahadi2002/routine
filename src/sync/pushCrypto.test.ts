import { describe, expect, test } from 'vitest';
import { b64url, decryptPush, encryptPush } from './pushCrypto';

/** RFC 8291, Appendix A: the worked example (keys, salt and the exact encrypted message). */
const RFC = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};

async function pair(priv: string, pub: string): Promise<CryptoKeyPair> {
  const p = b64url.decode(pub);
  const jwk = { kty: 'EC', crv: 'P-256', d: priv, x: b64url.encode(p.slice(1, 33)), y: b64url.encode(p.slice(33, 65)), ext: true };
  return {
    privateKey: await crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']),
    publicKey: await crypto.subtle.importKey('raw', p as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, true, []),
  };
}

describe('push message encryption', () => {
  test('matches the worked example in RFC 8291 byte for byte', async () => {
    const body = await encryptPush(new TextEncoder().encode(RFC.plaintext), { p256dh: RFC.uaPublic, auth: RFC.auth }, { senderKeys: await pair(RFC.asPrivate, RFC.asPublic), salt: b64url.decode(RFC.salt) });
    expect(b64url.encode(body)).toBe(RFC.body);
  });
  test('a fresh message opens with the subscription’s keys, and not with anyone else’s', async () => {
    const ua = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const auth = crypto.getRandomValues(new Uint8Array(16));
    const keys = { p256dh: b64url.encode(new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey))), auth: b64url.encode(auth) };
    const msg = JSON.stringify({ title: 'TEST CSE 3421 in 15 min', body: 'Room 330' });
    const body = await encryptPush(new TextEncoder().encode(msg), keys);
    expect(new TextDecoder().decode(await decryptPush(body, ua, auth))).toBe(msg);
    // Nothing readable is uploaded, and every message differs.
    expect(new TextDecoder().decode(body)).not.toContain('CSE 3421');
    expect(b64url.encode(await encryptPush(new TextEncoder().encode(msg), keys))).not.toBe(b64url.encode(body));
    const other = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    await expect(decryptPush(body, other, auth)).rejects.toThrow();
  });
});
