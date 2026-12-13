-- Run once in Supabase: SQL Editor > New query > paste all of this > Run.
-- Adds race sessions: the times the admin starts and ends the race each day
-- of the cyclothon. Rankings during a race count only km ridden inside it.
-- Safe to run again; it deletes nothing.

create table if not exists public.race_sessions (
  id text primary key,
  name text not null,
  "startsAt" text not null,
  "endsAt" text,
  "createdBy" text,
  "createdAt" text not null
);
create index if not exists idx_race_sessions_starts on public.race_sessions ("startsAt");

alter table public.race_sessions enable row level security;
revoke all on public.race_sessions from anon, authenticated;
grant all on public.race_sessions to service_role;

notify pgrst, 'reload schema';
