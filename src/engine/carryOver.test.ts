import { describe, expect, test } from 'vitest';
import { buildAgenda } from './agenda';
import { carriedNote, carryOver, carryOverPrefs, carryTask, movedFromLabel, termLastDay, type CarryOverInput } from './carryOver';
import { isMissedItem } from './taskTiming';
import { CAL } from './test-helpers';
import type { Task } from './types';

// 2026-11-05 is a Thursday, 11-06 the Friday weekend, 11-07 a Saturday.
const AT = '2026-11-07T00:00:05.000Z';
const ON = { on: true };

function task(partial: Partial<Task> = {}): Task {
  return { id: 't1', title: 'Read chapter 3', due: '2026-11-05', done: false, priority: 'medium', subtasks: [], createdAt: '', updatedAt: '', ...partial };
}

function run(tasks: Task[], over: Partial<CarryOverInput> = {}) {
  return carryOver({ tasks, today: '2026-11-06', at: AT, prefs: ON, lastDay: termLastDay(CAL), ...over });
}

describe('carry-over', () => {
  test('the setting is off unless turned on', () => {
    expect(carryOverPrefs(undefined)).toEqual({ on: false });
    expect(carryOverPrefs({ on: true, since: '2026-11-01' })).toEqual({ on: true, since: '2026-11-01' });
    expect(run([task()], { prefs: { on: false } })).toEqual([]);
  });

  test("yesterday's unticked task moves to today and records where from", () => {
    const [moved] = run([task({ dueTime: '10:00' })]);
    expect(moved).toMatchObject({ due: '2026-11-06', dueTime: '10:00', updatedAt: AT, moves: [{ from: '2026-11-05', to: '2026-11-06', at: AT }] });
  });

  test('done, undated, today-or-later and let-go tasks stay put', () => {
    expect(run([task({ done: true }), task({ due: undefined }), task({ due: '2026-11-06' }), task({ due: '2026-11-09' })])).toEqual([]);
    expect(run([task()], { letGo: new Set(['task:t1']) })).toEqual([]);
  });

  test('repeating tasks never move, even when set to', () => {
    const daily = task({ due: '2026-11-02', repeat: { days: ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI'], until: '2026-11-30' } });
    expect(run([daily])).toEqual([]);
    expect(run([{ ...daily, carryOver: true }])).toEqual([]);
  });

  test('running twice on the same day changes nothing more', () => {
    const once = run([task()]);
    expect(run(once)).toEqual([]);
  });

  test('a period keeps its hours, a span keeps its length', () => {
    const period = run([task({ timing: { mode: 'period', start: '16:00', end: '18:00' } })])[0]!;
    expect(period.timing).toEqual({ mode: 'period', start: '16:00', end: '18:00' });
    expect(period.due).toBe('2026-11-06');
    const span = run([task({ due: '2026-11-05', timing: { mode: 'span', from: '2026-11-02' } })], { today: '2026-11-07' })[0]!;
    expect(span).toMatchObject({ due: '2026-11-07', timing: { mode: 'span', from: '2026-11-04' } });
  });

  test('Friday weekend: a Thursday task moves onto Friday, and a Friday task onto Saturday', () => {
    // The student's own work isn't tied to class days, so the weekend isn't skipped.
    expect(run([task()], { today: '2026-11-06' })[0]?.due).toBe('2026-11-06');
    expect(run([task({ due: '2026-11-06' })], { today: '2026-11-07' })[0]?.due).toBe('2026-11-07');
  });

  test('not opened over the weekend: Thursday moves straight to Saturday and says "from Thu"', () => {
    const moved = run([task()], { today: '2026-11-07' });
    expect(moved[0]?.moves).toEqual([{ from: '2026-11-05', to: '2026-11-07', at: AT }]);
    expect(carriedNote(moved, '2026-11-07')).toBe('1 task moved from Thu');
  });

  test('end of the trimester: the last day is the end of finals, and nothing moves after it', () => {
    expect(termLastDay(CAL)).toBe('2027-02-01');
    expect(termLastDay({ classesEnd: '2027-01-20', rules: [] })).toBe('2027-01-20');
    expect(run([task({ due: '2027-01-31' })], { today: '2027-02-01' })[0]?.due).toBe('2027-02-01');
    expect(run([task({ due: '2027-02-01' })], { today: '2027-02-02' })).toEqual([]);
  });

  test('turning it on leaves older overdue tasks in Missed; a task set to move always does', () => {
    const since = { on: true, since: '2026-11-06' };
    expect(run([task()], { today: '2026-11-07', prefs: since })).toEqual([]);
    expect(run([task({ due: '2026-11-06' })], { today: '2026-11-07', prefs: since })).toHaveLength(1);
    expect(run([task({ carryOver: true })], { today: '2026-11-07', prefs: { on: false } })).toHaveLength(1);
    expect(run([task({ carryOver: false })], { today: '2026-11-07' })).toEqual([]);
  });

  test('keeps the last 10 moves', () => {
    let t = task({ due: '2026-11-01' });
    for (let d = 2; d <= 13; d++) t = carryTask(t, `2026-11-${String(d).padStart(2, '0')}`, AT);
    expect(t.moves).toHaveLength(10);
    expect(t.moves?.at(-1)).toEqual({ from: '2026-11-12', to: '2026-11-13', at: AT });
  });

  test('note on Today and the "moved from" label', () => {
    const moved = run([task(), task({ id: 't2' }), task({ id: 't3', due: '2026-11-04' })]);
    expect(carriedNote(moved, '2026-11-06')).toBe('3 tasks moved to today');
    expect(carriedNote(moved.slice(0, 2), '2026-11-06')).toBe('2 tasks moved from yesterday');
    expect(carriedNote(moved.map((t) => ({ ...t, done: true })), '2026-11-06')).toBeNull();
    expect(carriedNote(moved, '2026-11-07')).toBeNull();
    expect(movedFromLabel('2026-11-05', '2026-11-06')).toBe('yesterday');
    expect(movedFromLabel('2026-11-03', '2026-11-06')).toBe('Tue');
    expect(movedFromLabel('2026-10-20', '2026-11-06')).toBe('20 Oct');
  });

  test('a moved task is on today, not in Missed', () => {
    const tasks = run([task()]);
    const items = buildAgenda({ calendar: CAL, courses: [], occurrences: [], assessments: [], events: [], tasks }, '2026-11-05', '2026-11-06');
    const it = items.find((i) => i.kind === 'task')!;
    expect(it.date).toBe('2026-11-06');
    expect(isMissedItem(it, '2026-11-06', '09:00')).toBe(false);
  });
});
