import { audit } from './audit';
import { NOW } from './helpers';
import { expect, test } from './test';

test.use({ autoProfile: false });

test('first run: three steps, each checked; the term at a glance; the greeting and suggested courses', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /set up your term/ })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Step 1 of 3' })).toBeVisible();

  // Step 1: name and student ID are required; the greeting name is optional.
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Enter your name.')).toBeVisible();
  await expect(page.getByText('Enter your student ID.')).toBeVisible();
  await expect(page.getByLabel('Full name')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Full name').fill('Mahadi Hasan Tanmay');
  await expect(page.getByText(`Leave it empty and we'll say "Mahadi".`)).toBeVisible();
  await page.getByLabel(/What should we call you/).fill('Tanmay');
  await page.getByLabel('Student ID').fill('12ab');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('A student ID is 6 to 12 digits.')).toBeVisible();
  await page.getByLabel('Student ID').fill('011 201 234');
  await page.getByRole('button', { name: 'Continue' }).click();

  // Step 2: programme, then its curriculum batch and the current trimester.
  await expect(page.getByRole('heading', { name: 'Your programme', level: 1 })).toBeFocused();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Choose your programme.')).toBeVisible();
  await page.getByLabel('Programme', { exact: true }).selectOption({ label: 'Electrical & Electronic Engineering (BSEEE)' });
  await expect(page.getByLabel('Curriculum')).toHaveValue('batch-231-onward-spring-2023');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Enter which trimester you are in.')).toBeVisible();
  // Back keeps what was typed.
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByLabel('Full name')).toHaveValue('Mahadi Hasan Tanmay');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Programme', { exact: true }).selectOption({ label: 'Computer Science and Engineering (BSCSE)' });
  await page.getByLabel('Which trimester are you in now?').fill('3');
  await page.getByRole('button', { name: 'Continue' }).click();

  // Step 3: the term at a glance, this trimester's courses from the curriculum, and the theme.
  await expect(page.getByRole('heading', { name: 'Tanmay, here’s your term' })).toBeVisible();
  const glance = page.getByRole('region', { name: 'This trimester' });
  await expect(glance).toContainText('27 Oct – 20 Jan · 13 weeks');
  await expect(glance).toContainText('Mid-terms');
  await expect(page.getByRole('region', { name: 'Usually in your 3rd trimester' })).toContainText('CSE 2215');
  await page.getByRole('radio', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByRole('button', { name: 'Start my term' }).click();

  // Today greets by the chosen name and shows the term week.
  await expect(page.getByRole('heading', { name: 'Good morning, Tanmay', level: 1 })).toBeVisible();
  await expect(page.getByText('Week 2 of 13 · Fall 2026')).toBeVisible();
  const plan = page.getByRole('region', { name: 'Your 3rd trimester' });
  await expect(plan.getByRole('listitem')).toHaveCount(5);

  // Adding a suggested course fills in the course form.
  await plan.getByRole('button', { name: 'Add CSE 2216 Data Structure and Algorithms I Laboratory' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByLabel('Course code')).toHaveValue('CSE 2216');
  await expect(dlg.getByLabel('Title')).toHaveValue('Data Structure and Algorithms I Laboratory');
  await expect(dlg.getByRole('button', { name: 'Lab', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');

  // The Profile page shows the whole profile.
  await page.reload();
  await page.goto('/#/profile');
  const profile = page.getByRole('region', { name: 'Your details' });
  await expect(profile.getByText('Computer Science and Engineering')).toBeVisible();
  await expect(profile.getByText('3rd trimester')).toBeVisible();
  await expect(profile.getByText('011201234')).toBeVisible();
});

test('the privacy page is reachable before setup', async ({ page }) => {
  await page.goto('/#/privacy');
  await expect(page.getByRole('heading', { name: /set up your term/ })).toHaveCount(0);
  await expect(page.getByText(/Your student ID is part of your profile/)).toBeVisible();
});

for (const width of [320, 768, 1440]) {
  test(`the setup steps fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await page.getByRole('heading', { name: /set up your term/ }).waitFor();
    expect((await page.evaluate(audit)).map((p) => `${p.kind} ${p.detail}`)).toEqual([]);
    await page.getByLabel('Full name').fill('Test Student');
    await page.getByLabel('Student ID').fill('011201234');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByLabel('Programme', { exact: true }).selectOption('cse');
    await page.getByLabel('Which trimester are you in now?').fill('1');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('region', { name: 'This trimester' }).waitFor();
    expect((await page.evaluate(audit)).map((p) => `${p.kind} ${p.detail}`)).toEqual([]);
  });
}

test('BUG-10: a reload in the middle of setup keeps the answers and the step', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  const asked: string[] = [];
  page.on('dialog', (d) => {
    asked.push(d.type());
    void d.dismiss();
  });
  await page.getByLabel('Full name').fill('TEST Reload');
  await page.getByLabel('Student ID').fill('999000777');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Programme', { exact: true }).selectOption('eee');
  // A reload (or a phone closing the tab) no longer loses anything, so it doesn't need to ask.
  await page.reload();
  expect(asked).toEqual([]);
  await expect(page.getByLabel('Programme', { exact: true })).toHaveValue('eee');
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByLabel('Full name')).toHaveValue('TEST Reload');
  await expect(page.getByLabel('Student ID')).toHaveValue('999000777');
});
