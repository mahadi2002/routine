import type { Page } from '@playwright/test';
import { expect, test } from '../test';
import { addProfile, addUser, install, newServer, type Server } from './supabaseMock';

/**
 * Accounts (updates 3 and 4) against the stand-in, which applies the same username rules as the database
 * (supabase/tests/profiles.test.ts proves them on the real SQL). TEST DATA ONLY.
 */
test.use({ autoProfile: false });

const NOW = new Date('2026-11-03T04:00:00Z');

async function signIn(page: Page, s: Server, who: string, password: string) {
  await page.clock.setFixedTime(NOW);
  await install(page, s);
  await page.goto('/');
  await page.getByLabel('Email').fill(who);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test('a new UIU account picks a username, and the programme and intake batch fill in the rest', async ({ page }) => {
  const s = newServer();
  const u = addUser(s, 'trahman263001@bscse.uiu.ac.bd', 'test only new student river');
  addProfile(s, u, { programme_id: 'cse' });
  await signIn(page, s, u.email, u.password);

  // Setup asks for a username first; reserved and badly formed names are refused by the server's rules.
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Full name').fill('TEST Rahman');
  await page.getByLabel('Student ID').fill('999000401');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('That username is reserved.')).toBeVisible();
  await page.getByLabel('Username').fill('t.rahman');
  await page.getByRole('button', { name: 'Continue' }).click();

  // The programme comes from the email address (@bscse → BSCSE); the intake picks the curriculum and the term.
  await expect(page.getByLabel('Programme', { exact: true })).toHaveValue('cse');
  await page.getByLabel(/Intake batch/).selectOption('241');
  await expect(page.getByLabel('Curriculum', { exact: true })).toHaveValue('spring-2023-to-spring-2026');
  await expect(page.getByLabel('Which trimester are you in now?')).toHaveValue('9');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Start my term' }).click();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening), TEST/, level: 1 })).toBeVisible();
  expect(s.profiles.get(u.id)).toMatchObject({ username: 't.rahman', programme_id: 'cse', intake: '241', setup_complete: true });
});

test('setup suggests a username from the email, and a reload keeps the answers', async ({ page }) => {
  const s = newServer();
  const u = addUser(s, 'tnusrat2630123@bsds.uiu.ac.bd', 'test only new student river');
  addProfile(s, u, { programme_id: 'ds' });
  await signIn(page, s, u.email, u.password);
  await expect(page.getByText('Your answers are saved to your account when you finish.')).toBeVisible();
  // The username comes after the student's own details, already filled in from the address.
  await expect(page.getByLabel('Username')).toHaveValue('tnusrat2630123');
  await page.getByLabel('Full name').fill('TEST Nusrat');
  await page.getByLabel('Student ID').fill('999000403');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Programme', { exact: true })).toHaveValue('ds');
  await page.reload();
  await expect(page.getByLabel('Programme', { exact: true })).toHaveValue('ds');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Start my term' }).click();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening), TEST/, level: 1 })).toBeVisible();
  expect(s.profiles.get(u.id)).toMatchObject({ username: 'tnusrat2630123', programme_id: 'ds', setup_complete: true });
});

async function reachProgrammeStep(page: Page, s: Server, email: string, programme: string | null) {
  const u = addUser(s, email, 'test only setup river');
  addProfile(s, u, { programme_id: programme });
  await signIn(page, s, u.email, u.password);
  await page.getByLabel('Username').fill('t.sample');
  await page.getByLabel('Full name').fill('TEST Sample');
  await page.getByLabel('Student ID').fill('999000402');
  await page.getByRole('button', { name: 'Continue' }).click();
}

test('setup reads the programme and the batch from a UIU address', async ({ page }) => {
  await reachProgrammeStep(page, newServer(), 'tsample2410001@bscse.uiu.ac.bd', 'cse');
  await expect(page.getByLabel('Programme', { exact: true })).toHaveValue('cse');
  await expect(page.getByLabel(/Intake batch/)).toHaveValue('241');
  await expect(page.getByLabel('Curriculum', { exact: true })).toHaveValue('spring-2023-to-spring-2026');
  await expect(page.getByLabel('Which trimester are you in now?')).toHaveValue('9');
});

test('a domain that is not the degree short name still names the programme', async ({ page }) => {
  await reachProgrammeStep(page, newServer(), 'tsample2430001@baeng.uiu.ac.bd', 'english');
  await expect(page.getByLabel('Programme', { exact: true })).toHaveValue('english');
  await expect(page.getByLabel(/Intake batch/)).toHaveValue('243');
});

test('MBA and EMBA share a domain, so the student chooses the programme', async ({ page }) => {
  await reachProgrammeStep(page, newServer(), 'tsample2630001@mba.uiu.ac.bd', 'mba');
  await expect(page.getByLabel('Programme', { exact: true })).toHaveValue('');
});

test('sign in with a username, in any case; a wrong password and an unknown name get the same answer', async ({ page }) => {
  const s = newServer();
  const u = addUser(s, 'bkhan231044@bseee.uiu.ac.bd', 'test only username river');
  addProfile(s, u, { username: 'bkhan', programme_id: 'eee', intake: '231', setup_complete: true });
  await signIn(page, s, 'nobody.here', 'test only username river');
  await expect(page.getByText('Wrong username or password.')).toBeVisible();
  await page.getByLabel('Email').fill('BKhan');
  await page.getByLabel('Password', { exact: true }).fill('wrong password here');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Wrong username or password.')).toBeVisible();
  await page.getByLabel('Password', { exact: true }).fill('test only username river');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  // Set up already on the server, nothing on this device yet: the profile step still asks for the local details.
  await expect(page.getByLabel('Full name')).toBeVisible();
  await expect(page.getByLabel('Username')).toHaveCount(0);
  expect(s.calls.some((c) => c.path === '/functions/v1/sign-in-username' && c.status === 200)).toBe(true);
});

test('an older account without a username sets one in Settings', async ({ page }) => {
  const s = newServer();
  const u = addUser(s, 'old.friend@example.com', 'test only older account river');
  addProfile(s, u, { setup_complete: true });
  await signIn(page, s, u.email, u.password);
  await page.getByLabel('Full name').fill('TEST Older');
  await page.getByLabel('Student ID').fill('999000402');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Programme', { exact: true }).selectOption('eee');
  await page.getByLabel('Which trimester are you in now?').fill('3');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Start my term' }).click();
  await page.goto('/#/settings');
  await expect(page.getByText('No username yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Set a username' }).click();
  const dlg = page.getByRole('dialog', { name: 'Set a username' });
  await dlg.getByLabel('Username').fill('Old.Friend');
  await dlg.getByRole('button', { name: 'Save username' }).click();
  await expect(page.getByText('Your username is old.friend')).toBeVisible();
  expect(s.profiles.get(u.id)?.username).toBe('old.friend');
});
