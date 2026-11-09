// The protected copy of each student's data key, sealed with KEY_ESCROW_SECRET (owner decision, 9 Nov 2026).
// "deposit" keeps it. "recover" returns it only to a session just proven by the account password or a link sent to the
// account's email, so the one password opens the account and the data. "staff_export" gives the super admin, with
// two-step sign-in and a stated reason, a student's data; each use is written to the audit log.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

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
/** A recent password sign-in, reset link or email sign-in link. Google doesn't count: it proves a Google account only. */
function provenIdentity(amr: Amr | undefined): boolean {
  const now = Date.now() / 1000;
  return !!amr?.some((a) => (a.method === 'password' || a.method === 'recovery' || a.method === 'otp') && now - (a.timestamp ?? 0) < RECENT_SECONDS);
}

const PAGE = 1000;

interface Claims {
  sub?: string;
  aal?: string;
  amr?: Amr;
}

/** The caller's token claims, once Supabase Auth has confirmed the token is genuine and current. */
async function verified(req: Request): Promise<Claims | null> {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(new TextDecoder().decode(unb64(payload))) as Claims;
}

const handler = async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors });
  const claims = await verified(req);
  const userId = claims?.sub;
  if (!userId) return Response.json({ error: 'not signed in' }, { status: 401, headers: cors });
  const body = (await req.json().catch(() => ({}))) as { action?: string; key?: string; user_id?: string; reason?: string };

  if (body.action === 'deposit') {
    let key: Uint8Array;
    try {
      key = unb64(body.key ?? '');
    } catch {
      key = new Uint8Array();
    }
    if (key.length !== 32) return Response.json({ error: 'bad key' }, { status: 400, headers: cors });
    // A key never changes, so the first copy stands: a stolen session can't replace it.
    const { error } = await admin.from('key_escrow').upsert({ user_id: userId, sealed: await seal(userId, key) }, { onConflict: 'user_id', ignoreDuplicates: true });
    if (error) return Response.json({ error: 'could not save' }, { status: 500, headers: cors });
    return Response.json({ saved: true }, { headers: cors });
  }

  if (body.action === 'recover') {
    if (!provenIdentity(claims!.amr)) return Response.json({ error: 'sign in with your password or open the link in your email first' }, { status: 403, headers: cors });
    const { data, error } = await admin.from('key_escrow').select('sealed').eq('user_id', userId).maybeSingle();
    if (error) return Response.json({ error: 'could not read' }, { status: 500, headers: cors });
    if (!data) return Response.json({ error: 'nothing saved' }, { status: 404, headers: cors });
    return Response.json({ key: await open(userId, data.sealed) }, { headers: cors });
  }

  if (body.action === 'staff_export') {
    // Errors come back as 200 { error } so the console can show the reason.
    const fail = (error: string) => Response.json({ error }, { headers: cors });
    const { data: me } = await admin.from('staff').select('role, expires_at').eq('user_id', userId).maybeSingle();
    const active = me?.role === 'super_admin' && (!me.expires_at || new Date(me.expires_at) > new Date());
    if (!active || claims!.aal !== 'aal2') return new Response('Forbidden', { status: 403, headers: cors });
    const reason = (body.reason ?? '').trim();
    if (reason.length < 5) return fail('Say why you need this student’s data.');
    if (!body.user_id) return fail('No student chosen.');
    const { data: row, error: rowError } = await admin.from('key_escrow').select('sealed').eq('user_id', body.user_id).maybeSingle();
    if (rowError) return fail('Could not read the saved copy.');
    if (!row) return fail('No protected copy has been saved for this student yet. It is saved the next time they open their data.');
    const raw = unb64(await open(body.user_id, row.sealed));
    const dataKey = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    // Written before anything is returned: no unlogged access.
    const { error: logError } = await admin
      .from('audit_log')
      .insert({ actor: userId, action: 'student_data.exported', entity: 'account', entity_id: body.user_id, details: { reason } });
    if (logError) return fail('Could not write the audit log, so nothing was opened.');
    const tables: Record<string, unknown[]> = {};
    for (let from = 0; ; from += PAGE) {
      const { data: rows, error } = await admin.from('records').select('tbl, id, data').eq('user_id', body.user_id).eq('deleted', false).order('tbl').order('id').range(from, from + PAGE - 1);
      if (error) return fail('Could not read this student’s records.');
      for (const r of rows ?? []) {
        const d = r.data as { e?: number; iv?: string; ct?: string };
        let value: unknown = d;
        if (d?.e === 1 && d.iv && d.ct) {
          const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(d.iv) }, dataKey, unb64(d.ct));
          value = JSON.parse(new TextDecoder().decode(plain));
        }
        (tables[r.tbl] ??= []).push(value);
      }
      if ((rows ?? []).length < PAGE) break;
    }
    return Response.json({ tables }, { headers: cors });
  }

  return Response.json({ error: 'unknown action' }, { status: 400, headers: cors });
};

Deno.serve((req) => (req.method === 'OPTIONS' ? new Response('ok', { headers: cors }) : handler(req)));
