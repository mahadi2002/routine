// Recovery by email. "deposit" keeps a copy of the student's data key, sealed with KEY_ESCROW_SECRET.
// "recover" returns it only to a session that was just proven by a link sent to the account's email.
import { withSupabase } from 'npm:@supabase/server@1.9.2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const RECENT_SECONDS = 60 * 60;

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function secret(): Promise<CryptoKey> {
  const raw = unb64(Deno.env.get('KEY_ESCROW_SECRET') ?? '');
  if (raw.length !== 32) throw new Error('KEY_ESCROW_SECRET must be 32 bytes, base64');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function seal(userId: string, key: Uint8Array): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(userId) }, await secret(), key);
  return `${b64(iv)}.${b64(new Uint8Array(ct))}`;
}

async function open(userId: string, sealed: string): Promise<string> {
  const [iv, ct] = sealed.split('.');
  const key = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv), additionalData: new TextEncoder().encode(userId) }, await secret(), unb64(ct));
  return b64(new Uint8Array(key));
}

type Amr = { method?: string; timestamp?: number }[];
/** A password or Google session doesn't count: only a recent reset link or email sign-in link. */
function provenByEmail(amr: Amr | undefined): boolean {
  const now = Date.now() / 1000;
  return !!amr?.some((a) => (a.method === 'recovery' || a.method === 'otp') && now - (a.timestamp ?? 0) < RECENT_SECONDS);
}

const handler = withSupabase({ auth: 'user' }, async (req, ctx) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors });
  const userId = ctx.userClaims?.sub;
  if (!userId) return Response.json({ error: 'not signed in' }, { status: 401, headers: cors });
  const body = (await req.json().catch(() => ({}))) as { action?: string; key?: string };

  if (body.action === 'deposit') {
    let key: Uint8Array;
    try {
      key = unb64(body.key ?? '');
    } catch {
      key = new Uint8Array();
    }
    if (key.length !== 32) return Response.json({ error: 'bad key' }, { status: 400, headers: cors });
    // A key never changes, so the first copy stands: a stolen session can't replace it.
    const { error } = await ctx.supabaseAdmin.from('key_escrow').upsert({ user_id: userId, sealed: await seal(userId, key) }, { onConflict: 'user_id', ignoreDuplicates: true });
    if (error) return Response.json({ error: 'could not save' }, { status: 500, headers: cors });
    return Response.json({ saved: true }, { headers: cors });
  }

  if (body.action === 'recover') {
    if (!provenByEmail((ctx.userClaims as { amr?: Amr }).amr)) return Response.json({ error: 'open the link in your email first' }, { status: 403, headers: cors });
    const { data, error } = await ctx.supabaseAdmin.from('key_escrow').select('sealed').eq('user_id', userId).maybeSingle();
    if (error) return Response.json({ error: 'could not read' }, { status: 500, headers: cors });
    if (!data) return Response.json({ error: 'nothing saved' }, { status: 404, headers: cors });
    return Response.json({ key: await open(userId, data.sealed) }, { headers: cors });
  }

  return Response.json({ error: 'unknown action' }, { status: 400, headers: cors });
});

Deno.serve((req) => (req.method === 'OPTIONS' ? new Response('ok', { headers: cors }) : handler(req)));
