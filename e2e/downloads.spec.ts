import { expect, test } from './test';
import { readFile } from 'node:fs/promises';
import { importSample } from './helpers';

test('export: pick a format, only its options show; CSV, list PDF, routine PDF, PNG wallpaper and saved presets', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/export');

  const formats = page.getByRole('group', { name: 'What do you want to export?' });
  const pick = (name: RegExp) => formats.getByRole('button', { name }).click();
  // The routine sheet is first and selected; its options don't include a date range or types.
  await expect(formats.getByRole('button', { name: /Routine sheet/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('group', { name: 'Date range' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Routine sheet (PDF)', level: 2 })).toBeVisible();

  const save = async (name: string) => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name, exact: true }).click()]);
    return { name: d.suggestedFilename(), body: await readFile((await d.path())!) };
  };

  const routine = await save('Download PDF');
  expect(routine.name).toBe('routine-weekly-uiu-263.pdf');

  // List: filters live under "Customise". CTs only, no official dates, saved as a preset.
  await pick(/List \(CSV or PDF\)/);
  await expect(page.getByRole('group', { name: 'Date range' })).toBeVisible();
  const customise = page.getByText('Customise');
  await expect(page.getByRole('button', { name: 'CT', exact: true })).toBeHidden();
  await customise.click();
  await page.getByRole('button', { name: 'CT', exact: true }).click();
  await page.getByRole('switch', { name: /Include official calendar dates/ }).click();
  await expect(page.getByText(/^2 items ·/)).toBeVisible();
  await page.getByLabel('Save these filters as a preset').fill('All my CTs');
  await page.getByRole('button', { name: 'Save preset' }).click();
  await expect(page.getByRole('button', { name: 'All my CTs', exact: true })).toBeVisible();

  const csv = await save('Download CSV');
  expect(csv.body.toString('utf8')).toContain('2026-11-10,Tue,,,CT,CSE 1111,Loops and arrays');
  expect(csv.body.toString('utf8').trim().split('\r\n')).toHaveLength(3);
  const list = await save('Download PDF');
  expect(list.body.subarray(0, 5).toString()).toBe('%PDF-');

  await pick(/Calendar file/);
  await expect(page.getByRole('switch', { name: 'Show room' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Download .ics' })).toBeVisible();

  await pick(/Phone wallpaper/);
  await expect(page.getByLabel('Phone size')).toBeVisible();
  const png = await save('Download PNG');
  expect(png.name).toBe('routine-wallpaper-iphone-15-dark.png');
  expect(png.body.subarray(1, 4).toString()).toBe('PNG');
  await import('node:fs/promises').then((fs) => fs.mkdir('e2e-screenshots', { recursive: true }).then(() => fs.writeFile('e2e-screenshots/wallpaper.png', png.body)));
});

test('reminder choices in Settings go into the .ics download', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/settings');
  const reminders = page.getByRole('region', { name: 'Reminders' });
  await reminders.getByRole('button', { name: 'Reminders' }).click();
  const classes = reminders.getByRole('group', { name: /Classes/ });
  await classes.getByRole('button', { name: '15 min before' }).click();
  await classes.getByRole('button', { name: '30 min before' }).click();
  await expect(classes.getByRole('button', { name: '30 min before' })).toHaveAttribute('aria-pressed', 'true');
  await expect(classes.getByRole('button', { name: '15 min before' })).toHaveAttribute('aria-pressed', 'false');
  await page.goto('/#/export');
  await page.getByRole('button', { name: /Calendar file/ }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download .ics' }).click()]);
  const ics = (await (await download.createReadStream()).toArray()).join('');
  expect(ics).toContain('TRIGGER:-PT30M');
  expect(ics).not.toContain('TRIGGER:-PT15M');
});
