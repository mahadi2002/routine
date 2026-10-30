import { completeProfileWhenAsked, expect, test } from './test';
import { importSample } from './helpers';

// Chromium with an iPhone user agent: checks the app's iOS handling, not WebKit itself.
test.use({
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});

test('iPhone Safari: warns that local data can be cleared, and explains Add to Home Screen', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/today');
  const notice = page.getByRole('region', { name: 'Keep your data' });
  await expect(notice).toContainText('Add to Home Screen');
  await notice.getByRole('button', { name: 'Got it' }).click();
  await expect(notice).toHaveCount(0);
  await page.reload();
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await expect(page.getByRole('region', { name: 'Keep your data' })).toHaveCount(0);

  await page.goto('/#/settings');
  await expect(page.getByText(/Safari keeps data for home-screen apps/)).toBeVisible();
});

test('form fields use at least 16px text, so iOS does not zoom on focus', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/courses');
  await page.getByRole('button', { name: 'Add course' }).first().click();
  await page.getByRole('dialog').getByLabel('Course code').waitFor();
  // Fields you type into or pick from; iOS does not zoom on checkboxes or radios.
  const sizes = await page.getByRole('dialog').locator('input:not([type=checkbox]):not([type=radio]), select, textarea').evaluateAll((els) =>
    els.filter((e) => (e as HTMLElement).offsetParent).map((e) => parseFloat(getComputedStyle(e).fontSize)),
  );
  expect(sizes.length).toBeGreaterThan(3);
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(16);
});

test('no iPhone notice on other platforms', async ({ browser }) => {
  const page = await browser.newPage({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36' });
  await completeProfileWhenAsked(page);
  await importSample(page);
  await page.goto('/#/today');
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await expect(page.getByRole('region', { name: 'Keep your data' })).toHaveCount(0);
  await page.close();
});
