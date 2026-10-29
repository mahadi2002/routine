// Applies all migrations to an in-process Postgres (PGlite) with the auth/storage shim and prints a summary.
// Usage: node scripts/check-migrations.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';

const db = await PGlite.create();
await db.exec(readFileSync('supabase/tests/auth-shim.sql', 'utf8'));
for (const f of readdirSync('supabase/migrations').sort()) {
  await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  console.log('applied', f);
}
console.log((await db.query(`select trimester_id, status, version, jsonb_array_length(content -> 'rules') as rules from public.calendar_versions`)).rows);
console.log((await db.query('select action, entity from public.audit_log')).rows);
await db.close();
