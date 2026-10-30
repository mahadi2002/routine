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
