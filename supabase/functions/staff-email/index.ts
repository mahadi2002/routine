// Staff console › Email. The caller's own token decides everything through the database (email_create checks rank, the
// daily limit and two-step sign-in, and writes the audit log); this function only delivers what was recorded.
// Needs the RESEND_API_KEY and EMAIL_FROM secrets; until they exist it answers { configured: false } and sends nothing.
// Deployed with verify_jwt = false, like the other functions here: the database check below is the gate.
// Errors come back as 200 { error } so the console can show the database's own message.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const KEY = Deno.env.get('RESEND_API_KEY') ?? '';
const FROM = Deno.env.get('EMAIL_FROM') ?? '';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const FOOTER = 'You received this because you have a রুটিন account. রুটিন is a student project, not an official university service. Students can turn these emails off in Settings › Account.';

const reply = (body: unknown) => Response.json(body, { headers: cors });
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const html = (body: string) =>
  `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.55;color:#16181d;max-width:36rem">${esc(body).replace(/\n/g, '<br>')}<hr style="border:0;border-top:1px solid #d6d9cf;margin:24px 0 12px"><p style="font-size:13px;color:#555b64">${esc(FOOTER)}</p></div>`;
const message = (to: string, subject: string, body: string) => ({ from: FROM, to: [to], subject, html: html(body), text: `${body}\n\n--\n${FOOTER}` });

async function post(path: string, payload: unknown): Promise<boolean> {
  const r = await fetch(`https://api.resend.com${path}`, { method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  return r.ok;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors });
  const auth = req.headers.get('Authorization') ?? '';
  if (!/^Bearer\s+\S+/i.test(auth)) return new Response('Forbidden', { status: 403, headers: cors });
  const asUser = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false }, global: { headers: { Authorization: auth } } });
  const { data: staff, error: staffError } = await asUser.rpc('my_staff');
  const me = Array.isArray(staff) ? (staff[0] as { role?: string; mfa_ok?: boolean } | undefined) : undefined;
  if (staffError || !me?.role || !me.mfa_ok) return new Response('Forbidden', { status: 403, headers: cors });

  const input = (await req.json().catch(() => ({}))) as { action?: string; roles?: string[]; programme?: string; intake?: string; subject?: string; body?: string };
  const configured = !!KEY && !!FROM;
  if (input.action === 'status') return reply({ configured });
  if (!configured) return reply({ error: 'Email isn’t set up yet.' });
  const subject = (input.subject ?? '').trim();
  const body = (input.body ?? '').trim();

  if (input.action === 'test') {
    if (subject.length < 3 || subject.length > 150 || body.length < 3 || body.length > 5000) return reply({ error: 'Write a subject and a message first.' });
    const { data } = await asUser.auth.getUser(auth.replace(/^Bearer\s+/i, ''));
    if (!data.user?.email) return reply({ error: 'Couldn’t find your email address.' });
    return reply((await post('/emails', message(data.user.email, `[Test] ${subject}`, body))) ? { sent: 1 } : { error: 'The email service refused the test.' });
  }

  const { data: id, error } = await asUser.rpc('email_create', { target_roles: input.roles ?? [], programme: input.programme ?? '', intake_code: input.intake ?? '', subj: subject, msg: body });
  if (error) return reply({ error: error.message });
  const { data: rows, error: listError } = await admin.rpc('email_recipients', { campaign: id });
  if (listError) return reply({ error: listError.message });
  const list = ((rows ?? []) as { email: string }[]).map((r) => r.email);
  let sent = 0;
  let failed = 0;
  // One message per person, so nobody sees another recipient. The batch endpoint takes 100 at a time.
  for (let i = 0; i < list.length; i += 100) {
    const part = list.slice(i, i + 100);
    if (await post('/emails/batch', part.map((to) => message(to, subject, body)))) sent += part.length;
    else failed += part.length;
    if (i + 100 < list.length) await new Promise((r) => setTimeout(r, 600));
  }
  await admin.rpc('email_finish', { campaign: id, sent_count: sent, failed_count: failed });
  return reply({ sent, failed });
});
