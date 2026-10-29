import type { Page } from '@playwright/test';

/** Tue 3 Nov 2026, 10:00 in Dhaka: inside Fall 2026. Only Date is fixed; timers run normally. */
export const NOW = new Date('2026-11-03T04:00:00Z');

export async function start(page: Page, route = 'today') {
  await page.clock.setFixedTime(NOW);
  await page.goto(`/#/${route}`);
  await page.getByRole('heading', { level: 1 }).first().waitFor();
}

/** Loads e2e/fixtures/sample-backup.json through Settings → Import. */
export async function importSample(page: Page) {
  await start(page, 'settings');
  page.once('dialog', (d) => void d.accept());
  await page.locator('input[type=file]').setInputFiles('e2e/fixtures/sample-backup.json');
  await page.getByText('Backup imported').waitFor();
}
