import { expect, test } from './test';

// The e2e server is the Cloudflare preview, so these are the headers the deployed site sends.
test('security headers, SPA fallback and cache rules', async ({ request }) => {
  const home = await request.get('/');
  expect(home.status()).toBe(200);
  const csp = home.headers()['content-security-policy'] ?? '';
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toMatch(/script-src 'self' 'sha256-[A-Za-z0-9+/=]+'/);
  expect(csp).not.toContain('unsafe-inline');
  expect(home.headers()['x-content-type-options']).toBe('nosniff');
  expect(home.headers()['cache-control']).toBe('no-cache');

  // Unknown paths get the app, not a 404.
  const deep = await request.get('/some/deep/link');
  expect(deep.status()).toBe(200);
  expect(await deep.text()).toContain('<div id="root">');

  expect((await request.get('/sw.js')).headers()['cache-control']).toBe('no-cache');
  const script = (await home.text()).match(/src="(\/assets\/[^"]+\.js)"/)![1]!;
  expect((await request.get(script)).headers()['cache-control']).toBe('public, max-age=31536000, immutable');
  // The headers file itself is not served as an asset.
  expect(await (await request.get('/_headers')).text()).not.toContain('Content-Security-Policy');
});

test('the browser enforces the CSP, and a violation fails the test', async ({ page }) => {
  test.fail(); // The auto fixture in ./test must turn the blocked inline script below into a failure.
  await page.goto('/');
  const ran = await page.evaluate(async () => {
    // WebKit reports the violation asynchronously: wait for it, so the fixture has seen it before the test ends.
    const reported = new Promise((resolve) => document.addEventListener('securitypolicyviolation', resolve, { once: true }));
    const s = document.createElement('script');
    s.textContent = 'window.__injected = true';
    document.head.append(s);
    await Promise.race([reported, new Promise((resolve) => setTimeout(resolve, 5000))]);
    return (window as unknown as { __injected?: boolean }).__injected === true;
  });
  expect(ran, 'inline script must be blocked').toBe(false);
});
