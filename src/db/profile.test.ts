import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import { RoutineDB } from './db';
import { DEFAULT_TRIMESTER_ID, getSetting, saveProfile, seed } from './repo';

const profile = { name: 'Test Student', departmentId: 'cse', studentId: '011201234', updatedAt: '' };

test("saving a profile picks the department's calendar", async () => {
  const db = new RoutineDB(`profile-${Math.random()}`);
  await seed(db);
  expect(await saveProfile(db, profile)).toEqual({ calendarFound: true });
  expect(await getSetting(db, 'profile', null)).toEqual(profile);
  expect(await getSetting(db, 'activeTrimester', '')).toBe('uiu-263');
});

test("a graduate programme whose calendar isn't bundled yet keeps the default calendar", async () => {
  const db = new RoutineDB(`profile-${Math.random()}`);
  await seed(db);
  await db.settings.put({ key: 'activeTrimester', value: 'somewhere-else', updatedAt: '' });
  expect(await saveProfile(db, { ...profile, departmentId: 'mba' })).toEqual({ calendarFound: false });
  expect(await getSetting(db, 'activeTrimester', '')).toBe(DEFAULT_TRIMESTER_ID);
});

test('Pharmacy is told its calendar is missing instead of silently getting the undergraduate one', async () => {
  const db = new RoutineDB(`profile-${Math.random()}`);
  await seed(db);
  expect(await saveProfile(db, { ...profile, departmentId: 'pharmacy' })).toEqual({ calendarFound: false });
  expect(await getSetting(db, 'activeTrimester', '')).toBe(DEFAULT_TRIMESTER_ID);
});
