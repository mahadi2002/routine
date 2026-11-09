import { expect, test } from './test';
import { importSample } from './helpers';

test('Calendar: one nav item, a view switcher, deep links and the last view remembered', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importSample(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const label of ['Today', 'Calendar', 'Courses', 'Tasks', 'Settings']) await expect(nav.getByRole('link', { name: label, exact: true })).toBeVisible();
  for (const gone of ['Week', 'Month', 'Agenda', 'Trimester', 'Downloads', 'Export']) await expect(nav.getByRole('link', { name: gone, exact: true })).toHaveCount(0);
  // No layer list in the sidebar any more.
  await expect(nav.getByRole('switch')).toHaveCount(0);

  await nav.getByRole('link', { name: 'Calendar', exact: true }).click();
  const views = page.getByRole('navigation', { name: 'Calendar views' });
  await expect(views.getByRole('link', { name: 'Week' })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: 'Calendar', exact: true })).toHaveAttribute('aria-current', 'page');

  await views.getByRole('link', { name: 'Month' }).click();
  await expect(page).toHaveURL(/#\/month$/);
  await expect(views.getByRole('link', { name: 'Month' })).toHaveAttribute('aria-current', 'page');
  await views.getByRole('link', { name: 'Term' }).click();
  await expect(page).toHaveURL(/#\/trimester$/);

  // Calendar reopens on the last view; old links still work.
  await page.goto('/#/today');
  await nav.getByRole('link', { name: 'Calendar', exact: true }).click();
  await expect(page).toHaveURL(/#\/calendar$/);
  await expect(views.getByRole('link', { name: 'Term' })).toHaveAttribute('aria-current', 'page');
  // Day and Agenda became the Week sheet; old links land there.
  for (const old of ['day', 'agenda']) {
    await page.goto(`/#/${old}`);
    await expect(views.getByRole('link', { name: 'Week' })).toHaveAttribute('aria-current', 'page');
  }
  await expect(views.getByRole('link')).toHaveCount(3);
  await page.goto('/#/downloads');
  await expect(page.getByRole('heading', { name: 'Export', level: 1 })).toBeVisible();
});

test('Filter hides a course from the calendar without deleting it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importSample(page);
  // The CT is on Tue 10 Nov: next week's sheet lists it.
  await page.goto('/#/week');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('main').getByText(/Loops and arrays/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Filter' }).click();
  const dlg = page.getByRole('dialog', { name: 'Show on the calendar' });
  await dlg.getByRole('switch', { name: /CSE 1111/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /Filter.*1 hidden/ })).toBeVisible();
  await expect(page.getByRole('main').getByText(/Loops and arrays/)).toHaveCount(0);
  await page.goto('/#/courses');
  await expect(page.getByRole('heading', { name: 'CSE 1111' })).toBeVisible();
});

test('phone: bottom tabs are Today, Calendar, Courses, Marks and More', async ({ page }) => {
  await importSample(page);
  const tabs = page.getByRole('navigation', { name: 'Main' });
  for (const label of ['Today', 'Calendar', 'Courses', 'Marks']) await expect(tabs.getByRole('link', { name: label, exact: true })).toBeVisible();
  await expect(tabs.getByRole('link', { name: 'Tasks', exact: true })).toHaveCount(0);
  await tabs.getByRole('button', { name: 'More' }).click();
  const more = page.getByRole('dialog', { name: 'More' });
  await expect(more.getByRole('link', { name: 'Tuition fees' })).toHaveAttribute('href', '#/calculator@fees');
  await expect(more.getByRole('link', { name: 'Export' })).toBeVisible();
  for (const label of ['Tasks', 'Calculator', 'Settings']) await expect(more.getByRole('link', { name: label, exact: true })).toBeVisible();
});

// A link in the More sheet closes the sheet and opens its page in one tap; closing used to step back over the page change.
test('phone: links in the More sheet open their page', async ({ page }) => {
  await importSample(page);
  const tabs = page.getByRole('navigation', { name: 'Main' });
  for (const [label, route] of [['Calculator', '#/calculator'], ['Settings', '#/settings']]) {
    await tabs.getByRole('button', { name: 'More' }).click();
    await page.getByRole('dialog', { name: 'More' }).getByRole('link', { name: label, exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'More' })).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${route}$`));
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(new RegExp(`${route}$`));
  }
  // Back from there goes to the page before, not to the sheet.
  await page.goBack();
  await expect(page).toHaveURL(/#\/calculator$/);
  await expect(page.getByRole('dialog', { name: 'More' })).toHaveCount(0);
});

// Sat–Thu fits without sideways scrolling on laptop widths (Friday shows only when something is on it).
for (const width of [1024, 1280, 1366]) {
  test(`the routine sheet needs no sideways scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await importSample(page);
    await page.goto('/#/week');
    const grid = page.getByRole('region', { name: 'Routine sheet' });
    await grid.waitFor();
    const { scroll, client } = await grid.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(scroll, `${scroll} > ${client}`).toBeLessThanOrEqual(client + 1);
  });
}

test('Export opens as a sheet from the calendar, with the routine sheet as a PDF', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/week');
  await page.getByRole('button', { name: 'Export' }).click();
  const sheet = page.getByRole('dialog', { name: 'Export' });
  await expect(sheet.getByRole('button', { name: /Routine sheet \(PDF\)/ })).toBeVisible();
  await expect(sheet.getByRole('heading', { level: 1 })).toHaveCount(0);
  await sheet.getByRole('button', { name: /Routine sheet \(PDF\)/ }).click();
  const download = page.waitForEvent('download');
  await sheet.getByRole('button', { name: 'Download PDF' }).click();
  expect((await download).suggestedFilename()).toMatch(/^routine-weekly-.*\.pdf$/);
});
