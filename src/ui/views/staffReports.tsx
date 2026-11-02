import type { SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'react';
import { CATALOG } from '../../db/repo';
import { allDepartments, findDepartment } from '../../engine/catalog';
import { FEEDBACK_STATUS, inbox, replyTo, screenshotUrl, setReportStatus, type FeedbackReport, type FeedbackStatus, type FeedbackType, type InboxFilter } from '../../sync/feedback';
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

  const load = useCallback(() => {
    void inbox(client, filter)
      .then(async (r) => {
        // The report being worked on stays in view after its status changes, even if the filter no longer matches.
        if (openId && !r.some((x) => x.id === openId)) {
          const still = (await inbox(client, {})).find((x) => x.id === openId);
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
  }, [client, filter, openId]);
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
      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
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
            <InboxRow key={r.id} r={r} client={client} open={openId === r.id} onToggle={() => setOpenId(openId === r.id ? null : r.id)} onChanged={load} />
          ))}
        </ul>
      )}
    </section>
  );
}

function InboxRow({ r, client, open, onToggle, onChanged }: { r: FeedbackReport; client: SupabaseClient; open: boolean; onToggle: () => void; onChanged: () => void }) {
  const account = useAccount();
  const toast = useToast();
  const [reply, setReply] = useState('');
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
          </span>
        </span>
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
          <section aria-label="Replies" className="flex flex-col gap-2">
            {r.feedback_replies?.map((x) => (
              <div key={x.id} className="rounded-lg bg-[var(--accent-soft)] p-3">
                <p className="small font-semibold">Reply · {when(x.created_at)}</p>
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
        </div>
      )}
    </li>
  );
}
