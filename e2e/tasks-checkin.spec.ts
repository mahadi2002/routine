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
  await page.goto('/#/search');
  await page.getByLabel(/^Search courses/).fill('Study for CT');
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

test('a task with no date can be deleted from the Tasks page, and the delete undone', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/tasks');
  await page.getByRole('button', { name: 'Add task' }).first().click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  await dlg.getByLabel('Task').fill('Undated chore');
  await dlg.getByRole('button', { name: 'Save' }).click();
  const main = page.getByRole('main');
  await main.getByText('Undated chore').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(main.getByText('Undated chore')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(main.getByText('Undated chore')).toBeVisible();
});

test('missed tasks show on Today, gently', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/today');
  // The sample's lab-report grading task was due Mon 2 Nov; today is Tue 3 Nov.
  const missed = page.getByRole('region', { name: /^Missed/ });
  await expect(missed).toContainText('Grade CSE 1111 lab reports');
  await expect(missed).toContainText('let them go and move on');
  // Letting it go removes it, and it stays gone.
  await missed.getByRole('button', { name: /^Let it go: Grade CSE 1111 lab reports/ }).click();
  await expect(page.getByRole('region', { name: /^Missed/ })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('region', { name: /^Missed/ })).toHaveCount(0);
});

test("with carry-over on, yesterday's unticked task moves to Today instead of Missed", async ({ page }) => {
  await importSample(page);
  // Today is Tue 3 Nov; the lab-report grading task was due Mon 2 Nov.
  await page.getByRole('button', { name: /^Unfinished tasks/ }).click();
  const toggle = page.getByRole('switch', { name: /Move unfinished tasks to the next day/ });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await page.goto('/#/today');
  const main = page.getByRole('main');
  await expect(main.getByText('1 task moved from yesterday')).toBeVisible();
  await expect(main.getByRole('button', { name: /Grade CSE 1111 lab reports/ }).first()).toBeVisible();
  // It was the sample's only missed item, so Missed is gone.
  await expect(page.getByRole('region', { name: /^Missed/ })).toHaveCount(0);
  // It stays moved after a reload, and its details say where it came from.
  await page.reload();
  await main.getByRole('button', { name: /Grade CSE 1111 lab reports/ }).first().click();
  await expect(page.getByRole('dialog')).toContainText('Moved from yesterday');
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
  await expect(dlg).toContainText('Term GPA so far: 3.67 from 6 graded credits.');
  // Congratulations only once every course has a grade.
  await dlg.getByLabel('Grade for CSE 1112').selectOption('A');
  await dlg.getByLabel('Grade for MATH 1151').selectOption('B');
  await dlg.getByLabel('Grade for EEE 2113').selectOption('A-');
  await expect(dlg).toContainText(/Term GPA: \d\.\d\d from \d+ graded credits\./);
  await dlg.getByRole('button', { name: 'Save' }).click();
  const review = page.getByRole('dialog', { name: 'Fall 2026 in review' });
  await expect(review).toContainText('Congratulations, Test! You finished Fall 2026 with nothing failed.');
  await review.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('region', { name: 'Fall 2026 is done' })).toContainText('Nothing failed. Well done.');
});

test('an "every day" task is ticked one day at a time', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/tasks');
  await page.getByRole('button', { name: 'Add task' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Task').fill('Study 1 hour');
  await dlg.getByLabel('Due date').fill('2026-11-03');
  await dlg.getByLabel('Repeats').selectOption('Every day');
  // Runs to the end of the trimester unless changed.
  await expect(dlg.getByText('The end of the trimester.')).toBeVisible();
  await dlg.getByLabel('First day').fill('2026-11-03');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Today (Tue 3 Nov) is on the list; ticking it marks that day only.
  const main = page.getByRole('main');
  await main.getByRole('checkbox', { name: /^Done: Study 1 hour, Tue.*3 Nov/ }).click();
  await expect(main.getByRole('region', { name: 'Done' }).getByRole('checkbox', { name: /Study 1 hour, Tue.*3 Nov/ })).toHaveAttribute('aria-checked', 'true');
  const tomorrow = main.getByRole('region', { name: 'To do' }).getByRole('checkbox', { name: /^Done: Study 1 hour, Wed.*4 Nov/ });
  await expect(tomorrow).toHaveAttribute('aria-checked', 'false');
  await expect(main.getByText('Every day').first()).toBeVisible();

  // The calendar shows tomorrow's still open; a day later, the unticked Wednesday is missed.
  await page.clock.setFixedTime(new Date('2026-11-05T04:00:00Z'));
  await page.reload();
  await page.goto('/#/today');
  const missed = page.getByRole('region', { name: /^Missed/ });
  await expect(missed.getByRole('button', { name: /^Mark done: Study 1 hour/ })).toHaveCount(1);
  await page.goto('/#/tasks');
  await expect(main.getByRole('region', { name: 'Missed' }).getByRole('checkbox', { name: /Study 1 hour, Wed.*4 Nov/ })).toHaveAttribute('aria-checked', 'false');
});
