import { Bug, ImagePlus, MessageSquare, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { formatDate } from '../engine/dates';
import {
  canReopen,
  followUp,
  REOPEN_DAYS,
  currentPage,
  FEEDBACK_STATUS,
  hasNewReply,
  markSeen,
  MESSAGE_MAX,
  MESSAGE_MIN,
  myReports,
  prepareScreenshot,
  reportContext,
  screenshotUrl,
  sendReport,
  type FeedbackReport,
  type FeedbackType,
} from '../sync/feedback';
import { getClient, useAccount } from './account';
import { Dialog, Field, useToast } from './components';
import { useData } from './data';
import { Icon } from './icons';
import { useSite } from './site';
import { ViewHeader } from './views/shared';

/** The signed-in student's reports, refreshed when the app comes back into view. */
export function useMyReports() {
  const a = useAccount();
  const uid = a.user?.id;
  const [reports, setReports] = useState<FeedbackReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    if (!uid || a.staff) return;
    void getClient()
      .then((c) => myReports(c, uid))
      .then(
        (r) => {
          setReports(r);
          setError(null);
        },
        (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
      );
  }, [uid, a.staff]);
  useEffect(() => {
    load();
    const again = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, [load]);
  return { reports, error, reload: load, unread: reports?.filter(hasNewReply).length ?? 0 };
}

const TOLD_KEY = 'routine-feedback-told';

/** Top-bar button on every signed-in page. A dot means the team replied; it says so once per app open. */
export function FeedbackButton({ compact }: { compact: boolean }) {
  const a = useAccount();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const { unread, reload } = useMyReports();
  useEffect(() => {
    if (!unread) return;
    try {
      if (sessionStorage.getItem(TOLD_KEY)) return;
      sessionStorage.setItem(TOLD_KEY, '1');
    } catch {
      // Storage blocked: the dot still shows.
    }
    toast('The রুটিন team replied to your report. Open My reports in Settings to read it.');
  }, [unread, toast]);
  if (!a.configured) return null;
  const label = unread ? `Feedback (${unread} new ${unread === 1 ? 'reply' : 'replies'})` : 'Feedback';
  return (
    <>
      <button type="button" className={`btn btn-ghost relative ${compact ? 'px-2' : ''}`} onClick={() => setOpen(true)} aria-label={compact ? label : undefined}>
        <Icon icon={MessageSquare} size={compact ? 20 : 18} />
        {!compact && <span>Feedback</span>}
        {unread > 0 && <span aria-hidden="true" className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[var(--danger)]" />}
        {!compact && unread > 0 && <span className="sr-only"> ({unread} new)</span>}
      </button>
      {open && (
        <FeedbackDialog
          onClose={() => {
            setOpen(false);
            reload();
          }}
        />
      )}
    </>
  );
}

export function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const a = useAccount();
  const data = useData();
  const toast = useToast();
  const [type, setType] = useState<FeedbackType>('bug');
  const [message, setMessage] = useState('');
  const [shot, setShot] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const screenshots = useSite().features.feedback_screenshots;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  // Fixed when the form opens: what the student is looking at, not the form itself.
  const [page] = useState(currentPage);
  const [context] = useState(reportContext);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  if (!a.user)
    return (
      <Dialog title="Send feedback" onClose={onClose}>
        <p className="wrap-safe">Sign in to send feedback, so the রুটিন team can reply to you.</p>
        <a href="#/settings" className="btn btn-primary self-start" onClick={onClose}>
          Sign in in Settings
        </a>
      </Dialog>
    );

  const length = message.trim().length;
  const details: [string, string][] = [
    ['Page', page],
    ...Object.entries(context),
    ['Programme', data.profile?.departmentId ?? 'Not set'],
    ['Batch', data.profile?.curriculumId ?? 'Not set'],
  ];

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const b = await prepareScreenshot(file);
      setShot(b);
      setPreview(URL.createObjectURL(b));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (length < MESSAGE_MIN) return setError(`Tell us a little more: at least ${MESSAGE_MIN} characters.`);
    if (length > MESSAGE_MAX) return setError(`Keep it under ${MESSAGE_MAX.toLocaleString('en-US')} characters.`);
    setBusy(true);
    setError(null);
    try {
      await sendReport(await getClient(), { type, message, page, context, programme: data.profile?.departmentId, batch: data.profile?.curriculumId, screenshot: shot });
      toast('Thanks. Replies will show in My reports.');
      onClose();
    } catch (e2) {
      const sent = (e2 as { sent?: boolean }).sent;
      if (sent) {
        toast(e2 instanceof Error ? e2.message : String(e2));
        onClose();
      } else setError(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      guard
      title="Send feedback"
      onClose={onClose}
      footer={
        <button type="submit" form="feedback-form" className="btn btn-primary" disabled={busy}>
          {busy ? 'Sending…' : 'Send'}
        </button>
      }
    >
      <form id="feedback-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <div role="group" aria-label="Type" className="flex flex-wrap gap-1.5">
          {(
            [
              ['bug', 'Something’s wrong', Bug],
              ['feedback', 'An idea or comment', MessageSquare],
            ] as const
          ).map(([t, label, icon]) => (
            <button key={t} type="button" aria-pressed={type === t} className={`chip ${type === t ? 'is-on' : ''}`} onClick={() => setType(t)}>
              <Icon icon={icon} size={14} /> {label}
            </button>
          ))}
        </div>
        <Field label={type === 'bug' ? 'What went wrong?' : 'Your feedback'}>
          {(id) => (
            <>
              <textarea
                id={id}
                className="input min-h-32"
                value={message}
                maxLength={MESSAGE_MAX}
                aria-describedby={hintId}
                aria-invalid={!!error && length < MESSAGE_MIN}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={type === 'bug' ? 'What you did, what you expected, and what happened instead.' : 'What would make রুটিন better for you?'}
              />
              <span id={hintId} className="small muted num self-end">
                {length.toLocaleString('en-US')} / {MESSAGE_MAX.toLocaleString('en-US')}
              </span>
            </>
          )}
        </Field>
        {screenshots && (
          <div className="flex flex-col gap-2">
            <span className="label">Screenshot (optional)</span>
            {preview ? (
              <div className="flex items-start gap-2">
                <img src={preview} alt="Your screenshot" className="max-h-40 max-w-[60%] rounded-lg border border-[var(--border)] object-contain" />
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setShot(null);
                    setPreview(null);
                  }}
                >
                  <Icon icon={X} size={16} /> Remove
                </button>
              </div>
            ) : (
              <label className="btn self-start">
                <Icon icon={ImagePlus} size={16} /> Add a screenshot
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
              </label>
            )}
            <span className="small muted">PNG, JPEG or WebP, up to 2 MB. It’s redrawn on your device, which removes location and camera details.</span>
          </div>
        )}
        <details open className="small">
          <summary className="min-h-[var(--tap)] cursor-pointer content-center font-semibold">What we’ll send with it</summary>
          <dl className="glance ruled mt-1">
            {details.map(([k, v]) => (
              <div key={k} className="contents">
                <dt>{k}</dt>
                <dd className="wrap-safe">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="muted mt-1">Your email comes from your account. We don’t send your student ID, your courses or anything else.</p>
        </details>
        {error && (
          <p role="alert" className="small wrap-safe text-[var(--danger)]">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

/** #/reports: the student's reports, their status and the team's replies. */
export function ReportsView() {
  const a = useAccount();
  const { reports, error, reload } = useMyReports();
  const [openId, setOpenId] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  if (!a.configured || !a.user)
    return (
      <div className="flex min-w-0 flex-col gap-3">
        <ViewHeader title="My reports" />
        <p className="wrap-safe">Sign in to send feedback and see the team’s replies.</p>
        <a href="#/settings" className="btn self-start">
          Go to Settings
        </a>
      </div>
    );
  return (
    <div className="flex min-w-0 flex-col gap-[var(--space)]">
      <ViewHeader title="My reports" sub="Bugs and feedback you sent, and the team’s replies.">
        <button type="button" className="btn btn-primary" onClick={() => setWriting(true)}>
          <Icon icon={MessageSquare} /> Send feedback
        </button>
      </ViewHeader>
      {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
      {!reports ? (
        <p className="muted" aria-busy="true">
          Loading…
        </p>
      ) : !reports.length ? (
        <p className="muted wrap-safe">Nothing sent yet. Use Feedback at the top of any page to tell us about a bug or an idea.</p>
      ) : (
        <ul className="flex min-w-0 flex-col">
          {reports.map((r) => (
            <ReportRow key={r.id} r={r} open={openId === r.id} onToggle={() => setOpenId(openId === r.id ? null : r.id)} onSeen={reload} />
          ))}
        </ul>
      )}
      {writing && (
        <FeedbackDialog
          onClose={() => {
            setWriting(false);
            reload();
          }}
        />
      )}
    </div>
  );
}

function ReportRow({ r, open, onToggle, onSeen }: { r: FeedbackReport; open: boolean; onToggle: () => void; onSeen: () => void }) {
  const fresh = hasNewReply(r);
  const [shot, setShot] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void getClient().then(async (c) => {
      if (fresh) await markSeen(c, r.id, r.last_reply_at).then(onSeen, () => {});
      if (r.screenshot_path) {
        const u = await screenshotUrl(c, r.screenshot_path);
        if (live) setShot(u);
      }
    });
    return () => {
      live = false;
    };
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const date = (iso: string) => formatDate(new Date(Date.parse(iso) + 6 * 3_600_000).toISOString().slice(0, 10), { year: true });
  return (
    <li className="border-t border-[var(--rule)] first:border-t-0">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-[var(--tap)] w-full min-w-0 items-center gap-3 py-2 text-left">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-2">
            <span className={`chip pointer-events-none shrink-0 ${r.status === 'resolved' ? 'is-on' : ''}`}>{FEEDBACK_STATUS[r.status]}</span>
            <span className="truncate-safe">{r.message}</span>
          </span>
          <span className="small muted">
            {r.type === 'bug' ? 'Bug' : 'Feedback'} · {date(r.created_at)}
            {r.feedback_replies?.length ? ` · ${r.feedback_replies.length} ${r.feedback_replies.length === 1 ? 'reply' : 'replies'}` : ''}
          </span>
        </span>
        {fresh && <span className="small shrink-0 font-semibold text-[var(--accent)]">New reply</span>}
      </button>
      {open && (
        <div className="flex min-w-0 flex-col gap-3 pb-4">
          <p className="wrap-safe whitespace-pre-wrap">{r.message}</p>
          {shot && <img src={shot} alt="Screenshot you sent" className="max-h-64 max-w-full self-start rounded-lg border border-[var(--border)] object-contain" />}
          <details className="small">
            <summary className="min-h-[var(--tap)] cursor-pointer content-center">Details sent</summary>
            <dl className="glance ruled mt-1">
              {[['Page', r.page], ...Object.entries(r.context ?? {})].map(([k, v]) => (
                <div key={k} className="contents">
                  <dt>{k}</dt>
                  <dd className="wrap-safe">{String(v)}</dd>
                </div>
              ))}
            </dl>
          </details>
          <section aria-label="Replies" className="flex flex-col gap-2">
            {r.feedback_replies?.length ? (
              r.feedback_replies.map((x) => (
                <div key={x.id} className={`rounded-lg p-3 ${x.from_student ? 'border border-[var(--border)]' : 'bg-[var(--accent-soft)]'}`}>
                  <p className="small font-semibold">
                    {x.from_student ? 'You' : 'রুটিন team'} · {date(x.created_at)}
                  </p>
                  <p className="wrap-safe whitespace-pre-wrap">{x.body}</p>
                </div>
              ))
            ) : (
              <p className="small muted">No reply yet.</p>
            )}
          </section>
          <FollowUp r={r} onSent={onSeen} />
        </div>
      )}
    </li>
  );
}

/**
 * Adds a message to a report. On a resolved or closed report it reopens it, within 30 days; after that the student is
 * asked to send a new report instead.
 */
function FollowUp({ r, onSent }: { r: FeedbackReport; onSent: () => void }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const done = r.status === 'resolved' || r.status === 'closed';
  if (done && !canReopen(r))
    return <p className="small muted wrap-safe">This report was {r.status} more than {REOPEN_DAYS} days ago. If the problem is back, send a new report.</p>;
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const body = text.trim();
        if (!body) return toast('Write a message first.');
        if (busy) return;
        setBusy(true);
        void getClient()
          .then((c) => followUp(c, r.id, body))
          .then(
            () => {
              setText('');
              toast(done ? 'Reopened. The team will take another look.' : 'Message added. The team will see it.');
              onSent();
            },
            (err: unknown) => toast(err instanceof Error ? err.message : String(err)),
          )
          .finally(() => setBusy(false));
      }}
    >
      <Field label={done ? 'Still a problem? Tell the team' : 'Add a message'} hint={done ? 'Sending this reopens the report.' : undefined}>
        {(id) => <textarea id={id} className="input min-h-20" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
      <button type="submit" className="btn self-start" disabled={busy}>
        {done ? 'Reopen and send' : 'Send message'}
      </button>
    </form>
  );
}
