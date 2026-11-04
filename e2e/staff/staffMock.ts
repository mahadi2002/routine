import { readFileSync } from 'node:fs';
import type { BrowserContext, Page, Route } from '@playwright/test';

/**
 * Stateful stand-in for the Supabase project at http://127.0.0.1:54321 with the staff rules of
 * supabase/migrations (roles, areas, author-only drafts, admin-only publish, team rules, 2FA, audit log).
 * Shared by every page given the same Server, so staff and students meet on one "server".
 */
type Role = 'super_admin' | 'admin' | 'rep';
type Scope = { kind: 'calendar' | 'subject' | 'area'; scope: string };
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
export interface Report {
  id: string;
  user_id: string;
  type: string;
  message: string;
  page: string;
  context: Record<string, string>;
  programme: string | null;
  batch: string | null;
  screenshot_path: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  last_reply_at: string | null;
  seen_reply_at: string | null;
  assigned_to?: string | null;
  reopened_count?: number;
  last_student_at?: string | null;
}
export interface Server {
  users: Map<string, User>;
  staff: Map<string, StaffRec>;
  versions: Version[];
  templates: Template[];
  audit: { id: number; at: string; actor: string | null; action: string; entity: string; entity_id: string; details: object }[];
  denied: string[];
  calls: string[];
  reports: Report[];
  replies: { id: string; report_id: string; author_id: string; body: string; created_at: string; from_student?: boolean }[];
  /** Internal notes on reports (update 6). */
  notes: { id: string; report_id: string; author_id: string; body: string; created_at: string }[];
  objects: Map<string, { type: string; size: number }>;
  /** Wrapped data keys by user id (update 2). */
  dataKeys: Map<string, object>;
  /** Update 5: catalog versions, their course files, announcements, and suspended accounts. */
  catalog: { id: string; status: 'draft' | 'published'; version: number | null; based_on: number | null; content: unknown; note: string | null; created_by: string; created_at: string; updated_at: string; published_at: string | null }[];
  courseFiles: { version_id: string; programme_id: string; content: unknown }[];
  announcements: { id: string; status: 'draft' | 'published' | 'archived'; title: string; body: string; programmes: string[] | null; intakes: string[] | null; starts_at: string; ends_at: string | null; created_by: string; created_at: string; updated_at: string; published_at: string | null }[];
  suspended: Set<string>;
  /** Removal requests and scheduled removals (account_removals). */
  /** Releases 2 and 3: site settings, sign-up lists, reserved names, data requests, reset emails sent. */
  site: Record<string, Record<string, unknown>>;
  signupLists: { list: 'allowed' | 'blocked'; email: string; note: string | null; added_at: string }[];
  reserved: Set<string>;
  dataRequests: { id: string; email: string; kind: string; received_on: string; due_on: string; status: string; notes: string; created_at: string; done_at: string | null }[];
  resetEmails: string[];
  signedOut: string[];
  twoStepReset: string[];
  removals: { id: string; user_id: string; email: string; status: string; reason: string; requested_by: string; requested_at: string; decided_by: string | null; decided_at: string | null; decision_note: string | null; remove_after: string | null; done_at: string | null }[];
  /** Phone notifications: registered devices and what each last scheduled (encrypted bodies). */
  pushSubs: Map<string, { user: string; endpoint: string }>;
  pushScheduled: Map<string, { send_at: string; body: string; ttl: number }[]>;
  /** Exam routines (one per trimester and exam). */
  exams: { id: string; trimester_id: string; exam: string; status: 'draft' | 'published'; rows: unknown[]; note: string | null; updated_at: string; published_at: string | null }[];
  /** Student profiles by user id, for the people search and announcement audiences. */
  profiles: Map<string, { username: string | null; programme_id: string | null; intake: string | null; setup_complete: boolean }>;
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
  const s: Server = { users: new Map(), staff: new Map(), versions: [], templates: [], audit: [], denied: [], calls: [], reports: [], replies: [], notes: [], objects: new Map(), dataKeys: new Map(), catalog: [], courseFiles: [], announcements: [], suspended: new Set(), removals: [], site: { notice: { text: '', starts_at: null, ends_at: null }, maintenance: { on: false, message: '' }, signups: { paused: false }, features: { push: true, feedback_screenshots: true, offered_sections: true } }, signupLists: [], reserved: new Set(['admin', 'staff']), dataRequests: [], resetEmails: [], signedOut: [], twoStepReset: [], profiles: new Map(), pushSubs: new Map(), pushScheduled: new Map(), exams: [] };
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
    if (path === '/auth/v1/recover') {
      s.resetEmails.push(String(body.email ?? ''));
      return json({});
    }
    if (path.startsWith('/auth/v1/')) return json({});

    // ---- Staff
    if (path === '/rest/v1/rpc/my_staff_ended') {
      const r = uid ? s.staff.get(uid) : undefined;
      return json(r?.expiresAt && r.expiresAt < NOW ? r.expiresAt : null);
    }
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
      // The audit log tools' filters: action prefixes (or=), one actor, a time range, and paging.
      const prefixes = [...(url.searchParams.get('or') ?? '').matchAll(/action\.like\.([a-z_.]+)\*/g)].map((m) => m[1]!);
      const actor = url.searchParams.get('actor')?.replace('eq.', '');
      const at = url.searchParams.getAll('at');
      const from = at.find((x) => x.startsWith('gte.'))?.slice(4);
      const to = at.find((x) => x.startsWith('lte.'))?.slice(4);
      const rows = [...s.audit]
        .reverse()
        .filter((a) => !prefixes.length || prefixes.some((p) => a.action.startsWith(p)))
        .filter((a) => !actor || a.actor === actor)
        .filter((a) => (!from || Date.parse(a.at) >= Date.parse(from)) && (!to || Date.parse(a.at) <= Date.parse(to)));
      const offset = Number(url.searchParams.get('offset') ?? 0);
      return json(rows.slice(offset, offset + Number(url.searchParams.get('limit') ?? 1000)));
    }
    if (path === '/rest/v1/rpc/staff_list') {
      const r = active(s, uid);
      if (!r || aal !== 'aal2' || r.role === 'rep') return deny('staff_list');
      const all = [...s.staff.entries()]
        .filter(([id, x]) => r.role === 'super_admin' || id === uid || x.role === 'rep')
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
        if (role !== 'rep') return json({ code: '42501', message: 'only the super admin can appoint admins' }, 403);
        const existing = s.staff.get(target.id);
        if (existing && existing.role !== 'rep') return json({ code: '42501', message: 'only the super admin can change an admin' }, 403);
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
      if (r.role === 'admin' && rec.role !== 'rep') return deny('an admin removing an admin');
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
      // Students look a section up by trimester, code and section; staff list what they look after; the planner asks
      // for the verified sections of several courses at once (course_code=in.(…)).
      const code = url.searchParams.get('course_code')?.replace(/^(eq|ilike)\./, '');
      const sec = url.searchParams.get('section')?.replace(/^(eq|ilike)\./, '');
      const tid = url.searchParams.get('trimester_id')?.replace(/^eq\./, '');
      let list = s.templates;
      if (tid) list = list.filter((t) => t.trimester_id === tid);
      if (url.searchParams.get('verified') === 'eq.true') list = list.filter((t) => t.verified);
      const many = code && /^in\.\((.*)\)$/.exec(decodeURIComponent(code));
      if (many) {
        const codes = many[1]!.split(',').map((x) => x.replace(/^"|"$/g, ''));
        list = list.filter((t) => codes.includes(t.course_code));
      } else if (code) list = list.filter((t) => t.course_code.toLowerCase() === decodeURIComponent(code).toLowerCase() && (!sec || t.section.toLowerCase() === decodeURIComponent(sec).toLowerCase()));
      return json(list);
    }
    // ---- Feedback (same rules as supabase/migrations/*_feedback_reports.sql)
    const handler = () => {
      const r = active(s, uid);
      return !!r && aal === 'aal2' && (r.role === 'super_admin' || r.role === 'admin');
    };
    const withReplies = (r: Report) => ({ ...r, feedback_replies: s.replies.filter((x) => x.report_id === r.id).map(({ id, body, created_at, from_student }) => ({ id, body, created_at, from_student: !!from_student })) });
    if (path === '/rest/v1/feedback_reports') {
      if (!uid) return json({ code: '42501', message: 'permission denied for table feedback_reports' }, 401);
      if (method === 'POST') {
        const msg = String(body.message ?? '').trim();
        if (msg.length < 10 || msg.length > 2000 || !['bug', 'feedback'].includes(String(body.type)) || /\?/.test(String(body.page ?? '')))
          return json({ code: '23514', message: 'new row for relation "feedback_reports" violates check constraint' }, 400);
        const hour = s.reports.filter((r) => r.user_id === uid && Date.now() - Date.parse(r.created_at) < 3_600_000).length;
        if (hour >= 5) return json({ code: 'P0001', message: 'You have sent 5 reports in the last hour. Please wait a while before sending another.' }, 400);
        const now = new Date().toISOString();
        const r: Report = { id: crypto.randomUUID(), user_id: uid, type: String(body.type), message: msg, page: String(body.page ?? ''), context: (body.context as Record<string, string>) ?? {}, programme: (body.programme as string) ?? null, batch: (body.batch as string) ?? null, screenshot_path: null, status: 'new', created_at: now, updated_at: now, last_reply_at: null, seen_reply_at: null };
        s.reports.push(r);
        return json([r]);
      }
      const visible = s.reports.filter((r) => r.user_id === uid || handler());
      if (method === 'GET') {
        let list = visible;
        for (const k of ['user_id', 'type', 'status', 'programme', 'batch', 'id', 'assigned_to'] as const) {
          const raw = url.searchParams.get(k);
          if (raw === 'is.null') list = list.filter((r) => !r[k]);
          else if (raw) list = list.filter((r) => String(r[k]) === raw.replace(/^eq\./, ''));
        }
        return json([...list].sort((a, b) => b.created_at.localeCompare(a.created_at)).map(withReplies));
      }
      if (method === 'PATCH') {
        const r = visible.find((x) => x.id === url.searchParams.get('id')?.replace('eq.', ''));
        if (!r) return json([]);
        if ('status' in body && body.status !== r.status) {
          if (!handler()) return json({ code: '42501', message: "only the team can change a report's status" }, 403);
          s.audit.push({ id: s.audit.length + 1, at: NOW, actor: uid, action: 'feedback.status', entity: 'feedback_report', entity_id: r.id, details: { from: r.status, to: body.status } });
          r.status = String(body.status);
        }
        if ('assigned_to' in body && body.assigned_to !== (r.assigned_to ?? null)) {
          if (!handler()) return json({ code: '42501', message: 'only the team can assign a report' }, 403);
          const to = body.assigned_to as string | null;
          const st = to ? s.staff.get(to) : undefined;
          if (to && !(st && (st.role === 'admin' || st.role === 'super_admin'))) return json({ code: 'P0001', message: 'Reports can be assigned only to admins.' }, 400);
          r.assigned_to = to;
          s.audit.push({ id: s.audit.length + 1, at: NOW, actor: uid, action: 'feedback.assigned', entity: 'feedback_report', entity_id: r.id, details: { to: [...s.users.values()].find((u) => u.id === to)?.email ?? null } });
        }
        if ('seen_reply_at' in body) {
          if (r.user_id !== uid) return json({ code: '42501', message: 'only the sender can mark replies as seen' }, 403);
          r.seen_reply_at = String(body.seen_reply_at);
        }
        if ('screenshot_path' in body) {
          if (r.user_id !== uid || r.screenshot_path) return json({ code: '42501', message: 'a screenshot can be added once, by the sender' }, 403);
          r.screenshot_path = String(body.screenshot_path);
        }
        return json([{ id: r.id }]);
      }
    }
    if (path === '/rest/v1/rpc/feedback_handlers') {
      if (!handler()) return json({ code: '42501', message: 'only the team can see this' }, 403);
      return json(
        [...s.staff.entries()]
          .filter(([, x]) => x.role === 'admin' || x.role === 'super_admin')
          .map(([id]) => ({ user_id: id, email: [...s.users.values()].find((u) => u.id === id)!.email }))
          .sort((a, b) => a.email.localeCompare(b.email)),
      );
    }
    if (path === '/rest/v1/rpc/feedback_follow_up') {
      const r = s.reports.find((x) => x.id === body.report && x.user_id === uid);
      if (!r) return json({ code: 'P0002', message: 'No such report.' }, 404);
      const text = String(body.body ?? '').trim();
      if (!text || text.length > 2000) return json({ code: 'P0001', message: 'Write a message of up to 2000 characters.' }, 400);
      if (r.status === 'resolved' || r.status === 'closed') {
        if (Date.parse(NOW) - Date.parse(r.updated_at) > 30 * 86_400_000) return json({ code: 'P0001', message: 'This report was closed more than 30 days ago. Please send a new report.' }, 400);
        const from = r.status;
        r.status = r.assigned_to ? 'in_progress' : 'new';
        r.reopened_count = (r.reopened_count ?? 0) + 1;
        r.updated_at = NOW;
        s.audit.push({ id: s.audit.length + 1, at: NOW, actor: uid!, action: 'feedback.reopened', entity: 'feedback_report', entity_id: r.id, details: { from, to: r.status } });
      }
      const now = new Date().toISOString();
      s.replies.push({ id: crypto.randomUUID(), report_id: r.id, author_id: uid!, body: text, created_at: now, from_student: true });
      r.last_student_at = now;
      return json(r.status);
    }
    if (path === '/rest/v1/feedback_notes') {
      if (!handler()) return method === 'GET' ? json([]) : json({ code: '42501', message: 'new row violates row-level security policy for table "feedback_notes"' }, 403);
      if (method === 'GET') {
        const rid = url.searchParams.get('report_id')?.replace('eq.', '');
        return json(s.notes.filter((n) => n.report_id === rid));
      }
      if (method === 'POST') {
        s.notes.push({ id: crypto.randomUUID(), report_id: String(body.report_id), author_id: uid!, body: String(body.body).trim(), created_at: new Date().toISOString() });
        s.audit.push({ id: s.audit.length + 1, at: NOW, actor: uid!, action: 'feedback.note', entity: 'feedback_report', entity_id: String(body.report_id), details: {} });
        return route.fulfill({ status: 201, body: '' });
      }
    }
    if (path === '/rest/v1/feedback_replies' && method === 'POST') {
      if (!handler() || body.author_id !== uid) return json({ code: '42501', message: 'new row violates row-level security policy for table "feedback_replies"' }, 403);
      const r = s.reports.find((x) => x.id === body.report_id);
      if (!r) return json({ code: '23503', message: 'foreign key violation' }, 409);
      const now = new Date().toISOString();
      s.replies.push({ id: crypto.randomUUID(), report_id: r.id, author_id: uid!, body: String(body.body).trim(), created_at: now });
      r.last_reply_at = now;
      s.audit.push({ id: s.audit.length + 1, at: NOW, actor: uid!, action: 'feedback.reply', entity: 'feedback_report', entity_id: r.id, details: {} });
      return route.fulfill({ status: 201, body: '' });
    }
    const shot = /^\/storage\/v1\/object\/(sign\/)?feedback-screenshots\/(.+)$/.exec(path);
    if (shot) {
      const name = decodeURIComponent(shot[2]!);
      const owner = name.split('/')[0];
      if (!shot[1] && method === 'POST') {
        // The storage client sends a multipart form; the file part carries its own type, as the real server reads it.
        const raw = req.postDataBuffer() ?? Buffer.alloc(0);
        const outer = req.headers()['content-type'] ?? '';
        const parts = [...raw.toString('latin1').matchAll(/Content-Type: ([^\r\n]+)/gi)].map((m) => m[1]!.trim());
        const type = outer.startsWith('multipart/') ? (parts.at(-1) ?? '') : outer;
        const size = raw.length;
        if (owner !== uid) return json({ statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' }, 403);
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(type)) return json({ statusCode: '415', error: 'invalid_mime_type', message: `mime type ${type} is not supported` }, 415);
        if (size > 2_097_152) return json({ statusCode: '413', error: 'Payload too large', message: 'The object exceeded the maximum allowed size' }, 413);
        if (s.objects.has(name)) return json({ statusCode: '409', error: 'Duplicate', message: 'The resource already exists' }, 409);
        s.objects.set(name, { type, size });
        return json({ Key: `feedback-screenshots/${name}` });
      }
      if (shot[1]) {
        if (!(owner === uid || handler()) || !s.objects.has(name)) return json({ statusCode: '404', error: 'not_found', message: 'Object not found' }, 400);
        return json({ signedURL: `/object/sign/feedback-screenshots/${name}?token=t` });
      }
      return route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') });
    }
    if (path === '/rest/v1/records') return json([]);
    if (path === '/rest/v1/rpc/push_records') return json(((body.changes as object[]) ?? []).map((c, i) => ({ ...c, rev: i + 1, updated_at: NOW })));
    if (path === '/rest/v1/data_keys' && me) {
      // The account's wrapped data key stays on the server, like the real table.
      if (method === 'POST' && !s.dataKeys.has(me.id)) s.dataKeys.set(me.id, { by_password: body.by_password ?? null, by_recovery: body.by_recovery });
      if (method === 'PATCH' && s.dataKeys.has(me.id) && 'by_password' in body) Object.assign(s.dataKeys.get(me.id)!, { by_password: body.by_password });
      return json(method === 'GET' ? (s.dataKeys.has(me.id) ? [s.dataKeys.get(me.id)] : []) : method === 'POST' ? null : []);
    }
    // ---- Update 5: catalog, announcements, people, overview (same rules as the 20261109 migration)
    const audit = (action: string, entity: string, id: string, details: object, area: string) =>
      s.audit.push({ id: s.audit.length + 1, at: NOW, actor: uid ?? null, action, entity, entity_id: id, details: { ...details, area } });
    const idParam = () => url.searchParams.get('id')?.replace('eq.', '');
    if (path === '/rest/v1/catalog_versions') {
      if (method === 'GET') {
        let list = s.catalog.filter((v) => v.status === 'published' || can(s, uid, aal, 'area', 'catalog'));
        if (url.searchParams.get('status') === 'eq.published') list = list.filter((v) => v.status === 'published').sort((a, b) => (b.version ?? 0) - (a.version ?? 0));
        else list = [...list].reverse();
        const limit = Number(url.searchParams.get('limit') ?? 0);
        return json(limit ? list.slice(0, limit) : list);
      }
      if (method === 'POST') {
        if (!can(s, uid, aal, 'area', 'catalog')) return deny('catalog draft');
        const v = { id: `cat${s.catalog.length + 1}`, status: 'draft' as const, version: null, based_on: (body.based_on as number | null) ?? null, content: body.content, note: (body.note as string | null) ?? null, created_by: uid!, created_at: NOW, updated_at: NOW, published_at: null };
        s.catalog.push(v);
        audit('catalog.draft', 'catalog_version', v.id, {}, 'catalog');
        return json([v]);
      }
      const v = s.catalog.find((x) => x.id === idParam());
      if (!v) return json([]);
      if (method === 'PATCH') {
        if (v.status === 'published') return deny('a published catalog');
        if (!(can(s, uid, aal, 'area', 'catalog', 'admin') || (can(s, uid, aal, 'area', 'catalog') && v.created_by === uid))) return deny('someone else’s catalog draft');
        if (body.status === 'published' && !can(s, uid, aal, 'area', 'catalog', 'admin')) return json({ code: '42501', message: 'Only a catalog admin can publish.' }, 403);
        Object.assign(v, body, { updated_at: NOW });
        if (body.status === 'published') {
          v.version = Math.max(0, ...s.catalog.map((x) => x.version ?? 0)) + 1;
          v.published_at = NOW;
        }
        audit(body.status === 'published' ? 'catalog.published' : 'catalog.edited', 'catalog_version', v.id, { version: v.version }, 'catalog');
        return json([v]);
      }
      if (method === 'DELETE') {
        if (v.status !== 'draft' || !(can(s, uid, aal, 'area', 'catalog', 'admin') || v.created_by === uid)) return json([]);
        s.catalog = s.catalog.filter((x) => x !== v);
        s.courseFiles = s.courseFiles.filter((f) => f.version_id !== v.id);
        audit('catalog.deleted', 'catalog_version', v.id, {}, 'catalog');
        return json([{ id: v.id }]);
      }
    }
    if (path === '/rest/v1/catalog_course_files') {
      if (method === 'GET') {
        const vid = url.searchParams.get('version_id')?.replace('eq.', '');
        const rows = s.courseFiles
          .map((f) => ({ ...f, v: s.catalog.find((c) => c.id === f.version_id)! }))
          .filter((f) => f.v && (f.v.status === 'published' || can(s, uid, aal, 'area', 'catalog')))
          .filter((f) => !vid || f.version_id === vid)
          .filter((f) => url.searchParams.get('catalog_versions.status') !== 'eq.published' || f.v.status === 'published');
        return json(rows.map((f) => ({ version_id: f.version_id, programme_id: f.programme_id, content: f.content, catalog_versions: { version: f.v.version, status: f.v.status } })));
      }
      if (method === 'POST') {
        const v = s.catalog.find((c) => c.id === body.version_id);
        if (!v || v.status !== 'draft' || !can(s, uid, aal, 'area', 'catalog')) return deny('course file');
        s.courseFiles = s.courseFiles.filter((f) => !(f.version_id === v.id && f.programme_id === body.programme_id));
        s.courseFiles.push({ version_id: v.id, programme_id: String(body.programme_id), content: body.content });
        return route.fulfill({ status: 201, body: '' });
      }
    }
    if (path === '/rest/v1/announcements') {
      const staffView = can(s, uid, aal, 'area', 'content');
      if (method === 'GET') {
        if (!uid) return deny('announcements for anon');
        const p = s.profiles.get(uid);
        const list = s.announcements.filter(
          (a) =>
            staffView ||
            (a.status === 'published' &&
              a.starts_at <= NOW &&
              (!a.ends_at || a.ends_at > NOW) &&
              !!p &&
              (!a.programmes || a.programmes.includes(p.programme_id ?? '')) &&
              (!a.intakes || a.intakes.includes(p.intake ?? ''))),
        );
        return json([...list].reverse());
      }
      if (method === 'POST') {
        if (!staffView) return deny('announcement draft');
        const a = { programmes: null, intakes: null, ends_at: null, ...(body as object), id: `an${s.announcements.length + 1}`, status: 'draft' as const, created_by: uid!, created_at: new Date().toISOString(), updated_at: NOW, published_at: null } as Server['announcements'][number];
        a.starts_at ??= new Date().toISOString();
        s.announcements.push(a);
        audit('announcement.draft', 'announcement', a.id, { title: a.title }, 'content');
        return json([a]);
      }
      const a = s.announcements.find((x) => x.id === idParam());
      if (!a) return json([]);
      if (method === 'PATCH') {
        if (!staffView) return deny('announcement edit');
        const st = body.status as string | undefined;
        if (st && st !== a.status && (st === 'published' || st === 'archived') && !can(s, uid, aal, 'area', 'content', 'admin'))
          return json({ code: '42501', message: 'Only a content admin can publish or take down an announcement.' }, 403);
        if (a.status === 'published' && (!st || st === 'published') && ['title', 'body', 'programmes', 'intakes'].some((k) => k in body)) return json({ code: '42501', message: 'Take it down first, then edit it.' }, 403);
        Object.assign(a, body, { updated_at: NOW });
        if (st === 'published') a.published_at = NOW;
        audit(st && st !== 'draft' ? `announcement.${st}` : 'announcement.edited', 'announcement', a.id, { title: a.title }, 'content');
        return json([a]);
      }
      if (method === 'DELETE') {
        if (a.status !== 'draft' || !can(s, uid, aal, 'area', 'content', 'admin')) return json([]);
        s.announcements = s.announcements.filter((x) => x !== a);
        audit('announcement.deleted', 'announcement', a.id, { title: a.title }, 'content');
        return json([{ id: a.id }]);
      }
    }
    if (path === '/rest/v1/rpc/people_search') {
      if (!can(s, uid, aal, 'area', 'people', 'admin')) return json({ code: '42501', message: 'Only a people admin can look up accounts.' }, 403);
      const q = String(body.q ?? '').trim().toLowerCase();
      if (q.length < 3) return json({ code: 'P0001', message: 'Type at least 3 characters of a username or email.' }, 400);
      return json(
        [...s.users.values()]
          .filter((u) => u.email.includes(q) || (s.profiles.get(u.id)?.username ?? '').includes(q))
          .map((u) => {
            const p = s.profiles.get(u.id);
            return { user_id: u.id, email: u.email, username: p?.username ?? null, programme_id: p?.programme_id ?? null, intake: p?.intake ?? null, setup_complete: p?.setup_complete ?? false, created_at: NOW, last_sign_in_at: NOW, suspended: s.suspended.has(u.id), staff_role: s.staff.get(u.id)?.role ?? null };
          }),
      );
    }
    if (path === '/rest/v1/rpc/people_suspend') {
      if (!can(s, uid, aal, 'area', 'people', 'admin')) return json({ code: '42501', message: 'Only a people admin can suspend accounts.' }, 403);
      const target = String(body.target);
      if (s.staff.has(target)) return json({ code: '42501', message: 'That is a staff account: change it on the Team page.' }, 403);
      if (String(body.why ?? '').trim().length < 3) return json({ code: 'P0001', message: 'Give a reason (it goes in the audit log).' }, 400);
      if (body.suspend) s.suspended.add(target);
      else s.suspended.delete(target);
      audit(body.suspend ? 'person.suspended' : 'person.restored', 'user', target, { reason: String(body.why).trim() }, 'people');
      return json(null);
    }
    // ---- The user list, account details and removals (same rules as the 20261114 migration)
    const userById = (id: string) => [...s.users.values()].find((u) => u.id === id);
    const emailOf = (id: string | null) => (id ? (userById(id)?.email ?? null) : null);
    const openRemoval = (id: string) => s.removals.find((x) => x.user_id === id && (x.status === 'requested' || x.status === 'scheduled'));
    const isOwner = () => active(s, uid)?.role === 'super_admin' && aal === 'aal2';
    const err = (code: string, message: string, status = 400) => json({ code, message }, status);
    const studentCheck = (t: string) => (!userById(t) ? err('P0001', 'No such account.') : s.staff.has(t) ? err('42501', 'That is a staff account: change it on the Team page.', 403) : null);
    const later = (days: number) => new Date(Date.parse(NOW) + days * 86_400_000).toISOString();
    const lapse = () => s.removals.forEach((x) => x.status === 'requested' && Date.parse(NOW) - Date.parse(x.requested_at) > 14 * 86_400_000 && (x.status = 'expired'));
    const personRow = (u: User) => {
      const p = s.profiles.get(u.id);
      const r = openRemoval(u.id);
      return {
        user_id: u.id,
        email: u.email,
        username: p?.username ?? null,
        programme_id: p?.programme_id ?? null,
        intake: p?.intake ?? null,
        setup_complete: p?.setup_complete ?? false,
        created_at: NOW,
        last_sign_in_at: NOW,
        suspended: s.suspended.has(u.id),
        staff_role: s.staff.get(u.id)?.role ?? null,
        removal: r?.status ?? null,
        remove_after: r?.remove_after ?? null,
      };
    };
    if (path === '/rest/v1/rpc/people_list') {
      if (!can(s, uid, aal, 'area', 'people', 'admin')) return err('42501', 'Only a people admin can see accounts.', 403);
      const q = String(body.q ?? '').trim().toLowerCase();
      const state = String(body.state ?? 'all');
      const rows = [...s.users.values()]
        .map(personRow)
        .filter((p) => !q || p.email.toLowerCase().includes(q) || (p.username ?? '').includes(q))
        .filter((p) => !body.programme || p.programme_id === body.programme)
        .filter((p) =>
          state === 'active'
            ? !p.suspended && !p.staff_role
            : state === 'suspended'
              ? p.suspended
              : state === 'setup_unfinished'
                ? !p.setup_complete && !p.staff_role
                : state === 'removal'
                  ? !!p.removal
                  : state === 'staff'
                    ? !!p.staff_role
                    : true,
        );
      const off = Number(body.page_offset ?? 0);
      return json(rows.slice(off, off + Number(body.page_size ?? 50)).map((p) => ({ ...p, total: rows.length })));
    }
    if (path === '/rest/v1/rpc/people_detail') {
      if (!can(s, uid, aal, 'area', 'people', 'admin')) return err('42501', 'Only a people admin can see accounts.', 403);
      const u = userById(String(body.target));
      if (!u) return err('P0001', 'No such account.');
      lapse();
      const r = openRemoval(u.id);
      audit('person.viewed', 'user', u.id, {}, 'people');
      return json({
        ...personRow(u),
        two_step: u.factor,
        push_devices: 0,
        records: 0,
        reports: s.reports.filter((x) => x.user_id === u.id).map((x) => ({ id: x.id, type: x.type, status: x.status, created_at: NOW })),
        removal: r ? { id: r.id, status: r.status, reason: r.reason, requested_at: r.requested_at, requested_by: emailOf(r.requested_by), remove_after: r.remove_after } : null,
        history: s.audit
          .filter((a) => a.entity === 'user' && a.entity_id === u.id)
          .reverse()
          .map((a) => ({ at: a.at, action: a.action, actor: emailOf(a.actor), details: a.details })),
      });
    }
    if (path === '/rest/v1/rpc/people_request_removal') {
      const t = String(body.target);
      if (!can(s, uid, aal, 'area', 'people', 'admin') || isOwner()) return err('42501', 'Only a people admin asks for a removal (the super admin removes directly).', 403);
      if (String(body.why ?? '').trim().length < 3) return err('P0001', 'Give a reason (the super admin sees it, and it goes in the audit log).');
      const bad = studentCheck(t);
      if (bad) return bad;
      lapse();
      if (openRemoval(t)) return err('P0001', 'A removal is already asked for or scheduled for this account.');
      s.removals.push({
        id: `rm-${s.removals.length + 1}`,
        user_id: t,
        email: userById(t)!.email,
        status: 'requested',
        reason: String(body.why).trim(),
        requested_by: uid!,
        requested_at: NOW,
        decided_by: null,
        decided_at: null,
        decision_note: null,
        remove_after: null,
        done_at: null,
      });
      audit('person.removal_requested', 'user', t, { reason: String(body.why).trim() }, 'people');
      return json(null);
    }
    if (path === '/rest/v1/rpc/people_remove') {
      const t = String(body.target);
      if (!isOwner()) return err('42501', 'Only the super admin removes accounts. Admins ask for a removal instead.', 403);
      if (String(body.why ?? '').trim().length < 3) return err('P0001', 'Give a reason (it goes in the audit log).');
      const bad = studentCheck(t);
      if (bad) return bad;
      const at = body.permanent ? NOW : later(30);
      const r = openRemoval(t);
      if (r) Object.assign(r, { status: 'scheduled', decided_by: r.decided_by ?? uid, decided_at: NOW, remove_after: r.remove_after && r.remove_after < at ? r.remove_after : at });
      else
        s.removals.push({
          id: `rm-${s.removals.length + 1}`,
          user_id: t,
          email: userById(t)!.email,
          status: 'scheduled',
          reason: String(body.why).trim(),
          requested_by: uid!,
          requested_at: NOW,
          decided_by: uid!,
          decided_at: NOW,
          decision_note: null,
          remove_after: at,
          done_at: null,
        });
      s.suspended.add(t);
      audit(body.permanent ? 'person.removal_now' : 'person.removal_scheduled', 'user', t, { reason: String(body.why).trim(), remove_after: at }, 'people');
      return json(at);
    }
    if (path === '/rest/v1/rpc/people_decide_removal') {
      if (!isOwner()) return err('42501', 'Only the super admin decides removal requests.', 403);
      lapse();
      const r = s.removals.find((x) => x.id === body.request);
      if (!r) return err('P0001', 'No such request.');
      if (r.status === 'expired') return err('P0001', 'This request lapsed after 14 days. The admin can ask again.');
      if (r.status !== 'requested') return err('P0001', 'This request was already decided.');
      const note = String(body.note ?? '').trim();
      if (!body.approve && note.length < 3) return err('P0001', 'Say why you decline it (the admin sees this).');
      Object.assign(r, body.approve ? { status: 'scheduled', remove_after: later(30) } : { status: 'declined' }, { decided_by: uid, decided_at: NOW, decision_note: note || null });
      if (body.approve) s.suspended.add(r.user_id);
      audit(body.approve ? 'person.removal_approved' : 'person.removal_declined', 'user', r.user_id, { note: note || null }, 'people');
      return json(null);
    }
    if (path === '/rest/v1/rpc/people_cancel_removal') {
      const t = String(body.target);
      if (!can(s, uid, aal, 'area', 'people', 'admin')) return err('42501', 'Only a people admin can do this.', 403);
      if (String(body.why ?? '').trim().length < 3) return err('P0001', 'Give a reason (it goes in the audit log).');
      const r = openRemoval(t);
      if (!r) return err('P0001', 'Nothing to cancel: no removal is pending for this account.');
      const was = r.status;
      Object.assign(r, { status: 'restored', decided_by: uid, decided_at: NOW, decision_note: String(body.why).trim() });
      if (was === 'scheduled') s.suspended.delete(t);
      audit(was === 'scheduled' ? 'person.removal_cancelled' : 'person.removal_withdrawn', 'user', t, { reason: String(body.why).trim() }, 'people');
      return json(null);
    }
    if (path === '/rest/v1/rpc/people_removals') {
      if (!can(s, uid, aal, 'area', 'people', 'admin')) return err('42501', 'Only a people admin can see removals.', 403);
      lapse();
      const order = (x: { status: string }) => (x.status === 'requested' ? 0 : x.status === 'scheduled' ? 1 : 2);
      return json(
        s.removals
          .filter((x) => isOwner() || x.requested_by === uid)
          .sort((a, b) => order(a) - order(b))
          .map((x) => ({ ...x, requested_by: emailOf(x.requested_by), decided_by: emailOf(x.decided_by) })),
      );
    }
    if (path === '/functions/v1/account-removals') {
      if (!isOwner()) return json({ error: 'Forbidden' }, 403);
      let removed = 0;
      for (const r of s.removals.filter((x) => x.status === 'scheduled' && (x.remove_after ?? '') <= NOW)) {
        const u = userById(r.user_id);
        if (u) for (const [k, v] of s.users) if (v === u) s.users.delete(k);
        Object.assign(r, { status: 'done', done_at: NOW });
        audit('person.removed', 'user', r.user_id, { email: r.email }, 'people');
        removed++;
      }
      return json({ removed, failed: [] });
    }
    // ---- Releases 2 and 3 (same rules as the 20261115 migration)
    if (path === '/rest/v1/site_settings' && method === 'GET') return json(Object.entries(s.site).map(([key, value]) => ({ key, value })));
    if (path === '/rest/v1/rpc/site_set') {
      if (!isOwner()) return err('42501', 'Only the super admin changes site settings.', 403);
      const k = String(body.k);
      const v = (body.v ?? {}) as Record<string, unknown>;
      if (!(k in s.site)) return err('22023', 'Unknown setting.');
      if (k === 'notice' && String(v.text ?? '').length > 300) return err('P0001', 'Keep the notice to 300 characters.');
      s.site[k] = k === 'features' ? { ...s.site.features, ...v } : k === 'notice' ? { text: String(v.text ?? '').trim(), starts_at: v.starts_at ?? null, ends_at: v.ends_at ?? null } : v;
      audit(`site.${k}`, 'site', k, s.site[k]!, 'site');
      return json(null);
    }
    if (path === '/rest/v1/rpc/signup_lists') {
      if (!isOwner()) return err('42501', 'Only the super admin sees these lists.', 403);
      return json(s.signupLists);
    }
    if (path === '/rest/v1/rpc/signup_allow' || path === '/rest/v1/rpc/signup_block') {
      const list = path.endsWith('allow') ? 'allowed' : 'blocked';
      if (!isOwner()) return err('42501', 'Only the super admin can do this.', 403);
      const e = String(body.target_email ?? '').trim().toLowerCase();
      const on = list === 'allowed' ? !!body.allowed : !!body.blocked;
      if (list === 'blocked' && on && String(body.why ?? '').trim().length < 3) return err('P0001', 'Give a reason (it goes in the audit log).');
      s.signupLists = s.signupLists.filter((x) => !(x.list === list && x.email === e));
      if (on) s.signupLists.push({ list, email: e, note: (body.why as string | null) ?? null, added_at: NOW });
      audit(`signup.${on ? list : list === 'allowed' ? 'unallowed' : 'unblocked'}`, 'email', e, { reason: body.why ?? null }, 'site');
      return json(null);
    }
    const actionable = (t: string) => {
      const u = userById(t);
      if (!u) return err('P0001', 'No such account.');
      if (t === uid) return err('42501', 'Not on your own account.', 403);
      const role = s.staff.get(t)?.role;
      if (role === 'super_admin') return err('42501', 'Not on the super admin’s account.', 403);
      if (role && !isOwner()) return err('42501', 'That is a staff account: only the super admin can do this.', 403);
      return null;
    };
    if (path === '/rest/v1/rpc/people_sign_out') {
      const t = String(body.target);
      if (!can(s, uid, aal, 'area', 'people', 'admin')) return err('42501', 'Only a people admin can do this.', 403);
      if (String(body.why ?? '').trim().length < 3) return err('P0001', 'Give a reason (it goes in the audit log).');
      const bad = actionable(t);
      if (bad) return bad;
      s.signedOut.push(t);
      audit('person.signed_out', 'user', t, { reason: String(body.why).trim() }, 'people');
      return json(null);
    }
    if (path === '/rest/v1/rpc/people_password_reset') {
      const t = String(body.target);
      if (!can(s, uid, aal, 'area', 'people', 'admin')) return err('42501', 'Only a people admin can do this.', 403);
      const bad = actionable(t);
      if (bad) return bad;
      audit('person.password_reset_sent', 'user', t, {}, 'people');
      return json(userById(t)!.email);
    }
    if (path === '/rest/v1/rpc/people_release_username') {
      const t = String(body.target);
      if (!can(s, uid, aal, 'area', 'people', 'admin')) return err('42501', 'Only a people admin can do this.', 403);
      if (String(body.why ?? '').trim().length < 3) return err('P0001', 'Give a reason (it goes in the audit log).');
      if (body.reserve && !isOwner()) return err('42501', 'Only the super admin reserves names.', 403);
      const bad = actionable(t);
      if (bad) return bad;
      const p = s.profiles.get(t);
      if (!p?.username) return err('P0001', 'This account has no username.');
      const old = p.username;
      p.username = null;
      if (body.reserve) s.reserved.add(old);
      audit('person.username_released', 'user', t, { reason: String(body.why).trim(), username: old, reserved: !!body.reserve }, 'people');
      return json(null);
    }
    if (path === '/rest/v1/rpc/username_reserve') {
      if (!isOwner()) return err('42501', 'Only the super admin reserves names.', 403);
      if (String(body.why ?? '').trim().length < 3) return err('P0001', 'Give a reason (it goes in the audit log).');
      const n = String(body.name ?? '').trim().toLowerCase();
      if (!/^[a-z][a-z0-9._]{2,29}$/.test(n)) return err('P0001', 'That isn’t a possible username.');
      if (body.reserved && [...s.profiles.values()].some((x) => x.username === n)) return err('P0001', 'Someone uses that name now. Release it from their account first.');
      if (body.reserved) s.reserved.add(n);
      else s.reserved.delete(n);
      audit(body.reserved ? 'username.reserved' : 'username.freed', 'username', n, { reason: String(body.why).trim() }, 'site');
      return json(null);
    }
    if (path === '/rest/v1/rpc/reserved_usernames_list') {
      if (!isOwner()) return err('42501', 'Only the super admin sees reserved names.', 403);
      return json([...s.reserved].sort().map((name) => ({ name })));
    }
    if (path === '/rest/v1/rpc/staff_reset_two_step') {
      const t = String(body.target);
      if (!isOwner()) return err('42501', 'Only the super admin resets two-step sign-in.', 403);
      if (String(body.why ?? '').trim().length < 3) return err('P0001', 'Give a reason (it goes in the audit log).');
      if (!s.staff.has(t)) return err('P0001', 'That isn’t a staff account.');
      const u = userById(t);
      if (u) u.factor = false;
      s.twoStepReset.push(t);
      audit('staff.two_step_reset', 'user', t, { reason: String(body.why).trim() }, 'people');
      return json(null);
    }
    if (path === '/rest/v1/rpc/staff_usage') {
      const r0 = active(s, uid);
      if (!r0 || aal !== 'aal2' || r0.role === 'rep') return err('42501', 'Only admins see usage.', 403);
      const students = [...s.users.values()].filter((u) => !s.staff.has(u.id)).length;
      const by = (f: 'programme_id' | 'intake') =>
        [...s.profiles.values()].reduce<Record<string, number>>((o, p) => ((o[p[f] ?? 'unknown'] = (o[p[f] ?? 'unknown'] ?? 0) + 1), o), {});
      return json({
        accounts: s.users.size,
        students,
        set_up: [...s.profiles.values()].filter((p) => p.setup_complete).length,
        active_7d: s.users.size,
        active_30d: s.users.size,
        new_7d: 1,
        by_programme: by('programme_id'),
        by_intake: by('intake'),
        push_devices: s.pushSubs.size,
        push_students: new Set([...s.pushSubs.values()].map((x) => x.user)).size,
        reports_open: s.reports.filter((x) => x.status === 'new' || x.status === 'in_progress').length,
        records: 0,
        storage_bytes: { avatars: 2048 },
      });
    }
    if (path === '/rest/v1/rpc/audit_note_export') {
      if (!active(s, uid) || aal !== 'aal2') return err('42501', 'Staff only.', 403);
      audit('audit.exported', 'audit_log', '', { rows: body.row_count, filters: body.filters }, '');
      return json(null);
    }
    if (path === '/rest/v1/rpc/data_requests_list') {
      if (!isOwner()) return err('42501', 'Only the super admin handles data requests.', 403);
      return json([...s.dataRequests].sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open') || a.due_on.localeCompare(b.due_on)));
    }
    if (path === '/rest/v1/rpc/data_request_save') {
      if (!isOwner()) return err('42501', 'Only the super admin handles data requests.', 403);
      const email = String(body.req_email ?? '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err('P0001', 'Enter the email address the request came from.');
      if (body.req_status === 'declined' && String(body.req_notes ?? '').trim().length < 3) return err('P0001', 'Note why it was declined.');
      const received = String(body.received);
      const due = (body.due as string | null) ?? new Date(Date.parse(`${received}T00:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10);
      const row = { email, kind: String(body.req_kind), received_on: received, due_on: due, status: String(body.req_status), notes: String(body.req_notes ?? '').trim(), done_at: body.req_status === 'open' ? null : NOW };
      let id = body.request as string | null;
      if (id) Object.assign(s.dataRequests.find((x) => x.id === id)!, row);
      else {
        id = `dr-${s.dataRequests.length + 1}`;
        s.dataRequests.push({ id, created_at: NOW, ...row });
      }
      audit(body.request ? `data_request.${row.status}` : 'data_request.added', 'data_request', id, { kind: row.kind, email }, '');
      return json(id);
    }
    if (path === '/rest/v1/rpc/staff_overview') {
      const r = active(s, uid);
      if (!r || aal !== 'aal2') return json({ code: '42501', message: 'Staff only.' }, 403);
      const out: Record<string, number> = {};
      if (r.role !== 'rep') Object.assign(out, { reports_open: s.reports.filter((x) => x.status === 'new' || x.status === 'in_progress').length, reports_new: s.reports.filter((x) => x.status === 'new').length });
      out.calendar_drafts = s.versions.filter((v) => v.status === 'draft' || v.status === 'submitted').length;
      if (can(s, uid, aal, 'area', 'catalog')) out.catalog_drafts = s.catalog.filter((c) => c.status === 'draft').length;
      if (can(s, uid, aal, 'area', 'content')) out.announcements_live = s.announcements.filter((a) => a.status === 'published').length;
      if (can(s, uid, aal, 'area', 'people', 'admin')) Object.assign(out, { accounts: s.users.size, accounts_this_week: s.users.size, setup_unfinished: [...s.profiles.values()].filter((p) => !p.setup_complete).length });
      if (can(s, uid, aal, 'area', 'people', 'admin')) out.removals_scheduled = s.removals.filter((x) => x.status === 'scheduled').length;
      if (r.role === 'super_admin') out.removal_requests = s.removals.filter((x) => x.status === 'requested').length;
      if (r.role === 'super_admin') Object.assign(out, { data_requests_open: s.dataRequests.filter((x) => x.status === 'open').length, data_requests_due: 0 });
      return json(out);
    }
    // ---- Exam routines and offered sections (same rules as the 20261112 migration)
    if (path === '/rest/v1/exam_routines' && uid) {
      if (method === 'GET') {
        const tid = url.searchParams.get('trimester_id')?.replace('eq.', '');
        return json(s.exams.filter((e) => e.trimester_id === tid && (e.status === 'published' || can(s, uid, aal, 'calendar', series(e.trimester_id)))));
      }
      if (method === 'POST') {
        const tid = String(body.trimester_id);
        if (!can(s, uid, aal, 'calendar', series(tid))) return deny('exam routine draft');
        const e = { id: `ex${s.exams.length + 1}`, trimester_id: tid, exam: String(body.exam), status: 'draft' as const, rows: (body.rows as unknown[]) ?? [], note: null, updated_at: NOW, published_at: null };
        s.exams.push(e);
        s.audit.push({ id: s.audit.length + 1, at: NOW, actor: uid, action: 'exams.draft', entity: 'exam_routine', entity_id: e.id, details: { exam: e.exam } });
        return json([e]);
      }
      if (method === 'PATCH') {
        const e = s.exams.find((x) => x.id === url.searchParams.get('id')?.replace('eq.', ''));
        if (!e || !can(s, uid, aal, 'calendar', series(e.trimester_id))) return json([]);
        const admin = can(s, uid, aal, 'calendar', series(e.trimester_id), 'admin');
        if ((body.status === 'published' || (e.status === 'published' && 'rows' in body)) && !admin) return json({ code: '42501', message: 'Only an admin for this calendar can publish an exam routine.' }, 403);
        const publishing = body.status === 'published' && e.status !== 'published';
        Object.assign(e, body, { updated_at: NOW });
        if (publishing) e.published_at = NOW;
        s.audit.push({ id: s.audit.length + 1, at: NOW, actor: uid, action: publishing ? 'exams.published' : 'exams.edited', entity: 'exam_routine', entity_id: e.id, details: { exam: e.exam } });
        return json([e]);
      }
    }
    if (path === '/rest/v1/rpc/offered_sections_import') {
      if (!can(s, uid, aal, 'area', 'catalog', 'admin')) return json({ code: '42501', message: 'Only a programmes-and-courses admin can import offered sections.' }, 403);
      const tid = String(body.trimester);
      const items = (body.items as { code: string; section: string; title: string; kind: string; teacher?: string; sessions: unknown[] }[]) ?? [];
      for (const i of items) {
        s.templates = s.templates.filter((t) => !(t.trimester_id === tid && t.course_code === i.code && t.section === i.section));
        s.templates.push({ id: crypto.randomUUID(), trimester_id: tid, course_code: i.code, section: i.section, kind: i.kind, title: i.title, teacher: i.teacher ?? null, sessions: i.sessions, verified: true, report_count: 0, author_name: null, updated_at: NOW });
      }
      s.audit.push({ id: s.audit.length + 1, at: NOW, actor: uid!, action: 'offered.imported', entity: 'section_templates', entity_id: tid, details: { sections: items.length } });
      return json(items.length);
    }
    // ---- Phone notifications (same rules as the 20261111 migration)
    if (path === '/rest/v1/push_subscriptions' && uid) {
      if (method === 'POST') {
        const endpoint = String(body.endpoint ?? '');
        if (!/^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com)\//.test(endpoint)) return json({ code: '23514', message: 'violates check constraint' }, 400);
        if (s.staff.has(uid)) return json({ code: '42501', message: 'Staff accounts don’t get planner notifications.' }, 403);
        const id = crypto.randomUUID();
        s.pushSubs.set(id, { user: uid, endpoint });
        return json([{ id }]);
      }
      if (method === 'DELETE') {
        const id = url.searchParams.get('id')?.replace('eq.', '');
        const endpoint = url.searchParams.get('endpoint')?.replace('eq.', '');
        for (const [k, v] of s.pushSubs) if (v.user === uid && (k === id || v.endpoint === endpoint)) {
          s.pushSubs.delete(k);
          s.pushScheduled.delete(k);
        }
        return json([]);
      }
    }
    if (path === '/rest/v1/rpc/push_schedule' && uid) {
      const sub = s.pushSubs.get(String(body.subscription));
      if (!sub || sub.user !== uid) return json({ code: 'P0002', message: 'Turn notifications on again on this device.' }, 404);
      const items = (body.items as { send_at: string; body: string; ttl: number }[]) ?? [];
      s.pushScheduled.set(String(body.subscription), items);
      return json(items.length);
    }
    if (path.startsWith('/rest/v1/')) return json(method === 'GET' ? [] : {});
    if (path.startsWith('/storage/v1/')) return json({ Key: 'x' });
    return route.fulfill({ status: 404, body: '{}' });
  });
}
