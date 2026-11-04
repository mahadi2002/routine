import type { SupabaseClient } from '@supabase/supabase-js';
import { useState, type FormEvent } from 'react';
import { CATALOG } from '../../db/repo';
import { findDepartment } from '../../engine/catalog';
import { intakeName } from '../../engine/profile';
import { searchPeople, suspendPerson, type Person } from '../../sync/staffAdmin';
import { Dialog, Field, useToast } from '../components';

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium' }) : 'never');

/**
 * Staff console › People › Accounts: find a student account by username or email, see its state, and suspend or
 * restore it. Staff never see a student's routine: it's encrypted with a key only the student has.
 */
export function AccountsPanel({ client }: { client: SupabaseClient }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [people, setPeople] = useState<Person[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [acting, setActing] = useState<Person | null>(null);

  async function search(e?: FormEvent) {
    e?.preventDefault();
    if (q.trim().length < 3) return setError('Type at least 3 characters of a username or email.');
    setBusy(true);
    try {
      setPeople(await searchPeople(client, q.trim()));
      setError(null);
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="people-h" className="card pad flex min-w-0 flex-col gap-3">
      <h2 id="people-h" className="h2">
        Student accounts
      </h2>
      <p className="small muted">Account details only. Students’ routines are encrypted with their own key, so nobody on staff can read them.</p>
      <form onSubmit={search} className="flex min-w-0 flex-wrap items-end gap-2" role="search">
        <div className="min-w-0 flex-1 basis-56">
          <Field label="Username or email">
            {(id) => <input id={id} type="search" className="input" autoComplete="off" spellCheck={false} value={q} onChange={(e) => setQ(e.target.value)} />}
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
      {people &&
        (people.length === 0 ? (
          <p className="muted" role="status">
            No accounts match.
          </p>
        ) : (
          <ul className="flex flex-col gap-2" aria-label="Accounts found">
            {people.map((p) => (
              <li key={p.user_id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] p-2">
                <span className="min-w-0 flex-1 basis-56">
                  <span className="block font-semibold wrap-safe">
                    {p.username ? `@${p.username}` : '(no username yet)'} · {p.email}
                  </span>
                  <span className="small muted block wrap-safe">
                    {[
                      // Accounts from before profiles were added fill in their programme the next time the student opens রুটিন.
                      p.programme_id ? (findDepartment(CATALOG, p.programme_id)?.program ?? p.programme_id) : 'programme not on file yet',
                      p.intake ? `intake ${intakeName(p.intake)}` : null,
                      p.setup_complete ? 'set up' : 'setup not finished',
                      `joined ${day(p.created_at)}`,
                      `last signed in ${day(p.last_sign_in_at)}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  {p.suspended && <span className="small block font-semibold text-[var(--danger)]">Suspended</span>}
                  {p.staff_role && <span className="small block">Staff account: change it on the Team page.</span>}
                </span>
                {!p.staff_role && (
                  <button type="button" className={`btn ${p.suspended ? '' : 'btn-danger'}`} aria-label={`${p.suspended ? 'Restore' : 'Suspend'} ${p.email}`} onClick={() => setActing(p)}>
                    {p.suspended ? 'Restore' : 'Suspend'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        ))}
      {acting && (
        <SuspendDialog
          person={acting}
          onClose={() => setActing(null)}
          onDone={async (why) => {
            await suspendPerson(client, acting.user_id, !acting.suspended, why);
            toast(acting.suspended ? `${acting.email} can sign in again.` : `${acting.email} is suspended and was signed out everywhere.`);
            setActing(null);
            await search();
          }}
        />
      )}
    </section>
  );
}

function SuspendDialog({ person, onClose, onDone }: { person: Person; onClose: () => void; onDone: (why: string) => Promise<void> }) {
  const [why, setWhy] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const suspend = !person.suspended;
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (why.trim().length < 3) return setError('Give a reason. It goes in the audit log.');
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
      title={suspend ? 'Suspend this account?' : 'Restore this account?'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="suspend-form" className={`btn ${suspend ? 'btn-danger' : 'btn-primary'}`} disabled={busy}>
            {suspend ? 'Suspend' : 'Restore'}
          </button>
        </>
      }
    >
      <form id="suspend-form" onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <p className="wrap-safe">
          {suspend
            ? `${person.email} will be signed out on every device and can’t sign in until restored. Their data is kept.`
            : `${person.email} will be able to sign in again.`}
        </p>
        <Field label="Reason">{(id) => <input id={id} className="input" value={why} onChange={(e) => setWhy(e.target.value)} />}</Field>
        {error && (
          <p role="alert" className="font-semibold text-[var(--danger)]">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
