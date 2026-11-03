// Delivers due phone notifications. Called every minute by a database schedule (docs/PUSH.md) with the
// x-cron-secret header. Messages were encrypted on each student's device for that device only; this only adds the
// VAPID signature and forwards them to the browser's push service. Deployed with verify_jwt = false (the schedule
// authenticates with the shared secret instead).
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { decodeBody, pushRequest, vapidAuthorization, vapidKey } from './vapid.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const SECRET = Deno.env.get('PUSH_CRON_SECRET') ?? '';
const PUBLIC = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
const SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:admin@routine.mahadihasantanmay.com';
const key = vapidKey(PUBLIC, Deno.env.get('VAPID_PRIVATE_KEY') ?? '');

/** Constant-time comparison, so the secret can't be guessed a character at a time. */
function same(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (!same(req.headers.get('x-cron-secret') ?? '', SECRET)) return new Response('Forbidden', { status: 403 });
  const signing = await key;
  const auth = new Map<string, string>();
  let sent = 0;
  let failed = 0;
  // A few rounds per call, so a busy minute still empties the queue.
  for (let round = 0; round < 5; round++) {
    const { data, error } = await admin.rpc('push_claim', { max: 200 });
    if (error) return Response.json({ error: error.message }, { status: 500 });
    const due = (data ?? []) as { subscription_id: string; endpoint: string; body: string; ttl: number; urgency: string }[];
    if (!due.length) break;
    await Promise.all(
      due.map(async (m) => {
        const origin = new URL(m.endpoint).origin;
        if (!auth.has(origin)) auth.set(origin, await vapidAuthorization(m.endpoint, signing, PUBLIC, SUBJECT));
        let status = 0;
        try {
          status = (await fetch(pushRequest(m.endpoint, decodeBody(m.body), m.ttl, m.urgency, auth.get(origin)!), { signal: AbortSignal.timeout(10_000) })).status;
        } catch {
          status = 0;
        }
        const ok = status >= 200 && status < 300;
        ok ? sent++ : failed++;
        await admin.rpc('push_result', { subscription: m.subscription_id, ok, gone: status === 404 || status === 410 });
      }),
    );
  }
  return Response.json({ sent, failed });
});
