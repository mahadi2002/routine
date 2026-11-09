-- Student email domains, checked against real UIU addresses. BBA in AIS and BA in English use domains the degree's
-- short name doesn't give; the others listed were only assumed until now. Addresses hold the batch and the serial, not
-- the "last 6 ID digits" the first version of this table's comment said. EMBA students were seen on @mba addresses:
-- 'mba' stays as a first guess for the profile, and the app has the student choose between MBA and EMBA at setup.
insert into public.programme_email_domains (domain, programme_id, confirmed) values
  ('bba-ais', 'bba-ais', true), ('baeng', 'english', true)
on conflict (domain) do update set programme_id = excluded.programme_id, confirmed = true;

update public.programme_email_domains set confirmed = true
 where domain in ('bba', 'bseco', 'bseee', 'bsseds', 'bssmsj', 'bpharm', 'bsbge', 'mba', 'mscse', 'mseco');
