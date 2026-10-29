import { expect, test, type Page } from '@playwright/test';
import { importSample } from './helpers';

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

const VIEWS = ['today', 'week', 'month', 'agenda', 'trimester', 'courses', 'tasks', 'downloads', 'settings', 'search', 'privacy'];

interface Problem {
  kind: string;
  detail: string;
}

/** Runs in the page: horizontal overflow, elements clipped by the viewport, overlapping controls, text spilling out of its box. */
function audit(): Problem[] {
  const problems: Problem[] = [];
  const vw = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > vw + 1) problems.push({ kind: 'page-scroll-x', detail: `${document.documentElement.scrollWidth} > ${vw}` });

  // Allowed horizontal scroll areas (week grid, trimester table) and their contents are skipped.
  const inScroller = (el: Element) => !!el.closest('[role=region]');
  const isFixed = (el: Element) => {
    for (let e: Element | null = el; e; e = e.parentElement) if (getComputedStyle(e).position === 'fixed') return true;
    return false;
  };
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('.sr-only');
  };
  const label = (el: Element) => `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"`;

  const controls = [...document.querySelectorAll('main button, main a, main input, main select, main textarea, nav button, nav a, header button, header a')].filter(
    (el) => visible(el) && !inScroller(el),
  );
  for (const el of controls) {
    const r = el.getBoundingClientRect();
    if (r.left < -1 || r.right > vw + 1) problems.push({ kind: 'clipped', detail: `${label(el)} ${Math.round(r.left)}–${Math.round(r.right)} of ${vw}` });
  }
  // Any element (not only controls) poking out of the viewport.
  for (const el of document.querySelectorAll('main *, nav *, header *')) {
    if (!visible(el) || inScroller(el) || isFixed(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > vw + 1 || r.left < -1) {
      problems.push({ kind: 'outside-viewport', detail: `${label(el)} ${Math.round(r.left)}–${Math.round(r.right)} of ${vw}` });
    }
  }
  // Overlaps between in-flow controls (fixed bars and the + button float above content by design).
  const flow = controls.filter((el) => !isFixed(el));
  for (let i = 0; i < flow.length; i++) {
    const a = flow[i]!.getBoundingClientRect();
    for (let j = i + 1; j < flow.length; j++) {
      if (flow[i]!.contains(flow[j]!) || flow[j]!.contains(flow[i]!)) continue;
      const b = flow[j]!.getBoundingClientRect();
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 2 && h > 2) problems.push({ kind: 'overlap', detail: `${label(flow[i]!)} × ${label(flow[j]!)}` });
    }
  }
  // Text that spills out of its box without being deliberately truncated.
  for (const el of document.querySelectorAll('main *, nav *, header *')) {
    if (!visible(el) || inScroller(el) || el.closest('.truncate-safe') || el.matches('input, select, textarea, svg, img')) continue;
    if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible' && el.clientWidth > 0) {
      const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
      if (hasText) problems.push({ kind: 'text-overflow', detail: `${label(el)} ${el.scrollWidth} > ${el.clientWidth}` });
    }
  }
  // Tap targets ≥ 44px (WCAG 2.5.5 / PLAN.md), for buttons outside the dense grids.
  for (const el of controls.filter((e) => e.matches('button, a.btn, nav a'))) {
    const r = el.getBoundingClientRect();
    if (r.height < 43.5 && !el.closest('[role=grid]')) problems.push({ kind: 'small-target', detail: `${label(el)} ${Math.round(r.width)}×${Math.round(r.height)}` });
  }
  return problems;
}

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
    await importSample(page);
    // Dismiss toasts so they don't sit over content in screenshots.
    await page.waitForTimeout(100);
    const problems: string[] = [];
    for (const v of VIEWS) problems.push(...(await check(page, s.name, v)));
    // A dialog (bottom sheet on phones) and a dark-mode pass.
    await page.goto('/#/courses');
    await page.getByRole('button', { name: '+ Add course' }).first().click();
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

test('the audit itself catches overflow, clipping, overlap and small targets', async ({ page }) => {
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
    m.prepend(wide, tiny, a, b);
  });
  const kinds = new Set((await page.evaluate(audit)).map((p) => p.kind));
  expect([...kinds].sort()).toEqual(expect.arrayContaining(['outside-viewport', 'overlap', 'page-scroll-x', 'small-target']));
});
