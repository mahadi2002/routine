import type { Page } from '@playwright/test';
import { expect, test } from './test';
import { readFileSync } from 'node:fs';
import { importSample } from './helpers';

/** Stores a calendar version in the app's IndexedDB, as useCalendarRefresh does after a fetch. */
async function storeVersion(page: Page, version: unknown) {
  await page.evaluate(
    (v) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('routine');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction('calendarVersions', 'readwrite');
          tx.objectStore('calendarVersions').put(v);
          tx.oncomplete = () => {
            req.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    version,
  );
}

test('students see "Calendar updated: what changed" after a new version is published', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/today');
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();
  await expect(page.getByText('Calendar updated')).toHaveCount(0); // first run: nothing to announce

  const v1 = JSON.parse(readFileSync('data/calendars/uiu-263.json', 'utf8')).version;
  await storeVersion(page, {
    ...v1,
    id: 'uiu-263-next',
    version: v1.version + 1,
    publishedAt: '2026-11-02',
    rules: [...v1.rules, { id: 'h-2026-11-10', type: 'HOLIDAY', title: 'Special holiday', start: '2026-11-10' }],
  });
  await page.reload();

  const banner = page.getByRole('status').filter({ hasText: 'Calendar updated' });
  await expect(banner).toContainText(`version ${v1.version + 1}`);
  await banner.getByRole('button', { name: 'See what changed' }).click();
  const dialog = page.getByRole('dialog', { name: /what changed/ });
  await expect(dialog.getByText('Your CT for CSE 1111 is now on a holiday (Special holiday).')).toBeVisible();
  await expect(dialog.getByText('Holiday: Special holiday, Tue, 10 Nov')).toBeVisible();
  await expect(dialog.getByText(/CSE 1111.*no class on Tue, 10 Nov/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Got it' }).click();

  await expect(page.getByText('Calendar updated')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();
  await expect(page.getByText('Calendar updated')).toHaveCount(0);
  // The schedule now uses the new version: no CSE 1111 class on 10 Nov.
  await page.goto('/#/trimester');
  await expect(page.getByText(`calendar v${v1.version + 1}`)).toBeVisible();
});
