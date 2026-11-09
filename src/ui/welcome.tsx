import {
  BellRing,
  CalendarCheck,
  ChevronDown,
  ClipboardCheck,
  Download,
  EyeOff,
  FileInput,
  GraduationCap,
  type LucideIcon,
  ListChecks,
  LockKeyhole,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { hasAnyVault } from '../sync/vault';
import { exportBackup } from '../db/backup';
import { downloadBlob } from './download';
import { useData } from './data';
import { Icon, Logo } from './icons';
import { SiteNotice } from './site';
import { SignInForm, type SignInMode } from './views/accountViews';

/** What রুটিন does, each one something the app really has today. */
const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: CalendarCheck,
    title: 'Every class, from UIU’s calendar',
    text: 'Add your courses once. Holidays, exam weeks and make-up days are applied for you, and when UIU changes the calendar you’re told what moved.',
  },
  {
    icon: ListChecks,
    title: 'CTs, assignments and deadlines',
    text: 'Add a CT or an assignment in seconds. Advising, drop and payment dates show up on their own, and missed work is kept honestly, not hidden.',
  },
  {
    icon: BellRing,
    title: 'Reminders on your phone',
    text: 'Before each class, CT and deadline, even when রুটিন is closed. You choose how early.',
  },
  {
    icon: ClipboardCheck,
    title: 'Attendance and marks',
    text: 'Mark present or absent in a tap and see how many classes you can still miss. Enter marks as you get them and see the grade you’re heading for.',
  },
  {
    icon: GraduationCap,
    title: 'GPA, CGPA and your degree',
    text: 'A GPA and CGPA calculator, tuition fees, what’s left to graduate, and next trimester’s courses with their prerequisites.',
  },
  {
    icon: FileInput,
    title: 'Set up in minutes',
    text: 'Every UIU programme’s course list and slot times are built in. Import your registration slip, or pick courses from your curriculum.',
  },
];

const STEPS: { title: string; text: string }[] = [
  { title: 'Create your account', text: 'With your UIU email. Your programme is read from it, so there’s nothing to look up.' },
  { title: 'Add your courses', text: 'From your registration slip or your curriculum. Your whole trimester of classes appears at once.' },
  { title: 'Open Today', text: 'Your next class, what’s due soon and what you missed, in a few seconds between classes.' },
];

/** The everyday problems, and what রুটিন does about each. */
const WHY: { problem: string; answer: string }[] = [
  { problem: 'A holiday or a make-up day moves your classes.', answer: 'Your routine follows the official calendar and updates itself.' },
  { problem: 'CT dates are scattered across class groups and notices.', answer: 'Everything due is in one list, with reminders before it.' },
  { problem: 'You’re not sure how many more classes you can miss.', answer: 'Attendance is counted for you against the minimum.' },
  { problem: 'Planning next trimester means digging through PDFs.', answer: 'Your degree page shows what’s left, prerequisites and offered sections.' },
];

const FAQ: { q: string; a: string }[] = [
  { q: 'Is রুটিন made by UIU?', a: 'No. It’s an unofficial student project and isn’t affiliated with the university. It uses UIU’s published academic calendar and curricula.' },
  { q: 'Does it cost anything?', a: 'No. It’s free to use.' },
  { q: 'Who can use it?', a: 'UIU students: undergraduate and graduate (trimesters) and B.Pharm (semesters). You sign up with your UIU email.' },
  { q: 'Can anyone else see my routine?', a: 'Your routine is stored with your account so it’s there on every device. Other students can’t see it. The রুটিন super admin can download it when needed, and each time is logged. The privacy page explains how.' },
  { q: 'Do I need to install anything?', a: 'No. It works in your browser on any phone or laptop. You can also add it to your home screen to open it like an app.' },
];

function SectionHead({ id, title, lead }: { id: string; title: string; lead?: string }) {
  return (
    <div className="flex max-w-[40rem] flex-col gap-1">
      <h2 id={id} className="intro-h2">
        {title}
      </h2>
      {lead && <p className="muted wrap-safe">{lead}</p>}
    </div>
  );
}

/**
 * The first screen for anyone not signed in: what রুটিন is, what it does and why, with sign-in right beside it so
 * a returning student isn't slowed down. A device that already has a routine from before accounts were required is
 * asked to sign in or create one; its data then moves into that account.
 */
export function Welcome() {
  const data = useData();
  const hasLocal = !!data.profile;
  const [saved, setSaved] = useState(false);
  // A routine sealed on this device (signed out, kept): it opens again after signing in.
  const [sealed, setSealed] = useState(false);
  const [mode, setMode] = useState<SignInMode>('signin');
  const panel = useRef<HTMLElement>(null);
  // Signing in always starts on Today, not on whatever page the last session ended (usually Settings).
  useEffect(() => {
    if (location.hash && location.hash !== '#/today') location.replace('#/today');
  }, []);
  useEffect(() => {
    if (!hasLocal) void hasAnyVault().then(setSealed, () => setSealed(false));
  }, [hasLocal]);

  // Buttons further down bring the sign-in panel into view, in the mode they name, and put the cursor in it.
  const toForm = (m: SignInMode) => {
    setMode(m);
    requestAnimationFrame(() => {
      panel.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      panel.current?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
    });
  };
  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });

  return (
    <div className="intro">
      <header className="intro-bar safe-x">
        <span className="flex items-center gap-2">
          <Logo />
          <span className="text-lg font-bold" lang="bn">
            রুটিন
          </span>
          <span className="small muted">unofficial</span>
        </span>
        {/* Named apart from the form's own Sign in button: this one only takes you there. */}
        <button type="button" className="btn btn-ghost ml-auto" aria-label="Go to sign in" onClick={() => toForm('signin')}>
          Sign in
        </button>
      </header>

      <main id="main" className="safe-x mx-auto flex w-full max-w-[72rem] min-w-0 flex-col">
        <div className="pt-[var(--space)]">
          <SiteNotice />
        </div>
        <section className="intro-hero" aria-labelledby="intro-title">
          <div className="flex min-w-0 flex-col gap-4">
            <p className="small font-semibold text-[var(--accent)]">For UIU students</p>
            <h1 id="intro-title" className="intro-title">
              Your whole trimester, <span className="whitespace-nowrap">ruled out</span> for you.
            </h1>
            <p className="intro-lead wrap-safe">
              <span lang="bn">রুটিন</span> builds every class of your term from UIU’s academic calendar, then keeps your CTs, assignments, attendance and marks in one
              place, on your phone and your laptop.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-primary" onClick={() => toForm('signup')}>
                Create your account
              </button>
              <button type="button" className="btn" onClick={() => scrollTo('intro-how')}>
                See how it works
              </button>
            </div>
            <p className="small muted">Free · Undergraduate, graduate and B.Pharm · Sign up with your UIU email</p>
          </div>

          <section ref={panel} className="intro-panel flex min-w-0 flex-col gap-3" aria-labelledby="welcome-signin">
            {!hasLocal && sealed && (
              <section className="flex flex-col gap-1 border-b border-[var(--rule)] pb-3" aria-labelledby="welcome-local">
                <h2 id="welcome-local" className="h2">
                  Your routine is still on this device
                </h2>
                <p className="small wrap-safe">Sign in and it opens.</p>
              </section>
            )}
            {hasLocal && (
              <section className="flex flex-col gap-2 border-b border-[var(--rule)] pb-3" aria-labelledby="welcome-local">
                <h2 id="welcome-local" className="h2">
                  Your routine is still on this device
                </h2>
                <p className="small wrap-safe">
                  রুটিন now needs an account. Sign in or create one with your UIU email, and the routine on this device moves into it. Nothing is deleted. To be safe, keep a
                  copy first.
                </p>
                <button
                  type="button"
                  className="btn self-start"
                  onClick={() =>
                    void exportBackup(data.db).then((b) => {
                      downloadBlob(new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' }), `routine-backup-${data.today}.json`);
                      setSaved(true);
                    })
                  }
                >
                  <Icon icon={Download} /> {saved ? 'Copy saved' : 'Save a copy (JSON)'}
                </button>
              </section>
            )}
            <h2 id="welcome-signin" className="h2">
              {mode === 'signup' ? 'Create your account' : 'Sign in'}
            </h2>
            <p className="small muted">
              {mode === 'signup'
                ? 'It takes a minute. Your routine is backed up and stays in sync on all your devices.'
                : 'Use your UIU email or username and password, or get a sign-in link by email. Your routine is backed up and stays in sync on all your devices.'}
            </p>
            {/* A new key when the mode changes from outside, so the form starts fresh in that mode. */}
            <SignInForm key={mode} startIn={mode} autoFocusEmail={mode === 'signin' && !hasLocal && matchMedia('(min-width: 1024px)').matches} />
          </section>
        </section>

        <section className="intro-section" aria-labelledby="intro-what">
          <SectionHead id="intro-what" title="What it does" lead="One place for everything a trimester asks of you, built around how UIU actually runs." />
          <ul className="intro-features">
            {FEATURES.map((f) => (
              <li key={f.title} className="flex min-w-0 gap-3">
                <span aria-hidden="true" className="intro-icon">
                  <Icon icon={f.icon} size={20} />
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-semibold wrap-safe">{f.title}</span>
                  <span className="small muted wrap-safe">{f.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="intro-section" aria-labelledby="intro-how">
          <SectionHead id="intro-how" title="How it works" lead="Three steps, once. After that it’s a glance a day." />
          <ol className="intro-steps">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex min-w-0 gap-3">
                <span aria-hidden="true" className="intro-step num">
                  {i + 1}
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-semibold wrap-safe">{s.title}</span>
                  <span className="small muted wrap-safe">{s.text}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>

        <section className="intro-section" aria-labelledby="intro-why">
          <SectionHead id="intro-why" title="Why you need it" lead="A trimester moves fast. These are the things that usually slip." />
          <dl className="intro-why">
            {WHY.map((w) => (
              <div key={w.problem} className="flex min-w-0 flex-col gap-0.5">
                <dt className="font-semibold wrap-safe">{w.problem}</dt>
                <dd className="muted wrap-safe">{w.answer}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="intro-section" aria-labelledby="intro-private">
          <SectionHead id="intro-private" title="Your routine stays yours" />
          <ul className="intro-features">
            <li className="flex min-w-0 gap-3">
              <span aria-hidden="true" className="intro-icon">
                <Icon icon={LockKeyhole} size={20} />
              </span>
              <span className="small muted wrap-safe">
                <span className="block font-semibold text-[var(--text)]">Saved with your account</span>
                Your courses, tasks and marks come back when you sign in, on any device. Forget your password? A link to your email gets you back in.
              </span>
            </li>
            <li className="flex min-w-0 gap-3">
              <span aria-hidden="true" className="intro-icon">
                <Icon icon={RefreshCw} size={20} />
              </span>
              <span className="small muted wrap-safe">
                <span className="block font-semibold text-[var(--text)]">The same on every device</span>
                Sign in on your phone and laptop and your routine follows you, backed up as you go.
              </span>
            </li>
            <li className="flex min-w-0 gap-3">
              <span aria-hidden="true" className="intro-icon">
                <Icon icon={Smartphone} size={20} />
              </span>
              <span className="small muted wrap-safe">
                <span className="block font-semibold text-[var(--text)]">Like an app, without the store</span>
                Add it to your home screen and it opens full screen, with reminders.
              </span>
            </li>
            <li className="flex min-w-0 gap-3">
              <span aria-hidden="true" className="intro-icon">
                <Icon icon={EyeOff} size={20} />
              </span>
              <span className="small muted wrap-safe">
                <span className="block font-semibold text-[var(--text)]">No ads, no tracking</span>
                Just your trimester.
              </span>
            </li>
          </ul>
        </section>

        <section className="intro-section" aria-labelledby="intro-faq">
          <SectionHead id="intro-faq" title="Questions" />
          <div className="intro-faq">
            {FAQ.map((f) => (
              <details key={f.q}>
                <summary className="font-semibold">
                  <span className="min-w-0 flex-1 wrap-safe">{f.q}</span>
                  <Icon icon={ChevronDown} size={18} className="intro-chevron shrink-0 text-[var(--muted)]" />
                </summary>
                <p className="muted wrap-safe">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="intro-section intro-end" aria-labelledby="intro-end">
          <h2 id="intro-end" className="intro-h2">
            Ready for this trimester?
          </h2>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className="btn btn-primary" onClick={() => toForm('signup')}>
              Create your account
            </button>
            <button type="button" className="btn" onClick={() => toForm('signin')}>
              I already have one
            </button>
          </div>
        </section>

        <footer className="small muted border-t border-[var(--rule)] py-6 text-center">
          Unofficial student project, not affiliated with any university ·{' '}
          <a href="#/privacy" className="underline">
            Privacy
          </a>{' '}
          ·{' '}
          <a href="#/terms" className="underline">
            Terms
          </a>{' '}
          ·{' '}
          <a href="#/developer" className="underline">
            About
          </a>
        </footer>
      </main>
    </div>
  );
}
