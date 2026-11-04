import { importSample } from './helpers';
import { expect, test } from './test';

// Sample data on Tue 3 Nov 2026: CSE 1111 meets Sat + Tue 08:30–09:50.

test('a new assessment takes the class time on its date, and warns about conflicts before saving', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/courses');
  await page.getByRole('link', { name: 'CSE 1111' }).first().click();
  // The course page, not the list (whose cards have their own Assessment buttons), before going on.
  await expect(page.getByRole('heading', { name: 'CSE 1111', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Assessment', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: 'Add assessment' });

  // Today is a class day: the class time is used.
  await expect(dlg.getByLabel('Date')).toHaveValue('2026-11-03');
  await expect(dlg.getByText('At the class time, 8:30 AM–9:50 AM.')).toBeVisible();

  // 7 Nov is a holiday (no class): no time, and a warning before saving.
  await dlg.getByLabel('Date').fill('2026-11-07');
  await expect(dlg.getByText('No class that day, so no time is set.')).toBeVisible();
  await expect(dlg.getByRole('status').filter({ hasText: /holiday \(National Revolution and Solidarity Day\)/ })).toBeVisible();

  // A mid outside the mid-term window is flagged too.
  await dlg.getByRole('button', { name: 'Mid', exact: true }).click();
  await dlg.getByLabel('Date').fill('2026-11-21');
  await expect(dlg.getByRole('status').filter({ hasText: /outside the mid-term exams window/ })).toBeVisible();

  // A plain class day: no warning, the class time, and it saves at that time.
  await dlg.getByRole('button', { name: 'CT', exact: true }).click();
  await dlg.getByLabel('Date').fill('2026-11-17');
  await expect(dlg.getByRole('status')).toHaveCount(0);
  await dlg.getByRole('button', { name: 'More options' }).click();
  await expect(dlg.getByLabel('Starts (optional)')).toHaveValue('08:30');
  await expect(dlg.getByLabel('Ends (optional)')).toHaveValue('09:50');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/Added CT for CSE 1111 on Tue, 17 Nov/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Assessments' }).getByRole('button', { name: /CT · CSE 1111.*8:30 AM/ })).toBeVisible();
});

test('a makeup-day class shows "Online" instead of the room', async ({ page }) => {
  await importSample(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/#/week');
  // Thu 5 Nov runs Saturday's classes online.
  const cell = page.getByRole('region', { name: 'Routine sheet' }).getByRole('button', { name: /^CSE 1111.*Online \(makeup\).*Thu, 5 Nov/ });
  await expect(cell).toContainText('Online (makeup)');
  await expect(cell).not.toContainText('301');
});
