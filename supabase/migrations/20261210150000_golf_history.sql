-- Golf history, DataGolf poll log, and round weather.
--
-- Public golf facts (results, rounds, predictions, skill, weather, course
-- locations) are readable by any signed-in user. Writes stay with the
-- service role. Poll bookkeeping is not member data; signed-in users can
-- read the summary view. The request budget table stays service-only.
--
-- Not applied to the live project by this file. Kyle runs it himself.

create table public.golf_events (
  id bigint generated always as identity primary key,
  tour text not null default 'pga',
  calendar_year integer not null,
  season integer,
  datagolf_event_id integer not null,
  name text not null,
  course text,
  start_date date,
  end_date date,
  latitude numeric(9, 6),
  longitude numeric(9, 6),
  is_major boolean not null default false,
  winner_name text,
  winner_dg_id integer,
  updated_at timestamptz not null default now(),
  unique (tour, calendar_year, datagolf_event_id)
);

create table public.golf_event_results (
  id bigint generated always as identity primary key,
  event_id bigint not null references public.golf_events (id) on delete cascade,
  dg_id integer,
  player_name text not null,
  display_name text,
  fin_text text,
  finish_position integer,
  earnings numeric,
  fedex_points numeric,
  made_cut boolean,
  total_strokes integer,
  unique (event_id, player_name)
);

create table public.golf_round_scores (
  id bigint generated always as identity primary key,
  event_id bigint not null references public.golf_events (id) on delete cascade,
  dg_id integer,
  player_name text not null,
  round_num smallint not null check (round_num between 1 and 4),
  course text,
  score integer,
  score_to_par numeric,
  sg_ott numeric,
  sg_app numeric,
  sg_arg numeric,
  sg_putt numeric,
  sg_t2g numeric,
  sg_total numeric,
  driving_dist numeric,
  driving_acc numeric,
  unique (event_id, player_name, round_num)
);

create table public.golf_predictions (
  id bigint generated always as identity primary key,
  event_id bigint not null references public.golf_events (id) on delete cascade,
  dg_id integer,
  player_name text not null,
  model text not null default 'baseline_history_fit',
  win_pct numeric,
  top5_pct numeric,
  top10_pct numeric,
  top20_pct numeric,
  make_cut_pct numeric,
  course_fit numeric,
  course_history numeric,
  captured_at timestamptz not null default now(),
  unique (event_id, player_name)
);

create table public.player_skill_ratings (
  dg_id integer primary key,
  player_name text not null,
  sg_total numeric,
  sg_ott numeric,
  sg_app numeric,
  sg_arg numeric,
  sg_putt numeric,
  driving_dist numeric,
  driving_acc numeric,
  course_fit numeric,
  course_history numeric,
  updated_at timestamptz not null default now()
);

create table public.golf_course_locations (
  tour text not null default 'pga',
  datagolf_event_id integer not null,
  calendar_year integer not null,
  course text,
  latitude numeric(9, 6),
  longitude numeric(9, 6),
  start_date date,
  end_date date,
  updated_at timestamptz not null default now(),
  primary key (tour, datagolf_event_id, calendar_year)
);

create table public.golf_round_weather (
  id bigint generated always as identity primary key,
  event_id bigint not null references public.golf_events (id) on delete cascade,
  round_num smallint not null check (round_num between 1 and 4),
  wave text not null check (wave in ('morning', 'afternoon')),
  observed_on date,
  temp_f numeric,
  humidity_pct numeric,
  precip_in numeric,
  rain_in numeric,
  wind_mph numeric,
  gust_mph numeric,
  wind_dir_deg numeric,
  source text not null default 'open-meteo-archive',
  unique (event_id, round_num, wave)
);

create table public.datagolf_requests (
  id bigint generated always as identity primary key,
  requested_at timestamptz not null default now(),
  endpoint text not null
);

create table public.datagolf_poll_log (
  id bigint generated always as identity primary key,
  endpoint text not null,
  event_id integer,
  calendar_year integer,
  polled_at timestamptz not null default now(),
  http_status integer,
  row_count integer,
  content_hash text,
  source_updated_at timestamptz,
  changed boolean not null default false
);

create table public.datagolf_sync_state (
  job text primary key,
  refreshed_at timestamptz,
  note text
);

create table public.datagolf_backfill_event (
  tour text not null default 'pga',
  calendar_year integer not null,
  season integer,
  datagolf_event_id integer not null,
  event_name text not null,
  want_earnings boolean not null default false,
  want_predictions boolean not null default false,
  rounds_done boolean not null default false,
  results_done boolean not null default false,
  predictions_done boolean not null default false,
  weather_done boolean not null default false,
  last_error text,
  updated_at timestamptz not null default now(),
  primary key (tour, calendar_year, datagolf_event_id)
);

create index golf_event_results_event_id_idx on public.golf_event_results (event_id);
create index golf_event_results_dg_id_idx on public.golf_event_results (dg_id);
create index golf_round_scores_event_id_idx on public.golf_round_scores (event_id);
create index golf_round_scores_dg_id_idx on public.golf_round_scores (dg_id);
create index golf_predictions_event_id_idx on public.golf_predictions (event_id);
create index golf_predictions_dg_id_idx on public.golf_predictions (dg_id);
create index golf_round_weather_event_id_idx on public.golf_round_weather (event_id);
create index golf_events_event_idx on public.golf_events (datagolf_event_id, calendar_year);
create index datagolf_requests_requested_at_idx on public.datagolf_requests (requested_at desc);
create index datagolf_poll_log_lookup_idx on public.datagolf_poll_log (endpoint, event_id, calendar_year, polled_at desc);
create index datagolf_poll_log_polled_at_idx on public.datagolf_poll_log (polled_at);

comment on table public.datagolf_poll_log is
  'One row per DataGolf HTTP poll. changed is true the first time a payload with rows appears, and again whenever that payload hash changes. Rows older than 180 days are deleted by datagolf_record_poll.';

comment on table public.golf_round_weather is
  'Morning (07–11 local) and afternoon (12–17 local) aggregates from the Open-Meteo archive. Weather data by Open-Meteo.com, CC BY 4.0.';

-- First time each endpoint+event returned a new payload, grouped by ET weekday and hour.
create view public.v_datagolf_first_change
with (security_invoker = true) as
with firsts as (
  select distinct on (endpoint, coalesce(event_id, -1), coalesce(calendar_year, -1))
    endpoint,
    polled_at,
    (polled_at at time zone 'America/New_York') as changed_at_et
  from public.datagolf_poll_log
  where changed
  order by endpoint, coalesce(event_id, -1), coalesce(calendar_year, -1), polled_at
)
select
  endpoint,
  extract(dow from changed_at_et)::integer as weekday_et,
  trim(to_char(changed_at_et, 'Day')) as weekday_name_et,
  extract(hour from changed_at_et)::integer as hour_et,
  count(*)::integer as first_changes,
  min(polled_at) as earliest_at,
  max(polled_at) as latest_at
from firsts
group by endpoint, extract(dow from changed_at_et), trim(to_char(changed_at_et, 'Day')), extract(hour from changed_at_et);

create or replace function public.datagolf_reserve(p_endpoint text)
returns timestamptz
language plpgsql
security invoker
set search_path = public
as $$
declare
  recent integer;
  oldest timestamptz;
  last_at timestamptz;
begin
  if p_endpoint is null or length(btrim(p_endpoint)) = 0 or p_endpoint ~* 'key=' then
    raise exception 'bad endpoint';
  end if;
  perform pg_advisory_xact_lock(874521001);
  delete from public.datagolf_requests where requested_at < clock_timestamp() - interval '2 hours';
  select count(*)::integer, min(requested_at)
    into recent, oldest
  from public.datagolf_requests
  where requested_at > clock_timestamp() - interval '60 seconds';
  if recent >= 40 then
    return oldest + interval '60 seconds';
  end if;
  select max(requested_at) into last_at from public.datagolf_requests;
  if last_at is not null and last_at > clock_timestamp() - interval '1.6 seconds' then
    return last_at + interval '1.6 seconds';
  end if;
  insert into public.datagolf_requests (endpoint) values (left(p_endpoint, 200));
  return null;
end;
$$;

create or replace function public.datagolf_record_poll(
  p_endpoint text,
  p_event_id integer,
  p_year integer,
  p_status integer,
  p_row_count integer,
  p_content_hash text,
  p_source_updated timestamptz
) returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  previous text;
  did_change boolean;
begin
  if p_endpoint is null or length(btrim(p_endpoint)) = 0 or p_endpoint ~* 'key=' then
    raise exception 'bad endpoint';
  end if;
  perform pg_advisory_xact_lock(hashtext(left(p_endpoint, 80) || ':' || coalesce(p_event_id::text, '') || ':' || coalesce(p_year::text, '')));
  select content_hash into previous
  from public.datagolf_poll_log
  where endpoint = p_endpoint
    and event_id is not distinct from p_event_id
    and calendar_year is not distinct from p_year
    and http_status between 200 and 299
    and coalesce(row_count, 0) > 0
  order by polled_at desc
  limit 1;
  did_change := p_status between 200 and 299
    and coalesce(p_row_count, 0) > 0
    and p_content_hash is not null
    and (previous is null or previous is distinct from p_content_hash);
  insert into public.datagolf_poll_log (
    endpoint, event_id, calendar_year, http_status, row_count, content_hash, source_updated_at, changed
  ) values (
    left(p_endpoint, 200), p_event_id, p_year, p_status, p_row_count, p_content_hash, p_source_updated, did_change
  );
  delete from public.datagolf_poll_log
  where id in (
    select id from public.datagolf_poll_log
    where polled_at < now() - interval '180 days'
    limit 1000
  );
  return did_change;
end;
$$;

create or replace function public.claim_datagolf_job(p_job text, p_fresh interval)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  ts timestamptz;
begin
  perform pg_advisory_xact_lock(hashtext(coalesce(p_job, '')));
  select refreshed_at into ts from public.datagolf_sync_state where job = p_job for update;
  if ts is not null and ts > clock_timestamp() - p_fresh then
    return false;
  end if;
  insert into public.datagolf_sync_state (job, refreshed_at)
  values (p_job, clock_timestamp())
  on conflict (job) do update set refreshed_at = excluded.refreshed_at;
  return true;
end;
$$;

revoke all on function public.datagolf_reserve(text) from public, anon, authenticated;
revoke all on function public.datagolf_record_poll(text, integer, integer, integer, integer, text, timestamptz) from public, anon, authenticated;
revoke all on function public.claim_datagolf_job(text, interval) from public, anon, authenticated;
grant execute on function public.datagolf_reserve(text) to service_role;
grant execute on function public.datagolf_record_poll(text, integer, integer, integer, integer, text, timestamptz) to service_role;
grant execute on function public.claim_datagolf_job(text, interval) to service_role;

alter table public.golf_events enable row level security;
alter table public.golf_event_results enable row level security;
alter table public.golf_round_scores enable row level security;
alter table public.golf_predictions enable row level security;
alter table public.player_skill_ratings enable row level security;
alter table public.golf_course_locations enable row level security;
alter table public.golf_round_weather enable row level security;
alter table public.datagolf_requests enable row level security;
alter table public.datagolf_poll_log enable row level security;
alter table public.datagolf_sync_state enable row level security;
alter table public.datagolf_backfill_event enable row level security;

revoke all on table
  public.golf_events, public.golf_event_results, public.golf_round_scores, public.golf_predictions,
  public.player_skill_ratings, public.golf_course_locations, public.golf_round_weather,
  public.datagolf_requests, public.datagolf_poll_log, public.datagolf_sync_state, public.datagolf_backfill_event
  from public, anon, authenticated;

-- These rows are public golf facts, not member records. Any signed-in user may read them.
grant select on table
  public.golf_events, public.golf_event_results, public.golf_round_scores, public.golf_predictions,
  public.player_skill_ratings, public.golf_course_locations, public.golf_round_weather, public.datagolf_poll_log
  to authenticated;

grant select, insert, update, delete on table
  public.golf_events, public.golf_event_results, public.golf_round_scores, public.golf_predictions,
  public.player_skill_ratings, public.golf_course_locations, public.golf_round_weather,
  public.datagolf_requests, public.datagolf_poll_log, public.datagolf_sync_state, public.datagolf_backfill_event
  to service_role;

grant usage, select on sequence
  public.golf_events_id_seq, public.golf_event_results_id_seq, public.golf_round_scores_id_seq,
  public.golf_predictions_id_seq, public.golf_round_weather_id_seq,
  public.datagolf_requests_id_seq, public.datagolf_poll_log_id_seq
  to service_role;

create policy golf_events_read on public.golf_events for select to authenticated using (true);
create policy golf_event_results_read on public.golf_event_results for select to authenticated using (true);
create policy golf_round_scores_read on public.golf_round_scores for select to authenticated using (true);
create policy golf_predictions_read on public.golf_predictions for select to authenticated using (true);
create policy player_skill_ratings_read on public.player_skill_ratings for select to authenticated using (true);
create policy golf_course_locations_read on public.golf_course_locations for select to authenticated using (true);
create policy golf_round_weather_read on public.golf_round_weather for select to authenticated using (true);
create policy datagolf_poll_log_read on public.datagolf_poll_log for select to authenticated using (true);

revoke all on table public.v_datagolf_first_change from public, anon, authenticated;
grant select on table public.v_datagolf_first_change to authenticated;
