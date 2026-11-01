import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './test';
import { importSample } from './helpers';

/** Automated WCAG 2.2 AA checks (axe-core) on every view and every dialog, light and dark. */
const VIEWS = ['today', 'week', 'month', 'trimester', 'courses', 'tasks', 'export', 'settings', 'profile', 'developer', 'search', 'privacy', 'courses/c1', 'courses/c2'];
const DIALOGS: { view: string; open: string; name: RegExp }[] = [
  { view: 'courses', open: 'Add course', name: /course/i },
  { view: 'courses', open: 'Import slip', name: /registration slip/i },
  { view: 'tasks', open: 'Add task', name: /task/i },
  { view: 'week', open: 'Export', name: /export/i },
  { view: 'week', open: 'Filter', name: /show on the calendar/i },
];

async function scan(page: Page, where: string, include?: string) {
  // Let entrance motion (the page fade, dialog rise) settle so contrast is measured on the final frame.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
  if (include) builder = builder.include(include);
  const { violations } = await builder.analyze();
  return violations.map((v) => `${where}: ${v.id} (${v.impact}) ${v.help} → ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`);
}

for (const size of [
  { name: 'phone', width: 375, height: 812 },
  { name: 'desktop', width: 1440, height: 900 },
]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`accessibility: every view and dialog, ${size.name}, ${theme}`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.addInitScript((t) => localStorage.setItem('routine-theme', t), theme);
      await importSample(page);
      const problems: string[] = [];
      for (const v of VIEWS) {
        await page.goto(`/#/${v}`);
        await page.getByRole('heading', { level: 1 }).first().waitFor();
        problems.push(...(await scan(page, v)));
      }
      for (const d of DIALOGS) {
        await page.goto(`/#/${d.view}`);
        await page.getByRole('button', { name: d.open }).first().click();
        await page.getByRole('dialog', { name: d.name }).waitFor();
        problems.push(...(await scan(page, `dialog ${d.open}`, 'dialog[open]')));
        await page.keyboard.press('Escape');
      }
      expect(problems, problems.join('\n')).toEqual([]);
    });
  }
}
