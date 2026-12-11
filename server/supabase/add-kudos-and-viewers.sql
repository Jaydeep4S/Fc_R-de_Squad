-- Run once in Supabase: SQL Editor > New query > paste all of this > Run.
-- Adds kudos/likes and viewers. Safe to run again; it deletes nothing.

create table if not exists public.ride_reactions (
  "rideId" text not null references public.rides(id) on delete cascade,
  "riderId" text not null references public.riders(id) on delete cascade,
  kind text not null,
  "createdAt" text not null,
  primary key ("rideId", "riderId", kind)
);

create table if not exists public.viewers (
  id text primary key,
  code text not null unique,
  name text not null,
  "riderId" text references public.riders(id) on delete cascade,
  "createdBy" text,
  "createdAt" text not null
);

alter table public.ride_reactions enable row level security;
alter table public.viewers enable row level security;
revoke all on public.ride_reactions, public.viewers from anon, authenticated;
grant all on public.ride_reactions, public.viewers to service_role;

notify pgrst, 'reload schema';
