import { expect, test } from './test';
import { importSample, start } from './helpers';

test('CGPA calculator: term GPA, CGPA after the term with a retake, and the GPA a target needs', async ({ page }) => {
  await start(page, 'calculator');
  const term = page.getByRole('region', { name: 'This term' });
  await term.getByRole('button', { name: 'Add a course' }).click();
  await term.getByRole('button', { name: 'Add a course' }).click();
  await term.getByLabel('Course 1', { exact: true }).fill('CSE 1111');
  await term.getByLabel('Grade for CSE 1111').selectOption('A');
  await term.getByLabel('Course 2', { exact: true }).fill('MATH 1151');
  await term.getByLabel('Grade for MATH 1151').selectOption('B');
  await expect(term).toContainText('3.50');

  const record = page.getByRole('region', { name: 'Your record so far' });
  await record.getByLabel('Current CGPA').fill('3.00');
  await record.getByLabel('Credits counted in it').fill('60');
  // (180 + 12 + 9) / 66 = 3.05
  await expect(term).toContainText('3.05');
  await term.getByRole('checkbox', { name: 'Retake' }).nth(1).check();
  await term.getByLabel('Earlier grade for MATH 1151').selectOption('F');
  // 180 + 12 + 9 over 63 credits (the retake adds none) = 3.19
  await expect(term).toContainText('3.19');

  const target = page.getByRole('region', { name: 'Aiming for a CGPA' });
  await target.getByLabel('Target CGPA').fill('3.9');
  await expect(target).toContainText('Not reachable this term');
});

test('tuition fees: per-credit rate, waiver on tuition only, retakes at half, and the instalments', async ({ page }) => {
  await start(page, 'calculator');
  await page.getByRole('tab', { name: 'Tuition fees' }).click();
  const input = page.getByRole('region', { name: /This (trimester|semester)/ });
  await input.getByLabel('Programme').selectOption('cse');
  await input.getByLabel('Credits (first attempt)').fill('12');
  await input.getByLabel('Retake credits').fill('3');
  await input.getByRole('button', { name: '25%' }).click();
  // The test profile starts in its first trimester, which adds the admission fee: compare an ongoing term.
  const first = input.getByRole('switch', { name: /My first/ });
  if ((await first.getAttribute('aria-checked')) === 'true') await first.click();
  const out = page.getByRole('region', { name: 'What it comes to' });
  // 78,000 − 19,500 + 9,750 + 6,500
  await expect(out).toContainText('Tk 74,750');
  await expect(out).toContainText('Tk 21,900');
  await expect(out.getByRole('link', { name: 'Tuition Fees & Waivers' })).toHaveAttribute('href', /uiu\.ac\.bd/);
});

test('marks so far: set the split from the course outline, enter marks, see what the final needs', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/courses/c1');
  const marks = page.getByRole('region', { name: 'Marks so far' });
  await expect(marks).toContainText('doesn’t publish a marks split');
  const parts: [string, string][] = [
    ['Class tests', '30'],
    ['Mid-term', '30'],
    ['Final exam', '40'],
  ];
  for (let i = 0; i < parts.length; i++) {
    if (i) await marks.getByRole('button', { name: 'Add a part' }).click();
    await marks.getByLabel(`Part ${i + 1}`, { exact: true }).fill(parts[i]![0]);
    await marks.getByLabel(new RegExp(`Weight of ${parts[i]![0]}`)).fill(parts[i]![1]);
  }
  await marks.getByRole('switch', { name: 'Final exam' }).nth(2).click();
  await marks.getByRole('button', { name: 'Save split' }).click();

  await marks.getByLabel(/^Class tests/).fill('24');
  await marks.getByLabel(/^Class tests/).blur();
  await marks.getByLabel(/^Mid-term/).fill('21');
  await marks.getByLabel(/^Mid-term/).blur();
  // 24 + 21 = 45 of 60; A needs 45 of 40 (out of reach), B needs 33, D needs 10.
  await expect(marks).toContainText(/45\s*of 60/);
  const need = marks.getByRole('definition');
  await expect(marks.getByRole('term').filter({ hasText: /^B$/ })).toBeVisible();
  await expect(need.filter({ hasText: /^33(?!\d)/ })).toBeVisible();
  await expect(marks.getByRole('term').filter({ hasText: /^A$/ })).toHaveCount(0);
});

test('Settings explains how to install the app when the browser offers no prompt', async ({ page }) => {
  await start(page, 'settings');
  const install = page.getByRole('region', { name: 'Install the app' });
  await expect(install).toContainText(/Install app|Add to Home screen/);
});
