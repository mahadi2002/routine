import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { importSample } from './helpers';

test('downloads: CSV, agenda PDF, routine PDF, PNG wallpaper and saved presets', async ({ page }) => {
  await importSample(page);
  await page.goto('/#/downloads');

  // Filter to CTs only and save it as a preset.
  await page.getByRole('button', { name: 'CT', exact: true }).click();
  await page.getByRole('switch', { name: /Include official events/ }).click();
  await expect(page.getByText(/^2 items match/)).toBeVisible();
  await page.getByLabel('Save these filters as a preset').fill('All my CTs');
  await page.getByRole('button', { name: 'Save preset' }).click();
  await expect(page.getByRole('button', { name: 'All my CTs', exact: true })).toBeVisible();

  const save = async (name: string) => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name }).click()]);
    return { name: d.suggestedFilename(), body: await readFile((await d.path())!) };
  };
  const csv = await save('Download CSV');
  expect(csv.body.toString('utf8')).toContain('2026-11-10,Tue,,,CT,CSE 1111,Loops and arrays');
  expect(csv.body.toString('utf8').trim().split('\r\n')).toHaveLength(3);

  const agendaCard = page.getByRole('article').filter({ hasText: 'Agenda (CSV or PDF)' });
  const [ad] = await Promise.all([page.waitForEvent('download'), agendaCard.getByRole('button', { name: 'Download PDF' }).click()]);
  const agenda = { body: await readFile((await ad.path())!) };
  expect(agenda.body.subarray(0, 5).toString()).toBe('%PDF-');

  // Reset filters for the routine and wallpaper.
  await page.getByRole('button', { name: 'CT', exact: true }).click();
  const routine = page.getByRole('article').filter({ hasText: 'Weekly routine' });
  const [r] = await Promise.all([page.waitForEvent('download'), routine.getByRole('button', { name: 'Download PDF' }).click()]);
  expect(r.suggestedFilename()).toBe('routine-weekly-uiu-263.pdf');

  const png = await save('Download PNG');
  expect(png.name).toBe('routine-wallpaper-iphone-15-dark.png');
  expect(png.body.subarray(1, 4).toString()).toBe('PNG');
  await import('node:fs/promises').then((fs) => fs.mkdir('e2e-screenshots', { recursive: true }).then(() => fs.writeFile('e2e-screenshots/wallpaper.png', png.body)));
});
