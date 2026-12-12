-- Course aliases and the list of venues weather could not place.
--
-- golf_course_aliases records a spelling that the name matcher cannot
-- resolve on its own. A row points at coordinates, or at a canonical course
-- name that already has 2024–2026 coordinates. It does not store dates.
-- Weather still uses the event's own start and end.
--
-- golf_course_match_misses is one row per event that was skipped because
-- its course did not match. v_golf_unmatched_courses is the list to fix.
--
-- Signed-in users can read both. Writes stay with the service role.
-- Not applied to the live project by this file.

create table public.golf_course_aliases (
  id bigint generated always as identity primary key,
  alias_name text not null,
  canonical_name text,
  latitude numeric(9, 6),
  longitude numeric(9, 6),
  note text,
  created_at timestamptz not null default now(),
  constraint golf_course_aliases_name check (length(btrim(alias_name)) > 0),
  constraint golf_course_aliases_coords_pair check ((latitude is null) = (longitude is null)),
  constraint golf_course_aliases_lat_range check (latitude is null or latitude between -90 and 90),
  constraint golf_course_aliases_lon_range check (longitude is null or longitude between -180 and 180),
  constraint golf_course_aliases_target check (
    nullif(btrim(canonical_name), '') is not null
    or (latitude is not null and longitude is not null)
  )
);

create unique index golf_course_aliases_name_lower_idx
  on public.golf_course_aliases (lower(btrim(alias_name)));

create table public.golf_course_match_misses (
  tour text not null default 'pga',
  datagolf_event_id integer not null,
  calendar_year integer not null,
  course text,
  reason text not null,
  candidates text,
  last_seen_at timestamptz not null default now(),
  primary key (tour, datagolf_event_id, calendar_year),
  constraint golf_course_match_misses_reason check (length(btrim(reason)) > 0)
);

create index golf_course_match_misses_course_idx
  on public.golf_course_match_misses (course);

comment on table public.golf_course_aliases is
  'A course spelling that should use these coordinates, or a canonical course name that already has 2024–2026 coordinates. Dates are not stored here.';

comment on table public.golf_course_match_misses is
  'One row per event whose course still has no weather coordinates. Cleared when a later run matches the course.';

create view public.v_golf_unmatched_courses
with (security_invoker = true) as
select
  coalesce(nullif(btrim(course), ''), '(no course name)') as course,
  count(*)::integer as events,
  min(calendar_year) as first_year,
  max(calendar_year) as last_year,
  max(reason) as reason,
  max(candidates) as candidates,
  max(last_seen_at) as last_seen_at
from public.golf_course_match_misses
group by coalesce(nullif(btrim(course), ''), '(no course name)');

comment on view public.v_golf_unmatched_courses is
  'Courses weather could not place, one row per spelling. Add a golf_course_aliases row, then run weather again for those events.';

alter table public.golf_course_aliases enable row level security;
alter table public.golf_course_match_misses enable row level security;

revoke all on table public.golf_course_aliases, public.golf_course_match_misses
  from public, anon, authenticated;

grant select on table public.golf_course_aliases, public.golf_course_match_misses
  to authenticated;

grant select, insert, update, delete on table
  public.golf_course_aliases, public.golf_course_match_misses
  to service_role;

grant usage, select on sequence public.golf_course_aliases_id_seq to service_role;

revoke all on table public.v_golf_unmatched_courses from public, anon, authenticated;
grant select on table public.v_golf_unmatched_courses to authenticated, service_role;

create policy golf_course_aliases_read on public.golf_course_aliases
  for select to authenticated using (true);

create policy golf_course_match_misses_read on public.golf_course_match_misses
  for select to authenticated using (true);
