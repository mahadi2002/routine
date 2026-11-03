import { ViewHeader } from './shared';

/** Terms of use, in plain language. Readable before signing in. */
export function TermsView() {
  return (
    <article className="flex min-w-0 max-w-[48rem] flex-col gap-3">
      <ViewHeader title="Terms of use" sub="Plain language. Last changed 4 November 2026." />
      <section className="card pad flex flex-col gap-2">
        <h2 className="h2">What রুটিন is</h2>
        <p>
          রুটিন is a free, unofficial study planner made by a student for UIU students. It is not made, checked or endorsed by United International University. Official
          calendars, routines, results and notices from UIU always come first: if রুটিন and UIU disagree, UIU is right.
        </p>
      </section>
      <section className="card pad flex flex-col gap-2">
        <h2 className="h2">Your account</h2>
        <ul className="list-inside list-disc">
          <li>You need an account to use রুটিন, and you sign up with your UIU email address.</li>
          <li>Keep your password to yourself. You are responsible for what is done with your account.</li>
          <li>One person, one account. Don't sign up for someone else or pretend to be someone else, including with your username.</li>
          <li>You can delete your account at any time in Settings; your data is deleted with it.</li>
        </ul>
      </section>
      <section className="card pad flex flex-col gap-2">
        <h2 className="h2">Using it fairly</h2>
        <ul className="list-inside list-disc">
          <li>Don't share section templates, reports or messages that are false, offensive, or that contain someone else's personal details.</li>
          <li>Don't try to read other people's data, get around the app's limits, or overload it.</li>
          <li>We may remove content or close an account that breaks these terms.</li>
        </ul>
      </section>
      <section className="card pad flex flex-col gap-2">
        <h2 className="h2">No guarantees</h2>
        <p>
          রুটিন is offered as it is, without warranty. We work to keep it accurate and available, but dates, credits, fees and calculations can be wrong or out of date.
          Check anything important with UIU. Keep your own copy of important data (Settings → Your data).
        </p>
      </section>
      <section className="card pad flex flex-col gap-2">
        <h2 className="h2">Your data and changes to these terms</h2>
        <p>
          How your data is handled is explained on the{' '}
          <a href="#/privacy" className="underline">
            Privacy
          </a>{' '}
          page. If these terms change, the date at the top changes and the app tells you the next time you open it.
        </p>
      </section>
    </article>
  );
}
