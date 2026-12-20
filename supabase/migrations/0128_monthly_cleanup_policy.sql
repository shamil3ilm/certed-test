-- 0128: admin-configurable monthly data cleanup policy on org_settings.
--
-- Stores which operational categories the admin chooses to erase vs keep
-- (timetable_slots, calendar_events, meet_links, reminders, announcements,
-- notifications) and when the manual cleanup was last run.

begin;

alter table public.org_settings
  add column if not exists cleanup_policy jsonb not null default
    '{"timetable_slots":false,"calendar_events":false,"meet_links":false,"reminders":false,"announcements":false,"notifications":false}'::jsonb,
  add column if not exists last_cleanup_at timestamptz;

comment on column public.org_settings.cleanup_policy is
  'Admin Keep (false) / Erase (true) preferences per operational data category for monthly cleanup.';
comment on column public.org_settings.last_cleanup_at is
  'Timestamp when an admin last ran the monthly cleanup.';

commit;
