import { expect, test } from './test';
import { readFile } from 'node:fs/promises';
import { start } from './helpers';

test('add a course, add a CT, tick attendance, export .ics', async ({ page }) => {
  await start(page, 'courses');

  // Add a course (Sat + Tue).
  await page.getByRole('button', { name: 'Add course' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Course code').fill('cse 1111');
  await dlg.getByLabel('Section').fill('a');
  await dlg.getByLabel('Title').fill('Structured Programming Language');
  await dlg.getByRole('button', { name: 'Sat', exact: true }).click();
  await dlg.getByRole('button', { name: 'Tue', exact: true }).click();
  await dlg.getByLabel('Starts').fill('08:30');
  await dlg.getByLabel('Ends').fill('09:50');
  await dlg.getByLabel('Room').fill('301');
  await dlg.getByRole('button', { name: 'Save course' }).click();
  await expect(page.getByRole('heading', { name: 'CSE 1111' })).toBeVisible();
  await expect(page.getByText('Present 0 · Absent 0 · Not marked 3 · 24 classes this trimester')).toBeVisible();

  // Today (Tue 3 Nov): tap the class, then "+ CT" = 2 taps.
  await page.goto('/#/today');
  await page.getByRole('button', { name: /Class: CSE 1111/ }).click();
  const details = page.getByRole('dialog', { name: 'Details' });
  await details.getByRole('button', { name: 'CT', exact: true }).click();
  await expect(page.getByText('Added CT for CSE 1111 on 3 Nov')).toBeVisible();

  // Tick attendance in the same sheet.
  await details.getByRole('button', { name: 'Present', exact: true }).click();
  await expect(details.getByRole('button', { name: 'Present', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(details.getByText('100% attended')).toBeVisible();
  await details.getByRole('button', { name: 'Close' }).click();

  // The CT shows up in search.
  await page.goto('/#/search');
  await page.getByLabel(/^Search courses/).fill('CT 1111');
  await expect(page.getByRole('button', { name: /CT: CT · CSE 1111/ }).first()).toBeVisible();

  // Export .ics.
  await page.goto('/#/export');
  await page.getByRole('button', { name: /Calendar file \(\.ics\)/ }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download .ics' }).click()]);
  expect(download.suggestedFilename()).toBe('routine-uiu-263.ics');
  const ics = await readFile((await download.path())!, 'utf8');
  expect(ics).toContain('BEGIN:VCALENDAR');
  expect(ics).toMatch(/RRULE:FREQ=WEEKLY;WKST=SA;BYDAY=SA,TU;UNTIL=/);
  expect(ics).toContain('EXDATE;TZID=Asia/Dhaka:20261107T083000');
  expect(ics).toContain('SUMMARY:CT CSE 1111');
});

test('quick add a CT from the + button in 3 taps', async ({ page }) => {
  await start(page, 'courses');
  await page.getByRole('button', { name: 'Add course' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Course code').fill('CSE 2213');
  await dlg.getByLabel('Title').fill('Discrete Mathematics');
  await dlg.getByRole('button', { name: 'Sun', exact: true }).click();
  await dlg.getByRole('button', { name: 'Wed', exact: true }).click();
  await dlg.getByRole('button', { name: 'Save course' }).click();

  await page.goto('/#/today'); // the round + lives on every page except Courses and Tasks, which have their own Add
  await page.getByRole('button', { name: 'Add', exact: true }).click(); // 1
  await page.getByRole('button', { name: /CT \/ assessment/ }).click(); // 2
  await page.getByRole('button', { name: 'Save', exact: true }).click(); // 3 (course, CT and next class date are defaults)
  await expect(page.getByText('Added CT for CSE 2213 on Wed, 4 Nov')).toBeVisible();
});

test('a course with no fixed time slot (FYDP) can be saved and edited', async ({ page }) => {
  await start(page, 'courses');
  await page.getByRole('button', { name: 'Add course' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Course code').fill('CSE 4000B');
  await dlg.getByLabel('Section').fill('X');
  await dlg.getByLabel('Title').fill('FYDP II');
  // Without a day the form explains the way out.
  await dlg.getByRole('button', { name: 'Save course' }).click();
  await expect(dlg.getByRole('alert')).toContainText('No fixed time slot');
  await dlg.getByLabel(/No fixed time slot/).check();
  await expect(dlg.getByLabel('Starts')).toHaveCount(0);
  await dlg.getByRole('button', { name: 'Save course' }).click();
  await expect(page.getByText('Added CSE 4000B')).toBeVisible();

  // The course card: the nearest ancestor of its heading that also holds the card's Edit button.
  const card = page.getByRole('heading', { name: /CSE 4000B/ }).locator('xpath=ancestor::*[.//button[normalize-space()="Edit"]][1]');
  await expect(card.getByText('No fixed time slot')).toBeVisible();
  await expect(card.getByText('No class times yet')).toHaveCount(0);

  // Editing keeps the choice.
  await card.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('dialog').getByLabel(/No fixed time slot/)).toBeChecked();
});
