import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { audit } from './audit';
import { NOW } from './helpers';
import { expect, test } from './test';

/** Update 7: deadlines on Today, and the degree page (audit, next-term planner, retakes, warnings, graduation checklist). */
test.use({ autoProfile: false });

/** A BSCSE student on the Spring 2023 curriculum (its course list has prerequisites), in their 4th trimester. */
async function setUp(page: Page) {
  await page.clock.setFixedTime(NOW);
  await page.goto('/#/today');
  await page.getByLabel('Full name').fill('Test Student');
  await page.getByLabel('Student ID').fill('011201234');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Programme', { exact: true }).selectOption('cse');
  await page.getByLabel('Curriculum', { exact: true }).selectOption('spring-2023-to-spring-2026');
  await page.getByLabel('Which trimester are you in now?').fill('4');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Start my term' }).click();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();
}

test('Today lists the official deadlines of the next two weeks, soonest first, and not the teachers’ ones', async ({ page }) => {
  await setUp(page);
  const card = page.getByRole('region', { name: 'Coming up' });
  await expect(card.getByRole('listitem')).toHaveText([/^Tomorrow.*Last day to apply for grade change/, /^In 6 days.*Last day of advising and registration/, /^In 6 days.*Last day to drop with 50%/]);
  await expect(card).not.toContainText('grade submission');
  await expect(card).not.toContainText('installment');
});

test('the degree page: mark results, audit by requirement, plan next term with prerequisites and load, retakes, warnings', async ({ page }) => {
  await setUp(page);
  await page.goto('/#/profile');
  // A record from before রুটিন below 2.00 gives a CGPA and puts the probation warning up.
  const degree = page.getByRole('region', { name: 'Your degree' });
  await degree.getByRole('button', { name: 'Add your record before রুটিন' }).click();
  await degree.getByLabel('Credits completed').fill('30');
  await degree.getByLabel('CGPA').fill('1.90');
  await degree.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('link', { name: 'Degree audit and next-term plan' }).click();
  await expect(page.getByRole('heading', { name: 'Your degree', level: 1 })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Your CGPA is below 2.00');
  await expect(page.getByRole('alert')).toContainText('three trimesters in a row');

  // The audit: mark English I as C, English II done; the language requirement completes.
  const auditSection = page.getByRole('region', { name: 'Degree audit' });
  const language = auditSection.locator('details').filter({ hasText: '(A) Language (6 credits)' });
  await language.locator('summary').click();
  await expect(language.locator('summary')).toContainText('0 of 6 credits');
  await page.getByLabel('Your result for ENG 1011').selectOption('C');
  await expect(language.locator('summary')).toContainText('3 of 6 credits');
  await page.getByLabel('Your result for ENG 1013').selectOption('done');
  // Finished requirements move under one fold, so name this requirement's own summary.
  await expect(auditSection.locator('summary').filter({ hasText: '(A) Language (6 credits)' }).last()).toContainText('Complete');

  // The planner: MATH 2183 needs MATH 1151 first, so it's hidden until asked for.
  const plan = page.getByRole('region', { name: 'Plan next trimester' });
  const list = plan.getByRole('list', { name: 'Courses for next term' });
  // The row of a course by its own code (other rows can mention it as a prerequisite).
  const row = (code: string) => list.getByRole('listitem').filter({ has: page.getByText(code, { exact: true }) });
  await expect(list.getByText('MATH 2183')).toHaveCount(0);
  await expect(list.getByText('ENG 1011')).toHaveCount(0);
  await plan.getByLabel('Only courses you can take now').uncheck();
  await expect(row('MATH 2183')).toContainText('Needs MATH 1151 first');
  await row('MATH 1151').getByRole('checkbox').check();
  await row('CSE 1110').getByRole('checkbox').check();
  await expect(plan.getByRole('status')).toHaveText('2 courses, 4 credits');
  // On probation the minimum is 6 credits.
  await expect(plan).toContainText('UIU asks for at least 6 credits a term while on probation. This plan has 4.');
  await row('BDS 1201').getByRole('checkbox').check();
  await expect(plan.getByRole('status')).toHaveText('3 courses, 6 credits');
  await expect(plan).not.toContainText('UIU asks for');

  // Retakes: English I (C) retaken with a B+ raises the CGPA by 3 × (3.33 − 2.00) / 30.
  const retakes = page.getByRole('region', { name: 'Retakes that help most' });
  await expect(retakes.getByRole('list', { name: 'Retake options' })).toContainText('ENG 1011 English I (C): CGPA 1.90 → 2.03');

  // The checklist ticks what it can and leaves clearance to the university.
  const check = page.getByRole('region', { name: 'Graduation checklist' });
  await expect(check).toContainText('CGPA 2.00 or more (not yet)');
  await expect(check).toContainText('Clearance and degree application (check with UIU)');

  // Everything is kept: after a reload the marks and the plan are still there.
  await page.reload();
  // Groups start closed (their courses are only put on the page when opened).
  await page.getByRole('region', { name: 'Degree audit' }).locator('summary').filter({ hasText: 'finished' }).click();
  await page.getByRole('region', { name: 'Degree audit' }).locator('summary').filter({ hasText: '(A) Language (6 credits)' }).click();
  await expect(page.getByLabel('Your result for ENG 1011')).toHaveValue('C');
  await expect(page.getByRole('region', { name: 'Plan next trimester' }).getByRole('status')).toHaveText('3 courses, 6 credits');
});

test('the degree page fits a phone and has no overlap or overflow', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await setUp(page);
  await page.goto('/#/degree');
  await expect(page.getByRole('heading', { name: 'Your degree', level: 1 })).toBeVisible();
  await page.getByRole('region', { name: 'Degree audit' }).locator('summary').first().click();
  const problems = (await page.evaluate(audit)).map((p) => `${p.kind} ${p.detail}`);
  expect(problems, problems.join('\n')).toEqual([]);
});

test.describe("what's new", () => {
  test.use({ showWhatsNew: true });

  test('a returning student sees the updates once as a floating card on Today; Today stays usable; all updates are in Settings', async ({ page }) => {
    await setUp(page);
    // A new student starts up to date.
    await expect(page.getByRole('dialog', { name: 'What’s new in রুটিন' })).toHaveCount(0);
    // As if they had last looked before this update.
    await page.evaluate(() => localStorage.setItem('routine-whats-new-seen', '2026-01-01'));
    await page.evaluate(async () => {
      const open = indexedDB.open('routine');
      await new Promise((r) => (open.onsuccess = r));
      const tx = open.result.transaction('settings', 'readwrite');
      tx.objectStore('settings').put({ key: 'whatsNewSeen', value: '2026-01-01', updatedAt: new Date().toISOString() });
      await new Promise((r) => (tx.oncomplete = r));
      open.result.close();
    });
    await page.reload();
    const card = page.getByRole('dialog', { name: 'What’s new in রুটিন' });
    await expect(card).toBeVisible();
    // The newest release leads (read from the data, so a new entry doesn't break this test).
    const entries = (JSON.parse(readFileSync('data/whats-new.json', 'utf8')) as { entries: { title: string; items: { kind: string; text: string; was?: string; now?: string }[] }[] }).entries;
    const latest = entries[0]!;
    await expect(card.getByRole('region').first()).toHaveAccessibleName(latest.title);
    await expect(card.getByText('Fixed', { exact: true }).first()).toBeVisible();
    // Its own solid page: nothing behind it shows through.
    expect(await card.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toMatch(/rgba\(.*, 0\)|transparent/);
    // A fix says what went wrong and how it works now.
    // (The card shows the three newest releases: the newest fix in them, read from the data.)
    const newestFix = entries.slice(0, 3).flatMap((e) => e.items).find((i) => i.kind === 'fix')!;
    const fix = card.getByRole('listitem').filter({ hasText: newestFix.text });
    await expect(fix.getByRole('definition')).toHaveText([newestFix.was!, newestFix.now!]);
    // Not modal: Today behind it still works.
    await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();
    await card.getByRole('button', { name: 'Got it' }).click();
    await expect(card).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'What’s new in রুটিন' })).toHaveCount(0);

    await page.goto('/#/settings');
    await page.getByText('What’s new', { exact: true }).click();
    await expect(page.getByRole('region', { name: 'Plan your degree, and a safer রুটিন' })).toBeVisible();
  });

  test('the card fits a phone above the tab bar, links to the feature, and passes axe', async ({ page }) => {
    const { default: AxeBuilder } = await import('@axe-core/playwright');
    await page.setViewportSize({ width: 360, height: 740 });
    await setUp(page);
    await page.evaluate(() => localStorage.setItem('routine-whats-new-seen', '2026-01-01'));
    await page.evaluate(async () => {
      const open = indexedDB.open('routine');
      await new Promise((r) => (open.onsuccess = r));
      const tx = open.result.transaction('settings', 'readwrite');
      tx.objectStore('settings').put({ key: 'whatsNewSeen', value: '2026-01-01', updatedAt: new Date().toISOString() });
      await new Promise((r) => (tx.oncomplete = r));
      open.result.close();
    });
    await page.reload();
    const card = page.getByRole('dialog', { name: 'What’s new in রুটিন' });
    await expect(card).toBeVisible();
    const box = (await card.boundingBox())!;
    const nav = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(nav.y);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    const r = await new AxeBuilder({ page }).include('[role=dialog]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(r.violations.map((v) => v.id)).toEqual([]);
    // The card shows the three newest releases: the newest link in them, read from the data.
    const shown = (JSON.parse(readFileSync('data/whats-new.json', 'utf8')) as { entries: { items: { href?: string; link?: string }[] }[] }).entries.slice(0, 3).flatMap((e) => e.items).find((i) => i.href);
    // Releases without links (fixes only) are fine: then there's no link to follow.
    if (shown) {
      await card.getByRole('link', { name: shown.link! }).first().click();
      await expect(page).toHaveURL(new RegExp(`${shown.href!.replace('/', '\/')}$`));
    } else {
      // No link to follow: "Got it" closes it, and it stays closed.
      await card.getByRole('button', { name: 'Got it' }).click();
    }
    await page.goto('/#/today');
    await expect(page.getByRole('dialog', { name: 'What’s new in রুটিন' })).toHaveCount(0);
  });
});
