import { importSample } from './helpers';
import { expect, test } from './test';

test('finishing work earns a warm note that says how early it was', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/tasks');
  // Due Sun 22 Nov; today is Tue 3 Nov.
  await page.getByRole('checkbox', { name: 'Done: Pay 1st installment' }).click();
  const note = page.getByRole('status').filter({ hasText: 'Pay 1st installment' });
  await expect(note).toContainText('19 days early');
  await expect(page.getByRole('checkbox', { name: 'Done: Pay 1st installment' })).toHaveAttribute('aria-checked', 'true');

  // Undoing says nothing; a late task is still encouraged.
  await page.getByRole('checkbox', { name: 'Done: Pay 1st installment' }).click();
  await page.getByRole('checkbox', { name: /^Done: Grade CSE 1111 lab reports/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Grade CSE 1111' })).toContainText(/still counts|Late is better than never/);
});

test('marking a CT done names the course', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/today');
  await page.getByRole('region', { name: 'Coming up' }).getByRole('button', { name: /^CT/ }).first().click();
  await page.getByRole('button', { name: 'Mark done', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /CT.* for CSE 1111/ })).toContainText('days early');
});
