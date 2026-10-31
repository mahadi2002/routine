import { start } from './helpers';
import { expect, test } from './test';

test('adding a course: find it in the curriculum, then tap the usual days and time', async ({ page }) => {
  await start(page, 'courses');
  await page.getByRole('button', { name: 'Add course' }).first().click();
  const dlg = page.getByRole('dialog');

  // Search by words from the title; the code without its space works too.
  const search = dlg.getByLabel('Find in your curriculum');
  await search.fill('data structure');
  await expect(dlg.getByRole('status')).toHaveText(/courses? found/);
  await dlg.getByRole('button', { name: /^CSE 2215/ }).click();
  await expect(dlg.getByLabel('Course code')).toHaveValue('CSE 2215');
  await expect(dlg.getByLabel('Title')).toHaveValue('Data Structure and Algorithms I');
  await expect(search).toHaveValue('');
  await search.fill('zzz');
  await expect(dlg.getByText('Not in your curriculum.', { exact: false })).toBeVisible();
  await search.fill('');

  // Day pair and slot chips fill in the class time; the chosen ones show as pressed.
  const pairs = dlg.getByRole('group', { name: 'Usual day pairs' });
  await pairs.getByRole('button', { name: 'Sun + Wed' }).click();
  await expect(pairs.getByRole('button', { name: 'Sun + Wed' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dlg.getByRole('button', { name: 'Sun', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(dlg.getByRole('button', { name: 'Wed', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const times = dlg.getByRole('group', { name: 'Usual class times' });
  await times.getByRole('button', { name: /^9:51/ }).click();
  await expect(dlg.getByLabel('Starts')).toHaveValue('09:51');
  await expect(dlg.getByLabel('Ends')).toHaveValue('11:10');

  // Labs offer the double slots and no day pairs.
  await dlg.getByRole('button', { name: 'Lab', exact: true }).click();
  await expect(dlg.getByRole('group', { name: 'Usual day pairs' })).toHaveCount(0);
  await dlg.getByRole('group', { name: 'Usual lab times' }).getByRole('button', { name: /^11:11/ }).click();
  await expect(dlg.getByLabel('Ends')).toHaveValue('13:50');
  await dlg.getByRole('button', { name: 'Theory', exact: true }).click();
  await times.getByRole('button', { name: /^9:51/ }).click();

  // A new course takes the first free course tint.
  await expect(dlg.getByRole('button', { name: 'Ink blue, selected' })).toBeVisible();
  await dlg.getByRole('button', { name: 'Save course' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('main').getByText('CSE 2215')).toBeVisible();
});
