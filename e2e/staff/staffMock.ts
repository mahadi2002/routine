import { readFileSync } from 'node:fs';
import type { BrowserContext, Page, Route } from '@playwright/test';

/**
 * Stateful stand-in for the Supabase project at http://127.0.0.1:54321 with the staff rules of
 * supabase/migrations (roles, areas, author-only drafts, admin-only publish, team rules, 2FA, audit log).
 * Shared by every page given the same Server, so staff and students meet on one "server".
 */
type Role = 'super_admin' | 'admin' | 'rep';
type Scope = { kind: 'calendar' | 'subject'; scope: string };
export interface User {
  id: string;
  email: string;
  password: string;
  meta: Record<string, unknown>;
  factor: boolean;
}
export interface StaffRec {
  role: Role;
  scopes: Scope[];
  expiresAt: string | null;
  appointedBy: string | null;
}
export interface Version {
  id: string;
  trimester_id: string;
  status: 'draft' | 'submitted' | 'published' | 'rejected';
  version: number | null;
  based_on: number | null;
  content: unknown;
  note: string | null;
  review_note: string | null;
  pdf_path: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  published_at: string | null;
}
export interface Template {
  id: string;
  trimester_id: string;
  course_code: string;
  section: string;
  kind: string;
  title: string;
  teacher: string | null;
  sessions: unknown[];
  verified: boolean;
  report_count: number;
  author_name: string | null;
  updated_at: string;
}
export interface Server {
  users: Map<string, User>;
  staff: Map<string, StaffRec>;
  versions: Version[];
  templates: Template[];
  audit: { id: number; at: string; actor: string | null; action: string; entity: string; entity_id: string; details: object }[];
  denied: string[];
  calls: string[];
  fail?: { match: RegExp; status?: number; delayMs?: number; times?: number };
}

const NOW = '2026-11-03T04:00:00.000Z';
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const jwt = (uid: string, aal: 'aal1' | 'aal2') => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: uid, role: 'authenticated', aud: 'authenticated', exp: 4102444800, aal })}.sig`;

function bundled(file: string, id: string, by: string): Version {
  const v = JSON.parse(readFileSync(`data/calendars/${file}`, 'utf8')).version;
  return {
    id,
    trimester_id: v.trimesterId ?? file.replace('.json', ''),
    status: 'published',
    version: v.version,
    based_on: null,
    content: { classesStart: v.classesStart, classesEnd: v.classesEnd, rules: v.rules, events: v.events },
    note: 'Initial calendar from the official PDF',
    review_note: null,
    pdf_path: null,
    created_by: by,
    created_at: '2026-10-26T00:00:00Z',
    updated_at: '2026-10-26T00:00:00Z',
    submitted_at: null,
    reviewed_at: null,
    published_at: '2026-10-26T00:00:00Z',
  };
}

export function newServer(): Server {
  const s: Server = { users: new Map(), staff: new Map(), versions: [], templates: [], audit: [], denied: [], calls: [] };
  s.versions = [bundled('uiu-263.json', 'v-ug', 'system'), bundled('uiu-263-graduate.json', 'v-grad', 'system'), bundled('uiu-263-pharmacy.json', 'v-pharm', 'system')];
  s.templates = [
    { id: 't1', trimester_id: 'uiu-263', course_code: 'CSE 3421', section: 'A', kind: 'theory', title: 'Software Engineering', teacher: 'Dr. X', sessions: [{ days: ['SAT', 'TUE'], start: '08:30', end: '09:50', room: '330' }], verified: false, report_count: 2, author_name: null, updated_at: NOW },
    { id: 't2', trimester_id: 'uiu-263', course_code: 'CSEB 101', section: 'A', kind: 'theory', title: 'Other subject', teacher: null, sessions: [], verified: false, report_count: 0, author_name: null, updated_at: NOW },
    { id: 't3', trimester_id: 'uiu-263', course_code: 'EEE 2113', section: 'B', kind: 'theory', title: 'Electrical Circuits', teacher: null, sessions: [{ days: ['SUN', 'WED'], start: '11:11', end: '12:30', room: '610' }], verified: false, report_count: 1, author_name: null, updated_at: NOW },
  ];
  return s;
}

export function addUser(s: Server, email: string, password: string, staff?: Omit<StaffRec, 'appointedBy'> & { appointedBy?: string | null }, factor = true): User {
  const u: User = { id: crypto.randomUUID(), email: email.toLowerCase(), password, meta: { has_password: true }, factor };
  s.users.set(u.email, u);
  if (staff) s.staff.set(u.id, { appointedBy: null, ...staff });
  return u;
}

const RANK: Record<Role, number> = { super_admin: 3, admin: 2, rep: 1 };
function who(route: Route): { uid?: string; aal?: string } {
  const tok = (route.request().headers()['authorization'] ?? '').replace(/^Bearer /, '');
  try {
    const p = JSON.parse(Buffer.from(tok.split('.')[1] ?? '', 'base64url').toString()) as { sub?: string; aal?: string };
    return { uid: p.sub, aal: p.aal };
  } catch {
    return {};
  }
}
function active(s: Server, uid?: string) {
  const r = uid ? s.staff.get(uid) : undefined;
  if (!r) return undefined;
  if (r.expiresAt && r.expiresAt < NOW) return undefined;
  return r;
}
/** private.can(): super admin everywhere; others need the role and the area; always the second factor. */
function can(s: Server, uid: string | undefined, aal: string | undefined, kind: Scope['kind'], scope: string, min: Role = 'rep') {
  const r = active(s, uid);
  if (!r || aal !== 'aal2') return false;
  if (r.role === 'super_admin') return true;
  return RANK[r.role] >= RANK[min] && r.scopes.some((x) => x.kind === kind && x.scope === scope);
}
const series = (t: string) => /^[a-z]+-\d{3}-([a-z][a-z-]*)$/.exec(t)?.[1] ?? 'undergraduate';
const subject = (code: string) => (/^[A-Za-z]+/.exec(code)?.[0] ?? '').toUpperCase();

export async function install(target: Page | BrowserContext, s: Server) {
  await target.route('http://127.0.0.1:54321/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();
    s.calls.push(`${method} ${path}`);
    const { uid, aal } = who(route);
    const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(single && Array.isArray(body) ? body[0] ?? null : body) });
    const deny = (what: string) => {
      s.denied.push(what);
      return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: '42501', message: `permission denied: ${what}` }) });
    };
    if (s.fail && s.fail.match.test(`${method} ${path}`) && (s.fail.times === undefined || s.fail.times-- > 0)) {
      if (s.fail.delayMs) await new Promise((r) => setTimeout(r, s.fail!.delayMs));
      if (s.fail.status) return route.fulfill({ status: s.fail.status, contentType: 'application/json', body: JSON.stringify({ message: 'server error', code: 'XX000' }) });
    }
    let body: Record<string, unknown> = {};
    try {
      body = (req.postDataJSON() as Record<string, unknown>) ?? {};
    } catch {
      body = {};
    }
    const me = [...s.users.values()].find((u) => u.id === uid);
    const userJson = (u: User) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: NOW, app_metadata: { provider: 'email' }, user_metadata: u.meta, factors: u.factor ? [{ id: `f-${u.id}`, factor_type: 'totp', status: 'verified' }] : [], created_at: NOW });
    const session = (u: User, level: 'aal1' | 'aal2') => ({ access_token: jwt(u.id, level), refresh_token: `r-${u.id}-${level}`, token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: userJson(u) });

    // ---- Auth (password, MFA)
    if (path === '/auth/v1/token') {
      const g = url.searchParams.get('grant_type');
      if (g === 'password') {
        const u = s.users.get(String(body.email ?? '').toLowerCase());
        if (!u || u.password !== body.password) return json({ error: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
        return json(session(u, 'aal1'));
      }
      if (g === 'refresh_token') {
        const m = /^r-(.+)-(aal[12])$/.exec(String(body.refresh_token ?? ''));
        const u = [...s.users.values()].find((x) => x.id === m?.[1]);
        return u ? json(session(u, m![2] as 'aal1' | 'aal2')) : json({ error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }, 400);
      }
    }
    if (path === '/auth/v1/user') return me ? json(userJson(me)) : json({ msg: 'invalid JWT' }, 401);
    if (path === '/auth/v1/logout') return route.fulfill({ status: 204, body: '' });
    if (path === '/auth/v1/factors' && method === 'POST' && me) {
      return json({ id: `f-${me.id}`, type: 'totp', totp: { qr_code: 'data:image/svg+xml;utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/x' } });
    }
    if (/^\/auth\/v1\/factors\/[^/]+\/challenge$/.test(path)) return json({ id: 'c1', type: 'totp', expires_at: 4102444800 });
    if (/^\/auth\/v1\/factors\/[^/]+\/verify$/.test(path) && me) {
      if (String(body.code ?? '') !== '123456') return json({ error_code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' }, 422);
      me.factor = true;
      return json(session(me, 'aal2'));
    }
    if (path.startsWith('/auth/v1/')) return json({});

    // ---- Staff
    if (path === '/rest/v1/rpc/my_staff') {
      const r = active(s, uid);
      return json(r ? [{ role: r.role, scopes: r.scopes, mfa_ok: aal === 'aal2' }] : []);
    }
    if (path === '/rest/v1/calendar_versions') {
      if (method === 'GET') {
        let list = [...s.versions];
        const tid = url.searchParams.get('trimester_id')?.replace('eq.', '');
        if (tid) list = list.filter((v) => v.trimester_id === tid);
        // RLS: published for everyone; drafts only for staff of that series.
        list = list.filter((v) => v.status === 'published' || can(s, uid, aal, 'calendar', series(v.trimester_id)));
        if (url.searchParams.get('status') === 'eq.published') list = list.filter((v) => v.status === 'published').sort((a, b) => (b.version ?? 0) - (a.version ?? 0));
        else list.sort((a, b) => b.created_at.localeCompare(a.created_at));
        const limit = Number(url.searchParams.get('limit') ?? 0);
        return json(limit ? list.slice(0, limit) : list);
      }
      if (method === 'POST') {
        const tid = String(body.trimester_id);
        if (!can(s, uid, aal, 'calendar', series(tid))) return deny(`draft ${tid}`);
        const v: Version = { ...(body as object), id: `d${s.versions.length + 1}`, trimester_id: tid, status: 'draft', version: null, review_note: null, pdf_path: null, created_by: uid!, created_at: new Date(Date.parse(NOW) + s.versions.length * 1000).toISOString(), updated_at: NOW, submitted_at: null, reviewed_at: null, published_at: null } as Version;
        s.versions.push(v);
        s.audit.push({ id: s.audit.length + 1, at: NOW, actor: uid!, action: 'draft.created', entity: 'calendar_version', entity_id: v.id, details: {} });
        return json([v]);
      }
      const id = url.searchParams.get('id')?.replace('eq.', '');
      const v = s.versions.find((x) => x.id === id);
      if (!v) return json([], 404);
      if (method === 'PATCH') {
        const status = body.status as Version['status'] | undefined;
        if (v.status === 'published') return deny('published versions are immutable');
        // Same as the RLS policy and private.calendar_version_workflow(): the series admin edits, publishes or rejects any
        // unpublished version; a rep edits only their own, and only to draft or submitted.
        const admin = can(s, uid, aal, 'calendar', series(v.trimester_id), 'admin');
        const ownRep = can(s, uid, aal, 'calendar', series(v.trimester_id)) && v.created_by === uid;
        if (!admin && !ownRep) return deny('editing someone else’s draft');
        if ((status === 'published' || status === 'rejected') && !admin) return deny(`${status} by a non-admin`);
        const before = v.status;
        const contentChanged = 'content' in body && JSON.stringify(body.content) !== JSON.stringify(v.content);
        Object.assign(v, body, { updated_at: NOW });
        if (contentChanged && !status && (before === 'submitted' || before === 'rejected')) v.status = 'draft';
        if (status === 'submitted') v.submitted_at = NOW;
        if (status === 'published') {
          v.version = Math.max(...s.versions.filter((x) => x.status === 'published' && x.trimester_id === v.trimester_id && x !== v).map((x) => x.version ?? 0)) + 1;
          v.published_at = NOW;
          v.reviewed_at = NOW;
        }
        if (status === 'rejected') v.reviewed_at = NOW;
        s.audit.push({ id: s.audit.length + 1, at: NOW, actor: uid!, action: status ? `status.${status}` : 'draft.updated', entity: 'calendar_version', entity_id: v.id, details: { version: v.version } });
        return json([v]);
      }
      if (method === 'DELETE') {
        // Like RLS: a delete that isn't allowed matches no rows and raises no error.
        if (v.status === 'published' || !(can(s, uid, aal, 'calendar', series(v.trimester_id), 'admin') || (can(s, uid, aal, 'calendar', series(v.trimester_id)) && v.created_by === uid))) {
          s.denied.push('delete');
          return json([]);
        }
        s.versions = s.versions.filter((x) => x !== v);
        s.audit.push({ id: s.audit.length + 1, at: NOW, actor: uid!, action: 'draft.deleted', entity: 'calendar_version', entity_id: v.id, details: {} });
        return json([{ id: v.id }]);
      }
    }
    if (path === '/rest/v1/audit_log') {
      if (!active(s, uid) || aal !== 'aal2') return json([]);
      return json([...s.audit].reverse());
    }
    if (path === '/rest/v1/rpc/staff_list') {
      const r = active(s, uid);
      if (!r || aal !== 'aal2' || r.role === 'rep') return deny('staff_list');
      const all = [...s.staff.entries()]
        .filter(([id, x]) => r.role === 'super_admin' || id === uid || x.appointedBy === uid)
        .map(([id, x]) => ({ user_id: id, email: [...s.users.values()].find((u) => u.id === id)?.email, role: x.role, scopes: x.scopes, expires_at: x.expiresAt, created_at: NOW, is_you: id === uid }));
      return json(all);
    }
    if (path === '/rest/v1/rpc/staff_set') {
      const r = active(s, uid);
      const target = s.users.get(String(body.target_email ?? '').toLowerCase());
      const role = body.new_role as Role;
      const scopes = (body.new_scopes as Scope[]) ?? [];
      if (!r || aal !== 'aal2' || r.role === 'rep') return deny('staff_set by a rep');
      if (!target) return json({ code: 'P0002', message: 'No account with that email. They need to sign up first.' }, 400);
      if (target.id === uid) return deny('changing your own role');
      if (s.staff.get(target.id)?.role === 'super_admin' || role === 'super_admin') return deny('the super admin');
      if (r.role === 'admin') {
        if (role !== 'rep') return deny('an admin appointing an admin');
        if (scopes.some((x) => !r.scopes.some((y) => y.kind === x.kind && y.scope === x.scope))) return deny('an area the admin does not hold');
        const existing = s.staff.get(target.id);
        if (existing && existing.appointedBy !== uid) return deny("another admin's rep");
      }
      s.staff.set(target.id, { role, scopes, expiresAt: (body.new_expires_at as string | null) ?? null, appointedBy: uid! });
      s.audit.push({ id: s.audit.length + 1, at: NOW, actor: uid!, action: 'staff.set', entity: 'staff', entity_id: target.id, details: { role, scopes } });
      return json(null);
    }
    if (path === '/rest/v1/rpc/staff_remove') {
      const r = active(s, uid);
      const t = String(body.target ?? '');
      const rec = s.staff.get(t);
      if (!r || aal !== 'aal2' || r.role === 'rep') return deny('staff_remove by a rep');
      if (!rec) return json(null);
      if (rec.role === 'super_admin' || t === uid) return deny('removing the super admin or yourself');
      if (r.role === 'admin' && rec.appointedBy !== uid) return deny("removing another admin's staff");
      s.staff.delete(t);
      s.audit.push({ id: s.audit.length + 1, at: NOW, actor: uid!, action: 'staff.removed', entity: 'staff', entity_id: t, details: {} });
      return json(null);
    }
    if (path === '/rest/v1/section_templates') {
      if (method === 'PATCH') {
        const t = s.templates.find((x) => x.id === url.searchParams.get('id')?.replace('eq.', ''));
        if (!t || !can(s, uid, aal, 'subject', subject(t.course_code))) return json([]); // RLS: no rows updated
        Object.assign(t, body, { updated_at: NOW });
        s.audit.push({ id: s.audit.length + 1, at: NOW, actor: uid!, action: body.verified ? 'template.verified' : 'template.unverified', entity: 'section_template', entity_id: t.id, details: {} });
        return json([{ id: t.id }]);
      }
      // Students look a section up by trimester, code and section; staff list what they look after.
      const code = url.searchParams.get('course_code')?.replace(/^(eq|ilike)\./, '');
      const sec = url.searchParams.get('section')?.replace(/^(eq|ilike)\./, '');
      let list = s.templates;
      if (code) list = list.filter((t) => t.course_code.toLowerCase() === decodeURIComponent(code).toLowerCase() && (!sec || t.section.toLowerCase() === decodeURIComponent(sec).toLowerCase()));
      return json(list);
    }
    if (path === '/rest/v1/records') return json([]);
    if (path === '/rest/v1/rpc/push_records') return json(((body.changes as object[]) ?? []).map((c, i) => ({ ...c, rev: i + 1, updated_at: NOW })));
    if (path.startsWith('/rest/v1/')) return json(method === 'GET' ? [] : {});
    if (path.startsWith('/storage/v1/')) return json({ Key: 'x' });
    return route.fulfill({ status: 404, body: '{}' });
  });
}
