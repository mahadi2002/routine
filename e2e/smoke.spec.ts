import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { start } from './helpers';

test('add a course, add a CT, tick attendance, export .ics', async ({ page }) => {
  await start(page, 'courses');

  // Add a course (Sat + Tue shortcut).
  await page.getByRole('button', { name: '+ Add course' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Course code').fill('cse 1111');
  await dlg.getByLabel('Section').fill('a');
  await dlg.getByLabel('Title').fill('Structured Programming Language');
  await dlg.getByRole('button', { name: 'Sat + Tue' }).click();
  await dlg.getByLabel('Starts').fill('08:30');
  await dlg.getByLabel('Ends').fill('09:50');
  await dlg.getByLabel('Room').fill('301');
  await dlg.getByRole('button', { name: 'Save course' }).click();
  await expect(page.getByRole('heading', { name: 'CSE 1111' })).toBeVisible();
  await expect(page.getByText('0 present · 0 absent · 3 not ticked · 24 classes in total')).toBeVisible();

  // Today (Tue 3 Nov): tap the class, then "+ CT" = 2 taps.
  await page.goto('/#/today');
  await page.getByRole('button', { name: /Class: CSE 1111/ }).click();
  const details = page.getByRole('dialog', { name: 'Details' });
  await details.getByRole('button', { name: '+ CT' }).click();
  await expect(page.getByText('Added CT for CSE 1111 on 3 Nov')).toBeVisible();

  // Tick attendance in the same sheet.
  await details.getByRole('button', { name: '✓ Present' }).click();
  await expect(details.getByRole('button', { name: '✓ Present' })).toHaveAttribute('aria-pressed', 'true');
  await expect(details.getByText('100% attended')).toBeVisible();
  await details.getByRole('button', { name: 'Close' }).click();

  // The CT shows up in the agenda.
  await page.goto('/#/agenda');
  await expect(page.getByRole('button', { name: /CT: CT · CSE 1111/ })).toBeVisible();

  // Export .ics.
  await page.goto('/#/downloads');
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
  await page.getByRole('button', { name: '+ Add course' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Course code').fill('CSE 2213');
  await dlg.getByLabel('Title').fill('Discrete Mathematics');
  await dlg.getByRole('button', { name: 'Sun + Wed' }).click();
  await dlg.getByRole('button', { name: 'Save course' }).click();

  await page.getByRole('button', { name: 'Add', exact: true }).click(); // 1
  await page.getByRole('button', { name: /CT \/ assessment/ }).click(); // 2
  await page.getByRole('button', { name: 'Save', exact: true }).click(); // 3 (course, CT and next class date are defaults)
  await expect(page.getByText('Added CT for CSE 2213 on Wed, 4 Nov')).toBeVisible();
});
