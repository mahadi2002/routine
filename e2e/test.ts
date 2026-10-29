import { expect, test as base } from '@playwright/test';

/**
 * Every test fails if the page breaks the Content-Security-Policy from `_headers`. The main
 * e2e server is the Cloudflare preview (workerd), so the real deployed headers apply.
 */
export const test = base.extend<{ cspViolations: void }>({
  cspViolations: [
    async ({ page }, use) => {
      const seen: string[] = [];
      await page.exposeFunction('__cspViolation', (v: string) => void seen.push(v));
      await page.addInitScript(() =>
        document.addEventListener('securitypolicyviolation', (e) =>
          (window as unknown as { __cspViolation: (v: string) => void }).__cspViolation(`${e.effectiveDirective} blocked ${e.blockedURI || 'inline'} (${e.sourceFile}:${e.lineNumber})`),
        ),
      );
      await use();
      expect(seen, 'Content-Security-Policy violations').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
