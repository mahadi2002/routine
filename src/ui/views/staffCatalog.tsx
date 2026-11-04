import type { SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { loadProgrammeCourses } from '../../db/courses';
import { CATALOG } from '../../db/repo';
import { allDepartments, findDepartment, type Catalog, type CatalogCourse, type Department, type ProgrammeCourses } from '../../engine/catalog';
import { catalogChanges, catalogProblems, courseChanges, courseFileProblems, type Change } from '../../engine/catalogEdit';
import {
  createCatalogDraft,
  deleteCatalogDraft,
  listCatalogVersions,
  publishedCourseFiles,
  saveCourseFile,
  updateCatalogDraft,
  versionCourseFiles,
  type CatalogRow,
} from '../../sync/staffAdmin';
import { useAccount } from '../account';
import { Dialog, Field, useToast } from '../components';

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short' });
const clone = <T,>(x: T): T => structuredClone(x);

/**
 * Staff console › Academic › Programmes and courses. The catalog (programmes, curriculum batches, credits) and each
 * programme's course lists, edited as a draft, checked, previewed as a list of changes, then published; students get
 * the published version the next time they open the app. Catalog reps draft; catalog admins publish.
 */
export function CatalogPanel({ client }: { client: SupabaseClient }) {
  const account = useAccount();
  const toast = useToast();
  const canPublish = account.can('area', 'catalog', 'admin');
  const [rows, setRows] = useState<CatalogRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<CatalogRow | null>(null);

  const load = useCallback(() => void listCatalogVersions(client).then(setRows, (e: unknown) => setError(e instanceof Error ? e.message : String(e))), [client]);
  useEffect(load, [load]);

  const published = rows?.filter((r) => r.status === 'published').sort((a, b) => (b.version ?? 0) - (a.version ?? 0))[0];
  const drafts = rows?.filter((r) => r.status === 'draft') ?? [];
  // What students have now: the newest published catalog, else the copy bundled with the app.
  const live: Catalog = published?.content ?? CATALOG;

  async function startDraft() {
    try {
      const row = await createCatalogDraft(client, clone(live), published?.version ?? null, '');
      load();
      setOpen(row);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  }

  if (open)
    return (
      <DraftEditor
        client={client}
        row={open}
        live={live}
        canPublish={canPublish}
        onClose={() => {
          setOpen(null);
          load();
        }}
      />
    );

  return (
    <section aria-labelledby="catalog-h" className="card pad flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="catalog-h" className="h2">
          Programmes and courses
        </h2>
        <button type="button" className="btn btn-primary" onClick={() => void startDraft()}>
          Start a draft
        </button>
      </div>
      <p className="small muted">
        {published ? `Students have version ${published.version}, published ${when(published.published_at ?? published.updated_at)}.` : 'Students have the copy built into the app; nothing has been published here yet.'}{' '}
        {canPublish ? 'You can publish drafts.' : 'A catalog admin publishes drafts.'}
      </p>
      {error && (
        <p role="alert" className="text-[var(--danger)]">
          {error}
        </p>
      )}
      {!rows ? (
        <p className="muted">Loading…</p>
      ) : drafts.length === 0 ? (
        <p className="muted">No drafts.</p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Drafts">
          {drafts.map((d) => (
            <li key={d.id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] p-2">
              <span className="min-w-0 flex-1 basis-56 wrap-safe">
                <span className="block font-semibold">Draft{d.based_on ? ` based on version ${d.based_on}` : ''}</span>
                <span className="small muted">
                  Last saved {when(d.updated_at)}
                  {d.note ? ` · ${d.note}` : ''}
                </span>
              </span>
              <span className="flex gap-2">
                <button type="button" className="btn" onClick={() => setOpen(d)}>
                  Open
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() =>
                    confirm('Delete this draft? Its changes are lost.') &&
                    void deleteCatalogDraft(client, d.id).then(
                      () => {
                        toast('Draft deleted.');
                        load();
                      },
                      (e: unknown) => toast(e instanceof Error ? e.message : String(e)),
                    )
                  }
                >
                  Delete
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {rows && rows.some((r) => r.status === 'published') && (
        <details>
          <summary className="cursor-pointer font-semibold">Published versions</summary>
          <ol className="small mt-2 flex flex-col gap-1">
            {rows
              .filter((r) => r.status === 'published')
              .map((r) => (
                <li key={r.id}>
                  Version {r.version} · {when(r.published_at ?? r.updated_at)}
                  {r.note ? ` · ${r.note}` : ''}
                </li>
              ))}
          </ol>
        </details>
      )}
    </section>
  );
}

function DraftEditor({ client, row, live, canPublish, onClose }: { client: SupabaseClient; row: CatalogRow; live: Catalog; canPublish: boolean; onClose: () => void }) {
  const toast = useToast();
  const [content, setContent] = useState<Catalog>(() => clone(row.content));
  const [note, setNote] = useState(row.note ?? '');
  // Course lists edited in this draft; programmes not edited keep their published (or built-in) lists.
  const [files, setFiles] = useState<Map<string, ProgrammeCourses>>(new Map());
  const [loaded, setLoaded] = useState(false);
  const [deptId, setDeptId] = useState(allDepartments(row.content)[0]?.id ?? '');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState<{ changes: Change[] } | null>(null);

  useEffect(() => {
    void versionCourseFiles(client, row.id).then(
      (f) => {
        setFiles(new Map(f.map((x) => [x.programme, x])));
        setLoaded(true);
      },
      (e: unknown) => toast(e instanceof Error ? e.message : String(e)),
    );
  }, [client, row.id, toast]);

  const problems = useMemo(
    () => [...catalogProblems(content), ...[...files.values()].flatMap((f) => courseFileProblems(f, findDepartment(content, f.programme)))],
    [content, files],
  );
  const dept = findDepartment(content, deptId);

  const setDept = (next: Department) => {
    setContent((c) => ({ ...c, schools: c.schools.map((s) => ({ ...s, departments: s.departments.map((d) => (d.id === next.id ? next : d)) })) }));
    setDirty(true);
  };
  const setFile = (f: ProgrammeCourses) => {
    setFiles((m) => new Map(m).set(f.programme, f));
    setDirty(true);
  };

  async function save(): Promise<boolean> {
    if (saving) return false;
    setSaving(true);
    try {
      await updateCatalogDraft(client, row.id, { content, note });
      for (const f of files.values()) await saveCourseFile(client, row.id, f);
      setDirty(false);
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function preview() {
    if (problems.length) return toast('Fix the problems listed first.');
    // Compare each edited course list with what students have now.
    const current = await publishedCourseFiles(client).catch(() => new Map<string, { file: ProgrammeCourses }>());
    const changes = catalogChanges(live, content);
    for (const f of files.values()) {
      const before = current.get(f.programme)?.file ?? (await loadProgrammeCourses(f.programme));
      changes.push(...courseChanges(before, f));
    }
    setPublishing({ changes });
  }

  async function publish() {
    if (!(await save())) return;
    try {
      const r = await updateCatalogDraft(client, row.id, { status: 'published' });
      toast(`Version ${r.version} is published. Students get it the next time they open রুটিন.`);
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <section aria-labelledby="draft-h" className="card pad flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="draft-h" className="h2">
          Catalog draft{row.based_on ? ` (from version ${row.based_on})` : ''}
        </h2>
        <span className="flex flex-wrap gap-2">
          <button type="button" className="btn" onClick={() => (!dirty || confirm('Leave without saving your changes?')) && onClose()}>
            Back
          </button>
          <button type="button" className="btn" disabled={saving || !loaded} onClick={() => void save().then((ok) => ok && toast('Draft saved.'))}>
            Save draft
          </button>
          {canPublish && (
            <button type="button" className="btn btn-primary" disabled={saving || !loaded} onClick={() => void preview()}>
              Review and publish
            </button>
          )}
        </span>
      </div>
      <Field label="Note for the team (optional)" hint="What this draft changes, e.g. “Fall 2026 BBA credits”.">
        {(id) => (
          <input
            id={id}
            className="input"
            maxLength={500}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              setDirty(true);
            }}
          />
        )}
      </Field>
      {problems.length > 0 && (
        <div role="alert" className="rounded-[var(--radius)] bg-[var(--warn-bg)] p-3 text-[var(--warn-text)]">
          <p className="font-semibold">Fix these before publishing:</p>
          <ul className="list-disc pl-5">
            {problems.slice(0, 12).map((p) => (
              <li key={p} className="wrap-safe">
                {p}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Field label="Programme">
        {(id) => (
          <select id={id} className="input" value={deptId} onChange={(e) => setDeptId(e.target.value)}>
            {allDepartments(content).map((d) => (
              <option key={d.id} value={d.id}>
                {d.program ? `${d.program}: ` : ''}
                {d.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      {dept && <ProgrammeForm key={dept.id} dept={dept} onChange={setDept} />}
      {dept && loaded && <CourseLists key={`c-${dept.id}`} dept={dept} file={files.get(dept.id)} onChange={setFile} />}
      {publishing && (
        <Dialog
          title="Publish this catalog?"
          onClose={() => setPublishing(null)}
          footer={
            <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void publish()}>
              Publish to students
            </button>
          }
        >
          {publishing.changes.length === 0 ? (
            <p>This draft makes no changes to what students have now.</p>
          ) : (
            <>
              <p className="mb-2">What students will see change ({publishing.changes.length}):</p>
              <ul className="flex flex-col gap-1" data-testid="catalog-changes">
                {publishing.changes.map((c, i) => (
                  <li key={i} className="wrap-safe">
                    <span className="font-semibold">{c.kind === 'added' ? 'Added' : c.kind === 'removed' ? 'Removed' : 'Changed'}:</span> {c.what}
                    {c.detail ? ` (${c.detail})` : ''}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Dialog>
      )}
    </section>
  );
}

// Anything that isn't a number (letters typed into a credits field) counts as empty, never NaN.
const num = (v: string): number | undefined => (v.trim() === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));

function ProgrammeForm({ dept, onChange }: { dept: Department; onChange: (d: Department) => void }) {
  const set = (patch: Partial<Department>) => onChange({ ...dept, ...patch });
  const [newBatch, setNewBatch] = useState('');
  const [batchError, setBatchError] = useState<string | null>(null);
  return (
    <fieldset className="flex min-w-0 flex-col gap-3 rounded-lg border border-[var(--border)] p-3">
      <legend className="label px-1">Programme details</legend>
      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
        <Field label="Name">{(id) => <input id={id} className="input" value={dept.name} onChange={(e) => set({ name: e.target.value })} />}</Field>
        <Field label="Degree (short name)">{(id) => <input id={id} className="input" value={dept.program ?? ''} onChange={(e) => set({ program: e.target.value || undefined })} />}</Field>
        <Field label="Degree credits">
          {(id) => <input id={id} className="input" inputMode="decimal" value={dept.degreeCredits ?? ''} onChange={(e) => set({ degreeCredits: num(e.target.value) })} />}
        </Field>
        <Field label="Minimum CGPA">{(id) => <input id={id} className="input" inputMode="decimal" value={dept.minCgpa ?? ''} onChange={(e) => set({ minCgpa: num(e.target.value) })} />}</Field>
      </div>
      <p className="label">Curriculum batches (current first)</p>
      <ul className="flex flex-col gap-2">
        {dept.curricula.map((c, i) => (
          <li key={c.id} className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
            <Field label={`Batch ${i + 1} name`}>
              {(id) => <input id={id} className="input" value={c.name} onChange={(e) => set({ curricula: dept.curricula.map((x) => (x.id === c.id ? { ...x, name: e.target.value } : x)) })} />}
            </Field>
            <Field label={`Batch ${i + 1} credits`}>
              {(id) => (
                <input
                  id={id}
                  className="input"
                  inputMode="decimal"
                  value={c.degreeCredits ?? ''}
                  onChange={(e) => set({ curricula: dept.curricula.map((x) => (x.id === c.id ? { ...x, degreeCredits: num(e.target.value) } : x)) })}
                />
              )}
            </Field>
            <button
              type="button"
              className="btn btn-danger"
              aria-label={`Remove batch ${c.name}`}
              disabled={dept.curricula.length === 1}
              onClick={() => confirm(`Remove the batch “${c.name}”? Students on it keep their courses but lose its course list.`) && set({ curricula: dept.curricula.filter((x) => x.id !== c.id) })}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <div className="flex min-w-0 flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-56">
          <Field label="New batch" hint="Added as the current batch, e.g. “Spring 2027 onwards”.">
            {(id) => (
              <input
                id={id}
                className="input"
                value={newBatch}
                aria-invalid={!!batchError}
                onChange={(e) => {
                  setNewBatch(e.target.value);
                  setBatchError(null);
                }}
              />
            )}
          </Field>
        </div>
        <button
          type="button"
          className="btn"
          onClick={() => {
            const name = newBatch.trim();
            const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
            if (id.length < 2) return setBatchError('Give the batch a name, e.g. “Spring 2027 onwards”.');
            if (dept.curricula.some((c) => c.id === id)) return setBatchError('This programme already has that batch.');
            set({ curricula: [{ id, name }, ...dept.curricula] });
            setNewBatch('');
          }}
        >
          Add batch
        </button>
      </div>
      {batchError && (
        <p role="alert" className="small font-semibold text-[var(--danger)]">
          {batchError}
        </p>
      )}
    </fieldset>
  );
}

function CourseLists({ dept, file, onChange }: { dept: Department; file: ProgrammeCourses | undefined; onChange: (f: ProgrammeCourses) => void }) {
  const [base, setBase] = useState<ProgrammeCourses | undefined>(file);
  const [batch, setBatch] = useState(dept.curricula[0]?.id ?? '');
  const [editing, setEditing] = useState<{ course?: CatalogCourse } | null>(null);
  useEffect(() => {
    if (!file) void loadProgrammeCourses(dept.id).then((f) => setBase(f ?? { programme: dept.id, curricula: [] }));
  }, [dept.id, file]);
  const current = file ?? base;
  if (!current) return <p className="muted">Loading course lists…</p>;
  const cur = current.curricula.find((c) => c.id === batch);
  const courses = cur?.courses ?? [];

  const write = (next: CatalogCourse[]) => {
    const meta = dept.curricula.find((c) => c.id === batch)!;
    const curricula = cur ? current.curricula.map((c) => (c.id === batch ? { ...c, courses: next } : c)) : [...current.curricula, { id: meta.id, name: meta.name, courses: next }];
    onChange({ programme: dept.id, curricula });
  };

  return (
    <fieldset className="flex min-w-0 flex-col gap-3 rounded-lg border border-[var(--border)] p-3">
      <legend className="label px-1">Course list</legend>
      <Field label="Batch">
        {(id) => (
          <select id={id} className="input" value={batch} onChange={(e) => setBatch(e.target.value)}>
            {dept.curricula.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <p className="small muted">
        {courses.length} {courses.length === 1 ? 'course' : 'courses'}, {courses.reduce((n, c) => n + (c.credits ?? 0), 0)} credits listed.
      </p>
      <ul className="flex flex-col gap-1" aria-label="Courses">
        {courses.map((c) => (
          <li key={c.code} className="flex min-w-0 flex-wrap items-center gap-2 border-b border-[var(--border)] py-1">
            <span className="min-w-0 flex-1 basis-56 wrap-safe">
              <span className="font-semibold">{c.code}</span> {c.title}
              <span className="small muted">
                {' '}
                · {c.credits ?? '?'} cr · {c.kind}
                {c.prerequisites ? ` · needs ${c.prerequisites}` : ''}
              </span>
            </span>
            <span className="flex gap-2">
              <button type="button" className="btn" aria-label={`Edit ${c.code}`} onClick={() => setEditing({ course: c })}>
                Edit
              </button>
              <button type="button" className="btn btn-danger" aria-label={`Remove ${c.code}`} onClick={() => write(courses.filter((x) => x !== c))}>
                Remove
              </button>
            </span>
          </li>
        ))}
      </ul>
      <button type="button" className="btn self-start" onClick={() => setEditing({})}>
        Add a course
      </button>
      {editing && (
        <CourseForm
          course={editing.course}
          onClose={() => setEditing(null)}
          onSave={(c) => {
            write(editing.course ? courses.map((x) => (x === editing.course ? c : x)) : [...courses, c]);
            setEditing(null);
          }}
        />
      )}
    </fieldset>
  );
}

function CourseForm({ course, onSave, onClose }: { course?: CatalogCourse; onSave: (c: CatalogCourse) => void; onClose: () => void }) {
  const [c, setC] = useState<CatalogCourse>(course ?? { code: '', title: '', kind: 'theory', credits: 3 });
  const [error, setError] = useState<string | null>(null);
  const set = (p: Partial<CatalogCourse>) => setC((x) => ({ ...x, ...p }));
  function submit(e: FormEvent) {
    e.preventDefault();
    const code = c.code.trim().toUpperCase().replace(/^([A-Z]+)\s*(\d)/, '$1 $2');
    if (!/^[A-Z]{2,6} \d{3,4}[A-Z]?$/.test(code)) return setError('Use a course code like CSE 1110.');
    if (!c.title.trim()) return setError('Give the course a title.');
    if (c.credits !== undefined && !(c.credits >= 0 && c.credits <= 12)) return setError('Credits must be from 0 to 12.');
    onSave({
      ...c,
      code,
      title: c.title.trim(),
      category: c.category?.trim() || undefined,
      prerequisites: c.prerequisites?.trim() || undefined,
    });
  }
  return (
    <Dialog
      title={course ? `Edit ${course.code}` : 'Add a course'}
      onClose={onClose}
      guard
      footer={
        <button type="submit" form="catalog-course-form" className="btn btn-primary">
          Done
        </button>
      }
    >
      <form id="catalog-course-form" onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
          <Field label="Code">{(id) => <input id={id} className="input" value={c.code} onChange={(e) => set({ code: e.target.value })} placeholder="CSE 1110" />}</Field>
          <Field label="Credits">{(id) => <input id={id} className="input" inputMode="decimal" value={c.credits ?? ''} onChange={(e) => set({ credits: num(e.target.value) })} />}</Field>
        </div>
        <Field label="Title">{(id) => <input id={id} className="input" value={c.title} onChange={(e) => set({ title: e.target.value })} />}</Field>
        <Field label="Kind">
          {(id) => (
            <select id={id} className="input" value={c.kind} onChange={(e) => set({ kind: e.target.value as CatalogCourse['kind'] })}>
              <option value="theory">Theory</option>
              <option value="lab">Lab</option>
            </select>
          )}
        </Field>
        <Field label="Requirement group (optional)">{(id) => <input id={id} className="input" value={c.category ?? ''} onChange={(e) => set({ category: e.target.value })} />}</Field>
        <Field label="Prerequisites (optional)" hint="As printed in the curriculum, e.g. CSE 2215, CSE 2216.">
          {(id) => <input id={id} className="input" value={c.prerequisites ?? ''} onChange={(e) => set({ prerequisites: e.target.value })} />}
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
