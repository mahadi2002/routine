import type { BrowserContext, Page, Route } from '@playwright/test';

/**
 * A stateful stand-in for the Supabase project at http://127.0.0.1:54321 (the staff build's URL): auth (sign-up,
 * password sign-in, refresh, recover, user update, logout), the `records` sync table and `push_records` RPC with
 * per-user isolation like the RLS policies, and storage. Shared across contexts so two devices or two users can meet.
 */
export interface User {
  id: string;
  email: string;
  password: string;
  confirmed: boolean;
  meta: Record<string, unknown>;
}
export interface Row {
  owner: string;
  tbl: string;
  id: string;
  data: unknown;
  deleted: boolean;
  updated_at: string;
  rev: number;
}
export interface Server {
  users: Map<string, User>;
  rows: Row[];
  rev: number;
  /** Refresh tokens that still work, by token. */
  refresh: Map<string, string>;
  calls: { path: string; method: string; status: number; uid?: string }[];
  /** Fault injection. */
  fail?: { match: RegExp; status?: number; abort?: boolean; delayMs?: number; times?: number };
  /** Access tokens expire at this unix time (seconds). */
  tokenExp: number;
  recover: string[];
  /** public.profiles rows by user id (absent for accounts the test doesn't give one). */
  profiles: Map<string, Profile>;
  /** public.data_keys rows (wrapped data keys) by user id. */
  dataKeys: Map<string, { by_password: unknown; by_recovery: unknown }>;
  /** The key-escrow function's copies by user id, and whether the session counts as proven by an email link. */
  escrow: Map<string, string>;
  /** A password sign-in counts as proof for recovering the key, like an email link. */
  passwordProof?: boolean;
  emailProof: boolean;
}
export interface Profile {
  username: string | null;
  username_changed_at: string | null;
  programme_id: string | null;
  intake: string | null;
  setup_complete: boolean;
}

export function newServer(): Server {
  return { users: new Map(), rows: [], rev: 0, refresh: new Map(), calls: [], tokenExp: 4102444800, recover: [], profiles: new Map(), dataKeys: new Map(), escrow: new Map(), emailProof: false };
}

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const jwt = (uid: string, exp: number) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: uid, role: 'authenticated', aud: 'authenticated', exp })}.sig`;

function uidOf(route: Route): string | undefined {
  const h = route.request().headers()['authorization'] ?? '';
  const tok = h.replace(/^Bearer /, '');
  const part = tok.split('.')[1];
  if (!part) return undefined;
  try {
    const p = JSON.parse(Buffer.from(part, 'base64url').toString()) as { sub?: string; exp?: number };
    if (p.exp && p.exp * 1000 < Date.now()) return 'EXPIRED';
    return p.sub;
  } catch {
    return undefined;
  }
}

const userJson = (u: User) => ({
  id: u.id,
  aud: 'authenticated',
  role: 'authenticated',
  email: u.email,
  email_confirmed_at: u.confirmed ? '2026-10-01T00:00:00Z' : null,
  app_metadata: { provider: 'email' },
  user_metadata: u.meta,
  identities: [{ id: u.id, provider: 'email' }],
  created_at: '2026-10-01T00:00:00Z',
});

export function session(s: Server, u: User) {
  const refresh = `r-${u.id}-${Math.random().toString(36).slice(2)}`;
  s.refresh.set(refresh, u.id);
  return { access_token: jwt(u.id, s.tokenExp), refresh_token: refresh, token_type: 'bearer', expires_in: 3600, expires_at: s.tokenExp, user: userJson(u) };
}

export function addUser(s: Server, email: string, password: string, confirmed = true, meta: Record<string, unknown> = { has_password: true }): User {
  const u: User = { id: crypto.randomUUID(), email: email.toLowerCase(), password, confirmed, meta };
  s.users.set(u.email, u);
  return u;
}

/** Gives a user a server profile, as the database does for every new account. */
export function addProfile(s: Server, u: User, p: Partial<Profile> = {}): Profile {
  const row: Profile = { username: null, username_changed_at: null, programme_id: null, intake: null, setup_complete: false, ...p };
  s.profiles.set(u.id, row);
  return row;
}

/** Same rules as private.username_problem(). */
function usernameProblem(s: Server, name: string, me: string): string | null {
  if (name.length < 3) return 'Use at least 3 characters.';
  if (name.length > 30) return 'Use at most 30 characters.';
  if (!/^[a-z]/.test(name)) return 'Start with a letter.';
  if (!/^[a-z0-9._]+$/.test(name)) return 'Use only letters, numbers, dots and underscores.';
  if (/\.\./.test(name) || /[._]$/.test(name)) return "Don't end with a dot or underscore, or use two dots together.";
  if (['admin', 'root', 'staff', 'support', 'routine', 'uiu', 'test'].includes(name)) return 'That username is reserved.';
  if ([...s.profiles].some(([id, p]) => p.username === name && id !== me)) return 'That username is taken.';
  return null;
}

const err = (route: Route, status: number, code: string, msg: string) => route.fulfill({ status, json: { code: status, error_code: code, msg, error: code, error_description: msg } });

export async function install(target: Page | BrowserContext, s: Server) {
  await target.route('http://127.0.0.1:54321/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();
    const log = (status: number, uid?: string) => s.calls.push({ path: path + url.search, method, status, uid });
    if (s.fail && s.fail.match.test(path + url.search) && (s.fail.times === undefined || s.fail.times > 0)) {
      if (s.fail.times !== undefined) s.fail.times--;
      if (s.fail.delayMs) await new Promise((r) => setTimeout(r, s.fail!.delayMs));
      if (s.fail.abort) {
        log(0);
        return route.abort('failed');
      }
      if (s.fail.status) {
        log(s.fail.status);
        return route.fulfill({ status: s.fail.status, json: { message: 'injected failure', code: 'XX000' } });
      }
    }
    let body: Record<string, unknown> = {};
    try {
      body = (req.postDataJSON() as Record<string, unknown>) ?? {};
    } catch {
      body = {};
    }

    // ---- Auth
    if (path === '/auth/v1/signup') {
      const email = String(body.email ?? '').toLowerCase();
      const existing = s.users.get(email);
      log(200);
      // Like Supabase with confirmations on: an existing email gets a look-alike response, no new user.
      if (existing) return route.fulfill({ json: { ...userJson(existing), identities: [] } });
      const u = addUser(s, email, String(body.password ?? ''), false, (body.data as Record<string, unknown>) ?? { has_password: true });
      return route.fulfill({ json: userJson(u) });
    }
    if (path === '/auth/v1/token') {
      const grant = url.searchParams.get('grant_type');
      if (grant === 'password') {
        const u = s.users.get(String(body.email ?? '').toLowerCase());
        if (!u || u.password !== body.password) {
          log(400);
          return err(route, 400, 'invalid_credentials', 'Invalid login credentials');
        }
        if (!u.confirmed) {
          log(400);
          return err(route, 400, 'email_not_confirmed', 'Email not confirmed');
        }
        s.passwordProof = true;
        log(200, u.id);
        return route.fulfill({ json: session(s, u) });
      }
      if (grant === 'pkce') {
        // A reset link (PKCE): the code stands for the last email that asked for one.
        const u = s.users.get(String(s.recover.at(-1) ?? '').toLowerCase());
        if (!u || body.auth_code !== 'reset-code') {
          log(400);
          return err(route, 400, 'flow_state_not_found', 'invalid flow state, no valid flow state found');
        }
        log(200, u.id);
        return route.fulfill({ json: session(s, u) });
      }
      if (grant === 'refresh_token') {
        const uid = s.refresh.get(String(body.refresh_token ?? ''));
        const u = [...s.users.values()].find((x) => x.id === uid);
        if (!u) {
          log(400);
          return err(route, 400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
        }
        s.refresh.delete(String(body.refresh_token));
        log(200, u.id);
        return route.fulfill({ json: session(s, u) });
      }
    }
    if (path === '/auth/v1/recover') {
      s.recover.push(String(body.email ?? ''));
      log(200);
      return route.fulfill({ json: {} });
    }
    if (path === '/auth/v1/otp') {
      log(200);
      return route.fulfill({ json: {} });
    }
    if (path === '/auth/v1/logout') {
      log(204);
      return route.fulfill({ status: 204, body: '' });
    }
    if (path === '/auth/v1/user') {
      const uid = uidOf(route);
      const u = [...s.users.values()].find((x) => x.id === uid);
      if (!u) {
        log(401);
        return err(route, 401, 'bad_jwt', 'invalid JWT');
      }
      if (method === 'PUT') {
        if (typeof body.password === 'string') u.password = body.password;
        if (body.data) u.meta = { ...u.meta, ...(body.data as object) };
        if (typeof body.email === 'string') {
          /* confirmation needed: unchanged until confirmed */
        }
      }
      log(200, u.id);
      return route.fulfill({ json: userJson(u) });
    }
    if (path.startsWith('/auth/v1/')) {
      log(200);
      return route.fulfill({ json: {} });
    }

    // ---- Data (RLS: a user only ever reads and writes their own rows)
    const uid = uidOf(route);
    if (path === '/rest/v1/rpc/push_records') {
      if (!uid || uid === 'EXPIRED') {
        log(401, uid);
        return route.fulfill({ status: 401, json: { message: 'JWT expired', code: 'PGRST301' } });
      }
      const changes = (body.changes as { tbl: string; id: string; data: unknown; deleted: boolean }[]) ?? [];
      const out: Row[] = [];
      for (const c of changes) {
        const row: Row = { owner: uid, tbl: c.tbl, id: c.id, data: c.data, deleted: !!c.deleted, updated_at: new Date().toISOString(), rev: ++s.rev };
        s.rows = s.rows.filter((r) => !(r.owner === uid && r.tbl === c.tbl && r.id === c.id));
        s.rows.push(row);
        out.push(row);
      }
      log(200, uid);
      return route.fulfill({ json: out.map(({ owner: _o, ...r }) => r) });
    }
    if (path === '/rest/v1/records') {
      if (!uid || uid === 'EXPIRED') {
        log(401, uid);
        return route.fulfill({ status: 401, json: { message: 'JWT expired', code: 'PGRST301' } });
      }
      const gt = Number((url.searchParams.get('rev') ?? 'gt.0').replace('gt.', ''));
      const limit = Number(url.searchParams.get('limit') ?? 1000);
      const mine = s.rows.filter((r) => r.owner === uid && r.rev > gt).sort((a, b) => a.rev - b.rev).slice(0, limit);
      log(200, uid);
      return route.fulfill({ json: mine.map(({ owner: _o, ...r }) => r) });
    }
    if (path === '/rest/v1/data_keys') {
      if (!uid || uid === 'EXPIRED') {
        log(401, uid);
        return route.fulfill({ status: 401, json: { message: 'JWT expired', code: 'PGRST301' } });
      }
      const row = s.dataKeys.get(uid);
      if (method === 'POST') {
        if (row) {
          log(409, uid);
          return route.fulfill({ status: 409, json: { message: 'duplicate key', code: '23505' } });
        }
        s.dataKeys.set(uid, { by_password: body.by_password ?? null, by_recovery: body.by_recovery });
      } else if (method === 'PATCH' && row) {
        if ('by_password' in body) row.by_password = body.by_password;
      }
      log(200, uid);
      return route.fulfill({ json: method === 'GET' ? (row ? [row] : []) : method === 'POST' ? null : [] });
    }
    if (path === '/rest/v1/profiles') {
      const p = uid ? s.profiles.get(uid) : undefined;
      log(200, uid);
      return route.fulfill({ json: p ? [p] : [] });
    }
    if (path === '/rest/v1/rpc/username_check' || path === '/rest/v1/rpc/set_username' || path === '/rest/v1/rpc/complete_setup') {
      const p = uid ? s.profiles.get(uid) : undefined;
      if (!uid || !p) {
        log(401, uid);
        return route.fulfill({ status: 401, json: { message: 'Sign in first.', code: '42501' } });
      }
      const name = String(body.name ?? '').trim().toLowerCase();
      if (path.endsWith('username_check')) {
        log(200, uid);
        return route.fulfill({ json: usernameProblem(s, name, uid) });
      }
      if (path.endsWith('set_username')) {
        const problem = usernameProblem(s, name, uid);
        if (problem) {
          log(400, uid);
          return route.fulfill({ status: 400, json: { message: problem, code: 'P0001' } });
        }
        p.username = name;
        p.username_changed_at = new Date().toISOString();
        log(200, uid);
        return route.fulfill({ json: name });
      }
      if (!p.username) {
        log(400, uid);
        return route.fulfill({ status: 400, json: { message: 'Choose a username first.', code: 'P0001' } });
      }
      p.programme_id = String(body.programme ?? '');
      p.intake = String(body.intake_code ?? '');
      p.setup_complete = true;
      log(204, uid);
      return route.fulfill({ status: 204, body: '' });
    }
    if (path === '/rest/v1/rpc/my_staff_ended') {
      log(200, uid);
      return route.fulfill({ json: null });
    }
    if (path.startsWith('/rest/v1/rpc/my_staff')) {
      log(200, uid);
      return route.fulfill({ json: [] });
    }
    if (path.startsWith('/rest/v1/')) {
      log(200, uid);
      return route.fulfill({ json: method === 'GET' ? [] : {} });
    }
    if (path.startsWith('/storage/v1/')) {
      log(200, uid);
      if (method === 'GET') return route.fulfill({ status: 404, json: { message: 'not found' } });
      return route.fulfill({ json: { Key: 'avatars/x' } });
    }
    if (path === '/functions/v1/sign-in-username') {
      // Same answer for an unknown username and a wrong password.
      const name = String(body.username ?? '').trim().toLowerCase();
      const id = [...s.profiles].find(([, p]) => p.username === name)?.[0];
      const u = [...s.users.values()].find((x) => x.id === id);
      if (!u || u.password !== body.password) {
        log(401);
        return route.fulfill({ status: 401, json: { error: 'Wrong username or password.' } });
      }
      log(200, u.id);
      const ses = session(s, u);
      return route.fulfill({ json: { access_token: ses.access_token, refresh_token: ses.refresh_token } });
    }
    if (path === '/functions/v1/key-escrow' && uid) {
      const body = route.request().postDataJSON() as { action: string; key?: string };
      if (body.action === 'deposit') {
        if (!s.escrow.has(uid)) s.escrow.set(uid, body.key!);
        log(200, uid);
        return route.fulfill({ json: { saved: true } });
      }
      const key = s.escrow.get(uid);
      if (!(s.emailProof || s.passwordProof) || !key) {
        log(403, uid);
        return route.fulfill({ status: 403, json: { error: 'open the link in your email first' } });
      }
      log(200, uid);
      return route.fulfill({ json: { key } });
    }
    if (path.startsWith('/functions/v1/')) {
      log(200, uid);
      return route.fulfill({ json: {} });
    }
    log(404);
    return route.fulfill({ status: 404, json: {} });
  });
}
