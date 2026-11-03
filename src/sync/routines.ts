import type { SupabaseClient } from '@supabase/supabase-js';
import type { ExamKind, ExamRow, OfferedSection } from '../engine/routines';
import { staffError } from './calendarAdmin';

/** Exam routines and offered sections on the server (supabase/migrations/*_exam_routines_offered_sections.sql). */

export interface ExamRoutineRow {
  id: string;
  trimester_id: string;
  exam: ExamKind;
  status: 'draft' | 'published';
  rows: ExamRow[];
  note: string | null;
  updated_at: string;
  published_at: string | null;
}
const COLUMNS = 'id,trimester_id,exam,status,rows,note,updated_at,published_at';

const fail = (e: { message: string; code?: string } | null) => {
  if (e) throw staffError(e);
};

/** Staff: both routines of a trimester, drafts included. Students: only published ones (the database decides). */
export async function examRoutines(c: SupabaseClient, trimesterId: string): Promise<ExamRoutineRow[]> {
  const { data, error } = await c.from('exam_routines').select(COLUMNS).eq('trimester_id', trimesterId);
  fail(error);
  return data as ExamRoutineRow[];
}

/** Saves a draft (making the routine if there's none yet). An admin's save of a published routine keeps it published. */
export async function saveExamRoutine(c: SupabaseClient, trimesterId: string, exam: ExamKind, rows: ExamRow[], note: string, existing?: ExamRoutineRow): Promise<ExamRoutineRow> {
  const q = existing
    ? c.from('exam_routines').update({ rows, note: note || null }).eq('id', existing.id)
    : c.from('exam_routines').insert({ trimester_id: trimesterId, exam, rows, note: note || null });
  const { data, error } = await q.select(COLUMNS).single();
  fail(error);
  return data as ExamRoutineRow;
}

export async function publishExamRoutine(c: SupabaseClient, id: string): Promise<void> {
  const { error } = await c.from('exam_routines').update({ status: 'published' }).eq('id', id).select('id').single();
  fail(error);
}

/** Catalog admins: a trimester's offered sections become verified section templates. */
export async function importOffered(c: SupabaseClient, trimesterId: string, sections: OfferedSection[]): Promise<number> {
  const { data, error } = await c.rpc('offered_sections_import', { trimester: trimesterId, items: sections });
  fail(error);
  return data as number;
}

/** The verified sections of these courses in a trimester. */
export async function offeredFor(c: SupabaseClient, trimesterId: string, codes: readonly string[]): Promise<OfferedSection[]> {
  if (!codes.length) return [];
  const { data, error } = await c
    .from('section_templates')
    .select('course_code, section, title, kind, teacher, sessions')
    .eq('trimester_id', trimesterId)
    .eq('verified', true)
    .in('course_code', [...codes]);
  fail(error);
  return (data as { course_code: string; section: string; title: string; kind: 'theory' | 'lab'; teacher: string | null; sessions: OfferedSection['sessions'] }[])
    .map((r) => ({ code: r.course_code, section: r.section, title: r.title, kind: r.kind, teacher: r.teacher ?? undefined, sessions: r.sessions }))
    .sort((a, b) => a.code.localeCompare(b.code) || a.section.localeCompare(b.section, undefined, { numeric: true }));
}
