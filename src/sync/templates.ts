import { staffError } from './calendarAdmin';
import type { SupabaseClient } from '@supabase/supabase-js';
import { normalizeCode } from '../engine/schedule';
import type { Course, CourseKind, HM, Weekday } from '../engine/types';

/** A shared section template: class times for (trimester, course code, section). No personal data. */
export interface SectionTemplate {
  id: string;
  trimester_id: string;
  course_code: string;
  section: string;
  kind: CourseKind;
  title: string;
  teacher: string | null;
  sessions: { days: Weekday[]; start: HM; end: HM; room?: string }[];
  verified: boolean;
  report_count: number;
  /** The publisher's display name, only if they chose to show it. */
  author_name: string | null;
  updated_at: string;
}

const COLUMNS = 'id,trimester_id,course_code,section,kind,title,teacher,sessions,verified,report_count,author_name,updated_at';

/** "cse1111" / "CSE  1111" → "CSE 1111". */
export function displayCode(code: string): string {
  const c = normalizeCode(code);
  const m = /^([A-Z]+)(\d.*)$/.exec(c);
  return m ? `${m[1]} ${m[2]}` : c;
}

export async function findTemplate(client: SupabaseClient, trimesterId: string, code: string, section: string): Promise<SectionTemplate | null> {
  const { data, error } = await client
    .from('section_templates')
    .select(COLUMNS)
    .eq('trimester_id', trimesterId)
    .eq('course_code', displayCode(code))
    .eq('section', section.trim().toUpperCase())
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as SectionTemplate | null;
}

/** Template fields from a course. Only class facts: no notes, attendance or links. */
export function templateFromCourse(c: Course) {
  return {
    trimester_id: c.trimesterId,
    course_code: displayCode(c.code),
    section: c.section.trim().toUpperCase(),
    kind: c.kind,
    title: c.title,
    teacher: c.teacher || null,
    sessions: c.sessions.map((s) => ({ days: s.days, start: s.start, end: s.end, ...(s.room ? { room: s.room } : {}) })),
  };
}

/** `authorName` is shown on the template only when the publisher opts in; never the student ID or email. */
export async function publishTemplate(client: SupabaseClient, c: Course, authorName?: string): Promise<SectionTemplate> {
  const name = authorName?.trim().slice(0, 80) || null;
  const { data, error } = await client
    .from('section_templates')
    .insert({ ...templateFromCourse(c), ...(name ? { author_name: name } : {}) })
    .select(COLUMNS)
    .single();
  if (error) throw new Error(error.code === '23505' ? 'A template for this section already exists.' : error.message);
  return data as SectionTemplate;
}

export async function reportTemplate(client: SupabaseClient, templateId: string, reason: string): Promise<void> {
  const { error } = await client.from('template_reports').insert({ template_id: templateId, reason: reason.slice(0, 500) || null });
  if (error && error.code !== '23505') throw new Error(error.message);
}

export async function verifyTemplate(client: SupabaseClient, templateId: string, verified: boolean): Promise<void> {
  const { data, error } = await client.from('section_templates').update({ verified }).eq('id', templateId).select('id');
  if (error) throw staffError(error);
  // Row-level security hides rows outside the staff member's subjects, which reads as zero rows changed.
  if (!data?.length) throw new Error("You can't change this template.");
}
