import type { SupabaseClient } from '@supabase/supabase-js';
import { version } from '../../package.json';

/**
 * Feedback and bug reports (supabase/migrations/*_feedback_reports.sql enforces every rule: who reads and changes
 * what, lengths, rate limits, screenshot type and size).
 */

export type FeedbackType = 'bug' | 'feedback';
export type FeedbackStatus = 'new' | 'in_progress' | 'resolved' | 'closed';

export const FEEDBACK_STATUS: Record<FeedbackStatus, string> = { new: 'New', in_progress: 'In progress', resolved: 'Resolved', closed: 'Closed' };
export const MESSAGE_MIN = 10;
export const MESSAGE_MAX = 2000;
export const SCREENSHOT_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const SCREENSHOT_MAX_BYTES = 2 * 1024 * 1024;

export interface FeedbackReply {
  id: string;
  body: string;
  created_at: string;
  /** A message the student added (a follow-up or a reopen), not a team reply. */
  from_student?: boolean;
}

export interface FeedbackReport {
  id: string;
  user_id: string;
  type: FeedbackType;
  message: string;
  page: string;
  context: Record<string, string>;
  programme: string | null;
  batch: string | null;
  screenshot_path: string | null;
  status: FeedbackStatus;
  created_at: string;
  updated_at: string;
  last_reply_at: string | null;
  seen_reply_at: string | null;
  /** The admin handling it (update 6). */
  assigned_to?: string | null;
  reopened_count?: number;
  /** When the student last added a message. */
  last_student_at?: string | null;
  feedback_replies?: FeedbackReply[];
}

/** The details sent with a report, as the student sees them before sending. Nothing else is collected. */
export function reportContext(): Record<string, string> {
  const ua = navigator.userAgent;
  const browser =
    /Edg\/([\d]+)/.exec(ua)?.[0].replace('Edg/', 'Edge ') ??
    /OPR\/([\d]+)/.exec(ua)?.[0].replace('OPR/', 'Opera ') ??
    /Chrome\/([\d]+)/.exec(ua)?.[0].replace('Chrome/', 'Chrome ') ??
    /Version\/([\d.]+).*Safari/.exec(ua)?.[1]?.replace(/^/, 'Safari ') ??
    /Firefox\/([\d]+)/.exec(ua)?.[0].replace('Firefox/', 'Firefox ') ??
    'Unknown browser';
  const os = /Android [\d.]+/.exec(ua)?.[0] ?? /iPhone OS [\d_]+/.exec(ua)?.[0].replace(/_/g, '.').replace('iPhone OS', 'iOS') ?? /Windows NT [\d.]+/.exec(ua)?.[0].replace('NT ', '') ?? /Mac OS X [\d_]+/.exec(ua)?.[0].replace(/_/g, '.') ?? (/Linux/.test(ua) ? 'Linux' : 'Unknown system');
  return {
    'App version': version,
    Browser: browser,
    System: os,
    Screen: `${innerWidth}×${innerHeight}`,
    Connection: navigator.onLine ? 'Online' : 'Offline',
    Language: navigator.language,
  };
}

/** The route part of the address only (never a query or anything after it). */
export const currentPage = () => (location.hash.split('?')[0] || '#/today').slice(0, 200);

/** A plain sentence for a database or network error. The database's own messages (limits) are kept. */
function plain(e: { message: string; code?: string }): Error {
  if (/failed to fetch|network/i.test(e.message)) return new Error('Couldn’t reach the server. Check your connection and try again.');
  if (e.code === 'P0001') return new Error(e.message);
  if (/check constraint|violates/i.test(e.message)) return new Error(`Write between ${MESSAGE_MIN} and ${MESSAGE_MAX.toLocaleString('en-US')} characters.`);
  if (/row-level security|permission denied/i.test(e.message)) return new Error('You don’t have permission to do that.');
  return new Error('Something went wrong on the server. Try again.');
}

const extOf = (type: string) => (type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg');

export async function sendReport(
  c: SupabaseClient,
  input: { type: FeedbackType; message: string; page: string; context: Record<string, string>; programme?: string; batch?: string; screenshot?: Blob | null },
): Promise<FeedbackReport> {
  const { data, error } = await c
    .from('feedback_reports')
    .insert({ type: input.type, message: input.message.trim(), page: input.page, context: input.context, programme: input.programme ?? null, batch: input.batch ?? null })
    .select('*')
    .single();
  if (error) throw plain(error);
  const report = data as FeedbackReport;
  if (input.screenshot) {
    const path = `${report.user_id}/${report.id}.${extOf(input.screenshot.type)}`;
    const up = await c.storage.from('feedback-screenshots').upload(path, input.screenshot, { upsert: false, contentType: input.screenshot.type });
    // The report itself is in; a failed screenshot is reported without losing it.
    if (up.error) throw Object.assign(new Error('Your report was sent, but the screenshot couldn’t be uploaded.'), { sent: true });
    const { error: e2 } = await c.from('feedback_reports').update({ screenshot_path: path }).eq('id', report.id);
    if (e2) throw Object.assign(new Error('Your report was sent, but the screenshot couldn’t be attached.'), { sent: true });
    report.screenshot_path = path;
  }
  return report;
}

const WITH_REPLIES = '*, feedback_replies(id, body, created_at, from_student)';

export async function myReports(c: SupabaseClient, userId: string): Promise<FeedbackReport[]> {
  const { data, error } = await c.from('feedback_reports').select(WITH_REPLIES).eq('user_id', userId).order('created_at', { ascending: false });
  if (error) throw plain(error);
  return sortReplies(data as FeedbackReport[]);
}

/**
 * Marks the replies as read. The reply's time comes from the server, so "seen" is never earlier than it: a phone whose
 * clock runs behind would otherwise keep showing "New reply".
 */
export async function markSeen(c: SupabaseClient, id: string, lastReplyAt?: string | null): Promise<void> {
  const now = new Date().toISOString();
  const seen = lastReplyAt && lastReplyAt > now ? lastReplyAt : now;
  const { error } = await c.from('feedback_reports').update({ seen_reply_at: seen }).eq('id', id);
  if (error) throw plain(error);
}

export const hasNewReply = (r: Pick<FeedbackReport, 'last_reply_at' | 'seen_reply_at'>) => !!r.last_reply_at && (!r.seen_reply_at || r.last_reply_at > r.seen_reply_at);

export interface InboxFilter {
  /** A user id, or 'none' for reports nobody is assigned to. */
  assigned?: string;
  type?: FeedbackType;
  status?: FeedbackStatus;
  programme?: string;
  batch?: string;
}

/** Every report, for admins and the super admin (the database returns nothing to anyone else). */
export async function inbox(c: SupabaseClient, f: InboxFilter): Promise<FeedbackReport[]> {
  let q = c.from('feedback_reports').select(WITH_REPLIES).order('created_at', { ascending: false }).limit(200);
  if (f.type) q = q.eq('type', f.type);
  if (f.status) q = q.eq('status', f.status);
  if (f.programme) q = q.eq('programme', f.programme);
  if (f.batch) q = q.eq('batch', f.batch);
  if (f.assigned) q = f.assigned === 'none' ? q.is('assigned_to', null) : q.eq('assigned_to', f.assigned);
  const { data, error } = await q;
  if (error) throw plain(error);
  return sortReplies(data as FeedbackReport[]);
}

export async function setReportStatus(c: SupabaseClient, id: string, status: FeedbackStatus): Promise<void> {
  const { data, error } = await c.from('feedback_reports').update({ status }).eq('id', id).select('id');
  if (error) throw plain(error);
  if (!data?.length) throw new Error('You don’t have permission to do that.');
}

export async function replyTo(c: SupabaseClient, reportId: string, authorId: string, body: string): Promise<void> {
  const { error } = await c.from('feedback_replies').insert({ report_id: reportId, author_id: authorId, body: body.trim() });
  if (error) throw plain(error);
}

/** The student wrote since the team's last reply: the inbox shows it as waiting on the team. */
export const hasNewStudentMessage = (r: Pick<FeedbackReport, 'last_student_at' | 'last_reply_at'>) => !!r.last_student_at && (!r.last_reply_at || r.last_student_at > r.last_reply_at);

/** Reports closed or resolved more than this many days ago can't be reopened (the database checks it too). */
export const REOPEN_DAYS = 30;
export const canReopen = (r: Pick<FeedbackReport, 'status' | 'updated_at'>, now = Date.now()) =>
  (r.status === 'resolved' || r.status === 'closed') && now - Date.parse(r.updated_at) <= REOPEN_DAYS * 86_400_000;

/** The sender adds a message; a resolved or closed report reopens. Returns the report's status afterwards. */
export async function followUp(c: SupabaseClient, reportId: string, body: string): Promise<FeedbackStatus> {
  const { data, error } = await c.rpc('feedback_follow_up', { report: reportId, body: body.trim() });
  if (error) throw plain(error);
  return data as FeedbackStatus;
}

/** Admins a report can be assigned to. */
export async function feedbackHandlers(c: SupabaseClient): Promise<{ user_id: string; email: string }[]> {
  const { data, error } = await c.rpc('feedback_handlers');
  if (error) throw plain(error);
  return data as { user_id: string; email: string }[];
}

export async function assignReport(c: SupabaseClient, id: string, to: string | null): Promise<void> {
  const { data, error } = await c.from('feedback_reports').update({ assigned_to: to }).eq('id', id).select('id');
  if (error) throw plain(error);
  if (!data?.length) throw new Error('You don’t have permission to do that.');
}

export interface FeedbackNote {
  id: string;
  author_id: string | null;
  body: string;
  created_at: string;
}

/** The team's internal notes on a report. Students never see them. */
export async function reportNotes(c: SupabaseClient, reportId: string): Promise<FeedbackNote[]> {
  const { data, error } = await c.from('feedback_notes').select('id, author_id, body, created_at').eq('report_id', reportId).order('created_at');
  if (error) throw plain(error);
  return data as FeedbackNote[];
}

export async function addNote(c: SupabaseClient, reportId: string, authorId: string, body: string): Promise<void> {
  const { error } = await c.from('feedback_notes').insert({ report_id: reportId, author_id: authorId, body: body.trim() });
  if (error) throw plain(error);
}

/** A short-lived link to a private screenshot. */
export async function screenshotUrl(c: SupabaseClient, path: string): Promise<string | null> {
  const { data } = await c.storage.from('feedback-screenshots').createSignedUrl(path, 300);
  return data?.signedUrl ?? null;
}

function sortReplies(list: FeedbackReport[]): FeedbackReport[] {
  for (const r of list) r.feedback_replies = [...(r.feedback_replies ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at));
  return list;
}

/**
 * Prepares a screenshot: only PNG, JPEG or WebP; redrawn on the device (which drops location and camera details)
 * and scaled down to at most 1600px on its longer side; refused if still over 2 MB.
 */
export async function prepareScreenshot(file: File): Promise<Blob> {
  if (!(SCREENSHOT_TYPES as readonly string[]).includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP image.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser can’t prepare the image.');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const encode = (type: string) => new Promise<Blob | null>((res) => canvas.toBlob(res, type, 0.85));
  let out = await encode('image/webp');
  if (!out || out.type !== 'image/webp') out = await encode('image/jpeg');
  if (!out) throw new Error('Couldn’t prepare the image.');
  if (out.size > SCREENSHOT_MAX_BYTES) throw new Error('The image is over 2 MB even after shrinking it. Try a smaller one.');
  return out;
}
