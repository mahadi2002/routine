import { Copy, Download, Globe, Mail, ShieldCheck } from 'lucide-react';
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
  bank: {
    bank: 'Eastern Bank PLC.',
    name: 'MAHADI HASAN TANMAY',
    account: '1171240000282',
    branch: 'Moghbazar',
    district: 'Dhaka South',
    routing: '095274188',
  },
  qr: '/bangla-qr.png',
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
  const b = d.bank;
  return (
    <div className="dev-page flex min-w-0 flex-col gap-[var(--space)]">
      <ViewHeader title="Made by Mahadi" sub="রুটিন is a free, unofficial planner, built by a UIU student for UIU students." />

      <section aria-labelledby="dev-h" className="dev-panel flex min-w-0 flex-col gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="settings-monogram" aria-hidden="true">
            M
          </span>
          <div className="min-w-0">
            <h2 id="dev-h" className="h2 wrap-safe">
              {d.name}
            </h2>
            <p className="small muted">Developer of রুটিন</p>
          </div>
        </div>
        <p className="wrap-safe">If রুটিন saved you a missed CT or a lost evening, that's what it's for. Ideas, bugs and kind words are always welcome.</p>
        <ul className="grid gap-x-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr))]">
          <li className="flex min-h-[var(--tap)] min-w-0 items-center gap-2">
            <Icon icon={Globe} className="shrink-0 text-[var(--muted)]" />
            <a className="wrap-safe font-semibold text-[var(--accent)] underline" href={d.portfolio} target="_blank" rel="noopener noreferrer">
              mahadihasantanmay.com
            </a>
          </li>
          <li className="flex min-h-[var(--tap)] min-w-0 items-center gap-2">
            <Icon icon={Mail} className="shrink-0 text-[var(--muted)]" />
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

      <section aria-labelledby="coffee-h" className="dev-panel flex min-w-0 flex-col gap-4">
        <div>
          <h2 id="coffee-h" className="h2">
            Buy me a coffee
          </h2>
          <p className="wrap-safe">রুটিন is free and always will be. If you'd like to say thanks, any amount helps keep it running.</p>
        </div>
        <div className="dev-support">
          <figure className="dev-qr">
            <img src={d.qr} width={720} height={1244} loading="lazy" alt={`Bangla QR code to pay ${b.name} at ${b.bank} with any bank or mobile banking app`} />
            <a className="btn w-full" href={d.qr} download="mahadi-bangla-qr.png">
              <Icon icon={Download} /> Save QR
            </a>
          </figure>
          <div className="flex min-w-0 flex-col gap-3">
            <div>
              <h3 className="font-semibold">Scan with any bank or mobile banking app</h3>
              <p className="small muted wrap-safe">On a phone, save the QR and choose it from your gallery in your bank or mobile banking app.</p>
            </div>
            <div className="flex min-w-0 flex-col">
              <h3 className="font-semibold">Or send to {b.bank}</h3>
              <dl className="glance ruled">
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
          </div>
        </div>
        <p className="small flex items-start gap-2 border-t border-[var(--rule)] pt-3">
          <Icon icon={ShieldCheck} size={18} className="mt-0.5 shrink-0 text-[var(--accent)]" />
          <span className="wrap-safe">
            Support is always voluntary. Nobody from রুটিন will ever call, text or message you asking for money or an OTP. Send only to the details on this page.
          </span>
        </p>
      </section>
    </div>
  );
}
