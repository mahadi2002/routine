import { audit } from './audit';
import { importSample } from './helpers';
import { expect, test } from './test';

// Sample data on Tue 3 Nov 2026: CSE 1111 (theory, Sat + Tue) with its lab CSE 1112 (Thu).

test('Courses groups each lab inside its theory card; the course page has details, attendance, assessments and notes', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/courses');

  // The lab is inside the theory card, not a separate top-level card.
  const theory = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'CSE 1111', level: 3 }) });
  await expect(theory.getByRole('heading', { name: 'CSE 1112', level: 4 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'CSE 1112', level: 3 })).toHaveCount(0);

  await theory.getByRole('link', { name: 'CSE 1111' }).click();
  await expect(page).toHaveURL(/#\/courses\//);
  await expect(page.getByRole('heading', { name: 'CSE 1111', level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' }).first().getByRole('link', { name: 'Courses' })).toHaveAttribute('aria-current', 'page');

  const about = page.getByRole('region', { name: 'About this course' });
  await expect(about.getByText('Sat + Tue · 8:30 AM–9:50 AM · Room 301')).toBeVisible();

  // The linked lab is shown on the theory course's page and links to its own page.
  const lab = page.getByRole('region', { name: 'Lab: CSE 1112' });
  await expect(lab).toBeVisible();

  // Assessments: edit and postpone from the page.
  const assessments = page.getByRole('region', { name: 'Assessments' });
  await expect(assessments.getByRole('button', { name: /^Edit CT, 10 Nov/ })).toBeVisible();
  await assessments.getByRole('button', { name: /^Postpone CT, 10 Nov/ }).click();
  const details = page.getByRole('dialog', { name: 'Details' });
  await details.getByLabel('Postpone to').fill('2026-11-14');
  await details.getByRole('button', { name: 'Postpone' }).click();
  await expect(page.getByText(/Postponed to Sat, 14 Nov/)).toBeVisible();
  await details.getByRole('button', { name: 'Close' }).click();
  await expect(assessments.getByRole('button', { name: /^Edit CT, 14 Nov/ })).toBeVisible();

  // Class log: past and today's classes can be marked; later ones are upcoming.
  const log = page.getByRole('region', { name: 'Classes' });
  const todayRow = log.getByRole('group', { name: /Attendance for class \d+, Tue, 3 Nov/ });
  await todayRow.getByRole('button', { name: 'Absent' }).click();
  await expect(todayRow.getByRole('button', { name: 'Absent' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'Attendance' }).getByText(/Absent 1/)).toBeVisible();
  await expect(log.getByText('Upcoming').first()).toBeVisible();

  // A note on a class.
  await log.getByRole('button', { name: /Add note for class 3/ }).click();
  await log.getByRole('textbox', { name: 'Note for class 3' }).fill('Loops and arrays; homework p. 42');
  await log.getByRole('button', { name: 'Save note' }).click();
  await expect(log.getByText('Loops and arrays; homework p. 42')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('region', { name: 'Classes' }).getByText('Loops and arrays; homework p. 42')).toBeVisible();

  // The lab's page says which theory course it belongs to.
  await page.getByRole('region', { name: 'Lab: CSE 1112' }).getByRole('link', { name: 'Open CSE 1112' }).click();
  await expect(page.getByRole('heading', { name: 'CSE 1112', level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'About this course' }).getByRole('link', { name: /CSE 1111/ })).toBeVisible();
});

test('an unknown course id shows "Course not found" with a way back', async ({ page }) => {
  await page.goto('/#/courses/nope');
  await expect(page.getByRole('heading', { name: 'Course not found', level: 1 })).toBeAttached();
  await expect(page.getByText('It may have been deleted.')).toBeVisible();
  await page.getByRole('link', { name: 'All courses' }).click();
  await expect(page.getByRole('heading', { name: 'Courses', level: 1 })).toBeVisible();
});

for (const width of [320, 768, 1440]) {
  test(`the course page fits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await importSample(page);
    await page.goto('/#/courses');
    await page.getByRole('link', { name: 'CSE 1111' }).first().click();
    await page.getByRole('heading', { name: 'CSE 1111', level: 1 }).waitFor();
    expect((await page.evaluate(audit)).map((p) => `${p.kind} ${p.detail}`)).toEqual([]);
  });
}
