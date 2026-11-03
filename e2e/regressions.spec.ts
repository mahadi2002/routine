import type { Page } from '@playwright/test';
import { importSample, start } from './helpers';
import { expect, test } from './test';

/** Regressions from the Phase 2 user-side test pass (U-02, U-04, U-05, U-06, U-08, U-16, U-17). */

async function openAddCourse(page: Page) {
  await page.goto('/#/courses');
  await page.getByRole('button', { name: 'Add course' }).first().click();
  return page.getByRole('dialog', { name: 'Add course' });
}

test('U-02: the Marks list wraps a long course title instead of scrolling sideways on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await importSample(page);
  await page.goto('/#/marks');
  await expect(page.getByRole('heading', { name: 'Marks', level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('U-04: double-clicking Save adds one course and one task', async ({ page }) => {
  await start(page, 'courses');
  const dlg = await openAddCourse(page);
  await dlg.getByLabel('Course code').fill('TST 1001');
  await dlg.getByLabel('Title').fill('Test double save');
  await dlg.getByRole('button', { name: 'Sat + Tue' }).click();
  await page.getByRole('button', { name: 'Save course' }).dblclick();
  await expect(page.getByText('Test double save')).toHaveCount(1);

  await page.goto('/#/tasks');
  await page.getByRole('button', { name: 'Add task' }).first().click();
  await page.getByRole('dialog').getByLabel('Task').fill('Test double task');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).dblclick();
  await expect(page.getByText('Test double task')).toHaveCount(1);
});

test('U-08: the same course code and section can’t be added twice', async ({ page }) => {
  await importSample(page);
  const dlg = await openAddCourse(page);
  await dlg.getByLabel('Course code').fill('cse 1111');
  await dlg.getByLabel('Section').fill('a');
  await dlg.getByLabel('Title').fill('Copy');
  await dlg.getByRole('button', { name: 'Sat + Tue' }).click();
  await page.getByRole('button', { name: 'Save course' }).click();
  await expect(dlg.getByText('You already have CSE 1111 · Sec A. Edit that course instead.')).toBeVisible();
});

test('U-05: typed text is not thrown away by Escape, a tap outside or a reload without asking', async ({ page }) => {
  await start(page, 'tasks');
  const asked: string[] = [];
  page.on('dialog', (d) => {
    asked.push(d.type());
    void d.dismiss(); // "Cancel": keep what was typed
  });
  await page.getByRole('button', { name: 'Add task' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Task').fill('Half-typed');
  await page.keyboard.press('Escape');
  await expect(dlg).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(dlg).toBeVisible();
  await expect(dlg.getByLabel('Task')).toHaveValue('Half-typed');
  expect(asked).toEqual(['confirm', 'confirm']);
  // Saying yes discards it.
  page.removeAllListeners('dialog');
  page.once('dialog', (d) => void d.accept());
  await dlg.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // An untouched dialog closes at once, without asking.
  let more = 0;
  page.on('dialog', (d) => {
    more++;
    void d.dismiss();
  });
  await page.getByRole('button', { name: 'Add task' }).first().click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(more).toBe(0);
});

test('U-06: Back closes an open form and stays on the page', async ({ page }) => {
  await start(page, 'today');
  await page.goto('/#/courses');
  await page.goto('/#/tasks');
  await page.getByRole('button', { name: 'Add task' }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/#\/tasks$/);
  // The next Back still goes to the page before.
  await page.goBack();
  await expect(page).toHaveURL(/#\/courses$/);
});

test('U-16 and U-17: text fields have sensible limits; every page has a heading', async ({ page }) => {
  await start(page, 'courses');
  const dlg = await openAddCourse(page);
  await expect(dlg.getByLabel('Title')).toHaveAttribute('maxlength', '150');
  await expect(dlg.getByLabel('Course code')).toHaveAttribute('maxlength', '20');
  await page.keyboard.press('Escape');
  await page.goto('/#/courses/no-such-course');
  await expect(page.getByRole('heading', { name: 'Course not found', level: 1 })).toBeAttached();
  await page.goto('/#/admin');
  await expect(page.getByRole('heading', { name: 'Staff only', level: 1 })).toBeVisible();
});

test('BUG-05: two courses at the same time are warned about, in the form and on Today', async ({ page }) => {
  // Sample: CSE 1111 meets Sat + Tue 8:30–9:50.
  await importSample(page);
  const dlg = await openAddCourse(page);
  await dlg.getByLabel('Course code').fill('TST 2002');
  await dlg.getByLabel('Title').fill('TEST clash course');
  await dlg.getByRole('button', { name: 'Sat + Tue' }).click();
  await expect(dlg.getByRole('status').filter({ hasText: /CSE 1111 .* and TST 2002 .* are both on Sat at the same time/ })).toBeVisible();
  await page.getByRole('button', { name: 'Save course' }).click();
  await expect(dlg).toBeHidden();
  await page.goto('/#/today');
  await expect(page.getByRole('region', { name: 'Warnings' })).toContainText('are both on Sat at the same time');
});
