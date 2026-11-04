import type { SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CATALOG } from '../../db/repo';
import { allDepartments, findDepartment } from '../../engine/catalog';
import {
  addNote,
  assignReport,
  FEEDBACK_STATUS,
  feedbackHandlers,
  hasNewStudentMessage,
  inbox,
  replyTo,
  reportNotes,
  screenshotUrl,
  setReportStatus,
  type FeedbackNote,
  type FeedbackReport,
  type FeedbackStatus,
  type FeedbackType,
  type InboxFilter,
} from '../../sync/feedback';
import { useAccount } from '../account';
import { Field, useToast } from '../components';

const STATUSES = Object.keys(FEEDBACK_STATUS) as FeedbackStatus[];
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short' });

/** Staff console › Reports: every student report, for admins and the super admin. */
export function ReportsPanel({ client }: { client: SupabaseClient }) {
  const [filter, setFilter] = useState<InboxFilter>({});
  const [reports, setReports] = useState<FeedbackReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [handlers, setHandlers] = useState<{ user_id: string; email: string }[]>([]);
  const me = useAccount().user?.id;
  useEffect(() => {
    void feedbackHandlers(client).then(setHandlers, () => setHandlers([]));
  }, [client]);

  // Read when the list reloads, not a reason to reload: opening a report doesn't download the inbox again.
  const openRef = useRef(openId);
  openRef.current = openId;
  const load = useCallback(() => {
    void inbox(client, filter)
      .then(async (r) => {
        // The report being worked on stays in view after its status changes, even if the filter no longer matches.
        const open = openRef.current;
        if (open && !r.some((x) => x.id === open)) {
          const still = (await inbox(client, {})).find((x) => x.id === open);
          if (still) r = [still, ...r];
        }
        return r;
      })
      .then(
        (r) => {
          setReports(r);
          setError(null);
        },
        (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
      );
  }, [client, filter]);
  useEffect(() => {
    load();
    const again = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, [load]);

  const dept = filter.programme ? findDepartment(CATALOG, filter.programme) : undefined;
  const set = (p: Partial<InboxFilter>) => setFilter((f) => ({ ...f, ...p }));

  return (
    <section aria-labelledby="reports-h" className="card pad flex min-w-0 flex-col gap-3">
      <h2 id="reports-h" className="h2">
        Reports
      </h2>
      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="Assigned">
          {(id) => (
            <select id={id} className="input" value={filter.assigned === me && me ? 'me' : (filter.assigned ?? '')} onChange={(e) => set({ assigned: e.target.value === 'me' ? me : e.target.value || undefined })}>
              <option value="">Anyone</option>
              <option value="me">Assigned to me</option>
              <option value="none">Nobody yet</option>
            </select>
          )}
        </Field>
        <Field label="Type">
          {(id) => (
            <select id={id} className="input" value={filter.type ?? ''} onChange={(e) => set({ type: (e.target.value || undefined) as FeedbackType | undefined })}>
              <option value="">All</option>
              <option value="bug">Bugs</option>
              <option value="feedback">Feedback</option>
            </select>
          )}
        </Field>
        <Field label="Status">
          {(id) => (
            <select id={id} className="input" value={filter.status ?? ''} onChange={(e) => set({ status: (e.target.value || undefined) as FeedbackStatus | undefined })}>
              <option value="">All</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {FEEDBACK_STATUS[s]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Programme">
          {(id) => (
            <select id={id} className="input" value={filter.programme ?? ''} onChange={(e) => set({ programme: e.target.value || undefined, batch: undefined })}>
              <option value="">All</option>
              {allDepartments(CATALOG).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.program ?? d.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Batch">
          {(id) => (
            <select id={id} className="input" value={filter.batch ?? ''} disabled={!dept} onChange={(e) => set({ batch: e.target.value || undefined })}>
              <option value="">{dept ? 'All' : 'Pick a programme first'}</option>
              {dept?.curricula.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
      {!reports ? (
        <p className="muted" aria-busy="true">
          Loading…
        </p>
      ) : !reports.length ? (
        <p className="muted">No reports match.</p>
      ) : (
        <ul className="flex min-w-0 flex-col">
          {reports.map((r) => (
            <InboxRow key={r.id} r={r} client={client} handlers={handlers} open={openId === r.id} onToggle={() => setOpenId(openId === r.id ? null : r.id)} onChanged={load} />
          ))}
        </ul>
      )}
    </section>
  );
}

function InboxRow({
  r,
  client,
  handlers,
  open,
  onToggle,
  onChanged,
}: {
  r: FeedbackReport;
  client: SupabaseClient;
  handlers: { user_id: string; email: string }[];
  open: boolean;
  onToggle: () => void;
  onChanged: () => void;
}) {
  const account = useAccount();
  const toast = useToast();
  const [reply, setReply] = useState('');
  const [note, setNote] = useState('');
  const [notes, setNotes] = useState<FeedbackNote[] | null>(null);
  const loadNotes = useCallback(() => void reportNotes(client, r.id).then(setNotes, () => setNotes([])), [client, r.id]);
  useEffect(() => {
    if (open) loadNotes();
  }, [open, loadNotes]);
  const assignee = handlers.find((h) => h.user_id === r.assigned_to)?.email;
  const waiting = hasNewStudentMessage(r);
  const [busy, setBusy] = useState(false);
  const [shot, setShot] = useState<string | null>(null);
  useEffect(() => {
    if (!open || !r.screenshot_path) return;
    let live = true;
    void screenshotUrl(client, r.screenshot_path).then((u) => live && setShot(u));
    return () => {
      live = false;
    };
  }, [open, r.screenshot_path, client]);
  const programme = r.programme ? (findDepartment(CATALOG, r.programme)?.program ?? r.programme) : 'No programme';

  const act = async (fn: () => Promise<void>, done: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      toast(done);
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className={`border-t border-[var(--rule)] first:border-t-0 ${r.status === 'new' ? 'font-semibold' : ''}`}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-[var(--tap)] w-full min-w-0 items-center gap-3 py-2 text-left">
        <span className="chip pointer-events-none shrink-0">{FEEDBACK_STATUS[r.status]}</span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate-safe">{r.message}</span>
          <span className="small muted font-normal">
            {r.type === 'bug' ? 'Bug' : 'Feedback'} · {programme} · {when(r.created_at)}
            {r.screenshot_path ? ' · screenshot' : ''}
            {r.assigned_to ? ` · ${assignee ?? 'assigned'}` : ' · unassigned'}
            {r.reopened_count ? ` · reopened${r.reopened_count > 1 ? ` ${r.reopened_count}×` : ''}` : ''}
          </span>
        </span>
        {waiting && <span className="small shrink-0 font-semibold text-[var(--accent)]">New message</span>}
      </button>
      {open && (
        <div className="flex min-w-0 flex-col gap-3 pb-4 font-normal">
          <p className="wrap-safe whitespace-pre-wrap">{r.message}</p>
          {shot && (
            <a href={shot} target="_blank" rel="noopener noreferrer" className="self-start">
              <img src={shot} alt="Screenshot from the student" className="max-h-72 max-w-full rounded-lg border border-[var(--border)] object-contain" />
            </a>
          )}
          <dl className="glance ruled small">
            {[['Page', r.page], ['Programme', programme], ['Batch', r.batch ?? 'Not set'], ...Object.entries(r.context ?? {})].map(([k, v]) => (
              <div key={k} className="contents">
                <dt>{k}</dt>
                <dd className="wrap-safe">{String(v)}</dd>
              </div>
            ))}
          </dl>
          <div role="group" aria-label="Status" className="flex flex-wrap gap-1.5">
            {STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={r.status === s}
                disabled={busy}
                className={`chip ${r.status === s ? 'is-on' : ''}`}
                onClick={() => r.status !== s && void act(() => setReportStatus(client, r.id, s), `Marked ${FEEDBACK_STATUS[s].toLowerCase()}`)}
              >
                {FEEDBACK_STATUS[s]}
              </button>
            ))}
          </div>
          <Field label="Assigned to">
            {(id) => (
              <select
                id={id}
                className="input sm:max-w-sm"
                value={r.assigned_to ?? ''}
                disabled={busy}
                onChange={(e) => {
                  const to = e.target.value || null;
                  const name = handlers.find((h) => h.user_id === to)?.email;
                  void act(() => assignReport(client, r.id, to), to ? `Assigned to ${name}.` : 'Nobody is assigned now.');
                }}
              >
                <option value="">Nobody</option>
                {handlers.map((h) => (
                  <option key={h.user_id} value={h.user_id}>
                    {h.user_id === account.user?.id ? `Me (${h.email})` : h.email}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <section aria-label="Conversation" className="flex flex-col gap-2">
            {r.feedback_replies?.map((x) => (
              <div key={x.id} className={`rounded-lg p-3 ${x.from_student ? 'border border-[var(--border)]' : 'bg-[var(--accent-soft)]'}`}>
                <p className="small font-semibold">
                  {x.from_student ? 'Student' : 'Reply'} · {when(x.created_at)}
                </p>
                <p className="wrap-safe whitespace-pre-wrap">{x.body}</p>
              </div>
            ))}
          </section>
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const body = reply.trim();
              if (!body) return toast('Write a reply first.');
              void act(async () => {
                await replyTo(client, r.id, account.user!.id, body);
                setReply('');
              }, 'Reply sent. The student sees it in My reports.');
            }}
          >
            <Field label="Reply to the student">{(id) => <textarea id={id} className="input min-h-24" maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} />}</Field>
            <button type="submit" className="btn btn-primary self-start" disabled={busy}>
              Send reply
            </button>
          </form>
          <section aria-label="Internal notes" className="flex flex-col gap-2 rounded-lg border border-dashed border-[var(--border)] p-3">
            <p className="small font-semibold">Internal notes · only the team sees these</p>
            {notes?.length ? (
              notes.map((n) => (
                <div key={n.id}>
                  <p className="small muted">
                    {handlers.find((h) => h.user_id === n.author_id)?.email ?? 'Team'} · {when(n.created_at)}
                  </p>
                  <p className="wrap-safe whitespace-pre-wrap">{n.body}</p>
                </div>
              ))
            ) : (
              <p className="small muted">{notes ? 'No notes yet.' : 'Loading…'}</p>
            )}
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const body = note.trim();
                if (!body) return toast('Write a note first.');
                void act(async () => {
                  await addNote(client, r.id, account.user!.id, body);
                  setNote('');
                  loadNotes();
                }, 'Note added. Students don’t see notes.');
              }}
            >
              <Field label="Add a note for the team">{(id) => <textarea id={id} className="input min-h-20" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
              <button type="submit" className="btn self-start" disabled={busy}>
                Add note
              </button>
            </form>
          </section>
        </div>
      )}
    </li>
  );
}
