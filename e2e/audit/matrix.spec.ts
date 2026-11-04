import AxeBuilder from '@axe-core/playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { audit } from '../audit';
import { NOW } from '../helpers';
import { expect, test } from '../test';

/**
 * AUDIT (pre-release, 4 Nov 2026): one TEST student per applicable programme × batch, set up through the real
 * first-run steps. Records what each one sees (degree credits, course counts, term word) and checks layout, axe and
 * console errors on Today and the degree page. Data only, nothing asserted about UIU's figures: those are compared in
 * the report. Not part of the release suite.
 */
const OUT = 'e2e-screenshots/audit';
type Dept = { id: string; program: string; level: string; calendar?: string; degreeCredits?: number; curricula: { id: string; name: string; degreeCredits?: number }[] };
const catalog = JSON.parse(readFileSync('data/uiu/catalog.json', 'utf8')) as { schools: { departments: Dept[] }[] };
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const SEAS: Record<string, number> = { spring: 1, summer: 2, fall: 3 };
const NOW_IDX = 26 * 3 + 2;

function applicable(dept: { level: string; calendar?: string }, b: { id: string; name: string }): boolean {
  const text = `${b.id} ${b.name}`.toLowerCase();
  if (/major-track|course-list|miscellaneous|course-summary|first-curriculum|^old$/.test(b.id)) return b.id === 'major-track-data-science';
  if (/onward|current/.test(text)) return true;
  const m = [...text.matchAll(/(spring|summer|fall)[- ](\d{4})/g)].map((x) => (Number(x[2]) % 100) * 3 + SEAS[x[1]!]! - 1);
  const b3 = [...b.id.matchAll(/batch-(\d\d)(\d)/g)].map((x) => Number(x[1]) * 3 + Number(x[2]) - 1);
  const all = [...m, ...b3];
  const newest = /up-to/.test(b.id) ? all[0] : all.length > 1 ? Math.max(...all) : all[0];
  if (newest === undefined) return false;
  const max = dept.calendar === 'pharmacy' ? 21 : dept.level === 'undergraduate' ? 21 : 15;
  return NOW_IDX - newest + 1 <= max;
}

const ROWS = catalog.schools.flatMap((s) =>
  s.departments.flatMap((d) => d.curricula.filter((b) => applicable(d, b)).map((b) => ({ dept: d.id, program: d.program, batch: b.id, batchName: b.name, catalogCredits: b.degreeCredits ?? d.degreeCredits }))),
);

test.describe.configure({ mode: 'parallel' });
test.use({ autoProfile: false });

for (const r of ROWS) {
  test(`AUDIT matrix: ${r.program} · ${r.batchName}`, async ({ page }, info) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.clock.setFixedTime(NOW);
    await page.goto('/#/today');
    await page.getByLabel('Full name').fill('TEST Audit Student');
    await page.getByLabel('Student ID').fill('011201234');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByLabel('Programme', { exact: true }).selectOption(r.dept);
    const curriculum = page.getByLabel('Curriculum', { exact: true });
    const hasCurriculumChoice = (await curriculum.count()) > 0 && (await curriculum.isEnabled().catch(() => false));
    if (hasCurriculumChoice) await curriculum.selectOption(r.batch).catch(() => errors.push(`curriculum option ${r.batch} not offered`));
    const termField = page.getByLabel(/Which (trimester|semester) are you in now\?/);
    const termLabel = (await termField.getAttribute('aria-label')) ?? (await page.locator('label', { has: page.locator('text=/are you in now/') }).first().textContent()) ?? '';
    await termField.fill('2');
    await page.getByRole('button', { name: 'Continue' }).click();
    const glance = (await page.locator('main').innerText()).slice(0, 1500);
    await page.getByRole('button', { name: 'Start my term' }).click();
    await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();

    const out: Record<string, unknown> = { ...r, termLabel: termLabel.trim(), hasCurriculumChoice, glance };
    const problems: string[] = [];
    for (const [route, w] of [
      ['today', 375],
      ['degree', 375],
      ['degree', 1440],
      ['trimester', 1440],
    ] as const) {
      await page.setViewportSize({ width: w, height: w === 375 ? 812 : 900 });
      await page.goto(`/#/${route}`);
      await page.getByRole('heading', { level: 1 }).first().waitFor();
      problems.push(...(await page.evaluate(audit)).map((p) => `${route}@${w}: ${p.kind} ${p.detail}`));
      if (w === 375) await page.screenshot({ path: `${OUT}/${slug(r.program)}-${slug(r.batch)}-${route}-375.png`, fullPage: true });
      if (route === 'degree' && w === 1440) {
        out.degreeText = (await page.locator('main').innerText()).slice(0, 2500);
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
        out.axeDegree = axe.violations.map((v) => `${v.id}: ${v.nodes.length}`);
      }
      if (route === 'today' && w === 375) {
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
        out.axeToday = axe.violations.map((v) => `${v.id}: ${v.nodes.length}`);
        out.todayText = (await page.locator('main').innerText()).slice(0, 1500);
      }
    }
    out.layoutProblems = problems;
    out.consoleErrors = errors;
    await info.attach('audit.json', { body: JSON.stringify(out, null, 2), contentType: 'application/json' });
    mkdirSync(OUT, { recursive: true });
    writeFileSync(`${OUT}/${slug(r.program)}-${slug(r.batch)}.json`, JSON.stringify(out, null, 2));
  });
}
