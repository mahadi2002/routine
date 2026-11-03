import { CalendarCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { newId, nowIso, saveAssessment } from '../db/repo';
import { formatDate, formatTime } from '../engine/dates';
import { examsToAdd, myExams, type MyExam } from '../engine/routines';
import { examRoutines, type ExamRoutineRow } from '../sync/routines';
import { getClient, useAccount } from './account';
import { useToast } from './components';
import { useData } from './data';
import { Icon } from './icons';

/**
 * Today › the official exam routine, once staff publish it: this student's exams (their courses and sections) that
 * aren't in their list yet, added in one tap as their own exams, so reminders, the calendar link and Today all follow.
 */
export function ExamRoutineCard() {
  const account = useAccount();
  const data = useData();
  const toast = useToast();
  const ready = account.configured && !!account.user && account.student && account.keyState === 'ready';
  const trimesterId = data.calendar.trimesterId;
  const [routines, setRoutines] = useState<ExamRoutineRow[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!ready) return;
    let live = true;
    void getClient()
      .then((c) => examRoutines(c, trimesterId))
      .then((r) => live && setRoutines(r.filter((x) => x.status === 'published')))
      // Offline: shown on the next visit.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [ready, trimesterId]);

  const mine: MyExam[] = useMemo(() => routines.flatMap((r) => myExams(r.rows, r.exam, data.courses)), [routines, data.courses]);
  const toAdd = useMemo(() => examsToAdd(mine, data.assessments, newId, nowIso()), [mine, data.assessments]);
  if (!ready || !toAdd.length) return null;
  const byId = new Map(mine.map((m) => [`${m.course.id}|${m.exam}|${m.date}`, m]));

  const add = async () => {
    if (busy) return;
    setBusy(true);
    try {
      for (const a of toAdd) await saveAssessment(data.db, a);
      toast(`${toAdd.length} ${toAdd.length === 1 ? 'exam' : 'exams'} added. Reminders follow your settings.`);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="exam-routine-h" className="card pad flex min-w-0 flex-col gap-2">
      <h2 id="exam-routine-h" className="h2">
        <Icon icon={CalendarCheck} className="mr-1 inline align-[-3px]" /> The exam routine is out
      </h2>
      <ul className="flex flex-col gap-1">
        {toAdd.map((a) => {
          const m = byId.get(`${a.courseId}|${a.type}|${a.date}`)!;
          return (
            <li key={a.id} className="wrap-safe">
              <span className="font-semibold">{m.course.code}</span> {m.exam === 'mid' ? 'mid-term' : 'final'}: {formatDate(m.date, { weekday: true })}, {formatTime(m.start)}–{formatTime(m.end)}
              {m.room ? ` · Room ${m.room}` : ''}
            </li>
          );
        })}
      </ul>
      <button type="button" className="btn btn-primary self-start" disabled={busy} onClick={() => void add()}>
        Add {toAdd.length === 1 ? 'it' : `all ${toAdd.length}`} to my exams
      </button>
      <p className="small muted">From the routine রুটিন staff entered from UIU’s announcement. Check your section on UIU’s notice if anything looks off.</p>
    </section>
  );
}
