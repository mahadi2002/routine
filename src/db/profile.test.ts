import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import { RoutineDB } from './db';
import { CATALOG, DEFAULT_TRIMESTER_ID, getSetting, saveProfile, seed } from './repo';
import type { Catalog } from '../engine/catalog';

const profile = { name: 'Test Student', departmentId: 'cse', studentId: '011201234', admitted: '223', updatedAt: '' };

test("saving a profile picks the department's calendar", async () => {
  const db = new RoutineDB(`profile-${Math.random()}`);
  await seed(db);
  expect(await saveProfile(db, profile)).toEqual({ calendarFound: true });
  expect(await getSetting(db, 'profile', null)).toEqual(profile);
  expect(await getSetting(db, 'activeTrimester', '')).toBe('uiu-263');
});

test("a department whose calendar isn't bundled keeps the default calendar", async () => {
  const db = new RoutineDB(`profile-${Math.random()}`);
  await seed(db);
  const school = (CATALOG as Catalog).schools[0]!;
  school.departments.push({ id: 'test-pharm', name: 'Test', calendar: 'pharmacy', courses: [] });
  try {
    await db.settings.put({ key: 'activeTrimester', value: 'somewhere-else', updatedAt: '' });
    expect(await saveProfile(db, { ...profile, departmentId: 'test-pharm' })).toEqual({ calendarFound: false });
    expect(await getSetting(db, 'activeTrimester', '')).toBe(DEFAULT_TRIMESTER_ID);
  } finally {
    school.departments.pop();
  }
});
