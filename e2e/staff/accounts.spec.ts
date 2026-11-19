import type { Page } from '@playwright/test';
import { expect, test, keepDeviceCopy } from '../test';

/** Accounts v2 against a mocked Supabase Auth and Storage API (this build points at http://127.0.0.1:54321). */
const UID = '11111111-2222-4333-8444-555555555555';

function fakeJwt(): string {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: UID, role: 'authenticated', exp: 4102444800 })}.sig`;
}

const user = (meta: Record<string, unknown>) => ({
  id: UID,
  aud: 'authenticated',
  role: 'authenticated',
  email: 'student@example.com',
  app_metadata: { provider: 'email' },
  user_metadata: meta,
  created_at: '2026-10-01T00:00:00Z',
});
const session = (meta: Record<string, unknown>) => ({ access_token: fakeJwt(), refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: user(meta) });

interface Calls {
  [k: string]: unknown[];
}

async function mockAuth(page: Page) {
  const calls: Calls = { token: [], signup: [], recover: [], otp: [], verify: [], resend: [], updateUser: [], upload: [], remove: [] };
  await page.route('**/rest/v1/**', (r) => r.fulfill({ json: [] }));
  // The account's wrapped data key stays on the "server" across reloads, as in the real table.
  let dataKey: unknown = null;
  await page.route('**/functions/v1/key-escrow', (r) => r.fulfill({ json: { saved: true } }));
  await page.route('**/rest/v1/data_keys**', (r) => {
    const m = r.request().method();
    if (m === 'POST') dataKey = r.request().postDataJSON();
    if (m === 'PATCH' && dataKey) Object.assign(dataKey as object, r.request().postDataJSON());
    return r.fulfill({ json: m === 'GET' ? (dataKey ? [dataKey] : []) : null });
  });
  await page.route('**/auth/v1/token?grant_type=password', async (r) => {
    const body = r.request().postDataJSON() as { email: string; password: string };
    calls.token!.push(body);
    if (body.password !== 'blue river stone') return r.fulfill({ status: 400, json: { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' } });
    await r.fulfill({ json: session({ has_password: true }) });
  });
  await page.route('**/auth/v1/signup**', async (r) => {
    calls.signup!.push(r.request().postDataJSON());
    await r.fulfill({ json: user({ has_password: true }) });
  });
  await page.route('**/auth/v1/recover**', async (r) => {
    calls.recover!.push(r.request().postDataJSON());
    await r.fulfill({ json: {} });
  });
  await page.route('**/auth/v1/otp**', async (r) => {
    calls.otp!.push(r.request().postDataJSON());
    await r.fulfill({ json: {} });
  });
  // The code from a confirmation or sign-in email: 12345678 is right, anything else has expired.
  await page.route('**/auth/v1/verify**', async (r) => {
    const body = r.request().postDataJSON() as { token: string };
    calls.verify!.push(body);
    if (body.token !== '12345678') return r.fulfill({ status: 403, json: { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' } });
    await r.fulfill({ json: session({ has_password: true }) });
  });
  await page.route('**/auth/v1/resend**', async (r) => {
    calls.resend!.push(r.request().postDataJSON());
    await r.fulfill({ json: {} });
  });
  await page.route('**/auth/v1/user**', async (r) => {
    if (r.request().method() !== 'PUT') return r.fulfill({ json: user({}) });
    const body = r.request().postDataJSON() as { data?: Record<string, unknown> };
    calls.updateUser!.push(body);
    await r.fulfill({ json: user(body.data ?? {}) });
  });
  await page.route('**/storage/v1/object/**', async (r) => {
    const m = r.request().method();
    if (m === 'POST' || m === 'PUT') {
      calls.upload!.push({ url: r.request().url(), type: r.request().headers()['content-type'], size: r.request().postDataBuffer()?.length ?? 0 });
      return r.fulfill({ json: { Key: 'avatars/x' } });
    }
    if (m === 'DELETE') {
      calls.remove!.push(r.request().postDataJSON());
      return r.fulfill({ json: [] });
    }
    // Download: a 1×1 PNG.
    return r.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') });
  });
  return calls;
}

async function signedIn(page: Page, meta: Record<string, unknown>) {
  await page.addInitScript((s) => localStorage.setItem('sb-127-auth-token', JSON.stringify(s)), session(meta));
}

test('sign in with email and password; a wrong password says so', async ({ page }) => {
  const calls = await mockAuth(page);
  await page.goto('/');
  await page.getByLabel('Email').fill('student@example.com');
  await page.getByLabel('Password', { exact: true }).fill('wrong password!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Wrong email or password.')).toBeVisible();
  await page.getByLabel('Password', { exact: true }).fill('blue river stone');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();
  expect(calls.token).toHaveLength(2);
  // Has a password already: no "Set a password" prompt.
  await expect(page.getByRole('dialog', { name: 'Set a password' })).toHaveCount(0);
});

test('signing in opens Today, even when the last session ended on Settings', async ({ page }) => {
  await mockAuth(page);
  await page.goto('/#/settings');
  await page.getByLabel('Email').fill('student@example.com');
  await page.getByLabel('Password', { exact: true }).fill('blue river stone');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/#\/today$/);
});

test('create an account: a UIU email, at least 10 characters with a strength hint, then confirm by email', async ({ page }) => {
  const calls = await mockAuth(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Create an account' }).click();
  // Only UIU addresses can sign up.
  await page.getByLabel('Email').fill('new@example.com');
  const pw = page.getByLabel('Password', { exact: true });
  await pw.fill('Blue-River-Stone-42');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Use your UIU student email, like name241001@bscse.uiu.ac.bd.')).toBeVisible();
  // A UIU address without the student ID digits can't make an account either.
  await page.getByLabel('Email').fill('alif@uiu.ac.bd');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Use your UIU student email, like name241001@bscse.uiu.ac.bd.')).toBeVisible();
  expect(calls.signup).toHaveLength(0);
  await page.getByLabel('Email').fill('newstudent263001@bscse.uiu.ac.bd');
  await pw.fill('short');
  await expect(page.getByText('Strength: Too short.')).toBeVisible();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Use at least 10 characters.').first()).toBeVisible();
  expect(calls.signup).toHaveLength(0);

  await pw.fill('Blue-River-Stone-42');
  await expect(page.getByText('Strength: Strong.')).toBeVisible();
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(pw).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(/We sent a code to confirm your account to newstudent263001@bscse.uiu.ac.bd/)).toBeVisible();
  expect(calls.signup).toMatchObject([{ email: 'newstudent263001@bscse.uiu.ac.bd', password: 'Blue-River-Stone-42', data: { has_password: true } }]);
});

test('the code from the confirmation email signs the new student in, in the same tab', async ({ page }) => {
  const calls = await mockAuth(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Email').fill('newstudent263001@bscse.uiu.ac.bd');
  await page.getByLabel('Password', { exact: true }).fill('Blue-River-Stone-42');
  await page.getByRole('button', { name: 'Create account' }).click();
  const code = page.getByLabel('Code from the email');
  await code.fill('123');
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await expect(page.getByText('Enter the code from the email: at least 6 digits.')).toBeVisible();
  expect(calls.verify).toHaveLength(0);
  // An old code: says so, and a new one can be sent.
  await code.fill('111111');
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await expect(page.getByText('That code is wrong or has expired. Check the newest email, or send a new code.')).toBeVisible();
  await page.getByRole('button', { name: 'Send a new code' }).click();
  await expect(page.getByText('We sent a new code to newstudent263001@bscse.uiu.ac.bd. Use the newest one.')).toBeVisible();
  expect(calls.resend).toMatchObject([{ type: 'signup', email: 'newstudent263001@bscse.uiu.ac.bd' }]);
  // Spaces from copying are fine.
  await code.fill('1234 5678');
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();
  expect(calls.verify!.at(-1)).toMatchObject({ type: 'signup', email: 'newstudent263001@bscse.uiu.ac.bd', token: '12345678' });
});

test('when the email limit is reached, sign-up says to try again in a few minutes', async ({ page }) => {
  await mockAuth(page);
  await page.route('**/auth/v1/signup**', (r) => r.fulfill({ status: 429, json: { code: 429, error_code: 'over_email_send_rate_limit', msg: 'email rate limit exceeded' } }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Email').fill('newstudent263001@bscse.uiu.ac.bd');
  await page.getByLabel('Password', { exact: true }).fill('Blue-River-Stone-42');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Too many emails are going out right now. Wait a few minutes, then try again.')).toBeVisible();
});

test('forgot password emails a reset link', async ({ page }) => {
  const calls = await mockAuth(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await page.getByLabel('Email').fill('student@example.com');
  await page.getByRole('button', { name: 'Email me a reset link' }).click();
  await expect(page.getByText(/we've sent a link to choose a new password/)).toBeVisible();
  expect(calls.recover).toMatchObject([{ email: 'student@example.com' }]);
});

test.describe('without a password', () => {
test.use({ autoRecoveryCode: false });
test('after an email-link or Google sign-in, the app offers to set a password; "Not now" is remembered', async ({ page }) => {
  await keepDeviceCopy(page);
  const calls = await mockAuth(page);
  await signedIn(page, {});
  await page.goto('/');
  const dlg = page.getByRole('dialog', { name: 'Set a password' });
  await expect(dlg).toBeVisible();
  await dlg.getByRole('button', { name: 'Not now' }).click();
  await expect(dlg).toHaveCount(0);
  // The first run's details are sealed to this device just after setup: let that finish before reloading.
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(2_500);
  // A reload can race the app's own (service worker) reload; either way the page comes back.
  await page.reload().catch(() => page.waitForLoadState());
  // The data stays open on this device.
  await expect(page.getByRole('heading', { name: 'Unlock your data' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible({ timeout: 20_000 });
  await expect(dlg).toHaveCount(0);

  // Still available in Settings.
  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'Set a password' }).click();
  const set = page.getByRole('dialog', { name: 'Set a password' });
  await set.getByLabel('New password').fill('blue river stone');
  await set.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByText(/Password saved/)).toBeVisible();
  expect(calls.updateUser).toMatchObject([{ password: 'blue river stone', data: { has_password: true } }]);
  await expect(page.getByRole('button', { name: 'Change password' })).toBeVisible();
});
});

test('change email from Settings sends a confirmation; only to a UIU address', async ({ page }) => {
  const calls = await mockAuth(page);
  await signedIn(page, { has_password: true });
  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'Change email' }).click();
  const dlg = page.getByRole('dialog', { name: 'Change email' });
  await dlg.getByLabel('New email').fill('me@example.org');
  await dlg.getByRole('button', { name: 'Send confirmation' }).click();
  await expect(page.getByText('Use your UIU student email, like name241001@bscse.uiu.ac.bd.')).toBeVisible();
  expect(calls.updateUser).toHaveLength(0);
  await dlg.getByLabel('New email').fill('me263001@bscse.uiu.ac.bd');
  await dlg.getByRole('button', { name: 'Send confirmation' }).click();
  await expect(page.getByText('Check me263001@bscse.uiu.ac.bd to confirm the change.')).toBeVisible();
  expect(calls.updateUser).toMatchObject([{ email: 'me263001@bscse.uiu.ac.bd' }]);
});

test('profile photo: resized on the device, uploaded to the private folder, shown, and removable', async ({ page }) => {
  const calls = await mockAuth(page);
  await signedIn(page, { has_password: true });
  await page.goto('/#/profile');
  const profile = page.getByRole('region', { name: 'Your details' });
  // A 600×400 PNG made in the page.
  const png = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 600;
    c.height = 400;
    c.getContext('2d')!.fillRect(0, 0, 600, 400);
    const b = await new Promise<Blob>((res) => c.toBlob((x) => res(x!), 'image/png'));
    return Array.from(new Uint8Array(await b.arrayBuffer()));
  });
  await profile.getByLabel('Choose a profile photo').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(png) });
  await expect(page.getByText('Photo updated')).toBeVisible();
  const up = calls.upload![0] as { url: string; type: string; size: number };
  expect(up.url).toMatch(new RegExp(`/storage/v1/object/avatars/${UID}/avatar\\.(webp|jpg)$`));
  expect(up.size).toBeLessThan(1024 * 1024);
  await expect(profile.getByRole('img', { name: 'Your profile photo' })).toHaveAttribute('src', /^blob:/);

  await profile.getByRole('button', { name: 'Remove photo' }).click();
  await expect(page.getByText('Photo removed')).toBeVisible();
  await expect(profile.getByRole('img', { name: 'Your profile photo' })).toHaveCount(0);
});

test('calendar link: made on request, copyable, opens as webcal, and can be replaced', async ({ page }) => {
  await mockAuth(page);
  const tokens = ['a'.repeat(64), 'b'.repeat(64)];
  const feedCalls: string[] = [];
  await page.route('**/rest/v1/calendar_feeds**', (r) => {
    // Settings reads the token; the sync's check for whether to upload the feed reads only the row (not counted).
    if (r.request().url().includes('select=token')) feedCalls.push(r.request().method());
    return r.fulfill({ json: [] });
  });
  await page.route('**/rest/v1/rpc/renew_calendar_feed', (r) => {
    feedCalls.push('renew');
    return r.fulfill({ json: tokens.shift() });
  });
  await signedIn(page, { has_password: true });
  page.on('dialog', (d) => void d.accept());
  await page.goto('/#/settings');
  const reminders = page.getByRole('region', { name: 'Reminders' });
  await reminders.getByRole('button', { name: 'Reminders' }).click();
  await reminders.getByRole('button', { name: 'Get a calendar link' }).click();
  const link = reminders.getByRole('textbox', { name: 'Calendar link' });
  await expect(link).toHaveValue(/\/functions\/v1\/calendar-feed\?token=a{64}$/);
  await expect(reminders.getByRole('link', { name: 'Open in calendar app' })).toHaveAttribute('href', /^webcal:\/\/.*token=a{64}$/);
  await reminders.getByRole('button', { name: 'Replace link' }).click();
  await expect(link).toHaveValue(/token=b{64}$/);
  await expect(page.getByRole('status')).toContainText('The old one has stopped working');
  expect(feedCalls).toEqual(['GET', 'renew', 'renew']);
});
