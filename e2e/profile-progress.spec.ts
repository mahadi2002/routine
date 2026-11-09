import { start } from './helpers';
import { expect, test } from './test';

test('Profile has its own page with your degree; a record before রুটিন sets the CGPA and progress', async ({ page }) => {
  await start(page, 'settings');
  await page.getByRole('link', { name: /Profile/ }).first().click();
  await expect(page).toHaveURL(/#\/profile$/);
  await expect(page.getByRole('region', { name: 'Your details' })).toBeVisible();
  const degree = page.getByRole('region', { name: 'Your degree' });
  await expect(degree).toContainText('0 of 141');
  await expect(degree).toContainText('CGPA 2.00 or more');
  await degree.getByRole('button', { name: 'Add your record before রুটিন' }).click();
  await degree.getByLabel('Credits completed').fill('300');
  await degree.getByRole('button', { name: 'Save' }).click();
  await expect(degree.getByRole('alert')).toContainText('0 to 250');
  await degree.getByLabel('Credits completed').fill('70.5');
  await degree.getByLabel('CGPA').fill('3.45');
  await degree.getByRole('button', { name: 'Save' }).click();
  await expect(degree).toContainText('3.45');
  await expect(degree).toContainText('70.5 of 141 · 70.5 to go');
  await expect(degree.getByRole('progressbar', { name: 'Degree progress' })).toHaveAttribute('aria-valuenow', '50');
});

test('the developer page: contact, socials and copyable payment details', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await start(page, 'settings');
  await page.getByRole('link', { name: /Made by Mahadi/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Made by Mahadi', level: 1 })).toBeVisible();
  for (const s of ['GitHub', 'LinkedIn', 'X', 'Instagram', 'Threads', 'Facebook']) await expect(page.getByRole('link', { name: s, exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: /Bangla QR code/ })).toBeVisible();
  await expect(page.getByText('01708081599')).toHaveCount(0);
  await expect(page.getByText(/Nobody from রুটিন will ever call/)).toBeVisible();
  await page.getByRole('button', { name: 'Copy Eastern Bank PLC. account number' }).click();
  await expect(page.getByRole('status')).toContainText('account number copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('1171240000282');
});
