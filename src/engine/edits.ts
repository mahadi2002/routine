import { addDays, diffDays, isISODate } from './dates';
import type { ClassException, ClassOccurrence, Course, CustomEvent, HM, ISODate, Session, Weekday } from './types';

/** Google-Calendar-style edit scopes. */
export type EditScope = 'one' | 'following' | 'all';

export interface ClassPatch {
  /** "one" only: move the class to another date. */
  toDate?: ISODate;
  days?: Weekday[];
  start?: HM;
  end?: HM;
  room?: string;
}

export type IdGen = () => string;
const defaultId: IdGen = () => crypto.randomUUID();

interface EditCtx {
  /** Trimester class start, so an emptied-out session can be dropped. */
  classesStart: ISODate;
  newId?: IdGen;
}

function replaceSession(course: Course, id: string, next: Session[]): Session[] {
  const i = course.sessions.findIndex((s) => s.id === id);
  if (i < 0) throw new Error(`No session ${id}`);
  return [...course.sessions.slice(0, i), ...next, ...course.sessions.slice(i + 1)];
}

function sessionOf(course: Course, occ: ClassOccurrence): Session {
  const s = course.sessions.find((x) => x.id === occ.sessionId);
  if (!s) throw new Error(`No session ${occ.sessionId}`);
  return s;
}

/** Split a session at `date`: the old part ends the day before, the new part starts on `date`. */
function split(course: Course, session: Session, date: ISODate, patch: Partial<Session> | null, ctx: EditCtx): Course {
  const newId = ctx.newId ?? defaultId;
  const before: Session = { ...session, until: addDays(date, -1) };
  const keepBefore = (session.from ?? ctx.classesStart) <= before.until!;
  const after: Session[] = patch ? [{ ...session, ...patch, id: newId(), from: date }] : [];
  const exceptions = course.exceptions.filter(
    (e) => e.kind === 'extra' || e.sessionId !== session.id || e.date < date,
  );
  return {
    ...course,
    sessions: replaceSession(course, session.id, [...(keepBefore ? [before] : []), ...after]),
    exceptions,
  };
}

/** Delete a class with an edit scope. */
export function deleteClass(course: Course, occ: ClassOccurrence, scope: EditScope, ctx: EditCtx): Course {
  const newId = ctx.newId ?? defaultId;
  if (occ.extraId) {
    return { ...course, exceptions: course.exceptions.filter((e) => e.id !== occ.extraId) };
  }
  const session = sessionOf(course, occ);
  if (scope === 'one') {
    const exceptions = course.exceptions.filter(
      (e) => !(e.kind !== 'extra' && e.sessionId === session.id && e.date === occ.baseDate),
    );
    exceptions.push({ id: newId(), kind: 'cancel', sessionId: session.id, date: occ.baseDate });
    return { ...course, exceptions };
  }
  if (scope === 'following') return split(course, session, occ.baseDate, null, ctx);
  return {
    ...course,
    sessions: replaceSession(course, session.id, []),
    exceptions: course.exceptions.filter((e) => e.kind === 'extra' || e.sessionId !== session.id),
  };
}

/** Change a class (date, time, room, days) with an edit scope. */
export function editClass(course: Course, occ: ClassOccurrence, patch: ClassPatch, scope: EditScope, ctx: EditCtx): Course {
  const newId = ctx.newId ?? defaultId;
  if (occ.extraId) {
    return {
      ...course,
      exceptions: course.exceptions.map((e) =>
        e.id === occ.extraId && e.kind === 'extra'
          ? { ...e, date: patch.toDate ?? e.date, start: patch.start ?? e.start, end: patch.end ?? e.end, room: patch.room ?? e.room }
          : e,
      ),
    };
  }
  const session = sessionOf(course, occ);
  if (scope === 'one') {
    const prev = course.exceptions.find(
      (e): e is Extract<ClassException, { kind: 'move' }> =>
        e.kind === 'move' && e.sessionId === session.id && e.date === occ.baseDate,
    );
    const others = course.exceptions.filter(
      (e) => !(e.kind !== 'extra' && e.sessionId === session.id && e.date === occ.baseDate),
    );
    const move: ClassException = {
      id: prev?.id ?? newId(),
      kind: 'move',
      sessionId: session.id,
      date: occ.baseDate,
      toDate: patch.toDate ?? occ.date,
      start: patch.start ?? occ.start,
      end: patch.end ?? occ.end,
      room: patch.room ?? occ.room,
    };
    return { ...course, exceptions: [...others, move] };
  }
  const sessionPatch: Partial<Session> = {};
  if (patch.days) sessionPatch.days = patch.days;
  if (patch.start) sessionPatch.start = patch.start;
  if (patch.end) sessionPatch.end = patch.end;
  if (patch.room !== undefined) sessionPatch.room = patch.room;
  if (scope === 'following') return split(course, session, occ.baseDate, sessionPatch, ctx);
  return { ...course, sessions: replaceSession(course, session.id, [{ ...session, ...sessionPatch }]) };
}

export function addExtraClass(course: Course, date: ISODate, start: HM, end: HM, room?: string, newId: IdGen = defaultId): Course {
  if (!isISODate(date)) throw new Error(`Invalid date: ${date}`);
  return { ...course, exceptions: [...course.exceptions, { id: newId(), kind: 'extra', date, start, end, room }] };
}

// ---------- Repeating custom events ----------

export type EventPatch = Partial<Pick<CustomEvent, 'title' | 'allDay' | 'start' | 'end' | 'courseId' | 'categoryId' | 'location' | 'link' | 'notes'>> & {
  date?: ISODate;
  repeat?: CustomEvent['repeat'];
};

export interface EventEditResult {
  /** Events to write (new or changed). */
  put: CustomEvent[];
  /** Event ids to delete. */
  remove: string[];
}

/**
 * Edit one occurrence (`date`) of a custom event. For a non-repeating event every scope is "all".
 * Returns the records to write and delete.
 */
export function editEvent(
  ev: CustomEvent,
  date: ISODate,
  patch: EventPatch | 'delete',
  scope: EditScope,
  now: string,
  newId: IdGen = defaultId,
): EventEditResult {
  if (!ev.repeat || scope === 'all' || (scope === 'following' && date <= ev.date)) {
    if (patch === 'delete') return { put: [], remove: [ev.id] };
    const next: CustomEvent = { ...ev, ...patch, updatedAt: now };
    // The form shows the day that was opened: moving that day moves the whole series by as many days, and leaving it
    // alone keeps the series' own start (so editing from a later week doesn't drop the earlier ones).
    if (ev.repeat && next.repeat && patch.date) next.date = addDays(ev.date, diffDays(patch.date, date));
    return { put: [next], remove: [] };
  }
  if (scope === 'one') {
    const updated: CustomEvent = { ...ev, exdates: [...(ev.exdates ?? []), date], updatedAt: now };
    if (patch === 'delete') return { put: [updated], remove: [] };
    const single: CustomEvent = { ...ev, ...patch, id: newId(), date: patch.date ?? date, repeat: undefined, exdates: undefined, createdAt: now, updatedAt: now };
    return { put: [updated, single], remove: [] };
  }
  // following
  const before: CustomEvent = { ...ev, repeat: { ...ev.repeat, until: addDays(date, -1) }, updatedAt: now };
  if (patch === 'delete') return { put: [before], remove: [] };
  const after: CustomEvent = {
    ...ev,
    ...patch,
    id: newId(),
    date: patch.date ?? date,
    // Turning repeat off from here on makes this part a single event.
    repeat: 'repeat' in patch ? patch.repeat : ev.repeat,
    exdates: (ev.exdates ?? []).filter((d) => d >= date),
    createdAt: now,
    updatedAt: now,
  };
  return { put: [before, after], remove: [] };
}
