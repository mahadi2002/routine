import { describe, expect, test } from 'vitest';
import { groupCourses } from './linking';
import { generateSchedule } from './schedule';
import { CAL, course } from './test-helpers';

/** A real Fall 2026 (263) routine, as read from the owner's advising form. */
const routine = [
  course({ id: 'se', code: 'CSE 3421', section: 'A', title: 'Software Engineering', sessions: [{ id: 'se1', days: ['SAT', 'TUE'], start: '08:30', end: '09:50', room: '330' }] }),
  course({ id: 'se-lab', code: 'CSE 3422', section: 'H', kind: 'lab', linkedCourseId: 'se', title: 'Software Engineering Laboratory', sessions: [{ id: 'sl1', days: ['SAT'], start: '11:11', end: '13:40', room: '528' }] }),
  course({ id: 'cn', code: 'CSE 3711', section: 'J', title: 'Computer Networks', sessions: [{ id: 'cn1', days: ['SUN', 'WED'], start: '13:51', end: '15:10', room: '401' }] }),
  course({ id: 'cn-lab', code: 'CSE 3712', section: 'J', kind: 'lab', linkedCourseId: 'cn', title: 'Computer Networks Laboratory', sessions: [{ id: 'cl1', days: ['WED'], start: '11:11', end: '13:40', room: '530' }] }),
  course({ id: 'phy', code: 'PHY 2105', section: 'O', title: 'Physics', sessions: [{ id: 'ph1', days: ['SUN', 'WED'], start: '15:11', end: '16:30', room: '631' }] }),
  course({ id: 'fydp', code: 'CSE 4000B', section: 'X', title: 'Final Year Design Project - II', noFixedSlot: true, sessions: [] }),
];

describe("Fall 2026 routine (CSE, 6 courses incl. FYDP with no fixed slot)", () => {
  const { occurrences } = generateSchedule(routine, CAL);
  const count = (id: string) => occurrences.filter((o) => o.courseId === id).length;

  test('96 classes in total', () => {
    expect(occurrences).toHaveLength(96);
  });

  test('per course: SE 24, SE Lab 12, CN 24, CN Lab 12, PHY 24, FYDP none', () => {
    expect({ se: count('se'), seLab: count('se-lab'), cn: count('cn'), cnLab: count('cn-lab'), phy: count('phy'), fydp: count('fydp') }).toEqual({
      se: 24,
      seLab: 12,
      cn: 24,
      cnLab: 12,
      phy: 24,
      fydp: 0,
    });
  });

  test('makeup Thursdays carry the right weekday (Sat on 5 Nov, Sun on 26 Nov, Wed on 17 Dec)', () => {
    const on = (date: string) => occurrences.filter((o) => o.date === date).map((o) => o.courseId).sort();
    expect(on('2026-11-05')).toEqual(['se', 'se-lab']);
    expect(on('2026-11-26')).toEqual(['cn', 'phy']);
    expect(on('2026-12-17')).toEqual(['cn', 'cn-lab', 'phy']);
  });
});

describe('course groups', () => {
  test('each theory course carries its linked lab; FYDP and PHY stand alone', () => {
    const groups = groupCourses(routine).map((g) => [g.main.id, g.labs.map((l) => l.id)]);
    expect(groups).toEqual([
      ['se', ['se-lab']],
      ['cn', ['cn-lab']],
      ['phy', []],
      ['fydp', []],
    ]);
  });
  test('a lab whose theory course is missing is shown on its own', () => {
    expect(groupCourses(routine.filter((c) => c.id !== 'cn')).map((g) => g.main.id)).toEqual(['se', 'cn-lab', 'phy', 'fydp']);
  });
});
