import { describe, expect, test } from 'vitest';
import { assignableScopes, calendarSeries, staffCan, subjectOf, type StaffInfo } from './staff';

const rep: StaffInfo = { role: 'rep', scopes: [{ kind: 'calendar', scope: 'undergraduate' }, { kind: 'subject', scope: 'CSE' }], mfaOk: true };
const admin: StaffInfo = { role: 'admin', scopes: [{ kind: 'calendar', scope: 'graduate' }], mfaOk: true };
const owner: StaffInfo = { role: 'super_admin', scopes: [], mfaOk: true };

describe('staffCan (mirrors private.can)', () => {
  test('the super admin may act everywhere', () => {
    expect(staffCan(owner, 'calendar', 'pharmacy', 'admin')).toBe(true);
    expect(staffCan(owner, 'subject', 'EEE')).toBe(true);
  });
  test('others need both the role and the area', () => {
    expect(staffCan(rep, 'calendar', 'undergraduate')).toBe(true);
    expect(staffCan(rep, 'calendar', 'undergraduate', 'admin')).toBe(false);
    expect(staffCan(rep, 'subject', 'EEE')).toBe(false);
    expect(staffCan(admin, 'calendar', 'graduate', 'admin')).toBe(true);
    expect(staffCan(admin, 'calendar', 'undergraduate', 'rep')).toBe(false);
  });
  test('nothing without a second factor, and nothing for students', () => {
    expect(staffCan({ ...owner, mfaOk: false }, 'calendar', 'undergraduate')).toBe(false);
    expect(staffCan(null, 'calendar', 'undergraduate')).toBe(false);
  });
});

test('calendar series and subjects match the database helpers', () => {
  expect(calendarSeries('uiu-263')).toBe('undergraduate');
  expect(calendarSeries('uiu-263-graduate')).toBe('graduate');
  expect(calendarSeries('uiu-263-pharmacy')).toBe('pharmacy');
  expect(subjectOf('CSE 3421')).toBe('CSE');
  expect(subjectOf('cse4000B')).toBe('CSE');
});

test('who can hand out which areas: admins any area (to reps), like the super admin', () => {
  expect(assignableScopes(owner)).toBe('any');
  expect(assignableScopes(admin)).toBe('any');
  expect(assignableScopes(rep)).toEqual([]);
  expect(assignableScopes({ ...admin, mfaOk: false })).toEqual([]);
});
