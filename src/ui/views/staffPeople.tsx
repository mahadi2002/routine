import type { SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CATALOG } from '../../db/repo';
import { findDepartment } from '../../engine/catalog';
import { intakeName } from '../../engine/profile';
import {
  cancelRemoval,
  decideRemoval,
  listPeople,
  listRemovals,
  personDetail,
  releaseUsername,
  removePerson,
  requestRemoval,
  sendPasswordReset,
  signOutPerson,
  suspendPerson,
  type ListedPerson,
  type PeopleState,
  type PersonDetail,
  type Removal,
} from '../../sync/staffAdmin';
import { useAccount } from '../account';
import { downloadBlob } from '../download';
import { Dialog, Field, useToast } from '../components';

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium' }) : 'never');
const programmeName = (id: string | null) => (id ? (findDepartment(CATALOG, id)?.program ?? id) : null);
const PROGRAMMES = CATALOG.schools.flatMap((s) => s.departments).map((d) => ({ id: d.id, label: d.program }));
const STATES: { id: PeopleState; label: string }[] = [
  { id: 'all', label: 'Everyone' },
  { id: 'active', label: 'Active students' },
  { id: 'setup_unfinished', label: 'Setup not finished' },
  { id: 'suspended', label: 'Suspended' },
  { id: 'removal', label: 'Being removed' },
  { id: 'staff', label: 'Staff accounts' },
];
const PAGE = 50;

/**
 * Staff console › People › Student accounts (super admin, and admins with Student accounts): every account with
 * filters, a person's account details, and suspend / remove. Staff never see a student's routine: it's encrypted with a
 * key only the student has. Only the super admin removes accounts; an admin asks, and the super admin decides.
 */
export function AccountsPanel({ client }: { client: SupabaseClient }) {
  const [q, setQ] = useState('');
  const [programme, setProgramme] = useState('');
  const [state, setState] = useState<PeopleState>('all');
  const [people, setPeople] = useState<ListedPerson[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [removals, setRemovals] = useState<Removal[] | null>(null);

  const load = useCallback(
    async (more = false) => {
      setBusy(true);
      try {
        const page = await listPeople(client, { q, programme, state, offset: more ? (people?.length ?? 0) : 0, size: PAGE });
        setPeople(more ? [...(people ?? []), ...page.rows] : page.rows);
        setTotal(page.total);
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [client, q, programme, state, people],
  );
  const loadRemovals = useCallback(() => void listRemovals(client).then(setRemovals, () => setRemovals([])), [client]);
  // First load only; later loads come from Search, Show more and changes made here.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void load(), []);
  useEffect(loadRemovals, [loadRemovals]);
  const refresh = () => {
    void load();
    loadRemovals();
  };

  return (
    <>
      <Removals client={client} removals={removals} onOpen={setOpen} onChanged={refresh} />
      <section aria-labelledby="people-h" className="card pad flex min-w-0 flex-col gap-3">
        <h2 id="people-h" className="h2">
          Student accounts
        </h2>
        <p className="small muted">Account details only. Students’ routines are encrypted; only the super admin can open one, from the account page. Opening an account is noted in the audit log.</p>
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void load();
          }}
          className="flex min-w-0 flex-wrap items-end gap-2"
          role="search"
        >
          <div className="min-w-0 flex-1 basis-56">
            <Field label="Username or email" hint="Leave empty to list everyone.">
              {(id) => <input id={id} type="search" className="input" autoComplete="off" spellCheck={false} value={q} onChange={(e) => setQ(e.target.value)} />}
            </Field>
          </div>
          <div className="min-w-0 basis-44">
            <Field label="Programme">
              {(id) => (
                <select id={id} className="input" value={programme} onChange={(e) => setProgramme(e.target.value)}>
                  <option value="">All programmes</option>
                  {PROGRAMMES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <div className="min-w-0 basis-44">
            <Field label="Show">
              {(id) => (
                <select id={id} className="input" value={state} onChange={(e) => setState(e.target.value as PeopleState)}>
                  {STATES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Search
          </button>
        </form>
        {error && (
          <p role="alert" className="text-[var(--danger)]">
            {error}
          </p>
        )}
        {people && (
          <>
            <p className="small muted" role="status">
              {total === 0 ? 'No accounts match.' : total === 1 ? '1 account' : `${total} accounts${people.length < total ? `, showing ${people.length}` : ''}`}
            </p>
            {people.length > 0 && (
              <ul className="flex flex-col gap-2" aria-label="Accounts">
                {people.map((p) => (
                  <li key={p.user_id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] p-2">
                    <span className="min-w-0 flex-1 basis-56">
                      <span className="block font-semibold wrap-safe">
                        {p.username ? `@${p.username}` : '(no username yet)'} · {p.email}
                      </span>
                      <span className="small muted block wrap-safe">
                        {[
                          // Accounts from before profiles were added fill in their programme the next time the student opens রুটিন.
                          programmeName(p.programme_id) ?? 'programme not on file yet',
                          p.intake ? `intake ${intakeName(p.intake)}` : null,
                          p.setup_complete ? 'set up' : 'setup not finished',
                          `joined ${day(p.created_at)}`,
                          `last signed in ${day(p.last_sign_in_at)}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      <StatusLine p={p} />
                    </span>
                    <button type="button" className="btn" aria-label={`Open ${p.email}`} onClick={() => setOpen(p.user_id)}>
                      Open
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {people.length < total && (
              <button type="button" className="btn self-start" disabled={busy} onClick={() => void load(true)}>
                Show more
              </button>
            )}
          </>
        )}
      </section>
      {open && <PersonDialog client={client} id={open} onClose={() => setOpen(null)} onChanged={refresh} />}
    </>
  );
}

function StatusLine({ p }: { p: { suspended: boolean; staff_role: string | null; removal: 'requested' | 'scheduled' | null; remove_after: string | null } }) {
  if (p.removal === 'scheduled')
    return <span className="small block font-semibold text-[var(--danger)]">Being removed: goes for good on {day(p.remove_after)}. Signed out and can’t sign in.</span>;
  if (p.removal === 'requested') return <span className="small block font-semibold">Removal asked for, waiting for the super admin</span>;
  if (p.suspended) return <span className="small block font-semibold text-[var(--danger)]">Suspended</span>;
  if (p.staff_role) return <span className="small block">Staff account: change it on the Team page.</span>;
  return null;
}

/** Removal requests waiting for the super admin, and scheduled removals. An admin sees the ones they asked for. */
function Removals({ client, removals, onOpen, onChanged }: { client: SupabaseClient; removals: Removal[] | null; onOpen: (id: string) => void; onChanged: () => void }) {
  const account = useAccount();
  const isOwner = account.staff?.role === 'super_admin';
  const [deciding, setDeciding] = useState<{ r: Removal; approve: boolean } | null>(null);
  if (!removals?.length) return null;
  const waiting = removals.filter((r) => r.status === 'requested');
  return (
    <section aria-labelledby="removals-h" className="card pad flex min-w-0 flex-col gap-2">
      <h2 id="removals-h" className="h2">
        {isOwner ? 'Removals' : 'Your removal requests'}
      </h2>
      {isOwner && waiting.length > 0 && <p className="small muted">{waiting.length === 1 ? '1 request waits for you.' : `${waiting.length} requests wait for you.`} Requests lapse after 14 days.</p>}
      <ul className="flex flex-col gap-2" aria-label="Removals">
        {removals.map((r) => (
          <li key={r.id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] p-2">
            <span className="min-w-0 flex-1 basis-56">
              <span className="block font-semibold wrap-safe">{r.email}</span>
              <span className="small block wrap-safe">
                {REMOVAL_STATUS[r.status](r)} · Reason: {r.reason}
              </span>
              <span className="small muted block wrap-safe">
                Asked by {r.requested_by ?? 'someone no longer here'} on {day(r.requested_at)}
                {r.decision_note ? ` · Note: ${r.decision_note}` : ''}
              </span>
            </span>
            {r.status !== 'done' && (
              <button type="button" className="btn" aria-label={`Open ${r.email}`} onClick={() => onOpen(r.user_id)}>
                Open
              </button>
            )}
            {isOwner && r.status === 'requested' && (
              <span className="flex gap-2">
                <button type="button" className="btn btn-danger" aria-label={`Approve removing ${r.email}`} onClick={() => setDeciding({ r, approve: true })}>
                  Approve
                </button>
                <button type="button" className="btn" aria-label={`Decline removing ${r.email}`} onClick={() => setDeciding({ r, approve: false })}>
                  Decline
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {deciding && (
        <ReasonDialog
          title={deciding.approve ? 'Approve this removal?' : 'Decline this removal?'}
          intro={
            deciding.approve
              ? `${deciding.r.email} is signed out now and can’t sign in. The account and its data go for good in 30 days; until then you can cancel it.`
              : `${deciding.r.email} stays as it is. The admin who asked sees your note.`
          }
          label={deciding.approve ? 'Note (optional)' : 'Why you decline it'}
          optional={deciding.approve}
          action={deciding.approve ? 'Approve' : 'Decline'}
          danger={deciding.approve}
          onClose={() => setDeciding(null)}
          onDone={async (note) => {
            await decideRemoval(client, deciding.r.id, deciding.approve, note || null);
            setDeciding(null);
            onChanged();
          }}
        />
      )}
    </section>
  );
}

const REMOVAL_STATUS: Record<Removal['status'], (r: Removal) => string> = {
  requested: () => 'Waiting for the super admin',
  scheduled: (r) => `Goes for good on ${day(r.remove_after)}`,
  declined: (r) => `Declined${r.decided_by ? ` by ${r.decided_by}` : ''}`,
  expired: () => 'Lapsed after 14 days',
  restored: (r) => `Cancelled${r.decided_by ? ` by ${r.decided_by}` : ''}`,
  done: (r) => `Removed on ${day(r.done_at)}`,
};

type Mode = 'view' | 'suspend' | 'remove' | 'request' | 'cancel' | 'signout' | 'release';

/** One person's account details, and what staff can do to the account. */
function PersonDialog({ client, id, onClose, onChanged }: { client: SupabaseClient; id: string; onClose: () => void; onChanged: () => void }) {
  const account = useAccount();
  const toast = useToast();
  const isOwner = account.staff?.role === 'super_admin';
  const [p, setP] = useState<PersonDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('view');
  const reload = useCallback(() => void personDetail(client, id).then(setP, (e: unknown) => setError(e instanceof Error ? e.message : String(e))), [client, id]);
  useEffect(reload, [reload]);
  const done = (message: string) => {
    toast(message);
    setMode('view');
    reload();
    onChanged();
  };

  if (mode === 'suspend' && p)
    return (
      <ReasonDialog
        title={p.suspended ? 'Restore this account?' : 'Suspend this account?'}
        intro={p.suspended ? `${p.email} will be able to sign in again.` : `${p.email} will be signed out on every device and can’t sign in until restored. Their data is kept.`}
        action={p.suspended ? 'Restore' : 'Suspend'}
        danger={!p.suspended}
        onClose={() => setMode('view')}
        onDone={async (why) => {
          await suspendPerson(client, p.user_id, !p.suspended, why);
          done(p.suspended ? `${p.email} can sign in again.` : `${p.email} is suspended and was signed out everywhere.`);
        }}
      />
    );
  if (mode === 'signout' && p)
    return (
      <ReasonDialog
        title="Sign out everywhere?"
        intro={`${p.email} is signed out on every device (a lost phone, a shared computer). They can sign in again straight away.`}
        action="Sign out everywhere"
        onClose={() => setMode('view')}
        onDone={async (why) => {
          await signOutPerson(client, p.user_id, why);
          done(`${p.email} was signed out on every device.`);
        }}
      />
    );
  if (mode === 'release' && p)
    return (
      <ReleaseDialog
        person={p}
        canReserve={isOwner}
        onClose={() => setMode('view')}
        onDone={async (why, reserve) => {
          await releaseUsername(client, p.user_id, why, reserve);
          done(`@${p.username} was released${reserve ? ' and reserved' : ''}. They’ll choose a new username.`);
        }}
      />
    );
  if (mode === 'request' && p)
    return (
      <ReasonDialog
        title="Ask to remove this account?"
        intro={`The super admin decides. Until then nothing changes for ${p.email}. If approved, they’re signed out and the account goes for good after 30 days.`}
        action="Ask the super admin"
        danger
        onClose={() => setMode('view')}
        onDone={async (why) => {
          await requestRemoval(client, p.user_id, why);
          done(`Asked the super admin to remove ${p.email}.`);
        }}
      />
    );
  if (mode === 'cancel' && p?.removal)
    return (
      <ReasonDialog
        title={p.removal.status === 'scheduled' ? 'Cancel this removal?' : 'Withdraw the request?'}
        intro={p.removal.status === 'scheduled' ? `${p.email} keeps the account and can sign in again.` : `The request to remove ${p.email} is withdrawn.`}
        action={p.removal.status === 'scheduled' ? 'Cancel the removal' : 'Withdraw'}
        onClose={() => setMode('view')}
        onDone={async (why) => {
          await cancelRemoval(client, p.user_id, why);
          done(p.removal?.status === 'scheduled' ? `${p.email} keeps the account and can sign in again.` : 'Request withdrawn.');
        }}
      />
    );
  if (mode === 'remove' && p)
    return (
      <RemoveDialog
        person={p}
        onClose={() => setMode('view')}
        onDone={async (why, permanent) => {
          const r = await removePerson(client, p.user_id, why, permanent);
          if (!permanent) done(`${p.email} is signed out and will be removed on ${day(r.removeAfter)}. You can cancel it until then.`);
          else {
            toast(r.removedNow ? `${p.email} was removed.` : `${p.email} is signed out and will be removed within a day.`);
            onChanged();
            onClose();
          }
        }}
      />
    );

  const isStaff = !!p?.staff_role;
  return (
    <Dialog title={p ? p.email : 'Account'} onClose={onClose}>
      {error && (
        <p role="alert" className="text-[var(--danger)]">
          {error}
        </p>
      )}
      {!p && !error && <p className="muted">Loading…</p>}
      {p && (
        <div className="flex min-w-0 flex-col gap-3">
          <StatusLine p={{ suspended: p.suspended, staff_role: p.staff_role, removal: p.removal?.status ?? null, remove_after: p.removal?.remove_after ?? null }} />
          {p.removal && (
            <p className="small wrap-safe">
              {p.removal.status === 'scheduled' ? 'Removal' : 'Removal request'} by {p.removal.requested_by ?? 'someone no longer here'} on {day(p.removal.requested_at)}. Reason: {p.removal.reason}
            </p>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 wrap-safe">
            <dt className="muted">Username</dt>
            <dd>{p.username ? `@${p.username}` : 'not chosen yet'}</dd>
            <dt className="muted">Programme</dt>
            <dd>{programmeName(p.programme_id) ?? 'not on file yet'}</dd>
            <dt className="muted">Intake</dt>
            <dd>{p.intake ? intakeName(p.intake) : 'not on file yet'}</dd>
            <dt className="muted">Setup</dt>
            <dd>{p.setup_complete ? 'finished' : 'not finished'}</dd>
            <dt className="muted">Joined</dt>
            <dd>{day(p.created_at)}</dd>
            <dt className="muted">Last signed in</dt>
            <dd>{day(p.last_sign_in_at)}</dd>
            <dt className="muted">Two-step sign-in</dt>
            <dd>{p.two_step ? 'on' : 'off'}</dd>
            <dt className="muted">Phones getting reminders</dt>
            <dd>{p.push_devices}</dd>
            <dt className="muted">Saved items (encrypted)</dt>
            <dd>{p.records}</dd>
            <dt className="muted">Reports sent</dt>
            <dd>{p.reports.length ? p.reports.map((r) => `${r.type === 'bug' ? 'Bug' : 'Feedback'} (${r.status.replace('_', ' ')}, ${day(r.created_at)})`).join('; ') : 'none'}</dd>
          </dl>
          {!isStaff && (
            <div className="flex flex-wrap gap-2">
              {!p.removal && (
                <button type="button" className={`btn ${p.suspended ? '' : 'btn-danger'}`} onClick={() => setMode('suspend')}>
                  {p.suspended ? 'Restore' : 'Suspend'}
                </button>
              )}
              {!p.removal && isOwner && (
                <button type="button" className="btn btn-danger" onClick={() => setMode('remove')}>
                  Remove account
                </button>
              )}
              {!p.removal && !isOwner && (
                <button type="button" className="btn btn-danger" onClick={() => setMode('request')}>
                  Ask to remove
                </button>
              )}
              {p.removal && isOwner && p.removal.status === 'requested' && (
                <button type="button" className="btn btn-danger" onClick={() => setMode('remove')}>
                  Remove account
                </button>
              )}
              {p.removal && (
                <button type="button" className="btn" onClick={() => setMode('cancel')}>
                  {p.removal.status === 'scheduled' ? 'Cancel the removal' : 'Withdraw the request'}
                </button>
              )}
            </div>
          )}
          {!isStaff && !p.removal && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn" onClick={() => setMode('signout')}>
                Sign out everywhere
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  if (!confirm(`Send ${p.email} the usual password reset email? The link also lets them back into their encrypted data.`)) return;
                  void sendPasswordReset(client, p.user_id).then(
                    (to) => done(`Password reset email sent to ${to}.`),
                    (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
                  );
                }}
              >
                Send a password reset email
              </button>
              {isOwner && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const reason = prompt(`Why do you need ${p.email}'s data? This is written to the audit log.`);
                    if (!reason) return;
                    setError(null);
                    void client.functions.invoke<{ tables?: unknown; error?: string }>('key-escrow', { body: { action: 'staff_export', user_id: p.user_id, reason } }).then(({ data, error: e }) => {
                      if (e || !data?.tables) return setError(data?.error ?? 'Couldn’t open this student’s data.');
                      downloadBlob(new Blob([JSON.stringify(data.tables, null, 2)], { type: 'application/json' }), `routine-data-${p.user_id}.json`);
                      done('Downloaded. This was written to the audit log.');
                    });
                  }}
                >
                  Download this student’s data
                </button>
              )}
              {p.username && (
                <button type="button" className="btn" onClick={() => setMode('release')}>
                  Release @{p.username}
                </button>
              )}
            </div>
          )}
          <details>
            <summary className="cursor-pointer font-semibold">Staff actions on this account ({p.history.length})</summary>
            {p.history.length ? (
              <ul className="small mt-1 flex flex-col gap-1">
                {p.history.map((h, i) => (
                  <li key={i} className="wrap-safe">
                    {new Date(h.at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short' })} · {h.actor ?? 'রুটিন'} · {h.action.replace('person.', '').replace(/_/g, ' ')}
                    {typeof h.details.reason === 'string' ? ` · ${h.details.reason}` : ''}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small muted">None yet.</p>
            )}
          </details>
        </div>
      )}
    </Dialog>
  );
}

/** Frees a username (impersonation, abuse): the student picks a new one. The super admin can also reserve it. */
function ReleaseDialog({ person, canReserve, onClose, onDone }: { person: PersonDetail; canReserve: boolean; onClose: () => void; onDone: (why: string, reserve: boolean) => Promise<void> }) {
  const [why, setWhy] = useState('');
  const [reserve, setReserve] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (why.trim().length < 3) return setError('Give a reason. It goes in the audit log.');
    setBusy(true);
    try {
      await onDone(why.trim(), reserve);
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : String(e2));
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={`Release @${person.username}?`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="release-form" className="btn btn-danger" disabled={busy}>
            Release
          </button>
        </>
      }
    >
      <form id="release-form" onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <p className="wrap-safe">
          {person.email} loses the username and is asked to choose a new one. They can still sign in with their email.
        </p>
        <Field label="Reason">{(id) => <input id={id} className="input" value={why} onChange={(e) => setWhy(e.target.value)} />}</Field>
        {canReserve && (
          <label className="flex min-h-[var(--tap)] items-center gap-2">
            <input type="checkbox" checked={reserve} onChange={(e) => setReserve(e.target.checked)} />
            <span>Reserve @{person.username} so nobody else can take it</span>
          </label>
        )}
        {error && (
          <p role="alert" className="font-semibold text-[var(--danger)]">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

/** A confirm step that needs a reason (it goes in the audit log). */
export function ReasonDialog({
  title,
  intro,
  action,
  danger = false,
  label = 'Reason',
  optional = false,
  onClose,
  onDone,
}: {
  title: string;
  intro: string;
  action: string;
  danger?: boolean;
  label?: string;
  optional?: boolean;
  onClose: () => void;
  onDone: (why: string) => Promise<void>;
}) {
  const [why, setWhy] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!optional && why.trim().length < 3) return setError('Give a reason. It goes in the audit log.');
    setBusy(true);
    try {
      await onDone(why.trim());
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : String(e2));
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="reason-form" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy}>
            {action}
          </button>
        </>
      }
    >
      <form id="reason-form" onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <p className="wrap-safe">{intro}</p>
        <Field label={label}>{(id) => <input id={id} className="input" value={why} onChange={(e) => setWhy(e.target.value)} />}</Field>
        {error && (
          <p role="alert" className="font-semibold text-[var(--danger)]">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

/** The super admin removes an account: after 30 days (can be cancelled until then), or now. Typing the email confirms. */
function RemoveDialog({ person, onClose, onDone }: { person: PersonDetail; onClose: () => void; onDone: (why: string, permanent: boolean) => Promise<void> }) {
  const [why, setWhy] = useState('');
  const [typed, setTyped] = useState('');
  const [permanent, setPermanent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (why.trim().length < 3) return setError('Give a reason. It goes in the audit log.');
    if (typed.trim().toLowerCase() !== person.email.toLowerCase()) return setError('Type the account’s email exactly to confirm.');
    setBusy(true);
    try {
      await onDone(why.trim(), permanent);
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : String(e2));
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="Remove this account?"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="remove-form" className="btn btn-danger" disabled={busy}>
            {permanent ? 'Remove permanently now' : 'Remove after 30 days'}
          </button>
        </>
      }
    >
      <form id="remove-form" onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <p className="wrap-safe">
          {person.email} is signed out on every device and can’t sign in. Their account, encrypted routine, reports, screenshots and phone reminders are deleted.
        </p>
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="label">When</legend>
          <label className="flex min-h-[var(--tap)] items-center gap-2">
            <input type="radio" name="when" checked={!permanent} onChange={() => setPermanent(false)} />
            <span>After 30 days. You can cancel it until then.</span>
          </label>
          <label className="flex min-h-[var(--tap)] items-center gap-2">
            <input type="radio" name="when" checked={permanent} onChange={() => setPermanent(true)} />
            <span className="font-semibold text-[var(--danger)]">Permanently now. This can’t be undone.</span>
          </label>
        </fieldset>
        <Field label="Reason">{(id) => <input id={id} className="input" value={why} onChange={(e) => setWhy(e.target.value)} />}</Field>
        <Field label={`Type ${person.email} to confirm`}>
          {(id) => <input id={id} className="input" autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />}
        </Field>
        {error && (
          <p role="alert" className="font-semibold text-[var(--danger)]">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
