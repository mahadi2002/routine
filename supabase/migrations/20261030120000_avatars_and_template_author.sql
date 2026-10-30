-- Accounts v2: profile photos and an optional publisher name on shared section templates.
-- The profile itself (name, department, student ID, admission trimester) syncs as a private
-- setting through public.records, which only its owner can read; nothing here exposes it.

-- ---------------------------------------------------------------------------
-- Profile photos: private bucket, one folder per user (<uid>/...), owner-only, 1 MB,
-- JPEG/PNG/WebP. Photos are resized on the device before upload.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "avatars: owner reads" on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "avatars: owner uploads" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "avatars: owner replaces" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "avatars: owner deletes" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------------------
-- Templates: the publisher may choose to show their display name (off by default in the app).
-- Never the student ID or email: only a short free-text name the publisher typed.
-- ---------------------------------------------------------------------------

alter table public.section_templates
  add column author_name text check (author_name is null or char_length(btrim(author_name)) between 1 and 80);

grant select (author_name) on public.section_templates to anon, authenticated;
grant insert (author_name) on public.section_templates to authenticated;
grant update (author_name) on public.section_templates to authenticated;

-- Only the publisher sets or clears their name; reps editing a template can't change it.
create function private.guard_template_author()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.author_name is distinct from old.author_name and (select auth.uid()) is distinct from old.created_by then
    raise exception 'only the publisher can change the name shown on a template' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger section_templates_author_guard
  before update on public.section_templates
  for each row execute function private.guard_template_author();
