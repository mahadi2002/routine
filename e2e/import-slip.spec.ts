import { expect, test } from '@playwright/test';
import { jsPDF } from 'jspdf';
import { audit } from './audit';
import { start } from './helpers';

/** A synthetic "registration slip". NOT the real UIU layout (no sample yet): a plain table. */
function syntheticSlip(): Buffer {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  doc.setFontSize(10);
  doc.text('Registration Slip (synthetic test file)', 40, 50);
  doc.text('Student ID: 011221123', 40, 70);
  doc.text('Email: someone@example.com', 300, 70);
  const rows = [
    ['Course', 'Sec', 'Title', 'Day', 'Time'],
    ['CSE 1111', 'A', 'Structured Programming Language', 'Sat Tue', '08:30 AM - 09:50 AM'],
    ['CSE 1112', 'A', 'Structured Programming Language Laboratory', 'Thu', '11:11 AM - 01:50 PM'],
    ['MATH 1151', 'B', 'Fundamental Calculus', '', ''],
  ];
  rows.forEach((r, i) => {
    const y = 110 + i * 20;
    doc.text(r[0]!, 40, y);
    doc.text(r[1]!, 110, y);
    doc.text(r[2]!, 145, y);
    doc.text(r[3]!, 380, y);
    doc.text(r[4]!, 440, y);
  });
  return Buffer.from(doc.output('arraybuffer'));
}

test('import courses from a slip PDF on the device, with an editable preview', async ({ page }) => {
  await start(page, 'courses');
  const requests: string[] = [];
  page.on('request', (r) => requests.push(`${r.method()} ${r.url()}`));

  await page.getByRole('button', { name: '📄 Import slip' }).click();
  const dlg = page.getByRole('dialog', { name: 'Import from registration slip' });
  await dlg.getByLabel('Registration slip PDF').setInputFiles({ name: 'slip.pdf', mimeType: 'application/pdf', buffer: syntheticSlip() });

  const found = dlg.getByRole('list', { name: 'Courses found' });
  await expect(found.getByRole('listitem')).toHaveCount(3);
  await expect(found.getByRole('listitem').nth(0).getByLabel('Title')).toHaveValue('Structured Programming Language');
  await expect(found.getByRole('listitem').nth(1).getByLabel('Type')).toHaveValue('lab');
  await expect(found.getByRole('listitem').nth(0).getByLabel('Starts')).toHaveValue('08:30');

  // Privacy: the student ID and email never reach the page.
  const html = await page.content();
  expect(html).not.toContain('011221123');
  expect(html).not.toContain('someone@example.com');

  // The preview fits a 320px phone.
  await page.setViewportSize({ width: 320, height: 640 });
  const problems = await page.evaluate(audit);
  expect(problems, JSON.stringify(problems)).toEqual([]);
  await page.screenshot({ path: 'e2e-screenshots/import-preview-320.png' });
  await page.setViewportSize({ width: 412, height: 915 });

  // MATH 1151 had no time: add it in the preview.
  const math = found.getByRole('listitem').nth(2);
  await expect(math).toContainText('not found');
  await math.getByRole('button', { name: 'Sun for MATH 1151' }).click();
  await math.getByRole('button', { name: 'Wed for MATH 1151' }).click();
  await math.getByLabel('Starts').fill('09:51');
  await math.getByLabel('Ends').fill('11:10');

  await dlg.getByRole('button', { name: 'Add 3 courses' }).click();
  await expect(page.getByText('Added 3 courses')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'CSE 1111' })).toBeVisible();
  // The lab was linked to its theory course automatically.
  await expect(page.getByRole('article').filter({ hasText: 'CSE 1112' })).toContainText('Linked to CSE 1111');
  await expect(page.getByRole('article').filter({ hasText: 'MATH 1151' })).toContainText('Sun + Wed');

  // Nothing left the device: every request was a same-origin GET for app files.
  const origin = new URL(page.url()).origin;
  expect(requests.filter((r) => !r.startsWith(`GET ${origin}/`))).toEqual([]);

  // Importing the same slip again marks existing courses and selects nothing.
  await page.getByRole('button', { name: '📄 Import slip' }).click();
  await dlg.getByLabel('Registration slip PDF').setInputFiles({ name: 'slip.pdf', mimeType: 'application/pdf', buffer: syntheticSlip() });
  await expect(dlg.getByText('Already in your courses.')).toHaveCount(3);
  await expect(dlg.getByRole('button', { name: 'Add 0 courses' })).toBeDisabled();
});

test('a PDF without courses explains that manual entry still works', async ({ page }) => {
  await start(page, 'courses');
  const doc = new jsPDF();
  doc.text('Just a letter, no courses here.', 20, 20);
  await page.getByRole('button', { name: '📄 Import slip' }).click();
  const dlg = page.getByRole('dialog', { name: 'Import from registration slip' });
  await dlg.getByLabel('Registration slip PDF').setInputFiles({ name: 'x.pdf', mimeType: 'application/pdf', buffer: Buffer.from(doc.output('arraybuffer')) });
  await expect(dlg.getByRole('alert')).toContainText('No courses were found');
});
