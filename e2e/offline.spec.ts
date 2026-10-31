import { expect, test } from './test';
import { start } from './helpers';

test('works offline after the first visit (service worker)', async ({ page, context, browserName }) => {
  await start(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // Wait until the service worker controls the page and has precached the app.
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const manifest = await page.evaluate(async () => (await fetch('/manifest.webmanifest')).json());
  expect(manifest.display).toBe('standalone');

  // Playwright's WebKit can't navigate offline through a service worker ("internal error"), though
  // Safari itself can. There, check what the offline reload depends on: the app shell is precached.
  if (browserName === 'webkit') {
    const cached = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) urls.push(new URL(r.url).pathname);
      return urls;
    });
    const script = await page.evaluate(() => new URL((document.querySelector('script[type=module][src]') as HTMLScriptElement).src).pathname);
    expect(cached).toEqual(expect.arrayContaining(['/index.html', script, '/manifest.webmanifest']));
    return;
  }

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();
  await page.goto('/#/trimester');
  await expect(page.getByRole('heading', { name: /Fall 2026 overview/ })).toBeVisible();
});
