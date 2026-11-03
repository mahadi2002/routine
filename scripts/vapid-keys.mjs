// Prints a new VAPID key pair for phone notifications (docs/PUSH.md). The public key goes in the GitHub variable
// VITE_VAPID_PUBLIC_KEY and the Supabase secret VAPID_PUBLIC_KEY; the private key only in the Supabase secret
// VAPID_PRIVATE_KEY. Never commit the private key.
//
//   node scripts/vapid-keys.mjs
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const pub = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url');
const { d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
console.log(`VAPID_PUBLIC_KEY=${pub}`);
console.log(`VAPID_PRIVATE_KEY=${d}`);
