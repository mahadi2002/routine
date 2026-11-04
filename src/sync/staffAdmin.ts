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

/** The user list (F1): account information only. `state` filters; `total` is the full count for paging. */
export type PeopleState = 'all' | 'active' | 'suspended' | 'setup_unfinished' | 'removal' | 'staff';
export interface ListedPerson extends Person {
  removal: 'requested' | 'scheduled' | null;
  remove_after: string | null;
}
export async function listPeople(
  c: SupabaseClient,
  opts: { q?: string; programme?: string | null; state?: PeopleState; offset?: number; size?: number },
): Promise<{ rows: ListedPerson[]; total: number }> {
  const { data, error } = await c.rpc('people_list', {
    q: opts.q?.trim() || null,
    programme: opts.programme || null,
    state: opts.state ?? 'all',
    page_size: opts.size ?? 50,
    page_offset: opts.offset ?? 0,
  });
  fail(error);
  const rows = (data ?? []) as (ListedPerson & { total: number })[];
  return { rows, total: rows.length ? Number(rows[0]!.total) : 0 };
}

/** One person's account details (F2). Opening them is written to the audit log. */
export interface PersonDetail extends Person {
  two_step: boolean;
  push_devices: number;
  records: number;
  reports: { id: string; type: string; status: string; created_at: string }[];
  removal: { id: string; status: 'requested' | 'scheduled'; reason: string; requested_at: string; requested_by: string | null; remove_after: string | null } | null;
  history: { at: string; action: string; actor: string | null; details: Record<string, unknown> }[];
}
export async function personDetail(c: SupabaseClient, target: string): Promise<PersonDetail> {
  const { data, error } = await c.rpc('people_detail', { target });
  fail(error);
  return data as PersonDetail;
}

/** An admin asks the super admin to remove an account (F4). */
export async function requestRemoval(c: SupabaseClient, target: string, why: string): Promise<void> {
  const { error } = await c.rpc('people_request_removal', { target, why });
  fail(error);
}

/**
 * The super admin removes an account (F3): after 30 days (restorable until then), or now. "Now" asks the removal
 * function to finish straight away; if that can't be reached, the daily run finishes it. Returns whether it's gone.
 */
export async function removePerson(c: SupabaseClient, target: string, why: string, permanent: boolean): Promise<{ removeAfter: string; removedNow: boolean }> {
  const { data, error } = await c.rpc('people_remove', { target, why, permanent });
  fail(error);
  let removedNow = false;
  if (permanent) {
    const run = await c.functions.invoke('account-removals', { method: 'POST' }).catch(() => ({ error: true }));
    removedNow = !run.error;
  }
  return { removeAfter: data as string, removedNow };
}

export async function decideRemoval(c: SupabaseClient, request: string, approve: boolean, note: string | null): Promise<void> {
  const { error } = await c.rpc('people_decide_removal', { request, approve, note });
  fail(error);
}

/** Stops a scheduled removal (or withdraws a request); the account can sign in again. */
export async function cancelRemoval(c: SupabaseClient, target: string, why: string): Promise<void> {
  const { error } = await c.rpc('people_cancel_removal', { target, why });
  fail(error);
}

export interface Removal {
  id: string;
  user_id: string;
  email: string;
  status: 'requested' | 'declined' | 'expired' | 'scheduled' | 'restored' | 'done';
  reason: string;
  requested_by: string | null;
  requested_at: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  remove_after: string | null;
  done_at: string | null;
}
/** Open requests and scheduled removals, and the last 30 days' outcomes: all for the super admin, own for an admin. */
export async function listRemovals(c: SupabaseClient): Promise<Removal[]> {
  const { data, error } = await c.rpc('people_removals');
  fail(error);
  return (data ?? []) as Removal[];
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
  removals_scheduled?: number;
  removal_requests?: number;
  data_requests_open?: number;
  data_requests_due?: number;
}

export async function staffOverview(c: SupabaseClient): Promise<Overview> {
  const { data, error } = await c.rpc('staff_overview');
  fail(error);
  return (data ?? {}) as Overview;
}

// ---------------------------------------------------------------------------
// Admin releases 2 and 3: account actions, site settings, sign-ups, usernames, usage, audit export, data requests
// ---------------------------------------------------------------------------

/** F6: signs an account out on every device. */
export async function signOutPerson(c: SupabaseClient, target: string, why: string): Promise<void> {
  const { error } = await c.rpc('people_sign_out', { target, why });
  fail(error);
}

/** F8: logs it, then asks Supabase Auth to send the normal password reset email. Staff never see or set passwords. */
export async function sendPasswordReset(c: SupabaseClient, target: string): Promise<string> {
  const { data, error } = await c.rpc('people_password_reset', { target });
  fail(error);
  const email = data as string;
  const sent = await c.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/` });
  fail(sent.error);
  return email;
}

/** F9: frees an account's username; the super admin can reserve it so nobody else takes it. */
export async function releaseUsername(c: SupabaseClient, target: string, why: string, reserve: boolean): Promise<void> {
  const { error } = await c.rpc('people_release_username', { target, why, reserve });
  fail(error);
}
export async function reserveUsername(c: SupabaseClient, name: string, reserved: boolean, why: string): Promise<void> {
  const { error } = await c.rpc('username_reserve', { name, reserved, why });
  fail(error);
}
export async function listReservedUsernames(c: SupabaseClient): Promise<string[]> {
  const { data, error } = await c.rpc('reserved_usernames_list');
  fail(error);
  return ((data ?? []) as { name: string }[]).map((r) => r.name);
}

/** F7: clears a staff member's two-step sign-in (super admin). */
export async function resetTwoStep(c: SupabaseClient, target: string, why: string): Promise<void> {
  const { error } = await c.rpc('staff_reset_two_step', { target, why });
  fail(error);
}

/** F10–F12: one site setting (super admin). */
export async function setSiteSetting(c: SupabaseClient, k: 'notice' | 'maintenance' | 'signups' | 'features', v: Record<string, unknown>): Promise<void> {
  const { error } = await c.rpc('site_set', { k, v });
  fail(error);
}

/** F11: the allow and block lists for sign-ups (super admin). */
export interface SignupEntry {
  list: 'allowed' | 'blocked';
  email: string;
  note: string | null;
  added_at: string;
}
export async function listSignupLists(c: SupabaseClient): Promise<SignupEntry[]> {
  const { data, error } = await c.rpc('signup_lists');
  fail(error);
  return (data ?? []) as SignupEntry[];
}
export async function setSignupAllowed(c: SupabaseClient, email: string, allowed: boolean, why: string | null): Promise<void> {
  const { error } = await c.rpc('signup_allow', { target_email: email, allowed, why });
  fail(error);
}
export async function setSignupBlocked(c: SupabaseClient, email: string, blocked: boolean, why: string | null): Promise<void> {
  const { error } = await c.rpc('signup_block', { target_email: email, blocked, why });
  fail(error);
}

/** F13: counts only. */
export interface Usage {
  accounts: number;
  students: number;
  set_up: number;
  active_7d: number;
  active_30d: number;
  new_7d: number;
  by_programme: Record<string, number>;
  by_intake: Record<string, number>;
  push_devices: number;
  push_students: number;
  reports_open: number;
  records: number;
  storage_bytes: Record<string, number>;
}
export async function staffUsage(c: SupabaseClient): Promise<Usage> {
  const { data, error } = await c.rpc('staff_usage');
  fail(error);
  return data as Usage;
}

/** F14: an export of the audit log is itself recorded. */
export async function noteAuditExport(c: SupabaseClient, rows: number, filters: Record<string, unknown>): Promise<void> {
  const { error } = await c.rpc('audit_note_export', { row_count: rows, filters });
  fail(error);
}

/** F15: students' data requests (super admin). */
export interface DataRequest {
  id: string;
  email: string;
  kind: 'copy' | 'correct' | 'delete';
  received_on: string;
  due_on: string;
  status: 'open' | 'done' | 'declined';
  notes: string;
  created_at: string;
  done_at: string | null;
}
export async function listDataRequests(c: SupabaseClient): Promise<DataRequest[]> {
  const { data, error } = await c.rpc('data_requests_list');
  fail(error);
  return (data ?? []) as DataRequest[];
}
export async function saveDataRequest(
  c: SupabaseClient,
  r: { id: string | null; email: string; kind: DataRequest['kind']; received_on: string; due_on: string | null; status: DataRequest['status']; notes: string },
): Promise<string> {
  const { data, error } = await c.rpc('data_request_save', {
    request: r.id,
    req_email: r.email,
    req_kind: r.kind,
    received: r.received_on,
    due: r.due_on,
    req_status: r.status,
    req_notes: r.notes,
  });
  fail(error);
  return data as string;
}
