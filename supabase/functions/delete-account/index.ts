// Deletes the calling user's account. Their synced records and template reports are
// removed by ON DELETE CASCADE; templates they published stay, unlinked from them.
import { withSupabase } from 'npm:@supabase/server@1.9.2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const handler = withSupabase({ auth: 'user' }, async (req, ctx) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors });
  const userId = ctx.userClaims?.sub;
  if (!userId) return Response.json({ error: 'not signed in' }, { status: 401, headers: cors });

  // Deleting a user does not revoke tokens already issued: sign out every session first.
  const jwt = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  await ctx.supabaseAdmin.auth.admin.signOut(jwt, 'global');
  const { error } = await ctx.supabaseAdmin.auth.admin.deleteUser(userId);
  if (error) return Response.json({ error: error.message }, { status: 500, headers: cors });
  return Response.json({ deleted: true }, { headers: cors });
});

Deno.serve((req) => (req.method === 'OPTIONS' ? new Response('ok', { headers: cors }) : handler(req)));
