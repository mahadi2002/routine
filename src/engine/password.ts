/**
 * Password rules for accounts. Pure: no UI or storage imports.
 * Supabase checks the minimum length on the server too (dashboard setting); this gives feedback while typing.
 */

export const MIN_PASSWORD = 10;

/** Why a password can't be used, or null when it's fine. */
export function passwordProblem(pw: string, email = ''): string | null {
  if (pw.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (pw.length > 72) return 'Use at most 72 characters.';
  const local = email.split('@')[0]?.toLowerCase() ?? '';
  if (local.length >= 4 && pw.toLowerCase().includes(local)) return "Don't use your email address in the password.";
  return null;
}

export interface Strength {
  /** 0 (very weak) to 4 (strong). */
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Too short' | 'Weak' | 'Fair' | 'Good' | 'Strong';
  hint?: string;
}

const COMMON = /^(password|qwerty|123456|abc123|letmein|welcome|iloveyou|admin|uiu|bangladesh)/i;

/** A rough strength estimate from length, variety and obvious patterns. Not a guarantee. */
export function passwordStrength(pw: string): Strength {
  if (pw.length < MIN_PASSWORD) return { score: 0, label: 'Too short', hint: `At least ${MIN_PASSWORD} characters.` };
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  const repeats = /(.)\1{2,}/.test(pw) || /(0123|1234|2345|3456|4567|5678|6789|abcd|bcde|cdef)/i.test(pw);
  let score = 1;
  if (pw.length >= 12) score++;
  if (pw.length >= 16) score++;
  if (classes >= 3) score++;
  if (repeats || COMMON.test(pw)) score = Math.max(1, score - 2);
  const s = Math.min(4, score) as Strength['score'];
  const label = (['Too short', 'Weak', 'Fair', 'Good', 'Strong'] as const)[s];
  const hint =
    s >= 3 ? undefined : repeats || COMMON.test(pw) ? 'Avoid common words, repeats and sequences.' : pw.length < 16 ? 'Longer is stronger: try a few unrelated words.' : 'Mix in capitals, numbers or symbols.';
  return { score: s, label, hint };
}
