import { describe, expect, test } from 'vitest';
import file from '../../data/whats-new.json';
import { latestId, unseenEntries, whatsNewProblems, type WhatsNewEntry } from './whatsNew';

const ENTRIES = file.entries as WhatsNewEntry[];
const e = (id: string): WhatsNewEntry => ({ id, title: `TEST ${id}`, items: [{ kind: 'new', text: 'TEST' }] });

describe("what's new", () => {
  test('the shipped list is valid, and every in-app link goes to a real page', () => {
    expect(whatsNewProblems(ENTRIES)).toEqual([]);
    const routes = ['today', 'week', 'month', 'trimester', 'courses', 'tasks', 'profile', 'calculator', 'marks', 'export', 'settings', 'reports', 'degree'];
    for (const i of ENTRIES.flatMap((x) => x.items)) if (i.href) expect(routes).toContain(i.href.slice(2));
  });
  test('only entries newer than the last seen, newest first; nothing seen means all', () => {
    const list = [e('2026-11-03'), e('2026-12-01'), e('2026-11-20b')];
    expect(unseenEntries(list, '2026-11-03').map((x) => x.id)).toEqual(['2026-12-01', '2026-11-20b']);
    expect(unseenEntries(list, undefined)).toHaveLength(3);
    expect(unseenEntries(list, latestId(list))).toEqual([]);
    expect(latestId(list)).toBe('2026-12-01');
  });
  test('mistakes in the list are named', () => {
    expect(whatsNewProblems([{ id: 'v2', title: '', items: [{ kind: 'new', text: 'x', href: 'https://x.y' }] }, e('2026-01-01'), e('2026-01-01')])).toEqual([
      'v2: the id must be a date, YYYY-MM-DD, with an optional letter.',
      'v2: needs a title.',
      'v2: "https://x.y" must be an in-app link like #/degree.',
      'v2: a link needs both href and its label.',
      '2026-01-01: used twice.',
    ]);
  });
});
