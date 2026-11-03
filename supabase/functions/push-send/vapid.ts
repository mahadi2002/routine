// VAPID (RFC 8292): proves to the browser's push service that a message comes from রুটিন's server. WebCrypto only,
// so it runs in Deno (the function) and in Node (the tests).

const b64 = (bytes: Uint8Array) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64 = (t: string) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4)), (c) => c.charCodeAt(0));

/** The signing key from the VAPID key pair (base64url: the 65-byte public key and the 32-byte private key). */
export async function vapidKey(publicKey: string, privateKey: string): Promise<CryptoKey> {
  const p = unb64(publicKey);
  if (p.length !== 65 || p[0] !== 4) throw new Error('VAPID_PUBLIC_KEY must be an uncompressed P-256 key');
  const jwk = { kty: 'EC', crv: 'P-256', d: privateKey, x: b64(p.slice(1, 33)), y: b64(p.slice(33, 65)), ext: false };
  return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

/** The Authorization header for one push service: a signed token for that service's origin, valid for 12 hours. */
export async function vapidAuthorization(endpoint: string, key: CryptoKey, publicKey: string, subject: string, now = Date.now()): Promise<string> {
  const enc = (o: object) => b64(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  // WebCrypto gives the raw r‖s signature JWS wants.
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned)));
  return `vapid t=${unsigned}.${b64(sig)}, k=${publicKey}`;
}

/** The request that delivers one encrypted message. */
export function pushRequest(endpoint: string, body: Uint8Array, ttl: number, urgency: string, authorization: string): Request {
  return new Request(endpoint, {
    method: 'POST',
    headers: { Authorization: authorization, TTL: String(ttl), Urgency: urgency, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' },
    body: body as BodyInit,
  });
}

export const decodeBody = unb64;
