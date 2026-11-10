import { describe, expect, test } from 'vitest';
import { auditLabel } from './staffAudit';

const sources = {
  ...import.meta.glob<string>('../../../supabase/migrations/*.sql', { eager: true, query: '?raw', import: 'default' }),
  ...import.meta.glob<string>('../../../supabase/functions/*/index.ts', { eager: true, query: '?raw', import: 'default' }),
};

describe('audit log labels', () => {
  test('every action the database or functions write has a plain-words label', () => {
    const text = Object.values(sources).join('\n');
    // Actions are 'area.verb' literals; schema-qualified names (private.x, public.x) are not actions.
    const schemas = /^(private|public|routine|auth|cron|vault|storage|net|extensions|pg_\w+)\./;
    const actions = new Set([...text.matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map((m) => m[1]!).filter((a) => !schemas.test(a)));
    expect(actions.size).toBeGreaterThan(10);
    expect([...actions].filter((a) => auditLabel(a) === a.replace('.', ': ').replace(/_/g, ' '))).toEqual([]);
  });
  test('an action without a label still reads as words', () => {
    expect(auditLabel('student_data.lock_cleared')).toBe('cleared a student’s old data lock');
    expect(auditLabel('thing.was_done')).toBe('thing: was done');
  });
});
