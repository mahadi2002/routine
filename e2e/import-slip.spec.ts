import { expect, test } from './test';
import { jsPDF } from 'jspdf';
import { audit } from './audit';
import { start } from './helpers';
import uiuForm from '../src/import/__fixtures__/uiu-advising-form.json' with { type: 'json' };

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

test('import courses from a slip PDF on the device, with an editable preview', async ({ page, browserName }) => {
  await start(page, 'courses');
  const requests: string[] = [];
  page.on('request', (r) => requests.push(`${r.method()} ${r.url()}`));

  await page.getByRole('button', { name: 'Import slip' }).click();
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
  // Playwright's WebKit screenshots inject a <style> (to sync animations) that our CSP rightly blocks.
  if (browserName !== 'webkit') await page.screenshot({ path: 'e2e-screenshots/import-preview-320.png' });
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
  // The lab is grouped inside its theory course's card.
  const cse1111 = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'CSE 1111', level: 3 }) });
  await expect(cse1111.getByRole('heading', { name: 'CSE 1112', level: 4 })).toBeVisible();
  await expect(page.getByRole('article').filter({ hasText: 'MATH 1151' })).toContainText('Sun + Wed');

  // Nothing left the device: every request was a same-origin GET for app files.
  const origin = new URL(page.url()).origin;
  expect(requests.filter((r) => !r.startsWith(`GET ${origin}/`))).toEqual([]);

  // Importing the same slip again marks existing courses and selects nothing.
  await page.getByRole('button', { name: 'Import slip' }).click();
  await dlg.getByLabel('Registration slip PDF').setInputFiles({ name: 'slip.pdf', mimeType: 'application/pdf', buffer: syntheticSlip() });
  await expect(dlg.getByText('Already in your courses.')).toHaveCount(3);
  await expect(dlg.getByRole('button', { name: 'Add 0 courses' })).toBeDisabled();
});

test('a PDF without courses explains that manual entry still works', async ({ page }) => {
  await start(page, 'courses');
  const doc = new jsPDF();
  doc.text('Just a letter, no courses here.', 20, 20);
  await page.getByRole('button', { name: 'Import slip' }).click();
  const dlg = page.getByRole('dialog', { name: 'Import from registration slip' });
  await dlg.getByLabel('Registration slip PDF').setInputFiles({ name: 'x.pdf', mimeType: 'application/pdf', buffer: Buffer.from(doc.output('arraybuffer')) });
  await expect(dlg.getByRole('alert')).toContainText('No courses were found');
});

/** Re-draws the UIU advising-form layout (real positions; ID, name and fees replaced) as a PDF. */
function uiuSlip(): Buffer {
  const H = 600;
  const doc = new jsPDF({ unit: 'pt', format: [612, H] });
  for (const it of uiuForm) {
    doc.setFontSize(it.h);
    doc.text(it.str, it.x, H - it.y);
  }
  return Buffer.from(doc.output('arraybuffer'));
}

test('imports a UIU advising form: sections, both meeting days, rooms, and the lab link', async ({ page }) => {
  await start(page, 'courses');
  await page.getByRole('button', { name: 'Import slip' }).click();
  const dlg = page.getByRole('dialog', { name: 'Import from registration slip' });
  await dlg.getByLabel('Registration slip PDF').setInputFiles({ name: 'slip.pdf', mimeType: 'application/pdf', buffer: uiuSlip() });

  const rows = dlg.getByRole('list', { name: 'Courses found' }).getByRole('listitem');
  await expect(rows).toHaveCount(6);
  const se = rows.filter({ hasText: 'CSE 3421' });
  await expect(se.getByLabel('Section')).toHaveValue('A');
  await expect(se.getByRole('button', { name: 'Tue for CSE 3421' })).toHaveAttribute('aria-pressed', 'true');
  await expect(se.getByLabel('Starts')).toHaveValue('08:30');
  await expect(se.getByLabel('Room')).toHaveValue('330');
  await expect(rows.filter({ hasText: 'CSE 4000B' })).toContainText('not found');

  const html = await page.content();
  expect(html).not.toContain('0000000000');
  expect(html).not.toContain('Test Student');

  await dlg.getByRole('button', { name: 'Add 6 courses' }).click();
  await expect(page.getByText(/Added 6 courses. 1 need class times/)).toBeVisible();
  const card = (code: string) => page.getByRole('article').filter({ has: page.getByRole('heading', { name: new RegExp(`^${code}(?!\d)`), level: 3 }) });
  await expect(card('CSE 3421').getByRole('heading', { name: 'CSE 3422', level: 4 })).toBeVisible();
  await expect(card('CSE 3711')).toContainText('Sun + Wed');
});
