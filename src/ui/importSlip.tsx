import { FileUp, Lock } from 'lucide-react';
import { Icon } from './icons';
import { useEffect, useRef, useState } from 'react';
import { newId, nowIso, ownersOf, saveCourse } from '../db/repo';
import { nextFreeColor } from '../engine/colors';
import { hmToMinutes, isHM, WEEK, WEEKDAY_SHORT } from '../engine/dates';
import { suggestTheoryLink } from '../engine/linking';
import { normalizeCode } from '../engine/schedule';
import type { Course, CourseKind, Weekday } from '../engine/types';
import { readSlip, type DetectedCourse } from '../import/slip';
import { findTemplate, type SectionTemplate } from '../sync/templates';
import { accountsConfigured, getClient } from './account';
import { Dialog, useToast } from './components';
import { useData } from './data';
import { TemplateBadge } from './templates';

interface Row extends DetectedCourse {
  key: string;
  include: boolean;
  template?: SectionTemplate | null;
  useTemplate: boolean;
  duplicate: boolean;
}

/**
 * "Import from registration slip": reads the PDF on this device, shows an editable preview,
 * links rows to section templates, and adds the chosen courses. Manual entry stays available.
 */
export function ImportSlipDialog({ onClose }: { onClose: () => void }) {
  const data = useData();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<'pick' | 'reading' | 'preview'>('pick');
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);

  const existing = new Set(data.courses.map((c) => `${normalizeCode(c.code)}|${c.section.toUpperCase()}`));
  const patch = (key: string, p: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...p } : r)));

  async function read(file: File) {
    setError(null);
    setState('reading');
    try {
      const { readPdfText } = await import('../import/pdf');
      const found = readSlip(await readPdfText(file));
      if (!found.length) {
        setError('No courses were found in this PDF. You can add them by hand instead.');
        setState('pick');
        return;
      }
      setRows(
        found.map((d) => {
          const duplicate = existing.has(`${normalizeCode(d.code)}|${d.section.toUpperCase()}`);
          return { ...d, key: newId(), include: !duplicate, useTemplate: false, duplicate };
        }),
      );
      setState('preview');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read that PDF.');
      setState('pick');
    }
  }

  // Look up section templates for the detected rows (needs a connection; optional).
  useEffect(() => {
    if (state !== 'preview' || !accountsConfigured || !navigator.onLine) return;
    let live = true;
    void getClient().then((c) =>
      Promise.all(
        rows
          .filter((r) => r.template === undefined && r.section)
          .map(async (r) => {
            const t = await findTemplate(c, data.calendar.trimesterId, r.code, r.section).catch(() => null);
            if (live) patch(r.key, { template: t, useTemplate: !!t && (t.verified || r.missing.includes('time') || r.missing.includes('days')) });
          }),
      ),
    );
    return () => {
      live = false;
    };
    // Runs once when a preview first appears; later edits clear `template` per row.
  }, [state]);

  const chosen = rows.filter((r) => r.include);
  const invalid = chosen.filter((r) => !r.code.trim() || (!r.useTemplate && r.start && r.end && (!isHM(r.start) || !isHM(r.end) || hmToMinutes(r.start) >= hmToMinutes(r.end))));

  async function add() {
    const now = nowIso();
    const owners = ownersOf(data.courses, data.types, data.categories);
    const made: Course[] = [];
    for (const r of chosen) {
      const color = nextFreeColor([...owners, ...made.map((c) => ({ kind: 'course' as const, id: c.id, label: c.code, color: c.color }))]);
      const t = r.useTemplate ? r.template : null;
      const sessions = t
        ? t.sessions.map((s) => ({ id: newId(), days: s.days, start: s.start, end: s.end, room: s.room }))
        : r.days.length && r.start && r.end
          ? [{ id: newId(), days: r.days, start: r.start, end: r.end, room: r.room }, ...r.more.map((m) => ({ id: newId(), ...m }))]
          : [];
      made.push({
        id: newId(),
        trimesterId: data.calendar.trimesterId,
        code: r.code.trim().toUpperCase(),
        title: (t?.title ?? r.title).trim() || r.code,
        section: r.section.trim().toUpperCase(),
        teacher: t?.teacher ?? '',
        kind: t?.kind ?? r.kind,
        color,
        attendanceMin: 80,
        sessions,
        exceptions: [],
        templateId: t?.id,
        createdAt: now,
        updatedAt: now,
      });
    }
    // Labs are linked to their theory course automatically when the match is clear.
    for (const c of made) {
      if (c.kind !== 'lab') continue;
      const theory = suggestTheoryLink(c, [...data.courses, ...made]);
      if (theory) c.linkedCourseId = theory.id;
    }
    for (const c of made) await saveCourse(data.db, c);
    const noTimes = made.filter((c) => !c.sessions.length).length;
    toast(`Added ${made.length} course${made.length === 1 ? '' : 's'}${noTimes ? `. ${noTimes} need class times: open them to add.` : ''}`);
    onClose();
  }

  return (
    <Dialog
      title="Import from registration slip"
      onClose={onClose}
      footer={
        state === 'preview' ? (
          <>
            <button type="button" className="btn" onClick={() => setState('pick')}>
              Choose another file
            </button>
            <button type="button" className="btn btn-primary" disabled={!chosen.length || invalid.length > 0} onClick={() => void add()}>
              Add {chosen.length} course{chosen.length === 1 ? '' : 's'}
            </button>
          </>
        ) : undefined
      }
    >
      <p className="small rounded-[var(--radius)] bg-[var(--surface-2)] p-2">
        <Icon icon={Lock} size={16} className="mr-1 inline align-[-3px]" />
        The PDF is read on this device and never uploaded. Names, student IDs, phone numbers and emails are removed before anything is read, and nothing from the
        file is stored except the courses you choose.
      </p>
      {state !== 'preview' && (
        <>
          <button type="button" className="btn btn-primary self-start" disabled={state === 'reading'} onClick={() => fileRef.current?.click()}>
            {state === 'reading' ? (
              'Reading…'
            ) : (
              <>
                <Icon icon={FileUp} /> Choose registration slip (PDF)
              </>
            )}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            tabIndex={-1}
            aria-label="Registration slip PDF"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void read(f);
            }}
          />
          <p className="small muted">Check every row before adding. Anything that was missed can be fixed here or added later.</p>
        </>
      )}
      {error && (
        <p role="alert" className="font-semibold text-[var(--danger)]">
          {error}
        </p>
      )}
      {state === 'preview' && (
        <ul className="flex flex-col gap-3" aria-label="Courses found">
          {rows.map((r) => (
            <li key={r.key} className={`card flex min-w-0 flex-col gap-2 p-3 ${r.include ? '' : 'opacity-60'}`}>
              <label className="flex min-h-[var(--tap)] items-center gap-2 font-semibold">
                <input type="checkbox" className="h-5 w-5" checked={r.include} onChange={(e) => patch(r.key, { include: e.target.checked })} />
                <span className="wrap-safe">
                  {r.code || 'Course'}
                  {r.section ? ` · Sec ${r.section}` : ''}
                </span>
              </label>
              {r.duplicate && <p className="small muted">Already in your courses.</p>}
              <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,8rem),1fr))]">
                <label className="min-w-0">
                  <span className="label">Code</span>
                  <input className="input" value={r.code} onChange={(e) => patch(r.key, { code: e.target.value })} />
                </label>
                <label className="min-w-0">
                  <span className="label">Section{r.missing.includes('section') && !r.section ? ' (check)' : ''}</span>
                  <input className="input" value={r.section} onChange={(e) => patch(r.key, { section: e.target.value, template: undefined })} />
                </label>
                <label className="min-w-0">
                  <span className="label">Type</span>
                  <select className="input" value={r.kind} onChange={(e) => patch(r.key, { kind: e.target.value as CourseKind })}>
                    <option value="theory">Theory</option>
                    <option value="lab">Lab</option>
                  </select>
                </label>
              </div>
              <label className="min-w-0">
                <span className="label">Title{r.missing.includes('title') && !r.title ? ' (check)' : ''}</span>
                <input className="input" value={r.title} onChange={(e) => patch(r.key, { title: e.target.value })} />
              </label>
              {r.template && (
                <div className="flex flex-col gap-1 rounded-[var(--radius)] bg-[var(--accent-soft)] p-2">
                  <label className="flex min-h-[var(--tap)] items-center gap-2">
                    <input type="checkbox" className="h-5 w-5" checked={r.useTemplate} onChange={(e) => patch(r.key, { useTemplate: e.target.checked })} />
                    <span>Use the section template's class times</span>
                  </label>
                  <TemplateBadge t={r.template} />
                </div>
              )}
              {!r.useTemplate && (
                <fieldset className="min-w-0">
                  <legend className="label">
                    Class days and time{(r.missing.includes('days') || r.missing.includes('time')) && !(r.days.length && r.start) ? ' (not found: add here or later)' : ''}
                  </legend>
                  <div className="mb-2 grid grid-cols-7 gap-1">
                    {WEEK.map((d) => {
                      const on = r.days.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          aria-pressed={on}
                          aria-label={`${WEEKDAY_SHORT[d]} for ${r.code}`}
                          className={`btn min-w-0 px-0 ${on ? 'btn-primary' : ''}`}
                          onClick={() => patch(r.key, { days: on ? r.days.filter((x) => x !== d) : WEEK.filter((w) => w === d || r.days.includes(w as Weekday)) })}
                        >
                          {WEEKDAY_SHORT[d]}
                        </button>
                      );
                    })}
                  </div>
                  <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,7rem),1fr))]">
                    <label className="min-w-0">
                      <span className="label">Starts</span>
                      <input type="time" className="input" value={r.start ?? ''} onChange={(e) => patch(r.key, { start: e.target.value || undefined })} />
                    </label>
                    <label className="min-w-0">
                      <span className="label">Ends</span>
                      <input type="time" className="input" value={r.end ?? ''} onChange={(e) => patch(r.key, { end: e.target.value || undefined })} />
                    </label>
                    <label className="min-w-0">
                      <span className="label">Room</span>
                      <input className="input" value={r.room ?? ''} onChange={(e) => patch(r.key, { room: e.target.value || undefined })} />
                    </label>
                  </div>
                  {r.more.length > 0 && (
                    <p className="small muted mt-2 wrap-safe">
                      Also meets: {r.more.map((m) => `${m.days.map((d) => WEEKDAY_SHORT[d]).join(' + ')} ${m.start}–${m.end}${m.room ? ` · ${m.room}` : ''}`).join('; ')}. You can edit it after adding.
                    </p>
                  )}
                </fieldset>
              )}
            </li>
          ))}
        </ul>
      )}
      {invalid.length > 0 && (
        <p role="alert" className="font-semibold text-[var(--danger)]">
          Fix the highlighted rows: every course needs a code, and end times must be after start times.
        </p>
      )}
    </Dialog>
  );
}
