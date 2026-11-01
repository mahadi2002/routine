import { Coffee, Copy, Globe, Mail, ShieldCheck } from 'lucide-react';
import { useToast } from '../components';
import { Icon } from '../icons';
import { ViewHeader } from './shared';

/** The developer's own details, published by him for this page. Static text: the app never handles payments. */
const DEVELOPER = {
  name: 'Mahadi Hasan Tanmay',
  portfolio: 'https://mahadihasantanmay.com',
  email: 'mahadihasantanmay.2002@gmail.com',
  links: [
    { label: 'GitHub', href: 'https://github.com/mahadi2002' },
    { label: 'LinkedIn', href: 'https://linkedin.com/in/mahadi-hasan-tanmay-b5657528a' },
    { label: 'X', href: 'https://x.com/MHTanmay2002' },
    { label: 'Instagram', href: 'https://www.instagram.com/therealmahadi2002/' },
    { label: 'Threads', href: 'https://www.threads.com/@therealmahadi2002' },
    { label: 'Facebook', href: 'https://facebook.com/therealmahadi2002' },
  ],
  mobile: { number: '01708081599', services: 'bKash, Nagad or Rocket' },
  banks: [
    {
      bank: 'Eastern Bank Ltd.',
      name: 'MAHADI HASAN TANMAY',
      account: '1171240000282',
      branch: 'Moghbazar',
      district: 'Dhaka South',
      routing: '095274188',
    },
    {
      bank: 'BRAC Bank Ltd.',
      name: 'MAHADI HASAN TANMAY',
      account: '1056749010001',
      branch: 'Shantinagar SME Service Center',
      district: 'Dhaka South',
      routing: '060274289',
    },
  ],
};

function CopyButton({ value, label }: { value: string; label: string }) {
  const toast = useToast();
  return (
    <button
      type="button"
      className="btn btn-ghost min-w-[var(--tap)] px-2"
      aria-label={`Copy ${label}`}
      title={`Copy ${label}`}
      onClick={() =>
        void navigator.clipboard.writeText(value).then(
          () => toast(`${label} copied`),
          () => toast(`Couldn't copy. ${label}: ${value}`),
        )
      }
    >
      <Icon icon={Copy} size={18} />
    </button>
  );
}

/** Who made রুটিন, how to reach him, and an optional "buy a coffee". */
export function DeveloperView() {
  const d = DEVELOPER;
  return (
    <div className="flex min-w-0 flex-col gap-[var(--space)]">
      <ViewHeader title="Made by Mahadi" sub="রুটিন is a free, unofficial planner, built by a UIU student for UIU students." />

      <section aria-labelledby="dev-h" className="card pad flex min-w-0 flex-col gap-3">
        <h2 id="dev-h" className="h2">
          {d.name}
        </h2>
        <p className="wrap-safe">
          If রুটিন saved you a missed CT or a lost evening, that's what it's for. Ideas, bugs and kind words are always welcome.
        </p>
        <ul className="flex flex-col">
          <li className="flex min-h-[var(--tap)] items-center gap-2 border-t border-[var(--rule)]">
            <Icon icon={Globe} className="text-[var(--muted)]" />
            <a className="wrap-safe font-semibold text-[var(--accent)] underline" href={d.portfolio} target="_blank" rel="noopener noreferrer">
              mahadihasantanmay.com
            </a>
          </li>
          <li className="flex min-h-[var(--tap)] items-center gap-2 border-t border-[var(--rule)]">
            <Icon icon={Mail} className="text-[var(--muted)]" />
            <a className="wrap-safe font-semibold text-[var(--accent)] underline" href={`mailto:${d.email}`}>
              {d.email}
            </a>
          </li>
        </ul>
        <div className="flex flex-wrap gap-1.5" aria-label="Social media">
          {d.links.map((l) => (
            <a key={l.label} className="chip inline-flex items-center" href={l.href} target="_blank" rel="noopener noreferrer">
              {l.label}
            </a>
          ))}
        </div>
      </section>

      <section aria-labelledby="coffee-h" className="card pad flex min-w-0 flex-col gap-3">
        <h2 id="coffee-h" className="h2 flex items-center gap-2">
          <Icon icon={Coffee} className="text-[var(--accent)]" /> Buy me a coffee
        </h2>
        <p className="wrap-safe">রুটিন is free and always will be. If you'd like to say thanks, any amount helps keep it running.</p>
        <p className="small flex items-start gap-2 rounded-[var(--radius)] bg-[var(--surface-2)] p-3">
          <Icon icon={ShieldCheck} size={18} className="mt-0.5 shrink-0 text-[var(--accent)]" />
          <span className="wrap-safe">
            Support is always voluntary. Nobody from রুটিন will ever call, text or message you asking for money or an OTP. Send only to the details on this page.
          </span>
        </p>

        <h3 className="mt-2 font-semibold">Mobile banking</h3>
        <div className="flex min-w-0 items-center gap-2 border-t border-[var(--rule)] py-1">
          <span className="min-w-0 flex-1">
            <span className="num block text-lg font-bold">{d.mobile.number}</span>
            <span className="small muted">{d.mobile.services} (Send Money)</span>
          </span>
          <CopyButton value={d.mobile.number} label="Mobile number" />
        </div>

        {d.banks.map((b) => (
          <div key={b.account} className="flex min-w-0 flex-col">
            <h3 className="mt-2 font-semibold">{b.bank}</h3>
            <dl className="glance border-t border-[var(--rule)] pt-2">
              <dt>Account name</dt>
              <dd className="wrap-safe">{b.name}</dd>
              <dt>Account no.</dt>
              <dd className="flex items-center gap-1">
                <span className="num font-semibold">{b.account}</span>
                <CopyButton value={b.account} label={`${b.bank} account number`} />
              </dd>
              <dt>Branch</dt>
              <dd className="wrap-safe">
                {b.branch}, {b.district}
              </dd>
              <dt>Routing no.</dt>
              <dd className="flex items-center gap-1">
                <span className="num">{b.routing}</span>
                <CopyButton value={b.routing} label={`${b.bank} routing number`} />
              </dd>
            </dl>
          </div>
        ))}
      </section>
    </div>
  );
}
