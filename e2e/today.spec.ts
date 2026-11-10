import { expect, test } from './test';
import { importSample, start } from './helpers';

// Sample data on Tue 3 Nov 2026, 10:00 Dhaka: CSE 1111 ran 08:30–09:50, MATH 1151 runs 09:51–11:10.

test('Today: next class, one-tap attendance, due soon and attendance alerts', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/today');

  const next = page.getByRole('region', { name: 'Class now' });
  await expect(next.getByText('MATH 1151')).toBeVisible();
  await expect(next.getByText('Now, until 11:10 AM')).toBeVisible();
  await expect(next.getByText('Room 402')).toBeVisible();

  // One tap marks attendance on the row; tapping again clears it.
  const row = page.getByRole('group', { name: /Attendance for CSE 1111/ });
  await row.getByRole('button', { name: 'Absent' }).click();
  await expect(row.getByRole('button', { name: 'Absent' })).toHaveAttribute('aria-pressed', 'true');
  // 2 present + 1 absent = 67% so far against an 80% minimum.
  const att = page.getByRole('region', { name: 'Attendance' });
  // Absences are still allowed, so the minimum can be met: a warning, not "below".
  await expect(att.getByText('CSE 1111: close to the minimum')).toBeVisible();
  await row.getByRole('button', { name: 'Present' }).click();
  await expect(row.getByRole('button', { name: 'Present' })).toHaveAttribute('aria-pressed', 'true');
  await expect(row.getByRole('button', { name: 'Absent' })).toHaveAttribute('aria-pressed', 'false');
  await expect(att).toHaveCount(0);

  // Due soon: assessments, official deadlines, in date order; done items and far-off ones are left out.
  const due = page.getByRole('region', { name: 'Coming up' });
  await expect(due.getByRole('listitem').filter({ hasText: /Assignment/ })).toContainText('Tomorrow');
  await expect(due.getByText('In 6 days').first()).toBeVisible();
  await expect(due.getByRole('button', { name: /Lab task/i })).toHaveCount(0);
  await expect(due.getByRole('button', { name: /Pay 1st installment/ })).toHaveCount(0);
  // Each deadline appears once on the whole page.
  await expect(page.getByText('Last day of advising and registration with fine (Tk. 500)')).toHaveCount(1);
});

test('Today: next class later in the day shows a countdown', async ({ page }) => {
  await start(page, 'courses');
  await page.getByRole('button', { name: 'Add course' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Course code').fill('CSE 3711');
  await dlg.getByLabel('Section').fill('J');
  await dlg.getByLabel('Title').fill('Computer Networks');
  await dlg.getByRole('button', { name: 'Sat', exact: true }).click();
  await dlg.getByRole('button', { name: 'Tue', exact: true }).click();
  await dlg.getByLabel('Starts').fill('13:51');
  await dlg.getByLabel('Ends').fill('15:10');
  await dlg.getByLabel('Room').fill('401');
  await dlg.getByRole('button', { name: 'Save course' }).click();
  await page.goto('/#/today');
  const next = page.getByRole('region', { name: 'Next class' });
  await expect(next.getByText('Starts in 3 h 51 min')).toBeVisible();
  await expect(next.getByText('Room 401')).toBeVisible();
});
