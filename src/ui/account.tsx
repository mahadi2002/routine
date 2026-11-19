import type { SupabaseClient, User } from '@supabase/supabase-js';
import Dexie from 'dexie';
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { USER_TABLES, type RoutineDB } from '../db/db';
import { STUDENT_EMAIL_ONLY } from '../engine/catalog';
import { staffCan, type StaffInfo, type StaffRole, type StaffScope } from '../engine/staff';
import { importDataKey, normalizeRecoveryCode, seal, unwrapDataKey, wrapDataKey, WrongSecretError, type WrappedKey } from '../sync/crypto';
import { deleteVault, forgetDeviceKey, LEGACY_DB, loadDeviceKey, loadLocalCopy, loadVault, restore, saveLocalCopy, snapshot } from '../sync/vault';
import { refreshPublishedCatalog } from '../sync/publishedCatalog';
import { loadSite, siteNow, useSite } from './site';
import { uploadFeedIfOn } from '../sync/feedUpload';
import { sealedBackend } from '../sync/sealedBackend';
import { supabaseBackend } from '../sync/supabaseBackend';
import { hasUnsavedEdits, OtherAccountDataError, pendingCount, resetSync, syncOnce } from '../sync/sync';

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

export type SyncState = 'idle' | 'syncing' | 'offline' | 'error' | 'otherAccount' | 'paused';

/** The account's row in public.profiles: what the server knows besides the sign-in. */
export interface ServerProfile {
  username: string | null;
  usernameChangedAt: string | null;
  programmeId: string | null;
  intake: string | null;
  setupComplete: boolean;
}

/** The server sends only so many emails an hour; when it says no, the student hears what to do. */
export const EMAILS_BUSY = 'Too many emails are going out right now. Wait a few minutes, then try again.';
/**
 * Supabase's answers, as the student should read them: a database rule refusing a new account (the student-email-only
 * rule), and the email limit.
 */
const authMessage = (m: string) =>
  /database error saving new user|uiu (student )?email/i.test(m) ? STUDENT_EMAIL_ONLY : /rate limit|too many requests|over_email_send/i.test(m) ? EMAILS_BUSY : m;
const CODE_PROBLEM = 'That code is wrong or has expired. Check the newest email, or send a new code.';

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
  /** When the signed-in account's staff access ended (its end date passed): it's neither staff nor a student's. */
  staffEnded: string | null;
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
  /**
   * The data key that seals synced records: 'ready' (unlocked on this device), 'unlock' (the account has one; type the
   * password or recovery code), 'none' (no student signed in, or setup unfinished), 'error' (couldn't reach the server).
   */
  keyState: 'none' | 'loading' | 'ready' | 'unlock' | 'error';
  /** Tries again to reach the locked key (after a failure). */
  retryKey: () => void;
  /** Unlocks the data key with the account password or the recovery code. */
  unlockData: (secret: string) => Promise<void>;
  /** A new recovery code to show once, until the student says it's saved. */
  recoveryCode: string | null;
  recoveryCodeSaved: () => void;
  /** Whether a password change can keep unlocking the data without asking for the current password or code. */
  canRewrapKey: boolean;
  signInWithEmail: (email: string) => Promise<void>;
  /**
   * Signs in with the code from an email: the one confirming a new account, or a sign-in email. Works in this tab even
   * when the email's link was opened by a mail scanner or in another app first.
   */
  verifyEmailCode: (email: string, code: string, kind: 'confirm' | 'link') => Promise<void>;
  /** Sends the confirmation or sign-in email again. */
  resendEmail: (email: string, kind: 'confirm' | 'link') => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  /** Creates an account; the email must be confirmed before signing in (dashboard: Confirm email ON). */
  signUp: (email: string, password: string) => Promise<void>;
  /** Emails a reset link that opens the app in password-recovery mode. */
  sendPasswordReset: (email: string) => Promise<void>;
  /** Sets or changes the password and remembers that this account has one. */
  setPassword: (password: string, currentSecret?: string) => Promise<void>;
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
  /** Sends what's pending, signs out of this device and clears its data (unless the student keeps a copy here). */
  signOut: (removeLocalData?: boolean) => Promise<void>;
  /** Whether the student keeps a copy of their data on this device. */
  localCopy: boolean;
  setLocalCopy: (on: boolean) => Promise<void>;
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

/**
 * The account's wrapped (locked) data keys, cached on the device so the vault can be unlocked offline. They can't be
 * opened without the password or recovery code.
 */
type Keys = { by_password: WrappedKey | null; by_recovery: WrappedKey };
const WRAPPED = (uid: string) => `routine-wrapped-key-${uid}`;
const cachedKeys = (uid: string): Keys | null => {
  try {
    const v = localStorage.getItem(WRAPPED(uid));
    return v ? (JSON.parse(v) as Keys) : null;
  } catch {
    return null;
  }
};

/**
 * A new recovery code waits on this device until the student says it's saved, so a reload (or a closed tab) before
 * then doesn't lose it. It's sealed with the data key, so it can only be read after unlocking (with the password),
 * never by someone who just has the device. It's removed when they confirm, and on sign-out.
 */
const PENDING_CODE = (uid: string) => `routine-pending-recovery-${uid}`;
const writePendingCode = async (uid: string, code: string | null, key?: CryptoKey) => {
  try {
    if (code && key) localStorage.setItem(PENDING_CODE(uid), JSON.stringify(await seal(key, code)));
    else localStorage.removeItem(PENDING_CODE(uid));
  } catch {
    // Storage blocked: the code is shown for this visit only.
  }
};
/** The data key from the copy kept for recovery. Null unless this session came from a recent link in the account's email. */
const recoverByEmail = async (client: SupabaseClient): Promise<CryptoKey | null> => {
  const { data, error } = await client.functions.invoke('key-escrow', { method: 'POST', body: { action: 'recover' } });
  if (error || !(data as { key?: string } | null)?.key) return null;
  return importDataKey((data as { key: string }).key).catch(() => null);
};
/**
 * "Sign out and remove data" and deleting the account: everything this device kept for the account goes, not only the
 * routine: the locked keys, the waiting code, and its own notes (dismissed cards, prompts) that name the account.
 */
const forgetAccountOnDevice = (uid: string) => {
  try {
    for (const k of Object.keys(localStorage)) if (k.includes(uid)) localStorage.removeItem(k);
  } catch {
    // Storage blocked: nothing was kept.
  }
};
/** While the app is open and on screen, it checks for changes this often. */
const INTERVAL = 15_000;
/** Signed out of this device after this long without opening or using the app. */
const IDLE_LIMIT = 24 * 60 * 60_000;
const LAST_ACTIVE = 'routine-last-active';
const lastActive = () => {
  try {
    return Number(localStorage.getItem(LAST_ACTIVE)) || Date.now();
  } catch {
    return Date.now();
  }
};
const markActive = () => {
  try {
    localStorage.setItem(LAST_ACTIVE, String(Date.now()));
  } catch {
    // Storage blocked: this visit still works.
  }
};
/** Signed out: the time away no longer counts, or the next sign-in would be signed straight out again. */
const forgetActive = () => {
  try {
    localStorage.removeItem(LAST_ACTIVE);
  } catch {
    // Nothing was kept.
  }
};
// Refreshing shouldn't mean downloading everything again. This tab keeps its own copy, gone when the tab closes or the
// student signs out; it isn't the device copy a student opts into, which outlasts the tab.
const TAB_COPY = 'routine-tab-copy';
const readTabCopy = (uid: string): Record<string, unknown[]> | null => {
  try {
    const row = JSON.parse(sessionStorage.getItem(TAB_COPY) ?? 'null') as { uid: string; plain: Record<string, unknown[]> } | null;
    return row?.uid === uid ? row.plain : null;
  } catch {
    return null;
  }
};
const saveTabCopy = async (uid: string, db: Dexie) => {
  const plain = await snapshot(db);
  try {
    sessionStorage.setItem(TAB_COPY, JSON.stringify({ uid, plain }));
  } catch {
    // Too big or blocked: a refresh just downloads it again.
  }
};
const clearTabCopy = () => {
  try {
    sessionStorage.removeItem(TAB_COPY);
  } catch {
    // Nothing was kept.
  }
};
const resetDevice = (db: RoutineDB, wipe: boolean) => {
  clearTabCopy();
  return resetSync(db, wipe);
};

// Checks that only ever go one way for an account, so a repeat visit needn't wait for them. The server is still asked,
// in the background, and has the last word.
const KNOWN_STUDENT = (uid: string) => `routine-known-student-${uid}`;
const NO_DATA_KEY = (uid: string) => `routine-no-data-key-${uid}`;
const flag = (key: string) => {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
};
const setFlag = (key: string, on: boolean) => {
  try {
    if (on) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch {
    // Not remembered: the next visit asks again.
  }
};

const LOCAL_COPY = (uid: string) => `routine-local-copy-${uid}`;
export const localCopyOn = (uid: string) => {
  try {
    return localStorage.getItem(LOCAL_COPY(uid)) === '1';
  } catch {
    return false;
  }
};
const DEBOUNCE = 2_000;

export function AccountProvider({ db, children }: { db: RoutineDB; children: ReactNode }) {
  const [ready, setReady] = useState(!accountsConfigured);
  const [user, setUser] = useState<User | null>(null);
  const [recovering, setRecovering] = useState(false);
  const [staff, setStaff] = useState<StaffInfo | null>(null);
  /** Whose staff record `staff` is, and whether reading it failed (then the role is unknown for syncing). */
  const [staffOf, setStaffOf] = useState<{ uid: string; failed: boolean; endedAt?: string | null } | null>(null);
  const [staffTick, setStaffTick] = useState(0);
  const [sync, setSync] = useState<Account['sync']>({ state: 'idle', pending: 0 });
  const [sessionEnded, setSessionEnded] = useState(false);
  const [linkFailed, setLinkFailed] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profile, setProfile] = useState<ServerProfile | undefined>();
  const [profileTick, setProfileTick] = useState(0);
  const [keyState, setKeyState] = useState<Account['keyState']>('none');
  const [keyTick, setKeyTick] = useState(0);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  /** The unlocked key kept on this device (non-extractable), and an extractable copy for this visit only. */
  const dataKey = useRef<CryptoKey | null>(null);
  const sessionKey = useRef<CryptoKey | null>(null);
  /** The password just used to sign in, kept in memory only until the data key is unlocked or made. */
  const pendingPassword = useRef<string | null>(null);
  const signingOut = useRef(false);
  const openedFor = useRef<string | null>(null);
  const lastFeed = useRef(0);
  const [localTick, setLocalTick] = useState(0);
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
      // A newer published catalog is fetched for the next open. Only now: an earlier use of the client would renew (or
      // drop) the saved sign-in before the check above, and an expired sign-in would go unexplained.
      void refreshPublishedCatalog(client).catch(() => false);
      // Site notice, maintenance and feature switches: now, and every 10 minutes while open.
      void loadSite(client).catch(() => {});
    });
    const site = setInterval(() => void getClient().then(loadSite).catch(() => {}), 10 * 60_000);
    return () => {
      unsub?.();
      clearInterval(site);
    };
  }, []);

  // Staff record: read from the database (roles are not in the token), refreshed when the session changes.
  useEffect(() => {
    if (!user) {
      setStaff(null);
      return;
    }
    let live = true;
    void getClient()
      .then(async (client) => {
        const { data, error } = await client.rpc('my_staff');
        const row = Array.isArray(data) ? (data[0] as { role: StaffRole; scopes: StaffScope[]; mfa_ok: boolean } | undefined) : undefined;
        // No staff record now: was there one that ran out? Then this isn't a student's account either.
        const ended = !error && !row ? await client.rpc('my_staff_ended') : null;
        // If that check fails (an older server), carry on as before rather than block a student.
        // Only a date means it ended: an empty answer (or anything else an older server sends) means it didn't.
        return { row, failed: !!error, endedAt: !ended?.error && typeof ended?.data === 'string' ? ended.data : null };
      })
      .then(
        (r) => r,
        () => ({ row: undefined, failed: true, endedAt: null }),
      )
      .then(({ row, failed, endedAt }) => {
        if (!live) return;
        setStaff(row ? { role: row.role, scopes: row.scopes, mfaOk: row.mfa_ok } : null);
        if (!failed) setFlag(KNOWN_STUDENT(user.id), !row && !endedAt);
        setStaffOf({ uid: user.id, failed, endedAt });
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

  const roleKnown = !user || staffOf?.uid === user.id || flag(KNOWN_STUDENT(user.id));
  // Sync only once the account is known to be a student's: a staff account must never receive this
  // device's student data.
  const staffEnded = (roleKnown && !staff && staffOf?.endedAt) || null;
  const student = !user || (roleKnown && !staff && !staffOf?.failed && !staffEnded);

  // The server takes planner data only after setup is finished (username, programme, intake).
  const setupPending = !!profile && !profile.setupComplete;

  /** Older accounts only: opens this account's encrypted data so it can be converted to plain data on the next sync. */
  const openWithKey = useCallback(
    async (uid: string, k: CryptoKey) => {
      dataKey.current = k;
      // Encrypted data kept on this device by an older version may hold edits that never reached the server.
      if (await loadVault(uid, k, db)) await db.syncMeta.update('state', { cursor: 0 });
      if (await Dexie.exists(LEGACY_DB)) await Dexie.delete(LEGACY_DB);
    },
    [db],
  );

  // A student's data comes from the server after sign-in. Only accounts from before encryption was removed still have a
  // key: it opens their old data once, on this device, and is then deleted.
  useEffect(() => {
    if (!user || !student || !roleKnown || setupPending) {
      if (!user) dataKey.current = sessionKey.current = null;
      if (!user) openedFor.current = null;
      setKeyState('none');
      return;
    }
    if (openedFor.current === user.id) return setKeyState('ready');
    let live = true;
    const done = () => {
      openedFor.current = user.id;
      pendingPassword.current = null;
      if (live) setKeyState('ready');
    };
    setKeyState('loading');
    void (async () => {
      const keepsCopy = localCopyOn(user.id);
      const tabCopy = keepsCopy ? null : readTabCopy(user.id);
      if (keepsCopy || tabCopy) {
        // Official data (published calendars, terms) fetched at start-up is newer than the copy: keep it.
        const official = await Promise.all([db.institutions.toArray(), db.trimesters.toArray(), db.calendarVersions.toArray()]);
        const restored = tabCopy ? await restore(db, tabCopy).then(() => true, () => false) : await loadLocalCopy(user.id, db).catch(() => false);
        if (restored)
          await db.transaction('rw', [db.institutions, db.trimesters, db.calendarVersions], async () => {
            await db.institutions.bulkPut(official[0]);
            await db.trimesters.bulkPut(official[1]);
            await db.calendarVersions.bulkPut(official[2]);
          });
      }
      if (flag(NO_DATA_KEY(user.id))) return done();
      const client = await getClient();
      const fetched = await client.from('data_keys').select('by_password, by_recovery').eq('user_id', user.id).maybeSingle();
      if (fetched.error) return void (live && (localCopyOn(user.id) ? done() : setKeyState('error')));
      const keys = fetched.data as Keys | null;
      if (!keys) {
        setFlag(NO_DATA_KEY(user.id), true);
        return done();
      }
      const kept = await loadDeviceKey(user.id).catch(() => null);
      if (kept) {
        try {
          await openWithKey(user.id, kept);
          return done();
        } catch {
          dataKey.current = null;
          await forgetDeviceKey(user.id).catch(() => {});
        }
      }
      const pw = pendingPassword.current;
      if (pw && keys.by_password) {
        try {
          const k = await unwrapDataKey(keys.by_password, pw, true);
          sessionKey.current = k;
          await openWithKey(user.id, k);
          return done();
        } catch {
          // The password was changed elsewhere: try the saved copy of the key.
        }
      }
      const recovered = await recoverByEmail(client);
      if (recovered) {
        sessionKey.current = recovered;
        await openWithKey(user.id, recovered);
        return done();
      }
      if (live) setKeyState('unlock');
    })().catch(() => live && setKeyState('error'));
    return () => {
      live = false;
    };
  }, [user, student, roleKnown, setupPending, keyTick, openWithKey, db]);

  // A copy for this tab, so a refresh shows the routine straight away.
  useEffect(() => {
    if (keyState !== 'ready' || !user || localCopyOn(user.id)) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      clearTimeout(t);
      t = setTimeout(() => void saveTabCopy(user.id, db).catch(() => {}), 250);
    };
    Dexie.on('storagemutated', save);
    save();
    return () => {
      clearTimeout(t);
      Dexie.on('storagemutated').unsubscribe(save);
    };
  }, [keyState, user, db, localTick]);

  // Only for students who asked to keep a copy on this device (Settings).
  useEffect(() => {
    if (keyState !== 'ready' || !user || !localCopyOn(user.id)) return;
    let saving = false;
    let again = false;
    const save = async () => {
      if (saving) return void (again = true);
      saving = true;
      try {
        do {
          again = false;
          await saveLocalCopy(user.id, db).catch(() => {});
        } while (again);
      } finally {
        saving = false;
      }
    };
    const onMutated = () => void save();
    Dexie.on('storagemutated', onMutated);
    void save();
    return () => {
      Dexie.on('storagemutated').unsubscribe(onMutated);
    };
  }, [keyState, user, db, localTick]);

  const runRef = useRef<() => Promise<void>>(async () => {});
  // Signed out on this device after a day without being opened or used. The data stays safe on the server. Edits the
  // server doesn't have yet are saved first; until they can be, the device stays signed in rather than lose them.
  useEffect(() => {
    if (!user) {
      // However the sign-in ended (time away, an expired token, signing out), the clock starts again at the next one.
      if (ready) forgetActive();
      return;
    }
    let expiring = false;
    const expire = async () => {
      if (expiring) return;
      expiring = true;
      try {
        if (await hasUnsavedEdits(db)) {
          // A sync already under way (say, on coming back online) has to finish first, or this one would do nothing.
          while (running.current) await new Promise((r) => setTimeout(r, 200));
          await runRef.current();
          if (await hasUnsavedEdits(db)) return;
        }
        await signOutHere();
      } finally {
        expiring = false;
      }
    };
    const signOutHere = async () => {
      const client = await getClient();
      signingOut.current = true;
      await client.auth.signOut({ scope: 'local' }).finally(() => (signingOut.current = false));
      if (!localCopyOn(user.id)) await deleteVault(user.id).catch(() => {});
      dataKey.current = sessionKey.current = pendingPassword.current = null;
      await resetDevice(db, !localCopyOn(user.id));
      setSync({ state: 'idle', pending: 0 });
      setSessionEnded(true);
    };
    const check = () => {
      if (Date.now() - lastActive() > IDLE_LIMIT) void expire();
    };
    check();
    if (Date.now() - lastActive() <= IDLE_LIMIT) markActive();
    let last = 0;
    const onUse = () => {
      if (Date.now() - last < 60_000) return;
      last = Date.now();
      check();
      markActive();
    };
    const id = setInterval(check, 60 * 60_000);
    addEventListener('online', check);
    addEventListener('pointerdown', onUse);
    addEventListener('keydown', onUse);
    document.addEventListener('visibilitychange', onUse);
    return () => {
      clearInterval(id);
      removeEventListener('online', check);
      removeEventListener('pointerdown', onUse);
      removeEventListener('keydown', onUse);
      document.removeEventListener('visibilitychange', onUse);
    };
  }, [ready, user, db]);
  const keyReady = keyState === 'ready';
  const run = useCallback(async () => {
    if (!user || setupPending || !keyReady) return;
    if (running.current) {
      again.current = true;
      return;
    }
    if (!navigator.onLine) {
      setSync((s) => ({ ...s, state: 'offline' }));
      return;
    }
    // Maintenance (staff console › Site): nothing goes to or from the server; changes wait on this device.
    if (siteNow().maintenance.on) {
      setSync({ state: 'paused', pending: await pendingCount(db) });
      return;
    }
    running.current = true;
    setSync((s) => ({ ...s, state: 'syncing', error: undefined }));
    try {
      const client = await getClient();
      // Rows still encrypted by an older version are opened here and saved back plain.
      const api = sealedBackend(supabaseBackend(client), dataKey.current);
      await syncOnce(db, api, user.id);
      if (api.converted.size) await api.convert();
      if (dataKey.current) {
        const { data: finished } = await client.rpc('finish_decrypt');
        if (finished === true) {
          dataKey.current = sessionKey.current = null;
          await forgetDeviceKey(user.id).catch(() => {});
          if (!localCopyOn(user.id)) await deleteVault(user.id).catch(() => {});
        }
      }
      // Not on every sync: at most once every ten minutes, and only uploaded when the calendar changed.
      if (Date.now() - lastFeed.current > 10 * 60_000) {
        lastFeed.current = Date.now();
        await uploadFeedIfOn(client, db, user.id).catch(() => {});
      }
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
  }, [db, user, setupPending, keyReady]);

  useEffect(() => {
    runRef.current = run;
  }, [run]);

  // When maintenance ends, what waited on this device syncs straight away.
  const maintenance = useSite().maintenance.on;
  useEffect(() => {
    if (!maintenance && user && student) void run();
    // run() is stable for a given user; only the switch matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maintenance]);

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
      // Only the student's tables count. Sync records its own progress on every run, and treating that as an edit
      // made the app sync again every two seconds, for as long as it stayed open.
      if (!Object.keys(parts).some((k) => SYNCED.has(k.split('/')[3] ?? ''))) return;
      if (running.current) dirty.current = true;
      else kick();
    };
    addEventListener('online', run);
    addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);
    Dexie.on('storagemutated', onMutated);
    const id = setInterval(() => document.visibilityState === 'visible' && void run(), INTERVAL);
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
    const redirect = `${location.origin}${location.pathname}#/today`;
    const settingsRedirect = `${location.origin}${location.pathname}#/settings`;
    return {
      configured: accountsConfigured,
      ready,
      user,
      staff,
      student,
      roleKnown,
      staffEnded,
      can: (kind, scope, minRole = 'rep') => staffCan(staff, kind, scope, minRole),
      refreshStaff: () => setStaffTick((t) => t + 1),
      sync,
      profile,
      authError,
      keyState,
      recoveryCode,
      retryKey: () => setKeyTick((t) => t + 1),
      recoveryCodeSaved: () => {
        if (user) void writePendingCode(user.id, null);
        setRecoveryCode(null);
      },
      canRewrapKey: !dataKey.current || !!sessionKey.current,
      localCopy: !!user && localCopyOn(user.id),
      async setLocalCopy(on) {
        if (!user) return;
        try {
          if (on) localStorage.setItem(LOCAL_COPY(user.id), '1');
          else localStorage.removeItem(LOCAL_COPY(user.id));
        } catch {
          // Storage blocked: nothing can be kept here.
        }
        if (on) await saveLocalCopy(user.id, db);
        else await deleteVault(user.id);
        setLocalTick((t) => t + 1);
      },
      async unlockData(secret) {
        if (!user) return;
        const client = await getClient();
        const fetched = await client.from('data_keys').select('by_password, by_recovery').eq('user_id', user.id).maybeSingle();
        const keys = fetched.error ? cachedKeys(user.id) : (fetched.data as Keys | null);
        if (fetched.error && !keys) throw new Error(fetched.error.message);
        if (!keys) return setKeyTick((t) => t + 1);
        let k: CryptoKey | null = null;
        let byCode = false;
        if (keys.by_password) k = await unwrapDataKey(keys.by_password, secret, true).catch(() => null);
        if (!k) {
          try {
            k = await unwrapDataKey(keys.by_recovery, normalizeRecoveryCode(secret), true);
            byCode = true;
          } catch (wrong) {
            // Not the locked copies: it may still be the current account password. One password opens both.
            if (!user.email) throw wrong;
            const { error: signInError } = await client.auth.signInWithPassword({ email: user.email, password: secret });
            if (signInError) throw wrong;
            k = await recoverByEmail(client);
            if (!k) throw wrong;
            await client.from('data_keys').update({ by_password: await wrapDataKey(k, secret), updated_at: new Date().toISOString() }).eq('user_id', user.id);
          }
        }
        sessionKey.current = k;
        await openWithKey(user.id, k);
        // Unlocked with the code after signing in with a (new) password: let that password unlock it from now on.
        const pw = pendingPassword.current;
        if (byCode && pw) await client.from('data_keys').update({ by_password: await wrapDataKey(k, pw), updated_at: new Date().toISOString() }).eq('user_id', user.id);
        pendingPassword.current = null;
        setKeyState('ready');
      },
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
        pendingPassword.current = password;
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
        if (error) throw new Error(authMessage(error.message));
      },
      async verifyEmailCode(email, code, kind) {
        const client = await getClient();
        const { error } = await client.auth.verifyOtp({ email, token: code.replace(/\s+/g, ''), type: kind === 'confirm' ? 'signup' : 'email' });
        if (error) throw new Error(/expired|invalid|not found|otp/i.test(error.message) ? CODE_PROBLEM : authMessage(error.message));
      },
      async resendEmail(email, kind) {
        const client = await getClient();
        const { error } =
          kind === 'confirm'
            ? await client.auth.resend({ type: 'signup', email, options: { emailRedirectTo: redirect } })
            : await client.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect } });
        if (error) throw new Error(authMessage(error.message));
      },
      async signInWithPassword(email, password) {
        const client = await getClient();
        pendingPassword.current = password;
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
        if (error) throw new Error(authMessage(error.message));
      },
      async setPassword(password, currentSecret) {
        const client = await getClient();
        // The data key follows the password: get an extractable copy (from this visit, or by unlocking with the
        // current password or recovery code), so the new password can lock it.
        let k = sessionKey.current;
        if (!k && currentSecret && user) {
          const { data: row } = await client.from('data_keys').select('by_password, by_recovery').eq('user_id', user.id).maybeSingle();
          const keys = row as Keys | null;
          if (keys) {
            k = await unwrapDataKey(keys.by_recovery, normalizeRecoveryCode(currentSecret), true).catch(() =>
              keys.by_password ? unwrapDataKey(keys.by_password, currentSecret, true) : Promise.reject(new WrongSecretError()),
            );
          }
        }
        // After a reset link, the email has proven who this is.
        if (!k && user) k = await recoverByEmail(client);
        const { error } = await client.auth.updateUser({ password, data: { has_password: true } });
        if (error) throw new Error(/same/i.test(error.message) ? 'Choose a password different from the old one.' : error.message);
        setRecovering(false);
        if (user && keyState !== 'none') {
          // Never leave the old password able to unlock the data: re-lock with the new one, or clear it.
          const { error: keyError } = await client
            .from('data_keys')
            .update({ by_password: k ? await wrapDataKey(k, password) : null, updated_at: new Date().toISOString() })
            .eq('user_id', user.id);
          if (keyError) throw new Error('Password saved, but your data key could not be updated. Try again from Settings.');
          if (k) sessionKey.current = k;
        }
      },
      async changeEmail(email) {
        const client = await getClient();
        const { error } = await client.auth.updateUser({ email }, { emailRedirectTo: settingsRedirect });
        if (error) throw new Error(authMessage(error.message));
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
      async signOut() {
        signingOut.current = true;
        const keep = !!user && localCopyOn(user.id);
        try {
          if (user && student) await run(); // push what is still pending first
          const client = await getClient();
          // This device only: signing out on a phone must not sign the student out of their laptop.
          await client.auth.signOut({ scope: 'local' });
          if (user) await forgetDeviceKey(user.id).catch(() => {});
          if (user && !keep) {
            await deleteVault(user.id).catch(() => {});
            forgetAccountOnDevice(user.id);
          }
          dataKey.current = sessionKey.current = pendingPassword.current = null;
          await resetDevice(db, true);
          setSync({ state: 'idle', pending: 0 });
        } finally {
          signingOut.current = false;
        }
      },
      async replaceDeviceData() {
        await resetDevice(db, true);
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
        if (user) {
          await forgetDeviceKey(user.id).catch(() => {});
          await deleteVault(user.id);
          forgetAccountOnDevice(user.id);
        }
        dataKey.current = sessionKey.current = pendingPassword.current = null;
        await resetDevice(db, true);
        setSync({ state: 'idle', pending: 0 });
      },
    };
  }, [ready, user, sync, run, db, recovering, sessionEnded, linkFailed, staff, student, roleKnown, staffEnded, profile, authError, keyState, recoveryCode]);

  return <Ctx value={value}>{children}</Ctx>;
}
