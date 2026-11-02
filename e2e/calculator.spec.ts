import { expect, test } from './test';
import { importSample, start } from './helpers';

test('GPA for a term, then CGPA with a retake, and the GPA a target needs', async ({ page }) => {
  await start(page, 'calculator');
  const gpa = page.getByRole('tabpanel');
  await gpa.getByRole('button', { name: 'Add a course' }).click();
  await gpa.getByRole('button', { name: 'Add a course' }).click();
  await gpa.getByLabel('Course 1', { exact: true }).fill('CSE 1111');
  await gpa.getByLabel('Grade for CSE 1111').selectOption('A');
  await gpa.getByLabel('Course 2', { exact: true }).fill('MATH 1151');
  await gpa.getByLabel('Grade for MATH 1151').selectOption('B');
  await expect(page.getByRole('region', { name: 'GPA for a term' })).toContainText('3.50');

  await page.getByRole('tab', { name: 'CGPA' }).click();
  const record = page.getByRole('region', { name: 'Your CGPA so far' });
  await record.getByLabel('CGPA', { exact: true }).fill('3.00');
  await record.getByLabel('Credits it covers').fill('60');
  const after = page.getByRole('region', { name: 'After this term' });
  // (180 + 12 + 9) / 66 = 3.05
  await expect(after).toContainText('3.05');
  await after.getByRole('checkbox', { name: 'Retake' }).nth(1).check();
  await after.getByLabel('Earlier grade for MATH 1151').selectOption('F');
  // 180 + 12 + 9 over 63 credits (the retake adds none) = 3.19
  await expect(after).toContainText('3.19');
  const target = page.getByRole('region', { name: 'Aiming for a CGPA' });
  await target.getByLabel('Target CGPA').fill('3.9');
  await expect(target).toContainText('Not this term');
});

test('tuition fees: waiver on course tuition only; FYDP and retakes get none', async ({ page }) => {
  await start(page, 'calculator');
  await page.getByRole('tab', { name: 'Tuition fees' }).click();
  const input = page.getByRole('region', { name: /This (trimester|semester)/ });
  await input.getByLabel('Programme').selectOption('cse');
  await input.getByLabel('Course credits').fill('9');
  await input.getByLabel('Thesis, project, internship').fill('3');
  await input.getByLabel('Retake or repeat credits').fill('3');
  await input.getByRole('button', { name: 'Full' }).click();
  await input.getByRole('button', { name: '50%' }).click();
  const first = input.getByRole('switch', { name: /My first/ });
  if ((await first.getAttribute('aria-checked')) === 'true') await first.click();
  const out = page.getByRole('region', { name: 'What it comes to' });
  // 58,500 − 29,250 + 19,500 + 19,500 + 6,500
  await expect(out).toContainText('Tk 74,750');
  await expect(input).toContainText('Most cover course tuition only');
});

test('marks: the student’s own rules, best-of groups, and what a target grade needs', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/courses/c1');
  const marks = page.getByRole('region', { name: 'Marks' });
  await marks.getByRole('button', { name: 'Add Class tests' }).click();
  await marks.getByLabel('Marks', { exact: true }).fill('20');
  await marks.getByLabel('Best how many').fill('2');
  await marks.getByRole('button', { name: 'Add Mid-term' }).click();
  await marks.getByLabel('Marks', { exact: true }).nth(1).fill('30');
  await marks.getByRole('button', { name: 'Add Final exam' }).click();
  await marks.getByLabel('Marks', { exact: true }).nth(2).fill('50');
  await marks.getByRole('button', { name: 'Done' }).click();

  for (const [i, v] of [[1, '6'], [2, '9'], [3, '8']] as const) {
    await marks.getByRole('button', { name: `Add CT ${i}` }).click();
    await marks.getByLabel(`CT ${i}`, { exact: true }).fill(v);
    // The first CT sets the scale; the next ones copy it.
    if (i === 1) await marks.getByLabel('CT 1 out of').fill('10');
    await marks.getByLabel(`CT ${i}`, { exact: true }).blur();
    if (i === 1) await marks.getByLabel('CT 1 out of').blur();
  }
  await marks.getByLabel('Mid-term', { exact: true }).fill('24');
  await marks.getByLabel('Mid-term', { exact: true }).blur();
  // Best two CTs (9 and 8 of 10) = 17 of 20; mid 24 of 30 → 41 secured of 50 marked.
  await expect(marks).toContainText(/41\s*of 50 marked/);
  await marks.getByLabel('The grade I’m aiming for').selectOption('B');
  await expect(marks).toContainText('you need 37 of 50 in the final');

  await page.goto('/#/marks');
  await expect(page.getByRole('link', { name: /CSE 1111/ })).toContainText('B needs 37 of 50');
});

test('Settings explains how to install the app when the browser offers no prompt', async ({ page }) => {
  await start(page, 'settings');
  await page.getByRole('region', { name: 'Install the app' }).getByRole('button', { name: 'Install the app' }).click();
  await expect(page.getByRole('region', { name: 'Install the app' })).toContainText(/Install app|Add to Home screen/);
});
