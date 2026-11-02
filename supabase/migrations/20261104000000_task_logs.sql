-- Repeating tasks: each day of a repeating task is ticked on its own, in a `taskLogs` record keyed by (taskId, date).
-- The sync table only accepts the tables it knows, so add this one. Apply this before deploying the app that writes it:
-- until then the server rejects the new records and a student's whole push fails.
alter table public.records drop constraint records_tbl_check;
alter table public.records add constraint records_tbl_check
  check (tbl in ('courses', 'assessments', 'events', 'tasks', 'categories', 'classLogs', 'taskLogs', 'settings', 'presets'));
