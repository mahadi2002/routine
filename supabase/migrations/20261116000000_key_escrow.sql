-- Recovery by email: a copy of each student's data key, sealed with a secret only the key-escrow function holds.
-- No client can read or write this table; the function reaches it with the service role.
create table public.key_escrow (
  user_id uuid primary key references auth.users (id) on delete cascade,
  sealed text not null,
  created_at timestamptz not null default now()
);
alter table public.key_escrow enable row level security;
revoke all on public.key_escrow from anon, authenticated;
