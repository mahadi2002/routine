import { expect, test as base, type Page } from '@playwright/test';

/** Completes the three first-run setup steps whenever they appear. */
export async function completeProfileWhenAsked(page: Page) {
  await page.addLocatorHandler(page.getByRole('heading', { name: /set up your term/ }), async () => {
    await page.getByLabel('Full name').fill('Test Student');
    await page.getByLabel('Student ID').fill('011201234');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByLabel('Programme', { exact: true }).selectOption('cse');
    await page.getByLabel('Which trimester are you in now?').fill('1');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Start my term' }).click();
    await page.getByRole('heading', { name: /here’s your term/ }).waitFor({ state: 'detached' });
  });
}


/**
 * Every test fails if the page breaks the Content-Security-Policy from `_headers`. The main
 * e2e server is the Cloudflare preview (workerd), so the real deployed headers apply.
 */
export const test = base.extend<{ cspViolations: void; autoProfile: boolean; profileHandler: void }>({
  /** Set to false to test the profile step itself. */
  autoProfile: [true, { option: true }],
  profileHandler: [
    async ({ page, autoProfile }, use) => {
      if (autoProfile) await completeProfileWhenAsked(page);
      await use();
    },
    { auto: true },
  ],
  cspViolations: [
    async ({ page }, use) => {
      const seen: string[] = [];
      await page.exposeFunction('__cspViolation', (v: string) => void seen.push(v));
      await page.addInitScript(() => {
        const report = (window as unknown as { __cspViolation: (v: string) => void }).__cspViolation;
        // The most recent inline <style> added to the page, so a blocked one can be traced to its source.
        let lastStyle = '';
        new MutationObserver((records) => {
          for (const r of records)
            for (const n of r.addedNodes) if (n instanceof HTMLStyleElement) lastStyle = (n.textContent ?? '').replace(/\s+/g, ' ').slice(0, 120);
        }).observe(document, { childList: true, subtree: true });
        document.addEventListener('securitypolicyviolation', (e) =>
          report(
            `${e.effectiveDirective} blocked ${e.blockedURI || 'inline'} (${e.sourceFile}:${e.lineNumber})` +
              (e.effectiveDirective.startsWith('style') && lastStyle ? ` style: ${lastStyle}` : ''),
          ),
        );
      });
      await use();
      expect(seen, 'Content-Security-Policy violations').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
