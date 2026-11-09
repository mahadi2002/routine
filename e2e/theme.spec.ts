import { expect, test } from './test';

const chrome = (page: import('@playwright/test').Page) => page.locator('meta[name="theme-color"]').getAttribute('content');

test('the top bar switches between paper and blackboard by keyboard; the choice is remembered', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 }); // On phones the switch lives in More and Settings.
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/#/today');
  const bar = page.locator('header[data-top-bar]');
  await expect(bar.getByRole('link', { name: /রুটিন/ })).toBeVisible();
  const toggle = bar.getByRole('button', { name: 'Theme: Same as device' });
  await expect(page.locator('html')).not.toHaveClass(/dark/);

  await toggle.focus();
  await page.keyboard.press('ArrowDown');
  const menu = page.getByRole('menu', { name: 'Theme' });
  await expect(menu.getByRole('menuitemradio', { name: 'Same as device' })).toBeFocused();
  await expect(menu.getByRole('menuitemradio', { name: 'Same as device' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowUp'); // Dark
  await page.keyboard.press('Enter');
  await expect(menu).toHaveCount(0);
  await expect(page.locator('html')).toHaveClass(/dark/);
  expect(await chrome(page)).toBe('#14171c');
  await expect(bar.getByRole('button', { name: 'Theme: Dark' })).toBeFocused();

  // Remembered after a reload, and Settings shows the same choice.
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.goto('/#/settings');
  await expect(page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Light' }).click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await expect(bar.getByRole('button', { name: 'Theme: Light' })).toBeVisible();
  expect(await chrome(page)).toBe('#fbfbfb');

  // Escape closes the menu without changing anything.
  await bar.getByRole('button', { name: 'Theme: Light' }).click();
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveClass(/dark/);
});

test('"Same as device" follows the device', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/#/today');
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).not.toHaveClass(/dark/);
});
