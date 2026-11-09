import { Bell, BookOpen, Calculator, CalendarDays, Gauge, GraduationCap, CalendarPlus, ClipboardPen, Coffee, CreditCard, Download, FileUp, House, ListChecks, Lock, type LucideIcon, Menu, MessageSquare, Plus, Search, Settings } from 'lucide-react';
import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import type { AgendaItem } from '../engine/agenda';
import { formatDate } from '../engine/dates';
import { platformInfo, requestPersistentStorage } from '../lib/platform';
import { hasStoredSession, signingInFromLink, useAccount } from './account';
import { Onboarding } from './profile';
import { StaffShell } from './staffShell';
import { Welcome } from './welcome';
import { KeyWaitScreen, RecoveryCodeScreen, StaffEndedScreen, UnlockScreen } from './dataKey';
import { CalendarNotice, useCalendarRefresh } from './calendarUpdates';
import { ActionsCtx, useActions, type Actions, type Modal } from './actions';
import { Dialog, useToast } from './components';
import { ViewHeader } from './views/shared';
import { FeedbackButton, ReportsView } from './feedback';
import { PushScheduler } from './push';
import { SiteNotice } from './site';
import { useData } from './data';
import { ItemDetail } from './details';
import { go, isCalendarView, PUBLIC_ROUTES, useLayout, useRoute, useSection, type Route } from './hooks';
import { Icon, Logo } from './icons';
import { ThemeChoice, ThemeToggle } from './themeToggle';
import { CalendarShell } from './calendarShell';
import { DaySheetBody, MonthView, TrimesterView, WeekView } from './views/calendarViews';
import { TodayView } from './views/TodayView';
import { CoursePage } from './views/CoursePage';
import { PasswordPrompts, PrivacyView, SyncStatus } from './views/accountViews';
import { CoursesView, ProfileView, SearchView, SettingsView, TasksView } from './views/otherViews';
import { DeveloperView } from './views/DeveloperView';
import { TermsView } from './views/TermsView';
import { CalculatorView } from './views/CalculatorView';
import { MarksView } from './views/MarksView';

const DownloadsView = lazy(() => import('./views/DownloadsView'));
const DegreeView = lazy(() => import('./views/DegreeView'));
const ImportSlipDialog = lazy(() => import('./importSlip').then((m) => ({ default: m.ImportSlipDialog })));
// Forms load when first opened. The service worker precaches them, and the app fetches them once it has started, so
// they open offline too. If they still can't load (offline on a first visit), the student is told instead of nothing.
const loadForms = () => import('./forms');
function FormsUnavailable({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Can’t open this offline yet" onClose={onClose}>
      <p className="wrap-safe">This form hasn’t been saved to this device yet. Connect to the internet, then reload রুটিন; after that it works offline.</p>
    </Dialog>
  );
}
const formOrNotice = <K extends 'CourseForm' | 'AssessmentForm' | 'EventForm' | 'TaskForm'>(k: K) =>
  lazy(() =>
    loadForms().then(
      (m) => ({ default: m[k] }),
      () => ({ default: FormsUnavailable as unknown as Awaited<ReturnType<typeof loadForms>>[K] }),
    ),
  );
const CourseForm = formOrNotice('CourseForm');
const AssessmentForm = formOrNotice('AssessmentForm');
const EventForm = formOrNotice('EventForm');
const TaskForm = formOrNotice('TaskForm');

type NavKey = 'today' | 'calendar' | 'courses' | 'tasks' | 'marks' | 'degree' | 'calculator' | 'settings';
const NAV: { key: NavKey; label: string; icon: LucideIcon }[] = [
  { key: 'today', label: 'Today', icon: House },
  { key: 'calendar', label: 'Calendar', icon: CalendarDays },
  { key: 'courses', label: 'Courses', icon: BookOpen },
  { key: 'tasks', label: 'Tasks', icon: ListChecks },
  { key: 'marks', label: 'Marks', icon: Gauge },
  { key: 'degree', label: 'Degree', icon: GraduationCap },
  { key: 'calculator', label: 'Calculator', icon: Calculator },
  { key: 'settings', label: 'Settings', icon: Settings },
];
/** Sidebar headings: each names the group that starts at that item. */
const NAV_GROUP_START: Partial<Record<NavKey, string>> = { today: 'Plan', marks: 'Progress', settings: 'Account' };
/** The phone's bottom bar: the daily pages and Marks; Tasks, Calculator and Settings are in More. */
const PHONE_TABS: NavKey[] = ['today', 'calendar', 'courses', 'marks'];
/** The nav item a route belongs to: every calendar view lights up "Calendar". */
const navKeyOf = (r: Route): NavKey | null =>
  isCalendarView(r) ? 'calendar' : r === 'course' ? 'courses' : r === 'profile' || r === 'reports' ? 'settings' : NAV.some((n) => n.key === r) ? (r as NavKey) : null;

const UPDATED_KEY = 'routine-updated';

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
}

export function App() {
  const data = useData();
  const account = useAccount();
  const route = useRoute();
  const section = useSection();
  // A link to part of a page: wait for the page to draw, then bring that part into view.
  useEffect(() => {
    if (!section) return;
    let tries = 0;
    const id = setInterval(() => {
      const el = document.getElementById(section);
      if (el) el.scrollIntoView({ block: 'start' });
      if (el || ++tries > 20) clearInterval(id);
    }, 100);
    return () => clearInterval(id);
  }, [route, section]);
  useCalendarRefresh();
  const layout = useLayout();
  const toast = useToast();
  const [selected, setSelected] = useState<AgendaItem | null>(null);
  const [modals, setModals] = useState<Modal[]>([]);
  const [moreOpen, setMoreOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [install, setInstall] = useState<InstallEvent | null>(null);

  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    // An installed app can stay open for days: look for a new version every hour.
    onRegisteredSW: (_url, reg) => reg && setInterval(() => void reg.update().catch(() => {}), 60 * 60 * 1000),
  });
  // Fetch the forms in the background while online, so they open even if the connection drops later.
  useEffect(() => {
    const t = setTimeout(() => void loadForms().catch(() => {}), 2000);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (account.sessionEnded) toast('Your sign-in ran out. Your data is still here: sign in again to keep using রুটিন.');
  }, [account.sessionEnded, toast]);
  // New versions install themselves at a moment that can't interrupt anything: right after opening, on the next page
  // change, or when the student leaves the app, but never while a form is open, a field is being typed in, or the
  // calculator is showing (its figures aren't saved). The reload keeps the current page.
  const openedAt = useRef(Date.now());
  const routeNow = useRef(route);
  routeNow.current = route;
  const applyUpdate = useCallback(() => {
    // A moment's wait lets a field's save on leaving it land first.
    setTimeout(() => {
      const el = document.activeElement;
      // An empty field with the cursor in it (the sign-in screen puts it there) isn't typing: nothing would be lost.
      const typing =
        ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.value !== '') || el instanceof HTMLSelectElement || (el instanceof HTMLElement && el.isContentEditable);
      if (typing || document.querySelector('dialog[open]') || routeNow.current === 'calculator') return;
      try {
        sessionStorage.setItem(UPDATED_KEY, String(Date.now()));
      } catch {
        // No note after the reload; the update still applies.
      }
      void updateServiceWorker(true);
    }, 600);
  }, [updateServiceWorker]);
  useEffect(() => {
    if (!needRefresh) return;
    if (Date.now() - openedAt.current < 10_000) return applyUpdate();
    const onHide = () => document.visibilityState === 'hidden' && applyUpdate();
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [needRefresh, applyUpdate]);
  const routeAtUpdate = useRef<string | null>(null);
  useEffect(() => {
    if (!needRefresh) return void (routeAtUpdate.current = null);
    if (routeAtUpdate.current === null) routeAtUpdate.current = route;
    else if (routeAtUpdate.current !== route) applyUpdate();
  }, [needRefresh, route, applyUpdate]);
  useEffect(() => {
    try {
      // Only straight after the update's own reload, not a later one if the new version never took over.
      const at = Number(sessionStorage.getItem(UPDATED_KEY));
      sessionStorage.removeItem(UPDATED_KEY);
      if (at && Date.now() - at < 30_000) toast('Updated to the latest version');
    } catch {
      // Storage blocked: no note.
    }
  }, [toast]);
  useEffect(() => {
    const h = (e: Event) => {
      e.preventDefault();
      setInstall(e as InstallEvent);
    };
    addEventListener('beforeinstallprompt', h);
    // An installed app is a clear signal the student wants their data kept (no prompt in Chrome or Safari).
    if (platformInfo().standalone) void requestPersistentStorage();
    return () => removeEventListener('beforeinstallprompt', h);
  }, []);

  const [desktopDay, setDesktopDay] = useState<string | null>(null);
  useEffect(() => setDesktopDay(null), [route]);
  // A new page (or the app right after first-run setup) opens at its top.
  const hasProfile = !!data.profile;
  // The opened data reaches the screen a moment after the key is ready: without this the setup screen flashes on every open.
  const [keySettled, setKeySettled] = useState(false);
  useEffect(() => {
    if (account.keyState !== 'ready') return setKeySettled(false);
    const t = setTimeout(() => setKeySettled(true), 500);
    return () => clearTimeout(t);
  }, [account.keyState]);
  useEffect(() => {
    scrollTo(0, 0);
  }, [route, hasProfile]);
  const close = useCallback(() => setModals((m) => m.slice(0, -1)), []);
  const actions = useMemo<Actions>(
    () => ({
      open: (item) => setSelected(item),
      close: () => setSelected(null),
      show: (m) => {
        if (m.kind === 'day' && layout === 'desktop') {
          setSelected(null);
          setDesktopDay(m.date);
          return;
        }
        setModals((all) => [...all, m]);
      },
    }),
    [layout],
  );

  const view: Record<Route, ReactNode> = {
    today: <TodayView />,
    week: <WeekView />,
    month: <MonthView />,
    trimester: <TrimesterView />,
    courses: <CoursesView />,
    course: <CoursePage />,
    tasks: <TasksView />,
    export: (
      <Suspense fallback={<p className="muted">Loading…</p>}>
        <DownloadsView />
      </Suspense>
    ),
    settings: <SettingsView installPrompt={install ? () => void install.prompt().then(() => setInstall(null)) : null} />,
    search: <SearchView query={query} setQuery={setQuery} />,
    privacy: <PrivacyView />,
    terms: <TermsView />,
    profile: <ProfileView />,
    developer: <DeveloperView />,
    calculator: <CalculatorView />,
    marks: <MarksView />,
    reports: <ReportsView />,
    degree: (
      <Suspense fallback={<p className="muted">Loading…</p>}>
        <DegreeView />
      </Suspense>
    ),
    admin: (
      <div className="flex min-w-0 flex-col gap-3">
        <ViewHeader title="Staff only" />
        <p className="wrap-safe">This page is for রুটিন staff. Sign in with your staff account to use it.</p>
        <a href="#/today" className="btn self-start">
          Back to Today
        </a>
      </div>
    ),
  };
  const nav = NAV;
  const current = navKeyOf(route);

  const detail = selected ? (
    <ItemDetail key={selected.id} item={selected} />
  ) : desktopDay ? (
    <div className="flex flex-col gap-3">
      <h2 className="h2">{formatDate(desktopDay, { weekday: true, year: true })}</h2>
      <DaySheetBody date={desktopDay} />
    </div>
  ) : null;

  const fab = (
    <button
      type="button"
      onClick={() => actions.show({ kind: 'new' })}
      className="no-print btn btn-primary fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 h-14 w-14 rounded-full text-2xl shadow-lg sm:bottom-6"
      aria-label="Add"
    >
      <Icon icon={Plus} size={26} />
    </button>
  );

  // রুটিন needs an account (when accounts are set up): anyone not signed in sees sign-in, apart from the public
  // pages (privacy, terms, about). A saved sign-in (even an expired one while offline) or a sign-in link in progress
  // doesn't count as signed out.
  const isPublic = PUBLIC_ROUTES.includes(route);
  if (account.configured && !account.user && !hasStoredSession() && !(signingInFromLink() && !account.ready))
    return isPublic ? <PublicPage>{view[route]}</PublicPage> : <Welcome />;
  // Staff accounts get the staff console only. With a saved sign-in, wait for the session and the role so
  // neither the planner nor the staff console flashes up for the wrong account (offline, the role read fails fast).
  if (account.configured && hasStoredSession() && (!account.ready || (account.user && !account.roleKnown)))
    return <p className="safe-x muted py-[var(--space)]">Loading…</p>;
  if (account.staff) return <StaffShell />;
  if (account.staffEnded) return <StaffEndedScreen ended={account.staffEnded} />;
  // Then the profile: it picks the department's calendar and course list. A signed-in account also finishes setup
  // on the server (username, programme, intake) before using the app.
  // A password-reset link opened before setup still asks for the new password first.
  const needsSetup = !data.profile || (!!account.user && account.student && !!account.profile && !account.profile.setupComplete);
  // Encrypted data: a signed-in student's data opens with their key first (password or recovery code each time the
  // app opens), before setup or anything else.
  // Until the key is settled, wait on "Opening your data…" (no setup screen flashing up first); only an account the
  // server says hasn't finished setup goes to setup before its key exists.
  const keyPending = account.keyState === 'loading' || account.keyState === 'unlock' || account.keyState === 'error' || (account.keyState === 'none' && !(account.profile && !account.profile.setupComplete));
  if (account.configured && account.user && account.student && keyPending && !isPublic)
    return account.keyState === 'unlock' ? <UnlockScreen /> : <KeyWaitScreen failed={account.keyState === 'error'} onRetry={account.retryKey} />;
  if (account.configured && account.user && account.student && account.keyState === 'ready' && !data.profile && !keySettled && !isPublic)
    return <KeyWaitScreen failed={false} onRetry={account.retryKey} />;
  // A new data key's recovery code, once (a device holding another student's data asks about that first).
  if (account.recoveryCode && account.keyState === 'ready' && account.sync.state !== 'otherAccount' && !isPublic) return <RecoveryCodeScreen />;
  if (needsSetup && !isPublic)
    return (
      <>
        {account.recovering && <PasswordPrompts />}
        <Onboarding />
      </>
    );

  return (
    <ActionsCtx value={actions}>
      <PasswordPrompts />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-[var(--surface)] focus:p-2">
        Skip to content
      </a>
      <TopBar layout={layout} searching={route === 'search'} />
      <div className="mx-auto flex w-full max-w-[160rem] min-w-0">
        {layout !== 'phone' && (
          <nav
            aria-label="Main"
            className={`no-print khata-margin sticky top-[var(--bar)] flex h-[calc(100dvh-var(--bar))] shrink-0 flex-col gap-0.5 overflow-y-auto p-2 pr-3 *:shrink-0 ${layout === 'desktop' ? 'w-60' : 'w-[5.5rem]'}`}
          >
            {/* The tablet rail is too narrow for words: icons only, with the name as tooltip and accessible name. */}
            {nav.map((n) => (
              <Fragment key={n.key}>
              {layout === 'desktop' && NAV_GROUP_START[n.key] && <p className="label-mono small muted mt-3 px-3 uppercase">{NAV_GROUP_START[n.key]}</p>}
              <a
                href={`#/${n.key}`}
                aria-current={current === n.key ? 'page' : undefined}
                title={layout === 'tablet' ? n.label : undefined}
                className={`nav-item flex min-h-[var(--tap)] items-center gap-2.5 rounded-[var(--radius)] px-3 font-semibold ${layout === 'tablet' ? 'justify-center px-1' : ''}`}
              >
                <Icon icon={n.icon} size={layout === 'tablet' ? 22 : 18} />
                <span className={layout === 'tablet' ? 'sr-only' : 'truncate-safe max-w-full'}>{n.label}</span>
              </a>
              </Fragment>
            ))}
            {layout === 'desktop' && (
              <div className="mt-auto border-t border-[var(--rule)] pt-3">
                <SyncStatus />
                <a href="#/privacy" className="small flex min-h-[var(--tap)] items-center px-3 underline">
                  Privacy
                </a>
                <a href="#/developer" className="small flex min-h-[var(--tap)] items-center px-3 underline">
                  About
                </a>
              </div>
            )}
          </nav>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <div className={`flex min-w-0 flex-1 ${layout === 'desktop' ? 'gap-0' : ''}`}>
            <main
              id="main"
              className={`khata-page safe-x min-w-0 flex-1 py-[var(--space)] ${layout === 'phone' ? 'pb-36' : 'pb-24'} wide:max-w-[72rem] ${detail ? '' : 'wide:mx-auto'}`}
              tabIndex={-1}
            >
              <SiteNotice />
              <CalendarNotice />
              <PushScheduler />
              {/* The page fades in on a route change; the calendar shell stays mounted so its view switcher keeps focus. */}
              {isCalendarView(route) ? (
                <CalendarShell view={route}>
                  <div key={route} className="page-in min-w-0">
                    {view[route]}
                  </div>
                </CalendarShell>
              ) : (
                <div key={route} className="page-in min-w-0">
                  {view[route]}
                </div>
              )}
            </main>
            {/* The details panel opens only when something is selected; an empty panel just took space. */}
            {layout === 'desktop' && detail && (
              <aside
                aria-label="Details"
                className="no-print sticky top-[var(--bar)] h-[calc(100dvh-var(--bar))] w-[clamp(20rem,26vw,40rem)] shrink-0 overflow-y-auto border-l border-[var(--border)] bg-[var(--surface)] p-4 wide:flex-1"
              >
                {detail}
                <button
                  type="button"
                  className="btn mt-4"
                  onClick={() => {
                    setSelected(null);
                    setDesktopDay(null);
                  }}
                >
                  Close details
                </button>
              </aside>
            )}
          </div>
        </div>
      </div>

      {layout === 'phone' && (
        <nav aria-label="Main" className="no-print safe-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[var(--border)] material">
          {PHONE_TABS.map((k) => {
            const n = NAV.find((x) => x.key === k)!;
            return (
              <a
                key={k}
                href={`#/${k}`}
                aria-current={current === k ? 'page' : undefined}
                className="flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 text-[0.7rem] font-semibold aria-[current=page]:text-[var(--accent)]"
              >
                <Icon icon={n.icon} size={22} />
                <span className="truncate-safe max-w-full">{n.label}</span>
              </a>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-current={current && !PHONE_TABS.includes(current) ? 'page' : undefined}
            className="flex min-h-14 flex-col items-center justify-center gap-0.5 text-[0.7rem] font-semibold aria-[current=page]:text-[var(--accent)]"
          >
            <Icon icon={Menu} size={22} />
            More
          </button>
        </nav>
      )}
      {/* Only where adding is what you came for; elsewhere it would cover the page. */}
      {(route === 'today' || isCalendarView(route)) && fab}

      {moreOpen && (
        <Dialog title="More" onClose={() => setMoreOpen(false)}>
          <MoreSheet close={() => setMoreOpen(false)} current={current} nav={nav} importSlip={() => actions.show({ kind: 'importSlip' })} />
          <SyncStatus />
          <ThemeChoice />
        </Dialog>
      )}

      {layout !== 'desktop' && selected && (
        <Dialog title="Details" onClose={() => setSelected(null)}>
          <ItemDetail key={selected.id} item={selected} />
        </Dialog>
      )}

      <Suspense fallback={null}>
        {modals.map((m, i) => (
          <ModalView key={i} modal={m} onClose={close} />
        ))}
      </Suspense>
      <span className="sr-only" aria-live="polite">
        {data.conflicts.length + data.clashes.length ? `${data.conflicts.length + data.clashes.length} warnings` : ''}
      </span>
    </ActionsCtx>
  );
}

/** A public page (privacy, terms, about) for someone not signed in, with the way back to sign-in. */
function PublicPage({ children }: { children: ReactNode }) {
  return (
    <main id="main" className="safe-x mx-auto flex w-full max-w-[48rem] min-w-0 flex-col gap-[var(--space)] py-[var(--space)]">
      <a href="#/today" className="btn self-start">
        Back to sign in
      </a>
      {children}
    </main>
  );
}

/** The bar across the top on every screen: the name on the left; search and the theme on the right. */
function TopBar({ layout, searching }: { layout: ReturnType<typeof useLayout>; searching: boolean }) {
  return (
    <header data-top-bar className="no-print safe-x sticky top-0 material z-30 flex h-[var(--bar)] items-center gap-1 border-b border-[var(--rule)] pt-[env(safe-area-inset-top)]">
      <Brand />
      <div className="ml-auto flex items-center gap-1">
        {layout === 'phone' ? (
          <button type="button" className="btn btn-ghost px-2" onClick={() => go('search')} aria-label="Search" aria-current={searching ? 'page' : undefined}>
            <Icon icon={Search} size={20} />
          </button>
        ) : (
          <button
            type="button"
            className="btn search-field w-[clamp(12rem,24vw,22rem)] justify-start font-normal"
            onClick={() => go('search')}
            aria-current={searching ? 'page' : undefined}
          >
            <Icon icon={Search} size={18} className="text-[var(--muted)]" />
            <span className="muted">Search classes, CTs, tasks</span>
          </button>
        )}
        <FeedbackButton compact={layout === 'phone'} />
        {layout !== 'phone' && <ThemeToggle />}
      </div>
    </header>
  );
}

/** The phone's More sheet: everything not in the tab bar, by what students come for, one tap from anywhere. */
function MoreSheet({ close, current, nav, importSlip }: { close: () => void; current: NavKey | null; nav: readonly { key: NavKey; label: string; icon: LucideIcon }[]; importSlip: () => void }) {
  const has = (k: NavKey) => nav.some((n) => n.key === k);
  const link = (href: string, icon: LucideIcon, label: string, key?: NavKey) => (
    <a key={label} href={href} className="btn justify-start" onClick={close} aria-current={key && current === key ? 'page' : undefined}>
      <Icon icon={icon} /> {label}
    </a>
  );
  const group = (title: string, items: ReactNode[]) => (
    <section aria-label={title} className="flex flex-col gap-1.5">
      <h3 className="label-mono small muted uppercase">{title}</h3>
      <div className="grid grid-cols-2 gap-2">{items}</div>
    </section>
  );
  return (
    <>
      {group('Plan', [has('tasks') && link('#/tasks', ListChecks, 'Tasks', 'tasks'), has('degree') && link('#/degree', GraduationCap, 'Degree', 'degree'), link('#/degree@dg-plan', ClipboardPen, 'Next term plan')].filter(Boolean))}
      {group('Numbers', [has('calculator') && link('#/calculator', Calculator, 'Calculator', 'calculator'), link('#/calculator@fees', CreditCard, 'Tuition fees')].filter(Boolean))}
      {group('Set up', [
        <button key="slip" type="button" className="btn justify-start" onClick={() => (close(), importSlip())}>
          <Icon icon={FileUp} /> Import slip
        </button>,
        link('#/settings@s-reminders', Bell, 'Reminders'),
        link('#/export', Download, 'Export'),
        has('settings') && link('#/settings', Settings, 'Settings', 'settings'),
      ].filter(Boolean))}
      {group('Help', [link('#/reports', MessageSquare, 'My reports'), link('#/privacy', Lock, 'Privacy'), link('#/developer', Coffee, 'About')])}
    </>
  );
}

function Brand() {
  return (
    <a href="#/today" className="flex min-h-[var(--tap)] min-w-0 items-center gap-2 rounded-[var(--radius)] pr-2">
      <Logo />
      <span className="text-xl leading-none font-bold" lang="bn">
        রুটিন
      </span>
    </a>
  );
}

function ModalView({ modal, onClose }: { modal: Modal; onClose: () => void }) {
  const actions = useActions();
  switch (modal.kind) {
    case 'course':
      return <CourseForm course={modal.course} preset={modal.preset} onClose={onClose} />;
    case 'assessment':
      return <AssessmentForm assessment={modal.assessment} preset={modal.preset} onClose={onClose} />;
    case 'event':
      return <EventForm event={modal.event} occurrenceDate={modal.occurrenceDate} preset={modal.preset} onClose={onClose} />;
    case 'task':
      return <TaskForm task={modal.task} occurrenceDate={modal.occurrenceDate} preset={modal.preset} onClose={onClose} />;
    case 'importSlip':
      return <ImportSlipDialog onClose={onClose} />;
    case 'day':
      return (
        <Dialog title={formatDate(modal.date, { weekday: true, year: true })} onClose={onClose}>
          <DaySheetBody date={modal.date} />
        </Dialog>
      );
    case 'new':
      return (
        <Dialog title={modal.date ? `Add on ${formatDate(modal.date, { weekday: true })}` : 'Add'} onClose={onClose}>
          <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr))]">
            {(
              [
                ['assessment', ClipboardPen, 'CT / assessment'],
                ['event', CalendarPlus, 'Event'],
                ['task', ListChecks, 'Task'],
                ['course', BookOpen, 'Course'],
              ] as const
            ).map(([kind, icon, label]) => (
              <button
                key={kind}
                type="button"
                className="btn min-h-16 flex-col"
                onClick={() => {
                  onClose();
                  const d = modal.date;
                  if (kind === 'assessment') actions.show({ kind, preset: d ? { date: d } : undefined });
                  else if (kind === 'event') actions.show({ kind, preset: { date: d } });
                  else if (kind === 'task') actions.show({ kind, preset: { due: d } });
                  else actions.show({ kind });
                }}
              >
                <Icon icon={icon} size={22} />
                {label}
              </button>
            ))}
          </div>
        </Dialog>
      );
  }
}

