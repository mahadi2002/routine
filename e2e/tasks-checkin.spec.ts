import { importSample } from './helpers';
import { expect, test } from './test';

test('a task can be a deadline, a time period or a from–to span', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/tasks');
  await page.getByRole('button', { name: 'Add task' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Task').fill('Study for CT 2');
  const when = dlg.getByRole('group', { name: "How it's timed" });
  await when.getByRole('button', { name: 'Time period' }).click();
  await dlg.getByLabel('Day').fill('2026-11-07');
  await dlg.getByLabel('From').fill('18:00');
  await dlg.getByLabel('To').fill('16:00');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(dlg.getByRole('alert')).toHaveText('The end time must be after the start time.');
  await dlg.getByLabel('To').fill('20:00');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // It sits in the day at its time.
  await page.goto('/#/agenda');
  await expect(page.getByRole('main').getByRole('button', { name: /Study for CT 2/ })).toContainText('6:00 PM');

  await page.goto('/#/tasks');
  await page.getByRole('button', { name: 'Add task' }).first().click();
  await dlg.getByLabel('Task').fill('Term project');
  await when.getByRole('button', { name: 'From – to' }).click();
  await dlg.getByLabel('First day').fill('2026-11-20');
  await dlg.getByLabel('Last day').fill('2026-11-10');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(dlg.getByRole('alert')).toHaveText('The first day must be on or before the last day.');
  await dlg.getByLabel('Last day').fill('2026-12-01');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('main').getByText('Term project')).toBeVisible();
});

test('missed tasks show on Today, gently', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/today');
  // The sample's lab-report grading task was due Mon 2 Nov; today is Tue 3 Nov.
  const missed = page.getByRole('region', { name: /^Missed/ });
  await expect(missed).toContainText('Grade CSE 1111 lab reports');
  await expect(missed).toContainText('it\'s fine to move on');
});

test('after finals: "I passed everything" ends in congratulations; grades give a GPA', async ({ page }) => {
  await importSample(page);
  // Fall 2026 finals end 1 Feb 2027.
  await page.clock.setFixedTime(new Date('2027-02-05T04:00:00Z'));
  await page.goto('/#/today');
  await page.reload();
  const card = page.getByRole('region', { name: /How did Fall 2026 go/ });
  await card.getByRole('button', { name: 'Enter my grades' }).click();
  const dlg = page.getByRole('dialog', { name: 'Your grades' });
  await dlg.getByLabel('Grade for CSE 1111').selectOption('A');
  await dlg.getByLabel('Grade for CSE 2213').selectOption('B+');
  await expect(dlg).toContainText('Term GPA so far: 3.67 from 6 credits.');
  await dlg.getByRole('button', { name: 'Save' }).click();
  const review = page.getByRole('dialog', { name: 'Fall 2026 in review' });
  await expect(review).toContainText('Congratulations, Test! You finished Fall 2026 with nothing failed.');
  await expect(review).toContainText('3.67');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Fall 2026 is done' })).toContainText('Nothing failed. Well done.');
});
