import { audit } from './audit';
import { NOW } from './helpers';
import { expect, test } from './test';

test.use({ autoProfile: false });

test('new students fill in their profile first; it picks the calendar and suggests courses', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Set up your profile' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);

  // Every field is required.
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Enter your name.')).toBeVisible();
  await expect(page.getByText('Choose your department.')).toBeVisible();
  await expect(page.getByText('Enter your student ID.')).toBeVisible();
  await expect(page.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Student ID').fill('12ab');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('A student ID is 6 to 12 digits.')).toBeVisible();

  await page.getByLabel('Name').fill('Test Student');
  await page.getByLabel('Department').selectOption({ label: 'Computer Science and Engineering (BSCSE)' });
  await page.getByLabel('Student ID').fill('011 201 234');
  await page.getByLabel('Admitted in').selectOption({ label: 'Fall 2022 (223)' });
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();

  // Remembered after a reload.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();

  // Settings shows it, with the calendar the department follows.
  await page.goto('/#/settings');
  const profile = page.getByRole('region', { name: 'Profile' });
  await expect(profile.getByText('Computer Science and Engineering')).toBeVisible();
  await expect(profile.getByText('011201234')).toBeVisible();
  await expect(profile.getByText('Fall 2022')).toBeVisible();
  await expect(profile.getByText('Fall 2026')).toBeVisible();

  // Adding a course: a code from the department's list fills in the title and type.
  await page.goto('/#/courses');
  await page.getByRole('button', { name: 'Add course' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Course code').fill('CSE 3422');
  await expect(dlg.getByLabel('Title')).toHaveValue('Software Engineering Laboratory');
  await expect(dlg.getByRole('button', { name: 'Lab', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('the privacy page is reachable before the profile is filled in', async ({ page }) => {
  await page.goto('/#/privacy');
  await expect(page.getByRole('heading', { name: 'Set up your profile' })).toHaveCount(0);
  await expect(page.getByText(/Your student ID is part of your profile/)).toBeVisible();
});

for (const width of [320, 768, 1440]) {
  test(`the profile step fits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await page.getByRole('heading', { name: 'Set up your profile' }).waitFor();
    expect((await page.evaluate(audit)).map((p) => `${p.kind} ${p.detail}`)).toEqual([]);
  });
}
