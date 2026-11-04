import type { SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CATALOG } from '../../db/repo';
import { dhakaInputToIso, isoToDhakaInput } from '../../engine/announcements';
import { allDepartments } from '../../engine/catalog';
import { intakeName } from '../../engine/profile';
import { createAnnouncement, deleteAnnouncement, listAnnouncements, updateAnnouncement, type AnnouncementDraft, type AnnouncementRow } from '../../sync/staffAdmin';
import { useAccount } from '../account';
import { AnnouncementCard } from '../announcements';
import { Dialog, Field, useToast } from '../components';

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short' });

/** Where an announcement is in its life, as staff need to know it. */
function stateOf(a: AnnouncementRow, now = Date.now()): string {
  if (a.status === 'draft') return 'Draft';
  if (a.status === 'archived') return 'Taken down';
  if (new Date(a.starts_at).getTime() > now) return `Scheduled for ${when(a.starts_at)}`;
  if (a.ends_at && new Date(a.ends_at).getTime() <= now) return 'Ended';
  return a.ends_at ? `Showing until ${when(a.ends_at)}` : 'Showing';
}

function audienceOf(a: Pick<AnnouncementRow, 'programmes' | 'intakes'>): string {
  const progs = a.programmes?.map((p) => allDepartments(CATALOG).find((d) => d.id === p)?.program ?? p).join(', ');
  const intakes = a.intakes?.map(intakeName).join(', ');
  if (!progs && !intakes) return 'Every student';
  return [progs ?? 'Every programme', intakes ? `intakes ${intakes}` : 'every intake'].join(' · ');
}

/** Staff console › Content: announcements shown on students' Today screen. Reps draft; content admins publish. */
export function ContentPanel({ client }: { client: SupabaseClient }) {
  const account = useAccount();
  const toast = useToast();
  const canPublish = account.can('area', 'content', 'admin');
  const [list, setList] = useState<AnnouncementRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<AnnouncementRow | 'new' | null>(null);
  const [preview, setPreview] = useState<AnnouncementRow | null>(null);

  const load = useCallback(() => void listAnnouncements(client).then(setList, (e: unknown) => setError(e instanceof Error ? e.message : String(e))), [client]);
  useEffect(load, [load]);

  async function act(fn: () => Promise<unknown>, done: string) {
    try {
      await fn();
      toast(done);
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <section aria-labelledby="content-h" className="card pad flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="content-h" className="h2">
          Announcements
        </h2>
        <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
          New announcement
        </button>
      </div>
      <p className="small muted">
        Shown at the top of Today for the students you choose, from the start time until the end time. {canPublish ? 'You can publish and take them down.' : 'A content admin publishes what you draft.'}
      </p>
      {error && (
        <p role="alert" className="text-[var(--danger)]">
          {error}
        </p>
      )}
      {!list ? (
        <p className="muted">Loading…</p>
      ) : list.length === 0 ? (
        <p className="muted">No announcements yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((a) => (
            <li key={a.id} className="flex min-w-0 flex-col gap-2 rounded-lg border border-[var(--border)] p-2">
              <span className="min-w-0">
                <span className="block font-semibold wrap-safe">{a.title}</span>
                <span className="small muted block wrap-safe">
                  {stateOf(a)} · {audienceOf(a)}
                </span>
              </span>
              <span className="flex flex-wrap gap-2">
                <button type="button" className="btn" onClick={() => setPreview(a)}>
                  Preview
                </button>
                {a.status !== 'published' && (
                  <button type="button" className="btn" onClick={() => setEditing(a)}>
                    Edit
                  </button>
                )}
                {canPublish && a.status !== 'published' && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() =>
                      confirm(`Publish “${a.title}”? Shown to: ${audienceOf(a)}.`) &&
                      // Shown from now unless a later start was chosen; a draft's start isn't the time it was written.
                      void act(() => updateAnnouncement(client, a.id, { status: 'published', starts_at: Date.parse(a.starts_at) > Date.now() ? a.starts_at : new Date().toISOString() }), `“${a.title}” is published.`)
                    }
                  >
                    Publish
                  </button>
                )}
                {canPublish && a.status === 'published' && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => confirm(`Take down “${a.title}”? Students stop seeing it.`) && void act(() => updateAnnouncement(client, a.id, { status: 'archived' }), `“${a.title}” was taken down.`)}
                  >
                    Take down
                  </button>
                )}
                {a.status === 'archived' && (
                  <button type="button" className="btn" onClick={() => void act(() => updateAnnouncement(client, a.id, { status: 'draft' }), `“${a.title}” is a draft again.`)}>
                    Back to draft
                  </button>
                )}
                {canPublish && a.status === 'draft' && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => confirm(`Delete the draft “${a.title}”?`) && void act(() => deleteAnnouncement(client, a.id), 'Draft deleted.')}
                  >
                    Delete
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {preview && (
        <Dialog title="As students see it" onClose={() => setPreview(null)}>
          <p className="small muted mb-2">
            {audienceOf(preview)} · {stateOf(preview)}
          </p>
          <AnnouncementCard a={preview} />
        </Dialog>
      )}
      {editing && (
        <AnnouncementForm
          client={client}
          a={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </section>
  );
}

function AnnouncementForm({ client, a, onClose, onSaved }: { client: SupabaseClient; a?: AnnouncementRow; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [title, setTitle] = useState(a?.title ?? '');
  const [body, setBody] = useState(a?.body ?? '');
  const [programmes, setProgrammes] = useState<string[]>(a?.programmes ?? []);
  const [intakes, setIntakes] = useState(a?.intakes?.join(', ') ?? '');
  const [starts, setStarts] = useState(a ? isoToDhakaInput(a.starts_at) : '');
  const [ends, setEnds] = useState(a?.ends_at ? isoToDhakaInput(a.ends_at) : '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    const intakeList = [...new Set(intakes.split(/[\s,]+/).filter(Boolean))];
    if (title.trim().length < 3) return setError('Give it a title of at least 3 characters.');
    if (!body.trim()) return setError('Write the announcement.');
    const bad = intakeList.find((i) => !/^\d\d[123]$/.test(i));
    if (bad) return setError(`"${bad}" is not an intake code. Use codes like 241 (Spring 2024), 242 (Summer), 243 (Fall).`);
    if (starts && ends && ends <= starts) return setError('The end time must be after the start time.');
    if (ends && Date.parse(dhakaInputToIso(ends)) <= Date.now()) return setError('The end time has already passed. Pick a later one, or leave it empty.');
    const draft: AnnouncementDraft = {
      title: title.trim(),
      body: body.trim(),
      programmes: programmes.length ? programmes : null,
      intakes: intakeList.length ? intakeList : null,
      starts_at: starts ? dhakaInputToIso(starts) : new Date().toISOString(),
      ends_at: ends ? dhakaInputToIso(ends) : null,
    };
    if (saving) return;
    setSaving(true);
    try {
      if (a) await updateAnnouncement(client, a.id, draft);
      else await createAnnouncement(client, draft);
      toast(a ? 'Saved.' : 'Draft saved. It isn’t shown to students until it’s published.');
      onSaved();
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      title={a ? 'Edit announcement' : 'New announcement'}
      onClose={onClose}
      guard
      footer={
        <>
          <button type="button" className="btn" onClick={() => setShowPreview((v) => !v)}>
            {showPreview ? 'Hide preview' : 'Preview'}
          </button>
          <button type="submit" form="announcement-form" className="btn btn-primary" disabled={saving}>
            Save draft
          </button>
        </>
      }
    >
      <form id="announcement-form" onSubmit={save} className="flex flex-col gap-3" noValidate>
        <Field label="Title">{(id) => <input id={id} className="input" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <Field label="Message" hint="Plain text. Web addresses (https://…) become links.">
          {(id) => <textarea id={id} className="input min-h-32" maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />}
        </Field>
        <fieldset className="min-w-0">
          <legend className="label">Programmes</legend>
          <p className="small muted mb-1">None chosen means every programme.</p>
          <div className="flex flex-wrap gap-1.5">
            {allDepartments(CATALOG).map((d) => {
              const on = programmes.includes(d.id);
              return (
                <button key={d.id} type="button" aria-pressed={on} className={`btn ${on ? 'btn-primary' : ''}`} onClick={() => setProgrammes(on ? programmes.filter((x) => x !== d.id) : [...programmes, d.id])}>
                  {d.program ?? d.name}
                </button>
              );
            })}
          </div>
        </fieldset>
        <Field label="Intakes (optional)" hint="Codes separated by commas, e.g. 241, 242. Empty means every intake.">
          {(id) => <input id={id} className="input" inputMode="numeric" value={intakes} onChange={(e) => setIntakes(e.target.value)} placeholder="241, 242" />}
        </Field>
        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
          <Field label="Show from (Dhaka time)" hint="Empty: as soon as it’s published.">
            {(id) => <input id={id} type="datetime-local" className="input" value={starts} onChange={(e) => setStarts(e.target.value)} />}
          </Field>
          <Field label="Show until (optional)">{(id) => <input id={id} type="datetime-local" className="input" value={ends} onChange={(e) => setEnds(e.target.value)} />}</Field>
        </div>
        {error && (
          <p role="alert" className="font-semibold text-[var(--danger)]">
            {error}
          </p>
        )}
        {showPreview && <AnnouncementCard a={{ title: title || 'Title', body: body || 'Message' }} />}
      </form>
    </Dialog>
  );
}
