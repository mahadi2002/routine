import type { SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CURRENT_TRIMESTER_CODE } from '../../db/repo';
import { formatDate, formatTime } from '../../engine/dates';
import { intakeName, shiftTrimester } from '../../engine/profile';
import { parseExamRows, parseOfferedRows, type ExamKind } from '../../engine/routines';
import { examRoutines, importOffered, publishExamRoutine, saveExamRoutine, type ExamRoutineRow } from '../../sync/routines';
import { Field, useToast } from '../components';

const EXAM_LABEL: Record<ExamKind, string> = { mid: 'Mid-term', final: 'Final' };

/** Pasted text not saved yet, by calendar and exam: switching Mid-term/Final, calendar or section keeps it. */
const UNSAVED_EXAMS = new Map<string, string>();

function Problems({ errors }: { errors: string[] }) {
  if (!errors.length) return null;
  return (
    <div role="alert" className="rounded-[var(--radius)] bg-[var(--warn-bg)] p-3 text-[var(--warn-text)]">
      <p className="font-semibold">Fix these lines first:</p>
      <ul className="list-disc pl-5">
        {errors.slice(0, 15).map((e) => (
          <li key={e} className="wrap-safe">
            {e}
          </li>
        ))}
      </ul>
      {errors.length > 15 && <p>…and {errors.length - 15} more.</p>}
    </div>
  );
}

/**
 * Staff console › Academic › Exam routine: paste the routine UIU announced (one row per course or section), check it,
 * save a draft, and publish (series admins). Students then add their own exams to their calendar in one tap.
 */
export function ExamRoutinePanel({ client, trimesterId, canPublish }: { client: SupabaseClient; trimesterId: string; canPublish: boolean }) {
  const toast = useToast();
  const [exam, setExam] = useState<ExamKind>('mid');
  const [list, setList] = useState<ExamRoutineRow[] | null>(null);
  const [, redraw] = useState(0);
  const [busy, setBusy] = useState(false);
  const current = list?.find((r) => r.exam === exam);
  const draftKey = `${trimesterId}|${exam}`;
  const saved = current ? current.rows.map((x) => [x.code, x.section || 'All', x.date, x.start, x.end, x.room ?? ''].join(', ')).join('\n') : '';
  const unsaved = UNSAVED_EXAMS.get(draftKey);
  const text = unsaved ?? saved;
  const setText = (t: string) => {
    if (t === saved) UNSAVED_EXAMS.delete(draftKey);
    else UNSAVED_EXAMS.set(draftKey, t);
    redraw((n) => n + 1);
  };
  const parsed = useMemo(() => parseExamRows(text), [text]);
  const published = current?.status === 'published';
  // The database lets only the series admin change a published routine.
  const canSave = !published || canPublish;

  const load = useCallback(() => void examRoutines(client, trimesterId).then(setList, (e: unknown) => toast(e instanceof Error ? e.message : String(e))), [client, trimesterId, toast]);
  useEffect(load, [load]);

  const act = async (fn: () => Promise<unknown>, done: string, ask?: string) => {
    if (busy || (ask && !confirm(ask))) return;
    setBusy(true);
    try {
      await fn();
      UNSAVED_EXAMS.delete(draftKey);
      toast(done);
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="exams-h" className="card pad flex min-w-0 flex-col gap-3">
      <h2 id="exams-h" className="h2">
        Exam routine
      </h2>
      <nav aria-label="Exam" className="flex flex-wrap gap-1.5">
        {(['mid', 'final'] as const).map((k) => (
          <button key={k} type="button" aria-pressed={exam === k} className={`btn ${exam === k ? 'btn-primary' : ''}`} onClick={() => setExam(k)}>
            {EXAM_LABEL[k]}
          </button>
        ))}
      </nav>
      <p className="small muted wrap-safe">
        {current ? (published ? `Published ${formatDate(current.published_at!.slice(0, 10), { year: true })}. Students see it.` : 'Draft: students don’t see it yet.') : 'Nothing entered yet.'}{' '}
        One line per course (or per section): code, section (or All), date, start, end, room. Copy the rows from UIU’s sheet; commas, tabs or | between them.
      </p>
      {unsaved !== undefined && <p className="small font-semibold">Not saved yet.</p>}
      {!canSave && <p className="small muted">Only an admin of this calendar can change a published routine.</p>}
      <Field label={`${EXAM_LABEL[exam]} routine`} hint="For example: CSE 3421, A, 06/12/2026, 9:00 AM, 11:00 AM, 330">
        {(id) => <textarea id={id} className="input min-h-48 font-mono text-sm" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
      <Problems errors={parsed.errors} />
      {parsed.rows.length > 0 && (
        <details>
          <summary className="cursor-pointer font-semibold">
            {parsed.rows.length} {parsed.rows.length === 1 ? 'exam' : 'exams'} read: check them
          </summary>
          <ul className="small mt-2 flex flex-col gap-0.5" aria-label="Exams read">
            {parsed.rows.slice(0, 200).map((r) => (
              <li key={`${r.code}|${r.section}`} className="wrap-safe">
                {r.code} {r.section ? `(${r.section})` : '(all sections)'}: {formatDate(r.date, { weekday: true })}, {formatTime(r.start)}–{formatTime(r.end)}
                {r.room ? ` · ${r.room}` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        {canSave && (
          <button
            type="button"
            className="btn"
            disabled={busy || !!parsed.errors.length || !parsed.rows.length}
            onClick={() =>
              void act(
                () => saveExamRoutine(client, trimesterId, exam, parsed.rows, '', current),
                published ? 'Saved. Students see the change.' : 'Draft saved.',
                published ? `Students already have this ${EXAM_LABEL[exam].toLowerCase()} routine. Change it for everyone now?` : undefined,
              )
            }
          >
            Save
          </button>
        )}
        {canPublish && current && !published && (
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !!parsed.errors.length || !parsed.rows.length}
            onClick={() =>
              void act(
                async () => {
                  await saveExamRoutine(client, trimesterId, exam, parsed.rows, '', current);
                  await publishExamRoutine(client, current.id);
                },
                `${EXAM_LABEL[exam]} routine published. Students can add their exams now.`,
                `Publish the ${EXAM_LABEL[exam].toLowerCase()} routine (${parsed.rows.length} ${parsed.rows.length === 1 ? 'exam' : 'exams'}) to every student on this calendar?`,
              )
            }
          >
            Publish to students
          </button>
        )}
      </div>
    </section>
  );
}

/**
 * Staff console › Academic › Offered sections: paste the department's offered-course list for a trimester. The
 * sections become verified templates, so students see them in the planner and pick them when adding courses.
 */
export function OfferedPanel({ client }: { client: SupabaseClient }) {
  const toast = useToast();
  const codes = [shiftTrimester(CURRENT_TRIMESTER_CODE, 1), CURRENT_TRIMESTER_CODE];
  const [code, setCode] = useState(codes[0]!);
  const [series, setSeries] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const parsed = useMemo(() => parseOfferedRows(text), [text]);
  const trimesterId = `uiu-${code}${series ? `-${series}` : ''}`;

  async function run() {
    if (busy || parsed.errors.length || !parsed.rows.length) return;
    if (!confirm(`Save ${parsed.rows.length} sections for ${intakeName(code)}? Students see them right away.`)) return;
    setBusy(true);
    try {
      const n = await importOffered(client, trimesterId, parsed.rows);
      toast(`${n} sections saved for ${intakeName(code)}. Students see them now.`);
      setText('');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="offered-h" className="card pad flex min-w-0 flex-col gap-3">
      <h2 id="offered-h" className="h2">
        Offered sections
      </h2>
      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
        <Field label="Trimester">
          {(id) => (
            <select id={id} className="input" value={code} onChange={(e) => setCode(e.target.value)}>
              {codes.map((c) => (
                <option key={c} value={c}>
                  {intakeName(c)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Calendar">
          {(id) => (
            <select id={id} className="input" value={series} onChange={(e) => setSeries(e.target.value)}>
              <option value="">Undergraduate</option>
              <option value="graduate">Graduate</option>
              <option value="pharmacy">Pharmacy</option>
            </select>
          )}
        </Field>
      </div>
      <Field label="Sections" hint="One line per section: code, section, title, class times, teacher. For example: CSE 3421, A, Software Engineering, Sat Tue 08:30-09:50 @330, Dr. X. Join two class times with &.">
        {(id) => <textarea id={id} className="input min-h-48 font-mono text-sm" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
      <Problems errors={parsed.errors} />
      {parsed.rows.length > 0 && !parsed.errors.length && <p className="small">{parsed.rows.length} sections read. Saving replaces the same course and section if it was saved before.</p>}
      <button type="button" className="btn btn-primary self-start" disabled={busy || !!parsed.errors.length || !parsed.rows.length} onClick={() => void run()}>
        Save for {intakeName(code)}
      </button>
    </section>
  );
}
