// Deletes the calling user's account. Their synced records and template reports are
// removed by ON DELETE CASCADE; templates they published stay, unlinked from them.
// Storage objects don't cascade, so their profile photo and feedback screenshot folders are removed first.
import { withSupabase } from 'npm:@supabase/server@1.9.2';
import { removeUser } from '../_shared/removeUser.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const handler = withSupabase({ auth: 'user' }, async (req, ctx) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors });
  const userId = ctx.userClaims?.sub;
  if (!userId) return Response.json({ error: 'not signed in' }, { status: 401, headers: cors });

  // The super admin can't delete their account here (the database also refuses): hand the role over first.
  const { data: staff } = await ctx.supabaseAdmin.from('staff').select('role').eq('user_id', userId).maybeSingle();
  if (staff?.role === 'super_admin') {
    return Response.json({ error: 'The super admin account cannot be deleted. Hand the role over first.' }, { status: 403, headers: cors });
  }
  // With two-step sign-in set up, a password alone (or a stolen password session) can't delete the account.
  const { data: factors } = await ctx.supabaseAdmin.auth.admin.mfa.listFactors({ userId });
  const aal = (ctx.userClaims as { aal?: string }).aal;
  if (factors?.factors.some((f) => f.status === 'verified') && aal !== 'aal2') {
    return Response.json({ error: 'Enter your two-step sign-in code first, then delete the account.' }, { status: 403, headers: cors });
  }

  // Deleting a user does not revoke tokens already issued: sign out every session first.
  const jwt = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  await ctx.supabaseAdmin.auth.admin.signOut(jwt, 'global');

  const problem = await removeUser(ctx.supabaseAdmin, userId);
  if (problem) return Response.json({ error: problem }, { status: 500, headers: cors });
  return Response.json({ deleted: true }, { headers: cors });
});

Deno.serve((req) => (req.method === 'OPTIONS' ? new Response('ok', { headers: cors }) : handler(req)));
