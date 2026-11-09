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
    await throughKeyScreens(page);
  });
}

/**
 * Gets through the data-key screens: "Opening your data…" (waits) and a new key's recovery code (saves it). They come
 * a moment after signing in or setting up, so the handlers below and the profile handler both call this.
 */
/** The recovery code each page saved, for unlocking again after a reload when there's no password. */
const savedCodes = new WeakMap<Page, string>();

export async function throughKeyScreens(page: Page) {
  const opening = page.getByText('Opening your data…');
  const code = page.getByRole('heading', { name: 'Save your recovery code', level: 1 });
  for (let quiet = 0, i = 0; quiet < 3 && i < 120; i++) {
    if (await code.isVisible()) {
      const region = page.getByRole('region', { name: 'Your recovery code' });
      savedCodes.set(page, (await page.getByTestId('recovery-code').textContent())!.trim());
      await region.getByRole('checkbox', { name: /saved my recovery code/ }).check();
      await region.getByRole('button', { name: 'Continue' }).click();
      await code.waitFor({ state: 'detached' });
      quiet = 0;
    } else if (await opening.isVisible()) quiet = 0;
    else quiet++;
    await page.waitForTimeout(250);
  }
}

/** Saves the recovery code whenever a new data key shows it (tests that check it turn this off). */
export async function saveRecoveryCodeWhenAsked(page: Page) {
  await page.addLocatorHandler(page.getByRole('heading', { name: 'Save your recovery code', level: 1 }), () => throughKeyScreens(page));
  await page.addLocatorHandler(page.getByText('Opening your data…'), () => throughKeyScreens(page));
}

/** Unlocks with the recovery code this page saved (accounts without a password), whenever the app asks. */
export async function unlockWithSavedCodeWhenAsked(page: Page) {
  const heading = page.getByRole('heading', { name: 'Unlock your data', level: 1 });
  await page.addLocatorHandler(heading, async () => {
    await page.getByLabel('Password or recovery code').fill(savedCodes.get(page) ?? '');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await heading.waitFor({ state: 'detached' });
  });
}

/** Unlocks the encrypted data with the account's password whenever the app asks (after a reload). */
export async function unlockWhenAsked(page: Page, password: string) {
  const heading = page.getByRole('heading', { name: 'Unlock your data', level: 1 });
  await page.addLocatorHandler(heading, async () => {
    await page.getByLabel('Password or recovery code').fill(password);
    await page.getByRole('button', { name: 'Unlock' }).click();
    await heading.waitFor({ state: 'detached' });
  });
}

/**
 * Every test fails if the page breaks the Content-Security-Policy from `_headers`. The main
 * e2e server is the Cloudflare preview (workerd), so the real deployed headers apply.
 */
export const test = base.extend<{ cspViolations: void; autoProfile: boolean; profileHandler: void; autoRecoveryCode: boolean; recoveryCodeHandler: void; showWhatsNew: boolean; whatsNewHandler: void }>({
  /** Set to true to test the What's new card; otherwise it counts as seen, so it never covers what a test clicks. */
  showWhatsNew: [false, { option: true }],
  whatsNewHandler: [
    async ({ page, showWhatsNew }, use) => {
      if (!showWhatsNew) await page.addInitScript(() => localStorage.setItem('routine-whats-new-seen', '9999-12-31'));
      await use();
    },
    { auto: true },
  ],
  /** Set to false to test the recovery code dialog itself. */
  autoRecoveryCode: [true, { option: true }],
  recoveryCodeHandler: [
    async ({ page, autoRecoveryCode }, use) => {
      if (autoRecoveryCode) await saveRecoveryCodeWhenAsked(page);
      await use();
    },
    { auto: true },
  ],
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

/** For tests that reload without a server copy: the student has turned on "Keep a copy on this device". */
export async function keepDeviceCopy(page: Page) {
  await page.addInitScript(() => {
    const read = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith('routine-local-copy-') ? '1' : read.call(this, key);
    };
  });
}
