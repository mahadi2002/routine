import type { SupabaseClient } from '@supabase/supabase-js';
import type { Catalog, ProgrammeCourses } from '../engine/catalog';
import { staffError } from './calendarAdmin';

/**
 * Staff operations for the console's catalog, announcements, people and overview sections (update 5). RLS, the
 * workflow triggers and the SECURITY DEFINER functions enforce who may do what; these only call them.
 */

const fail = (e: { message: string; code?: string } | null) => {
  if (e) throw staffError(e);
};

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

export interface CatalogRow {
  id: string;
  status: 'draft' | 'published';
  version: number | null;
  based_on: number | null;
  content: Catalog;
  note: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}
const CATALOG_COLUMNS = 'id,status,version,based_on,content,note,created_by,created_at,updated_at,published_at';

export async function listCatalogVersions(c: SupabaseClient): Promise<CatalogRow[]> {
  const { data, error } = await c.from('catalog_versions').select(CATALOG_COLUMNS).order('created_at', { ascending: false }).limit(30);
  fail(error);
  return data as CatalogRow[];
}

export async function createCatalogDraft(c: SupabaseClient, content: Catalog, basedOn: number | null, note: string): Promise<CatalogRow> {
  const { data, error } = await c.from('catalog_versions').insert({ content, based_on: basedOn, note: note || null }).select(CATALOG_COLUMNS).single();
  fail(error);
  return data as CatalogRow;
}

export async function updateCatalogDraft(c: SupabaseClient, id: string, patch: Partial<Pick<CatalogRow, 'content' | 'note' | 'status'>>): Promise<CatalogRow> {
  const { data, error } = await c.from('catalog_versions').update(patch).eq('id', id).select(CATALOG_COLUMNS).single();
  fail(error);
  return data as CatalogRow;
}

export async function deleteCatalogDraft(c: SupabaseClient, id: string): Promise<void> {
  const { data, error } = await c.from('catalog_versions').delete().eq('id', id).select('id');
  fail(error);
  if (!data?.length) throw new Error('You can’t delete this draft. It may belong to someone else, or it was published.');
}

/** Course files saved in one version (only the programmes edited in it). */
export async function versionCourseFiles(c: SupabaseClient, versionId: string): Promise<ProgrammeCourses[]> {
  const { data, error } = await c.from('catalog_course_files').select('content').eq('version_id', versionId);
  fail(error);
  return (data as { content: ProgrammeCourses }[]).map((r) => r.content);
}

export async function saveCourseFile(c: SupabaseClient, versionId: string, file: ProgrammeCourses): Promise<void> {
  const { error } = await c.from('catalog_course_files').upsert({ version_id: versionId, programme_id: file.programme, content: file, updated_at: new Date().toISOString() });
  fail(error);
}

/**
 * The latest published course file of each programme: a version stores only the programmes edited in it, so each
 * programme's newest file wins. Empty when nothing was ever published (the app's bundled copy is used).
 */
export async function publishedCourseFiles(c: SupabaseClient): Promise<Map<string, { version: number; file: ProgrammeCourses }>> {
  const { data, error } = await c
    .from('catalog_course_files')
    .select('programme_id, content, catalog_versions!inner(version, status)')
    .eq('catalog_versions.status', 'published');
  fail(error);
  const out = new Map<string, { version: number; file: ProgrammeCourses }>();
  for (const r of (data ?? []) as unknown as { programme_id: string; content: ProgrammeCourses; catalog_versions: { version: number } }[]) {
    const prev = out.get(r.programme_id);
    if (!prev || prev.version < r.catalog_versions.version) out.set(r.programme_id, { version: r.catalog_versions.version, file: r.content });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Announcements
// ---------------------------------------------------------------------------

export interface AnnouncementRow {
  id: string;
  status: 'draft' | 'published' | 'archived';
  title: string;
  body: string;
  /** Programme ids it is for; null for every student. */
  programmes: string[] | null;
  /** Intake codes it is for, e.g. '241'; null for every intake. */
  intakes: string[] | null;
  starts_at: string;
  ends_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}
const ANNOUNCEMENT_COLUMNS = 'id,status,title,body,programmes,intakes,starts_at,ends_at,created_by,created_at,updated_at,published_at';
export type AnnouncementDraft = Pick<AnnouncementRow, 'title' | 'body' | 'programmes' | 'intakes' | 'starts_at' | 'ends_at'>;

/** For staff: all of them. For a student: the current ones meant for them (the database filters). */
export async function listAnnouncements(c: SupabaseClient): Promise<AnnouncementRow[]> {
  const { data, error } = await c.from('announcements').select(ANNOUNCEMENT_COLUMNS).order('created_at', { ascending: false }).limit(100);
  fail(error);
  return data as AnnouncementRow[];
}

export async function createAnnouncement(c: SupabaseClient, a: AnnouncementDraft): Promise<AnnouncementRow> {
  const { data, error } = await c.from('announcements').insert(a).select(ANNOUNCEMENT_COLUMNS).single();
  fail(error);
  return data as AnnouncementRow;
}

export async function updateAnnouncement(c: SupabaseClient, id: string, patch: Partial<AnnouncementDraft & Pick<AnnouncementRow, 'status'>>): Promise<AnnouncementRow> {
  const { data, error } = await c.from('announcements').update(patch).eq('id', id).select(ANNOUNCEMENT_COLUMNS).single();
  fail(error);
  return data as AnnouncementRow;
}

export async function deleteAnnouncement(c: SupabaseClient, id: string): Promise<void> {
  const { data, error } = await c.from('announcements').delete().eq('id', id).select('id');
  fail(error);
  if (!data?.length) throw new Error('Only a content admin can delete a draft, and only while it is a draft.');
}

// ---------------------------------------------------------------------------
// People and the overview
// ---------------------------------------------------------------------------

export interface Person {
  user_id: string;
  email: string;
  username: string | null;
  programme_id: string | null;
  intake: string | null;
  setup_complete: boolean;
  created_at: string;
  last_sign_in_at: string | null;
  suspended: boolean;
  staff_role: string | null;
}

export async function searchPeople(c: SupabaseClient, q: string): Promise<Person[]> {
  const { data, error } = await c.rpc('people_search', { q });
  fail(error);
  return data as Person[];
}

export async function suspendPerson(c: SupabaseClient, target: string, suspend: boolean, why: string): Promise<void> {
  const { error } = await c.rpc('people_suspend', { target, suspend, why });
  fail(error);
}

/** Counts of what needs attention; only the keys the caller's role and areas allow are present. */
export interface Overview {
  reports_open?: number;
  reports_new?: number;
  calendar_drafts?: number;
  catalog_drafts?: number;
  announcements_live?: number;
  accounts?: number;
  accounts_this_week?: number;
  setup_unfinished?: number;
}

export async function staffOverview(c: SupabaseClient): Promise<Overview> {
  const { data, error } = await c.rpc('staff_overview');
  fail(error);
  return (data ?? {}) as Overview;
}
