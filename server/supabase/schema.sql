create table if not exists public.riders (
  id text primary key,
  name text not null,
  "mobileNumber" text not null,
  "emergencyMobileNumber" text not null,
  address text not null,
  city text not null,
  "bloodGroup" text not null,
  "tshirtSize" text not null,
  "birthDate" text not null,
  "photoPath" text,
  status text not null default 'pending',
  "bibNumber" integer,
  "reviewNote" text,
  "createdAt" text not null,
  "reviewedAt" text
);

create table if not exists public.rides (
  id text primary key,
  "riderId" text not null references public.riders(id) on delete cascade,
  "distanceKm" double precision not null,
  "durationSeconds" integer not null,
  "avgSpeedKmh" double precision not null,
  "startedAt" text not null,
  "endedAt" text not null,
  path text not null,
  "createdAt" text not null,
  flagged boolean not null default false,
  "flagReason" text
);
create index if not exists idx_rides_rider on public.rides ("riderId");

create table if not exists public.locations (
  id text primary key,
  "riderId" text not null references public.riders(id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  "recordedAt" text not null,
  "receivedAt" text not null
);
create index if not exists idx_locations_rider_time on public.locations ("riderId", "recordedAt");
create index if not exists idx_locations_time on public.locations ("recordedAt");

create table if not exists public.alerts (
  id text primary key,
  "riderId" text not null references public.riders(id) on delete cascade,
  lat double precision,
  lng double precision,
  message text,
  "createdAt" text not null,
  "resolvedAt" text,
  "resolvedBy" text
);
create unique index if not exists idx_one_active_alert_per_rider
  on public.alerts ("riderId") where "resolvedAt" is null;

create table if not exists public.counters (
  name text primary key,
  value bigint not null
);

create table if not exists public.audit_logs (
  id text primary key,
  "riderId" text,
  "actorType" text not null,
  "actorId" text,
  "actorName" text,
  action text not null,
  details text,
  "createdAt" text not null
);
create index if not exists idx_audit_time on public.audit_logs ("createdAt");
create index if not exists idx_audit_rider on public.audit_logs ("riderId", "createdAt");
create index if not exists idx_audit_actor on public.audit_logs ("actorId", "createdAt");

create table if not exists public.messages (
  id text primary key,
  body text not null,
  audience text not null,
  "recipientIds" text[] not null,
  "recipientCount" integer not null,
  "sentBy" text,
  "createdAt" text not null
);
create index if not exists idx_messages_time on public.messages ("createdAt");

-- The ride's destination pin. The active one has no "clearedAt"; older ones
-- are kept as a record.
create table if not exists public.destinations (
  id text primary key,
  name text not null,
  note text,
  lat double precision not null,
  lng double precision not null,
  "setBy" text,
  "createdAt" text not null,
  "clearedAt" text,
  "clearedBy" text
);
create index if not exists idx_destinations_active on public.destinations ("createdAt") where "clearedAt" is null;

-- Race sessions: when the admin starts and ends the race on each day of the
-- cyclothon. "endsAt" is null while the race runs with no end set.
create table if not exists public.race_sessions (
  id text primary key,
  name text not null,
  "startsAt" text not null,
  "endsAt" text,
  "createdBy" text,
  "createdAt" text not null
);
create index if not exists idx_race_sessions_starts on public.race_sessions ("startsAt");

-- Riders the main admin has marked as admins. They log in with their mobile
-- number and date of birth.
create table if not exists public.admin_roles (
  "riderId" text primary key references public.riders(id) on delete cascade,
  "grantedBy" text,
  "grantedAt" text not null
);

-- Kudos and likes on rides.
create table if not exists public.ride_reactions (
  "rideId" text not null references public.rides(id) on delete cascade,
  "riderId" text not null references public.riders(id) on delete cascade,
  kind text not null,
  "createdAt" text not null,
  primary key ("rideId", "riderId", kind)
);

-- People who may only watch riders on the map, each with a secret link.
-- "riderId" limits the link to one rider; null means every rider.
create table if not exists public.viewers (
  id text primary key,
  code text not null unique,
  name text not null,
  "riderId" text references public.riders(id) on delete cascade,
  "createdBy" text,
  "createdAt" text not null
);

create or replace function public.next_bib_number()
returns bigint
language sql
security invoker
set search_path = ''
as $$
  insert into public.counters as current_counter (name, value)
  values ('bibNumber', 1)
  on conflict (name) do update set value = current_counter.value + 1
  returning current_counter.value;
$$;

create or replace function public.save_location_points(p_points jsonb, p_cutoff text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.locations where "recordedAt" < p_cutoff;

  insert into public.locations (id, "riderId", lat, lng, "recordedAt", "receivedAt")
  select id, "riderId", lat, lng, "recordedAt", "receivedAt"
  from jsonb_to_recordset(p_points) as point(
    id text,
    "riderId" text,
    lat double precision,
    lng double precision,
    "recordedAt" text,
    "receivedAt" text
  );
end;
$$;

alter table public.riders enable row level security;
alter table public.rides enable row level security;
alter table public.locations enable row level security;
alter table public.alerts enable row level security;
alter table public.counters enable row level security;
alter table public.audit_logs enable row level security;
alter table public.messages enable row level security;
alter table public.destinations enable row level security;
alter table public.admin_roles enable row level security;
alter table public.ride_reactions enable row level security;
alter table public.viewers enable row level security;
alter table public.race_sessions enable row level security;

revoke all on public.riders, public.rides, public.locations, public.alerts,
  public.counters, public.audit_logs, public.messages, public.destinations, public.admin_roles,
  public.ride_reactions, public.viewers, public.race_sessions from anon, authenticated;
grant all on public.riders, public.rides, public.locations, public.alerts,
  public.counters, public.audit_logs, public.messages, public.destinations, public.admin_roles,
  public.ride_reactions, public.viewers, public.race_sessions to service_role;
revoke all on function public.next_bib_number() from public, anon, authenticated;
grant execute on function public.next_bib_number() to service_role;
revoke all on function public.save_location_points(jsonb, text) from public, anon, authenticated;
grant execute on function public.save_location_points(jsonb, text) to service_role;
