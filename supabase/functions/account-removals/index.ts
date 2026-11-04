// Deletes accounts whose removal date has come (staff console › Student accounts; owner decisions 4 Nov 2026).
// Two callers: the daily database schedule (x-cron-secret header, docs/ADMIN.md), and the super admin straight after
// "Remove permanently now" (their own signed-in token, checked against the database: super admin with two-step
// sign-in). Either way it only deletes what the database already scheduled; it never chooses accounts itself.
// Deployed with verify_jwt = false (the schedule has no user token).
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { removeUser } from '../_shared/removeUser.ts';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const SECRET = Deno.env.get('REMOVALS_CRON_SECRET') ?? Deno.env.get('PUSH_CRON_SECRET') ?? '';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function same(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** The caller is the super admin, signed in with two-step sign-in (the database decides, as everywhere else). */
async function isSuperAdmin(req: Request): Promise<boolean> {
  const auth = req.headers.get('Authorization') ?? '';
  if (!/^Bearer\s+\S+/i.test(auth)) return false;
  const asUser = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false }, global: { headers: { Authorization: auth } } });
  const { data, error } = await asUser.rpc('my_staff');
  const row = Array.isArray(data) ? (data[0] as { role?: string; mfa_ok?: boolean } | undefined) : undefined;
  return !error && row?.role === 'super_admin' && row.mfa_ok === true;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors });
  if (!same(req.headers.get('x-cron-secret') ?? '', SECRET) && !(await isSuperAdmin(req))) return new Response('Forbidden', { status: 403, headers: cors });
  const { data, error } = await admin.rpc('removals_due');
  if (error) return Response.json({ error: error.message }, { status: 500, headers: cors });
  const due = (data ?? []) as { id: string; user_id: string }[];
  const failed: string[] = [];
  let removed = 0;
  for (const r of due) {
    const problem = await removeUser(admin, r.user_id);
    if (problem) {
      failed.push(problem);
      continue;
    }
    const { error: doneError } = await admin.rpc('removal_done', { removal: r.id });
    if (doneError) failed.push(doneError.message);
    else removed++;
  }
  return Response.json({ removed, failed }, { status: failed.length ? 500 : 200, headers: cors });
});
