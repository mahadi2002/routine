import { describe, expect, test } from 'vitest';
import { buildAgenda } from './agenda';
import { WEEK } from './dates';
import { editTask, repeatChoice, repeatDays, repeatError, repeatLabel, taskDates, taskLogKey, taskRows, WORK_WEEK } from './taskRepeat';
import { isMissedItem } from './taskTiming';
import { CAL, seqId } from './test-helpers';
import type { Task, TaskLog } from './types';

// Mon 2 Nov 2026 to Sun 8 Nov 2026.
const task = (over: Partial<Task> = {}): Task => ({
  id: 't',
  title: 'Study 1 hour',
  due: '2026-11-02',
  done: false,
  priority: 'medium',
  subtasks: [],
  createdAt: '',
  updatedAt: '',
  ...over,
});
const daily = task({ repeat: { days: [...WEEK], until: '2026-11-08' } });
const logs = (...days: string[]) =>
  new Map<string, TaskLog>(days.map((d) => [taskLogKey('t', d), { key: taskLogKey('t', d), taskId: 't', date: d, done: true, doneAt: `${d}T10:00:00.000Z`, updatedAt: '' }]));

describe('repeat rule', () => {
  test('choices map to weekdays and back', () => {
    expect(repeatDays('daily', [])).toEqual(WEEK);
    expect(repeatDays('weekdays', [])).toEqual(WORK_WEEK);
    expect(repeatDays('weekly', ['TUE', 'SAT'])).toEqual(['SAT', 'TUE']);
    expect(repeatDays('none', ['SAT'])).toEqual([]);
    expect(repeatChoice(undefined)).toBe('none');
    expect(repeatChoice({ days: [...WEEK], until: '2026-12-01' })).toBe('daily');
    expect(repeatChoice({ days: ['THU', 'SUN', 'MON', 'TUE', 'WED'], until: '2026-12-01' })).toBe('weekdays');
    expect(repeatChoice({ days: ['SAT'], until: '2026-12-01' })).toBe('weekly');
  });

  test('labels say how often and until when', () => {
    expect(repeatLabel(daily.repeat!)).toBe('Every day until 8 Nov');
    expect(repeatLabel({ days: [...WORK_WEEK], until: '2026-11-08' }, false)).toBe('Every weekday (Sun–Thu)');
    expect(repeatLabel({ days: ['SAT', 'TUE'], until: '2026-11-08' }, false)).toBe('Every Sat, Tue');
  });

  test('every day, every weekday and chosen days expand from the first day to the end date', () => {
    expect(taskDates(daily, '2026-10-01', '2026-12-31')).toHaveLength(7);
    expect(taskDates(task({ repeat: { days: [...WORK_WEEK], until: '2026-11-08' } }), '2026-10-01', '2026-12-31')).toEqual([
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
      '2026-11-05',
      '2026-11-08',
    ]);
    expect(taskDates(task({ repeat: { days: ['SAT'], until: '2026-11-30' } }), '2026-11-01', '2026-11-20')).toEqual(['2026-11-07', '2026-11-14']);
    expect(taskDates({ ...daily, exdates: ['2026-11-04'] }, '2026-11-03', '2026-11-05')).toEqual(['2026-11-03', '2026-11-05']);
  });

  test('a task without a rule keeps its single day', () => {
    expect(taskDates(task(), '2026-11-01', '2026-11-30')).toEqual(['2026-11-02']);
    expect(taskDates(task({ due: undefined }), '2026-11-01', '2026-11-30')).toEqual([]);
  });

  test('checks the rule before saving', () => {
    const deadline = { mode: 'deadline' } as const;
    expect(repeatError('2026-11-02', deadline, undefined)).toBeNull();
    expect(repeatError('2026-11-02', deadline, daily.repeat)).toBeNull();
    expect(repeatError(undefined, deadline, daily.repeat)).toMatch(/first day/);
    expect(repeatError('2026-11-02', deadline, { days: [], until: '2026-11-08' })).toMatch(/at least one day/);
    expect(repeatError('2026-11-02', deadline, { days: ['SAT'], until: '2026-11-01' })).toMatch(/on or after/);
    expect(repeatError('2026-11-08', { mode: 'span', from: '2026-11-02' }, daily.repeat)).toMatch(/can’t repeat/);
  });
});

describe('each day is ticked on its own', () => {
  const input = (t: Task, l: Map<string, TaskLog>) => ({ calendar: CAL, courses: [], occurrences: [], assessments: [], events: [], tasks: [t], taskLogs: l });

  test('the agenda shows one item per day, done only where that day was ticked', () => {
    const items = buildAgenda(input(daily, logs('2026-11-02')), '2026-11-02', '2026-11-03');
    expect(items.map((i) => [i.id, i.date, i.done])).toEqual([
      ['task:t:2026-11-02', '2026-11-02', true],
      ['task:t:2026-11-03', '2026-11-03', false],
    ]);
  });

  test('a past day left unticked is missed; the ticked one is not', () => {
    const items = buildAgenda(input(daily, logs('2026-11-02')), '2026-11-02', '2026-11-04');
    expect(items.filter((i) => isMissedItem(i, '2026-11-04', '09:00')).map((i) => i.date)).toEqual(['2026-11-03']);
  });

  test('a plain task still reads its own done flag', () => {
    const [it] = buildAgenda(input(task({ done: true }), new Map()), '2026-11-01', '2026-11-30');
    expect(it).toMatchObject({ id: 'task:t', date: '2026-11-02', done: true });
  });

  test('the task list shows missed days, the past week’s ticks and the next open day', () => {
    const rows = taskRows(daily, logs('2026-11-04'), '2026-11-04', '23:00');
    expect(rows.map((r) => [r.date, r.done, r.missed])).toEqual([
      ['2026-11-02', false, true],
      ['2026-11-03', false, true],
      ['2026-11-04', true, false],
      ['2026-11-05', false, false],
    ]);
    // Ticking today leaves tomorrow open.
    expect(taskRows(daily, logs('2026-11-02', '2026-11-03', '2026-11-04'), '2026-11-04', '09:00').at(-1)).toMatchObject({ date: '2026-11-05', done: false });
  });

  test('a plain task is one row', () => {
    expect(taskRows(task(), new Map(), '2026-11-03', '09:00')).toEqual([{ task: task(), date: '2026-11-02', done: false, doneAt: undefined, missed: true }]);
  });
});

describe('repeating task edit scopes', () => {
  const now = '2026-11-03T00:00:00.000Z';

  test('"this one" leaves a gap in the series and adds a single task that keeps the day’s tick', () => {
    const log = logs('2026-11-04').get(taskLogKey('t', '2026-11-04'));
    const r = editTask(daily, '2026-11-04', { title: 'Study 2 hours', due: '2026-11-04' }, 'one', now, seqId, log);
    const [series, single] = r.put;
    expect(series!.exdates).toEqual(['2026-11-04']);
    expect(single).toMatchObject({ title: 'Study 2 hours', due: '2026-11-04', repeat: undefined, done: true });
    expect(single!.id).not.toBe('t');
  });

  test('"this and following" ends the series the day before and starts a new one, moving the later ticks', () => {
    const r = editTask(daily, '2026-11-05', { title: 'Revise', due: '2026-11-05', repeat: daily.repeat }, 'following', now, seqId);
    const [before, after] = r.put;
    expect(before!.repeat!.until).toBe('2026-11-04');
    expect(after).toMatchObject({ title: 'Revise', due: '2026-11-05', repeat: daily.repeat, done: false });
    expect(r.moveLogs).toEqual({ from: 't', to: after!.id, since: '2026-11-05' });
  });

  test('"all" keeps the first day when the opened day is unchanged, and shifts the series when it moves', () => {
    expect(editTask(daily, '2026-11-05', { title: 'x', due: '2026-11-05', repeat: daily.repeat }, 'all', now).put[0]!.due).toBe('2026-11-02');
    expect(editTask(daily, '2026-11-05', { title: 'x', due: '2026-11-06', repeat: daily.repeat }, 'all', now).put[0]!.due).toBe('2026-11-03');
  });

  test('deleting with each scope', () => {
    expect(editTask(daily, '2026-11-04', 'delete', 'one', now).put[0]!.exdates).toEqual(['2026-11-04']);
    expect(editTask(daily, '2026-11-04', 'delete', 'following', now).put[0]!.repeat!.until).toBe('2026-11-03');
    expect(editTask(daily, '2026-11-04', 'delete', 'all', now)).toEqual({ put: [], remove: ['t'] });
    // "Following" from the first day is the whole series.
    expect(editTask(daily, '2026-11-02', 'delete', 'following', now)).toEqual({ put: [], remove: ['t'] });
  });

  test('turning on a repeat clears the whole-task tick; a plain task edits as before', () => {
    const done = task({ done: true, doneAt: now });
    expect(editTask(done, '2026-11-02', { repeat: daily.repeat }, 'one', now).put[0]).toMatchObject({ done: false, doneAt: undefined, repeat: daily.repeat });
    expect(editTask(done, '2026-11-02', { title: 'New' }, 'one', now).put).toEqual([{ ...done, title: 'New', updatedAt: now }]);
  });
});
