import type { Page } from '@playwright/test';
import { completeProfileWhenAsked, expect, test } from './test';
import { audit } from './audit';
import { importSample } from './helpers';

// Each size opens its own context, so they can share workers: this file alone was half of the browser run.
test.describe.configure({ mode: 'parallel' });

/** PLAN.md "Responsive design" → Testing. */
const SIZES = [
  { name: '320', width: 320, height: 640 },
  { name: '375', width: 375, height: 812 },
  { name: '414', width: 414, height: 896 },
  { name: '768-portrait', width: 768, height: 1024 },
  { name: '768-landscape', width: 1024, height: 768 },
  { name: 'phone-landscape', width: 844, height: 390 },
  { name: '1024', width: 1024, height: 768 },
  { name: '1280', width: 1280, height: 800 },
  { name: '1440', width: 1440, height: 900 },
  { name: '1920', width: 1920, height: 1080 },
  { name: '2560', width: 2560, height: 1440 },
  // Enlarged system font (and roughly 200% zoom of a 640px window).
  { name: '375-large-text', width: 375, height: 812, fontScale: 1.25 },
  { name: '640-large-text', width: 640, height: 900, fontScale: 1.25 },
] as { name: string; width: number; height: number; fontScale?: number }[];

const VIEWS = ['today', 'week', 'month', 'agenda', 'trimester', 'courses', 'tasks', 'export', 'day', 'settings', 'search', 'privacy', 'courses/c1', 'courses/c2'];

async function check(page: Page, size: string, view: string) {
  await page.goto(`/#/${view}`);
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await page.waitForTimeout(150);
  const problems = await page.evaluate(audit);
  await page.screenshot({ path: `e2e-screenshots/${size}/${view}.png`, fullPage: false });
  return problems.map((p) => `${size} ${view}: ${p.kind} ${p.detail}`);
}

for (const s of SIZES) {
  test(`no overflow, clipping or overlap at ${s.name}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: s.width, height: s.height }, timezoneId: 'Asia/Dhaka', hasTouch: s.width < 1024, isMobile: s.width < 640 });
    if (s.fontScale) {
      await context.addInitScript((scale) => {
        document.addEventListener('DOMContentLoaded', () => (document.documentElement.style.fontSize = `${scale * 100}%`));
      }, s.fontScale);
    }
    const page = await context.newPage();
    await completeProfileWhenAsked(page);
    await importSample(page);
    // Dismiss toasts so they don't sit over content in screenshots.
    await page.waitForTimeout(100);
    const problems: string[] = [];
    for (const v of VIEWS) problems.push(...(await check(page, s.name, v)));
    // A dialog (bottom sheet on phones) and a dark-mode pass.
    await page.goto('/#/courses');
    await page.getByRole('button', { name: 'Add course' }).first().click();
    await page.getByRole('dialog').waitFor(); // the form loads lazily
    await page.screenshot({ path: `e2e-screenshots/${s.name}/dialog-course.png` });
    const vw = await page.evaluate(() => document.documentElement.clientWidth);
    const box = await page.getByRole('dialog').boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(-1);
    expect(box!.x + box!.width).toBeLessThanOrEqual(vw + 1);
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    problems.push(...(await check(page, s.name, 'week')).map((p) => `${p} (dark)`));
    await page.screenshot({ path: `e2e-screenshots/${s.name}/week-dark.png` });
    expect(problems, problems.join('\n')).toEqual([]);
    await context.close();
  });
}

test('the audit itself catches overflow, clipping, overlap, squashed text and small targets', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.setFixedTime(new Date('2026-11-03T04:00:00Z'));
  await page.goto('/#/today');
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await page.evaluate(() => {
    const m = document.querySelector('main')!;
    const wide = document.createElement('div');
    wide.style.width = '900px';
    wide.textContent = 'too wide';
    const tiny = document.createElement('button');
    tiny.textContent = 'tiny';
    tiny.style.cssText = 'height:20px;min-height:0';
    const a = document.createElement('button');
    a.textContent = 'A';
    a.style.cssText = 'height:50px;width:80px';
    const b = document.createElement('button');
    b.textContent = 'B';
    b.style.cssText = 'height:50px;width:80px;margin-top:-40px;display:block';
    const squashed = document.createElement('span');
    squashed.textContent = 'squashed';
    squashed.style.cssText = 'display:block;height:3px;overflow:hidden';
    m.prepend(wide, tiny, a, b, squashed);
  });
  const kinds = new Set((await page.evaluate(audit)).map((p) => p.kind));
  expect([...kinds].sort()).toEqual(expect.arrayContaining(['outside-viewport', 'overlap', 'page-scroll-x', 'small-target', 'text-squashed']));
});

// The tablet rail (also in short windows: landscape tablet, phone landscape): icons only, each item a
// full-size tap target with its name as accessible name and tooltip; nothing squashed.
for (const s of [
  { name: '800x600', width: 800, height: 600 },
  { name: '667x375', width: 667, height: 375 },
  { name: '768x1024', width: 768, height: 1024 },
]) {
  test(`rail shows full-size icons with names in a ${s.name} window`, async ({ page }) => {
    await page.setViewportSize({ width: s.width, height: s.height });
    await page.goto('/#/today');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    const nav = page.getByRole('navigation', { name: 'Main' }).first();
    for (const label of ['Today', 'Calendar', 'Courses', 'Settings']) {
      const link = nav.getByRole('link', { name: label });
      await expect(link).toHaveAttribute('title', label);
      expect((await link.boundingBox())?.height ?? 0, `${label} height`).toBeGreaterThanOrEqual(43.5);
    }
    const problems = (await page.evaluate(audit)).filter((p) => p.kind === 'text-squashed' || p.kind === 'small-target');
    expect(problems.map((p) => p.detail)).toEqual([]);
  });
}
