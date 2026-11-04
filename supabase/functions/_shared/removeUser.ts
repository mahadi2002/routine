// Removes an account for good: the files it stored (profile photo, feedback screenshots, which don't cascade), then
// the user, whose synced records, keys, reports and push devices go with it (ON DELETE CASCADE).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';

const FOLDERS = ['avatars', 'feedback-screenshots'];

export async function removeUserFiles(admin: SupabaseClient, userId: string): Promise<string | null> {
  for (const bucket of FOLDERS) {
    const store = admin.storage.from(bucket);
    const { data: files, error } = await store.list(userId, { limit: 1000 });
    if (error) return `${bucket}: ${error.message}`;
    if (files?.length) {
      const { error: removeError } = await store.remove(files.map((f) => `${userId}/${f.name}`));
      if (removeError) return `${bucket}: ${removeError.message}`;
    }
  }
  return null;
}

/** Files first, then the user. A user already gone counts as removed. */
export async function removeUser(admin: SupabaseClient, userId: string): Promise<string | null> {
  const fileError = await removeUserFiles(admin, userId);
  if (fileError) return fileError;
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error && !/not found/i.test(error.message)) return error.message;
  return null;
}
