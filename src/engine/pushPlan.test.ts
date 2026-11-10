import { describe, expect, test } from 'vitest';
import type { AgendaItem } from './agenda';
import { planPush } from './pushPlan';
import { DEFAULT_REMINDERS } from './reminders';
import { course } from './test-helpers';

const C = course({ id: 'c1', code: 'CSE 3421', title: 'Software Engineering' });
const item = (p: Partial<AgendaItem>): AgendaItem => ({ id: 'x', kind: 'class', date: '2026-11-04', title: '', typeId: 'class', refId: 'x', ...p }) as AgendaItem;
const NOW = Date.parse('2026-11-03T12:00:00+06:00');
const WEEK = NOW + 7 * 86_400_000;

describe('push reminders', () => {
  test('a class 15 minutes before, with its room; tapping opens the course', () => {
    const n = planPush([item({ id: 'class:1', courseId: 'c1', start: '08:30', room: '330' })], [C], DEFAULT_REMINDERS, NOW, WEEK);
    expect(n).toEqual([{ sendAt: '2026-11-04T02:15:00.000Z', title: 'CSE 3421 Software Engineering', body: 'In 15 min, 8:30 AM · Room 330', url: '#/courses/c1', tag: 'class:1:15', ttl: 1800 }]);
  });
  test('a CT a day and an hour before; done items and the past are skipped', () => {
    const n = planPush(
      [
        item({ id: 'a1', kind: 'assessment', courseId: 'c1', title: 'CT 2', start: '11:00', date: '2026-11-05' }),
        item({ id: 'a2', kind: 'assessment', courseId: 'c1', title: 'CT 1', start: '09:00', date: '2026-11-02' }),
        item({ id: 't1', kind: 'task', title: 'Lab report', start: '10:00', date: '2026-11-05', done: true }),
      ],
      [C],
      DEFAULT_REMINDERS,
      NOW,
      WEEK,
    );
    expect(n.map((x) => [x.title, x.body, x.sendAt])).toEqual([
      ['CSE 3421: CT 2', 'Tomorrow, 11:00 AM', '2026-11-04T05:00:00.000Z'],
      ['CSE 3421: CT 2', 'In 1 h, 11:00 AM', '2026-11-05T04:00:00.000Z'],
    ]);
  });
  test('a deadline: 3 days and the evening before at 8 PM, and the morning of at 8 AM; other official dates stay quiet', () => {
    const n = planPush(
      [item({ id: 'official:drop', kind: 'official', title: 'Last day to drop with 50% adjustable refund', date: '2026-11-09' }), item({ id: 'official:puja', kind: 'official', title: 'Durga Puja', date: '2026-11-08' })],
      [],
      DEFAULT_REMINDERS,
      NOW,
      WEEK,
    );
    expect(n.map((x) => [x.sendAt, x.body])).toEqual([
      ['2026-11-06T14:00:00.000Z', 'In 3 days: Mon, 9 Nov'],
      ['2026-11-08T14:00:00.000Z', 'Tomorrow: Mon, 9 Nov'],
      ['2026-11-09T02:00:00.000Z', 'Today: Mon, 9 Nov'],
    ]);
  });
  test('a multi-day deadline reminds by its last day and names it; another official date by its first day', () => {
    const n = planPush(
      [
        item({ id: 'official:adv', kind: 'official', title: 'Advising for Spring 2027', date: '2026-11-05', endDate: '2026-11-08' }),
        item({ id: 'official:fair', kind: 'official', title: 'Career fair', date: '2026-11-05', endDate: '2026-11-07' }),
      ],
      [],
      { ...DEFAULT_REMINDERS, official: [1440] },
      NOW,
      WEEK,
    );
    expect(n.map((x) => [x.title, x.sendAt, x.body])).toEqual([
      ['Career fair', '2026-11-04T14:00:00.000Z', 'Tomorrow: Thu, 5 Nov'],
      ['Advising for Spring 2027', '2026-11-05T14:00:00.000Z', 'In 3 days: Sun, 8 Nov'],
      ['Advising for Spring 2027', '2026-11-07T14:00:00.000Z', 'Tomorrow: Sun, 8 Nov'],
      ['Advising for Spring 2027', '2026-11-08T02:00:00.000Z', 'Today: Sun, 8 Nov'],
    ]);
  });
  test('turned-off kinds send nothing; at most `max`, soonest first', () => {
    const many = Array.from({ length: 10 }, (_, k) => item({ id: `c${k}`, courseId: 'c1', start: '08:30', date: `2026-11-0${4 + (k % 5)}` }));
    expect(planPush(many, [C], { ...DEFAULT_REMINDERS, class: [] }, NOW, WEEK)).toEqual([]);
    const n = planPush(many, [C], DEFAULT_REMINDERS, NOW, WEEK, 3);
    expect(n).toHaveLength(3);
    expect(n[0]!.sendAt <= n[2]!.sendAt).toBe(true);
  });
});
