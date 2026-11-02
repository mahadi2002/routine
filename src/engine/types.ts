/** Local calendar date in Asia/Dhaka, `YYYY-MM-DD`. Never a `Date` object. */
export type ISODate = string;
/** Local wall-clock time in Asia/Dhaka, `HH:mm`. */
export type HM = string;

export type Weekday = 'SAT' | 'SUN' | 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI';

// ---------- Official calendar ----------

export type RemovalRuleType = 'HOLIDAY' | 'BREAK' | 'SUSPENSION' | 'EXAM_WINDOW';

/** Removes every class on the dates from `start` to `end` (inclusive). */
export interface RemovalRule {
  id: string;
  type: RemovalRuleType;
  title: string;
  start: ISODate;
  end?: ISODate;
  /** Moon-dependent holidays. */
  tentative?: boolean;
  /** Which exam an EXAM_WINDOW is for. */
  exam?: 'MID' | 'FINAL';
  note?: string;
}

/** Copies the whole schedule of `weekday` to `date`. */
export interface MakeupRule {
  id: string;
  type: 'MAKEUP_DAY';
  title?: string;
  date: ISODate;
  weekday: Weekday;
  note?: string;
}

/** Moves one course's class (matched by code, and section if given) from one date to another. */
export interface MoveCourseRule {
  id: string;
  type: 'MOVE_COURSE';
  title?: string;
  courseCode: string;
  section?: string;
  from: ISODate;
  to: ISODate;
  start?: HM;
  end?: HM;
  room?: string;
  note?: string;
}

export type CalendarRule = RemovalRule | MakeupRule | MoveCourseRule;

export type OfficialEventKind = 'ACADEMIC' | 'PAYMENT' | 'HOLIDAY' | 'EXAM';

/** Dated notices from the official calendar that are not class rules (deadlines, payments). */
export interface OfficialEvent {
  id: string;
  kind: OfficialEventKind;
  title: string;
  start: ISODate;
  end?: ISODate;
  note?: string;
  tentative?: boolean;
}

export interface Institution {
  id: string;
  name: string;
  shortName: string;
}

export interface Trimester {
  id: string;
  institutionId: string;
  code: string;
  name: string;
}

export interface CalendarVersion {
  id: string;
  trimesterId: string;
  version: number;
  publishedAt: ISODate;
  source?: string;
  classesStart: ISODate;
  classesEnd: ISODate;
  rules: CalendarRule[];
  events: OfficialEvent[];
}

/** The shape of `data/calendars/*.json`. */
export interface CalendarFile {
  institution: Institution;
  trimester: Trimester;
  version: CalendarVersion;
}

// ---------- Courses ----------

export type CourseKind = 'theory' | 'lab';

/** A weekly repeating class slot. `from`/`until` narrow it inside the trimester (used by "this and following" edits). */
export interface Session {
  id: string;
  days: Weekday[];
  start: HM;
  end: HM;
  room?: string;
  from?: ISODate;
  until?: ISODate;
}

/** Personal changes. `date` is the class date after official rules, before personal changes. */
export type ClassException =
  | { id: string; kind: 'cancel'; sessionId: string; date: ISODate }
  | {
      id: string;
      kind: 'move';
      sessionId: string;
      date: ISODate;
      toDate: ISODate;
      start?: HM;
      end?: HM;
      room?: string;
    }
  | { id: string; kind: 'extra'; date: ISODate; start: HM; end: HM; room?: string };

export interface Course {
  id: string;
  trimesterId: string;
  code: string;
  title: string;
  section: string;
  teacher: string;
  kind: CourseKind;
  /** For a lab: the theory course it belongs to. */
  linkedCourseId?: string;
  color: string;
  /** Minimum attendance %, e.g. 80. */
  attendanceMin: number;
  sessions: Session[];
  /** The course meets by arrangement (e.g. FYDP, thesis): no sessions, and that is intended. */
  noFixedSlot?: boolean;
  exceptions: ClassException[];
  link?: string;
  hidden?: boolean;
  /** Section template this course was adopted from or published as. */
  templateId?: string;
  /** The student's marking rules and marks for the course (see `marks.ts`; read through `normalizeMarks`). */
  marks?: import('./marks').CourseMarks;
  createdAt: string;
  updatedAt: string;
}

export interface ClassOccurrence {
  /** `${courseId}|${date}`: the key for student data. */
  key: string;
  courseId: string;
  /** Absent for personal extra classes. */
  sessionId?: string;
  extraId?: string;
  date: ISODate;
  /** Date after official rules, before personal changes. Personal exceptions refer to this. */
  baseDate: ISODate;
  start: HM;
  end: HM;
  room?: string;
  /** The weekday this class belongs to (for a makeup, the weekday it replaces). */
  track: Weekday;
  /** 1-based number of the class within the course. */
  classNo: number;
  /** 1-based number within the course's weekday track. */
  trackNo: number;
  isMakeup: boolean;
  makeupFor?: Weekday;
  movedFrom?: ISODate;
  movedBy?: 'official' | 'personal';
  isExtra?: boolean;
}

export interface RemovedClass {
  courseId: string;
  sessionId: string;
  date: ISODate;
  reason: 'official' | 'personal';
  ruleId?: string;
  title: string;
}

// ---------- Student items ----------

export type EventTypeId =
  | 'class'
  | 'ct'
  | 'assignment'
  | 'presentation'
  | 'project'
  | 'mid'
  | 'final'
  | 'labtask'
  | 'labexam'
  | 'task'
  | 'custom';

export interface EventTypeStyle {
  id: EventTypeId;
  label: string;
  icon: string;
  color: string;
}

export interface PostponeEntry {
  from: ISODate;
  fromStart?: HM;
  to: ISODate;
  at: string;
}

export interface Assessment {
  id: string;
  courseId: string;
  type: EventTypeId;
  title?: string;
  date: ISODate;
  start?: HM;
  end?: HM;
  notes?: string;
  done?: boolean;
  /** When it was marked done (ISO timestamp); used for on-time streaks. */
  doneAt?: string;
  history: PostponeEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface Repeat {
  days: Weekday[];
  until: ISODate;
}

export interface CustomEvent {
  id: string;
  title: string;
  date: ISODate;
  allDay: boolean;
  start?: HM;
  end?: HM;
  courseId?: string;
  categoryId?: string;
  repeat?: Repeat;
  /** Dates removed from the repeat ("this one" deletes). */
  exdates?: ISODate[];
  location?: string;
  link?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type Priority = 'low' | 'medium' | 'high';

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
}

/** How a task is timed; `due` is always its last day. See `taskTiming.ts`. */
export type TaskTiming = { mode: 'deadline' } | { mode: 'period'; start: HM; end: HM } | { mode: 'span'; from: ISODate };

export interface Task {
  id: string;
  title: string;
  due?: ISODate;
  dueTime?: HM;
  /** How the task is timed: a deadline (the default), a time period on `due`, or a span ending on `due`. */
  timing?: TaskTiming;
  /**
   * Repeats on these weekdays from `due` until `repeat.until`. Each day's tick lives in a `TaskLog`, not in `done`.
   * See `taskRepeat.ts`. Only deadline and time-period tasks repeat.
   */
  repeat?: Repeat;
  /** Days removed from the repeat ("this one" edits and deletes). */
  exdates?: ISODate[];
  done: boolean;
  /** When it was marked done (ISO timestamp); used for on-time streaks. */
  doneAt?: string;
  priority: Priority;
  subtasks: Subtask[];
  categoryId?: string;
  courseId?: string;
  notes?: string;
  /** Carry-over for this task: true moves it to today when its day passes unticked, false never; unset follows Settings. */
  carryOver?: boolean;
  /** Days it was carried from and to, oldest first (see `carryOver.ts`). */
  moves?: PostponeEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
  hidden?: boolean;
  updatedAt?: string;
}

/** Done state of one day of a repeating task, keyed by (taskId, date). */
export interface TaskLog {
  /** `${taskId}|${date}` */
  key: string;
  taskId: string;
  date: ISODate;
  done: boolean;
  /** When it was marked done (ISO timestamp); used for on-time streaks. */
  doneAt?: string;
  updatedAt: string;
}

/** Attendance tick and note for one class, keyed by (courseId, date). */
export interface ClassLog {
  key: string;
  courseId: string;
  date: ISODate;
  status?: 'present' | 'absent';
  note?: string;
  updatedAt: string;
}
