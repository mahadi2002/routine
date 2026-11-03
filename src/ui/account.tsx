import type { SupabaseClient, User } from '@supabase/supabase-js';
import Dexie from 'dexie';
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { USER_TABLES, type RoutineDB } from '../db/db';
import { staffCan, type StaffInfo, type StaffRole, type StaffScope } from '../engine/staff';
import { supabaseBackend } from '../sync/supabaseBackend';
import { OtherAccountDataError, pendingCount, resetSync, syncOnce } from '../sync/sync';

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

/** False when the site is built without a Supabase project: the app stays local-only. */
export const accountsConfigured = !!(URL_ && KEY);

let clientPromise: Promise<SupabaseClient> | null = null;
/** supabase-js is loaded only when accounts are configured. */
export function getClient(): Promise<SupabaseClient> {
  if (!accountsConfigured) return Promise.reject(new Error('Accounts are not configured'));
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(URL_!, KEY!, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } }),
  );
  return clientPromise;
}

/**
 * Whether this device holds a saved sign-in (supabase-js keeps it in localStorage as
 * `sb-<project ref>-auth-token`). Read synchronously, so it works offline and before the client loads.
 */
export function hasStoredSession(): boolean {
  if (!accountsConfigured) return false;
  try {
    return localStorage.getItem(`sb-${new URL(URL_!).hostname.split('.')[0]}-auth-token`) !== null;
  } catch {
    return false;
  }
}

/** A sign-in link is being completed (PKCE code in the URL). */
export const signingInFromLink = () => new URLSearchParams(location.search).has('code');

export type SyncState = 'idle' | 'syncing' | 'offline' | 'error' | 'otherAccount';

/** The account's row in public.profiles: what the server knows besides the sign-in. */
export interface ServerProfile {
  username: string | null;
  usernameChangedAt: string | null;
  programmeId: string | null;
  intake: string | null;
  setupComplete: boolean;
}

/** Supabase's answer when a database rule refuses a new account; here, the UIU-only rule. */
const UIU_ONLY = 'Use your UIU email address (ending in uiu.ac.bd).';
const authMessage = (m: string) => (/database error saving new user|uiu email/i.test(m) ? UIU_ONLY : m);

export interface Account {
  configured: boolean;
  ready: boolean;
  user: User | null;
  /** The signed-in user's staff record, or null for students. */
  staff: StaffInfo | null;
  /**
   * Whether the signed-in account is known to be a student's (or no one is signed in). Staff accounts are
   * separate from student ones: they get the staff console only, and never sync student data.
   */
  student: boolean;
  /** False while the staff record of the signed-in user is still being read. */
  roleKnown: boolean;
  /** Whether staff powers apply now (a staff record and a second factor on this session) for this area. */
  can: (kind: StaffScope['kind'], scope: string, minRole?: StaffRole) => boolean;
  /** Re-reads the staff record (after appointing someone or completing 2FA). */
  refreshStaff: () => void;
  sync: { state: SyncState; lastSyncedAt?: string; error?: string; pending: number };
  /** The account's server profile; undefined while it's read (or when the server has none). */
  profile: ServerProfile | undefined;
  /** Why a username can't be used, or null when it can. */
  checkUsername: (name: string) => Promise<string | null>;
  setUsername: (name: string) => Promise<string>;
  /** Finishes setup on the server: programme and intake batch (the username is set first). */
  completeSetup: (programmeId: string, intake: string) => Promise<void>;
  signInWithUsername: (username: string, password: string) => Promise<void>;
  /** An error the sign-in provider sent back in the address (Google sign-up with a non-UIU account). */
  authError: string | null;
  signInWithEmail: (email: string) => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  /** Creates an account; the email must be confirmed before signing in (dashboard: Confirm email ON). */
  signUp: (email: string, password: string) => Promise<void>;
  /** Emails a reset link that opens the app in password-recovery mode. */
  sendPasswordReset: (email: string) => Promise<void>;
  /** Sets or changes the password and remembers that this account has one. */
  setPassword: (password: string) => Promise<void>;
  /** Starts an email change; Supabase emails a confirmation link. */
  changeEmail: (email: string) => Promise<void>;
  /** True after a reset link was opened, until a new password is set. */
  recovering: boolean;
  /** The saved sign-in ran out (not a sign-out): the student should sign in again to keep syncing. */
  sessionEnded: boolean;
  /** A sign-in or reset link was opened but didn't work (expired, already used, or from another browser). */
  linkFailed: boolean;
  endRecovery: () => void;
  /** Signed in (Google or email link) and no password set yet. */
  needsPassword: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: (removeLocalData: boolean) => Promise<void>;
  /** Another account's data is on this device: remove it, then load this account's. */
  replaceDeviceData: () => Promise<void>;
  syncNow: () => void;
  deleteAccount: () => Promise<void>;
}

const Ctx = createContext<Account | null>(null);
export function useAccount(): Account {
  const a = use(Ctx);
  if (!a) throw new Error('useAccount outside AccountProvider');
  return a;
}

const SYNCED = new Set<string>(USER_TABLES);
const INTERVAL = 60_000;
const DEBOUNCE = 2_000;

export function AccountProvider({ db, children }: { db: RoutineDB; children: ReactNode }) {
  const [ready, setReady] = useState(!accountsConfigured);
  const [user, setUser] = useState<User | null>(null);
  const [recovering, setRecovering] = useState(false);
  const [staff, setStaff] = useState<StaffInfo | null>(null);
  /** Whose staff record `staff` is, and whether reading it failed (then the role is unknown for syncing). */
  const [staffOf, setStaffOf] = useState<{ uid: string; failed: boolean } | null>(null);
  const [staffTick, setStaffTick] = useState(0);
  const [sync, setSync] = useState<Account['sync']>({ state: 'idle', pending: 0 });
  const [sessionEnded, setSessionEnded] = useState(false);
  const [linkFailed, setLinkFailed] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profile, setProfile] = useState<ServerProfile | undefined>();
  const [profileTick, setProfileTick] = useState(0);
  const signingOut = useRef(false);
  const running = useRef(false);
  const again = useRef(false);
  /** A local edit landed while a sync was running; it gets its own sync once that one ends. */
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Session
  useEffect(() => {
    if (!accountsConfigured) return;
    let unsub: (() => void) | undefined;
    const hadSession = hasStoredSession();
    const fromLink = signingInFromLink();
    // Google (or a link) came back with an error, e.g. the UIU-only rule refused the account.
    const q = new URLSearchParams(location.search + location.hash.replace(/^#[^?]*\??/, '&'));
    const sent = q.get('error_description');
    if (sent) {
      setAuthError(authMessage(sent.replace(/\+/g, ' ')));
      history.replaceState(history.state, '', location.pathname + (location.hash.startsWith('#/') ? location.hash.replace(/\?.*$/, '') : ''));
    }
    void getClient().then(async (client) => {
      const { data } = await client.auth.getSession();
      setUser(data.session?.user ?? null);
      if (fromLink && !data.session) {
        setLinkFailed(true);
        // Drop the dead code from the address, so a reload doesn't try it again.
        history.replaceState(history.state, '', location.pathname + location.hash);
      }
      // A saved sign-in that couldn't be renewed (offline keeps it, so this is a real expiry).
      if (hadSession && !data.session && navigator.onLine) setSessionEnded(true);
      setReady(true);
      const { data: sub } = client.auth.onAuthStateChange((event, session) => {
        setUser(session?.user ?? null);
        if (event === 'SIGNED_OUT' && !signingOut.current) setSessionEnded(true);
        if (event === 'SIGNED_IN') setSessionEnded(false);
        if (event === 'PASSWORD_RECOVERY') setRecovering(true);
        // A second factor or refreshed token can change what the staff record allows.
        if (event === 'MFA_CHALLENGE_VERIFIED' || event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') setStaffTick((t) => t + 1);
      });
      unsub = () => sub.subscription.unsubscribe();
    });
    return () => unsub?.();
  }, []);

  // Staff record: read from the database (roles are not in the token), refreshed when the session changes.
  useEffect(() => {
    if (!user) {
      setStaff(null);
      return;
    }
    let live = true;
    void getClient()
      .then((client) => client.rpc('my_staff'))
      .then(
        ({ data, error }) => ({ data, failed: !!error }),
        () => ({ data: null, failed: true }),
      )
      .then(({ data, failed }) => {
        if (!live) return;
        const row = Array.isArray(data) ? (data[0] as { role: StaffRole; scopes: StaffScope[]; mfa_ok: boolean } | undefined) : undefined;
        setStaff(row ? { role: row.role, scopes: row.scopes, mfaOk: row.mfa_ok } : null);
        setStaffOf({ uid: user.id, failed });
      });
    // Offline at sign-in: read it again when the connection is back.
    const retry = () => setStaffTick((t) => t + 1);
    addEventListener('online', retry);
    return () => {
      live = false;
      removeEventListener('online', retry);
    };
  }, [user, staffTick]);
  // The server profile (username, setup finished). A missing row (an older server) is left undefined, never "not set up".
  useEffect(() => {
    if (!user) {
      setProfile(undefined);
      return;
    }
    let live = true;
    void getClient()
      .then((client) => client.from('profiles').select('username, username_changed_at, programme_id, intake, setup_complete').eq('user_id', user.id).maybeSingle())
      .then(
        ({ data }) => {
          if (!live) return;
          const row = data as { username: string | null; username_changed_at: string | null; programme_id: string | null; intake: string | null; setup_complete: boolean } | null;
          setProfile(row ? { username: row.username, usernameChangedAt: row.username_changed_at, programmeId: row.programme_id, intake: row.intake, setupComplete: row.setup_complete } : undefined);
        },
        () => live && setProfile(undefined),
      );
    return () => {
      live = false;
    };
  }, [user, profileTick]);

  const roleKnown = !user || staffOf?.uid === user.id;
  // Sync only once the account is known to be a student's: a staff account must never receive this
  // device's student data.
  const student = !user || (roleKnown && !staff && !staffOf?.failed);

  // The server takes planner data only after setup is finished (username, programme, intake).
  const setupPending = !!profile && !profile.setupComplete;
  const run = useCallback(async () => {
    if (!user || setupPending) return;
    if (running.current) {
      again.current = true;
      return;
    }
    if (!navigator.onLine) {
      setSync((s) => ({ ...s, state: 'offline' }));
      return;
    }
    running.current = true;
    setSync((s) => ({ ...s, state: 'syncing', error: undefined }));
    try {
      const client = await getClient();
      await syncOnce(db, supabaseBackend(client), user.id);
      const meta = await db.syncMeta.get('state');
      setSync({ state: 'idle', lastSyncedAt: meta?.lastSyncedAt, pending: await pendingCount(db) });
    } catch (e) {
      const offline = !navigator.onLine;
      if (e instanceof OtherAccountDataError) setSync({ state: 'otherAccount', pending: 0 });
      else setSync({ state: offline ? 'offline' : 'error', error: offline ? undefined : e instanceof Error ? e.message : String(e), pending: await pendingCount(db) });
    } finally {
      running.current = false;
      if (again.current) {
        again.current = false;
        void run();
      } else if (dirty.current) {
        dirty.current = false;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => void run(), DEBOUNCE);
      }
    }
  }, [db, user, setupPending]);

  // Background sync: on sign-in, reconnect, tab focus, a timer, and shortly after local edits.
  useEffect(() => {
    if (!user || !student) return;
    void run();
    const kick = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void run(), DEBOUNCE);
    };
    const onVisible = () => document.visibilityState === 'visible' && void run();
    const onOffline = () => setSync((s) => ({ ...s, state: 'offline' }));
    const onMutated = (parts: Record<string, unknown>) => {
      // During a sync this may be the sync's own writes or the student's edit; sync again afterwards to be sure.
      if (running.current) {
        dirty.current = true;
        return;
      }
      if (Object.keys(parts).some((k) => SYNCED.has(k.split('/')[3] ?? ''))) kick();
    };
    addEventListener('online', run);
    addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);
    Dexie.on('storagemutated', onMutated);
    const id = setInterval(() => void run(), INTERVAL);
    return () => {
      removeEventListener('online', run);
      removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
      Dexie.on('storagemutated').unsubscribe(onMutated);
      clearInterval(id);
      clearTimeout(timer.current);
    };
  }, [user, student, run]);

  const value = useMemo<Account>(() => {
    const redirect = `${location.origin}${location.pathname}#/settings`;
    return {
      configured: accountsConfigured,
      ready,
      user,
      staff,
      student,
      roleKnown,
      can: (kind, scope, minRole = 'rep') => staffCan(staff, kind, scope, minRole),
      refreshStaff: () => setStaffTick((t) => t + 1),
      sync,
      profile,
      authError,
      async checkUsername(name) {
        const client = await getClient();
        const { data, error } = await client.rpc('username_check', { name });
        if (error) throw new Error(error.message);
        return (data as string | null) ?? null;
      },
      async setUsername(name) {
        const client = await getClient();
        const { data, error } = await client.rpc('set_username', { name });
        if (error) throw new Error(error.message);
        setProfileTick((t) => t + 1);
        return data as string;
      },
      async completeSetup(programmeId, intake) {
        const client = await getClient();
        const { error } = await client.rpc('complete_setup', { programme: programmeId, intake_code: intake });
        if (error) throw new Error(error.message);
        setProfileTick((t) => t + 1);
      },
      async signInWithUsername(username, password) {
        const client = await getClient();
        const res = await fetch(`${URL_}/functions/v1/sign-in-username`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: KEY! },
          body: JSON.stringify({ username, password }),
        });
        const body = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; error?: string };
        if (!res.ok || !body.access_token || !body.refresh_token) throw new Error(body.error ?? 'Wrong username or password.');
        const { error } = await client.auth.setSession({ access_token: body.access_token, refresh_token: body.refresh_token });
        if (error) throw new Error(error.message);
      },
      async signInWithEmail(email) {
        const client = await getClient();
        const { error } = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect } });
        if (error) throw new Error(error.message);
      },
      async signInWithPassword(email, password) {
        const client = await getClient();
        const { error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw new Error(/email not confirmed/i.test(error.message) ? 'Confirm your email first: open the link we sent you.' : /invalid login/i.test(error.message) ? 'Wrong email or password.' : error.message);
      },
      async signUp(email, password) {
        const client = await getClient();
        const { error } = await client.auth.signUp({ email, password, options: { emailRedirectTo: redirect, data: { has_password: true } } });
        if (error) throw new Error(authMessage(error.message));
      },
      async sendPasswordReset(email) {
        const client = await getClient();
        const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: redirect });
        if (error) throw new Error(error.message);
      },
      async setPassword(password) {
        const client = await getClient();
        const { error } = await client.auth.updateUser({ password, data: { has_password: true } });
        if (error) throw new Error(/same/i.test(error.message) ? 'Choose a password different from the old one.' : error.message);
        setRecovering(false);
      },
      async changeEmail(email) {
        const client = await getClient();
        const { error } = await client.auth.updateUser({ email }, { emailRedirectTo: redirect });
        if (error) throw new Error(error.message);
      },
      recovering,
      sessionEnded,
      linkFailed,
      endRecovery: () => setRecovering(false),
      needsPassword: !!user && !(user.user_metadata as { has_password?: boolean } | undefined)?.has_password,
      async signInWithGoogle() {
        const client = await getClient();
        const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirect } });
        if (error) throw new Error(error.message);
      },
      async signOut(removeLocalData) {
        signingOut.current = true;
        try {
          if (user && student) await run(); // push what is still pending first
          const client = await getClient();
          await client.auth.signOut();
          await resetSync(db, removeLocalData);
          setSync({ state: 'idle', pending: 0 });
        } finally {
          signingOut.current = false;
        }
      },
      async replaceDeviceData() {
        await resetSync(db, true);
        setSync({ state: 'idle', pending: 0 });
        await run();
      },
      syncNow: () => {
        if (student) void run();
      },
      async deleteAccount() {
        const client = await getClient();
        const { error } = await client.functions.invoke('delete-account', { method: 'POST' });
        if (error) throw new Error(error.message);
        signingOut.current = true;
        await client.auth.signOut({ scope: 'local' }).finally(() => (signingOut.current = false));
        await resetSync(db, true);
        setSync({ state: 'idle', pending: 0 });
      },
    };
  }, [ready, user, sync, run, db, recovering, sessionEnded, linkFailed, staff, student, roleKnown, profile, authError]);

  return <Ctx value={value}>{children}</Ctx>;
}
