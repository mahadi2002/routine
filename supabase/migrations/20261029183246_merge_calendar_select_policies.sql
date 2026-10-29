-- Advisor 0006 (multiple permissive policies): signed-in users had two SELECT policies on
-- calendar_versions. One policy per role keeps the same access with a single check.

drop policy "calendar: everyone reads published" on public.calendar_versions;
drop policy "calendar: staff read all" on public.calendar_versions;

create policy "calendar: visitors read published" on public.calendar_versions
  for select to anon
  using (status = 'published');

create policy "calendar: users read published, staff read all" on public.calendar_versions
  for select to authenticated
  using (status = 'published' or (select private.has_role(array['admin', 'editor'])));
