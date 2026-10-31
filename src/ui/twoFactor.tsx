import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState, type FormEvent } from 'react';
import { Field } from './components';

/** Staff powers need a second factor: set up an authenticator app once, then enter its code each sign-in. */
export function TwoFactorGate({ client, onVerified, reason }: { client: SupabaseClient; onVerified: () => void; reason: 'staff' | 'account' }) {
  const [step, setStep] = useState<{ mode: 'loading' } | { mode: 'verify'; factorId: string } | { mode: 'enroll'; factorId: string; qr: string; secret: string }>({ mode: 'loading' });
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const { data, error: e } = await client.auth.mfa.listFactors();
      if (e) return setError(e.message);
      const verified = data.totp.find((f) => f.status === 'verified');
      if (verified) return setStep({ mode: 'verify', factorId: verified.id });
      // Clear half-finished set-ups before starting a new one.
      for (const f of data.all.filter((f) => f.factor_type === 'totp' && f.status !== 'verified')) await client.auth.mfa.unenroll({ factorId: f.id });
      const enrolled = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'রুটিন' });
      if (enrolled.error) return setError(enrolled.error.message);
      setStep({ mode: 'enroll', factorId: enrolled.data.id, qr: enrolled.data.totp.qr_code, secret: enrolled.data.totp.secret });
    })();
  }, [client]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (step.mode === 'loading') return;
    setBusy(true);
    setError(null);
    const { error: e2 } = await client.auth.mfa.challengeAndVerify({ factorId: step.factorId, code: code.replace(/\s/g, '') });
    setBusy(false);
    if (e2) return setError(/invalid/i.test(e2.message) ? 'That code is not right. Check the time on your phone and try the newest code.' : e2.message);
    onVerified();
  }

  return (
    <section aria-labelledby="mfa-h" className="card pad flex max-w-[34rem] min-w-0 flex-col gap-3">
      <h2 id="mfa-h" className="h2">
        {step.mode === 'enroll' ? 'Set up two-step sign-in' : 'Enter your sign-in code'}
      </h2>
      {step.mode === 'loading' && !error && <p className="muted">Loading…</p>}
      {step.mode === 'enroll' && (
        <>
          <p className="wrap-safe">
            {reason === 'staff'
              ? 'Staff changes reach every student, so staff tools need a second step.'
              : 'A second step protects your account even if someone learns your password.'}{' '}
            Scan this code with an authenticator app (Google Authenticator, Microsoft Authenticator or similar), then enter the 6-digit code it shows.
          </p>
          <img src={step.qr} alt="QR code for your authenticator app" width={180} height={180} className="rounded-lg bg-white p-2" />
          <p className="small muted wrap-safe">
            Can't scan? Enter this key in the app instead: <code className="select-all">{step.secret}</code>
          </p>
        </>
      )}
      {step.mode === 'verify' && <p>Open your authenticator app and enter the current 6-digit code for রুটিন.</p>}
      {step.mode !== 'loading' && (
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 basis-40">
            <Field label="6-digit code">
              {(id) => <input id={id} className="input" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} />}
            </Field>
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy || code.replace(/\s/g, '').length !== 6}>
            {step.mode === 'enroll' ? 'Turn on' : 'Continue'}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="font-semibold text-[var(--danger)]">
          {error}
        </p>
      )}
    </section>
  );
}
