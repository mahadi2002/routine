// Signs in with a username and password. Supabase signs in by email, so this looks the email up on the server and
// signs in there: the email never reaches the browser, and "no such username", "no password set" and "wrong
// password" all get the same answer, so the endpoint can't be used to find accounts. Attempts are limited per IP
// address and per username. Deployed with verify_jwt = false (the caller isn't signed in yet).
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') ?? 'https://routine.mahadihasantanmay.com').split(',');
const USERNAME = /^[a-z][a-z0-9._]{2,29}$/;
const WRONG = 'Wrong username or password.';

function cors(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0]!,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

Deno.serve(async (req) => {
  const headers = cors(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers });
  const body = (await req.json().catch(() => null)) as { username?: unknown; password?: unknown } | null;
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!USERNAME.test(username) || !password || password.length > 200) return Response.json({ error: WRONG }, { status: 400, headers });

  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0]!.trim() || 'unknown';
  for (const key of [`ip:${ip}`, `user:${username}`]) {
    const { data: ok, error } = await admin.rpc('signin_attempt', { k: key });
    if (error) return Response.json({ error: 'Try again in a moment.' }, { status: 503, headers });
    if (!ok) return Response.json({ error: 'Too many attempts. Wait 15 minutes, or sign in with your email.' }, { status: 429, headers });
  }

  const { data: email, error: lookupError } = await admin.rpc('email_for_username', { name: username });
  if (lookupError) return Response.json({ error: 'Try again in a moment.' }, { status: 503, headers });
  // A real sign-in either way, so a missing username takes as long as a wrong password.
  const client = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signInWithPassword({ email: (email as string | null) ?? `nobody+${crypto.randomUUID()}@invalid.uiu.ac.bd`, password });
  if (error || !data.session) {
    const unconfirmed = !!email && /email not confirmed/i.test(error?.message ?? '');
    return Response.json({ error: unconfirmed ? 'Confirm your email first: open the link we sent you.' : WRONG }, { status: 401, headers });
  }
  return Response.json({ access_token: data.session.access_token, refresh_token: data.session.refresh_token }, { headers });
});
