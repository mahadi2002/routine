import { ENTRIES as WHATS_NEW, WhatsNewEntries } from '../whatsNew';
import { Glyph } from '../glyph';
import { BookOpen, Check, ChevronRight, Circle, CircleAlert, CircleCheck, Coffee, Download, FileUp, ListChecks, type LucideIcon, MessageSquare, Plus, Upload } from 'lucide-react';
import { useToggleDone } from '../rewards';
import { ProgressSection } from '../progress';
import { THEME_ICON, THEME_LABEL } from '../themeToggle';
import { useTheme } from '../theme';
import { Icon } from '../icons';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSection } from '../hooks';
import { platformInfo } from '../../lib/platform';
import { savedPush } from '../../sync/push';
import { useAccount } from '../account';
import { exportBackup, importBackup, parseBackup, BackupError } from '../../db/backup';
import { assignColor, CATALOG, newId, nowIso, ownersOf, setSetting } from '../../db/repo';
import { findDepartment } from '../../engine/catalog';
import { groupCourses } from '../../engine/linking';
import { nextFreeColor, textOn } from '../../engine/colors';
import { search } from '../../engine/agenda';
import { formatDate, formatRange, formatTime, nowHMInDhaka } from '../../engine/dates';
import { timingOfTask } from '../../engine/taskTiming';
import { repeatLabel, taskRows, type TaskRow } from '../../engine/taskRepeat';
import type { Category, EventTypeStyle, Task } from '../../engine/types';
import { useActions } from '../actions';
import { ColorPicker, Dialog, Empty, Field, Fold, ICON_CHOICES, IconPicker, Toggle, useToast } from '../components';
import { useData } from '../data';
import { downloadBlob } from '../download';
import { StorageStatus } from '../dataSafety';
import { CourseCard } from '../details';
import { AccountSection, DeviceCopyCard } from './accountViews';
import { ProfileForm } from '../profile';
import { termWord } from '../catalogHooks';
import { ordinal } from '../../engine/encourage';
import { AvatarControls } from '../avatar';
import { RemindersSection } from '../reminders';
import { CarryOverSection } from '../carryOver';
import { InstallSection } from '../installSection';
import { GroupedList, useItems, ViewHeader } from './shared';

const ImportSlipDialog = lazy(() => import('../importSlip').then((m) => ({ default: m.ImportSlipDialog })));

// ---------- Courses ----------

export function CoursesView() {
  const data = useData();
  const actions = useActions();
  const [importing, setImporting] = useState(false);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ViewHeader title="Courses" sub={`${data.courses.length} courses · ${data.trimesterName}`}>
        <button type="button" className="btn" onClick={() => setImporting(true)}>
          <Icon icon={FileUp} /> Import slip
        </button>
        <button type="button" className="btn btn-primary" onClick={() => actions.show({ kind: 'course' })}>
          <Icon icon={Plus} /> Add course
        </button>
      </ViewHeader>
      {data.courses.length === 0 ? (
        <Empty icon={BookOpen} title="No courses yet">
          Add a theory course, then its lab, or import them from your registration slip (PDF, read on this device). Labs are linked to their theory course
          automatically.
        </Empty>
      ) : (
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,20rem),1fr))]">
          {groupCourses(data.courses).map((g) => (
            <CourseCard key={g.main.id} course={g.main} labs={g.labs} />
          ))}
        </div>
      )}
      {importing && (
        <Suspense fallback={null}>
          <ImportSlipDialog onClose={() => setImporting(false)} />
        </Suspense>
      )}
    </div>
  );
}

// ---------- Tasks ----------

const justDone = (at?: string) => !!at && Date.now() - Date.parse(at) < 2000;

/** "Due Thu 5 Nov 9:00 PM", "Sat 7 Nov, 6:00 PM – 8:00 PM" or "20 Nov – 1 Dec"; `date` is the day of a repeating task. */
function whenLabel(t: Task, date = t.due): string | undefined {
  if (!date) return undefined;
  const timing = timingOfTask(t);
  if (timing.mode === 'period') return `${formatDate(date, { weekday: true })}, ${formatTime(timing.start)} – ${formatTime(timing.end)}`;
  if (timing.mode === 'span') return formatRange(timing.from, date);
  return `Due ${formatDate(date, { weekday: true })}${t.dueTime ? ` ${formatTime(t.dueTime)}` : ''}`;
}

export function TasksView() {
  const data = useData();
  const actions = useActions();
  const toggleDone = useToggleDone();
  const [cat, setCat] = useState('');
  const tasks = data.tasks.filter((t) => !cat || t.categoryId === cat);
  const prio = { high: 0, medium: 1, low: 2 };
  const sort = (a: TaskRow, b: TaskRow) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || prio[a.task.priority] - prio[b.task.priority];
  const now = nowHMInDhaka();
  // A repeating task shows one line per day: each missed day, the past week's ticks and the next open day.
  const rows = tasks.flatMap((t) => taskRows(t, data.taskLogs, data.today, now));
  const groups: [string, TaskRow[]][] = [
    ['Missed', rows.filter((r) => r.missed).sort(sort)],
    ['To do', rows.filter((r) => !r.done && !r.missed).sort(sort)],
    ['Done', rows.filter((r) => r.done).sort(sort)],
  ];
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ViewHeader title="Tasks">
        <button type="button" className="btn btn-primary" onClick={() => actions.show({ kind: 'task' })}>
          <Icon icon={Plus} /> Add task
        </button>
      </ViewHeader>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by category">
        <button type="button" className={`chip ${!cat ? 'is-on' : ''}`} aria-pressed={!cat} onClick={() => setCat('')}>
          All
        </button>
        {data.categories.map((c) => (
          <button key={c.id} type="button" className={`chip ${cat === c.id ? 'is-on' : ''}`} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
            <Glyph icon={c.icon} size={14} /> {c.name}
          </button>
        ))}
      </div>
      {tasks.length === 0 && <Empty icon={ListChecks} title="No tasks">Club work, TA/job duties, personal errands and study goals go here.</Empty>}
      {groups.map(
        ([label, list]) =>
          list.length > 0 && (
            <section key={label} aria-label={label} className="min-w-0">
              <h2 className="mb-1 font-semibold text-[var(--muted)]">
                {label} ({list.length})
              </h2>
              <ul className="flex flex-col">
                {list.map(({ task: t, date, done, doneAt }) => {
                  const c = t.categoryId ? data.categoryById.get(t.categoryId) : undefined;
                  const subDone = t.subtasks.filter((s) => s.done).length;
                  return (
                    <li key={`${t.id}:${date ?? ''}`} className="flex min-w-0 items-center gap-1 border-t border-[var(--rule)] pr-2">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={done}
                        aria-label={t.repeat && date ? `Done: ${t.title}, ${formatDate(date, { weekday: true })}` : `Done: ${t.title}`}
                        onClick={() => void toggleDone({ task: t, date })}
                        className="grid min-h-[var(--tap)] min-w-[var(--tap)] place-items-center"
                      >
                        <span className={`grid h-6 w-6 place-items-center rounded-md border-2 ${done ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-text)]' : 'border-[var(--muted)]'}`}>
                          {/* Drawn in ink only the moment it is ticked; earlier ticks sit still. */}
                          {done && <Icon icon={Check} size={16} className={justDone(doneAt) ? 'draw-in' : ''} />}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="min-h-[var(--tap)] min-w-0 flex-1 py-1 text-left"
                        onClick={() => actions.show({ kind: 'task', task: t, occurrenceDate: t.repeat ? date : undefined })}
                      >
                        <span className={`flex min-w-0 items-center font-semibold ${done ? 'opacity-60' : ''}`} title={t.title}>
                          {t.priority === 'high' && (
                            <span className="mr-1 inline-flex shrink-0 text-[var(--danger)]" title="High priority">
                              <Icon icon={CircleAlert} size={16} />
                              <span className="sr-only">High priority: </span>
                            </span>
                          )}
                          <span className={`strike truncate-safe ${done ? 'done' : ''}`}>{t.title}</span>
                        </span>
                        <span className="small muted flex min-w-0 items-center gap-1.5">
                          <span aria-hidden="true" className="swatch-edge h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: c?.color ?? data.typeById.get('task')?.color }} />
                          <span className="truncate-safe">
                            {[c && c.name, whenLabel(t, date), t.repeat && repeatLabel(t.repeat, false), t.subtasks.length && `${subDone}/${t.subtasks.length} subtasks`].filter(Boolean).join(' · ') || 'No due date'}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ),
      )}
    </div>
  );
}

// ---------- Search ----------

export function SearchView({ query, setQuery }: { query: string; setQuery: (q: string) => void }) {
  const data = useData();
  const all = useItems(data.calendar.classesStart, '2099-12-31');
  const results = useMemo(() => search(all, query, data.courses, data.categories).slice(0, 200), [all, query, data.courses, data.categories]);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ViewHeader title="Search" />
      <Field label="Search courses, assessments, events, tasks, rooms">
        {(id) => <input id={id} type="search" className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. CT 1111, room 301, club" autoFocus={matchMedia('(pointer: fine)').matches} />}
      </Field>
      {query.trim() && (
        <p className="small muted" aria-live="polite">
          {results.length} result{results.length === 1 ? '' : 's'}
        </p>
      )}
      <GroupedList items={results} />
    </div>
  );
}

// ---------- Settings ----------

/** One heading of the settings page, with the panels under it. */
function SettingsGroup({ id, title, hint, children }: { id: string; title: string; hint: string; children: ReactNode }) {
  return (
    <section id={id} className="settings-group" aria-labelledby={`${id}-title`}>
      <header>
        <h2 id={`${id}-title`} className="settings-group-title">
          {title}
        </h2>
        <p className="small muted">{hint}</p>
      </header>
      {children}
    </section>
  );
}

function SettingsRow({ href, icon, title, hint }: { href: string; icon: LucideIcon; title: string; hint: string }) {
  return (
    <a href={href} className="settings-row">
      <Icon icon={icon} className="text-[var(--muted)]" />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="small muted block">{hint}</span>
      </span>
      <Icon icon={ChevronRight} className="text-[var(--muted)]" />
    </a>
  );
}

const SETTINGS_GROUPS = [
  ['set-data', 'Your data'],
  ['set-look', 'Look and feel'],
  ['set-plan', 'Reminders and tasks'],
  ['set-account', 'Account'],
  ['set-app', 'App and help'],
] as const;

/** Who is signed in and what they have done this trimester, counted from their own data. */
function SettingsHero() {
  const data = useData();
  const account = useAccount();
  const name = data.profile?.name?.trim();
  const attended = [...data.logs.values()].filter((l) => l.status === 'present').length;
  const done = data.tasks.filter((t) => t.done).length + [...data.taskLogs.values()].filter((l) => l.done).length;
  const stats = [
    ['Courses', data.courses.length],
    ['Classes attended', attended],
    ['Tasks done', done],
  ] as const;
  return (
    <section className="settings-hero" aria-label="Your profile">
      <a href="#/profile" className="settings-hero-who" aria-label={`Profile: ${name || 'your details'}`}>
        <span className="settings-monogram" aria-hidden="true">
          {(name || account.user?.email || 'র').charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="h2 truncate-safe block">{name || 'Your profile'}</span>
          <span className="small muted truncate-safe block">{account.user?.email ?? 'Name, programme, trimester and student ID'}</span>
        </span>
        <span className="small flex items-center gap-1 font-semibold whitespace-nowrap text-[var(--accent)]">
          Profile <Icon icon={ChevronRight} size={16} />
        </span>
      </a>
      <dl className="settings-stats">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dd className="num">{value}</dd>
            <dt className="small muted">{label}</dt>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** A short list of what makes the app more useful. It goes away once everything on it is done. */
function SettingsChecklist() {
  const data = useData();
  const account = useAccount();
  const student = !!account.user && !account.staff;
  const push = !!savedPush(account.user?.id);
  const items = [
    { done: data.courses.length > 0, label: 'Add your courses', href: '#/courses' },
    ...(student ? [{ done: account.localCopy, label: 'Keep a copy on this device', href: '#/settings@set-data' }] : []),
    ...(student ? [{ done: push, label: 'Turn on phone reminders', href: '#/settings@s-reminders' }] : []),
    { done: platformInfo().standalone, label: 'Install the app', href: '#/settings@s-install' },
  ];
  const finished = items.filter((i) => i.done).length;
  if (finished === items.length) return null;
  return (
    <section className="settings-panel" aria-labelledby="set-next">
      <div className="pad flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="set-next" className="h2">
            Get more from রুটিন
          </h2>
          <span className="small muted num whitespace-nowrap">
            {finished} of {items.length} done
          </span>
        </div>
        <div className="settings-progress" aria-hidden="true">
          <span style={{ width: `${(finished / items.length) * 100}%` }} />
        </div>
        <ul className="grid gap-x-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))]">
          {items.map((i) => (
            <li key={i.label}>
              {i.done ? (
                <span className="muted flex min-h-[var(--tap)] items-center gap-2">
                  <Icon icon={CircleCheck} className="text-[var(--accent)]" /> {i.label}
                  <span className="sr-only">, done</span>
                </span>
              ) : (
                <a href={i.href} className="flex min-h-[var(--tap)] items-center gap-2 font-semibold underline">
                  <Icon icon={Circle} /> {i.label}
                </a>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function SettingsView({ installPrompt }: { installPrompt: (() => void) | null }) {
  const data = useData();
  const toast = useToast();
  const [theme, setTheme] = useTheme();
  const [editType, setEditType] = useState<EventTypeStyle | null>(null);
  const [editCat, setEditCat] = useState<Category | 'new' | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const section = useSection();
  useEffect(() => {
    if (section) document.getElementById(section)?.scrollIntoView({ block: 'start' });
  }, [section]);
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });

  return (
    <div className="settings-page flex min-w-0 flex-col gap-[var(--space)]">
      <ViewHeader title="Settings" sub="Your data, your account and how রুটিন works for you." />
      <SettingsHero />
      <SettingsChecklist />
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {SETTINGS_GROUPS.map(([id, label]) => (
            <button key={id} type="button" onClick={() => jump(id)}>
              {label}
            </button>
          ))}
        </nav>
        <div className="flex min-w-0 flex-col gap-[calc(var(--space)*2)]">
          <SettingsGroup id="set-data" title="Your data" hint="Where your routine is kept, and how to take a copy of it.">
            <DeviceCopyCard />
            <div className="settings-panel">
              <section className="card pad flex flex-col gap-3" aria-labelledby="s-backup">
                <div>
                  <h3 id="s-backup" className="font-semibold">
                    Backup file
                  </h3>
                  <p className="small muted">Save everything to one file, or bring it back from one.</p>
                </div>
                <StorageStatus />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn"
                    onClick={async () => {
                      const b = await exportBackup(data.db);
                      downloadBlob(new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' }), `routine-backup-${data.today}.json`);
                    }}
                  >
                    <Icon icon={Download} /> Export JSON backup
                  </button>
                  <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
                    <Icon icon={Upload} /> Import backup
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="application/json,.json"
                    className="sr-only"
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      try {
                        const b = parseBackup(JSON.parse(await f.text()));
                        if (!confirm(`Replace all your data with this backup (${b.data.courses.length} courses)?`)) return;
                        await importBackup(data.db, b);
                        toast('Backup imported');
                      } catch (err) {
                        toast(err instanceof BackupError ? err.message : 'That file is not valid JSON.');
                      }
                    }}
                  />
                </div>
              </section>
            </div>
          </SettingsGroup>

          <SettingsGroup id="set-look" title="Look and feel" hint="Theme, colours and what shows on your calendar.">
            <div className="settings-panel">
              <section className="card pad flex flex-col gap-2" aria-labelledby="s-theme">
                <h2 id="s-theme" className="h2">
                  Appearance
                </h2>
                <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,8rem),1fr))]" role="group" aria-label="Theme">
                  {(['system', 'light', 'dark'] as const).map((t) => (
                    <button key={t} type="button" aria-pressed={theme === t} className={`btn ${theme === t ? 'btn-primary' : ''}`} onClick={() => setTheme(t)}>
                      <Icon icon={THEME_ICON[t]} />
                      {THEME_LABEL[t]}
                    </button>
                  ))}
                </div>
              </section>
              <Fold id="s-layers" title="Layers" summary="Which courses and categories appear on your calendar.">
                <p className="small muted">Choose which courses and categories appear on your calendar.</p>
                <LayerToggles />
              </Fold>
              <Fold id="s-types" title="Event types" summary="The colour and icon of CTs, assignments, mids and the rest.">
                <p className="small muted">Each type has its own colour and icon. No two items can share a colour.</p>
                <ul className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(min(100%,14rem),1fr))]">
                  {data.types
                    .filter((t) => t.id !== 'class')
                    .map((t) => (
                      <li key={t.id}>
                        <button type="button" className="btn w-full justify-start" onClick={() => setEditType(t)}>
                          <span aria-hidden="true" className="grid h-7 w-7 place-items-center rounded-md" style={{ background: t.color, color: textOn(t.color) }}>
                            <Glyph icon={t.icon} />
                          </span>
                          <span className="truncate-safe">{t.label}</span>
                        </button>
                      </li>
                    ))}
                </ul>
              </Fold>
              <Fold id="s-cats" title="Categories" summary="Groups for your own events and tasks, like Club or Personal.">
                <ul className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(min(100%,14rem),1fr))]">
                  {data.categories.map((c) => (
                    <li key={c.id}>
                      <button type="button" className="btn w-full justify-start" onClick={() => setEditCat(c)}>
                        <span aria-hidden="true" className="grid h-7 w-7 place-items-center rounded-md" style={{ background: c.color, color: textOn(c.color) }}>
                          <Glyph icon={c.icon} />
                        </span>
                        <span className="truncate-safe">{c.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <button type="button" className="btn self-start" onClick={() => setEditCat('new')}>
                  <Icon icon={Plus} /> Category
                </button>
              </Fold>
            </div>
          </SettingsGroup>

          <SettingsGroup id="set-plan" title="Reminders and tasks" hint="What reminds you, and what happens to unfinished tasks.">
            <div className="settings-panel">
              <RemindersSection />
              <CarryOverSection />
            </div>
          </SettingsGroup>

          <SettingsGroup id="set-account" title="Account" hint="Sign-in, security and your synced routine.">
            <div className="settings-panel">
              <AccountSection />
            </div>
          </SettingsGroup>

          <SettingsGroup id="set-app" title="App and help" hint="Install রুটিন, see what changed and get help.">
            <div className="settings-panel">
              <InstallSection installPrompt={installPrompt} />
              <details className="card pad min-w-0" onToggle={(e) => setWhatsNewOpen(e.currentTarget.open)}>
                <summary className="flex min-h-[var(--tap)] cursor-pointer items-center">
                  <span className="min-w-0 flex-1">
                    <span className="h2 block">What’s new</span>
                    <span className="small muted block">New features, improvements and fixes in each update.</span>
                  </span>
                </summary>
                {/* Only once opened: a closed section's contents still take up layout space in some browsers. */}
                {whatsNewOpen && (
                  <div className="mt-2">
                    <WhatsNewEntries entries={WHATS_NEW} />
                  </div>
                )}
              </details>
              <SettingsRow href="#/reports" icon={MessageSquare} title="My reports" hint="Bugs and feedback you sent, their status, and the team’s replies." />
              <section className="card pad flex flex-col gap-2" aria-labelledby="s-about">
                <h2 id="s-about" className="h2">
                  About
                </h2>
                <p className="wrap-safe">
                  রুটিন (Routine) is an <strong>unofficial</strong> trimester planner made by students. It is not affiliated with or endorsed by any university. Always
                  check official notices from your department.
                </p>
                <p className="small muted">
                  Calendar: {data.trimesterName}, version {data.calendar.version} ({data.calendar.source ?? 'hand-entered'}). Works offline.{' '}
                  <a href="#/privacy" className="underline">
                    Privacy
                  </a>
                </p>
                <a href="#/developer" className="btn self-start">
                  <Icon icon={Coffee} /> Made by Mahadi · buy him a coffee
                </a>
              </section>
            </div>
          </SettingsGroup>
        </div>
      </div>

      {editType && <TypeEditor type={editType} onClose={() => setEditType(null)} />}
      {editCat && <CategoryEditor category={editCat === 'new' ? undefined : editCat} onClose={() => setEditCat(null)} />}
    </div>
  );
}

function TypeEditor({ type, onClose }: { type: EventTypeStyle; onClose: () => void }) {
  const data = useData();
  const owners = ownersOf(data.courses, data.types, data.categories);
  const current = data.typeById.get(type.id) ?? type;
  return (
    <Dialog title={`${type.label} style`} onClose={onClose}>
      <IconPicker
        value={current.icon}
        options={ICON_CHOICES}
        onChange={(icon) => void setSetting(data.db, 'eventTypes', data.types.map((t) => (t.id === type.id ? { ...t, icon } : t)))}
      />
      <ColorPicker value={current.color} owners={owners} selfId={type.id} onPick={(c, other) => void assignColor(data.db, { kind: 'eventType', id: type.id }, c, !!other)} />
    </Dialog>
  );
}

function CategoryEditor({ category, onClose }: { category?: Category; onClose: () => void }) {
  const data = useData();
  const toast = useToast();
  const owners = ownersOf(data.courses, data.types, data.categories);
  const [initial] = useState(() => category?.color ?? nextFreeColor(owners));
  const [name, setName] = useState(category?.name ?? '');
  const [icon, setIcon] = useState(category?.icon ?? '📌');
  const [color, setColor] = useState(initial);
  const [swap, setSwap] = useState(false);
  return (
    <Dialog
      title={category ? `Edit ${category.name}` : 'New category'}
      onClose={onClose}
      footer={
        <>
          {category && (
            <button
              type="button"
              className="btn btn-danger mr-auto"
              onClick={async () => {
                await data.db.categories.delete(category.id);
                onClose();
              }}
            >
              Delete
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={!name.trim()}
            onClick={async () => {
              const id = category?.id ?? newId();
              await data.db.categories.put({ id, name: name.trim(), icon, color: swap ? initial : color, hidden: category?.hidden, updatedAt: nowIso() });
              if (swap) await assignColor(data.db, { kind: 'category', id }, color, true);
              toast(`Saved ${name.trim()}`);
              onClose();
            }}
          >
            Save
          </button>
        </>
      }
    >
      <Field label="Name">{(id) => <input id={id} className="input" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
      <IconPicker value={icon} onChange={setIcon} options={ICON_CHOICES} />
      <ColorPicker
        value={color}
        owners={owners}
        selfId={category?.id}
        onPick={(c, other) => {
          setColor(c);
          setSwap(!!other);
        }}
      />
    </Dialog>
  );
}

export function LayerToggles() {
  const data = useData();
  return (
    <div className="flex min-w-0 flex-col">
      {data.courses.map((c) => (
        <Toggle
          key={c.id}
          checked={!c.hidden}
          onChange={(v) => void data.db.courses.update(c.id, { hidden: !v, updatedAt: nowIso() })}
          label={
            <span className="flex min-w-0 items-center gap-2">
              <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-sm" style={{ background: c.color }} />
              <span className="truncate-safe">{c.code}</span>
            </span>
          }
        />
      ))}
      {data.categories.map((c) => (
        <Toggle
          key={c.id}
          checked={!c.hidden}
          onChange={(v) => void data.db.categories.update(c.id, { hidden: !v, updatedAt: nowIso() })}
          label={
            <span className="flex min-w-0 items-center gap-2">
              <Glyph icon={c.icon} />
              <span className="truncate-safe">{c.name}</span>
            </span>
          }
        />
      ))}
      <Toggle checked={data.layers.showTasks} onChange={(v) => void setSetting(data.db, 'showTasks', v)} label="Tasks" />
      <Toggle checked={data.layers.showOfficial} onChange={(v) => void setSetting(data.db, 'showOfficial', v)} label="Official calendar" />
    </div>
  );
}

/** Your profile, photo and degree standing: the page Settings links to. */
export function ProfileView() {
  return (
    <div className="flex min-w-0 flex-col gap-[var(--space)]">
      <ViewHeader title="Profile" />
      <ProfileSection />
      <ProgressSection />
    </div>
  );
}

function ProfileSection() {
  const data = useData();
  const [editing, setEditing] = useState(false);
  const p = data.profile;
  const dept = p ? findDepartment(CATALOG, p.departmentId) : undefined;
  return (
    <section className="card pad flex flex-col gap-2" aria-labelledby="s-profile">
      <h2 id="s-profile" className="h2">
        Your details
      </h2>
      <AvatarControls />
      {p && (
        <dl className="glance">
          <dt>Name</dt>
          <dd className="wrap-safe">{p.name}</dd>
          <dt>Programme</dt>
          <dd className="wrap-safe">
            {dept ? `${dept.name}${dept.program ? ` (${dept.program})` : ''}` : p.departmentId}
          </dd>
          {p.curriculumId && dept && dept.curricula.length > 1 && (
            <>
              <dt>Curriculum</dt>
              <dd className="wrap-safe">{dept.curricula.find((c) => c.id === p.curriculumId)?.name ?? p.curriculumId}</dd>
            </>
          )}
          {p.termNumber && (
            <>
              <dt>Now in</dt>
              <dd>
                {ordinal(p.termNumber)} {termWord(dept)}
              </dd>
            </>
          )}
          <dt>Student ID</dt>
          <dd>
            {p.studentId} <span className="small muted">(private)</span>
          </dd>
          <dt>Calendar</dt>
          <dd className="wrap-safe">{data.trimesterName}</dd>
        </dl>
      )}
      <button type="button" className="btn self-start" onClick={() => setEditing(true)}>
        Edit profile
      </button>
      {editing && (
        <Dialog guard title="Edit profile" onClose={() => setEditing(false)}>
          <ProfileForm submitLabel="Save profile" onSaved={() => setEditing(false)} />
        </Dialog>
      )}
    </section>
  );
}
