import { expect, test } from '@playwright/test';
import { start } from './helpers';

// CI builds without a Supabase project: the app must stay fully usable, local-only.
test('without a Supabase project the app is local-only and says so', async ({ page }) => {
  await start(page, 'settings');
  await expect(page.getByRole('heading', { name: 'Account and sync' })).toBeVisible();
  await expect(page.getByText(/Accounts are not set up on this copy/)).toBeVisible();
  await expect(page.getByRole('button', { name: /sign-in link/ })).toHaveCount(0);
});

test('privacy page is reachable from settings', async ({ page }) => {
  await start(page, 'settings');
  await page.getByRole('link', { name: 'Privacy' }).first().click();
  await expect(page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible();
  await expect(page.getByText('We never ask for or store your student ID.')).toBeVisible();
});
